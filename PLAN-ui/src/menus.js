/* ——— i menu della cornice ——— */
const MENUS = {
  app: () => [{ t: 'Nuova nota', i: 'compose', run: () => newNote() }, { t: 'Nuovo disegno', i: 'layers', run: () => svgNew() }, { t: 'Cerca o esegui…', i: 'search', hint: 'Ctrl O', run: () => openPalette() }, { t: 'Apri il grafo', i: 'graph', run: () => show('grafo') }, { t: 'Apri la Scrivania', i: 'desk', run: () => show('scrivania') }, '-', { t: 'Impostazioni', i: 'settings', run: () => show('impostazioni') }, { t: 'Aiuto e scorciatoie', i: 'help', run: () => openPalette('?') }, { t: 'Il piano dell\'editor', i: 'book', run: () => openPlan() }, { t: 'I piani di PDF e foto', i: 'book', run: () => openCraftPlans() }],
  vault: () => app.dataset.welcome !== undefined ? welVaultMenu() : [{ t: dlgVault(), hint: '/Bench vault', check: true }, { t: 'Appunti', hint: '/Appunti', check: false, run: note_('Nel simulatore c\'è un vault solo.') }, '-', { t: 'Nuovo spazio…', i: 'plus', run: note_('Uno spazio è una parte del vault che si guarda da sola: qui ce ne sono già tre.') }, { t: 'Apri vault…', i: 'folder', run: note_('Nel programma apre una cartella del disco.') }, '-', { t: 'Rinomina il vault…', i: 'pencil', run: () => dlgRename() }, { t: 'Importa note…', i: 'import', run: () => dlgImport() }, { t: 'Esporta il vault…', i: 'export', run: () => dlgExport() }, { t: 'Copia completa del vault…', i: 'archive', run: () => dlgCopy() }, { t: 'Ripristina da una copia completa…', i: 'history', run: () => dlgRestore() }, '-', { t: 'Chiudi il vault', i: 'close', run: () => welShow('recenti') }],
  /* «Configura» in fondo al binario: le icone che non ci stanno, e (nell'app) quali tenere e in che ordine: chrome.rail.order, chrome.rail.hidden */
  views: () => { const hid = $$('[data-panel][hidden]', ribbon); return [...(hid.length ? [{ h: 'Non ci stanno' }, ...hid.map((b) => ({ t: railOf(b.dataset.panel)[2], i: railOf(b.dataset.panel)[1], run: () => setPanel(b.dataset.panel, true) })), '-'] : []), { h: 'Sul binario' }, ...RAIL.filter(Boolean).map((r) => ({ t: r[2], i: r[1], d: r[0] === 'note' || r[0] === 'cerca' ? 'della shell' : MAIN_VIEWS.includes(r[0]) ? 'vista dell\'area principale' : 'vista della barra sinistra', run: () => setPanel(r[0], true) })), { note: 'Qui compaiono le viste che un componente (o un\'estensione) dichiara per l\'area principale o per la barra sinistra. Nel programma da qui si nascondono e si riordinano.' }]; },
  notices: () => ntItems(),
};
/* il menu del pannello: prima ciò che riguarda il pannello, poi la pagina. Per la nota viva la pagina ha il menu dell'editor. */
const paneMenu = (p) => () => { const id = p.active, n = N[id], st = statsText(p); return [...(st ? [{ note: esc(st) }, '-'] : []), ...paneItems(p),
  ...(n.view ? [] : ['-', { h: 'Pagina' }, { t: 'Copia il link alla nota', i: 'link', run: () => toast(`Copiato: <b>[[${esc(n.t)}]]</b>`) }, { t: 'Cronologia delle versioni', i: 'branch', run: () => openSection('cronologia') }, { t: 'Presenta come slide', i: 'play', hint: kbTip('shell.doc.present'), off: !!prWhy(p), d: prWhy(p) ? cap(prWhy(p)) : '', run: () => prOpen() }, { t: 'Suggerimenti di tasti', i: 'keyboard', check: hintsOn(), keep: true, run: () => { win.dataset.hints = hintsOn() ? 'off' : 'on'; } }, '-', { t: 'Sposta nel cestino', i: 'trash', danger: true, run: () => trashNote(id) }])]; };
