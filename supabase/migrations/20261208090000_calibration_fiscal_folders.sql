begin;
create table public.mems_calibration_folders (
  id uuid primary key default gen_random_uuid(),
  fiscal_year integer not null unique check (fiscal_year between 2500 and 2700),
  created_by uuid not null default auth.uid(),
  created_at timestamptz not null default now()
);
alter table public.mems_calibration_folders enable row level security;
revoke all on public.mems_calibration_folders from public, anon, authenticated;
grant select on public.mems_calibration_folders to authenticated;
grant insert (fiscal_year) on public.mems_calibration_folders to authenticated;
grant all on public.mems_calibration_folders to service_role;
create policy "calibration folder readers" on public.mems_calibration_folders
  for select to authenticated using ((select private.has_permission('calibration')));
create policy "calibration folder writers" on public.mems_calibration_folders
  for insert to authenticated with check ((select private.has_permission('calibration')) and created_by = (select auth.uid()));

-- NULL is the general registry, including every existing registration and result.
alter table public.mems_calibration_tools add column folder_id uuid references public.mems_calibration_folders(id);
alter table public.mems_calibrations add column folder_id uuid references public.mems_calibration_folders(id);
grant insert (folder_id) on public.mems_calibration_tools to authenticated;
drop index public.mems_calibration_tools_code_idx;
create unique index mems_calibration_tools_general_code_idx on public.mems_calibration_tools(lower(tool_code)) where folder_id is null;
create unique index mems_calibration_tools_folder_code_idx on public.mems_calibration_tools(folder_id, lower(tool_code)) where folder_id is not null;
create index mems_calibrations_folder_history_idx on public.mems_calibrations(folder_id, calibrated_on desc, id desc);

-- Derive storage from the registered tool on every write; clients cannot relocate results.
create function private.set_calibration_folder() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  select folder_id into new.folder_id from public.mems_calibration_tools where id = new.tool_id;
  return new;
end;
$$;
revoke all on function private.set_calibration_folder() from public, anon, authenticated;
create trigger mems_calibration_storage before insert or update on public.mems_calibrations
for each row execute function private.set_calibration_folder();
commit;
