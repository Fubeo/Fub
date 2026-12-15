/* ——— I segni a mano nel documento di testo (v31) ———
   Un segno è un oggetto del documento come un'immagine davanti al testo: `d.objs[id] = { k: 'ink', pen, c, s, pts, f?, t?,
   poly?, wrap, x, y, w, h }`, ancorato con un atomo al paragrafo del corpo vicino a dove l'hai scritto. Così si sposta col
   suo paragrafo quando il testo cambia, va nella storia con tutto il resto (un tratto = un passo di Annulla), e il
   salvataggio lo innesta nel file come disegno a mano. I punti sono relativi al riquadro del segno; `x`, `y` sono la
   distanza dall'inizio del paragrafo, come per gli altri oggetti ancorati. L'evidenziatore sta dietro al testo, la penna
   davanti. La pagina li dipinge (docx-paint.js); il canvas vivo `.dx-inkl`, grande quanto la vista, mostra solo il
   tratto che stai facendo, i segni che sposti col lazo e quelli che si riscrivono. `.dx-scroll` riempie `.dx-body`, il
   canvas vivo le sta sopra (fuori dallo scorrimento: non si allunga con il documento).

   Gli attrezzi sono quelli del PDF (pdf-tools.js), con le stesse misure: penna ed evidenziatore con la forma automatica e
   Maiusc che tiene dritto, la gomma che toglie tratti interi (attenuati finché non alzi), il lazo che prende i segni e
   le forme davanti al testo, con la sua barretta. La gomma toglie solo l'inchiostro, come in Word. */

const DX_NS = 'http://www.w3.org/2000/svg';
const dxNum = (id) => parseInt(id.slice(1), 10) || 0;
/* i segni del documento, nell'ordine in cui sono nati; solo quelli ancorati (un segno il cui paragrafo è stato tolto col
   testo non c'è più, finché Annulla non lo riporta) */
const dxInkIds = (d) => Object.keys(d.objs).filter((id) => d.objs[id].k === 'ink' && (!d.L || d.L.objs[id])).sort((a, b) => dxNum(a) - dxNum(b));
/* ciò che il lazo può prendere: i segni (se si vedono) e le forme davanti o dietro al testo */
const dxSegIds = (d) => Object.keys(d.objs).filter((id) => { const ob = d.objs[id]; return !!d.L && !!d.L.objs[id] && (ob.k === 'ink' ? !d.inkHide : ob.k === 'sh' && dxFree(ob)); }).sort((a, b) => dxNum(a) - dxNum(b));
const dxIsHi = (ob) => ob.k === 'ink' && inkPen(ob) === 'hi';

/* ——— l'ancora: il paragrafo del corpo a cui si lega un segno ———
   Il paragrafo che comincia più in basso, sopra il punto, sulla stessa pagina; se sulla pagina non ce n'è uno sopra, il
   primo della pagina; se la pagina non ne comincia nessuno, l'ultimo delle pagine prima. */
function dxInkHome(d, pg, y) {
  const P = d.L.ptop; let best = -1, by = -Infinity, first = -1, fy = Infinity, prev = -1;
  for (const k in P) {
    const t = P[k], p = +k;
    if (t.pg === pg) { if (t.y <= y && t.y > by) { by = t.y; best = p; } if (t.y < fy) { fy = t.y; first = p; } }
    else if (t.pg < pg && p > prev) prev = p;
  }
  return best >= 0 ? best : first >= 0 ? first : prev >= 0 ? prev : 0;
}
/* dove cade un punto della pagina rispetto al suo paragrafo: { p, x, y } (y su carta continua, anche oltre la pagina) */
function dxInkSpot(d, pg, x0, y0) {
  if (!d.L) return null; const p = dxInkHome(d, pg, y0), t = d.L.ptop[p]; if (!t) return null;
  return { p, x: x0 - t.x, y: (d.top[pg] + y0) - (d.top[t.pg] + t.y) };
}
/* l'atomo dell'ancora va all'inizio del paragrafo; il cursore in quel paragrafo scala di un posto */
function dxInkPut(d, id, p) {
  const par = d.S.body[p]; if (!par || par.k !== 'p') return false;
  par.runs.splice(dxCut(par, 0), 0, dxAtom('obj', id)); dxNorm(par);
  for (const q of new Set([d.sel.a, d.sel.f])) if (q.s === 'body' && q.p === p) q.o++;
  return true;
}
/* toglie gli atomi di questi oggetti, ovunque siano; il cursore torna indietro di quanti ne aveva prima */
function dxInkDrop(d, ids) {
  const set = ids instanceof Set ? ids : new Set(ids);
  dxWalk(d, (par, s, p) => {
    let o = 0; const cut = [];
    for (const r of par.runs) { if (r.a === 'obj' && set.has(r.id)) cut.push(o); o += r.t.length; }
    if (!cut.length) return;
    par.runs = par.runs.filter((r) => !(r.a === 'obj' && set.has(r.id))); dxNorm(par);
    for (const q of new Set([d.sel.a, d.sel.f])) if (q.s === s && q.p === p) q.o -= cut.filter((x) => x < q.o).length;
  });
}
function dxInkKill(d, ids) { dxInkDrop(d, ids); for (const id of ids) delete d.objs[id]; }
const dxInkPara = (d, id) => d.S.body.findIndex((b) => b.k === 'p' && b.runs.some((r) => r.a === 'obj' && r.id === id));

