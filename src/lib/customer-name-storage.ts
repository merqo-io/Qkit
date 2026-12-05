const KEY = "qkit:customer-name";

/**
 * The name a customer last ordered under, remembered on this device so the
 * checkout sheet can prefill it. Best-effort: SSR and private mode (storage
 * throws) just mean the customer types it again.
 */
export function loadCustomerName(): string {
  if (typeof window === "undefined") return "";
  try {
    return window.localStorage.getItem(KEY) ?? "";
  } catch {
    return "";
  }
}

export function saveCustomerName(name: string): void {
  if (typeof window === "undefined") return;
  const trimmed = name.trim();
  if (trimmed.length === 0) return;
  try {
    window.localStorage.setItem(KEY, trimmed);
  } catch {
    return;
  }
}
