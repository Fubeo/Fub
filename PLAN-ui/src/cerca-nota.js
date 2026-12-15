/* ——— v44: cerca nella nota. Ctrl F nelle note (la viva, quelle ferme, la seconda vista e le versioni di prima) ———
   Le differenze dall'app, ognuna col suo perché:
   · Il cartellino. L'app oggi cerca nelle note col pannello di CodeMirror (editors/text/engine.ts: openSearchPanel e
     searchKeymap, righe 55, 465 e 1120; le parole in editors/text/phrases.ts; gli stili in
     theme/scrittoio/skin/editors.css:262-395): una striscia in fondo al foglio, con caselle da spuntare e senza
     contatore. Qui è lo stesso cartellino dei documenti (docx-cmd.js, «trova e sostituisci»), in alto a destra sopra la
     pagina, più largo per i tre bottoni nel campo. Nel piano è un componente solo per note, documenti, PDF e lavagne:
     editors/rich/panels.ts (rich-findbar) ed editors/canvas/chrome/find-bar.ts diventano quello, con le opzioni che
     ogni motore sa fare.
   · Le opzioni. Maiuscole e minuscole (Alt C), parola intera (Alt W), espressione regolare (Alt R) sono bottoni nel
     campo, come in VS Code, invece delle caselle di CodeMirror; restano accese da una ricerca all'altra e sono anche
     voci di Impostazioni › Editor › Cerca nella nota, con «Ignora gli accenti» (accesa: «perche» trova «perché»).
     CodeMirror non ignora gli accenti: nell'app serve una normalizzazione con la mappa delle posizioni, come qui.
   · Dove cerca. Il testo che si vede: in Scrittura e in Lettura il testo reso della nota (paragrafi, titoli, compiti,
     richiami, interruttori aperti, celle delle tabelle, didascalie, scritte dei diagrammi e delle note sulle
     immagini); in Sorgente il Markdown. Nell'app CodeMirror cerca sempre nel Markdown, anche in Scrittura dove i segni
     sono nascosti: il piano sceglie come legare le due cose (LEGGIMI, versione 44).
   · Dove non cerca. Dentro i file incorporati (fogli, grafici, lavagne, basi, schede, trascrizioni), nelle formule, nel
     titolo e nelle proprietà: i file incorporati hanno la loro ricerca, il titolo si trova con Ctrl O.
   · I colori. --doc-find e --doc-find-now sono copiati dal tema dell'app (sheet-light.css:176-177,
     sheet-dark.css:176-177): sono quelli di Trova nei documenti (.rich-find, .rich-find-current, skin.css:16813), non
     --doc-highlight di CodeMirror, che è il giallo di ==evidenziato==: un risultato non si confonde col testo
     evidenziato della nota. Il corrente ha il contorno di 1 px di --doc-fg come .rich-find-current. Il contorno e il
     fondo delle scritte nei disegni (SVG) sono rettangoli in uno strato sopra il testo, perché ::highlight() non
     disegna contorni e non colora il testo SVG; nell'app CodeMirror usa una decorazione.
   · Le tacche sul bordo destro dicono dove sono i risultati in tutta la nota. Nell'app non ci sono: proposta del piano.
   · Sostituire. Solo nella nota viva in Scrittura, nel testo che si scrive. Solo nel simulatore: le note ferme non si
     cambiano (sono pagine finte) e non si cambiano celle delle tabelle e scritte dei disegni; nell'app sono Markdown
     della nota e si sostituiscono. Date, promemoria, menzioni e collegamenti restano com'erano anche nell'app: sono
     gettoni, e cambiarne il testo li romperebbe. Il messaggio dopo «Tutte» dice quante ne ha lasciate e perché.
   · «Annulla» del messaggio usa la pila d'annullamento del browser (execCommand), come Ctrl Z nel simulatore; nell'app
     «Tutte» è una transazione sola di CodeMirror e un Ctrl Z la toglie intera.
   · I tasti: Ctrl F apre e, se c'è, prende il testo scelto (meno di 60 caratteri, una riga); Ctrl H apre con
     «Sostituisci»; Invio e Maiusc Invio, F3 e Maiusc F3, Ctrl G e Ctrl Maiusc G passano da un risultato all'altro (F3 e
     Mod-g sono già di searchKeymap). Col cursore nella nota F3 e Ctrl G ripartono dal cursore e il risultato diventa la
     selezione, come findNext di CodeMirror. Esc chiude, e il risultato corrente diventa la selezione; se è la scritta di
     un disegno, che non si seleziona, il fuoco va al disegno. Ctrl H nell'app è libero (shell-keys.generated.ts). */
