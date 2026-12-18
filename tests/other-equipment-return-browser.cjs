/* Live page flow with an isolated, migrated PostgreSQL WASM database. */
const { chromium } = require('playwright');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const assert = require('node:assert/strict');
const root = path.join(__dirname, '..');
const user = '10000000-0000-4000-8000-000000000001';
const otherUser = '10000000-0000-4000-8000-000000000002';
const icu = 'ICU 100 ปี';
const male = 'อายุรกรรมชาย (M.ช)';
const fake = `window.supabase={createClient(){return {
  auth:{getSession:async()=>({data:{session:{user:{id:'${user}'}}}})},
  channel(){return {on(){return this},subscribe(){return this}}},
  from(table){const q={table,filters:[]};const b={select(){return this},eq(k,v){q.filters.push([k,v]);return this},is(k,v){q.filters.push([k,v]);return this},in(){return this},order(){return this},range(){return this},limit(){return this},maybeSingle(){return this},then(a,b){return request(q).then(a,b)}};return b},
  rpc(name,args){return request({rpc:name,args})}
}}};function request(q){return fetch('/test-api',{method:'POST',body:JSON.stringify(q)}).then(r=>r.json())}`;

(async () => {
  const db = new PGlite();
  let browser, server;
  const query = async (sql, params) => (await db.query(sql, params)).rows;
  const lookup = (type, no) => query('select * from mems_lookup_other_return($1,$2)', [type, no]);
  const batch = async (mode, items, ward, id = crypto.randomUUID()) =>
    (await query('select mems_equipment_batch($1,$2::jsonb) as result',
      [id, JSON.stringify({ mode, items, ward, name: 'เจ้าหน้าที่ทดสอบ' })]))[0].result;
  try {
    await db.exec(fs.readFileSync(path.join(__dirname, 'fixtures/lifecycle-baseline.sql'), 'utf8'));
    const catalog = require('./fixtures/production-triggers.json');
    for (const sql of [...catalog.functions, ...catalog.triggers]) await db.exec(sql);
    await db.exec(`insert into auth.users values('${user}'),('${otherUser}');
      insert into user_profiles(id,active,role,permissions) values
        ('${user}',true,'ward',array['borrow','prepare']),('${otherUser}',true,'ward',array['dashboard']);
      create table app_settings(id text primary key,bool_value boolean not null);
      grant select on app_settings to authenticated;
      alter table assets add column is_center_reserve boolean not null default false;
      insert into assets(type,no,is_center_reserve) values
        ('Infusion Pump',23,true),('Infusion Pump',189,false),('Infusion Pump',24,true),
        ('Syringe Pump',189,false),('Syringe Pump',2,false),('NIBP',10,false);`);
    for (const migration of ['20261022031655_registry_equipment_lifecycle.sql',
      '20261022042356_registry_lock_rls.sql','20261104033354_picu_lower_pediatrics_cross_ward_return.sql',
      '20261117140000_return_receipt_confirmation.sql','20261117150000_return_receipt_setting.sql',
      '20261117160000_return_receipt_disabled_preparation.sql','20261218085504_return_other_equipment_number.sql']) {
      await db.exec(fs.readFileSync(path.join(root, 'supabase/migrations', migration), 'utf8'));
    }
    await db.exec(`set role anon;`);
    await assert.rejects(lookup('Infusion Pump', '23'), /permission denied/);
    await db.exec(`set role authenticated;select set_config('request.jwt.claim.sub','${otherUser}',false);`);
    await assert.rejects(lookup('Infusion Pump', '23'), /ไม่มีสิทธิ์/);
    await db.exec(`select set_config('request.jwt.claim.sub','${user}',false);`);
    const make = (equipment, number) => ({ equipment, number });
    const pump = make('Infusion Pump', '189'), syringe = make('Syringe Pump', '189');
    const [origin] = await batch('deliver', [pump], icu);
    await batch('deliver', [make('Infusion Pump','23'), make('Syringe Pump','2')], male);
    await batch('deliver', [syringe], icu);
    assert.equal((await lookup('Infusion Pump',' 0189 '))[0].borrowing_ward, icu);
    assert.deepEqual(await lookup('NIBP','10'), []);
    await assert.rejects(batch('return', [pump], male), /เครื่องอยู่ตึกอื่น/);
    await assert.rejects(batch('return', [{...pump, returnFromRecordId: '99999'}], male), /สถานะเครื่องเปลี่ยน/);
    await assert.rejects(batch('return', [
      { ...pump, returnFromRecordId: String(origin.id) }, { ...syringe, returnFromRecordId: '99999' }
    ], male), /สถานะเครื่องเปลี่ยน/);
    assert.equal((await query("select count(*)::int as n from borrow_records where action like '%คืน%'"))[0].n, 0);
    server = http.createServer(async (req, res) => {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (pathname === '/test-api') {
        let body = ''; for await (const chunk of req) body += chunk;
        const q = JSON.parse(body); res.setHeader('Content-Type','application/json');
        try {
          let data = [];
          if (q.rpc === 'mems_lookup_other_return') data = await lookup(q.args.p_type, q.args.p_number);
          else if (q.rpc === 'mems_equipment_batch') data = await query('select mems_equipment_batch($1,$2::jsonb) as result',
            [q.args.request_id, JSON.stringify(q.args.payload)]).then(rows => rows[0].result);
          else if (['assets','equipment_status','prepare_records','borrow_records','app_settings'].includes(q.table)) {
            data = await query('select * from ' + q.table);
          }
          res.end(JSON.stringify({data,error:null}));
        } catch (e) { res.end(JSON.stringify({data:null,error:{message:e.message}})); }
        return;
      }
      const file = path.join(root, pathname);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) { res.writeHead(404).end(); return; }
      res.setHeader('Content-Type', file.endsWith('.js') ? 'application/javascript' :
        file.endsWith('.css') ? 'text/css' : file.endsWith('.html') ? 'text/html' : 'application/octet-stream');
      res.end(fs.readFileSync(file));
    });
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
    const base = 'http://127.0.0.1:' + server.address().port;
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox'] });
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', async d => { errors.push(d.message()); await d.dismiss(); });
    await page.route('**/*', route => {
      const url = route.request().url();
      if (url.startsWith(base + '/vendor/supabase.js')) return route.fulfill({ contentType:'application/javascript', body:fake });
      if (url.startsWith(base + '/auth.js')) return route.fulfill({ contentType:'application/javascript',
        body:'async function memsGuard(){return {role:"ward"}};function memsIsSuperAdmin(){return false};function memsIsAdmin(){return false};' });
      if (!url.startsWith(base)) return route.abort();
      return route.continue();
    });
    await page.goto(base + '/borrow.html?mode=return');
    await page.waitForSelector('body.mode-return');
    const ward = page.locator('#wardSel');
    await ward.selectOption(icu);
    await page.getByText('คืนหมายเลขอื่น', { exact: true }).waitFor();
    assert.equal(await page.getByRole('button', {name:'เลือกประเภทคืน Infusion Pump'}).count(), 0);
    await ward.selectOption(male);
    await page.getByRole('button', {name:'เลือกประเภทคืน Infusion Pump'}).click();
    await page.getByRole('button', {name:'Infusion Pump No. 23',exact:true}).waitFor();
    assert.equal(await page.getByRole('button', {name:'Infusion Pump No. 189',exact:true}).count(), 0);
    await page.getByText('คืนหมายเลขอื่น', {exact:true}).click();
    for (const width of [320,390,1440]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'page overflow at '+width);
    }
    const equipment = page.getByLabel('ประเภทเครื่อง', {exact:true});
    const number = page.getByLabel('หมายเลขเครื่อง (No.)', {exact:true});
    const find = page.getByRole('button', {name:'ค้นหาเครื่อง',exact:true});
    const pick = page.getByRole('button', {name:'เลือกคืนเครื่องนี้',exact:true});
    await number.fill('24'); await find.click();
    await page.getByText('ไม่พบเครื่องหมายเลขนี้ที่ยังยืมอยู่', {exact:false}).waitFor();
    await number.fill('189'); await find.click();
    await page.getByText('Infusion Pump No. 189 · ยืมโดย ' + icu + ' · คืนโดย ' + male, {exact:true}).waitFor();
    await pick.click();
    await page.locator('#otherReturnSelected').getByText('Infusion Pump No. 189', {exact:false}).waitFor();
    await equipment.selectOption('Syringe Pump');
    await number.fill('189'); await find.click(); await pick.click();
    await page.locator('#otherReturnSelected li').nth(1).waitFor();
    await page.locator('#staffName').fill('เจ้าหน้าที่ทดสอบ');
    await page.locator('#submitBtn').click();
    await page.locator('#successScreen.show').waitFor();
    const rows = await query("select equipment_name,ward,loan_id,return_from_record_id,note from borrow_records where action like '%คืน%' order by id");
    assert.equal(rows.length, 2);
    assert.equal(rows[0].ward, male);
    assert.equal(Number(rows[0].loan_id), origin.id);
    assert.equal(Number(rows[0].return_from_record_id), origin.id);
    assert.ok(rows[0].note.includes(icu));
    assert.equal(rows[1].equipment_name, 'Syringe Pump');
    assert.equal((await query('select count(*)::int n from equipment_return_checks where confirmed_at is null'))[0].n, 2);
    await assert.rejects(lookup('Infusion Pump','189'), /รอตรวจรับ/);
    assert.deepEqual(errors, []);
    console.log('PASS: ward-scoped listing, center-reserve filter, cross-ward return for two types sharing a number, original loan, pending receipt, authorization, stale selection and rollback, 320/390/1440px');
  } finally {
    if (browser) await browser.close();
    if (server) await new Promise(resolve => server.close(resolve));
    await db.close();
  }
})().catch(e => { console.error(e); process.exitCode=1; });
