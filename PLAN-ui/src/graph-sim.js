/* ——— il motore del grafo ———
   Parte da quello dell'app (apps/client/src/graph/sim: types.ts, forces.ts, engine.ts, quadtree.ts, grid.ts) e ne tiene
   la forma e i numeri: tutto in array piatti (un Float32Array per campo, mai un oggetto per nodo); repulsione 1/d,
   esatta fino a 400 nodi e con l'albero di Barnes–Hut oltre; molle con una quota di smorzamento critico e lunghezze di
   riposo a ventaglio; gravità debole; spazio personale e urti sulla griglia dei vicini; attrito che cresce quando il
   grafo si raffredda (ricottura).
   Ciò che cambia rispetto all'app, e che lì andrebbe portato:
   · IL PASSO È IMPLICITO. Le forze elastiche (legami, richiamo al centro, spazio personale) si calcolano dove i nodi
     staranno fra un passo, x + dt·v, e non dove sono; poi la velocità nuova di ogni nodo risolve un sistema 2×2,
     (I + γ·(dt·C + dt²·K))·Δv = dt·a, dove K e C sono i blocchi diagonali di rigidezza e di smorzamento del nodo (quanto
     la forza su di lui cambierebbe se si muovesse lui solo) e γ = 2 copre il caso peggiore, due vicini in controfase:
     lì il modo più rigido si spegne in un passo, senza mai cambiare segno. È un passo di Eulero all'indietro risolto
     sulla diagonale: resta stabile con qualunque rigidità, smorzamento, numero di legami e massa, non frena i moti
     d'insieme (li rende solo un poco più pesanti), e costa sei somme a legame e un sistema 2×2 a nodo.
     (Col passo esplicito di prima, uno snodo con tanti legami rigidi e smorzati superava il limite e vibrava a 60 Hz.)
   · il contatto fra due dischi è una molla come le altre (dura, implicita), non una correzione della posizione a fine
     passo: un mucchio stretto trova il suo equilibrio e ci resta. Una molla di legame non chiede mai due nodi più
     vicini del contatto, e solo un urto svelto rimbalza;
   · un nodo che inverte la marcia a ogni passo (un moto che non esiste: è il passo che lo crea) viene frenato;
   · la quiete si decide sullo spostamento netto in una finestra di passi, non sulla velocità dell'istante: chi trema sul
     posto senza andare da nessuna parte è fermo, e il grafo si posa;
   · in più, per giocarci: spread (una scala: allarga o stringe tutta la disposizione), temperature (agitazione),
     swirl (un vortice). Solido, liquido e gas non sono modalità: vengono fuori da agitazione, attrito, legami,
     repulsione e richiamo al centro.
   Niente si alloca dentro un passo. Il file non tocca il DOM: si può provare da solo, e portare in Rust/WASM com'è. */
const organic = () => ({ repulsion: 3600, baseLength: 120, spread: 1, springStiffness: 0.12, springDamping: 0.18, gravity: 0.008, friction: 0.955, maxSpeed: 2400, degreeWeight: 0.8, collisions: true, theta: 0.9, jitter: 0.35, cooling: 0.985, bounce: 0.3, temperature: 0, swirl: 0 });
/* i preset: le forze di ognuno (l'aspetto che porta con sé sta nella vista, in LOOKS). Vanno a posto e si fermano. */
const PRESETS = {
  lettura: () => ({ ...organic(), spread: 1.22, springStiffness: 0.16, springDamping: 0.6, friction: 0.9, bounce: 0, jitter: 0.15 }),
  organico: organic,
  compatto: () => ({ ...organic(), spread: 0.74, gravity: 0.03, friction: 0.93, bounce: 0.2 }),
  densa: () => ({ ...organic(), spread: 0.84, gravity: 0.014, springDamping: 0.4, friction: 0.93, theta: 1.1, bounce: 0.1 }),
  arioso: () => ({ ...organic(), repulsion: 9000, springStiffness: 0.04, springDamping: 0.3, gravity: 0.004, friction: 0.96, bounce: 0.2 }),
  elastico: () => ({ ...organic(), springStiffness: 0.18, springDamping: 0.06, friction: 0.975, maxSpeed: 3000, bounce: 0.7 }),
};
const PRESET_INFO = { lettura: ['Lettura pulita', 'Larga e ferma: si legge tutto'], organico: ['Organico', 'Si distende e ondeggia appena'], compatto: ['Compatto', 'Stretto attorno al centro'], densa: ['Esplorazione densa', 'Nodi piccoli: tanto in un colpo d\'occhio'], arioso: ['Arioso', 'Largo e lento, molto spazio'], elastico: ['Elastico', 'Rimbalza e torna, come gelatina'] };
const TIME_SCALE = 400, REP_REF = 120, PERSONAL = 0.45, PERSONAL_PUSH = 15, ANNEAL = 0.12, ANNEAL_FLOOR = 0.55, G_DT = 1 / 60, QUIET = 0.25;
/* quando fermarsi. Una disposizione non arriva mai a zero da sola: le note isolate continuano a scivolare lungo il loro anello a
   pochi pixel al secondo, per minuti, e un mucchio stretto dagli urti trema sul posto. Perciò a grafo freddo, quando in una
   finestra di SLEEP_WIN passi nessun nodo si è spostato davvero (meno di SLEEP_V px/s di deriva netta), il moto si considera
   finito e si posa (worldLand: le ultime velocità si spengono in un terzo di secondo, senza lo scatto di un fermo improvviso). */
