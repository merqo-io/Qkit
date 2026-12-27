import { readAllRows } from "@/lib/supabase/read-all";
import Link from "next/link";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireAdmin } from "@/lib/admin/access";
// eslint-disable-next-line no-restricted-imports -- admin reads rows across vendors that RLS hides; gated by requireAdmin
import { createServerClient, createServiceClient } from "@/lib/supabase/server";
import { vendorStallNames } from "@/lib/admin/vendor-names";
import { activationFunnel } from "@/lib/admin/stats";
import { listActivity } from "@/lib/admin-activity";
import { admin, LEGACY_ACTIONS } from "@/lib/admin-manifest";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { MS_PER_DAY } from "@/lib/utils";
import { DEFAULT_PLATFORM_SETTINGS } from "@/lib/platform-settings";
import {
  HELP_COMMENTS_SHOWN,
  summarizeHelpFeedback,
} from "@/lib/help/feedback";
import { isTerminal } from "@/lib/orders";
import {
  findStuckOrders,
  statusSinceByOrder,
  type OrderStatusEventLite,
} from "@/lib/stuck-orders";
import type { MerqoSupportMessagesSchema } from "@/lib/merqo/support";
import { AdminOverview, parseAdminActivityParams } from "@merqo/ui";
import { HelpFreshnessSection } from "../help-freshness-section";
import {
  ATTENTION_PREVIEW,
  attentionItems,
  type HelpInbox,
  type HelpRequest,
  type StuckQueue,
} from "./attention-items";
import { funnelRows, keyNumbers } from "./overview-numbers";
import {
  BannerSection,
  MainPanels,
  MoreHelpRequests,
  MoreStuckOrders,
  RecentActivity,
  shortcutGroups,
} from "./overview-sections";

export const revalidate = 0;

export const metadata = { title: "Overview" };

const ENTITLEMENT_SCAN_LIMIT = 1000;
const HELP_REQUEST_LIMIT = 200;

/** `null` marks a failed read, so it is never shown as an empty or zero result. */
function orNull<T>(what: string, read: PromiseLike<T>): Promise<T | null> {
  return Promise.resolve(read).catch((err: unknown) => {
    console.error(
      `admin overview: ${what} read failed`,
      err instanceof Error ? err.message : "unknown",
    );
    return null;
  });
}

type Reply<T> = { data?: T; count?: number | null; error: unknown };

function ok<T>(what: string, reply: Reply<T>): boolean {
  if (!reply.error) return true;
  console.error(`admin overview: ${what} read failed`, reply.error);
  return false;
}

const countOf = (what: string, reply: Reply<unknown>): number | null =>
  ok(what, reply) ? (reply.count ?? null) : null;

const rowsOf = <T,>(what: string, reply: Reply<T[] | null>): T[] | null =>
  ok(what, reply) ? (reply.data ?? []) : null;

type Order = {
  id: string;
  booth_id: string;
  status: Parameters<typeof isTerminal>[0];
  total_cents: number;
  created_at: string;
};

type Booth = { id: string; name: string; vendor_id: string };

type Client = Awaited<ReturnType<typeof createServerClient>>;

/** History of the given orders, in batches that bound URL size and concurrency. */
async function statusEvents(
  supabase: Client,
  orderIds: string[],
  since: string,
): Promise<OrderStatusEventLite[]> {
  const rows: OrderStatusEventLite[] = [];
  for (let offset = 0; offset < orderIds.length; offset += 100) {
    const ids = orderIds.slice(offset, offset + 100);
    const events = await readAllRows((from, to) =>
      supabase
        .from("order_status_events")
        .select("order_id, to_status, created_at")
        .in("order_id", ids)
        .gte("created_at", since)
        .order("id")
        .range(from, to),
    );
    rows.push(...events);
  }
  return rows;
}

