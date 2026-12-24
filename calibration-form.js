"use strict";

const devices = {
  general: [{ title: "อุณหภูมิ", unit: "°C" }],
  refrig: [{ title: "อุณหภูมิ", unit: "°C" }],
  infusion: [
    { title: "อัตราการไหล · Flow Rate", unit: "mL/h" },
    { title: "ปริมาตร · Volume", unit: "mL" }
  ]
};
const device = document.querySelector("#device");
for (const type of [...additionalCalibrationTypes, ...legacyCalibrationTypes]) {
  devices[type.method] = type.fields;
  const option = new Option(type.name, type.method);
  if (type.legacy) option.hidden = true;
  device.add(option);
}
const sheets = document.querySelector("#sheets");
const budgets = document.querySelector("#budgets");
const status = document.querySelector("#status");
const rowsByDevice = new Map();
const calibrationAutofillPreferences = { standard: false, device: false };
const columns = ["จุดทดสอบ", "ค่า STD", "มาตรฐาน รอบ 1", "เครื่อง รอบ 1", "มาตรฐาน รอบ 2", "เครื่อง รอบ 2", "มาตรฐาน รอบ 3", "เครื่อง รอบ 3"];
const outputs = ["standard", "mean", "error", "sd", "uca", "expanded"];
// STD setpoints for systolic, diastolic, and pulse rate in NIBP workbook 137309.
const nibpSetpoints = [[60, 120, 200], [30, 80, 150], [120, 80, 60]];
const fixedSetpoints = {
  nibp: nibpSetpoints,
  "digital-bp": [nibpSetpoints[0], nibpSetpoints[1], null, nibpSetpoints[2], null]
};
const usesNibpWorkbook = (method, sheetIndex) => Boolean(fixedSetpoints[method]?.[sheetIndex]);
// Numeric test points from ฟอร์มทดสอบ69. Null leaves the sheet manual.
const calibrationPresets = {
  "manual-bp": [[0, 50, 100, 150, 200, 250]],
  "flowmeter": [[2, 4, 6, 10]],
  "refrig": [[4]],
  "weight-adult": [[0, 20, 40, 60, 80]],
  "weight-neo": [[0, 1000, 2000, 3000, 4000, 5000, 8000]],
  "centrifuge": [[1500, 3000, 4000, 5000], [180, 300, 420]],
  "hematocrit": [[12000], [180, 300, 420]],
  "rotator": [null, [180, 300, 420]],
  "serofuge": [[3000], [180, 300, 420]],
  "alarm": [[180, 300, 420]],
  "syringe": [[5, 20, 50], [5, 10, 20]],
  "defibrillator": [[10, 20, 50, 100, 200, 300, 360], [30, 60, 120], [98, 94, 90]],
  "analytical-balance": [[0, 5, 10, 20, 40, 50, 100, 150, 200]],
  "patient-thermometer": [[37]],
  "water-bath": [[37]],
  "dry-bath": [[37]],
  ekg: [null, [30, 60, 120], [25, 50]],
  "infant-incubator": [[33, 35], [35, 37], [60, 80]],
  "infant-warmer": [[33, 35, 37]],
  "patient-monitor": [null, null, null, [30, 60, 120], [98, 94, 90]],
  "pulse-oxymeter": [[98, 94, 90], [160, 120, 80]],
  doptone: [[60, 120, 180, 210]],
  "fetal-monitor": [[60, 120, 180, 210]],
  amalgamator: [[4500]],
  traction: [[20, 30, 40, 50]]
};
const alternateEnergy = [10, 20, 50, 100, 150, 200, 270];
// Custom points are appended after the preset, so only the leading rows need to match.
function matchesSettings(rows, points) {
  return Boolean(points) && points.length <= rows.length &&
    points.every((point, i) => rows[i][1] === String(point));
}

const formatter = new Intl.NumberFormat("en-US", { maximumFractionDigits: 4 });
const escapeValue = value => String(value).replace(/[&"<>]/g, char => ({
  "&": "&amp;", '"': "&quot;", "<": "&lt;", ">": "&gt;"
}[char]));
const numeric = value => value === "" ? null : Number(value);

