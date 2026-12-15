/* ——— v25: la Lavagna. Un file .canvas di Obsidian è JSON Canvas 1.0: schede (testo, file, pagina web, gruppo) su un
   piano senza bordi, e i collegamenti fra loro. La Lavagna legge il file, lo disegna, e ogni gesto lo riscrive.
   Il simulatore riscrive tutto il JSON con le tabulazioni, come Obsidian; Fub cambierà solo i byte che il gesto tocca
   (PROMPT, sezione 9). I campi che la Lavagna non conosce restano nel file così come sono. ——— */
const cvOf = new WeakMap(), CVH = new Map(), CV_CAM = new Map();
const CV_TOOLS = {
  select: ['cursor', 'Selezione', 'Sceglie, sposta ed entra nelle schede', 'V'],
  hand: ['hand', 'Mano', 'Sposta la lavagna, anche sopra le schede', 'H'],
  text: ['text', 'Testo', 'Un clic mette una scheda di testo lì, e ci scrivi', 'T'],
  link: ['route', 'Collega', 'Trascina da una scheda all\'altra per collegarle', 'C'],
};
const CV_KEY = { v: 'select', h: 'hand', t: 'text', c: 'link' };
/* i sei colori di JSON Canvas coi nomi dell'app (il 5 è l'azzurro delle informazioni, il 6 il viola dell'accento) */
const CV_COLORS = [['1', 'Rosso'], ['2', 'Arancione'], ['3', 'Giallo'], ['4', 'Verde'], ['5', 'Azzurro'], ['6', 'Viola']];
const CV_SIDES = ['top', 'right', 'bottom', 'left'], CV_NORM = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] };
const CV_GRID = 20, CV_ZMIN = 0.1, CV_ZMAX = 4, CV_FAR = 0.32;
const CV_OWN = '.lv-sb, .lv-live, .lv-ta, .lv-msg, .pdk, .pdk-pop';
/* l'astuccio (lo stesso del PDF, degli SVG e di Excalidraw): le aggiunte, e lo spazio che prende per «Mostra tutta la lavagna» */
const CV_ADDS = { file: ['page', 'Aggiungi file'], link: ['link', 'Aggiungi pagina web'], group: ['box-add', 'Aggiungi gruppo'], draw: ['pencil', 'Disegno nuovo'], menu: ['plus', 'Aggiungi'] };
const CV_DOCK = 64, cvLive = new Set();
const cvStyle = () => (setGet('canvas.style') === 'mano' ? 'mano' : 'fub');
const cvH = (id) => { let h = CVH.get(id); if (!h) CVH.set(id, (h = { undo: [], redo: [] })); return h; };
const cvSnap = (x) => Math.round(x / CV_GRID) * CV_GRID;
const cvBox = (n) => ({ x: Number(n.x) || 0, y: Number(n.y) || 0, w: Math.max(Number(n.width) || 0, 1), h: Math.max(Number(n.height) || 0, 1) });
const cvKind = (n) => (n.type === 'text' || n.type === 'file' || n.type === 'link' || n.type === 'group' ? n.type : 'other');
const cvColorName = (c) => (CV_COLORS.find((x) => x[0] === String(c)) || [0, c ? 'Un colore suo' : 'Nessun colore'])[1];
function cvHash(s) { let h = 0x811c9dc5; s = String(s); for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; }
function cvNewId(v) { let s; do { s = ''; for (let i = 0; i < 16; i++) s += '0123456789abcdef'[(Math.random() * 16) | 0]; } while (v.by.has(s) || v.eby.has(s)); return s; }

