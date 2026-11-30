const $ = (id) => document.getElementById(id);
const esc = (v) => String(v ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const slug = (n) => String(n).toLowerCase().replace(/[^a-z0-9]+/g, '-');

// Where each team's card leads. Top line only here, the detail lives on the team's own page.
const PAGE = { 'Grab sales': 'reports.html', 'Direct sales': 'reports.html', Audit: 'audit.html', Operations: '/#batchcook', Purchasing: '/#receipts', Marketing: 'marketing.html', Strategy: 'marketing.html', Content: 'content-plan.html', VM: 'marketing.html#vm' };

// One short line per team message: first sentence only, names shortened, year dropped.
const TEAM = (v) => esc(String(v).replace('App sales, Direct sales', 'Sales').replace('App sales', 'Grab sales'));
function short(m) {
  let t = String(m).split(/(?<=[.?!])\s/)[0].replace(/\/2026/g, '');
  if (t.length > 90) t = t.slice(0, 87).trimEnd() + '…';
  return t;
}
function chatter(h) {
  return `<p class="ho"><span class="who">${TEAM(h.from)} to ${TEAM(h.to)}</span>${esc(short(h.message))}</p>`;
}


// Long headline text: the word before the first colon stays big, the rest drops to a smaller size so it reads calmly.
function topHtml(text) {
  const top = String(text || '');
  const m = top.length > 18 && top.match(/^([^:]{1,20}:)\s*(.+)$/);
  if (m) return `<span class="top">${esc(m[1])}<span class="sub">${esc(m[2])}</span></span>`;
  return `<span class="top${top.length > 18 ? ' long' : ''}">${esc(top)}</span>`;
}

function card(t) {
  const open = t.openShort || t.open || [];
  return `<section class="team" id="team-${slug(t.name)}">
    <a class="tlink" href="${PAGE[t.name] || '#'}">
      <span class="tname">${esc(t.name)}</span>
      ${topHtml(t.top)}
      <span class="line">${esc(t.line || '')}</span>
      ${t.note ? `<span class="note ${t.stale ? 'stale' : ''}">${esc(t.note)}</span>` : ''}
    </a>
    ${open.length ? `<details class="rest"><summary>Team chatter <span class="n">${open.length}</span></summary>${open.map(chatter).join('')}</details>` : ''}
  </section>`;
}

// "06/11/2026" -> "Friday 6 November 2026"
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function longDate(dmy) {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(dmy || ''));
  if (!m) return dmy || 'The Pit';
  const d = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1]));
  return `${DAYS[d.getUTCDay()]} ${+m[1]} ${MONTHS[+m[2] - 1]} ${m[3]}`;
}

