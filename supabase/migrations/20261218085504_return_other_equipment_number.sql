-- Exact-number returns retain the original loan_id and record the actual returning ward.
begin;
set local lock_timeout = '5s';
alter table public.borrow_records add column return_from_record_id bigint;
comment on column public.borrow_records.return_from_record_id is
  'Equipment event shown to the operator when selecting an exact-number return.';

CREATE OR REPLACE FUNCTION private.mems_borrow_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare a public.assets; latest public.borrow_records; prep public.prepare_records; total int; origin bigint;
begin
 if tg_op='UPDATE' then
   if (new.equipment_name,new.equipment_number,new.action,new.ward,new.loan_id,new.request_id,new.return_from_record_id) is distinct from (old.equipment_name,old.equipment_number,old.action,old.ward,old.loan_id,old.request_id,old.return_from_record_id) then
     raise exception 'แก้ประเภทธุรกรรม เครื่อง หรือตึกไม่ได้ กรุณาใช้การย้ายตึก';
   end if;
   if new.recorded_at is distinct from old.recorded_at and old.action ~ '(ยืม|คืน|ย้าย)' then
     perform pg_advisory_xact_lock(hashtextextended(public.mems_type_key(old.equipment_name)||'::'||public.mems_number_key(old.equipment_number),0));
     if exists(select 1 from public.borrow_records r where r.id<>old.id
       and public.mems_type_key(r.equipment_name)=public.mems_type_key(old.equipment_name)
       and public.mems_number_key(r.equipment_number)=public.mems_number_key(old.equipment_number)
       and r.action ~ '(ยืม|คืน|ย้าย)' and
       (((r.recorded_at,r.id)<(old.recorded_at,old.id) and (r.recorded_at,r.id)>=(new.recorded_at,new.id)) or
        ((r.recorded_at,r.id)>(old.recorded_at,old.id) and (r.recorded_at,r.id)<=(new.recorded_at,new.id)))) then
       raise exception 'เวลาใหม่สลับลำดับยืม–คืนหรือย้ายตึก กรุณาตรวจประวัติก่อน';
     end if;
   end if;
   new.record_date:=(new.recorded_at at time zone 'Asia/Bangkok')::date;
   new.record_time:=(new.recorded_at at time zone 'Asia/Bangkok')::time;
   return new;
 end if;
 new.record_date:=(new.recorded_at at time zone 'Asia/Bangkok')::date;
 new.record_time:=(new.recorded_at at time zone 'Asia/Bangkok')::time;
 if new.return_from_record_id is not null and coalesce(new.action,'') !~ 'คืน' then
   raise exception 'ระบุรายการยืมเดิมได้เฉพาะตอนคืนเครื่อง';
 end if;
 if new.action !~ '(ยืม|คืน|ย้าย)' then return new; end if;
 if new.recorded_at>statement_timestamp()+interval '5 seconds' then raise exception 'เวลาธุรกรรมต้องไม่เป็นอนาคต'; end if;
 if nullif(btrim(new.ward),'') is null or nullif(btrim(new.staff_name),'') is null then raise exception 'กรุณาระบุตึกและชื่อ'; end if;
 perform pg_advisory_xact_lock(hashtextextended(public.mems_type_key(new.equipment_name)||'::'||public.mems_number_key(new.equipment_number),0));
 select count(*) into total from public.assets where public.mems_type_key(type)=public.mems_type_key(new.equipment_name) and no::text=public.mems_number_key(new.equipment_number);
 if total<>1 then raise exception 'เพิ่มทะเบียนพร้อมหมายเลขก่อน หรือแก้ทะเบียนซ้ำ'; end if;
 select * into a from public.assets where public.mems_type_key(type)=public.mems_type_key(new.equipment_name) and no::text=public.mems_number_key(new.equipment_number);
 new.equipment_name:=a.type; new.equipment_number:=a.no::text;
 select * into latest from public.borrow_records where public.mems_type_key(equipment_name)=public.mems_type_key(a.type) and public.mems_number_key(equipment_number)=a.no::text and action ~ '(ยืม|คืน|ย้าย)' order by recorded_at desc,id desc limit 1;
 if new.recorded_at < latest.recorded_at then raise exception 'เวลาบันทึกต้องไม่ก่อนธุรกรรมล่าสุดของเครื่อง'; end if;
 if new.action ~ 'ยืม' then
   if a.status is distinct from 'ใช้งานได้' then raise exception 'เครื่องไม่พร้อมใช้'; end if;
   if latest.action ~ '(ยืม|ย้าย)' then raise exception 'เครื่องถูกยืมอยู่'; end if;
   select * into prep from public.prepare_records where status='เตรียม' and public.mems_type_key(equipment_type)=public.mems_type_key(a.type) and public.mems_number_key(equipment_number)=a.no::text order by id limit 1 for update;
   if prep.id is null or prep.ward is distinct from new.ward then raise exception 'เครื่องไม่ได้เตรียมให้หน่วยงานนี้'; end if;
   new.loan_id:=new.id;
 elsif new.action ~ '(คืน|ย้าย)' then
   if latest.id is null or latest.action !~ '(ยืม|ย้าย)' then raise exception 'ไม่มีรอบยืมเปิดอยู่ หรือคืนแล้ว'; end if;
   if new.action ~ 'คืน' and new.return_from_record_id is not null then
     if auth.uid() is null or not private.has_permission('borrow') then
       raise exception 'ไม่มีสิทธิ์คืนเครื่อง' using errcode='42501';
     end if;
     if new.return_from_record_id is distinct from latest.id then
       raise exception 'สถานะเครื่องเปลี่ยนแล้ว กรุณาค้นหาเครื่องอีกครั้ง';
     end if;
     if public.mems_return_receipt_enabled() and exists(
       select 1 from public.equipment_return_checks c join public.borrow_records b on b.id=c.return_id
       where c.confirmed_at is null and public.mems_type_key(b.equipment_name)=public.mems_type_key(a.type)
         and public.mems_number_key(b.equipment_number)=a.no::text) then
       raise exception 'เครื่องรอตรวจรับคืนอยู่แล้ว';
     end if;
     if latest.ward is distinct from new.ward then
       new.note := 'คืนหมายเลขอื่น · วอร์ดที่ถือเครื่องล่าสุด: '||coalesce(latest.ward,'ไม่ทราบ');
     end if;
   end if;
   if new.action ~ 'คืน' and new.return_from_record_id is null and latest.ward is distinct from new.ward
      and not (latest.ward is not distinct from 'ER' and public.mems_type_key(a.type) = 'high flow')
      and not (coalesce(latest.ward in ('PICU','เด็กล่าง') and new.ward in ('PICU','เด็กล่าง'),false)) then raise exception 'เครื่องอยู่ตึกอื่น กรุณาย้ายตึกก่อน'; end if;
   if new.action ~ 'ย้าย' and latest.ward is not distinct from new.ward then raise exception 'เครื่องอยู่ตึกนี้แล้ว'; end if;
   if new.action ~ 'ย้าย' and new.note is distinct from 'ย้ายจาก '||latest.ward then raise exception 'ตึกผู้ถือเครื่องเปลี่ยนแล้ว กรุณาโหลดข้อมูลล่าสุด'; end if;
   origin:=coalesce(latest.loan_id,case when latest.action ~ 'ยืม' then latest.id end);
   if origin is null then
     select min(r.id) into origin from public.borrow_records r
     where r.action ~ 'ยืม' and public.mems_type_key(r.equipment_name)=public.mems_type_key(a.type)
     and public.mems_number_key(r.equipment_number)=a.no::text
     and (r.recorded_at,r.id)<=(latest.recorded_at,latest.id)
     and not exists(select 1 from public.borrow_records c where c.action ~ 'คืน'
       and public.mems_type_key(c.equipment_name)=public.mems_type_key(a.type)
       and public.mems_number_key(c.equipment_number)=a.no::text
       and (c.recorded_at,c.id)>(r.recorded_at,r.id) and (c.recorded_at,c.id)<=(latest.recorded_at,latest.id))
     having count(*)=1;
   end if;
   new.loan_id:=origin; -- Legacy move without origin stays incomplete, never invent a start.
 end if;
 new.record_date:=(new.recorded_at at time zone 'Asia/Bangkok')::date;
 new.record_time:=(new.recorded_at at time zone 'Asia/Bangkok')::time;
 return new;
