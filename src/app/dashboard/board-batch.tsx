"use client";

import { useCallback, useRef, useState } from "react";
import { toast } from "sonner";
import { undoToast } from "@merqo/ui";
import { Button } from "@merqo/ui/primitives";

import { Hint } from "@/components/widgets/hint";
import { advanceOrder, revertOrderAdvance } from "./order-advance-actions";
import type { BoardOrder, PaymentStatus } from "@/lib/types";

/**
 * Batch fulfillment advances preparing→ready or ready→completed, with an
 * expected-status guard on each order. Payment confirmation stays separate.
 */
// Heights here are the compact ones a mouse gets. On a touch device the
// `pointer: coarse` rule in globals.css raises every one of these to 44px.
export const BATCH_BUTTON = "rounded-full";

// Opens select mode. It sits in the Preparing and Ready headers, the columns
// a batch acts on, with a tap-to-open hint.
export function SelectButton({ onStart }: { onStart: () => void }) {
  return (
    <div className="flex items-center">
      <Button
        variant="outline"
        size="sm"
        className={BATCH_BUTTON}
        onClick={onStart}
      >
        Select
      </Button>
      <Hint label="About Select">
        Tick several preparing or ready orders, or all of them, and mark them
        ready or picked up in one tap.
      </Hint>
    </div>
  );
}

