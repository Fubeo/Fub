/* ——— il foglio di calcolo: il vassoio ———
   Le sezioni sono le schede della barra multifunzione vera (editors/grid/ribbon): Home, Inserisci, Formule, Dati,
   Revisione, Visualizza, più «Tabella» quando la cella sta in una tabella. I nomi dei comandi e le scorciatoie sono
   quelli del catalogo. «Layout di pagina» non c'è: qui non si stampa. Ciò che manca è scritto negli appunti. */
function xlBarSpec(x) {
  const back = () => xlBack(x), sty = (patch) => () => xlStyle(x, patch), noNum = (s) => !s.num && 'la cella non contiene un numero';
  const al = (id, name, icon, v, pri) => ({ id, name, icon, pri, on: (s) => s.al === v, run: () => xlStyle(x, { al: x.st.al === v ? null : v }) });
  const va = (id, name, icon, v) => ({ id, name, icon, pri: 2, on: (s) => s.va === v, run: sty({ va: v === 'mid' ? null : v }) });
  const sums = (b) => ofList(b, [...[['SOMMA', 'Somma'], ['MEDIA', 'Media'], ['CONTA.NUMERI', 'Conta numeri'], ['MAX', 'Max'], ['MIN', 'Min']].map(([fn, t]) => ({ t, d: fn, run: () => xlAutoSum(x, fn) })), '-', { t: 'Altre funzioni…', hint: 'Maiusc F3', run: () => xlFnPop(x) }], { label: 'Somma automatica', w: 232, keep: true, back });
  const sum = (id) => ({ id, name: 'Somma automatica', key: 'Alt =', icon: 'sigma', pri: 7, split: true, arrowTip: 'Media, conteggio, massimo, minimo', run: () => xlAutoSum(x), arrow: sums });
  const borders = () => [['bottom', 'Bordo inferiore'], ['top', 'Bordo superiore'], ['left', 'Bordo sinistro'], ['right', 'Bordo destro'], 0, ['none', 'Nessun bordo', 'Ctrl Maiusc -'], ['all', 'Tutti i bordi'], ['outside', 'Bordi esterni', 'Ctrl Maiusc 7'], ['thick', 'Bordo esterno spesso'], 0, ['bottom2', 'Bordo inferiore doppio'], ['bottomThick', 'Bordo inferiore spesso'], ['topbottom', 'Bordo superiore e inferiore']].map((b) => (b ? { t: b[1], hint: b[2], run: () => xlBorders(x, b[0]) } : '-'));
  const freeze = (s) => [{ t: 'Blocca riquadri', d: 'Le righe sopra la cella e le colonne alla sua sinistra', run: () => xlFreeze(x, 'sel') }, { t: 'Blocca riga superiore', run: () => xlFreeze(x, 'row') }, { t: 'Blocca prima colonna', run: () => xlFreeze(x, 'col') }, '-', { t: 'Sblocca riquadri', off: !s.frozen, run: () => xlFreeze(x, 'off') }];
  return {
    label: 'Strumenti del foglio di calcolo', state: () => x.st || {},
    left: [
      { id: 'undo', name: 'Annulla', key: 'Ctrl Z', icon: 'undo', off: (s) => !s.canUndo && 'niente da annullare', run: () => xlUndo(x, -1) },
      { id: 'redo', name: 'Ripeti', key: 'Ctrl Y', icon: 'redo', off: (s) => !s.canRedo && 'niente da ripetere', run: () => xlUndo(x, 1) },
    ],
    sections: [
      { id: 'home', name: 'Home', icon: 'o-home', items: [
        { id: 'fmt', name: 'Formato numero', val: (s) => (XL_FMT.find((f) => f[0] === s.fmt) || XL_FMT[0])[1], w: 106, pri: 8, open: (b) => ofList(b, XL_FMT.map(([id, t, ex]) => ({ t, d: ex, check: x.st.fmt === id, run: sty({ fmt: id === 'gen' ? null : id, dec: null }) })), { label: 'Formato numero', w: 240, keep: true, back }) },
        { id: 'cur', name: 'Formato numeri contabilità', icon: 'currency', pri: 6, on: (s) => s.fmt === 'cur', run: () => xlStyle(x, x.st.fmt === 'cur' ? { fmt: null, dec: null } : { fmt: 'cur', dec: null }) },
        { id: 'pct', name: 'Stile percentuale', key: 'Ctrl Maiusc 5', icon: 'percent', pri: 5, on: (s) => s.fmt === 'pct', run: () => xlStyle(x, x.st.fmt === 'pct' ? { fmt: null, dec: null } : { fmt: 'pct', dec: null }) },
        { id: 'dec+', name: 'Aumenta decimali', icon: 'dec-more', pri: 3, off: noNum, run: () => xlDec(x, 1) },
        { id: 'dec-', name: 'Diminuisci decimali', icon: 'dec-less', pri: 3, off: noNum, run: () => xlDec(x, -1) },
        '|',
        { id: 'b', name: 'Grassetto', key: 'Ctrl B', glyph: 'G', pri: 9, on: (s) => s.b, run: () => xlToggle(x, 'b') },
        { id: 'i', name: 'Corsivo', key: 'Ctrl I', glyph: 'C', gcls: 'i', pri: 8, on: (s) => s.i, run: () => xlToggle(x, 'i') },
        { id: 'u', name: 'Sottolineato', key: 'Ctrl U', glyph: 'S', gcls: 'u', pri: 6, on: (s) => s.u, run: () => xlToggle(x, 'u') },
        { id: 's', name: 'Barrato', key: 'Ctrl 5', glyph: 'ab', gcls: 's', pri: 1, on: (s) => s.s, run: () => xlToggle(x, 'st') },
        '|',
        { id: 'ink', name: 'Colore carattere', glyph: 'A', pri: 6, color: (s) => s.lastInk, run: () => xlStyle(x, { c: x.lastInk }), arrow: (b) => ofColors(b, { label: 'Colore carattere', colors: OF_INK, none: 'Automatico', cur: x.lastInk, pick: (c) => { if (c) x.lastInk = c; xlStyle(x, { c: c || null }); xlRead(x); }, back }) },
        { id: 'fill', name: 'Colore riempimento', icon: 'bucket', pri: 7, color: (s) => s.lastFill, run: () => xlStyle(x, { bg: x.lastFill }), arrow: (b) => ofColors(b, { label: 'Colore riempimento', colors: OF_FILL, none: 'Nessun riempimento', cur: x.lastFill, pick: (c) => { if (c) x.lastFill = c; xlStyle(x, { bg: c || null }); xlRead(x); }, back }) },
        { id: 'bord', name: 'Bordi', icon: 'cell-borders', pri: 5, menu: borders },
        '|',
        al('al-l', 'Allinea a sinistra', 'al-left', 'left', 5), al('al-c', 'Allinea al centro', 'al-center', 'center', 5), al('al-r', 'Allinea a destra', 'al-right', 'right', 4),
        va('va-t', 'Allinea in alto', 'al-top', 'top'), va('va-m', 'Allinea al centro verticalmente', 'al-mid', 'mid'), va('va-b', 'Allinea in basso', 'al-bottom', 'bottom'),
        { id: 'wrap', name: 'Testo a capo', icon: 'wrap', pri: 4, on: (s) => s.wrap, run: () => xlToggle(x, 'wrap') },
        '|',
        { id: 'cond', name: 'Formattazione condizionale', icon: 'data-bars', pri: 6, open: (b) => xlCondPop(x, b) },
        { id: 'tstyle', name: 'Formatta come tabella', icon: 'table-style', pri: 5, open: (b) => xlTablePop(x, b) },
        '|',
        { id: 'ins', name: 'Inserisci', icon: 'row-add', pri: 4, menu: () => [{ t: 'Inserisci righe foglio', run: () => xlStruct(x, 'row', false) }, { t: 'Inserisci colonne foglio', run: () => xlStruct(x, 'col', false) }, '-', { t: 'Inserisci foglio', i: 'plus', run: () => xlSheetAdd(x) }] },
        { id: 'del', name: 'Elimina', icon: 'trash', pri: 3, menu: () => [{ t: 'Elimina righe foglio', run: () => xlStruct(x, 'row', true) }, { t: 'Elimina colonne foglio', run: () => xlStruct(x, 'col', true) }, '-', { t: 'Elimina foglio', i: 'trash', danger: true, off: x.wb.sheets.length < 2, run: () => xlSheetDrop(x, x.wb.active) }] },
        { id: 'cells', name: 'Formato', icon: 'cell-size', text: 'Formato', pri: 2, menu: () => [{ t: 'Adatta altezza righe', run: () => xlAutoFit(x, 'row') }, { t: 'Adatta larghezza colonne', run: () => xlAutoFit(x, 'col') }, '-', { t: 'Nascondi righe', hint: 'Ctrl 9', run: () => xlHide(x, 'row', true) }, { t: 'Nascondi colonne', hint: 'Ctrl 0', run: () => xlHide(x, 'col', true) }, { t: 'Scopri righe', hint: 'Ctrl Maiusc 9', run: () => xlHide(x, 'row', false) }, { t: 'Scopri colonne', hint: 'Ctrl Maiusc 0', run: () => xlHide(x, 'col', false) }, '-', { t: 'Rinomina foglio', i: 'pencil', run: () => xlSheetRename(x, x.wb.active) }, { t: 'Colore linguetta scheda', i: 'drop', run: () => xlSheetColor(x, x.wb.active, $(`.xl-st[data-si="${x.wb.active}"]`, x.tabs)) }] },
        '|',
        sum('sum'),
        { id: 'sortf', name: 'Ordina e filtra', icon: 'sort', pri: 6, menu: (s) => [{ t: 'Ordina dalla A alla Z', i: 'sort-az', run: () => xlSort(x, 1) }, { t: 'Ordina dalla Z alla A', i: 'sort-za', run: () => xlSort(x, -1) }, '-', { t: 'Filtro', i: 'filter', hint: 'Ctrl Maiusc L', check: !!s.filter, run: () => xlFilterToggle(x) }, { t: 'Cancella', d: s.filtered ? '' : 'Nessuna colonna è filtrata', off: !s.filtered, run: () => xlFilterClear(x) }] },
        { id: 'clear', name: 'Cancella', icon: 'eraser', pri: 3, menu: () => [{ t: 'Cancella tutto', run: () => xlClear(x, 'all') }, { t: 'Cancella formati', run: () => xlClear(x, 'formats') }, { t: 'Cancella contenuto', hint: 'Canc', run: () => xlClear(x, 'content') }, { t: 'Cancella commenti e note', run: () => xlClear(x, 'comments') }] },
        { id: 'paint', name: 'Copia formato', icon: 'painter', pri: 4, on: (s) => s.paint, run: () => xlPaintOn(x) },
      ] },
      { id: 'insert', name: 'Inserisci', icon: 'o-insert', items: [
        { id: 'i-table', name: 'Tabella', text: 'Tabella', icon: 'table', pri: 9, off: (s) => s.table && 'la cella è già in una tabella', run: () => xlTableMake(x, 0) },
        { id: 'i-chk', name: 'Casella di controllo', text: 'Casella di controllo', icon: 'task', pri: 7, on: (s) => s.chk, run: () => xlCheckIns(x) },
        '|',
        { id: 'i-fn', name: 'Inserisci funzione', key: 'Maiusc F3', text: 'Funzione', icon: 'fn-add', pri: 8, open: (b) => xlFnPop(x, b) },
        { id: 'i-sym', name: 'Simbolo', text: 'Simbolo', icon: 'omega', pri: 5, open: (b) => xlSymbolPop(x, b) },
        '|',
        { id: 'i-cm', name: 'Nuovo commento', key: 'Maiusc F2', text: 'Commento', icon: 'comment-add', pri: 6, run: () => xlCommentPop(x) },
      ] },
      { id: 'formulas', name: 'Formule', icon: 'fx', items: [
        { id: 'f-fn', name: 'Inserisci funzione', key: 'Maiusc F3', text: 'Inserisci funzione', icon: 'fn-add', pri: 9, open: (b) => xlFnPop(x, b) },
        sum('f-sum'),
        '|',
        ...XL_CATS.map((c, i) => ({ id: `f-c${i}`, name: c, text: c, pri: 6 - i, plain: false, open: (b) => xlFnPop(x, b, c) })),
        '|',
        { id: 'f-show', name: 'Mostra formule', text: 'Mostra formule', icon: 'show-fx', pri: 7, on: (s) => s.showF, run: () => xlShowF(x) },
        { id: 'f-calc', name: 'Calcola ora', key: 'F9', text: 'Calcola ora', icon: 'restore', pri: 2, run: () => xlCalcNow(x) },
      ] },
      { id: 'data', name: 'Dati', icon: 'o-data', items: [
        { id: 'd-az', name: 'Ordina dalla A alla Z', icon: 'sort-az', pri: 8, run: () => xlSort(x, 1) },
        { id: 'd-za', name: 'Ordina dalla Z alla A', icon: 'sort-za', pri: 8, run: () => xlSort(x, -1) },
        '|',
        { id: 'd-filter', name: 'Filtro', key: 'Ctrl Maiusc L', text: 'Filtro', icon: 'filter', pri: 9, on: (s) => s.filter, run: () => xlFilterToggle(x) },
        { id: 'd-clear', name: 'Cancella', text: 'Cancella', icon: 'filter-off', pri: 6, off: (s) => !s.filtered && 'nessuna colonna è filtrata', run: () => xlFilterClear(x) },
        '|',
        { id: 'd-dup', name: 'Rimuovi duplicati', icon: 'dedupe', text: 'Rimuovi duplicati', pri: 5, run: () => xlDedupe(x) },
      ] },
      { id: 'review', name: 'Revisione', icon: 'o-review', items: [
        { id: 'r-new', name: 'Nuovo commento', key: 'Maiusc F2', text: 'Nuovo commento', icon: 'comment-add', pri: 9, run: () => xlCommentPop(x) },
        { id: 'r-del', name: 'Elimina', text: 'Elimina', icon: 'trash', pri: 6, off: (s) => !s.cm && 'la cella non ha un commento', run: () => xlCommentDel(x) },
        '|',
        { id: 'r-prev', name: 'Commento precedente', icon: 'caret-up', pri: 5, off: (s) => !s.cms && 'il foglio non ha commenti', run: () => xlCommentStep(x, -1) },
        { id: 'r-next', name: 'Commento successivo', icon: 'caret-down', pri: 5, off: (s) => !s.cms && 'il foglio non ha commenti', run: () => xlCommentStep(x, 1) },
      ] },
      { id: 'view', name: 'Visualizza', icon: 'eye', items: [
        { id: 'v-freeze', name: 'Blocca riquadri', text: 'Blocca riquadri', icon: 'freeze-panes', pri: 9, on: (s) => s.frozen, menu: freeze },
        '|',
        { id: 'v-grid', name: 'Griglia', text: 'Griglia', icon: 'gridlines', pri: 7, on: (s) => s.grid, run: () => xlViewSet(x, 'grid') },
        { id: 'v-heads', name: 'Intestazioni', text: 'Intestazioni', icon: 'heads', pri: 6, on: (s) => s.heads, run: () => xlViewSet(x, 'heads') },
        '|',
        { id: 'v-zsel', name: 'Zoom selezione', text: 'Zoom selezione', icon: 'fit', pri: 5, run: () => xlZoomSel(x) },
      ] },
      { id: 'table', name: 'Tabella', icon: 'table', ctx: true, when: (s) => !!s.table, items: [
        { id: 't-head', name: 'Riga di intestazione', icon: 'row-head', text: 'Intestazione', pri: 8, on: (s) => s.table && s.table.head, run: () => xlTableSet(x, 'head') },
        { id: 't-total', name: 'Riga totale', icon: 'row-total', text: 'Totale', pri: 9, on: (s) => s.table && s.table.total, run: () => xlTableSet(x, 'total') },
        { id: 't-band', name: 'Righe alternate evidenziate', icon: 'rows-band', text: 'Alternate', pri: 7, on: (s) => s.table && s.table.band, run: () => xlTableSet(x, 'band') },
        '|',
        { id: 't-style', name: 'Stili veloci', icon: 'table-style', pri: 8, open: (b) => xlTablePop(x, b) },
        '|',
        { id: 't-dup', name: 'Rimuovi duplicati', icon: 'dedupe', text: 'Rimuovi duplicati', pri: 4, run: () => xlDedupe(x) },
        { id: 't-drop', name: 'Converti in intervallo', text: 'Converti in intervallo', pri: 3, run: () => xlTableDrop(x) },
      ] },
    ],
    right: [
      { id: 'find', name: 'Trova e sostituisci', key: 'Ctrl F', icon: 'search', run: () => xlFindOpen(x) },
      { id: 'zoom', name: 'Zoom', label: true, cls: 'of-zb', open: (b) => xlZoomBox(x, b) },
    ],
  };
}
