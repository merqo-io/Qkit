import { cn } from "@merqo/ui/primitives";
import { readAllRows } from "@/lib/supabase/read-all";
import { notFound } from "next/navigation";
import Link from "next/link";
import { Check, Circle } from "lucide-react";
import {
  adminActivityHref,
  BackButton,
  EmptyState,
  formatMoney,
} from "@merqo/ui";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- admin reads rows across vendors that RLS hides; gated by requireAdmin
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { getOrCreateVendorProfile } from "@/lib/merqo/vendor-profile";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { TIER_LABEL, resolveEntitlement, storedFromRow } from "@/lib/plan";
import { buildVendorHealth, passHoursLeft } from "@/lib/admin/vendor-health";
import { formatStamp } from "@/lib/admin/order-inspector";
import { checksForBooth } from "@/lib/admin/booth-inspector";
import { uuidSchema } from "@/lib/schemas";
import { MS_PER_DAY } from "@/lib/utils";

import { Stat } from "../../stat";
import { StatusChip } from "../../vendor-status";
import { ResolveMessageButton } from "../../resolve-message-button";
import { ShowcaseToggle } from "./showcase-toggle";

export const revalidate = 0;

const RECENT_ORDER_LIMIT = 10;

const CATEGORY_LABEL: Record<string, string> = {
  pass: "Event pass",
  payment: "Payment",
  pro: "Plan / billing",
  other: "Something else",
};

/** A milestone row in the activation timeline: reached (date) or still pending. */
function Milestone({ label, at }: { label: string; at: string | null }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      {at ? (
        <Check className="size-4 shrink-0 text-success" />
      ) : (
        <Circle className="size-4 shrink-0 text-muted-foreground/40" />
      )}
      <span className={cn(!at && "text-muted-foreground")}>{label}</span>
      <span className="ml-auto font-mono text-xs text-muted-foreground">
        {at ? at.slice(0, 10) : "-"}
      </span>
    </li>
  );
}

