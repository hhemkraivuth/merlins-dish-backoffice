const test = require('node:test');
const assert = require('node:assert');
const { recostLine } = require('../lib/recost');

test('recost changes one line, the batch total, cost per portion and the size costs', async () => {
  const tabs = {
    'Cook Log Lines': [['h'], ['K1', '14/10/2026', 'RWBS', 'Ingredient', 'Wine - Red - blend', 550, 'ml', 0.27867, '03/10/2026', 'x', 153.27, 'recipe'], ['K1', '', '', 'Ingredient', 'Onion', 100, 'g', 0.05, '', '', 5, '']],
    'Cook Log': [['h'], ['K1', '14/10/2026', 'RWBS', 11, 1000, 50, 25, 1075, 97.73, '', '', 'LINE']],
    'Cook Log Sizes': [['h'], ['K1', '', '', 'Large', 400, 4, 40, 1000, 0.1]],
  };
  const io = { readTab: async (t) => tabs[t].map((r) => r.slice()), updateRow: async (t, i, v) => { tabs[t][i - 1] = v; } };
  const out = await recostLine('K1', 'wine - red - blend', { unitCost: 0.4915 }, io);
  assert.strictEqual(tabs['Cook Log Lines'][1][10], 270.33);
  assert.strictEqual(out.newTotal, 1192.06);
  assert.strictEqual(tabs['Cook Log'][1][8], 108.37);
  assert.ok(tabs['Cook Log Sizes'][1][6] > 40);
  await assert.rejects(() => recostLine('K1', 'nothing', { unitCost: 1 }, io));
});
