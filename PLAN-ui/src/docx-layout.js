/* ——— il documento di testo (versione 31): l'impaginazione ———
   Nel prodotto impagina il motore di WordCraft dentro il worker (wordcraft-layout): restituisce le pagine, le righe con i
   loro pezzi e la posizione di ogni carattere, e Fub ci disegna sopra. Qui la stessa cosa in JS, con le stesse regole di
   Word: righe spezzate fra le parole, paragrafi che si dividono fra due pagine (niente righe sole in cima o in fondo),
   titoli che restano col paragrafo che segue, colonne, note a piè di pagina che si prendono il loro spazio in fondo alla
   pagina del richiamo, oggetti ancorati col testo che gira attorno, tabelle con la riga d'intestazione che si ripete.
   Le misure sono in punti; le larghezze vengono dal carattere vero, misurato una volta e poi ricordato. */

let dxCtx0 = null, dxFaceNow = '';
const dxCtx = () => dxCtx0 || (dxCtx0 = document.createElement('canvas').getContext('2d'));
/* l'altezza naturale delle righe di ogni carattere (salita e discesa, in em): Word la prende dalle metriche del file del
   carattere, e i gemelli metrici hanno le stesse dell'originale */
const DX_FM = { Cambria: [0.95, 0.222], Calibri: [0.952, 0.269], 'Times New Roman': [0.891, 0.216], Arial: [0.905, 0.212], 'Courier New': [0.833, 0.3], Newsreader: [0.98, 0.3], 'Hanken Grotesk': [0.96, 0.29], 'IBM Plex Mono': [1.025, 0.275] };
const dxFM = (f) => DX_FM[f] || [0.92, 0.26];
const DX_TAB = 36, DX_COLGAP = 24, DX_PAD = 5.4, DX_CPAD = 2.5, DX_WRAP = 9, DX_HF = 36;
const dxSize = (d) => { const p = DX_PAPER.find((x) => x[0] === d.paper) || DX_PAPER[0]; return d.land ? [p[3], p[2]] : [p[2], p[3]]; };
const dxMarg = (d) => (DX_MARGINS.find((x) => x[0] === d.marg) || DX_MARGINS[0]).slice(2, 6);   /* sopra, sotto, sinistra, destra */
const dxPaged = (d) => d.mode !== 'scrittura';
const dxStack = (f) => dxFontRow(f)[1];
const dxFace = (e) => `${e.i ? 'italic ' : ''}${e.w} 100px ${dxStack(e.f)}`;
const dxFont = (e, z) => `${e.i ? 'italic ' : ''}${e.w} ${+z.toFixed(3)}px ${dxStack(e.f)}`;
const dxCaps = (s) => { const u = s.toLocaleUpperCase('it'); return u.length === s.length ? u : s; };
/* la larghezza di un testo: si misura a 100 px e si scala, così non pesano gli arrotondamenti dei corpi piccoli */
const dxMW = new Map();
function dxW(face, t, z) {
  const k = `${face}\u0001${t}`; let w = dxMW.get(k);
  if (w === undefined) { const c = dxCtx(); if (dxFaceNow !== face) { c.font = face; dxFaceNow = face; } w = c.measureText(t).width; if (dxMW.size > 80000) dxMW.clear(); dxMW.set(k, w); }
  return (w * z) / 100;
}

/* ——— le proprietà di un paragrafo, risolte ——— */
function dxParSet(d, par) {
  const st = dxStyle(d, par.st), lv = par.list ? par.list.lv || 0 : 0, me = dxEff(d, par, par.runs[par.runs.length - 1]), fm = dxFM(me.f), ls = par.ls || st.ls || 1;
  return {
    st, al: par.al || st.al || 'left', ls, sb: par.sb ?? st.sb ?? 0, sa: par.sa ?? st.sa ?? 0, keep: !!st.keep, bar: !!st.bar, lvl: st.lvl || 0, shd: par.shd || '',
    indL: (st.ind || 0) + (par.ind || 0) * 36 + (par.list ? 36 + lv * 36 : 0), indR: 0, me, mA: me.z * fm[0], mD: me.z * fm[1], lh0: me.z * (fm[0] + fm[1]) * ls,
  };
}
/* il segno di un elenco: puntini diversi per livello, numeri, lettere e romani che ricominciano quando l'elenco si interrompe */
function dxMarker(d, ps, par, cnt) {
  if (!par.list) { for (const k in cnt) delete cnt[k]; return null; }
  const lv = par.list.lv || 0; let t;
  if (par.list.t === 'ol') { cnt[lv] = (cnt[lv] || 0) + 1; for (const k in cnt) if (+k > lv) delete cnt[k]; const n = cnt[lv]; t = lv % 3 === 0 ? `${n}.` : lv % 3 === 1 ? `${String.fromCharCode(96 + ((n - 1) % 26) + 1)}.` : `${dxRoman(n)}.`; }
  else t = ['•', '◦', '▪'][lv % 3];
  const e = { ...ps.me, b: false, i: false, w: 400, u: false }, face = dxFace(e);
  return { t, e, face, z: e.z, w: dxW(face, t, e.z) };
}

/* ——— i gettoni: parole, spazi, tabulazioni, a capo e atomi (note, oggetti, campi) ———
   `glue` dice che fra un gettone e il precedente non si può andare a capo (una parola fatta di pezzi con vestiti diversi,
   il numero di una nota attaccato alla parola) */
