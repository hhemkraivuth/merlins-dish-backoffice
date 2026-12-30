// Ingredient stock lots, used first in, first out.
//
// Every purchase of a stock tracked ingredient (a typed receipt line or an opening stock line)
// becomes a lot: date, quantity, price. A cooked batch takes its grams from the OLDEST lot first
// (only lots bought on or before the cook date). A batch that spans two lots is costed as the
// blend of the two prices. When the old lot is used up the next lot takes over.
//
// Condiments (black pepper, salt, flour) are listed in the "Untracked Ingredients" tab. They never
// get lots and keep using the latest price, as before.
//
// Tabs (Claude Log only, never the live Merlin's numbers sheet):
//   Ingredient Lots      one row per lot, "Remaining" goes down as batches use it
//   Lot Usage            audit trail, one row per batch line per lot it took from
//   Untracked Ingredients  names to leave out of lot tracking (Lily can edit)

const { normName, looseKey, toNumber, parsePurchaseUnit, unitKind } = require('./priceBook');
const { parseDate, formatDMY, bangkokNow } = require('./dates');

const LOTS_TAB = 'Ingredient Lots';
const USAGE_TAB = 'Lot Usage';
const UNTRACKED_TAB = 'Untracked Ingredients';

const LOT_HEADERS = ['Lot ID', 'Ingredient', 'Purchase Date', 'Source', 'Qty Purchased', 'Unit', 'Remaining', 'Total Price', 'Cost per Unit', 'Status', 'Last Updated', 'Note'];
const USAGE_HEADERS = ['Batch Key', 'Date Cooked', 'Ingredient', 'Lot ID', 'Lot Date', 'Qty Used', 'Unit Cost', 'Cost', 'Logged At'];
const DEFAULT_UNTRACKED = ['Black pepper', 'Salt', 'All purpose flour'];

const EPS = 1e-6;
const round = (n, dp) => Number(n.toFixed(dp));

// Recipe units and purchase units both come in as "g", "gm", "pcs" and so on.
function baseUnit(u) {
  return unitKind(u);
}

let lotSeq = 0;
function newLotId(date, now = Date.now()) {
  lotSeq = (lotSeq + 1) % 1000;
  return `L${formatDMY(date).split('/').reverse().join('')}-${(now % 1e8).toString(36)}${lotSeq}`;
}

// "Tomato paste (Brand A)" -> "tomato paste": the name without any (brand) or (size) in brackets.
const baseName = (n) => normName(String(n || '').replace(/\s*\([^)]*\)\s*/g, ' '));

// The in memory book for one costing run. Nothing here touches Google.
class LotBook {
  // rows: the Ingredient Lots tab as read (header first). untracked: array of names.
  constructor(rows = [], untracked = [], today) {
    this.untracked = new Set(untracked.map(looseKey).filter(Boolean));
    this.lots = new Map(); // normalised name -> [lot], oldest first
    this.byId = new Map();
    this.consumed = new Map(); // lot id -> qty taken during this run
    this.added = []; // lots created during this run (count adjustments)
    let seq = 0;
    rows.forEach((r, i) => {
      if (i === 0 && /lot/i.test(String(r[0] || ''))) return;
      const id = String(r[0] || '').trim();
      const name = String(r[1] || '').trim();
      const date = parseDate(r[2], today);
      const qty = toNumber(r[4]);
      const remaining = toNumber(r[6]);
      const total = toNumber(r[7]);
      if (!id || !name || !date || qty === null || qty <= 0 || remaining === null || total === null) return;
      const lot = { id, rowIndex: i + 1, name, date, source: String(r[3] || ''), qty, unit: baseUnit(r[5]), remaining, total, unitCost: total / qty, note: String(r[11] || ''), seq: seq++ };
      const key = normName(name);
      if (!this.lots.has(key)) this.lots.set(key, []);
      this.lots.get(key).push(lot);
      this.byId.set(id, lot);
    });
    for (const list of this.lots.values()) list.sort((a, b) => a.date - b.date || a.seq - b.seq);
  }

