-- 0126: Starter removed, free vendors can edit an over-cap menu without growing
-- it, and Pro-only settings (daily limit, sold-out limits, opening hours) bind
-- only an entitled vendor. Fixtures roll back with the transaction.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
select ('02700000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'pricing-' || n || '@test.local'
from generate_series(1, 5) n;
insert into qkit.vendors (id)
select ('02700000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 5) n;

-- 1 free, 2 qkit tier, 3 running pass, 4 downgraded (menu over the caps), 5 new free.
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at) values
  ('02700000-0000-0000-0000-000000000002', 'qkit', '90d', now()),
  ('02700000-0000-0000-0000-000000000004', 'qkit', '90d', now());
insert into qkit.vendor_entitlements
  (vendor_id, tier, stats_window, event_pass_starts_at, event_pass_ends_at, issued_at)
values ('02700000-0000-0000-0000-000000000003', 'free', '24h',
        now() - interval '1 hour', now() + interval '1 hour', now());

-- Starter is no longer a tier.
select throws_ok(
  $$ insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
     values ('02700000-0000-0000-0000-000000000005', 'starter', '24h', now()) $$,
  '23514', null, 'the starter tier is rejected');
select ok(
  (select pg_get_constraintdef(oid) from pg_constraint
    where conrelid = 'qkit.vendor_entitlements'::regclass
      and conname = 'vendor_entitlements_tier_check') not like '%starter%',
  'the tier check no longer lists starter');

-- A push of the retired starter tier is stored as qkit rather than failing.
select is(qkit.apply_vendor_entitlement('02700000-0000-0000-0000-000000000005','starter',false,'24h',null,null,null,now()),
  true, 'a starter push is accepted');
select is((select tier from qkit.vendor_entitlements where vendor_id = '02700000-0000-0000-0000-000000000005'),
  'qkit', 'a starter push is stored as qkit');
delete from qkit.vendor_entitlements where vendor_id = '02700000-0000-0000-0000-000000000005';

-- Menu edits on an over-cap free menu: vendor 4 holds 8 items, one with 5 groups.
insert into qkit.booths (id, vendor_id, name, menu_items) values
  ('02700000-0000-0000-0000-0000000000d4', '02700000-0000-0000-0000-000000000004', 'Over cap',
   (select jsonb_agg(
      case when g = 2
        then jsonb_build_object('id', 'i2', 'name', 'Item 2', 'available', true, 'option_groups',
          (select jsonb_agg(jsonb_build_object('id', 'g' || k)) from generate_series(1, 5) k))
        when g = 1
        then jsonb_build_object('id', 'i1', 'name', 'Item 1', 'available', true, 'option_groups',
          (select jsonb_agg(jsonb_build_object('id', 'g' || k)) from generate_series(1, 3) k))
        else jsonb_build_object('id', 'i' || g, 'name', 'Item ' || g, 'available', true) end
      order by g) from generate_series(1, 8) g));
update qkit.vendor_entitlements set tier = 'free', stats_window = '24h'
 where vendor_id = '02700000-0000-0000-0000-000000000004';
select ok(qkit.vendor_has_free_caps('02700000-0000-0000-0000-000000000004'), 'vendor 4 is now capped');

select lives_ok($$ update qkit.booths set menu_items = jsonb_set(menu_items, '{2,available}', 'false')
  where id = '02700000-0000-0000-0000-0000000000d4' $$, 'toggling available is allowed over the caps');
select lives_ok($$ update qkit.booths set menu_items = jsonb_set(menu_items, '{0,name}', '"Renamed"')
  where id = '02700000-0000-0000-0000-0000000000d4' $$, 'renaming is allowed over the caps');
select throws_ok($$ update qkit.booths set menu_items = menu_items || '[{"id":"i9","name":"Nine"}]'::jsonb
  where id = '02700000-0000-0000-0000-0000000000d4' $$,
  '42501', 'free plan menu item limit exceeded', 'item 9 is rejected');
select throws_ok($$ update qkit.booths set menu_items = jsonb_set(menu_items, '{0,option_groups}',
    (menu_items->0->'option_groups') || '[{"id":"g4"}]'::jsonb)
  where id = '02700000-0000-0000-0000-0000000000d4' $$,
  '42501', 'free plan option group limit exceeded', 'a 4th option group on a 3-group item is rejected');
select throws_ok($$ update qkit.booths set menu_items = jsonb_set(menu_items, '{1,option_groups}',
    (menu_items->1->'option_groups') || '[{"id":"g6"}]'::jsonb)
  where id = '02700000-0000-0000-0000-0000000000d4' $$,
  '42501', 'free plan option group limit exceeded', 'an item already over the group cap cannot gain another');
select lives_ok($$ update qkit.booths set menu_items = menu_items - 7
  where id = '02700000-0000-0000-0000-0000000000d4' $$, 'deleting an item is allowed over the caps');
select is((select jsonb_array_length(menu_items) from qkit.booths
  where id = '02700000-0000-0000-0000-0000000000d4'), 7, 'the deletion was stored');
select throws_ok($$ update qkit.booths set menu_items = menu_items || '[{"id":"i8","name":"Back"}]'::jsonb
  where id = '02700000-0000-0000-0000-0000000000d4' $$,
  '42501', 'free plan menu item limit exceeded', 'growing an over-cap menu is rejected');
select throws_ok($$ insert into qkit.booths (vendor_id, name, menu_items)
  select '02700000-0000-0000-0000-000000000005', 'Too big',
         (select jsonb_agg(jsonb_build_object('id', 'x' || g)) from generate_series(1, 7) g) $$,
  '42501', 'free plan menu item limit exceeded', 'an insert past the item cap is rejected');

-- Pro-only settings. One booth per vendor, settings flipped phase by phase.
-- The closed window starts two hours from now (SGT) and lasts one hour.
create temp table _closed on commit drop as
select jsonb_build_object('mode', 'daily',
  'open',  to_char((now() at time zone 'Asia/Singapore') + interval '2 hours', 'HH24:MI'),
  'close', to_char((now() at time zone 'Asia/Singapore') + interval '3 hours', 'HH24:MI')) as hours;

insert into qkit.booths (id, vendor_id, name, short_code, payment, menu_items) values
  ('02700000-0000-0000-0000-0000000000b1', '02700000-0000-0000-0000-000000000001', 'Free', 'p27free', null,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300}]'),
  ('02700000-0000-0000-0000-0000000000b2', '02700000-0000-0000-0000-000000000002', 'Qkit', 'p27qkit', null,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300}]'),
  ('02700000-0000-0000-0000-0000000000b3', '02700000-0000-0000-0000-000000000003', 'Pass', 'p27pass', null,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300}]');