function dxToks(d, L, par) {
  const toks = []; let o = 0, glue = false;
  for (const r of par.runs) {
    const n = r.t.length;
    if (L.look && r.rev && r.rev.k === 'del') { o += n; continue; }
    const e = dxEff(d, par, r);
    if (r.a) { const t = dxAtomTok(d, L, r, e); t.o0 = o; t.o1 = o + 1; t.r = r; t.glue = glue || !!t.float; if (!t.float) glue = true; toks.push(t); o += 1; continue; }
    const z = e.sub || e.sup ? e.z * 0.65 : e.z, rise = e.sup ? -e.z * 0.34 : e.sub ? e.z * 0.14 : 0, face = dxFace(e), re = /[^ \t\n]+| +|\t|\n/g;
    for (let m = re.exec(r.t); m; m = re.exec(r.t)) {
      const s = m[0], k = s[0] === ' ' ? 'sp' : s === '\t' ? 'tab' : s === '\n' ? 'br' : 'w', t = e.caps ? dxCaps(s) : s;
      toks.push({ k, t, e, z, rise, face, r, w: k === 'w' || k === 'sp' ? dxW(face, t, z) : 0, o0: o + m.index, o1: o + m.index + s.length, glue: k === 'w' && glue });
      glue = k === 'w';
    }
    o += n;
  }
  return toks;
}
function dxAtomTok(d, L, r, e) {
  if (r.a === 'fn' || r.a === 'en') {
    const n = (r.a === 'fn' ? L.notes.fn : L.notes.en).get(r.id) || 0, t = r.a === 'fn' ? String(n) : dxRoman(n), z = e.z * 0.65, face = dxFace(e);
    return { k: 'atom', a: r.a, id: r.id, t, e, z, face, rise: -e.z * 0.34, w: dxW(face, t, z) + 0.8 };
  }
  if (r.a === 'obj') {
    const ob = d.objs[r.id];
    if (!ob || ob.wrap !== 'inline') return { k: 'atom', a: 'obj', id: r.id, e, w: 0, float: true };
    if (ob.k === 'eq') { const q = dxEqLay(ob.src, e.z); return { k: 'atom', a: 'obj', id: r.id, e, w: q.w, asc: q.asc, desc: q.desc, eq: q }; }
    return { k: 'atom', a: 'obj', id: r.id, e, w: ob.w, asc: ob.h, desc: 0 };
  }
  if (r.a === 'pg') { const face = dxFace(e); return { k: 'atom', a: 'pg', e, z: e.z, face, t: '0', w: dxW(face, '00', e.z) }; }
  return { k: 'atom', a: r.a, id: r.id, e, w: 0, float: true };
}

/* ——— una riga: dal gettone i, quanto entra in `room` punti ———
   Gli spazi dopo una parola restano appesi alla riga e non contano; una parola più lunga della riga si spezza fra le lettere.
   `x0` è la distanza dal bordo del paragrafo, per le tabulazioni (una fermata ogni 36 punti, come in Word) */
function dxSplitBox(toks, j, k, room) {
  let x = 0;
  for (let q = j; q < k; q++) {
    const t = toks[q];
    if (x + t.w <= room + 0.01) { x += t.w; continue; }
    if (t.k !== 'w' || t.t.length < 2) { if (q > j) t.glue = false; return; }
    if (q > j && x + dxW(t.face, t.t[0], t.z) > room) { t.glue = false; return; }
    let c = 1; while (c < t.t.length - 1 && x + dxW(t.face, t.t.slice(0, c + 1), t.z) <= room) c++;
    const a = { ...t, t: t.t.slice(0, c), o1: t.o0 + c, w: dxW(t.face, t.t.slice(0, c), t.z) }, b = { ...t, t: t.t.slice(c), o0: t.o0 + c, w: dxW(t.face, t.t.slice(c), t.z), glue: false };
    toks.splice(q, 1, a, b); return;
  }
}
function dxTake(toks, i, room, x0 = 0) {
  const items = []; let x = 0, j = i, br = false;
  const box = (from) => { let k = from, w = 0; do { w += toks[k].w; k++; } while (k < toks.length && toks[k].glue && (toks[k].k === 'w' || toks[k].k === 'atom')); return [k, w]; };
  while (j < toks.length) {
    const t = toks[j], solid = items.some(([q]) => q.k !== 'sp');
    if (t.k === 'br') { items.push([t, x, 0]); j++; br = true; break; }
    if (t.k === 'sp') { items.push([t, x, t.w]); x += t.w; j++; continue; }
    if (t.k === 'tab') { const at = x0 + x, w = Math.max(1.5, (Math.floor(at / DX_TAB + 1e-6) + 1) * DX_TAB - at); if (x + w > room + 0.01 && solid) break; items.push([t, x, w]); x += w; j++; continue; }
    let [k, bw] = box(j);
    if (x + bw > room + 0.01) { if (solid) break; dxSplitBox(toks, j, k, room - x); [k, bw] = box(j); }
    for (; j < k; j++) { items.push([toks[j], x, toks[j].w]); x += toks[j].w; }
  }
  let wFit = x; for (let q = items.length - 1; q >= 0 && (items[q][0].k === 'sp' || items[q][0].k === 'br'); q--) wFit = items[q][1];
  return { items, j, w: x, wFit, br };
}
/* la riga vera, al suo posto: altezza dal carattere più grande, interlinea, allineamento, giustificazione */
function dxMkLine(tk, s, p, ps, x0, room, y, last, plen, prevO1, first) {
  let tA = 0, tD = 0, oA = 0, oD = 0;
  for (const [t] of tk.items) {
    if (t.k === 'atom' && t.a === 'obj') { if (!t.float) { oA = Math.max(oA, t.asc || 0); oD = Math.max(oD, t.desc || 0); } continue; }
    const fm = dxFM(t.e.f); tA = Math.max(tA, t.e.z * fm[0]); tD = Math.max(tD, t.e.z * fm[1]);
  }
  if (!tA) { tA = ps.mA; tD = ps.mD; }
  const asc = Math.max(tA, oA), desc = Math.max(tD, oD), h = (tA + tD) * ps.ls + Math.max(0, asc + desc - tA - tD);
  const end = last || tk.br, extra = room - tk.wFit; let off = 0, gap = 0;
  const solid = tk.items.reduce((n, [t], i) => (t.k !== 'sp' && t.k !== 'br' ? i : n), -1);
  if (ps.al === 'center') off = extra / 2; else if (ps.al === 'right') off = extra;
  else if (ps.al === 'justify' && !end && extra > 0) { const n = tk.items.filter(([t], i) => t.k === 'sp' && i < solid).length; if (n) gap = extra / n; }
  let shift = 0;
  const frags = tk.items.map(([t, x, w], i) => {
    const g = t.k === 'sp' && i < solid ? gap : 0, f = { k: t.k, x: x0 + off + x + shift, w: w + g, t: t.t, face: t.face, z: t.z, e: t.e, rise: t.rise || 0, o0: t.o0, o1: t.o1, r: t.r, a: t.a, id: t.id, eq: t.eq, float: t.float, asc: t.asc };
    shift += g; return f;
  });
  const o0 = first ? 0 : tk.items.length ? tk.items[0][0].o0 : prevO1, o1 = last ? plen : tk.items.length ? tk.items[tk.items.length - 1][0].o1 : o0;
  return { s, p, o0, o1, x: x0, room, off: Math.max(0, off), y, h, asc, desc, tA, tD, base: y + h - desc, frags, end: !!last, br: tk.br, wFit: tk.wFit };
}
const dxShift = (l, dx, dy) => ({ ...l, x: l.x + dx, y: l.y + dy, base: l.base + dy, frags: l.frags.map((f) => ({ ...f, x: f.x + dx })), mark: l.mark && { ...l.mark, x: l.mark.x + dx }, lead: l.lead && { ...l.lead, x: l.lead.x + dx }, bar: l.bar });

