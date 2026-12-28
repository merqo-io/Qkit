// Deliberately NOT a "use server" file. Every exported async function in a
// "use server" file becomes its own independently client-callable Server
// Action regardless of who actually imports it -- these two are only ever
// called from server code (placement, payment, dashboard actions), never from a
// client component, so keeping them as plain functions removes that unintended
// public endpoint
// (an attacker who knows a real boothId -- visible in every /order/{boothId}
// URL -- could otherwise call notifyPrintkit directly with an arbitrary
// orderNumber/customerName, bypassing placeOrder's own validation and rate
// limit entirely).

// eslint-disable-next-line no-restricted-imports -- vendor alert runs for an anonymous customer order, outside any vendor session
import { createServiceClient } from "@/lib/supabase/server";
import { formatMoney } from "@merqo/ui";
import { notifyVendor } from "@/lib/merqo/customer-notify";
import { orderLabels } from "@/lib/printkit/labels";
import {
  createPrintJob,
  printkitConfigured,
  requeuePrintJob,
} from "@/lib/printkit/client";
import { vendorHasCounterOps } from "@/lib/counter-ops";
import { recordNotifyFailure } from "@/lib/ops-notify-failures";
import { vendorFacingOrderNumber } from "@/lib/daily-order-number";

function errorName(err: unknown): string {
  return err instanceof Error ? err.name : "unknown";
}

/**
 * Redundant new-order channel: alerts the booth's vendor via merqo's shared
 * Telegram bot (Phase A2 — supersedes qkit's own now-retired bot). Entirely
 * best-effort — the booth lookup reads via the service-role client (this
 * runs with no vendor session at all) and the whole thing is wrapped so
 * nothing here can ever affect placeOrder's own returned result. See
 * docs/superpowers/specs/2026-08-16-vendor-telegram-connect-design.md.
 */
export async function notifyVendorTelegram(
  boothId: string,
  orderNumber: string,
): Promise<void> {
  let orderId: string | undefined;
  try {
    const service = await createServiceClient();

    const { data: booth } = await service
      .from("booths")
      .select("vendor_id")
      .eq("id", boothId)
      .maybeSingle();
    if (!booth) return;

    const { data: order } = await service
      .from("orders")
      .select("id, total_cents, created_at, is_test")
      .eq("booth_id", boothId)
      .eq("order_number", orderNumber)
      .maybeSingle();
    if (order?.is_test) return;
    orderId = order?.id;
    const totalLabel = order ? ` · ${formatMoney(order.total_cents)}` : "";

    // The ticket's number, not the permanent one: the alert read "#0847" for
    // a ticket on the board reading "#002".
    const shown = await vendorFacingOrderNumber(
      service,
      booth.vendor_id,
      boothId,
      { orderNumber, createdAt: order?.created_at },
    );

    const result = await notifyVendor(
      booth.vendor_id,
      `New order #${shown}${totalLabel}`,
    );
    if (result === "failed")
      await recordNotifyFailure("telegram_vendor", {
        orderId,
        boothId,
        vendorId: booth.vendor_id,
      });
  } catch (err) {
    console.error("notifyVendorTelegram failed", errorName(err));
    await recordNotifyFailure("telegram_vendor", { orderId, boothId });
  }
}

function isPrintablePayment(order: {
  payment_status: string;
  status: string;
}): boolean {
  return (
    order.payment_status === "confirmed" ||
    // A free order is started once it is past Incoming.
    (order.payment_status === "not_required" &&
      (order.status === "preparing" || order.status === "ready"))
  );
}

export type PrintOutcome =
  | { status: "queued" }
  // Sent again after a failed label: nothing says it will print this time.
  | { status: "retried" }
  // PrintKit had the label down as printed when asked to requeue it.
  | { status: "printed" }
  | {
      status: "skipped";
      reason:
        | "printing_off"
        | "no_plan"
        | "order_closed"
        | "test_order"
        | "not_printable"
        | "already_queued"
        | "nothing_to_print";
    }
  | {
      status: "failed";
      reason:
        | "invalid_items"
        | "unreachable"
        | "not_entitled"
        | "refused_again"
        | "expired"
        | "error";
    };

