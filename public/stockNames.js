// When are two Stock names the same thing? Used by the Stock page so one item is never listed twice
// (Brisket counted in bags, and Beef - brisket from the receipts). Also loaded by the tests.
(function (root) {
  const STOP = new Set(['cube', 'full', 'blend', 'brand', 'the', 'of', 'and']);
  const stem = (w) => w.replace(/(ed|es|s)$/, '').replace(/e$/, '');
  const tokens = (name) => String(name || '').replace(/\([^)]*\)/g, ' ').toLowerCase().split(/[^a-z0-9฀-๿]+/).filter((w) => w && !STOP.has(w)).map(stem).filter(Boolean);
  const oneOff = (a, b) => {
    if (Math.abs(a.length - b.length) > 1) return false;
    let i = 0; let j = 0; let d = 0;
    while (i < a.length && j < b.length) {
      if (a[i] === b[j]) { i++; j++; continue; }
      if (++d > 1) return false;
      if (a.length > b.length) i++; else if (a.length < b.length) j++; else { i++; j++; }
    }
    return d + (a.length - i) + (b.length - j) <= 1;
  };
  const same = (a, b) => a === b || (a.length >= 5 && b.length >= 5 && oneOff(a, b));
  // The same words in any order ("Knorr cube - pork" and "Knorr - Pork", "Pork mince" and "Pork - minced").
  const sameWords = (a, b) => { const x = tokens(a); const y = tokens(b); return x.length > 0 && x.length === y.length && x.every((t) => y.some((u) => same(t, u))) && y.every((t) => x.some((u) => same(t, u))); };
  // Every word of the short name is in the long one ("Brisket" in "Beef - brisket", "Chuck" in "Beef - chuck roll").
  const covers = (short, long) => { const x = tokens(short); const y = tokens(long); return x.length > 0 && x.every((t) => y.some((u) => same(t, u))); };
  const api = { tokens, sameWords, covers };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.StockNames = api;
}(typeof window !== 'undefined' ? window : globalThis));
