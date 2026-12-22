/* ——— v24: la superficie di Excalidraw — il motore ———
   Ciò che serve sia al disegno dentro la nota (exSvg) sia alla superficie (obs-exv.js): le famiglie di caratteri e i
   colori del formato, i riempimenti a tratteggio, il tratto a mano libera, le punte delle frecce, le misure dei testi,
   i testi della sezione Markdown (che vincono sulla scena, come fa il plugin quando apre il file), gli id, gli indici
   d'ordine e gli elementi nuovi con tutti i campi del formato. Niente codice del plugin (AGPL) né di Excalidraw (MIT):
   solo il formato del file, letto dai file che salvano, e la logica dei gesti riscritta qui. */

const exvR = (x) => Math.round(x * 100) / 100;
const EXV_FILLS = ['hachure', 'cross-hatch', 'zigzag'];
const EXV_FAM = { hand: '"Kalam", "Segoe Print", "Comic Sans MS", cursive', sans: '"Hanken Grotesk", system-ui, sans-serif', mono: '"IBM Plex Mono", ui-monospace, monospace' };
/* le famiglie del formato: 1 Virgil e 5 Excalifont sono a mano; 2 Helvetica, 6 Nunito, 7 Lilita One e 9 Liberation senza
   grazie; 3 Cascadia e 8 Comic Shanns a spaziatura fissa. Nel simulatore Kalam fa le veci di Excalifont */
