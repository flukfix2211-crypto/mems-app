// Exercise the real PostgREST client, intercepting every request before it leaves Chrome.
const { chromium } = require("playwright");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
const rows = ["Infusion Pump", "Defibrillator", "Digital Blood Pressure", "Syringe Pump"].map((equipment_type, i) => ({
  id: String(i), tool_id:String(i), calibrated_on: "2026-12-1" + (7-i), folder_id: [null, "a", null, "b"][i],
  created_at: "2026-12-17T07:30:00Z",
  certificate_no: ["26PH0003","CAL26-PH0001","26PH0002","CAL26-PH0002"][i],
  department: ["ศูนย์เครื่องมือแพทย์","ICU","ER","OR"][i], equipment_type,
  method:["infusion","defibrillator","digital-bp","syringe"][i],
  measurements:i===0 ? [{rows:[[1,10,10.1,null,10.2,null,null,null],[2,100,99,null,101,null,null,null],[3,200,200,null,201,null,null,null]]}] :
    [{rows:[[1,10,null,10,null,null,null,10]]}],
  asset_snapshot: {name:equipment_type, tool_code:"12345" + i, inventory_no:"6515-025-1123/65", manufacturer:"Test", model:"Model 1", serial_number:"A123"}
}));
(async () => {
  const browser = await chromium.launch({headless:true, executablePath:process.env.CHROMIUM_PATH || "/usr/bin/chromium"});
  try {
    const page = await browser.newPage({viewport:{width:1440,height:900}});
    page.setDefaultTimeout(4500);
    const errors = [], queries = [], registrations = [], trashCalls = [], outcomeWrites = [];
    let rejectOutcome = false;
    const trashed = new Set();
    const tools = rows.map((r,i) => ({...r.asset_snapshot,id:r.id,folder_id:"a",department:i===3?"ER":"ICU",
      method:["infusion","defibrillator","digital-bp","syringe"][i],serial_number:"SN-00"+i,
      inventory_no:"INV-"+i,created_at:"2026-12-17T03:30:00Z"}));
    async function checkLayout(view) {
      for (const width of [1440,1100,910,390,320]) {
        await page.setViewportSize({width,height:900});
        await page.evaluate(()=>window.scrollTo(0,0));
        if (process.env.CAL_SCREEN_DIR && [1440,390].includes(width)) {
          await page.screenshot({path:path.join(process.env.CAL_SCREEN_DIR,view+"-"+width+".png")});
        }
        assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), view+" overflow at "+width);
      }
      await page.setViewportSize({width:390,height:900});
    }
    page.on("pageerror", e => errors.push(e.message));
    await page.route("**/*", async route => {
      const req = route.request(), url = new URL(req.url()), q = url.searchParams;
      if (url.pathname.startsWith("/rest/v1/")) {
        const table = url.pathname.split("/").pop();
        let data = [];
        if (table === "mems_calibration_filter_options") data = {departments:["ICU","ER"],equipment_types:["Infusion Pump","Defibrillator"]};
        if (table === "mems_calibration_folders") data = [{id:"a",fiscal_year:2570},{id:"b",fiscal_year:2569}];
        if (table === "mems_change_calibration_trash") {
          const action = req.postDataJSON();
          trashCalls.push(action);
          if (action.p_restore) trashed.delete(action.p_id);
          else trashed.add(action.p_id);
          data = null;
        }
        if (table === "mems_list_calibration_trash") {
          data = tools.filter(t=>trashed.has(t.id)).map(t=>({id:t.id,kind:"tool",label:t.name,can_restore:true,expires_at:null}));
        }
        if (table === "mems_calibration_tools") {
          if (req.method()==="POST") registrations.push(req.postDataJSON());
          else if (req.method()==="PATCH") {
            const tool = tools.find(t=>q.get("id")==="eq."+t.id && !trashed.has(t.id));
            if (rejectOutcome) {
              rejectOutcome = false;
              return route.fulfill({status:403,json:{message:"fixture rejected"},headers:{"access-control-allow-origin":"*"}});
            }
            const update = req.postDataJSON();
            outcomeWrites.push({id:tool.id, update, version:q.get("outcome_updated_at")});
            Object.assign(tool, update, {outcome_updated_at:"2026-12-18T08:00:00Z"});
            data = [tool];
          } else data = tools.filter(t=>q.get("folder_id")==="eq."+t.folder_id && !trashed.has(t.id));
        }
        if (table === "mems_calibrations") {
          queries.push(q);
          const scope = q.get("folder_id");
          data = rows.filter(r => !trashed.has(r.tool_id) && (!scope || (scope==="is.null" ? !r.folder_id : scope==="not.is.null" ? r.folder_id : scope==="eq."+r.folder_id)));
          if (q.has("tool_id") && q.get("select")==="tool_id,certificate_no") {
            data = data.filter(r=>q.get("tool_id").slice(4,-1).split(",").includes(r.tool_id));
            if (data.some(r=>r.tool_id==="1")) data.push({...data.find(r=>r.tool_id==="1"),certificate_no:"CAL25-PH0999",calibrated_on:"2025-12-01"});
          }
        }
        return route.fulfill({json:data,headers:{"access-control-allow-origin":"*","access-control-expose-headers":"Content-Range","content-range":"*/"+(data?.length??0)}});
      }
      if (url.origin!=="https://mems.test") return route.abort();
      const name = url.pathname.slice(1);
      if (name==="auth.js") return route.fulfill({contentType:"text/javascript",body:
        'const memsGuard=async()=>({id:"test"}),memsIsAdmin=()=>false,memsIsSuperAdmin=()=>false,memsStaffName=()=>"Test";'});
      const file = path.resolve(root,name);
      if (!file.startsWith(root+path.sep)||!fs.existsSync(file)) return route.abort();
      return route.fulfill({path:file});
    });
    await page.goto("https://mems.test/calibration.html");
    await page.locator("#calList tr").nth(3).waitFor();
    const progressFor = cer => page.locator("#calList tr").filter({hasText:cer}).locator(".studio-progress");
    assert.equal(await progressFor("26PH0003").innerText(),"สำเร็จ");
    assert.match(await page.locator("#calList tr").filter({hasText:"26PH0003"}).innerText(),/บันทึกครั้งแรก.*14:30/);
    assert.equal(await page.locator(".studio-head").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(20, 43, 64)");
    assert.equal(await page.locator("#calNav .brand img").getAttribute("src"),"logo.png");
    assert.equal(await progressFor("CAL26-PH0001").innerText(),"ยังดำเนินการไม่เสร็จ");
    await page.locator("#calSummary strong").filter({hasText:"4"}).waitFor();
    for (const width of [1440,1100,910,390]) {
      await page.setViewportSize({width,height:900});
      if (process.env.CAL_SCREEN_DIR) await page.screenshot({path:path.join(process.env.CAL_SCREEN_DIR,"cal-"+width+".png")});
      assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth), "page overflow at "+width);
      assert(await page.locator("#calHistoryScroll").evaluate(el=>el.scrollWidth<=el.clientWidth+1),"history overflow at "+width);
    }
    const sorted = async action => {
      const request = page.waitForRequest(req=>/mems_calibrations\?.*limit=30/.test(req.url()));
      await action();
      return new URL((await request).url()).searchParams.get("order");
    };
    await page.setViewportSize({width:1440,height:900});
    const dateDesc = "calibrated_on.desc,id.desc", item = name => page.getByRole("menuitemradio",{name});
    const shot = name => process.env.CAL_SCREEN_DIR && page.screenshot({path:path.join(process.env.CAL_SCREEN_DIR,name+".png")});
    const aria = id => page.locator(id).evaluate(el=>el.parentElement.getAttribute("aria-sort"));
    await page.locator("#calList tr").nth(1).click({button:"right"});
    await item("ประเภทเครื่องมือ").waitFor();
    assert(await page.isVisible("#calHistory"), "right click must not open the record");
    await shot("sort-menu-1440");
    assert.equal(await sorted(()=>item("ประเภทเครื่องมือ").click()),"equipment_type.asc,"+dateDesc);
    assert(await page.isHidden("#calSortMenu"));
    assert.equal(await aria("#calSortType"),"ascending");
    assert.equal(await aria("#calSort"),"none");
    await page.click("#calSortMenuButton");
    assert.equal(await sorted(()=>item("ฮ → ก / Z → A").click()),"equipment_type.desc,"+dateDesc);
    await page.click("#calSortMenuButton");
    await page.keyboard.press("Escape");
    assert(await page.isHidden("#calSortMenu"));
    assert.equal(await sorted(()=>page.click("#calSort")),dateDesc);
    assert.equal(await sorted(()=>page.click("#calSort")),"calibrated_on.asc,id.desc");
    assert.equal(await sorted(()=>page.click("#calSortType")),"equipment_type.asc,"+dateDesc);
    await page.setViewportSize({width:390,height:900});
    await page.click("#calSortMenuButton");
    await shot("sort-menu-390");
    assert.equal(await sorted(()=>item("วันที่สอบเทียบ").click()),dateDesc);
    await page.setViewportSize({width:390,height:900});
    await page.click('#calScopes [data-scope="annual"]');
    await page.locator("#calList tr").nth(1).waitFor();
    assert.equal(await page.locator("#calList tr").count(),2);
    await page.selectOption("#calHistoryScope","a");
    await page.locator("#calList tr").waitFor();
    assert.equal(await page.inputValue("#calStorageKind"),"general");
    await page.click("#calDates");
    await page.fill("#calFrom","2026-12-01");
    await page.fill("#calUntil","2026-12-17");
    await page.selectOption("#calFilterDepartment","ICU");
    await page.fill("#calHistorySearch","123451");
    const search = page.waitForRequest(req=>req.url().includes("search_text"));
    await search;
    await page.click("#calPrintFiltered");
    await page.locator("#memsPrintablePdf[open]").waitFor();
    await page.locator("#memsPrintablePdf").getByRole("button",{name:"ปิด",exact:true}).click();
    await page.locator("#memsPrintablePdf[open]").waitFor({state:"hidden"});
    const pdf = queries.find(q=>q.get("limit")==="201");
    assert.equal(pdf.get("folder_id"),"eq.a");
    assert.equal(pdf.get("department"),"eq.ICU");
    assert.deepEqual(pdf.getAll("calibrated_on"),["gte.2026-12-01","lte.2026-12-17"]);
    assert(pdf.has("search_text"));
    await page.click("#calBegin");
    await page.locator("#calQueue").waitFor();
    assert.equal(await page.inputValue("#calFolder"),"a");
    assert.equal(await page.inputValue("#calStorageKind"),"fiscal");
    await page.locator("#calQueueList [data-tool-id]").nth(3).waitFor();
    await checkLayout("queue");
    const certified = page.locator(".cal-discover-item").filter({has:page.locator('[data-tool-id="1"]')});
    assert.match(await certified.innerText(),/เลขใบ CER ล่าสุด CAL26-PH0001/);
    assert.doesNotMatch(await certified.innerText(),/CAL25-PH0999/);
    const uncertified = page.locator(".cal-discover-item").filter({has:page.locator('[data-tool-id="0"]')});
    assert.match(await uncertified.innerText(),/เลขใบ CER ยังไม่มี/);
    assert.doesNotMatch(await uncertified.innerText(),/26PH0003/);
    await certified.getByText("ดูรายละเอียด",{exact:true}).click();
    await page.locator("#calQueuePreview[open]").getByText("CAL26-PH0001",{exact:true}).waitFor();
    await page.keyboard.press("Escape");
    page.once("dialog",d=>d.dismiss());
    await certified.getByText("ลบคิว",{exact:true}).click();
    assert.equal(trashCalls.length,0);
    page.once("dialog",d=>d.accept());
    await certified.getByText("ลบคิว",{exact:true}).click();
    await certified.waitFor({state:"hidden"});
    assert.deepEqual(trashCalls,[{p_kind:"tool",p_id:"1",p_restore:false}]);
    await page.setViewportSize({width:1440,height:900});
    await page.click("#calTrashTab");
    await page.locator("#calTrashList").getByRole("button",{name:"กู้คืน Defibrillator"}).click();
    await page.locator("#calTrashStatus").filter({hasText:"กู้คืนแล้ว"}).waitFor();
    await page.click("#calTrashClose");
    await certified.waitFor();
    assert.deepEqual(trashCalls[1],{p_kind:"tool",p_id:"1",p_restore:true});
    await page.setViewportSize({width:390,height:900});
    await page.selectOption("#calFolder","");
    await page.locator("#calQueueCount").filter({hasText:"กรุณาเลือกปีงบประมาณ"}).waitFor();
    await page.selectOption("#calFolder","b");
    await page.locator("#calQueueList .queue-empty").waitFor();
    await page.selectOption("#calFolder","a");
    await page.locator("#calQueueList [data-tool-id]").nth(3).waitFor();
    await page.click('[data-cal-queue-view="list"]');
    await page.selectOption("#calQueueGroup","method");
    await page.fill("#calQueueSearch","SN-002");
    assert.equal(await page.locator("#calQueueList [data-tool-id]").count(),1);
    await page.click("#calQueueClear");
    await page.check("#calQueueDrafts");
    assert.equal(await page.locator("#calQueueList [data-tool-id]").count(),0);
    await page.click("#calQueueClear");
    await checkLayout("list");
    await uncertified.getByText("ดูรายละเอียด",{exact:true}).click();
    await page.click("#calQueuePreviewOutcome");
    await page.selectOption("#calOutcomeKind","damaged");
    assert.equal(await page.locator("#calOutcomeReason").getAttribute("required"),null);
    await page.fill("#calOutcomeReason","   ");
    rejectOutcome = true;
    await page.click("#calOutcomeSave");
    await page.locator("#calOutcomeStatus").filter({hasText:"บันทึกไม่สำเร็จ"}).waitFor();
    assert.equal(await page.inputValue("#calOutcomeReason"),"   ");
    await page.click("#calOutcomeSave");
    await page.locator("#calOutcomeDialog").waitFor({state:"hidden"});
    await page.selectOption("#calQueueOutcome","damaged");
    assert.equal(await page.locator("#calQueueList [data-tool-id]").count(),1);
    assert.equal(await uncertified.locator(".queue-outcome").innerText(),"ชำรุด");
    assert.match(await uncertified.locator(".queue-saved-at").innerText(),/บันทึกสถานะล่าสุด.*15:00/);
    await uncertified.getByText("แก้สถานะ",{exact:true}).click();
    assert.equal(await page.inputValue("#calOutcomeReason"),"");
    assert.match(await page.locator("#calOutcomeSavedAt").innerText(),/15:00/);
    await page.selectOption("#calOutcomeKind","failed");
    await page.fill("#calOutcomeReason","ค่าวัดเกินเกณฑ์");
    await page.click("#calOutcomeSave");
    await page.locator("#calOutcomeDialog").waitFor({state:"hidden"});
    await uncertified.waitFor({state:"hidden"});
    await page.selectOption("#calQueueOutcome","failed");
    assert.match(await uncertified.innerText(),/ค่าไม่ผ่าน · ค่าวัดเกินเกณฑ์/);
    assert.deepEqual(outcomeWrites,[
      {id:"0",update:{outcome_status:"damaged",outcome_reason:""},version:"is.null"},
      {id:"0",update:{outcome_status:"failed",outcome_reason:"ค่าวัดเกินเกณฑ์"},version:"eq.2026-12-18T08:00:00Z"}
    ]);
    await page.click("#calQueueRegister");
    await page.locator("#calPicker").waitFor();
    await page.waitForFunction(()=>document.querySelector("#calMetricTools").textContent==="4"
      && document.querySelector("#calMetricDone").textContent==="1"
      && document.querySelector("#calMetricIssues").textContent==="1");
    assert.match(await page.locator("#calMetricIssueDetail").innerText(),/ชำรุด 0 · ค่าไม่ผ่าน 1/);
    await page.click('[data-queue-outcome="failed"]');
    await uncertified.waitFor();
    assert.equal(await page.locator("#calQueueList [data-tool-id]").count(),1);
    await page.click("#calQueueRegister");
    await page.locator("#calPicker").waitFor();
    await checkLayout("picker");
    assert.equal(await page.locator("[data-cal-method]").count(),58);
    await page.fill("#calTypeSearch","เครื่องควบคุมการให้");
    assert.equal(await page.locator("[data-cal-method]:visible").count(),1);
    await page.fill("#calTypeSearch","Infusion");
    await page.click('[data-cal-method="infusion"]');
    await page.locator("#calRegister").waitFor();
    await checkLayout("register");
    await page.selectOption("#calRegisterDepartment",{index:1});
    await page.fill("#calRegisterCode","123450");
    await page.click("#calRegisterSave");
    await page.locator("#calDuplicateNotice").filter({hasText:"ID 123450"}).waitFor();
    await page.fill("#calRegisterCode","A-7");
    await page.fill("#calInventory","INV-0");
    await page.click("#calRegisterSave");
    await page.locator("#calDuplicateNotice").filter({hasText:"เลขครุภัณฑ์ INV-0"}).waitFor();
    assert.equal(registrations.length,0);
    await page.click('[data-storage="general"]');
    await page.fill("#calRegisterCode","123450");
    await page.click("#calRegisterSave");
    await page.waitForFunction(()=>document.querySelector("#calRegisterCode").value==="");
    assert.equal(registrations.length,1);
    assert.equal(registrations[0].folder_id,null);
    assert.equal(registrations[0].inventory_no,"INV-0");
    await page.click('[data-storage="fiscal"]');
    await page.fill("#calRegisterCode","A-7");
    await page.fill("#calInventory","INV-7");
    await page.selectOption("#calRegisterDepartment",{index:1});
    await page.click("#calRegisterSave");
    await page.waitForFunction(()=>document.querySelector("#calRegisterCode").value==="");
    assert.equal(registrations.length,2);
    assert.equal(registrations[1].folder_id,"a");
    assert.equal(registrations[1].method,"infusion");
    await page.click("#calRegisteredFromForm");
    await page.locator("#calRegisteredList .cal-queue-row").nth(3).waitFor();
    await page.fill("#calRegisteredSearch","SN-002");
    assert.equal(await page.locator("#calRegisteredList .cal-queue-row").count(),1);
    await page.click("#calRegisteredBack");
    await page.click('[data-cal-method="infusion"]');
    await page.click("#calRegisterBack");
    await page.click("#calPickerHistoryButton");
    await page.locator("#calHistory").waitFor();
    assert.equal(await page.inputValue("#calHistoryScope"),"a");
    await page.click("#calMenu");
    await page.click("#calOptions");
    assert(await page.isVisible("#calPdfSettings"));
    assert(!await page.isVisible("#calStandardSettings"));
    assert.deepEqual(errors,[]);
    console.log("PASS: real query filters, summary, responsive table, PDF scope, annual queue, settings permissions.");
  } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
