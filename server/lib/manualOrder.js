// Direct (LINE or Instagram) orders typed in by hand. Her shorthand is saved as full dish names.
//
//   23/10 นทิน        (add ig after the date for an Instagram order: 23/10 ig Cee)
//   Red Wine Beef Stew (Regular) 285
//   Tubetti (Extra) 45
//   total 330
//
// A blank line starts the next order. First line: date, an optional time (19:30), then the customer's name(s).
// Item lines end in the price of ONE portion; start with "2x " for more than one. "delivery 50" and "discount 30" are also read.
// "rider 55" is what you paid the rider (separate from "delivery 50", which is what the customer was charged).
// "total 330" is optional, and when it is there it has to match or the order is refused, so a typo cannot reach the books.
// Rows look exactly like the ones the bot's own orders make, so every report treats them the same way.

const crypto = require('crypto');
const { parseDate, formatDMY } = require('./dates');

const { defaultShorthand } = require('./aliases');
const { priceLine } = require('./handMenu');
const { PASTAS } = require('./dishes');

const SHOWN = { 'Dark beer Stew': 'Dark Beer Stew', 'Braised Lamb shank': 'Braised Lamb Shank' };
const SIZED = ['Red Wine Beef Stew', 'Dark beer Stew', 'Tuscan Pork Braise'];
const PASTA_DISHES = ['Polished Pork Bolognese', 'Noir Ragu'];
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const squash = (s) => String(s).toLowerCase().replace(/[^a-z0-9&]/g, '');
const pastaWord = (w) => { const k = squash(w); const hit = k.length >= 4 ? PASTAS.filter((p) => p.startsWith(k)) : []; return hit.length === 1 ? cap(hit[0]) : null; };

// "rws r" -> "Red Wine Beef Stew (Regular)", "bolog + riga" -> "Polished Pork Bolognese + Pasta (Rigatoni)".
// Returns null when the words are not known, so the line is kept exactly as typed.
function fullName(raw, dishes) {
  const text = String(raw).trim();
  if (text.includes('(')) return text;
  if (pastaWord(text)) return `${pastaWord(text)} (Extra)`;
  if (/^bacon(\s+steak)?$/i.test(text)) return 'Bacon Steak';
  const words = text.replace(/\+/g, ' ').split(/\s+/).filter((w) => w && !/^pasta$/i.test(w));
  let size = ''; let pasta = null;
  const last = () => words[words.length - 1] || '';
  if (words.length > 1 && /^(r|regular|l|large)$/i.test(last())) size = /^r/i.test(words.pop()) ? 'Regular' : 'Large';
  if (words.length > 1 && pastaWord(last())) pasta = pastaWord(words.pop());
  const names = new Set(dishes.values());
  const key = squash(words.join(''));
  const dish = dishes.get(key) || [...names].find((n) => squash(n) === key);
  if (!dish || (size && !SIZED.includes(dish)) || (pasta && !PASTA_DISHES.includes(dish))) return null;
  return `${SHOWN[dish] || dish}${pasta ? ` + Pasta (${pasta})` : ''}${size ? ` (${size})` : ''}`;
}

