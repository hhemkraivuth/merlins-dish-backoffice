// The one set of dependencies for typed receipts, shared by the LINE group and the Weekly Receipts page,
// so both do exactly the same thing (overheads, brands, undo IDs, best prices, stock lots).
function buildReceiptDeps() {
  const live = require('./liveData');
  const { appendRows, readTab, deleteRowsWhere } = require('./sheets');
  const { getAllStock, setStockCount } = require('./stockCounts');
  const { extractReceiptWithCatalogue } = require('./receiptVision');
  const lots = require('./ingredientLots');
  const packs = require('./packSizes');
  const cookLog = require('./cookLog');
  const { receiptAliases } = require('./ingredientAlias');
  const appState = require('./appState');
  const appStore = { get: appState.getState, set: appState.setState };
  const refreshBestPrices = async () => require('./bestPrices').writeBestPrices(await live.loadPriceBook());
  const deps = {
    loadCatalogue: live.loadCatalogue,
    loadUnits: live.loadUnits,
    loadAliases: async () => receiptAliases(await cookLog.readShorthandRows()),
    stockItems: async () => getAllStock(),
    loadBrands: async () => { try { return JSON.parse((await appState.getState('stock_item_brands')) || '{}'); } catch (err) { return {}; } },
    createStock: async (name, qty, unit, category) => { await setStockCount(name, qty, unit, 'Receipt', category || ''); },
    adjustPacks: async (name, delta) => {
      const all = await getAllStock();
      const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
      const item = all.find((i) => norm(i.itemName) === norm(name));
      if (!item) return { found: false };
      const now = (Number(item.currentCount) || 0) + delta;
      await setStockCount(item.itemName, now, item.unit, 'Receipt');
      return { found: true, now };
    },
    addMeatBags: (buys) => require('./bagDeduct').addBagsForPurchases(buys),
    // What a receipt or free line changed outside the Expense Log and the lots, so undo, Delete and Edit take it all back (receiptEffects.js).
    recordEffects: (id, list) => require('./receiptEffects').record(appStore, id, list),
    hasEffects: (id) => require('./receiptEffects').has(appStore, id),
    reverseEffects: (id, opts) => require('./receiptEffects').reverse(appStore, id, {
      bag: async (e, at) => (await require('./bagDeduct').removeBagsForPurchases([e], at)).join(' '),
      stock: async (e) => { const r = await deps.adjustPacks(e.name, -e.qty); return r.found ? `${e.name} -${e.qty} (now ${r.now})` : ''; },
    }, opts),
    extractReceipt: extractReceiptWithCatalogue,
    appendExpenseRows: async (rows) => { await appendRows('Expense Log', rows); live.invalidate(); },
    appendOverheads: async (rows) => { const o = require('./overheads'); await cookLog.ensureTab(o.TAB, o.HEADERS); await appendRows(o.TAB, rows); },
    usdRate: () => require('./usdRate').getUsdRate({ store: appStore }),
    // the rate of the day on the receipt, for any currency: (cur, Date) -> { rate, rateDate, source } or null
    fxRate: (cur, date) => require('./fx').getRate(cur, date, { store: appStore }),
    addRecurring: async (item, from) => {
      const r = require('./recurringOverheads');
      const out = r.addItem(r.parse(await appStore.get(r.KEY)), item, from);
      if (out.error) throw new Error(out.error);
      await appStore.set(r.KEY, JSON.stringify(out.list));
    },
    refreshBestPrices,
    addLots: lots.addLots,
    loadLotBook: () => lots.loadLotBook(require('./dates').bangkokToday()),
    loadUntracked: lots.loadUntracked,
    loadPackSizes: packs.loadPackSizes,
    setPackSize: packs.setPackSize,
    loadPriceBook: live.loadPriceBook,
    // used by "undo receipt"
    undo: {
      readRows: (tab) => readTab(tab),
      deleteWhere: (tab, pred) => deleteRowsWhere(tab, pred),
      adjustStock: (name, delta) => deps.adjustPacks(name, delta),
      reverseEffects: (id, opts) => deps.reverseEffects(id, opts),
      after: async () => { live.invalidate(); await refreshBestPrices(); },
    },
    // used by "alias ..."
    alias: {
      readRows: () => cookLog.readShorthandRows(),
      loadCatalogue: live.loadCatalogue,
      save: async (short, full) => {
        const k = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');
        await cookLog.readShorthandRows();   // makes sure the tab exists
        await deleteRowsWhere(cookLog.SHORTHAND, (r) => String(r[0] || '').toLowerCase() === 'ingredient' && k(r[1]) === k(short));
        await appendRows(cookLog.SHORTHAND, [['Ingredient', short.toLowerCase(), full]]);
      },
    },
  };
  return deps;
}

module.exports = { buildReceiptDeps };
