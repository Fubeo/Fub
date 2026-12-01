/* ——— v60: adattatore SVG sul motore unificato a schede personalizzabili e riquadri ridimensionabili ———
   Mantiene le molle SVB_SPRINGS (condivise da tutti gli editor), la risoluzione degli strumenti/comandi SVG
   (Completo e Semplice), la banda di stato in fondo (svbBandWhat) e i punti di chiamata compatibili
   (svbSync, svbClosePop, svbCloseCust, svbTogglePin, svbSetFavOn, svbOpenCust, svbApi). */

const SVB_DEFAULTS = [
  'act:undo', 'act:redo', 'sep',
  'tool:selection', 'tool:pen', 'tool:rectangle', 'tool:eraser', 'tool:type', 'sep',
  'tog:grid',
];

/* ——— molla elastica dedicata all'esplosione (integrazione Eulero a 480 Hz come core.js) ——— */
const SVB_SPRINGS = { bloom: [460, 27], tile: [560, 31] };
const svbSpringCache = {};
function svbSamples(name) {
  if (svbSpringCache[name]) return svbSpringCache[name];
  const [k, c] = SVB_SPRINGS[name], h = 1 / 480, out = [0];
  let x = 0, vel = 0;
  for (let i = 1; i <= 120; i++) {
    for (let s = 0; s < 8; s++) { vel += (-k * (x - 1) - c * vel) * h; x += vel * h; }
    if (Math.abs(x - 1) < 0.001 && Math.abs(vel) < 0.02) break;
    out.push(x);
  }
  out.push(1);
  return (svbSpringCache[name] = out);
}
function svbSpring(el, name, pose, opts = {}) {
  if (reduced() || !el) return null;
  const vals = svbSamples(name);
  const o = { ...opts };
  if (o.delay) o.delay *= SLOW;
  return el.animate(vals.map(pose), { duration: (vals.length - 1) * 1000 / 60 * SLOW, easing: 'linear', ...o });
}

/* corrispondenza fra strumenti di Completo e Semplice: cambiare spazio non svuota i preferiti */
const SVB_FULL_TO_SIMPLE = {
  selection: 'select', groupSelection: 'select', hand: 'hand',
  rectangle: 'rect', roundedRectangle: 'rrect', ellipse: 'ellipse',
  polygon: 'poly', star: 'star', lineSegment: 'line',
  pen: 'pen', pencil: 'pen', ink: 'pen', paintbrush: 'pen',
  blobBrush: 'mark', eraser: 'eraser', type: 'text', eyedropper: 'drop',
};
const SVB_SIMPLE_TO_FULL = {
  select: 'selection', hand: 'hand', rect: 'rectangle', rrect: 'roundedRectangle',
  ellipse: 'ellipse', poly: 'polygon', star: 'star', line: 'lineSegment',
  pen: 'pen', mark: 'blobBrush', eraser: 'eraser', text: 'type', drop: 'eyedropper',
};

function svbCanonTool(toolId, full) {
  if (full) {
    if (SVK6[toolId]) return toolId;
    const mapped = SVB_SIMPLE_TO_FULL[toolId];
    return mapped && SVK6[mapped] ? mapped : null;
  }
  if (SVK_TOOLS[toolId]) return toolId;
  const mapped = SVB_FULL_TO_SIMPLE[toolId];
  return mapped && SVK_TOOLS[mapped] ? mapped : null;
}

function svbNormId(id) {
  if (!id || !id.startsWith('tool:')) return id;
  const t = id.slice(5);
  return SVB_SIMPLE_TO_FULL[t] ? 'tool:' + SVB_SIMPLE_TO_FULL[t] : id;
}

