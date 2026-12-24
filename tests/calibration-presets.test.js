const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

function form() {
  const element = { replaceChildren() {}, addEventListener() {}, add() {}, querySelectorAll() {return []}, querySelector() { return element; } };
  const device = { ...element, value: "general" };
  const sheets = { ...element, dataset: {} };
  const context = vm.createContext({
    document: { querySelector: id => ({ "#device": device, "#sheets": sheets })[id] ?? element },
    Option: function () {}
  });
  for (const file of ["catalogue", "calculation", "form"]) {
    vm.runInContext(fs.readFileSync(require.resolve("../calibration-" + file + ".js"), "utf8"), context);
  }
  const open = (method, saved) => {
    device.value = method;
    context.saved = saved;
    const state = vm.runInContext("clearCalibrationMeasurements(); rowsByDevice.get(device.value)", context);
    return { state: structuredClone(state), html: sheets.innerHTML };
  };
  open.tools = {
    methods: vm.runInContext("Object.keys(devices)", context),
    render(method, add = false, points = null) {
      open(method);
      context.add = add;
      context.points = points;
      const state = vm.runInContext(`{
        const sheets = rowsByDevice.get(device.value);
        if (points) sheets.forEach((sheet, i) => { sheet.rows = points[i].map((point, j) => blankMeasurementRow(j + 1, point)); });
        if (add) sheets.forEach(sheet => sheet.rows.push(blankMeasurementRow(sheet.rows.length + 1)));
        render(); sheets;
      }`, context);
      return { state: structuredClone(state), html: sheets.innerHTML };
    }
  };
  return open;
}

test("Form 69 locks settings without filling readings or using NIBP budgets", () => {
  const open = form();
  const { state, html } = open("defibrillator");
  assert.deepEqual(state.map(sheet => sheet.rows.map(row => +row[1])),
    [[10,20,50,100,200,300,360],[30,60,120],[98,94,90]]);
  assert.ok(state.every(sheet => sheet.budget[0] === "" && sheet.rows.every(row => row.slice(2).every(v => v === ""))));
  assert.match(html, /data-col="1" value="10" readonly/);
  assert.match(html, /data-energy/);
  assert.doesNotMatch(html, /data-remove/);
  assert.equal(html.match(/data-add/g).length, 3);
  assert.deepEqual(open("pulse-oxymeter").state.map(sheet => sheet.rows.map(row => +row[1])),
    [[98,94,90],[160,120,80]]);
  assert.equal(open("manual-bp").state[0].rows[0][1], "0");
  assert.equal(open("infusion").state[0].rows[0][1], "");
  assert.deepEqual(open("nibp").state[0].rows.map(row => +row[1]), [60,120,200]);
});

test("every parameter of every device can add a custom point without unlocking its preset", () => {
  const { methods, render } = form().tools;
  for (const method of methods) {
    const { state, html } = render(method);
    assert.equal(html.match(/data-add/g).length, state.length, method);
    const added = render(method, true);
    added.state.forEach((sheet, i) => {
      const section = added.html.split('<section class="sheet"')[i + 1];
      const locked = (section.match(/data-col="1" value="[^"]*" readonly/g) || []).length;
      const preset = state[i].rows.some(row => row[1] !== "");
      assert.equal(locked, preset ? state[i].rows.length : 0, method);
      assert.equal(section.match(/data-remove=/g).length, sheet.rows.length - locked, method);
    });
  }
});

test("saved pulse oximeter records with old points keep them and let the user remove them", () => {
  const { state, html } = form().tools.render("pulse-oxymeter", false, [[98,95,94,90],[160,150,120,80]]);
  assert.equal(state[0].rows.length, 4);
  assert.equal(html.match(/data-remove=/g).length, 8);
});

test("scales start above zero and old records can remove their zero point", () => {
  const open = form();
  const points = method => open(method).state[0].rows.map(row => +row[1]);
  assert.deepEqual(points("weight-adult"), [20,40,60,80]);
  assert.deepEqual(points("weight-neo"), [1000,2000,3000,4000,5000,8000]);
  assert.deepEqual(points("analytical-balance"), [5,10,20,40,50,100,150,200]);
  const { state, html } = open.tools.render("weight-adult", false, [[0,20,40,60,80]]);
  assert.equal(state[0].rows.length, 5);
  assert.equal(html.match(/data-remove=/g).length, 5);
});
