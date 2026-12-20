const test = require('node:test');
const assert = require('node:assert');
const path = require('path');

// Stand-ins for the sheet, lots, stock and App State, so the route runs end to end without Google.
function setup() {
  const state = {}; let lots = [['L1', 'A&W Root Beer', '18/12/2026', 'Receipt', 6, 'piece', 6, 79, 13.17, 'Open', '', '']];
  let stock = [{ itemName: 'A&W Rootbeer', unit: 'can', currentCount: 8 }];
  const stub = (rel, exports) => { const p = require.resolve(path.join('..', 'lib', rel)); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
  stub('appState', { getState: async (k) => state[k] || '', setState: async (k, v) => { state[k] = v; } });
  stub('sheets', {
    readTab: async () => [['Lot ID'], ...lots],
    deleteRowsWhere: async (tab, pred) => { lots = lots.filter((r, n) => !pred(r)); },
    appendRows: async (tab, rows) => { lots.push(...rows); },
  });
  stub('dates', { bangkokToday: () => new Date() });
  stub('ingredientLots', { LOTS_TAB: 'Ingredient Lots', loadLotBook: async () => ({ lotsFor: (n) => (/a&w root ?beer/i.test(n) ? lots.map((r) => ({ id: r[0], remaining: r[6] })) : []) }) });
  stub('stockCounts', { getAllStock: async () => stock, setStockCount: async (name, n) => { stock = stock.map((i) => (i.itemName === name ? { ...i, currentCount: n } : i)); } });
  delete require.cache[require.resolve('../routes/stockCounts')];
  const route = require('../routes/stockCounts');
  const call = (fn, body) => new Promise((resolve) => { const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(b) { resolve({ code: this.statusCode, body: b }); } }; fn({ body }, res); });
  return { route, call, get lots() { return lots; }, get stock() { return stock; } };
}

test('merge moves the lots onto the Stock item and undo puts everything back', async () => {
  const t = setup();
  const m = await t.call(t.route.mergeIntoStock, { name: 'A&W Root Beer', into: 'A&W Rootbeer' });
  assert.strictEqual(m.code, 200);
  assert.strictEqual(m.body.now, 14);
  assert.strictEqual(t.stock[0].currentCount, 14);
  assert.strictEqual(t.lots.length, 0);
  const u = await t.call(t.route.undoMerge, { id: m.body.id });
  assert.strictEqual(u.code, 200);
  assert.strictEqual(t.stock[0].currentCount, 8);
  assert.strictEqual(t.lots.length, 1);
});

test('merge refuses a Stock item that is not there', async () => {
  const t = setup();
  const m = await t.call(t.route.mergeIntoStock, { name: 'A&W Root Beer', into: 'Nope' });
  assert.strictEqual(m.code, 404);
  assert.strictEqual(t.lots.length, 1);
});
