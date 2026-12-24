-- 0129: discount codes. RLS (a vendor manages only their own, free cannot
-- create, customers cannot read), redemption in place_order (percent, fixed,
-- floor at zero, expiry, usage cap) and the service-role-only reward issuer.
-- Fixtures roll back with the transaction.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
select ('0129d000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'discount-' || n || '@test.local'
from generate_series(1, 3) n;
insert into qkit.vendors (id)
select ('0129d000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 3) n;

-- 1 paid, 2 free, 3 paid (the other vendor).
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at) values
  ('0129d000-0000-0000-0000-000000000001', 'qkit', '90d', now()),
  ('0129d000-0000-0000-0000-000000000003', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0129d000-0000-0000-0000-0000000000b1', '0129d000-0000-0000-0000-000000000001',
   'Paid booth', 'discPaid1',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000},
    {"id":"water","name":"Water","available":true}]');

insert into qkit.discount_codes (vendor_id, code, kind, value, expires_at, max_uses, active) values
  ('0129d000-0000-0000-0000-000000000001', 'TEN',     'percent', 10, null, null, true),
  ('0129d000-0000-0000-0000-000000000001', 'FIVE',    'fixed',    5, null, null, true),
  ('0129d000-0000-0000-0000-000000000001', 'HUGE',    'fixed',   50, null, null, true),
  ('0129d000-0000-0000-0000-000000000001', 'OLD',     'percent', 10, now() - interval '1 hour', null, true),
  ('0129d000-0000-0000-0000-000000000001', 'ONCE',    'percent', 10, null, 1, true),
  ('0129d000-0000-0000-0000-000000000001', 'OFF',     'percent', 10, null, null, false),
  ('0129d000-0000-0000-0000-000000000003', 'THEIRS',  'percent', 10, null, null, true);

-- Table checks.
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000001', 'BIG', 'percent', 150) $$,
  '23514', null, 'a percent above 100 is rejected');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000001', 'ZERO', 'fixed', 0) $$,
  '23514', null, 'a zero fixed value is rejected');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000001', 'ten', 'percent', 5) $$,
  '23514', null, 'a lowercase code is rejected');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000001', 'TEN', 'percent', 5) $$,
  '23505', null, 'a code is unique per vendor');

-- Customers cannot read or write the table.
select ok(not has_table_privilege('anon', 'qkit.discount_codes', 'SELECT'), 'anon cannot select codes');
select ok(not has_table_privilege('anon', 'qkit.discount_codes', 'INSERT'), 'anon cannot insert codes');

-- Redemption through place_order as an anonymous customer.
set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select throws_ok($$ select qkit.preview_discount('discPaid1', 'TEN', 1000) $$,
  '42501', null, 'anon cannot call the checkout preview directly');

set local role authenticated;
select throws_ok($$ select qkit.preview_discount('discPaid1', 'TEN', 1000) $$,
  '42501', null, 'authenticated cannot call the checkout preview directly');

set local role service_role;
select is(qkit.preview_discount('discPaid1', 'ten', 1000)->>'discount_cents', '100',
  'preview prices a percent code, case-insensitively');
select throws_like($$ select qkit.preview_discount('discPaid1', 'NOPE', 1000) $$,
  '%DISCOUNT_INVALID%', 'an unknown code is not valid');
select throws_like($$ select qkit.preview_discount('discPaid1', 'OFF', 1000) $$,
  '%DISCOUNT_INVALID%', 'a deactivated code is not valid');
select throws_like($$ select qkit.preview_discount('discPaid1', 'THEIRS', 1000) $$,
  '%DISCOUNT_INVALID%', 'another vendor''s code is not valid here');
select throws_like($$ select qkit.preview_discount('discPaid1', 'OLD', 1000) $$,
  '%DISCOUNT_INVALID%', 'an expired code reads as not valid, not as expired');
reset role;

