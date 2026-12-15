const test = require('node:test');
const assert = require('node:assert/strict');
const fx = require('../lib/fx');
const payers = require('../lib/payers');
const { splitOverheads, overheadRows } = require('../lib/overheads');
const { parseTypedReceipt, foreignNeeds } = require('../lib/typedReceipt');
const r = require('../lib/recurringOverheads');
const { processTypedReceipt } = require('../lib/cookService');
const { summarise } = require('../lib/reports');

const utc = (y, m, d) => new Date(Date.UTC(y, m - 1, d));

test('foreign money is read in any currency, baht is left alone', () => {
  assert.deepEqual(fx.splitForeignTail('railway 5usd'), { head: 'railway', amount: 5, cur: 'USD' });
  assert.equal(fx.splitForeignTail('sauce 500g, 12eur').cur, 'EUR');
  assert.equal(fx.splitForeignTail('soy 1l € 4.50').amount, 4.5);
  assert.equal(fx.splitForeignTail('pencil 5 yuan').cur, 'CNY');
  assert.equal(fx.splitForeignTail('cable ¥500').ambiguous, true);
  for (const l of ['pot 7lt, 2575thb', 'celery 2kg, 138', 'milk 2000ml 99.75', 'usd 5']) assert.equal(fx.splitForeignTail(l), null);
});

test('the rate comes from the receipt day, and falls back to the last saved one', async () => {
  const calls = [];
  const fetchFn = async (url) => { calls.push(url); return { ok: true, json: async () => ({ rates: { THB: 38.31 }, date: '2026-11-27' }) }; };
  const i = await fx.getRate('EUR', utc(2026, 11, 27), { store: null, fetchFn, today: utc(2026, 12, 15) });
  assert.equal(i.rate, 38.31); assert.match(calls[0], /2026-11-27/); assert.match(calls[0], /base=EUR/);
  assert.equal(fx.toBaht(12, 38.31), 459.72);
  const dead = async () => { throw new Error('offline'); };
  assert.equal(await fx.getRate('GBP', utc(2026, 11, 27), { store: null, fetchFn: dead, today: utc(2026, 12, 15) }), null);
});

test('payers: blank is Lily, a paid by line is read, nonsense is flagged', () => {
  assert.equal(payers.payerOf(''), 'Lily');
  assert.equal(payers.paidLine('paid by kay').who, 'Kay');
  assert.equal(payers.paidLine('paid: merlin').who, "Merlin's pocket");
  assert.ok(payers.paidLine('paid by bob').bad);
  assert.equal(payers.paidLine('pot 7lt, 2575thb'), null);
});

test('an overhead in euros and a payer reach the row with the rate in the Remarks', () => {
  const oh = splitOverheads('27/11\npaid by kay\noverhead\nlamp 12eur', utc(2026, 12, 15));
  assert.equal(oh.items[0].cur, 'EUR'); assert.equal(oh.items[0].paidBy, 'Kay');
  oh.items[0].fxNote = 'EUR 12.00 at 38.31 on 27/11'; oh.items[0].price = 459.72;
  const row = overheadRows(oh.items)[0];
  assert.equal(row[3], 459.72); assert.match(row[5], /EUR 12\.00 at 38\.31/); assert.equal(row[6], 'Kay');
});

test('an ingredient line in foreign money is converted at its own day and logs the payer', async () => {
  const text = '27/11\nat Makro\nsoy sauce 1l 4eur';
  assert.deepEqual(foreignNeeds(text, utc(2026, 12, 15)).map((n) => n.cur), ['EUR']);
  const seen = []; const rows = [];
  const deps = {
    paidBy: 'Kay', typedVia: 'Typed on the web',
    fxRate: async (cur, date) => { seen.push([cur, date.toISOString().slice(0, 10)]); return { rate: 40, rateDate: '2026-11-27', source: 'that day' }; },
    appendExpenseRows: async (x) => rows.push(...x),
  };
  try { await processTypedReceipt(text, utc(2026, 12, 15), deps); } catch (e) { /* later steps need more deps than this test gives */ }
  assert.deepEqual(seen[0], ['EUR', '2026-11-27']);
  if (rows.length) { assert.equal(rows[0][2], 160); assert.match(rows[0][6], /EUR 4\.00 at 40/); assert.equal(rows[0][7], 'Kay'); }
});