/* ——— una storia senza pagine: una cella, una casella di testo, una nota, l'intestazione ———
   Le righe sono relative all'angolo in alto a sinistra; chi la mette nella pagina le sposta */
function dxStoryLay(d, L, s, w, o = {}) {
  const lines = [], cnt = {}; let y = 0;
  (d.S[s] || []).forEach((par, p) => {
    if (par.k !== 'p') return;
    const ps = dxParSet(d, par), toks = dxToks(d, L, par), mark = dxMarker(d, ps, par, cnt), plen = dxPLen(par), lead = p === 0 ? o.lead : null;
    if (p > 0) y += ps.sb;
    let i = 0, prev = 0;
    for (let k = 0; k < 4000; k++) {
      const li = ps.indL + (lead && k === 0 ? lead.w : 0), room = Math.max(10, w - li - ps.indR), tk = dxTake(toks, i, room, li - ps.indL);
      i = tk.j; const last = i >= toks.length && !tk.br, ln = dxMkLine(tk, s, p, ps, li, room, y, last, plen, prev, k === 0);
      if (k === 0 && mark) ln.mark = { ...mark, x: li - 18 };
      if (k === 0 && lead) ln.lead = { ...lead, x: li - lead.w };
      if (ps.bar) ln.bar = ps.indL;
      lines.push(ln); y += ln.h; prev = ln.o1;
      if (last) break;
    }
    y += ps.sa;
  });
  return { lines, h: y };
}

/* ——— le equazioni: un piccolo impaginatore di UnicodeMath ———
   Lettere in corsivo, numeri e simboli diritti, pedici e apici, la sommatoria con i limiti sotto e sopra, la frazione
   (numeratore e denominatore impilati sulla linea, che sta sull'asse della formula: un pezzo `bar`, non un testo) */
const DX_EQS = { '\\sum': '∑', '\\int': '∫', '\\pi': 'π', '\\cdot': '·', '\\times': '×', '\\le': '≤', '\\ge': '≥', '\\infty': '∞', '\\alpha': 'α', '\\beta': 'β', '\\Delta': 'Δ', '\\sqrt': '√', '\\pm': '±', '\\ne': '≠' };
function dxEqLay(src, z) {
  const items = [], stack = dxStack('Cambria'), face = (it) => `${it ? 'italic ' : ''}400 100px ${stack}`, strip = (v) => (v || '').replace(/^\{|\}$/g, '');
  const tok = src.match(/\\[a-zA-Z]+|\d+(?: \d{3})*(?:[.,]\d+)?|[A-Za-z]|[_^]|\{[^}]*\}|\S/g) || [];
  let x = 0, asc = z * 0.82, desc = z * 0.26;
  const put = (t, it, zz, dy) => { const f = face(it), w = dxW(f, t, zz); items.push({ t, x, y: dy, z: zz, face: f }); x += w; return w; };
  for (let i = 0; i < tok.length; i++) {
    let t = tok[i];
    if (t === '_' || t === '^') { i++; continue; }
    if (t === '\\sum' || t === '\\int') {
      const zz = z * 1.4, x0 = x, w = put(DX_EQS[t], false, zz, z * 0.12); let lo = '', hi = '';
      while (tok[i + 1] === '_' || tok[i + 1] === '^') { if (tok[i + 1] === '_') lo = strip(tok[i + 2]); else hi = strip(tok[i + 2]); i += 2; }
      if (lo) { const zl = z * 0.68, f = face(/^[A-Za-z]$/.test(lo)), wl = dxW(f, lo, zl); items.push({ t: lo, x: x0 + (w - wl) / 2, y: z * 1.02, z: zl, face: f }); desc = Math.max(desc, z * 1.22); }
      if (hi) { const zl = z * 0.68, f = face(/^[A-Za-z]$/.test(hi)), wl = dxW(f, hi, zl); items.push({ t: hi, x: x0 + (w - wl) / 2, y: -z * 1.12, z: zl, face: f }); asc = Math.max(asc, z * 1.4); }
      asc = Math.max(asc, z * 1.08); desc = Math.max(desc, z * 0.42); x += z * 0.16; continue;
    }
    if (t === '\\frac') {
      const num = strip(tok[i + 1]), den = strip(tok[i + 2]), zl = z * 0.72; i += 2;
      const fn = face(/^[A-Za-z]+$/.test(num)), fd = face(/^[A-Za-z]+$/.test(den)), wn = dxW(fn, num, zl), wd = dxW(fd, den, zl), w = Math.max(wn, wd) + z * 0.24;
      x += z * 0.08;
      items.push({ t: num, x: x + (w - wn) / 2, y: -z * 0.44, z: zl, face: fn }, { t: den, x: x + (w - wd) / 2, y: z * 0.34, z: zl, face: fd }, { bar: true, x, y: -z * 0.3, w, h: Math.max(0.4, z * 0.055) });
      x += w + z * 0.08; asc = Math.max(asc, z * 1.0); desc = Math.max(desc, z * 0.52); continue;
    }
    if (DX_EQS[t]) t = DX_EQS[t];
    if (/^[=+\-−×·<>≤≥±≠]$/.test(t)) { x += z * 0.24; put(t === '-' ? '−' : t, false, z, 0); x += z * 0.24; continue; }
    put(/^\d/.test(t) ? t.replace(/ /g, ' ') : strip(t), /^[A-Za-z]$/.test(t), z, 0);
    const x1 = x; let xe = x;
    while (tok[i + 1] === '_' || tok[i + 1] === '^') { const v = strip(tok[i + 2]); x = x1; put(v, /^[A-Za-z]+$/.test(v), z * 0.68, tok[i + 1] === '_' ? z * 0.24 : -z * 0.4); xe = Math.max(xe, x); i += 2; }
    x = xe;
  }
  return { items, w: x, asc, desc };
}

