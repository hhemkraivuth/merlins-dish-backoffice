const test = require('node:test');
const assert = require('node:assert');
const { costBatch } = require('../lib/costBatch');
const { defaultShorthand } = require('../lib/aliases');
const { processApprove, askText, rememberGuesses } = require('../lib/shorthandApprove');

const recipe = { dish: 'Tuscan Pork Braise', sellingPrice: 150, packaging: [], utility: [],
  ingredients: [{ name: 'Pork - sholder', qty: 1000, unit: 'g' }, { name: 'Knorr cube - pork', qty: 2, unit: 'piece' }, { name: 'Mushroom - white', qty: 400, unit: 'g' }] };
const priceBook = { lookup: () => ({ missing: true }) };
const run = (token) => costBatch({ batch: { dishTab: 'Tuscan Pork Braise', date: new Date('2026-10-06'), yield: 10, lines: [{ token, qty: 1200, unit: 'g' }], packagingQty: {}, utilityQty: {} }, recipe, shorthand: defaultShorthand(), priceBook });

test('an unknown word is reported with a guess, never skipped', () => {
  const r = run('Pork');
  assert.strictEqual(r.unknown.length, 1);
  assert.strictEqual(r.unknown[0].guess, 'Pork - sholder');
  assert.match(askText({ dish: r.dish, unknown: r.unknown }), /ok Pork/);
});

test('a known shorthand word is not asked about', () => {
  assert.strictEqual(run('ms').unknown.length, 0);
});

test('ok <word> saves the remembered guess, ok <word> = name saves a typed one', async () => {
  const store = {}; const saved = [];
  const io = { get: async (k) => store[k] || '', set: async (k, v) => { store[k] = v; }, save: async (s, f) => saved.push([s, f]) };
  await rememberGuesses([{ token: 'Pork', guess: 'Pork - sholder' }], io);
  assert.deepStrictEqual(await processApprove('ok pork', io), ['Saved: "pork" now means Pork - sholder. Send the cook note again and it will be logged.']);
  assert.deepStrictEqual(saved[0], ['pork', 'Pork - sholder']);
  await processApprove('ok ch = Chicken - thigh', io);
  assert.deepStrictEqual(saved[1], ['ch', 'Chicken - thigh']);
  assert.strictEqual(await processApprove('ok zzz', io), null);
});
