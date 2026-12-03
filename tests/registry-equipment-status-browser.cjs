/* Actual dashboard with registry fixtures; no production reads or writes. */
const { chromium } = require('playwright');
const fs = require('node:fs'), path = require('node:path'), http = require('node:http');
const assert = require('node:assert/strict');
const root = path.join(__dirname,'..');
const assets = ['ใช้งานได้','ใช้งานได้','ส่งซ่อม','รอเลขครุภัณฑ์','จำหน่าย','ใช้งานได้','เครื่องยังไม่พร้อมใช้งาน']
  .map((status,i)=>({id:i+1,type:'Infusion Pump',no:i+1,status}));
assets.push({id:8,type:'Infusion Pump',no:null,status:'ใช้งานได้'},
  {id:9,type:'C2',no:3,status:'ใช้งานได้'}, {id:10,type:'NIBP',no:1,status:'ใช้งานได้'},
  {id:11,type:'Patient Monitor',no:1,status:'ใช้งานได้'},
  {id:12,type:'เครื่อง "พิเศษ" <ทดสอบ>',no:1,status:'ใช้งานได้'});
const records = [
  {equipment_name:'Infusion Pump',equipment_number:'1',is_borrowed:true,ward:'ER'},
  {equipment_name:'Infusion Pump',equipment_number:'2',is_borrowed:false,is_return_pending:true,ward:'ICU'},
  {equipment_name:'C2',equipment_number:'3',is_borrowed:true,ward:'ICU'},
].map((row,i)=>({...row,id:i+1,action:row.is_borrowed?'🟩 ยืม':'🟥 คืน',recorded_at:'2026-12-01T01:00:00Z'}));
const fake = `window.supabase={createClient(){return {channel(){return {on(){return this},subscribe(){return this}}},from(table){const q={select(){return q},eq(){return q},order(){return q},range(){return q},then(resolve,reject){return Promise.resolve({data:table==='assets'?${JSON.stringify(assets)}:table==='equipment_status'||table==='borrow_records'?${JSON.stringify(records)}:[],error:null}).then(resolve,reject)}};return q}}}};`;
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
    const page=await browser.newPage({viewport:{width:1440,height:900}}), errors=[];
    const base=`http://127.0.0.1:${server.address().port}`;
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      if(url.pathname==='/vendor/supabase.js')return route.fulfill({contentType:'text/javascript',body:fake});
      if(url.pathname==='/auth.js')return route.fulfill({contentType:'text/javascript',body:`const MEMS_USER={id:'test',role:'admin',active:true};function memsGuard(){return Promise.resolve(MEMS_USER)}function memsCanTransferWard(){return false}`});
      return route.continue();
    });
    await page.goto(base+'/dashboard.html');
    await page.waitForFunction(()=>assetRows.length===12);
    await page.evaluate(()=>showView('equipStatus'));
    const tabs=page.locator('#eqStatusTabs button');
    assert.equal(await tabs.count(),5);
    assert.deepEqual(await page.locator('#c2DashGrid .eq-machine-heading strong').allTextContents(),['No.3']);
    assert.equal(await page.locator('#c2DashGrid .eq-circuit-open').count(),1,'C2 keeps the Circuit action');
    await tabs.getByText('Infusion Pump',{exact:true}).click();
    assert.equal(await page.locator('#equip2Grid .eq-machine').count(),7);
    for(const [status,count] of Object.entries({avail:1,borrowed:1,repair:1,pending:2,sold:1,returnPending:1})) {
      assert.equal(await page.locator(`#equip2Summary .eq-${status} strong`).textContent(),String(count),status);
    }
    assert.equal(await page.locator('#equip2Grid .eq-history-open:disabled').count(),1);
    assert.equal(await page.locator('#equip2Grid .eq-image img').count(),0,'new types do not use another device photo');
    await page.locator('#equip2Grid .eq-history-open').first().click();
    assert.match(await page.locator('#equipmentHistoryTitle').textContent(),/Infusion Pump No.1/);
    await page.locator('#equipmentHistoryDialog button').click();
    await tabs.getByText('เครื่อง "พิเศษ" <ทดสอบ>',{exact:true}).click();
    assert.equal(await page.locator('#equip2Grid .eq-machine').count(),1,'custom names are rendered safely');
    await page.evaluate(()=>{assetRows.push({type:'T1',no:22,status:'ใช้งานได้'});initEqStatusView()});
    assert.equal(await page.locator('#eqStatusTabs button[aria-pressed="true"]').textContent(),'เครื่อง "พิเศษ" <ทดสอบ>');
    await tabs.getByText('T1',{exact:true}).click();
    assert.equal(await page.locator('#equip2Grid .eq-machine-heading strong').textContent(),'No.22');
    for(const width of [390,768,1440]) {
      await page.setViewportSize({width,height:900});
      assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),`overflow at ${width}`);
    }
    await page.evaluate(()=>{assetRows=assetRows.filter(row=>row.type!=='T1');initEqStatusView()});
    assert.equal(await page.locator('#eqStatusTabs button[aria-pressed="true"]').textContent(),'C2');
    await page.evaluate(()=>{assetRows=[];initEqStatusView()});
    assert.equal(await tabs.count(),0);
    assert.equal(await page.locator('#eqStatusC2').isVisible(),false);
    assert.equal(await page.locator('#eqStatusEquip2').isVisible(),false);
    assert.deepEqual(errors,[]);
    console.log('PASS: registry types, all status totals, C2 Circuit, history identity, safe custom names, dynamic add/remove, empty registry and responsive layout.');
  } finally {await browser?.close();await new Promise(resolve=>server.close(resolve));}
})().catch(error=>{console.error(error);process.exitCode=1});
