/* ——— il PDF: il documento ———
   Un documento è una cosa sola, comunque lo si guardi: ha il suo motore (un worker con pdf.js, lo stesso
   6.3.289 dell'app), le misure delle pagine, il sommario, il testo in memoria e le annotazioni. Le viste
   (una per foglio che lo mostra: `pdf-view.js`) lo ascoltano; è la regola di Fub «una sessione per
   documento, una superficie per foglio». Qui non c'è DOM: solo messaggi, code e dati.

   Il filo principale non disegna mai una pagina: chiede un riquadro e riceve un `ImageBitmap`.
   Le richieste stanno in una coda con priorità (prima ciò che si vede, poi i vicini, poi le miniature),
   una in volo per volta, e ognuna si può ritirare: una pagina uscita dallo schermo non costa niente. */
const PDF_ENGINE = 'pdf-motore.js';
const PDF_PT = 96 / 72;   /* quanti px fa un punto tipografico al 100 % */
const PDFS = new Map();
let pdfEngineBlob = null;

/* il motore è un file accanto alla pagina; se non parte da lì, lo si legge e lo si avvia da un blob */
function pdfSpawn() {
  const wait = (w) => new Promise((ok, ko) => {
    const fin = (e) => { clearTimeout(t); w.removeEventListener('message', onMsg); w.removeEventListener('error', onErr); if (e) { w.terminate(); ko(e); } else ok(w); };
    const onMsg = (e) => { if (e.data && e.data.t === 'hello') fin(); };
    const onErr = (e) => fin(new Error(e.message || 'il motore non parte'));
    const t = setTimeout(() => fin(new Error('il motore non risponde')), 8000);
    w.addEventListener('message', onMsg); w.addEventListener('error', onErr);
  });
  const viaBlob = async () => {
    pdfEngineBlob = pdfEngineBlob || fetch(PDF_ENGINE).then((r) => { if (!r.ok) throw new Error(`${PDF_ENGINE}: ${r.status}`); return r.text(); }).then((s) => URL.createObjectURL(new Blob([s], { type: 'text/javascript' })));
    return wait(new Worker(await pdfEngineBlob));
  };
  return (async () => { try { return await wait(new Worker(PDF_ENGINE)); } catch (e) { return viaBlob(); } })();
}

