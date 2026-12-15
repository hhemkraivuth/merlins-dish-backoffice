const test = require('node:test');
const assert = require('node:assert/strict');
const { buildBestPriceList } = require('../lib/bestPriceList');
const d = (s) => new Date(s);
test('best prices are grouped by category, not shop, with the cheapest kept and a dearer latest flagged', () => {
  const book = { best: () => [
    { name: 'Pork - minced', best: { price: 105, unitText: '1000g', cost: 0.105, shop: 'Makro', date: d('2026-10-01'), remarks: '' }, latest: { price: 130, unitText: '1000g', cost: 0.13, shop: 'Lotus', date: d('2026-12-13'), remarks: '' } },
    { name: 'Coke', best: { price: 10, unitText: '1pcs', cost: 10, shop: 'Makro', date: d('2026-10-01'), remarks: '' }, latest: { price: 10, unitText: '1pcs', cost: 10, shop: 'Makro', date: d('2026-10-01'), remarks: '' } },
  ] };
  const out = buildBestPriceList(book, {}, (n) => (/pork/i.test(n) ? 'Meat' : /coke/i.test(n) ? 'Drinks' : ''), ['Meat', 'Drinks', 'Packaging', 'Ingredients', 'Other']);
  assert.deepEqual(out.map((c) => c.name), ['Meat', 'Drinks']);
  const p = out[0].items[0];
  assert.equal(p.best.perBig, 105); assert.equal(p.best.perBigUnit, 'kg'); assert.equal(p.best.shop, 'Makro'); assert.equal(p.dearer, 23.81);
  assert.equal(out[1].items[0].dearer, 0);
});

test('a hidden item leaves its category and is listed as hidden', () => {
  const e = (c) => ({ price: 1, unitText: '1pcs', cost: c, shop: 'Makro', date: new Date('2026-10-01'), remarks: '' });
  const book = { best: () => [{ name: 'Old item', best: e(1), latest: e(1) }, { name: 'Keep', best: e(2), latest: e(2) }] };
  const out = buildBestPriceList(book, {}, () => '', ['Ingredients'], ['old item']);
  assert.deepEqual(out[0].items.map((i) => i.name), ['Keep']);
  assert.deepEqual(out.hidden, ['Old item']);
});