function render() {
  const state = rowsByDevice.get(device.value);
  const digital = device.value === "digital-bp";
  const nibp = device.value === "nibp";
  const infusion = device.value === "infusion";
  document.querySelector("#calStandardsHint").textContent = infusion
    ? "กรอก UUC setting และ Standard Reading 2 ครั้งต่อจุด ตามแบบ Infusion Analyzer"
    : nibp
    ? "ค่า STD กำหนดไว้ตามแบบสอบเทียบ NIBP กรอกเฉพาะค่าที่เครื่องอ่านทั้ง 3 รอบ"
    : digital
    ? "ค่า STD ของความดันตัวบน ตัวล่าง และชีพจรกำหนดไว้แล้ว หากวัดความดันเฉลี่ยหรือ SpO₂ ให้กรอกค่า STD และค่าที่เครื่องอ่าน 3 รอบ"
    : "กรอกค่าที่วัดแต่ละรอบ หรือเปิดการกรอกตามช่องแรกจากตั้งค่าการกรอก";
  const entryColumns = infusion
    ? [{ label: "จุดทดสอบ", index: 0 }, { label: "UUC setting", index: 1 },
      { label: "STD Reading 1", index: 2 }, { label: "STD Reading 2", index: 4 }]
    : digital || nibp
    ? [{ label: "จุดทดสอบ", index: 0 }, { label: "ค่า STD", index: 1 }, { label: "เครื่อง รอบ 1", index: 3 },
      { label: "เครื่อง รอบ 2", index: 5 }, { label: "เครื่อง รอบ 3", index: 7 }]
    : columns.map((label, index) => ({ label, index }));
  const outputColumns = device.value.startsWith("x-ray") ? [...outputs, "cv"] : infusion ? [...outputs, "errorPercent"] : outputs;
  const resultLabels = ["Setting", "Mean", "Error", "SD", "uc", "Ureport"];
  if (outputColumns.includes("errorPercent")) resultLabels.push("Error (%)");
  if (outputColumns.includes("cv")) resultLabels.push("CV (%)");
  document.querySelector("#calEntryNotice").textContent = "";
  const jump = document.querySelector("#calJump");
  jump.hidden = state.length < 2;
  jump.replaceChildren(new Option("ไปยังพารามิเตอร์", ""),
    ...devices[device.value].map((field, i) => new Option(field.title, String(i))));
  sheets.dataset.layout = infusion ? "infusion" : digital || nibp ? "pressure" : "standard";
  document.querySelector("#calManualRule").hidden = infusion || nibp;
  const tableHeader = '<tr>' + (infusion
    ? '<th scope="col" rowspan="2">จุดทดสอบ</th><th scope="col" rowspan="2">UUC setting</th><th scope="colgroup" colspan="2">Standard Reading</th>'
    : '<th scope="col" rowspan="2">จุดทดสอบ</th><th scope="col" rowspan="2">ค่า STD</th>' +
      (digital || nibp ? [1, 2, 3].map(round => '<th scope="col" rowspan="2">เครื่อง รอบ ' + round + '</th>').join("")
        : [1, 2, 3].map(round => '<th scope="colgroup" colspan="2">รอบที่ ' + round + '</th>').join(""))) +
    '<th scope="colgroup" colspan="' + outputColumns.length + '">ผลคำนวณ</th>';
  const resultHeader = '<tr>' +
    (infusion ? ["ครั้งที่ 1", "ครั้งที่ 2"] : digital || nibp ? [] : ["มาตรฐาน", "เครื่อง", "มาตรฐาน", "เครื่อง", "มาตรฐาน", "เครื่อง"])
      .concat(resultLabels)
      .map(label => '<th scope="col">' + label + '</th>').join("") + '</tr>';
  sheets.innerHTML = devices[device.value].map((config, i) => {
    const { rows, unit } = state[i];
    const energy = device.value === "defibrillator" && i === 0;
    const alternate = energy && matchesSettings(rows, alternateEnergy);
    const preset = alternate || matchesSettings(rows, calibrationPresets[device.value]?.[i]);
    const points = alternate ? alternateEnergy
      : fixedSetpoints[device.value]?.[i] ?? calibrationPresets[device.value]?.[i];
    const lockedCount = matchesSettings(rows, points) ? points.length : 0;
    const removable = rows.length > lockedCount;
    const switchEnergy = energy && preset
      ? '<button type="button" data-energy>เปลี่ยนชุดเป็น ' + (alternate ? 360 : 270) + ' J</button>' : "";
    const body = rows.map((row, index) => {
      const fixed = index < lockedCount;
      const cells = entryColumns.map(({ label, index: col }) =>
        '<td data-label="' + label + '"><input type="number" inputmode="decimal" step="any" placeholder="—" aria-label="' +
        label + ' จุดที่ ' + (index + 1) + '" data-col="' + col + '" value="' +
        escapeValue(row[col]) + '"' + (col === 0 || (fixed && col === 1) ? ' readonly tabindex="-1"' : "") + '></td>').join("");
      return '<tr data-row="' + index + '">' + cells +
        outputColumns.map((key, j) => '<td class="calc" data-label="' + resultLabels[j] + '" data-output="' + key + '">—</td>').join("") +
        (!removable ? "" : fixed ? '<td class="no-remove"></td>' : '<td><button type="button" class="remove" data-remove="' + index +
        '" aria-label="ลบจุดที่ ' + (index + 1) + '">×</button></td>') + '</tr>';
    }).join("");
    return '<section class="sheet" data-sheet="' + i + '"' + (lockedCount ? ' data-preset' : '') + '><div class="section-head"><h3>' +
      config.title + (config.optional ? ' (ไม่บังคับ)' : '') + '</h3>' + switchEnergy + '<label class="unit">หน่วย <input data-unit maxlength="12" value="' +
      escapeValue(unit) + '"></label></div><div class="scroll"><table aria-label="' +
      config.title + '"><thead>' + (preset ? tableHeader.replace("ค่า STD", "UUC Setting") : tableHeader) + (removable ? '<th scope="col" rowspan="2">ลบ</th>' : "") +
      '</tr>' + resultHeader + '</thead><tbody>' + body + '</tbody></table></div>' +
      '<button type="button" class="add" data-add>+ เพิ่มค่าเอง</button></section>';
  }).join("");

  const manualBudgets = devices[device.value].map((config, i) =>
    infusion || usesNibpWorkbook(device.value, i) ? "" :
    '<section class="sheet"><h3>' + config.title + '</h3><div class="fields">' +
    state[i].budget.map((value, j) => '<label>UCB' + (j + 1) +
    '<input type="number" step="any" data-budget="' + i + '" data-item="' + j +
      '" value="' + escapeValue(value) + '"></label>').join("") + '</div></section>').join("");
  budgets.innerHTML = (infusion || nibp || digital
    ? '<p class="hint">Ureport คำนวณอัตโนมัติตามสูตรใน Excel สำหรับพารามิเตอร์ที่กำหนดไว้</p>' : "") +
    (manualBudgets ? '<p>เว้นช่อง UCB บางช่องหรือทั้งหมดแล้วบันทึกได้ ระบบจะแสดง U (k = 2) เมื่อกรอกครบ 4 ค่า หากค่าใดเป็นศูนย์ให้ใส่ 0</p>' + manualBudgets : "");

  const rules = {
    "mean-std": "ค่าเฉลี่ยมาตรฐาน − ค่าเฉลี่ยเครื่อง",
    nominal: "ค่า STD − ค่าเฉลี่ยเครื่อง",
    reverse: "ค่าเฉลี่ยเครื่อง − Standard",
    standard: "Standard − ค่าเฉลี่ยเครื่อง",
    "mean-nominal": "ค่าเฉลี่ยเครื่อง − ค่า STD",
    "xray-percent": "((ค่า setting − ค่าอ่านเฉลี่ย) ÷ ค่า setting) × 100 · % error"
  };
  const source = [...additionalCalibrationTypes, ...legacyCalibrationTypes].find(type => type.method === device.value)?.source;
  document.querySelector("#rule").textContent = "Error = " + rules[calibrationErrorRule(device.value)] +
    (source ? " · Query " + source : "") +
    (infusion ? " · Infusion: Error = ค่าเฉลี่ย Standard Reading − UUC setting; ใช้ 2 รอบ" :
      nibp ? " · NIBP: Error = ค่าเฉลี่ยเครื่อง − STD setting; uncertainty ใช้ CMC และ repeatability จาก Excel" :
      digital ? " · ความดันตัวบน ตัวล่าง และชีพจรคำนวณ uncertainty จาก CMC และ repeatability ตาม Excel" :
      " · Standard ใช้ค่าเฉลี่ยมาตรฐานเมื่อมากกว่า 0 และใช้ค่า STD ในกรณีอื่น");
  state.forEach((_, index) => updateSheet(index));
}

