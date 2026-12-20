const test = require('node:test');
const assert = require('node:assert');
const { parseDate, utc } = require('../lib/dates');
const { buildPriceBook, parsePurchaseUnit } = require('../lib/priceBook');
const { parseDishTab } = require('../lib/sheetRecipe');
const { parseNote, looksLikeAttempt } = require('../lib/noteParser');
const { defaultShorthand, applyShorthandRows } = require('../lib/aliases');
const { costBatch } = require('../lib/costBatch');
const { bologneseRows, priceLog } = require('./fixtures');

const TODAY = utc(2026, 10, 15);
const NOTE = `7/10
Bolo
Meat 1000
O 446
G 60
Cl 234
C 230
yield 21`;

test('dates', () => {
  assert.strictEqual(parseDate('7/10', TODAY).toISOString().slice(0, 10), '2026-10-07');
  assert.strictEqual(parseDate('20/12', TODAY).toISOString().slice(0, 10), '2025-12-20'); // future date -> last year
  assert.strictEqual(parseDate('26/10/2025', TODAY).toISOString().slice(0, 10), '2025-10-26');
  assert.strictEqual(parseDate(46302, TODAY).toISOString().slice(0, 10), '2026-10-07'); // Sheets serial
  assert.strictEqual(parseDate('31/02/2026', TODAY), null);
});

test('purchase units', () => {
  assert.deepStrictEqual(parsePurchaseUnit('1kg'), { qty: 1000, unit: 'g' });
  assert.deepStrictEqual(parsePurchaseUnit('2000ml'), { qty: 2000, unit: 'ml' });
  assert.deepStrictEqual(parsePurchaseUnit('48-pieces'), { qty: 48, unit: 'piece' });
});

test('price book uses latest purchase ON OR BEFORE the cook date', () => {
  const book = buildPriceBook({ priceLogRows: priceLog, today: TODAY });
  assert.strictEqual(book.lookup('Pork - minced', utc(2026, 10, 7)).cost, 0.13);  // not the 20/10 backfill
  assert.strictEqual(book.lookup('Pork - minced', utc(2026, 9, 20)).cost, 0.135);
  assert.strictEqual(book.lookup('Pork - minced', utc(2026, 10, 25)).cost, 0.15);
  assert.ok(book.lookup('Pork - minced', utc(2026, 1, 1)).missing);
  assert.strictEqual(book.lookup('Mutti polpa', utc(2026, 10, 7)).cost, 0.13);    // Polpa == Mutti polpa
  assert.strictEqual(book.lookup('Thyme', utc(2026, 10, 7)).cost, 1.48);          // same-day tie: later row wins
});

test('expense log rows are normalised per g, not per kg', () => {
  const book = buildPriceBook({
    priceLogRows: [],
    expenseRows: [['Shopping Date', 'Ingredient'], ['05/10/2026', 'Pork - minced', 260, '2kg', 130]],
    today: TODAY,
  });
  assert.strictEqual(book.lookup('Pork - minced', utc(2026, 10, 7)).cost, 0.13);
});

test('dish tab parses into recipe, packaging and utility', () => {
  const r = parseDishTab(bologneseRows);
  assert.strictEqual(r.dish, 'Polished Pork Bolognese');
  assert.strictEqual(r.sellingPrice, 165);
  assert.strictEqual(r.ingredients[0].name, 'Pork - minced');
  assert.strictEqual(r.ingredients.length, 17);
  assert.strictEqual(r.utility.length, 3);
  assert.strictEqual(r.usualYield, 22);
});

test('note parser reads the 7/10 note', () => {
  const sh = defaultShorthand();
  const { batches, problems } = parseNote(NOTE, sh, TODAY);
  assert.deepStrictEqual(problems, []);
  assert.strictEqual(batches.length, 1);
  assert.strictEqual(batches[0].dishTab, 'Polished Pork Bolognese');
  assert.strictEqual(batches[0].yield, 21);
  assert.strictEqual(batches[0].lines.length, 5);
  assert.strictEqual(batches[0].date.toISOString().slice(0, 10), '2026-10-07');
  assert.ok(looksLikeAttempt(NOTE));
  assert.ok(!looksLikeAttempt('see you at 7 for dinner'));
});

