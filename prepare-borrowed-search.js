/* Lookup and staff-assisted returns for machines still marked as borrowed. */
function memsBorrowedReturnReason(kind, name) {
  if (kind === 'staff') return `คืนโดยเจ้าหน้าที่ศูนย์ฯ ${name}`;
  if (kind === 'unreturned') return `หน่วยงานไม่คืนเครื่อง จนท.ศูนย์ ${name} คืนเครื่องแทน`;
  throw new Error('กรุณาเลือกเหตุผลการคืนเครื่อง');
}

async function memsReturnBorrowedEquipment(item, kind, profile) {
  const currentProfile = await memsLoadProfile();
  if (!memsHasPermission(currentProfile, 'prepare')) throw new Error('บัญชีนี้ไม่มีสิทธิ์คืนเครื่องแทนหน่วยงาน');
  const name = currentProfile.display_name || currentProfile.username;
  if (!name || currentProfile.id !== profile.id || name !== (profile.display_name || profile.username)) {
    throw new Error('บัญชีผู้ใช้งานเปลี่ยนแล้ว กรุณาเปิดรายการคืนอีกครั้ง');
  }
  const note = memsBorrowedReturnReason(kind, name);
  const current = await fetchEquipmentStatusForMachine(item.equipment, item.number);
  if (!current?.isBorrowed || current.ward !== item.ward || current.lastUpdate !== item.lastUpdate) {
    throw new Error('สถานะเครื่องเปลี่ยนแล้ว กรุณารีเฟรชและตรวจสอบอีกครั้ง');
  }
  return saveBorrowRecord({ action: '🟥 คืน', equipment: item.equipment,
    equipmentNumber: item.number, ward: current.ward, name, note, shift: detectShiftTH() });
}

async function memsShowBorrowedReturnDialog(item) {
  const profile = await memsLoadProfile();
  if (!memsHasPermission(profile, 'prepare')) throw new Error('บัญชีนี้ไม่มีสิทธิ์คืนเครื่องแทนหน่วยงาน');
  const name = profile.display_name || profile.username;
  if (!name) throw new Error('ไม่พบชื่อเจ้าหน้าที่ในบัญชีที่ล็อกอิน');
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    const dialog = document.createElement('dialog');
    dialog.className = 'lifecycle-return-confirm borrowed-return-dialog';
    dialog.setAttribute('aria-labelledby', 'borrowedReturnTitle');
    const title = document.createElement('h2');
    title.id = 'borrowedReturnTitle';
    title.textContent = 'ยืนยันคืนเครื่อง';
    const description = document.createElement('p');
    description.textContent = `${item.equipment} No.${item.number} · หน่วยงาน ${item.ward}\nเจ้าหน้าที่: ${name} (บัญชีที่ล็อกอิน)\nโปรดยืนยันว่าได้รับเครื่องกลับมาที่ศูนย์แล้ว`;
    const form = document.createElement('form');
    const options = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'เลือกเหตุผลการคืน';
    options.append(legend);
    for (const kind of ['staff', 'unreturned']) {
      const label = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'returnReason';
      radio.value = kind;
      radio.required = true;
      const text = document.createElement('span');
      text.textContent = memsBorrowedReturnReason(kind, name);
      label.append(radio, text);
      options.append(label);
    }
    const feedback = document.createElement('p');
    feedback.setAttribute('role', 'status');
    const actions = document.createElement('div');
    actions.className = 'lifecycle-return-confirm-actions';
    const cancel = document.createElement('button');
    cancel.type = 'button';
    cancel.textContent = 'ยกเลิก';
    const accept = document.createElement('button');
    accept.type = 'submit';
    accept.className = 'lifecycle-return-confirm-accept';
    accept.textContent = 'ยืนยันคืนเครื่อง';
    let saving = false;
    const finish = saved => {
      dialog.close();
      dialog.remove();
      previousFocus?.focus();
      resolve(saved);
    };
    cancel.onclick = () => finish(false);
    dialog.addEventListener('cancel', event => { event.preventDefault(); if (!saving) finish(false); });
    form.onsubmit = async event => {
      event.preventDefault();
      if (saving) return;
      const selected = form.querySelector('input[name="returnReason"]:checked');
      if (!selected) { feedback.textContent = 'กรุณาเลือกเหตุผลการคืนเครื่อง'; return; }
      saving = true;
      options.disabled = cancel.disabled = accept.disabled = true;
      feedback.textContent = 'กำลังบันทึกการคืนเครื่อง…';
      try {
        await memsReturnBorrowedEquipment(item, selected.value, profile);
        finish(true);
      } catch (error) {
        feedback.textContent = 'คืนเครื่องไม่สำเร็จ: ' + (error.message || error);
        saving = false;
        options.disabled = cancel.disabled = accept.disabled = false;
      }
    };
    actions.append(cancel, accept);
    form.append(options, feedback, actions);
    dialog.append(title, description, form);
    document.body.append(dialog);
    dialog.showModal();
  });
}

