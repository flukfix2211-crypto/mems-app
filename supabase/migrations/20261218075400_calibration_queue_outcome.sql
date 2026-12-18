begin;

-- A queue exception belongs to the registration UUID, not its display ID
-- or the certificate. Trashing/restoring a registration retains its exception.
alter table public.mems_calibration_tools
  add column outcome_status text,
  add column outcome_reason text not null default '',
  add column outcome_updated_at timestamptz,
  add column outcome_updated_by uuid,
  add constraint mems_calibration_tool_outcome_check check (
    (outcome_status is null and outcome_reason = '')
    or (outcome_status is not null and outcome_status in ('damaged', 'failed')
        and char_length(outcome_reason) between 1 and 1000
        and outcome_reason ~ '[^[:space:]]')
  );

grant update (outcome_status, outcome_reason) on public.mems_calibration_tools to authenticated;
create policy "calibration queue outcome editors" on public.mems_calibration_tools
  for update to authenticated
  using (trashed_at is null and (select private.has_permission('calibration')))
  with check (trashed_at is null and (select private.has_permission('calibration')));

create function private.stamp_calibration_queue_outcome() returns trigger
  language plpgsql security invoker set search_path = '' as $$
begin
  new.outcome_updated_at := clock_timestamp();
  new.outcome_updated_by := auth.uid();
  return new;
end;
$$;
revoke all on function private.stamp_calibration_queue_outcome() from public, anon, authenticated;
create trigger stamp_calibration_queue_outcome
  before update of outcome_status, outcome_reason on public.mems_calibration_tools
  for each row execute function private.stamp_calibration_queue_outcome();

notify pgrst, 'reload schema';

commit;
