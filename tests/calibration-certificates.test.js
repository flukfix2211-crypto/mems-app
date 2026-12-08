const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {PGlite}=require('@electric-sql/pglite');
test('PH certificates use calendar years, unique annual counters and retain permissions and legacy numbers',async()=>{
 const db=new PGlite();
 try {
  await db.exec(`create schema private;create schema auth;create role authenticated;create role anon;
   create function auth.uid() returns uuid language sql as $$select nullif(current_setting('test.actor',true),'')::uuid$$;
   create function private.has_permission(text) returns boolean language sql as $$select current_setting('test.allowed',true)='yes'$$;
   create table public.mems_calibrations(certificate_no text);
   insert into mems_calibrations values('CA-5-69-10731-02810'),('26PH0001');
   grant usage on schema public,auth,private to authenticated;
   set test.actor='10000000-0000-4000-8000-000000000001';set test.allowed='yes';`);
  const dir=path.join(__dirname,'../supabase/migrations');
  const file=fs.readdirSync(dir).find(n=>n.endsWith('_calibration_ph_certificate_numbers.sql'));
  await db.exec(fs.readFileSync(path.join(dir,file),'utf8'));
  const next=async date=>(await db.query('select public.mems_next_calibration_certificate($1::date) n',[date])).rows[0].n;
  await db.exec('set role authenticated');
  assert.equal(await next('2026-12-08'),'26PH0002');
  assert.equal(await next('2026-12-31'),'26PH0003');
  assert.equal(await next('2027-01-01'),'27PH0001');
  assert.equal(await next('2026-01-01'),'26PH0004');
  const issued=await Promise.all(Array.from({length:10},()=>next('2027-02-01')));
  assert.equal(new Set(issued).size,10);
  await assert.rejects(next('1999-12-31'),/ปีสอบเทียบ/);
  await assert.rejects(db.query('select * from private.mems_calibration_certificate_counters'),/permission denied/);
  await db.exec("set test.allowed='no'");await assert.rejects(next('2026-12-08'),/ไม่มีสิทธิ์/);
  await db.exec("set test.allowed='yes';set test.actor=''");await assert.rejects(next('2026-12-08'),/ไม่มีสิทธิ์/);
  await db.exec('reset role');
  await db.exec('update private.mems_calibration_certificate_counters set last_number=9999 where calendar_year=2027');
  assert.equal(await (async()=>{await db.exec("set test.actor='10000000-0000-4000-8000-000000000001'");return next('2027-01-01')})(),'27PH10000');
  assert.equal((await db.query('select certificate_no from mems_calibrations where certificate_no like \'CA-%\'')).rows[0].certificate_no,'CA-5-69-10731-02810');
 } finally {await db.close();}
});