// Select mode's controls, floating over the bottom of the board so turning it
// on does not push every ticket down: Cancel, Select all (which flips to Clear
// all once everything is ticked) and the action itself, whose count is the
// confirmation. "Mark N Ready" is for the ticked orders still being made,
// "Complete N" for the ticked ones already ready; both show only when
// both kinds are ticked, which is the end-of-event case. With nothing ticked
// the action slot asks for a pick instead of offering "Mark 0". The bottom
// padding clears the home indicator on a phone.
export function SelectionBar({
  readyCount,
  pickupCount,
  allSelected,
  busy,
  onCancel,
  onToggleAll,
  onMarkReady,
  onMarkPickedUp,
}: {
  // Ticked orders that are still preparing, and ticked orders that are ready.
  readyCount: number;
  pickupCount: number;
  allSelected: boolean;
  busy: boolean;
  onCancel: () => void;
  onToggleAll: () => void;
  onMarkReady: () => void;
  onMarkPickedUp: () => void;
}) {
  const nothingTicked = readyCount === 0 && pickupCount === 0;
  return (
    <div
      role="toolbar"
      aria-label="Selected orders"
      data-selection-bar=""
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-background/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-(--shadow-bar-lift) backdrop-blur-md"
    >
      <div className="mx-auto flex max-w-3xl flex-wrap items-center gap-2">
        <Button variant="outline" className={BATCH_BUTTON} onClick={onCancel}>
          Cancel
        </Button>
        <Button
          variant="outline"
          className={BATCH_BUTTON}
          onClick={onToggleAll}
        >
          {allSelected ? "Clear all" : "Select all"}
        </Button>
        <div className="ml-auto flex flex-wrap justify-end gap-2">
          {nothingTicked && (
            <Button className={BATCH_BUTTON} disabled>
              Pick orders
            </Button>
          )}
          {readyCount > 0 && (
            <Button
              className={BATCH_BUTTON}
              disabled={busy}
              onClick={onMarkReady}
            >
              Mark {readyCount} ready
            </Button>
          )}
          {pickupCount > 0 && (
            <Button
              className={BATCH_BUTTON}
              disabled={busy}
              onClick={onMarkPickedUp}
            >
              Complete {pickupCount}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// How long the Undo toast stays up: long enough to notice a mistake across the
// several orders one batch tap moves.
const UNDO_MS = 8000;

// The statuses a batch can move on from, each with where it goes and how the
// toast says so.
type BatchStep = "pending" | "preparing" | "ready";
const BATCH_NEXT = {
  pending: "preparing",
  preparing: "ready",
  ready: "completed",
} as const;

function batchDoneMessage(step: BatchStep, count: number): string {
  const orders = `${count} order${count === 1 ? "" : "s"}`;
  if (step === "pending") return `Started ${orders}`;
  return step === "preparing"
    ? `Marked ${orders} ready`
    : `Completed ${orders}`;
}

// A completed ticket has left the board, so its way back is in History.
function undoFailedMessage(from: BatchStep, failed: number): string {
  const orders = `${failed} order${failed === 1 ? "" : "s"}`;
  if (from !== "ready")
    return `${orders} couldn't be put back. Check the board.`;
  return failed === 1
    ? "Couldn't put the order back. Open it in History to move it back."
    : `${orders} couldn't be put back. Open them in History to move them back.`;
}

type UndoCallbacks = {
  // Runs once every attempt has answered or failed.
  onSettled?: () => void;
  // Runs only when the server confirmed every revert.
  onAllReverted?: () => void;
};

/** Walk a batch back the one step it was just moved. */
async function undoAdvanced(
  ids: string[],
  from: BatchStep,
  paymentById: ReadonlyMap<string, PaymentStatus>,
  { onSettled, onAllReverted }: UndoCallbacks,
) {
  const to = BATCH_NEXT[from];
  const results = await Promise.allSettled(
    ids.map((id) =>
      revertOrderAdvance(id, from, to, paymentById.get(id) ?? "not_required"),
    ),
  );
  const ok = results.filter(
    (r) => r.status === "fulfilled" && r.value.success,
  ).length;
  const failed = results.length - ok;
  // Owed even when nothing was confirmed: a lost response can hide a committed
  // Undo.
  onSettled?.();
  if (failed === 0) onAllReverted?.();
  if (ok > 0) toast.success(`Put ${ok} order${ok === 1 ? "" : "s"} back`);
  if (failed > 0) toast.error(undoFailedMessage(from, failed));
}

/**
 * The toast that walks `ids` back the step they just made. It holds everything
 * it needs, so Undo still works once their tickets have left the board.
 */
export function offerAdvanceUndo(
  ids: string[],
  from: BatchStep,
  paymentById: ReadonlyMap<string, PaymentStatus>,
  callbacks: UndoCallbacks = {},
) {
  undoToast({
    message: batchDoneMessage(from, ids.length),
    duration: UNDO_MS,
    onUndo: () => undoAdvanced(ids, from, paymentById, callbacks),
  });
}

// An order the batch control can act on: one step from done either way.
export function isBatchable(order: BoardOrder): boolean {
  return order.status === "preparing" || order.status === "ready";
}

export function useBatchSelection(onOwnAction?: () => void) {
  const [selectMode, setSelectMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const toggleSelect = useCallback((id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);
  const [advancing, setAdvancing] = useState(false);
  const advancingRef = useRef(false);
  // Moves each of `ids` one step on (advanceOrder: incoming to started,
  // preparing to ready, ready to completed) and unticks them. Anything else still ticked stays ticked,
  // so a mixed selection is finished with the other button; unticking the
  // ones just moved is what stops a second tap from moving them again.
  async function advanceSelected(
    ids: string[],
    expectedStatus: BatchStep,
    paymentById: ReadonlyMap<string, PaymentStatus>,
  ) {
    if (advancingRef.current) return;
    advancingRef.current = true;
    setAdvancing(true);
    try {
      const results = await Promise.allSettled(
        ids.map((id) => advanceOrder(id, expectedStatus)),
      );
      const moved = ids.filter((_, i) => {
        const r = results[i];
        return r.status === "fulfilled" && r.value.success;
      });
      const ok = moved.length;
      const failed = results.length - ok;
      // One tap moved many orders, and a customer watching theirs sees it
      // change, so the same tap has to be reversible in one tap.
      // Owed even when nothing was confirmed: a lost response can hide a
      // committed step.
      onOwnAction?.();
      if (ok > 0) {
        offerAdvanceUndo(moved, expectedStatus, paymentById, {
          onSettled: onOwnAction,
        });
      }
      // A rejected request never got the server's answer (dropped signal), so
      // only those are offered a retry. The expected status makes a retry of
      // an order that did land a harmless stale-state refusal.
      const dropped = ids.filter((_, i) => results[i].status === "rejected");
      if (failed > 0) {
        const message = `${failed} order${failed === 1 ? "" : "s"} couldn't be updated`;
        if (dropped.length > 0)
          toast.error(message, {
            action: {
              label: "Retry",
              onClick: () =>
                void advanceSelected(dropped, expectedStatus, paymentById),
            },
          });
        else toast.error(message);
      }
      const left = new Set(selectedIds);
      for (const id of ids) left.delete(id);
      setSelectedIds(left);
      if (left.size === 0) setSelectMode(false);
    } finally {
      advancingRef.current = false;
      setAdvancing(false);
    }
  }
  return {
    selectMode,
    setSelectMode,
    selectedIds,
    setSelectedIds,
    toggleSelect,
    advancing,
    advanceSelected,
  };
}
