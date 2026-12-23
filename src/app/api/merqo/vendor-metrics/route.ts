import { NextResponse } from "next/server";
import { z } from "zod";
import { createServiceClient } from "@/lib/supabase/server";
import { readAllRows } from "@/lib/supabase/read-all";
import { bearerOk } from "@/lib/merqo/auth";
import { findVendorByEmail } from "@/lib/merqo/find-vendor";
import {
  computeVendorMetrics,
  metricsWindow,
  type VMOrder,
} from "@/lib/merqo/vendor-metrics";
import { resolveEntitlement, storedFromRow } from "@/lib/plan";
import { clientIp, rateLimit } from "@/lib/rate-limit";

export const revalidate = 0;

const querySchema = z.object({ email: z.email() });

async function buildMetrics(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  vendorId: string,
  nowMs: number,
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

  // The hub gives up after 2 seconds, so the query never reads past the window.
  const since = new Date(metricsWindow(plan, nowMs).sinceMs).toISOString();
  const boothIds = booths.map((b) => b.id);
  const orders: VMOrder[] = [];
  for (let offset = 0; offset < boothIds.length; offset += 100) {
    orders.push(
      ...(await readAllRows((from, to) =>
        supabase
          .from("orders")
          .select("status, payment_status, total_cents, created_at")
          .eq("is_test", false)
          .in("booth_id", boothIds.slice(offset, offset + 100))
          .gte("created_at", since)
          .order("id")
          .range(from, to),
      )),
    );
  }
  return computeVendorMetrics(orders, plan, nowMs);
}

export async function GET(request: Request) {
  if (!bearerOk(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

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
    return NextResponse.json({
      product: "qkit",
      generated_at: new Date(nowMs).toISOString(),
      metrics: await buildMetrics(supabase, lookup.vendor.id, nowMs),
    });
  } catch (error) {
    console.error("merqo vendor-metrics: read failed", error);
    return unavailable();
  }
}
