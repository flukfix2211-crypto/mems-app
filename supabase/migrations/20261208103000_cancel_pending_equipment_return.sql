begin;

-- Keep the original erroneous event and reason outside the operational ledger.
create table private.equipment_return_cancellations (
  return_id bigint primary key,
  original_return jsonb not null,
  loan_id bigint not null,
  cancelled_at timestamptz not null default statement_timestamp(),
  cancelled_by uuid not null,
  reason text not null check (reason in ('ward_returned_by_mistake','other')),
  remark text check (remark is null or length(remark) between 1 and 300),
  check (reason <> 'other' or remark is not null)
);
alter table private.equipment_return_cancellations enable row level security;
revoke all on private.equipment_return_cancellations from public, anon, authenticated;

create function private.mems_cancel_pending_equipment_return(
  p_return_id bigint, p_reason text, p_remark text
) returns void
language plpgsql security definer set search_path = ''
as $$
declare
  target public.borrow_records;
  previous public.borrow_records;
  original public.borrow_records;
  actor uuid := auth.uid();
  machine_type text;
  machine_no text;
  cleaned text := nullif(btrim(p_remark), '');
begin
  if actor is null or not private.has_permission('prepare') then
    raise exception 'ไม่มีสิทธิ์ยกเลิกรายการแจ้งคืน' using errcode='42501';
  end if;
  if not exists (select 1 from public.app_settings where id='return_cancel_enabled' and bool_value) then
    raise exception 'ระบบยังไม่เปิดใช้การลบแจ้งคืน';
  end if;
  if p_reason is null or p_reason not in ('ward_returned_by_mistake','other')
      or (p_reason='other' and cleaned is null) or length(cleaned)>300 then
    raise exception 'กรุณาเลือกเหตุผลและระบุหมายเหตุให้ถูกต้อง';
  end if;

  select * into target from public.borrow_records where id=p_return_id and action ~ 'คืน';
  if not found then raise exception 'ไม่พบรายการแจ้งคืน กรุณารีเฟรชรายการ'; end if;
  machine_type := public.mems_type_key(target.equipment_name);
  machine_no := public.mems_number_key(target.equipment_number);
  if nullif(machine_type,'') is null or nullif(machine_no,'') is null then
    raise exception 'ระบุเครื่องไม่ได้ กรุณาตรวจสอบทะเบียน';
  end if;
  -- The receipt and normal loan lifecycle use this same equipment lock.
  perform pg_advisory_xact_lock(hashtextextended(machine_type||'::'||machine_no,0));
  select * into target from public.borrow_records where id=p_return_id and action ~ 'คืน' for update;
  if not found or public.mems_type_key(target.equipment_name) is distinct from machine_type
      or public.mems_number_key(target.equipment_number) is distinct from machine_no then
    raise exception 'รายการแจ้งคืนเปลี่ยนแล้ว กรุณารีเฟรชรายการ';
  end if;
  perform 1 from public.equipment_return_checks where return_id=p_return_id and confirmed_at is null for update;
  if not found then raise exception 'ตรวจรับแล้วหรือไม่อยู่ในคิว กรุณารีเฟรชรายการ'; end if;
  if exists (select 1 from public.borrow_records b
      where public.mems_type_key(b.equipment_name)=machine_type
        and public.mems_number_key(b.equipment_number)=machine_no
        and b.action ~ '(ยืม|คืน|ย้าย)'
        and (b.recorded_at,b.id)>(target.recorded_at,target.id)) then
    raise exception 'มีรายการใหม่กว่าการแจ้งคืนนี้ กรุณาตรวจประวัติเครื่อง';
  end if;

  select * into previous from public.borrow_records b
    where public.mems_type_key(b.equipment_name)=machine_type
      and public.mems_number_key(b.equipment_number)=machine_no
      and b.action ~ '(ยืม|คืน|ย้าย)'
      and (b.recorded_at,b.id)<(target.recorded_at,target.id)
    order by b.recorded_at desc,b.id desc limit 1;
  if previous.id is null or previous.action !~ '(ยืม|ย้าย)' then
    raise exception 'ไม่พบรอบยืมเดิมที่จะกู้คืน กรุณาตรวจประวัติเครื่อง';
  end if;
  select * into original from public.borrow_records b
    where b.id=coalesce(target.loan_id,previous.loan_id,case when previous.action ~ 'ยืม' then previous.id end)
      and public.mems_type_key(b.equipment_name)=machine_type
      and public.mems_number_key(b.equipment_number)=machine_no
      and b.action ~ 'ยืม' and (b.recorded_at,b.id)<=(previous.recorded_at,previous.id);
  if original.id is null or exists (select 1 from public.borrow_records b
      where public.mems_type_key(b.equipment_name)=machine_type
        and public.mems_number_key(b.equipment_number)=machine_no
        and b.action ~ '(ยืม|คืน)'
        and (b.recorded_at,b.id)>(original.recorded_at,original.id)
        and (b.recorded_at,b.id)<=(previous.recorded_at,previous.id)) then
    raise exception 'ไม่พบวันยืมจริงที่เชื่อมกับรอบนี้ กรุณาตรวจประวัติเครื่อง';
  end if;

  insert into private.equipment_return_cancellations
    (return_id,original_return,loan_id,cancelled_by,reason,remark)
    values (target.id,to_jsonb(target),original.id,actor,p_reason,cleaned);
  delete from public.equipment_return_checks where return_id=target.id and confirmed_at is null;
  if not found then raise exception 'สถานะตรวจรับเปลี่ยนแล้ว กรุณารีเฟรชรายการ'; end if;
  delete from public.borrow_records where id=target.id;
  if not found then raise exception 'ไม่พบรายการแจ้งคืน กรุณารีเฟรชรายการ'; end if;
end
$$;
revoke all on function private.mems_cancel_pending_equipment_return(bigint,text,text) from public,anon,authenticated;
grant execute on function private.mems_cancel_pending_equipment_return(bigint,text,text) to authenticated;

create function public.mems_cancel_pending_equipment_return(
  p_return_id bigint, p_reason text, p_remark text default null
) returns void
language sql security invoker set search_path = ''
as $$
  select private.mems_cancel_pending_equipment_return(p_return_id,p_reason,p_remark);
$$;
revoke all on function public.mems_cancel_pending_equipment_return(bigint,text,text) from public,anon,authenticated;
grant execute on function public.mems_cancel_pending_equipment_return(bigint,text,text) to authenticated;
insert into public.app_settings(id,bool_value) values('return_cancel_enabled',true) on conflict(id) do nothing;
notify pgrst, 'reload schema';
commit;
