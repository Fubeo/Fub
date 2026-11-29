/* ═══ Editor SVG: due spazi di lavoro, Semplice e Completo ═══
   Semplice: pochi strumenti per le dita e la penna (Scegli, Mano, Rettangolo/Ellisse, Linea/Freccia, Matita, Gomma,
   Testo), ancore grandi, agganci più larghi, una barretta sopra la scelta con le azioni di tutti i giorni.
   Completo: gli strumenti del Motore del disegno (Selezione diretta, Penna a curve, Zoom), le maniglie dei punti scelti,
   i Livelli, e nella barra destra le schede che seguono la scelta (Rotazione, Punto, Allinea e distribuisci).
   In comune: guide e punti d'aggancio, griglia, misure accanto al puntatore, blocca e nascondi, la manopola che ruota.

   PER CHI IMPLEMENTA NELL'APP: da leggere prima di tutto
   • Non copiare questo file né svg-punti.js, né le funzioni svx* e svk* del simulatore: mostrano soltanto l'aspetto e
     il comportamento da raggiungere.
   • Il Completo poggia sull'ADR 0250: gli strumenti sono quelli del motore (vendor/vectorcraft/crates/tools/src/*.rs)
     con la sua interfaccia portata in apps/client/src/editors/spatial/completo/. Le comodità mostrate qui (agganci,
     guide, misure, manopola, schede contestuali) si ottengono attraverso le funzioni e i punti d'estensione del
     motore, mai con un secondo percorso scritto a mano accanto a esso: dove il motore non basta, si adatta lì.
   • Le regole stanno in docs/product/drawing-*.md (keys, pen, selection, transform, shapes, view) e in
     docs/architecture/disegno-strumenti.md; i percorsi relativi qui sotto sono come li scrive quel documento.
   • Il Semplice tiene gli strumenti di Fub (apps/client/src/editors/spatial/tools/).

   I PUNTI DATA-* (la logica li scrive, il CSS di svg-modi.css li colora; i nomi stanno fermi)
   .svv[data-ws="simple|full"] lo spazio · .svv[data-nodes] i punti aperti · .svv[data-bez] la penna a metà
   .svv[data-outline] i contorni · .svv[data-drag="rotate|erase|bez|node"] il gesto in corso
   [data-svk="nodes|zoom|bezier|eraser"] gli strumenti nuovi · [data-svx="more"] il «+» dell'astuccio
   [data-svxp-t] [data-svxp-step] [data-svxp-do] dentro il «+» · [data-svxb] la barretta della scelta (Semplice)
   .svx-node[data-n][data-on] · .svx-hd[data-hh] · .svx-mid[data-m] · .svx-rot · .svx-rz[data-rz] sulla sovrapposizione
   [data-svx-kind] [data-svx-al] [data-svx-do] nel riquadro Design */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome/workspace.ts (lo spazio full/simple e il suo commutatore)
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome/fila-motore.ts (gli strumenti del motore nel Completo, nell'astuccio in basso)
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/keys.ts e tools/editor/toolbar.ts (lettere e bottoni per spazio)
// HOOK: collegare qui crates/fub-disegno/src/gesti/strumento.rs (DrawingTool::Engine{id}) e la porta IPC `drawing_gesture`

const SVX = { grid: { shown: false, snap: false, step: 20 }, guides: true, outline: false };
const SVX_STEPS = [5, 10, 20, 50, 100];
const SVX_PICKY = new Set(['select', 'nodes', 'eraser']);   /* gli strumenti che mostrano il contorno di ciò che sta sotto il puntatore */
Object.assign(SVK_TOOLS, { nodes: ['svx-direct', 'Selezione diretta', 'A'], zoom: ['zoom-in', 'Zoom', 'Z'], bezier: ['svx-pen', 'Penna', 'P'], eraser: ['eraser', 'Gomma', 'Maiusc E'] });
SVK_DRAW.add('bezier'); SVK_MADE.bezier = 'Disegnato un tracciato';
const SVX_BASE = JSON.parse(JSON.stringify(SVK_TOOLS));
/* nomi e lettere per spazio. Completo: le lettere del motore (drawing-keys.md); Semplice: quelle di Fub */
const SVX_NAMES = {
  full: { select: ['Selezione', 'V'], nodes: ['Selezione diretta', 'A'], hand: ['Mano', 'H'], zoom: ['Zoom', 'Z'], rect: ['Rettangolo', 'M'], ellipse: ['Ellisse', 'L'], line: ['Segmento', '\\'], arrow: ['Freccia', ''], bezier: ['Penna', 'P'], pen: ['Matita', 'N'], eraser: ['Gomma', 'Maiusc E'], text: ['Testo', 'T'] },
  simple: { select: ['Scegli', 'V'], hand: ['Sposta la vista', 'H'], rect: ['Rettangolo', 'R'], ellipse: ['Ellisse', 'O'], line: ['Linea', 'L'], arrow: ['Freccia', 'Maiusc L'], pen: ['Matita', 'P'], eraser: ['Gomma', 'E'], text: ['Testo', 'T'] },
};
Object.assign(I, {
  'svx-direct': ['M9 6.5v12.1l3-2.75 2 4.4 1.9-.9-2-4.3h4.1z', 'M4.25 3.25h3.5v3.5h-3.5z'],
  'svx-pen': ['M12 20l-5-6.5 2.25-8.25h5.5l2.25 8.25z', 'M12 20v-6.25', dot(12, 12.5, 1.1)],
  'svx-rot': ['M18.5 12a6.5 6.5 0 1 1-1.9-4.6', 'M18.75 4.5v3.5h-3.5'],
  'svx-dup': ['M9.25 9.25h9.5v9.5h-9.5z', 'M5.25 14.75v-9.5h9.5'],
  'svx-corner': ['M4.5 18.5L12 7.5l7.5 11', 'M10.5 6h3v3h-3z'],
  'svx-smooth': ['M4.5 17.5C7 9 17 9 19.5 17.5', 'M6 9.5h12', dot(12, 9.5, 1.4)],
  'svx-sym': ['M4.5 17.5C7 9 17 9 19.5 17.5', 'M5.5 10.25h13', dot(5.5, 10.25, 1.1) + dot(18.5, 10.25, 1.1)],
  'svx-dist-h': ['M4.75 5v14M19.25 5v14', 'M9.5 8.5h5v7h-5z'],
  'svx-dist-v': ['M5 4.75h14M5 19.25h14', 'M8.5 9.5h7v5h-7z'],
});
/* i campi in più del riquadro Design: li scrive svxFieldApply, non svdApply */
Object.assign(SVD_F, { r: { t: 'Rotazione', unit: '°', step: 15, svx: true }, nx: { t: 'X', step: 1, svx: true }, ny: { t: 'Y', step: 1, svx: true } });
SET_FX['draw.workspace'] = () => svxWsApply();

/* ——— lo spazio di lavoro ——— */
function svxWs() { return setGet('draw.workspace') === 'simple' ? 'simple' : 'full'; }
function svxLetters() {
  const names = SVX_NAMES[svxWs()];
  for (const k of Object.keys(SVK_TOOLS)) { const b = SVX_BASE[k], x = names[k]; if (!b) continue; SVK_TOOLS[k][1] = x ? x[0] : b[1]; SVK_TOOLS[k][2] = x ? x[1] : b[2]; }
}
function svxWsApply() {
  svxLetters(); const ws = svxWs(), T = SVG_HAND.tool;
  if (ws === 'simple' && ['nodes', 'zoom', 'bezier'].includes(T)) svkTool(null, 'select');
  else if (ws === 'full' && T === 'select' && [...svvLive].some((v) => v.nod)) svkTool(null, 'nodes');   /* i punti aperti restano aperti */
  for (const v of svvLive) { v.el.dataset.ws = ws; v.dock.dataset.ws = ws; svxBarHide(v); svkPaint(v); svvOverlay(v); }
  const p = FOCUS; if (p && p.svg) { renderStack(false); setHints(p); }
}
/* chiamata da svkTool appena cambia lo strumento: la penna a metà si salva, i punti si chiudono dove non servono */
function svxToolSwitch(t) {
  for (const v of svvLive) {
    if (v.bez && t !== 'bezier') svxBezEnd(v, true);
    if (v.nod && !(t === 'nodes' || (t === 'select' && !svxFull()))) svxNodesClose(v);
    svxBarHide(v);
  }
  const p = FOCUS, v = p && p.svg;
  if (v && t === 'nodes' && !v.nod && v.sel.length === 1 && SVX_EDITABLE.has((svgAt(v.d, v.sel[0]) || {}).tag)) svxNodesOpen(v, v.sel[0]);
  if (v) { svvSide(v); setHints(p); }
}
function svxHintsNow(v) { if (FOCUS && FOCUS.svg === v) setHints(FOCUS); }
function svxHints(p) {
  const v = p && p.svg; if (!v) return '';
  if (v.bez) return '<kbd>Invio</kbd> finisci · <kbd>Backspace</kbd> togli l\'ultimo punto · un clic sul primo punto chiude';
  if (v.nod) return svxFull() ? '<kbd>Invio</kbd> fine · <kbd>Canc</kbd> togli il punto · <kbd>Alt</kbd> spezza la maniglia · doppio clic: spigolo o curva'
    : '<kbd>Invio</kbd> fine · <kbd>Canc</kbd> togli il punto · trascina un punto per spostarlo';
  return svxFull() ? '<kbd>V</kbd> selezione · <kbd>A</kbd> punti · <kbd>P</kbd> penna · <kbd>Ctrl</kbd> senza agganci · <kbd>Ctrl Y</kbd> contorni'
    : '<kbd>V</kbd> scegli · <kbd>R</kbd> rettangolo · <kbd>E</kbd> gomma · <kbd>#</kbd> griglia · <kbd>Ctrl E</kbd> torna a guardare';
}
/* il Semplice tiene la barra destra corta: niente Livelli */
function svxBoxes(tab) { return tab ? tab.boxes.filter((b) => !(svxWs() === 'simple' && b.v === 'svg-livelli')) : []; }

/* ——— i tasti ———
   null: continua in svkKey · true: preso · false: non preso (una lettera del Completo che il prototipo non ha) */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/keys.ts (le lettere del motore: drawing-keys.md)
// HOOK: collegare qui apps/client/src/editors/spatial/tools/grid.ts (# griglia, % aggancio) e tools/transform.ts ([ ] { } ruotano)
function svxKey(v, e) {
  if (v.mode !== 'modifica' || v.d.err || !v.d.good) return null;
  if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return null;
  const mod = e.ctrlKey || e.metaKey, full = svxFull(), k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (full && mod && !e.shiftKey && !e.altKey && k === 'y') { svxOutline(v, !SVX.outline); return true; }
  if (e.key === 'Escape') {
    if (v.drag || v.type || v.pop) return null;
    if (v.bez) { svxBezEnd(v, true); return true; }   /* drawing-pen.md: Invio o Esc finiscono il tracciato */
    if (v.nod) { svxNodesClose(v); svxBarPaint(v); svxHintsNow(v); return true; }
    return null;
  }
  if (v.bez && !mod && !e.altKey) {
    if (e.key === 'Enter') { svxBezEnd(v, true); return true; }
    if (e.key === 'Backspace' || e.key === 'Delete') { svxBezBack(v); return true; }
  }
  if (v.nod && e.key === 'Enter' && !mod && !e.altKey) { svxNodesClose(v); svxBarPaint(v); svxHintsNow(v); return true; }
  if (v.nod && svxNodesKey(v, e)) { svxBarPaint(v); return true; }
  if (mod && e.shiftKey && !e.altKey && e.code === 'KeyL') { if (v.sel.length) svxLock(v); else svxUnlockAll(v); return true; }
  if (mod && e.shiftKey && !e.altKey && e.code === 'KeyH') { if (v.sel.length) svxHide(v); else svxShowAll(v); return true; }
  const altGr = e.getModifierState && e.getModifierState('AltGraph'), chordOk = !e.metaKey && (!e.ctrlKey || e.altKey || altGr);
  if (chordOk && e.key === '#') { svxGrid(v, !SVX.grid.shown); return true; }
  if (chordOk && e.key === '%') { svxSnap(v, !SVX.grid.snap, true); return true; }
  const deg = { ']': 15, '[': -15, '}': 90, '{': -90 }[e.key];
  if (deg && chordOk && v.sel.length) { svxRotateSel(v, deg, { join: `rot:${svdSelKey(v)}`, wait: 900 }); return true; }
  if (mod || e.altKey) return null;
  if (full) {
    if (e.shiftKey && k === 'e') { svkTool(v, 'eraser'); return true; }
    const t = !e.shiftKey && { v: 'select', a: 'nodes', m: 'rect', l: 'ellipse', '\\': 'line', p: 'bezier', n: 'pen', t: 'text', h: 'hand', z: 'zoom' }[k];
    if (t) { svkTool(v, t); return true; }
    return /^[a-z]$/.test(k) ? false : null;
  }
  if (!e.shiftKey && k === 'e') { svkTool(v, 'eraser'); return true; }
  return null;
}

/* ——— l'astuccio: gli strumenti dello spazio e il «+» ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/toolbar.ts (Semplice) e tools/editor/chrome/fila-motore.ts (Completo)
function svxDockPaint(v) {   /* in coda a svkPaint */
  const ws = svxWs(); v.dock.dataset.ws = ws; v.el.dataset.ws = ws;
  const plus = $('[data-svx="more"]', v.dock); if (plus && plus.dataset.sig !== 'plus') { plus.dataset.sig = 'plus'; plus.innerHTML = ic('plus', 20); }
  for (const b of $$('[data-svk]', v.dock)) if (b.dataset.tip && b.dataset.tip.endsWith('|')) b.dataset.tip = b.dataset.tip.slice(0, -1);
  if (v.pop && v.pop.dataset.kind === 'svxmore') svxMoreFill(v);
}
/* il «+»: lo spazio di lavoro, la griglia e le guide. Si costruisce una volta; poi cambiano solo gli stati */
function svxMorePop(v, anchor, kb) {
  const was = v.pop && v.pop.dataset.kind; pdkPopOff(v); if (was === 'svxmore') return;
  closeMenu(); hideTip(); svvZoomPopOff(v);
  const el = document.createElement('div'); el.className = 'pdk-pop svx-more'; el.dataset.kind = 'svxmore'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Spazio di lavoro, griglia e guide');
  const tog = (k, t, key) => `<button type="button" class="tog svx-mt" role="switch" aria-checked="false" data-svxp-t="${k}"><span class="svx-ml">${t}${key ? ` <kbd>${key}</kbd>` : ''}</span><i></i></button>`;
  el.innerHTML = '<p class="svx-mh">Spazio di lavoro</p>'
    + '<div class="segm svx-mseg" role="radiogroup" aria-label="Spazio di lavoro"><button type="button" role="radio" data-v="simple">Semplice</button><button type="button" role="radio" data-v="full">Completo</button></div>'
    + '<p class="svx-mnote"></p>'
    + '<p class="svx-mh">Griglia e guide</p>'
    + tog('grid', 'Griglia', '#') + tog('snap', 'Aggancia alla griglia', '%') + tog('guides', 'Guide e punti d\'aggancio', '') + tog('outline', 'Solo i contorni', 'Ctrl Y')
    + `<div class="svx-mrow"><span class="svx-ml">Passo della griglia</span><span class="set-step svx-step" data-svxp-step=""><button type="button" class="st-b" data-d="-1" aria-label="Passo più piccolo">${ic('minus', 14)}</button><output class="st-v" aria-live="polite">20</output><button type="button" class="st-b" data-d="1" aria-label="Passo più grande">${ic('plus', 14)}</button></span></div>`
    + `<button type="button" class="svx-mdo" data-svxp-do="unlock">${ic('lock', 16)}<span>Sblocca tutto</span><b></b></button>`
    + `<button type="button" class="svx-mdo" data-svxp-do="show">${ic('eye', 16)}<span>Mostra tutto</span><b></b></button>`;
  v.pop = el; v.stage.append(el);
  if (v.svxSeg) segms.delete(v.svxSeg);
  v.svxSegV = svxWs(); v.svxSeg = segm($('.svx-mseg', el), v.svxSegV, (val) => { v.svxSegV = val; setPut('draw.workspace', val); });
  svxMoreFill(v); pdkPlace(v, el, anchor); v.svxSeg.place(false);
  anchor.setAttribute('aria-expanded', 'true'); v.popBy = anchor;
  el.addEventListener('click', (e) => svxMoreClick(v, e));
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); pdkPopOff(v); anchor.focus({ preventScroll: true }); } });
  if (kb) { const on = $('[role="radio"][aria-checked="true"]', el); if (on) on.focus({ preventScroll: true }); }
}
function svxMoreFill(v) {
  const el = v.pop; if (!el || el.dataset.kind !== 'svxmore') return;
  const ws = svxWs(), full = ws === 'full';
  $('.svx-mnote', el).textContent = full ? 'Tutti gli strumenti del Motore del disegno: punti, penna, livelli.' : 'Pochi strumenti, ancore grandi, agganci automatici.';
  if (v.svxSeg && v.svxSegV !== ws) { v.svxSegV = ws; v.svxSeg.set(ws, true); }
  for (const b of $$('[data-svxp-t]', el)) {
    const k = b.dataset.svxpT, on = k === 'grid' ? SVX.grid.shown : k === 'snap' ? SVX.grid.snap : k === 'guides' ? SVX.guides : SVX.outline;
    b.setAttribute('aria-checked', String(on)); if (k === 'outline') b.hidden = !full;
  }
  const st = $('[data-svxp-step]', el), i = SVX_STEPS.indexOf(SVX.grid.step), [lo, hi] = $$('.st-b', st);
  $('.st-v', st).textContent = String(SVX.grid.step);
  lo.setAttribute('aria-disabled', String(i <= 0)); hi.setAttribute('aria-disabled', String(i >= SVX_STEPS.length - 1));
  for (const b of $$('[data-svxp-do]', el)) { const c = svxCount(v, b.dataset.svxpDo === 'unlock' ? 'lock' : 'hide'); b.hidden = !c; $('b', b).textContent = String(c); }
}
function svxMoreClick(v, e) {
  const b = e.target.closest('button'); if (!b || b.closest('.svx-mseg')) return;
  if (b.dataset.svxpT) {
    const k = b.dataset.svxpT;
    if (k === 'grid') svxGrid(v, !SVX.grid.shown); else if (k === 'snap') svxSnap(v, !SVX.grid.snap, false);
    else if (k === 'guides') SVX.guides = !SVX.guides; else svxOutline(v, !SVX.outline);
  } else if (b.dataset.d && b.closest('[data-svxp-step]')) {
    if (b.getAttribute('aria-disabled') === 'true') return;
    const i = SVX_STEPS.indexOf(SVX.grid.step); SVX.grid.step = SVX_STEPS[clamp(i + Number(b.dataset.d), 0, SVX_STEPS.length - 1)];
    for (const x of svvLive) svvOverlay(x);
  } else if (b.dataset.svxpDo === 'unlock') svxUnlockAll(v);
  else if (b.dataset.svxpDo === 'show') svxShowAll(v);
  else return;
  svxMoreSync();
}
function svxMoreSync() { for (const x of svvLive) if (x.pop && x.pop.dataset.kind === 'svxmore') svxMoreFill(x); }
// HOOK: collegare qui apps/client/src/editors/spatial/tools/grid.ts (Griglia {shown, snap, step}, passi [5,10,20,50,100])
function svxGrid(v, on) { SVX.grid.shown = on; for (const x of svvLive) svvOverlay(x); svxSay(v, on ? 'Griglia accesa.' : 'Griglia spenta.'); svxMoreSync(); }
function svxSnap(v, on, say) {
  SVX.grid.snap = on; svxMoreSync();
  if (say) toast(on ? 'Aggancio alla griglia acceso: <kbd>%</kbd> lo spegne.' : 'Aggancio alla griglia spento.'); else svxSay(v, on ? 'Aggancio alla griglia acceso.' : 'Aggancio alla griglia spento.');
}
// HOOK: collegare qui apps/client/src/editors/spatial/tools/outline.ts e tools/editor/chrome/outline.ts (Mod-y, Contorni)
function svxOutline(v, on) {
  SVX.outline = on; for (const x of svvLive) { if (on) x.el.dataset.outline = ''; else delete x.el.dataset.outline; }
  svxSay(v, on ? 'Solo i contorni.' : 'Contorni spenti: il disegno torna a colori.'); svxMoreSync();
}
function svxSay(v, text) {
  let s = v.svxSayEl;
  if (!s) { s = v.svxSayEl = document.createElement('span'); s.className = 'svx-say'; s.setAttribute('aria-live', 'polite'); v.el.append(s); }
  s.textContent = ''; requestAnimationFrame(() => { s.textContent = text; });
}

