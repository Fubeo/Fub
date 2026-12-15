/* ——— il binario ———
   Come nell'app (panels/rail.ts): le due icone della shell, Note e Cerca; poi le viste dichiarate dai componenti: quelle
   dell'area principale che si aprono senza argomenti (Grafo, Scrivania: si aprono nel pannello a fuoco) e quelle della barra
   sinistra (Modelli, Collezioni, Cestino: aprono un pannello del cassetto). Un'estensione dichiara le sue viste allo
   stesso modo, e la sua icona compare qui. Calendario, Compiti e Tag dichiarano la barra destra: stanno nel margine. */
const RAIL = [['note', 'note', 'Note', 'Ctrl 1'], ['cerca', 'search', 'Cerca nel vault', 'Ctrl ⇧ F'], null, ['grafo', 'graph', 'Grafo', 'Ctrl G'], ['scrivania', 'desk', 'Scrivania', ''], null, ['modelli', 'template', 'Modelli', ''], ['collezioni', 'collection', 'Collezioni', ''], ['cestino', 'trash', 'Cestino', '']];
const MAIN_VIEWS = ['grafo', 'scrivania'];
const railOf = (p) => RAIL.find((r) => r && r[0] === p);
const ribbon = $('#views-ribbon');
ribbon.insertAdjacentHTML('beforeend', RAIL.map((r) => r ? `<button type="button" class="rail-btn" data-panel="${r[0]}" aria-label="${r[2]}" aria-pressed="false" data-tip="${r[2]}">${ic(r[1], 18)}</button>` : '<i class="rail-sep" role="separator"></i>').join('') + `<button type="button" class="rail-btn" data-menu="views" aria-haspopup="menu" aria-expanded="false" aria-label="Viste del binario" data-tip="Viste del binario">${ic('more', 18)}</button>`);
const railGlide = glider($('.rail-glide'), 'y', true);
const railKeys = roving($('#rail'), '.rail-btn, .brand-mark', { vertical: true });
const act = () => (FOCUS ? FOCUS.active : null);
function markRail(animate) {
  const on = app.dataset.sidebar === 'open';
  $$('[data-panel]', ribbon).forEach((b) => b.setAttribute('aria-pressed', String(MAIN_VIEWS.includes(b.dataset.panel) ? act() === b.dataset.panel : on && b.dataset.panel === S.panel)));
  const b = on && $(`[data-panel="${S.panel}"]`, ribbon);
  railGlide(b && !b.hidden ? { a: b.offsetTop } : null, animate);
}
function fitRail() {
  const list = $$('[data-panel], .rail-sep', ribbon); list.forEach((b) => { b.hidden = false; });
  for (let i = list.length - 1; i >= 0 && ribbon.scrollHeight > ribbon.clientHeight + 1; i--) list[i].hidden = true;
  const vis = list.filter((b) => !b.hidden); if (vis.length && vis[vis.length - 1].matches('.rail-sep')) vis[vis.length - 1].hidden = true;
  railKeys(); markRail(false);
}

/* ——— il cassetto: una vista per ogni icona del binario ———
   L'albero è compatto: la riga comincia a 8 px dal bordo, ogni livello rientra di 14. Una cartella ha la
   freccia al posto della figura, così cartelle e note stanno sulla stessa colonna. Una cartella aperta e
   ciò che contiene sono un gruppo solo (`.tree-dir`): quando il puntatore ci passa lo copre il velo. */
