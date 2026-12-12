import {
  needsPaymentReview,
  isTerminal,
  sortActiveOrders,
  type AgeSortOrder,
} from "@/lib/orders";
import type { BoardOrder } from "@/lib/types";
import type { BoothView } from "./board-booths";

/**
 * The orders on the board, oldest or newest first. A QR order still waiting on
 * its payment stays off, and a terminal one stays on only while its undo
 * window is open.
 */
export function activeOrders(
  orders: BoardOrder[],
  undoWindowIds: ReadonlySet<string>,
  sortOrder: AgeSortOrder,
) {
  return sortActiveOrders(
    orders.filter(
      (o) =>
        (!isTerminal(o.status) || undoWindowIds.has(o.id)) &&
        !(o.payment_status === "pending" && o.source === "qr"),
    ),
    sortOrder,
  );
}

/**
 * The visible orders split into the board's three columns and the id groups the
 * batch controls act on.
 */
export function groupVisibleOrders(
  visible: BoardOrder[],
  booths: BoothView[],
  selectedIds: ReadonlySet<string>,
) {
  const preparingIds = visible
    .filter((o) => o.status === "preparing")
    .map((o) => o.id);
  const readyIds = visible.filter((o) => o.status === "ready").map((o) => o.id);
  const batchableIds = [...preparingIds, ...readyIds];
  // Arrival alone does not accept an order into preparation.
  const incoming = visible.filter(
    (o) =>
      o.status === "pending" ||
      o.status === "confirmed" ||
      o.status === "cancelled",
  );
  const preparing = visible.filter((o) => o.status === "preparing");
  // A picked-up order stays in Ready for its undo window. With the Ready
  // column off the board appends this list to Preparing, so Undo stays reachable.
  const ready = visible.filter(
    (o) => o.status === "ready" || o.status === "completed",
  );
  // Incoming orders one tap can start together: nothing to check on them
  // first. An order whose payment is unconfirmed needs a look at its proof,
  // and a booth that waits for the customer's arrival is waiting on purpose.
  const waitsForArrival = new Set(
    booths.filter((b) => b.requires_arrival_confirm).map((b) => b.id),
  );
  const pickupScan = new Set(
    booths.filter((b) => b.pickup_scan_enabled).map((b) => b.id),
  );
  const startableIds = incoming
    .filter(
      (o) =>
        o.status === "pending" &&
        !needsPaymentReview(o.status, o.payment_status) &&
        !waitsForArrival.has(o.booth_id),
    )
    .map((o) => o.id);
  return {
    preparingIds,
    readyIds,
    batchableIds,
    allSelected: batchableIds.every((id) => selectedIds.has(id)),
    // Counted against what is on the board now, not the raw selection: an
    // order ticked while preparing may have been marked ready from another
    // device.
    tickedPreparing: preparingIds.filter((id) => selectedIds.has(id)),
    tickedReady: readyIds.filter((id) => selectedIds.has(id)),
    // What a batch undo hands back to revertOrderAdvance for each order.
    paymentById: new Map(visible.map((o) => [o.id, o.payment_status])),
    incoming,
    preparing,
    ready,
    waitsForArrival,
    pickupScan,
    startableIds,
  };
}

type BoothChoice = { id: string; walkup_default?: boolean };

/**
 * The booth a booth dialog (walk-up order, customer screen) opens on. A
 * filtered tab names the booth outright; otherwise it follows what the vendor
 * is using: the only open booth, then the one last picked on this device, then
 * the walk-up booth, then the first open one. Picking the first listed booth
 * blindly sent walk-up orders to the wrong stall.
 */
export function defaultBoardBoothId<T extends BoothChoice>(
  booths: T[],
  effectiveFilter: string,
  boothIsActive: (b: T) => boolean,
  lastBoothId: string | null,
): string | undefined {
  if (effectiveFilter !== "all") return effectiveFilter;
  const active = booths.filter(boothIsActive);
  if (active.length === 1) return active[0].id;
  const last = active.find((b) => b.id === lastBoothId);
  if (last) return last.id;
  const walkup = active.find((b) => b.walkup_default);
  if (walkup) return walkup.id;
  return (active[0] ?? booths[0])?.id;
}

/**
 * The booth the walk-up dialog should open on at load, or undefined for no
 * auto-open. Event mode (walkup_default) is per booth, so the dialog must
 * follow the booth being viewed: a filtered board opens only for a live
 * walk-up booth, and the all-booths board only when every live booth is a
 * walk-up booth. One walk-up booth among QR booths used to pop the dialog
 * over every vendor's load.
 */
export function walkupAutoOpenBoothId<T extends BoothChoice>(
  booths: T[],
  effectiveFilter: string,
  boothIsActive: (b: T) => boolean,
): string | undefined {
  const active = booths.filter(boothIsActive);
  if (effectiveFilter !== "all") {
    return active.find((b) => b.id === effectiveFilter && b.walkup_default)?.id;
  }
  if (active.length === 0 || !active.every((b) => b.walkup_default)) {
    return undefined;
  }
  return active[0].id;
}
