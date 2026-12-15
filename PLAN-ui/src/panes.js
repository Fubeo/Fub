/* ——— i pannelli ———
   Da uno a quattro pannelli, disposti da un albero come in state/layout.ts (foglie e divisioni «row»/«col»).
   Niente barra delle schede: ogni pannello ha una sola intestazione (il file che mostra, quanti sono aperti,
   modalità, dividi, chiudi) e la sua carta. I file aperti sono di tutta la finestra (BUF, dal più recente):
   un pannello ne mostra uno, e li si scorre con lo scambiatore (switcher.js).
   L'editor vivo, il grafo e le impostazioni esistono una volta sola: li ospita il pannello che li mostra. */
const panesEl = $('#panes'), layEl = $('#lay'), park = $('#park');
const PANES = []; let FOCUS = null, paneSeq = 0, focusSeq = 0, swOpen = false;
const BUF = [];   /* i file aperti, dal più recente: sono della finestra, non del pannello */
const LIVE_ID = 'mostra', PANE_MIN = 300, PANE_MIN_H = 180, PANE_MAX = 4, GAP = 8, LINE = 30;
const FBAR = $('#fbar').outerHTML.replace(/\sid="[^"]*"/g, '');
const paneTpl = (key) => `<section class="pane" data-pane="${key}" aria-label="Pannello">
<header class="pane-head"><div class="ph-l" data-flip><button type="button" class="ph-doc" data-act="switch" aria-haspopup="dialog"><span class="ph-fmt"></span><span class="ph-dir"></span><span class="ph-name"></span><i class="ph-dirty" aria-hidden="true"></i></button><button type="button" class="ph-count" data-act="pills" aria-expanded="false"></button><div class="ph-tabs" role="tablist" aria-label="File aperti in questo pannello"></div></div><span class="grow ph-grab"></span><div class="ph-r" data-flip><button type="button" class="titlebar-btn lk-btn" data-act="link" aria-pressed="false" aria-label="Scorrono insieme" hidden>${ic('link')}</button><button type="button" class="titlebar-btn mode-btn" data-act="mode" aria-haspopup="menu" aria-expanded="false"></button><button type="button" class="titlebar-btn" data-act="split" aria-label="Dividi a destra" data-tip="Dividi a destra · con Maiusc: in basso|Ctrl \\">${ic('split')}</button><button type="button" class="titlebar-btn" data-act="pane-menu" aria-haspopup="menu" aria-label="Pannello e pagina" data-tip="Pannello e pagina">${ic('more')}</button><button type="button" class="titlebar-btn" data-act="pane-close">${ic('close')}</button></div></header>
<div class="pane-sheet"><div class="sheet-view view-live"></div><div class="sheet-view view-static" hidden><div class="win win-b" data-width="piena" data-density="comoda" data-motion="pieno" data-mode="scrittura" data-blocks="on" data-toolbar="compatta" data-hints="off" data-font="serif" data-wide="off"><div class="body"><main class="desk"><div class="sheet">${FBAR}<div class="scroll"><pre class="src" hidden></pre></div><aside class="peek" hidden aria-label="Sbirciata"></aside></div></main></div></div></div><div class="sheet-view view-host" hidden></div><div class="sheet-banner" role="status" hidden></div></div>
</section>`;
const paneOf = (t) => PANES.find((p) => p.el.contains(t)) || null;
/* la barra di scorrimento è della carta: sta sul suo bordo destro, e quando la carta si muove (un pannello accanto, un
   cassetto) va con lei. Quella del contenuto resterebbe ferma al posto d'arrivo, staccata dal bordo per tutta la corsa. */
