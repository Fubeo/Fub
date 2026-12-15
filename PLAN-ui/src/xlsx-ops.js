/* ——— il foglio di calcolo: ciò che si fa alle celle ———
   Ogni comando passa da xlDo: cambia il file, lo ricalcola, fa lampeggiare ciò che il ricalcolo ha cambiato e lascia
   un'istantanea per «Annulla». Chi guarda soltanto (Visualizzazione) non cambia niente: xlCan lo dice e rifiuta. */
const xlSnap = (x) => JSON.stringify(x.wb.sheets);
function xlCan(x) { if (x.mode === 'modifica') return true; const now = performance.now(); if (now - (x.canT || 0) > 1600) { x.canT = now; toast('In Visualizzazione il foglio non si cambia: passa a Modifica dal selettore del pannello.'); } return false; }
/* dopo un comando del vassoio o di un menu la tastiera torna alla griglia, come in ogni foglio di calcolo */
function xlFocus(x) {
  if (!x.on || x.ed || !x.el.isConnected) return; const a = document.activeElement, pop = a && a.closest ? a.closest('.of-pop, .context-menu') : null;
  /* un riquadro che si sta chiudendo non conta: il fuoco che ha dentro sta per sparire con lui */
  if (pop ? pop !== (ofPopNow && ofPopNow.el) && pop !== menuEl : !a || a === document.body || x.bar.el.contains(a)) x.inp.focus({ preventScroll: true });
}
const xlBack = (x) => requestAnimationFrame(() => xlFocus(x));
function xlSelFix(x) {
  const s = x.sel; if (xlRowOK(x, s.ar) && xlColOK(x, s.ac)) return; let r = s.ar, c = s.ac;
  if (!xlRowOK(x, r)) { r = xlStepR(x, r, 1); if (r === s.ar) r = xlStepR(x, r, -1); } if (!xlColOK(x, c)) { c = xlStepC(x, c, 1); if (c === s.ac) c = xlStepC(x, c, -1); }
  xlSelect(x, r, c, { snap: true });
}
function xlAfter(x, o = {}) {
  const changed = xlCalc(x.wb); xlRefilter(x); xlGeo(x); if (o.tabs) xlTabs(x); xlGoal(x, true); xlEdPlace(x);
  if (!o.noflash) xlFlash(x, changed.filter((f) => f[0] === x.wb.active));
  xlFindAgain(x); xlAsk(x); xlRead(x); xlSelFix(x); xlFocus(x); citeSheetChanged(x); return changed;
}
function xlDo(x, fn, o = {}) {
  if (!xlCan(x)) return false; if (x.ed && !xlCommit(x, null)) return false;   /* un comando conferma prima ciò che si stava scrivendo */
  const sel = { ...x.sel }, si = x.wb.active; fn();
  const json = xlSnap(x); if (json === x.hist[x.hi].json) { xlRead(x); xlFocus(x); return false; }
  x.hist.length = x.hi + 1; x.hist.push({ json, si, sel }); if (x.hist.length > 80) x.hist.shift(); x.hi = x.hist.length - 1;
  if (x.clip && !o.keepClip) x.clip = null;
  xlAfter(x, o); if (x.p && !o.quiet) savedPulse(x.p); return true;
}
const xlValid = (x) => { const top = x.hist[x.hi]; return () => x.hist[x.hi] === top; };   /* come dxValid */
function xlUndo(x, dir) {
  if (x.ed || !xlCan(x)) return; const to = x.hi + dir; if (to < 0 || to >= x.hist.length) return;
  const h = dir < 0 ? x.hist[x.hi] : x.hist[to], old = x.wb.sheets; ofPopOff(); xlNoteOff(x);
  x.wb.sheets = JSON.parse(x.hist[to].json); x.hi = to; x.wb.active = clamp(h.si, 0, x.wb.sheets.length - 1); x.sel = { ...h.sel }; x.clip = null; x.ui = {};
  /* ciò che è tornato com'era lampeggia: le formule ricalcolate e le celle riscritte */
  const A = old[x.wb.active], B = xlSh(x), diff = []; if (A) for (const k of new Set([...Object.keys(A.cells), ...Object.keys(B.cells)])) if (JSON.stringify(A.cells[k]) !== JSON.stringify(B.cells[k])) diff.push([x.wb.active, Number(k)]);
  const changed = xlAfter(x, { tabs: true, noflash: true }); xlFlash(x, [...diff, ...changed.filter((f) => f[0] === x.wb.active)]);
  xlReveal(x, x.sel.ar, x.sel.ac); xlEdPlace(x); if (x.p) savedPulse(x.p);
}
/* le celle su cui lavora un comando: una riga o una colonna intera si fermano dove finisce ciò che c'è scritto */
function xlArea(x) { const a = xlNorm(x.sel); if (!x.sel.whole) return a; const u = xlUsed(xlSh(x)); return { r1: a.r1, c1: a.c1, r2: Math.max(a.r1, Math.min(a.r2, u.r2)), c2: Math.max(a.c1, Math.min(a.c2, u.c2)) }; }
function xlEach(x, fn, area) {
  const a = area || xlArea(x), sh = xlSh(x);
  for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) { const k = xlK(r, c), had = sh.cells[k], cell = had || {}; fn(cell, r, c); if (cell.s && !Object.keys(cell.s).length) delete cell.s; if (cell.v === undefined && cell.f === undefined && !cell.s && !cell.cm) delete sh.cells[k]; else if (!had) sh.cells[k] = cell; }
}

/* ——— il formato ——— */
const xlPatch = (cell, patch) => { const s = { ...cell.s }; for (const k in patch) { if (patch[k] === null) delete s[k]; else s[k] = patch[k]; } cell.s = s; };
function xlStyle(x, patch, area) { return xlDo(x, () => xlEach(x, (cell) => xlPatch(cell, patch), area), { noflash: true }); }
function xlToggle(x, k) {
  const cell = xlSh(x).cells[xlK(x.sel.ar, x.sel.ac)], on = !!(cell && cell.s && cell.s[k]), a = xlArea(x);
  xlDo(x, () => { xlEach(x, (c) => xlPatch(c, { [k]: on ? null : 1 })); if (k === 'wrap') for (let r = a.r1; r <= a.r2; r++) xlFitRow(x, xlSh(x), r); }, { noflash: true });
}
function xlDec(x, d) {
  const si = x.wb.active, s = x.sel, cell = xlSh(x).cells[xlK(s.ar, s.ac)], cs = (cell && cell.s) || {}, v = xlVal(x.wb, si, s.ar, s.ac);
  const cur = cs.dec !== undefined ? cs.dec : cs.fmt === 'num' || cs.fmt === 'cur' ? 2 : cs.fmt === 'pct' ? 0 : typeof v === 'number' ? (xlGen(v).split(',')[1] || '').length : 0;
  xlStyle(x, { dec: clamp(cur + d, 0, 8) });
}
function xlBorders(x, kind) {
  const a = xlArea(x);
  xlDo(x, () => xlEach(x, (cell, r, c) => {
    const s = { ...cell.s }, bd = kind === 'none' ? {} : { ...s.bd }, T = r === a.r1, B = r === a.r2, L = c === a.c1, R = c === a.c2;
    if (kind === 'all') Object.assign(bd, { t: 1, r: 1, b: 1, l: 1 });
    else if (kind === 'outside' || kind === 'thick') { const w = kind === 'thick' ? 2 : 1; if (T) bd.t = w; if (B) bd.b = w; if (L) bd.l = w; if (R) bd.r = w; }
    else if (kind === 'topbottom') { if (T) bd.t = 1; if (B) bd.b = 1; }
    else if (kind === 'bottom') { if (B) bd.b = 1; } else if (kind === 'top') { if (T) bd.t = 1; } else if (kind === 'left') { if (L) bd.l = 1; } else if (kind === 'right') { if (R) bd.r = 1; }
    else if (kind === 'bottom2') { if (B) bd.b = 3; } else if (kind === 'bottomThick') { if (B) bd.b = 2; }
    if (Object.keys(bd).length) s.bd = bd; else delete s.bd; cell.s = s;
  }), { noflash: true });
}
function xlClear(x, kind) {
  xlDo(x, () => xlEach(x, (cell) => {
    if (kind === 'all' || kind === 'content') { const chk = cell.s && cell.s.chk && kind === 'content'; delete cell.v; delete cell.f; delete cell.k; if (chk) cell.v = false; }
    if (kind === 'all' || kind === 'formats') delete cell.s; if (kind === 'all' || kind === 'comments') delete cell.cm;
  }));
}
/* le caselle di controllo: un vero o falso che si mostra come una casella, e si cambia con un clic o con Spazio */
function xlCheck(x, r, c) { const cell = xlSh(x).cells[xlK(r, c)]; if (!cell || cell.f !== undefined || !xlCan(x)) return; x.pop = { r, c, t0: performance.now() }; xlDo(x, () => { cell.v = !cell.v; }); xlLoop(x); }
function xlCheckIns(x) { const cell = xlSh(x).cells[xlK(x.sel.ar, x.sel.ac)], on = !!(cell && cell.s && cell.s.chk); xlDo(x, () => xlEach(x, (c) => { xlPatch(c, { chk: on ? null : 1 }); if (!on && c.f === undefined && typeof c.v !== 'boolean' && c.v === undefined) c.v = false; if (on && c.v === false) delete c.v; }), { noflash: true }); }
/* il pennello: prende il formato della cella attiva e lo posa sulla prossima selezione */
function xlPaintOn(x) { if (x.paint) { xlPaintOff(x); return; } if (!xlCan(x)) return; const cell = xlSh(x).cells[xlK(x.sel.ar, x.sel.ac)]; x.paint = { s: JSON.stringify((cell && cell.s) || {}) }; x.el.dataset.paint = ''; xlRead(x); }
function xlPaintOff(x) { if (!x.paint) return; x.paint = null; delete x.el.dataset.paint; xlRead(x); }
function xlPaintApply(x) { const s = x.paint.s, a = xlArea(x); x.paint = null; delete x.el.dataset.paint; xlDo(x, () => xlEach(x, (cell) => { const n = JSON.parse(s); if (!n.chk && cell.s && cell.s.chk) delete n.chk; cell.s = n; }), { noflash: true }); xlFlash(x, [{ si: x.wb.active, r: a.r1, c: a.c1, r2: a.r2, c2: a.c2 }]); xlRead(x); }