/* ——— l'impaginazione del documento intero ——— */
function dxLayout(d) {
  /* in Scrittura non ci sono pagine: la colonna del testo è quella della carta, ma si stringe con la finestra (`d.sw`, in punti) */
  const paged = dxPaged(d), look = d.mode === 'lettura', [PW0, PH0] = dxSize(d), M = dxMarg(d), TW = paged ? PW0 - M[2] - M[3] : Math.max(160, Math.min(PW0 - M[2] - M[3], (d.sw || 1e4) - 72));
  const PW = paged ? PW0 : TW + 72, ML = paged ? M[2] : 36;
  const L = { paged, look, pw: PW, ph: PH0, tw: TW, ml: ML, pages: [], at: {}, flow: [], objs: {}, tables: {}, notes: dxNotes(d), heads: [], headPg: {}, faces: new Set(), ptop: {}, free: {} };
  const body = d.S.body, secs = [];
  { let from = 0; body.forEach((b, i) => { if (b.k === 'p' && b.sect) { secs.push({ from, to: i, set: b.sect }); from = i + 1; } }); if (from < body.length || !secs.length) secs.push({ from, to: body.length - 1, set: d.last }); }
  const F = { pg: null, si: 0, col: 0, cols: 1, colW: TW, colTop: 0, y: 0, empty: true }, atLog = [];
  const colX = (c) => ML + c * (F.colW + DX_COLGAP), limit = () => (paged ? F.pg.bottom - F.pg.fnH : Infinity);
  const reg = (ln) => { const a = (L.at[ln.s] = L.at[ln.s] || []); (a[ln.p] = a[ln.p] || []).push(ln); atLog.push(ln); };
  const push = (ln, rep) => { ln.pg = F.pg.i; ln.col = F.col; if (rep) ln.rep = true; F.pg.lines.push(ln); if (!rep) { reg(ln); if (!/^(hdr|ftr):/.test(ln.s)) L.flow.push(ln); } for (const f of ln.frags) if (f.face) L.faces.add(f.face); };
  const setCols = (n) => { F.cols = paged ? n || 1 : 1; F.colW = (TW - DX_COLGAP * (F.cols - 1)) / F.cols; F.col = 0; };
  /* una pagina nuova: intestazione, piè di pagina e numero della sua sezione */
  const newPage = (si, first) => {
    const sec = secs[si].set, prev = L.pages[L.pages.length - 1], pg = { i: L.pages.length, w: PW, h: PH0, sec: si, num: first && sec.restart ? 1 : prev ? prev.num + 1 : 1, lines: [], items: [], fns: [], fnH: 0, excl: [], cells: [], top: paged ? M[0] : 28, bottom: paged ? PH0 - M[1] : Infinity, hdr: sec.hdr, ftr: sec.ftr };
    L.pages.push(pg); F.pg = pg; F.si = si;
    if (paged && d.head && sec.hdr) { const h = dxStoryLay(d, L, sec.hdr, TW); for (const l of h.lines) push(dxShift(l, ML, DX_HF)); pg.top = Math.max(pg.top, DX_HF + h.h + 8); pg.hdrBox = [DX_HF - 4, DX_HF + h.h + 4]; }
    if (paged && (d.foot || d.pnum !== 'none')) {
      const f = d.foot && sec.ftr ? dxStoryLay(d, L, sec.ftr, TW) : { lines: [], h: 0 }, fh = Math.max(f.h, 11), y0 = PH0 - DX_HF - fh;
      for (const l of f.lines) push(dxShift(l, ML, y0));
      if (d.pnum !== 'none') pg.items.push({ k: 'pnum', y: y0, h: fh, al: d.pnum === 'right' ? 'right' : 'center', of: d.pnum === 'of' });
      pg.bottom = Math.min(pg.bottom, y0 - 8); pg.ftrBox = [y0 - 4, y0 + fh + 4];
    }
    setCols(sec.cols); F.colTop = F.y = pg.top; F.empty = true;
    return pg;
  };
  /* le note di una pagina vanno in fondo, sotto un filo corto */
  const noteMemo = {};
  const noteLay = (k, id) => {
    const key = `${k}:${id}`; if (noteMemo[key]) return noteMemo[key];
    const n = (k === 'fn' ? L.notes.fn : L.notes.en).get(id) || 0, t = k === 'fn' ? String(n) : dxRoman(n), e = { ...dxEff(d, { st: 'fn', runs: [] }, null) }, z = e.z * 0.7, face = dxFace(e);
    return (noteMemo[key] = dxStoryLay(d, L, key, TW, { lead: { t, e, z, face, rise: -e.z * 0.32, w: dxW(face, t, z) + 3 } }));
  };
  const finishPage = (pg) => {
    if (!paged || !pg.fns.length) return;
    let y = pg.bottom - pg.fnH; pg.items.push({ k: 'sep', x: ML, y: y + 5, w: Math.min(144, TW / 3) }); y += 10;
    for (const id of pg.fns) { const n = noteLay('fn', id); for (const l of n.lines) { const ln = dxShift(l, ML, y); ln.pg = pg.i; pg.lines.push(ln); reg(ln); L.flow.push(ln); } y += n.h; }
  };
  const breakCol = () => {
    if (F.col < F.cols - 1) { F.col++; F.y = F.colTop; F.empty = true; return; }
    finishPage(F.pg); newPage(F.si, false);
  };
  const snap = () => ({ np: L.pages.length, pg: F.pg, nl: F.pg.lines.length, ni: F.pg.items.length, nf: F.pg.fns.length, fh: F.pg.fnH, nx: F.pg.excl.length, nc: F.pg.cells.length, na: atLog.length, nfl: L.flow.length, nh: L.heads.length, F: { ...F } });
  const restore = (s) => {
    L.pages.length = s.np; const pg = s.pg; pg.lines.length = s.nl; pg.items.length = s.ni; pg.fns.length = s.nf; pg.fnH = s.fh; pg.excl.length = s.nx; pg.cells.length = s.nc;
    while (atLog.length > s.na) { const ln = atLog.pop(); L.at[ln.s][ln.p].pop(); }
    L.flow.length = s.nfl; L.heads.length = s.nh; Object.assign(F, s.F);
  };
  /* lo spazio libero di una riga alla quota y: la colonna meno gli oggetti col testo attorno; si tiene il pezzo più largo */
  const avail = (y, h, ps) => {
    const cx = colX(F.col), a0 = cx + ps.indL, a1 = cx + F.colW - ps.indR; let segs = [[a0, a1]], skip = -1;
    const hits = F.pg.excl.filter((ex) => ex.y1 > y && ex.y0 < y + h && ex.x1 > a0 && ex.x0 < a1);
    for (const ex of hits) { if (ex.wrap === 'topbot') { skip = Math.max(skip, ex.y1); continue; } segs = segs.flatMap(([s0, s1]) => [[s0, Math.min(s1, ex.x0)], [Math.max(s0, ex.x1), s1]]).filter(([s0, s1]) => s1 - s0 > 0.5); }
    if (skip >= 0) return { skip };
    const best = segs.sort((A, B) => B[1] - B[0] - (A[1] - A[0]))[0];
    if (!best || best[1] - best[0] < 54) return { skip: Math.min(...hits.map((ex) => ex.y1)) };
    return { x0: best[0], x1: best[1] };
  };
  /* un blocco che non si stringe (riga di tabella, sommario) non passa accanto a un oggetto col testo attorno: scende sotto,
     come in Word */
  const below = (y, h) => {
    const cx = colX(F.col);
    for (let k = 0; k < 8; k++) { const hit = F.pg.excl.filter((ex) => ex.y1 > y && ex.y0 < y + h && ex.x1 > cx && ex.x0 < cx + F.colW); if (!hit.length) break; y = Math.max(...hit.map((ex) => ex.y1)); }
    return y;
  };
  /* gli oggetti ancorati al paragrafo: si posano dove il paragrafo comincia. Quelli davanti o dietro al testo (e i segni a
     mano) non spostano il testo: qui si segna solo dove cadono, si posano alla fine (vedi in fondo) */
  const placeFloats = (par) => {
    for (const r of par.runs) {
      if (r.a !== 'obj') continue; const ob = d.objs[r.id]; if (!ob || ob.wrap === 'inline') continue;
      if (dxFree(ob)) { L.free[r.id] = { pg: F.pg.i, x: colX(F.col) + ob.x, y: F.y + ob.y, w: ob.w, h: ob.h, ob }; continue; }
      const cx = colX(F.col), w = Math.min(ob.w, F.colW), inner = ob.k === 'tb' ? dxStoryLay(d, L, `tb:${r.id}`, w - 14) : null, h = ob.k === 'tb' ? ob.h || inner.h + 12 : ob.h;
      const x = cx + clamp(ob.x, 0, Math.max(0, F.colW - w)), y = F.y + ob.y, it = { k: ob.k, id: r.id, x, y, w, h, ob };
      F.pg.items.push(it); L.objs[r.id] = { pg: F.pg.i, x, y, w, h, k: ob.k };
      if (ob.wrap === 'square' || ob.wrap === 'topbot') F.pg.excl.push({ x0: x - DX_WRAP, x1: x + w + DX_WRAP, y0: y - 2, y1: y + h + DX_WRAP * 0.6, wrap: ob.wrap, id: r.id });
      if (inner) for (const l of inner.lines) push(dxShift(l, x + 7, y + 7));
    }
  };
  /* un paragrafo nel flusso: riga per riga, con il salto di colonna quando non entra */
  const flowPar = (s, p, par, ps, toks, mark, force, lead) => {
    const lines = [], plen = dxPLen(par), top = F.empty; let i = 0, k = 0, prev = 0, floats = false;
    if (!F.empty) F.y += ps.sb;
    for (let guard = 0; guard < 20000; guard++) {
      if (force.has(k) && !F.empty) { breakCol(); continue; }
      if (!floats) { if (F.y + ps.lh0 > limit() && !F.empty) { breakCol(); continue; } if (s === 'body') L.ptop[p] = { pg: F.pg.i, x: colX(F.col), y: F.y }; placeFloats(par); floats = true; }
      const iv = avail(F.y, ps.lh0, ps);
      if (iv.skip !== undefined) { F.y = iv.skip; if (F.y + ps.lh0 > limit()) breakCol(); continue; }
      const lw = lead && k === 0 ? lead.w : 0, room = Math.max(10, iv.x1 - iv.x0 - lw), tk = dxTake(toks, i, room, iv.x0 + lw - colX(F.col) - ps.indL);
      const last = tk.j >= toks.length && !tk.br, ln = dxMkLine(tk, s, p, ps, iv.x0 + lw, room, F.y, last, plen, prev, k === 0);
      const fn = paged ? tk.items.filter(([t]) => t.a === 'fn' && !F.pg.fns.includes(t.id)).map(([t]) => t.id) : [];
      const fnAdd = fn.reduce((n, id) => n + noteLay('fn', id).h, fn.length && !F.pg.fns.length ? 10 : 0);
      if (paged && F.y + ln.h > limit() - fnAdd && !F.empty) { breakCol(); continue; }
      if (k === 0 && mark) ln.mark = { ...mark, x: iv.x0 - 18 };
      if (k === 0 && lead) ln.lead = { ...lead, x: iv.x0 };
      if (ps.bar) ln.bar = colX(F.col) + ps.indL;
      if (ps.shd) F.pg.items.push({ k: 'shd', x: colX(F.col) + ps.indL - 3, y: F.y, w: F.colW - ps.indL + 6, h: ln.h, c: ps.shd });
      push(ln); lines.push(ln); F.y += ln.h; F.empty = false;
      for (const id of fn) { F.pg.fns.push(id); F.pg.fnH += noteLay('fn', id).h + (F.pg.fns.length === 1 ? 10 : 0); }
      i = tk.j; prev = ln.o1; k++;
      if (last) break;
    }
    F.y += ps.sa;
    return { lines, top };
  };
  /* un paragrafo intero, con le regole sulle righe sole: se in cima alla pagina ne resterebbe una sola, scende anche la
     penultima; se in fondo ne resterebbe una sola, scende tutto il paragrafo */
  const placePar = (s, p, par, lead, cnt) => {
    const ps = dxParSet(d, par), mark = dxMarker(d, ps, par, cnt), force = new Set();
    for (let tries = 0; ; tries++) {
      const sn = snap(), res = flowPar(s, p, par, ps, dxToks(d, L, par), mark, force, lead);
      if (!paged || tries > 3 || res.lines.length < 2) return { ...res, ps, sn };
      const parts = []; res.lines.forEach((l, i) => { const q = parts[parts.length - 1]; if (q && q.pg === l.pg && q.col === l.col) q.n++; else parts.push({ pg: l.pg, col: l.col, at: i, n: 1 }); });
      if (parts.length < 2) return { ...res, ps, sn };
      if (parts[0].n === 1 && !res.top) { restore(sn); force.clear(); force.add(0); continue; }
      const lp = parts[parts.length - 1];
      if (lp.n === 1 && res.lines.length >= 3 && !force.has(lp.at - 1)) { restore(sn); force.add(lp.at - 1); continue; }
      return { ...res, ps, sn };
    }
  };
  /* una tabella: le righe non si spezzano; se una riga va alla pagina dopo, la riga d'intestazione la precede di nuovo */
  const placeTable = (p, t) => {
    const fr = t.cols.reduce((a, b) => a + b, 0) || 1, ws = t.cols.map((f) => (f / fr) * F.colW);
    const rows = t.rows.map((row, r) => { const cells = row.map((ck, c) => dxStoryLay(d, L, ck, ws[c] - 2 * DX_PAD)); return { r, cells, h: Math.max(13, ...cells.map((c) => c.h)) + 2 * DX_CPAD }; });
    const geo = (L.tables[t.id] = []); let fr0 = null;
    const xs = () => { const a = [colX(F.col)]; ws.forEach((w) => a.push(a[a.length - 1] + w)); return a; };
    const start = () => { fr0 = { pg: F.pg.i, xs: xs(), rows: [], p }; geo.push(fr0); };
    const putRow = (R, rep) => {
      const X = fr0.xs;
      R.cells.forEach((c, ci) => { const s = t.rows[R.r][ci]; for (const l of c.lines) push(dxShift(l, X[ci] + DX_PAD, F.y + DX_CPAD), rep); F.pg.cells.push({ s, x: X[ci], y: F.y, w: X[ci + 1] - X[ci], h: R.h, rep: !!rep, t: t.id, r: R.r, c: ci }); });
      fr0.rows.push({ r: R.r, y: F.y, h: R.h, rep: !!rep }); F.y += R.h; F.empty = false;
    };
    if (!F.empty) F.y += 2;
    start();
    for (const R of rows) {
      F.y = below(F.y, R.h);
      if (paged && F.y + R.h > limit() && !F.empty) { breakCol(); start(); if (R.r >= (t.head || 0)) for (let h = 0; h < (t.head || 0); h++) putRow(rows[h], true); }
      putRow(R, false);
    }
    F.y += 6;
  };
  /* il sommario: una riga per titolo, col numero di pagina (scritto quando le pagine sono fatte) */
  const placeToc = (p) => {
    const heads = body.map((b, i) => [b, i]).filter(([b]) => b.k === 'p' && dxStyle(d, b.st).lvl);
    const e0 = { f: 'Calibri', z: 8.5, w: 600, i: false, b: true, c: '', caps: true }, f0 = dxFace(e0), cx = colX(F.col);
    const mk = (t, e, x, h, extra) => { const face = dxFace(e), w = dxW(face, t, e.z); return { s: 'toc', p, o0: 0, o1: 0, x, room: F.colW, off: 0, y: F.y, h, asc: e.z * 0.95, desc: e.z * 0.25, tA: e.z * 0.95, tD: e.z * 0.25, base: F.y + h - e.z * 0.3, frags: [{ k: 'w', x, w, t, face, z: e.z, e, rise: 0, o0: 0, o1: 0 }], end: true, ...extra }; };
    if (!F.empty) F.y += 6;
    F.y = below(F.y, 34);
    F.pg.items.push({ k: 'tocbox', x: cx - 6, y: F.y, w: F.colW + 12, h: 0, p }); const box = F.pg.items[F.pg.items.length - 1];
    const ttl = mk('SOMMARIO', e0, cx + 6, 18, {}); ttl.frags[0].face = f0; push(ttl); F.y += 18;
    if (!heads.length) { const ln = mk('Nessun titolo nel documento: il sommario si riempie da solo quando ne scrivi uno.', { f: 'Calibri', z: 9.5, w: 400, c: '#7a776f' }, cx + 6, 16, {}); push(ln); F.y += 16; }
    for (const [h, hi] of heads) {
      const lv = dxStyle(d, h.st).lvl, e = { f: dxStyle(d, 'p').f, z: lv === 1 ? 11 : 10.5, w: lv === 1 ? 600 : 400, i: false, c: '' }, ln = mk(dxPText(h).replace(DX_OBJ, '').trim() || 'Senza titolo', e, cx + 6 + (lv - 1) * 14, 16, { toc: hi, rx: cx + F.colW - 6 });
      if (paged && F.y + 16 > limit() && !F.empty) breakCol();
      push(ln); F.y += 16;
    }
    box.h = F.y - box.y + 6; F.y += 12; F.empty = false;
  };

  /* il corpo, sezione per sezione */
  newPage(0, true);
  const cnt = {};
  secs.forEach((sec, si) => {
    if (si > 0) {
      if (paged && sec.set.start !== 'cont') { finishPage(F.pg); newPage(si, true); }
      else { F.si = si; F.colTop = F.y; setCols(sec.set.cols); }
    }
    for (let p = sec.from; p <= sec.to; p++) {
      const b = body[p];
      if (b.k === 'tbl') { placeTable(p, b); continue; }
      if (b.k === 'toc') { placeToc(p); continue; }
      if (b.pb) { if (paged && !(F.empty && F.col === 0)) { finishPage(F.pg); newPage(F.si, false); } else if (!paged) { F.pg.items.push({ k: 'pbl', x: ML, y: F.y + 4, w: TW }); F.y += 18; } }
      let res = placePar('body', p, b, null, cnt);
      /* un titolo non resta in fondo da solo: con lui devono entrare almeno due righe di ciò che segue */
      const nx = body[p + 1];
      if (paged && res.ps.keep && nx && !res.top) {
        const need = nx.k === 'p' ? dxParSet(d, nx).sb + 2 * dxParSet(d, nx).lh0 : 24;
        if (F.y + need > limit() || res.lines.length && res.lines[0].pg !== F.pg.i) { restore(res.sn); breakCol(); res = placePar('body', p, b, null, cnt); }
      }
      if (res.ps.lvl && res.lines.length) { const l0 = res.lines[0]; L.headPg[p] = L.pages[l0.pg].num; L.heads.push({ p, lvl: res.ps.lvl, text: dxPText(b).replace(/￼/g, '').trim(), pg: l0.pg, y: l0.y }); }
    }
  });
  /* le note: in Pagina quelle a piè di pagina stanno in fondo alla loro pagina; le note di chiusura (e in Scrittura tutte)
     vengono dopo il testo, sotto un filo */
  const tail = (k, label) => {
    const ids = [...(k === 'fn' ? L.notes.fn : L.notes.en).keys()]; if (!ids.length) return;
    F.y += 14; if (paged && F.y + 40 > limit()) breakCol();
    F.pg.items.push({ k: 'sep', x: colX(F.col), y: F.y, w: Math.min(144, F.colW / 3), label }); F.y += 22; F.empty = false;
    for (const id of ids) {
      const n = (k === 'fn' ? L.notes.fn : L.notes.en).get(id), t = k === 'fn' ? String(n) : dxRoman(n), e = dxEff(d, { st: 'fn', runs: [] }, null), z = e.z * 0.7, face = dxFace(e), lead = { t, e, z, face, rise: -e.z * 0.32, w: dxW(face, t, z) + 3 }, nc = {};
      (d.S[`${k}:${id}`] || []).forEach((par, p) => par.k === 'p' && placePar(`${k}:${id}`, p, par, p === 0 ? lead : null, nc));
    }
  };
  if (!paged) tail('fn', 'Note');
  tail('en', 'Note di chiusura');
  finishPage(F.pg);
  if (!paged) F.pg.h = Math.max(F.y + 72, 240);
  /* «Pagina 3 di 7»: si conta nella numerazione della sezione */
  let run = []; const close = () => { for (const pg of run) pg.of = run.length ? run[run.length - 1].num : 1; run = []; };
  for (const pg of L.pages) { if (pg.num === 1) close(); run.push(pg); } close();
  /* gli oggetti liberi si posano ora che le pagine ci sono tutte: se dal loro paragrafo cadono oltre il fondo della pagina
     passano alla seguente, come su una carta continua; un segno non si perde mai fuori dal documento */
  for (const id in L.free) {
    const f = L.free[id]; let pg = Math.min(f.pg, L.pages.length - 1), y = f.y;
    while (y > L.pages[pg].h && pg < L.pages.length - 1) { y -= L.pages[pg].h + DX_GAP; pg++; }
    while (y + f.h < 0 && pg > 0) { pg--; y += L.pages[pg].h + DX_GAP; }
    L.pages[pg].items.push({ k: f.ob.k, id, x: f.x, y, w: f.w, h: f.h, ob: f.ob, free: true });
    L.objs[id] = { pg, x: f.x, y, w: f.w, h: f.h, k: f.ob.k };
  }
  return L;
}
/* un oggetto che non sposta il testo: i segni a mano, e le immagini o le forme davanti o dietro al testo (la casella di
   testo no: le sue righe si impaginano col flusso) */
