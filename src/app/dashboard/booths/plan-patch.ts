// What a booth save writes for the columns a plan gates. Kept out of
// actions.ts, where every export would be a Server Action.

// The booth-wide daily total is a stock cap, the same entitlement as the
// per-item sold-out limit, so a plan without it cannot set one. A limit
// already stored is left alone, though: the key is left out of the update
// rather than nulled, so saving a booth's name does not silently switch off
// a limit the stall is relying on. Removing it is always allowed, so a vendor
// is never stuck with a limit they cannot change. The per-order limit is for
// every tier.
export function dailyCapPatch(
  entitlement: { stockCaps: boolean },
  cap: number | null,
  creating: boolean,
): { daily_cup_cap?: number | null } {
  if (entitlement.stockCaps) return { daily_cup_cap: cap };
  if (cap === null || creating) return { daily_cup_cap: null };
  return {};
}

// Labels are a counter-ops feature. Without it a switch left on is kept as it
// is stored (the key is left out), and turning it off always works.
export function printPatch(
  entitlement: { counterOps: boolean },
  enabled: boolean,
  creating: boolean,
): { print_enabled?: boolean } {
  if (entitlement.counterOps || !enabled) return { print_enabled: enabled };
  return creating ? { print_enabled: false } : {};
}
