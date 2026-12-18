const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.join(__dirname, '..');
const fixtures = [
  { id: 'pump-a', method: 'infusion', name: 'Test Infusion Pump', tool_code: 'TEST-A', department: 'Test' },
  { id: 'pump-b', method: 'infusion', name: 'Test Infusion Pump', tool_code: 'TEST-B', department: 'Test' },
  { id: 'thermometer', method: 'general', name: 'Test Thermometer', tool_code: 'TEST-C', department: 'Test' }
];
const fakeDb = `
  const fixtures = ${JSON.stringify(fixtures)};
  const MEMS_WARDS = [];
  const fetchPreparationWards = async () => [];
  const fetchAllPages = async make => (await make()).data;
  let writes = [], outcomeWrites = [];
  const supabase = {
    from(table) {
      let single = false, head = false, id, update;
      const chain = {
        select(_columns, options) { head = options?.head; return this; },
        order() { return this; }, in() { return this; }, is() { return this; }, eq(k, v) { if (k === "id") id = v; return this; },
        gte() { return this; }, lt() { return this; }, range() { return this; },
        maybeSingle() { single = true; return this; },
        insert(value) { writes.push({ table, value }); return this; },
        update(value) { update = value; return this; },
        then(resolve, reject) {
          if (table === "mems_calibration_tools" && update) {
            const row = fixtures.find(tool => tool.id === id);
            outcomeWrites.push({id, update});
            Object.assign(row, update, {outcome_updated_at:"2026-12-18T08:00:00Z"});
            return Promise.resolve({data:row, error:null}).then(resolve, reject);
          }
          const data = table === 'mems_calibration_tools' ? fixtures :
            table === 'mems_report_operators' ? [{ name: 'Tester', position: 'Test' }] : [];
          return Promise.resolve({ data: single || head ? null : data, count: data.length, error: null })
            .then(resolve, reject);
        }
      };
      return chain;
    },
    async rpc(name, args) {
      if (name !== 'mems_next_calibration_certificate') throw new Error('Unexpected RPC: ' + name);
      return { data: args.p_calibration_date.slice(2, 4) + 'PH0001', error: null };
    }
  };
  const memsGuard = async () => ({ id: sessionStorage.getItem('account') || 'account-a' });
  const memsIsAdmin = () => false, memsIsSuperAdmin = () => false;
  const memsStaffName = () => 'Tester';
  const memsSelectStaffName = (element, name) => { element.value = name; };
`;

