/* ——— v24: i disegni di Excalidraw ———
   Il plugin (licenza AGPL) qui non è copiato: se ne prende il formato del file. Un disegno è una nota `.excalidraw.md`:
   proprietà `excalidraw-plugin: parsed`, la riga d'avviso, i testi del disegno uno per blocco con `^id` (così Obsidian li
   indicizza e li cerca), i link degli elementi, e in fondo, dentro un commento, la scena in JSON, compressa con LZ in base64
   a pezzi di 256 caratteri. La compressione è la stessa di LZString (licenza MIT), riscritta qui in chiaro.
   Qui stanno la lettura e la scrittura del file e il disegno com'è, quello che compare dentro le note (exSvg). Il disegno
   si apre e si cambia nella sua superficie (obs-exv*.js): il file viene riscritto come lo riscriverebbe il plugin, e se
   non si cambia niente resta identico al byte. */

const EX_HEAD = ['---', '', 'excalidraw-plugin: parsed', 'tags: [excalidraw]', '', '---', "==⚠  Switch to EXCALIDRAW VIEW in the MORE OPTIONS menu of this document. ⚠== You can decompress Drawing data with the command palette: 'Decompress current Excalidraw file'. For more info check in plugin settings under 'Saving'", '', ''].join('\n');

/* ——— LZ in base64, bit per bit come LZString ——— */
const LZ_KEY = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
function lzCompress(str, bits, out) {
  const dict = new Map(), fresh = new Set(), res = [];
  let w = '', enlargeIn = 2, size = 3, nb = 2, val = 0, pos = 0;
  const put = (v, n) => { for (let i = 0; i < n; i++) { val = (val << 1) | (v & 1); if (pos === bits - 1) { pos = 0; res.push(out(val)); val = 0; } else pos++; v >>= 1; } };
  const grow = () => { if (--enlargeIn === 0) { enlargeIn = 2 ** nb; nb++; } };
  const emit = () => {
    if (fresh.has(w)) {   /* un carattere mai visto: prima il segnale (0 = 8 bit, 1 = 16 bit), poi il codice */
      const c = w.charCodeAt(0);
      if (c < 256) { put(0, nb); put(c, 8); } else { put(1, nb); put(c, 16); }
      grow(); fresh.delete(w);
    } else put(dict.get(w), nb);
    grow();
  };
  for (const ch of str.split('')) {   /* per unità UTF-16, come charAt */
    if (!dict.has(ch)) { dict.set(ch, size++); fresh.add(ch); }
    const wc = w + ch;
    if (dict.has(wc)) w = wc;
    else { emit(); dict.set(wc, size++); w = ch; }
  }
  if (w !== '') emit();
  put(2, nb);   /* fine del flusso */
  for (;;) { val <<= 1; if (pos === bits - 1) { res.push(out(val)); break; } pos++; }
  return res.join('');
}
function lzDecompress(length, reset, next) {
  const dict = [0, 1, 2], res = [];
  let enlargeIn = 4, size = 4, nb = 3, w, c;
  const d = { val: next(0), pos: reset, i: 1 };
  const read = (n) => { let b = 0, p = 1; const max = 2 ** n; while (p !== max) { const bit = d.val & d.pos; d.pos >>= 1; if (d.pos === 0) { d.pos = reset; d.val = next(d.i++); } b |= (bit > 0 ? 1 : 0) * p; p <<= 1; } return b; };
  switch (read(2)) { case 0: c = String.fromCharCode(read(8)); break; case 1: c = String.fromCharCode(read(16)); break; default: return ''; }
  dict[3] = c; w = c; res.push(c);
  for (;;) {
    if (d.i > length) return '';
    let k = read(nb);
    if (k === 0 || k === 1) { dict[size++] = String.fromCharCode(read(k ? 16 : 8)); k = size - 1; enlargeIn--; }
    else if (k === 2) return res.join('');
    if (enlargeIn === 0) { enlargeIn = 2 ** nb; nb++; }
    let e;
    if (dict[k]) e = dict[k]; else if (k === size) e = w + w.charAt(0); else return null;
    res.push(e); dict[size++] = w + e.charAt(0); enlargeIn--; w = e;
    if (enlargeIn === 0) { enlargeIn = 2 ** nb; nb++; }
  }
}
const LZ_IX = Object.fromEntries([...LZ_KEY].map((ch, i) => [ch, i]));
function lzToB64(s) { const r = lzCompress(s, 6, (v) => LZ_KEY.charAt(v)); return r + ['', '===', '==', '='][r.length % 4]; }
function lzFromB64(s) { return s === '' ? null : lzDecompress(s.length, 32, (i) => LZ_IX[s.charAt(i)]); }
function exCompress(json) { const z = lzToB64(json); let r = ''; for (let i = 0; i < z.length; i += 256) r += `${z.slice(i, i + 256)}\n\n`; return r.trim(); }
const exDecompress = (data) => lzFromB64(data.replace(/[\r\n]/g, ''));