// The pit's look and decorations. Saved in the app, so every phone shows the same pit.
async function initDecor(pit, today) {
  const msg = $('pitMsg'), themeSel = $('pitTheme'), panel = $('pitPanel'), editBtn = $('pitEdit');
  const effective = (t) => (t === 'auto' ? window.PigOffice.autoLook(today) : { theme: t, bday: [] });
  let saved = { theme: 'auto', items: [] };
  const say = (t) => { msg.textContent = t || ''; };
  const post = async (body) => {
    const res = await fetch('/api/pit/layout', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Not saved (${res.status})`);
    return data;
  };
  try {
    const res = await fetch('/api/pit/layout');
    const data = await res.json().catch(() => ({}));
    if (res.ok) saved = data;
  } catch (err) { /* keep the default look */ }
  themeSel.innerHTML = [['auto', 'Automatic'], ['normal', 'Normal'], ...window.PigOffice.THEMES.map((t) => [t.id, t.label])].map(([v, l]) => `<option value="${v}">${esc(l)}</option>`).join('');
  themeSel.value = saved.theme;
  pit.setLook(effective(saved.theme)); pit.setItems(saved.items);

  const GROUPS = window.PigOffice.GROUPS;
  $('pitPalette').innerHTML = Object.keys(GROUPS).map((g) => `<details class="pgroup" data-g="${g}"><summary>${esc(GROUPS[g])}</summary><div class="pitems">${window.PigOffice.TYPES.filter((t) => t.group === g).map((t) => `<button class="pal" type="button" data-t="${t.id}">${window.PigOffice.preview(t.id)}<span>${esc(t.label)}</span></button>`).join('')}</div></details>`).join('');
  // One group open at a time, so the panel stays short.
  $('pitPalette').addEventListener('toggle', (e) => { if (e.target.open) document.querySelectorAll('#pitPalette details').forEach((d) => { if (d !== e.target) d.open = false; }); }, true);
  const marks = (state) => document.querySelectorAll('#pitPalette .pal').forEach((b) => b.classList.toggle('on', state.palette === b.dataset.t));
  pit.onChange((state) => { marks(state); $('pitRemove').disabled = state.selected === null; });
  $('pitPalette').addEventListener('click', (e) => {
    const b = e.target.closest('.pal'); if (!b) return;
    pit.setPalette(b.classList.contains('on') ? null : b.dataset.t);
  });

  const stop = () => { pit.setEditing(false); panel.hidden = true; themeSel.disabled = false; editBtn.textContent = 'Decorate'; };
  editBtn.addEventListener('click', () => {
    if (!panel.hidden) { pit.setItems(saved.items); stop(); say(''); return; }
    pit.setEditing(true); panel.hidden = false; themeSel.disabled = true; editBtn.textContent = 'Close'; say('');
    $('pitRemove').disabled = true;
  });
  $('pitCancel').addEventListener('click', () => { pit.setItems(saved.items); stop(); say('Changes dropped.'); });
  $('pitRemove').addEventListener('click', () => pit.removeSelected());
  $('pitClear').addEventListener('click', () => { if (confirm('Take every decoration you placed out of the pit?')) pit.clear(); });
  $('pitSave').addEventListener('click', async () => {
    try { saved = await post({ theme: saved.theme, items: pit.getItems() }); pit.setItems(saved.items); stop(); say('Saved.'); } catch (err) { say(err.message); }
  });
  themeSel.addEventListener('change', async () => {
    const theme = themeSel.value;
    pit.setLook(effective(theme));
    try { saved = await post({ theme, items: saved.items }); say('Saved.'); } catch (err) { say(err.message); themeSel.value = saved.theme; pit.setLook(effective(saved.theme)); }
  });
}

let officeDrawn = false;
async function load() {
  const s = $('status');
  s.className = 'status'; s.textContent = 'Loading…';
  try {
    const res = await fetch('/api/pit');
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    $('today').textContent = longDate(d.today);
    $('teams').innerHTML = d.teams.map(card).join('');
    if (!officeDrawn && window.PigOffice) {
      officeDrawn = true;
      const pit = window.PigOffice($('office'), d.teams.map((t) => ({ name: t.name, open: [] })), (i) => {
        const el = document.getElementById(`team-${slug(d.teams[i].name)}`);
        if (!el) return;
        el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1500);
      });
      initDecor(pit, d.today);
    }
    s.textContent = '';
  } catch (err) { s.className = 'status err'; s.textContent = err.message; }
}

// Same full list as the Weekly Receipts page.
const loadShop = (refresh) => window.ShoppingPlan && window.ShoppingPlan.load($('shopPlan'), { compact: true, refresh });

// What is left, from the customer bot (read only), live each time the page opens (last saved copy if the bot is unreachable).
async function loadStock(refresh) {
  const box = $('stockLeft');
  try {
    const res = await fetch(`/api/stock-left${refresh ? '?refresh=1' : ''}`);
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    const snap = d.snapshot;
    if (!snap) { box.innerHTML = `<p class="muted">${esc(d.note || 'No stock snapshot yet.')} Set BOT_URL on Railway to the customer bot address so BOH can read it.</p>`; return; }
    const when = new Date(snap.takenAt).toLocaleString('en-AU', { timeZone: 'Asia/Bangkok', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false });
    const rows = snap.items.length
      ? snap.items.map((i) => `<div class="stock-line"><span>${esc(i.name)}</span><b>${i.soldOut ? 'Sold out' : (i.sizes && i.sizes.length ? i.sizes.map((z) => `${z.left} ${esc(z.name)}`).join(', ') : i.left)}</b></div>`).join('')
      : '<p class="muted">The bot has no counts set. Use "setstock" or "left" in the bot group.</p>';
    box.innerHTML = `${rows}<p class="muted">${d.live ? 'Live from the order app, ' : ''}As at ${esc(when)} Bangkok time.${d.note ? ' ' + esc(d.note) : ''}</p>`.replace('Live from the order app, As at', 'Live from the order app, as at');
  } catch (err) { box.innerHTML = `<p class="muted">${esc(err.message)}</p>`; }
}
// Same as typing "left ..." in the LINE group: updates the order app and BOH together.
$('leftForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('leftText').value.trim();
  if (!text) return;
  const btn = $('leftGo'); const msg = $('leftMsg');
  btn.disabled = true; msg.textContent = 'Updating...';
  try {
    const res = await fetch('/api/stock-left/set', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Request failed (${res.status})`);
    const ok = (t, failed) => (failed ? 'not saved' : /^Nothing was changed|saved nothing/i.test(t) ? 'nothing changed' : 'saved');
    msg.textContent = `Order app: ${ok(d.bot, d.botFailed)}. BOH: ${ok(d.boh, d.bohFailed)}.`;
    $('leftDetail').textContent = `Order app\n${d.bot}\n\nBOH\n${d.boh}`;
    $('leftMore').hidden = false;
    if (!d.botFailed || !d.bohFailed) $('leftText').value = '';
    loadStock(false);
  } catch (err) { msg.textContent = err.message; }
  btn.disabled = false;
});
$('reload').addEventListener('click', () => { load(); loadShop(true); loadStock(true); loadAttention(); });
load();
loadStock(false);
loadShop(false);