/* ——— dal tratto all'oggetto ———
   `it` è un tratto { pen, c, s, pts, f?, t?, poly? } o una forma riconosciuta { sh, c, s }, in coordinate qualunque;
   l'oggetto che torna ha `x`, `y` nelle stesse coordinate (chi lo posa le porta al paragrafo) */
function dxMakeOb(it) {
  const r = (x) => +x.toFixed(2);
  if (it.sh) {
    const sh = it.sh, line = sh.k === 'line' || sh.k === 'arrow';
    const x = line ? Math.min(sh.x, sh.x2) : sh.x, y = line ? Math.min(sh.y, sh.y2) : sh.y, w = line ? Math.abs(sh.x2 - sh.x) : sh.w, h = line ? Math.abs(sh.y2 - sh.y) : sh.h;
    const ob = { k: 'sh', shape: sh.k, c: it.c, fill: '', lw: it.s, wrap: 'front', x, y, w: r(line ? w : Math.max(w, 1)), h: r(line ? h : Math.max(h, 1)) };
    if (line && sh.x > sh.x2) ob.fx = true;
    if (line && sh.y > sh.y2) ob.fy = true;
    return ob;
  }
  const b = inkBounds(it.pts), ob = { k: 'ink', pen: it.pen, c: it.c, s: it.s, pts: it.pts.map((v, i) => r(v - b[i % 2])), wrap: it.pen === 'hi' ? 'behind' : 'front', x: b[0], y: b[1], w: r(Math.max(b[2] - b[0], 0.5)), h: r(Math.max(b[3] - b[1], 0.5)) };
  if (it.f) ob.f = it.f;
  if (it.t) ob.t = it.t;
  if (it.poly) ob.poly = true;
  return ob;
}
/* una forma riconosciuta mentre tieni ferma la penna: l'evidenziatore si raddrizza soltanto; rettangolo, ellisse, linea e
   freccia diventano forme del documento; triangolo e poligono restano un tratto chiuso a larghezza fissa */
function dxInkFromShape(sh, pen, st) {
  const r = (x) => +x.toFixed(2), c = st.c, s = pen === 'hi' ? st.s : clamp(st.s, 1, 6);
  if (pen === 'hi') return { pen: 'hi', c, s, pts: [sh.x, sh.y, sh.x2, sh.y2].map(r) };
  if (sh.k === 'tri' || sh.k === 'poly') return { pen, poly: true, c, s, pts: sh.pts.map(r) };
  return { sh, c, s };
}
function dxInkSet(d, ob, p) { const id = dxNewId(d, 'o'); if (!dxInkPut(d, id, p)) return null; d.objs[id] = ob; return id; }
/* posa un tratto (in punti della pagina pg) nel documento: torna il suo id */
function dxInkPlace(d, pg, it) {
  const ob = dxMakeOb(it), sp = dxInkSpot(d, pg, ob.x, ob.y); if (!sp) return null;
  ob.x = +sp.x.toFixed(2); ob.y = +sp.y.toFixed(2);
  return dxInkSet(d, ob, sp.p);
}
function dxInkAdd(d, pg, it) {
  let id = null;
  if (dxDo(d, () => { id = dxInkPlace(d, pg, it); if (!id) return false; }, { reveal: false })) dxInkFlush();
  return id;
}
/* la pagina si ridipinge subito, nello stesso compito in cui il canvas vivo si svuota: il tratto non lampeggia */
function dxInkFlush() { if (dxRaf) { cancelAnimationFrame(dxRaf); dxFlush(); } }

/* ——— il canvas vivo ———
   Sta sopra la vista, grande quanto lei; il sistema di riferimento porta i punti della pagina pg ai suoi pixel (cambia se
   si scorre a metà tratto). `.dx-scroll` riempie `.dx-body`, il palco è dentro di lei. */
