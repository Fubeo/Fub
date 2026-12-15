/* ——— v27 · l'astuccio rifatto per trovare tutto subito ———
   PER CHI IMPLEMENTA NELL'APP: questo file NON si copia, e nemmeno svx*, svk* o svz* degli altri file del
   simulatore. È un prototipo che mostra il comportamento; l'app lo costruisce con i suoi pezzi (i punti // HOOK:
   dicono dove). Il Completo usa gli strumenti, le lettere e i comandi del Motore del disegno: i dati vengono
   dall'indice vero (svg-k6.js ne è solo uno specchio generato).

   I pezzi:
   · l'astuccio: Semplice (caselle grandi, strumenti di Fub) e Completo (le caselle del motore, con la tendina degli
     strumenti fratelli); ≡ i menu del motore; «+» il cassetto con tutti gli strumenti; «Cerca» (Ctrl /)
   · la fila delle opzioni dello strumento in mano, sopra l'astuccio, con la scheda dello spessore (versione A)
   · i fogli che galleggiano: ricerca, ≡, cassetto, tendina, «Tutto per questa scelta», la finestra Ruota
   · la banda in fondo (spazio, zoom, angolo, coordinate, aggancio, viste)
   · il foglio vuoto, la pastiglia delle misure mentre si sposta, Alt per lasciare una copia, Ctrl D per ripetere
   · nel Design: le azioni rapide sopra le proprietà e, senza scelta, il foglio coi colori usati */

const SVZ = {
  eng: null, id: null, busy: false, cur: {}, scur: {}, unit: { simple: 'px', full: 'pt' },
  mine: { full: [], simple: [] }, recent: [], wmine: [0.5, 1, 2, 4, 8, 16], keep: false, last: null,
  lev: 'media', sides: 6, points: 5, radius: 12, markS: 14, penS: 3, ptr: null,
};
try {
  const o = JSON.parse(localStorage.getItem('fub.sim.svz') || '{}');
  for (const k of ['unit', 'mine', 'recent', 'wmine', 'keep', 'lev', 'sides', 'points', 'radius', 'cur', 'scur']) if (o[k] !== undefined) SVZ[k] = o[k];
} catch (x) { /* niente memoria: si parte dai valori di sempre */ }
function svzSave() {
  try { const { unit, mine, recent, wmine, keep, lev, sides, points, radius, cur, scur } = SVZ; localStorage.setItem('fub.sim.svz', JSON.stringify({ unit, mine, recent, wmine, keep, lev, sides, points, radius, cur, scur })); } catch (x) { /* pazienza */ }
}

/* ——— gli strumenti nuovi del Semplice (e i loro gemelli del Completo) ——— */
Object.assign(I, {
  'svz-rrect': ['M8 5h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V8a3 3 0 0 1 3-3z'],
  'svz-poly': ['M12 4.5l7 4v7l-7 4-7-4v-7z'],
  'svz-star': ['M12 4.5l2.3 4.7 5.2.75-3.75 3.65.9 5.15L12 16.3l-4.65 2.45.9-5.15L4.5 9.95l5.2-.75z'],
  'svz-pip': ['M13.5 7.5l3 3', 'M15.4 4.6a2.1 2.1 0 0 1 3 3L16.9 9.1l-3-3z', 'M14.2 8.8l-7.7 7.7v2.5H9l7.7-7.7'],
});
Object.assign(SVK_TOOLS, {
  mark: ['highlighter', 'Evidenziatore', 'Maiusc P'], rrect: ['svz-rrect', 'Rettangolo arrotondato', ''],
  poly: ['svz-poly', 'Poligono', ''], star: ['svz-star', 'Stella', ''], drop: ['svz-pip', 'Contagocce', 'I'],
});
for (const k of ['mark', 'rrect', 'poly', 'star', 'drop']) SVX_BASE[k] = SVK_TOOLS[k].slice();
for (const k of ['mark', 'rrect', 'poly', 'star']) SVK_DRAW.add(k);
Object.assign(SVK_FAMILY, { rrect: 'shape', poly: 'shape', star: 'shape' });
Object.assign(SVK_MADE, { mark: 'Tratto di evidenziatore', rrect: 'Disegnato un rettangolo arrotondato', poly: 'Disegnato un poligono', star: 'Disegnata una stella' });
Object.assign(SVX_NAMES.simple, { pen: ['Inchiostro', 'P'], mark: ['Evidenziatore', 'Maiusc P'], rrect: ['Rettangolo arrotondato', ''], poly: ['Poligono', ''], star: ['Stella', ''], drop: ['Contagocce', 'I'] });
{
  const n6 = (id) => [SVK6[id] ? SVK6[id].n : id, SVK6[id] ? SVK6[id].k : ''];
  Object.assign(SVX_NAMES.full, { mark: n6('blobBrush'), rrect: n6('roundedRectangle'), poly: n6('polygon'), star: n6('star'), drop: n6('eyedropper') });
}
const SVZ_SHAPES = new Set(['rect', 'rrect', 'ellipse', 'poly', 'star']);

/* Completo: quale strumento del simulatore fa le veci di uno strumento del motore. Gli altri si scelgono e si
   vedono (la casella si accende), ma il gesto resta quello di Selezione: nell'app lo fa il motore. */
// HOOK: collegare qui apps/client/src/editors/spatial/completo (gli strumenti veri del motore, per id)
const SVZ_SIM = {
  selection: 'select', groupSelection: 'select', directSelection: 'nodes', pen: 'bezier',
  pencil: 'pen', ink: 'pen', paintbrush: 'pen', blobBrush: 'mark', eraser: 'eraser',
  rectangle: 'rect', roundedRectangle: 'rrect', ellipse: 'ellipse', polygon: 'poly', star: 'star', lineSegment: 'line',
  type: 'text', eyedropper: 'drop', hand: 'hand', zoom: 'zoom',
};
/* Semplice: le caselle di Fub ('|' è un separatore) */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/toolbar.ts
const SVZ_SS = [
  { slot: 'select', tools: ['select'] }, { slot: 'hand', tools: ['hand'] }, '|',
  { slot: 'shape', n: 'Forme', tools: ['rect', 'rrect', 'ellipse', 'poly', 'star'] }, { slot: 'line', n: 'Linee', tools: ['line', 'arrow'] },
  { slot: 'pen', n: 'Penne', tools: ['pen', 'mark'] }, { slot: 'eraser', tools: ['eraser'] }, { slot: 'text', tools: ['text'] }, { slot: 'drop', tools: ['drop'] },
];
const SVZ_SEP6 = new Set(['lasso', 'eraser', 'type', 'shapeBuilder', 'eyedropper']);
const svzFull = () => svxWs() === 'full';
const svzWs = () => svxWs();
const svzFold = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const svzNum = (x) => String(Math.round(x * 100) / 100).replace('.', ',');

function svzSlots(full) { return full ? SVK6_SLOTS : SVZ_SS.filter((s) => s !== '|'); }
function svzSlotOf(id, full) { return svzSlots(full).find((s) => s.tools.includes(id)) || null; }
function svzSlotTool(s, full) {
  const map = full ? SVZ.cur : SVZ.scur, t = map[s.slot];
  return t && s.tools.includes(t) ? t : s.tools[0];
}
function svzT(id, full, size = 20) {
  if (full) { const T = SVK6[id]; return T ? { n: T.n, k: T.k, icon: T.svg, g: T.g } : null; }
  const T = SVK_TOOLS[id]; return T ? { n: T[1], k: T[2], icon: ic(T[0], size) } : null;
}
/* lo strumento del motore che corrisponde a quello del simulatore in mano */
function svzInv(t) {
  if (SVZ.id && SVZ_SIM[SVZ.id] === t) return SVZ.id;
  for (const id of Object.values(SVZ.cur)) if (SVZ_SIM[id] === t) return id;
  return Object.keys(SVZ_SIM).find((id) => SVZ_SIM[id] === t) || null;
}
/* chiamata da svkTool appena cambia lo strumento */
function svzToolSet(t, was) {
  SVZ.last = null;
  const st = SVG_HAND.style;
  if (was === 'mark' && t !== 'mark') { SVZ.markS = st.s; st.s = SVZ.penS; } else if (t === 'mark' && was !== 'mark') { SVZ.penS = st.s; st.s = SVZ.markS; }
  if (!SVZ.busy) { SVZ.eng = null; SVZ.id = svzInv(t); }
  if (SVZ.id) { const s = svzSlotOf(SVZ.id, true); if (s) SVZ.cur[s.slot] = SVZ.id; }
  const ss = svzSlotOf(t, false); if (ss) SVZ.scur[ss.slot] = t;
}
/* Completo: scegliere uno strumento del motore per id */
function svzEngine(v, id) {
  const sim = SVZ_SIM[id], s = svzSlotOf(id, true); if (!SVK6[id]) return;
  if (s) SVZ.cur[s.slot] = id;
  SVZ.busy = true; SVZ.id = id; SVZ.eng = sim ? null : id;
  try { svkTool(v, sim || 'select'); } finally { SVZ.busy = false; }
  if (!sim) toast(`<b>${esc(SVK6[id].n)}</b>: nell'app lo fa il Motore del disegno · qui si vede soltanto.`, { log: false });
  for (const x of svvLive) svkPaint(x);
  svzSave();
}
function svzPick(v, id) { if (svzFull()) svzEngine(v, id); else svkTool(v, id); svzSave(); }