/* la campanella sta nella barra del titolo, prima dei comandi della finestra: c'è sempre, e il numero compare solo se c'è da leggere */
function drawNotices(animate) { const b = $('.status-notice'), n = S.notices; b.dataset.n = String(n); b.innerHTML = `${ic('bell')}${n ? `<i class="n">${n > 9 ? '9+' : n}</i>` : ''}`; atRingSync(); if (animate && !n && !atLive().length && !AT.watchOff) toast('Niente da leggere: gli avvisi tornano qui quando ce n\'è uno.', { log: false }); }
/* ——— lo storico degli avvisi (core.js: NT). Una riga: il testo, quando (×N se è tornato uguale), e i gesti che valgono
   ancora; uno usato dice com'è andata, uno scaduto non c'è più. Aprire la campanella segna tutto come letto (openHistory) ——— */
const ntPlain = (h) => { const d = document.createElement('div'); d.innerHTML = h; return d.textContent; };
function ntRel(t) {
  const s = (Date.now() - t) / 1000, d = new Date(t), hm = d.toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }), y = new Date(); y.setHours(0, 0, 0, 0);
  return s < 60 ? 'adesso' : s < 3600 ? `${Math.floor(s / 60)} min fa` : t >= +y ? hm : t >= +y - 864e5 ? `ieri, ${hm}` : d.toLocaleDateString('it-IT', { day: 'numeric', month: 'short' });
}
const ntExact = (t) => new Date(t).toLocaleString('it-IT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
function ntItems() {
  if (!NT.length) return [...atItems(), { h: 'Avvisi' }, { note: 'Nessun avviso.' }];
  return [...atItems(), { h: 'Avvisi' }, ...NT.map((e) => {
    const live = e.acts.map((a, k) => [a, k]).filter(([a]) => ntLive(a) && !a.menu), sp = e.acts.find((a) => a.spent), txt = ntPlain(e.html);
    const row = (i) => `<div class="av-row" role="none"><p class="av-t">${e.html}</p><div class="av-f"><time class="av-w" title="${esc(ntExact(e.when))}">${ntRel(e.when)}</time>${e.times > 1 ? `<i class="av-x" aria-label="${e.times} volte">×${e.times}</i>` : ''}<span class="grow"></span>${sp ? `<span class="av-done">${ic('check', 13)}${sp.t === 'Annulla' ? 'Annullato' : 'Fatto'}</span>` : ''}${live.map(([a, k]) => `<button type="button" tabindex="-1" role="menuitem" class="av-a" data-i="${i}" data-a="${k}" aria-label="${esc(a.t)}: ${esc(txt)}">${esc(a.t)}</button>`).join('')}</div></div>`;
    return { row, acts: e.acts.map((a) => ({ keep: !a.nav, run: () => ntUse(a, e) })) };
  }), '-', { t: 'Pulisci', i: 'trash', run: () => { NT.forEach((e) => { if (e.bye) e.bye(); }); NT.length = 0; S.notices = 0; drawNotices(); } }];
}
function ntOpen(el, kb) { NT.forEach((e) => { if (e.bye) e.bye(); }); if (AT.watchBye) { AT.watchBye(); AT.watchBye = null; } openMenu(el, ntItems, { keyboard: kb, label: 'Avvisi', cls: 'av-menu' }); if (menuBtn === el && S.notices) { S.notices = 0; drawNotices(); } }
/* gli avvisi di partenza: i due più nuovi sono da leggere (S.notices: 2) */
{ const now = Date.now(); NT.push({ html: `Indice aggiornato: ${notes().length} note`, acts: [], when: now - 40e3, times: 1, bye: null },
  { html: 'Un collegamento non risolto in «Le barche»', acts: [{ t: 'Apri', run: () => show('barche'), valid: () => !!N.barche && !N.barche.gone, nav: true, spent: false, gone: false }], when: now - 2.2 * 3600e3, times: 1, bye: null },
  { html: 'Copia di sicurezza fatta', acts: [], when: now - 26 * 3600e3, times: 2, bye: null }); }
/* ——— la luce: il cerchio parte dal bottone (frame/light.ts: 360 ms, poi 220) ——— */
const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
let lit = false, luce = null;
/* paintLight porta la luce a ciò che non la legge da sé: l'editor, il bottone, la palette */
function paintLight(to) {
  const v = to === 'dark' ? 'notte' : 'giorno';
  if (win.dataset.light !== v) edOpt('light', v);
  const lb = $('[data-act="light"]'); lb.innerHTML = ic(to === 'dark' ? 'sun' : 'moon'); lb.dataset.tip = to === 'dark' ? 'Passa al giorno' : 'Passa alla notte'; if (luce) luce.set(to, true);
  if (palHost) palHost.dataset.light = v;
  if (PR) prLight(v);   /* v45: le slide cambiano luce con la nota */
}
function writeLight(to) { root.dataset.theme = to; paintLight(to); settingsSync('appearance.theme', to); }
/* «Come il sistema»: nessuna scelta scritta, e la luce segue il sistema anche quando cambia a Fub aperto */
function lightAuto() { if (!root.dataset.theme) return; delete root.dataset.theme; paintLight(isDark() ? 'dark' : 'light'); }
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (!root.dataset.theme) paintLight(isDark() ? 'dark' : 'light'); });
/* put: che cosa fare quando il cerchio ha coperto tutto; di solito scrivere la luce, per l'anteprima di un tema portarla senza salvarla */
function light(to, origin, put = writeLight) {
  to = to || (isDark() ? 'light' : 'dark');
  if (put === writeLight && to === (isDark() ? 'dark' : 'light') && root.dataset.theme) return;
  if (reduced() || lit || !origin || !origin.isConnected) { put(to); return; }
  lit = true;
  const r = origin.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  const rad = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  const c = document.createElement('div'); c.className = 'light-scene';
  c.style.cssText = `left:${x - rad}px;top:${y - rad}px;width:${rad * 2}px;height:${rad * 2}px;background:${thBg(to)}`;
  document.body.append(c);
  done(tween(c, [{ transform: 'scale(0.02)' }, { transform: 'scale(1)' }], 360, 'cubic-bezier(0.32,0,0.67,0)'), () => {
    put(to);
    done(tween(c, [{ opacity: 1 }, { opacity: 0 }], 220, undefined, { fill: 'forwards' }), () => { c.remove(); lit = false; });
  });
}

