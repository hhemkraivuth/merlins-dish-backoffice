// Web routes for the Ledger, reports and huddle. The nightly timer and the LINE group use the same functions.

const svc = require('../lib/ledgerService');
const lineApi = require('../lib/lineApi');
const { formatDMY, parseDate } = require('../lib/dates');
const { withHistory, liveOnly } = require('../lib/history');
const borrowedLib = require('../lib/borrowed');
const drive = require('../lib/driveImport');

const fail = (res, err) => { console.error(err); res.status((err && err.status) || 500).json({ error: String((err && err.message) || err) }); };

// Upload the Grab CSV (form field "csv") or post JSON { csv: "..." }.
async function importGrab(req, res) {
  try {
    const text = req.file ? req.file.buffer.toString('utf8') : (req.body && req.body.csv);
    if (!text) return res.status(400).json({ error: 'No CSV received.' });
    const out = await svc.importGrabCsv(text);
    if (!out.imported) return res.status(400).json({ error: out.problems[0] || 'Nothing could be read from that file.', ...out });
    res.json(out);
  } catch (err) { fail(res, err); }
}

async function manualOrders(req, res) {
  try {
    const text = req.body && req.body.text;
    if (!String(text || '').trim()) return res.status(400).json({ error: 'Nothing was typed.' });
    const out = await svc.addManualOrders(text);
    if (!out.added.length && !out.skipped.length) return res.status(400).json({ error: out.problems[0] || 'No orders could be read.', ...out });
    res.json(out);
  } catch (err) { fail(res, err); }
}

// Picks up every CSV in the "Ready for BOH" Drive folder. The Numbers page button and the timer both use this.
async function driveImport(req, res) {
  try {
    const run = await drive.importFromDrive();
    if (run.busy) return res.status(409).json({ error: 'An import is already running. Try again in a minute.' });
    res.json(run);
  } catch (err) {
    const setup = /DRIVE_|GOOGLE_|File not found|insufficient|permission|403|404/i.test(String(err.message));
    if (setup) return res.status(503).json({ error: `Drive is not set up yet: ${err.message}` });
    fail(res, err);
  }
}

// Used by the timer: import, then tell the BOH group only if something was found.
async function sendDriveImport() {
  const run = await drive.importFromDrive();
  const text = drive.summaryText(run);
  const to = process.env.BOH_GROUP_ID;
  const access = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (text && to && access) await lineApi.push(to, text, access);
  return { ...run, text };
}

async function syncLine(req, res) {
  try { res.json(await svc.syncLineOrders()); } catch (err) { fail(res, err); }
}

async function refresh(req, res) {
  try { res.json(await svc.refreshReports()); } catch (err) { fail(res, err); }
}

const shape = (p) => ({ ...p, from: formatDMY(p.from), to: formatDMY(p.to) });
async function summary(req, res) {
  try {
    const { daily, weekly, monthly } = await svc.computeReports();
    const borrowed = await borrowedLib.loadBorrowed();
    const bank = await borrowedLib.loadBank();
    const bankNow = require('../lib/bankEstimate').estimate(bank, daily, monthly, borrowed);
    res.json({ bank, bankNow, daily: liveOnly(daily).map(shape), weekly: liveOnly(weekly).map(shape), monthly: liveOnly(monthly).map(shape), profit: withHistory(monthly).map((m) => shape({ ...m, borrowed: borrowed.get(m.key) ?? null })) });
  } catch (err) { fail(res, err); }
}

// One day, like a Master Log page. Called by the Reports page when a row is clicked: /api/reports/day?date=DD/MM/YYYY
async function day(req, res) {
  try {
    const date = parseDate(req.query && req.query.date);
    if (!date) return res.status(400).json({ error: 'Send a date like 04/11/2026.' });
    const to = req.query && req.query.to ? parseDate(req.query.to) : null;
    if (req.query && req.query.to && !to) return res.status(400).json({ error: 'The end date was not a date.' });
    res.json(await svc.dayDetailFor(date, to));
  } catch (err) { fail(res, err); }
}

// Triggered by the nightly timer, a Railway cron, or a scheduled task. Needs HUDDLE_TOKEN.
async function runHuddle(req, res) {
  try {
    const token = process.env.HUDDLE_TOKEN;
    if (!token) return res.status(503).json({ error: 'HUDDLE_TOKEN is not set.' });
    if (req.get('x-huddle-token') !== token) return res.status(401).json({ error: 'Wrong token.' });
    res.json(await sendHuddle());
  } catch (err) { fail(res, err); }
}

