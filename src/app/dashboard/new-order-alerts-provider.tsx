"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSelectedLayoutSegment } from "next/navigation";
import { useRealtimeOrders } from "@/hooks/use-realtime-orders";
import { createClient } from "@/lib/supabase/client";
import type { RealtimeOrderEvent } from "@/lib/realtime-orders";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { resolveAlertNumbers } from "./alert-number-actions";
import { OrderAlertsContext } from "./new-order-alerts-context";
import {
  useOrderAlerter,
  type AlertSource,
  type OrderAlerter,
} from "./use-new-order-alerts";
import { useSoundUnlock } from "./use-sound-unlock";

const NO_ORDERS: BoardOrder[] = [];
// A toast that names the permanent number beats one that never shows.
const NUMBER_LOOKUP_TIMEOUT_MS = 3000;

function lookUpNumbers(ids: string[]): Promise<Record<string, string>> {
  let timer: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("timed out")),
      NUMBER_LOOKUP_TIMEOUT_MS,
    );
  });
  return Promise.race([resolveAlertNumbers(ids), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

// The vendor's daily number for each order, resolved on the server because the
// board that works it out is not on screen. A failed or slow lookup shows the
// permanent number, as vendorFacingOrderNumber does.
async function dailyNumbers(orders: BoardOrder[]): Promise<string[]> {
  let found: Record<string, string> = {};
  try {
    found = await lookUpNumbers(orders.map((o) => o.id));
  } catch (error) {
    console.error("alert order numbers failed", error);
  }
  return orders.map((o) => found[o.id] ?? o.order_number!);
}

// The dashboard's own subscription, for pages other than the board.
function AwayOrderListener({
  boothIds,
  alerter,
}: {
  boothIds: string[];
  alerter: OrderAlerter;
}) {
  // Ids inserted while listening. The change feed carries no old row, so this
  // is how an update is known to be the one that first numbers an order.
  const inserted = useRef(new Set<string>());
  const onEvent = (event: RealtimeOrderEvent) => {
    if (event.type === "DELETE") return;
    if (event.type === "INSERT") inserted.current.add(event.order.id);
    if (inserted.current.has(event.order.id))
      alerter.observeArrival(event.order);
  };
  const { orders, synced } = useRealtimeOrders(boothIds, NO_ORDERS, undefined, {
    retryUntilSynced: true,
    onEvent,
  });
  useEffect(() => {
    if (synced) alerter.observeSnapshot(orders);
  }, [orders, synced, alerter]);
  return null;
}

// A sign-out from another tab leaves this page open with its subscription.
function useSignedOut(): boolean {
  const [signedOut, setSignedOut] = useState(false);
  useEffect(() => {
    const { data } = createClient().auth.onAuthStateChange((event) => {
      if (event === "SIGNED_OUT") setSignedOut(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);
  return signedOut;
}

// The route decides, not whether the board has rendered yet: behind loading.tsx
// it can mount long after the layout. No segment means the board's own page.
function AwayOrders(props: { boothIds: string[]; alerter: OrderAlerter }) {
  const onBoardPage = useSelectedLayoutSegment() === null;
  const signedOut = useSignedOut();
  return onBoardPage || signedOut ? null : <AwayOrderListener {...props} />;
}

/**
 * The dashboard's one new-order alerter. The board feeds it while it is on
 * screen; on every other page it listens for the vendor's own booths itself.
 */
export function NewOrderAlertsProvider({
  booths,
  boardSettings,
  children,
}: {
  // The signed-in vendor's own booths, never everything RLS lets them read.
  booths: { id: string; name: string }[];
  boardSettings: BoardSettings;
  children: React.ReactNode;
}) {
  const router = useRouter();
  const awayValue = (): AlertSource => ({
    boardSettings,
    boothName: new Map(booths.map((b) => [b.id, b.name])),
    numbers: (orders) =>
      boardSettings.daily_order_number_reset
        ? dailyNumbers(orders)
        : orders.map((o) => o.order_number!),
    openBoard: () => router.push("/dashboard"),
  });
  const awaySource = useRef<AlertSource>(awayValue());
  useEffect(() => {
    awaySource.current = awayValue();
  });

  const alerter = useOrderAlerter(awaySource);
  const soundSuspended = useSoundUnlock();
  const value = useMemo(
    () => ({ alerter, soundSuspended }),
    [alerter, soundSuspended],
  );
  const boothIds = booths.map((b) => b.id);

  return (
    <OrderAlertsContext.Provider value={value}>
      {children}
      {boothIds.length > 0 && (
        <AwayOrders boothIds={boothIds} alerter={alerter} />
      )}
    </OrderAlertsContext.Provider>
  );
}
