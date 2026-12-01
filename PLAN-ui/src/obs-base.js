/* ——— v24: la superficie delle Basi, condivisa ———
   Dataview e Kanban non hanno un aspetto loro: si disegnano con la superficie delle Basi di Fub, la stessa del blocco
   Base dell'editor (la barra con le viste, le pastiglie, la tabella, l'elenco, il calendario, la bacheca). Le classi
   dell'editor (.base, .bbar, .bview, .bb, .bnew, .bchips, .fchip, .bbody, .btab, .cal, .ev) stanno nel markup; le
   aggiunte hanno il prefisso «ob-». Ciò che si cambia dalla barra (ordinare, cercare, il mese) vale solo per la vista:
   il file non si tocca, e al prossimo avvio la vista torna com'è scritta. */
const OB_BV = {};   /* per blocco: { view, sort: [colonna, 1|-1] | null, q, find, month } */
const obBv = (key, view) => (OB_BV[key] ||= { view, sort: null, q: '', find: false, month: null });

/* la cornice: barra, pastiglie, corpo, piede */
function obBase(o) {
  const st = obBv(o.key, o.view);
  const views = o.views.map(([k, n, i]) => `<button type="button" class="bview" data-ob-bv="${o.key}|${k}" aria-pressed="${st.view === k}" title="${n}">${use(i)}<span class="bl">${n}</span></button>`).join('');
  const find = `<button type="button" class="bb${st.find ? ' on' : ''}" data-ob-bfind="${o.key}" aria-pressed="${st.find}" aria-label="Cerca nella vista" data-tip="Cerca nella vista: nasconde le righe, non tocca il file">${use('search')}</button>`;
  const chips = [...(o.chips || []), ...(st.find ? [`<label class="ob-bq">${use('search')}<input type="search" data-ob-bq="${o.key}" value="${esc(st.q)}" placeholder="Cerca nella vista" aria-label="Cerca nella vista" spellcheck="false"></label>`] : [])].join('');
  if (st.q) queueMicrotask(obBaseRefilter);   /* la ricerca sopravvive al ridisegno: il blocco è già nella pagina */
  return `<div class="blk ob-base${o.cls ? ' ' + o.cls : ''}" data-t="base" data-ob-base="${o.key}"${o.at != null ? ` data-ob-line="${o.at}"` : ''}${o.attrs || ''}><div class="base"><div class="bbar"><div class="bviews" role="group" aria-label="Viste">${views}</div>${o.label ? `<span class="ob-blabel" data-tip="${esc(o.labelTip || '')}">${o.label}</span>` : ''}<span class="sp"></span>${o.tools || ''}${find}${o.more ? `<button type="button" class="bb" data-ob-bmore="${o.key}" aria-label="Altro" data-tip="Altro">${use('dots')}</button>` : ''}${o.newBtn || ''}</div><div class="bchips">${chips}</div><div class="bbody">${o.body}</div>${o.foot != null ? `<div class="ob-bfoot" data-ob-bfoot="${esc(o.foot)}">${esc(o.foot)}</div>` : ''}</div></div>`;
}
/* l'ordine «solo per ora»: una pastiglia come quella delle Basi, che dice che il file non cambia */
const obSortChip = (name, dir) => `<span class="fchip" data-tip="Solo per questa vista: il file non cambia">${use('sort')}${esc(name)} ${dir > 0 ? '↑' : '↓'} <small class="ob-fnote">solo per ora</small><button type="button" data-ob-unsort aria-label="Togli l'ordinamento">${use('x')}</button></span>`;

