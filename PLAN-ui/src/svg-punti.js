/* ═══ I punti di un disegno: ancore, maniglie delle curve, spigoli e curve morbide ═══
   Un tracciato si legge in un modello di punti (ancora, maniglia d'entrata, maniglia d'uscita, tipo) e si riscrive
   solo quando lo si tocca: aprire i punti non cambia il file. Ciò che si scrive è sempre M, L, C e Z, coi numeri come
   li scriverebbe una persona. Rettangoli, ellissi e poligoni mostrano i loro punti; la prima volta che se ne muove uno
   diventano un tracciato, e il passo della cronologia lo dice.
   Semplice: si spostano le ancore (con gli agganci), si toglie un punto. Completo: anche le maniglie, i tipi di punto,
   i punti nuovi a metà di un tratto.
   PER CHI IMPLEMENTA: non copiare questo file. Nel Completo i punti sono la Selezione diretta del motore
   (motore/punti-diretti.ts, tools/editor/marks.ts, completo/famiglie/tracciati/opzioni-punto.ts: punti scelti pieni,
   maniglie solo sui punti scelti); qui si vede soltanto la comodità da raggiungere attraverso quelle funzioni.
   // HOOK: collegare qui apps/client/src/editors/spatial/tools/nodes.ts (kindOf, pullHandles, openNode, curveAt; TOLERANCE 0.015)
   // HOOK: collegare qui apps/client/src/editors/spatial/tools/topath.ts (rettangoli, ellissi, linee e poligoni in tracciato)
   // HOOK: collegare qui la porta IPC `drawing_gesture` di crates/fub-disegno (il gesto sui punti si scrive come gli altri)
   L'arco (A) diventa curve di Bézier col conto dell'appendice F.6.5 delle specifiche SVG, rifatto qui da capo. */

const SVX_EDITABLE = new Set(['path', 'line', 'polyline', 'polygon', 'rect', 'ellipse', 'circle']);
const SVX_GEOM = new Set(['d', 'x', 'y', 'width', 'height', 'rx', 'ry', 'cx', 'cy', 'r', 'x1', 'y1', 'x2', 'y2', 'points', 'pathLength']);
const SVX_KIND = { corner: 'Spigolo', smooth: 'Morbido', sym: 'Simmetrico' };
const svxNode = (x, y) => ({ x, y, i: null, o: null, k: 'corner' });

/* ——— l'arco in curve (F.6.5: dai due capi al centro, poi spicchi di al più un quarto di giro) ——— */
function svxArc(x1, y1, rx, ry, phi, fa, fs, x2, y2) {
  if (Math.abs(x1 - x2) < 1e-9 && Math.abs(y1 - y2) < 1e-9) return [];
  rx = Math.abs(rx); ry = Math.abs(ry); if (rx < 1e-9 || ry < 1e-9) return null;   /* raggio nullo: un tratto dritto */
  const t = (phi % 360) * Math.PI / 180, co = Math.cos(t), si = Math.sin(t);
  const dx = (x1 - x2) / 2, dy = (y1 - y2) / 2, xp = co * dx + si * dy, yp = -si * dx + co * dy;
  const lam = (xp * xp) / (rx * rx) + (yp * yp) / (ry * ry); if (lam > 1) { const k = Math.sqrt(lam); rx *= k; ry *= k; }
  const num = rx * rx * ry * ry - rx * rx * yp * yp - ry * ry * xp * xp, den = rx * rx * yp * yp + ry * ry * xp * xp;
  const c = (+fa === +fs ? -1 : 1) * Math.sqrt(Math.max(0, num / (den || 1e-12)));
  const cxp = c * rx * yp / ry, cyp = -c * ry * xp / rx;
  const cx = co * cxp - si * cyp + (x1 + x2) / 2, cy = si * cxp + co * cyp + (y1 + y2) / 2;
  const ang = (ux, uy, vx, vy) => Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy);
  const ux = (xp - cxp) / rx, uy = (yp - cyp) / ry, vx = (-xp - cxp) / rx, vy = (-yp - cyp) / ry;
  const t1 = ang(1, 0, ux, uy); let dt = ang(ux, uy, vx, vy);
  if (!+fs && dt > 0) dt -= 2 * Math.PI; else if (+fs && dt < 0) dt += 2 * Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(dt) / (Math.PI / 2) - 1e-9)), step = dt / n, k = 4 / 3 * Math.tan(step / 4);
  const E = (a) => [cx + rx * co * Math.cos(a) - ry * si * Math.sin(a), cy + rx * si * Math.cos(a) + ry * co * Math.sin(a)];
  const D = (a) => [-rx * co * Math.sin(a) - ry * si * Math.cos(a), -rx * si * Math.sin(a) + ry * co * Math.cos(a)];
  const out = [];
  for (let s = 0; s < n; s++) {
    const a = t1 + s * step, b = a + step, P = E(a), Q = s === n - 1 ? [x2, y2] : E(b), dA = D(a), dB = D(b);
    out.push([P[0] + k * dA[0], P[1] + k * dA[1], Q[0] - k * dB[0], Q[1] - k * dB[1], Q[0], Q[1]]);
  }
  return out;
}

