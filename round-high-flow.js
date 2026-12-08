/* Read-only High Flow sightings, using the same rules as the Round sync worker. */
(function(root) {
  const WARDS = {
    'er': 'ER', 'eent': 'EENT', 'icu100': 'ICU 100 ปี', 'icu 100 ปี': 'ICU 100 ปี',
    'med ญ': 'อายุรกรรมหญิง (M.ญ)', 'med ชาย': 'อายุรกรรมชาย (M.ช)',
    'อายุรกรรมหญิง (m.ญ)': 'อายุรกรรมหญิง (M.ญ)', 'อายุรกรรมชาย (m.ช)': 'อายุรกรรมชาย (M.ช)',
    'ศัลย์ ชาย': 'ศัลยกรรมชาย', 'ศัลย์ หญิง': 'ศัลยกรรมหญิง',
    'ศัลยกรรมชาย': 'ศัลยกรรมชาย', 'ศัลยกรรมหญิง': 'ศัลยกรรมหญิง',
    'ศัลยกรรมกระดูก': 'ศัลยกรรมกระดูก', 'semi icu': 'Semi ICU', 'picu': 'PICU',
    'ดล': 'เด็กล่าง', 'เด็กล่าง': 'เด็กล่าง', 'เด็กบน': 'เด็กบน', 'tm': 'TM',
    'กจ2': 'กจ.2', 'กจ3': 'กจ.3', 'กจ4': 'กจ.4',
    'กจ.2': 'กจ.2', 'กจ.3': 'กจ.3', 'กจ.4': 'กจ.4',
    'icu neuro': 'ICU Neuro', 'icu ญสส.': 'ICU ญสส.', 'icu.s': 'ICU.S',
    'nicu': 'NICU', 'snb': 'SNB', 'aiir': 'AIIR',
  };
  const wardKey = (value) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
  function bangkokDay(date) {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  }
  function dayBefore(today, days) {
    return new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
  }

  function highFlowObservations(rows, now = new Date()) {
    const today = bangkokDay(now), since = dayBefore(today, 7);
    const wardLatest = new Map ();
    const latest = new Map ();
    const ambiguous = new Set ();
    for (const row of rows) {
      const date = String(row.round_date ?? '');
      const ward = WARDS[wardKey(row.ward)];
      const at = Date.parse(String(row.recorded_at ?? ''));
      if (!ward || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < since || date > today ||
          !Number.isFinite(at) || at > now.getTime() || bangkokDay(new Date(at)) < date) continue;
      if (!wardLatest.has(ward) || date > wardLatest.get(ward)) wardLatest.set(ward, date);
      if (!/^high\s*flow$/i.test(String(row.vent_type ?? '').trim())) continue;
      // Accept known label formats only; never take an arbitrary first number from a serial/model.
      const match = String(row.machine_no ?? '').trim().match(/^(?:(?:no\.?|high\s*flow|hf)[\s:.-]*)?0*(\d+)$/i);
      if (!match || !row.id) continue;
      const number = String(Number(match[1]));
      const previous = latest.get(number);
      if (previous && String(previous.round_date) > date) continue;
      if (previous && previous.round_date === date && Number(previous.at) > at) continue;
      if (previous && previous.round_date === date && Number(previous.at) === at && previous.ward !== ward) {
        ambiguous.add(number); continue;
      }
      if (!previous || previous.round_date !== date || Number(previous.at) !== at) ambiguous.delete(number);
      latest.set(number, { source_id: String(row.id), number, ward, round_date: date, observed_at: new Date(at).toISOString(), at });
    }
    return [...latest.values()].filter(row => !ambiguous.has(String(row.number)) &&
      row.ward !== 'ER' && row.round_date === wardLatest.get(String(row.ward)))
      .map(({ at: _at, ...row }) => row);
  }


  root.memsHighFlowRoundObservations = highFlowObservations;
})(globalThis);