/* la Tabella: le intestazioni con la figura del tipo; un clic sull'intestazione ordina (per ora) */
function obBTable(o) {
  const st = OB_BV[o.key], s = st && st.sort;
  const head = o.cols.map((c, i) => `<th scope="col"${o.sortable === false ? '' : ` data-ob-sortcol="${o.key}|${i}" aria-sort="${s && s[0] === i ? (s[1] > 0 ? 'ascending' : 'descending') : 'none'}"`}>${use(c.icon || 'text')}${esc(c.name)}${s && s[0] === i ? (s[1] > 0 ? ' ↑' : ' ↓') : ''}</th>`).join('');
  const tr = (r) => `<tr data-ob-row${r.attrs || ''}>${r.cells.map((c, i) => `<td${i === 0 && o.first !== false ? ' class="t"' : ''}${r.edit && r.edit[i] ? ` data-ob-cell="${esc(r.edit[i])}" tabindex="0" data-tip="Clic per cambiare: si scrive nelle proprietà della nota"` : ''}>${c}</td>`).join('')}</tr>`;
  const body = (o.groups || [{ rows: o.rows }]).map((g) => (g.head != null ? `<tr class="ob-bgrp"><td colspan="${o.cols.length}">${g.head}<small>${g.rows.length}</small></td></tr>` : '') + g.rows.map(tr).join('')).join('');
  return `<table class="btab ob-btab"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}
/* l'Elenco: una riga per nota, il nome e poi i campi */
function obBList(groups) {
  return `<div class="ob-blist">${groups.map((g) => `${g.head != null ? `<div class="ob-bgh" role="heading" aria-level="4">${g.head}<small>${g.rows.length}</small></div>` : ''}<ul>${g.rows.map((r) => `<li data-ob-row${r.attrs || ''}><span class="ob-bl-n">${r.name}</span>${r.sub ? `<span class="ob-bl-s">${r.sub}</span>` : ''}</li>`).join('')}</ul>`).join('')}</div>`;
}
/* il Calendario: il mese con le frecce e «Oggi», le note sul loro giorno */
const OB_MESI = ['Gennaio', 'Febbraio', 'Marzo', 'Aprile', 'Maggio', 'Giugno', 'Luglio', 'Agosto', 'Settembre', 'Ottobre', 'Novembre', 'Dicembre'];
function obBCal(key, items, none) {
  const st = OB_BV[key]; if (!st.month) st.month = TODAY.slice(0, 7);
  const [y, m] = st.month.split('-').map(Number), first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7, days = new Date(y, m, 0).getDate();
  const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const on = (s) => items.filter((x) => x.d === s), cell = (d, out) => { const s = iso(d), l = on(s); return `<div class="${out ? 'out' : s === TODAY ? 'today' : ''}" data-day="${s}"><span class="d">${d.getDate()}</span>${l.slice(0, 3).map((x) => `<span class="ev ${x.cls || 'k-green'}" data-ob-row>${x.html}</span>`).join('')}${l.length > 3 ? `<span class="ob-more">+${l.length - 3}</span>` : ''}</div>`; };
  let h = ['lun', 'mar', 'mer', 'gio', 'ven', 'sab', 'dom'].map((d) => `<div class="dow">${d}</div>`).join('');
  for (let i = lead; i > 0; i--) h += cell(new Date(y, m - 1, 1 - i), true);
  for (let d = 1; d <= days; d++) h += cell(new Date(y, m - 1, d), false);
  const tail = (7 - ((lead + days) % 7)) % 7; for (let i = 1; i <= tail; i++) h += cell(new Date(y, m, i), true);
  const nod = items.filter((x) => !x.d).length;
  return `<div class="ob-bcal-h"><button type="button" class="bb" data-ob-cal="${key}|-1" aria-label="Mese prima">${use('chev-l')}</button><b>${OB_MESI[m - 1]} ${y}</b><button type="button" class="bb" data-ob-cal="${key}|1" aria-label="Mese dopo">${use('chev-r')}</button><button type="button" class="bb" data-ob-cal="${key}|0">Oggi</button><span class="sp"></span>${nod ? `<small>${nod === 1 ? none[0] : none[1].replace('%', nod)}</small>` : ''}</div><div class="cal ob-bcal">${h}</div>`;
}

/* ——— i gesti della superficie: valgono per Dataview e per Kanban ——— */
const obBaseOf = (el) => { const b = el.closest('[data-ob-base]'); return b ? b.dataset.obBase : null; };
const obAfter = (v) => v.slice(v.lastIndexOf('|') + 1);
function obBaseRefilter() { for (const r of $$('[data-ob-base]')) { const st = OB_BV[r.dataset.obBase]; if (st && st.q) obBaseFilter(r); } }
const OB_BASE_MORE = {};   /* chi ha il menu «Altro»: chiave del blocco → () => voci */
const OB_BASE_SORT = {};   /* chi sa ordinare dalla barra: chiave → () => voci */
function obBaseFilter(root) {
  const st = OB_BV[root.dataset.obBase], q = (st.q || '').trim().toLowerCase(), rows = $$('[data-ob-row]', root);
  let n = 0; for (const r of rows) { const hit = !q || r.textContent.toLowerCase().includes(q); r.hidden = !hit; if (hit) n++; }
  /* un titoletto di gruppo resta solo se sotto qualcosa si vede */
  for (const g of $$('tr.ob-bgrp', root)) { let x = g.nextElementSibling, any = false; while (x && !x.classList.contains('ob-bgrp')) { if (!x.hidden) any = true; x = x.nextElementSibling; } g.hidden = !any; }
  for (const g of $$('.ob-bgh, .ob-tl-sub', root)) { const l = g.nextElementSibling; g.hidden = !!l && l.tagName === 'UL' && !$$('[data-ob-row]', l).some((r) => !r.hidden); }
  const f = $('[data-ob-bfoot]', root); if (f) f.textContent = q ? `Risultati: ${n} di ${rows.length}` : f.dataset.obBfoot;
}
document.addEventListener('click', (e) => {
  const t = e.target, key = t.closest && obBaseOf(t); if (!key) return;
  const st = OB_BV[key]; let el;
  if ((el = t.closest('[data-ob-bv]'))) { const v = obAfter(el.dataset.obBv); if (st.view !== v) { st.view = v; st.sort = null; if (!(key.startsWith('kb:') && kbSetView(key.slice(3), v))) obRefresh(); } return; }
  if ((el = t.closest('[data-ob-bfind]'))) { st.find = !st.find; if (!st.find) st.q = ''; obRefresh(); requestAnimationFrame(() => { const i = $(`[data-ob-bq="${CSS.escape(key)}"]`); if (i) i.focus(); }); return; }
  if ((el = t.closest('[data-ob-sortcol]'))) { const i = +obAfter(el.dataset.obSortcol); st.sort = st.sort && st.sort[0] === i ? (st.sort[1] > 0 ? [i, -1] : null) : [i, 1]; obRefresh(); return; }
  if (t.closest('[data-ob-unsort]')) { st.sort = null; obRefresh(); return; }
  if ((el = t.closest('[data-ob-cal]'))) { const d = +obAfter(el.dataset.obCal); if (!d) st.month = TODAY.slice(0, 7); else { const [y, m] = st.month.split('-').map(Number), x = new Date(y, m - 1 + d, 1); st.month = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; } obRefresh(); return; }
  if ((el = t.closest('[data-ob-bmore]')) && OB_BASE_MORE[key]) { e.stopPropagation(); openMenu(el, OB_BASE_MORE[key], { label: 'Altro', keyboard: true }); return; }
  if ((el = t.closest('[data-ob-cell]')) && !t.closest('a, button, input')) { obCellEdit(el); return; }
});
document.addEventListener('input', (e) => {
  const i = e.target; if (!(i instanceof HTMLInputElement) || !i.matches('[data-ob-bq]')) return;
  const root = i.closest('[data-ob-base]'); OB_BV[root.dataset.obBase].q = i.value; obBaseFilter(root);
});
document.addEventListener('keydown', (e) => {
  const c = e.target.closest && e.target.closest('[data-ob-cell]'); if (!c || e.target !== c || e.key !== 'Enter') return;
  e.preventDefault(); obCellEdit(c);
});

/* ——— una cella che si cambia: solo una proprietà semplice del frontmatter (un testo, un numero, una data) ——— */
function obFmSet(id, key, raw) {
  const f = obFm(N[id].md); if (!f.fm) return false;
  const k = f.L.findIndex((l, i) => i > 0 && i < f.fm[1] && new RegExp(`^${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*:`).test(l)); if (k < 0) return false;
  /* le virgolette restano come erano: chi le aveva le tiene, chi non le aveva le prende solo se servono */
  const v = raw.trim(), was = f.L[k].slice(f.L[k].indexOf(':') + 1).trim(), qc = /^(["'])[\s\S]*\1$/.exec(was);
  const q = qc ? (qc[1] === "'" ? `'${v.replace(/'/g, "''")}'` : JSON.stringify(v)) : /^[\d-]+$/.test(v) || /^[\p{L}\p{N} ,.'’-]*$/u.test(v) ? v : JSON.stringify(v);
  obSetLines(id, k, 1, [`${f.L[k].split(':')[0]}:${v ? ' ' + q : ''}`]); return true;
}
function obCellEdit(td) {
  if (td.querySelector('input')) return;
  const [id, key] = td.dataset.obCell.split('|'), cur = obIndex(id).data[key];
  const was = td.innerHTML, inp = document.createElement('input');
  inp.className = 'ob-cell-in'; inp.value = cur == null ? '' : String(cur); inp.setAttribute('aria-label', `${key} di ${N[id].t}`); inp.spellcheck = false;
  td.innerHTML = ''; td.appendChild(inp); inp.focus(); inp.select();
  let gone = false;
  const close = (save) => {
    if (gone) return; gone = true;
    if (save && inp.value.trim() !== (cur == null ? '' : String(cur)) && obFmSet(id, key, inp.value)) { obChanged(id, { note: `${key} dalla tabella` }); toast(`<b>${esc(key)}</b> di <b>${esc(N[id].t)}</b> scritto nelle sue proprietà.`); }
    else { td.innerHTML = was; td.focus(); }
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); close(true); } else if (e.key === 'Escape') { e.preventDefault(); close(false); } });
  inp.addEventListener('blur', () => close(true));
}
