const test = require('node:test');
const assert = require('node:assert/strict');
const effects = require('../lib/receiptEffects');

const store = () => { const m = {}; return { get: async (k) => m[k] || '', set: async (k, v) => { m[k] = v; }, m }; };

test('effects are recorded per receipt and taken back one line or all at once', async () => {
  const st = store();
  await effects.record(st, 'R261216-100000', [{ k: 'bag', name: 'Pork mince', qty: 2910 }, { k: 'stock', name: 'Kikkoman', qty: 2 }]);
  assert.equal(await effects.has(st, 'R261216-100000'), true);
  assert.equal(await effects.has(st, 'R261216-999999'), false);
  const calls = [];
  const undoers = { bag: async (e) => { calls.push(['bag', e.qty]); return `bag ${e.qty}`; }, stock: async (e) => { calls.push(['stock', e.qty]); return `stock ${e.qty}`; } };
  const one = await effects.reverse(st, 'R261216-100000', undoers, { only: 'pork  MINCE' });
  assert.deepEqual(one.lines, ['bag 2910']);
  assert.equal(await effects.has(st, 'R261216-100000'), true);   // the entry stays, so the other line can still be taken back
  const rest = await effects.reverse(st, 'R261216-100000', undoers);
  assert.deepEqual(rest.lines, ['stock 2']);
  assert.deepEqual(calls, [['bag', 2910], ['stock', 2]]);
  const again = await effects.reverse(st, 'R261216-100000', undoers);
  assert.deepEqual(again.lines, []);
});

test('a receipt with nothing extra still leaves an entry, and an unknown receipt is reported as not recorded', async () => {
  const st = store();
  await effects.record(st, 'R261216-100001', []);
  assert.equal(await effects.has(st, 'R261216-100001'), true);
  const r = await effects.reverse(st, 'R261216-555555', {});
  assert.equal(r.found, false);
});

test('only the latest 150 receipts are kept', async () => {
  const st = store();
  for (let i = 0; i < 155; i++) await effects.record(st, `R261216-${String(100000 + i)}`, []);
  assert.equal(Object.keys(JSON.parse(st.m[effects.KEY])).length, 150);
});

test('undo receipt takes the meat bag and stock count back too, and says so', async () => {
  const { processReceiptUndo } = require('../lib/receiptUndo');
  const rows = { 'Expense Log': [['h'], ['15/12/2026', 'Pork - minced', 100, '', '', '', 'Receipt R261216-100000']], Overheads: [], 'Ingredient Lots': [] };
  const asked = [];
  const out = await processReceiptUndo('undo receipt', {
    readRows: async (t) => rows[t] || [],
    deleteWhere: async (t, pred) => (rows[t] || []).filter((r, i) => i > 0 && pred(r)).length,
    reverseEffects: async (id) => { asked.push(id); return { found: true, lines: ['Pork mince: -2,910g bag taken off, now 260g.'] }; },
  });
  assert.deepEqual(asked, ['R261216-100000']);
  assert.match(out.join('\n'), /Also taken back: Pork mince: -2,910g bag taken off/);
  assert.ok(!/sent before the undo record/.test(out.join('\n')));
});

test('undo free finds the latest free line by the ID in its lot note', async () => {
  const { processReceiptUndo } = require('../lib/receiptUndo');
  const lot = (id, note) => { const r = new Array(12).fill(''); r[1] = 'Knorr cube - pork'; r[4] = 288; r[6] = 288; r[11] = note; return r; };
  const rows = { 'Expense Log': [['h'], ['x', 'y', 1, '', '', '', 'Receipt R261216-120000']], Overheads: [], 'Ingredient Lots': [['h'], lot('', 'free R261216-110000'), lot('', 'Makro R261216-120000')] };
  const asked = [];
  const out = await processReceiptUndo('undo free', {
    readRows: async (t) => rows[t] || [],
    deleteWhere: async (t, pred) => (rows[t] || []).filter((r, i) => i > 0 && pred(r)).length,
    reverseEffects: async (id) => { asked.push(id); return { found: true, lines: ['Knorr cube - pork -288 (now 35)'] }; },
  });
  assert.deepEqual(asked, ['R261216-110000']);
  assert.match(out.join('\n'), /1 stock lots/);
  assert.match(out.join('\n'), /now 35/);
});