/* ——— il clic sul disegno, prima di svkPick e svkShape ———
   true: il gesto è preso qui (sempre, per Selezione diretta, Zoom, Penna, Gomma) */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/selecting.ts (Semplice) e motore/punti-diretti.ts (Completo, Selezione diretta)
function svxDown(v, e, at) {
  const t = SVG_HAND.tool, T = e.target && e.target.closest ? e.target : null, raw = () => svvHitAt(v, e.clientX, e.clientY, e.target);
  if (v.nod && (t === 'select' || t === 'nodes')) {
    const node = T && T.closest('.svx-node'), hd = T && T.closest('.svx-hd'), mid = T && T.closest('.svx-mid');
    if (node) { svxNodeDrag(v, e, at, node.dataset.n, 'a'); return true; }
    if (hd) { svxNodeDrag(v, e, at, hd.dataset.n, hd.dataset.hh); return true; }
    if (mid) { svxNodeAdd(v, mid.dataset.m); return true; }
    const near = svxNodeNear(v, e); if (near) { svxNodeDrag(v, e, at, near, 'a'); return true; }
    const r = raw(), leaf = svxLeaf(v, r), pick = svvPickOf(v, r), K = svvK(v.nod.p);
    if ((leaf && svvK(leaf) === K) || (pick && svvK(pick) === K)) {
      if (t === 'select') { svxNodesClose(v); return false; }
      v.nod.sel = new Set(); svvOverlay(v); svvSide(v); return true;
    }
    if (leaf || pick) { svxNodesClose(v); if (t === 'nodes') { svxDirect(v, e, at, leaf || pick); return true; } return false; }
    svxNodeBand(v, e, at); return true;
  }
  if (t === 'nodes') {
    const r = raw(), p = svxLeaf(v, r) || svvPickOf(v, r);
    if (!p) svkBand(v, e, at); else svxDirect(v, e, at, p);
    return true;
  }
  if (t === 'zoom') { svvZoomTo(v, e.altKey ? v.z / 2 : v.z * 2, at.X, at.Y, true); return true; }
  if (t === 'eraser') { svxErase(v, e); return true; }
  if (t === 'bezier') { svxBezDown(v, e, at); return true; }
  if (t === 'select' && v.sel.length && T && T.closest('.svx-rot, .svx-rz')) { svxRotate(v, e, at); return true; }
  if (t === 'rect' || t === 'ellipse' || t === 'line' || t === 'arrow' || t === 'rrect' || t === 'poly' || t === 'star') { svxSnapPt(v, at, e); v.svxAt = { x: at.x, y: at.y }; svvOverlay(v); }
  return false;
}
/* la foglia che si tocca, se ha punti e non è bloccata (la Selezione diretta entra nei gruppi) */
function svxLeaf(v, raw) { const n = raw && svgAt(v.d, raw); return n && SVX_EDITABLE.has(n.tag) && svxFree(v, raw) ? raw : null; }
function svxDirect(v, e, at, p) {
  const n = svgAt(v.d, p);
  if (n && SVX_EDITABLE.has(n.tag) && svxNodesOpen(v, p) && v.nod) { const id = svxNodeNear(v, e); if (id) svxNodeDrag(v, e, at, id, 'a'); svxHintsNow(v); return; }
  svvSelect(v, [p]); svkMove(v, e, at, () => {});
}
function svxNodeNear(v, e, tol = 8) {
  if (!v.nod || !svxNodesSync(v)) return null;
  const N = v.nod, at = svkPt(v, e); let best = null, bd = svxFull() ? tol : tol + 4;
  N.subs.forEach((sp, si) => sp.n.forEach((q, ni) => { const [X, Y] = svvScr(v, svkApply(N.M, q.x, q.y)), dd = Math.hypot(X - at.X, Y - at.Y); if (dd < bd) { bd = dd; best = svxNid(si, ni); } }));
  return best;
}
/* Invio o doppio clic su un oggetto con i punti: Completo passa alla Selezione diretta, Semplice apre i punti lì */
function svxEdit(v, p) {
  if (svxFull() && SVG_HAND.tool !== 'nodes') svkTool(v, 'nodes');
  if (!v.nod || svvK(v.nod.p) !== svvK(p)) svxNodesOpen(v, p);
  svxHintsNow(v); return true;
}