const rowsEl = $('#rows'), treeGlide = glider($('#tree-glide'), 'y', true);
const rowIcon = (id) => N[id].icon ? `<span class="emo" aria-hidden="true">${N[id].icon}</span>` : ic(N[id].ico || (N[id].kind ? 'type' : N[id].type === 'Persona' ? 'user' : N[id].date ? 'calendar' : 'note'));
/* una nota che anche l'editor conosce accetta i blocchi trascinati dal foglio: l'editor cerca `.dlist .drop-ok[data-note]` */
const noteRow = (id, d, key) => { const ed = !key && !N[id].live && N[id].ed && ED.NOTES[N[id].ed] ? N[id].ed : null; return `<div class="tree-row${ed ? ' row drop-ok' : ''}" role="treeitem" aria-level="${d + 1}" tabindex="-1" data-k="${key || 'n-' + id}" data-nid="${id}"${ed ? ` data-note="${esc(ed)}"` : ''} style="--d:${d}" aria-selected="${!key && id === act()}">${rowIcon(id)}<span class="row-name">${esc(N[id].t)}</span><button type="button" class="titlebar-btn row-act" tabindex="-1" aria-label="Azioni per ${esc(N[id].t)}" aria-haspopup="menu">${ic('more')}</button></div>`; };
const plain = (k, icon, t, n = '', attr = '') => `<div class="tree-row" role="treeitem" tabindex="-1" data-k="${k}" ${attr}>${icon ? ic(icon) : ''}<span class="row-name">${esc(t)}</span>${n !== '' ? `<span class="row-count">${n}</span>` : ''}</div>`;
const vuoto = (k, b, t) => `<div class="vuoto" data-k="${k}"><b>${b}</b>${t}</div>`;
const secRow = (k, label, n = '') => `<div class="sec" role="presentation" data-k="s-${k}">${label}${n !== '' ? ` <span class="n">${n}</span>` : ''}</div>`;
const secFold = (k, label, n) => `<div class="sec fold" role="button" tabindex="-1" data-k="s-${k}" data-shut="${k}" aria-expanded="${!S.shut[k]}">${label} <span class="n">${n}</span><i class="twist" aria-hidden="true"></i></div>`;
const todoRow = (k, i) => { const x = TODO[i], on = doneTodo.has(i), late = !on && x.due < TODAY; return `<div class="tree-row" role="treeitem" tabindex="-1" data-k="${k}-${i}" data-todo="${i}"${on ? ' data-done' : ''}><i class="row-box"${on ? ' data-on' : ''}>${ic('check', 12)}</i><span class="row-name">${esc(x.t)}</span><span class="row-count${late ? ' late' : ''}">${dueLabel(x.due)}</span></div>`; };
function treeHTML(list, d, path, hit, q) {
  let h = '';
  for (const x of list) {
    if (!isDir(x)) { if (inTree(x) && hit(x)) h += noteRow(x, d); continue; }
    const key = dirKey([...path, x[0]]), inside = notesIn(x).filter(inTree).filter(hit), pg = pageOfDir(key);
    if (q && !inside.length) continue;
    const open = q ? true : !!S.open[key];
    h += `<div class="tree-dir" data-g="${esc(key)}"${open ? ' data-open' : ''}><div class="tree-row is-dir" role="treeitem" aria-level="${d + 1}" aria-expanded="${open}" tabindex="-1" data-k="d-${esc(key)}" data-dir="${esc(key)}"${pg ? ` data-nid="${pg}" aria-selected="${pg === act()}"` : ''} style="--d:${d}"><i class="twist" aria-hidden="true"></i><span class="row-name">${esc(x[0])}</span>${pg ? `<i class="row-page" data-tip="Ha la sua pagina: un clic sul nome la apre">${ic('dir-page', 14)}</i>` : ''}<span class="row-count">${inside.length}</span></div>${open ? `<div class="tree-kids" role="group" style="--d:${d}">${treeHTML(x[2], d + 1, [...path, x[0]], hit, q)}</div>` : ''}</div>`;
  }
  return h;
}
function panelHTML() {
  const q = S.q.trim().toLowerCase(), hit = (id) => !q || N[id].t.toLowerCase().includes(q);
  if (S.panel === 'cerca') {
    const s = S.sq.trim().toLowerCase(), tag = s[0] === '#' ? s.slice(1) : null;
    const found = notes().filter((id) => s && (tag !== null ? (N[id].tags || []).some((t) => t.startsWith(tag)) : N[id].t.toLowerCase().includes(s) || (N[id].h || '').toLowerCase().includes(s)));
    return `<label class="explorer-filter" data-k="cerca-campo">${ic('search')}<input id="search-in" placeholder="Cerca nel vault" aria-label="Cerca nel vault" value="${esc(S.sq)}" autocomplete="off" spellcheck="false"></label>` + (!s ? `${secRow('recenti', 'Ricerche recenti')}${plain('r1', 'history', 'cornici', '', 'data-search="cornici"')}${plain('r2', 'history', '#mostra', '', 'data-search="#mostra"')}${plain('r3', 'history', 'sala grande', '', 'data-search="sala grande"')}`
      : found.length ? secRow('trovate', 'Note', found.length) + found.map((id) => noteRow(id, 0, 'f-' + id)).join('') : vuoto('s-niente', 'Niente con queste parole.', 'Prova con meno lettere, oppure con # per cercare un\'etichetta.'));
  }
  if (S.panel === 'cestino') return S.trash.length ? secRow('cest', 'Eliminate', S.trash.length) + S.trash.map((x, i) => `<div class="tree-row" role="treeitem" tabindex="-1" data-k="c-${esc(x.t)}" data-trash="${i}">${ic('note')}<span class="row-name">${esc(x.t)}</span><button type="button" class="titlebar-btn row-act" tabindex="-1" data-untrash="${i}" aria-label="Ripristina ${esc(x.t)}" data-tip="Ripristina">${ic('restore')}</button><span class="row-count">${x.when}</span></div>`).join('') : vuoto('s-vuoto', 'Il cestino è vuoto.', 'Le note eliminate restano qui trenta giorni.');
  if (S.panel === 'collezioni') return secRow('coll', 'Collezioni', 3) + [['Opere in prestito', '#mostra'], ['Scadono a novembre', 'novembre'], ['Note di riunione', 'riunione']].map(([t, q], i) => plain('coll-' + i, 'collection', t, '', `data-search="${q}"`)).join('') + vuoto('coll-nota', '', 'Una collezione è una ricerca che si tiene: si apre nel pannello Cerca.');
  if (S.panel === 'modelli') { const l = tpTemplates(); return secRow('mod', 'Modelli', l.length) + (l.length ? l.map((id) => { const f = tpFolderOf(id); return plain('mod-' + id, 'template', N[id].t, '', `data-tpl-new="${id}" data-tip="${esc(f ? `Nuova nota da questo modello, in ${f}` : 'Nuova nota da questo modello')}"`); }).join('') : vuoto('mod-0', 'Nessun modello.', `I modelli sono le note della cartella ${esc(tpFolderName())}.`)); }
  let h = '';
  if (S.filter) h += `<label class="explorer-filter" data-k="filter">${ic('search')}<input id="filter-in" placeholder="Filtra le note" aria-label="Filtra le note" value="${esc(S.q)}" autocomplete="off" spellcheck="false"></label>`;
  const pins = S.pinned.filter(isNote), vault = S.space === 'vault';
  if (vault && !q && pins.length) h += secFold('pin', 'Appuntate', pins.length) + (S.shut.pin ? '' : pins.map((id) => `<div class="tree-row" role="treeitem" aria-level="1" tabindex="-1" data-k="p-${id}" data-nid="${id}" style="--d:0">${ic('pin')}<span class="row-name">${esc(N[id].t)}</span></div>`).join(''));
  if (vault && !q) h += secFold('tipi', 'Tipi', TYPES.length) + (S.shut.tipi ? '' : TYPES.map(([t, many, id]) => `<div class="tree-row" role="treeitem" aria-level="1" tabindex="-1" data-k="ty-${t}" data-nid="${id}" data-tip="Apre la pagina del tipo: la sua Base, il modello, le proprietà" style="--d:0">${ic('type')}<span class="row-name">${many}</span><span class="row-count">${ofType(t).length}</span></div>`).join(''));
  const top = vault ? TREE : (findDir(S.space) || [0, 0, []])[2], roots = vault ? ROOT.filter(inTree).filter(hit) : [];   /* nella radice anche i file: una registrazione salvata lì si vede */
  const total = top.reduce((n, x) => n + (isDir(x) ? notesIn(x) : [x]).filter(inTree).filter(hit).length, 0) + roots.length;
  h += secRow('note', vault ? 'Note' : S.space, total);
  if (!total) h += vuoto('s-zero', 'Nessuna nota con questo nome.', 'Il filtro guarda solo i titoli; per il testo c\'è la ricerca.');
  return h + treeHTML(top, 0, vault ? [] : [S.space], hit, q) + roots.map((id) => noteRow(id, 0)).join('');
}
/* ——— il velo della cartella ———
   Un riquadro solo. Passando da una cartella a quella che la contiene non sparisce per ricomparire: cresce, e al
   ritorno si stringe, con la molla dei segni della griglia (glide: arriva senza passare il bersaglio). Se una
   cartella si apre o si chiude sotto di lui, la segue. */