/* ——— risoluzione di qualsiasi voce SVG (strumenti, cronologia, azioni, vista) ——— */
const SVB_CMD_META = [
  ['edit.duplicate', 'Duplica', 'svx-dup'],
  ['edit.clear', 'Elimina', 'trash'],
  ['object.group', 'Raggruppa', 'box'],
  ['object.ungroup', 'Separa', 'layers'],
  ['object.arrange.bringToFront', 'In primo piano', 'al-top'],
  ['object.arrange.bringForward', 'Porta avanti', 'caret-up'],
  ['object.arrange.sendBackward', 'Porta indietro', 'caret-down'],
  ['object.arrange.sendToBack', 'In fondo', 'al-bottom'],
  ['align.horizontalLeft', 'Allinea a sinistra', 'al-left'],
  ['align.horizontalCenter', 'Centra orizz.', 'al-center'],
  ['align.horizontalRight', 'Allinea a destra', 'al-right'],
  ['align.verticalTop', 'Allinea in alto', 'al-top'],
  ['align.verticalCenter', 'Centra vert.', 'al-mid'],
  ['align.verticalBottom', 'Allinea in basso', 'al-bottom'],
  ['object.rotate', 'Ruota…', 'svx-rot'],
  ['object.lock', 'Blocca', 'lock'],
  ['object.hide', 'Nascondi', 'eyeoff'],
  ['object.unlockAll', 'Sblocca tutto', 'unlock'],
  ['object.showAll', 'Mostra tutto', 'eye'],
  ['select.all', 'Seleziona tutto', 'max'],
  ['select.inverse', 'Inverti scelta', 'replace'],
  ['select.same.appearance', 'Scegli uguali', 'filter'],
];
const SVB_CMD_MAP = new Map(SVB_CMD_META.map(([id, label, icon]) => [id, { label, icon }]));

function svbResolve(v, rawId, iconSize = 16) {
  const full = svzFull(), H = SVG_HAND, d = v.d, dead = !!d.err || !d.good;
  if (rawId === 'sep') return { id: 'sep', isSep: true, label: 'Separatore' };

  if (rawId === 'act:undo') return { id: rawId, group: 'hist', label: 'Annulla', fullLabel: 'Annulla', key: 'Ctrl Z', icon: ic('undo', iconSize), on: false, disabled: !d.undo.length, isAction: true, run: () => svkUndo(v) };
  if (rawId === 'act:redo') return { id: rawId, group: 'hist', label: 'Ripeti', fullLabel: 'Ripeti', key: 'Ctrl Maiusc Z', icon: ic('redo', iconSize), on: false, disabled: !d.redo.length, isAction: true, run: () => svkRedo(v) };
  if (rawId === 'act:fs') {
    const st = H.style;
    const c1 = st.fill === 'vuoto' ? 'transparent' : svkInk(st.f || st.c, v);
    const c2 = st.sn ? 'transparent' : svkInk(st.c, v);
    return {
      id: rawId, group: 'hist', label: 'Colori', fullLabel: 'Riempimento e contorno', key: '',
      icon: ic('drop', iconSize), isFs: true, on: false, disabled: dead, isAction: true, opensPop: true,
      fsVars: { '--c1': c1, '--c2': c2 },
      fsHtml: full
        ? `<i class="svz-fs-f"${st.fill === 'vuoto' ? ' data-none=""' : ''}></i><i class="svz-fs-s"${st.sn ? ' data-none=""' : ''}></i>`
        : `<i class="svb-fs-dot"></i>`,
      run: (b) => svzColorPop(v, b, full),
    };
  }
  if (rawId === 'act:split') return { id: rawId, group: 'hist', label: 'Sorgente', fullLabel: 'Sorgente accanto', key: 'Ctrl U', icon: ic('code', iconSize), on: !!v.split, disabled: false, isAction: true, run: () => { svvSplit(v); svbSync(v); } };
  if (rawId === 'act:search') return { id: rawId, group: 'hist', label: 'Cerca', fullLabel: 'Cerca strumento o comando', key: 'Ctrl /', icon: ic('search', iconSize), on: false, disabled: false, isAction: true, opensPop: true, run: (b) => svzSearch(v, b) };
  if (rawId === 'act:menu') return { id: rawId, group: 'hist', label: 'Menu', fullLabel: 'Menu del disegno', key: '', icon: ic('menu', iconSize), on: false, disabled: dead, isAction: true, opensPop: true, run: (b) => svzMenu(v, b) };
  if (rawId === 'act:ws') return { id: rawId, group: 'hist', label: full ? 'Semplice' : 'Completo', fullLabel: full ? 'Passa allo spazio Semplice' : 'Passa allo spazio Completo', key: '', icon: ic('settings', iconSize), on: false, disabled: false, isAction: true, run: () => setPut('draw.workspace', full ? 'simple' : 'full') };

  if (rawId.startsWith('tog:')) {
    const k = rawId.slice(4);
    if (k === 'grid') return { id: rawId, group: 'view', label: 'Griglia', fullLabel: 'Griglia', key: '#', icon: ic('gridlines', iconSize), on: !!SVX.grid.shown, disabled: dead, isAction: true, run: () => { svxGrid(v, !SVX.grid.shown); svbSync(v); } };
    if (k === 'snap') return { id: rawId, group: 'view', label: 'Aggancia', fullLabel: 'Aggancia alla griglia', key: '%', icon: ic('magnet', iconSize), on: !!SVX.grid.snap, disabled: dead, isAction: true, run: () => { svxSnap(v, !SVX.grid.snap, true); svbSync(v); } };
    if (k === 'guides') return { id: rawId, group: 'view', label: 'Guide', fullLabel: 'Guide sensibili', key: '', icon: ic('target', iconSize), on: !!SVX.guides, disabled: dead, isAction: true, run: () => { SVX.guides = !SVX.guides; svxMoreSync(); svzBandPaint(v); svkPaint(v); } };
    if (k === 'outline') return { id: rawId, group: 'view', label: 'Contorni', fullLabel: 'Solo i contorni', key: 'Ctrl Y', icon: ic('eye', iconSize), on: !!SVX.outline, disabled: dead, isAction: true, run: () => { svxOutline(v, !SVX.outline); svbSync(v); } };
  }

  if (rawId.startsWith('cmd:')) {
    const cid = rawId.slice(4);
    if (cid === 'view.fitAll') return { id: rawId, group: 'view', label: 'Adatta', fullLabel: 'Adatta al foglio', key: 'Maiusc 1', icon: ic('fit', iconSize), on: false, disabled: dead, isAction: true, run: () => svvFit(v, true) };
    if (cid === 'view.zoomIn') return { id: rawId, group: 'view', label: 'Zoom +', fullLabel: 'Ingrandisci', key: 'Ctrl +', icon: ic('plus', iconSize), on: false, disabled: dead, isAction: true, run: () => svvZoomStep(v, 1) };
    if (cid === 'view.zoomOut') return { id: rawId, group: 'view', label: 'Zoom −', fullLabel: 'Rimpicciolisci', key: 'Ctrl −', icon: ic('min', iconSize), on: false, disabled: dead, isAction: true, run: () => svvZoomStep(v, -1) };
    if (cid === 'view.actualSize') return { id: rawId, group: 'view', label: '100%', fullLabel: 'Zoom 100%', key: 'Ctrl 0', icon: ic('target', iconSize), on: false, disabled: dead, isAction: true, run: () => svvZoomTo(v, v.u, undefined, undefined, true) };
    const meta = SVB_CMD_MAP.get(cid);
    const row = SVZ_IXM.get(cid);
    if (!meta && !row) return null;
    const label = meta ? meta.label : row[1];
    const key = row ? row[4] : '';
    const iconName = meta ? meta.icon : 'bolt';
    const disabled = dead || (svzNeedSel(cid) && !v.sel.length);
    return {
      id: rawId, group: 'act', label, fullLabel: label, key,
      icon: ic(iconName, iconSize), on: false, disabled, isAction: true,
      run: () => {
        if (SVZ_DO[cid]) SVZ_DO[cid](v);
        else toast(`<b>${esc(label)}</b>: nell'app lo fa il Motore del disegno · qui si vede soltanto.`, { log: false });
      },
    };
  }

  if (rawId.startsWith('tool:')) {
    const tid = svbCanonTool(rawId.slice(5), full);
    if (!tid) return null;
    const T = svzT(tid, full, iconSize);
    if (!T) return null;
    const on = full ? SVZ.id === tid : H.tool === tid;
    return {
      id: 'tool:' + tid, group: 'tool', label: T.n, fullLabel: T.n, key: T.k,
      icon: T.icon, on, disabled: dead && tid !== 'hand', isAction: false,
      run: () => svzPick(v, tid),
    };
  }
  return null;
}