set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Percent', '[{"menuItemId":"coffee","quantity":2}]',
       '0129d000-0000-0000-0000-0000000000e1', null, 'TEN') $$,
  'an order with a percent code is accepted');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Fixed', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e2', null, 'FIVE') $$,
  'an order with a fixed code is accepted');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Huge', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e3', null, 'HUGE') $$,
  'a code larger than the subtotal is accepted');
select throws_like(
  $$ select qkit.place_order('discPaid1', 'Old', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e4', null, 'OLD') $$,
  '%DISCOUNT_EXPIRED%', 'an expired code fails the order');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Once', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e5', null, 'ONCE') $$,
  'the last use of a capped code is accepted');
select throws_like(
  $$ select qkit.place_order('discPaid1', 'Twice', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e6', null, 'ONCE') $$,
  '%DISCOUNT_USED_UP%', 'a used-up code fails the order');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Once', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e5', null, 'ONCE') $$,
  'an idempotent replay does not spend another use');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Free', '[{"menuItemId":"water","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e7', null, 'TEN') $$,
  'a code on a free cart applies no discount instead of failing');
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'Percent2', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000e8', null, 'TEN') $$,
  'a second order spends another use of an uncapped code');

reset role;

select is((select total_cents || '/' || discount_cents || '/' || discount_code from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000e1'),
  '1800/200/TEN', 'the percent order stores the discounted total, amount and code');
select is((select total_cents || '/' || discount_cents from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000e2'),
  '500/500', 'the fixed order takes the fixed amount off');
select is((select total_cents || '/' || discount_cents from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000e3'),
  '0/1000', 'the discount never takes a total below zero');
select is((select total_cents || '/' || discount_cents || '/' || coalesce(discount_code, '-')
           from qkit.orders where idempotency_key = '0129d000-0000-0000-0000-0000000000e7'),
  '0/0/-', 'a free cart stores no discount');
select is((select uses from qkit.discount_codes where code = 'ONCE'), 1,
  'a capped code was spent exactly once');

update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000e5';
select is((select uses from qkit.discount_codes where code = 'ONCE'), 0,
  'cancelling an order gives its code use back');
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000e1';
select is((select uses from qkit.discount_codes where code = 'TEN'), 1,
  'cancelling one of two orders releases one use');
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000e1';
select is((select uses from qkit.discount_codes where code = 'TEN'), 1,
  'a repeated cancel does not release the use twice');
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000e2';
select is((select uses from qkit.discount_codes where code = 'FIVE'), 0,
  'cancelling a fixed-code order releases that code only');
select is((select count(*)::int from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000e6'), 0,
  'the order that lost the cap was not stored');

-- A free vendor's existing code stops applying; new codes are refused by RLS.
update qkit.vendor_entitlements set tier = 'free', stats_window = '24h'
 where vendor_id = '0129d000-0000-0000-0000-000000000001';
set local role service_role;
select throws_like($$ select qkit.preview_discount('discPaid1', 'TEN', 1000) $$,
  '%DISCOUNT_INVALID%', 'a lapsed vendor''s code no longer applies');
reset role;
update qkit.vendor_entitlements set tier = 'qkit', stats_window = '90d'
 where vendor_id = '0129d000-0000-0000-0000-000000000001';

-- Vendor RLS.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0129d000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select is((select count(*)::int from qkit.discount_codes), 6, 'a vendor reads only their own codes');
select lives_ok(
  $$ insert into qkit.discount_codes (code, kind, value) values ('MINE', 'percent', 20) $$,
  'a paid vendor creates a code, vendor_id defaulting to auth.uid()');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000003', 'STEAL', 'percent', 20) $$,
  '42501', null, 'a vendor cannot create a code for another vendor');
select lives_ok($$ update qkit.discount_codes set active = false where code = 'TEN' $$,
  'a vendor deactivates their code');
select throws_ok($$ update qkit.discount_codes set uses = 0 where code = 'ONCE' $$,
  '42501', null, 'a vendor cannot reset the usage counter');
select lives_ok($$ delete from qkit.discount_codes where code = 'THEIRS' $$,
  'deleting another vendor''s code matches no rows');
select is((select count(*)::int from qkit.discount_codes where code = 'THEIRS'), 0,
  'another vendor''s code is not visible to this vendor');
select lives_ok($$ delete from qkit.discount_codes where code = 'MINE' $$,
  'a vendor deletes their own code');
select is((select count(*)::int from qkit.discount_codes where code = 'MINE'), 0,
  'the deleted code is gone');

select set_config('request.jwt.claims',
  '{"sub":"0129d000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select is((select count(*)::int from qkit.discount_codes), 0, 'a free vendor sees no codes');
select throws_ok(
  $$ insert into qkit.discount_codes (code, kind, value) values ('FREEBIE', 'percent', 20) $$,
  '42501', null, 'a free vendor cannot create a code');
reset role;

-- issue_reward_code is service-role only.
select ok(not has_function_privilege('anon',
  'qkit.issue_reward_code(uuid,text,numeric,timestamptz,text,uuid,text)', 'EXECUTE'),
  'anon cannot issue reward codes');
select ok(not has_function_privilege('authenticated',
  'qkit.issue_reward_code(uuid,text,numeric,timestamptz,text,uuid,text)', 'EXECUTE'),
  'authenticated cannot issue reward codes');
select ok(has_function_privilege('service_role',
  'qkit.issue_reward_code(uuid,text,numeric,timestamptz,text,uuid,text)', 'EXECUTE'),
  'service_role can issue reward codes');

set local role anon;
select throws_ok(
  $$ select qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'percent', 10) $$,
  '42501', null, 'anon calling issue_reward_code is denied');
set local role authenticated;
select throws_ok(
  $$ select qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'percent', 10) $$,
  '42501', null, 'authenticated calling issue_reward_code is denied');
reset role;

select matches(
  qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'fixed', 3, null, 'loopkit:r1'),
  '^LK-[A-Z0-9]{8}$', 'a reward code is LK- prefixed');
select is(
  qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'fixed', 3, null, 'loopkit:r1'),
  (select code from qkit.discount_codes where source_ref = 'loopkit:r1'),
  'the same source_ref returns the same code');