/* ——— il file: si legge senza fidarsi (un file vuoto è una lavagna vuota) ——— */
function cvParse(md) {
  const s = String(md ?? '').trim();
  if (!s) return { ok: true, doc: { nodes: [], edges: [] } };
  try {
    const d = JSON.parse(s);
    if (!d || typeof d !== 'object' || Array.isArray(d)) return { ok: false, why: 'non è un oggetto JSON' };
    return { ok: true, doc: { ...d, nodes: Array.isArray(d.nodes) ? d.nodes : [], edges: Array.isArray(d.edges) ? d.edges : [] } };
  } catch (e) {
    /* il messaggio del motore JSON è in inglese e cambia da un motore all'altro: si tiene solo il punto (l'app dice riga e colonna di serde_json) */
    const m = String(e.message || e), lc = /line (\d+) column (\d+)/.exec(m), pos = /position (\d+)/.exec(m);
    if (lc) return { ok: false, why: `qualcosa non torna alla riga ${lc[1]}, colonna ${lc[2]}` };
    if (pos) { const before = s.slice(0, Number(pos[1])).split('\n'); return { ok: false, why: `qualcosa non torna alla riga ${before.length}, colonna ${before[before.length - 1].length + 1}` }; }
    return { ok: false, why: /end/i.test(m) ? 'il testo finisce a metà' : 'non è JSON valido' };
  }
}
/* il percorso di un file del vault com'è scritto nelle schede: «Cartella/Nome.md» (funzione: obIndex la chiama al caricamento) */
function cvPathOf(id) { const n = N[id]; return [...(n.path || []), n.file || `${n.t}.md`].join('/'); }
function cvFileId(path) {
  const k = String(path || '').toLowerCase(); if (!k) return null;
  for (const id of Object.keys(N)) { const n = N[id]; if (n.ob && !n.gone && cvPathOf(id).toLowerCase() === k) return id; }
  return null;
}
/* i collegamenti di una lavagna per l'indice: i file delle schede e i [[…]] scritti nelle schede di testo */
function cvLinksOf(md) {
  const x = cvParse(md), out = new Set(); if (!x.ok) return [];
  for (const n of x.doc.nodes) {
    if (!n || typeof n !== 'object') continue;
    if (n.type === 'file') { const to = cvFileId(n.file); if (to) out.add(to); }
    if (n.type === 'text') for (const m of String(n.text || '').matchAll(/\[\[([^\]]+)\]\]/g)) { const to = obResolve(m[1]); if (to) out.add(to); }
  }
  return [...out];
}
function cvNodeName(n) {
  if (!n) return '';
  if (n.type === 'text') {
    const l = String(n.text || '').split('\n').map((s) => s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => b || a).replace(/^\s*(#+|>|[-+*](\s+\[.\])?|\d+[.)])\s*/, '').replace(/[*_`~=]/g, '').trim()).find(Boolean);
    return l ? (l.length > 44 ? `${l.slice(0, 43)}…` : l) : 'Scheda vuota';
  }
  if (n.type === 'file') { const fid = cvFileId(n.file); return fid && N[fid] ? N[fid].t : String(n.file || '').split('/').pop().replace(/\.md$/i, '') || 'File'; }
  if (n.type === 'link') return String(n.url || '').replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || 'Pagina web';
  if (n.type === 'group') return n.label || 'Gruppo senza nome';
  return 'Scheda';
}
/* che cosa è una scheda, per l'icona e per chi legge con la voce */
function cvWhatOf(n) {
  if (n.type === 'text') return ['sticky', 'Testo'];
  if (n.type === 'link') return ['link', 'Pagina web'];
  if (n.type === 'group') return ['box-add', 'Gruppo'];
  if (n.type === 'file') {
    const fid = cvFileId(n.file);
    if (!fid) return ['warn', 'File mancante'];
    if (exIs(fid)) return ['pencil', 'Disegno'];
    if (N[fid].ob && obIndex(fid).data['kanban-plugin']) return ['collection', 'Bacheca'];
    if (N[fid].canvas) return ['grid', 'Lavagna'];
    return ['note', 'Nota'];
  }
  return ['note', 'Scheda'];
}

/* ——— il Markdown di una scheda: righe semplici, in sola lettura (i collegamenti si aprono) ——— */
function cvMd(text, id, o = {}) {
  const L = String(text ?? '').replace(/\r/g, '').split('\n'), out = [], inl = (s) => obInline(s, id, { noDv: true });
  let code = null, list = null, rows = 0;
  const flush = () => { if (list) { out.push(`<${list.t} class="lv-ul">${list.items.join('')}</${list.t}>`); list = null; } };
  const item = (t, html) => { if (list && list.t !== t) flush(); if (!list) list = { t, items: [] }; list.items.push(html); rows++; };
  for (const ln of L) {
    if (o.max && rows >= o.max) break;
    if (/^\s*(```|~~~)/.test(ln)) { flush(); if (code) { if (!o.noCode) out.push(`<pre class="lv-code">${esc(code.join('\n'))}</pre>`); code = null; rows++; } else code = []; continue; }
    if (code) { code.push(ln); continue; }
    if (/^%%/.test(ln.trim())) continue;
    let m;
    if ((m = /^(#{1,6})\s+(.*)$/.exec(ln))) { flush(); out.push(`<div class="lv-hd lv-hd${Math.min(m[1].length, 3)}">${inl(m[2])}</div>`); rows++; continue; }
    if ((m = /^\s*[-*+]\s+\[(.)\]\s?(.*)$/.exec(ln))) { const on = m[1] !== ' '; item('ul', `<li class="lv-tk${on ? ' is-done' : ''}"><i class="lv-cb" aria-hidden="true">${on ? ic('check', 10) : ''}</i><span>${inl(m[2])}</span></li>`); continue; }
    if ((m = /^\s*[-*+]\s+(.*)$/.exec(ln))) { item('ul', `<li>${inl(m[1])}</li>`); continue; }
    if ((m = /^\s*\d+[.)]\s+(.*)$/.exec(ln))) { item('ol', `<li>${inl(m[1])}</li>`); continue; }
    flush();
    if ((m = /^>\s?(.*)$/.exec(ln))) { out.push(`<div class="lv-q">${inl(m[1].replace(/^\[!\w+\][+-]?\s*/, ''))}</div>`); rows++; continue; }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(ln)) { out.push('<hr class="lv-hr">'); continue; }
    if (!ln.trim()) { if (out.length && out[out.length - 1] !== '<i class="lv-gap"></i>') out.push('<i class="lv-gap"></i>'); continue; }
    out.push(`<p class="lv-p">${inl(ln)}</p>`); rows++;
  }
  if (code && !o.noCode) out.push(`<pre class="lv-code">${esc(code.join('\n'))}</pre>`);
  flush();
  while (out.length && out[out.length - 1] === '<i class="lv-gap"></i>') out.pop();
  return out.join('');
}
/* una nota del vault nella scheda: il suo inizio, senza proprietà né blocchi di codice */
function cvNoteBody(fid) {
  const x = obIndex(fid);
  if (x.data['kanban-plugin']) {
    const b = kbBoardParse(N[fid].md || ''), txt = (it) => (it.raw || '').split('\n')[0].replace(/\s*@\{[^}]*\}|\s*\[\[[^\]]*\]\]$/g, '').trim();
    return `<div class="lv-kb">${b.lanes.map((l) => `<div class="lv-kb-l"><div class="lv-kb-h"><b>${esc(l.title)}</b><span>${l.items.length}</span></div>`
      + `${l.items.slice(0, 3).map((it) => `<div class="lv-kb-c">${obInline(txt(it), fid, { noDv: true })}</div>`).join('')}${l.items.length > 3 ? `<div class="lv-kb-more">e altre ${l.items.length - 3}</div>` : ''}</div>`).join('')}</div>`;
  }
  const L = x.L.slice(x.from); if (L.length && /^#\s/.test(L[0]) && L[0].replace(/^#\s+/, '').trim() === N[fid].t) L.shift();
  return cvMd(L.join('\n'), fid, { max: 18, noCode: true }) || '<p class="lv-none">Nota vuota</p>';
}
/* il colore di una scheda o di un filo: uno dei sei («1»…«6») o un colore libero («#rrggbb», nel suo --lv-c) */
function cvColParts(c) {
  const s = c == null ? '' : String(c);
  return /^[1-6]$/.test(s) ? { d: s, css: '' } : /^#[0-9a-f]{3,8}$/i.test(s) ? { d: 'x', css: `--lv-c:${s}` } : { d: '', css: '' };
}
function cvColAttr(c) { const k = cvColParts(c); return (k.d ? ` data-lv-c="${k.d}"` : '') + (k.css ? ` style="${k.css}"` : ''); }
/* lo stile «a mano»: i bordi tremano un po', come i rettangoli di Excalidraw (due passate, la seconda più chiara) */
function cvHandRect(w, h, seed) {
  const r = exRnd(seed), j = (k) => (r() * k).toFixed(1) * 1, pass = () => {
    const P = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => [x + j(3), y + j(3)]);
    let d = `M${P[0][0]} ${P[0][1]}`;
    for (let i = 1; i <= 4; i++) { const a = P[i - 1], b = P[i % 4]; d += `Q${((a[0] + b[0]) / 2 + j(3)).toFixed(1)} ${((a[1] + b[1]) / 2 + j(3)).toFixed(1)} ${b[0]} ${b[1]}`; }
    return d;
  };
  return `<svg class="lv-hand" viewBox="0 0 ${w} ${h}" aria-hidden="true"><path d="${pass()}"/><path d="${pass()}" opacity=".65"/></svg>`;
}

/* ——— una scheda ——— */
function cvCardHTML(v, n) {
  const b = cvBox(n), id = String(n.id), k = cvKind(n), sel = v.sel.has(id), hand = v.style === 'mano';
  const cp = cvColParts(n.color), pos = `left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px${cp.css ? `;${cp.css}` : ''}`;
  const attrs = `data-lv-n="${esc(id)}" data-k="${k}"${cp.d ? ` data-lv-c="${cp.d}"` : ''} style="${pos}"`;
  const ports = v.ro ? '' : CV_SIDES.map((s) => `<i class="lv-port" data-lv-side="${s}"></i>`).join('') + '<i class="lv-rs" data-lv-rs aria-hidden="true"></i>';
  const what = cvWhatOf(n), label = `${what[1]}: ${cvNodeName(n)}${sel ? ', scelta' : ''}`;
  const border = hand ? cvHandRect(b.w, b.h, cvHash(id)) : '';
  if (k === 'group') return `<div class="lv-n lv-group${sel ? ' is-sel' : ''}" ${attrs} role="group" aria-label="${esc(label)}">${border}<div class="lv-glab" data-lv-glab>${esc(n.label || '')}</div>${ports}</div>`;
  let ttl = '', body = '', extra = '';
  if (k === 'text') body = cvMd(n.text, v.id) || '<p class="lv-none">Scheda vuota</p>';
  else if (k === 'file') {
    const fid = cvFileId(n.file), name = cvNodeName(n);
    ttl = `<button type="button" class="lv-ttl" data-lv-open tabindex="-1" data-tip="Apri|clic: in questo pannello · Ctrl clic: accanto">${esc(name)}</button>`;
    if (!fid) body = `<div class="lv-gone">${ic('warn', 16)}<span>File mancante: <code>${esc(n.file || '')}</code></span></div>`;
    else if (exIs(fid)) {
      body = `<div class="lv-paper">${exSvg(fid)}</div>`;
      if (!v.ro) extra = `<button type="button" class="lv-draw" data-lv-draw tabindex="-1">${ic('pencil', 14)}Disegna qui</button>`;
    } else if (N[fid].ob && !N[fid].view) body = cvNoteBody(fid);
    else body = `<div class="lv-other">${ic(N[fid].ico || 'page', 22)}<span>${esc(name)}</span></div>`;
  } else if (k === 'link') {
    const u = String(n.url || ''), host = u.replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];
    ttl = `<span class="lv-ttl lv-ttl-web">${esc(host || 'Pagina web')}</span>`;
    body = `<div class="lv-web">${ic('link', 18)}<b>${esc(cvNodeName(n))}</b><span class="lv-web-n">Anteprima spenta: Fub non va in rete da sola.</span>`
      + (/^https?:\/\//i.test(u) ? `<a class="lv-go" href="${esc(u)}" target="_blank" rel="noopener noreferrer" tabindex="-1">Apri nel browser</a>` : '') + '</div>';
  } else body = `<p class="lv-none">Una scheda che Fub non conosce («${esc(String(n.type || ''))}»): resta nel file com'è.</p>`;
  const live = v.ex && v.ex.nid === id;
  return `<div class="lv-n lv-${k}${sel ? ' is-sel' : ''}${live ? ' is-live' : ''}" ${attrs} role="group" aria-label="${esc(label)}">${ttl}${border}<div class="lv-in">${body}</div>${extra}${ports}</div>`;
}

/* ——— i collegamenti: dal lato di una scheda al lato dell'altra (il lato che manca è quello più vicino all'altra) ——— */
function cvAnchor(b, s) { return s === 'top' ? [b.x + b.w / 2, b.y] : s === 'right' ? [b.x + b.w, b.y + b.h / 2] : s === 'bottom' ? [b.x + b.w / 2, b.y + b.h] : [b.x, b.y + b.h / 2]; }
function cvFacing(b, pt) {
  const dx = pt[0] - (b.x + b.w / 2), dy = pt[1] - (b.y + b.h / 2);
  return Math.abs(dx) * b.h > Math.abs(dy) * b.w ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'bottom' : 'top';
}
const cvMid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
function cvGeom(a, as, b, bs) {
  const sa = CV_SIDES.includes(as) ? as : cvFacing(a, b.pt || cvMid(b)), p0 = cvAnchor(a, sa);
  const sb = b.pt ? null : CV_SIDES.includes(bs) ? bs : cvFacing(b, cvMid(a)), p1 = b.pt || cvAnchor(b, sb);
  const k = clamp(Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) / 2, 40, 160);
  const c0 = [p0[0] + CV_NORM[sa][0] * k, p0[1] + CV_NORM[sa][1] * k], c1 = sb ? [p1[0] + CV_NORM[sb][0] * k, p1[1] + CV_NORM[sb][1] * k] : p1;
  const at = (t) => { const u = 1 - t; return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * c0[i] + 3 * u * t * t * c1[i] + t * t * t * p1[i]); };
  return { p0, p1, c0, c1, sa, sb, mid: at(0.5) };
}
function cvHead(tip, from, s) {
  let dx = tip[0] - from[0], dy = tip[1] - from[1]; const l = Math.hypot(dx, dy) || 1; dx /= l; dy /= l;
  const bx = tip[0] - dx * s, by = tip[1] - dy * s, px = -dy * s * 0.5, py = dx * s * 0.5;
  return `M${tip[0].toFixed(1)} ${tip[1].toFixed(1)}L${(bx + px).toFixed(1)} ${(by + py).toFixed(1)}L${(bx - px).toFixed(1)} ${(by - py).toFixed(1)}Z`;
}
const cvF = (p) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
function cvEdgePath(g, r) {
  const j = (k) => (r ? r() * k : 0), J = (p, k) => [p[0] + j(k), p[1] + j(k)];
  return `M${cvF(J(g.p0, 1.5))}C${cvF(J(g.c0, 10))} ${cvF(J(g.c1, 10))} ${cvF(J(g.p1, 1.5))}`;
}
function cvEdgesHTML(v) {
  const z = v.z, hs = clamp(11 / z, 6, 60), hand = v.style === 'mano', out = [];
  for (const e of v.doc.edges) {
    if (!e || e.id == null) continue;
    const a = v.by.get(String(e.fromNode)), b = v.by.get(String(e.toNode)); if (!a || !b) continue;
    const g = cvGeom(cvBox(a), e.fromSide, cvBox(b), e.toSide), id = String(e.id), sel = v.sel.has(id);
    const d = cvEdgePath(g, null), r = hand ? exRnd(cvHash(id)) : null;
    const end = e.toEnd !== 'none', start = e.fromEnd === 'arrow';
    const heads = (end ? `<path class="lv-ah" d="${cvHead(g.p1, g.c1 === g.p1 ? g.c0 : g.c1, hs)}"/>` : '') + (start ? `<path class="lv-ah" d="${cvHead(g.p0, g.c0, hs)}"/>` : '');
    /* un filo che va su o giù ha la scritta di lato: in mezzo coprirebbe il nome della scheda, che sta sopra */
    const vert = /^(top|bottom)$/.test(String(e.fromSide)) && /^(top|bottom)$/.test(String(e.toSide));
    const lab = e.label ? `<text class="lv-el${vert ? ' lv-el-side' : ''}" x="${(g.mid[0] + (vert ? 8 / z : 0)).toFixed(1)}" y="${g.mid[1].toFixed(1)}" style="font-size:${Math.max(13, 9 / z).toFixed(2)}px;stroke-width:${(4 / z).toFixed(2)}px">${esc(e.label)}</text>` : '';
    out.push(`<g class="lv-e${sel ? ' is-sel' : ''}" data-lv-e="${esc(id)}"${cvColAttr(e.color)}><path class="lv-hit" d="${d}" style="stroke-width:${(14 / z).toFixed(2)}px"/>`
      + (hand ? `<path class="lv-ln" d="${cvEdgePath(g, r)}"/><path class="lv-ln" d="${cvEdgePath(g, r)}" opacity=".6"/>` : `<path class="lv-ln" d="${d}"/>`) + `${heads}${lab}</g>`);
  }
  if (v.drag && v.drag.kind === 'link' && v.drag.moved) {
    const st = v.drag, a = v.by.get(st.from);
    if (a) { const to = st.to && v.by.get(st.to), g = cvGeom(cvBox(a), st.side, to ? cvBox(to) : { pt: [st.wx, st.wy] }, st.toSide); out.push(`<g class="lv-draft"><path class="lv-ln" d="${cvEdgePath(g, null)}"/><path class="lv-ah" d="${cvHead(g.p1, g.c1 === g.p1 ? g.c0 : g.c1, hs)}"/></g>`); }
  }
  return out.join('');
}

/* ——— la vista ——— */
function cvMake(p, id) {
  const el = document.createElement('div'), mode = MODE[id] || 'modifica';
  el.className = 'lv'; el.dataset.mode = mode; el.dataset.tool = 'select'; el.dataset.style = cvStyle();
  el.innerHTML = `<div class="gbar lv-bar" role="toolbar" aria-label="Lavagna"><span class="lv-what" aria-live="polite"></span><span class="grow"></span>`
    + `<button type="button" class="gb" data-lv-cam="out" aria-label="Riduci" data-tip="Riduci|Ctrl −">${ic('min')}</button>`
    + `<button type="button" class="gb pdv-zoom" data-lv-cam="menu" aria-haspopup="menu" aria-expanded="false" aria-label="Zoom e stile" data-tip="Zoom e stile">100%</button>`
    + `<button type="button" class="gb" data-lv-cam="in" aria-label="Ingrandisci" data-tip="Ingrandisci|Ctrl +">${ic('plus')}</button>`
    + `<i class="gsep"></i><button type="button" class="gb" data-lv-cam="fit" aria-label="Mostra tutta la lavagna" aria-keyshortcuts="Shift+1" data-tip="Mostra tutta la lavagna|Maiusc 1">${ic('fit')}</button></div>`
    + `<div class="lv-body"><div class="lv-stage" tabindex="0" role="group" aria-roledescription="lavagna" aria-label="${esc(obName(id))}">`
    + '<div class="lv-world"><div class="lv-groups"></div><svg class="lv-edges" aria-hidden="true"></svg><div class="lv-cards"></div></div>'
    + '<svg class="lv-ov" aria-hidden="true"></svg><div class="lv-msg" role="status" hidden></div></div>'
    + '<div class="lv-sb" role="toolbar" aria-label="La selezione" hidden></div><div class="lv-live" hidden></div>'
    + '<div class="lv-src" hidden><pre class="lv-pre" contenteditable="plaintext-only" spellcheck="false" role="textbox" aria-multiline="true" aria-label="Il file della lavagna"></pre></div></div>';
  const q = (s) => $(s, el);
  const v = { p, id, el, mode, bar: q('.lv-bar'), what: q('.lv-what'), zoomB: q('[data-lv-cam="menu"]'), stage: q('.lv-stage'), world: q('.lv-world'), groups: q('.lv-groups'), edges: q('.lv-edges'), cards: q('.lv-cards'),
    ov: q('.lv-ov'), msg: q('.lv-msg'), sb: q('.lv-sb'), live: q('.lv-live'), src: q('.lv-src'), pre: q('.lv-pre'),
    md: null, doc: { nodes: [], edges: [] }, ok: true, why: '', by: new Map(), eby: new Map(), sel: new Set(), z: 1, ox: 0, oy: 0, cw: 0, ch: 0, cam: false,
    tool: 'select', style: cvStyle(), drag: null, edit: null, ex: null, on: false, ro: false, dirty: false, srcT: 0, sayT: 0, camA: 0, space: false, pop: null, popBy: null, dragged: false };
  v.scroll = v.stage; v.dock = cvkMake(v); v.stage.append(v.dock);
  v.roObs = new ResizeObserver(() => cvSized(v));
  cvWire(v); cvLoad(v);
  return v;
}
function cvIndex(v) {
  v.by = new Map(); v.eby = new Map();
  for (const n of v.doc.nodes) if (n && typeof n === 'object' && n.id != null) v.by.set(String(n.id), n);
  for (const e of v.doc.edges) if (e && typeof e === 'object' && e.id != null) v.eby.set(String(e.id), e);
  for (const k of [...v.sel]) if (!v.by.has(k) && !v.eby.has(k)) v.sel.delete(k);
}
/* si rilegge il file; se non si legge resta l'ultima lavagna buona, ferma, e il Sorgente dice perché */
function cvLoad(v) {
  const md = N[v.id] ? N[v.id].md ?? '' : '';
  if (v.md === md) return false;
  v.md = md; const x = cvParse(md);
  if (x.ok) { v.doc = x.doc; v.ok = true; v.why = ''; } else { v.ok = false; v.why = x.why; }
  v.ro = !v.ok; cvIndex(v);
  return true;
}
const cvOrder = (v) => { const g = [], c = []; for (const n of v.by.values()) (n.type === 'group' ? g : c).push(n); return [g, c]; };
function cvRender(v) {
  if (!v.on) return;
  if (v.edit || (v.drag && v.drag.moved)) { v.dirty = true; return; }
  v.dirty = false; v.style = cvStyle(); v.el.dataset.style = v.style;
  const [g, c] = cvOrder(v);
  v.groups.innerHTML = g.map((n) => cvCardHTML(v, n)).join('');
  v.cards.innerHTML = c.map((n) => cvCardHTML(v, n)).join('');
  v.edges.innerHTML = cvEdgesHTML(v);
  v.msg.hidden = v.ok && v.by.size > 0;
  v.msg.innerHTML = !v.ok ? `${ic('warn', 15)}<span>Il file non si legge: ${esc(v.why)}. Qui c'è l'ultima lavagna buona, ferma: si sistema dal Sorgente (<kbd>Ctrl E</kbd>).</span>`
    : v.by.size ? '' : `<b>Lavagna vuota</b><span>Doppio clic per scrivere una scheda, o i pulsanti qui sopra.</span>`;
  v.el.toggleAttribute('data-bad', !v.ok);
  cvSbDraw(v); cvWhat(v);
}
/* solo le posizioni (durante un trascinamento): le schede si spostano, i fili si ridisegnano */
function cvPlaceCards(v, list) {
  for (const n of list) {
    const el = $(`[data-lv-n="${CSS.escape(String(n.id))}"]`, v.world); if (!el) continue; const b = cvBox(n);
    el.style.left = `${b.x}px`; el.style.top = `${b.y}px`; el.style.width = `${b.w}px`; el.style.height = `${b.h}px`;
    if (v.style === 'mano') { const s = $('.lv-hand', el); if (s) s.outerHTML = cvHandRect(b.w, b.h, cvHash(n.id)); }
  }
  v.edges.innerHTML = cvEdgesHTML(v); cvSbPlace(v);
}

/* ——— la camera: spostare e ingrandire; la griglia di puntini segue ——— */
function cvApply(v) {
  const z = v.z;
  v.world.style.transform = `translate(${v.ox}px, ${v.oy}px) scale(${z})`;
  v.world.style.setProperty('--lz', z);
  let gs = CV_GRID * z; while (gs < 10) gs *= 5;
  v.stage.style.backgroundSize = `${gs}px ${gs}px`; v.stage.style.backgroundPosition = `${v.ox}px ${v.oy}px`;
  const far = z < CV_FAR; if (far !== v.el.hasAttribute('data-far')) v.el.toggleAttribute('data-far', far);
  v.zoomB.textContent = `${Math.round(z * 100)}%`;
  if (v.zDrawn !== z) { v.zDrawn = z; v.edges.innerHTML = cvEdgesHTML(v); }
  CV_CAM.set(v.id, { z, ox: v.ox, oy: v.oy });
  cvSbPlace(v); cvExPlace(v);
}
function cvCam(v, z, ox, oy, anim) {
  z = clamp(z, CV_ZMIN, CV_ZMAX); cancelAnimationFrame(v.camA); v.cam = true;
  if (!anim || reduced()) { v.z = z; v.ox = ox; v.oy = oy; cvApply(v); return; }
  const a = { z: v.z, ox: v.ox, oy: v.oy }, t0 = performance.now(), T = 240;
  const step = (now) => {
    const t = Math.min(1, (now - t0) / T), e = 1 - Math.pow(1 - t, 3), lz = Math.exp(Math.log(a.z) + (Math.log(z) - Math.log(a.z)) * e);
    /* il punto al centro scorre in linea retta mentre lo zoom cambia */
    const cx = v.cw / 2, cy = v.ch / 2, w0 = [(cx - a.ox) / a.z, (cy - a.oy) / a.z], w1 = [(cx - ox) / z, (cy - oy) / z], wc = [w0[0] + (w1[0] - w0[0]) * e, w0[1] + (w1[1] - w0[1]) * e];
    v.z = lz; v.ox = cx - wc[0] * lz; v.oy = cy - wc[1] * lz; if (t === 1) { v.z = z; v.ox = ox; v.oy = oy; }
    cvApply(v); if (t < 1) v.camA = requestAnimationFrame(step);
  };
  v.camA = requestAnimationFrame(step);
}
function cvZoomAt(v, z, sx, sy, anim) { z = clamp(z, CV_ZMIN, CV_ZMAX); const wx = (sx - v.ox) / v.z, wy = (sy - v.oy) / v.z; cvCam(v, z, sx - wx * z, sy - wy * z, anim); }
function cvBounds(list) {
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const n of list) { const b = cvBox(n); x0 = Math.min(x0, b.x); y0 = Math.min(y0, b.y); x1 = Math.max(x1, b.x + b.w); y1 = Math.max(y1, b.y + b.h); }
  return x0 === Infinity ? null : { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/* inquadrare: nella scena meno il posto dell'astuccio, dal lato dove sta */
function cvFrame(v, B, zmax, anim) {
  const d = v.dock && !v.dock.hidden ? CV_DOCK : 0, s = PDF_HAND.side, l = s === 'sinistra' ? d : 0;
  const t = (v.mode !== 'sorgente' && v._fb && v._fb.st.pinned && !v._fb.rib.hidden) ? Math.round((v._fb.rib.offsetHeight || 88) + 12) : 0;
  const W = Math.max(80, v.cw - l - (s === 'destra' ? d : 0)), H = Math.max(80, v.ch - t - (s === 'basso' ? d : 0));
  if (!B || !v.cw) { cvCam(v, 1, l + W / 2, t + H / 2, anim); return; }
  const pad = Math.min(64, W * 0.08), z = clamp(Math.min((W - pad * 2) / B.w, (H - pad * 2) / B.h, zmax), CV_ZMIN, CV_ZMAX);
  cvCam(v, z, l + W / 2 - (B.x + B.w / 2) * z, t + H / 2 - (B.y + B.h / 2) * z, anim);
}
const cvFit = (v, anim) => cvFrame(v, cvBounds([...v.by.values()]), 1, anim);
function cvFrameSel(v, anim) {
  const S = cvSelNodes(v); if (!S.length) { cvSay(v, 'Niente di scelto da inquadrare'); return; }
  cvFrame(v, cvBounds(S), 1.5, anim);
}
function cvSized(v) {
  const r = v.stage.getBoundingClientRect(); if (!r.width) return;
  const was = v.cw; v.cw = r.width; v.ch = r.height;
  if (!v.cam) { const c = CV_CAM.get(v.id); if (c) { v.z = c.z; v.ox = c.ox; v.oy = c.oy; v.cam = true; cvApply(v); } else cvFit(v, false); }
  else if (was && was !== v.cw) cvApply(v);
  cvSbPlace(v); cvExPlace(v);
}
const cvToWorld = (v, cx, cy) => { const r = v.stage.getBoundingClientRect(); return [(cx - r.left - v.ox) / v.z, (cy - r.top - v.oy) / v.z]; };
const cvSelNodes = (v) => [...v.sel].map((k) => v.by.get(k)).filter(Boolean);
const cvSelEdges = (v) => [...v.sel].map((k) => v.eby.get(k)).filter(Boolean);
const cvCanEdit = (v) => v.mode === 'modifica' && v.ok;

/* ——— scrivere: ogni gesto è un passo da disfare, e il file si riscrive ——— */
function cvCommit(v, label, o = {}) {
  const b = N[v.id].md ?? '', a = JSON.stringify(v.doc, null, '\t');
  if (a === b) return false;
  const H = cvH(v.id), top = H.undo[H.undo.length - 1];
  if (o.merge && top && top.label === label && Date.now() - top.t < 900) { top.a = a; top.t = Date.now(); }
  else { H.undo.push({ label, b, a, t: Date.now() }); if (H.undo.length > 200) H.undo.shift(); }
  H.redo.length = 0;
  cvWrite(v, a, label); return true;
}
function cvWrite(v, md, label) {
  N[v.id].md = md; v.md = md;
  obChanged(v.id, { except: v.p, note: label });
  savedPulse(v.p); setWords(v.p); cvSrcSync(v); cvkPaint(v);
  if (FOCUS === v.p) cvSide();
}
let cvSideRaf = 0;
function cvSide() { if (!cvSideRaf) cvSideRaf = requestAnimationFrame(() => { cvSideRaf = 0; renderStack(false); }); }
function cvUndo(v, redo) {
  if (!cvCanEdit(v) && v.ok) return;
  if (v.edit) cvEditDone(v);
  const H = cvH(v.id), s = (redo ? H.redo : H.undo).pop();
  if (!s) { cvSay(v, redo ? 'Niente da rifare' : 'Niente da annullare'); return; }
  (redo ? H.undo : H.redo).push(s);
  cvWrite(v, redo ? s.a : s.b, `${redo ? 'Rifatto' : 'Annullato'}: ${s.label}`);
  v.md = null; cvLoad(v); cvRender(v);
  cvSay(v, `${redo ? 'Rifatto' : 'Annullato'}: ${s.label.charAt(0).toLowerCase()}${s.label.slice(1)}`);
}
function cvSay(v, t) {
  clearTimeout(v.sayT); v.what.textContent = t; v.what.dataset.say = '';
  v.sayT = setTimeout(() => { delete v.what.dataset.say; cvWhat(v); }, 1800);
}
function cvWhat(v) {
  if (v.what.hasAttribute('data-say')) return;
  const S = cvSelNodes(v), E = cvSelEdges(v);
  v.what.textContent = v.edit ? `In scrittura: ${cvNodeName(v.by.get(v.edit.nid))}` : v.ex ? `Disegni in: ${cvNodeName(v.by.get(v.ex.nid))}`
    : S.length + E.length === 0 ? '' : S.length === 1 && !E.length ? `Una scheda scelta: ${cvNodeName(S[0])}` : !S.length ? (E.length === 1 ? 'Un collegamento scelto' : `${E.length} collegamenti scelti`) : `${S.length + E.length} schede scelte`;
  if (FOCUS === v.p) setWords(v.p);
}
function cvSel(v, ids, o = {}) {
  v.sel = new Set(ids);
  for (const el of $$('.lv-n.is-sel, .lv-e.is-sel', v.world)) el.classList.remove('is-sel');
  for (const k of v.sel) { const el = $(`[data-lv-n="${CSS.escape(k)}"], [data-lv-e="${CSS.escape(k)}"]`, v.world); if (el) el.classList.add('is-sel'); }
  cvSbDraw(v); cvWhat(v); if (FOCUS === v.p && !o.quiet) cvSide();
}

/* ——— aggiungere ——— */
function cvAddNode(v, n, o = {}) {
  n.id = cvNewId(v);
  const at = o.at || [(v.cw / 2 - v.ox) / v.z, (v.ch / 2 - v.oy) / v.z];
  n.x = cvSnap(at[0] - n.width / 2); n.y = cvSnap(at[1] - n.height / 2);
  /* key order come Obsidian: id, type, il contenuto, x, y, width, height (il colore in fondo) */
  const typed = { id: n.id, type: n.type, ...(n.type === 'text' ? { text: n.text ?? '' } : n.type === 'file' ? { file: n.file } : n.type === 'link' ? { url: n.url } : { label: n.label ?? '' }), x: n.x, y: n.y, width: n.width, height: n.height };
  if (n.color) typed.color = n.color;
  if (n.type === 'group') v.doc.nodes.unshift(typed); else v.doc.nodes.push(typed);
  v.by.set(typed.id, typed);
  return typed;
}
function cvAddText(v, at, from) {
  if (!cvCanEdit(v)) return;
  const n = cvAddNode(v, { type: 'text', text: '', width: 260, height: 140 }, { at });
  let e = null;
  if (from) { e = { id: cvNewId(v), fromNode: from.nid, fromSide: from.side, toNode: n.id, toSide: from.toSide }; if (!e.toSide) delete e.toSide; v.doc.edges.push(e); v.eby.set(e.id, e); }
  cvSel(v, [n.id], { quiet: true }); cvRender(v);
  cvEditOpen(v, n.id, { fresh: true, edge: e && e.id });
}
function cvAddFile(v, fid, at) {
  if (!cvCanEdit(v) || !N[fid]) return null;
  const big = exIs(fid) ? [520, 360] : [400, 300];
  const n = cvAddNode(v, { type: 'file', file: cvPathOf(fid), width: big[0], height: big[1] }, { at });
  cvSel(v, [n.id], { quiet: true }); cvRender(v); cvCommit(v, `Aggiunto «${cvNodeName(n)}»`);
  return n;
}
function cvFileMenu(v, anchor, at) {
  const ids = Object.keys(N).filter((k) => N[k].ob && !N[k].gone && k !== v.id && !N[k].canvas && N[k].view !== 'obarrivo')
    .sort((a, b) => cvPathOf(a).localeCompare(cvPathOf(b), 'it'));
  const here = (N[v.id].path || []).join('/');
  const near = ids.filter((k) => (N[k].path || []).join('/') === here), rest = ids.filter((k) => (N[k].path || []).join('/') !== here);
  const row = (k) => ({ t: obName(k), d: (N[k].path || []).join(' / ') || 'radice del vault', i: exIs(k) ? 'pencil' : N[k].js ? 'code' : N[k].base ? 'table' : 'note', run: () => cvAddFile(v, k, at) });
  openMenu(anchor, () => [{ h: 'Nella stessa cartella' }, ...near.map(row), ...(rest.length ? [{ h: 'Nel resto del vault' }, ...rest.map(row)] : [])], { label: 'Aggiungi file', keyboard: true, cls: 'lv-filemenu', at: anchor ? undefined : at && cvScreen(v, at), side: anchor && anchor.closest('.pdk') ? pdkAside() : undefined });
}
function cvScreen(v, w) { const r = v.stage.getBoundingClientRect(); return { x: r.left + w[0] * v.z + v.ox, y: r.top + w[1] * v.z + v.oy }; }
function cvAsk(head, label, val, ok, o = {}) {
  const body = `<div class="ob-dlg-h">${ic(o.icon || 'pencil', 16)}<b>${esc(head)}</b></div><label class="ob-ask-q" for="lv-ask-in">${esc(label)}</label>`
    + `<input id="lv-ask-in" class="ob-in" autocomplete="off" spellcheck="false" value="${esc(val)}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''} data-ob-focus>`
    + `<p class="lv-ask-bad" role="alert" hidden></p><div class="ob-dlg-f"><span class="ob-dlg-note">Esc annulla</span><button type="button" data-ob-dlg="no">Annulla</button><button type="button" class="ob-pri-btn" data-ob-dlg="ok">${esc(o.okT || 'Fatto')}</button></div>`;
  const go = () => {
    const s = $('#lv-ask-in', OB_DLG.el).value, bad = o.check ? o.check(s) : '';
    if (bad) { const p = $('.lv-ask-bad', OB_DLG.el); p.textContent = bad; p.hidden = false; $('#lv-ask-in', OB_DLG.el).setAttribute('aria-invalid', 'true'); return; }
    obDlgClose(); ok(s);
  };
  obDlgOpen(body, { label: head, cls: 'ob-ask', onKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); go(); } } });
  OB_DLG.el.addEventListener('click', (e) => { if (e.target.closest('[data-ob-dlg="no"]')) obDlgClose(true); else if (e.target.closest('[data-ob-dlg="ok"]')) go(); });
  $('#lv-ask-in', OB_DLG.el).select();
}
function cvAddLink(v, at) {
  if (!cvCanEdit(v)) return;
  cvAsk('Aggiungi pagina web', 'L\'indirizzo della pagina', '', (s) => {
    const u = /^https?:\/\//i.test(s.trim()) ? s.trim() : `https://${s.trim()}`;
    const n = cvAddNode(v, { type: 'link', url: u, width: 400, height: 220 }, { at });
    cvSel(v, [n.id], { quiet: true }); cvRender(v); cvCommit(v, 'Aggiunta una pagina web');
  }, { icon: 'link', ph: 'https://…', okT: 'Aggiungi', check: (s) => (!s.trim() ? 'Scrivi un indirizzo.' : /\s/.test(s.trim()) ? 'Un indirizzo non ha spazi.' : '') });
}
function cvAddGroup(v, at) {
  if (!cvCanEdit(v)) return;
  const S = cvSelNodes(v), B = S.length ? cvBounds(S) : null;
  const n = cvAddNode(v, { type: 'group', label: '', width: B ? cvSnap(B.w + 80) : 600, height: B ? cvSnap(B.h + 100) : 400 }, { at: B ? [B.x + B.w / 2, B.y + B.h / 2 - 10] : at });
  cvSel(v, [n.id], { quiet: true }); cvRender(v); cvCommit(v, S.length ? 'Raccolte in un gruppo' : 'Gruppo nuovo');
  cvRename(v, n.id, true);
}
function cvAddDrawing(v, at) {
  if (!cvCanEdit(v)) return;
  const { id } = exMakeFile(N[v.id].path || [], 'Disegno');
  const n = cvAddFile(v, id, at); if (!n) return;
  toast(`<b>${esc(N[id].t)}</b> è nato accanto alla lavagna, ed è già sulla lavagna.`, { action: 'Mostra', run: () => reveal(id), valid: () => !!N[id] && !N[id].gone });
  requestAnimationFrame(() => cvExOpen(v, n.id));
}
function cvAdd(v, k, anchor, at, e0) {
  if (!cvCanEdit(v)) { cvSay(v, v.ok ? 'Passa a Modifica per aggiungere' : 'Il file non si legge: prima va sistemato'); return; }
  if (k === 'menu') {
    openMenu(anchor, () => [{ h: 'Aggiungi' }, { t: 'Testo', i: 'sticky', run: () => cvAddText(v, at) }, { t: 'File', i: 'page', run: () => cvFileMenu(v, anchor, at) }, { t: 'Pagina web', i: 'link', run: () => cvAddLink(v, at) },
      { t: 'Gruppo', i: 'box-add', run: () => cvAddGroup(v, at) }, { t: 'Disegno nuovo', i: 'pencil', run: () => cvAddDrawing(v, at) }], { label: 'Aggiungi', keyboard: e0, side: anchor && anchor.closest('.pdk') ? pdkAside() : undefined });
    return;
  }
  if (k === 'text') cvAddText(v, at); else if (k === 'file') cvFileMenu(v, anchor, at); else if (k === 'link') cvAddLink(v, at); else if (k === 'group') cvAddGroup(v, at); else if (k === 'draw') cvAddDrawing(v, at);
}

/* ——— cambiare, togliere, duplicare ——— */
function cvRemove(v, ids) {
  const kill = new Set(ids.filter((k) => v.by.has(k))), ekill = new Set(ids.filter((k) => v.eby.has(k)));
  if (!kill.size && !ekill.size) return;
  const files = [...kill].map((k) => v.by.get(k)).filter((n) => n.type === 'file').length;
  v.doc.nodes = v.doc.nodes.filter((n) => !(n && kill.has(String(n.id))));
  v.doc.edges = v.doc.edges.filter((e) => !(e && (ekill.has(String(e.id)) || kill.has(String(e.fromNode)) || kill.has(String(e.toNode)))));
  cvIndex(v); v.sel.clear(); cvRender(v);
  const n = kill.size, msg = n === 0 ? (ekill.size === 1 ? 'Collegamento tolto.' : `${ekill.size} collegamenti tolti.`) : n === 1 ? (files ? 'Tolta dalla lavagna. Il file resta.' : 'Scheda tolta.') : `${n} schede tolte.${files ? ' I file restano.' : ''}`;
  cvCommit(v, n ? (n === 1 ? 'Tolta una scheda' : `Tolte ${n} schede`) : 'Tolto un collegamento');
  cvSay(v, msg);
}
function cvDuplicate(v) {
  const S = cvSelNodes(v); if (!S.length) return;
  const map = new Map(), out = [];
  for (const n of S) { const c = JSON.parse(JSON.stringify(n)); c.id = cvNewId(v); c.x = (Number(n.x) || 0) + 40; c.y = (Number(n.y) || 0) + 40; map.set(String(n.id), c.id); v.by.set(c.id, c); out.push(c); }
  for (const c of out) if (c.type === 'group') v.doc.nodes.unshift(c); else v.doc.nodes.push(c);
  for (const e of [...v.doc.edges]) if (e && map.has(String(e.fromNode)) && map.has(String(e.toNode))) { const c = { ...e, id: cvNewId(v), fromNode: map.get(String(e.fromNode)), toNode: map.get(String(e.toNode)) }; v.doc.edges.push(c); v.eby.set(c.id, c); }
  cvIndex(v); v.sel = new Set(out.map((c) => c.id)); cvRender(v); cvCommit(v, out.length === 1 ? 'Duplicata una scheda' : `Duplicate ${out.length} schede`);
}
function cvColor(v, c) {
  const S = [...cvSelNodes(v), ...cvSelEdges(v)]; if (!S.length) return;
  for (const n of S) { if (c) n.color = String(c); else delete n.color; }
  cvRender(v); cvCommit(v, c ? `Colore: ${cvColorName(c).toLowerCase()}` : 'Tolto il colore');
}
function cvEnds(v, kind) {
  const E = cvSelEdges(v); if (!E.length) return;
  for (const e of E) { delete e.fromEnd; delete e.toEnd; if (kind === 'both') e.fromEnd = 'arrow'; if (kind === 'none') e.toEnd = 'none'; }
  cvRender(v); cvCommit(v, 'Punte del collegamento');
}
function cvRename(v, k, isNew) {
  const n = v.by.get(k), e = v.eby.get(k); if (!cvCanEdit(v) || (!n && !e)) return;
  if (n && n.type === 'group') cvAsk(isNew ? 'Gruppo nuovo' : 'Rinomina il gruppo', 'Il nome del gruppo', n.label || '', (s) => { if (s.trim()) n.label = s.trim(); else delete n.label; cvRender(v); cvCommit(v, 'Nome del gruppo'); }, { icon: 'box-add', okT: isNew ? 'Fatto' : 'Rinomina' });
  else if (e) cvAsk('Etichetta collegamento', 'Ciò che dice il collegamento', e.label || '', (s) => { if (s.trim()) e.label = s.trim(); else delete e.label; cvRender(v); cvCommit(v, 'Etichetta del collegamento'); }, { icon: 'route' });
}
function cvOpenNode(v, k, beside) {
  const n = v.by.get(k); if (!n) return;
  if (n.type === 'file') {
    const fid = cvFileId(n.file); if (!fid) { cvSay(v, `File mancante: ${n.file}`); return; }
    if (beside) openBeside(fid, v.p); else show(fid, { pane: v.p });
  } else if (n.type === 'link' && /^https?:\/\//i.test(n.url || '')) window.open(n.url, '_blank', 'noopener');
  else if (n.type === 'text') cvEditOpen(v, k);
  else if (n.type === 'group') cvRename(v, k);
}

/* ——— scrivere dentro una scheda di testo ——— */
function cvEditOpen(v, k, o = {}) {
  const n = v.by.get(k); if (!n || n.type !== 'text' || !cvCanEdit(v)) return;
  if (v.edit) cvEditDone(v);
  const el = $(`[data-lv-n="${CSS.escape(k)}"]`, v.world); if (!el) return;
  const ta = document.createElement('textarea'); ta.className = 'lv-ta'; ta.value = n.text || ''; ta.spellcheck = true; ta.setAttribute('aria-label', 'Testo della scheda');
  $('.lv-in', el).replaceWith(ta); el.classList.add('is-edit');
  v.edit = { nid: k, ta, was: n.text || '', fresh: !!o.fresh, edge: o.edge || null };
  ta.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); cvEditDone(v); v.stage.focus({ preventScroll: true }); }
    else if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '\t'); }
  });
  ta.addEventListener('blur', () => { setTimeout(() => { if (v.edit && v.edit.ta === ta && document.activeElement !== ta) cvEditDone(v); }, 0); });
  ta.addEventListener('pointerdown', (e) => e.stopPropagation());
  ta.addEventListener('wheel', (e) => { if (ta.scrollHeight > ta.clientHeight && !e.ctrlKey) e.stopPropagation(); }, { passive: true });
  cvSbDraw(v); cvWhat(v);
  requestAnimationFrame(() => { ta.focus({ preventScroll: true }); ta.setSelectionRange(ta.value.length, ta.value.length); });
}
function cvEditDone(v) {
  const E = v.edit; if (!E) return; v.edit = null;
  const n = v.by.get(E.nid), text = E.ta.value;
  if (!n) { cvRender(v); return; }
  if (E.fresh && !text.trim()) {   /* una scheda nuova lasciata vuota non resta, e nemmeno il suo collegamento */
    v.doc.nodes = v.doc.nodes.filter((x) => x !== n); if (E.edge) v.doc.edges = v.doc.edges.filter((x) => !x || String(x.id) !== E.edge);
    cvIndex(v); v.sel.clear(); cvRender(v); return;
  }
  n.text = text; cvRender(v);
  if (E.fresh) cvCommit(v, E.edge ? 'Scheda nuova, collegata' : 'Scheda di testo nuova'); else if (text !== E.was) cvCommit(v, 'Testo della scheda');
}

