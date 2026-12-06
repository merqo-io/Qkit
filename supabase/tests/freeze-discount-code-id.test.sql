-- Migration 0138: discount columns on orders are frozen, except the FK's
-- non-NULL -> NULL change when a discount code is deleted. Fixtures roll back.
begin;
select plan(9);

insert into auth.users (id, instance_id, aud, role, email)
values ('01380000-0000-0000-0000-000000000001',
        '00000000-0000-0000-0000-000000000000',
        'authenticated', 'authenticated', 'freeze-discount@test.local');
insert into qkit.vendors (id)
values ('01380000-0000-0000-0000-000000000001');
insert into qkit.booths (id, vendor_id, name, short_code, payment, daily_cup_cap, menu_items)
values ('01380000-0000-0000-0000-0000000000b1', '01380000-0000-0000-0000-000000000001',
        'Freeze', 'freeze01', null, null,
        '[{"id":"coffee","name":"Coffee","available":true,"price_cents":500}]');
insert into qkit.discount_codes (id, vendor_id, code, kind, value, uses)
values ('01380000-0000-0000-0000-0000000000d1', '01380000-0000-0000-0000-000000000001', 'CODEONE', 'fixed', 1, 1),
       ('01380000-0000-0000-0000-0000000000d2', '01380000-0000-0000-0000-000000000001', 'CODETWO', 'fixed', 1, 1);
insert into qkit.orders (id, booth_id, customer_name, items, total_cents, status,
                         payment_status, discount_code, discount_cents, discount_code_id)
values
  ('01380000-0000-0000-0000-0000000000a1', '01380000-0000-0000-0000-0000000000b1',
   'A', '[{"menuItemId":"coffee","quantity":1}]', 400, 'pending', 'pending',
   'CODEONE', 100, '01380000-0000-0000-0000-0000000000d1'),
  ('01380000-0000-0000-0000-0000000000a2', '01380000-0000-0000-0000-0000000000b1',
   'B', '[{"menuItemId":"coffee","quantity":1}]', 400, 'pending', 'pending',
   'CODEONE', 100, '01380000-0000-0000-0000-0000000000d1'),
  ('01380000-0000-0000-0000-0000000000a3', '01380000-0000-0000-0000-0000000000b1',
   'C', '[{"menuItemId":"coffee","quantity":1}]', 400, 'pending', 'pending',
   'CODETWO', 100, '01380000-0000-0000-0000-0000000000d2');

select throws_like(
  $$update qkit.orders set discount_code_id = '01380000-0000-0000-0000-0000000000d2'
    where id = '01380000-0000-0000-0000-0000000000a1'$$,
  '%ORDER_IMMUTABLE_COLUMN%', 'discount_code_id cannot be repointed to another code');
select throws_like(
  $$update qkit.orders set discount_code = 'CODETWO'
    where id = '01380000-0000-0000-0000-0000000000a1'$$,
  '%ORDER_IMMUTABLE_COLUMN%', 'discount_code cannot change');
select throws_like(
  $$update qkit.orders set discount_cents = 0
    where id = '01380000-0000-0000-0000-0000000000a1'$$,
  '%ORDER_IMMUTABLE_COLUMN%', 'discount_cents cannot change');

update qkit.orders set status = 'cancelled'
where id = '01380000-0000-0000-0000-0000000000a1';
select is(
  (select uses from qkit.discount_codes where id = '01380000-0000-0000-0000-0000000000d1'),
  0, 'cancelling releases a use on the order''s own code');

select lives_ok(
  $$delete from qkit.discount_codes where id = '01380000-0000-0000-0000-0000000000d1'$$,
  'deleting a discount code is not blocked by the freeze trigger');
select is(
  (select discount_code_id from qkit.orders where id = '01380000-0000-0000-0000-0000000000a2'),
  null, 'the order keeps existing with a NULL discount_code_id');
select is(
  (select discount_code from qkit.orders where id = '01380000-0000-0000-0000-0000000000a2'),
  'CODEONE', 'the discount code text on the order is untouched');

select lives_ok(
  $$update qkit.orders set discount_code_id = null
    where id = '01380000-0000-0000-0000-0000000000a3'$$,
  'discount_code_id can go from a code to NULL');
select throws_like(
  $$update qkit.orders set discount_code_id = '01380000-0000-0000-0000-0000000000d2'
    where id = '01380000-0000-0000-0000-0000000000a3'$$,
  '%ORDER_IMMUTABLE_COLUMN%', 'discount_code_id cannot go from NULL to a code');

select * from finish();
rollback;
