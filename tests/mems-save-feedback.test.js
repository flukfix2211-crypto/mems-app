const test = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { runInNewContext } = require('node:vm');
const source = readFileSync(resolve(__dirname, '../mems-save-feedback.js'), 'utf8');
function setup({ popover = true, failure = false } = {}) {
  const timers = [];
  let now = 0;
  const el = (tag) => ({
    tag, hidden: true, attrs: {}, kids: [], opened: false, style: {},
    classList: new Set(),
    setAttribute(k,v) { this.attrs[k] = v; },
    removeAttribute(k) { delete this.attrs[k]; },
    append(...children) { this.kids.push(...children); },
    addEventListener(k, fn) { this[k] = fn; },
    remove() { this.removed = true; }
  });
  const body = el('body'), head = el('head'), window = {};
  const document = { body, head, currentScript: { src: 'https://example.test/mems/mems-save-feedback.js?v=4' }, createElement(tag) {
    const node = el(tag);
    if (popover && tag === 'div') {
      node.showPopover = () => { if (failure) throw Error('not active'); node.opened = true; };
      node.hidePopover = () => { node.opened = false; };
    }
    return node;
  }};
  let sprite;
  function Image() { sprite = el('img'); return sprite; }
  runInNewContext(source, { window, document, URL, Image,
    setTimeout: (fn, ms) => { assert.equal(ms, 3000); timers.push({ fn, at: now + ms }); }
  });
  return { save: window.memsWithSaveFeedback, preview: window.memsPreviewSaveCostume, head, body, get sprite() { return sprite; }, get popup() { return body.kids[0]; },
    advance(ms) { now += ms; while (timers[0]?.at <= now) timers.shift().fn(); }
  };
}
function deferred() {
  let resolve, reject;
  const promise = new Promise((r,j) => { resolve = r; reject = j; });
  return { promise, resolve, reject };
}
const flush = () => new Promise(resolve => setImmediate(resolve));
test('fast writes start and show instantly but retain the popup for three seconds', async () => {
  const state = setup();
  const value = { ok: true };
  let started = false, finished = false;
  const result = state.save(() => { started = true; return value; }).then(x => { finished = true; return x; });
  assert.equal(started, true);
  assert.equal(state.popup.hidden, false);
  assert.equal(state.popup.attrs.role,'status');
  assert.equal(state.popup.kids[0].kids[0].src,'https://example.test/mems/img/mascot/mascot-idle.png');
  assert.equal(state.popup.kids[1].textContent,'กำลังบันทึก…');
  assert.equal(state.sprite.src,'https://example.test/mems/img/mascot/mascot-walk-v2.webp');
  const track = state.popup.kids[0];
  assert.equal(track.classList.has('has-run-sprite'),false);
  state.sprite.load();
  assert.equal(track.classList.has('has-run-sprite'),true);
  assert.match(track.kids[1].style.backgroundImage,/mascot-walk-v2/);
  state.advance(2999); await flush();
  assert.equal(finished,false);
  assert.equal(state.popup.hidden,false);
  state.advance(1);
  assert.equal(await result,value);
  assert.equal(state.popup.hidden,true);
  assert.equal(state.popup.opened,false);
});
test('slow or overlapping writes keep one popup until both the time and the final result', async () => {
  const state = setup();
  const first = deferred(), second = deferred();
  const a = state.save(() => first.promise);
  state.advance(1000);
  const b = state.save(() => second.promise);
  assert.equal(state.body.kids.length,1);
  first.resolve(7);
  state.advance(2000); assert.equal(await a,7);
  state.advance(1000); await flush();
  assert.equal(state.popup.hidden,false);
  const handled = assert.rejects(b,/write failed/); second.reject(Error('write failed')); await handled;
  assert.equal(state.popup.hidden,true);
  assert.match(state.head.kids[0].textContent,/prefers-reduced-motion: no-preference/);
});
test('fallback and early failures still hold the indicator, without replacing the save outcome', async () => {
  for (const options of [{ popover:false }, { failure:true }]) {
    const state = setup(options);
    const p = state.save(() => { throw Error('fast failure'); });
    const handled = assert.rejects(p,/fast failure/);
    assert.equal(state.popup.hidden,false);
    assert.equal(state.popup.attrs.popover,undefined);
    state.popup.kids[0].kids[0].error();
    assert.equal(state.popup.kids[0].kids[0].removed,true);
    state.advance(3000);
    await handled;
    assert.equal(state.popup.hidden,true);
  }
});

test('costume demo never starts a write, and a real save takes precedence', async () => {
  const state = setup();
  assert.equal(await state.preview('unknown-theme'), false);
  const demo = state.preview('valentine');
  assert.equal(state.popup.attrs['data-costume-demo'], '');
  assert.equal(state.popup.kids[1].textContent, 'ตัวอย่างชุดมาสคอต');
  assert.equal(await state.preview('christmas'), false);
  let writes = 0;
  const saved = state.save(() => { writes++; return 'saved'; });
  assert.equal(state.popup.kids[1].textContent, 'กำลังบันทึก…');
  assert.equal(writes, 1);
  assert.equal(state.popup.attrs['data-costume-demo'], undefined);
  state.advance(3000);
  assert.equal(await demo, true);
  assert.equal(await saved, 'saved');
  assert.equal(state.popup.hidden, true);
});
