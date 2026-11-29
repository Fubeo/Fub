/* ——— il disegno (SVG): il file è testo, e resta dell'utente ———
   Ogni gesto dell'editor è una piccola modifica al testo del file: un attributo che cambia, un elemento che entra o
   esce, un pezzo che si sposta. Rientri, commenti, id e attributi di Inkscape restano dove sono. Per questo annulla,
   cronologia e sorgente vengono da sé: il disegno e il sorgente sono lo stesso documento.

   · svgParse legge il testo in un albero che ricorda, per ogni elemento e attributo, dove sta nel testo. È tollerante:
     davanti a un errore dice riga e motivo, e la vista continua a mostrare l'ultima versione buona.
   · svgSplice cambia il testo (pezzi da sostituire, mai sovrapposti) e lo rilegge.
   · svgDo raccoglie più ritocchi in un passo solo della cronologia: un gesto = un passo di annulla.
   · Gli elementi si indicano con un indirizzo (gli indici fra i figli elemento, dalla radice <svg>), che sopravvive alla
     rilettura. I nomi cominciano per `svg` (funzioni) e `SVG_` (costanti). */
const SVG_NS = 'http://www.w3.org/2000/svg', SVG_XLINK = 'http://www.w3.org/1999/xlink';
const SVG_FILES = {
  'svg-pianta': `<?xml version="1.0" encoding="UTF-8"?>
<!-- Pianta della sala grande: disegnata a mano, ripulita in Inkscape -->
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     width="1200" height="800" viewBox="0 0 1200 800">
  <title>Pianta della sala grande</title>
  <desc>Cinque vetrine e il percorso di visita, dall'ingresso in basso.</desc>
  <style>
    .didascalia { font: 500 23px system-ui, sans-serif; text-anchor: middle; }
  </style>
  <g id="muri" inkscape:groupmode="layer" inkscape:label="Muri" fill="none" stroke="currentColor" stroke-width="9" stroke-linejoin="round" stroke-linecap="round">
    <path d="M560 740H60V60h1080v680H700"/>
    <rect x="392" y="330" width="30" height="30" fill="currentColor" stroke="none"/>
    <rect x="842" y="330" width="30" height="30" fill="currentColor" stroke="none"/>
    <!-- la porta: il battente segnato a puntini -->
    <path d="M560 740a140 140 0 0 1 140-140" stroke-width="2" stroke-dasharray="2 8" opacity="0.55"/>
  </g>
  <g id="vetrine" inkscape:groupmode="layer" inkscape:label="Vetrine" fill="#2f8f7c" fill-opacity="0.14" stroke="#2f8f7c" stroke-width="3">
    <rect id="teca-lettere" x="110" y="110" width="260" height="64" rx="8"/>
    <rect id="teca-acquerelli" x="500" y="110" width="300" height="64" rx="8"/>
    <rect id="teca-barche" x="1016" y="210" width="64" height="290" rx="8"/>
    <rect id="teca-centrale" x="560" y="360" width="220" height="110" rx="8"/>
    <rect id="teca-modelli" x="110" y="600" width="260" height="64" rx="8"/>
  </g>
  <g id="percorso" inkscape:groupmode="layer" inkscape:label="Percorso" fill="none" stroke="#c2701f" stroke-width="4" stroke-linecap="round">
    <path d="M610 716C600 600 480 540 330 520C210 500 190 330 250 230C300 150 520 200 660 230C820 265 930 250 960 350C990 460 900 600 690 716" stroke-dasharray="14 12"/>
    <path d="M690 716l22-1.5M690 716l13-17.8"/>
  </g>
  <g id="didascalie" inkscape:groupmode="layer" inkscape:label="Didascalie" fill="currentColor" opacity="0.72">
    <text class="didascalia" x="240" y="150">Carte e lettere</text>
    <text class="didascalia" x="650" y="150">Acquerelli</text>
    <text class="didascalia" x="670" y="423">Ritratto di S.</text>
    <text class="didascalia" x="240" y="640">Modelli</text>
    <text class="didascalia" x="1048" y="355" transform="rotate(90 1048 355)">Le barche</text>
    <text class="didascalia" x="630" y="782">Ingresso</text>
    <text class="didascalia" x="1050" y="782">2 m</text>
  </g>
  <path id="scala" d="M1000 744v10h100v-10" fill="none" stroke="currentColor" stroke-width="2.5" opacity="0.72"/>
</svg>
`,
};
const SVG_DOCS = {};
/* il documento di un file: il testo, l'ultima lettura buona, la cronologia */
function svgDoc(id) {
  let d = SVG_DOCS[id]; if (d) return d;
  d = SVG_DOCS[id] = { id, src: SVG_FILES[id] || '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 600"></svg>\n', t: null, good: null, err: null, undo: [], redo: [], seen: new Set(), rev: 0 };
  svgReparse(d); return d;
}
/* un disegno nuovo: un file .svg vero nella cartella scelta, con un livello vuoto; si apre già in modifica, con la forma
   in mano (l'astuccio è uno solo per tutti i disegni, come quello dei PDF) */