/* ——— la gomma: toglie gli oggetti interi che tocca; si vedono sbiaditi finché si tiene premuto ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/selecting.ts (chi c'è sotto il puntatore) e tools/erase-precise.ts; nel Completo la Gomma del motore (Maiusc E)
function svxErase(v, e) {
  const hit = new Map();
  const touch = (cx, cy) => {
    const p = svvPickOf(v, svvHitAt(v, cx, cy, document.elementFromPoint(cx, cy))); if (!p || hit.has(svvK(p))) return;
    const live = v.ctx && v.ctx.byPath.get(svvK(p)); if (!live) return;
    hit.set(svvK(p), { p, live, was: live.style.opacity }); live.style.opacity = '0.25';
  };
  v.el.dataset.drag = 'erase'; v.hov = null; svvOverlay(v); touch(e.clientX, e.clientY);
  svkDrag(v, e, (ev) => touch(ev.clientX, ev.clientY), (cancel) => {
    for (const h of hit.values()) h.live.style.opacity = h.was;
    if (cancel || !hit.size) return;
    const list = [...hit.values()].map((h) => h.p).sort(svkCmp).reverse(), n1 = list.length === 1 ? svgAt(v.d, list[0]) : null;
    svkCommit(v, n1 ? `Cancellato ${svkQ(n1)}` : `Cancellati ${list.length} oggetti`, () => { for (const p of list) svgRemove(v.d, p); return []; }, { struct: true });
  });
}

/* ——— la Penna a curve (Completo): clic = spigolo, trascina = curva simmetrica, clic sul primo punto = chiude ——— */
// HOOK: collegare qui la Penna del motore (P) secondo docs/product/drawing-pen.md, via `drawing_gesture`
function svxBezDown(v, e, at) {
  if (!v.bez) { const home = svkHome(v); if (!home) return; svvSelect(v, []); v.bez = { n: [], z: false, home }; v.el.dataset.bez = ''; svxBarHide(v); svxHintsNow(v); }
  const B = v.bez;
  if (B.n.length >= 2) { const F = svvScr(v, [B.n[0].x, B.n[0].y]); if (Math.hypot(F[0] - at.X, F[1] - at.Y) <= 8) { B.z = true; svxBezEnd(v, true); return; } }
  const T = { x: at.x, y: at.y }; svxSnapPt(v, T, e);
  const q = svxNode(T.x, T.y); B.n.push(q); v.bezHover = null; svvOverlay(v);
  svkDrag(v, e, (ev) => {
    const c = svkPt(v, ev);
    if (!q.o && Math.hypot(c.X - at.X, c.Y - at.Y) < 3) return;
    v.el.dataset.drag = 'bez';
    let ox = c.x, oy = c.y;
    if (ev.shiftKey) { const a = Math.round(Math.atan2(oy - q.y, ox - q.x) / (Math.PI / 4)) * (Math.PI / 4), L = Math.hypot(ox - q.x, oy - q.y); ox = q.x + Math.cos(a) * L; oy = q.y + Math.sin(a) * L; }
    q.o = [ox, oy]; q.i = [2 * q.x - ox, 2 * q.y - oy]; q.k = 'sym';
    v.svxMeas = `${svxN(Math.hypot(ox - q.x, oy - q.y))}`; svvOverlay(v);
  }, (cancel) => { if (cancel) { q.o = null; q.i = null; q.k = 'corner'; } svvOverlay(v); });
}
function svxBezBack(v) { const B = v.bez; if (!B) return; B.n.pop(); if (!B.n.length) svxBezEnd(v, false); else svvOverlay(v); }
function svxBezEnd(v, save) {
  const B = v.bez; if (!B) return false;
  v.bez = null; v.bezHover = null; delete v.el.dataset.bez; delete v.el.dataset.bezclose;
  if (save && B.n.length >= 2) svkAdd(v, B.home, svkMarkup('path', [['d', svxWriteD([{ n: B.n, z: B.z }], (x, y) => svkApply(B.home.P.inv, x, y))], ...svkPaintAttrs(B.z ? 'rect' : 'pen')]), SVK_MADE.bezier);
  else svvOverlay(v);
  svxHintsNow(v); return true;
}
function svxBezDraw(v, out, f) {
  const B = v.bez; if (!B || !B.n.length) return;
  const S = (x, y) => svvScr(v, [x, y]), P = (q) => q.map(f).join(' '), L = B.n[B.n.length - 1], F = S(B.n[0].x, B.n[0].y), H = v.bezHover;
  if (B.n.length > 1) out.push(`<path class="svx-pen-path" d="${svxWriteD([{ n: B.n, z: false }], S)}"/>`);
  let close = false;
  if (H && !v.drag) {
    const hs = S(H.x, H.y); close = B.n.length >= 2 && Math.hypot(F[0] - hs[0], F[1] - hs[1]) <= 8;
    const E = close ? F : hs, A = S(L.x, L.y), O = L.o ? S(...L.o) : A;
    out.push(`<path class="svx-pen-rub" d="M${P(A)}C${P(O)} ${P(E)} ${P(E)}"/>`);
  }
  if (close) v.el.dataset.bezclose = ''; else delete v.el.dataset.bezclose;
  for (const h of ['i', 'o']) if (L[h]) { const A = S(L.x, L.y), Q = S(...L[h]); out.push(`<line class="svx-pen-hl" x1="${f(A[0])}" y1="${f(A[1])}" x2="${f(Q[0])}" y2="${f(Q[1])}"/><circle class="svx-pen-hd" cx="${f(Q[0])}" cy="${f(Q[1])}" r="3.5"/>`); }
  B.n.forEach((q, i) => { const [X, Y] = S(q.x, q.y), first = i === 0 && B.n.length >= 2; out.push(`<circle class="svx-pen-pt"${first ? ' data-close=""' : ''}${first && close ? ' data-on=""' : ''} cx="${f(X)}" cy="${f(Y)}" r="${first ? 5 : 3.5}"/>`); });
}

