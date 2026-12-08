const test = require('node:test');
const assert = require('node:assert/strict');
const { getSeason } = require('../mems-seasonal.js');

test('MEMs festive themes switch at Bangkok midnight and not UTC midnight', () => {
  const cases = [
    ['2026-12-07T16:59:59Z', undefined],
    ['2026-12-07T17:00:00Z', 'christmas'],
    ['2026-12-26T16:59:59Z', 'christmas'],
    ['2026-12-26T17:00:00Z', 'new-year'],
    ['2027-01-01T03:00:00Z', 'new-year'],
    ['2027-01-05T16:59:59Z', 'new-year'],
    ['2027-01-05T17:00:00Z', undefined],
    ['2027-02-11T16:59:59Z', undefined],
    ['2027-02-11T17:00:00Z', 'valentine'],
    ['2027-02-15T16:59:59Z', 'valentine'],
    ['2027-02-15T17:00:00Z', undefined],
    ['2027-04-10T16:59:59Z', undefined],
    ['2027-04-10T17:00:00Z', 'songkran'],
    ['2027-04-16T16:59:59Z', 'songkran'],
    ['2027-04-16T17:00:00Z', undefined],
    ['2027-07-01T00:00:00Z', undefined]
  ];
  for (const [instant, expected] of cases) {
    assert.equal(getSeason(new Date(instant))?.id, expected, instant);
  }
});

test('New Year greeting shows the coming Gregorian year and stays the same after midnight', () => {
  for (const [date, label] of [
    ['2026-12-30T17:00:00Z', 'Happy New Year 2027'],
    ['2026-12-31T17:00:00Z', 'Happy New Year 2027'],
    ['2027-12-26T17:00:00Z', 'Happy New Year 2028'],
    ['2027-12-31T17:00:00Z', 'Happy New Year 2028']
  ]) assert.equal(getSeason(new Date(date))?.label, label);
});
