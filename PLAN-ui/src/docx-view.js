/* il documento di testo (versione 31): la vista.
   In Fub il motore è WordCraft, compilato in WASM, in un worker: tiene il modello, impagina, sa dov'è il cursore e dà per
   ogni pagina l'elenco di cosa disegnare. Qui la sua parte la fanno docx-model.js e docx-layout.js.
   La vista dipinge ogni pagina in un canvas, e solo le pagine vicine allo schermo (docx-paint.js). Il DOM tiene soltanto
   ciò che si muove sopra la carta: il cursore, la selezione, le maniglie, le bolle dei commenti e il tratto della penna
   mentre lo tracci. Tastiera, IME, dettatura e appunti passano da un'area di testo nascosta che segue il cursore; chi usa
   un lettore di schermo legge una copia HTML del documento, rifatta a ogni pausa */
const dxOf = (p) => (p && p.kind === 'docx' ? DX[p.active] : null);
/* intestazione e piè di pagina si ripetono su ogni pagina: il cursore sta in quella dove li stai modificando */
const dxHint = (d) => (dxIsHF(d.sel.f.s) ? d.cpg : undefined);
const dxFocus = (d) => { if (document.activeElement !== d.ime) d.ime.focus({ preventScroll: true }); };
let dxClipBoard = null;   /* ciò che hai copiato da un documento: incollato dentro Fub tiene il suo vestito */

/* ——— i cambiamenti si raccolgono e si mostrano una volta per fotogramma ——— */
let dxRaf = 0; const dxDirty = new Map();
function dxChanged(d, o = {}) {
  const w = dxDirty.get(d) || {}; if (o.animate) w.animate = true; if (o.reveal) w.reveal = true; if (o.model !== false) w.model = true;
  dxDirty.set(d, w); if (!dxRaf) dxRaf = requestAnimationFrame(dxFlush);
  if (o.model === false) return;
  clearTimeout(d.sideT); d.sideT = setTimeout(() => { if (d.p && FOCUS === d.p) renderStack(true); }, 260);
  if (d.p && !o.quiet) savedPulse(d.p);
}
function dxFlush() {
  dxRaf = 0; const all = [...dxDirty]; dxDirty.clear();
  for (const [d, w] of all) {
    if (w.model) { d.words = dxCountWords(dxPlain(d)); d.revN = dxRevs(d).length; d.mv++; }
    if (!d.on || !d.el.isConnected) { if (w.model) d.L = null; continue; }
    if (w.model || !d.L) dxLay(d, w.animate); else dxOver(d);
    if (w.reveal) dxReveal(d);
    dxRead(d); dxImeSync(d); if (w.model) dxFindAgain(d);
    if (d.mini) dxMini(d);   /* la barretta segue la selezione, o sparisce se la selezione si chiude */
    if (d.p) setWords(d.p);
  }
}

