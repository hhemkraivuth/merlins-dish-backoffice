const test = require('node:test');
const assert = require('node:assert');
const { createHandler } = require('../routes/botRider');

async function call(token, text) {
  process.env.BOT_ADMIN_TOKEN = 'secret';
  const saved = [];
  const handler = createHandler(() => ({
    findOrders: async () => [{ orderNo: '#001', customer: 'A' }],
    saveRider: async (rows) => { saved.push(...rows); return { replaced: 0 }; },
  }));
  const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
  await handler({ get: () => token, body: { text } }, res);
  return { res, saved };
}

test('the order bot can log a rider fee', async () => {
  const { res, saved } = await call('secret', '1/1\nOrder 001 rider 68');
  assert.match(res.body.replies[0], /#001 A: ฿68/);
  assert.strictEqual(saved.length, 1);
});

test('wrong token or any other text saves nothing', async () => {
  const a = await call('nope', 'Order 001 rider 68');
  assert.strictEqual(a.res.code, 401);
  const b = await call('secret', 'left bolo 0');
  assert.strictEqual(b.res.code, 400);
  assert.strictEqual(a.saved.length + b.saved.length, 0);
});