/* ——— l'astuccio ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/toolbar.ts (Semplice) e tools/editor/chrome/fila-motore.ts (Completo)
function svzDockHtml(v, full, dead) {
  const H = SVG_HAND, out = [];
  if (full) out.push(`<button type="button" class="pdk-b" data-svz="menu" aria-haspopup="menu" aria-label="Menu del disegno" data-tip="Menu del disegno|File, Modifica, Oggetto, Testo, Selezione, Effetto, Visualizza">${ic('menu', 20)}</button><i class="pdk-sep"></i>`);
  const list = full ? SVK6_SLOTS : SVZ_SS;
  for (const s of list) {
    if (s === '|') { out.push('<i class="pdk-sep"></i>'); continue; }
    const id = svzSlotTool(s, full), T = svzT(id, full); if (!T) continue;
    const on = full ? SVZ.id === id : H.tool === id, eng = full && SVZ.eng === id, more = s.tools.length > 1;
    const tip = `${T.n}|${T.k}${more ? `|Tieni premuto, tasto destro o ↑: gli altri ${s.tools.length - 1}` : ''}`;
    out.push(`<button type="button" class="pdk-b" data-svz-t="${s.slot}" aria-pressed="${on}"${eng ? ' data-eng=""' : ''}${more ? ' aria-haspopup="menu"' : ''} aria-label="${esc(T.n)}${more ? ' (altri strumenti)' : ''}" data-tip="${esc(tip)}"${dead && id !== 'hand' ? ' disabled' : ''}>${T.icon}${more ? '<i class="pdk-more"></i>' : ''}</button>`);
    if (full && SVZ_SEP6.has(s.slot)) out.push('<i class="pdk-sep"></i>');
  }
  const mine = SVZ.mine[full ? 'full' : 'simple'].filter((id) => svzT(id, full));
  if (mine.length) {
    out.push('<i class="pdk-sep"></i><span class="pdk-g svz-mine" role="group" aria-label="Fissati da te">');
    for (const id of mine) { const T = svzT(id, full), on = full ? SVZ.id === id : H.tool === id; out.push(`<button type="button" class="pdk-b" data-svz-tool="${id}" aria-pressed="${on}" aria-label="${esc(T.n)}" data-tip="${esc(`${T.n}|${T.k}|Fissato da te · tasto destro per toglierlo`)}">${T.icon}</button>`); }
    out.push('</span>');
  }
  const tail = [];
  if (full) {
    const st = H.style, c1 = st.fill === 'vuoto' ? 'transparent' : svkInk(st.f || st.c, v), c2 = st.sn ? 'transparent' : svkInk(st.c, v);   /* v28: riempimento e contorno separati */
    tail.push(`<button type="button" class="pdk-b svz-fs" data-svz="fs" data-t="${svcTgt()}" aria-haspopup="dialog" aria-label="Riempimento e contorno" data-tip="Riempimento e contorno|di ciò che disegni" style="--c1:${c1};--c2:${c2}"><i class="svz-fs-f"${st.fill === 'vuoto' ? ' data-none=""' : ''}></i><i class="svz-fs-s"${st.sn ? ' data-none=""' : ''}></i></button>`);
  }
  tail.push(`<button type="button" class="pdk-b svx-plus" data-svz="all" aria-haspopup="dialog" aria-label="Tutti gli strumenti" data-tip="Tutti gli strumenti|${full ? `${Object.keys(SVK6).length} del motore` : 'e il passaggio al Completo'}">${ic('plus', 20)}</button>`);
  tail.push(`<button type="button" class="pdk-b svz-cerca" data-svz="search" aria-haspopup="dialog" aria-label="Cerca uno strumento o un comando" data-tip="Cerca uno strumento o un comando|Ctrl /">${ic('search', 17)}<span>Cerca</span><kbd>Ctrl /</kbd></button>`);
  return [out.join(''), tail.join('')];   /* la coda (colori, «+», Cerca) resta sempre in vista, anche quando le caselle scorrono */
}
function svzDockPaint(v) {   /* in coda a svkPaint */
  const full = svzFull(), H = SVG_HAND, d = v.d, dead = !!d.err || !d.good;
  if (full && !SVZ.eng && SVZ_SIM[SVZ.id] !== H.tool) { SVZ.id = svzInv(H.tool); if (SVZ.id) { const s = svzSlotOf(SVZ.id, true); if (s) SVZ.cur[s.slot] = SVZ.id; } }
  v.dock.classList.toggle('svz-big', !full);
  const sc = $('.svz-scroll', v.dock); if (!sc) return;
  const sig = [full, H.tool, SVZ.id, SVZ.eng, dead, JSON.stringify(full ? SVZ.cur : SVZ.scur), SVZ.mine[full ? 'full' : 'simple'].join(','), full ? `${H.style.c}|${H.style.fill}|${v.el.dataset.paper}` : ''].join('|');
  let tl = $('.svz-tail', v.dock);
  if (!tl) { tl = document.createElement('span'); tl.className = 'svz-tail'; ($('.svz-arr[data-svz="r"]', v.dock) || sc).after(tl); }
  if (sc.dataset.sig !== sig) { sc.dataset.sig = sig; const [a, b] = svzDockHtml(v, full, dead); sc.innerHTML = a; tl.innerHTML = '<i class="pdk-sep"></i>' + b; requestAnimationFrame(() => svzNarrow(v)); }
  svzOptsPaint(v);
  svzBandPaint(v);
  svzEmptyPaint(v);
  if (typeof svbSync === 'function') svbSync(v);
}
/* troppo stretto: le caselle scorrono e compaiono le frecce */
function svzNarrow(v) {
  const dk = v.dock, sc = $('.svz-scroll', dk); if (!sc || dk.hidden || !v.stage.clientWidth) return;
  const side = PDF_HAND.side !== 'basso';
  delete dk.dataset.narrow; for (const a of $$('.svz-arr', dk)) a.hidden = true;
  const need = side ? dk.offsetHeight : dk.offsetWidth, room = side ? v.stage.clientHeight : v.stage.clientWidth;
  if (need > room - 24) { dk.dataset.narrow = ''; for (const a of $$('.svz-arr', dk)) a.hidden = false; svzArrEnds(v); }
  svzOptsPlace(v);
}
function svzArrEnds(v) {   /* la freccia verso un capo già raggiunto si spegne */
  const sc = $('.svz-scroll', v.dock); if (!sc) return;
  const side = PDF_HAND.side !== 'basso', at = side ? sc.scrollTop : sc.scrollLeft, max = side ? sc.scrollHeight - sc.clientHeight : sc.scrollWidth - sc.clientWidth;
  const l = $('.svz-arr[data-svz="l"]', v.dock), r = $('.svz-arr[data-svz="r"]', v.dock);
  if (l) l.disabled = at <= 1; if (r) r.disabled = at >= max - 1;
}
function svzCasa(v, id, cmd) {   /* fa pulsare dove la cosa abita, così la prossima volta la si trova da sé */
  let b = null;
  if (!cmd) {
    const full = svzFull(), s = svzSlotOf(id, full);
    b = $(`[data-svz-tool="${id}"]`, v.dock) || (s && $(`[data-svz-t="${s.slot}"]`, v.dock)) || $('[data-svz="all"]', v.dock);
  } else if (cmd.startsWith('menu')) b = $('[data-svz="menu"]', v.dock) || $('[data-svz="search"]', v.dock);
  else if (cmd === 'banda' && v.svzBand) b = $('[data-svzb="views"]', v.svzBand);
  if (!b) return;
  if (b.closest('.svz-scroll')) b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  b.classList.add('svz-casa'); setTimeout(() => b.classList.remove('svz-casa'), 1200);
}

function svzDockClick(v, e) {
  const kb = e.detail === 0;
  if (v.svzHeld) { v.svzHeld = false; return; }
  const arr = e.target.closest('.svz-arr');
  if (arr) { const sc = $('.svz-scroll', v.dock), dir = arr.dataset.svz === 'l' ? -1 : 1; if (PDF_HAND.side === 'basso') sc.scrollBy({ left: dir * 180 }); else sc.scrollBy({ top: dir * 180 }); return; }
  const t = e.target.closest('[data-svz-t]');
  if (t && !t.disabled) { svzSlotClick(v, t, kb); return; }
  const m = e.target.closest('[data-svz-tool]');
  if (m) { svzPick(v, m.dataset.svzTool); return; }
  const b = e.target.closest('[data-svz]'); if (!b || b.disabled) return;
  const k = b.dataset.svz;
  if (k === 'menu') svzMenu(v, b);
  else if (k === 'all') svzDrawer(v, b);
  else if (k === 'search') svzSearch(v, b);
  else if (k === 'fs') svzColorPop(v, b, true);
}
function svzSlotClick(v, b, kb) {
  const full = svzFull(), s = svzSlots(full).find((x) => x.slot === b.dataset.svzT); if (!s) return;
  const id = svzSlotTool(s, full), on = full ? SVZ.id === id : SVG_HAND.tool === id;
  if (on && s.tools.length > 1) { svzFly(v, b, s, kb); return; }
  svzPick(v, id);
}

/* ——— i fogli che galleggiano ——— */
/* come i pannelli di Fub (ui/motion.ts): entrano di 4 px dal lato del bottone con la molla snap; escono lasciando
   un'immagine ferma che si stringe un poco e sbiadisce in 140 ms (swap). Con il movimento ridotto: niente. */