/* ——— leggere un tracciato ———
   Ogni sottotracciato è { n: [punti], z: chiuso }. Un punto ha l'ancora (x, y), le maniglie i e o (null quando
   coincidono con l'ancora: il tratto da quella parte è dritto) e il tipo. Un tracciato che non si legge dà null. */
function svxParseD(dd) {
  const tok = String(dd || '').match(SVG_CMD) || [], subs = [], ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7 };
  let i = 0, cmd = null, x = 0, y = 0, sx = 0, sy = 0, cur = null, lastC = null, lastQ = null;
  const begin = (px, py) => { cur = { n: [svxNode(px, py)], z: false }; subs.push(cur); };
  const lineTo = (px, py) => { if (!cur) begin(x, y); cur.n.push(svxNode(px, py)); };
  const cubicTo = (a, b, c, d, e, f) => { if (!cur) begin(x, y); cur.n[cur.n.length - 1].o = [a, b]; const q = svxNode(e, f); q.i = [c, d]; cur.n.push(q); };
  while (i < tok.length) {
    if (/[a-z]/i.test(tok[i])) cmd = tok[i++]; else if (!cmd || /z/i.test(cmd)) return null;
    const lo = cmd.toLowerCase(), rel = cmd !== cmd.toUpperCase();
    if (lo === 'z') { if (cur) { cur.z = true; cur = null; } x = sx; y = sy; lastC = lastQ = null; continue; }
    const n = ARGS[lo]; if (!n) return null;
    const v = tok.slice(i, i + n).map(Number); i += n; if (v.length < n || v.some(isNaN)) return null;
    const X = (k) => (rel ? x + v[k] : v[k]), Y = (k) => (rel ? y + v[k] : v[k]);
    if (lo === 'm') { const nx = X(0), ny = Y(1); x = sx = nx; y = sy = ny; begin(x, y); cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
    if (lo === 'l') { const nx = X(0), ny = Y(1); lineTo(nx, ny); x = nx; y = ny; lastC = lastQ = null; }
    else if (lo === 'h') { const nx = rel ? x + v[0] : v[0]; lineTo(nx, y); x = nx; lastC = lastQ = null; }
    else if (lo === 'v') { const ny = rel ? y + v[0] : v[0]; lineTo(x, ny); y = ny; lastC = lastQ = null; }
    else if (lo === 'c') { const p = [X(0), Y(1), X(2), Y(3), X(4), Y(5)]; cubicTo(...p); x = p[4]; y = p[5]; lastC = [p[2], p[3]]; lastQ = null; }
    else if (lo === 's') { const c1 = lastC ? [2 * x - lastC[0], 2 * y - lastC[1]] : [x, y], p = [X(0), Y(1), X(2), Y(3)]; cubicTo(c1[0], c1[1], ...p); x = p[2]; y = p[3]; lastC = [p[0], p[1]]; lastQ = null; }
    else if (lo === 'q' || lo === 't') {
      const q1 = lo === 'q' ? [X(0), Y(1)] : lastQ ? [2 * x - lastQ[0], 2 * y - lastQ[1]] : [x, y], e = lo === 'q' ? [X(2), Y(3)] : [X(0), Y(1)];
      cubicTo(x + 2 / 3 * (q1[0] - x), y + 2 / 3 * (q1[1] - y), e[0] + 2 / 3 * (q1[0] - e[0]), e[1] + 2 / 3 * (q1[1] - e[1]), e[0], e[1]);
      x = e[0]; y = e[1]; lastQ = q1; lastC = null;
    } else if (lo === 'a') {
      const e = [X(5), Y(6)], segs = svxArc(x, y, v[0], v[1], v[2], v[3], v[4], e[0], e[1]);
      if (!segs) lineTo(e[0], e[1]); else for (const s of segs) cubicTo(...s);
      x = e[0]; y = e[1]; lastC = lastQ = null;
    }
  }
  if (!subs.length) return null;
  for (const sp of subs) {
    /* chiuso con l'ultimo punto sopra il primo: è un punto solo, con la maniglia d'entrata dell'ultimo */
    const N = sp.n, a = N[0], b = N[N.length - 1];
    if (sp.z && N.length > 2 && Math.hypot(a.x - b.x, a.y - b.y) < 1e-6) { a.i = b.i; N.pop(); }
    for (const q of N) { for (const h of ['i', 'o']) if (q[h] && Math.hypot(q[h][0] - q.x, q[h][1] - q.y) < 1e-6) q[h] = null; }
  }
  svxKinds(subs); return subs;
}
/* il tipo di ogni punto, da come stanno le sue maniglie: in fila e lunghe uguali, in fila, oppure no */
function svxKinds(subs) {
  for (const sp of subs) for (const q of sp.n) {
    if (!q.i || !q.o) { q.k = 'corner'; continue; }
    const ax = q.i[0] - q.x, ay = q.i[1] - q.y, bx = q.o[0] - q.x, by = q.o[1] - q.y, la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
    const lined = Math.abs(ax * by - ay * bx) <= 0.015 * la * lb && ax * bx + ay * by < 0;
    q.k = !lined ? 'corner' : Math.abs(la - lb) <= 0.015 * Math.max(la, lb) ? 'sym' : 'smooth';
  }
  return subs;
}
/* i punti di una forma qualunque, nello spazio dell'elemento */
function svxModelOf(n) {
  const g = (k) => svgA(n, k), num = (k, def = 0) => { const x = parseFloat(g(k)); return isFinite(x) ? x : def; };
  if (['x', 'y', 'width', 'height', 'cx', 'cy', 'r', 'rx', 'ry'].some((k) => /%/.test(g(k) || ''))) return null;   /* le misure in percento dipendono dalla finestra */
  switch (n.tag) {
    case 'path': return svxParseD(g('d'));
    case 'line': return [{ n: [svxNode(num('x1'), num('y1')), svxNode(num('x2'), num('y2'))], z: false }];
    case 'polyline': case 'polygon': {
      const v = svgNums(g('points')), N = []; for (let k = 0; k + 1 < v.length; k += 2) N.push(svxNode(v[k], v[k + 1]));
      return N.length > 1 ? [{ n: N, z: n.tag === 'polygon' }] : null;
    }
    case 'rect': {
      const x = num('x'), y = num('y'), w = num('width'), h = num('height'); if (w <= 0 || h <= 0) return null;
      let rx = g('rx') !== null ? num('rx') : null, ry = g('ry') !== null ? num('ry') : null; if (rx === null) rx = ry || 0; if (ry === null) ry = rx;
      rx = Math.min(Math.max(rx, 0), w / 2); ry = Math.min(Math.max(ry, 0), h / 2);
      if (!rx || !ry) return [{ n: [svxNode(x, y), svxNode(x + w, y), svxNode(x + w, y + h), svxNode(x, y + h)], z: true }];
      return svxParseD(`M${x + rx} ${y}H${x + w - rx}A${rx} ${ry} 0 0 1 ${x + w} ${y + ry}V${y + h - ry}A${rx} ${ry} 0 0 1 ${x + w - rx} ${y + h}H${x + rx}A${rx} ${ry} 0 0 1 ${x} ${y + h - ry}V${y + ry}A${rx} ${ry} 0 0 1 ${x + rx} ${y}Z`);
    }
    case 'ellipse': case 'circle': {
      const cx = num('cx'), cy = num('cy'), rx = n.tag === 'circle' ? num('r') : num('rx'), ry = n.tag === 'circle' ? num('r') : num('ry');
      if (rx <= 0 || ry <= 0) return null;
      return svxParseD(`M${cx - rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy - ry}A${rx} ${ry} 0 0 1 ${cx + rx} ${cy}A${rx} ${ry} 0 0 1 ${cx} ${cy + ry}A${rx} ${ry} 0 0 1 ${cx - rx} ${cy}Z`);
    }
  }
  return null;
}
/* ——— scrivere ——— */
function svxWriteD(subs, map) {
  const P = (x, y) => { const q = map ? map(x, y) : [x, y]; return `${svgN(q[0])} ${svgN(q[1])}`; };
  const seg = (a, b) => (a.o || b.i ? `C${P(...(a.o || [a.x, a.y]))} ${P(...(b.i || [b.x, b.y]))} ${P(b.x, b.y)}` : `L${P(b.x, b.y)}`);
  let s = '';
  for (const sp of subs) {
    const N = sp.n; if (!N.length) continue;
    s += `M${P(N[0].x, N[0].y)}`;
    for (let k = 1; k < N.length; k++) s += seg(N[k - 1], N[k]);
    if (sp.z) { const a = N[N.length - 1], b = N[0]; if (N.length > 1 && (a.o || b.i)) s += seg(a, b); s += 'Z'; }
  }
  return s.replace(/ -/g, '-');
}
/* un elemento diventa un tracciato al suo posto: restano gli altri attributi (colori, id, classi) e ciò che ha dentro */
function svxToPath(d, p, dd) {
  const n = svgAt(d, p); if (!n) return;
  const rest = [...n.attrs].filter(([k]) => !SVX_GEOM.has(k)).map(([, a]) => d.src.slice(a.a0, a.v1 + 1));
  const head = `<path d="${svgEscA(dd)}"${rest.map((r) => ` ${r}`).join('')}`;
  svgSplice(d, [{ a: n.s, b: n.ce, t: n.self ? `${head}/>` : `${head}>${d.src.slice(n.oe, n.cs)}</path>` }]);
}

