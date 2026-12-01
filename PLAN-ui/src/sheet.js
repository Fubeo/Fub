/* ——— che cosa c'è su un foglio: l'editor vivo per una nota, pagine ferme con gli stessi stili per le altre ——— */
const scrollA = $('#scroll');
const blk = (t, h) => `<div class="blk" data-t="${t}"><div class="bc">${h}</div></div>`;
const todo = (h) => `<div class="blk" data-t="task"><button type="button" class="chk" tabindex="-1" aria-hidden="true">${use('check', 'i')}</button><div class="bc" style="flex:1;min-width:0">${h}</div></div>`;
const wl = (id) => `<a class="lnk" data-go="${id}">${esc(N[id].t)}</a>`;
/* la pagina di un tipo porta sotto la tabella delle sue note: è la sua Base */
function typeBase(kind) {
  const l = ofType(kind); if (!l.length) return '';
  return blk('h2', `Le note di tipo ${kind}`) + `<div class="blk" data-t="table"><div class="fub-base"><div class="fub-base-h"><span>Nome</span><span>Cartella</span><span>Stato</span></div>${l.map((id) => `<div class="fub-base-r"><span>${wl(id)}</span><span>${esc((N[id].path || []).join(' / ') || 'Vault')}</span><span>${N[id].s ? `<span class="opt st k-${N[id].s[1]}">${N[id].s[0]}</span>` : '—'}</span></div>`).join('')}</div></div>`;
}
function staticPage(id) {
  if (N[id].ob || N[id].view === 'obarrivo') return obsPage(id);
  const n = N[id], st = n.s || ['In corso', 'orange'], p = n.p || ['', ''], dp = isDirPage(id);
  const body = n.hv ? n.hv.blocks.map((e) => e.t === 'task' ? todo(e.h) : blk(e.t, e.h)).join('') : dp ? cartText(id) : `${blk('h2', esc(n.h || n.t))}${n.fig ? imgFigBlk(n.fig) : ''}${p.map((x) => blk('p', x)).join('')}${n.web ? webEmbedBlk(n.web) : ''}${n.diagrams ? mmBlocksHTML(n.diagrams) : ''}${n.kind ? typeBase(n.kind) : `${blk('h2', 'Da fare')}${todo('Rileggere dall\'inizio')}${todo('Aggiungere i riferimenti')}`}`;
  return `<article class="page"><div class="phead" style="padding-top:52px"><button type="button" class="picon" style="margin-top:0" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools">${dp ? cartTools(id) : ''}</div><div class="ptitle">${esc(n.t)}</div><div class="props"${dp && !n.s ? ' hidden' : ''}><div class="pk">${use('status')}<span>Stato</span></div><div class="pv"><span class="opt st k-${st[1]}">${st[0]}</span></div>${n.type ? `<div class="pk">${use('type')}<span>Tipo</span></div><div class="pv"><a class="lnk" data-go="${TYPES.find((t) => t[0] === n.type)[2]}">◆ ${n.type}</a></div>` : n.src ? `<div class="pk">${ic('globe', 14)}<span>Fonte</span></div><div class="pv"><a class="lnk web-ext" href="${esc(n.src)}">${esc(webHost(n.src))}</a></div>` : `<div class="pk">${use('cal')}<span>Scadenza</span></div><div class="pv">${use('cal')}&nbsp;28 novembre 2026</div>`}</div><div class="facts">${dp ? `<button type="button" tabindex="-1" class="cart-fact" data-crumb-dir="${esc(n.dirPage)}" data-tip="Mostra la cartella nell'albero">${ic('dir-page', 14)}Pagina della cartella</button>` : ''}<button type="button" tabindex="-1">${use('clock')}Modificata ${dp ? cartWhen(cartDays(id)) : 'ieri'}</button><button type="button" tabindex="-1" data-open-sec="legami">${use('link')}${linksIn(id).length} in entrata</button>${(n.tags || []).map((t) => `<button type="button" class="tag" tabindex="-1" data-search="#${t}">#${t}</button>`).join('')}</div></div><div class="blocks">${body}${dp ? cartBody(id) : ''}${(n.extra || []).map((e) => (e.t === 'cite' ? citeBlock(e.cite, { got: true }) : e.t === 'av' ? avFigBlk(e.av, { got: true }) : (e.t === 'task' ? todo(e.h) : blk(e.t, e.h)).replace('class="blk"', 'class="blk" data-got'))).join('')}</div></article>`;   /* in fondo, i blocchi arrivati da un'altra nota */
}
/* il Markdown di una pagina ferma, coi colori del sorgente dell'editor */
function mdOf(id) {
  if (N[id].ob) return obsSrc(id);
  const n = N[id], md = (h) => esc(avMd(h).replace(/<b>(.*?)<\/b>/g, '**$1**').replace(/<i>(.*?)<\/i>/g, '*$1*').replace(/<a class="lnk web-ext" href="([^"]+)">(.*?)<\/a>/g, '[$2]($1)').replace(/<a [^>]*>(.*?)<\/a>/g, '[[$1]]').replace(/<[^>]+>/g, '')).replace(/\[\[(.*?)\]\]/g, '<span class="l">[[$1]]</span>');
  const fm = [`stato: ${(n.s || ['In corso'])[0]}`, n.type ? `tipo: "[[${n.type}]]"` : n.src ? `fonte: ${n.src}\nsalvata: ${TODAY}` : 'scadenza: 2026-11-28', (n.tags || []).length ? `tags: [${n.tags.join(', ')}]` : ''].filter(Boolean).join('\n');
  const body = n.hv ? n.hv.blocks.map((e) => e.t === 'h2' ? `<span class="h">## ${md(e.h)}</span>` : e.t === 'h3' ? `<span class="h">### ${md(e.h)}</span>` : e.t === 'task' ? `- [${e.d ? 'x' : ' '}] ${md(e.h)}` : md(e.h)).join('\n\n')
    : [...(n.h ? [`<span class="h">## ${esc(n.h || n.t)}</span>`] : []), ...(n.fig && IMG[n.fig] ? [`!<span class="l">[[${esc(IMG[n.fig].name)}]]</span>`] : n.fig && AV[n.fig] ? [`!<span class="l">${esc(avLink(n.fig).slice(1))}</span>`] : []), ...(n.p || []).filter(Boolean).map(md), ...(n.web ? [`![](${esc(n.web.url)})`] : []), ...(isDirPage(id) ? cartMd(id) : ['<span class="h">## Da fare</span>', '- [ ] Rileggere dall\'inizio\n- [ ] Aggiungere i riferimenti'])].join('\n\n');
  const more = (n.extra || []).map((e) => (e.t === 'cite' ? citeMd(e.cite) : e.t === 'av' ? e.md : e.t === 'task' ? `- [ ] ${md(e.h)}` : md(e.h))).join('\n\n');
  return `<span class="y">---\n${esc(fm)}\n---</span>\n\n${body}${more ? `\n\n${more}` : ''}\n`;
}
/* la seconda vista della nota viva: la stessa pagina, in sola lettura, che segue ciò che si scrive nell'altra */
function mirrorPage() {
  const parts = [$('#cover'), $('#phead')].map((src) => { const n = src.cloneNode(true); n.removeAttribute('id'); $$('[id]', n).forEach((x) => x.removeAttribute('id')); $$('[contenteditable]', n).forEach((x) => x.removeAttribute('contenteditable')); $$('button, [tabindex]', n).forEach((x) => { x.tabIndex = -1; }); return n.outerHTML; });
  return `<article class="page" data-mirror>${parts.join('')}<div class="blocks">${versionBlocks(snapLive(), null, true)}</div></article>`;
}
function refreshMirrors() { for (const p of PANES) if (p.kind === 'mirror' && !p.view) { const top = p.scroll.scrollTop, old = $('.page', p.scroll); if (old) old.remove(); p.scroll.insertAdjacentHTML('afterbegin', mirrorPage()); $('.page', p.scroll).dataset.flip = ''; p.scroll.scrollTop = top; p.fade(); } }
/* il testo sfuma sotto la barra di formato e in fondo al foglio, invece di essere tagliato */
function fades(sc) {
  const sheet = sc.parentElement, t = document.createElement('i'), b = document.createElement('i'); t.className = 'fub-fade t'; b.className = 'fub-fade b'; sheet.append(t, b);
  let raf = 0; const up = () => { raf = 0; t.style.top = `${sc.offsetTop}px`; t.toggleAttribute('data-on', sc.scrollTop > 2); b.toggleAttribute('data-on', sc.scrollTop + sc.clientHeight < sc.scrollHeight - 2); };
  sc.addEventListener('scroll', () => { if (!raf) raf = requestAnimationFrame(up); }, { passive: true });
  new ResizeObserver(up).observe(sc); up();
  return up;
}
const fadeA = fades(scrollA);
const kindFor = (p, id) => exIs(id) ? 'ex' : N[id].view === 'pdf' ? 'pdf' : N[id].view === 'img' ? 'img' : N[id].view === 'graph' ? 'graph' : N[id].view === 'settings' ? 'settings' : N[id].view === 'desk' ? 'desk' : N[id].view === 'empty' ? 'empty' : N[id].view === 'docx' ? 'docx' : N[id].view === 'xlsx' ? 'xlsx' : N[id].view === 'svg' ? 'svg' : N[id].view === 'canvas' ? 'canvas' : N[id].view === 'web' ? 'web' : !N[id].live ? 'static' : PANES.some((q) => q !== p && q.kind === 'live' && q.active === id && q.el.contains(win)) ? 'mirror' : 'live';
const scrollOf = (p) => !p ? null : p.view ? p.scroll : p.kind === 'live' ? scrollA : p.kind === 'static' || p.kind === 'mirror' ? p.scroll : null;
function mountLive(p) { if (win.parentElement === p.vLive) return; const top = scrollA.scrollTop; p.vLive.append(win); scrollA.scrollTop = top; }
const MODE = {};
function setStaticMode(p, m) {
  p.winB.dataset.mode = m; p.winB.dataset.toolbar = N[p.active] && (N[p.active].noModes || N[p.active].base || N[p.active].js) ? 'nascosta' : 'compatta'; const page = $('.page', p.scroll), src = m === 'sorgente';
  if (page) page.hidden = src; p.src.hidden = !src; if (src) p.src.innerHTML = mdOf(p.active);
  const ob = src && N[p.active] && N[p.active].ob;   /* v24: il Markdown di un file di Obsidian è il file stesso, e si scrive */
  if (ob) { p.src.contentEditable = 'plaintext-only'; p.src.spellcheck = false; p.src.dataset.ob = p.active; } else { p.src.removeAttribute('contenteditable'); delete p.src.dataset.ob; }
  if (!src && N[p.active] && N[p.active].ob) { const old = $('.page', p.scroll); if (old) { old.remove(); p.scroll.insertAdjacentHTML('afterbegin', obsPage(p.active)); } }
  p.fade();
}
function swapSheet(p, id, animate) {
  const kind = kindFor(p, id), from = p.shown, to = kind === 'live' ? p.vLive : kind === 'static' || kind === 'mirror' ? p.vStatic : p.vHost, wasKind = p.kind;
  closePreview(p, false);
  p.kind = kind; p.shown = to; p.el.dataset.kind = kind;
  if (kind !== 'pdf') pdfLeave(p);
  if (kind !== 'svg') svgLeave(p);
  if (kind !== 'ex') exLeave(p);
  if (kind !== 'canvas') cvLeave(p);
  if (kind !== 'img') imgLeave(p);
  if (kind !== 'web') webLeave(p);
  docxLeave(p, kind === 'docx' ? id : null); xlsxLeave(p, kind === 'xlsx' ? id : null);
  if (kind === 'live') mountLive(p);
  if (kind === 'pdf') p.vHost.replaceChildren(pdfMount(p, id));
  if (kind === 'img') p.vHost.replaceChildren(imgMount(p, id));
  if (kind === 'graph') p.vHost.replaceChildren(graphMount(p));
  if (kind === 'settings') p.vHost.replaceChildren(settingsMount());
  if (kind === 'desk') { p.vHost.replaceChildren(deskMount()); deskOpen(); }
  if (kind === 'empty') p.vHost.replaceChildren(emptyMount());
  if (kind === 'svg') p.vHost.replaceChildren(svgMount(p, id));
  if (kind === 'ex') p.vHost.replaceChildren(exMount(p, id));
  if (kind === 'canvas') p.vHost.replaceChildren(cvMount(p, id));
  if (kind === 'docx') p.vHost.replaceChildren(docxMount(p, id));
  if (kind === 'xlsx') p.vHost.replaceChildren(xlsxMount(p, id));
  if (kind === 'web') p.vHost.replaceChildren(webMount(p, id));
  if (to === p.vStatic) {
    closePeek(p);
    const old = $('.page', p.scroll);
    if (old && from === p.vStatic && animate && !reduced() && !old.hidden) { old.style.cssText = `position:absolute;inset:${-p.scroll.scrollTop}px 0 auto;pointer-events:none`; old.removeAttribute('data-flip'); old.classList.add('is-out'); done(tween(old, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }), () => old.remove()); }
    else if (old) old.remove();
    p.scroll.insertAdjacentHTML('afterbegin', kind === 'mirror' ? mirrorPage() : staticPage(id)); p.scroll.scrollTop = 0;
    $('.page:not(.is-out)', p.scroll).dataset.flip = '';
    setStaticMode(p, kind === 'mirror' ? 'lettura' : MODE[id] || 'scrittura');
  }
  if (from !== to) {
    to.hidden = false; to.style.zIndex = '1'; from.style.zIndex = '2';
    done(animate ? tween(from, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }) : null, () => { if (p.shown !== from) from.hidden = true; from.getAnimations().forEach((a) => a.cancel()); from.style.zIndex = ''; to.style.zIndex = ''; });   /* finita la dissolvenza le viste tornano senza piano loro: i menu e la sbirciata dell'editor stanno sopra tutto il foglio */
  }
  rpPut(p, id);   /* dove l'avevi lasciata, o in cima (legato.js) */
  if (kind === 'graph') graphOpen(); else if (wasKind === 'graph') graphClose();
  if (kind === 'settings') settingsOpen();
  if (animate) enter(to === p.vStatic ? $('.page:not(.is-out)', p.scroll) : to === p.vLive ? $('#page') : to.firstElementChild || to, 6);
  syncKeys();
}