const CT = { last: '', to: '', stamp: 0 };
const CT_MAX = 1000;
/* i blocchi che portano un file o un motore dentro la nota: hanno la loro ricerca */
const CT_EMB = ['sheet', 'chart', 'pair', 'lavagna', 'tx', 'base', 'card', 'math'].map((t) => `.blk[data-t="${t}"]`).join(', ');
/* i pezzi di testo in cui si cerca; un risultato non passa mai da uno all'altro */
const CT_SEG = '.bc, .bc2, .callout-t, .cc, figcaption, svg text';
/* dentro un pezzo, ciò che non è testo da leggere: formule, valori calcolati, numeri delle tabelle, bottoni, icone */
const CT_SKIP = '.mth, .cellv, [aria-hidden="true"], button, .callout-i, .dg-ed-h, style, script, [hidden]';
/* i gettoni: si trovano, ma non si sostituiscono */
const CT_TOK = '.pill-in, .due, .rem, .mth, .cellv, .lnk';
const CT_WHY = { date: 'date e promemoria', menzioni: 'menzioni', link: 'collegamenti', gettoni: 'gettoni', celle: 'celle delle tabelle', disegni: 'scritte dei disegni', fisso: 'testo che qui non si scrive' };
const ctEl = (n) => (n && n.nodeType === 1 ? n : n && n.parentElement);
const ctOpts = () => ({ case: !!setGet('editor.find.case'), word: !!setGet('editor.find.word'), regex: !!setGet('editor.find.regex'), accents: !!setGet('editor.find.accents') });
const ctFold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '');
function ctCan(p) { return !!p && (!!p.view || p.kind === 'live' || p.kind === 'static' || p.kind === 'mirror') && !!scrollOf(p); }
/* si sostituisce solo nella nota viva, in Scrittura */
const ctCanRep = (p) => p.kind === 'live' && !p.view && win.dataset.mode === 'scrittura';
/* dove sta il testo: il Markdown se il foglio è in Sorgente, sennò la pagina */
function ctRoot(p) {
  const sc = scrollOf(p); if (!sc) return null;
  const pre = $('pre.src', sc); if (pre && !pre.hidden && pre.getClientRects().length) return pre;
  return $(p.kind === 'live' && !p.view ? '#page' : '.page:not(.is-out)', sc);
}
function ctSegs(root) {
  if (root.matches('pre')) return [root];
  const all = [...root.querySelectorAll(CT_SEG)].filter((el) => el.closest('.blocks') && !el.closest(CT_EMB) && (el.tagName === 'text' || !el.closest('[aria-hidden="true"]')) && el.getClientRects().length);
  const set = new Set(all);
  return all.filter((el) => { for (let a = el.parentElement; a && a !== root; a = a.parentElement) if (set.has(a)) return false; return true; });
}
/* il testo di un pezzo, piegato (senza accenti, se si ignorano), con la posizione vera di ogni carattere */
function ctText(seg, fold) {
  const w = document.createTreeWalker(seg, NodeFilter.SHOW_TEXT, { acceptNode: (n) => {
    const e = n.parentElement; if (!e || e === seg) return NodeFilter.FILTER_ACCEPT;
    const s = e.closest(CT_SKIP); if (s && s !== seg && seg.contains(s)) return NodeFilter.FILTER_REJECT;
    return e.getClientRects().length ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
  } });
  let s = ''; const m = [];
  for (let n = w.nextNode(); n; n = w.nextNode()) {
    let o = 0;
    for (const ch of n.data) {
      const f = fold ? ctFold(ch) : ch;
      if (f) { for (let k = 0; k < f.length; k++) m.push([n, o, o + ch.length]); s += f; }
      else if (m.length && m[m.length - 1][0] === n) m[m.length - 1][2] = o + ch.length;   /* un accento staccato va col carattere di prima */
      o += ch.length;
    }
  }
  return { s, m };
}
function ctRe(q, o) {
  if (!q) return null;
  let src = o.regex ? q : q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  if (o.accents) src = ctFold(src);
  if (o.word) src = `(?<![\\p{L}\\p{N}_])(?:${src})(?![\\p{L}\\p{N}_])`;
  return new RegExp(src, `gu${o.regex ? 'd' : ''}${o.case ? '' : 'i'}`);
}
const ctSrcText = (m, a, b) => { if (b <= a) return ''; const r = document.createRange(); r.setStart(m[a][0], m[a][1]); r.setEnd(m[b - 1][0], m[b - 1][2]); return r.toString(); };
/* $& $1 $<nome> $$ nel campo «Sostituisci con», con il testo vero (con gli accenti) e non quello piegato */
const ctExpand = (to, h) => !h.ix ? to : to.replace(/\$(\$|&|\d{1,2}|<([^>]*)>)/g, (all, k, name) => {
  if (k === '$') return '$';
  const span = k === '&' ? h.ix[0] : name !== undefined ? (h.ix.groups || {})[name] : h.ix[Number(k)];
  if (span === undefined && !(name !== undefined && h.ix.groups && name in h.ix.groups)) return all;
  return span ? ctSrcText(h.m, span[0], span[1]) : '';
});

