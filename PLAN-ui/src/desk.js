/* ——— la Scrivania, e il foglio vuoto ———
   Nell'app la Scrivania è la vista `desk` del componente Dashboard (crates/fub-features/src/dashboard/desk.rs): una
   pagina dell'area principale fatta di riquadri — Appuntate, Recenti, Compiti di oggi, una Base, Il mese — che si
   tolgono, si rimettono e si ordinano. L'elenco dei riquadri mostrati, nell'ordine, è un'impostazione del vault
   (`desk.tiles`); la Base scelta è `desk.base`. Qui è disegnata come una pagina di Fub: la data, il titolo nel
   carattere dei titoli, i gesti per cominciare, e sotto i riquadri.
   I riquadri stanno in due colonne indipendenti, e si governano come quelli del margine: si prendono dalla testata e
   si posano altrove, anche nell'altra colonna, col gesto dei blocchi dell'editor (lift.js); il bordo in basso dà
   l'altezza (tanti pixel, oppure «quanto il contenuto») e si incastra sulle guide; il divisore fra le colonne dà più
   posto all'una o all'altra. In un foglio stretto le colonne vanno una sotto l'altra. Rispetto all'app servono in più:
   l'ordine per colonna, l'altezza di ogni riquadro, la parte delle due colonne.
   Il foglio vuoto (shells/scrittoio/sheets/desk.ts: ciò che offre un riquadro senza linguette) ha la stessa mano. */
