// Guess first, Lily approves, then the shorthand is remembered. Nothing is skipped and nothing is logged on a guess.
//
//   ok pork            approves the guess BOH made for "pork" (kept in App State until used)
//   ok pork = Pork - sholder   approves a name Lily types herself
//
// The word is saved as an Ingredient row in the Shorthand tab, the same table the cook notes already read.

const SHORTHAND = 'Shorthand';
const KEY = 'pending_shorthand';
const clean = (s) => String(s || '').toLowerCase().replace(/\s+/g, '');

function askText(result) {
  const lines = [`NOT logged. ${result.dish}, I don't know ${result.unknown.length === 1 ? 'one word' : `${result.unknown.length} words`} in that note, so nothing was costed or taken off stock.`];
  for (const u of result.unknown) {
    const q = `${u.token} ${u.qty}${u.unit && u.unit !== 'g' ? u.unit : 'g'}`;
    if (!u.guess) lines.push(`• "${q}": no guess. Send: ok ${u.token} = full ingredient name`);
    else lines.push(`• "${q}": is it ${u.guess}${u.sure ? '' : ` (or ${u.alternatives.join(', ') || 'another line'})`}? Reply: ok ${u.token}${u.sure ? '' : ` = ${u.guess}`}`);
  }
  lines.push('After you approve, send the same cook note again. It is then remembered for good.');
  return lines.join('\n');
}

async function rememberGuesses(unknown, io = realIo()) {
  const map = JSON.parse((await io.get(KEY)) || '{}');
  for (const u of unknown) if (u.guess) map[clean(u.token)] = u.guess;
  await io.set(KEY, JSON.stringify(map));
}

function realIo() {
  const { getState, setState } = require('./appState');
  const { appendRows } = require('./sheets');
  const { ensureTab } = require('./cookLog');
  return { get: getState, set: setState, save: async (short, full) => { await ensureTab(SHORTHAND, ['Type', 'Short', 'Full name']); await appendRows(SHORTHAND, [['Ingredient', short, full]]); } };
}

async function processApprove(text, io = realIo()) {
  const m = String(text || '').trim().match(/^ok\s+(.+?)(?:\s*(?:=|->|→)\s*(.+))?$/i);
  if (!m) return null;
  const short = m[1].trim();
  let full = m[2] ? m[2].trim() : '';
  const map = JSON.parse((await io.get(KEY).catch(() => '')) || '{}');
  if (!full) full = map[clean(short)] || '';
  if (!full) return null; // not one of ours: let the rest of the commands try
  await io.save(short, full);
  delete map[clean(short)];
  await io.set(KEY, JSON.stringify(map)).catch(() => {});
  return [`Saved: "${short}" now means ${full}. Send the cook note again and it will be logged.`];
}

module.exports = { askText, rememberGuesses, processApprove };