  // Blends (see blends.js): a recipe name made of several stocked ingredients in fixed shares.
  setBlends(map) { this.blends = map instanceof Map ? map : new Map(); }
  // Lily buys "Thyme" and only the brand changes. Once it is bought under the blend's own name it is one stock: every brand,
  // the parts included, oldest first. The fixed blend shares apply only to blends never bought under their own name (the wine).
  pooledBlend(name) {
    const b = this.blends && this.blends.get(normName(name)) || null;
    return b && this.lots.has(normName(name)) ? b : null;
  }
  blendOf(name) {
    if (this.pooledBlend(name)) return null;
    return this.blends && this.blends.get(normName(name)) || null;
  }
  isUntracked(name) { return this.untracked.has(looseKey(name)); }
  hasLots(name) { return this.lotsFor(name).length > 0; }
  // One entry per ingredient: "Tomato paste (Brand A)" and "(Brand B)" are both listed as "Tomato paste".
  names() {
    const out = new Map();
    for (const list of this.lots.values()) {
      const n = list[0].name;
      const base = baseName(n);
      const plain = String(n).replace(/\s*\([^)]*\)\s*/g, ' ').replace(/\s+/g, ' ').trim() || n;
      if (!out.has(base) || n === plain) out.set(base, plain);
    }
    for (const b of (this.blends || new Map()).values()) {
      if (this.pooledBlend(b.name)) for (const part of b.parts) out.delete(baseName(part.name));
    }
    return [...out.values()];
  }
  // The lots a recipe name draws from. A blend: its parts. Otherwise the exact name, and when there is none, every brand of it:
  // "Tomato paste" takes from "Tomato paste (Brand A)" and "Tomato paste (Brand B)" together, oldest first, each at its own price.
  // So changing brand never means changing the recipe.
  lotsFor(name) {
    const b = this.blendOf(name);
    if (b) return b.parts.flatMap((p) => this.lots.get(normName(p.name)) || []);
    const key = normName(name);
    const exact = this.lots.get(key) || [];
    // A name written with a (brand) or (size) in brackets asks for exactly that lot. A plain name takes its own lots AND every brand of it,
    // oldest first, each at its own price, so "Butter" bought from two brands is one stock that uses the oldest purchase first.
    if (exact.length && /\(/.test(String(name))) return exact;
    const base = baseName(name);
    const merged = exact.slice();
    const pooled = this.pooledBlend(name);
    const parts = new Set(pooled ? pooled.parts.map((p) => baseName(p.name)) : []);
    for (const [k, list] of this.lots) if (k !== key && (baseName(k) === base || parts.has(baseName(k)))) merged.push(...list);
    return merged.sort((a, c) => a.date - c.date || a.seq - c.seq);
  }
  // A blend is limited by whichever part runs out first: what is left of the blend = the smallest (part left / its share).
  totalRemaining(name) {
    const b = this.blendOf(name);
    if (b) return Math.min(...b.parts.map((p) => this.totalRemaining(p.name) / p.share));
    return this.lotsFor(name).reduce((s, l) => s + Math.max(l.remaining, 0), 0);
  }

  // Takes qty from the oldest eligible lots. Returns { parts: [{ lot, qty, unitCost }], short }.
  allocate(name, qty, unit, onDate) {
    const blend = this.blendOf(name);
    if (blend) {
      // Each part is taken from its own lots in proportion. Parts that have no stock at all are costed by the caller as "short".
      const parts = []; let short = 0;
      for (const p of blend.parts) {
        if (!this.lots.has(normName(p.name))) { short += qty * p.share; continue; }
        const r = this.allocate(p.name, qty * p.share, unit, onDate);
        parts.push(...r.parts); short += r.short;
      }
      return { parts, short };
    }
    const u = baseUnit(unit);
    const parts = [];
    let need = qty;
    for (const lot of this.lotsFor(name)) {
      if (need <= EPS) break;
      if (lot.unit !== u || lot.date > onDate || lot.remaining <= EPS) continue;
      const take = Math.min(lot.remaining, need);
      lot.remaining -= take;
      this.consumed.set(lot.id, (this.consumed.get(lot.id) || 0) + take);
      parts.push({ lot, qty: take, unitCost: lot.unitCost });
      need -= take;
    }
    return { parts, short: need > EPS ? need : 0 };
  }

  // Sets the real quantity on the shelf. Less than the book says: oldest lots are reduced. More: an adjustment lot is added at the newest cost.
  countTo(name, target, date) {
    const lots = this.lotsFor(name);
    if (!lots.length) return null;
    const before = this.totalRemaining(name);
    if (target < before - EPS) {
      let cut = before - target;
      for (const lot of lots) {
        if (cut <= EPS) break;
        const take = Math.min(Math.max(lot.remaining, 0), cut);
        if (take <= 0) continue;
        lot.remaining -= take;
        this.consumed.set(lot.id, (this.consumed.get(lot.id) || 0) + take);
        cut -= take;
      }
    } else if (target > before + EPS) {
      const last = lots[lots.length - 1];
      const extra = target - before;
      const lot = { id: newLotId(date), rowIndex: null, name: last.name, date, source: 'Count adjust', qty: extra, unit: last.unit, remaining: extra, total: extra * last.unitCost, unitCost: last.unitCost, seq: 1e9 };
      this.added.push(lot);
    }
    return { before, after: target, unit: lots[0].unit, name: lots[0].name, price: lots[lots.length - 1].unitCost };
  }
}