function dxInkSize(d) {
  const cv = d.inkl, k = devicePixelRatio || 1, w = Math.round(cv.clientWidth * k), h = Math.round(cv.clientHeight * k);
  if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
}
/* dove sta il palco rispetto a un elemento della vista, in pixel CSS (con le frazioni: niente scarti di mezzo pixel) */
const dxInkOrg = (d, el) => { const s = d.stage.getBoundingClientRect(), b = el.getBoundingClientRect(); return [s.left - b.left - el.clientLeft, s.top - b.top - el.clientTop]; };
const dxInkFrame = (d, pg) => { const k = devicePixelRatio || 1, [ox, oy] = dxInkOrg(d, d.inkl); return [d.u * k, ox * k, (oy + d.top[pg] * d.u) * k]; };
function dxInkClear(d) { const c = d.inkl.getContext('2d'); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, d.inkl.width, d.inkl.height); }
/* il puntatore in punti della pagina pg, tenuto dentro la pagina */
function dxInkPt(d, e, pg) {
  const r = d.stage.getBoundingClientRect(), P = d.L.pages[pg], x = (e.clientX - r.left) / d.u, y = (e.clientY - r.top) / d.u - d.top[pg];
  return { x: clamp(x, 0, P.w || d.L.pw), y: clamp(y, 0, P.h) };
}
const dxInkIn = (d, pt) => { const P = d.L.pages[pt.pg]; return !!P && pt.x >= 0 && pt.y >= 0 && pt.x <= (P.w || d.L.pw) && pt.y <= P.h; };
/* un gesto: cattura il puntatore finché non lo si alza; `d.g.stop(true)` lo annulla da fuori */
function dxInkDrag(d, e, move, up, extra = {}) {
  const el = d.stage, id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { /* il puntatore non c'è già più */ }
  const mv = (ev) => { if (ev.pointerId === id) move(ev); };
  const end = (ev) => { if (ev.pointerId === id) stop(ev.type === 'pointercancel', ev); };
  function stop(cancel, ev) {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    try { el.releasePointerCapture(id); } catch (x) { /* già lasciato */ }
    d.g = null; delete d.el.dataset.drag; up(cancel, ev);
  }
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  d.g = { stop: (cancel) => stop(cancel, null), ...extra };
}

/* ——— il puntatore con un attrezzo in mano ———
   Penna e mouse scrivono; il dito scorre la pagina (lo stilo non ha bisogno di Maiusc o di modalità). */
function dxInkDown(d, e, pt) {
  if (e.button !== 0 || !e.isPrimary || d.g || d.ro || d.mode === 'lettura' || !d.L) return;
  pdkPopOff(d.k); closeMenu();
  if (e.pointerType === 'touch') { dxInkPan(d, e); return; }
  e.preventDefault(); d.scroll.focus({ preventScroll: true });
  const t = d.tool;
  if (!dxInkIn(d, pt)) { if (t === 'lasso') dxInkPick(d, null); return; }
  if (t === 'pen' || t === 'hi') dxInkStroke(d, e, pt);
  else if (t === 'eraser') dxInkErase(d, e, pt);
  else if (t === 'lasso') dxInkLasso(d, e, pt);
}
function dxInkPan(d, e) {
  const x0 = e.clientX, y0 = e.clientY, sl = d.scroll.scrollLeft, st = d.scroll.scrollTop; d.el.dataset.drag = '';
  dxInkDrag(d, e, (ev) => { d.scroll.scrollLeft = sl - (ev.clientX - x0); d.scroll.scrollTop = st - (ev.clientY - y0); }, () => {});
}

/* ——— il tratto ———
   Come nel PDF: il canvas vivo aggiunge solo il pezzo nuovo a ogni punto; tenendo ferma la penna mezzo secondo il tratto
   diventa la forma che somiglia, e si posa così alzando la penna; Maiusc lo tiene dritto. Alzando, il tratto diventa un
   segno del documento (un passo di Annulla) e il canvas si svuota nello stesso compito. */
