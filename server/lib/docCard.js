// Recipe card from the recipe text. The cook page, the LINE cook note and the stock deduction all read a dish's "card" (the lines
// with their amounts). The card has always come from the dish tab in Merlin's numbers (read only). This puts the amounts of the
// recipe text (Lily's Google Doc, as saved on the Recipes page) on top of that card, so one edit of the doc moves the Recipes page,
// the cost and the stock together.
//
// Rules (Lily, recipe card rule): a line the recipe text names takes the recipe text's amount. A line the recipe text does not name
// stays at the tab's amount. A recipe line the tab does not have is added. A line whose unit cannot be matched (grams against
// pieces, a spoon with no grams) keeps the tab's amount, and is listed in `notes` so nothing changes quietly.

const { normName } = require('./priceBook');

const keyOf = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');

// cook tab name -> the dish name on the Recipes page, where keyOf does not already match
const TAB_TO_DISH = { 'dark beer stew': 'Dark Beer Beef Stew', 'creamy chicken soup': 'Creamy Chicken Comfort Soup', 'braised lamb shank': 'Slow-Braised Lamb Shank' };

// Names the recipe text uses -> the ingredient name on the books, with the other names that mean the same ingredient on a tab.
// First match wins, so the longer phrases come first.
const NAMES = [
  [/campbell.*chicken|chicken (?:and|&) mushroom/, "Campbell's - Chicken mushroom", []],
  [/campbell|cream of mushroom/, "Campbell's - Mushroom", []],
  [/chuck roll/, 'Beef - chuck roll', ['Beef - chuck cube']],
  [/brisket/, 'Beef - brisket', []],
  [/minced pork|pork mince/, 'Pork - minced', []],
  [/pork shoulder/, 'Pork - sholder', ['Pork - collar']],
  [/lamb shank/, 'Lamb - shank', []],
  [/chicken thigh/, 'Chicken - thigh', []],
  [/bacon steak/, 'Bacon steak', []],
  [/bacon/, 'Homestyle bacon', ['Smoked Bacon']],
  [/sausage/, 'Spicy Sausage', []],
  [/onion/, 'Onion', []],
  [/celery/, 'Celery', []],
  [/carrot/, 'Carrot', []],
  [/garlic/, 'Garlic', []],
  [/mushroom/, 'Mushroom - white', ['Mushroom - brown']],
  [/broccoli/, 'Broccoli', []],
  [/potato/, 'Potato', ['Potatoes']],
  [/peas/, 'Green peas', []],
  [/tomato paste/, 'Tomato Paste', []],
  [/balsamic/, 'Balsamic Vinegar', []],
  [/anchov/, 'Anchovies', []],
  [/worcestershire/, 'Worcestershire Sauce', []],
  [/red wine|^wine/, 'Wine - Red - blend', ['Wine - Red']],
  [/beef.*(?:stock|cube)|(?:stock|cube).*beef/, 'Knorr cube - beef', []],
  [/pork.*(?:stock|cube)|(?:stock|cube).*pork/, 'Knorr cube - pork full', ['Knorr cube - pork']],
  [/knorr cube|stock cube/, 'Knorr cube - pork full', ['Knorr cube - pork'], 'no flavour in the recipe text, pork used'],
  [/chiangmai winter|spacecraft|stout/, 'Stout', ['Spacecraft', 'Chiangmai Winter']],
  [/msg|ajinomoto/, 'Ajinomoto', []],
  [/allspice/, 'Allspice', []],
  [/thyme/, 'Thyme', []],
  [/bay leaf|bay leaves/, 'Bay leaf', []],
  [/black pepper|^pepper/, 'Black pepper', []],
  [/^salt/, 'Salt', []],
  [/flour/, 'All-Purpose Flour', []],
  [/butter/, 'Butter', []],
  [/olive oil/, 'Oil', ['Olive oil']],
  [/^oil/, 'Oil', ['Olive oil']],
  [/brown sugar/, 'Brown sugar', []],
  [/nutmeg/, 'Nutmeg', []],
  [/oregano/, 'Oregano', []],
  [/chilli flakes|chili flakes/, 'Thai Chilli Flakes', []],
  [/pecorino/, 'Cheese - Pecorino', []],
  [/milk/, 'Milk', ['milk']],
  [/pelati|polpa/, 'Pelati', ['Polpa', 'Mutti polpa']],
  [/smoked paprika/, 'Paprika - smoked', []],
  [/rosemary/, 'Fresh Rosemary', []],
];
const SKIP = /^(water|ice)\b/;

// grams in a level spoon, used only when the recipe text gives no grams and the tab has no line to keep
const SPOON_G = { Salt: 6, 'Black pepper': 2.3, Ajinomoto: 4.5, 'Brown sugar': 4, Oregano: 0.7, Thyme: 1.4, Nutmeg: 2.2, Oil: 14 };

