/**
 * MEMs — Supabase client + shared helpers
 * แทนที่ Google Apps Script backend (gas/Code.gs) เดิม
 * ต้องโหลดหลัง <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/dist/umd/supabase.js"></script>
 */
const SUPABASE_URL = 'https://pxmhmgdbuhmubviuxcxp.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InB4bWhtZ2RidWhtdWJ2aXV4Y3hwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODY5MzM1MDQsImV4cCI6MjEwMjUwOTUwNH0.MqQ660fj2ZnFRXXqeSVav0DVehRy3OAaXux69O6BJOY';
// ต้องใช้ `var` ไม่ใช่ `const`: ไลบรารี supabase-js (UMD) ประกาศ global ด้วย `var supabase = ...` ไว้แล้ว
// การประกาศซ้ำด้วย const จะเกิด SyntaxError "Identifier 'supabase' has already been declared"
// ทำให้ทั้งไฟล์นี้ไม่ทำงานเลย (ทุกหน้าโหลด/บันทึกข้อมูลไม่ได้) — var ประกาศซ้ำได้และแทนที่ namespace ด้วย client ที่สร้างแล้ว
var supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const MEMS_QR_SCANNER_SETTING_ID = 'qr_scanner_enabled';
const MEMS_READY_EQUIPMENT_MASTER_SETTING_ID = 'ready_equipment_recommendations_enabled';
const MEMS_READY_EQUIPMENT_SETTING_PREFIX = 'ready_equipment_type_';
const MEMS_READY_EQUIPMENT_TYPES = [
  { name: 'C2', key: 'c2', registryType: 'C2' },
  { name: 'Infusion Pump', key: 'infusion_pump', registryType: 'Infusion Pump' },
  { name: 'Syringe pump', key: 'syringe_pump', registryType: 'Syringe Pump' },
  { name: 'High Flow', key: 'high_flow', registryType: 'High Flow' },
  { name: 'Brid เขียว', key: 'brid_green', registryType: 'Brid เขียว' },
  { name: 'T1', key: 't1', registryType: 'T1' },
  { name: 'Monnal t60', key: 'monnal_t60', registryType: 'Monnal t60' },
  { name: 'Patient Monitor', key: 'patient_monitor', registryType: 'Patient Monitor' },
  { name: 'NIBP', key: 'nibp', registryType: 'NIBP' },
  { name: 'Defibrillator', key: 'defibrillator', registryType: 'Defibrillator', defaultEnabled: false },
  { name: 'เครื่องมืออื่นๆ', key: 'other_equipment', registryType: 'เครื่องมืออื่นๆ', defaultEnabled: false }
];

function memsReadyEquipmentSettingId(type) {
  const def = typeof type === 'string'
    ? MEMS_READY_EQUIPMENT_TYPES.find(item => item.name === type || item.key === type)
    : type;
  return MEMS_READY_EQUIPMENT_SETTING_PREFIX + (def ? def.key : String(type || ''));
}

function memsReadyEquipmentDefinition(type) {
  const value = String(type || '').trim().toLocaleLowerCase('en');
  return MEMS_READY_EQUIPMENT_TYPES.find(item =>
    item.name.toLocaleLowerCase('en') === value ||
    item.registryType.toLocaleLowerCase('en') === value ||
    item.key === value
  ) || null;
}

function memsReadyEquipmentTypeKey(type) {
  const def = memsReadyEquipmentDefinition(type);
  return def ? def.key : String(type || '').trim().toLocaleLowerCase('en');
}

/** อ่านสวิตช์ QR ส่วนกลาง — ถ้ายังไม่มีแถวให้เปิดไว้เพื่อคงพฤติกรรมเดิม */
async function fetchQrScannerEnabled() {
  const { data, error } = await supabase
    .from('app_settings')
    .select('bool_value')
    .eq('id', MEMS_QR_SCANNER_SETTING_ID)
    .limit(1);
  if (error) throw error;
  return !data || !data.length ? true : data[0].bool_value !== false;
}

/** บันทึกสวิตช์ QR ส่วนกลาง — RLS อนุญาตเฉพาะแอดมินหลัก */
async function saveQrScannerEnabled(enabled) {
  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบใหม่');
  const { data, error } = await supabase
    .from('app_settings')
    .upsert({
      id: MEMS_QR_SCANNER_SETTING_ID,
      bool_value: !!enabled,
      updated_at: new Date().toISOString(),
      updated_by: session.user.id
    }, { onConflict: 'id' })
    .select('bool_value')
    .single();
  if (error) throw error;
  return data.bool_value !== false;
}