let svgNewSeq = 0;
function svgNew(o = {}) {
  const n = ++svgNewSeq, id = `svg-nuovo${n}`, path = o.path || [], name = n === 1 ? 'Disegno senza titolo' : `Disegno senza titolo ${n}`;
  SVG_FILES[id] = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg"
     xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"
     width="800" height="600" viewBox="0 0 800 600">
  <title>${name}</title>
  <g id="livello-1" inkscape:groupmode="layer" inkscape:label="Livello 1">
  </g>
</svg>
`;
  N[id] = { t: `${name}.svg`, view: 'svg', ico: 'layers', path, dir: path[0] || '', info: svgInfo(id) };
  const dir = path.length && findDir(dirKey(path)); if (dir) dir[2].push(id); else ROOT.push(id);
  MODE[id] = 'modifica'; if (SVG_HAND.tool === 'select' || SVG_HAND.tool === 'hand') svkTool(null, SVG_HAND.shape);
  if (o.beside) openBeside(id, o.from); else show(id);
  return id;
}

/* ——— la lettura ——— */
const SVG_NAME = /[A-Za-z_][\w:.-]*/y;
function svgParse(src) {
  const root = { tag: '#doc', kids: [], s: 0, oe: 0, cs: src.length, ce: src.length, attrs: new Map() }, stack = [root];
  let i = 0, err = null;
  const fail = (at, msg) => { if (!err) err = { at, line: src.slice(0, at).split('\n').length, msg }; };
  const text = (a, b) => { if (b > a) stack[stack.length - 1].kids.push({ tag: '#text', s: a, ce: b, v: svgUnesc(src.slice(a, b)) }); };
  while (i < src.length && !err) {
    const lt = src.indexOf('<', i);
    if (lt < 0) { text(i, src.length); break; }
    text(i, lt);
    if (src.startsWith('<!--', lt)) { const e = src.indexOf('-->', lt + 4); if (e < 0) { fail(lt, 'un commento non è chiuso (manca «-->»)'); break; } i = e + 3; continue; }
    if (src.startsWith('<![CDATA[', lt)) { const e = src.indexOf(']]>', lt); if (e < 0) { fail(lt, 'un blocco CDATA non è chiuso'); break; } stack[stack.length - 1].kids.push({ tag: '#text', s: lt, ce: e + 3, v: src.slice(lt + 9, e) }); i = e + 3; continue; }
    if (src.startsWith('<?', lt) || src.startsWith('<!', lt)) { const e = src.indexOf('>', lt); if (e < 0) { fail(lt, 'una dichiarazione non è chiusa'); break; } i = e + 1; continue; }
    if (src[lt + 1] === '/') {
      SVG_NAME.lastIndex = lt + 2; const m = SVG_NAME.exec(src), e = src.indexOf('>', lt);
      if (!m || e < 0) { fail(lt, 'una chiusura senza nome'); break; }
      const top = stack[stack.length - 1];
      if (top.tag !== m[0]) { fail(lt, top.tag === '#doc' ? `«</${m[0]}>» chiude qualcosa che non è aperto` : `«</${m[0]}>» arriva mentre è ancora aperto «<${top.tag}>»`); break; }
      top.cs = lt; top.ce = e + 1; stack.pop(); i = e + 1; continue;
    }
    SVG_NAME.lastIndex = lt + 1; const m = SVG_NAME.exec(src);
    if (!m) { fail(lt, 'un «<» che non apre niente (nel testo si scrive «&lt;»)'); break; }
    const n = { tag: m[0], s: lt, attrs: new Map(), kids: [], parent: stack[stack.length - 1] };
    let j = lt + 1 + m[0].length, last = null; n.ae = j;
    /* l'errore più comune: un valore che non chiude le virgolette si mangia l'attributo dopo, e il guasto si vede più
       avanti. Se il valore di prima finisce con «nome=», si indica lui */
    const open = () => { const k = last && /\s([\w:.-]+)\s*=\s*$/.exec(last.v); return k ? (fail(last.v0, `il valore di «${last.name}» non chiude le virgolette: manca un «"» prima di «${k[1]}=»`), true) : false; };
    for (;;) {
      while (/\s/.test(src[j] || '')) j++;
      if (j >= src.length) { fail(lt, `«<${n.tag}» non finisce`); break; }
      if (src.startsWith('/>', j)) { n.self = true; n.oe = j + 2; n.cs = j; n.ce = j + 2; break; }
      if (src[j] === '>') { n.oe = j + 1; break; }
      const a0 = j; while (j < src.length && !/[\s=/>]/.test(src[j])) j++;
      const name = src.slice(a0, j); if (!name) { if (!open()) fail(j, `un carattere fuori posto in «<${n.tag}»`); break; }
      while (/\s/.test(src[j] || '')) j++;
      if (src[j] !== '=') { if (!open()) fail(j, `all'attributo «${name}» manca il valore`); break; }
      j++; while (/\s/.test(src[j] || '')) j++;
      const q = src[j]; if (q !== '"' && q !== '\'') { fail(j, `il valore di «${name}» va fra virgolette`); break; }
      const e = src.indexOf(q, j + 1); if (e < 0) { fail(j, `il valore di «${name}» non chiude le virgolette`); break; }
      if (n.attrs.has(name)) { fail(a0, `«${name}» compare due volte in «<${n.tag}>»`); break; }
      n.attrs.set(name, { a0, v0: j + 1, v1: e, v: svgUnesc(src.slice(j + 1, e)) }); last = { name, v0: j + 1, v: src.slice(j + 1, e) }; j = e + 1; n.ae = j;
    }
    if (err) break;
    n.parent.kids.push(n); if (!n.self) stack.push(n); i = n.oe;
  }
  if (!err && stack.length > 1) { const top = stack[stack.length - 1]; fail(top.s, `«<${top.tag}>» non è mai chiuso`); }
  const svg = root.kids.find((k) => k.tag === 'svg');
  if (!err && !svg) fail(0, 'nel file non c\'è un elemento «<svg>»');
  return { root, svg, err };
}
const svgUnesc = (s) => s.replace(/&(lt|gt|amp|quot|apos|#\d+|#x[\da-f]+);/gi, (m, k) => ({ lt: '<', gt: '>', amp: '&', quot: '"', apos: '\'' })[k.toLowerCase()] ?? String.fromCodePoint(k[1] === 'x' || k[1] === 'X' ? parseInt(k.slice(2), 16) : +k.slice(1)));
const svgEscA = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
const svgEscT = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function svgReparse(d) {
  const t = svgParse(d.src); d.t = t; d.err = t.err; d.rev++;
  if (!t.err) d.good = t;
  return !t.err;
}
const svgEls = (n) => n ? n.kids.filter((k) => k.tag[0] !== '#') : [];
const svgAt = (d, path) => { let n = d.good && d.good.svg; for (const k of path || []) { n = svgEls(n)[k]; if (!n) return null; } return n; };
const svgPath = (n) => { const out = []; while (n && n.parent && n.tag !== 'svg') { out.unshift(svgEls(n.parent).indexOf(n)); n = n.parent; } return out; };
const svgA = (n, k) => { const a = n && n.attrs.get(k); return a ? a.v : null; };
const svgText = (n) => n.kids.map((k) => k.tag === '#text' ? k.v : svgText(k)).join('');

/* ——— i ritocchi ———
   Ogni ritocco cambia il testo e lo rilegge subito: chi viene dopo trova gli elementi già al loro posto nuovo. */
function svgSplice(d, list) {
  const L = list.filter(Boolean).sort((a, b) => b.a - a.a); let s = d.src;
  for (const { a, b, t } of L) s = s.slice(0, a) + t + s.slice(b);
  d.src = s; svgReparse(d);
}
/* un passo della cronologia: `fn` fa i suoi ritocchi; se il testo è cambiato, il passo resta. `join` unisce i passi
   uguali che arrivano di seguito (le frecce, la scrittura nel sorgente) in uno solo. */
function svgDo(d, label, fn, o = {}) {
  const before = d.src, selB = o.sel || null, now = Date.now(); fn();
  if (d.src === before) return false;
  const last = d.undo[d.undo.length - 1];
  if (o.join && last && last.join === o.join && now - last.at < (o.wait || 900)) { last.after = d.src; last.at = now; last.selA = o.selA || last.selA; }
  else { d.undo.push({ label, before, after: d.src, at: now, t0: now, join: o.join || null, selB, selA: o.selA || null }); if (d.undo.length > 200) d.undo.shift(); }
  d.redo.length = 0; return true;
}
function svgUndo(d) { const h = d.undo.pop(); if (!h) return null; d.redo.push(h); d.src = h.before; svgReparse(d); return h; }
function svgRedo(d) { const h = d.redo.pop(); if (!h) return null; d.undo.push(h); d.src = h.after; svgReparse(d); return h; }

/* i numeri si scrivono come li scriverebbe una persona: al più due decimali, senza zeri inutili */
const svgN = (x) => { const r = Math.round(x * 100) / 100; return String(Object.is(r, -0) ? 0 : r); };
const svgNums = (s) => (String(s || '').match(/[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi) || []).map(Number);

/* un attributo: cambia il valore dov'è, oppure si aggiunge in fondo agli altri; null lo toglie (con lo spazio davanti) */
function svgAttrEdit(d, n, name, value) {
  const a = n.attrs.get(name), src = d.src;
  if (value === null || value === undefined) {
    if (!a) return null; let s = a.a0; while (s > 0 && /\s/.test(src[s - 1])) s--;
    return { a: s, b: a.v1 + 1, t: '' };
  }
  const v = svgEscA(value);
  if (a) return a.v === value ? null : { a: a.v0, b: a.v1, t: v };
  return { a: n.ae, b: n.ae, t: ` ${name}="${v}"` };
}
function svgSet(d, path, attrs) {
  const n = svgAt(d, path); if (!n) return;
  svgSplice(d, Object.entries(attrs).map(([k, v]) => svgAttrEdit(d, n, k, v)));
}
/* il rientro della riga dove comincia un elemento */
const svgIndent = (src, at) => { const ls = src.lastIndexOf('\n', at - 1) + 1, m = /^[ \t]*/.exec(src.slice(ls, at)); return m ? m[0] : ''; };
/* il pezzo di testo di un elemento, col ritorno a capo e il rientro che lo precedono: è ciò che si toglie o si sposta */
function svgChunk(src, n) { let a = n.s; while (a > 0 && /[ \t]/.test(src[a - 1])) a--; if (src[a - 1] === '\n') a--; if (src[a - 1] === '\r') a--; return [a, n.ce]; }
/* inserisce del codice come ultimo figlio di `parent` (o dopo `after`), col rientro dei fratelli */
function svgInsert(d, parentPath, markup, afterPath) {
  const p = svgAt(d, parentPath); if (!p || p.self) return null;
  const kids = svgEls(p), after = afterPath ? svgAt(d, afterPath) : kids[kids.length - 1];
  const ind = after ? svgIndent(d.src, after.s) : svgIndent(d.src, p.s) + '  ';
  const at = after ? after.ce : p.oe, idx = after ? svgEls(p).indexOf(after) + 1 : 0;
  svgSplice(d, [{ a: at, b: at, t: `\n${ind}${markup}` }]);
  return [...parentPath, idx];
}
function svgRemove(d, path) { const n = svgAt(d, path); if (!n) return; const [a, b] = svgChunk(d.src, n); svgSplice(d, [{ a, b, t: '' }]); }
/* sposta un elemento di un posto fra i fratelli (dir ±1) o in cima/in fondo (dir ±Infinity) */
function svgReorder(d, path, dir) {
  const n = svgAt(d, path), sib = svgEls(n.parent), i = sib.indexOf(n), j = clamp(dir === Infinity ? sib.length - 1 : dir === -Infinity ? 0 : i + dir, 0, sib.length - 1);
  if (i === j) return path;
  const [a, b] = svgChunk(d.src, n), piece = d.src.slice(a, b), to = sib[j];
  if (j > i) svgSplice(d, [{ a: to.ce, b: to.ce, t: piece }, { a, b, t: '' }]);
  else { const [ta] = svgChunk(d.src, to); svgSplice(d, [{ a, b, t: '' }, { a: ta, b: ta, t: piece }]); }
  return [...path.slice(0, -1), j];
}
/* un id che nel file non c'è ancora */
function svgFreeId(d, base) { const used = new Set((d.src.match(/\sid="([^"]*)"/g) || []).map((m) => m.slice(5, -1))); let k = 2, out = base; while (used.has(out)) out = `${base}-${k++}`; return out; }
function svgDuplicate(d, path) {
  const n = svgAt(d, path); if (!n) return null;
  const [a, b] = svgChunk(d.src, n); let piece = d.src.slice(a, b); const id = svgA(n, 'id');
  if (id) piece = piece.replace(` id="${svgEscA(id)}"`, ` id="${svgFreeId(d, id.replace(/-\d+$/, ''))}"`);
  svgSplice(d, [{ a: b, b, t: piece }]);
  return [...path.slice(0, -1), path[path.length - 1] + 1];
}
/* il testo dentro un elemento (solo se ha soltanto testo: un <tspan> si cambia nel sorgente) */
function svgSetText(d, path, s) {
  const n = svgAt(d, path); if (!n || n.self || svgEls(n).length) return false;
  svgSplice(d, [{ a: n.oe, b: n.cs, t: svgEscT(s) }]); return true;
}

/* ——— la geometria scritta nel file ———
   Spostare un rettangolo cambia x e y, non impila trasformazioni: il sorgente resta leggibile. Dove il file usa già una
   trasformazione che non si sa riscrivere, ci si mette davanti un translate (o si aggiornano i numeri di quello che c'è). */
const SVG_CMD = /[MmLlHhVvCcSsQqTtAaZz]|[-+]?(?:\d*\.\d+|\d+\.?)(?:e[-+]?\d+)?/gi;
/* rifà un tracciato passando ogni punto per x' = x·sx + tx, y' = y·sy + ty (i punti relativi solo per la scala) */
function svgPathMap(dd, sx, sy, tx, ty) {
  const tok = String(dd).match(SVG_CMD) || [], parts = []; let cmd = null, i = 0;
  const ARGS = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };
  while (i < tok.length) {
    if (/[a-z]/i.test(tok[i])) { cmd = tok[i++]; if (/z/i.test(cmd)) { parts.push({ c: cmd, k: cmd, w: [] }); continue; } }
    if (!cmd) return dd;
    const lo = cmd.toLowerCase(), rel = cmd !== cmd.toUpperCase(), n = ARGS[lo], v = tok.slice(i, i + n).map(Number); i += n;
    if (v.length < n || v.some(isNaN)) return dd;
    const X = (x) => rel ? x * sx : x * sx + tx, Y = (y) => rel ? y * sy : y * sy + ty;
    let w;
    if (lo === 'h') w = [X(v[0])]; else if (lo === 'v') w = [Y(v[0])];
    else if (lo === 'a') w = [Math.abs(v[0] * sx), Math.abs(v[1] * sy), v[2], v[3], sx * sy < 0 ? 1 - v[4] : v[4], X(v[5]), Y(v[6])];
    else w = v.map((x, k) => k % 2 ? Y(x) : X(x));
    const prev = parts[parts.length - 1];
    parts.push({ c: prev && prev.k === cmd && lo !== 'm' ? '' : cmd, k: cmd, w });
    if (lo === 'm') cmd = rel ? 'l' : 'L';
  }
  /* scritto come lo scriverebbe una persona: «M560 740H60», «a140 140 0 0 1 140-140» */
  return parts.map((q, k) => { const nums = q.w.map(svgN).join(' ').replace(/ -/g, '-'); return (k && !q.c && !/^-/.test(nums) ? ' ' : '') + q.c + nums; }).join('');
}
const svgPts = (s, f) => { const v = svgNums(s), out = []; for (let k = 0; k + 1 < v.length; k += 2) { const [x, y] = f(v[k], v[k + 1]); out.push(`${svgN(x)},${svgN(y)}`); } return out.join(' '); };
const svgShift = (s, dx) => svgNums(s).map((x) => svgN(x + dx)).join(' ');
/* aggiorna la trasformazione per uno spostamento (dx, dy) nello spazio del genitore */
function svgTfMove(tf, dx, dy) {
  if (!tf || !tf.trim()) return `translate(${svgN(dx)} ${svgN(dy)})`;
  const m = /^\s*translate\(\s*([-+\d.e]+)(?:[\s,]+([-+\d.e]+))?\s*\)/i.exec(tf);
  if (m) return `translate(${svgN(+m[1] + dx)} ${svgN((+m[2] || 0) + dy)})` + tf.slice(m[0].length);
  return `translate(${svgN(dx)} ${svgN(dy)}) ${tf.trim()}`;
}
/* sposta un elemento: (dx, dy) nello spazio del genitore; (lx, ly) lo stesso spostamento nello spazio dell'elemento */
function svgMoveEdits(d, n, dx, dy, lx = dx, ly = dy) {
  const g = (k) => svgA(n, k), num = (k) => +(g(k) || 0), tf = g('transform') || '', rot = /^\s*rotate\(\s*([-+\d.e]+)[\s,]+([-+\d.e]+)[\s,]+([-+\d.e]+)\s*\)\s*$/i.exec(tf);
  const set = {};
  if (tf && !rot) { set.transform = svgTfMove(tf, dx, dy); return set; }
  if (rot) { set.transform = `rotate(${rot[1]} ${svgN(+rot[2] + dx)} ${svgN(+rot[3] + dy)})`; lx = dx; ly = dy; }
  switch (n.tag) {
    case 'rect': case 'image': case 'use': set.x = svgN(num('x') + lx); set.y = svgN(num('y') + ly); break;
    case 'text': set.x = svgShift(g('x') || '0', lx); set.y = svgShift(g('y') || '0', ly); break;
    case 'circle': case 'ellipse': set.cx = svgN(num('cx') + lx); set.cy = svgN(num('cy') + ly); break;
    case 'line': set.x1 = svgN(num('x1') + lx); set.y1 = svgN(num('y1') + ly); set.x2 = svgN(num('x2') + lx); set.y2 = svgN(num('y2') + ly); break;
    case 'polyline': case 'polygon': set.points = svgPts(g('points'), (x, y) => [x + lx, y + ly]); break;
    case 'path': set.d = svgPathMap(g('d') || '', 1, 1, lx, ly); break;
    default: delete set.transform; set.transform = svgTfMove(tf, dx, dy);
  }
  return set;
}
/* porta il riquadro b0 dell'elemento (nel suo spazio) in b1: [x, y, l, a] */
function svgFitEdits(d, n, b0, b1, pref) {
  const sx = b0[2] ? b1[2] / b0[2] : 1, sy = b0[3] ? b1[3] / b0[3] : 1, tx = b1[0] - b0[0] * sx, ty = b1[1] - b0[1] * sy, g = (k) => svgA(n, k), num = (k) => +(g(k) || 0), set = {};
  switch (n.tag) {
    case 'rect': case 'image': set.x = svgN(b1[0]); set.y = svgN(b1[1]); set.width = svgN(b1[2]); set.height = svgN(b1[3]); break;
    case 'ellipse': set.cx = svgN(b1[0] + b1[2] / 2); set.cy = svgN(b1[1] + b1[3] / 2); set.rx = svgN(b1[2] / 2); set.ry = svgN(b1[3] / 2); break;
    case 'circle': { const r = Math.min(b1[2], b1[3]) / 2; set.cx = svgN(b1[0] + b1[2] / 2); set.cy = svgN(b1[1] + b1[3] / 2); set.r = svgN(r); break; }
    case 'line': set.x1 = svgN(num('x1') * sx + tx); set.y1 = svgN(num('y1') * sy + ty); set.x2 = svgN(num('x2') * sx + tx); set.y2 = svgN(num('y2') * sy + ty); break;
    case 'polyline': case 'polygon': set.points = svgPts(g('points'), (x, y) => [x * sx + tx, y * sy + ty]); break;
    case 'path': set.d = svgPathMap(g('d') || '', sx, sy, tx, ty); break;
    case 'text': {
      /* il testo non si deforma: cresce la dimensione del carattere, e il punto d'appoggio segue il riquadro */
      const k = Math.abs(sy), fs = (pref && pref.fs) || 16;
      Object.assign(set, pref && pref.fsSet ? pref.fsSet(svgN(fs * k)) : { 'font-size': svgN(fs * k) });
      set.x = svgNums(g('x') || '0').map((x) => svgN(x * sx + tx)).join(' '); set.y = svgNums(g('y') || '0').map((y) => svgN(y * sy + ty)).join(' ');
      break;
    }
    default: set.transform = `${(g('transform') || '').trim()} translate(${svgN(tx)} ${svgN(ty)}) scale(${svgN(sx)} ${svgN(sy)})`.trim();
  }
  return set;
}

/* ——— lo stile ———
   Una proprietà si scrive dove il file la mette già: nell'attributo style se c'è lì, nell'attributo style anche quando
   una regola di <style> la impone (l'attributo di presentazione perderebbe), altrimenti come attributo di presentazione. */
function svgStyleMap(s) { const m = new Map(); for (const part of String(s || '').split(';')) { const k = part.indexOf(':'); if (k > 0) m.set(part.slice(0, k).trim(), part.slice(k + 1).trim()); } return m; }
const svgStyleStr = (m) => [...m].map(([k, v]) => `${k}: ${v}`).join('; ');
function svgPropEdits(d, n, prop, value, ruled) {
  const st = svgStyleMap(svgA(n, 'style'));
  if (st.has(prop) || ruled) {
    if (value === null) st.delete(prop); else st.set(prop, value);
    const out = { style: st.size ? svgStyleStr(st) : null };
    if (svgA(n, prop) !== null) out[prop] = null;
    return out;
  }
  return { [prop]: value };
}
/* l'italiano dei nomi degli elementi */
const SVG_KIND = { rect: ['Rettangolo', 'rect'], ellipse: ['Ellisse', 'ellipse'], circle: ['Cerchio', 'ellipse'], line: ['Linea', 'line'], polyline: ['Spezzata', 'line'], polygon: ['Poligono', 'rect'], path: ['Tracciato', 'nib'], text: ['Testo', 'text'], g: ['Gruppo', 'layers'], image: ['Immagine', 'image'], use: ['Copia', 'layers'], a: ['Collegamento', 'link'] };
function svgName(n) {
  const lab = svgA(n, 'inkscape:label'), id = svgA(n, 'id');
  if (lab) return lab;
  if (n.tag === 'text') { const t = svgText(n).trim(); if (t) return `«${t.length > 28 ? t.slice(0, 27) + '…' : t}»`; }
  if (id) return id.replace(/-/g, ' ');
  return (SVG_KIND[n.tag] || [n.tag])[0];
}
const svgIsLayer = (n) => n && n.tag === 'g' && n.parent && n.parent.tag === 'svg';
const svgHidden = (n) => svgA(n, 'display') === 'none' || /(^|;)\s*display\s*:\s*none/.test(svgA(n, 'style') || '');
