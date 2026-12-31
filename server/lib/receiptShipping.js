// "shipping 270" and "shipping voucher 38" under a shop: shipping is not part of what the goods cost.
// The net fee comes out of that shop's "paid" total before it is shared over the lines, and is logged on its own as an overhead.
const { PAID_TOTAL } = require('./typedReceipt');

const AMOUNT = '\\s*[:=\\-]?\\s*-?\\s*฿?\\s*(\\d{1,3}(?:,\\d{3})+(?:\\.\\d+)?|\\d+(?:\\.\\d+)?)\\s*(?:thb|baht|฿)?$';
const VOUCHER = new RegExp('^shipping(?:\\s+fee)?\\s+(?:voucher|discount)' + AMOUNT, 'i');
const FEE = new RegExp('^shipping(?:\\s+fee)?' + AMOUNT, 'i');
const BLOCK_START = /^(?:\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?$|(?:shopped\s+at|shop|store|at)\s*[:\-]?\s+\S)/i;
const num = (s) => Number(String(s).replace(/,/g, ''));

function splitShipping(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (!lines.some((l) => VOUCHER.test(l) || FEE.test(l))) return text;
  const out = []; let block = [];
  const close = () => {
    let fee = 0; let off = 0;
    const kept = block.filter((l) => {
      const v = l.match(VOUCHER); if (v) { off += num(v[1]); return false; }
      const f = l.match(FEE); if (f) { fee += num(f[1]); return false; }
      return true;
    });
    const net = Math.round((fee - off) * 100) / 100;
    out.push(...kept.map((l) => {
      const p = net > 0 && l.match(PAID_TOTAL);
      return p ? `paid ${Math.round((num(p[1]) - net) * 100) / 100}` : l;
    }));
    if (net > 0) out.push('overhead', `Shipping fee, ${net}thb`, 'ingredients');
    block = [];
  };
  for (const l of lines) {
    if (BLOCK_START.test(l) && block.some((x) => !BLOCK_START.test(x))) close();
    block.push(l);
  }
  close();
  return out.join('\n');
}

module.exports = { splitShipping };