function pdfDoc(id) {
  let d = PDFS.get(id); if (d) return d;
  d = { id, src: N[id].src, state: 'loading', error: '', n: 0, sizes: null, maxW: 0, outline: [], text: new Map(), index: new Map(), ann: new Map(), annSeq: 0, undo: [], redo: [], subs: new Set(),
    worker: null, seq: 0, wait: new Map(), queue: [], flying: null, bytes: 0, stats: { n: 0, ms: 0, max: 0 } };
  d.emit = (what, a) => { for (const f of [...d.subs]) f(what, a); };
  PDFS.set(id, d); pdfOpen(d);
  return d;
}
async function pdfOpen(d) {
  d.state = 'loading'; d.error = ''; d.emit('state');
  try {
    const [w, buf] = await Promise.all([pdfSpawn(), fetch(d.src).then((r) => { if (!r.ok) throw new Error(`${d.src}: ${r.status}`); return r.arrayBuffer(); })]);
    d.worker = w; d.bytes = buf.byteLength;
    w.addEventListener('message', (e) => pdfHear(d, e.data));
    w.addEventListener('error', (e) => pdfFail(d, e.message || 'errore del motore'));
    w.postMessage({ t: 'open', bytes: new Uint8Array(buf) }, [buf]);   /* i byte passano di mano: nel filo principale non ne resta copia */
  } catch (e) { pdfFail(d, e && e.message ? e.message : String(e)); }
}
function pdfFail(d, message) {
  if (d.worker) { d.worker.terminate(); d.worker = null; }
  for (const r of d.queue) r.dead = true; d.queue.length = 0; d.flying = null;
  d.state = 'failed'; d.error = message || 'errore sconosciuto'; d.emit('state');
}
const pdfSizes = (d) => { let m = 0; for (let i = 0; i < d.n; i++) m = Math.max(m, d.sizes[2 * i]); d.maxW = m; };
function pdfHear(d, m) {
  if (!m || typeof m.t !== 'string') return;   /* il resto sono le parole interne di pdf.js */
  if (m.t === 'opened') { d.n = m.n; d.sizes = new Float32Array(m.n * 2); for (let i = 0; i < m.n; i++) { d.sizes[2 * i] = m.first[0]; d.sizes[2 * i + 1] = m.first[1]; } pdfSizes(d); d.state = 'ready'; d.emit('state'); }
  else if (m.t === 'sizes') { d.sizes = m.sizes; pdfSizes(d); d.emit('sizes'); }
  else if (m.t === 'outline') { d.outline = m.items.filter((x) => x.title && x.page >= 0); d.emit('outline'); }
  else if (m.t === 'failed' || m.t === 'unsupported') pdfFail(d, m.message || `manca ${m.reason}`);
  else if (m.t === 'rendered' || m.t === 'skipped' || m.t === 'error') {
    const r = d.flying;
    if (!r || r.id !== m.id) { if (m.bitmap) m.bitmap.close(); return; }
    d.flying = null;
    if (m.t === 'rendered') { d.stats.n++; d.stats.ms += m.ms; d.stats.max = Math.max(d.stats.max, m.ms); if (r.dead) m.bitmap.close(); else r.done(m.bitmap); }
    else if (!r.dead) r.done(null);
    pdfPump(d);
  }
  else if (m.t === 'text') { const f = d.wait.get(m.id); d.wait.delete(m.id); if (f) f(m.items || []); }
}
/* chiede un riquadro: q = { i, scale, x, y, w, h, night }. Torna la funzione che ritira la richiesta. */
function pdfRender(d, q, prio, done) {
  const r = { id: ++d.seq, q, prio, done, dead: false };
  d.queue.push(r); pdfPump(d);
  const off = () => { if (r.dead) return; r.dead = true; const k = d.queue.indexOf(r); if (k >= 0) d.queue.splice(k, 1); else if (d.flying === r && d.worker) d.worker.postMessage({ t: 'cancel', id: r.id }); };
  off.r = r;   /* chi ha chiesto può cambiare la priorità mentre aspetta */
  return off;
}
function pdfPump(d) {
  if (d.flying || !d.queue.length || !d.worker) return;
  let k = 0; for (let j = 1; j < d.queue.length; j++) if (d.queue[j].prio < d.queue[k].prio) k = j;
  const r = d.queue.splice(k, 1)[0]; d.flying = r;
  d.worker.postMessage({ t: 'render', id: r.id, ...r.q });
}
/* il testo di una pagina: si chiede una volta, poi resta */
function pdfText(d, i) {
  let t = d.text.get(i);
  if (!t) { t = new Promise((ok) => { if (!d.worker) return ok([]); const id = ++d.seq; d.wait.set(id, ok); d.worker.postMessage({ t: 'text', id, i }); }); d.text.set(i, t); }
  return t;
}
/* il testo di una pagina pronto per la ricerca: tutto minuscolo, con il punto in cui comincia ogni voce */
function pdfIndex(d, i) {
  let x = d.index.get(i);
  if (!x) { x = pdfText(d, i).then((items) => { let low = ''; const st = []; for (const it of items) { st.push(low.length); low += it.s.toLowerCase(); if (it.eol) low += ' '; } return { low, st, items }; }); d.index.set(i, x); }
  return x;
}

/* ——— le annotazioni ———
   Per pagina, in punti della pagina (origine in alto a sinistra): { id, k, c, s, … }
     k = 'pen' | 'hi'                       pts: [x, y, x, y, …]; pen (il tipo di penna, `INK_PENS`), f (le larghezze),
                                            t (i tempi in ms, per Riproduci); poly: true = una forma chiusa a tratto fisso
     k = 'rect' | 'ellipse' | 'cover'       x, y, w, h
     k = 'line' | 'arrow'                   x, y, x2, y2
     k = 'note'                             x, y, text, c (il colore del foglietto: uno dei nomi di `PDK_NOTE`)
   Ogni cambiamento è un'operazione che si può disfare; chi guarda riceve l'operazione, non «ridisegna tutto». */