select is((select count(*)::int from qkit.discount_codes where source_ref = 'loopkit:r1'), 1,
  'the same source_ref leaves one row');
select is((select max_uses from qkit.discount_codes where source_ref = 'loopkit:r1'), 1,
  'a reward code is single-use');
select isnt(
  qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'fixed', 3),
  qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'fixed', 3),
  'calls without a source_ref mint distinct codes');

-- 0132: the release matches the code id, never the text.
insert into qkit.discount_codes (id, vendor_id, code, kind, value) values
  ('0129d000-0000-0000-0000-0000000000c1', '0129d000-0000-0000-0000-000000000001', 'RECYC', 'fixed', 1);
set local role service_role;
select qkit.place_order('discPaid1', 'Recycle', '[{"menuItemId":"coffee","quantity":1}]',
  '0129d000-0000-0000-0000-0000000000f1', null, 'RECYC');
reset role;
select is((select discount_code_id from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000f1'),
  '0129d000-0000-0000-0000-0000000000c1'::uuid, 'the order stores the id of the code it redeemed');

update qkit.discount_codes set uses = 2 where id = '0129d000-0000-0000-0000-0000000000c1';
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000f1';
select is((select uses from qkit.discount_codes where id = '0129d000-0000-0000-0000-0000000000c1'), 1,
  'cancelling releases the use on the code with the matching id');
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000f1';
select is((select uses from qkit.discount_codes where id = '0129d000-0000-0000-0000-0000000000c1'), 1,
  'the double-cancel guard still holds');

-- Reopen the order so a second cancel transition can be observed.
update qkit.orders set status = 'preparing'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000f1';
delete from qkit.discount_codes where id = '0129d000-0000-0000-0000-0000000000c1';
select is((select discount_code_id from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000f1'),
  null, 'deleting a code nulls the id on its orders');
insert into qkit.discount_codes (id, vendor_id, code, kind, value, uses) values
  ('0129d000-0000-0000-0000-0000000000c2', '0129d000-0000-0000-0000-000000000001', 'RECYC', 'fixed', 1, 3);
update qkit.orders set status = 'cancelled'
 where idempotency_key = '0129d000-0000-0000-0000-0000000000f1';
select is((select uses from qkit.discount_codes where id = '0129d000-0000-0000-0000-0000000000c2'), 3,
  'a deleted-and-recreated code with the same text is not decremented, and a NULL id releases nothing');

-- 0134: booth-scoped codes and the free_item kind.
insert into qkit.booths (id, vendor_id, name, short_code, menu_items) values
  ('0129d000-0000-0000-0000-0000000000b2', '0129d000-0000-0000-0000-000000000001',
   'Second booth', 'discPaid2',
   '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000,
      "option_groups":[{"label":"Size","required":false,"choices":[
        {"label":"Large","price_delta_cents":300}]}]},
    {"id":"cake","name":"Cake","available":true,"price_cents":700},
    {"id":"gift","name":"Gift","available":true}]'),
  ('0129d000-0000-0000-0000-0000000000b3', '0129d000-0000-0000-0000-000000000003',
   'Other vendor booth', 'discOther3', '[{"id":"coffee","name":"Coffee","available":true,"price_cents":1000}]');
insert into qkit.discount_codes (vendor_id, code, kind, value, booth_id, item_id) values
  ('0129d000-0000-0000-0000-000000000001', 'B1ONLY', 'percent', 10,
   '0129d000-0000-0000-0000-0000000000b1', null),
  ('0129d000-0000-0000-0000-000000000001', 'FREECOF', 'free_item', null,
   '0129d000-0000-0000-0000-0000000000b1', 'coffee'),
  ('0129d000-0000-0000-0000-000000000001', 'FREEGIFT', 'free_item', null,
   '0129d000-0000-0000-0000-0000000000b2', 'gift');
insert into qkit.discount_codes (vendor_id, code, kind, value) values
  ('0129d000-0000-0000-0000-000000000001', 'ALLBOOTHS', 'percent', 10);

select is(qkit.preview_discount('discPaid1', 'B1ONLY', 1000, '[]')->>'discount_cents', '100',
  'a booth-scoped code is accepted at its booth');
select throws_like($$ select qkit.preview_discount('discPaid2', 'B1ONLY', 1000, '[]') $$,
  '%DISCOUNT_INVALID%', 'a booth-scoped code is rejected at another booth of the same vendor');
select is(qkit.preview_discount('discPaid2', 'ALLBOOTHS', 1000, '[]')->>'discount_cents', '100',
  'an unscoped code still works at every booth');

select is(
  qkit.preview_discount('discPaid1', 'FREECOF', 1300,
    '[{"menuItemId":"coffee","quantity":1,"options":[{"group":"Size","choice":"Large"}]}]')
    ->>'discount_cents', '1000',
  'a free item discounts only the base price, not the options');
select is(
  qkit.preview_discount('discPaid1', 'FREECOF', 1300,
    '[{"menuItemId":"coffee","quantity":1}]')->>'label', 'Free: Coffee',
  'the free item label names the menu item');
select throws_like(
  $$ select qkit.preview_discount('discPaid1', 'FREECOF', 700,
       '[{"menuItemId":"cake","quantity":1}]') $$,
  '%DISCOUNT_INVALID%', 'a free item code is rejected when the item is not in the cart');
select is(
  qkit.preview_discount('discPaid1', 'FREECOF', 600,
    '[{"menuItemId":"coffee","quantity":1}]')->>'discount_cents', '600',
  'a free item discount is capped at the subtotal');
select throws_like(
  $$ select qkit.preview_discount('discPaid2', 'FREEGIFT', 700,
       '[{"menuItemId":"cake","quantity":1},{"menuItemId":"gift","quantity":1}]') $$,
  '%DISCOUNT_INVALID%', 'a free item code on an unpriced item is rejected');
select throws_like(
  $$ select qkit.preview_discount('discPaid1', 'FREECOF', 700,
       '[{"menuItemId":"coffee","quantity":0},{"menuItemId":"cake","quantity":1}]') $$,
  '%DISCOUNT_INVALID%', 'a free item code is rejected when its line has zero quantity');

select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value, item_id)
     values ('0129d000-0000-0000-0000-000000000001', 'NOBOOTH', 'free_item', null, 'coffee') $$,
  '23514', null, 'a free_item code needs a booth');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value, booth_id)
     values ('0129d000-0000-0000-0000-000000000001', 'NOITEM', 'free_item', null,
             '0129d000-0000-0000-0000-0000000000b1') $$,
  '23514', null, 'a free_item code needs an item');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value, booth_id, item_id)
     values ('0129d000-0000-0000-0000-000000000001', 'HASVAL', 'free_item', 5,
             '0129d000-0000-0000-0000-0000000000b1', 'coffee') $$,
  '23514', null, 'a free_item code cannot carry a value');
