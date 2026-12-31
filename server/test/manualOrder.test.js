const test = require('node:test');
const assert = require('node:assert');
const { parseManualOrders } = require('../lib/manualOrder');
const { utc } = require('../lib/dates');
const today = utc(2026, 11, 4);

test('direct orders typed by hand become LINE ledger rows that add up', () => {
  const { orders, problems } = parseManualOrders(`23/10 Cee / นนทรียา
Red Wine Beef Stew (Regular) 285
Noir Ragu + Pasta (Radiatori) 230
Polished Pork Bolognese + Pasta (Rigatoni) 195
delivery 50
total 760

28/10 Sasha
Polished Pork Bolognese + Pasta (Spaghetti) 195
Creamy Chicken Soup 165
total 360`, today);
  assert.deepStrictEqual(problems, []);
  assert.deepStrictEqual(orders.map((o) => [o.dmy, o.name, o.total]), [['23/10/2026', 'Cee / นนทรียา', 760], ['28/10/2026', 'Sasha', 360]]);
  assert.strictEqual(orders[0].rows.length, 4);
  assert.deepStrictEqual(orders[0].rows[3].slice(1, 9), ['Delivery fee charged', 'LINE', 'LINE', 'Delivery', 1, 50, '', 50]);
  assert.ok(orders[0].rows[0][10].startsWith('#M'));
  assert.ok(orders[0].rows[0][12].startsWith('L|M'));
});

test('a total that does not match refuses the order', () => {
  const { orders, problems } = parseManualOrders('23/10 Tin\nRed Wine Beef Stew (Regular) 285\nTubetti (Extra) 45\ntotal 340', today);
  assert.strictEqual(orders.length, 0);
  assert.match(problems[0], /add to 330 but you wrote total 340/);
});

test('quantity prefix and the same order twice give the same keys', () => {
  const a = parseManualOrders('02/11 Tin\n2x Tubetti (Extra) 45', today).orders[0];
  const b = parseManualOrders('02/11 Tin\n2x Tubetti (Extra) 45', today).orders[0];
  assert.strictEqual(a.total, 90);
  assert.strictEqual(a.rows[0][5], 2);
  assert.deepStrictEqual(a.rows.map((r) => r[12]), b.rows.map((r) => r[12]));
});

test('ig after the date marks the order as Instagram', () => {
  const { parseManualOrders } = require('../lib/manualOrder');
  const r = parseManualOrders('23/10 ig Cee\nCreamy Chicken Soup 165\n', new Date(Date.UTC(2026, 9, 25)));
  assert.strictEqual(r.problems.length, 0);
  assert.strictEqual(r.orders[0].name, 'Cee');
  assert.strictEqual(r.orders[0].rows[0][2], 'LINE');
  assert.strictEqual(r.orders[0].rows[0][3], 'Instagram');
});

test('phone and address lines are read and kept out of the dish lines', () => {
  const { orders, problems } = parseManualOrders('19/11 16:24 Jong\nBraised Lamb Shank 480\nphone 081 565 6584\naddress The Address Asoke, 40th floor\ntotal 480', today);
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(orders[0].rows.length, 1);
  assert.strictEqual(orders[0].phone, '081 565 6584');
  assert.strictEqual(orders[0].address, 'The Address Asoke, 40th floor');
  assert.match(orders[0].rows[0][13], /Phone 081 565 6584\. Address The Address Asoke/);
});

test('a redeem line is read and kept out of the dish lines', () => {
  const { orders, problems } = parseManualOrders('19/11 Jong\nBacon Steak 0\nBraised Lamb Shank 480\nphone 0815656584\nredeem 5', today);
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(orders[0].redeem, 5);
  assert.strictEqual(orders[0].total, 480);
});

test('pin and rider note lines are read, and a bad pin refuses only that order', () => {
  const ok = parseManualOrders('19/11 Jong\nBraised Lamb Shank 480\nphone 0815656584\npin 13.7368, 100.5603\nnote Call at the lobby', today);
  assert.deepStrictEqual(ok.problems, []);
  assert.deepStrictEqual(ok.orders[0].pin, { lat: 13.7368, lng: 100.5603 });
  assert.strictEqual(ok.orders[0].riderNote, 'Call at the lobby');
  const bad = parseManualOrders('19/11 Jong\nBraised Lamb Shank 480\npin 100.5, 13.7', today);
  assert.strictEqual(bad.orders.length, 0);
  assert.match(bad.problems[0], /outside Thailand/);
});

test('a rider line is read as the fee Lily paid, apart from delivery charged', () => {
  const { orders, problems } = parseManualOrders('19/11 Robin P\nBraised Lamb Shank 480\ndelivery 50\nrider 55\nphone 081 234 5678', new Date(Date.UTC(2026, 10, 19)));
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(orders[0].riderFee, 55);
  assert.strictEqual(orders[0].total, 530);
  assert.strictEqual(orders[0].rows.length, 2);
  const r = orders[0].riderRow;
  assert.strictEqual(r[4], 'Rider');
  assert.strictEqual(r[10], orders[0].ref);
  assert.strictEqual(r[8], -55);
});
test('the rider line does not change the order ref, so adding it later finds the same order', () => {
  const base = '19/11 Robin P\nBraised Lamb Shank 480\ndelivery 50';
  const day = new Date(Date.UTC(2026, 10, 19));
  assert.strictEqual(parseManualOrders(base, day).orders[0].ref, parseManualOrders(base + '\nrider 55', day).orders[0].ref);
});

test('her shorthand is saved as full dish names, and retyping still adds nothing', () => {
  const { parseManualOrders } = require('../lib/manualOrder');
  const out = parseManualOrders('30/12 K Bow\nrws r 285\ndbs r 265\nbolog + riga 195\ncs 165\nbs 165\ntubetti 45\ndelivery 120\ntotal 1240thb\nphone 0818126927\nrider 85', new Date(Date.UTC(2026, 11, 31)));
  const o = out.orders[0];
  assert.deepStrictEqual(o.rows.slice(0, 6).map((r) => r[1]), ['Red Wine Beef Stew (Regular)', 'Dark Beer Stew (Regular)', 'Polished Pork Bolognese + Pasta (Rigatoni)', 'Creamy Chicken Soup', 'Pecorino & Broccoli Cream Soup', 'Tubetti (Extra)']);
  assert.strictEqual(o.total, 1240);
  assert.strictEqual(o.ref, '#M235D');
  assert.deepStrictEqual(o.unknown, []);
});