/* ——— righe e colonne ——— */
function xlAdjRange(a, row, at, n) {
  const k1 = row ? 'r1' : 'c1', k2 = row ? 'r2' : 'c2', max = (row ? XL_ROWS : XL_COLS) - 1; let p = a[k1], q = a[k2];
  if (n > 0) { if (at <= p) { p += n; q += n; } else if (at <= q) q += n; }
  else { const cut = -n, end = at + cut; if (row && p >= at && p < end && (a.head || a.off)) return false; p = p >= end ? p - cut : p >= at ? at : p; q = q >= end ? q - cut : q >= at ? at - 1 : q; }
  if (q < p || p > max) return false; a[k1] = p; a[k2] = Math.min(q, max); return true;
}
/* righe o colonne aggiunte (n > 0) o tolte (n < 0): si spostano le celle, le misure, le tabelle, e le formule di tutto il file le seguono */
function xlStructRaw(x, sh, kind, at, n) {
  const row = kind === 'row', max = row ? XL_ROWS : XL_COLS, cut = n < 0 ? -n : 0, map = (i) => (n > 0 ? (i >= at ? i + n : i) : i >= at + cut ? i - cut : i >= at ? -1 : i), cells = {};
  for (const k in sh.cells) { const r = xlKR(k), c = xlKC(k), nr = row ? map(r) : r, nc = row ? c : map(c); if (nr < 0 || nc < 0 || nr >= XL_ROWS || nc >= XL_COLS) continue; cells[xlK(nr, nc)] = sh.cells[k]; }
  sh.cells = cells;
  const remap = (o) => { const out = {}; for (const k in o) { const i = map(Number(k)); if (i >= 0 && i < max) out[i] = o[k]; } return out; };
  if (row) { sh.rh = remap(sh.rh); sh.hr = remap(sh.hr); if (sh.fr > at) sh.fr = Math.max(at, sh.fr + n); } else { sh.cw = remap(sh.cw); sh.hc = remap(sh.hc); if (sh.fc > at) sh.fc = Math.max(at, sh.fc + n); }
  sh.cf = sh.cf.filter((a) => xlAdjRange(a, row, at, n)); sh.tables = sh.tables.filter((a) => xlAdjRange(a, row, at, n));
  if (sh.filter) { if (!xlAdjRange(sh.filter, row, at, n)) sh.filter = null; else if (!row) sh.filter.off = remap(sh.filter.off); }
  const name = sh.name.toLowerCase();
  for (const s2 of x.wb.sheets) { const mine = (nm) => (nm === null ? s2 === sh : nm.toLowerCase() === name); for (const k in s2.cells) { const cell = s2.cells[k]; if (cell.f !== undefined) cell.f = xlMoved(cell.f, mine, kind, at, n); } }
}
function xlStruct(x, kind, del) {
  const s = x.sel, a = xlNorm(s), row = kind === 'row', one = row ? s.whole === 'col' || s.whole === 'all' : s.whole === 'row' || s.whole === 'all';
  const at = one ? (row ? s.ar : s.ac) : row ? a.r1 : a.c1, n = one ? 1 : row ? a.r2 - a.r1 + 1 : a.c2 - a.c1 + 1, sh = xlSh(x), u = xlUsed(sh);
  if (!xlDo(x, () => xlStructRaw(x, sh, kind, at, del ? -n : n), { noflash: true })) return;
  if (!del) xlFlash(x, [row ? { si: x.wb.active, r: at, c: 0, r2: at + n - 1, c2: Math.max(u.c2, 6) } : { si: x.wb.active, r: 0, c: at, r2: Math.max(u.r2, 12), c2: at + n - 1 }]);
}
function xlHide(x, kind, hide) {
  const sh = xlSh(x), a = xlNorm(x.sel), row = kind === 'row', map = row ? sh.hr : sh.hc, from = row ? a.r1 : a.c1, to = row ? a.r2 : a.c2;
  if ((row ? x.sel.whole === 'col' : x.sel.whole === 'row') || x.sel.whole === 'all') { if (hide) { toast(`Scegli prima le ${row ? 'righe' : 'colonne'} da nascondere.`); return; } }
  xlDo(x, () => {
    if (hide) { for (let i = from; i <= to; i++) map[i] = 1; return; }
    let any = false; for (let i = from; i <= to; i++) if (map[i]) { delete map[i]; any = true; }
    if (!any) for (const k of Object.keys(map)) delete map[k];   /* niente di nascosto nella selezione: tornano tutte */
  }, { noflash: true, quiet: true });
}
function xlFitCol(x, sh, c) {
  const si = x.wb.active, ctx = x.ctx, z = x.z; let w = 0;
  for (const k in sh.cells) {
    if (xlKC(k) !== c) continue; const r = xlKR(k), cell = sh.cells[k], s = cell.s || {}; if (s.wrap) continue; const [t, , kind] = xlShown(x, si, r, c, cell); if (!t) continue;
    if (s.chk && kind === 'bool') { w = Math.max(w, 30 * z); continue; }
    const tb = xlTableAt(sh, r, c), font = xlFont(x, s, !!s.b || !!(tb && tb.head && r === tb.r1)); ctx.font = font;
    w = Math.max(w, xlTextW(x, ctx, font, t, kind === 'num') + (sh.filter && r === sh.filter.r1 && xlIn(sh.filter, r, c) ? 18 * z : 0));
  }
  if (w) sh.cw[c] = clamp(Math.ceil(w / z) + 15, 28, 520); else delete sh.cw[c];
}
function xlFitRow(x, sh, r) {
  const si = x.wb.active, ctx = x.ctx, z = x.z; let h = 0;
  for (let c = 0; c < XL_COLS; c++) { const cell = sh.cells[xlK(r, c)]; if (!cell || !cell.s || !cell.s.wrap) continue; const [t, , kind] = xlShown(x, si, r, c, cell); if (!t || kind === 'num') continue; const font = xlFont(x, cell.s, !!cell.s.b); ctx.font = font; h = Math.max(h, xlWrapLines(x, ctx, font, t, ((sh.cw[c] || XL_CW) - 12) * z).length * 13 * 1.32 + 7); }
  if (h > XL_RH) sh.rh[r] = Math.ceil(h); else delete sh.rh[r];
}
function xlAutoFit(x, kind, i) {
  const sh = xlSh(x), a = xlNorm(x.sel), s = x.sel, row = kind === 'row', many = i === undefined || (row ? (s.whole === 'row' || s.whole === 'all') && i >= a.r1 && i <= a.r2 : (s.whole === 'col' || s.whole === 'all') && i >= a.c1 && i <= a.c2);
  const from = many ? (row ? a.r1 : a.c1) : i, to = many ? (row ? Math.min(a.r2, xlUsed(sh).r2) : Math.min(a.c2, xlUsed(sh).c2)) : i;
  xlDo(x, () => { for (let k = from; k <= to; k++) { if (row) xlFitRow(x, sh, k); else xlFitCol(x, sh, k); } }, { noflash: true, quiet: true });
}

