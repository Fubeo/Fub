/* ——— v52: astuccio a riquadri che esplodono ———
   Le differenze dall'app, ognuna col suo perché:
   · Proposta del simulatore (v52): nell'app oggi gli astucci di disegno (SVG, PDF, Excalidraw,
     Documento › Disegna, Lavagna) usano una fila stretta di icone nude con tendine nascoste al
     secondo clic o alla pressione lunga. Qui ogni famiglia di funzioni è un riquadro nominato che
     esplode in linea con un solo clic, mostrando tutti gli strumenti e le azioni principali con
     icona ed etichetta leggibile; i fratelli chiusi si riducono alla sola icona (come le schede
     del vassoio di DOCX/XLSX), lasciando spazio al riquadro aperto.
   · Per i riquadri molto ricchi dell'SVG Completo (Forme, Tratto, Trasforma) i 5–6 strumenti più
     usati esplodono subito in linea e il bottone «Altro» apre la griglia completa ancorata sopra
     il riquadro, senza scorrimenti orizzontali né menu verticali lunghi.
   · Quando il pannello è stretto o l'astuccio è appoggiato sui lati (sinistra/destra), il riquadro
     esplode in una plancia ancorata a lato o sopra, così nessun comando viene tagliato.
   · Dalla maniglia dell'astuccio si può sempre passare dal vivo tra «Riquadri» (di serie) e
     «Compatto» (la vecchia fila di sole icone) e scegliere se il riquadro resta aperto o si
     richiude dopo una scelta. */

const PODS = {
  style: 'pods',        /* 'pods' | 'compact' */
  autoClose: false,     /* false = resta aperto finché lavori nel riquadro; true = richiude dopo la scelta */
  open: {},             /* editorKey -> podId | null */
  more: {},             /* editorKey -> podId | null (plancia «Altro» aperta) */
};
try {
  const saved = JSON.parse(localStorage.getItem('fub.sim.pod') || '{}');
  if (saved.style === 'pods' || saved.style === 'compact') PODS.style = saved.style;
  if (typeof saved.autoClose === 'boolean') PODS.autoClose = saved.autoClose;
} catch {}
function podSave() {
  try { localStorage.setItem('fub.sim.pod', JSON.stringify({ style: PODS.style, autoClose: PODS.autoClose })); } catch {}
}