const TILES = { pinned: ['Appuntate', 'pin'], recent: ['Recenti', 'clock'], tasks: ['Compiti di oggi', 'task'], month: ['Il mese', 'calendar'], base: ['Base', 'properties'] };
const DESK = { cols: [[{ id: 'pinned', h: 'fit' }, { id: 'tasks', h: 'fit' }, { id: 'base', h: 'fit' }], [{ id: 'recent', h: 'fit' }, { id: 'month', h: 'fit' }]], split: 0.5, base: 'Opera', rows: 8 };
/* la disposizione scelta resta in questo browser, se può, come quella del margine: è una comodità, non un dato */
const DESK_KEY = 'fub-sim-scrivania-1';
try {
  const d = JSON.parse(localStorage.getItem(DESK_KEY) || 'null'), ok = (t) => t && TILES[t.id] && (t.h === 'fit' || (typeof t.h === 'number' && t.h >= 76 && t.h <= 1600));
  if (d && Array.isArray(d.cols) && d.cols.length === 2 && d.cols.every((c) => Array.isArray(c) && c.every(ok)) && new Set(d.cols.flat().map((t) => t.id)).size === d.cols.flat().length) {
    DESK.cols = d.cols.map((c) => c.map((t) => ({ id: t.id, h: t.h })));
    if (typeof d.split === 'number' && d.split >= 0.3 && d.split <= 0.7) DESK.split = d.split;
    if (d.base === '' || TYPES.some((t) => t[0] === d.base)) DESK.base = d.base;
  }
} catch (e) { /* senza memoria: la disposizione di serie */ }
let deskSaving = 0;
const saveDesk = () => { clearTimeout(deskSaving); deskSaving = setTimeout(() => { try { localStorage.setItem(DESK_KEY, JSON.stringify({ cols: DESK.cols, split: DESK.split, base: DESK.base })); } catch (e) { /* senza memoria va bene lo stesso */ } }, 250); };
const RECENT = [['mostra', '2 ore fa'], ['d21', 'stamattina'], ['allestimento', 'ieri'], ['banco', 'ieri'], ['prestiti', 'giovedì'], ['sintassi', 'mercoledì'], ['benvenuto', 'il 14 novembre']];
let deskRoot = null, emptyRoot = null;
const where = (id) => (N[id].path || []).join(' / ') || 'Vault';
const dRow = (id, note, k) => `<button type="button" class="d-row" data-nid="${id}" data-k="${k}-${id}">${rowIcon(id)}<span class="d-name">${esc(N[id].t)}</span><small>${esc(note)}</small></button>`;
const dMore = (n) => (n > 0 ? `<div class="d-more">e altre ${n}</div>` : '');
const dNone = (b, t) => `<div class="vuoto"><b>${b}</b>${t}</div>`;
function tileBody(id) {
  if (id === 'pinned') {
    const l = S.pinned.filter(isNote);
    return [l.length, l.length ? `<div class="d-cards">${l.slice(0, DESK.rows).map((x) => `<button type="button" class="d-card" data-nid="${x}"><span class="d-card-h">${rowIcon(x)}<b>${esc(N[x].t)}</b></span><span class="d-card-p">${esc(N[x].live ? ($('#blocks .blk[data-t="p"] .bc') || { textContent: '' }).textContent.trim().slice(0, 96) : String((N[x].p || [''])[0]).replace(/<[^>]+>/g, '').slice(0, 96))}</span><small>${esc(where(x))}</small></button>`).join('')}</div>${dMore(l.length - DESK.rows)}` : dNone('Nessuna nota appuntata.', 'Le note che appunti compaiono qui.')];
  }
  if (id === 'recent') { const l = RECENT.filter(([x]) => isNote(x)); return [l.length, l.length ? l.slice(0, DESK.rows).map(([x, when]) => dRow(x, `${when} · ${where(x)}`, 'rec')).join('') : dNone('Nessuna nota nel vault.', '')]; }
  if (id === 'tasks') {
    const all = TODO.map((x, i) => i), late = all.filter((i) => TODO[i].due < TODAY && !doneTodo.has(i)), now = all.filter((i) => TODO[i].due === TODAY);
    const row = (i) => { const x = TODO[i], on = doneTodo.has(i); return `<div class="d-task" data-todo="${i}" role="checkbox" aria-checked="${on}" tabindex="0"${on ? ' data-done' : ''}><i class="row-box"${on ? ' data-on' : ''}>${ic('check', 12)}</i><span class="d-name">${esc(x.t)}</span><small>${TODO[i].due < TODAY ? `<span class="late">${dueLabel(x.due)}</span> · ` : ''}${esc(N[x.from] ? N[x.from].t : '')}</small></div>`; };
    return [now.filter((i) => !doneTodo.has(i)).length + late.length, (late.length ? `<div class="d-sub">In ritardo</div>${late.map(row).join('')}` : '') + (now.length ? `${late.length ? '<div class="d-sub">Oggi</div>' : ''}${now.map(row).join('')}` : late.length ? '' : dNone('Nessun compito per oggi.', 'I compiti con la data di oggi compaiono qui.'))];
  }
  if (id === 'month') return [MESI[CAL.m].slice(0, 3), calendarHTML('desk-cal')];
  const kind = DESK.base, l = kind ? ofType(kind) : [], T = TYPES.find((t) => t[0] === kind);
  return [l.length || '', `<div class="d-base-h"><button type="button" class="d-pick" data-desk-base aria-haspopup="menu" aria-expanded="false">${ic('type', 14)}<b>${T ? T[1] : 'Nessuna Base'}</b>${ic('caret-down', 12)}</button><span class="grow"></span>${T ? `<button type="button" class="d-link" data-nid="${T[2]}">Apri la Base</button>` : ''}</div>`
    + (l.length ? `<div class="d-base" role="table" aria-label="${T[1]}"><div class="d-base-r head" role="row"><span role="columnheader">Nome</span><span role="columnheader">Cartella</span><span role="columnheader">Stato</span></div>${l.slice(0, DESK.rows).map((x) => `<button type="button" class="d-base-r" role="row" data-nid="${x}"><span role="cell">${rowIcon(x)}<b>${esc(N[x].t)}</b></span><span role="cell">${esc(where(x))}</span><span role="cell">${N[x].s ? `<i class="d-state k-${N[x].s[1]}">${N[x].s[0]}</i>` : '—'}</span></button>`).join('')}</div>${dMore(l.length - DESK.rows)}` : dNone(kind ? 'Questa Base non ha righe.' : 'Nessuna Base scelta.', 'Scegli qui sopra quale Base mostrare.'))];
}
const tileEl = (id) => deskRoot && $(`.tile[data-tile="${id}"]`, deskRoot);
const colsEl = () => $$('.d-col', deskRoot);
const tilesEl = () => $$('.d-col > .tile', deskRoot);
const tileAt = (id) => { for (let c = 0; c < DESK.cols.length; c++) { const i = DESK.cols[c].findIndex((t) => t.id === id); if (i >= 0) return { c, i, t: DESK.cols[c][i] }; } return null; };
function deskHead() {
  const d = dateOf(TODAY), late = TODO.filter((x, i) => x.due < TODAY && !doneTodo.has(i)).length, now = TODO.filter((x, i) => x.due === TODAY && !doneTodo.has(i)).length, say = [now ? `${now} ${now === 1 ? 'compito' : 'compiti'} per oggi` : 'niente in scadenza oggi', late ? `${late} in ritardo` : '', dailyOf(TODAY) ? 'la nota di oggi c\'è già' : 'la nota di oggi è da cominciare'].filter(Boolean).join(' · ');
  return `<p class="d-eyebrow">${cap(GIORNI[dow(TODAY)])} ${d.getDate()} ${MESI[d.getMonth()]} ${d.getFullYear()} <span>settimana ${isoWeek(TODAY)}</span></p><h1 class="d-title">Scrivania</h1><p class="d-lead">${cap(say)}.</p>`;
}
const deskActs = (first) => `<div class="d-acts" role="group" aria-label="Per cominciare"><button type="button" class="d-act${first ? ' primary' : ''}" data-act="new">${ic('compose')}Nuova nota</button><button type="button" class="d-act" data-desk="today">${ic('calendar')}Nota di oggi</button><button type="button" class="d-act" data-act="new-typed" aria-haspopup="menu" aria-expanded="false">${ic('template')}Da un modello</button><button type="button" class="d-act" data-desk="open">${ic('search')}Apri una nota<kbd>Ctrl O</kbd></button></div>`;
function tileMake(id) {
  const el = document.createElement('section'), n = TILES[id][0]; el.className = 'box tile'; el.dataset.tile = id; el.setAttribute('aria-label', n);
  el.innerHTML = `<header class="box-h"><button type="button" class="box-grip" aria-label="Sposta «${n}»: trascina, oppure Ctrl Maiusc e le frecce. Un clic apre il menu" aria-keyshortcuts="Control+Shift+ArrowUp Control+Shift+ArrowDown Control+Shift+ArrowLeft Control+Shift+ArrowRight" aria-haspopup="menu" data-tip="Trascina per spostare · clic: menu">${ic(TILES[id][1])}${gripEyes()}</button><b class="box-t">${n}</b><span class="box-n"></span><span class="grow"></span><button type="button" class="titlebar-btn box-more" data-tile-menu aria-haspopup="menu" aria-expanded="false" aria-label="Azioni per «${n}»" data-tip="Altezza, posto, togli">${ic('more')}</button></header><div class="box-b tile-b"><div class="box-rows"></div></div><i class="box-size" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Altezza di «${n}»: le frecce la cambiano, Fine la porta al contenuto" data-tip="Trascina per l'altezza · doppio clic: quanto il contenuto"></i>`;
  const body = $('.box-b', el), ro = new ResizeObserver(() => boxEdges(el)); body.addEventListener('scroll', () => boxEdges(el), { passive: true }); ro.observe(body); ro.observe($('.box-rows', el));
  return el;
}
function deskDraw(animate) {
  if (!deskRoot) return;
  const page = $('.d-page', deskRoot), shown = DESK.cols.flat().map((t) => t.id), hidden = Object.keys(TILES).filter((k) => !shown.includes(k)), have = new Map(tilesEl().map((el) => [el.dataset.tile, el]));
  $('.d-head', page).innerHTML = deskHead(); $('.d-board', page).style.setProperty('--dsplit', DESK.split.toFixed(4));
  colsEl().forEach((col, c) => {
    let prev = null;
    for (const t of DESK.cols[c]) {
      const el = have.get(t.id) || tileMake(t.id); have.delete(t.id);
      if (el.parentElement !== col || (prev ? prev.nextElementSibling !== el : col.firstElementChild !== el)) { if (prev) prev.after(el); else col.prepend(el); }
      prev = el; const [n, html] = tileBody(t.id); $('.box-n', el).textContent = n; $('.box-rows', el).innerHTML = html; setBoxHeight(el, t.h); boxEdges(el);
    }
  });
  for (const el of have.values()) el.remove();
  $('.d-empty', page).hidden = shown.length > 0;
  const back = $('.d-back', page); back.hidden = !hidden.length; back.innerHTML = `<span>Rimetti:</span>${hidden.map((k) => `<button type="button" class="d-chip" data-desk-show="${k}">${ic(TILES[k][1], 14)}${TILES[k][0]}</button>`).join('')}`;
  saveDesk();
  if (animate) enter(page, 6);
}
/* un'altezza che cambia non salta */
function tileH(id, h) {
  const at = tileAt(id), el = tileEl(id); if (!at || !el) return; const h0 = el.offsetHeight;
  at.t.h = h; setBoxHeight(el, h); boxEdges(el); saveDesk();
  if (!reduced()) { const h1 = el.offsetHeight; if (Math.abs(h1 - h0) > 0.5) spring(el, 'soft', (k) => ({ height: `${h0 + (h1 - h0) * k}px` })); }
}
/* le guide della Scrivania: tutto il contenuto, l'altezza di un altro riquadro, il bordo in basso di un riquadro dell'altra colonna */
function tileResize(e, el) {
  const id = el.dataset.tile, at = tileAt(id), top = el.getBoundingClientRect().top, h0 = el.offsetHeight, cands = [{ h: boxFit(el), say: 'tutto il contenuto', mode: 'fit' }];
  for (const o of tilesEl()) { if (o === el) continue; const r = o.getBoundingClientRect(), name = TILES[o.dataset.tile][0]; if (o.parentElement !== el.parentElement) cands.push({ h: r.bottom - top, say: `a filo di «${name}»` }); cands.push({ h: r.height, say: `alto come «${name}»` }); }
  at.t.h = h0; setBoxHeight(el, h0);
  edgeDrag(e, { el, min: BOX_MIN, cands, apply: (h) => { at.t.h = h; setBoxHeight(el, h); boxEdges(el); }, guide: (y, say) => guideShow($('.dguide', deskRoot), y, say), done: (h, snap) => { if (snap && snap.mode) { at.t.h = snap.mode; setBoxHeight(el, snap.mode); } tilesEl().forEach(boxEdges); saveDesk(); } });
}
function deskMount() {
  if (deskRoot) return deskRoot;
  deskRoot = document.createElement('div'); deskRoot.className = 'desk-view';
  deskRoot.innerHTML = `<div class="d-scroll" tabindex="-1"><article class="d-page" data-flip><header class="d-head"></header>${deskActs(true)}<div class="d-board"><div class="d-col"></div><div class="d-col"></div><i class="d-split" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Quanto posto a ciascuna colonna" data-tip="Trascina per dare più posto a una colonna · doppio clic: metà e metà"></i></div><div class="vuoto d-empty" hidden><b>La Scrivania è vuota.</b>Rimetti un riquadro con i bottoni qui sotto.</div><div class="d-back" hidden></div></article></div><div class="mguide dguide" hidden aria-hidden="true"><i></i><span></span></div>`;
  const board = $('.d-board', deskRoot), split = $('.d-split', deskRoot), setSplitD = (v) => { DESK.split = v; board.style.setProperty('--dsplit', v.toFixed(4)); split.setAttribute('aria-valuenow', Math.round(v * 100)); tilesEl().forEach(boxEdges); saveDesk(); };
  /* il divisore fra le colonne: segue il puntatore, senza moto; si ferma a metà; non scende sotto il 30% */
  split.addEventListener('pointerdown', (e) => {
    if (e.button) return; e.preventDefault(); split.setPointerCapture(e.pointerId); hideTip(); split.dataset.drag = ''; app.dataset.resizing = '';
    const r = board.getBoundingClientRect(), mv = (ev) => { const v = clamp((ev.clientX - r.left - 7) / (r.width - 14), 0.3, 0.7); setSplitD(Math.abs(v - 0.5) * (r.width - 14) < 9 ? 0.5 : v); };
    const up = () => { split.removeEventListener('pointermove', mv); delete split.dataset.drag; delete app.dataset.resizing; };
    split.addEventListener('pointermove', mv); split.addEventListener('pointerup', up, { once: true }); split.addEventListener('pointercancel', up, { once: true });
  });
  split.addEventListener('dblclick', () => runSpring('wide', DESK.split, 0.5, setSplitD));
  split.addEventListener('keydown', (e) => { if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return; e.preventDefault(); e.stopPropagation(); runSpring('soft', DESK.split, clamp(DESK.split + (e.key === 'ArrowRight' ? 0.04 : -0.04), 0.3, 0.7), setSplitD); });
  deskRoot.addEventListener('pointerdown', (e) => {
    if (e.button) return; const el = e.target.closest('.tile'); if (!el) return;
    if (e.target.closest('.box-size')) { e.preventDefault(); tileResize(e, el); return; }
    const head = e.target.closest('.box-h'); if (!head || e.target.closest('.box-more')) return;
    const id = el.dataset.tile, grip = e.target.closest('.box-grip'); e.preventDefault(); if (grip) grip.focus({ preventScroll: true });
    liftDrag(e, { item: el, lists: () => colsEl().map((c) => ({ box: c, items: $$(':scope > .tile', c) })), scroller: $('.d-scroll', deskRoot), name: TILES[id][0],
      slot: (s) => s.classList.add('tile'),
      drop: (s, li) => { const at = tileAt(id); DESK.cols[at.c].splice(at.i, 1); DESK.cols[li].splice(s, 0, at.t); saveDesk(); },
      click: grip ? () => tileMenu(el, grip, false) : null });
  });
  deskRoot.addEventListener('dblclick', (e) => { const s = e.target.closest('.box-size'); if (s) tileH(s.closest('.tile').dataset.tile, 'fit'); });
  deskRoot.addEventListener('click', (e) => {
    const t = e.target, kb = e.detail === 0; let el;
    if ((el = t.closest('[data-tile-menu]'))) { tileMenu(el.closest('.tile'), el, kb); e.stopPropagation(); return; }
    if ((el = t.closest('[data-desk-show]'))) { const k = el.dataset.deskShow, cols = colsEl(), c = cols[1].offsetHeight < cols[0].offsetHeight ? 1 : 0; DESK.cols[c].push({ id: k, h: 'fit' }); deskDraw(false); const n = tileEl(k); if (n) { enter(n, 8); n.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); } e.stopPropagation(); return; }   /* torna nella colonna più corta */
    if ((el = t.closest('[data-desk-base]'))) { openMenu(el, () => [{ h: 'Base da mostrare' }, ...TYPES.map(([k, many]) => ({ t: many, i: 'type', check: DESK.base === k, run: () => { DESK.base = k; deskDraw(false); } })), '-', { t: 'Nessuna', check: !DESK.base, run: () => { DESK.base = ''; deskDraw(false); } }], { keyboard: kb, label: 'Base da mostrare' }); e.stopPropagation(); return; }
    if ((el = t.closest('[data-desk]'))) { if (el.dataset.desk === 'today') newDaily(TODAY); else openPalette(); e.stopPropagation(); return; }
    if ((el = t.closest('.desk-view [data-nid]'))) { if (e.ctrlKey || e.metaKey) openBeside(el.dataset.nid); else show(el.dataset.nid); e.stopPropagation(); }
  });
  deskRoot.addEventListener('keydown', (e) => {
    const el = e.target.closest('.tile'); if (!el) return; const id = el.dataset.tile;
    if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) { e.preventDefault(); e.stopPropagation(); stepTile(id, e.key === 'ArrowUp' ? -1 : 1); return; }
    if (e.ctrlKey && e.shiftKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); e.stopPropagation(); sideTile(id, e.key === 'ArrowLeft' ? 0 : 1); return; }
    if (e.target.matches('.box-grip') && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopPropagation(); tileMenu(el, e.target, true); return; }
    if (!e.target.matches('.box-size')) return;
    const step = e.shiftKey ? 64 : 16, h = el.offsetHeight;
    if (e.key === 'ArrowDown') tileH(id, Math.min(1600, h + step)); else if (e.key === 'ArrowUp') tileH(id, Math.max(BOX_MIN, h - step)); else if (e.key === 'Home') tileH(id, BOX_MIN); else if (e.key === 'End') tileH(id, 'fit'); else return;
    e.preventDefault(); e.stopPropagation();
  });
  return deskRoot;
}
const tileFocus = (id, cls) => { const f = tileEl(id) && $(cls, tileEl(id)); if (f) f.focus({ preventScroll: true }); };
function stepTile(id, dir) {
  const at = tileAt(id), col = DESK.cols[at.c], j = at.i + dir; if (j < 0 || j >= col.length) return;
  liftStep(tilesEl(), () => { col.splice(at.i, 1); col.splice(j, 0, at.t); const el = tileEl(id), o = tileEl(col[dir > 0 ? j - 1 : j + 1].id); if (dir > 0) o.after(el); else o.before(el); });
  saveDesk(); tileFocus(id, '.box-grip');
}
/* nell'altra colonna, alla stessa altezza se c'è posto, altrimenti in fondo */
function sideTile(id, to) {
  const at = tileAt(id); if (!at || at.c === to) return;
  liftStep(tilesEl(), () => { DESK.cols[at.c].splice(at.i, 1); const k = Math.min(at.i, DESK.cols[to].length); DESK.cols[to].splice(k, 0, at.t); const el = tileEl(id), col = colsEl()[to], next = DESK.cols[to][k + 1]; if (next) tileEl(next.id).before(el); else col.append(el); });
  saveDesk(); tileFocus(id, '.box-grip');
}
function tileMenu(el, anchor, kb) {
  const id = el.dataset.tile, at = tileAt(id), col = DESK.cols[at.c];
  openMenu(anchor, () => [{ h: 'Altezza' }, { t: 'Quanto il contenuto', check: at.t.h === 'fit', run: () => tileH(id, 'fit') }, { t: 'Compatto', d: 'il resto si scorre dentro', check: at.t.h === 168, run: () => tileH(id, 168) }, '-',
    { t: 'Sposta su', i: 'caret-up', hint: 'Ctrl ⇧ ↑', off: at.i === 0, run: () => stepTile(id, -1) }, { t: 'Sposta giù', i: 'caret-down', hint: 'Ctrl ⇧ ↓', off: at.i === col.length - 1, run: () => stepTile(id, 1) },
    { t: at.c === 0 ? 'Nella colonna di destra' : 'Nella colonna di sinistra', i: at.c === 0 ? 'arrow-right' : 'arrow-left', hint: at.c === 0 ? 'Ctrl ⇧ →' : 'Ctrl ⇧ ←', run: () => sideTile(id, at.c === 0 ? 1 : 0) }, '-',
    { t: 'Togli dalla Scrivania', i: 'close', danger: true, run: () => { const rest = tilesEl().filter((x) => x !== el), now = tileAt(id); liftStep(rest, () => { DESK.cols[now.c].splice(now.i, 1); el.remove(); }); deskDraw(false); toast(`«${TILES[id][0]}» non è più sulla Scrivania.`, { valid: () => !tileAt(id), action: 'Annulla', run: () => { if (!tileAt(id)) { DESK.cols[now.c].splice(Math.min(now.i, DESK.cols[now.c].length), 0, now.t); deskDraw(false); } } }); } }], { keyboard: kb, mark: true, label: `Azioni per ${TILES[id][0]}` });
}
const deskOpen = () => { deskDraw(false); };
const deskRefresh = () => { if (deskRoot && deskRoot.isConnected) deskDraw(false); if (emptyRoot && emptyRoot.isConnected) emptyDraw(); };

