const test = require('node:test');
const assert = require('node:assert');
const { parseTypedReceipt, looksLikeTypedReceipt } = require('../lib/typedReceipt');
const { splitOverheads } = require('../lib/overheads');

const read = (l) => parseTypedReceipt(`24/12\n${l}`, new Date()).items.map((i) => [i.typedName, i.qty, i.unit, i.price]);

test('a weight typed without g is still read', () => {
  assert.deepStrictEqual(read('potato 724 30.50'), [['potato', 724, 'g', 30.5]]);
  assert.ok(looksLikeTypedReceipt('potato 724 30.50'));
  assert.ok(!looksLikeTypedReceipt('Meat 1000'));
});

test('packs of pieces count every piece', () => {
  assert.deepStrictEqual(read('knorr beef 48pcs 2packs 280thb'), [['knorr beef', 96, 'pcs', 280]]);
});

test('an overhead priced per pack is multiplied out', () => {
  const o = splitOverheads('24/12\noverhead\ncold bag 6x9" 5pack 92thb ea', new Date());
  assert.deepStrictEqual(o.items.map((i) => [i.name, i.price]), [['cold bag 6x9', 460]]);
  assert.strictEqual(o.items[0].qty, '5pack');
  assert.deepStrictEqual(o.problems, []);
});

test('Knorr boxes of any size are counted in cubes, and never guessed', () => {
  assert.deepStrictEqual(read('knorr beef 24x2 2boxes 280thb'), [['knorr beef', 96, 'pcs', 280]]);
  assert.deepStrictEqual(read('knorr pork 30x4 1box 300thb'), [['knorr pork', 120, 'pcs', 300]]);
  const r = parseTypedReceipt('24/12\nknorr beef 2boxes 280thb', new Date());
  assert.strictEqual(r.items.length, 0);
  assert.match(r.problems[0], /How many cubes/);
});

test('cold bags are a general overhead: no "which one?" message, no stock change', async () => {
  const { processTypedReceipt } = require('../lib/cookService');
  const moved = []; const saved = [];
  const replies = await processTypedReceipt('24/12\noverhead\ncold bag 6x9 5pack 460thb', new Date(), {
    stockItems: async () => [{ itemName: '6x9 cold bag - food', unit: 'pcs' }, { itemName: '6x9 cold bag - noodles', unit: 'pcs' }],
    adjustPacks: async (...a) => moved.push(a),
    appendOverheads: async (rows) => saved.push(...rows),
  });
  assert.strictEqual(saved.length, 1);
  assert.deepStrictEqual(moved, []);
  assert.doesNotMatch(replies.join('\n'), /could be/);
});
