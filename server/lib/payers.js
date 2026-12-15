// Who paid for a purchase: Lily or Kay out of their own pocket, or Merlin's Dish itself (the business account).
// Lily and Kay are reimbursed at month end. Merlin's pocket is never reimbursed, the money never left the business.
// A row with nobody named was paid by Lily, which is how every row before this existed was handled.
const PAYERS = ['Lily', 'Kay', "Merlin's pocket"];
const DEFAULT = 'Lily';

// "kay", "Kay", "lily", "merlin", "merlin's", "merlins pocket", "wallet", "account" -> the canonical name, or '' when not understood
function normalisePayer(v) {
  const t = String(v == null ? '' : v).toLowerCase().replace(/['’`]/g, '').replace(/\s+/g, ' ').trim();
  if (!t) return '';
  if (/^lily\b/.test(t)) return 'Lily';
  if (/^kay\b/.test(t)) return 'Kay';
  if (/^(merlin|merlins|merlins dish|the business|business|wallet|merlins wallet|account|merlins account|shop|pocket)\b/.test(t)) return "Merlin's pocket";
  return '';
}
// the payer stored on a row (blank means Lily)
const payerOf = (v) => normalisePayer(v) || DEFAULT;

// A line of its own that sets the payer for the lines below it: "paid by kay", "paid: merlin", "kay paid", "paid kay".
const PAID_LINE = /^(?:paid\s*(?:by)?\s*[:\-]?\s*(\S.*)|(lily|kay|merlins?(?:\s+dish)?(?:\s+pocket)?)\s+paid)$/i;
function paidLine(line) {
  const m = String(line || '').trim().match(PAID_LINE);
  if (!m) return null;
  const who = normalisePayer(m[1] || m[2]);
  return who ? { who } : { who: '', bad: String(line).trim() };
}

module.exports = { PAYERS, DEFAULT, normalisePayer, payerOf, paidLine, PAID_LINE };