/* ——— il modo dei punti ———
   v.nod = { p, sel: Set di «sottotracciato.punto», subs, tag, M, Minv, src, full } */
const svxNid = (si, ni) => `${si}.${ni}`;
const svxNat = (N, id) => { const [si, ni] = id.split('.').map(Number); const sp = N.subs[si]; return sp && sp.n[ni] ? { sp, q: sp.n[ni], si, ni } : null; };
function svxNodesOpen(v, p) {
  const n = p && svgAt(v.d, p); if (!n || !SVX_EDITABLE.has(n.tag) || v.mode !== 'modifica' || v.d.err) return false;
  if (!svxModelOf(n)) { toast('Questo tracciato è scritto in un modo che i punti non leggono ancora: si cambia dal sorgente (Ctrl U).'); return true; }
  svkTypeDone(v, true); pdkPopOff(v);
  v.nod = { p: p.slice(), sel: new Set(), subs: null, src: null }; v.el.dataset.nodes = '';
  svvSelect(v, [p]); svxNodesSync(v); svvOverlay(v); svvSide(v);
  return true;
}
function svxNodesClose(v) {
  if (!v.nod) return false;
  const dirty = v.nod.dirty; v.nod = null; delete v.el.dataset.nodes;
  if (dirty) { v.good = null; svvRender(v); } else svvOverlay(v);   /* un'anteprima lasciata a metà torna come il file */
  svvSide(v); return true;
}
/* il modello segue il file: dopo un passo, un annulla, una scrittura nel sorgente si rilegge */
function svxNodesSync(v) {
  const N = v.nod; if (!N) return false;
  if (N.src === v.d.src && N.subs) return true;
  const n = svgAt(v.d, N.p), g = n && svvGeom(v, N.p);
  const subs = n && SVX_EDITABLE.has(n.tag) && g ? svxModelOf(n) : null;
  if (!subs) { v.nod = null; delete v.el.dataset.nodes; return false; }
  N.subs = subs; N.tag = n.tag; N.M = g.M; N.Minv = g.M.inverse(); N.src = v.d.src; N.dirty = false;
  N.sel = new Set([...N.sel].filter((id) => svxNat(N, id)));
  return true;
}
const svxFull = () => svxWs() === 'full';
/* la sovrapposizione: il contorno, le maniglie dei punti scelti (Completo), le ancore, i più a metà */
function svxNodesDraw(v, out, f) {
  if (!svxNodesSync(v)) return;
  const N = v.nod, full = svxFull(), S = (x, y) => svvScr(v, svkApply(N.M, x, y)), Pt = (x, y) => S(x, y).map(f).join(' ');
  out.push(`<path class="svx-po" d="${svxWriteD(N.subs, (x, y) => S(x, y))}"/>`);
  const near = new Set();
  for (const id of N.sel) if (svxNat(N, id)) near.add(id);   /* come nel motore: le maniglie si vedono solo sui punti scelti */
  if (full) for (const id of near) {
    const { q } = svxNat(N, id), A = S(q.x, q.y);
    for (const h of ['i', 'o']) if (q[h]) { const H = S(...q[h]); out.push(`<line class="svx-hl" x1="${f(A[0])}" y1="${f(A[1])}" x2="${f(H[0])}" y2="${f(H[1])}"/><circle class="svx-hd" data-n="${id}" data-hh="${h}" cx="${f(H[0])}" cy="${f(H[1])}" r="4"/>`); }
  }
  if (full) N.subs.forEach((sp, si) => {
    const L = sp.n.length, last = sp.z ? L : L - 1;
    for (let ni = 0; ni < last; ni++) {
      const a = sp.n[ni], b = sp.n[(ni + 1) % L], m = svxSplitAt(a, b, 0.5).m, M = S(m.x, m.y), A = S(a.x, a.y), B = S(b.x, b.y);
      if (Math.hypot(A[0] - B[0], A[1] - B[1]) < 28) continue;   /* su un tratto corto il più coprirebbe le ancore */
      out.push(`<circle class="svx-mid" data-m="${svxNid(si, ni)}" cx="${f(M[0])}" cy="${f(M[1])}" r="3.5"/>`);
    }
  });
  const r = full ? 4.5 : 6;
  N.subs.forEach((sp, si) => sp.n.forEach((q, ni) => {
    const id = svxNid(si, ni), [X, Y] = S(q.x, q.y), on = N.sel.has(id) ? ' data-on=""' : '';
    out.push(q.k === 'corner' ? `<rect class="svx-node"${on} data-n="${id}" x="${f(X - r)}" y="${f(Y - r)}" width="${2 * r}" height="${2 * r}" rx="1.5"/>`
      : `<circle class="svx-node"${on} data-n="${id}" cx="${f(X)}" cy="${f(Y)}" r="${r + 0.5}"/>`);
  }));
  void Pt;
}
/* de Casteljau a metà (o a t): il punto nuovo e le maniglie che tengono la curva com'era */
function svxSplitAt(a, b, t) {
  const L = (p, q) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
  if (!a.o && !b.i) { const m = L([a.x, a.y], [b.x, b.y]); return { m: svxNode(m[0], m[1]), ao: null, bi: null }; }
  const P0 = [a.x, a.y], P1 = a.o || P0, P3 = [b.x, b.y], P2 = b.i || P3;
  const A = L(P0, P1), B = L(P1, P2), C = L(P2, P3), D = L(A, B), E = L(B, C), F = L(D, E), m = svxNode(F[0], F[1]);
  m.i = D; m.o = E; m.k = 'smooth'; return { m, ao: A, bi: C };
}
/* l'anteprima sul disegno vivo mentre si trascina: il tracciato si ridisegna; una forma che diventerà tracciato si
   schiarisce e il suo contorno nuovo lo mostra la sovrapposizione */
