const test = require('node:test');
const assert = require('node:assert');
const { parseTypedReceipt } = require('../lib/typedReceipt');

const today = new Date(Date.UTC(2026, 11, 30));
const read = (t) => parseTypedReceipt(t, today);

test('the paid total is shared over the shop lines by listed price', () => {
  const r = read('at Lazada (We box pack)\n26oz cup 12x25pcs 133thb ea\n12oz cups 12x25pcs 86thb ea\npaid 1871.60thb');
  assert.deepStrictEqual(r.problems, []);
  assert.deepStrictEqual(r.items.map((i) => [i.listedPrice, i.price, i.purchaseUnit]), [[1596, 1136.63, '300pcs'], [1032, 734.97, '300pcs']]);
  assert.strictEqual(Number((r.items[0].price + r.items[1].price).toFixed(2)), 1871.6);
  assert.strictEqual(r.items[0].costPerUnit, 3.78877);
});

test('only the lines of that shop share it, and paid by is still the payer', () => {
  const r = read('at Lazada (Matin.tt)\npecorino 1000g 673thb\nat Lazada (We box pack)\npaid by kay\n12oz cup 25pcs 86thb\nPaid: 1,000\nat Makro\nonion 2kg 90thb');
  assert.deepStrictEqual(r.items.map((i) => i.price), [673, 86, 90]);
  assert.match(r.problems.join(' '), /too far from the listed total/);
  const ok = read('at A\n12oz cup 25pcs 86thb\npaid 60\npaid by kay\nat B\nonion 2kg 90thb');
  assert.deepStrictEqual(ok.items.map((i) => i.price), [60, 90]);
});

test('a paid total with nothing above it is reported', () => {
  assert.match(read('paid 100\n').problems[0], /no item lines/);
});

test('a cup size finds its own row on the Stock page', () => {
  const { matchStock } = require('../lib/overheads');
  for (const rows of [['Packaging Cup (26oz)', 'Packaging Cup (12oz)'], ['Packaging Cup 26oz', 'Packaging Cup 12oz']]) {
    const m = matchStock('Packaging Cup (26oz)', rows.map((itemName) => ({ itemName })));
    assert.strictEqual(m.hit.itemName, rows[0]);
  }
});
