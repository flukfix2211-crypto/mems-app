begin;

-- Keep existing notes and permissions; only relax the requirement to enter one.
alter table public.mems_calibration_tools
  drop constraint mems_calibration_tool_outcome_check,
  add constraint mems_calibration_tool_outcome_check check (
    (outcome_status is null and outcome_reason = '')
    or (outcome_status is not null and outcome_status in ('damaged', 'failed')
        and char_length(outcome_reason) <= 1000
        and (outcome_reason = '' or outcome_reason ~ '[^[:space:]]'))
  );

commit;
