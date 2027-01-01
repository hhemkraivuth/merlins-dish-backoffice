const test = require('node:test');
const assert = require('node:assert');
const { runCommands } = require('../lib/textCommands');

function setup() {
  const saved = [];
  const rider = {
    findOrders: async (dmy) => (dmy === '01/01/2027' ? [{ orderNo: '#001', customer: 'A' }, { orderNo: '#002', customer: 'B' }] : []),
    saveRider: async (rows) => { saved.push(...rows); return { replaced: 0 }; },
  };
  return { saved, deps: { rider } };
}
const NOW = Date.UTC(2027, 0, 2, 3);

test('date then "Order 001 rider 68" logs the fee on that date', async () => {
  const { saved, deps } = setup();
  const out = await runCommands('1/1\nOrder 001 rider 68', deps, NOW);
  assert.match(out[0], /01\/01\/2027[\s\S]*#001 A: ฿68/);
  assert.strictEqual(saved.length, 1);
});

test('several order lines under one date', async () => {
  const { saved, deps } = setup();
  await runCommands('1/1\nOrder 001 rider 68\norder #002 rider fee 55thb', deps, NOW);
  assert.strictEqual(saved.length, 2);
});

test('one bad line or unknown order logs nothing', async () => {
  for (const t of ['1/1\nOrder 001 rider 68\nOrder 009 rider 40', '1/1\nOrder 001 rider 68\nOrder 002 rider']) {
    const { saved, deps } = setup();
    const out = await runCommands(t, deps, NOW);
    assert.match(out[0], /othing was logged/);
    assert.strictEqual(saved.length, 0);
  }
});
