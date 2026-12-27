import Link from "next/link";
import { notFound } from "next/navigation";
import { AlertTriangle, CircleAlert } from "lucide-react";
import { cn } from "@merqo/ui/primitives";
import { BackButton } from "@merqo/ui";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- admin reads the vendor's profile name through the shared merqo schema; gated by requireAdmin
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { getOrCreateVendorProfile } from "@/lib/merqo/vendor-profile";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { inspectBooth } from "@/lib/admin/booth-inspector";
import { uuidSchema } from "@/lib/schemas";
import { sgtStartOfDayIso } from "@/lib/tz";
import { ADMIN_WIDTH } from "../../page-width";

export const revalidate = 0;

const BOOTH_COLUMNS =
  "id, vendor_id, name, short_code, is_active, created_at, hours, menu_items, payment, paykit_booking_id, print_enabled, pickup_scan_enabled, walkup_default, requires_arrival_confirm, daily_cup_cap, max_items_per_order";

async function loadInspection(id: string) {
  const supabase = await createServerClient();

  const boothRes = await supabase
    .from("booths")
    .select(BOOTH_COLUMNS)
    .eq("id", id)
    .maybeSingle();
  if (boothRes.error) throw new Error("Could not load booth");
  const booth = boothRes.data;
  if (!booth) notFound();

  const now = Date.now();

  const [siblingsRes, vendorRes, entitlementRes, lastOrderRes, todayRes] =
    await Promise.all([
      supabase
        .from("booths")
        .select("id, created_at, is_active")
        .eq("vendor_id", booth.vendor_id),
      supabase
        .from("vendors")
        .select("board_settings")
        .eq("id", booth.vendor_id)
        .maybeSingle(),
      supabase
        .from("vendor_entitlements")
        .select(
          "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
        )
        .eq("vendor_id", booth.vendor_id)
        .maybeSingle(),
      supabase
        .from("orders")
        .select("created_at")
        .eq("booth_id", id)
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle(),
      supabase
        .from("orders")
        .select("id", { count: "exact", head: true })
        .eq("booth_id", id)
        .gte("created_at", sgtStartOfDayIso(new Date(now))),
    ]);
  if (
    siblingsRes.error ||
    vendorRes.error ||
    entitlementRes.error ||
    lastOrderRes.error ||
    todayRes.error
  ) {
    throw new Error("Could not load booth details");
  }

  const entitlement = resolveEntitlement(
    entitlementRes.data ? storedFromRow(entitlementRes.data) : null,
    now,
  );
  const merqoClient =
    (await createServiceClient()) as unknown as SupabaseClient<MerqoSupportMessagesSchema>;
  const stallName = (
    await getOrCreateVendorProfile(merqoClient, booth.vendor_id, null)
  ).stall_name;

  return {
    booth,
    stallName,
    inspection: inspectBooth({
      booth,
      siblings: siblingsRes.data ?? [],
      boardSettings: vendorRes.data?.board_settings ?? null,
      entitlement,
      lastOrderAt: lastOrderRes.data?.created_at ?? null,
      ordersToday: todayRes.count ?? 0,
    }),
  };
}

export default async function AdminBoothInspectorPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireAdmin();
  const { id: rawId } = await params;
  const parsedId = uuidSchema.safeParse(rawId);
  if (!parsedId.success) notFound();
  const { booth, stallName, inspection } = await loadInspection(parsedId.data);
  const { checks, sections } = inspection;

  return (
    <div className={`${ADMIN_WIDTH} space-y-8 px-5 py-7`}>
      <div className="space-y-3">
        <BackButton
          href={`/admin/vendors/${booth.vendor_id}`}
          label={stallName}
        />
        <h1 className="font-display text-4xl font-semibold leading-none">
          {booth.name}
        </h1>
        <p className="text-sm text-muted-foreground">
          Vendor:{" "}
          <Link
            href={`/admin/vendors/${booth.vendor_id}`}
            className="font-medium text-foreground underline-offset-2 hover:underline"
          >
            {stallName}
          </Link>
        </p>
      </div>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
          Config checks
        </h2>
        {checks.length === 0 ? (
          <p className="rounded-xl border border-border bg-card px-4 py-3 text-sm text-muted-foreground">
            No config problems found.
          </p>
        ) : (
          <ul className="space-y-2">
            {checks.map((c) => (
              <li
                key={c.id}
                className={cn(
                  "flex items-start gap-2.5 rounded-xl border px-4 py-3 text-sm",
                  c.severity === "error"
                    ? "border-destructive/40 bg-destructive/5"
                    : "border-warning/40 bg-warning/5",
                )}
              >
                {c.severity === "error" ? (
                  <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
                ) : (
                  <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
                )}
                <span>
                  <span className="font-semibold">
                    {c.severity === "error" ? "Error" : "Warning"}:
                  </span>{" "}
                  {c.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="lg:columns-2 lg:gap-6 [&>*]:mb-6 [&>*]:break-inside-avoid">
        {sections.map((section) => (
          <section key={section.title} className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {section.title}
            </h2>
            <dl className="divide-y divide-border rounded-xl border border-border bg-card px-4 text-sm">
              {section.rows.map((row, i) => (
                <div
                  key={`${row.label}-${i}`}
                  className="flex items-baseline justify-between gap-4 py-2.5"
                >
                  <dt className="text-muted-foreground">{row.label}</dt>
                  <dd className="text-right font-mono text-xs">{row.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </div>
  );
}
