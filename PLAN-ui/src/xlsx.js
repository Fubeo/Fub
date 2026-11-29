/* ——— l'editor dei fogli di calcolo (XLSX): il file, la geometria, il disegno ———
   In Fub è editors/grid (la griglia su tela, il motore di calcolo, la barra multifunzione di Excel). Qui è un
   prototipo per guardare la forma: si scrive e si calcola davvero, ma il file è un oggetto in memoria e non un .xlsx.
   Di vero ha i nomi dei comandi e le sezioni (ribbon/strings.ts), le scorciatoie (shortcuts.ts), il modo di muovere
   i segni: la selezione insegue il suo bersaglio con una molla (grid-motion.ts), come il cursore della nota.
   Come sta in piedi:
   · due tele una sull'altra: sotto le celle, sopra i segni (selezione, formiche della copia, riferimenti della
     formula, lampi del ricalcolo). Muovere la selezione ridisegna solo la tela dei segni;
   · sopra le tele c'è un contenitore che scorre davvero, vuoto: lo scorrimento è quello del sistema, e il disegno
     lo segue. I riquadri bloccati sono le stesse celle disegnate senza lo scorrimento;
   · i colori vengono dal tema: di notte i riempimenti si velano e gli inchiostri si schiariscono (ofNight);
   · annulla e ripeti sono istantanee del file, prese a ogni comando. */
const XL = {}, XL_ME = 'Tu', XL_HW = 40, XL_HH = 24, XL_Z = { min: 0.5, max: 2, ticks: [50, 75, 100, 150, 200] };
const XL_REF = ['--g2', '--g3', '--g4', '--g5', '--g8', '--g6'];
const XL_BARS = [['Barra dei dati verde', '#2f8f46'], ['Barra dei dati blu', '#2563c9'], ['Barra dei dati azzurra', '#2e9bd6'], ['Barra dei dati arancione', '#e07a12'], ['Barra dei dati rossa', '#d93a2b'], ['Barra dei dati viola', '#7b3fb5']];
const XL_SCALES = [['Bianco - verde', ['#ffffff', '#57b36a']], ['Bianco - rosso', ['#ffffff', '#e8695c']], ['Verde - giallo - rosso', ['#57b36a', '#f4d35e', '#e8695c']], ['Rosso - giallo - verde', ['#e8695c', '#f4d35e', '#57b36a']], ['Verde - bianco - rosso', ['#57b36a', '#ffffff', '#e8695c']], ['Blu - bianco - rosso', ['#5b8fdc', '#ffffff', '#e8695c']]];
const XL_TSTYLES = [['Verde', '#2f8f46'], ['Blu', '#2563c9'], ['Verde acqua', '#00897b'], ['Arancione', '#e07a12'], ['Viola', '#7b3fb5'], ['Grigio', '#5f6661']];

