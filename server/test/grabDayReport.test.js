const test = require('node:test');
const assert = require('node:assert/strict');
const { dayReports, reportText } = require('../lib/grabDayReport');
const { summaryText } = require('../lib/driveImport');
const d = new Date(Date.UTC(2026, 11, 14));
const o = (no, money, flags = '') => ({ date: d, channel: 'Grab', type: 'Order', orderNo: no, qty: 1, moneyIn: money, net: money * 0.7, flags, desc: 'x' });
test('the handover message says what the day made and what is missing', () => {
  const ledger = [o('A1', 300), o('A2', 200, 'XXXXXX')];
  const t = [{ date: d, orders: 3, gross: 700, net: 490, adFee: 40 }];
  const text = reportText(dayReports(['14/12/2026'], ledger, t));
  assert.match(text, /2 orders, sales ฿500\.00/);
  assert.match(text, /PDF says 3 orders, sales ฿700\.00, Grab net ฿490\.00, ads ฿40\.00, so ฿450\.00 after ads/);
  assert.match(text, /1 order missing from the CSV, sales short by ฿200\.00\. Order numbers we have: A1, A2/);
  assert.match(text, /check these.*A2/);
  assert.match(summaryText({ files: [{ name: 'f.csv', ok: true, moved: true, orders: 2, imported: 3, days: ['14/12/2026'] }], dayReport: text }), /Grab handover[\s\S]*PDF says 3 orders/);
  const ok = reportText(dayReports(['14/12/2026'], [o('A1', 300)], [{ date: d, orders: 1, gross: 300, net: 210, adFee: 0 }]));
  assert.match(ok, /Matches the PDF/);
});
test('bacon home style is bacon slice', () => {
  const { matchIngredient } = require('../lib/typedReceipt');
  assert.equal(matchIngredient('bacon home style', ['Homestyle bacon']).name, 'Homestyle bacon');
});