/* ——— gli agganci: punti, poi assi, poi griglia. Ctrl li spegne per il gesto ———
   T è in coordinate della radice e si cambia sul posto. Semplice: tolleranza più larga, per le dita. */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/grid.ts e le guide intelligenti (preferences.ts, segno `guide` di painter/overlay.ts); nel Completo gli agganci del motore (vendor/vectorcraft/crates/tools/src/guides.rs)
function svxTol(v) { return (svxFull() ? 8 : 12) / v.z; }
function svxSnapPt(v, T, ev, o = {}) {
  v.svxGuides = null; v.svxDot = null;
  if (ev && (ev.ctrlKey || ev.metaKey)) return T;
  const tol = svxTol(v); let gx = null, gy = null;
  if (SVX.guides) {
    const pts = svxTargets(v, new Set(o.skip ? [svvK(o.skip)] : []));
    let best = null, bd = tol;
    for (const p of pts) { const dd = Math.hypot(p[0] - T.x, p[1] - T.y); if (dd < bd) { bd = dd; best = p; } }
    if (best) { T.x = best[0]; T.y = best[1]; v.svxDot = best; return T; }
    let dx = tol, dy = tol;
    for (const p of pts) { const ax = Math.abs(p[0] - T.x), ay = Math.abs(p[1] - T.y); if (ax < dx) { dx = ax; gx = p; } if (ay < dy) { dy = ay; gy = p; } }
    if (gx) T.x = gx[0]; if (gy) T.y = gy[1];
  }
  if (SVX.grid.snap) { const s = SVX.grid.step; if (!gx) T.x = Math.round(T.x / s) * s; if (!gy) T.y = Math.round(T.y / s) * s; }
  const G = [];
  if (gx) G.push(['v', T.x, Math.min(gx[1], T.y), Math.max(gx[1], T.y)]);
  if (gy) G.push(['h', T.y, Math.min(gy[0], T.x), Math.max(gy[0], T.x)]);
  v.svxGuides = G.length ? G : null;
  return T;
}
/* i punti a cui agganciarsi: i nove di ogni oggetto e del foglio, le ancore non scelte, i punti della penna */
function svxTargets(v, skip) {
  const key = `${[...skip].join(' ')}|${v.d.src.length}|${v.bez ? v.bez.n.length : -1}|${v.nod ? [...v.nod.sel].join(',') : ''}`;
  if (v.svxT && v.svxT.key === key) return v.svxT.pts;
  const pts = [], nine = (b) => { for (const fx of [0, 0.5, 1]) for (const fy of [0, 0.5, 1]) pts.push([b[0] + b[2] * fx, b[1] + b[3] * fy]); };
  const out = (k) => [...skip].some((s) => s === k || s.startsWith(`${k}.`) || k.startsWith(`${s}.`));
  const pool = svvPickables(v, v.scope && v.scope.length ? v.scope : []).slice(0, 400);
  for (const p of pool) { const k = svvK(p); if (out(k)) continue; const g = svvGeom(v, p); if (g) nine(g.box); }
  if (v.vb) nine(v.vb);
  if (v.nod && svxNodesSync(v)) { const N = v.nod; N.subs.forEach((sp, si) => sp.n.forEach((q, ni) => { if (!N.sel.has(svxNid(si, ni))) pts.push(svkApply(N.M, q.x, q.y)); })); }
  if (v.bez) for (const q of v.bez.n) pts.push([q.x, q.y]);
  v.svxT = { key, pts }; return pts;
}
/* spostare: i bordi e il centro della scelta cercano quelli degli altri; Maiusc tiene l'asse bloccato */
function svxSnapMove(v, items, DX, DY, ev) {
  v.svxGuides = null; v.svxDot = null;
  const U = svvUnion(items.map((it) => it.g.box));
  if (!(ev && (ev.ctrlKey || ev.metaKey))) {
    const tol = svxTol(v), lockX = !!(ev && ev.shiftKey && DX === 0), lockY = !!(ev && ev.shiftKey && DY === 0);
    let gx = null, gy = null;
    if (SVX.guides) {
      const pts = svxTargets(v, new Set(items.map((it) => svvK(it.p))));
      const xs = [U[0], U[0] + U[2] / 2, U[0] + U[2]].map((x) => x + DX), ys = [U[1], U[1] + U[3] / 2, U[1] + U[3]].map((y) => y + DY);
      let bx = tol, by = tol;
      for (const p of pts) {
        if (!lockX) for (const x of xs) { const dd = Math.abs(p[0] - x); if (dd < bx) { bx = dd; gx = { d: p[0] - x, x: p[0], y: p[1] }; } }
        if (!lockY) for (const y of ys) { const dd = Math.abs(p[1] - y); if (dd < by) { by = dd; gy = { d: p[1] - y, x: p[0], y: p[1] }; } }
      }
      if (gx) DX += gx.d; if (gy) DY += gy.d;
    }
    if (SVX.grid.snap) { const s = SVX.grid.step; if (!gx && !lockX) DX = Math.round((U[0] + DX) / s) * s - U[0]; if (!gy && !lockY) DY = Math.round((U[1] + DY) / s) * s - U[1]; }
    const G = [];
    if (gx) { const y0 = U[1] + DY; G.push(['v', gx.x, Math.min(gx.y, y0), Math.max(gx.y, y0 + U[3])]); }
    if (gy) { const x0 = U[0] + DX; G.push(['h', gy.y, Math.min(gy.x, x0), Math.max(gy.x, x0 + U[2])]); }
    v.svxGuides = G.length ? G : null;
  }
  v.svxMeas = `X ${svxN(U[0] + DX)} · Y ${svxN(U[1] + DY)}`;
  return [DX, DY];
}
/* i numeri delle misure: un decimale al più, con la virgola, come nella barra destra */
function svxN(x) { return svdNum(Math.round(Number(x) * 10) / 10); }
/* la misura di ciò che si disegna, accanto al puntatore */
function svxMeasShape(v, t, geom, q) {
  if (!geom) return; const G = Object.fromEntries(geom), n = svxN;
  if (t === 'rect' || t === 'rrect') { v.svxMeas = `${n(G.width)} × ${n(G.height)}`; return; }
  if (t === 'poly' || t === 'star') { v.svxMeas = v.svzMeas || ''; return; }
  if (t === 'ellipse') { v.svxMeas = `${n(G.rx * 2)} × ${n(G.ry * 2)}`; return; }
  const a = t === 'line' ? [+G.x1, +G.y1, +G.x2, +G.y2] : [v.svxAt ? v.svxAt.x : q.x, v.svxAt ? v.svxAt.y : q.y, q.x, q.y];
  let deg = Math.round(-Math.atan2(a[3] - a[1], a[2] - a[0]) * 180 / Math.PI); if (deg < 0) deg += 360;
  v.svxMeas = `${svxN(Math.hypot(a[2] - a[0], a[3] - a[1]))} · ${deg % 360}°`;
}
/* a fine gesto (da svkDrag): via guide e misure; dopo un ridimensionamento si annunciano le misure */
function svxGuidesOff(v, cancel) {
  const shown = !!(v.svxGuides || v.svxDot || v.svxMeas);
  v.svxGuides = null; v.svxDot = null; v.svxT = null; v.svxMeas = null; v.svxMeasUnder = false; v.svxAt = null;
  if (v.svxMeasEl) v.svxMeasEl.hidden = true;
  if (v.svxResizeMeas) { if (!cancel) svxSay(v, `Misure: ${v.svxResizeMeas}.`); v.svxResizeMeas = null; }
  if (shown) svvOverlay(v);
}

