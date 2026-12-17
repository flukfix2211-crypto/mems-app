const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {PGlite}=require('@electric-sql/pglite');
const root=require('node:path').join(__dirname,'..');
const source=fs.readFileSync(root+'/calibration.js','utf8');
const catalogue=vm.createContext({});vm.runInContext(fs.readFileSync(root+'/calibration-catalogue.js','utf8'),catalogue);
const types=vm.runInContext('[...additionalCalibrationTypes,...legacyCalibrationTypes]',catalogue);
const devices={general:[{title:'Temperature',unit:'C'}],refrig:[{title:'Temperature',unit:'C'}],infusion:[{title:'Flow',unit:'ml/h'},{title:'Volume',unit:'ml'}],...Object.fromEntries(types.map(t=>[t.method,t.fields]))};
const collect=source.slice(source.indexOf('  function collectMeasurements()'),source.indexOf('  async function save()'));
const blank=()=>['1','','','','','','',''];
function context(method){return {device:{value:method},devices,rowsByDevice:new Map([[method,devices[method].map(f=>({unit:f.unit,rows:[blank()],budget:['','','','']}))]]),numeric:v=>v===''?null:Number(v),usesNibpWorkbook:()=>false};}
function collected(ctx){return vm.runInNewContext(collect+';collectMeasurements()',ctx);}
test('every device supports confirmed unmeasured parameters, including prefilled STD and fixed setpoints',()=>{
 for(const method of Object.keys(devices)){
  const ctx=context(method);ctx.rowsByDevice.get(method).forEach(s=>{s.rows[0][1]='50';if(method!=='infusion')s.rows[0][2]='50';});
  const result=collected(ctx);assert.equal(result.length,devices[method].length,method);
  assert.ok(result.every(s=>s.not_measured===true&&s.rows.length===0),method);
 }
});
test('measured zeros are real values; partially measured rows still require completion',()=>{
 const ctx=context('defibrillator');ctx.rowsByDevice.get('defibrillator')[0].rows=[['1','0','','0','','0','','0']];
 const result=collected(ctx);assert.equal(result[0].rows.length,1);assert.equal(result[0].rows[0][3],0);assert.equal(result[1].not_measured,true);
 ctx.rowsByDevice.get('defibrillator')[0].rows[0][5]='';assert.throws(()=>collected(ctx),/ครบ 3 รอบ/);
});
test('certificate tables retain omitted parameters with N/A and literal hyphens for all device layouts',()=>{
 const block=source.slice(source.indexOf('      const tables = (record.measurements'),source.indexOf('      for (const { head, rows, xray, grouped } of tables)'));
 for(const method of Object.keys(devices)){
  const record={method,measurements:devices[method].map(f=>({unit:f.unit,rows:[],budget:[0,0,0,0],not_measured:true}))};
  const ctx={record,devices,workbookLayout:method==='digital-bp',resultsTableTop:0,finalY:0,typeNames:{},usesNibpWorkbook:()=>false};
  const tables=vm.runInNewContext(block+';tables',ctx);
  assert.equal(tables.length,devices[method].length,method);
  for(const t of tables){assert.equal(t.rows[0][0],'N/A');assert.ok(t.rows[0].slice(1).every(v=>v==='-'));}
 }
});
test('save requires confirmation before any write and cancellation preserves the form',async()=>{
 const block=source.slice(source.indexOf('  async function save()'),source.indexOf('  const pdfLayoutKey'));
 const fields={calCertificate:'26PH0001',calOperator:'Tester',calDate:'2026-12-08',calStandardReference:'',calAmbientTemperature:'23',calHumidity:'50',calNotes:''};
 let writes=0,dialog='';
 const ctx={editingRecordId:null,activeTool:{id:'tool'},device:{value:'defibrillator'},devices,
  get:id=>({value:fields[id]}),numeric:v=>v===''?null:Number(v),collectMeasurements:()=>devices.defibrillator.map(f=>({unit:f.unit,rows:[],not_measured:true})),
  window:{confirm:m=>{dialog=m;return false;}},supabase:{from:()=>{writes++;throw new Error('WRITE');}}};
 await vm.runInNewContext(block+';save()',ctx);assert.equal(writes,0);assert.match(dialog,/N\/A/);for(const f of devices.defibrillator)assert.ok(dialog.includes(f.title));
 ctx.window.confirm=()=>true;ctx.memsWithSaveFeedback=fn=>fn();ctx.crypto={randomUUID:()=> 'id'};ctx.pending=null;
 await assert.rejects(vm.runInNewContext(block+';save()',ctx),/WRITE/);assert.equal(writes,1);
});
test('database validator accepts explicit unmeasured parameters across every method but rejects unconfirmed or partial data',async()=>{
 const db=new PGlite();try{
 await db.exec(`create schema auth;create schema private;create role authenticated;create role service_role;create role anon;
 create function auth.uid() returns uuid language sql as $$select '10000000-0000-4000-8000-000000000001'::uuid$$;
 create function private.has_permission(text) returns boolean language sql as $$select true$$;`);
 await db.exec(fs.readFileSync(root+'/supabase/migrations/20261110044500_mems_calibrations.sql','utf8'));
 await db.exec('alter table mems_calibration_tools drop constraint mems_calibration_tools_method_check;alter table mems_calibrations drop constraint mems_calibrations_method_check');
 await db.exec(fs.readFileSync(root+'/supabase/migrations/20261208051000_calibration_unmeasured_parameters.sql','utf8'));
 for(const method of Object.keys(devices)){
  const id=(await db.query("insert into mems_calibration_tools(method,name,department,tool_code) values($1,$1,'ICU',$1) returning id",[method])).rows[0].id;
  const measurements=collected(context(method));
  const save=m=>db.query("insert into mems_calibrations(id,tool_id,calibrated_on,certificate_no,operator_name,measurements) values(gen_random_uuid(),$1,'2026-12-08','TEST','Tester',$2::jsonb)",[id,JSON.stringify(m)]);
  await save(measurements);
  const invalid=JSON.parse(JSON.stringify(measurements));invalid[0].not_measured=true;invalid[0].rows=[[1,2,null,2,null,null,null,2]];
  await assert.rejects(save(invalid),/ไม่ได้วัด/);
  if(method!=='digital-bp'){const unconfirmed=JSON.parse(JSON.stringify(measurements));delete unconfirmed[0].not_measured;await assert.rejects(save(unconfirmed),/จุดวัด/);}
 }
 }finally{await db.close();}
});
