-- Migration 0151: place_order gives a payment-first order a four-letter pay
-- code (no I or O), leaves numbered orders without one, and the freeze trigger
-- keeps it fixed. Fixtures roll back.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
values ('01510000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'paycode-vendor@test.local');
insert into qkit.vendors (id)
values ('01510000-0000-0000-0000-000000000001');
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
values ('01510000-0000-0000-0000-000000000001', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, payment, menu_items) values
  ('01510000-0000-0000-0000-0000000000b1', '01510000-0000-0000-0000-000000000001',
   'Pay first', 'payCodeP1', '{"kind":"paynow"}',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":500}]'),
  ('01510000-0000-0000-0000-0000000000b2', '01510000-0000-0000-0000-000000000001',
   'Counter', 'payCodeC1', null,
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":500}]');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  $$ select qkit.place_order('payCodeP1', 'Pay one',
       '[{"menuItemId":"coffee","quantity":1}]',
       '01510000-0000-0000-0000-0000000000c1') $$,
  'a payment-first order is placed');
select lives_ok(
  $$ select qkit.place_order('payCodeC1', 'Counter one',
       '[{"menuItemId":"coffee","quantity":1}]',
       '01510000-0000-0000-0000-0000000000c2') $$,
  'a counter order is placed');
reset role;

select matches(
  (select pay_code from qkit.orders where idempotency_key = '01510000-0000-0000-0000-0000000000c1'),
  '^[A-HJ-NP-Z]{4}$', 'a payment-first order gets a four-letter code without I or O');
select is(
  (select order_number from qkit.orders where idempotency_key = '01510000-0000-0000-0000-0000000000c1'),
  null, 'the payment-first order still has no number');
select is(
  (select pay_code from qkit.orders where idempotency_key = '01510000-0000-0000-0000-0000000000c2'),
  null, 'a numbered order gets no pay code');

select throws_ok(
  $$ update qkit.orders set pay_code = 'ABCD'
     where idempotency_key = '01510000-0000-0000-0000-0000000000c1' $$,
  null, null, 'the pay code cannot be changed after placement');
select throws_ok(
  $$ insert into qkit.orders (booth_id, customer_name, items, total_cents, pay_code)
     values ('01510000-0000-0000-0000-0000000000b1', 'Bad', '[]', 0, 'abcd') $$,
  '23514', null, 'a code outside the alphabet is rejected');
select throws_ok(
  format($f$ insert into qkit.orders (booth_id, customer_name, items, total_cents, pay_code)
     values ('01510000-0000-0000-0000-0000000000b1', 'Dup', '[]', 0, %L) $f$,
     (select pay_code from qkit.orders where idempotency_key = '01510000-0000-0000-0000-0000000000c1')),
  '23505', null, 'a code is unique per booth per Singapore day');
select lives_ok(
  format($f$ insert into qkit.orders (booth_id, customer_name, items, total_cents, pay_code, created_at)
     values ('01510000-0000-0000-0000-0000000000b1', 'Other day', '[]', 0, %L,
             now() - interval '2 days') $f$,
     (select pay_code from qkit.orders where idempotency_key = '01510000-0000-0000-0000-0000000000c1')),
  'the same code is allowed on a different Singapore day');
select ok(not has_column_privilege('authenticated', 'qkit.orders', 'pay_code', 'UPDATE'),
  'authenticated cannot update pay_code');

select * from finish();
rollback;
