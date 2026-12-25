"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useRealtimeOrders } from "@/hooks/use-realtime-orders";
import { createClient } from "@/lib/supabase/client";
import type { BoardOrder, BoardSettings } from "@/lib/types";
import { resolveAlertNumbers } from "./alert-number-actions";
import { OrderAlertsContext } from "./new-order-alerts-context";
import {
  useOrderAlerter,
  type AlertSource,
  type OrderAlerter,
  type ProvidedAlerter,
} from "./use-new-order-alerts";
import { useSoundUnlock } from "./use-sound-unlock";

const NO_ORDERS: BoardOrder[] = [];

// The vendor's daily number for each order, resolved on the server because the
// board that works it out is not on screen. A failed lookup shows the permanent
// number, as vendorFacingOrderNumber does.
async function dailyNumbers(orders: BoardOrder[]): Promise<string[]> {
  let found: Record<string, string> = {};
  try {
    found = await resolveAlertNumbers(orders.map((o) => o.id));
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
  const { orders, synced } = useRealtimeOrders(
    boothIds,
    NO_ORDERS,
    undefined,
    true,
  );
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

function AwayOrders(props: { boothIds: string[]; alerter: OrderAlerter }) {
  return useSignedOut() ? null : <AwayOrderListener {...props} />;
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

  const base = useOrderAlerter(awaySource);
  const [boardMounted, setBoardMounted] = useState(false);
  // The board's effects run before this one, so a page that opens on the board
  // never subscribes twice.
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setReady(true), 0);
    return () => clearTimeout(timer);
  }, []);
  const alerter = useMemo<ProvidedAlerter>(
    () => ({ ...base, setBoardMounted }),
    [base],
  );
  const soundSuspended = useSoundUnlock();
  const value = useMemo(
    () => ({ alerter, soundSuspended }),
    [alerter, soundSuspended],
  );
  const boothIds = booths.map((b) => b.id);

  return (
    <OrderAlertsContext.Provider value={value}>
      {children}
      {ready && !boardMounted && boothIds.length > 0 && (
        <AwayOrders boothIds={boothIds} alerter={alerter} />
      )}
    </OrderAlertsContext.Provider>
  );
}
