-- 0152: a vendor's test order is a real row that stock, the daily item limit
-- and the first-order checks must ignore. Only place_walkup_order can set the
-- flag, and only for a booth the caller owns.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
values ('01520000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'is-test-a@test.local'),
       ('01520000-0000-0000-0000-000000000002',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'is-test-b@test.local');
insert into qkit.vendors (id) values
  ('01520000-0000-0000-0000-000000000001'),
  ('01520000-0000-0000-0000-000000000002');
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
values ('01520000-0000-0000-0000-000000000001', 'qkit', '90d', now()),
       ('01520000-0000-0000-0000-000000000002', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, payment, daily_cup_cap, menu_items) values
  ('01520000-0000-0000-0000-0000000000b1', '01520000-0000-0000-0000-000000000001',
   'Mine', 'isTest01', '{"kind":"paynow"}', 3,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300,"stock":3}]'),
  ('01520000-0000-0000-0000-0000000000b2', '01520000-0000-0000-0000-000000000002',
   'Theirs', 'isTest02', null, null,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300}]');

insert into qkit.orders (booth_id, customer_name, items, total_cents)
values ('01520000-0000-0000-0000-0000000000b2', 'Plain',
        '[{"menuItemId":"tea","name":"Tea","quantity":1}]', 300);
select is((select is_test from qkit.orders where customer_name = 'Plain'), false,
  'is_test defaults to false');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"01520000-0000-0000-0000-000000000001","role":"authenticated"}', true);

select lives_ok(
  $$ select qkit.place_walkup_order('01520000-0000-0000-0000-0000000000b1', 'TEST ORDER',
       '[{"menuItemId":"tea","quantity":5}]', false, null, null, true) $$,
  'a vendor can place a test order on their own booth, past stock and the daily limit');
select throws_like(
  $$ select qkit.place_walkup_order('01520000-0000-0000-0000-0000000000b2', 'TEST ORDER',
       '[{"menuItemId":"tea","quantity":1}]', false, null, null, true) $$,
  '%ORDER_UNAUTHORIZED%', 'a vendor cannot place a test order on another vendor''s booth');
reset role;

select is((select is_test from qkit.orders where customer_name = 'TEST ORDER'), true,
  'the order is flagged as a test');
select is((select total_cents from qkit.orders where customer_name = 'TEST ORDER'), 0,
  'a test order is priced at zero');
select is((select payment_status::text from qkit.orders where customer_name = 'TEST ORDER'),
  'not_required', 'a test order on a payment booth owes nothing');
select is((qkit.booth_remaining_stock('01520000-0000-0000-0000-0000000000b1')->>'tea')::int, 3,
  'a test order holds no stock');
select is(qkit.booth_cups_today('01520000-0000-0000-0000-0000000000b1'), 0,
  'a test order does not count toward the daily item limit');
select is(qkit.vendor_cups_between('01520000-0000-0000-0000-000000000001',
  now() - interval '1 day', now() + interval '1 day'), 0,
  'a test order is not billed as cups');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"01520000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok(
  $$ select qkit.place_walkup_order('01520000-0000-0000-0000-0000000000b1', 'Real',
       '[{"menuItemId":"tea","quantity":1}]', true, null, null, false) $$,
  'a normal walk-up order still works');
reset role;
select is((qkit.booth_remaining_stock('01520000-0000-0000-0000-0000000000b1')->>'tea')::int, 2,
  'a real order still holds stock');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"01520000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ update qkit.orders set is_test = false where customer_name = 'TEST ORDER' $$,
  '42501', null, 'a vendor cannot change is_test on their own order');
reset role;

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok(
  $$ select qkit.place_walkup_order('01520000-0000-0000-0000-0000000000b1', 'TEST ORDER',
       '[{"menuItemId":"tea","quantity":1}]', false, null, null, true) $$,
  '42501', null, 'anon cannot call place_walkup_order');
-- The ordering and hold functions are service-role only (0154).
reset role;
set local role service_role;
select throws_ok(
  $$ select qkit.place_order('isTest02', 'Sneaky',
       '[{"menuItemId":"tea","quantity":1}]',
       '01520000-0000-0000-0000-0000000000c1', p_is_test => true) $$,
  '42883', null, 'place_order has no way to set is_test');
select lives_ok(
  $$ select qkit.place_order('isTest02', 'Customer',
       '[{"menuItemId":"tea","quantity":1}]',
       '01520000-0000-0000-0000-0000000000c2') $$,
  'a customer order still works');
reset role;
select is((select is_test from qkit.orders where customer_name = 'Customer'), false,
  'a customer order is never a test order');

select * from finish();
rollback;