/* ——— il file ——— */
const xlNewSheet = (name, color) => ({ name, color: color || '', cells: {}, cw: {}, rh: {}, hr: {}, hc: {}, fr: 0, fc: 0, filter: null, cf: [], tables: [], grid: true, heads: true });
function xlPut(sh, a1, text, s) {
  const m = /^([A-Z])(\d+)$/.exec(a1), rd = xlParseEntry(String(text)), cell = {}, st = { ...(rd.fmt ? { fmt: rd.fmt } : {}), ...(rd.dec !== undefined ? { dec: rd.dec } : {}), ...s };
  if (rd.f !== undefined) cell.f = rd.f; else cell.v = rd.v; if (Object.keys(st).length) cell.s = st;
  return (sh.cells[xlK(Number(m[2]) - 1, xlColIx(m[1]))] = cell);
}
/* il file di prova: i conti della «Mostra di primavera», la stessa della lettera di prestito */
function xlSample() {
  const P = xlNewSheet('Preventivo', '#2f8f46'), L = xlNewSheet('Prestiti', '#2563c9'), R = xlNewSheet('Riepilogo', '');
  const put = (sh, rows) => { for (const a in rows) { const v = rows[a]; if (Array.isArray(v)) xlPut(sh, a, v[0], v[1]); else xlPut(sh, a, v); } };
  const B = { b: 1 }, M = { c: '#5f6661' }, EUR = { fmt: 'cur' }, RB = { b: 1, al: 'right' }, RM = { c: '#5f6661', al: 'right' }, TOP = { t: 1 };
  put(P, { A1: ['Mostra di primavera · preventivo', B], A2: ['Aggiornato al 20 novembre 2026', M], A4: 'Voce', B4: 'Categoria', C4: ['Quantità', { al: 'right' }], D4: ['Prezzo', { al: 'right' }], E4: ['Totale', { al: 'right' }], F4: ['Pagato', { al: 'center' }], G4: 'Note' });
  [['Trasporto delle opere, andata e ritorno', 'Trasporti', 2, '1450', 1, 'Preventivo del 12 novembre'], ['Assicurazione chiodo a chiodo', 'Assicurazione', 1, '=Prestiti!F7', 0, 'Il premio viene dal foglio Prestiti'], ['Casse su misura', 'Trasporti', 3, '380', 1, ''], ['Allestimento della sala grande', 'Allestimento', 1, '2600', 0, ''], ['Faretti a noleggio', 'Allestimento', 12, '45', 0, 'Non oltre 150 lux'], ['Pannelli e didascalie', 'Grafica', 24, '18,5', 1, ''], ['Catalogo, stampa', 'Grafica', 300, '6,2', 0, ''], ['Manifesti e inviti', 'Grafica', 1, '740', 0, ''], ['Sorveglianza, ore', 'Personale', 160, '17', 0, ''], ['Inaugurazione', 'Eventi', 1, '900', 0, '']]
    .forEach(([a, b, q, pr, paid, note], i) => { const r = 5 + i; put(P, { [`A${r}`]: a, [`B${r}`]: b, [`C${r}`]: String(q), [`D${r}`]: [pr, EUR], [`E${r}`]: [`=C${r}*D${r}`, EUR], [`F${r}`]: [paid ? 'VERO' : 'FALSO', { chk: 1 }] }); if (note) xlPut(P, `G${r}`, note, M); });
  put(P, { D16: ['Imponibile', RM], E16: ['=SOMMA(E5:E14)', EUR], C17: ['22%', M], D17: ['IVA', RM], E17: ['=E16*C17', EUR], D18: ['Totale', RB], E18: ['=E16+E17', { fmt: 'cur', b: 1, bd: TOP }], D19: ['Già pagato', RM], E19: ['=SOMMA.SE(F5:F14;VERO;E5:E14)*(1+C17)', EUR], D20: ['Resta da pagare', RB], E20: ['=E18-E19', { fmt: 'cur', b: 1 }], D22: ['Rata mensile, 12 rate', RM] });
  /* una funzione che il simulatore non calcola: resta il valore salvato nel file, e la cella lo dice */
  P.cells[xlK(21, 4)] = { f: 'RATA(4%/12;12;-E20)', k: 1004.59, s: { fmt: 'cur' } };
  P.cells[xlK(10, 3)].cm = { who: 'Elena', when: 'oggi, 09:22', text: 'La tipografia tiene questo prezzo fino al 15 dicembre: confermiamo le 300 copie?', replies: [] };
  Object.assign(P, { cw: { 0: 252, 1: 112, 2: 78, 3: 96, 4: 108, 5: 66, 6: 232 }, fr: 4, tables: [{ r1: 3, c1: 0, r2: 13, c2: 6, head: true, band: true, total: false, st: 0 }], filter: { r1: 3, c1: 0, r2: 13, c2: 6, off: {} }, cf: [{ r1: 4, c1: 4, r2: 13, c2: 4, k: 'bar', col: '#2f8f46' }] });
  put(L, { A1: ['Opere in prestito', B], A3: 'N.', B3: 'Opera', C3: ['Anno', { al: 'right' }], D3: 'Prestatore', E3: ['Valore assicurato', { al: 'right' }], F3: ['Premio', { al: 'right' }], G3: ['Ritiro', { al: 'right' }],
    A4: '1', B4: 'Le barche, olio su tela', C4: '1921', D4: 'Museo Rossi', E4: ['48000', EUR], F4: ['=E4*$B$9', EUR], G4: '11/03/2027',
    A5: '2', B5: 'Ritratto di S., olio su tavola', C5: '1908', D5: 'Museo Rossi', E5: ['31500', EUR], F5: ['=E5*$B$9', EUR], G5: '11/03/2027',
    A6: '3', B6: 'Veduta del porto, acquerello', C6: '1913', D6: 'Collezione privata', E6: ['9200', EUR], F6: ['=E6*$B$9', EUR], G6: '12/03/2027',
    A7: ['Totale', B], E7: ['=SOMMA(E4:E6)', { fmt: 'cur', b: 1, bd: TOP }], F7: ['=SOMMA(F4:F6)', { fmt: 'cur', b: 1, bd: TOP }],
    A9: ['Tasso del premio', M], B9: ['0,35%', { al: 'left' }], A10: ['Giorni al ritiro', M], B10: ['=MIN(G4:G6)-OGGI()', { al: 'left' }] });
  Object.assign(L, { cw: { 0: 132, 1: 236, 2: 64, 3: 148, 4: 134, 5: 96, 6: 104 }, tables: [{ r1: 2, c1: 0, r2: 5, c2: 6, head: true, band: true, total: false, st: 1 }], cf: [{ r1: 3, c1: 4, r2: 5, c2: 4, k: 'scale', stops: XL_SCALES[0][1] }] });
  put(R, { A1: ['Riepilogo per categoria', B], A3: ['Categoria', { b: 1, bd: { b: 1 } }], B3: ['Spesa', { b: 1, al: 'right', bd: { b: 1 } }], C3: ['Quota', { b: 1, al: 'right', bd: { b: 1 } }], A10: ['Totale', B], B10: ['=SOMMA(B4:B9)', { fmt: 'cur', b: 1, bd: TOP }], C10: ['=SOMMA(C4:C9)', { fmt: 'pct', b: 1, bd: TOP }] });
  ['Trasporti', 'Assicurazione', 'Allestimento', 'Grafica', 'Personale', 'Eventi'].forEach((n, i) => { const r = 4 + i; put(R, { [`A${r}`]: n, [`B${r}`]: [`=SOMMA.SE(Preventivo!B5:B14;A${r};Preventivo!E5:E14)`, EUR], [`C${r}`]: [`=B${r}/$B$10`, { fmt: 'pct', dec: 1 }] }); });
  Object.assign(R, { cw: { 0: 156, 1: 124, 2: 124 }, cf: [{ r1: 3, c1: 2, r2: 8, c2: 2, k: 'bar', col: '#2563c9' }] });
  return { sheets: [P, L, R], active: 0 };
}

