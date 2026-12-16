// What the BOH group is told after a Grab handover: how much the day made and what does not add up.
// ledger: ledgerObjects(). totals: totalsFrom(). days: ['DD/MM/YYYY'].
const { formatDMY } = require('./dates');
const r2 = (x) => Math.round(x * 100) / 100;
const baht = (n) => `฿${r2(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function dayReports(days, ledger, totals) {
  return (days || []).map((day) => {
    const rows = ledger.filter((r) => r.channel === 'Grab' && formatDMY(r.date) === day);
    const orderRows = rows.filter((r) => r.type === 'Order');
    const orderNos = [...new Set(orderRows.map((r) => r.orderNo).filter(Boolean))];
    const flaggedNos = [...new Set(orderRows.filter((r) => r.flags).map((r) => r.orderNo || r.desc))];
    const gross = orderRows.reduce((s, r) => s + (r.qty || 1) * (r.moneyIn || 0), 0);
    const net = rows.reduce((s, r) => s + (r.net || 0), 0);
    const t = totals.find((x) => formatDMY(x.date) === day) || null;
    return { day, orders: orderNos.length, orderNos, flaggedNos, gross: r2(gross), net: r2(net), t };
  });
}

function reportText(reports) {
  const out = [];
  for (const d of reports) {
    const bits = [];
    if (!d.orders && !d.t) { out.push(`Grab ${d.day}: nothing in the books yet.`); continue; }
    bits.push(`Grab ${d.day}: ${d.orders} orders, sales ${baht(d.gross)}`);
    if (d.t) {
      const ad = d.t.adFee || 0;
      bits.push(`PDF says ${d.t.orders ?? '?'} orders, sales ${baht(d.t.gross)}, Grab net ${baht(d.t.net)}${ad ? `, ads ${baht(ad)}, so ${baht(d.t.net - ad)} after ads` : ''}`);
      const dGross = r2(d.gross - d.t.gross);
      const missing = d.t.orders !== null && d.t.orders !== undefined ? d.t.orders - d.orders : 0;
      if (missing > 0 || Math.abs(dGross) > 0.5) {
        bits.push(`NOT matching: ${missing > 0 ? `${missing} order${missing > 1 ? 's' : ''} missing from the CSV` : 'orders match but money differs'}${Math.abs(dGross) > 0.5 ? `, sales ${dGross < 0 ? 'short' : 'over'} by ${baht(Math.abs(dGross))}` : ''}. Order numbers we have: ${d.orderNos.join(', ') || 'none'}. The missing one is the Grab order not in that list`);
      } else bits.push('Matches the PDF');
    } else bits.push('no PDF totals yet to check against');
    if (d.flaggedNos.length) bits.push(`check these, they carry XXXXXX or a missing figure: ${d.flaggedNos.join(', ')}`);
    out.push(bits.join('. ') + '.');
  }
  return out.join('\n');
}

module.exports = { dayReports, reportText };