const exvFamK = (ff, hand) => (ff === 3 || ff === 8 ? 'mono' : ff === 2 || ff === 6 || ff === 7 || ff === 9 || !hand ? 'sans' : 'hand');
const exFont = (ff, hand) => `var(--ob-${exvFamK(ff, hand)})`;
/* un colore del file entra nell'SVG solo se è un colore: niente virgolette o parentesi che escano dall'attributo */
const exCol = (c, def = '#1e1e1e') => (typeof c === 'string' && /^(#[0-9a-f]{3,8}|transparent|[a-z]{3,20}|rgba?\([\d\s.,%]+\)|hsla?\([\d\s.,%deg]+\))$/i.test(c.trim()) ? c.trim() : def);
const exPatK = (c) => String(c).replace(/[^0-9a-z]/gi, '');
function exFillOf(e, pid, hand) {
  const c = exCol(e.backgroundColor, 'transparent');
  if (c === 'transparent') return 'none';
  return hand && EXV_FILLS.includes(e.fillStyle) ? `url(#${pid}-${e.fillStyle}${exPatK(c)})` : c;
}
/* i tratteggi: uno per coppia stile-colore, come le hachure di Excalidraw (a 7 unità, inclinate) */
function exDefs(els, pid, hand) {
  if (!hand) return '';
  const seen = new Map();
  for (const e of els) { const c = exCol(e.backgroundColor, 'transparent'); if (c !== 'transparent' && EXV_FILLS.includes(e.fillStyle)) seen.set(`${e.fillStyle}${exPatK(c)}`, [e.fillStyle, c]); }
  if (!seen.size) return '';
  return `<defs>${[...seen].map(([k, [st, c]]) => {
    const l = st === 'zigzag' ? `<path d="M0 1.5L3.5 5L7 1.5" fill="none" stroke="${c}" stroke-width="1.6"/>` : `<path d="M0 0V7" stroke="${c}" stroke-width="${st === 'cross-hatch' ? 1.8 : 2.4}"/>${st === 'cross-hatch' ? `<path d="M0 3.5H7" stroke="${c}" stroke-width="1.8"/>` : ''}`;
    return `<pattern id="${pid}-${k}" patternUnits="userSpaceOnUse" width="7" height="7" patternTransform="rotate(-41)">${l}</pattern>`;
  }).join('')}</defs>`;
}
/* il tratto a mano libera: una curva morbida per i punti, a capi tondi */
function exFree(e, op, sw) {
  const P = (e.points || []).map(([x, y]) => [exvR(e.x + x), exvR(e.y + y)]); if (!P.length) return '';
  let d = `M${P[0][0]} ${P[0][1]}`;
  if (P.length < 3) d += `L${exvR(P[P.length - 1][0] + 0.01)} ${P[P.length - 1][1]}`;
  else { for (let i = 1; i < P.length - 1; i++) d += `Q${P[i][0]} ${P[i][1]} ${exvR((P[i][0] + P[i + 1][0]) / 2)} ${exvR((P[i][1] + P[i + 1][1]) / 2)}`; d += `L${P[P.length - 1][0]} ${P[P.length - 1][1]}`; }
  return `<g${op}><path d="${d}" fill="none" stroke="${exCol(e.strokeColor)}" stroke-width="${exvR(sw * 2.2)}" stroke-linecap="round" stroke-linejoin="round"/></g>`;
}
/* le punte, ai due capi: freccia, barra, triangolo, rombo, cerchio (pieni o vuoti), come le offre Excalidraw */
function exHeads(e, pts, st) {
  if (pts.length < 2) return '';
  const c = exCol(e.strokeColor), s = st.replace(/ stroke-dasharray="[^"]*"/, '');
  const one = (kind, [bx, by], [ax, ay]) => {
    if (!kind) return '';
    const a = Math.atan2(by - ay, bx - ax), co = Math.cos(a), si = Math.sin(a), L = Math.min(kind === 'arrow' ? 18 : 14, Math.hypot(bx - ax, by - ay) / 2) + (e.strokeWidth || 2);
    const at = (d, w) => `${exvR(bx - d * co - w * si)} ${exvR(by - d * si + w * co)}`, tip = `${exvR(bx)} ${exvR(by)}`, full = !/_outline$/.test(kind);
    if (kind === 'arrow') return `<path d="M${at(L, L * 0.45)}L${tip}L${at(L, -L * 0.45)}" fill="none" ${s}/>`;
    if (kind === 'bar') return `<path d="M${at(0, L * 0.55)}L${at(0, -L * 0.55)}" fill="none" ${s}/>`;
    if (/^triangle/.test(kind)) return `<path d="M${tip}L${at(L, L * 0.5)}L${at(L, -L * 0.5)}Z" fill="${full ? c : 'none'}" ${s}/>`;
    if (/^diamond/.test(kind)) return `<path d="M${tip}L${at(L / 2, L * 0.38)}L${at(L, 0)}L${at(L / 2, -L * 0.38)}Z" fill="${full ? c : 'none'}" ${s}/>`;
    const R = Math.max(3, L * 0.3); return `<circle cx="${exvR(bx - R * co)}" cy="${exvR(by - R * si)}" r="${exvR(R)}" fill="${full ? c : 'none'}" ${s}/>`;
  };
  return one(e.startArrowhead, pts[0], pts[1]) + one(e.endArrowhead, pts[pts.length - 1], pts[pts.length - 2]);
}
/* un elemento con i testi che porta dentro; cornici e immagini come segnaposto; la rotazione attorno al centro */
function exDrawEl(e, pid, hand, byId, inner) {
  let d;
  if (e.type === 'text') d = exText(e, hand, byId);
  else if (e.type === 'frame' || e.type === 'magicframe') d = `<g><rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" rx="6" fill="none" stroke="#adb5bd" stroke-width="1.5"/><text x="${e.x}" y="${e.y - 8}" font-size="14" fill="#868e96" style="font-family:var(--ob-sans)">${esc(e.name || 'Cornice')}</text></g>`;
  else if (e.type === 'image' || e.type === 'embeddable' || e.type === 'iframe') d = `<g><rect x="${e.x}" y="${e.y}" width="${e.width}" height="${e.height}" rx="4" fill="#f1f3f5" stroke="#ced4da"/><text x="${e.x + e.width / 2}" y="${e.y + e.height / 2}" text-anchor="middle" dominant-baseline="middle" font-size="14" fill="#868e96" style="font-family:var(--ob-sans)">${e.type === 'image' ? 'Immagine' : 'Pagina incorporata'}</text></g>`;
  else d = exShape(e, pid, hand);
  d += inner.map((t) => exText(t, hand, byId)).join('');
  if (!e.angle) return d;
  const [cx, cy] = exCenter(e);
  return `<g transform="rotate(${exvR(e.angle * 180 / Math.PI)} ${exvR(cx)} ${exvR(cy)})">${d}</g>`;
}

/* ——— la geometria ——— */
function exBox(e) {   /* [x0, y0, x1, y1], senza rotazione; le linee dai loro punti */
  if (e.points && e.points.length) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const [px, py] of e.points) { x0 = Math.min(x0, px); y0 = Math.min(y0, py); x1 = Math.max(x1, px); y1 = Math.max(y1, py); }
    return [e.x + x0, e.y + y0, e.x + x1, e.y + y1];
  }
  return [e.x, e.y, e.x + e.width, e.y + e.height];
}
const exCenter = (e) => { const b = exBox(e); return [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2]; };
const exRot = ([x, y], [cx, cy], a) => { const c = Math.cos(a), s = Math.sin(a); return [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]; };
function exvCorners(e, pad = 0) {
  const b = exBox(e), P = [[b[0] - pad, b[1] - pad], [b[2] + pad, b[1] - pad], [b[2] + pad, b[3] + pad], [b[0] - pad, b[3] + pad]];
  return e.angle ? P.map((p) => exRot(p, exCenter(e), e.angle)) : P;
}
function exvBounds(els) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of els) for (const [x, y] of exvCorners(e)) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  return x0 === Infinity ? null : [x0, y0, x1, y1];
}
function exvDist(p, a, b) {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy, t = L ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
}
/* il punto p (nel mondo) tocca l'elemento? Le forme dentro e sul bordo, le linee vicino al tratto, le cornici dal bordo e dal nome */
function exvHitEl(e, p, tol) {
  const q = e.angle ? exRot(p, exCenter(e), -e.angle) : p, half = (e.strokeWidth || 2) / 2;
  if (e.points) {
    const P = e.points.map(([x, y]) => [e.x + x, e.y + y]);
    if (P.length === 1) return Math.hypot(q[0] - P[0][0], q[1] - P[0][1]) <= tol + half * 2;
    for (let i = 1; i < P.length; i++) if (exvDist(q, P[i - 1], P[i]) <= tol + half * (e.type === 'freedraw' ? 2.2 : 1)) return true;
    return false;
  }
  const [x0, y0, x1, y1] = exBox(e);
  if (e.type === 'frame' || e.type === 'magicframe') {
    if (q[0] >= x0 && q[0] <= x0 + 160 && q[1] >= y0 - 24 && q[1] <= y0) return true;
    const inO = q[0] >= x0 - tol && q[0] <= x1 + tol && q[1] >= y0 - tol && q[1] <= y1 + tol, inI = q[0] > x0 + tol && q[0] < x1 - tol && q[1] > y0 + tol && q[1] < y1 - tol;
    return inO && !inI;
  }
  if (q[0] < x0 - tol || q[0] > x1 + tol || q[1] < y0 - tol || q[1] > y1 + tol) return false;
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, hw = (x1 - x0) / 2 + tol, hh = (y1 - y0) / 2 + tol;
  if (e.type === 'ellipse') return ((q[0] - cx) / hw) ** 2 + ((q[1] - cy) / hh) ** 2 <= 1;
  if (e.type === 'diamond') return Math.abs(q[0] - cx) / hw + Math.abs(q[1] - cy) / hh <= 1;
  return true;
}
/* dove una freccia legata tocca la forma: sul bordo, lungo la retta dal centro verso `aim`, staccata di `gap` (focus 0) */
function exEdgePt(s, aim, gap = 4) {
  const c = exCenter(s), q = s.angle ? exRot(aim, c, -s.angle) : aim, dx = q[0] - c[0], dy = q[1] - c[1], L = Math.hypot(dx, dy) || 1, ux = dx / L, uy = dy / L;
  const hw = Math.max(s.width / 2, 0.5), hh = Math.max(s.height / 2, 0.5);
  const t = s.type === 'ellipse' ? 1 / Math.sqrt((ux * ux) / (hw * hw) + (uy * uy) / (hh * hh))
    : s.type === 'diamond' ? 1 / (Math.abs(ux) / hw + Math.abs(uy) / hh)
      : Math.min(ux ? hw / Math.abs(ux) : Infinity, uy ? hh / Math.abs(uy) : Infinity);
  const r = [c[0] + ux * (t + gap), c[1] + uy * (t + gap)];
  return s.angle ? exRot(r, c, s.angle) : r;
}
/* i punti assoluti di una linea diventano x, y, points (dal primo punto), larghezza e altezza */
function exvSetPts(a, P) {
  const ox = P[0][0], oy = P[0][1]; a.x = exvR(ox); a.y = exvR(oy); a.points = P.map(([x, y]) => [exvR(x - ox), exvR(y - oy)]);
  const xs = a.points.map((p) => p[0]), ys = a.points.map((p) => p[1]);
  a.width = exvR(Math.max(...xs) - Math.min(...xs)); a.height = exvR(Math.max(...ys) - Math.min(...ys));
}
const exvAbs = (a) => a.points.map(([x, y]) => [a.x + x, a.y + y]);
/* una freccia legata si riaggancia alle sue forme: i capi legati tornano sul bordo */
function exvSnapArrow(a, by) {
  const P = exvAbs(a), n = P.length - 1; if (n < 1) return;
  const sb = a.startBinding && by[a.startBinding.elementId], eb = a.endBinding && by[a.endBinding.elementId];
  const aimS = n > 1 ? P[1] : eb ? exCenter(eb) : P[n], aimE = n > 1 ? P[n - 1] : sb ? exCenter(sb) : P[0];
  if (sb) P[0] = exEdgePt(sb, aimS, a.startBinding.gap ?? 4);
  if (eb) P[n] = exEdgePt(eb, aimE, a.endBinding.gap ?? 4);
  exvSetPts(a, P);
}
/* dopo che alcune forme si sono mosse: le frecce legate a loro (e non mosse con loro) si riagganciano */
function exvRebind(els, by, moved) {
  const out = [];
  for (const a of els) {
    if (a.type !== 'arrow' || a.isDeleted || !a.points || a.points.length < 2) continue;
    const s = a.startBinding && a.startBinding.elementId, t = a.endBinding && a.endBinding.elementId;
    if (!moved.has(s) && !moved.has(t)) continue;
    if (moved.has(a.id) && (!s || moved.has(s)) && (!t || moved.has(t))) continue;
    exvSnapArrow(a, by); out.push(a.id);
  }
  return out;
}
function exvBind(a, s, k) {
  a[k] = { elementId: s.id, focus: 0, gap: 4 };
  if (!s.boundElements) s.boundElements = [];
  if (!s.boundElements.some((b) => b.id === a.id)) s.boundElements.push({ id: a.id, type: 'arrow' });
}
function exvUnbind(a, by, k) {
  const b = a[k]; if (!b) return; a[k] = null;
  const s = by[b.elementId], still = [a.startBinding, a.endBinding].some((x) => x && x.elementId === b.elementId);
  if (s && s.boundElements && !still) s.boundElements = s.boundElements.filter((x) => x.id !== a.id);
}