function svzLeave(el, dy) {
  if (!el) return;
  if (reduced() || !el.isConnected) { el.remove(); return; }
  el.inert = true; el.setAttribute('aria-hidden', 'true'); el.style.pointerEvents = 'none'; el.classList.add('svz-leaving');
  for (const n of el.querySelectorAll('[id]')) n.removeAttribute('id');
  for (const a of el.getAnimations()) a.cancel();
  done(tween(el, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateY(${dy / 2}px) scale(0.98)` }], 140, 'cubic-bezier(0.25,0.1,0.25,1)', { fill: 'forwards' }), () => el.remove());
}
function svzFloatOff(v, refocus) {
  if (!v.svzF) return;
  const by = v.svzFBy, el = v.svzF; v.svzF = null; v.svzFBy = null; svzLeave(el, el._dy || -4);
  if (by) by.removeAttribute('aria-expanded');
  if (refocus && by && by.isConnected) by.focus({ preventScroll: true });
}
function svzFloat(v, kind, cls, html, anchor, o = {}) {
  const same = v.svzF && v.svzF.dataset.kind === kind && v.svzFBy === anchor && !o.again;
  svzFloatOff(v); pdkPopOff(v); closeMenu(); hideTip();
  if (same) return null;
  const host = o.host || v.stage, el = document.createElement('div');
  el.className = `context-menu svz-float ${cls}`; el.dataset.kind = kind; el.setAttribute('role', o.role || 'dialog'); el.setAttribute('aria-label', o.label || '');
  el.innerHTML = html; host.append(el); v.svzF = el; v.svzFBy = anchor || null;
  if (anchor) anchor.setAttribute('aria-expanded', 'true');
  el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  el.addEventListener('pointerdown', (e) => e.stopPropagation());
  el.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Escape') { e.preventDefault(); svzFloatOff(v, true); return; }
    if (o.keys) o.keys(e);
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      const list = $$('button:not([aria-disabled="true"])', el).filter((b) => b.offsetParent); const i = list.indexOf(document.activeElement);
      e.preventDefault(); const n = list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1) + (i < 0 && e.key === 'ArrowUp' ? 1 : 0)) % list.length]; if (n) n.focus();
    }
  });
  el.addEventListener('click', (e) => { e.stopPropagation(); if (o.click) o.click(e); });
  svzPlace(v, el, anchor, o.how);
  const dy = el._dy = anchor && anchor.isConnected && el.getBoundingClientRect().top < anchor.getBoundingClientRect().top ? 4 : -4;   /* sopra il bottone: sale da lui */
  spring(el, 'snap', (q) => ({ opacity: o01(q), transform: `translateY(${(dy * (1 - q)).toFixed(2)}px)` }));
  return el;
}
function svzPlace(v, el, anchor, how) {
  const host = el.parentElement, hr = host.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, W = hr.width, Hh = hr.height;
  let x, y;
  if (anchor && how !== 'center') {
    const r = anchor.getBoundingClientRect(), side = anchor.closest('.pdk') ? PDF_HAND.side : how === 'left' ? 'destra' : 'basso';
    if (side === 'sinistra') { x = r.right - hr.left + 10; y = r.top - hr.top + r.height / 2 - h / 2; }
    else if (side === 'destra') { x = r.left - hr.left - w - 10; y = r.top - hr.top + (how === 'left' ? 0 : r.height / 2 - h / 2); }
    else { x = r.left - hr.left + r.width / 2 - w / 2; y = r.top - hr.top - h - 10; if (y < 8) y = r.bottom - hr.top + 8; }
  } else {
    x = (W - w) / 2;
    if (host === v.stage && PDF_HAND.side === 'basso' && !v.dock.hidden) { const top = v.svzO && !v.svzO.hidden ? v.svzO.getBoundingClientRect().top : v.dock.getBoundingClientRect().top; y = top - hr.top - h - 12; }
    else y = (Hh - h) * 0.28;
  }
  el.style.left = `${Math.round(clamp(x, 8, Math.max(8, W - w - 8)))}px`; el.style.top = `${Math.round(clamp(y, 8, Math.max(8, Hh - h - 8)))}px`;
}

/* la tendina di una casella: gli strumenti fratelli, con «Tieni aperta» */
function svzFly(v, b, s, kb) {
  const full = svzFull(), cur = svzSlotTool(s, full), name = full ? SVK6[s.tools[0]] && s.n || s.slot : s.n || SVK_TOOLS[s.tools[0]][1];
  const mine = SVZ.mine[full ? 'full' : 'simple'];
  const rows = s.tools.map((id) => { const T = svzT(id, full, 16); if (!T) return ''; const pinned = mine.includes(id);
    return `<button type="button" role="menuitem" data-svz-pick="${id}"${id === cur ? ' class="svz-cur"' : ''}>${T.icon}<span>${esc(T.n)}</span>${T.k ? `<kbd>${esc(T.k)}</kbd>` : ''}<i class="svz-pin" data-svz-pin="${id}"${pinned ? ' data-on=""' : ''}>${pinned ? 'Fissato' : 'Fissa'}</i></button>`; }).join('');
  const el = svzFloat(v, 'fly', 'svz-fly', `<div class="svz-flyh"><b>${esc(name)}</b><span>${s.tools.length}</span><button type="button" class="set-btn" data-svz-keep aria-pressed="${SVZ.keep}" data-tip="La tendina resta aperta anche dopo una scelta">Tieni aperta</button></div>${rows}`, b, {
    role: 'menu', label: name,
    click: (e) => {
      if (e.target.closest('[data-svz-keep]')) { SVZ.keep = !SVZ.keep; e.target.closest('[data-svz-keep]').setAttribute('aria-pressed', String(SVZ.keep)); svzSave(); return; }
      if (svzPinClick(v, e)) return;
      const r = e.target.closest('[data-svz-pick]'); if (!r) return;
      svzPick(v, r.dataset.svzPick);
      if (SVZ.keep) { for (const x of $$('[data-svz-pick]', v.svzF)) x.classList.toggle('svz-cur', x === r); } else svzFloatOff(v, true);
    },
  });
  if (el) { const f = $('.svz-cur', el) || $('[data-svz-pick]', el); if (f) f.focus({ preventScroll: true }); }
}
function svzPinClick(v, e) {
  const p = e.target.closest('[data-svz-pin]'); if (!p) return false;
  const id = p.dataset.svzPin;
  if (typeof svbTogglePin === 'function') {
    const on = svbTogglePin(v, 'tool:' + id);
    p.toggleAttribute('data-on', on); p.textContent = on ? 'Fissato' : 'Fissa';
    return true;
  }
  const ws = svzFull() ? 'full' : 'simple', list = SVZ.mine[ws], i = list.indexOf(id);
  if (i >= 0) list.splice(i, 1); else { list.push(id); if (list.length > 6) list.shift(); }
  const on = list.includes(id); p.toggleAttribute('data-on', on); p.textContent = on ? 'Fissato' : 'Fissa';
  svzSave(); for (const x of svvLive) svkPaint(x);
  if (on) svzCasa(v, id);
  return true;
}

/* ——— i comandi del motore: righe, posti, ciò che il simulatore sa fare davvero ——— */
/* I tasti del motore che prenderebbero un tasto di Fub (cambiare scheda Ctrl 1…8, cercare Ctrl F, la tavolozza,
   i pannelli, il vault, la barra laterale): qui hanno un SEGNAPOSTO libero, scelto vicino a Illustrator (la stessa
   cifra con Maiusc; Alt al posto di Maiusc). Restano del disegno solo i tasti dello zoom (Ctrl 0, Ctrl =, Ctrl −),
   come nella Lavagna (ADR 0223). Segnaposto in attesa del verdetto, controllati contro shell-keys.generated.ts,
   i tasti dell'editor del disegno e quelli del motore.
   // HOOK: collegare qui apps/client/src/editors/spatial/completo/tasti.ts (risolviTasti: un tasto di Fub copre il
   // comando del motore; questi segnaposto entrano come modifiche di serie, sotto quelle dell'utente in draw.keys). */
const SVZ_TASTI_FUB = {
  'view.actualSize': 'Maiusc 0', 'object.lock': 'Ctrl Maiusc 2', 'object.hide': 'Ctrl Maiusc 3', 'pathfinder.repeat': 'Ctrl Maiusc 4',
  'view.guides.make': 'Ctrl Maiusc 5', 'select.reselect': 'Ctrl Maiusc 6', 'object.clippingMask.make': 'Ctrl Maiusc 7',
  'object.compoundPath.make': 'Ctrl Maiusc 8', 'edit.pasteInFront': 'Ctrl Alt F', 'file.place': 'Ctrl Alt P',
  'effect.applyLast': 'Ctrl Alt E', 'type.createOutlines': 'Ctrl Alt O', 'view.boundingBox': 'Ctrl Alt Maiusc H', 'object.blend.make': 'Ctrl Alt M',
  'appearance.addFill': 'Ctrl Maiusc /',   /* Ctrl / è la ricerca dei comandi dell'editor di Fub */
};
for (const r of SVZ_IX) if (SVZ_TASTI_FUB[r[0]]) r[4] = SVZ_TASTI_FUB[r[0]];
const SVZ_IXM = new Map(SVZ_IX.map((r) => [r[0], r]));
const SVZ_ALIGN = { horizontalLeft: 'left', horizontalCenter: 'center', horizontalRight: 'right', verticalTop: 'top', verticalCenter: 'mid', verticalBottom: 'bottom', distributeHorizontalCenter: 'h', distributeHorizontalSpace: 'h', distributeVerticalCenter: 'v', distributeVerticalSpace: 'v' };
// HOOK: collegare qui apps/client/src/editors/spatial/completo/comandi.ts (eseguire un comando dell'indice per id)
const SVZ_DO = {
  'edit.duplicate': (v) => svkDuplicate(v), 'edit.clear': (v) => svkDelete(v),
  'object.group': (v) => svkGroup(v), 'object.ungroup': (v) => svkUngroup(v),
  'object.arrange.bringToFront': (v) => svkOrder(v, Infinity), 'object.arrange.bringForward': (v) => svkOrder(v, 1),
  'object.arrange.sendBackward': (v) => svkOrder(v, -1), 'object.arrange.sendToBack': (v) => svkOrder(v, -Infinity),
  'object.lock': (v) => svxLock(v), 'object.hide': (v) => svxHide(v), 'object.unlockAll': (v) => svxUnlockAll(v), 'object.showAll': (v) => svxShowAll(v),
  'select.all': (v) => svkSelectAll(v), 'select.inverse': (v) => svkInvert(v), 'select.none': (v) => svvSelect(v, []),
  'select.same.fillAndStroke': (v) => svkSimilar(v), 'select.same.appearance': (v) => svkSimilar(v),
  'view.grid': (v) => svxGrid(v, !SVX.grid.shown), 'view.snapToGrid': (v) => svxSnap(v, !SVX.grid.snap, true),
  'view.outline': (v) => svxOutline(v, !SVX.outline),
  'view.smartGuides': (v) => { SVX.guides = !SVX.guides; svxMoreSync(); svzBandPaint(v); toast(SVX.guides ? 'Guide sensibili accese.' : 'Guide sensibili spente.', { log: false }); },
  'view.fitAll': (v) => svvFit(v, true), 'view.fitArtboard': (v) => svvFit(v, true),
  'view.actualSize': (v) => svvZoomTo(v, v.u, undefined, undefined, true),
  'view.zoomIn': (v) => svvZoomStep(v, 1), 'view.zoomOut': (v) => svvZoomStep(v, -1),
  'object.transformAgain': (v) => svzRepeat(v), 'object.rotate': (v) => svzRotateDlg(v),
};
for (const [k, how] of Object.entries(SVZ_ALIGN)) SVZ_DO[`align.${k}`] = (v) => svkAlign(v, how);
const svzNeedSel = (id) => /^(object\.|align\.|select\.same\.|edit\.(duplicate|cut|copy|clear))/.test(id) && !['object.unlockAll', 'object.showAll', 'object.transformAgain'].includes(id);
function svzWhere(posto) {
  const p = posto.split('/'); if (p[0] === 'menu' || p[0] === 'ispettore') p.shift();
  return p.map((s) => SVZ_NOMI[s] || (s[0].toUpperCase() + s.slice(1))).join(' › ');
}
function svzLabel(r) {
  const p = r[3].split('/'), last = p[p.length - 1];
  return ['blocca', 'nascondi', 'uguale'].includes(last) && p.length > 2 ? `${SVZ_NOMI[last]}: ${r[1]}` : r[1];
}
let svzRowsC = null;
function svzCmdRows() {
  if (svzRowsC) return svzRowsC;
  svzRowsC = SVZ_IX.filter((r) => r[6] !== 's' && r[3] !== 'interno').map((r) => ({
    kind: r[3].startsWith('ispettore/design') ? 'design' : 'cmd', id: r[0], it: svzLabel(r), en: r[2], where: svzWhere(r[3]), posto: r[3], key: r[4], dlg: !!r[5] && !/(…|\.\.\.)$/.test(r[1]),
  }));
  return svzRowsC;
}
function svzToolRows(full) {
  if (full) return Object.keys(SVK6).map((id) => ({ kind: 'tool', id, it: SVK6[id].n, en: id, where: SVK6[id].g, key: SVK6[id].k }));
  return svzSlots(false).flatMap((s) => s.tools).map((id) => ({ kind: 'tool', id, it: SVK_TOOLS[id][1], en: id, where: 'Strumenti', key: SVK_TOOLS[id][2] }));
}
function svzRun(v, r) {
  if (r.kind === 'tool') { svzPick(v, r.id); svzCasa(v, r.id); }
  else {
    if (svzNeedSel(r.id) && !v.sel.length) return false;
    const f = SVZ_DO[r.id];
    if (f) f(v); else toast(`<b>${esc(r.it)}</b>: nell'app lo fa il Motore del disegno · qui si vede soltanto.`, { log: false });
    svzCasa(v, null, r.posto);
  }
  SVZ.recent = [`${r.kind}:${r.id}`, ...SVZ.recent.filter((x) => x !== `${r.kind}:${r.id}`)].slice(0, 6); svzSave();
  return true;
}
function svzRowHtml(v, r, i, q) {
  const off = r.kind !== 'tool' && svzNeedSel(r.id) && !v.sel.length, full = svzFull();
  let name = esc(r.it);
  if (q) { const f = svzFold(r.it), j = f.indexOf(q); if (j >= 0) name = `${esc(r.it.slice(0, j))}<mark>${esc(r.it.slice(j, j + q.length))}</mark>${esc(r.it.slice(j + q.length))}`; }
  const icon = r.kind === 'tool' ? (svzT(r.id, full, 16) || {}).icon || '' : '';
  const pin = r.kind === 'tool' ? `<i class="svz-pin" data-svz-pin="${r.id}"${SVZ.mine[full ? 'full' : 'simple'].includes(r.id) ? ' data-on="">Fissato' : '>Fissa'}</i>` : '';
  const eng = r.kind !== 'tool' && !SVZ_DO[r.id];
  return `<button type="button" role="option" data-svzr="${i}"${off ? ' aria-disabled="true"' : ''}${eng ? ' data-eng=""' : ''}>${icon}<span>${name}${r.dlg ? '…' : ''}</span>`
    + `${off ? '<i class="svz-why">scegli qualcosa</i>' : `<span class="svz-where">${esc(r.where)}</span>`}${r.key ? `<kbd>${esc(r.key)}</kbd>` : ''}${pin}</button>`;
}

/* ——— la ricerca (Ctrl /) ——— */
function svzSearch(v, anchor) {
  const full = svzFull();
  const html = `<div class="svz-sr">${ic('search', 16)}<input type="text" autocomplete="off" spellcheck="false" placeholder="${full ? 'Uno strumento, un comando, una proprietà…' : 'Uno strumento o un comando…'}" aria-label="Cerca"><kbd>Esc</kbd></div>`
    + '<div class="svz-chips" role="group" aria-label="Che cosa cercare"></div><div class="svz-res" role="listbox" aria-label="Risultati"></div>'
    + `<div class="svz-allx">${ic('help', 15)}<span>Invio esegue · ↑↓ scorrono · la casella dove abita la cosa si accende, così la prossima volta la trovi da te. Le voci con il punto · nell'app le fa il Motore del disegno.</span></div>`;
  let kind = 'all', list = [];
  const el = svzFloat(v, 'search', 'svz-search', html, anchor && anchor.closest('.pdk') ? null : anchor, {
    label: 'Cerca uno strumento o un comando', how: 'center',
    keys: (e) => {
      const rows = $$('[data-svzr]:not([aria-disabled="true"])', el), on = $('.svz-on', el), i = rows.indexOf(on);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const n = rows[clamp(i + (e.key === 'ArrowDown' ? 1 : -1), 0, rows.length - 1)]; if (n) { if (on) on.classList.remove('svz-on'); n.classList.add('svz-on'); n.scrollIntoView({ block: 'nearest' }); } }
      else if (e.key === 'Enter' && on) { e.preventDefault(); go(on); }
    },
    click: (e) => {
      const c = e.target.closest('[data-svzc]'); if (c) { kind = c.dataset.svzc; paint(); $('input', el).focus(); return; }
      if (svzPinClick(v, e)) return;
      const r = e.target.closest('[data-svzr]'); if (r) go(r);
    },
  });
  if (!el) return;
  if (anchor) { v.svzFBy = anchor; anchor.setAttribute('aria-expanded', 'true'); }
  const input = $('input', el);
  function go(b) {
    if (b.getAttribute('aria-disabled') === 'true') return;
    const r = list[Number(b.dataset.svzr)]; if (!r) return;
    svzFloatOff(v); svzRun(v, r); v.stage.focus({ preventScroll: true });
  }
  function paint() {
    const q = svzFold(input.value.trim()), cmds = svzCmdRows().filter((r) => full || SVZ_DO[r.id]), tools = svzToolRows(full);
    let all;
    if (!q) {
      /* a ricerca vuota: ciò che serve adesso */
      const ids = v.sel.length ? ['edit.duplicate', 'object.group', 'object.arrange.bringToFront', 'align.horizontalCenter', 'object.rotate', 'object.lock', 'object.hide', 'edit.clear'] : ['select.all', 'view.grid', 'view.snapToGrid', 'view.fitArtboard', 'view.smartGuides', 'object.unlockAll'];
      const now = ids.map((id) => cmds.find((r) => r.id === id)).filter(Boolean).map((r) => ({ ...r, sec: v.sel.length ? 'Per questa scelta' : 'Per cominciare' }));
      const rec = SVZ.recent.map((k) => { const [kd, id] = k.split(/:(.*)/); return (kd === 'tool' ? tools : cmds).find((r) => r.id === id); }).filter(Boolean).map((r) => ({ ...r, sec: 'Di recente' }));
      const pins = SVZ.mine[full ? 'full' : 'simple'].map((id) => tools.find((r) => r.id === id)).filter(Boolean).map((r) => ({ ...r, sec: 'Fissati da te' }));
      all = [...now, ...rec, ...pins];
      $('.svz-chips', el).innerHTML = '';
    } else {
      const score = (r) => { const a = svzFold(r.it); if (a.startsWith(q)) return 100 - a.length / 100; if (a.includes(` ${q}`)) return 80; if (a.includes(q)) return 60; if (svzFold(r.en).includes(q)) return 40; if (r.key && svzFold(r.key) === q) return 30; return 0; };
      const hits = [...tools, ...cmds].map((r) => [score(r), r]).filter((x) => x[0] > 0).sort((a, b) => b[0] - a[0]).map((x) => x[1]);
      const n = { tool: 0, cmd: 0, design: 0 }; for (const r of hits) n[r.kind]++;
      const chip = (k, t, c) => `<button type="button" data-svzc="${k}" aria-pressed="${kind === k}"${kind === k ? ' class="svz-go"' : ''}>${t}${c !== undefined ? `<b>${c}</b>` : ''}</button>`;
      $('.svz-chips', el).innerHTML = chip('all', 'Tutto', hits.length) + chip('tool', 'Strumenti', n.tool) + chip('cmd', 'Comandi', n.cmd) + (full ? chip('design', 'Design', n.design) : '');
      const SEC = { tool: 'Strumenti', cmd: 'Comandi', design: 'Design' };
      all = hits.filter((r) => kind === 'all' || r.kind === kind).slice(0, 80).map((r) => ({ ...r, sec: SEC[r.kind] }));
      if (kind === 'all') all.sort((a, b) => ['tool', 'cmd', 'design'].indexOf(a.kind) - ['tool', 'cmd', 'design'].indexOf(b.kind));
    }
    list = all; let sec = '', out = '';
    all.forEach((r, i) => { if (r.sec !== sec) { sec = r.sec; out += `<p class="sec">${sec}<span>${all.filter((x) => x.sec === sec).length}</span></p>`; } out += svzRowHtml(v, r, i, q); });
    $('.svz-res', el).innerHTML = out || `<p class="menu-note">Niente con «${esc(input.value)}». Prova in inglese (il motore conosce anche i nomi originali) o con il tasto, per esempio «Ctrl G».</p>`;
    const first = $('[data-svzr]:not([aria-disabled="true"])', el); if (first) first.classList.add('svz-on');
  }
  input.addEventListener('input', paint);
  paint(); svzPlace(v, el, null, 'center'); input.focus({ preventScroll: true });
}