function ctRun(p, keep) {
  const f = p.ct; if (!f) return;
  const was = f.i, o = ctOpts(), root = ctRoot(p); f.root = root; f.hits = []; f.bad = false; f.more = false;
  let re = null; try { re = ctRe(f.q, o); } catch { f.bad = true; }
  if (re && root) for (const seg of ctSegs(root)) {
    const { s, m } = ctText(seg, o.accents), svg = seg instanceof SVGElement; re.lastIndex = 0;
    for (let x = re.exec(s); x; x = re.exec(s)) {
      if (!x[0].length) { re.lastIndex = x.index + (s.codePointAt(x.index) > 0xffff ? 2 : 1); continue; }   /* le corrispondenze vuote non contano */
      const a = m[x.index], b = m[x.index + x[0].length - 1], r = document.createRange();
      r.setStart(a[0], a[1]); r.setEnd(b[0], b[2]);
      f.hits.push({ r, seg, svg, m, ix: o.regex ? x.indices : null });
      if (f.hits.length >= CT_MAX) { f.more = true; break; }
    }
    if (f.more) break;
  }
  const n = f.hits.length;
  if (!n) f.i = -1;
  else if (keep === true) f.i = clamp(was, 0, n - 1);
  else f.i = ctFirst(p);   /* anche per 'vista' (cambiato il modo): il primo che si vede, senza scorrere */
  ctPaint(p, keep !== true);   /* 'vista' lo porta in vista solo se serve: al più un passo corto */
}
/* da dove si comincia: dal testo scelto o dal cursore se sono nella nota, sennò dal primo risultato che si vede */
function ctFirst(p) {
  const f = p.ct, sc = scrollOf(p), sel = getSelection();
  if (sel.rangeCount && f.root && f.root.contains(sel.anchorNode)) { const at = sel.getRangeAt(0); const k = f.hits.findIndex((h) => h.r.compareBoundaryPoints(Range.START_TO_START, at) >= 0); return k < 0 ? 0 : k; }
  /* prima uno che si legge per intero (non sotto la sfumatura della barra di formato né in fondo), poi il primo che spunta */
  const b = sc.getBoundingClientRect(), rs = f.hits.map((h) => h.r.getClientRects()[0]);
  let k = rs.findIndex((r) => r && r.top >= b.top + 24 && r.bottom <= b.bottom - 24);
  if (k < 0) k = rs.findIndex((r) => r && r.bottom >= b.top + 8);
  return k < 0 ? 0 : k;
}
function ctPaint(p, go) {
  const f = p.ct; if (!f) return; const n = f.hits.length, say = $('.of-fn', f.el);
  say.textContent = f.bad ? 'Espressione non valida' : !f.q ? '' : n ? `${f.i + 1} di ${n}${f.more ? '+' : ''}` : 'Nessun risultato';
  say.toggleAttribute('data-none', f.bad || (!!f.q && !n));
  $('.ct-q', f.el).setAttribute('aria-invalid', String(f.bad));
  for (const b of $$('[data-f="prev"], [data-f="next"], [data-f="all"]', f.el)) b.disabled = !n;
  const cur = f.hits[f.i], why = cur ? ctWhy(cur) : 'fisso', one = $('[data-f="one"]', f.el);
  one.disabled = !cur || !!why; one.dataset.tip = cur && why ? `Questo resta com'è: è fra le ${CT_WHY[why]}` : '';
  if (!one.dataset.tip) delete one.dataset.tip;
  ctHL(); ctMarks(p);
  if (go && cur) ctReveal(p, cur);
}
/* i risultati di tutte le barre aperte in un evidenziatore solo del browser; il corrente nel suo */
function ctHL() {
  if (!window.CSS || !CSS.highlights || typeof Highlight !== 'function') return;
  const all = [], now = [];
  for (const p of PANES) if (p.ct) p.ct.hits.forEach((h, i) => { if (!h.svg) (i === p.ct.i ? now : all).push(h.r); });
  if (all.length) CSS.highlights.set('fub-trova', new Highlight(...all)); else CSS.highlights.delete('fub-trova');
  if (now.length) { const h = new Highlight(...now); h.priority = 1; CSS.highlights.set('fub-trova-ora', h); } else CSS.highlights.delete('fub-trova-ora');
}
/* lo strato dei contorni (nel foglio che scorre, così scorre col testo) e le tacche (sul bordo, ferme) */
function ctMarks(p) {
  const f = p.ct, sc = scrollOf(p); if (!f || !sc) return;
  if (!f.layer || f.layer.parentElement !== sc) { if (f.layer) f.layer.remove(); f.layer = document.createElement('div'); f.layer.className = 'ct-rings'; f.layer.setAttribute('aria-hidden', 'true'); sc.append(f.layer); }
  if (!f.ticks || f.ticks.parentElement !== f.host) { if (f.ticks) f.ticks.remove(); f.ticks = document.createElement('div'); f.ticks.className = 'ct-ticks'; f.ticks.setAttribute('aria-hidden', 'true'); f.host.append(f.ticks); }
  const b = sc.getBoundingClientRect(), x0 = b.left + sc.clientLeft - sc.scrollLeft, y0 = b.top + sc.clientTop - sc.scrollTop, H = sc.scrollHeight;
  const box = (r, cls) => { const e = document.createElement('i'); e.className = cls; e.style.setProperty('--x', `${r.left - x0}px`); e.style.setProperty('--y', `${r.top - y0}px`); e.style.setProperty('--w', `${r.width}px`); e.style.setProperty('--h', `${r.height}px`); return e; };
  const rings = [], rows = new Map();
  f.hits.forEach((h, i) => {
    const rs = [...h.r.getClientRects()].filter((r) => r.width >= 1 && r.height >= 1);
    if (h.svg) for (const r of rs) rings.push(box(r, i === f.i ? 'ct-fill ct-ora' : 'ct-fill'));   /* il corrente col fondo più carico, come ::highlight(fub-trova-ora) */
    if (i === f.i) for (const r of rs) rings.push(box(r, 'ct-cur'));
    if (rs[0] && H > sc.clientHeight + 4) { const y = Math.round(((rs[0].top - y0) / H) * sc.clientHeight); if (!rows.has(y) || i === f.i) rows.set(y, i === f.i); }
  });
  f.layer.replaceChildren(...rings);
  ctPlace(p);
  f.ticks.replaceChildren(...[...rows].map(([y, now]) => { const e = document.createElement('i'); e.style.setProperty('--y', `${y}px`); if (now) e.dataset.cur = ''; return e; }));
}
/* il cartellino e le tacche stanno nel foglio del riquadro, fuori dalla finestra dell'editor: così hanno gli stili della
   cornice, come il cartellino dei documenti (dentro la finestra gli stili dell'editor cambiano campo e colori). Si
   allineano al foglio che scorre: sotto la barra di formato, al suo bordo destro */