// Delivery cost per order: what the customer paid for delivery against what the rider was paid.
async function riderFeesList(req, res) {
  try { res.json(await svc.riderOrders({ sync: req.query && req.query.sync === '1' })); } catch (err) { fail(res, err); }
}
async function riderFeesSave(req, res) {
  try { res.json(await svc.saveRiderFee(req.body || {})); } catch (err) { fail(res, err); }
}

async function pit(req, res) {
  try { res.json(await svc.pit()); } catch (err) { fail(res, err); }
}

async function spendSummary(req, res) {
  try { res.json(await svc.spendSummary()); } catch (err) { fail(res, err); }
}
async function cookingSummary(req, res) {
  try { res.json(await svc.cookingSummary()); } catch (err) { fail(res, err); }
}

async function sendHuddle() {
  const { text } = await svc.huddle();
  const to = process.env.BOH_GROUP_ID;
  const access = process.env.LINE_CHANNEL_ACCESS_TOKEN;
  if (to && access) await lineApi.push(to, text, access);
  return { sent: Boolean(to && access), text };
}


// Delete a date range of Ledger rows. Body: { from: "08/09/2026", to: "30/09/2026", channel: "Grab"|"LINE"|"All", dryRun: true|false }
async function deleteRange(req, res) {
  try {
    const b = req.body || {};
    const from = parseDate(b.from); const to = parseDate(b.to);
    if (!from || !to) return res.status(400).json({ error: 'Send both dates like 08/09/2026.' });
    if (to.getTime() < from.getTime()) return res.status(400).json({ error: 'The end date is before the start date.' });
    const target = String(b.target || 'ledger').toLowerCase();
    if (target !== 'ledger') return res.json(await svc.deleteTabRange({ target, from, to, dryRun: !!b.dryRun }));
    const channel = ['all', 'grab', 'line'].includes(String(b.channel || 'all').toLowerCase()) ? b.channel || 'All' : null;
    if (!channel) return res.status(400).json({ error: 'Channel must be Grab, LINE or All.' });
    res.json(await svc.deleteLedgerRange({ from, to, channel, dryRun: !!b.dryRun }));
  } catch (err) { fail(res, err); }
}

async function deleteRow(req, res) {
  try { res.json(await svc.deleteLedgerRow(req.body && req.body.key)); } catch (err) { fail(res, err); }
}

async function updateRow(req, res) {
  try { res.json(await svc.updateLedgerRow(req.body && req.body.key, req.body && req.body.changes)); }
  catch (err) { const bad = /not a number|can't be edited|Nothing to change|No row key/.test(String(err.message)); if (bad) return res.status(400).json({ error: err.message }); fail(res, err); }
}

async function saveBank(req, res) {
  try { res.json(await borrowedLib.saveBank(req.body && req.body.amount, req.body && req.body.asOf, req.body && req.body.upTo)); }
  catch (err) { if (/must (look|be)/.test(String(err.message))) return res.status(400).json({ error: err.message }); fail(res, err); }
}

async function saveBorrowed(req, res) {
  try { res.json(await borrowedLib.saveBorrowed(req.body && req.body.month, req.body && req.body.amount)); }
  catch (err) { if (/must (look|be)/.test(String(err.message))) return res.status(400).json({ error: err.message }); fail(res, err); }
}

async function marketing(req, res) {
  try { res.json(await svc.marketing()); } catch (err) { fail(res, err); }
}
async function addHandoff(req, res) {
  try { await svc.addHandoff(req.body || {}); res.json({ ok: true }); } catch (err) { fail(res, err); }
}
async function addMarketingNote(req, res) {
  try { await svc.addMarketingNote(req.body || {}); res.json({ ok: true }); } catch (err) { fail(res, err); }
}

module.exports = { marketing, addMarketingNote, addHandoff, driveImport, sendDriveImport, saveBorrowed, saveBank, manualOrders, deleteRange, deleteRow, updateRow, importGrab, syncLine, refresh, summary, day, runHuddle, sendHuddle, pit, spendSummary, cookingSummary, riderFeesList, riderFeesSave };