/* ——— ≡ i menu del motore ——— */
function svzMenu(v, anchor, group) {
  const rows = svzCmdRows();
  const groups = SVZ_GRUPPI.map((g) => [g, rows.filter((r) => r.posto === `menu/${g}` || r.posto.startsWith(`menu/${g}/`))]).filter((x) => x[1].length);
  let html, cls;
  if (!group) {
    cls = 'svz-menu';
    html = groups.map(([g, list]) => `<button type="button" role="menuitem" data-svzg="${g}" aria-haspopup="menu"><span>${esc(SVZ_NOMI[g] || g)}</span><i class="svz-sub">${list.length} ›</i></button>`).join('')
      + `<p class="menu-note">Tutti i comandi del Motore del disegno, nei suoi menu. Per trovarne uno al volo: <kbd>Ctrl /</kbd></p>`;
  } else {
    cls = 'svz-subm';
    const list = (groups.find((x) => x[0] === group) || [0, []])[1], parts = new Map();
    for (const r of list) { const s = r.posto.split('/')[2] || ''; if (!parts.has(s)) parts.set(s, []); parts.get(s).push(r); }
    let i = 0; const flat = [];
    html = `<button type="button" role="menuitem" data-svzg="">${ic('caret-left', 14)}<span>Menu</span></button><p class="sec">${esc(SVZ_NOMI[group] || group)}<span>${list.length}</span></p>`;
    for (const [s, rs] of parts) { if (s) html += `<p class="sec">${esc(SVZ_NOMI[s] || s)}</p>`; for (const r of rs) { flat.push(r); html += svzRowHtml(v, { ...r, where: '' }, i++, ''); } }
    v.svzMenuRows = flat;
  }
  const el = svzFloat(v, 'menu', cls, html, anchor, {
    role: 'menu', label: 'Menu del disegno', again: !!group || group === '',
    click: (e) => {
      const g = e.target.closest('[data-svzg]'); if (g) { svzMenu(v, anchor, g.dataset.svzg || null); if (!g.dataset.svzg) { const f = $('[data-svzg]', v.svzF); if (f) f.focus(); } return; }
      const r = e.target.closest('[data-svzr]'); if (!r || r.getAttribute('aria-disabled') === 'true') return;
      const row = v.svzMenuRows[Number(r.dataset.svzr)]; svzFloatOff(v); if (row) svzRun(v, row);
    },
  });
  if (el) { const f = $('button[role="menuitem"]:not([data-svzg=""]), [data-svzr]', el); if (f) f.focus({ preventScroll: true }); }
  if (el && group) { el.style.maxHeight = `${Math.round(v.stage.clientHeight - 24)}px`; el.style.overflow = 'auto'; svzPlace(v, el, anchor); }
}

/* ——— il cassetto: tutti gli strumenti ——— */
function svzDrawer(v, anchor) {
  const full = svzFull(), tools = svzToolRows(full);
  const fams = full ? [...new Set(tools.map((r) => r.where))] : ['Strumenti'];
  const head = `<div class="svz-dh"><b>${full ? 'Tutti gli strumenti' : 'Gli strumenti del Semplice'}</b><span>${tools.length}</span>`
    + `<div class="svz-sr">${ic('search', 15)}<input type="text" autocomplete="off" spellcheck="false" placeholder="Filtra…" aria-label="Filtra gli strumenti"></div>`
    + `<button type="button" class="set-btn" data-svzd="more">${ic('grid', 15)}Griglia e guide</button>`
    + `<button type="button" class="set-btn" data-svzd="ws">${full ? 'Passa al Semplice' : 'Passa al Completo'}</button></div>`;
  const nav = full ? `<div class="svz-famnav" role="tablist" aria-label="Famiglie">${fams.map((f, i) => `<button type="button" role="tab" data-svzfam="${i}" aria-current="${i === 0}">${esc(f)}<span>${tools.filter((r) => r.where === f).length}</span></button>`).join('')}</div>` : '';
  const el = svzFloat(v, 'drawer', 'svz-drawer', `${head}${nav}<div class="svz-cols"></div>${full ? '' : `<div class="svz-allx">${ic('help', 15)}<span>Il Completo ha tutti i ${Object.keys(SVK6).length} strumenti del Motore del disegno, con le sue lettere: la scelta resta, e torni qui quando vuoi.</span></div>`}`, anchor, {
    label: 'Tutti gli strumenti', how: 'center',
    click: (e) => {
      const d = e.target.closest('[data-svzd]');
      if (d) { if (d.dataset.svzd === 'ws') { svzFloatOff(v); setPut('draw.workspace', full ? 'simple' : 'full'); } else { svzFloatOff(v); svxMorePop(v, $('[data-svz="all"]', v.dock) || anchor, false); } return; }
      const f = e.target.closest('[data-svzfam]');
      if (f) { for (const x of $$('[data-svzfam]', el)) x.setAttribute('aria-current', String(x === f)); const sec = $(`[data-fam="${f.dataset.svzfam}"]`, el); if (sec) sec.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); return; }
      if (svzPinClick(v, e)) return;
      const r = e.target.closest('[data-svz-pick]'); if (!r) return;
      svzFloatOff(v); svzPick(v, r.dataset.svzPick); svzCasa(v, r.dataset.svzPick);
    },
  });
  if (!el) return;
  const input = $('input', el), cols = $('.svz-cols', el), n = full ? (el.offsetWidth > 760 ? 4 : el.offsetWidth > 560 ? 3 : 2) : 2;
  const paint = () => {
    const q = svzFold(input.value.trim()), mine = SVZ.mine[full ? 'full' : 'simple'];
    const groups = fams.map((f, i) => [f, i, tools.filter((r) => r.where === f && (!q || svzFold(r.it).includes(q) || svzFold(r.en).includes(q)))]).filter((x) => x[2].length);
    const C = Array.from({ length: n }, () => ({ h: 0, html: '' }));
    for (const [f, i, rs] of groups) {
      const c = C.reduce((a, b) => (b.h < a.h ? b : a));
      c.h += rs.length + 1.4;
      c.html += `<div class="svz-fam" data-fam="${i}"><p class="sec">${esc(f)}<span>${rs.length}</span></p>${rs.map((r) => { const T = svzT(r.id, full, 16);
        return `<button type="button" role="menuitem" data-svz-pick="${r.id}"${(full ? SVZ.id : SVG_HAND.tool) === r.id ? ' class="svz-cur"' : ''}>${T.icon}<span>${esc(T.n)}</span>${T.k ? `<kbd>${esc(T.k)}</kbd>` : ''}<i class="svz-pin" data-svz-pin="${r.id}"${mine.includes(r.id) ? ' data-on="">Fissato' : '>Fissa'}</i></button>`; }).join('')}</div>`;
    }
    cols.style.setProperty('--n', String(n));
    cols.innerHTML = C.map((c) => `<div class="svz-col">${c.html}</div>`).join('') || `<p class="menu-note">Nessuno strumento con «${esc(input.value)}».</p>`;
  };
  input.addEventListener('input', paint);
  paint(); svzPlace(v, el, null, 'center'); input.focus({ preventScroll: true });
}

