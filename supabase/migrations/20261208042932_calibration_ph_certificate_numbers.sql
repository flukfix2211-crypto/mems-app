begin;
create table private.mems_calibration_certificate_counters (
  calendar_year integer primary key check (calendar_year between 2000 and 2100),
  last_number bigint not null check (last_number > 0)
);
revoke all on private.mems_calibration_certificate_counters from public, anon, authenticated;
alter table private.mems_calibration_certificate_counters enable row level security;

create or replace function public.mems_next_calibration_certificate(p_calibration_date date default current_date)
returns text language plpgsql volatile security definer set search_path = '' as $$
declare
  calendar_year integer := extract(year from coalesce(p_calibration_date, (now() at time zone 'Asia/Bangkok')::date))::integer;
  sequence_no bigint;
  certificate text;
  prefix text := right(calendar_year::text, 2) || 'PH';
begin
  if auth.uid() is null or not private.has_permission('calibration') then
    raise exception 'ไม่มีสิทธิ์ออกเลขใบรับรองสอบเทียบ' using errcode = '42501';
  end if;
  if calendar_year not between 2000 and 2100 then
    raise exception 'ปีสอบเทียบต้องอยู่ระหว่าง ค.ศ. 2000–2100' using errcode = '23514';
  end if;
  loop
    insert into private.mems_calibration_certificate_counters as counters (calendar_year, last_number)
      values (calendar_year, 1)
      on conflict on constraint mems_calibration_certificate_counters_pkey
      do update set last_number = counters.last_number + 1
      returning last_number into sequence_no;
    certificate := prefix || lpad(sequence_no::text, greatest(4, length(sequence_no::text)), '0');
    exit when not exists (select 1 from public.mems_calibrations where lower(certificate_no) = lower(certificate));
  end loop;
  return certificate;
end;
$$;
revoke all on function public.mems_next_calibration_certificate(date) from public, anon;
grant execute on function public.mems_next_calibration_certificate(date) to authenticated;
commit;
