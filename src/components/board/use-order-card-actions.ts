import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ADVANCE, MOVE_BACK } from "@/lib/orders";
import {
  advanceOrder,
  revertOrderAdvance,
  reprintLabel,
} from "@/app/dashboard/order-advance-actions";
import {
  bumpOrder,
  cancelOrder as cancelOrderAction,
  markOrderNoShow,
} from "@/app/dashboard/order-cancel-actions";
import { checkInCustomer } from "@/app/dashboard/arrival-actions";
import { offerAdvanceUndo } from "@/app/dashboard/board-batch";
import { useAsyncAction } from "@/hooks/use-async-action";
import type { BoardOrder, OrderStatus } from "@/lib/types";

type ActionResult<T> =
  | ({ success: true } & T)
  | { success: false; error: string };

// Takes a function, not a promise, so that Retry reaches the server again: a
// promise already rejected only rejects again.
function runToasting<T>(
  run: ReturnType<typeof useAsyncAction>["run"],
  call: () => Promise<ActionResult<T>>,
  onSuccess?: (res: { success: true } & T) => void,
) {
  return run(async () => {
    const res = await call();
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

// Does not depend on the ticket staying mounted: a completed ticket can leave the
// board before the server answers, and its Undo still has to be offered.
// `setStatus` is a state setter, which does nothing once the ticket is gone.
async function advanceTicket(
  order: BoardOrder,
  expected: OrderStatus,
  setStatus: (status: OrderStatus) => void,
  onOwnAction: (() => void) | undefined,
): Promise<void> {
  let res: Awaited<ReturnType<typeof advanceOrder>>;
  try {
    res = await advanceOrder(order.id, expected);
  } finally {
    // A dropped response can hide a committed change, and so can a refusal
    // that answers its retry.
    onOwnAction?.();
  }
  if (!res.success) {
    toast.error(res.error);
    return;
  }
  // Before the toast exists, so an Undo always has the last word.
  setStatus(res.status);
  if (res.status === "completed")
    offerAdvanceUndo(
      [order.id],
      "ready",
      new Map([[order.id, order.payment_status]]),
      {
        onSettled: onOwnAction,
        // With the live updates lost the prop never changes, so the resync
        // effect cannot bring the ticket's status back.
        onAllReverted: () => setStatus("ready"),
      },
    );
}

/**
 * The ticket's local state and every mutation it can make. All mutations go
 * through validated server actions (the order-*-actions.ts files); the DB
 * enforces ownership (RLS) and column integrity (a freeze trigger).
 */
export function useOrderCardActions({
  order,
  onOwnAction,
}: {
  order: BoardOrder;
  // Called after each change the server accepted from this ticket, and after an
  // advance that was refused or never answered, which may still have committed.
  onOwnAction?: () => void;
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

  // A tap moves the card at once: nothing is held back for an undo, so the
  // vendor never waits on a timer. A completed ticket leaves the board, which is
  // why its way back is a toast and not the menu.
  function advanceStatus() {
    if (!ADVANCE[status]) return;
    const expected = status;
    return run(() => advanceTicket(order, expected, setStatus, onOwnAction));
  }

  function moveBack() {
    const revertTo = MOVE_BACK[status];
    if (!revertTo) return;
    const revertFrom = status;
    return run(async () => {
      const res = await revertOrderAdvance(
        order.id,
        revertTo,
        revertFrom,
        order.payment_status,
      );
      if (!res.success) {
        toast.error(res.error);
        return;
      }
      setStatus(res.status);
      onOwnAction?.();
    });
  }

  function reprint() {
    return runToasting(
      run,
      () => reprintLabel(order.id),
      (res) => {
        onOwnAction?.();
        if (res.notice) toast.info(res.notice);
        else toast.success("Label sent to the printer");
      },
    );
  }

  function checkIn() {
    return runToasting(
      run,
      () => checkInCustomer(order.id),
      (res) => {
        setStatus(res.status);
        onOwnAction?.();
      },
    );
  }

  function bump() {
    return runToasting(
      run,
      () => bumpOrder(order.id),
      () => {
        setBumpedLocally(true);
        onOwnAction?.();
      },
    );
  }

  const cancel = () =>
    cancelOrderOrThrow(run, order.id, () => {
      setStatus("cancelled");
      onOwnAction?.();
    });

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
      onOwnAction?.();
      toast.success("Marked as not collected");
    });
    if (transportFailed) throw new Error("");
  };

  return {
    status,
    payStatus,
    bumped,
    updating,
    advanceStatus,
    moveBack,
    reprint,
    bump,
    checkIn,
    cancel,
    noShow,
  };
}
