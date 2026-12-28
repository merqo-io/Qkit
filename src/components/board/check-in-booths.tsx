"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";

const CheckInBooths = createContext<ReadonlySet<string>>(new Set());

/**
 * The booths whose tickets offer "Customer is here": those that hold prep and
 * confirm arrival by a counter scan. A ticket rendered outside this offers it
 * nowhere.
 */
export function CheckInBoothsProvider({
  boothIds,
  children,
}: {
  boothIds: string[];
  children: ReactNode;
}) {
  const value = useMemo(() => new Set(boothIds), [boothIds]);
  return <CheckInBooths value={value}>{children}</CheckInBooths>;
}

export function useCanCheckIn(boothId: string): boolean {
  return useContext(CheckInBooths).has(boothId);
}
