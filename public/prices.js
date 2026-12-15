(function () {
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const m2 = (n) => Number(n).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const status = document.getElementById('status'); const box = document.getElementById('cats'); const find = document.getElementById('find');
  let data = [];

  const perText = (e) => (e.perBigUnit === 'piece' ? `฿${m2(e.perBig)} each` : `฿${m2(e.perBig)} per ${e.perBigUnit}`);
  const row = (i) => {
    const b = i.best; const brand = b.brand ? ` (${esc(b.brand)})` : '';
    const paid = b.price === null ? '' : `฿${m2(b.price)} for ${esc(b.unit)}`;
    const up = i.dearer ? `<small class="up">Last bought ${esc(i.latest.date)} at ฿${m2(i.latest.perBig)}, ${Math.round(i.dearer)}% dearer</small>` : '';
    return `<div class="row"><div><span class="n">${esc(i.name)}${brand}</span><small>${esc(b.shop || 'shop not recorded')}, ${esc(b.date)}</small>${up}</div><div class="p"><b>${perText(b)}</b><small>${paid}</small></div></div>`;
  };
  function draw() {
    const q = find.value.trim().toLowerCase();
    const cats = data.map((c) => ({ name: c.name, items: q ? c.items.filter((i) => i.name.toLowerCase().includes(q)) : c.items })).filter((c) => c.items.length);
    box.innerHTML = cats.length ? cats.map((c) => `<details class="cat" ${q || cats.length === 1 ? 'open' : ''}><summary>${esc(c.name)}<small>${c.items.length}</small></summary>${c.items.map(row).join('')}</details>`).join('') : '<p class="status">Nothing matches.</p>';
  }
  fetch('/api/best-prices').then((r) => r.json().then((d) => { if (!r.ok) throw new Error(d.error || 'Not available'); return d; }))
    .then((d) => { data = d.categories; const n = data.reduce((s, c) => s + c.items.length, 0); status.textContent = `${n} items from your receipts. Tap a category to open it.`; draw(); })
    .catch((err) => { status.className = 'status err'; status.textContent = err.message; });
  find.addEventListener('input', draw);
})();