/* ——— i testi ——— */
let exvCtx = null;
function exMeasure(text, fs, ff) {   /* la misura col carattere del file (a mano), anche quando lo si guarda pulito */
  if (!exvCtx) exvCtx = document.createElement('canvas').getContext('2d');
  exvCtx.font = `${fs}px ${EXV_FAM[exvFamK(ff, true)]}`;
  const L = String(text).split('\n'); let w = 0;
  for (const l of L) w = Math.max(w, exvCtx.measureText(l).width);
  return [Math.ceil(w), exvR(L.length * fs * 1.25)];
}
function exWrap(text, maxW, fs, ff) {
  const out = [];
  for (const line of String(text).split('\n')) {
    let cur = '';
    for (const w of line.split(/(\s+)/)) {
      if (!w) continue;
      const t = cur + w;
      if (cur.trim() && !/^\s+$/.test(w) && exMeasure(t.trimEnd(), fs, ff)[0] > maxW) { out.push(cur.trimEnd()); cur = w; } else cur = t;
    }
    out.push(cur.trimEnd());
  }
  return out.join('\n');
}
/* il testo dentro una forma: va a capo sulla larghezza della forma, sta al centro, e la forma cresce se non ci sta */
function exvFitText(c, t) {
  const pad = 5, fs = t.fontSize || 20, k = c.type === 'ellipse' ? 0.707 : c.type === 'diamond' ? 0.5 : 1;
  const maxW = Math.max(fs, c.width * k - pad * 2);
  t.text = exWrap(t.originalText ?? t.text, maxW, fs, t.fontFamily);
  const h = exvR(t.text.split('\n').length * fs * (t.lineHeight || 1.25)), need = h / k + pad * 2;
  if (need > c.height) { c.y -= (need - c.height) / 2; c.height = exvR(need); }
  t.width = exvR(maxW); t.height = h; t.x = exvR(c.x + c.width / 2 - maxW / 2); t.y = exvR(c.y + c.height / 2 - h / 2);
  t.angle = c.angle || 0; t.verticalAlign = 'middle'; t.containerId = c.id; if (!t.textAlign) t.textAlign = 'center';
}
/* Il Markdown vince: i testi scritti nella sezione «Text Elements» (in Obsidian o nel sorgente) passano nella scena,
   come fa il plugin quando apre il file. Se coincidono non si tocca niente, e il file resta identico al byte. */