const money = (n) => (n === null || n === undefined ? '' : Math.round(n * 100) / 100);
const PRICE_TAIL = /^(?:(\d+)\s*x\s+)?(.+?)\s+(?:฿\s*)?(\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i;
const MAX_QTY = 20; // a last number up to 20 is how many ("rws r 2"), above that it is the price of one

// "rws r 2", "rws 2r", "2x cs", "cs 165". price null means take it from the menu.
function itemLine(line) {
  let m = line.match(/^(?:(\d+)\s*x\s+)?(.+?)\s+(\d{1,2})\s*(r|l)$/i);
  if (m) return { qty: Number(m[3]), name: `${m[2].trim()} ${m[4]}`, price: null };
  m = line.match(PRICE_TAIL);
  if (m) {
    const n = Number(m[3]);
    if (!m[1] && Number.isInteger(n) && n >= 1 && n <= MAX_QTY && !/(thb|baht|฿)/i.test(line)) return { qty: n, name: m[2].trim(), price: null };
    return { qty: Number(m[1] || 1), name: m[2].trim(), price: n };
  }
  m = line.match(/^(?:(\d+)\s*x\s+)?([a-z&].*?)$/i);
  return m ? { qty: Number(m[1] || 1), name: m[2].trim(), price: null } : null;
}

// Returns { orders: [{ dmy, name, rows, total }], problems }
function parseManualOrders(text, today, shorthand = defaultShorthand(), feed = null) {
  const blocks = String(text || '').split(/\r?\n\s*\r?\n/).map((b) => b.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)).filter((b) => b.length);
  const orders = []; const problems = [];
  for (const lines of blocks) {
    const head = lines[0].match(/^(\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?)\s+(?:(\d{1,2}:\d{2})\s+)?(?:(ig|instagram)\s+)?(.+)$/i);
    if (!head) { problems.push(`"${lines[0]}" should start with a date and the customer's name, like: 23/10 Cee`); continue; }
    const date = parseDate(head[1], today);
    if (!date) { problems.push(`"${head[1]}" is not a valid date`); continue; }
    const dmy = formatDMY(date); const time = head[2] || ''; const name = head[4].trim(); const from = head[3] ? 'Instagram' : 'LINE';
    const items = []; let delivery = 0; let discount = 0; let stated = null; let bad = null; let phone = ''; let address = ''; let redeem = null; let pin = null; let riderNote = ''; let pinBad = null; let riderFee = null;
    for (const line of lines.slice(1)) {
      let m;
      if ((m = line.match(/^(?:phone|tel|contact(?:\s+number)?)\s*[:\-]?\s*(.+)$/i))) { phone = m[1].trim(); continue; }
      if ((m = line.match(/^(?:redeem|reward)\s*[:\-]?\s*(5|10)\s*(?:pts?|points?)?$/i))) { redeem = Number(m[1]); continue; }
      if ((m = line.match(/^(?:pin|map(?:\s+pin)?)\s*[:\-]?\s*(.+)$/i))) { try { pin = require('./pin').parsePin(m[1]); } catch (e) { pinBad = e.message; } continue; }
      if ((m = line.match(/^rider(?:\s+fee)?\s*[:\-]?\s*(?:฿\s*)?(\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i))) { riderFee = Number(m[1]); continue; }
      if ((m = line.match(/^(?:rider\s+note|note(?:\s+for\s+(?:the\s+)?rider)?)\s*[:\-]?\s*(.+)$/i))) { riderNote = m[1].trim(); continue; }
      if ((m = line.match(/^address\s*[:\-]?\s*(.+)$/i))) { address = m[1].trim(); continue; }
      if ((m = line.match(/^total\s*[:\-]?\s*(?:฿\s*)?(\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i))) { stated = Number(m[1]); continue; }
      if ((m = line.match(/^delivery(?:\s+fee)?\s*[:\-]?\s*(?:฿\s*)?(\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i))) { delivery += Number(m[1]); continue; }
      if ((m = line.match(/^discount\s*[:\-]?\s*(?:฿\s*)?(\d+(?:\.\d+)?)\s*(?:thb|baht|฿)?$/i))) { discount += Number(m[1]); continue; }
      const item = itemLine(line);
      if (!item) { bad = line; break; }
      items.push(item);
    }
    if (pinBad) { problems.push(`${dmy} ${name}: ${pinBad} Nothing was added for this order.`); continue; }
    if (bad) { problems.push(`${dmy} ${name}: couldn't read "${bad}". Write it like: Creamy Chicken Soup 165`); continue; }
    if (!items.length) { problems.push(`${dmy} ${name}: no item lines`); continue; }
    // Name and price each line. The signature below stays on the words as typed, so retyping never adds twice.
    const unknown = []; const priced = []; let why = null; let promoOff = 0;
    for (const it of items) {
      const n = fullName(it.name, shorthand.dishes);
      const found = feed ? priceLine(n || it.name, feed) : { error: `I couldn't reach the order app for prices. Put the price after "${it.name}"` };
      if (it.price === null && found.error) { why = found.error; break; }
      if (!n && found.error) unknown.push(it.name);
      if (it.price === null) promoOff += it.qty * found.off;
      priced.push({ name: found.error ? n || it.name : found.name, price: it.price === null ? found.price : it.price, id: found.id || null, variant: found.variant || null });
    }
    if (why) { problems.push(`${dmy} ${name}: ${why}. Nothing was added for this order.`); continue; }
    const fromMenu = items.some((i) => i.price === null);
    const total = items.reduce((s, i, k) => s + i.qty * priced[k].price, 0) + delivery - discount - promoOff;
    if (stated !== null && Math.abs(stated - total) > 0.5) { problems.push(`${dmy} ${name}: the lines add to ${total} but you wrote total ${stated}. Nothing was added for this order.`); continue; }

    const typedDiscount = discount; discount += promoOff;
    const sig = crypto.createHash('sha1').update([dmy, time, name, JSON.stringify(items), delivery, typedDiscount, from].join('|')).digest('hex').slice(0, 10);
    const ref = `#M${sig.slice(0, 4).toUpperCase()}`;
    const rows = items.map((it, i) => [dmy, priced[i].name, 'LINE', from, 'Order', it.qty, priced[i].price, '', money(it.qty * priced[i].price), name, ref, time, `L|M${sig}|${i}`, i === 0 ? ['Typed in by hand', phone && `Phone ${phone}`, address && `Address ${address}`, pin && `Pin ${pin.lat}, ${pin.lng}`, riderNote && `Rider note ${riderNote}`, redeem && `Redeemed the ${redeem} point reward`].filter(Boolean).join('. ') : '']);
    if (delivery) rows.push([dmy, 'Delivery fee charged', 'LINE', from, 'Delivery', 1, money(delivery), '', money(delivery), name, ref, time, `L|M${sig}|f`, '']);
    if (discount) rows.push([dmy, 'Promo discount', 'LINE', from, 'Discount', 1, '', money(discount), money(-discount), name, ref, time, `L|M${sig}|d`, '']);
    // What Lily pays the rider (not what the customer was charged). Same Rider row the Index page and "rider 001 55" make.
    const riderRow = riderFee === null ? null : require('./ledger').riderRow({ dmy, orderNo: ref, customer: name, fee: riderFee });
    const stock = items.map((it, i) => ({ key: `L|M${sig}|${i}`, id: priced[i].id, variant: priced[i].variant, qty: it.qty })).filter((l) => l.id);
    const listed = items.map((it, i) => `${it.qty}x ${priced[i].name} ฿${money(it.qty * priced[i].price)}`);
    orders.push({ dmy, name, ref, total, rows, unknown, stock, listed, fromMenu, phone, address, redeem, pin, riderNote, riderFee, riderRow });
  }
  return { orders, problems };
}

module.exports = { parseManualOrders, fullName };
