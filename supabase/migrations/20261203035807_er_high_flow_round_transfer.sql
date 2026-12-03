begin;
-- Private evidence also gates the automatic-transfer exception in the existing permission trigger.
create table private.high_flow_round_transfers (
 transfer_id bigint primary key references public.borrow_records(id) deferrable initially deferred,
 source_id text not null,
 previous_record_id bigint not null references public.borrow_records(id),
 equipment_number text not null,
 ward text not null,
 round_date date not null,
 observed_at timestamptz not null,
 synced_at timestamptz not null default statement_timestamp(),
 unique(previous_record_id)
);
alter table private.high_flow_round_transfers enable row level security;
revoke all on private.high_flow_round_transfers from public,anon,authenticated;

create table private.round_sync_credentials (
 singleton boolean primary key default true check(singleton),
 token_hash bytea not null
);
alter table private.round_sync_credentials enable row level security;
revoke all on private.round_sync_credentials from public,anon,authenticated;

create function public.mems_authorize_round_sync(p_token text) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.round_sync_credentials where token_hash=extensions.digest(p_token,'sha256'))
$$;
revoke all on function public.mems_authorize_round_sync(text) from public,anon,authenticated;
grant execute on function public.mems_authorize_round_sync(text) to service_role;

create or replace function private.guard_ward_transfer_permission()
returns trigger language plpgsql security invoker set search_path='' as $$
begin
 -- Only the database-owned synchronizer can create this evidence. User-supplied notes/GUCs cannot bypass permission.
 if tg_op='INSERT' and current_user='postgres' and new.action='🔁 ย้ายวอร์ด'
    and public.mems_type_key(new.equipment_name)='high flow' and new.note='ย้ายจาก ER'
    and new.staff_name='ระบบอัตโนมัติจาก Round Ventilator' then
   if exists(select 1 from private.high_flow_round_transfers e
     where e.transfer_id=new.id and e.equipment_number=public.mems_number_key(new.equipment_number)
       and e.ward=new.ward and e.observed_at=new.recorded_at) then return new; end if;
 end if;
 if new.action like '%ย้าย%' and not exists (
   select 1 from public.user_profiles p where p.id=(select auth.uid()) and p.active and p.can_transfer_ward
     and (p.role='admin' or 'borrow'=any(p.permissions) or 'dashboard'=any(p.permissions))
 ) then raise exception 'บัญชีนี้ไม่มีสิทธิ์ย้ายวอร์ดเครื่องมือ' using errcode='42501'; end if;
 return new;
end $$;

-- Service role only: observations are fetched by the worker from the fixed Round source, never supplied by a browser.
create function public.mems_apply_er_high_flow_rounds(p_rows jsonb) returns integer
language plpgsql security definer set search_path='' as $$
declare observation record; holder public.borrow_records; transfer bigint; moved integer:=0;
 today date:=(statement_timestamp() at time zone 'Asia/Bangkok')::date;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>2000 then
   raise exception 'Invalid Round observations';
 end if;
 -- Serialize workers, then share the same per-machine lock used by borrowing, returning and manual transfers.
 perform pg_advisory_xact_lock(hashtextextended('mems-er-high-flow-round-sync',0));
 for observation in
   select distinct on (public.mems_number_key(r.number)) r.*
   from jsonb_to_recordset(p_rows) as r(source_id text,number text,ward text,round_date date,observed_at timestamptz)
   where nullif(btrim(r.source_id),'') is not null and r.number ~ '^[0-9]{1,10}$'
     and r.ward=any(array['อายุรกรรมหญิง (M.ญ)','EENT','ศัลยกรรมหญิง','ศัลยกรรมกระดูก','ศัลยกรรมชาย',
       'อายุรกรรมชาย (M.ช)','Semi ICU','ICU 100 ปี','กจ.3','กจ.2','TM','เด็กล่าง','PICU','เด็กบน',
       'ICU ญสส.','ห้องคลอด LR','หลังคลอด PP','ญสส.9','Premium ญสส.8','ญสส.7','ICU.S','ICU Neuro',
       'NICU','SNB','กจ.4','AIIR','สธ.7','สธ.6','ศูนย์เปล','เคมีบำบัด'])
     and r.round_date between today-7 and today
     and r.observed_at<=statement_timestamp()
     and (r.observed_at at time zone 'Asia/Bangkok')::date>=r.round_date
   order by public.mems_number_key(r.number),r.round_date desc,r.observed_at desc
 loop
   perform pg_advisory_xact_lock(hashtextextended('high flow::'||public.mems_number_key(observation.number),0));
   select * into holder from public.borrow_records
   where public.mems_type_key(equipment_name)='high flow'
     and public.mems_number_key(equipment_number)=public.mems_number_key(observation.number)
     and action ~ '(ยืม|คืน|ย้าย)' order by recorded_at desc,id desc limit 1;
   if holder.id is null or holder.action !~ '(ยืม|ย้าย)' or holder.ward is distinct from 'ER'
      or observation.observed_at<=holder.recorded_at
      or observation.round_date<(holder.recorded_at at time zone 'Asia/Bangkok')::date then continue; end if;
   if (select count(*) from public.assets where public.mems_type_key(type)='high flow'
       and no::text=public.mems_number_key(observation.number))<>1 then continue; end if;
   transfer:=nextval(pg_get_serial_sequence('public.borrow_records','id'));
   insert into private.high_flow_round_transfers(transfer_id,source_id,previous_record_id,equipment_number,ward,round_date,observed_at)
   values(transfer,observation.source_id,holder.id,public.mems_number_key(observation.number),observation.ward,observation.round_date,observation.observed_at);
   insert into public.borrow_records(id,record_date,record_time,action,equipment_name,equipment_number,ward,staff_name,recorded_at,note)
   values(transfer,(observation.observed_at at time zone 'Asia/Bangkok')::date,
     (observation.observed_at at time zone 'Asia/Bangkok')::time,'🔁 ย้ายวอร์ด',holder.equipment_name,holder.equipment_number,
     observation.ward,'ระบบอัตโนมัติจาก Round Ventilator',observation.observed_at,'ย้ายจาก ER');
   moved:=moved+1;
 end loop;
 return moved;
end $$;
revoke all on function public.mems_apply_er_high_flow_rounds(jsonb) from public,anon,authenticated;
grant execute on function public.mems_apply_er_high_flow_rounds(jsonb) to service_role;

-- Production scheduler. Deploy sync-er-high-flow-rounds before enabling this migration.
-- Generate the worker secret inside the database; never place it in a repository or cron command.
do $$
declare worker_token text;
begin
 select decrypted_secret into worker_token from vault.decrypted_secrets where name='mems_round_sync_key';
 if worker_token is null then
   worker_token:=encode(extensions.gen_random_bytes(32),'hex');
   perform vault.create_secret(worker_token,'mems_round_sync_key','High Flow Round sync worker');
 end if;
 insert into private.round_sync_credentials(singleton,token_hash) values(true,extensions.digest(worker_token,'sha256'));
end $$;
select cron.schedule('mems-er-high-flow-round-sync','*/5 * * * *',$job$
 select net.http_post(
   url:='https://pxmhmgdbuhmubviuxcxp.supabase.co/functions/v1/sync-er-high-flow-rounds',
   headers:=jsonb_build_object('Content-Type','application/json','x-mems-round-sync-key',
     (select decrypted_secret from vault.decrypted_secrets where name='mems_round_sync_key')),
   body:='{}'::jsonb,timeout_milliseconds:=60000
 );
$job$);
commit;
