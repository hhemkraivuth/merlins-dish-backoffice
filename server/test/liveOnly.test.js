const test = require('node:test');
const assert = require('node:assert');
const { liveOnly } = require('../lib/history');
const { utc } = require('../lib/dates');

test('tables start in October, a week running into October stays', () => {
  const rows = [{ k: 'sep', from: utc(2026, 9, 1), to: utc(2026, 9, 30) }, { k: 'week', from: utc(2026, 9, 28), to: utc(2026, 10, 4) }, { k: 'oct', from: utc(2026, 10, 1), to: utc(2026, 10, 1) }];
  assert.deepStrictEqual(liveOnly(rows).map((r) => r.k), ['week', 'oct']);
});