/* ——— ordinare, filtrare, togliere i doppi ——— */
/* le righe dei dati attorno alla cella: quelle del filtro, della tabella, della selezione, o del blocco di celle piene */
function xlDataRange(x) {
  const sh = xlSh(x), si = x.wb.active, s = x.sel, a = xlNorm(s), f = sh.filter, tb = xlTableAt(sh, s.ar, s.ac);
  if (f && xlIn(f, s.ar, s.ac)) return { r1: f.r1 + 1, c1: f.c1, r2: f.r2, c2: f.c2, f };
  if (tb) return { r1: tb.r1 + (tb.head ? 1 : 0), c1: tb.c1, r2: tb.r2 - (tb.total ? 1 : 0), c2: tb.c2, tb };
  if (a.r1 !== a.r2 && !s.whole) return { ...a };
  const g = xlRegion(x, s.ar, s.ac); if (g.r1 === g.r2) return null;
  let head = true, any = false; for (let c = g.c1; c <= g.c2; c++) { const v = xlVal(x.wb, si, g.r1, c), w = xlVal(x.wb, si, g.r1 + 1, c); if (v !== null && typeof v !== 'string') head = false; if (typeof w === 'number' || typeof w === 'boolean') any = true; }
  return { r1: g.r1 + (head && any ? 1 : 0), c1: g.c1, r2: g.r2, c2: g.c2 };
}
/* una formula che si sposta con la sua riga: i riferimenti alla riga stessa la seguono, gli altri restano dove sono */
const xlRowFollow = (f, from, to) => f.replace(XL_REFS, (m, s, sh, a1, c1, a2, r1, a3, c2, a4, r2) => (s || sh || a2 || Number(r1) - 1 !== from || (c2 && (a4 || Number(r2) - 1 !== from)) ? m : `${a1}${c1}${to + 1}${c2 ? `:${a3}${c2}${to + 1}` : ''}`));
function xlRowsPut(sh, g, rows, order) {
  const take = {}; for (const r of rows) for (let c = g.c1; c <= g.c2; c++) { const k = xlK(r, c); if (sh.cells[k]) { take[k] = sh.cells[k]; delete sh.cells[k]; } }
  order.forEach((from, i) => { const to = rows[i]; if (from === null) return; for (let c = g.c1; c <= g.c2; c++) { const cell = take[xlK(from, c)]; if (!cell) continue; if (cell.f !== undefined && to !== from) cell.f = xlRowFollow(cell.f, from, to); sh.cells[xlK(to, c)] = cell; } });
}
function xlSort(x, dir, col) {
  const sh = xlSh(x), si = x.wb.active, g = xlDataRange(x); if (!g || g.r2 <= g.r1) { toast('Qui non c\'è niente da ordinare: porta la cella dentro i dati.'); return; }
  const c = clamp(col === undefined ? x.sel.ac : col, g.c1, g.c2), rows = []; for (let r = g.r1; r <= g.r2; r++) rows.push(r);
  const val = new Map(rows.map((r) => [r, xlVal(x.wb, si, r, c)])), rank = (v) => (v === null || v === '' ? 9 : xlIsErr(v) ? 3 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2);
  const order = [...rows].sort((p, q) => { const a = val.get(p), b = val.get(q), ra = rank(a), rb = rank(b); if (ra === 9 || rb === 9) return ra - rb || p - q; if (ra !== rb) return (ra - rb) * dir || p - q; const d = ra === 0 ? a - b : ra === 1 ? a.localeCompare(b, 'it', { numeric: true, sensitivity: 'base' }) : ra === 2 ? Number(a) - Number(b) : 0; return d * dir || p - q; });
  if (order.every((r, i) => r === rows[i])) { toast(dir > 0 ? 'È già in ordine crescente.' : 'È già in ordine decrescente.'); xlFocus(x); return; }
  if (!xlDo(x, () => xlRowsPut(sh, g, rows, order), { noflash: true })) return;
  xlSlide(x, g, order.map((from, i) => [rows[i], from]));
}
/* le righe scivolano da dov'erano a dove sono andate: la tela nuova è già disegnata, e la si mostra a strisce in viaggio */
function xlSlideOff(x) { if (x.slideStop) { x.slideStop(); x.slideStop = null; } if (x.slide) { x.slide = null; xlMarks(x); } }
function xlSlide(x, g, rows) {
  xlSlideOff(x); if (reduced() || !x.W) return; cancelAnimationFrame(x.dirty); x.dirty = 0; xlDraw(x);
  const img = document.createElement('canvas'); img.width = x.cv.width; img.height = x.cv.height; img.getContext('2d').drawImage(x.cv, 0, 0);
  x.slide = { img, rows, r1: g.r1, r2: g.r2, c1: g.c1, c2: g.c2, v: 0 }; xlMarks(x);
  x.slideStop = runSpring('soft', 0, 1, (v) => { if (x.slide) { x.slide.v = v; xlMarks(x); } }, () => { x.slideStop = null; x.slide = null; xlMarks(x); });
}
const xlFilterText = (x, si, r, c) => { const cell = x.wb.sheets[si].cells[xlK(r, c)]; return cell ? xlShow(xlVal(x.wb, si, r, c), cell.s)[0] : ''; };
function xlRefilter(x) {
  const sh = xlSh(x), f = sh.filter, si = x.wb.active; x.hid.clear(); if (!f) return;
  const cols = Object.keys(f.off).filter((c) => f.off[c].length).map(Number); if (!cols.length) return;
  for (let r = f.r1 + 1; r <= f.r2; r++) for (const c of cols) if (f.off[c].includes(xlFilterText(x, si, r, c))) { x.hid.add(r); break; }
}
function xlFilterToggle(x) {
  const sh = xlSh(x), s = x.sel, a = xlNorm(s); if (sh.filter) { xlDo(x, () => { sh.filter = null; }, { noflash: true, quiet: true }); return; }
  const tb = xlTableAt(sh, s.ar, s.ac), g = tb ? { r1: tb.r1, c1: tb.c1, r2: tb.r2 - (tb.total ? 1 : 0), c2: tb.c2 } : a.r1 !== a.r2 && !s.whole ? a : xlRegion(x, s.ar, s.ac);
  if (g.r1 === g.r2) { toast('Porta la cella dentro una tabella di dati: il filtro si mette sulla sua prima riga.'); return; }
  xlDo(x, () => { sh.filter = { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, off: {} }; }, { noflash: true, quiet: true });
}
const xlFilterClear = (x) => { const f = xlSh(x).filter; if (f) xlDo(x, () => { f.off = {}; }, { noflash: true, quiet: true }); };
/* il riquadro di una colonna filtrabile: le caselle agiscono subito, e chiudendo resta un passo solo da annullare */
function xlFilterPop(x, c) {
  const sh = xlSh(x), f = sh.filter, si = x.wb.active; if (!f) return; xlNoteOff(x);
  const before = JSON.stringify(f.off), seen = new Map();
  for (let r = f.r1 + 1; r <= f.r2; r++) { const t = xlFilterText(x, si, r, c), o = seen.get(t) || { t, v: xlVal(x.wb, si, r, c), n: 0 }; o.n++; seen.set(t, o); }
  const rank = (v) => (v === null || v === '' ? 9 : typeof v === 'number' ? 0 : typeof v === 'string' ? 1 : 2), list = [...seen.values()].sort((p, q) => rank(p.v) - rank(q.v) || (typeof p.v === 'number' ? p.v - q.v : String(p.t).localeCompare(String(q.t), 'it', { numeric: true, sensitivity: 'base' })));
  const numeric = list.every((o) => o.t === '' || typeof o.v === 'number'), off = () => new Set(f.off[c] || []), head = xlFilterText(x, si, f.r1, c) || `colonna ${xlCol(c)}`;
  const apply = () => { xlRefilter(x); xlGeo(x); xlGoal(x, true); xlEdPlace(x); xlDraw(x); xlMarks(x); xlRead(x); if (!xlRowOK(x, x.sel.ar)) xlSelect(x, f.r1, c, { snap: true }); };
  ofPop(null, (el) => {
    el.classList.add('of-form', 'xl-filter');
    const row = (o) => `<button type="button" class="xl-fo" role="checkbox" aria-checked="${!off().has(o.t)}" data-v="${esc(o.t)}"><i class="xl-box"></i><span>${o.t === '' ? '<em>(Vuote)</em>' : esc(o.t)}</span><small>${o.n}</small></button>`;
    el.innerHTML = `<button type="button" class="of-opt" data-x="az">${ic('sort-az')}<span class="of-ot">${numeric ? 'Ordina dal più piccolo al più grande' : 'Ordina dalla A alla Z'}</span></button><button type="button" class="of-opt" data-x="za">${ic('sort-za')}<span class="of-ot">${numeric ? 'Ordina dal più grande al più piccolo' : 'Ordina dalla Z alla A'}</span></button><hr>`
      + `<input class="of-in" type="text" placeholder="Cerca fra i valori" aria-label="Cerca fra i valori" spellcheck="false"><div class="xl-fos" role="group" aria-label="Valori da mostrare"><button type="button" class="xl-fo" role="checkbox" aria-checked="true" data-all><i class="xl-box"></i><span>(Seleziona tutto)</span></button>${list.map(row).join('')}</div>`
      + '<div class="of-row"><button type="button" class="of-btn" data-x="clear">Cancella filtro</button><span class="grow"></span><button type="button" class="of-btn go" data-x="ok">Fatto</button></div>';
    const boxes = () => $$('.xl-fo[data-v]', el).filter((b) => !b.hidden), all = $('[data-all]', el), q = $('input', el);
    const sync = () => { const o = off(); for (const b of $$('.xl-fo[data-v]', el)) b.setAttribute('aria-checked', String(!o.has(b.dataset.v))); const on = boxes().filter((b) => b.getAttribute('aria-checked') === 'true').length; all.setAttribute('aria-checked', on === boxes().length ? 'true' : on ? 'mixed' : 'false'); $('[data-x="clear"]', el).disabled = !o.size; };
    const set = (vals, show) => { const o = off(); for (const v of vals) { if (show) o.delete(v); else o.add(v); } if (o.size) f.off[c] = [...o]; else delete f.off[c]; sync(); apply(); };
    el.addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.x === 'az' || b.dataset.x === 'za') { ofPopOff(); xlSort(x, b.dataset.x === 'az' ? 1 : -1, c); } else if (b.dataset.x === 'ok') ofPopOff(); else if (b.dataset.x === 'clear') set(list.map((o) => o.t), true);
      else if (b.dataset.all !== undefined) set(boxes().map((n) => n.dataset.v), b.getAttribute('aria-checked') !== 'true'); else if (b.dataset.v !== undefined) set([b.dataset.v], b.getAttribute('aria-checked') !== 'true');
    });
    q.addEventListener('input', () => { const t = q.value.trim().toLowerCase(); for (const b of $$('.xl-fo[data-v]', el)) b.hidden = !!t && !b.dataset.v.toLowerCase().includes(t); sync(); });
    el.addEventListener('keydown', (e) => { const l = [q, ...$$('.xl-fo', el).filter((b) => !b.hidden)], i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key]; if (d && i >= 0) { e.preventDefault(); l[clamp(i + d, 0, l.length - 1)].focus(); } else if (e.key === 'Enter' && e.target === q) { e.preventDefault(); ofPopOff(); } });
    sync();
  }, { label: `Filtro: ${head}`, at: xlCellBox(x, f.r1, c), focus: 'input', done: () => { if (JSON.stringify(f.off) !== before && xlSh(x).filter === f) xlDo(x, () => {}, { noflash: true, quiet: true }); xlBack(x); } });
}
function xlDedupe(x) {
  const sh = xlSh(x), si = x.wb.active, g = xlDataRange(x); if (!g || g.r2 <= g.r1) { toast('Porta la cella dentro i dati da ripulire.'); return; }
  const rows = [], seen = new Set(), keep = []; for (let r = g.r1; r <= g.r2; r++) { rows.push(r); let key = ''; for (let c = g.c1; c <= g.c2; c++) key += `${xlFilterText(x, si, r, c)}\u0001`; if (!seen.has(key)) { seen.add(key); keep.push(r); } }
  const gone = rows.length - keep.length; if (!gone) { toast('Nessuna riga doppia: non c\'è niente da togliere.'); xlFocus(x); return; }
  xlDo(x, () => { xlRowsPut(sh, g, rows, [...keep, ...Array(gone).fill(null)]); for (const t of [g.tb, g.f]) if (t) t.r2 -= gone; if (g.tb && sh.filter && sh.filter.r2 === g.r2 && !g.f) sh.filter.r2 -= gone; if (g.f) for (const t of sh.tables) if (t.r2 - (t.total ? 1 : 0) === g.r2 && t.c1 === g.c1 && !t.total) t.r2 -= gone; }, { noflash: true });
  toast(`${gone === 1 ? 'Tolta 1 riga doppia' : `Tolte ${gone} righe doppie`}: ne ${keep.length === 1 ? 'resta 1' : `restano ${keep.length}`}.`, { action: 'Annulla', run: () => xlUndo(x, -1), valid: xlValid(x) });
}

