/* Shared equipment search: names may be partial; machine numbers must be exact. */
(function (root) {
  'use strict';
  const normalize = value => String(value ?? '').normalize('NFKC').toLocaleLowerCase('th-TH')
    .replace(/[๐-๙]/g, digit => String(digit.charCodeAt(0) - 3664)).replace(/\s+/g, ' ').trim();
  const escape = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const types = [
    ['high flow', 'high\\s*flow|hight\\s*flow|ไฮโฟลว์|ไฮโฟล|ไฮโฟลว|hf'],
    ['infusion pump', 'infusion\\s*pump|อินฟิวชั่น\\s*ปั๊ม|ip'],
    ['syringe pump', 'syringe\\s*pump|ไซริงค์\\s*ปั๊ม|sp'],
    ['brid เขียว', 'brid\\s*เขียว|bird\\s*เขียว|bird|brid'],
    ['patient monitor', 'patient\\s*monitor'],
    ['monnal t60', 'monnal\\s*t60'],
    ['c2', 'c2|ซีทู'], ['t1', 't1'], ['nibp', 'nibp'], ['defibrillator', 'defibrillator'],
  ];
  const aliasRegex = source => new RegExp('(?<![\\p{L}\\p{N}])(?:' + source + ')(?![\\p{L}\\p{N}])', 'gu');
  const exactTypes = types.map(([name, source]) => [name, new RegExp('^(?:' + source + ')$', 'u')]);
  const typeKey = value => {
    const text = normalize(value);
    return exactTypes.find(([, pattern]) => pattern.test(text))?.[0] || text;
  };
  const numberKey = value => {
    const text = normalize(value);
    return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, '') : text;
  };
  function parse(query) {
    let text = normalize(query);
    text = text.replace(/(?<![\p{L}\p{N}])(high\s*flow|hight\s*flow|hf)(?=\d)/gu, '$1 ')
      .replace(/(เบอร์|หมายเลขเครื่อง|เลขเครื่อง)(?=\d)/gu, ' $1 ');
    const identifierPrefix = /^(?:id|s\/?n|serial|เลขครุภัณฑ์)(?:\s*[:#.]\s*|\s+)/u;
    const identifierOnly = identifierPrefix.test(text);
    if (identifierOnly) text = text.replace(identifierPrefix, '');
    const numberOnly = !identifierOnly && /(?:^|\s)(?:no\.?|number|เบอร์|หมายเลข(?:เครื่อง)?|เลขเครื่อง|#)\s*[:#.]?\s*\d/u.test(text);
    const wantedTypes = [];
    if (!identifierOnly) {
      for (const [name, source] of types) {
        text = text.replace(aliasRegex(source), () => { wantedTypes.push(name); return ' '; });
      }
      text = text.replace(/(?:^|\s)(?:no\.?|number|เบอร์|หมายเลข(?:เครื่อง)?|เลขเครื่อง|#)\s*[:#.]?\s*(?=\d)/gu, ' ');
    }
    const terms = text.split(/\s+/).map(term => term.replace(/^[#,:;\-]+|[,;]+$/g, '')).filter(Boolean);
    return { types: [...new Set(wantedTypes)], terms, identifierOnly, numberOnly };
  }
  function textScore(field, term) {
    if (field === term) return 80;
    if (/\d/u.test(term)) {
      // A serial/model fragment ending in 15 must never match 150 or 115.
      return new RegExp('(?<![\\p{L}\\p{N}])' + escape(term) + '(?![\\p{L}\\p{N}])', 'u').test(field) ? 30 : -1;
    }
    if (/^[a-z]+$/u.test(term)) return new RegExp('(?:^|[^a-z0-9])' + escape(term), 'u').test(field) ? 25 : -1;
    return field.includes(term) ? 20 : -1;
  }
  function memsCreateEquipmentSearch(query) {
    const parsed = parse(query);
    function score(item) {
      const equipment = typeKey(item.equipment);
      const identifiers = (item.identifiers || []).map(normalize).filter(Boolean);
      const fields = [equipment, ...(item.text || []).map(normalize), ...identifiers].filter(Boolean);
      let score = 0;
      for (const type of parsed.types) {
        if (typeKey(equipment) !== type) return -1;
        score += 100;
      }
      for (const term of parsed.terms) {
        if (/^\d+$/.test(term) && !parsed.identifierOnly) {
          const number = numberKey(item.number);
          // Numbered machines search by their No.; IDs/serials are available with ID or S/N prefixes.
          if (number) {
            if (number !== numberKey(term)) return -1;
            score += 200;
          } else {
            if (parsed.numberOnly || !identifiers.some(id => textScore(id, term) >= 0 || numberKey(id) === numberKey(term))) return -1;
            score += 150;
          }
        } else {
          const candidates = parsed.identifierOnly ? identifiers : fields;
          const best = Math.max(-1, ...candidates.map(field => textScore(field, term)));
          if (best < 0) return -1;
          score += best;
        }
      }
      return score;
    }
    return { matches: item => score(item) >= 0, score };
  }
  function memsSearchEquipment(items, query, project = item => item) {
    const search = memsCreateEquipmentSearch(query);
    return items.map(item => { const entry = project(item); return { item, entry, score: search.score(entry) }; })
      .filter(row => row.score >= 0).sort((a, b) => b.score - a.score ||
        String(a.entry.equipment ?? '').localeCompare(String(b.entry.equipment ?? ''), 'th', { numeric: true }) ||
        String(a.entry.number ?? '').localeCompare(String(b.entry.number ?? ''), 'th', { numeric: true }))
      .map(row => row.item);
  }
  // PostgREST imatch uses PostgreSQL regex. Apply one filter per term so count, paging and PDF agree.
  function memsEquipmentSearchPatterns(query) {
    const parsed = parse(query);
    const boundary = pattern => '(^|[^[:alnum:]])' + pattern + '($|[^[:alnum:]])';
    return [...parsed.types.map(type => boundary('(' + types.find(([name]) => name === type)[1].replace(/\\s/g, '[[:space:]]') + ')')),
      ...parsed.terms.map(term => /^\d+$/.test(term) ? boundary('0*' + escape(numberKey(term)))
        : /\d/.test(term) ? boundary(escape(term)) : escape(term))];
  }
  const api = { memsCreateEquipmentSearch, memsSearchEquipment, memsEquipmentSearchPatterns };
  Object.assign(root, api);
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})(globalThis);
