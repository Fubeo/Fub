/* ——— il ponte con l'editor ———
   Il codice dell'editor è quello del suo piano, intatto e chiuso in sé. La cornice gli parla come farebbe
   una persona: preme i suoi bottoni (anche quelli che tiene nascosti), ascolta ciò che scrive nei suoi
   avvisi e nei suoi pannelli, e gli offre i bersagli che cerca. Tutto ciò che dipende dai suoi nomi sta qui. */
const livePane = () => PANES.find((p) => p.kind === 'live' && !p.view) || null;
const liveOrSay = () => { const p = livePane(); if (!p) toast(`Si fa sulla nota che si scrive: apri «${esc(N[LIVE_ID].t)}».`, { action: 'Apri', run: () => show(LIVE_ID) }); return p; };
const escEditor = () => { const was = keys.hidden; keys.hidden = false; document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); keys.hidden = was; };
/* preme un bottone dell'editor e, nel menu che si apre, la voce con quel nome */
function edMenu(sel, label, keepOpen) {
  hideTip(); if (!$('#pop').hidden) escEditor();
  const b = $(sel, win); if (!b) return false; b.click();
  const it = $$('#pop .m-i').find((x) => { const l = $('.lb', x); return l && (l.firstChild ? l.firstChild.textContent.trim() : '') === label; });
  if (!it) { escEditor(); return false; }
  it.click(); if (keepOpen !== true && !$('#pop').hidden) escEditor();
  return true;
}
const edMode = (m) => edMenu('#modeb', { scrittura: 'Scrittura', sorgente: 'Sorgente', lettura: 'Lettura' }[m]);
const edPref = (label) => { if (liveOrSay()) edMenu('#page-menu', label); };
const edPdf = () => { if (liveOrSay()) edMenu('#page-menu', 'Esporta in PDF…'); };
const edFocus = (on) => { if (!on) $('#focus-x').click(); else if (liveOrSay()) edMenu('#page-menu', 'Concentrazione'); };
const edOpt = (k, v) => { const b = $(`#proto-comandi [data-set="${k}"][data-v="${v}"]`); if (b) b.click(); };
const edKey = (init) => { const p = liveOrSay(); if (!p) return; const was = keys.hidden; keys.hidden = false; document.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })); keys.hidden = was; };
function edInsert(label) {
  const p = liveOrSay(); if (!p) return;
  if (win.dataset.mode !== 'scrittura') { toast('Si inserisce un blocco in Scrittura.', { action: 'Passa a Scrittura', run: () => setMode(p, 'scrittura'), valid: () => PANES.includes(p) && win.dataset.mode !== 'scrittura' }); return; }
  if (!edMenu('#fb-ins', label)) toast(`«${esc(label)}» si inserisce dal «/», mentre scrivi.`);
}