/* ——— «Tutto per questa scelta» ——— */
function svzAllFor(v, anchor) {
  const full = svzFull(), rows = svzCmdRows().filter((r) => svzNeedSel(r.id) && (full || SVZ_DO[r.id]));
  const by = new Map(); for (const r of rows) { if (!by.has(r.where)) by.set(r.where, []); by.get(r.where).push(r); }
  const C = [{ h: 0, html: '' }, { h: 0, html: '' }, { h: 0, html: '' }]; let i = 0; const flat = [];
  for (const [w, rs] of by) {
    const c = C.reduce((a, b) => (b.h < a.h ? b : a)); c.h += rs.length + 1.4;
    c.html += `<div class="svz-fam"><p class="sec">${esc(w)}<span>${rs.length}</span></p>${rs.map((r) => { flat.push(r); const eng = !SVZ_DO[r.id];
      return `<button type="button" role="menuitem" data-svzr="${i++}"${eng ? ' data-eng=""' : ''}><span>${esc(r.it)}${r.dlg ? '…' : ''}</span>${r.key ? `<kbd>${esc(r.key)}</kbd>` : ''}</button>`; }).join('')}</div>`;
  }
  const n = v.sel.length, what = n === 1 ? svkQ(svgAt(v.d, v.sel[0])) : `${n} oggetti`;
  svzFloat(v, 'allfor', 'svz-all', `<div class="svz-flyh"><b>Tutto per ${esc(what)}</b><span>${rows.length}</span></div><div class="svz-cols" style="--n:3">${C.map((c) => `<div class="svz-col">${c.html}</div>`).join('')}</div>`
    + `<div class="svz-allx">${ic('help', 15)}<span>Tutti i comandi che lavorano su ciò che hai scelto, dai menu del motore e dal Design. Le voci con il punto · nell'app le fa il Motore del disegno: qui si vedono soltanto.</span></div>`, anchor, {
    role: 'menu', label: 'Tutto per questa scelta', host: app, how: 'left',
    click: (e) => { const r = e.target.closest('[data-svzr]'); if (!r) return; const row = flat[Number(r.dataset.svzr)]; svzFloatOff(v); if (row) svzRun(v, row); },
  });
}

/* ——— Ruota… (la finestra del motore, qui col campo dell'angolo) ——— */
function svzRotateDlg(v) {
  if (!v.sel.length) return;
  let deg = 90;
  const el = svzFloat(v, 'dlg', 'svz-dlg', `<div class="svz-dt"><b>Ruota</b><span>Attorno al centro di ciò che hai scelto. Anche senza finestra: <kbd>[</kbd> <kbd>]</kbd> di 15°, <kbd>{</kbd> <kbd>}</kbd> di 90°.</span></div>`
    + `<div class="svx-mrow"><span>Angolo</span><span class="set-step svx-step"><button type="button" class="st-b" data-d="-15" aria-label="−15°">${ic('minus', 14)}</button><input class="st-v" type="text" inputmode="decimal" value="90°" aria-label="Angolo in gradi"><button type="button" class="st-b" data-d="15" aria-label="+15°">${ic('plus', 14)}</button></span></div>`
    + '<div class="svz-dbtn"><button type="button" class="set-btn" data-svzk="no">Annulla</button><button type="button" class="set-btn" data-svzk="ok">Ruota</button></div>', null, {
    label: 'Ruota', how: 'center', role: 'dialog',
    click: (e) => {
      const s = e.target.closest('.st-b'); if (s) { deg += Number(s.dataset.d); inp.value = `${deg}°`; return; }
      const k = e.target.closest('[data-svzk]'); if (!k) return;
      if (k.dataset.svzk === 'ok') { deg = parseFloat(String(inp.value).replace(',', '.')) || 0; svzFloatOff(v); if (deg) svxRotateSel(v, deg); } else svzFloatOff(v);
      v.stage.focus({ preventScroll: true });
    },
    keys: (e) => { if (e.key === 'Enter') { e.preventDefault(); $('[data-svzk="ok"]', el).click(); } },
  });
  if (!el) return; const inp = $('input', el); inp.focus(); inp.select();
}

/* ——— i colori di ciò che si disegna (dalla fila delle opzioni o dal riempimento/contorno del Completo) ——— */
/* svzColorPop sta in svg-v28.js (il selettore del colore la sostituisce) */

/* ——— la fila delle opzioni dello strumento in mano ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome (le opzioni dello strumento del motore)
function svzOptsKind(v) {
  const t = SVG_HAND.tool;
  if (v.mode !== 'modifica' || v.d.err || !v.d.good) return null;
  if (svzFull() && SVZ.eng) return 'eng';
  if (t === 'drop') return 'drop';
  if (SVK_DRAW.has(t)) return t;
  return null;
}
function svzOptsPaint(v) {
  let o = v.svzO; const kind = svzOptsKind(v);
  if (!kind) { if (o) o.hidden = true; return; }
  if (!o) {
    o = v.svzO = document.createElement('div'); o.className = 'pdk svz-opts'; o.dataset.side = 'basso'; o.setAttribute('role', 'toolbar'); o.setAttribute('aria-label', 'Opzioni dello strumento');
    v.stage.append(o);
    o.addEventListener('click', (e) => svzOptsClick(v, e));
  }
  o.hidden = false;
  const full = svzFull(), sig = `${kind}|${full}|${v.el.dataset.paper}`;
  if (o.dataset.sig !== sig) {
    o.dataset.sig = sig; (v.svzSegs || []).forEach((s) => segms.delete(s)); v.svzSegs = [];
    const T = kind === 'eng' ? { n: SVK6[SVZ.eng].n } : svzT(svzFull() ? (SVZ.id || '') : kind, full) || { n: SVK_TOOLS[kind][1] };
    let h = `<span class="svz-ot">${esc(kind === 'eng' ? T.n : SVK_TOOLS[kind][1])}</span>`;
    if (kind === 'eng') h += '<i class="pdk-sep"></i><span class="svz-on">Nell\'app lo fa il Motore del disegno · qui si vede soltanto</span>';
    else if (kind === 'drop') h += '<i class="pdk-sep"></i><span class="svz-on">Un clic su un colore del disegno: lo prendi per ciò che disegni, o lo dai a ciò che hai scelto</span>';
    else {
      h += '<i class="pdk-sep"></i><span class="svz-cols4" role="group" aria-label="Colore"></span>'
        + `<button type="button" class="pdk-b" data-svzo="pal" aria-haspopup="dialog" aria-label="Altri colori${SVZ_SHAPES.has(kind) ? ' e riempimento' : ''}" data-tip="Altri colori${SVZ_SHAPES.has(kind) ? ' e riempimento' : ''}">${ic('plus', 16)}</button>`;
      if (kind !== 'text') h += '<i class="pdk-sep"></i><button type="button" class="pdk-b svz-wb" data-svzo="w" aria-haspopup="dialog" aria-label="Spessore" data-tip="Spessore|[ ] mentre disegni · Maiusc ×10"></button>';
      if (kind === 'pen' || kind === 'mark') h += '<i class="pdk-sep"></i><span class="svz-ot svz-ots">Levigatura</span><div class="segm" role="radiogroup" aria-label="Levigatura" data-svzseg="lev"><button type="button" role="radio" data-v="bassa">Poca</button><button type="button" role="radio" data-v="media">Media</button><button type="button" role="radio" data-v="alta">Molta</button></div>';
      if (SVZ_SHAPES.has(kind)) h += `<i class="pdk-sep"></i><div class="segm" role="radiogroup" aria-label="Riempimento" data-svzseg="fill">${SVK_FILL.map(([f, t]) => `<button type="button" role="radio" data-v="${f}">${t}</button>`).join('')}</div>`;
      const step = (k, t) => `<i class="pdk-sep"></i><span class="svz-ot svz-ots">${t}</span><span class="set-step svx-step" data-svzn="${k}"><button type="button" class="st-b" data-d="-1" aria-label="${t}: meno">${ic('minus', 14)}</button><output class="st-v" aria-live="polite"></output><button type="button" class="st-b" data-d="1" aria-label="${t}: più">${ic('plus', 14)}</button></span>`;
      if (kind === 'rrect') h += step('radius', 'Raggio');
      if (kind === 'poly') h += step('sides', 'Lati');
      if (kind === 'star') h += step('points', 'Punte');
    }
    o.innerHTML = h;
    for (const g of $$('[data-svzseg]', o)) {
      const k = g.dataset.svzseg;
      v.svzSegs.push(segm(g, k === 'lev' ? SVZ.lev : SVG_HAND.style.fill, (val) => { if (k === 'lev') { SVZ.lev = val; svzSave(); } else { SVG_HAND.style.fill = val; for (const x of svvLive) svkPaint(x); } }));
    }
    requestAnimationFrame(() => { svzOptsPlace(v); for (const s of v.svzSegs) s.place(false); });
  }
  /* i valori, senza ricostruire */
  const st = SVG_HAND.style, c4 = $('.svz-cols4', o);
  if (c4) {
    const { own, ink } = svkPalette(v), four = [...own, ...ink].slice(0, 4);
    const now = svcNow();
    if (now !== 'none' && !four.some(([c]) => c === now)) four[3] = [now, `Adesso: ${now}`];
    const sig4 = `${four.map((x) => x[0]).join()}|${now}|${v.el.dataset.paper}`;
    if (c4.dataset.sig !== sig4) { c4.dataset.sig = sig4; c4.style.display = 'contents'; c4.innerHTML = four.map(([c, t]) => `<button type="button" class="pdk-c" data-svzcol="${c}" aria-pressed="${now === c}" aria-label="${esc(t)}" data-tip="${esc(t)}" style="--c:${svkInk(c, v)}"></button>`).join(''); }
  }
  const wb = $('.svz-wb', o);
  if (wb) {
    const u = SVZ.unit[svzWs()], d = clamp(st.s * v.z, 2, 20);
    wb.innerHTML = `<span class="svz-wbd"><i class="pdk-dot" style="--c:${svkInk(st.c, v)};--s:${d.toFixed(1)}px"></i></span><span class="svz-wbv">${svzNum(svzTo(st.s, u))}<small>${u}</small></span>`;
  }
  for (const s of $$('[data-svzn]', o)) { const k = s.dataset.svzn; $('output', s).textContent = String(SVZ[k]); }
  for (const g of v.svzSegs || []) { const k = g.el.dataset.svzseg, val = k === 'lev' ? SVZ.lev : st.fill; if ($(`[data-v="${val}"][aria-checked="false"]`, g.el)) g.set(val, true); }
  if (v.pop && v.pop.dataset.kind === 'svzw') svzWFill(v);
}
function svzOptsPlace(v) {
  const o = v.svzO; if (!o || o.hidden) return;
  delete o.dataset.at; o.style.bottom = (!v.dock.hidden && PDF_HAND.side === 'basso') ? `${16 + v.dock.offsetHeight + 8}px` : '14px';
  delete o.dataset.fold; if (o.offsetWidth > v.stage.clientWidth - 24) o.dataset.fold = '';
}
function svzOptsClick(v, e) {
  const st = SVG_HAND.style;
  const c = e.target.closest('[data-svzcol]'); if (c) { svcSet(v, c.dataset.svzcol); return; }
  const b = e.target.closest('[data-svzo]');
  if (b) { if (b.dataset.svzo === 'pal') svzColorPop(v, b, false); else svzWPop(v, b, e.detail === 0); return; }
  const s = e.target.closest('[data-svzn] .st-b');
  if (s) {
    const k = s.closest('[data-svzn]').dataset.svzn, lim = { radius: [0, 400], sides: [3, 24], points: [3, 24] }[k];
    const step = k === 'radius' ? (SVZ.radius >= 40 ? 10 : SVZ.radius >= 10 ? 4 : 1) : 1;
    SVZ[k] = clamp(SVZ[k] + Number(s.dataset.d) * step, lim[0], lim[1]); svzSave(); svzOptsPaint(v);
  }
}