const pdfAnn = (d, i) => d.ann.get(i) || [];
const pdfAnnCount = (d) => { let n = 0; for (const l of d.ann.values()) n += l.length; return n; };
function pdfApply(d, op, back) {
  let list = d.ann.get(op.i); if (!list) { list = []; d.ann.set(op.i, list); }
  /* aggiungere e togliere sono l'uno il rovescio dell'altro; `set` e `swap` hanno la loro strada (prima del v31 anche un
     `set` disfatto finiva qui e infilava nella pagina il «prima» come un'annotazione nuova, senza posizione) */
  if (op.t === 'add' || op.t === 'del') {
    if ((op.t === 'add') !== !!back) { for (const [k, it] of op.items) list.splice(Math.min(k, list.length), 0, it); }
    else { const ids = new Set(op.items.map((x) => x[1].id)); d.ann.set(op.i, list.filter((it) => !ids.has(it.id))); }
  }
  if (op.t === 'set') for (const [id, from, to] of op.items) { const it = list.find((x) => x.id === id); if (it) Object.assign(it, back ? from : to); }
  if (op.t === 'swap') {   /* «Trasforma in forma»: via certi segni, dentro altri, in un passo solo */
    const [out, inn] = back ? [op.add, op.del] : [op.del, op.add], ids = new Set(out.map((x) => x[1].id)), l = list.filter((it) => !ids.has(it.id));
    for (const [k, it] of inn) l.splice(Math.min(k, l.length), 0, it); d.ann.set(op.i, l);
  }
  d.emit('ann', { op, back: !!back });
}
function pdfDo(d, op) { pdfApply(d, op, false); d.undo.push(op); d.redo.length = 0; d.emit('hist'); }
function pdfUndo(d) { const op = d.undo.pop(); if (!op) return null; pdfApply(d, op, true); d.redo.push(op); d.emit('hist'); return op; }
function pdfRedo(d) { const op = d.redo.pop(); if (!op) return null; pdfApply(d, op, false); d.undo.push(op); d.emit('hist'); return op; }
const pdfAdd = (d, i, it) => { it.id = `a${++d.annSeq}`; pdfDo(d, { t: 'add', i, items: [[pdfAnn(d, i).length, it]] }); return it; };
const pdfDel = (d, i, ids) => { const l = pdfAnn(d, i), items = []; l.forEach((it, k) => { if (ids.has(it.id)) items.push([k, it]); }); if (items.length) pdfDo(d, { t: 'del', i, items }); };
/* ritira un'aggiunta come se non fosse mai stata fatta (la nota chiusa vuota): non resta nemmeno nel «ripeti» */
function pdfRetract(d, id) { const k = d.undo.findLastIndex((op) => op.t === 'add' && op.items.some((x) => x[1].id === id)); if (k < 0) return; const [op] = d.undo.splice(k, 1); pdfApply(d, op, true); d.emit('hist'); }
const pdfSet = (d, i, changes) => { if (changes.length) pdfDo(d, { t: 'set', i, items: changes }); };
/* toglie `ids` e mette `items` al posto del primo tolto: un passo solo per annulla */
function pdfSwap(d, i, ids, items) {
  const l = pdfAnn(d, i), del = []; l.forEach((it, k) => { if (ids.has(it.id)) del.push([k, it]); }); if (!del.length) return;
  const at = del[0][0]; for (const it of items) it.id = `a${++d.annSeq}`;
  pdfDo(d, { t: 'swap', i, del, add: items.map((it, k) => [at + k, it]) });
}

