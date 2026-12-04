const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(resolve(__dirname, '../mems-save-feedback.js'), 'utf8');
function setup({ popover = true, failure = false } = {}) {
  const timers = new Map();
  let tick = 0;
  const el = (tag) => ({
    tag, hidden: true, attrs: {}, kids: [], opened: false,
    setAttribute(k,v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    append(...children) { this.kids.push(...children); },
    addEventListener(k, fn) { this[k] = fn; },
    remove() { this.removed = true; }
  });
  const body = el('body'), head = el('head'), window = {};
  const document = { body, head, currentScript: { src: 'https://example.test/mems/mems-save-feedback.js?v=1' }, createElement(tag) {
    const node = el(tag);
    if (popover && tag==='div') {
      node.showPopover = () => { if (failure) throw Error('not active'); node.opened = true; };
      node.hidePopover = () => { node.opened = false; };
    }
    return node;
  }};
  runInNewContext(source, { window, document, URL,
    clearTimeout: id => timers.delete(id),
    setTimeout: (fn, ms) => { assert.equal(ms, 3000); const id = ++tick; timers.set(id, fn); return id; }
  });
  return { save: window.memsWithSaveFeedback, timers, head, body, show() {
    for (const [id,run] of timers) { timers.delete(id); run(); }
    return body.kids[0];
  }};
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((r,j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
test('a fast write starts immediately, never flashes, and returns the original value', async () => {
  const state = setup();
  const value = { ok: true };
  let called = false;
  const result = state.save(() => { called = true; return value; });
  assert.equal(called, true);
  assert.equal(await result, value);
  assert.equal(state.timers.size, 0);
  assert.equal(state.show(), undefined);
});
test('slow writes share a popup, which closes on the final write including errors', async () => {
  const state = setup();
  const first = deferred(), second = deferred();
  const a = state.save(() => first.promise), b = state.save(() => second.promise);
  assert.equal(state.timers.size, 1);
  const popup = state.show();
  assert.equal(popup.hidden,false);
  assert.equal(popup.opened,true);
  assert.equal(popup.attrs.role,'status');
  assert.equal(popup.kids[0].src,'https://example.test/mems/img/mascot/mascot-idle.png');
  assert.equal(popup.kids[1].textContent,'กำลังบันทึก…');
  first.resolve(7); assert.equal(await a,7);
  assert.equal(popup.hidden,false);
  const handled = assert.rejects(b,/write failed/); second.reject(Error('write failed')); await handled;
  assert.equal(popup.hidden,true);
  assert.equal(popup.opened,false);
  assert.match(state.head.kids[0].textContent,/prefers-reduced-motion: reduce/);
});
test('the fallback keeps saving usable if popovers or the image are unavailable', async () => {
  for (const options of [{ popover:false }, { failure:true }]) {
    const state = setup(options), task = deferred();
    const p = state.save(() => task.promise);
    const popup = state.show();
    assert.equal(popup.hidden,false);
    assert.equal(popup.attrs.popover,undefined);
    popup.kids[0].error();
    assert.equal(popup.kids[0].removed,true);
    task.resolve('done'); assert.equal(await p,'done');
    assert.equal(popup.hidden,true);
  }
});