function dxInkStroke(d, e, a) {
  const hi = d.tool === 'hi', pen = hi ? 'hi' : INK_HAND.pen, st = inkStyle(hi ? 'hi' : 'pen'), pg = a.pg, min = 0.7 / d.u;
  if (d.inkHide) { d.inkHide = false; dxRepaint(d); dxRead(d); toast('L\'inchiostro è di nuovo visibile: il segno nuovo si vede con gli altri.'); }
  dxInkSize(d);
  const L = inkLive(d.inkl, pen, st.s, hi ? st.c : d.k.tint(st.c)), meter = inkMeter(pen), T = [], frame = () => dxInkFrame(d, pg);
  let straight = false, moved = false, shape = null;
  const push = (p, ev) => { const [f, t] = meter(p.x, p.y, ev); L.add(p.x, p.y, f); T.push(t); };
  const hold = inkHold(() => {
    if (straight || shape || L.P.length < 6) return; const sh = inkShape(L.P);
    if (!sh || (hi && sh.k !== 'line' && sh.k !== 'arrow')) return;
    shape = hi ? { k: 'line', x: sh.x, y: sh.y, x2: sh.x2, y2: sh.y2 } : sh;
    L.shape(frame(), inkShapePath(shape)); d.inkl.dataset.shape = '';
  });
  push(dxInkPt(d, e, pg), e); L.draw(frame(), true); hold.move(e.clientX, e.clientY);
  dxInkDrag(d, e, (ev) => {
    if (shape) return;   /* la forma è presa: si posa alzando la penna */
    const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : null, was = straight; straight = ev.shiftKey; hold.move(ev.clientX, ev.clientY);
    if (straight) { const p = dxInkPt(d, ev, pg), f0 = L.F[0], t = meter(p.x, p.y, ev)[1]; L.reset([L.P[0], L.P[1], p.x, p.y], [f0, f0]); T.length = 1; T.push(t); moved = true; L.draw(frame(), true); return; }
    let add = false;
    for (const x of evs && evs.length ? evs : [ev]) {
      const p = dxInkPt(d, x, pg), l = L.P.length; if (l / 2 >= INK_MAX.points) break;
      if (Math.hypot(p.x - L.P[l - 2], p.y - L.P[l - 1]) < min) continue; push(p, x); add = true;
    }
    if (add) { moved = true; L.draw(frame(), was); }
  }, (cancel) => {
    hold.stop(); delete d.inkl.dataset.shape;
    if (!cancel) dxInkAdd(d, pg, shape ? dxInkFromShape(shape, pen, st) : { pen, c: st.c, s: st.s, ...inkFinish(L.P, INK_LINE.has(pen) ? null : L.F, T, 0.35 / d.u, straight || !moved) });
    L.clear();
  }, { redraw: () => (shape ? L.shape(frame(), inkShapePath(shape)) : L.draw(frame(), true)) });
}

/* ——— la gomma: toglie i segni interi che tocca; finché non alzi sono solo attenuati (si ridipinge solo la loro pagina) ——— */
function dxInkHit(ob, x, y, r) {
  if (x < -r - inkReach(ob) || y < -r - inkReach(ob) || x > ob.w + r + inkReach(ob) || y > ob.h + r + inkReach(ob)) return false;
  const P = ob.pts, lim = r + inkReach(ob);
  if (P.length === 2) return Math.hypot(x - P[0], y - P[1]) <= lim;
  for (let k = 0; k + 3 < P.length; k += 2) if (pdfSeg(x, y, P[k], P[k + 1], P[k + 2], P[k + 3]) <= lim) return true;
  if (ob.poly && P.length >= 4) return pdfSeg(x, y, P[P.length - 2], P[P.length - 1], P[0], P[1]) <= lim;
  return false;
}
/* i segni sotto un punto della pagina, dall'ultimo nato al primo (`all`: tutti, se no il primo) */
function dxInkAt(d, pg, x, y, r, all) {
  const out = []; if (d.inkHide || !d.L) return all ? out : null;
  const ids = dxInkIds(d);
  for (let k = ids.length - 1; k >= 0; k--) {
    const id = ids[k], o = d.L.objs[id]; if (!o || o.pg !== pg) continue;
    if (dxInkHit(d.objs[id], x - o.x, y - o.y, r)) { if (!all) return id; out.push(id); }
  }
  return all ? out : null;
}
function dxInkErase(d, e, a) {
  const set = new Set(), pgs = new Set();
  const repaint = () => { for (const i of pgs) if (d.pv[i]) d.pv[i].painted = null; dxPaintVis(d); };
  const at = (p) => {
    if (!dxInkIn(d, p)) return; let hit = false;
    for (const id of dxInkAt(d, p.pg, p.x, p.y, 7 / d.u, true)) if (!set.has(id)) { set.add(id); pgs.add(d.L.objs[id].pg); hit = true; }
    if (hit) { d.inkDim = set; repaint(); }
  };
  at(a);
  dxInkDrag(d, e, (ev) => { for (const x of ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]) at(dxPt(d, x)); }, (cancel) => {
    d.inkDim = null;
    if (cancel || !set.size) { repaint(); return; }
    dxInkDel(d, [...set]);
  });
}