/** อ่านการตั้งค่าคิวแนะนำเครื่อง พร้อมค่าเริ่มต้นที่ใช้งานได้แม้ migration ยังไม่ถูก deploy */
async function fetchReadyEquipmentSettings() {
  const settingIds = [
    MEMS_READY_EQUIPMENT_MASTER_SETTING_ID,
    ...MEMS_READY_EQUIPMENT_TYPES.map(memsReadyEquipmentSettingId)
  ];
  const { data, error } = await supabase
    .from('app_settings')
    .select('id, bool_value')
    .in('id', settingIds);
  if (error) throw error;

  const values = Object.fromEntries((data || []).map(row => [row.id, row.bool_value !== false]));
  const equipment = {};
  MEMS_READY_EQUIPMENT_TYPES.forEach(type => {
    const id = memsReadyEquipmentSettingId(type);
    equipment[type.key] = id in values ? values[id] : type.defaultEnabled !== false;
  });
  return {
    enabled: MEMS_READY_EQUIPMENT_MASTER_SETTING_ID in values
      ? values[MEMS_READY_EQUIPMENT_MASTER_SETTING_ID]
      : true,
    equipment
  };
}

/** บันทึกสวิตช์คิวแนะนำเครื่อง — RLS อนุญาตเฉพาะแอดมินหลัก */
async function saveReadyEquipmentSetting(id, enabled) {
  const allowedIds = new Set([
    MEMS_READY_EQUIPMENT_MASTER_SETTING_ID,
    ...MEMS_READY_EQUIPMENT_TYPES.map(memsReadyEquipmentSettingId)
  ]);
  if (!allowedIds.has(id)) throw new Error('ไม่พบการตั้งค่าที่ต้องการบันทึก');

  const { data: { session } } = await supabase.auth.getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบใหม่');
  const { data, error } = await supabase
    .from('app_settings')
    .upsert({
      id,
      bool_value: !!enabled,
      updated_at: new Date().toISOString(),
      updated_by: session.user.id
    }, { onConflict: 'id' })
    .select('bool_value')
    .single();
  if (error) throw error;
  return data.bool_value !== false;
}

/**
 * เครื่องพร้อมใช้ 5 ลำดับแรกของประเภทที่เลือก
 * - อยู่ในทะเบียนและสถานะ "ใช้งานได้"
 * - ไม่ได้ถูกยืม และยังไม่ถูกเตรียมไว้
 * - เรียงเครื่องที่มีประวัติคืนเก่าสุดก่อน; เครื่องที่ยังไม่มีประวัติเติมท้ายรายการ
 */
async function fetchReadyEquipmentRecommendations(type, limit = 5) {
  const def = memsReadyEquipmentDefinition(type);
  if (!def) return { enabled: false, items: [] };

  const settings = await fetchReadyEquipmentSettings();
  if (!settings.enabled || settings.equipment[def.key] === false) {
    return { enabled: false, items: [] };
  }

  const [assetResult, statuses, prepared] = await Promise.all([
    supabase.from('assets')
      .select('no, status, updated_at')
      .eq('type', def.registryType)
      .eq('status', 'ใช้งานได้'),
    fetchEquipmentStatus(),
    fetchPreparedList()
  ]);
  if (assetResult.error) throw assetResult.error;

  const statusByNo = new Map();
  statuses.forEach(status => {
    if (memsReadyEquipmentTypeKey(status.equipment) !== def.key) return;
    const no = normalizeMachineNo(status.number);
    if (no) statusByNo.set(no, status);
  });

  const preparedNos = new Set(prepared
    .filter(item => memsReadyEquipmentTypeKey(item.equipment) === def.key)
    .map(item => normalizeMachineNo(item.number))
    .filter(Boolean));

  const now = Date.now();
  const seen = new Set();
  const items = (assetResult.data || []).flatMap(asset => {
    const number = normalizeMachineNo(asset.no);
    if (!number || seen.has(number) || preparedNos.has(number)) return [];
    seen.add(number);
    const status = statusByNo.get(number);
    if (status && (status.isBorrowed || status.isReturnPending)) return [];
    const returnedAt = status && status.lastUpdate ? status.lastUpdate : null;
    const returnedMs = returnedAt ? Date.parse(returnedAt) : NaN;
    return [{
      number,
      returnedAt,
      daysAtCenter: Number.isFinite(returnedMs) ? Math.max(0, Math.floor((now - returnedMs) / 86400000)) : null
    }];
  });

  items.sort((a, b) => {
    const aTime = a.returnedAt ? Date.parse(a.returnedAt) : Number.POSITIVE_INFINITY;
    const bTime = b.returnedAt ? Date.parse(b.returnedAt) : Number.POSITIVE_INFINITY;
    if (aTime !== bTime) return aTime - bTime;
    const an = Number(a.number), bn = Number(b.number);
    if (Number.isFinite(an) && Number.isFinite(bn)) return an - bn;
    return a.number.localeCompare(b.number, 'th', { numeric: true });
  });

  return { enabled: true, items: items.slice(0, Math.max(1, Math.min(Number(limit) || 5, 5))) };
}

