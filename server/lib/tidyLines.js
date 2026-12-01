// Cleans the Cook Log Lines tab: removes a line that was saved twice (every column identical), and renames a line
// (for example "Chiangmai Winter" back to "Stout", the name Lily keeps so the brand can change later).
// io: { readTab(tab), deleteRowsWhere(tab, fn), updateCells(tab, row, [{col, value}]) }  (real sheets by default)

const COOK_LINES = 'Cook Log Lines';
const LINE_COL = 4;

function realIo() {
  const s = require('./sheets');
  return { readTab: s.readTabFresh, deleteRowsWhere: s.deleteRowsWhere, updateCells: s.updateCells };
}

async function tidyLines({ rename } = {}, io = realIo()) {
  const seen = new Set();
  const removed = await io.deleteRowsWhere(COOK_LINES, (r) => {
    const k = r.map((c) => String(c ?? '')).join('\u0001');
    if (!String(r[0] || '').trim()) return false;
    if (seen.has(k)) return true;
    seen.add(k);
    return false;
  });
  let renamed = 0;
  if (rename && rename.from && rename.to) {
    const rows = await io.readTab(COOK_LINES);
    for (let i = 1; i < rows.length; i++) {
      if (String(rows[i][LINE_COL] || '').trim() === String(rename.from).trim()) {
        await io.updateCells(COOK_LINES, i + 1, [{ col: LINE_COL, value: String(rename.to) }]);
        renamed++;
      }
    }
  }
  return { removed, renamed };
}

module.exports = { tidyLines };