/* ——— il lazo: un giro intorno ai segni li prende tutti; dentro il riquadro si trascinano; un tocco prende un segno solo ——— */
function dxSegSamples(d, id) {
  const ob = d.objs[id], o = d.L.objs[id];
  if (ob.k === 'ink') return ob.pts.map((v, k) => v + (k % 2 ? o.y : o.x));
  if (ob.shape === 'line' || ob.shape === 'arrow') { const sx = ob.fx ? o.x + o.w : o.x, sy = ob.fy ? o.y + o.h : o.y, ex = ob.fx ? o.x : o.x + o.w, ey = ob.fy ? o.y : o.y + o.h; return [sx, sy, (sx + ex) / 2, (sy + ey) / 2, ex, ey]; }
  return [o.x, o.y, o.x + o.w, o.y, o.x + o.w, o.y + o.h, o.x, o.y + o.h, o.x + o.w / 2, o.y + o.h / 2];
}
/* il segno sotto un punto, o la forma il cui riquadro lo contiene */
function dxSegAt(d, pg, x, y, r) {
  const id = dxInkAt(d, pg, x, y, r, false); if (id) return id;
  const ids = dxSegIds(d);
  for (let k = ids.length - 1; k >= 0; k--) { const ob = d.objs[ids[k]], o = d.L.objs[ids[k]]; if (ob.k === 'sh' && o.pg === pg && x >= o.x - r && x <= o.x + o.w + r && y >= o.y - r && y <= o.y + o.h + r) return ids[k]; }
  return null;
}
function dxInkLasso(d, e, a) {
  const m = 4 / d.u, b = d.inkSel && dxInkBox(d), Y = d.top[a.pg] + a.y;
  if (b && a.x >= b[0] - m && Y >= b[1] - m && a.x <= b[2] + m && Y <= b[3] + m) { dxInkMove(d, e, a); return; }
  dxInkPick(d, null);
  const pg = a.pg, P = d.L.pages[pg], pw = P.w || d.L.pw, p0 = dxInkPt(d, e, pg), pts = [p0.x, p0.y];
  const svg = document.createElementNS(DX_NS, 'svg'), path = document.createElementNS(DX_NS, 'path');
  svg.setAttribute('class', 'dx-r dx-lasso'); svg.setAttribute('style', dxBox(d, { pg, x: 0, y: 0, w: pw, h: P.h }));
  svg.setAttribute('viewBox', `0 0 ${pw} ${P.h}`); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('class', 'ink-loop'); svg.append(path); d.over.append(svg);
  dxInkDrag(d, e, (ev) => {
    for (const x of ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]) { const p = dxInkPt(d, x, pg), l = pts.length; if (Math.hypot(p.x - pts[l - 2], p.y - pts[l - 1]) >= 1.5 / d.u) pts.push(p.x, p.y); }
    path.setAttribute('d', inkLoopPath(inkLoop(pts)));
  }, (cancel) => {
    svg.remove(); if (cancel) return;
    if (pts.length < 8) { const id = dxSegAt(d, pg, p0.x, p0.y, 5 / d.u); if (id) dxInkPick(d, { ids: [id] }); return; }
    const loop = inkLoop(pts), ids = dxSegIds(d).filter((id) => d.L.objs[id].pg === pg && inkLassoed(loop, dxSegSamples(d, id)));
    if (ids.length) dxInkPick(d, { ids });
  });
}
/* spostare i segni presi: la pagina li nasconde e il canvas vivo li porta; alzando, ognuno si lega al paragrafo vicino a
   dove è caduto (anche su un'altra pagina), tutti in un passo solo */
