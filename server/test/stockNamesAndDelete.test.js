const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

test('Stock names: the same meat under two names is one item, different meats never are', () => {
  const S = require('../../public/stockNames');
  assert.ok(S.covers('Brisket', 'Beef - brisket'));
  assert.ok(S.covers('Chuck', 'Beef - chuck roll'));
  assert.ok(S.sameWords('Pork mince', 'Pork - minced'));
  assert.ok(S.sameWords('Knorr - Pork', 'Knorr cube - pork'));
  assert.ok(S.sameWords('Chicken thigh', 'Chicken - thigh'));
  assert.ok(!S.covers('Brisket', 'Beef - chuck roll'));
  assert.ok(!S.covers('Pork shoulder', 'Pork - minced'));
  assert.ok(!S.covers('Bacon slice', 'Bacon steak'));
  assert.ok(!S.sameWords('Knorr - beef', 'Knorr cube - pork'));
});

function setup(extra = {}) {
  const state = {}; let rows = [['Item'], ['spinach gratin', 'pcs', 3, '2026-12-20T12:02:00Z', 'Manual', 'Ingredients'], ['Coke Original', 'can', 15, '2026-12-20T11:24:00Z', 'Receipt', 'Drinks']];
  const stub = (rel, exports) => { const p = require.resolve(path.join('..', 'lib', rel)); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
  stub('appState', { getState: async (k) => state[k] || '', setState: async (k, v) => { state[k] = v; } });
  stub('sheets', { deleteRowsWhere: async (tab, pred) => { rows = rows.filter((r, n) => n === 0 || !pred(r)); }, appendRows: async (tab, rs) => { rows.push(...rs); }, readTab: async () => rows });
  stub('dates', { bangkokToday: () => new Date() });
  stub('stockBags', { load: async () => extra.bags || {} });
  stub('ingredientLots', { loadLotBook: async () => ({ lotsFor: () => [] }) });
  stub('stockCounts', { STOCK_COUNTS_TAB: 'Stock Counts', getAllStock: async () => rows.slice(1).map((r, i) => ({ rowIndex: i + 2, itemName: r[0], unit: r[1], currentCount: Number(r[2]), lastUpdated: r[3], lastUpdatedBy: r[4], category: r[5] })) });
  delete require.cache[require.resolve('../routes/stockCounts')];
  const route = require('../routes/stockCounts');
  const call = (fn, body) => new Promise((resolve) => { const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ code: this.statusCode, body: b }); } }; fn({ body }, res); });
  return { route, call, get rows() { return rows; } };
}

test('delete removes a Stock item and undo brings the same row back', async () => {
  const t = setup();
  const d = await t.call(t.route.deleteStockItem, { name: 'Spinach Gratin' });
  assert.strictEqual(d.code, 200);
  assert.strictEqual(t.rows.length, 2);
  assert.ok(!t.rows.some((r) => r[0] === 'spinach gratin'));
  assert.ok(t.rows.some((r) => r[0] === 'Coke Original'));
  const u = await t.call(t.route.undoDeleteStock, { id: d.body.id });
  assert.strictEqual(u.code, 200);
  const back = t.rows.find((r) => r[0] === 'spinach gratin');
  assert.deepStrictEqual(back.slice(0, 3), ['spinach gratin', 'pcs', 3]);
});

test('delete refuses an item counted in bags, and an item that is not there', async () => {
  const t = setup({ bags: { spinachgratin: [1, 2] } });
  const norm = require('../lib/priceBook').normName('spinach gratin');
  const t2 = setup({ bags: { [norm]: [1, 2] } });
  assert.strictEqual((await t2.call(t2.route.deleteStockItem, { name: 'spinach gratin' })).code, 400);
  assert.strictEqual((await t.call(t.route.deleteStockItem, { name: 'Nope' })).code, 404);
});
