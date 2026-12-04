const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { PGlite } = require('@electric-sql/pglite');
const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const actor = '10000000-0000-4000-8000-000000000001';
const migration = read('supabase/migrations/20261203035807_er_high_flow_round_transfer.sql');
async function setup() {
  const db = new PGlite();
  await db.exec(read('tests/fixtures/lifecycle-baseline.sql'));
  const fixture = require('./fixtures/production-triggers.json');
  for (const sql of [...fixture.functions, ...fixture.triggers]) await db.exec(sql);
  await db.exec(`create role service_role; create schema extensions;
    create function extensions.digest(text,text) returns bytea language sql immutable as $$select decode(md5($1),'hex')$$;
    alter table user_profiles add column is_super_admin boolean default false;
    insert into auth.users values('${actor}');
    insert into user_profiles(id,active,role) values('${actor}',true,'admin');
    grant select on public.user_profiles to authenticated;
    set request.jwt.claim.sub='${actor}';`);
  await db.exec(read('supabase/migrations/20261022031655_registry_equipment_lifecycle.sql'));
  await db.exec(read('supabase/migrations/20261022090948_ward_transfer_permission.sql'));
  await db.exec(read('supabase/migrations/20261104033354_picu_lower_pediatrics_cross_ward_return.sql'));
  // pg_cron / Vault run only on hosted Supabase; test the complete transactional transfer logic locally.
  await db.exec(migration.split('-- Production scheduler.')[0] + '\ncommit;');
  return db;
}
let request = 0;
async function loan(db, type, number, ward = 'ER') {
  await db.query('insert into assets(type,no) values($1,$2)', [type, number]);
  for (const mode of ['prepare', 'borrow']) {
    const payload = { mode, items: [{ equipment: type, number: String(number) }], ward, name: 'เจ้าหน้าที่',
      timestamp: new Date(Date.now() - 3600000).toISOString() };
    await db.query('select mems_equipment_batch($1,$2::jsonb)',
      [`20000000-0000-4000-8000-${String(++request).padStart(12, '0')}`, JSON.stringify(payload)]);
  }
}
const observation = (number, ward = 'ICU 100 ปี', values = {}) => ({ source_id: 'round-' + number, number: String(number), ward,
  round_date: new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date()),
  observed_at: new Date(Date.now() - 60000).toISOString(), ...values });
async function sync(db, rows) {
  const { rows: [{ count }] } = await db.query('select mems_apply_er_high_flow_rounds($1::jsonb) count', [JSON.stringify(rows)]);
  return count;
}

test('ER High Flow moves once with the original loan and audit evidence; other loans and missing machines stay unchanged', async () => {
  const db = await setup();
  try {
    await loan(db, 'High Flow', 59);
    await loan(db, 'High Flow', 60);
    await loan(db, 'High Flow', 61, 'PICU');
    await loan(db, 'C2', 59);
    const origin = (await db.query("select id from borrow_records where equipment_name='High Flow' and equipment_number='59' and action ~ 'ยืม'")).rows[0].id;
    await db.exec("set request.jwt.claim.sub=''; set role service_role");
    const rows = [observation(59), observation(61)];
    assert.equal(await sync(db, rows), 1);
    assert.equal(await sync(db, rows), 0);
    await db.exec('reset role');
    const moved = (await db.query("select * from borrow_records where action ~ 'ย้าย'")).rows;
    assert.equal(moved.length, 1);
    assert.equal(moved[0].ward, 'ICU 100 ปี');
    assert.equal(moved[0].loan_id, origin);
    assert.equal(moved[0].note, 'ย้ายจาก ER');
    assert.equal((await db.query('select count(*)::int n from private.high_flow_round_transfers')).rows[0].n, 1);
    const status = (await db.query("select * from equipment_status where equipment_name='High Flow' order by equipment_number")).rows;
    assert.deepEqual(status.map(r => [r.equipment_number, r.ward, r.is_borrowed]), [['59', 'ICU 100 ปี', true], ['60', 'ER', true], ['61', 'PICU', true]]);
    // Unseen ER loans retain the existing cross-ward return exception. Transferred loans obey the normal holder rule.
    await db.exec(`set request.jwt.claim.sub='${actor}'`);
    const returnSql = "insert into borrow_records(record_date,record_time,action,equipment_name,equipment_number,ward,staff_name) values(current_date,current_time,'🟥 คืน','High Flow',$1,$2,'ผู้คืน')";
    await assert.rejects(db.query(returnSql, ['59', 'PICU']), /ตึกอื่น/);
    await db.query(returnSql, ['60', 'PICU']);
    await db.query(returnSql, ['59', 'ICU 100 ปี']);
  } finally { await db.close(); }
});

test('old sightings never affect new loans, returned machines, unknown wards or ambiguous registry entries', async () => {
  const db = await setup();
  try {
    for (const no of [1, 2, 3, 4, 5]) await loan(db, 'High Flow', no);
    await db.exec("drop index mems_assets_identity; insert into assets(type,no) values('High Flow',5)");
    await db.query("insert into borrow_records(record_date,record_time,action,equipment_name,equipment_number,ward,staff_name) values(current_date,current_time,'🟥 คืน','High Flow','4','ER','ผู้คืน')");
    const rows = [observation(1, 'PICU', { observed_at: new Date(Date.now() - 7200000).toISOString() }),
      observation(2, 'unknown'), observation(3, 'PICU', { round_date: '2020-01-01' }), observation(4), observation(5)];
    assert.equal(await sync(db, rows), 0);
    assert.equal((await db.query('select count(*)::int n from private.high_flow_round_transfers')).rows[0].n, 0);
  } finally { await db.close(); }
});

test('ordinary callers cannot invoke the worker, forge automatic transfers or read its credentials', async () => {
  const db = await setup();
  try {
    await loan(db, 'High Flow', 1);
    await db.exec('set role authenticated');
    await assert.rejects(sync(db, [observation(1)]), /permission denied/);
    await assert.rejects(db.query('select mems_authorize_round_sync($1)', ['fake']), /permission denied/);
    await assert.rejects(db.exec('select * from private.round_sync_credentials'), /permission denied/);
    await assert.rejects(db.exec("insert into borrow_records(record_date,record_time,action,equipment_name,equipment_number,ward,staff_name,note) values(current_date,current_time,'🔁 ย้ายวอร์ด','High Flow','1','PICU','ระบบอัตโนมัติจาก Round Ventilator','ย้ายจาก ER')"), /ไม่มีสิทธิ์/);
  } finally { await db.close(); }
});