-- Phase H: closed hours.
update qkit.booths set hours = (select hours from _closed)
 where id in ('02700000-0000-0000-0000-0000000000b1', '02700000-0000-0000-0000-0000000000b2',
              '02700000-0000-0000-0000-0000000000b3');
select ok(qkit.get_booth_for_order('p27free')->'hours' = 'null'::jsonb,
  'the order page gets no hours for a free vendor');
select ok(qkit.get_booth_for_order('p27qkit')->'hours' <> 'null'::jsonb,
  'the order page keeps hours for a qkit vendor');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ select qkit.place_order('p27free', 'A', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c1') $$, 'a free vendor still takes orders outside stored hours');
select throws_like($$ select qkit.place_order('p27qkit', 'A', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c2') $$, '%outside opening hours%', 'a qkit vendor is closed outside hours');
select throws_like($$ select qkit.place_order('p27pass', 'A', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c3') $$, '%outside opening hours%', 'a running pass is closed outside hours');
reset role;

-- Phase C: daily limit of 1 with one item already sold today.
update qkit.booths set hours = null, daily_cup_cap = 1
 where id in ('02700000-0000-0000-0000-0000000000b1', '02700000-0000-0000-0000-0000000000b2',
              '02700000-0000-0000-0000-0000000000b3');
insert into qkit.orders (booth_id, customer_name, items, total_cents, created_at)
select id, 'Earlier', '[{"menuItemId":"tea","name":"Tea","quantity":1}]', 300, now() - interval '1 second'
from qkit.booths where short_code in ('p27free', 'p27qkit', 'p27pass');
select is(qkit.booth_cups_left('02700000-0000-0000-0000-0000000000b1'), null,
  'no daily limit is shown for a free vendor');
select is(qkit.booth_cups_left('02700000-0000-0000-0000-0000000000b2'), 0,
  'the daily limit is shown for a qkit vendor');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ select qkit.place_order('p27free', 'B', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c4') $$, 'a free vendor ignores its stored daily limit');
select throws_like($$ select qkit.place_order('p27qkit', 'B', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c5') $$, '%ORDER_CAP_REACHED%', 'a qkit vendor is held to the daily limit');
select throws_like($$ select qkit.place_order('p27pass', 'B', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c6') $$, '%ORDER_CAP_REACHED%', 'a running pass is held to the daily limit');
reset role;
select is((select daily_cup_cap from qkit.booths where short_code = 'p27free'), 1,
  'the stored daily limit survives on a free vendor');

-- hold_cart: the stored daily limit shows no cap and holds nothing on free, binds on qkit.
set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select is(qkit.hold_cart('02700000-0000-0000-0000-0000000000b1', '02700000-0000-0000-0000-0000000000e1',
  '[{"menuItemId":"tea","quantity":2}]')->'left', 'null'::jsonb,
  'a free booth with a stored daily limit reports no limit from hold_cart');
select is(qkit.hold_cart('02700000-0000-0000-0000-0000000000b2', '02700000-0000-0000-0000-0000000000e2',
  '[{"menuItemId":"tea","quantity":2}]')->'left', '0'::jsonb,
  'a qkit booth at its daily limit has nothing left');
reset role;
select is((select count(*)::int from qkit.cart_holds where booth_id = '02700000-0000-0000-0000-0000000000b1'), 0,
  'a free booth is never limited by a hold');
select is((select count(*)::int from qkit.cart_holds where booth_id = '02700000-0000-0000-0000-0000000000b2'), 0,
  'a qkit booth at its daily limit holds nothing');

-- Walk-up orders follow the same gates.
set local role authenticated;
select set_config('request.jwt.claims',
  '{"sub":"02700000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select lives_ok($$ select qkit.place_walkup_order('02700000-0000-0000-0000-0000000000b1', 'W',
  '[{"menuItemId":"tea","quantity":1}]') $$, 'a free vendor walk-up ignores the daily limit');
select set_config('request.jwt.claims',
  '{"sub":"02700000-0000-0000-0000-000000000002","role":"authenticated"}', true);
select throws_like($$ select qkit.place_walkup_order('02700000-0000-0000-0000-0000000000b2', 'W',
  '[{"menuItemId":"tea","quantity":1}]') $$, '%ORDER_CAP_REACHED%', 'a qkit vendor walk-up is held to the daily limit');
reset role;

-- Phase S: a sold-out limit of 0 on the item.
update qkit.booths set daily_cup_cap = null,
  menu_items = '[{"id":"tea","name":"Tea","available":true,"price_cents":300,"stock":0}]'
 where id in ('02700000-0000-0000-0000-0000000000b1', '02700000-0000-0000-0000-0000000000b2',
              '02700000-0000-0000-0000-0000000000b3');
select is(qkit.booth_remaining_stock('02700000-0000-0000-0000-0000000000b1'), '{}'::jsonb,
  'no sold-out limits are shown for a free vendor');
select is(qkit.booth_remaining_stock('02700000-0000-0000-0000-0000000000b2'), '{"tea": 0}'::jsonb,
  'sold-out limits are shown for a qkit vendor');
select is(qkit.booth_availability('02700000-0000-0000-0000-0000000000b1', null)->'remaining', '{}'::jsonb,
  'availability reports no limits for a free vendor');
set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select lives_ok($$ select qkit.place_order('p27free', 'C', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c7') $$, 'a free vendor ignores a stored sold-out limit');
select throws_like($$ select qkit.place_order('p27qkit', 'C', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c8') $$, '%ORDER_SOLD_OUT%', 'a qkit vendor is held to the sold-out limit');
select throws_like($$ select qkit.place_order('p27pass', 'C', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000c9') $$, '%ORDER_SOLD_OUT%', 'a running pass is held to the sold-out limit');
reset role;

-- Manual pause still blocks a free vendor.
update qkit.booths set is_active = false where id = '02700000-0000-0000-0000-0000000000b1';
set local role service_role;
select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_like($$ select qkit.place_order('p27free', 'D', '[{"menuItemId":"tea","quantity":1}]',
  '02700000-0000-0000-0000-0000000000ca') $$, '%booth not serving%', 'a paused free booth refuses orders');
reset role;

select * from finish();
rollback;