/* ——— la cornice: le maniglie di sempre, la manopola tonda 24 px sopra (tutti e due gli spazi), e nel Completo le
   zone appena fuori dagli angoli che ruotano (drawing-transform.md) ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/frame.ts (ROTATE_PX 24, MAGNET 1.5°) e tools/transform.ts
function svxFrame(v, out, gs, X0, Y0, X1, Y1, f) {
  if (SVG_HAND.tool !== 'select' || v.type || v.nod) return;
  /* su un oggetto piccolo le maniglie si scostano verso fuori (non coprono ciò che si sta guardando) e quelle di mezzo spariscono */
  const px = Math.max(0, (22 - (X1 - X0)) / 2), py = Math.max(0, (22 - (Y1 - Y0)) / 2), x0 = X0 - px, x1 = X1 + px, y0 = Y0 - py, y1 = Y1 + py;
  const xm = (X0 + X1) / 2, ym = (Y0 + Y1) / 2, wide = X1 - X0 > 48, tall = Y1 - Y0 > 48;
  if (svxFull()) for (const [h, x, y, sx, sy] of [['nw', x0, y0, -1, -1], ['ne', x1, y0, 1, -1], ['se', x1, y1, 1, 1], ['sw', x0, y1, -1, 1]]) out.push(`<circle class="svx-rz" data-rz="${h}" cx="${f(x + sx * 11)}" cy="${f(y + sy * 11)}" r="9"/>`);
  const H = [['nw', x0, y0], ['ne', x1, y0], ['se', x1, y1], ['sw', x0, y1], ...(wide ? [['n', xm, y0], ['s', xm, y1]] : []), ...(tall ? [['e', x1, ym], ['w', x0, ym]] : [])];
  for (const [h, x, y] of H) out.push(`<rect class="svv-h" data-h="${h}" x="${f(x - 4.5)}" y="${f(y - 4.5)}" width="9" height="9" rx="2"/>`);
  out.push(`<line class="svx-rl" x1="${f(xm)}" y1="${f(y0 - 4.5)}" x2="${f(xm)}" y2="${f(y0 - 19)}"/><circle class="svx-rot" cx="${f(xm)}" cy="${f(y0 - 24)}" r="5"/>`);
}
function svxNorm180(a) { return ((a % 360) + 540) % 360 - 180; }
function svxAngleOf(M) { return Math.atan2(M.b, M.a) * 180 / Math.PI; }
/* ruotare attorno al centro: magnete di 1,5° sugli angoli retti, Ctrl lo spegne (a decimi), Maiusc a multipli di 15° */
function svxRotate(v, e, at) {
  const items = svkItems(v); if (!items.length) return;
  const U = svvUnion(items.map((it) => it.g.box)), C = [U[0] + U[2] / 2, U[1] + U[3] / 2];
  const a0 = Math.atan2(at.y - C[1], at.x - C[0]), cur = items.length === 1 ? svxAngleOf(items[0].g.M) : 0;
  let moved = false, dg = 0, R = null;
  svxBarHide(v);
  svkDrag(v, e, (ev) => {
    const q = svkPt(v, ev);
    if (!moved) { if (Math.hypot(q.X - at.X, q.Y - at.Y) < 3) return; moved = true; v.el.dataset.drag = 'rotate'; v.hov = null; }
    let g = svxNorm180((Math.atan2(q.y - C[1], q.x - C[0]) - a0) * 180 / Math.PI);
    if (ev.ctrlKey || ev.metaKey) g = Math.round(g * 10) / 10;
    else if (ev.shiftKey) g = Math.round((cur + g) / 15) * 15 - cur;
    else { const abs = cur + g, near = Math.round(abs / 90) * 90; g = Math.abs(abs - near) <= 1.5 ? near - cur : Math.round(g); }
    dg = g; R = new DOMMatrix().translate(C[0], C[1]).rotate(dg).translate(-C[0], -C[1]);
    for (const it of items) { const L = it.Minv.multiply(R).multiply(it.g.M); it.el.setAttribute('transform', `${it.orig ? `${it.orig} ` : ''}matrix(${L.a} ${L.b} ${L.c} ${L.d} ${L.e} ${L.f})`); }
    v.gMap = (p) => [R.a * p[0] + R.c * p[1] + R.e, R.b * p[0] + R.d * p[1] + R.f];
    v.svxMeas = items.length === 1 ? `${svxN(svxNorm180(cur + dg))}°` : `${dg > 0 ? '+' : ''}${svxN(dg)}°`; v.svxMeasUnder = true; svvOverlay(v);
  }, (cancel) => {
    v.gMap = null; items.forEach(svkRestore);
    if (!moved) { svvOverlay(v); svxBarPaint(v); return; }
    if (cancel || !R || Math.abs(dg) < 1e-6) { svvOverlay(v); return; }
    if (svxRotateBy(v, items, dg, C)) svxSay(v, `Rotazione di ${svgN(Math.abs(dg))}° in senso ${dg > 0 ? 'orario' : 'antiorario'}.`);
  });
}
function svxRotateBy(v, items, deg, C, o = {}) {
  const d = v.d, R = new DOMMatrix().translate(C[0], C[1]).rotate(deg).translate(-C[0], -C[1]);
  const n1 = items.length === 1 ? svgAt(d, items[0].p) : null, a = svgN(Math.abs(deg));
  return svkCommit(v, n1 ? `Ruotato ${svkQ(n1)} di ${a}°` : `Ruotati ${items.length} oggetti di ${a}°`, () => {
    for (const it of items) { const n = svgAt(d, it.p); if (!n) continue; const L = it.Minv.multiply(R).multiply(it.g.M); svgSet(d, it.p, { transform: svxRotWrite(svgA(n, 'transform'), L) }); }
  }, o);
}
/* la rotazione si scrive corta: rotate(a cx cy), e due rotazioni di fila con lo stesso centro diventano una sola */
function svxRotWrite(was, L) {
  const w = (was || '').trim(), pure = Math.abs(L.a - L.d) < 1e-6 && Math.abs(L.b + L.c) < 1e-6 && Math.abs(L.a * L.a + L.b * L.b - 1) < 1e-6;
  if (!pure) return `${w ? `${w} ` : ''}matrix(${[L.a, L.b, L.c, L.d, L.e, L.f].map(svkN4).join(' ')})`;
  const ang = Math.atan2(L.b, L.a) * 180 / Math.PI;
  if (Math.abs(ang) < 1e-6) return w || null;
  const det = (1 - L.a) * (1 - L.d) - L.b * L.c, cx = (L.e * (1 - L.d) + L.c * L.f) / det, cy = ((1 - L.a) * L.f + L.b * L.e) / det;
  const m = /\s*rotate\(\s*([-+\d.e]+)[\s,]+([-+\d.e]+)[\s,]+([-+\d.e]+)\s*\)\s*$/.exec(w);
  if (m && Math.abs(+m[2] - cx) < 0.01 && Math.abs(+m[3] - cy) < 0.01) {
    const s = svxNorm180(+m[1] + ang), head = w.slice(0, m.index).trim();
    if (Math.abs(s) < 0.005) return head || null;
    return `${head ? `${head} ` : ''}rotate(${svgN(s)} ${m[2]} ${m[3]})`;
  }
  return `${w ? `${w} ` : ''}rotate(${svgN(ang)} ${svgN(cx)} ${svgN(cy)})`;
}
function svxRotateSel(v, deg, o = {}) {
  const items = svkItems(v); if (!items.length) return false;
  const U = svvUnion(items.map((it) => it.g.box)), ok = svxRotateBy(v, items, deg, [U[0] + U[2] / 2, U[1] + U[3] / 2], o);
  if (ok) svxSay(v, `Rotazione di ${svgN(Math.abs(deg))}° in senso ${deg > 0 ? 'orario' : 'antiorario'}.`);
  return ok;
}

