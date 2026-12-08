const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../equipment-search.js'), 'utf8') + '\n' +
  fs.readFileSync(require('node:path').join(__dirname, '../prepare-borrowed-search.js'), 'utf8');

function setup(fetchStatus) {
  function element() {
    return { value: '', children: [], events: {}, textContent: '',
      replaceChildren(...items) { this.children = items; },
      append(...items) { this.children.push(...items); },
      setAttribute() {}, focus() {},
      addEventListener(name, callback) { this.events[name] = callback; },
    };
  }
  const ids = ['borrowedSearch', 'borrowedSearchInput', 'borrowedSearchRefresh', 'borrowedSearchFeedback', 'borrowedSearchResults'];
  const elements = Object.fromEntries(ids.map(id => [id, element()]));
  vm.runInNewContext(source, {
    document: { getElementById: id => elements[id], createElement: element },
    fetchEquipmentStatus: fetchStatus, Intl, Date,
  });
  return elements;
}
const tick = () => new Promise(resolve => setImmediate(resolve));

test('search only shows active loans, supports combined terms and refreshes on reopen', async () => {
  let rows = [
    { equipment: 'High Flow', number: '59', ward: 'ER', isBorrowed: true, borrowStartedAt: '2026-12-02T05:00:00Z' },
    { equipment: 'High Flow', number: '12', ward: 'ICU', isBorrowed: false },
    { equipment: '<เครื่อง>', number: '5', ward: 'อายุรกรรมหญิง', isBorrowed: true },
  ];
  const el = setup(async () => rows);
  el.borrowedSearch.open = true;
  el.borrowedSearch.events.toggle();
  await tick();
  assert.equal(el.borrowedSearchResults.children.length, 2);
  el.borrowedSearchInput.value = 'high 59 er';
  el.borrowedSearchInput.events.input();
  assert.equal(el.borrowedSearchResults.children.length, 1);
  assert.match(el.borrowedSearchResults.children[0].children[1].textContent, /ER.*ยืมเมื่อ/);
  el.borrowedSearchInput.value = 'อายุรกรรมหญิง';
  el.borrowedSearchInput.events.input();
  assert.equal(el.borrowedSearchResults.children[0].children[0].textContent, '<เครื่อง> No.5');
  el.borrowedSearchInput.value = '12';
  el.borrowedSearchInput.events.input();
  assert.equal(el.borrowedSearchResults.children.length, 0);
  assert.match(el.borrowedSearchFeedback.textContent, /ไม่พบ/);
  rows = [];
  el.borrowedSearch.events.toggle();
  await tick();
  assert.match(el.borrowedSearchFeedback.textContent, /ไม่มีเครื่อง/);
});

test('failed refresh clears stale results and allows retry', async () => {
  let fail = true;
  const el = setup(async () => { if (fail) throw new Error('offline'); return []; });
  await el.borrowedSearchRefresh.events.click();
  assert.match(el.borrowedSearchFeedback.textContent, /ไม่สำเร็จ/);
  assert.equal(el.borrowedSearchRefresh.disabled, false);
  fail = false;
  await el.borrowedSearchRefresh.events.click();
  assert.match(el.borrowedSearchFeedback.textContent, /ไม่มีเครื่อง/);
});

function returnContext(overrides = {}) {
  const profile = { id: 'staff-1', display_name: 'สมชาย', username: 'somchai', active: true };
  const item = { equipment: 'High Flow', number: '59', ward: 'ER', lastUpdate: '2026-12-03T01:00:00Z' };
  const writes = [];
  const context = vm.createContext({
    document: { getElementById: () => null },
    memsLoadProfile: async () => profile,
    memsHasPermission: p => !!p?.active,
    fetchEquipmentStatusForMachine: async () => ({ ...item, isBorrowed: true }),
    saveBorrowRecord: async row => { writes.push(row); return { row: 123 }; },
    memsWithSaveFeedback: work => work(),
    detectShiftTH: () => 'เวรเช้า',
    ...overrides,
  });
  vm.runInContext(source, context);
  return { context, profile, item, writes };
}

test('returns record the selected reason with logged-in staff and original holding ward', async () => {
  const { context, profile, item, writes } = returnContext();
  await context.memsReturnBorrowedEquipment(item, 'staff', profile);
  await context.memsReturnBorrowedEquipment(item, 'unreturned', profile);
  assert.equal(writes[0].note, 'คืนโดยเจ้าหน้าที่ศูนย์ฯ สมชาย');
  assert.equal(writes[1].note, 'หน่วยงานไม่คืนเครื่อง จนท.ศูนย์ สมชาย คืนเครื่องแทน');
  for (const row of writes) {
    assert.equal(row.name, 'สมชาย');
    assert.equal(row.ward, 'ER');
    assert.equal(row.action, '🟥 คืน');
    assert.equal(row.equipmentNumber, '59');
  }
});

test('blocks stale loans, changed accounts, missing permissions and invalid reasons before writing', async () => {
  for (const overrides of [
    { fetchEquipmentStatusForMachine: async () => ({ isBorrowed: false }) },
    { fetchEquipmentStatusForMachine: async () => ({ isBorrowed: true, ward: 'ICU' }) },
    { memsLoadProfile: async () => ({ id: 'other', display_name: 'อื่น', active: true }) },
    { memsHasPermission: () => false },
  ]) {
    const { context, profile, item, writes } = returnContext(overrides);
    await assert.rejects(context.memsReturnBorrowedEquipment(item, 'unreturned', profile));
    assert.equal(writes.length, 0);
  }
  const { context, profile, item, writes } = returnContext();
  await assert.rejects(context.memsReturnBorrowedEquipment(item, '', profile), /เลือกเหตุผล/);
  assert.equal(writes.length, 0);
});

test('dialog requires a reason, cancels without saving, and prevents double submits', async () => {
  const created = [];
  const createElement = tag => {
    const node = { tag, children: [], events: {},
      append(...children) { this.children.push(...children); },
      setAttribute() {}, addEventListener(name, fn) { this.events[name] = fn; },
      showModal() {}, close() {}, remove() {}, focus() {},
      querySelector() { return this.selection || null; },
    };
    created.push(node);
    return node;
  };
  const { context, item, writes } = returnContext({ document: {
    getElementById: () => null, createElement, body: createElement('body'),
  } });
  const first = context.memsShowBorrowedReturnDialog(item);
  await tick();
  let form = created.find(node => node.tag === 'form');
  await form.onsubmit({ preventDefault() {} });
  assert.equal(writes.length, 0);
  created.find(node => node.textContent === 'ยกเลิก').onclick();
  assert.equal(await first, false);
  created.length = 0;
  const second = context.memsShowBorrowedReturnDialog(item);
  await tick();
  form = created.find(node => node.tag === 'form');
  form.selection = { value: 'unreturned' };
  await Promise.all([form.onsubmit({ preventDefault() {} }), form.onsubmit({ preventDefault() {} })]);
  assert.equal(await second, true);
  assert.equal(writes.length, 1);
});
