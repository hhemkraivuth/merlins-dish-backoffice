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

test('a different size is never the same Stock item', () => {
  const { matchStock } = require('../lib/overheads');
  const rows = ['Packaging 360ml', 'Packaging 500ml', 'Packaging Box (carb600ml)'].map((itemName) => ({ itemName }));
  assert.strictEqual(matchStock('500ml packaging box', rows).hit.itemName, 'Packaging 500ml');
});

test('purchases under a blend name are used until the blend parts are stocked', () => {
  const { LotBook } = require('../lib/ingredientLots');
  const rows = [['Lot ID', 'Ingredient', 'Date', 'Source', 'Qty', 'Unit', 'Remaining', 'Total'], ['L1', 'Thyme', '13/12/2026', 'Receipt', 100, 'g', 100, 105]];
  const book = new LotBook(rows, [], today);
  book.setBlends(new Map([['thyme', { name: 'Thyme', parts: [{ name: 'Thyme - ง่วนสูน', share: 0.625 }, { name: 'Thyme - McCormick', share: 0.375 }] }]]));
  assert.strictEqual(book.totalRemaining('Thyme'), 100);
});

test('every brand of a bought blend name is one stock', () => {
  const { LotBook } = require('../lib/ingredientLots');
  const row = (id, name) => [id, name, '13/12/2026', 'Receipt', 100, 'g', 100, 100];
  const book = new LotBook([['Lot ID'], row('L1', 'Thyme'), row('L2', 'Thyme - McCormick'), row('L3', 'Thyme - ง่วนสูน')], [], today);
  book.setBlends(new Map([['thyme', { name: 'Thyme', parts: [{ name: 'Thyme - ง่วนสูน', share: 0.625 }, { name: 'Thyme - McCormick', share: 0.375 }] }]]));
  assert.strictEqual(book.totalRemaining('Thyme'), 300);
  assert.deepStrictEqual(book.names(), ['Thyme']);
});

test('a box of the same size is the same box whatever it is called', () => {
  const { matchStock } = require('../lib/overheads');
  const rows = ['Packaging 500ml', 'Packaging Box (carb600ml)', 'Packaging Cup (16oz)'].map((itemName) => ({ itemName }));
  assert.strictEqual(matchStock('box 500ml', rows).hit.itemName, 'Packaging 500ml');
  assert.strictEqual(matchStock('600ml carb box', rows).hit.itemName, 'Packaging Box (carb600ml)');
});

test('an ads line keeps who paid it', () => {
  const { splitOverheads, overheadRows } = require('../lib/overheads');
  const r = splitOverheads('27/12/2026\nmeta ads\nmeta ads, 403.26thb', today, 'Kay');
  assert.strictEqual(r.items[0].paidBy, 'Kay');
  assert.strictEqual(overheadRows(r.items)[0][6], 'Kay');
});

test('shipping is not product cost: it leaves the paid total and is logged on its own', () => {
  const { splitShipping } = require('../lib/receiptShipping');
  const { splitOverheads } = require('../lib/overheads');
  const text = splitShipping('28/12/2026\nat Lazada\n26oz cup 12x25pcs 133thb ea\n12oz cups 12x25pcs 86thb ea\nshipping 270\nshipping voucher 38\npaid 1871.60\nat Makro\nonion 2kg 90thb');
  const oh = splitOverheads(text, today);
  assert.deepStrictEqual(oh.items.map((i) => [i.name, i.price, i.shop]), [['Shipping fee', 232, 'Lazada']]);
  const r = read(oh.rest);
  assert.deepStrictEqual(r.problems, []);
  assert.deepStrictEqual(r.items.map((i) => i.price), [995.74, 643.86, 90]);
});
