// Corrects the price of one ingredient line in a finished batch, without logging the batch again (so the stock lots are not
// touched). Cook Log Lines gets the new unit cost and line cost, the Cook Log row gets the new ingredient cost, total and
// cost per portion, and the Cook Log Sizes rows are scaled by the same ratio (their cost is weight x total / cooked weight).
//
//   recostLine(key, 'Wine - Red - blend', { unitCost: 0.4915 })
//   recostLine(key, 'Stout', { unitCost: 133.75, qty: 1 })   // qty is optional, only when the quantity was also wrong

const COOK_LOG = 'Cook Log';
const COOK_LINES = 'Cook Log Lines';
const COOK_SIZES = 'Cook Log Sizes';
const round2 = (n) => Math.round(n * 100) / 100;
const norm = (s) => String(s || '').toLowerCase().replace(/\s+/g, ' ').trim();

function realIo() { const s = require('./sheets'); return { readTab: s.readTabFresh || s.readTab, updateRow: s.updateRow }; }

async function recostLine(key, lineName, { unitCost, qty }, io = realIo()) {
  const cost = Number(unitCost);
  if (!key || !lineName || !(cost >= 0)) throw new Error('Need the batch, the line name and a price.');
  const lines = await io.readTab(COOK_LINES);
  const at = lines.findIndex((r, i) => i > 0 && String(r[0]) === String(key) && String(r[3]) === 'Ingredient' && norm(r[4]) === norm(lineName));
  if (at < 0) throw new Error(`No ingredient line "${lineName}" in that batch.`);
  const row = lines[at].slice(); while (row.length < 12) row.push('');
  const oldCost = Number(row[10]) || 0;
  const q = qty !== undefined && qty !== null && qty !== '' ? Number(qty) : Number(row[5]);
  const newCost = round2(q * cost);
  row[5] = q; row[7] = Number(cost.toFixed(5)); row[9] = 'Recost'; row[10] = newCost; row[11] = row[11] || '';
  const log = await io.readTab(COOK_LOG);
  const li = log.findIndex((r, i) => i > 0 && String(r[0]) === String(key));
  if (li < 0) throw new Error('That batch is not in the Cook Log.');
  const lr = log[li].slice(); while (lr.length < 12) lr.push('');
  const delta = newCost - oldCost;
  const oldTotal = Number(lr[7]); const yieldN = Number(lr[3]);
  lr[4] = round2(Number(lr[4]) + delta); lr[7] = round2(oldTotal + delta);
  if (yieldN > 0) lr[8] = round2(lr[7] / yieldN);
  const note = `${lineName} recosted ${round2(oldCost)} to ${newCost}`;
  lr[9] = lr[9] ? `${lr[9]} | ${note}` : note;
  await io.updateRow(COOK_LINES, at + 1, row);
  await io.updateRow(COOK_LOG, li + 1, lr);
  const sizes = await io.readTab(COOK_SIZES).catch(() => []);
  const ratio = oldTotal > 0 ? lr[7] / oldTotal : 1;
  for (let i = 1; i < sizes.length; i++) {
    if (String(sizes[i][0]) !== String(key)) continue;
    const sr = sizes[i].slice(); while (sr.length < 9) sr.push('');
    if (Number(sr[6])) sr[6] = round2(Number(sr[6]) * ratio);
    if (Number(sr[8])) sr[8] = Math.round(Number(sr[8]) * ratio * 100000) / 100000;
    await io.updateRow(COOK_SIZES, i + 1, sr);
  }
  return { key, line: lineName, oldLineCost: round2(oldCost), newLineCost: newCost, oldTotal: round2(oldTotal), newTotal: lr[7], perPortion: lr[8] };
}

module.exports = { recostLine };
