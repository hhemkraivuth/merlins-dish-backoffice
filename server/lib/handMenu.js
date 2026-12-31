// The order app's menu, used to price hand typed orders: "rws r 1" needs no price.
const { PASTAS } = require('./dishes');

const squash = (s) => String(s || '').toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]/g, '');
const NICKNAMES = { aw: 'A&W Root Beer', rootbeer: 'A&W Root Beer', cokezero: 'Coke Zero Zero', enzero: 'EN Ziero', coke: 'Coke Original', bacon: 'Bacon Steak' };

// name: the full name from fullName() or the words as typed. Returns { name, id, variant, price, off } or { error }.
function priceLine(name, feed) {
  const items = (feed && feed.items) || [];
  const m = String(name).trim().match(/^(.*?)\s*(?:\(([^)]*)\))?$/);
  const base = m[1]; const pick = m[2] || '';
  const whole = items.find((i) => squash(i.name) === squash(name));
  let item = whole || items.find((i) => squash(i.name) === squash(base));
  if (!item) {
    const want = squash(NICKNAMES[squash(name)] || name);
    const hits = items.filter((i) => squash(i.name).includes(want));
    if (want.length >= 4 && hits.length === 1) item = hits[0];
  }
  if (!item) return { error: `I don't know "${name}". Put its price after it, like: ${name} 100` };
  let add = 0; let variant = null;
  if (item !== whole || item.requiresSize || item.requiresPasta) {
    const list = item.requiresSize ? feed.sizeOptions : item.requiresPasta ? feed.pastaOptions : null;
    if (list) {
      const opt = list.find((o) => squash(o.name) === squash(pick));
      if (!opt) return { error: item.requiresSize ? `${item.name}: say r or l` : `${item.name}: say the pasta, like ${PASTAS[2].slice(0, 4)}` };
      variant = opt.id; add = opt.mandatorySurcharge || 0;
    }
  }
  const price = item.price + add;
  const off = item.promoPercentOff ? price - Math.round(price * (1 - item.promoPercentOff / 100)) : 0;
  return { name: list0(item, pick, whole), id: item.id, variant, price, off };
}
const list0 = (item, pick, whole) => (!whole && pick && (item.requiresSize || item.requiresPasta) ? `${item.name} (${pick})` : item.name);

async function fetchFeed({ fetchImpl = fetch } = {}) {
  const base = require('./botStock').botUrl();
  if (!base) throw new Error('BOT_URL is not set');
  const res = await fetchImpl(`${base}/api/menu`, { headers: { Accept: 'application/json' } });
  if (!res.ok) throw new Error(`The order app answered ${res.status}`);
  return res.json();
}

module.exports = { priceLine, fetchFeed };
