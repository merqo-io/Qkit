-- TEST booth matrix for STAGING and PRODUCTION (hosted Supabase).
--
-- Run in the Supabase SQL Editor. Replace __VENDOR_ID__ (both places) with the
-- auth user id of the vendor that should own the test booths (Authentication ->
-- Users -> that user -> copy UID). vendors.id == auth.users.id.
--
-- Creates or refreshes the same 11 "TEST · <case>" booths in every environment so
-- integrations and workflows can be exercised identically on staging and prod.
-- Per-booth settings and per-environment manual steps: supabase/seed/README.md.
--
-- Four earlier booths were merged into the others (see the retire block) and the
-- discount codes TEST10 etc. are upserted on the PayNow + Walk-up booth.
--
-- Safe to re-run. A booth with a matrix UUID is updated only when it already
-- belongs to this vendor; one owned by anyone else is left untouched and
-- reported. Booths are never transferred, orders are never deleted, existing
-- short codes are kept, and paykit_booking_id / printkit_location_id are never
-- written (they are bound per environment by hand). The script refuses to run
-- for a vendor that is not entitled, because the free tier allows one booth and
-- ignores stock and daily limits; it does not change the plan.

insert into qkit.vendors (id)
values ('__VENDOR_ID__')
on conflict (id) do nothing;

do $seed$
declare
  v_vendor   uuid := '__VENDOR_ID__';
  v_basic    jsonb;
  v_full     jsonb;
  v_cats     jsonb;
  v_lib      jsonb;
  v_defs     jsonb;
  v_closed   jsonb;
  v_counter  jsonb;
  v_allday   jsonb;
  v_n        int;
  d          record;
  v_hit      int;
  r          record;
  v_orders   bigint;