const SLEEP_V = 6, SLEEP_ALPHA = 0.02, LAND_STEPS = 20, SLEEP_WIN = 20;
/* G_MIN: un filo di richiamo al centro c'è sempre, così niente si perde. REST_GAP e CONTACT_GAP: quanto spazio fra due dischi
   chiedono una molla e un contatto (la molla ne chiede di più: non tira mai dentro il contatto). CONTACT_K: quanto è dura la molla
   del contatto. BOUNCE_MIN: sotto questa velocità due dischi che si toccano non rimbalzano, si appoggiano. */
const EDGE_CLEAR = 0.3, EDGE_PUSH = 10, CLEAR_ALPHA = 0.15, ORPHAN_G = 1.5, G_MIN = 0.0004, THERMO = 0.7, A_MAX = 6e5, GAMMA = 2, CONTACT_GAP = 4, REST_GAP = 8, BOUNCE_MIN = 40, CONTACT_K = 24000, LEAF = 8, DEPTH = 24;
const FWD = [0, 0, 1, 0, 0, 1, 1, 1, 1, -1];   /* le celle «avanti»: ogni coppia di celle vicine si guarda da un lato solo */
/* la vita propria: con l'agitazione o il vortice i nodi non devono fermarsi, e la ricottura non vale */
const alive = (P) => P.temperature > 0 || P.swirl !== 0;
const clampN = (v, a, b) => (v < a ? a : v > b ? b : v);

function worldMake(n, m) {
  const f = () => new Float32Array(n);
  return { n, m, x: f(), y: f(), vx: f(), vy: f(), fx: f(), fy: f(), mass: f(), r: f(), deg: new Uint16Array(n), fixed: new Uint8Array(n),
    ea: new Int32Array(m), eb: new Int32Array(m), rest: new Float32Array(m), mu: new Float32Array(m), soft: new Uint8Array(m),
    kxx: f(), kxy: f(), kyy: f(), cxx: f(), cxy: f(), cyy: f(),   /* i blocchi diagonali di rigidezza e smorzamento, rifatti a ogni passo */
    ox: f(), oy: f(), dx: f(), dy: f(), osc: f(), nx: f(), ny: f(),   /* dov'era al passo prima, l'ultimo spostamento, quanto sta oscillando, dov'era all'inizio della finestra */
    rx: f(), ry: f(), alpha: 0, quiet: 0, energy: 0, t2: 0, vmax: 0, vnet: Infinity, win: 0, drag: -1, px: 0, py: 0, tool: null, rng: 0x9e3779b9, rmax: 13, hit: 0, hx: 0, hy: 0, tick: 0, eco: 0, land: 0,
    grid: gridMake(n), tree: null };
}
/* quanto spazio vuole attorno un nodo con tanti vicini: le sue foglie gli stanno a ventaglio (types.ts, crowdRadius) */
const crowd = (deg) => { const lin = (k) => Math.max(0.6, k * 0.5 / (2 * Math.PI * 0.8)); return deg > 12 ? lin(12) * Math.sqrt(deg / 12) : lin(deg); };
function worldPrep(w, P) {
  w.deg.fill(0); for (let e = 0; e < w.m; e++) { w.deg[w.ea[e]]++; w.deg[w.eb[e]]++; }
  let rmax = 4; for (let i = 0; i < w.n; i++) { w.mass[i] = 1 + Math.log1p(w.deg[i]) * P.degreeWeight; if (w.r[i] > rmax) rmax = w.r[i]; } w.rmax = rmax;
  for (let e = 0; e < w.m; e++) { const a = w.deg[w.ea[e]], b = w.deg[w.eb[e]]; w.rest[e] = (a === 1 && b === 1 ? 0.6 : a === 1 ? crowd(b) : b === 1 ? crowd(a) : Math.max(1, crowd(a), crowd(b))) * (w.soft[e] ? 0.72 : 1); }
  for (let e = 0; e < w.m; e++) { const mi = w.mass[w.ea[e]], mj = w.mass[w.eb[e]]; w.mu[e] = Math.sqrt(mi * mj / (mi + mj)); }   /* la radice della massa ridotta: serve allo smorzatore */
}
/* rimette in moto: scalda, e la quiete si rimisura da capo */
function worldWake(w, alpha) { w.alpha = Math.max(w.alpha, alpha); w.land = 0; w.vnet = Infinity; w.win = 0; w.nx.set(w.x); w.ny.set(w.y); }
/* la semina: ogni componente parte dal suo nodo più collegato, e ogni nodo apre i figli a ventaglio dalla parte opposta a quella da cui è arrivato */
function worldSeed(w, P, rand, placed) {
  const n = w.n, head = new Int32Array(n).fill(-1), next = new Int32Array(w.m * 2), to = new Int32Array(w.m * 2), via = new Int32Array(w.m * 2);
  for (let e = 0, k = 0; e < w.m; e++) for (const [a, b] of [[w.ea[e], w.eb[e]], [w.eb[e], w.ea[e]]]) { to[k] = b; via[k] = e; next[k] = head[a]; head[a] = k++; }
  const seen = new Uint8Array(n), order = Array.from({ length: n }, (_, i) => i).sort((a, b) => w.deg[b] - w.deg[a]), q = new Int32Array(n), dir = new Float32Array(n), span = new Float32Array(n), kids = [];
  let ring = 0;
  for (const root of order) {
    if (seen[root]) continue;
    if (!(placed && placed[root])) { const a = ring * 2.4, d = ring ? 260 + Math.sqrt(ring) * 150 : 0; w.x[root] = Math.cos(a) * d; w.y[root] = Math.sin(a) * d; } ring++;
    seen[root] = 1; let qh = 0, qt = 0; q[qt++] = root; dir[root] = rand() * Math.PI * 2; span[root] = Math.PI * 2;
    while (qh < qt) {
      const i = q[qh++]; kids.length = 0; for (let k = head[i]; k >= 0; k = next[k]) if (!seen[to[k]]) { seen[to[k]] = 1; kids.push(k); }
      const full = span[i] >= Math.PI * 2, c = kids.length;
      for (let s = 0; s < c; s++) {
        const j = to[kids[s]], t = c === 1 ? 0 : s / (c - (full ? 0 : 1)) - (full ? 0 : 0.5), ang = dir[i] + t * span[i] + (rand() - 0.5) * P.jitter * 1.6, len = P.baseLength * P.spread * w.rest[via[kids[s]]] * (1 + (rand() - 0.5) * P.jitter * 0.4);
        if (!(placed && placed[j])) { w.x[j] = w.x[i] + Math.cos(ang) * len; w.y[j] = w.y[i] + Math.sin(ang) * len; }
        dir[j] = ang; span[j] = Math.PI * 0.9; q[qt++] = j;
      }
    }
  }
}