function ctPlace(p) {
  const f = p.ct, sc = scrollOf(p); if (!f || !sc) return;
  const a = f.host.getBoundingClientRect(), b = sc.getBoundingClientRect();
  for (const el of [f.el, f.ticks]) if (el) {
    el.style.setProperty('--ct-top', `${Math.round(b.top - a.top + sc.clientTop)}px`); el.style.setProperty('--ct-right', `${Math.max(0, Math.round(a.right - b.right))}px`);
    el.style.setProperty('--ct-w', `${sc.clientWidth}px`); el.style.setProperty('--ct-h', `${sc.clientHeight}px`);
  }
}
/* il corrente si vede: se è fuori dal foglio o sotto il cartellino, il foglio scorre e lo mette a un terzo dell'altezza */
function ctReveal(p, h) {
  const sc = scrollOf(p), r = h.r.getClientRects()[0] || h.r.getBoundingClientRect(), b = sc.getBoundingClientRect(), c = p.ct.el.getBoundingClientRect();
  const under = r.bottom > c.top && r.top < c.bottom + 6 && r.right > c.left && r.left < c.right;
  if (r.top < b.top + 24 || r.bottom > b.bottom - 24 || under) sc.scrollTo({ top: sc.scrollTop + r.top - b.top - sc.clientHeight * 0.35, behavior: reduced() ? 'auto' : 'smooth' });
}
/* F3 e Ctrl G col cursore nella nota: se il cursore si è spostato dall'ultimo passo si riparte da lì, il primo risultato dopo
   (o prima, all'indietro), come la ricerca di CodeMirror e di VS Code; e il risultato diventa la selezione, così il passo dopo
   continua da lui. Dalla barra (Invio) si va solo avanti e indietro: il fuoco resta nel campo */