/* ——— il cambio di file «a levitazione» ———
   Per un momento le carte sono due, ognuna con la sua ombra: quella che lasci cala (scende di qualche pixel, si fa appena
   più piccola, perde l'ombra), quella che apri si alza partendo un attimo dopo, e le passa sopra. Dura quanto un battito:
   cambiare file è il gesto più frequente, e non deve mai far aspettare. Lo ferma Impostazioni › Interfaccia › Animazioni. */
const LEV = { out: 120, wait: 30, drop: 9, rise: 11, small: 0.974 };
function levOut(p) {
  if (p.lev) p.lev();
  const from = p.shown, o = { from, ghost: null };
  if (from === p.vStatic) {   /* una pagina ferma lascia il posto a un'altra nello stesso contenitore: a calare è una sua copia */
    const g = from.cloneNode(true), top = p.scroll.scrollTop; g.classList.add('lev-ghost'); g.inert = true; g.setAttribute('aria-hidden', 'true');
    $$('[id]', g).forEach((n) => n.removeAttribute('id')); $$('.row, .drop-ok, .dlist', g).forEach((n) => n.classList.remove('row', 'drop-ok', 'dlist'));
    p.sheet.insertBefore(g, from); const sc = $('.scroll', g); if (sc) sc.scrollTop = top; o.ghost = g;
  }
  return o;
}
function levIn(p, o) {
  const to = p.shown, out = o.ghost || (o.from !== to ? o.from : null), fall = 'cubic-bezier(0.4, 0, 1, 1)';
  const end = () => {
    if (p.lev !== end) return; p.lev = null; delete p.el.dataset.lev; to.classList.remove('lev-in');
    to.getAnimations().forEach((n) => { if (n.id === 'lev') n.cancel(); });
    if (o.ghost) o.ghost.remove(); else if (out) { out.classList.remove('lev-out'); out.getAnimations().forEach((n) => { if (n.id === 'lev') n.cancel(); }); if (p.shown !== out) out.hidden = true; }
  };
  if (!out) { enter(to.firstElementChild || to, 6); return; }   /* niente da far calare (dal grafo alle impostazioni): entra e basta */
  p.lev = end; p.el.dataset.lev = ''; to.classList.add('lev-in');
  out.hidden = false; out.classList.add('lev-out');
  tween(out, [{ transform: 'none', opacity: 1, boxShadow: 'var(--shadow-sheet)' }, { opacity: 1, offset: 0.3 }, { transform: `translateY(${LEV.drop}px) scale(${LEV.small})`, opacity: 0, boxShadow: 'var(--shadow-raise)' }], LEV.out, fall, { fill: 'forwards', id: 'lev' });
  const rise = spring(to, 'snap', (v) => ({ transform: `translateY(${LEV.rise * (1 - v)}px) scale(${LEV.small + (1 - LEV.small) * v})`, opacity: o01(v * 2.2), ...(v === 0 ? { boxShadow: 'var(--shadow-raise)' } : v === 1 ? { boxShadow: 'var(--shadow-sheet)' } : {}) }), { delay: LEV.wait, fill: 'backwards', id: 'lev' });
  done(rise, end);
}