function updateSheet(index) {
  const { rows, budget } = rowsByDevice.get(device.value)[index];
  const infusion = device.value === "infusion";
  const table = sheets.querySelector('[data-sheet="' + index + '"]');
  const xray = device.value.startsWith("x-ray");
  const rowMeans = rows.map(row => {
    const readings = [numeric(row[3]), numeric(row[5]), numeric(row[7])];
    return readings.every(Number.isFinite) ? readings.reduce((sum, value) => sum + value, 0) / readings.length : null;
  });
  const cv = xray && rowMeans.every(Number.isFinite) ? calculateCoefficientVariation(rowMeans) : null;
  rows.forEach((row, rowIndex) => {
    const [, nominal, s1, m1, s2, m2, s3, m3] = row.map(numeric);
    const results = infusion ? calculateInfusionPoint({ nominal, standardReadings: [s1, s2] })
      : usesNibpWorkbook(device.value, index) ? calculateNibpPoint({ nominal, measuredReadings: [m1, m2, m3],
        pulseRate: devices[device.value][index].unit === "bpm" })
      : calculatePoint({
      nominal, standardReadings: [s1, s2, s3], measuredReadings: [m1, m2, m3],
      budget: budget.map(numeric), errorRule: calibrationErrorRule(device.value, index)
    });
    const tr = table.querySelector('[data-row="' + rowIndex + '"]');
    tr.querySelectorAll("[data-output]").forEach(cell => {
      const key = cell.dataset.output;
      const value = key === "cv" ? (rowIndex === 0 ? cv : null) : results[key];
      cell.textContent = Number.isFinite(value)
        ? formatter.format(Math.abs(value) < 0.00005 ? 0 : value) : "—";
    });
  });
}