/* ——— il disegno di Excalidraw si apre dentro la sua scheda, sulla lavagna ——— */
function cvExOpen(v, k) {
  const n = v.by.get(k), fid = n && n.type === 'file' ? cvFileId(n.file) : null;
  if (!fid || !exIs(fid) || !cvCanEdit(v)) return;
  if (v.edit) cvEditDone(v);
  if (v.ex) cvExClose(v, true);
  v.sel = new Set([k]);
  const b = cvBox(n), bar = 46, z = clamp(Math.min((v.cw - 96) / b.w, (v.ch - 96 - bar) / b.h, 1.6), 0.45, 1.6);
  cvCam(v, z, v.cw / 2 - (b.x + b.w / 2) * z, (v.ch + bar) / 2 - (b.y + b.h / 2) * z, true);
  const ex = exvMake(v.p, fid, true); ex.close = () => cvExClose(v);
  ex.el.classList.add('lv-exlive');
  /* la testata dice lo stesso nome della scheda (il titolo della nota, senza «.excalidraw») */
  const nm = $('.exv-name', ex.el); if (nm) nm.textContent = cvNodeName(n);
  v.ex = { nid: k, fid, ex };
  v.live.replaceChildren(ex.el); v.live.hidden = false; v.el.dataset.live = '';
  cvRender(v); cvExPlace(v); exvOn(ex); enter(ex.el, 4);
}
function cvExPlace(v) {
  const L = v.ex; if (!L) return; const n = v.by.get(L.nid); if (!n) { cvExClose(v, true); return; }
  const b = cvBox(n), bar = 44, x = b.x * v.z + v.ox, y = b.y * v.z + v.oy - bar, w = Math.max(b.w * v.z, 300), h = Math.max(b.h * v.z + bar, 220);
  Object.assign(L.ex.el.style, { left: `${x - (w - b.w * v.z) / 2}px`, top: `${y}px`, width: `${w}px`, height: `${h}px` });
}
function cvExClose(v, quiet) {
  const L = v.ex; if (!L) return;
  const had = L.ex.el.contains(document.activeElement);
  v.ex = null; exvOff(L.ex); L.ex.el.remove(); v.live.hidden = true; delete v.el.dataset.live;
  cvRender(v);
  if (!quiet && had) v.stage.focus({ preventScroll: true });
}

