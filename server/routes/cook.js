// Web Batch Cook. Same costing and logging as the LINE group (runBatch), but the
// ingredients come pre-filled from the recipe and every number can be edited.

const { defaultShorthand, applyShorthandRows } = require('../lib/aliases');
const { normName } = require('../lib/priceBook');
const { bangkokToday, parseDate } = require('../lib/dates');
const { runBatch, handleBatch } = require('../lib/cookService');

const SIZED = new Set(['Red Wine Beef Stew', 'Dark beer Stew', 'Tuscan Pork Braise']);
const fmtDMY = (d) => d.toISOString().slice(0, 10).split('-').reverse().join('/');

function defaultDeps() {
  const live = require('../lib/liveData');
  const cookLog = require('../lib/cookLog');
  const { deductStock } = require('../lib/stockCounts');
  const lots = require('../lib/ingredientLots');
  return {
    loadRecipe: live.loadRecipe,
    loadPriceBook: live.loadPriceBook,
    loadCatalogue: live.loadCatalogue,
    loadShorthand: async () => {
      try { return applyShorthandRows(defaultShorthand(), await cookLog.readShorthandRows()); }
      catch (err) { return defaultShorthand(); }
    },
    isLogged: cookLog.isLogged,
    batchKey: cookLog.batchKey,
    writeBatch: cookLog.writeBatch,
    tidy: cookLog.tidyCookLogs,
    deductStock,
    deductBags: (result, key) => require('../lib/bagDeduct').deductForBatch(result, key, undefined, { guess: true }),
    meatInHand: (names) => require('../lib/bagDeduct').inHand(names),
    loadLotBook: () => lots.loadLotBook(bangkokToday()),
    saveLots: lots.saveLots,
    openBatches: require('../lib/openBatches').api(),
  };
}

function dateFrom(str) {
  if (!str) return bangkokToday();
  const d = parseDate(str, bangkokToday());
  return d;
}

