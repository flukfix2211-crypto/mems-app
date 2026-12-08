const test = require('node:test');
const assert = require('node:assert/strict');
const { memsCreateEquipmentSearch: compile, memsSearchEquipment: search, memsEquipmentSearchPatterns: patterns } = require('../equipment-search.js');
const items = [
  { equipment: 'High Flow', number: '15', text: ['ER'] },
  { equipment: 'High Flow', number: '115', text: ['ER', 'บันทึกวันที่ 15'] },
  { equipment: 'High Flow', number: '150', text: ['ICU 100 ปี'] },
  { equipment: 'C2', number: '15' }, { equipment: 'C2', number: '2' },
  { equipment: 'T1', number: '1' }, { equipment: 'Monnal t60', number: '60' },
  { equipment: 'Brid เขียว', number: '15' },
  { equipment: 'Infusion Pump', number: '75' },
];

test('plain numbers match only the machine No., never type digits, longer numbers, notes or wards', () => {
  assert.deepEqual(search(items, '15').map(x => x.number), ['15', '15', '15']);
  assert.deepEqual(search(items, '2').map(x => [x.equipment, x.number]), [['C2', '2']]);
  assert.equal(search(items, '100').length, 0);
  assert.equal(compile('15').matches({ equipment: 'C2', number: '115', identifiers: ['15'] }), false);
});

test('combines names and exact numbers, normalizes Thai digits and zero padding, accepts common aliases', () => {
  for (const query of ['High Flow 15', 'highflow015', 'HF 15', 'hightflow เบอร์๑๕', 'ไฮโฟลว์ No.015', '15 high flow']) {
    assert.deepEqual(search(items, query).map(x => [x.equipment, x.number]), [['High Flow', '15']], query);
  }
  for (const query of ['C2-15', 'C2 No.15', 'C2เบอร์15']) {
    assert.deepEqual(search(items, query).map(x => [x.equipment, x.number]), [['C2', '15']], query);
  }
  assert.equal(search(items, 'bird 15')[0].equipment, 'Brid เขียว');
  assert.equal(search(items, 'IP 75')[0].equipment, 'Infusion Pump');
  assert.equal(search(items, 'High Flow 999').length, 0);
  assert.equal(search(items, 'C2 115').length, 0);
});

test('model digits stay in equipment names; type-only searches do not turn into a No. filter', () => {
  for (const name of ['C2', 'T1', 'Monnal T60']) assert.equal(search(items, name).every(x => x.equipment.toLowerCase() === name.toLowerCase()), true);
  assert.equal(search(items, 'flow').length, 3);
  assert.deepEqual(search([{ equipment: 'HighFlow', number: '15' }], 'flow').map(x => x.number), ['15']);
});

test('text is combined across allowed fields, numeric IDs and serials remain available explicitly', () => {
  assert.equal(search(items, 'HF 15 ER').length, 1);
  assert.equal(search(items, 'HF 15 ICU').length, 0);
  const asset = { equipment: 'C2', number: '2', identifiers: ['316544', 'ABC-15'], text: ['ICU 100 ปี'] };
  assert.equal(compile('ID 316544').matches(asset), true);
  assert.equal(compile('ID:316544').matches(asset), true);
  assert.equal(compile('S/N ABC-15').matches(asset), true);
  assert.equal(compile('S/N:ABC-15').matches(asset), true);
  assert.equal(compile('S/N ABC-1').matches(asset), false);
  assert.equal(compile('316544').matches({ equipment: 'Flowmeter', identifiers: ['316544'] }), true);
  assert.equal(compile('15').matches({ equipment: 'Flowmeter', identifiers: ['115'] }), false);
});

test('empty and literal punctuation queries are safe, and result sorting uses numeric No. order', () => {
  assert.equal(search(items, ' ').length, items.length);
  assert.equal(search(items, '.*').length, 0);
  assert.equal(search(items, '[').length, 0);
  assert.equal(search(items, "' or true").length, 0);
  const rows = [10, 2, 1].map(number => ({ equipment: 'C2', number }));
  assert.deepEqual(search(rows, 'C2').map(x => x.number), [1, 2, 10]);
});

test('calibration PostgreSQL patterns enforce numeric boundaries and combine terms before pagination', async () => {
  const { PGlite } = require('@electric-sql/pglite');
  const db = new PGlite();
  try {
    await db.exec("create table examples(text text); insert into examples values('High Flow 15'),('High Flow 115'),('C2 15'),('SN.ABC-15'),('SN.ABC-150')");
    for (const [query, expected] of [['HF 15', ['High Flow 15']], ['15', ['C2 15', 'High Flow 15', 'SN.ABC-15']], ['S/N SN.ABC-15', ['SN.ABC-15']]]) {
      const filters = patterns(query);
      const sql = 'select text from examples where ' + filters.map((_, i) => `text ~* $${i + 1}`).join(' and ') + ' order by text';
      const result = await db.query(sql, filters);
      assert.deepEqual(result.rows.map(x => x.text), expected, query);
    }
  } finally { await db.close(); }
});