(async () => {
  const browser = await chromium.launch({
    headless: true, executablePath: process.env.CHROMIUM_PATH || '/usr/bin/chromium', args: ['--no-sandbox']
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    const errors = [];
    // Models kiosk browsers that predate structuredClone.
    await page.addInitScript(() => { window.structuredClone = undefined; });
    page.on('pageerror', error => errors.push(error.message));
    page.on('dialog', dialog => dialog.dismiss());
    await page.route('**/*', async route => {
      const url = new URL(route.request().url());
      if (url.origin !== 'https://mems.test') return route.abort();
      const name = url.pathname.slice(1);
      if (name === 'supabase-client.js') {
        return route.fulfill({ contentType: 'text/javascript', body: fakeDb });
      }
      if (['vendor/supabase.js', 'auth.js', 'site-footer.js', 'mems-controls.js'].includes(name)) {
        return route.fulfill({ contentType: 'text/javascript', body: '' });
      }
      const file = path.resolve(root, name);
      if (!file.startsWith(root + path.sep) || !fs.existsSync(file)) return route.fulfill({ status: 404 });
      return route.fulfill({ path: file });
    });
    const open = async id => {
      await page.locator('#calQueueTab').click();
      await page.locator('[data-tool-id="' + id + '"]').click();
      await page.locator('#calQueuePreviewStart').click();
      await page.locator('#calForm').waitFor({ state: 'visible' });
    };
    const field = col => page.locator('#sheets [data-sheet="0"] [data-row="0"] [data-col="' + col + '"]');
    const hasWrites = () => page.evaluate(() => writes.length);
    const draft = page.locator('#calSaveDraft');
    const msg = page.locator('#calDraftStatus');

    await page.goto('https://mems.test/calibration.html');
    await open('pump-a');
    assert.match(await page.locator('#calStandardsHint').textContent(), /2 ครั้ง/);
    await page.click('#calStartEntry');
    assert.equal(await field(1).evaluate(el => el === document.activeElement), true);
    await page.selectOption('#calJump', '1');
    assert.equal(await page.evaluate(() => document.activeElement.closest('[data-sheet]').dataset.sheet), '1');
    await page.selectOption('#calJump', '0');
    await field(1).fill('10');
    await page.click('#calNextBlank');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.col), '2');
    await field(2).fill('10.5');
    await field(2).press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.dataset.col), '4');
    await field(4).fill('10.3');
    assert.equal(await page.locator('[data-sheet="0"] [data-output="mean"]').textContent(), '10.4');
    assert.equal(await page.locator('[data-sheet="0"] [data-output="error"]').textContent(), '0.4');
    for (const width of [1440,1280,910,390,320]) {
      await page.setViewportSize({width,height:900});
      await page.evaluate(() => window.scrollTo(0,0));
      if (process.env.CAL_SCREEN_DIR) await page.screenshot({fullPage:true,path:path.join(process.env.CAL_SCREEN_DIR,'entry-'+width+'.png')});
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'overflow at '+width);
      assert(await page.locator('#sheets .scroll').evaluateAll(els=>els.every(el=>el.scrollWidth<=el.clientWidth+1)), 'sheet overflow at '+width);
    }
    await page.setViewportSize({width:1280,height:900});
    await field(4).fill('');
    await field(2).fill('0');
    await page.locator('#calNotes').fill('Test note');
    await page.locator('#calSave').click();
    await page.getByText(/Standard Reading ให้ครบ 2 รอบ/).waitFor();
    assert.equal(await hasWrites(), 0);
    await page.click("#calEntryOutcome");
    await page.selectOption("#calOutcomeKind","damaged");
    await page.fill("#calOutcomeReason","fixture: flow stops");
    await page.click("#calOutcomeSave");
    await page.locator("#calOutcomeDialog").waitFor({state:"hidden"});
    assert.equal(await field(2).inputValue(), "0");
    assert.equal(await field(4).inputValue(), "");
    assert.equal(await page.locator("#calEntryOutcome").textContent(), "แก้สถานะ: ชำรุด");
    assert.deepEqual(await page.evaluate(()=>outcomeWrites), [
      {id:"pump-a",update:{outcome_status:"damaged",outcome_reason:"fixture: flow stops"}}
    ]);
    assert.equal(await hasWrites(), 0);
    await page.evaluate(() => { window.originalSetItem = Storage.prototype.setItem; Storage.prototype.setItem = () => { throw new Error('quota'); }; });
    await draft.click();
    await page.getByText('กำลังบันทึก…', { exact: true }).waitFor();
    await msg.filter({ hasText: 'บันทึกแบบร่างไม่ได้' }).waitFor();
    assert.equal(await field(2).inputValue(), '0');
    await page.evaluate(() => { Storage.prototype.setItem = window.originalSetItem; });
    await draft.click();
    await page.getByText('กำลังบันทึก…', { exact: true }).waitFor();
    assert.equal(await draft.isDisabled(), true);
    await msg.filter({ hasText: 'บันทึกแบบร่างแล้ว' }).waitFor();
    assert.equal(await field(4).inputValue(), '');
    assert.equal(await hasWrites(), 0);

    const draftCer = await page.locator('#calCertificate').inputValue();
    await page.reload();
    await page.locator('#calHistoryDrafts').waitFor();
    assert.match(await page.locator('#calHistoryDraftList').innerText(), /TEST-A.*ยังดำเนินการไม่เสร็จ/s);
    assert.match(await page.locator('.cal-draft-saved-at').innerText(), /บันทึกแบบร่าง.*\d{2}:\d{2}/);
    assert.equal(await page.locator('#calList tr').count(),0);
    await page.fill('#calHistorySearch','TEST-B');
    await page.locator('#calHistoryDrafts').waitFor({state:'hidden'});
    await page.fill('#calHistorySearch','TEST-A');
    await page.locator('#calHistoryDrafts').waitFor();
    await page.locator('#calHistoryDraftList button').click();
    await page.locator('#calForm').waitFor({state:'visible'});
    assert.equal(await field(2).inputValue(),'0');
    assert.equal(await field(4).inputValue(),'');
    await page.locator('#calQueueTab').click();
    await page.getByText('มีแบบร่าง', { exact: true }).waitFor();
    const draftCard = page.locator('.cal-discover-item').filter({has:page.locator('[data-tool-id="pump-a"]')});
    assert.equal(await draftCard.locator('.queue-certificate').innerText(), 'เลขใบ CER (แบบร่าง) ' + draftCer);
    const otherCard = page.locator('.cal-discover-item').filter({has:page.locator('[data-tool-id="pump-b"]')});
    assert.equal(await otherCard.locator('.queue-certificate').innerText(), 'เลขใบ CER ยังไม่มี');
    await open('pump-b');
    assert.equal(await field(2).inputValue(), '');
    await open('pump-a');
    assert.equal(await field(1).inputValue(), '10');
    assert.equal(await field(2).inputValue(), '0');
    assert.equal(await field(4).inputValue(), '');
    assert.equal(await page.locator('#calNotes').inputValue(), 'Test note');

    await page.evaluate(() => sessionStorage.setItem('account', 'account-b'));
    await page.reload();
    await page.locator('#calWorkspace').waitFor({state:'visible'});
    assert.equal(await page.locator('#calHistoryDrafts').isVisible(),false);
    await open('pump-a');
    assert.equal(await field(2).inputValue(), '');
    await open('thermometer');
    assert.equal(await draft.isVisible(), false);

    await page.evaluate(() => sessionStorage.setItem('account', 'account-a'));
    await page.reload();
    await open('pump-a');
    assert.equal(await field(2).inputValue(), '0');
    // An omitted parameter still follows the existing confirmation behavior.
    await field(4).fill('10.1');
    await page.locator('#calSave').click();
    assert.equal(await hasWrites(), 0);
    page.removeAllListeners('dialog');
    page.on('dialog', dialog => dialog.accept());
    await page.locator('#calSave').click();
    await page.waitForFunction(() => writes.length === 1);
    await page.locator('#calHistory').waitFor({ state: 'visible' });
    assert.equal(await page.evaluate(() => localStorage.length), 0);
    assert.deepEqual(errors, []);
    console.log('Infusion draft: mascot feedback, kiosk compatibility, valid final result only, incomplete save, quota error, reload, account/tool isolation, other method, cleanup.');
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
