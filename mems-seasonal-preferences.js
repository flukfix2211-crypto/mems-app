const MEMS_SEASONAL_OPTIONS = [
  { key: 'christmas', name: 'คริสต์มาส', dates: '8–26 ธันวาคม' },
  { key: 'new-year', name: 'ปีใหม่', dates: '27 ธันวาคม – 5 มกราคม' },
  { key: 'lunar-new-year', name: 'ตรุษจีน', dates: 'วันตรุษจีนและอีก 2 วันถัดมา (ปฏิทินถึง พ.ศ. 2577)' },
  { key: 'valentine', name: 'วาเลนไทน์', dates: '12–15 กุมภาพันธ์' },
  { key: 'songkran', name: 'สงกรานต์', dates: '11–16 เมษายน' },
  { key: 'halloween', name: 'ฮาโลวีน', dates: '29–31 ตุลาคม' },
  { key: 'loy-krathong', name: 'ลอยกระทง', dates: 'วันลอยกระทงและวันก่อนหน้า (ปฏิทินถึง พ.ศ. 2570)' }
];

function memsSeasonalSettingId(key) {
  return 'home_seasonal_theme_' + key.replaceAll('-', '_');
}

async function fetchMemsSeasonalPreferences() {
  const ids = MEMS_SEASONAL_OPTIONS.map(({key}) => memsSeasonalSettingId(key));
  const {data, error} = await supabase.from('app_settings').select('id, bool_value').in('id', ids);
  if (error) throw error;
  const values = new Map((data ?? []).map(row => [row.id, row.bool_value]));
  return Object.fromEntries(MEMS_SEASONAL_OPTIONS.map(({key}) => [key, values.get(memsSeasonalSettingId(key)) !== false]));
}

async function saveMemsSeasonalPreference(key, enabled) {
  if (!MEMS_SEASONAL_OPTIONS.some(option => option.key === key)) throw new Error('ไม่พบธีมนี้');
  const {data: {session}} = await supabase.auth.getSession();
  if (!session) throw new Error('กรุณาเข้าสู่ระบบใหม่');
  // The database's existing app_settings policies restrict this write to active super admins.
  const {data, error} = await supabase.from('app_settings').upsert({
    id: memsSeasonalSettingId(key), bool_value: enabled === true,
    updated_at: new Date().toISOString(), updated_by: session.user.id
  }, {onConflict: 'id'}).select('bool_value').single();
  if (error) throw error;
  return data.bool_value === true;
}