// Needs attention: things bought on a receipt that the web does not have yet (not in the Price Tracker, not on the Stock page).
async function loadAttention() {
  const box = $('attnBox'); if (!box) return;
  try {
    const res = await fetch('/api/attention');
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || `Could not check (${res.status})`);
    const items = data.items || [];
    box.hidden = !items.length;
    if (!items.length) return;
    $('attnLead').textContent = `${items.length} thing${items.length === 1 ? '' : 's'} from your receipts and orders the web does not have yet. Add stock to the Stock page, or ignore what you do not count (fresh food, for example).`;
    $('attnList').innerHTML = items.map((it) => `<div class="attn-row" data-name="${esc(it.name)}" data-key="${esc(it.key)}">
      <div><b>${esc(it.name)}</b> <span class="muted">bought ${esc(it.bought)}${it.shop ? ', ' + esc(it.shop) : ''}</span>
      ${it.reasons.map((r) => `<div class="muted">${esc(r)}</div>`).join('')}</div>
      <div class="attn-acts">${it.kind === 'sold' ? '' : `<input type="number" min="0" step="any" placeholder="How many" data-count aria-label="How many ${esc(it.name)} you have"><input type="text" placeholder="unit, e.g. pack" data-unit aria-label="Unit"><button type="button" data-add>Add to Stock</button>`}<button type="button" data-ignore>Ignore</button></div>
      <div class="attn-msg muted" data-msg></div></div>`).join('');
  } catch (err) { box.hidden = false; $('attnLead').textContent = `Could not check what is missing: ${err.message}`; $('attnList').innerHTML = ''; }
}
document.addEventListener('click', async (e) => {
  const row = e.target.closest('.attn-row'); if (!row) return;
  const msg = row.querySelector('[data-msg]'); const name = row.dataset.name;
  const post = async (url, body) => {
    const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(d.error || `Not saved (${res.status}). Nothing was changed.`);
  };
  if (e.target.closest('[data-add]')) {
    const count = row.querySelector('[data-count]').value; const unit = row.querySelector('[data-unit]').value;
    if (count === '') { msg.style.color = '#b3261e'; msg.textContent = 'Type how many you have first.'; return; }
    msg.style.color = ''; msg.textContent = 'Saving…';
    try { await post('/api/attention/add-stock', { name, count, unit }); await loadAttention(); loadStock(); } catch (err) { msg.style.color = '#b3261e'; msg.textContent = err.message; }
  } else if (e.target.closest('[data-ignore]')) {
    msg.style.color = ''; msg.textContent = 'Saving…';
    try { await post('/api/attention/ignore', { name: row.dataset.key && row.dataset.key.startsWith('sold:') ? row.dataset.key : name }); await loadAttention(); } catch (err) { msg.style.color = '#b3261e'; msg.textContent = err.message; }
  }
});
loadAttention();

// Audit card: one traffic light line, the detail is on the Audit page.
(async function loadAudit() {
  const box = $('auditCard'); if (!box) return;
  try {
    const res = await fetch('/api/audit'); const v = await res.json().catch(() => ({}));
    if (!res.ok) return;
    box.className = `auditcard ${v.light || ''}`; box.hidden = false;
    $('auditText').textContent = v.never ? 'Audit: not run yet' : v.text;
    $('auditSub').textContent = v.never ? 'Runs every night at 5:00am' : (v.baht >= 1 ? `${'฿' + Math.round(v.baht).toLocaleString('en-AU')} at risk` : (v.count ? 'Tap to review' : 'Books look right'));
  } catch (err) { /* the card stays hidden */ }
})();