type SkipReason = Extract<PrintOutcome, { status: "skipped" }>["reason"];
type FailReason = Extract<PrintOutcome, { status: "failed" }>["reason"];

const skipped = (reason: SkipReason): PrintOutcome => ({
  status: "skipped",
  reason,
});
const failed = (reason: FailReason): PrintOutcome => ({
  status: "failed",
  reason,
});

/** Why this order's stored state gets no label now, or null when it should. */
function skipReason(order: {
  payment_status: string;
  status: string;
  print_status: string;
  is_test?: boolean;
}): SkipReason | null {
  // A customer claim is not payment confirmation or a vendor start.
  if (order.status === "cancelled" || order.status === "completed")
    return "order_closed";
  if (order.is_test) return "test_order";
  if (!isPrintablePayment(order)) return "not_printable";
  // printkit rejects a retry whose payload differs, and queue_position drifts as orders clear.
  if (["queued", "sent", "printed"].includes(order.print_status))
    return "already_queued";
  return null;
}

function refusalReason(result: {
  status: number | null;
  error: string;
  code?: string;
}): FailReason {
  if (result.status === null) return "unreachable";
  // It holds a job for this order that differs from this one.
  if (result.status === 422) return "refused_again";
  const notEntitled = [result.error, result.code].includes(
    "labels_not_entitled",
  );
  return result.status === 403 && notEntitled ? "not_entitled" : "error";
}

/**
 * Requeue a failed label and mirror PrintKit's answer on the order. Null when
 * no requeue was asked for or PrintKit cannot requeue, and "no_job" when it
 * says it holds none for this order; the caller creates the job in both cases.
 */
async function requeueFailedLabel(
  service: ServiceClient,
  booth: { vendorId: string; boothId: string },
  order: {
    id: string;
    print_status: string;
    print_status_updated_at: string | null;
  },
  asked: boolean | undefined,
): Promise<PrintOutcome | "no_job" | null> {
  if (!asked || order.print_status !== "failed") return null;
  const result = await requeuePrintJob(booth.vendorId, order.id, booth.boothId);
  if (!result.ok) {
    // Without the code, the 404 may be a PrintKit with no requeue route.
    if (result.status === 404)
      return result.code === "order_not_found" ? "no_job" : null;
    console.error("notifyPrintkit: requeuePrintJob failed", result.status);
    if (result.status === 410) return failed("expired");
    const reason = refusalReason(result);
    // Requeue sends no payload, so there is none for PrintKit to refuse.
    return failed(reason === "refused_again" ? "error" : reason);
  }

  await replaceFailedStatus(
    service,
    order,
    result.data.status,
    result.data.attempt_at,
  );
  return { status: result.data.status };
}

/** Matching the failure as it was read lets a callback that landed meanwhile win. */
async function replaceFailedStatus(
  service: ServiceClient,
  order: { id: string; print_status_updated_at: string | null },
  status: "queued" | "printed",
  updatedAt: string,
) {
  const update = service
    .from("orders")
    .update({ print_status: status, print_status_updated_at: updatedAt })
    .eq("id", order.id)
    .eq("print_status", "failed");
  const { error } = await (order.print_status_updated_at
    ? update.eq("print_status_updated_at", order.print_status_updated_at)
    : update.is("print_status_updated_at", null));
  if (error) logStatusUpdateFailure(error);
}

function logStatusUpdateFailure(error: { code?: string }) {
  // Only a code-shaped value: nothing free-form reaches the log.
  const code = /^[A-Z0-9]{1,10}$/.test(error.code ?? "")
    ? error.code
    : "unknown";
  console.error("notifyPrintkit: print_status update failed", code);
}