select throws_ok(
  $$ insert into qkit.discount_codes (vendor_id, code, kind, value)
     values ('0129d000-0000-0000-0000-000000000001', 'NOVAL', 'fixed', null) $$,
  '23514', null, 'a fixed code still needs a value');

set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"0129d000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select throws_ok(
  $$ insert into qkit.discount_codes (code, kind, value, booth_id)
     values ('XBOOTH', 'percent', 10, '0129d000-0000-0000-0000-0000000000b3') $$,
  '42501', null, 'a vendor cannot scope a code to another vendor''s booth');
select lives_ok(
  $$ insert into qkit.discount_codes (code, kind, value, booth_id, item_id)
     values ('MYFREE', 'free_item', null, '0129d000-0000-0000-0000-0000000000b2', 'cake') $$,
  'a vendor creates a free item code for their own booth');
reset role;

select lives_ok(
  $$ select qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'free_item', null,
       null, 'loopkit:fi1', '0129d000-0000-0000-0000-0000000000b2', 'cake') $$,
  'the 7-argument call creates a booth free item code');
select is((select kind || '/' || booth_id::text || '/' || item_id from qkit.discount_codes
           where source_ref = 'loopkit:fi1'),
  'free_item/0129d000-0000-0000-0000-0000000000b2/cake',
  'the issued code is stored with its booth and item');