/* ——— le definizioni dei riquadri per i cinque editor di disegno ——— */
function podSpecSvg(v) {
  const full = svzFull(), H = SVG_HAND, d = v.d, dead = !!d.err || !d.good;
  const toolItem = (id, shortLabel) => {
    const T = svzT(id, full, 17); if (!T) return null;
    const on = full ? SVZ.id === id : H.tool === id;
    const eng = full && !SVZ_SIM[id];
    return {
      id, label: shortLabel || T.n, fullLabel: T.n, key: T.k, icon: T.icon, on, eng,
      disabled: dead && id !== 'hand',
      run: () => svzPick(v, id),
    };
  };
  const cmdItem = (id, label, icon, extra = {}) => {
    const row = SVZ_IXM.get(id), needSel = svzNeedSel(id);
    const disabled = dead || (needSel && !v.sel.length);
    return {
      id: 'cmd:' + id, label, fullLabel: row ? row[1] : label, key: row ? row[4] : (extra.key || ''),
      icon: ic(icon, 16), on: !!extra.on, disabled, isAction: true,
      run: () => {
        if (SVZ_DO[id]) SVZ_DO[id](v);
        else toast(`<b>${esc(label)}</b>: nell'app lo fa il Motore del disegno · qui si vede soltanto.`, { log: false });
      },
    };
  };
  const togItem = (id, label, icon, on, key, run) => ({
    id: 'tog:' + id, label, fullLabel: label, key, icon: ic(icon, 16), on: !!on, disabled: dead, isAction: true, run,
  });

  if (!full) {
    /* SVG Semplice: 5 riquadri puliti che esplodono in linea */
    const pods = [
      { id: 'select', label: 'Scegli', items: [toolItem('select', 'Scegli'), toolItem('hand', 'Sposta')].filter(Boolean) },
      { id: 'shapes', label: 'Forme', items: [toolItem('rect', 'Rettangolo'), toolItem('rrect', 'Arrotondato'), toolItem('ellipse', 'Ellisse'), toolItem('poly', 'Poligono'), toolItem('star', 'Stella')].filter(Boolean) },
      { id: 'lines', label: 'Linee', items: [toolItem('line', 'Linea'), toolItem('arrow', 'Freccia')].filter(Boolean) },
      { id: 'draw', label: 'Disegna', items: [toolItem('pen', 'Inchiostro'), toolItem('mark', 'Evidenziatore'), toolItem('eraser', 'Gomma')].filter(Boolean) },
      {
        id: 'text', label: 'Testo',
        items: [toolItem('text', 'Testo'), toolItem('drop', 'Contagocce')].filter(Boolean),
        actions: [
          togItem('grid', 'Griglia', 'gridlines', SVX.grid.shown, '#', () => svxGrid(v, !SVX.grid.shown)),
          togItem('guides', 'Guide', 'magnet', SVX.guides, '', () => { SVX.guides = !SVX.guides; svxMoreSync(); svzBandPaint(v); svkPaint(v); }),
        ],
      },
    ];
    const tail = [
      { id: 'ws', cls: 'pod-ws', icon: ic('settings', 15), label: 'Completo', tip: 'Passa allo spazio Completo|tutti gli strumenti del motore', run: () => setPut('draw.workspace', 'full') },
      { id: 'search', cls: 'pod-search', icon: ic('search', 16), label: 'Cerca', key: 'Ctrl /', tip: 'Cerca strumento o comando|Ctrl /', run: (b) => svzSearch(v, b) },
    ];
    return { key: 'svg-simple', pods, tail, onChange: () => svzOptsPlace(v) };
  }

  /* SVG Completo: 7 riquadri nominati, i principali esplodono in linea e gli avanzati in «Altro» */
  const pods = [
    {
      id: 'select', label: 'Scegli',
      items: [toolItem('selection', 'Scegli'), toolItem('directSelection', 'Punti'), toolItem('groupSelection', 'Gruppo'), toolItem('lasso', 'Lazo'), toolItem('magicWand', 'Bacchetta')].filter(Boolean),
    },
    {
      id: 'path', label: 'Tratto',
      items: [toolItem('pen', 'Penna'), toolItem('smart_pen', 'Smart'), toolItem('curvature', 'Curve'), toolItem('pencil', 'Matita'), toolItem('paintbrush', 'Pennello')].filter(Boolean),
      more: [
        { title: 'Punti e tracciati', items: ['addAnchor', 'deleteAnchor', 'anchorPoint', 'corner_tool', 'slide_anchor', 'extend_path'].map((id) => toolItem(id)).filter(Boolean) },
        { title: 'Inchiostro e rifinitura', items: ['ink', 'blobBrush', 'smooth', 'join', 'shared_edge'].map((id) => toolItem(id)).filter(Boolean) },
      ],
    },
    {
      id: 'shapes', label: 'Forme',
      items: [toolItem('rectangle', 'Rett.'), toolItem('roundedRectangle', 'Arrot.'), toolItem('ellipse', 'Ellisse'), toolItem('polygon', 'Polig.'), toolItem('star', 'Stella'), toolItem('lineSegment', 'Linea')].filter(Boolean),
      more: [
        { title: 'Curve e griglie', items: ['arc', 'spiral', 'rectangularGrid', 'polarGrid'].map((id) => toolItem(id)).filter(Boolean) },
        { title: 'Forme dinamiche', items: ['parametric_shape', 'shaper', 'flare'].map((id) => toolItem(id)).filter(Boolean) },
      ],
    },
    {
      id: 'cut', label: 'Taglia',
      items: [toolItem('eraser', 'Gomma'), toolItem('pathEraser', 'Tracc.'), toolItem('scissors', 'Forbici'), toolItem('knife', 'Coltello'), toolItem('lineCut', 'Linea')].filter(Boolean),
      more: [
        { title: 'Altri tagli', items: ['anchor_eraser', 'rectCut', 'mirrorCut'].map((id) => toolItem(id)).filter(Boolean) },
      ],
    },
    {
      id: 'xform', label: 'Trasforma',
      items: [toolItem('rotate', 'Ruota'), toolItem('reflect', 'Rifletti'), toolItem('scale', 'Scala'), toolItem('freeTransform', 'Libera')].filter(Boolean),
      actions: [
        cmdItem('object.group', 'Gruppo', 'box'),
        cmdItem('edit.duplicate', 'Duplica', 'svx-dup'),
      ],
      more: [
        { title: 'Deforma e costruisci', items: ['shear', 'reshape', 'puppetWarp', 'width', 'warp', 'twirl', 'pucker', 'bloat', 'scallop', 'crystallize', 'wrinkle', 'shapeBuilder', 'livePaintBucket', 'livePaintSelection', 'blend'].map((id) => toolItem(id)).filter(Boolean) },
        { title: 'Ordine e allineamento', items: [
          cmdItem('object.ungroup', 'Separa', 'layers'),
          cmdItem('object.arrange.bringToFront', 'In primo piano', 'al-top'),
          cmdItem('object.arrange.sendToBack', 'In fondo', 'al-bottom'),
          cmdItem('align.horizontalCenter', 'Centra orizz.', 'al-center'),
          cmdItem('align.verticalCenter', 'Centra vert.', 'al-mid'),
          cmdItem('object.rotate', 'Ruota…', 'svx-rot'),
          cmdItem('object.lock', 'Blocca', 'lock'),
          cmdItem('object.hide', 'Nascondi', 'eyeoff'),
        ] },
      ],
    },
    {
      id: 'type', label: 'Testo',
      items: [toolItem('type', 'Testo'), toolItem('areaType', 'Area'), toolItem('typeOnPath', 'Tracciato'), toolItem('touchType', 'Ritocco')].filter(Boolean),
      more: [
        { title: 'Testo verticale', items: ['verticalType', 'verticalAreaType', 'verticalTypeOnPath'].map((id) => toolItem(id)).filter(Boolean) },
      ],
    },
    {
      id: 'view', label: 'Vista',
      items: [toolItem('hand', 'Mano'), toolItem('zoom', 'Zoom'), toolItem('gradient', 'Sfuma'), toolItem('eyedropper', 'Gocce')].filter(Boolean),
      actions: [
        togItem('grid', 'Griglia', 'gridlines', SVX.grid.shown, '#', () => svxGrid(v, !SVX.grid.shown)),
        togItem('outline', 'Contorni', 'eye', SVX.outline, 'Ctrl Y', () => svxOutline(v, !SVX.outline)),
      ],
      more: [
        { title: 'Colore e misura', items: ['mesh', 'measure', 'rotateView', 'printTiling'].map((id) => toolItem(id)).filter(Boolean) },
        { title: 'Aiuti sul foglio', items: [
          togItem('snap', 'Aggancia alla griglia', 'magnet', SVX.grid.snap, '%', () => svxSnap(v, !SVX.grid.snap, true)),
          togItem('guides', 'Guide sensibili', 'target', SVX.guides, '', () => { SVX.guides = !SVX.guides; svxMoreSync(); svzBandPaint(v); svkPaint(v); }),
        ] },
      ],
    },
  ];

  const st = H.style, c1 = st.fill === 'vuoto' ? 'transparent' : svkInk(st.f || st.c, v), c2 = st.sn ? 'transparent' : svkInk(st.c, v);
  const tail = [
    {
      id: 'fs', cls: 'svz-fs', tip: 'Riempimento e contorno|di ciò che disegni',
      html: `<i class="svz-fs-f"${st.fill === 'vuoto' ? ' data-none=""' : ''}></i><i class="svz-fs-s"${st.sn ? ' data-none=""' : ''}></i>`,
      vars: { '--c1': c1, '--c2': c2 }, attrs: { 'data-t': svcTgt() },
      run: (b) => svzColorPop(v, b, true),
    },
    { id: 'menu', icon: ic('menu', 17), tip: 'Menu del disegno|File, Modifica, Oggetto, Testo, Selezione, Effetto, Visualizza', run: (b) => svzMenu(v, b) },
    { id: 'ws', cls: 'pod-ws', icon: ic('settings', 15), label: 'Semplice', tip: 'Passa allo spazio Semplice|pochi strumenti grandi', run: () => setPut('draw.workspace', 'simple') },
    { id: 'search', cls: 'pod-search', icon: ic('search', 16), label: 'Cerca', key: 'Ctrl /', tip: 'Cerca strumento o comando|Ctrl /', run: (b) => svzSearch(v, b) },
  ];
  return { key: 'svg-full', pods, tail, onChange: () => svzOptsPlace(v) };
}