function svxNodesLive(v) {
  const N = v.nod, el = v.ctx && v.ctx.byPath.get(svvK(N.p)); if (!el) return; N.dirty = true;
  const curved = N.subs.some((sp) => sp.n.some((q) => q.i || q.o)), one = N.subs.length === 1 && N.subs[0];
  if (N.tag === 'path') el.setAttribute('d', svxWriteD(N.subs));
  else if (N.tag === 'line' && !curved && one && one.n.length === 2) { const [a, b] = one.n; el.setAttribute('x1', a.x); el.setAttribute('y1', a.y); el.setAttribute('x2', b.x); el.setAttribute('y2', b.y); }
  else if ((N.tag === 'polyline' || N.tag === 'polygon') && !curved && one) el.setAttribute('points', one.n.map((q) => `${q.x},${q.y}`).join(' '));
  else el.style.opacity = '0.35';
}
/* il passo: il modello torna nel file, nella forma più vicina a quella di prima */
function svxNodesWrite(v, label, o = {}) {
  const N = v.nod, d = v.d, n = N && svgAt(d, N.p); if (!n) return false;
  const curved = N.subs.some((sp) => sp.n.some((q) => q.i || q.o)), one = N.subs.length === 1 && N.subs[0];
  let edit, conv = false;
  if (n.tag === 'path') edit = () => svgSet(d, N.p, { d: svxWriteD(N.subs) });
  else if (n.tag === 'line' && !curved && one && one.n.length === 2) { const [a, b] = one.n; edit = () => svgSet(d, N.p, { x1: svgN(a.x), y1: svgN(a.y), x2: svgN(b.x), y2: svgN(b.y) }); }
  else if ((n.tag === 'polyline' || n.tag === 'polygon') && !curved && one && one.z === (n.tag === 'polygon')) edit = () => svgSet(d, N.p, { points: one.n.map((q) => `${svgN(q.x)},${svgN(q.y)}`).join(' ') });
  else { conv = true; edit = () => svxToPath(d, N.p, svxWriteD(N.subs)); }
  const name = svkQ(n);
  const ok = svkCommit(v, conv ? `${label} (${name} è diventato un tracciato)` : `${label} in ${name}`, () => { edit(); return [N.p]; }, o);
  if (v.nod) { v.nod.src = null; v.nod.dirty = false; }
  if (!ok) { v.good = null; svvRender(v); }
  return ok;
}
/* ——— i gesti sui punti ——— */
/* un'ancora (e le altre scelte con lei) o una maniglia, presa e trascinata */
function svxNodeDrag(v, e, at, id, part) {
  const N = v.nod, hit = svxNat(N, id); if (!hit) return;
  if (part === 'a') {
    if (e.shiftKey) { if (N.sel.has(id)) N.sel.delete(id); else N.sel.add(id); }
    else if (!N.sel.has(id)) N.sel = new Set([id]);
    svvOverlay(v); svvSide(v);
  }
  const orig = JSON.parse(JSON.stringify(N.subs)), R0 = svkApply(N.M, hit.q.x, hit.q.y);
  let moved = false;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; v.el.dataset.drag = 'node'; svxBarHide(v); }
    N.subs = JSON.parse(JSON.stringify(orig));
    if (part === 'a') {
      /* l'ancora presa va dove va il puntatore, con gli agganci; le altre scelte la seguono dello stesso tratto */
      const T = { x: R0[0] + q.x - at.x, y: R0[1] + q.y - at.y };
      if (ev.shiftKey && !e.shiftKey) { if (Math.abs(T.x - R0[0]) > Math.abs(T.y - R0[1])) T.y = R0[1]; else T.x = R0[0]; }
      svxSnapPt(v, T, ev, { skip: N.p });
      const A = svkApply(N.Minv, T.x, T.y), dx = A[0] - hit.q.x, dy = A[1] - hit.q.y;
      for (const sid of N.sel.size ? N.sel : [id]) { const z = svxNat(N, sid); if (!z) continue; const p = z.q; p.x += dx; p.y += dy; if (p.i) { p.i[0] += dx; p.i[1] += dy; } if (p.o) { p.o[0] += dx; p.o[1] += dy; } }
      v.svxMeas = `X ${svxN(hit.q.x + dx)} · Y ${svxN(hit.q.y + dy)}`;
    } else {
      const z = svxNat(N, id), p = z.q, H = svkApply(N.Minv, q.x, q.y), other = part === 'i' ? 'o' : 'i';
      p[part] = [H[0], H[1]];
      if (ev.altKey) p.k = 'corner';   /* Alt spezza: la maniglia va da sola */
      else if ((p.k === 'smooth' || p.k === 'sym') && p[other]) {
        const ux = p.x - H[0], uy = p.y - H[1], lu = Math.hypot(ux, uy) || 1, lo = p.k === 'sym' ? lu : Math.hypot(p[other][0] - p.x, p[other][1] - p.y);
        p[other] = [p.x + ux / lu * lo, p.y + uy / lu * lo];
      }
      v.svxMeas = `${Math.round(Math.hypot(H[0] - p.x, H[1] - p.y))}`;
    }
    svxNodesLive(v); svvOverlay(v);
  }, (cancel) => {
    svxGuidesOff(v); v.svxMeas = null;
    if (!moved) { svvOverlay(v); svxBarPaint(v); return; }
    if (cancel) { N.subs = orig; v.good = null; svvRender(v); return; }
    svxNodesWrite(v, part === 'a' ? (N.sel.size > 1 ? `Spostati ${N.sel.size} punti` : 'Spostato un punto') : 'Cambiata una curva');
  });
}
/* un più a metà di un tratto: lì nasce un punto, che resta scelto */
function svxNodeAdd(v, mid) {
  const N = v.nod; if (!N) return;
  let si, ni;
  if (mid) [si, ni] = mid.split('.').map(Number);
  else { const first = [...N.sel][0]; if (first) [si, ni] = first.split('.').map(Number); else { si = 0; ni = 0; } }
  const sp = N.subs[si]; if (!sp) return; const L = sp.n.length;
  if (!sp.z && ni >= L - 1) ni = L - 2; if (ni < 0) return;
  const a = sp.n[ni], b = sp.n[(ni + 1) % L], s = svxSplitAt(a, b, 0.5);
  a.o = s.ao; b.i = s.bi; sp.n.splice(ni + 1, 0, s.m);
  N.sel = new Set([svxNid(si, ni + 1)]);
  svxNodesWrite(v, 'Aggiunto un punto');
}
function svxNodeDel(v) {
  const N = v.nod; if (!N || !N.sel.size) { toast('Scegli prima un punto: un clic su un quadratino del contorno.'); return false; }
  const kill = new Set(N.sel), subs = N.subs.map((sp, si) => ({ ...sp, n: sp.n.filter((q, ni) => !kill.has(svxNid(si, ni))) })).filter((sp) => sp.n.length >= 2);
  if (!subs.length) { toast('Un tracciato ha bisogno di almeno due punti: per toglierlo tutto, esci dai punti ed elimina l\'oggetto.'); return false; }
  for (const sp of subs) if (sp.z && sp.n.length < 3) sp.z = false;
  N.subs = subs; N.sel = new Set();
  return svxNodesWrite(v, kill.size > 1 ? `Tolti ${kill.size} punti` : 'Tolto un punto');
}
/* il tipo dei punti scelti. Spigolo: i tratti arrivano dritti; Morbido: le maniglie in fila, ognuna lunga un terzo del
   suo tratto; Simmetrico: in fila e lunghe uguali */
