-- 0130: a menu item with minOrderQty refuses customer (qr) orders below it.
-- An absent or invalid minimum changes nothing; staff orders are not held to it.
begin;
select no_plan();

insert into auth.users (id, instance_id, aud, role, email) values
 ('32000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000000','authenticated','authenticated','minqty@test.local');
insert into qkit.vendors(id) values ('32000000-0000-0000-0000-000000000001');

insert into qkit.booths (id, vendor_id, name, is_active, menu_items) values
 ('32000000-0000-0000-0000-0000000000b1','32000000-0000-0000-0000-000000000001','Skewers',true,
  '[{"id":"m1","name":"Skewer","price_cents":200,"minOrderQty":2},
    {"id":"m2","name":"Drink","price_cents":100},
    {"id":"m3","name":"Odd","price_cents":100,"minOrderQty":"two"},
    {"id":"m4","name":"One","price_cents":100,"minOrderQty":1}]'::jsonb);

select lives_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-001','Cust',
             '[{"menuItemId":"m1","name":"Skewer","quantity":2}]'::jsonb, 400, 'qr') $$,
  'an order at the minimum is accepted');
select throws_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-002','Cust',
             '[{"menuItemId":"m1","name":"Skewer","quantity":1}]'::jsonb, 200, 'qr') $$,
  'P0001', null, 'an order below the minimum is refused');
select throws_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-003','Cust',
             '[{"menuItemId":"m2","name":"Drink","quantity":1},
               {"menuItemId":"m1","name":"Skewer","quantity":1}]'::jsonb, 300, 'qr') $$,
  'P0001', null, 'a mixed order is refused for the item below its minimum');
select lives_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-004','Cust',
             '[{"menuItemId":"m1","name":"Skewer","quantity":1,"options":[{"group":"Sauce","choice":"A"}]},
               {"menuItemId":"m1","name":"Skewer","quantity":1,"options":[{"group":"Sauce","choice":"B"}]}]'::jsonb,
             400, 'qr') $$,
  'lines of one item with different options add up to the minimum');
select lives_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-005','Cust',
             '[{"menuItemId":"m3","name":"Odd","quantity":1},
               {"menuItemId":"m4","name":"One","quantity":1}]'::jsonb, 200, 'qr') $$,
  'a non-numeric or below-2 minimum is ignored');
select lives_ok(
  $$ insert into qkit.orders (booth_id, order_number, customer_name, items, total_cents, source)
     values ('32000000-0000-0000-0000-0000000000b1','M-006','Cust',
             '[{"menuItemId":"m1","name":"Skewer","quantity":1}]'::jsonb, 200, 'walkup') $$,
  'a staff-entered order is not held to the minimum');

select * from finish();
rollback;