function podSpecPdf(v) {
  const H = PDF_HAND, g = pdkGroup(H.tool);
  const tItem = (id, shortLabel) => {
    const T = PDK_TOOLS[id];
    const hasTrace = id === 'pen' || id === 'hi';
    const traceCol = id === 'hi' ? H.style.hi.c : pdkTint(H.style.pen.c);
    const icon = (hasTrace ? pdkTrace(id, traceCol) : '') + ic(pdkPenIcon(id, T), 17);
    const fullLabel = pdkPenName(id, T);
    return { id, label: shortLabel || T[1], fullLabel, key: T[2], icon, on: H.tool === id, run: () => pdkTool(v, id) };
  };
  const pods = [
    { id: 'nav', label: 'Sposta', items: [tItem('select', 'Selezione'), tItem('hand', 'Mano'), tItem('zoom', 'Zoom')] },
    { id: 'write', label: 'Scrivi', items: [tItem('pen', 'Penna'), tItem('hi', 'Evidenzia'), tItem('eraser', 'Gomma'), tItem('lasso', 'Lazo')] },
    { id: 'shapes', label: 'Forme', items: [tItem('rect', 'Rettangolo'), tItem('ellipse', 'Ellisse'), tItem('line', 'Linea'), tItem('arrow', 'Freccia')] },
    { id: 'notes', label: 'Annota', items: [tItem('note', 'Nota'), tItem('cover', 'Copertura')] },
  ];
  const st = g && H.style[g];
  const styleHtml = g === 'note' ? `<i class="pdk-dot pdk-leaf" data-pn="${st.c}"></i>` : pdkDot(g, st, st && (g === 'hi' ? st.c : pdkTint(st.c)));
  const tail = [
    {
      id: 'style', disabled: !g,
      tip: g ? (g === 'pen' ? 'Penna, colore e spessore' : PDK_W[g] ? 'Colore e spessore' : 'Colore') : 'Questo strumento non ha un colore',
      html: styleHtml,
      run: (b) => pdkPop(v, b, 'style'),
    },
  ];
  return { key: 'pdf', pods, tail };
}

