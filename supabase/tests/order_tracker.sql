-- Order Tracker (migration 0275): Admins read and write orders, payments, files and
-- notes; managers and other companies see nothing; totals come from the equipment
-- list; the status moves forward with the dates; the activity log records changes and
-- who marked a payment paid; people on an order stay inside its company; a super admin
-- grant opens it to a manager and a block closes it to an Admin. Throwaway rows; the
-- final exception carries the results, so nothing is kept.
do $$
declare
  acct uuid := '54f3e299-1f61-4ed2-9921-3d02160b72e6';
  other_acct uuid;
  admin_id uuid := gen_random_uuid();
  admin2_id uuid := gen_random_uuid();
  mgr_id uuid := gen_random_uuid();
  other_id uuid := gen_random_uuid();
  ord uuid;
  pay uuid;
  fails text[] := '{}';
  passed int := 0;
  n int;
  got text;
  num numeric;
begin
  select id into other_acct from public.accounts where id <> acct limit 1;

  insert into auth.users (id, email, instance_id, aud, role) values
    (admin_id, 'rollback-ot-admin@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (admin2_id, 'rollback-ot-admin2@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (mgr_id, 'rollback-ot-mgr@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated'),
    (other_id, 'rollback-ot-other@example.invalid', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated');
  insert into public.users (id, account_id, location_ids, role, name, email) values
    (admin_id, acct, '{}', 'owner', 'Rollback Admin', 'rollback-ot-admin@example.invalid'),
    (admin2_id, acct, '{}', 'owner', 'Rollback Admin Two', 'rollback-ot-admin2@example.invalid'),
    (mgr_id, acct, '{}', 'manager', 'Rollback Manager', 'rollback-ot-mgr@example.invalid'),
    (other_id, other_acct, '{}', 'owner', 'Rollback Other', 'rollback-ot-other@example.invalid');

  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);

  -- 1. An Admin logs an order; totals come from the list, not from the app.
  insert into public.equipment_orders (account_id, title, items, freight, tax, subtotal, total, ordered_by, notify_user_ids)
  values (acct, 'Rollback conveyor',
    '[{"description":"Conveyor","qty":2,"unit_cost":1000.50},{"description":"Kit","qty":"1","unit_cost":"99.5"}]',
    150, 10, 1, 1, admin_id, array[mgr_id, other_id])
  returning id into ord;
  select total into num from public.equipment_orders where id = ord;
  if num = 2260.50 then passed := passed + 1; else fails := fails || ('total was ' || num); end if;

  -- 2. The name of who placed it comes from their login.
  select ordered_by_name into got from public.equipment_orders where id = ord;
  if got = 'Rollback Admin' then passed := passed + 1; else fails := fails || ('ordered_by_name ' || coalesce(got, 'null')); end if;

  -- 3. People from another company are dropped from the order.
  select array_to_string(notify_user_ids, ',') into got from public.equipment_orders where id = ord;
  if got = mgr_id::text then passed := passed + 1; else fails := fails || ('notify list ' || coalesce(got, 'null')); end if;

  -- 4. Logging it wrote a 'created' event by the Admin.
  select count(*) into n from public.equipment_order_events where order_id = ord and kind = 'created' and actor_id = admin_id;
  if n = 1 then passed := passed + 1; else fails := fails || ('created events ' || n); end if;

  -- 5. A shipped date moves the status forward and the change is logged.
  update public.equipment_orders set shipped_date = current_date, po_number = 'PO-1' where id = ord;
  select status into got from public.equipment_orders where id = ord;
  if got = 'shipped' then passed := passed + 1; else fails := fails || ('status ' || got); end if;
  select count(*) into n from public.equipment_order_events
    where order_id = ord and kind = 'updated' and data->'changes' @> '[{"f":"po_number","to":"PO-1"}]';
  if n = 1 then passed := passed + 1; else fails := fails || 'po change not logged'::text; end if;

  -- 6. A date never moves the status backward, and a cancelled order stays cancelled.
  update public.equipment_orders set status = 'cancelled', delivered_date = current_date where id = ord;
  select status into got from public.equipment_orders where id = ord;
  if got = 'cancelled' then passed := passed + 1; else fails := fails || ('cancelled became ' || got); end if;
  update public.equipment_orders set status = 'ordered', delivered_date = null, shipped_date = null where id = ord;

  -- 7. Payments: added, then marked paid; who paid comes from the login.
  insert into public.equipment_order_payments (account_id, order_id, kind, amount, due_date, paid_by, paid_by_name)
  values (other_acct, ord, 'deposit', 500, current_date + 3, mgr_id, 'Someone Else') returning id into pay;
  select account_id::text into got from public.equipment_order_payments where id = pay;
  if got = acct::text then passed := passed + 1; else fails := fails || 'payment took the wrong account'::text; end if;
  update public.equipment_order_payments set paid_date = current_date, paid_by = mgr_id where id = pay;
  select paid_by_name into got from public.equipment_order_payments where id = pay;
  if got = 'Rollback Admin' then passed := passed + 1; else fails := fails || ('paid by ' || coalesce(got, 'null')); end if;
  select count(*) into n from public.equipment_order_events where order_id = ord and kind in ('payment_added', 'payment_paid');
  if n = 2 then passed := passed + 1; else fails := fails || ('payment events ' || n); end if;

  -- 8. Notes: an Admin can add one, as themselves.
  insert into public.equipment_order_events (account_id, order_id, kind, text, actor_id, actor_name)
  values (acct, ord, 'note', 'Called the vendor', admin_id, 'Fake Name');
  select actor_name into got from public.equipment_order_events where order_id = ord and kind = 'note';
  if got = 'Rollback Admin' then passed := passed + 1; else fails := fails || ('note by ' || coalesce(got, 'null')); end if;

  -- 9. The app can't write other events, or edit the log.
  begin
    insert into public.equipment_order_events (account_id, order_id, kind, text) values (acct, ord, 'payment_paid', 'fake');
    fails := fails || 'app wrote a payment_paid event'::text;
  exception when others then passed := passed + 1;
  end;
  update public.equipment_order_events set text = 'changed' where order_id = ord;
  select count(*) into n from public.equipment_order_events where order_id = ord and text = 'changed';
  if n = 0 then passed := passed + 1; else fails := fails || 'log was edited'::text; end if;

  -- 10. A manager sees nothing and can't log an order.
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_id, 'role', 'authenticated')::text, true);
  select count(*) into n from public.equipment_orders where id = ord;
  if n = 0 then passed := passed + 1; else fails := fails || 'manager saw the order'::text; end if;
  select count(*) into n from public.equipment_order_payments where order_id = ord;
  if n = 0 then passed := passed + 1; else fails := fails || 'manager saw payments'::text; end if;
  begin
    insert into public.equipment_orders (account_id, title) values (acct, 'Rollback manager order');
    fails := fails || 'manager logged an order'::text;
  exception when others then passed := passed + 1;
  end;

  -- 11. Another company's Admin sees nothing.
  perform set_config('request.jwt.claims', json_build_object('sub', other_id, 'role', 'authenticated')::text, true);
  select count(*) into n from public.equipment_orders where id = ord;
  if n = 0 then passed := passed + 1; else fails := fails || 'other company saw the order'::text; end if;
  select count(*) into n from public.order_tracker_settings where account_id = acct;
  if n = 0 then passed := passed + 1; else fails := fails || 'other company saw the settings'::text; end if;

  -- 12. A super admin grant opens it to a manager; a block closes it to an Admin.
  execute 'reset role';
  insert into public.page_access (account_id, page, user_id, allowed) values
    (acct, '/app/order-tracker', mgr_id, true),
    (acct, '/app/order-tracker', admin2_id, false);
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', mgr_id, 'role', 'authenticated')::text, true);
  select count(*) into n from public.equipment_orders where id = ord;
  if n = 1 then passed := passed + 1; else fails := fails || 'grant did not open it'::text; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', admin2_id, 'role', 'authenticated')::text, true);
  select count(*) into n from public.equipment_orders where id = ord;
  if n = 0 then passed := passed + 1; else fails := fails || 'block did not close it'::text; end if;

  -- 13. Settings keep only this company's people.
  perform set_config('request.jwt.claims', json_build_object('sub', admin_id, 'role', 'authenticated')::text, true);
  update public.order_tracker_settings set ap_ids = array[admin_id, other_id] where account_id = acct;
  select array_to_string(ap_ids, ',') into got from public.order_tracker_settings where account_id = acct;
  if got = admin_id::text then passed := passed + 1; else fails := fails || ('ap list ' || coalesce(got, 'null')); end if;

  -- 14. Deleting the order takes its payments and log with it.
  delete from public.equipment_orders where id = ord;
  execute 'reset role';
  select count(*) into n from public.equipment_order_events where order_id = ord;
  if n = 0 then passed := passed + 1; else fails := fails || ('events left ' || n); end if;

  -- 15. The reminder fn's access check: Admin yes, manager no, blocked Admin no.
  if public.order_tracker_reader_for(admin_id) and not public.order_tracker_reader_for(admin2_id) then
    passed := passed + 1; else fails := fails || 'reader_for wrong for admins'::text; end if;
  delete from public.page_access where user_id = mgr_id;
  if not public.order_tracker_reader_for(mgr_id) then passed := passed + 1; else fails := fails || 'reader_for let a manager in'::text; end if;

  raise exception 'RESULT passed=% of 24 FAILS=%', passed, fails;
end $$;