/* ——— piccoli attrezzi ——— */
const xlOf = (p) => (p && p.kind === 'xlsx' ? XL[p.active] : null);
const xlSh = (x) => x.wb.sheets[x.wb.active];
const xlIn = (a, r, c) => r >= a.r1 && r <= a.r2 && c >= a.c1 && c <= a.c2;
const xlTableAt = (sh, r, c) => sh.tables.find((t) => xlIn(t, r, c)) || null;
const xlFull = (x, si, r, c) => { const v = xlVal(x.wb, si, r, c); return v !== null && v !== ''; };
const xlQ = (name) => (/^[A-Za-zÀ-ÿ_][\wÀ-ÿ.]*$/.test(name) ? name : `'${name}'`);
/* la parte del foglio in cui c'è qualcosa */
function xlUsed(sh) { let r2 = 0, c2 = 0; for (const k in sh.cells) { const c = sh.cells[k]; if (c.v === undefined && c.f === undefined) continue; r2 = Math.max(r2, xlKR(k)); c2 = Math.max(c2, xlKC(k)); } return { r1: 0, c1: 0, r2, c2 }; }
/* ciò che la cella mostra: [testo, allineamento naturale, tipo] */
function xlShown(x, si, r, c, cell) { if (x.showF && cell.f !== undefined) return [`=${cell.f}`, 'left', 'str']; return xlShow(xlVal(x.wb, si, r, c), cell.s); }
const xlFind = (arr, v) => { let lo = 0, hi = arr.length - 2; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (arr[m] <= v) lo = m; else hi = m - 1; } return lo; };
/* dalla cella allo schermo, e ritorno. Le colonne e le righe bloccate non sentono lo scorrimento */
const xlX = (x, c) => x.hw + x.cx[c] - (c >= x.fc ? x.sx : 0), xlY = (x, r) => x.hh + x.ry[r] - (r >= x.fr ? x.sy : 0);
const xlColAt = (x, px) => xlFind(x.cx, Math.max(0, px - x.hw + (px >= x.hw + x.cx[x.fc] ? x.sx : 0)));
const xlRowAt = (x, py) => xlFind(x.ry, Math.max(0, py - x.hh + (py >= x.hh + x.ry[x.fr] ? x.sy : 0)));
/* le fasce dello schermo: [da, a, quanto aggiungere a una misura del foglio per averla sullo schermo, prima, ultima] */
const xlSpansX = (x) => { const f = x.hw + x.cx[x.fc]; return x.fc ? [[x.hw, f, x.hw, 0, x.fc - 1], [f, x.W, x.hw - x.sx, x.fc, XL_COLS - 1]] : [[x.hw, x.W, x.hw - x.sx, 0, XL_COLS - 1]]; };
const xlSpansY = (x) => { const f = x.hh + x.ry[x.fr]; return x.fr ? [[x.hh, f, x.hh, 0, x.fr - 1], [f, x.H, x.hh - x.sy, x.fr, XL_ROWS - 1]] : [[x.hh, x.H, x.hh - x.sy, 0, XL_ROWS - 1]]; };

/* ——— la geometria: dove cominciano colonne e righe, allo zoom di adesso ——— */
function xlGeo(x) {
  const sh = xlSh(x), z = x.z, cx = x.cx, ry = x.ry;
  for (let c = 0; c < XL_COLS; c++) cx[c + 1] = cx[c] + (sh.hc[c] ? 0 : Math.round((sh.cw[c] || XL_CW) * z));
  for (let r = 0; r < XL_ROWS; r++) ry[r + 1] = ry[r] + (sh.hr[r] || x.hid.has(r) ? 0 : Math.round((sh.rh[r] || XL_RH) * z));
  x.hw = sh.heads ? Math.round(XL_HW * z) : 0; x.hh = sh.heads ? Math.round(XL_HH * z) : 0; x.fr = sh.fr; x.fc = sh.fc;
  x.space.style.width = `${cx[XL_COLS] + x.hw + 1}px`; x.space.style.height = `${ry[XL_ROWS] + x.hh + 1}px`;
}
function xlSize(x) {
  const W = x.body.clientWidth, H = x.body.clientHeight, dpr = Math.max(1, devicePixelRatio || 1); if (!W || !H) return false;
  x.W = W; x.H = H; x.dpr = dpr;
  for (const cv of [x.cv, x.mk]) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); cv.style.width = `${W}px`; cv.style.height = `${H}px`; }
  return true;
}
/* i colori del tema, letti una volta e riletti quando il tema cambia */
function xlTone(x) {
  const cs = getComputedStyle(x.el), v = (n) => cs.getPropertyValue(n).trim();
  x.col = { dark: isDark(), sheet: v('--sheet'), text: v('--text'), muted: v('--muted'), border: v('--border'), strong: v('--border-strong'), accent: v('--accent'), danger: v('--danger'), amber: v('--amber'), blue: v('--g2'), refs: XL_REF.map(v) };
  x.fam = v('--font-ui'); x.wcache.clear();
}
const xlInk = (x, c) => (x.col.dark ? ofNight(c) : c);
const xlMix = (a, b, t) => { const p = ofRgb(a), q = ofRgb(b); return `rgb(${p.map((n, i) => Math.round(n + (q[i] - n) * t)).join(' ')})`; };
const xlFont = (x, s, bold) => `${s && s.i ? 'italic ' : ''}${bold ? 600 : 400} ${Math.round(13 * x.z * 2) / 2}px ${x.fam}`;
/* quanto è largo un testo: i numeri hanno le cifre tutte larghe uguali, così le colonne stanno in riga */
function xlChW(x, ctx, font, ch) { const k = `${font}|${ch}`; let w = x.wcache.get(k); if (w === undefined) { if (x.wcache.size > 6000) x.wcache.clear(); w = ch === '0' ? Math.max(...'0123456789'.split('').map((d) => ctx.measureText(d).width)) : ctx.measureText(ch).width; x.wcache.set(k, w); } return w; }
function xlTextW(x, ctx, font, t, num) { if (!num) return xlChW(x, ctx, font, t); let w = 0; for (const ch of t) w += xlChW(x, ctx, font, ch >= '0' && ch <= '9' ? '0' : ch); return w; }
function xlTextDraw(x, ctx, font, t, xr, y, num) {
  if (!num) { ctx.textAlign = 'right'; ctx.fillText(t, xr, y); return; }
  const dw = xlChW(x, ctx, font, '0');
  for (let i = t.length - 1; i >= 0; i--) { const ch = t[i]; if (ch >= '0' && ch <= '9') { ctx.textAlign = 'center'; ctx.fillText(ch, xr - dw / 2, y); xr -= dw; } else { ctx.textAlign = 'right'; ctx.fillText(ch, xr, y); xr -= xlChW(x, ctx, font, ch); } }
}
function xlWrapLines(x, ctx, font, t, w) { const out = []; let line = ''; for (const word of t.split(/\s+/)) { const next = line ? `${line} ${word}` : word; if (line && xlChW(x, ctx, font, next) > w) { out.push(line); line = word; } else line = next; } if (line) out.push(line); return out; }
/* le regole di formattazione condizionale, coi loro estremi */
function xlRules(x) { const si = x.wb.active; return xlSh(x).cf.map((q) => { let lo = Infinity, hi = -Infinity; for (let r = q.r1; r <= q.r2; r++) for (let c = q.c1; c <= q.c2; c++) { const v = xlVal(x.wb, si, r, c); if (typeof v === 'number') { lo = Math.min(lo, v); hi = Math.max(hi, v); } } return { q, lo, hi }; }); }
const xlScaleCol = (stops, t) => { const n = stops.length - 1, f = clamp(t, 0, 1) * n, i = Math.min(n - 1, Math.floor(f)); return xlMix(stops[i], stops[i + 1], f - i); };