/** วันที่/เวลาปัจจุบันตามเขตเวลาไทย (Asia/Bangkok) โดยไม่ขึ้นกับ timezone ของอุปกรณ์ผู้ใช้ */
function bkkDateStr(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
function bkkTimeStr(d) {
  return new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Bangkok', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' }).format(d);
}

/**
 * ดึงข้อมูลทั้งหมดแบบแบ่งหน้า — PostgREST จำกัดผลลัพธ์สูงสุด 1,000 แถวต่อครั้ง
 * ถ้าไม่แบ่งหน้า ข้อมูลจะถูกตัดเงียบๆ เมื่อประวัติเกิน 1,000 แถว
 * buildQuery: () => supabase.from(...).select(...).order(...)  (ต้อง order ให้คงที่)
 */
async function fetchAllPages(buildQuery, pageSize = 1000) {
  const all = [];
  for (let from = 0; ; from += pageSize) {
    const { data, error } = await buildQuery().range(from, from + pageSize - 1);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return all;
}

/**
 * สถานะล่าสุดของทุกเครื่อง (equipment_name + equipment_number) จาก view equipment_status
 * (คำนวณด้วย DISTINCT ON ฝั่ง Postgres — ไม่ต้องดึงประวัติทั้งตาราง)
 * เทียบเท่า getEquipmentStatus() ใน gas/Code.gs เดิม
 * lastUpdate เป็น ISO timestamp string (ไม่ใช่ dd/MM/yyyy แบบเดิม)
 */
async function fetchEquipmentStatus() {
  const rows = await fetchAllPages(() =>
    supabase.from('equipment_status')
      .select('equipment_name, equipment_number, ward, staff_name, action, recorded_at, is_borrowed, borrow_started_at, is_return_pending')
      .order('equipment_name').order('equipment_number'));
  return rows.map(mapEquipmentStatusRow);
}

function mapEquipmentStatusRow(r) {
  return {
    equipment: r.equipment_name,
    number: r.equipment_number,
    lastAction: r.action,
    ward: r.ward,
    borrowedBy: r.staff_name,
    lastUpdate: r.recorded_at,
    borrowStartedAt: r.borrow_started_at,
    isReturnPending: !!r.is_return_pending,
    isBorrowed: !!r.is_borrowed
  };
}

/** สถานะล่าสุดของเครื่องหนึ่งตัว ใช้สแกน QR คืนแล้วเลือกหน่วยงานเดิมอัตโนมัติ */
async function fetchEquipmentStatusForMachine(equipment, number) {
  const machineNo = normalizeMachineNo(number);
  if (!equipment || !machineNo) return null;
  const all = await fetchEquipmentStatus();
  return all.find(s => memsMachineKey(s.equipment,s.number) === memsMachineKey(equipment,machineNo)) || null;
}

/**
 * หมายเลขเครื่อง C2 ตามทะเบียนครุภัณฑ์ (ตาราง assets, type = 'C2') เรียงจากน้อยไปมาก
 * ใช้กำหนดว่าหน้าสถานะมีเครื่อง No. อะไรบ้าง/กี่เครื่อง — ถ้าโหลดไม่ได้หรือทะเบียนยังว่าง คืน [] (ผู้เรียกใช้ค่าเดิม 1-58 แทน)
 */
const C2_FALLBACK_COUNT = 58;
const ASSET_STATUS_WAITING_FOR_NUMBER = 'รอเลขครุภัณฑ์';
const ASSET_STATUS_NOT_READY = 'เครื่องยังไม่พร้อมใช้งาน';

// รายการสถานะนี้ใช้จอง/รัน No. ไว้ในทะเบียนเท่านั้น จึงต้องไม่ปรากฏหรือนับรวมบน Dashboard
function isAssetHiddenFromDashboard(status) {
  return String(status || '').trim() === ASSET_STATUS_NOT_READY;
}

async function fetchC2AssetNumbers() {
  try {
    const { data, error } = await supabase.from('assets').select('no, status').eq('type', 'C2');
    if (error) throw error;
    return sortMachineNumbers((data || [])
      .filter(a => !isAssetHiddenFromDashboard(a.status))
      .map(a => a.no));
  } catch (e) {
    return [];
  }
}

// ทำเลขเครื่องให้อยู่รูปเดียวกัน (" 01", "1.0" → "1") — คืน '' ถ้าว่าง
function normalizeMachineNo(v) {
  if (v === null || v === undefined) return '';
  const s = String(v).trim();
  if (!s) return '';
  const n = Number(s);
  return Number.isInteger(n) ? String(n) : s;
}

// ตัดค่าว่าง/ซ้ำ แล้วเรียงเลขเครื่องแบบตัวเลข (เลขที่ไม่ใช่ตัวเลขไปต่อท้าย)
function sortMachineNumbers(list) {
  const set = new Set();
  list.forEach(v => {
    const k = normalizeMachineNo(v);
    if (k) set.add(k);
  });
  return [...set].sort((a, b) => {
    const na = Number(a), nb = Number(b);
    const ia = Number.isInteger(na), ib = Number.isInteger(nb);
    if (ia && ib) return na - nb;
    if (ia !== ib) return ia ? -1 : 1;
    return a.localeCompare(b);
  });
}

/**
 * ตรวจเลขเครื่องกับทะเบียนครุภัณฑ์ก่อนบันทึกยืม
 * คืน { missing: [...เลขที่ไม่มีในทะเบียน], unusable: [{ no, status }...เครื่องที่สถานะไม่ใช่ "ใช้งานได้"] }
 * ประเภทที่ไม่มีทะเบียนถือว่าไม่พบทุกหมายเลข; หากอ่านทะเบียนไม่ได้ให้ throw เพื่อหยุดบันทึก
 */
async function checkNumbersAgainstRegistry(type, nums) {
  const assets = await fetchRegistryEquipment();
  const matching = assets.filter(a => memsTypeKey(a.type) === memsTypeKey(type));
  const missing = [], unusable = [];
  nums.forEach(n => {
    const no = normalizeMachineNo(n);
    const rows = matching.filter(a => normalizeMachineNo(a.no) === no);
    if (!no || !rows.length) missing.push(no || '(ไม่มีหมายเลข)');
    else if (rows.length !== 1 || rows[0].status !== 'ใช้งานได้') unusable.push({ no, status: rows.length !== 1 ? 'ทะเบียนซ้ำ กรุณาตรวจสอบ' : rows[0].status });
  });
  return { missing, unusable };
}

/** สถานะเครื่อง C2 ทุกเครื่องตาม No. ในทะเบียนครุภัณฑ์ — เทียบเท่า getC2Status()/buildC2Units() เดิม */
async function fetchC2Status() {
  const [all, assetNos] = await Promise.all([fetchEquipmentStatus(), fetchC2AssetNumbers()]);
  const map = {};
  all.forEach(e => {
    if (!String(e.equipment).includes('C2')) return;
    const k = normalizeMachineNo(e.number);
    if (!k) return;
    map[k] = {
      number: k,
      isBorrowed: e.isBorrowed,
      isReturnPending: e.isReturnPending,
      ward: e.isBorrowed ? e.ward : '',
      borrowedBy: e.isBorrowed ? e.borrowedBy : '',
      lastUpdate: e.lastUpdate
    };
  });
  let numbers = assetNos;
  if (!numbers.length) {
    numbers = [];
    for (let i = 1; i <= C2_FALLBACK_COUNT; i++) numbers.push(String(i));
  }
  // เครื่องที่ยังถูกยืมอยู่แต่ไม่มีในทะเบียน ยังต้องแสดง เพื่อให้คืนเครื่องได้
  const extra = Object.values(map).filter(u => u.isBorrowed && !numbers.includes(u.number)).map(u => u.number);
  if (extra.length) numbers = sortMachineNumbers(numbers.concat(extra));
  return numbers.map(k => map[k] || { number: k, isBorrowed: false, ward: '', borrowedBy: '', lastUpdate: '' });
}

// Canonical department choices used by preparation and PM / acceptance.
const MEMS_WARDS = ['ER','อายุรกรรมหญิง (M.ญ)','EENT','ศัลยกรรมหญิง','ศัลยกรรมกระดูก','ศัลยกรรมชาย',
  'อายุรกรรมชาย (M.ช)','Semi ICU','ICU 100 ปี','กจ.3','กจ.2','TM','เด็กล่าง','PICU','เด็กบน',
  'ICU ญสส.','ห้องคลอด LR','หลังคลอด PP','ญสส.9','Premium ญสส.8','ญสส.7','ICU.S','ICU Neuro',
  'NICU','SNB','กจ.4','AIIR','สธ.7','สธ.6','ศูนย์เปล','เคมีบำบัด'];

/** Reuse saved preparation wards across pages, including completed preparations. */
async function fetchPreparationWards() {
  const rows = await fetchAllPages(() => supabase.from('prepare_records')
    .select('ward').order('id'));
  return [...new Set(rows.map(row => (row.ward || '').trim()).filter(Boolean))];
}

/** รายการเครื่องที่เตรียมไว้และยังไม่ถูกยืม — เทียบเท่า getPrepareList() เดิม */
async function fetchPreparedList() {
  const data = await fetchAllPages(() => supabase.from('prepare_records')
    .select('id, record_date, record_time, equipment_type, equipment_number, ward, prepared_by, recorded_at')
    .eq('status', 'เตรียม').order('recorded_at', { ascending: true }).order('id'));
  return (data || []).map(r => ({
    _rowIndex: r.id,
    date: r.record_date,
    time: r.record_time,
    equipment: r.equipment_type,
    number: r.equipment_number,
    ward: r.ward,
    preparedBy: r.prepared_by
  }));
}

/** บันทึกรายการยืม/คืน/Round/ย้ายวอร์ด ลง borrow_records — เทียบเท่า saveRecord() เดิม */
async function saveBorrowRecord(payload) {
  if (String(payload.action || '').includes('ย้าย')) {
    const profile = typeof memsLoadProfile === 'function' ? await memsLoadProfile() : null;
    if (typeof memsCanTransferWard !== 'function' || !memsCanTransferWard(profile)) {
      throw new Error('บัญชีนี้ไม่มีสิทธิ์ย้ายวอร์ดเครื่องมือ');
    }
  }
  const now = payload.timestamp ? new Date(payload.timestamp) : new Date();
  const row = {
    record_date: bkkDateStr(now),
    record_time: bkkTimeStr(now),
    shift: payload.shift || null,
    action: payload.action || '',
    equipment_name: payload.equipment || null,
    // เก็บเลขเครื่องรูปเดียวกันเสมอ ("054" → "54") ไม่งั้นระบบนับเป็นคนละเครื่อง
    equipment_number: payload.equipmentNumber != null ? (normalizeMachineNo(payload.equipmentNumber) || String(payload.equipmentNumber)) : null,
    ward: payload.ward || null,
    staff_name: payload.name || null,
    recorded_at: now.toISOString(),
    round_status: payload.roundStatus || null,
    note: payload.note || null
  };
  const { data, error } = await supabase.from('borrow_records').insert(row).select().single();
  if (error) throw error;

  notifyTelegram({ type: 'borrow_return', record: row }); // ไม่ await — ไม่บล็อคการบันทึกหลัก
  return { row: data.id, timestamp: row.recorded_at };
}

/** แปลง Date -> "d เดือน พ.ศ." (เทียบเท่า _fmtThaiDateTime() เดิม) */
function fmtThaiDate(d) {
  const months = ['ม.ค.','ก.พ.','มี.ค.','เม.ย.','พ.ค.','มิ.ย.','ก.ค.','ส.ค.','ก.ย.','ต.ค.','พ.ย.','ธ.ค.'];
  return d.getDate() + ' ' + months[d.getMonth()] + ' ' + (d.getFullYear() + 543);
}
function fmtThaiTime(d) {
  return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
}

/** ประวัติการเตรียมเครื่องทั้งหมด (รวมยืมแล้ว/ยกเลิก) ใหม่→เก่า — เทียบเท่า getPrepareHistory() เดิม */
async function fetchPrepareHistory() {
  const data = await fetchAllPages(() =>
    supabase.from('prepare_records').select('*').order('recorded_at', { ascending: false }).order('id', { ascending: false }));
  return data.map(r => {
    const d = new Date(r.recorded_at);
    return {
      _rowIndex: r.id,
      recordDate: r.record_date,
      date: fmtThaiDate(d),
      time: fmtThaiTime(d),
      equipment: r.equipment_type,
      number: r.equipment_number,
      ward: r.ward,
      preparedBy: r.prepared_by,
      timestamp: r.recorded_at,
      status: r.status
    };
  });
}

/** ประวัติการแก้ไขหน้างานทั้งหมด ใหม่→เก่า — เทียบเท่า getFixJobList() เดิม */
async function fetchFixJobList() {
  const data = await fetchAllPages(() =>
    supabase.from('fixjob_records').select('*').order('recorded_at', { ascending: false }).order('id', { ascending: false }));
  return data.map(r => {
    const d = new Date(r.recorded_at);
    return {
      _rowIndex: r.id,
      date: fmtThaiDate(d),
      time: fmtThaiTime(d),
      ward: r.ward,
      topic: r.topic,
      detail: r.detail,
      solution: r.solution,
      staff: r.staff,
      photos: r.photo_urls || []
    };
  });
}

/**
 * สมัครรับการเปลี่ยนแปลงข้อมูลแบบเรียลไทม์ (insert/update/delete) จากตารางที่ระบุ ผ่าน Supabase Realtime
 * เมื่อมีการเปลี่ยนแปลงจะเรียก callback (debounce ไว้กันเรียกถี่เกินไปเวลามีหลายแถวเปลี่ยนพร้อมกัน เช่น ยืม/คืนรัวๆ)
 * ต้องเปิด Realtime ให้ตารางนั้นในฝั่ง Supabase ก่อน (alter publication supabase_realtime add table ...)
 * คืนค่า RealtimeChannel — เรียก .unsubscribe() ตอนออกจากหน้าถ้าต้องการเลิกฟัง
 */
function subscribeRealtime(tables, callback, debounceMs = 500) {
  let timer = null;
  const trigger = () => {
    clearTimeout(timer);
    timer = setTimeout(callback, debounceMs);
  };
  const channel = supabase.channel('mems-realtime-' + tables.join('-'));
  tables.forEach(table => {
    channel.on('postgres_changes', { event: '*', schema: 'public', table }, trigger);
  });
  channel.subscribe();
  return channel;
}

/** เรียก Edge Function แจ้งเตือน Telegram — เทียบเท่า notifyBorrowReturn_()/sendAlertDigestManual() เดิม */
async function notifyTelegram(payload) {
  try {
    const res = await fetch(SUPABASE_URL + '/functions/v1/telegram-notify', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + SUPABASE_ANON_KEY,
        'apikey': SUPABASE_ANON_KEY
      },
      body: JSON.stringify(payload)
    });
    return await res.json();
  } catch (e) {
    return { ok: false, error: String(e) };
  }
}

