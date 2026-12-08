(() => {
  'use strict';

  const thailandDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok', calendar: 'gregory', numberingSystem: 'latn',
    year: 'numeric', month: 'numeric', day: 'numeric'
  });

  // Gregorian civil dates from the Hong Kong Observatory conversion tables.
  // Use the published dates rather than browser Chinese calendar conversions.
  const lunarNewYear = {
    2026: [2, 17], 2027: [2, 6], 2028: [1, 26], 2029: [2, 13], 2030: [2, 3],
    2031: [1, 23], 2032: [2, 11], 2033: [1, 31], 2034: [2, 19]
  };
  // Thailand.go.th (2026) and the published Thai lunar calendar projection (2027).
  // Add future Thai lunar dates once checked; never guess from a Western full moon.
  const loyKrathong = { 2026: [11, 24], 2027: [11, 13] };

  function dateDistance(known, year, month, day) {
    if (!known) return Infinity;
    return (Date.UTC(year, month - 1, day) - Date.UTC(year, known[0] - 1, known[1])) / 86400000;
  }

  const seasonalArt = {
    christmas: ['🎄', '🎅'],
    'new-year': ['🎄', '🎅', '🎆'],
    'lunar-new-year': ['🏮', '🧧'],
    valentine: ['💝', '🌹'],
    songkran: ['💦', '💧'],
    halloween: ['🎃', '🦇'],
    'loy-krathong': ['🪷', '🌕']
  };

  const themes = [
    { id: 'christmas', label: 'Merry Christmas', icon: '🎄', includes: date => date >= 1208 && date <= 1226 },
    { id: 'new-year', label: 'Happy New Year', icon: '🎄', includes: date => date >= 1227 || date <= 105 },
    { id: 'lunar-new-year', label: 'Happy Lunar New Year', icon: '🏮', includes: (_, year, month, day) => {
      const distance = dateDistance(lunarNewYear[year], year, month, day);
      return distance >= 0 && distance <= 2;
    } },
    { id: 'valentine', label: 'Happy Valentine’s Day', icon: '♥', includes: date => date >= 212 && date <= 215 },
    { id: 'songkran', label: 'Happy Songkran', icon: '💧', includes: date => date >= 411 && date <= 416 },
    { id: 'halloween', label: 'Happy Halloween', icon: '🎃', includes: date => date >= 1029 && date <= 1031 },
    { id: 'loy-krathong', label: 'Happy Loy Krathong', icon: '🪷', includes: (_, year, month, day) => {
      const distance = dateDistance(loyKrathong[year], year, month, day);
      return distance >= -1 && distance <= 0;
    } }
  ];

  function civilDate(now) {
    const parts = thailandDate.formatToParts(now);
    return Object.fromEntries(parts.filter(part => part.type !== 'literal').map(part => [part.type, Number(part.value)]));
  }

  function formatTheme(theme, year, month, preview = false) {
    if (!theme) return null;
    if (theme.id !== 'new-year') return theme;
    const greetingYear = year + ((preview ? month > 1 : month === 12) ? 1 : 0);
    return { ...theme, label: `${theme.label} ${greetingYear}` };
  }

  function getSeason(now = new Date(), enabled) {
    const {year, month, day} = civilDate(now);
    const theme = themes.find(theme => (!enabled || enabled[theme.id] === true) && theme.includes(month * 100 + day, year, month, day));
    return formatTheme(theme, year, month);
  }

  function getPreview(id, now = new Date()) {
    const {year, month} = civilDate(now);
    return formatTheme(themes.find(theme => theme.id === id), year, month, true);
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { getSeason, getPreview };
  if (typeof document === 'undefined') return;
  window.memsSeasonAt = getSeason;
  window.memsSeasonalIcon = id => seasonalArt[id]?.[0] ?? '';

  const greeting = document.querySelector('body:is(.mems-home, .mems-borrow) > .header .mems-seasonal-greeting');
  if (!greeting) return;
  const header = greeting.closest('.header');
  const label = greeting.querySelector('[data-seasonal-label]');
  const previewNotice = document.querySelector('[data-seasonal-preview-notice]');
  const previewKey = new URLSearchParams(location.search).get('seasonal-preview');
  const borrowPreviewLink = previewNotice.querySelector('[data-seasonal-preview-borrow]');
  let preview = null;
  window.memsSeasonalPreviewTheme = () => preview?.id;
  const art = document.querySelector('.mems-seasonal-art');
  const artAnchor = document.createComment('seasonal art mount');
  art.before(artAnchor);
  const companion = header.querySelector('#mems-mascot');
  const companionControls = companion?.querySelector('.mems-guide-controls');

  function positionSeasonalArt(id) {
    const besideCompanion = id === 'christmas' && document.body.classList.contains('mems-home') && companionControls;
    if (besideCompanion) {
      if (art.parentElement !== companion) companion.insertBefore(art, companionControls);
    } else if (art.previousSibling !== artAnchor) {
      artAnchor.after(art);
    }
    companion?.classList.toggle('mems-has-mini-sleigh', Boolean(besideCompanion));
  }
  const artGlyph = art.querySelector('[data-seasonal-illustration]');
  const scene = art.querySelector('.mems-seasonal-scene');
  const illustratedThemes = new Set(themes.map(theme => theme.id));
  const staticArt = artGlyph.closest('svg');
  scene.addEventListener('error', () => {
    scene.hidden = true;
    staticArt.removeAttribute('hidden');
  });
  scene.addEventListener('load', () => {
    if (!illustratedThemes.has(currentTheme?.id)) return;
    scene.hidden = false;
    staticArt.setAttribute('hidden', '');
  });
  const trim = header.querySelector('.mems-festival-trim');
  const toggle = greeting.querySelector('[data-seasonal-toggle]');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  try { paused = localStorage.getItem('mems-seasonal-snow-paused') === '1'; } catch {}
  let currentTheme = null;
  const snow = document.querySelector('body:is(.mems-home, .mems-borrow) > .mems-seasonal-snow');
  // Small, staggered flakes. Reuse the elements across seasonal transitions.
  const flakeCount = 30;
  if (snow) for (let i = 0; i < flakeCount; i += 1) {
    const flake = document.createElement('i');
    flake.style.setProperty('--flake-x', `${(i + 0.3 + (i * 7 % 5) / 10) * 100 / flakeCount}%`);
    flake.style.setProperty('--flake-size', `${2 + i % 4}px`);
    flake.style.setProperty('--flake-time', `${16 + (i * 7) % 11}s`);
    flake.style.setProperty('--flake-delay', `-${1 + (i * 11) % 29}s`);
    snow.append(flake);
  }

  const fallByTheme = {
    christmas: ['snow', 'เอฟเฟกต์'],
    'new-year': ['confetti', 'กระดาษโปรย'],
    'lunar-new-year': ['paper', 'กระดาษโปรย'],
    valentine: ['petal', 'กลีบกุหลาบ'],
    songkran: ['songkran', 'ดอกไม้กับหยดน้ำ'],
    halloween: ['ghost', 'ผีจิ๋ว'],
    'loy-krathong': ['krathong', 'กระทงจิ๋ว']
  };

  function renderMotion() {
    const id = currentTheme?.id;
    const [kind, name] = fallByTheme[id] ?? ['', 'เอฟเฟกต์'];
    toggle.hidden = !id || motion.matches;
    if (snow) {
      snow.hidden = !kind || toggle.hidden || paused;
      snow.dataset.particles = kind;
    }
    header.classList.toggle('mems-seasonal-motion-paused', paused || motion.matches);
    if (illustratedThemes.has(id)) {
      const name = id === 'christmas'
        ? (paused || motion.matches ? 'mems-santa-sleigh.webp' : 'mems-santa-sleigh.gif')
        : id + '.webp';
      const image = 'img/festivals/' + name + '?v=1';
      if (scene.getAttribute('src') !== image) scene.setAttribute('src', image);
    }
    toggle.textContent = (paused ? 'เปิด' : 'หยุด') + name;
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    try { if (!preview) localStorage.setItem('mems-seasonal-snow-paused', paused ? '1' : '0'); } catch {}
    renderMotion();
  });
  motion.addEventListener('change', renderMotion);

  let preferences = null;
  let authenticated = false;
  let pendingPreferences = false;

  async function refreshPreferences() {
    if (!authenticated || pendingPreferences || preview) return;
    pendingPreferences = true;
    try {
      preferences = await fetchMemsSeasonalPreferences();
      render();
    } catch {
      // Keep the last confirmed settings (or the plain header on a first load).
    } finally {
      pendingPreferences = false;
    }
  }

  function render() {
    const theme = preview ?? (preferences ? getSeason(new Date(), preferences) : null);
    previewNotice.hidden = !preview;
    if (preview && borrowPreviewLink) borrowPreviewLink.href = 'borrow.html?seasonal-preview=' + encodeURIComponent(preview.id);
    if (!theme) {
      positionSeasonalArt(null);
      delete header.dataset.seasonalTheme;
      greeting.hidden = true;
      art.hidden = true;
      if (trim) trim.hidden = true;
      currentTheme = null;
      renderMotion();
      return;
    }
    if (header.dataset.seasonalTheme === theme.id && label.textContent === theme.label) return;
    currentTheme = theme;
    positionSeasonalArt(theme.id);
    renderMotion();
    const illustration = 'mems-seasonal-illustrations.svg?v=1#' + theme.id;
    artGlyph.setAttribute('href', illustration);
    if (trim) {
      trim.hidden = ['christmas', 'new-year'].includes(theme.id) || illustratedThemes.has(theme.id);
      if (!trim.hidden) trim.querySelectorAll('use').forEach(glyph => glyph.setAttribute('href', illustration));
    }
    if (!illustratedThemes.has(theme.id)) {
      scene.hidden = true;
      staticArt.removeAttribute('hidden');
      scene.removeAttribute('src');
    }
    art.hidden = false;
    label.lang = 'en';
    label.textContent = theme.label;
    header.dataset.seasonalTheme = theme.id;
    greeting.hidden = false;
  }

  window.addEventListener('mems:seasonal-authenticated', event => {
    authenticated = true;
    if (event.detail?.canPreview && previewKey) preview = getPreview(previewKey);
    if (preview) { paused = false; render(); }
    else void refreshPreferences();
  });
  function revisit() {
    render();
    void refreshPreferences();
  }
  window.addEventListener('pageshow', revisit);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) revisit();
  });
  // Follow midnight and central switches on unattended kiosk tabs.
  window.setInterval(() => {
    render();
    if (!document.hidden && getSeason()) void refreshPreferences();
  }, 60_000);
})();
