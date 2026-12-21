/* ——— l'inchiostro (v31): le penne, uguali nel documento di testo e nel PDF ———
   Una mano sola (`INK_HAND`) per tutta l'app: la penna scelta, il colore e lo spessore di ciascuna penna,
   le penne salvate, la forma automatica. Il documento di testo e il PDF la leggono tutti e due, e
   l'astuccio (`pdk*`, in `pdf-tools.js`) la mostra uguale nei due posti. Il disegno SVG, Excalidraw e la
   Lavagna hanno i loro attrezzi e non passano di qui.

   · Un tratto è { pen, c, s, pts:[x,y,x,y…], f?:[…], t?:[…] }: `f` è quanto la punta si allarga in ogni punto
     (pressione e velocità, misurate mentre scrivi), `t` i millesimi dall'inizio del tratto (per Riproduci).
     Senza `f` la larghezza è costante; senza `pen` è una biro (i tratti di prima della v31).
   · Si salvano i punti assottigliati (`inkFinish`); la curva si liscia solo quando si dipinge (Chaikin due volte).
   · Le penne a larghezza fissa (biro, pennarello, evidenziatore) sono un tracciato col tratto tondo; le altre
     un contorno pieno: un cerchio per punto e un quadrilatero per pezzo, tutti girati nello stesso verso,
     così la regola «nonzero» li unisce senza buchi. La calligrafica striscia una punta piatta a 45°.
   · Lo stesso testo del tracciato va bene per `new Path2D()` (le pagine del documento) e per `<path d>` (il PDF).
   · I nomi cominciano per `ink`. */
const INK_PENS = {
  biro: ['Biro', 'pen-biro'], stilo: ['Stilografica', 'nib'], pennello: ['Pennello', 'pen-brush'],
  pennarello: ['Pennarello', 'pen-marker'], matita: ['Matita', 'pencil'], calli: ['Calligrafica', 'pen-calli'],
};
const INK_KINDS = Object.keys(INK_PENS);
/* gli spessori che si scelgono, in punti, per ogni penna */
const INK_W = { biro: [0.75, 1.25, 2, 3], stilo: [1, 1.75, 2.75, 4], pennello: [2, 4, 7, 11], pennarello: [2, 3.5, 5, 8], matita: [0.75, 1.25, 2, 3], calli: [2, 3.5, 5, 7], hi: [8, 12, 18] };
const INK_ALPHA = { pennarello: 0.9, matita: 0.92 };
const INK_LINE = new Set(['biro', 'pennarello', 'hi']);
/* i limiti di WordCraft (`ink.rs`): oltre, il tratto si chiude da sé e ne comincia un altro */
const INK_MAX = { points: 5000, pens: 24, loop: 512, hold: 500 };
const INK_HAND = {
  pen: 'biro', auto: true,
  style: {
    biro: { c: '#1c1f1e', s: 1.25 }, stilo: { c: '#1f6fd0', s: 1.75 }, pennello: { c: '#1c1f1e', s: 4 }, pennarello: { c: '#d2332b', s: 3.5 },
    matita: { c: '#1c1f1e', s: 1.25 }, calli: { c: '#1c1f1e', s: 3.5 }, hi: { c: '#ffe45c', s: 12 },
  },
  saved: [{ pen: 'stilo', c: '#1f6fd0', s: 1.75 }, { pen: 'pennarello', c: '#d2332b', s: 3.5 }, { pen: 'hi', c: '#a8ee9a', s: 12 }],
};
/* la penna di un tratto, e gli spessori che offre l'attrezzo in mano ('pen' o 'hi') */
const inkPen = (it) => (it.k === 'hi' || it.pen === 'hi' ? 'hi' : INK_PENS[it.pen] ? it.pen : 'biro');
const inkWidths = (g) => (g === 'pen' ? INK_W[INK_HAND.pen] : g === 'hi' ? INK_W.hi : null);
const inkStyle = (g) => (g === 'hi' ? INK_HAND.style.hi : INK_HAND.style[INK_HAND.pen]);
const inkPt = (s) => String(s).replace('.', ',');

/* ——— mentre scrivi: quanto si allarga la punta ———
   Il mouse non ha pressione (vale a metà): la stilografica e il pennello rispondono allora alla velocità. */
