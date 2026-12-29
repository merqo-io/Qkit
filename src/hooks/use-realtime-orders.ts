"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type Dispatch,
  type RefObject,
  type SetStateAction,
} from "react";
import { createClient } from "@/lib/supabase/client";
import {
  applyRealtimeOrderEvent,
  parseRealtimeOrderEvent,
  type RealtimeOrderEvent,
} from "@/lib/realtime-orders";
import { BOARD_ORDER_COLUMNS, isTerminal } from "@/lib/orders";
import type { BoardOrder } from "@/lib/types";

export type RealtimeStatus = "connecting" | "connected" | "disconnected";

let channelSeq = 0;

const FALLBACK_POLL_MS = 15_000;
// A read that hangs must not stop the polling for good, or leave a healthy
// channel with no poll to replace it.
const FALLBACK_STALL_MS = 60_000;

function subscribeOnline(notify: () => void) {
  window.addEventListener("online", notify);
  window.addEventListener("offline", notify);
  return () => {
    window.removeEventListener("online", notify);
    window.removeEventListener("offline", notify);
  };
}

// A phone that dropped signal or slept can come back before the socket
// reports anything, so the browser's own signals trigger a refetch too.
function useOnlineResync(resync: () => Promise<void>): boolean {
  const online = useSyncExternalStore(
    subscribeOnline,
    () => navigator.onLine,
    () => true,
  );
  const resyncRef = useRef(resync);
  useEffect(() => {
    resyncRef.current = resync;
  });
  useEffect(() => {
    const onOnline = () => void resyncRef.current();
    const onVisible = () => {
      if (document.visibilityState === "visible") void resyncRef.current();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);
  return online;
}

// While the channel is down nothing else brings orders in. A poll waits for the
// one before it: each resync discards the older read, so overlapping polls on a
// slow network would never deliver anything.
function useFallbackPoll(resync: () => Promise<void>, active: boolean) {
  const resyncRef = useRef(resync);
  useEffect(() => {
    resyncRef.current = resync;
  });
  useEffect(() => {
    if (!active) return;
    let readingSince: number | null = null;
    const timer = setInterval(() => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (readingSince !== null && now - readingSince < FALLBACK_STALL_MS)
        return;
      readingSince = now;
      // A stalled read settling late must not release the newer poll's claim.
      void resyncRef.current().finally(() => {
        if (readingSince === now) readingSince = null;
      });
    }, FALLBACK_POLL_MS);
    return () => clearInterval(timer);
  }, [active]);
}

// A read is owed when a read failed or stalled, or a change never reached the
// list, so it may hold closed orders that a healthy channel will never mention
// again. `missedChanges` keeps a read already in flight from settling the debt:
// it started too early to hold the change. The fallback poll coalesces a burst.
function useOwedRead() {
  const [readOwed, setReadOwed] = useState(false);
  const missedChanges = useRef(0);
  const oweRead = useCallback(() => {
    missedChanges.current++;
    setReadOwed(true);
  }, []);
  return { readOwed, setReadOwed, missedChanges, oweRead };
}

// router.refresh() hands over a new server read without remounting the board.
// It only adds or updates: a refetch owns removals, and an order deleted while
// the server was reading must not come back.
function useRefreshedOrders(
  initialOrders: BoardOrder[],
  setOrders: Dispatch<SetStateAction<BoardOrder[]>>,
  changedAt: RefObject<Map<string, number>>,
) {
  useEffect(() => {
    setOrders((prev) => {
      const byId = new Map(prev.map((order) => [order.id, order]));
      let changed = false;
      for (const row of initialOrders) {
        const existing = byId.get(row.id);
        if (
          existing
            ? row.updated_at <= existing.updated_at
            : changedAt.current.has(row.id)
        )
          continue;
        byId.set(row.id, row);
        changed = true;
      }
      return changed ? [...byId.values()] : prev;
    });
  }, [initialOrders, setOrders, changedAt]);
}

// Absence removes stale active rows, unless realtime changed that id during the
// read. Terminal history stays for the passed-over indicators.
function mergeSnapshot(
  prev: BoardOrder[],
  data: BoardOrder[],
  changedAt: Map<string, number>,
  snapshotVersion: number,
): BoardOrder[] {
  const snapshotIds = new Set(data.map((row) => row.id));
  const changedDuringRead = (id: string) =>
    (changedAt.get(id) ?? 0) > snapshotVersion;
  const byId = new Map(
    prev
      .filter(
        (order) =>
          isTerminal(order.status) ||
          snapshotIds.has(order.id) ||
          changedDuringRead(order.id),
      )
      .map((order) => [order.id, order]),
  );
  // Remembered so a slower server render cannot add a removed order back.
  for (const order of prev) {
    if (!byId.has(order.id) && !changedAt.has(order.id))
      changedAt.set(order.id, 0);
  }
  for (const row of data) {
    if (changedDuringRead(row.id)) continue;
    const existing = byId.get(row.id);
    if (!existing || row.updated_at >= existing.updated_at)
      byId.set(row.id, row);
  }
  return [...byId.values()];
}

// Every non-terminal order of these booths, or null once a newer read has
// started. Throws when a page cannot be loaded.
async function readActiveOrders(
  supabase: ReturnType<typeof createClient>,
  boothIds: string[],
  superseded: () => boolean,
): Promise<BoardOrder[] | null> {
  const data: BoardOrder[] = [];
  let afterId: string | null = null;
  // Keyset paging cannot skip the next row when an earlier order completes.
  while (true) {
    let query = supabase
      .from("orders")
      .select(BOARD_ORDER_COLUMNS)
      .in("booth_id", boothIds)
      .not("status", "in", "(completed,cancelled)")
      .order("id");
    if (afterId !== null) query = query.gt("id", afterId);
    const { data: page, error } = await query.limit(1000);
    if (superseded()) return null;
    if (error || !page) throw new Error("Could not load active orders");
    if (page.length === 0) return data;
    data.push(...page);
    afterId = page[page.length - 1].id;
  }
}

export function useRealtimeOrders(
  boothIds: string[],
  initialOrders: BoardOrder[],
  // Any change to the order set: the order's booth for an insert or update,
  // null when the booth is unknown (a delete) or after a resync, which can
  // carry changes to any booth.
  onChange?: (boothId: string | null) => void,
  {
    retryUntilSynced = false,
    onEvent,
  }: {
    // For a caller with no server-read initialOrders: keep polling until one
    // read has landed, even while the channel is up.
    retryUntilSynced?: boolean;
    // Each live change as it arrives, before any read has landed too.
    onEvent?: (event: RealtimeOrderEvent) => void;
  } = {},
): {
  orders: BoardOrder[];
  status: RealtimeStatus;
  online: boolean;
  synced: boolean;
  // For a change this device made, in case its live event never arrives.
  oweRead: () => void;
} {
  const [orders, setOrders] = useState<BoardOrder[]>(initialOrders);
  const [status, setStatus] = useState<RealtimeStatus>("connecting");
  // True once one full read of the active orders is in `orders`.
  const [synced, setSynced] = useState(false);
  const { readOwed, setReadOwed, missedChanges, oweRead } = useOwedRead();
  const supabase = createClient();
  const filterString = useMemo(() => boothIds.join(","), [boothIds]);
  const eventVersion = useRef(0);
  const changedAt = useRef(new Map<string, number>());
  const resyncVersion = useRef(0);

  // Hold the latest callback in a ref so a fresh closure each render doesn't
  // force a channel re-subscribe.
  const onChangeRef = useRef(onChange);
  const onEventRef = useRef(onEvent);
  useEffect(() => {
    onChangeRef.current = onChange;
    onEventRef.current = onEvent;
  });

  // Re-fetch the active-order set (mirrors the dashboard server query in
  // dashboard/page.tsx) to heal any events missed while the socket was down.
  // RLS scopes it to the vendor's own booths.
  const resync = useCallback(async () => {
    if (boothIds.length === 0) return;
    const snapshotVersion = eventVersion.current;
    const requestVersion = ++resyncVersion.current;
    const missedBefore = missedChanges.current;
    const superseded = () => requestVersion !== resyncVersion.current;
    const stall = setTimeout(() => {
      if (!superseded()) setReadOwed(true);
    }, FALLBACK_STALL_MS);
    let data: BoardOrder[] | null;
    try {
      data = await readActiveOrders(supabase, boothIds, superseded);
    } catch (error) {
      console.error("useRealtimeOrders resync failed", error);
      if (!superseded()) setReadOwed(true);
      return;
    } finally {
      clearTimeout(stall);
    }
    if (!data || superseded()) return;
    setOrders((prev) =>
      mergeSnapshot(prev, data, changedAt.current, snapshotVersion),
    );
    setSynced(true);
    // A change that arrived mid-read may be missing from this snapshot.
    if (missedChanges.current === missedBefore) setReadOwed(false);
    onChangeRef.current?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the supabase client is stable; only the booth filter matters
  }, [filterString]);

  useEffect(() => {
    if (boothIds.length === 0) return;
    const requests = resyncVersion;
    // removeChannel is async and channel() reuses a same-topic channel, so a
    // StrictMode remount on a fixed topic would adopt the channel being torn
    // down. A unique topic per run, plus the flag below, isolates each run.
    let active = true;

    const channel = supabase
      .channel(`vendor-orders:${++channelSeq}`)
      .on(
        "postgres_changes",
        {
          event: "*",
          schema: "qkit",
          table: "orders",
          filter: `booth_id=in.(${filterString})`,
        },
        (payload) => {
          if (!active) return;
          // Realtime payloads are untrusted — validate before use.
          const event = parseRealtimeOrderEvent(payload);
          // The change is real even so. Left to the poll: reading per event
          // would let a burst keep superseding reads before any lands.
          if (!event) {
            oweRead();
            return;
          }
          const id = event.type === "DELETE" ? event.id : event.order.id;
          changedAt.current.set(id, ++eventVersion.current);
          setOrders((prev) => applyRealtimeOrderEvent(prev, event));
          onEventRef.current?.(event);
          onChangeRef.current?.(
            event.type === "DELETE" ? null : event.order.booth_id,
          );
        },
      )
      // Every subscription reconciles, including the SSR-to-hydration gap.
      .subscribe((channelStatus) => {
        if (!active) return;
        if (channelStatus === "SUBSCRIBED") {
          setStatus("connected");
          void resync();
        } else if (
          channelStatus === "CHANNEL_ERROR" ||
          channelStatus === "TIMED_OUT" ||
          channelStatus === "CLOSED"
        ) {
          setStatus("disconnected");
          console.warn("useRealtimeOrders channel status:", channelStatus);
        }
      });

    return () => {
      active = false;
      requests.current++;
      supabase.removeChannel(channel);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the supabase client and setOrders are stable; only the booth filter re-subscribes
  }, [filterString]);

  useRefreshedOrders(initialOrders, setOrders, changedAt);
  useFallbackPoll(
    resync,
    (status !== "connected" || readOwed || (retryUntilSynced && !synced)) &&
      boothIds.length > 0,
  );
  const online = useOnlineResync(resync);

  return { orders, status, online, synced, oweRead };
}
