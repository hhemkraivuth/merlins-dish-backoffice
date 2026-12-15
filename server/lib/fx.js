// Foreign money to baht, at the rate of the day on the receipt.
//
// "railway 5usd", "sauce 500g 12eur", "lamp 80sgd", "$5", "€12": the amount and the currency stay on the row in the Remarks
// ("EUR 12.00 at 38.31 on 27/11"), and the baht is the amount times that day's rate.
// Rates come from the European Central Bank through api.frankfurter.dev (free, no key). A weekend or holiday uses the last working
// day before it, which is how the bank publishes it. If the feed is down, today's rate from open.er-api.com is used and the row says
// so, and if that is down too the last saved rate for that currency is used. Nothing ever blocks logging without saying why.
// The Thai baht itself never needs converting.
const { formatDMY } = require('./dates');

const CODES = ['USD', 'EUR', 'GBP', 'JPY', 'CNY', 'SGD', 'AUD', 'HKD', 'KRW', 'MYR', 'IDR', 'INR', 'NZD', 'CAD', 'CHF', 'PHP', 'VND', 'TWD', 'SEK', 'NOK', 'DKK', 'AED'];
const WORDS = { rmb: 'CNY', yuan: 'CNY', yen: 'JPY', euro: 'EUR', euros: 'EUR', dollar: 'USD', dollars: 'USD' };
// $ is US dollars (as it always was here). A yen sign is both yen and yuan, so it is never guessed.
const SYMBOLS = { '$': 'USD', 'us$': 'USD', '€': 'EUR', '£': 'GBP', 'a$': 'AUD', 's$': 'SGD', 'hk$': 'HKD', 'nz$': 'NZD' };
const AMOUNT = '(\\d[\\d,]*(?:\\.\\d+)?)';
const CODE_ALT = [...CODES.map((c) => c.toLowerCase()), ...Object.keys(WORDS)].join('|');
const SYM_ALT = Object.keys(SYMBOLS).map((s) => s.replace(/[$]/g, '\\$')).sort((a, b) => b.length - a.length).join('|');
// the whole money token at the end of a line: "5usd", "5 usd", "usd 5", "$5", "€12.50"
const TAIL = new RegExp(`^(.*?)[\\s,]*(?:(?:(${SYM_ALT})\\s*${AMOUNT})|(?:(${CODE_ALT})\\s*${AMOUNT})|(?:${AMOUNT}\\s*(${CODE_ALT}|${SYM_ALT})))\\s*$`, 'i');
const YEN_TAIL = /(?:¥|￥)\s*\d|\d\s*(?:¥|￥)\s*$/;

const codeOf = (w) => { const k = String(w || '').toLowerCase(); return SYMBOLS[k] || WORDS[k] || k.toUpperCase(); };

// -> { head, amount, cur } | { ambiguous: true } | null. head is the line without the money token.
function splitForeignTail(line) {
  let t = String(line || '').trim();
  // "46HKD ea" or "92hkd total": the word after the price is kept and put back after the baht price
  const sm = t.match(/\s+(ea|each|total)\s*$/i);
  const suffix = sm ? ` ${sm[1].toLowerCase()}` : '';
  if (sm) t = t.slice(0, sm.index).trim();
  if (YEN_TAIL.test(t)) return { ambiguous: true };
  const m = t.match(TAIL);
  if (!m) return null;
  const amount = Number(String(m[3] !== undefined ? m[3] : m[5] !== undefined ? m[5] : m[6]).replace(/,/g, ''));
  const word = m[2] || m[4] || m[7];
  const cur = codeOf(word);
  const head = (m[1] || '').replace(/[,\s]+$/, '').trim();
  if (!Number.isFinite(amount) || amount <= 0 || !CODES.includes(cur) || !head) return null;
  return suffix ? { head, amount, cur, suffix } : { head, amount, cur };
}

const KEY = (cur) => `fx_rate_${cur}`;
const round2 = (n) => Math.round(Number(n) * 100) / 100;
const iso = (d) => (d instanceof Date ? d : new Date(d)).toISOString().slice(0, 10);
const cache = new Map(); // `${cur}|${date}` -> { rate, rateDate, source }
const resetCache = () => cache.clear();

async function getJson(fetchFn, url) {
  try { const res = await fetchFn(url); if (res && res.ok === false) return null; return await res.json(); } catch (err) { return null; }
}
const sane = (r) => (Number.isFinite(r) && r > 0 ? r : null);

// date: a Date (the receipt's day). -> { rate, rateDate: 'YYYY-MM-DD', source: 'that day' | 'today' | 'last saved' } or null
async function getRate(cur, date, { store, fetchFn = fetch, today = new Date() } = {}) {
  if (cur === 'THB') return { rate: 1, rateDate: iso(date), source: 'that day' };
  const day = iso(date); const todayIso = iso(today);
  const k = `${cur}|${day}`;
  if (cache.has(k)) return cache.get(k);
  const past = day < todayIso;
  const hist = await getJson(fetchFn, `https://api.frankfurter.dev/v1/${past ? day : 'latest'}?base=${cur}&symbols=THB`);
  let r = sane(Number(hist && hist.rates && hist.rates.THB));
  if (r) {
    const out = { rate: Math.round(r * 10000) / 10000, rateDate: String((hist && hist.date) || day), source: 'that day' };
    cache.set(k, out);
    if (store) { try { await store.set(KEY(cur), String(out.rate)); } catch (err) { /* best effort */ } }
    return out;
  }
  const live = await getJson(fetchFn, `https://open.er-api.com/v6/latest/${cur}`);
  r = sane(Number(live && live.rates && live.rates.THB));
  if (r) return { rate: Math.round(r * 10000) / 10000, rateDate: todayIso, source: 'today' };
  if (store) { try { const saved = sane(Number(await store.get(KEY(cur)))); if (saved) return { rate: saved, rateDate: '', source: 'last saved' }; } catch (err) { /* none */ } }
  return null;
}

const toBaht = (amount, rate) => round2(Number(amount) * Number(rate));

// "USD 5.00 at 33.73 on 30/10", with a short warning when it is not that day's own rate
function note(cur, amount, info) {
  const d = info.rateDate ? ` on ${formatDMY(new Date(`${info.rateDate}T00:00:00Z`))}` : '';
  const warn = info.source === 'today' ? ' (that day was not available, today\'s rate used)' : info.source === 'last saved' ? ' (rate feed was down, last saved rate used)' : '';
  return `${cur} ${Number(amount).toFixed(2)} at ${info.rate}${d}${warn}`;
}

const isAmbiguousYen = (line) => YEN_TAIL.test(String(line || '').trim());

module.exports = { CODES, isAmbiguousYen, splitForeignTail, getRate, toBaht, note, resetCache, KEY };