const UNIT_CLASS = (u) => {
  const x = String(u || '').toLowerCase();
  if (/^(g|kg)$/.test(x)) return 'mass';
  if (/^(ml|l)$/.test(x)) return 'volume';
  if (/^(tsp|tbsp)$/.test(x)) return 'spoon';
  if (!x) return '';
  return 'count';
};
const toBase = (n, u) => (/^kg$/i.test(u) || /^l$/i.test(u) ? n * 1000 : /^tbsp$/i.test(u) ? n : n);

function num(s) {
  const t = String(s).replace(/,/g, '');
  if (/^\d+\/\d+$/.test(t)) { const [a, b] = t.split('/'); return Number(a) / Number(b); }
  return Number(t);
}

// Splits on commas and plus signs that are not inside brackets and not inside a number (1,600g).
function fragments(text) {
  const out = []; let depth = 0; let cur = '';
  const s = String(text);
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (c === '(') depth++; if (c === ')') depth = Math.max(0, depth - 1);
    const digitComma = c === ',' && /\d/.test(s[i - 1] || '') && /\d/.test(s[i + 1] || '');
    if (depth === 0 && ((c === ',' && !digitComma) || c === '+' || c === ';')) { out.push(cur); cur = ''; } else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

const AMOUNT = /(\d+\/\d+|\d[\d,]*(?:\.\d+)?)\s*(kg|g|ml|l|tsp|tbsp|tablespoons?|pcs|pieces?|cans?|whole|cloves?|fillets?|cubes?|legs?|sprigs?|leaves)?(?![a-z])/i;
const hasName = (s) => s.replace(AMOUNT, ' ').replace(/\(.*?\)/g, ' ').replace(/\b(split|finely|minced|diced|cut|trimmed|salted|chopped|total|of|the|and|for|into|inch|cm|g|ml|tsp|tbsp)\b/gi, ' ').replace(/[^a-z]+/gi, ' ').trim().length >= 3;

// One fragment -> { name, amounts: [{n, unit}] } or null. amounts[0] is the main amount, then any bracketed grams.
function parseFragment(frag) {
  let f = frag.replace(/\*\*/g, '').replace(/_/g, '').trim();
  const brackets0 = [...f.matchAll(/\((?:~|approx\.?\s*)?(\d[\d,]*(?:\.\d+)?)\s*(g|ml)\)/gi)].map((m) => ({ n: num(m[1]), unit: m[2].toLowerCase() }));
  // a bracketed note can hold a colon or a slash (Split: 0.5 tsp / 1 tsp), so it is set aside before the label is read
  const loose = f.replace(/\([^)]*\)?/g, ' ').replace(/\([^)]*$/g, ' ');
  f = loose.replace(/\bsplit\b.*$/i, ' ');
  if (f.includes(':')) {
    const i = f.lastIndexOf(':');
    const left = f.slice(0, i); const right = f.slice(i + 1);
    f = hasName(right) ? right : `${left.split(':').pop()} ${right}`;
  }
  const brackets = brackets0;
  const bare = f.replace(/\bsplit\b.*$/i, ' ');
  const m = bare.match(AMOUNT);
  if (!m) return null;
  let unit = (m[2] || '').toLowerCase();
  if (/^tablespoons?$/.test(unit)) unit = 'tbsp';
  const n = num(m[1]);
  const name = bare.replace(AMOUNT, ' ').replace(/\b(whole|cans?)\b/gi, ' ').replace(/[*~]/g, ' ').replace(/\s+/g, ' ').trim();
  const amounts = [{ n, unit: unit || 'piece' }, ...brackets];
  return { name: name.toLowerCase(), original: f.replace(/\s+/g, ' ').trim(), amounts };
}

// Lines of recipe text -> [{ canonical, group, amounts, original }], plus what could not be read.
function parseText(lines) {
  const entries = []; const notes = [];
  for (const raw of lines || []) {
    const line = String(raw).replace(/\*\*/g, '').trim();
    if (/^II\./.test(line)) break;
    if (!/^[*•-]\s/.test(line) && !/^\d/.test(line)) continue;
    const body = line.replace(/^[*•-]\s+/, '');
    const head = body.indexOf(':') > -1 && !/\d/.test(body.slice(0, body.indexOf(':'))) ? body : body;
    for (const frag of fragments(head)) {
      const p = parseFragment(frag);
      if (!p) continue;
      if (SKIP.test(p.name)) continue;
      const hit = NAMES.find(([re]) => re.test(p.name));
      if (!hit) { if (p.name.replace(/\b(cut|trimmed|split|into|inch|finely|minced|diced)\b/g, '').replace(/[^a-z]/g, '').length < 4) continue; notes.push(`"${p.original}" is not matched to an ingredient, left off the card.`); continue; }
      if (hit[3]) notes.push(`${p.original}: ${hit[3]}.`);
      entries.push({ canonical: hit[1], group: [hit[1], ...hit[2]].map(normName), amounts: p.amounts, original: p.original });
    }
  }
  return { entries, notes };
}

