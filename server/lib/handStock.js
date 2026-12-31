// Hand typed orders take cooked stock off the order app, and Delete or Edit in the Numbers page puts it right again.
// What each Ledger row took is kept in App State "hand_stock" { rowKey: taken }.
const KEY = 'hand_stock';
const deps = () => ({ act: require('./botAdmin').act, get: require('./appState').getState, set: require('./appState').setState });
const iso = (dmy) => String(dmy).split('/').reverse().join('-');

async function load(get) { try { const v = await get(KEY); return (typeof v === 'string' ? JSON.parse(v) : v) || {}; } catch { return {}; } }
const save = (set, map) => set(KEY, JSON.stringify(Object.fromEntries(Object.entries(map).slice(-150))));

// lines: [{ key, id, variant, qty }]. Returns the lines for the reply.
async function take(lines, dmy, d = deps()) {
  if (!lines.length) return [];
  try {
    const out = await d.act('stock/sold', { day: iso(dmy), lines });
    const map = await load(d.get);
    const notes = [];
    out.taken.forEach((t, i) => {
      if (t.dish || t.variantQty) map[lines[i].key] = t;
      const label = `${t.name}${t.variant ? ` ${t.variant}` : ''}`;
      if (t.recounted) notes.push(`${label}: you counted it since, so left as is`);
      else if (t.left !== null) notes.push(`${label}: ${t.left} left`);
    });
    await save(d.set, map);
    return notes;
  } catch (err) {
    return [`Stock NOT taken off, the order app did not answer (${err.message})`];
  }
}

async function giveBack(keys, d = deps()) {
  const map = await load(d.get);
  const hit = keys.filter((k) => map[k]);
  if (!hit.length) return 0;
  await d.act('stock/return', { taken: hit.map((k) => map[k]) });
  hit.forEach((k) => delete map[k]);
  await save(d.set, map);
  return hit.length;
}

// An edited quantity: give the old one back, take the new one.
async function requantify(key, qty, dmy, d = deps()) {
  const old = (await load(d.get))[key];
  if (!old || !(qty >= 0)) return;
  await giveBack([key], d);
  if (qty > 0) await take([{ key, id: old.id, variant: old.variant, qty }], dmy, d);
}

module.exports = { take, giveBack, requantify, KEY };
