"use strict";

function calibrationProgress(record) {
  const sheets = record?.measurements;
  if (!record?.method || !Array.isArray(sheets) || !sheets.length) return false;
  let measured = false;
  for (const [index, sheet] of sheets.entries()) {
    if (!Array.isArray(sheet?.rows)) return false;
    if (sheet.not_measured === true && !sheet.rows.length) continue;
    if (!sheet.rows.length) return false;
    // The Infusion Pump flow-rate history requires three actual test points.
    // Volume may be explicitly omitted, and other methods keep their own row counts.
    if (record.method === "infusion" && index === 0 &&
        new Set(sheet.rows.map(row => Array.isArray(row) ? row[0] : null)).size < 3) return false;
    for (const row of sheet.rows) {
      if (!Array.isArray(row) || row.length !== 8) return false;
      const [point, nominal, s1, m1, s2, m2, s3, m3] = row;
      if (![point, nominal].every(Number.isFinite)) return false;
      const infusion = record.method === "infusion" && [s1,s2].every(Number.isFinite)
        && [m1,m2,s3,m3].every(value => value === null);
      const std = [s1,s2,s3];
      const uuc = [m1,m2,m3].every(Number.isFinite) &&
        (std.every(Number.isFinite) || (!["general","ambient"].includes(record.method) && std.every(value => value === null)));
      if (!infusion && !uuc) return false;
      measured = true;
    }
  }
  return measured;
}

if (typeof module !== "undefined") module.exports = { calibrationProgress };