/* ——— blocca e nascondi (come il lucchetto e l'occhio dei Livelli) ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/layers.ts (Ctrl+Maiusc+L blocca, Ctrl+Maiusc+H nasconde)
function svxFree(v, p) { for (let i = 1; i <= p.length; i++) if (svgLocked(svgAt(v.d, p.slice(0, i)))) return false; return true; }
function svxFind(v, test) {
  const out = [], root = v.d.good && v.d.good.svg;
  const go = (n, p) => svgEls(n).forEach((k, i) => { const q = [...p, i]; if (!(q.length === 1 && svgLayerish(k)) && test(k)) out.push(q); go(k, q); });
  if (root) go(root, []);
  return out;
}
function svxCount(v, what) { return v.d.good ? svxFind(v, what === 'lock' ? svgLocked : svgHidden).length : 0; }
function svxLock(v) {
  if (!v.sel.length) return false; const d = v.d, list = v.sel.slice(), n1 = list.length === 1 ? svgAt(d, list[0]) : null;
  const ok = svkCommit(v, n1 ? `Bloccato ${svkQ(n1)}` : `Bloccati ${list.length} oggetti`, () => { svdNs(d, 'sodipodi'); for (const p of list) svgSet(d, p, { 'sodipodi:insensitive': 'true' }); return []; });
  if (ok) toast(`${n1 ? 'Bloccato' : `Bloccati ${list.length} oggetti`}: non si sceglie più. Si sblocca dal <b>+</b> dell'astuccio.`);
  svxMoreSync(); return ok;
}
function svxHide(v) {
  if (!v.sel.length) return false; const d = v.d, list = v.sel.slice(), n1 = list.length === 1 ? svgAt(d, list[0]) : null;
  const ok = svkCommit(v, n1 ? `Nascosto ${svkQ(n1)}` : `Nascosti ${list.length} oggetti`, () => { for (const p of list) { const n = svgAt(d, p); if (n) svgSet(d, p, svgPropEdits(d, n, 'display', 'none', false)); } return []; });
  svxMoreSync(); return ok;
}
function svxUnlockAll(v) {
  const list = svxFind(v, svgLocked); if (!list.length) { toast('Non c\'è niente di bloccato.'); return false; }
  const ok = svkCommit(v, list.length === 1 ? 'Sbloccato un oggetto' : `Sbloccati ${list.length} oggetti`, () => { for (const p of list) svgSet(v.d, p, { 'sodipodi:insensitive': null }); return list; });
  svxMoreSync(); return ok;
}
function svxShowAll(v) {
  const list = svxFind(v, svgHidden); if (!list.length) { toast('Non c\'è niente di nascosto.'); return false; }
  const ok = svkCommit(v, list.length === 1 ? 'Mostrato un oggetto' : `Mostrati ${list.length} oggetti`, () => { for (const p of list) { const n = svgAt(v.d, p); if (n) svgSet(v.d, p, svgPropEdits(v.d, n, 'display', null, false)); } return list; });
  svxMoreSync(); return ok;
}

/* ——— la sovrapposizione: griglia sotto, poi punti, penna, guide; la misura e la barretta in HTML ——— */
function svxOverlay(v, out, f) {
  const edit = v.mode === 'modifica' && v.good && !v.d.err;
  if (!edit) { svxBarHide(v); if (v.svxMeasEl) v.svxMeasEl.hidden = true; return; }
  if (v.nod && !(v.sel.length === 1 && svvK(v.sel[0]) === svvK(v.nod.p))) { v.nod = null; delete v.el.dataset.nodes; queueMicrotask(() => svvSide(v)); }
  svxGridDraw(v, out, f);
  svxNodesDraw(v, out, f);
  svxBezDraw(v, out, f);
  if (v.svxGuides) for (const [k, a, b0, b1] of v.svxGuides) {
    const A = k === 'v' ? svvScr(v, [a, b0]) : svvScr(v, [b0, a]), B = k === 'v' ? svvScr(v, [a, b1]) : svvScr(v, [b1, a]), ex = k === 'v' ? [0, 8] : [8, 0];
    out.push(`<line class="svx-guide" x1="${f(A[0] - ex[0])}" y1="${f(A[1] - ex[1])}" x2="${f(B[0] + ex[0])}" y2="${f(B[1] + ex[1])}"/>`);
    for (const Q of [A, B]) out.push(`<path class="svx-gx" d="M${f(Q[0] - 3)} ${f(Q[1] - 3)}l6 6m0-6l-6 6"/>`);
  }
  if (v.svxDot) { const [X, Y] = svvScr(v, v.svxDot); out.push(`<circle class="svx-snapdot" cx="${f(X)}" cy="${f(Y)}" r="4.5"/>`); }
  svxMeasPaint(v);
  svxBarPaint(v);
}
function svxGridDraw(v, out, f) {
  if (!SVX.grid.shown || !v.vb || !v.cw) return;
  let s = SVX.grid.step; while (s * v.z < 6) s *= 5;
  const x0 = -v.ox / v.z + v.vb[0], x1 = (v.cw - v.ox) / v.z + v.vb[0], y0 = -v.oy / v.z + v.vb[1], y1 = (v.ch - v.oy) / v.z + v.vb[1];
  let a = '', b = '';
  for (let i = Math.ceil(x0 / s); i * s <= x1; i++) { const X = f(svvScr(v, [i * s, 0])[0]), seg = `M${X} 0V${f(v.ch)}`; if (i % 5 === 0) b += seg; else a += seg; }
  for (let i = Math.ceil(y0 / s); i * s <= y1; i++) { const Y = f(svvScr(v, [0, i * s])[1]), seg = `M0 ${Y}H${f(v.cw)}`; if (i % 5 === 0) b += seg; else a += seg; }
  out.unshift(`<path class="svx-grid" d="${a}"/><path class="svx-grid svx-grid-big" d="${b}"/>`);
}
/* la cornice di ciò che è scelto, in coordinate della scena (o della radice), anche a metà di un gesto */
function svxSelBox(v, root) {
  const gs = v.sel.map((p) => v.geo.get(svvK(p))).filter(Boolean); if (!gs.length) return null;
  const all = gs.flatMap((g) => g.pts.map((q) => { const r = v.gMap ? v.gMap(q) : q; return root ? r : svvScr(v, r); }));
  const xs = all.map((q) => q[0]), ys = all.map((q) => q[1]);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
// HOOK: collegare qui apps/client/src/editors/spatial/painter/overlay.ts (segno `label`, le misure accanto al gesto); nel Completo Overlay::Measure e Distance del motore
function svxMeasPaint(v) {
  let txt = v.svxMeas || null, under = !!v.svxMeasUnder;
  if (!txt && v.el.dataset.drag === 'resize') { const R = svxSelBox(v, true); if (R) { txt = v.svxResizeMeas = `${svxN(R[2] - R[0])} × ${svxN(R[3] - R[1])}`; under = true; } }
  let el = v.svxMeasEl;
  if (!txt) { if (el) el.hidden = true; return; }
  if (!el) { el = v.svxMeasEl = document.createElement('div'); el.className = 'svx-meas'; el.setAttribute('aria-hidden', 'true'); v.stage.append(el); }
  if (el.textContent !== txt) el.textContent = txt;
  el.hidden = false;
  const B = under ? svxSelBox(v) : null; let x, y;
  if (B) { x = (B[0] + B[2]) / 2 - el.offsetWidth / 2; y = B[3] + 10; }
  else if (v.svxPtr) { x = v.svxPtr.X + 14; y = v.svxPtr.Y + 18; }
  else { el.hidden = true; return; }
  el.style.left = `${Math.round(clamp(x, 4, v.cw - el.offsetWidth - 4))}px`; el.style.top = `${Math.round(clamp(y, 4, v.ch - el.offsetHeight - 4))}px`;
}

/* ——— la barretta sopra la scelta, solo nel Semplice (nel Completo la D6 la esclude: le stesse azioni stanno nella
   barra destra, nel menu e nei tasti) ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/bar.ts (Semplice); nel Completo tools/properties.ts e tools/fields.ts
function svxBarHide(v) { if (v.svxBar) v.svxBar.hidden = true; }
function svxSelKind(v) { const N = v.nod, id = N && [...N.sel][0], z = id && svxNat(N, id); return z ? z.q.k : null; }
function svxBarPaint(v) {
  if (!v.stage) return;
  const H = SVG_HAND, show = !svxFull() && v.mode === 'modifica' && v.good && !v.d.err && v.sel.length >= 1 && !v.type && !v.bez && !v.drag && !v.svxPress && (H.tool === 'select' || H.tool === 'nodes');
  let bar = v.svxBar;
  if (!show) { if (bar) bar.hidden = true; return; }
  if (!bar) { bar = v.svxBar = document.createElement('div'); bar.className = 'svx-bar'; bar.setAttribute('role', 'toolbar'); bar.setAttribute('aria-label', 'Azioni sulla scelta'); bar.hidden = true; v.stage.append(bar); }
  const N = v.nod, n = svgAt(v.d, v.sel[0]), one = v.sel.length === 1, list = [];
  if (N) {
    const k = svxSelKind(v), none = !N.sel.size;
    list.push(['kind', k === 'corner' || !k ? 'svx-smooth' : 'svx-corner', k === 'corner' || !k ? 'Rendi curvo' : 'Rendi spigolo', none], ['rem', 'minus', 'Togli il punto', none], '|', ['done', 'check', 'Fine', false, true]);
  } else {
    if (one && n && SVX_EDITABLE.has(n.tag)) list.push(['nodes', 'svx-direct', 'Punti']);
    if (one && n && n.tag === 'text') list.push(['text', 'text', 'Scrivi']);
    list.push(['dup', 'svx-dup', 'Duplica'], ['rot', 'svx-rot', 'Ruota di 90°'], ['lock', 'lock', 'Blocca'], ['del', 'trash', 'Elimina'], '|', ['more', 'more', 'Altro']);
  }
  const sig = JSON.stringify(list);
  if (bar.dataset.sig !== sig) {
    bar.dataset.sig = sig;
    bar.innerHTML = list.map((b) => (b === '|' ? '<i class="svx-bsep"></i>' : `<button type="button" class="svx-bb${b[4] ? ' svx-bb-t' : ''}" data-svxb="${b[0]}" aria-label="${b[2]}"${b[4] ? '' : ` data-tip="${b[2]}"`}${b[3] ? ' disabled' : ''}${b[0] === 'more' ? ' aria-haspopup="menu"' : ''}>${ic(b[1], 18)}${b[4] ? `<span>${b[2]}</span>` : ''}</button>`)).join('');
  }
  const B = svxSelBox(v); if (!B) { bar.hidden = true; return; }
  const was = bar.hidden; bar.hidden = false;
  const w = bar.offsetWidth, h = bar.offsetHeight, sr = v.stage.getBoundingClientRect(), dr = v.dock && !v.dock.hidden ? v.dock.getBoundingClientRect() : null;
  const x = clamp((B[0] + B[2]) / 2 - w / 2, 6, Math.max(6, v.cw - w - 6));
  const hitsDock = (y) => dr && x < dr.right - sr.left && x + w > dr.left - sr.left && y < dr.bottom - sr.top && y + h > dr.top - sr.top;
  const up = B[1] - (N ? 14 : 38) - h, down = B[3] + 14;   /* sopra la manopola, o sotto la cornice */
  let y = [up, down].find((c) => c >= 6 && c + h <= v.ch - 6 && !hitsDock(c));
  if (y === undefined) y = clamp(up, 6, Math.max(6, v.ch - h - 6));
  bar.style.left = `${Math.round(x)}px`; bar.style.top = `${Math.round(y)}px`;
  if (was) tween(bar, [{ opacity: 0, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }], 140);
}
function svxBarDo(v, k, b, kb) {
  if (k === 'kind') svxNodeKind(v, svxSelKind(v) === 'corner' ? 'smooth' : 'corner');
  else if (k === 'rem') svxNodeDel(v);
  else if (k === 'done') { svxNodesClose(v); svxHintsNow(v); }
  else if (k === 'nodes') { svxNodesOpen(v, v.sel[0]); svxHintsNow(v); }
  else if (k === 'text') svkTextEdit(v, v.sel[0]);
  else if (k === 'dup') svkDuplicate(v);
  else if (k === 'rot') svxRotateSel(v, 90);
  else if (k === 'lock') svxLock(v);
  else if (k === 'del') svkDelete(v);
  else if (k === 'more') { const r = b.getBoundingClientRect(); svkMenu(v, { x: r.left, y: r.bottom + 4 }, kb); return; }
  svxBarPaint(v);
}
/* le voci in più del menu della scelta e di quello del vuoto */
function svxMenuMore(v) {
  const n = v.sel.length === 1 ? svgAt(v.d, v.sel[0]) : null, out = ['-'];
  if (n && SVX_EDITABLE.has(n.tag)) out.push({ t: 'Modifica i punti', i: 'svx-direct', hint: svxFull() ? 'A' : 'Invio', run: () => svxEdit(v, v.sel[0]) });
  out.push({ t: 'Ruota di 90°', i: 'svx-rot', hint: '}', run: () => svxRotateSel(v, 90) });
  out.push({ t: 'Blocca', i: 'lock', hint: 'Ctrl Maiusc L', run: () => svxLock(v) });
  out.push({ t: 'Nascondi', i: 'eyeoff', hint: 'Ctrl Maiusc H', run: () => svxHide(v) });
  if (svxFull() && n && n.tag !== 'path' && SVX_EDITABLE.has(n.tag)) out.push({ t: 'Diventa un tracciato', run: () => svxConvert(v) });
  return out;
}
function svxMenuEmpty(v) {
  const L = svxCount(v, 'lock'), Hh = svxCount(v, 'hide');
  return [...(L ? [{ t: `Sblocca tutto (${L})`, i: 'lock', hint: 'Ctrl Maiusc L', run: () => svxUnlockAll(v) }] : []),
    ...(Hh ? [{ t: `Mostra tutto (${Hh})`, i: 'eye', hint: 'Ctrl Maiusc H', run: () => svxShowAll(v) }] : []),
    { t: 'Griglia', check: SVX.grid.shown, hint: '#', run: () => svxGrid(v, !SVX.grid.shown) }];
}
/* quando la vista si ferma (si esce da Modifica, si cambia file): la penna si lascia senza salvare */
function svxQuiet(v) {
  if (v.bez) svxBezEnd(v, false); if (v.nod) svxNodesClose(v);
  svxBarHide(v); v.svxGuides = null; v.svxDot = null; v.svxMeas = null; v.svxT = null; v.svxPress = false;
  if (v.svxMeasEl) v.svxMeasEl.hidden = true;
}

