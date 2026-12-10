import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ADVANCE } from "@/lib/orders";
import {
  advanceOrder,
  revertOrderAdvance,
  restoreAutoCompleted,
} from "@/app/dashboard/order-advance-actions";
import {
  bumpOrder,
  cancelOrder as cancelOrderAction,
  markOrderNoShow,
} from "@/app/dashboard/order-cancel-actions";
import { useAsyncAction } from "@/hooks/use-async-action";
import type { BoardOrder, OrderStatus } from "@/lib/types";
import { useUndoWindow } from "./use-undo-window";

type ActionResult<T> =
  | ({ success: true } & T)
  | { success: false; error: string };

function runToasting<T>(
  run: ReturnType<typeof useAsyncAction>["run"],
  call: Promise<ActionResult<T>>,
  onSuccess?: (res: { success: true } & T) => void,
) {
  return run(async () => {
    const res = await call;
    if (!res.success) toast.error(res.error);
    else onSuccess?.(res);
  });
}

// Failure is captured and rethrown after run() so the in-flight flag
// still gates the bump/advance buttons while the dialog, not run(),
// decides how the error is shown.
async function cancelOrderOrThrow(
  run: ReturnType<typeof useAsyncAction>["run"],
  orderId: string,
  onCancelled: () => void,
) {
  let failure: Error | null = null;
  await run(async () => {
    const res = await cancelOrderAction(orderId).catch(() => null);
    if (!res?.success) {
      failure = new Error(res?.error ?? "");
      return;
    }
    onCancelled();
  });
  if (failure) throw failure;
}

// A rejected server action (offline, dropped request) would otherwise vanish
// silently. Nothing is applied optimistically, so `restore` just puts the card
// back on its real status. Only transport failures offer Retry (there is
// deliberately no offline queue); other throws get a plain error toast.
function isTransportFailure(error: unknown): boolean {
  return (
    error instanceof TypeError ||
    (typeof navigator !== "undefined" && navigator.onLine === false)
  );
}

function useGuardedRun(restore: () => void) {
  const { pending, run: runAction } = useAsyncAction();
  const inFlight = useRef(false);
  const restoreRef = useRef(restore);
  useEffect(() => {
    restoreRef.current = restore;
  });
  function run(fn: () => Promise<void>, isRetry = false): Promise<void> {
    if (isRetry && inFlight.current) return Promise.resolve();
    inFlight.current = true;
    return runAction(async () => {
      try {
        await fn();
      } catch (error) {
        restoreRef.current();
        if (isTransportFailure(error)) {
          toast.error("Could not reach the server. Check your connection.", {
            action: { label: "Retry", onClick: () => void run(fn, true) },
          });
        } else {
          toast.error("Something went wrong. Try again.");
        }
      } finally {
        inFlight.current = false;
      }
    });
  }
  return { pending, run };
}

/**
 * The ticket's local state and every mutation it can make. All mutations go
 * through validated server actions (the order-*-actions.ts files); the DB
 * enforces ownership (RLS) and column integrity (a freeze trigger).
 */
export function useOrderCardActions({
  order,
  undoMs,
  onUndoWindowChange,
}: {
  order: BoardOrder;
  undoMs: number;
  onUndoWindowChange?: (orderId: string, active: boolean) => void;
}) {
  const [status, setStatus] = useState<OrderStatus>(order.status);
  // Resync to the (realtime-updated) prop when it actually changes value, so a
  // remote status change (another device advancing/cancelling) reflects on the
  // card. An optimistic local setStatus doesn't change the prop, so it survives
  // until its own realtime echo arrives and this no-ops.
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- syncs local state to the prop until its realtime echo arrives
    setStatus(order.status);
  }, [order.status]);
  const payStatus = order.payment_status;
  // An instant "bumped" state for the vendor who tapped it, superseded by the
  // realtime-updated prop once that echo arrives (or reflecting another
  // session's bump immediately, without waiting on this one's own tap).
  const [bumpedLocally, setBumpedLocally] = useState(false);
  const bumped =
    bumpedLocally ||
    (order.priority_bumped_at !== null &&
      order.priority_bumped_at !== undefined);
  const { pending: updating, run } = useGuardedRun(() =>
    setStatus(order.status),
  );

  const { pendingUndo, setPendingUndo, openUndoWindow, stopTimer } =
    useUndoWindow(order.id, undoMs, onUndoWindowChange);

  function advanceStatus() {
    if (!ADVANCE[status]) return;
    const revertTo = status;
    const prevPaymentStatus = order.payment_status;
    return run(async () => {
      const res = await advanceOrder(order.id, revertTo);
      if (!res.success) {
        toast.error(res.error);
      } else {
        setStatus(res.status);
        // Instant tap, no confirm gate — a short undo window is the recovery
        // path instead (see undoMs). onUndoWindowChange keeps a just-
        // completed order on the active board for this window; without it,
        // the realtime echo of this very write would filter the card off the
        // board before the vendor could react to a mis-tap.
        openUndoWindow({
          revertTo,
          revertFrom: res.status,
          prevPaymentStatus,
        });
      }
    });
  }

  function undoAdvance() {
    if (!pendingUndo) return;
    const pending = pendingUndo;
    const orderId = order.id;
    stopTimer();
    return run(async () => {
      const res = await revertOrderAdvance(
        orderId,
        pending.revertTo,
        pending.revertFrom,
        pending.prevPaymentStatus,
      );
      if (!res.success) {
        toast.error(res.error);
      } else {
        setStatus(res.status);
      }
      // Clearing the local pendingUndo is enough to restore this card's own
      // buttons — status is no longer terminal, so `closed` already flips
      // false. Releasing the board's keep-alive override is delayed instead
      // of immediate: the board's `orders` (realtime-sourced) still reads
      // "completed" until THIS revert's own echo lands, so releasing right
      // away risks a one-frame flicker where the card gets filtered off the
      // board before it flips back.
      setPendingUndo(null);
      setTimeout(() => onUndoWindowChange?.(orderId, false), 1000);
    });
  }

  function bump() {
    return runToasting(run, bumpOrder(order.id), () => setBumpedLocally(true));
  }

  function restoreToReady() {
    return runToasting(run, restoreAutoCompleted(order.id), (res) =>
      setStatus(res.status),
    );
  }

  const cancel = () =>
    cancelOrderOrThrow(run, order.id, () => setStatus("cancelled"));

  // A server refusal (e.g. a payment in progress) is toasted with its own
  // message and the dialog closes; only a transport failure rethrows so the
  // dialog shows its generic error. Never both.
  const noShow = async () => {
    let transportFailed = false;
    await run(async () => {
      const res = await markOrderNoShow(order.id).catch(() => null);
      if (!res) {
        transportFailed = true;
        return;
      }
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setStatus("cancelled");
      toast.success("Marked as not collected");
    });
    if (transportFailed) throw new Error("");
  };

  return {
    status,
    payStatus,
    bumped,
    updating,
    pendingUndo,
    advanceStatus,
    undoAdvance,
    bump,
    restoreToReady,
    cancel,
    noShow,
  };
}