const dxFree = (ob) => ob.k === 'ink' || (ob.k !== 'tb' && (ob.wrap === 'front' || ob.wrap === 'behind'));

/* ——— dove sta un carattere, e quale carattere sta in un punto ——— */
const dxIsHF = (s) => /^(hdr|ftr):/.test(s);
function dxLinesAt(L, s, p, pg) {
  const a = L.at[s] && L.at[s][p]; if (!a || !a.length) return null;
  if (dxIsHF(s) && pg != null) { const b = a.filter((l) => l.pg === pg); if (b.length) return b; }
  return a;
}
function dxXAt(ln, o) {
  if (!ln.frags.length) return ln.x + ln.off;
  for (const f of ln.frags) {
    if (o <= f.o0) return f.x;
    if (o < f.o1) { if (f.k === 'w') return f.x + dxW(f.face, f.t.slice(0, o - f.o0), f.z); if (f.k === 'sp') return f.x + (f.w * (o - f.o0)) / (f.o1 - f.o0); return f.x; }
  }
  const l = ln.frags[ln.frags.length - 1]; return l.x + l.w;
}
function dxCaretAt(L, pos, pg) {
  const ls = dxLinesAt(L, pos.s, pos.p, pg); if (!ls) return null;
  const ln = ls.find((l, i) => pos.o < l.o1 || i === ls.length - 1);
  return { pg: ln.pg, x: dxXAt(ln, pos.o), y: ln.base - ln.tA, h: ln.tA + ln.tD, ln };
}
function dxOAt(ln, x) {
  if (!ln.frags.length) return ln.o0;
  let best = ln.o0, bd = Infinity; const try1 = (xx, o) => { const dd = Math.abs(x - xx); if (dd < bd) { bd = dd; best = o; } };
  for (const f of ln.frags) {
    if (f.float) continue;
    if (f.k === 'br') { try1(f.x, f.o0); continue; }
    if (f.k === 'w') { for (let c = 0; c <= f.t.length; c++) try1(f.x + (c ? dxW(f.face, f.t.slice(0, c), f.z) : 0), f.o0 + c); continue; }
    try1(f.x, f.o0); try1(f.x + f.w, f.o1);
  }
  /* dopo la fine di una riga spezzata il cursore resta su quella riga, prima dello spazio che la chiude */
  if (best >= ln.o1 && !ln.end && !ln.br) { const lf = ln.frags[ln.frags.length - 1]; if (lf && lf.k === 'sp') best = lf.o1 - 1; }
  return best;
}
/* il punto (x, y) della pagina pg, in punti: la riga più vicina della zona giusta (il corpo, o intestazione e piè di pagina
   quando li stai modificando), poi il carattere */
