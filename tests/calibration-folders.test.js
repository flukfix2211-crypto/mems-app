const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { PGlite } = require('@electric-sql/pglite');

test('calibration folders separate identities and derive result storage with permission checks', async () => {
  const db = new PGlite();
  try {
    await db.exec(`create schema auth; create schema private;
      create role anon; create role authenticated; create role service_role;
      create function auth.uid() returns uuid language sql as $$select '10000000-0000-4000-8000-000000000001'::uuid$$;
      create function private.has_permission(text) returns boolean language sql as $$select coalesce(current_setting('test.allowed',true),'yes') <> 'no'$$;
      grant usage on schema public,auth,private to authenticated;`);
    const migration = name => db.exec(readFileSync(new URL('../supabase/migrations/' + name, 'file://' + __filename), 'utf8'));
    await migration('20261110044500_mems_calibrations.sql');
    const tool = async (folder = null, code = 'FM-01') => (await db.query(`insert into mems_calibration_tools(method,name,department,tool_code${folder ? ',folder_id' : ''})
      values('flowmeter','Flowmeter','ICU',$1${folder ? ',$2' : ''}) returning id`, folder ? [code,folder] : [code])).rows[0].id;
    const original = await tool();
    await migration('20261208090000_calibration_fiscal_folders.sql');
    assert.equal((await db.query('select folder_id from mems_calibration_tools where id=$1',[original])).rows[0].folder_id, null);
    await db.exec('set role authenticated');
    const folder = async year => (await db.query('insert into mems_calibration_folders(fiscal_year) values($1) returning id',[year])).rows[0].id;
    const a = await folder(2569), b = await folder(2570);
    await assert.rejects(folder(2570), /unique/);
    await assert.rejects(folder(2400), /check/);
    const yearly = await tool(a); await tool(b);
    await assert.rejects(tool(a), /unique/);
    await assert.rejects(tool(), /unique/);
    const measurements = JSON.stringify([{unit:'L/min',budget:[0,0,0,0],rows:[[1,1,null,1,null,1,null,1]]}]);
    const result = async id => (await db.query(`insert into mems_calibrations(id,tool_id,calibrated_on,certificate_no,operator_name,measurements)
      values(gen_random_uuid(),$1,'2026-12-08','CERT-01','Tester',$2::jsonb) returning folder_id`, [id, measurements])).rows[0].folder_id;
    assert.equal(await result(original), null);
    assert.equal(await result(yearly), a);
    assert.equal((await db.query('select count(*)::int n from mems_calibrations where folder_id=$1',[a])).rows[0].n, 1);
    await db.exec("set test.allowed='no'");
    assert.equal((await db.query('select * from mems_calibration_folders')).rows.length, 0);
    await assert.rejects(folder(2571), /row-level security/);
  } finally { await db.close(); }
});