/* ——— la griglia dei vicini (grid.ts): celle in una tabella hash, una lista per cella, tutto riusato fra i passi ——— */
function gridMake(n) { let d = 4; while (d < 2 * n) d <<= 1; return { head: new Int32Array(d).fill(-1), next: new Int32Array(Math.max(1, n)), cx: new Int32Array(Math.max(1, n)), cy: new Int32Array(Math.max(1, n)), mask: d - 1, cell: 0 }; }
const cellHash = (g, cx, cy) => (Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & g.mask;
function gridFill(g, w, cell) {
  g.head.fill(-1); g.cell = cell; const x = w.x, y = w.y, inv = 1 / cell;
  for (let i = 0; i < w.n; i++) { const cx = Math.floor(x[i] * inv), cy = Math.floor(y[i] * inv), h = cellHash(g, cx, cy); g.cx[i] = cx; g.cy[i] = cy; g.next[i] = g.head[h]; g.head[h] = i; }
}

/* ——— l'albero di Barnes–Hut (quadtree.ts): foglie da otto, centri di massa, visita senza ricorsione ——— */
function treeMake(n) { const c = Math.max(64, n + 16); return { cx: new Float64Array(c), cy: new Float64Array(c), hs: new Float64Array(c), mx: new Float64Array(c), my: new Float64Array(c), m: new Float64Array(c), kid: new Int32Array(c * 4), item: new Int32Array(c * LEAF), cnt: new Int32Array(c), ovh: new Int32Array(c), ovn: new Int32Array(Math.max(1, n)), stack: new Int32Array(256), used: 0, cap: c }; }
function treeGrow(t) {
  const c = t.cap * 2, g = (a, k = 1) => { const b = new a.constructor(c * k); b.set(a); return b; };
  t.cx = g(t.cx); t.cy = g(t.cy); t.hs = g(t.hs); t.mx = g(t.mx); t.my = g(t.my); t.m = g(t.m); t.kid = g(t.kid, 4); t.item = g(t.item, LEAF); t.cnt = g(t.cnt); t.ovh = g(t.ovh); t.cap = c;
}
function treeNode(t, cx, cy, hs) { if (t.used >= t.cap) treeGrow(t); const i = t.used++, b = i * 4; t.kid[b] = t.kid[b + 1] = t.kid[b + 2] = t.kid[b + 3] = -1; t.cnt[i] = 0; t.ovh[i] = -1; t.m[i] = 0; t.mx[i] = 0; t.my[i] = 0; t.cx[i] = cx; t.cy[i] = cy; t.hs[i] = hs; return i; }
function treeAdd(t, w, i, j, depth) {
  const x = w.x[j], y = w.y[j], m = w.mass[j];
  for (;;) {
    t.m[i] += m; t.mx[i] += m * x; t.my[i] += m * y;
    const b = i * 4;
    if (t.kid[b] >= 0) { i = t.kid[b + ((x >= t.cx[i] ? 1 : 0) | (y >= t.cy[i] ? 2 : 0))]; depth++; continue; }
    const nc = t.cnt[i];
    if (nc < LEAF) { t.item[i * LEAF + nc] = j; t.cnt[i] = nc + 1; return; }
    if (depth >= DEPTH) { t.ovn[j] = t.ovh[i]; t.ovh[i] = j; return; }
    const hs = t.hs[i] / 2, cx = t.cx[i], cy = t.cy[i];
    for (let k = 0; k < 4; k++) { const c = treeNode(t, cx + (k & 1 ? hs : -hs), cy + (k & 2 ? hs : -hs), hs); t.kid[i * 4 + k] = c; }
    t.cnt[i] = 0;
    for (let k = 0; k < nc; k++) { const jj = t.item[i * LEAF + k]; treeAdd(t, w, t.kid[i * 4 + ((w.x[jj] >= cx ? 1 : 0) | (w.y[jj] >= cy ? 2 : 0))], jj, depth + 1); }
    i = t.kid[i * 4 + ((x >= cx ? 1 : 0) | (y >= cy ? 2 : 0))]; depth++;
  }
}
function treeBuild(w) {
  const t = w.tree || (w.tree = treeMake(w.n)), n = w.n, x = w.x, y = w.y; t.used = 0; if (!n) return t;
  let x0 = x[0], x1 = x[0], y0 = y[0], y1 = y[0];
  for (let i = 1; i < n; i++) { const a = x[i], b = y[i]; if (a < x0) x0 = a; else if (a > x1) x1 = a; if (b < y0) y0 = b; else if (b > y1) y1 = b; }
  const root = treeNode(t, (x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 1e-9);
  for (let i = 0; i < n; i++) treeAdd(t, w, root, i, 0);
  for (let c = 0; c < t.used; c++) { const m = t.m[c]; if (m > 0) { t.mx[c] /= m; t.my[c] /= m; } }
  return t;
}

/* ——— le forze: riempiono fx, fy con accelerazioni (le molle dividono per la massa, come nell'app). Quelle elastiche sono
   calcolate sulla posizione prevista (x + dt·v): è il membro destro del passo implicito. Per ogni nodo si sommano anche i
   blocchi diagonali di rigidezza (kxx, kxy, kyy) e di smorzamento (cxx, cxy, cyy), che ne fanno il membro sinistro ——— */
function forces(w, P, dt) {
  const n = w.n, x = w.x, y = w.y, vx = w.vx, vy = w.vy, fx = w.fx, fy = w.fy, mass = w.mass, rad = w.r, L0 = P.baseLength * P.spread, hot = alive(P);
  const kxx = w.kxx, kxy = w.kxy, kyy = w.kyy, cxx = w.cxx, cxy = w.cxy, cyy = w.cyy;
  fx.fill(0); fy.fill(0); kxy.fill(0); cxx.fill(0); cxy.fill(0); cyy.fill(0);
  /* la repulsione cala come 1/d: in due dimensioni è quella che dà una densità che non dipende da quante note ci sono.
     È la parte che costa di più e cambia più piano: a risparmio (w.eco) si ricalcola ogni due, tre o quattro passi, e intanto vale l'ultima. */
  const rep = P.repulsion * P.spread * P.spread * TIME_SCALE / REP_REF, every = w.eco + 1, fresh = w.tick % every === 0;
  if (rep > 0 && !fresh) { fx.set(w.rx); fy.set(w.ry); }
  else if (rep > 0 && n > 400) {
    const th = P.theta * (1 + 0.15 * w.eco), t = treeBuild(w), th2 = th * th, st = t.stack, kid = t.kid, tm = t.m, tmx = t.mx, tmy = t.my, ths = t.hs, tcx = t.cx, tcy = t.cy, item = t.item, cnt = t.cnt;
    for (let q = 0; q < n; q++) {
      const qx = x[q], qy = y[q]; let ax = 0, ay = 0, sp = 0; st[sp++] = 0;
      while (sp > 0) {
        const i = st[--sp], b = i * 4;
        if (kid[b] < 0) {
          for (let k = i * LEAF, e = k + cnt[i]; k < e; k++) { const j = item[k]; if (j === q) continue; const dx = x[j] - qx, dy = y[j] - qy, d2 = dx * dx + dy * dy; if (d2 < 1e-4) continue; const s = rep * mass[j] / Math.sqrt((d2 + 64) * d2); ax -= s * dx; ay -= s * dy; }
          for (let o = t.ovh[i]; o >= 0; o = t.ovn[o]) { if (o === q) continue; const dx = x[o] - qx, dy = y[o] - qy, d2 = dx * dx + dy * dy; if (d2 < 1e-4) continue; const s = rep * mass[o] / Math.sqrt((d2 + 64) * d2); ax -= s * dx; ay -= s * dy; }
          continue;
        }
        const kq = (qx >= tcx[i] ? 1 : 0) | (qy >= tcy[i] ? 2 : 0);
        for (let k = 0; k < 4; k++) {
          const c = kid[b + k], m = tm[c]; if (m === 0) continue;
          if (k !== kq) { const dx = tmx[c] - qx, dy = tmy[c] - qy, d2 = dx * dx + dy * dy, side = 2 * ths[c]; if (side * side < th2 * d2) { const s = rep * m / Math.sqrt((d2 + 64) * d2); ax -= s * dx; ay -= s * dy; continue; } }
          st[sp++] = c;
        }
      }
      fx[q] = ax; fy[q] = ay;
    }
  } else if (rep > 0) {
    for (let i = 0; i < n; i++) {
      const xi = x[i], yi = y[i], mi = mass[i]; let ax = 0, ay = 0;
      for (let j = i + 1; j < n; j++) {
        let dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy;
        if (d2 < 1e-4) { dx = 0.5 + (i % 3) * 0.1; dy = 0.5 - (j % 3) * 0.1; d2 = dx * dx + dy * dy; }   /* coincidenti: una direzione fissa, niente tremolio */
        const s = rep / Math.sqrt((d2 + 64) * d2), sj = s * mass[j], si = s * mi;
        ax -= sj * dx; ay -= sj * dy; fx[j] += si * dx; fy[j] += si * dy;
      }
      fx[i] += ax; fy[i] += ay;
    }
  }
  if (rep > 0 && fresh && every > 1) { w.rx.set(fx); w.ry.set(fy); }
  /* il richiamo al centro (le note isolate ne sentono di più) e il vortice. Il richiamo è una molla verso il centro: la sua rigidezza va sulla diagonale */
  const k = P.springStiffness * TIME_SCALE, g = Math.max(P.gravity, G_MIN) * TIME_SCALE, sw = P.swirl, R0 = L0 * 4;
  for (let i = 0; i < n; i++) {
    const gi = w.deg[i] === 0 ? g * ORPHAN_G : g; let ax = -gi * (x[i] + dt * vx[i]), ay = -gi * (y[i] + dt * vy[i]);
    if (sw !== 0) { const s = sw / (1 + Math.sqrt(x[i] * x[i] + y[i] * y[i]) / R0); ax += 2 * (-s * y[i] - vx[i]); ay += 2 * (s * x[i] - vy[i]); }   /* il vortice: ciò che si muove è trascinato verso un flusso che gira (swirl è in giri: radianti al secondo vicino al centro) */
    fx[i] += ax; fy[i] += ay; kxx[i] = gi; kyy[i] = gi;
  }
  /* i legami: molle con lo smorzatore, sulla massa ridotta. La lunghezza di riposo non scende mai sotto il contatto fra i due dischi */
  const zeta2 = P.springDamping * 2 * Math.sqrt(k);
  for (let e = 0; e < w.m; e++) {
    const i = w.ea[e], j = w.eb[e], mi = mass[i], mj = mass[j], sf = w.soft[e] ? 0.5 : 1;
    let dx = x[i] - x[j], dy = y[i] - y[j], d = Math.sqrt(dx * dx + dy * dy); if (d < 1e-9) { dx = 0.5 + (e % 3) * 0.1; dy = 0.5 - (e % 3) * 0.1; d = Math.sqrt(dx * dx + dy * dy); }
    const ux = dx / d, uy = dy / d, L = Math.max(L0 * w.rest[e], rad[i] + rad[j] + REST_GAP), ks = k * sf, c = zeta2 * w.mu[e] * sf, rvx = vx[i] - vx[j], rvy = vy[i] - vy[j], vrel = rvx * ux + rvy * uy;
    /* lungo il legame la molla è rigida k; di traverso lo è solo se è tesa (k·(1 − L/d)); lo smorzatore lavora solo lungo il legame.
       La forza è quella che ci sarà fra un passo: alla molla si aggiunge dt·rigidezza·velocità relativa */
    const kt = d > L ? ks * (1 - L / d) : 0, kr = ks - kt, f = ks * (d - L) + (c + dt * kr) * vrel, gx = f * ux + dt * kt * (rvx - vrel * ux), gy = f * uy + dt * kt * (rvy - vrel * uy), uxx = ux * ux, uxy = ux * uy, uyy = uy * uy;
    fx[i] -= gx / mi; fy[i] -= gy / mi; fx[j] += gx / mj; fy[j] += gy / mj;
    kxx[i] += (kt + kr * uxx) / mi; kxy[i] += kr * uxy / mi; kyy[i] += (kt + kr * uyy) / mi; cxx[i] += c * uxx / mi; cxy[i] += c * uxy / mi; cyy[i] += c * uyy / mi;
    kxx[j] += (kt + kr * uxx) / mj; kxy[j] += kr * uxy / mj; kyy[j] += (kt + kr * uyy) / mj; cxx[j] += c * uxx / mj; cxy[j] += c * uxy / mj; cyy[j] += c * uyy / mj;
  }
  /* a corto raggio, sulla griglia dei vicini. Lo spazio personale: due nodi più vicini di R si respingono piano (nell'app è la costante
     PERSONAL_SPACE). Il contatto: due dischi che si toccano si respingono forte, in proporzione a quanto si sovrappongono, il più leggero
     di più. È una molla come le altre (posizione prevista, rigidezza sulla diagonale), così un mucchio stretto fra una forza che spinge
     e i dischi che tengono trova il suo equilibrio e ci resta, invece di essere rimesso a posto a ogni passo */
  const R = PERSONAL * L0, near = n <= 2500 ? R : 0, cell = Math.max(near, 2 * w.rmax + CONTACT_GAP);
  if (n > 1) {
    const gr = w.grid, push = PERSONAL_PUSH * TIME_SCALE, kp = push / R, cell2 = cell * cell, hard = P.collisions; gridFill(gr, w, cell);
    const head = gr.head, next = gr.next, gx = gr.cx, gy = gr.cy, still = w.fixed, held = w.drag; if (held >= 0) still[held] |= 2;   /* il nodo in mano, per il contatto, è come uno fermato */
    for (let i = 0; i < n; i++) {
      const cxi = gx[i], cyi = gy[i], xi = x[i], yi = y[i];
      for (let o = 0; o < 10; o += 2) {
        const cx = cxi + FWD[o], cy = cyi + FWD[o + 1];
        for (let j = head[cellHash(gr, cx, cy)]; j >= 0; j = next[j]) {
          if ((o === 0 && j >= i) || gx[j] !== cx || gy[j] !== cy) continue;
          let dx = x[j] - xi, dy = y[j] - yi, d2 = dx * dx + dy * dy; if (d2 >= cell2) continue;
          if (d2 < 1e-4) { dx = 0.5 + (i % 3) * 0.1; dy = 0.5 - (j % 3) * 0.1; d2 = dx * dx + dy * dy; }
          const d = Math.sqrt(d2), touch = hard ? rad[i] + rad[j] + CONTACT_GAP : 0; if (d >= near && d >= touch) continue;
          const ux = dx / d, uy = dy / d, vr = (vx[j] - vx[i]) * ux + (vy[j] - vy[i]) * uy; let ai = 0, aj = 0, qi = 0, qj = 0;
          if (d < near) { const a = Math.max(0, push * (R - d - dt * vr) / R); ai = a; aj = a; qi = kp; qj = kp; }
          if (d < touch) { const mi = still[i] ? 1e9 : mass[i], mj = still[j] ? 1e9 : mass[j], wi = mj / (mi + mj), wj = mi / (mi + mj), a = Math.max(0, CONTACT_K * (touch - d - dt * vr)); ai += a * wi; aj += a * wj; qi += CONTACT_K * wi; qj += CONTACT_K * wj; }
          fx[i] -= ai * ux; fy[i] -= ai * uy; fx[j] += aj * ux; fy[j] += aj * uy;
          const uxx = ux * ux, uxy = ux * uy, uyy = uy * uy; kxx[i] += qi * uxx; kxy[i] += qi * uxy; kyy[i] += qi * uyy; kxx[j] += qj * uxx; kxy[j] += qj * uxy; kyy[j] += qj * uyy;
        }
      }
    }
    if (held >= 0) still[held] &= 1;
    /* un nodo appoggiato su un legame non suo sembra collegato a chi non lo è: a grafo quasi freddo se ne scosta */
    const clear = hot || w.alpha >= CLEAR_ALPHA ? 0 : (CLEAR_ALPHA - w.alpha) / CLEAR_ALPHA;
    if (clear > 0 && k > 0 && n <= 2500) {
      const Rc = EDGE_CLEAR * L0, pe = EDGE_PUSH * TIME_SCALE * clear, inv = 1 / cell;
      for (let e = 0; e < w.m; e++) {
        const a = w.ea[e], b = w.eb[e], ax = x[a], ay = y[a], ex = x[b] - ax, ey = y[b] - ay, L2 = ex * ex + ey * ey; if (L2 < 1e-6) continue;
        const cx0 = Math.floor((Math.min(ax, x[b]) - Rc) * inv), cx1 = Math.floor((Math.max(ax, x[b]) + Rc) * inv), cy0 = Math.floor((Math.min(ay, y[b]) - Rc) * inv), cy1 = Math.floor((Math.max(ay, y[b]) + Rc) * inv);
        if ((cx1 - cx0 + 1) * (cy1 - cy0 + 1) > 256) continue;
        for (let cy = cy0; cy <= cy1; cy++) for (let cx = cx0; cx <= cx1; cx++) for (let i = head[cellHash(gr, cx, cy)]; i >= 0; i = next[i]) {
          if (i === a || i === b || gx[i] !== cx || gy[i] !== cy) continue;
          const t = ((x[i] - ax) * ex + (y[i] - ay) * ey) / L2; if (t <= 0 || t >= 1) continue;
          const dx = x[i] - (ax + t * ex), dy = y[i] - (ay + t * ey), d2 = dx * dx + dy * dy; if (d2 >= Rc * Rc || d2 < 1e-9) continue;
          const d = Math.sqrt(d2), f = pe * (Rc - d) / (Rc * d);
          fx[i] += f * dx; fy[i] += f * dy; fx[a] -= f * dx * (1 - t); fy[a] -= f * dy * (1 - t); fx[b] -= f * dx * t; fy[b] -= f * dy * t;
        }
      }
    }
  }
  /* lo strumento del puntatore: calamita, soffio, mestolo, fiamma, ghiaccio. Vale entro il suo raggio, e cala verso il bordo */
  const T = w.tool;
  if (T && T.k > 0) {
    const R2 = T.r * T.r, soft2 = (T.r * 0.15) ** 2; let s = w.rng;
    for (let i = 0; i < n; i++) {
      if (w.fixed[i]) continue;
      const dx = T.x - x[i], dy = T.y - y[i], d2 = dx * dx + dy * dy; if (d2 >= R2) continue;
      const fall = (1 - Math.sqrt(d2) / T.r) ** 2, q = T.k * fall / Math.sqrt(d2 + soft2);
      if (T.kind === 'magnet') { fx[i] += q * dx - 6 * fall * vx[i]; fy[i] += q * dy - 6 * fall * vy[i]; }
      else if (T.kind === 'blow') { fx[i] -= q * dx; fy[i] -= q * dy; }
      else if (T.kind === 'stir') { fx[i] += q * dy * 0.9 + q * dx * 0.12; fy[i] -= q * dx * 0.9 - q * dy * 0.12; }
      else if (T.kind === 'heat') { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const u = (s >>> 0) / 4294967296 - 0.5; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const v = (s >>> 0) / 4294967296 - 0.5; fx[i] += T.k * 14 * fall * u; fy[i] += T.k * 14 * fall * v; }
      else if (T.kind === 'ice') { fx[i] -= 9 * fall * vx[i]; fy[i] -= 9 * fall * vy[i]; }
    }
    w.rng = s;
  }
}
/* un passo. Le forze, poi la velocità nuova col sistema 2×2 di ogni nodo, l'agitazione, l'attrito, gli urti; in fondo le misure per la quiete */
function worldStep(w, P, dt = G_DT) {
  const n = w.n, x = w.x, y = w.y, vx = w.vx, vy = w.vy, fx = w.fx, fy = w.fy, ox = w.ox, oy = w.oy, osc = w.osc, hot = alive(P), drag = w.drag, g1 = GAMMA * dt, g2 = GAMMA * dt * dt;
  forces(w, P, dt);
  const heat = hot || w.alpha >= ANNEAL ? 1 : w.alpha / ANNEAL, fr = Math.pow(P.friction * (ANNEAL_FLOOR + (1 - ANNEAL_FLOOR) * heat), dt * 60), maxV = P.maxSpeed, maxV2 = maxV * maxV;
  /* l'agitazione: a ogni passo si toglie un poco di velocità e se ne ridà a caso, di meno ai nodi pesanti (Langevin). È un'energia
     che entra, non una velocità imposta: l'attrito la porta via, e quanto resta è la temperatura che si vede. Così agitazione e attrito,
     insieme a legami e repulsione, decidono da soli se il grafo sta come un solido, scorre o si disperde. */
  const vT = P.temperature, keep = vT > 0 ? 1 - THERMO * dt : 1, kick = vT > 0 ? Math.sqrt(2 * THERMO * dt * 12) * vT * Math.SQRT1_2 : 0, damp = vT === 0;
  let s = w.rng, e = 0, free = 0;
  for (let i = 0; i < n; i++) {
    ox[i] = x[i]; oy[i] = y[i];
    if (i === drag) { const lim = 4000 * dt, mx = clampN(w.px - x[i], -lim, lim), my = clampN(w.py - y[i], -lim, lim); vx[i] = mx / dt; vy[i] = my / dt; x[i] = w.px; y[i] = w.py; continue; }   /* il nodo in mano sta sotto il puntatore; ai vicini arriva la sua velocità, non uno strattone */
    if (w.fixed[i]) { vx[i] = 0; vy[i] = 0; continue; }
    let ax = fx[i], ay = fy[i]; const a2 = ax * ax + ay * ay;
    if (!(a2 < A_MAX * A_MAX)) { const q = a2 > 0 && a2 < Infinity ? A_MAX / Math.sqrt(a2) : 0; ax *= q; ay *= q; }   /* nessuna manopola fa esplodere il passo */
    /* (I + γ·(dt·C + dt²·K))·Δv = dt·a: la matrice è l'identità più due matrici semidefinite positive, quindi si inverte sempre */
    const bx = dt * ax, by = dt * ay, mxx = 1 + g1 * w.cxx[i] + g2 * w.kxx[i], mxy = g1 * w.cxy[i] + g2 * w.kxy[i], myy = 1 + g1 * w.cyy[i] + g2 * w.kyy[i], det = mxx * myy - mxy * mxy;
    let u = vx[i] + (myy * bx - mxy * by) / det, v = vy[i] + (mxx * by - mxy * bx) / det;
    if (kick > 0) { const im = 1 / Math.sqrt(w.mass[i]); s ^= s << 13; s ^= s >>> 17; s ^= s << 5; u = u * keep + kick * im * ((s >>> 0) / 4294967296 - 0.5); s ^= s << 13; s ^= s >>> 17; s ^= s << 5; v = v * keep + kick * im * ((s >>> 0) / 4294967296 - 0.5); }
    u *= fr; v *= fr;
    if (damp && osc[i] > 2.5) { const q = 1 / (osc[i] - 0.5); u *= q; v *= q; }   /* avanti e indietro a ogni passo: non è un moto, è il passo che lo crea. Lo si frena finché non smette */
    const v2 = u * u + v * v; if (v2 > maxV2) { const q = maxV / Math.sqrt(v2); u *= q; v *= q; }
    if (u !== u || v !== v) { u = 0; v = 0; }
    e += w.mass[i] * (u * u + v * v); free++;
    vx[i] = u; vy[i] = v; x[i] += u * dt; y[i] += v * dt;
  }
  w.rng = s;
  if (P.collisions && n > 1) collide(w, P, dt);
  /* le misure, sullo spostamento vero (dopo gli urti): la più alta velocità del passo, chi ha invertito la marcia, e ogni SLEEP_WIN passi la deriva netta */
  const ddx = w.dx, ddy = w.dy; let vm = 0;
  for (let i = 0; i < n; i++) {
    let ax = x[i] - ox[i], ay = y[i] - oy[i]; const flip = ax * ax + ay * ay > 1e-4 && ax * ddx[i] + ay * ddy[i] < 0;
    osc[i] = flip ? Math.min(osc[i] + 1, 12) : osc[i] * 0.5;
    /* chi trema sul posto (un mucchio stretto fra una forza che spinge e gli urti che tengono) fa solo una parte del passo: il tremito scende sotto il pixel, e chi invece va da qualche parte non è toccato */
    if (damp && osc[i] > 2.5 && i !== drag) { const q = 1 / (osc[i] - 0.5); ax *= q; ay *= q; x[i] = ox[i] + ax; y[i] = oy[i] + ay; }
    const d2 = ax * ax + ay * ay; if (d2 > vm && i !== drag) vm = d2;
    ddx[i] = ax; ddy[i] = ay;
  }
  if (++w.win >= SLEEP_WIN) { const nx = w.nx, ny = w.ny; let m = 0; for (let i = 0; i < n; i++) { const ax = x[i] - nx[i], ay = y[i] - ny[i], d2 = ax * ax + ay * ay; if (d2 > m && i !== drag) m = d2; nx[i] = x[i]; ny[i] = y[i]; } w.vnet = Math.sqrt(m) / (SLEEP_WIN * dt); w.win = 0; }
  w.alpha *= Math.pow(P.cooling, dt * 60);
  w.energy = n ? 0.5 * e / n : 0; w.t2 = free ? e / free : 0; w.quiet = w.energy < QUIET ? w.quiet + 1 : 0; w.vmax = Math.min(Math.sqrt(vm) / dt, maxV); w.tick++;
}
/* può fermarsi? Non se ha vita propria, se un nodo è in mano, se uno strumento lavora. Conta la deriva netta (vnet), non la velocità dell'istante.
   Più il grafo è freddo, più deriva si perdona: a SLEEP_ALPHA bastano SLEEP_V px/s, poi la soglia sale piano fino a 40 */
const worldCanRest = (w, P) => !alive(P) && w.drag < 0 && !(w.tool && w.tool.k > 0) && ((w.alpha < SLEEP_ALPHA && w.vnet < Math.min(40, SLEEP_V * Math.sqrt(SLEEP_ALPHA / Math.max(w.alpha, 1e-9)))) || w.alpha < 1e-7);
/* la posa: un passo in cui le velocità si spengono; dopo LAND_STEPS il grafo è fermo */
function worldLand(w, dt = G_DT) { const k = 0.8, n = w.n; for (let i = 0; i < n; i++) { w.vx[i] *= k; w.vy[i] *= k; w.x[i] += w.vx[i] * dt; w.y[i] += w.vy[i] * dt; } if (++w.land >= LAND_STEPS) { w.vx.fill(0); w.vy.fill(0); w.osc.fill(0); w.land = 0; w.alpha = 0; w.vmax = 0; w.vnet = 0; w.energy = 0; return true; } return false; }
/* gli urti veri: due dischi che si vengono incontro svelti rimbalzano (la velocità che avvicina torna indietro per la parte «rimbalzo»).
   Cambiano solo le velocità: a tenere staccati i dischi è la molla del contatto, in forces(). Un appoggio qui non conta */
function collide(w, P, dt) {
  const n = w.n, x = w.x, y = w.y, vx = w.vx, vy = w.vy, r = w.r, mass = w.mass, fixed = w.fixed, gr = w.grid, bounce = P.bounce, drag = w.drag;
  gridFill(gr, w, 2 * w.rmax + CONTACT_GAP); const head = gr.head, next = gr.next, gx = gr.cx, gy = gr.cy;
  for (let i = 0; i < n; i++) {
    const cxi = gx[i], cyi = gy[i], ri = r[i], mi = mass[i], movI = !fixed[i] && i !== drag;
    for (let o = 0; o < 10; o += 2) {
      const cx = cxi + FWD[o], cy = cyi + FWD[o + 1];
      for (let j = head[cellHash(gr, cx, cy)]; j >= 0; j = next[j]) {
        if ((o === 0 && j >= i) || gx[j] !== cx || gy[j] !== cy) continue;
        const movJ = !fixed[j] && j !== drag; if (!movI && !movJ) continue;
        const dx = x[i] - x[j], dy = y[i] - y[j], d = Math.sqrt(dx * dx + dy * dy), over = ri + r[j] + CONTACT_GAP - d; if (over <= 0 || d < 1e-9) continue;
        /* è un urto se si vengono incontro svelti e si sono toccati in questo passo (la sovrapposizione è al più la strada fatta adesso); chi è già appoggiato non rimbalza */
        const ux = dx / d, uy = dy / d, mj = mass[j], tot = mi + mj, app = (vx[i] - vx[j]) * ux + (vy[i] - vy[j]) * uy; if (app >= -BOUNCE_MIN || over > -app * dt * 1.1) continue;
        const imp = app * (1 + bounce);
        if (movI && movJ) { vx[i] -= imp * mj / tot * ux; vy[i] -= imp * mj / tot * uy; vx[j] += imp * mi / tot * ux; vy[j] += imp * mi / tot * uy; } else if (movI) { vx[i] -= imp * ux; vy[i] -= imp * uy; } else { vx[j] += imp * ux; vy[j] += imp * uy; }
        if (-app > 600 && -app > w.hit) { w.hit = -app; w.hx = (x[i] + x[j]) / 2; w.hy = (y[i] + y[j]) / 2; }   /* l'urto più forte del passo: la vista ne fa un'onda */
      }
    }
  }
}
/* porta il grafo a posto senza mostrarne la corsa; con tanti nodi si ferma quando il tempo è finito, e il resto si vede */
function worldSettle(w, P, steps, budget = 90) {
  const t0 = performance.now(); w.alpha = 1;
  for (let i = 0; i < steps; i++) { worldStep(w, P); if ((i & 7) === 7 && performance.now() - t0 > budget) { w.alpha = Math.max(0.25, w.alpha); return false; } }
  w.vx.fill(0); w.vy.fill(0); w.alpha = 0; return true;
}
/* i giochi come impulsi (play.ts): cambiano solo le velocità, mai dei nodi fermati */
function worldShake(w, speed) { let s = w.rng; for (let i = 0; i < w.n; i++) { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const a = (s >>> 0) / 4294967296 * Math.PI * 2; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; const k = (0.5 + 0.5 * (s >>> 0) / 4294967296) * speed / Math.sqrt(w.mass[i]); if (w.fixed[i]) continue; w.vx[i] += k * Math.cos(a); w.vy[i] += k * Math.sin(a); } w.rng = s; }
function worldShock(w, x, y, radius, speed) { for (let i = 0; i < w.n; i++) { if (w.fixed[i]) continue; const dx = w.x[i] - x, dy = w.y[i] - y, d = Math.sqrt(dx * dx + dy * dy); if (d < 1e-6) continue; const k = speed * Math.exp(-d / radius) / d; w.vx[i] += dx * k; w.vy[i] += dy * k; } }
/* il nodo più vicino a un punto, entro una distanza: sulla griglia degli urti quando i nodi sono tanti */
function worldNear(w, x, y, reach, rad) {
  let best = -1, bd = reach;
  for (let i = 0; i < w.n; i++) { const dx = w.x[i] - x, dy = w.y[i] - y; if (dx > 60 || dx < -60 || dy > 60 || dy < -60) { if (dx * dx + dy * dy > 3600 + reach * reach * 4) continue; } const d = Math.sqrt(dx * dx + dy * dy) - rad(i); if (d < bd) { bd = d; best = i; } }
  return best;
}

/* ——— la gelatina (sim/wobble.ts): un nodo che corre si allunga nella direzione in cui va, poi oscilla e torna tondo ——— */
const WOB = { omega: 2 * Math.PI * 4, zeta: 0.2, cap: 0.4, speed: 1500 };