/* ——— la barretta sopra ciò che è scelto: colore, inquadra, il gesto della scheda, togli ——— */
function cvSbDraw(v) {
  const S = cvSelNodes(v), E = cvSelEdges(v), show = v.on && cvCanEdit(v) && !v.edit && !v.ex && S.length + E.length > 0 && !(v.drag && v.drag.moved);
  v.sb.hidden = !show; if (!show) return;
  const one = S.length === 1 && !E.length ? S[0] : null, oneE = E.length === 1 && !S.length ? E[0] : null;
  const fid = one && one.type === 'file' ? cvFileId(one.file) : null, cur = (one || oneE || {}).color;
  const b = (k, i, t, x = '') => `<button type="button" class="gb" data-lv-sb="${k}" aria-label="${esc(t)}" data-tip="${esc(t)}"${x}>${ic(i)}</button>`;
  const ctx = one ? (one.type === 'text' ? b('edit', 'pencil', 'Modifica il testo|Invio') : one.type === 'group' ? b('edit', 'pencil', 'Rinomina il gruppo|Invio') : fid && exIs(fid) ? b('draw', 'pencil', 'Disegna qui|Invio') : fid ? b('beside', 'split', 'Apri accanto|Invio') : '') : oneE ? b('edit', 'pencil', 'Etichetta collegamento|Invio') : '';
  v.sb.innerHTML = `<button type="button" class="gb lv-sw-b" data-lv-sb="color" aria-haspopup="menu" aria-label="Colore: ${esc(cvColorName(cur))}" data-tip="Colore"${cvColAttr(cur)}><i class="lv-sw-dot"></i></button>`
    + (oneE ? b('ends', 'arrow-up-right', 'Punte del collegamento', ' aria-haspopup="menu"') : '') + ctx + b('frame', 'target', 'Inquadra la selezione|Maiusc 2')
    + `<i class="gsep"></i>${b('del', 'trash', one && one.type === 'file' ? 'Togli dalla lavagna|Canc' : 'Elimina la selezione|Canc')}`;
  cvSbPlace(v);
}
function cvSbPlace(v) {
  if (v.sb.hidden) return;
  const S = cvSelNodes(v), E = cvSelEdges(v); let B = cvBounds(S);
  if (!B && E.length) { const pts = E.map((e) => { const a = v.by.get(String(e.fromNode)), b = v.by.get(String(e.toNode)); return a && b ? cvGeom(cvBox(a), e.fromSide, cvBox(b), e.toSide).mid : null; }).filter(Boolean); if (pts.length) B = { x: Math.min(...pts.map((p) => p[0])), y: Math.min(...pts.map((p) => p[1])), w: 0, h: 0 }; }
  if (!B) { v.sb.hidden = true; return; }
  const w = v.sb.offsetWidth, h = v.sb.offsetHeight, cx = (B.x + B.w / 2) * v.z + v.ox, top = B.y * v.z + v.oy, bottom = (B.y + B.h) * v.z + v.oy;
  const y = top - h - 14 > 6 ? top - h - 14 : bottom + 14 + h < v.ch - 6 ? bottom + 14 : 8;
  v.sb.style.left = `${clamp(cx - w / 2, 8, Math.max(8, v.cw - w - 8))}px`; v.sb.style.top = `${clamp(y, 8, Math.max(8, v.ch - h - 8)) + v.stage.offsetTop}px`;
}
function cvColorMenu(v, anchor, at) {
  const S = [...cvSelNodes(v), ...cvSelEdges(v)], cur = S.length === 1 ? S[0].color : undefined;
  openMenu(anchor, () => [{ h: 'Colore' }, { t: 'Nessun colore', gl: '<i class="lv-sw-dot"></i>', check: !cur, run: () => cvColor(v, null) }, ...CV_COLORS.map(([c, t]) => ({ t, gl: `<i class="lv-sw-dot"${cvColAttr(c)}></i>`, check: String(cur) === c, run: () => cvColor(v, c) }))],
    { label: 'Colore', keyboard: true, at });
}
function cvEndsMenu(v, anchor, at) {
  const E = cvSelEdges(v), e = E[0] || {}, cur = e.fromEnd === 'arrow' && e.toEnd !== 'none' ? 'both' : e.toEnd === 'none' && e.fromEnd !== 'arrow' ? 'none' : 'one';
  openMenu(anchor, () => [{ h: 'Punte' }, { t: 'Alla fine', check: cur === 'one', run: () => cvEnds(v, 'one') }, { t: 'A tutti e due i capi', check: cur === 'both', run: () => cvEnds(v, 'both') }, { t: 'Nessuna punta', check: cur === 'none', run: () => cvEnds(v, 'none') }], { label: 'Punte del collegamento', keyboard: true, at });
}
function cvZoomMenu(v, anchor, kb) {
  const st = cvStyle();
  openMenu(anchor, () => [{ h: 'Zoom' }, { t: 'Mostra tutta la lavagna', i: 'fit', hint: 'Maiusc 1', run: () => cvFit(v, true) }, { t: 'Inquadra la selezione', i: 'target', hint: 'Maiusc 2', off: !cvSelNodes(v).length, run: () => cvFrameSel(v, true) },
    { t: 'Zoom al 100%', i: 'search', hint: 'Maiusc 0', run: () => cvZoomAt(v, 1, v.cw / 2, v.ch / 2, true) }, '-', { h: 'Stile delle schede' },
    { t: 'Fub', check: st === 'fub', run: () => setPut('canvas.style', 'fub') }, { t: 'A mano', d: 'Bordi e frecce tremano un po\', come in Excalidraw', check: st === 'mano', run: () => setPut('canvas.style', 'mano') }], { label: 'Zoom e stile', keyboard: kb });
}
function cvCtxMenu(v, e) {
  const t = e.target, card = t.closest('[data-lv-n]'), edge = t.closest('[data-lv-e]'), at = { x: e.clientX, y: e.clientY }, w = cvToWorld(v, e.clientX, e.clientY), ed = cvCanEdit(v);
  const k = card ? card.dataset.lvN : edge ? edge.dataset.lvE : null;
  if (k && !v.sel.has(k)) cvSel(v, [k]);
  if (!k) {
    openMenu(null, () => [{ h: 'Lavagna' }, { t: 'Aggiungi testo', i: 'sticky', off: !ed, run: () => cvAddText(v, w) }, { t: 'Aggiungi file', i: 'page', off: !ed, run: () => cvFileMenu(v, null, w) },
      { t: 'Aggiungi pagina web', i: 'link', off: !ed, run: () => cvAddLink(v, w) }, { t: 'Aggiungi gruppo', i: 'box-add', off: !ed, run: () => cvAddGroup(v, w) }, { t: 'Disegno nuovo', i: 'pencil', off: !ed, run: () => cvAddDrawing(v, w) },
      '-', { t: 'Mostra tutta la lavagna', i: 'fit', hint: 'Maiusc 1', run: () => cvFit(v, true) }], { label: 'Lavagna', at });
    return;
  }
  const n = v.by.get(k), fid = n && n.type === 'file' ? cvFileId(n.file) : null, many = v.sel.size > 1;
  const items = [{ h: many ? `${v.sel.size} scelte` : n ? cvNodeName(n) : 'Collegamento' }];
  if (!many && n) {
    if (n.type === 'text') items.push({ t: 'Modifica il testo', i: 'pencil', off: !ed, run: () => cvEditOpen(v, k) });
    if (fid && exIs(fid)) items.push({ t: 'Disegna qui', i: 'pencil', off: !ed, run: () => cvExOpen(v, k) });
    if (fid) items.push({ t: 'Apri', i: 'page', run: () => cvOpenNode(v, k) }, { t: 'Apri accanto', i: 'split', run: () => cvOpenNode(v, k, true) });
    if (n.type === 'link') items.push({ t: 'Apri nel browser', i: 'link', run: () => cvOpenNode(v, k) });
    if (n.type === 'group') items.push({ t: 'Rinomina il gruppo', i: 'pencil', off: !ed, run: () => cvRename(v, k) });
  }
  if (!many && !n) items.push({ t: 'Etichetta collegamento', i: 'pencil', off: !ed, run: () => cvRename(v, k) }, { t: 'Punte…', i: 'arrow-up-right', off: !ed, run: () => cvEndsMenu(v, null, at) });
  items.push({ t: 'Colore…', i: 'drop', off: !ed, run: () => cvColorMenu(v, null, at) });
  if (cvSelNodes(v).length) items.push({ t: 'Inquadra la selezione', i: 'target', hint: 'Maiusc 2', run: () => cvFrameSel(v, true) }, { t: 'Duplica la selezione', i: 'layers', hint: 'Ctrl D', off: !ed, run: () => cvDuplicate(v) });
  if (cvSelNodes(v).length > 1) items.push({ t: 'Raccogli in un gruppo', i: 'box-add', off: !ed, run: () => cvAddGroup(v) });
  items.push('-', { t: !many && n && n.type === 'file' ? 'Togli dalla lavagna' : 'Elimina la selezione', i: 'trash', hint: 'Canc', danger: true, off: !ed, run: () => cvRemove(v, [...v.sel]) });
  openMenu(null, () => items, { label: 'La selezione', at });
}

