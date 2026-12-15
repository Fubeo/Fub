/* ——— l'editor dei documenti: l'astuccio e il vassoio (v31) ———
   Le sezioni sono quelle della barra multifunzione di Word, coi nomi e le scorciatoie del catalogo: Home, Inserisci,
   Disegna, Layout, Revisione, più Tabella e Oggetto quando servono. «Visualizza» non c'è perché le sue voci hanno già un
   posto in Fub: le tre viste nel selettore di modalità del pannello, lo zoom e la carta nel riquadro dello zoom.
   Ogni voce chiama un comando del modello (docx-cmd.js); qui non si tocca il documento.
   In un file che si legge soltanto (.rtf, .doc) i comandi che cambiano il testo sono spenti, e dicono perché. */

/* ——— l'astuccio del documento ———
   La scrittura a mano sta nello stesso astuccio del PDF, del disegno, di Excalidraw e della Lavagna: in basso al centro, o in
   piedi a sinistra o a destra, e il lato è uno per tutta l'app (`PDF_HAND.side`, dalla maniglia). Compare quando scegli «Disegna»
   nel vassoio, con in mano l'ultimo strumento usato (la penna la prima volta), e se ne va quando passi a un'altra sezione o
   alla Lettura: allora si torna a scrivere. Un secondo clic sulla penna o sull'evidenziatore apre penna, colore e spessore,
   come nel PDF: le sei penne, i colori, gli spessori e le penne salvate sono gli stessi (`INK_HAND`).
   Gli strumenti sono cinque: Seleziona, Penna, Evidenziatore, Gomma e Lazo. I tasti sono quelli del PDF (V, P, Maiusc P, E,
   Maiusc V) e valgono quando non stai scrivendo; con uno strumento in mano anche nel campo nascosto della tastiera, perché lì
   il cursore non lampeggia. Esc torna a scrivere.
   `k` è ciò che i pezzi dell'astuccio (pdk*) si aspettano: il palco è il corpo che non scorre, il fuoco va al foglio. */