function paneBar(p) {
  const el = document.createElement('i'), th = document.createElement('i'); el.className = 'pane-bar'; el.setAttribute('aria-hidden', 'true'); el.hidden = true; el.append(th); p.el.append(el);
  let sc = null, raf = 0, quiet = 0;
  const draw = () => {
    raf = 0; const ch = sc && sc.isConnected ? sc.clientHeight : 0, sh = ch ? sc.scrollHeight : 0;
    if (sh <= ch + 1) { el.hidden = true; return; }
    const top = sc.getBoundingClientRect().top - p.el.getBoundingClientRect().top + 4, track = ch - 8, h = Math.max(28, Math.round(track * ch / sh));
    el.hidden = false; el.style.top = `${top}px`; el.style.height = `${track}px`; th.style.height = `${h}px`; th.style.transform = `translateY(${((track - h) * sc.scrollTop / (sh - ch)).toFixed(1)}px)`;
  };
  const ask = () => { if (!raf) raf = requestAnimationFrame(draw); };
  const onScroll = () => { ask(); el.dataset.live = ''; clearTimeout(quiet); quiet = setTimeout(() => delete el.dataset.live, 900); };
  const ro = new ResizeObserver(ask);
  el.addEventListener('pointerdown', (e) => {
    if (e.button || !sc) return; e.preventDefault(); e.stopPropagation();
    const r = el.getBoundingClientRect(), tr = th.getBoundingClientRect(), span = sc.scrollHeight - sc.clientHeight, room = r.height - tr.height;
    if (e.target !== th) { sc.scrollTop = span * clamp((e.clientY - r.top - tr.height / 2) / room, 0, 1); }   /* un clic sulla corsa porta lì */
    const grab = e.clientY - th.getBoundingClientRect().top; el.setPointerCapture(e.pointerId); el.dataset.drag = '';
    const mv = (ev) => { sc.scrollTop = span * clamp((ev.clientY - r.top - grab) / room, 0, 1); };
    const up = () => { el.removeEventListener('pointermove', mv); delete el.dataset.drag; };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  });
  return { el, ask, bind(next) { if (sc) sc.removeEventListener('scroll', onScroll); ro.disconnect(); sc = next || null; if (sc) { sc.addEventListener('scroll', onScroll, { passive: true }); ro.observe(sc); for (const c of sc.children) ro.observe(c); } ask(); } };
}
function makePane() {
  const tmp = document.createElement('div'); tmp.innerHTML = paneTpl('p' + ++paneSeq);
  const el = tmp.firstElementChild, q = (s) => $(s, el);
  const p = { el, active: null, hist: [], hi: -1, view: null, cmp: false, cur: null, kind: null, shown: null, saved: 'done', stamp: 0,
    head: q('.pane-head'), sheet: q('.pane-sheet'), vLive: q('.view-live'), vStatic: q('.view-static'), vHost: q('.view-host'), banner: q('.sheet-banner'), modeBtn: q('.mode-btn'),
    winB: q('.win-b'), scroll: q('.win-b .scroll'), src: q('.win-b .src'), peek: q('.win-b .peek') };
  p.shown = p.vLive; p.fade = fades(p.scroll); p.bar = paneBar(p);
  $$('button', $('.fbar', p.winB)).forEach((b) => { b.tabIndex = -1; b.removeAttribute('title'); });
  el.addEventListener('pointerdown', () => { if (FOCUS !== p) focusPane(p); }, true);
  el.addEventListener('focusin', () => { if (FOCUS !== p && PANES.includes(p)) focusPane(p); });
  p.scroll.addEventListener('scroll', () => { if (FOCUS === p) askSpy(); }, { passive: true });
  p.head.addEventListener('contextmenu', (e) => { e.preventDefault(); const tb = e.target.closest('[data-tab]'), at = { x: e.clientX, y: e.clientY }; if (tb) tabMenu(p, tb.dataset.tab, { at }); else headMenu(p, { at }); });
  p.head.addEventListener('auxclick', (e) => { if (e.button === 1 && !e.target.closest('.ph-r')) { e.preventDefault(); const tb = e.target.closest('[data-tab]'); closeBuf(tb ? tb.dataset.tab : p.active); } });   /* il tasto centrale chiude il file, come su una scheda */
  syncWinB(p);
  return p;
}
/* le pagine ferme prendono luce, densità e moto dall'editor */
function syncWinB(p) { for (const k of ['light', 'density', 'motion', 'hints']) p.winB.dataset[k] = win.dataset[k]; }
function focusPane(p, redraw = true) {
  if (FOCUS === p) return; FOCUS = p; p.stamp = ++focusSeq;
  PANES.forEach((q) => q.el.toggleAttribute('data-focus', q === p));
  bufTouch(p.active);
  syncKeys(); navDraw();
  if (redraw) { drawStatus(true); renderSide(true); S.linksAll = false; spy(); renderStack(true); markRail(true); }
}
/* i tasti dell'editor valgono solo quando il pannello a fuoco è la nota viva, e nessuna tavola le sta sopra */
function syncKeys() { keys.hidden = !(FOCUS && FOCUS.kind === 'live' && !FOCUS.view) || !!palOpen || swOpen; }
const otherPane = (from) => PANES.filter((q) => q !== from).sort((a, b) => b.stamp - a.stamp)[0] || null;

/* ——— i file aperti ———
   Sono di tutta la finestra, in ordine d'uso. Un pannello ne mostra uno; chiudere un pannello non chiude il file. */
const docIcon = (id) => N[id].icon ? `<span class="emo" aria-hidden="true">${N[id].icon}</span>` : ic(N[id].ico || (N[id].kind ? 'type' : N[id].type === 'Persona' ? 'user' : N[id].date ? 'calendar' : 'note'));
/* il formato sta scritto: MD, PDF, SVG, DOCX (ui/format-kind.ts ha le sigle; per le viste parla la figura).
   Un `.excalidraw.md` dice EX come il margine, un `.base` dice BASE, uno script `.js` dice JS (v25). */
