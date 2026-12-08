let memsSeasonalSettingsMounted = false;

function loadMemsSeasonalSettings() {
  if (memsSeasonalSettingsMounted) return;
  memsSeasonalSettingsMounted = true;
  const list = document.getElementById('seasonalSettingsList');
  const status = document.getElementById('seasonalSettingsStatus');
  const retry = document.getElementById('seasonalSettingsRetry');
  const rows = new Map();
  let values = null;

  for (const {key, name, dates} of MEMS_SEASONAL_OPTIONS) {
    const row = document.createElement('div');
    row.className = 'ready-setting-row';
    // Only the fixed labels and dates from MEMS_SEASONAL_OPTIONS are interpolated.
    row.innerHTML = `<div><div class="ready-setting-name">${name}</div><div class="feature-desc">${dates}</div></div>
      <div class="seasonal-admin-actions">
        <a href="index.html?seasonal-preview=${encodeURIComponent(key)}" target="_blank" rel="noopener" aria-label="ดูตัวอย่างธีม${name}">ดูตัวอย่าง</a>
        <button type="button" class="preset-btn" data-seasonal-costume-preview aria-label="ลองชุดมาสคอต${name}">ลองชุดมาสคอต</button>
        <button class="feature-switch" type="button" role="switch" aria-label="${name}" aria-checked="false" disabled></button>
      </div>`;
    const button = row.querySelector('[role="switch"]');
    const tryCostume = row.querySelector('[data-seasonal-costume-preview]');
    tryCostume.addEventListener('click', async () => {
      if (typeof window.memsPreviewSaveCostume !== 'function') return;
      tryCostume.disabled = true;
      try { await window.memsPreviewSaveCostume(key); }
      finally { tryCostume.disabled = false; }
    });
    rows.set(key, {row, button});
    list.append(row);
    button.addEventListener('click', async () => {
      if (!values || button.disabled) return;
      button.disabled = true;
      status.textContent = `กำลังบันทึกธีม${name}…`;
      try {
        values[key] = await memsWithSaveFeedback(() => saveMemsSeasonalPreference(key, !values[key]));
        status.textContent = `บันทึกแล้ว: ${values[key] ? 'เปิด' : 'ปิด'}ธีม${name}`;
      } catch {
        status.textContent = `บันทึกธีม${name}ไม่สำเร็จ ค่ายังไม่เปลี่ยน กรุณาลองใหม่`;
      } finally {
        update(key);
      }
    });
  }

  function update(key) {
    const {row, button} = rows.get(key);
    const enabled = values?.[key] === true;
    row.classList.toggle('off', !enabled);
    button.classList.toggle('on', enabled);
    button.setAttribute('aria-checked', String(enabled));
    button.disabled = !values;
  }

  async function load() {
    status.textContent = 'กำลังโหลดการตั้งค่า…';
    retry.hidden = true;
    try {
      values = await fetchMemsSeasonalPreferences();
      rows.forEach((_, key) => update(key));
      status.textContent = 'บันทึกอัตโนมัติเมื่อกดสวิตช์';
    } catch {
      status.textContent = 'โหลดการตั้งค่าธีมไม่สำเร็จ';
      retry.hidden = false;
    }
  }
  retry.addEventListener('click', load);
  void load();
}