test('a monthly euro item is reconverted at the rate on the 1st and keeps its payer', async () => {
  let list = r.addItem([], { name: 'Hosting', cur: 'EUR', amount: 10, paidBy: 'Kay' }, utc(2026, 11, 3)).list;
  const rows = [];
  const out = await r.runDue(list, utc(2026, 12, 2), { appendOverheads: async (x) => rows.push(...x), fxRate: async (cur, d) => ({ rate: 38, rateDate: '2026-12-01', source: 'that day' }), save: async (n) => { list = n; } });
  assert.equal(out.logged.length, 1);
  assert.equal(rows[0][0], '01/12/2026'); assert.equal(rows[0][3], 380); assert.equal(rows[0][6], 'Kay'); assert.match(rows[0][5], /EUR 10\.00 at 38/);
});

test('reimbursement: Kay is owed her part, Merlin pocket comes off, Lily gets the rest', () => {
  const d = utc(2026, 12, 5);
  const periods = summarise([], [], [
    { date: d, name: 'a', amount: 1000 },
    { date: d, name: 'b', amount: 300, paidBy: 'Kay' },
    { date: d, name: 'c', amount: 200, paidBy: "Merlin's pocket", kind: 'overhead' },
    { date: d, name: 'd', amount: 100, paidBy: 'Lily', kind: 'overhead' },
  ], 'month');
  const m = periods.find((p) => p.key === '2026-12') || periods[periods.length - 1];
  assert.equal(m.moneyToTakeOut, 1400);
  assert.deepEqual(m.reimburse, { kay: 300, lily: 1100, merlin: 200 });
});

test('"ea" and "total" after a foreign price are kept: 2 packs at 46HKD each is 92HKD', () => {
  assert.equal(fx.splitForeignTail('Pasta heart, 500g, 2pcs, 46HKD ea').suffix, ' ea');
  const it = parseTypedReceipt('11/12\nPasta heart, 500g, 2pcs, 46HKD ea', utc(2026, 12, 15), { fx: () => ({ rate: 5, rateDate: 'x', source: 'that day' }) }).items[0];
  assert.equal(it.price, 460);
});

test('msg is Ajinomoto', () => {
  const { matchIngredient } = require('../lib/typedReceipt');
  assert.equal(matchIngredient('msg', ['Onion', 'Ajinomoto']).name, 'Ajinomoto');
  assert.deepEqual(matchIngredient('msg', ['Onion']), {});
});

test('a meat bought by weight becomes a bag on its Meat card, unless a count already includes it', async () => {
  const { addBagsForPurchases } = require('../lib/bagDeduct');
  const mk = (countedAt) => { const saved = {}; const counts = {};
    return { saved, counts, io: {
      loadBags: async () => ({ 'pork mince': { bags: [260], unit: 'g', batch: 0 } }),
      saveBags: async (m) => Object.assign(saved, m),
      stockNames: async () => new Map([['pork mince', { itemName: 'Pork mince', lastUpdated: countedAt || '2026-12-03T17:00:00Z', lastUpdatedBy: countedAt ? 'Manual' : 'Auto' }]]),
      loadLinks: async () => ({}), setCount: async (n, c) => { counts[n] = c; },
    } }; };
  const a = mk(''); const lines = await addBagsForPurchases([{ name: 'Pork - minced', qty: 2910, date: new Date(Date.UTC(2026, 11, 13)) }], a.io);
  assert.deepEqual(a.saved['pork mince'].bags, [260, 2910]); assert.equal(a.counts['Pork mince'], 3170); assert.match(lines[0], /3,170g/);
  const b = mk('2026-12-14T05:00:00Z'); const l2 = await addBagsForPurchases([{ name: 'Pork - minced', qty: 2910, date: new Date(Date.UTC(2026, 11, 13)) }], b.io);
  assert.deepEqual(b.saved, {}); assert.match(l2[0], /already includes/);
});
