const { buildBestPriceList } = require('../lib/bestPriceList');
const KEY = 'best_prices_hidden';
const state = () => require('../lib/appState');
async function loadHidden() { try { return JSON.parse((await state().getState(KEY)) || '[]'); } catch (err) { return []; } }

async function listJson(req, res) {
  try {
    const live = require('../lib/liveData');
    const { guessCategory, CATEGORIES } = require('../lib/stockCounts');
    let over = {};
    try { over = JSON.parse((await state().getState('stock_item_categories')) || '{}'); } catch (err) { /* no overrides */ }
    const out = buildBestPriceList(await live.loadPriceBook(), over, guessCategory, CATEGORIES, await loadHidden());
    res.json({ categories: out, hidden: out.hidden });
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
}

// { name, hidden: true|false }: an item dropped from the kitchen leaves the list, and comes back with hidden:false
async function hide(req, res) {
  try {
    const name = String((req.body && req.body.name) || '').trim();
    if (!name) return res.status(400).json({ error: 'Which item?' });
    const key = require('../lib/priceBook').normName(name);
    const list = (await loadHidden()).filter((n) => require('../lib/priceBook').normName(n) !== key);
    if (!(req.body && req.body.hidden === false)) list.push(name);
    await state().setState(KEY, JSON.stringify(list));
    res.json({ ok: true, hidden: list });
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
}
module.exports = { listJson, hide };