/* ——— dove può cadere un blocco preso dall'editor: su un altro pannello (se mostra una nota che l'editor conosce) ——— */
function syncDrop(p) {
  const n = N[p.active], ed = p.kind === 'static' && !p.view && n && n.ed && ED.NOTES[n.ed] ? n.ed : null;
  if (!p.drop) { p.drop = document.createElement('div'); p.drop.className = 'dlist pane-drop'; p.drop.innerHTML = '<i class="row drop-ok"></i>'; p.sheet.append(p.drop); }
  const t = p.drop.firstElementChild; p.drop.hidden = !ed; if (ed) { t.dataset.note = ed; t.dataset.say = `Lascia qui: va in fondo a «${n.t}»`; }
}

/* ——— la riga di stato: una sola, sotto i pannelli, e segue quello a fuoco ———
   Dove sei, se è salvato, quanto hai scritto, i tasti del momento. Ogni pannello tiene il suo stato (p.saved, p.say);
   qui si disegna quello del pannello a fuoco. È il #pane-status di panels/document.ts. */
const statusEl = $('#pane-status'), stCrumbs = $('.crumbs', statusEl), stSave = $('.status-save', statusEl), stWords = $('.status-words', statusEl), stHints = $('.status-hints', statusEl);
const liveWords = () => Number(($('#band-words').textContent.match(/\d+/) || [0])[0]);
function wordsText(p) {
  const n = N[p.active]; if (p.kind === 'ex') return exWords(p); if (p.kind === 'canvas') return cvWords(p); if (n.view === 'graph') return graphCount(); if (n.view === 'pdf') return pdfWords(p); if (n.view === 'docx') return docxWords(p); if (n.view === 'xlsx') return xlsxWords(p); if (n.view === 'svg') return svgWords(p); if (n.view) return n.info || '';
  const w = n.live ? liveWords() : n.w;
  return S.words === 1 ? `${(w * 6.1).toLocaleString('it-IT', { maximumFractionDigits: 0 })} caratteri` : S.words === 2 ? `${Math.max(1, Math.round(w / 200))} min di lettura` : `${w.toLocaleString('it-IT')} parole`;
}
function setWords(p, animate) { if (p !== FOCUS) return; const t = wordsText(p); stWords.hidden = !t; if (stWords.textContent === t) return; stWords.textContent = t; if (animate) enter(stWords, 6); }
function drawSaved() { const p = FOCUS, s = p.saved; stSave.hidden = !!N[p.active].view && !isOffice(p.active) && !isSvg(p.active) && !isCanvas(p.active); if (stSave.dataset.state === s) return; stSave.dataset.state = s; $('span', stSave).textContent = s === 'saving' ? 'Salvataggio…' : s === 'fail' ? 'Non salvato' : 'Salvato'; }
/* fail: il salvataggio non è riuscito (attivita.js: sfStart); finché non riesce, un salvataggio dell'editor non dice «Salvato» */
function setSaved(p, state) { if (state === 'done' && N[p.active] && N[p.active].saveFail) state = 'fail'; p.saved = state; p.head.toggleAttribute('data-dirty', state !== 'done'); p.head.toggleAttribute('data-fail', state === 'fail'); if (p === FOCUS) drawSaved(); }
function savedPulse(p) { setSaved(p, 'saving'); setTimeout(() => setSaved(p, 'done'), 320 * SLOW); }
const hintsOn = () => win.dataset.hints === 'on';
function hintsHTML(p) {
  const n = N[p.active];
  if (n.view === 'graph') return esc(p.say || '');
  if (n.view === 'pdf') return !hintsOn() ? '' : pdfMode(p) === 'modifica' ? '<kbd>P</kbd> penna · <kbd>E</kbd> gomma · <kbd>Maiusc</kbd> tiene dritto · <kbd>Ctrl E</kbd> torna a leggere' : '<kbd>Ctrl</kbd> + rotella ingrandisce · <kbd>Ctrl F</kbd> cerca · <kbd>Ctrl E</kbd> modifica';
  if (n.view === 'docx') return hintsOn() ? docxHints(p) : '';
  if (n.view === 'xlsx') return hintsOn() ? xlsxHints(p) : '';
  if (p.kind === 'ex') return hintsOn() ? exHints(p) : '';
  if (n.view === 'svg') return hintsOn() ? svgHints(p) : '';
  if (n.view === 'img') return hintsOn() ? imgHints(p) : '';
  if (p.kind === 'canvas') return hintsOn() ? cvHints(p) : '';
  if (n.view === 'web') return hintsOn() ? webHints(p) : '';
  if (n.view) return '';
  return !hintsOn() ? '' : p.kind === 'live' ? $('#hint').innerHTML : '<kbd>/</kbd> inserisce un blocco · <kbd>@</kbd> persone e date · <kbd>Ctrl O</kbd> cerca o esegue';
}
function setHints(p) { if (p === FOCUS) { stHints.innerHTML = hintsHTML(p); statusFit(); } }
/* Sotto al foglio non c'è più scritto dove sei, se è salvato e quanto hai scritto: il nome sta nell'intestazione del
   pannello, il resto nel suo menu. La riga resta per ciò che è soltanto suo, e solo quando serve:
   · «row»: una riga vera, se i suggerimenti di tasti sono accesi o c'è da uscire dalla concentrazione;
   · «float»: un cartellino posato sul fondo, per ciò che dura un momento (il nodo del grafo sotto il puntatore): non sposta niente;
   · «none»: niente, e il foglio arriva fino in fondo. */