const DXK_TOOLS = [['select', 'cursor', 'Seleziona', 'V', 'v'], ['pen', 'nib', 'Penna', 'P', 'p'], ['hi', 'highlighter', 'Evidenziatore', 'Maiusc P', 'Shift+p'], ['eraser', 'eraser', 'Gomma: toglie tratti interi', 'E', 'e'], ['lasso', 'lasso', 'Lazo', 'Maiusc V', 'Shift+v']];
const dxkLive = new Set();
const DX_BROKEN_OFF = 'il file non si apre: recupera il testo o riprova';
const dxNight = (d) => d.el.dataset.ink === 'dark';
function dxkMake(d) {
  const k = {
    d, el: d.el, stage: d.body, scroll: d.scroll, pop: null, popBy: null, inHand: () => d.tool, tint: (c) => (dxNight(d) ? ofNight(c) : c),
    take: (t) => dxkTool(k, t, true), styleBtn: () => $('[data-dxk="style"]', k.dock),
  };
  const dock = k.dock = document.createElement('div'); dock.className = 'pdk dxk'; dock.hidden = true; dock.dataset.side = PDF_HAND.side;
  dock.setAttribute('role', 'toolbar'); dock.setAttribute('aria-label', 'Scrivere a mano');
  const b = (x, cls = '') => `<button type="button" class="pdk-b${cls}" data-dxk="${x}"></button>`;
  dock.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta l'astuccio" aria-haspopup="dialog" data-tip="Sposta l'astuccio"></button><span class="pdk-g pdk-hist">${b('undo')}${b('redo')}</span><i class="pdk-sep pdk-hist"></i>`
    + `<span class="pdk-g">${b('select')}</span><i class="pdk-sep"></i><span class="pdk-g">${b('pen')}${b('hi')}${b('eraser')}${b('lasso')}</span><i class="pdk-sep"></i><span class="pdk-g">${b('style', ' pdk-style')}</span>`;
  d.body.append(dock);
  dock.addEventListener('click', (e) => dxkClick(k, e));
  dock.addEventListener('pointerdown', (e) => pdkGrip(k, e));
  d.el.addEventListener('pointerdown', (e) => { if (k.pop && !k.pop.contains(e.target) && !(k.popBy && k.popBy.contains(e.target))) pdkPopOff(k); }, true);
  /* i tasti sul foglio; quelli del campo della tastiera passano da dxKey, che chiede prima all'astuccio */
  d.body.addEventListener('keydown', (e) => { if (e.target !== d.ime) dxkKey(k, e); });
  return k;
}
function dxkPaint(k) {
  const d = k.d, H = PDF_HAND, dock = k.dock, g = pdkGroup(d.tool), tint = k.tint;
  dock.dataset.side = H.side; dock.dataset.tipside = pdkAside(); if (dock.hidden) delete d.el.dataset.dxk; else d.el.dataset.dxk = H.side;
  for (const b of $$('[data-dxk]', dock)) {
    const x = b.dataset.dxk; let sig, html, tip, on = null, off = false;
    if (x === 'undo' || x === 'redo') { sig = x; html = ic(x, 20); tip = x === 'undo' ? 'Annulla|Ctrl Z' : 'Ripeti|Ctrl Maiusc Z'; off = x === 'undo' ? !(d.hi > 0) : !(d.hi < d.hist.length - 1); }
    else if (x === 'style') {
      const st = g && H.style[g], c = st && (g === 'hi' ? st.c : tint(st.c)); off = !g;
      tip = g === 'pen' ? 'Penna, colore e spessore' : g ? 'Colore e spessore' : 'Questo strumento non ha un colore';
      sig = `style|${g}|${c || ''}|${st ? st.s : ''}|${INK_HAND.pen}`; html = pdkDot(g, st, c);
    } else {
      const T = DXK_TOOLS.find((t) => t[0] === x), c = x === 'pen' ? tint(H.style.pen.c) : x === 'hi' ? H.style.hi.c : '';
      const name = x === 'pen' ? pdkPenName('pen', PDK_TOOLS.pen) : T[2], icon = x === 'pen' ? pdkPenIcon('pen', PDK_TOOLS.pen) : T[1];
      on = (d.tool || 'select') === x; tip = `${name}|${T[3]}`; sig = `${x}|${c}|${x === 'pen' ? INK_HAND.pen : ''}`; html = (c ? pdkTrace(x, c) : '') + ic(icon, 20);
      b.setAttribute('aria-keyshortcuts', T[4]); if (c) b.setAttribute('aria-haspopup', 'dialog');
    }
    if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.innerHTML = html; }
    b.dataset.tip = tip; b.setAttribute('aria-label', tip.split('|')[0]); if (on !== null) b.setAttribute('aria-pressed', String(on)); b.disabled = off;
  }
  if (k._fbUnified) {
    k.dock.hidden = true;
    delete d.el.dataset.dxk;
    if (d._fb) d._fb.sync();
    if (k.pop) pdkPopFill(k);
    return;
  }
  if (typeof podSync === 'function') podSync(k, podSpecDocx(k));
  if (k.pop) pdkPopFill(k);
}
/* che cosa prende in mano un clic: Seleziona riporta il cursore nel testo, gli altri lasciano il fuoco al foglio (dove valgono i tasti) */
function dxkTool(k, x, kb) {
  const d = k.d; dxTool(d, x === 'select' ? null : x);
  if (x === 'select') { d.lastTool = 'select'; dxFocus(d); } else if (!kb) d.scroll.focus({ preventScroll: true });   /* chi ha scelto Seleziona, rientrando in Disegna la ritrova */
}
function dxkClick(k, e) {
  const grip = e.target.closest('.pdk-grip');
  if (grip) { if (k.dragged) { k.dragged = false; return; } pdkPop(k, grip, 'side', e.detail === 0); return; }
  const b = e.target.closest('[data-dxk]'); if (!b || b.disabled) return;
  const x = b.dataset.dxk, d = k.d, kb = e.detail === 0;
  if (x === 'undo' || x === 'redo') { pdkPopOff(k); dxUndo(d, x === 'undo' ? -1 : 1); return; }
  if (x === 'style') { pdkPop(k, b, 'style', kb); return; }
  if (d.tool === x && pdkGroup(x)) { pdkPop(k, b, 'style', kb); return; }   /* la penna che hai già in mano: penna, colore e spessore */
  dxkTool(k, x, kb);
}
/* vero se il tasto era dell'astuccio. Non lo sono: i tasti con Ctrl, Alt o Cmd; quelli scritti in un campo vero o in un
   riquadro; quelli del campo della tastiera quando non hai in mano niente (lì si scrive) */
