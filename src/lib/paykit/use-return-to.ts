"use client";

import { useSyncExternalStore } from "react";

function neverChanges() {
  return () => {};
}

function currentPage(): string {
  const { origin, pathname, search } = window.location;
  return `${origin}${pathname}${search}`;
}

/** This page's address as paykit's way back, null on the server render. */
export function useReturnTo(): string | null {
  return useSyncExternalStore(neverChanges, currentPage, () => null);
}
