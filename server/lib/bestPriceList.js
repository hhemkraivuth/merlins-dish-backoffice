// Every item ever bought, grouped by category (not by shop), with the best price paid.
// Category: the one Lily set on the Stock page, else a guess from the name, else Ingredients.
const { parsePurchaseUnit, normName } = require('./priceBook');
const { formatDMY } = require('./dates');

const r2 = (n) => Math.round(Number(n) * 100) / 100;
const brandOf = (remarks) => ((String(remarks || '').match(/brand:\s*([^;]+)/i) || [])[1] || '').trim();

// price: what was paid, unit: what was bought ("900g"), perUnit: cost per g / ml / piece, per: 'g' | 'ml' | 'piece'
function entry(e) {
  const pu = parsePurchaseUnit(e.unitText);
  const per = pu && (pu.unit === 'g' || pu.unit === 'ml') ? pu.unit : 'piece';
  return {
    price: e.price === null || e.price === undefined ? null : r2(e.price), unit: e.unitText || '', perUnit: e.cost, per,
    // per kg or per litre reads better than 0.13 per g
    perBig: per === 'piece' ? r2(e.cost) : r2(e.cost * 1000), perBigUnit: per === 'g' ? 'kg' : per === 'ml' ? 'l' : 'piece',
    shop: e.shop || '', date: formatDMY(e.date), brand: brandOf(e.remarks),
  };
}

// priceBook: from liveData.loadPriceBook(); overrides: { normName: category }; guess: stockCounts.guessCategory; categories: the allowed names
function buildBestPriceList(priceBook, overrides = {}, guess = () => '', categories = [], hidden = []) {
  const by = new Map(); const off = new Set(hidden.map(normName)); const hiddenItems = [];
  for (const { name, best, latest } of priceBook.best()) {
    if (off.has(normName(name))) { hiddenItems.push(name); continue; }
    const o = overrides[normName(name)];
    const cat = categories.includes(o) ? o : (guess(name) || 'Ingredients');
    if (!by.has(cat)) by.set(cat, []);
    const b = entry(best); const l = entry(latest);
    by.get(cat).push({ name, best: b, latest: l, dearer: l.perUnit > b.perUnit * 1.005 ? r2(((l.perUnit - b.perUnit) / b.perUnit) * 100) : 0 });
  }
  const order = [...categories, ...[...by.keys()].filter((c) => !categories.includes(c))];
  const categoriesOut = order.filter((c) => by.has(c)).map((c) => ({ name: c, items: by.get(c).sort((a, b) => a.name.localeCompare(b.name)) }));
  Object.defineProperty(categoriesOut, 'hidden', { value: hiddenItems.sort((a, b) => a.localeCompare(b)), enumerable: false });
  return categoriesOut;
}

module.exports = { buildBestPriceList };