// Navigation only. Keep using the same cells and their existing input handlers.
const entrySelector = "[data-col]:not([readonly]):not([disabled])";
let lastEntry;
sheets.addEventListener("focusin", event => {
  if (event.target.matches(entrySelector)) lastEntry = event.target;
});
function focusEntry(field) {
  if (!field) return;
  field.focus({ preventScroll: true });
  field.scrollIntoView({ block: "center", inline: "nearest" });
}
document.querySelector("#calStartEntry").addEventListener("click", () => {
  focusEntry(sheets.querySelector(entrySelector));
});
document.querySelector("#calJump").addEventListener("change", event => {
  const index = event.target.value;
  if (index === "") return;
  const entries = [...sheets.children[Number(index)].querySelectorAll(entrySelector)];
  focusEntry(entries.find(input => input.value === "") || entries[0]);
  event.target.value = "";
});
document.querySelector("#calNextBlank").addEventListener("click", () => {
  const entries = [...sheets.querySelectorAll(entrySelector)];
  const start = entries.indexOf(lastEntry) + 1;
  const next = entries.slice(start).concat(entries.slice(0, start)).find(input => input.value === "");
  if (next) focusEntry(next);
  document.querySelector("#calEntryNotice").textContent = next ? "" : "ไม่พบช่องว่างในตารางวัด";
});

device.addEventListener("change", () => {
  if (!rowsByDevice.has(device.value)) rowsByDevice.set(device.value, stateFor());
  render();
  status.textContent = "เปลี่ยนประเภทเครื่องมือแล้ว";
});

sheets.addEventListener("input", event => {
  document.querySelector("#calEntryNotice").textContent = "";
  const input = event.target;
  const index = Number(input.closest("[data-sheet]").dataset.sheet);
  const state = rowsByDevice.get(device.value)[index];
  if (input.hasAttribute("data-unit")) {
    state.unit = input.value;
    return;
  }
  const row = Number(input.closest("[data-row]").dataset.row);
  const column = Number(input.dataset.col);
  const changed = memsCalibrationAutofill.apply(state.rows[row], column, input.value,
    calibrationAutofillPreferences, device.value, state.standardAuto[row]);
  for (const target of changed) {
    const field = sheets.querySelector('[data-sheet="' + index + '"] [data-row="' + row + '"] [data-col="' + target + '"]');
    if (field) field.value = state.rows[row][target];
  }
  updateSheet(index);
});