function podSpecExv(v) {
  const H = EX_HAND, st = H.style, S = v.mode === 'modifica' ? exvSelEls(v) : [], f = S[0];
  const tItem = (id, shortLabel) => {
    const T = EXV_TOOLS[id];
    return { id, label: shortLabel || T[1], fullLabel: T[1], key: T[2], icon: ic(T[0], 17), on: H.tool === id, run: () => exkTool(v, id) };
  };
  const pods = [
    { id: 'nav', label: 'Scegli', items: [tItem('select', 'Scegli'), tItem('hand', 'Sposta')] },
    { id: 'shapes', label: 'Forme', items: [tItem('rectangle', 'Rettangolo'), tItem('diamond', 'Rombo'), tItem('ellipse', 'Ellisse')] },
    { id: 'lines', label: 'Linee', items: [tItem('arrow', 'Freccia'), tItem('line', 'Linea')] },
    { id: 'draw', label: 'Tratto', items: [tItem('freedraw', 'A mano'), tItem('text', 'Testo'), tItem('eraser', 'Gomma')] },
  ];
  const c = f ? exCol(f.strokeColor) : st.stroke, bg = f ? exCol(f.backgroundColor, 'transparent') : st.bg;
  const tail = [
    {
      id: 'lock', icon: ic(H.lock ? 'lock' : 'unlock', 17), on: H.lock,
      tip: `${H.lock ? 'Lo strumento resta' : 'Tieni lo strumento'}|Q`,
      run: () => { EX_HAND.lock = !EX_HAND.lock; for (const x of exvLive) { exkPaint(x); exvWhatSay(x); } },
    },
    {
      id: 'style',
      tip: f ? 'Stile di ciò che è scelto' : 'Stile di ciò che disegni',
      html: `<i class="pdk-dot exk-dot"></i>`,
      vars: { '--c': svkInk(c, v), '--b': bg === 'transparent' ? 'transparent' : svkInk(bg, v) },
      run: (b) => exkPop(v, b, false),
    },
  ];
  return { key: 'exv', pods, tail };
}

function podSpecDocx(k) {
  const d = k.d, H = PDF_HAND, g = pdkGroup(d.tool), tint = k.tint;
  const tItem = (id, shortLabel) => {
    const T = DXK_TOOLS.find((t) => t[0] === id);
    const hasTrace = id === 'pen' || id === 'hi';
    const col = id === 'pen' ? tint(H.style.pen.c) : id === 'hi' ? H.style.hi.c : '';
    const icon = (hasTrace ? pdkTrace(id, col) : '') + ic(id === 'pen' ? pdkPenIcon('pen', PDK_TOOLS.pen) : T[1], 17);
    const fullLabel = id === 'pen' ? pdkPenName('pen', PDK_TOOLS.pen) : T[2];
    return { id, label: shortLabel || T[2], fullLabel, key: T[3], icon, on: (d.tool || 'select') === id, run: () => dxkTool(k, id, false) };
  };
  const penKinds = INK_KINDS.slice(0, 3).map((pk) => ({
    id: 'pk:' + pk, label: pk === 'fountain' ? 'Stilo' : INK_PENS[pk][0], fullLabel: `Penna: ${INK_PENS[pk][0]}`, key: '',
    icon: ic(INK_PENS[pk][1], 16), on: (d.tool === 'pen') && INK_HAND.pen === pk, isAction: true,
    run: () => { INK_HAND.pen = pk; dxkTool(k, 'pen', false); pdkAll(); },
  }));
  const pods = [
    { id: 'pick', label: 'Scegli', items: [tItem('select', 'Seleziona'), tItem('lasso', 'Lazo')] },
    { id: 'ink', label: 'Inchiostro', items: [tItem('pen', 'Penna'), tItem('hi', 'Evidenzia'), tItem('eraser', 'Gomma')], actions: penKinds },
  ];
  const st = g && H.style[g], c = st && (g === 'hi' ? st.c : tint(st.c));
  const tail = [
    {
      id: 'style', disabled: !g,
      tip: g === 'pen' ? 'Penna, colore e spessore' : g ? 'Colore e spessore' : 'Questo strumento non ha un colore',
      html: pdkDot(g, st, c),
      run: (b) => pdkPop(k, b, 'style', false),
    },
  ];
  return { key: 'docx', pods, tail };
}

