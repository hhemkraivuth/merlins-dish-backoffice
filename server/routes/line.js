// LINE webhook for the back of house group (its own LINE channel, separate from the
// customer bot's). Only messages from BOH_GROUP_ID are acted on.

const { verifySignature, reply, push, getContent } = require('../lib/lineApi');
const { processReceipt, HELP } = require('../lib/cookService');
const { runCommands } = require('../lib/textCommands');
const { defaultShorthand, applyShorthandRows } = require('../lib/aliases');
const { bangkokToday } = require('../lib/dates');

const seenEvents = new Map(); // webhookEventId -> timestamp, so LINE redeliveries are not processed twice
function alreadySeen(id) {
  if (!id) return false;
  if (seenEvents.has(id)) return true;
  seenEvents.set(id, Date.now());
  if (seenEvents.size > 500) seenEvents.delete(seenEvents.keys().next().value);
  return false;
}

function defaultDeps() {
  const live = require('../lib/liveData');
  const { appendRows } = require('../lib/sheets');
  const { getAllStock, setStockCount, deductStock } = require('../lib/stockCounts');
  const cookLog = require('../lib/cookLog');
  const { extractReceiptWithCatalogue } = require('../lib/receiptVision');
  const lots = require('../lib/ingredientLots');
  const packs = require('../lib/packSizes');
  const rd = require('../lib/receiptDeps').buildReceiptDeps();
  const lotDeps = {
    // "free" also moves the Stock page count and the Meat cards, and records it for "undo free" (same deps as the web receipt box)
    stockItems: rd.stockItems, adjustPacks: rd.adjustPacks, addMeatBags: rd.addMeatBags, recordEffects: rd.recordEffects,
    loadLotBook: () => lots.loadLotBook(bangkokToday()),
    saveLots: lots.saveLots,
    addLots: lots.addLots,
    loadUntracked: lots.loadUntracked,
    ensureTab: cookLog.ensureTab,
    appendRows,
    loadLevels: require('../lib/reorderLevels').loadLevels,
    setLevel: require('../lib/reorderLevels').setLevel,
    loadCatalogue: live.loadCatalogue,
    loadPriceBook: live.loadPriceBook,
    setPackSize: packs.setPackSize,
    undoBatch: async (words, date) => {
      // "undo bolo 29/10": a dish word from the Shorthand tab means the dish's full name in the Cook Log.
      let tab = null;
      try { tab = applyShorthandRows(defaultShorthand(), await cookLog.readShorthandRows()).dishes.get(String(words || '').toLowerCase().replace(/\s+/g, '')); } catch (err) { /* fall back to the words as typed */ }
      return require('../lib/batchUndo').undoBatch(tab || words, date);
    },
  };

  return {
    token: process.env.LINE_CHANNEL_ACCESS_TOKEN,
    secret: process.env.LINE_CHANNEL_SECRET,
    groupId: process.env.BOH_GROUP_ID,
    reply, push, getContent,
    note: {
      loadShorthand: async () => {
        try { return applyShorthandRows(defaultShorthand(), await cookLog.readShorthandRows()); }
        catch (err) { console.error('Shorthand tab unavailable, using defaults:', err.message); return defaultShorthand(); }
      },
      loadRecipe: live.loadRecipe,
      loadPriceBook: live.loadPriceBook,
      isLogged: cookLog.isLogged,
      batchKey: cookLog.batchKey,
      writeBatch: cookLog.writeBatch,
      tidy: cookLog.tidyCookLogs,
      deductStock,
      deductBags: (result, key) => require('../lib/bagDeduct').deductForBatch(result, key, undefined, { guess: true }),
      meatInHand: (names) => require('../lib/bagDeduct').inHand(names),
      loadLotBook: lotDeps.loadLotBook,
      saveLots: lotDeps.saveLots,
      openBatches: require('../lib/openBatches').api(),
    },
    lots: lotDeps,
    waste: {
      loadShorthand: async () => {
        try { return applyShorthandRows(defaultShorthand(), await cookLog.readShorthandRows()); }
        catch (err) { return defaultShorthand(); }
      },
      loadCookBatches: async () => {
        const svc = require('../lib/ledgerService');
        return svc.cookBatchesFrom(await svc.readOrEmpty('Cook Log'), await svc.readOrEmpty('Cook Log Sizes'));
      },
      ensureTab: cookLog.ensureTab,
      appendRows,
      // After a stock count, close the low stock and aged notes that no longer apply, so the Pit and To Do clear at once.
      afterCount: () => { require('../lib/ledgerService').refreshHandoffs().catch((err) => console.error('Handoffs were not refreshed after a count:', err.message)); },
      deleteRowsWhere: (tab, pred) => require('../lib/sheets').deleteRowsWhere(tab, pred),
    },
    swap: {
      loadShorthand: async () => {
        try { return applyShorthandRows(defaultShorthand(), await cookLog.readShorthandRows()); }
        catch (err) { return defaultShorthand(); }
      },
      loadRecipe: live.loadRecipe,
      loadCatalogue: live.loadCatalogue,
      readRows: () => cookLog.readShorthandRows(),
      saveSwap: async (row) => { await cookLog.readShorthandRows(); await appendRows(cookLog.SHORTHAND, [row], { raw: true }); },
      deleteSwaps: (pred) => require('../lib/sheets').deleteRowsWhere(cookLog.SHORTHAND, pred),
    },
    rider: {
      findOrders: (dmy) => require('../lib/ledgerService').findLineOrders(dmy),
      saveRider: (rows, keys) => require('../lib/ledgerService').saveRider(rows, keys),
    },
    reports: {
      huddle: () => require('../lib/ledgerService').huddle(),
      period: (type) => require('../lib/ledgerService').periodText(type),
      sync: () => require('../lib/ledgerService').syncLineOrders(),
    },
    stock: { getAll: getAllStock, setCount: setStockCount },
    botAct: (action, body) => require('../lib/botAdmin').act(action, body),
    grabScreen: (picture, deps) => require('../lib/grabStock').applyGrabScreen(picture, { run: (text) => runCommands(text, deps) }),
    // Photo receipts are off unless RECEIPT_PHOTOS=on (they need an Anthropic key). Typed receipts always work.
    receiptPhotos: String(process.env.RECEIPT_PHOTOS || '').toLowerCase() === 'on',
    receipt: require('../lib/receiptDeps').buildReceiptDeps(),
  };
}

