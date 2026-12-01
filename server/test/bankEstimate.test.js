const test = require('node:test');
const assert = require('node:assert');
const { estimate } = require('../lib/bankEstimate');
const { grabAdsFrom } = require('../lib/grabAds');

const d = (s, grabNet, other, lineNet) => ({ from: new Date(s + 'T00:00:00Z'), grab: { net: grabNet, otherFees: other }, line: { net: lineNet, delivery: 0 } });

test('adds payouts after the counted up to day and takes off money to take out', () => {
  const daily = [d('2026-10-29', 3000, 0, 0), d('2026-11-02', 0, 0, 330), d('2026-11-11', 1000, 100, 520)];
  const monthly = [{ from: new Date('2026-10-01T00:00:00Z'), key: '2026-10', moneyToTakeOut: 17654 }, { from: new Date('2026-11-01T00:00:00Z'), key: '2026-11', moneyToTakeOut: 500 }];
  const e = estimate({ amount: 5000, asOf: '05/11/2026', upTo: '31/10/2026' }, daily, monthly, new Map([['2026-10', 24171], ['2026-11', 100]]));
  assert.strictEqual(e.amount, 5000 + 1000 + 850 - 500 - 100);
});

test('without a counted up to day it counts from the statement date', () => {
  const e = estimate({ amount: 1000, asOf: '05/11/2026' }, [d('2026-11-04', 500, 0, 0), d('2026-11-05', 200, 0, 0)], [], new Map());
  assert.strictEqual(e.amount, 1200);
});

test('Grab ad fee from the daily totals fills a month nobody typed', () => {
  const totals = [['Date'], ['11/11/2026', 5, 2955, -300, -800, -100, 1588.07, 80]];
  const ads = grabAdsFrom([], totals);
  assert.ok(ads.some((a) => a.amount === 80 && a.date.getUTCMonth() === 10));
});