/* ——— gli strumenti, i tasti e i gesti ——— */
function cvTool(v, k) {
  if (!CV_TOOLS[k]) return; v.tool = k; v.el.dataset.tool = k; cvkPaint(v);
}
/* ——— l'astuccio: la maniglia, Annulla e Ripeti, gli strumenti, le aggiunte (strette in «+» quando non ci stanno) ——— */
function cvkMake(v) {
  const el = document.createElement('div'); el.className = 'pdk lvk'; el.hidden = true; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Strumenti della lavagna'); el.dataset.side = PDF_HAND.side;
  const b = (k, cls = '', x = '') => `<button type="button" class="pdk-b${cls}" data-lvk="${k}"${x}></button>`;
  el.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta l'astuccio" aria-haspopup="dialog" data-tip="Sposta l'astuccio"></button>`
    + `<span class="pdk-g pdk-hist">${b('undo')}${b('redo')}</span><i class="pdk-sep pdk-hist"></i>`
    + `<span class="pdk-g">${b('select')}${b('hand')}</span><i class="pdk-sep"></i><span class="pdk-g">${b('text')}${b('link')}</span><i class="pdk-sep"></i>`
    + `<span class="pdk-g">${['file', 'link', 'group', 'draw'].map((k) => b(`+${k}`, ' lvk-add', k === 'file' ? ' aria-haspopup="menu"' : '')).join('')}${b('+menu', ' lvk-all', ' aria-haspopup="menu"')}</span>`;
  return el;
}
function cvkPaint(v) {
  if (!v.dock) return;
  const H = cvH(v.id), ed = cvCanEdit(v);
  v.dock.dataset.side = PDF_HAND.side; v.dock.dataset.tipside = pdkAside();
  for (const b of $$('[data-lvk]', v.dock)) {
    const k = b.dataset.lvk; let i, tip, on = null, off = false;
    if (k === 'undo' || k === 'redo') { i = k; tip = k === 'undo' ? 'Annulla|Ctrl Z' : 'Ripeti|Ctrl Maiusc Z'; off = !(k === 'undo' ? H.undo : H.redo).length; }
    else if (k[0] === '+') { [i, tip] = CV_ADDS[k.slice(1)]; off = !ed; }
    else { const T = CV_TOOLS[k]; i = T[0]; tip = `${T[1]}|${T[3]}`; on = v.tool === k; off = !ed && (k === 'text' || k === 'link'); b.setAttribute('aria-keyshortcuts', T[3]); }
    if (b.dataset.i !== i) { b.dataset.i = i; b.innerHTML = ic(i, 20); }
    b.dataset.tip = tip; b.setAttribute('aria-label', tip.split('|')[0]);
    if (on !== null) b.setAttribute('aria-pressed', String(on)); b.disabled = off;
  }
  if (typeof fbAttachCanvas === 'function') fbAttachCanvas(v).sync();
  else if (typeof podSync === 'function') podSync(v, podSpecCanvas(v));
}
function cvkClick(v, e) {
  const grip = e.target.closest('.pdk-grip');
  if (grip) { if (v.dragged) { v.dragged = false; return; } pdkPop(v, grip, 'side', e.detail === 0); return; }
  const b = e.target.closest('[data-lvk]'); if (!b || b.disabled) return;
  const k = b.dataset.lvk, kb = e.detail === 0; pdkPopOff(v);
  if (k === 'undo' || k === 'redo') { cvUndo(v, k === 'redo'); return; }
  if (k[0] === '+') { cvAdd(v, k.slice(1), b, undefined, kb); return; }
  /* dalla tastiera Testo mette subito una scheda al centro: senza puntatore non c'è un punto dove fare clic */
  if (k === 'text' && kb) { cvAddText(v); return; }
  cvTool(v, k); v.stage.focus({ preventScroll: true });
}
function cvHit(v, cx, cy, skip) {
  let group = null;
  for (const el of document.elementsFromPoint(cx, cy)) {
    if (!v.world.contains(el)) continue; const c = el.closest('[data-lv-n]'); if (!c || c.dataset.lvN === skip) continue;
    if (c.dataset.k !== 'group') return c.dataset.lvN; if (!group) group = c.dataset.lvN;
  }
  return group;
}
function cvInside(v, g) { const G = cvBox(g); return [...v.by.values()].filter((n) => n !== g && (() => { const b = cvBox(n); return b.x >= G.x - 1 && b.y >= G.y - 1 && b.x + b.w <= G.x + G.w + 1 && b.y + b.h <= G.y + G.h + 1; })()); }
function cvDown(v, e) {
  if (e.button === 2) return;
  const t = e.target; if (t.closest('.pdk, .pdk-pop')) return;
  if (v.ex) { cvExClose(v, true); }
  if (v.edit && !t.closest('.lv-ta')) cvEditDone(v);
  v.stage.focus({ preventScroll: true });
  const st = { sx: e.clientX, sy: e.clientY, moved: false, pid: e.pointerId };
  const pan = () => { Object.assign(st, { kind: 'pan', ox0: v.ox, oy0: v.oy }); v.el.dataset.panning = ''; };
  /* i collegamenti e i pulsanti dentro le schede restano cliccabili (col tasto centrale o lo spazio si sposta lo stesso) */
  if (e.button !== 1 && !v.space && t.closest('a.lnk, a.lv-go, .ob-miss, [data-lv-draw], [data-lv-open]')) return;
  if (e.button === 1 || v.tool === 'hand' || v.space || !cvCanEdit(v)) pan();
  else {
    const port = t.closest('[data-lv-side]'), rs = t.closest('[data-lv-rs]'), card = t.closest('[data-lv-n]'), edge = t.closest('[data-lv-e]'), k = card && card.dataset.lvN;
    if (port && card) Object.assign(st, { kind: 'link', from: k, side: port.dataset.lvSide, to: null, toSide: null, wx: 0, wy: 0 });
    else if (rs && card) { const n = v.by.get(k); Object.assign(st, { kind: 'size', n, w0: cvBox(n).w, h0: cvBox(n).h }); cvSel(v, [k]); }
    else if (card && v.tool === 'link') Object.assign(st, { kind: 'link', from: k, side: null, to: null, toSide: null, wx: 0, wy: 0 });
    else if (card) {
      if (e.shiftKey) { const s = new Set(v.sel); if (s.has(k)) s.delete(k); else s.add(k); cvSel(v, [...s]); if (!s.has(k)) return; }
      else if (!v.sel.has(k)) cvSel(v, [k]); else st.only = k;
      const move = new Set(cvSelNodes(v)); for (const n of [...move]) if (n.type === 'group') for (const m of cvInside(v, n)) move.add(m);
      Object.assign(st, { kind: 'move', lead: v.by.get(k), items: [...move].map((n) => ({ n, x0: Number(n.x) || 0, y0: Number(n.y) || 0 })) });
    } else if (edge) { const k2 = edge.dataset.lvE; if (e.shiftKey) { const s = new Set(v.sel); if (s.has(k2)) s.delete(k2); else s.add(k2); cvSel(v, [...s]); } else cvSel(v, [k2]); return; }
    else if (v.tool === 'text') Object.assign(st, { kind: 'place' });
    else Object.assign(st, { kind: 'band', base: e.shiftKey ? new Set(v.sel) : new Set(), w0: cvToWorld(v, e.clientX, e.clientY) });
  }
  /* il puntatore si cattura solo quando la mano si muove: un clic fermo resta sulla scheda (doppio clic compreso) */
  v.drag = st; e.preventDefault();
}
function cvMove(v, e) {
  const st = v.drag; if (!st || e.pointerId !== st.pid) return;
  const dx = e.clientX - st.sx, dy = e.clientY - st.sy;
  if (!st.moved) {
    if (Math.hypot(dx, dy) < 3) return; st.moved = true;
    try { v.stage.setPointerCapture(st.pid); } catch { /* il puntatore è già andato */ }
    if (st.kind === 'move' || st.kind === 'size' || st.kind === 'link') { v.sb.hidden = true; v.el.dataset.dragging = ''; }
  }
  if (st.kind === 'pan') { cvCam(v, v.z, st.ox0 + dx, st.oy0 + dy, false); return; }
  if (st.kind === 'move') {
    const lx = st.items.find((i) => i.n === st.lead) || st.items[0], free = e.altKey;
    const nx = free ? lx.x0 + dx / v.z : cvSnap(lx.x0 + dx / v.z), ny = free ? lx.y0 + dy / v.z : cvSnap(lx.y0 + dy / v.z), ddx = nx - lx.x0, ddy = ny - lx.y0;
    for (const i of st.items) { i.n.x = Math.round(i.x0 + ddx); i.n.y = Math.round(i.y0 + ddy); }
    cvPlaceCards(v, st.items.map((i) => i.n)); return;
  }
  if (st.kind === 'size') {
    const s = (x) => (e.altKey ? Math.round(x) : Math.round(x / 10) * 10);
    st.n.width = Math.max(60, s(st.w0 + dx / v.z)); st.n.height = Math.max(40, s(st.h0 + dy / v.z));
    cvPlaceCards(v, [st.n]); return;
  }
  if (st.kind === 'link') {
    [st.wx, st.wy] = cvToWorld(v, e.clientX, e.clientY);
    const to = cvHit(v, e.clientX, e.clientY, st.from);
    if (to !== st.to) { const o = st.to && $(`[data-lv-n="${CSS.escape(st.to)}"]`, v.world); if (o) o.classList.remove('is-target'); st.to = to; const n = to && $(`[data-lv-n="${CSS.escape(to)}"]`, v.world); if (n) n.classList.add('is-target'); }
    const port = e.target.closest && e.target.closest('[data-lv-side]');
    st.toSide = to ? (port && port.closest('[data-lv-n]').dataset.lvN === to ? port.dataset.lvSide : cvFacing(cvBox(v.by.get(to)), [st.wx, st.wy])) : null;
    v.edges.innerHTML = cvEdgesHTML(v); return;
  }
  if (st.kind === 'band') {
    const w1 = cvToWorld(v, e.clientX, e.clientY), R = { x: Math.min(st.w0[0], w1[0]), y: Math.min(st.w0[1], w1[1]), w: Math.abs(w1[0] - st.w0[0]), h: Math.abs(w1[1] - st.w0[1]) };
    const ids = new Set(st.base);
    for (const n of v.by.values()) {
      const b = cvBox(n), hit = n.type === 'group' ? b.x >= R.x && b.y >= R.y && b.x + b.w <= R.x + R.w && b.y + b.h <= R.y + R.h : b.x < R.x + R.w && b.x + b.w > R.x && b.y < R.y + R.h && b.y + b.h > R.y;
      if (hit) ids.add(String(n.id));
    }
    cvSel(v, [...ids], { quiet: true });
    v.ov.innerHTML = `<rect class="lv-band" x="${R.x * v.z + v.ox}" y="${R.y * v.z + v.oy}" width="${R.w * v.z}" height="${R.h * v.z}"/>`;
  }
}
function cvUp(v, e, cancel) {
  const st = v.drag; if (!st || (e && e.pointerId !== st.pid)) return;
  v.drag = null; delete v.el.dataset.panning; delete v.el.dataset.dragging; v.ov.innerHTML = '';
  try { v.stage.releasePointerCapture(st.pid); } catch { /* già rilasciato */ }
  if (st.kind === 'move') {
    if (cancel && st.moved) { for (const i of st.items) { i.n.x = i.x0; i.n.y = i.y0; } cvRender(v); return; }
    if (st.moved) { cvRender(v); cvCommit(v, st.items.length === 1 ? 'Spostata la scheda' : 'Spostate le schede'); }
    else if (st.only) cvSel(v, [st.only]);
    if (v.dirty) cvRender(v); cvSbDraw(v); return;
  }
  if (st.kind === 'size') { if (cancel && st.moved) { st.n.width = st.w0; st.n.height = st.h0; } cvRender(v); if (st.moved && !cancel) cvCommit(v, 'Ridimensionata la scheda'); return; }
  if (st.kind === 'link') {
    const o = st.to && $(`[data-lv-n="${CSS.escape(st.to)}"]`, v.world); if (o) o.classList.remove('is-target');
    if (cancel || !st.moved) { v.edges.innerHTML = cvEdgesHTML(v); if (v.dirty) cvRender(v); return; }
    const a = v.by.get(st.from);
    if (st.to) {
      const fs = st.side || cvFacing(cvBox(a), cvMid(cvBox(v.by.get(st.to))));
      const ed = { id: cvNewId(v), fromNode: st.from, fromSide: fs, toNode: st.to, toSide: st.toSide || cvFacing(cvBox(v.by.get(st.to)), cvMid(cvBox(a))) };
      v.doc.edges.push(ed); v.eby.set(ed.id, ed); v.sel = new Set([ed.id]); cvRender(v); cvCommit(v, 'Collegamento nuovo');
    } else {
      /* lasciato nel vuoto: nasce lì una scheda di testo, già collegata, e ci si scrive */
      const fs = st.side || cvFacing(cvBox(a), [st.wx, st.wy]), toSide = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' }[fs];
      const off = { top: [0, -70], bottom: [0, 70], left: [-130, 0], right: [130, 0] }[toSide === 'top' ? 'bottom' : toSide === 'bottom' ? 'top' : toSide === 'left' ? 'right' : 'left'];
      cvAddText(v, [st.wx + off[0], st.wy + off[1]], { nid: st.from, side: fs, toSide });
    }
    return;
  }
  if (st.kind === 'place') { if (!cancel && !st.moved) { cvAddText(v, cvToWorld(v, e.clientX, e.clientY)); cvTool(v, 'select'); } return; }
  if (st.kind === 'band') { if (!st.moved && !cancel) cvSel(v, [...st.base]); cvSide(); }
}
function cvDbl(v, e) {
  const t = e.target; if (t.closest('.lv-ta, a, button, .pdk, .pdk-pop, .lv-msg')) return;
  const card = t.closest('[data-lv-n]'), edge = t.closest('[data-lv-e]'), w = cvToWorld(v, e.clientX, e.clientY);
  if (edge && !card) { cvRename(v, edge.dataset.lvE); return; }
  if (!card) { if (cvCanEdit(v) && v.tool !== 'hand') cvAddText(v, w); return; }
  const k = card.dataset.lvN, n = v.by.get(k); if (!n) return;
  if (n.type === 'text') cvEditOpen(v, k);
  else if (n.type === 'group') cvRename(v, k);
  else if (n.type === 'file') { const fid = cvFileId(n.file); if (fid && exIs(fid) && cvCanEdit(v)) cvExOpen(v, k); else if (fid) cvOpenNode(v, k, true); }
}
function cvKey(v, e) {
  if (e.target.closest(CV_OWN) || e.target === v.pre) return;
  const mod = e.ctrlKey || e.metaKey, k = e.key, low = k.toLowerCase(), stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (k === 'Escape') {
    if (v.pop) { stop(); pdkPopOff(v); return; }
    if (v.drag) { stop(); cvUp(v, null, true); return; }
    if (v.sel.size) { stop(); cvSel(v, []); return; }
    if (v.tool !== 'select') { stop(); cvTool(v, 'select'); return; }
    return;
  }
  if (k === ' ') { stop(); if (!v.space) { v.space = true; v.el.dataset.space = ''; } return; }
  if (e.shiftKey && !mod && (e.code === 'Digit1' || e.code === 'Digit2' || e.code === 'Digit0')) { stop(); if (e.code === 'Digit1') cvFit(v, true); else if (e.code === 'Digit2') cvFrameSel(v, true); else cvZoomAt(v, 1, v.cw / 2, v.ch / 2, true); return; }
  if (mod && (k === '+' || k === '=' || k === '-')) { stop(); cvZoomAt(v, v.z * (k === '-' ? 1 / 1.25 : 1.25), v.cw / 2, v.ch / 2, true); return; }
  if (mod && !e.altKey && (low === 'z' || low === 'y')) { stop(); cvUndo(v, low === 'y' || e.shiftKey); return; }
  if (v.mode !== 'modifica') { if (k.startsWith('Arrow')) { stop(); const d = e.shiftKey ? 160 : 48; cvCam(v, v.z, v.ox - (k === 'ArrowRight' ? d : k === 'ArrowLeft' ? -d : 0), v.oy - (k === 'ArrowDown' ? d : k === 'ArrowUp' ? -d : 0), false); } return; }
  if (mod && low === 'a') { stop(); cvSel(v, [...v.by.keys()]); return; }
  if (mod && low === 'd') { stop(); if (cvCanEdit(v)) cvDuplicate(v); return; }
  if (!mod && !e.altKey && CV_KEY[low] && !e.shiftKey) { stop(); cvTool(v, CV_KEY[low]); return; }
  if (!cvCanEdit(v)) return;
  if ((k === 'Delete' || k === 'Backspace') && v.sel.size) { stop(); cvRemove(v, [...v.sel]); return; }
  if (k === 'Enter' && v.sel.size === 1) {
    stop(); const id = [...v.sel][0], n = v.by.get(id);
    if (!n) cvRename(v, id); else if (n.type === 'file') { const fid = cvFileId(n.file); if (fid && exIs(fid)) cvExOpen(v, id); else cvOpenNode(v, id, true); } else cvOpenNode(v, id);
    return;
  }
  if (k.startsWith('Arrow')) {
    stop(); const S = cvSelNodes(v), d = e.shiftKey ? 1 : 10, dx = k === 'ArrowRight' ? d : k === 'ArrowLeft' ? -d : 0, dy = k === 'ArrowDown' ? d : k === 'ArrowUp' ? -d : 0;
    if (!S.length) { cvCam(v, v.z, v.ox - dx * 4.8, v.oy - dy * 4.8, false); return; }
    const move = new Set(S); for (const n of S) if (n.type === 'group') for (const m of cvInside(v, n)) move.add(m);
    for (const n of move) { n.x = (Number(n.x) || 0) + dx; n.y = (Number(n.y) || 0) + dy; }
    cvPlaceCards(v, [...move]); cvCommit(v, move.size === 1 ? 'Spostata la scheda' : 'Spostate le schede', { merge: true });
  }
}
function cvWire(v) {
  v.bar.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    const c = b.dataset.lvCam;
    if (c === 'menu') cvZoomMenu(v, b, e.detail === 0); else if (c === 'fit') cvFit(v, true); else if (c) cvZoomAt(v, v.z * (c === 'in' ? 1.25 : 1 / 1.25), v.cw / 2, v.ch / 2, true);
  });
  v.sb.addEventListener('click', (e) => {
    const b = e.target.closest('[data-lv-sb]'); if (!b) return; const k = b.dataset.lvSb, one = [...v.sel][0];
    if (k === 'color') cvColorMenu(v, b); else if (k === 'ends') cvEndsMenu(v, b); else if (k === 'frame') cvFrameSel(v, true); else if (k === 'del') cvRemove(v, [...v.sel]);
    else if (k === 'edit') { if (v.by.get(one) && v.by.get(one).type === 'text') cvEditOpen(v, one); else cvRename(v, one); }
    else if (k === 'draw') cvExOpen(v, one); else if (k === 'beside') cvOpenNode(v, one, true);
  });
  v.dock.addEventListener('click', (e) => cvkClick(v, e));
  v.dock.addEventListener('pointerdown', (e) => pdkGrip(v, e));
  v.el.addEventListener('pointerdown', (e) => { if (v.pop && !v.pop.contains(e.target) && !(v.popBy && v.popBy.contains(e.target))) pdkPopOff(v); }, true);
  v.stage.addEventListener('pointerdown', (e) => cvDown(v, e));
  v.stage.addEventListener('pointermove', (e) => cvMove(v, e));
  v.stage.addEventListener('pointerup', (e) => cvUp(v, e));
  v.stage.addEventListener('pointercancel', (e) => cvUp(v, e, true));
  v.stage.addEventListener('lostpointercapture', (e) => { if (v.drag && v.drag.pid === e.pointerId) cvUp(v, e); });
  v.stage.addEventListener('dblclick', (e) => cvDbl(v, e));
  v.stage.addEventListener('contextmenu', (e) => { if (e.target.closest('.lv-ta')) return; e.preventDefault(); if (!e.target.closest('.pdk, .pdk-pop')) cvCtxMenu(v, e); });
  v.stage.addEventListener('click', (e) => {
    const t = e.target, card = t.closest('[data-lv-n]'); let el;
    if ((el = t.closest('a.lnk[data-go]'))) { e.preventDefault(); if (e.ctrlKey || e.metaKey) openBeside(el.dataset.go, v.p); else show(el.dataset.go, { pane: v.p }); return; }
    if (t.closest('[data-lv-draw]') && card) { cvExOpen(v, card.dataset.lvN); return; }
    if (t.closest('[data-lv-open]') && card) { cvOpenNode(v, card.dataset.lvN, e.ctrlKey || e.metaKey); }
  });
  v.stage.addEventListener('wheel', (e) => {
    if (e.target.closest('.lv-ta')) return;
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.ch : 1, r = v.stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) { const dy = clamp(e.deltaY * k, -240, 240); cvZoomAt(v, v.z * Math.exp(-dy * 0.0022), e.clientX - r.left, e.clientY - r.top, false); return; }
    const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY * k;
    cvCam(v, v.z, v.ox - dx, v.oy - dy, false);
  }, { passive: false });
  v.stage.addEventListener('keydown', (e) => cvKey(v, e));
  v.stage.addEventListener('keyup', (e) => { if (e.key === ' ' && v.space) { v.space = false; delete v.el.dataset.space; } });
  v.stage.addEventListener('focus', () => { if (FOCUS === v.p) setHints(v.p); });
  v.pre.addEventListener('input', () => { clearTimeout(v.srcT); v.srcT = setTimeout(() => cvSrcCommit(v), 500); });
  v.pre.addEventListener('blur', () => { if (v.srcT) { clearTimeout(v.srcT); cvSrcCommit(v); } });
  v.pre.addEventListener('keydown', (e) => { if (e.key === 'Tab') { e.preventDefault(); document.execCommand('insertText', false, '\t'); } });
}

