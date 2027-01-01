const test = require('node:test');
const assert = require('node:assert');
const { applyGrabScreen, toCommand } = require('../lib/grabStock');

// Lily's own screen of 02/01/2027.
const screen = { grab_menu: true, items: [
  { name: 'Braised Lamb Shank - Tender AU La...', on: false, left: null },
  { name: 'Red Wine Beef Stew - Melt-in-Mouth...', on: false, left: null },
  { name: 'Dark Beer Stew - Homemade Irish St...', on: true, left: 1 },
  { name: 'Tuscan Pork Braise - Italian Slow-Co...', on: true, left: 3 },
  { name: 'Noir Ragu: 6-Hour Slow-Cooked Pull...', on: true, left: 10 },
  { name: 'Polished Pork Bolognese - Homemad...', on: false, left: null },
  { name: 'Pecorino & Broccoli Cream Soup - Ra...', on: true, left: 12 },
  { name: 'Creamy Chicken Soup - Rainy Day Es...', on: true, left: 4 },
] };

test('the screen becomes the left message', () => {
  assert.strictEqual(toCommand(screen).command, 'left ls 0, rws 0, dbs 1, tpb 3, noir 10, bolo 0, brocs 12, cs 4');
});

test('on with no number and unknown items are left alone', () => {
  const out = toCommand({ items: [{ name: 'Dark Beer Stew', on: true, left: null }, { name: 'Mystery Dish', on: false }] });
  assert.strictEqual(out.command, '');
  assert.deepStrictEqual(out.skipped, ['Dark Beer Stew', 'Mystery Dish']);
});

test('other photos change nothing', async () => {
  let ran = 0;
  const out = await applyGrabScreen({}, { read: async () => ({ grab_menu: false }), run: async () => { ran += 1; } });
  assert.strictEqual(out, null);
  assert.strictEqual(ran, 0);
});

test('a Grab screen runs the command and reports it', async () => {
  const ran = [];
  const out = await applyGrabScreen({}, { read: async () => screen, run: async (t) => { ran.push(t); return ['Order app: updated']; } });
  assert.strictEqual(ran.length, 1);
  assert.match(out[0], /dbs 1/);
  assert.strictEqual(out[1], 'Order app: updated');
});
