// Estimated money in the Merlin's account now.
//   saved balance (read off the statement, after money taken out)
//   + Grab payouts and LINE direct sales dated after the statement's "counted up to" day
//     (Grab net, which is already after Grab fees and ads; LINE net plus delivery the customer paid)
//   - money to take out and borrowed for the statement's month and every month after it.
// "Counted up to" is the day before the statement date unless one was saved with the balance (Grab pays the next day).
const { parseDate } = require('./dates');

const r2 = (x) => Math.round(x * 100) / 100;
const day = (d) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());

function estimate(bank, daily, monthly, borrowed) {
  const asOf = bank && parseDate(String(bank.asOf || ''));
  if (!asOf) return null;
  const upTo = (bank.upTo && parseDate(String(bank.upTo))) || new Date(day(asOf) - 86400000);
  let grab = 0; let line = 0;
  for (const d of daily || []) {
    if (day(d.from) <= day(upTo)) continue;
    grab += d.grab.net || 0;                                  // net is already after the Grab fees and ads
    line += (d.line.net || 0) + (d.line.delivery || 0);
  }
  const firstMonth = Date.UTC(asOf.getUTCFullYear(), asOf.getUTCMonth(), 1);
  let takeOut = 0; let borrow = 0;
  for (const m of monthly || []) {
    if (day(m.from) < firstMonth) continue;
    takeOut += m.moneyToTakeOut || 0;
    borrow += (borrowed && borrowed.get(String(m.key).slice(0, 7))) || 0;
  }
  const amount = r2(bank.amount + grab + line - takeOut - borrow);
  return { amount, balance: bank.amount, asOf: bank.asOf, grab: r2(grab), line: r2(line), takeOut: r2(takeOut), borrowed: r2(borrow), countedUpTo: upTo.toISOString().slice(0, 10).split('-').reverse().join('/') };
}

module.exports = { estimate };