begin
  -- Simple priced menu shared by the single-setting booths, so a failure points
  -- at the setting under test and not at the menu.
  v_basic := $j$[
    {"id":"kopi","name":"Kopi","description":"Local coffee","price_cents":140,"available":true,
     "option_groups":[{"id":"temp","label":"Temperature","choices":[
       {"id":"hot","label":"Hot"},{"id":"iced","label":"Iced"}]}]},
    {"id":"teh","name":"Teh","description":"Local tea","price_cents":120,"available":true},
    {"id":"toast","name":"Kaya Toast","description":"Toast set","price_cents":250,"available":true}
  ]$j$::jsonb;

  v_cats := $j$[
    {"id":"drinks","label":"Drinks"},
    {"id":"food","label":"Food"}
  ]$j$::jsonb;

  -- Booth modifier library; the inline copy on an item carries shared_id and
  -- must stay identical to its library entry.
  v_lib := $j$[
    {"id":"lib-sugar","label":"Sugar","choices":[
      {"id":"normal","label":"Normal","code":"N"},
      {"id":"less","label":"Less","code":"LS"},
      {"id":"none","label":"None","code":"NS"}]}
  ]$j$::jsonb;

  -- Counter carries the menu-feature coverage so the other booths stay small.
  v_full := $j$[
    {"id":"kopi","name":"Kopi","description":"Priced item; library group, single-select deltas, choice allergens, short codes",
     "price_cents":140,"cost_cents":50,"available":true,"category":"drinks",
     "option_groups":[
       {"id":"sugar","label":"Sugar","shared_id":"lib-sugar","choices":[
         {"id":"normal","label":"Normal","code":"N"},
         {"id":"less","label":"Less","code":"LS"},
         {"id":"none","label":"None","code":"NS"}]},
       {"id":"style","label":"Style","choices":[
         {"id":"o","label":"O (black)","code":"O"},
         {"id":"c","label":"C (evaporated milk)","allergens":["dairy"],"code":"C"},
         {"id":"oat","label":"Oat Milk","price_delta_cents":100,"cost_delta_cents":40,"code":"OAT"}]}
     ]},
    {"id":"teh","name":"Teh","description":"Priced item; multi-select inline group with deltas",
     "price_cents":120,"cost_cents":40,"available":true,"category":"drinks",
     "option_groups":[
       {"id":"addons","label":"Add-ons","multiple":true,"choices":[
         {"id":"pearls","label":"Pearls","price_delta_cents":80,"cost_delta_cents":30,"code":"PRL"},
         {"id":"jelly","label":"Jelly","price_delta_cents":60,"cost_delta_cents":20,"code":"JLY"},
         {"id":"cream","label":"Cream cap","price_delta_cents":90,"cost_delta_cents":35,"allergens":["dairy"],"code":"CRM"}]}
     ]},
    {"id":"milo","name":"Milo","description":"Item-level allergens (fixed ingredients)",
     "price_cents":200,"available":true,"category":"drinks","allergens":["dairy","soy"]},
    {"id":"water","name":"Water","description":"Free item, no options","available":true,"category":"drinks"},
    {"id":"free-toast","name":"Build-a-toast","description":"Free item with paid options",
     "available":true,"category":"food",
     "option_groups":[
       {"id":"spread","label":"Spread","choices":[
         {"id":"plain","label":"Plain"},
         {"id":"kaya","label":"Kaya","price_delta_cents":50,"code":"KY"},
         {"id":"peanut","label":"Peanut butter","price_delta_cents":70,"allergens":["peanuts"],"code":"PB"}]},
       {"id":"extras","label":"Extras","multiple":true,"choices":[
         {"id":"egg","label":"Soft egg","price_delta_cents":120,"allergens":["egg"]},
         {"id":"butter","label":"Butter","price_delta_cents":30,"allergens":["dairy"]}]}
     ]},
    {"id":"kueh","name":"Kueh (min 2)","description":"Minimum order quantity of 2",
     "price_cents":150,"available":true,"category":"food","minOrderQty":2},
    {"id":"sold-out","name":"Sold-out Item","description":"Unavailable item",
     "price_cents":300,"available":false,"category":"food"},
    {"id":"uncategorised","name":"Uncategorised Item","description":"No section: renders under Other",
     "price_cents":100,"available":true}
  ]$j$::jsonb;

  v_closed := $j${"mode":"weekly","days":{"mon":null,"tue":null,"wed":null,"thu":null,"fri":null,"sat":null,"sun":null}}$j$::jsonb;

  -- Counter alone carries photos (three shipped placeholders) so the menu
  -- renders both with and without an image; the other full-menu booths stay
  -- photo-free.
  select jsonb_agg(
           case when t.e->>'id' in ('kopi','teh','milo')
                then t.e || jsonb_build_object('image_url', '/seed/' || (t.e->>'id') || '.svg')
                else t.e end
           order by t.o)
    into v_counter
    from jsonb_array_elements(v_full) with ordinality as t(e, o);

  -- open == close is the all-day window, so the booth is open at any time.
  v_allday := $j${"mode":"daily","open":"00:00","close":"00:00"}$j$::jsonb;

  v_defs := jsonb_build_array(
    jsonb_build_object('id','74cf8da8-09d8-48c4-ba45-efc14458de8f','name','TEST · Counter',
      'menu_items',v_counter,'menu_categories',v_cats,'modifier_groups',v_lib,
      'image_url','/seed/kopitiam-cart.svg','hours',v_allday,
      'social_links',jsonb_build_object('website','https://merqo.io','instagram','https://instagram.com/merqo.io')),
    jsonb_build_object('id','c0ffee01-0000-4000-8000-000000000001','name','TEST · PayNow + Walk-up',
      'payment',jsonb_build_object('kind','paynow'),'walkup_default',true,
      'menu_items',v_full,'menu_categories',v_cats,'modifier_groups',v_lib),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000007','name','TEST · Payment Link',
      'payment',jsonb_build_object('kind','pointer'),'menu_items',v_basic),
    jsonb_build_object('id','1ce01ce0-0000-4000-8000-000000000002','name','TEST · Arrival + Pickup Scan',
      'requires_arrival_confirm',true,'pickup_scan_enabled',true,'menu_items',v_basic),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000015','name','TEST · Arrival + PayNow',
      'requires_arrival_confirm',true,'payment',jsonb_build_object('kind','paynow'),'menu_items',v_basic),
    jsonb_build_object('id','b979f487-c1a4-4208-a128-6e4d7afb6fde','name','TEST · Printing',
      'print_enabled',true,'menu_items',v_full,'menu_categories',v_cats,'modifier_groups',v_lib),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000014','name','TEST · Printing + PayNow',
      'print_enabled',true,'payment',jsonb_build_object('kind','paynow'),
      'menu_items',v_full,'menu_categories',v_cats,'modifier_groups',v_lib),
    jsonb_build_object('id','6ef59298-8fb6-4562-ade7-ca28cb17b3c1','name','TEST · Limits',
      'max_items_per_order',2,
      'menu_items',$j$[
        {"id":"stock3","name":"Stock 3","description":"Three available, then sold out","price_cents":200,"available":true,"stock":3},
        {"id":"stock1","name":"Stock 1","description":"One available, then sold out","price_cents":300,"available":true,"stock":1},
        {"id":"unlimited","name":"Unlimited","description":"No stock limit","price_cents":100,"available":true}
      ]$j$::jsonb),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000008','name','TEST · Daily Limit',
      'daily_cup_cap',5,'menu_items',$j$[
        {"id":"counted","name":"Counted Drink","description":"Uses up the daily limit","price_cents":150,"available":true},
        {"id":"counted2","name":"Counted Snack","description":"Uses up the daily limit","price_cents":100,"available":true},
        {"id":"exempt","name":"Exempt Water","description":"Does not use up the daily limit","price_cents":50,"available":true,"excludeFromBoothLimit":true}
      ]$j$::jsonb),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000011','name','TEST · Paused',
      'is_active',false,'menu_items',v_basic),
    jsonb_build_object('id','7e570000-0000-4000-8000-000000000012','name','TEST · Closed Hours',
      'hours',v_closed,'menu_items',v_basic)
  );

  v_n := jsonb_array_length(v_defs);

  if not qkit.vendor_entitled(v_vendor) then
    raise exception 'vendor % is not entitled: the free tier allows one booth and ignores stock and daily limits, so the % booth matrix cannot be seeded. Raise the plan first; this script does not.', v_vendor, v_n;
  end if;

  for d in
    select * from jsonb_to_recordset(v_defs) as x(
      id uuid, name text, is_active boolean, payment jsonb,
      requires_arrival_confirm boolean, walkup_default boolean,
      print_enabled boolean, pickup_scan_enabled boolean,
      daily_cup_cap int, max_items_per_order int, hours jsonb,
      image_url text, social_links jsonb, menu_items jsonb, menu_categories jsonb, modifier_groups jsonb)
  loop
    insert into qkit.booths (
      id, vendor_id, name, is_active, payment, requires_arrival_confirm,
      walkup_default, print_enabled, pickup_scan_enabled, daily_cup_cap,
      max_items_per_order, hours, image_url, social_links, menu_items,
      menu_categories, modifier_groups)
    values (
      d.id, v_vendor, d.name, coalesce(d.is_active, true), d.payment,
      coalesce(d.requires_arrival_confirm, false), coalesce(d.walkup_default, false),
      coalesce(d.print_enabled, false), coalesce(d.pickup_scan_enabled, false),
      d.daily_cup_cap, d.max_items_per_order, d.hours, d.image_url, d.social_links, d.menu_items,
      coalesce(d.menu_categories, '[]'::jsonb), coalesce(d.modifier_groups, '[]'::jsonb))
    on conflict (id) do update
      set name                     = excluded.name,
          is_active                = excluded.is_active,
          payment                  = excluded.payment,
          requires_arrival_confirm = excluded.requires_arrival_confirm,
          walkup_default           = excluded.walkup_default,
          print_enabled            = excluded.print_enabled,
          pickup_scan_enabled      = excluded.pickup_scan_enabled,
          daily_cup_cap            = excluded.daily_cup_cap,
          max_items_per_order      = excluded.max_items_per_order,
          hours                    = excluded.hours,
          image_url                = excluded.image_url,
          social_links             = excluded.social_links,
          menu_items               = excluded.menu_items,
          menu_categories          = excluded.menu_categories,
          modifier_groups          = excluded.modifier_groups,
          menu_revision            = qkit.booths.menu_revision + 1
      where qkit.booths.vendor_id = excluded.vendor_id;
    get diagnostics v_hit = row_count;
    if v_hit = 0 then
      raise notice 'SKIPPED % (%): owned by another vendor, left untouched', d.name, d.id;
    end if;
  end loop;

  -- Booths folded into the merged matrix. orders.booth_id cascades on delete,
  -- so a booth is deleted only when it has no orders; otherwise it is paused
  -- and renamed so its order history survives.
  for r in
    select * from (values
      ('c961ccdf-f2fa-41d4-8a28-55cca4c1eba5'::uuid, 'Walk-up'),
      ('7e570000-0000-4000-8000-000000000013'::uuid, 'Walk-up + PayNow'),
      ('7e570000-0000-4000-8000-000000000010'::uuid, 'Pickup Scan'),
      ('7e570000-0000-4000-8000-000000000009'::uuid, 'Max Per Order')
    ) as x(id, old_case)
  loop
    if not exists (select 1 from qkit.booths where id = r.id and vendor_id = v_vendor) then
      raise notice 'RETIRE % (%): not found for this vendor, nothing to do', r.old_case, r.id;
      continue;
    end if;
    select count(*) into v_orders from qkit.orders where booth_id = r.id;
    if v_orders = 0 then
      delete from qkit.booths where id = r.id and vendor_id = v_vendor;
      raise notice 'RETIRE % (%): deleted, it had no orders', r.old_case, r.id;
    else
      update qkit.booths
         set is_active = false, name = 'RETIRED · ' || r.old_case
       where id = r.id and vendor_id = v_vendor;
      raise notice 'RETIRE % (%): kept as RETIRED and paused, it has % order(s)', r.old_case, r.id, v_orders;
    end if;
  end loop;

  -- Codes are pinned to the PayNow + Walk-up booth so they never apply to the
  -- vendor's other booths. A fixed value is dollars. Re-running resets uses,
  -- active and expiry.
  for r in
    select * from (values
      ('TEST10',        'percent',   10::numeric, null::text,  null::timestamptz,        null::int, 0),
      ('TESTOFF1',      'fixed',     1::numeric,  null,        null,                     null,      0),
      ('TESTFREEKOPI',  'free_item', null,        'kopi',      null,                     null,      0),
      ('TEST100',       'percent',   100,         null,        null,                     null,      0),
      ('TESTEXPIRED',   'percent',   10,          null,        now() - interval '1 day', null,      0),
      ('TESTUSEDUP',    'percent',   10,          null,        null,                     1,         1)
    ) as x(code, kind, value, item_id, expires_at, max_uses, uses)
  loop
    insert into qkit.discount_codes (vendor_id, code, kind, value, booth_id, item_id, expires_at, max_uses, uses, active)
    select v_vendor, r.code, r.kind, r.value, b.id, r.item_id, r.expires_at, r.max_uses, r.uses, true
      from qkit.booths b
     where b.id = 'c0ffee01-0000-4000-8000-000000000001' and b.vendor_id = v_vendor
    on conflict (vendor_id, code) do update
      set kind = excluded.kind, value = excluded.value, booth_id = excluded.booth_id,
          item_id = excluded.item_id, expires_at = excluded.expires_at,
          max_uses = excluded.max_uses, uses = excluded.uses, active = true;
    get diagnostics v_hit = row_count;
    if v_hit = 0 then
      raise notice 'SKIPPED code %: the PayNow + Walk-up booth is not owned by this vendor', r.code;
    end if;
  end loop;
end
$seed$;