function dxkKey(k, e) {
  const d = k.d, t = e.target;
  if ((!k._fbUnified ? k.dock.hidden : (!k._fbOn && !d.tool)) || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented) return false;
  if (t.closest && t.closest('input, select, .pdk-pop, .of-pop, .ink-sel')) return false;
  if (t.tagName === 'TEXTAREA' && (t !== d.ime || !d.tool)) return false;
  const stop = () => { e.preventDefault(); e.stopPropagation(); return true; };
  if ((e.key === 'Delete' || e.key === 'Backspace') && d.inkSel) { dxInkDel(d); return stop(); }
  const key = e.key.toLowerCase(), T = DXK_TOOLS.find((x) => x[4] === (e.shiftKey ? `Shift+${key}` : key));
  if (T) { dxkTool(k, T[0], false); return stop(); }
  if (e.key === 'Escape' && (k.pop || d.inkPlay || d.inkSel || d.tool)) {
    if (k.pop) pdkPopOff(k); else if (d.inkPlay) d.inkPlay.stop(); else if (d.inkSel) dxInkPick(d, null); else dxkTool(k, 'select');
    return stop();
  }
  return false;
}
/* l'astuccio c'è con «Disegna», fuori dalla Lettura e nei file che si possono cambiare */
function dxkShow(d, sec = d.bar && d.bar.section) {
  const k = d.k; if (!k) return; const on = sec === 'draw' && d.mode !== 'lettura' && !d.ro;
  if (k._fbUnified) {
    k.dock.hidden = true;
    if (d.mode === 'lettura' || d.ro) { pdkPopOff(k); if (d.tool) dxTool(d, null); else dxkPaint(k); }
    return;
  }
  if (on === !k.dock.hidden) return;
  k.dock.hidden = !on;
  /* il fuoco va al foglio, dove valgono V P E; resta sulle schede del vassoio solo se ci stai camminando con la tastiera */
  if (on) { const t = d.lastTool || 'pen'; dxTool(d, t === 'select' ? null : t); pdkEnter(k); const a = document.activeElement; if (!d.el.contains(a) || a === d.ime) d.scroll.focus({ preventScroll: true }); }
  else { pdkPopOff(k); if (d.tool) dxTool(d, null); else dxkPaint(k); }
  dxkRoom(d);
}
/* in piedi su un lato l'astuccio si prende una striscia del margine (docx.css): la pagina adattata si stringe quanto basta, così
   non finisce sotto né il foglio né i fumetti dei commenti; con lo zoom scelto a mano la pagina resta com'è e si sposta appena */
function dxkRoom(d) { if (!d.on) return; if (dxPaged(d) && d.zm !== 'free') d.z = dxFit(d, d.zm); dxLay(d); }

