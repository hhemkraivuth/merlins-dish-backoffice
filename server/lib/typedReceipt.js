// Reads receipts Lily types herself. Examples:
//
//   18/10
//   minced pork 1000g 110thb
//   onion 2kg 90thb
//
//   5/10
//   at Makro
//   celery 2kg, 138thb
//   pelati, 2550g, 275
//   campbells - mushroom 4 cans, 520
//
// A date line applies to the lines below it until the next date line. "18/10 minced pork 1000g 110thb"
// on one line also works. The price either ends in thb, baht or ฿, or comes after a comma. That is what
// tells a receipt apart from a cook note (cook notes have no price and no commas).

const { parseDate } = require('./dates');
const { parsePurchaseUnit } = require('./priceBook');
const { isContainerWord } = require('./packSizes');

const { splitForeignTail, toBaht, note: fxNoteText } = require('./fx');
const { paidLine } = require('./payers');
const DATE_LINE = /^\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?$/;
const NUM = '(\\d+(?:[.,]\\d+)?)';
// kg, g, ml, litres, pieces, and things counted by the container (cans, bottles, bags and so on)
const UNIT = '(kg|gm|grams?|g|ml|ltr|l|pieces?|pcs?|packs?|sets?|cans?|tins?|bottles?|jars?|bags?|boxes|box|sachets?|cartons?|bunch|heads?|trays?|rolls?|loaves|loaf|p)(?![a-z])';
// Price either carries thb / baht / ฿, or comes after a comma ("celery 2kg, 138"). Commas around the quantity are fine.
const WITH_MARK = new RegExp(`^(.+?)[,\\s]+${NUM}\\s*(?:${UNIT})?[,\\s]+(?:฿\\s*${NUM}|${NUM}\\s*(?:thb|baht|฿))$`, 'i');
const WITH_COMMA = new RegExp(`^(.+?)[,\\s]+${NUM}\\s*(?:${UNIT})?\\s*,\\s*${NUM}$`, 'i');

// A bare price after a quantity that has a unit: "milk 2000ml 99.75", "carrot 809g 9". The unit is required here, so a cook note line
// such as "Meat 1000" is never mistaken for a receipt line.
const WITH_BARE = new RegExp(`^(.+?)[,\\s]+${NUM}\\s*${UNIT}[,\\s]+${NUM}$`, 'i');