test('note parser handles several batches and "21 servings"', () => {
  const sh = defaultShorthand();
  const { batches } = parseNote('7/10 bolo\nmeat 1.2kg\n21 servings\n\nragu\nmeat 900\nyield 14', sh, TODAY);
  assert.strictEqual(batches.length, 2);
  assert.strictEqual(batches[0].lines[0].qty, 1200);
  assert.strictEqual(batches[0].yield, 21);
  assert.strictEqual(batches[1].dishTab, 'Noir Ragu');
  assert.strictEqual(batches[1].date.toISOString().slice(0, 10), '2026-10-07');
});

test('shorthand tab rows add and override keywords', () => {
  const sh = applyShorthandRows(defaultShorthand(), [['Type', 'Short', 'Full name'], ['Ingredient', 'tp', 'Tomato Paste'], ['Dish', 'bol', 'Polished Pork Bolognese']]);
  assert.strictEqual(sh.ingredients.get('tp'), 'Tomato Paste');
  assert.strictEqual(sh.dishes.get('bol'), 'Polished Pork Bolognese');
  assert.strictEqual(sh.dishes.get('bolo'), 'Polished Pork Bolognese');
});

test('an edited utility quantity (a faster cook) lowers the utility cost', () => {
  const sh = defaultShorthand();
  const recipe = parseDishTab(bologneseRows);
  const book = buildPriceBook({ priceLogRows: priceLog, today: TODAY });
  const { batches } = parseNote(NOTE, sh, TODAY);
  const base = costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: book });
  const stove = recipe.utility.find((u) => /stove/i.test(u.name));
  const { normName } = require('../lib/priceBook');
  const fast = costBatch({ batch: { ...batches[0], utilityQty: { [normName(stove.name)]: stove.qty / 2 } }, recipe, shorthand: sh, priceBook: book });
  assert.ok(fast.utilityCost < base.utilityCost);
  assert.strictEqual(fast.lines.find((l) => l.name === stove.name).qty, stove.qty / 2);
});

test('7/10 bolognese costs 614.69 / 29.27 per portion', () => {
  const sh = defaultShorthand();
  const recipe = parseDishTab(bologneseRows);
  const book = buildPriceBook({ priceLogRows: priceLog, today: TODAY });
  const { batches } = parseNote(NOTE, sh, TODAY);
  const r = costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: book });
  assert.strictEqual(r.yield, 21);
  assert.strictEqual(r.ingredientCost, 544.59);
  assert.strictEqual(r.utilityCost, 21.87);
  assert.strictEqual(r.packagingCost, 48.24);
  assert.strictEqual(r.total, 614.69);
  assert.strictEqual(r.perPortion, 29.27);
  assert.strictEqual(r.foodCostPct, 17.7);
  const cups = r.lines.find((l) => l.name === 'Packaging Cup (12oz)');
  assert.strictEqual(cups.qty, 21);
  const reheat = r.lines.find((l) => /reheating/.test(l.name));
  assert.strictEqual(reheat.qty, 21);
  const pork = r.lines.find((l) => l.name === 'Pork - minced');
  assert.strictEqual(pork.qty, 1000);
  assert.strictEqual(pork.unitCost, 0.13);
  assert.strictEqual(pork.priceDate, '25/09/2026');
  assert.deepStrictEqual(r.notes, ['Meat read as Pork - minced']);
  assert.deepStrictEqual(r.flags, []);
});

test('backfilling a later purchase does not change an earlier batch', () => {
  const sh = defaultShorthand();
  const recipe = parseDishTab(bologneseRows);
  const { batches } = parseNote(NOTE, sh, TODAY);
  const before = costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: buildPriceBook({ priceLogRows: priceLog.filter((r) => r[0] !== '20/10/2026'), today: TODAY }) });
  const after = costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: buildPriceBook({ priceLogRows: priceLog, today: TODAY }) });
  assert.strictEqual(before.total, after.total);
});

test('flags: low yield, missing yield, unknown ingredient, price jump', () => {
  const sh = defaultShorthand();
  const recipe = parseDishTab(bologneseRows);
  const book = buildPriceBook({ priceLogRows: priceLog, today: TODAY });
  const low = costBatch({ batch: parseNote('7/10\nbolo\nmeat 300\nyield 8', sh, TODAY).batches[0], recipe, shorthand: sh, priceBook: book });
  assert.ok(low.flags.some((f) => /Low yield/.test(f)));
  const noYield = costBatch({ batch: parseNote('7/10\nbolo\nmeat 1000', sh, TODAY).batches[0], recipe, shorthand: sh, priceBook: book });
  assert.strictEqual(noYield.perPortion, null);
  assert.ok(noYield.flags.some((f) => /No yield/.test(f)));
  const unknown = costBatch({ batch: parseNote('7/10\nbolo\nzzz 50\nyield 21', sh, TODAY).batches[0], recipe, shorthand: sh, priceBook: book });
  assert.ok(unknown.flags.some((f) => /not recognised/.test(f)));
  const jumpBook = buildPriceBook({ priceLogRows: [...priceLog, ['06/10/2026', 'Onion', 90, '2000g', 2.0]], today: TODAY });
  const jump = costBatch({ batch: parseNote(NOTE, sh, TODAY).batches[0], recipe, shorthand: sh, priceBook: jumpBook });
  assert.ok(jump.flags.some((f) => /Onion: price moved/.test(f)));
});

