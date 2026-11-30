const test = require('node:test');
const assert = require('node:assert');

// Home Stock left box is live: it asks the order app every time, falls back to the saved copy if the app is down,
// and does not copy into Ready Counts just because the page was opened.
function call(patch, query = {}) {
  const bot = require('../lib/botStock');
  const appState = require('../lib/appState');
  const orig = { fetch: bot.fetchSnapshot, load: bot.loadSnapshot, save: bot.saveSnapshot, get: appState.getState, set: appState.setState };
  const saves = [];
  bot.fetchSnapshot = patch.fetch; bot.loadSnapshot = async () => patch.saved || null; bot.saveSnapshot = async (s, snap) => { saves.push(snap); };
  // mirror() reads the ledger through these; keep it from touching anything real.
  appState.getState = async () => null; appState.setState = async () => {};
  delete require.cache[require.resolve('../routes/stockLeft')];
  const { stockLeftJson } = require('../routes/stockLeft');
  return new Promise((resolve) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; resolve({ res: this, saves }); } };
    stockLeftJson({ query }, res).finally(() => { bot.fetchSnapshot = orig.fetch; bot.loadSnapshot = orig.load; bot.saveSnapshot = orig.save; appState.getState = orig.get; appState.setState = orig.set; });
  });
}

test('opening the page reads the order app live, not the saved 03:00 copy', async () => {
  const live = { takenAt: '2026-11-30T14:00:00.000Z', items: [{ name: 'Noir Ragu', left: 0, soldOut: true, sizes: [] }] };
  const saved = { takenAt: '2026-11-29T20:00:00.000Z', items: [{ name: 'Noir Ragu', left: 5, soldOut: false, sizes: [] }] };
  const { res, saves } = await call({ fetch: async () => live, saved });
  assert.strictEqual(res.body.live, true);
  assert.strictEqual(res.body.snapshot.items[0].soldOut, true);
  assert.strictEqual(res.body.note, '');
  assert.strictEqual(saves.length, 1);
});

test('order app unreachable falls back to the saved copy and says so', async () => {
  const saved = { takenAt: '2026-11-30T03:00:00.000Z', items: [{ name: 'Noir Ragu', left: 5, soldOut: false, sizes: [] }] };
  const { res } = await call({ fetch: async () => { throw new Error('The bot answered 502.'); }, saved });
  assert.strictEqual(res.body.live, false);
  assert.strictEqual(res.body.snapshot.items[0].left, 5);
  assert.match(res.body.note, /last saved copy/);
});

test('no saved copy and no order app gives the plain error', async () => {
  const { res } = await call({ fetch: async () => { throw new Error('BOT_URL is not set'); } });
  assert.strictEqual(res.body.snapshot, null);
  assert.match(res.body.note, /BOT_URL/);
});