const fmtOf = (id) => { if (N[id].ob && N[id].base) return 'BASE'; if (N[id].ob && N[id].js) return 'JS'; if (N[id].view === 'canvas') return 'CANVAS'; if (exIs(id)) return 'EX'; const v = N[id].view; if (v === 'img') return N[id].t.split('.').pop().toUpperCase(); return v === 'pdf' ? 'PDF' : v === 'svg' ? 'SVG' : v === 'docx' ? 'DOCX' : v === 'xlsx' ? 'XLSX' : v ? '' : 'MD'; };
const fmtChip = (id) => { const f = fmtOf(id); return f ? `<i class="ph-chip" data-f="${f.toLowerCase()}">${f}</i>` : ic(N[id].ico || 'note', 14); };
const uniq = (id) => !!N[id].view && !isPdf(id) && !isSvg(id) && !isImg(id) && N[id].view !== 'empty' && N[id].view !== 'canvas';   /* il grafo, le impostazioni: una vista sola per finestra. Un PDF e un disegno si aprono anche in due pannelli */
const visIn = (id, but) => PANES.find((q) => q !== but && q.active === id) || null;
const nextHidden = (but) => BUF.find((x) => x !== but && !visIn(x)) || null;
function bufTouch(id) { if (!id || !N[id] || N[id].view === 'empty') return; const i = BUF.indexOf(id); if (i > 0) BUF.splice(i, 1); if (i) BUF.unshift(id); }
function drawHead(p) {
  const id = p.active, n = N[id]; if (!n) return;
  const dir = n.path && n.path.length ? (n.dirPage ? n.path[n.path.length - 2] || '' : n.path[n.path.length - 1]) : '', many = PANES.length > 1, full = PANES.length >= PANE_MAX;
  $('.ph-fmt', p.head).innerHTML = fmtChip(id); $('.ph-dir', p.head).textContent = dir; $('.ph-name', p.head).textContent = n.t;
  const doc = $('.ph-doc', p.head), x = $('[data-act="pane-close"]', p.head), sp = $('[data-act="split"]', p.head);
  doc.dataset.tip = 'Passa a un altro file aperto|Ctrl Tab'; doc.setAttribute('aria-label', `${n.t}. Passa a un altro file aperto`);
  x.dataset.tip = many ? 'Chiudi il pannello · il file resta aperto' : 'Chiudi il file'; x.setAttribute('aria-label', many ? 'Chiudi il pannello' : 'Chiudi il file'); x.disabled = !many && n.view === 'empty';
  sp.disabled = full; p.head.toggleAttribute('data-dirty', p.saved === 'saving');
  drawTabs(p);   /* il numero dei file del pannello e le loro pillole (tabs.js) */
  lkHead(p); rpHead(p);   /* la catena e quanto hai letto (legato.js) */
}
const drawHeads = () => { PANES.forEach(drawHead); markOpen(); navDraw(); };
function closeBuf(id) {
  const i = BUF.indexOf(id); if (i < 0) return;
  BUF.splice(i, 1);
  if (N[id].view === 'web') webClose(id);
  for (const p of [...PANES]) {
    if (!PANES.includes(p)) continue;
    if (p.active !== id) { if (isPdf(id)) pdfDrop(p, id); else if (isImg(id)) imgDrop(p, id); else if (isSvg(id)) svgDrop(p, id); else if (isCanvas(id)) cvDrop(p, id); else exDrop(p, id); continue; }
    const next = nextHidden(id);
    if (next) show(next, { pane: p, bg: p !== FOCUS });
    else if (PANES.length > 1) closePane(p);
    else show('vuoto', { pane: p });   /* chiuso l'ultimo file, il pannello è vuoto: mostra da dove riprendere */
  }
  drawHeads();
}
function headMenu(p, o) {
  const id = p.active, n = N[id], bare = n.view === 'empty', others = BUF.filter((x) => x !== id);
  openMenu(o.anchor || p.head, () => [{ h: 'File' },
    { t: 'File aperti…', i: 'layers', hint: 'Ctrl Tab', run: () => openSwitcher({ pane: p }) },
    { t: 'Chiudi il file', i: 'close', off: bare, run: () => closeBuf(id) },
    { t: 'Chiudi gli altri file', off: !others.length, run: () => others.forEach(closeBuf) },
    ...(inTree(id) ? [{ t: 'Mostra nell\'albero', i: 'note', run: () => reveal(id) }] : []),
    ...(isNote(id) ? [{ t: 'Copia il link', i: 'link', run: () => toast(`Copiato: <b>[[${esc(n.t)}]]</b>`) }] : n.view === 'graph' ? [{ t: 'Rimetti in ordine il grafo', i: 'restore', run: () => graphShuffle() }] : []),
    '-', ...paneItems(p)], { ...o, label: `Azioni per ${n.t}` });
}
/* ciò che riguarda il pannello: la sua cronologia (le frecce in alto a sinistra, tabs.js; Alt ← e Alt →), dividere, pareggiare, chiudere */
function paneItems(p) {
  const many = PANES.length > 1, full = PANES.length >= PANE_MAX;
  return [{ h: 'Pannello' },
    { t: 'Indietro', i: 'arrow-left', hint: 'Alt ←', off: p.hi <= 0, run: () => doAct('back', null, p) },
    { t: 'Avanti', i: 'arrow-right', hint: 'Alt →', off: p.hi >= p.hist.length - 1, run: () => doAct('fwd', null, p) },
    '-',
    { t: 'Dividi a destra', i: 'split', hint: 'Ctrl \\', off: full, run: () => splitFrom(p, 'right') },
    { t: 'Dividi in basso', i: 'split-down', off: full, run: () => splitFrom(p, 'bottom') },
    ...(many ? [{ t: 'Parti uguali', i: 'grid', run: () => equalize() }, { t: 'Chiudi il pannello', i: 'close', d: 'Il file resta fra quelli aperti', run: () => closePane(p) }] : []),
    '-', { t: REC.st === 'off' ? 'Registra audio' : 'Ferma e salva la registrazione', i: REC.st === 'off' ? 'mic' : 'stop', hint: 'Ctrl Alt R', run: () => avRecToggle(p) },
    '-', ...lkItems(p)];   /* collegare, affiancare la Lettura (legato.js) */
}

/* ——— aprire un file: nel pannello a fuoco, oppure accanto ——— */
function openFolders(id) { const n = N[id]; if (!n.path || S.space !== 'vault' || S.panel !== 'note') return; for (let i = 1; i <= n.path.length; i++) S.open[dirKey(n.path.slice(0, i))] = true; }
function refresh(p, animate) {
  caption(p, animate); drawMode(p);
  if (p !== G.pane) graphSeed();
  if (p !== FOCUS) { drawHeads(); return; }
  renderSide(animate); spy(); renderStack(animate); markRail(animate);
  drawHeads();
}
/* o.pane: in quale pannello · o.bg: senza spostare il fuoco · o.force: anche se la vista è già in un altro pannello ·
   o.still: senza moto · o.hist: è un passo della cronologia del pannello */
function show(id, o = {}) {
  if (!N[id] || N[id].gone) return;
  let p = o.pane || FOCUS;
  if (uniq(id) && !o.force) { const owner = visIn(id); if (owner) p = owner; }   /* il grafo e le impostazioni: uno solo, dov'è già */
  const moved = !o.bg && p !== FOCUS; if (moved) focusPane(p, false);
  const bare = N[id].view === 'empty';   /* il foglio vuoto non è un file aperto */
  if (!bare) { if (!o.bg) bufTouch(id); else if (!BUF.includes(id)) BUF.push(id); }
  if (id === p.active) { if (moved) refresh(p, true); else drawHeads(); return; }
  const lev = !o.still && PREF.tabSwitch === 'levita' && !reduced() && p.active && p.kind && p.el.isConnected ? levOut(p) : null;
  rpLeave(p);   /* il punto del file che se ne va (legato.js) */
  p.active = id; p.cur = null; p.saved = 'done'; S.linksAll = false; tabSeen(id, p);
  if (!o.hist && !bare) { p.hist = p.hist.slice(0, p.hi + 1); p.hist.push(id); p.hi = p.hist.length - 1; }
  openFolders(id);
  swapSheet(p, id, !o.still && !lev); rebalanceLive(p);
  if (lev) levIn(p, lev);
  refresh(p, !o.still); nbSync(p);   /* le schede in cima al foglio restano con la loro nota (attivita.js) */
  rpArrive(p, id, o);   /* «Ripreso a pagina…», e i collegati che seguono (legato.js) */
}
/* in un pannello preciso: una vista che esiste una volta sola lascia quello dov'era */
function showIn(p, id, o = {}) {
  const owner = uniq(id) ? visIn(id, p) : null;
  if (owner) show(nextHidden(id) || 'vuoto', { pane: owner, bg: true });
  show(id, { ...o, pane: p, force: true });
}
/* «a lato»: nel pannello accanto se c'è, altrimenti se ne apre uno a destra */
function openBeside(id, from = FOCUS) {
  if (!N[id] || N[id].gone) return;
  if (PANES.length < 2) { splitPane(from, id, 'right'); return; }
  showIn(otherPane(from), id);
}
/* se il pannello che mostrava l'editor vivo passa ad altro e un altro ne mostra lo specchio, lo specchio diventa l'editor */
function rebalanceLive(skip) {
  const owner = PANES.find((p) => p.kind === 'live' && p.active === LIVE_ID);
  if (owner) return;
  const q = PANES.find((p) => p !== skip && p.kind === 'mirror' && p.active === LIVE_ID && !p.view) || PANES.find((p) => p.kind === 'mirror' && p.active === LIVE_ID && !p.view);
  if (q) { swapSheet(q, LIVE_ID, false); caption(q, false); drawMode(q); syncKeys(); }
}
const dropFromPanes = (id) => { for (const p of PANES) { const k = p.hist.length; p.hist = p.hist.filter((x) => x !== id); p.hi = Math.max(0, p.hi - (k - p.hist.length)); } closeBuf(id); };

