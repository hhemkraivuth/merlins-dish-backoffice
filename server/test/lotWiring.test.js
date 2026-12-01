const test = require('node:test');
const assert = require('node:assert');

// The cook flow calls lots.saveLots(book, usage). If that name is missing the batch still logs but no stock lot ever goes down,
// and nothing says so. This test keeps the name wired.
test('the stock lots module really exports saveLots, and the cook routes pass it on', () => {
  const lots = require('../lib/ingredientLots');
  assert.strictEqual(typeof lots.saveLots, 'function');
  const line = require('../routes/line');
  const deps = line.getDefaultDeps();
  assert.strictEqual(typeof deps.note.saveLots, 'function');
  assert.strictEqual(typeof deps.note.loadLotBook, 'function');
});