function dxInkMove(d, e, a) {
  const ids = d.inkSel.ids.filter((id) => d.L.objs[id] && d.objs[id]), b0 = dxInkBox(d); if (!b0 || !ids.length) return;
  const x0 = e.clientX, y0 = e.clientY, X0 = a.x, Y0 = d.top[a.pg] + a.y, th = dxTheme(d), c = d.inkl.getContext('2d');
  const lx = Math.min(0, -b0[0]), hx = Math.max(0, d.L.pw - b0[2]), ly = Math.min(0, -b0[1]), hy = Math.max(0, d.sh - b0[3]);
  let dx = 0, dy = 0, moved = false;
  const paint = () => {
    const [K, ox, oy] = dxInkFrame(d, 0); dxInkClear(d); c.setTransform(K, 0, 0, K, ox, oy);
    for (const id of ids) { const o = d.L.objs[id], ob = d.objs[id]; if (o && ob) dxItemPaint(c, d, th, { k: ob.k, id, ob, x: o.x + dx, y: d.top[o.pg] + o.y + dy, w: o.w, h: o.h }, 1); }
  };
  dxInkDrag(d, e, (ev) => {
    if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 3) return;
    if (!moved) { moved = true; d.inkOff = new Set(ids); dxRepaint(d); dxInkSize(d); }
    const r = d.stage.getBoundingClientRect();
    dx = clamp((ev.clientX - r.left) / d.u - X0, lx, hx); dy = clamp((ev.clientY - r.top) / d.u - Y0, ly, hy);
    d.inkMove = [dx, dy]; paint(); dxOver(d); dxInkBarPlace(d);
  }, (cancel) => {
    d.inkMove = null; if (!moved) return;
    let ok = false;
    if (!cancel && (dx || dy)) ok = dxDo(d, () => {
      for (const id of ids) {
        const o = d.L.objs[id], ob = d.objs[id], top = d.top[o.pg] + o.y + dy, mid = top + o.h / 2, P = d.L.pages; let pg = 0;
        while (pg < P.length - 1 && mid > d.top[pg] + P[pg].h + DX_GAP / 2) pg++;
        const sp = dxInkSpot(d, pg, o.x + dx, top - d.top[pg]); if (!sp) continue;
        dxInkDrop(d, [id]); dxInkPut(d, id, sp.p); ob.x = +sp.x.toFixed(2); ob.y = +sp.y.toFixed(2);
      }
    }, { reveal: false });
    d.inkOff = null;
    if (ok) dxInkFlush(); else dxRepaint(d);
    dxInkClear(d); dxOver(d); dxInkBarPlace(d);
  }, { redraw: () => { if (moved) paint(); } });
}

/* ——— i segni presi e la loro barretta ———
   `d.inkSel` è { ids }; il riquadro è in punti della carta continua (la pagina 0 ha `top` zero), così può stare a
   cavallo di due pagine dopo uno spostamento */
function dxInkPick(d, s) {
  if (!s && !d.inkSel) return;
  if (d.inkPlay) d.inkPlay.stop();
  d.inkSel = s; dxOver(d); dxInkBarSync(d); if (d.p) setHints(d.p);
}
function dxInkBox(d) {
  const s = d.inkSel; if (!s || !d.L) return null; const mv = d.inkMove || [0, 0]; let b = null;
  for (const id of s.ids) {
    const o = d.L.objs[id], ob = d.objs[id]; if (!o || !ob) continue;
    const m = ob.k === 'ink' ? inkReach(ob) : (ob.lw || 1.5) / 2, y = d.top[o.pg] + o.y;
    const q = [o.x - m + mv[0], y - m + mv[1], o.x + o.w + m + mv[0], y + o.h + m + mv[1]];
    b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q;
  }
  return b;
}
function dxInkBarSync(d) {
  const s = d.inkSel, obs = s ? s.ids.map((id) => d.objs[id]).filter(Boolean) : [];
  if (!obs.length) { dxInkBarOff(d); return; }
  let el = d.inkBar;
  if (!el) {
    el = d.inkBar = document.createElement('div'); el.className = 'ink-sel'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Segni presi col lazo');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-ink]'); if (b && !b.disabled) dxInkBarRun(d, b.dataset.ink, b, e.detail === 0); });
    el.addEventListener('keydown', (e) => {
      /* Esc a strati: prima ferma Riproduci (i segni restano presi), poi lascia i segni */
      if (e.key === 'Escape') { e.stopPropagation(); if (d.inkPlay) { d.inkPlay.stop(); return; } dxInkPick(d, null); d.scroll.focus({ preventScroll: true }); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); dxInkDel(d); d.scroll.focus({ preventScroll: true }); }
    });
    d.body.append(el); enter(el);
  }
  const pens = obs.filter((o) => !dxIsHi(o)), first = pens[0] || obs[0];
  const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.ink : null;
  el.innerHTML = inkSelBar(obs.length, {
    color: dxIsHi(first) ? first.c : d.k.tint(first.c || '#1c1f1e'),
    shape: obs.some((o) => o.k === 'ink' && !dxIsHi(o) && !o.poly && inkShape(o.pts)), play: obs.some((o) => o.k === 'ink'), playing: !!d.inkPlay,
  });
  inkSelKeep(el, keep);
  dxInkBarPlace(d);
}
function dxInkBarOff(d) { const el = d.inkBar; if (!el) return; d.inkBar = null; if (el.contains(document.activeElement)) d.scroll.focus({ preventScroll: true }); el.remove(); hideTip(); }
/* sopra il riquadro preso, nelle coordinate di `.dx-body`; si nasconde se il riquadro è uscito dalla vista */
function dxInkBarPlace(d) {
  const el = d.inkBar, b = el && dxInkBox(d); if (!b) return;
  const u = d.u, [ox, oy] = dxInkOrg(d, d.body), W = d.body.clientWidth, H = d.body.clientHeight;
  const box = [ox + b[0] * u, oy + b[1] * u, ox + b[2] * u, oy + b[3] * u]; el.hidden = box[3] < 0 || box[1] > H;
  if (!el.hidden) inkSelPlace(el, box, W, H);
}
function dxInkBarRun(d, k, b, kb) {
  const s = d.inkSel; if (!s) return;
  if (k === 'del') { dxInkDel(d); d.scroll.focus({ preventScroll: true }); return; }
  if (k === 'play') { dxInkReplay(d); return; }
  if (k === 'shape') { dxInkShapes(d); return; }
  /* il colore: un passo solo per tutti; se sono tutti evidenziatori, i colori dell'evidenziatore (gli altri restano) */
  const obs = s.ids.filter((id) => d.objs[id]), allHi = obs.every((id) => dxIsHi(d.objs[id])), one = obs.find((id) => dxIsHi(d.objs[id]) === allHi);
  openMenu(b, () => inkColorItems(allHi, one ? d.objs[one].c : null, allHi ? (c) => c : d.k.tint, (c) => {
    const ch = obs.filter((id) => d.objs[id] && dxIsHi(d.objs[id]) === allHi && d.objs[id].c !== c); if (!ch.length) return;
    if (dxDo(d, () => { for (const id of ch) if (d.objs[id]) d.objs[id].c = c; }, { reveal: false })) { dxInkFlush(); dxInkBarSync(d); }
  }), { label: 'Colore dei segni', keyboard: kb });
}