function podSpecCanvas(v) {
  const ed = cvCanEdit(v);
  const tItem = (id, shortLabel) => {
    const T = CV_TOOLS[id];
    return { id, label: shortLabel || T[1], fullLabel: T[1], key: T[3], icon: ic(T[0], 17), on: v.tool === id, disabled: !ed && (id === 'text' || id === 'link'), run: () => { cvTool(v, id); v.stage.focus({ preventScroll: true }); } };
  };
  const aItem = (id, shortLabel) => {
    const [ico, tip] = CV_ADDS[id];
    return { id: '+' + id, label: shortLabel, fullLabel: tip.split('|')[0], key: tip.split('|')[1] || '', icon: ic(ico, 17), on: false, disabled: !ed, isAction: true, run: (b) => cvAdd(v, id, b, undefined, false) };
  };
  const pods = [
    { id: 'nav', label: 'Naviga', items: [tItem('select', 'Scegli'), tItem('hand', 'Mano'), tItem('text', 'Testo'), tItem('link', 'Collega')] },
    { id: 'add', label: 'Aggiungi', items: [aItem('file', 'Nota o file'), aItem('link', 'Link web'), aItem('group', 'Gruppo'), aItem('draw', 'Disegno')] },
  ];
  return { key: 'canvas', pods, tail: [] };
}

/* ——— il motore di resa e interazione dei riquadri ——— */
function podClosePop(v) {
  if (v._podPop) { v._podPop.remove(); v._podPop = null; }
  if (v._podPopKey) { PODS.more[v._podPopKey] = null; v._podPopKey = null; }
}

function podActiveOf(pod) {
  const all = [...(pod.items || []), ...(pod.more || []).flatMap((g) => g.items || [])];
  return all.find((it) => !it.isAction && it.on) || (pod.items && pod.items[0]) || null;
}

function podHasActive(pod) {
  const all = [...(pod.items || []), ...(pod.more || []).flatMap((g) => g.items || [])];
  return all.some((it) => !it.isAction && it.on);
}

function podItemBtn(it, podId, cls = '') {
  const tip = `${it.fullLabel || it.label}${it.key ? '|' + it.key : ''}`;
  return `<button type="button" class="pod-it${cls ? ' ' + cls : ''}" data-pod-p="${podId}" data-pod-i="${esc(it.id)}"`
    + ` aria-pressed="${!!it.on}" aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}"`
    + `${it.disabled ? ' disabled' : ''}${it.eng ? ' data-eng=""' : ''}>`
    + `<span class="pod-ic">${it.icon}</span><span>${esc(it.label)}</span>`
    + (cls === 'in-pop' && it.key ? `<kbd>${esc(it.key)}</kbd>` : '')
    + `</button>`;
}

function podPlacePop(v, pop, anchor) {
  const sr = v.stage.getBoundingClientRect(), dr = v.dock.getBoundingClientRect(), ar = anchor.getBoundingClientRect();
  const side = PDF_HAND.side;
  let x, y;
  if (side === 'sinistra') {
    pop.style.setProperty('max-height', `${Math.max(140, Math.floor(sr.height - 20))}px`);
    const w = pop.offsetWidth, h = pop.offsetHeight;
    x = dr.right - sr.left + 8; y = clamp(ar.top - sr.top + ar.height / 2 - h / 2, 8, Math.max(8, sr.height - h - 8));
    pop.style.setProperty('left', `${Math.round(clamp(x, 8, Math.max(8, sr.width - w - 8)))}px`);
    pop.style.setProperty('top', `${Math.round(y)}px`);
  } else if (side === 'destra') {
    pop.style.setProperty('max-height', `${Math.max(140, Math.floor(sr.height - 20))}px`);
    const w = pop.offsetWidth, h = pop.offsetHeight;
    x = dr.left - sr.left - w - 8; y = clamp(ar.top - sr.top + ar.height / 2 - h / 2, 8, Math.max(8, sr.height - h - 8));
    pop.style.setProperty('left', `${Math.round(clamp(x, 8, Math.max(8, sr.width - w - 8)))}px`);
    pop.style.setProperty('top', `${Math.round(y)}px`);
  } else {
    /* poggia sempre sopra svzO (se visibile) e comunque sopra dock, limitando max-height allo spazio libero */
    const roof = (v.svzO && !v.svzO.hidden && !v.svzO.dataset.at) ? Math.min(dr.top, v.svzO.getBoundingClientRect().top) : dr.top;
    const avail = Math.max(110, Math.floor(roof - sr.top - 16));
    pop.style.setProperty('max-height', `${avail}px`);
    const w = pop.offsetWidth, h = pop.offsetHeight;
    x = clamp(ar.left - sr.left + ar.width / 2 - w / 2, 8, Math.max(8, sr.width - w - 8));
    y = Math.max(8, roof - sr.top - h - 8);
    pop.style.setProperty('left', `${Math.round(x)}px`);
    pop.style.setProperty('top', `${Math.round(y)}px`);
  }
  const dy = side === 'basso' ? 6 : 0, dx = side === 'sinistra' ? -6 : side === 'destra' ? 6 : 0;
  if (!reduced()) spring(pop, 'snap', (q) => ({ opacity: o01(q), transform: `translate(${(dx * (1 - q)).toFixed(1)}px, ${(dy * (1 - q)).toFixed(1)}px) scale(${(0.96 + 0.04 * q).toFixed(3)})` }));
}

