const test = require('node:test');
const assert = require('node:assert');
const { parseManualOrders } = require('../lib/manualOrder');
const hand = require('../lib/handStock');
const { utc } = require('../lib/dates');

const feed = {
  items: [{ id: 'rws', name: 'Red Wine Beef Stew', price: 285, requiresSize: true }, { id: 'bolognese', name: 'Polished Pork Bolognese + Pasta', price: 195, requiresPasta: true },
    { id: 'chicken_soup', name: 'Creamy Chicken Soup', price: 165 }, { id: 'extra_tubetti', name: 'Tubetti (Extra)', price: 45 },
    { id: 'coke', name: 'Coke Original', price: 38 }, { id: 'cz', name: 'Coke Zero Zero', price: 38 }],
  sizeOptions: [{ id: 'regular', name: 'Regular', mandatorySurcharge: 0 }, { id: 'large', name: 'Large', mandatorySurcharge: 100 }],
  pastaOptions: [{ id: 'rigatoni', name: 'Rigatoni', mandatorySurcharge: 0 }, { id: 'tubetti', name: 'Tubetti', mandatorySurcharge: 5 }],
};
const run = (t) => parseManualOrders(t, utc(2026, 12, 31), undefined, feed);

test('quantities only, priced from the menu', () => {
  const { orders, problems } = run('31/12 Cee\nrws r 1\nrws 2l\nbolog + riga 1\ncs 2\ntubetti\ncoke 1\ndelivery 50');
  assert.deepStrictEqual(problems, []);
  const o = orders[0];
  assert.strictEqual(o.total, 285 + 2 * 385 + 195 + 330 + 45 + 38 + 50);
  assert.deepStrictEqual(o.stock.map((s) => [s.id, s.variant, s.qty]), [['rws', 'regular', 1], ['rws', 'large', 2], ['bolognese', 'rigatoni', 1], ['chicken_soup', null, 2], ['extra_tubetti', null, 1], ['coke', null, 1]]);
});

test('a typed price still wins, and a stew with no size is refused', () => {
  assert.strictEqual(run('31/12 Cee\nrws r 250').orders[0].total, 250);
  assert.match(run('31/12 Cee\nrws 1').problems[0], /say r or l/);
});

test('stock taken is remembered and given back on delete', async () => {
  const state = {}; const calls = [];
  const d = { get: async (k) => state[k], set: async (k, v) => { state[k] = v; },
    act: async (a, b) => { calls.push(a); return { taken: (b.lines || []).map((l) => ({ id: l.id, name: 'X', variant: null, dish: l.qty, variantQty: 0, at: 1, left: 3 })) }; } };
  assert.deepStrictEqual(await hand.take([{ key: 'L|Ma|0', id: 'rws', qty: 1 }], '31/12/2026', d), ['X: 3 left']);
  assert.strictEqual(await hand.giveBack(['L|Ma|0', 'other'], d), 1);
  assert.deepStrictEqual(calls, ['stock/sold', 'stock/return']);
  assert.strictEqual(await hand.giveBack(['L|Ma|0'], d), 0);
});
