/* Shared status presentation. Images are the same assets used by borrow.html. */
const EQUIPMENT_STATUS_IMAGES = {
  'C2': 'img/equipment/c2.jpg',
  'High Flow': 'img/equipment/high-flow.jpg',
  'Brid เขียว': 'img/equipment/brid-green.jpg'
};
const EQUIPMENT_STATUS_LABELS = { avail: 'พร้อมใช้', borrowed: 'ยืมอยู่', repair: 'ซ่อม', pending: 'รอเลขครุภัณฑ์', sold: 'จำหน่าย', returnPending: 'รอตรวจรับคืน' };
function registryEquipmentTypes(assets) {
  const types = new Map();
  for (const asset of assets) {
    const label = String(asset.type || '').trim();
    const key = memsTypeKey(label);
    if (key && !types.has(key)) types.set(key, { key, label });
  }
  const priority = ['c2', 'high flow', 'brid เขียว'];
  return [...types.values()].sort((a, b) => {
    const rank = key => priority.includes(key) ? priority.indexOf(key) : priority.length;
    return rank(a.key) - rank(b.key) || a.label.localeCompare(b.label, 'th', { numeric: true });
  });
}
function registryEquipmentStatus(assets, records, type) {
  const typeKey = memsTypeKey(type);
  const states = new Map(records.filter(record => memsTypeKey(record.equipment) === typeKey)
    .map(record => [normalizeMachineNo(record.number), record]));
  const counts = { avail: 0, borrowed: 0, repair: 0, pending: 0, sold: 0, returnPending: 0 };
  const items = assets.filter(asset => memsTypeKey(asset.type) === typeKey && !isAssetHiddenFromDashboard(asset.status))
    .map(asset => {
      const number = asset.no == null ? '' : normalizeMachineNo(asset.no);
      const record = number ? states.get(number) : null;
      const assetStatus = asset.status || 'ใช้งานได้';
      const status = classifyC2Status(assetStatus, !!record?.isBorrowed, !!record?.isReturnPending);
      const item = { ...record, number, assetStatus, isBorrowed: !!record?.isBorrowed,
        isReturnPending: !!record?.isReturnPending, status: !number && status === 'avail' ? 'pending' : status };
      counts[item.status]++;
      return item;
    });
  items.sort((a, b) => !a.number - !b.number || a.number.localeCompare(b.number, 'th', { numeric: true }));
  return { items, counts };
}
function equipmentStatusEscape(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function registryRoundBorrowingLocation(item, type, history, sightings) {
  if (item.status !== 'borrowed' || memsTypeKey(type) !== 'high flow') return item;
  const sighting = sightings?.[normalizeMachineNo(item.number)];
  if (!sighting) return item;
  const events = history.filter(record => memsTypeKey(record['ชื่อเครื่อง']) === 'high flow' &&
    normalizeMachineNo(record['หมายเลขเครื่อง']) === normalizeMachineNo(item.number) &&
    /ยืม|คืน|ย้าย/.test(String(record['ประเภท (ยืม/คืน)'] || '')))
    .sort((a, b) => parseThaiDT(b) - parseThaiDT(a) || Number(b._rowIndex || 0) - Number(a._rowIndex || 0));
  let origin = null;
  for (const event of events) {
    const action = String(event['ประเภท (ยืม/คืน)'] || '');
    if (action.includes('คืน')) return item;
    if (action.includes('ยืม')) { origin = event; break; }
  }
  if (!origin || origin['ตึก/Ward'] !== 'ER') return item;
  const seenAt = Date.parse(sighting.observed_at);
  const originAt = parseThaiDT(origin)?.getTime();
  const latestAt = Math.max(originAt || 0, Date.parse(item.lastUpdate) || 0, parseThaiDT(events[0])?.getTime() || 0);
  if (!Number.isFinite(seenAt) || !originAt || seenAt < latestAt) return item;
  const borrowedDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok' }).format(new Date(originAt));
  if (sighting.round_date < borrowedDate) return item;
  return { ...item, originWard: 'ER', roundWard: sighting.ward, roundDate: sighting.round_date };
}
function equipmentStatusSummary(counts) {
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);
  return Object.entries(EQUIPMENT_STATUS_LABELS).map(([status, label]) =>
    `<article class="eq-stat eq-${status}"><span class="eq-stat-label"><i class="eq-dot" aria-hidden="true"></i>${label}</span><strong>${counts[status] || 0}</strong><small>เครื่อง · ${total ? Math.round((counts[status] || 0) / total * 100) : 0}% ของทั้งหมด</small></article>`
  ).join('');
}
function renderEquipmentStatusGrid(grid, items, type, onBorrowedClick) {
  const esc = equipmentStatusEscape;
  grid.innerHTML = items.map((u, index) => {
    const interactive = u.status === 'borrowed' && !!onBorrowedClick;
    const tag = 'article';
    const location = u.status === 'borrowed' ? u.roundWard ? 'ยืมอยู่ที่วอร์ด ' + u.roundWard : u.ward || 'ไม่ระบุหน่วยงาน'
      : u.status === 'returnPending' ? 'หน่วยงานแจ้งคืนแล้ว รอเจ้าหน้าที่ตรวจรับ'
      : u.status === 'repair' ? u.assetStatus
      : u.status === 'pending' ? ASSET_STATUS_WAITING_FOR_NUMBER
      : u.status === 'sold' ? 'จำหน่ายออกจากระบบ' : 'พร้อมสำหรับยืม';
    const image = globalThis.memsEquipmentPhotos?.[memsTypeKey(type)] ||
      EQUIPMENT_STATUS_IMAGES[Object.keys(EQUIPMENT_STATUS_IMAGES).find(name => memsTypeKey(name) === memsTypeKey(type))];
    const roundLocation = u.roundWard ? `<span class="eq-loan-origin">ยืมโดย ${esc(u.originWard)}</span>` : '';
    const roundSource = u.roundWard ? `<small>พบในราวด์ ${esc(u.roundDate.split('-').reverse().join('/'))}</small>` : '';
    return `<${tag} class="eq-machine eq-${u.status}">
      <button type="button" class="eq-history-open" data-history-index="${index}" ${u.number ? '' : 'disabled'} aria-label="${u.number ? 'ดูประวัติ ' + esc(type) + ' หมายเลข ' + esc(u.number) : esc(type) + ' ยังไม่ระบุหมายเลข'}">
      <div class="eq-machine-heading"><strong>${u.number ? 'No.' + esc(u.number) : 'ยังไม่ระบุ No.'}</strong><span class="eq-status-badge"><i class="eq-dot" aria-hidden="true"></i>${EQUIPMENT_STATUS_LABELS[u.status]}</span></div>
      <div class="eq-machine-body"><div class="eq-image">${image ? `<img src="${esc(image)}" alt="${esc(type)}" loading="lazy" decoding="async">` : '<span>ยังไม่มีรูป</span>'}</div><div class="eq-machine-info"><small>${esc(type)}</small>${roundLocation}<span>${esc(location)}</span>${roundSource}</div></div>
      <div class="eq-machine-action">${u.number ? 'ดูประวัติการยืม–คืน <span aria-hidden="true">→</span>' : 'ระบุหมายเลขในทะเบียนก่อนใช้งาน'}</div>
      </button>
      ${interactive ? `<button type="button" class="eq-machine-action eq-circuit-open" data-index="${index}">บันทึกเปลี่ยน Circuit <span aria-hidden="true">→</span></button>` : ''}
    </${tag}>`;
  }).join('');
  grid.querySelectorAll('.eq-image img').forEach(image => {
    image.addEventListener('error', () => {
      const label = document.createElement('span');
      label.textContent = 'ยังไม่มีรูป';
      image.replaceWith(label);
    }, { once: true });
  });
  grid.querySelectorAll('button[data-history-index]:not(:disabled)').forEach(button => {
    button.addEventListener('click', () => openEquipmentHistory(type, items[Number(button.dataset.historyIndex)].number));
  });
  grid.querySelectorAll('button[data-index]').forEach(button => {
    button.addEventListener('click', () => onBorrowedClick(items[Number(button.dataset.index)]));
  });
}


