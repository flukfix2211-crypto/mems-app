(() => {
  'use strict';

  async function start() {
    const header = document.querySelector('body > :is(.header,.pm-header,.topbar)');
    if (!header) return;

    function load(src) {
      return new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = reject;
        document.head.append(script);
      });
    }
    // Reuse the same holiday calendar and central preference as the homepage.
    try {
      if (!window.memsSeasonAt) await load('mems-seasonal.js?v=12');
    } catch { return; }

    const isChristmas = () => window.memsSeasonAt()?.id === 'christmas';
    const pauseKey = 'mems-seasonal-snow-paused';
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let scene, snow, button, row;
    let enabled = false;
    let pending = false;

    function mount() {
      if (row) return;
      for (const href of ['mems-seasonal.css?v=6', 'mems-workspace-christmas.css?v=1']) {
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = href;
        document.head.append(link);
      }

      row = document.createElement('div');
      row.className = 'mems-workspace-christmas';
      row.hidden = true;
      const content = document.createElement('div');
      content.className = 'mems-workspace-christmas-inner';
      const controls = document.createElement('div');
      controls.className = 'mems-workspace-christmas-controls';
      const title = document.createElement('span');
      title.lang = 'en';
      title.textContent = window.memsSeasonAt().label;
      button = document.createElement('button');
      button.type = 'button';
      controls.append(title, button);
      scene = document.createElement('img');
      scene.alt = '';
      scene.width = 500;
      scene.height = 178;
      scene.decoding = 'async';
      scene.addEventListener('error', () => { scene.hidden = true; });
      scene.addEventListener('load', () => { scene.hidden = false; });
      content.append(controls, scene);
      row.append(content);
      header.after(row);

      snow = document.createElement('div');
      snow.className = 'mems-seasonal-snow';
      snow.hidden = true;
      snow.setAttribute('aria-hidden', 'true');
      for (let i = 0; i < 22; i += 1) {
        const flake = document.createElement('i');
        flake.style.setProperty('--flake-x', `${(i + .55) * 100 / 22}%`);
        flake.style.setProperty('--flake-size', `${2 + i % 4}px`);
        flake.style.setProperty('--flake-time', `${16 + i * 7 % 11}s`);
        flake.style.setProperty('--flake-delay', `-${1 + i * 11 % 29}s`);
        snow.append(flake);
      }
      document.body.append(snow);
      button.addEventListener('click', () => {
        try { localStorage.setItem(pauseKey, paused() ? '0' : '1'); } catch {}
        render();
      });
    }

    function paused() {
      try { return localStorage.getItem(pauseKey) === '1'; }
      catch { return false; }
    }

    function render() {
      const visible = enabled && isChristmas();
      if (visible) mount();
      if (!row) return;
      document.body.classList.toggle('mems-workspace-christmas-active', visible);
      row.hidden = !visible;
      const still = paused() || motion.matches;
      snow.hidden = !visible || still;
      button.hidden = motion.matches;
      button.textContent = still ? 'เปิดเอฟเฟกต์' : 'หยุดเอฟเฟกต์';
      if (visible) {
        const src = 'img/festivals/mems-santa-sleigh.' + (still ? 'webp' : 'gif') + '?v=1';
        if (scene.getAttribute('src') !== src) scene.setAttribute('src', src);
      } else {
        // Release the animation on windows left open when Christmas ends.
        scene.removeAttribute('src');
      }
    }

    async function refresh() {
      if (!isChristmas()) { render(); return; }
      if (pending) return;
      pending = true;
      try {
        if (typeof fetchMemsSeasonalPreferences !== 'function') await load('mems-seasonal-preferences.js?v=2');
        enabled = (await fetchMemsSeasonalPreferences()).christmas === true;
      } catch {
        // Keep prior confirmed preferences; first load stays plain if unavailable.
      } finally {
        pending = false;
      }
      render();
    }

    motion.addEventListener('change', render);
    window.addEventListener('storage', event => { if (event.key === pauseKey) render(); });
    window.addEventListener('pageshow', refresh);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) void refresh(); });
    window.setInterval(() => {
      if (!document.hidden) void refresh();
      else render();
    }, 60_000);
    void refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, {once: true});
  else void start();
})();