function statusFit() { statusEl.dataset.fit = hintsOn() || !$('.status-focus-exit', statusEl).hidden ? 'row' : stHints.textContent.trim() ? 'float' : 'none'; }
new MutationObserver(() => { if (FOCUS) setHints(FOCUS); }).observe(win, { attributes: true, attributeFilter: ['data-hints'] });
/* ciò che la riga diceva, in una riga sola: va nel menu del pannello */
const statsText = (p) => { const n = N[p.active]; if (!n || n.view === 'empty') return ''; const w = wordsText(p), saved = !n.view || isOffice(p.active) || isSvg(p.active) || isCanvas(p.active) ? (p.saved === 'saving' ? 'Salvataggio…' : 'Salvato') : ''; return [w, saved].filter(Boolean).join(' · '); };
function drawStatus(animate) {
  const p = FOCUS; if (!p || !N[p.active]) return;
  const n = N[p.active], path = n.path || [];
  stCrumbs.innerHTML = path.map((d, i) => `<button type="button" data-crumb-dir="${esc(dirKey(path.slice(0, i + 1)))}" data-tip="Mostra «${esc(d)}» nell'albero">${i ? '' : ic('folder', 14)}<span>${esc(d)}</span></button><i>/</i>`).join('') + `<button type="button" class="cur" ${inTree(p.active) ? `data-crumb-note="${p.active}" data-tip="Mostra nell'albero"` : ''}>${n.view ? ic(n.ico, 14) : ''}<span>${esc(n.t)}</span></button>`;
  drawSaved(); stWords.textContent = ''; setWords(p, false); setHints(p);
  if (animate) fadeIn($('.cap-l', statusEl));
}
/* la didascalia di un pannello: la sua intestazione, e la riga di stato se è quello a fuoco */
function caption(p, animate) {
  p.saved = p.kind === 'live' && /Salvataggio/.test($('#band-save').textContent) ? 'saving' : 'done';
  drawHead(p);
  if (p === FOCUS) drawStatus(animate);
}