/* ——— i comandi: Elimina, Trasforma in forma, Riproduci, Forma automatica, Nascondi ——— */
/* toglie i segni presi (o questi): un passo solo */
function dxInkDel(d, ids) {
  const list = ids || (d.inkSel ? d.inkSel.ids.filter((id) => d.objs[id]) : []); if (!list.length) return false;
  if (d.inkPlay) d.inkPlay.stop();
  const ok = dxDo(d, () => { dxInkKill(d, list); }, { reveal: false });
  if (ok) {
    if (d.inkSel && d.inkSel.ids.some((id) => list.includes(id))) { d.inkSel.ids = d.inkSel.ids.filter((id) => !list.includes(id)); if (!d.inkSel.ids.length) d.inkSel = null; }
    dxInkFlush(); dxInkBarSync(d); if (d.p) setHints(d.p);
  }
  return ok;
}
/* «Trasforma in forma»: i tratti presi (o tutti, dal menu Disegna) che somigliano a una forma la diventano, sullo stesso
   paragrafo e nello stesso punto; gli altri restano come sono */
function dxInkShapes(d) {
  const sel = d.inkSel, src = sel ? sel.ids : dxInkIds(d), todo = [];
  for (const id of src) { const ob = d.objs[id]; if (!ob || ob.k !== 'ink' || dxIsHi(ob) || ob.poly) continue; const sh = inkShape(ob.pts); if (sh) todo.push([id, ob, sh]); }
  if (!todo.length) { toast('Nessun segno somiglia a una forma.'); return; }
  const made = [], gone = new Set(); let kind = '';
  const ok = dxDo(d, () => {
    for (const [id, ob, sh] of todo) {
      const p = dxInkPara(d, id); if (p < 0) continue;
      const n = dxMakeOb(dxInkFromShape(sh, ob.pen, ob)); n.x = +(ob.x + n.x).toFixed(2); n.y = +(ob.y + n.y).toFixed(2);
      dxInkKill(d, [id]); const nid = dxInkSet(d, n, p); if (nid) { made.push(nid); gone.add(id); kind = sh.k; }
    }
    if (!made.length) return false;
  }, { reveal: false });
  if (!ok) return;
  dxInkFlush();
  if (sel) dxInkPick(d, { ids: [...sel.ids.filter((id) => !gone.has(id) && d.objs[id]), ...made] });
  toast(made.length === 1 ? `Il segno è diventato ${INK_SHAPE_ONE[kind]}.` : `${made.length} segni sono diventati forme.`);
}
/* Riproduci: i segni presi (o tutti) tornano a scriversi sul canvas vivo, nell'ordine e al ritmo in cui sono nati; la
   pagina intanto li nasconde. Di nuovo il comando, o Esc sulla barretta, ferma */
