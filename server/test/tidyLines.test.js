const test = require('node:test');
const assert = require('node:assert');
const { tidyLines } = require('../lib/tidyLines');

function fakeIo(rows) {
  return {
    readTab: async () => rows,
    deleteRowsWhere: async (tab, fn) => { let n = 0; for (let i = rows.length - 1; i > 0; i--) if (fn(rows[i])) { rows.splice(i, 1); n++; } return n; },
    updateCells: async (tab, row, cells) => { for (const c of cells) rows[row - 1][c.col] = c.value; },
  };
}

test('removes a saved twice line and keeps the first', async () => {
  const rows = [['Batch Key'], ['K1', 'd', 'Dish', 'Ingredient', 'Onion', '408.8'], ['K1', 'd', 'Dish', 'Ingredient', 'Garlic', '60'], ['K1', 'd', 'Dish', 'Ingredient', 'Onion', '408.8']];
  assert.deepStrictEqual(await tidyLines({}, fakeIo(rows)), { removed: 1, renamed: 0 });
  assert.strictEqual(rows.length, 3);
});

test('renames a line', async () => {
  const rows = [['Batch Key'], ['K2', 'd', 'Dish', 'Ingredient', 'Chiangmai Winter', '1']];
  const r = await tidyLines({ rename: { from: 'Chiangmai Winter', to: 'Stout' } }, fakeIo(rows));
  assert.strictEqual(r.renamed, 1);
  assert.strictEqual(rows[1][4], 'Stout');
});