function createCook(getDeps, getCommandDeps = () => require('./line').getDefaultDeps()) {
  const dishes = (req, res) => {
    const tabs = [...new Set(defaultShorthand().dishes.values())];
    res.json({ dishes: tabs.map((name) => ({ name, sized: SIZED.has(name) })) });
  };

  async function recipe(req, res) {
    try {
      const deps = getDeps();
      const tab = String(req.query.dish || '');
      const tabs = new Set(defaultShorthand().dishes.values());
      if (!tabs.has(tab)) return res.status(400).json({ error: `Unknown dish "${tab}".` });
      const date = dateFrom(req.query.date);
      if (!date) return res.status(400).json({ error: 'That date is not valid. Use DD/MM/YYYY.' });

      const [r, pb, catalogue, lotBook] = await Promise.all([deps.loadRecipe(tab), deps.loadPriceBook(), deps.loadCatalogue().catch(() => []), Promise.resolve(deps.loadLotBook ? deps.loadLotBook() : null).catch(() => null)]);
      const price = (name, fallback) => {
        const blend = lotBook && lotBook.blendOf ? lotBook.blendOf(name) : null;
        if (blend) {
          let cost = 0; let ok = true; let newest = null;
          for (const part of blend.parts) {
            const q = pb.lookup(part.name, date);
            if (!q || q.missing) { ok = false; break; }
            cost += q.cost * part.share;
            if (!newest || q.date > newest) newest = q.date;
          }
          const label = 'Blend: ' + blend.parts.map((x) => `${x.name} ${Math.round(x.share * 100)}%`).join(' + ');
          if (ok) return { unitCost: cost, priceDate: newest ? fmtDMY(newest) : '', note: label, blend: blend.parts.map((x) => ({ name: x.name, share: x.share })) };
          return { unitCost: fallback ?? 0, priceDate: '', note: label + ' (a part has no dated purchase)', blend: blend.parts.map((x) => ({ name: x.name, share: x.share })) };
        }
        const p = pb.lookup(name, date);
        if (p && !p.missing) return { unitCost: p.cost, priceDate: fmtDMY(p.date), note: p.stale ? `old price (${p.staleDays} days)` : '' };
        return { unitCost: fallback ?? 0, priceDate: '', note: 'no dated purchase, tab cost used' };
      };
      const shape = (arr, type) => arr.map((l) => ({ type, name: l.name, qty: l.qty, unit: l.unit, ...price(l.name, l.sheetCost) }));
      const catalogueCosts = {};
      for (const n of catalogue) { const p = pb.lookup(n, date); if (p && !p.missing) catalogueCosts[n] = { unitCost: p.cost, priceDate: fmtDMY(p.date) }; }

      // A cook note already sent (saved as an open batch for this dish and day) fills the form, so it is not typed twice.
      let fromNote = null;
      const editKey = String(req.query.edit || '');
      if (editKey) {
        // Editing a batch already logged: its own lines, sizes and portions fill the form.
        try {
          const sheets = require('../lib/sheets');
          let [logRows, lineRows, sizeRows] = await Promise.all(['Cook Log', 'Cook Log Lines', 'Cook Log Sizes'].map((t) => sheets.readTab(t).catch(() => [])));
          let head = logRows.find((x, i) => i > 0 && String(x[0]) === editKey);
          let isRd = false;
          if (!head) {
            // An R&D batch keeps its rows in the R&D tabs
            [logRows, lineRows, sizeRows] = await Promise.all(['R&D Log', 'R&D Log Lines', 'R&D Log Sizes'].map((t) => sheets.readTab(t).catch(() => [])));
            head = logRows.find((x, i) => i > 0 && String(x[0]) === editKey);
            isRd = !!head;
          }
          if (head) {
            const sz = sizeRows.filter((x, i) => i > 0 && String(x[0]) === editKey);
            fromNote = {
              key: editKey, edit: true, rd: isRd, yield: Number(head[3]) || 0,
              noLines: !lineRows.some((x, i) => i > 0 && String(x[0]) === editKey),   // batches logged before R&D lines were kept
              lines: lineRows.filter((x, i) => i > 0 && String(x[0]) === editKey && x[3] === 'Ingredient').map((x) => ({ name: String(x[4]), inRecipe: true, qty: Number(x[5]), unit: String(x[6] || ''), free: /^Free/i.test(String(x[9] || '')) })),
              utility: lineRows.filter((x, i) => i > 0 && String(x[0]) === editKey && x[3] === 'Utility').map((x) => ({ name: String(x[4]), qty: Number(x[5]) })),
              sizeCounts: sz.map((x) => ({ name: String(x[3]), count: Number(x[5]) || 0, weight: Number(x[4]) || 0, cookedWeight: Number(x[7]) || 0 })).filter((z) => z.count > 0),
            };
          }
        } catch (err) { console.error('Edit lookup failed:', err.message); }
      }
      if (!fromNote) try {
        const hit = deps.openBatches ? (await deps.openBatches.find(tab, date)).matches[0] : null;
        if (hit) {
          const sh = await deps.loadShorthand();
          const { findRecipeIngredient } = require('../lib/costBatch');
          fromNote = {
            key: hit.key, source: hit.source,
            lines: (hit.payload.lines || []).map((l) => { const f = findRecipeIngredient(l.token, { ingredients: r.ingredients }, sh); return { name: f.line ? f.line.name : (f.target || l.token), inRecipe: !!f.line, qty: l.qty, unit: l.unit || '' }; }),
            sizeCounts: (hit.payload.sizeCounts || (hit.payload.sizes || []).map((z) => ({ name: z.name, count: z.count }))).filter((z) => z.count > 0),
          };
        }
      } catch (err) { console.error('Open batch lookup for the form failed:', err.message); }

      res.json({
        fromNote,
        portionWeights: r.portionWeights, dish: r.dish || tab, tab, sized: SIZED.has(tab), date: fmtDMY(date), usualYield: r.usualYield, sellingPrice: r.sellingPrice,
        ingredients: shape(r.ingredients, 'Ingredient'),
        packaging: shape(SIZED.has(tab) ? r.packaging : r.packaging.filter((p) => p.qty > 0), 'Packaging'),
        utility: shape(r.utility, 'Utility'),
        catalogue: catalogueCosts,
        cardNotes: r.cardNotes || [], cardChanges: r.cardChanges || [],
      });
    } catch (err) {
      console.error('Batch cook recipe failed:', err);
      res.status(500).json({ error: `Couldn't read the recipe from Merlin's numbers: ${err.message}` });
    }
  }

  async function submit(req, res) {
    try {
      const deps = getDeps();
      const b = req.body || {};
      const tabs = new Set(defaultShorthand().dishes.values());
      if (!tabs.has(b.dish)) return res.status(400).json({ error: 'Pick a dish first.' });
      const date = dateFrom(b.date);
      if (!date) return res.status(400).json({ error: 'That date is not valid. Use DD/MM/YYYY.' });
      const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };

      const bad = [];
      const lines = [];
      for (const l of b.lines || []) {
        const q = num(l.qty);
        if (!l.name || !(q >= 0)) { bad.push(`Ingredient "${l.name || '?'}" has no valid quantity`); continue; }
        const line = { token: String(l.name), qty: q, unit: String(l.unit || 'g').trim().slice(0, 12) || 'g', free: l.free === true };
        const typed = l.text ? String(l.text).trim() : '';
        if (typed) {
          const pb = require('../lib/bagText').parsePieceBags(typed);
          if (pb) { line.pieces = pb.pieces; line.qty = pb.grams; line.unit = 'g'; }
          else if (/^[\d.,]+(\s*\+\s*[\d.,]+)+$/.test(typed)) { line.parts = typed.split('+').map((n) => Number(n.trim().replace(',', '.'))); line.qty = line.parts.reduce((a, n) => a + n, 0); }
        }
        lines.push(line);
      }
      const packagingQty = {};
      for (const p of b.packaging || []) {
        const q = num(p.qty);
        if (!p.name || !(q >= 0)) { bad.push(`Packaging "${p.name || '?'}" has no valid quantity`); continue; }
        packagingQty[normName(p.name)] = q;
      }
      const utilityQty = {};
      for (const u of b.utility || []) {
        const q = num(u.qty);
        if (!u.name || !(q >= 0)) { bad.push(`Utility "${u.name || '?'}" has no valid quantity`); continue; }
        utilityQty[normName(u.name)] = q;
      }
      const sizes = [];
      for (const z of b.sizes || []) {
        const c = num(z.count); const w = num(z.weight);
        if (!(c > 0) && !(w > 0)) continue; // an empty size row is simply not used
        if (!(c > 0) || !(w > 0)) { bad.push(`${z.name || 'Size'} needs both a count and a weight in grams`); continue; }
        sizes.push({ name: z.name, count: c, weight: w });
      }
      if (bad.length) return res.status(400).json({ error: `Nothing was logged.\n${bad.join('\n')}` });

      const batch = {
        dishTab: b.dish, dishWord: b.dish, date,
        yield: b.yield ? num(b.yield) : null,
        lines, packagingQty, utilityQty, sizes,
        cookedWeight: b.cookedWeight ? num(b.cookedWeight) : null,
        rd: b.rd === true,
      };
      const shorthand = await deps.loadShorthand();
      const priceBook = await deps.loadPriceBook();
      // Editing a logged batch: the old one is taken out (its grams go back to the lots) just before the corrected one is logged.
      if (b.replaceKey) {
        const gone = await require('../lib/batchUndo').undoByKey(String(b.replaceKey));
        if (gone.status !== 'undone') return res.status(404).json({ error: gone.text });
      }
      const out = await handleBatch(batch, deps, shorthand, priceBook, { today: bangkokToday(), source: 'Web' });
      if (out.status === 'logged' && deps.tidy) { try { await deps.tidy(); } catch (err) { console.error('tidy failed:', err.message); } }
      res.json({ status: out.status, text: out.text, result: out.result || null });
    } catch (err) {
      console.error('Batch cook submit failed:', err);
      res.status(500).json({ error: `I couldn't log that batch. Nothing was changed.\nReason: ${err.message}` });
    }
  }


  // ---- Open batches (cooked, waiting for the portions to be counted) ----
  async function openList(req, res) {
    try {
      const deps = getDeps();
      const open = await deps.openBatches.list();
      res.json({ open: open.map((o) => ({
        key: o.key, dish: o.dishTab, date: fmtDMY(o.date), sized: SIZED.has(o.dishTab), source: o.source,
        lines: (o.payload.lines || []).map((l) => `${l.token} ${l.qty}${l.unit || ''}`),
      })) });
    } catch (err) { console.error('Open batches failed:', err); res.status(500).json({ error: `Couldn't read the open batches: ${err.message}` }); }
  }

  async function openComplete(req, res) {
    try {
      const deps = getDeps();
      const b = req.body || {};
      const open = (await deps.openBatches.list()).find((o) => o.key === String(b.key || ''));
      if (!open) return res.status(404).json({ error: 'That open batch is no longer there. It may already be logged. Refresh the list.' });
      const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : NaN; };
      const sizeCounts = (b.sizes || []).map((z) => ({ name: z.name, count: num(z.count) })).filter((z) => z.count > 0);
      const yieldN = b.yield ? num(b.yield) : null;
      if (!(yieldN > 0) && !sizeCounts.length) return res.status(400).json({ error: 'Enter how many portions the batch made.' });
      if (yieldN !== null && !(yieldN > 0)) return res.status(400).json({ error: 'Portions must be a number above zero.' });
      const batch = deps.openBatches.toBatch(open, { yield: yieldN > 0 ? yieldN : null, sizeCounts });
      const shorthand = await deps.loadShorthand();
      const priceBook = await deps.loadPriceBook();
      const out = await runBatch(batch, deps, shorthand, priceBook, { today: bangkokToday(), source: 'Web' });
      if (out.status === 'logged' || out.status === 'duplicate') {
        try { await deps.openBatches.remove(open.key); } catch (err) { out.text += `\nLogged, but I could not clear it from Open Batches (${err.message}).`; }
        if (out.status === 'logged' && deps.tidy) { try { await deps.tidy(); } catch (err) { console.error('tidy failed:', err.message); } }
      }
      res.json({ status: out.status, text: out.text, result: out.result || null });
    } catch (err) {
      console.error('Open batch complete failed:', err);
      res.status(500).json({ error: `I couldn't log that batch. Nothing was changed.\nReason: ${err.message}` });
    }
  }

  // Delete one logged batch (Cook Log, its lines and sizes, and the lot usage, with the grams returned to stock).
  async function deleteBatch(req, res) {
    try {
      const out = await require('../lib/batchUndo').undoByKey(String((req.body && req.body.key) || ''));
      if (out.status !== 'undone') return res.status(404).json({ error: out.text });
      res.json({ ok: true, text: out.text });
    } catch (err) { console.error('Batch delete failed:', err); res.status(500).json({ error: `Couldn't delete it. Nothing was changed.\nReason: ${err.message}` }); }
  }

  // Correct one ingredient line's price in a finished batch (stock lots untouched).
  async function recost(req, res) {
    try {
      const b = req.body || {};
      const out = await require('../lib/recost').recostLine(String(b.key || ''), String(b.line || ''), { unitCost: b.unitCost, qty: b.qty });
      res.json({ ok: true, ...out });
    } catch (err) { console.error('Recost failed:', err); res.status(400).json({ error: `Nothing was changed. ${err.message}` }); }
  }

  async function openDrop(req, res) {
    try {
      const deps = getDeps();
      const key = String((req.body && req.body.key) || '');
      if (!(await deps.openBatches.list()).some((o) => o.key === key)) return res.status(404).json({ error: 'That open batch is no longer there.' });
      await deps.openBatches.remove(key);
      res.json({ ok: true });
    } catch (err) { console.error('Open batch drop failed:', err); res.status(500).json({ error: `Couldn't drop it: ${err.message}` }); }
  }

  // Anything you could type in the LINE group: cook notes (one or many batches), receipts, undo, swap, stock, rider fees, reports.
  async function note(req, res) {
    try {
      const text = String((req.body && req.body.text) || '').trim();
      if (!text) return res.status(400).json({ error: 'Paste a note or a command first.' });
      const { runCommands } = require('../lib/textCommands');
      const cmdDeps = { ...getCommandDeps() };   // a copy, so LINE keeps its own label
      if (cmdDeps.receipt) cmdDeps.receipt = { ...cmdDeps.receipt, typedVia: 'Typed on the web' };
      if (req.body && req.body.rd === true && cmdDeps.note) cmdDeps.note = { ...cmdDeps.note, forceRd: true };
      const replies = await runCommands(text, cmdDeps);
      if (!replies) return res.status(400).json({ error: `I didn't recognise that as a cook note, a stock command or a receipt, so nothing was changed.\nSend "help" to see the formats.` });
      res.json({ replies });
    } catch (err) {
      console.error('Note failed:', err);
      res.status(500).json({ error: `I couldn't process that. Nothing was changed.\nReason: ${err.message}` });
    }
  }

  async function tidyLines(req, res) {
    try { res.json({ ok: true, ...(await require('../lib/tidyLines').tidyLines({ rename: (req.body || {}).rename })) }); }
    catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
  }

  return { dishes, recipe, submit, note, openList, openComplete, openDrop, deleteBatch, recost, tidyLines };
}

let d = null;
const handlers = createCook(() => (d = d || defaultDeps()));
module.exports = { ...handlers, createCook };