const veilEl = $('#tree-veil'), VEIL = { hover: null, focus: null, key: null, t: 0 };
const veilRun = chaser(4, 'glide', (x) => { veilEl.style.transform = `translate(${x[0].toFixed(2)}px,${x[1].toFixed(2)}px)`; veilEl.style.width = `${Math.max(0, x[2]).toFixed(2)}px`; veilEl.style.height = `${Math.max(0, x[3]).toFixed(2)}px`; });
function veilSync(animate = true) {
  const key = VEIL.hover || VEIL.focus, g = key && $(`.tree-dir[data-open][data-g="${CSS.escape(key)}"]`, rowsEl);
  if (!g) { if (VEIL.key !== null) { VEIL.key = null; veilEl.removeAttribute('data-on'); clearTimeout(VEIL.t); VEIL.t = setTimeout(() => veilRun.rest(), 220); } return; }
  /* largo quanto le righe, come il loro acceso e come «sei qui»: da una cartella a quella che la contiene cambia solo in altezza */
  clearTimeout(VEIL.t); veilRun.set([0, layTop(g, rowsEl), rowsEl.clientWidth, g.offsetHeight], !animate);
  VEIL.key = key; veilEl.setAttribute('data-on', '');
}
let spaces = null, headFor = null, focusKey = null;
function sideHead(animate) {
  if (headFor === S.panel) return; headFor = S.panel;
  const head = $('#side-head'), title = (railOf(S.panel) || [])[2] || '';
  head.innerHTML = S.panel === 'note'
    ? `<div class="segm" id="spaces" role="radiogroup" aria-label="Spazi"><button type="button" role="radio" data-v="vault">${ic('vault')}Vault</button><button type="button" role="radio" data-v="Guida" aria-label="Guida" data-tip="Spazio: Guida">${ic('book')}</button><button type="button" role="radio" data-v="Diario" aria-label="Diario" data-tip="Spazio: Diario">${ic('calendar')}</button><button type="button" role="radio" data-v="Progetti" aria-label="Progetti" data-tip="Spazio: Progetti">${ic('folder')}</button></div><span class="grow"></span><button type="button" class="titlebar-btn m" data-act="filter" aria-pressed="${S.filter}" aria-label="Filtra le note" data-tip="Filtra le note">${ic('filter')}</button><button type="button" class="titlebar-btn m" data-act="new-typed" aria-haspopup="menu" aria-expanded="false" aria-label="Nuova nota" data-tip="Nuova nota, del tipo che scegli">${ic('compose')}</button>`
    : `<b class="side-title">${title.split(' · ')[0]}</b><span class="grow"></span>${S.panel === 'cestino' ? `<button type="button" class="titlebar-btn m" data-act="empty-trash" aria-label="Svuota il cestino" data-tip="Svuota il cestino">${ic('trash')}</button>` : S.panel === 'modelli' ? `<button type="button" class="titlebar-btn m" data-act="new-tpl" aria-label="Nuovo modello" data-tip="Nuovo modello">${ic('plus')}</button>` : ''}`;
  spaces = S.panel === 'note' ? segm($('#spaces'), S.space, (v) => { S.space = v; S.q = ''; S.filter = false; $('[data-act="filter"]', head).setAttribute('aria-pressed', 'false'); renderSide(true); }) : null;
  rowsEl.setAttribute('role', 'tree'); rowsEl.setAttribute('aria-label', title.split(' · ')[0] || 'Note');
  if (animate) fadeIn(head);
}
const treeRows = () => $$('.tree-row[data-k]', rowsEl);
const rowTop = (el) => layTop(el, rowsEl);
const rowByKey = (k) => $(`.tree-row[data-k="${CSS.escape(k)}"]`, rowsEl);
function placeTree(animate) {
  const sel = $('.tree-row[data-k][aria-selected="true"]', rowsEl);
  treeGlide(sel ? { a: rowTop(sel) } : null, animate);
  const l = treeRows(), on = l.find((r) => r.dataset.k === focusKey) || sel || l[0];
  l.forEach((r) => { r.tabIndex = r === on ? 0 : -1; });
}
function renderSide(animate) {
  sideHead(animate);
  flipList(rowsEl, panelHTML(), animate);
  markOpen();
  veilSync(animate); placeTree(animate);
  cartRefresh();   /* gli strumenti delle pagine di cartella seguono l'albero */
}
/* i file aperti si riconoscono nell'albero, senza una colonna in più: un puntino tenue per quelli aperti ma non in
   vista; per quelli che si vedono, la mappa minuscola dei pannelli (o un puntino d'accento, se il pannello è uno).
   Le righe le riscrive flipList: il segno si rimette dopo ogni disegno, e a ogni cambio dei pannelli (drawHeads). */