/* ——— l'albero della disposizione ———
   Una foglia è un pannello; una divisione ha un verso («row» affianca, «col» impila), i figli e le loro parti (sommano a 1).
   È il modello di state/layout.ts, col tetto di quattro foglie. Il DOM lo segue: i contenitori si rifanno a ogni cambio
   di struttura, gli elementi dei pannelli si riusano (e si spostano senza perdere scorrimento né fuoco). */
let LAY = null;
const dirOf = (edge) => edge === 'left' || edge === 'right' ? 'row' : 'col';
const isBefore = (edge) => edge === 'left' || edge === 'top';
function layFind(p, n = LAY, par = null, i = 0) {
  if (n.k === 'leaf') return n.p === p ? { n, par, i } : null;
  for (let j = 0; j < n.kids.length; j++) { const r = layFind(p, n.kids[j], n, j); if (r) return r; }
  return null;
}
/* un contenitore con un figlio solo si scioglie; due dello stesso verso, uno dentro l'altro, diventano uno */
function layTidy(n) {
  if (n.k === 'leaf') return n;
  n.kids = n.kids.map(layTidy);
  if (n.kids.length === 1) return n.kids[0];
  const kids = [], sizes = [];
  n.kids.forEach((c, i) => { if (c.k === 'split' && c.dir === n.dir) c.kids.forEach((g, j) => { kids.push(g); sizes.push(n.sizes[i] * c.sizes[j]); }); else { kids.push(c); sizes.push(n.sizes[i]); } });
  n.kids = kids; n.sizes = sizes; return n;
}
/* target: il pannello accanto a cui nasce; null = sul bordo di tutta l'area */
function layInsert(target, edge, p) {
  const dir = dirOf(edge), nu = { k: 'leaf', p }, first = isBefore(edge);
  if (!target) {
    if (LAY.k === 'split' && LAY.dir === dir) { const s = 1 / (LAY.kids.length + 1); LAY.sizes = LAY.sizes.map((x) => x * (1 - s)); if (first) { LAY.kids.unshift(nu); LAY.sizes.unshift(s); } else { LAY.kids.push(nu); LAY.sizes.push(s); } }
    else LAY = { k: 'split', dir, kids: first ? [nu, LAY] : [LAY, nu], sizes: [0.5, 0.5] };
    return;
  }
  const f = layFind(target), at = first ? 0 : 1;
  if (f.par && f.par.dir === dir) { const s = f.par.sizes[f.i] / 2; f.par.sizes[f.i] = s; f.par.kids.splice(f.i + at, 0, nu); f.par.sizes.splice(f.i + at, 0, s); }   /* stesso verso: un fratello, con metà della sua parte */
  else { const sp = { k: 'split', dir, kids: first ? [nu, f.n] : [f.n, nu], sizes: [0.5, 0.5] }; if (f.par) f.par.kids[f.i] = sp; else LAY = sp; }
}
function layRemove(p) {
  const f = layFind(p); if (!f || !f.par) return;
  f.par.kids.splice(f.i, 1); f.par.sizes.splice(f.i, 1);
  const sum = f.par.sizes.reduce((a, b) => a + b, 0); f.par.sizes = f.par.sizes.map((x) => x / sum);
  LAY = layTidy(LAY);
}
/* i rettangoli dei pannelli nel quadrato unitario: la mappa minuscola che dice dove sta un file */
function layRects(n = LAY, x = 0, y = 0, w = 1, h = 1, out = []) {
  if (n.k === 'leaf') { out.push({ p: n.p, x, y, w, h }); return out; }
  let o = 0; n.kids.forEach((c, i) => { const s = n.sizes[i]; if (n.dir === 'row') layRects(c, x + o * w, y, s * w, h, out); else layRects(c, x, y + o * h, w, s * h, out); o += s; });
  return out;
}
function paneMap(on, W = 14, H = 11, tree = LAY) {   /* tree: anche un albero salvato (i workspace) */
  const f = (v) => +v.toFixed(2);
  return `<svg class="ph-map" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" aria-hidden="true">${layRects(tree).map((r) => { const x0 = r.x * W + (r.x > 0.001 ? 0.5 : 0), y0 = r.y * H + (r.y > 0.001 ? 0.5 : 0), x1 = (r.x + r.w) * W - (r.x + r.w < 0.999 ? 0.5 : 0), y1 = (r.y + r.h) * H - (r.y + r.h < 0.999 ? 0.5 : 0); return `<rect${on(r.p) ? ' class="on"' : ''} x="${f(x0)}" y="${f(y0)}" width="${f(Math.max(1, x1 - x0))}" height="${f(Math.max(1, y1 - y0))}" rx="1.2"/>`; }).join('')}</svg>`;
}
const minW = (n) => n.k === 'leaf' ? PANE_MIN : n.dir === 'row' ? n.kids.reduce((s, c) => s + minW(c), 0) + GAP * (n.kids.length - 1) : Math.max(...n.kids.map(minW));
const minH = (n) => n.k === 'leaf' ? PANE_MIN_H : n.dir === 'col' ? n.kids.reduce((s, c) => s + minH(c), 0) : Math.max(...n.kids.map(minH));
/* quando la disposizione cambia, nessun pannello nasce sotto il suo minimo se lo spazio c'è: chi è troppo stretto sale
   al minimo, e lo spazio lo cedono gli altri in proporzione. Se lo spazio non basta per tutti, si divide secondo i minimi. */