const QUEUE_WINDOW_MS = 24 * 60 * 60 * 1000;

type ServiceClient = Awaited<ReturnType<typeof createServiceClient>>;

// Guarded so a terminal status from printkit's callback is never overwritten.
async function markPrintFailed(service: ServiceClient, orderId: string) {
  await service
    .from("orders")
    .update({
      print_status: "failed",
      print_status_updated_at: new Date().toISOString(),
    })
    .eq("id", orderId)
    .eq("print_status", "not_required");
}

/**
 * Open orders at the same booth created before this one, plus one. Undefined
 * when it cannot be computed, so a failed count never blocks the print.
 */
async function openOrdersAheadPlusOne(
  service: ServiceClient,
  boothId: string,
  createdAt: string | null | undefined,
): Promise<number | undefined> {
  if (!createdAt) return undefined;
  try {
    const windowStart = new Date(
      new Date(createdAt).getTime() - QUEUE_WINDOW_MS,
    ).toISOString();
    const { count, error } = await service
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("booth_id", boothId)
      .gte("created_at", windowStart)
      .lt("created_at", createdAt)
      .not("status", "in", "(cancelled,completed)");
    if (error || typeof count !== "number") return undefined;
    return count + 1;
  } catch {
    return undefined;
  }
}

/**
 * Mirror an accepted job on the order. `isNew` is true when PrintKit said it
 * held no job for a failed label and then accepted this one.
 */
async function recordCreatedJob(
  service: ServiceClient,
  order: {
    id: string;
    print_status: string;
    print_status_updated_at: string | null;
  },
  isNew: boolean,
): Promise<PrintOutcome> {
  // "failed" is either PrintKit's own verdict, which creating the job again
  // does not requeue, or our note that the job never reached it. The two look
  // alike, so unless the job is known to be new the order is not called queued:
  // its callback reports a label that does print.
  if (order.print_status === "failed") {
    if (!isNew) return { status: "retried" };
    await replaceFailedStatus(
      service,
      order,
      "queued",
      new Date().toISOString(),
    );
    return { status: "queued" };
  }

  // Conditioned on the order still being in its pre-print state so a
  // genuine terminal status from the print-status callback route (which
  // may land inside the tiny race window before this write runs) can
  // never be overwritten back to 'queued'.
  const { error } = await service
    .from("orders")
    .update({
      print_status: "queued",
      print_status_updated_at: new Date().toISOString(),
    })
    .eq("id", order.id)
    .eq("print_status", "not_required");
  if (error) logStatusUpdateFailure(error);
  return { status: "queued" };
}

/**
 * Fires a printkit job-creation call for this order — best-effort, same
 * never-affects-the-result contract as notifyVendorTelegram above. It never
 * throws; the outcome is for the one caller that answers a vendor (reprint),
 * the automatic callers ignore it. Does its
 * own orders.id lookup: place_order's RPC output has no order id (only
 * order_number/booth_id/access_token — see
 * supabase/migrations/0075_place_order_customer_phone.sql), and printkit's
 * print_jobs.source_ref needs the real id (globally unique), not
 * order_number (only unique per booth_id). Gated on the booth's own
 * print_enabled — a vendor who hasn't opted in never fires this call.
 *
 * `requeue` is for the vendor's own reprint: a failed label is then requeued in
 * printkit. Automatic callers leave it off, so a label that failed is only
 * printed again when a person asks.
 *
 * On a successful job creation, also marks this order's own print_status
 * 'queued' — without this, print_status stays 'not_required' for the
 * entire in-flight window (printkit only calls back on a TERMINAL status,
 * printed/failed — see Task 3's updatePrintJobStatus), which would make
 * the column lie about a job that's genuinely in progress. Best-effort,
 * same fire-and-forget contract as the createPrintJob call itself.
 */