test('merged date cells: a blank date takes the date of the row above (Price Log only)', () => {
  const rows = [
    ['Shopping Date', 'Ingredient', 'Purchase Price', 'Purchase Unit', 'Cost per Recipe Unit'],
    ['01/10/2026', 'Onion', 60, '2000g', 0.03],
    ['', 'Garlic', 75, '1000g', 0.075],      // same trip as the onion row
    [undefined, 'Carrot', 20, '1000g', 0.02], // Google omits trailing empty cells
    ['05/10/2026', 'Milk', 99, '2000ml', 0.0495],
    ['', 'Butter', 100, '250g', 0.4],
  ];
  const book = buildPriceBook({ priceLogRows: rows, today: TODAY });
  assert.strictEqual(book.lookup('Garlic', utc(2026, 10, 1)).cost, 0.075);   // inherits 01/10
  assert.strictEqual(book.lookup('Carrot', utc(2026, 10, 1)).cost, 0.02);
  assert.ok(book.lookup('Butter', utc(2026, 10, 4)).missing);                // inherits 05/10, so not yet bought on 04/10
  assert.strictEqual(book.lookup('Butter', utc(2026, 10, 5)).cost, 0.4);
  assert.strictEqual(book.skipped.inherited, 3);
  // receipt rows never inherit
  const exp = buildPriceBook({ expenseRows: [['Shopping Date', 'Ingredient', 'Purchase Price', 'Purchase Unit'], ['01/10/2026', 'Onion', 60, '2000g'], ['', 'Garlic', 75, '1000g']], today: TODAY });
  assert.ok(!exp.lookup('Garlic', utc(2026, 10, 7)));
  assert.strictEqual(exp.skipped.noDate, 1);
});

test('ms in a cook note means the mushroom line of the recipe', () => {
  const { findRecipeIngredient } = require('../lib/costBatch');
  const { defaultShorthand } = require('../lib/aliases');
  const recipe = { dish: 'Red Wine Beef Stew', ingredients: [{ name: 'Beef - chuck roll' }, { name: 'Onion' }, { name: 'Mushroom - white' }] };
  assert.strictEqual(findRecipeIngredient('Ms', recipe, defaultShorthand()).line.name, 'Mushroom - white');
});

test('a stew yield can be typed with the word yield, commas, or words for the sizes', () => {
  const { parseNote } = require('../lib/noteParser');
  const { defaultShorthand } = require('../lib/aliases');
  const sh = defaultShorthand();
  for (const tail of ['Yield 6l 4r', 'yield 6L, 4R', 'yield: 4r 6l', 'yielded 6 large and 4 regular', '6l 4r yield', 'y 6l 4r']) {
    const r = parseNote(`20/11\nRws\nMeat 1000\n${tail}`, sh);
    assert.deepStrictEqual(r.problems, [], tail);
    const got = Object.fromEntries(r.batches[0].sizeCounts.map((z) => [z.name, z.count]));
    assert.deepStrictEqual(got, { Large: 6, Regular: 4 }, tail);
  }
  const done = parseNote('Rws 20/11 yield 6l 4r', sh);
  assert.deepStrictEqual(done.problems, []);
});

