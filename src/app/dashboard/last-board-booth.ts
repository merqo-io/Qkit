const KEY = "qkit:last-board-booth";

/** The booth last used in a walk-up or customer-screen dialog on this device. */
export function readLastBoardBooth(): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeLastBoardBooth(boothId: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(KEY, boothId);
  } catch {
    return;
  }
}
