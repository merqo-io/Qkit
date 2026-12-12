-- When the customer tapped "I'm here" on an arrival-confirmation booth
-- (confirmArrival, status-actions.ts). The board's ticket timer counts from this
-- moment instead of created_at, because food is only started on arrival.
-- Written by the service-role client only, so authenticated's column-scoped
-- UPDATE grant (0088) deliberately does not include it. NULL for every order
-- that never went through the arrival step.
ALTER TABLE qkit.orders
  ADD COLUMN arrived_at timestamptz;