// ---- Google Sheets side -------------------------------------------------------------------

function lotRow(l, status) {
  return [l.id, l.name, formatDMY(l.date), l.source, round(l.qty, 3), l.unit, round(Math.max(l.remaining, 0), 3), round(l.total, 2), round(l.unitCost, 5), status || (l.remaining > EPS ? 'Active' : 'Used up'), bangkokNow(), l.note || ''];
}

async function loadLotBook(today) {
  const cookLog = require('./cookLog');
  const { readTab } = require('./sheets');
  await cookLog.ensureTab(LOTS_TAB, LOT_HEADERS);
  await cookLog.ensureTab(UNTRACKED_TAB, ['Ingredient'], DEFAULT_UNTRACKED.map((n) => [n]));
  const [rows, un] = await Promise.all([readTab(LOTS_TAB), readTab(UNTRACKED_TAB)]);
  const untracked = un.slice(1).map((r) => String(r[0] || '').trim()).filter(Boolean);
  const book = new LotBook(rows, untracked, today);
  try { book.setBlends(await require('./blends').loadBlends()); } catch (err) { /* no blends, every ingredient is costed on its own */ }
  return book;
}

async function loadUntracked() {
  const cookLog = require('./cookLog');
  const { readTab } = require('./sheets');
  await cookLog.ensureTab(UNTRACKED_TAB, ['Ingredient'], DEFAULT_UNTRACKED.map((n) => [n]));
  return (await readTab(UNTRACKED_TAB)).slice(1).map((r) => String(r[0] || '').trim()).filter(Boolean);
}

// Writes the changes a LotBook run made: remaining quantities, new adjustment lots and the usage trail.
async function saveLotBook(book, usage = []) {
  const cookLog = require('./cookLog');
  const { appendRows, updateRow } = require('./sheets');
  await cookLog.ensureTab(LOTS_TAB, LOT_HEADERS);
  for (const [id] of book.consumed) {
    const lot = book.byId.get(id);
    if (lot && lot.rowIndex) await updateRow(LOTS_TAB, lot.rowIndex, lotRow(lot));
  }
  if (book.added.length) await appendRows(LOTS_TAB, book.added.map((l) => lotRow(l)));
  if (usage.length) {
    await cookLog.ensureTab(USAGE_TAB, USAGE_HEADERS);
    await appendRows(USAGE_TAB, usage);
  }
}

// New purchase lots. items: [{ date, name, qty, unit, price, source }]
async function addLots(items) {
  if (!items.length) return [];
  const cookLog = require('./cookLog');
  const { appendRows } = require('./sheets');
  await cookLog.ensureTab(LOTS_TAB, LOT_HEADERS);
  const lots = items.map((it) => ({ id: newLotId(it.date), name: it.name, date: it.date, source: it.source || 'Receipt', qty: it.qty, unit: baseUnit(it.unit), remaining: it.qty, total: it.price, unitCost: it.price / it.qty, note: it.note || '' }));
  await appendRows(LOTS_TAB, lots.map((l) => lotRow(l)));
  return lots;
}

// "1000g", "2kg", "8pc" -> { qty (g / ml / piece), unit } or null
function toBaseQty(qtyText) { return parsePurchaseUnit(qtyText); }

module.exports = { LotBook, loadLotBook, loadUntracked, saveLotBook, saveLots: saveLotBook, addLots, baseUnit, toBaseQty, DEFAULT_UNTRACKED, LOTS_TAB, USAGE_TAB, UNTRACKED_TAB, LOT_HEADERS, newLotId };
