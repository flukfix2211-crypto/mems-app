/* Shared, purely presentational feedback around an actual save promise. */
(() => {
  'use strict';
  const source = document.currentScript?.src || document.baseURI;
  const mascotUrl = new URL('img/mascot/mascot-idle.png', source).href;
  const spriteUrl = new URL('img/mascot/mascot-walk-v2.webp', source).href;
  let pending = 0;
  let popup;
  let shownAsPopover = false;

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
        .mems-save-popup::backdrop { pointer-events: none; background: transparent; }
        @media (prefers-reduced-motion: no-preference) {
          .mems-save-track.has-run-sprite img { visibility: hidden; }
          .mems-save-track.has-run-sprite .mems-save-runner {
            display: block;
            animation: mems-save-run-frames .48s steps(1, end) infinite, mems-save-run-lane 1.15s linear infinite;
          }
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
      const image = document.createElement('img');
      image.src = mascotUrl;
      image.alt = '';
      image.addEventListener('error', () => { image.remove(); }, { once: true });
      const track = document.createElement('div');
      track.className = 'mems-save-track';
      track.setAttribute('aria-hidden', 'true');
      const runner = document.createElement('span');
      runner.className = 'mems-save-runner';
      track.append(image, runner);
      const sprite = new Image();
      sprite.addEventListener('load', () => {
        runner.style.backgroundImage = 'url("' + spriteUrl + '")';
        track.classList.add('has-run-sprite');
      }, { once: true });
      sprite.src = spriteUrl;
      const text = document.createElement('span');
      text.textContent = 'กำลังบันทึก…';
      popup.append(track, text);
      document.body.append(popup);
    }

    popup.hidden = false;
    if (typeof popup.showPopover === 'function') {
      popup.setAttribute('popover', 'manual');
      try { popup.showPopover(); shownAsPopover = true; }
      catch { popup.removeAttribute('popover'); }
    }
  }

  window.memsWithSaveFeedback = async function (save) {
    pending++;
    const minimumDisplay = new Promise(resolve => setTimeout(resolve, 3000));
    try {
      if (pending === 1) show();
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
  };
})();
