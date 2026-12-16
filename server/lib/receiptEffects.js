// What a receipt or a free line changed OUTSIDE the Expense Log and the lots: a bag on a Meat card, a pack count, a Stock page count.
// Kept in App State per receipt ID so that undo, Delete and Edit take every page back together, never just one of them.
//   { [receiptId]: { at: ISO time it was applied, list: [{ k: 'bag' | 'stock', name, qty }] } }
// An entry with an empty list still means "this receipt was made with the sync record", so the app knows reversing it is safe.
// Receipts from before this record have no entry, and are left as they were.

const KEY = 'receipt_effects';
const KEEP = 150;
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

async function load(store) {
  try { const o = JSON.parse((await store.get(KEY)) || '{}'); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (err) { return {}; }
}

async function record(store, id, effects, at = new Date().toISOString()) {
  if (!id) return;
  const all = await load(store);
  const prior = all[id] ? all[id].list : [];
  all[id] = { at: all[id] ? all[id].at : at, list: [...prior, ...(effects || []).filter((e) => e && e.name && e.qty > 0)] };
  const ids = Object.keys(all).sort();
  while (ids.length > KEEP) delete all[ids.shift()];
  await store.set(KEY, JSON.stringify(all));
}

async function has(store, id) { return !!id && Object.prototype.hasOwnProperty.call(await load(store), id); }

// Takes back what receipt `id` changed. only: an item name, to take back just that line. undoers: { bag(effect, at) -> text, stock(effect) -> text }.
async function reverse(store, id, undoers, { only } = {}) {
  const all = await load(store);
  const entry = all[id];
  if (!entry) return { found: false, lines: [] };
  const keep = []; const lines = [];
  for (const e of entry.list) {
    if (only && norm(e.name) !== norm(only)) { keep.push(e); continue; }
    try {
      const line = e.k === 'bag' ? await undoers.bag(e, entry.at) : await undoers.stock(e);
      if (line) lines.push(line);
    } catch (err) { lines.push(`${e.name}: could not be taken back (${err.message}). Fix it on the Stock page.`); }
  }
  all[id] = { ...entry, list: keep };
  await store.set(KEY, JSON.stringify(all));
  return { found: true, lines };
}

module.exports = { KEY, load, record, has, reverse };
