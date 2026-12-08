const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {PGlite}=require('@electric-sql/pglite');
const {apply}=require('../calibration-autofill.js');
const row=()=>['1','','','','','','',''];
test('autofill defaults off; STD and device switches are independent and preserve manual edits',()=>{
 const r=row(), auto=[true,true,true];
 apply(r,1,'2',{standard:false,device:false},'flowmeter',auto);assert.deepEqual(r,['1','2','','','','','','']);
 apply(r,1,'4',{standard:true,device:false},'flowmeter',auto);assert.deepEqual([r[2],r[4],r[6]],['4','4','4']);
 apply(r,3,'4.2',{standard:true,device:false},'flowmeter',auto);assert.equal(r[5],'');
 apply(r,3,'4.3',{standard:false,device:true},'flowmeter',auto);assert.deepEqual([r[3],r[5],r[7]],['4.3','4.3','4.3']);
 apply(r,5,'4.4',{standard:true,device:true},'flowmeter',auto);
 apply(r,3,'4.5',{standard:true,device:true},'flowmeter',auto);assert.deepEqual([r[3],r[5],r[7]],['4.5','4.4','4.5']);
 apply(r,2,'4.1',{standard:true,device:true},'flowmeter',auto);assert.deepEqual([r[2],r[4],r[6]],['4.1','4.1','4.1']);
 apply(r,4,'4.9',{standard:true,device:true},'flowmeter',auto);
 apply(r,2,'4.2',{standard:true,device:true},'flowmeter',auto);assert.deepEqual([r[2],r[4],r[6]],['4.2','4.9','4.2']);
});
test('infusion only copies its two STD readings; NIBP fixed STD remains unchanged',()=>{
 const r=row();apply(r,2,'3',{standard:true,device:true},'infusion',[true,true,true]);assert.deepEqual(r,['1','','3','','3','','','']);
 const n=row();apply(n,1,'60',{standard:true,device:true},'nibp',[true,true,true]);assert.equal(n[2],'');
 apply(n,3,'61',{standard:true,device:true},'nibp',[true,true,true]);assert.deepEqual([n[3],n[5],n[7]],['61','61','61']);
});
test('preferences persist independently per account; RLS prevents cross-account reads and writes',async()=>{
 const db=new PGlite();try{
 const a='10000000-0000-4000-8000-000000000001',b='10000000-0000-4000-8000-000000000002';
 await db.exec(`create schema auth;create schema private;create role authenticated;create role anon;create role service_role;
 create table auth.users(id uuid primary key);insert into auth.users values('${a}'),('${b}');
 create function auth.uid() returns uuid language sql as $$select current_setting('test.actor')::uuid$$;
 create function private.has_permission(text) returns boolean language sql as $$select current_setting('test.allowed')='yes'$$;
 grant usage on schema public,private,auth to authenticated;set test.actor='${a}';set test.allowed='yes';`);
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261208044629_calibration_entry_preferences.sql','file://'+__filename),'utf8'));
 await db.exec('set role authenticated');
 const save=()=>db.query(`insert into mems_calibration_entry_preferences(user_id,autofill_standard,autofill_device) values(auth.uid(),true,true)
 on conflict(user_id) do update set user_id=excluded.user_id,autofill_standard=excluded.autofill_standard,autofill_device=excluded.autofill_device`);
 await save();await save();
 await db.exec(`set test.actor='${b}'`);assert.equal((await db.query('select * from mems_calibration_entry_preferences')).rows.length,0);
 await assert.rejects(db.query('insert into mems_calibration_entry_preferences(user_id) values($1)',[a]),/row-level security/);
 await db.exec('insert into mems_calibration_entry_preferences(user_id) values(auth.uid())');
 assert.equal((await db.query('select autofill_standard from mems_calibration_entry_preferences')).rows[0].autofill_standard,false);
 assert.equal((await db.query('update mems_calibration_entry_preferences set autofill_device=false where user_id=$1 returning user_id',[a])).rows.length,0);
 await db.exec(`set test.actor='${a}'`);assert.equal((await db.query('select autofill_device from mems_calibration_entry_preferences')).rows[0].autofill_device,true);
 await db.exec("set test.allowed='no'");assert.equal((await db.query('select * from mems_calibration_entry_preferences')).rows.length,0);
 }finally{await db.close();}
});
