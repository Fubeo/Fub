/* ——— gli stili dei nodi ———
   Tre modi di disegnare la stessa cosa; si scelgono dal banco
   del grafo. Ogni stile è una voce di NODE_STYLES: il nome, una riga che lo dice, quanto ingrandisce il
   raggio, la sagoma (per gli anelli di fuoco e di selezione) e il disegno. Aggiungerne uno è scrivere una voce.
   st = { col, C, k, seed, open, hot, dim, pulse (0..1 oppure null) }; C sono i colori del tema. */
const TAU = Math.PI * 2;
const diamond = (c, x, y, r) => { c.moveTo(x, y - r); c.lineTo(x + r, y); c.lineTo(x, y + r); c.lineTo(x - r, y); c.closePath(); };
/* la sagoma di ciò che non è una nota è la stessa in ogni stile: un rombo per l'etichetta, un quadrato per l'allegato */
const kindPath = (c, n, x, y, r) => { if (n.kind === 'tag') diamond(c, x, y, r); else if (n.kind === 'file') c.roundRect(x - r * 0.9, y - r * 0.9, r * 1.8, r * 1.8, 2); else c.arc(x, y, r, 0, TAU); };
const rgba = (() => { const memo = new Map(); let probe = null; return (col, a) => { let rgb = memo.get(col); if (!rgb) { probe = probe || document.createElement('canvas').getContext('2d', { willReadFrequently: true }); probe.clearRect(0, 0, 1, 1); probe.fillStyle = '#000'; probe.fillStyle = col; probe.fillRect(0, 0, 1, 1); const d = probe.getImageData(0, 0, 1, 1).data; rgb = [d[0], d[1], d[2]]; memo.set(col, rgb); } return `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${a})`; }; })();
/* un colore fra due, già risolto (la tela non conosce color-mix) */
const mixCol = (c1, c2, t) => { const p = (c) => rgba(c, 1).slice(5, -1).split(',').map(Number), a = p(c1), b = p(c2); return `rgb(${a.slice(0, 3).map((v, i) => Math.round(v + (b[i] - v) * t)).join(',')})`; };
const dashed = (c, n, x, y, r, C) => { c.beginPath(); kindPath(c, n, x, y, r); c.fillStyle = C.sheet; c.fill(); c.setLineDash([2.5, 2.5]); c.lineWidth = 1.3; c.strokeStyle = C.muted; c.stroke(); c.setLineDash([]); };
const NODE_STYLES = {
  cerchi: {
    name: 'Cerchi', desc: 'Dischi pieni e netti, staccati dai fili da un anello di carta.', scale: 1,
    shape: (c, n, x, y, r) => kindPath(c, n, x, y, r),
    paint(c, n, x, y, r, st) {
      if (n.kind === 'ghost') return dashed(c, n, x, y, r, st.C);
      c.beginPath(); kindPath(c, n, x, y, r); c.lineWidth = 2; c.strokeStyle = st.C.sheet; c.stroke(); c.fillStyle = st.col; c.fill();
      if (st.pulse !== null) { c.beginPath(); c.arc(x, y, r + 4 + 3 * st.pulse, 0, TAU); c.lineWidth = 1.5; c.strokeStyle = rgba(st.col, 0.35 * (1 - st.pulse)); c.stroke(); }
    },
  },
  sfumato: {
    name: 'Sfumato', desc: 'Sfere morbide con il loro alone, come nel grafo di prima.', scale: 1.18,
    shape: (c, n, x, y, r) => c.arc(x, y, r * 0.86, 0, TAU),
    paint(c, n, x, y, r, st) {
      const a = n.kind === 'ghost' ? 0.4 : 1, g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rgba(st.col, a)); g.addColorStop(0.5, rgba(st.col, a)); g.addColorStop(1, rgba(st.col, 0));
      const h = c.createRadialGradient(x, y, r * 0.7, x, y, r * 2);
      h.addColorStop(0, rgba(st.col, (st.C.dark ? 0.34 : 0.24) * a)); h.addColorStop(1, rgba(st.col, 0));
      c.fillStyle = h; c.fillRect(x - r * 2, y - r * 2, r * 4, r * 4); c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
      if (st.pulse !== null) { const R = r * (2.1 + 0.5 * st.pulse), p = c.createRadialGradient(x, y, r * 0.8, x, y, R); p.addColorStop(0, rgba(st.col, 0.3 * (1 - st.pulse))); p.addColorStop(1, rgba(st.col, 0)); c.fillStyle = p; c.fillRect(x - R, y - R, R * 2, R * 2); }
    },
  },
  anelli: {
    name: 'Anelli', desc: 'Solo il tratto, come le figure di Fub: pieno chi è aperto.', scale: 1.08,
    shape: (c, n, x, y, r) => kindPath(c, n, x, y, r),
    paint(c, n, x, y, r, st) {
      if (n.kind === 'ghost') return dashed(c, n, x, y, r, st.C);
      c.beginPath(); kindPath(c, n, x, y, r); c.fillStyle = st.seed ? st.col : st.C.sheet; c.fill(); c.lineWidth = 1.6; c.strokeStyle = st.col; c.stroke();
      if (st.open && !st.seed) { c.beginPath(); c.arc(x, y, Math.max(1.6, r * 0.4), 0, TAU); c.fillStyle = st.col; c.fill(); }
      if (st.pulse !== null) { c.beginPath(); c.arc(x, y, r + 3 + 4 * st.pulse, 0, TAU); c.lineWidth = 1.2; c.strokeStyle = rgba(st.col, 0.4 * (1 - st.pulse)); c.stroke(); }
    },
  },
};
const STYLE_KEYS = Object.keys(NODE_STYLES);
const nodeStyle = () => NODE_STYLES[PREF.nodeStyle] || NODE_STYLES.cerchi;
function themeColors() {
  const cs = getComputedStyle(root), v = (n) => cs.getPropertyValue(n).trim();
  return { text: v('--text'), muted: v('--muted'), line: v('--border-strong'), edge: mixCol(v('--border-strong'), v('--muted'), 0.38), soft: v('--border'), accent: v('--accent'), wash: v('--accent-wash'), sheet: v('--sheet'), chip: v('--chip'), node: v('--graph-node'), g: [1, 2, 3, 4, 5, 6, 7, 8].map((i) => v('--g' + i)), dark: cs.colorScheme.includes('dark') };
}
/* il campione di uno stile: sempre lo stesso piccolo grafo, così gli stili si confrontano a colpo d'occhio */
const MINI_S = { nodes: [[0.36, 0.58, 8, 'note', 'M', 0], [0.76, 0.3, 5, 'note', 'A', 2]], edges: [[0, 1]] };   /* il campione piccolo: due note e il filo che le lega */
const MINI = { nodes: [[0.5, 0.52, 9.5, 'note', 'M', 0], [0.2, 0.3, 6, 'note', 'A', 1], [0.82, 0.3, 6.5, 'note', 'P', 2], [0.24, 0.78, 5, 'note', 'B', 1], [0.8, 0.76, 4.4, 'tag', '#', -1], [0.56, 0.14, 4.2, 'ghost', 'C', -1]], edges: [[0, 1], [0, 2], [0, 3], [0, 4], [2, 5], [1, 3]] };
function paintMini(cv, key, C) {
  const st = NODE_STYLES[key], dpr = Math.min(2, devicePixelRatio || 1), w = cv.clientWidth, h = cv.clientHeight; if (!w) return;
  if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, w, h);
  const M = w < 90 ? MINI_S : MINI, P = M.nodes.map((n) => [n[0] * w, n[1] * h]);
  c.strokeStyle = C.line; c.lineWidth = 1; c.globalAlpha = 0.8; c.beginPath(); for (const [a, b] of M.edges) { c.moveTo(P[a][0], P[a][1]); c.lineTo(P[b][0], P[b][1]); } c.stroke(); c.globalAlpha = 1;
  M.nodes.forEach((m, i) => { const n = { kind: m[3], t: m[4], deg: i === 0 ? 5 : 2 }, r = Math.max(st.min && m[3] === 'note' ? st.min * 0.8 : 0, m[2] * st.scale * 0.92); st.paint(c, n, P[i][0], P[i][1], r, { col: i === 0 && M === MINI ? C.accent : m[5] >= 0 ? C.g[m[5]] : C.node, C, k: 1, seed: i === 0 && M === MINI, open: M === MINI ? i === 2 : i === 1, pulse: null }); });
}