/* ——— lo spessore: la scheda (versione A) ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome (lo spessore del tratto del motore, in pt/px/mm)
const svzTo = (px, u) => (u === 'pt' ? px * 0.75 : u === 'mm' ? px * 25.4 / 96 : px);
const svzFrom = (x, u) => (u === 'pt' ? x / 0.75 : u === 'mm' ? x * 96 / 25.4 : x);
const svzWStep = (x) => (x < 1 ? 0.1 : x < 10 ? 0.5 : x < 100 ? 1 : 10);
function svzWSet(v, px, quiet) {
  const u = SVZ.unit[svzWs()], lo = svzFrom(0.01, u), hi = svzFrom(1000, u);
  SVG_HAND.style.s = Math.round(clamp(px, lo, hi) * 1000) / 1000;
  for (const x of svvLive) { svkPaint(x); }
  if (!quiet && v.pop && v.pop.dataset.kind === 'svzw') svzWFill(v);
}
function svzWPop(v, anchor, kb) {
  const was = v.pop && v.pop.dataset.kind; pdkPopOff(v); svzFloatOff(v); if (was === 'svzw') return;
  closeMenu(); hideTip();
  const el = document.createElement('div'); el.className = 'pdk-pop svz-wpop'; el.dataset.kind = 'svzw'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Spessore del tratto');
  el.innerHTML = '<div class="svz-wpaper" data-svzw="paper"><div class="svz-van"><input type="text" inputmode="decimal" autocomplete="off" spellcheck="false" aria-label="Spessore"><button type="button" data-svzw="unit" data-tip="Unità: pt, px o mm"></button></div>'
    + '<span class="svz-vah">↔ trascina o scrivi</span><svg viewBox="0 0 256 64" aria-hidden="true"><path d="M14 44C52 8 92 8 124 32S206 60 242 20" fill="none" stroke-linecap="round"/></svg><span class="svz-wzoom"></span></div>'
    + '<p class="svz-wh">I tuoi spessori</p><div class="svz-wmine" role="group" aria-label="I tuoi spessori"></div>';
  v.pop = el; v.popBy = anchor; anchor.setAttribute('aria-expanded', 'true'); v.stage.append(el);
  svzWFill(v);
  const sr = v.stage.getBoundingClientRect(), b = anchor.getBoundingClientRect(), o = v.svzO.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  Object.assign(el.style, { left: `${Math.round(clamp(b.left - sr.left + b.width / 2 - w / 2, 8, sr.width - w - 8))}px`, top: `${Math.round(v.svzO.dataset.at === 'top' ? o.bottom - sr.top + 8 : o.top - sr.top - h - 8)}px`, right: 'auto', bottom: 'auto' });
  tween(el, [{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], 150);
  const input = $('input', el), paper = $('.svz-wpaper', el);
  let typed = false, before = SVG_HAND.style.s;
  input.addEventListener('focus', () => { before = SVG_HAND.style.s; typed = false; input.select(); });
  input.addEventListener('input', () => { typed = true; const x = parseFloat(input.value.replace(',', '.')); if (x > 0) svzWSet(v, svzFrom(x, SVZ.unit[svzWs()]), true); svzWWave(v); });
  input.addEventListener('keydown', (e) => {
    e.stopPropagation();
    const u = SVZ.unit[svzWs()], cur = svzTo(SVG_HAND.style.s, u);
    if (e.key === 'Enter') { e.preventDefault(); typed = false; before = SVG_HAND.style.s; svzWFill(v); input.select(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (typed) { typed = false; svzWSet(v, before); input.select(); } else { pdkPopOff(v); anchor.focus({ preventScroll: true }); } }
    else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') && !typed) {
      e.preventDefault(); const dir = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1, s = svzWStep(cur) * (e.shiftKey ? 10 : 1);
      svzWSet(v, svzFrom(Math.max(0.01, Math.round((cur + dir * s) / s) * s), u)); input.select();
    }
  });
  paper.addEventListener('pointerdown', (e) => {
    if (e.target.closest('input, button') || e.button !== 0) return;
    e.preventDefault(); const x0 = e.clientX, s0 = SVG_HAND.style.s; paper.setPointerCapture(e.pointerId);
    const mv = (ev) => svzWSet(v, s0 * Math.exp((ev.clientX - x0) / 120));
    const up = () => { paper.removeEventListener('pointermove', mv); paper.removeEventListener('pointerup', up); paper.removeEventListener('pointercancel', up); };
    paper.addEventListener('pointermove', mv); paper.addEventListener('pointerup', up); paper.addEventListener('pointercancel', up);
  });
  paper.addEventListener('wheel', (e) => { e.preventDefault(); e.stopPropagation(); svzWSet(v, SVG_HAND.style.s * Math.exp(-clamp(e.deltaY, -120, 120) / 400)); }, { passive: false });
  el.addEventListener('wheel', (e) => e.stopPropagation(), { passive: true });
  el.addEventListener('click', (e) => {
    const u = e.target.closest('[data-svzw="unit"]');
    if (u) { const ws = svzWs(), L = ['pt', 'px', 'mm']; SVZ.unit[ws] = L[(L.indexOf(SVZ.unit[ws]) + 1) % 3]; svzSave(); svzOptsPaint(v); svzWFill(v); return; }
    const m = e.target.closest('[data-svzw-s]'); if (m) svzWSet(v, Number(m.dataset.svzwS));
  });
  el.addEventListener('contextmenu', (e) => {
    const m = e.target.closest('[data-svzw-s]'); if (!m) return; e.preventDefault();
    const i = Number(m.dataset.i);
    openMenu(m, () => [{ t: 'Usa lo spessore attuale', i: 'replace', run: () => { SVZ.wmine[i] = SVG_HAND.style.s; svzSave(); svzWFill(v); } }], { label: 'I tuoi spessori' });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); pdkPopOff(v); anchor.focus({ preventScroll: true }); } });
  input.focus({ preventScroll: true });   /* si apre pronta: scrivere un numero sostituisce quello di prima */
}
function svzWWave(v) {
  const el = v.pop; if (!el) return; const st = SVG_HAND.style, path = $('.svz-wpaper path', el);
  path.setAttribute('stroke', st.c === 'currentColor' ? '#1d1d1b' : st.c);
  path.setAttribute('stroke-width', String(clamp(st.s * v.z, 0.3, 90)));
  if (SVG_HAND.tool === 'mark') path.setAttribute('stroke-opacity', '0.4'); else path.removeAttribute('stroke-opacity');
  $('.svz-wzoom', el).textContent = `a ${Math.round(v.z / v.u * 100)} %, come sul foglio`;
}
function svzWFill(v) {
  const el = v.pop; if (!el || el.dataset.kind !== 'svzw') return;
  const st = SVG_HAND.style, u = SVZ.unit[svzWs()], input = $('input', el);
  if (document.activeElement !== input || !input.matches(':focus')) input.value = svzNum(svzTo(st.s, u));
  else if (!input.dataset.typing) input.value = svzNum(svzTo(st.s, u));
  $('[data-svzw="unit"]', el).textContent = u;
  svzWWave(v);
  $('.svz-wmine', el).innerHTML = SVZ.wmine.map((s, i) => `<button type="button" class="pdk-c svz-wm" data-svzw-s="${s}" data-i="${i}" aria-pressed="${Math.abs(s - st.s) < 1e-6}" aria-label="Spessore ${svzNum(svzTo(s, u))} ${u}" data-tip="${svzNum(svzTo(s, u))} ${u}|tasto destro: usa lo spessore attuale"><span class="pdk-dot" style="--c:${svkInk(st.c, v)};--s:${clamp(s * v.z, 1.5, 20).toFixed(1)}px"></span><small>${svzNum(svzTo(s, u))}</small></button>`).join('');
  if (input.matches(':focus')) input.select();
}
/* [ ] mentre si disegna: l'anello mostra l'impronta della punta */
function svzWKey(v, e) {
  const t = SVG_HAND.tool; if (!SVK_DRAW.has(t) || t === 'text') return null;
  const u = SVZ.unit[svzWs()], cur = svzTo(SVG_HAND.style.s, u), s = svzWStep(cur) * (e.shiftKey ? 10 : 1), dir = e.code === 'BracketLeft' ? -1 : 1;
  svzWSet(v, svzFrom(Math.max(0.01, Math.round((cur + dir * s) / s) * s || 0.01), u));
  let r = v.svzRing; if (!r) { r = v.svzRing = document.createElement('div'); r.className = 'svz-wring'; r.innerHTML = '<i></i><span></span>'; v.stage.append(r); }
  const p = SVZ.ptr && SVZ.ptr.v === v ? SVZ.ptr : { X: v.stage.clientWidth / 2, Y: v.stage.clientHeight / 2 };
  r.style.left = `${p.X}px`; r.style.top = `${p.Y}px`; r.style.setProperty('--d', `${Math.max(2, SVG_HAND.style.s * v.z)}px`);
  $('span', r).textContent = `${svzNum(svzTo(SVG_HAND.style.s, u))} ${u}`; r.hidden = false;
  clearTimeout(v.svzRingT); v.svzRingT = setTimeout(() => { r.hidden = true; }, 900);
  return true;
}

