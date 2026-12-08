(function (root) {
  "use strict";
  function apply(row, column, value, preferences, method, standardAuto) {
    const previous = row[column];
    row[column] = value;
    const changed = [];
    const copy = target => {
      if (row[target] === "" || row[target] === previous) {
        row[target] = value;
        changed.push(target);
      }
    };
    if (preferences.standard && column === 1 && !["digital-bp", "nibp", "infusion"].includes(method)) {
      [2, 4, 6].forEach((target, round) => {
        if (standardAuto[round]) { row[target] = value; changed.push(target); }
      });
    }
    if (preferences.standard && column === 2 && !["digital-bp", "nibp"].includes(method)) {
      (method === "infusion" ? [4] : [4, 6]).forEach(copy);
      changed.forEach(target => { standardAuto[[2, 4, 6].indexOf(target)] = false; });
    }
    if (preferences.device && column === 3 && method !== "infusion") [5, 7].forEach(copy);
    if ([2, 4, 6].includes(column)) standardAuto[[2, 4, 6].indexOf(column)] = false;
    return changed;
  }
  const api = { apply };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.memsCalibrationAutofill = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