// "minced pork 1000g 110thb" / "pelati, 2550g, 275" -> { name, qtyText, unitText, price } or null
// Multipacks: "120gx3" and "3x120g" mean 360g in all. The price on the line is the total for the whole lot.
const MP_UNIT = '(kg|gm|grams?|g|ml|ltr|l)';
function expandMultipack(t, out) {
  const fmt = (n) => String(Math.round(n * 1000) / 1000);
  let m = t.match(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${MP_UNIT}\\s*[x×]\\s*(\\d+)(?![\\d.,a-z])`, 'i'));
  if (m) { if (out) out.count = Number(m[3]); return t.replace(m[0], `${fmt(Number(m[1].replace(',', '.')) * Number(m[3]))}${m[2]}`); }
  m = t.match(new RegExp(`(?<![\\d.,])(\\d+)\\s*[x×]\\s*(\\d+(?:[.,]\\d+)?)\\s*${MP_UNIT}(?![a-z])`, 'i'));
  if (m) { if (out) out.count = Number(m[1]); return t.replace(m[0], `${fmt(Number(m[1]) * Number(m[2].replace(',', '.')))}${m[3]}`); }
  return t;
}

// Packaging is bought by the piece, and the size is part of what it is: "packaging box 1500ml x 50, 226" is 50 boxes of 1500ml, not 75000ml.
const PACK_NAME = /\b(packaging|box|boxes|cup|cups|lid|lids|container|containers|bowl|bowls|sleeve|sleeves|carton|cartons|sticker|stickers|label|labels)\b/i;
// "12x25pcs" or "12 packs of 25 pcs": 12 packs of 25, so 300 pieces. With "ea" the price is for one pack.
const PACKS_OF = /(?<![\d.,])(\d+)\s*(?:packs?\s*(?:of|[x×])|[x×])\s*(\d+)\s*(?:pcs|pieces|sets?)(?![a-z])/i;
function packSize(t, pack) {
  if (!PACK_NAME.test(t)) return t;
  const po = t.match(PACKS_OF);
  if (po) { if (pack) pack.count = Number(po[1]); return t.replace(po[0], `${Number(po[1]) * Number(po[2])}pcs`); }
  const SZ = '(ml|l|ltr|oz|cm)';
  return t
    .replace(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*${SZ}\\s*[x×]\\s*(\\d+)(?![\\d.,a-z])`, 'i'), '$1$2 $3pcs')
    .replace(new RegExp(`(?<![\\d.,])(\\d+)\\s*[x×]\\s*(\\d+(?:[.,]\\d+)?)\\s*${SZ}(?![a-z])`, 'i'), '$2$3 $1pcs');
}
function matchItem(line) {
  const packaging = PACK_NAME.test(String(line || ''));
  const pack = {};
  let t = packSize(String(line || '').trim(), pack);
  t = packaging ? t : expandMultipack(t, pack);
  // "454g x4 total 558thb" / "454g x4 558thb total": the word total says the price is for the whole lot, which is how a bare price is read anyway.
  // Only a price at the very end counts, so a product with Total in its name (Total 0% yoghurt) is left alone.
  let totalWord = false;
  const priceEnd = '฿?\\s*\\d+(?:[.,]\\d+)?\\s*(?:thb|baht|฿)?\\s*$';
  const before = t;
  t = t.replace(new RegExp(`[\\s,]+(?:in\\s+total|total)\\b[\\s,:=]*(?=${priceEnd})`, 'i'), ' ').replace(/[\s,]+(?:in\s+)?total\s*$/i, '').trim();
  if (t !== before.trim()) totalWord = true;
  // "2 cans, 16thb ea" / "16 each": the price is for one, not for the lot
  let each = false;
  const ea = t.match(/^(.*?)[\s,]*(?:\/\s*)?(?:ea\.?|each)$/i);
  if (ea && /\d/.test(ea[1].slice(-12))) { t = ea[1].trim(); each = !totalWord; }
  const m0 = matchItemPlain(t);
  // "500gx2 78 ea": the price is for each of the 2 packs, not for each of the 1000 grams.
  return m0 ? { ...m0, each, packCount: pack.count || 0 } : null;
}
function matchItemPlain(line) {
  const t = String(line || '').trim();
  let m = t.match(WITH_MARK);
  if (m) return { name: m[1], qtyText: m[2], unitText: m[3] || '', price: m[4] !== undefined ? m[4] : m[5] };
  m = t.match(WITH_COMMA);
  if (m) return { name: m[1], qtyText: m[2], unitText: m[3] || '', price: m[4] };
  m = t.match(WITH_BARE);
  if (m) return { name: m[1], qtyText: m[2], unitText: m[3], price: m[4] };
  return null;
}

const num = (s) => Number(String(s).replace(',', '.'));

// "minced pork" and "Pork - minced" are the same words in a different order.
function tokens(s) {
  // Apostrophes are dropped, not turned into a gap, so "Campbell's" and "campbells" are the same word.
  return String(s || '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9฀-๿]+/g, ' ').split(' ').filter((t) => t && t !== 'mutti').map((t) => t.replace(/([a-z])\1+/g, '$1'))
    // anchovy and anchovies, onion and onions: the plural is the same word
    .map((t) => (t.length > 3 && /ies$/.test(t) ? `${t.slice(0, -3)}y` : t.length > 3 && /s$/.test(t) && !/ss$/.test(t) ? t.slice(0, -1) : t));
}

// Edit distance where swapping two neighbouring letters counts as one slip ("pecroino" -> "pecorino").
function distance(a, b) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 0; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  }
  return d[a.length][b.length];
}
// One slip is allowed in a word of 4 to 7 letters, two in a longer one. Short words and numbers must be exact.
function slips(a, b) {
  if (a === b) return 0;
  if (Math.min(a.length, b.length) < 4 || /\d/.test(a + b)) return Infinity;
  const allowed = Math.max(a.length, b.length) >= 8 ? 2 : 1;
  const x = distance(a, b);
  return x <= allowed ? x : Infinity;
}

