"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { usePolling } from "@merqo/ui";
import type { BoardSettings } from "@/lib/types";
import {
  sweepReadyOrders,
  sweepAbandonedPayments,
  sweepExpiredPendingOrders,
  reconcilePayments,
} from "./order-sweep-actions";
import { reconcilePrintStatuses } from "./print-reconcile-actions";
import type { BoothView } from "./board-booths";
import { walkupAutoOpenBoothId } from "./board-derive";

/**
 * Order ids currently inside an OrderCard undo window (see order-card.tsx) —
 * kept on the active board even once their status is terminal, so the undo
 * affordance a vendor just tapped doesn't get yanked out from under them by
 * the realtime echo of the very write it's offering to undo.
 */
export function useUndoWindowIds() {
  const [undoWindowIds, setUndoWindowIds] = useState<Set<string>>(new Set());
  const handleUndoWindowChange = useCallback(
    (orderId: string, active: boolean) => {
      setUndoWindowIds((prev) => {
        if (active === prev.has(orderId)) return prev;
        const next = new Set(prev);
        if (active) next.add(orderId);
        else next.delete(orderId);
        return next;
      });
    },
    [],
  );
  return { undoWindowIds, handleUndoWindowChange };
}

/**
 * Event-mode setup (migration 0080): a walkup_default booth means staff
 * enter every order directly, so open the walk-up dialog the moment the
 * board loads instead of waiting for a "New order" tap. It follows the
 * booth being viewed (see walkupAutoOpenBoothId): a filtered board opens
 * for a live walk-up booth, the all-booths board only when every live booth
 * is walk-up, so a QR booth next to a walk-up one is never covered. Runs
 * once on mount only, so closing the dialog doesn't reopen it on a later
 * render (e.g. after toggling a booth active/inactive). The board filter
 * always starts at "all", so the mount-time value is the settled one.
 */
export function useWalkupAutoOpen(
  booths: BoothView[],
  filter: string,
  boothIsActive: (b: BoothView) => boolean,
  open: () => void,
): void {
  const autoOpenedWalkup = useRef(false);
  useEffect(() => {
    if (autoOpenedWalkup.current) return;
    if (walkupAutoOpenBoothId(booths, filter, boothIsActive) !== undefined) {
      autoOpenedWalkup.current = true;
      open();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- deps are intentionally limited to the booth list
  }, []);
}

/**
 * Auto-clear sweep for stale 'ready' orders (board_settings.
 * ready_auto_clear_min) — a plain periodic tick, not tied to any local
 * state. The board's own realtime channel already reflects whatever this
 * flips, so no client-side merge is needed here.
 *
 * Abandoned-payment sweep: cancels pending QR orders older than 30 minutes.
 * Unconditional (no vendor setting gate) — this is baseline hygiene, not an
 * opt-in preference. Separate from the ready-orders sweep since its condition
 * and frequency may differ in the future.
 *
 * Payment reconcile: asks paykit about orders still awaiting payment, so a
 * lost callback repairs itself while a board is open.
 *
 * Print reconcile: the same repair for a label whose PrintKit callback was
 * lost and so still reads as queued.
 */
export function useOrderSweeps(boardSettings: BoardSettings): void {
  usePolling(
    useCallback(async () => {
      await sweepReadyOrders();
    }, []),
    {
      intervalMs: 30_000,
      enabled:
        boardSettings.ready_auto_clear_min !== null &&
        boardSettings.ready_auto_clear_min !== undefined,
    },
  );

  usePolling(
    useCallback(async () => {
      await sweepAbandonedPayments();
    }, []),
    { intervalMs: 30_000, enabled: true },
  );

  usePolling(
    useCallback(async () => {
      await reconcilePayments();
    }, []),
    { intervalMs: 30_000, enabled: true },
  );

  usePolling(
    useCallback(async () => {
      await reconcilePrintStatuses();
    }, []),
    { intervalMs: 30_000, enabled: true },
  );

  usePolling(
    useCallback(async () => {
      await sweepExpiredPendingOrders();
    }, []),
    {
      intervalMs: 30_000,
      enabled: boardSettings.pending_expire_min !== null,
    },
  );
}