// Exact aliases only: never collapse arbitrary punctuation or use substring matching.
function memsTypeKey(type) {
  const key = String(type || '').trim().replace(/\s+/g, ' ').toLowerCase();
  return ({ 'bird': 'brid เขียว', 'bird เขียว': 'brid เขียว', 'brid': 'brid เขียว', 'highflow': 'high flow', 'monnal t60': 'monnal t60' })[key] || key;
}
// PICU and เด็กล่าง share returns for all types; ER High Flow retains its exception.
function memsCanReturnEquipment(item, ward) {
  return !!(ward && item && item.isBorrowed &&
    (item.ward === ward ||
      (['PICU', 'เด็กล่าง'].includes(item.ward) && ['PICU', 'เด็กล่าง'].includes(ward)) ||
      (item.ward === 'ER' && memsTypeKey(item.equipment) === 'high flow')));
}
function memsMachineKey(type, number) { return JSON.stringify([memsTypeKey(type), normalizeMachineNo(number)]); }
function memsAssetQrReference(params) {
  const type = (params.get('type') || '').trim();
  const no = params.get('no') || '';
  if (params.has('type') || params.has('no')) {
    return type && /^-?[0-9]{1,10}$/.test(no) && Number(no) >= -2147483648 && Number(no) <= 2147483647 ? { type, no: Number(no) } : '';
  }
  const id = params.get('asset') || params.get('a') || '';
  return /^[0-9]+$/.test(id) ? id : '';
}
function memsReadAssetQr(raw, allowBareId = true) {
  const value = String(raw || '').trim();
  const prefixed = value.match(/^MEMS(?:-QR)?:\s*(\d+)$/i);
  if (prefixed) return prefixed[1];
  if (allowBareId && /^\d+$/.test(value)) return value;
  try {
    return memsAssetQrReference(new URL(value, window.location.href).searchParams);
  } catch {
    return '';
  }
}
async function memsResolveAssetQr(reference) {
  const byId = typeof reference === 'string';
  const { data, error } = await supabase.rpc('mems_resolve_asset_qr', {
    p_legacy_id: byId ? reference : null,
    p_type: byId ? null : reference.type,
    p_no: byId ? null : reference.no
  });
  if (error) throw error;
  if (!data?.length) throw new Error('ไม่พบเครื่องนี้ในทะเบียนครุภัณฑ์');
  const asset = data[0];
  if (!normalizeMachineNo(asset.no)) throw new Error('กรุณาเพิ่มหมายเลขในทะเบียนก่อน');
  return asset;
}
async function fetchRegistryEquipment(withReserve = false) {
  const columns = 'id,type,no,status,updated_at' + (withReserve ? ',is_center_reserve' : '');
  return fetchAllPages(() => supabase.from('assets').select(columns).order('id'));
}
async function fetchOtherEquipmentReturn(type, number) {
  const { data, error } = await supabase.rpc('mems_lookup_other_return', {
    p_type: type, p_number: normalizeMachineNo(number)
  });
  if (error) throw error;
  return data?.[0] || null;
}
async function saveEquipmentBatch(mode, items, ward, name, options = {}) {
  const payload = { mode, items: items.map(i => ({ equipment: i.equipment, number: normalizeMachineNo(i.number ?? i.equipmentNumber),
      ...(mode === 'return' && i.returnFromRecordId ? { returnFromRecordId: i.returnFromRecordId } : {}) })),
    ward, name, shift: options.shift || null, timestamp: options.timestamp || null, unreturned: options.unreturned || [] };
  const { data, error } = await supabase.rpc('mems_equipment_batch', { request_id: options.requestId, payload });
  if (error) throw error;
  if (!Array.isArray(data) || data.length !== items.length || data.some(r => !r.id)) throw new Error('ยังยืนยันการบันทึกไม่ได้ กรุณาลองซ้ำ');
  if(mode!=='prepare') items.forEach((item,index)=>{const now=new Date(options.timestamp||Date.now());notifyTelegram({type:'borrow_return',record:{id:data[index].id,action:mode==='return'?'🟥 คืน':'🟩 ยืม',equipment_name:item.equipment,equipment_number:normalizeMachineNo(item.number??item.equipmentNumber),ward,staff_name:name,shift:options.shift,recorded_at:now.toISOString(),record_date:bkkDateStr(now),record_time:bkkTimeStr(now)}});});
  return data;
}

function memsEscapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}

/** Pending physical receipts, oldest first. No Telegram notification is sent for inspection. */
async function fetchPendingEquipmentReturns() {
  return fetchAllPages(() => supabase.from('equipment_return_checks')
    .select('return_id,record:borrow_records!return_id(equipment_name,equipment_number,ward,staff_name,recorded_at)')
    .is('confirmed_at', null).order('return_id'));
}
async function confirmEquipmentReturn(returnId, name) {
  const { error } = await supabase.rpc('mems_confirm_equipment_return', { p_return_id: returnId, p_name: name });
  if (error) throw error;
}

async function fetchReturnReceiptEnabled() {
 const { data,error }=await supabase.from('app_settings').select('bool_value').eq('id','return_receipt_enabled').limit(1);
 if(error) throw error;
 return !data?.length || data[0].bool_value !== false;
}
async function saveReturnReceiptEnabled(enabled) {
 const {data:{session}}=await supabase.auth.getSession();
 if(!session) throw new Error('กรุณาเข้าสู่ระบบใหม่');
 const {data,error}=await supabase.from('app_settings').upsert({id:'return_receipt_enabled',bool_value:!!enabled,updated_at:new Date().toISOString(),updated_by:session.user.id},{onConflict:'id'}).select('bool_value').single();
 if(error) throw error;
 return data.bool_value !== false;
}
