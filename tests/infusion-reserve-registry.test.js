const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const { PGlite } = require('@electric-sql/pglite');

const migration = fs.readFileSync(path.join(__dirname, '../supabase/migrations/20261208100000_infusion_reserve_registry.sql'), 'utf8');
const range = (a, b) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
const expected = [
  18, 19, 21, ...range(24, 41), ...range(62, 71), ...range(73, 79), 171,
  186, 187, 188, 205, 211, 212, 213, ...range(254, 262), 264, 266, 276,
  283, 284, 285, ...range(287, 293), 297, 298, 299, ...range(330, 336), ...range(338, 343)
];

async function setup(t) {
  const db = await PGlite.create();
  t.after(() => db.close());
  await db.exec(`
    create table public.assets (
      id integer generated always as identity primary key, no integer, type text,
      asset_code text, status text, note text, updated_at timestamptz default now()
    );
    insert into assets (no,type,asset_code,status,note)
      select n,'Infusion Pump',n::text,case when n=19 then 'ส่งซ่อม' else 'ใช้งานได้' end,'คงไว้'
      from generate_series(1,359) n;
    insert into assets (no,type,asset_code,status,note)
      values (19,'C2','C2-19','ใช้งานได้','ไม่เปลี่ยน');
  `);
  return db;
}

test('marks exactly the 84 existing infusion numbers with no changes to original fields', async t => {
  const db = await setup(t);
  const before = (await db.query('select * from assets order by id')).rows;
  await db.exec(migration);
  const after = (await db.query('select * from assets order by id')).rows;
  assert.equal(expected.length, 84);
  assert.deepEqual(after.filter(r => r.is_center_reserve).map(r => r.no), expected);
  assert.ok(after.filter(r => r.is_center_reserve).every(r => r.type === 'Infusion Pump'));
  assert.ok(after.every(r => r.reserve_ward === null));
  assert.deepEqual(after.map(({is_center_reserve, reserve_ward, ...r}) => r), before);
  await db.exec("update assets set reserve_ward='ER' where no=20 and type='Infusion Pump'");
  assert.equal((await db.query("select reserve_ward from assets where no=20")).rows[0].reserve_ward,'ER');
  await assert.rejects(db.exec("update assets set reserve_ward='ER' where no=19 and type='Infusion Pump'"), /assets_infusion_reserve_metadata_check/);
  await assert.rejects(db.exec("update assets set is_center_reserve=true where type='C2'"), /assets_infusion_reserve_metadata_check/);
});
for (const issue of ['missing','duplicate']) {
  test('migration rolls back on a '+issue+' input number', async t => {
    const db = await setup(t);
    await db.exec(issue === 'missing'
      ? "delete from assets where no=19 and type='Infusion Pump'"
      : "insert into assets(no,type) values(19,'Infusion Pump')");
    await assert.rejects(db.exec(migration), /missing or ambiguous No.: \{19\}/);
    await db.exec('rollback');
    const cols = (await db.query("select column_name from information_schema.columns where table_name='assets'")).rows;
    assert.ok(!cols.some(x => x.column_name==='is_center_reserve'));
  });
}