/* ——— il foglio vuoto: da dove si riprende ——— */
function emptyDraw() {
  const d = dateOf(TODAY), rec = RECENT.filter(([x]) => isNote(x)).slice(0, 5), pins = S.pinned.filter(isNote).slice(0, 4), group = (label, rows) => (rows ? `<section class="e-group"><h2>${label}</h2>${rows}</section>` : '');
  emptyRoot.innerHTML = `<div class="d-scroll"><article class="e-page" data-flip><p class="d-eyebrow">${cap(GIORNI[dow(TODAY)])} ${d.getDate()} ${MESI[d.getMonth()]}</p><h1 class="e-title">Nessuna nota aperta in questo foglio</h1>${deskActs(true)}<div class="e-groups">${group('Riprendi', rec.map(([x, when]) => dRow(x, when, 'e-rec')).join(''))}${group('Appuntate', pins.map((x) => dRow(x, where(x), 'e-pin')).join(''))}${group('Da sistemare', MISSING.filter(([, from]) => isNote(from)).map(([m, from]) => dRow(from, `collegamento rotto: ${m}`, 'e-fix')).join(''))}</div><button type="button" class="d-link e-desk" data-nid="scrivania">${ic('desk', 14)}Apri la Scrivania</button></article></div>`;
}
function emptyMount() {
  if (!emptyRoot) {
    emptyRoot = document.createElement('div'); emptyRoot.className = 'desk-view empty';
    emptyRoot.addEventListener('click', (e) => { const t = e.target; let el; if ((el = t.closest('[data-desk]'))) { if (el.dataset.desk === 'today') newDaily(TODAY); else openPalette(); e.stopPropagation(); } else if ((el = t.closest('[data-nid]'))) { if (e.ctrlKey || e.metaKey) openBeside(el.dataset.nid); else show(el.dataset.nid); e.stopPropagation(); } });
  }
  emptyDraw(); return emptyRoot;
}
