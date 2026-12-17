begin;
drop index public.mems_calibration_tools_general_code_idx;
create unique index mems_annual_inventory_idx
  on public.mems_calibration_tools(folder_id, lower(btrim(inventory_no)))
  where folder_id is not null and btrim(inventory_no) not in ('', '-');
create unique index mems_annual_tool_idx on public.mems_calibrations(folder_id, tool_id)
  where folder_id is not null;

create function private.check_annual_certificate() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' and new.certificate_no = old.certificate_no
    and extract(year from new.calibrated_on) = extract(year from old.calibrated_on) then
    return new;
  end if;
  if new.folder_id is not null and new.certificate_no !~ ('^CAL' || to_char(new.calibrated_on,'YY') || '-PH[0-9]{4,}$') then
    raise exception 'เลขใบรับรองประจำปีต้องตรงกับปีสอบเทียบ เช่น CAL26-PH0001';
  elsif new.folder_id is null and new.certificate_no ~* '^CAL[0-9]{2}-PH' then
    raise exception 'เลขใบรับรองนี้สงวนไว้สำหรับสอบเทียบประจำปี';
  end if;
  return new;
end;
$$;
create trigger validate_annual_certificate after insert or update on public.mems_calibrations
for each row execute function private.check_annual_certificate();

create table private.mems_annual_calibration_certificate_counters (
  calendar_year integer primary key check (calendar_year between 2000 and 2100),
  last_number bigint not null check (last_number > 0)
);
revoke all on private.mems_annual_calibration_certificate_counters from public, anon, authenticated;
alter table private.mems_annual_calibration_certificate_counters enable row level security;

create or replace function public.mems_next_annual_calibration_certificate(p_calibration_date date default current_date)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  calendar_year integer := extract(year from coalesce(p_calibration_date, (now() at time zone 'Asia/Bangkok')::date))::integer;
  sequence_no bigint;
  certificate text;
  prefix text := 'CAL' || right(calendar_year::text, 2) || '-PH';
begin
  if auth.uid() is null or not private.has_permission('calibration') then
    raise exception 'ไม่มีสิทธิ์ออกเลขใบรับรองสอบเทียบ' using errcode = '42501';
  end if;
  if calendar_year not between 2000 and 2100 then
    raise exception 'ปีสอบเทียบต้องอยู่ระหว่าง ค.ศ. 2000–2100' using errcode = '23514';
  end if;
  loop
    insert into private.mems_annual_calibration_certificate_counters as counters (calendar_year, last_number)
      values (calendar_year, 1)
      on conflict on constraint mems_annual_calibration_certificate_counters_pkey
      do update set last_number = counters.last_number + 1
      returning last_number into sequence_no;
    certificate := prefix || lpad(sequence_no::text, greatest(4, length(sequence_no::text)), '0');
    exit when not exists (select 1 from public.mems_calibrations where lower(certificate_no) = lower(certificate));
  end loop;
  return certificate;
end;
$$;
revoke all on function public.mems_next_annual_calibration_certificate(date) from public, anon;
grant execute on function public.mems_next_annual_calibration_certificate(date) to authenticated;
commit;
