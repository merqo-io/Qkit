-- 0139: place_walkup_order takes a discount code, redeemed in the order's own
-- transaction like place_order. Fixtures roll back with the transaction.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
select ('0139d000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'walkup-discount-' || n || '@test.local'
from generate_series(1, 2) n;
insert into qkit.vendors (id)
select ('0139d000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at) values
  ('0139d000-0000-0000-0000-000000000001', 'qkit', '90d', now()),
  ('0139d000-0000-0000-0000-000000000002', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0139d000-0000-0000-0000-0000000000b1', '0139d000-0000-0000-0000-000000000001',
   'Walkup booth', 'wkDisc01',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000},
    {"id":"water","name":"Water","available":true}]');

insert into qkit.discount_codes (vendor_id, code, kind, value, max_uses, active) values
  ('0139d000-0000-0000-0000-000000000001', 'TEN',    'percent', 10, null, true),
  ('0139d000-0000-0000-0000-000000000001', 'ONCE',   'percent', 10, 1, true),
  ('0139d000-0000-0000-0000-000000000002', 'THEIRS', 'percent', 10, null, true);

select is(
  (select count(*)::int from pg_proc
   where pronamespace = 'qkit'::regnamespace and proname = 'place_walkup_order'),
  1, 'only one place_walkup_order signature exists');
select ok(not has_function_privilege('anon',
  'qkit.place_walkup_order(uuid, text, jsonb, boolean, text, text, boolean, uuid)', 'EXECUTE'),
  'anon cannot execute place_walkup_order');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0139d000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select lives_ok(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Valid',
       '[{"menuItemId":"coffee","quantity":2}]', false, null, 'ten') $$,
  'a valid code is accepted');
select lives_ok(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Once',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, 'ONCE') $$,
  'the last use of a capped code is accepted');
select throws_like(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Twice',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, 'ONCE') $$,
  '%DISCOUNT_USED_UP%', 'a used-up code fails the order');
select throws_like(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Bad',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, 'NOPE') $$,
  '%DISCOUNT_INVALID%', 'an unknown code raises');
select throws_like(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Theirs',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, 'THEIRS') $$,
  '%DISCOUNT_INVALID%', 'another vendor''s code is rejected');
select lives_ok(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Free',
       '[{"menuItemId":"water","quantity":1}]', false, null, 'TEN') $$,
  'a code on a zero subtotal applies no discount instead of failing');
select lives_ok(
  $$ select qkit.place_walkup_order('0139d000-0000-0000-0000-0000000000b1', 'Blank',
       '[{"menuItemId":"coffee","quantity":1}]', false, null, '  ') $$,
  'a blank code means no discount');

reset role;

select is((select total_cents || '/' || discount_cents || '/' || discount_code
           from qkit.orders where customer_name = 'Valid'),
  '1800/200/TEN', 'the order stores the discounted total, amount and code');
select is((select source from qkit.orders where customer_name = 'Valid'),
  'walkup', 'the order is still a walk-up order');
select is((select total_cents || '/' || discount_cents || '/' || coalesce(discount_code, '-')
           from qkit.orders where customer_name = 'Free'),
  '0/0/-', 'a zero subtotal stores no discount');
select is((select total_cents || '/' || discount_cents from qkit.orders
           where customer_name = 'Blank'),
  '1000/0', 'a blank code leaves the total alone');
select is((select count(*)::int from qkit.orders where customer_name in ('Twice', 'Bad', 'Theirs')),
  0, 'orders that failed on the code were not stored');
select is((select uses from qkit.discount_codes
           where code = 'TEN' and vendor_id = '0139d000-0000-0000-0000-000000000001'), 1,
  'redeeming spent exactly one use');
select is((select discount_code_id from qkit.orders where customer_name = 'Valid'),
  (select id from qkit.discount_codes
   where code = 'TEN' and vendor_id = '0139d000-0000-0000-0000-000000000001'),
  'the order keeps the code id so a cancel can release it');

update qkit.orders set status = 'cancelled' where customer_name = 'Valid';
select is((select uses from qkit.discount_codes
           where code = 'TEN' and vendor_id = '0139d000-0000-0000-0000-000000000001'), 0,
  'cancelling the walk-up order releases the use');

select * from finish();
rollback;