/* ——— il vassoio ——— */
function dxBarSpec(d) {
  const list = (b, items, o) => ofList(b, items, { back: () => dxBack(d), ...o });
  const colors = (b, o) => ofColors(b, { back: () => dxBack(d), ...o });
  const ob = (s) => (s.obj && d.objs[s.obj]) || null, kind = (s) => (ob(s) ? ob(s).k : '');
  const tb = (id, name, text, icon, pri = 6) => ({ id, name, text, icon, pri, run: () => dxTableOp(d, id) });
  const fmt = (id, name, key, glyph, gcls, pri) => ({ id, name, key, glyph, gcls, pri, on: (s) => s[id], run: () => dxFmt(d, id) });
  const al = (id, al, name, key, icon, pri) => ({ id, name, key, icon, pri, on: (s) => s.al === al, run: () => dxAlign(d, al) });
  const spec = {
    label: 'Strumenti del documento', state: () => d.st || {},
    onSection: (id) => dxkShow(d, id),
    left: [
      { id: 'undo', name: 'Annulla', key: 'Ctrl Z', icon: 'undo', off: (s) => !s.canUndo && 'niente da annullare', run: () => dxUndo(d, -1) },
      { id: 'redo', name: 'Ripeti', key: 'Ctrl Maiusc Z', icon: 'redo', off: (s) => !s.canRedo && 'niente da ripetere', run: () => dxUndo(d, 1) },
    ],
    sections: [
      { id: 'home', name: 'Home', icon: 'o-home', items: [
        { id: 'style', name: 'Stile', val: (s) => s.styleName || 'Normale', w: 124, pri: 8, open: (b) => dxStyleMenu(d, b) },
        /* sotto il nome, il gemello che lo disegna quando l'originale non c'è sul computer */
        { id: 'font', name: 'Tipo di carattere', val: (s) => s.font || 'Calibri', w: 120, pri: 3, open: (b) => list(b, DX_FONTS.map(([t, css, twin]) => ({ t, style: `font-family:${css};font-size:14.5px`, d: twin ? `si vede con ${twin}` : '', check: d.st.font === t, run: () => dxSetFont(d, t) })), { label: 'Tipo di carattere', w: 220 }) },
        { id: 'size', name: 'Dimensione carattere', val: (s) => (s.size ? String(s.size).replace('.', ',') : '11'), w: 50, pri: 6, open: (b) => list(b, DX_SIZES.map((n) => ({ t: String(n), check: d.st.size === n, run: () => dxSetSize(d, n) })), { label: 'Dimensione carattere', w: 84 }) },
        '|',
        fmt('b', 'Grassetto', 'Ctrl B', 'G', '', 9), fmt('i', 'Corsivo', 'Ctrl I', 'C', 'i', 9), fmt('u', 'Sottolineato', 'Ctrl U', 'S', 'u', 8), fmt('s', 'Barrato', 'Ctrl Maiusc X', 'ab', 's', 3),
        { id: 'sub', name: 'Pedice', key: 'Ctrl =', icon: 'x-sub', pri: 1, on: (s) => s.sub, run: () => dxFmt(d, 'sub') },
        { id: 'sup', name: 'Apice', key: 'Ctrl Maiusc =', icon: 'x-sup', pri: 1, on: (s) => s.sup, run: () => dxFmt(d, 'sup') },
        '|',
        { id: 'ink', name: 'Colore del testo', glyph: 'A', pri: 6, color: (s) => s.lastInk, run: () => dxInk(d, d.lastInk), arrow: (b) => colors(b, { label: 'Colore del testo', colors: OF_INK, none: 'Automatico', cur: d.lastInk, pick: (c) => dxInk(d, c) }) },
        { id: 'hl', name: 'Colore dell\'evidenziatore', icon: 'highlighter', pri: 7, color: (s) => s.lastHl, run: () => dxHl(d, d.lastHl), arrow: (b) => colors(b, { label: 'Colore dell\'evidenziatore', colors: OF_MARK, none: 'Nessun colore', cur: d.lastHl, pick: (c) => dxHl(d, c) }) },
        { id: 'clear', name: 'Cancella formattazione', icon: 'clear-format', pri: 2, run: () => dxClear(d) },
        '|',
        { id: 'ul', name: 'Elenco puntato', key: 'Ctrl Maiusc 8', icon: 'list-b', pri: 7, on: (s) => s.ul, run: () => dxList(d, 'ul') },
        { id: 'ol', name: 'Elenco numerato', key: 'Ctrl Maiusc 7', icon: 'list-n', pri: 6, on: (s) => s.ol, run: () => dxList(d, 'ol') },
        { id: 'ind-', name: 'Riduci rientro', key: 'Ctrl Maiusc M', icon: 'indent-less', pri: 2, off: (s) => !s.ind && 'il paragrafo è già al margine', run: () => dxIndent(d, -1) },
        { id: 'ind+', name: 'Aumenta rientro', key: 'Ctrl M', icon: 'indent-more', pri: 2, run: () => dxIndent(d, 1) },
        '|',
        al('al-l', 'left', 'Allinea a sinistra', 'Ctrl L', 'al-left', 5), al('al-c', 'center', 'Centra', 'Ctrl E', 'al-center', 5),
        al('al-r', 'right', 'Allinea a destra', 'Ctrl R', 'al-right', 4), al('al-j', 'justify', 'Giustifica', 'Ctrl J', 'al-just', 4),
        { id: 'ls', name: 'Interlinea', icon: 'spacing', pri: 3, menu: (s) => DX_SPACINGS.map((v) => ({ t: String(v).replace('.', ','), hint: { 1: 'Ctrl 1', 1.5: 'Ctrl 5', 2: 'Ctrl 2' }[v], check: s.ls === v, run: () => dxSpacing(d, v) })) },
      ] },
      { id: 'insert', name: 'Inserisci', icon: 'o-insert', items: [
        { id: 'table', name: 'Tabella', text: 'Tabella', icon: 'table', pri: 9, open: (b) => dxTablePick(d, b) },
        { id: 'img', name: 'Immagine', text: 'Immagine', icon: 'image', pri: 8, run: () => dxInsertImg(d) },
        { id: 'draw', name: 'Disegno', text: 'Disegno', icon: 'layers', pri: 7, menu: () => [{ h: 'Dal vault' }, ...Object.keys(N).filter((id) => isSvg(id) && !N[id].gone).map((id) => ({ t: N[id].t, d: N[id].info, i: 'layers', run: () => dxInsertObj(d, id) })), '-',
          { t: 'Nuovo disegno', d: 'Si apre accanto; poi lo metti qui da questo menu', i: 'pencil', run: () => svgNew({ path: N[d.id].path || [], beside: true }) }] },
        { id: 'shape', name: 'Forme', text: 'Forme', icon: 'shapes', pri: 6, menu: () => DX_SHAPES.map(([id, t, i]) => ({ t, i, run: () => dxInsertShape(d, id) })) },
        { id: 'box', name: 'Casella di testo', text: 'Casella', icon: 'box', pri: 4, run: () => dxInsertBox(d) },
        { id: 'eq', name: 'Equazione', text: 'Equazione', icon: 'equation', pri: 3, run: () => dxInsertEq(d) },
        { id: 'link', name: 'Link', key: 'Ctrl K', text: 'Link', icon: 'link', pri: 8, on: (s) => !!s.link, open: (b) => dxLinkPop(d, b) },
        '|',
        { id: 'fn', name: 'Nota a piè di pagina', key: 'Ctrl Alt F', text: 'Nota', icon: 'footnote', pri: 5, run: () => dxInsertNote(d, 'fn') },
        { id: 'en', name: 'Nota di chiusura', key: 'Ctrl Alt D', icon: 'footnote', pri: 2, run: () => dxInsertNote(d, 'en') },
        { id: 'pb', name: 'Interruzione di pagina', key: 'Ctrl ↵', text: 'Interruzione', icon: 'page-break', pri: 6, run: () => dxInsertBreak(d) },
        { id: 'toc', name: 'Sommario', text: 'Sommario', icon: 'toc', pri: 4, run: () => dxInsertToc(d) },
        { id: 'pfield', name: 'Numero di pagina qui', icon: 'page-num', pri: 1, run: () => dxInsertPnum(d) },
      ] },
      /* «Disegna»: gli strumenti stanno nell'astuccio in basso, che compare con la sezione (dxkShow); qui ciò che vale per tutti i segni */
      { id: 'draw', name: 'Disegna', icon: 'nib', items: [
        { id: 'k-play', name: 'Riproduci i segni', text: 'Riproduci', icon: 'replay', pri: 7, on: (s) => s.inkPlay, off: (s) => !s.inkN && 'non ci sono segni', run: () => dxInkReplay(d) },
        { id: 'k-shape', name: 'Trasforma in forma', text: 'Trasforma in forma', icon: 'shapes', pri: 6, off: (s) => !s.inkN && 'non ci sono segni', run: () => dxInkShapes(d) },
        '|',
        { id: 'k-auto', name: 'Forma automatica: tieni ferma la penna alla fine del segno', text: 'Forma automatica', icon: 'shape-auto', pri: 5, on: () => INK_HAND.auto, run: () => dxInkAuto(d) },
        { id: 'k-hide', name: 'Nascondi l\'inchiostro', text: 'Nascondi', icon: 'eyeoff', pri: 4, on: (s) => s.inkHide, off: (s) => !s.inkN && !s.inkHide && 'non ci sono segni', run: () => dxInkHide(d) },
      ] },
      { id: 'layout', name: 'Layout', icon: 'o-layout', items: [
        { id: 'marg', name: 'Margini', text: 'Margini', icon: 'margins', pri: 9, menu: () => DX_MARGINS.map(([id, t, , , , , dd]) => ({ t, d: dd, check: d.marg === id, run: () => dxSetup(d, { marg: id }) })) },
        { id: 'orient', name: 'Orientamento', text: 'Orientamento', icon: 'orient', pri: 7, menu: () => [{ t: 'Verticale', check: !d.land, run: () => dxSetup(d, { land: false }) }, { t: 'Orizzontale', check: d.land, run: () => dxSetup(d, { land: true }) }] },
        { id: 'paper', name: 'Dimensione', text: 'Dimensione', icon: 'paper', pri: 6, menu: () => DX_PAPER.map(([id, t, , , dd]) => ({ t, d: dd, check: d.paper === id, run: () => dxSetup(d, { paper: id }) })) },
        '|',
        { id: 'head', name: 'Intestazione', text: 'Intestazione', icon: 'page-head', pri: 5, on: (s) => s.head, open: (b) => dxRunning(d, b, 'head') },
        { id: 'foot', name: 'Piè di pagina', text: 'Piè di pagina', icon: 'page-foot', pri: 4, on: (s) => s.foot, open: (b) => dxRunning(d, b, 'foot') },
        { id: 'pnum', name: 'Numero di pagina', text: 'Numero', icon: 'page-num', pri: 3, menu: () => [['none', 'Nessuno'], ['center', 'In basso al centro'], ['right', 'In basso a destra'], ['of', '«Pagina 1 di 2»']].map(([id, t]) => ({ t, check: d.pnum === id, run: () => dxSetup(d, { pnum: id }) })) },
      ] },
      { id: 'review', name: 'Revisione', icon: 'o-review', items: [
        { id: 'track', name: 'Registra modifiche', text: 'Registra', icon: 'track', pri: 9, on: (s) => s.track, run: () => dxTrack(d) },
        '|',
        { id: 'rv-p', name: 'Revisione precedente', icon: 'caret-up', pri: 5, off: (s) => !s.revs && 'non ci sono revisioni', run: () => dxRevStep(d, -1) },
        { id: 'rv-n', name: 'Revisione successiva', icon: 'caret-down', pri: 6, off: (s) => !s.revs && 'non ci sono revisioni', run: () => dxRevStep(d, 1) },
        { id: 'rv-a', name: 'Accetta', text: 'Accetta', icon: 'check', pri: 8, off: (s) => !s.rev && 'porta il cursore su una revisione', run: () => dxRevHere(d, true) },
        { id: 'rv-r', name: 'Rifiuta', text: 'Rifiuta', icon: 'close', pri: 8, off: (s) => !s.rev && 'porta il cursore su una revisione', run: () => dxRevHere(d, false) },
        { id: 'rv-all', name: 'Tutte le revisioni', icon: 'more', pri: 4, plain: true, off: (s) => !s.revs && 'non ci sono revisioni', menu: () => [{ t: 'Accetta tutte le revisioni', i: 'check', run: () => dxResolve(d, dxRevs(d), true) }, { t: 'Rifiuta tutte le revisioni', i: 'close', run: () => dxResolve(d, dxRevs(d), false) }] },
        '|',
        { id: 'cm', name: 'Nuovo commento', key: 'Ctrl Alt M', text: 'Commento', icon: 'comment-add', pri: 7, off: (s) => !s.hasSel && 'seleziona prima il testo', run: () => dxCommentNew(d) },
      ] },
      { id: 'table', name: 'Tabella', icon: 'table', ctx: true, when: (s) => !!s.cell, items: [
        tb('tr-a', 'Inserisci riga sopra', 'Riga sopra', 'caret-up'), tb('tr-b', 'Inserisci riga sotto', 'Riga sotto', 'caret-down'),
        tb('tc-l', 'Inserisci colonna a sinistra', 'Colonna a sinistra', 'caret-left', 3), tb('tc-r', 'Inserisci colonna a destra', 'Colonna a destra', 'caret-right', 3),
        '|',
        { id: 'td-x', name: 'Elimina', text: 'Elimina', icon: 'trash', pri: 5, menu: () => [{ t: 'Elimina riga', run: () => dxTableOp(d, 'del-row') }, { t: 'Elimina colonna', run: () => dxTableOp(d, 'del-col') }, '-', { t: 'Elimina tabella', danger: true, i: 'trash', run: () => dxTableOp(d, 'del-tbl') }] },
      ] },
      /* una linguetta per tutti gli oggetti; i comandi sono quelli del tipo preso (`when`) */
      { id: 'obj', name: 'Oggetto', icon: 'image', ctx: true, when: (s) => !!ob(s), items: [
        ...DX_WRAPS.map(([mode, name, icon]) => ({ id: `ow-${mode}`, name, text: name.split(':')[0], icon, pri: mode === 'inline' || mode === 'square' ? 8 : 6, when: (s) => kind(s) !== 'eq', on: (s) => !!ob(s) && ob(s).wrap === mode, run: () => dxObjWrap(d, mode) })),
        '|',
        { id: 'o-fill', name: 'Riempimento', text: 'Riempimento', icon: 'bucket', pri: 5, when: (s) => kind(s) === 'tb' || (kind(s) === 'sh' && ob(s).shape !== 'line' && ob(s).shape !== 'arrow'), open: (b) => colors(b, { label: 'Riempimento', colors: OF_MARK, none: 'Nessun riempimento', cur: d.objs[d.obj].fill, pick: (c) => dxObjColor(d, 'fill', c) }) },
        { id: 'o-line', name: 'Contorno', text: 'Contorno', icon: 'pencil', pri: 5, when: (s) => kind(s) === 'tb' || kind(s) === 'sh', open: (b) => { const sh = d.objs[d.obj].k === 'sh'; colors(b, { label: 'Colore del contorno', colors: OF_INK, none: 'Nessun contorno', cur: d.objs[d.obj][sh ? 'c' : 'line'], pick: (c) => dxObjColor(d, sh ? 'c' : 'line', c) }); } },
        { id: 'o-eq', name: 'Modifica l\'equazione', text: 'Modifica', icon: 'equation', pri: 8, when: (s) => kind(s) === 'eq', open: (b) => dxEqEdit(d, b) },
        { id: 'o-ed', name: 'Modifica il disegno', text: 'Modifica', icon: 'pencil', pri: 7, when: (s) => kind(s) === 'svg', run: () => openBeside(d.objs[d.obj].src) },
        { id: 'o-alt', name: 'Testo alternativo', text: 'Testo alternativo', icon: 'text', pri: 4, when: (s) => kind(s) !== 'eq', open: (b) => dxObjAlt(d, b) },
        '|',
        { id: 'o-x', name: 'Elimina', icon: 'trash', pri: 4, run: () => dxObjDel(d) },
      ] },
    ],
    right: [
      { id: 'find', name: 'Trova e sostituisci', key: 'Ctrl F', icon: 'search', run: () => dxFindOpen(d) },
      { id: 'zoom', name: 'Zoom e carta', label: true, cls: 'of-zb', open: (b) => dxZoomBox(d, b) },
    ],
  };
  /* un file che si legge soltanto: i comandi che lo cambierebbero restano al loro posto, spenti, e dicono perché */
  for (const sec of spec.sections) for (const it of sec.items) {
    if (it === '|') continue; const own = it.off;
    it.off = (s) => (s.broken ? DX_BROKEN_OFF : s.ro ? 'il file si legge soltanto: salvane una copia .docx' : own ? own(s) : false);
  }
  /* un file che non si apre: non c'è niente da cambiare, cercare o ingrandire; la barra resta al suo posto, spenta, senza stati premuti né valori */
  for (const it of [...spec.sections.flatMap((s) => s.items), ...spec.right]) {
    if (it === '|') continue; const { off, on, val, color } = it;
    if (!spec.sections.some((s) => s.items.includes(it))) it.off = (s) => (s.broken ? DX_BROKEN_OFF : off ? off(s) : false);
    if (on) it.on = (s) => !s.broken && on(s);
    if (val) it.val = (s) => (s.broken ? '—' : val(s));
    if (color) it.color = (s) => (s.broken ? '' : color(s));
  }
  return spec;
}