function dxHitAt(L, pg, x, y, hf) {
  const page = L.pages[pg]; if (!page) return null;
  let cand = page.lines.filter((l) => dxIsHF(l.s) === !!hf && l.s !== 'toc');
  if (!hf) {
    const cell = page.cells.find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h), box = page.items.find((it) => it.k === 'tb' && x >= it.x && x <= it.x + it.w && y >= it.y && y <= it.y + it.h);
    if (box) cand = cand.filter((l) => l.s === `tb:${box.id}`); else if (cell) cand = cand.filter((l) => l.s === cell.s);
    else cand = cand.filter((l) => !l.s.startsWith('c:') && !l.s.startsWith('tb:'));
  }
  if (!cand.length) return null;
  let best = null, bd = Infinity;
  for (const l of cand) { const dy = y < l.y ? l.y - y : y > l.y + l.h ? y - l.y - l.h : 0, dx = x < l.x - 20 ? l.x - 20 - x : x > l.x + l.room + 20 ? x - l.x - l.room - 20 : 0, dist = dy * 4 + dx; if (dist < bd) { bd = dist; best = l; } }
  return { s: best.s, p: best.p, o: dxOAt(best, x), pg, ln: best };
}
/* su e giù: la riga sopra o sotto che sta sotto la x ricordata; se non c'è, la riga prima o dopo nell'ordine di lettura */
function dxVert(L, pos, dir, gx, pg) {
  const c = dxCaretAt(L, pos, pg); if (!c) return null;
  const cur = c.ln, hf = dxIsHF(cur.s), page = L.pages[c.pg];
  let best = null, bd = Infinity;
  for (const l of page.lines) {
    if (dxIsHF(l.s) !== hf || l.s === 'toc' || l.rep || l === cur) continue;
    const ok = dir > 0 ? l.y >= cur.y + cur.h - 0.5 : l.y + l.h <= cur.y + 0.5; if (!ok || gx < l.x - 2 || gx > l.x + l.room + 2) continue;
    const dy = dir > 0 ? l.y - cur.y - cur.h : cur.y - l.y - l.h; if (dy < bd && dy < 60) { bd = dy; best = l; }
  }
  if (!best && !hf) { const i = L.flow.indexOf(cur), j = i + dir; best = L.flow[j] || null; while (best && best.s === 'toc') best = L.flow[j + dir] || null; }
  if (!best) return null;
  return { s: best.s, p: best.p, o: dxOAt(best, gx) };
}
/* i rettangoli di una selezione (o di un risultato della ricerca), pagina per pagina */
function dxRects(d, L, a, b, pg) {
  const out = []; if (dxSameP(a, b)) return out;
  const st = d.S[a.s] || [];
  for (let p = a.p; p <= b.p; p++) {
    const blk = st[p]; if (!blk) continue;
    if (blk.k === 'p') {
      const lines = dxLinesAt(L, a.s, p, pg) || [], lo = p === a.p ? a.o : 0, hi = p === b.p ? b.o : Infinity;
      lines.forEach((ln, i) => {
        const s0 = Math.max(lo, ln.o0), s1 = Math.min(hi, ln.o1), tail = hi === Infinity && i === lines.length - 1;
        if (s1 <= s0 && !tail) return;
        const x0 = dxXAt(ln, s0), x1 = (s1 > s0 ? dxXAt(ln, s1) : x0) + (tail ? 4 : 0);
        if (x1 - x0 > 0.2) out.push({ pg: ln.pg, x: x0, y: ln.y, w: x1 - x0, h: ln.h });
      });
    } else if (blk.k === 'tbl' && (p > a.p || a.o === 0) && p < b.p) for (const page of L.pages) for (const c of page.cells) if (c.t === blk.id && !c.rep) out.push({ pg: page.i, x: c.x, y: c.y, w: c.w, h: c.h });
  }
  return out;
}
