// A hard navigation, because a client-side one RSC-fetches /pay, whose
// redirect to paykit is cross-origin; Next then reloads /pay, rendering it
// (and calling createCheckout) a second time.
export function goToPay(boothId: string, token: string) {
  const url = new URL(`/order/${boothId}/pay`, window.location.origin);
  url.searchParams.set("t", token);
  window.location.assign(url);
}