function dxInkReplay(d) {
  if (d.inkPlay) { d.inkPlay.stop(); return; }
  if (!d.L) return;
  const src = d.inkSel ? d.inkSel.ids : dxInkIds(d);
  const list = src.filter((id) => d.objs[id] && d.objs[id].k === 'ink' && d.L.objs[id]).sort((a, b) => dxNum(a) - dxNum(b)).map((id) => ({ id, it: d.objs[id] }));
  if (!list.length) return;
  if (d.inkHide) d.inkHide = false;
  const th = dxTheme(d), c = d.inkl.getContext('2d');
  const paint = (id, it) => { const o = d.L && d.L.objs[id]; if (o && d.objs[id]) dxItemPaint(c, d, th, { k: 'ink', id, ob: it, x: o.x, y: d.top[o.pg] + o.y, w: o.w, h: o.h }, 1); };
  d.inkOff = new Set(list.map((x) => x.id)); dxRepaint(d); dxInkSize(d); d.inkl.dataset.k = 'play';
  d.inkPlay = inkPlay(list, (k, n, cut) => {
    const [K, ox, oy] = dxInkFrame(d, 0); dxInkClear(d); c.setTransform(K, 0, 0, K, ox, oy);
    for (let j = 0; j < Math.min(k, n); j++) paint(list[j].id, list[j].it);
    if (cut && k < n) paint(list[k].id, cut);
  }, () => {
    dxInkClear(d); delete d.inkl.dataset.k; d.inkPlay = null; d.inkOff = null; dxRepaint(d); dxRead(d);
    if (d.inkBar) dxInkBarSync(d);
  });
  dxRead(d); if (d.inkBar) dxInkBarSync(d);
}
function dxInkAuto(d) {
  INK_HAND.auto = !INK_HAND.auto; d.bar.sync(); if (d.k && d.k.pop) pdkPopFill(d.k);
  toast(INK_HAND.auto ? 'Forma automatica: tieni ferma la penna alla fine del segno e diventa la forma che somiglia.' : 'Forma automatica spenta: i segni restano come li scrivi.');
}
/* Nascondi: l'inchiostro resta nel documento, solo non si vede (né si prende col lazo o con la gomma) */
function dxInkHide(d) {
  d.inkHide = !d.inkHide;
  if (d.inkHide) { if (d.inkPlay) d.inkPlay.stop(); dxInkPick(d, null); }
  dxRepaint(d); dxRead(d);
  toast(d.inkHide ? 'L\'inchiostro è nascosto. Resta nel documento: premi di nuovo «Nascondi» per rivederlo.' : 'L\'inchiostro è di nuovo visibile.');
}

/* ——— collegamenti ——— */
function dxInkWire(d) {
  /* scorrendo a metà gesto il tratto vivo si riporta sotto la penna; la barretta segue il riquadro */
  d.scroll.addEventListener('scroll', () => {
    if (d.inkSc) return;
    d.inkSc = requestAnimationFrame(() => { d.inkSc = 0; if (d.g && d.g.redraw) d.g.redraw(); dxInkBarPlace(d); });
  }, { passive: true });
}
/* chi lascia il documento ferma ciò che è a metà: il gesto, la riproduzione, i segni presi */
function dxInkStop(d) {
  if (d.g) d.g.stop(true);
  if (d.inkPlay) d.inkPlay.stop();
  if (d.inkSel) { d.inkSel = null; dxInkBarOff(d); }
}

/* ——— i segni della lettera di prova ———
   Un'onda rossa a biro sotto «seconda settimana di marzo», una spunta verde a stilo nel margine del saluto, l'evidenziatore
   su «Oggetto:». Hanno i loro tempi, così Riproduci li riscrive al ritmo in cui sarebbero nati. */
function dxInkSeed(d) {
  if (d.id !== 'docx-lettera' || d.broken) return;
  const put = (p, it, x, y) => { const ob = dxMakeOb(it); ob.x = x; ob.y = y; dxInkSet(d, ob, p); };
  put(2, { pen: 'hi', c: '#ffe45c', s: 12, pts: [0, 0.4, 23, 0, 46, 0.6], t: [0, 170, 340] }, -1, 7.5);
  put(3, { pen: 'stilo', c: '#1f8a4c', s: 1.75, pts: [0, 7, 2.2, 9.6, 4.6, 12, 9.2, 6, 14, 0], f: [0.7, 1, 1.15, 1, 0.75], t: [0, 70, 140, 240, 330] }, -26, 0);
  const wave = [], wt = [];
  for (let k = 0; k <= 27; k++) { wave.push(k * 5, +(1.8 + 1.8 * Math.sin(k * 1.15)).toFixed(2)); wt.push(k * 26); }
  put(6, { pen: 'biro', c: '#d2332b', s: 1.25, pts: wave, t: wt }, 180, 13);
}