/* ——— l'impaginazione: le carte, una per pagina ——— */
function dxLay(d, animate) {
  if (!d.el.isConnected) return;
  const sc = d.scroll, paged = dxPaged(d);
  if (!paged) d.sw = Math.max(240, (sc.clientWidth - 40) / (d.zs * 1.09 * DX_PX));   /* in Scrittura la colonna segue la finestra */
  const L = (d.L = dxLayout(d)); d.lv++;
  d.u = (paged ? d.z : d.zs * 1.09) * DX_PX;
  const n = L.pages.length, was = d.pv.length; let y = 0; d.top = [];
  for (const pg of L.pages) { d.top.push(y); y += pg.h + DX_GAP; }
  d.sh = Math.max(0, y - DX_GAP);
  const [mt, mb, ml, mr] = paged ? dxMarg(d) : [28, 28, 36, 36], st = d.stage.style;
  st.setProperty('--u', `${d.u}px`); st.setProperty('--pw', L.pw); st.setProperty('--sh', d.sh);
  st.setProperty('--mt', mt); st.setProperty('--mb', mb); st.setProperty('--ml', ml); st.setProperty('--mr', mr);
  const geo = paged ? `${L.pw}×${n && L.pages[0].h}|${mt},${mb},${ml},${mr}` : '', moved = d.geo !== undefined && geo !== d.geo; d.geo = geo;   /* la carta stessa è cambiata? */
  const pn = d.pages, pa = d.at; d.pages = n; d.at = Math.min(d.at, n - 1);
  if ((pn !== n || pa !== d.at) && d.p) setWords(d.p);   /* «Pagina 1 di 3»: le pagine si contano solo qui */
  /* la carta nuova arriva dal basso, quella di troppo sbiadisce */
  for (let i = 0; i < n; i++) {
    let rec = d.pv[i];
    if (!rec) {
      const e = document.createElement('div'); e.className = 'dx-paper'; e.innerHTML = '<canvas></canvas><i class="dx-guide"></i>';
      rec = d.pv[i] = { el: e, cv: e.firstChild, painted: null }; d.papers.append(e);
      if (was && i >= was && d.on && paged) spring(e, 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${18 * (1 - v)}px) scale(${0.985 + 0.015 * v})` }));
    }
    rec.el.style.setProperty('--t', d.top[i]); rec.el.style.setProperty('--h', L.pages[i].h);
  }
  for (const rec of d.pv.splice(n)) { const e = rec.el; e.classList.add('is-out'); done(tween(e, [{ opacity: 1 }, { opacity: 0 }], 160, undefined, { fill: 'forwards' }), () => e.remove()); }
  if (animate && moved && paged && !reduced()) {   /* carta, margini o orientamento cambiati: i margini si mostrano un momento */
    d.el.dataset.guides = ''; clearTimeout(d.gt); d.gt = setTimeout(() => delete d.el.dataset.guides, 1500);
    for (const r of d.pv) tween(r.cv, [{ opacity: 0.2 }, { opacity: 1 }], 220);
  }
  dxPaintVis(d); dxOver(d); dxMarks(d); dxZoomSay(d);
  if (d.find) dxFindPaint(d, false);   /* i risultati della ricerca seguono zoom e pagine */
  clearTimeout(d.mt); d.mt = setTimeout(() => dxMirror(d), 400);
}
/* si dipingono le pagine vicine allo schermo; quelle lontane lasciano la loro memoria */
function dxPaintVis(d) {
  const L = d.L; if (!L || !d.on) return;
  const sc = d.scroll, u = d.u, v0 = sc.scrollTop - d.stage.offsetTop, vh = sc.clientHeight || 800, th = dxTheme(d);
  d.pv.forEach((rec, i) => {
    const t = d.top[i] * u, b = t + L.pages[i].h * u;
    if (b > v0 - vh && t < v0 + 2 * vh) { if (rec.painted !== d.lv || rec.pu !== u || rec.th !== th.key) dxPaint(d, i, rec, u, th); }
    else if ((b < v0 - 4 * vh || t > v0 + 5 * vh) && rec.painted != null) { rec.cv.width = rec.cv.height = 0; rec.painted = null; }
  });
}
function dxRepaint(d) { for (const r of d.pv) r.painted = null; dxPaintVis(d); }
/* la pagina che si sta leggendo: quella che occupa il punto a due quinti dell'altezza */
function dxAtNow(d) {
  if (!d.L) return; const y = (d.scroll.scrollTop - d.stage.offsetTop + d.scroll.clientHeight * 0.4) / d.u; let at = 0;
  while (at < d.top.length - 1 && d.top[at + 1] <= y) at++;
  if (at !== d.at) { d.at = at; if (d.p) setWords(d.p); }
}

/* ——— lo zoom ——— */
function dxFit(d, mode) {
  const [PW, PH] = dxSize(d), side = d.el.dataset.dxk && d.el.dataset.dxk !== 'basso' ? 48 : 0, cw = d.scroll.clientWidth - 40 - side,   /* `side`: l'astuccio in piedi (docx.css) */ ch = d.scroll.clientHeight - 40, w = cw / (PW * DX_PX), h = ch / (PH * DX_PX);
  return clamp(mode === 'page' ? Math.min(w, h) : mode === 'width' ? w : Math.min(w, 1.25), DX_Z.min, DX_Z.max);
}
function dxZoomSay(d) { const b = d.bar.btn('zoom'); if (b) { const t = `${Math.round((dxPaged(d) ? d.z : d.zs) * 100)}%`, s = $('span', b); if (s.textContent !== t) s.textContent = t; } if (d.zbox && ofPopNow && ofPopNow.el === d.zbox.el) d.zbox.sync(); }
/* in Pagina lo zoom cambia solo la scala: le carte si allargano subito (il canvas si stira) e si ridipingono nitide appena
   ti fermi. In Scrittura la colonna del testo cambia, quindi si reimpagina */
function dxZoomSet(d, z, mode) {
  const sc = d.scroll, mid = sc.scrollHeight ? (sc.scrollTop + sc.clientHeight / 2) / sc.scrollHeight : 0;
  if (dxPaged(d)) {
    d.z = clamp(z, DX_Z.min, DX_Z.max); d.zm = mode || 'free'; d.u = d.z * DX_PX; d.stage.style.setProperty('--u', `${d.u}px`);
    sc.scrollTop = mid * sc.scrollHeight - sc.clientHeight / 2; dxMarks(d); dxZoomSay(d);
    clearTimeout(d.zt); d.zt = setTimeout(() => dxPaintVis(d), 140);
  } else { d.zs = clamp(z, 0.6, 2); dxLay(d); sc.scrollTop = mid * sc.scrollHeight - sc.clientHeight / 2; }
  dxMiniOff(d);
}
function dxZoomTo(d, z, mode) { if (d.zstop) d.zstop(); const from = dxPaged(d) ? d.z : d.zs; d.zstop = runSpring('snap', from, z, (v) => dxZoomSet(d, v, mode), () => { d.zstop = null; }); }
function dxZoomMode(d, m) { dxZoomTo(d, dxFit(d, m), m); }
function dxZoomBox(d, b) {
  const paged = dxPaged(d);
  d.zbox = ofZoomBox(b, {
    min: paged ? DX_Z.min : 0.6, max: paged ? DX_Z.max : 2, ticks: paged ? DX_Z.ticks : [75, 100, 150],
    fits: paged ? [['auto', 'fit-auto', 'Automatico'], ['width', 'fit-width', 'Adatta larghezza'], ['page', 'fit-page', 'Pagina intera']] : null,
    get: () => ({ z: dxPaged(d) ? d.z : d.zs, mode: d.zm }), mode: (m) => dxZoomMode(d, m),
    zoom: (z, live) => { if (live) { if (d.zstop) { d.zstop(); d.zstop = null; } dxZoomSet(d, z); } else dxZoomTo(d, z); },
    extra: paged ? '<button type="button" class="tog" role="switch" data-adapt data-tip="La carta è chiara di giorno e scura di notte, come il resto di Fub. Spenta, resta bianca">Carta adattata<i></i></button>' : '',
    wire: (x) => { if (x.dataset.adapt !== undefined) { d.adapt = !d.adapt; dxTone(d); tween(d.papers, [{ opacity: 0.4 }, { opacity: 1 }], 200); } },
    sync: (el) => { const t = $('[data-adapt]', el); if (t) t.setAttribute('aria-checked', String(d.adapt)); },
  });
}
/* la carta: adattata veste il tema; altrimenti resta bianca. I colori scritti nel file si schiariscono sulla carta scura
   (dxCol in docx-paint.js), come i tratti a penna */
function dxTone(d) {
  const dark = isDark() && (d.adapt || !dxPaged(d)), ink = dark ? 'dark' : 'light', was = d.el.dataset.ink; d.el.dataset.ink = ink; d.el.dataset.paper = d.adapt ? 'adapt' : 'white';
  if (d.on && d.L) dxPaintVis(d);
  if (was && was !== ink && d.k) dxkPaint(d.k);
}

/* ——— sopra la carta: selezione, cursore, zone di intestazione, cornice dell'oggetto ———
   Le misure sono in punti, nelle variabili CSS; la scala `--u` le porta in pixel (docx.css, .dx-r) */
const dxBox = (d, r) => `--x:${r.x.toFixed(2)};--y:${(d.top[r.pg] + r.y).toFixed(2)};--w:${r.w.toFixed(2)};--h:${r.h.toFixed(2)}`;
/* un oggetto in linea (un'immagine nel testo, un'equazione): il suo posto nella riga */
function dxInlineBox(d, id) {
  for (const pg of d.L.pages) for (const ln of pg.lines) for (const f of ln.frags) if (f.k === 'atom' && f.a === 'obj' && f.id === id && !f.float) { const asc = f.asc || ln.asc; return { pg: pg.i, x: f.x, y: ln.base - asc, w: f.w, h: asc + ((f.eq && f.eq.desc) || 0) }; }
  return null;
}
function dxOver(d) {
  const L = d.L; if (!L) return;
  const look = d.mode === 'lettura', [a, f] = dxRange(d), coll = dxSameP(a, f);
  const sels = coll ? '' : dxRects(d, L, a, f, d.hf ? d.cpg : undefined).map((r) => `<i class="dx-r" style="${dxBox(d, r)}"></i>`).join('');
  if (d.sels._h !== sels) { d.sels.innerHTML = sels; d.sels._h = sels; }
  const c = dxCaretAt(L, d.sel.f, dxHint(d)), show = !!c && coll && !look && !d.tool && !d.obj;
  d.caret.hidden = !show;
  if (c) {
    const key = `${c.pg}|${c.x}|${c.y}`; if (key !== d.ck) { d.ck = key; d.blink = !d.blink; }   /* il cursore che si sposta resta acceso: l'animazione riparte */
    const st = `${dxBox(d, { pg: c.pg, x: c.x, y: c.y, w: 0, h: c.h })};animation-name:dx-blink${d.blink ? 2 : ''}`;
    if (d.caret._s !== st) { d.caret.setAttribute('style', st); d.caret._s = st; }
    d.ime.style.cssText = `--x:${c.x.toFixed(2)};--y:${(d.top[c.pg] + c.y).toFixed(2)};--h:${c.h.toFixed(2)}`;
    if (d.comp != null) d.pre.setAttribute('style', `--x:${c.x.toFixed(2)};--y:${(d.top[c.pg] + c.y).toFixed(2)};--h:${c.h.toFixed(2)}`);
  }
  /* intestazione e piè di pagina: l'etichetta compare passandoci sopra, e su ogni pagina mentre li modifichi */
  let hfz = '';
  if (L.paged && !look) {
    const many = new Set(L.pages.map((x) => x.sec)).size > 1;
    const tag = (pg, k) => {
      const page = L.pages[pg], b = page && (k === 'hdr' ? page.hdrBox : page.ftrBox); if (!b) return '';
      return `<div class="dx-r dx-hf" data-k="${k}"${d.hf ? ' data-on' : ''} style="${dxBox(d, { pg, x: L.ml - 8, y: b[0], w: L.tw + 16, h: b[1] - b[0] })}"><span>${k === 'hdr' ? 'Intestazione' : 'Piè di pagina'}${many ? ` · sezione ${page.sec + 1}` : ''}${d.hf ? '' : ' · doppio clic per modificare'}</span></div>`;
    };
    if (d.hf) hfz = L.pages.map((p) => tag(p.i, 'hdr') + tag(p.i, 'ftr')).join('');
    else if (d.hfHover) hfz = tag(d.hfHover.pg, d.hfHover.k);
  }
  /* l'oggetto scelto: la cornice con le otto maniglie (l'equazione non si stira: si modifica) */
  let fr = '';
  if (d.obj && !look) {
    const ob = d.objs[d.obj], o = ob && (L.objs[d.obj] || dxInlineBox(d, d.obj));
    if (o) fr = `<div class="dx-r dx-frame" data-k="${ob.k}" style="${dxBox(d, o)}">${ob.k === 'eq' ? '' : ['nw', 'n', 'ne', 'e', 'se', 's', 'sw', 'w'].map((h) => `<i data-h="${h}"></i>`).join('')}</div>`;
  }
  /* i segni presi col lazo: un riquadro tratteggiato (in punti della carta continua, la pagina 0 ha `top` zero); quelli
     tolti da Annulla o col testo escono dalla scelta */
  let ls = '';
  if (d.inkSel) {
    d.inkSel.ids = d.inkSel.ids.filter((id) => d.objs[id] && L.objs[id]);
    if (!d.inkSel.ids.length || look) d.inkSel = null;
    const b = d.inkSel && dxInkBox(d);
    if (b) ls = `<div class="dx-r dx-lsel" style="${dxBox(d, { pg: 0, x: b[0], y: b[1], w: b[2] - b[0], h: b[3] - b[1] })}"></div>`;
  }
  if (d.inkBar && !d.inkSel) dxInkBarOff(d); else if (d.inkBar) dxInkBarPlace(d);
  const z = hfz + fr + ls; if (d.hfz._h !== z) { d.hfz.innerHTML = z; d.hfz._h = z; }
}
/* il cursore uscito dalla vista ci torna, con un po' d'aria sopra e sotto */
function dxReveal(d) {
  const c = d.L && dxCaretAt(d.L, d.sel.f, dxHint(d)); if (!c) return;
  const sc = d.scroll, u = d.u, y0 = (d.top[c.pg] + c.y) * u + d.stage.offsetTop, y1 = y0 + c.h * u, x = c.x * u + d.stage.offsetLeft;
  if (y0 < sc.scrollTop + 40) sc.scrollTop = y0 - 80; else if (y1 > sc.scrollTop + sc.clientHeight - 60) sc.scrollTop = y1 - sc.clientHeight + 100;
  if (x < sc.scrollLeft + 20) sc.scrollLeft = x - 60; else if (x > sc.scrollLeft + sc.clientWidth - 20) sc.scrollLeft = x - sc.clientWidth + 60;
}
/* dove sta il cursore sullo schermo: per i menu aperti da tastiera (cite.js, docx-cmd.js) */
function dxCaretRect(d) {
  const r = (!d.caret.hidden && d.caret) || d.sels.firstChild || d.$frame(); return r ? r.getBoundingClientRect() : d.scroll.getBoundingClientRect();
}
/* le bolle dei commenti nel margine destro, all'altezza del loro testo */
function dxMarks(d) {
  const L = d.L; if (!L) return; const used = [];
  const html = d.mode === 'lettura' ? '' : d.comments.map((c) => {
    const sp = dxCmSpan(d, c.id), k = sp && dxCaretAt(L, sp.a); if (!k) return '';
    let y = (d.top[k.pg] + k.y + k.h / 2) * d.u - 11; while (used.some((v) => Math.abs(v - y) < 24)) y += 24; used.push(y);
    return `<button type="button" class="dx-bub" data-cm-open="${c.id}" style="top:${y.toFixed(1)}px"${c.done ? ' data-done' : ''}${d.cmOn === c.id ? ' data-on' : ''} aria-label="Commento di ${esc(c.who)}${c.done ? ', risolto' : ''}" data-tip="${esc(c.who)}: ${esc(c.text.length > 60 ? c.text.slice(0, 58) + '…' : c.text)}">${c.done ? ic('check', 12) : esc(c.who[0])}${c.replies.length ? `<i>${c.replies.length + 1}</i>` : ''}</button>`;
  }).join('');
  if (d.marks._html !== html) { d.marks.innerHTML = html; d.marks._html = html; }
  d.marks.dataset.paged = dxPaged(d);
}

/* ——— lo stato per la barra, l'astuccio e i pannelli ——— */
function dxRead(d) {
  const [a, f] = dxRange(d), coll = dxSameP(a, f), par = dxPar(d, d.sel.f), ps = par && par.k === 'p' ? par : { runs: [], st: 'p' }, sty = dxStyle(d, ps.st);
  const pa = dxPar(d, a), e0 = coll ? dxEff(d, ps, dxTypeProps(d, d.sel.f)) : dxEff(d, pa && pa.k === 'p' ? pa : ps, (pa && dxRunAt(pa, a.o, false)) || {});
  const all = (k) => (coll ? !!e0[k] : dxAll(d, a, f, (r, p) => !!dxEff(d, p, r)[k])), same = (k) => (coll || dxAll(d, a, f, (r, p) => dxEff(d, p, r)[k] === e0[k]) ? e0[k] : null);
  const rl = dxRunAt(ps, d.sel.f.o, true), rr = dxRunAt(ps, d.sel.f.o, false), cm = (rr && rr.cm && rr.cm[0]) || (rl && rl.cm && rl.cm[0]) || null;
  const st = d.st = {
    canUndo: d.hi > 0, canRedo: d.hi < d.hist.length - 1, track: d.track, tool: d.tool, obj: d.obj, mode: d.mode, head: d.head, foot: d.foot, land: d.land, revs: d.revN, hasSel: !coll, lastInk: d.lastInk, lastHl: d.lastHl,
    b: all('b'), i: all('i'), u: all('u'), s: all('s'), sub: all('sub'), sup: all('sup'), ul: !!(ps.list && ps.list.t === 'ul'), ol: !!(ps.list && ps.list.t === 'ol'),
    size: same('z'), font: same('f'), color: same('c'), hl: same('hl'), style: ps.st, styleName: sty.name, story: d.sel.f.s, cell: dxIsCell(d.sel.f.s) ? dxCellAt(d, d.sel.f.s) : null,
    al: ps.al || sty.al || 'left', ls: ps.ls || sty.ls || 1, ind: ps.ind || 0, rev: dxRevAt(d, d.sel.f), link: e0.link || null, cm, ro: d.ro, broken: d.broken, hf: d.hf,
    sel: coll ? 0 : dxCountWords(dxSlice(d, a, f).map(dxPText).join('\n').replace(/￼/g, ' ')),
    inkN: dxInkIds(d).length, inkHide: !!d.inkHide, inkPlay: !!d.inkPlay,
  };
  const on = st.cm || d.cmOpen || null; if (d.cmOn !== on) { d.cmOn = on; dxMarks(d); dxRepaint(d); if (d.p && FOCUS === d.p) dxSideMark(d); }
  d.bar.sync();
  if (d.k && !d.k.dock.hidden) dxkPaint(d.k);   /* Annulla e Ripeti dell'astuccio */
  return st;
}

/* ——— muoversi nel testo ——— */
/* la prima (o l'ultima) posizione da cui si scrive, a partire dal blocco p: una tabella si attraversa cella per cella */
function dxPeer(d, s, p, dir) {
  const st = d.S[s];
  if (p < 0 || p >= st.length) {
    const c = dxCellAt(d, s); if (!c) return null;
    const cells = c.t.rows.flat(), i = cells.indexOf(s) + dir;
    if (i >= 0 && i < cells.length) return dxPeer(d, cells[i], dir > 0 ? 0 : d.S[cells[i]].length - 1, dir);
    return dxPeer(d, c.s, c.p + dir, dir);
  }
  const b = st[p];
  if (b.k === 'tbl') { const cells = b.rows.flat(), k = dir > 0 ? cells[0] : cells[cells.length - 1]; return dxPeer(d, k, dir > 0 ? 0 : d.S[k].length - 1, dir); }
  if (b.k !== 'p') return dxPeer(d, s, p + dir, dir);
  return { s, p, o: dir > 0 ? 0 : dxPLen(b) };
}
function dxMove(d, pos, dir) {
  const par = dxPar(d, pos);
  if (dir > 0 && pos.o < dxPLen(par)) return { ...pos, o: pos.o + 1 };
  if (dir < 0 && pos.o > 0) return { ...pos, o: pos.o - 1 };
  return dxPeer(d, pos.s, pos.p + dir, dir) || pos;
}
function dxWordMove(d, pos, dir) {
  const t = dxPText(dxPar(d, pos)); let o = pos.o;
  if (dir > 0 ? o >= t.length : o <= 0) return dxMove(d, pos, dir);
  const w = (i) => DX_WORD.test(t[i] || '');
  if (dir > 0) { while (o < t.length && !w(o)) o++; while (o < t.length && w(o)) o++; } else { while (o > 0 && !w(o - 1)) o--; while (o > 0 && w(o - 1)) o--; }
  return { ...pos, o };
}
const dxEnd = (d, s = 'body') => { const st = d.S[s]; let p = st.length - 1; while (p > 0 && st[p].k !== 'p') p--; return { s, p, o: dxPLen(st[p]) }; };
/* Pagina su e giù: il cursore scende di una schermata e la vista lo segue */
function dxPageMove(d, dir) {
  const L = d.L, c = dxCaretAt(L, d.sel.f, dxHint(d)); if (!c) return null;
  if (d.gx == null) d.gx = c.x;
  const vh = (d.scroll.clientHeight / d.u) * 0.9, Y = d.top[c.pg] + c.y + dir * vh; let pg = 0;
  while (pg < d.top.length - 1 && Y >= d.top[pg + 1]) pg++;
  const h = dxHitAt(L, pg, d.gx, clamp(Y - d.top[pg], 0, L.pages[pg].h), false);
  d.scroll.scrollTop += dir * vh * d.u;
  return h && { s: h.s, p: h.p, o: h.o };
}
function dxSetSel(d, a, f = a, o = {}) {
  d.sel = { a: dxClampPos(d, a), f: dxClampPos(d, f) };
  if (!o.keepX) d.gx = null; if (!o.keepPend) d.pend = null; d.join = null;
  if (d.obj && !o.keepObj) dxObjPick(d, null);
  dxChanged(d, { model: false, reveal: o.reveal !== false });
}
const dxInSel = (d, pos) => { const [a, f] = dxRange(d); return !dxSameP(a, f) && pos.s === a.s && dxCmp(a, pos) <= 0 && dxCmp(pos, f) <= 0; };
function dxNav(d, e) {
  const k = e.key, mod = e.ctrlKey || e.metaKey, L = d.L; if (!L || e.altKey) return false;
  const [a, f] = dxRange(d), coll = dxSameP(a, f), ext = e.shiftKey, hint = dxHint(d); let to = null, keepX = false;
  if (k === 'ArrowLeft' || k === 'ArrowRight') {
    const dir = k === 'ArrowLeft' ? -1 : 1;
    to = !ext && !coll && !mod ? (dir < 0 ? a : f) : mod ? dxWordMove(d, d.sel.f, dir) : dxMove(d, d.sel.f, dir);
  } else if (k === 'ArrowUp' || k === 'ArrowDown') {
    const dir = k === 'ArrowUp' ? -1 : 1, here = d.sel.f;
    if (mod) to = dir < 0 ? (here.o > 0 ? { ...here, o: 0 } : dxPeer(d, here.s, here.p - 1, -1) && { ...dxPeer(d, here.s, here.p - 1, -1), o: 0 }) : dxPeer(d, here.s, here.p + 1, 1) || dxEnd(d, here.s);
    else { const c = dxCaretAt(L, here, hint); if (!c) return true; if (d.gx == null) d.gx = c.x; to = dxVert(L, here, dir, d.gx, hint) || { ...here, o: dir < 0 ? 0 : dxPLen(dxPar(d, here)) }; keepX = true; }
  } else if (k === 'Home' || k === 'End') {
    if (mod) to = k === 'Home' ? dxPeer(d, 'body', 0, 1) : dxEnd(d);
    else { const c = dxCaretAt(L, d.sel.f, hint); if (!c) return true; to = { ...d.sel.f, o: dxOAt(c.ln, k === 'Home' ? -1e9 : 1e9) }; }
  } else if (k === 'PageUp' || k === 'PageDown') { to = dxPageMove(d, k === 'PageUp' ? -1 : 1); keepX = true; }
  else return false;
  if (to) dxSetSel(d, ext ? d.sel.a : to, to, { keepX });
  return true;
}
/* in Lettura non c'è cursore: le frecce e lo spazio fanno scorrere */
function dxLookKey(d, e) {
  const sc = d.scroll, k = e.key, page = sc.clientHeight * 0.9, by = { ArrowDown: 48, ArrowUp: -48, PageDown: page, PageUp: -page, ' ': e.shiftKey ? -page : page }[k];
  if (by) { sc.scrollBy({ top: by, behavior: reduced() ? 'auto' : 'smooth' }); return true; }
  if (k === 'Home' || k === 'End') { sc.scrollTo({ top: k === 'Home' ? 0 : sc.scrollHeight, behavior: reduced() ? 'auto' : 'smooth' }); return true; }
  return false;
}

/* ——— scrivere ——— */
/* i caratteri che ho aggiunto io in revisione dentro un intervallo dello stesso paragrafo: togliendoli spariscono davvero */
function dxMineIn(d, a, f) {
  const par = dxPar(d, a); let n = 0, o = 0;
  for (const r of par.runs) { const l = r.t.length; if (r.rev && r.rev.k === 'ins' && r.rev.a === DX_ME) n += Math.max(0, Math.min(o + l, f.o) - Math.max(o, a.o)); o += l; }
  return n;
}
function dxType(d, text) {
  text = (text || '').replace(/\r\n?/g, '\n'); if (!text) return;
  if (d.obj) dxObjPick(d, null);
  dxDo(d, () => {
    let [a, f] = dxRange(d); const props = dxTypeProps(d, a);
    if (!dxSameP(a, f)) {
      /* con Registra modifiche il testo tolto resta, barrato: il nuovo va dopo, come in Word */
      const after = d.track && a.p === f.p && a.s === f.s ? f.o - dxMineIn(d, a, f) : null;
      a = dxDelRange(d, a, f); if (after != null) a = { ...a, o: after };
    }
    const pos = dxInsText(d, a, text, props); d.sel = { a: pos, f: pos };
  }, { join: 'type' });
}
function dxDel(d, dir, unit) {
  if (d.obj) { dxObjDel(d); return; }
  dxDo(d, () => {
    let [a, f] = dxRange(d);
    if (dxSameP(a, f)) {
      const par = dxPar(d, a);
      /* a inizio paragrafo il primo Backspace toglie l'elenco, il rientro o l'interruzione di pagina, poi unisce */
      if (dir < 0 && a.o === 0 && par && par.k === 'p' && (par.list || par.ind || par.pb)) { if (par.list) delete par.list; else if (par.ind) { if (par.ind > 1) par.ind--; else delete par.ind; } else delete par.pb; return; }
      const to = unit === 'word' ? dxWordMove(d, a, dir) : dxMove(d, a, dir);
      if (to.s !== a.s || Math.abs(to.p - a.p) > 1) { d.sel = { a: to, f: to }; return; }   /* una tabella o un sommario accanto non si fondono: ci si entra */
      [a, f] = dir < 0 ? [to, a] : [a, to];
      if (dxSameP(a, f)) return false;
    }
    const par = dxPar(d, a), n0 = dxPLen(par);
    let at = dxDelRange(d, a, f);
    if (d.track && dir > 0 && a.p === f.p && dxPLen(par) === n0) at = f;   /* Canc in revisione: il carattere resta barrato, il cursore lo supera */
    d.sel = { a: at, f: at };
  }, { join: dir < 0 ? 'back' : 'del' });
}
function dxEnter(d, soft) {
  if (soft) { dxType(d, '\n'); return; }
  if (d.obj) dxObjPick(d, null);
  dxDo(d, () => {
    let [a, f] = dxRange(d); if (!dxSameP(a, f)) a = dxDelRange(d, a, f);
    const par = dxPar(d, a);
    if (par && par.list && !dxPLen(par)) { delete par.list; d.sel = { a, f: a }; return; }   /* Invio su una voce vuota chiude l'elenco */
    const pos = dxSplit(d, a); d.sel = { a: pos, f: pos };
  });
}
function dxTab(d, back) {
  if (dxIsCell(d.sel.f.s)) { dxCellStep(d, back ? -1 : 1); return; }
  const [a, f] = dxRange(d), par = dxPar(d, d.sel.f);
  if (par && par.list && (a.o === 0 || !dxSameP(a, f))) { dxDo(d, () => { for (const q of dxParsIn(d, a, f)) if (q.list) q.list = { ...q.list, lv: clamp((q.list.lv || 0) + (back ? -1 : 1), 0, 8) }; }); return; }
  if (back) { dxDo(d, () => { let any = false; for (const q of dxParsIn(d, a, f)) if (q.ind) { any = true; if (q.ind > 1) q.ind--; else delete q.ind; } return any; }); return; }
  dxType(d, '\t');
}
function dxSelectAll(d) {
  const s = dxIsHF(d.sel.f.s) || d.sel.f.s.startsWith('fn:') || d.sel.f.s.startsWith('en:') || d.sel.f.s.startsWith('tb:') ? d.sel.f.s : 'body';
  dxSetSel(d, { s, p: 0, o: 0 }, { s, p: d.S[s].length - 1, o: dxPLen(d.S[s][d.S[s].length - 1]) }, { reveal: false });
}
/* copiare e tagliare: il testo semplice per gli altri programmi, il vestito per Fub */
function dxClip(d, e, cut) {
  if (dxColl(d)) return;
  e.preventDefault(); const [a, f] = dxRange(d), pars = dxSlice(d, a, f), text = pars.map(dxPText).join('\n').replace(/￼/g, '');
  e.clipboardData.setData('text/plain', text); dxClipBoard = { text, pars };
  if (cut) dxDo(d, () => { const at = dxDelRange(d, a, f); d.sel = { a: at, f: at }; });
}
/* incollare: da fuori arriva il testo senza il vestito d'altri; ciò che hai copiato in Fub tiene il suo */
function dxPaste(d, e) {
  e.preventDefault(); const t = ((e.clipboardData && e.clipboardData.getData('text/plain')) || '').replace(/\r\n?/g, '\n'); if (!t) return;
  const own = dxClipBoard && dxClipBoard.text === t ? dxClipBoard.pars : null;
  dxDo(d, () => {
    let [a, f] = dxRange(d); if (!dxSameP(a, f)) a = dxDelRange(d, a, f);
    const props = dxTypeProps(d, a), pars = own ? structuredClone(own) : t.split('\n').map((x) => ({ k: 'p', runs: [{ t: x }] }));
    let pos = a;
    pars.forEach((q, i) => {
      if (i > 0) { pos = dxSplit(d, pos); if (own) { const np = dxPar(d, pos); for (const k of DX_PKEYS) if (q[k] != null) np[k] = structuredClone(q[k]); else delete np[k]; } }
      for (const r of q.runs) if (!r.a && r.t) pos = dxInsText(d, pos, r.t, own ? dxLook(r) : props);
    });
    d.sel = { a: pos, f: pos };
  });
}

/* ——— l'area di testo nascosta: tastiera, IME, dettatura ———
   Tiene il paragrafo del cursore (al più 800 caratteri), così l'IME e la dettatura conoscono il contesto */
function dxImeSync(d) {
  if (d.comp != null) return;
  const par = dxPar(d, d.sel.f), txt = par && par.k === 'p' ? dxPText(par).replace(/￼/g, ' ') : '', fo = d.sel.f.o, w0 = Math.max(0, fo - 400), v = txt.slice(w0, w0 + 800);
  if (d.ime.value !== v) d.ime.value = v;
  const ao = d.sel.a.s === d.sel.f.s && d.sel.a.p === d.sel.f.p ? clamp(d.sel.a.o - w0, 0, v.length) : fo - w0, fo2 = fo - w0;
  if (document.activeElement === d.ime) d.ime.setSelectionRange(Math.min(ao, fo2), Math.max(ao, fo2), ao > fo2 ? 'backward' : 'forward');
  d.ime.setAttribute('aria-readonly', String(!!d.ro || d.mode === 'lettura'));
}
function dxImeWire(d) {
  const t = d.ime;
  t.addEventListener('keydown', (e) => {
    if (e.isComposing || e.keyCode === 229) return;
    const k = e.key, mod = e.ctrlKey || e.metaKey, kl = k.toLowerCase(), was = d.escTab; d.escTab = false;
    const stop = () => { e.preventDefault(); e.stopPropagation(); };
    if (k === 'Tab' && was) return;   /* Esc e poi Tab: si esce dal documento con la tastiera */
    if (dxKey(d, e)) { stop(); return; }   /* le scorciatoie dei comandi (docx-cmd.js) */
    if (mod && !e.altKey && (kl === 'z' || kl === 'y')) { stop(); dxUndo(d, kl === 'y' || e.shiftKey ? 1 : -1); return; }
    if (mod && !e.altKey && !e.shiftKey && kl === 'a') { stop(); dxSelectAll(d); return; }
    if (d.mode === 'lettura') { if (dxLookKey(d, e)) stop(); return; }
    if (dxNav(d, e)) { stop(); return; }
    if (k === 'Escape') { if (d.obj) { stop(); dxObjPick(d, null); } else if (d.hf) { stop(); dxHFOff(d); } else if (!d.find && !d.tool) d.escTab = true; return; }
    if (k === 'Enter' && !mod && !e.altKey) { stop(); dxEnter(d, e.shiftKey); return; }
    if (k === 'Tab' && !mod && !e.altKey) { stop(); dxTab(d, e.shiftKey); return; }
    if ((k === 'Backspace' || k === 'Delete') && !e.altKey) { stop(); dxDel(d, k === 'Backspace' ? -1 : 1, mod ? 'word' : null); }
  });
  /* tutto il resto arriva come intenzione: lettere, dettatura, tastiere del telefono */
  t.addEventListener('beforeinput', (e) => {
    const it = e.inputType; if (it === 'insertCompositionText') return;   /* l'IME: si mostra in .dx-pre, si scrive alla fine */
    e.preventDefault();
    if (d.tool && it.startsWith('insert')) dxTool(d, null);   /* scrivere con un attrezzo in mano: si torna a scrivere */
    if (it === 'insertText' || it === 'insertReplacementText' || it === 'insertFromDrop') dxType(d, e.data ?? (e.dataTransfer ? e.dataTransfer.getData('text/plain') : ''));
    else if (it === 'insertParagraph') dxEnter(d); else if (it === 'insertLineBreak') dxEnter(d, true);
    else if (it.startsWith('delete')) dxDel(d, it.includes('Backward') ? -1 : 1, it.includes('Word') ? 'word' : null);
    else if (it === 'historyUndo') dxUndo(d, -1); else if (it === 'historyRedo') dxUndo(d, 1);
  });
  t.addEventListener('compositionstart', () => { if (!dxColl(d)) dxDel(d, -1); d.comp = ''; d.pre.hidden = false; dxOver(d); });
  t.addEventListener('compositionupdate', (e) => { d.comp = e.data || ''; d.pre.textContent = d.comp; });
  t.addEventListener('compositionend', (e) => { d.comp = null; d.pre.hidden = true; d.pre.textContent = ''; if (e.data) dxType(d, e.data); else dxImeSync(d); });
  t.addEventListener('copy', (e) => dxClip(d, e, false));
  t.addEventListener('cut', (e) => { if (d.ro || d.mode === 'lettura') { dxClip(d, e, false); return; } dxClip(d, e, true); });
  t.addEventListener('paste', (e) => dxPaste(d, e));
  t.addEventListener('focus', () => { d.el.dataset.focus = ''; dxImeSync(d); });
  t.addEventListener('blur', () => { delete d.el.dataset.focus; d.escTab = false; });
}

/* ——— il puntatore ——— */
/* il punto sotto il puntatore: la pagina e le coordinate in punti dentro di lei */
function dxPt(d, e) {
  const r = d.stage.getBoundingClientRect(), X = (e.clientX - r.left) / d.u, Y = (e.clientY - r.top) / d.u, P = d.L.pages; let pg = 0;
  while (pg < P.length - 1 && Y > d.top[pg] + P[pg].h + DX_GAP / 2) pg++;
  return { pg, x: X, y: Y - d.top[pg], X, Y };
}
/* l'oggetto sotto il punto: dentro una casella di testo si scrive, sul suo bordo la si prende */
function dxObjAt(d, pt) {
  const L = d.L; let behind = null;
  for (const id in L.objs) {
    const o = L.objs[id]; if (o.k === 'ink' || o.pg !== pt.pg || pt.x < o.x || pt.x > o.x + o.w || pt.y < o.y || pt.y > o.y + o.h) continue;
    if (o.k === 'tb' && pt.x > o.x + 5 && pt.x < o.x + o.w - 5 && pt.y > o.y + 5 && pt.y < o.y + o.h - 5) return null;
    /* un oggetto dietro al testo si prende solo dove non c'è una riga: sul testo si scrive */
    if (d.objs[id] && d.objs[id].wrap === 'behind') { behind = behind || id; continue; }
    return id;
  }
  if (behind && !L.pages[pt.pg].lines.some((ln) => pt.y >= ln.y && pt.y <= ln.y + ln.h && pt.x >= ln.x && pt.x <= ln.x + (ln.room || 0))) return behind;
  for (const ln of L.pages[pt.pg].lines) { if (pt.y < ln.y || pt.y > ln.y + ln.h) continue; for (const f of ln.frags) if (f.k === 'atom' && f.a === 'obj' && !f.float && pt.x >= f.x && pt.x <= f.x + f.w) return f.id; }
  return null;
}
const dxTocAt = (page, pt) => page.lines.find((l) => l.s === 'toc' && l.toc != null && pt.y >= l.y && pt.y <= l.y + l.h && pt.x >= l.x - 8 && pt.x <= (l.rx || l.x + l.room) + 8);
/* la zona di intestazione o di piè di pagina sotto il punto */
const dxHFAt = (page, y) => (page.hdrBox && y >= page.hdrBox[0] - 8 && y <= Math.max(page.top - 4, page.hdrBox[1]) ? 'hdr' : page.ftrBox && y >= Math.min(page.bottom + 4, page.ftrBox[0]) && y <= page.ftrBox[1] + 8 ? 'ftr' : null);
function dxHFOn(d, pg) { d.hf = true; d.cpg = pg; d.hfHover = null; d.el.dataset.hf = ''; dxRepaint(d); if (d.p) setHints(d.p); }
function dxHFOff(d) {
  if (!d.hf) return; d.hf = false; delete d.el.dataset.hf;
  if (dxIsHF(d.sel.f.s)) { const ln = d.L.pages[d.cpg].lines.find((l) => l.s === 'body'); dxSetSel(d, ln ? { s: 'body', p: ln.p, o: ln.o0 } : { s: 'body', p: 0, o: 0 }); } else dxChanged(d, { model: false });
  dxRepaint(d); if (d.p) setHints(d.p);
}
/* una cella presa e un trascinamento che esce dalla tabella: la tabella intera entra nella selezione */
function dxAnchorFix(d, a, f) {
  if (a.s === f.s || !dxIsCell(a.s)) return a; const c = dxCellAt(d, a.s); if (!c || c.s !== f.s) return a;
  return dxCmp(f, { p: c.p, o: 0 }) > 0 ? { s: c.s, p: c.p, o: 0 } : { s: c.s, p: c.p + 1, o: 0 };
}
/* i clic ravvicinati: `pointerdown` porta sempre detail 0 (Pointer Events, Chromium e WebKit), quindi il doppio e il triplo
   clic si contano qui: entro 500 ms e 5 px dal precedente, con lo stesso tasto */
function dxClicks(d, e) {
  const c = d.clk, near = c && e.timeStamp - c.t < 500 && e.button === c.b && Math.hypot(e.clientX - c.x, e.clientY - c.y) < 5;
  d.clk = { t: e.timeStamp, x: e.clientX, y: e.clientY, b: e.button, n: near ? c.n + 1 : 1 };
  return d.clk.n;
}
function dxDown(d, e) {
  if (!d.L || d.broken) return;
  const clicks = dxClicks(d, e), pt = dxPt(d, e), L = d.L, page = L.pages[pt.pg], look = d.mode === 'lettura';
  if (d.tool) { dxInkDown(d, e, pt); return; }
  const h = e.target.closest('[data-h]'); if (h || e.target.closest('.dx-frame')) { e.preventDefault(); dxObjSize(d, e, h ? h.dataset.h : null); return; }
  const hfOn = d.hf, inHF = L.paged && !look ? dxHFAt(page, pt.y) : null, hit0 = dxHitAt(L, pt.pg, pt.x, pt.y, hfOn && !!inHF);
  if (e.button === 2) { if (hit0 && !dxInSel(d, hit0)) dxSetSel(d, hit0, hit0, { reveal: false }); dxFocus(d); return; }   /* il menu del clic destro agisce lì dove hai cliccato */
  if (e.button !== 0) return;
  if (e.pointerType === 'touch') { dxTouch(d, e, pt); return; }
  e.preventDefault(); dxFocus(d);
  const toc = dxTocAt(page, pt); if (toc && !e.shiftKey) { dxGo(d, L.heads.find((h) => h.p === toc.toc)); return; }
  const ob = !look && !hfOn && dxObjAt(d, pt);
  if (ob) { dxObjPick(d, ob); if (d.objs[ob] && d.objs[ob].k !== 'eq') dxObjSize(d, e, null); return; }
  if (d.obj) dxObjPick(d, null);
  if (hfOn && !inHF) dxHFOff(d);
  else if (!hfOn && inHF && clicks >= 2) { dxHFOn(d, pt.pg); }
  const hf = d.hf && !!inHF; if (d.hf) d.cpg = pt.pg;
  const hit = hf === (hfOn && !!inHF) ? hit0 : dxHitAt(L, pt.pg, pt.x, pt.y, hf); if (!hit) return;
  const pos = { s: hit.s, p: hit.p, o: hit.o };
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey) { const r = dxRunAt(dxPar(d, pos), pos.o, false); if (r && r.link) { dxLinkGo(d, r.link); return; } }
  const unit = e.shiftKey ? null : clicks === 2 ? 'word' : clicks >= 3 ? 'par' : null;
  const span = (q) => { const par = dxPar(d, q); if (unit === 'word') { const [x, y] = dxWordAt(par, q.o); return [{ ...q, o: x }, { ...q, o: y }]; } if (unit === 'par') return [{ ...q, o: 0 }, { ...q, o: dxPLen(par) }]; return [q, q]; };
  const [s0, s1] = span(pos);
  if (e.shiftKey) dxSetSel(d, d.sel.a, pos, { reveal: false }); else dxSetSel(d, unit ? s0 : pos, unit ? s1 : pos, { reveal: false });
  /* il trascinamento: si estende a parole o paragrafi interi se è cominciato con un doppio o triplo clic */
  const A0 = { ...d.sel.a }, A1 = unit ? s1 : { ...d.sel.a }; let last = e, raf = 0;
  const step = () => {
    raf = 0; const p = dxPt(d, last), q = dxHitAt(d.L, p.pg, p.x, p.y, hf); if (!q) return;
    const qp = { s: q.s, p: q.p, o: q.o }, [q0, q1] = span(qp), back = qp.s === A0.s && dxCmp(qp, A0) < 0;
    const a = unit ? (back ? A1 : A0) : A0, f = unit ? (back ? q0 : q1) : qp;
    dxSetSel(d, dxAnchorFix(d, a, f), f, { reveal: false });
  };
  const auto = () => {
    const r = d.scroll.getBoundingClientRect(), y = last.clientY, v = y < r.top + 24 ? y - r.top - 24 : y > r.bottom - 24 ? y - r.bottom + 24 : 0;
    if (v) { d.scroll.scrollTop += clamp(v, -40, 40) * 0.6; step(); }
    d.dragRaf = requestAnimationFrame(auto);
  };
  const move = (ev) => { last = ev; if (!raf) raf = requestAnimationFrame(step); };
  const up = () => { d.stage.removeEventListener('pointermove', move); d.stage.removeEventListener('pointerup', up); d.stage.removeEventListener('pointercancel', up); cancelAnimationFrame(d.dragRaf); cancelAnimationFrame(raf); d.drag = false; if (!dxColl(d)) setTimeout(() => dxMini(d), 0); };
  d.drag = true; d.stage.setPointerCapture(e.pointerId); d.stage.addEventListener('pointermove', move); d.stage.addEventListener('pointerup', up); d.stage.addEventListener('pointercancel', up);
  d.dragRaf = requestAnimationFrame(auto);
}
/* col dito: si scorre come sempre; un tocco fermo mette il cursore, una pressione lunga prende la parola */
function dxTouch(d, e, pt) {
  const x0 = e.clientX, y0 = e.clientY; let moved = false;
  const lp = setTimeout(() => { if (moved) return; const h = dxHitAt(d.L, pt.pg, pt.x, pt.y, d.hf); if (!h) return; const [x, y] = dxWordAt(dxPar(d, h), h.o); dxSetSel(d, { ...h, o: x }, { ...h, o: y }); dxFocus(d); dxMini(d); moved = true; }, 500);
  const mv = (ev) => { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) > 8) moved = true; };
  const end = (ev) => {
    clearTimeout(lp); d.stage.removeEventListener('pointermove', mv); d.stage.removeEventListener('pointerup', end); d.stage.removeEventListener('pointercancel', end);
    if (moved || ev.type === 'pointercancel') return;
    const h = dxHitAt(d.L, pt.pg, pt.x, pt.y, d.hf); if (h) { dxSetSel(d, h); dxFocus(d); }
  };
  d.stage.addEventListener('pointermove', mv); d.stage.addEventListener('pointerup', end); d.stage.addEventListener('pointercancel', end);
}
/* passando sopra: la forma del puntatore e l'etichetta dell'intestazione */
function dxHover(d, e) {
  if (e.buttons || !d.L || d.tool || d.drag) return; d.hv = e; if (d.hvr) return;
  d.hvr = requestAnimationFrame(() => {
    d.hvr = 0; const ev = d.hv, pt = dxPt(d, ev), page = d.L.pages[pt.pg]; if (!page) return;
    const look = d.mode === 'lettura', hfk = d.L.paged && !look && !d.hf ? dxHFAt(page, pt.y) : null, ob = !look && !d.hf && dxObjAt(d, pt);
    let cur = 'text';
    if (dxTocAt(page, pt)) cur = 'pointer'; else if (ob) cur = 'move'; else if (hfk) cur = 'default';
    else if (ev.ctrlKey || ev.metaKey) { const h = dxHitAt(d.L, pt.pg, pt.x, pt.y, d.hf), r = h && dxRunAt(dxPar(d, h), h.o, false); if (r && r.link) cur = 'pointer'; }
    if (d.stage.dataset.cur !== cur) d.stage.dataset.cur = cur;
    const hv = hfk ? `${pt.pg}:${hfk}` : '', now = d.hfHover ? `${d.hfHover.pg}:${d.hfHover.k}` : '';
    if (hv !== now) { d.hfHover = hfk ? { pg: pt.pg, k: hfk } : null; dxOver(d); }
  });
}

/* ——— la copia per i lettori di schermo: titoli, elenchi, tabelle, note, revisioni ——— */
function dxMirror(d) {
  if (!d.on) return;
  const look = d.mode === 'lettura', notes = d.L ? d.L.notes : dxNotes(d), refs = [];
  const runs = (par) => par.runs.map((r) => {
    if (r.a === 'fn' || r.a === 'en') { const n = (r.a === 'fn' ? notes.fn : notes.en).get(r.id) || ''; refs.push(`${r.a}:${r.id}`); return `<sup>${r.a === 'en' ? dxRoman(n) : n}</sup>`; }
    if (r.a === 'obj') { const o = d.objs[r.id]; return !o || o.k === 'ink' ? '' : o.k === 'tb' ? `<aside>${story(`tb:${r.id}`)}</aside>` : `<span>[${o.k === 'eq' ? `equazione: ${esc(o.src || '')}` : o.k === 'img' ? `immagine${o.alt ? `: ${esc(o.alt)}` : ''}` : o.k === 'svg' ? `disegno${o.alt ? `: ${esc(o.alt)}` : ''}` : 'forma'}]</span>`; }
    if (r.a === 'pg') return '<span>[numero di pagina]</span>';
    if (r.a) return '';
    const t = esc(r.t).replace(/\n/g, '<br>').replace(/\t/g, ' ');
    if (r.rev && r.rev.k === 'del') return look ? '' : `<del>${t}</del>`;
    if (r.rev) return look ? t : `<ins>${t}</ins>`;
    return r.link ? `<a>${t}</a>` : t;
  }).join('');
  function story(s) {
    let html = '', list = null;
    for (const b of d.S[s] || []) {
      const lt = b.k === 'p' && b.list ? (b.list.t === 'ol' ? 'ol' : 'ul') : null;
      if (list && lt !== list) { html += `</${list}>`; list = null; }
      if (lt && !list) { html += `<${lt}>`; list = lt; }
      if (b.k === 'p') { const lv = dxStyle(d, b.st).lvl, t = runs(b); html += lt ? `<li>${t}</li>` : lv ? `<h${lv + 1}>${t}</h${lv + 1}>` : `<p>${t}</p>`; }
      else if (b.k === 'tbl') html += `<table>${b.rows.map((row, i) => `<tr>${row.map((c) => (i < (b.head || 0) ? `<th>${story(c)}</th>` : `<td>${story(c)}</td>`)).join('')}</tr>`).join('')}</table>`;
    }
    return list ? `${html}</${list}>` : html;
  }
  let html = story('body');
  const fn = refs.filter((x) => x.startsWith('fn:')), en = refs.filter((x) => x.startsWith('en:'));
  if (fn.length) html += `<section aria-label="Note a piè di pagina"><ol>${fn.map((s) => `<li>${story(s)}</li>`).join('')}</ol></section>`;
  if (en.length) html += `<section aria-label="Note di chiusura"><ol type="i">${en.map((s) => `<li>${story(s)}</li>`).join('')}</ol></section>`;
  if (d.flow._h !== html) { d.flow.innerHTML = html; d.flow._h = html; }
}

/* ——— le fasce sopra il documento: sola lettura, parti conservate ——— */
function dxBands(d) {
  const n = N[d.id]; let h = '';
  if (d.ro) h = `<div class="dx-band" data-k="ro">${ic('lock')}<span><b>${esc(n.t)}</b> si legge soltanto: Fub non riscrive i file ${DX_FMT[d.fmt]}. L'originale resta com'è.</span><button type="button" class="bb" data-dx-copy>${ic('f-docx')}<span>Salva una copia .docx</span></button></div>`;
  else if (d.kept.length && !d.keptOff) h = `<div class="dx-band" data-k="kept">${ic('warn')}<span>${d.kept.length === 1 ? 'Una parte del file' : `${d.kept.length} parti del file`} che Fub non sa ancora mostrare ${d.kept.length === 1 ? 'resta' : 'restano'} com'era quando salvi.</span><button type="button" class="bb" data-dx-kept aria-haspopup="dialog">Quali?</button><button type="button" class="bb icon" data-dx-band-off aria-label="Ho capito" data-tip="Ho capito">${ic('close')}</button></div>`;
  if (d.bands._h !== h) { d.bands.innerHTML = h; d.bands._h = h; }
  d.bands.hidden = !h;
}
function dxBandClick(d, e) {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.dxCopy !== undefined) dxSaveCopy(d);
  else if (b.dataset.dxBandOff !== undefined) { const el = d.bands.firstChild; d.keptOff = true; done(tween(el, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }), () => dxBands(d)); }
  else if (b.dataset.dxKept !== undefined) ofPop(b, (el) => { el.innerHTML = `<div class="dx-kept"><h4>Conservate così come sono</h4><ul>${d.kept.map(([w, where]) => `<li><b>${esc(w)}</b><small>${esc(where)}</small></li>`).join('')}</ul><p>Le salvo identiche, byte per byte. Se le cambi con Word, Fub tiene le modifiche di Word.</p></div>`; }, { label: 'Parti conservate', cls: 'dx-kept-pop' });
}
/* un file nuovo accanto all'originale, che l'albero mostra subito */
function dxNewFile(d, t, src) {
  const nid = `${d.id}-${(++S.untitled).toString(36)}`, n = N[d.id];
  N[nid] = { t, view: 'docx', ico: 'f-docx', info: '', path: n.path, dir: n.dir }; DX_SAMPLES[nid] = () => src;
  const dir = n.path && n.path.length && findDir(dirKey(n.path)), list = dir ? dir[2] : ROOT, i = list.indexOf(d.id); list.splice(i >= 0 ? i + 1 : list.length, 0, nid);
  renderSide(true); show(nid); return nid;
}
function dxSaveCopy(d) {
  const t = N[d.id].t.replace(/\.\w+$/, '.docx'), src = { S: structuredClone(d.S), objs: structuredClone(d.objs), comments: structuredClone(d.comments), kept: [], last: structuredClone(d.last), set: { paper: d.paper, land: d.land, marg: d.marg, head: d.head, foot: d.foot, pnum: d.pnum } };
  dxNewFile(d, t, src); toast(`Ho salvato <b>${esc(t)}</b> accanto all'originale: questa copia si può cambiare.`);
}
/* il file danneggiato: non si apre, ma il testo che si legge ancora si recupera in una copia */
const dxRescued = () => ({
  S: { body: [dxP('h1', ['Preventivo allestimento']), dxP('p', ['Sala grande, dal 10 al 20 marzo 2027.']), dxP('p', ['Pareti mobili: 12 moduli da 2 m, montaggio e smontaggio compresi.']), dxP('p', ['Luci: 24 proiettori a luce calda, al massimo 50 lux sulle opere su carta.']), dxP('p', ['Totale indicativo: 8.400 euro, IVA esclusa.']), dxP('p', [dxR('[qui c\'era una tabella che non si è potuta leggere]', { i: true, c: '#57625b' })])], 'hdr:1': [dxP('p', [''])], 'ftr:1': [dxP('p', [''])] },
  objs: {}, comments: [], kept: [], last: { cols: 1, restart: false, hdr: 'hdr:1', ftr: 'ftr:1', start: 'page' }, set: { paper: 'a4', land: false, marg: 'normal', head: false, foot: false, pnum: 'center' },
});
function dxBrokenCard(d) {
  return `<div class="dx-err" role="alert">${ic('warn', 28)}<h3>Questo documento non si apre</h3><p>Nel file <b>${esc(N[d.id].t)}</b> manca il testo principale (la parte che Word chiama <code>word/document.xml</code>): forse la copia si è interrotta. Fub non l'ha toccato.</p><div class="dx-err-do"><button type="button" class="of-btn go" data-dx-rescue>${ic('f-docx')}<span>Recupera il testo</span></button><button type="button" class="of-btn" data-dx-retry>Riprova</button></div><small>Il testo che si legge ancora va in una copia nuova, accanto. Il file danneggiato resta com'è.</small></div>`;
}