/* ——— riempire, copiare, incollare ——— */
function xlFillTo(x, area) {
  const a = xlNorm(x.sel), sh = xlSh(x), down = area.r2 > a.r2, up = area.r1 < a.r1, right = area.c2 > a.c2, vert = down || up, put = (r, c, cell) => { const k = xlK(r, c), old = sh.cells[k]; if (cell) { if (old && old.cm) cell.cm = old.cm; sh.cells[k] = cell; } else if (old) { if (old.cm) sh.cells[k] = { cm: old.cm }; else delete sh.cells[k]; } };
  if (!xlDo(x, () => {
    if (vert) for (let c = a.c1; c <= a.c2; c++) { const src = []; for (let r = a.r1; r <= a.r2; r++) src.push(sh.cells[xlK(r, c)] || null); if (down) for (let i = 1; a.r2 + i <= area.r2; i++) put(a.r2 + i, c, xlSeries(src, i, 1, 0)); else for (let i = 1; a.r1 - i >= area.r1; i++) put(a.r1 - i, c, xlSeries(src, -i, 1, 0)); }
    else for (let r = a.r1; r <= a.r2; r++) { const src = []; for (let c = a.c1; c <= a.c2; c++) src.push(sh.cells[xlK(r, c)] || null); if (right) for (let i = 1; a.c2 + i <= area.c2; i++) put(r, a.c2 + i, xlSeries(src, i, 0, 1)); else for (let i = 1; a.c1 - i >= area.c1; i++) put(r, a.c1 - i, xlSeries(src, -i, 0, 1)); }
  }, { noflash: true })) return;
  xlFlash(x, [vert ? { si: x.wb.active, r: down ? a.r2 + 1 : area.r1, c: a.c1, r2: down ? area.r2 : a.r1 - 1, c2: a.c2 } : { si: x.wb.active, r: a.r1, c: right ? a.c2 + 1 : area.c1, r2: a.r2, c2: right ? area.c2 : a.c1 - 1 }]);
  xlSelectRange(x, area, { reveal: false }); Object.assign(x.sel, { ar: a.r1, ac: a.c1 }); xlSelChanged(x, null);
}
/* Ctrl D e Ctrl R: la prima riga (o colonna) della selezione si copia sulle altre; con una cella sola, quella accanto */
function xlFillDir(x, dir) {
  const a = xlNorm(x.sel), sh = xlSh(x), down = dir === 'down', one = down ? a.r1 === a.r2 : a.c1 === a.c2; if (one && (down ? a.r1 === 0 : a.c1 === 0)) return;
  xlDo(x, () => { for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) { const sr = down ? (one ? r - 1 : a.r1) : r, sc = down ? c : one ? c - 1 : a.c1; if (sr === r && sc === c) continue; const src = sh.cells[xlK(sr, sc)], k = xlK(r, c), cm = sh.cells[k] && sh.cells[k].cm; if (!src) { if (cm) sh.cells[k] = { cm }; else delete sh.cells[k]; continue; } const cell = JSON.parse(JSON.stringify(src)); delete cell.cm; delete cell.k; if (cm) cell.cm = cm; if (cell.f !== undefined) cell.f = xlShift(cell.f, r - sr, c - sc); sh.cells[k] = cell; } });
}
function xlCopy(x, cut) {
  const a = xlArea(x), sh = xlSh(x), si = x.wb.active, cells = [], vals = [], lines = [];
  for (let r = a.r1; r <= a.r2; r++) { if (x.hid.has(r) || sh.hr[r]) continue; const row = [], vr = [], tr = []; for (let c = a.c1; c <= a.c2; c++) { const cell = sh.cells[xlK(r, c)]; row.push(cell ? JSON.parse(JSON.stringify(cell)) : null); vr.push(xlVal(x.wb, si, r, c)); tr.push(cell ? xlShown(x, si, r, c, cell)[0] : ''); } cells.push(row); vals.push(vr); lines.push(tr.join('\t')); }
  x.clip = { si, a, cut, cells, vals, text: lines.join('\n') }; xlAsk(x); xlLoop(x); xlRead(x); return x.clip.text;
}
function xlPaste(x, text, valuesOnly) {
  if (!xlCan(x)) return; const sh = xlSh(x), si = x.wb.active, s = xlNorm(x.sel), clip = x.clip && (text === undefined || text === x.clip.text) ? x.clip : null;
  const rows = clip ? clip.cells : String(text || '').replace(/\r/g, '').replace(/\n$/, '').split('\n').map((l) => l.split('\t')), h = rows.length, w = Math.max(...rows.map((r) => r.length)); if (!h || !w) return;
  /* una selezione più grande, multipla di ciò che si incolla, si riempie tutta */
  const H = (s.r2 - s.r1 + 1) % h === 0 && !x.sel.whole ? s.r2 - s.r1 + 1 : h, W = (s.c2 - s.c1 + 1) % w === 0 && !x.sel.whole ? s.c2 - s.c1 + 1 : w, area = { r1: s.r1, c1: s.c1, r2: Math.min(XL_ROWS - 1, s.r1 + H - 1), c2: Math.min(XL_COLS - 1, s.c1 + W - 1) };
  if (!xlDo(x, () => {
    if (clip && clip.cut) { const from = x.wb.sheets[clip.si]; if (from) for (let r = clip.a.r1; r <= clip.a.r2; r++) for (let c = clip.a.c1; c <= clip.a.c2; c++) delete from.cells[xlK(r, c)]; }
    for (let r = area.r1; r <= area.r2; r++) for (let c = area.c1; c <= area.c2; c++) {
      const i = (r - s.r1) % h, j = (c - s.c1) % w, k = xlK(r, c);
      if (!clip) { xlWrite(sh, r, c, rows[i][j] === undefined ? '' : rows[i][j]); continue; }
      const src = clip.cells[i][j]; if (!src) { delete sh.cells[k]; continue; } const cell = JSON.parse(JSON.stringify(src));
      if (valuesOnly) { const v = clip.vals[i][j], old = sh.cells[k] || {}; delete old.f; delete old.k; if (v === null || xlIsErr(v)) delete old.v; else old.v = v; if (!old.s && src.s && src.s.fmt) old.s = { fmt: src.s.fmt, ...(src.s.dec !== undefined ? { dec: src.s.dec } : {}) }; sh.cells[k] = old; continue; }
      if (cell.f !== undefined && !clip.cut) { cell.f = xlShift(cell.f, r - (clip.a.r1 + i), c - (clip.a.c1 + j)); delete cell.k; }
      sh.cells[k] = cell;
    }
  }, { noflash: true, keepClip: !!clip && !clip.cut })) return;
  xlFlash(x, [{ si, r: area.r1, c: area.c1, r2: area.r2, c2: area.c2 }]); xlSelectRange(x, area);
}
function xlCopyMenu(x, cut) { if (cut && !xlCan(x)) return; const t = xlCopy(x, cut); if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).catch(() => {}); }

