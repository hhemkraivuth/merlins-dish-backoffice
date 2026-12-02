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
