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
  return (method, saved) => {
    device.value = method;
    context.saved = saved;
    const state = vm.runInContext("clearCalibrationMeasurements(); rowsByDevice.get(device.value)", context);
    return { state: structuredClone(state), html: sheets.innerHTML };
  };
}

test("Form 69 locks settings without filling readings or using NIBP budgets", () => {
  const open = form();
  const { state, html } = open("defibrillator");
  assert.deepEqual(state.map(sheet => sheet.rows.map(row => +row[1])),
    [[10,20,50,100,200,300,360],[30,60,120],[98,94,90]]);
  assert.ok(state.every(sheet => sheet.budget[0] === "" && sheet.rows.every(row => row.slice(2).every(v => v === ""))));
  assert.match(html, /data-col="1" value="10" readonly/);
  assert.match(html, /data-energy/);
  assert.doesNotMatch(html, /data-remove|data-add/);
  assert.equal(open("manual-bp").state[0].rows[0][1], "0");
  assert.equal(open("infusion").state[0].rows[0][1], "");
  assert.deepEqual(open("nibp").state[0].rows.map(row => +row[1]), [60,120,200]);
});