function equipmentHistoryRecords(records, type, number) {
  const normalizedType = String(type || '').trim().toLocaleLowerCase('th-TH');
  const no = normalizeMachineNo(number);
  if (!normalizedType || !no) return [];
  return records.filter(record =>
    String(record['ชื่อเครื่อง'] || '').trim().toLocaleLowerCase('th-TH') === normalizedType &&
    normalizeMachineNo(record['หมายเลขเครื่อง']) === no &&
    /ยืม|คืน|ย้าย/.test(String(record['ประเภท (ยืม/คืน)'] || ''))
  ).slice().sort((a, b) =>
    (parseThaiDT(b)?.getTime() || 0) - (parseThaiDT(a)?.getTime() || 0));
}

function openEquipmentHistory(type, number) {
  let dialog = document.getElementById('equipmentHistoryDialog');
  if (!dialog) {
    dialog = document.createElement('dialog');
    dialog.id = 'equipmentHistoryDialog';
    dialog.className = 'eq-history-dialog';
    dialog.setAttribute('aria-labelledby', 'equipmentHistoryTitle');
    dialog.innerHTML = '<div class="eq-history-heading"><h2 id="equipmentHistoryTitle"></h2><button type="button" autofocus aria-label="ปิดประวัติ">ปิด ×</button></div><p id="equipmentHistoryCount"></p><div class="table-wrap" id="equipmentHistoryBody" tabindex="0"></div>';
    dialog.querySelector('button').addEventListener('click', () => dialog.close());
    document.body.appendChild(dialog);
  }
  const esc = equipmentStatusEscape;
  const records = equipmentHistoryRecords(allRecords, type, number);
  dialog.querySelector('h2').textContent = `ประวัติการยืม–คืน ${type} No.${number}`;
  dialog.querySelector('p').textContent = `ทั้งหมด ${records.length} รายการ · เรียงจากล่าสุด`;
  dialog.querySelector('#equipmentHistoryBody').innerHTML = records.length
    ? `<table><thead><tr><th>วันที่</th><th>เวลา</th><th>รายการ</th><th>หน่วยงาน</th><th>ผู้บันทึก</th><th>หมายเหตุ</th></tr></thead><tbody>${records.map(record => `<tr>
      <td>${esc(fmtDate(record['วันที่']))}</td><td>${esc(fmtTime(record['เวลา']))}</td>
      <td>${esc(classifyAction(record['ประเภท (ยืม/คืน)']).label)}</td><td>${esc(record['ตึก/Ward'])}</td>
      <td>${esc(record['ชื่อผู้ยืม'])}</td><td>${esc(record['หมายเหตุ'])}</td>
    </tr>`).join('')}</tbody></table>`
    : '<div class="empty">ยังไม่มีประวัติการยืม–คืนของเครื่องนี้</div>';
  if (!dialog.open) dialog.showModal();
}