function layFit(n = LAY, W = layEl.clientWidth, H = layEl.clientHeight) {
  if (n.k === 'leaf' || !W || !H) return;
  const row = n.dir === 'row', tot = row ? W - GAP * (n.kids.length - 1) : H, mins = n.kids.map((c) => (row ? minW(c) : minH(c)) / tot), need = mins.reduce((a, b) => a + b, 0);
  if (need >= 1) n.sizes = mins.map((m) => m / need);
  else {
    const pin = new Set(); let s = n.sizes.slice();
    for (;;) {
      const k = s.findIndex((x, i) => !pin.has(i) && x < mins[i] - 1e-6); if (k < 0) break; pin.add(k);
      const fixed = [...pin].reduce((a, i) => a + mins[i], 0), free = s.reduce((a, x, i) => a + (pin.has(i) ? 0 : x), 0);
      s = s.map((x, i) => (pin.has(i) ? mins[i] : free ? x * (1 - fixed) / free : x));
    }
    n.sizes = s;
  }
  n.kids.forEach((c, i) => layFit(c, row ? tot * n.sizes[i] : W, row ? H : tot * n.sizes[i]));
}
const grow = (n, c, i) => { c.el.style.flexGrow = n.sizes[i].toFixed(4); };
const moveIn = (host, el) => { try { if (host.moveBefore && el.isConnected && host.isConnected) { host.moveBefore(el, null); return; } } catch (e) { /* dove non c'è si ripiega sull'append */ } host.append(el); };
function mountNode(n, host) {
  if (n.k === 'leaf') { n.el = n.p.el; moveIn(host, n.el); return; }
  const box = document.createElement('div'); box.className = 'pane-split'; box.dataset.dir = n.dir; host.append(box); n.el = box;
  n.kids.forEach((c, i) => { if (i) box.append(paneDivider(n, i)); mountNode(c, box); grow(n, c, i); });
}
function rebuild() {
  const old = $$('.pane-split, .pane-divider', layEl), act = document.activeElement, tops = [];
  for (const e of $$('*', layEl)) if (e.scrollTop || e.scrollLeft) tops.push([e, e.scrollTop, e.scrollLeft]);
  layFit(); mountNode(LAY, layEl); if (LAY.k === 'leaf') LAY.el.style.flexGrow = '';
  old.forEach((e) => e.remove());
  for (const [e, t, x] of tops) { if (e.scrollTop !== t) e.scrollTop = t; if (e.scrollLeft !== x) e.scrollLeft = x; }
  if (act && act !== document.activeElement && act.isConnected && act !== document.body) act.focus({ preventScroll: true });
  layEl.dataset.n = String(PANES.length);
}
/* il divisore fra due vicini: mentre lo si trascina cambia solo il flex-grow dei due, e segue il puntatore senza moto.
   Si ferma a metà (uno scatto di 9 px) e al minimo dei pannelli, senza elastico. Lo stato è già nell'albero. */
function paneDivider(n, i) {
  const el = document.createElement('div'), row = n.dir === 'row';
  el.className = 'layout-divider pane-divider'; el.setAttribute('role', 'separator'); el.setAttribute('aria-orientation', row ? 'vertical' : 'horizontal'); el.setAttribute('aria-label', 'Quanto spazio a ciascun pannello'); el.tabIndex = 0;
  el.dataset.tip = 'Trascina per dare più spazio a un pannello · doppio clic: parti uguali';
  const now = () => n.sizes[i - 1] / (n.sizes[i - 1] + n.sizes[i]);
  const pair = () => { const a = n.kids[i - 1], b = n.kids[i], ra = a.el.getBoundingClientRect(), rb = b.el.getBoundingClientRect(), tot = row ? ra.width + rb.width : ra.height + rb.height; return { tot, start: row ? ra.left : ra.top, lo: Math.min(0.5, (row ? minW(a) : minH(a)) / tot), hi: 1 - Math.min(0.5, (row ? minW(b) : minH(b)) / tot), g: n.sizes[i - 1] + n.sizes[i] }; };
  const put = (f, g) => { n.sizes[i - 1] = g * f; n.sizes[i] = g * (1 - f); grow(n, n.kids[i - 1], i - 1); grow(n, n.kids[i], i); el.setAttribute('aria-valuenow', Math.round(f * 100)); };
  el.setAttribute('aria-valuenow', Math.round(now() * 100));
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); hideTip();
    const q = pair(), r = el.getBoundingClientRect(), grab = row ? e.clientX - r.left : e.clientY - r.top;
    el.dataset.drag = ''; app.dataset.resizing = row ? '' : 'row';
    const mv = (ev) => { const f = clamp(((row ? ev.clientX : ev.clientY) - grab - q.start) / q.tot, q.lo, q.hi), snap = Math.abs(f - 0.5) * q.tot < 9; el.toggleAttribute('data-snap', snap); put(snap ? 0.5 : f, q.g); };
    const up = () => { el.removeEventListener('pointermove', mv); delete el.dataset.drag; delete app.dataset.resizing; el.removeAttribute('data-snap'); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  });
  el.addEventListener('dblclick', () => stage(() => { n.sizes = n.kids.map(() => 1 / n.kids.length); n.kids.forEach((c, k) => grow(n, c, k)); }));
  el.addEventListener('keydown', (e) => { const d = (row ? { ArrowLeft: -24, ArrowRight: 24 } : { ArrowUp: -24, ArrowDown: 24 })[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); const q = pair(); put(clamp(now() + d / q.tot, q.lo, q.hi), q.g); });
  return el;
}
function equalize() {
  const walk = (n) => { if (n.k === 'leaf') return; n.sizes = n.kids.map(() => 1 / n.kids.length); n.kids.forEach((c, k) => { grow(n, c, k); walk(c); }); };
  stage(() => walk(LAY));
}