test('a note accepts the pack-out words before or after the counts, and a single letter finds the one matching ingredient', () => {
  const { parseNote } = require('../lib/noteParser');
  const { findRecipeIngredient } = require('../lib/costBatch');
  const { defaultShorthand } = require('../lib/aliases');
  const sh = defaultShorthand();
  for (const tail of ['portions r9 l4', 'portions 9r 4l', '9r 4l portions', 'r9 l4 portions']) {
    const r = parseNote(`11/11\nDbs\nMeat 1608\n${tail}`, sh);
    assert.deepStrictEqual(r.problems, [], tail);
    assert.deepStrictEqual(r.batches[0].sizeCounts, [{ name: 'Regular', count: 9 }, { name: 'Large', count: 4 }], tail);
  }
  const recipe = { dish: 'Dark beer Stew', ingredients: [{ name: 'Beef - chuck roll' }, { name: 'Onion' }, { name: 'Potato' }, { name: 'Bay leaf' }] };
  assert.strictEqual(findRecipeIngredient('P', recipe, sh).line.name, 'Potato');
  const two = { dish: 'X', ingredients: [{ name: 'Potato' }, { name: 'Paprika' }] };
  const amb = findRecipeIngredient('P', two, sh);
  assert.strictEqual(amb.line, null);
  assert.deepStrictEqual(amb.ambiguous, ['Potato', 'Paprika']);
});

test('Spicy Rosso is a batch dish with its own shorthand', () => {
  const { batchDishOf } = require('../lib/dishes');
  const sh = defaultShorthand();
  assert.strictEqual(sh.dishes.get('rosso'), 'Bacon Pomodoro');
  assert.strictEqual(batchDishOf('Spicy Rosso - Cured Bacon Tomato Sauce Pasta'), 'Bacon Pomodoro');
});

test('Braised Lamb shank is a batch dish with its own shorthand', () => {
  const sh = defaultShorthand();
  assert.strictEqual(sh.dishes.get('lamb'), 'Braised Lamb shank');
  assert.strictEqual(sh.dishes.get('shank'), 'Braised Lamb shank');
  assert.strictEqual(sh.dishes.get('ls'), 'Braised Lamb shank');
  assert.strictEqual(require('../lib/dishes').batchDishOf('Slow-Braised Lamb Shank'), 'Braised Lamb shank');
  const seed = require('../data/recipes.json');
  assert.ok(seed.dishes.some((d) => d.dish === 'Slow-Braised Lamb Shank' && d.lines.some((l) => /42 minutes/.test(l))));
});

test('an ingredient marked free costs 0 on that batch only', () => {
  const sh = defaultShorthand();
  const recipe = parseDishTab(bologneseRows);
  const book = buildPriceBook({ priceLogRows: priceLog, today: TODAY });
  const { batches } = parseNote(NOTE, sh, TODAY);
  const base = costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: book });
  const onion = base.lines.find((l) => l.type === 'Ingredient' && /^onion/i.test(l.name));
  assert.ok(onion && onion.lineCost > 0);
  const free = costBatch({ batch: { ...batches[0], lines: batches[0].lines.map((l) => (/^o$/i.test(l.token) ? { ...l, free: true } : l)) }, recipe, shorthand: sh, priceBook: book });
  const freeOnion = free.lines.find((l) => l.type === 'Ingredient' && /^onion/i.test(l.name));
  assert.strictEqual(freeOnion.lineCost, 0);
  assert.match(freeOnion.priceSource, /^Free/);
  assert.ok(Math.abs((base.ingredientCost - free.ingredientCost) - onion.lineCost) < 0.01);
  // the next batch, with no free mark, is costed normally
  assert.ok(costBatch({ batch: batches[0], recipe, shorthand: sh, priceBook: book }).lines.find((l) => /^onion/i.test(l.name)).lineCost > 0);
});

test('matchStock: spaces, hyphens, capitals and one letter slips never split a Stock item', () => {
  const { matchStock } = require('../lib/overheads');
  const stock = [{ itemName: 'A&W Rootbeer', unit: 'can' }, { itemName: 'Coke Original', unit: 'can' }, { itemName: 'Coke Zero Zero', unit: 'can' }, { itemName: "Campbell's - Chicken Mushroom", unit: 'tin' }, { itemName: "Campbell's - Mushroom", unit: 'tin' }];
  const hit = (t) => (matchStock(t, stock).hit || {}).itemName || null;
  assert.strictEqual(hit('A&W Root Beer'), 'A&W Rootbeer');
  assert.strictEqual(hit('a&w root-beer'), 'A&W Rootbeer');
  assert.strictEqual(hit('A&W Rootbear'), 'A&W Rootbeer');
  assert.strictEqual(hit('coke-original'), 'Coke Original');
  assert.strictEqual(hit('CokeOriginal'), 'Coke Original');
  assert.strictEqual(hit("Campbell's chicken mushroom"), "Campbell's - Chicken Mushroom");
  assert.strictEqual(hit("Campbells - Mushroom"), "Campbell's - Mushroom");
  assert.strictEqual(hit('Coke'), null); // three Coke items could fit, it never guesses
});