test('a bag added by a receipt comes off again, unless you counted after it was added', async () => {
  const { removeBagsForPurchases } = require('../lib/bagDeduct');
  const mk = (countedAt, bags) => { const saved = {}; const counts = {};
    return { saved, counts, io: {
      loadBags: async () => ({ 'pork mince': { bags, unit: 'g', batch: 0 } }),
      saveBags: async (m) => Object.assign(saved, m),
      stockNames: async () => new Map([['pork mince', { itemName: 'Pork mince', lastUpdated: countedAt || '2026-12-03T17:00:00Z', lastUpdatedBy: countedAt ? 'Manual' : 'Auto' }]]),
      loadLinks: async () => ({}), setCount: async (n, c) => { counts[n] = c; },
    } }; };
  const a = mk('', [260, 2910]);
  const l1 = await removeBagsForPurchases([{ name: 'Pork - minced', qty: 2910 }], '2026-12-16T01:00:00Z', a.io);
  assert.deepEqual(a.saved['pork mince'].bags, [260]); assert.equal(a.counts['Pork mince'], 260); assert.match(l1[0], /-2,910g bag taken off/);
  const b = mk('2026-12-16T05:00:00Z', [260, 2910]);
  const l2 = await removeBagsForPurchases([{ name: 'Pork - minced', qty: 2910 }], '2026-12-16T01:00:00Z', b.io);
  assert.deepEqual(b.saved, {}); assert.match(l2[0], /you counted it after/);
  const c = mk('', [260, 1800]);
  const l3 = await removeBagsForPurchases([{ name: 'Pork - minced', qty: 2910 }], '2026-12-16T01:00:00Z', c.io);
  assert.deepEqual(c.saved, {}); assert.match(l3[0], /no bag of 2,910g left/);
});

test('free stock in grams adds a meat bag, in pieces raises the Stock count, and both are recorded for undo free', async () => {
  const { processFree } = require('../lib/lotService');
  const added = []; const rec = []; const adj = [];
  const deps = {
    loadLotBook: async () => ({ hasLots: () => true }),
    loadCatalogue: async () => ['Pork - minced', 'Knorr cube - pork'],
    addLots: async (l) => added.push(...l),
    stockItems: async () => [{ itemName: 'Knorr - Pork', unit: 'piece', currentCount: 35 }],
    adjustPacks: async (n, q) => { adj.push([n, q]); return { found: true, now: 35 + q }; },
    addMeatBags: async (buys) => { const out = ['Pork mince: +2,000g as a new bag, now 2,260g.']; out.applied = buys.map((b) => ({ k: 'bag', name: 'Pork mince', qty: b.qty })); return out; },
    recordEffects: async (id, list) => rec.push([id, list]),
  };
  const out = (await processFree('free 16/12\npork minced 2kg\nknorr cube pork 288 pieces', new Date(Date.UTC(2026, 11, 16)), deps)).join('\n');
  assert.ok(added.every((l) => /^free R\d{6}-\d{6}$/.test(l.note)), JSON.stringify(added));
  assert.match(out, /undo free/);
  assert.match(out, /Meat card: Pork mince: \+2,000g/);
  assert.equal(rec.length, 1);
  const kinds = rec[0][1].map((e) => e.k).sort();
  assert.deepEqual(kinds, ['bag', 'stock']);
});

test('bacon slice, bacon home style and brand in brackets all land on Homestyle bacon', () => {
  const { matchIngredient, parseTypedReceipt } = require('../lib/typedReceipt');
  const cat = ['Homestyle bacon', 'Onion'];
  assert.equal(matchIngredient('bacon slice', cat).name, 'Homestyle bacon');
  assert.equal(matchIngredient('bacon home style', cat).name, 'Homestyle bacon');
  const { items } = parseTypedReceipt('15/12/2026\nbacon slice (Home Style) 2000g 470', new Date(Date.UTC(2026, 11, 15)));
  assert.equal(items[0].brand, 'Home Style');
  assert.equal(matchIngredient(items[0].typedName, cat).name, 'Homestyle bacon');
});

test('tbp is the Tuscan Pork Braise here as well as in the order app', () => {
  const { defaultShorthand } = require('../lib/aliases');
  const d = defaultShorthand().dishes;
  assert.equal(d.get('tbp'), 'Tuscan Pork Braise'); assert.equal(d.get('tpb'), 'Tuscan Pork Braise');
});
