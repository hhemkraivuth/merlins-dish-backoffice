const { extractReceipt } = require('../lib/vision');
const { appendRows } = require('../lib/sheets');
const { parsePurchaseUnit } = require('../lib/priceBook');

// NEW, SEPARATE tab — never the live Price Log tab in the Merlin's numbers file.
// Lily reviews this and manually copies into Price Log when ready.
const EXPENSE_LOG_TAB = 'Expense Log';

async function handleBatch(req, res) {
  try {
    const files = req.files;
    if (!files || files.length === 0) {
      return res.status(400).json({ error: 'No receipts uploaded' });
    }

    const results = [];
    for (const file of files) {
      try {
        const extracted = await extractReceipt(file.buffer.toString('base64'), file.mimetype);

        const flags = [];
        if (!extracted.shopping_date) flags.push('No shopping date read from receipt');
        if (extracted.uncertain_fields?.length) {
          flags.push(...extracted.uncertain_fields.map((f) => `Vision uncertain: ${f}`));
        }

        // Matches Price Log column shape: Shopping Date | Ingredient | Purchase Price | Purchase Unit | Cost per Recipe Unit | Shopped at | Remarks
        const sheetRows = extracted.line_items.map((item) => {
          // Cost per recipe unit is per gram (or ml, or piece). A "2kg" receipt line is converted to 2000g first.
          const pu = parsePurchaseUnit(`${item.purchase_qty}${item.purchase_unit || ''}`);
          const base = pu && pu.qty > 0 ? pu.qty : item.purchase_qty;
          const costPerRecipeUnit = base > 0 ? Number((item.purchase_price / base).toFixed(5)) : '';
          return [
            extracted.shopping_date || '',
            item.item_name,
            item.purchase_price,
            `${item.purchase_qty}${item.purchase_unit}`,
            costPerRecipeUnit,
            extracted.shopped_at || '',
            flags.length ? flags.join('; ') : '',
          ];
        });

        await appendRows(EXPENSE_LOG_TAB, sheetRows);

        results.push({
          file: file.originalname,
          itemsLogged: sheetRows.length,
          receiptTotal: extracted.receipt_total,
          flags,
        });
      } catch (err) {
        results.push({ file: file.originalname, error: err.message });
      }
    }

    const flaggedCount = results.filter((r) => r.flags?.length).length;
    res.json({ processed: results.length, flagged: flaggedCount, results });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: err.message });
  }
}

// Typed receipts from the web page. Same parser and same Expense Log rows as the LINE group.
function createTyped(getDeps) {
  return async function handleTyped(req, res) {
    try {
      const text = String((req.body && req.body.text) || '').trim();
      if (!text) return res.status(400).json({ error: 'Type the receipt first.' });
      const { processTypedReceipt } = require('../lib/cookService');
      const { processReceiptUndo } = require('../lib/receiptUndo');
      const { bangkokToday } = require('../lib/dates');
      const { normalisePayer } = require('../lib/payers');
      const deps = { ...getDeps(), typedVia: 'Typed on the web', paidBy: normalisePayer(req.body && req.body.paidBy) };
      // "size anchovies 680g" (the reply to a tin or bottle line tells her to send it) works here as well as in LINE
      const sizeLine = /^size\s+(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kg|g|gm|grams?|ml|l|ltr)$/i;
      if (sizeLine.test(text) && deps.setPackSize) {
        const { matchIngredient } = require('../lib/typedReceipt');
        const sz = text.match(sizeLine);
        const m = matchIngredient(sz[1], await deps.loadCatalogue());
        if (!m.name) return res.json({ replies: [m.ambiguous ? `Nothing changed. "${sz[1]}" could be:\n${m.ambiguous.map((n) => `• ${n}`).join('\n')}\nType the full name.` : `Nothing changed. I don't know an ingredient called "${sz[1]}".`] });
        const size = `${sz[2].replace(',', '.')}${sz[3].toLowerCase()}`;
        const done = await deps.setPackSize(m.name, size);
        return res.json({ replies: [`${m.name}: one tin, bottle or bag is now ${size} (${done}). Type the receipt line again and it will be read with that size.`] });
      }
      // "free 1/12" then "knorr pork 6 packs of 48 pcs": free stock goes into the lots at 0 baht, never into the Expense Log
      if (/^free\b/i.test(text)) return res.json({ replies: await require('../lib/lotService').processFree(text, bangkokToday(), deps) });
      const replies = (deps.undo && await processReceiptUndo(text, deps.undo)) || await processTypedReceipt(text, bangkokToday(), deps);
      if (!replies) {
        return res.status(400).json({ error: 'I could not find any item lines. Each line needs a quantity and a price, for example: minced pork 1000g 110thb' });
      }
      res.json({ replies });
    } catch (err) {
      console.error(err);
      res.status(500).json({ error: err.message });
    }
  };
}

function defaultTypedDeps() {
  return require('../lib/receiptDeps').buildReceiptDeps();
}

const handleTyped = createTyped(defaultTypedDeps);

module.exports = { handleBatch, handleTyped, createTyped };
