const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const read = file => fs.readFileSync(path.join(__dirname, '..', file), 'utf8');
const dashboard = read('dashboard.html'), client = read('supabase-client.js');
const ctx = vm.createContext({
  normalizeMachineNo: value => value == null || value === '' ? '' : String(Number(value)),
  isAssetHiddenFromDashboard: status => status === 'เครื่องยังไม่พร้อมใช้งาน',
  ASSET_STATUS_WAITING_FOR_NUMBER: 'รอเลขครุภัณฑ์',
});
vm.runInContext(client.slice(client.indexOf('function memsTypeKey'), client.indexOf('// PICU and')), ctx);
vm.runInContext(dashboard.slice(dashboard.indexOf('function classifyC2Status'), dashboard.indexOf('function computeC2Summary')), ctx);
vm.runInContext(read('equipment-status.js'), ctx);
const plain = value => JSON.parse(JSON.stringify(value));

test('tabs include every registry type, deduplicate aliases and omit types absent from the registry', () => {
  const tabs = plain(ctx.registryEquipmentTypes([
    {type:'Infusion Pump'}, {type:'High Flow'}, {type:'HighFlow'}, {type:' C2 '},
    {type:'Patient Monitor'}, {type:'NIBP'}, {type:'เครื่องมือใหม่'}, {type:''},
  ]));
  assert.deepEqual(tabs.slice(0,2).map(t => t.label), ['C2', 'High Flow']);
  assert.equal(tabs.length, 6);
  assert.ok(tabs.some(t => t.label === 'เครื่องมือใหม่'));
  assert.ok(!tabs.some(t => t.label === 'Brid เขียว'));
  assert.deepEqual(plain(ctx.registryEquipmentTypes([])), []);
});

test('all statuses and unnumbered assets are counted from the registry with type-scoped loans', () => {
  const assets = ['ใช้งานได้','ใช้งานได้','ส่งซ่อม','รอเลขครุภัณฑ์','จำหน่าย','ใช้งานได้','เครื่องยังไม่พร้อมใช้งาน']
    .map((status,index) => ({ type:'Infusion Pump', no:index+1, status }));
  assets.push({type:'Infusion Pump',no:null,status:'ใช้งานได้'});
  const records = [
    {equipment:'Infusion Pump',number:'01',isBorrowed:true,ward:'ER',lastUpdate:'2026-12-03T01:00:00Z'},
    {equipment:'Infusion Pump',number:'2',isReturnPending:true},
    {equipment:'C2',number:'6',isBorrowed:true,ward:'ICU'},
  ];
  const result = plain(ctx.registryEquipmentStatus(assets, records, 'Infusion Pump'));
  assert.deepEqual(result.counts, {avail:1,borrowed:1,repair:1,pending:2,sold:1,returnPending:1});
  assert.equal(result.items.length, 7);
  assert.equal(result.items[0].ward, 'ER');
  assert.equal(result.items[0].lastUpdate, records[0].lastUpdate);
  assert.equal(result.items.find(row => row.number === '6').status, 'avail');
  assert.equal(result.items.at(-1).number, '');
  assert.equal(result.items.at(-1).status, 'pending');
});

test('C2 uses only registered machines and retains pending receipts, without inventing fallback numbers', () => {
  assert.deepEqual(plain(ctx.registryEquipmentStatus([], [{equipment:'C2',number:'99',isBorrowed:true}], 'C2')).items, []);
  const result = plain(ctx.registryEquipmentStatus([{type:'C2',no:2,status:'ใช้งานได้'}],
    [{equipment:'C2',number:'2',isReturnPending:true}], 'C2'));
  assert.equal(result.items.length,1);
  assert.equal(result.items[0].status,'returnPending');
});

test('large registries keep all machines and use numeric ordering', () => {
  const assets = Array.from({length:1005},(_,i)=>({type:'NIBP',no:1005-i,status:'ใช้งานได้'}));
  const result = plain(ctx.registryEquipmentStatus(assets, [], 'NIBP'));
  assert.equal(result.items.length,1005);
  assert.equal(result.counts.avail,1005);
  assert.deepEqual(result.items.slice(0,3).map(row=>row.number),['1','2','3']);
});

ctx.parseThaiDT = record => record && record['Timestamp (ISO)'] ? new Date(record['Timestamp (ISO)']) : null;
const loanEvent = (action, ward, at) => ({'ชื่อเครื่อง':'High Flow','หมายเลขเครื่อง':'15','ประเภท (ยืม/คืน)':action,'ตึก/Ward':ward,'Timestamp (ISO)':at});
const original = loanEvent('🟩 ยืม','ER','2026-12-01T01:00:00Z');
const hf = {status:'borrowed',number:'15',ward:'ER',isBorrowed:true,lastUpdate:'2026-12-01T01:00:00Z'};
const sightings = {'15':{ward:'อายุรกรรมหญิง (M.ญ)',observed_at:'2026-12-02T03:00:00Z',round_date:'2026-12-02'}};

test('ER High Flow shows its original borrower and ward found in rounds before and after synchronization', () => {
  const before = plain(ctx.registryRoundBorrowingLocation(hf,'High Flow',[original],sightings));
  assert.equal(before.originWard,'ER');
  assert.equal(before.roundWard,'อายุรกรรมหญิง (M.ญ)');
  assert.equal(before.ward,'ER','round location is presentation metadata, not a client-side ledger change');
  const transferred = loanEvent('🔁 ย้ายวอร์ด','อายุรกรรมหญิง (M.ญ)','2026-12-02T03:00:00Z');
  const after = plain(ctx.registryRoundBorrowingLocation({...hf,ward:transferred['ตึก/Ward'],lastUpdate:transferred['Timestamp (ISO)']},'High Flow',[transferred,original],sightings));
  assert.equal(after.originWard,'ER');
  assert.equal(after.roundWard,'อายุรกรรมหญิง (M.ญ)');
});

test('missing or old rounds, closed/reborrowed loans, newer manual moves and non-ER loans do not receive stale location labels', () => {
  for (const [item,type,history,rounds] of [
    [hf,'High Flow',[original],{}],
    [hf,'C2',[original],sightings],
    [{...hf,status:'returnPending'},'High Flow',[original],sightings],
    [hf,'High Flow',[loanEvent('🟩 ยืม','ICU','2026-12-01T01:00:00Z')],sightings],
    [hf,'High Flow',[loanEvent('🟩 ยืม','ER','2026-12-03T01:00:00Z'),loanEvent('🟥 คืน','ER','2026-12-02T04:00:00Z'),original],sightings],
    [hf,'High Flow',[loanEvent('🟥 คืน','ER','2026-12-02T04:00:00Z'),original],sightings],
    [{...hf,ward:'PICU',lastUpdate:'2026-12-03T01:00:00Z'},'High Flow',[loanEvent('🔁 ย้ายวอร์ด','PICU','2026-12-03T01:00:00Z'),original],sightings],
  ]) assert.equal(ctx.registryRoundBorrowingLocation(item,type,history,rounds),item);
});
