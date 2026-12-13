-- 0150: a direct write cannot get past the Free booth and option group limits.
-- Fixtures roll back with the transaction. Vendor 1 is a downgraded free
-- vendor, vendor 2 stays on the qkit tier.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
select ('01500000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'gate-hardening-' || n || '@test.local'
from generate_series(1, 2) n;
insert into qkit.vendors (id)
select ('01500000-0000-0000-0000-00000000000' || n)::uuid from generate_series(1, 2) n;
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
select ('01500000-0000-0000-0000-00000000000' || n)::uuid, 'qkit', '90d', now()
from generate_series(1, 2) n;

-- Two booths each: one active, one paused. Vendor 1's first item carries 5 groups.
insert into qkit.booths (id, vendor_id, name, is_active, menu_items)
select ('01500000-0000-0000-0000-0000000000' || v || b)::uuid,
       ('01500000-0000-0000-0000-00000000000' || v)::uuid,
       'Booth ' || v || b, b = '1',
       jsonb_build_array(jsonb_build_object('id', 'i1', 'name', 'Item', 'option_groups',
         (select jsonb_agg(jsonb_build_object('id', 'g' || k, 'label', 'G' || k)) from generate_series(1, 5) k)))
from (values ('1'), ('2')) vv(v) cross join (values ('1'), ('2')) bb(b);

update qkit.vendor_entitlements set tier = 'free', stats_window = '24h'
 where vendor_id = '01500000-0000-0000-0000-000000000001';

-- 1. Activating a second booth.
select throws_ok($$ update qkit.booths set is_active = true
  where id = '01500000-0000-0000-0000-000000000012' $$,
  '42501', 'free active booth limit exceeded', 'a free vendor cannot activate a second booth');
select throws_ok($$ update qkit.booths set vendor_id = '01500000-0000-0000-0000-000000000001'
  where id = '01500000-0000-0000-0000-000000000021' $$,
  '42501', null, 'a free vendor cannot be handed an extra active booth');
select lives_ok($$ update qkit.booths set name = 'Renamed'
  where id = '01500000-0000-0000-0000-000000000011' $$, 'editing the active booth is allowed');
select lives_ok($$ update qkit.booths set is_active = false
  where id = '01500000-0000-0000-0000-000000000011' $$, 'pausing is allowed');
select lives_ok($$ update qkit.booths set is_active = true
  where id = '01500000-0000-0000-0000-000000000012' $$, 'activating the only active booth is allowed');
select lives_ok($$ update qkit.booths set is_active = true
  where id = '01500000-0000-0000-0000-000000000022' $$, 'a qkit vendor can run two booths');

-- 2. Legacy id path: i1 keeps 5 groups on the stored row.
select lives_ok($$ update qkit.booths set menu_items = jsonb_set(menu_items, '{0,name}', '"Renamed"')
  where id = '01500000-0000-0000-0000-000000000011' $$,
  'renaming an over-cap item with untouched groups is allowed');
select throws_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups,0,label}', '"Edited"')
  where id = '01500000-0000-0000-0000-000000000011' $$,
  '42501', 'free plan option group limit exceeded', 'changing groups of an over-cap item is rejected');
select throws_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups}',
    (select jsonb_agg(jsonb_build_object('id', 'n' || k)) from generate_series(1, 5) k))
  where id = '01500000-0000-0000-0000-000000000011' $$,
  '42501', 'free plan option group limit exceeded', 'a legacy id cannot carry a new set of 5 groups');
select lives_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups}', (menu_items->0->'option_groups') - 4 - 3)
  where id = '01500000-0000-0000-0000-000000000011' $$, 'trimming to 3 groups is allowed');
select lives_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups,0,label}', '"Edited"')
  where id = '01500000-0000-0000-0000-000000000011' $$, 'editing a 3-group item is allowed');

-- 3. A big library grants nothing: linked copies are inline groups under the item cap.
select lives_ok($$ update qkit.booths
  set modifier_groups = (select jsonb_agg(jsonb_build_object('id', 'm' || k, 'label', 'M' || k)) from generate_series(1, 8) k)
  where id = '01500000-0000-0000-0000-000000000011' $$,
  'a free vendor may store library entries');
select throws_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups}',
    (select jsonb_agg(jsonb_build_object('id', 'x' || k, 'shared_id', 'm' || k)) from generate_series(1, 4) k))
  where id = '01500000-0000-0000-0000-000000000011' $$,
  '42501', 'free plan option group limit exceeded', 'linking library entries cannot exceed 3 groups on an item');

-- Pro: all three paths are open.
select lives_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups,0,label}', '"Edited"')
  where id = '01500000-0000-0000-0000-000000000021' $$, 'a qkit vendor may edit a 5-group item');
select lives_ok($$ update qkit.booths
  set menu_items = jsonb_set(menu_items, '{0,option_groups}',
    (select jsonb_agg(jsonb_build_object('id', 'x' || k, 'shared_id', 'm' || k)) from generate_series(1, 6) k)),
  modifier_groups = (select jsonb_agg(jsonb_build_object('id', 'm' || k, 'label', 'M' || k)) from generate_series(1, 8) k)
  where id = '01500000-0000-0000-0000-000000000021' $$, 'a qkit vendor may link 6 library groups to an item');

-- 4. Lapsed paid tier is Free; a running Event Pass lifts the cap.
insert into auth.users (id, instance_id, aud, role, email)
select ('01500000-0000-0000-0000-00000000000' || n)::uuid,
       '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated',
       'gate-hardening-' || n || '@test.local'
from generate_series(3, 4) n;
insert into qkit.vendors (id)
select ('01500000-0000-0000-0000-00000000000' || n)::uuid from generate_series(3, 4) n;
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at, valid_until)
values ('01500000-0000-0000-0000-000000000003', 'qkit', '90d', now(), now() + interval '1 day');
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at,
  event_pass_starts_at, event_pass_ends_at)
values ('01500000-0000-0000-0000-000000000004', 'free', '24h', now(),
  now() - interval '1 hour', now() + interval '1 day');
insert into qkit.booths (id, vendor_id, name, is_active)
select ('01500000-0000-0000-0000-0000000000' || v || b)::uuid,
       ('01500000-0000-0000-0000-00000000000' || v)::uuid, 'Booth ' || v || b, b = '1'
from (values ('3'), ('4')) vv(v) cross join (values ('1'), ('2')) bb(b);
update qkit.vendor_entitlements set valid_until = now() - interval '1 minute'
 where vendor_id = '01500000-0000-0000-0000-000000000003';

select throws_ok($$ update qkit.booths set is_active = true
  where id = '01500000-0000-0000-0000-000000000032' $$,
  '42501', 'free active booth limit exceeded', 'a lapsed paid vendor cannot activate a second booth');
select lives_ok($$ update qkit.booths set is_active = true
  where id = '01500000-0000-0000-0000-000000000042' $$, 'a vendor with a running Event Pass can run two booths');

select * from finish();
rollback;
