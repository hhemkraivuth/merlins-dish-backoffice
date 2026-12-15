// Monthly overheads: things that cost the same every month (Railway 5 USD, a freezer instalment). Each one is kept as
// typed, in dollars or in baht, and is logged to the Overheads tab on the 1st of every month. Dollars stay dollars: the baht
// for each month is that day's conversion, written in the Remarks next to the dollar amount.
// The list lives in App State (key recurring_overheads). Each item remembers the last month it was logged, so a restart or a
// missed day never double logs, and a missed 1st is caught up on the next run.
const { parseDate, formatDMY, utc } = require('./dates');
const { toBaht } = require('./usdRate');
const fxlib = require('./fx');
const { normalisePayer } = require('./payers');

const KEY = 'recurring_overheads';
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();
const monthKey = (d) => `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
const round2 = (n) => Math.round(Number(n) * 100) / 100;

const parse = (text) => { try { const v = JSON.parse(text || '[]'); return Array.isArray(v) ? v : []; } catch (err) { return []; } };

// item: { name, category, shop, usd | cur + amount | thb, paidBy }, from: the date it was first logged (that month is already done).
// Foreign money (dollars, euros, anything but baht) is kept in its own currency. Each month's baht is the rate on the 1st.
const curOf = (x) => x.cur || (x.usd ? 'USD' : null);
const amtOf = (x) => (x.cur ? Number(x.amount) : x.usd ? Number(x.usd) : null);
function addItem(list, item, from) {
  const cur = item.cur ? String(item.cur).toUpperCase() : Number(item.usd) > 0 ? 'USD' : null;
  const amount = cur ? round2(item.cur ? item.amount : item.usd) : null;
  const usd = cur === 'USD' && amount > 0 ? amount : null;
  const thb = cur ? null : Number(item.thb) > 0 ? round2(item.thb) : null;
  if (!norm(item.name) || ((!cur || !(amount > 0)) && !thb)) return { list, error: 'An item needs a name and an amount.' };
  const rest = list.filter((x) => norm(x.name) !== norm(item.name));
  const id = `m${Date.now().toString(36)}${Math.floor(Math.random() * 1296).toString(36)}`;
  const entry = { id, name: String(item.name).trim(), category: String(item.category || '').trim(), shop: String(item.shop || '').trim(), usd, cur: cur || null, amount: cur ? amount : null, thb, paidBy: normalisePayer(item.paidBy) || '', last: monthKey(from) };
  return { list: [...rest, entry], entry };
}
const stopItem = (list, id) => list.filter((x) => x.id !== id);

// The 1st of the month of `today`.
const firstOf = (today) => utc(today.getUTCFullYear(), today.getUTCMonth() + 1, 1);
const dueItems = (list, today) => list.filter((x) => String(x.last || '') < monthKey(today));

// Logs every due item once. deps: { appendOverheads(rows), getRate(), save(list) }. Returns { logged, skipped }.
async function runDue(list, today, deps) {
  const due = dueItems(list, today);
  const logged = []; let skipped = [];
  if (!due.length) return { list, logged, skipped };
  const rates = new Map(); // currency -> { rate, rateDate, source } for the 1st of this month
  for (const cur of new Set(due.map(curOf).filter(Boolean))) {
    let info = null;
    if (deps.fxRate) info = await deps.fxRate(cur, firstOf(today));
    else if (cur === 'USD' && deps.getRate) { const u = await deps.getRate(); if (u) info = { rate: u.rate, rateDate: '', source: 'that day' }; }
    if (info) rates.set(cur, info); else skipped.push(...due.filter((x) => curOf(x) === cur).map((x) => x.name));
  }
  let current = list;
  for (const it of due) {
    let price = it.thb; let remark = 'Monthly repeat';
    const cur = curOf(it);
    if (cur) {
      const info = rates.get(cur);
      if (!info) continue;
      price = toBaht(amtOf(it), info.rate);
      remark = `Monthly repeat; ${fxlib.note(cur, amtOf(it), info)}`;
    }
    await deps.appendOverheads([[formatDMY(firstOf(today)), it.name, it.category, price, it.shop, remark, it.paidBy || '']]);
    current = current.map((x) => (x.id === it.id ? { ...x, last: monthKey(today) } : x));
    await deps.save(current); // saved after each row, so a crash never logs the same item twice
    logged.push({ name: it.name, price, usd: it.usd || null, cur: cur || null });
  }
  return { list: current, logged, skipped };
}

const describe = (x) => (curOf(x) ? `${curOf(x)} ${amtOf(x).toFixed(2)}` : `${x.thb} thb`);

module.exports = { curOf, amtOf, KEY, parse, addItem, stopItem, dueItems, runDue, monthKey, describe, firstOf };