function inkF(pen, e, v) {
  const p = e && (e.pointerType === 'pen' || (e.pointerType === 'touch' && e.pressure > 0 && e.pressure !== 0.5)) ? clamp(e.pressure, 0.05, 1) : 0.5;
  if (pen === 'stilo') return clamp(1.3 - v * 0.45, 0.5, 1.3) * (0.7 + 0.6 * p);
  if (pen === 'pennello') return clamp(0.35 + 1.5 * p, 0.3, 1.85) * clamp(1.25 - v * 0.3, 0.55, 1.25);
  if (pen === 'matita') return 0.75 + 0.5 * p;
  if (pen === 'biro') return 0.9 + 0.2 * p;
  return 1;
}
/* un misuratore per tratto: dato un punto (in punti della pagina) e il suo evento, dà [f, t] */
function inkMeter(pen) {
  let last = null, sp = 0, f = null, t0 = null;
  return (x, y, e) => {
    const now = e && e.timeStamp ? e.timeStamp : performance.now(); if (t0 === null) t0 = now;
    if (last) { const dt = Math.max(1, now - last[2]); sp = sp * 0.6 + 0.4 * Math.hypot(x - last[0], y - last[1]) / dt; }
    const raw = inkF(pen, e, sp); f = f === null ? raw : f * 0.65 + raw * 0.35; last = [x, y, now];
    return [+f.toFixed(2), Math.round(now - t0)];
  };
}
/* alla fine del tratto: via i punti che non cambiano la forma, tenendo per quelli rimasti la loro larghezza e il loro tempo */
function inkFinish(pts, f, t, eps, plain) {
  const n = pts.length / 2, keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1;
  if (plain || n < 3) keep.fill(1);
  else {
    const stack = [[0, n - 1]];
    while (stack.length) {
      const [a, b] = stack.pop(); let far = -1, max = eps;
      for (let k = a + 1; k < b; k++) {
        /* un punto dove la larghezza cambia molto resta, anche se la linea è dritta */
        const dist = pdfSeg(pts[2 * k], pts[2 * k + 1], pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]) + (f ? Math.abs(f[k] - (f[a] + f[b]) / 2) * eps * 3 : 0);
        if (dist > max) { max = dist; far = k; }
      }
      if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
    }
  }
  const out = { pts: [] }; if (f) out.f = []; if (t) out.t = [];
  for (let k = 0; k < n; k++) if (keep[k]) { out.pts.push(+pts[2 * k].toFixed(2), +pts[2 * k + 1].toFixed(2)); if (f) out.f.push(f[k]); if (t) out.t.push(t[k]); }
  return out;
}

/* ——— la curva: Chaikin due volte, portandosi dietro larghezze e tempi; i capi restano dove sono ———
   Il taglio di ogni angolo è un quarto del lato ma al più `cap` (nelle unità del tratto): la semplificazione lascia lati
   lunghi dove la mano va dritta, e il quarto di un lato di 40 punti cancellava l'angolo (un rettangolo a mano diventava
   una capsula, una spunta veloce una U). I tremolii fitti, a punti vicini, si levigano come prima */
function inkSmooth(P, F, T, times = 2, cap = Infinity) {
  for (let r = 0; r < times; r++) {
    const n = P.length / 2; if (n < 3) break;
    const p = [P[0], P[1]], f = F ? [F[0]] : null, t = T ? [T[0]] : null;
    for (let k = 0; k < n - 1; k++) {
      const ax = P[2 * k], ay = P[2 * k + 1], bx = P[2 * k + 2], by = P[2 * k + 3], len = Math.hypot(bx - ax, by - ay);
      const q = len > cap * 4 ? cap / len : 0.25, v = 1 - q;
      p.push(v * ax + q * bx, v * ay + q * by, q * ax + v * bx, q * ay + v * by);
      if (f) f.push(v * F[k] + q * F[k + 1], q * F[k] + v * F[k + 1]);
      if (t) t.push(v * T[k] + q * T[k + 1], q * T[k] + v * T[k + 1]);
    }
    p.push(P[2 * n - 2], P[2 * n - 1]); if (f) f.push(F[n - 1]); if (t) t.push(T[n - 1]);
    P = p; F = f; T = t;
  }
  return { P, F, T };
}
const inkSmoothstep = (x) => { const v = clamp(x, 0, 1); return v * v * (3 - 2 * v); };
/* il raggio della punta in ogni punto: la larghezza misurata, e per pennello e stilografica i capi che si assottigliano */
function inkRadii(pen, s, P, F, live) {
  const n = P.length / 2, r = new Array(n), acc = [0]; let L = 0;
  for (let k = 1; k < n; k++) { L += Math.hypot(P[2 * k] - P[2 * k - 2], P[2 * k + 1] - P[2 * k - 1]); acc.push(L); }
  const ramp = live ? s * 3 + 4 : Math.min(L * 0.18, s * 3 + 4), taper = pen === 'pennello' || pen === 'stilo';
  for (let k = 0; k < n; k++) {
    let m = 1;
    if (taper && ramp > 0) {
      const a = inkSmoothstep(acc[k] / ramp), b = live ? 1 : inkSmoothstep((L - acc[k]) / ramp);   /* mentre scrivi la fine non si sa ancora */
      m = pen === 'pennello' ? (0.3 + 0.7 * a) * (0.3 + 0.7 * b) : (0.78 + 0.22 * a) * (0.62 + 0.38 * b);
    }
    r[k] = Math.max(0.12, (s / 2) * (F ? F[k] : 1) * m);
  }
  return r;
}