/* ——— il selettore della modalità ———
   Regola di tutta Fub: sta in alto a destra del pannello, sempre nello stesso posto, e chiuso è solo la sua figura;
   aperto dice i nomi. Senza la barra delle schede sta nell'intestazione, primo dei comandi del pannello: così il
   vassoio dell'editor ha tutta la sua larghezza. Le voci dipendono dall'editor (non tutti hanno la scrittura o il
   sorgente); il posto no. */
const MODES = {
  note: [['scrittura', 'pencil', 'Scrittura', 'Si scrive sulla pagina, coi blocchi', ''], ['sorgente', 'code', 'Sorgente', 'Il Markdown com\'è sul disco', ''], ['lettura', 'owl', 'Lettura', 'La nota com\'è, senza cursore', 'Ctrl E']],
  graph: [['esplora', 'owl', 'Esplora', 'Si guarda e si naviga: un clic apre la nota', ''], ['modifica', 'pencil', 'Modifica', 'Si dispongono i nodi, si regolano aspetto e forze', '']],
  pdf: [['visualizzazione', 'owl', 'Visualizzazione', 'Si legge, si cerca, si seleziona il testo', ''], ['modifica', 'pencil', 'Modifica', 'Compare l\'astuccio: penne, forme, note', 'Ctrl E']],
  docx: [['pagina', 'page', 'Pagina', 'Il documento sulle sue pagine, come andrà in stampa', ''], ['scrittura', 'pencil', 'Scrittura', 'Il documento veste il tema, senza carta', ''], ['lettura', 'owl', 'Lettura', 'Il documento com\'è, senza segni né cursore', '']],
  xlsx: [['modifica', 'pencil', 'Modifica', 'Si scrive nelle celle, si formatta, si calcola', ''], ['visualizzazione', 'owl', 'Visualizzazione', 'Si guarda, si seleziona, si copia: niente cambia', '']],
  svg: [['visualizzazione', 'owl', 'Visualizzazione', 'Si guarda: si sposta e si ingrandisce, niente cambia', ''], ['modifica', 'pencil', 'Modifica', 'Compare l\'astuccio: si sceglie, si disegna, si ritocca', 'Ctrl E'], ['sorgente', 'code', 'Sorgente', 'Il testo del file: ciò che scrivi cambia il disegno', '']],
  base: [['lettura', 'table', 'Tabella', 'La Base com\'è: si ordina, si cerca, le celle semplici si scrivono', ''], ['sorgente', 'code', 'Sorgente', 'Il testo del file: ciò che scrivi cambia la Base', '']],   /* v24: un .base non è Markdown, quindi niente Scrittura */
  canvas: [['modifica', 'pencil', 'Modifica', 'Si spostano, si collegano e si scrivono le schede', ''], ['sorgente', 'code', 'Sorgente', 'Il file com\'è: JSON Canvas', 'Ctrl E']],   /* v25: una Lavagna */
  js: [['lettura', 'code', 'Script', 'Che cosa fa, chi lo usa, e il pulsante per eseguirlo', ''], ['sorgente', 'pencil', 'Sorgente', 'Il testo del file: ciò che scrivi cambia lo script', '']],   /* v25: uno script .js */
  ex: [['visualizzazione', 'owl', 'Visualizzazione', 'Si guarda: si sposta e si ingrandisce, i collegamenti si aprono', ''], ['modifica', 'pencil', 'Modifica', 'Compare l\'astuccio di Excalidraw: si sceglie, si disegna, si scrive', 'Ctrl E'], ['sorgente', 'code', 'Sorgente', 'Il file com\'è: i testi in chiaro e la scena compressa', '']],
};
const modeOf = (p) => p.view || p.kind === 'mirror' ? 'lettura' : p.kind === 'live' ? win.dataset.mode : p.kind === 'graph' ? G.mode : p.kind === 'pdf' ? pdfMode(p) : p.kind === 'docx' ? docxMode(p) : p.kind === 'xlsx' ? xlsxMode(p) : p.kind === 'svg' ? svgModeOf(p) : p.kind === 'ex' ? exModeOf(p) : p.kind === 'canvas' ? cvModeOf(p) : p.winB.dataset.mode || MODE[p.active] || 'scrittura';   /* due pannelli sulla stessa nota possono stare in modi diversi (Affianca la Lettura) */
const modesOf = (p) => p.kind === 'static' && N[p.active] && N[p.active].noModes ? null : p.kind === 'static' && N[p.active] && N[p.active].base ? MODES.base : p.kind === 'static' && N[p.active] && N[p.active].js ? MODES.js : p.kind === 'pdf' ? MODES.pdf : p.kind === 'graph' ? MODES.graph : p.kind === 'docx' ? MODES.docx : p.kind === 'xlsx' ? MODES.xlsx : p.kind === 'svg' ? MODES.svg : p.kind === 'ex' ? MODES.ex : p.kind === 'canvas' ? MODES.canvas : p.kind === 'settings' || p.kind === 'desk' || p.kind === 'empty' || p.kind === 'img' || p.kind === 'web' ? null : MODES.note;
const barScroll = (p) => scrollOf(p) || (p.kind === 'pdf' ? pdfScroller(p) : p.kind === 'docx' ? docxScroller(p) : p.kind === 'xlsx' ? xlsxScroller(p) : p.kind === 'settings' && settingsRoot ? $('.set-body', settingsRoot) : p.kind === 'desk' || p.kind === 'empty' ? $('.d-scroll', p.vHost) : p.kind === 'svg' ? svgScroller(p) : p.kind === 'ex' ? exScroller(p) : p.kind === 'canvas' ? cvScroller(p) : p.kind === 'web' && p.web ? p.web.stage : null);
function drawMode(p) {
  for (const q of PANES) if (q.ct) ctSync(q);   /* v44: la barra di ricerca segue nota, vista e modalità (cerca-nota.js) */
  const b = p.modeBtn, list = modesOf(p);
  p.bar.bind(barScroll(p)); syncDrop(p);
  b.hidden = !list; if (!list) return;
  const cur = modeOf(p), m = list.find((x) => x[0] === cur) || list[0];
  if (b.dataset.mode !== m[0]) { const first = !b.dataset.mode; b.dataset.mode = m[0]; b.innerHTML = ic(m[1]); if (b.isConnected && !first) tween($('.ico', b), [{ opacity: 0, transform: 'scale(0.7)' }, { opacity: 1, transform: 'none' }], 140); }
  b.dataset.tip = p.view ? 'Una versione di prima: sola lettura' : p.kind === 'mirror' ? 'Seconda vista della nota: sola lettura' : `Modalità: ${m[2]}${m[4] ? '|' + m[4] : ''}`;
  b.setAttribute('aria-label', `Modalità: ${m[2]}. Cambia modalità`); b.disabled = !!p.view;
}
function modeMenu(p, kb) {
  const list = modesOf(p); if (!list) return;
  const only = p.kind === 'mirror';
  openMenu(p.modeBtn, () => [{ h: 'Modalità' }, ...list.map(([id, i, t, d, k]) => ({ t, d, i, hint: k, check: modeOf(p) === id, off: only && id !== 'lettura', run: () => setMode(p, id) })), ...(only ? [{ note: 'Questa è la seconda vista della stessa nota: nel simulatore si scrive nell\'altra, e qui si vede cambiare.' }] : [])], { keyboard: kb, label: 'Modalità' });
}
function setMode(p, m) {
  if (p.kind === 'live') edMode(m);
  else if (p.kind === 'static') { MODE[p.active] = m; setStaticMode(p, m); }
  else if (p.kind === 'graph') graphMode(m);
  else if (p.kind === 'pdf') { pdfMode(p, m); setHints(p); }
  else if (p.kind === 'docx') docxMode(p, m);
  else if (p.kind === 'xlsx') { xlsxMode(p, m); setHints(p); }
  else if (p.kind === 'svg') { MODE[p.active] = m; svgMode(p, m); setHints(p); }
  else if (p.kind === 'ex') { MODE[p.active] = m; exMode(p, m); setHints(p); }
  else if (p.kind === 'canvas') { MODE[p.active] = m; cvMode(p, m); setHints(p); }
  drawMode(p);
}

