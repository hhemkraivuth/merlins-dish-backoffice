(function () {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const m2 = (n) => Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const status = document.getElementById('status'); const box = document.getElementById('cats'); const find = document.getElementById('find');
  let data = []; let hidden = [];

  const perText = (e) => (e.perBigUnit === 'piece' ? `฿${m2(e.perBig)} each` : `฿${m2(e.perBig)} per ${e.perBigUnit}`);
  const row = (i) => {
    const b = i.best; const brand = b.brand ? ` (${esc(b.brand)})` : '';
    const paid = b.price === null ? '' : `฿${m2(b.price)} for ${esc(b.unit)}`;
    const up = i.dearer ? `<small class="up">Last bought ${esc(i.latest.date)} at ฿${m2(i.latest.perBig)}, ${Math.round(i.dearer)}% dearer</small>` : '';
    return `<div class="row"><div><span class="n">${esc(i.name)}${brand}</span><small>${esc(b.shop || 'shop not recorded')}, ${esc(b.date)}</small>${up}</div><div class="p"><b>${perText(b)}</b><small>${paid}</small></div></div><button type="button" class="hide" data-hide="${esc(i.name)}" style="font:inherit;font-size:12px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);cursor:pointer;align-self:center">Hide</button></div>`;
  };
  function draw() {
    const q = find.value.trim().toLowerCase();
    const cats = data.map((c) => ({ name: c.name, items: q ? c.items.filter((i) => i.name.toLowerCase().includes(q)) : c.items })).filter((c) => c.items.length);
    const hid = hidden.length ? `<details class="cat"><summary>Hidden<small>${hidden.length}</small></summary>${hidden.map((n) => `<div class="row"><span class="n">${esc(n)}</span><button type="button" data-show="${esc(n)}" style="font:inherit;font-size:12px;padding:4px 8px;border:1px solid var(--line);border-radius:8px;background:var(--card);cursor:pointer">Show again</button></div>`).join('')}</details>` : '';
    box.innerHTML = (cats.length ? cats.map((c) => `<details class="cat" ${q || cats.length === 1 ? 'open' : ''}><summary>${esc(c.name)}<small>${c.items.length}</small></summary>${c.items.map(row).join('')}</details>`).join('') : '<p class="status">Nothing matches.</p>') + hid;
  }
  const load = () => fetch('/api/best-prices').then((r) => r.json().then((d) => { if (!r.ok) throw new Error(d.error || 'Not available'); return d; }))
    .then((d) => { data = d.categories; hidden = d.hidden || []; const n = data.reduce((s, c) => s + c.items.length, 0); status.textContent = `${n} items from your receipts. Tap a category to open it.`; draw(); })
    .catch((err) => { status.className = 'status err'; status.textContent = err.message; });
  load();
  box.addEventListener('click', async (e) => {
    const t = e.target.closest('button'); if (!t) return;
    const name = t.dataset.hide || t.dataset.show; if (!name) return;
    if (t.dataset.hide && !window.confirm(`Hide ${name}? It leaves this list. You can show it again under Hidden.`)) return;
    t.disabled = true;
    await fetch('/api/best-prices/hide', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name, hidden: !!t.dataset.hide }) });
    await load();
  });
  find.addEventListener('input', draw);
})();
