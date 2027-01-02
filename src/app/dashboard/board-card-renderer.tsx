import type { CardTheme } from "@/lib/card-theme";
import { OrderCard } from "@/components/board/order-card";
import type { CheckPaymentTarget } from "@/components/board/check-payment-dialog";
import {
  baselineFor,
  type NumberingBaselines,
} from "@/lib/numbering-baselines";
import { displayOrderNumber } from "@/lib/orders";
import type { OptionCodes } from "@/lib/ticket";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { isNil } from "@/lib/utils";
import { isBatchable } from "./board-batch";

export interface CardRenderContext {
  baselinesByBooth: Record<string, NumberingBaselines>;
  dayStartIso: string;
  overtaken: ReadonlySet<string>;
  optionCodes: Record<string, OptionCodes>;
  multiBooth: boolean;
  boothName: Map<string, string>;
  boothColor: Map<string, string>;
  boardSettings: BoardSettings;
  onOwnAction: () => void;
  onCheckPayment: (target: CheckPaymentTarget) => void;
  selectMode: boolean;
  selectedIds: ReadonlySet<string>;
  onToggleSelect: (id: string) => void;
  waitsForArrival: ReadonlySet<string>;
  pickupScan: ReadonlySet<string>;
  printsLabels: ReadonlySet<string>;
  cardTheme: CardTheme;
}

export function readyAutoClearMs(
  boardSettings: BoardSettings,
  boothId: string,
  pickupScan: ReadonlySet<string>,
) {
  if (pickupScan.has(boothId)) return null;
  const min = boardSettings.ready_auto_clear_min;
  return min !== null && min !== undefined ? min * 60_000 : null;
}

/** The same number the ticket shows, for an order the pop-up moves on to. */
export function checkTarget(
  order: BoardOrder,
  numbering: Pick<CardRenderContext, "baselinesByBooth" | "dayStartIso">,
): CheckPaymentTarget {
  return {
    orderId: order.id,
    number: isNil(order.order_number)
      ? null
      : displayOrderNumber(
          order.order_number,
          baselineFor(
            order.created_at,
            numbering.baselinesByBooth[order.booth_id],
            numbering.dayStartIso,
          ),
        ),
    customerName: order.customer_name,
  };
}

export function renderBoardCard(ctx: CardRenderContext, order: BoardOrder) {
  if (isNil(order.order_number)) return null;
  const { boardSettings } = ctx;
  return (
    <OrderCard
      key={order.id}
      order={order}
      displayNumber={displayOrderNumber(
        order.order_number,
        baselineFor(
          order.created_at,
          ctx.baselinesByBooth[order.booth_id],
          ctx.dayStartIso,
        ),
      )}
      overtaken={ctx.overtaken.has(order.id)}
      optionCodes={ctx.optionCodes[order.booth_id]}
      boothName={ctx.multiBooth ? ctx.boothName.get(order.booth_id) : undefined}
      boothColor={ctx.boothColor.get(order.booth_id)}
      agingMin={boardSettings.aging_min}
      overdueMin={boardSettings.overdue_min}
      readyAutoClearMs={readyAutoClearMs(
        boardSettings,
        order.booth_id,
        ctx.pickupScan,
      )}
      selectable={ctx.selectMode && isBatchable(order)}
      selected={ctx.selectedIds.has(order.id)}
      onToggleSelect={ctx.onToggleSelect}
      theme={ctx.cardTheme}
      printsLabels={ctx.printsLabels.has(order.booth_id)}
      onOwnAction={ctx.onOwnAction}
      onCheckPayment={ctx.onCheckPayment}
      awaitingArrival={
        order.status === "pending" && ctx.waitsForArrival.has(order.booth_id)
      }
    />
  );
}
