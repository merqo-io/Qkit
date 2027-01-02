import { notFound, redirect } from "next/navigation";
import { requestOrigin } from "@/lib/request-origin";
import dynamic from "next/dynamic";
// eslint-disable-next-line no-restricted-imports -- anonymous customer flow; the order token or booth id is the credential
import { createServiceClient } from "@/lib/supabase/server";
import { readArrivalMethods } from "@/lib/arrival-method";
import {
  getOrCreateVendorProfile,
  type VendorProfile,
} from "@/lib/merqo/vendor-profile";
import { ThemedTicket } from "@/components/widgets/ticket";
import { orderHasPricing } from "@/lib/utils";

import {
  orderBoothIdSchema,
  orderNumberSchema,
  orderTokenSchema,
  parseOrderItems,
  parseSocialLinks,
  resolveSocialLinks,
} from "@/lib/schemas";
import { isStaleOrderView, isTerminal } from "@/lib/orders";
import type { OrderStatus } from "@/lib/types";
import { resolveOrderDisplay } from "@/lib/order-display";
import { FeedbackForm } from "@/components/widgets/feedback-form";
import { OrderStatusPoller } from "./order-status-poller";
import { EarnLink } from "./earn-link";
import { ReceiptEmail } from "./receipt-email";
import { emailAvailable } from "@/lib/email/resend";
import { getCustomerConnectStatus } from "@/lib/merqo/customer-notify";
import { TelegramConnect } from "./telegram-connect";
import { TelegramTapBeacon } from "./telegram-tap-beacon";
import { PoweredByMerqo } from "@/components/order/powered-by-merqo";
import { showPoweredByMerqo } from "@/lib/powered-by";
import { loadCardTheme } from "./load-card-theme";
import {
  OrderButton,
  OrderHeader,
  OrderLines,
  PickupQr,
  SocialFollow,
  payTag,
} from "./order-ticket-parts";

// showPay is false for most orders (queue-only booths, or once payment is a
// moot point), so PayPanel shouldn't ship in every order-status page's JS.
const PayPanel = dynamic(() => import("./pay-panel").then((m) => m.PayPanel));

// The connect row only makes sense while the order is still waiting: once it
// is ready, completed or cancelled the moment has passed. Merqo's status is
// read once so the row and the alert pill agree; null means merqo could not be
// reached and the row is left out.
async function telegramState(
  order: { id: string; status: OrderStatus },
  vendorId: string | null | undefined,
  ref: { boothId: string; orderNumber: string; token: string },
) {
  const connected =
    vendorId && !isTerminal(order.status) && order.status !== "ready"
      ? await getCustomerConnectStatus(vendorId, `qkit:${order.id}`)
      : null;
  return {
    telegramConnected: connected,
    telegramRow:
      connected === null ? null : (
        <TelegramConnect connected={connected} {...ref} />
      ),
  };
}

interface Props {
  params: Promise<{ boothId: string; orderNumber: string }>;
  searchParams: Promise<{ t?: string; src?: string }>;
}

export const revalidate = 0;

/**
 * Vendor-level default social links, so a booth without its own override
 * still shows the vendor's. Unlike get-entitlement's fail-loud convention, a
 * failure here must NOT take down the page: this is a customer holding a
 * valid, paid order link, and the vendor-level links are a decorative
 * footer, not load-bearing — degrade to null (booth-only links, or none) on
 * any RPC error rather than throw.
 */
async function loadVendorProfile(
  supabase: Awaited<ReturnType<typeof createServiceClient>>,
  vendorId: string,
): Promise<VendorProfile | null> {
  try {
    return await getOrCreateVendorProfile(supabase, vendorId, null);
  } catch (err) {
    console.error(
      "order-status: vendor profile read failed",
      err instanceof Error ? err.message : err,
    );
    return null;
  }
}

/**
 * A repeat customer's browser can restore an earlier visit's status URL, so
 * this page can be a live-looking view of an order served weeks ago (see
 * isStaleOrderView in @/lib/orders). The number shown is then that old order's
 * permanent one, which will not match the number the vendor is calling, and
 * marking today's order ready changes nothing on it.
 *
 * Kept out of the component body because reading the clock during render is
 * impure (react-hooks/purity), even in a server component that renders once
 * per request.
 */
function resolveStaleView(createdAt: string): boolean {
  return isStaleOrderView(createdAt, Date.now());
}

