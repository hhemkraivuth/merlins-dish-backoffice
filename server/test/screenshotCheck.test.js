const test = require('node:test');
const assert = require('node:assert');
const { syncNow, countDay, isDayFolder } = require('../lib/screenshotCheck');

const tree = {
  root: [{ id: 'nov', name: 'November', mimeType: 'application/vnd.google-apps.folder' }],
  nov: [{ id: 'd30', name: '30/11', mimeType: 'application/vnd.google-apps.folder' }, { id: 'd29', name: '29-11', mimeType: 'application/vnd.google-apps.folder' }],
  d30: [{ id: 'a', name: 'a.png', mimeType: 'image/png' }, { id: 'b', name: 'b.png', mimeType: 'image/png' }],
  d29: [],
};
const fakeDrive = () => ({ files: { list: async ({ q }) => ({ data: { files: tree[q.match(/'([^']+)' in parents/)[1]] || [] } }) } });

test('day folder names match 30/11, 30-11 and 03/11 style', () => {
  assert.ok(isDayFolder('30/11', 30, 11)); assert.ok(isDayFolder('30-11', 30, 11)); assert.ok(isDayFolder('03/11', 3, 11)); assert.ok(!isDayFolder('31/11', 30, 11));
});
test('countDay counts pictures, null when the folder is missing', async () => {
  assert.strictEqual(await countDay(fakeDrive(), '30/11/2026', 'root'), 2);
  assert.strictEqual(await countDay(fakeDrive(), '29/11/2026', 'root'), 0);
  assert.strictEqual(await countDay(fakeDrive(), '01/11/2026', 'root'), null);
});
test('syncNow reports the import and each day, and survives a Drive error', async () => {
  const msg = await syncNow(['30/11/2026', '01/11/2026'], { drive: () => { const d = fakeDrive(); return d; }, importFromDrive: async () => ({ files: [1] }), root: 'root' });
  assert.match(msg, /Imported 1 file/); assert.match(msg, /2 screenshots in 30\/11/); assert.match(msg, /No folder for 1\/11/);
  const bad = await syncNow(['30/11/2026'], { drive: () => { throw new Error('no access'); }, importFromDrive: async () => { throw new Error('boom'); } });
  assert.match(bad, /Could not read Ready for BOH: boom/); assert.match(bad, /Could not look in Drive for 30\/11: no access/);
});

const audit = require('../lib/audit');
const { waitsUntil } = require('../lib/screenshotCheck');
const memStore = () => { const m = {}; return { getState: async (k) => m[k] || null, setState: async (k, v) => { m[k] = v; } }; };
const card = { id: 'unreadable:GF-983', check: 'Unreadable item', line: 'x', baht: 320, sync: { days: ['30/11/2026'] } };

test('waitsUntil is 16:05 Bangkok the same day if uploaded before it, else the next day, plus 30 minutes', () => {
  assert.strictEqual(waitsUntil('2026-12-02T05:00:00Z').toISOString(), '2026-12-02T09:35:00.000Z');
  assert.strictEqual(waitsUntil('2026-12-02T10:00:00Z').toISOString(), '2026-12-03T09:35:00.000Z');
});
test('a card with screenshots in Drive is hidden until after the next 16:05 run, then returns', async () => {
  const store = memStore();
  await store.setState(audit.SHOTS_KEY, JSON.stringify({ '30/11/2026': '2026-12-02T06:00:00Z' }));
  const res = { ranAt: 'x', findings: [card, { id: 'other', check: 'Margin', line: 'y', baht: 1 }] };
  const before = await audit.view(res, store, new Date('2026-12-02T06:30:00Z'));
  assert.strictEqual(before.count, 1); assert.strictEqual(before.waiting, 1); assert.strictEqual(before.waitingBaht, 320);
  const after = await audit.view(res, store, new Date('2026-12-02T09:40:00Z'));
  assert.strictEqual(after.count, 2); assert.strictEqual(after.waiting, 0);
});
test('noteScreenshots records the upload time, and force uses now', async () => {
  const store = memStore();
  await audit.noteScreenshots([card], store, { drive: {}, peekDay: async () => ({ count: 12, latest: '2026-11-30T10:00:00Z' }) });
  assert.strictEqual(JSON.parse(await store.getState(audit.SHOTS_KEY))['30/11/2026'], '2026-11-30T10:00:00Z');
  await audit.noteScreenshots([card], store, { drive: {}, peekDay: async () => ({ count: 12, latest: '2026-11-30T10:00:00Z' }), force: true });
  assert.ok(JSON.parse(await store.getState(audit.SHOTS_KEY))['30/11/2026'] > '2026-12-01');
  const none = memStore(); await audit.noteScreenshots([card], none, { drive: {}, peekDay: async () => ({ count: 0, latest: null }) });
  assert.strictEqual(await none.getState(audit.SHOTS_KEY), null);
});