function svxNodeKind(v, kind) {
  const N = v.nod; if (!N || !N.sel.size) { toast('Scegli prima un punto: un clic su un quadratino del contorno.'); return false; }
  for (const id of N.sel) {
    const { sp, q, ni } = svxNat(N, id), L = sp.n.length, prev = sp.z || ni > 0 ? sp.n[(ni - 1 + L) % L] : null, next = sp.z || ni < L - 1 ? sp.n[(ni + 1) % L] : null;
    q.k = kind;
    if (kind === 'corner') { q.i = null; q.o = null; continue; }
    const P = prev || q, Q = next || q; let ux = Q.x - P.x, uy = Q.y - P.y; const lu = Math.hypot(ux, uy) || 1; ux /= lu; uy /= lu;
    let li = prev ? Math.hypot(q.x - prev.x, q.y - prev.y) / 3 : 0, lo = next ? Math.hypot(next.x - q.x, next.y - q.y) / 3 : 0;
    if (kind === 'sym' && prev && next) li = lo = (li + lo) / 2;
    q.i = prev ? [q.x - ux * li, q.y - uy * li] : null; q.o = next ? [q.x + ux * lo, q.y + uy * lo] : null;
  }
  return svxNodesWrite(v, `${SVX_KIND[kind]}: ${N.sel.size > 1 ? `${N.sel.size} punti` : 'un punto'}`);
}
/* il riquadro sui punti: col modo dei punti aperto il vuoto sceglie le ancore che racchiude */
function svxNodeBand(v, e, at) {
  const N = v.nod, base = new Set(e.shiftKey ? N.sel : []); let moved = false;
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; v.el.dataset.drag = 'band'; }
    v.band = [at.X, at.Y, q.X, q.Y];
    const x0 = Math.min(at.X, q.X), x1 = Math.max(at.X, q.X), y0 = Math.min(at.Y, q.Y), y1 = Math.max(at.Y, q.Y), sel = new Set(base);
    N.subs.forEach((sp, si) => sp.n.forEach((p, ni) => { const [X, Y] = svvScr(v, svkApply(N.M, p.x, p.y)); if (X >= x0 && X <= x1 && Y >= y0 && Y <= y1) sel.add(svxNid(si, ni)); }));
    N.sel = sel; svvOverlay(v);
  }, () => {
    v.band = null;
    if (!moved) { if (N.sel.size) N.sel = new Set(); else { svxNodesClose(v); return; } }
    svvOverlay(v); svvSide(v);
  });
}
/* dalla tastiera, col modo dei punti aperto */
function svxNodesKey(v, e) {
  const N = v.nod, k = e.key, mod = e.ctrlKey || e.metaKey; if (!N || !svxNodesSync(v)) return false;
  if (mod && k.toLowerCase() === 'a') { N.sel = new Set(N.subs.flatMap((sp, si) => sp.n.map((q, ni) => svxNid(si, ni)))); svvOverlay(v); svvSide(v); return true; }
  if (mod || e.altKey) return false;
  if (k === 'Delete' || k === 'Backspace') { if (N.sel.size) svxNodeDel(v); return true; }
  if (k === 'Enter') { svxNodesClose(v); return true; }
  if (k === 'Tab') {
    const all = N.subs.flatMap((sp, si) => sp.n.map((q, ni) => svxNid(si, ni))), cur = all.indexOf([...N.sel].pop());
    N.sel = new Set([all[(cur + (e.shiftKey ? -1 : 1) + all.length) % all.length]]); svvOverlay(v); svvSide(v); return true;
  }
  const dir = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
  if (dir && N.sel.size) {
    const s = (e.shiftKey ? 10 : 1), [dx, dy] = svkLin(N.Minv, dir[0] * s, dir[1] * s);
    for (const id of N.sel) { const p = svxNat(N, id).q; p.x += dx; p.y += dy; if (p.i) { p.i[0] += dx; p.i[1] += dy; } if (p.o) { p.o[0] += dx; p.o[1] += dy; } }
    svxNodesWrite(v, N.sel.size > 1 ? `Spostati ${N.sel.size} punti` : 'Spostato un punto', { join: `nodo:${svvK(N.p)}`, wait: 900 });
    return true;
  }
  if (dir) return true;
  return false;
}
/* Design: le coordinate del punto scelto (uno solo), nello spazio dell'elemento come le scrive il file */
function svxNodeVals(v) {
  const N = v.nod; if (!N || N.sel.size !== 1 || !svxNodesSync(v)) return {};
  const q = svxNat(N, [...N.sel][0]).q; return { nx: q.x, ny: q.y, nk: q.k };
}
function svxNodeTo(v, k, val) {
  const N = v.nod; if (!N || N.sel.size !== 1) return false;
  const q = svxNat(N, [...N.sel][0]).q, dx = k === 'nx' ? val - q.x : 0, dy = k === 'ny' ? val - q.y : 0; if (!dx && !dy) return false;
  q.x += dx; q.y += dy; if (q.i) { q.i[0] += dx; q.i[1] += dy; } if (q.o) { q.o[0] += dx; q.o[1] += dy; }
  return svxNodesWrite(v, 'Spostato un punto', { join: `side-${k}:${svvK(N.p)}`, wait: 1200 });
}
/* da forma a tracciato senza toccare i punti: il bottone «Tracciato» di Completo */
function svxConvert(v) {
  const p = v.sel.length === 1 ? v.sel[0] : null, n = p && svgAt(v.d, p);
  if (!n || n.tag === 'path' || !SVX_EDITABLE.has(n.tag)) return false;
  const subs = svxModelOf(n); if (!subs) return false;
  return svkCommit(v, `${svkQ(n)} è diventato un tracciato`, () => { svxToPath(v.d, p, svxWriteD(subs)); return [p]; });
}