// The amount of an entry in the unit class the card line uses, or null.
function amountFor(entry, unit, spoonName) {
  const cls = UNIT_CLASS(unit);
  const cand = entry.amounts.map((a) => ({ ...a, cls: UNIT_CLASS(a.unit) }));
  const hit = cand.find((a) => a.cls === cls || (cls === 'count' && a.cls === 'count'));
  if (hit && hit.cls !== 'spoon') return toBase(hit.n, hit.unit);
  if (!cls) { const g = cand.find((a) => a.cls === 'mass' || a.cls === 'volume'); return g ? toBase(g.n, g.unit) : null; }
  return null;
}

// recipe: what parseDishTab returned for the tab. dishLines: the recipe text of the dish. units: Map(normName -> 'g'|'ml'|'piece'...) optional.
function overlayLines(recipe, dishLines, units) {
  const { entries, notes } = parseText(dishLines);
  const out = { ...recipe, ingredients: recipe.ingredients.map((l) => ({ ...l })) };
  const used = new Set();
  const byName = new Map(out.ingredients.map((l) => [normName(l.name), l]));
  const changes = [];
  const sums = new Map();   // card line name -> { total, cls, unit }
  const fresh = [];         // entries with no card line yet

  for (const e of entries) {
    const line = e.group.map((g) => byName.get(g)).find(Boolean);
    if (line) {
      const v = amountFor(e, line.unit, line.name);
      if (v === null) { notes.push(`${e.original}: unit does not fit the card line ${line.name} (${line.qty}${line.unit}), card amount kept.`); continue; }
      const cur = sums.get(line.name) || { total: 0 };
      cur.total += v; sums.set(line.name, cur);
      used.add(line.name);
    } else fresh.push(e);
  }
  for (const [name, s] of sums) {
    const line = byName.get(normName(name));
    const q = Math.round(s.total * 100) / 100;
    if (q !== line.qty) changes.push(`${line.name}: ${line.qty} to ${q}${line.unit}`);
    line.qty = q;
  }
  // recipe lines the card does not have
  const added = new Map();
  for (const e of fresh) {
    const kind = units && units.get(normName(e.canonical));
    const want = kind === 'ml' ? 'ml' : kind === 'g' ? 'g' : '';
    let a = want ? e.amounts.find((x) => UNIT_CLASS(x.unit) === (want === 'ml' ? 'volume' : 'mass')) : null;
    if (!a) a = e.amounts.find((x) => UNIT_CLASS(x.unit) === 'mass' || UNIT_CLASS(x.unit) === 'volume') || e.amounts[0];
    let q = toBase(a.n, a.unit); let unit = /^(kg)$/i.test(a.unit) ? 'g' : /^l$/i.test(a.unit) ? 'ml' : a.unit;
    if (UNIT_CLASS(unit) === 'spoon') {
      const g = SPOON_G[e.canonical];
      if (!g) { notes.push(`${e.original}: a spoon amount with no grams, left off the card.`); continue; }
      q = Math.round(a.n * (unit === 'tbsp' ? 3 : 1) * g * 100) / 100; unit = 'g';
    }
    const prev = added.get(e.canonical);
    if (prev) { prev.qty = Math.round((prev.qty + q) * 100) / 100; continue; }
    if (UNIT_CLASS(unit) === 'count') unit = /^cans?$/i.test(unit) ? 'can' : 'piece';
    const line = { name: e.canonical, qty: Math.round(q * 100) / 100, unit, sheetCost: null, fromText: true };
    added.set(e.canonical, line); out.ingredients.push(line); changes.push(`${line.name}: added ${line.qty}${line.unit}`);
  }
  if (recipe.noTab) notes.push('This dish has no tab in Merlin\'s numbers, so packaging and utility are not on the card.');
  out.cardNotes = notes; out.cardChanges = changes;
  return out;
}

let textCache = { at: 0, dishes: null };
async function loadDishes() {
  if (Date.now() - textCache.at < 60000 && textCache.dishes) return textCache.dishes;
  const store = require('./recipeStore');
  const doc = await store.load(require('../data/recipes.json'));
  textCache = { at: Date.now(), dishes: doc.dishes || [] };
  return textCache.dishes;
}
const invalidate = () => { textCache = { at: 0, dishes: null }; };

function dishForTab(tab, dishes) {
  const k = keyOf(tab);
  const direct = dishes.find((d) => keyOf(d.dish) === k);
  if (direct) return direct;
  const mapped = TAB_TO_DISH[String(tab).toLowerCase().trim()];
  return mapped ? dishes.find((d) => keyOf(d.dish) === keyOf(mapped)) || null : null;
}

async function overlay(tab, recipe, { units } = {}) {
  if (/^off$/i.test(process.env.RECIPE_CARD_FROM_DOC || '')) return recipe;
  const dish = dishForTab(tab, await loadDishes());
  if (!dish || !dish.lines || dish.lines.length < 3) return recipe;
  return overlayLines(recipe, dish.lines, units);
}

module.exports = { overlay, overlayLines, parseText, fragments, parseFragment, invalidate, dishForTab, NAMES };
