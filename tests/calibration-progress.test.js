"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const {calibrationProgress} = require("../calibration-progress");

const flow = [[1,10,9.9,null,10.1,null,null,null],[2,100,100,null,99.8,null,null,null],[3,200,199.5,null,200,null,null,null]];
const omitted = { rows: [], not_measured: true };
const infusion = rows => ({ method:"infusion", certificate_no:"26PH0018", measurements:[{rows},omitted] });

test("Infusion flow needs three tested points, settings and both readings", () => {
  assert.equal(calibrationProgress(infusion(flow)), true);
  assert.equal(calibrationProgress(infusion(flow.slice(0, 2))), false);
  assert.equal(calibrationProgress(infusion([flow[0],flow[1],flow[1]])), false);
  for (const col of [1,2,4]) {
    const changed = flow.map(row => [...row]);
    changed[2][col] = null;
    assert.equal(calibrationProgress(infusion(changed)), false);
  }
  assert.equal(calibrationProgress(infusion([...flow,[4,null,null,null,null,null,null,null]])), false);
  assert.equal(calibrationProgress(infusion([[1,0,0,null,0,null,null,null],...flow.slice(1)])), true);
});

test("other methods respect three UUC readings and explicit omissions", () => {
  const row = [1,0,null,0,null,0,null,0];
  const record = {method:"digital-bp",measurements:[{rows:[row]},omitted]};
  assert.equal(calibrationProgress(record),true);
  assert.equal(calibrationProgress({...record,method:"general"}),false);
  assert.equal(calibrationProgress({...record, measurements:[{rows:[row.slice(0,-1).concat(null)]}]}),false);
  assert.equal(calibrationProgress({...record, measurements:[omitted]}),false);
  assert.equal(calibrationProgress({method:"digital-bp",certificate_no:"26PH0001"}),false);
  assert.equal(calibrationProgress({...record, measurements:[{rows:[row]}, {rows:[]}]}),false);
});