/* ——— la tela delle celle ——— */
function xlDraw(x) {
  if (!x.W) return; const ctx = x.ctx, col = x.col, sh = xlSh(x), W = x.W, H = x.H;
  ctx.setTransform(x.dpr, 0, 0, x.dpr, 0, 0); ctx.fillStyle = col.sheet; ctx.fillRect(0, 0, W, H); ctx.textBaseline = 'middle';
  const rules = xlRules(x);
  for (const [y0, y1, oy, gr1, gr2] of xlSpansY(x)) for (const [x0, x1, ox, gc1, gc2] of xlSpansX(x)) {
    if (x1 <= x0 || y1 <= y0) continue;
    const r1 = Math.max(gr1, xlFind(x.ry, y0 - oy)), r2 = Math.min(gr2, xlFind(x.ry, y1 - oy - 1)), c1 = Math.max(gc1, xlFind(x.cx, x0 - ox)), c2 = Math.min(gc2, xlFind(x.cx, x1 - ox - 1)); if (r2 < r1 || c2 < c1) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(x0, y0, x1 - x0, y1 - y0); ctx.clip(); xlPaintCells(x, ctx, sh, rules, r1, r2, c1, c2, ox, oy, gc1, gc2); ctx.restore();
  }
  /* dove finiscono i riquadri bloccati */
  ctx.fillStyle = col.strong; if (x.fc) ctx.fillRect(x.hw + x.cx[x.fc] - 1, 0, 1, H); if (x.fr) ctx.fillRect(0, x.hh + x.ry[x.fr] - 1, W, 1);
  if (sh.heads) xlPaintHeads(x, ctx, sh);
}
function xlPaintCells(x, ctx, sh, rules, r1, r2, c1, c2, ox, oy, gc1, gc2) {
  const si = x.wb.active, col = x.col, z = x.z, cx = x.cx, ry = x.ry, pad = Math.round(6 * z), fs = Math.round(13 * z * 2) / 2, dark = col.dark;
  const X0 = cx[c1] + ox, XW = cx[c2 + 1] - cx[c1], Y0 = ry[r1] + oy, YH = ry[r2 + 1] - ry[r1];
  if (sh.grid) { ctx.globalAlpha = dark ? 0.55 : 0.6; ctx.fillStyle = col.border; for (let r = r1; r <= r2; r++) if (ry[r + 1] > ry[r]) ctx.fillRect(X0, ry[r + 1] + oy - 1, XW, 1); for (let c = c1; c <= c2; c++) if (cx[c + 1] > cx[c]) ctx.fillRect(cx[c + 1] + ox - 1, Y0, 1, YH); ctx.globalAlpha = 1; }
  /* i riempimenti: la tabella, il colore della cella, la scala di colori, la barra dei dati */
  for (let r = r1; r <= r2; r++) {
    const h = ry[r + 1] - ry[r]; if (!h) continue; const y = ry[r] + oy;
    for (let c = c1; c <= c2; c++) {
      const w = cx[c + 1] - cx[c]; if (!w) continue; const xx = cx[c] + ox, cell = sh.cells[xlK(r, c)], s = cell && cell.s, tb = sh.tables.length ? xlTableAt(sh, r, c) : null;
      if (tb) { const tc = xlInk(x, XL_TSTYLES[tb.st][1]), head = tb.head && r === tb.r1, band = tb.band && !head && !(tb.total && r === tb.r2) && (r - tb.r1 - (tb.head ? 1 : 0)) % 2 === 1; if (head || band) { ctx.globalAlpha = head ? (dark ? 0.26 : 0.15) : dark ? 0.1 : 0.055; ctx.fillStyle = tc; ctx.fillRect(xx - 1, y - 1, w + 1, h + 1); ctx.globalAlpha = 1; } }
      if (s && s.bg) { ctx.globalAlpha = dark ? 0.3 : 1; ctx.fillStyle = s.bg; ctx.fillRect(xx - 1, y - 1, w + 1, h + 1); ctx.globalAlpha = 1; }
      if (!rules.length) continue; const v = xlVal(x.wb, si, r, c); if (typeof v !== 'number') continue;
      for (const { q, lo, hi } of rules) {
        if (!xlIn(q, r, c)) continue;
        if (q.k === 'scale') { ctx.globalAlpha = dark ? 0.42 : 0.9; ctx.fillStyle = xlScaleCol(q.stops, hi > lo ? (v - lo) / (hi - lo) : 0.5); ctx.fillRect(xx - 1, y - 1, w + 1, h + 1); ctx.globalAlpha = 1; }
        else { const top = Math.max(hi, 0), f = top > 0 ? clamp(v / top, 0, 1) : 0, bw = Math.max(0, (w - 7) * f); if (bw > 1) { ctx.globalAlpha = dark ? 0.42 : 0.26; ctx.fillStyle = xlInk(x, q.col); ctx.beginPath(); ctx.roundRect(xx + 3, y + 3, bw, h - 7, Math.min(3, bw / 2)); ctx.fill(); ctx.globalAlpha = 1; } }
      }
    }
  }
  /* i bordi, poi il testo: una scritta lunga passa sulle celle vuote alla sua destra */
  for (let r = r1; r <= r2; r++) {
    const h = ry[r + 1] - ry[r]; if (!h) continue; const y = ry[r] + oy;
    for (let c = gc1; c <= gc2; c++) {
      const w = cx[c + 1] - cx[c], cell = sh.cells[xlK(r, c)]; if (!w) continue; const xx = cx[c] + ox, tb = sh.tables.length ? xlTableAt(sh, r, c) : null, s = (cell && cell.s) || {};
      if (c >= c1 && c <= c2) {
        if (tb) { ctx.fillStyle = xlInk(x, XL_TSTYLES[tb.st][1]); if (tb.head && r === tb.r1) ctx.fillRect(xx - 1, y + h - 2, w + 1, 1.5); if (r === tb.r2) ctx.fillRect(xx - 1, y + h - 1, w + 1, 1); if (tb.total && r === tb.r2) ctx.fillRect(xx - 1, y - 1, w + 1, 1); }
        if (s.bd) { const b = s.bd, line = (k, lx, ly, lw, lh) => { if (!k) return; if (k === 3) { ctx.fillRect(lx - (lw === 1 ? 1 : 0), ly - (lh === 1 ? 1 : 0), lw, lh); ctx.fillRect(lx + (lw === 1 ? 1 : 0), ly + (lh === 1 ? 1 : 0), lw, lh); } else if (k === 2) ctx.fillRect(lx - (lw === 1 ? 0.5 : 0), ly - (lh === 1 ? 0.5 : 0), lw === 1 ? 2 : lw, lh === 1 ? 2 : lh); else ctx.fillRect(lx, ly, lw, lh); }; ctx.fillStyle = col.text; line(b.t, xx - 1, y - 1, w + 1, 1); line(b.b, xx - 1, y + h - 1, w + 1, 1); line(b.l, xx - 1, y - 1, 1, h + 1); line(b.r, xx + w - 1, y - 1, 1, h + 1); }
        if (cell && cell.cm) { ctx.fillStyle = col.amber; ctx.beginPath(); ctx.moveTo(xx + w - 1 - 7 * z, y); ctx.lineTo(xx + w - 1, y); ctx.lineTo(xx + w - 1, y + 7 * z); ctx.fill(); }
      }
      const filt = sh.filter && r === sh.filter.r1 && c >= sh.filter.c1 && c <= sh.filter.c2;
      if (filt && c >= c1 && c <= c2) xlPaintFilter(x, ctx, xx, y, w, h, !!(sh.filter.off[c] && sh.filter.off[c].length));
      if (!cell) continue;
      const val = xlVal(x.wb, si, r, c);
      if (s.chk && typeof val === 'boolean' && !x.showF) { if (c >= c1 && c <= c2) xlPaintCheck(x, ctx, xx + w / 2, y + h / 2, val, r, c); continue; }
      const [text, nat, kind] = xlShown(x, si, r, c, cell); if (!text) continue;
      const bold = !!s.b || (tb && ((tb.head && r === tb.r1) || (tb.total && r === tb.r2))), font = xlFont(x, s, bold), al = s.al || nat, num = kind === 'num', avail = w - 2 * pad - (filt ? 15 * z : 0);
      ctx.font = font; ctx.fillStyle = s.c ? xlInk(x, s.c) : kind === 'err' ? col.danger : col.text;
      if (s.wrap && !num) {
        if (c < c1 || c > c2) continue; const lines = xlWrapLines(x, ctx, font, text, avail), lh = fs * 1.32, th = lines.length * lh, va = s.va || 'mid', ty = va === 'top' ? y + 3 * z : va === 'bottom' ? y + h - th - 3 * z : y + (h - th) / 2;
        ctx.save(); ctx.beginPath(); ctx.rect(xx, y, w - 1, h - 1); ctx.clip(); ctx.textAlign = al; lines.forEach((ln, i) => ctx.fillText(ln, al === 'right' ? xx + w - pad : al === 'center' ? xx + w / 2 : xx + pad, ty + lh * (i + 0.5))); ctx.restore(); continue;
      }
      let tw = xlTextW(x, ctx, font, text, num), shown = text, right = xx + w, left = xx;
      if (tw > avail) {
        if (num) { shown = '#'.repeat(Math.max(1, Math.floor(avail / xlChW(x, ctx, font, '#')))); tw = xlChW(x, ctx, font, shown); }
        else if (al === 'left' && !filt) { let n = c + 1; while (n <= gc2 && !(cx[n + 1] > cx[n] && (xlFull(x, si, r, n) || (sh.filter && r === sh.filter.r1 && xlIn(sh.filter, r, n))))) n++; right = cx[n] + ox; }
        else if (al === 'right' && !filt) { let n = c - 1; while (n >= gc1 && !(cx[n + 1] > cx[n] && (xlFull(x, si, r, n) || (sh.filter && r === sh.filter.r1 && xlIn(sh.filter, r, n))))) n--; left = cx[n + 1] + ox; }   /* a destra, il testo lungo esce dall'altra parte */
      }
      if (right <= cx[c1] + ox && (c < c1)) continue; if (c > c2 && left >= cx[c2 + 1] + ox) continue;
      const ty = (s.va === 'top' ? y + fs * 0.5 + 4 * z : s.va === 'bottom' ? y + h - fs * 0.5 - 4 * z : y + h / 2) + 0.5, tx = al === 'right' ? xx + w - pad - (filt ? 15 * z : 0) : al === 'center' ? xx + (w + tw) / 2 - (filt ? 7 * z : 0) : xx + pad + tw;
      const clip = tw > avail; if (clip) { ctx.save(); ctx.beginPath(); const l0 = left < xx ? left + pad / 2 : xx + 1; ctx.rect(l0, y, right - l0 - 1 - (right === xx + w ? (filt ? 15 * z : 0) : pad / 2), h); ctx.clip(); }
      xlTextDraw(x, ctx, font, shown, tx, ty, num && shown === text);
      if (s.u || s.st) { const ly = Math.round(ty + (s.st ? 0 : fs * 0.52)) + 0.5; ctx.fillRect(tx - tw, ly, tw, 1); }
      if (xlStale(x.wb, si, r, c) && !x.showF) { ctx.strokeStyle = col.amber; ctx.lineWidth = 1.5; ctx.setLineDash([2, 2.5]); ctx.beginPath(); ctx.moveTo(tx - tw, Math.round(ty + fs * 0.6) + 0.5); ctx.lineTo(tx, Math.round(ty + fs * 0.6) + 0.5); ctx.stroke(); ctx.setLineDash([]); }
      if (clip) ctx.restore();
    }
  }
}
/* il bottone del filtro, nell'intestazione di una colonna filtrabile: acceso quando la colonna nasconde qualcosa */
function xlPaintFilter(x, ctx, xx, y, w, h, on) {
  const z = x.z, s = 14 * z, bx = xx + w - s - 4 * z, by = y + (h - s) / 2, col = x.col;
  if (on) { ctx.fillStyle = col.accent; ctx.beginPath(); ctx.roundRect(bx, by, s, s, 4 * z); ctx.fill(); }
  ctx.strokeStyle = on ? col.sheet : col.muted; ctx.lineWidth = 1.4 * z; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath();
  if (on) { ctx.moveTo(bx + 3.5 * z, by + 4.6 * z); ctx.lineTo(bx + s - 3.5 * z, by + 4.6 * z); ctx.moveTo(bx + 5 * z, by + 7 * z); ctx.lineTo(bx + s - 5 * z, by + 7 * z); ctx.moveTo(bx + 6.3 * z, by + 9.4 * z); ctx.lineTo(bx + s - 6.3 * z, by + 9.4 * z); }
  else { ctx.moveTo(bx + 4.2 * z, by + 5.8 * z); ctx.lineTo(bx + s / 2, by + 8.8 * z); ctx.lineTo(bx + s - 4.2 * z, by + 5.8 * z); }
  ctx.stroke();
}
/* una casella di controllo: quando cambia, la spunta si disegna in un attimo */
function xlPaintCheck(x, ctx, mx, my, on, r, c) {
  const z = x.z, s = 15 * z, col = x.col, a = x.pop && x.pop.r === r && x.pop.c === c ? clamp((x.now - x.pop.t0) / (170 * SLOW), 0, 1) : 1, k = 1 - (1 - a) ** 3;
  ctx.beginPath(); ctx.roundRect(mx - s / 2, my - s / 2, s, s, 4.5 * z);
  if (on) { ctx.globalAlpha = 0.25 + 0.75 * k; ctx.fillStyle = col.accent; ctx.fill(); ctx.globalAlpha = 1; ctx.strokeStyle = col.sheet; ctx.lineWidth = 1.9 * z; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.beginPath(); const p = [[-3.6, 0.2], [-1.1, 2.8], [3.8, -3]], q = Math.min(1, k * 2), t = Math.max(0, k * 2 - 1); ctx.moveTo(mx + p[0][0] * z, my + p[0][1] * z); ctx.lineTo(mx + (p[0][0] + (p[1][0] - p[0][0]) * q) * z, my + (p[0][1] + (p[1][1] - p[0][1]) * q) * z); if (t > 0) ctx.lineTo(mx + (p[1][0] + (p[2][0] - p[1][0]) * t) * z, my + (p[1][1] + (p[2][1] - p[1][1]) * t) * z); ctx.stroke(); }
  else { ctx.strokeStyle = col.strong; ctx.lineWidth = 1.5 * z; ctx.stroke(); }
}
/* le intestazioni: lettere e numeri, senza fondo; quelle della selezione prendono il colore d'accento */
function xlPaintHeads(x, ctx, sh) {
  const col = x.col, z = x.z, hw = x.hw, hh = x.hh, a = xlNorm(x.sel), fs = Math.round(11.5 * z * 2) / 2, on = `600 ${fs}px ${x.fam}`, off = `400 ${fs}px ${x.fam}`;
  ctx.fillStyle = col.sheet; ctx.fillRect(0, 0, x.W, hh); ctx.fillRect(0, 0, hw, x.H); ctx.textAlign = 'center';
  for (const [x0, x1, ox, g1, g2] of xlSpansX(x)) {
    ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, hh); ctx.clip();
    for (let c = Math.max(g1, xlFind(x.cx, x0 - ox)), e = Math.min(g2, xlFind(x.cx, x1 - ox - 1)); c <= e; c++) {
      const w = x.cx[c + 1] - x.cx[c], xx = x.cx[c] + ox; if (!w) { if (c > 0) { ctx.fillStyle = col.strong; ctx.fillRect(xx - 2, hh * 0.25, 3, hh * 0.5); } continue; }
      const sel = c >= a.c1 && c <= a.c2; ctx.font = sel ? on : off; ctx.fillStyle = sel ? col.accent : col.muted; ctx.fillText(xlCol(c), xx + w / 2 - 0.5, hh / 2 + 0.5);
      ctx.fillStyle = col.border; ctx.fillRect(xx + w - 1, hh * 0.3, 1, hh * 0.4);
    }
    ctx.restore();
  }
  for (const [y0, y1, oy, g1, g2] of xlSpansY(x)) {
    ctx.save(); ctx.beginPath(); ctx.rect(0, y0, hw, y1 - y0); ctx.clip();
    for (let r = Math.max(g1, xlFind(x.ry, y0 - oy)), e = Math.min(g2, xlFind(x.ry, y1 - oy - 1)); r <= e; r++) {
      const h = x.ry[r + 1] - x.ry[r], y = x.ry[r] + oy; if (!h) { if (r > 0 && x.ry[r] > x.ry[r - 1]) { ctx.fillStyle = x.hid.has(r) ? col.blue : col.strong; ctx.fillRect(hw * 0.3, y - 2, hw * 0.4, 3); } continue; }
      const sel = r >= a.r1 && r <= a.r2; ctx.font = sel ? on : off; ctx.fillStyle = sel ? col.accent : x.hid.size && sh.filter && r > sh.filter.r1 && r <= sh.filter.r2 ? col.blue : col.muted; ctx.fillText(String(r + 1), hw / 2 - 0.5, y + h / 2);
    }
    ctx.restore();
  }
  ctx.fillStyle = col.border; ctx.fillRect(0, hh - 1, x.W, 1); ctx.fillRect(hw - 1, 0, 1, x.H);
  ctx.fillStyle = col.sheet; ctx.fillRect(0, 0, hw - 1, hh - 1); ctx.fillStyle = col.strong; ctx.beginPath(); ctx.moveTo(hw - 6 * z, hh - 14 * z); ctx.lineTo(hw - 6 * z, hh - 6 * z); ctx.lineTo(hw - 14 * z, hh - 6 * z); ctx.fill();
}