/* ——— il tracciato ——— */
const inkF2 = (v) => +v.toFixed(2);
const inkCircle = (x, y, r) => `M${inkF2(x + r)} ${inkF2(y)}A${inkF2(r)} ${inkF2(r)} 0 1 1 ${inkF2(x - r)} ${inkF2(y)}A${inkF2(r)} ${inkF2(r)} 0 1 1 ${inkF2(x + r)} ${inkF2(y)}Z`;
/* un quadrilatero girato come i cerchi (area di Gauss positiva, con la y in giù) */
function inkQuad(q) {
  let a = 0; for (let k = 0; k < 4; k++) { const j = (k + 1) % 4; a += q[2 * k] * q[2 * j + 1] - q[2 * j] * q[2 * k + 1]; }
  if (Math.abs(a) < 1e-6) return '';
  const o = a > 0 ? [0, 1, 2, 3] : [3, 2, 1, 0];
  return `M${inkF2(q[2 * o[0]])} ${inkF2(q[2 * o[0] + 1])}L${inkF2(q[2 * o[1]])} ${inkF2(q[2 * o[1] + 1])}L${inkF2(q[2 * o[2]])} ${inkF2(q[2 * o[2] + 1])}L${inkF2(q[2 * o[3]])} ${inkF2(q[2 * o[3] + 1])}Z`;
}
/* il contorno di una punta tonda: cerchi nei punti, quadrilateri fra un punto e il successivo */
function inkRound(P, R, from = 0) {
  let d = ''; const n = P.length / 2;
  for (let k = from; k < n; k++) {
    d += inkCircle(P[2 * k], P[2 * k + 1], R[k]);
    if (k === 0) continue;
    const ax = P[2 * k - 2], ay = P[2 * k - 1], bx = P[2 * k], by = P[2 * k + 1], l = Math.hypot(bx - ax, by - ay); if (l < 1e-3) continue;
    const nx = -(by - ay) / l, ny = (bx - ax) / l, ra = R[k - 1], rb = R[k];
    d += inkQuad([ax + nx * ra, ay + ny * ra, bx + nx * rb, by + ny * rb, bx - nx * rb, by - ny * rb, ax - nx * ra, ay - ny * ra]);
  }
  return d;
}
/* la calligrafica: una punta piatta inclinata di 45°, larga `s`, sottile un ottavo */
function inkNib(P, s, from = 0) {
  const w = s / 2, th = Math.max(0.35, s * 0.06), nx = w * Math.SQRT1_2, ny = -w * Math.SQRT1_2, mx = th * Math.SQRT1_2, my = th * Math.SQRT1_2;
  let d = ''; const n = P.length / 2;
  for (let k = from; k < n; k++) {
    const x = P[2 * k], y = P[2 * k + 1];
    d += inkQuad([x + nx + mx, y + ny + my, x + nx - mx, y + ny - my, x - nx - mx, y - ny - my, x - nx + mx, y - ny + my]);
    if (k > 0) { const ax = P[2 * k - 2], ay = P[2 * k - 1]; d += inkQuad([ax + nx, ay + ny, x + nx, y + ny, x - nx, y - ny, ax - nx, ay - ny]); }
  }
  return d;
}
/* il tracciato di un tratto salvato, nelle sue coordinate. Una forma spezzata (`poly`) resta a lati dritti */
const inkPathMemo = new WeakMap();
function inkPath(it) {
  const key = `${it.pen}|${it.s}|${it.pts.length}|${it.pts[0]}|${it.pts[it.pts.length - 1]}`, memo = inkPathMemo.get(it); if (memo && memo.key === key) return memo.d;
  const pen = inkPen(it), P0 = it.pts; let d;
  if (it.poly) { d = `M${inkF2(P0[0])} ${inkF2(P0[1])}`; for (let k = 2; k < P0.length; k += 2) d += `L${inkF2(P0[k])} ${inkF2(P0[k + 1])}`; }
  else if (P0.length === 2) d = INK_LINE.has(pen) ? `M${inkF2(P0[0])} ${inkF2(P0[1])}h0` : inkCircle(P0[0], P0[1], Math.max(0.12, it.s / 2 * (it.f ? it.f[0] : 1)));
  else {
    const { P, F } = inkSmooth(P0, it.f, null, 2, 1.5 + (it.s || 1));   /* angoli arrotondati di poco: come la punta vera */
    if (INK_LINE.has(pen)) d = pdfPath(P);
    else if (pen === 'calli') d = inkNib(P, it.s);
    else d = inkRound(P, inkRadii(pen, it.s, P, F));
  }
  inkPathMemo.set(it, { key, d }); return d;
}
/* quanto il segno sporge dai suoi punti: per il riquadro e per il colpo */
const inkReach = (it) => (it.s || 1) / 2 * (it.f && it.f.length ? Math.max(...it.f) : 1) * (inkPen(it) === 'calli' ? 1.05 : 1);

