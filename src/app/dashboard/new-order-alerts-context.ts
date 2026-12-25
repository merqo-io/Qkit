"use client";

import { createContext, useContext } from "react";
import type { OrderAlerter } from "./use-new-order-alerts";

export type OrderAlertsContextValue = {
  alerter: OrderAlerter;
  soundSuspended: boolean;
};

export const OrderAlertsContext = createContext<OrderAlertsContextValue | null>(
  null,
);

export function useOrderAlertsContext(): OrderAlertsContextValue {
  const value = useContext(OrderAlertsContext);
  if (!value) throw new Error("NewOrderAlertsProvider is missing");
  return value;
}