/* ——— le forme nuove: rettangolo arrotondato, poligono, stella ——— */
function svzGeom(v, t, A, B, ev, r) {
  let dx = B[0] - A[0], dy = B[1] - A[1];
  if (ev.shiftKey) { const s = Math.max(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx || 1) * s; dy = Math.sign(dy || 1) * s; }
  let x0 = A[0], y0 = A[1], w = dx, h = dy;
  if (ev.altKey) { x0 -= dx; y0 -= dy; w *= 2; h *= 2; }
  const X = Math.min(x0, x0 + w), Y = Math.min(y0, y0 + h), W = Math.abs(w), Hh = Math.abs(h);
  v.svzMeas = `${svxN(W)} × ${svxN(Hh)}`;
  if (t === 'rrect') return [['x', r(X)], ['y', r(Y)], ['width', r(W)], ['height', r(Hh)], ['rx', r(Math.min(SVZ.radius, W / 2, Hh / 2))]];
  const cx = X + W / 2, cy = Y + Hh / 2, n = t === 'poly' ? SVZ.sides : SVZ.points * 2, pts = [];
  for (let i = 0; i < n; i++) {
    const a = -Math.PI / 2 + i * 2 * Math.PI / n, k = t === 'star' && i % 2 ? 0.45 : 1;
    pts.push(`${r(cx + Math.cos(a) * W / 2 * k)},${r(cy + Math.sin(a) * Hh / 2 * k)}`);
  }
  return [['points', pts.join(' ')]];
}
/* il contagocce: prende riempimento, contorno e spessore da ciò che si tocca */
// HOOK: collegare qui apps/client/src/editors/spatial/completo (lo strumento eyedropper del motore)
function svzDrop(v, e) {
  const p = svvHitAt(v, e.clientX, e.clientY, e.target), el = p && v.ctx && v.ctx.byPath.get(svvK(p));
  if (!el) { toast('Niente sotto il contagocce: tocca una forma colorata.', { log: false }); return; }
  const cs = getComputedStyle(el), fill = cs.fill === 'none' ? 'none' : svdHex(cs.fill), stroke = cs.stroke === 'none' ? 'none' : svdHex(cs.stroke), sw = parseFloat(cs.strokeWidth) || 0;
  if (v.sel.length && !svvHas(v, p)) {
    if (fill) svdPaint(v, 'fill', fill); if (stroke) svdPaint(v, 'stroke', stroke);
    toast(`Dato a ciò che hai scelto: riempimento <code>${esc(fill)}</code>, contorno <code>${esc(stroke)}</code>.`, { log: false });
    return;
  }
  const st = SVG_HAND.style, c = stroke !== 'none' ? stroke : fill;
  if (c && c !== 'none') st.c = c;
  st.fill = fill === 'none' ? 'vuoto' : 'pieno'; if (sw) st.s = sw;
  for (const x of svvLive) svkPaint(x);
  toast(`Preso per ciò che disegni: <code>${esc(c)}</code>${sw ? `, spessore ${svzNum(svzTo(sw, SVZ.unit[svzWs()]))} ${SVZ.unit[svzWs()]}` : ''}.`, { log: false });
}

/* ——— spostare: la pastiglia delle misure, Alt lascia una copia, Ctrl D ripete ——— */
function svzMoveLive(v, q, DX, DY, ev) {
  let p = v.svzPill; if (!p) { p = v.svzPill = document.createElement('div'); p.className = 'svz-pill'; v.stage.append(p); }
  p.hidden = false; p.style.left = `${q.X}px`; p.style.top = `${q.Y}px`;
  p.textContent = `${DX >= 0 ? '→' : '←'} ${svxN(Math.abs(DX))}  ${DY >= 0 ? '↓' : '↑'} ${svxN(Math.abs(DY))}`;
  let h = v.svzHint; if (!h) { h = v.svzHint = document.createElement('div'); h.className = 'svz-hint'; v.stage.append(h); }
  h.hidden = false;
  h.innerHTML = ev.altKey ? '<kbd>Alt</kbd> Lasci una copia <span>· poi <kbd>Ctrl D</kbd> la ripete</span>' : '<kbd>Alt</kbd> lascia una copia <span>· <kbd>Maiusc</kbd> dritto</span>';
}
function svzMoveEnd(v) { if (v.svzPill) v.svzPill.hidden = true; if (v.svzHint) v.svzHint.hidden = true; }
/* Alt al rilascio: la copia resta dove si è lasciato, l'originale torna al suo posto (due passi nella cronologia) */
function svzAltCopy(v, DX, DY) {
  const D = svkRound(v, 12 / v.z);
  if (!svkDuplicate(v)) return false;
  const its = svkItems(v);
  if (its.length && (DX - D || DY - D)) svkMoveBy(v, its, DX - D, DY - D, its.length === 1 ? 'Copia spostata' : `${its.length} copie spostate`);
  SVZ.last = { dx: DX, dy: DY, copy: true };
  return true;
}
function svzRepeat(v) {
  const L = SVZ.last; if (!L || !v.sel.length) { if (v.sel.length) svkDuplicate(v); return true; }
  if (L.copy) svzAltCopy(v, L.dx, L.dy); else svkMoveBy(v, svkItems(v), L.dx, L.dy, 'Ripetuto lo spostamento');
  return true;
}

/* ——— i tasti, prima di svxKey ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/keys.ts (le lettere del motore per id)
let svzKeysC = null;
function svzKeys() {
  if (svzKeysC) return svzKeysC;
  svzKeysC = [];
  for (const [id, T] of Object.entries(SVK6)) {
    if (!T.k) continue; const sh = T.k.startsWith('Maiusc '), ch = sh ? T.k.slice(7) : T.k;
    if (ch.length === 1) svzKeysC.push([sh, ch.toLowerCase(), id]);
  }
  return svzKeysC;
}
function svzKey(v, e) {
  if (e.target.closest && e.target.closest('input, textarea, [contenteditable]')) return null;
  const mod = e.ctrlKey || e.metaKey;
  if (mod && !e.altKey && (e.code === 'Slash' || e.key === '/' || e.key === '?')) { svzSearch(v, null); return true; }
  if (v.mode !== 'modifica' || v.d.err || !v.d.good) return null;
  if (mod && !e.altKey && e.code === 'KeyD' && SVZ.last && v.sel.length) return svzRepeat(v);
  if (!mod && !e.altKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) { const r = svzWKey(v, e); if (r !== null) return r; }
  if (mod || e.altKey || v.bez || v.nod || v.type || v.drag) return null;
  if (e.target.closest && e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return null;
  const k = e.key.length === 1 ? e.key.toLowerCase() : '';
  if (!k) return null;
  if (svzFull()) {
    const letter = /^[a-z]$/.test(k);
    const hit = svzKeys().find(([sh, ch]) => (letter ? ch === k && sh === e.shiftKey : ch === e.key));
    if (hit) { svzEngine(v, hit[2]); return true; }
    return null;
  }
  if (e.shiftKey && k === 'p') { svkTool(v, 'mark'); return true; }
  if (!e.shiftKey && k === 'i') { svkTool(v, 'drop'); return true; }
  return null;
}

/* ——— la banda in fondo ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome (la banda del motore: zoom, angolo, coordinate, agganci)
function svzBandPaint(v) {
  const b = v.svzBand; if (!b) return;
  const full = svzFull(), pct = Math.round(v.z / v.u * 100);
  const sig = `${full}|${pct}|${SVX.grid.snap}|${SVX.grid.shown}|${SVX.guides}|${SVX.outline}`;
  if (b.dataset.sig === sig) return; b.dataset.sig = sig;
  b.innerHTML = `<button type="button" class="svz-bb" data-svzb="ws" aria-haspopup="menu">Spazio <b>${full ? 'Completo' : 'Semplice'}</b>${ic('caret-down', 12)}</button>`
    + `<button type="button" class="svz-bb" data-svzb="zoom" aria-haspopup="menu"><b>${pct} %</b>${ic('caret-down', 12)}</button>`
    + (full ? '<span class="svz-bb" data-svzb="ang" data-tip="Rotazione della vista|Maiusc H">0°</span>' : '')
    + '<span class="svz-bb" data-svzb="xy" aria-live="off"></span><i class="grow"></i>'
    + `<button type="button" class="svz-bb${SVX.grid.snap ? ' svz-bbon' : ''}" data-svzb="snap" aria-pressed="${SVX.grid.snap}" data-tip="Aggancia alla griglia|%">${ic('magnet', 14)}Aggancia</button>`
    + (full ? `<button type="button" class="svz-bb" data-svzb="nav" data-tip="Navigatore|la miniatura del disegno">${ic('thumbs', 14)}Navigatore</button>` : '')
    + `<button type="button" class="svz-bb" data-svzb="views" aria-haspopup="menu">Viste${ic('caret-down', 12)}</button>`;
  svzXY(v);
  if (typeof svbBandWhat === 'function') svbBandWhat(v);
}
function svzXY(v) {
  const s = v.svzBand && $('[data-svzb="xy"]', v.svzBand); if (!s) return;
  const p = SVZ.ptr && SVZ.ptr.v === v ? SVZ.ptr : null;
  s.innerHTML = p ? `x <b>${svxN(p.x)}</b>  y <b>${svxN(p.y)}</b>` : `${svxN(v.vb[2])} × ${svxN(v.vb[3])}`;
}
function svzBandClick(v, e) {
  const b = e.target.closest('[data-svzb]'); if (!b || b.tagName !== 'BUTTON') return;
  const k = b.dataset.svzb, kb = e.detail === 0;
  if (k === 'ws') openMenu(b, () => [{ h: 'Spazio di lavoro' }, { t: 'Semplice', check: !svzFull(), note: 'Pochi strumenti, caselle grandi', run: () => setPut('draw.workspace', 'simple') }, { t: 'Completo', check: svzFull(), note: 'Gli strumenti e le lettere del Motore del disegno', run: () => setPut('draw.workspace', 'full') }], { keyboard: kb, label: 'Spazio di lavoro' });
  else if (k === 'zoom') openMenu(b, () => [{ t: '50 %', run: () => svvZoomTo(v, v.u / 2, undefined, undefined, true) }, { t: '100 %', hint: 'Ctrl 1', run: () => svvZoomTo(v, v.u, undefined, undefined, true) }, { t: '200 %', run: () => svvZoomTo(v, v.u * 2, undefined, undefined, true) }, '-', { t: 'Adatta', hint: 'Maiusc 1', run: () => svvFit(v, true) }], { keyboard: kb, label: 'Zoom' });
  else if (k === 'snap') svxSnap(v, !SVX.grid.snap, false);
  else if (k === 'nav') toast('Navigatore: nell\'app lo fa il Motore del disegno · qui si vede soltanto.', { log: false });
  else if (k === 'views') {
    openMenu(b, () => [{ h: 'Viste' }, { t: 'Griglia', hint: '#', check: SVX.grid.shown, keep: true, run: () => svxGrid(v, !SVX.grid.shown) }, { t: 'Aggancia alla griglia', hint: '%', check: SVX.grid.snap, keep: true, run: () => svxSnap(v, !SVX.grid.snap, false) },
      { t: 'Guide sensibili', check: SVX.guides, keep: true, run: () => SVZ_DO['view.smartGuides'](v) }, ...(svzFull() ? [{ t: 'Solo i contorni', hint: 'Ctrl Y', check: SVX.outline, keep: true, run: () => svxOutline(v, !SVX.outline) }] : []),
      '-', { t: 'Passo della griglia e altro…', run: () => svxMorePop(v, $('[data-svz="all"]', v.dock) || b, kb) }], { keyboard: kb, label: 'Viste' });
  }
  svzBandPaint(v);
}

/* ——— il foglio vuoto ——— */
const SVZ_NOINK = new Set(['defs', 'title', 'desc', 'style', 'metadata', 'script', 'g', 'svg', 'a', 'switch']);
function svzInk(n) { for (const k of svgEls(n)) { if (!SVZ_NOINK.has(k.tag)) return true; if (k.tag !== 'defs' && svzInk(k)) return true; } return false; }   /* c'è qualcosa che si vede? i gruppi contano solo per ciò che hanno dentro */
function svzEmptyPaint(v) {
  const none = v.mode === 'modifica' && v.svg && !v.d.err && v.d.good && !svzInk(v.d.good.svg);
  let el = v.svzEmpty;
  if (!none) { if (el) el.hidden = true; return; }
  if (!el) { el = v.svzEmpty = document.createElement('div'); el.className = 'svz-empty'; v.stage.append(el); }
  el.hidden = false;
  const full = svzFull();
  el.innerHTML = `<b>Il foglio è vuoto</b><span>Prendi uno strumento qui sotto${full ? ' (o la sua lettera: <kbd>M</kbd> rettangolo, <kbd>P</kbd> penna)' : ' (<kbd>R</kbd> rettangolo, <kbd>P</kbd> inchiostro)'}</span><span>Non lo trovi? <kbd>Ctrl /</kbd> e scrivi che cosa vuoi fare</span>`;
}

