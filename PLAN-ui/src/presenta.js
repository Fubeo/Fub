/* ——— v45: presenta come slide. F5 nelle note (la viva, quelle ferme, la seconda vista): la nota a tutta finestra, una
   slide alla volta, con la vista del relatore, tutte le slide in griglia, lo schermo nero e il tempo ———
   Le differenze dall'app, ognuna col suo perché:
   · Dove sta nell'app. ui/slides.ts (splitRenderedSlides, mountSlideDeck), gli stili in theme/scrittoio/skin/media.css
     dalla riga 1042 (.slide-deck, .slide, .slide-controls), la voce «Presenta come slide» nel menu ⋯ del foglio
     (panels/document.ts:1511, pane.slides) e l'avviso «Presentazione non disponibile: {reason}»
     (state/document-controller.ts:4261, document.slides_unavailable). Qui le parole nuove sono chiavi i18n nuove.
   · Dove finisce una slide. L'app divide solo alle righe --- di primo livello; senza righe fa una slide sola, con tutta
     la nota dentro. Qui c'è l'impostazione «Dove finisce una slide» (Impostazioni › Editor › Presentazioni):
     Automatica (le righe --- se ci sono, se no i titoli), Alle righe ---, Ai titoli. Così una nota scritta come
     documento, con i titoli e senza righe, si presenta senza toccarla. Se divide ai titoli e la nota non comincia con
     un titolo, la prima slide prende il nome della nota: è la copertina.
   · La tela. L'app mette ogni slide in una colonna che scorre (.slide: larga al massimo 60rem, testo 23px). Qui ogni
     slide è una tela di 960×540 (16:9) ingrandita per riempire lo spazio, con lo stesso testo a 23 px e gli stessi
     titoli in em di .slide: la slide è uguale in finestra, a schermo intero e sul proiettore. Se non ci sta, il testo
     si stringe fino al 60 %; oltre, la slide scorre con la rotella e la vista del relatore lo dice.
   · I pezzi. Le slide sono copie dei blocchi della nota resa, come l'app riusa la resa del documento: fogli, grafici,
     lavagne, diagrammi e formule restano come nella nota, ma non si toccano (un clic manda avanti). Gli id dentro le
     copie cambiano, così i disegni SVG che si riferiscono a sé stessi (gradienti, frecce) restano giusti.
   · I colori sono quelli della nota nell'editor (--ink, --sheet di .win, gli stessi di --doc-fg e --doc-bg dell'app):
     la carta del documento, non un bianco fisso, come dice slides.ts. Chiaro e scuro seguono la nota.
   · Le note del relatore: i paragrafi dopo «note:», come in Advanced Slides di Obsidian e in reveal.js. Nell'app non
     ci sono: quel testo finirebbe sulla slide.
   · La fine. L'app gira in tondo (dopo l'ultima la prima). Qui c'è la schermata «Fine della presentazione», come in
     PowerPoint e Keynote: chi presenta non riparte per sbaglio dalla prima davanti alla sala. Girare in tondo è
     l'impostazione «Ricomincia dopo l'ultima».
   · Niente #slide=N nell'indirizzo: la cornice non ne ha uno. Per ripartire da un punto c'è Maiusc F5, «Presenta da
     questa slide», che parte da dove sei nella nota (anche in Sorgente).
   · Lo schermo. L'app copre la finestra (position: fixed), senza schermo intero vero; qui copre la finestra finta. Nel
     piano: schermo intero di Tauri all'apertura, e all'uscita la finestra torna com'era. Con due schermi la sala va sul
     secondo e la vista del relatore resta sul primo (una seconda finestra Tauri): qui c'è uno schermo solo, e S passa
     da una vista all'altra.
   · I tasti. L'app ha frecce, Inizio, Fine, Pag ↑, Pag ↓ ed Esc. Qui anche Spazio, Invio, Backspace, N e P, il numero
     della slide e Invio, G (tutte le slide), S (relatore), B e W (schermo nero e bianco, anche . e ,), T (tempo), ?
     (l'elenco). F5 e Maiusc F5 aprono: proposta, perché nell'app la presentazione si apre solo dal menu ⋯; F5 nel
     foglio di calcolo è «Vai a» e lì resta.
   · Il conto. L'app scrive «3 / 12» sopra la slide (.slide-status). Qui il conto sta nella barra che sparisce e nella
     vista del relatore: sul proiettore la sala vede solo la slide.
   · La vista del relatore, la griglia, lo schermo nero o bianco, il tempo, la barra che sparisce e la barra di
     avanzamento sono proposte del piano: nell'app non ci sono.
   · La nota viva ha il suo menu ⋯ nell'editor (editor-artifact.html), che qui non si tocca: si presenta con F5, dalla
     palette o dal menu del riquadro. */

let PR = null, prSeq = 0;
const PR_W = 960, PR_H = 540, PR_MIN = 0.6;
const prMem = { view: 'sala', note: 17 };   /* per la sessione: la vista e la grandezza delle note restano da una volta all'altra */
const PR_WHAT = { pdf: 'un PDF', img: "un'immagine", docx: 'un documento', xlsx: 'un foglio di calcolo', svg: 'un disegno', canvas: 'una lavagna', graph: 'il grafo dei collegamenti', ex: 'un disegno di Excalidraw' };
const PR_ARIA = { '←': 'ArrowLeft', '→': 'ArrowRight', Esc: 'Escape', '?': 'Shift+?' };
const PR_XL = 'http://www.w3.org/1999/xlink';

/* perché non si può presentare ciò che c'è nel riquadro: '' se si può. Una frase minuscola, dopo «Presentazione non disponibile: » */
function prWhy(p = FOCUS) {
  const id = p && p.active, n = id && N[id];
  if (!n) return 'apri una nota per presentarla.';
  if (p.view) return 'stai guardando una versione di prima: chiudila e presenta la nota.';
  const k = p.kind;
  if (k === 'settings' || k === 'desk' || k === 'empty') return 'apri una nota per presentarla.';
  if (PR_WHAT[k]) return `le slide si fanno dalle note, e questo è ${PR_WHAT[k]}.`;
  if (n.base) return 'una base è una tabella, non una nota con slide.';
  if (n.js) return 'uno script non ha slide.';
  if (isDirPage(id)) return 'una cartella non ha slide: apri una delle sue note.';
  if (n.ob && obIndex(id)?.data?.['kanban-plugin']) return 'una bacheca ha colonne, non slide.';
  if (k !== 'live' && k !== 'static' && k !== 'mirror') return 'apri una nota per presentarla.';
  return '';
}

/* i blocchi della nota come si vedono: la viva dall'editor, le ferme dalla pagina nel riquadro (così «da questa slide»
   ritrova i blocchi che hai davanti), o rese da capo se la pagina non c'è */