/* ——— il palco: quando la disposizione cambia, si muove la carta ———
   È la regola di shells/scrittoio/stage-motion.ts: ciò che c'è dentro un pannello va subito al suo posto; la carta parte
   dal rettangolo che occupava e arriva a quello nuovo (molla wide), sui due assi. Un pannello che cambia posto del tutto
   (uno scambio, uno spostamento: o.fly) viaggia intero. Nessuna transizione CSS tocca misure o posizioni: mentre si
   trascina un divisore o un bordo della finestra non c'è niente da animare, e quindi niente che possa restare indietro. */
const barsOf = (p) => (p.kind === 'graph' || p.kind === 'pdf' || p.kind === 'img' || p.kind === 'svg' || p.kind === 'ex' || p.kind === 'canvas' || p.kind === 'docx' || p.kind === 'xlsx' || p.kind === 'web' ? $$('.gbar', p.vHost) : p.kind === 'live' || p.kind === 'static' || p.kind === 'mirror' ? [p.kind === 'live' ? $('#fbar') : $('.fbar', p.winB), ...(p.banner.hidden ? [] : [p.banner])] : []).filter((e) => e && e.offsetParent);
let movingT = 0;
function stage(change, o = {}) {
  const fly = o.fly || null, els = $$('[data-flip]', app), was = els.map((e) => e.getBoundingClientRect());
  const p0 = new Map(PANES.map((p) => [p, p.el.getBoundingClientRect()]));
  const bars = PANES.flatMap(barsOf), b0 = bars.map((e) => e.getBoundingClientRect());
  change();
  if (reduced()) { settle(); return; }
  /* finché la carta corre, ciò che è appeso ai bordi del pannello (sfumature, barra di scorrimento) aspetta */
  app.dataset.moving = ''; clearTimeout(movingT); movingT = setTimeout(() => { delete app.dataset.moving; }, springMs('wide') + 30);
  const flown = [];
  for (const p of PANES) {
    const a = p0.get(p); if (!a) continue;   /* un pannello nuovo lo muove chi l'ha fatto nascere */
    const b = p.el.getBoundingClientRect();
    if (fly && fly.has(p)) {
      const dx = a.left - b.left, dy = a.top - b.top, dw = b.width - a.width, dh = b.height - a.height;
      if (Math.abs(dx) < 0.5 && Math.abs(dy) < 0.5 && Math.abs(dw) < 0.5 && Math.abs(dh) < 0.5) continue;
      flown.push(p.el); p.el.style.zIndex = '3';
      done(spring(p.el, 'wide', (v) => ({ transform: `translate(${dx * (1 - v)}px, ${dy * (1 - v)}px)` })), () => { p.el.style.zIndex = ''; });
      if (Math.abs(dw) > 0.5 || Math.abs(dh) > 0.5) {
        spring(p.el, 'wide', (v) => ({ right: `${dw * (1 - v)}px`, bottom: `${dh * (1 - v)}px` }), { pseudoElement: '::before' });
        if (dw > 0.5 || dh > 0.5) spring(p.sheet, 'wide', (v) => ({ clipPath: `inset(0 ${Math.max(0, dw) * (1 - v)}px ${Math.max(0, dh) * (1 - v)}px 0 round 12px)` }));
      }
      continue;
    }
    const dl = a.left - b.left, dr = b.right - a.right, dt = a.top - b.top, db = b.bottom - a.bottom;
    if (Math.abs(dl) < 0.5 && Math.abs(dr) < 0.5 && Math.abs(dt) < 0.5 && Math.abs(db) < 0.5) continue;
    spring(p.el, 'wide', (v) => ({ left: `${dl * (1 - v)}px`, right: `${dr * (1 - v)}px`, top: `${LINE + dt * (1 - v)}px`, bottom: `${db * (1 - v)}px` }), { pseudoElement: '::before' });
    if (Math.abs(dr) > 0.5 || Math.abs(dt) > 0.5) spring(p.bar.el, 'wide', (v) => ({ transform: `translate(${-dr * (1 - v)}px, ${dt * (1 - v)}px)` }));   /* la barra di scorrimento sta sul bordo della carta */
    /* dove la carta cresce, ciò che le sta sopra compare con lei */
    if (dl > 0.5 || dr > 0.5 || dt > 0.5 || db > 0.5) spring(p.sheet, 'wide', (v) => ({ clipPath: `inset(${Math.max(0, dt) * (1 - v)}px ${Math.max(0, dr) * (1 - v)}px ${Math.max(0, db) * (1 - v)}px ${Math.max(0, dl) * (1 - v)}px round 12px)` }));
  }
  const riding = (e) => flown.some((f) => f.contains(e));
  els.forEach((e, i) => {
    if (!e.isConnected || riding(e)) return; const r = e.getBoundingClientRect(); if (!r.width || !was[i].width) return;
    const dx = e.dataset.flip === 'c' ? was[i].left + was[i].width / 2 - r.left - r.width / 2 : was[i].left - r.left, dy = was[i].top - r.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) spring(e, 'wide', (v) => ({ transform: `translate(${dx * (1 - v)}px, ${dy * (1 - v)}px)` }));
  });
  /* i vassoi in cima al foglio seguono i due bordi della carta */
  bars.forEach((e, i) => { if (!e.isConnected || riding(e)) return; const r = e.getBoundingClientRect(), dl = Math.max(0, b0[i].left - r.left), dr = Math.max(0, r.right - b0[i].right), banner = e.classList.contains('sheet-banner'); if (dl > 0.5 || dr > 0.5) spring(e, 'wide', banner ? (v) => ({ left: `${12 + dl * (1 - v)}px`, right: `${12 + dr * (1 - v)}px` }) : (v) => ({ marginLeft: `${12 + dl * (1 - v)}px`, marginRight: `${12 + dr * (1 - v)}px` })); });
  graphResize();
}
/* un cassetto esce scivolando via col bordo della carta, e rientra dal suo bordo */
const AUTO = { sidebar: false, inspector: false }, HOLD = { sidebar: false, inspector: false };   /* AUTO: l'ha ritirato la finestra stretta; HOLD: l'ha voluto aperto chi usa */
function drawer(which, open, auto) {
  const side = which === 'sidebar', el = side ? $('#left') : $('#right-pane'), dir = side ? -1 : 1, chip = $('.vault-chip');
  if ((app.dataset[which] === 'open') === open) return;
  AUTO[which] = !!auto && !open; if (!auto) HOLD[which] = open;
  if (!open && !reduced()) {
    const w = el.offsetWidth, a = app.getBoundingClientRect(), out = [el.cloneNode(true)];
    if (side) { const c = chip.cloneNode(true), r = chip.getBoundingClientRect(); c.style.left = `${r.left - a.left}px`; out.push(c); }
    for (const g of out) { g.classList.add('is-ghost'); g.removeAttribute('id'); g.inert = true; g.setAttribute('aria-hidden', 'true'); $$('[id]', g).forEach((n) => n.removeAttribute('id')); $$('.row, .dlist', g).forEach((n) => n.classList.remove('row', 'drop-ok', 'dlist')); app.append(g); done(spring(g, 'wide', (v) => ({ transform: `translateX(${dir * w * v}px)` }), { fill: 'forwards' }), () => g.remove()); }
  }
  if (!open && el.contains(document.activeElement)) (side ? $(`[data-panel="${S.panel}"]`, ribbon) : $('[data-act="inspector"]')).focus({ preventScroll: true });
  stage(() => { app.dataset[which] = open ? 'open' : 'closed'; if (!side) $('[data-act="inspector"]').setAttribute('aria-pressed', String(open)); });
  if (open) { const w = el.offsetWidth; for (const e of side ? [el, chip] : [el]) spring(e, 'wide', (v) => ({ transform: `translateX(${dir * w * (1 - v)}px)` })); }
  if (side) { if (open) { segms.forEach((x) => x.place(false)); placeTree(false); } markRail(true); } else if (open) placeOutline(false);
}