function ctSame(a, b) { return !!a && !!b && a.compareBoundaryPoints(Range.START_TO_START, b) === 0 && a.compareBoundaryPoints(Range.END_TO_END, b) === 0; }
function ctFrom(p, dir) {
  const f = p.ct, s = getSelection(), n = f.hits.length;
  if (!s.rangeCount || f.el.contains(document.activeElement) || !f.sc.contains(s.anchorNode)) return -1;
  const c = s.getRangeAt(0); if (ctSame(c, f.at)) return -1;
  const at = document.createRange();
  if (dir > 0) { at.setStart(c.endContainer, c.endOffset); const k = f.hits.findIndex((h) => at.comparePoint(h.r.startContainer, h.r.startOffset) >= 0); return k < 0 ? 0 : k; }
  at.setStart(c.startContainer, c.startOffset);
  for (let k = n - 1; k >= 0; k--) if (at.comparePoint(f.hits[k].r.endContainer, f.hits[k].r.endOffset) <= 0) return k;
  return n - 1;
}
function ctStep(p, dir) {
  const f = p.ct; if (!f || !f.hits.length) return;
  const k = ctFrom(p, dir), inNote = !f.el.contains(document.activeElement);
  f.i = k >= 0 ? k : (f.i + dir + f.hits.length) % f.hits.length;
  ctPaint(p, true);
  const h = f.hits[f.i], s = getSelection();
  if (inNote && h && !h.svg && ctEl(h.r.startContainer).closest('[contenteditable="true"]')) { s.removeAllRanges(); s.addRange(h.r.cloneRange()); }
  f.at = s.rangeCount ? s.getRangeAt(0).cloneRange() : null;
}
/* perché un risultato non si sostituisce (null: si sostituisce) */
function ctWhy(h) {
  if (h.svg) return 'disegni';
  const tok = [...h.seg.querySelectorAll(CT_TOK)].find((t) => h.r.intersectsNode(t)) || ctEl(h.r.startContainer).closest(CT_TOK);
  if (tok) return tok.matches('.lnk') ? 'link' : tok.matches('.pill-in.at') ? 'menzioni' : tok.matches('.due, .rem') ? 'date' : 'gettoni';
  if (h.seg.matches('.cc')) return 'celle';
  const a = ctEl(h.r.startContainer), z = ctEl(h.r.endContainer);
  if (!a.isContentEditable || !z.isContentEditable || a.closest('[contenteditable="true"]') !== z.closest('[contenteditable="true"]')) return 'fisso';
  return null;
}
function ctReplace(p, all) {
  const f = p.ct; if (!f || !f.hits.length || !ctCanRep(p)) return;
  const to = $('.ct-to', f.el).value, list = all ? f.hits : [f.hits[f.i]], ok = list.filter((h) => !ctWhy(h)), left = list.filter((h) => ctWhy(h));
  CT.to = to;
  if (!ok.length) { if (all) toast(`Nessuna sostituita: ${left.length === 1 ? 'il risultato è' : `i ${left.length} risultati sono`} fra le ${[...new Set(left.map(ctWhy))].map((k) => CT_WHY[k]).join(', ')}.`); return; }
  const back = document.activeElement, texts = ok.map((h) => ctExpand(to, h)), sel = getSelection();
  let host = null, n = 0, caret = null;
  f.busy = true;
  for (let k = ok.length - 1; k >= 0; k--) {   /* dall'ultimo al primo: i risultati prima restano dove sono */
    const r = ok[k].r; if (r.collapsed || !r.startContainer.isConnected) continue;
    host = ctEl(r.startContainer).closest('[contenteditable="true"]'); if (!host) continue;
    host.focus({ preventScroll: true }); sel.removeAllRanges(); sel.addRange(r.cloneRange());
    document.execCommand(texts[k] ? 'insertText' : 'delete', false, texts[k]);
    if (!caret && sel.rangeCount) caret = sel.getRangeAt(0).cloneRange();
    n++;
  }
  f.busy = false; const stamp = ++CT.stamp;
  ctRun(p, true);
  /* dopo «Sostituisci» si va al risultato dopo il testo nuovo, anche se il testo nuovo contiene ciò che si cerca */
  if (!all && caret && f.hits.length) { const k = f.hits.findIndex((h) => h.r.compareBoundaryPoints(Range.START_TO_START, caret) >= 0); f.i = k < 0 ? 0 : k; ctPaint(p, true); }
  if (back && back.isConnected && f.el.contains(back)) back.focus({ preventScroll: true });
  if (all) {
    const why = [...new Set(left.map(ctWhy))].map((k) => CT_WHY[k]).join(', ');
    toast(`${n === 1 ? 'Sostituita 1 occorrenza' : `Sostituite ${n} occorrenze`}.`, { sub: left.length ? `${left.length === 1 ? '1 lasciata com\'era' : `${left.length} lasciate com'erano`}: ${why}.` : undefined, icon: left.length ? 'replace' : undefined,
      action: 'Annulla', valid: () => CT.stamp === stamp && !!host && host.isConnected,
      run: () => { host.focus({ preventScroll: true }); f.busy = true; for (let k = 0; k < n; k++) document.execCommand('undo'); f.busy = false; CT.stamp++; if (p.ct === f) ctRun(p, true); } });
  }
}
function ctRepRow(p, on) {
  const f = p.ct, row = $('.of-fr2', f.el); if (row.hidden === !on) return;
  row.hidden = !on; $('[data-f="rep"]', f.el).setAttribute('aria-expanded', String(on));
  if (on) { enter(row, -6); $('.ct-to', row).focus({ preventScroll: true }); $('.ct-to', row).select(); }
  ctMarks(p); tfDodge();
}
function ctOptSync(f) { const o = ctOpts(); for (const b of $$('.ct-opt', f.el)) b.setAttribute('aria-pressed', String(!!o[b.dataset.o])); }
function ctToggle(k) { setPut(`editor.find.${k}`, !setGet(`editor.find.${k}`)); }
/* le opzioni sono impostazioni: cambiate qui, nelle Impostazioni o da un'altra barra, valgono per tutte */
for (const k of ['case', 'word', 'regex', 'accents']) SET_FX[`editor.find.${k}`] = () => { for (const p of PANES) if (p.ct) { ctOptSync(p.ct); ctRun(p); } };
function ctOff(p) {
  const f = p.ct; if (!f) return;
  clearTimeout(f.t); clearTimeout(f.mt); cancelAnimationFrame(f.raf); cancelAnimationFrame(f.raf2); f.mo.disconnect(); f.ro.disconnect();
  f.el.remove(); if (f.layer) f.layer.remove(); if (f.ticks) f.ticks.remove();
  p.ct = null; ctHL(); tfDodge();
}
/* Esc o la ×: la barra se ne va e il risultato corrente diventa la selezione, col fuoco nel suo testo */
function ctClose(p) {
  const f = p.ct; if (!f) return; const h = f.hits[f.i]; ctOff(p);
  const sel = getSelection();
  if (h && !h.svg && h.r.startContainer.isConnected) {
    const host = ctEl(h.r.startContainer).closest('[contenteditable="true"]');
    if (host) host.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
    sel.removeAllRanges(); sel.addRange(h.r.cloneRange());
  } else if (h && h.svg && h.r.startContainer.isConnected) {
    /* una scritta di un disegno non si seleziona: il fuoco va al disegno (.dg-view, tabindex -1), che resta l'oggetto scelto */
    const v = ctEl(h.r.startContainer).closest('svg')?.closest('[tabindex]');
    sel.removeAllRanges(); if (v) v.focus({ preventScroll: true }); else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  } else if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
}
/* la barra resta della nota e della vista in cui è nata: un'altra nota nel riquadro, o una versione di prima, la chiude */
function ctSync(p) {
  const f = p.ct; if (!f) return;
  const sc = ctCan(p) && scrollOf(p);
  if (!sc || sc !== f.sc || !f.host.contains(sc) || f.id !== p.active || f.view !== p.view) { ctOff(p); return; }
  const can = ctCanRep(p), b = $('[data-f="rep"]', f.el);
  b.hidden = !can; b.previousElementSibling.hidden = !can;
  if (!can) { $('.of-fr2', f.el).hidden = true; b.setAttribute('aria-expanded', 'false'); }
  ctPlace(p);
  /* Sorgente ↔ Scrittura: altri risultati, si riparte da quello in vista. L'editor porta la vista al punto di prima un
     fotogramma dopo (editor.js): si cerca dopo, sennò «in vista» sarebbe l'inizio della nota */
  if (f.root !== ctRoot(p)) { f.root = ctRoot(p); f.hits = []; f.i = -1; ctHL(); cancelAnimationFrame(f.raf2); f.raf2 = requestAnimationFrame(() => { f.raf2 = requestAnimationFrame(() => { if (p.ct === f) ctRun(p, 'vista'); }); }); }
  else ctPaint(p, false);
}
function ctOpen(p, rep) {
  if (!ctCan(p)) return false;
  let f = p.ct; const sc = scrollOf(p), host = p.sheet;
  if (f) { ctSync(p); f = p.ct; }
  const s = getSelection(); let pre = '';
  if (s.rangeCount && !s.isCollapsed && sc.contains(s.anchorNode) && sc.contains(s.focusNode)) { pre = s.toString(); if (pre.length >= 60 || /[\n\r]/.test(pre) || !pre.trim()) pre = ''; }
  if (!f) {
    const el = document.createElement('div'); el.className = 'of-find ct-find'; el.setAttribute('role', 'search'); el.setAttribute('aria-label', 'Trova nella nota');
    const btn = (k, name, icon, key) => `<button type="button" class="gb" data-f="${k}" aria-label="${name}" data-tip="${name}${key ? '|' + key : ''}">${ic(icon)}</button>`;
    const opt = (k, name, key, glyph) => `<button type="button" class="ct-opt" data-o="${k}" aria-pressed="false" aria-label="${name}" data-tip="${name}|${key}">${glyph}</button>`;
    el.innerHTML = `<div class="of-fr">${ic('search')}<input class="of-fi ct-q" type="text" placeholder="Trova nella nota" aria-label="Trova" spellcheck="false" autocomplete="off"><span class="ct-opts">${opt('case', 'Maiuscole e minuscole', 'Alt C', '<span aria-hidden="true">Aa</span>')}${opt('word', 'Parola intera', 'Alt W', '<span class="ct-w" aria-hidden="true">ab</span>')}${opt('regex', 'Espressione regolare', 'Alt R', '<span class="ct-re" aria-hidden="true">.*</span>')}</span><span class="of-fn" aria-live="polite"></span>${btn('prev', 'Precedente', 'caret-up', 'Maiusc ↵')}${btn('next', 'Successivo', 'caret-down', '↵')}<i class="gsep"></i><button type="button" class="gb" data-f="rep" aria-expanded="false" aria-label="Sostituisci" data-tip="Sostituisci|Ctrl H">${ic('replace')}</button>${btn('close', 'Chiudi', 'close', 'Esc')}</div><div class="of-fr of-fr2" hidden>${ic('replace')}<input class="of-fi ct-to" type="text" placeholder="Sostituisci con" aria-label="Sostituisci con" spellcheck="false" autocomplete="off"><button type="button" class="of-btn" data-f="one">Sostituisci</button><button type="button" class="of-btn" data-f="all">Tutte</button></div>`;
    host.append(el);
    f = p.ct = { el, host, sc, id: p.active, view: p.view, q: '', hits: [], i: -1, root: null, layer: null, ticks: null, busy: false, t: 0, mt: 0, raf: 0, at: null };
    const q = $('.ct-q', el), to = $('.ct-to', el);
    to.value = CT.to;
    q.addEventListener('input', () => { clearTimeout(f.t); f.t = setTimeout(() => { f.q = q.value; CT.last = q.value; ctRun(p); }, 120); });
    to.addEventListener('input', () => { CT.to = to.value; });
    el.addEventListener('keydown', (e) => {
      const mod = e.ctrlKey || e.metaKey;
      if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); if (e.target.closest('.of-fr2') && !e.target.closest('button')) ctReplace(p, mod); else if (!e.target.closest('button')) ctStep(p, e.shiftKey ? -1 : 1); else e.target.click(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); ctClose(p); }
      else if (e.altKey && !mod && !e.shiftKey && ['KeyC', 'KeyW', 'KeyR'].includes(e.code)) { e.preventDefault(); e.stopPropagation(); ctToggle({ KeyC: 'case', KeyW: 'word', KeyR: 'regex' }[e.code]); }
      else e.stopPropagation();   /* i tasti del campo restano nel campo; Ctrl F, Ctrl H, F3 e Ctrl G li ha già presi la cornice (menus.js, prima di tutti) */
    });
    el.addEventListener('click', (e) => {
      const x = e.target.closest('[data-f], [data-o]'); if (!x || x.disabled) return;
      if (x.dataset.o) { ctToggle(x.dataset.o); return; }
      const k = x.dataset.f;
      if (k === 'prev') ctStep(p, -1); else if (k === 'next') ctStep(p, 1); else if (k === 'close') ctClose(p);
      else if (k === 'one') ctReplace(p, false); else if (k === 'all') ctReplace(p, true); else if (k === 'rep') ctRepRow(p, $('.of-fr2', el).hidden);
    });
    /* il testo cambia (si scrive, si apre un interruttore, si passa a Sorgente): si cerca di nuovo, tenendo il posto */
    f.mo = new MutationObserver((recs) => {
      if (f.busy || recs.every((r) => (f.layer && f.layer.contains(r.target)) || f.el.contains(r.target))) return;
      clearTimeout(f.mt); f.mt = setTimeout(() => { if (p.ct === f) ctRun(p, true); }, 150);
    });
    f.mo.observe(sc, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['class', 'hidden', 'open'] });
    f.ro = new ResizeObserver(() => { cancelAnimationFrame(f.raf); f.raf = requestAnimationFrame(() => { if (p.ct === f) ctMarks(p); }); });
    f.ro.observe(sc); f.ro.observe(host); const page = ctRoot(p); if (page) f.ro.observe(page);
    ctOptSync(f);
    spring(el, 'snap', (v) => ({ opacity: o01(v * 1.5), transform: `translateY(${-8 * (1 - v)}px)` }));
    if (!pre && CT.last) { q.value = CT.last; f.q = CT.last; }   /* la ricerca di prima, già scelta: si scrive sopra o si va avanti con Invio */
  }
  ctSync(p); if (!p.ct) return false;
  if (rep && ctCanRep(p)) ctRepRow(p, true); else rep = false;
  const q = $('.ct-q', f.el);
  if (pre) { q.value = pre; f.q = pre; CT.last = pre; ctRun(p); } else if (f.q && !f.hits.length && f.i < 0) ctRun(p);
  if (!rep || !q.value) { q.focus({ preventScroll: true }); q.select(); }   /* Ctrl H con «trova» vuoto: prima si scrive che cosa cercare */
  tfDodge(); return true;
}
/* i tasti della cornice (menus.js): i comandi della scheda Scorciatoie, così si cambiano da lì (keys.js) */
const CT_CMD = { 'shell.doc.search': 'f', 'shell.doc.replace': 'h', 'shell.doc.find.next': 'next', 'shell.doc.find.prev': 'prev' };
const ctKeyOf = (cmd) => CT_CMD[cmd] || null;
function ctKey(p, k) {
  if (!ctCan(p)) return false;
  if (k === 'f' || k === 'h') return ctOpen(p, k === 'h');
  if (!p.ct) return ctOpen(p, false);
  ctStep(p, k === 'prev' ? -1 : 1); return true;
}
/* chi scrive nella nota dopo una sostituzione: «Annulla» del messaggio non vale più */
document.addEventListener('input', (e) => { if (e.target.closest && e.target.closest('#blocks') && !PANES.some((p) => p.ct && p.ct.busy)) CT.stamp++; }, true);
function ctApi() {
  const P = () => FOCUS;
  return {
    open: (rep) => ctOpen(P(), !!rep), opt: (k, v) => setPut(`editor.find.${k}`, !!v), close: () => ctClose(P()), step: (d) => ctStep(P(), d), replace: (all) => ctReplace(P(), !!all),
    st: () => { const f = P().ct; if (!f) return { aperta: false };
      return { aperta: true, q: $('.ct-q', f.el).value, conta: $('.of-fn', f.el).textContent, n: f.hits.length, i: f.i, bad: f.bad, sostituisci: !$('.of-fr2', f.el).hidden, rep: !$('[data-f="rep"]', f.el).hidden,
        uno: !$('[data-f="one"]', f.el).disabled, opt: ctOpts(), cur: f.hits[f.i] ? f.hits[f.i].r.toString() : '', primi: f.hits.slice(0, 8).map((h) => h.r.toString()),
        perche: f.hits.map(ctWhy).filter(Boolean).reduce((a, k) => ({ ...a, [k]: (a[k] || 0) + 1 }), {}), fuoco: document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.className) }; },
  };
}