function podOpenPop(v, spec, pod, anchor, mode = 'more') {
  podClosePop(v);
  pdkPopOff(v);
  if (typeof svzFloatOff === 'function') svzFloatOff(v);
  const pop = document.createElement('div');
  pop.className = 'pod-pop';
  pop.setAttribute('role', 'dialog');
  pop.setAttribute('aria-label', pod.label);
  const sections = [];
  if (mode === 'all') {
    if (pod.items && pod.items.length) sections.push({ title: pod.label, items: pod.items });
    if (pod.actions && pod.actions.length) sections.push({ title: 'Azioni rapide', items: pod.actions });
    if (pod.more && pod.more.length) sections.push(...pod.more);
  } else if (pod.more && pod.more.length) {
    sections.push(...pod.more);
  }
  const total = sections.reduce((acc, s) => acc + s.items.length, 0);
  pop.innerHTML = `<div class="pod-pop-h"><b>${esc(pod.label)}</b><span>${total} funzioni</span></div>`
    + sections.map((s) => `<div class="pod-pop-sec">${sections.length > 1 ? `<em>${esc(s.title)}</em>` : ''}<div class="pod-grid">${s.items.map((it) => podItemBtn(it, pod.id, 'in-pop')).join('')}</div></div>`).join('');
  v.stage.append(pop);
  v._podPop = pop;
  v._podPopKey = spec.key;
  if (mode === 'more') PODS.more[spec.key] = pod.id;
  podPlacePop(v, pop, anchor);
  pop.addEventListener('pointerdown', (e) => e.stopPropagation());
  pop.addEventListener('click', (e) => {
    e.stopPropagation();
    const b = e.target.closest('[data-pod-i]'); if (!b || b.disabled) return;
    const id = b.dataset.podI;
    const all = sections.flatMap((s) => s.items);
    const it = all.find((x) => x.id === id);
    if (!it) return;
    it.run(b);
    podClosePop(v);
    if (PODS.autoClose) PODS.open[spec.key] = null;
    podRefreshAll();
  });
  pop.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); podClosePop(v); anchor?.focus?.({ preventScroll: true }); }
  });
}