/* ——— formattazione condizionale e tabelle ——— */
function xlCond(x, rule) {
  const a = xlArea(x), sh = xlSh(x), hit = (q) => !(q.r2 < a.r1 || q.r1 > a.r2 || q.c2 < a.c1 || q.c1 > a.c2);
  xlDo(x, () => { if (rule === 'all') sh.cf = []; else { sh.cf = sh.cf.filter((q) => !hit(q)); if (rule) sh.cf.push({ ...a, ...rule }); } }, { noflash: true });
  if (rule && rule !== 'all') xlFlash(x, [{ si: x.wb.active, r: a.r1, c: a.c1, r2: a.r2, c2: a.c2 }]);
}
function xlCondPop(x, b) {
  ofPop(b, (el) => {
    el.classList.add('xl-gal');
    el.innerHTML = `<div class="xl-gh">Barre dei dati</div><div class="xl-gg" role="group" aria-label="Barre dei dati">${XL_BARS.map(([n, c], i) => `<button type="button" class="xl-gi xl-gb" data-bar="${i}" style="--c:${c}" aria-label="${n}" data-tip="${n}"><i></i><i></i><i></i></button>`).join('')}</div>`
      + `<div class="xl-gh">Scale di colori</div><div class="xl-gg" role="group" aria-label="Scale di colori">${XL_SCALES.map(([n, st], i) => `<button type="button" class="xl-gi xl-gs" data-scale="${i}" style="--g:linear-gradient(${st.join(',')})" aria-label="${n}" data-tip="${n}"></button>`).join('')}</div>`
      + '<hr><button type="button" class="of-opt" data-x="sel"><span class="of-ot">Cancella regole dalle celle selezionate</span></button><button type="button" class="of-opt" data-x="all"><span class="of-ot">Cancella regole dal foglio intero</span></button>';
    el.addEventListener('click', (e) => { const t = e.target.closest('button'); if (!t) return; ofPopOff(); if (t.dataset.bar) xlCond(x, { k: 'bar', col: XL_BARS[Number(t.dataset.bar)][1] }); else if (t.dataset.scale) xlCond(x, { k: 'scale', stops: XL_SCALES[Number(t.dataset.scale)][1] }); else xlCond(x, t.dataset.x === 'all' ? 'all' : null); });
  }, { label: 'Formattazione condizionale', back: () => xlBack(x), done: () => xlBack(x) });
}
function xlTableMake(x, st) {
  const sh = xlSh(x), s = x.sel, a = xlNorm(s), cur = xlTableAt(sh, s.ar, s.ac);
  if (cur) { xlDo(x, () => { cur.st = st; }, { noflash: true, quiet: true }); return; }
  const g = a.r1 !== a.r2 && !s.whole ? a : xlRegion(x, s.ar, s.ac);
  if (g.r1 === g.r2 || sh.tables.some((t) => !(t.r2 < g.r1 || t.r1 > g.r2 || t.c2 < g.c1 || t.c1 > g.c2))) { toast(g.r1 === g.r2 ? 'Porta la cella dentro i dati: la tabella prende il blocco di celle piene attorno.' : 'Qui c\'è già una tabella.'); return; }
  xlDo(x, () => { sh.tables.push({ r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, head: true, band: true, total: false, st }); if (!sh.filter) sh.filter = { r1: g.r1, c1: g.c1, r2: g.r2, c2: g.c2, off: {} }; }, { noflash: true });
  xlFlash(x, [{ si: x.wb.active, r: g.r1, c: g.c1, r2: g.r2, c2: g.c2 }]);
}
function xlTablePop(x, b) {
  const cur = xlTableAt(xlSh(x), x.sel.ar, x.sel.ac);
  ofPop(b, (el) => {
    el.classList.add('xl-gal');
    el.innerHTML = `<div class="xl-gh">${cur ? 'Stili veloci' : 'Formatta come tabella'}</div><div class="xl-gg" role="group" aria-label="Stili di tabella">${XL_TSTYLES.map(([n, c], i) => `<button type="button" class="xl-gi xl-gt" data-st="${i}" style="--c:${c}" aria-label="${n}" data-tip="${n}" aria-pressed="${!!cur && cur.st === i}"><i></i><i></i><i></i><i></i></button>`).join('')}</div>`;
    el.addEventListener('click', (e) => { const t = e.target.closest('[data-st]'); if (!t) return; ofPopOff(); xlTableMake(x, Number(t.dataset.st)); });
  }, { label: 'Stili di tabella', focus: '[aria-pressed="true"], button', back: () => xlBack(x), done: () => xlBack(x) });
}
function xlTableSet(x, key) {
  const sh = xlSh(x), si = x.wb.active, t = xlTableAt(sh, x.sel.ar, x.sel.ac); if (!t) return;
  if (key !== 'total') { xlDo(x, () => { t[key] = !t[key]; }, { noflash: true, quiet: true }); return; }
  xlDo(x, () => {
    if (t.total) { for (let c = t.c1; c <= t.c2; c++) delete sh.cells[xlK(t.r2, c)]; t.r2--; t.total = false; return; }
    const r = t.r2 + 1, d1 = t.r1 + (t.head ? 1 : 0), d2 = t.r2; if (r >= XL_ROWS) return; let busy = false; for (let c = t.c1; c <= t.c2; c++) if (sh.cells[xlK(r, c)]) busy = true;
    if (busy) { xlStructRaw(x, sh, 'row', r, 1); t.r2 = d2; }
    /* la somma va sull'ultima colonna fatta di numeri, come fa Excel */
    let sum = -1; for (let c = t.c2; c >= t.c1 && sum < 0; c--) { let n = 0, bad = false; for (let rr = d1; rr <= d2; rr++) { const v = xlVal(x.wb, si, rr, c); if (typeof v === 'number') n++; else if (v !== null) bad = true; } if (n && !bad) sum = c; }
    sh.cells[xlK(r, t.c1)] = { v: 'Totale' }; if (sum > t.c1) { const last = sh.cells[xlK(d2, sum)]; sh.cells[xlK(r, sum)] = { f: `SOMMA(${xlA1(d1, sum)}:${xlA1(d2, sum)})`, ...(last && last.s && last.s.fmt ? { s: { fmt: last.s.fmt } } : {}) }; }
    t.r2 = r; t.total = true;
  }, { noflash: true });
  if (t.total) xlFlash(x, [{ si, r: t.r2, c: t.c1, r2: t.r2, c2: t.c2 }]);
}
function xlTableDrop(x) { const sh = xlSh(x), t = xlTableAt(sh, x.sel.ar, x.sel.ac); if (!t) return; xlDo(x, () => { sh.tables = sh.tables.filter((q) => q !== t); if (sh.filter && sh.filter.r1 === t.r1 && sh.filter.c1 === t.c1) sh.filter = null; }, { noflash: true }); toast('La tabella è tornata un intervallo di celle: i dati restano dove sono.', { action: 'Annulla', run: () => xlUndo(x, -1), valid: xlValid(x) }); }