/* ——— dividere, chiudere, spostare ——— */
/* il pannello nuovo esce da sotto il bordo di quello da cui è nato (al più 64 px, il 12% del suo lato).
   from: il pannello accanto a cui nasce, o null per un bordo di tutta l'area · edge: left, right, top, bottom */
function splitPane(from, id, edge = 'right', o = {}) {
  if (!N[id] || N[id].gone) return null;
  if (PANES.length >= PANE_MAX) { toast('Quattro pannelli sono il massimo: chiudine uno, oppure lascia il file al centro di un pannello.'); return null; }
  const p = makePane(), owner = uniq(id) ? visIn(id) : null;
  stage(() => {
    PANES.push(p); layInsert(from, edge, p); rebuild();
    if (owner) show(nextHidden(id) || 'vuoto', { pane: owner, bg: true, still: true });
    if (!o.bg) { FOCUS = p; p.stamp = ++focusSeq; PANES.forEach((q) => q.el.toggleAttribute('data-focus', q === p)); }
    show(id, { pane: p, still: true, force: true, bg: !!o.bg });
  });
  if (!reduced()) {
    const row = dirOf(edge) === 'row', travel = Math.min(64, (row ? p.el.offsetWidth : p.el.offsetHeight) * 0.12) * (isBefore(edge) ? 1 : -1);
    if (from) from.el.style.zIndex = '2'; p.el.style.zIndex = '1';
    done(spring(p.el, 'wide', (v) => ({ transform: row ? `translateX(${travel * (1 - v)}px)` : `translateY(${travel * (1 - v)}px)`, opacity: o01(v * 2.4) })), () => { if (from) from.el.style.zIndex = ''; p.el.style.zIndex = ''; });
  }
  syncKeys(); fitFrame(); drawHeads();
  return p;
}
/* dividere da un comando: nel pannello nuovo va il file aperto più recente che non si vede; se non ce n'è, è vuoto */
function splitFrom(p, edge) {
  const id = nextHidden() || 'vuoto';
  if (id === 'vuoto' && N[p.active].view === 'empty') { toast('Un pannello vuoto non si divide: apri prima un file.'); return null; }
  return splitPane(p, id, edge);
}
/* di un pannello chiuso resta per un momento la sagoma, che si dissolve mentre i vicini si allargano sopra il suo posto.
   Il file che mostrava resta fra quelli aperti. */
function closePane(p) {
  if (PANES.length < 2 || !PANES.includes(p)) return;
  rpLeave(p);
  const keep = FOCUS === p ? otherPane(p) : FOCUS, r = p.el.getBoundingClientRect(), a = layEl.getBoundingClientRect(), hadFocus = p.el.contains(document.activeElement);
  stage(() => {
    for (const n of [win, graphRoot, settingsRoot]) if (n && p.el.contains(n)) park.append(n);
    tabsAdopt(p, keep); pdfDrop(p); imgDrop(p); svgDrop(p); exDrop(p); cvDrop(p); p.el.remove(); PANES.splice(PANES.indexOf(p), 1); layRemove(p); rebuild();
    FOCUS = keep; keep.stamp = ++focusSeq; PANES.forEach((q) => q.el.toggleAttribute('data-focus', q === keep));
    const q = PANES.find((x) => x.active === LIVE_ID && !x.view && !x.el.contains(win));   /* l'editor vivo era lì: passa a chi ne mostrava lo specchio */
    if (q && !PANES.some((x) => x.el.contains(win))) { q.kind = null; swapSheet(q, LIVE_ID, false); caption(q, false); drawMode(q); }
  });
  if (!reduced()) {
    const g = document.createElement('i'); g.className = 'pane-ghost'; g.style.cssText = `left:${r.left - a.left}px;top:${r.top - a.top + LINE}px;width:${r.width}px;height:${r.height - LINE}px`;
    layEl.prepend(g); done(tween(g, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.97)' }], 220, undefined, { fill: 'forwards' }), () => g.remove());
  }
  bufTouch(keep.active); syncKeys(); refresh(keep, true); fitFrame();
  if (hadFocus) { const f = pillsOn(keep) ? $('.ph-tab[aria-selected="true"]', keep.head) : $('.ph-doc', keep.head); if (f) f.focus({ preventScroll: true }); }
}
/* due pannelli si scambiano di posto: i documenti non si rimontano, viaggiano le carte */
function swapPanes(a, b) {
  if (a === b) return;
  stage(() => { const fa = layFind(a), fb = layFind(b); fa.n.p = b; fb.n.p = a; rebuild(); }, { fly: new Set([a, b]) });
  focusPane(a); drawHeads();
}
/* un pannello va su un bordo di un altro (o di tutta l'area): il numero dei pannelli non cambia */
function movePane(p, target, edge) {
  if (p === target || PANES.length < 2) return;
  stage(() => { layRemove(p); layInsert(target, edge, p); LAY = layTidy(LAY); rebuild(); }, { fly: new Set([p]) });
  focusPane(p); fitFrame(); drawHeads();
}

/* le prese fra i cassetti e i pannelli: si trascinano, si muovono con le frecce, un doppio clic le rimette a posto */
function divider(el, prop, min, max, def, sign) {
  const get = () => parseFloat(getComputedStyle(app).getPropertyValue(prop)), put = (w) => { app.style.setProperty(prop, `${w}px`); settle(); };
  el.setAttribute('aria-valuemin', min); el.setAttribute('aria-valuemax', max);
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return; e.preventDefault(); el.setPointerCapture(e.pointerId); hideTip();
    const x0 = e.clientX, w0 = get(); el.dataset.drag = ''; app.dataset.resizing = '';
    const mv = (ev) => put(clamp(w0 + sign * (ev.clientX - x0), min, max));
    const up = () => { el.removeEventListener('pointermove', mv); delete el.dataset.drag; delete app.dataset.resizing; };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up, { once: true }); el.addEventListener('pointercancel', up, { once: true });
  });
  el.addEventListener('dblclick', () => { stage(() => app.style.setProperty(prop, `${def}px`)); settle(); });
  el.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); const n = clamp(get() + sign * (e.key === 'ArrowRight' ? 16 : -16), min, max); stage(() => app.style.setProperty(prop, `${n}px`)); settle(); });
}