function podSync(v, spec) {
  const dock = v && v.dock;
  if (!dock) return;
  const on = PODS.style === 'pods';
  dock.dataset.pods = on ? 'on' : 'off';
  if (!on) {
    podClosePop(v);
    const r = $('.pod-rail', dock), t = $('.pod-tail', dock);
    if (r) r.hidden = true;
    if (t) t.hidden = true;
    return;
  }

  let rail = $('.pod-rail', dock), tailEl = $('.pod-tail', dock);
  if (!rail) {
    rail = document.createElement('span'); rail.className = 'pod-rail';
    tailEl = document.createElement('span'); tailEl.className = 'pod-tail';
    const histSep = $('.pdk-sep.pdk-hist', dock) || $('.pdk-grip', dock);
    if (histSep) { histSep.after(tailEl); histSep.after(rail); } else { dock.append(rail, tailEl); }
    /* click delegato sui riquadri e sulla coda */
    const onDockClick = (e) => {
      if (dock.dataset.pods !== 'on') return;
      const curSpec = dock._podSpec; if (!curSpec) return;
      const tb = e.target.closest('[data-pod-tail]');
      if (tb && !tb.disabled) {
        e.stopPropagation();
        const item = curSpec.tail.find((x) => x.id === tb.dataset.podTail);
        if (item && item.run) item.run(tb);
        return;
      }
      const moreBtn = e.target.closest('[data-pod-more]');
      if (moreBtn) {
        e.stopPropagation();
        const pid = moreBtn.dataset.podMore;
        const pod = curSpec.pods.find((x) => x.id === pid);
        if (!pod) return;
        if (v._podPop && PODS.more[curSpec.key] === pid) { podClosePop(v); podSync(v, curSpec); return; }
        podOpenPop(v, curSpec, pod, moreBtn, 'more');
        moreBtn.setAttribute('aria-expanded', 'true');
        return;
      }
      const itBtn = e.target.closest('[data-pod-i]');
      if (itBtn && !itBtn.disabled) {
        e.stopPropagation();
        const pid = itBtn.dataset.podP, iid = itBtn.dataset.podI;
        const pod = curSpec.pods.find((x) => x.id === pid);
        if (!pod) return;
        const all = [...(pod.items || []), ...(pod.actions || [])];
        const it = all.find((x) => x.id === iid);
        if (!it) return;
        podClosePop(v);
        it.run(itBtn);
        if (PODS.autoClose) PODS.open[curSpec.key] = null;
        podRefreshAll();
        return;
      }
      const head = e.target.closest('[data-pod-head]');
      if (head) {
        e.stopPropagation();
        const pid = head.dataset.podHead;
        const pod = curSpec.pods.find((x) => x.id === pid);
        if (!pod) return;
        const wasOpen = PODS.open[curSpec.key] === pid;
        podClosePop(v);
        if (wasOpen) {
          PODS.open[curSpec.key] = null;
          podSync(v, curSpec);
          return;
        }
        /* apre il riquadro: se non ha già lo strumento attivo in mano, attiva il primo strumento del riquadro */
        PODS.open[curSpec.key] = pid;
        if (!podHasActive(pod) && pod.items && pod.items[0] && !pod.items[0].isAction && !pod.items[0].disabled) {
          pod.items[0].run(head);
        }
        podSync(v, curSpec);
        /* animazione di esplosione dei pulsanti appena entrati */
        const openEl = $(`.pod[data-pod="${pid}"]`, dock);
        if (openEl && !reduced()) {
          const items = $$('.pod-body > .pod-it', openEl);
          items.forEach((el, idx) => {
            spring(el, 'snap', (q) => ({ opacity: o01(q), transform: `scale(${(0.88 + 0.12 * q).toFixed(3)}) translateX(${(-6 * (1 - q)).toFixed(1)}px)` }), { delay: Math.min(idx * 14, 90), fill: 'backwards' });
          });
        }
        /* se su lato o pannello stretto, apre la plancia attaccata al riquadro */
        requestAnimationFrame(() => {
          podFit(v, curSpec);
          if (dock.dataset.podStack === 'true' || PDF_HAND.side !== 'basso') {
            const h2 = $(`[data-pod-head="${pid}"]`, dock);
            if (h2) podOpenPop(v, curSpec, pod, h2, 'all');
          }
        });
      }
    };
    rail.addEventListener('click', onDockClick);
    tailEl.addEventListener('click', onDockClick);
    /* chiude eventuali plance aperte cliccando fuori o con Escape; adatta la barra se cambia la larghezza del pannello */
    v.stage.addEventListener('pointerdown', (e) => {
      if (v._podPop && !v._podPop.contains(e.target) && !dock.contains(e.target)) podClosePop(v);
    }, true);
    v.stage.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && v._podPop) { e.preventDefault(); e.stopPropagation(); podClosePop(v); }
    }, true);
    new ResizeObserver(() => podFit(v, dock._podSpec)).observe(v.stage);
  }
  rail.hidden = false;
  tailEl.hidden = false;
  dock._podSpec = spec;

  const openId = PODS.open[spec.key] || null;
  const openValid = openId && spec.pods.some((x) => x.id === openId) ? openId : null;
  if (openId && !openValid) PODS.open[spec.key] = null;

  rail.dataset.hasOpen = String(!!openValid);
  rail.innerHTML = spec.pods.map((pod) => {
    const isOpen = openValid === pod.id;
    const activeItem = podActiveOf(pod);
    const hasAct = podHasActive(pod);
    const moreCount = (pod.more || []).reduce((acc, g) => acc + g.items.length, 0);
    const totalCount = (pod.items ? pod.items.length : 0) + (pod.actions ? pod.actions.length : 0) + moreCount;
    const headTip = isOpen ? `Chiudi «${pod.label}»` : `${pod.label}|${totalCount} funzioni · clic per aprire`;
    const bodyHtml = (pod.items || []).map((it) => podItemBtn(it, pod.id)).join('')
      + (pod.actions && pod.actions.length ? `<i class="pod-sep"></i>${pod.actions.map((it) => podItemBtn(it, pod.id)).join('')}` : '')
      + (moreCount > 0 ? `<button type="button" class="pod-it pod-more" data-pod-more="${pod.id}" aria-haspopup="dialog" aria-expanded="${PODS.more[spec.key] === pod.id}" data-tip="Altre ${moreCount} funzioni in «${esc(pod.label)}»">+${moreCount}</button>` : '');
    return `<span class="pod" data-pod="${pod.id}" data-open="${isOpen}" data-has-active="${hasAct}">`
      + `<button type="button" class="pod-head" data-pod-head="${pod.id}" aria-expanded="${isOpen}" aria-label="${esc(pod.label)}" data-tip="${esc(headTip)}">`
      + `<span class="pod-ic">${activeItem ? activeItem.icon : ''}</span>`
      + `<span class="pod-lbl">${esc(pod.label)}</span>`
      + (totalCount > 1 ? `<span class="pod-cnt">${totalCount}</span>` : '')
      + `<span class="pod-x">${ic('close', 12)}</span>`
      + `</button>`
      + `<span class="pod-body" role="group" aria-label="${esc(pod.label)}">${bodyHtml}</span>`
      + `</span>`;
  }).join('');

  if (spec.tail && spec.tail.length) {
    tailEl.innerHTML = `<i class="pdk-sep"></i>` + spec.tail.map((t) => {
      const inner = t.html || `${t.icon || ''}${t.label ? `<span>${esc(t.label)}</span>` : ''}${t.key ? `<kbd>${esc(t.key)}</kbd>` : ''}`;
      const extra = t.attrs ? Object.entries(t.attrs).map(([k, val]) => ` ${k}="${esc(val)}"`).join('') : '';
      return `<button type="button" class="pod-tail-btn${t.cls ? ' ' + t.cls : ''}" data-pod-tail="${t.id}"`
        + `${t.on !== undefined ? ` aria-pressed="${!!t.on}"` : ''}${t.disabled ? ' disabled' : ''}`
        + ` aria-label="${esc((t.tip || t.label || t.id).split('|')[0])}" data-tip="${esc(t.tip || t.label || '')}"${extra}>${inner}</button>`;
    }).join('');
    for (const t of spec.tail) {
      if (!t.vars) continue;
      const btn = $(`[data-pod-tail="${t.id}"]`, tailEl);
      if (btn) for (const [k, val] of Object.entries(t.vars)) btn.style.setProperty(k, val);
    }
  } else {
    tailEl.innerHTML = '';
  }

  requestAnimationFrame(() => podFit(v, spec));
}