/* ——— la Struttura segue la lettura: il titolo in cui sei si accende mentre scorri, e un clic porta al punto ——— */
const heads = (p = FOCUS) => { const sc = scrollOf(p); return sc ? $$('.blocks > .blk[data-t="h2"], .blocks > .blk[data-t="h3"]', sc).filter((b) => b.textContent.trim() && !b.closest('.is-out')) : []; };
let spyRaf = 0;
const askSpy = () => { if (!spyRaf) spyRaf = requestAnimationFrame(spy); };
function spy() {
  spyRaf = 0; const p = FOCUS, sc = scrollOf(p); if (!sc) return;
  const top = sc.getBoundingClientRect().top + 96, h = heads(p); let cur = null;
  h.forEach((b, i) => { if (b.getBoundingClientRect().top <= top) cur = i; });
  if (cur === p.cur) return; p.cur = cur;
  $$('[data-go-h]', stackEl).forEach((r) => { if (Number(r.dataset.goH) === cur) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current'); });
  placeOutline(true);
}
scrollA.addEventListener('scroll', () => { if (FOCUS && FOCUS.kind === 'live') askSpy(); }, { passive: true });
function goHeading(i) {
  const sc = scrollOf(FOCUS); if (!sc) return;
  if (i < 0) { sc.scrollTo({ top: 0, behavior: reduced() ? 'auto' : 'smooth' }); return; }
  const b = heads()[i]; if (!b) return;
  sc.scrollTo({ top: sc.scrollTop + b.getBoundingClientRect().top - sc.getBoundingClientRect().top - 20, behavior: reduced() ? 'auto' : 'smooth' });
  b.classList.remove('fub-flash'); void b.offsetWidth; b.classList.add('fub-flash'); setTimeout(() => b.classList.remove('fub-flash'), 1200);
}
