/* ——— la vista del disegno (SVG) ———
   Il disegno si mostra ricostruendo il file, elemento per elemento, dall'albero che svg-doc.js ha letto: niente di ciò
   che il file contiene viene eseguito (script, gestori di eventi, HTML incorporato restano fuori, e lo si dice), e ciò
   che chiama l'esterno non si carica. Ogni vista ha la sua chiave (`sv1`, `sv2`…): id e regole di <style> del file si
   prefissano con quella, così due pannelli sullo stesso disegno non si pestano i piedi.

   La camera: `z` sono i pixel dello schermo per unità del disegno, (ox, oy) dove cade l'origine del viewBox nella
   scena. Il 100 % è la misura scritta nel file (width/height), `u` pixel per unità. Mentre la camera corre il disegno
   si scala con una trasformazione e si ridisegna alla misura giusta quando si ferma.

   La geometria di ciò che è scelto si calcola una volta, nello spazio della radice; la sovrapposizione (contorni,
   maniglie, riquadro di scelta) la riporta sullo schermo a ogni movimento della camera, senza toccare il disegno.

   I gesti e l'astuccio stanno in svg-tools.js, il sorgente in svg-src.js, i riquadri della barra destra in
   svg-side.js. I nomi cominciano per `svv` (la vista) e `svg` (ciò che la cornice chiama). */
const SVV = { MIN: 0.05, MAX: 32, PAD: 28, DOCK: 64 };
const SVV_STEPS = [5, 10, 25, 33, 50, 67, 75, 100, 125, 150, 200, 300, 400, 600, 800, 1200, 1600, 2400, 3200];
const SVV_PRESETS = [25, 50, 100, 200, 400];
const SVG_SKIP = new Set(['script', 'handler', 'listener', 'foreignObject', 'iframe', 'object', 'embed', 'audio', 'video', 'canvas']);
const SVG_QUIET = new Set(['title', 'desc', 'metadata']);
const SVG_TEXTY = new Set(['text', 'tspan', 'textPath']);
/* ciò che non si sceglie col clic: le definizioni e le parti che non si vedono da sole */
const SVG_NOPICK = new Set(['defs', 'style', 'title', 'desc', 'metadata', 'clipPath', 'mask', 'symbol', 'marker', 'pattern', 'linearGradient', 'radialGradient', 'filter']);
const SVG_WARN = {
  script: 'Il file contiene codice (script o gestori di eventi): qui non viene eseguito.',
  ext: 'Il file chiama risorse esterne (immagini, caratteri, fogli di stile): qui non si caricano.',
  alien: 'Il file contiene parti che non sono disegno (HTML, video): qui non si mostrano.',
};
const svvOf = new WeakMap(), svvLive = new Set();
let svgKeySeq = 0;
const svvK = (p) => p.join('.');
const svvP = (k) => (k === '' ? [] : k.split('.').map(Number));
const svvStarts = (p, q) => q.length <= p.length && q.every((x, i) => p[i] === x);
const svgLayerish = (n) => svgIsLayer(n) && svgA(n, 'inkscape:groupmode') === 'layer';
const svgLocked = (n) => svgA(n, 'sodipodi:insensitive') === 'true';
const svgLayers = (d) => svgEls(d.good && d.good.svg).map((n, i) => ({ n, p: [i] })).filter((x) => svgLayerish(x.n));