/* ——— leggere il file ——— */
const EX_DRAW = /\n##? Drawing\n[^`]*```(compressed-json|json)\n([\s\S]*?)```\n/;
function exParse(md) {
  const at = md.search(/(^|\n)(%%\n)?# Excalidraw Data\n/), dm = EX_DRAW.exec(md);
  const x = { ok: false, head: EX_HEAD, commented: false, scene: null, compressed: true, embedded: '', why: '' };
  if (at < 0 || !dm) { x.why = at < 0 ? 'manca la sezione «Excalidraw Data»' : 'manca la sezione «Drawing»'; return x; }
  const start = md[at] === '\n' ? at + 1 : at;
  x.head = md.slice(0, start); x.commented = md.startsWith('%%\n', start);
  x.compressed = dm[1] === 'compressed-json';
  const emb = /\n## Embedded Files\n([\s\S]*?)(?=\n%%\n## Drawing|\n## Drawing|$)/.exec(md.slice(start, dm.index + 1));
  if (emb) x.embedded = emb[1];
  /* il blocco com'era e il JSON che contiene: se la scena non cambia, si riscrive identico (anche se a capo in altro modo) */
  x.rawDraw = dm[2];
  try { x.json = x.compressed ? exDecompress(dm[2]) : dm[2]; x.scene = JSON.parse(x.json); x.ok = !!(x.scene && Array.isArray(x.scene.elements)); }
  catch { x.why = 'la scena non si decomprime'; }
  if (x.ok) exMdWins(x, md);
  return x;
}
/* ——— scrivere: come generateMD del plugin ——— */
function exToMd(x) {
  const els = x.scene.elements.filter((e) => !e.isDeleted);
  let s = (x.commented ? '%%\n' : '') + '# Excalidraw Data\n\n## Text Elements\n';
  const texts = els.filter((e) => e.type === 'text');
  for (const t of texts) s += `${t.rawText ?? t.originalText ?? t.text} ^${t.id}\n\n`;
  const links = [...els.filter((e) => e.type !== 'text' && e.link), ...texts.filter((e) => e.link)];
  if (links.length) { s += '## Element Links\n'; for (const e of links) s += `${e.id}: ${e.link}\n\n`; }
  if (x.embedded) s += `## Embedded Files\n${x.embedded}`;
  const json = JSON.stringify({ type: x.scene.type, version: x.scene.version, source: x.scene.source, elements: x.scene.elements, appState: x.scene.appState, files: x.scene.files }, null, '\t');
  const same = x.rawDraw != null && x.json != null && json === JSON.stringify(JSON.parse(x.json), null, '\t');
  const data = same ? x.rawDraw.replace(/\n$/, '') : x.compressed ? exCompress(json) : json;
  const draw = `## Drawing\n\`\`\`${x.compressed ? 'compressed-json' : 'json'}\n${data}\n\`\`\`\n%%`;
  return x.head + s + (x.commented ? '' : '%%\n') + draw;
}
/* il disegno d'esempio: scritto come lo salverebbe il plugin, compressione accesa */
N['ob-percorso'].md = exToMd({ head: EX_HEAD, commented: false, compressed: OBS.cfg['obsidian-excalidraw-plugin'].compress !== false, embedded: '', scene: OB_EX_SCENE });

/* ——— disegnare ——— */
const EX_CACHE = new Map();   /* id → { md, x }: si decomprime una volta per revisione del file */
function exScene(id) { const md = N[id].md, c = EX_CACHE.get(id); if (c && c.md === md) return c.x; const x = exParse(md); EX_CACHE.set(id, { md, x }); return x; }
let EX_SEQ = 0;
/* un numero pseudo-casuale fisso per elemento: il tratto a mano non cambia a ogni disegno */
const exRnd = (seed) => { let s = seed >>> 0 || 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; }; };
const exHand = () => setGet('ob.exstyle') !== 'pulito';
function exPathRect(e, r, o = 0) {
  const j = (k) => (r ? r() * k : 0), x = e.x + j(o), y = e.y + j(o), w = e.width + j(o), h = e.height + j(o);
  const rad = e.roundness ? Math.min(w, h) * 0.25 : 0;
  return rad ? `M${x + rad} ${y + j(o)}H${x + w - rad}Q${x + w} ${y} ${x + w} ${y + rad}V${y + h - rad}Q${x + w} ${y + h} ${x + w - rad} ${y + h}H${x + rad}Q${x} ${y + h} ${x} ${y + h - rad}V${y + rad}Q${x} ${y} ${x + rad} ${y}Z` : `M${x} ${y}L${x + w} ${y + j(o)}L${x + w + j(o)} ${y + h}L${x} ${y + h + j(o)}Z`;
}
function exShape(e, pid, hand) {
  const rough = hand && e.roughness > 0, r = rough ? exRnd(e.seed) : null, sw = e.strokeWidth || 2;
  const dash = e.strokeStyle === 'dashed' ? ` stroke-dasharray="${sw * 4} ${sw * 3}"` : e.strokeStyle === 'dotted' ? ` stroke-dasharray="${sw} ${sw * 2}"` : '';
  const fill = exFillOf(e, pid, hand);
  const op = e.opacity < 100 ? ` opacity="${e.opacity / 100}"` : '';
  const st = `stroke="${exCol(e.strokeColor)}" stroke-width="${sw}"${dash} stroke-linecap="round" stroke-linejoin="round"`;
  if (e.type === 'freedraw') return exFree(e, op, sw);
  if (e.type === 'rectangle' || e.type === 'diamond' || e.type === 'ellipse') {
    let d1, d2;
    if (e.type === 'rectangle') { d1 = exPathRect(e, r, 2.5); d2 = rough ? exPathRect(e, r, 2.5) : ''; }
    else if (e.type === 'diamond') { const p = (o) => { const j = () => (r ? r() * o : 0); return `M${e.x + e.width / 2 + j()} ${e.y + j()}L${e.x + e.width + j()} ${e.y + e.height / 2 + j()}L${e.x + e.width / 2 + j()} ${e.y + e.height + j()}L${e.x + j()} ${e.y + e.height / 2 + j()}Z`; }; d1 = p(2.5); d2 = rough ? p(2.5) : ''; }
    else { const p = (o) => { const j = () => (r ? r() * o : 0), rx = e.width / 2 + j(), ry = e.height / 2 + j(), cx = e.x + e.width / 2, cy = e.y + e.height / 2; return `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy + j()}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`; }; d1 = p(2.5); d2 = rough ? p(2.5) : ''; }
    return `<g${op}><path d="${d1}" fill="${fill}" ${st}/>${d2 ? `<path d="${d2}" fill="none" ${st} stroke-opacity=".8"/>` : ''}</g>`;
  }
  if (e.type === 'arrow' || e.type === 'line' || e.type === 'freedraw') {
    const pts = e.points.map(([px, py]) => [e.x + px, e.y + py]), j = (k) => (r ? r() * k : 0);
    const line = (o) => pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px + (i && i < pts.length - 1 ? j(o) : j(o / 2))} ${py + j(o / 2)}`).join('');
    const head = e.type === 'arrow' ? exHeads(e, pts, st) : '';
    return `<g${op}><path d="${line(2)}" fill="none" ${st}/>${rough ? `<path d="${line(2)}" fill="none" ${st} stroke-opacity=".7"/>` : ''}${head}</g>`;
  }
  return '';
}
function exText(e, hand, byId) {
  const L = String(e.text ?? '').split('\n'), fs = e.fontSize || 20, lh = fs * (e.lineHeight || 1.25);
  const fam = exFont(e.fontFamily, hand);
  const anchor = e.textAlign === 'center' ? 'middle' : e.textAlign === 'right' ? 'end' : 'start';
  const tx = e.textAlign === 'center' ? e.x + e.width / 2 : e.textAlign === 'right' ? e.x + e.width : e.x;
  const total = lh * L.length, top = e.verticalAlign === 'middle' && e.containerId && byId[e.containerId] ? (() => { const c = byId[e.containerId]; return c.y + c.height / 2 - total / 2; })() : e.y;
  return `<text x="${tx}" y="${top}" font-size="${fs}" fill="${exCol(e.strokeColor)}" text-anchor="${anchor}" style="font-family:${fam}">${L.map((l, i) => `<tspan x="${tx}" dy="${i ? lh : lh * 0.8}">${esc(l)}</tspan>`).join('')}</text>`;
}
/* il disegno intero, com'è: l'immagine dentro le note */
function exSvg(id) {
  const x = exScene(id);
  if (!x.ok) return `<div class="ob-ex-bad">${ic('warn', 14)}Il disegno non si legge: ${esc(x.why)}. Il file resta com'è.</div>`;
  const els = x.scene.elements.filter((e) => !e.isDeleted), byId = Object.fromEntries(els.map((e) => [e.id, e])), hand = exHand(), pid = `exs${++EX_SEQ}`;
  if (!els.length) return `<div class="ob-ex-empty">Disegno vuoto</div>`;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const e of els) { x0 = Math.min(x0, e.x); y0 = Math.min(y0, e.y); x1 = Math.max(x1, e.x + Math.max(e.width, 1)); y1 = Math.max(y1, e.y + Math.max(e.height, 1)); if (e.points) for (const [px, py] of e.points) { x0 = Math.min(x0, e.x + px); y0 = Math.min(y0, e.y + py); x1 = Math.max(x1, e.x + px); y1 = Math.max(y1, e.y + py); } }
  const pad = 20, W = x1 - x0 + pad * 2, H = y1 - y0 + pad * 2;
  const defs = exDefs(els, pid, hand);
  const body = els.map((e) => {
    if (e.type === 'text' && e.containerId && byId[e.containerId]) return '';   /* il testo dentro una forma si disegna con la forma */
    const inner = e.boundElements ? e.boundElements.filter((b) => b.type === 'text').map((b) => byId[b.id]).filter(Boolean) : [];
    const draw = exDrawEl(e, pid, hand, byId, inner);
    const link = e.link ? (() => { const m = /^\[\[([^\]]+)\]\]$/.exec(e.link.trim()), to = m && obResolve(m[1]); const bx = e.x + e.width - 4, by = e.y - 6; return to ? `<a class="lnk ob-ex-lk" data-go="${to}" aria-label="Apri ${esc(N[to].t)}"><circle cx="${bx}" cy="${by}" r="11"/><path d="M${bx - 4} ${by + 4}l8-8m-5 0h5v5" fill="none"/></a>` : m ? `<g class="ob-ex-lk ob-miss" data-ob-new="${esc(m[1].split('|')[0])}" role="button" tabindex="0" aria-label="Crea ${esc(m[1])}"><title>${esc(m[1])}: non esiste ancora, clic per crearla</title><circle cx="${bx}" cy="${by}" r="11"/><path d="M${bx} ${by - 5}v10m-5-5h10" fill="none"/></g>` : ''; })() : '';
    return `<g>${draw}</g>${link}`;
  }).join('');
  return `<svg class="ob-ex-svg${hand ? ' is-hand' : ''}" viewBox="${x0 - pad} ${y0 - pad} ${W} ${H}" width="${W}" style="aspect-ratio:${W}/${H}" role="img" aria-label="Disegno di Excalidraw: ${esc(obName(id))}">${defs}${body}</svg>`;
}

