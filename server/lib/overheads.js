// Overheads: paper bags, knives, pots and other things that are not ingredients.
//
//   13/10
//   at paragon
//   overhead
//   pot 7lt, 2575thb
//   paper bag 100pcs, 120thb
//
// A line saying "overhead" (or "overhead packaging", "overhead equipment" to tag a category) makes the lines below it
// overheads, until the next date line or a line saying "ingredients". They go to the Overheads tab in the Claude Log and
// nowhere else: not the Expense Log, not stock lots, not the price book, so ingredient prices and food cost stay clean.

const { parseDate, formatDMY } = require('./dates');

const TAB = 'Overheads';
const HEADERS = ['Date', 'Item', 'Category', 'Price', 'Shopped at', 'Remarks', 'Paid by'];

const DATE_LINE = /^\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?$/;
const SHOP_LINE = /^(?:shopped\s+at|shop|store|at)\s*[:\-]?\s+(\S.*)$/i;
const MARKER = /^overheads?\b[\s:\-]*(.*)$/i;
// Ads (Meta only; Grab ads are already inside the Grab figures): "ads", "meta ads" on a line of their own starts an ads block. "meta ads, 1200thb" on one line is a single ad spend.
const PLATFORM = 'meta|facebook|instagram|google';
const ADS = new RegExp(`^(?:(${PLATFORM})\\s+)?(?:ads?|advertising)(?:\\s+(${PLATFORM})\\b)?[\\s:\\-]*(.*)$`, 'i');
const adsCategory = (m) => { const w = m[1] || m[2]; return `Ads${w ? ' ' + w[0].toUpperCase() + w.slice(1).toLowerCase() : ''}`; };
const isAds = (category) => /^ads\b/i.test(String(category || ''));
// R&D: "r&d" (or "r and d", "rd") on a line of its own starts an R&D block, e.g. test ingredients bought for a new recipe. The lines below
// are logged to the Overheads tab with category R&D, so they stay apart from food cost. "r&d, lamb trial" keeps the words after it as a note.
const RD_MARKER = /^(?:r\s*&\s*d|r\s+and\s+d|rd)(?:\s*[:\-,]\s*(.*))?$/i;
const isRd = (category) => /^r&d\b/i.test(String(category || ''));
const BACK_TO_FOOD = /^(ingredients?|food)$/i;
const num = (s) => Number(String(s).replace(/[,฿\s]/g, ''));
// "lamb shank 794g" -> { name: 'lamb shank', qty: '794g' }. Used for R&D buys so they carry a How many like any ingredient.
const QTY_TAIL = /^(.+?)[\s,]+(\d+(?:\.\d+)?\s*(?:kg|g|ml|l|lt|ltr|litres?|liters?|pcs?|pieces?|packs?|bags?|cans?|bottles?|oz|lb))$/i;
function splitQty(name) {
  const m = String(name || '').trim().match(QTY_TAIL);
  return m ? { name: m[1].trim(), qty: m[2].replace(/\s+/g, '') } : { name: String(name || '').trim(), qty: '' };
}