function prSource(p) {
  const id = p.active;
  if (p.kind === 'live' || p.kind === 'mirror') return { id, title: ($('#ptitle')?.textContent || N[id].t).trim(), blocks: $$('#blocks > .blk') };
  let host = $('.page:not(.is-out) .blocks', p.scroll);
  if (!host) { const t = document.createElement('template'); t.innerHTML = staticPage(id); host = t.content.querySelector('.blocks'); }
  return { id, title: N[id].t, blocks: host ? [...host.children].filter((b) => b.classList.contains('blk')) : [] };
}

const prEmpty = (b) => b.dataset.t === 'p' && !b.textContent.trim() && !b.querySelector('img, svg, canvas, video, audio, iframe');
const prIsHr = (b) => b.dataset.t === 'hr' || b.classList.contains('ob-hr');
const prIsHead = (b) => b.dataset.t === 'h2' || b.dataset.t === 'h3';
/* un titolo di primo livello (# nel file): nella nota è un h2 come ##, nella slide è più grande */
const prIsH1 = (id, b) => { if (!N[id].ob || b.dataset.obLine == null) return false; const l = obIndex(id)?.L?.[+b.dataset.obLine]; return /^#\s/.test(String(l || '')); };
const prText = (b) => (b.dataset.obH || b.textContent || '').replace(/\s+/g, ' ').trim();

/* la nota in slide: i gruppi di blocchi, le note del relatore, e per ogni blocco della nota la slide dove sta */
function prSplit(src, mode) {
  const all = src.blocks, has = (f) => all.some(f);
  const by = mode === 'rule' ? 'hr' : mode === 'heading' ? 'h' : has(prIsHr) ? 'hr' : has((b) => b.dataset.t === 'h2') ? 'h' : 'one';
  const groups = [[]], at = new Map();
  for (const b of all) {
    if (prIsHr(b)) { if (by === 'hr') groups.push([]); at.set(b, groups.length - 1); continue; }
    if (by === 'h' && b.dataset.t === 'h2' && groups.at(-1).some((x) => !prEmpty(x))) groups.push([]);
    at.set(b, groups.length - 1);
    if (!prEmpty(b)) groups.at(-1).push(b);
  }
  /* i gruppi vuoti cadono; un blocco di un gruppo caduto va alla slide dopo */
  const keep = [], gi = [];
  groups.forEach((g, k) => { gi[k] = keep.length; if (g.length) keep.push(g); });
  const of = new Map(); for (const [b, k] of at) of.set(b, Math.min(gi[k], Math.max(0, keep.length - 1)));
  const slides = keep.map((g, k) => {
    const cut = g.findIndex((b) => b.dataset.t === 'p' && /^\s*note:/i.test(b.textContent));
    const body = cut < 0 ? g : g.slice(0, cut), rest = cut < 0 ? [] : g.slice(cut);
    const notes = rest.map((b, j) => {
      const bc = $('.bc', b) || b; let h = bc.innerHTML;
      if (j === 0) h = h.replace(/^\s*note:\s*(<br\s*\/?>)?/i, '');
      if (b.dataset.t === 'li') h = `• ${h}`;
      return h.trim();
    }).filter(Boolean);
    const items = body.map((el) => ({ el, h1: prIsH1(src.id, el) }));
    if (k === 0 && by !== 'hr' && !(body[0] && body[0].dataset.t === 'h2')) items.unshift({ synth: src.title, h1: true });
    const head = items.find((x) => x.synth || prIsHead(x.el));
    const title = head ? (head.synth || prText(head.el)) : (prText(body[0] || g[0]).slice(0, 40) || `Slide ${k + 1}`);
    const kinds = items.map((x) => x.synth ? 'h2' : x.el.dataset.t), len = items.reduce((s, x) => s + (x.synth || x.el.textContent).trim().length, 0);
    const big = kinds.every((t) => t === 'h2' || t === 'h3' || t === 'p') && (kinds[0] === 'h2' || kinds[0] === 'h3') && len < 280 && (k === 0 ? items.length <= 4 : items.length <= 2);
    return { items, notes, title, kind: big ? 'title' : 'content', first: body[0] || g[0] };
  });
  return { slides, of, by };
}

/* gli id dentro una copia: nuovi, e ogni riferimento che puntava a uno di loro segue (url(#…), href, aria, for, <style>);
   quelli che puntano fuori, come le icone #i-…, restano */
function prIds(c) {
  const pre = `pr${++prSeq}-`, map = new Map();
  for (const e of [c, ...c.querySelectorAll('[id]')]) if (e.id) { map.set(e.id, pre + e.id); e.id = pre + e.id; }
  if (!map.size) return c;
  const url = (s) => s.replace(/url\(\s*(['"]?)#([^'")\s]+)\1\s*\)/g, (m, q, id) => map.has(id) ? `url(#${map.get(id)})` : m);
  for (const e of [c, ...c.querySelectorAll('*')]) {
    for (const a of ['fill', 'stroke', 'clip-path', 'mask', 'filter', 'marker-start', 'marker-mid', 'marker-end', 'style']) { const v = e.getAttribute(a); if (v && v.includes('url(')) e.setAttribute(a, url(v)); }
    for (const a of ['aria-labelledby', 'aria-describedby', 'aria-controls', 'aria-owns', 'aria-activedescendant', 'for']) { const v = e.getAttribute(a); if (v) e.setAttribute(a, v.split(/\s+/).map((x) => map.get(x) || x).join(' ')); }
    const h = e.getAttribute('href'); if (h && h[0] === '#' && map.has(h.slice(1))) e.setAttribute('href', `#${map.get(h.slice(1))}`);
    const x = e.getAttributeNS(PR_XL, 'href'); if (x && x[0] === '#' && map.has(x.slice(1))) e.setAttributeNS(PR_XL, 'xlink:href', `#${map.get(x.slice(1))}`);
    if (e.localName === 'style') e.textContent = e.textContent.replace(/#([\w-]+)/g, (m, id) => map.has(id) ? `#${map.get(id)}` : m);
  }
  return c;
}

/* un blocco della nota copiato per la slide: niente da scrivere, niente da raggiungere col Tab, niente segni
   dell'editor (selezione, commenti, lampi), i disegni su canvas ricopiati */
function prClone(b) {
  const c = b.cloneNode(true);
  delete c.dataset.id;
  for (const e of [c, ...c.querySelectorAll('*')]) {
    e.classList.remove('sel', 'cur', 'fub-flash', 'lifted', 'landing');
    if (e.hasAttribute('contenteditable')) e.removeAttribute('contenteditable');
    for (const a of ['role', 'aria-multiline', 'data-ph']) if (e.classList.contains('bc')) e.removeAttribute(a);
    if (e.matches('a[href], button, input, select, textarea, summary, audio, video, iframe, [tabindex]')) e.tabIndex = -1;
  }
  c.style.removeProperty('transform');
  for (const m of c.querySelectorAll('mark.cmt')) m.replaceWith(...m.childNodes);   /* i commenti restano nella nota */
  if (c.dataset.t === 'table') prTable(c);
  const from = b.querySelectorAll('canvas');
  c.querySelectorAll('canvas').forEach((cv, i) => { try { cv.getContext('2d').drawImage(from[i], 0, 0); } catch { /* un canvas vuoto o d'altri resta com'è */ } });
  return prIds(c);
}

/* la tabella dell'editor (lettere, numeri, maniglie, celle) diventa una tabella da leggere, come <table> nella slide
   dell'app: la riga d'intestazione in testa, i numeri a destra; la stessa forma delle tabelle di Obsidian */
function prTable(c) {
  const g = c.querySelector('table.gr'); if (!g) return;
  const rows = [...g.rows].map((r) => [...r.cells].map((td) => ({ h: (td.querySelector('.cc') || td).innerHTML, right: td.classList.contains('al-r'), hd: td.classList.contains('hd') })));
  if (!rows.length) return;
  const n = Math.max(...rows.map((r) => r.length)), head = rows[0].every((x) => x.hd) ? rows.shift() : null;
  const cell = (x, role) => `<span role="${role}"${x.right ? ' class="pr-r"' : ''}>${x.h}</span>`;
  const grid = document.createElement('div');
  grid.className = 'ob-grid'; grid.setAttribute('role', 'table'); grid.style.setProperty('--cols', n);
  grid.innerHTML = (head ? `<div class="ob-gh" role="row">${head.map((x) => cell(x, 'columnheader')).join('')}</div>` : '')
    + rows.map((r) => `<div class="ob-gr" role="row">${r.map((x) => cell(x, 'cell')).join('')}</div>`).join('');
  c.classList.add('ob-tbl'); c.replaceChildren(grid);
}

function prSlideEl(sl, k) {
  const s = document.createElement('section');
  s.className = 'pr-slide'; s.dataset.kind = sl.kind; s.dataset.i = k;
  s.innerHTML = '<div class="pr-in"><div class="pr-box"><div class="pr-fit"><div class="blocks"></div></div></div></div>';
  const host = $('.blocks', s);
  for (const x of sl.items) {
    let c;
    if (x.synth) { c = document.createElement('div'); c.className = 'blk'; c.dataset.t = 'h2'; c.dataset.prSynth = ''; c.innerHTML = `<div class="bc">${esc(x.synth)}</div>`; }
    else c = prClone(x.el);
    if (x.h1) c.dataset.prH1 = '';
    host.append(c);
  }
  return s;
}
function prEndEl(n) {
  const s = document.createElement('section');
  s.className = 'pr-slide'; s.dataset.kind = 'end'; s.dataset.i = n;
  s.innerHTML = '<div class="pr-in"><div class="pr-end"><p class="pr-end-t">Fine della presentazione</p>'
    + '<p class="pr-end-d"><kbd>→</kbd> o <kbd>Esc</kbd> per uscire · <kbd>←</kbd> per tornare</p></div></div>';
  return s;
}

/* il testo si stringe finché ci sta (fino al 60 %): la larghezza cresce quanto si stringe, così le righe restano lunghe
   uguali; la scatola prende l'altezza vera, e una slide che non ci sta nemmeno così scorre */
function prFit(s) {
  if (s.dataset.kind === 'end') return 1;
  const inn = $('.pr-in', s), fit = $('.pr-fit', s), H = inn.clientHeight;
  delete s.dataset.long;
  const h = (f) => { s.style.setProperty('--fit', f); return fit.offsetHeight * f; };
  let f = 1;
  if (h(1) > H + 0.5) {
    let lo = PR_MIN, hi = 1;
    if (h(lo) > H + 0.5) { f = lo; s.dataset.long = ''; }
    else { for (let k = 0; k < 6; k++) { const m = (lo + hi) / 2; if (h(m) > H + 0.5) hi = m; else lo = m; } f = lo; }
  }
  s.style.setProperty('--fit', f.toFixed(3));
  s.style.setProperty('--fh', `${Math.ceil(fit.offsetHeight * f)}px`);
  return f;
}
function prFitAll(P) {
  P.tpl.forEach((s, k) => { const f = prFit(s); if (P.slides[k]) { P.slides[k].fit = f; P.slides[k].long = s.dataset.long !== undefined; } });
}

/* una copia della slide k da mostrare: ogni copia ha i suoi id */
const prCopy = (P, k) => prIds(P.tpl[k].cloneNode(true));

/* dove sta la tela nello spazio che ha: tutta dentro, al centro */
function prPlace(st) {
  const W = st.clientWidth, H = st.clientHeight; if (!W || !H) return;
  const k = Math.min(W / PR_W, H / PR_H);
  st.style.setProperty('--k', k.toFixed(4));
  st.style.setProperty('--x', `${((W - PR_W * k) / 2).toFixed(1)}px`);
  /* la slide di ora sta in alto, sotto la sua etichetta come quella dopo; in sala è nel mezzo */
  st.style.setProperty('--y', `${st.dataset.st === 'ora' ? 0 : ((H - PR_H * k) / 2).toFixed(1)}px`);
}

/* la slide k entra nel palco: la vecchia esce col passaggio scelto */
function prFrame(P, st, k, dir, anim = true) {
  for (const o of st.querySelectorAll(':scope > .pr-frame[data-out]')) o.remove();
  const old = [...st.querySelectorAll(':scope > .pr-frame')];
  const f = document.createElement('div'); f.className = 'pr-frame';
  if (k != null && k >= 0) f.append(prCopy(P, k));
  st.append(f);
  const t = anim && old.length ? P.trans : 'none', dx = 40 * (dir || 1);
  for (const o of old) {
    o.dataset.out = '';
    const a = t === 'none' ? null : tween(o, t === 'slide' ? [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-dx}px)` }] : [{ opacity: 1 }, { opacity: 0 }], 160, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' });
    done(a, () => o.remove());
  }
  if (t !== 'none') tween(f, t === 'slide' ? [{ opacity: 0, transform: `translateX(${dx}px)` }, { opacity: 1, transform: 'none' }] : [{ opacity: 0 }, { opacity: 1 }], 220, 'cubic-bezier(0.2,0.8,0.2,1)', { delay: 60, fill: 'backwards' });
  return f;
}
const prCur = (P) => $('.pr-frame:not([data-out]) .pr-in', P.sala);

const prGb = (k, icon, label, key = '', o = {}) => `<button type="button" class="gb" data-pr="${k}" aria-label="${esc(label)}"`
  + `${key ? ` aria-keyshortcuts="${PR_ARIA[key] || key}"` : ''}${o.pressed != null ? ` aria-pressed="${o.pressed}"` : ''}`
  + ` data-tip="${esc(o.tip || label)}${key ? `|${key}` : ''}">${ic(icon)}${o.after || ''}</button>`;
const PR_KEYS = [
  ['Avanti', ['→', '↓', 'Spazio', 'Pag ↓', 'N']], ['Indietro', ['←', '↑', 'Backspace', 'Pag ↑', 'P']], ['La prima e l\'ultima', ['Inizio', 'Fine']],
  ['Vai a una slide', ['il numero', 'Invio']], ['Tutte le slide', ['G']], ['Vista del relatore', ['S']], ['Schermo nero', ['B', '.']], ['Schermo bianco', ['W', ',']],
  ['Ferma o riparti il tempo', ['T']], ['Questo elenco', ['?']], ['Esci', ['Esc']],
];

function prOpen(o = {}) {
  if (PR) return;
  const p = FOCUS, why = prWhy(p);
  if (why) { toast(`Presentazione non disponibile: ${esc(why)}`); return; }
  const src = prSource(p), cut = prSplit(src, setGet('editor.slides.split'));
  if (!cut.slides.length) { toast('Presentazione non disponibile: la nota è vuota.'); return; }
  closeMenu(); hideTip();
  if (typeof IMV_LB !== 'undefined' && IMV_LB) imgLbClose(true);
  if (typeof AV_FS !== 'undefined' && AV_FS) avFsExit(true);
  if (palOpen) closePalette();
  const start = o.from === 'here' ? prHereIdx(p, src, cut) : 0;
  const sel = getSelection(), P = {
    p, src, cut, slides: cut.slides, n: cut.slides.length, by: cut.by, i: -1, prev: document.activeElement, range: sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null,
    loop: !!setGet('editor.slides.loop'), trans: reduced() ? 'none' : setGet('editor.slides.transition'), view: prMem.view, grid: false, blank: '', num: '', t0: Date.now(), run: 0, paused: false, fix: null, offs: [],
  };
  const el = P.el = document.createElement('div');
  el.className = 'pr-deck'; el.tabIndex = -1; el.dataset.view = P.view;
  el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', `Presentazione: ${src.title}`);
  el.innerHTML = '<div class="pr-sala"><div class="pr-stage win pr-win" data-st="sala"></div></div>'
    + '<div class="pr-rel" hidden><div class="pr-rhead"><span class="pr-rpos"></span><span class="grow"></span>'
    + `<span class="pr-clock" title="Ora"></span><span class="pr-rtime"><span class="pr-rt" aria-label="Tempo passato"></span>${prGb('tpause', 'pause', 'Ferma il tempo', 'T')}${prGb('treset', 'replay', 'Ricomincia il tempo da zero')}</span></div>`
    + '<div class="pr-rbody"><div class="pr-now"><div class="pr-cardh">Ora</div><div class="pr-card"><div class="pr-stage win pr-win" data-st="ora"></div></div>'
    + `<p class="pr-longw" hidden>${ic('warn', 14)}<span>Questa slide è più lunga dello schermo: in sala scorre con la rotella.</span></p></div>`
    + '<div class="pr-side"><div class="pr-next"><div class="pr-cardh">Dopo</div><div class="pr-card" inert aria-hidden="true"><div class="pr-stage win pr-win" data-st="dopo"></div><p class="pr-last" hidden>È l\'ultima slide.</p></div></div>'
    + `<section class="pr-notes" aria-label="Note del relatore"><div class="pr-cardh"><span>Note del relatore</span><span class="grow"></span>${prGb('nsmall', 'minus', 'Note più piccole')}${prGb('nbig', 'plus', 'Note più grandi')}</div><div class="pr-ntext" tabindex="0"></div></section></div></div></div>`
    + `<div class="pr-grid" hidden><div class="pr-gh"><b class="pr-gt">Tutte le slide</b><span class="pr-ghint">Frecce per scegliere, Invio per aprire</span><span class="grow"></span>${prGb('gclose', 'close', 'Torna alla slide', 'Esc')}</div><div class="pr-gl" role="list"></div></div>`
    + `<div class="pr-bar" role="toolbar" aria-label="Presentazione">${prGb('prev', 'caret-left', 'Slide precedente', '←')}<span class="pr-n" aria-hidden="true"></span>${prGb('next', 'caret-right', 'Slide successiva', '→')}`
    + `<i class="gsep"></i>${prGb('grid', 'grid', 'Tutte le slide', 'G')}${prGb('rel', 'split', 'Vista del relatore', 'S', { pressed: P.view === 'relatore' })}${prGb('keys', 'keyboard', 'Tasti', '?')}`
    + `<i class="gsep"></i>${prGb('timer', 'clock', 'Ferma il tempo', 'T', { after: '<span class="pr-t">0:00</span>' })}<i class="gsep"></i>${prGb('close', 'close', 'Esci dalla presentazione', 'Esc', { tip: 'Esci' })}</div>`
    + '<div class="pr-prog" aria-hidden="true"><i></i></div>'
    + '<div class="pr-chip" role="status" hidden></div>'
    + `<div class="pr-keys" role="dialog" aria-label="Tasti della presentazione" tabindex="-1" hidden><div class="pr-kh"><b>Tasti della presentazione</b><span class="grow"></span>${prGb('kclose', 'close', 'Chiudi', 'Esc')}</div>`
    + `<dl class="pr-kl">${PR_KEYS.map(([t, ks]) => `<div><dt>${esc(t)}</dt><dd>${ks.map((k) => k === 'il numero' ? '<span>il numero, poi</span>' : `<kbd>${esc(k)}</kbd>`).join('')}</dd></div>`).join('')}</dl></div>`
    + '<div class="pr-blank" hidden></div>'
    + '<div class="pr-sr" role="status" aria-live="polite"></div>'
    + '<div class="pr-measure win pr-win" aria-hidden="true"></div>';
  P.sala = $('[data-st="sala"]', el); P.ora = $('[data-st="ora"]', el); P.dopo = $('[data-st="dopo"]', el);
  P.bar = $('.pr-bar', el); P.relEl = $('.pr-rel', el); P.gridEl = $('.pr-grid', el); P.keysEl = $('.pr-keys', el); P.chip = $('.pr-chip', el); P.blankEl = $('.pr-blank', el); P.sr = $('.pr-sr', el);
  $('.pr-prog', el).hidden = !setGet('editor.slides.progress');
  app.append(el); app.dataset.pr = ''; PR = P;
  prLight(win.dataset.light);
  /* le slide, misurate una volta nella tela nascosta */
  const meas = $('.pr-measure', el);
  P.tpl = P.slides.map((sl, k) => prSlideEl(sl, k));
  if (!P.loop) P.tpl.push(prEndEl(P.n));
  meas.append(...P.tpl); prFitAll(P);
  document.fonts?.ready?.then(() => { if (PR === P) { prFitAll(P); prRepaint(P); } });
  /* i palchi si adattano allo spazio che hanno */
  P.ro = new ResizeObserver((es) => { for (const e of es) { if (e.target.classList.contains('pr-gl')) prThumbK(P); else prPlace(e.target); } });
  for (const st of [P.sala, P.ora, P.dopo]) { prPlace(st); P.ro.observe(st); }
  prWire(P);
  prView(P.view, true);
  prShow(start, 0, false);
  P.tick = setInterval(prTick, 1000); prTick();
  tween(el, [{ opacity: 0 }, { opacity: 1 }], 200);
  el.focus({ preventScroll: true });
  prWake(3000);
  /* «Alle righe ---» su una nota che non ne ha: una slide sola, e la persona sa perché e dove si cambia */
  if (P.by === 'hr' && !src.blocks.some(prIsHr)) { prChip('La nota non ha righe <b>---</b>: è tutta in una slide. Si cambia in Impostazioni › Presentazioni.'); P.chipT = setTimeout(() => { if (PR === P && !P.num) prChip(''); }, 6000); }
  return P;
}

/* tutto ciò che si ascolta: tolto alla chiusura */
function prWire(P) {
  const el = P.el, on = (t, ev, fn, o) => { t.addEventListener(ev, fn, o); P.offs.push(() => t.removeEventListener(ev, fn, o)); };
  on(el, 'click', (e) => {
    const b = e.target.closest('button[data-pr]');   /* solo i bottoni: anche #app porta data-pr mentre si presenta */
    if (b && el.contains(b)) {
      const k = b.dataset.pr;
      if (k === 'prev') prStep(-1); else if (k === 'next') prStep(1); else if (k === 'grid') prGrid(!P.grid); else if (k === 'rel') prView(P.view === 'relatore' ? 'sala' : 'relatore');
      else if (k === 'keys') prKeys(P.keysEl.hidden); else if (k === 'kclose') prKeys(false); else if (k === 'timer' || k === 'tpause') prPause();
      else if (k === 'treset') { P.t0 = Date.now(); P.run = 0; prTick(); } else if (k === 'gclose') prGrid(false); else if (k === 'close') prClose();
      else if (k === 'nsmall' || k === 'nbig') { prMem.note = clamp(prMem.note + (k === 'nbig' ? 2 : -2), 13, 29); prNotesSize(P); }
      return;
    }
    const th = e.target.closest('.pr-th'); if (th) { prGrid(false); prShow(+th.dataset.i, 0); return; }
    if (P.blank) { prBlank(''); return; }
    if (e.target.closest('.pr-sala') && !e.target.closest('a[href]')) prStep(1);   /* un clic sulla sala manda avanti */
  });
  on(el, 'contextmenu', (e) => {
    if (e.target.closest('.pr-bar, .pr-keys, .pr-grid')) return;
    e.preventDefault();
    openMenu(null, () => [
      { t: 'Avanti', i: 'caret-right', hint: '→', off: P.i >= P.n && !P.loop, run: () => prStep(1) },
      { t: 'Indietro', i: 'caret-left', hint: '←', off: P.i <= 0 && !P.loop, run: () => prStep(-1) },
      '-', { t: 'Tutte le slide', i: 'grid', hint: 'G', run: () => prGrid(true) },
      /* il nome dice dove si va, senza spunta: la spunta toglierebbe le scorciatoie dalla colonna delle altre */
      { t: P.view === 'relatore' ? 'Vista della sala' : 'Vista del relatore', i: 'split', hint: 'S', run: () => prView(P.view === 'relatore' ? 'sala' : 'relatore') },
      { t: 'Schermo nero', i: 'moon', hint: 'B', run: () => prBlank('black') }, { t: 'Schermo bianco', i: 'sun', hint: 'W', run: () => prBlank('white') },
      '-', { t: 'Esci dalla presentazione', i: 'close', hint: 'Esc', run: () => prClose() },
    ], { label: 'Presentazione', at: { x: e.clientX, y: e.clientY }, done: () => { if (PR === P) P.el.focus({ preventScroll: true }); } });
  });
  /* la rotella: una slide lunga scorre fino al suo bordo, poi si cambia slide; un colpo alla volta */
  let acc = 0, lock = 0;
  on(el, 'wheel', (e) => {
    if (P.grid || !P.keysEl.hidden || e.target.closest('.pr-ntext, .pr-rel .pr-side')) return;
    const d = e.deltaY || e.deltaX, inn = P.view === 'sala' ? prCur(P) : null;
    e.preventDefault();
    /* la slide lunga scorre ovunque sia il puntatore, anche sui margini della tela: lo scorrimento del browser
       muoverebbe solo ciò che sta sotto il puntatore */
    if (inn && inn.scrollHeight > inn.clientHeight + 1 && (d > 0 ? inn.scrollTop + inn.clientHeight < inn.scrollHeight - 1 : inn.scrollTop > 0)) {
      const px = e.deltaMode === 1 ? d * 40 : e.deltaMode === 2 ? d * inn.clientHeight : d;
      inn.scrollBy({ top: px, behavior: Math.abs(px) >= 50 && !reduced() ? 'smooth' : 'auto' }); acc = 0; return;
    }
    if (performance.now() < lock) return;
    acc += d; if (Math.abs(acc) < 40) return;
    prStep(Math.sign(acc)); acc = 0; lock = performance.now() + 350;
  }, { passive: false });
  /* il dito: un colpo di lato */
  let sw = null;
  on(el, 'pointerdown', (e) => { sw = e.pointerType === 'touch' && e.target.closest('.pr-sala') ? { x: e.clientX, y: e.clientY } : null; });
  on(el, 'pointerup', (e) => { const s = sw; sw = null; if (!s) return; const dx = e.clientX - s.x; if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(e.clientY - s.y)) { prStep(dx < 0 ? 1 : -1); P.swiped = performance.now(); } });
  on(el, 'pointermove', (e) => { if (e.pointerType !== 'touch') prWake(); });
  on(P.bar, 'focusin', () => prWake());
  on(P.bar, 'focusout', () => prWake());
  on(window, 'blur', () => { if (P.fix) return; });
}

/* la barra si vede quando si muove il puntatore e sparisce dopo 2,5 s (resta se ci sei sopra o ha il fuoco); i tasti
   non la svegliano: chi presenta con il telecomando non la vede comparire a ogni slide */
function prWake(ms = 2500) {
  const P = PR; if (!P) return;
  delete P.el.dataset.idle; clearTimeout(P.idleT);
  P.idleT = setTimeout(function idle() {
    if (PR !== P) return;
    if (P.bar.matches(':hover') || P.bar.contains(document.activeElement)) { P.idleT = setTimeout(idle, 800); return; }
    P.el.dataset.idle = '';
  }, ms);
}

function prShow(i, dir = 0, anim = true) {
  const P = PR; if (!P) return;
  const last = P.loop ? P.n - 1 : P.n;
  i = clamp(i, 0, last);
  if (i === P.i) return;
  P.i = i;
  prFrame(P, P.sala, i, dir, anim);
  const end = i === P.n;
  if (end) P.el.dataset.fine = ''; else delete P.el.dataset.fine;
  $('.pr-n', P.el).textContent = end ? 'Fine' : `${i + 1} di ${P.n}`;
  $('[data-pr="prev"]', P.el).disabled = !P.loop && i === 0;
  const nx = $('[data-pr="next"]', P.el); nx.dataset.tip = end ? 'Esci|→' : 'Slide successiva|→'; nx.setAttribute('aria-label', end ? 'Esci dalla presentazione' : 'Slide successiva');
  $('.pr-prog > i', P.el).style.setProperty('--p', ((end ? P.n : i + 1) / P.n).toFixed(4));
  if (P.view === 'relatore') prRel(P, dir, anim);
  if (P.grid) prGridMark(P);
  clearTimeout(P.sayT);
  P.sayT = setTimeout(() => { if (PR === P) P.sr.textContent = end ? 'Fine della presentazione. Freccia a destra o Esc per uscire.' : `Slide ${P.i + 1} di ${P.n}: ${P.slides[P.i].title}`; }, 250);
}
function prRepaint(P) { const i = P.i; P.i = -1; prShow(i, 0, false); }

function prStep(d) {
  const P = PR; if (!P) return;
  if (P.loop) { prShow((P.i + d + P.n) % P.n, d); return; }
  const j = P.i + d;
  if (j > P.n) { prClose(); return; }
  if (j < 0) return;
  prShow(j, d);
}

/* la vista del relatore: la slide di ora, quella dopo, le note, l'ora e il tempo passato */
function prRel(P, dir, anim) {
  const i = P.i, end = i === P.n, sl = P.slides[i];
  prFrame(P, P.ora, i, dir, anim && P.trans !== 'none');
  const nx = P.loop ? (i + 1) % P.n : i + 1, hasNext = !end && nx <= (P.loop ? P.n - 1 : P.n);
  prFrame(P, P.dopo, hasNext ? nx : null, dir, false);
  $('.pr-last', P.el).hidden = hasNext;
  $('.pr-rpos', P.el).innerHTML = end ? `<b>Fine</b> · ${P.n} slide` : `<b>Slide ${i + 1}</b> di ${P.n} · ${esc(sl.title)}`;
  $('.pr-longw', P.el).hidden = !(sl && sl.long);
  const nt = $('.pr-ntext', P.el);
  nt.innerHTML = end ? '<p class="pr-nnone">La presentazione è finita: → o Esc per uscire.</p>' : sl.notes.length ? sl.notes.map((h) => `<p>${h}</p>`).join('') : '<p class="pr-nnone">Nessuna nota per questa slide.</p>';
  nt.scrollTop = 0;
}
function prNotesSize(P) {
  P.el.style.setProperty('--pr-note', `${prMem.note}px`);
  $('[data-pr="nsmall"]', P.el).disabled = prMem.note <= 13; $('[data-pr="nbig"]', P.el).disabled = prMem.note >= 29;
}
function prView(v, first) {
  const P = PR; if (!P) return;
  P.view = prMem.view = v; P.el.dataset.view = v;
  $('.pr-sala', P.el).hidden = v === 'relatore'; P.relEl.hidden = v !== 'relatore';
  $('[data-pr="rel"]', P.el).setAttribute('aria-pressed', String(v === 'relatore'));
  prNotesSize(P);
  for (const st of [P.sala, P.ora, P.dopo]) prPlace(st);
  if (v === 'relatore' && P.i >= 0) prRel(P, 0, false);
  if (!first) { P.sr.textContent = v === 'relatore' ? 'Vista del relatore: la slide, quella dopo e le note.' : 'Vista della sala.'; prWake(); }
}

/* tutte le slide in griglia: si sceglie con le frecce o col puntatore */
function prThumbK(P) {
  const b = $('.pr-thbox', P.gridEl); if (!b || !b.clientWidth) return;
  $('.pr-gl', P.gridEl).style.setProperty('--k', (b.clientWidth / PR_W).toFixed(4));
}
function prGridMark(P) {
  for (const t of $$('.pr-th', P.gridEl)) { const on = +t.dataset.i === Math.min(P.i, P.n - 1); if (on) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current'); }
}
function prGrid(on) {
  const P = PR; if (!P || P.grid === on) return;
  P.grid = on; P.gridEl.hidden = !on;
  if (on) {
    const gl = $('.pr-gl', P.gridEl);
    if (!gl.children.length) {
      gl.innerHTML = P.slides.map((s, k) => `<div role="listitem"><button type="button" class="pr-th" data-i="${k}" aria-label="Slide ${k + 1}: ${esc(s.title)}"><span class="pr-thbox win pr-win"></span><span class="pr-thc"><b>${k + 1}</b> · ${esc(s.title)}</span></button></div>`).join('');
      $$('.pr-thbox', gl).forEach((b, k) => { prWinSet(b); b.append(prCopy(P, k)); });
      P.ro.observe(gl);
    }
    prThumbK(P); prGridMark(P);
    const cur = $('.pr-th[aria-current]', P.gridEl) || $('.pr-th', P.gridEl);
    cur.focus({ preventScroll: true }); cur.scrollIntoView({ block: 'nearest' });
    tween(P.gridEl, [{ opacity: 0 }, { opacity: 1 }], 160);
    P.sr.textContent = `Tutte le slide: ${P.n}. Frecce per scegliere, Invio per aprire, Esc per tornare.`;
  } else P.el.focus({ preventScroll: true });
}
function prGridKey(P, e) {
  const l = $$('.pr-th', P.gridEl), at = Math.max(0, l.indexOf(document.activeElement)), top = l[0].offsetTop;
  const cols = Math.max(1, l.filter((t) => t.offsetTop === top).length), k = e.key;
  let j = null;
  if (k === 'ArrowRight') j = at + 1; else if (k === 'ArrowLeft') j = at - 1; else if (k === 'ArrowDown') j = at + cols; else if (k === 'ArrowUp') j = at - cols;
  else if (k === 'Home') j = 0; else if (k === 'End') j = l.length - 1;
  if (j == null) return false;
  j = clamp(j, 0, l.length - 1); l[j].focus({ preventScroll: true }); l[j].scrollIntoView({ block: 'nearest' });
  return true;
}

function prBlank(c) {
  const P = PR; if (!P) return;
  P.blank = c; P.blankEl.hidden = !c;
  if (c) { P.blankEl.dataset.c = c; P.sr.textContent = `Schermo ${c === 'black' ? 'nero' : 'bianco'}: un tasto o un clic per tornare.`; }
  else P.sr.textContent = `Slide ${Math.min(P.i, P.n - 1) + 1} di ${P.n}.`;
}
function prKeys(on) {
  const P = PR; if (!P) return;
  P.keysEl.hidden = !on;
  /* il fuoco va al riquadro, non alla ×: il suo fumetto coprirebbe la prima riga; Tab arriva alla × */
  if (on) { P.keysEl.focus({ preventScroll: true }); tween(P.keysEl, [{ opacity: 0, transform: 'translate(-50%, -48%)' }, { opacity: 1, transform: 'translate(-50%, -50%)' }], 160); }
  else P.el.focus({ preventScroll: true });
}
function prChip(html) {
  const P = PR; clearTimeout(P.chipT);
  P.chip.hidden = !html; if (html) P.chip.innerHTML = html;
}
function prNum(P, d) {
  P.num = (P.num + d).replace(/^0+/, '').slice(0, 3);
  if (!P.num) { prChip(''); return; }
  const n = +P.num;
  prChip(n > P.n ? `Ci sono <b>${P.n}</b> slide` : `Vai alla slide <b>${n}</b> · <kbd>Invio</kbd>`);
  P.chipT = setTimeout(() => { if (PR === P) { P.num = ''; prChip(''); } }, 4000);
}

function prPause() {
  const P = PR; if (!P) return;
  if (P.paused) { P.t0 = Date.now(); P.paused = false; } else { P.run += Date.now() - P.t0; P.paused = true; }
  for (const b of $$('[data-pr="timer"], [data-pr="tpause"]', P.el)) {
    const l = P.paused ? 'Fai ripartire il tempo' : 'Ferma il tempo';
    b.setAttribute('aria-label', l); b.dataset.tip = `${l}|T`;
  }
  $('[data-pr="tpause"]', P.el).innerHTML = ic(P.paused ? 'play' : 'pause');
  P.el.toggleAttribute('data-paused', P.paused);
  prTick();
  P.sr.textContent = P.paused ? 'Tempo fermo.' : 'Il tempo riparte.';
}
const prMs = (P) => P.run + (P.paused ? 0 : Date.now() - P.t0);
const prHms = (ms) => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, x = String(s % 60).padStart(2, '0'); return h ? `${h}:${String(m).padStart(2, '0')}:${x}` : `${m}:${x}`; };
function prTick() {
  const P = PR; if (!P) return;
  const t = P.fix && P.fix.timer != null ? P.fix.timer * 1000 : prMs(P), d = new Date();
  const clock = P.fix && P.fix.clock ? P.fix.clock : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  $('.pr-t', P.el).textContent = prHms(t); $('.pr-rt', P.el).textContent = prHms(t); $('.pr-clock', P.el).textContent = clock;
}

/* i tasti, finché la presentazione è aperta: menus.js chiede qui per primo e la cornice aspetta. Un menu aperto sopra
   (il tasto destro) tiene i suoi tasti */
function prKeydown(e) {
  const P = PR; if (!P || P.closing || menuEl) return false;
  const k = e.key, plain = !e.ctrlKey && !e.metaKey && !e.altKey, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  e.stopImmediatePropagation();
  if (['Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(k)) return true;
  if (k === 'F5') { e.preventDefault(); return true; }
  if (P.blank) { prBlank(''); e.preventDefault(); return true; }   /* lo schermo nero o bianco: un tasto qualsiasi torna */
  if (k === 'Tab') {
    const l = $$('button:not(:disabled), [tabindex="0"]', P.el).filter((x) => x.checkVisibility?.() !== false && x.offsetParent !== null && !x.closest('[inert], .pr-measure') && (P.keysEl.hidden || P.keysEl.contains(x)) && (!P.grid || P.gridEl.contains(x)));
    const at = l.indexOf(document.activeElement); if (l.length) l[(at + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus({ preventScroll: true });
    if (!P.bar.contains(document.activeElement)) prWake();
    e.preventDefault(); return true;
  }
  if (!P.keysEl.hidden) { if (k === 'Escape' || k === '?') { prKeys(false); e.preventDefault(); } else if ((k === 'Enter' || k === ' ') && e.target.closest?.('button')) { /* il bottone si preme da sé */ } return true; }
  if ((k === 'Enter' || k === ' ') && e.target.closest?.('button') && !P.num) return true;   /* i bottoni si premono da sé */
  if (P.num && k === 'Enter') { const n = +P.num; P.num = ''; prChip(''); if (n >= 1 && n <= P.n) prShow(n - 1, Math.sign(n - 1 - P.i)); stop(); return true; }
  if (P.num && k === 'Escape') { P.num = ''; prChip(''); stop(); return true; }
  if (P.num && k === 'Backspace') { P.num = P.num.slice(0, -1); prNum(P, ''); stop(); return true; }
  if (plain && /^[0-9]$/.test(k)) { prNum(P, k); stop(); return true; }
  if (P.grid) {
    if (prGridKey(P, e)) { stop(); return true; }
    if (k === 'Escape' || (plain && (k === 'g' || k === 'G' || k === '-'))) { prGrid(false); stop(); return true; }
    if (k === 'Enter' || k === ' ') { const t = document.activeElement.closest?.('.pr-th'); if (t) { prGrid(false); prShow(+t.dataset.i, 0); } stop(); return true; }
    return true;
  }
  if (k === 'Escape') { prClose(); stop(); return true; }
  if (!plain) return true;
  /* una slide lunga: ↓, Pag ↓ e Spazio la scorrono fino in fondo prima di andare avanti */
  const inn = P.view === 'sala' ? prCur(P) : null, long = inn && inn.scrollHeight > inn.clientHeight + 1;
  const fwd = k === 'ArrowRight' || k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey) || k === 'Enter' || k === 'n' || k === 'N';
  const back = k === 'ArrowLeft' || k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey) || k === 'Backspace' || k === 'p' || k === 'P';
  if (long && (k === 'ArrowDown' || k === 'PageDown' || (k === ' ' && !e.shiftKey)) && inn.scrollTop + inn.clientHeight < inn.scrollHeight - 1) { inn.scrollBy({ top: inn.clientHeight * 0.8, behavior: reduced() ? 'auto' : 'smooth' }); stop(); return true; }
  if (long && (k === 'ArrowUp' || k === 'PageUp' || (k === ' ' && e.shiftKey)) && inn.scrollTop > 0) { inn.scrollBy({ top: -inn.clientHeight * 0.8, behavior: reduced() ? 'auto' : 'smooth' }); stop(); return true; }
  if (fwd) { prStep(1); stop(); return true; }
  if (back) { prStep(-1); stop(); return true; }
  if (k === 'Home' || k === 'End') { prShow(k === 'Home' ? 0 : P.n - 1, k === 'Home' ? -1 : 1); stop(); return true; }
  if (k === 'b' || k === 'B' || k === '.') { prBlank('black'); stop(); return true; }
  if (k === 'w' || k === 'W' || k === ',') { prBlank('white'); stop(); return true; }
  if (k === 'g' || k === 'G' || k === '-') { prGrid(true); stop(); return true; }
  if (k === 's' || k === 'S') { prView(P.view === 'relatore' ? 'sala' : 'relatore'); stop(); return true; }
  if (k === '?') { prKeys(true); stop(); return true; }
  if (k === 't' || k === 'T') { prPause(); stop(); return true; }
  return true;
}

/* da quale slide parte «da questa slide»: in Sorgente la riga in cima; altrove il blocco col cursore, se si vede, se no
   il primo blocco che si vede */
function prHereIdx(p, src, cut) {
  const sc = scrollOf(p), at = (b) => cut.of.get(b) ?? 0;
  if (!sc) return 0;
  const box = sc.getBoundingClientRect(), pre = $('pre.src', sc);
  if (pre && !pre.hidden && pre.getClientRects().length) {
    const r = pre.getBoundingClientRect(), y = Math.max(box.top, r.top) + 12;
    const rg = document.caretRangeFromPoint?.(r.left + 12, y);
    let line = 0;
    if (rg && pre.contains(rg.startContainer)) { const t = document.createRange(); t.setStart(pre, 0); t.setEnd(rg.startContainer, rg.startOffset); line = (t.toString().match(/\n/g) || []).length; }
    const lined = src.blocks.filter((b) => b.dataset.obLine != null);
    if (lined.length) { let best = null; for (const b of lined) if (+b.dataset.obLine <= line) best = b; return best ? at(best) : 0; }
    const k = pre.textContent.split('\n').slice(0, line + 1).filter((l) => /^#{2,3}\s/.test(l)).length - 1;
    const hs = src.blocks.filter(prIsHead);
    return k >= 0 && hs[k] ? at(hs[k]) : 0;
  }
  const s = getSelection(), n = s.rangeCount ? s.anchorNode : null, b = n && (n.nodeType === 1 ? n : n.parentElement)?.closest?.('.blk');
  if (b && src.blocks.includes(b)) { const r = b.getBoundingClientRect(); if (r.bottom > box.top + 24 && r.top < box.bottom - 24) return at(b); }
  for (const x of src.blocks) { const r = x.getBoundingClientRect(); if (r.height && r.bottom > box.top + 60) return at(x); }
  return 0;
}

/* all'uscita la nota è sulla slide dove sei arrivato: in Sorgente sulla sua riga */
function prBack(P) {
  const p = P.p, sc = scrollOf(p); if (!sc || !sc.isConnected) return;
  const sl = P.slides[Math.min(P.i, P.n - 1)], b = sl && sl.first; if (!b || !b.isConnected) return;
  const box = sc.getBoundingClientRect(), pre = $('pre.src', sc);
  if (pre && !pre.hidden && pre.getClientRects().length) {
    let line = b.dataset.obLine != null ? +b.dataset.obLine : -1;
    if (line < 0) {
      const hs = P.src.blocks.filter(prIsHead), h = [...P.src.blocks].slice(0, P.src.blocks.indexOf(b) + 1).filter(prIsHead).at(-1), k = h ? hs.indexOf(h) : -1;
      const ls = pre.textContent.split('\n'); let c = -1; line = 0;
      for (let j = 0; j < ls.length && k >= 0; j++) if (/^#{2,3}\s/.test(ls[j]) && ++c === k) { line = j; break; }
    }
    const w = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT); let left = line, node = w.nextNode(), off = 0;
    while (node && left > 0) { const j = node.data.indexOf('\n', off); if (j < 0) { node = w.nextNode(); off = 0; continue; } off = j + 1; left--; }
    if (!node) return;
    const rg = document.createRange(); rg.setStart(node, Math.min(off, node.data.length)); rg.collapse(true);
    const r = rg.getClientRects()[0] || rg.getBoundingClientRect();
    if (r) sc.scrollTop += r.top - box.top - 24;
    return;
  }
  const r = b.getBoundingClientRect();
  if (r.height && (r.top < box.top || r.top > box.bottom - 80)) sc.scrollTop += r.top - box.top - 24;
}

function prClose() {
  const P = PR; if (!P || P.closing) return;
  P.closing = true; PR = null;
  closeMenu(); hideTip();
  clearInterval(P.tick); clearTimeout(P.idleT); clearTimeout(P.chipT); clearTimeout(P.sayT);
  P.ro.disconnect(); P.offs.forEach((f) => f()); P.offs = [];
  delete app.dataset.pr;
  prBack(P);
  const back = P.prev && P.prev.isConnected && P.prev !== document.body ? P.prev : null;
  if (back) {
    back.focus({ preventScroll: true });
    if (P.range && back.isContentEditable && back.contains(P.range.startContainer)) { const s = getSelection(); s.removeAllRanges(); s.addRange(P.range); }
  }
  done(tween(P.el, [{ opacity: 1 }, { opacity: 0 }], 160, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), () => P.el.remove());
}

/* le finestre finte delle slide: la luce, il carattere e il movimento della nota; sempre in Lettura, così l'editor
   nasconde da sé maniglie, barre e bottoni di modifica (.win[data-mode="lettura"]) */
function prWinSet(w, v = win.dataset.light) {
  w.dataset.light = v; w.dataset.mode = 'lettura'; w.dataset.blocks = 'off'; w.dataset.hints = 'off';
  for (const x of ['font', 'motion']) w.dataset[x] = win.dataset[x] || '';
}
/* la luce della nota: la cornice la cambia (menus.js, paintLight), le slide la seguono */
function prLight(v) {
  const P = PR; if (!P) return;
  for (const w of $$('.pr-win', P.el)) prWinSet(w, v);
}

function prApi() {
  return {
    open: (o) => prOpen(o || {}),
    here: () => prOpen({ from: 'here' }),
    step: (d) => PR && prStep(d),
    go: (i) => PR && prShow(i, Math.sign(i - PR.i)),
    view: (v) => PR && prView(v),
    grid: (on) => PR && prGrid(on),
    blank: (c) => PR && prBlank(c),
    keys: (on) => PR && prKeys(on),
    wake: (ms) => PR && prWake(ms),
    fix: (o) => { if (PR) { PR.fix = o; prTick(); } },
    close: () => PR && prClose(),
    st: () => {
      const P = PR; if (!P) return { aperta: false };
      const s = P.slides[P.i];
      return {
        aperta: true, i: P.i, n: P.n, vista: P.view, griglia: P.grid, nero: P.blank, fine: P.i === P.n, titolo: s ? s.title : '', note: s ? s.notes.length : 0,
        fit: s ? s.fit : 1, lungo: !!(s && s.long), tasti: !P.keysEl.hidden, barra: P.el.dataset.idle === undefined, numero: P.num, dividi: P.by,
        slide: P.slides.map((x) => `${x.kind === 'title' ? '◆ ' : ''}${x.title}${x.long ? ' (lunga)' : x.fit < 0.999 ? ` (${Math.round(x.fit * 100)} %)` : ''}`),
      };
    },
  };
}
