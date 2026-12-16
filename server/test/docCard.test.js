const test = require('node:test');
const assert = require('node:assert');
const { overlayLines, parseText, fragments } = require('../lib/docCard');

const card = (rows) => ({ ingredients: rows.map(([name, qty, unit]) => ({ name, qty, unit, sheetCost: 1 })), packaging: [], utility: [], portionWeights: {} });
const text = (s) => s.split('\n');

test('fragments keep 1,600g whole and split on commas and plus signs outside brackets', () => {
  assert.deepStrictEqual(fragments('1,600g Chuck Roll (3.5cm, salted), 60g Garlic + 2 Beef Stock Cubes'), ['1,600g Chuck Roll (3.5cm, salted)', '60g Garlic', '2 Beef Stock Cubes']);
});

test('recipe amounts replace card amounts, untouched lines stay', () => {
  const r = overlayLines(card([['Beef - chuck roll', 1500, 'g'], ['Butter', 110, 'g'], ['All-Purpose Flour', 104, 'g'], ['Oil', 20, 'g'], ['Wine - Red - blend', 480, 'ml']]),
    text('**I. Ingredients**\n* **Beef:** 1,600g Chuck Roll (salted)\n* **Liquid:** 550ml Red Wine (Cab Sauv), 2,600ml Water (Split: braise 1,000ml/ finish 1,600ml)\n* **Beurre Manié:** 125g Flour +60g Butter mixed\n**II. Method**'));
  const q = Object.fromEntries(r.ingredients.map((l) => [l.name, l.qty]));
  assert.strictEqual(q['Beef - chuck roll'], 1600);
  assert.strictEqual(q['Wine - Red - blend'], 550);
  assert.strictEqual(q['All-Purpose Flour'], 125);
  assert.strictEqual(q.Butter, 60);
  assert.strictEqual(q.Oil, 20);   // not in the text, stays
  assert.ok(!r.ingredients.some((l) => /water/i.test(l.name)));
});

test('a spoon with no grams keeps the card amount and says so; fractions read right', () => {
  const r = overlayLines(card([['Ajinomoto', 8.55, 'g'], ['Allspice', 0.5, 'g']]), text('* **Umami:** 1.5 tsp MSG, 1/4 tsp Allspice (0.5g)\n**II. Method**'));
  assert.strictEqual(r.ingredients[0].qty, 8.55);
  assert.strictEqual(r.ingredients[1].qty, 0.5);
  assert.ok(r.cardNotes.some((n) => /MSG/.test(n)));
});

test('a count in the text does not overwrite a card line in grams (chicken stays in grams)', () => {
  const r = overlayLines(card([['Chicken - thigh', 408, 'g']]), text('* Meat: 3 Chicken Thighs (skin-on)\n**II.**'));
  assert.strictEqual(r.ingredients[0].qty, 408);
});

test('the same ingredient named twice adds up (Tuscan carrot)', () => {
  const r = overlayLines(card([['Carrot', 435, 'g']]), text('* Texture: 330g Carrot Batonnets, 440g Mushrooms\n* Foundation (Fine Dice): 270g Onion, 110g Carrot\n**II.**'));
  assert.strictEqual(r.ingredients[0].qty, 440);
});

test('a recipe line the card lacks is added, in grams from brackets when spoons are given', () => {
  const r = overlayLines(card([]), text('* Bacon Steak 8pcs, Oil 50g\n* Tomato Paste 75g, Knorr cube 1, MSG 1tsp (5g)\n* Brown Sugar 1.5 tsp (6g), Oregano 1/2 tsp (0.7g), Salt 1tsp\n* Pelati 1300g, water 600g\n**II.**'));
  const q = Object.fromEntries(r.ingredients.map((l) => [l.name, `${l.qty}${l.unit}`]));
  assert.strictEqual(q['Bacon steak'], '8piece');
  assert.strictEqual(q.Oil, '50g');
  assert.strictEqual(q.Ajinomoto, '5g');
  assert.strictEqual(q['Brown sugar'], '6g');
  assert.strictEqual(q.Oregano, '0.7g');
  assert.strictEqual(q.Salt, '6g');
  assert.strictEqual(q.Pelati, '1300g');
  assert.strictEqual(q['Knorr cube - pork full'], '1piece');
  assert.ok(!('Water' in q));
});

test('a tab that names Polpa is not given a second Pelati line, and stout brands share one line', () => {
  const r = overlayLines(card([['Polpa', 800, 'g'], ['Spacecraft', 2, 'can']]), text('* Base: 900g Mutti Polpa\n* Liquid: 1 Chiangmai Winter can split: 400ml Braise/90ml Cold Finish\n**II.**'));
  assert.strictEqual(r.ingredients.length, 2);
  assert.strictEqual(r.ingredients[0].qty, 900);
  assert.strictEqual(r.ingredients[1].qty, 1);
});

test('nothing in the text leaves the card exactly as it was', () => {
  const base = card([['Onion', 100, 'g']]);
  assert.deepStrictEqual(overlayLines(base, text('**II. Method**')).ingredients, base.ingredients);
  assert.strictEqual(parseText([]).entries.length, 0);
});

test('a dish with no tab says so in the notes', () => {
  const r = overlayLines({ ...card([]), noTab: true }, text('* Pelati 1300g\n**II.**'));
  assert.ok(r.cardNotes.some((n) => /no tab/i.test(n)));
});
