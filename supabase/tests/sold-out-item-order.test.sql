-- 0127: the order page lists a sold-out item (flagged, cost stripped) while
-- place_order still refuses to take it.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email)
values ('01270000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'sold-out@test.local');
insert into qkit.vendors (id) values ('01270000-0000-0000-0000-000000000001');
insert into qkit.vendor_entitlements (vendor_id, tier, stats_window, issued_at)
values ('01270000-0000-0000-0000-000000000001', 'qkit', '90d', now());

insert into qkit.booths (id, vendor_id, name, short_code, payment, menu_items) values
  ('01270000-0000-0000-0000-0000000000b1', '01270000-0000-0000-0000-000000000001',
   'Sold out', 'soldOut01', null,
   '[{"id":"tea","name":"Tea","available":true,"price_cents":300,"cost_cents":50},
     {"id":"kopi","name":"Kopi","available":false,"price_cents":300,"cost_cents":80}]');

set local role anon;
select set_config('request.jwt.claims', '{"role":"anon"}', true);

select is(
  (select count(*)::int from jsonb_array_elements(
    qkit.get_booth_for_order('soldOut01')->'menu_items')),
  2, 'the order page payload keeps the unavailable item');
select is(
  (select (mi->>'available')::boolean from jsonb_array_elements(
    qkit.get_booth_for_order('soldOut01')->'menu_items') mi where mi->>'id' = 'kopi'),
  false, 'the unavailable item is flagged available=false');
select is(
  (select count(*)::int from jsonb_array_elements(
    qkit.get_booth_for_order('soldOut01')->'menu_items') mi where mi ? 'cost_cents'),
  0, 'cost_cents is still stripped from every item');

-- The ordering and hold functions are service-role only (0154).
reset role;
set local role service_role;
select throws_like(
  $$ select qkit.place_order('soldOut01', 'Eve',
       '[{"menuItemId":"kopi","quantity":1}]',
       '01270000-0000-0000-0000-0000000000c1') $$,
  '%ORDER_ITEM_UNAVAILABLE%', 'place_order refuses an unavailable item');
select lives_ok(
  $$ select qkit.place_order('soldOut01', 'Eve',
       '[{"menuItemId":"tea","quantity":1}]',
       '01270000-0000-0000-0000-0000000000c2') $$,
  'an available item on the same booth still orders');

reset role;
select * from finish();
rollback;