function exMdWins(x, md) {
  const m = /\n## Text Elements\n([\s\S]*?)(?=\n## |\n%%|$)/.exec(md); if (!m) return;
  const by = new Map(x.scene.elements.map((e) => [e.id, e])), re = /([\s\S]*?) \^([\w-]+)\n(?:\n|$)/g, sec = `${m[1]}\n`;
  let r;
  while ((r = re.exec(sec))) {
    const t = by.get(r[2]), s = r[1].replace(/^\n+/, ''); if (!t || t.type !== 'text' || t.isDeleted) continue;
    if ((t.rawText ?? t.originalText ?? t.text) === s) continue;
    t.rawText = s; t.originalText = s;
    const c = t.containerId && by.get(t.containerId);
    if (c) exvFitText(c, t); else { t.text = s; [t.width, t.height] = exMeasure(s, t.fontSize || 20, t.fontFamily); }
  }
}

/* ——— id, ordine, elementi nuovi ——— */
const EXV_ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
function exCid(els) {   /* 8 caratteri come gli id che il plugin dà ai testi (li usa per i riferimenti ^id) */
  const has = new Set(els.map((e) => e.id));
  for (;;) { let s = ''; for (let i = 0; i < 8; i++) s += EXV_ABC[Math.floor(Math.random() * 62)]; if (!has.has(s)) return s; }
}
/* L'indice d'ordine è una chiave frazionaria: 'a' + una cifra in base 62 per i primi 62, 'b' + due per i seguenti.
   Un elemento spostato prende una chiave fra i vicini; se non c'è posto si rinumera tutto (Excalidraw lo accetta) */