/* ——— formule: somma automatica, l'elenco delle funzioni ——— */
function xlAutoSum(x, fn = 'SOMMA') {
  if (x.ed || !xlCan(x)) return; const sh = xlSh(x), si = x.wb.active, s = x.sel, a = xlNorm(s), num = (r, c) => { const cell = sh.cells[xlK(r, c)]; return typeof xlVal(x.wb, si, r, c) === 'number' && !(cell.s && cell.s.fmt === 'date'); };
  if (a.r1 !== a.r2 && !s.whole) {   /* più righe scelte: la somma va sotto ogni colonna */
    const r = a.r2 + 1, cols = []; for (let c = a.c1; c <= a.c2; c++) { let any = false; for (let rr = a.r1; rr <= a.r2; rr++) if (num(rr, c)) any = true; if (any && r < XL_ROWS && !xlFull(x, si, r, c)) cols.push(c); }
    if (cols.length) { xlDo(x, () => { for (const c of cols) { const last = sh.cells[xlK(a.r2, c)]; xlWrite(sh, r, c, `=${fn}(${xlA1(a.r1, c)}:${xlA1(a.r2, c)})`); if (last && last.s && last.s.fmt) xlPatch(sh.cells[xlK(r, c)], { fmt: last.s.fmt }); } }); xlFlash(x, cols.map((c) => ({ si, r, c }))); return; }
  }
  /* una cella sola: i numeri che ha sopra, oppure a sinistra; la formula resta aperta, da confermare con Invio */
  let r = s.ar - 1, c = s.ac - 1, g = null;
  if (r >= 0 && num(r, s.ac)) { while (r > 0 && num(r - 1, s.ac)) r--; g = { r1: r, c1: s.ac, r2: s.ar - 1, c2: s.ac }; } else if (c >= 0 && num(s.ar, c)) { while (c > 0 && num(s.ar, c - 1)) c--; g = { r1: s.ar, c1: c, r2: s.ar, c2: s.ac - 1 }; }
  const name = g ? xlRangeName(g) : ''; if (!xlEdit(x, 'ins', `=${fn}(${name})`)) return;
  if (g) { x.ed.pick = { a: fn.length + 2, b: fn.length + 2 + name.length, r: g.r1, c: g.c1, r2: g.r2, c2: g.c2, si }; const last = sh.cells[xlK(g.r2, g.c2)]; if (last && last.s && last.s.fmt && fn !== 'CONTA.NUMERI') x.ed.fmt = last.s.fmt; } xlEdSet(x, `=${fn}(${name})`, fn.length + 2 + name.length);
}
function xlFnInsert(x, name) {
  const tail = XL_FN[name][0] ? '' : ')';
  if (x.ed) { const inp = xlEdInput(x), t = inp.value, a = inp.selectionStart, b = inp.selectionEnd; x.ed.pick = null; xlEdSet(x, `${t.slice(0, a)}${t ? '' : '='}${name}(${tail}${t.slice(b)}`, a + (t ? 0 : 1) + name.length + 1 + tail.length); return; }
  if (xlEdit(x, 'ins', `=${name}(${tail}`)) xlEdSync(x, x.inp);
}
function xlFnPop(x, b, cat) {
  const items = []; for (const c of cat ? [cat] : XL_CATS) { if (!cat) items.push({ h: c }); for (const n of Object.keys(XL_FN).filter((k) => XL_FN[k][2] === c).sort()) items.push({ html: `<code>${esc(n)}</code>`, d: XL_FN[n][1], run: () => xlFnInsert(x, n) }); }
  ofList(b || $('[data-fx="fn"]', x.el), items, { label: cat || 'Inserisci funzione', w: 348, cls: 'xl-fnl', keep: true, back: () => xlBack(x) });
}
function xlShowF(x) { x.showF = !x.showF; xlAsk(x); xlRead(x); xlFocus(x); }
function xlCalcNow(x) { const sh = xlSh(x), si = x.wb.active, list = []; xlCalc(x.wb); for (const k in sh.cells) if (sh.cells[k].f !== undefined) list.push([si, Number(k)]); xlFlash(x, list); xlAsk(x); xlRead(x); xlFocus(x); toast(list.length === 1 ? 'Ricalcolata 1 formula.' : `Ricalcolate ${list.length} formule di questo foglio.`); }
const XL_SYM = '€ £ $ % ‰ ° ± × ÷ ≠ ≈ ≤ ≥ √ ∑ ∞ µ π Δ Ω ½ ¼ ¾ ² ³ → ← ↑ ↓ ✓ ✗ • … © ® ™'.split(' ');
function xlSymbolPop(x, b) {
  if (!xlCan(x)) return;
  ofPop(b, (el) => {
    el.classList.add('xl-gal'); el.innerHTML = `<div class="xl-gh">Simbolo</div><div class="xl-sym" role="group" aria-label="Simboli">${XL_SYM.map((s) => `<button type="button" class="xl-sy" data-s="${s}" aria-label="${s}">${s}</button>`).join('')}</div>`;
    el.addEventListener('click', (e) => { const t = e.target.closest('[data-s]'); if (!t) return; ofPopOff(); const s = t.dataset.s; if (x.ed) { const inp = xlEdInput(x), v = inp.value, a = inp.selectionStart; x.ed.pick = null; xlEdSet(x, v.slice(0, a) + s + v.slice(inp.selectionEnd), a + s.length); } else if (xlEdit(x, 'mod')) { const v = x.inp.value; xlEdSet(x, v + s, v.length + s.length); } });
    el.addEventListener('keydown', (e) => { const l = $$('.xl-sy', el), i = l.indexOf(document.activeElement), d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 9, ArrowUp: -9 }[e.key]; if (d && i >= 0) { e.preventDefault(); l[clamp(i + d, 0, l.length - 1)].focus(); } });
  }, { label: 'Simbolo', back: () => xlBack(x) });
}

/* ——— i commenti: un triangolo nell'angolo della cella, un cartellino al passaggio, il filo per rispondere ——— */
function xlCommentPop(x, r = x.sel.ar, c = x.sel.ac) {
  if (x.ed) return; const sh = xlSh(x), k = xlK(r, c), si = x.wb.active, has = () => !!(sh.cells[k] && sh.cells[k].cm), ro = x.mode !== 'modifica'; xlNoteOff(x); if (!has() && !xlCan(x)) return;
  const say = (q) => `<div class="dx-say"><div><b>${esc(q.who)}</b><time>${esc(q.when)}</time></div><p>${esc(q.text)}</p></div>`;
  ofPop(null, (el) => {
    el.classList.add('of-form', 'dx-thread');
    const fill = () => {
      const cm = has() && sh.cells[k].cm, shown = sh.cells[k] ? xlShown(x, si, r, c, sh.cells[k])[0] : '';
      el.innerHTML = cm ? `<q>${xlA1(r, c)}${shown ? ' · ' + esc(shown) : ''}</q><div class="dx-says">${say(cm)}${(cm.replies || []).map(say).join('')}</div>${ro ? '' : '<textarea class="of-in" rows="2" placeholder="Rispondi…" aria-label="Rispondi"></textarea><div class="of-row"><button type="button" class="of-btn" data-x="rm">Elimina</button><span class="grow"></span><button type="button" class="of-btn go" data-x="ok">Rispondi</button></div>'}`
        : `<label>Nuovo commento su ${xlA1(r, c)}<textarea class="of-in" rows="3" placeholder="Scrivi che cosa ne pensi…"></textarea></label><div class="of-row"><span class="of-note">↵ invia · Maiusc ↵ va a capo</span><span class="grow"></span><button type="button" class="of-btn go" data-x="ok">Commenta</button></div>`;
    };
    fill();
    const send = () => {
      const ta = $('textarea', el), text = ta.value.trim(); if (!text) { ta.focus(); return; } const fresh = !has();
      if (!xlDo(x, () => { const cell = sh.cells[k] || (sh.cells[k] = {}); if (cell.cm) (cell.cm.replies || (cell.cm.replies = [])).push({ who: XL_ME, when: 'adesso', text }); else cell.cm = { who: XL_ME, when: 'adesso', text, replies: [] }; }, { noflash: true })) return;
      if (fresh) { ofPopOff(); xlFlash(x, [{ si, r, c }]); xlBack(x); return; } fill(); enter($('.dx-says', el).lastElementChild, 6); $('textarea', el).focus();
    };
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-x]'); if (!b) return; if (b.dataset.x === 'ok') send(); else { ofPopOff(); xlCommentDel(x, r, c); } });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.matches('textarea')) { e.preventDefault(); send(); } });
  }, { label: has() ? `Commento su ${xlA1(r, c)}` : 'Nuovo commento', at: xlCellBox(x, r, c), focus: ro ? false : 'textarea', back: () => xlBack(x), done: () => xlBack(x) });
}
function xlCommentDel(x, r = x.sel.ar, c = x.sel.ac) { const sh = xlSh(x), cell = sh.cells[xlK(r, c)]; if (!cell || !cell.cm) return; const who = cell.cm.who; if (!xlDo(x, () => xlEach(x, (q) => { delete q.cm; }, { r1: r, c1: c, r2: r, c2: c }), { noflash: true })) return; toast(`Commento di ${esc(who)} eliminato.`, { action: 'Annulla', run: () => xlUndo(x, -1), valid: xlValid(x) }); }
const xlComments = (x) => { const sh = xlSh(x); return Object.keys(sh.cells).map(Number).filter((k) => sh.cells[k].cm).sort((a, b) => a - b); };
function xlCommentStep(x, dir) { const l = xlComments(x); if (!l.length) return; const here = xlK(x.sel.ar, x.sel.ac), k = dir > 0 ? l.find((q) => q > here) ?? l[0] : [...l].reverse().find((q) => q < here) ?? l[l.length - 1]; xlCommentGo(x, xlKR(k), xlKC(k)); }
function xlCommentGo(x, r, c) { xlSelect(x, r, c); x.inp.focus({ preventScroll: true }); xlFlash(x, [{ si: x.wb.active, r, c }]); requestAnimationFrame(() => xlCommentPop(x, r, c)); }