/** Adds the booths behind `orders` to `known`; false when any batch failed. */
async function addBooths(
  supabase: Client,
  orders: Order[],
  known: Map<string, Booth>,
): Promise<boolean> {
  const missing = [...new Set(orders.map((o) => o.booth_id))].filter(
    (id) => !known.has(id),
  );
  let complete = true;
  for (let offset = 0; offset < missing.length; offset += 100) {
    const reply = await supabase
      .from("booths")
      .select("id, name, vendor_id")
      .in("id", missing.slice(offset, offset + 100))
      .limit(100);
    const rows = rowsOf("order booths", reply);
    if (!rows) complete = false;
    for (const b of rows ?? []) known.set(b.id, b);
  }
  return complete;
}

type Cutoffs = { d7: string; d14: string; d30: string; now: string };

function cutoffsAt(now: number): Cutoffs {
  const daysAgo = (days: number) =>
    new Date(now - days * MS_PER_DAY).toISOString();
  return {
    d7: daysAgo(7),
    d14: daysAgo(14),
    d30: daysAgo(30),
    now: daysAgo(0),
  };
}

/** Every first-round read of the page, run together. */
function readOverview(
  supabase: Client,
  merqoClient: SupabaseClient<MerqoSupportMessagesSchema>,
  cutoff: Cutoffs,
) {
  const countHead = { count: "exact", head: true } as const;
  return Promise.all([
    supabase.from("vendors").select("id", countHead),
    supabase
      .from("vendors")
      .select("id", countHead)
      .gte("created_at", cutoff.d7),
    supabase
      .from("vendors")
      .select("id", countHead)
      .gte("created_at", cutoff.d14)
      .lt("created_at", cutoff.d7),
    supabase.from("booths").select("id", countHead).eq("is_active", true),
    supabase.from("events").select("id", countHead).eq("type", "landing_cta"),
    orNull(
      "signup cohort",
      readAllRows((from, to) =>
        supabase
          .from("vendors")
          .select("id")
          .gte("created_at", cutoff.d30)
          .order("id")
          .range(from, to),
      ),
    ),
    orNull(
      "new booths",
      readAllRows((from, to) =>
        supabase
          .from("booths")
          .select("id, name, vendor_id")
          .gte("created_at", cutoff.d30)
          .order("id")
          .range(from, to),
      ),
    ),
    orNull(
      "orders",
      readAllRows((from, to) =>
        supabase
          .from("orders")
          .select("id, booth_id, status, total_cents, created_at")
          .gte("created_at", cutoff.d30)
          .order("id")
          .range(from, to),
      ),
    ),
    supabase
      .from("platform_settings")
      .select("banner_enabled, banner_message")
      .eq("id", 1)
      .maybeSingle(),
    supabase
      .from("vendor_entitlements")
      .select(
        "vendor_id, tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
      )
      .or(`tier.neq.free,event_pass_ends_at.gt.${cutoff.now}`)
      .limit(ENTITLEMENT_SCAN_LIMIT),
    merqoClient
      .schema("merqo")
      .from("support_messages")
      .select("id, user_id, category, body, created_at")
      .eq("kit_slug", "qkit")
      .eq("status", "open")
      .order("created_at", { ascending: true })
      .limit(HELP_REQUEST_LIMIT),
    supabase.rpc("help_feedback_counts"),
    supabase
      .from("help_feedback")
      .select("article_slug, comment, updated_at")
      .eq("helpful", false)
      .not("comment", "is", null)
      .order("updated_at", { ascending: false })
      .limit(HELP_COMMENTS_SHOWN),
    listActivity(
      parseAdminActivityParams({}, admin, {
        legacyActions: LEGACY_ACTIONS,
        vendorFilter: true,
      }),
    ),
  ]);
}

/** The open help requests with their vendors' names; `null` when unread. */
async function loadHelp(
  merqoClient: SupabaseClient<MerqoSupportMessagesSchema>,
  rows: Omit<HelpRequest, "vendorName">[] | null,
): Promise<HelpInbox | null> {
  if (!rows) return null;
  const stallNames = await orNull(
    "vendor names",
    vendorStallNames(
      merqoClient,
      rows.map((m) => m.user_id),
    ),
  );
  return {
    capped: rows.length >= HELP_REQUEST_LIMIT,
    rows: rows.map((m) => ({
      ...m,
      vendorName: stallNames
        ? (stallNames.get(m.user_id) ?? "Unknown vendor")
        : "Name unavailable",
    })),
  };
}