/* ——— la finestra: si ridimensiona dai bordi, e la cornice le va dietro ———
   Mentre si trascina niente è animato: tutto segue il puntatore. Si anima solo ciò che cambia stato
   perché lo spazio non basta più: il margine si ritira per primo, poi il vault; tornano in ordine inverso. */
const WIN = { w: null, h: null, stop: null };
const deskW = () => root.dataset.stageFs === 'on' ? innerWidth : $('.scorri').clientWidth - 8;
const winW = () => app.getBoundingClientRect().width;
function setWin(w, h) {
  if (w !== undefined) { WIN.w = w; if (w === null) app.style.removeProperty('--win-w'); else app.style.setProperty('--win-w', `${Math.round(w)}px`); }
  if (h !== undefined) { WIN.h = h; if (h === null) app.style.removeProperty('--win-h'); else app.style.setProperty('--win-h', `${Math.round(h)}px`); }
}
function winTo(target) {   /* target in px, oppure null = piena */
  if (WIN.stop) WIN.stop();
  const from = winW(), to = target === null ? deskW() : Math.min(target, deskW());
  if (target === null && WIN.w !== null) WIN.last = WIN.w;
  HOLD.sidebar = HOLD.inspector = false;
  WIN.stop = runSpring('wide', from, to, (v) => setWin(v), () => { WIN.stop = null; if (target === null) setWin(null); markWin(); });
  markWin(target);
}
let winSeg = null;
function markWin(t) { if (app.dataset.mobile === 'phone') { if (winSeg) winSeg.set('phone', true); return; } const w = t !== undefined ? t : WIN.w; if (winSeg) winSeg.set(w === null ? 'piena' : Math.abs(w - 760) < 2 ? '760' : Math.abs(w - 1100) < 2 ? '1100' : null, true); $('[data-act="win-max"]').setAttribute('aria-pressed', String(w === null)); }
for (const g of $$('.win-grip', app)) g.addEventListener('pointerdown', (e) => {
  if (e.button) return; e.preventDefault(); g.setPointerCapture(e.pointerId); if (WIN.stop) WIN.stop();
  const ax = g.dataset.grip.includes('r'), ay = g.dataset.grip.includes('b'), r = app.getBoundingClientRect(), x0 = e.clientX, y0 = e.clientY;
  app.dataset.resizing = g.dataset.grip;
  const mv = (ev) => setWin(ax ? clamp(r.width + ev.clientX - x0, 720, Math.max(720, deskW())) : undefined, ay ? clamp(r.height + ev.clientY - y0, 520, 1000) : undefined);
  const up = () => { g.removeEventListener('pointermove', mv); delete app.dataset.resizing; HOLD.sidebar = HOLD.inspector = false; if (WIN.w !== null && WIN.w >= deskW() - 1) setWin(null); markWin(); fitFrame(); };
  g.addEventListener('pointermove', mv); g.addEventListener('pointerup', up, { once: true }); g.addEventListener('pointercancel', up, { once: true });
});
let fitT = 0;
function fitFrame() {
  if (app.dataset.mobile === 'phone' || app.dataset.focusMode !== undefined || app.dataset.export !== undefined) return;
  const W = app.clientWidth, cs = getComputedStyle(app), sw = parseFloat(cs.getPropertyValue('--side-w')), iw = parseFloat(cs.getPropertyValue('--insp-w'));
  const need = PANES.length > 1 ? minW(LAY) : 440, side = app.dataset.sidebar === 'open', insp = app.dataset.inspector === 'open';   /* quante colonne di pannelli stanno affiancate */
  const room = (s, i) => W - 40 - (s ? sw : 0) - (i ? iw : 0) - 8;
  const short = room(side, insp) < need;
  if (short && insp && !HOLD.inspector) drawer('inspector', false, true);
  else if (short && side && !HOLD.sidebar) drawer('sidebar', false, true);
  else if (short && insp && side) drawer('inspector', false, true);   /* tutti e due voluti e non ci stanno: resta l'ultimo chiesto, il vault */
  else if (!short && AUTO.sidebar && room(true, insp) >= need + 40) drawer('sidebar', true, true);
  else if (!short && AUTO.inspector && !AUTO.sidebar && room(side, true) >= need + 40) drawer('inspector', true, true);
  else return;
  clearTimeout(fitT); fitT = setTimeout(fitFrame, 60);   /* un passo alla volta, finché serve */
}