// "pot 7lt, 2575thb" / "paper bag 100pcs 120thb" -> { name, price } or null. The quantity stays in the name as typed.
// Foreign money: "railway 5usd" / "railway, $5" / "lamp 80sgd" -> { name, cur, amount, price: null }. The amount in its own currency is the fact,
// the baht is worked out from that day's rate when the item is logged. Add "monthly" ("railway 5usd, monthly") to repeat it on the 1st of every month.
const REPEAT_TAIL = /^(.*?)[\s,]+(?:every\s+month|each\s+month|monthly|repeat(?:\s+monthly)?)\s*$/i;
const { splitForeignTail, isAmbiguousYen } = require('./fx');
const { paidLine } = require('./payers');
function overheadItem(line) {
  // "cold bag 6x9\" 5pack 92thb ea": the price is for one pack. With no count on the line it stays unread.
  const ea = String(line).match(/^(.*?\d.*?)[\s,]*(?:\/\s*)?\b(?:ea\.?|each)$/i);
  if (ea) {
    const one = overheadItem(ea[1].trim());
    const n = one && one.price != null && one.name.match(/(\d+)\s*(?:rolls?|packs?|pcs?|pieces?|boxes|box|sets?|bags?|bottles?|cans?|sheets?)$/i);
    return n ? { ...one, price: Number((one.price * Number(n[1])).toFixed(2)) } : null;
  }
  let repeat = false;
  const rep = String(line).match(REPEAT_TAIL);
  if (rep && rep[1].trim()) { line = rep[1].trim(); repeat = true; }
  const f = splitForeignTail(line);
  if (f && f.ambiguous) return null;
  if (f) return { name: f.head, price: null, cur: f.cur, amount: f.amount, usd: f.cur === 'USD' ? f.amount : undefined, repeat };
  let m = line.match(/^(.+?)\s*,\s*(?:฿\s*)?(\d[\d,]*(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i);
  if (!m) m = line.match(/^(.+?)[\s]+(?:฿\s*(\d[\d,]*(?:\.\d+)?)|(\d[\d,]*(?:\.\d+)?)\s*(?:thb|baht|฿))$/i);
  if (!m) return null;
  const price = num(m[2] !== undefined ? m[2] : m[3]);
  const name = m[1].replace(/[,\s]+$/, '').trim();
  return name && Number.isFinite(price) ? { name, price, repeat } : null;
}

// Returns { found, rest, items: [{ date, name, price, shop, category }], problems, undated }.
// rest is the message with the overhead lines and the marker lines taken out, for the ingredient reader.
function splitOverheads(text, today, defaultPayer = '') {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const isAdsLine = (l) => { const m = l.match(ADS); return !!m && (!m[3] || !!overheadItem(l)); };
  if (!lines.some((l) => MARKER.test(l) || isAdsLine(l) || RD_MARKER.test(l))) return { found: false, rest: text, items: [], problems: [], undated: false };
  const rest = []; const items = []; const problems = [];
  let date = null; let shop = ''; let mode = false; let category = ''; let undated = false; let payer = defaultPayer || '';
  for (const line of lines) {
    const pl = paidLine(line);
    if (pl) { if (pl.who) payer = pl.who; else problems.push(`"${pl.bad}": say who paid as Lily, Kay or Merlin's pocket`); rest.push(line); continue; }
    if (DATE_LINE.test(line)) {
      const d = parseDate(line, today);
      if (d) { date = d; shop = ''; mode = false; category = ''; } else problems.push(`"${line}" doesn't look like a valid date`);
      rest.push(line); continue;
    }
    const sh = line.match(SHOP_LINE);
    if (sh && !overheadItem(line)) { shop = sh[1].trim(); rest.push(line); continue; }
    const ad = isAdsLine(line) ? line.match(ADS) : null;
    if (ad) {
      const one = overheadItem(line);
      if (one) { if (!date) undated = true; items.push({ date: date || today, name: one.name, price: one.price, usd: one.usd, cur: one.cur, amount: one.amount, repeat: one.repeat, shop, category: adsCategory(ad), ads: true, paidBy: payer }); continue; }
      if (!ad[3]) { mode = true; category = adsCategory(ad); continue; }
    }
    const rd = line.match(RD_MARKER);
    if (rd) { mode = true; category = rd[1] && rd[1].trim() ? `R&D ${rd[1].trim()}` : 'R&D'; continue; }
    const mk = line.match(MARKER);
    if (mk) { mode = true; category = mk[1].trim(); continue; }
    if (BACK_TO_FOOD.test(line)) { mode = false; category = ''; continue; }
    if (!mode) { rest.push(line); continue; }
    let it = overheadItem(line);
    // In any overhead or R&D block a price on the end with no comma or thb is fine: "foil (star) 39", "lambshank 794g 277"
    if (!it) { const b = line.match(/^(.+?)\s+(\d[\d,]*(?:\.\d+)?)$/); if (b) it = { name: b[1].trim(), price: num(b[2]), repeat: false }; }
    if (!it && isAmbiguousYen(line)) { problems.push(`"${line}": a yen sign could be yen or yuan. Type the code instead, like 500jpy or 500cny`); continue; }
    if (!it) { problems.push(`Couldn't read "${line}". Write it like: pot 7lt, 2575thb`); continue; }
    if (!date) undated = true;
    // "cold bag 6x9 5pack": 6x9 is the size and part of the name, 5pack is how many.
    const sized = it.name.match(/^(.*\d\s*[x×]\s*\d+["”]?)[\s,]+(\d+\s*(?:rolls?|packs?|pcs?|pieces?|boxes|box|sets?|bags?|sheets?))$/i);
    const q = isRd(category) ? splitQty(it.name) : sized ? { name: sized[1].replace(/["”]+$/, ''), qty: sized[2].replace(/\s+/g, '') } : { name: it.name, qty: '' };
    items.push({ date: date || today, name: q.name, qty: q.qty, price: it.price, usd: it.usd, cur: it.cur, amount: it.amount, repeat: it.repeat, shop, category, ads: isAds(category), paidBy: payer });
  }
  return { found: true, rest: rest.join('\n'), items, problems, undated };
}

// Stock top-up for overheads that are things you keep a count of (foil, bags, cups): "foil (star) 2 rolls 39" adds 2 to the Foil item on the
// Stock page. Only a count word counts (roll, pack, pcs, box, set, bag, bottle, can, sheet), so "pot 7lt" or "blender" never touch stock.
const COUNT_TAIL = /^(.+?)[\s,]+(\d+(?:\.\d+)?)\s*(?:rolls?|packs?|pcs?|pieces?|boxes|box|sets?|bags?|bottles?|cans?|sheets?)$/i;
const plain = (n) => String(n || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
function stockQty(name) {
  const m = String(name || '').trim().match(COUNT_TAIL);
  return m ? { base: m[1].trim(), qty: Number(m[2]) } : null;
}
// items: the Stock page rows ({ itemName, unit }). Exactly one match or nothing; two possible matches are never guessed.
// Spaces, hyphens, capitals and brackets never decide a match ("A&W Root Beer" is "A&W Rootbeer", "Coke-Original" is "Coke Original").
const squash = (n) => plain(n).replace(/ /g, '');
// one letter added, dropped or changed
function oneOff(a, b) {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0; let j = 0; let d = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { i++; j++; continue; }
    if (++d > 1) return false;
    if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
  }
  return d + (a.length - i) + (b.length - j) <= 1;
}
// The sizes written in a name ("Packaging Box (carb600ml)" is 600ml). Two different sizes are never the same item.
const sizesIn = (n) => (String(n || '').toLowerCase().match(/\d+(?:\.\d+)?\s*(?:ml|oz|cm|kg|g|l)(?![a-z])/g) || []).map((x) => x.replace(/\s+/g, ''));
function matchStock(base, all) {
  const want = sizesIn(base);
  const items = !want.length ? all : all.filter((i) => { const has = sizesIn(i.itemName); return !has.length || has.some((x) => want.includes(x)); });
  const b = plain(base); if (!b) return { hit: null, ambiguous: [] };
  // Packaging is its kind and size, whatever the seller calls it: any 500ml box is the one 500ml box.
  const kind = (n) => (/\bcups?\b/i.test(n) ? 'cup' : /\blids?\b/i.test(n) ? 'lid' : /\b(box|boxes|packaging|containers?)\b/i.test(n) ? 'box' : '');
  if (want.length && kind(base)) {
    const one = items.filter((i) => kind(i.itemName) === kind(base) && sizesIn(i.itemName).some((x) => want.includes(x)));
    if (one.length === 1) return { hit: one[0], ambiguous: [] };
  }
  const words = new Set(b.split(' '));
  // The full name first, size in brackets included, so "Packaging Cup (26oz)" is never confused with the 12oz cup.
  const full = (n) => String(n || '').toLowerCase().replace(/[^a-z0-9\u0E00-\u0E7F]/g, '');
  const same = items.filter((i) => full(i.itemName) === full(base));
  if (same.length === 1) return { hit: same[0], ambiguous: [] };
  const exact = items.filter((i) => plain(i.itemName) === b);
  if (exact.length === 1) return { hit: exact[0], ambiguous: [] };
  // the same letters with the spaces or hyphens in a different place
  const sq = squash(base);
  const squashed = items.filter((i) => squash(i.itemName) === sq);
  if (squashed.length === 1) return { hit: squashed[0], ambiguous: [] };
  if (squashed.length > 1) return { hit: null, ambiguous: squashed };
  const loose = items.filter((i) => { const w = plain(i.itemName).split(' ').filter(Boolean); return w.length && w.every((x) => words.has(x)); });
  if (loose.length === 1) return { hit: loose[0], ambiguous: [] };
  if (loose.length > 1) return { hit: null, ambiguous: loose };
  // What you typed is part of a longer stock name ("paper bag" for "Paper bag small"): one match is used, two are not guessed between.
  const part = items.filter((i) => { const w = new Set(plain(i.itemName).split(' ')); return [...words].every((x) => w.has(x)); });
  if (part.length === 1) return { hit: part[0], ambiguous: [] };
  if (part.length > 1) return { hit: null, ambiguous: part };
  // a typing slip of one letter ("Rootbear", "Campbels"), only on names long enough to be safe, and only when one item fits
  const slip = sq.length >= 6 ? items.filter((i) => { const k = squash(i.itemName); return k.length >= 6 && oneOff(sq, k); }) : [];
  return slip.length === 1 ? { hit: slip[0], ambiguous: [] } : { hit: null, ambiguous: slip };
}

function overheadRows(items, receiptId = '', via = 'Typed in LINE') {
  return items.map((it) => {
    const parts = [via];
    if (it.cur && it.fxNote) parts.push(it.fxNote); // the foreign amount stays on the row, the baht is that day's conversion
    else if (it.usd) parts.push(`USD ${Number(it.usd).toFixed(2)} at ${it.rate}`);
    if (it.repeat) parts.push('Repeats monthly');
    if (it.qty) parts.push(`Qty ${it.qty}`);
    if (it.stockAdd) parts.push(`Stock +${it.stockAdd.qty} ${it.stockAdd.itemName}`);
    if (receiptId) parts.push(`Receipt ${receiptId}`);
    return [formatDMY(it.date), it.name, it.category, it.price, it.shop, parts.join('; '), it.paidBy || ''];
  });
}

// The Overheads tab as read (header first) -> [{ date, name, amount, kind }] for the reports
function overheadsFrom(rows) {
  const out = [];
  (rows || []).forEach((r, i) => {
    if (i === 0 && /date/i.test(String(r[0] || ''))) return;
    const date = parseDate(r[0]);
    const amount = num(r[3]);
    if (!date || !Number.isFinite(amount)) return;
    out.push({ date, name: String(r[1] || '').trim(), amount, kind: isAds(r[2]) ? 'ads' : isRd(r[2]) ? 'rdshop' : 'overhead', paidBy: require('./payers').payerOf(r[6]) });
  });
  return out;
}

module.exports = { isAds, isRd, splitQty, stockQty, matchStock, splitOverheads, overheadItem, overheadRows, overheadsFrom, TAB, HEADERS };
