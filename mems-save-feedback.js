/* Shared, purely presentational feedback around an actual save promise. */
(() => {
  'use strict';
  const source = document.currentScript?.src || document.baseURI;
  const mascotUrl = new URL('img/mascot/mascot-idle.png', source).href;
  const spriteUrl = new URL('img/mascot/mascot-walk-v2.webp', source).href;
  let pending = 0;
  let popup;
  let shownAsPopover = false;
  let preferences = null, preferencesAt = -Infinity, preferenceRequest = null;
  const costumeThemes = new Set(['christmas','new-year','lunar-new-year','valentine','songkran','halloween','loy-krathong']);
  const costumeCache = new Map();
  let still, runner, track, label, plainSpriteReady = false, paintedTheme = '', previewCostume = '';

  function outfitAsset(id, part) {
    return new URL(`img/mascot/costumes/${id}-${part}.webp?v=1`, source).href;
  }

  function loadCostume(id) {
    if (costumeCache.has(id)) return costumeCache.get(id);
    const load = url => new Promise(resolve => {
      const icon = new Image();
      icon.addEventListener('load', () => resolve(url), {once:true});
      icon.addEventListener('error', () => resolve(null), {once:true});
      icon.src = url;
    });
    const request = Promise.all([load(outfitAsset(id, 'idle')), load(outfitAsset(id, 'walk'))]);
    costumeCache.set(id, request);
    return request;
  }

  function applySprite(idle, walk) {
    if (still.src !== idle) still.src = idle;
    if (walk) {
      runner.style.backgroundImage = 'url("' + walk + '")';
      track.classList.add('has-run-sprite');
    } else track.classList.remove?.('has-run-sprite');
  }

  function paintCostume() {
    if (!popup) return;
    const preview = previewCostume || window.memsSeasonalPreviewTheme?.();
    const theme = preferences && window.memsSeasonAt?.(new Date(), preferences);
    const id = preview || theme?.id;
    const next = costumeThemes.has(id) ? id : '';
    if (next === paintedTheme) return;
    paintedTheme = next;
    popup.removeAttribute('data-seasonal-costume');
    applySprite(mascotUrl, plainSpriteReady ? spriteUrl : null);
    if (!next) return;
    void loadCostume(next).then(([idle, walk]) => {
      if (paintedTheme !== next || !idle || !walk) return;
      applySprite(idle, walk);
      popup.setAttribute('data-seasonal-costume', next);
    });
  }

  function refreshCostume() {
    if (!window.memsSeasonAt?.() || typeof window.fetchMemsSeasonalPreferences !== 'function' ||
        preferenceRequest || Date.now() - preferencesAt < 60_000) return;
    // This cosmetic read never delays or changes the save, including on an offline terminal.
    preferenceRequest = Promise.resolve()
      .then(() => window.fetchMemsSeasonalPreferences())
      .then(flags => {
        preferences = flags;
        preferencesAt = Date.now();
        if (pending && !popup?.hidden) paintCostume();
      })
      .catch(() => {})
      .finally(() => { preferenceRequest = null; });
  }

  function show() {
    if (!pending || !document.body) return;
    if (!popup) {
      const style = document.createElement('style');
      style.textContent = `
        .mems-save-popup {
          position: fixed; inset: 50% auto auto 50%; transform: translate(-50%, -50%);
          z-index: 15000; margin: 0; padding: 15px 24px; min-width: 148px;
          border: 1px solid #b6d9e0; border-radius: 16px; box-sizing: border-box;
          background: #fff; color: #12364b; box-shadow: 0 7px 28px #12364b38;
          text-align: center; pointer-events: none; font: 700 16px/1.4 Sarabun, sans-serif;
        }
        .mems-save-popup[hidden] { display: none !important; }
        .mems-save-track {
          position: relative; width: 156px; height: 62px; overflow: hidden; margin: 0 auto 5px;
        }
        .mems-save-track img {
          display: block; width: 58px; height: 62px; margin: 0 auto; object-fit: contain;
        }
        .mems-save-runner {
          display: none; position: absolute; inset: 0 auto 0 calc(50% - 29px);
          width: 58px; height: 62px; background-repeat: no-repeat; background-size: 400% 200%;
        }
        .mems-save-popup[data-costume-demo] .mems-save-track { width: 220px; max-width: 58vw; height: 106px; }
        .mems-save-popup[data-costume-demo] .mems-save-track img,
        .mems-save-popup[data-costume-demo] .mems-save-runner { width: 90px; height: 103px; }
        .mems-save-popup[data-costume-demo] .mems-save-runner { left: calc(50% - 45px); }
        .mems-save-fireworks { display: none; }
        .mems-save-popup::backdrop { pointer-events: none; background: transparent; }
        @media (prefers-reduced-motion: no-preference) {
          .mems-save-track.has-run-sprite img { visibility: hidden; }
          .mems-save-track.has-run-sprite .mems-save-runner {
            display: block;
            animation: mems-save-run-frames .48s steps(1, end) infinite, mems-save-run-lane 1.15s linear infinite;
          }
          .mems-save-popup[data-seasonal-costume="new-year"] .mems-save-fireworks {
            display: block; position: absolute; inset: 3px 5px auto; height: 30px;
            pointer-events: none; opacity: .6;
            background: radial-gradient(circle, #f9bb55 18%, transparent 35%) 12px 8px/15px 15px no-repeat,
                        radial-gradient(circle, #6dc4e1 18%, transparent 35%) calc(100% - 12px) 5px/15px 15px no-repeat,
                        radial-gradient(circle, #f1a0bc 14%, transparent 32%) 3px 20px/12px 12px no-repeat;
            animation: mems-save-new-year-glow 1.55s ease-out infinite;
          }
        }
        @keyframes mems-save-new-year-glow {
          0%,100% { opacity: .1; transform: scale(.94); }
          37% { opacity: .65; }
          70% { opacity: .25; transform: scale(1.06); }
        }
        @keyframes mems-save-run-frames {
          0%, 100% { background-position: 0 0; }
          12.5% { background-position: 33.3333% 0; }
          25% { background-position: 66.6667% 0; }
          37.5% { background-position: 100% 0; }
          50% { background-position: 0 100%; }
          62.5% { background-position: 33.3333% 100%; }
          75% { background-position: 66.6667% 100%; }
          87.5% { background-position: 100% 100%; }
        }
        @keyframes mems-save-run-lane {
          0% { transform: translateX(-43px) scaleX(1); }
          49.99% { transform: translateX(43px) scaleX(1); }
          50% { transform: translateX(43px) scaleX(-1); }
          99.99% { transform: translateX(-43px) scaleX(-1); }
          100% { transform: translateX(-43px) scaleX(1); }
        }
      `;
      document.head.append(style);
      popup = document.createElement('div');
      popup.className = 'mems-save-popup';
      popup.setAttribute('role', 'status');
      popup.setAttribute('aria-live', 'polite');
      popup.setAttribute('aria-atomic', 'true');
      popup.hidden = true;
      still = document.createElement('img');
      still.src = mascotUrl;
      still.alt = '';
      still.addEventListener('error', () => {
        if (still.src !== mascotUrl) still.src = mascotUrl;
        else still.remove();
      });
      track = document.createElement('div');
      track.className = 'mems-save-track';
      track.setAttribute('aria-hidden', 'true');
      runner = document.createElement('span');
      runner.className = 'mems-save-runner';
      const sparks = document.createElement('span');
      sparks.className = 'mems-save-fireworks';
      track.append(still, runner, sparks);
      const sprite = new Image();
      sprite.addEventListener('load', () => {
        plainSpriteReady = true;
        if (!popup.getAttribute?.('data-seasonal-costume')) applySprite(mascotUrl, spriteUrl);
      }, { once: true });
      sprite.src = spriteUrl;
      label = document.createElement('span');
      popup.append(track, label);
      document.body.append(popup);
    }

    if (previewCostume) popup.setAttribute('data-costume-demo', '');
    else popup.removeAttribute('data-costume-demo');
    label.textContent = previewCostume ? 'ตัวอย่างชุดมาสคอต' : 'กำลังบันทึก…';
    paintCostume();
    popup.hidden = false;
    if (!previewCostume && !window.memsSeasonalPreviewTheme?.()) refreshCostume();
    if (typeof popup.showPopover === 'function') {
      popup.setAttribute('popover', 'manual');
      try { popup.showPopover(); shownAsPopover = true; }
      catch { popup.removeAttribute('popover'); }
    }
  }

  async function withFeedback(save, demo = false) {
    const replaceDemo = !demo && Boolean(previewCostume);
    if (replaceDemo) previewCostume = '';
    pending++;
    const minimumDisplay = new Promise(resolve => setTimeout(resolve, 3000));
    try {
      if (pending === 1) show();
      else if (replaceDemo) {
        popup?.removeAttribute('data-costume-demo');
        if (label) label.textContent = 'กำลังบันทึก…';
        paintCostume();
        refreshCostume();
      }
    } catch {
      // Presentational feedback must not prevent the real save.
    }
    try {
      return await save();
    } finally {
      // The request starts immediately; only the handoff to the result waits.
      await minimumDisplay;
      if (--pending === 0) {
        if (popup) {
          if (shownAsPopover) {
            try { popup.hidePopover(); } catch { /* May already be closed by the browser. */ }
            shownAsPopover = false;
          }
          popup.hidden = true;
        }
      }
    }
  }
  window.memsWithSaveFeedback = save => withFeedback(save);
  window.memsPreviewSaveCostume = async id => {
    if (!costumeThemes.has(id) || pending) return false;
    previewCostume = id;
    try { await withFeedback(() => null, true); }
    finally { previewCostume = ''; }
    return true;
  };
})();
