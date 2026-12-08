const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const ledger = require('../equipment-ledger');
const read = name => fs.readFileSync(require.resolve('../' + name), 'utf8');
const ctx = {
  Date: class extends Date { constructor(...args) { super(...(args.length ? args : ['2027-01-08T08:00:00Z'])); } },
  fetchEquipmentStatus: async () => [{ lastAction: '🟩 ยืม' }],
  fetchAllPages: async (f) => await f(),
};
vm.createContext(ctx);
vm.runInContext(read('reports.js'), ctx);
const note = 'ยอดยืมค้างตั้งต้นเครื่องสำรองประจำวอร์ด [MEMs-20261208-INFUSION-OPENING]';
const prepName = 'ระบบ MEMs (ยอดยืมค้างตั้งต้น)';
const b = (id, no, when, extra) => ({id,equipment_name:'Infusion Pump',equipment_number:String(no),ward:'Semi ICU',recorded_at:when,action:'🟩 ยืม',...extra});
const opening = Array.from({length:244}, (_,i)=>b(2+i,i+1,'2026-12-08T07:47:00Z',{note,loan_id:2+i}));
const previous = b(1,1,'2026-12-08T02:00:00Z',{loan_id:1});
const previousReturn = b(300,1,'2026-12-08T06:00:00Z',{action:'🟥 คืน',loan_id:1});
const openingReturn = b(301,1,'2026-12-08T10:47:00Z',{action:'🟥 คืน',loan_id:2});
const ordinary = b(302,1,'2026-12-08T11:00:00Z',{loan_id:302});
const ordinaryReturn = b(303,1,'2026-12-09T11:00:00Z',{action:'🟥 คืน',loan_id:302});
const rows = [previous,previousReturn,...opening,openingReturn,ordinary,ordinaryReturn];
const preps = [{equipment_type:'Infusion Pump', prepared_by:prepName,status:'ยืมแล้ว'},
 {equipment_type:'Infusion Pump',prepared_by:'เจ้าหน้าที่',status:'ยืมแล้ว'}];
ctx.supabase = {from:table=>{
 const builder = {select:()=>builder,gte:()=>builder,lte:()=>builder,lt:()=>builder,order:()=>builder,
 then(fn){return Promise.resolve(fn(table === 'borrow_records' ? rows : preps));}};
 return builder;
}};

test('244 opening loans affect custody only; a later return closes one without inferring its duration', () => {
  const events = rows.map(r=>({id:r.id,type:r.equipment_name,no:r.equipment_number,ward:r.ward,
    ts:new Date(r.recorded_at),isBorrow:r.action.includes('ยืม'),isReturn:r.action.includes('คืน'),isOpening:ctx.rptIsOpeningBorrow(r)}));
  const {sessions,anomalies}=ledger.build(events);
  assert.equal(anomalies.length,0);
  const result=ledger.metrics(events,sessions,[],new Date('2026-12-08T00:00Z'),new Date('2026-12-10T00:00Z'),{},new Date('2026-12-10T00:00Z'));
  assert.equal(result.borrowed,2);
  assert.equal(result.returned,3);
  assert.equal(result.outstanding,243);
  assert.equal(result.completed,2);
  assert.equal(result.usageMs,28*3600000);
  assert.equal(result.averageMs,14*3600000);
});

test('monthly and executive totals exclude opening loans and their synthetic preparation', async () => {
 const report=await ctx.computeMonthlyReport(), exec=await ctx.computeExecutiveSummary();
 assert.equal(report.total,2);
 assert.equal(report.totalReturn,3);
 assert.equal(report.prep.total,1);
 assert.equal(JSON.stringify(report.avgDays),JSON.stringify([['Infusion Pump','0.6',2]]));
 assert.equal(exec.totalBorrowLastMonth,2);
 assert.equal(exec.totalReturnLastMonth,3);
});
test('daily dashboard totals count loans and returns but not opening balance', () => {
 const html=read('dashboard.html');
 const start=html.indexOf('function computeDailyTrend(');
 const stop=html.indexOf('// หัวข้อแจ้งเตือน', start);
 ctx.allRecords=rows.map(r=>({'วันที่':'08/01/2027','ชื่อเครื่อง':r.equipment_name,'หมายเหตุ':r.note,'ประเภท (ยืม/คืน)':r.action}));
 vm.runInContext(html.slice(start,stop),ctx);
 const result=ctx.computeDailyTrend(1)[0];
 assert.equal(result.borrow,2);
 assert.equal(result.return,3);
});
