-- New Mighty Wash store logins start without the Uniforms page as well as Violations (Kevan,
-- 2026-12-28). Both are ordinary page blocks: lift them per person on the Team page.
create or replace function public.store_login_page_blocks() returns trigger
language plpgsql security definer set search_path to 'public' as $$
begin
  if new.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
     and new.role = 'manager' and new.role_category is null and cardinality(new.location_ids) = 1 then
    insert into page_access (account_id, user_id, page, allowed)
    values (new.account_id, new.id, '/app/violations', false),
           (new.account_id, new.id, '/app/uniforms', false) on conflict do nothing;
  end if;
  return new;
end $$;

-- A store that signed up after Kevan blocked the existing ones by hand.
insert into public.page_access (account_id, user_id, page, allowed)
select u.account_id, u.id, '/app/uniforms', false from public.users u
where u.account_id = '54f3e299-1f61-4ed2-9921-3d02160b72e6'
  and u.role = 'manager' and u.role_category is null and cardinality(u.location_ids) = 1
on conflict do nothing;