/* ——— nel Design: azioni rapide e il foglio ——— */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome/ispettore (azioni rapide sopra le proprietà)
function svzQuick(v, its) {
  const one = its.length === 1, k = (id) => { const r = SVZ_IXM.get(id); return r && r[4] ? `<kbd>${esc(r[4])}</kbd>` : ''; };
  const q = (id, icon, t, kk) => `<button type="button" class="svz-qb" data-svzq="${id}"${SVZ_DO[id] ? '' : ' data-eng=""'}>${ic(icon, 16)}<span>${t}</span>${kk !== undefined ? kk : k(id)}</button>`;
  const grouped = one && (svgAt(v.d, its[0].p) || {}).tag === 'g';
  const btns = q('edit.duplicate', 'svx-dup', 'Duplica', '<kbd>Ctrl D</kbd>') + (grouped ? q('object.ungroup', 'layers', 'Separa') : its.length > 1 ? q('object.group', 'layers', 'Raggruppa') : '')
    + (its.length > 1 ? q('align.horizontalCenter', 'al-center', 'Allinea al centro') : '') + q('object.arrange.bringToFront', 'caret-up', 'In primo piano') + q('object.rotate', 'svx-rot', 'Ruota…', '<kbd>[ ]</kbd>')
    + q('object.lock', 'lock', 'Blocca') + q('object.hide', 'eyeoff', 'Nascondi');
  const n = svzCmdRows().filter((r) => svzNeedSel(r.id) && (svzFull() || SVZ_DO[r.id])).length;
  return `<div class="svz-qa" data-k="svg-design-qa"><div class="svz-qah">Azioni rapide <span>${one ? '' : `${its.length} oggetti`}</span></div><div class="svz-qag">${btns}</div>`
    + `<div class="svz-simi"><button type="button" data-svzs="same">Scegli quelli uguali</button><button type="button" data-svzs="inv">Inverti la scelta</button></div>`
    + `<button type="button" class="svz-qmore" data-svzs="all">${ic('more', 16)}Tutto per questa scelta<b>${n}</b></button></div>`;
}
function svzColors(v) {
  const m = new Map();
  for (const x of v.d.src.matchAll(/(fill|stroke)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8})\b/gi)) {
    const c = x[2].toLowerCase(), e = m.get(c) || { fill: 0, stroke: 0 }; e[x[1].toLowerCase()]++; m.set(c, e);
  }
  return [...m].sort((a, b) => (b[1].fill + b[1].stroke) - (a[1].fill + a[1].stroke)).slice(0, 8);
}
function svzDesignNone(v) {
  const vb = v.vb, n = svkAllPool(v).length, cols = svzColors(v);
  const rows = cols.map(([c, e]) => `<button type="button" class="svz-crow" data-svzrc="${c}"><i style="--c:${c}"></i><code>${c}</code><span>${[e.fill ? `${e.fill} riemp.` : '', e.stroke ? `${e.stroke} contorni` : ''].filter(Boolean).join(' · ')}</span></button>`).join('');
  return `<div class="svz-sheet" data-k="svg-design-sheet"><div class="svz-qah">Il foglio <span>niente di scelto</span></div>`
    + `<div class="svz-kv"><span>Misure</span><b>${svxN(vb[2])} × ${svxN(vb[3])}</b></div><div class="svz-kv"><span>Oggetti</span><b>${n}</b></div>`
    + (rows ? `<div class="svz-qah">Colori usati <span>un clic li cambia tutti insieme</span></div>${rows}` : '')
    + `<button type="button" class="svz-sh" data-svzs="tips" aria-expanded="${!!v.svzSh}">${ic('caret-right', 14)}Comodità<span>Ctrl / · [ ] · Alt · Ctrl D</span></button>`
    + (v.svzSh ? '<div class="svz-shb"><kbd>Ctrl /</kbd> cerca qualsiasi strumento o comando · <kbd>[</kbd> <kbd>]</kbd> cambiano lo spessore mentre disegni (<kbd>Maiusc</kbd> ×10) · trascina con <kbd>Alt</kbd> per lasciare una copia, poi <kbd>Ctrl D</kbd> la ripete · tasto destro su una casella: gli strumenti fratelli · «Fissa» mette uno strumento nell\'astuccio</div>' : '')
    + '</div>';
}
function svzRecolor(v, from, to) {
  const d = v.d, list = [];
  (function walk(n) { for (const k of svgEls(n)) { const m = svkStyleOf(k); for (const prop of ['fill', 'stroke']) { const x = m.get(prop); if (x && x.toLowerCase() === from) list.push([svgPath(k), prop]); } walk(k); } })(d.good.svg);
  if (!list.length) return;
  svkCommit(v, `Cambiato ${from} in ${to} (${list.length} ${list.length === 1 ? 'volta' : 'volte'})`, () => { for (const [p, prop] of list) { const n = svgAt(d, p); if (n) svgSet(d, p, svgPropEdits(d, n, prop, to, false)); } });
}
function svzStackClick(e) {
  const v = FOCUS && FOCUS.svg; if (!v || !e.target.closest) return;
  const q = e.target.closest('[data-svzq]');
  if (q) { const r = svzCmdRows().find((x) => x.id === q.dataset.svzq); if (r) svzRun(v, r); return; }
  const s = e.target.closest('[data-svzs]');
  if (s) {
    const k = s.dataset.svzs;
    if (k === 'all') svzAllFor(v, s); else if (k === 'same') svkSimilar(v); else if (k === 'inv') svkInvert(v);
    else if (k === 'tips') { v.svzSh = !v.svzSh; renderStack(false); }
    return;
  }
  const c = e.target.closest('[data-svzrc]');
  if (c) {
    const from = c.dataset.svzrc, { own, ink } = svkPalette(v);
    const sw = ([x, t]) => `<button type="button" class="pdk-c" data-svzto="${x}" aria-label="${esc(t)}" data-tip="${esc(t)}" style="--c:${svkInk(x, v)}"></button>`;
    svzFloat(v, 'recolor', 'svz-cpop', `<p class="sec">Cambia <code>${from}</code> in…<span>ovunque</span></p><div class="svd-sw">${own.filter(([x]) => x.toLowerCase() !== from).map(sw).join('')}</div><div class="svd-sw">${ink.map(sw).join('')}</div>`, c, {
      host: app, how: 'left', label: `Cambia ${from}`,
      click: (ev) => { const b = ev.target.closest('[data-svzto]'); if (!b) return; svzFloatOff(v); svzRecolor(v, from, b.dataset.svzto); },
    });
  }
}

/* ——— i collegamenti ——— */
function svzWire(v) {
  const dk = v.dock;
  dk.addEventListener('click', (e) => svzDockClick(v, e));
  { const sc = $('.svz-scroll', dk); if (sc) sc.addEventListener('scroll', () => svzArrEnds(v), { passive: true }); }
  /* la pressione lunga, il tasto destro o ↑ su una casella aprono la tendina senza cambiare strumento */
  dk.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('[data-svz-t][aria-haspopup]'); v.svzHeld = false; if (!b || e.button !== 0) return;
    const t = setTimeout(() => { v.svzHeld = true; const s = svzSlots(svzFull()).find((x) => x.slot === b.dataset.svzT); if (s) svzFly(v, b, s, false); }, PDK_HOLD);
    const off = () => { clearTimeout(t); removeEventListener('pointerup', off, true); removeEventListener('pointercancel', off, true); };
    addEventListener('pointerup', off, true); addEventListener('pointercancel', off, true);
  });
  dk.addEventListener('contextmenu', (e) => {
    const b = e.target.closest('[data-svz-t][aria-haspopup]');
    if (b) { const s = svzSlots(svzFull()).find((x) => x.slot === b.dataset.svzT); if (s) svzFly(v, b, s, false); return; }
    const m = e.target.closest('[data-svz-tool]');
    if (m) openMenu(m, () => [{ t: 'Togli dall\'astuccio', i: 'close', run: () => { const L = SVZ.mine[svzFull() ? 'full' : 'simple'], i = L.indexOf(m.dataset.svzTool); if (i >= 0) L.splice(i, 1); svzSave(); for (const x of svvLive) svkPaint(x); } }], { label: 'Fissato da te' });
  });
  dk.addEventListener('keydown', (e) => {
    const b = e.target.closest('[data-svz-t][aria-haspopup]'); if (!b) return;
    if (e.key === (PDF_HAND.side === 'basso' ? 'ArrowUp' : PDF_HAND.side === 'sinistra' ? 'ArrowRight' : 'ArrowLeft')) { e.preventDefault(); e.stopPropagation(); const s = svzSlots(svzFull()).find((x) => x.slot === b.dataset.svzT); if (s) svzFly(v, b, s, true); }
  });
  v.stage.addEventListener('pointermove', (e) => {
    const r = v.stage.getBoundingClientRect(), q = svkPt(v, e, r); SVZ.ptr = { v, X: q.X, Y: q.Y, x: q.x, y: q.y };
    if (!v.svzXYraf) v.svzXYraf = requestAnimationFrame(() => { v.svzXYraf = 0; svzXY(v); });
  });
  v.stage.addEventListener('pointerleave', () => { if (SVZ.ptr && SVZ.ptr.v === v) { SVZ.ptr = null; svzXY(v); } });
  /* la banda in fondo */
  const band = v.svzBand = document.createElement('div'); band.className = 'svz-band'; band.setAttribute('role', 'toolbar'); band.setAttribute('aria-label', 'Vista e agganci');
  v.body.after(band); band.addEventListener('click', (e) => svzBandClick(v, e));
  new ResizeObserver(() => { svzNarrow(v); if (v.svzF && v.svzF.parentElement === v.stage) svzPlace(v, v.svzF, v.svzFBy && v.svzFBy.closest('.pdk') ? v.svzFBy : null, v.svzFBy && v.svzFBy.closest('.pdk') ? '' : 'center'); }).observe(v.stage);
}
/* un clic fuori chiude il foglio che galleggia (la tendina «tenuta aperta» resta, se il clic è sul disegno) */
addEventListener('pointerdown', (e) => {
  for (const v of svvLive) {
    const f = v.svzF; if (!f || f.contains(e.target) || (v.svzFBy && v.svzFBy.contains(e.target))) continue;
    if (SVZ.keep && f.dataset.kind === 'fly' && (v.stage.contains(e.target) && !e.target.closest('.pdk'))) continue;
    if (e.target.closest && e.target.closest('.context-menu:not(.svz-float)')) continue;
    svzFloatOff(v);
  }
}, true);
stackEl.addEventListener('click', svzStackClick);
