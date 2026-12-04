/* Shared, purely presentational feedback around an actual save promise. */
(() => {
  'use strict';
  const source = document.currentScript?.src || document.baseURI;
  const mascotUrl = new URL('img/mascot/mascot-idle.png', source).href;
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
        .mems-save-popup img {
          display: block; width: 64px; height: 66px; object-fit: contain; margin: 0 auto 4px;
          animation: mems-saving-mascot .75s ease-in-out infinite alternate;
        }
        .mems-save-popup::backdrop { pointer-events: none; background: transparent; }
        @keyframes mems-saving-mascot {
          from { transform: translateY(0); } to { transform: translateY(-5px); }
        }
        @media (prefers-reduced-motion: reduce) { .mems-save-popup img { animation: none; } }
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
      const text = document.createElement('span');
      text.textContent = 'กำลังบันทึก…';
      popup.append(image, text);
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
