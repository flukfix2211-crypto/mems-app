const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { stripTypeScriptTypes } = require('node:module');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../supabase/functions/sync-er-high-flow-rounds/index.ts'), 'utf8').replace(/^import .*;\n/gm, '');
const now = new Date('2026-12-03T05:00:00Z');
const row = (values = {}) => ({ id: 1, vent_type: 'High flow', machine_no: 'No.059', ward: 'Med ญ',
  round_date: '2026-12-02', recorded_at: '2026-12-02T03:00:00Z', ...values });
function setup(options = {}) {
  const calls = [], requests = [];
  const context = { Date, Intl, Map, Set, URL, URLSearchParams, Request, Response, AbortSignal, console,
    createClient: () => ({ rpc: async (name, args) => {
      calls.push({ name, args });
      return name === 'mems_authorize_round_sync' ? { data: options.authorized ?? true } : { data: 1 };
    } }),
    fetch: async (url) => { requests.push(String(url)); return { ok: !options.fail, status: options.fail ? 503 : 200,
      json: async () => options.page ? options.page(requests.length) : [row()] }; },
    Deno: { env: { get: () => 'test' }, serve(handler) { context.handler = handler; } },
  };
  vm.createContext(context);
  vm.runInContext(stripTypeScriptTypes(source), context);
  return { context, calls, requests };
}

test('normalizes High Flow numbers and ward aliases, ignores other types and unknown wards', () => {
  const { context } = setup();
  const observations = context.highFlowObservations([row(), row({ id: 2, machine_no: '060', ward: 'ICU100' }),
    row({ id: 3, vent_type: 'C2', machine_no: '61' }), row({ id: 4, ward: 'unknown', machine_no: '62' }),
    row({ id: 5, machine_no: 'model 5 serial 123' })], now);
  assert.deepEqual(JSON.parse(JSON.stringify(observations)).map(r => [r.number, r.ward]),
    [['59', 'อายุรกรรมหญิง (M.ญ)'], ['60', 'ICU 100 ปี']]);
});

test('uses latest ward rounds and newest machine sighting, skips stale, future and conflicting evidence', () => {
  const { context } = setup();
  const rows = [row(), row({ id: 2, vent_type: 'C2', round_date: '2026-12-03', recorded_at: '2026-12-03T01:00:00Z' }),
    row({ id: 3, machine_no: '60', ward: 'PICU', round_date: '2026-12-03', recorded_at: '2026-12-03T03:00:00Z' }),
    row({ id: 4, machine_no: '60', ward: 'ICU100', round_date: '2026-12-03', recorded_at: '2026-12-03T04:00:00Z' }),
    row({ id: 5, machine_no: '61', round_date: '2026-11-01' }),
    row({ id: 6, machine_no: '62', recorded_at: '2026-12-04T01:00:00Z' }),
    row({ id: 7, machine_no: '63', ward: 'ER' }),
    row({ id: 8, machine_no: '64', ward: 'PICU', recorded_at: '2026-12-03T02:00:00Z', round_date: '2026-12-03' }),
    row({ id: 9, machine_no: '64', ward: 'ICU100', recorded_at: '2026-12-03T02:00:00Z', round_date: '2026-12-03' }),
    row({ id: 10, machine_no: '64', ward: 'PICU', recorded_at: '2026-12-03T02:00:00Z', round_date: '2026-12-03' })];
  const observations = context.highFlowObservations(rows, now);
  assert.equal(observations.length, 1);
  assert.equal(observations[0].number, '60');
  assert.equal(observations[0].ward, 'ICU 100 ปี');
});

test('worker rejects requests without a valid scheduler secret before contacting Round', async () => {
  const { context, calls, requests } = setup({ authorized: false });
  assert.equal((await context.handler(new Request('https://test', { method: 'POST' }))).status, 401);
  assert.equal(calls.length, 0);
  const response = await context.handler(new Request('https://test', { method: 'POST', headers: { 'x-mems-round-sync-key': 'wrong' } }));
  assert.equal(response.status, 401);
  assert.equal(requests.length, 0);
  assert.equal(calls.length, 1);
});

test('source failure makes no database changes; pagination reads complete snapshots', async () => {
  const failed = setup({ fail: true });
  const response = await failed.context.handler(new Request('https://test', { method: 'POST', headers: { 'x-mems-round-sync-key': 'valid' } }));
  assert.equal(response.status, 502);
  assert.equal(failed.calls.length, 1);
  const pages = setup({ page: n => n === 1 ? Array.from({ length: 1000 }, (_, i) => row({ id: i + 1 })) : [row({ id: 1001 })] });
  assert.equal((await pages.context.fetchRoundRows(now)).length, 1001);
  assert.match(pages.requests[1], /offset=1000/);
});

test('dashboard round observations use the same freshness, alias and ambiguity rules as the worker', () => {
  const { context } = setup();
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../round-high-flow.js'),'utf8'),context);
  const rows = [row(),row({id:2,machine_no:'60',ward:'ICU100'}),row({id:3,machine_no:'61',ward:'unknown'}),row({id:4,machine_no:'62',round_date:'2020-01-01'})];
  assert.deepEqual(JSON.parse(JSON.stringify(context.memsHighFlowRoundObservations(rows,now))),
    JSON.parse(JSON.stringify(context.highFlowObservations(rows,now))));
});
