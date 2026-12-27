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
  assert.deepStrictEqual(o.items.map((i) => [i.name, i.price]), [['cold bag 6x9" 5pack', 460]]);
  assert.deepStrictEqual(o.problems, []);
});