end $function$;

CREATE OR REPLACE FUNCTION public.mems_equipment_batch(request_id uuid, payload jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare item jsonb; cached public.equipment_requests; ids jsonb:='[]'; rid bigint; mode text:=payload->>'mode'; ts timestamptz; holder public.borrow_records; confirmation jsonb;
begin
 if auth.uid() is null or not private.is_active_user() then raise exception 'กรุณาเข้าสู่ระบบ' using errcode='42501'; end if;
 if request_id is null or mode is null or mode not in ('prepare','deliver','borrow','return') or jsonb_typeof(payload->'items') is distinct from 'array' or jsonb_array_length(payload->'items')=0 then raise exception 'ข้อมูลไม่ครบ'; end if;
 perform pg_advisory_xact_lock(hashtextextended(request_id::text,1));
 select * into cached from public.equipment_requests where id=request_id;
 if found then
   if cached.payload<>payload then raise exception 'รหัสบันทึกถูกใช้กับรายการอื่น'; end if;
   perform private.mems_verify_request(request_id,payload,cached.result);
   return cached.result;
 end if;
 if mode<>'prepare' and jsonb_array_length(payload->'items') > (case when not exists(select 1 from jsonb_array_elements(payload->'items') x where public.mems_type_key(x->>'equipment')<>'infusion pump') then 10 else 5 end) then raise exception 'เกินจำนวนสูงสุดต่อครั้ง'; end if;
 if exists(select 1 from jsonb_array_elements(payload->'items') x group by public.mems_type_key(x->>'equipment'),public.mems_number_key(x->>'number') having count(*)>1) then raise exception 'รายการเครื่องซ้ำ'; end if;
 -- Lock every machine in deterministic order before writes; all-or-nothing on error.
 for item in select x from jsonb_array_elements(payload->'items') x order by public.mems_type_key(x->>'equipment'),public.mems_number_key(x->>'number') loop
   perform pg_advisory_xact_lock(hashtextextended(public.mems_type_key(item->>'equipment')||'::'||public.mems_number_key(item->>'number'),0));
 end loop;
 ts:=coalesce((payload->>'timestamp')::timestamptz,statement_timestamp());
 for item in select x from jsonb_array_elements(payload->'items') x loop
   if mode in ('prepare','deliver') then
     select * into holder from public.borrow_records
     where public.mems_type_key(equipment_name)=public.mems_type_key(item->>'equipment')
       and public.mems_number_key(equipment_number)=public.mems_number_key(item->>'number')
       and action ~ '(ยืม|คืน|ย้าย)' order by recorded_at desc,id desc limit 1;
     if holder.action ~ '(ยืม|ย้าย)' then
       if not private.has_permission('prepare') then raise exception 'ไม่มีสิทธิ์เตรียมเครื่อง' using errcode='42501'; end if;
       select x into confirmation from jsonb_array_elements(coalesce(payload->'unreturned','[]'::jsonb)) x
       where public.mems_type_key(x->>'equipment')=public.mems_type_key(item->>'equipment')
         and public.mems_number_key(x->>'number')=public.mems_number_key(item->>'number');
       if confirmation is null or confirmation->>'ward' is distinct from holder.ward
          or (confirmation->>'lastUpdate')::timestamptz is distinct from holder.recorded_at then
         raise exception 'สถานะยืมเปลี่ยนแล้ว กรุณาโหลดข้อมูลและยืนยันคืนเครื่องอีกครั้ง';
       end if;
       insert into public.borrow_records(record_date,record_time,action,equipment_name,equipment_number,ward,staff_name,shift,recorded_at,note)
       values((ts at time zone 'Asia/Bangkok')::date,(ts at time zone 'Asia/Bangkok')::time,'🟥 คืน',item->>'equipment',item->>'number',holder.ward,payload->>'name',payload->>'shift',ts,'หน่วยงาน '||holder.ward||' ไม่คีย์คืนเครื่อง') returning id into rid;
       if public.mems_return_receipt_enabled() then
         perform public.mems_confirm_equipment_return(rid,payload->>'name');
       end if;
     end if;
   end if;
   if mode in ('prepare','deliver') then
     insert into public.prepare_records(request_id,record_date,record_time,equipment_type,equipment_number,ward,prepared_by,recorded_at,status)
     values(mems_equipment_batch.request_id,(ts at time zone 'Asia/Bangkok')::date,(ts at time zone 'Asia/Bangkok')::time,item->>'equipment',item->>'number',payload->>'ward',payload->>'name',ts,'เตรียม') returning id into rid;
   end if;
   if mode<>'prepare' then
     insert into public.borrow_records(request_id,record_date,record_time,action,equipment_name,equipment_number,ward,staff_name,shift,recorded_at,note,return_from_record_id)
     values(mems_equipment_batch.request_id,(ts at time zone 'Asia/Bangkok')::date,(ts at time zone 'Asia/Bangkok')::time,case when mode='return' then '🟥 คืน' else '🟩 ยืม' end,item->>'equipment',item->>'number',payload->>'ward',payload->>'name',payload->>'shift',ts,case when mode='deliver' then 'เตรียมพร้อมส่ง (แอดมินนำส่ง)' end,
       case when mode='return' then (item->>'returnFromRecordId')::bigint end) returning id into rid;
   end if;
   ids:=ids||jsonb_build_array(jsonb_build_object('id',rid));
 end loop;
 insert into public.equipment_requests(id,payload,result) values(request_id,payload,ids);
 return ids;
end $function$;

create function public.mems_lookup_other_return(p_type text,p_number text)
returns table(equipment text,number text,holding_ward text,borrowing_ward text,record_id text)
language plpgsql stable security invoker set search_path='' as $$
declare
  t text := public.mems_type_key(p_type);
  n text := public.mems_number_key(p_number);
  asset_type text;
  matches integer;
  holder public.borrow_records;
begin
  if auth.uid() is null or not private.has_permission('borrow') then
    raise exception 'ไม่มีสิทธิ์คืนเครื่อง' using errcode='42501';
  end if;
  if nullif(t,'') is null or nullif(n,'') is null then return; end if;
  select count(*), min(a.type) into matches,asset_type
    from public.assets a where public.mems_type_key(a.type)=t and a.no::text=n;
  if matches > 1 then raise exception 'หมายเลขซ้ำในทะเบียน กรุณาให้ศูนย์เครื่องมือแพทย์ตรวจสอบ'; end if;
  if matches = 0 then return; end if;
  select b.* into holder from public.borrow_records b
    where public.mems_type_key(b.equipment_name)=t and public.mems_number_key(b.equipment_number)=n
      and b.action ~ '(ยืม|คืน|ย้าย)'
    order by b.recorded_at desc,b.id desc limit 1;
  if public.mems_return_receipt_enabled() and exists(
    select 1 from public.equipment_return_checks c join public.borrow_records b on b.id=c.return_id
    where c.confirmed_at is null and public.mems_type_key(b.equipment_name)=t
      and public.mems_number_key(b.equipment_number)=n) then
    raise exception 'เครื่องรอตรวจรับคืนอยู่แล้ว';
  end if;
  if holder.id is null or holder.action !~ '(ยืม|ย้าย)' then return; end if;
  return query select asset_type,n,holder.ward,
    (select b.ward from public.borrow_records b
      where b.id=coalesce(holder.loan_id,case when holder.action ~ 'ยืม' then holder.id end)
        and b.action ~ 'ยืม' and public.mems_type_key(b.equipment_name)=t
        and public.mems_number_key(b.equipment_number)=n),holder.id::text;
end
$$;
revoke all on function public.mems_lookup_other_return(text,text) from public,anon;
grant execute on function public.mems_lookup_other_return(text,text) to authenticated;
notify pgrst, 'reload schema';
commit;
