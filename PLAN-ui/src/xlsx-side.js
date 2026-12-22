/* ——— il foglio di calcolo: i riquadri della barra destra ———
   Sono una proposta del simulatore (l'editor vero non ne dichiara ancora): «Cella» dice che cosa c'è nella cella
   scelta, da dove legge la sua formula e chi la usa; «Commenti» li elenca; «Proprietà del file» conta ciò che c'è.
   Sono vivi: seguono la selezione, e un clic porta alla cella. */
const xlRefName = (x, si, a) => `${si === x.wb.active ? '' : `${xlQ(x.wb.sheets[si].name)}!`}${xlRangeName(a)}`;
/* i riferimenti della formula di una cella, senza doppi: [{ si, r1, c1, r2, c2 }] */
function xlReads(x, si, cell) {
  if (!cell || cell.f === undefined) return []; const out = [], seen = new Set();
  for (const [, , name, r1, c1, r2, c2] of xlRefsOf(cell.f)) { const s = name === null ? si : x.wb.sheets.findIndex((q) => q.name.toLowerCase() === name.toLowerCase()), key = `${s}:${r1}:${c1}:${r2}:${c2}`; if (s < 0 || seen.has(key) || r2 >= XL_ROWS || c2 >= XL_COLS) continue; seen.add(key); out.push({ si: s, r1, c1, r2, c2 }); }
  return out;
}
/* chi usa questa cella: le formule di tutto il file che la guardano */
function xlUsers(x, si, r, c) {
  const out = []; x.wb.sheets.forEach((sh, s) => { for (const k in sh.cells) { const cell = sh.cells[k]; if (cell.f !== undefined && xlReads(x, s, cell).some((q) => q.si === si && xlIn(q, r, c))) out.push({ si: s, r1: xlKR(k), c1: xlKC(k), r2: xlKR(k), c2: xlKC(k) }); } });
  return out;
}
function xlBoxBody(v, id) {
  const x = XL[id]; if (!x) return ['', '']; const sh = xlSh(x), si = x.wb.active, s = x.sel, a = xlNorm(s);
  const go = (q, key, value) => `<div class="tree-row xl-go" data-k="${v}-${key}" style="--d:0" data-xl-go="${q.si}:${q.r1}:${q.c1}:${q.r2}:${q.c2}" role="link" tabindex="0">${ic('arrow-right')}<span class="row-name">${esc(xlRefName(x, q.si, q))}</span>${value !== '' ? `<span class="row-count">${esc(value)}</span>` : ''}</div>`;
  const shown = (q) => { if (q.r1 !== q.r2 || q.c1 !== q.c2) return `${(q.r2 - q.r1 + 1) * (q.c2 - q.c1 + 1)} celle`; const cell = x.wb.sheets[q.si].cells[xlK(q.r1, q.c1)]; return cell ? xlShow(xlVal(x.wb, q.si, q.r1, q.c1), cell.s)[0] : ''; };
  if (v === 'xlsx-cella') {
    if (a.r1 !== a.r2 || a.c1 !== a.c2) {
      const b = xlArea(x); let n = 0, cnt = 0, sum = 0, lo = Infinity, hi = -Infinity; for (const k in sh.cells) { const r = xlKR(k), c = xlKC(k); if (!xlIn(b, r, c) || x.hid.has(r)) continue; const val = xlVal(x.wb, si, r, c); if (val === null || val === '') continue; cnt++; if (typeof val === 'number') { n++; sum += val; lo = Math.min(lo, val); hi = Math.max(hi, val); } }
      const cell = sh.cells[xlK(s.ar, s.ac)], f = cell && cell.s && (cell.s.fmt === 'cur' || cell.s.fmt === 'pct') ? cell.s : null, say = (q) => (f ? xlShow(q, f)[0] : xlNum(q, Number.isInteger(q) ? 0 : 2, true));
      const rows = [['Intervallo', s.whole === 'all' ? 'Tutto il foglio' : s.whole === 'col' ? `Colonn${a.c1 === a.c2 ? 'a' : 'e'} ${xlCol(a.c1)}${a.c1 === a.c2 ? '' : '–' + xlCol(a.c2)}` : s.whole === 'row' ? `Rig${a.r1 === a.r2 ? 'a' : 'he'} ${a.r1 + 1}${a.r1 === a.r2 ? '' : '–' + (a.r2 + 1)}` : xlRangeName(a)], ['Celle piene', cnt]];
      if (n) rows.push(['Somma', say(sum)], ['Media', say(sum / n)], ['Minimo', say(lo)], ['Massimo', say(hi)], ['Numeri', n]);
      return ['', rows.map(([k, val], i) => qrow(v, `m${i}`, k, 0, null, val, 'xl-kv')).join('')];
    }
    const cell = sh.cells[xlK(s.ar, s.ac)], val = xlVal(x.wb, si, s.ar, s.ac), cs = (cell && cell.s) || {}, stale = xlStale(x.wb, si, s.ar, s.ac), reads = xlReads(x, si, cell), users = xlUsers(x, si, s.ar, s.ac);
    const kind = !cell || (val === null && cell.f === undefined) ? 'Vuota' : xlIsErr(val) ? 'Errore' : cs.chk && typeof val === 'boolean' ? 'Casella di controllo' : typeof val === 'boolean' ? 'Vero o falso' : typeof val === 'number' ? (cs.fmt === 'date' ? 'Data' : 'Numero') : 'Testo';
    const rows = [['Cella', `${sh.name} · ${xlA1(s.ar, s.ac)}`], ['Valore', cell ? xlShow(val, cs)[0] || '—' : '—'], ['Tipo', cell && cell.f !== undefined ? `${kind}, da formula` : kind], ['Formato', (XL_FMT.find((q) => q[0] === (cs.fmt || 'gen')) || XL_FMT[0])[1]]];
    let html = rows.map(([k, t], i) => qrow(v, `s${i}`, k, 0, null, t, 'xl-kv')).join('');
    if (cell && cell.f !== undefined) { const seen = new Map(); let f = '', at = 0; for (const [p, q, , r1, c1, r2, c2] of xlRefsOf(cell.f)) { const key = `${r1}:${c1}:${r2}:${c2}:${cell.f.slice(p, q).split('!')[0]}`; if (!seen.has(key)) seen.set(key, seen.size % XL_REF.length); f += `${esc(cell.f.slice(at, p))}<span class="xl-r${seen.get(key)}">${esc(cell.f.slice(p, q))}</span>`; at = q; } html += `<div class="xl-sf" data-k="${v}-f"><code>=${f}${esc(cell.f.slice(at))}</code>${stale ? '<small>Il simulatore non calcola questa funzione: resta il valore salvato nel file.</small>' : ''}</div>`; }
    if (cell && cell.cm) html += `<div class="tree-row xl-go" data-k="${v}-cm" style="--d:0" data-xl-cm="${xlK(s.ar, s.ac)}" role="link" tabindex="0">${ic('comment')}<span class="row-name">Commento di ${esc(cell.cm.who)}</span><span class="row-count">${(cell.cm.replies || []).length ? (cell.cm.replies.length === 1 ? '1 risposta' : `${cell.cm.replies.length} risposte`) : ''}</span></div>`;
    if (reads.length) html += subHead(v, 'r', 'Legge da', reads.length) + reads.slice(0, 12).map((q, i) => go(q, `r${i}`, shown(q))).join('');
    if (users.length) html += subHead(v, 'u', 'Usata da', users.length) + users.slice(0, 12).map((q, i) => go(q, `u${i}`, shown(q))).join('');
    return ['', html];
  }
  if (v === 'xlsx-commenti') {
    const list = xlComments(x), here = xlK(s.ar, s.ac);
    return [list.length || '', list.length ? list.map((k) => { const cell = sh.cells[k], cm = cell.cm, t = xlShown(x, si, xlKR(k), xlKC(k), cell)[0]; return `<div class="note-card click dx-card" data-k="xlsx-cm-${si}-${k}" data-xl-cm="${k}" role="link" tabindex="0"${k === here ? ' aria-current="true"' : ''}><q>${xlA1(xlKR(k), xlKC(k))}${t ? ' · ' + esc(t) : ''}</q><div><b>${esc(cm.who)}</b><time>${esc(cm.when)}</time><span class="dx-cas"><button type="button" class="dx-ca" data-xl-drop="${k}" data-dx-drop aria-label="Elimina" data-tip="Elimina">${ic('trash', 14)}</button></span></div><p>${esc(cm.text)}</p>${(cm.replies || []).map((q) => `<div class="dx-re"><div><b>${esc(q.who)}</b><time>${esc(q.when)}</time></div><p>${esc(q.text)}</p></div>`).join('')}</div>`; }).join('') : vuoto('xlsx-cm-0', 'Nessun commento in questo foglio.', 'Scegli una cella e premi <kbd>Maiusc F2</kbd>, oppure «Nuovo commento» nella sezione Revisione.')];
  }
  const all = x.wb.sheets, count = (fn) => all.reduce((n, q) => n + Object.values(q.cells).filter(fn).length, 0), u = xlUsed(sh);
  return ['', [['Fogli', all.map((q) => q.name).join(', ')], ['Foglio aperto', sh.name], ['Area usata', xlRangeName(u)], ['Celle piene', count((c) => c.v !== undefined || c.f !== undefined)], ['Formule', count((c) => c.f !== undefined)], ['Commenti', count((c) => !!c.cm)], ['Tabelle', all.reduce((n, q) => n + q.tables.length, 0)], ['Cartella', (N[id].path || []).join(' / ') || 'Documenti']].map(([k, val], i) => qrow(v, i, k, 0, null, val, 'xl-kv')).join('')];
}
stackEl.addEventListener('click', (e) => {
  const x = xlOf(FOCUS); if (!x) return; const t = e.target, drop = t.closest('[data-xl-drop]'), cm = t.closest('[data-xl-cm]'), go = t.closest('[data-xl-go]');
  if (drop) { const k = Number(drop.dataset.xlDrop); xlCommentDel(x, xlKR(k), xlKC(k)); }
  else if (cm) { const k = Number(cm.dataset.xlCm); xlCommentGo(x, xlKR(k), xlKC(k)); }
  else if (go) { const [si, r1, c1, r2, c2] = go.dataset.xlGo.split(':').map(Number); if (x.ed) xlCancel(x); if (si !== x.wb.active) xlSheetGo(x, si); x.inp.focus({ preventScroll: true }); xlSelectRange(x, { r1, c1, r2, c2 }); xlFlash(x, [{ si, r: r1, c: c1, r2, c2 }]); }
});
stackEl.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.matches('.xl-go')) { e.preventDefault(); e.target.click(); } });