/* ——— ciò che l'editor sa della nota, letto dai suoi pannelli: commenti, compiti, collegamenti, proprietà ——— */
const HARV = { stale: true, busy: false, comments: { open: [], done: [] }, tasks: [], out: [], mentions: [], props: [] };
const ownText = (el) => [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.data).join('').trim();
function harvest() {
  if (!HARV.stale || HARV.busy) return;
  /* si legge l'ispettore premendo le sue schede: mai mentre un menu dell'editor è aperto, o un blocco è scelto o in mano */
  if (!$('#pop').hidden || !$('#veil').hidden || !$('#px').hidden || $('.blk.sel', win) || win.classList.contains('is-dragging')) { clearTimeout(HARV.t); HARV.t = setTimeout(() => { if (isLive() && HARV.stale) renderStack(false); }, 700); return; }
  HARV.busy = true; const body = $('#ibody'), tab = (t) => { const b = $(`.itabs [data-tab="${t}"]`, win); if (b) b.click(); };
  try {
    tab('commenti');
    HARV.comments = { open: $$('.icard[data-th]', body).map((c) => ({ th: c.dataset.th, q: ($('q', c) || c).textContent.trim(), who: $('.who', c) ? ownText($('.who', c)) : '', when: $('time', c) ? $('time', c).textContent : '', t: $('p', c) ? $('p', c).textContent : '', more: $('small', c) ? $('small', c).textContent : '' })), done: $$('.icard:not([data-th])', body).map((c) => ({ q: ($('q', c) || c).textContent.trim(), t: $('p', c) ? $('p', c).textContent : '' })) };
    tab('compiti');
    HARV.tasks = []; for (const el of body.children) { if (el.classList.contains('ith')) HARV.tasks.push({ t: ownText(el), rows: [] }); else if (el.classList.contains('trow') && HARV.tasks.length) { const sp = el.querySelector(':scope > span:not(.chk)'), sm = sp && $('small', sp); HARV.tasks[HARV.tasks.length - 1].rows.push({ t: sp ? ownText(sp) : '', s: sm ? sm.textContent : '', tid: el.dataset.tid || '', done: el.classList.contains('done') }); } }
    tab('link');
    HARV.out = $$('.row[data-note]', body).map((r) => { const id = fromEditor(r.dataset.note); return { id, t: id ? N[id].t : r.dataset.note.split('/').pop() }; });
    HARV.mentions = $$('.icard[data-say]', body).map((c) => ({ html: $('p', c) ? $('p', c).innerHTML.replace(/ style="[^"]*"/g, '') : '', from: $('small', c) ? $('small', c).textContent : '', say: c.dataset.say }));
    tab('struttura');
    HARV.props = $$('#props .pk').map((k) => [($('span', k) || k).textContent.trim(), k.nextElementSibling ? k.nextElementSibling.textContent.replace(/\s+/g, ' ').trim() : '']).filter(([k]) => k);
    HARV.stale = false;
  } finally { HARV.busy = false; }
}

/* ——— la sbirciata: per la nota viva è quella dell'editor; per le pagine ferme, la stessa, fatta qui ——— */
function peek(id, p = FOCUS) {
  const n = N[id]; if (!n) return;
  if (p.kind === 'graph' || p.kind === 'settings' || p.view) { show(id); return; }
  const live = p.kind === 'live', pk = live ? $('#peek') : p.peek, par = n.live ? $$('#blocks > .blk[data-t="p"] .bc').slice(0, 3).map((b) => esc(b.textContent.trim())) : (n.p || []);
  pk.innerHTML = `<div class="peek-h">${use('folder')}<span>${esc((n.path || []).join(' / ') || 'Vault')}</span><span class="sp"></span><button type="button" class="bt" data-peek="here">${use('expand')}Apri qui</button><button type="button" class="bt" data-peek="side">${use('panel-r')}A lato</button><button type="button" class="ib" data-peek="x" aria-label="Chiudi la sbirciata">${use('x', 'i')}</button></div><div class="peek-b"><div class="pi">${n.e}</div><h3>${esc(n.t)}</h3>${par.map((x) => `<p>${x}</p>`).join('')}<p style="color:var(--faint);font:12.5px var(--f-ui)">È la stessa nota, vista a lato senza lasciare questa.</p></div>`;
  pk.hidden = false; pk.dataset.n = n.ed || n.t; pk.dataset.nid = id; $('[data-peek=x]', pk).focus({ preventScroll: true });
}
function closePeek(p) { if (p && p.peek && !p.peek.hidden) { p.peek.hidden = true; return true; } return false; }

/* ——— la concentrazione dell'editor ritira la cornice ——— */
let beforeFocus = null;
function focusMode(on) {
  if ((app.dataset.focusMode !== undefined) === on) return;
  const p = PANES.find((q) => q.kind === 'live');
  if (on) { beforeFocus = [app.dataset.sidebar, app.dataset.inspector]; drawer('sidebar', false); drawer('inspector', false); stage(() => { app.dataset.focusMode = ''; }); }
  else { stage(() => { delete app.dataset.focusMode; }); if (beforeFocus) { drawer('sidebar', beforeFocus[0] === 'open'); drawer('inspector', beforeFocus[1] === 'open'); } }
  $('.status-focus-exit', statusEl).hidden = !on; statusFit();
  if (p) { if (on && FOCUS !== p) focusPane(p); requestAnimationFrame(() => drawMode(p)); }
}
/* «Esporta in PDF» è uno spazio a tutta finestra: il foglio dell'editor si allarga fino ai bordi */
function exportMode(on) {
  const p = PANES.find((q) => q.el.contains(win)); if (!p || (app.dataset.export !== undefined) === on) return;
  stage(() => { if (on) app.dataset.export = ''; else delete app.dataset.export; p.el.toggleAttribute('data-export', on); });
  if (!on) fitFrame();
}

/* ——— la cornice ascolta l'editor ——— */
const watch = (el, fn, o = { childList: true, subtree: true, characterData: true }) => { if (el) new MutationObserver(fn).observe(el, o); };
/* ciò che l'editor annuncia e la cornice sa fare davvero: aprire una nota, aprirla accanto, cercare un'etichetta */
const SAID = [
  [/^Apre «([^»#]+)#(.+?)» (in questo riquadro|(?:in un riquadro )?a lato)/, (m) => { const id = fromEditor(m[1]); if (id) citeOpen(id, m[2], { side: /lato/.test(m[3]), from: FOCUS }); return !!id; }],
  [/^Apre «(.+?)» in questo riquadro/, (m) => { const id = fromEditor(m[1]); if (id) show(id); return !!id; }],
  [/^Apre «(.+?)» (?:in un riquadro )?a lato/, (m) => { const id = fromEditor(m[1]); if (id) openBeside(id); return !!id; }],
  [/^Cerca tag:(\S+) nel vault/, (m) => { S.sq = '#' + m[1]; setPanel('cerca', true); return true; }],
  [/^Apre la ricerca del vault/, () => { setPanel('cerca', true); return true; }],
  [/^Spostato in fondo a «(.+?)»/, (m) => { const id = fromEditor(m[1]); if (id && MOVED.lift) received(id, MOVED.lift); return false; }],   /* l'avviso dell'editor resta: ha il suo «Annulla» */
];
/* un blocco lasciato su un'altra nota (una riga dell'albero, una linguetta, l'altro foglio): l'editor lo toglie di qui e lascia il
   collegamento; la cornice lo fa arrivare in fondo a quella nota, sotto gli occhi se è aperta. «Annulla» lo riporta indietro. */
const MOVED = { lift: null, last: null };
function received(id, lift) {
  const n = N[id]; n.extra = n.extra || []; n.extra.push(lift); MOVED.last = { id, lift };
  for (const q of PANES) if (q.active === id && q.kind === 'static' && !q.view) { staticBack(q); const l = $$('.blocks > .blk[data-got]', q.scroll).pop(); if (l) { l.scrollIntoView({ block: 'center' }); l.classList.add('fub-flash'); setTimeout(() => l.classList.toggle('fub-flash', false), 1200); } q.bar.ask(); }
}
function unreceive() {
  const m = MOVED.last; if (!m) return; MOVED.last = null; const n = N[m.id]; n.extra = (n.extra || []).filter((x) => x !== m.lift);
  for (const q of PANES) if (q.active === m.id && q.kind === 'static' && !q.view) { const top = q.scroll.scrollTop; staticBack(q); q.scroll.scrollTop = top; }
}
function listenEditor() {
  const lp = () => PANES.find((p) => p.kind === 'live');
  watch($('#hint'), () => { const p = lp(); if (p) setHints(p); });
  watch(win, () => {
    PANES.forEach((p) => { syncWinB(p); setHints(p); drawMode(p); });
    if (win.dataset.width !== 'piena') { edOpt('width', 'piena'); toast('«Al telefono» e le larghezze di prova stanno nel piano dell\'editor.', { action: 'Apri il piano', run: () => openPlan() }); }
  }, { attributes: true, attributeFilter: ['data-hints', 'data-mode', 'data-toolbar', 'data-density', 'data-motion', 'data-light', 'data-width', 'data-blocks'] });
  watch($('#band-words'), () => { const p = lp(); if (p) setWords(p, false); });
  watch($('#band-save'), () => { const p = lp(); if (p && !p.view) setSaved(p, /Salvataggio/.test($('#band-save').textContent) ? 'saving' : 'done'); });
  watch($('#ptitle'), () => { const t = $('#ptitle').textContent.trim() || 'Senza titolo'; if (t !== N[LIVE_ID].t) retitle(LIVE_ID, t, true); touch(); });
  /* una versione nasce da ciò che fa chi scrive (battute, annulla, blocchi spostati o tolti, compiti spuntati), non dai ritocchi che l'editor fa da sé */
  win.addEventListener('input', (e) => { if (e.target.closest('#blocks, #ptitle')) touch(); }, true);
  watch($('#blocks'), touch, { childList: true });
  watch($('#blocks'), (l) => { if (l.some((m) => m.target.matches('.blk'))) touch(); }, { attributes: true, subtree: true, attributeFilter: ['class'] });
  let outT = null, said = '';
  watch($('#blocks'), () => { clearTimeout(outT); outT = setTimeout(() => { if (isLive() && boxShown('struttura')) { const now = heads().map((b) => b.textContent.trim()).join('¦'); if (now !== said) { said = now; FOCUS.cur = null; spy(); renderStack(true); } } }, 300); }, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['class'] });
  watch(win, () => {
    /* il blocco preso in mano: se ne tiene il testo, per farlo arrivare dove verrà lasciato */
    if (win.classList.contains('is-dragging')) { const held = $('#blocks > .blk.lifted', win); if (held) { const bc = $(':scope > .bc', held), t = held.dataset.t; MOVED.lift = bc ? { t: ['h2', 'h3', 'task', 'quote'].includes(t) ? t : 'p', h: bc.innerHTML } : { t: 'p', h: esc(held.textContent.trim().replace(/\s+/g, ' ').slice(0, 220)) }; } }
    focusMode(win.classList.contains('focus'));
    /* lo spazio comandi è uno solo, quello della finestra: se l'editor apre il suo, lo si porta lì */
    if (win.classList.contains('kopen')) { const q = $('#veil input', win), pre = q ? q.value : '', x = $('#veil [data-kx]', win); if (x) x.click(); openPalette(pre); }
  }, { attributes: true, attributeFilter: ['class'] });
  /* i bottoni dell'editor che aprivano una scheda del suo ispettore aprono la sezione del margine */
  const MAP = { cronologia: 'cronologia', link: 'legami', commenti: 'commenti', compiti: 'compiti', struttura: 'struttura' };
  win.addEventListener('click', (e) => { const b = e.target.closest('#facts [data-insp]'); if (b && MAP[b.dataset.insp]) openSection(MAP[b.dataset.insp]); });
  $$('.itabs [role="tab"]', win).forEach((tab) => watch(tab, () => { if (HARV.busy || tab.getAttribute('aria-selected') !== 'true' || tab.dataset.tab === 'struttura') return; openSection(MAP[tab.dataset.tab] || 'struttura'); HARV.busy = true; $('.itabs [data-tab="struttura"]', win).click(); HARV.busy = false; }, { attributes: true, attributeFilter: ['aria-selected'] }));
  watch($('#cmt-n'), () => { HARV.stale = true; if (isLive() && boxShown('commenti')) setTimeout(() => renderStack(true), 0); });
  /* l'icona della pagina, scelta nell'editor, è quella della riga nell'albero */
  watch($('#picon'), () => { const e = $('#picon').textContent.trim(); if (!e || e === N[LIVE_ID].icon) return; N[LIVE_ID].icon = N[LIVE_ID].e = e; renderSide(false); drawHeads(); });
  watch($('#px'), () => exportMode(!$('#px').hidden), { attributes: true, attributeFilter: ['hidden'] });
  watch($('#toast'), () => { const t = $('#toast'); if (t.hidden) return; const sp = $('span', t), text = sp ? sp.textContent.trim() : ''; for (const [re, fn] of SAID) { const m = text.match(re); if (m && fn(m)) { t.hidden = true; break; } } }, { childList: true, attributes: true, attributeFilter: ['hidden'] });
  $('#toast').addEventListener('click', (e) => { const btn = e.target.closest('button'); if (btn && /Annulla/.test(btn.textContent) && MOVED.last && /Spostato in fondo/.test($('#toast').textContent)) unreceive(); }, true);
  said = heads(lp()).map((b) => b.textContent.trim()).join('¦');
}

/* ——— il giro dell'editor, dentro la cornice: i suoi trenta passi, coi suoi stessi comandi ——— */
function tourToggle(on) {
  const box = $('#giro'), open = on === undefined ? box.hidden : on; if (open === !box.hidden) return;
  $('[data-act="tour"]').setAttribute('aria-pressed', String(open)); HIST.paused = open;   /* mentre il giro riscrive la nota, la cronologia aspetta */
  if (open) {
    if (!box.dataset.ready) { box.dataset.ready = '1'; $('#giro-bar').append($('#proto-comandi .tour')); $('#giro-cap').append($('#caption')); }
    box.hidden = false; enter(box, -6);
    if (!livePane()) show(LIVE_ID);
  } else { box.hidden = true; const first = $('#tour-steps [data-step="0"]'); if (first && livePane()) first.click(); }
}
$('#giro').addEventListener('click', (e) => {
  const a = e.target.closest('a[href^="#"]'); if (a) { e.preventDefault(); openPlan(a.getAttribute('href').slice(1)); return; }
  /* un passo del giro parla alla nota viva: prima la si porta sotto gli occhi, e si chiude ciò che la cornice aveva aperto */
  if (e.target.closest('.tour')) { closePalette(true); closeMenu(); PANES.forEach((p) => closePreview(p, true)); if (!livePane()) show(LIVE_ID); }
}, true);