// Maps what Lily typed to the exact ingredient name in the Price Tracker, or says why it could not.
// Returns { name } on a match, { ambiguous: [names] } when several fit, {} when none do.
// Words Lily types for an ingredient that sits under another name in the Price Tracker.
const SHORT_NAMES = { msg: 'ajinomoto', 'bacon slice': 'homestyle bacon', 'bacon slices': 'homestyle bacon', 'bacon home style': 'homestyle bacon', 'bacon home-style': 'homestyle bacon' };
function matchIngredient(typed, catalogue = []) {
  const short = SHORT_NAMES[String(typed || '').trim().toLowerCase()];
  if (short && catalogue.some((n) => tokens(n).join(' ') === short)) typed = short;
  const want = tokens(typed);
  if (!want.length) return {};
  const sig = (t) => [...t].sort().join(' ');
  const wantSig = sig(want);

  const exact = catalogue.filter((n) => sig(tokens(n)) === wantSig);
  if (exact.length) return { name: exact[0] };

  const subset = (a, b) => a.every((t) => b.includes(t));
  const near = catalogue.filter((n) => {
    const have = tokens(n);
    return have.length && (subset(want, have) || subset(have, want));
  });
  if (near.length === 1) return { name: near[0] };
  if (near.length > 1) return { ambiguous: near.slice(0, 5) };

  // Short forms of long names: a typed word of 5+ letters may be the start of an ingredient word
  // ("worcester" for Worcestershire, "maison" for MaisonPerrier). Only runs when the whole word match above found nothing.
  const starts = (w, h) => w === h || (w.length >= 5 && h.length >= w.length + 2 && h.startsWith(w));
  const prefixed = catalogue.filter((n) => {
    const have = tokens(n);
    return have.length && want.every((w) => have.some((h) => starts(w, h)));
  });
  if (prefixed.length === 1) return { name: prefixed[0] };
  if (prefixed.length > 1) return { ambiguous: prefixed.slice(0, 5) };

  // Last resort, a spelling slip. Every typed word must be close to a word of the ingredient (or the other way round).
  const cost = (a, b) => {
    let total = 0;
    for (const t of a) {
      const best = Math.min(...b.map((u) => slips(t, u)));
      if (best === Infinity) return Infinity;
      total += best;
    }
    return total;
  };
  const scored = catalogue
    .map((n) => {
      const have = tokens(n);
      // Spaces in the wrong place ("en ziero" for "Eden Zero") are caught by comparing the words run together.
      const joined = slips(want.join(''), have.join(''));
      // A tie goes to the ingredient with the fewest words that were not typed: "chichen thigh" is Chicken - thigh, not Chicken - drum+thigh.
      const extra = have.filter((t) => !want.some((w) => slips(w, t) !== Infinity)).length;
      return { n, c: have.length ? Math.min(cost(want, have), cost(have, want), joined) + extra * 0.1 : Infinity };
    })
    .filter((x) => x.c !== Infinity)
    .sort((a, b) => a.c - b.c);
  if (!scored.length) return {};
  const top = scored.filter((x) => x.c === scored[0].c);
  if (top.length === 1) return { name: top[0].n, fuzzy: true };
  return { ambiguous: top.slice(0, 5).map((x) => x.n) };
}

// "at Makro", "shop: Makro", "shopped at Tops" -> "Makro". Applies to the items below it until the next shop or date line.
const SHOP_LINE = /^(?:shopped\s+at|shop|store|at)\s*[:\-]?\s+(\S.*)$/i;

// "potato 724 30.50": the g was left off. Two bare numbers on the end, the first 100 or more, are grams and price.
const NO_UNIT = /^(.*[a-z\u0E00-\u0E7F].*?)[\s,]+([1-9]\d{2,4})[\s,]+(\d{1,5}(?:\.\d{1,2})?)$/i;
const noUnit = (line) => (PACK_NAME.test(line) ? null : String(line).match(NO_UNIT));