/* ——— la grana della matita: un quadratino di 48 pixel, sempre lo stesso (le foto non cambiano da una volta all'altra) ——— */
const inkGrainMemo = new Map();
function inkGrainCanvas(color) {
  let cv = inkGrainMemo.get(color); if (cv) return cv;
  cv = document.createElement('canvas'); cv.width = cv.height = 48; const c = cv.getContext('2d'), img = c.createImageData(48, 48);
  const probe = document.createElement('canvas').getContext('2d'); probe.fillStyle = color; probe.fillRect(0, 0, 1, 1); const [r, g, b] = probe.getImageData(0, 0, 1, 1).data;
  let seed = 0x9e3779b9; const rnd = () => { seed = (seed + 0x6d2b79f5) | 0; let x = Math.imul(seed ^ (seed >>> 15), 1 | seed); x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x; return ((x ^ (x >>> 14)) >>> 0) / 4294967296; };
  const noise = Array.from({ length: 48 * 48 }, rnd);
  for (let y = 0; y < 48; y++) for (let x = 0; x < 48; x++) {
    /* un po' di fibra in orizzontale: la media con i vicini a destra e a sinistra */
    const v = (noise[y * 48 + x] * 2 + noise[y * 48 + ((x + 1) % 48)] + noise[y * 48 + ((x + 47) % 48)]) / 4, o = (y * 48 + x) * 4;
    img.data[o] = r; img.data[o + 1] = g; img.data[o + 2] = b; img.data[o + 3] = Math.round(255 * (0.55 + 0.4 * v));
  }
  c.putImageData(img, 0, 0); inkGrainMemo.set(color, cv); return cv;
}
const inkGrainUrl = (color) => inkGrainCanvas(color).toDataURL();
/* la grana come maschera CSS del canvas vivo (`--ink-grain`): la si mette una volta, la prima volta che serve */
function inkGrainVar() { const r = document.documentElement; if (!r.style.getPropertyValue('--ink-grain')) r.style.setProperty('--ink-grain', `url(${inkGrainUrl('#000000')})`); }
/* sul canvas: 48 pixel della grana in 24 punti, qualunque sia lo zoom */
function inkGrain(c, color) { const p = c.createPattern(inkGrainCanvas(color), 'repeat'); p.setTransform(new DOMMatrix().scale(0.5)); return p; }

/* ——— dipingere un tratto su un canvas già portato nelle coordinate del tratto ——— */
function inkPaint(c, it, color, opt = {}) {
  const pen = inkPen(it), path = new Path2D(inkPath(it)); c.save();
  c.globalAlpha *= (opt.alpha ?? 1) * (INK_ALPHA[pen] || 1);
  if (opt.blend) c.globalCompositeOperation = opt.blend;
  if (INK_LINE.has(pen) || it.poly) { c.strokeStyle = color; c.lineWidth = it.s; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(path); }
  else { c.fillStyle = pen === 'matita' ? inkGrain(c, color) : color; c.fill(path); }
  c.restore();
}

/* ——— il tratto vivo: un canvas grande quanto la finestra, dove a ogni punto si aggiunge solo il pezzo nuovo ———
   Il canvas dipinge tutto pieno (alfa 1), così i pezzi che si sovrappongono non si scuriscono; la trasparenza del
   pennarello e della matita, la grana e il «moltiplica» dell'evidenziatore li mette il CSS sull'intero canvas
   (`.ink-live[data-pen]`). La curva si liscia solo alla fine: alzando la penna il tratto si posa appena più morbido. */
