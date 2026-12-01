// Money Lily has borrowed from Merlin's Dish, one amount per month. Editable on the Numbers page.
// Stored in the "Borrowed" tab of the Claude Log (Month | Amount | Note), Month written as 2026-10.
// July and August come from the "Borrowed" notes in the Merlin's numbers Log tab until the tab says otherwise.
const { readTab, appendRows, updateCells } = require('./sheets');
const { ensureTab } = require('./cookLog');
const { num } = require('./ledger');

const TAB = 'Borrowed';
const HEADERS = ['Month', 'Amount', 'Note'];
const KNOWN = { '2026-07': 13629.93, '2026-08': 15069.12 };
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

function parseBorrowed(rows) {
  const out = new Map(Object.entries(KNOWN));
  (rows || []).forEach((r, i) => {
    if (i === 0 && /month/i.test(String(r[0] || ''))) return;
    const key = String(r[0] || '').trim();
    const amount = num(r[1]);
    if (MONTH.test(key) && amount !== null) out.set(key, amount);
  });
  return out;
}

async function loadBorrowed() {
  try { return parseBorrowed(await readTab(TAB)); } catch (err) { return parseBorrowed([]); }
}

// month: "2026-10". amount: a number, or blank to clear. Updates the month's row, or adds one.
async function saveBorrowed(month, amount) {
  const key = String(month || '').trim();
  if (!MONTH.test(key)) throw new Error('The month must look like 2026-10.');
  const value = String(amount ?? '').trim() === '' ? 0 : num(amount);
  if (value === null || value < 0) throw new Error('Borrowed must be a number, zero or more.');
  await ensureTab(TAB, HEADERS);
  const rows = await readTab(TAB);
  const at = rows.findIndex((r, i) => i > 0 && String(r[0] || '').trim() === key);
  if (at >= 0) await updateCells(TAB, at + 1, [{ col: 1, value }]);
  else await appendRows(TAB, [[key, value, '']], { raw: true });
  return { month: key, amount: value };
}

// The bank balance Lily read off the statement, and the date of that statement. Kept in App State, edited on the Numbers page.
// Until she saves one, the 05/11/2026 figure (already after the money taken out) is used.
const BANK_KEY = 'bank_balance';
const BANK_DEFAULT = { amount: 29888.86, asOf: '05/11/2026', upTo: '' };
async function loadBank() {
  try {
    const raw = await require('./appState').getState(BANK_KEY);
    const v = raw ? JSON.parse(raw) : null;
    if (v && Number.isFinite(Number(v.amount))) return { amount: Number(v.amount), asOf: String(v.asOf || ''), upTo: String(v.upTo || '') };
  } catch (err) { /* fall back to the default */ }
  return BANK_DEFAULT;
}
async function saveBank(amount, asOf, upTo) {
  const n = num(amount);
  if (n === null) throw new Error('The bank balance must be a number');
  const d = String(asOf || '').trim();
  if (d && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(d)) throw new Error('The statement date must look like 04/11/2026');
  const u = String(upTo || '').trim();
  if (u && !/^\d{1,2}\/\d{1,2}\/\d{4}$/.test(u)) throw new Error('The counted up to date must look like 31/10/2026');
  const v = { amount: Math.round(n * 100) / 100, asOf: d, upTo: u };
  await require('./appState').setState(BANK_KEY, JSON.stringify(v));
  return v;
}

module.exports = { loadBank, saveBank, loadBorrowed, saveBorrowed, parseBorrowed, TAB, HEADERS, KNOWN };