/* ——— il Sorgente: il file com'è; ciò che scrivi è il file (se non si legge, la lavagna aspetta) ——— */
function cvSrcSync(v) { if (v.mode !== 'sorgente' || document.activeElement === v.pre) return; v.pre.textContent = N[v.id].md ?? ''; }
function cvSrcCommit(v) {
  v.srcT = 0; const s = v.pre.textContent, b = N[v.id].md ?? ''; if (s === b) return;
  const H = cvH(v.id), top = H.undo[H.undo.length - 1];
  if (top && top.label === 'Sorgente' && Date.now() - top.t < 4000) { top.a = s; top.t = Date.now(); } else H.undo.push({ label: 'Sorgente', b, a: s, t: Date.now() });
  H.redo.length = 0;
  N[v.id].md = s; obChanged(v.id, { except: v.p, note: 'Sorgente' }); savedPulse(v.p);
  cvLoad(v); cvRender(v); setWords(v.p); cvkPaint(v);
  if (!v.ok) cvSay(v, 'Il JSON non si legge ancora: la lavagna aspetta');
}

/* ——— il pannello: montare, smontare, cambiare modo ——— */
function cvOn(v) {
  if (v.on) return; v.on = true; cvLive.add(v); v.style = cvStyle(); v.el.dataset.style = v.style; v.dock.hidden = true;
  cvLoad(v); v.roObs.observe(v.stage); cvRender(v); cvSrcSync(v); cvApplyMode(v);
  requestAnimationFrame(() => { if (!v.on) return; cvSized(v); if (FOCUS === v.p && (!document.activeElement || document.activeElement === document.body)) (v.mode === 'sorgente' ? v.pre : v.stage).focus({ preventScroll: true }); });
}
function cvOff(v) {
  if (!v.on) return;
  if (v.edit) cvEditDone(v); if (v.ex) cvExClose(v, true); if (v.drag) cvUp(v, null, true);
  if (v.srcT) { clearTimeout(v.srcT); cvSrcCommit(v); }
  v.on = false; cvLive.delete(v); pdkPopOff(v); v.roObs.disconnect(); cancelAnimationFrame(v.camA);
}
function cvApplyMode(v) {
  v.el.dataset.mode = v.mode; const src = v.mode === 'sorgente', was = v.dock.hidden;
  v.src.hidden = !src; v.stage.hidden = src; v.what.hidden = src; v.dock.hidden = src;
  for (const b of $$('[data-lv-cam]', v.bar)) b.hidden = src;
  if (src) { pdkPopOff(v); if (v.edit) cvEditDone(v); if (v.ex) cvExClose(v, true); if (v._fb) v._fb.sync(); v.sb.hidden = true; cvSrcSync(v); } else { cvkPaint(v); if (was && !v.dock.hidden) pdkEnter(v); cvSbDraw(v); }
}
function cvMount(p, id) {
  let m = cvOf.get(p); if (!m) cvOf.set(p, (m = new Map()));
  let v = m.get(id); if (!v) m.set(id, (v = cvMake(p, id)));
  if (p.cv && p.cv !== v) cvOff(p.cv);
  const m0 = MODE[id] || 'modifica'; v.mode = m0;
  p.cv = v; cvOn(v); return v.el;
}
function cvLeave(p) { if (p.cv) { cvOff(p.cv); p.cv = null; } }
function cvDrop(p, id) {
  const m = cvOf.get(p); if (!m) return;
  for (const [k, v] of m) if (id === undefined || k === id) { cvOff(v); if (p.cv === v) p.cv = null; m.delete(k); }
}
function cvRefresh(p) {
  const v = p.cv; if (!v || !v.on) return;
  cvLoad(v); cvRender(v); cvSrcSync(v); if (v.ex) cvExPlace(v);
}
function cvMode(p, m) {
  const v = p.cv; if (!v) return; v.mode = m; cvApplyMode(v);
  requestAnimationFrame(() => { if (!v.on) return; cvSized(v); if (FOCUS === p) (m === 'sorgente' ? v.pre : v.stage).focus({ preventScroll: true }); });
}
const cvModeOf = (p) => (p.cv ? p.cv.mode : MODE[p.active] || 'modifica');
const cvScroller = (p) => (p.cv && p.cv.mode === 'sorgente' ? p.cv.src : null);
function cvWords(p) {
  const v = p.cv; if (!v) return '';
  if (!v.ok) return 'Il file non si legge';
  const S = cvSelNodes(v);
  if (S.length === 1) { const b = cvBox(S[0]); return `${cvWhatOf(S[0])[1]} · ${Math.round(b.w)} × ${Math.round(b.h)}`; }
  if (S.length > 1) return `${S.length} schede scelte`;
  const g = [...v.by.values()].filter((n) => n.type === 'group').length, c = v.by.size - g, e = v.eby.size;
  return [[c, 'scheda', 'schede'], [g, 'gruppo', 'gruppi'], [e, 'collegamento', 'collegamenti']].filter((x) => x[0]).map((x) => `${x[0]} ${x[0] === 1 ? x[1] : x[2]}`).join(' · ') || 'Lavagna vuota';
}
function cvHints(p) {
  if (cvModeOf(p) === 'sorgente') return 'Ciò che scrivi qui è il file: se il JSON non si legge, la lavagna aspetta · <kbd>Ctrl E</kbd> torna alle schede';
  return '<kbd>V</kbd> selezione · <kbd>H</kbd> mano · <kbd>T</kbd> testo · <kbd>C</kbd> collega · doppio clic scrive · <kbd>Maiusc 1</kbd> tutta · <kbd>Ctrl E</kbd> sorgente';
}

