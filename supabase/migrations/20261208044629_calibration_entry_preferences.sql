begin;
create table public.mems_calibration_entry_preferences (
  user_id uuid primary key default auth.uid() references auth.users(id) on delete cascade,
  autofill_standard boolean not null default false,
  autofill_device boolean not null default false
);
alter table public.mems_calibration_entry_preferences enable row level security;
revoke all on public.mems_calibration_entry_preferences from public, anon, authenticated;
grant select on public.mems_calibration_entry_preferences to authenticated;
grant insert (user_id, autofill_standard, autofill_device) on public.mems_calibration_entry_preferences to authenticated;
grant update (user_id, autofill_standard, autofill_device) on public.mems_calibration_entry_preferences to authenticated;
grant all on public.mems_calibration_entry_preferences to service_role;
create policy "own calibration entry preferences read" on public.mems_calibration_entry_preferences
  for select to authenticated using (user_id = (select auth.uid()) and (select private.has_permission('calibration')));
create policy "own calibration entry preferences insert" on public.mems_calibration_entry_preferences
  for insert to authenticated with check (user_id = (select auth.uid()) and (select private.has_permission('calibration')));
create policy "own calibration entry preferences update" on public.mems_calibration_entry_preferences
  for update to authenticated using (user_id = (select auth.uid()) and (select private.has_permission('calibration')))
  with check (user_id = (select auth.uid()) and (select private.has_permission('calibration')));
commit;