// "paid 1871.60" under a shop's lines: what was really paid after campaign discounts. It is shared over those lines by their listed
// prices, so each item's cost per piece is the real one. "paid by kay" (who paid) is a different line.
const PAID_TOTAL = /^(?:total\s+paid|i\s+paid|paid(?:\s+total)?)\s*[:\-=]?\s*฿?\s*(\d{1,3}(?:,\d{3})+(?:\.\d+)?|\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?(?:\s+in\s+total)?$/i;

// Changes the block's prices to their share of what was paid. Returns a problem text when the amount cannot be right.
function sharePaid(block, paid, line) {
  if (!block.length) return `"${line}": there are no item lines above it to share it over`;
  const listed = Number(block.reduce((a, it) => a + it.price, 0).toFixed(2));
  if (!(listed > 0) || !(paid > 0) || paid < listed * 0.2 || paid > listed * 1.5) {
    return `"${line}" is too far from the listed total of ${listed}, so these ${block.length} lines were logged at their listed prices. Send "undo receipt" and check the amounts`;
  }
  let left = Math.round(paid * 100);
  block.forEach((it, i) => {
    const cents = i === block.length - 1 ? left : Math.round((it.price / listed) * paid * 100);
    left -= cents;
    const pu = parsePurchaseUnit(it.purchaseUnit);
    it.listedPrice = it.price;
    it.paidTotal = paid;
    it.listedTotal = listed;
    it.price = cents / 100;
    it.costPerUnit = Number((it.price / pu.qty).toFixed(5));
  });
  return '';
}

// Returns { items: [{ date, shop, typedName, qty, unit, purchaseUnit, price, costPerUnit }], problems, undated }
// undated is true when at least one item had no date line above it (the caller decides what date to use).
function parseTypedReceipt(text, today, opts = {}) {
  const items = [];
  let currentPayer = opts.paidBy || '';
  const problems = [];
  let currentDate = null;
  let currentShop = '';
  let undated = false;
  let pricesOnly = false;

  // The lines since the last date or shop line, and the "paid" total typed for them.
  let blockStart = 0;
  let blockPaid = null;
  function closeBlock() {
    if (blockPaid) {
      const bad = sharePaid(items.slice(blockStart), blockPaid.amount, blockPaid.line);
      if (bad) problems.push(bad);
    }
    blockPaid = null;
    blockStart = items.length;
  }

  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  function addItem(line) {
    // Foreign money ("sauce 500g 12eur") is turned into baht at the rate of the receipt's own day. The rate was fetched before this read.
    let fxNote = '';
    const f = splitForeignTail(line);
    if (f && f.ambiguous) { problems.push(`"${line}": a yen sign could be yen or yuan. Type the code instead, like 500jpy or 500cny`); return true; }
    if (f && matchItem(`${f.head} 1thb${f.suffix || ''}`)) {
      const day = currentDate || today;
      const info = opts.fx ? opts.fx(f.cur, day) : null;
      if (!info) { problems.push(`Couldn't get the ${f.cur} rate for "${line}", so it was not logged. Send it again in a few minutes, or type the baht price`); return true; }
      fxNote = fxNoteText(f.cur, f.amount, info);
      line = `${f.head} ${toBaht(f.amount, info.rate)}thb${f.suffix || ''}`;
    }
    let it = matchItem(line);
    let noUnitNote = '';
    const nu = it ? null : noUnit(line);
    if (nu) { it = matchItem(`${nu[1]} ${nu[2]}g ${nu[3]}thb`); noUnitNote = `read ${nu[2]} as ${nu[2]}g`; }
    if (!it) return false;
    let name = it.name.replace(/[,\s]+$/, '').trim();
    // "tomato paste (Mica) 560g 12pcs": the word in brackets is the brand, it is not part of the ingredient name.
    let brand = '';
    const br = name.match(/^(.*?)\s*\(([^)]+)\)\s*(.*)$/);
    // A size in brackets, (1500ml) or (26oz), is part of the name of packaging, not a brand.
    if (br && br[1] && !/\d\s*(?:ml|l|oz|cm|g|kg)\b/i.test(br[2])) { brand = br[2].trim(); name = `${br[1]} ${br[3]}`.trim(); }
    let qtyText = it.qtyText.replace(',', '.');
    let unit = (it.unitText || 'piece').toLowerCase();
    let price = num(it.price);
    let assumed = noUnitNote;
    if (it.each) { const n = it.packCount || num(qtyText); price = Number((price * n).toFixed(2)); assumed = `${it.price} each x ${it.packCount || qtyText} = ${price}`; }
    // A weight with a decimal point under 10 and the letter g ("0.478g", "0.9g") is a kilo weight, not a fraction of a gram.
    const GRAM = /^(g|gm|grams?)$/;
    if (GRAM.test(unit) && /\./.test(qtyText) && Number(qtyText) < 10) {
      assumed = `read ${qtyText}${unit} as ${qtyText}kg (${Number((Number(qtyText) * 1000).toFixed(3))}g)`;
      unit = 'kg';
    }
    // "pecorino 0.60g 2pcs, 180": a kilo weight in the name followed by a count means that weight each.
    const each = name.match(/^(.*?)[\s,]+(\d+\.\d+)\s*(?:g|gm|grams?|kg)$/i);
    if (each && /^(pieces?|pcs?|p)$/.test(unit) && Number(each[2]) < 10) {
      const grams = Number(each[2]) * 1000 * Number(qtyText);
      assumed = `read ${each[2]}kg each x ${qtyText} as ${Number(grams.toFixed(3))}g`;
      name = each[1].trim();
      qtyText = String(Number(grams.toFixed(3)));
      unit = 'g';
    }
    // "pecorino 60g 2pcs, 180": a weight in the name followed by a count. Two pieces of 60g is 120g, unless the ingredient is
    // counted in pieces (Knorr cube 20g 48pcs is 48 pieces). The caller checks the ingredient's usual unit.
    let eachWeight = null;
    const plain = name.match(/^(.*?)[\s,]+(\d+(?:\.\d+)?)\s*(g|gm|grams?|ml|ltr|l)$/i);
    const isCount = /^(pieces?|pcs?|p)$/.test(unit) || isContainerWord(unit);
    const sizeUnit = plain ? (/^(ml|ltr|l)$/i.test(plain[3]) ? 'ml' : 'g') : '';
    const sizeNum = plain ? Number(plain[2]) * (/^(ltr|l)$/i.test(plain[3]) ? 1000 : 1) : 0;
    if (plain && isCount && !PACK_NAME.test(name) && !assumed.startsWith('read') && (sizeUnit === 'ml' || Number.isInteger(Number(plain[2])))) {
      eachWeight = { size: sizeNum, unit: sizeUnit, count: Number(qtyText), containerWord: unit, text: `${plain[2]}${plain[3]}` };
      name = plain[1].trim();
      qtyText = String(Number((sizeNum * eachWeight.count).toFixed(3)));
      unit = sizeUnit;
      assumed = `read ${eachWeight.text} x ${eachWeight.count} as ${qtyText}${sizeUnit}`;
    }
    // "knorr beef 48pcs 2packs": two packs of 48 is 96 pieces, not 2.
    let inPacks = false;
    const per = name.match(/^(.*?)[\s,]+(\d+)\s*(?:cubes?|pcs|pieces)$/i);
    if (per && !eachWeight && !it.each && /^(packs?|boxes|box)$/.test(unit) && !PACK_NAME.test(name)) {
      assumed = `read ${per[2]}pcs x ${qtyText} as ${Number(per[2]) * Number(qtyText)} pieces`;
      name = per[1].trim();
      qtyText = String(Number(per[2]) * Number(qtyText));
      unit = 'pcs';
      inPacks = true;
    }
    // "knorr beef 24x2 2boxes": 24 small packs of 2 cubes in each box is 48 a box, 96 in all. Any box size works.
    const box = name.match(/^(.*?)[\s,]+(\d+)\s*(?:packs?)?\s*[x×]\s*(\d+)\s*(?:cubes?|pcs|pieces)?$/i);
    if (box && !eachWeight && !it.each && /^(packs?|boxes|box)$/.test(unit) && !PACK_NAME.test(box[1])) {
      const total = Number(box[2]) * Number(box[3]) * Number(qtyText);
      assumed = `read ${box[2]} x ${box[3]} x ${qtyText} as ${total} pieces`;
      name = box[1].trim();
      qtyText = String(total);
      unit = 'pcs';
      inPacks = true;
    }
    // Knorr boxes come in different sizes and stock counts cubes, so a box count alone is never guessed.
    if (!inPacks && price > 0 && /knorr/i.test(name) && /beef|pork|chicken|cube/i.test(name) && /^(packs?|boxes|box)$/.test(unit)) {
      problems.push(`Couldn't read "${line}". How many cubes are in the box? Type small packs x cubes, like knorr beef 24x2 2boxes 280thb`);
      return true;
    }
    const qty = num(qtyText);
    const pu = parsePurchaseUnit(`${qtyText}${unit}`);
    if (!pu || !(pu.qty > 0)) { problems.push(`Couldn't read the quantity in "${line}"`); return true; }
    if (!currentDate) undated = true;
    items.push({
      date: currentDate,
      shop: currentShop,
      typedName: name,
      qty,
      unit,
      purchaseUnit: `${qtyText}${unit}`,
      assumed,
      // Plain arithmetic on what she typed ("75 each x 4", "500g x 2") is a reading, not a guess.
      plainReading: Boolean(assumed) && Boolean(eachWeight || it.each || inPacks),
      rawLine: String(line || '').trim(),
      fxNote,
      paidBy: currentPayer,
      brand,
      kiloGuess: Boolean(assumed) && !eachWeight && !it.each && !inPacks,
      eachWeight,
      packCount: it.packCount || 0,
      pricesOnly,
      price,
      costPerUnit: Number((price / pu.qty).toFixed(5)),
    });
    return true;
  }

  for (const line of lines) {
    const pt = line.match(PAID_TOTAL);
    if (pt) { blockPaid = { amount: Number(pt[1].replace(/,/g, '')), line }; continue; }
    const pl = paidLine(line);
    if (pl) { if (pl.who) currentPayer = pl.who; else problems.push(`"${pl.bad}": say who paid as Lily, Kay or Merlin's pocket`); continue; }
    if (/^(prices only|no stock)$/i.test(line)) { pricesOnly = true; continue; }
    if (DATE_LINE.test(line)) {
      closeBlock();
      pricesOnly = false;
      const d = parseDate(line, today);
      if (!d) problems.push(`"${line}" doesn't look like a valid date`);
      else { currentDate = d; currentShop = ''; }
      continue;
    }
    const firstSpace = line.search(/\s/);
    if (firstSpace > 0 && DATE_LINE.test(line.slice(0, firstSpace))) {
      const d = parseDate(line.slice(0, firstSpace), today);
      if (!d) { problems.push(`"${line.slice(0, firstSpace)}" doesn't look like a valid date`); continue; }
      closeBlock();
      currentDate = d;
      currentShop = '';
      pricesOnly = false;
      const rest = line.slice(firstSpace).trim();
      if (addItem(rest)) continue;
      const sh = rest.match(SHOP_LINE);
      if (sh) { currentShop = sh[1].trim(); continue; }
      problems.push(`Couldn't read "${rest}"`);
      continue;
    }
    if (addItem(line)) continue;
    const sh = line.match(SHOP_LINE);
    if (sh) { closeBlock(); currentShop = sh[1].trim(); continue; }
    problems.push(`Couldn't read "${line}"`);
  }
  closeBlock();

  return { items, problems, undated };
}