(() => {
  const panel = document.getElementById('borrowedSearch');
  if (!panel) return;
  const input = document.getElementById('borrowedSearchInput');
  const refresh = document.getElementById('borrowedSearchRefresh');
  const feedback = document.getElementById('borrowedSearchFeedback');
  const list = document.getElementById('borrowedSearchResults');
  let borrowed = [];
  let loading = false;
  let loaded = false;
  let returning = false;
  function render() {
    list.replaceChildren();
    if (!loaded) return;
    const terms = input.value.trim().toLocaleLowerCase('th').split(/\s+/).filter(Boolean);
    const matches = borrowed.filter(item => {
      const text = `${item.equipment} ${item.number} ${item.ward}`.toLocaleLowerCase('th');
      return terms.every(term => text.includes(term));
    });
    feedback.textContent = matches.length
      ? `พบ ${matches.length} เครื่องที่ยังมีสถานะยืม`
      : borrowed.length ? 'ไม่พบเครื่องที่ยืมอยู่ตามคำค้น' : 'ไม่มีเครื่องที่มีสถานะยืมอยู่';
    for (const item of matches) {
      const row = document.createElement('li');
      const title = document.createElement('strong');
      title.textContent = `${item.equipment} No.${item.number}`;
      const meta = document.createElement('div');
      const date = new Date(item.borrowStartedAt || item.lastUpdate);
      const when = Number.isNaN(date.getTime()) ? '' : ' · ยืมเมื่อ ' + new Intl.DateTimeFormat('th-TH', {
        dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Bangkok',
      }).format(date);
      meta.textContent = `หน่วยงาน ${item.ward || 'ไม่ระบุ'}${when}`;
      const returnButton = document.createElement('button');
      returnButton.type = 'button';
      returnButton.className = 'borrowed-return-button';
      returnButton.textContent = 'คืนเลย';
      returnButton.setAttribute('aria-label', `คืน ${item.equipment} No.${item.number}`);
      returnButton.onclick = async () => {
        if (returning) return;
        returning = true;
        returnButton.disabled = true;
        try {
          if (await memsShowBorrowedReturnDialog(item)) {
            await load();
            if (typeof memsLoadReturnChecks === 'function') await memsLoadReturnChecks();
            document.dispatchEvent(new CustomEvent('mems-equipment-status-changed'));
          }
        } catch (error) {
          feedback.textContent = error.message || String(error);
        } finally {
          returning = false;
          returnButton.disabled = false;
        }
      };
      row.append(title, meta, returnButton);
      list.append(row);
    }
  }
  async function load() {
    if (loading) return;
    loading = true;
    loaded = false;
    refresh.disabled = true;
    list.replaceChildren();
    feedback.textContent = 'กำลังโหลดสถานะเครื่อง…';
    list.setAttribute('aria-busy', 'true');
    try {
      borrowed = (await fetchEquipmentStatus()).filter(item => item.isBorrowed)
        .sort((a, b) => `${a.equipment} ${a.number}`.localeCompare(`${b.equipment} ${b.number}`, 'th', { numeric: true }));
      loaded = true;
      render();
    } catch (error) {
      feedback.textContent = 'โหลดสถานะเครื่องไม่สำเร็จ กรุณากดรีเฟรชเพื่อลองอีกครั้ง';
    } finally {
      loading = false;
      refresh.disabled = false;
      list.setAttribute('aria-busy', 'false');
    }
  }
  panel.addEventListener('toggle', () => {
    if (!panel.open) return;
    input.focus();
    load();
  });
  refresh.addEventListener('click', load);
  input.addEventListener('input', render);
})();
