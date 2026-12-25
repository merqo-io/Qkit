import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/read-all";
import { bearerOk } from "@/lib/merqo/auth";
import { findVendorByEmail } from "@/lib/merqo/find-vendor";
import { overviewWindow, readOverview } from "@/lib/merqo/overview";
import {
  computeVendorMetrics,
  metricsWindow,
  type VMOrder,
} from "@/lib/merqo/vendor-metrics";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { clientIp, rateLimit } from "@/lib/rate-limit";
import { REAL_ORDER_FILTER } from "@/lib/vendor-orders/real-orders";

export const revalidate = 0;

/** Under the hub's 2000 ms timeout, so a slow overview cannot cost the metrics. */
const OVERVIEW_DEADLINE_MS = 1500;

const querySchema = z.object({ email: z.email() });

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

async function beforeDeadline<T>(work: Promise<T>, deadlineAt: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<null>((resolve) => {
    const expire = () => {
      console.error("merqo vendor-metrics: overview deadline passed");
      resolve(null);
    };
    const left = deadlineAt - Date.now();
    if (left > 0) timer = setTimeout(expire, left);
    else expire();
  });
  try {
    // `expired` goes first so that it beats work which has already settled.
    return await Promise.race([expired, work]);
  } finally {
    clearTimeout(timer);
  }
}

async function readOrders(
  supabase: ServiceClient,
  boothIds: string[],
  sinceMs: number,
) {
  const since = new Date(sinceMs).toISOString();
  const orders: VMOrder[] = [];
  for (let offset = 0; offset < boothIds.length; offset += 100) {
    orders.push(
      ...(await readAllRows((from, to) =>
        supabase
          .from("orders")
          .select("status, payment_status, total_cents, created_at")
          .eq("is_test", false)
          .or(REAL_ORDER_FILTER)
          .in("booth_id", boothIds.slice(offset, offset + 100))
          .gte("created_at", since)
          .order("id")
          .range(from, to),
      )),
    );
  }
  return orders;
}

async function readFigures(
  supabase: ServiceClient,
  vendorId: string,
  nowMs: number,
  deadlineAt: number,
) {
  const [booths, entitlement] = await Promise.all([
    readAllRows((from, to) =>
      supabase
        .from("booths")
        .select("id")
        .eq("vendor_id", vendorId)
        .order("id")
        .range(from, to),
    ),
    supabase
      .from("vendor_entitlements")
      .select(
        "tier, founder, stats_window, event_pass_starts_at, event_pass_ends_at, valid_until",
      )
      .eq("vendor_id", vendorId)
      .maybeSingle(),
  ]);
  // Treating a failed read as "no entitlement" would report a paid vendor as free.
  if (entitlement.error) throw new Error(entitlement.error.message);
  const plan = resolveEntitlement(
    entitlement.data ? storedFromRow(entitlement.data) : null,
    nowMs,
  );

  const now = new Date(nowMs);
  const boothIds = booths.map((b) => b.id);
  // One read serves both, and the hub gives up after 2 seconds, so it never
  // reaches further back than the wider of the two windows.
  const orders = readOrders(
    supabase,
    boothIds,
    Math.min(
      metricsWindow(plan, nowMs).sinceMs,
      overviewWindow(plan, now).sinceMs,
    ),
  );
  const overview = readOverview(supabase, vendorId, {
    plan,
    now,
    boothIds,
    orders,
  });
  return {
    metrics: computeVendorMetrics(await orders, plan, nowMs),
    overview: await beforeDeadline(overview, deadlineAt),
  };
}

export async function GET(request: Request) {
  if (!bearerOk(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const deadlineAt = Date.now() + OVERVIEW_DEADLINE_MS;

  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    email: searchParams.get("email") ?? "",
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "email required" }, { status: 400 });
  }

  const supabase = await createServiceClient();

  // Blunts enumeration if the bearer secret leaks; the secret is the real gate.
  const allowed = await rateLimit(
    `merqo-vendor-metrics:${clientIp(request.headers)}`,
    30,
    60,
  );
  if (!allowed) {
    return NextResponse.json({ error: "Too many requests" }, { status: 429 });
  }

  const unavailable = () =>
    NextResponse.json({ error: "Upstream unavailable" }, { status: 503 });
  try {
    const lookup = await findVendorByEmail(
      supabase,
      parsed.data.email,
      "merqo vendor-metrics",
    );
    if (lookup.kind === "unavailable") return unavailable();
    if (lookup.kind === "not_found") {
      return NextResponse.json({ error: "Not found" }, { status: 404 });
    }

    const nowMs = Date.now();
    const { metrics, overview } = await readFigures(
      supabase,
      lookup.vendor.id,
      nowMs,
      deadlineAt,
    );
    return NextResponse.json({
      product: "qkit",
      generated_at: new Date(nowMs).toISOString(),
      metrics,
      ...(overview && { overview }),
    });
  } catch (error) {
    console.error("merqo vendor-metrics: read failed", error);
    return unavailable();
  }
}