// True only when at least one line is an item with a price. Ordinary chat and cook notes return false.
function looksLikeTypedReceipt(text) {
  return String(text || '').split(/\r?\n/).some((l) => {
    const t = l.trim();
    const seems = (x) => { if (matchItem(x) || noUnit(x)) return true; const f = splitForeignTail(x); return !!(f && !f.ambiguous && matchItem(`${f.head} 1thb${f.suffix || ''}`)); };
    if (seems(t)) return true;
    const sp = t.search(/\s/);
    return sp > 0 && DATE_LINE.test(t.slice(0, sp)) && seems(t.slice(sp).trim());
  });
}

// The foreign amounts in a receipt with the day each one falls on, so their rates can be fetched before the read: [{ cur, date }]
function foreignNeeds(text, today) {
  const out = []; let day = null;
  for (const raw of String(text || '').split(/\r?\n/)) {
    let line = raw.trim(); if (!line) continue;
    if (DATE_LINE.test(line)) { const d = parseDate(line, today); if (d) day = d; continue; }
    const sp = line.search(/\s/);
    if (sp > 0 && DATE_LINE.test(line.slice(0, sp))) { const d = parseDate(line.slice(0, sp), today); if (d) day = d; line = line.slice(sp).trim(); }
    const f = splitForeignTail(line);
    if (f && !f.ambiguous && matchItem(`${f.head} 1thb${f.suffix || ''}`)) out.push({ cur: f.cur, date: day || today });
  }
  return out;
}

module.exports = { PAID_TOTAL, foreignNeeds, parseTypedReceipt, looksLikeTypedReceipt, matchIngredient, tokens };
