(() => {
  'use strict';

  const thailandDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok', calendar: 'gregory', numberingSystem: 'latn',
    year: 'numeric', month: 'numeric', day: 'numeric'
  });

  const themes = [
    { id: 'christmas', label: 'สุขสันต์วันคริสต์มาส', icon: '🎄', includes: date => date >= 1208 && date <= 1226 },
    { id: 'new-year', label: 'Happy New Year', icon: '🎄', includes: date => date >= 1227 || date <= 105 },
    { id: 'valentine', label: 'สุขสันต์วันวาเลนไทน์', icon: '♥', includes: date => date >= 212 && date <= 215 },
    { id: 'songkran', label: 'สุขสันต์วันสงกรานต์', icon: '💧', includes: date => date >= 411 && date <= 416 }
  ];

  function getSeason(now = new Date()) {
    const parts = thailandDate.formatToParts(now);
    const month = Number(parts.find(part => part.type === 'month').value);
    const day = Number(parts.find(part => part.type === 'day').value);
    const theme = themes.find(theme => theme.includes(month * 100 + day));
    if (!theme) return null;
    if (theme.id !== 'new-year') return theme;
    const year = Number(parts.find(part => part.type === 'year').value) + (month === 12 ? 1 : 0);
    return { ...theme, label: `${theme.label} ${year}` };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { getSeason };
  if (typeof document === 'undefined') return;

  const greeting = document.querySelector('.mems-home > .header .mems-seasonal-greeting');
  if (!greeting) return;
  const header = greeting.closest('.header');
  const icon = greeting.querySelector('[data-seasonal-icon]');
  const label = greeting.querySelector('[data-seasonal-label]');
  const santa = greeting.querySelector('[data-seasonal-santa]');
  const toggle = greeting.querySelector('[data-seasonal-toggle]');
  const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
  let paused = false;
  try { paused = localStorage.getItem('mems-seasonal-snow-paused') === '1'; } catch {}
  let winter = false;
  const snow = document.querySelector('.mems-home > .mems-seasonal-snow');
  // Small, staggered flakes. Reuse the elements across seasonal transitions.
  if (snow) for (let i = 0; i < 12; i += 1) {
    const flake = document.createElement('i');
    flake.style.setProperty('--flake-x', `${3 + (i * 41) % 94}%`);
    flake.style.setProperty('--flake-size', `${2 + i % 3}px`);
    flake.style.setProperty('--flake-time', `${16 + (i * 7) % 11}s`);
    flake.style.setProperty('--flake-delay', `-${1 + (i * 11) % 25}s`);
    snow.append(flake);
  }

  function renderSnow() {
    toggle.hidden = !winter || motion.matches;
    if (snow) snow.hidden = toggle.hidden || paused;
    toggle.textContent = paused ? 'เปิดหิมะ' : 'หยุดหิมะ';
  }

  toggle.addEventListener('click', () => {
    paused = !paused;
    try { localStorage.setItem('mems-seasonal-snow-paused', paused ? '1' : '0'); } catch {}
    renderSnow();
  });
  motion.addEventListener('change', renderSnow);

  let preferences = null;
  let authenticated = false;
  let pendingPreferences = false;

  async function refreshPreferences() {
    if (!authenticated || pendingPreferences) return;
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
    const season = getSeason();
    const theme = season && preferences?.[season.id] === true ? season : null;
    if (!theme) {
      delete header.dataset.seasonalTheme;
      greeting.hidden = true;
      winter = false;
      renderSnow();
      return;
    }
    if (header.dataset.seasonalTheme === theme.id && label.textContent === theme.label) return;
    winter = theme.id === 'christmas' || theme.id === 'new-year';
    renderSnow();
    santa.hidden = !winter;
    label.lang = theme.id === 'new-year' ? 'en' : 'th';
    icon.textContent = theme.icon;
    label.textContent = theme.label;
    header.dataset.seasonalTheme = theme.id;
    greeting.hidden = false;
  }

  window.addEventListener('mems:seasonal-authenticated', () => {
    authenticated = true;
    void refreshPreferences();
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