const EXV_B62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';
const exIdx = (i) => (i < 62 ? `a${EXV_B62[i]}` : `b${EXV_B62[Math.floor(i / 62) % 62]}${EXV_B62[i % 62]}`);
function exvReorderKeys(els, moved) {
  for (let i = 0; i < els.length; i++) {
    if (!moved.has(els[i].id)) continue;
    const P = i ? els[i - 1].index : null, Q = i < els.length - 1 ? els[i + 1].index : null, k = P ? `${P}V` : null;
    if (k && (!Q || k < Q)) els[i].index = k; else { els.forEach((e, j) => { e.index = exIdx(j); }); return; }
  }
}
const exvRand = () => Math.floor(Math.random() * 2147483646) + 1;
function exNew(type, x, y, els) {
  const s = EX_HAND.style, lin = type === 'arrow' || type === 'line', live = els.filter((e) => !e.isDeleted), last = live.length ? live[live.length - 1].index : null;
  const e = {
    id: exCid(els), type, x: exvR(x), y: exvR(y), width: 0, height: 0, angle: 0, strokeColor: s.stroke,
    backgroundColor: type === 'text' || type === 'arrow' || type === 'freedraw' ? 'transparent' : s.bg, fillStyle: s.fill, strokeWidth: s.sw,
    strokeStyle: type === 'freedraw' ? 'solid' : s.ss, roughness: s.rough, opacity: s.op, groupIds: [], frameId: null, index: last ? `${last}V` : exIdx(live.length),
    roundness: (s.round && (type === 'rectangle' ? { type: 3 } : type === 'diamond' || lin ? { type: 2 } : null)) || null,
    seed: exvRand(), version: 1, versionNonce: exvRand(), isDeleted: false, boundElements: null, updated: (EX_UPD += 1000), link: null, locked: false,
  };
  if (lin || type === 'freedraw') Object.assign(e, { points: [[0, 0]], lastCommittedPoint: null });
  if (lin) Object.assign(e, { startBinding: null, endBinding: null, startArrowhead: type === 'arrow' ? s.sh : null, endArrowhead: type === 'arrow' ? s.eh : null });
  if (type === 'arrow') e.elbowed = false;
  if (type === 'freedraw') Object.assign(e, { pressures: [], simulatePressure: true });
  if (type === 'text') Object.assign(e, { text: '', fontSize: s.fs, fontFamily: s.ff, textAlign: s.align, verticalAlign: 'top', containerId: null, originalText: '', autoResize: true, lineHeight: 1.25, rawText: '' });
  return e;
}
/* togliere: con la forma va il suo testo; le frecce legate restano, slegate; nessun riferimento resta appeso */
function exvDelete(els, by, ids) {
  const gone = new Set(ids);
  for (const id of ids) { const e = by[id]; if (e) for (const b of e.boundElements || []) if (b.type === 'text') gone.add(b.id); }
  for (const e of els) {
    if (gone.has(e.id) || (e.containerId && gone.has(e.containerId))) { e.isDeleted = true; gone.add(e.id); continue; }
    if (e.boundElements && e.boundElements.some((b) => gone.has(b.id))) e.boundElements = e.boundElements.filter((b) => !gone.has(b.id));
    if (e.startBinding && gone.has(e.startBinding.elementId)) e.startBinding = null;
    if (e.endBinding && gone.has(e.endBinding.elementId)) e.endBinding = null;
  }
  return gone;
}
const EXV_KIND = { rectangle: ['rect', 'Rettangolo'], diamond: ['diamond', 'Rombo'], ellipse: ['ellipse', 'Ellisse'], arrow: ['arrow-up-right', 'Freccia'], line: ['line', 'Linea'], freedraw: ['nib', 'Tratto a mano'], text: ['text', 'Testo'], image: ['layers', 'Immagine'], frame: ['grid', 'Cornice'], magicframe: ['grid', 'Cornice'], embeddable: ['link', 'Pagina incorporata'], iframe: ['link', 'Pagina incorporata'] };
const exvKindOf = (e) => EXV_KIND[e.type] || ['rect', e.type];
function exvName(e, by) {
  if (e.type === 'text') return String(e.originalText ?? e.text ?? '').replace(/\s+/g, ' ').trim() || 'Testo vuoto';
  const t = (e.boundElements || []).map((b) => by[b.id]).find((q) => q && q.type === 'text' && !q.isDeleted);
  if (t) return String(t.originalText ?? t.text).replace(/\s+/g, ' ').trim();
  return e.name || exvKindOf(e)[1];
}