/* ——— i gesti ——— */
let skipProxy = false;
app.addEventListener('mousedown', (e) => { skipProxy = false; if (inEditor(e.target) || $('#pop').hidden) return; escEditor(); skipProxy = !!e.target.closest('[data-act="pane-menu"]'); }, true);
function doAct(a, el, p, kb, ev) {
  if (a === 'inspector') drawer('inspector', app.dataset.inspector !== 'open');
  else if (a === 'new') { if (p && p !== FOCUS) focusPane(p); newNote(); }
  else if (a === 'new-tpl') tpNewTemplate();   /* v24: un modello nuovo, nella cartella dei modelli */
  else if (a === 'new-typed') openMenu(el, typedMenu, { keyboard: kb, label: 'Nuova nota di tipo' });
  else if (a === 'light') light(null, el);
  else if (a === 'settings') show('impostazioni');
  else if (a === 'help') openPalette('?');
  else if (a === 'back' && p.hi > 0) show(p.hist[--p.hi], { pane: p, hist: true });
  else if (a === 'fwd' && p.hi < p.hist.length - 1) show(p.hist[++p.hi], { pane: p, hist: true });
  else if (a === 'filter') { S.filter = !S.filter; if (!S.filter) S.q = ''; el.setAttribute('aria-pressed', String(S.filter)); renderSide(true); if (S.filter) $('#filter-in').focus({ preventScroll: true }); }
  else if (a === 'empty-trash') { const old = S.trash; if (!old.length) return; S.trash = []; renderSide(true); toast('Cestino svuotato.', { action: 'Annulla', run: () => { S.trash = old; renderSide(true); }, valid: () => !S.trash.length }); }
  else if (a === 'pane-menu') { if (p.kind === 'live' && !p.view) { hideTip(); $('#page-menu').click(); } else openMenu(el, paneMenu(p), { keyboard: kb, label: 'Pannello e pagina' }); }
  else if (a === 'split') splitFrom(p, ev && ev.shiftKey ? 'bottom' : 'right');
  else if (a === 'link') lkToggle(p);   /* la catena (legato.js) */
  else if (a === 'pane-close') { if (PANES.length > 1) closePane(p); else closeBuf(p.active); }
  else if (a === 'switch') openSwitcher({ pane: p, mouse: !kb });
  else if (a === 'pills') pillsToggle(p);
  else if (a === 'mode') modeMenu(p, kb);
  else if (a === 'win-max') { if (typeof PALCO !== 'undefined' && PALCO.fs) palcoFs(false); else winTo(WIN.w === null ? (WIN.last || 1100) : null); }
  else if (a === 'plan') openPlan();
  else if (a === 'plans') openCraftPlans();
  else if (a === 'tour') tourToggle();
  else if (a === 'graph-edit') { show('grafo'); requestAnimationFrame(() => { graphMode('modifica'); }); }
  else if (a === 'box-add') openMenu(el, addMenu, { keyboard: kb, label: 'Riquadri di questa scheda' });
  else if (a === 'mtab-new') newTab();
}
app.addEventListener('click', (e) => {
  const t = e.target, kb = e.detail === 0;
  if (inEditor(t) || t.closest('.win-k')) return;
  if (skipProxy && t.closest('[data-act="pane-menu"]')) { skipProxy = false; return; }
  const p = paneOf(t) || FOCUS; let el;
  if ((el = t.closest('[data-menu]')) && el.dataset.menu === 'notices') { ntOpen(el, kb); return; }
  if ((el = t.closest('[data-menu]'))) { openMenu(el, MENUS[el.dataset.menu], { keyboard: kb, label: el.getAttribute('aria-label') || '' }); return; }
  if ((el = t.closest('[data-panel]'))) { setPanel(el.dataset.panel); return; }
  if ((el = t.closest('[data-hrestore]'))) { restoreVersion(el.dataset.hrestore); return; }
  if (t.closest('[data-hcmp]')) { p.cmp = !p.cmp; drawPreview(p, false); return; }
  if (t.closest('[data-hclose]')) { closePreview(p, true); return; }
  if ((el = t.closest('[data-cal-nav]'))) { calGo(Number(el.dataset.calNav), el.closest('.rows, .box-rows')); return; }
  if ((el = t.closest('.cal-day'))) { if (e.detail > 1 && !dailyOf(el.dataset.day)) newDaily(el.dataset.day); else calPick(el.dataset.day, el.closest('.rows, .box-rows')); return; }
  if ((el = t.closest('[data-day-new]'))) { newDaily(el.dataset.dayNew); return; }
  if ((el = t.closest('.win-b [data-peek]'))) { const pk = el.closest('.peek'), id = pk.dataset.nid; pk.hidden = true; if (el.dataset.peek === 'here') show(id, { pane: p }); else if (el.dataset.peek === 'side') openBeside(id, p); return; }
  if ((el = t.closest('.win-b a.lnk[data-go]'))) { e.preventDefault(); const id = el.dataset.go; if (e.altKey) peek(id, p); else if (e.ctrlKey || e.metaKey) openBeside(id, p); else show(id, { pane: p }); return; }
  if ((el = t.closest('.win-b [data-open-sec]'))) { openSection(el.dataset.openSec); return; }
  if ((el = t.closest('[data-act]'))) { doAct(el.dataset.act, el, p, kb, e); return; }
  if (t.closest('.status-focus-exit')) { edFocus(false); return; }
  if (t.closest('.status-save')) { savedPulse(p); return; }
  if (t.closest('.status-words')) { if (p.kind === 'pdf' || p.kind === 'svg' || p.kind === 'ex' || p.kind === 'canvas') return; S.words = (S.words + 1) % 3; setWords(FOCUS, true); return; }
  if ((el = t.closest('[data-crumb-dir]'))) { reveal(el.dataset.crumbDir); return; }
  if ((el = t.closest('[data-crumb-note]'))) { reveal(el.dataset.crumbNote); return; }
  if ((el = t.closest('[data-box-menu]'))) { boxMenu(el.closest('.box'), el, kb); return; }
  if ((el = t.closest('#stack [data-go-h]'))) { const nid = marginNote(), i = Number(el.dataset.goH); if (FOCUS.kind === 'pdf') { pdfGoOutline(FOCUS, i); return; } if (nid && (FOCUS.active !== nid || FOCUS.kind === 'graph')) { openFromMargin(nid); requestAnimationFrame(() => requestAnimationFrame(() => goHeading(i))); } else goHeading(i); return; }
  if (t.closest('[data-links-all]')) { S.linksAll = true; renderStack(true); return; }
  if ((el = t.closest('[data-hmore]'))) { const nid = marginNote(); if (nid && HIST[nid]) { HIST[nid].open = true; renderStack(true); } return; }
  if ((el = t.closest('[data-hv]'))) { const nid = marginNote(); if (!nid) return; if (FOCUS.active !== nid || FOCUS.kind === 'graph') openFromMargin(nid); const H = HIST[FOCUS.active]; if (!H) return; if (el.dataset.hv === FOCUS.view || el.dataset.hv === H.head) closePreview(FOCUS, true); else histPreview(el.dataset.hv); return; }
  if ((el = t.closest('[data-thread]'))) { const m = $(`mark.cmt[data-th="${el.dataset.thread}"]`, win); if (m && livePane()) { m.scrollIntoView({ block: 'center' }); m.click(); } return; }
  if ((el = t.closest('[data-etask]'))) { const b = el.dataset.etask && $(`.blk[data-id="${el.dataset.etask}"] > .chk`, win); if (b) b.click(); else { const [g, i] = el.dataset.eix.split(':').map(Number), row = HARV.tasks[g] && HARV.tasks[g].rows[i]; if (row) { row.done = !row.done; toast('La spunta scrive nella nota d\'origine, anche da qui.'); renderStack(true); } } return; }
  if ((el = t.closest('[data-mention]'))) { const m = HARV.mentions[Number(el.dataset.mention)]; if (m) toast(esc(m.say)); return; }
  if ((el = t.closest('[data-todo]'))) { const i = Number(el.dataset.todo); if (TODO[i] && TODO[i].ob) { obTodoClick(i); return; } if (doneTodo.has(i)) doneTodo.delete(i); else doneTodo.add(i); renderSide(true); renderStack(true); deskRefresh(); return; }
  if ((el = t.closest('#stack [data-nid]'))) { if (e.ctrlKey || e.metaKey) openBeside(el.dataset.nid); else openFromMargin(el.dataset.nid); return; }
  if ((el = t.closest('[data-shut]'))) { S.shut[el.dataset.shut] = !S.shut[el.dataset.shut]; renderSide(true); return; }
  if ((el = t.closest('[data-untrash]'))) { untrash(Number(el.dataset.untrash), -1); return; }
  if ((el = t.closest('.row-act'))) { rowMenu(el.closest('.tree-row'), { keyboard: kb }); return; }
  if ((el = t.closest('[data-search]'))) { S.sq = el.dataset.search; S.panel = 'cerca'; headFor = null; if (app.dataset.sidebar !== 'open') drawer('sidebar', true); renderSide(true); markRail(true); const f = $('#search-in'); if (f) f.focus({ preventScroll: true }); return; }
  if ((el = t.closest('[data-tpl-new]'))) { tpNewFrom(el.dataset.tplNew); return; }   /* v24: il pannello Modelli, coi modelli veri della cartella */
  const row = t.closest('#rows .tree-row');
  if (row && row.dataset.dir) {   /* la freccia apre e chiude; il nome, se la cartella ha la sua pagina, la apre (e la cartella con lei) */
    focusKey = row.dataset.k; const pg = row.dataset.nid, dir = row.dataset.dir;
    if (pg && !t.closest('.twist')) { if (e.ctrlKey || e.metaKey) openBeside(pg); else show(pg); if (!S.open[dir]) { toggleDir(dir, true); renderSide(true); } }
    else { toggleDir(dir); renderSide(true); }
  }
  else if (row && row.dataset.nid) { focusKey = row.dataset.k; if (e.ctrlKey || e.metaKey) openBeside(row.dataset.nid); else show(row.dataset.nid); }
});
/* i comandi della pagina, fuori dalla finestra */
$('.testa').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) doAct(b.dataset.act, b, FOCUS, e.detail === 0); });
$('#appunti').addEventListener('click', (e) => { const b = e.target.closest('[data-act]'); if (b) doAct(b.dataset.act, b, FOCUS, e.detail === 0); });
rowsEl.addEventListener('input', (e) => { if (e.target.id === 'filter-in') { S.q = e.target.value; renderSide(true); } if (e.target.id === 'search-in') { S.sq = e.target.value; renderSide(true); } });
/* ciò che non è un bottone ma si comporta da bottone risponde a Invio e a Spazio */
app.addEventListener('keydown', (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches?.('div[role="button"], div[role="link"], div[role="checkbox"]') && !inEditor(e.target)) { e.preventDefault(); e.target.click(); } });
document.addEventListener('mousedown', (e) => { if (menuEl && !e.target.closest('.context-menu') && !(menuBtn && menuBtn.contains(e.target))) closeMenu(); }, true);
/* i tasti della cornice non arrivano all'editor */
for (const el of [$('#left'), $('#right-pane'), $('#rail')]) el.addEventListener('keydown', (e) => { if (e.key !== 'Escape') e.stopPropagation(); });
addEventListener('keydown', (e) => {
  if (!planEl.hidden) return;
  if (prKeydown(e)) return;   /* v45: mentre si presenta, i tasti sono della presentazione (presenta.js) */
  if (dzKeydown(e)) return;   /* mentre si trascina un pannello o un file: Esc lascia tutto com'era */
  if (swKeydown(e)) return;   /* lo scambiatore dei file aperti: Ctrl Tab, e i suoi tasti finché è aperto */
  if (jmpKeydown(e)) return;   /* salta a ciò che vedi: il tasto, e le lettere finché sono accese (salta.js) */
  const inApp = e.target === document.body || !!e.target.closest?.('.app'), mod = e.ctrlKey || e.metaKey;   /* dopo un cambio di foglio il fuoco può essere sulla pagina: i tasti valgono lo stesso */
  if (e.key === 'Escape') {
    if (palOpen) return;
    if (menuEl) closeMenu(true); else if (e.target.closest?.('.ct-find')) { if (!tip.hidden) hideTip(); return; }   /* Esc nella barra di ricerca la chiude lei (cerca-nota.js) */
    else if (!tip.hidden) hideTip(); else if (PANES.some(closePeek)) { /* chiusa la sbirciata */ } else if (FOCUS.ct && !e.target.closest?.('#left, #right-pane, #rail, .modale')) ctOff(FOCUS);   /* Esc nella nota chiude la ricerca, come in CodeMirror (closeSearchPanel); il cursore resta dov'è */
    else if (FOCUS.view) closePreview(FOCUS, true);
    else if (S.filter && e.target.id === 'filter-in') { S.filter = false; S.q = ''; headFor = null; renderSide(true); $('[data-act="filter"]').focus({ preventScroll: true }); } else return;
    e.stopPropagation(); return;
  }
  const cmd = kbWhich(e);   /* a quale comando tocca: le combinazioni sono quelle della scheda Scorciatoie (keys.js) */
  if (cmd === '~') { e.preventDefault(); e.stopPropagation(); return; }   /* il primo tasto di una sequenza */
  if (cmd === 'shell.jump') { e.preventDefault(); e.stopPropagation(); jmpOpen(e); return; }   /* se la combinazione è una sequenza */
  if (cmd === 'shell.switcher') { e.preventDefault(); e.stopPropagation(); if (palOpen) closePalette(); else openPalette(); return; }
  if (palOpen) return;
  if (inApp && FOCUS.kind === 'web' && webKey(FOCUS, cmd, e)) return;
  if (cmd === 'shell.doc.present' || cmd === 'shell.doc.present.here') {   /* v45: presenta come slide; nel foglio di calcolo F5 resta «Vai a» (editors/grid/shortcuts.ts:117) */
    e.preventDefault(); e.stopPropagation();
    if (inApp && !(cmd === 'shell.doc.present' && FOCUS.kind === 'xlsx')) prOpen({ from: cmd === 'shell.doc.present.here' ? 'here' : 0 });
    return;
  }
  if (cmd === 'shell.pane.split.right') { e.preventDefault(); e.stopPropagation(); splitFrom(FOCUS, 'right'); return; }
  if (cmd === 'shell.recorder.toggle' && inApp) { e.preventDefault(); e.stopPropagation(); REC.kb = !(e.target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)); avRecToggle(FOCUS); return; }   /* chi scrive resta nel testo */
  if (cmd === 'shell.settings' && inApp) { e.preventDefault(); e.stopPropagation(); show('impostazioni'); return; }
  if (cmd === 'shell.doc.save' && inApp) { e.preventDefault(); e.stopPropagation(); if (FOCUS.kind !== 'pdf') savedPulse(FOCUS); return; }
  if (cmd === 'shell.mode.reading' && inApp && (FOCUS.kind === 'pdf' || FOCUS.kind === 'svg' || FOCUS.kind === 'ex')) { e.preventDefault(); e.stopPropagation(); setMode(FOCUS, modeOf(FOCUS) === 'modifica' ? 'visualizzazione' : 'modifica'); return; }
  if (cmd === 'shell.mode.reading' && inApp && FOCUS.kind === 'canvas') { e.preventDefault(); e.stopPropagation(); if (!document.activeElement?.closest?.('.lv-exlive')) setMode(FOCUS, modeOf(FOCUS) === 'modifica' ? 'sorgente' : 'modifica'); return; }   /* v25: la Lavagna va e viene dal Sorgente */
  if (cmd === 'shell.doc.search' && inApp && FOCUS.kind === 'pdf') { if (pdfFindFocus(FOCUS)) { e.preventDefault(); e.stopPropagation(); } return; }
  if (ctKeyOf(cmd) && inApp && ctCan(FOCUS)) { if (ctKey(FOCUS, ctKeyOf(cmd))) { e.preventDefault(); e.stopPropagation(); } return; }   /* v44: cerca nella nota */
  if (cmd === 'shell.mode.reading' && inApp && FOCUS.kind === 'static' && !FOCUS.view) { e.preventDefault(); e.stopPropagation(); setMode(FOCUS, modeOf(FOCUS) === 'lettura' ? 'scrittura' : 'lettura'); return; }
  if ((cmd === 'shell.pane.back' || cmd === 'shell.pane.forward') && inApp && !e.target.closest?.('[data-alt-arrows]')) { e.preventDefault(); e.stopPropagation(); doAct(cmd === 'shell.pane.back' ? 'back' : 'fwd', null, FOCUS); }
}, true);