function svbCatalog(v) {
  const full = svzFull(), out = [];
  const push = (id) => { const it = svbResolve(v, id, 15); if (it) out.push(it); };
  ['act:undo', 'act:redo', 'act:fs', 'act:split', 'act:search', ...(full ? ['act:menu'] : []), 'act:ws'].forEach(push);
  if (full) {
    const first = [
      'selection', 'directSelection', 'groupSelection', 'lasso', 'magicWand',
      'pen', 'smart_pen', 'curvature', 'pencil', 'paintbrush',
      'rectangle', 'roundedRectangle', 'ellipse', 'polygon', 'star', 'lineSegment',
      'eraser', 'scissors', 'knife', 'rotate', 'reflect', 'scale', 'freeTransform',
      'type', 'hand', 'zoom', 'gradient', 'eyedropper',
    ];
    const seen = new Set();
    for (const id of [...first, ...Object.keys(SVK6)]) {
      if (seen.has(id) || !SVK6[id]) continue;
      seen.add(id);
      push('tool:' + id);
    }
  } else {
    ['select', 'hand', 'rect', 'rrect', 'ellipse', 'poly', 'star', 'line', 'arrow', 'pen', 'mark', 'eraser', 'text', 'drop'].forEach((id) => push('tool:' + id));
  }
  SVB_CMD_META.forEach(([cid]) => push('cmd:' + cid));
  ['tog:grid', 'tog:snap', 'tog:guides', ...(full ? ['tog:outline'] : []), 'cmd:view.fitAll', 'cmd:view.zoomIn', 'cmd:view.zoomOut', 'cmd:view.actualSize'].forEach(push);
  return out;
}