/* adatta automaticamente l'astuccio alla larghezza disponibile del pannello, su tre livelli graduali */
function podFit(v, spec) {
  const dock = v && v.dock;
  if (!dock || dock.hidden || dock.dataset.pods !== 'on' || !v.stage.clientWidth) return;
  delete dock.dataset.podSlim;
  delete dock.dataset.podCompact;
  delete dock.dataset.podStack;
  if (PDF_HAND.side !== 'basso') { if (spec && spec.onChange) spec.onChange(); return; }
  const room = v.stage.clientWidth - 20;
  if (dock.scrollWidth > room) dock.dataset.podSlim = 'true';
  if (dock.scrollWidth > room) dock.dataset.podCompact = 'true';
  if (dock.scrollWidth > room) dock.dataset.podStack = 'true';
  if (spec && spec.onChange) spec.onChange();
}

/* sezione aggiuntiva nel menu della maniglia (.pdk-pop[data-kind="side"]) */
function podGripExtraHtml() {
  return `<div class="pdk-pop-sec"><span class="pdk-pop-lbl">Stile astuccio</span>`
    + `<div class="pdk-pop-seg" role="group" aria-label="Stile astuccio">`
    + `<button type="button" data-pod-style="pods" aria-pressed="${PODS.style === 'pods'}">Riquadri</button>`
    + `<button type="button" data-pod-style="compact" aria-pressed="${PODS.style === 'compact'}">Compatto</button>`
    + `</div></div>`
    + (PODS.style === 'pods'
      ? `<div class="pdk-pop-sec"><span class="pdk-pop-lbl">Dopo una scelta</span>`
        + `<div class="pdk-pop-seg" role="group" aria-label="Dopo una scelta">`
        + `<button type="button" data-pod-ac="keep" aria-pressed="${!PODS.autoClose}">Resta aperto</button>`
        + `<button type="button" data-pod-ac="close" aria-pressed="${PODS.autoClose}">Richiudi</button>`
        + `</div></div>`
      : '');
}

function podRefreshAll() {
  if (typeof svvLive !== 'undefined') for (const x of svvLive) { svkPaint(x); if (x.pop && x.pop.dataset.kind === 'side') pdkPopFill(x); }
  if (typeof pdvLive !== 'undefined') for (const x of pdvLive) { pdkPaint(x); if (x.pop && x.pop.dataset.kind === 'side') pdkPopFill(x); }
  if (typeof exvLive !== 'undefined') for (const x of exvLive) { exkPaint(x); if (x.pop && x.pop.dataset.kind === 'side') pdkPopFill(x); }
  if (typeof dxkLive !== 'undefined') for (const x of dxkLive) { dxkPaint(x); if (x.pop && x.pop.dataset.kind === 'side') pdkPopFill(x); }
  if (typeof cvLive !== 'undefined') for (const x of cvLive) { cvkPaint(x); if (x.pop && x.pop.dataset.kind === 'side') pdkPopFill(x); }
}

function podStyleSet(style) {
  PODS.style = style === 'compact' ? 'compact' : 'pods';
  podSave();
  podRefreshAll();
}

function podAutoCloseSet(close) {
  PODS.autoClose = !!close;
  podSave();
  podRefreshAll();
}

/* API per il banco e le prove */
function podApi() {
  return {
    style: (s) => podStyleSet(s),
    autoClose: (on) => podAutoCloseSet(on),
    open: (key, podId) => { PODS.open[key] = podId || null; podRefreshAll(); },
    state: () => ({ style: PODS.style, autoClose: PODS.autoClose, open: { ...PODS.open }, more: { ...PODS.more } }),
  };
}
