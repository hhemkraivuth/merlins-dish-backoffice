const { buildBestPriceList } = require('../lib/bestPriceList');

async function listJson(req, res) {
  try {
    const live = require('../lib/liveData');
    const { guessCategory, CATEGORIES } = require('../lib/stockCounts');
    let over = {};
    try { over = JSON.parse((await require('../lib/appState').getState('stock_item_categories')) || '{}'); } catch (err) { /* no overrides */ }
    res.json({ categories: buildBestPriceList(await live.loadPriceBook(), over, guessCategory, CATEGORIES) });
  } catch (err) { console.error(err); res.status(500).json({ error: err.message }); }
}
module.exports = { listJson };