/* ——— cambiare il disegno da fuori: le prove d'andata e ritorno del banco (i gesti veri sono nella superficie, obs-exv.js) ——— */
let EX_UPD = 1763712000000;
function exEdit(id, fn) {
  const x = exParse(N[id].md); if (!x.ok) return;
  const changed = fn(x.scene, Object.fromEntries(x.scene.elements.map((e) => [e.id, e])));
  if (!changed || !changed.length) return;
  for (const e of changed) { e.version = (e.version || 1) + 1; e.versionNonce = (e.versionNonce * 48271 + 11) % 2147483647; e.updated = (EX_UPD += 1000); }
  N[id].md = exToMd(x); obChanged(id);
}
/* spostare una forma: il suo testo la segue, le frecce legate si allungano (come fa Excalidraw, in piccolo) */
function exMove(id, elId, dx, dy) {
  if (!dx && !dy) return;
  exEdit(id, (s, by) => {
    const e = by[elId]; if (!e || e.locked) return [];
    const moved = [e]; e.x += dx; e.y += dy;
    for (const b of e.boundElements || []) {
      const o = by[b.id]; if (!o) continue;
      if (b.type === 'text') { o.x += dx; o.y += dy; moved.push(o); continue; }
      if (o.type === 'arrow') {
        const last = o.points.length - 1;
        if (o.startBinding && o.startBinding.elementId === elId) { o.x += dx; o.y += dy; o.points = o.points.map((p, i) => (i === 0 ? p : i === last ? [p[0] - dx, p[1] - dy] : p)); }
        if (o.endBinding && o.endBinding.elementId === elId) o.points = o.points.map((p, i) => (i === last ? [p[0] + dx, p[1] + dy] : p));
        o.width = Math.max(...o.points.map((p) => Math.abs(p[0]))); o.height = Math.max(...o.points.map((p) => Math.abs(p[1])));
        moved.push(o);
      }
    }
    return moved;
  });
}
function exRetext(id, textId, v) {
  exEdit(id, (s, by) => { const t = by[textId]; if (!t || t.text === v) return []; t.text = v; t.originalText = v; t.rawText = v; return [t]; });
}
