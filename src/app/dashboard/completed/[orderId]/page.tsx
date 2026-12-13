import { PageContainer } from "@merqo/ui";
import { notFound } from "next/navigation";
import { createServerClient } from "@/lib/supabase/server";
import { requireEntitledVendor } from "@/lib/supabase/get-entitlement";
import { numberingStateForOwnBooths } from "@/lib/own-booth-numbering";
import { baselineFor } from "@/lib/numbering-baselines";
import { displayOrderNumber } from "@/lib/orders";
import { sgtYesterdayStartIso } from "@/lib/tz";
import {
  fetchOrderDetail,
  orderIdSchema,
  printkitHistoryUrl,
} from "@/lib/vendor-orders/order-detail";
import { NumbersDegradedBanner } from "../../board-sections";
import { OrderDetailView } from "./order-detail-view";

export const revalidate = 0;

export default async function OrderDetailPage({
  params,
}: {
  params: Promise<{ orderId: string }>;
}) {
  const { orderId } = await params;
  const parsed = orderIdSchema.safeParse(orderId);
  if (!parsed.success) notFound();

  const { vendor, entitlement } = await requireEntitledVendor();
  const windowStartIso =
    entitlement.statsRanges.length > 1 ? null : sgtYesterdayStartIso();
  const supabase = await createServerClient();

  const result = await fetchOrderDetail(supabase, parsed.data, windowStartIso);
  if (result.kind === "not_found") notFound();
  if (result.kind === "error") {
    return (
      <PageContainer width="full">
        <p role="alert" className="text-sm text-destructive">
          Could not load this order. Refresh to try again.
        </p>
      </PageContainer>
    );
  }

  const { order } = result.detail;
  let numberLabel = order.order_number;
  let degraded = false;
  if (order.order_number && vendor.board_settings.daily_order_number_reset) {
    const state = await numberingStateForOwnBooths([order.booth_id]);
    degraded = Boolean(state.degraded);
    const baseline = baselineFor(
      order.created_at,
      state.baselines[order.booth_id],
    );
    if (baseline !== null) {
      numberLabel = displayOrderNumber(order.order_number, baseline);
    }
  }

  return (
    <PageContainer width="full">
      <>
        {degraded && <NumbersDegradedBanner />}
        <OrderDetailView
          detail={result.detail}
          numberLabel={numberLabel}
          printkitUrl={printkitHistoryUrl(process.env.NEXT_PUBLIC_PRINTKIT_URL)}
        />
      </>
    </PageContainer>
  );
}