sheets.addEventListener("keydown", event => {
  const editable = entrySelector;
  const input = event.target;
  if (!input.matches(editable) || event.isComposing || event.altKey ||
    event.ctrlKey || event.metaKey || event.shiftKey) return;

  const { key } = event;
  const horizontal = key === "ArrowLeft" || key === "ArrowRight";
  const vertical = key === "ArrowUp" || key === "ArrowDown";
  if (horizontal || vertical) {
    event.preventDefault();
    const forward = key === "ArrowRight" || key === "ArrowDown";
    const sibling = forward ? "nextElementSibling" : "previousElementSibling";
    const adjacent = horizontal ? input.closest("td")[sibling] : input.closest("tr")[sibling];
    const destination = horizontal ? editable : editable + '[data-col="' + input.dataset.col + '"]';
    adjacent?.querySelector(destination)?.focus();
    return;
  }

  if (key !== "Enter") return;
  event.preventDefault();
  const sheet = event.target.closest("[data-sheet]");
  const inputs = Array.from(sheet.querySelectorAll("[data-col]:not([readonly])"));
  const next = inputs[inputs.indexOf(event.target) + 1];
  // Preset tables continue to the next parameter so Enter does not add an unwanted point.
  (next ?? (sheet.hasAttribute("data-preset") ? null : sheet.querySelector("[data-add]")) ??
    sheet.nextElementSibling?.querySelector("[data-col]:not([readonly])"))?.focus();
});

sheets.addEventListener("click", event => {
  const button = event.target.closest("button");
  if (!button) return;
  const index = Number(button.closest("[data-sheet]").dataset.sheet);
  const state = rowsByDevice.get(device.value)[index];
  const { rows, standardAuto } = state;
  if (button.hasAttribute("data-energy")) {
    if (rows.some(row => row.slice(2).some(value => value !== ""))) {
      alert("กรุณาล้างค่าที่วัดก่อนเปลี่ยนชุดพลังงาน");
      return;
    }
    const points = matchesSettings(rows, alternateEnergy) ? calibrationPresets.defibrillator[0] : alternateEnergy;
    const custom = rows.slice(points.length).map(row => row[1]);
    state.rows = [...points, ...custom].map((point, i) => blankMeasurementRow(i + 1, point));
    render();
    return;
  }
  if (button.hasAttribute("data-add")) {
    rows.push([String(rows.length + 1), ...Array(7).fill("")]);
    standardAuto.push(Array(3).fill(true));
    render();
    sheets.querySelector('[data-sheet="' + index + '"] tr:last-child [data-col="1"]').focus();
  } else {
    rows.splice(Number(button.dataset.remove), 1);
    standardAuto.splice(Number(button.dataset.remove), 1);
    rows.forEach((row, rowIndex) => { row[0] = String(rowIndex + 1); });
    if (!rows.length) {
      rows.push(blankMeasurementRow());
      standardAuto.push(Array(3).fill(true));
    }
    render();
    sheets.querySelector('[data-sheet="' + index + '"] [data-add]').focus();
  }
});

budgets.addEventListener("input", event => {
  const { budget, item } = event.target.dataset;
  rowsByDevice.get(device.value)[Number(budget)].budget[Number(item)] = event.target.value;
  updateSheet(Number(budget));
});


function blankMeasurementRow(point = 1, nominal = "") {
  return [String(point), String(nominal), ...Array(6).fill("")];
}

function stateFor() {
  return devices[device.value].map(({ unit }, index) => {
    const setpoints = fixedSetpoints[device.value]?.[index] ?? calibrationPresets[device.value]?.[index];
    const rows = setpoints
      ? setpoints.map((nominal, point) => blankMeasurementRow(point + 1, nominal))
      : [blankMeasurementRow()];
    return {
      unit, rows, standardAuto: rows.map(() => Array(3).fill(true)),
      budget: Array(4).fill(device.value === "infusion" || usesNibpWorkbook(device.value, index) ? "0" : "")
    };
  });
}

function clearCalibrationMeasurements() {
  rowsByDevice.set(device.value, stateFor());
  render();
}

document.querySelector("#reset").addEventListener("click", clearCalibrationMeasurements);
clearCalibrationMeasurements();
