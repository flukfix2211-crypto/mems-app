(() => {
  'use strict';

  const thailandDate = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Bangkok', calendar: 'gregory', numberingSystem: 'latn',
    month: 'numeric', day: 'numeric'
  });

  const themes = [
    { id: 'christmas', label: 'สุขสันต์วันคริสต์มาส', icon: '🎄', includes: date => date >= 1208 && date <= 1226 },
    { id: 'new-year', label: 'สวัสดีปีใหม่', icon: '✨', includes: date => date >= 1227 || date <= 105 },
    { id: 'valentine', label: 'สุขสันต์วันวาเลนไทน์', icon: '♥', includes: date => date >= 212 && date <= 215 },
    { id: 'songkran', label: 'สุขสันต์วันสงกรานต์', icon: '💧', includes: date => date >= 411 && date <= 416 }
  ];

  function getSeason(now = new Date()) {
    const parts = thailandDate.formatToParts(now);
    const month = Number(parts.find(part => part.type === 'month').value);
    const day = Number(parts.find(part => part.type === 'day').value);
    return themes.find(theme => theme.includes(month * 100 + day)) ?? null;
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { getSeason };
  if (typeof document === 'undefined') return;

  const greeting = document.querySelector('.mems-home > .header .mems-seasonal-greeting');
  if (!greeting) return;
  const header = greeting.closest('.header');
  const icon = greeting.querySelector('[data-seasonal-icon]');
  const label = greeting.querySelector('[data-seasonal-label]');

  function render() {
    const theme = getSeason();
    if (!theme) {
      delete header.dataset.seasonalTheme;
      greeting.hidden = true;
      return;
    }
    if (header.dataset.seasonalTheme === theme.id) return;
    icon.textContent = theme.icon;
    label.textContent = theme.label;
    header.dataset.seasonalTheme = theme.id;
    greeting.hidden = false;
  }

  render();
  window.addEventListener('pageshow', render);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) render();
  });
  // Leave kiosk tabs current even if no one reloads them at midnight.
  window.setInterval(render, 60_000);
})();
