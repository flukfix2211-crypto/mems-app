/* Exercise actual search pages with local fixtures; block all production network traffic. */
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const root = path.join(__dirname, '..');
const status = [['High Flow','15',true],['High Flow','115',true],['High Flow','150',false],['C2','15',true],['C2','2',false]]
  .map(([equipment_name,equipment_number,is_borrowed],i) => ({ id:i+1,equipment_name,equipment_number,is_borrowed,ward:'ER',staff_name:'เจ้าหน้าที่',action:is_borrowed?'🟩 ยืม':'🟥 คืน',recorded_at:'2026-12-15T01:15:00Z',record_date:'2026-12-15',record_time:'08:15',note:'บันทึกวันที่ 15' }));
const assets = status.map((r,i) => ({id:i+1,type:r.equipment_name,no:Number(r.equipment_number),status:'ใช้งานได้',asset_code:i===1?'316544':'code-'+i,serial_number:'ABC-'+r.equipment_number}));
const tools = ['15','115','150'].map((tool_code,i)=>({id:'tool-'+i,tool_code,inventory_no:'INV-'+tool_code,name:'Flowmeter',method:'flowmeter',department:'ER',manufacturer:'Brand',model:'Model'}));
const fake = `window.supabase={createClient(){return {channel(){return {on(){return this},subscribe(){return this}}},rpc(){return Promise.resolve({data:[],error:null})},from(table){let one=false;const q={select(){return q},eq(){return q},in(){return q},is(){return q},not(){return q},order(){return q},range(){return q},limit(){return q},gte(){return q},lt(){return q},filter(){return q},like(){return q},single(){one=true;return q},maybeSingle(){one=true;return q},then(resolve,reject){return Promise.resolve({data:one?null:table==='assets'?${JSON.stringify(assets)}:table==='equipment_status'||table==='borrow_records'?${JSON.stringify(status)}:table==='mems_calibration_tools'?${JSON.stringify(tools)}:[],error:null,count:0}).then(resolve,reject)}};return q}}}};`;
const auth = `const MEMS_USER={id:'test',role:'admin',active:true,display_name:'เจ้าหน้าที่'};function memsGuard(){return Promise.resolve(MEMS_USER)}function memsHasPermission(){return true}function memsIsSuperAdmin(){return true}function memsIsAdmin(){return true}function memsCanTransferWard(){return false}function memsStaffName(){return 'เจ้าหน้าที่'}function memsSelectStaffName(){}function memsLoadProfile(){return Promise.resolve(MEMS_USER)}`;
(async()=>{
  const server=http.createServer((req,res)=>{
    const file=path.resolve(root,'.'+new URL(req.url,'http://localhost').pathname);
    if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
    res.setHeader('Content-Type',file.endsWith('.js')?'text/javascript':file.endsWith('.css')?'text/css':file.endsWith('.html')?'text/html':'application/octet-stream');res.end(fs.readFileSync(file));
  });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||'/usr/bin/chromium',headless:true,args:['--no-sandbox']});
    const page=await browser.newPage({viewport:{width:1440,height:900}});
    const base=`http://127.0.0.1:${server.address().port}`,errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/vendor/supabase.js')return route.fulfill({contentType:'text/javascript',body:fake});
      if(url.pathname==='/auth.js')return route.fulfill({contentType:'text/javascript',body:auth});
      return route.continue();
    });
    await page.goto(base+'/dashboard.html');
    await page.waitForFunction(()=>equipStatus.length===5);
    await page.evaluate(()=>showView('search'));
    for(const [query,expected] of [['15',2],['HF 15',1],['C2 No.015',1],['High Flow 999',0],['2',1]]) {
      await page.locator('#searchToolInput').fill(query);
      assert.equal(await page.locator('#searchToolBody .equip-card').count(),expected,query);
    }
    await page.evaluate(()=>showView('records'));
    await page.locator('#searchInput').fill('15');
    assert.equal(await page.locator('#tableWrap tbody tr').count(),2,'dates/notes/IDs do not match No.15');
    await page.evaluate(async()=>{
      showView('prepare');
      await renderPrepareHistory();
      prepareHistoryItems=[{equipment:'High Flow',number:'15',status:'เตรียม'},{equipment:'High Flow',number:'115',status:'เตรียม'}];
      document.getElementById('prepHistSearch').value='HF 15';renderPrepareHistoryTable();
    });
    assert.match(await page.locator('#prepHistCount').textContent(),/พบ 1 จากทั้งหมด 2/);

    await page.goto(base+'/assets.html');
    await page.waitForFunction(()=>allAssets.length===5);
    for(const [query,expected] of [['15',2],['HighFlow 15',1],['S/N ABC-15',2],['ID 316544',1],['No.999',0]]) {
      await page.locator('#searchInput').fill(query);
      assert.equal(await page.locator('#assetBody tr[id^="asset-row-"]').count(),expected,'assets '+query);
    }

    await page.goto(base+'/prepare.html');
    await page.locator('#borrowedSearch summary').click();
    await page.waitForFunction(()=>document.querySelectorAll('#borrowedSearchResults li').length===3);
    await page.locator('#borrowedSearchInput').fill('HF 15');
    assert.equal(await page.locator('#borrowedSearchResults li').count(),1);
    assert.equal(await page.locator('#borrowedSearchResults strong').textContent(),'High Flow No.15');
    assert.equal(await page.locator('#borrowedSearchResults button').getAttribute('aria-label'),'คืน High Flow No.15');
    await page.locator('#borrowedSearchInput').fill('๑๕');
    assert.equal(await page.locator('#borrowedSearchResults li').count(),2);

    await page.goto(base+'/calibration.html');
    await page.locator('#calQueueTab').click();
    await page.waitForFunction(()=>document.querySelectorAll('#calQueueList .cal-discover-item').length===3);
    await page.locator('#calQueueSearch').fill('Flowmeter 15');
    assert.equal(await page.locator('#calQueueList .cal-discover-item').count(),1);
    assert.match(await page.locator('#calQueueList .cal-discover-item').textContent(),/ID 15/);
    assert.deepEqual(errors,[]);
    console.log('PASS: real dashboard search, records, preparation history, assets, borrowed search and calibration queue use exact numbers and combined queries.');
  } finally {
    await browser?.close();await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error);process.exitCode=1});