function createHandler(getDeps) {
  async function sendBack(deps, ev, text) {
    try {
      await deps.reply(ev.replyToken, text, deps.token);
    } catch (err) {
      // Reply tokens expire quickly (a receipt read can be slow), so fall back to a push.
      try { await deps.push(ev.source.groupId, text, deps.token); }
      catch (err2) { console.error('LINE reply and push both failed:', err2.message); }
    }
  }

  async function handleEvent(deps, ev) {
    if (ev.type !== 'message' || !ev.source || ev.source.type !== 'group') return;
    if (alreadySeen(ev.webhookEventId)) return;

    const isText = ev.message.type === 'text';
    const text = isText ? ev.message.text.trim() : '';

    // Setup helper: before BOH_GROUP_ID is set, the only thing the bot does is tell you the group id.
    if (!deps.groupId) {
      if (isText && /^(groupid|group id)$/i.test(text)) await sendBack(deps, ev, `This group's id is:\n${ev.source.groupId}\n\nPut it in Railway as BOH_GROUP_ID.`);
      return;
    }
    if (ev.source.groupId !== deps.groupId) return;

    if (isText) {
      if (/^(help|\?)$/i.test(text)) return sendBack(deps, ev, HELP);
      let replies;
      try {
        const sent = new Date(ev.timestamp || Date.now());
        replies = await runCommands(text, deps, sent.getTime());
      } catch (err) {
        // Never fail silently in the group: say what went wrong and that nothing was logged.
        console.error('Cook note failed:', err);
        const msg = String((err && err.message) || err).slice(0, 300);
        const access = /permission|403|404|not found|forbidden/i.test(msg)
          ? "\nThis usually means a sheet isn't shared with the app's service account (Merlin's numbers as Viewer, Claude Log as Editor)."
          : '';
        return sendBack(deps, ev, `I couldn't process that. Nothing was changed.\nReason: ${msg}${access}`);
      }
      if (!replies) {
        // Never go quiet: say plainly that the message wasn't understood.
        return sendBack(deps, ev, `I didn't recognise that as a cook note, a stock command or a receipt, so nothing was changed.\nSend "help" to see the formats.`);
      }
      for (const r of replies) await sendBack(deps, ev, r);
      return;
    }

    if (ev.message.type === 'image') {
      // A Grab menu screenshot sets the stock left. Any other photo carries on as before.
      if (deps.grabScreen) {
        try {
          const replies = await deps.grabScreen(await deps.getContent(ev.message.id, deps.token), deps);
          if (replies) { for (const r of replies) await sendBack(deps, ev, r); return; }
        } catch (err) {
          console.error('Grab screenshot failed:', err);
          // A receipt photo must still be read if the Grab check is the part that broke.
          if (!deps.receiptPhotos) return sendBack(deps, ev, `Couldn't read that picture (${String(err.message).slice(0, 200)}). Nothing changed. You can still type: left dbs 1, cs 4`);
        }
      }
      if (!deps.receiptPhotos) {
        return sendBack(deps, ev, 'I could not see a Grab menu in that picture, so no stock changed. Receipt photos are switched off. Type it instead, for example:\nleft dbs 1, cs 4\nor a receipt:\n18/10\nminced pork 1000g 110thb');
      }
      try {
        const content = await deps.getContent(ev.message.id, deps.token);
        const sent = new Date(ev.timestamp || Date.now());
        const messageDate = bangkokToday(sent.getTime());
        const out = await processReceipt(content, messageDate, deps.receipt);
        await sendBack(deps, ev, out);
      } catch (err) {
        console.error('Receipt failed:', err);
        await sendBack(deps, ev, `Couldn't process that photo (${err.message}). Nothing was logged.`);
      }
    }
  }

  return async function webhook(req, res) {
    const deps = getDeps();
    if (!deps.secret || !deps.token) return res.status(503).json({ error: 'LINE channel not configured' });
    if (!verifySignature(req.rawBody, req.get('x-line-signature'), deps.secret)) return res.status(401).json({ error: 'bad signature' });

    res.sendStatus(200); // answer LINE straight away, work continues in the background
    for (const ev of (req.body && req.body.events) || []) {
      handleEvent(deps, ev).catch((err) => console.error('LINE event failed:', err));
    }
  };
}

let defaults = null;
const webhook = createHandler(() => (defaults = defaults || defaultDeps()));

module.exports = { webhook, createHandler, getDefaultDeps: () => (defaults = defaults || defaultDeps()) };