export default async function AdminVendorDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id: rawId } = await params;
  const parsedId = uuidSchema.safeParse(rawId);
  if (!parsedId.success) notFound();
  const id = parsedId.data;
  const supabase = await createServerClient();
  // merqo.support_messages' SELECT policy gates on merqo.merqo_team
  // membership, not qkit.admins — the RLS-scoped client would silently return
  // zero rows for a qkit admin who isn't also a merqo_team member, so this one
  // query needs the service client instead (mirrors admin/page.tsx).
  const merqoClient =
    (await createServiceClient()) as unknown as SupabaseClient<MerqoSupportMessagesSchema>;

  // eslint-disable-next-line react-hooks/purity -- the wall clock is read once per request on purpose
  const now = Date.now();

  // All four scoped to this one vendor (never the fleet fetch-all) and
  // independent of each other — one round trip instead of vendor-then-rest.
  const [vendorRes, booths, entitlementRes, messages] = await Promise.all([
    supabase
      .from("vendors")
      .select("id, created_at, showcase_on_landing, board_settings")
      .eq("id", id)
      .maybeSingle(),
    readAllRows((from, to) =>
      supabase
        .from("booths")
        .select(
          "id, vendor_id, name, short_code, is_active, created_at, hours, menu_items, payment, paykit_booking_id, print_enabled, pickup_scan_enabled, walkup_default, requires_arrival_confirm, daily_cup_cap, max_items_per_order",
        )
        .eq("vendor_id", id)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("vendor_entitlements")
      .select(
        "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
      )
      .eq("vendor_id", id)
      .maybeSingle(),
    readAllRows((from, to) =>
      merqoClient
        .schema("merqo")
        .from("support_messages")
        .select("id, category, body, status, created_at")
        .eq("kit_slug", "qkit")
        .eq("user_id", id)
        .order("created_at", { ascending: false })
        .order("id")
        .range(from, to),
    ),
  ]);
  if (vendorRes.error || entitlementRes.error)
    throw new Error("Could not load vendor");
  const vendor = vendorRes.data;
  if (!vendor) notFound();

  const stallName = (await getOrCreateVendorProfile(merqoClient, id, null))
    .stall_name;

  const boothRows = booths ?? [];
  const boothIds = boothRows.map((b) => b.id);
  const orderRows = [];
  for (let offset = 0; offset < boothIds.length; offset += 100) {
    orderRows.push(
      ...(await readAllRows((from, to) =>
        supabase
          .from("orders")
          .select("id, order_number, booth_id, status, total_cents, created_at")
          .in("booth_id", boothIds.slice(offset, offset + 100))
          .order("id")
          .range(from, to),
      )),
    );
  }

  const entitlement = resolveEntitlement(
    entitlementRes.data ? storedFromRow(entitlementRes.data) : null,
    now,
  );
  const passExpiresAt = entitlement.eventPass?.running
    ? entitlement.eventPass.endsAt
    : null;
  const paid = entitlement.tier !== "free";
  const hasOpenMsg = (messages ?? []).some((m) => m.status === "open");
  const openMsgVendors = new Set(hasOpenMsg ? [id] : []);
  const health = buildVendorHealth(
    {
      vendors: [{ id, paid, created_at: vendor.created_at, passExpiresAt }],
      booths: boothRows.map((b) => ({
        id: b.id,
        vendor_id: id,
        created_at: b.created_at,
      })),
      orders: orderRows,
      openMessageVendorIds: openMsgVendors,
    },
    now,
  ).get(id)!;

  const live = orderRows.filter((o) => o.status !== "cancelled");
  const revenue = live.reduce((sum, o) => sum + o.total_cents, 0);
  const firstBoothAt =
    boothRows.reduce<string | null>(
      (min, b) => (min === null || b.created_at < min ? b.created_at : min),
      null,
    ) ?? null;
  const firstOrderAt =
    live.reduce<string | null>(
      (min, o) => (min === null || o.created_at < min ? o.created_at : min),
      null,
    ) ?? null;
  const passLeftHours = passHoursLeft(passExpiresAt, now);
  const daysSinceLast = health.lastOrderAt
    ? Math.round((now - Date.parse(health.lastOrderAt)) / MS_PER_DAY)
    : null;

  const boothChecks = boothRows.map((b) => {
    const found = checksForBooth({
      booth: b,
      siblings: boothRows,
      boardSettings: vendor.board_settings,
      entitlement,
    });
    return {
      booth: b,
      errors: found.filter((c) => c.severity === "error").length,
      warnings: found.filter((c) => c.severity === "warn").length,
    };
  });
  const boothNames = new Map(boothRows.map((b) => [b.id, b.name]));
  const recentOrders = [...orderRows]
    .sort((a, b) => b.created_at.localeCompare(a.created_at))
    .slice(0, RECENT_ORDER_LIMIT);

  return (
    <div className="mx-auto max-w-3xl space-y-8 px-5 py-7">
      <div className="space-y-3">
        <BackButton href="/admin/vendors" label="All vendors" />
        <div className="flex flex-wrap items-center gap-3">
          <h1 className="font-display text-4xl font-semibold leading-none">
            {stallName}
          </h1>
          <StatusChip status={health.status} />
          <span className="rounded-full bg-muted px-2.5 py-0.5 text-xs font-semibold text-muted-foreground">
            {TIER_LABEL[entitlement.tier]}
            {passLeftHours !== null && ` · pass ${passLeftHours}h`}
          </span>
          <Link
            href={adminActivityHref("/admin/activity", {
              action: null,
              from: null,
              to: null,
              page: 1,
              vendor: id,
            })}
            className="inline-flex min-h-11 min-w-11 items-center text-sm underline"
          >
            Activity
          </Link>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Orders" value={health.orderCount} delay={0} />
        <Stat label="Revenue" value={formatMoney(revenue)} delay={60} />
        <Stat
          label="Booths"
          value={`${boothRows.filter((b) => b.is_active).length}/${boothRows.length}`}
          delay={120}
        />
        <Stat
          label="Last order"
          value={daysSinceLast === null ? "-" : `${daysSinceLast}d ago`}
          delay={180}
        />
      </div>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Activation
        </h2>
        <ul className="space-y-2 rounded-xl border border-border bg-card px-4 py-3">
          <Milestone label="Signed up" at={vendor.created_at} />
          <Milestone label="Created a booth" at={firstBoothAt} />
          <Milestone label="Took first order" at={firstOrderAt} />
          <Milestone label="Subscribed" at={paid ? vendor.created_at : null} />
        </ul>
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Booths
        </h2>
        {boothChecks.length === 0 ? (
          <EmptyState size="compact" title="No booths yet." />
        ) : (
          <ul className="space-y-2">
            {boothChecks.map(({ booth, errors, warnings }) => (
              <li
                key={booth.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm"
              >
                <Link
                  href={`/admin/booths/${booth.id}`}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  {booth.name}
                </Link>
                <span className="flex items-center gap-2 text-xs">
                  {!booth.is_active && (
                    <span className="text-muted-foreground">Paused</span>
                  )}
                  {errors > 0 && (
                    <span
                      className="rounded-full border border-destructive/40 bg-destructive/10 px-2 py-0.5 font-semibold text-destructive"
                      aria-label={`${errors} config errors`}
                    >
                      {errors} {errors === 1 ? "error" : "errors"}
                    </span>
                  )}
                  {warnings > 0 && (
                    <span
                      className="rounded-full border border-warning/35 bg-warning/12 px-2 py-0.5 font-semibold text-warning"
                      aria-label={`${warnings} config warnings`}
                    >
                      {warnings} {warnings === 1 ? "warning" : "warnings"}
                    </span>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Recent orders
        </h2>
        {recentOrders.length === 0 ? (
          <EmptyState size="compact" title="No orders yet." />
        ) : (
          <ul className="space-y-2">
            {recentOrders.map((o) => (
              <li key={o.id}>
                <Link
                  href={`/admin/orders/${o.id}`}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm hover:bg-muted/40"
                >
                  <span>
                    <span className="font-mono font-semibold">
                      #{o.order_number ?? "-"}
                    </span>{" "}
                    <span className="text-muted-foreground">
                      {boothNames.get(o.booth_id) ?? "Booth"} · {o.status}
                    </span>
                  </span>
                  <span className="font-mono text-xs text-muted-foreground">
                    {formatMoney(o.total_cents)} · {formatStamp(o.created_at)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Help requests
        </h2>
        {(messages ?? []).length === 0 ? (
          <EmptyState size="compact" title="No messages from this vendor." />
        ) : (
          <div className="space-y-2">
            {(messages ?? []).map((m) => (
              <div
                key={m.id}
                className={cn(
                  "rounded-xl border px-4 py-3 text-sm",
                  m.status === "open"
                    ? "border-primary/30 bg-primary/[0.04]"
                    : "border-border bg-card opacity-70",
                )}
              >
                <div className="mb-1.5 flex items-center justify-between gap-3">
                  <span className="flex items-center gap-2">
                    <span className="rounded-full bg-muted px-2 py-0.5 font-mono text-xs font-semibold">
                      {CATEGORY_LABEL[m.category] ?? m.category}
                    </span>
                    {m.status === "resolved" && (
                      <span className="text-xs text-muted-foreground">
                        Resolved
                      </span>
                    )}
                    <span className="font-mono text-xs text-muted-foreground">
                      {formatStamp(m.created_at)}
                    </span>
                  </span>
                  {m.status === "open" && <ResolveMessageButton id={m.id} />}
                </div>
                <p className="whitespace-pre-wrap">{m.body}</p>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Landing page
        </h2>
        <ShowcaseToggle vendorId={id} initial={vendor.showcase_on_landing} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Plan
        </h2>
        <div className="space-y-1 rounded-xl border border-border bg-card px-4 py-3 text-sm">
          <p>
            {TIER_LABEL[entitlement.tier]}
            {entitlement.founder && " (founder)"}
          </p>
          {entitlement.eventPass && (
            <p className="font-mono text-xs text-muted-foreground">
              Event Pass {entitlement.eventPass.startsAt.slice(0, 10)} to{" "}
              {entitlement.eventPass.endsAt.slice(0, 10)}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            Plans are managed from the merqo admin.
          </p>
        </div>
      </section>
    </div>
  );
}
