-- IT > Subscriptions (0291): more than one plan line (Kevan, 2026-12-17). A subscription can
-- have several plans or tiers, each with its own quantity and unit, e.g. "Enterprise, 300
-- cameras" and "LPR add-on, 12 cameras". The first line stays in plan / quantity / unit_label;
-- the rest go here as [{plan, quantity, unit_label}].

create or replace function public.subs_lines_valid(a jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(a) = 'array' and jsonb_array_length(a) <= 20 and not exists (
    select 1 from jsonb_array_elements(a) e
    where jsonb_typeof(e) <> 'object'
       or length(coalesce(e->>'plan', '')) > 160
       or length(coalesce(e->>'unit_label', '')) > 60
       or (e ? 'quantity' and jsonb_typeof(e->'quantity') not in ('number', 'null'))
       -- CASE, because OR doesn't promise to check the type before the cast.
       or case when jsonb_typeof(e->'quantity') = 'number' then (e->>'quantity')::numeric <= 0 or (e->>'quantity')::numeric > 1000000 else false end
  )
$$;

alter table public.subs_services
  add column if not exists extra_lines jsonb not null default '[]'::jsonb check (public.subs_lines_valid(extra_lines));

-- The activity log notes when the extra lines change (as it does for alerts and notes).
create or replace function public.subs_services_log() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a record;
  tracked constant text[] := array[
    'name', 'vendor', 'vendor_website', 'vendor_domain', 'category_id', 'status', 'description', 'plan', 'quantity',
    'unit_label', 'cost', 'billing_cycle', 'cycle_months', 'payment_method', 'gl_code', 'account_number',
    'contract_number', 'login_url', 'login_username', 'owner_name', 'start_date', 'end_date', 'renewal_date',
    'trial_end_date', 'term_months', 'auto_renew', 'cancel_notice_days', 'all_sites', 'location_ids', 'support_phone',
    'support_email', 'support_url', 'rep_name', 'rep_email', 'rep_phone', 'notes', 'watcher_ids',
    'watcher_emails', 'alerts', 'alerts_paused', 'extra_lines'];
  o jsonb;
  n jsonb;
  f text;
  changes jsonb := '[]'::jsonb;
begin
  select * into a from public.subs_actor();
  if tg_op = 'INSERT' then
    insert into public.subs_events (account_id, service_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'created',
      jsonb_build_object('cost', new.cost, 'billing_cycle', new.billing_cycle, 'status', new.status, 'source', new.source));
    return new;
  end if;
  o := to_jsonb(old);
  n := to_jsonb(new);
  foreach f in array tracked loop
    if o->f is distinct from n->f then
      -- Long or list fields are logged as changed, without their contents.
      changes := changes || jsonb_build_array(case
        when f in ('notes', 'description', 'location_ids', 'watcher_ids', 'watcher_emails', 'alerts', 'extra_lines') then jsonb_build_object('f', f)
        else jsonb_build_object('f', f, 'from', o->f, 'to', n->f) end);
    end if;
  end loop;
  if jsonb_array_length(changes) > 0 then
    insert into public.subs_events (account_id, service_id, actor_id, actor_name, kind, data)
    values (new.account_id, new.id, a.id, a.name, 'updated', jsonb_build_object('changes', changes));
  end if;
  return new;
end $$;