function svbBandWhat(v) {
  if (!v || !v.svzBand || !v.bar) return;
  let bw = $('.svb-band-what', v.svzBand);
  if (!bw) {
    bw = document.createElement('span');
    bw.className = 'svb-band-what';
    const grow = $('.grow', v.svzBand);
    if (grow) grow.before(bw); else v.svzBand.append(bw);
  }
  const w = $('.svv-what', v.bar);
  const txt = w ? w.textContent : '';
  if (bw.textContent !== txt) bw.textContent = txt;
}

/* deleghe compatibili verso fub-barre.js */
const svbCurFb = (v) => {
  const target = v || (FOCUS && FOCUS.svg);
  if (target && typeof fbAttachSvg === 'function') return fbAttachSvg(target);
  return typeof fbApi === 'function' ? fbApi().get('svg') : null;
};
const SVB = {
  get favOn() { const fb = svbCurFb(); return fb ? fb.st.favOn : true; },
  set favOn(val) { const fb = svbCurFb(); if (fb) fb.setFavOn(!!val); },
};
function svbSync(v) { const fb = svbCurFb(v); if (fb) fb.sync(); }
function svbClosePop(v, instant = false) { const fb = v && v._fb; if (fb) { fb.closeMore(instant); if (!fb.st.pinned) fb.closeRib(instant); } }
function svbCloseCust(v) { const fb = v && v._fb; if (fb) fb.closeCust(); }
function svbTogglePin(v, id) { const fb = svbCurFb(v); return fb ? fb.togglePin(id) : false; }
function svbSetFavOn(on) { const fb = svbCurFb(); if (fb) fb.setFavOn(on); }
function svbSetFavLabels(on) { const fb = svbCurFb(); if (fb) fb.setFavLabels(on); }
function svbOpenCust(v, anchor, mode = 'fav', tabId = null) { const fb = svbCurFb(v); if (fb) fb.openCust(anchor || fb.favAdd || fb.favBtn, mode, tabId); }
function svbGripExtraHtml() { const fb = svbCurFb(); return fb && typeof fbGripExtraHtml === 'function' ? fbGripExtraHtml(fb) : ''; }

function svbApi() {
  return {
    openCat: (id) => { const fb = svbCurFb(); if (!fb) return; if (!id) { fb.st.pinned = false; fb.closeRib(true); return; } fb.openRib(id, $(`[data-svb-head="${id}"]`, fb.catsEl), false); },
    openTab: (id) => { const fb = svbCurFb(); if (!fb) return; if (!id) { fb.st.pinned = false; fb.closeRib(true); return; } fb.openRib(id, $(`[data-svb-head="${id}"]`, fb.catsEl), false); },
    pinned: (on) => { const fb = svbCurFb(); if (fb) fb.setPinned(on); },
    favOn: (on) => svbSetFavOn(on),
    favLabels: (on) => svbSetFavLabels(on),
    togglePin: (id) => svbTogglePin(null, id),
    insertFavAt: (id, idx) => { const fb = svbCurFb(); if (fb) fb.insertFavAt(id, idx); },
    setBoxWidth: (tid, bid, w) => { const fb = svbCurFb(); if (fb) fb.setBoxWidth(tid, bid, w); },
    moveBox: (fromT, bid, toT) => { const fb = svbCurFb(); if (fb) fb.moveBoxToTab(fromT, bid, toT); },
    reset: () => { if (typeof fbApi === 'function') fbApi().reset('svg'); },
    openCust: (mode = 'fav', tid = null) => svbOpenCust(null, null, mode, tid),
    state: () => { const fb = svbCurFb(); return fb ? { favOn: fb.st.favOn, favLabels: fb.st.favLabels, pinned: fb.st.pinned, openTab: fb.st.openTab, items: fb.st.items.slice(), tabs: fbCloneTabs(fb.st.tabs) } : null; },
  };
}
