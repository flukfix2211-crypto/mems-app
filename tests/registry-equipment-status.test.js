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
