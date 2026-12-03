# PayKit

## Purpose

Endpoint the sibling PayKit product calls into: the inbound half of the
QKit↔PayKit payment integration. The outbound half, QKit asking PayKit for a
checkout or a status, is `@/lib/paykit/client.ts`, not a route.
Machine-to-machine (no user session).

## Contents

- `payment-status/` — `POST` endpoint PayKit calls after a payment's status
  changes; see its own README.

## Connectivity

Guarded by `paykitCallbackBearerOk(request)` from `@/lib/qkit-paykit-auth`: a
plain shared-secret bearer check against `PAYKIT_CALLBACK_SECRET`, with no
`kit_slug:` prefix, since PayKit is the only caller. It is a different secret
from `PAYKIT_KIT_SECRET`, which authenticates QKit's own calls to PayKit.

## Parent

[api](../README.md)