/* ——— la geometria di un'annotazione: il riquadro, il colpo, lo spostamento ——— */
function pdfBox(it) {
  if (it.pts) { let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (let k = 0; k < it.pts.length; k += 2) { x0 = Math.min(x0, it.pts[k]); x1 = Math.max(x1, it.pts[k]); y0 = Math.min(y0, it.pts[k + 1]); y1 = Math.max(y1, it.pts[k + 1]); } const r = inkReach(it); return [x0 - r, y0 - r, x1 + r, y1 + r]; }
  if (it.k === 'line' || it.k === 'arrow') { const r = (it.s || 1) / 2 + (it.k === 'arrow' ? 3 : 0); return [Math.min(it.x, it.x2) - r, Math.min(it.y, it.y2) - r, Math.max(it.x, it.x2) + r, Math.max(it.y, it.y2) + r]; }
  if (it.k === 'note') return [it.x, it.y, it.x + PDF_NOTE, it.y + PDF_NOTE];
  return [it.x, it.y, it.x + it.w, it.y + it.h];
}
const PDF_NOTE = 20;   /* il lato del segno di una nota, in punti */
const pdfSeg = (px, py, ax, ay, bx, by) => { const dx = bx - ax, dy = by - ay, l = dx * dx + dy * dy, t = l ? clamp(((px - ax) * dx + (py - ay) * dy) / l, 0, 1) : 0; return Math.hypot(px - ax - t * dx, py - ay - t * dy); };
function pdfHit(it, x, y, r) {
  const b = pdfBox(it); if (x < b[0] - r || y < b[1] - r || x > b[2] + r || y > b[3] + r) return false;
  if (it.pts) { const lim = r + inkReach(it); if (it.pts.length === 2) return Math.hypot(x - it.pts[0], y - it.pts[1]) <= lim; for (let k = 0; k + 3 < it.pts.length; k += 2) if (pdfSeg(x, y, it.pts[k], it.pts[k + 1], it.pts[k + 2], it.pts[k + 3]) <= lim) return true; return false; }
  if (it.k === 'line' || it.k === 'arrow') return pdfSeg(x, y, it.x, it.y, it.x2, it.y2) <= r + (it.s || 1) / 2 + 1;
  if (it.k === 'rect') { const lim = r + (it.s || 1) / 2 + 1; return Math.min(Math.abs(x - it.x), Math.abs(x - it.x - it.w)) <= lim || Math.min(Math.abs(y - it.y), Math.abs(y - it.y - it.h)) <= lim; }
  if (it.k === 'ellipse') { const rx = it.w / 2, ry = it.h / 2; if (rx < 1 || ry < 1) return true; const q = Math.hypot((x - it.x - rx) / rx, (y - it.y - ry) / ry); return Math.abs(q - 1) * Math.min(rx, ry) <= r + (it.s || 1) / 2 + 1; }
  return true;   /* la nota e la copertura si prendono da dentro */
}
const pdfMoved = (it, dx, dy) => it.pts ? { pts: it.pts.map((v, k) => v + (k % 2 ? dy : dx)) } : it.k === 'line' || it.k === 'arrow' ? { x: it.x + dx, y: it.y + dy, x2: it.x2 + dx, y2: it.y2 + dy } : { x: it.x + dx, y: it.y + dy };
const pdfPlace = (it) => it.pts ? { pts: it.pts } : it.k === 'line' || it.k === 'arrow' ? { x: it.x, y: it.y, x2: it.x2, y2: it.y2 } : { x: it.x, y: it.y };

/* il tracciato di un tratto: una curva che passa per i punti di mezzo, la stessa che si vede mentre si scrive */
function pdfPath(pts) {
  const f = (v) => +v.toFixed(2), n = pts.length / 2;
  if (n === 1) return `M${f(pts[0])} ${f(pts[1])}h0`;
  if (n === 2) return `M${f(pts[0])} ${f(pts[1])}L${f(pts[2])} ${f(pts[3])}`;
  let d = `M${f(pts[0])} ${f(pts[1])}L${f((pts[0] + pts[2]) / 2)} ${f((pts[1] + pts[3]) / 2)}`;
  for (let k = 1; k < n - 1; k++) d += `Q${f(pts[2 * k])} ${f(pts[2 * k + 1])} ${f((pts[2 * k] + pts[2 * k + 2]) / 2)} ${f((pts[2 * k + 1] + pts[2 * k + 3]) / 2)}`;
  return d + `L${f(pts[2 * n - 2])} ${f(pts[2 * n - 1])}`;
}
/* toglie i punti che non cambiano la forma (Ramer–Douglas–Peucker, senza ricorsione) */
function pdfThin(pts, eps) {
  const n = pts.length / 2; if (n < 3) return pts.slice();
  const keep = new Uint8Array(n); keep[0] = keep[n - 1] = 1; const stack = [[0, n - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let far = -1, max = eps;
    for (let k = a + 1; k < b; k++) { const dist = pdfSeg(pts[2 * k], pts[2 * k + 1], pts[2 * a], pts[2 * a + 1], pts[2 * b], pts[2 * b + 1]); if (dist > max) { max = dist; far = k; } }
    if (far > 0) { keep[far] = 1; stack.push([a, far], [far, b]); }
  }
  const out = []; for (let k = 0; k < n; k++) if (keep[k]) out.push(+pts[2 * k].toFixed(2), +pts[2 * k + 1].toFixed(2));
  return out;
}