/* ——— la barra destra: Rotazione, Punto, Allinea e distribuisci ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/properties.ts e tools/fields.ts; nel Completo completo/colonna.ts e completo/famiglie/tracciati/opzioni-punto.ts
function svxVals(v, its) { return { r: its.length === 1 && !v.nod ? Math.round(svxNorm180(svxAngleOf(its[0].g.M)) * 10) / 10 : undefined, ...svxNodeVals(v) }; }
function svxDesignMore(v, V, field) {
  const n = v.sel.length === 1 ? svgAt(v.d, v.sel[0]) : null, full = svxFull(); let h = '';
  if (V.r !== undefined) h += subHead('svg-design', 'rot', 'Rotazione', '') + `<div class="svd-grid" data-k="svg-design-grid-rot">${field('r', V.r)}</div>`;
  if (V.nx !== undefined) {
    h += subHead('svg-design', 'pt', 'Punto', '') + `<div class="svd-grid" data-k="svg-design-grid-pt">${field('nx', V.nx)}${field('ny', V.ny)}</div>`;
    if (full) h += `<div class="svx-kinds" role="group" aria-label="Tipo di punto" data-k="svg-design-kinds">${Object.entries(SVX_KIND).map(([k, t]) => `<button type="button" class="svx-kb" data-svx-kind="${k}" aria-pressed="${V.nk === k}">${ic(`svx-${k}`, 16)}<span>${t}</span></button>`).join('')}</div>`;
  }
  if (full && n && n.tag !== 'path' && SVX_EDITABLE.has(n.tag)) h += `<div class="svx-side-do" data-k="svg-design-convert"><button type="button" class="svx-sdo" data-svx-do="convert">Diventa un tracciato</button></div>`;
  if (full && v.sel.length >= 2 && !v.nod) {
    const b = (k, t, i, off) => `<button type="button" class="svx-ab" data-svx-al="${k}" aria-label="${t}" data-tip="${t}"${off ? ' disabled' : ''}>${ic(i, 18)}</button>`;
    h += subHead('svg-design', 'al', 'Allinea e distribuisci', '') + `<div class="svx-al" role="group" aria-label="Allinea e distribuisci" data-k="svg-design-al">${SVK_ALIGN.map(([k, t, i]) => b(k, t, i, false)).join('')}<i class="svx-asep"></i>${b('h', 'Distribuisci in orizzontale', 'svx-dist-h', v.sel.length < 3)}${b('v', 'Distribuisci in verticale', 'svx-dist-v', v.sel.length < 3)}</div>`;
  }
  return h;
}
function svxFieldApply(v, k, x) {
  if (!Number.isFinite(x)) return false;
  if (k === 'r') { const cur = svxVals(v, svkItems(v)).r; if (cur === undefined) return false; const dg = x - cur; if (Math.abs(dg) < 1e-6) return false; return svxRotateSel(v, dg, { join: `side-r:${svdSelKey(v)}`, wait: 900 }); }
  if (k === 'nx' || k === 'ny') return svxNodeTo(v, k, x);
  return false;
}
stackEl.addEventListener('click', (e) => {
  const v = svdOf(e); if (!v) return; let x;
  if ((x = e.target.closest('[data-svx-kind]'))) { svxNodeKind(v, x.dataset.svxKind); return; }
  if ((x = e.target.closest('[data-svx-al]'))) { if (!x.disabled) svkAlign(v, x.dataset.svxAl); return; }
  if (e.target.closest('[data-svx-do="convert"]')) svxConvert(v);
});

/* ——— i fili della vista (da svvMake, dopo svkWire) ——— */
function svxWire(v) {
  svxLetters(); v.el.dataset.ws = svxWs(); v.dock.dataset.ws = svxWs(); if (SVX.outline) v.el.dataset.outline = '';
  v.dock.addEventListener('click', (e) => { const b = e.target.closest('[data-svx="more"]'); if (b && !b.disabled) svxMorePop(v, b, e.detail === 0); });
  /* mentre si tiene premuto sul disegno la barretta si toglie di mezzo; torna al rilascio */
  v.stage.addEventListener('pointerdown', (e) => { if (e.target.closest && e.target.closest('.svx-bar, .pdk, .pdk-pop')) return; v.svxPress = true; svxBarHide(v); }, true);
  const release = () => { if (!v.svxPress) return; v.svxPress = false; requestAnimationFrame(() => svxBarPaint(v)); };
  v.stage.addEventListener('pointerup', release); v.stage.addEventListener('pointercancel', release);
  v.stage.addEventListener('pointermove', (e) => {
    const r = v.stage.getBoundingClientRect(); v.svxPtr = { X: e.clientX - r.left, Y: e.clientY - r.top };
    if (v.bez && !e.buttons) { v.bezHover = svkPt(v, e, r); if (!v.svxRaf) v.svxRaf = requestAnimationFrame(() => { v.svxRaf = 0; if (v.bez) svvOverlay(v); }); }
  });
  v.stage.addEventListener('pointerleave', () => { if (v.bez && v.bezHover) { v.bezHover = null; svvOverlay(v); } });
  /* doppio clic: la penna finisce (l'ultimo punto doppio si toglie); fra i punti già aperti del Completo, spigolo ↔ curva.
     In cattura, prima di svkDbl: così il doppio clic che apre i punti non cambia anche il tipo di quello vicino */
  v.stage.addEventListener('dblclick', (e) => {
    if (e.target.closest && e.target.closest(SVK_OWN)) return;
    if (v.bez) {
      const B = v.bez, n = B.n.length;
      if (n >= 2) { const a = svvScr(v, [B.n[n - 1].x, B.n[n - 1].y]), b = svvScr(v, [B.n[n - 2].x, B.n[n - 2].y]); if (Math.hypot(a[0] - b[0], a[1] - b[1]) <= 4) B.n.pop(); }
      svxBezEnd(v, true); e.stopImmediatePropagation(); return;
    }
    if (v.nod && svxFull()) {
      const id = svxNodeNear(v, e); if (!id) return;
      const z = svxNat(v.nod, id); v.nod.sel = new Set([id]); svxNodeKind(v, z && z.q.k === 'corner' ? 'smooth' : 'corner'); e.stopImmediatePropagation();
    }
  }, true);
  v.stage.addEventListener('click', (e) => { const b = e.target.closest && e.target.closest('.svx-bb'); if (b && !b.disabled) svxBarDo(v, b.dataset.svxb, b, e.detail === 0); });
}