async function resolveOrigin(): Promise<string> {
  return (await requestOrigin()) ?? "https://qkit.example";
}

// Undefined is the poller's default, 'tap'.
async function loadArrivalMethod(
  supabase: Parameters<typeof readArrivalMethods>[0],
  boothId: string,
  holdsPrep: boolean | undefined,
) {
  if (!holdsPrep) return undefined;
  const methods = await readArrivalMethods(supabase, [boothId]);
  // A failed read must not put the tap button on a counter-scan booth.
  return methods ? methods[boothId] : "unknown";
}

export default async function OrderStatusPage({ params, searchParams }: Props) {
  const { boothId, orderNumber } = await params;
  const { t: token, src } = await searchParams;

  // Validate the route params AND the per-order token before the query. booth_id
  // is not secret (it's in the URL a customer gets), and order numbers are short
  // sequential per-booth strings — the unguessable `token` is what authorizes the
  // read, so without a valid one there's nothing to show (closes the enumeration
  // of other customers' orders at the same booth).
  if (
    !orderBoothIdSchema.safeParse(boothId).success ||
    !orderNumberSchema.safeParse(orderNumber).success ||
    !token ||
    !orderTokenSchema.safeParse(token).success
  )
    notFound();

  // Service client bypasses RLS — customers are unauthenticated
  const supabase = await createServiceClient();

  // Both reads key only on the route params, so fetch them together instead of
  // serially (one round-trip of latency, not two) on this hot status page. The
  // order read also matches the token, so a wrong/guessed number returns nothing.
  const [{ data: order, error: orderError }, { data: booth }] =
    await Promise.all([
      supabase
        .from("orders")
        .select(
          "id, booth_id, order_number, customer_name, items, status, total_cents, discount_code, discount_cents, discount_label, payment_status, payment_method_kind, paid_at, print_status, created_at, ready_at, completed_at, updated_at, source, auto_completed, cancel_reason",
        )
        .eq("booth_id", boothId)
        .eq("order_number", orderNumber)
        .eq("access_token", token)
        .maybeSingle(),
      supabase
        .from("booths")
        .select(
          "name, vendor_id, social_links, requires_arrival_confirm, pickup_scan_enabled",
        )
        .eq("id", boothId)
        .single(),
    ]);

  // A real read error must not masquerade as "order doesn't exist" — that's a
  // false 404 stranding a customer who holds a valid link during a DB/network
  // blip. Let the error boundary show a retryable error; only a genuine no-row
  // (maybeSingle → null, no error) is a true 404.
  if (orderError)
    throw new Error(`order status read failed: ${orderError.message}`);
  if (!order || order.order_number === null || order.order_number === undefined)
    notFound();

  // A still-unclaimed payment belongs on /pay, not here (stale bookmark guard).
  if (order.payment_status === "pending") {
    redirect(`/order/${boothId}/pay?t=${token}`);
  }

  const arrivalMethod = await loadArrivalMethod(
    supabase,
    boothId,
    booth?.requires_arrival_confirm,
  );

  // Vendor-level default links, so a booth without its own override still
  // shows the vendor's. Small extra query (not embeddable via Promise.all
  // above — it depends on booth.vendor_id) but this page isn't a hot path.
  const [vendorProfile, poweredBy, cardTheme] = booth?.vendor_id
    ? await Promise.all([
        loadVendorProfile(supabase, booth.vendor_id),
        showPoweredByMerqo(booth.vendor_id),
        loadCardTheme(supabase, booth.vendor_id),
      ])
    : [null, false, "clean" as const];
  const socialLinks = resolveSocialLinks(
    booth?.social_links ? parseSocialLinks(booth.social_links) : null,
    parseSocialLinks(vendorProfile?.social_links ?? null),
  );

  const headingNumber = booth?.vendor_id
    ? await resolveOrderDisplay(supabase, boothId, booth.vendor_id, {
        orderNumber: order.order_number,
        createdAt: order.created_at,
      })
    : order.order_number;

  // Self-checkout pickup is set per booth (migration 0104).
  const pickupUrl =
    order.status === "ready" && booth?.pickup_scan_enabled === true
      ? `${await resolveOrigin()}/order/${boothId}/${orderNumber}?t=${token}`
      : null;

  const staleView = resolveStaleView(order.created_at);
  // A past order: one that is finished, or one reopened long after it was
  // placed whatever state it was left in. Either way it must not pass for a
  // live order at the counter.
  const past = staleView || isTerminal(order.status);

  const { telegramRow, telegramConnected } = await telegramState(
    order,
    booth?.vendor_id,
    { boothId, orderNumber, token },
  );

  const items = parseOrderItems(order.items);
  const priced = orderHasPricing(items);

  // Show the pay panel for any payment-expected, non-cancelled order (NOT
  // isTerminal: a completed order still shows PayPanel's "confirmed" state).
  const showPay =
    order.payment_status !== "not_required" && order.status !== "cancelled";

  const top = (
    <>
      <OrderHeader
        number={headingNumber}
        customerName={order.customer_name}
        boothName={booth?.name}
        past={past}
        stale={staleView}
        status={order.status}
        placedAt={order.created_at}
        completedAt={order.completed_at}
      />

      {staleView ? (
        <div className="space-y-2 px-[18px] text-center">
          <p className="font-display text-xl font-semibold text-balance">
            This is not today&apos;s order
          </p>
          <p className="text-base text-balance text-muted-foreground">
            Your phone reopened an earlier one. It is kept here as a receipt and
            cannot be collected again.
          </p>
        </div>
      ) : (
        <OrderStatusPoller
          boothId={boothId}
          orderNumber={orderNumber}
          displayNumber={headingNumber}
          token={token}
          initialStatus={order.status}
          boothName={booth?.name ?? "Your order"}
          placedAt={order.created_at}
          completedAt={order.completed_at}
          // The kitchen status (pending→…→completed) and payment status
          // (pending→claimed→confirmed) advance independently — a vendor can
          // mark an order preparing/ready before the customer has paid. Don't
          // let the status text claim progress that implies payment is
          // settled when it isn't.
          awaitingPayment={showPay && order.payment_status !== "confirmed"}
          paymentSent={
            order.payment_status === "claimed" ||
            order.payment_status === "confirmed"
          }
          cancelReason={order.cancel_reason}
          requiresArrivalConfirm={booth?.requires_arrival_confirm ?? false}
          arrivalMethod={arrivalMethod}
          telegramRow={telegramRow}
          telegramConnected={telegramConnected === true}
          paySlot={
            showPay && (
              <PayPanel
                boothId={boothId}
                orderNumber={orderNumber}
                token={token}
                initialStatus={order.payment_status}
              />
            )
          }
          pickupSlot={<PickupQr url={pickupUrl} number={headingNumber} />}
          pickupScan={booth?.pickup_scan_enabled === true}
        />
      )}
    </>
  );

  const bottom = (
    <>
      <OrderLines
        items={items}
        priced={priced}
        totalCents={order.total_cents}
        discountCode={order.discount_code}
        discountCents={order.discount_cents}
        discountLabel={order.discount_label}
        tag={payTag(order, { past, stale: staleView })}
      />

      {order.status !== "cancelled" && emailAvailable() && (
        <ReceiptEmail
          boothId={boothId}
          orderNumber={orderNumber}
          token={token}
        />
      )}

      <SocialFollow links={socialLinks} boothName={booth?.name} />
    </>
  );

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-sm flex-col px-5 pt-4 pb-5">
      {src === "tg" && (
        <TelegramTapBeacon
          boothId={boothId}
          orderNumber={orderNumber}
          token={token}
        />
      )}
      <ThemedTicket theme={cardTheme} top={top} bottom={bottom} />

      <div className="pt-3">
        <OrderButton
          boothId={boothId}
          again={past}
          items={items}
          customerName={order.customer_name}
        />
      </div>

      {/* Only once the order is done, not while still in progress — a
          request made mid-task is both more annoying and yields lower-
          quality responses than the same ask made after completion. */}
      {order.status === "completed" && (
        <div className="mt-6">
          <FeedbackForm
            source="customer"
            boothId={boothId}
            orderNumber={orderNumber}
            token={token}
            prompt="How was ordering here?"
          />
        </div>
      )}

      {order.status === "completed" && booth?.vendor_id && (
        <div className="mt-4 flex justify-center">
          <EarnLink orderId={order.id} vendorId={booth.vendor_id} />
        </div>
      )}
      {poweredBy && <PoweredByMerqo />}
    </div>
  );
}
