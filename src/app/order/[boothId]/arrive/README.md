# arrive

## Purpose

Where the arrival poster on a booth's counter points (`/order/{boothId}/arrive`),
for booths that hold prep until the customer arrives. Public, with no order
number or token in the URL.

## Contents

- `page.tsx` — reads the booth with the service client. A booth that does not
  exist or does not hold prep gets a plain notice. The method comes from
  `readArrivalMethods`, so a database without migration 0159 reads as `tap`.
- `arrive-check-in.tsx` — `ArriveCheckIn({ boothId, method })`: takes the orders
  this phone saved (`@/lib/recent-orders`), asks each one's status with
  `pollOrder`, and offers the ones still `pending`. Only a tap calls
  `confirmArrival`; loading the page never does.

There is deliberately no field for typing an order number: public order actions
need the per-order token so numbers cannot be enumerated.