export async function notifyPrintkit(
  boothId: string,
  orderNumber: string,
  options?: { requeue?: boolean },
): Promise<PrintOutcome> {
  const found: { orderId?: string } = {};
  const outcome = await sendToPrintkit(boothId, orderNumber, found, options);
  if (outcome.status === "failed" && isPrintFault(outcome.reason))
    await recordNotifyFailure("print", { boothId, orderId: found.orderId });
  return outcome;
}

/** A plan without labels, or a deployment without PrintKit, is not a fault. */
function isPrintFault(reason: FailReason): boolean {
  if (reason === "not_entitled") return false;
  return reason !== "unreachable" || printkitConfigured();
}

async function sendToPrintkit(
  boothId: string,
  orderNumber: string,
  found: { orderId?: string },
  options?: { requeue?: boolean },
): Promise<PrintOutcome> {
  try {
    const service = await createServiceClient();
    const { data: booth } = await service
      .from("booths")
      .select("vendor_id, print_enabled")
      .eq("id", boothId)
      .maybeSingle();
    if (!booth) {
      console.error("notifyPrintkit: booth lookup found nothing");
      return failed("error");
    }
    if (!booth.print_enabled) return skipped("printing_off");
    // Labels are a counter-ops feature; a lapsed plan skips them so the
    // customer's order is unaffected.
    if (!(await vendorHasCounterOps(service, booth.vendor_id)))
      return skipped("no_plan");

    const { data: order } = await service
      .from("orders")
      .select(
        "id, customer_name, status, payment_status, items, created_at, print_status, print_status_updated_at, is_test",
      )
      .eq("booth_id", boothId)
      .eq("order_number", orderNumber)
      .maybeSingle();
    if (!order) {
      console.error("notifyPrintkit: order lookup found nothing");
      return failed("error");
    }
    found.orderId = order.id;

    const skip = skipReason(order);
    if (skip) return skipped(skip);

    const requeued = await requeueFailedLabel(
      service,
      { vendorId: booth.vendor_id, boothId },
      order,
      options?.requeue,
    );
    if (requeued && requeued !== "no_job") return requeued;

    const labels = orderLabels(order.items);
    if (labels === null) {
      console.error("notifyPrintkit: invalid or oversized order items");
      await markPrintFailed(service, order.id);
      return failed("invalid_items");
    }
    if (labels.length === 0) return skipped("nothing_to_print");

    // Print the SAME number the vendor's board, the TV display, and the
    // customer's own status page all show. Printing the raw permanent number
    // here would hand the customer a ticket whose last digit doesn't match
    // anything staff or the customer see on screen, breaking a physical
    // pickup-shelf-slot workflow keyed on it.
    const labelOrderNumber = await vendorFacingOrderNumber(
      service,
      booth.vendor_id,
      boothId,
      { orderNumber, createdAt: order.created_at },
    );

    const queuePosition = await openOrdersAheadPlusOne(
      service,
      boothId,
      order.created_at,
    );

    const result = await createPrintJob({
      vendorId: booth.vendor_id,
      orderId: order.id,
      boothId,
      // The order's own stored name, not the caller's argument -- placeOrder
      // passes the same value it just wrote, but a caller-controlled string
      // would let anyone who knows a real (boothId, orderNumber) pair print
      // arbitrary text under that order's identity.
      customerName: order.customer_name,
      orderNumber: labelOrderNumber,
      labels,
      queuePosition,
    });

    // Identical batch retries reuse their children. A 409 means a legacy
    // single-label job already owns this reference and must be preserved.
    if (!result.ok && result.status !== 409) {
      console.error("notifyPrintkit: createPrintJob failed", result.status);
      await markPrintFailed(service, order.id);
      return failed(refusalReason(result));
    }

    return recordCreatedJob(service, order, requeued === "no_job" && result.ok);
  } catch (err) {
    console.error("notifyPrintkit failed", errorName(err));
    return failed("error");
  }
}
