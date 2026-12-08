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

test('mixed calendars, Bangkok date boundaries, and per-theme fallback on overlap', () => {
  for (const [instant, expected] of [
    ['2027-02-05T16:59:59Z', undefined],
    ['2027-02-05T17:00:00Z', 'lunar-new-year'],
    ['2027-02-08T17:00:00Z', undefined],
    ['2028-01-25T17:00:00Z', 'lunar-new-year'],
    ['2029-02-13T17:00:00Z', 'lunar-new-year'],
    ['2027-10-28T17:00:00Z', 'halloween'],
    ['2027-10-31T17:00:00Z', undefined],
    ['2027-11-11T17:00:00Z', 'loy-krathong'],
    ['2027-11-13T17:00:00Z', undefined],
    ['2028-11-01T01:00:00Z', undefined]
  ]) assert.equal(getSeason(new Date(instant))?.id, expected);
  assert.equal(getSeason(new Date('2029-02-14T00:00:00Z'), {
    'lunar-new-year': false, valentine: true
  })?.id, 'valentine');
});

test('preview is independent of seasonal date and rejects unknown themes', () => {
  const { getPreview } = require('../mems-seasonal.js');
  const now = new Date('2026-12-08T00:00:00Z');
  assert.equal(getPreview('loy-krathong', now)?.id, 'loy-krathong');
  assert.equal(getPreview('new-year', now)?.label, 'Happy New Year 2027');
  assert.equal(getPreview('invalid-id', now), null);
});

test('all seven preview greetings are in English and New Year includes the year', () => {
  const { getPreview } = require('../mems-seasonal.js');
  const date = new Date('2026-12-08T02:00:00Z');
  const labels = {
    christmas: 'Merry Christmas',
    'new-year': 'Happy New Year 2027',
    'lunar-new-year': 'Happy Lunar New Year',
    valentine: 'Happy Valentine’s Day',
    songkran: 'Happy Songkran',
    halloween: 'Happy Halloween',
    'loy-krathong': 'Happy Loy Krathong'
  };
  for (const [theme, label] of Object.entries(labels))
    assert.equal(getPreview(theme, date)?.label, label);
});