function inkLive(cv, pen, s, color) {
  const c = cv.getContext('2d', { desynchronized: true }), P = [], F = [];
  cv.dataset.pen = pen; if (pen === 'matita') inkGrainVar();
  let from = 0;
  const L = {
    P, F,
    /* frame(): [scala, x, y] dai punti del tratto ai pixel del canvas */
    add(x, y, f) { P.push(x, y); F.push(f); },
    reset(pts, fs) { P.length = 0; F.length = 0; P.push(...pts); F.push(...fs); from = 0; },
    draw(frame, full) {
      const [k, ox, oy] = frame; c.setTransform(1, 0, 0, 1, 0, 0);
      if (full) { c.clearRect(0, 0, cv.width, cv.height); from = 0; }
      if (from >= P.length / 2) return;
      c.setTransform(k, 0, 0, k, ox, oy); c.fillStyle = color;
      const R = inkRadii(pen === 'hi' ? 'biro' : pen, s, P, INK_LINE.has(pen) ? null : F, true);
      const start = Math.max(0, from - 1), sub = P.slice(2 * start), subR = R.slice(start);
      c.fill(new Path2D(pen === 'calli' ? inkNib(sub, s, from - start) : inkRound(sub, subR, from - start)));
      from = P.length / 2;
    },
    /* una forma riconosciuta al posto del tratto: si mostra subito, a tratto fisso */
    shape(frame, d) { const [k, ox, oy] = frame; c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); c.setTransform(k, 0, 0, k, ox, oy); c.strokeStyle = color; c.lineWidth = Math.max(s, 1); c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(new Path2D(d)); },
    clear() { c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, cv.width, cv.height); delete cv.dataset.pen; },
  };
  return L;
}
/* tenere ferma la penna: dopo mezzo secondo nello stesso punto, `fire()` (la forma automatica) */
function inkHold(fire) {
  let tm = null, at = null;
  return {
    move(x, y) { if (at && Math.hypot(x - at[0], y - at[1]) < 3) return; at = [x, y]; clearTimeout(tm); if (INK_HAND.auto) tm = setTimeout(fire, INK_MAX.hold); },
    stop() { clearTimeout(tm); tm = null; },
  };
}

/* ——— il lazo ——— */
/* pari e dispari: un punto è dentro se una semiretta verso destra taglia il giro un numero dispari di volte */
function inkInside(loop, x, y) {
  let inn = false; const n = loop.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = loop[2 * i], yi = loop[2 * i + 1], xj = loop[2 * j], yj = loop[2 * j + 1];
    if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) inn = !inn;
  }
  return inn;
}
/* un segno è preso se è dentro la maggioranza dei suoi punti (al più 64 campioni) */
function inkLassoed(loop, samples) {
  const n = samples.length / 2; if (!n || loop.length < 6) return false;
  const step = Math.max(1, Math.floor(n / 64)); let inn = 0, tot = 0;
  for (let k = 0; k < n; k += step) { tot++; if (inkInside(loop, samples[2 * k], samples[2 * k + 1])) inn++; }
  return inn * 2 > tot;
}
/* il giro del lazo non supera 512 punti: oltre, se ne tiene uno ogni tanti */
function inkLoop(pts) { const n = pts.length / 2; if (n <= INK_MAX.loop) return pts; const m = Math.ceil(n / INK_MAX.loop), out = []; for (let k = 0; k < n; k += m) out.push(pts[2 * k], pts[2 * k + 1]); return out; }
const inkLoopPath = (loop) => { let d = ''; for (let k = 0; k < loop.length; k += 2) d += `${k ? 'L' : 'M'}${inkF2(loop[k])} ${inkF2(loop[k + 1])}`; return d + 'Z'; };

/* ——— riconoscere una forma ———
   Da un tratto (punti piatti, in qualunque coordinata): una linea, una freccia, un triangolo, un rettangolo,
   un'ellisse, un poligono fino a 8 lati; null se è scrittura. Tutto nelle coordinate dei punti. */