/* ——— la miniatura (nel selettore dei file) e il riquadro «Schede» della barra di destra ——— */
function cvThumb(id) {
  const x = cvParse(N[id] ? N[id].md : ''); if (!x.ok) return `<div class="lv-thumb lv-thumb-bad">${ic('warn', 18)}</div>`;
  const ns = x.doc.nodes.filter((n) => n && typeof n === 'object'), B = cvBounds(ns); if (!B) return '<div class="lv-thumb"></div>';
  const pad = Math.max(B.w, B.h) * 0.04;
  return `<svg class="lv-thumb" viewBox="${B.x - pad} ${B.y - pad} ${B.w + pad * 2} ${B.h + pad * 2}" preserveAspectRatio="xMidYMid meet" aria-hidden="true">`
    + ns.map((n) => { const b = cvBox(n); return `<rect x="${b.x}" y="${b.y}" width="${b.w}" height="${b.h}" rx="${Math.min(b.w, b.h) * 0.06}" class="lv-t-${n.type === 'group' ? 'g' : 'n'}"${cvColAttr(n.color)} vector-effect="non-scaling-stroke"/>`; }).join('') + '</svg>';
}
function cvBoxBody(name, p) {
  const v = p && p.cv;
  if (!v) return ['', vuoto(`${name}-0`, 'La lavagna non è aperta.', 'Aprila in un pannello: questo riquadro la segue.')];
  if (!v.ok) return ['', `<div class="svd-note svd-bad" data-k="${name}-note">${ic('code', 14)}<span>Il file non si legge: ${esc(v.why)}. Il sorgente lo mostra com'è.</span></div>`];
  const [g, c] = cvOrder(v), out = [], used = new Set();
  const row = (n, d) => { const w = cvWhatOf(n), k = String(n.id), sel = v.sel.has(k); used.add(k); return `<div class="tree-row svl" data-k="${name}-${esc(k)}" data-lv-pick="${esc(k)}" style="--d:${d}" tabindex="0" role="button" aria-label="${esc(`${w[1]}: ${cvNodeName(n)}${sel ? ', scelta' : ''}`)}"${sel ? ' data-sel' : ''}>${ic(w[0])}<span class="row-name">${esc(cvNodeName(n))}</span>${n.color ? `<i class="lv-sw-dot lv-row-dot"${cvColAttr(n.color)}></i>` : ''}</div>`; };
  const sorted = (L) => [...L].sort((a, b) => (Number(a.y) || 0) - (Number(b.y) || 0) || (Number(a.x) || 0) - (Number(b.x) || 0));
  for (const gr of sorted(g)) { out.push(row(gr, 0)); for (const n of sorted(cvInside(v, gr).filter((n) => n.type !== 'group'))) if (!used.has(String(n.id))) out.push(row(n, 1)); }
  for (const n of sorted(c)) if (!used.has(String(n.id))) out.push(row(n, 0));
  if (!out.length) return ['', vuoto(`${name}-0`, 'La lavagna è vuota.', 'Doppio clic sulla lavagna per scrivere una scheda.')];
  return [v.by.size, out.join('')];
}
/* un clic su una riga: la scheda si sceglie e la lavagna la inquadra */
function cvPick(k) {
  const v = FOCUS && FOCUS.cv; if (!v || !v.by.has(k)) return;
  cvSel(v, [k]); cvFrameSel(v, true); v.stage.focus({ preventScroll: true });
}
stackEl.addEventListener('click', (e) => { const r = e.target.closest && e.target.closest('[data-lv-pick]'); if (r) cvPick(r.dataset.lvPick); });
stackEl.addEventListener('keydown', (e) => { const r = e.target.closest && e.target.closest('[data-lv-pick]'); if (r && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); cvPick(r.dataset.lvPick); } });
SET_FX['canvas.style'] = () => { for (const p of PANES) if (p.cv) cvRender(p.cv); };