/* ——— la tela dei segni ———
   x.cv sono otto numeri che inseguono il loro bersaglio (chaser): la selezione e la cella attiva, in misure del foglio */
function xlMarks(x) {
  if (!x.W) return; const ctx = x.mtx, col = x.col, v = x.cvv, W = x.W, H = x.H, sh = xlSh(x), si = x.wb.active, now = x.now = performance.now(), z = x.z, ed = x.ed;
  ctx.setTransform(x.dpr, 0, 0, x.dpr, 0, 0); ctx.clearRect(0, 0, W, H); if (!v) return;
  const single = xlNorm(x.sel), one = single.r1 === single.r2 && single.c1 === single.c2, quiet = !!ed && ed.si === si;
  x.flash = x.flash.filter((f) => now - f.t0 < 720 * SLOW);
  const rect = (r1, c1, r2, c2) => [x.cx[c1], x.ry[r1], x.cx[c2 + 1], x.ry[r2 + 1]];
  for (const [y0, y1, oy] of xlSpansY(x)) for (const [x0, x1, ox] of xlSpansX(x)) {
    if (x1 <= x0 || y1 <= y0) continue;
    ctx.save(); ctx.beginPath(); ctx.rect(x0 - 1, y0 - 1, x1 - x0 + 1, y1 - y0 + 1); ctx.clip(); ctx.translate(ox, oy);
    /* ciò che ha trovato la ricerca */
    if (x.find && x.find.hits.length) { ctx.fillStyle = col.amber; x.find.hits.forEach(([r, c], i) => { const [a, b, c2, d] = rect(r, c, r, c); ctx.globalAlpha = i === x.find.i ? 0.42 : 0.2; ctx.fillRect(a - 1, b - 1, c2 - a + 1, d - b + 1); }); ctx.globalAlpha = 1; }
    /* le celle che il ricalcolo ha cambiato: un lampo che si spegne */
    for (const f of x.flash) { if (f.si !== si) continue; const t = clamp((now - f.t0) / (720 * SLOW), 0, 1), [a, b, c2, d] = rect(f.r, f.c, f.r2 === undefined ? f.r : f.r2, f.c2 === undefined ? f.c : f.c2); ctx.globalAlpha = 0.34 * (1 - t) ** 2; ctx.fillStyle = col.accent; ctx.fillRect(a - 1, b - 1, c2 - a + 1, d - b + 1); } ctx.globalAlpha = 1;
    /* la selezione: un velo, e la cella attiva resta scoperta */
    if (!quiet) {
      if (!one) { ctx.globalAlpha = col.dark ? 0.16 : 0.09; ctx.fillStyle = col.accent; ctx.fillRect(v[0] - 1, v[1] - 1, v[2] - v[0] + 1, v[3] - v[1] + 1); ctx.globalAlpha = 1; ctx.clearRect(v[4], v[5], v[6] - v[4] - 1, v[7] - v[5] - 1); }
      ctx.strokeStyle = col.accent; ctx.lineWidth = 2; ctx.beginPath(); ctx.roundRect(v[0], v[1], v[2] - v[0] - 1, v[3] - v[1] - 1, 2.5); ctx.stroke();
      if (!x.sel.whole && x.mode === 'modifica' && !x.drag) { ctx.fillStyle = col.sheet; ctx.fillRect(v[2] - 5.5, v[3] - 5.5, 9, 9); ctx.fillStyle = col.accent; ctx.beginPath(); ctx.roundRect(v[2] - 4, v[3] - 4, 6, 6, 1.5); ctx.fill(); }
    }
    /* i riferimenti della formula che si sta scrivendo, ognuno col colore che ha nel testo */
    if (ed) for (const q of ed.refs) { if (q.si !== si) continue; const [a, b, c2, d] = rect(q.r1, q.c1, q.r2, q.c2), cc = col.refs[q.ci]; ctx.globalAlpha = col.dark ? 0.16 : 0.09; ctx.fillStyle = cc; ctx.fillRect(a, b, c2 - a - 1, d - b - 1); ctx.globalAlpha = 1; ctx.strokeStyle = cc; ctx.lineWidth = 2; if (ed.pick && ed.pick.a + 0 === q.a) ctx.setLineDash([5, 3]); ctx.beginPath(); ctx.roundRect(a, b, c2 - a - 1, d - b - 1, 2.5); ctx.stroke(); ctx.setLineDash([]); }
    /* le formiche: ciò che è stato copiato o tagliato */
    if (x.clip && x.clip.si === si) { const q = x.clip.a, [a, b, c2, d] = rect(q.r1, q.c1, q.r2, q.c2); ctx.strokeStyle = col.sheet; ctx.lineWidth = 2; ctx.strokeRect(a, b, c2 - a - 1, d - b - 1); ctx.strokeStyle = col.accent; ctx.setLineDash([5, 4]); ctx.lineDashOffset = reduced() ? 0 : -(now / (42 * SLOW)) % 9; ctx.strokeRect(a, b, c2 - a - 1, d - b - 1); ctx.setLineDash([]); ctx.lineDashOffset = 0; }
    /* dove arriverà il riempimento, o il pennello del formato */
    if (x.drag && x.drag.fill) { const q = x.drag.fill, [a, b, c2, d] = rect(q.r1, q.c1, q.r2, q.c2); ctx.strokeStyle = col.accent; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.roundRect(a, b, c2 - a - 1, d - b - 1, 2.5); ctx.stroke(); ctx.setLineDash([]); }
    ctx.restore();
  }
  /* le intestazioni della selezione: una fascia e un filo, che corrono con lei */
  if (sh.heads) {
    for (const [x0, x1, ox] of xlSpansX(x)) { ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, x.hh); ctx.clip(); ctx.fillStyle = col.accent; ctx.globalAlpha = col.dark ? 0.2 : 0.1; ctx.beginPath(); ctx.roundRect(v[0] + ox, 3, v[2] - v[0] - 1, x.hh - 4, [5, 5, 0, 0]); ctx.fill(); ctx.globalAlpha = 1; ctx.fillRect(v[0] + ox, x.hh - 2, v[2] - v[0] - 1, 2); ctx.restore(); }
    for (const [y0, y1, oy] of xlSpansY(x)) { ctx.save(); ctx.beginPath(); ctx.rect(0, y0, x.hw, y1 - y0); ctx.clip(); ctx.fillStyle = col.accent; ctx.globalAlpha = col.dark ? 0.2 : 0.1; ctx.beginPath(); ctx.roundRect(3, v[1] + oy, x.hw - 4, v[3] - v[1] - 1, [5, 0, 0, 5]); ctx.fill(); ctx.globalAlpha = 1; ctx.fillRect(x.hw - 2, v[1] + oy, 2, v[3] - v[1] - 1); ctx.restore(); }
  }
  /* la guida mentre si allarga una colonna o una riga */
  if (x.drag && x.drag.guide !== undefined) { ctx.fillStyle = col.accent; if (x.drag.kind === 'colb') ctx.fillRect(x.drag.guide - 1, 0, 1.5, H); else ctx.fillRect(0, x.drag.guide - 1, W, 1.5); }
  /* le righe che un ordinamento sta spostando: scivolano da dov'erano a dove vanno */
  if (x.slide) {
    const q = x.slide, d = x.dpr;
    for (const [y0, y1, oy] of xlSpansY(x)) for (const [x0, x1, ox] of xlSpansX(x)) {
      const a = Math.max(x0, x.cx[q.c1] + ox), b = Math.min(x1, x.cx[q.c2 + 1] + ox); if (b <= a || y1 <= y0) continue;
      ctx.save(); ctx.beginPath(); ctx.rect(a, y0, b - a, y1 - y0); ctx.clip(); ctx.fillStyle = col.sheet; ctx.fillRect(a, Math.max(y0, x.ry[q.r1] + oy), b - a, x.ry[q.r2 + 1] - x.ry[q.r1]);
      for (const [rn, ro] of q.rows) { const h = x.ry[rn + 1] - x.ry[rn], yn = x.ry[rn] + oy, yo = x.ry[ro] + oy, y = yo + (yn - yo) * q.v; if (!h || yn + h < y0 || yn > y1) continue; ctx.drawImage(q.img, a * d, yn * d, (b - a) * d, h * d, a, y, b - a, h); }
      ctx.restore();
    }
  }
}
/* ridisegna al prossimo fotogramma, una volta sola */
function xlAsk(x) { if (x.dirty || !x.on) return; x.dirty = requestAnimationFrame(() => { x.dirty = 0; x.now = performance.now(); xlDraw(x); xlMarks(x); if (xlBusy(x)) xlLoop(x); }); }
const xlBusy = (x) => x.flash.length > 0 || (!!x.clip && !reduced()) || !!x.pop;
/* finché qualcosa si muove da solo (le formiche, un lampo), la tela dei segni si ridisegna */
function xlLoop(x) {
  if (x.raf || !x.on) return;
  x.raf = requestAnimationFrame((now) => { x.raf = 0; x.now = now; if (x.pop) { if (now - x.pop.t0 > 180 * SLOW) x.pop = null; xlDraw(x); } xlMarks(x); if (xlBusy(x)) xlLoop(x); });
}
function xlFlash(x, list) { if (reduced() || !list.length) return; const t0 = performance.now(); for (const f of list.slice(0, 60)) x.flash.push(Array.isArray(f) ? { si: f[0], r: xlKR(f[1]), c: xlKC(f[1]), t0 } : { ...f, t0 }); xlLoop(x); }
/* il bersaglio dei segni: la selezione e la cella attiva */
function xlGoal(x, snap) { const a = xlNorm(x.sel), s = x.sel; x.chase.set([x.cx[a.c1], x.ry[a.r1], x.cx[a.c2 + 1], x.ry[a.r2 + 1], x.cx[s.ac], x.ry[s.ar], x.cx[s.ac + 1], x.ry[s.ar + 1]], snap); }