/* ——— per il resto di Fub: la barra di stato, i modi, l'albero, lo scambiatore ——— */
function docxWords(p) {
  const d = dxOf(p); if (!d || d.broken) return ''; const w = `${d.st && d.st.sel ? `${d.st.sel} di ` : ''}${d.words.toLocaleString('it-IT')} parol${d.words === 1 ? 'a' : 'e'}`;
  return dxPaged(d) ? `Pagina ${d.at + 1} di ${d.pages} · ${w}` : w;
}
const docxHints = (p) => { const d = dxOf(p); return !d || d.broken ? '' : d.inkSel ? '<kbd>Canc</kbd> elimina i segni presi · trascina il riquadro per spostarli · <kbd>Esc</kbd> lascia' : d.tool ? '<kbd>P</kbd> penna · <kbd>Maiusc P</kbd> evidenziatore · <kbd>E</kbd> gomma · <kbd>Maiusc V</kbd> lazo · <kbd>Esc</kbd> torna a scrivere' : d.mode === 'lettura' ? '<kbd>Ctrl F</kbd> cerca · <kbd>Ctrl</kbd> + rotella ingrandisce' : d.hf ? '<kbd>Esc</kbd> torna al testo · ciò che scrivi qui si ripete su ogni pagina della sezione' : d.track ? 'Si registrano le modifiche: ciò che scrivi e togli resta segnato' : '<kbd>Ctrl F</kbd> cerca · <kbd>Ctrl K</kbd> link · <kbd>Ctrl ↵</kbd> pagina nuova · <kbd>Ctrl Alt M</kbd> commento'; };
const docxScroller = (p) => { const d = dxOf(p); return d ? d.scroll : null; };
function docxMode(p, m) {
  const d = dxOf(p); if (!d) return 'pagina'; if (m === undefined || m === d.mode) return d.mode;
  const from = d.mode; d.mode = m; d.el.dataset.mode = m;
  dxMiniOff(d); ofPopOff(); dxObjPick(d, null); if (m === 'lettura') { dxInkStop(d); dxTool(d, null); } if (m !== 'pagina') dxHFOff(d); dxFindSync(d);
  d.bar.say(m === 'lettura' ? `${ic('owl')}<span>Lettura: il documento com'è, senza segni di revisione. Si guarda e si cerca.</span>` : '');
  if (dxPaged(d) !== (from !== 'scrittura')) { d.scroll.scrollTop = 0; if (dxPaged(d) && d.zm !== 'free') d.z = dxFit(d, d.zm); }
  dxTone(d); dxLay(d); dxRead(d); dxImeSync(d); dxkShow(d); setHints(p);
  if (!reduced()) spring(d.stage, 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${8 * (1 - v)}px)` }));
  return m;
}
function dxMake(id) {
  const n = N[id], fmt = dxFmtOf(id), broken = !!n.broken, src = broken ? dxRescued() : (DX_SAMPLES[id] || dxSampleLettera)();
  const d = DX[id] = {
    id, fmt, ro: fmt === 'rtf' || fmt === 'doc', broken, S: src.S, objs: src.objs, styles: dxStyles0(), comments: src.comments, kept: src.kept, last: src.last, ...src.set,
    z: 1, zs: 1, zm: 'auto', adapt: true, mode: 'pagina', track: false, sel: { a: { s: 'body', p: 0, o: 0 }, f: { s: 'body', p: 0, o: 0 } }, hist: [], hi: 0, seq: 100,
    pages: 0, at: 0, words: 0, revN: 0, tool: null, lastTool: null, lastInk: '#d93a2b', lastHl: '#ffe66b', st: {}, on: false, cmOn: null, cmOpen: null,
    lv: 0, mv: 0, pv: [], top: [], hf: false, cpg: 0, gx: null, obj: null, pend: null, L: null, comp: null,
  };
  d.sel = { a: dxPeer(d, 'body', 0, 1), f: dxPeer(d, 'body', 0, 1) };
  dxInkSeed(d); d.hist = [dxSnap(d)]; d.words = dxCountWords(dxPlain(d)); d.revN = dxRevs(d).length;
  const el = d.el = document.createElement('div'); el.className = 'dx'; el.dataset.mode = d.mode; el.dataset.fmt = fmt; if (d.ro) el.dataset.ro = ''; if (broken) el.dataset.broken = '';
  d._barSpec = dxBarSpec(d);
  d.bar = ofBar(d._barSpec);
  el.innerHTML = `<div class="dx-bands" hidden></div><div class="dx-body"><div class="dx-scroll" tabindex="-1"><div class="dx-stage" data-cur="text"><div class="dx-papers" aria-hidden="true"></div><div class="dx-over" aria-hidden="true"><div class="dx-sels"></div><div class="dx-hits"></div><i class="dx-r dx-caret" hidden></i><span class="dx-r dx-pre" hidden></span><div class="dx-hfz"></div></div><div class="dx-marks"></div><textarea class="dx-ime" rows="1" aria-label="${esc(n.t)}" aria-roledescription="documento" aria-multiline="true" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></div></div><canvas class="dx-inkl ink-live" aria-hidden="true"></canvas><div class="dx-flow sr-only" role="document" aria-label="${esc(n.t)}: il testo per i lettori di schermo"></div><div class="dx-load" aria-live="polite"><div class="dx-load-pg"><i></i><i></i><i></i><i></i><i></i><i></i></div><span>Apro <b>${esc(n.t)}</b>…</span></div></div>${broken ? dxBrokenCard(d) : ''}`;   /* il riquadro del file rotto sta fuori dal corpo, che resta nascosto */
  el.prepend(d.bar.el);
  const q = (s) => $(s, el);
  Object.assign(d, { bands: q('.dx-bands'), body: q('.dx-body'), scroll: q('.dx-scroll'), stage: q('.dx-stage'), papers: q('.dx-papers'), over: q('.dx-over'), sels: q('.dx-sels'), hits: q('.dx-hits'), caret: q('.dx-caret'), pre: q('.dx-pre'), hfz: q('.dx-hfz'), inkl: q('.dx-inkl'), marks: q('.dx-marks'), ime: q('.dx-ime'), flow: q('.dx-flow'), load: q('.dx-load') });
  d.$frame = () => $('.dx-frame', d.hfz);
  dxImeWire(d);
  d.stage.addEventListener('pointerdown', (e) => dxDown(d, e));
  d.stage.addEventListener('pointermove', (e) => dxHover(d, e));
  d.stage.addEventListener('pointerleave', () => { if (d.hfHover) { d.hfHover = null; dxOver(d); } });
  d.stage.addEventListener('contextmenu', (e) => { if (!d.tool) citeDocxMenu(d, e); });
  d.marks.addEventListener('click', (e) => { const b = e.target.closest('[data-cm-open]'); if (b) dxThread(d, b.dataset.cmOpen, b); });
  d.marks.addEventListener('pointerdown', (e) => e.stopPropagation());
  d.bands.addEventListener('click', (e) => dxBandClick(d, e));
  el.addEventListener('click', (e) => {   /* il riquadro del file rotto sta accanto al corpo, non dentro */
    if (e.target.closest('[data-dx-retry]')) { const b = e.target.closest('button'); b.disabled = true; setTimeout(() => { b.disabled = false; toast('Ancora niente: il file è danneggiato allo stesso modo. Prova a recuperare il testo.'); }, 600); }
    else if (e.target.closest('[data-dx-rescue]')) { const t = N[id].t.replace(/\.\w+$/, ' (recuperato).docx'); dxNewFile(d, t, dxRescued()); toast(`Ho recuperato il testo in <b>${esc(t)}</b>. Il file danneggiato resta com'è.`); }
  });
  d.scroll.addEventListener('scroll', () => { dxMiniOff(d); if (d.sc) return; d.sc = requestAnimationFrame(() => { d.sc = 0; dxPaintVis(d); dxAtNow(d); }); }, { passive: true });
  d.scroll.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); if (d.zstop) { d.zstop(); d.zstop = null; } dxZoomSet(d, (dxPaged(d) ? d.z : d.zs) * Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  d.scroll.addEventListener('pointerdown', (e) => { if (e.target === d.scroll) { if (d.obj) dxObjPick(d, null); if (!d.broken) { e.preventDefault(); dxFocus(d); } } });
  el.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && !e.altKey && !e.shiftKey && (k === 'f' || k === 'h')) { e.preventDefault(); e.stopPropagation(); dxFindOpen(d, k === 'h'); }
    else if (mod && !e.altKey && (k === 'z' || k === 'y') && !e.target.closest('input, textarea')) { e.preventDefault(); e.stopPropagation(); dxUndo(d, k === 'y' || e.shiftKey ? 1 : -1); }
    else if (e.key === 'Escape' && d.find) { e.stopPropagation(); dxFindOff(d); }
  });
  dxInkWire(d); d.k = dxkMake(d);
  if (typeof fbAttachOffice === 'function') fbAttachOffice('docx', d, d.bar, d._barSpec);
  d.rz = new ResizeObserver(() => { if (!d.on) return; const w = d.scroll.clientWidth; if (!w || w === d.cw) return; d.cw = w; if (dxPaged(d) && d.zm !== 'free') d.z = dxFit(d, d.zm); dxLay(d); });
  return d;
}
function docxMount(p, id) {
  const d = DX[id] || dxMake(id); d.p = p; d.on = true; d.cw = 0; dxTone(d); dxkLive.add(d.k); dxBands(d);
  d.rz.observe(d.scroll);
  /* la prima apertura: il motore legge il file e impagina; nel frattempo le pagine si annunciano */
  if (!d.opened && !d.broken) { d.opened = true; d.el.dataset.loading = ''; setTimeout(() => { delete d.el.dataset.loading; if (d.on && !reduced()) spring(d.stage, 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${6 * (1 - v)}px)` })); }, 380); }
  requestAnimationFrame(() => {
    if (!d.el.isConnected) return; if (dxPaged(d) && d.zm !== 'free') d.z = dxFit(d, d.zm);
    dxLay(d); dxRead(d); dxImeSync(d); d.bar.fit(); d.bar.place(false); setHints(p);
    const a = document.activeElement; if (p === FOCUS && !d.broken && (!a || a === document.body || p.el.contains(a))) dxFocus(d);
  });
  return d.el;
}
function docxLeave(p, keep) { for (const id in DX) { const d = DX[id]; if (d.p === p && d.on && id !== keep) { d.on = false; d.rz.disconnect(); dxInkStop(d); dxMiniOff(d); dxFindOff(d); pdkPopOff(d.k); dxkLive.delete(d.k); } } }
const docxInfo = (id) => { const d = DX[id]; return N[id].broken ? 'danneggiato' : d && d.pages ? `${d.pages} ${d.pages === 1 ? 'pagina' : 'pagine'} · ${d.words.toLocaleString('it-IT')} parole` : N[id].info; };
/* la miniatura per lo scambiatore: la prima pagina, sulla carta bianca del giorno */
function docxThumb(id) {
  if (N[id].broken) return `<div class="dx-th" data-broken>${ic('warn', 22)}</div>`;
  const d = DX[id] || dxMake(id);
  if (d.thv !== d.mv || !d.thumb) {
    const t = Object.create(d); t.mode = 'pagina'; t.hf = false; t.cmOn = null; t.L = dxLayout(t);
    const cv = document.createElement('canvas'); dxPaint(t, 0, { cv }, 0.34, DX_TH_DAY); d.thumb = cv.toDataURL('image/png'); d.thv = d.mv;
  }
  return `<div class="dx-th"><img src="${d.thumb}" alt=""></div>`;
}
const dxToneAll = () => { for (const id in DX) dxTone(DX[id]); };
new MutationObserver(dxToneAll).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', dxToneAll);
/* i caratteri arrivati: le misure fatte con quelli di riserva non valgono più */
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { dxMW.clear(); for (const id in DX) { const d = DX[id]; d.thumb = null; if (d.on) dxLay(d); else d.L = null; } });