function inkBounds(P) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < P.length; k += 2) { x0 = Math.min(x0, P[k]); x1 = Math.max(x1, P[k]); y0 = Math.min(y0, P[k + 1]); y1 = Math.max(y1, P[k + 1]); } return [x0, y0, x1, y1]; }
function inkLength(P, a = 0, b = P.length / 2 - 1) { let L = 0; for (let k = a + 1; k <= b; k++) L += Math.hypot(P[2 * k] - P[2 * k - 2], P[2 * k + 1] - P[2 * k - 1]); return L; }
function inkDev(P, a, b) { let m = 0; for (let k = a + 1; k < b; k++) m = Math.max(m, pdfSeg(P[2 * k], P[2 * k + 1], P[2 * a], P[2 * a + 1], P[2 * b], P[2 * b + 1])); return m; }
function inkShape(P) {
  const n = P.length / 2; if (n < 3) return null;
  const [x0, y0, x1, y1] = inkBounds(P), diag = Math.hypot(x1 - x0, y1 - y0), L = inkLength(P); if (L < 12 || diag < 8) return null;
  const sx = P[0], sy = P[1], ex = P[2 * n - 2], ey = P[2 * n - 1], gap = Math.hypot(ex - sx, ey - sy);
  if (gap < 0.25 * diag && L > 1.8 * diag) {
    /* chiusa: gli angoli con Ramer–Douglas–Peucker all'8% della diagonale */
    const v = pdfThin(P, diag * 0.08); if (v.length > 4 && Math.hypot(v[v.length - 2] - v[0], v[v.length - 1] - v[1]) < 0.25 * diag) v.length -= 2;
    const m = v.length / 2;
    if (m === 3) return { k: 'tri', pts: [...v, v[0], v[1]] };
    if (m === 4) {
      let right = true, axis = true;
      for (let k = 0; k < 4; k++) {
        const a = [v[2 * ((k + 3) % 4)], v[2 * ((k + 3) % 4) + 1]], b = [v[2 * k], v[2 * k + 1]], c = [v[2 * ((k + 1) % 4)], v[2 * ((k + 1) % 4) + 1]];
        const u = [a[0] - b[0], a[1] - b[1]], w = [c[0] - b[0], c[1] - b[1]], cos = (u[0] * w[0] + u[1] * w[1]) / (Math.hypot(...u) * Math.hypot(...w) || 1);
        if (Math.abs(cos) > 0.42) right = false;
        const ang = Math.abs(Math.atan2(w[1], w[0])) % (Math.PI / 2); if (Math.min(ang, Math.PI / 2 - ang) > 0.35) axis = false;
      }
      if (right && axis) return { k: 'rect', x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    }
    /* l'ellisse dritta del riquadro: quanto il raggio, normalizzato, si scosta da 1 */
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, rx = Math.max(1, (x1 - x0) / 2), ry = Math.max(1, (y1 - y0) / 2); let err = 0;
    for (let k = 0; k < n; k++) err += Math.abs(Math.hypot((P[2 * k] - cx) / rx, (P[2 * k + 1] - cy) / ry) - 1);
    if (err / n < 0.12 && m !== 3) return { k: 'ellipse', x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
    if (m >= 4 && m <= 8) return { k: 'poly', pts: [...v, v[0], v[1]] };
    return null;
  }
  /* aperta: una freccia finisce con un uncino (la punta è il punto più lontano dall'inizio, poi il tratto torna indietro) */
  let tip = 0, far = 0; for (let k = 1; k < n; k++) { const dd = Math.hypot(P[2 * k] - sx, P[2 * k + 1] - sy); if (dd > far) { far = dd; tip = k; } }
  if (tip > 1 && tip < n - 1) {
    const shaft = inkLength(P, 0, tip), hook = L - shaft, tx = P[2 * tip], ty = P[2 * tip + 1];
    if (hook > 0.06 * L && hook < 0.45 * L && inkDev(P, 0, tip) < 0.08 * shaft) {
      const back = [P[2 * n - 2] - tx, P[2 * n - 1] - ty], dir = [tx - sx, ty - sy], cos = (back[0] * dir[0] + back[1] * dir[1]) / (Math.hypot(...back) * Math.hypot(...dir) || 1);
      if (cos < -0.3) return { k: 'arrow', x: sx, y: sy, x2: tx, y2: ty };
    }
  }
  if (inkDev(P, 0, n - 1) < 0.06 * Math.max(gap, 1) && gap > 0.6 * L) return { k: 'line', x: sx, y: sy, x2: ex, y2: ey };
  return null;
}
/* il tracciato di una forma riconosciuta, per mostrarla mentre tieni ferma la penna */
function inkShapePath(sh) {
  const f = inkF2;
  if (sh.k === 'line') return `M${f(sh.x)} ${f(sh.y)}L${f(sh.x2)} ${f(sh.y2)}`;
  if (sh.k === 'arrow') { const a = Math.atan2(sh.y2 - sh.y, sh.x2 - sh.x), l = Math.min(Math.hypot(sh.x2 - sh.x, sh.y2 - sh.y) * 0.4, 10), p = (s) => `${f(sh.x2 - l * Math.cos(a + s))} ${f(sh.y2 - l * Math.sin(a + s))}`; return `M${f(sh.x)} ${f(sh.y)}L${f(sh.x2)} ${f(sh.y2)}M${p(0.46)}L${f(sh.x2)} ${f(sh.y2)}L${p(-0.46)}`; }
  if (sh.k === 'rect') return `M${f(sh.x)} ${f(sh.y)}h${f(sh.w)}v${f(sh.h)}h${f(-sh.w)}Z`;
  if (sh.k === 'ellipse') { const rx = sh.w / 2, ry = sh.h / 2, cx = sh.x + rx; return `M${f(cx - rx)} ${f(sh.y + ry)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx + rx)} ${f(sh.y + ry)}A${f(rx)} ${f(ry)} 0 1 1 ${f(cx - rx)} ${f(sh.y + ry)}Z`; }
  return inkLoopPath(sh.pts.slice(0, -2));
}
const INK_SHAPE_NAME = { line: 'linea', arrow: 'freccia', tri: 'triangolo', rect: 'rettangolo', ellipse: 'ellisse', poly: 'poligono' };
const INK_SHAPE_ONE = { line: 'una linea', arrow: 'una freccia', tri: 'un triangolo', rect: 'un rettangolo', ellipse: "un'ellisse", poly: 'un poligono' };

/* ——— Riproduci: i tratti tornano a scriversi nell'ordine in cui sono nati, al loro ritmo ———
   `list` è [{ it, frame }] già in ordine; `paint(k, it)` dipinge il tratto k (anche tagliato); ritorna `stop()`.
   Le pause fra un tratto e l'altro si accorciano, e un documento lungo non dura più di 12 secondi. */
function inkDur(it) { return it.t && it.t.length > 1 ? Math.max(60, it.t[it.t.length - 1]) : Math.max(120, inkLength(it.pts) / 0.35); }
function inkCut(it, ms) {
  const n = it.pts.length / 2, T = it.t && it.t.length === n ? it.t : null, total = inkDur(it); if (ms >= total) return it;
  let k = 1;
  if (T) { while (k < n && T[k] <= ms) k++; }
  else { const want = inkLength(it.pts) * ms / total; let acc = 0; while (k < n) { const l = Math.hypot(it.pts[2 * k] - it.pts[2 * k - 2], it.pts[2 * k + 1] - it.pts[2 * k - 1]); if (acc + l > want) break; acc += l; k++; } }
  const out = { ...it, pts: it.pts.slice(0, 2 * Math.max(1, k)) }; if (it.f) out.f = it.f.slice(0, Math.max(1, k)); if (it.t) out.t = it.t.slice(0, Math.max(1, k)); return out;
}
function inkPlay(list, paint, end) {
  const gaps = list.map((x, k) => (k ? 180 : 0)), durs = list.map((x) => inkDur(x.it)), sum = durs.reduce((a, b) => a + b, 0) + gaps.reduce((a, b) => a + b, 0);
  const speed = Math.max(1.4, sum / 12000), t0 = performance.now(); let raf = 0, on = true;
  const tick = () => {
    if (!on) return; let ms = (performance.now() - t0) * speed, k = 0;
    for (; k < list.length; k++) { ms -= gaps[k]; if (ms < durs[k]) break; ms -= durs[k]; }
    paint(k, list.length, k < list.length ? inkCut(list[k].it, Math.max(0, ms)) : null);
    if (k >= list.length) { on = false; end(false); return; }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  return { stop() { if (!on) return; on = false; cancelAnimationFrame(raf); end(true); } };
}

/* ——— le penne salvate (fino a 24): una penna, un colore, uno spessore ——— */
const inkSavedName = (p) => `${p.pen === 'hi' ? 'Evidenziatore' : INK_PENS[p.pen][0]} ${inkColorName(p.c, p.pen === 'hi')}, ${inkPt(p.s)} pt`;
function inkColorName(c, hi) { const row = (hi ? PDK_HI : PDK_INK).find((x) => x[0] === c); return row ? row[1].toLowerCase() : c; }
/* `g` è l'attrezzo in mano: si salva ciò che ha adesso. Torna un messaggio quando non si può */
function inkSave(g) {
  const H = INK_HAND, st = inkStyle(g), p = { pen: g === 'hi' ? 'hi' : H.pen, c: st.c, s: st.s };
  if (H.saved.some((x) => x.pen === p.pen && x.c === p.c && x.s === p.s)) return 'Questa penna è già fra quelle salvate.';
  if (H.saved.length >= INK_MAX.pens) return `Hai già ${INK_MAX.pens} penne salvate: togline una per salvarne un'altra.`;
  H.saved.push(p); return null;
}
/* prende una penna salvata: dice quale attrezzo ('pen' o 'hi') mettere in mano */
function inkUse(k) {
  const H = INK_HAND, p = H.saved[k]; if (!p) return null;
  if (p.pen === 'hi') { Object.assign(H.style.hi, { c: p.c, s: p.s }); return 'hi'; }
  H.pen = p.pen; Object.assign(H.style[p.pen], { c: p.c, s: p.s }); return 'pen';
}
const inkUnsave = (k) => { INK_HAND.saved.splice(k, 1); };
/* la traccia di una penna, per i bottoni: la sua figura, il suo spessore e il suo colore */
function inkSwatch(pen, s, c) {
  const k = pen === 'hi' ? 'hi' : pen, P = [3, 15, 7, 11.5, 11, 13.5, 15, 9, 19, 10.5], it = { pen: k, s: clamp(s * (k === 'hi' ? 0.42 : k === 'pennello' ? 0.55 : 1), 1, 6), pts: P, f: k === 'stilo' || k === 'pennello' ? [0.6, 1.1, 1.3, 1, 0.7] : null };
  const d = inkPath(it), line = INK_LINE.has(k);
  return `<svg class="ink-sw" data-pen="${k}" viewBox="0 0 22 22" width="22" height="22" aria-hidden="true"><path d="${d}" ${line ? `fill="none" stroke="${c}" stroke-width="${it.s}" stroke-linecap="round" stroke-linejoin="round"` : `fill="${c}"`}/></svg>`;
}

/* ——— la grana della matita nei disegni SVG (il PDF): un motivo per colore, in un <svg> nascosto della pagina ———
   24 punti di lato, come sul canvas: la grana è la stessa a ogni zoom. */
const inkDefsMemo = new Map();
function inkDefs(color) {
  let id = inkDefsMemo.get(color); if (id) return id;
  const NS = 'http://www.w3.org/2000/svg'; let host = document.getElementById('ink-defs');
  if (!host) { host = document.createElementNS(NS, 'svg'); host.id = 'ink-defs'; host.setAttribute('aria-hidden', 'true'); host.setAttribute('width', '0'); host.setAttribute('height', '0'); host.style.position = 'absolute'; host.append(document.createElementNS(NS, 'defs')); document.body.append(host); }
  id = `ink-grana-${inkDefsMemo.size}`;
  const p = document.createElementNS(NS, 'pattern'), img = document.createElementNS(NS, 'image');
  for (const [k, v] of [['id', id], ['patternUnits', 'userSpaceOnUse'], ['width', '24'], ['height', '24']]) p.setAttribute(k, v);
  for (const [k, v] of [['href', inkGrainUrl(color)], ['width', '24'], ['height', '24'], ['preserveAspectRatio', 'none']]) img.setAttribute(k, v);
  p.append(img); host.firstChild.append(p); inkDefsMemo.set(color, id); return id;
}

/* ——— la barretta sopra i segni presi col lazo: la stessa nel documento e nel PDF ———
   Sposta (si trascina il riquadro), Colore, Trasforma in forma, Riproduci, Elimina. */
function inkSelBar(n, o) {
  const b = (k, icon, name, tip, extra = '') => `<button type="button" class="ink-sel-b" data-ink="${k}" aria-label="${name}" data-tip="${tip}"${extra}>${icon}</button>`;
  return `<span class="ink-sel-n">${n === 1 ? '1 segno' : `${n} segni`}</span><i class="ink-sel-sep" aria-hidden="true"></i>`
    + b('color', `<span class="ink-dot" style="--c:${o.color}"></span>`, 'Colore', 'Colore', ' aria-haspopup="menu"')
    + b('shape', ic('shapes', 18), 'Trasforma in forma', 'Trasforma in forma|i segni che somigliano a una forma', o.shape ? '' : ' disabled')
    + b('play', ic(o.playing ? 'stop' : 'replay', 18), o.playing ? 'Ferma' : 'Riproduci', o.playing ? 'Ferma' : 'Riproduci|i segni tornano a scriversi', `${o.play ? '' : ' disabled'} aria-pressed="${!!o.playing}"`)
    + b('del', ic('trash', 18), 'Elimina', 'Elimina|Canc');
}
/* dopo aver riscritto la barretta, il fuoco torna sul tasto di prima; se quel tasto ora è spento (Trasforma in forma
   dopo averla usata) va sul primo acceso che segue, o su quello prima: il fuoco resta nella barretta e non cade sulla
   pagina, dove Ctrl+Z e Canc non arriverebbero più */
function inkSelKeep(el, keep) {
  if (!keep) return; const bs = [...el.querySelectorAll('[data-ink]')], k = bs.findIndex((b) => b.dataset.ink === keep); if (k < 0) return;
  const n = [...bs.slice(k), ...bs.slice(0, k).reverse()].find((b) => !b.disabled); if (n) n.focus({ preventScroll: true });
}
/* i colori per ricolorare: quelli della penna, o quelli dell'evidenziatore se sono tutti evidenziatori */
const inkColorItems = (hi, cur, tint, run) => (hi ? PDK_HI : PDK_INK).map(([c, t]) => ({ t, check: c === cur, gl: `<span class="ink-dot" style="--c:${tint(c)}"></span>`, run: () => run(c) }));
/* dove va la barretta: sopra il riquadro preso, o sotto se sopra non c'è posto; mai fuori dal palco */
function inkSelPlace(bar, box, W, H, pad = 8) {
  const w = bar.offsetWidth, h = bar.offsetHeight, x = clamp((box[0] + box[2]) / 2 - w / 2, pad, Math.max(pad, W - w - pad));
  let y = box[1] - h - 10; if (y < pad) y = box[3] + 10; if (y + h > H - pad) y = clamp(box[1] + 10, pad, Math.max(pad, H - h - pad));
  bar.style.left = `${Math.round(x)}px`; bar.style.top = `${Math.round(y)}px`;
}