/** `null` when the orders or their history could not be read. */
async function loadStuck(
  supabase: Client,
  orders: Order[] | null,
  now: number,
  since: string,
): Promise<Pick<StuckQueue, "orders"> | null> {
  if (!orders) return null;
  // Only an order this recent can still be stuck; older ones are never read.
  const open = orders.filter(
    (o) => o.created_at >= since && !isTerminal(o.status),
  );
  const history = await orNull(
    "status history",
    statusEvents(
      supabase,
      open.map((o) => o.id),
      since,
    ),
  );
  if (!history) return null;
  const statusSince = statusSinceByOrder(open, history);
  return {
    orders: findStuckOrders(
      open.map((o) => ({
        id: o.id,
        booth_id: o.booth_id,
        status: o.status,
        status_since: statusSince.get(o.id) ?? o.created_at,
      })),
      now,
    ),
  };
}

/** The 30 day and 7 day figures; each `null` when a read behind it failed. */
function orderFigures(
  orders30d: Order[] | null,
  booths: Map<string, Booth>,
  boothsComplete: boolean,
  cutoff: Cutoffs,
) {
  if (!orders30d) {
    return { gmvCents30d: null, activeVendors30d: null, orders: null };
  }
  // GMV is total customer spend flowing through booths (vendor sales, not
  // qkit's take); cancelled orders are excluded.
  const sold = orders30d.filter((o) => o.status !== "cancelled");
  const activeVendors = new Set(
    orders30d.flatMap((o) => booths.get(o.booth_id)?.vendor_id ?? []),
  );
  return {
    gmvCents30d: sold.reduce((sum, o) => sum + o.total_cents, 0),
    activeVendors30d: boothsComplete ? activeVendors.size : null,
    orders: {
      last7d: orders30d.filter((o) => o.created_at >= cutoff.d7).length,
      prior7d: orders30d.filter(
        (o) => o.created_at >= cutoff.d14 && o.created_at < cutoff.d7,
      ).length,
    },
  };
}

function funnelFigures({
  cohortRows,
  cohortBoothRows,
  orders30d,
  booths,
  paidIds,
  paidKnown,
  paidCapped,
}: {
  cohortRows: { id: string }[] | null;
  cohortBoothRows: unknown[] | null;
  orders30d: Order[] | null;
  booths: Map<string, Booth>;
  paidIds: Set<string>;
  paidKnown: boolean;
  paidCapped: boolean;
}) {
  const funnel = activationFunnel(
    (cohortRows ?? []).map((v) => ({ id: v.id, paid: paidIds.has(v.id) })),
    [...booths.values()],
    (orders30d ?? []).map((o) => o.booth_id),
  );
  const cohort = cohortRows !== null;
  const cohortBooths = cohort && cohortBoothRows !== null;
  return funnelRows(
    funnel,
    {
      signedUp: cohort,
      withBooth: cohortBooths,
      withOrder: cohortBooths && orders30d !== null,
      paid: cohort && paidKnown,
    },
    paidCapped,
  );
}

/** Vendors on an effective paid tier, from a read that stops at its limit. */
function paidVendors(
  rows: (Parameters<typeof storedFromRow>[0] & { vendor_id: string })[] | null,
  now: number,
) {
  const ids = new Set(
    (rows ?? [])
      .filter((r) => resolveEntitlement(storedFromRow(r), now).tier !== "free")
      .map((r) => r.vendor_id),
  );
  return {
    ids,
    known: rows !== null,
    capped: (rows?.length ?? 0) >= ENTITLEMENT_SCAN_LIMIT,
  };
}