/* ——— dal file al disegno ——— */
function svgBuild(n, ctx, path) {
  const tag = n.tag;
  if (tag.includes(':')) return null;   /* sodipodi:namedview, inkscape:…: servono a chi ha scritto il file */
  if (SVG_SKIP.has(tag)) { ctx.warn.add(tag === 'script' || tag === 'handler' || tag === 'listener' ? 'script' : 'alien'); return null; }
  if (SVG_QUIET.has(tag)) return null;
  if (/^(set|animate\w*)$/.test(tag) && /^on|href$/i.test(svgA(n, 'attributeName') || '')) { ctx.warn.add('script'); return null; }
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, a] of n.attrs) {
    let val = a.v; const lk = k.toLowerCase();
    if (lk.startsWith('on')) { ctx.warn.add('script'); continue; }
    if (lk === 'xmlns' || lk.startsWith('xmlns:')) continue;
    if (lk === 'href' || lk === 'xlink:href') {
      if (tag === 'a') continue;   /* un collegamento nel disegno non porta fuori dal vault */
      const s = val.trim();
      if (s[0] === '#') val = `#${ctx.key}-${s.slice(1)}`;
      else if (!/^data:image\//i.test(s)) { ctx.warn.add('ext'); continue; }
    } else if (lk === 'style') val = svgSafeDecl(val, ctx);
    else if (lk === 'id') val = `${ctx.key}-${val}`;
    else if (/url\(/i.test(val)) {
      if (/url\(\s*['"]?\s*(?!#)/i.test(val)) { ctx.warn.add('ext'); continue; }
      val = val.replace(/url\(\s*(['"]?)\s*#/gi, `url($1#${ctx.key}-`);
    }
    try {
      if (k.startsWith('xlink:')) el.setAttributeNS(SVG_XLINK, k, val);
      else if (k.startsWith('xml:')) el.setAttributeNS('http://www.w3.org/XML/1998/namespace', k, val);
      else if (!k.includes(':')) el.setAttribute(k, val);
    } catch (e) { /* un nome che il browser rifiuta: si salta */ }
  }
  if (tag === 'style') el.textContent = svgScopeCss(svgText(n), ctx);
  else {
    let i = 0;
    for (const k of n.kids) {
      if (k.tag === '#text') { if (SVG_TEXTY.has(tag)) el.appendChild(document.createTextNode(k.v)); continue; }
      const c = svgBuild(k, ctx, [...path, i++]); if (c) el.appendChild(c);
    }
  }
  ctx.map.set(el, path); ctx.byPath.set(svvK(path), el);
  return el;
}
/* le parti di un foglio di stile: regole e blocchi, rispettando virgolette e graffe annidate */
function svgCssItems(s) {
  const out = []; let i = 0, a = 0;
  const skipQ = (j) => { const e = s.indexOf(s[j], j + 1); return e < 0 ? s.length : e + 1; };
  while (i < s.length) {
    const c = s[i];
    if (c === '"' || c === '\'') { i = skipQ(i); continue; }
    if (c === ';') { const pre = s.slice(a, i).trim(); if (pre) out.push({ pre, body: null }); a = ++i; continue; }
    if (c === '{') {
      let depth = 1, j = i + 1;
      while (j < s.length && depth) { const x = s[j]; if (x === '"' || x === '\'') { j = skipQ(j); continue; } if (x === '{') depth++; else if (x === '}') depth--; j++; }
      out.push({ pre: s.slice(a, i).trim(), body: s.slice(i + 1, depth ? j : j - 1) }); a = i = j; continue;
    }
    i++;
  }
  return out;
}
/* le dichiarazioni di una regola o di un attributo style: il `;` dentro parentesi e virgolette non divide (i data URI) */
function svgDeclSplit(s) {
  const out = []; let depth = 0, q = null, a = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) { if (c === q) q = null; } else if (c === '"' || c === '\'') q = c; else if (c === '(') depth++; else if (c === ')') depth = Math.max(0, depth - 1);
    else if (c === ';' && !depth) { out.push(s.slice(a, i)); a = i + 1; }
  }
  out.push(s.slice(a));
  return out.map((p) => p.trim()).filter((p) => p.includes(':'));
}
function svgSafeDecl(s, ctx) {
  return svgDeclSplit(String(s)).filter((p) => {
    const k = p.slice(0, p.indexOf(':')).trim().toLowerCase();
    if (k === 'behavior' || k === '-moz-binding') { ctx.warn.add('script'); return false; }
    if (/url\(\s*['"]?\s*(?!#|data:)/i.test(p)) { ctx.warn.add('ext'); return false; }
    return true;
  }).map((p) => p.replace(/url\(\s*(['"]?)\s*#/gi, `url($1#${ctx.key}-`)).join('; ');
}
/* le regole di <style> valgono solo dentro questo disegno; si ricorda quali proprietà impongono, perché un ritocco
   che le cambia va scritto dove vince (svgPropEdits) */
function svgScopeCss(css, ctx, deep) {
  if (!deep) css = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const scope = `[data-svd="${ctx.key}"]`, out = [];
  for (const { pre, body } of svgCssItems(css)) {
    if (pre[0] === '@') {
      const name = (/^@([\w-]+)/.exec(pre) || ['', ''])[1].toLowerCase();
      if (name === 'import') { ctx.warn.add('ext'); continue; }
      if (body === null) continue;
      if (name === 'media' || name === 'supports') out.push(`${pre} { ${svgScopeCss(body, ctx, true)} }`);
      else if (/keyframes$/.test(name)) out.push(`${pre} {${body}}`);
      else if (name === 'font-face') { if (/url\(\s*['"]?\s*(?!data:)/i.test(body)) ctx.warn.add('ext'); else out.push(`${pre} {${body}}`); }
      continue;
    }
    if (body === null) continue;
    const sel = pre.split(',').map((x) => x.trim()).filter(Boolean).map((x) => {
      x = x.replace(/#([\w-]+)/g, `#${ctx.key}-$1`);
      return /^(svg|:root)\b/i.test(x) ? x.replace(/^(svg|:root)/i, scope) : `${scope} ${x}`;
    }).join(', ');
    if (!sel) continue;
    const decl = svgSafeDecl(body, ctx), props = new Set();
    for (const p of svgDeclSplit(decl)) {
      const k = p.slice(0, p.indexOf(':')).trim().toLowerCase(); props.add(k);
      if (k === 'font') ['font-size', 'font-family', 'font-weight', 'font-style'].forEach((x) => props.add(x));
    }
    out.push(`${sel} { ${decl} }`); ctx.rules.push({ sel, props });
  }
  return out.join('\n');
}
const SVG_UNIT = { '': 1, px: 1, mm: 3.7795, cm: 37.795, in: 96, pt: 4 / 3, pc: 16 };
const svgLen = (s) => { const m = /^\s*([-+]?(?:\d*\.\d+|\d+\.?))\s*(px|mm|cm|in|pt|pc)?\s*$/i.exec(s || ''); return m ? +m[1] * SVG_UNIT[(m[2] || '').toLowerCase()] : 0; };
/* il disegno pronto da posare: la radice prende il viewBox (o lo ricava dalle misure) e perde le misure, che decide
   chi lo mostra */
function svgMakeEl(good, key) {
  const ctx = { key, map: new Map(), byPath: new Map(), rules: [], warn: new Set(), vb: [0, 0, 300, 150], u: 1 };
  const n = good.svg, el = svgBuild(n, ctx, []) || document.createElementNS(SVG_NS, 'svg');
  const vb = svgNums(svgA(n, 'viewBox')), w = svgLen(svgA(n, 'width')), h = svgLen(svgA(n, 'height'));
  ctx.vb = vb.length === 4 && vb[2] > 0 && vb[3] > 0 ? vb : [0, 0, w || 300, h || 150];
  ctx.u = w ? w / ctx.vb[2] : h ? h / ctx.vb[3] : 1;
  for (const k of ['width', 'height', 'x', 'y']) el.removeAttribute(k);
  el.setAttribute('viewBox', ctx.vb.join(' ')); el.setAttribute('data-svd', key);
  return { svg: el, ctx };
}
/* il disegno fermo, come markup: per le anteprime (scambiatore, Impostazioni). Si rifà solo se il file è cambiato */
const SVG_STATIC = new Map();
function svgStatic(id, cls) {
  const d = svgDoc(id), k = `${cls}|${id}`, m = SVG_STATIC.get(k);
  if (m && m.good === d.good) return m.html;
  if (!d.good) return '';
  const { svg } = svgMakeEl(d.good, `s-${cls}-${id}`.replace(/[^\w-]/g, ''));
  svg.setAttribute('class', cls); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const html = svg.outerHTML; SVG_STATIC.set(k, { good: d.good, html }); return html;
}
/* la miniatura dello scambiatore: il disegno fermo, sulla sua carta */
const svgThumb = (id) => `<div class="sw-svg"${svgPaperAttr()}>${svgStatic(id, 'sw-svg-d') || ic('layers', 26)}</div>`;

/* ——— la vista ——— */
function svvMake(p, id) {
  const d = svgDoc(id), el = document.createElement('div'), key = `sv${++svgKeySeq}`, mode = MODE[id] || 'visualizzazione';
  el.className = 'svv'; el.dataset.mode = mode;
  el.innerHTML = `<div class="gbar svv-bar" role="toolbar" aria-label="Disegno">`
    + `<button type="button" class="gb svv-split" data-svv="split" aria-pressed="false" aria-label="Sorgente accanto" aria-keyshortcuts="Control+U" data-tip="Sorgente accanto|Ctrl U">${ic('code')}</button>`
    + `<i class="gsep svv-split"></i><span class="svv-what" aria-live="polite"></span><span class="grow"></span>`
    + `<span class="svv-cam"><button type="button" class="gb" data-svv="out" aria-label="Rimpicciolisci" data-tip="Rimpicciolisci|Ctrl −">${ic('min')}</button>`
    + `<button type="button" class="gb pdv-zoom" data-svv="zoom" aria-haspopup="dialog" aria-expanded="false" aria-label="Zoom" data-tip="Zoom">100%</button>`
    + `<button type="button" class="gb" data-svv="in" aria-label="Ingrandisci" data-tip="Ingrandisci|Ctrl +">${ic('plus')}</button>`
    + `<i class="gsep"></i><button type="button" class="gb" data-svv="fit" aria-label="Adatta" aria-keyshortcuts="Shift+1" data-tip="Adatta|Maiusc 1">${ic('fit')}</button></span></div>`
    + `<div class="svv-body"><div class="svv-stage" tabindex="0" role="group" aria-roledescription="disegno">`
    + `<div class="svv-board"><div class="svv-page"></div></div><svg class="svv-ov" aria-hidden="true"></svg>`
    + `<div class="svv-msg" role="status" hidden></div><input class="svv-type" type="text" hidden aria-label="Testo sul disegno" spellcheck="false"></div></div>`;
  const v = {
    p, id, d, key, el, mode, bar: $('.svv-bar', el), body: $('.svv-body', el), stage: $('.svv-stage', el), board: $('.svv-board', el), ov: $('.svv-ov', el), msg: $('.svv-msg', el), typeIn: $('.svv-type', el),
    split: false, zm: 'fit', z: 1, zr: 0, zt: 0, ox: 0, oy: 0, u: 1, vb: [0, 0, 300, 150], cw: 0, ch: 0, ctx: null, svg: null, good: null,
    sel: [], geo: new Map(), hov: null, scope: null, scopeGeo: null, layer: null, band: null, gMap: null, drag: null, type: null,
    pop: null, popBy: null, zpop: null, zout: null, on: false, zstop: null, dragged: false, held: false, space: false, warnOff: false,
  };
  v.scroll = v.stage;
  v.dock = svkMake(v); v.stage.append(v.dock);
  v.src = svsMake(v); v.body.append(v.src.el);
  v.ro = new ResizeObserver(() => svvSized(v));
  v.bar.addEventListener('click', (e) => {
    const b = e.target.closest('[data-svv]'); if (!b) return; const k = b.dataset.svv;
    if (k === 'split') svvSplit(v);
    else if (k === 'zoom') svvZoomPop(v, b, e.detail === 0);
    else if (k === 'in' || k === 'out') svvZoomStep(v, k === 'in' ? 1 : -1);
    else if (k === 'fit') svvFit(v, true);
  });
  v.stage.addEventListener('wheel', (e) => {
    e.preventDefault();
    const k = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? v.ch : 1, r = v.stage.getBoundingClientRect();
    if (e.ctrlKey || e.metaKey) { const dy = clamp(e.deltaY * k, -240, 240); svvZoomTo(v, v.z * Math.exp(-dy * 0.0022), e.clientX - r.left, e.clientY - r.top, false); return; }
    const dx = (e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX) * k, dy = e.shiftKey && !e.deltaX ? 0 : e.deltaY * k;
    svvPan(v, v.ox - dx, v.oy - dy);
  }, { passive: false });
  v.msg.addEventListener('click', (e) => {
    const b = e.target.closest('[data-svm]'); if (!b) return;
    if (b.dataset.svm === 'show') svsShowError(v); else { v.warnOff = true; svvMsg(v); }
  });
  v.el.addEventListener('keydown', (e) => svvKey(v, e));
  v.el.addEventListener('keyup', (e) => svkKeyUp(v, e));
  svkWire(v); svxWire(v); svzWire(v);
  svvRender(v);
  return v;
}

/* ——— la camera ——— */
const svvZc = (v, z) => clamp(z, SVV.MIN * v.u, SVV.MAX * v.u);
/* lo spazio dove il disegno si adatta: la scena meno i margini e il posto dell'astuccio, quando c'è */
function svvRoom(v) {
  const P = SVV.PAD, side = PDF_HAND.side, dock = v.mode === 'modifica' && !v.dock.hidden ? SVV.DOCK : 0;
  const topRib = (v.mode === 'modifica' && v._fb && v._fb.st.pinned && !v._fb.rib.hidden) ? Math.round((v._fb.rib.offsetHeight || 88) + 14) : 0;
  const optsH = (v.mode === 'modifica' && v.svzO && !v.svzO.hidden && side === 'basso') ? Math.round((v.svzO.offsetHeight || 36) + 8) : 0;
  let x0 = P, y0 = P + topRib, w = v.cw - 2 * P, h = v.ch - 2 * P - topRib - optsH;
  if (dock) { if (side === 'basso') h -= dock; else { w -= dock; if (side === 'sinistra') x0 += dock; } }
  return [x0, y0, Math.max(40, w), Math.max(40, h)];
}
/* la camera che mostra per intero un riquadro [x, y, l, a] del disegno, al più a `maxZ` */
function svvFrame(v, b, maxZ = Infinity) {
  const [x0, y0, w, h] = svvRoom(v), z = svvZc(v, Math.min(w / Math.max(b[2], 1e-6), h / Math.max(b[3], 1e-6), maxZ));
  return { z, ox: x0 + (w - b[2] * z) / 2 - (b[0] - v.vb[0]) * z, oy: y0 + (h - b[3] * z) / 2 - (b[1] - v.vb[1]) * z };
}
/* il disegno non scappa: ne restano sempre in vista almeno 64 pixel */
function svvClamp(v, z, ox, oy) {
  const W = v.vb[2] * z, H = v.vb[3] * z, m = 64;
  return [clamp(ox, Math.min(m - W, v.cw - m), Math.max(m - W, v.cw - m)), clamp(oy, Math.min(m - H, v.ch - m), Math.max(m - H, v.ch - m))];
}
function svvApply(v, live) {
  if (!v.svg) return;
  if (live && v.zr && Math.abs(v.z / v.zr - 1) > 1e-4) {
    v.board.style.transform = `translate(${v.ox}px, ${v.oy}px) scale(${v.z / v.zr})`;
    clearTimeout(v.zt); v.zt = setTimeout(() => { if (!v.zstop) svvApply(v); }, 140);
  } else {
    clearTimeout(v.zt);
    if (v.zr !== v.z) { v.zr = v.z; const W = v.vb[2] * v.z, H = v.vb[3] * v.z; v.board.style.width = `${W}px`; v.board.style.height = `${H}px`; v.svg.setAttribute('width', W); v.svg.setAttribute('height', H); }
    v.board.style.transform = `translate(${v.ox}px, ${v.oy}px)`;
  }
  svvOverlay(v); svvZoomLabel(v);
  if (v.type) svkTypePlace(v);
}
function svvCam(v, z, ox, oy, anim) {
  if (v.zstop) { v.zstop(); v.zstop = null; }
  [ox, oy] = svvClamp(v, z, ox, oy);
  if (!anim || reduced()) { v.z = z; v.ox = ox; v.oy = oy; svvApply(v); return; }
  const z0 = v.z, x0 = v.ox, y0 = v.oy;
  v.zstop = runSpring('snap', 0, 1, (t) => { v.z = z0 * Math.pow(z / z0, t); v.ox = x0 + (ox - x0) * t; v.oy = y0 + (oy - y0) * t; svvApply(v, true); },
    () => { v.zstop = null; v.z = z; v.ox = ox; v.oy = oy; svvApply(v); });
}
function svvPan(v, ox, oy) { if (v.zstop) { v.zstop(); v.zstop = null; } [v.ox, v.oy] = svvClamp(v, v.z, ox, oy); v.zm = 'free'; svvApply(v, true); }
/* ingrandisce tenendo fermo il punto (sx, sy) della scena; di serie il centro */
function svvZoomTo(v, z, sx = v.cw / 2, sy = v.ch / 2, anim) {
  z = svvZc(v, z); const k = z / v.z; v.zm = 'free';
  svvCam(v, z, sx - (sx - v.ox) * k, sy - (sy - v.oy) * k, anim);
}
function svvZoomStep(v, dir) {
  const pct = v.z / v.u * 100, next = dir > 0 ? SVV_STEPS.find((s) => s > pct + 0.5) : [...SVV_STEPS].reverse().find((s) => s < pct - 0.5);
  if (next) svvZoomTo(v, next / 100 * v.u, undefined, undefined, true);
}
function svvFit(v, anim) { v.zm = 'fit'; const c = svvFrame(v, v.vb); svvCam(v, c.z, c.ox, c.oy, anim); }
/* Maiusc 2: la scelta riempie la scena (senza superare il 400 %) */
function svvFrameSel(v) {
  const gs = v.sel.map((p) => v.geo.get(svvK(p))).filter(Boolean); if (!gs.length) { svvFit(v, true); return; }
  const b = svvUnion(gs.map((g) => g.box)), pad = Math.max(b[2], b[3]) * 0.08 + 4 / v.z;
  const c = svvFrame(v, [b[0] - pad, b[1] - pad, b[2] + 2 * pad, b[3] + 2 * pad], 4 * v.u); v.zm = 'free'; svvCam(v, c.z, c.ox, c.oy, true);
}
function svvSized(v) {
  const w = v.stage.clientWidth, h = v.stage.clientHeight; if (!w || !h || !v.svg) return;
  const first = !v.cw, cx = first ? 0 : (v.cw / 2 - v.ox) / v.z, cy = first ? 0 : (v.ch / 2 - v.oy) / v.z;
  v.cw = w; v.ch = h;
  if (first || v.zm === 'fit') { const c = svvFrame(v, v.vb); v.z = c.z; v.ox = c.ox; v.oy = c.oy; }
  else { v.ox = w / 2 - cx * v.z; v.oy = h / 2 - cy * v.z; }
  svvApply(v);
}
function svvZoomLabel(v) {
  const b = $('.pdv-zoom', v.bar), t = `${Math.round(v.z / v.u * 100)}%`; if (b.textContent !== t) { b.textContent = t; if (typeof svzBandPaint === 'function') svzBandPaint(v); }
  if (v.zpop) for (const x of $$('[data-zto]', v.zpop)) x.setAttribute('aria-pressed', String(v.zm !== 'fit' && Math.round(v.z / v.u * 100) === +x.dataset.zto));
}
/* il riquadro dello zoom: a bottoni, senza cursore */
function svvZoomPop(v, b, kb) {
  if (v.zpop) { svvZoomPopOff(v); return; }
  closeMenu(); hideTip(); pdkPopOff(v); if (typeof svbClosePop === 'function') { svbClosePop(v); svbCloseCust(v); }
  const el = document.createElement('div'); el.className = 'pdv-zp svz'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Zoom');
  const pct = Math.round(v.z / v.u * 100);
  el.innerHTML = `<button type="button" class="pdv-zf svz-r" data-zm="fit" aria-pressed="${v.zm === 'fit'}">${ic('fit')}<span>Adatta</span><kbd>Maiusc 1</kbd></button>`
    + `<button type="button" class="pdv-zf svz-r" data-zm="sel"${v.sel.length ? '' : ' disabled'}>${ic('target')}<span>Inquadra la scelta</span><kbd>Maiusc 2</kbd></button>`
    + `<i class="pdv-zh"></i><div class="pdv-zr" role="group" aria-label="Misure">${SVV_PRESETS.map((z) => `<button type="button" class="pdv-zf svz-p" data-zto="${z}" aria-pressed="${v.zm !== 'fit' && pct === z}">${z}%</button>`).join('')}</div>`;
  v.zpop = el; v.el.append(el);
  const a = b.getBoundingClientRect(), s = v.el.getBoundingClientRect(), w = el.offsetWidth;
  el.style.left = `${clamp(a.left + a.width / 2 - s.left - w / 2, 8, Math.max(8, s.width - w - 8))}px`; el.style.top = `${a.bottom - s.top + 6}px`;
  b.setAttribute('aria-expanded', 'true');
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${-5 * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
  el.addEventListener('click', (e) => {
    const x = e.target.closest('button'); if (!x || x.disabled) return;
    if (x.dataset.zm === 'fit') svvFit(v, true); else if (x.dataset.zm === 'sel') svvFrameSel(v); else svvZoomTo(v, +x.dataset.zto / 100 * v.u, undefined, undefined, true);
    svvZoomPopOff(v); if (e.detail === 0) b.focus({ preventScroll: true });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); svvZoomPopOff(v); b.focus({ preventScroll: true }); } });
  v.zout = (e) => { if (!el.contains(e.target) && !b.contains(e.target)) svvZoomPopOff(v); };
  addEventListener('pointerdown', v.zout, true);
  if (kb) ($('[aria-pressed="true"]', el) || $('button', el)).focus({ preventScroll: true });
}
function svvZoomPopOff(v) {
  if (!v.zpop) return; v.zpop.remove(); v.zpop = null; removeEventListener('pointerdown', v.zout, true); hideTip();
  $('.pdv-zoom', v.bar).setAttribute('aria-expanded', 'false');
}

/* ——— la geometria e la sovrapposizione ——— */
/* il riquadro di un elemento nello spazio della radice: i quattro angoli (anche ruotati) e il rettangolo che li contiene */
/* dalla radice del disegno a un suo elemento. Il browser dà SVGMatrix, che non si moltiplica con DOMMatrix: si
   converte qui, una volta, e tutto il resto lavora con DOMMatrix */
function svvCtm(v, el) {
  const R = v.svg.getScreenCTM(), E = el && el.getScreenCTM(); return R && E ? DOMMatrix.fromMatrix(R.inverse().multiply(E)) : null;
}
function svvGeom(v, path) {
  const el = v.ctx && v.ctx.byPath.get(svvK(path)); if (!el || !el.isConnected) return null;
  let bb; try { bb = el.getBBox(); } catch (e) { return null; }
  const M = svvCtm(v, el); if (!M) return null;
  const P = (x, y) => [M.a * x + M.c * y + M.e, M.b * x + M.d * y + M.f];
  const pts = [P(bb.x, bb.y), P(bb.x + bb.width, bb.y), P(bb.x + bb.width, bb.y + bb.height), P(bb.x, bb.y + bb.height)];
  const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]), x = Math.min(...xs), y = Math.min(...ys);
  return { pts, box: [x, y, Math.max(...xs) - x, Math.max(...ys) - y], M, bb: [bb.x, bb.y, bb.width, bb.height] };
}
const svvUnion = (bs) => { const x = Math.min(...bs.map((b) => b[0])), y = Math.min(...bs.map((b) => b[1])); return [x, y, Math.max(...bs.map((b) => b[0] + b[2])) - x, Math.max(...bs.map((b) => b[1] + b[3])) - y]; };
function svvGeoAll(v) {
  v.geo = new Map(); for (const p of v.sel) { const g = svvGeom(v, p); if (g) v.geo.set(svvK(p), g); }
  v.scopeGeo = v.scope && v.scope.length ? svvGeom(v, v.scope) : null;
  if (v.hov) v.hov.g = svvGeom(v, v.hov.p);
}
/* dalla radice alla scena; durante un gesto `gMap` sposta o scala la scelta come la sta spostando l'anteprima */
const svvScr = (v, q) => [v.ox + (q[0] - v.vb[0]) * v.z, v.oy + (q[1] - v.vb[1]) * v.z];
function svvOverlay(v) {
  const edit = v.mode === 'modifica' && v.good && !v.d.err, out = [], f = (x) => Math.round(x * 10) / 10;
  const pts = (list, map) => list.map((q) => svvScr(v, map ? map(q) : q).map(f).join(',')).join(' ');
  if (edit) {
    if (v.scope && v.scopeGeo) out.push(`<polygon class="svv-scope" points="${pts(v.scopeGeo.pts)}"/>`);
    if (v.hov && v.hov.g && !v.sel.some((p) => svvK(p) === v.hov.k)) out.push(`<polygon class="svv-hov" points="${pts(v.hov.g.pts)}"/>`);
    const gs = v.sel.map((p) => v.geo.get(svvK(p))).filter(Boolean);
    if (!v.nod) for (const g of gs) out.push(`<polygon class="svv-sel" points="${pts(g.pts, v.gMap)}"/>`);   /* coi punti aperti il contorno lo disegna svxNodesDraw */
    if (gs.length) {
      const all = gs.flatMap((g) => g.pts.map((q) => svvScr(v, v.gMap ? v.gMap(q) : q)));
      const X0 = Math.min(...all.map((q) => q[0])), Y0 = Math.min(...all.map((q) => q[1])), X1 = Math.max(...all.map((q) => q[0])), Y1 = Math.max(...all.map((q) => q[1]));
      if (gs.length > 1) out.push(`<rect class="svv-box" x="${f(X0)}" y="${f(Y0)}" width="${f(X1 - X0)}" height="${f(Y1 - Y0)}"/>`);
      svxFrame(v, out, gs, X0, Y0, X1, Y1, f);
    }
  }
  if (v.band) { const b = v.band; out.push(`<rect class="svv-band" x="${f(Math.min(b[0], b[2]))}" y="${f(Math.min(b[1], b[3]))}" width="${f(Math.abs(b[2] - b[0]))}" height="${f(Math.abs(b[3] - b[1]))}"/>`); }
  svxOverlay(v, out, f);
  if (v.draft) out.push(v.draft);
  if (v.cite) for (const q of v.cite) out.push(`<polygon class="svv-cite" points="${pts(q)}"/>`);   /* il punto citato, finché non si tocca il disegno */
  const html = out.join(''); if (v.ov._h !== html) { v.ov.innerHTML = html; v.ov._h = html; }
}
/* chi c'è sotto il puntatore: l'elemento del disegno più vicino che il file ha davvero */
function svvHitPath(v, t) {
  if (!v.ctx || !v.svg || !v.svg.contains(t)) return null;
  for (let n = t; n && n !== v.svg; n = n.parentNode) if (v.ctx.map.has(n)) return v.ctx.map.get(n);
  return null;
}
/* che cosa si sceglie toccando quell'elemento: dentro un livello, l'oggetto che sta nel livello; dentro un gruppo in cui
   si è entrati (doppio clic), il figlio del gruppo. I livelli chiusi col lucchetto non si toccano. */
/* chi è bloccato (anche dentro un gruppo) non si sceglie: svxFree */
function svvPickOf(v, path) { const p = svvPickRaw(v, path); return p && svxFree(v, p) ? p : null; }
function svvPickRaw(v, path) {
  if (!path || !path.length || !v.d.good) return null;
  const top = svgAt(v.d, path.slice(0, 1)); if (!top || svgLocked(top) || SVG_NOPICK.has(top.tag)) return null;
  if (v.scope && v.scope.length && svvStarts(path, v.scope) && path.length > v.scope.length) return path.slice(0, v.scope.length + 1);
  if (svgLayerish(top)) return path.length > 1 ? path.slice(0, 2) : null;
  return path.slice(0, 1);
}
/* ciò che si può scegliere in un contenitore (un livello, un gruppo, la radice) */
function svvPickables(v, parent) {
  const n = svgAt(v.d, parent); if (!n) return [];
  const out = [];
  svgEls(n).forEach((k, i) => {
    const p = [...parent, i];
    if (SVG_NOPICK.has(k.tag) || svgHidden(k) || k.tag.includes(':') || svgLocked(k)) return;
    if (!parent.length && svgLayerish(k)) { if (!svgLocked(k)) out.push(...svvPickables(v, p)); return; }
    if (v.ctx && v.ctx.byPath.has(svvK(p))) out.push(p);
  });
  return out;
}
/* il contenitore di adesso: il gruppo in cui si è entrati, o il livello di lavoro, o la radice */
const svvHome = (v) => (v.scope && v.scope.length ? v.scope : v.layer && svgAt(v.d, v.layer) ? v.layer : []);
function svvHover(v, e) {
  if (v.mode !== 'modifica' || v.drag || v.type || !SVX_PICKY.has(SVG_HAND.tool) || v.space) { if (v.hov) { v.hov = null; svvOverlay(v); } return; }
  const pick = svvPickOf(v, svvHitAt(v, e.clientX, e.clientY, e.target)), k = pick ? svvK(pick) : null;
  if (k === (v.hov ? v.hov.k : null)) return;
  v.hov = pick ? { k, p: pick, g: svvGeom(v, pick) } : null; svvOverlay(v);
}

/* ——— la scelta ——— */
/* in ordine di documento, senza doppioni e senza un elemento insieme a un suo antenato */
function svvNorm(paths) {
  const ks = [...new Set(paths.map(svvK))].map(svvP).sort((a, b) => { for (let i = 0; i < Math.min(a.length, b.length); i++) if (a[i] !== b[i]) return a[i] - b[i]; return a.length - b.length; });
  return ks.filter((p, i) => !ks.some((q, j) => j !== i && q.length < p.length && svvStarts(p, q)));
}
/* la scelta porta con sé il livello di lavoro: quello che la contiene */
function svvSelSet(v, paths) {
  v.sel = svvNorm((paths || []).map((p) => p.slice()));
  if (v.sel.length) { const top = svgAt(v.d, v.sel[0].slice(0, 1)); if (svgLayerish(top)) v.layer = v.sel[0].slice(0, 1); }
}
function svvSelect(v, paths, o = {}) {
  svvSelSet(v, paths);
  svvGeoAll(v); svvOverlay(v); svvWhat(v);
  if (!o.quiet) svsMark(v, o.fromSrc);
  svvSide(v);
  if (v.zpop) { const x = $('[data-zm="sel"]', v.zpop); if (x) x.disabled = !v.sel.length; }
}
const svvHas = (v, p) => v.sel.some((q) => svvK(q) === svvK(p));
/* il nome di ciò che è scelto, per la barra e la riga di stato */
function svvWhat(v) {
  const w = $('.svv-what', v.bar), d = v.d, ti = d.good && svgEls(d.good.svg).find((n) => n.tag === 'title'), title = (ti && svgText(ti).trim()) || N[v.id].t;
  let t = title;
  if (!d.good) t = 'Il file non si legge';
  else if (v.sel.length === 1) { const chain = []; for (let k = 1; k <= v.sel[0].length; k++) chain.push(svgName(svgAt(d, v.sel[0].slice(0, k)))); t = chain.join(' › '); }
  else if (v.sel.length > 1) t = `${v.sel.length} oggetti scelti`;
  else if (v.scope && v.scope.length) t = `Dentro ${svgName(svgAt(d, v.scope))} · Esc per uscire`;
  if (w.textContent !== t) w.textContent = t;
  if (v.stage.getAttribute('aria-label') !== title) v.stage.setAttribute('aria-label', title);
  if (typeof svbSync === 'function' && v._svbWired) svbSync(v);
}

/* ——— disegnare ——— */
function svvRender(v) {
  const d = v.d;
  if (d.good && d.good !== v.good) {
    const { svg, ctx } = svgMakeEl(d.good, v.key);
    svg.classList.add('svv-svg'); svg.setAttribute('preserveAspectRatio', 'none'); svg.setAttribute('aria-hidden', 'true');
    const vbMoved = !v.good || ctx.vb.some((x, i) => x !== v.vb[i]);
    if (v.svg) v.svg.replaceWith(svg); else v.board.append(svg);
    v.svg = svg; v.ctx = ctx; v.good = d.good; v.vb = ctx.vb; v.u = ctx.u; v.zr = 0;
    v.sel = v.sel.filter((p) => ctx.byPath.has(svvK(p)));
    if (v.scope && (!ctx.byPath.has(svvK(v.scope)) || svgAt(d, v.scope).tag !== 'g')) v.scope = null;
    if (v.layer && !svgLayerish(svgAt(d, v.layer))) v.layer = null;
    if (!v.layer) { const L = svgLayers(d).filter((x) => !svgLocked(x.n) && !svgHidden(x.n)); v.layer = L.length ? L[L.length - 1].p : null; }
    if (v.hov && !ctx.byPath.has(v.hov.k)) v.hov = null;
    if (v.cw && vbMoved && v.zm === 'fit') { const c = svvFrame(v, v.vb); v.z = c.z; v.ox = c.ox; v.oy = c.oy; }
    svvApply(v);
  }
  v.el.toggleAttribute('data-err', !!d.err); v.el.toggleAttribute('data-dead', !d.good);
  if (v.svg) svvGeoAll(v);
  svvOverlay(v); svvMsg(v); svvWhat(v); svkPaint(v);
}
/* l'avviso in cima alla scena: un errore nel sorgente, o ciò che del file non si mostra */
function svvMsg(v) {
  const d = v.d, m = v.msg; let html = '';
  if (d.err && d.good) html = `${ic('code', 14)}<span>Il sorgente ha un errore alla riga ${d.err.line}: ${esc(d.err.msg)}. Il disegno resta all'ultima versione buona.</span><button type="button" class="of-btn" data-svm="show">Mostra</button>`;
  else if (d.err) html = `${ic('code', 14)}<span>Il file non si legge: alla riga ${d.err.line} ${esc(d.err.msg)}.</span><button type="button" class="of-btn" data-svm="show">Mostra</button>`;
  else if (v.ctx && v.ctx.warn.size && !v.warnOff) html = `${ic('help', 14)}<span>${[...v.ctx.warn].map((k) => esc(SVG_WARN[k])).join(' ')}</span><button type="button" class="svv-mx" data-svm="x" aria-label="Chiudi l'avviso">${ic('close', 12)}</button>`;
  if (m._h === html) return; m._h = html;
  m.innerHTML = html; const was = m.hidden; m.hidden = !html;
  if (html && was) enter(m, -6);
}
/* il file è cambiato (da questa vista, da un'altra, dal sorgente, da annulla): tutte le viste lo ridisegnano */
let svvSideRaf = 0;
function svvChanged(d, from) {
  for (const v of svvLive) if (v.d === d) { svvRender(v); if (v.src && v !== from) svsSync(v); else if (v.src) svsGutter(v); }
  if (N[d.id]) N[d.id].info = svgInfo(d.id);
  citeSvgChanged(d);
  const p = FOCUS; if (p && p.svg && p.svg.d === d) { setWords(p); if (typeof savedPulse === 'function') savedPulse(p); }
  svvSide(p && p.svg);
}
/* la barra destra segue: una volta per fotogramma, e solo se guarda questo disegno */
function svvSide(v) {
  if (!v || FOCUS !== v.p || svvSideRaf) return;
  svvSideRaf = requestAnimationFrame(() => { svvSideRaf = 0; if (FOCUS && FOCUS.svg) { renderStack(false); setWords(FOCUS); } });
}
function svvSplit(v, on = !v.split) {
  if (v.mode === 'sorgente') return;
  v.split = on; v.el.toggleAttribute('data-split', on); $('[data-svv="split"]', v.bar).setAttribute('aria-pressed', String(on)); if (typeof svbSync === 'function' && v._svbWired) svbSync(v);
  if (on) { svsSync(v); svsMark(v); }
  requestAnimationFrame(() => svvSized(v));
}

/* ——— nel pannello ——— */
function svgMount(p, id) {
  let m = svvOf.get(p); if (!m) svvOf.set(p, (m = new Map()));
  let v = m.get(id); if (!v) m.set(id, (v = svvMake(p, id)));
  if (p.svg && p.svg !== v) svvOff(p.svg);
  p.svg = v; svvOn(v); return v.el;
}
function svgLeave(p) { if (p.svg) { svvOff(p.svg); p.svg = null; } }
function svgDrop(p, id) {
  const m = svvOf.get(p); if (!m) return;
  for (const [k, v] of m) if (id === undefined || k === id) { svvOff(v); if (p.svg === v) p.svg = null; m.delete(k); }
}
/* la carta è quella dei PDF (Impostazioni › PDF, o il menu dello zoom di un PDF). Scura, il disegno si ritinge al contrario:
   il nero del file diventa l'inchiostro chiaro, il bianco la carta, le tinte restano le loro. Il file non cambia. */
function svvPaper(v) {
  const t = pdvTone(), n = t.night, was = v.el.dataset.paper; v.el.dataset.paper = n ? 'notte' : 'giorno';
  for (const [k, x] of [['--svv-paper', n && `rgb(${n.paper.join(' ')})`], ['--svv-edge', n && n.edge]]) { if (x) v.el.style.setProperty(k, x); else v.el.style.removeProperty(k); }
  if (was !== v.el.dataset.paper) { svkPaint(v); if (was) svvSide(v); }   /* i campioni dicono il colore come si vede */
}
const svgPaperAttr = () => { const n = pdvTone().night; return n ? ` data-paper="notte" style="--svv-paper:rgb(${n.paper.join(' ')})"` : ''; };
function svvOn(v) {
  if (v.on) return; v.on = true; svvLive.add(v); svvPaper(v);
  v.ro.observe(v.stage); svvRender(v); svsSync(v);
  requestAnimationFrame(() => {
    if (!v.on) return; svvSized(v);
    if (FOCUS === v.p && (!document.activeElement || document.activeElement === document.body)) (v.mode === 'sorgente' ? v.src.ta : v.stage).focus({ preventScroll: true });
  });
}
function svvOff(v) {
  if (!v.on) return; v.on = false; svvLive.delete(v);
  v.ro.disconnect(); if (v.zstop) { v.zstop(); v.zstop = null; }
  svkQuiet(v); pdkPopOff(v); svvZoomPopOff(v); svsFlush(v);
}
function svgMode(p, m) {
  const v = p.svg; if (!v) return;
  const was = v.mode; v.mode = m; v.el.dataset.mode = m;
  if (m !== 'modifica') { svkQuiet(v); v.hov = null; }
  if (m === 'sorgente' && v.split) svvSplit(v, false);
  v.src.ta.readOnly = m === 'visualizzazione';
  svkMode(v, was); svvOverlay(v); svvWhat(v); svsSync(v); svvSide(v);
  requestAnimationFrame(() => { svvSized(v); if (m === 'sorgente') { svsMark(v); v.src.ta.focus({ preventScroll: true }); } else if (FOCUS === p) v.stage.focus({ preventScroll: true }); });
}
const svgModeOf = (p) => (p.svg ? p.svg.mode : MODE[p.active] || 'visualizzazione');
const svgScroller = (p) => (p.svg && p.svg.mode === 'sorgente' ? p.svg.src.scroll : null);
function svgInfo(id) {
  const d = svgDoc(id); if (!d.good) return 'Da correggere';
  const vb = svgNums(svgA(d.good.svg, 'viewBox')), w = svgLen(svgA(d.good.svg, 'width')) || vb[2] || 0, h = svgLen(svgA(d.good.svg, 'height')) || vb[3] || 0, L = svgLayers(d).length;
  return `${L ? `${L} ${L === 1 ? 'livello' : 'livelli'} · ` : ''}${svgN(w)} × ${svgN(h)}`;
}
function svgWords(p) {
  const v = p.svg; if (!v) return N[p.active].info || '';
  if (v.d.err) return `Errore alla riga ${v.d.err.line}`;
  if (v.sel.length) {
    const gs = v.sel.map((q) => v.geo.get(svvK(q))).filter(Boolean), b = gs.length ? svvUnion(gs.map((g) => g.box)) : null;
    return `${v.sel.length === 1 ? '1 oggetto scelto' : `${v.sel.length} oggetti scelti`}${b ? ` · ${svdNum(b[2])} × ${svdNum(b[3])}` : ''}`;
  }
  return svgInfo(v.id);
}
function svgHints(p) {
  const m = svgModeOf(p);
  if (m === 'modifica') return svxHints(p);
  if (m === 'sorgente') return 'Ciò che scrivi qui cambia il disegno · <kbd>Ctrl E</kbd> modifica';
  return '<kbd>Ctrl</kbd> + rotella ingrandisce · <kbd>Maiusc 1</kbd> adatta · <kbd>Ctrl U</kbd> sorgente accanto · <kbd>Ctrl E</kbd> modifica';
}
/* i tasti della scena: la camera qui, gli strumenti e i ritocchi in svkKey */
function svvKey(v, e) {
  const t = e.target, mod = e.ctrlKey || e.metaKey;
  if (t.closest && t.closest('textarea, input, .pdv-zp, .pdk-pop')) return;
  let ok = true;
  if (mod && !e.altKey && (e.key === '+' || e.key === '=')) svvZoomStep(v, 1);
  else if (mod && !e.altKey && e.key === '-') svvZoomStep(v, -1);
  else if (mod && !e.altKey && e.key === '0') svvZoomTo(v, v.u, undefined, undefined, true);
  else if (mod && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'u') svvSplit(v);
  else if (e.shiftKey && !mod && !e.altKey && e.code === 'Digit1') svvFit(v, true);
  else if (e.shiftKey && !mod && !e.altKey && e.code === 'Digit2') svvFrameSel(v);
  else if (!svkKey(v, e)) ok = false;
  if (ok) { e.preventDefault(); e.stopPropagation(); }
}
