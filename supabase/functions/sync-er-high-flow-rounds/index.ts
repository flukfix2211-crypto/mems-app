import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2.95.0";

// Same public, read-only source already used by dashboard.html. Never accept a caller URL or rows.
const ROUND_URL = 'https://xbwrawrdnygcfctnxezq.supabase.co/rest/v1/ventilator_rounds';
const ROUND_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Inhid3Jhd3JkbnlnY2ZjdG54ZXpxIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODk5NzE3MzUsImV4cCI6MjEwNTU0NzczNX0.CgPsQ19JBw-4QzwWiuCxYB3p0mmlPsF2CxA7rmJDKdA';
const WARDS: Record<string, string> = {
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
const wardKey = (value: unknown) => String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ');
function bangkokDay(date: Date) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
}
function dayBefore(today: string, days: number) {
  return new Date(Date.parse(today + 'T00:00:00Z') - days * 86400000).toISOString().slice(0, 10);
}

function highFlowObservations(rows: Record<string, unknown>[], now = new Date()) {
  const today = bangkokDay(now), since = dayBefore(today, 7);
  const wardLatest = new Map<string, string>();
  const latest = new Map<string, Record<string, unknown>>();
  const ambiguous = new Set<string>();
  for (const row of rows) {
    const date = String(row.round_date ?? '');
    const ward = WARDS[wardKey(row.ward)];
    const at = Date.parse(String(row.recorded_at ?? ''));
    if (!ward || !/^\d{4}-\d{2}-\d{2}$/.test(date) || date < since || date > today ||
        !Number.isFinite(at) || at > now.getTime() || bangkokDay(new Date(at)) < date) continue;
    if (!wardLatest.has(ward) || date > wardLatest.get(ward)!) wardLatest.set(ward, date);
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

async function fetchRoundRows(now = new Date()) {
  const rows: Record<string, unknown>[] = [];
  const since = dayBefore(bangkokDay(now), 7);
  for (let offset = 0; offset < 20000; offset += 1000) {
    const url = new URL(ROUND_URL);
    url.search = new URLSearchParams({ select: 'id,recorded_at,round_date,ward,vent_type,machine_no',
      round_date: 'gte.' + since, order: 'recorded_at.asc,id.asc', limit: '1000', offset: String(offset) }).toString();
    const response = await fetch(url, { headers: { apikey: ROUND_KEY, Authorization: 'Bearer ' + ROUND_KEY }, signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error('Round source HTTP ' + response.status);
    const page = await response.json();
    if (!Array.isArray(page)) throw new Error('Invalid Round response');
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
  throw new Error('Round source exceeds scan limit; no transfers applied');
}

Deno.serve(async request => {
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
    status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
  });
  if (request.method !== 'POST') return json({ error: 'Method not allowed' }, 405);
  const token = request.headers.get('x-mems-round-sync-key');
  if (!token) return json({ error: 'Unauthorized' }, 401);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const auth = await db.rpc('mems_authorize_round_sync', { p_token: token });
  if (auth.error || auth.data !== true) return json({ error: 'Unauthorized' }, 401);
  try {
    const observations = highFlowObservations(await fetchRoundRows());
    const { data, error } = await db.rpc('mems_apply_er_high_flow_rounds', { p_rows: observations });
    if (error) throw error;
    return json({ ok: true, observations: observations.length, transferred: data });
  } catch (error) {
    console.error('High Flow Round sync failed', error instanceof Error ? error.message : 'database/source error');
    return json({ error: 'Round synchronization failed; retry on next schedule' }, 502);
  }
});