const hasMore = (help: HelpInbox | null, stuck: StuckQueue | null) =>
  Math.max(help?.rows.length ?? 0, stuck?.orders.length ?? 0) >
  ATTENTION_PREVIEW;

export default async function AdminPage() {
  await requireAdmin();

  const supabase = await createServerClient();
  // merqo.support_messages' SELECT policy gates on merqo.merqo_team
  // membership, not qkit.admins — the RLS-scoped client above would silently
  // return zero rows for a qkit admin who isn't also a merqo_team member, so
  // this one query needs the service client instead (mirrors the vendor-NPS
  // fix in admin/feedback/page.tsx).
  const merqoClient =
    (await createServiceClient()) as unknown as SupabaseClient<MerqoSupportMessagesSchema>;

  // eslint-disable-next-line react-hooks/purity -- the wall clock is read once per request on purpose
  const now = Date.now();
  const cutoff = cutoffsAt(now);

  const [
    vendorReply,
    signupReply,
    signupPriorReply,
    boothCountReply,
    landingReply,
    cohortRows,
    cohortBoothRows,
    orderRows,
    settingsReply,
    entitlementReply,
    messageReply,
    helpCountReply,
    helpCommentReply,
    activity,
  ] = await readOverview(supabase, merqoClient, cutoff);

  const help = await loadHelp(
    merqoClient,
    rowsOf("help requests", messageReply),
  );
  const paid = paidVendors(rowsOf("entitlements", entitlementReply), now);
  const found = await loadStuck(supabase, orderRows, now, cutoff.d14);

  const orders30d =
    orderRows?.filter((o) => o.created_at >= cutoff.d30) ?? null;
  const booths = new Map(
    (cohortBoothRows ?? []).map((b) => [b.id, b as Booth]),
  );
  const boothsComplete = await addBooths(supabase, orderRows ?? [], booths);
  const stuck: StuckQueue | null = found && {
    ...found,
    boothNameById: new Map([...booths.values()].map((b) => [b.id, b.name])),
    fallbackName: boothsComplete ? "Unknown booth" : "Booth name unavailable",
  };

  const helpCounts = rowsOf("help feedback counts", helpCountReply);
  const helpComments = rowsOf("help comments", helpCommentReply);
  const feedback =
    helpCounts && helpComments
      ? summarizeHelpFeedback(helpCounts, helpComments)
      : null;

  return (
    <AdminOverview
      description="Vendors, orders and staff work across QKit."
      LinkComponent={Link}
      attention={attentionItems(help, stuck)}
      metrics={keyNumbers({
        ...orderFigures(orders30d, booths, boothsComplete, cutoff),
        vendorTotal: countOf("vendor total", vendorReply),
        paid: paid.known ? { count: paid.ids.size, capped: paid.capped } : null,
        signups7d: countOf("signups", signupReply),
        signupsPrior7d: countOf("prior signups", signupPriorReply),
        activeBooths: countOf("active booths", boothCountReply),
      })}
      activity={{
        content: (
          <MainPanels
            activity={<RecentActivity rows={activity?.rows ?? null} />}
            help={
              <HelpFreshnessSection
                now={new Date(now)}
                feedback={feedback}
                feedbackUnavailable={!feedback}
              />
            }
            banner={
              <BannerSection
                settings={
                  ok("banner settings", settingsReply)
                    ? (settingsReply.data ?? DEFAULT_PLATFORM_SETTINGS)
                    : null
                }
              />
            }
          />
        ),
      }}
      shortcuts={shortcutGroups({
        funnel: funnelFigures({
          cohortRows,
          cohortBoothRows,
          orders30d,
          booths,
          paidIds: paid.ids,
          paidKnown: paid.known,
          paidCapped: paid.capped,
        }),
        landingClicks: countOf("landing clicks", landingReply),
      })}
    >
      {hasMore(help, stuck) && (
        <div className="space-y-8">
          <MoreHelpRequests help={help} />
          <MoreStuckOrders stuck={stuck} />
        </div>
      )}
    </AdminOverview>
  );
}
