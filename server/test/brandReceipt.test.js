const test = require('node:test');
const assert = require('node:assert');
const { processTypedReceipt } = require('../lib/cookService');
const { buildPriceBook, normName } = require('../lib/priceBook');
const { utc } = require('../lib/dates');

const TODAY = utc(2026, 11, 4);
function run(brands) {
  const calls = { adjust: [], create: [] };
  return processTypedReceipt('01/12/2026\nChiangmai Winter 6 cans 300thb', TODAY, {
    loadCatalogue: async () => ['Milk', 'Onion'],
    appendExpenseRows: async () => {}, addLots: async () => {}, loadUntracked: async () => [], loadPackSizes: async () => new Map(),
    loadPriceBook: async () => buildPriceBook({ expenseRows: [['Date', 'Ingredient', 'Price', 'Unit', 'Cost']], today: TODAY }),
    stockItems: async () => [{ itemName: 'Stout', unit: 'cans', currentCount: 37 }],
    adjustPacks: async (name, qty) => { calls.adjust.push([name, qty]); return { found: true, now: 37 + qty }; },
    createStock: async (name) => { calls.create.push(name); },
    loadBrands: async () => brands,
  }).then((replies) => ({ calls, replies }));
}

test('a receipt that names the brand adds to the Stock item that brand is set on', async () => {
  const { calls } = await run({ [normName('Stout')]: 'Chiangmai Winter' });
  assert.deepStrictEqual(calls.create, []);
  assert.deepStrictEqual(calls.adjust, [['Stout', 6]]);
});
test('without a brand on the Stock item the old behaviour stays (a new item is made)', async () => {
  const { calls } = await run({});
  assert.deepStrictEqual(calls.adjust, []);
});