select is(
  qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'free_item', null,
    null, 'loopkit:fi1', '0129d000-0000-0000-0000-0000000000b2', 'cake'),
  (select code from qkit.discount_codes where source_ref = 'loopkit:fi1'),
  'the 7-argument call is idempotent on source_ref');
select throws_like(
  $$ select qkit.issue_reward_code('0129d000-0000-0000-0000-000000000001', 'free_item', null,
       null, 'loopkit:fi2', '0129d000-0000-0000-0000-0000000000b3', 'coffee') $$,
  '%DISCOUNT_INVALID%', 'a reward code cannot target another vendor''s booth');

set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok(
  $$ select qkit.place_order('discPaid1', 'FreeCof', '[{"menuItemId":"coffee","quantity":2}]',
       '0129d000-0000-0000-0000-0000000000a1', null, 'FREECOF') $$,
  'an order with a free item code is accepted');
select throws_like(
  $$ select qkit.place_order('discPaid2', 'Wrong', '[{"menuItemId":"coffee","quantity":1}]',
       '0129d000-0000-0000-0000-0000000000a2', null, 'B1ONLY') $$,
  '%DISCOUNT_INVALID%', 'place_order rejects a booth-scoped code at another booth');
reset role;
select is((select total_cents || '/' || discount_cents || '/' || discount_label from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000a1'),
  '1000/1000/Free: Coffee', 'the order stores the free item discount and its label');
select is((select discount_label from qkit.orders
           where idempotency_key = '0129d000-0000-0000-0000-0000000000e1'),
  null, 'a percent order stores no label');

select * from finish();
rollback;