/* ——— trova e sostituisci: lo stesso pannello del documento ——— */
function xlFindOff(x) { if (!x.find) return; x.find.el.remove(); x.find = null; tfDodge(); xlAsk(x); }
function xlFindRun(x, keep) {
  const f = x.find; if (!f) return; const q = f.q.toLowerCase(), sh = xlSh(x), si = x.wb.active, was = f.i; f.hits = [];
  if (q) for (const k of Object.keys(sh.cells).map(Number).sort((a, b) => a - b)) { const r = xlKR(k), c = xlKC(k), cell = sh.cells[k]; if (x.hid.has(r) || sh.hr[r] || sh.hc[c] || (cell.s && cell.s.chk)) continue; if (xlShown(x, si, r, c, cell)[0].toLowerCase().includes(q)) f.hits.push([r, c]); }
  const here = xlK(x.sel.ar, x.sel.ac), first = f.hits.findIndex(([r, c]) => xlK(r, c) >= here);
  f.i = f.hits.length ? clamp(keep ? was : Math.max(0, first), 0, f.hits.length - 1) : -1; xlFindPaint(x, !keep);
}
function xlFindPaint(x, go) {
  const f = x.find, n = f.hits.length, say = $('.of-fn', f.el); say.textContent = !f.q ? '' : n ? `${f.i + 1} di ${n}` : 'Nessun risultato'; say.toggleAttribute('data-none', !!f.q && !n);
  for (const b of $$('[data-f="prev"], [data-f="next"], [data-f="one"], [data-f="all"]', f.el)) b.disabled = !n;
  if (n && go) { const [r, c] = f.hits[f.i]; xlSelect(x, r, c); } xlAsk(x);
}
const xlFindAgain = (x) => { if (x.find && x.find.q) xlFindRun(x, true); };
function xlFindStep(x, dir) { const f = x.find; if (!f || !f.hits.length) return; f.i = (f.i + dir + f.hits.length) % f.hits.length; xlFindPaint(x, true); }
function xlFindReplace(x, all) {
  const f = x.find; if (!f || !f.hits.length || !xlCan(x)) return; const sh = xlSh(x), to = $('.of-fr2 input', f.el).value, list = all ? f.hits : [f.hits[f.i]], re = new RegExp(f.q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'); let n = 0, skip = 0;
  xlDo(x, () => { for (const [r, c] of list) { const cell = sh.cells[xlK(r, c)], t = xlEditText(cell); re.lastIndex = 0; if (cell.f !== undefined || !re.test(t)) { skip++; continue; } xlWrite(sh, r, c, t.replace(re, () => to)); n++; } });
  if (all || !n) toast(`${n === 1 ? 'Sostituita 1 occorrenza' : `Sostituite ${n} occorrenze`}${skip ? ` · ${skip === 1 ? '1 è il risultato' : `${skip} sono risultati`} di una formula o di un formato, e ${skip === 1 ? 'resta' : 'restano'}` : ''}.`, n ? { action: 'Annulla', run: () => xlUndo(x, -1), valid: xlValid(x) } : {});
  if (x.find) { $('input', x.find.el).focus({ preventScroll: true }); if (!all && x.find.hits.length) xlFindPaint(x, true); }
}
function xlFindOpen(x, replace) {
  let f = x.find; if (x.ed && !xlCommit(x, null)) return;
  if (!f) {
    const el = document.createElement('div'); el.className = 'of-find'; el.setAttribute('role', 'search');
    const b = (k, name, icon, key) => `<button type="button" class="gb" data-f="${k}" aria-label="${name}" data-tip="${name}${key ? '|' + key : ''}">${ic(icon)}</button>`;
    el.innerHTML = `<div class="of-fr">${ic('search')}<input class="of-fi" type="text" placeholder="Trova nel foglio" aria-label="Trova" spellcheck="false"><span class="of-fn" aria-live="polite"></span>${b('prev', 'Precedente', 'caret-up', 'Maiusc ↵')}${b('next', 'Successivo', 'caret-down', '↵')}<i class="gsep"></i><button type="button" class="gb" data-f="rep" aria-expanded="false" aria-label="Sostituisci" data-tip="Sostituisci|Ctrl H">${ic('replace')}</button>${b('close', 'Chiudi', 'close', 'Esc')}</div><div class="of-fr of-fr2" hidden>${ic('replace')}<input class="of-fi" type="text" placeholder="Sostituisci con" aria-label="Sostituisci con" spellcheck="false"><button type="button" class="of-btn" data-f="one">Sostituisci</button><button type="button" class="of-btn" data-f="all">Tutte</button></div>`;
    x.body.append(el); f = x.find = { el, q: '', hits: [], i: -1 }; tfDodge();
    const q = $('input', el), rep = (on) => { const row = $('.of-fr2', el); if (row.hidden === !on) return; row.hidden = !on; $('[data-f="rep"]', el).setAttribute('aria-expanded', String(on)); if (on) { enter(row, -6); $('input', row).focus({ preventScroll: true }); } }; f.rep = rep;
    q.addEventListener('input', () => { clearTimeout(f.t); f.t = setTimeout(() => { f.q = q.value; xlFindRun(x); }, 120); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (e.target.closest('.of-fr2')) xlFindReplace(x, false); else xlFindStep(x, e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.stopPropagation(); xlFindOff(x); x.inp.focus({ preventScroll: true }); } else if (!((e.ctrlKey || e.metaKey) && /^[fh]$/i.test(e.key))) e.stopPropagation(); });
    el.addEventListener('click', (e) => { const t = e.target.closest('[data-f]'); if (!t) return; const k = t.dataset.f; if (k === 'prev') xlFindStep(x, -1); else if (k === 'next') xlFindStep(x, 1); else if (k === 'close') { xlFindOff(x); x.inp.focus({ preventScroll: true }); } else if (k === 'one') xlFindReplace(x, false); else if (k === 'all') xlFindReplace(x, true); else if (k === 'rep') rep($('.of-fr2', el).hidden); });
    spring(el, 'snap', (v) => ({ opacity: o01(v * 1.5), transform: `translateY(${-8 * (1 - v)}px)` }));
  }
  if (replace) f.rep(true);
  /* Ctrl H con la ricerca già scritta porta al campo «Sostituisci con»; altrimenti si comincia da ciò che si cerca */
  const q = $('input', f.el), r = $('.of-fr2 input', f.el); if (replace && f.q) { r.focus({ preventScroll: true }); r.select(); } else { q.focus({ preventScroll: true }); q.select(); }
}

/* ——— ciò che si vede: riquadri bloccati, griglia, zoom ——— */
function xlFreeze(x, kind) {
  const sh = xlSh(x), s = x.sel;
  if (xlDo(x, () => { if (kind === 'off') sh.fr = sh.fc = 0; else if (kind === 'row') { sh.fr = 1; sh.fc = 0; } else if (kind === 'col') { sh.fc = 1; sh.fr = 0; } else { sh.fr = Math.min(s.ar, 24); sh.fc = Math.min(s.ac, 8); } }, { noflash: true, quiet: true })) { x.scroll.scrollTop = x.scroll.scrollLeft = 0; x.sx = x.sy = 0; xlEdPlace(x); xlAsk(x); }
}
const xlViewSet = (x, key) => { const sh = xlSh(x); xlDo(x, () => { sh[key] = !sh[key]; }, { noflash: true, quiet: true }); };
function xlZoomSay(x) { const b = x.bar.btn('zoom'); if (b) { const t = `${Math.round(x.z * 100)}%`, s = $('span', b); if (s.textContent !== t) s.textContent = t; } if (x.zbox && ofPopNow && ofPopNow.el === x.zbox.el) x.zbox.sync(); }
function xlZoomSet(x, z) {
  z = clamp(z, XL_Z.min, XL_Z.max); if (z === x.z || !x.W) { xlZoomSay(x); return; }
  const r0 = xlRowAt(x, x.hh + x.ry[x.fr] + 1), c0 = xlColAt(x, x.hw + x.cx[x.fc] + 1); x.z = z; xlGeo(x);
  x.scroll.scrollTop = x.sy = x.ry[r0] - x.ry[x.fr]; x.scroll.scrollLeft = x.sx = x.cx[c0] - x.cx[x.fc];
  xlGoal(x, true); xlEdPlace(x); xlNoteOff(x); cancelAnimationFrame(x.dirty); x.dirty = 0; xlDraw(x); xlMarks(x); xlZoomSay(x);
}
function xlZoomTo(x, z) { if (x.zstop) x.zstop(); x.zstop = runSpring('snap', x.z, clamp(z, XL_Z.min, XL_Z.max), (v) => xlZoomSet(x, v), () => { x.zstop = null; }); }
function xlZoomSel(x) { const a = xlNorm(x.sel), z = x.z, w = (x.cx[a.c2 + 1] - x.cx[a.c1]) / z, h = (x.ry[a.r2 + 1] - x.ry[a.r1]) / z; if (!w || !h) return; const to = clamp(Math.min((x.W - 24) / (w + XL_HW), (x.H - 24) / (h + XL_HH)), XL_Z.min, XL_Z.max); if (x.zstop) x.zstop(); x.zstop = runSpring('snap', x.z, to, (v) => { xlZoomSet(x, v); xlReveal(x, a.r2, a.c2); xlReveal(x, a.r1, a.c1); }, () => { x.zstop = null; }); xlFocus(x); }
function xlZoomBox(x, b) {
  x.zbox = ofZoomBox(b, { min: XL_Z.min, max: XL_Z.max, ticks: XL_Z.ticks, get: () => ({ z: x.z, mode: '' }), zoom: (z, live) => (live ? xlZoomSet(x, z) : xlZoomTo(x, z)), mode: () => {},
    extra: '<div class="of-row xl-zx"><button type="button" class="of-btn" data-zx="sel">Zoom selezione</button><span class="grow"></span><button type="button" class="of-btn" data-zx="100">100%</button></div>',
    wire: (t) => { if (t.dataset.zx === 'sel') xlZoomSel(x); else if (t.dataset.zx === '100') xlZoomTo(x, 1); } });
}

/* ——— i fogli del file ——— */
const xlSheetNameOK = (x, name, but) => !!name && name.length <= 31 && !/[\\/?*[\]:']/.test(name) && !x.wb.sheets.some((s, i) => i !== but && s.name.toLowerCase() === name.toLowerCase());
function xlSheetAdd(x) {
  if (x.ed && !xlCommit(x, null)) return; if (!xlCan(x)) return; let n = x.wb.sheets.length + 1; while (!xlSheetNameOK(x, `Foglio${n}`, -1)) n++;
  xlDo(x, () => { x.wb.sheets.push(xlNewSheet(`Foglio${n}`)); }, { tabs: true, noflash: true }); xlSheetGo(x, x.wb.sheets.length - 1); x.inp.focus({ preventScroll: true });
  const b = $(`.xl-st[data-si="${x.wb.active}"]`, x.tabs); if (b && !reduced()) spring(b, 'soft', (v) => ({ opacity: o01(v), transform: `scale(${0.8 + 0.2 * v})` }));
}
function xlSheetRename(x, si) {
  if (!xlCan(x)) return; const b = $(`.xl-st[data-si="${si}"]`, x.tabs), sh = x.wb.sheets[si]; if (!b || b.classList.contains('editing')) return; if (x.ed && !xlCommit(x, null)) return;
  const span = $('span', b), inp = document.createElement('input'); inp.type = 'text'; inp.value = sh.name; inp.spellcheck = false; inp.setAttribute('aria-label', 'Nome del foglio'); inp.style.width = `${Math.max(48, span.offsetWidth + 14)}px`;
  b.classList.add('editing'); span.replaceWith(inp); inp.focus(); inp.select(); xlTabPlace(x, false); let over = false;
  const end = (save) => {
    if (over) return; const name = inp.value.trim();
    if (save && name !== sh.name && !xlSheetNameOK(x, name, si)) { tween(b, [{ translate: '0' }, { translate: '-3px' }, { translate: '3px' }, { translate: '0' }], 180); toast(name ? 'Questo nome non va bene: c\'è già, oppure ha un carattere che i fogli non accettano (\\ / ? * [ ] : \').' : 'Un foglio deve avere un nome.'); inp.focus(); return; }
    over = true;
    if (save && name !== sh.name) { const old = sh.name.toLowerCase(); xlDo(x, () => { sh.name = name; for (const s2 of x.wb.sheets) for (const k in s2.cells) { const cell = s2.cells[k]; if (cell.f !== undefined) cell.f = cell.f.replace(XL_REFS, (m, str, pre) => (str || !pre || pre.slice(0, -1).replace(/^'|'$/g, '').toLowerCase() !== old ? m : `${xlQ(name)}!${m.slice(pre.length)}`)); } }, { tabs: true, noflash: true }); }
    if (inp.isConnected) xlTabs(x); x.inp.focus({ preventScroll: true });
  };
  inp.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') { e.preventDefault(); end(true); } else if (e.key === 'Escape') { e.preventDefault(); end(false); } });
  inp.addEventListener('input', () => { inp.style.width = `${Math.max(48, inp.value.length * 7.4 + 18)}px`; xlTabPlace(x, false); });
  inp.addEventListener('blur', () => end(true)); inp.addEventListener('click', (e) => e.stopPropagation()); inp.addEventListener('dblclick', (e) => e.stopPropagation());
}
function xlSheetMove(x, si, dir) { const to = si + dir, l = x.wb.sheets; if (to < 0 || to >= l.length) return; const act = l[x.wb.active]; xlDo(x, () => { [l[si], l[to]] = [l[to], l[si]]; }, { noflash: true, quiet: true }); x.ui = {}; x.wb.active = x.wb.sheets.indexOf(act) >= 0 ? x.wb.sheets.indexOf(act) : x.wb.active; xlAfter(x, { tabs: true, noflash: true }); xlTabPlace(x, true); }
function xlSheetDrop(x, si) {
  const l = x.wb.sheets, name = l[si].name; if (l.length < 2 || !xlCan(x)) return; if (x.ed) xlCancel(x);
  const to = x.wb.active === si ? Math.max(0, si - 1) : x.wb.active > si ? x.wb.active - 1 : x.wb.active;
  if (x.wb.active === si) xlSheetGo(x, si === 0 ? 1 : si - 1, false);
  xlDo(x, () => { l.splice(si, 1); x.wb.active = to; }, { tabs: true }); x.ui = {};
  toast(`Foglio «${esc(name)}» eliminato.`, { action: 'Annulla', run: () => xlUndo(x, -1), valid: xlValid(x) });
}
function xlSheetColor(x, si, b) { const sh = x.wb.sheets[si]; ofColors(b, { label: 'Colore linguetta scheda', colors: OF_INK.slice(0, 16), none: 'Nessun colore', cur: sh.color, pick: (c) => { xlDo(x, () => { sh.color = c; }, { tabs: true, noflash: true, quiet: true }); }, back: () => xlBack(x) }); }
function xlSheetMenu(x, si, b, at) {
  const n = x.wb.sheets.length, ro = x.mode !== 'modifica';
  openMenu(b, () => [{ t: 'Rinomina', i: 'pencil', off: ro, run: () => xlSheetRename(x, si) }, { t: 'Colore linguetta scheda', i: 'drop', off: ro, run: () => xlSheetColor(x, si, $(`.xl-st[data-si="${si}"]`, x.tabs) || b) }, '-', { t: 'Sposta a sinistra', i: 'caret-left', off: ro || si === 0, run: () => xlSheetMove(x, si, -1) }, { t: 'Sposta a destra', i: 'caret-right', off: ro || si === n - 1, run: () => xlSheetMove(x, si, 1) }, { t: 'Inserisci foglio', i: 'plus', off: ro, run: () => xlSheetAdd(x) }, '-', { t: 'Elimina', i: 'trash', danger: true, off: ro || n < 2, d: n < 2 ? 'Un file ha almeno un foglio' : '', run: () => xlSheetDrop(x, si) }], { label: `Foglio ${x.wb.sheets[si].name}`, at });
}

/* ——— il menu del tasto destro ——— */
function xlCtx(x, e) {
  if (x.ed) return; const h = xlHit(x, e), s = x.sel, a = xlNorm(s), all = { r1: 0, r2: XL_ROWS - 1, c1: 0, c2: XL_COLS - 1 };
  if (h.zone === 'colh' || h.zone === 'colb') { if (!((s.whole === 'col' || s.whole === 'all') && h.c >= a.c1 && h.c <= a.c2)) xlSelectRange(x, { ...all, c1: h.c, c2: h.c }, { whole: 'col', reveal: false }); }
  else if (h.zone === 'rowh' || h.zone === 'rowb') { if (!((s.whole === 'row' || s.whole === 'all') && h.r >= a.r1 && h.r <= a.r2)) xlSelectRange(x, { ...all, r1: h.r, r2: h.r }, { whole: 'row', reveal: false }); }
  else if (h.zone !== 'corner' && !xlIn(a, h.r, h.c)) xlSelect(x, h.r, h.c);
  x.inp.focus({ preventScroll: true }); ofPopOff(); xlNoteOff(x);
  const ro = x.mode !== 'modifica', w = x.sel.whole, st = x.st, n = xlNorm(x.sel), rows = n.r2 - n.r1 + 1, cols = n.c2 - n.c1 + 1, cm = st.cm;
  const clipb = [{ t: 'Taglia', i: 'cut', hint: 'Ctrl X', off: ro, run: () => xlCopyMenu(x, true) }, { t: 'Copia', hint: 'Ctrl C', run: () => xlCopyMenu(x, false) }, { t: 'Incolla', hint: 'Ctrl V', off: ro || !x.clip, d: x.clip ? '' : 'Da fuori Fub: con la tastiera', run: () => xlPaste(x) }, { t: 'Incolla solo i valori', off: ro || !x.clip, run: () => xlPaste(x, undefined, true) }];
  const items = w === 'col' ? [...clipb, '-', { t: cols > 1 ? `Inserisci ${cols} colonne` : 'Inserisci colonna', i: 'row-add', off: ro, run: () => xlStruct(x, 'col', false) }, { t: cols > 1 ? `Elimina ${cols} colonne` : 'Elimina colonna', i: 'trash', off: ro, run: () => xlStruct(x, 'col', true) }, { t: 'Cancella contenuto', i: 'eraser', hint: 'Canc', off: ro, run: () => xlClear(x, 'content') }, '-', { t: 'Adatta larghezza colonne', off: ro, run: () => xlAutoFit(x, 'col') }, { t: 'Nascondi', hint: 'Ctrl 0', off: ro, run: () => xlHide(x, 'col', true) }, { t: 'Scopri', hint: 'Ctrl Maiusc 0', off: ro, run: () => xlHide(x, 'col', false) }]
    : w === 'row' ? [...clipb, '-', { t: rows > 1 ? `Inserisci ${rows} righe` : 'Inserisci riga', i: 'row-add', off: ro, run: () => xlStruct(x, 'row', false) }, { t: rows > 1 ? `Elimina ${rows} righe` : 'Elimina riga', i: 'trash', off: ro, run: () => xlStruct(x, 'row', true) }, { t: 'Cancella contenuto', i: 'eraser', hint: 'Canc', off: ro, run: () => xlClear(x, 'content') }, '-', { t: 'Adatta altezza righe', off: ro, run: () => xlAutoFit(x, 'row') }, { t: 'Nascondi', hint: 'Ctrl 9', off: ro, run: () => xlHide(x, 'row', true) }, { t: 'Scopri', hint: 'Ctrl Maiusc 9', off: ro, run: () => xlHide(x, 'row', false) }]
      : [...clipb, '-', { t: 'Inserisci riga sopra', i: 'row-add', off: ro, run: () => xlStruct(x, 'row', false) }, { t: 'Inserisci colonna a sinistra', off: ro, run: () => xlStruct(x, 'col', false) }, { t: 'Elimina riga', off: ro, run: () => xlStruct(x, 'row', true) }, { t: 'Elimina colonna', off: ro, run: () => xlStruct(x, 'col', true) }, { t: 'Cancella contenuto', i: 'eraser', hint: 'Canc', off: ro, run: () => xlClear(x, 'content') }, '-',
        { t: cm ? 'Apri il commento' : 'Nuovo commento', i: 'comment', hint: 'Maiusc F2', off: ro && !cm, run: () => xlCommentPop(x) }, '-', { t: 'Ordina dalla A alla Z', i: 'sort-az', off: ro, run: () => xlSort(x, 1) }, { t: 'Ordina dalla Z alla A', i: 'sort-za', off: ro, run: () => xlSort(x, -1) }, { t: 'Filtro', i: 'filter', hint: 'Ctrl Maiusc L', check: st.filter, off: ro, run: () => xlFilterToggle(x) }];
  items.push('-', ...citeItems(citeXlMake(x), x.p));
  openMenu(null, () => items, { label: 'Celle', at: { x: e.clientX, y: e.clientY }, done: () => xlBack(x) });
}