function markOpen() {
  const many = PANES.length > 1;
  for (const row of $$('.tree-row[data-nid]', rowsEl)) {
    const id = row.dataset.nid, open = BUF.includes(id), vis = open && PANES.some((p) => p.active === id);
    let m = row.querySelector('.row-open');
    if (!open) { if (m) m.remove(); continue; }
    const name = row.querySelector('.row-name'); if (!name) continue;
    const h = vis && many ? paneMap((p) => p.active === id) : '<i></i>';
    if (!m) { m = document.createElement('span'); m.className = 'row-open'; name.after(m); }
    m.toggleAttribute('data-vis', vis);
    m.dataset.tip = !vis ? 'Aperto, non in vista' : !many ? 'Aperto: è quello che vedi' : FOCUS.active === id ? 'In vista: nel pannello a fuoco' : 'In vista in un altro pannello';
    if (m._h !== h) { m.innerHTML = h; m._h = h; }
  }
}
function setPanel(p, keep) {
  if (MAIN_VIEWS.includes(p)) { show(p); return; }
  const open = app.dataset.sidebar === 'open';
  if (open && p === S.panel && !keep) { drawer('sidebar', false); return; }
  S.panel = p;
  if (!open) { renderSide(false); drawer('sidebar', true); } else { renderSide(true); markRail(true); }
  if (p === 'cerca') { const f = $('#search-in'); if (f) f.focus({ preventScroll: true }); }
}
const toggleDir = (key, open) => { S.open[key] = open === undefined ? !S.open[key] : open; };
/* portare una riga sotto gli occhi: si aprono le cartelle che la contengono, la riga si fa vedere, un filo l'accende un attimo */
function reveal(id) {
  const note = isNote(id), path = note ? N[id].path : id.split('/'); if (!note && !findDir(id)) return;
  S.q = ''; S.filter = false; S.space = 'vault'; headFor = null;
  for (let i = 1; i <= path.length - (note ? 0 : 1); i++) S.open[dirKey(path.slice(0, i))] = true;
  if (app.dataset.sidebar !== 'open' || S.panel !== 'note') setPanel('note', true); else renderSide(true);
  const key = note ? (N[id].dirPage ? 'd-' + N[id].dirPage : 'n-' + id) : 'd-' + id, row = rowByKey(key); if (!row) return;
  focusKey = key; placeTree(false); row.scrollIntoView({ block: 'nearest' });
  const p = document.createElement('i'); p.className = 'ping'; p.style.top = `${rowTop(row)}px`; rowsEl.append(p);
  done(tween(p, [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 1, offset: 0.6 }, { opacity: 0 }], 900), () => p.remove());
}
function rename(id) {
  const row = rowByKey('n-' + id), name = row && $('.row-name', row); if (!name) return;
  const input = document.createElement('input'); input.className = 'row-edit'; input.value = N[id].t; input.setAttribute('aria-label', 'Nuovo nome'); input.spellcheck = false;
  name.replaceWith(input); input.focus(); input.select();
  let over = false; const end = (ok) => { if (over) return; over = true; const t = input.value.trim(); if (ok && t && t !== N[id].t) retitle(id, t); focusKey = 'n-' + id; renderSide(false); const r = rowByKey('n-' + id); if (r) r.focus({ preventScroll: true }); };
  input.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') end(true); if (e.key === 'Escape') end(false); });
  input.addEventListener('blur', () => end(true)); input.addEventListener('click', (e) => e.stopPropagation());
}
function retitle(id, t, fromEditor) {
  N[id].t = t;
  for (const p of PANES) if (p.active === id) caption(p, false);
  $$(`[data-nid="${id}"] .row-name`, rowsEl).forEach((n) => { n.textContent = t; });
  if (N[id].live && !fromEditor) { const p = $('#ptitle'); if (p.textContent.trim() !== t) p.textContent = t; }
}
function togglePin(id) { const i = S.pinned.indexOf(id); if (i >= 0) S.pinned.splice(i, 1); else S.pinned.push(id); renderSide(true); deskRefresh(); }
function trashNote(id) {
  if (!isNote(id) || notes().length < 2) return;
  const t = N[id].t, pin = S.pinned.indexOf(id);
  N[id].gone = true; if (pin >= 0) S.pinned.splice(pin, 1);
  const entry = { t, id, when: 'adesso' }; S.trash.unshift(entry);
  dropFromPanes(id);
  renderSide(true); renderStack(true);
  toast(`«${esc(t)}» è nel cestino.`, { action: 'Annulla', run: () => untrash(S.trash.indexOf(entry), pin), valid: () => S.trash.includes(entry) });
}
function untrash(i, pin) {
  const x = S.trash[i]; if (!x) return; S.trash.splice(i, 1);
  if (x.id) { N[x.id].gone = false; if (pin >= 0) S.pinned.splice(pin, 0, x.id); }
  else { const id = `rip${++S.untitled}`; N[id] = { t: x.t, e: '📄', w: 120, path: [], dir: '', h: x.t, p: ['Una nota tornata dal cestino.', 'Il testo è quello dell\'ultima volta che è stata salvata.'] }; ROOT.push(id); }
  renderSide(true); renderStack(true);
}
function rowMenu(row, o) {
  if (row.dataset.dir) { dirMenu(row, o); return; }
  const id = row.dataset.nid;
  const fresh = { t: 'Apri in un pannello nuovo', i: 'split', d: 'A destra di quello a fuoco', run: () => splitPane(FOCUS, id, 'right') };
  if (id && (isPdf(id) || isSvg(id) || isOffice(id) || isCanvas(id) || isImg(id))) { focusKey = row.dataset.k; openMenu(row, () => [{ t: 'Apri', i: N[id].ico, run: () => show(id) }, { t: 'Apri accanto', i: 'panel-r', hint: 'Ctrl ↵', run: () => openBeside(id) }, fresh, ...(BUF.includes(id) ? ['-', { t: 'Chiudi il file', i: 'close', run: () => closeBuf(id) }] : [])], o); return; }
  if (!id || !isNote(id)) return;
  focusKey = row.dataset.k;
  openMenu(row, () => [{ t: 'Apri', i: 'note', run: () => show(id) }, { t: 'Apri accanto', i: 'panel-r', hint: 'Ctrl ↵', run: () => openBeside(id) }, fresh, ...(BUF.includes(id) ? [{ t: 'Chiudi il file', i: 'close', run: () => closeBuf(id) }] : []), '-',
    { t: S.pinned.includes(id) ? 'Togli dalle appuntate' : 'Appunta', i: 'pin', run: () => togglePin(id) }, { t: 'Rinomina', i: 'pencil', hint: 'F2', run: () => { if (row.dataset.k !== 'n-' + id) reveal(id); rename(id); } },
    ...(cartCanAdopt(id) ? [{ t: 'Usa come pagina della cartella', i: 'dir-page', run: () => cartAdopt(id) }] : []),
    { t: 'Copia il link', i: 'link', run: () => toast(`Copiato: <b>[[${esc(N[id].t)}]]</b>`) }, { t: 'Mostra nel grafo', i: 'graph', run: () => { show('grafo'); graphFocus(id); } }, '-',
    { t: 'Sposta nel cestino', i: 'trash', hint: 'Canc', danger: true, run: () => trashNote(id) }], { ...o, mark: true, label: `Azioni per ${N[id].t}` });
}
rowsEl.addEventListener('contextmenu', (e) => { const row = e.target.closest('.tree-row[data-nid], .tree-row[data-dir]'); if (!row) return; e.preventDefault(); rowMenu(row, { at: { x: e.clientX, y: e.clientY } }); });
rowsEl.addEventListener('keydown', (e) => {
  const row = e.target; if (!row.matches('.tree-row')) return;
  const l = treeRows(), i = l.indexOf(row), go = (n) => { if (n) { focusKey = n.dataset.k; l.forEach((r) => { r.tabIndex = r === n ? 0 : -1; }); n.focus(); } };
  const k = e.key, dir = row.dataset.dir;
  if (k === 'ArrowDown') go(l[i + 1]); else if (k === 'ArrowUp') go(l[i - 1]); else if (k === 'Home') go(l[0]); else if (k === 'End') go(l[l.length - 1]);
  else if (k === 'ArrowRight') { if (dir && !S.open[dir]) { focusKey = row.dataset.k; toggleDir(dir, true); renderSide(true); } else go(l[i + 1]); }
  else if (k === 'ArrowLeft') { if (dir && S.open[dir]) { focusKey = row.dataset.k; toggleDir(dir, false); renderSide(true); } else { const up = row.closest('.tree-kids'); go(up ? up.previousElementSibling : null); } }
  else if (k === 'Enter' || k === ' ') { focusKey = row.dataset.k; if (e.ctrlKey && row.dataset.nid) openBeside(row.dataset.nid); else row.click(); }
  else if (k === 'F2' && row.dataset.k === 'n-' + row.dataset.nid && isNote(row.dataset.nid)) rename(row.dataset.nid);
  else if (k === 'Delete' && isNote(row.dataset.nid) && row.dataset.k === 'n-' + row.dataset.nid) trashNote(row.dataset.nid);
  else if (k === 'ContextMenu' || (e.shiftKey && k === 'F10')) rowMenu(row, { keyboard: true });
  else return;
  e.preventDefault(); e.stopPropagation();
});
rowsEl.addEventListener('focusin', (e) => { const r = e.target.closest('.tree-row[data-k]'); if (r && e.target === r) focusKey = r.dataset.k; });
/* il velo segue il puntatore, e il fuoco quando si va coi tasti */
rowsEl.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; const g = e.target.closest('.tree-dir[data-open]'), k = g ? g.dataset.g : null; if (k !== VEIL.hover) { VEIL.hover = k; veilSync(); } });
$('#side-list').addEventListener('pointerleave', () => { if (VEIL.hover !== null) { VEIL.hover = null; veilSync(); } });
rowsEl.addEventListener('focusin', (e) => { const g = e.target.matches(':focus-visible') ? e.target.closest('.tree-dir[data-open]') : null, k = g ? g.dataset.g : null; if (k !== VEIL.focus) { VEIL.focus = k; veilSync(); } });
rowsEl.addEventListener('focusout', () => { if (VEIL.focus !== null) { VEIL.focus = null; veilSync(); } });
/* una nota nuova: semplice, oppure di un tipo (le sue proprietà, il suo modello, la sua cartella) */
function newNote(title, o = {}) {
  if (!o.noTpl) { const tpl = obFolderTpl(o.path || []); if (tpl) { obNewFromTemplate(tpl, { path: o.path, title: title || 'Senza titolo', beside: o.beside, from: o.from }); return null; } }
  const id = `nuova${++S.untitled}`, path = o.path || [];
  N[id] = { t: title || 'Senza titolo', e: o.e || '📄', w: 0, s: ['Bozza', 'gray'], type: o.type, path, dir: path[0] || '', h: o.h || 'Comincia a scrivere', p: o.p || ['Una nota nuova, ancora vuota.', 'Premi «/» per inserire un blocco.'] };
  const d = path.length && findDir(dirKey(path)); if (d) d[2].push(id); else ROOT.push(id);
  if (o.beside) openBeside(id, o.from); else show(id); return id;
}
const NEW_TYPES = [['note', 'Nota', 'Una nota semplice', null], ['type', 'Progetto', 'Stato, Scadenza, Persone', ['Progetti']], ['nodes', 'Opera', 'Artista, Stato, Consegna', ['Progetti', 'Mostra', 'Opere']], ['user', 'Persona', 'nella cartella Persone', ['Persone']], ['calendar', 'Riunione', 'con data e presenti', ['Riunioni']]];
/* v24: i modelli del vault (Templater e Modelli di Obsidian): la nota nasce nella cartella che il modello indica, o nella radice */
const tplMenuItems = () => { const l = tpTemplates(); return l.length ? [{ h: 'Dai modelli del vault' }, ...l.map((tpl) => ({ t: N[tpl].t, d: (N[tpl].path || []).join(' / '), i: 'template', run: () => tpNewFrom(tpl) }))] : []; };
const tplMenu = () => [...tplMenuItems(), { note: `I modelli sono le note della cartella ${tpFolderName()}.` }];
const typedMenu = () => [{ h: 'Nuova nota di tipo' }, ...NEW_TYPES.map(([i, l, d, path]) => ({ t: l, d, i, run: () => { const id = newNote(path ? `${l} senza titolo` : '', path ? { type: l, path, h: `${l}: da compilare`, p: [`Nata dal modello del tipo «${l}»: le sue proprietà sono già in testa.`, 'Scrivi qui sotto.'] } : {}); if (path) toast(`Nuova «${l}» in ${path.join(' / ')}, col modello del tipo.`, { action: 'Mostra', run: () => reveal(id), valid: () => isNote(id) }); } })), ...tplMenuItems(), { note: 'I tipi sono note della cartella Tipi.' }];
