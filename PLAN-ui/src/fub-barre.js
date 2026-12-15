/* ——— v60: barra superiore a schede personalizzabili e riquadri orizzontali ridimensionabili ———
   Gemella orizzontale della barra destra di Fub (margin.js + lift.js):
   · Schede personalizzabili in cima (ferme a 0 px): nome e icona modificabili sul posto (doppio clic, F2 o tasto destro),
     bottone «+» per aggiungere/togliere riquadri o creare una nuova scheda, riordino, elimina con Annulla, ripristino di serie.
   · Accorpamento intelligente di serie: niente più sezioni mezze vuote in nessun editor (SVG, DOCX/ODT, XLSX/ODS,
     PDF, Excalidraw, Lavagna). In modalità flottante la fascia si adatta su misura alla larghezza dei propri riquadri.
   · Riquadri modulari (.fbx) ridimensionabili dal bordo destro (.fbx-size) con guida magnetica verticale (.fbx-guide),
     doppio clic per adattare al contenuto, e badge compatto «+N ▾» integrato nella testata del singolo riquadro se ristretto
     (zero tagli di bottoni a qualsiasi larghezza).
   · Trascinamento dalla testata (.fbx-h, con gli occhi di Fub): riordina i riquadri con FLIP orizzontale, oppure portandoli
     sopra un'altra scheda in alto (o su «+») li sposta/accorpa in quella scheda con toast «Mostra».
   · Trascinamento dei singoli strumenti: sposta nella posizione esatta dentro un riquadro, tra riquadri diversi, in Altro
     (vassoio galleggiante esterno a zero tagli) oppure nella barra preferiti personalizzabile (copia/riordino/rimozione). */

const FB_STORES = new Map();
const FB_LIVE = new Set();
let FB_DRAG = null;
let FB_BOX_DRAG = null;
let fbSuppressClickUntil = 0;
const fbDragSuppress = () => performance.now() < fbSuppressClickUntil;

function fbCloneTabs(tabs) {
  return (tabs || []).map((t) => ({
    id: t.id,
    name: t.name,
    icon: t.icon || 'grid',
    boxes: (t.boxes || []).map((b) => ({
      id: b.id,
      w: b.w === undefined ? 'fit' : b.w,
      size: b.size || 'auto',
      view: b.view || null,
      order: Array.isArray(b.order) ? b.order.slice() : null,
      extra: Array.isArray(b.extra) ? b.extra.slice() : [],
    })),
  }));
}

function fb7ExitAnim(node, keyframes, dur, onDone) {
  if (!node) return;
  for (const a of node.getAnimations()) a.cancel();
  if (reduced()) {
    node.style.removeProperty('opacity');
    node.style.removeProperty('transform');
    if (onDone) onDone();
    return;
  }
  const anim = node.animate(keyframes, {
    duration: dur * SLOW,
    easing: 'cubic-bezier(0.25,0.1,0.25,1)',
    fill: 'forwards',
  });
  let settled = false;
  const finish = () => {
    if (settled) return;
    settled = true;
    if (onDone) onDone();
    try { anim.cancel(); } catch {}
    node.style.removeProperty('opacity');
    node.style.removeProperty('transform');
  };
  anim.onfinish = finish;
  anim.oncancel = () => { settled = true; };
}

function fbStore(key, favKey, defaults, defaultTabsFn) {
  if (FB_STORES.has(key)) return FB_STORES.get(key);
  const defTabs = fbCloneTabs(defaultTabsFn());
  const st = {
    key,
    favKey: favKey || key,
    defaults: (defaults || []).slice(),
    favOn: true,
    favLabels: false,
    ribLabels: true,
    pinned: true,
    items: (defaults || []).slice(),
    tabs: defTabs,
    openTab: defTabs[0]?.id || null,
    lastTab: defTabs[0]?.id || null,
    seq: 1,
    custMode: 'fav',
    custTabId: null,
    custGroup: 'all',
    custQuery: '',
  };
  try {
    const saved = JSON.parse(localStorage.getItem(`fub.sim.bar3.${key}`) || '{}');
    if (typeof saved.pinned === 'boolean') st.pinned = saved.pinned;
    if (typeof saved.ribLabels === 'boolean') st.ribLabels = saved.ribLabels;
    if (typeof saved.lastTab === 'string') st.lastTab = saved.lastTab;
    if (typeof saved.seq === 'number') st.seq = saved.seq;
    if (Array.isArray(saved.tabs) && saved.tabs.length) st.tabs = fbCloneTabs(saved.tabs);
    if (st.pinned) {
      const def = st.tabs.find((t) => t.id === st.lastTab) || st.tabs[0];
      st.openTab = def ? def.id : null;
    } else {
      st.openTab = null;
    }
  } catch {}
  try {
    const savedFav = JSON.parse(localStorage.getItem(`fub.sim.bar3fav.${st.favKey}`) || '{}');
    if (typeof savedFav.favOn === 'boolean') st.favOn = savedFav.favOn;
    if (typeof savedFav.favLabels === 'boolean') st.favLabels = savedFav.favLabels;
    if (Array.isArray(savedFav.items) && savedFav.items.length) st.items = savedFav.items.slice(0, 32);
  } catch {}
  FB_STORES.set(key, st);
  return st;
}

function fbSave(st) {
  try {
    localStorage.setItem(`fub.sim.bar3.${st.key}`, JSON.stringify({
      pinned: st.pinned, ribLabels: st.ribLabels, lastTab: st.lastTab, seq: st.seq, tabs: st.tabs,
    }));
  } catch {}
  try {
    localStorage.setItem(`fub.sim.bar3fav.${st.favKey}`, JSON.stringify({
      favOn: st.favOn, favLabels: st.favLabels, items: st.items,
    }));
  } catch {}
  /* sincronizza i preferiti fra varianti dello stesso editor (es. SVG Completo/Semplice) */
  for (const other of FB_STORES.values()) {
    if (other !== st && other.favKey === st.favKey) {
      other.favOn = st.favOn;
      other.favLabels = st.favLabels;
      other.items = st.items.slice();
    }
  }
}

function fbRefreshKind(keyOrFavKey) {
  for (const fb of FB_LIVE) {
    if (!fb.el.isConnected) continue;
    if (fb.key === keyOrFavKey || fb.favKey === keyOrFavKey || fb.adapter.groupKey === keyOrFavKey) fb.sync();
  }
}

function fbSideSync() {
  for (const fb of FB_LIVE) {
    if (!fb.el.isConnected) continue;
    if (fb.dock) {
      fb.dock.dataset.side = PDF_HAND.side;
      fb.dock.dataset.tipside = pdkAside();
    }
    if (fb._popHost && fb._popHost.pop) pdkPopOff(fb._popHost);
    fb.sync();
    if (fb.adapter.onLayoutChange) fb.adapter.onLayoutChange();
  }
}

function fbCloseAll(targetElOrView) {
  for (const fb of FB_LIVE) {
    if (!fb.el.isConnected) continue;
    if (targetElOrView && fb.el !== targetElOrView && fb.el !== targetElOrView.el) continue;
    fb.closeMore(true);
    fb.closeCust();
    if (!fb.st.pinned) fb.closeRib(true);
  }
}

function fbGripExtraHtml(fb) {
  if (!fb) return '';
  const st = fb.st;
  return `<div class="pdk-pop-sec"><span class="pdk-pop-lbl">Aspetto</span>`
    + `<div class="pdk-pop-seg" role="group" aria-label="Aspetto della barra preferiti">`
    + `<button type="button" data-fb-grip="ico" aria-pressed="${!st.favLabels}">Solo icone</button>`
    + `<button type="button" data-fb-grip="lbl" aria-pressed="${st.favLabels}">Con nomi</button>`
    + `</div></div>`
    + `<div class="pdk-pop-sec">`
    + `<button type="button" class="svb-grip-act" data-fb-grip="cust">${ic('settings', 14)}<span>Personalizza barra e preferiti…</span></button>`
    + `<button type="button" class="svb-grip-act" data-fb-grip="hide">${ic('eyeoff', 14)}<span>Nascondi barra</span></button>`
    + `</div>`;
}

function fbGripAction(fb, k, popHost) {
  if (!fb) return;
  if (k === 'ico') fb.setFavLabels(false);
  else if (k === 'lbl') fb.setFavLabels(true);
  else if (k === 'cust') { if (popHost) pdkPopOff(popHost); fb.openLibrary(false, true); }
  else if (k === 'hide') { if (popHost) pdkPopOff(popHost); fb.setFavOn(false); }
}

const fbInRect = (r, x, y, padX = 0, padY = 0) => (
  x >= r.left - padX && x <= r.right + padX && y >= r.top - padY && y <= r.bottom + padY
);

/* ——— motore unificato v71: barra stondata fluttuante + cartelle 6+1 + Libreria bianca + blocco drag ——— */
function fubBarraMount(adapter) {
  adapter.v61 = true;
  const getKey = () => (adapter.subKey ? `${adapter.key}-${adapter.subKey()}` : adapter.key);
  const getSt = () => fbStore(getKey(), adapter.favKey || adapter.key, adapter.defaults || [], () => adapter.defaultTabs());

  const el = adapter.el, bar = adapter.bar, dock = adapter.dock, stage = adapter.stage || el;
  bar.dataset.fb = 'on';
  bar.dataset.v61 = 'on';
  el.dataset.fbCustomizing = 'false';
  el.dataset.fbLib = 'closed';
  el.dataset.fbLibNarrow = 'false';

  /* 1. Barra superiore: schede ferme + pastiglia elastica + bottone «+» + utilità + preferiti + Libreria */
  const catsEl = document.createElement('div');
  catsEl.className = 'svb-cats';
  catsEl.setAttribute('role', 'tablist');
  catsEl.setAttribute('aria-label', 'Schede strumenti');

  const thumb = document.createElement('i');
  thumb.className = 'svb-thumb';
  thumb.setAttribute('aria-hidden', 'true');
  catsEl.append(thumb);

  const addTabBtn = document.createElement('button');
  addTabBtn.type = 'button';
  addTabBtn.className = 'svb-add-tab';
  addTabBtn.dataset.fbAddTab = '1';
  addTabBtn.setAttribute('aria-haspopup', 'menu');
  addTabBtn.setAttribute('aria-label', 'Aggiungi riquadro o nuova scheda');
  addTabBtn.dataset.tip = 'Aggiungi un riquadro o crea una nuova scheda';
  addTabBtn.innerHTML = ic('plus', 14);
  catsEl.append(addTabBtn);

  const utilEl = document.createElement('span');
  utilEl.className = 'svb-util';

  const sepA = document.createElement('i');
  sepA.className = 'gsep svb-sep svb-sep-a';

  const sepB = document.createElement('i');
  sepB.className = 'gsep svb-sep svb-sep-b';

  const favBtn = document.createElement('button');
  favBtn.type = 'button';
  favBtn.className = 'gb svb-favbtn';
  favBtn.dataset.fb = 'favbar';
  favBtn.setAttribute('aria-label', 'Barra preferiti');
  favBtn.innerHTML = ic('pin', 15);

  const libBtn = document.createElement('button');
  libBtn.type = 'button';
  libBtn.className = 'svb-lib-btn';
  libBtn.dataset.fbLib = '1';
  libBtn.setAttribute('aria-pressed', 'false');
  libBtn.setAttribute('aria-label', 'Libreria delle funzioni');
  libBtn.dataset.tip = 'Libreria delle funzioni|cerca, usa subito o personalizza la barra';
  libBtn.innerHTML = `${ic('library', 14)}<span>Libreria</span>`;

  if (adapter.utilHtml || adapter.dockStyle) bar.append(catsEl, utilEl, sepA, sepB, favBtn, libBtn);
  else bar.append(catsEl, sepA, sepB, favBtn, libBtn);

  /* 1b. Fascia di personalizzazione (visibile SOLO in Modalità modifica barra) */
  const editBanner = document.createElement('div');
  editBanner.className = 'fb7-edit-banner';
  editBanner.setAttribute('role', 'status');
  editBanner.setAttribute('aria-live', 'polite');
  editBanner.innerHTML = `<div class="fb7-edit-inner">`
    + `<div class="fb7-edit-info">`
    + `<span class="fb7-edit-badge">${ic('sparkle', 12)}<span>Modifica barra</span></span>`
    + `<span class="fb7-edit-hint">Trascina schede, gruppi o strumenti · Trascina dalla Libreria</span>`
    + `</div>`
    + `<div class="fb7-edit-acts">`
    + `<button type="button" class="fb7-ebtn" data-fb7-undo="1" disabled>${ic('undo', 13)}<span>Annulla</span><span class="fb7-undo-cnt" hidden></span></button>`
    + `<button type="button" class="fb7-ebtn" data-fb7-reset="1">${ic('restore', 13)}<span>Ripristina</span></button>`
    + `<button type="button" class="fb7-ebtn fb7-primary" data-fb7-done="1">${ic('check', 13)}<span>Fine</span></button>`
    + `</div></div>`;

  /* 2. Fascia orizzontale stondata fluttuante */
  const rib = document.createElement('div');
  rib.className = 'svb-rib svb-v64';
  rib.dataset.boxes = 'on';
  rib.dataset.v61 = 'on';
  rib.dataset.v64 = 'on';
  rib.dataset.ribLabels = getSt().ribLabels ? 'on' : 'off';
  rib.dataset.pinned = String(getSt().pinned);
  rib.hidden = true;
  rib.setAttribute('role', 'region');
  rib.setAttribute('aria-label', 'Riquadri strumenti');
  const moreBtnHtml = `<button type="button" class="svb-more-pill" data-svb-more="1" hidden aria-haspopup="dialog" aria-expanded="false" aria-label="Altri riquadri della scheda">`
    + `<span class="svb-more-top"><span class="svb-more-stack"></span><span class="svb-more-ic">${ic('more', 13)}</span></span>`
    + `<span class="svb-more-sub"><span class="svb-more-cnt"></span><span class="svb-more-chv">${ic('caret-down', 10)}</span></span></button>`;
  const ribEndHtml = `<div class="svb-rib-end">`
    + `<button type="button" class="svb-rib-act svb-rib-menu" data-svb-barmenu="1" aria-haspopup="menu" aria-expanded="false" aria-label="Azioni della barra multifunzione" data-tip="Azioni della barra|fissa, Solo icone, Modifica barra, Libreria">${ic('more', 15)}</button>`
    + `</div>`;
  rib.innerHTML = `<div class="svb-rib-scroll"></div>`
    + moreBtnHtml
    + `<button type="button" class="svb-rib-add" data-fb-rib-add="1" aria-haspopup="menu" aria-label="Aggiungi un riquadro a questa scheda" data-tip="Aggiungi un riquadro a questa scheda">${ic('plus', 14)}</button>`
    + ribEndHtml
    + `<div class="fbx-guide" hidden aria-hidden="true"><i></i><span></span></div>`;

  const ribAfterEl = adapter.ribAfter || bar;
  ribAfterEl.after(editBanner, rib);
  const guideEl = $('.fbx-guide', rib);

  /* 2b. Plancia laterale bianca «Libreria» (stile Fub Scrittoio) */
  const libEl = document.createElement('aside');
  libEl.className = 'fb7-library';
  libEl.hidden = true;
  libEl.setAttribute('role', 'region');
  libEl.setAttribute('aria-label', 'Libreria delle funzioni');
  libEl.innerHTML = `<div class="fb7-lib-head">`
    + `<div class="fb7-lib-title-wrap"><h3 class="fb7-lib-title">Libreria</h3><span class="fb7-lib-count" data-fb7-count></span></div>`
    + `<div class="fb7-lib-head-acts">`
    + `<button type="button" class="fb7-lib-ibtn" data-fb7-expand-all="1" aria-label="Espandi o comprimi tutte le categorie" data-tip="Espandi tutte le categorie">${ic('expand-all', 14)}</button>`
    + `<button type="button" class="fb7-lib-ibtn" data-fb7-close="1" aria-label="Chiudi Libreria" data-tip="Chiudi Libreria|Esc">${ic('close', 14)}</button>`
    + `</div></div>`
    + `<div class="fb7-lib-search-box">`
    + `<div class="fb7-lib-input-wrap"><span class="fb7-lib-search-ic">${ic('search', 14)}</span>`
    + `<input type="search" class="fb7-lib-search" data-fb7-q="1" placeholder="Cerca strumenti o comandi…" aria-label="Cerca nella Libreria" spellcheck="false" autocomplete="off">`
    + `<button type="button" class="fb7-lib-clear" data-fb7-clear="1" hidden aria-label="Pulisci ricerca">${ic('close', 12)}</button></div>`
    + `<div class="fb7-mode-seg" role="tablist" aria-label="Vista Libreria">`
    + `<i class="fb7-mode-pill" aria-hidden="true"></i>`
    + `<button type="button" role="tab" data-fb7-mode="cats" aria-selected="true">Categorie</button>`
    + `<button type="button" role="tab" data-fb7-mode="all" aria-selected="false">Tutte</button>`
    + `<button type="button" role="tab" data-fb7-mode="lib" aria-selected="false">Altre <span class="fb7-mode-badge" data-fb7-lib-cnt></span></button>`
    + `</div>`
    + `<div class="fb7-filters" data-fb7-filters hidden>`
    + `<button type="button" class="fb7-chip" data-fb7-flt="all" aria-pressed="true">Tutti</button>`
    + `<button type="button" class="fb7-chip" data-fb7-flt="onbar" aria-pressed="false">Sulla barra</button>`
    + `<button type="button" class="fb7-chip" data-fb7-flt="inlib" aria-pressed="false">In Libreria</button>`
    + `<button type="button" class="fb7-chip" data-fb7-flt="fav" aria-pressed="false">Preferiti</button>`
    + `</div></div>`
    + `<div class="fb7-edit-note">${ic('sparkle', 12)}<span>Trascina categorie o strumenti sulla barra o nei preferiti</span></div>`
    + `<div class="fb7-recents" data-fb7-recents hidden><span class="fb7-sec-lbl">Usati di recente</span><div class="fb7-rec-row" data-fb7-rec-row></div></div>`
    + `<div class="fb7-lib-body" data-fb7-body></div>`
    + `<div class="fb7-lib-foot"><button type="button" class="fb7-foot-btn" data-fb7-toggle-edit="1">${ic('settings', 14)}<span>Personalizza la barra</span></button></div>`;
  el.append(libEl);

  /* 3. Barra preferiti dentro dock + colore/stile dedicato in fondo */
  let favRail = null, favAdd = null, dockStyleSep = null, dockStyleBtn = null;
  if (dock) {
    favRail = document.createElement('span');
    favRail.className = 'fav-rail';
    favRail.setAttribute('role', 'group');
    favRail.setAttribute('aria-label', 'Strumenti preferiti');

    favAdd = document.createElement('button');
    favAdd.type = 'button';
    favAdd.className = 'fav-add';
    favAdd.dataset.fav = 'cust';
    favAdd.setAttribute('aria-label', 'Personalizza barra preferiti e schede');
    favAdd.dataset.tip = 'Personalizza barra preferiti e schede';
    favAdd.innerHTML = ic('plus', 15);

    dockStyleSep = document.createElement('i');
    dockStyleSep.className = 'fb7-fav-sep';
    dockStyleSep.hidden = true;

    dockStyleBtn = document.createElement('button');
    dockStyleBtn.type = 'button';
    dockStyleBtn.className = 'fb7-fav-style';
    dockStyleBtn.dataset.fb7DockStyle = '1';
    dockStyleBtn.setAttribute('aria-haspopup', 'dialog');
    dockStyleBtn.hidden = true;

    dock.append(favRail, favAdd, dockStyleSep, dockStyleBtn);
    dock.dataset.favbar = 'on';
  }

  const fb = {
    adapter, el, bar, dock, stage, catsEl, thumb, addTabBtn, utilEl, favBtn, libBtn, editBanner, libEl, rib, favRail, favAdd, dockStyleSep, dockStyleBtn,
    _popHost: adapter.popHost || null,
    ribAnchor: null, thumbStop: null, thumbRect: null,
    _morphStop: null, _moreMorphStop: null, _pickCloseT: null, _kbGuideT: null,
    _prevOverflowIds: new Set(), _lastLayoutTab: null, _sqAnims: [], _preGeom: null,
    morePop: null, moreKind: null, moreBoxId: null,
    custEl: null, ribOverflow: [], editingTab: null,
    customizing: false, libOpen: false,
    _libMode: 'cats', _libFilter: 'all', _libQuery: '', _libOpenCats: new Set(), _libKbIdx: -1,
    _recents: [], _undo: [], _lastDeckItem: new Map(), _dockStyleSpec: null,
    get key() { return getKey(); },
    get favKey() { return adapter.favKey || adapter.key; },
    get st() { return getSt(); },
  };
  if (dock) dock._fb = fb;
  FB_LIVE.add(fb);

  const normFavId = (id) => (adapter.normId ? adapter.normId(id) : id);
  const isPinnedFav = (id) => {
    const n = normFavId(id);
    return getSt().items.some((x) => normFavId(x) === n);
  };

  /* ——— moduli disponibili e risoluzione voci di un riquadro ——— */
  const getModulesMap = () => {
    const mods = adapter.modules();
    const map = new Map();
    for (const m of mods) map.set(m.id, m);
    return map;
  };

  const getAllTabs = () => {
    const st = getSt();
    const ctx = adapter.ctxTabs ? adapter.ctxTabs() : [];
    return [...st.tabs.map((t) => ({ ...t, ctx: false })), ...ctx.map((t) => ({ ...t, ctx: true }))];
  };

  const findTabObj = (tabId) => {
    const st = getSt();
    const own = st.tabs.find((t) => t.id === tabId);
    if (own) return { tab: own, ctx: false };
    const ctx = adapter.ctxTabs ? adapter.ctxTabs().find((t) => t.id === tabId) : null;
    if (ctx) return { tab: ctx, ctx: true };
    return null;
  };

  const resolveBoxData = (boxObj, modsMap) => {
    const mod = modsMap.get(boxObj.id);
    if (!mod) return null;
    const rawView = boxObj.view || mod.defaultView || 'rows';
    const view = (rawView === 'tiles' || rawView === 'rows' || rawView === 'icons') ? rawView : (mod.defaultView || 'rows');
    const iconSize = view === 'tiles' ? 17 : 15;
    const extraSet = new Set(boxObj.extra || []);
    const baseIds = Array.isArray(boxObj.order) && boxObj.order.length ? boxObj.order : (mod.defaultItems || []);
    /* conserva anche eventuali voci nuove del modulo se non sono già presenti */
    const seen = new Set();
    const visIds = [];
    for (const id of baseIds) {
      if (seen.has(id) || extraSet.has(id)) continue;
      seen.add(id); visIds.push(id);
    }
    if (!boxObj.order) {
      for (const id of (mod.defaultItems || [])) {
        if (seen.has(id) || extraSet.has(id)) continue;
        seen.add(id); visIds.push(id);
      }
    }
    const items = visIds.map((id) => adapter.resolve(id, iconSize)).filter(Boolean);
    const extra = (boxObj.extra || []).map((id) => adapter.resolve(id, 15)).filter(Boolean);
    return {
      id: boxObj.id,
      title: mod.title,
      shortTitle: mod.shortTitle || mod.title,
      icon: mod.icon || 'grid',
      view,
      w: boxObj.w === undefined ? 'fit' : boxObj.w,
      size: boxObj.size || 'auto',
      items,
      extra,
      ref: boxObj,
    };
  };

  const tabHasActive = (tab, modsMap) => {
    for (const b of (tab.boxes || [])) {
      const d = resolveBoxData(b, modsMap);
      if (!d) continue;
      if ([...d.items, ...d.extra].some((it) => !it.isAction && it.on)) return true;
    }
    return false;
  };

  const tabIconHtml = (tab, modsMap) => {
    if (tab.icon) return ic(tab.icon, 15);
    for (const b of (tab.boxes || [])) {
      const d = resolveBoxData(b, modsMap);
      if (!d) continue;
      const act = [...d.items, ...d.extra].find((it) => !it.isAction && it.on);
      if (act && act.icon) return act.icon;
      if (d.items[0] && d.items[0].icon) return d.items[0].icon;
    }
    return ic('grid', 15);
  };

  /* ——— pastiglia elastica sulla barra superiore ——— */
  const placeThumb = (anim = true) => {
    if (fb.thumbStop) { fb.thumbStop(); fb.thumbStop = null; }
    const st = getSt();
    const openId = !rib.hidden ? st.openTab : null;
    const btn = openId ? $(`[data-svb-head="${openId}"]`, catsEl) : null;
    if (!btn || !btn.offsetWidth) {
      thumb.style.setProperty('opacity', '0');
      fb.thumbRect = null;
      return;
    }
    const toX = btn.offsetLeft, toW = btn.offsetWidth, prev = fb.thumbRect;
    thumb.style.setProperty('opacity', '1');
    if (!anim || reduced() || !prev) {
      thumb.style.setProperty('transform', `translateX(${toX}px)`);
      thumb.style.setProperty('width', `${toW}px`);
      fb.thumbRect = { x: toX, w: toW };
      return;
    }
    const fromX = prev.x, fromW = prev.w;
    fb.thumbStop = runSpring('snap', 0, 1, (t) => {
      const x = fromX + (toX - fromX) * t, w = fromW + (toW - fromW) * t;
      thumb.style.setProperty('transform', `translateX(${x.toFixed(1)}px)`);
      thumb.style.setProperty('width', `${w.toFixed(1)}px`);
      fb.thumbRect = { x, w };
    }, () => {
      fb.thumbStop = null;
      thumb.style.setProperty('transform', `translateX(${toX}px)`);
      thumb.style.setProperty('width', `${toW}px`);
      fb.thumbRect = { x: toX, w: toW };
    });
  };

  const fitBar = () => {
    if (bar.dataset.fb !== 'on') return;
    bar.removeAttribute('data-svb-slim');
    bar.removeAttribute('data-svb-compact');
    if (!catsEl.clientWidth) return;
    if (catsEl.scrollWidth > catsEl.clientWidth + 1) bar.dataset.svbSlim = 'true';
    if (catsEl.scrollWidth > catsEl.clientWidth + 1) bar.dataset.svbCompact = 'true';
  };

  /* ——— render interno di icone / campi valore / barre colore ——— */
  const renderIconInner = (it, isTile) => {
    if (it.isFs) return `<span class="svb-ic svb-fs-in">${it.fsHtml}</span>`;
    if (it.customHtml) return `<span class="svb-ic">${it.customHtml}</span>`;
    if (it.val) {
      return isTile
        ? `<span class="svb-tile-val"><span>${esc(it.val)}</span>${ic('caret-down', 11)}</span>`
        : '';
    }
    const glyphHtml = it.glyph ? `<span class="of-gl ${esc(it.gcls || '')}" aria-hidden="true">${esc(it.glyph)}</span>` : it.icon;
    const cbar = it.hasColor ? `<i class="of-cbar"></i>` : '';
    return `<span class="svb-ic">${glyphHtml}${cbar}</span>`;
  };

  const applyItemVars = (rootEl, items) => {
    for (const it of items) {
      if (!it || (!it.hasColor && !it.vars && !it.fsVars)) continue;
      for (const elBtn of $$(`[data-svb-pick="${it.id}"], [data-fav-id="${it.id}"]`, rootEl)) {
        if (it.hasColor) elBtn.style.setProperty('--fb-col', it.color || 'transparent');
        if (it.vars) for (const [k, v] of Object.entries(it.vars)) elBtn.style.setProperty(k, v);
        if (it.fsVars) for (const [k, v] of Object.entries(it.fsVars)) elBtn.style.setProperty(k, v);
      }
    }
  };

  /* ——— azioni su preferiti ——— */
  const setFavOn = (on) => {
    const st = getSt();
    st.favOn = !!on;
    fbSave(st);
    fbRefreshKind(fb.favKey);
    if (adapter.onLayoutChange) requestAnimationFrame(() => adapter.onLayoutChange());
  };

  const setFavLabels = (on) => {
    const st = getSt();
    st.favLabels = !!on;
    fbSave(st);
    fbRefreshKind(fb.favKey);
  };

  const setRibLabels = (on) => {
    const st = getSt();
    st.ribLabels = !!on;
    fbSave(st);
    for (const other of FB_LIVE) {
      if (other.key !== fb.key || !other.el.isConnected) continue;
      if (other.adapter.v61) other.rib.dataset.ribLabels = st.ribLabels ? 'on' : 'off';
    }
    fbRefreshKind(fb.key);
    if (adapter.onLayoutChange) requestAnimationFrame(() => adapter.onLayoutChange());
  };

  const setPinned = (on) => {
    const st = getSt();
    st.pinned = !!on;
    if (st.pinned) {
      const tabs = getAllTabs();
      if (!st.openTab || !tabs.some((t) => t.id === st.openTab)) {
        const def = tabs.find((t) => t.id === st.lastTab) || tabs[0];
        if (def) st.openTab = def.id;
      }
    }
    fbSave(st);
    for (const other of FB_LIVE) {
      if (other.key !== fb.key || !other.el.isConnected) continue;
      if (st.pinned) {
        const found = other.findTab(st.openTab) || other.findTab(st.lastTab) || { tab: other.getAllTabs()[0], ctx: false };
        if (found && found.tab) other.openRib(found.tab.id, $(`[data-svb-head="${found.tab.id}"]`, other.catsEl), false);
      } else if (!other.rib.hidden) {
        if (other.stopRibMorph) other.stopRibMorph();
        other.rib.dataset.pinned = 'false';
        other.placeRib(other.ribAnchor);
        other.updateRibEnd();
        other.layoutRib();
      }
      other.sync();
      if (other.adapter.onLayoutChange) requestAnimationFrame(() => other.adapter.onLayoutChange());
    }
  };

  const insertFavAt = (rawId, idx = null) => {
    const st = getSt();
    const norm = normFavId(rawId);
    const cur = st.items.findIndex((x) => normFavId(x) === norm);
    const existed = cur >= 0;
    if (existed) {
      const [moved] = st.items.splice(cur, 1);
      const to = idx === null ? st.items.length : clamp(idx > cur ? idx - 1 : idx, 0, st.items.length);
      st.items.splice(to, 0, moved);
    } else {
      const to = idx === null ? st.items.length : clamp(idx, 0, st.items.length);
      st.items.splice(to, 0, norm);
    }
    if (!st.favOn) st.favOn = true;
    fbSave(st);
    fbRefreshKind(fb.favKey);
    const it = adapter.resolve(norm, 15);
    if (!existed && it) toast(`Copiato nella barra preferiti: <b>${esc(it.fullLabel || it.label)}</b>.`, { log: false });
    return true;
  };

  const togglePin = (rawId) => {
    const st = getSt();
    const norm = normFavId(rawId);
    const idx = st.items.findIndex((x) => normFavId(x) === norm);
    const it = adapter.resolve(norm, 15);
    if (idx >= 0) {
      st.items.splice(idx, 1);
      fbSave(st);
      fbRefreshKind(fb.favKey);
      if (it) toast(`Tolto dalla barra preferiti: <b>${esc(it.fullLabel || it.label)}</b>.`, { log: false });
      return false;
    }
    st.items.push(norm);
    if (!st.favOn) st.favOn = true;
    fbSave(st);
    fbRefreshKind(fb.favKey);
    if (it) toast(`Copiato nella barra preferiti: <b>${esc(it.fullLabel || it.label)}</b>.`, { log: false });
    return true;
  };

  const removeFavAt = (idx) => {
    const st = getSt();
    if (idx < 0 || idx >= st.items.length) return;
    const rawId = st.items[idx];
    const it = rawId === 'sep' ? { fullLabel: 'Separatore' } : adapter.resolve(rawId, 15);
    st.items.splice(idx, 1);
    fbSave(st);
    fbRefreshKind(fb.favKey);
    if (it) toast(`Tolto dalla barra preferiti: <b>${esc(it.fullLabel || it.label)}</b>.`, { log: false });
  };

  const moveFavIndex = (fromIdx, toIdx) => {
    const st = getSt();
    if (fromIdx < 0 || fromIdx >= st.items.length) return;
    const [item] = st.items.splice(fromIdx, 1);
    const dst = clamp(toIdx > fromIdx ? toIdx - 1 : toIdx, 0, st.items.length);
    st.items.splice(dst, 0, item);
    fbSave(st);
    fbRefreshKind(fb.favKey);
  };

  /* ——— gestione schede e riquadri + annulla modifiche + recenti + 6+1 deck ——— */
  const snapshotTabs = () => JSON.stringify(getSt().tabs);
  const restoreTabsSnap = (snapJson, reopenId) => {
    const st = getSt();
    st.tabs = fbCloneTabs(JSON.parse(snapJson));
    if (reopenId && st.tabs.some((t) => t.id === reopenId)) { st.openTab = reopenId; st.lastTab = reopenId; }
    fbSave(st);
    fbRefreshKind(fb.key);
  };

  const syncUndoBtn = () => {
    const btn = $('[data-fb7-undo]', editBanner);
    const cnt = $('.fb7-undo-cnt', editBanner);
    if (!btn) return;
    const n = fb._undo.length;
    btn.disabled = n === 0;
    if (cnt) {
      cnt.hidden = n === 0;
      cnt.textContent = String(n);
    }
  };

  const pushUndo = (label) => {
    const st = getSt();
    fb._undo.push({ tabs: JSON.stringify(st.tabs), items: st.items.slice(), openTab: st.openTab, label });
    if (fb._undo.length > 30) fb._undo.shift();
    syncUndoBtn();
  };

  const popUndo = () => {
    if (!fb._undo.length) return;
    const snap = fb._undo.pop();
    const st = getSt();
    st.tabs = fbCloneTabs(JSON.parse(snap.tabs));
    st.items = snap.items.slice();
    if (snap.openTab && st.tabs.some((t) => t.id === snap.openTab)) st.openTab = snap.openTab;
    else if (st.pinned) st.openTab = st.tabs[0]?.id || null;
    fbSave(st);
    syncUndoBtn();
    fbRefreshKind(fb.key);
    fbRefreshKind(fb.favKey);
    if (fb.libOpen) paintLibrary();
    toast(`Annullato: ${esc(snap.label || 'ultima modifica')}.`, { log: false });
  };

  const recordRecent = (id) => {
    if (!id || id === 'sep') return;
    const idx = fb._recents.indexOf(id);
    if (idx >= 0) fb._recents.splice(idx, 1);
    fb._recents.unshift(id);
    if (fb._recents.length > 5) fb._recents.length = 5;
    if (fb.libOpen) paintLibraryRecents();
  };

  const updateLibTop = () => {
    const er = el.getBoundingClientRect();
    const ref = fb.customizing ? editBanner : bar;
    let bottom = ref.getBoundingClientRect().bottom;
    const bands = $('.dx-bands', el);
    if (bands && !bands.hidden) {
      const br = bands.getBoundingClientRect();
      if (br.height > 0 && br.bottom > bottom) bottom = br.bottom;
    }
    const top = Math.max(40, Math.round(bottom - er.top + 6));
    el.style.setProperty('--fb7-lib-top', `${top}px`);
    return top;
  };

  const getFreeBounds = () => {
    const er = el.getBoundingClientRect();
    const erW = er.width || el.clientWidth || 0;
    const libOpen = fb.libOpen && !libEl.hidden;
    const narrowLib = erW > 0 && erW < 780;
    let leftMin = 10;
    let rightMax = Math.max(250, Math.round(erW - (libOpen && !narrowLib ? 336 : 10)));
    if (stage && stage !== el) {
      const sr = stage.getBoundingClientRect();
      if (sr.width > 120) {
        leftMin = Math.max(10, Math.round(sr.left - er.left + 10));
        const stageRight = Math.round(sr.right - er.left - 10);
        if (stageRight > leftMin + 120) rightMax = Math.min(rightMax, stageRight);
      }
    }
    const availW = Math.max(220, rightMax - leftMin);
    return { er, erW, libOpen, narrowLib, leftMin, rightMax, availW };
  };

  const setCustomizing = (on) => {
    const next = !!on;
    if (fb.customizing === next) return;
    fb.customizing = next;
    el.dataset.fbCustomizing = String(next);
    const fBtn = $('[data-fb7-toggle-edit]', libEl);
    if (fBtn) {
      fBtn.innerHTML = next
        ? `${ic('check', 14)}<span>Esci da Modifica barra</span>`
        : `${ic('settings', 14)}<span>Personalizza la barra</span>`;
    }
    syncUndoBtn();
    if (next && !fb.libOpen) openLibrary(false, false);
    if (fb.libOpen) paintLibrary();
    const reposition = () => {
      updateLibTop();
      layoutRib(true);
      placeRib(fb.ribAnchor);
      if (adapter.onLayoutChange) adapter.onLayoutChange();
    };
    requestAnimationFrame(reposition);
    setTimeout(reposition, 230);
  };

  const deckTopItems = (bd) => {
    const all = [...bd.items, ...bd.extra];
    if (all.length <= 3) return { top: all, rest: 0 };
    const top = all.slice(0, 3);
    const activeIt = all.find((it) => !it.isAction && it.on);
    const promotedId = fb._lastDeckItem.get(bd.id);
    const preferred = activeIt || (promotedId ? all.find((it) => it.id === promotedId) : null);
    if (preferred && !top.some((x) => x.id === preferred.id)) {
      top[2] = preferred;
    }
    return { top, rest: Math.max(0, all.length - 3) };
  };

  const flyChipToDeckSlot = (fromEl, boxId, iconHtml) => {
    if (reduced() || !fromEl || !boxId || !iconHtml) return;
    const fr = fromEl.getBoundingClientRect();
    requestAnimationFrame(() => {
      const bx = $(`.fbx[data-fbx-id="${boxId}"]`, rib);
      if (!bx || bx.dataset.folded !== 'true') return;
      const slots = $$('.v64-deck-ic', bx);
      const dst = slots[2] || slots[slots.length - 1];
      if (!dst) return;
      const dr = dst.getBoundingClientRect();
      const chip = document.createElement('div');
      chip.className = 'fb7-fly-chip';
      chip.innerHTML = iconHtml;
      chip.style.left = `${Math.round(fr.left + fr.width / 2 - 14)}px`;
      chip.style.top = `${Math.round(fr.top + fr.height / 2 - 14)}px`;
      document.body.append(chip);
      const dx = (dr.left + dr.width / 2) - (fr.left + fr.width / 2);
      const dy = (dr.top + dr.height / 2) - (fr.top + fr.height / 2);
      const anim = chip.animate([
        { opacity: 0.96, transform: 'translate3d(0,0,0) scale(1.08)' },
        { opacity: 1, transform: `translate3d(${(dx * 0.55).toFixed(1)}px, ${(dy * 0.55 - 12).toFixed(1)}px, 0) scale(0.95)`, offset: 0.55 },
        { opacity: 0, transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.62)` },
      ], { duration: 280 * SLOW, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
      anim.onfinish = () => chip.remove();
      anim.oncancel = () => chip.remove();
    });
  };

  const stopRibMorph = () => {
    if (fb._morphStop) { fb._morphStop(); fb._morphStop = null; }
    rib.style.removeProperty('width');
    rib.style.removeProperty('overflow');
  };

  const setBoxWidth = (tabId, boxId, w) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const b = found.tab.boxes.find((x) => x.id === boxId);
    if (!b) return;
    if (w === 'fill') {
      for (const o of found.tab.boxes) {
        if (o !== b && o.w === 'fill') o.w = 'fit';
      }
    }
    b.w = w;
    if (!found.ctx) fbSave(getSt());
    const boxEl = $(`.fbx[data-fbx-id="${boxId}"]`, rib);
    if (boxEl) {
      stopRibMorph();
      const w0 = (adapter.v61 && !reduced()) ? boxEl.getBoundingClientRect().width : 0;
      applyBoxWidthStyle(boxEl, b);
      layoutRib();
      if (!getSt().pinned) placeRib(fb.ribAnchor);
      if (w0 && adapter.v61 && !reduced()) {
        const w1 = boxEl.getBoundingClientRect().width;
        if (Math.abs(w1 - w0) > 2) {
          spring(boxEl, 'soft', (k) => ({ width: `${(w0 + (w1 - w0) * k).toFixed(1)}px` }));
        }
      }
    } else fbRefreshKind(fb.key);
  };

  const setBoxView = (tabId, boxId, view) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const b = found.tab.boxes.find((x) => x.id === boxId);
    if (!b) return;
    if (view === 'folder') {
      setBoxSize(tabId, boxId, 'fold');
      return;
    }
    const nextView = (view === 'tiles' || view === 'rows' || view === 'icons') ? view : 'rows';
    b.view = nextView;
    if (adapter.v61 && b.size === 'fold') b.size = 'auto';
    if (b.w !== 'fill') b.w = 'fit';
    if (!found.ctx) fbSave(getSt());
    closeMore(true);
    /* v66: l'animazione (FLIP dei riquadri e delle voci) la fa layoutRib partendo dalla fotografia presa in fillRib */
    fbRefreshKind(fb.key);
  };

  const bringBoxIntoView = (tabId, boxId) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const list = found.tab.boxes;
    const i = list.findIndex((x) => x.id === boxId);
    if (i < 0) return;
    const b = list[i];
    /* promuove il riquadro e rilassa eventuali altri 'open' secondari così l'auto-arrangiamento gli fa subito spazio */
    for (let k = 1; k < list.length; k++) {
      if (list[k] !== b && list[k].size === 'open') list[k].size = 'auto';
    }
    b.size = 'open';
    b.w = 'fit';
    if (!found.ctx && i > 1) {
      list.splice(i, 1);
      list.splice(1, 0, b);
    }
    if (!found.ctx) fbSave(getSt());
    closeMore(true);
    fbRefreshKind(fb.key);
  };

  const stepBox = (tabId, boxId, dir) => {
    const found = findTabObj(tabId);
    if (!found || found.ctx) return;
    const list = found.tab.boxes;
    const i = list.findIndex((b) => b.id === boxId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= list.length) return;
    const [b] = list.splice(i, 1);
    list.splice(j, 0, b);
    fbSave(getSt());
    fbRefreshKind(fb.key);
  };

  const setBoxSize = (tabId, boxId, size) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const b = found.tab.boxes.find((x) => x.id === boxId);
    if (!b) return;
    const nextSize = (size === 'open' || size === 'fold') ? size : 'auto';
    b.size = nextSize;
    b.w = 'fit';
    if (!found.ctx) fbSave(getSt());
    closeMore(true);
    const sc = $('.svb-rib-scroll', rib);
    const boxEl = sc ? $(`.fbx[data-fbx-id="${boxId}"]`, sc) : null;
    if (boxEl && !rib.hidden) {
      stopRibMorph();
      const allVis = $$('.fbx', sc).filter((x) => !x.hidden);
      const before = new Map(allVis.map((x) => [x, x.getBoundingClientRect()]));
      if (boxEl._fbxData) boxEl._fbxData.size = nextSize;
      applyBoxWidthStyle(boxEl, b);
      if (adapter.v61) {
        /* v66: layoutRib fotografa lo stato visibile, ricalcola e anima da sé (riquadro che si chiude o si apre + vicini che scivolano) */
        layoutRib();
        if (!getSt().pinned) placeRib(fb.ribAnchor);
        return;
      }
      layoutRib();
      if (!getSt().pinned) placeRib(fb.ribAnchor);
      if (!reduced()) {
        for (const o of $$('.fbx', sc).filter((x) => !x.hidden)) {
          const r0 = before.get(o);
          if (!r0) continue;
          const r1 = o.getBoundingClientRect();
          if (o === boxEl) {
            o.animate([{ opacity: 0.45, transform: 'scale(0.94)' }, { opacity: 1, transform: 'none' }], {
              duration: 190 * SLOW, easing: 'cubic-bezier(0.22, 1.15, 0.36, 1)',
            });
          } else if (o !== boxEl && Math.abs(r0.left - r1.left) > 1) {
            o.animate([{ transform: `translateX(${(r0.left - r1.left).toFixed(1)}px)` }, { transform: 'none' }], {
              duration: 260 * SLOW, easing: 'cubic-bezier(0.22, 1.15, 0.36, 1)',
            });
          }
        }
      }
    } else fbRefreshKind(fb.key);
  };

  const addBoxToTab = (tabId, modId, at = null) => {
    const st = getSt();
    const tab = st.tabs.find((t) => t.id === tabId);
    const mod = getModulesMap().get(modId);
    if (!tab || !mod) return;
    if (tab.boxes.some((b) => b.id === modId)) return;
    const b = { id: modId, w: 'fit', size: 'auto', view: mod.defaultView || 'rows', order: null, extra: [] };
    if (at === null) tab.boxes.push(b);
    else tab.boxes.splice(clamp(at, 0, tab.boxes.length), 0, b);
    fbSave(st);
    fbRefreshKind(fb.key);
  };

  const removeBoxFromTab = (tabId, boxId, quiet = false) => {
    const st = getSt();
    const tab = st.tabs.find((t) => t.id === tabId);
    if (!tab) return null;
    const i = tab.boxes.findIndex((b) => b.id === boxId);
    if (i < 0) return null;
    const snap = snapshotTabs();
    const mod = getModulesMap().get(boxId);
    const [old] = tab.boxes.splice(i, 1);
    fbSave(st);
    closeMore(true);
    fbRefreshKind(fb.key);
    if (!quiet) {
      toast(`«${esc(mod ? mod.title : boxId)}» tolto da «${esc(tab.name)}».`, {
        action: 'Annulla',
        run: () => restoreTabsSnap(snap, tabId),
      });
    }
    return old;
  };

  const moveBoxToTab = (fromTabId, boxId, toTabId) => {
    const st = getSt();
    const src = st.tabs.find((t) => t.id === fromTabId);
    const dst = st.tabs.find((t) => t.id === toTabId);
    if (!src || !dst || src === dst) return;
    const i = src.boxes.findIndex((b) => b.id === boxId);
    if (i < 0) return;
    const mod = getModulesMap().get(boxId);
    const [moved] = src.boxes.splice(i, 1);
    const had = dst.boxes.some((b) => b.id === boxId);
    if (!had) {
      if (moved.w === 'fill' && dst.boxes.some((b) => b.w === 'fill')) moved.w = 'fit';
      dst.boxes.push(moved);
    }
    fbSave(st);
    closeMore(true);
    fbRefreshKind(fb.key);
    const tb = $(`[data-svb-head="${dst.id}"]`, catsEl);
    if (tb) tween(tb, [{ color: 'var(--accent)' }, { color: 'var(--accent)', offset: 0.6 }, {}], 800);
    toast(
      had
        ? `«${esc(mod ? mod.title : boxId)}» era già in «${esc(dst.name)}».`
        : `«${esc(mod ? mod.title : boxId)}» spostato in «${esc(dst.name)}».`,
      { action: 'Mostra', run: () => openRib(dst.id, $(`[data-svb-head="${dst.id}"]`, catsEl), true) },
    );
  };

  const newTab = (withBox = null, startEdit = true) => {
    const st = getSt();
    const mod = withBox ? getModulesMap().get(withBox.id) : null;
    const tab = {
      id: `t${++st.seq}`,
      name: mod ? mod.title : 'Nuova scheda',
      icon: mod ? (mod.icon || 'grid') : 'grid',
      boxes: withBox ? [withBox] : [],
    };
    st.tabs.push(tab);
    st.openTab = tab.id;
    st.lastTab = tab.id;
    fbSave(st);
    fbRefreshKind(fb.key);
    openRib(tab.id, $(`[data-svb-head="${tab.id}"]`, catsEl), true);
    if (startEdit) requestAnimationFrame(() => editTab(tab.id));
    return tab;
  };

  const deleteTab = (tabId) => {
    const st = getSt();
    if (st.tabs.length < 2) return;
    const i = st.tabs.findIndex((t) => t.id === tabId);
    if (i < 0) return;
    const snap = snapshotTabs();
    const [old] = st.tabs.splice(i, 1);
    if (st.openTab === tabId) st.openTab = st.pinned ? (st.tabs[Math.max(0, i - 1)]?.id || null) : null;
    if (st.lastTab === tabId) st.lastTab = st.tabs[0]?.id || null;
    fbSave(st);
    closeMore(true);
    if (!st.openTab) closeRib(true);
    fbRefreshKind(fb.key);
    toast(
      `Scheda «${esc(old.name)}» eliminata${old.boxes.length ? ` (${old.boxes.length} ${old.boxes.length === 1 ? 'riquadro' : 'riquadri'})` : ''}.`,
      { action: 'Annulla', run: () => restoreTabsSnap(snap, old.id) },
    );
  };

  const moveTab = (tabId, dir) => {
    const st = getSt();
    const i = st.tabs.findIndex((t) => t.id === tabId);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= st.tabs.length) return;
    const [t] = st.tabs.splice(i, 1);
    st.tabs.splice(j, 0, t);
    fbSave(st);
    fbRefreshKind(fb.key);
  };

  const resetTabs = () => {
    const st = getSt();
    const snap = snapshotTabs();
    st.tabs = fbCloneTabs(adapter.defaultTabs());
    st.lastTab = st.tabs[0]?.id || null;
    if (st.openTab && !st.tabs.some((t) => t.id === st.openTab)) {
      st.openTab = st.pinned ? st.lastTab : null;
    }
    fbSave(st);
    closeMore(true);
    fbRefreshKind(fb.key);
    toast('Schede e riquadri riportati a quelli di serie.', {
      action: 'Annulla',
      run: () => restoreTabsSnap(snap, st.lastTab),
    });
  };

  const resetAll = () => {
    const st = getSt();
    st.favOn = true;
    st.favLabels = false;
    st.ribLabels = true;
    st.pinned = true;
    st.items = st.defaults.slice();
    st.tabs = fbCloneTabs(adapter.defaultTabs());
    st.lastTab = st.tabs[0]?.id || null;
    st.openTab = st.lastTab;
    st.seq = 1;
    fb._undo = [];
    fb._lastDeckItem.clear();
    syncUndoBtn();
    fbSave(st);
    closeMore(true);
    closeCust();
    if (fb.customizing) setCustomizing(false);
    if (fb.libOpen) closeLibrary(true);
    fbRefreshKind(fb.key);
    fbRefreshKind(fb.favKey);
  };

  /* ——— rinomina scheda sul posto (identica a margin.js:384, con iconPick!) ——— */
  const editTab = (tabId) => {
    const st = getSt();
    const tab = st.tabs.find((t) => t.id === tabId);
    const b = $(`[data-svb-head="${tabId}"]`, catsEl);
    if (!tab || !b || b.classList.contains('editing')) return;
    fb.editingTab = tabId;
    const wrap = document.createElement('span');
    wrap.className = 'svb-head editing';
    wrap.dataset.svbHead = tabId;
    wrap.innerHTML = `<button type="button" class="svb-tab-ico" aria-label="Cambia figura" aria-haspopup="listbox" data-tip="Cambia figura">${ic(tab.icon || 'grid', 15)}</button>`
      + `<input class="svb-tab-in" value="${esc(tab.name)}" maxlength="24" aria-label="Nome della scheda" spellcheck="false" autocomplete="off">`;
    b.replaceWith(wrap);
    hideTip();
    const input = $('input', wrap);
    const icoB = $('.svb-tab-ico', wrap);
    input.focus();
    input.select();
    placeThumb(false);

    let over = false, icon = tab.icon || 'grid';
    const away = (e) => { if (!wrap.contains(e.target) && !(typeof pickEl !== 'undefined' && pickEl && pickEl.contains(e.target))) end(true); };
    const end = (commit) => {
      if (over) return;
      over = true;
      fb.editingTab = null;
      removeEventListener('pointerdown', away, true);
      if (typeof closePick === 'function') closePick();
      const val = input.value.trim();
      if (commit) {
        if (val) tab.name = val;
        tab.icon = icon;
        fbSave(st);
      }
      fbRefreshKind(fb.key);
      const nb = $(`[data-svb-head="${tabId}"]`, catsEl);
      if (nb && commit !== null) nb.focus({ preventScroll: true });
    };
    wrap.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter' && e.target === input) { e.preventDefault(); end(true); }
      else if (e.key === 'Escape') { e.preventDefault(); end(false); }
    });
    input.addEventListener('input', () => { fitBar(); placeThumb(false); });
    wrap.addEventListener('focusout', () => setTimeout(() => {
      if (!wrap.contains(document.activeElement) && !(typeof pickEl !== 'undefined' && pickEl && pickEl.contains(document.activeElement))) end(true);
    }, 0));
    icoB.addEventListener('click', (e) => {
      e.stopPropagation();
      if (typeof iconPick !== 'function') return;
      if (typeof pickEl !== 'undefined' && pickEl) { closePick(); input.focus(); return; }
      iconPick(icoB, icon, (k) => { icon = k; icoB.innerHTML = ic(k, 15); closePick(); input.focus(); });
    });
    addEventListener('pointerdown', away, true);
  };

  /* ——— spostamento di un singolo strumento dentro/tra riquadri o in Altro ——— */
  const ensureBoxOrder = (boxObj, modsMap) => {
    const mod = modsMap.get(boxObj.id);
    if (!Array.isArray(boxObj.order)) {
      const exSet = new Set(boxObj.extra || []);
      boxObj.order = (mod ? mod.defaultItems || [] : []).filter((id) => !exSet.has(id));
    }
    if (!Array.isArray(boxObj.extra)) boxObj.extra = [];
  };

  const moveItemInTab = (tabId, itemId, targetBoxId, targetZone, targetIdx = null) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const modsMap = getModulesMap();
    const tab = found.tab;
    /* rimuovi l'item da qualunque riquadro/extra della scheda */
    for (const b of tab.boxes) {
      ensureBoxOrder(b, modsMap);
      const i1 = b.order.indexOf(itemId);
      if (i1 >= 0) {
        b.order.splice(i1, 1);
        if (b.id === targetBoxId && targetZone === 'main' && targetIdx !== null && i1 < targetIdx) targetIdx--;
      }
      const i2 = b.extra.indexOf(itemId);
      if (i2 >= 0) {
        b.extra.splice(i2, 1);
        if (b.id === targetBoxId && targetZone === 'extra' && targetIdx !== null && i2 < targetIdx) targetIdx--;
      }
    }
    const dst = tab.boxes.find((b) => b.id === targetBoxId);
    if (!dst) return;
    ensureBoxOrder(dst, modsMap);
    const list = targetZone === 'extra' ? dst.extra : dst.order;
    if (targetIdx === null || targetIdx < 0 || targetIdx > list.length) list.push(itemId);
    else list.splice(targetIdx, 0, itemId);
    if (!found.ctx) fbSave(getSt());
    fbRefreshKind(fb.key);
    /* aggiorna Altro se era aperto */
    if (fb.morePop) {
      if (fb.moreKind === 'box') {
        const boxEl = $(`.fbx[data-fbx-id="${fb.moreBoxId}"]`, rib);
        const ov = boxEl && boxEl._fbxOverflow;
        if (ov && ov.length) fillMorePop(fb.morePop, ov, boxEl.dataset.fbxTitle || 'Altro', fb.moreBoxId);
        else closeMore(true);
      } else if (fb.ribOverflow.length) {
        fillMorePop(fb.morePop, fb.ribOverflow, 'Altri riquadri', null);
      } else closeMore(true);
    }
  };

  const moveItemAcrossTabs = (fromTabId, itemId, toTabId, toBoxId = null, toZone = 'main', toIdx = null) => {
    if (!fromTabId || !toTabId || fromTabId === toTabId) {
      const dstFound = findTabObj(toTabId || fromTabId);
      const fallbackBox = toBoxId || (dstFound && dstFound.tab.boxes[0] && dstFound.tab.boxes[0].id);
      if (fallbackBox) moveItemInTab(toTabId || fromTabId, itemId, fallbackBox, toZone, toIdx);
      return;
    }
    const srcFound = findTabObj(fromTabId);
    const dstFound = findTabObj(toTabId);
    if (!srcFound || !dstFound) return;
    const modsMap = getModulesMap();
    const dstBox = (toBoxId && dstFound.tab.boxes.find((b) => b.id === toBoxId)) || dstFound.tab.boxes[0];
    if (!dstBox) {
      toast(`La scheda «${esc(dstFound.tab.name)}» non ha ancora riquadri.`);
      return;
    }
    for (const b of srcFound.tab.boxes) {
      ensureBoxOrder(b, modsMap);
      const i1 = b.order.indexOf(itemId);
      if (i1 >= 0) b.order.splice(i1, 1);
      const i2 = b.extra.indexOf(itemId);
      if (i2 >= 0) b.extra.splice(i2, 1);
    }
    for (const b of dstFound.tab.boxes) {
      ensureBoxOrder(b, modsMap);
      const i1 = b.order.indexOf(itemId);
      if (i1 >= 0) {
        b.order.splice(i1, 1);
        if (b.id === dstBox.id && toZone === 'main' && toIdx !== null && i1 < toIdx) toIdx--;
      }
      const i2 = b.extra.indexOf(itemId);
      if (i2 >= 0) {
        b.extra.splice(i2, 1);
        if (b.id === dstBox.id && toZone === 'extra' && toIdx !== null && i2 < toIdx) toIdx--;
      }
    }
    const list = toZone === 'extra' ? dstBox.extra : dstBox.order;
    if (toIdx === null || toIdx < 0 || toIdx > list.length) list.push(itemId);
    else list.splice(toIdx, 0, itemId);
    if (!srcFound.ctx || !dstFound.ctx) fbSave(getSt());
    fbRefreshKind(fb.key);
    const it = adapter.resolve(itemId, 15);
    const tb = $(`[data-svb-head="${dstFound.tab.id}"]`, catsEl);
    if (tb) tween(tb, [{ color: 'var(--accent)' }, { color: 'var(--accent)', offset: 0.6 }, {}], 800);
    if (getSt().openTab !== dstFound.tab.id) {
      toast(`«${esc(it ? (it.fullLabel || it.label) : itemId)}» spostato in «${esc(dstFound.tab.name)}».`, {
        action: 'Mostra',
        run: () => openRib(dstFound.tab.id, $(`[data-svb-head="${dstFound.tab.id}"]`, catsEl), true),
      });
    } else if (it) {
      toast(`«${esc(it.fullLabel || it.label)}» spostato in «${esc(dstFound.tab.name)}».`, { log: false });
    }
  };

  /* ——— menu della scheda (tasto destro o «+») ——— */
  const openAddBoxMenu = (anchor, tabId = null, kb = false) => {
    const st = getSt();
    const tid = tabId || st.openTab || st.lastTab || st.tabs[0]?.id;
    const tab = st.tabs.find((t) => t.id === tid) || st.tabs[0];
    const mods = adapter.modules();
    openMenu(anchor, () => [
      { h: tab ? `Riquadri in «${tab.name}»` : 'Riquadri' },
      ...mods.map((m) => {
        const has = tab && tab.boxes.some((b) => b.id === m.id);
        return {
          t: m.title,
          i: m.icon || 'grid',
          check: !!has,
          keep: true,
          run: () => {
            if (!tab) return;
            if (has) removeBoxFromTab(tab.id, m.id, true);
            else {
              addBoxToTab(tab.id, m.id);
              if (rib.hidden || st.openTab !== tab.id) openRib(tab.id, $(`[data-svb-head="${tab.id}"]`, catsEl), true);
            }
          },
        };
      }),
      '-',
      { t: 'Nuova scheda…', i: 'plus', run: () => newTab(null, true) },
      { t: 'Personalizza schede e preferiti…', i: 'settings', run: () => openCust(anchor, 'rib', tab?.id) },
      '-',
      { t: 'Rimetti le schede di serie', i: 'restore', run: () => resetTabs() },
    ], { label: 'Riquadri e schede', keyboard: kb, mark: true });
  };

  const openTabMenu = (anchor, tabId, at = null, kb = false) => {
    const st = getSt();
    const i = st.tabs.findIndex((t) => t.id === tabId);
    const tab = st.tabs[i];
    if (!tab) return;
    openMenu(anchor, () => [
      { t: 'Nome e figura…', i: 'pencil', hint: 'F2', run: () => editTab(tabId) },
      { t: 'Aggiungi un riquadro…', i: 'plus', run: () => requestAnimationFrame(() => openAddBoxMenu(anchor, tabId, false)) },
      { t: 'Nuova scheda…', i: 'plus', run: () => newTab(null, true) },
      '-',
      { t: 'Sposta a sinistra', i: 'arrow-left', off: i === 0, run: () => moveTab(tabId, -1) },
      { t: 'Sposta a destra', i: 'arrow-right', off: i === st.tabs.length - 1, run: () => moveTab(tabId, 1) },
      '-',
      { t: 'Rimetti le schede di serie', i: 'restore', run: () => resetTabs() },
      { t: 'Elimina la scheda', i: 'trash', danger: true, off: st.tabs.length < 2, run: () => deleteTab(tabId) },
    ], { at, keyboard: kb, mark: true, label: `Scheda ${tab.name}` });
  };

  /* ——— menu azioni della barra multifunzione ——— */
  const openBarActionsMenu = (anchor, kb = false) => {
    openMenu(anchor, () => {
      const st = getSt();
      return [
        { h: 'Barra multifunzione' },
        { t: 'Fissa la barra sullo spazio di lavoro', d: 'resta aperta mentre lavori', i: 'pin', check: !!st.pinned, run: () => setPinned(!getSt().pinned) },
        { t: 'Solo icone', d: 'nasconde i nomi degli strumenti su tutte le schede', i: 'text', check: !st.ribLabels, keep: true, run: () => setRibLabels(!getSt().ribLabels) },
        { t: 'Barra preferiti visibile', i: 'pin', check: !!st.favOn, keep: true, run: () => setFavOn(!getSt().favOn) },
        '-',
        { t: fb.customizing ? 'Esci da Modifica barra' : 'Modifica barra…', d: 'sblocca trascinamento e riordino', i: 'sparkle', check: !!fb.customizing, run: () => setCustomizing(!fb.customizing) },
        { t: fb.libOpen ? 'Chiudi Libreria' : 'Apri Libreria delle funzioni', i: 'library', run: () => (fb.libOpen ? closeLibrary() : openLibrary(true, false)) },
        '-',
        { t: 'Ripristina la barra di serie', i: 'restore', run: () => { pushUndo('Ripristino barra'); resetTabs(); } },
        { t: 'Ripiega la barra', i: 'caret-up', run: () => { if (getSt().pinned) setPinned(false); closeRib(false); } },
      ];
    }, { keyboard: kb, mark: true, label: 'Azioni della barra multifunzione' });
  };

  /* ——— menu del singolo riquadro (.fbx-menu o clic sugli occhi .fbx-grip) ——— */
  const openBoxMenu = (anchor, tabId, boxId, kb = false) => {
    const st = getSt();
    const found = findTabObj(tabId);
    if (!found) return;
    const list = found.tab.boxes;
    const i = list.findIndex((b) => b.id === boxId);
    const b = list[i];
    if (!b) return;
    const mod = getModulesMap().get(boxId);
    const curView = b.view || (mod && mod.defaultView) || 'rows';
    const curSize = b.size || 'auto';
    const otherTabs = found.ctx ? [] : st.tabs.filter((t) => t.id !== tabId);

    const sizeItems = adapter.v61
      ? [
        { h: 'Tipo di riquadro' },
        { t: 'Medaglioni', d: 'icone grandi con nome sotto', check: curSize !== 'fold' && curView === 'tiles', run: () => setBoxView(tabId, boxId, 'tiles') },
        { t: 'Righe (2 livelli)', d: 'icona e nome intero su 2 righe', check: curSize !== 'fold' && curView === 'rows', run: () => setBoxView(tabId, boxId, 'rows') },
        { t: 'Icone compatte (2 righe)', d: 'alta densità con nome al passaggio', check: curSize !== 'fold' && curView === 'icons', run: () => setBoxView(tabId, boxId, 'icons') },
        { t: 'Cartella (esplodibile)', d: 'si apre al clic con tutti i comandi', check: curSize === 'fold', run: () => setBoxView(tabId, boxId, 'folder') },
        '-',
        { h: 'Priorità spazio' },
        { t: 'Automatica', d: 'si adatta in 4 stadi allo spazio', check: curSize === 'auto', run: () => setBoxSize(tabId, boxId, 'auto') },
        { t: 'Sempre aperto', d: 'resta disteso mentre i vicini si compattano', check: curSize === 'open', run: () => setBoxSize(tabId, boxId, 'open') },
        { t: 'Sempre cartella', d: 'resta compatto di serie', check: curSize === 'fold', run: () => setBoxSize(tabId, boxId, 'fold') },
      ]
      : [
        { h: 'Larghezza' },
        { t: 'Quanto il contenuto', check: b.w === 'fit', run: () => setBoxWidth(tabId, boxId, 'fit') },
        { t: 'Compatto', d: 'mostra solo i primi strumenti e «+N»', check: typeof b.w === 'number' && b.w <= 145, run: () => setBoxWidth(tabId, boxId, curView === 'tiles' ? 128 : 138) },
        { t: 'Spazio restante', d: 'si allarga finché c\'è posto', check: b.w === 'fill', run: () => setBoxWidth(tabId, boxId, 'fill') },
        '-',
        { h: 'Aspetto' },
        { t: 'Medaglioni grandi', check: curView === 'tiles', run: () => setBoxView(tabId, boxId, 'tiles') },
        { t: 'Righe compatte (2 righe)', check: curView === 'rows', run: () => setBoxView(tabId, boxId, 'rows') },
      ];

    openMenu(anchor, () => [
      ...sizeItems,
      ...(!found.ctx ? [
        '-',
        { t: 'Sposta a sinistra', i: 'arrow-left', off: i === 0, run: () => stepBox(tabId, boxId, -1) },
        { t: 'Sposta a destra', i: 'arrow-right', off: i === list.length - 1, run: () => stepBox(tabId, boxId, 1) },
        ...(otherTabs.length ? [{ h: 'Sposta nella scheda' }, ...otherTabs.map((t) => ({ t: t.name, i: t.icon || 'grid', run: () => moveBoxToTab(tabId, boxId, t.id) }))] : []),
        { t: 'Sposta in una nuova scheda…', i: 'plus', run: () => { const moved = removeBoxFromTab(tabId, boxId, true); if (moved) newTab(moved, true); } },
        '-',
        { t: 'Togli da questa scheda', i: 'close', danger: true, run: () => removeBoxFromTab(tabId, boxId) },
      ] : []),
    ], { keyboard: kb, mark: true, label: `Riquadro ${mod ? mod.title : boxId}` });
  };

  /* ——— menu contestuale di un singolo strumento ——— */
  const itemContextMenu = (anchor, tabId, boxId, itemId, zone) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const pinned = isPinnedFav(itemId);
    const otherBoxes = found.tab.boxes.filter((b) => b.id !== boxId);
    const modsMap = getModulesMap();
    const items = [
      { t: pinned ? 'Togli dalla barra preferiti' : 'Copia nella barra preferiti', i: 'pin', run: () => togglePin(itemId) },
      '-',
    ];
    if (zone === 'extra') {
      items.push({ t: 'Riporta in vista nel riquadro', i: 'caret-up', run: () => moveItemInTab(tabId, itemId, boxId, 'main', null) });
    } else {
      items.push({ t: 'Porta per primo nel riquadro', i: 'caret-up', run: () => moveItemInTab(tabId, itemId, boxId, 'main', 0) });
      items.push({ t: 'Sposta in Altro del riquadro', i: 'more', run: () => moveItemInTab(tabId, itemId, boxId, 'extra', null) });
    }
    if (otherBoxes.length) {
      items.push({ h: 'Sposta nel riquadro' });
      for (const ob of otherBoxes) {
        const m = modsMap.get(ob.id);
        if (m) items.push({ t: m.title, i: m.icon || 'grid', run: () => moveItemInTab(tabId, itemId, ob.id, 'main', null) });
      }
    }
    openMenu(anchor, () => items, { label: 'Posizione strumento' });
  };

  /* ——— riquadro elastico «Altro» / Cartella esplosa / Pila destra ——— */
  const closeMore = (instant = false, pulseBox = false) => {
    if (fb._moreMorphStop) { fb._moreMorphStop(); fb._moreMorphStop = null; }
    const pop = fb.morePop;
    const prevBoxId = fb.moreBoxId;
    const prevKind = fb.moreKind;
    fb.morePop = null;
    fb.moreKind = null;
    fb.moreBoxId = null;
    delete rib.dataset.v64Pop;
    for (const b of $$('[data-svb-more], [data-fbx-more], [data-fbx-explode]', rib)) b.setAttribute('aria-expanded', 'false');
    for (const bx of $$('.fbx[data-v64-src="true"]', rib)) delete bx.dataset.v64Src;
    const srcBx = (adapter.v61 && prevKind === 'box' && prevBoxId) ? $(`.fbx[data-fbx-id="${prevBoxId}"]`, rib) : null;
    if (pulseBox && srcBx && !reduced()) {
      svbSpring(srcBx, 'tile', (q) => ({ transform: `scale(${(1 + 0.045 * Math.sin(q * Math.PI)).toFixed(3)})` }));
    }
    if (!pop) return;
    if (instant || reduced()) { pop.remove(); return; }
    pop.style.pointerEvents = 'none';
    done(tween(pop, [
      { opacity: 1, transform: 'scale(1) translateY(0)' },
      { opacity: 0, transform: 'scale(0.93, 0.86) translateY(-6px)' },
    ], 120, 'cubic-bezier(0.25,0.1,0.25,1)'), () => pop.remove());
  };

  const fillMorePop = (pop, groups, heading, singleBoxId) => {
    const rowHtml = (it, boxId, isExtra, idx) => {
      const pinned = isPinnedFav(it.id);
      const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina su un riquadro o sui preferiti`;
      return `<div class="svb-pi" data-active="${!!it.on}" data-pinned="${pinned}" data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="${isExtra ? 'extra' : 'main'}" data-svb-idx="${idx}">`
        + `<button type="button" class="svb-pi-main" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} data-tip="${esc(tip)}">`
        + renderIconInner(it, false)
        + (it.val ? `<span class="svb-pi-val">${esc(it.val)}</span>${ic('caret-down', 11, 'svb-pi-car')}` : `<span>${esc(it.fullLabel || it.label)}</span>`)
        + (it.key ? `<kbd>${esc(it.key)}</kbd>` : '')
        + `</button>`
        + (isExtra ? `<button type="button" class="svb-promote" data-svb-promote="${esc(it.id)}" data-fbx-box="${esc(boxId)}" aria-label="Riporta in vista: ${esc(it.fullLabel || it.label)}" data-tip="Riporta in vista">${ic('caret-up', 12)}</button>` : '')
        + `<button type="button" class="svb-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 12)}</button>`
        + `</div>`;
    };
    const tilePopHtml = (it, boxId, isExtra, idx) => {
      const pinned = isPinnedFav(it.id);
      const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina su un riquadro o sui preferiti`;
      return `<div class="v64-mtile" data-active="${!!it.on}" data-pinned="${pinned}" data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="${isExtra ? 'extra' : 'main'}" data-svb-idx="${idx}">`
        + `<button type="button" class="v64-mtile-btn" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}" data-tip="${esc(tip)}">`
        + `<span class="v64-mtile-ic">${renderIconInner(it, true)}</span>`
        + `<span class="v64-mtile-lbl">${esc(it.short || it.label)}</span>`
        + `</button>`
        + `<button type="button" class="svb-tile-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 11)}</button>`
        + `</div>`;
    };

    const allItems = groups.flatMap((g) => g.items || []);
    const maxLen = Math.max(0, ...groups.map((g) => (g.items || []).length));
    const avgLbl = allItems.length ? allItems.reduce((s, it) => s + (it.fullLabel || it.label || '').length, 0) / allItems.length : 0;
    const bxEl = (adapter.v61 && singleBoxId) ? $(`.fbx[data-fbx-id="${singleBoxId}"]`, rib) : null;
    const bd = bxEl && bxEl._fbxData;
    const useTileGrid = !!(adapter.v61 && singleBoxId && groups.length === 1 && !groups[0].isExtra && bd && bd.view === 'tiles');

    let secs;
    if (useTileGrid) {
      const g = groups[0];
      const tcols = g.items.length <= 4 ? Math.max(2, g.items.length) : g.items.length <= 9 ? 3 : 4;
      secs = `<section class="svb-more-sec"><div class="v64-pop-tiles" style="--v64-tcols:${tcols}" data-cols="${tcols}">${g.items.map((it, idx) => tilePopHtml(it, g.boxId, false, idx)).join('')}</div></section>`;
    } else {
      const maxCols = adapter.v61
        ? (maxLen <= 4 ? 1 : (maxLen >= 12 && avgLbl <= 17 ? 3 : 2))
        : (maxLen > 4 ? 2 : 1);
      secs = groups.map((g) => {
        let secHead = '';
        if (adapter.v61 && !singleBoxId && g.boxId && !g.isExtra) {
          secHead = `<div class="v64-sec-bar"><span class="v64-sec-t">${g.icon ? ic(g.icon, 13) : ''}<span>${esc(g.title)}</span></span>`
            + `<button type="button" class="v64-bring-btn" data-fbx-bring="${esc(g.boxId)}" data-tip="Riporta questo riquadro visibile nella barra">Porta in vista</button></div>`;
        } else if (!(singleBoxId && groups.length === 1 && !g.isExtra)) {
          secHead = `<div class="svb-more-sec-h">${esc(g.title)}</div>`;
        }
        return `<section class="svb-more-sec">${secHead}`
          + `<div class="svb-more-grid" data-cols="${maxCols}"${g.isExtra ? ` data-svb-extra-grid="${esc(g.boxId)}"` : ''}>${g.items.map((it, idx) => rowHtml(it, g.boxId, !!g.isExtra, idx)).join('')}</div>`
          + `</section>`;
      }).join('');
    }

    let headHtml;
    if (adapter.v61 && singleBoxId) {
      const isFolded = bxEl && bxEl.dataset.folded === 'true';
      const curSize = bd ? bd.size : 'auto';
      const actionBtn = isFolded
        ? `<button type="button" class="svb-more-reset" data-fbx-expand="${esc(singleBoxId)}" data-tip="Apri questo riquadro disteso nella barra">${curSize === 'fold' ? 'Apri nella barra' : 'Tieni aperto'}</button>`
        : `<button type="button" class="svb-more-reset" data-fbx-foldpop="${esc(singleBoxId)}" data-tip="Compatta questo riquadro in cartella">In cartella</button>`;
      headHtml = `<div class="svb-more-head">`
        + `<span class="svb-more-title">${bd ? `<span class="v64-pop-badge">${ic(bd.icon, 14)}</span>` : ''}<b>${esc(heading)}</b><span class="svb-more-total">${allItems.length}</span></span>`
        + `<span class="v64-pop-acts">${actionBtn}<button type="button" class="v64-pop-close" data-v64-popclose="1" aria-label="Chiudi">${ic('close', 13)}</button></span>`
        + `</div>`;
    } else if (adapter.v61) {
      headHtml = `<div class="svb-more-head"><span class="svb-more-title"><b>${esc(heading)}</b><span class="svb-more-total">${groups.length} ${groups.length === 1 ? 'riquadro' : 'riquadri'}</span></span>`
        + `<span class="v64-pop-acts"><button type="button" class="v64-pop-close" data-v64-popclose="1" aria-label="Chiudi">${ic('close', 13)}</button></span></div>`;
    } else {
      headHtml = `<div class="svb-more-head"><b>${esc(heading)}</b>`
        + (singleBoxId ? `<button type="button" class="svb-more-reset" data-fbx-fitbox="${esc(singleBoxId)}" data-tip="Allarga il riquadro per mostrare tutto">Allarga tutto</button>` : `<span class="svb-more-hint">Trascina nei riquadri o nei preferiti</span>`)
        + `</div>`;
    }
    pop.innerHTML = `${headHtml}<div class="svb-more-body">${secs}</div>`;
    pop._fbItems = allItems;
    applyItemVars(pop, allItems);
  };

  const openMore = (anchor, groups, heading, kind, singleBoxId = null) => {
    if (fb.morePop && fb.moreKind === kind && fb.moreBoxId === singleBoxId) { closeMore(); return; }
    closeMore(true);
    closeCust();
    closeMenu();
    if (!groups || !groups.length) return;

    const pop = document.createElement('div');
    pop.className = 'svb-more-pop';
    if (adapter.v61) { pop.dataset.v61 = 'on'; pop.dataset.v64 = 'on'; }
    pop.setAttribute('role', 'dialog');
    pop.setAttribute('aria-label', heading);
    fillMorePop(pop, groups, heading, singleBoxId);
    el.append(pop);
    fb.morePop = pop;
    fb.moreKind = kind;
    fb.moreBoxId = singleBoxId;
    if (anchor) anchor.setAttribute('aria-expanded', 'true');
    const bxEl = (singleBoxId && kind === 'box') ? $(`.fbx[data-fbx-id="${singleBoxId}"]`, rib) : null;
    if (bxEl && adapter.v61) {
      bxEl.dataset.v64Src = 'true';
      rib.dataset.v64Pop = 'true';
    }

    const fbnd = getFreeBounds();
    const er = fbnd.er;
    const ar = anchor.getBoundingClientRect();
    const rr = rib.getBoundingClientRect();
    pop.style.setProperty('max-width', `${Math.min(560, fbnd.availW)}px`);
    const w = pop.offsetWidth;
    let left;
    if (adapter.v61 && kind === 'box' && bxEl) {
      const br = bxEl.getBoundingClientRect();
      left = clamp(br.left - er.left, fbnd.leftMin, Math.max(fbnd.leftMin, fbnd.rightMax - w));
    } else {
      left = clamp(ar.right - er.left - w, fbnd.leftMin, Math.max(fbnd.leftMin, fbnd.rightMax - w));
    }
    const top = Math.round(rr.bottom - er.top + 6);
    const favReserve = (dock && !dock.hidden && PDF_HAND.side === 'basso') ? 90 : 16;
    const availH = Math.max(160, er.height - top - favReserve);
    pop.style.setProperty('max-height', `${Math.round(availH)}px`);
    pop.style.setProperty('left', `${Math.round(left)}px`);
    pop.style.setProperty('top', `${top}px`);

    if (!reduced()) {
      const ox = clamp(ar.left + ar.width / 2 - er.left - left, 24, Math.max(24, w - 24));
      pop.style.setProperty('transform-origin', `${Math.round(ox)}px 0px`);
      svbSpring(pop, 'bloom', (q) => ({
        opacity: o01(q * 1.25),
        transform: `translateY(${(-7 * (1 - q)).toFixed(2)}px) scale(${(0.88 + 0.12 * q).toFixed(3)}, ${(0.82 + 0.18 * q).toFixed(3)})`,
      }));
      if (adapter.v61) {
        $$('.v64-mtile, .svb-pi', pop).forEach((item, idx) => {
          svbSpring(item, 'tile', (q) => ({
            opacity: o01(q),
            transform: `translateY(${(5 * (1 - q)).toFixed(1)}px) scale(${(0.92 + 0.08 * q).toFixed(3)})`,
          }), { delay: Math.min(idx * 12 + 16, 120), fill: 'backwards' });
        });
      }
    }

    if (adapter.keepFocus) pop.addEventListener('mousedown', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
    pop.addEventListener('dragstart', (e) => e.preventDefault());
    pop.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      maybeStartItemDrag(e, 'more');
    });
    pop.addEventListener('click', (e) => {
      e.stopPropagation();
      if (fbDragSuppress()) return;
      if (e.target.closest('[data-v64-popclose]')) { closeMore(); return; }
      const bringB = e.target.closest('[data-fbx-bring]');
      if (bringB && getSt().openTab) {
        bringBoxIntoView(getSt().openTab, bringB.dataset.fbxBring);
        return;
      }
      const foldPop = e.target.closest('[data-fbx-foldpop]');
      if (foldPop && getSt().openTab) {
        setBoxSize(getSt().openTab, foldPop.dataset.fbxFoldpop, 'fold');
        return;
      }
      const expB = e.target.closest('[data-fbx-expand]');
      if (expB && getSt().openTab) {
        const bid = expB.dataset.fbxExpand;
        const found = findTabObj(getSt().openTab);
        const boxObj = found && found.tab.boxes.find((x) => x.id === bid);
        const nextSize = (boxObj && boxObj.size === 'fold') ? 'auto' : 'open';
        setBoxSize(getSt().openTab, bid, nextSize);
        return;
      }
      const fitB = e.target.closest('[data-fbx-fitbox]');
      if (fitB && getSt().openTab) {
        setBoxWidth(getSt().openTab, fitB.dataset.fbxFitbox, 'fit');
        closeMore();
        return;
      }
      const proBtn = e.target.closest('[data-svb-promote]');
      if (proBtn && getSt().openTab) {
        moveItemInTab(getSt().openTab, proBtn.dataset.svbPromote, proBtn.dataset.fbxBox, 'main', null);
        return;
      }
      const pinBtn = e.target.closest('[data-svb-pin]');
      if (pinBtn) { togglePin(pinBtn.dataset.svbPin); return; }
      const pickBtn = e.target.closest('[data-svb-pick]');
      if (pickBtn) {
        const it = (pop._fbItems || []).find((x) => x.id === pickBtn.dataset.svbPick);
        if (!it) return;
        if (it.disabled) { if (it.disabledReason) toast(`${esc(it.fullLabel || it.label)}: ${esc(it.disabledReason)}.`); return; }
        const fromBoxId = fb.moreKind === 'box' ? fb.moreBoxId : null;
        if (fromBoxId) {
          fb._lastDeckItem.set(fromBoxId, it.id);
          flyChipToDeckSlot(pickBtn, fromBoxId, it.icon || '');
        }
        recordRecent(it.id);
        const ranPop = !!(it.opensPop || it.arrow);
        if (it.arrow && !it.run) it.arrow(pickBtn, e);
        else if (it.run) it.run(pickBtn, e);
        if (!ranPop) {
          closeMore(false, !!adapter.v61);
          if (!getSt().pinned) {
            if (adapter.v61 && !reduced()) {
              clearTimeout(fb._pickCloseT);
              fb._pickCloseT = setTimeout(() => { fb._pickCloseT = null; if (!getSt().pinned) closeRib(); }, 145);
            } else closeRib();
          }
        }
        fbRefreshKind(fb.key);
        if (adapter.onAfterRun) adapter.onAfterRun();
      }
    });
    pop.addEventListener('contextmenu', (e) => {
      const itemEl = e.target.closest('[data-svb-drag]');
      if (!itemEl || !getSt().openTab) return;
      e.preventDefault();
      e.stopPropagation();
      itemContextMenu(itemEl, getSt().openTab, itemEl.dataset.fbxBox, itemEl.dataset.svbDrag, itemEl.dataset.svbZone);
    });
  };

  /* ——— layout del singolo riquadro (.fbx) e dell'intera fascia (zero tagli a qualsiasi larghezza!) ——— */
  const applyBoxWidthStyle = (boxEl, boxObj) => {
    if (adapter.v61) {
      /* v64: nessuna larghezza manuale a pixel né 'fill' ereditati da versioni precedenti */
      boxObj.w = 'fit';
      boxEl.dataset.w = 'fit';
      boxEl.style.removeProperty('--fbx-w');
      return;
    }
    const w = boxObj.w === undefined ? 'fit' : boxObj.w;
    boxEl.dataset.w = typeof w === 'number' ? 'px' : w;
    if (typeof w === 'number') boxEl.style.setProperty('--fbx-w', `${Math.round(w)}px`);
    else boxEl.style.removeProperty('--fbx-w');
  };

  const updateBoxOverflowBadge = (boxEl, hiddenItems) => {
    const data = boxEl._fbxData;
    const moreBtn = $('[data-fbx-more]', boxEl);
    if (!data) return [];
    const overflow = [];
    if (hiddenItems.length) overflow.push({ title: data.title, boxId: data.id, items: hiddenItems, isExtra: false });
    if (data.extra.length) overflow.push({ title: 'Spostati in Altro', boxId: data.id, items: data.extra, isExtra: true });
    boxEl._fbxOverflow = overflow;
    const total = overflow.reduce((s, g) => s + g.items.length, 0);
    if (moreBtn) {
      if (!total) {
        moreBtn.hidden = true;
        moreBtn.dataset.hasActive = 'false';
      } else {
        moreBtn.hidden = false;
        $('b', moreBtn).textContent = `+${total}`;
        const hasAct = overflow.some((g) => g.items.some((it) => !it.isAction && it.on));
        moreBtn.dataset.hasActive = String(hasAct);
        moreBtn.dataset.tip = adapter.v61
          ? `Altre ${total} funzioni in «${data.title}»|clic per aprire`
          : `Altre ${total} funzioni in «${data.title}»|clic per aprire · doppio clic sul bordo destro per allargare`;
      }
    }
    return overflow;
  };

  const layoutBox = (boxEl, animateReveal = false) => {
    const body = $('.fbx-body', boxEl);
    const moreBtn = $('[data-fbx-more]', boxEl);
    const data = boxEl._fbxData;
    if (!body || !data) return [];

    const cells = $$('[data-svb-drag]', body);
    const wasHidden = (animateReveal && adapter.v61 && !reduced())
      ? new Set(cells.filter((c) => c.hidden).map((c) => c.dataset.svbDrag))
      : null;
    for (const c of cells) c.hidden = false;
    if (moreBtn) { moreBtn.hidden = !data.extra.length; if (data.extra.length) $('b', moreBtn).textContent = `+${data.extra.length}`; }

    const hiddenItems = [];
    if (body.clientWidth && body.scrollWidth > body.clientWidth + 1) {
      for (let i = cells.length - 1; i >= 0 && body.scrollWidth > body.clientWidth + 1; i--) {
        cells[i].hidden = true;
        if (data.items[i]) hiddenItems.unshift(data.items[i]);
      }
    }
    if (wasHidden) {
      for (const c of cells) {
        if (!c.hidden && wasHidden.has(c.dataset.svbDrag)) {
          c.classList.remove('fbx-item-in');
          c.classList.add('fbx-item-in');
          c.addEventListener('animationend', () => c.classList.remove('fbx-item-in'), { once: true });
        }
      }
    }
    boxEl._fbxHiddenByWidth = hiddenItems.slice();
    return updateBoxOverflowBadge(boxEl, hiddenItems);
  };

  const setBoxFolded = (boxEl, folded) => {
    const data = boxEl._fbxData;
    boxEl.dataset.folded = folded ? 'true' : 'false';
    if (!data) return;
    const all = [...data.items, ...data.extra];
    boxEl.dataset.hasActive = String(all.some((it) => !it.isAction && it.on));
    const ov = [];
    if (data.items.length) ov.push({ title: data.title, shortTitle: data.shortTitle, icon: data.icon, boxId: data.id, items: data.items, isExtra: false });
    if (data.extra.length) ov.push({ title: 'Spostati in Altro', shortTitle: data.shortTitle, icon: data.icon, boxId: data.id, items: data.extra, isExtra: true });
    boxEl._fbxAll = ov;
    if (folded) {
      boxEl._fbxOverflow = ov;
      const cntB = $('.v64-fld-cnt b, .fbx-cap-cnt b', boxEl);
      if (cntB) cntB.textContent = String(all.length);
    }
  };

  /* animazione di continuità: un riquadro che sfora scivola fisicamente nella pila destra, e la pila risponde con un rimbalzo */
  const animateFlowOut = (prevRects, newlyOut, moreBtn) => {
    if (!newlyOut.length || reduced() || !moreBtn || moreBtn.hidden) return;
    const dstR = moreBtn.getBoundingClientRect();
    if (!dstR.width) return;
    newlyOut.forEach((g, idx) => {
      const r0 = prevRects.get(g.boxId);
      if (!r0 || !r0.width) return;
      const ghost = document.createElement('div');
      ghost.className = 'svb-flow-ghost';
      ghost.innerHTML = `${g.icon ? ic(g.icon, 14) : ''}<span>${esc(g.shortTitle || g.title)}</span>`;
      ghost.style.left = `${Math.round(r0.left + Math.max(0, (r0.width - 96) / 2))}px`;
      ghost.style.top = `${Math.round(r0.top + Math.max(0, (r0.height - 30) / 2))}px`;
      document.body.append(ghost);
      const gr = ghost.getBoundingClientRect();
      const dx = (dstR.left + dstR.width / 2) - (gr.left + gr.width / 2);
      const dy = (dstR.top + dstR.height / 2) - (gr.top + gr.height / 2);
      done(tween(ghost, [
        { opacity: 0.92, transform: 'translate3d(0, 0, 0) scale(1)' },
        { opacity: 0, transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(0.55)` },
      ], 230 + idx * 35, 'cubic-bezier(0.32, 0, 0.2, 1)'), () => ghost.remove());
    });
    moreBtn.classList.remove('svb-more-pulse');
    void moreBtn.offsetWidth;
    moreBtn.classList.add('svb-more-pulse');
    moreBtn.addEventListener('animationend', () => moreBtn.classList.remove('svb-more-pulse'), { once: true });
  };

  /* animazione di continuità al rientro: il riquadro esce dalla pila destra e scivola al suo posto */
  const animateFlowIn = (newlyInEls, moreAnchorRect) => {
    if (!newlyInEls.length || reduced() || !moreAnchorRect) return;
    newlyInEls.forEach((bx, idx) => {
      const r1 = bx.getBoundingClientRect();
      if (!r1.width) return;
      const dx = clamp((moreAnchorRect.left + moreAnchorRect.width / 2) - (r1.left + r1.width / 2), 18, 56);
      const anim = bx.animate([
        { opacity: 0.25, transform: `translate3d(${dx.toFixed(1)}px, 0, 0) scale(0.92)` },
        { opacity: 1, transform: 'none' },
      ], {
        duration: (190 + idx * 24) * SLOW,
        easing: 'cubic-bezier(0.22, 1.15, 0.36, 1)',
      });
      bx._flowAnim = anim;
      const clr = () => { if (bx._flowAnim === anim) bx._flowAnim = null; };
      anim.onfinish = clr;
      anim.oncancel = clr;
    });
  };

  /* ——— v66: «stringi e scivola» — fotografia della fascia e animazione FLIP (solo transform: le misure non cambiano mai) ——— */
  const snapRibGeometry = () => {
    const sc = $('.svb-rib-scroll', rib);
    if (!sc || rib.hidden) return null;
    const boxes = new Map(), items = new Map();
    for (const bx of $$('.fbx', sc)) {
      if (bx.hidden) continue;
      const r = bx.getBoundingClientRect();
      if (!r.width) continue;
      const id = bx.dataset.fbxId;
      boxes.set(id, {
        left: r.left, top: r.top, width: r.width, height: r.height,
        folded: bx.dataset.folded === 'true', compact: bx.dataset.compact === 'true', eff: bx.dataset.effView || '',
      });
      for (const c of $$('.fbx-body [data-svb-drag]', bx)) {
        if (c.hidden) continue;
        const cr = c.getBoundingClientRect();
        items.set(`${id}|${c.dataset.svbDrag}`, { left: cr.left, top: cr.top });
      }
    }
    return { tab: getSt().openTab, boxes, items };
  };

  const cancelSqueezeAnims = () => {
    for (const a of fb._sqAnims) { try { a.cancel(); } catch {} }
    fb._sqAnims = [];
  };

  const animateSqueeze = (prev) => {
    if (!prev || reduced()) return;
    const sc = $('.svb-rib-scroll', rib);
    if (!sc) return;
    const EASE = 'cubic-bezier(0.22, 1.25, 0.36, 1)';
    for (const bx of $$('.fbx', sc)) {
      if (bx.hidden) continue;
      const id = bx.dataset.fbxId;
      const o = prev.boxes.get(id);
      if (!o) continue;
      const n = bx.getBoundingClientRect();
      const dx = o.left - n.left;
      const folded = bx.dataset.folded === 'true';
      const foldChanged = o.folded !== folded;
      const shapeChanged = foldChanged || o.compact !== (bx.dataset.compact === 'true') || o.eff !== (bx.dataset.effView || '');
      if (foldChanged) {
        fb._sqAnims.push(bx.animate([
          { transform: `translateX(${dx.toFixed(1)}px) scale(0.88)`, opacity: 0.35 },
          { transform: 'none', opacity: 1 },
        ], { duration: 320 * SLOW, easing: EASE }));
        continue;
      }
      if (Math.abs(dx) > 0.5) {
        fb._sqAnims.push(bx.animate([{ transform: `translateX(${dx.toFixed(1)}px)` }, { transform: 'none' }], { duration: 300 * SLOW, easing: EASE }));
      }
      if (folded) continue;
      let k = 0;
      for (const c of $$('.fbx-body [data-svb-drag]', bx)) {
        if (c.hidden) continue;
        const oi = prev.items.get(`${id}|${c.dataset.svbDrag}`);
        if (!oi) {
          fb._sqAnims.push(c.animate([{ transform: 'scale(0.5)', opacity: 0 }, { transform: 'none', opacity: 1 }], {
            duration: 260 * SLOW, easing: EASE, delay: Math.min(k++ * 18, 120) * SLOW, fill: 'backwards',
          }));
          continue;
        }
        const ni = c.getBoundingClientRect();
        const rdx = (oi.left - o.left) - (ni.left - n.left);
        const rdy = oi.top - ni.top;
        if (Math.abs(rdx) > 0.5 || Math.abs(rdy) > 0.5 || shapeChanged) {
          fb._sqAnims.push(c.animate([
            { transform: `translate(${rdx.toFixed(1)}px, ${rdy.toFixed(1)}px)${shapeChanged ? ' scale(0.82)' : ''}` },
            { transform: 'none' },
          ], { duration: (shapeChanged ? 340 : 290) * SLOW, easing: EASE }));
        }
      }
      if (shapeChanged) {
        const hd = $('.fbx-h', bx);
        if (hd) fb._sqAnims.push(hd.animate([{ opacity: 0.3 }, { opacity: 1 }], { duration: 220 * SLOW, easing: 'ease-out' }));
      }
    }
  };

  const layoutRib = (quiet = false) => {
    if (rib.hidden) return;
    const sc = $('.svb-rib-scroll', rib);
    const moreBtn = $('[data-svb-more]', rib);
    const moreCnt = $('.svb-more-cnt', rib);
    if (!sc || !moreBtn) return;

    const boxEls = $$('.fbx', sc);

    if (adapter.v61) {
      /* v66: prima si stringono gli spazi (2 gradini), poi i riquadri secondari raccolgono le etichette,
         poi ciò che resterebbe troppo stretto va «oltre il bordo» (pila destra); infine si recupera tutto il recuperabile. */
      const st = getSt();
      const sameTab = fb._lastLayoutTab === st.openTab;
      const animate = sameTab && !quiet && !reduced();
      let prev = null;
      if (animate) prev = (fb._preGeom && fb._preGeom.tab === st.openTab) ? fb._preGeom : snapRibGeometry();
      fb._preGeom = null;
      if (animate) cancelSqueezeAnims();
      const prevOverflowIds = sameTab ? new Set(fb._prevOverflowIds) : new Set();
      const prevRects = prev ? prev.boxes : new Map();
      const prevMoreRect = (!moreBtn.hidden && moreBtn.offsetWidth) ? moreBtn.getBoundingClientRect() : null;

      const dataOf = (bx) => bx._fbxData;
      const isFolded = (bx) => bx.dataset.folded === 'true';
      const visibleCells = (bx) => $$('[data-svb-drag]', $('.fbx-body', bx)).filter((c) => !c.hidden);
      const scCs = getComputedStyle(sc);
      const scPad = (parseFloat(scCs.paddingLeft) || 0) + (parseFloat(scCs.paddingRight) || 0);
      const fits = () => {
        if (!sc.clientWidth) return true;
        let sum = 0;
        for (const b of boxEls) if (!b.hidden) sum += b.offsetWidth;
        return sum <= sc.clientWidth - scPad + 1;
      };
      const applyCap = (bx, maxShow) => {
        const data = dataOf(bx);
        const cells = $$('[data-svb-drag]', $('.fbx-body', bx));
        const hiddenItems = [];
        cells.forEach((c, idx) => {
          const hide = idx >= maxShow;
          c.hidden = hide;
          if (hide && data.items[idx]) hiddenItems.push(data.items[idx]);
        });
        updateBoxOverflowBadge(bx, hiddenItems);
      };
      const baseCompact = !st.ribLabels;
      const hasVal = (d) => d.items.some((it) => !!it.val);
      const baseEff = (d) => ((baseCompact && d.view === 'rows' && !hasVal(d)) ? 'icons' : d.view);
      const setEffView = (bx, v) => {
        const body = $('.fbx-body', bx);
        if (body) body.dataset.effView = v;
        bx.dataset.effView = v;
      };
      /* un riquadro «raccoglie le etichette»: le righe diventano icone, i medaglioni perdono il nome sotto */
      const squeezeLabels = (bx, on) => {
        const d = dataOf(bx);
        if (!d || isFolded(bx)) return false;
        if (on) {
          if (bx.dataset.sq === 'true') return false;
          const eff = baseEff(d);
          if (eff === 'rows' && !hasVal(d)) setEffView(bx, 'icons');
          else if (eff === 'tiles' && !baseCompact) bx.dataset.compact = 'true';
          else return false;
          bx.dataset.sq = 'true';
          return true;
        }
        if (bx.dataset.sq !== 'true') return false;
        const eff = baseEff(d);
        setEffView(bx, eff);
        bx.dataset.compact = String(baseCompact && eff === 'tiles');
        delete bx.dataset.sq;
        return true;
      };
      const setDensity = (dd) => { rib.dataset.density = String(dd); };
      const density = () => Number(rib.dataset.density || 0);
      const showStack = (on) => {
        moreBtn.hidden = !on;
        if (on) moreBtn.dataset.stack = 'on';
        else delete moreBtn.dataset.stack;
      };

      /* riserva lo spazio libero (stage senza miniature/sorgente e senza Libreria aperta) */
      const fbnd = getFreeBounds();
      el.dataset.fbLib = fbnd.libOpen ? 'open' : 'closed';
      el.dataset.fbLibNarrow = String(fbnd.narrowLib);
      rib.style.setProperty('max-width', `${Math.round(fbnd.availW)}px`);

      /* misura su tutto lo spazio disponibile (la posizione centrata o sotto la scheda si rimette dopo) */
      if (adapter.key !== 'xlsx' || !st.pinned) rib.style.setProperty('left', `${fbnd.leftMin}px`);

      /* stato comodo di partenza */
      rib.dataset.ribLabels = st.ribLabels ? 'on' : 'off';
      el.dataset.fbRibLabels = st.ribLabels ? 'on' : 'off';
      setDensity(0);
      showStack(false);
      if (moreCnt) moreCnt.textContent = '';
      for (const bx of boxEls) {
        bx.hidden = false;
        delete bx.dataset.sq;
        delete bx.dataset.autoFold;
        const d = dataOf(bx);
        if (!d) continue;
        if (d.size === 'fold') {
          setBoxFolded(bx, true);
          setEffView(bx, 'folder');
          bx.dataset.compact = 'false';
        } else {
          setBoxFolded(bx, false);
          const eff = baseEff(d);
          setEffView(bx, eff);
          bx.dataset.compact = String(baseCompact && eff === 'tiles');
          applyCap(bx, d.items.length);
        }
      }
      const first = boxEls.find((b) => !!dataOf(b)) || null;
      const isPrimary = (bx) => bx === first || (dataOf(bx) && dataOf(bx).size === 'open');
      const fromRight = boxEls.slice().reverse();

      if (!fits()) {
        /* 1. si stringono gli spazi */
        setDensity(1);
        if (!fits()) setDensity(2);
        /* 2. i secondari raccolgono le etichette, da destra */
        for (const bx of fromRight) { if (fits()) break; if (!isPrimary(bx)) squeezeLabels(bx, true); }
        /* 2b. i secondari larghi si compattano in cartella 6+1 (mini-griglia 3 + mazzo) prima di finire oltre il bordo */
        for (const bx of fromRight) {
          if (fits()) break;
          const d = dataOf(bx);
          if (!d || isPrimary(bx) || isFolded(bx)) continue;
          if (d.items.length >= 4 && bx.offsetWidth > 96) {
            setBoxFolded(bx, true);
            setEffView(bx, 'folder');
            bx.dataset.autoFold = 'true';
          }
        }
        /* 3. i secondari che non stanno ancora vanno oltre il bordo, da destra */
        for (const bx of fromRight) {
          if (fits()) break;
          if (bx === first || bx.hidden || !dataOf(bx) || dataOf(bx).size === 'open') continue;
          if (moreBtn.hidden) showStack(true);
          bx.hidden = true;
        }
        /* 4. poi anche i principali raccolgono le etichette; i «Sempre aperto» vanno oltre il bordo per ultimi */
        for (const bx of fromRight) { if (fits()) break; if (isPrimary(bx) && !bx.hidden) squeezeLabels(bx, true); }
        for (const bx of fromRight) {
          if (fits()) break;
          if (bx === first || bx.hidden || !dataOf(bx)) continue;
          if (moreBtn.hidden) showStack(true);
          bx.hidden = true;
        }
        /* 5. recupero: rientra ciò che può (da sinistra), poi si riaprono eventuali auto-cartelle, poi le etichette, poi gli spazi */
        for (const bx of boxEls) {
          if (!bx.hidden) continue;
          bx.hidden = false;
          if (!boxEls.some((b) => b.hidden)) showStack(false);
          if (!fits()) { bx.hidden = true; showStack(true); break; }
        }
        for (const bx of boxEls) {
          if (bx.hidden || bx.dataset.autoFold !== 'true') continue;
          const d = dataOf(bx);
          setBoxFolded(bx, false);
          const eff = baseEff(d);
          setEffView(bx, eff);
          if (!fits()) {
            setBoxFolded(bx, true);
            setEffView(bx, 'folder');
          } else {
            delete bx.dataset.autoFold;
          }
        }
        for (const bx of boxEls) {
          if (bx.hidden || bx.dataset.sq !== 'true' || isFolded(bx)) continue;
          squeezeLabels(bx, false);
          if (!fits()) squeezeLabels(bx, true);
        }
        for (const dd of [1, 0]) {
          if (density() <= dd) continue;
          setDensity(dd);
          if (!fits()) { setDensity(dd + 1); break; }
        }
        /* 6. ultima risorsa: se resta un solo riquadro più largo dello spazio, le voci in eccesso vanno nel suo «+N» */
        for (const bx of fromRight) {
          if (fits()) break;
          if (bx.hidden || isFolded(bx) || !dataOf(bx)) continue;
          let vis = visibleCells(bx);
          while (vis.length > 1 && !fits()) { applyCap(bx, vis.length - 1); vis = visibleCells(bx); }
        }
      }

      /* filetti corti solo tra riquadri visibili */
      let seenVis = false;
      for (const bx of boxEls) {
        if (bx.hidden) { delete bx.dataset.v64Sep; continue; }
        bx.dataset.v64Sep = seenVis ? 'true' : 'false';
        seenVis = true;
      }

      /* pila «oltre il bordo» con le icone vere dei riquadri raccolti */
      const ribHidden = boxEls.filter((bx) => bx.hidden && dataOf(bx)).map((bx) => {
        const data = dataOf(bx);
        return { title: data.title, shortTitle: data.shortTitle, icon: data.icon, boxId: data.id, items: [...data.items, ...data.extra], isExtra: false };
      }).filter((g) => g.items.length);
      fb.ribOverflow = ribHidden;
      const stackEl = $('.svb-more-stack', moreBtn);
      const moreIcEl = $('.svb-more-ic', moreBtn);
      const nextOverflowIds = new Set(ribHidden.map((g) => g.boxId));
      const newlyOut = ribHidden.filter((g) => !prevOverflowIds.has(g.boxId) && prevRects.has(g.boxId));
      const newlyInEls = boxEls.filter((bx) => !bx.hidden && prevOverflowIds.has(bx.dataset.fbxId));

      if (!ribHidden.length) {
        showStack(false);
        moreBtn.dataset.hasActive = 'false';
        if (stackEl) stackEl.innerHTML = '';
        if (moreIcEl) moreIcEl.hidden = false;
        if (moreCnt) moreCnt.textContent = '';
        if (fb.morePop && fb.moreKind === 'rib') closeMore(true);
      } else {
        const totalCmds = ribHidden.reduce((acc, g) => acc + g.items.length, 0);
        const names = ribHidden.map((g) => g.shortTitle || g.title).join(', ');
        showStack(true);
        moreBtn.dataset.hasActive = String(ribHidden.some((g) => g.items.some((it) => !it.isAction && it.on)));
        moreBtn.dataset.tip = `Oltre il bordo: ${names}|${ribHidden.length === 1 ? '1 riquadro' : `${ribHidden.length} riquadri`}, ${totalCmds} comandi · clic per aprire`;
        moreBtn.setAttribute('aria-label', `Oltre il bordo: ${names}`);
        if (stackEl) stackEl.innerHTML = ribHidden.slice(0, 3).map((g) => `<i class="svb-ms-ic">${ic(g.icon || 'grid', 12)}</i>`).join('');
        if (moreIcEl) moreIcEl.hidden = true;
        if (moreCnt) moreCnt.textContent = `+${ribHidden.length}`;
      }

      placeRib(fb.ribAnchor);
      if (animate) {
        animateSqueeze(prev);
        if (newlyOut.length) animateFlowOut(prevRects, newlyOut, moreBtn);
        if (newlyInEls.length) {
          const anchorRect = (!moreBtn.hidden && moreBtn.offsetWidth) ? moreBtn.getBoundingClientRect() : prevMoreRect;
          animateFlowIn(newlyInEls, anchorRect);
        }
      }
      fb._prevOverflowIds = nextOverflowIds;
      fb._lastLayoutTab = st.openTab;
      return;
    }

    moreBtn.hidden = true;
    if (moreCnt) moreCnt.textContent = '';

    for (const bx of boxEls) {
      bx.hidden = false;
      layoutBox(bx);
    }

    const ribHidden = [];
    if (sc.clientWidth && sc.scrollWidth > sc.clientWidth + 1) {
      moreBtn.hidden = false;
      if (moreCnt) moreCnt.textContent = '+99';
      /* prima prova a ridurre gli strumenti dei riquadri più a destra (voce per voce), poi nasconde il riquadro se serve */
      for (let bi = boxEls.length - 1; bi >= 0 && sc.scrollWidth > sc.clientWidth + 1; bi--) {
        const bx = boxEls[bi];
        const data = bx._fbxData;
        const cells = $$('[data-svb-drag]', $('.fbx-body', bx)).filter((c) => !c.hidden);
        const moved = [];
        for (let ci = cells.length - 1; ci >= 0 && sc.scrollWidth > sc.clientWidth + 1; ci--) {
          cells[ci].hidden = true;
          const id = cells[ci].dataset.svbDrag;
          const it = data && data.items.find((x) => x.id === id);
          if (it) moved.unshift(it);
        }
        /* se il riquadro non ha più voci visibili (o comunque trabocca ancora e non è l'unico), sposta tutto il riquadro in Altro */
        const visLeft = $$('[data-svb-drag]', $('.fbx-body', bx)).filter((c) => !c.hidden).length;
        if (bi > 0 && (visLeft === 0 || sc.scrollWidth > sc.clientWidth + 1)) {
          bx.hidden = true;
          const allBoxItems = data ? [...data.items, ...data.extra] : moved;
          if (allBoxItems.length) ribHidden.unshift({ title: data.title, boxId: data.id, items: allBoxItems, isExtra: false });
        } else if (moved.length && data) {
          /* alcune voci di questo riquadro restano nel suo badge +N locale */
          const extra = data.extra || [];
          const ov = [{ title: data.title, boxId: data.id, items: moved, isExtra: false }];
          if (extra.length) ov.push({ title: 'Spostati in Altro', boxId: data.id, items: extra, isExtra: true });
          bx._fbxOverflow = ov;
          const bm = $('[data-fbx-more]', bx);
          if (bm) {
            const tot = moved.length + extra.length;
            bm.hidden = false;
            $('b', bm).textContent = `+${tot}`;
            bm.dataset.hasActive = String(ov.some((g) => g.items.some((it) => !it.isAction && it.on)));
          }
        }
      }
    }

    fb.ribOverflow = ribHidden;
    const total = ribHidden.reduce((acc, g) => acc + g.items.length, 0);
    if (!total) {
      moreBtn.hidden = true;
      moreBtn.dataset.hasActive = 'false';
      if (moreCnt) moreCnt.textContent = '';
      if (fb.morePop && fb.moreKind === 'rib') closeMore(true);
      return;
    }
    moreBtn.hidden = false;
    moreBtn.dataset.hasActive = String(ribHidden.some((g) => g.items.some((it) => !it.isAction && it.on)));
    moreBtn.dataset.tip = `Altri ${total} comandi della scheda|clic per aprire`;
    if (moreCnt) moreCnt.textContent = `+${total}`;
  };

  /* ——— posizionamento pillola stondata fluttuante (centrata sullo stage libero se fissata, sotto la scheda se flottante) ——— */
  const placeRib = (anchor) => {
    const st = getSt();
    el.dataset.fbPinned = String(st.pinned && !rib.hidden);
    el.dataset.fbRibLabels = st.ribLabels ? 'on' : 'off';
    const top = updateLibTop();
    const fbnd = getFreeBounds();
    const er = fbnd.er;

    if (st.pinned && adapter.key === 'xlsx') {
      rib.style.removeProperty('top');
      rib.style.removeProperty('left');
      rib.style.removeProperty('transform-origin');
      rib.style.setProperty('margin-left', '10px');
      rib.style.setProperty('margin-right', fbnd.libOpen && !fbnd.narrowLib ? '336px' : '10px');
      return 0;
    }
    rib.style.removeProperty('margin-left');
    rib.style.removeProperty('margin-right');

    const rw = rib.offsetWidth;
    if (st.pinned) {
      const left = clamp(Math.round(fbnd.leftMin + (fbnd.availW - rw) / 2), fbnd.leftMin, Math.max(fbnd.leftMin, fbnd.rightMax - rw));
      rib.style.setProperty('top', `${top}px`);
      rib.style.setProperty('left', `${left}px`);
      rib.style.setProperty('transform-origin', `${Math.round(rw / 2)}px 0px`);
      return rw / 2;
    }

    let floatTop = top;
    if (adapter.key === 'xlsx') {
      const fxBar = $('.xl-fx', el);
      if (fxBar) {
        const fxr = fxBar.getBoundingClientRect();
        if (fxr.height > 0) floatTop = Math.round(fxr.bottom - er.top + 6);
      }
    }
    rib.style.setProperty('top', `${floatTop}px`);
    let left = fbnd.leftMin;
    if (anchor && anchor.isConnected) {
      const ar = anchor.getBoundingClientRect();
      left = clamp(ar.left - er.left, fbnd.leftMin, Math.max(fbnd.leftMin, fbnd.rightMax - rw));
    }
    rib.style.setProperty('left', `${Math.round(left)}px`);
    let ox = rw / 2;
    if (anchor && anchor.isConnected) {
      const ar = anchor.getBoundingClientRect();
      ox = clamp(ar.left + ar.width / 2 - er.left - left, 24, Math.max(24, rw - 24));
    }
    rib.style.setProperty('transform-origin', `${Math.round(ox)}px 0px`);
    return ox;
  };

  const updateRibEnd = () => {
    const st = getSt();
    const menuB = $('[data-svb-barmenu]', rib);
    if (menuB) {
      menuB.dataset.pinnedDot = String(!!st.pinned);
      menuB.dataset.tip = st.pinned
        ? 'Azioni della barra (fissata)|fissa/sgancia, etichette, personalizza, chiudi'
        : 'Azioni della barra|fissa, etichette, personalizza, chiudi';
    }
    const pinB = $('[data-svb-pinbar]', rib);
    const closeB = $('[data-svb-close]', rib);
    const addB = $('[data-fb-rib-add]', rib);
    if (pinB) {
      pinB.setAttribute('aria-pressed', String(st.pinned));
      pinB.setAttribute('aria-label', st.pinned ? 'Sgancia la barra multifunzione' : 'Fissa la barra multifunzione');
      pinB.dataset.tip = st.pinned
        ? 'Barra fissata sopra il foglio|clic per tornare alla chiusura automatica'
        : 'Fissa la barra multifunzione|resta sempre aperta sopra il foglio';
    }
    if (closeB) {
      closeB.setAttribute('aria-label', st.pinned ? 'Ripiega la barra multifunzione' : 'Chiudi la fascia');
      closeB.dataset.tip = st.pinned ? 'Ripiega la barra multifunzione' : 'Chiudi';
    }
    if (addB) {
      const found = findTabObj(st.openTab);
      addB.hidden = !!(found && found.ctx);
    }
  };

  /* ——— riempimento della fascia con i riquadri .fbx ——— */
  const fillRib = (tab, isCtx = false) => {
    const sc = $('.svb-rib-scroll', rib);
    if (!sc) return;
    const modsMap = getModulesMap();

    const renderTile = (it, boxId, idx) => {
      const pinned = isPinnedFav(it.id);
      const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina per spostare o copiare nei preferiti`;
      const iconBox = it.val
        ? renderIconInner(it, true)
        : `<span class="svb-tile-ic"${it.hasColor && !it.color ? ' data-nocol="true"' : ''}>${renderIconInner(it, true)}</span>`;
      return `<div class="svb-tile" data-active="${!!it.on}"${it.arrow ? ' data-has-arrow="true"' : ''}${it.val ? ' data-has-val="true"' : ''} data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="main" data-svb-idx="${idx}">`
        + `<button type="button" class="svb-tile-btn" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">`
        + iconBox
        + `<span class="svb-tile-lbl">${esc(it.short || it.label)}</span>`
        + `</button>`
        + (it.arrow ? `<button type="button" class="svb-tile-arr" data-fb-arrow="${esc(it.id)}" aria-label="${esc(it.arrowTip || 'Altre scelte')}" data-tip="${esc(it.arrowTip || 'Scegli')}">${ic('caret-down', 10)}</button>` : '')
        + `<button type="button" class="svb-tile-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 11)}</button>`
        + `</div>`;
    };

    const renderRow = (it, boxId, idx) => {
      const pinned = isPinnedFav(it.id);
      const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina per spostare o copiare nei preferiti`;
      return `<div class="svb-pi" data-active="${!!it.on}" data-pinned="${pinned}" data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="main" data-svb-idx="${idx}">`
        + `<button type="button" class="svb-pi-main" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} data-tip="${esc(tip)}">`
        + renderIconInner(it, false)
        + (it.val
          ? `<span class="svb-pi-val">${esc(it.val)}</span>${ic('caret-down', 11, 'svb-pi-car')}`
          : `<span>${esc(it.short || it.label)}</span>${it.hasMenu ? ic('caret-down', 11, 'svb-pi-car') : ''}`)
        + `</button>`
        + (it.arrow ? `<button type="button" class="svb-pi-arr" data-fb-arrow="${esc(it.id)}" aria-label="${esc(it.arrowTip || 'Altre scelte')}" data-tip="${esc(it.arrowTip || 'Scegli')}">${ic('caret-down', 11)}</button>` : '')
        + `<button type="button" class="svb-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 12)}</button>`
        + `</div>`;
    };

    const resolvedBoxes = (tab.boxes || []).map((b) => resolveBoxData(b, modsMap)).filter(Boolean);
    const allItems = [];
    /* v66: fotografia prima di ricostruire, così il cambio (tipo, priorità, voci) si anima invece di saltare */
    fb._preGeom = (adapter.v61 && !reduced() && fb._lastLayoutTab === tab.id) ? snapRibGeometry() : null;
    sc.innerHTML = '';

    if (!resolvedBoxes.length) {
      sc.innerHTML = `<div class="fbx-tab-empty"><span>Questa scheda è vuota.</span>`
        + `<button type="button" data-fb-empty-add="1">${ic('plus', 13)}<span>Aggiungi riquadro</span></button></div>`;
    } else {
      for (const bd of resolvedBoxes) {
        allItems.push(...bd.items, ...bd.extra);
        const boxEl = document.createElement('section');
        boxEl.className = 'fbx';
        boxEl.dataset.fbxId = bd.id;
        boxEl.dataset.fbxTitle = bd.title;
        boxEl.setAttribute('aria-label', bd.title);
        applyBoxWidthStyle(boxEl, bd.ref);

        const totalCnt = bd.items.length + bd.extra.length;
        if (adapter.v61) {
          /* v64: estetica pulita v58/v59 con 4 tipi (Medaglioni, Righe, Icone compatte, Cartella) */
          const renderV64Tile = (it, boxId, idx) => {
            const pinned = isPinnedFav(it.id);
            const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina per spostare o copiare nei preferiti`;
            const iconBox = it.val
              ? renderIconInner(it, true)
              : `<span class="svb-tile-ic"${it.hasColor && !it.color ? ' data-nocol="true"' : ''}>${renderIconInner(it, true)}</span>`;
            return `<div class="svb-tile" data-active="${!!it.on}" data-pinned="${pinned}"${it.arrow ? ' data-has-arrow="true"' : ''}${it.val ? ' data-has-val="true"' : ''} data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="main" data-svb-idx="${idx}" data-v64-name="${esc(it.fullLabel || it.label)}">`
              + `<button type="button" class="svb-tile-btn" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">`
              + iconBox
              + `<span class="svb-tile-lbl">${esc(it.short || it.label)}</span>`
              + `</button>`
              + (it.arrow ? `<button type="button" class="svb-tile-arr" data-fb-arrow="${esc(it.id)}" aria-label="${esc(it.arrowTip || 'Altre scelte')}" data-tip="${esc(it.arrowTip || 'Scegli')}">${ic('caret-down', 10)}</button>` : '')
              + `<button type="button" class="svb-tile-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 11)}</button>`
              + `</div>`;
          };
          const renderV64Row = (it, boxId, idx) => {
            const pinned = isPinnedFav(it.id);
            const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}|trascina per spostare o copiare nei preferiti`;
            return `<div class="svb-row" data-active="${!!it.on}" data-pinned="${pinned}"${it.arrow ? ' data-has-arrow="true"' : ''}${it.val ? ' data-has-val="true"' : ''} data-svb-drag="${esc(it.id)}" data-fbx-box="${esc(boxId)}" data-svb-zone="main" data-svb-idx="${idx}" data-v64-name="${esc(it.fullLabel || it.label)}">`
              + `<button type="button" class="svb-row-btn" data-svb-pick="${esc(it.id)}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">`
              + renderIconInner(it, false)
              + (it.val
                ? `<span class="svb-pi-val">${esc(it.val)}</span>${ic('caret-down', 11, 'svb-pi-car')}`
                : `<span class="svb-row-lbl">${esc(it.short || it.label)}</span>${it.hasMenu ? ic('caret-down', 11, 'svb-pi-car') : ''}`)
              + `</button>`
              + (it.arrow ? `<button type="button" class="svb-pi-arr" data-fb-arrow="${esc(it.id)}" aria-label="${esc(it.arrowTip || 'Altre scelte')}" data-tip="${esc(it.arrowTip || 'Scegli')}">${ic('caret-down', 11)}</button>` : '')
              + `<button type="button" class="svb-row-pin" data-svb-pin="${esc(it.id)}" aria-pressed="${pinned}" aria-label="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}" data-tip="${pinned ? 'Togli dai preferiti' : 'Copia nei preferiti'}">${ic('pin', 11)}</button>`
              + `</div>`;
          };

          const bodyHtml = bd.items.length
            ? bd.items.map((it, idx) => (bd.view === 'tiles' ? renderV64Tile(it, bd.id, idx) : renderV64Row(it, bd.id, idx))).join('')
            : `<span class="fbx-empty-drop">Trascina qui strumenti</span>`;
          const { top: deckTop, rest: deckRest } = deckTopItems(bd);
          const deckGridN = deckRest > 0 ? 4 : Math.max(1, deckTop.length);
          const deckBtnsHtml = deckTop.map((it) => {
            const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}`;
            return `<button type="button" class="v64-deck-ic" data-svb-pick="${esc(it.id)}" data-v64-name="${esc(it.fullLabel || it.label)}" data-active="${!!it.on}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">${renderIconInner(it, false)}</button>`;
          }).join('');
          const deckMoreHtml = deckRest > 0
            ? `<button type="button" class="v64-deck-more" data-fbx-explode="${esc(bd.id)}" data-v64-name="${esc(`${bd.title} (+${deckRest})`)}" aria-haspopup="dialog" aria-expanded="false" aria-label="Apri tutti gli strumenti di ${esc(bd.title)} (+${deckRest})" data-tip="${esc(bd.title)} · altri ${deckRest}|clic per aprire"><span class="v64-deck-c v64-deck-c3"></span><span class="v64-deck-c v64-deck-c2"></span><span class="v64-deck-c1">+${deckRest}</span></button>`
            : '';
          boxEl.innerHTML = `<div class="v64-open">`
            + `<header class="fbx-h">`
            + `<button type="button" class="fbx-grip" aria-label="Sposta «${esc(bd.title)}»" aria-haspopup="menu">${typeof gripEyes === 'function' ? gripEyes() : ''}</button>`
            + `<b class="fbx-t"><span class="fbx-tl">${esc(bd.title)}</span>${bd.shortTitle && bd.shortTitle !== bd.title ? `<span class="fbx-ts">${esc(bd.shortTitle)}</span>` : ''}</b>`
            + `<em class="v64-live" data-v64-live aria-hidden="true"></em>`
            + `<button type="button" class="fbx-more" data-fbx-more="${esc(bd.id)}" hidden aria-haspopup="dialog" aria-expanded="false" aria-label="Altre voci di «${esc(bd.title)}»"><b></b>${ic('caret-down', 9)}</button>`
            + `<button type="button" class="fbx-menu" data-fbx-menu="${esc(bd.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Azioni per «${esc(bd.title)}»" data-tip="Tipo di riquadro, priorità, sposta">${ic('more', 12)}</button>`
            + `</header>`
            + `<div class="fbx-body" data-view="${esc(bd.view)}" data-eff-view="${esc(bd.view)}" data-fbx-drop="${esc(bd.id)}">${bodyHtml}</div>`
            + `<div class="v64-folder" data-fbx-cap="${esc(bd.id)}">`
            + `<div class="v64-deck-grid" data-deck-n="${deckGridN}">${deckBtnsHtml}${deckMoreHtml}</div>`
            + `</div>`
            + `</div>`;
        } else {
          const bodyHtml = bd.items.length
            ? bd.items.map((it, idx) => (bd.view === 'tiles' ? renderTile(it, bd.id, idx) : renderRow(it, bd.id, idx))).join('')
            : `<span class="fbx-empty-drop">Trascina qui strumenti</span>`;
          boxEl.innerHTML = `<header class="fbx-h">`
            + `<button type="button" class="fbx-grip" aria-label="Sposta «${esc(bd.title)}»: trascina per spostare o accorpare in un'altra scheda; clic per il menu" aria-haspopup="menu" data-tip="Trascina per spostare o accorpare · clic: menu">${ic(bd.icon, 13)}${typeof gripEyes === 'function' ? gripEyes() : ''}</button>`
            + `<b class="fbx-t">${esc(bd.title)}</b>`
            + `<button type="button" class="fbx-more" data-fbx-more="${esc(bd.id)}" hidden aria-haspopup="dialog" aria-expanded="false"><b></b>${ic('caret-down', 10)}</button>`
            + `<button type="button" class="fbx-menu" data-fbx-menu="${esc(bd.id)}" aria-haspopup="menu" aria-expanded="false" aria-label="Azioni per «${esc(bd.title)}»" data-tip="Larghezza, stile, sposta">${ic('more', 13)}</button>`
            + `</header>`
            + `<div class="fbx-body" data-view="${esc(bd.view)}" data-fbx-drop="${esc(bd.id)}">${bodyHtml}</div>`
            + `<i class="fbx-size" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Larghezza di «${esc(bd.title)}»: frecce per ridimensionare, Fine per adattare" data-tip="Trascina per ridimensionare · doppio clic: adatta"></i>`;
        }
        boxEl._fbxData = bd;
        sc.append(boxEl);
      }
    }

    rib.setAttribute('aria-label', tab.name);
    rib._fbItems = allItems;
    applyItemVars(sc, allItems);
    updateRibEnd();
    layoutRib();
  };

  /* ——— apertura / chiusura fascia ——— */
  const openRib = (tabId, anchor = null, animate = true) => {
    const found = findTabObj(tabId);
    if (!found) return;
    const st = getSt();
    const wasVisible = !rib.hidden;
    const prevTabId = st.openTab;
    const allTabs = getAllTabs();
    const prevIdx = prevTabId ? allTabs.findIndex((t) => t.id === prevTabId) : -1;
    const nextIdx = allTabs.findIndex((t) => t.id === found.tab.id);
    clearTimeout(fb._pickCloseT);
    fb._pickCloseT = null;
    stopRibMorph();
    const prevRect = (adapter.v61 && wasVisible && !st.pinned && animate && !reduced()) ? rib.getBoundingClientRect() : null;
    const er0 = prevRect ? el.getBoundingClientRect() : null;

    closeMore(true);
    closeCust();
    if (fb._popHost) pdkPopOff(fb._popHost);
    ofPopOff();
    closeMenu();

    st.openTab = found.tab.id;
    if (!found.ctx) st.lastTab = found.tab.id;
    fbSave(st);
    fb.ribAnchor = anchor || $(`[data-svb-head="${found.tab.id}"]`, catsEl);

    for (const h of $$('[data-svb-head]', catsEl)) {
      h.setAttribute('aria-expanded', String(h.dataset.svbHead === found.tab.id));
    }

    for (const a of rib.getAnimations()) a.cancel();
    rib.dataset.pinned = String(st.pinned);
    rib.hidden = false;
    fillRib(found.tab, found.ctx);

    const ox = placeRib(fb.ribAnchor);
    placeThumb(wasVisible);
    if (adapter.onSection) adapter.onSection(found.tab.id);

    if (animate && !reduced()) {
      const visBoxes = $$('.fbx', rib).filter((x) => !x.hidden);
      if (adapter.v61 && wasVisible && prevTabId !== found.tab.id) {
        /* cambio scheda mentre la fascia è già aperta: morph elastico larghezza/posizione + ingresso direzionale */
        if (!st.pinned && prevRect && er0) {
          const nextRect = rib.getBoundingClientRect();
          const fromL = prevRect.left - er0.left, toL = nextRect.left - er0.left;
          const fromW = prevRect.width, toW = nextRect.width;
          if (Math.abs(toW - fromW) > 3 || Math.abs(toL - fromL) > 3) {
            rib.style.setProperty('overflow', 'hidden');
            fb._morphStop = runSpring('snap', 0, 1, (k) => {
              rib.style.setProperty('left', `${(fromL + (toL - fromL) * k).toFixed(1)}px`);
              rib.style.setProperty('width', `${Math.max(120, fromW + (toW - fromW) * k).toFixed(1)}px`);
            }, () => {
              fb._morphStop = null;
              rib.style.removeProperty('width');
              rib.style.removeProperty('overflow');
              rib.style.setProperty('left', `${Math.round(toL)}px`);
            });
          }
        }
        const dir = (prevIdx >= 0 && nextIdx >= 0 && nextIdx !== prevIdx) ? Math.sign(nextIdx - prevIdx) : 1;
        visBoxes.forEach((bx, idx) => {
          svbSpring(bx, 'tile', (q) => ({
            opacity: o01(q),
            transform: `translateX(${(dir * 16 * (1 - q)).toFixed(2)}px)`,
          }), { delay: Math.min(idx * 24, 96), fill: 'backwards' });
        });
      } else {
        if (!wasVisible && !st.pinned) {
          svbSpring(rib, 'bloom', (q) => ({
            opacity: o01(q),
            transform: `translateY(${(-7 * (1 - q)).toFixed(2)}px) scale(${(0.93 + 0.07 * q).toFixed(3)}, ${(0.76 + 0.24 * q).toFixed(3)})`,
          }));
        }
        const rr = adapter.v61 ? rib.getBoundingClientRect() : null;
        visBoxes.forEach((bx, idx) => {
          const delay = (adapter.v61 && rr && !st.pinned)
            ? Math.min(Math.round(Math.abs((bx.getBoundingClientRect().left + bx.offsetWidth / 2 - rr.left) - ox) * 0.085), 92)
            : Math.min(idx * 24, 96);
          svbSpring(bx, 'tile', (q) => ({
            opacity: o01(q),
            transform: `translateY(${(-5 * (1 - q)).toFixed(2)}px) scale(${(0.94 + 0.06 * q).toFixed(3)})`,
          }), { delay, fill: 'backwards' });
        });
      }
    }
  };

  const closeRib = (instant = false) => {
    clearTimeout(fb._pickCloseT);
    fb._pickCloseT = null;
    stopRibMorph();
    closeMore(instant);
    const st = getSt();
    if (rib.hidden) { st.openTab = null; el.dataset.fbPinned = 'false'; return; }
    if (st.pinned && !instant) return;
    st.openTab = null;
    el.dataset.fbPinned = 'false';
    for (const h of $$('[data-svb-head]', catsEl)) h.setAttribute('aria-expanded', 'false');
    placeThumb(false);
    if (instant || reduced() || st.pinned) {
      for (const a of rib.getAnimations()) a.cancel();
      rib.style.removeProperty('opacity');
      rib.style.removeProperty('transform');
      rib.hidden = true;
      return;
    }
    fb7ExitAnim(rib, [
      { opacity: 1, transform: 'scale(1) translateY(0)' },
      { opacity: 0, transform: 'scale(0.96, 0.86) translateY(-6px)' },
    ], 115, () => {
      if (!getSt().openTab) rib.hidden = true;
    });
  };

  /* ——— ridimensionamento bordo destro del riquadro (.fbx-size) con guida magnetica verticale ——— */
  const showGuide = (clientX, label) => {
    if (clientX === null) { guideEl.hidden = true; return; }
    const rr = rib.getBoundingClientRect();
    guideEl.hidden = false;
    guideEl.style.left = `${Math.round(clientX - rr.left)}px`;
    $('span', guideEl).textContent = label;
  };

  const measureBoxFitWidth = (boxEl) => {
    const prevW = boxEl.style.getPropertyValue('--fbx-w');
    const prevAttr = boxEl.dataset.w;
    const body = $('.fbx-body', boxEl);
    const cells = $$('[data-svb-drag]', body);
    const prevHid = cells.map((c) => c.hidden);
    for (const c of cells) c.hidden = false;
    boxEl.dataset.w = 'fit';
    boxEl.style.removeProperty('--fbx-w');
    const fitW = Math.ceil(boxEl.getBoundingClientRect().width);
    boxEl.dataset.w = prevAttr;
    if (prevW) boxEl.style.setProperty('--fbx-w', prevW);
    cells.forEach((c, i) => { c.hidden = prevHid[i]; });
    return fitW;
  };

  const startBoxResize = (e, boxEl) => {
    const st = getSt();
    const found = findTabObj(st.openTab);
    if (!found) return;
    const boxId = boxEl.dataset.fbxId;
    const boxObj = found.tab.boxes.find((b) => b.id === boxId);
    if (!boxObj) return;
    const data = boxEl._fbxData;
    const sc = $('.svb-rib-scroll', rib);
    const rr = sc.getBoundingClientRect();
    const x0 = e.clientX;
    const w0 = Math.round(boxEl.getBoundingClientRect().width);
    const fitW = measureBoxFitWidth(boxEl);
    const compactW = data && data.view === 'tiles' ? 128 : 138;
    const maxW = Math.max(fitW, Math.round(el.getBoundingClientRect().width - 96));

    /* candidati calamita (identici allo spirito di boxResize in margin.js!) */
    const cands = [{ w: fitW, say: 'tutto il contenuto', mode: 'fit' }];
    if (fitW - compactW > 24) cands.push({ w: compactW, say: 'compatto' });
    for (const other of $$('.fbx', sc)) {
      if (other !== boxEl && !other.hidden) {
        cands.push({ w: Math.round(other.getBoundingClientRect().width), say: `come «${other.dataset.fbxTitle}»` });
      }
    }
    if (st.pinned) {
      for (const [f, say] of [[1 / 3, 'un terzo'], [1 / 2, 'metà della barra']]) {
        const cw = Math.round(rr.width * f);
        if (cw >= 100) cands.push({ w: cw, say });
      }
      const othersW = $$('.fbx', sc).filter((o) => o !== boxEl && !o.hidden).reduce((s, o) => s + o.offsetWidth + 6, 0);
      const fillW = Math.round(rr.width - othersW - 6);
      if (fillW >= 110 && !found.tab.boxes.some((o) => o !== boxObj && o.w === 'fill')) {
        cands.push({ w: fillW, say: 'spazio restante', mode: 'fill' });
      }
    }

    closeMore(true);
    stopRibMorph();
    hideTip();
    boxEl.dataset.sizing = '';
    boxObj.w = w0;
    applyBoxWidthStyle(boxEl, boxObj);
    let snap = null, nowW = w0;

    const onMove = (ev) => {
      let w = clamp(w0 + (ev.clientX - x0), 92, maxW);
      snap = null;
      if (!ev.altKey) {
        for (const c of cands) {
          if (c.w >= 92 && Math.abs(c.w - w) <= 7 && (!snap || Math.abs(c.w - w) < Math.abs(snap.w - w))) snap = c;
        }
      }
      if (snap) w = snap.w;
      nowW = Math.round(w);
      boxObj.w = nowW;
      applyBoxWidthStyle(boxEl, boxObj);
      layoutBox(boxEl, true);
      if (!st.pinned) placeRib(fb.ribAnchor);
      showGuide(snap ? boxEl.getBoundingClientRect().right : null, snap ? snap.say : '');
    };
    const onUp = () => {
      removeEventListener('pointermove', onMove, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onUp, true);
      delete boxEl.dataset.sizing;
      showGuide(null, '');
      boxObj.w = (snap && snap.mode) ? snap.mode : nowW;
      applyBoxWidthStyle(boxEl, boxObj);
      if (!found.ctx) fbSave(st);
      layoutRib();
      if (!st.pinned) placeRib(fb.ribAnchor);
      fbSuppressClickUntil = performance.now() + 180;
    };
    addEventListener('pointermove', onMove, true);
    addEventListener('pointerup', onUp, true);
    addEventListener('pointercancel', onUp, true);
  };

  /* ——— trascinamento di un riquadro dalla testata (.fbx-h): SOLO in Modifica barra ——— */
  const startBoxDrag = (e, boxEl, fromGrip) => {
    if (!fb.customizing || e.button !== 0 || FB_BOX_DRAG || FB_DRAG) return;
    const st = getSt();
    const found = findTabObj(st.openTab);
    if (!found || found.ctx) return;
    const sc = $('.svb-rib-scroll', rib);
    const boxId = boxEl.dataset.fbxId;
    const sx = e.clientX, sy = e.clientY;
    let d = null;

    const flipNeighbors = (els, before) => {
      if (reduced()) return;
      for (const x of els) {
        const a = before.get(x);
        if (!a) continue;
        const b = x.getBoundingClientRect();
        const dx = a.left - b.left;
        if (Math.abs(dx) > 0.5) {
          x.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 280 * SLOW, easing: 'cubic-bezier(0.22, 1.18, 0.36, 1)' });
        }
      }
    };

    const begin = () => {
      closeMore(true);
      stopRibMorph();
      closeMenu();
      hideTip();
      const allBoxes = $$('.fbx', sc).filter((x) => !x.hidden);
      const i0 = allBoxes.indexOf(boxEl);
      const others = allBoxes.filter((x) => x !== boxEl);
      const r = boxEl.getBoundingClientRect();

      const slot = document.createElement('div');
      slot.className = 'fbx-slot home';
      slot.style.width = `${Math.round(r.width)}px`;

      const lift = document.createElement('div');
      lift.className = adapter.v61 ? 'fbx-lift svb-v64' : 'fbx-lift';
      if (adapter.v61) {
        lift.dataset.v64 = 'on';
        lift.dataset.ribLabels = rib.dataset.ribLabels || 'on';
        lift.dataset.pinned = rib.dataset.pinned || 'false';
        lift.dataset.density = rib.dataset.density || '0';
      }
      lift.style.width = `${Math.round(r.width)}px`;
      lift.style.transform = `translate3d(${Math.round(r.left)}px, ${Math.round(r.top)}px, 0)`;
      lift.innerHTML = `<div class="fbx-lift-c"></div><span class="fbx-lift-tag" hidden></span>`;
      const clone = boxEl.cloneNode(true);
      clone.classList.add('fbx-held');
      delete clone.dataset.v64Sep;
      clone.style.width = `${Math.round(r.width)}px`;
      $('.fbx-lift-c', lift).append(clone);
      document.body.append(lift);

      boxEl.before(slot);
      boxEl.classList.add('fbx-lifted');

      const targets = [
        ...$$('[data-svb-head]', catsEl)
          .filter((h) => h.dataset.svbHead !== st.openTab && h.dataset.ctx !== 'true')
          .map((h) => ({ kind: 'tab', id: h.dataset.svbHead, el: h, say: `Sposta in «${h.getAttribute('aria-label')}»` })),
        { kind: 'new', id: null, el: addTabBtn, say: `Nuova scheda con «${boxEl.dataset.fbxTitle}»` },
      ];

      d = FB_BOX_DRAG = {
        boxEl, boxId, i0, idx: i0, others, slot, lift, targets,
        gx: sx - r.left, gy: sy - r.top, w: r.width, hot: null,
        tx: r.left, ty: r.top, cx: r.left, cy: r.top, rot: 0, raf: 0,
      };
      if (adapter.v61 && !reduced()) {
        const tick = () => {
          if (FB_BOX_DRAG !== d) return;
          const vx = d.tx - d.cx;
          d.cx += vx * 0.48;
          d.cy += (d.ty - d.cy) * 0.66;
          d.rot += (clamp(vx * 0.055, -2.4, 2.4) - d.rot) * 0.22;
          d.lift.style.transform = `translate3d(${d.cx.toFixed(1)}px, ${d.cy.toFixed(1)}px, 0) rotate(${d.rot.toFixed(2)}deg)`;
          d.raf = requestAnimationFrame(tick);
        };
        d.raf = requestAnimationFrame(tick);
      }
    };

    const update = (x, y) => {
      let hot = null;
      for (const t of d.targets) {
        if (fbInRect(t.el.getBoundingClientRect(), x, y, 4, 6)) { hot = t; break; }
      }
      if ((d.hot && d.hot.el) !== (hot && hot.el)) {
        if (d.hot) d.hot.el.classList.remove('drop');
        if (hot) hot.el.classList.add('drop');
      }
      d.hot = hot;
      const rr = sc.getBoundingClientRect();
      const out = !!hot || y < rr.top - 18 || y > rr.bottom + 42;
      d.lift.classList.toggle('free', out);
      const tag = $('.fbx-lift-tag', d.lift);
      tag.hidden = !hot;
      if (hot) tag.textContent = hot.say;

      let lx = out ? x - Math.min(d.gx, 80) : x - d.gx;
      const ly = out ? y - 16 : clamp(y - d.gy, rr.top - 12, rr.bottom - 50);

      if (!out) {
        let idx = d.others.length;
        for (let i = 0; i < d.others.length; i++) {
          const r = d.others[i].getBoundingClientRect();
          if (x < r.left + r.width / 2) { idx = i; break; }
        }
        if (idx !== d.idx) {
          const before = new Map(d.others.map((o) => [o, o.getBoundingClientRect()]));
          d.idx = idx;
          if (idx < d.others.length) d.others[idx].before(d.slot);
          else if (d.others.length) d.others[d.others.length - 1].after(d.slot);
          else sc.prepend(d.slot);
          flipNeighbors(d.others, before);
        }
        if (adapter.v61) {
          const sr = d.slot.getBoundingClientRect();
          const gap = sr.left - lx;
          if (Math.abs(gap) < 32) lx += gap * 0.42 * (1 - (gap / 32) ** 2);
        }
      }
      d.tx = lx;
      d.ty = ly;
      if (!adapter.v61 || reduced()) {
        d.cx = lx; d.cy = ly;
        d.lift.style.transform = `translate3d(${Math.round(lx)}px, ${Math.round(ly)}px, 0)`;
      }
      d.slot.classList.toggle('home', !out && d.idx === d.i0);
    };

    const finish = (cancel) => {
      removeEventListener('pointermove', onMove, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onCancel, true);
      removeEventListener('keydown', onKey, true);

      if (!d) {
        if (!cancel && fromGrip) openBoxMenu(fromGrip, st.openTab, boxId, false);
        return;
      }
      if (d.raf) cancelAnimationFrame(d.raf);
      FB_BOX_DRAG = null;
      fbSuppressClickUntil = performance.now() + 220;
      if (d.hot) d.hot.el.classList.remove('drop');
      const hot = cancel ? null : d.hot;
      const newIdx = d.idx;
      const lr = d.lift.getBoundingClientRect();
      d.slot.replaceWith(d.boxEl);
      d.boxEl.classList.remove('fbx-lifted');

      if (!cancel && hot && adapter.v61 && !reduced()) {
        const q = hot.el.getBoundingClientRect();
        const flyEl = d.lift;
        flyEl.style.pointerEvents = 'none';
        done(tween(flyEl, [
          { opacity: 1, transform: `translate3d(${lr.left.toFixed(1)}px, ${lr.top.toFixed(1)}px, 0) scale(1)` },
          { opacity: 0, transform: `translate3d(${(q.left + q.width / 2 - d.w * 0.14).toFixed(1)}px, ${(q.top + q.height / 2 - 14).toFixed(1)}px, 0) scale(0.28)` },
        ], 180, 'cubic-bezier(0.4, 0, 1, 1)', { fill: 'forwards' }), () => flyEl.remove());
      } else {
        d.lift.remove();
      }

      if (cancel) return;
      if (hot && hot.kind === 'tab') {
        moveBoxToTab(st.openTab, boxId, hot.id);
        return;
      }
      if (hot && hot.kind === 'new') {
        const moved = removeBoxFromTab(st.openTab, boxId, true);
        if (moved) newTab(moved, true);
        return;
      }
      if (newIdx !== d.i0) {
        const list = found.tab.boxes;
        const cur = list.findIndex((b) => b.id === boxId);
        if (cur >= 0) {
          const [b] = list.splice(cur, 1);
          list.splice(clamp(newIdx, 0, list.length), 0, b);
          fbSave(st);
          fbRefreshKind(fb.key);
        }
      }
      if (adapter.v61 && !reduced()) {
        const landed = $(`.fbx[data-fbx-id="${boxId}"]`, rib);
        if (landed) {
          const br = landed.getBoundingClientRect();
          const dx = lr.left - br.left, dy = lr.top - br.top;
          if (Math.abs(dx) > 1 || Math.abs(dy) > 1) {
            landed.style.zIndex = '5';
            done(landed.animate([
              { transform: `translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px) scale(1.015)` },
              { transform: 'none' },
            ], { duration: 320 * SLOW, easing: 'cubic-bezier(0.22, 1.12, 0.36, 1)' }), () => { landed.style.zIndex = ''; });
          }
        }
      }
    };

    const onMove = (ev) => {
      if (!d) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return;
        begin();
      }
      ev.preventDefault();
      update(ev.clientX, ev.clientY);
    };
    const onUp = () => finish(false);
    const onCancel = () => finish(true);
    const onKey = (ev) => { if (ev.key === 'Escape' && d) { ev.preventDefault(); ev.stopPropagation(); finish(true); } };

    addEventListener('pointermove', onMove, true);
    addEventListener('pointerup', onUp, true);
    addEventListener('pointercancel', onCancel, true);
    addEventListener('keydown', onKey, true);
  };

  /* ——— trascinamento di un singolo strumento (dentro il riquadro, tra riquadri, in Altro, nei preferiti) ——— */
  const favSlot = (x, y) => {
    const st = getSt();
    const kids = favRail ? $$('[data-fav-i]', favRail) : [];
    const horiz = PDF_HAND.side === 'basso';
    const dr = dock.getBoundingClientRect();
    if (!kids.length) {
      return {
        idx: 0,
        line: horiz
          ? { axis: 'v', x: dr.left + dr.width / 2 - 1, y: dr.top + 6, w: 2.5, h: Math.max(18, dr.height - 12) }
          : { axis: 'h', x: dr.left + 6, y: dr.top + dr.height / 2 - 1, w: Math.max(18, dr.width - 12), h: 2.5 },
      };
    }
    for (let i = 0; i < kids.length; i++) {
      const r = kids[i].getBoundingClientRect();
      const favI = Number(kids[i].dataset.favI);
      if (horiz ? x < r.left + r.width / 2 : y < r.top + r.height / 2) {
        return {
          idx: favI,
          line: horiz
            ? { axis: 'v', x: r.left - 2, y: r.top + 3, w: 2.5, h: Math.max(18, r.height - 6) }
            : { axis: 'h', x: r.left + 3, y: r.top - 2, w: Math.max(18, r.width - 6), h: 2.5 },
        };
      }
    }
    const r = kids[kids.length - 1].getBoundingClientRect();
    return {
      idx: st.items.length,
      line: horiz
        ? { axis: 'v', x: r.right + 1, y: r.top + 3, w: 2.5, h: Math.max(18, r.height - 6) }
        : { axis: 'h', x: r.left + 3, y: r.bottom + 1, w: Math.max(18, r.width - 6), h: 2.5 },
    };
  };

  const itemDragHit = (d, x, y) => {
    const st = getSt();
    if (d.source === 'fav') {
      const dr = dock && !dock.hidden ? dock.getBoundingClientRect() : null;
      if (dr && fbInRect(dr, x, y, 28, 28)) {
        const slot = favSlot(x, y);
        return { kind: 'fav-reorder', idx: slot.idx, line: slot.line, tag: 'Riordina', tone: 'accent', el: dock };
      }
      return { kind: 'fav-remove', tag: 'Rilascia per togliere', tone: 'danger', el: dock };
    }

    if (d.favTray && fbInRect(d.favTray.getBoundingClientRect(), x, y, 14, 14)) {
      return { kind: 'fav-copy', idx: st.items.length, line: null, tag: 'Copia nei preferiti', tone: 'accent', el: d.favTray };
    }
    if (dock && !dock.hidden && fbInRect(dock.getBoundingClientRect(), x, y, 12, 12)) {
      const slot = favSlot(x, y);
      return { kind: 'fav-copy', idx: slot.idx, line: slot.line, tag: 'Copia nei preferiti', tone: 'accent', el: dock };
    }

    /* trascinare uno strumento sopra un'altra scheda la apre a molla (380 ms) oppure lo sposta lì al rilascio */
    if (adapter.v61 && d.source !== 'fav') {
      for (const h of $$('[data-svb-head]', catsEl)) {
        if (h.dataset.ctx === 'true' || h.dataset.svbHead === st.openTab) continue;
        if (fbInRect(h.getBoundingClientRect(), x, y, 2, 4)) {
          return {
            kind: 'tab-item',
            tabId: h.dataset.svbHead,
            el: h,
            tag: `Sposta in «${h.getAttribute('aria-label')}»`,
            tone: 'accent',
          };
        }
      }
    }

    if (rib.hidden) return null;

    if (d.moreTray && fbInRect(d.moreTray.getBoundingClientRect(), x, y, 12, 12)) {
      return { kind: 'box-item', boxId: d.boxId, zone: 'extra', idx: null, line: null, tag: 'Sposta in Altro', tone: 'accent', el: d.moreTray };
    }
    if (fb.morePop && fbInRect(fb.morePop.getBoundingClientRect(), x, y, 4, 4)) {
      const targetBoxId = fb.moreBoxId || d.boxId;
      const exGrid = $('[data-svb-extra-grid]', fb.morePop);
      if (exGrid && fbInRect(exGrid.getBoundingClientRect(), x, y, 4, 4)) {
        const cells = $$('.svb-pi', exGrid);
        let best = null, bestDist = Infinity;
        for (const c of cells) {
          const r = c.getBoundingClientRect();
          const dist = Math.hypot(x - (r.left + r.width / 2), y - (r.top + r.height / 2));
          if (dist < bestDist) { bestDist = dist; best = { c, r }; }
        }
        if (best) {
          const bi = Number(best.c.dataset.svbIdx);
          const before = y < best.r.top + best.r.height / 2;
          return {
            kind: 'box-item', boxId: exGrid.dataset.svbExtraGrid || targetBoxId, zone: 'extra', idx: before ? bi : bi + 1,
            line: { axis: 'h', x: best.r.left + 4, y: before ? best.r.top - 1 : best.r.bottom - 1, w: Math.max(24, best.r.width - 8), h: 2.5 },
            tag: d.zone === 'extra' ? 'Riordina in Altro' : 'Sposta in Altro',
            tone: 'accent', el: fb.morePop,
          };
        }
      }
      if (d.source !== 'more') return { kind: 'box-item', boxId: targetBoxId, zone: 'extra', idx: null, line: null, tag: 'Sposta in Altro', tone: 'accent', el: fb.morePop };
    }

    /* tutti i riquadri .fbx visibili nella fascia sono bersagli validi (inclusi quelli in capsula esplodibile!) */
    for (const bx of $$('.fbx', rib)) {
      if (bx.hidden) continue;
      const br = bx.getBoundingClientRect();
      if (!fbInRect(br, x, y, 4, 6)) continue;
      const targetBoxId = bx.dataset.fbxId;
      const bTitle = bx.dataset.fbxTitle || 'riquadro';
      if (adapter.v61 && bx.dataset.folded === 'true') {
        return {
          kind: 'folded-box', boxId: targetBoxId, el: bx,
          tag: `Metti in «${bTitle}»`, tone: 'accent',
        };
      }
      const body = $('.fbx-body', bx);
      const view = body.dataset.effView || body.dataset.view;
      const cells = $$('[data-svb-drag]', body).filter((c) => !c.hidden);

      if (view === 'tiles') {
        let idx = cells.length, lx = br.left + 8;
        for (let i = 0; i < cells.length; i++) {
          const r = cells[i].getBoundingClientRect();
          if (x < r.left + r.width / 2) { idx = Number(cells[i].dataset.svbIdx); lx = r.left - 2; break; }
          lx = r.right + 1;
        }
        return {
          kind: 'box-item', boxId: targetBoxId, zone: 'main', idx,
          line: { axis: 'v', x: lx, y: br.top + 26, w: 2.5, h: Math.max(24, br.height - 32) },
          tag: d.boxId === targetBoxId && d.zone === 'main' ? 'Riordina' : `Metti in «${bTitle}»`,
          tone: 'accent', el: bx,
        };
      }

      /* griglia a 2 righe: barra orizzontale sopra/sotto la cella (scambio riga 0 <-> riga 1 perfetto!) */
      let best = null, bestDist = Infinity, maxRight = br.left + 6;
      for (const c of cells) {
        const r = c.getBoundingClientRect();
        if (r.right > maxRight) maxRight = r.right;
        const dist = Math.hypot(x - (r.left + r.width / 2), (y - (r.top + r.height / 2)) * 1.4);
        if (dist < bestDist) { bestDist = dist; best = { c, r }; }
      }
      let idx = cells.length;
      let line = { axis: 'v', x: br.left + 8, y: br.top + 26, w: 2.5, h: 26 };
      if (best && x > maxRight - 2) {
        idx = Number(cells[cells.length - 1].dataset.svbIdx) + 1;
        line = { axis: 'v', x: maxRight + 2, y: br.top + 26, w: 2.5, h: Math.max(24, br.height - 32) };
      } else if (best) {
        const bi = Number(best.c.dataset.svbIdx);
        const before = y < best.r.top + best.r.height / 2;
        idx = before ? bi : bi + 1;
        line = { axis: 'h', x: best.r.left + 4, y: before ? best.r.top - 1 : best.r.bottom - 1, w: Math.max(24, best.r.width - 8), h: 2.5 };
      }
      return {
        kind: 'box-item', boxId: targetBoxId, zone: 'main', idx, line,
        tag: d.boxId === targetBoxId && d.zone === 'main' ? 'Riordina' : `Metti in «${bTitle}»`,
        tone: 'accent', el: bx,
      };
    }

    return null;
  };

  const clearItemDragMarks = (d) => {
    for (const n of $$('[data-drop]', el)) n.removeAttribute('data-drop');
    if (d.favTray) d.favTray.removeAttribute('data-drop');
    if (d.moreTray) d.moreTray.removeAttribute('data-drop');
  };

  const clearSpringHold = (d) => {
    if (!d) return;
    if (d.springTimer) { clearTimeout(d.springTimer); d.springTimer = null; }
    if (d.springEl) { d.springEl.classList.remove('spring-hold'); d.springEl = null; }
  };

  const endItemDrag = (d, commit) => {
    if (!d) return;
    clearSpringHold(d);
    if (d.onMove) removeEventListener('pointermove', d.onMove, true);
    if (d.onUp) removeEventListener('pointerup', d.onUp, true);
    if (d.onCancel) removeEventListener('pointercancel', d.onCancel, true);
    if (d.onKey) removeEventListener('keydown', d.onKey, true);
    FB_DRAG = null;
    if (!d.active) return;

    fbSuppressClickUntil = performance.now() + 240;
    d.originEl.removeAttribute('data-dragging');
    delete el.dataset.fbDragging;
    clearItemDragMarks(d);
    if (d.ghost) d.ghost.remove();
    if (d.line) d.line.remove();
    if (d.favTray) d.favTray.remove();
    if (d.moreTray) d.moreTray.remove();

    if (!commit || !d.hit) return;
    const h = d.hit;
    const st = getSt();
    pushUndo(`Spostato «${d.label}»`);
    if (h.kind === 'fav-copy') insertFavAt(d.id, h.idx);
    else if (h.kind === 'fav-reorder') moveFavIndex(d.favIdx, h.idx);
    else if (h.kind === 'fav-remove') removeFavAt(d.favIdx);
    else if (h.kind === 'tab-item') {
      if (d.originTab) moveItemAcrossTabs(d.originTab, d.id, h.tabId, null, 'main', null);
      else {
        const dstFound = findTabObj(h.tabId);
        const dstBox = dstFound && dstFound.tab.boxes[0];
        if (dstBox) moveItemInTab(h.tabId, d.id, dstBox.id, 'main', null);
      }
    } else if (h.kind === 'folded-box' && st.openTab) {
      if (d.originTab && d.originTab !== st.openTab) {
        moveItemAcrossTabs(d.originTab, d.id, st.openTab, h.boxId, 'main', null);
      } else {
        moveItemInTab(st.openTab, d.id, h.boxId, 'main', null);
      }
    } else if (h.kind === 'box-item' && st.openTab) {
      if (d.originTab && d.originTab !== st.openTab) {
        moveItemAcrossTabs(d.originTab, d.id, st.openTab, h.boxId, h.zone, h.idx);
      } else {
        moveItemInTab(st.openTab, d.id, h.boxId, h.zone, h.idx);
      }
    }
    if (fb.libOpen) paintLibrary();
  };

  const maybeStartItemDrag = (e, source) => {
    if (!fb.customizing || e.button !== 0 || FB_DRAG || FB_BOX_DRAG) return;
    if (e.target.closest('.svb-pin, .svb-tile-pin, .svb-row-pin, .svb-promote, .svb-tile-arr, .svb-pi-arr, .pdk-grip, .fav-add, .fbx-h, .fbx-size, .v64-folder, .fbx-menu, .fbx-more, .fb7-mini-btn, .fb7-item-acts, .fb7-fav-style')) return;
    const itemEl = source === 'fav'
      ? e.target.closest('[data-fav-i]')
      : source === 'lib'
        ? e.target.closest('[data-fb7-drag-item]')
        : e.target.closest('[data-svb-drag]');
    if (!itemEl) return;

    const id = source === 'fav'
      ? (itemEl.dataset.favId || 'sep')
      : source === 'lib'
        ? itemEl.dataset.fb7DragItem
        : itemEl.dataset.svbDrag;
    if (!id) return;
    const st = getSt();
    const it = id === 'sep' ? { label: 'Separatore', icon: '' } : adapter.resolve(id, 15);
    const d = {
      source, id,
      originTab: (source === 'fav' || source === 'lib') ? null : st.openTab,
      boxId: (source === 'fav' || source === 'lib') ? null : (itemEl.dataset.fbxBox || null),
      zone: source === 'fav' ? 'fav' : source === 'lib' ? 'lib' : (itemEl.dataset.svbZone || 'main'),
      favIdx: source === 'fav' ? Number(itemEl.dataset.favI) : -1,
      originEl: itemEl,
      label: (it && (it.short || it.label)) || id,
      iconHtml: (it && it.icon) || '',
      sx: e.clientX, sy: e.clientY,
      active: false, ghost: null, line: null, favTray: null, moreTray: null, hit: null,
      springTimer: null, springEl: null,
    };

    d.onMove = (ev) => {
      if (!d.active) {
        if (Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < 6) return;
        d.active = true;
        hideTip();
        closeMenu();
        d.originEl.dataset.dragging = 'true';
        el.dataset.fbDragging = 'true';

        if (d.source !== 'fav' && dock && dock.hidden) {
          const tray = document.createElement('div');
          tray.className = 'svb-fav-tray';
          tray.innerHTML = `${ic('pin', 14)}<span>Rilascia qui per copiare nella barra preferiti</span>`;
          stage.append(tray);
          d.favTray = tray;
        }
        /* vassoio galleggiante esterno per Altro del riquadro: 0 px sottratti alla fascia! */
        if (d.source === 'rib' && !rib.hidden && !fb.morePop) {
          const rr = rib.getBoundingClientRect();
          const er = el.getBoundingClientRect();
          const mt = document.createElement('div');
          mt.className = 'svb-more-tray';
          mt.innerHTML = `${ic('more', 14)}<span>Sposta in Altro</span>`;
          el.append(mt);
          mt.style.setProperty('top', `${Math.round(rr.bottom - er.top + 6)}px`);
          mt.style.setProperty('right', `${Math.max(10, Math.round(er.right - rr.right))}px`);
          d.moreTray = mt;
        }

        const ghost = document.createElement('div');
        ghost.className = 'svb-ghost';
        ghost.innerHTML = `${d.iconHtml ? `<span class="svb-ic">${d.iconHtml}</span>` : ''}<span>${esc(d.label)}</span><em class="svb-ghost-tag" hidden></em>`;
        document.body.append(ghost);
        d.ghost = ghost;

        const line = document.createElement('div');
        line.className = 'svb-drop-line';
        line.hidden = true;
        document.body.append(line);
        d.line = line;
      }

      ev.preventDefault();
      d.ghost.style.setProperty('transform', `translate3d(${Math.round(ev.clientX + 12)}px, ${Math.round(ev.clientY - 16)}px, 0)`);
      if (dock && !dock.hidden && favRail && PDF_HAND.side === 'basso' && favRail.scrollWidth > favRail.clientWidth + 2) {
        const fr = favRail.getBoundingClientRect();
        if (ev.clientY >= fr.top - 24 && ev.clientY <= fr.bottom + 24) {
          if (ev.clientX < fr.left + 32) favRail.scrollLeft -= 10;
          else if (ev.clientX > fr.right - 32) favRail.scrollLeft += 10;
        }
      }

      clearItemDragMarks(d);
      const hit = itemDragHit(d, ev.clientX, ev.clientY);
      d.hit = hit;
      if (adapter.v61 && hit && (hit.kind === 'tab-item' || hit.kind === 'folded-box')) {
        if (d.springEl !== hit.el) {
          clearSpringHold(d);
          d.springEl = hit.el;
          hit.el.classList.add('spring-hold');
          const hKind = hit.kind, tid = hit.tabId, bid = hit.boxId, hEl = hit.el;
          d.springTimer = setTimeout(() => {
            d.springTimer = null;
            if (FB_DRAG !== d || !d.active) return;
            hEl.classList.remove('spring-hold');
            d.springEl = null;
            if (hKind === 'tab-item') {
              openRib(tid, hEl, true);
              if (d.moreTray) { d.moreTray.remove(); d.moreTray = null; }
            } else if (hKind === 'folded-box') {
              const capBtn = $('[data-fbx-explode]', hEl) || hEl;
              if (hEl._fbxOverflow && hEl._fbxOverflow.length) {
                openMore(capBtn, hEl._fbxOverflow, hEl.dataset.fbxTitle || 'Altro', 'box', bid);
              }
            }
          }, 380);
        }
      } else {
        clearSpringHold(d);
      }
      const tag = $('.svb-ghost-tag', d.ghost);
      if (hit) {
        if (hit.el) hit.el.dataset.drop = hit.tone === 'danger' ? 'remove' : 'on';
        tag.hidden = false;
        tag.textContent = hit.tag;
        tag.dataset.tone = hit.tone || 'accent';
        if (hit.line) {
          d.line.hidden = false;
          d.line.dataset.axis = hit.line.axis;
          d.line.style.setProperty('left', `${Math.round(hit.line.x)}px`);
          d.line.style.setProperty('top', `${Math.round(hit.line.y)}px`);
          d.line.style.setProperty('width', `${Math.round(hit.line.w)}px`);
          d.line.style.setProperty('height', `${Math.round(hit.line.h)}px`);
        } else d.line.hidden = true;
      } else {
        tag.hidden = true;
        d.line.hidden = true;
      }
    };
    d.onUp = () => endItemDrag(d, true);
    d.onCancel = () => endItemDrag(d, false);
    d.onKey = (ev) => {
      if (ev.key === 'Escape' && d.active) { ev.preventDefault(); ev.stopPropagation(); endItemDrag(d, false); }
    };

    FB_DRAG = d;
    addEventListener('pointermove', d.onMove, true);
    addEventListener('pointerup', d.onUp, true);
    addEventListener('pointercancel', d.onCancel, true);
    addEventListener('keydown', d.onKey, true);
  };

  /* ——— trascinamento di una scheda in alto (SOLO in Modifica barra) ——— */
  const startTabDrag = (e, headBtn) => {
    if (!fb.customizing || e.button !== 0 || FB_DRAG || FB_BOX_DRAG) return;
    if (headBtn.dataset.ctx === 'true' || headBtn.classList.contains('editing')) return;
    const tabId = headBtn.dataset.svbHead;
    const st = getSt();
    const i0 = st.tabs.findIndex((t) => t.id === tabId);
    if (i0 < 0 || st.tabs.length < 2) return;
    const sx = e.clientX, sy = e.clientY;
    let active = false, ghost = null, dropIdx = i0;

    const onMove = (ev) => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
        hideTip();
        ghost = document.createElement('div');
        ghost.className = 'svb-ghost';
        ghost.innerHTML = `${headBtn.innerHTML}<em class="svb-ghost-tag">Riordina scheda</em>`;
        document.body.append(ghost);
        headBtn.style.opacity = '0.35';
      }
      ev.preventDefault();
      ghost.style.setProperty('transform', `translate3d(${Math.round(ev.clientX + 10)}px, ${Math.round(ev.clientY - 14)}px, 0)`);
      const heads = $$('button[data-svb-head]:not([data-ctx="true"])', catsEl);
      dropIdx = heads.length;
      for (let i = 0; i < heads.length; i++) {
        const r = heads[i].getBoundingClientRect();
        if (ev.clientX < r.left + r.width / 2) { dropIdx = i; break; }
      }
    };
    const end = (commit) => {
      removeEventListener('pointermove', onMove, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onCancel, true);
      headBtn.style.removeProperty('opacity');
      if (ghost) ghost.remove();
      if (!active) return;
      fbSuppressClickUntil = performance.now() + 200;
      if (!commit) return;
      const s = getSt();
      const cur = s.tabs.findIndex((t) => t.id === tabId);
      const dst = clamp(dropIdx > cur ? dropIdx - 1 : dropIdx, 0, s.tabs.length - 1);
      if (cur >= 0 && dst !== cur) {
        pushUndo(`Scheda «${s.tabs[cur].name}» spostata`);
        const [moved] = s.tabs.splice(cur, 1);
        s.tabs.splice(dst, 0, moved);
        fbSave(s);
        fbRefreshKind(fb.key);
      }
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    addEventListener('pointermove', onMove, true);
    addEventListener('pointerup', onUp, true);
    addEventListener('pointercancel', onCancel, true);
  };

  /* ——— trascinamento di un'intera categoria dalla Libreria (SOLO in Modifica barra) ——— */
  const startLibCatDrag = (e, catHd, modId) => {
    if (!fb.customizing || e.button !== 0 || FB_DRAG || FB_BOX_DRAG) return;
    if (e.target.closest('button')) return;
    const mod = getModulesMap().get(modId);
    if (!mod) return;
    const sx = e.clientX, sy = e.clientY;
    let active = false, ghost = null, hit = null;

    const findHit = (x, y) => {
      for (const h of $$('[data-svb-head]', catsEl)) {
        if (h.dataset.ctx === 'true') continue;
        if (fbInRect(h.getBoundingClientRect(), x, y, 4, 6)) {
          return { kind: 'tab', tabId: h.dataset.svbHead, el: h, tag: `Aggiungi a «${h.getAttribute('aria-label')}»` };
        }
      }
      if (!addTabBtn.hidden && fbInRect(addTabBtn.getBoundingClientRect(), x, y, 6, 6)) {
        return { kind: 'new', el: addTabBtn, tag: `Nuova scheda con «${mod.title}»` };
      }
      if (!rib.hidden && fbInRect(rib.getBoundingClientRect(), x, y, 8, 12)) {
        const sc = $('.svb-rib-scroll', rib);
        const boxes = sc ? $$('.fbx', sc).filter((b) => !b.hidden) : [];
        let at = boxes.length;
        for (let i = 0; i < boxes.length; i++) {
          const r = boxes[i].getBoundingClientRect();
          if (x < r.left + r.width / 2) { at = i; break; }
        }
        return { kind: 'rib', at, el: rib, tag: `Inserisci «${mod.title}» qui` };
      }
      return null;
    };

    const clearDrop = () => { for (const n of $$('[data-drop]', el)) n.removeAttribute('data-drop'); };
    const onMove = (ev) => {
      if (!active) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 6) return;
        active = true;
        hideTip();
        ghost = document.createElement('div');
        ghost.className = 'svb-ghost';
        ghost.innerHTML = `<span class="svb-ic">${ic(mod.icon || 'grid', 14)}</span><span>${esc(mod.title)}</span><em class="svb-ghost-tag" hidden></em>`;
        document.body.append(ghost);
        el.dataset.fbDragging = 'true';
      }
      ev.preventDefault();
      ghost.style.setProperty('transform', `translate3d(${Math.round(ev.clientX + 12)}px, ${Math.round(ev.clientY - 16)}px, 0)`);
      clearDrop();
      hit = findHit(ev.clientX, ev.clientY);
      const tag = $('.svb-ghost-tag', ghost);
      if (hit) {
        if (hit.el) hit.el.dataset.drop = 'on';
        tag.hidden = false;
        tag.textContent = hit.tag;
      } else tag.hidden = true;
    };
    const end = (commit) => {
      removeEventListener('pointermove', onMove, true);
      removeEventListener('pointerup', onUp, true);
      removeEventListener('pointercancel', onCancel, true);
      clearDrop();
      delete el.dataset.fbDragging;
      if (ghost) ghost.remove();
      if (!active) return;
      fbSuppressClickUntil = performance.now() + 220;
      if (!commit || !hit) return;
      const st = getSt();
      if (hit.kind === 'new') {
        pushUndo(`Nuova scheda «${mod.title}»`);
        newTab({ id: mod.id, w: 'fit', size: 'auto', view: mod.defaultView || 'rows', order: null, extra: [] }, false);
      } else if (hit.kind === 'tab') {
        pushUndo(`Aggiunto «${mod.title}»`);
        addBoxToTab(hit.tabId, mod.id);
        openRib(hit.tabId, $(`[data-svb-head="${hit.tabId}"]`, catsEl), true);
      } else if (hit.kind === 'rib' && st.openTab) {
        pushUndo(`Aggiunto «${mod.title}»`);
        addBoxToTab(st.openTab, mod.id, hit.at);
      }
      if (fb.libOpen) paintLibrary();
    };
    const onUp = () => end(true);
    const onCancel = () => end(false);
    addEventListener('pointermove', onMove, true);
    addEventListener('pointerup', onUp, true);
    addEventListener('pointercancel', onCancel, true);
  };

  /* ——— LIBRERIA LATERALE BIANCA IN STILE FUB SCRITTOIO ——— */
  const findItemWhere = (itemId) => {
    const st = getSt();
    const modsMap = getModulesMap();
    for (const tab of st.tabs) {
      for (const b of (tab.boxes || [])) {
        const bd = resolveBoxData(b, modsMap);
        if (!bd) continue;
        if (bd.items.some((x) => x.id === itemId) || bd.extra.some((x) => x.id === itemId)) {
          return { tabId: tab.id, tabName: tab.name, boxId: b.id, boxTitle: bd.title };
        }
      }
    }
    return null;
  };

  const findModuleWhere = (modId) => {
    const st = getSt();
    for (const tab of st.tabs) {
      if ((tab.boxes || []).some((b) => b.id === modId)) return { tabId: tab.id, tabName: tab.name };
    }
    return null;
  };

  const locateOnBar = (itemId) => {
    const where = findItemWhere(itemId);
    if (!where) {
      toast('Questo strumento è solo in Libreria. Entra in Modifica barra per aggiungerlo.', { log: false });
      return;
    }
    openRib(where.tabId, $(`[data-svb-head="${where.tabId}"]`, catsEl), true);
    requestAnimationFrame(() => {
      const target = $(`[data-svb-pick="${CSS.escape(itemId)}"]`, rib);
      if (target && !target.closest('[hidden]')) {
        target.classList.remove('fb7-locate-pulse');
        void target.offsetWidth;
        target.classList.add('fb7-locate-pulse');
        setTimeout(() => target.classList.remove('fb7-locate-pulse'), 1900);
        return;
      }
      const bx = $(`.fbx[data-fbx-id="${CSS.escape(where.boxId)}"]`, rib);
      if (bx && !bx.hidden) {
        bx.classList.remove('fb7-locate-pulse');
        void bx.offsetWidth;
        bx.classList.add('fb7-locate-pulse');
        setTimeout(() => bx.classList.remove('fb7-locate-pulse'), 1900);
        const expBtn = $('[data-fbx-explode], [data-fbx-more]', bx);
        if (expBtn && !expBtn.hidden && bx._fbxOverflow && bx._fbxOverflow.length) {
          openMore(expBtn, bx._fbxOverflow, bx.dataset.fbxTitle || where.boxTitle, 'box', where.boxId);
        }
      } else {
        const moreBtn = $('[data-svb-more]', rib);
        if (moreBtn && !moreBtn.hidden) {
          moreBtn.classList.remove('fb7-locate-pulse');
          void moreBtn.offsetWidth;
          moreBtn.classList.add('fb7-locate-pulse');
          setTimeout(() => moreBtn.classList.remove('fb7-locate-pulse'), 1900);
        }
      }
    });
  };

  const syncLibrarySegPill = () => {
    const seg = $('.fb7-mode-seg', libEl);
    const pill = $('.fb7-mode-pill', libEl);
    if (!seg || !pill) return;
    const active = $(`button[data-fb7-mode="${fb._libMode}"]`, seg);
    if (!active || !active.offsetWidth) return;
    pill.style.width = `${active.offsetWidth}px`;
    pill.style.transform = `translateX(${active.offsetLeft - 2}px)`;
  };

  const paintLibraryRecents = () => {
    const wrap = $('[data-fb7-recents]', libEl);
    const row = $('[data-fb7-rec-row]', libEl);
    if (!wrap || !row) return;
    const q = (fb._libQuery || '').trim();
    if (q || fb._recents.length < 2) {
      wrap.hidden = true;
      row.innerHTML = '';
      return;
    }
    const items = fb._recents.map((id) => adapter.resolve(id, 14)).filter(Boolean);
    if (items.length < 2) { wrap.hidden = true; return; }
    wrap.hidden = false;
    row.innerHTML = items.map((it) => `<button type="button" class="fb7-rec-chip" data-fb7-run="${esc(it.id)}" data-fb7-drag-item="${esc(it.id)}" data-active="${!!it.on}" data-tip="${esc(it.fullLabel || it.label)}">${it.icon ? `<span class="svb-ic">${it.icon}</span>` : ''}<span>${esc(it.short || it.label)}</span></button>`).join('');
  };

  const renderLibRow = (it, showWhere = true) => {
    const fav = isPinnedFav(it.id);
    const where = findItemWhere(it.id);
    const whereHtml = showWhere
      ? `<div class="fb7-item-where">${where ? `Sulla barra · <strong>${esc(where.tabName)}</strong>` : 'In Libreria'}</div>`
      : '';
    return `<div class="fb7-item" data-fb7-item="${esc(it.id)}" data-fb7-drag-item="${esc(it.id)}" data-active="${!!it.on}" data-disabled="${!!it.disabled}" role="button" tabindex="0">`
      + `<span class="fb7-drag-grip" aria-hidden="true">${ic('grip-dots', 12)}</span>`
      + `<span class="fb7-item-ic">${renderIconInner(it, false)}</span>`
      + `<div class="fb7-item-txt"><div class="fb7-item-name">${esc(it.fullLabel || it.label)}</div>${whereHtml}</div>`
      + `<span class="fb7-item-favmark"${fav ? '' : ' hidden'} aria-hidden="true">${ic('star-fav', 12)}</span>`
      + (it.key ? `<kbd class="fb7-item-kbd">${esc(it.key)}</kbd>` : '')
      + `<span class="fb7-item-acts">`
      + `<button type="button" class="fb7-mini-btn fb7-star" data-fb7-star="${esc(it.id)}" aria-pressed="${fav}" aria-label="${fav ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}" data-tip="${fav ? 'Togli dai preferiti' : 'Aggiungi ai preferiti'}">${ic('star-fav', 13)}</button>`
      + (where ? `<button type="button" class="fb7-mini-btn" data-fb7-locate="${esc(it.id)}" aria-label="Mostra sulla barra" data-tip="Mostra sulla barra">${ic('eye', 13)}</button>` : '')
      + `<button type="button" class="fb7-mini-btn fb7-add" data-fb7-add-item="${esc(it.id)}" aria-label="Aggiungi alla scheda attiva" data-tip="Aggiungi alla scheda attiva">${ic('plus', 13)}</button>`
      + `</span></div>`;
  };

  const syncLibraryInPlace = () => {
    if (!fb.libOpen || libEl.hidden) return;
    for (const row of $$('[data-fb7-item]', libEl)) {
      const id = row.dataset.fb7Item;
      const it = adapter.resolve(id, 14);
      if (!it) continue;
      row.dataset.active = String(!!it.on);
      row.dataset.disabled = String(!!it.disabled);
      const fav = isPinnedFav(id);
      const starBtn = $('[data-fb7-star]', row);
      if (starBtn) starBtn.setAttribute('aria-pressed', String(fav));
      const mark = $('.fb7-item-favmark', row);
      if (mark) mark.hidden = !fav;
    }
    for (const chip of $$('.fb7-cat-prev-ic[data-fb7-run], .fb7-rec-chip[data-fb7-run]', libEl)) {
      const it = adapter.resolve(chip.dataset.fb7Run, 14);
      if (it) chip.dataset.active = String(!!it.on);
    }
  };

  const paintLibrary = () => {
    if (!fb.libOpen) return;
    const body = $('[data-fb7-body]', libEl);
    const cntEl = $('[data-fb7-count]', libEl);
    const libBadge = $('[data-fb7-lib-cnt]', libEl);
    const fltWrap = $('[data-fb7-filters]', libEl);
    const expBtn = $('[data-fb7-expand-all]', libEl);
    const clrBtn = $('[data-fb7-clear]', libEl);
    if (!body) return;

    const prevScroll = body.scrollTop;
    const q = (fb._libQuery || '').trim().toLowerCase();
    if (clrBtn) clrBtn.hidden = !q;

    const mods = adapter.modules();
    const catalog = adapter.catalog();
    const offBarCount = catalog.filter((it) => !findItemWhere(it.id)).length;
    if (libBadge) libBadge.textContent = offBarCount ? String(offBarCount) : '';

    for (const b of $$('[data-fb7-mode]', libEl)) {
      b.setAttribute('aria-selected', String(b.dataset.fb7Mode === fb._libMode));
    }
    for (const b of $$('[data-fb7-flt]', libEl)) {
      b.setAttribute('aria-pressed', String(b.dataset.fb7Flt === fb._libFilter));
    }
    if (fltWrap) fltWrap.hidden = !(fb._libMode === 'all' || !!q);
    if (expBtn) {
      const showExp = !q && (fb._libMode === 'cats' || fb._libMode === 'lib');
      expBtn.hidden = !showExp;
      const relevantMods = fb._libMode === 'lib' ? mods.filter((m) => !findModuleWhere(m.id)) : mods;
      const allOpen = relevantMods.length > 0 && relevantMods.every((m) => fb._libOpenCats.has(m.id));
      expBtn.innerHTML = ic(allOpen ? 'collapse-all' : 'expand-all', 14);
      expBtn.dataset.tip = allOpen ? 'Comprimi tutte le categorie' : 'Espandi tutte le categorie';
    }

    paintLibraryRecents();

    const matchesFilter = (it) => {
      if (fb._libFilter === 'onbar') return !!findItemWhere(it.id);
      if (fb._libFilter === 'inlib') return !findItemWhere(it.id);
      if (fb._libFilter === 'fav') return isPinnedFav(it.id);
      return true;
    };

    if (q || fb._libMode === 'all') {
      const list = catalog.filter((it) => {
        if (q) {
          const hay = `${it.fullLabel || ''} ${it.label || ''} ${it.short || ''} ${it.key || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return matchesFilter(it);
      });
      if (cntEl) cntEl.textContent = `${list.length}`;
      body.innerHTML = list.length
        ? list.map((it) => renderLibRow(it, true)).join('')
        : `<div class="fb7-lib-empty">${ic('search', 22)}<span>Nessuna funzione trovata per «${esc(fb._libQuery)}».</span></div>`;
      applyItemVars(body, list);
    } else {
      const listMods = fb._libMode === 'lib'
        ? mods.filter((m) => !findModuleWhere(m.id))
        : mods;
      if (cntEl) cntEl.textContent = `${catalog.length}`;
      if (!listMods.length) {
        body.innerHTML = `<div class="fb7-lib-empty">${ic('check', 22)}<span>Tutte le categorie di questo editor sono già sulla barra.</span></div>`;
      } else {
        const allRenderedItems = [];
        body.innerHTML = listMods.map((m) => {
          const where = findModuleWhere(m.id);
          const open = fb._libOpenCats.has(m.id);
          const items = (m.defaultItems || []).map((id) => adapter.resolve(id, 14)).filter(Boolean);
          allRenderedItems.push(...items);
          const preview = items.slice(0, 7).map((it) => `<button type="button" class="fb7-cat-prev-ic" data-fb7-run="${esc(it.id)}" data-fb7-drag-item="${esc(it.id)}" data-active="${!!it.on}" aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(it.fullLabel || it.label)}">${renderIconInner(it, false)}</button>`).join('')
            + (items.length > 7 ? `<button type="button" class="fb7-cat-prev-more" data-fb7-toggle-cat="${esc(m.id)}">+${items.length - 7}</button>` : '');
          return `<section class="fb7-cat" data-fb7-cat="${esc(m.id)}" data-open="${open}" data-on-bar="${!!where}">`
            + `<div class="fb7-cat-hd" data-fb7-cat-hd="${esc(m.id)}">`
            + `<span class="fb7-drag-grip" aria-hidden="true">${ic('grip-dots', 12)}</span>`
            + `<span class="fb7-cat-chev" aria-hidden="true">${ic('caret-right', 11)}</span>`
            + `<span class="fb7-cat-ic">${ic(m.icon || 'grid', 14)}</span>`
            + `<span class="fb7-cat-meta"><span class="fb7-cat-name">${esc(m.title)}</span><span class="fb7-cat-cnt">${items.length}</span></span>`
            + `<span class="fb7-cat-where${where ? '' : ' fb7-is-lib'}">${where ? esc(where.tabName) : 'Libreria'}</span>`
            + `<span class="fb7-cat-acts">`
            + `<button type="button" class="fb7-mini-btn fb7-add" data-fb7-add-cat="${esc(m.id)}" aria-label="Aggiungi «${esc(m.title)}» alla scheda attiva" data-tip="${where ? `Già in ${where.tabName} · aggiungi anche qui` : 'Aggiungi alla scheda attiva'}">${ic('plus', 13)}</button>`
            + `</span></div>`
            + `<div class="fb7-cat-preview">${preview}</div>`
            + `<div class="fb7-cat-items">${items.map((it) => renderLibRow(it, false)).join('')}</div>`
            + `</section>`;
        }).join('');
        applyItemVars(body, allRenderedItems);
      }
    }

    body.scrollTop = prevScroll;
    fb._libKbIdx = -1;
    requestAnimationFrame(syncLibrarySegPill);
  };

  const openLibrary = (focusSearch = false, startEdit = false) => {
    closeMore(true);
    if (fb._popHost) pdkPopOff(fb._popHost);
    ofPopOff();
    closeMenu();

    for (const a of libEl.getAnimations()) a.cancel();
    libEl.style.removeProperty('opacity');
    libEl.style.removeProperty('transform');
    fb.libOpen = true;
    libEl.hidden = false;
    libBtn.setAttribute('aria-pressed', 'true');
    el.dataset.fbLib = 'open';
    updateLibTop();
    paintLibrary();
    layoutRib(true);
    placeRib(fb.ribAnchor);
    if (adapter.onLayoutChange) requestAnimationFrame(() => adapter.onLayoutChange());

    if (!reduced()) {
      libEl.animate([
        { opacity: 0, transform: 'translateX(14px)' },
        { opacity: 1, transform: 'none' },
      ], { duration: 180 * SLOW, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
    }
    if (startEdit && !fb.customizing) setCustomizing(true);
    if (focusSearch) {
      requestAnimationFrame(() => {
        const inp = $('[data-fb7-q]', libEl);
        if (inp) { inp.focus(); inp.select(); }
      });
    }
  };

  const closeLibrary = (instant = false) => {
    if (!fb.libOpen && libEl.hidden) return;
    fb.libOpen = false;
    libBtn.setAttribute('aria-pressed', 'false');
    el.dataset.fbLib = 'closed';
    if (instant || reduced()) {
      for (const a of libEl.getAnimations()) a.cancel();
      libEl.style.removeProperty('opacity');
      libEl.style.removeProperty('transform');
      libEl.hidden = true;
    } else {
      fb7ExitAnim(libEl, [
        { opacity: 1, transform: 'none' },
        { opacity: 0, transform: 'translateX(14px)' },
      ], 140, () => {
        if (!fb.libOpen) libEl.hidden = true;
      });
    }
    layoutRib(true);
    placeRib(fb.ribAnchor);
    if (adapter.onLayoutChange) requestAnimationFrame(() => adapter.onLayoutChange());
  };

  const closeCust = () => { closeLibrary(true); };
  const openCust = (anchor, mode = 'fav', tabId = null) => {
    openLibrary(false, true);
  };

  /* ——— sincronizzazione completa (barra superiore + fascia a riquadri + preferiti) ——— */
  const sync = () => {
    const active = adapter.active ? !!adapter.active() : true;
    const st = getSt();
    bar.dataset.fb = active ? 'on' : 'off';

    if (dock) {
      dock.dataset.side = PDF_HAND.side;
      dock.dataset.tipside = pdkAside();
      dock.dataset.favLabels = st.favLabels ? 'on' : 'off';
      dock.hidden = !active || !st.favOn;
    }
    favBtn.setAttribute('aria-pressed', String(st.favOn));
    favBtn.dataset.tip = st.favOn
      ? 'Barra preferiti attiva|clic per nasconderla'
      : 'Mostra barra preferiti|strumenti e azioni rapidi personalizzabili';

    if (!active) {
      closeMore(true);
      closeCust();
      rib.hidden = true;
      el.dataset.fbPinned = 'false';
      el.dataset.fbLib = 'closed';
      if (fb._lastTopClear) {
        fb._lastTopClear = 0;
        if (adapter.onLayoutChange) requestAnimationFrame(() => adapter.onLayoutChange());
      }
      return;
    }

    const modsMap = getModulesMap();
    const tabs = getAllTabs();

    if (st.pinned && (!st.openTab || !tabs.some((t) => t.id === st.openTab))) {
      const def = tabs.find((t) => t.id === st.lastTab) || tabs[0];
      st.openTab = def ? def.id : null;
    } else if (st.openTab && !tabs.some((t) => t.id === st.openTab)) {
      st.openTab = null;
      rib.hidden = true;
    }

    const ribOpen = st.pinned || !rib.hidden;
    if (!fb.editingTab) {
      for (const n of $$('[data-svb-head]', catsEl)) n.remove();
      const frag = document.createDocumentFragment();
      for (const tab of tabs) {
        const isOpen = ribOpen && st.openTab === tab.id;
        const hasAct = tabHasActive(tab, modsMap);
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'svb-head';
        btn.setAttribute('role', 'tab');
        btn.dataset.svbHead = tab.id;
        btn.dataset.hasActive = String(hasAct);
        if (tab.ctx) btn.dataset.ctx = 'true';
        btn.setAttribute('aria-haspopup', 'true');
        btn.setAttribute('aria-expanded', String(isOpen));
        btn.setAttribute('aria-label', tab.name);
        btn.dataset.tip = tab.ctx
          ? `${tab.name}|scheda contestuale · clic per aprire`
          : `${tab.name}|${tab.boxes.length} ${tab.boxes.length === 1 ? 'riquadro' : 'riquadri'} · clic: apri · doppio clic o tasto destro: rinomina`;
        btn.innerHTML = `<span class="svb-ic">${tabIconHtml(tab, modsMap)}</span><span class="svb-lbl">${esc(tab.name)}</span>`;
        frag.append(btn);
      }
      catsEl.insertBefore(frag, addTabBtn);
      if (thumb.parentNode !== catsEl) catsEl.prepend(thumb);
    }

    if (ribOpen && st.openTab) {
      const found = findTabObj(st.openTab);
      if (found) {
        rib.dataset.pinned = String(st.pinned);
        rib.hidden = false;
        fillRib(found.tab, found.ctx);
      }
    }

    const ds = adapter.dockStyle ? adapter.dockStyle() : null;
    fb._dockStyleSpec = ds;

    if (adapter.utilHtml || ds) {
      let uHtml = '';
      let uVars = null;
      if (adapter.utilHtml) {
        const u = adapter.utilHtml();
        if (typeof u === 'string') uHtml = u;
        else if (u && typeof u === 'object') { uHtml = u.html || ''; uVars = u.vars || null; }
      }
      /* riserva discreta in barra alta SOLO se l'utente ha nascosto la barra preferiti */
      if (ds && !st.favOn) {
        uHtml = `<button type="button" class="gb svb-util-swatch${ds.fallbackCls ? ' ' + ds.fallbackCls : ''}" data-fb7-util-style="1" aria-haspopup="dialog" aria-label="${esc(ds.label || 'Stile')}" data-tip="${esc(ds.tip || ds.label || 'Stile')}"${ds.disabled ? ' disabled' : ''}>${ds.fallbackHtml || ds.html}</button>` + uHtml;
      }
      utilEl.innerHTML = uHtml;
      if (uVars) {
        for (const [sel, props] of Object.entries(uVars)) {
          const target = $(sel, utilEl);
          if (target) for (const [k, v] of Object.entries(props)) target.style.setProperty(k, v);
        }
      }
      if (ds && !st.favOn && ds.vars) {
        const fbStyleEl = $('[data-fb7-util-style]', utilEl);
        if (fbStyleEl) for (const [k, v] of Object.entries(ds.vars)) fbStyleEl.style.setProperty(k, v);
      }
    }

    if (favRail) {
      const resolved = st.items.map((id, i) => ({
        id, i,
        it: id === 'sep' ? { id: 'sep', isSep: true, label: 'Separatore' } : adapter.resolve(id, 17),
      })).filter((x) => x.it);
      if (!resolved.length) {
        favRail.innerHTML = `<span class="fav-empty">Trascina qui i tuoi strumenti</span>`;
      } else {
        favRail.innerHTML = resolved.map(({ id, i, it }) => {
          if (it.isSep) return `<i class="fav-sep" data-fav-i="${i}"></i>`;
          if (it.isFs) {
            return `<button type="button" class="fav-btn fav-fs" data-fav-id="${esc(id)}" data-fav-i="${i}" aria-haspopup="dialog" aria-disabled="${!!it.disabled}" aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(it.fullLabel || it.label)}">${it.fsHtml}</button>`;
          }
          const tip = `${it.fullLabel || it.label}${it.disabledReason ? ': ' + it.disabledReason : it.key ? '|' + it.key : ''}`;
          if (it.val) {
            return `<button type="button" class="fav-btn fav-val" data-fav-id="${esc(id)}" data-fav-i="${i}" aria-disabled="${!!it.disabled}" aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}"><span>${esc(it.val)}</span></button>`;
          }
          if (it.customHtml) {
            return `<button type="button" class="fav-btn fav-custom" data-fav-id="${esc(id)}" data-fav-i="${i}" aria-disabled="${!!it.disabled}" aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">${it.customHtml}<span class="fav-btn-lbl">${esc(it.short || it.label)}</span></button>`;
          }
          return `<button type="button" class="fav-btn" data-fav-id="${esc(id)}" data-fav-i="${i}" aria-pressed="${!!it.on}" aria-disabled="${!!it.disabled}"${it.hasColor && !it.color ? ' data-nocol="true"' : ''} aria-label="${esc(it.fullLabel || it.label)}" data-tip="${esc(tip)}">`
            + renderIconInner(it, false)
            + `<span class="fav-btn-lbl">${esc(it.short || it.label)}</span></button>`;
        }).join('');
        applyItemVars(favRail, resolved.map((x) => x.it));
      }
    }

    if (dockStyleSep && dockStyleBtn) {
      if (ds && st.favOn) {
        dockStyleSep.hidden = false;
        dockStyleBtn.hidden = false;
        dockStyleBtn.disabled = !!ds.disabled;
        dockStyleBtn.dataset.fb7Swatch = ds.swatchKind || 'dot';
        dockStyleBtn.setAttribute('aria-label', ds.label || 'Stile');
        dockStyleBtn.dataset.tip = ds.tip || ds.label || 'Stile';
        dockStyleBtn.innerHTML = `${ds.html}<span class="fb7-fav-style-lbl">${esc(ds.shortLabel || ds.label || 'Colore')}</span>`;
        if (ds.vars) {
          for (const [k, v] of Object.entries(ds.vars)) dockStyleBtn.style.setProperty(k, v);
        }
      } else {
        dockStyleSep.hidden = true;
        dockStyleBtn.hidden = true;
      }
    }

    if (fb._popHost && fb._popHost.pop && fb._popHost.pop.dataset.kind === 'side') pdkPopFill(fb._popHost);
    if (fb.libOpen) syncLibraryInPlace();
    if (adapter.onAfterSync) adapter.onAfterSync();

    requestAnimationFrame(() => {
      fitBar();
      placeThumb(false);
      layoutRib(true);
      if (!rib.hidden) placeRib(fb.ribAnchor);
      if (fb.libOpen) updateLibTop();
      const topClear = (st.pinned && !rib.hidden) ? Math.round(rib.offsetHeight || 0) : 0;
      if (topClear !== fb._lastTopClear) {
        fb._lastTopClear = topClear;
        if (adapter.onLayoutChange) adapter.onLayoutChange();
      }
    });
  };

  /* ——— eventi sulla barra superiore ——— */
  if (adapter.keepFocus) {
    rib.addEventListener('mousedown', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
    libEl.addEventListener('mousedown', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
    if (dock) dock.addEventListener('mousedown', (e) => { if (!e.target.closest('input, textarea')) e.preventDefault(); });
  }

  catsEl.addEventListener('pointerdown', (e) => {
    const head = e.target.closest('button[data-svb-head]');
    if (head) startTabDrag(e, head);
  });

  catsEl.addEventListener('click', (e) => {
    if (fbDragSuppress()) return;
    const addB = e.target.closest('[data-fb-add-tab]');
    if (addB) {
      e.stopPropagation();
      openAddBoxMenu(addB, null, e.detail === 0);
      return;
    }
    const head = e.target.closest('[data-svb-head]');
    if (!head || head.classList.contains('editing')) return;
    e.stopPropagation();
    const id = head.dataset.svbHead;
    const st = getSt();
    if (!rib.hidden && st.openTab === id && !st.pinned) { closeRib(); return; }
    openRib(id, head, true);
  });

  catsEl.addEventListener('dblclick', (e) => {
    if (!fb.customizing) return;
    const head = e.target.closest('[data-svb-head]');
    if (!head || head.classList.contains('editing') || head.dataset.ctx === 'true') return;
    e.stopPropagation();
    editTab(head.dataset.svbHead);
  });

  catsEl.addEventListener('contextmenu', (e) => {
    const head = e.target.closest('[data-svb-head]');
    if (!head || head.classList.contains('editing') || head.dataset.ctx === 'true') return;
    e.preventDefault();
    e.stopPropagation();
    openTabMenu(head, head.dataset.svbHead, { x: e.clientX, y: e.clientY }, false);
  });

  catsEl.addEventListener('keydown', (e) => {
    const head = e.target.closest('button[data-svb-head]');
    if (!head) return;
    const id = head.dataset.svbHead;
    if (e.key === 'F2' && head.dataset.ctx !== 'true') { e.preventDefault(); e.stopPropagation(); editTab(id); return; }
    if (e.ctrlKey && e.shiftKey && head.dataset.ctx !== 'true' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      e.preventDefault(); e.stopPropagation();
      moveTab(id, e.key === 'ArrowLeft' ? -1 : 1);
      const nb = $(`[data-svb-head="${id}"]`, catsEl);
      if (nb) nb.focus({ preventScroll: true });
      return;
    }
    if (!e.ctrlKey && !e.altKey && !e.metaKey && ['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) {
      const heads = $$('button[data-svb-head]', catsEl);
      const i = heads.indexOf(head);
      if (i < 0 || heads.length < 2) return;
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? heads.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : heads.length - 1)) % heads.length;
      e.preventDefault();
      e.stopPropagation();
      heads[j].focus({ preventScroll: true });
      if (!rib.hidden) openRib(heads[j].dataset.svbHead, heads[j], true);
      return;
    }
    if (e.key === 'ArrowDown' && !rib.hidden) {
      const firstBtn = $$('[data-svb-pick]', rib).find((b) => !b.closest('[hidden]'));
      if (firstBtn) {
        e.preventDefault();
        e.stopPropagation();
        firstBtn.focus({ preventScroll: true });
      }
    }
  });

  utilEl.addEventListener('click', (e) => {
    const fbSt = e.target.closest('[data-fb7-util-style]');
    if (fbSt && !fbSt.disabled) {
      e.stopPropagation();
      if (fb._dockStyleSpec && fb._dockStyleSpec.run) fb._dockStyleSpec.run(fbSt, e);
      return;
    }
    const u = e.target.closest('[data-fb-u]');
    if (!u || u.disabled) return;
    e.stopPropagation();
    if (adapter.onUtil) adapter.onUtil(u.dataset.fbU, u, e);
  });

  favBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    const next = !getSt().favOn;
    setFavOn(next);
    toast(next ? 'Barra preferiti <b>visibile</b>.' : 'Barra preferiti <b>nascosta</b>.', { log: false });
  });

  libBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (fb.libOpen) closeLibrary();
    else openLibrary(false, false);
  });

  /* ——— eventi sulla fascia Modifica barra ——— */
  editBanner.addEventListener('click', (e) => {
    e.stopPropagation();
    if (e.target.closest('[data-fb7-undo]')) { popUndo(); return; }
    if (e.target.closest('[data-fb7-reset]')) { pushUndo('Ripristino barra'); resetTabs(); if (fb.libOpen) paintLibrary(); return; }
    if (e.target.closest('[data-fb7-done]')) { setCustomizing(false); return; }
  });

  /* ——— eventi sulla Libreria laterale bianca ——— */
  const execLibraryTool = (id, anchorBtn, ev) => {
    const it = adapter.resolve(id, 15);
    if (!it) return;
    if (it.disabled) {
      if (it.disabledReason) toast(`${esc(it.fullLabel || it.label)}: ${esc(it.disabledReason)}.`);
      return;
    }
    recordRecent(it.id);
    if (it.run) it.run(anchorBtn, ev);
    else if (it.arrow) it.arrow(anchorBtn, ev);
    fbRefreshKind(fb.key);
    if (adapter.onAfterRun) adapter.onAfterRun();
  };

  libEl.addEventListener('dragstart', (e) => e.preventDefault());
  libEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (!fb.customizing) return;
    const catHd = e.target.closest('[data-fb7-cat-hd]');
    if (catHd) {
      startLibCatDrag(e, catHd, catHd.dataset.fb7CatHd);
      return;
    }
    maybeStartItemDrag(e, 'lib');
  });

  libEl.addEventListener('click', (e) => {
    e.stopPropagation();
    if (fbDragSuppress()) return;
    if (e.target.closest('[data-fb7-close]')) { closeLibrary(); return; }
    if (e.target.closest('[data-fb7-clear]')) {
      fb._libQuery = '';
      const inp = $('[data-fb7-q]', libEl);
      if (inp) { inp.value = ''; inp.focus(); }
      paintLibrary();
      return;
    }
    if (e.target.closest('[data-fb7-expand-all]')) {
      const mods = adapter.modules();
      const relevant = fb._libMode === 'lib' ? mods.filter((m) => !findModuleWhere(m.id)) : mods;
      const allOpen = relevant.length > 0 && relevant.every((m) => fb._libOpenCats.has(m.id));
      if (allOpen) fb._libOpenCats.clear();
      else for (const m of relevant) fb._libOpenCats.add(m.id);
      paintLibrary();
      return;
    }
    if (e.target.closest('[data-fb7-toggle-edit]')) {
      setCustomizing(!fb.customizing);
      return;
    }
    const modeB = e.target.closest('[data-fb7-mode]');
    if (modeB) {
      fb._libMode = modeB.dataset.fb7Mode;
      paintLibrary();
      return;
    }
    const fltB = e.target.closest('[data-fb7-flt]');
    if (fltB) {
      fb._libFilter = fltB.dataset.fb7Flt;
      paintLibrary();
      return;
    }
    const starB = e.target.closest('[data-fb7-star]');
    if (starB) {
      togglePin(starB.dataset.fb7Star);
      syncLibraryInPlace();
      if (fb._libFilter === 'fav') paintLibrary();
      return;
    }
    const locB = e.target.closest('[data-fb7-locate]');
    if (locB) {
      locateOnBar(locB.dataset.fb7Locate);
      return;
    }
    const addCatB = e.target.closest('[data-fb7-add-cat]');
    if (addCatB) {
      const st = getSt();
      const tid = st.openTab || st.lastTab || st.tabs[0]?.id;
      const mod = getModulesMap().get(addCatB.dataset.fb7AddCat);
      if (tid && mod) {
        pushUndo(`Aggiunto «${mod.title}»`);
        addBoxToTab(tid, mod.id);
        openRib(tid, $(`[data-svb-head="${tid}"]`, catsEl), true);
        paintLibrary();
        toast(`«${esc(mod.title)}» aggiunto alla barra.`, { log: false });
      }
      return;
    }
    const addItB = e.target.closest('[data-fb7-add-item]');
    if (addItB) {
      const st = getSt();
      const tid = st.openTab || st.lastTab || st.tabs[0]?.id;
      const found = findTabObj(tid);
      const box = found && found.tab.boxes[0];
      if (tid && box) {
        const it = adapter.resolve(addItB.dataset.fb7AddItem, 15);
        pushUndo(`Aggiunto «${it ? (it.short || it.label) : addItB.dataset.fb7AddItem}»`);
        moveItemInTab(tid, addItB.dataset.fb7AddItem, box.id, 'main', null);
        paintLibrary();
        if (it) toast(`«${esc(it.fullLabel || it.label)}» aggiunto alla barra.`, { log: false });
      }
      return;
    }
    const togCatB = e.target.closest('[data-fb7-toggle-cat]');
    if (togCatB) {
      const cid = togCatB.dataset.fb7ToggleCat;
      if (fb._libOpenCats.has(cid)) fb._libOpenCats.delete(cid);
      else fb._libOpenCats.add(cid);
      paintLibrary();
      return;
    }
    const catHd = e.target.closest('[data-fb7-cat-hd]');
    if (catHd) {
      const cid = catHd.dataset.fb7CatHd;
      if (fb._libOpenCats.has(cid)) fb._libOpenCats.delete(cid);
      else fb._libOpenCats.add(cid);
      paintLibrary();
      return;
    }
    const runB = e.target.closest('[data-fb7-run]');
    if (runB) {
      execLibraryTool(runB.dataset.fb7Run, runB, e);
      return;
    }
    const itemRow = e.target.closest('[data-fb7-item]');
    if (itemRow) {
      execLibraryTool(itemRow.dataset.fb7Item, itemRow, e);
      return;
    }
  });

  libEl.addEventListener('input', (e) => {
    if (!e.target.matches('[data-fb7-q]')) return;
    fb._libQuery = e.target.value;
    paintLibrary();
  });

  libEl.addEventListener('keydown', (e) => {
    const inp = $('[data-fb7-q]', libEl);
    if (e.target === inp) {
      const rows = $$('[data-fb7-item]', libEl);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!rows.length) return;
        e.preventDefault();
        e.stopPropagation();
        const next = e.key === 'ArrowDown'
          ? (fb._libKbIdx + 1) % rows.length
          : (fb._libKbIdx <= 0 ? rows.length - 1 : fb._libKbIdx - 1);
        fb._libKbIdx = next;
        rows.forEach((r, idx) => r.dataset.kb = String(idx === next));
        rows[next].scrollIntoView({ block: 'nearest' });
        return;
      }
      if (e.key === 'Enter' && rows.length) {
        e.preventDefault();
        e.stopPropagation();
        const target = rows[fb._libKbIdx >= 0 && fb._libKbIdx < rows.length ? fb._libKbIdx : 0];
        if (target) execLibraryTool(target.dataset.fb7Item, target, e);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (fb._libQuery) {
          fb._libQuery = '';
          inp.value = '';
          paintLibrary();
        } else {
          closeLibrary();
        }
        return;
      }
    }
  });

  /* ——— eventi sulla fascia e sui riquadri .fbx ——— */
  rib.addEventListener('dragstart', (e) => e.preventDefault());
  rib.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    if (!fb.customizing) return;
    const hd = e.target.closest('.fbx-h');
    if (hd && !e.target.closest('[data-fbx-more], [data-fbx-menu], [data-fbx-fold]')) {
      e.preventDefault();
      const bx = hd.closest('.fbx');
      if (bx) startBoxDrag(e, bx, e.target.closest('.fbx-grip'));
      return;
    }
    maybeStartItemDrag(e, 'rib');
  });

  /* nome dal vivo in testatina: in Icone compatte, Solo icone o Cartella 6+1 */
  rib.addEventListener('pointerover', (e) => {
    const bx = e.target.closest('.fbx');
    if (!bx) return;
    const showLive = bx.dataset.effView === 'icons' || bx.dataset.compact === 'true' || bx.dataset.folded === 'true' || rib.dataset.ribLabels === 'off';
    if (!showLive) return;
    const it = e.target.closest('[data-v64-name]');
    const live = $('[data-v64-live]', bx);
    if (!live) return;
    if (it && it.dataset.v64Name) live.textContent = it.dataset.v64Name;
  });
  rib.addEventListener('pointerout', (e) => {
    const bx = e.target.closest('.fbx');
    if (!bx) return;
    if (e.relatedTarget && bx.contains(e.relatedTarget) && e.relatedTarget.closest('[data-v64-name]')) return;
    const live = $('[data-v64-live]', bx);
    if (live) live.textContent = '';
  });

  rib.addEventListener('dblclick', (e) => {
    if (!fb.customizing) return;
    const hd = e.target.closest('.fbx-h');
    if (hd && !e.target.closest('button')) {
      const bx = hd.closest('.fbx');
      if (bx && getSt().openTab) {
        const nextSz = bx.dataset.folded === 'true' ? 'auto' : 'fold';
        setBoxSize(getSt().openTab, bx.dataset.fbxId, nextSz);
      }
    }
  });

  rib.addEventListener('click', (e) => {
    e.stopPropagation();
    if (fbDragSuppress()) return;
    const st = getSt();

    const barMenuBtn = e.target.closest('[data-svb-barmenu]');
    if (barMenuBtn) { openBarActionsMenu(barMenuBtn, e.detail === 0); return; }
    if (e.target.closest('[data-svb-pinbar]')) { setPinned(!st.pinned); return; }
    if (e.target.closest('[data-svb-close]')) {
      if (st.pinned) { setPinned(false); closeRib(false); } else closeRib(false);
      return;
    }
    const ribAdd = e.target.closest('[data-fb-rib-add], [data-fb-empty-add]');
    if (ribAdd) { openAddBoxMenu(ribAdd, st.openTab, e.detail === 0); return; }

    const boxFoldBtn = e.target.closest('[data-fbx-fold]');
    if (boxFoldBtn && st.openTab) {
      setBoxSize(st.openTab, boxFoldBtn.dataset.fbxFold, 'fold');
      return;
    }
    const gripKb = e.detail === 0 && e.target.closest('.fbx-grip');
    if (gripKb && st.openTab) {
      const gbx = gripKb.closest('.fbx');
      if (gbx) openBoxMenu(gripKb, st.openTab, gbx.dataset.fbxId, true);
      return;
    }
    const boxMenuBtn = e.target.closest('[data-fbx-menu]');
    if (boxMenuBtn && st.openTab) {
      openBoxMenu(boxMenuBtn, st.openTab, boxMenuBtn.dataset.fbxMenu, e.detail === 0);
      return;
    }
    const boxExpBtn = e.target.closest('[data-fbx-explode]');
    if (boxExpBtn) {
      const bx = boxExpBtn.closest('.fbx');
      if (bx && bx._fbxOverflow && bx._fbxOverflow.length) {
        openMore(boxExpBtn, bx._fbxOverflow, bx.dataset.fbxTitle || 'Altro', 'box', bx.dataset.fbxId);
      }
      return;
    }
    const boxMoreBtn = e.target.closest('[data-fbx-more]');
    if (boxMoreBtn) {
      const bx = boxMoreBtn.closest('.fbx');
      if (bx && bx._fbxOverflow && bx._fbxOverflow.length) {
        openMore(boxMoreBtn, bx._fbxOverflow, bx.dataset.fbxTitle || 'Altro', 'box', bx.dataset.fbxId);
      }
      return;
    }
    const moreBtn = e.target.closest('[data-svb-more]');
    if (moreBtn) {
      openMore(moreBtn, fb.ribOverflow, 'Oltre il bordo', 'rib', null);
      return;
    }
    if (fb.morePop) closeMore();
    const pinBtn = e.target.closest('[data-svb-pin]');
    if (pinBtn) { togglePin(pinBtn.dataset.svbPin); return; }

    const arrBtn = e.target.closest('[data-fb-arrow]');
    if (arrBtn) {
      const it = (rib._fbItems || []).find((x) => x.id === arrBtn.dataset.fbArrow);
      if (!it) return;
      if (it.disabled) { if (it.disabledReason) toast(`${esc(it.fullLabel || it.label)}: ${esc(it.disabledReason)}.`); return; }
      if (it.arrow) it.arrow(arrBtn, e);
      return;
    }
    const pickBtn = e.target.closest('[data-svb-pick]');
    if (pickBtn) {
      const it = (rib._fbItems || []).find((x) => x.id === pickBtn.dataset.svbPick);
      if (!it) return;
      if (it.disabled) { if (it.disabledReason) toast(`${esc(it.fullLabel || it.label)}: ${esc(it.disabledReason)}.`); return; }
      recordRecent(it.id);
      const ranPop = !!it.opensPop;
      if (it.run) it.run(pickBtn, e);
      fbRefreshKind(fb.key);
      if (adapter.onAfterRun) adapter.onAfterRun();
      if (!st.pinned && !ranPop) {
        if (!reduced()) {
          clearTimeout(fb._pickCloseT);
          fb._pickCloseT = setTimeout(() => { fb._pickCloseT = null; if (!getSt().pinned) closeRib(); }, 85);
        } else closeRib();
      }
    }
  });

  rib.addEventListener('contextmenu', (e) => {
    const hd = e.target.closest('.fbx-h, .v64-folder, .fbx-cap');
    if (hd && getSt().openTab) {
      const bx = hd.closest('.fbx');
      if (bx) { e.preventDefault(); e.stopPropagation(); openBoxMenu(hd, getSt().openTab, bx.dataset.fbxId, false); return; }
    }
    const itemEl = e.target.closest('[data-svb-drag]');
    if (!itemEl || !getSt().openTab) return;
    e.preventDefault();
    e.stopPropagation();
    itemContextMenu(itemEl, getSt().openTab, itemEl.dataset.fbxBox, itemEl.dataset.svbDrag, itemEl.dataset.svbZone);
  });

  /* ——— eventi sulla barra preferiti ——— */
  if (dock) {
    dock.addEventListener('dragstart', (e) => e.preventDefault());
    dock.addEventListener('pointerdown', (e) => { maybeStartItemDrag(e, 'fav'); });
    dock.addEventListener('click', (e) => {
      if (fbDragSuppress()) return;
      const stB = e.target.closest('[data-fb7-dock-style]');
      if (stB && !stB.disabled) {
        e.stopPropagation();
        if (fb._dockStyleSpec && fb._dockStyleSpec.run) fb._dockStyleSpec.run(stB, e);
        return;
      }
      const addB = e.target.closest('[data-fav="cust"]');
      if (addB) { e.stopPropagation(); openLibrary(false, true); return; }
      const fbBtn = e.target.closest('[data-fav-id]');
      if (!fbBtn) return;
      e.stopPropagation();
      const it = adapter.resolve(fbBtn.dataset.favId, 17);
      if (!it) return;
      if (it.disabled) { if (it.disabledReason) toast(`${esc(it.fullLabel || it.label)}: ${esc(it.disabledReason)}.`); return; }
      recordRecent(it.id);
      if (it.run) it.run(fbBtn, e);
      else if (it.arrow) it.arrow(fbBtn, e);
      fbRefreshKind(fb.key);
      if (adapter.onAfterRun) adapter.onAfterRun();
    });
    dock.addEventListener('contextmenu', (e) => {
      const fbBtn = e.target.closest('[data-fav-i]');
      if (!fbBtn) return;
      e.preventDefault();
      e.stopPropagation();
      const idx = Number(fbBtn.dataset.favI);
      const st = getSt();
      openMenu(fbBtn, () => [
        { t: 'Sposta a sinistra', i: 'arrow-left', off: idx === 0, run: () => moveFavIndex(idx, idx - 1) },
        { t: 'Sposta a destra', i: 'arrow-right', off: idx >= st.items.length - 1, run: () => moveFavIndex(idx, idx + 2) },
        '-',
        { t: 'Personalizza barra e preferiti…', i: 'settings', run: () => openLibrary(false, true) },
        { t: 'Togli dai preferiti', i: 'trash', danger: true, run: () => removeFavAt(idx) },
      ], { label: 'Strumento preferito' });
    });
  }

  /* ——— chiusura automatica al clic fuori e con Esc su window ——— */
  const onDocDown = (e) => {
    if (!el.isConnected) { removeEventListener('pointerdown', onDocDown, true); return; }
    if (FB_DRAG || FB_BOX_DRAG) return;
    if (e.target.closest('.of-pop, .pdk-pop, .context-menu, .icon-pick')) return;
    if (fb.morePop && !fb.morePop.contains(e.target) && !e.target.closest('[data-svb-more], [data-fbx-more], [data-fbx-explode]') && !rib.contains(e.target)) closeMore();
    if (!getSt().pinned && !rib.hidden && !rib.contains(e.target) && !catsEl.contains(e.target) && !libEl.contains(e.target) && !(fb.morePop && fb.morePop.contains(e.target))) {
      closeRib();
    }
  };
  addEventListener('pointerdown', onDocDown, true);

  const onEsc = (e) => {
    if (!el.isConnected) { window.removeEventListener('keydown', onEsc, true); return; }
    if (e.key !== 'Escape') return;
    if (FB_DRAG && FB_DRAG.active) return;
    if (FB_BOX_DRAG) return;
    if (ofPopNow || (fb._popHost && fb._popHost.pop) || (typeof pickEl !== 'undefined' && pickEl) || (typeof menuEl !== 'undefined' && menuEl) || document.querySelector('.context-menu') || (e.target && e.target.closest && e.target.closest('.context-menu'))) return;
    if (fb.morePop) { e.preventDefault(); e.stopPropagation(); closeMore(); }
    else if (fb.libOpen) {
      e.preventDefault(); e.stopPropagation();
      if (fb._libQuery) {
        fb._libQuery = '';
        const inp = $('[data-fb7-q]', libEl);
        if (inp) inp.value = '';
        paintLibrary();
      } else {
        closeLibrary();
      }
    } else if (fb.customizing) { e.preventDefault(); e.stopPropagation(); setCustomizing(false); }
    else if (!getSt().pinned && !rib.hidden) { e.preventDefault(); e.stopPropagation(); closeRib(); }
  };
  window.addEventListener('keydown', onEsc, true);

  const fbRo = new ResizeObserver(() => {
    stopRibMorph();
    fitBar();
    placeThumb(false);
    layoutRib(true);
    if (!rib.hidden) placeRib(fb.ribAnchor);
    if (fb.libOpen) { updateLibTop(); syncLibrarySegPill(); }
  });
  fbRo.observe(el);
  if (stage && stage !== el) fbRo.observe(stage);
  const dxBandsEl = $('.dx-bands', el);
  if (dxBandsEl) fbRo.observe(dxBandsEl);

  Object.assign(fb, {
    getAllTabs, findTab: findTabObj, sync, openRib, closeRib, closeMore, openCust, closeCust,
    openLibrary, closeLibrary, paintLibrary, syncLibraryInPlace, setCustomizing, popUndo, locateOnBar,
    placeRib, updateRibEnd, layoutRib, stopRibMorph,
    setPinned, setFavOn, setFavLabels, setRibLabels, togglePin, insertFavAt, removeFavAt, moveFavIndex,
    setBoxWidth, setBoxSize, setBoxView, bringBoxIntoView, stepBox, addBoxToTab, removeBoxFromTab, moveBoxToTab,
    newTab, deleteTab, moveTab, editTab, moveItemInTab, moveItemAcrossTabs, resetTabs, resetAll,
  });
  return fb;
}

/* ——— creazione di una barra preferiti indipendente per DOCX e XLSX ——— */
function fbMakeOfficeDock(hostEl, stageEl, scrollEl) {
  const dock = document.createElement('div');
  dock.className = 'pdk fb-dock';
  dock.dataset.side = PDF_HAND.side;
  dock.dataset.favbar = 'on';
  dock.setAttribute('role', 'toolbar');
  dock.setAttribute('aria-label', 'Barra preferiti');
  dock.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta barra preferiti" aria-haspopup="dialog" data-tip="Sposta barra preferiti"></button>`;
  stageEl.append(dock);

  const popHost = { el: hostEl, stage: stageEl, scroll: scrollEl || stageEl, dock, pop: null, popBy: null, dragged: false };
  dock.addEventListener('pointerdown', (e) => pdkGrip(popHost, e));
  dock.addEventListener('click', (e) => {
    const grip = e.target.closest('.pdk-grip');
    if (!grip) return;
    e.stopPropagation();
    if (popHost.dragged) { popHost.dragged = false; return; }
    pdkPop(popHost, grip, 'side', e.detail === 0);
  });
  hostEl.addEventListener('pointerdown', (e) => {
    if (popHost.pop && !popHost.pop.contains(e.target) && !dock.contains(e.target)) pdkPopOff(popHost);
  }, true);
  return { dock, popHost };
}

/* ——— 1. ADATTATORE SVG (Completo e Semplice, unificato nel motore v60!) ——— */
function fbAttachSvg(v) {
  if (!v || v._fb) return v && v._fb;

  const svgModulesFull = () => [
    { id: 'select', title: 'Selezione', shortTitle: 'Selezione', icon: 'cursor', defaultView: 'tiles', defaultItems: ['tool:selection', 'tool:directSelection', 'tool:groupSelection', 'tool:lasso', 'tool:magicWand'] },
    { id: 'draw', title: 'Disegno', shortTitle: 'Disegno', icon: 'nib', defaultView: 'tiles', defaultItems: ['tool:pen', 'tool:smart_pen', 'tool:curvature', 'tool:pencil', 'tool:paintbrush'] },
    { id: 'path-pts', title: 'Punti e tracciati', shortTitle: 'Punti', icon: 'pencil', defaultView: 'rows', defaultItems: ['tool:addAnchor', 'tool:deleteAnchor', 'tool:anchorPoint', 'tool:corner_tool', 'tool:slide_anchor', 'tool:extend_path', 'tool:ink', 'tool:blobBrush', 'tool:smooth', 'tool:join', 'tool:shared_edge'] },
    { id: 'select-act', title: 'Scelta e modifica', shortTitle: 'Modifica', icon: 'bolt', defaultView: 'rows', defaultItems: ['act:undo', 'act:redo', 'cmd:select.all', 'cmd:select.inverse', 'cmd:select.same.appearance', 'cmd:edit.duplicate', 'cmd:edit.clear', 'cmd:object.unlockAll'] },
    { id: 'shapes', title: 'Forme base', shortTitle: 'Forme', icon: 'shapes', defaultView: 'tiles', defaultItems: ['tool:rectangle', 'tool:roundedRectangle', 'tool:ellipse', 'tool:polygon', 'tool:star', 'tool:lineSegment'] },
    { id: 'shapes-ext', title: 'Curve e dinamiche', shortTitle: 'Curve', icon: 'wave', defaultView: 'rows', defaultItems: ['tool:arc', 'tool:spiral', 'tool:rectangularGrid', 'tool:polarGrid', 'tool:parametric_shape', 'tool:shaper', 'tool:flare'] },
    { id: 'cut', title: 'Taglio e gomma', shortTitle: 'Taglio', icon: 'eraser', defaultView: 'rows', defaultItems: ['tool:eraser', 'tool:pathEraser', 'tool:scissors', 'tool:knife', 'tool:lineCut', 'tool:anchor_eraser', 'tool:rectCut', 'tool:mirrorCut'] },
    { id: 'xform', title: 'Trasforma', shortTitle: 'Trasforma', icon: 'svx-rot', defaultView: 'tiles', defaultItems: ['tool:rotate', 'tool:reflect', 'tool:scale', 'tool:freeTransform'] },
    { id: 'arrange', title: 'Organizza e allinea', shortTitle: 'Organizza', icon: 'layers', defaultView: 'rows', defaultItems: ['cmd:object.group', 'cmd:object.ungroup', 'cmd:object.arrange.bringToFront', 'cmd:object.arrange.sendToBack', 'cmd:align.horizontalCenter', 'cmd:align.verticalCenter', 'cmd:object.lock', 'cmd:object.hide', 'cmd:object.rotate'] },
    { id: 'deform', title: 'Deforma e costruisci', shortTitle: 'Deforma', icon: 'bolt', defaultView: 'rows', defaultItems: ['tool:shear', 'tool:reshape', 'tool:puppetWarp', 'tool:width', 'tool:warp', 'tool:twirl', 'tool:pucker', 'tool:bloat', 'tool:scallop', 'tool:crystallize', 'tool:wrinkle', 'tool:shapeBuilder', 'tool:livePaintBucket', 'tool:livePaintSelection', 'tool:blend'] },
    { id: 'type', title: 'Testo', shortTitle: 'Testo', icon: 'text', defaultView: 'tiles', defaultItems: ['tool:type', 'tool:areaType', 'tool:typeOnPath', 'tool:touchType'] },
    { id: 'type-v', title: 'Testo verticale', shortTitle: 'Testo vert.', icon: 'text', defaultView: 'rows', defaultItems: ['tool:verticalType', 'tool:verticalAreaType', 'tool:verticalTypeOnPath'] },
    { id: 'view', title: 'Naviga e colore', shortTitle: 'Vista', icon: 'hand', defaultView: 'tiles', defaultItems: ['tool:hand', 'tool:zoom', 'tool:gradient', 'tool:eyedropper', 'act:fs'] },
    { id: 'aids', title: 'Aiuti e misura', shortTitle: 'Aiuti', icon: 'gridlines', defaultView: 'rows', defaultItems: ['tog:grid', 'tog:snap', 'tog:guides', 'tog:outline', 'tool:mesh', 'tool:measure', 'tool:rotateView', 'tool:printTiling'] },
  ];

  const svgModulesSimple = () => [
    { id: 's-select', title: 'Selezione', shortTitle: 'Selezione', icon: 'cursor', defaultView: 'tiles', defaultItems: ['tool:select', 'tool:hand'] },
    { id: 's-shapes', title: 'Forme', shortTitle: 'Forme', icon: 'shapes', defaultView: 'tiles', defaultItems: ['tool:rect', 'tool:rrect', 'tool:ellipse', 'tool:poly', 'tool:star'] },
    { id: 's-draw', title: 'Linee e tratto', shortTitle: 'Linee', icon: 'nib', defaultView: 'rows', defaultItems: ['tool:line', 'tool:arrow', 'tool:pen', 'tool:mark', 'tool:eraser'] },
    { id: 's-type', title: 'Testo e colore', shortTitle: 'Testo', icon: 'text', defaultView: 'tiles', defaultItems: ['tool:text', 'tool:drop', 'act:fs'] },
    { id: 's-act', title: 'Azioni e aiuti', shortTitle: 'Azioni', icon: 'gridlines', defaultView: 'rows', defaultItems: ['act:undo', 'act:redo', 'cmd:select.all', 'cmd:edit.duplicate', 'cmd:edit.clear', 'tog:grid', 'tog:guides'] },
  ];

  const SVG_SHORT = {
    'tool:selection': 'Scegli', 'tool:directSelection': 'Punti', 'tool:groupSelection': 'Gruppo', 'tool:lasso': 'Lazo', 'tool:magicWand': 'Bacchetta',
    'tool:pen': 'Penna', 'tool:smart_pen': 'Smart', 'tool:curvature': 'Curve', 'tool:pencil': 'Matita', 'tool:paintbrush': 'Pennello',
    'tool:addAnchor': '+ Punto', 'tool:deleteAnchor': '− Punto', 'tool:anchorPoint': 'Ancora', 'tool:corner_tool': 'Angoli',
    'tool:slide_anchor': 'Scorri punto', 'tool:extend_path': 'Estendi', 'tool:ink': 'Inchiostro', 'tool:blobBrush': 'Blob',
    'tool:smooth': 'Smussa', 'tool:join': 'Unisci', 'tool:shared_edge': 'Bordo cond.',
    'tool:rectangle': 'Rett.', 'tool:roundedRectangle': 'Arrot.', 'tool:ellipse': 'Ellisse', 'tool:polygon': 'Polig.', 'tool:star': 'Stella', 'tool:lineSegment': 'Linea',
    'tool:arc': 'Arco', 'tool:spiral': 'Spirale', 'tool:rectangularGrid': 'Griglia rett.', 'tool:polarGrid': 'Griglia polare',
    'tool:parametric_shape': 'Parametrica', 'tool:shaper': 'Sagomatore', 'tool:flare': 'Riflesso',
    'tool:eraser': 'Gomma', 'tool:pathEraser': 'Tracciato', 'tool:scissors': 'Forbici', 'tool:knife': 'Coltello', 'tool:lineCut': 'Taglio',
    'tool:anchor_eraser': 'Canc. punti', 'tool:rectCut': 'Taglio rett.', 'tool:mirrorCut': 'Specchio',
    'tool:rotate': 'Ruota', 'tool:reflect': 'Rifletti', 'tool:scale': 'Scala', 'tool:freeTransform': 'Libera',
    'tool:shear': 'Inclina', 'tool:reshape': 'Rimodella', 'tool:puppetWarp': 'Marionetta', 'tool:width': 'Spessore',
    'tool:shapeBuilder': 'Unisci forme', 'tool:livePaintBucket': 'Secchiello', 'tool:livePaintSelection': 'Sel. colore', 'tool:blend': 'Fusione',
    'tool:type': 'Testo', 'tool:areaType': 'Area', 'tool:typeOnPath': 'Tracciato', 'tool:touchType': 'Ritocco',
    'tool:verticalType': 'Testo vert.', 'tool:verticalAreaType': 'Area vert.', 'tool:verticalTypeOnPath': 'Tracciato v.',
    'tool:hand': 'Mano', 'tool:zoom': 'Zoom', 'tool:gradient': 'Sfuma', 'tool:eyedropper': 'Gocce',
    'tool:mesh': 'Maglia', 'tool:measure': 'Misura', 'tool:rotateView': 'Ruota vista', 'tool:printTiling': 'Stampa',
    'cmd:select.all': 'Selez. tutto', 'cmd:select.inverse': 'Inverti', 'cmd:select.same.appearance': 'Uguali',
    'cmd:object.arrange.bringToFront': 'In cima', 'cmd:object.arrange.sendToBack': 'In fondo',
    'cmd:align.horizontalCenter': 'Centra O', 'cmd:align.verticalCenter': 'Centra V',
    'tool:select': 'Scegli', 'tool:rect': 'Rett.', 'tool:rrect': 'Arrot.', 'tool:poly': 'Polig.', 'tool:line': 'Linea', 'tool:arrow': 'Freccia', 'tool:mark': 'Evidenzia', 'tool:text': 'Testo', 'tool:drop': 'Gocce',
  };

  const fb = fubBarraMount({
    v61: true,
    key: 'svg',
    favKey: 'svg',
    groupKey: 'svg',
    subKey: () => (svzFull() ? 'full' : 'simple'),
    el: v.el,
    bar: v.bar,
    ribAfter: v.bar,
    dock: v.dock,
    stage: v.stage,
    popHost: v,
    defaults: SVB_DEFAULTS,
    normId: svbNormId,
    custTabs: [['all', 'Tutti'], ['tool', 'Strumenti'], ['act', 'Comandi'], ['view', 'Vista'], ['hist', 'Barra']],
    active: () => v.mode === 'modifica',
    modules: () => (svzFull() ? svgModulesFull() : svgModulesSimple()),
    defaultTabs: () => (svzFull()
      ? [
        { id: 'draw', name: 'Disegna', icon: 'nib', boxes: [{ id: 'select', w: 'fit', view: 'tiles' }, { id: 'draw', w: 'fit', view: 'tiles' }, { id: 'path-pts', w: 'fit', view: 'rows' }, { id: 'select-act', w: 'fit', view: 'rows' }] },
        { id: 'shapes', name: 'Forme e taglio', icon: 'shapes', boxes: [{ id: 'shapes', w: 'fit', view: 'tiles' }, { id: 'shapes-ext', w: 'fit', view: 'rows' }, { id: 'cut', w: 'fit', view: 'rows' }] },
        { id: 'xform', name: 'Trasforma', icon: 'svx-rot', boxes: [{ id: 'xform', w: 'fit', view: 'tiles' }, { id: 'arrange', w: 'fit', view: 'rows' }, { id: 'deform', w: 'fit', view: 'rows' }] },
        { id: 'typeview', name: 'Testo e vista', icon: 'text', boxes: [{ id: 'type', w: 'fit', view: 'tiles' }, { id: 'view', w: 'fit', view: 'tiles' }, { id: 'aids', w: 'fit', view: 'rows' }, { id: 'type-v', w: 'fit', view: 'rows' }] },
      ]
      : [
        { id: 's-draw', name: 'Disegna', icon: 'shapes', boxes: [{ id: 's-select', w: 'fit', view: 'tiles' }, { id: 's-shapes', w: 'fit', view: 'tiles' }, { id: 's-draw', w: 'fit', view: 'rows' }] },
        { id: 's-more', name: 'Testo e aiuti', icon: 'text', boxes: [{ id: 's-type', w: 'fit', view: 'tiles' }, { id: 's-act', w: 'fit', view: 'rows' }] },
      ]),
    resolve: (id, size) => {
      const it = svbResolve(v, id, size);
      if (!it) return null;
      if (SVG_SHORT[it.id]) it.short = SVG_SHORT[it.id];
      return it;
    },
    catalog: () => svbCatalog(v),
    utilHtml: () => {
      const full = svzFull();
      return {
        html: `<button type="button" class="gb" data-fb-u="search" aria-haspopup="dialog" aria-label="Cerca strumento o comando" data-tip="Cerca strumento o comando|Ctrl /">${ic('search', 15)}</button>`
          + (full ? `<button type="button" class="gb" data-fb-u="menu" aria-haspopup="menu" aria-label="Menu del disegno" data-tip="Menu del disegno">${ic('menu', 15)}</button>` : ''),
      };
    },
    dockStyle: () => {
      const full = svzFull(), st = SVG_HAND.style, dead = !!v.d.err || !v.d.good;
      const c1 = st.fill === 'vuoto' ? 'transparent' : svkInk(st.f || st.c, v);
      const c2 = st.sn ? 'transparent' : svkInk(st.c, v);
      const pairHtml = full
        ? `<span class="fb7-sw-box"><i class="svz-fs-f"${st.fill === 'vuoto' ? ' data-none=""' : ''}></i><i class="svz-fs-s"${st.sn ? ' data-none=""' : ''}></i></span>`
        : `<i class="svb-fs-dot"></i>`;
      const fallbackHtml = full
        ? `<i class="svz-fs-f"${st.fill === 'vuoto' ? ' data-none=""' : ''}></i><i class="svz-fs-s"${st.sn ? ' data-none=""' : ''}></i>`
        : `<i class="svb-fs-dot"></i>`;
      return {
        swatchKind: full ? 'pair' : 'dot',
        html: pairHtml,
        fallbackHtml,
        fallbackCls: 'svb-fs',
        vars: { '--c1': c1, '--c2': c2 },
        label: 'Riempimento e contorno',
        shortLabel: 'Colori',
        tip: 'Riempimento e contorno|di ciò che disegni',
        disabled: dead,
        run: (btn) => svzColorPop(v, btn, svzFull()),
      };
    },
    onUtil: (k, btn) => {
      if (k === 'search') svzSearch(v, btn);
      else if (k === 'menu') svzMenu(v, btn);
    },
    onLayoutChange: () => {
      if (v.zm === 'fit' && typeof svvSized === 'function') svvSized(v);
      if (typeof svzOptsPlace === 'function') svzOptsPlace(v);
    },
    onAfterSync: () => {
      if (typeof svbBandWhat === 'function') svbBandWhat(v);
      if (typeof svzOptsPlace === 'function') requestAnimationFrame(() => svzOptsPlace(v));
    },
  });
  v._fb = fb;
  v._svbWired = true;
  return fb;
}

/* ——— 2. ADATTATORE DOCX E XLSX (schede accorpate di serie + riquadri ridimensionabili + controlli ricchi) ——— */
const FB_OFFICE_SHORT = {
  b: 'Grassetto', i: 'Corsivo', u: 'Sottol.', s: 'Barrato', ink: 'Colore', hl: 'Evidenzia', fill: 'Sfondo',
  bord: 'Bordi', style: 'Stile', font: 'Carattere', size: 'Misura', fmt: 'Formato', cur: 'Valuta', pct: 'Percent.',
  'dec+': '+ Decimali', 'dec-': '− Decimali', clear: 'Pulisci', ul: 'Puntato', ol: 'Numerato',
  'al-l': 'Sinistra', 'al-c': 'Centra', 'al-r': 'Destra', 'al-j': 'Giustifica', 'va-t': 'In alto', 'va-m': 'Centro vert.', 'va-b': 'In basso',
  'ind-': 'Rientro −', 'ind+': 'Rientro +', ls: 'Interlinea', sum: 'Somma', 'f-sum': 'Somma', sortf: 'Ordina',
  cond: 'Condiz.', tstyle: 'Tabella', 'i-table': 'Tabella', 'i-fn': 'Funzione', 'i-chk': 'Casella', 'i-sym': 'Simbolo', 'i-cm': 'Commento',
  'f-fn': 'Funzione', 'f-show': 'Formule', 'f-calc': 'Calcola', 'd-az': 'A → Z', 'd-za': 'Z → A', 'd-filter': 'Filtro', 'd-clear': 'Pulisci', 'd-dup': 'Duplicati',
  'r-new': 'Commento', 'r-del': 'Elimina', 'r-prev': 'Prec.', 'r-next': 'Succ.',
  'v-freeze': 'Blocca', 'v-grid': 'Griglia', 'v-heads': 'Intestaz.', 'v-zsel': 'Zoom sel.',
  't-head': 'Intestaz.', 't-total': 'Totale', 't-band': 'Alternate', 't-style': 'Stili', 't-dup': 'Duplicati', 't-drop': 'Intervallo',
  marg: 'Margini', orient: 'Orienta', paper: 'Foglio', head: 'Intestaz.', foot: 'Piè pag.', pnum: 'Numero',
  track: 'Registra', 'rv-a': 'Accetta', 'rv-r': 'Rifiuta', 'rv-p': 'Prec.', 'rv-n': 'Succ.', 'rv-all': 'Tutte', cm: 'Commento',
  'k-play': 'Riproduci', 'k-shape': 'In forma', 'k-auto': 'Forma auto', 'k-hide': 'Nascondi',
};

function fbAttachOffice(kind, host, barObj, spec) {
  const { dock, popHost } = fbMakeOfficeDock(host.el, host.body, host.scroll);

  const cmdMap = new Map();
  const cmdGroup = new Map();
  for (const c of (spec.left || [])) { if (c && c !== '|') { cmdMap.set(c.id, c); cmdGroup.set(c.id, 'hist'); } }
  for (const s of (spec.sections || [])) {
    const grp = s.id === 'home' ? 'fmt' : s.id === 'draw' ? 'tool' : 'act';
    for (const c of (s.items || [])) { if (c && c !== '|') { cmdMap.set(c.id, c); cmdGroup.set(c.id, grp); } }
  }

  const resolveOfficeCmd = (id, iconSize = 16) => {
    const curSt = spec.state ? spec.state() : {};
    if (kind === 'docx' && id.startsWith('dxk:')) {
      const k = host.k;
      const dead = !!host.broken || !!host.ro || host.mode === 'lettura';
      const why = host.broken ? DX_BROKEN_OFF : host.ro ? 'il file si legge soltanto' : '';
      const sub = id.slice(4);
      if (sub === 'style') {
        const g = pdkGroup(host.tool), stg = g && PDF_HAND.style[g], col = stg && (g === 'hi' ? stg.c : k.tint(stg.c));
        return {
          id, group: 'tool', label: 'Colore e tratto', short: 'Tratto', fullLabel: 'Penna, colore e spessore',
          key: '', customHtml: pdkDot(g, stg, col), icon: ic('drop', iconSize),
          on: false, disabled: dead || !g, disabledReason: !g ? 'scegli prima Penna o Evidenziatore' : why,
          isAction: true, opensPop: true,
          run: (b) => { if (k && g) pdkPop(k, b, 'style', false); },
        };
      }
      if (sub.startsWith('pk:')) {
        const pk = sub.slice(3), info = INK_PENS[pk];
        if (!info) return null;
        const shortPen = pk === 'stilo' ? 'Stilo' : pk === 'calli' ? 'Calligr.' : info[0];
        return {
          id, group: 'tool', label: shortPen, short: shortPen,
          fullLabel: `Penna: ${info[0]}`, key: '', icon: ic(info[1], iconSize),
          on: host.tool === 'pen' && INK_HAND.pen === pk, disabled: dead, disabledReason: why, isAction: true,
          run: () => { INK_HAND.pen = pk; if (k) dxkTool(k, 'pen', false); pdkAll(); },
        };
      }
      const T = DXK_TOOLS.find((t) => t[0] === sub);
      if (!T) return null;
      const hasTrace = sub === 'pen' || sub === 'hi';
      const col = sub === 'pen' ? k.tint(PDF_HAND.style.pen.c) : sub === 'hi' ? PDF_HAND.style.hi.c : '';
      const fullLabel = sub === 'pen' ? pdkPenName('pen', PDK_TOOLS.pen) : T[2];
      const icoName = sub === 'pen' ? pdkPenIcon('pen', PDK_TOOLS.pen) : T[1];
      const activeNow = (host.tool || 'select') === sub;
      return {
        id, group: 'tool', label: sub === 'eraser' ? 'Gomma' : sub === 'hi' ? 'Evidenzia' : T[2],
        short: sub === 'eraser' ? 'Gomma' : sub === 'hi' ? 'Evidenzia' : T[2],
        fullLabel, key: T[3], icon: (hasTrace ? pdkTrace(sub, col) : '') + ic(icoName, iconSize),
        on: activeNow, disabled: dead, disabledReason: why, isAction: false,
        opensPop: activeNow && hasTrace,
        run: (b) => {
          if (!k) return;
          if (host.tool === sub && hasTrace) { pdkPop(k, b, 'style', false); return; }
          dxkTool(k, sub, false);
        },
      };
    }

    const c = cmdMap.get(id);
    if (!c) return null;
    if (c.when && !c.when(curSt)) return null;
    const why = c.off ? c.off(curSt) : false;
    const icoName = c.fig ? c.fig(curSt) : c.icon;
    const colVal = c.color ? c.color(curSt) : undefined;
    const valStr = c.val ? c.val(curSt) : undefined;
    const opensPop = !!(c.menu || c.open || c.val);
    return {
      id: c.id,
      group: cmdGroup.get(c.id) || 'act',
      label: c.text || c.name,
      short: FB_OFFICE_SHORT[c.id] || c.text || c.name,
      fullLabel: c.name,
      key: c.key || '',
      icon: icoName ? ic(icoName, iconSize) : '',
      glyph: c.glyph || '',
      gcls: c.gcls || '',
      hasColor: !!c.color,
      color: colVal || '',
      val: valStr,
      hasMenu: !!(c.menu || (c.open && !c.val)),
      arrow: c.arrow ? (b) => c.arrow(b) : null,
      arrowTip: c.arrowTip || (c.color ? 'Scegli il colore' : 'Altre scelte'),
      on: c.on ? !!c.on(curSt) : false,
      disabled: !!why,
      disabledReason: typeof why === 'string' ? why : '',
      isAction: !c.on,
      opensPop,
      run: (b, e) => {
        /* in DOCX un comando di formattazione testo esce pulitamente dalla penna se attiva */
        if (kind === 'docx' && host.tool && host.k && !c.id.startsWith('k-')) dxTool(host, null);
        if (c.menu) { openMenu(b, () => c.menu(spec.state ? spec.state() : {}), { label: c.name, keyboard: e && e.detail === 0 }); return; }
        if (c.open) { c.open(b, e); return; }
        if (c.run) c.run(b, e);
      },
    };
  };

  const xlFormulaCats = () => {
    const fs = (spec.sections || []).find((s) => s.id === 'formulas');
    return fs ? fs.items.filter((c) => c && c !== '|' && c.id && c.id.startsWith('f-c')).map((c) => c.id) : [];
  };

  /* moduli contestuali (Tabella, Oggetto) */
  const ctxSections = () => {
    const curSt = spec.state ? spec.state() : {};
    return (spec.sections || []).filter((s) => s.ctx && (!s.when || s.when(curSt)));
  };

  const buildModules = () => {
    const base = kind === 'docx'
      ? [
        { id: 'carattere', title: 'Carattere', icon: 'o-home', defaultView: 'tiles', defaultItems: ['b', 'i', 'u', 'ink', 'hl', 'style'] },
        { id: 'testo', title: 'Testo e misura', icon: 'text', defaultView: 'rows', defaultItems: ['font', 'size', 's', 'sub', 'sup', 'clear'] },
        { id: 'paragrafo', title: 'Paragrafo', icon: 'al-left', defaultView: 'rows', defaultItems: ['ul', 'ol', 'al-l', 'al-c', 'al-r', 'al-j', 'ind-', 'ind+', 'ls'] },
        { id: 'cronologia', title: 'Cronologia', icon: 'undo', defaultView: 'rows', defaultItems: ['undo', 'redo'] },
        { id: 'inserisci', title: 'Inserisci', icon: 'o-insert', defaultView: 'tiles', defaultItems: ['table', 'img', 'draw', 'shape', 'link'] },
        { id: 'blocchi', title: 'Blocchi e struttura', icon: 'box', defaultView: 'rows', defaultItems: ['box', 'eq', 'fn', 'en', 'pb', 'toc', 'pfield'] },
        { id: 'pagina', title: 'Pagina e margini', icon: 'o-layout', defaultView: 'rows', defaultItems: ['marg', 'orient', 'paper', 'head', 'foot', 'pnum'] },
        { id: 'inchiostro', title: 'Inchiostro', icon: 'nib', defaultView: 'tiles', defaultItems: ['dxk:select', 'dxk:pen', 'dxk:hi', 'dxk:eraser', 'dxk:lasso'] },
        { id: 'penne', title: 'Penna e stile', icon: 'pen-biro', defaultView: 'rows', defaultItems: ['dxk:pk:biro', 'dxk:pk:stilo', 'dxk:pk:pennarello', 'dxk:pk:matita', 'dxk:pk:pennello', 'dxk:style'] },
        { id: 'segni', title: 'Segni sul foglio', icon: 'replay', defaultView: 'rows', defaultItems: ['k-play', 'k-shape', 'k-auto', 'k-hide'] },
        { id: 'revisioni', title: 'Revisioni', icon: 'o-review', defaultView: 'rows', defaultItems: ['track', 'rv-a', 'rv-r', 'cm', 'rv-p', 'rv-n', 'rv-all'] },
      ]
      : [
        { id: 'carattere', title: 'Carattere e colore', icon: 'o-home', defaultView: 'tiles', defaultItems: ['b', 'i', 'u', 'ink', 'fill', 'bord'] },
        { id: 'numero', title: 'Numero', icon: 'currency', defaultView: 'rows', defaultItems: ['fmt', 'cur', 'pct', 'dec+', 'dec-', 's'] },
        { id: 'allinea', title: 'Allineamento', icon: 'al-left', defaultView: 'rows', defaultItems: ['al-l', 'al-c', 'al-r', 'va-t', 'va-m', 'va-b', 'wrap'] },
        { id: 'foglio', title: 'Foglio e dati', icon: 'table', defaultView: 'rows', defaultItems: ['sum', 'sortf', 'cond', 'tstyle', 'ins', 'del', 'cells', 'clear', 'paint', 'undo', 'redo'] },
        { id: 'calcoli', title: 'Calcoli', icon: 'fx', defaultView: 'tiles', defaultItems: ['f-fn', 'f-sum', 'f-show', 'f-calc'] },
        { id: 'dati', title: 'Ordina e filtra', icon: 'o-data', defaultView: 'rows', defaultItems: ['d-az', 'd-za', 'd-filter', 'd-clear', 'd-dup'] },
        { id: 'funzioni', title: 'Categorie funzioni', icon: 'fx', defaultView: 'rows', defaultItems: xlFormulaCats() },
        { id: 'inserisci', title: 'Inserisci', icon: 'o-insert', defaultView: 'tiles', defaultItems: ['i-table', 'i-fn', 'i-chk', 'i-sym', 'i-cm'] },
        { id: 'commenti', title: 'Commenti', icon: 'o-review', defaultView: 'rows', defaultItems: ['r-new', 'r-del', 'r-prev', 'r-next'] },
        { id: 'vista', title: 'Vista foglio', icon: 'eye', defaultView: 'rows', defaultItems: ['v-freeze', 'v-grid', 'v-heads', 'v-zsel'] },
      ];

    for (const s of ctxSections()) {
      const ids = s.items.filter((c) => c && c !== '|').map((c) => c.id);
      base.push({ id: `ctx-${s.id}`, title: s.name, icon: s.icon || 'table', defaultView: 'tiles', defaultItems: ids });
    }
    return base;
  };

  const defaultTabs = () => (kind === 'docx'
    ? [
      { id: 'home', name: 'Scrittura', icon: 'o-home', boxes: [{ id: 'carattere', w: 'fit', view: 'tiles' }, { id: 'testo', w: 'fit', view: 'rows' }, { id: 'paragrafo', w: 'fit', view: 'rows' }, { id: 'cronologia', w: 'fit', view: 'rows' }] },
      { id: 'insert', name: 'Inserisci e pagina', icon: 'o-insert', boxes: [{ id: 'inserisci', w: 'fit', view: 'tiles' }, { id: 'blocchi', w: 'fit', view: 'rows' }, { id: 'pagina', w: 'fit', view: 'rows' }] },
      { id: 'draw', name: 'Disegna e revisione', icon: 'nib', boxes: [{ id: 'inchiostro', w: 'fit', view: 'tiles' }, { id: 'penne', w: 'fit', view: 'rows' }, { id: 'revisioni', w: 'fit', view: 'rows' }, { id: 'segni', w: 'fit', view: 'rows' }] },
    ]
    : [
      { id: 'home', name: 'Home', icon: 'o-home', boxes: [{ id: 'carattere', w: 'fit', view: 'tiles' }, { id: 'numero', w: 'fit', view: 'rows' }, { id: 'allinea', w: 'fit', view: 'rows' }, { id: 'foglio', w: 'fit', view: 'rows' }] },
      { id: 'formulas', name: 'Formule e dati', icon: 'fx', boxes: [{ id: 'calcoli', w: 'fit', view: 'tiles' }, { id: 'dati', w: 'fit', view: 'rows' }, { id: 'funzioni', w: 'fit', view: 'rows' }] },
      { id: 'insert', name: 'Inserisci e foglio', icon: 'o-insert', boxes: [{ id: 'inserisci', w: 'fit', view: 'tiles' }, { id: 'vista', w: 'fit', view: 'rows' }, { id: 'commenti', w: 'fit', view: 'rows' }] },
    ]);

  const defaults = kind === 'docx'
    ? ['undo', 'redo', 'sep', 'b', 'i', 'u', 'ink', 'hl', 'sep', 'ul', 'link', 'cm']
    : ['undo', 'redo', 'sep', 'b', 'i', 'ink', 'fill', 'bord', 'sep', 'cur', 'pct', 'sum', 'sortf'];

  const fb = fubBarraMount({
    key: kind,
    el: host.el,
    bar: barObj.el,
    ribAfter: barObj.el,
    dock,
    stage: host.body,
    popHost,
    defaults,
    keepFocus: true,
    custTabs: kind === 'docx'
      ? [['all', 'Tutti'], ['fmt', 'Carattere'], ['tool', 'Disegna'], ['act', 'Inserisci e altro'], ['hist', 'Cronologia']]
      : [['all', 'Tutti'], ['fmt', 'Home'], ['act', 'Formule e dati'], ['hist', 'Cronologia']],
    active: () => !host.broken && !barObj.el.hasAttribute('data-quiet'),
    modules: buildModules,
    defaultTabs,
    ctxTabs: () => ctxSections().map((s) => ({ id: s.id, name: s.name, icon: s.icon || 'table', boxes: [{ id: `ctx-${s.id}`, w: 'fit', view: 'tiles' }] })),
    resolve: resolveOfficeCmd,
    catalog: () => {
      const seen = new Set(), out = [];
      const add = (id) => { if (seen.has(id)) return; const it = resolveOfficeCmd(id, 15); if (it) { seen.add(id); out.push(it); } };
      for (const id of cmdMap.keys()) add(id);
      if (kind === 'docx') ['dxk:select', 'dxk:pen', 'dxk:hi', 'dxk:eraser', 'dxk:lasso', 'dxk:style', ...INK_KINDS.map((pk) => `dxk:pk:${pk}`)].forEach(add);
      return out;
    },
    onLayoutChange: () => {
      if (kind === 'docx' && typeof dxkRoom === 'function') dxkRoom(host);
      if (kind === 'xlsx' && typeof xlGeo === 'function' && host.on) { xlGeo(host); xlDraw(host); }
    },
    onAfterRun: () => {
      if (kind === 'docx' && typeof dxRead === 'function') dxRead(host);
      if (kind === 'xlsx' && typeof xlRead === 'function') xlRead(host);
    },
  });

  if (kind === 'docx' && host.k && host.k.dock) {
    host.k.dock.hidden = true;
    host.k._fbUnified = true;
  }

  const origSync = barObj.sync, origSay = barObj.say, origSetSection = barObj.setSection;
  barObj.sync = () => { origSync(); fb.sync(); };
  barObj.say = (html) => { origSay(html); fb.sync(); };
  barObj.setSection = (id, animate) => {
    origSetSection(id, animate);
    const mapId = kind === 'docx' && (id === 'layout' ? 'insert' : id === 'review' ? 'draw' : id)
      || kind === 'xlsx' && (id === 'data' ? 'formulas' : (id === 'review' || id === 'view') ? 'insert' : id)
      || id;
    const found = fb.findTab(mapId);
    if (found) {
      fb.st.lastTab = found.tab.id;
      if (fb.st.pinned || !fb.rib.hidden) fb.openRib(found.tab.id, $(`[data-svb-head="${found.tab.id}"]`, fb.catsEl), !!animate);
    }
    fb.sync();
  };
  barObj._fb = fb;
  host._fb = fb;
  fb.sync();
  return fb;
}

/* ——— 3. ADATTATORE PDF (attivo in Modifica; 2 schede accorpate piene di serie) ——— */
function fbAttachPdf(v) {
  if (!v || v._fb) return v && v._fb;
  const resolvePdf = (id, iconSize = 16) => {
    const H = PDF_HAND, d = v.d, g = pdkGroup(H.tool);
    if (id === 'undo') return { id, group: 'hist', label: 'Annulla', fullLabel: 'Annulla', key: 'Ctrl Z', icon: ic('undo', iconSize), on: false, disabled: !d.undo.length, isAction: true, run: () => pdkUndo(v) };
    if (id === 'redo') return { id, group: 'hist', label: 'Ripeti', fullLabel: 'Ripeti', key: 'Ctrl Maiusc Z', icon: ic('redo', iconSize), on: false, disabled: !d.redo.length, isAction: true, run: () => pdkRedo(v) };
    if (id === 'thumbs') return { id, group: 'act', label: 'Miniature', fullLabel: 'Miniature delle pagine', key: '', icon: ic('thumbs', iconSize), on: !!v.thumbsOn, disabled: false, isAction: true, run: () => pdvThumbs(v) };
    if (id === 'fit') return { id, group: 'act', label: 'Adatta', fullLabel: 'Adatta alla larghezza', key: '', icon: ic('fit', iconSize), on: v.zm === 'width', disabled: false, isAction: true, run: () => { v.zm = 'width'; pdvSized(v); } };
    if (id === 'style') {
      const stg = g && H.style[g];
      const html = g === 'note' ? `<i class="pdk-dot pdk-leaf" data-pn="${stg.c}"></i>` : pdkDot(g, stg, stg && (g === 'hi' ? stg.c : pdkTint(stg.c)));
      return {
        id, group: 'fmt', label: 'Stile', short: 'Stile', fullLabel: g ? (g === 'pen' ? 'Penna, colore e spessore' : 'Colore e spessore') : 'Stile strumento',
        key: '', customHtml: html, icon: ic('drop', iconSize), on: false, disabled: !g, disabledReason: !g ? 'questo strumento non ha un colore' : '',
        isAction: true, opensPop: true, run: (b) => pdkPop(v, b, 'style'),
      };
    }
    if (id.startsWith('pk:')) {
      const pk = id.slice(3), info = INK_PENS[pk];
      if (!info) return null;
      const shortPen = pk === 'stilo' ? 'Stilo' : pk === 'calli' ? 'Calligr.' : info[0];
      return {
        id, group: 'fmt', label: shortPen, short: shortPen,
        fullLabel: `Penna: ${info[0]}`, key: '', icon: ic(info[1], iconSize),
        on: H.tool === 'pen' && INK_HAND.pen === pk, disabled: false, isAction: true,
        run: () => { INK_HAND.pen = pk; pdkTool(v, 'pen'); pdkAll(); },
      };
    }
    const T = PDK_TOOLS[id];
    if (!T) return null;
    const hasTrace = id === 'pen' || id === 'hi';
    const col = id === 'hi' ? H.style.hi.c : pdkTint(H.style.pen.c);
    const shortMap = { select: 'Selezione', hand: 'Mano', zoom: 'Zoom', pen: 'Penna', hi: 'Evidenzia', eraser: 'Gomma', lasso: 'Lazo', rect: 'Rettangolo', ellipse: 'Ellisse', line: 'Linea', arrow: 'Freccia', note: 'Nota', cover: 'Copertura' };
    const activeNow = H.tool === id, canStyle = !!pdkGroup(id);
    return {
      id, group: 'tool', label: shortMap[id] || T[1], short: shortMap[id] || T[1],
      fullLabel: pdkPenName(id, T), key: T[2] || '',
      icon: (hasTrace ? pdkTrace(id, col) : '') + ic(pdkPenIcon(id, T), iconSize),
      on: activeNow, disabled: false, isAction: false, opensPop: activeNow && canStyle,
      run: (b) => { if (H.tool === id && canStyle) { pdkPop(v, b, 'style'); return; } pdkTool(v, id); },
    };
  };

  const fb = fubBarraMount({
    key: 'pdf',
    el: v.el, bar: v.bar, ribAfter: v.bar, dock: v.dock, stage: v.stage, popHost: v,
    defaults: ['undo', 'redo', 'sep', 'select', 'pen', 'hi', 'eraser', 'note'],
    custTabs: [['all', 'Tutti'], ['tool', 'Strumenti'], ['fmt', 'Penne e stile'], ['act', 'Documento'], ['hist', 'Cronologia']],
    active: () => v.mode === 'modifica',
    modules: () => [
      { id: 'ink', title: 'Inchiostro', icon: 'nib', defaultView: 'tiles', defaultItems: ['pen', 'hi', 'eraser', 'lasso'] },
      { id: 'pens', title: 'Penna e stile', icon: 'pen-biro', defaultView: 'rows', defaultItems: ['pk:biro', 'pk:stilo', 'pk:pennarello', 'pk:matita', 'pk:pennello', 'style'] },
      { id: 'notes', title: 'Note e veli', icon: 'sticky', defaultView: 'rows', defaultItems: ['note', 'cover', 'undo', 'redo'] },
      { id: 'shapes', title: 'Forme', icon: 'shapes', defaultView: 'tiles', defaultItems: ['rect', 'ellipse', 'line', 'arrow'] },
      { id: 'nav', title: 'Navigazione', icon: 'cursor', defaultView: 'tiles', defaultItems: ['select', 'hand', 'zoom'] },
      { id: 'doc', title: 'Documento', icon: 'thumbs', defaultView: 'rows', defaultItems: ['thumbs', 'fit', 'style', 'undo', 'redo'] },
    ],
    defaultTabs: () => [
      { id: 'write', name: 'Scrivi e annota', icon: 'nib', boxes: [{ id: 'ink', w: 'fit', view: 'tiles' }, { id: 'pens', w: 'fit', view: 'rows' }, { id: 'notes', w: 'fit', view: 'rows' }] },
      { id: 'shapes', name: 'Forme e pagina', icon: 'shapes', boxes: [{ id: 'shapes', w: 'fit', view: 'tiles' }, { id: 'nav', w: 'fit', view: 'tiles' }, { id: 'doc', w: 'fit', view: 'rows' }] },
    ],
    resolve: resolvePdf,
    catalog: () => ['undo', 'redo', 'select', 'hand', 'zoom', 'pen', 'hi', 'eraser', 'lasso', 'rect', 'ellipse', 'line', 'arrow', 'note', 'cover', 'style', ...INK_KINDS.map((pk) => `pk:${pk}`), 'thumbs', 'fit'].map((id) => resolvePdf(id, 15)).filter(Boolean),
    dockStyle: () => {
      const H = PDF_HAND, g = pdkGroup(H.tool), stg = g && H.style[g];
      const html = g === 'note' ? `<i class="pdk-dot pdk-leaf" data-pn="${stg.c}"></i>` : pdkDot(g, stg, stg && (g === 'hi' ? stg.c : pdkTint(stg.c)));
      return {
        swatchKind: 'dot',
        html,
        label: 'Stile strumento',
        shortLabel: 'Stile',
        tip: g ? 'Colore e spessore' : 'Questo strumento non ha un colore',
        disabled: !g,
        run: (btn) => pdkPop(v, btn, 'style'),
      };
    },
    onLayoutChange: () => { if (typeof pdvSized === 'function') pdvSized(v); },
  });
  v._fb = fb;
  return fb;
}

/* ——— 4. ADATTATORE EXCALIDRAW (foglio intero in Modifica; 2 schede accorpate piene di serie) ——— */
function fbAttachExv(v) {
  if (!v || v.card || v._fb) return v && v._fb;
  const resolveExv = (id, iconSize = 16) => {
    const H = EX_HAND, S = v.mode === 'modifica' ? exvSelEls(v) : [], f = S[0], h = exvHist(v.id);
    if (id === 'undo') return { id, group: 'hist', label: 'Annulla', fullLabel: 'Annulla', key: 'Ctrl Z', icon: ic('undo', iconSize), on: false, disabled: !h.undo.length, isAction: true, run: () => exvUndo(v, false) };
    if (id === 'redo') return { id, group: 'hist', label: 'Ripeti', fullLabel: 'Ripeti', key: 'Ctrl Maiusc Z', icon: ic('redo', iconSize), on: false, disabled: !h.redo.length, isAction: true, run: () => exvUndo(v, true) };
    if (id === 'lock') return { id, group: 'act', label: 'Tieni', short: 'Tieni', fullLabel: H.lock ? 'Lo strumento resta' : 'Tieni lo strumento', key: 'Q', icon: ic(H.lock ? 'lock' : 'unlock', iconSize), on: !!H.lock, disabled: false, isAction: true, run: () => { EX_HAND.lock = !EX_HAND.lock; for (const x of exvLive) { exkPaint(x); exvWhatSay(x); } } };
    if (id === 'fit') return { id, group: 'act', label: 'Adatta', fullLabel: 'Adatta al foglio', key: 'Maiusc 1', icon: ic('fit', iconSize), on: false, disabled: false, isAction: true, run: () => exvFit(v, true) };
    if (id === 'split') return { id, group: 'act', label: 'Sorgente', fullLabel: 'Il file accanto', key: 'Ctrl U', icon: ic('code', iconSize), on: !!v.split, disabled: false, isAction: true, run: () => exvSplit(v) };
    if (id === 'style') {
      const c = f ? exCol(f.strokeColor) : H.style.stroke, bg = f ? exCol(f.backgroundColor, 'transparent') : H.style.bg;
      return {
        id, group: 'fmt', label: 'Stile', short: 'Stile', fullLabel: f ? 'Stile di ciò che è scelto' : 'Stile di ciò che disegni',
        key: '', customHtml: `<i class="pdk-dot exk-dot"></i>`, icon: ic('drop', iconSize),
        vars: { '--c': svkInk(c, v), '--b': bg === 'transparent' ? 'transparent' : svkInk(bg, v) },
        on: false, disabled: false, isAction: true, opensPop: true, run: (b) => exkPop(v, b, false),
      };
    }
    const T = EXV_TOOLS[id];
    if (!T) return null;
    const shortMap = { select: 'Scegli', hand: 'Sposta', rectangle: 'Rettangolo', diamond: 'Rombo', ellipse: 'Ellisse', arrow: 'Freccia', line: 'Linea', freedraw: 'A mano', text: 'Testo', eraser: 'Gomma' };
    return {
      id, group: 'tool', label: shortMap[id] || T[1], short: shortMap[id] || T[1], fullLabel: T[1], key: T[2] || '',
      icon: ic(T[0], iconSize), on: H.tool === id, disabled: false, isAction: false, run: () => exkTool(v, id),
    };
  };

  const fb = fubBarraMount({
    key: 'exv',
    el: v.el, bar: v.bar, ribAfter: v.bar, dock: v.dock, stage: v.stage, popHost: v,
    defaults: ['undo', 'redo', 'sep', 'select', 'rectangle', 'arrow', 'freedraw', 'text', 'eraser'],
    custTabs: [['all', 'Tutti'], ['tool', 'Strumenti'], ['fmt', 'Stile'], ['act', 'Azioni'], ['hist', 'Cronologia']],
    active: () => v.mode === 'modifica',
    modules: () => [
      { id: 'shapes', title: 'Forme', icon: 'shapes', defaultView: 'tiles', defaultItems: ['rectangle', 'diamond', 'ellipse'] },
      { id: 'lines', title: 'Linee', icon: 'arrow-up-right', defaultView: 'tiles', defaultItems: ['arrow', 'line'] },
      { id: 'draw', title: 'Tratto e testo', icon: 'nib', defaultView: 'rows', defaultItems: ['freedraw', 'text', 'eraser', 'style'] },
      { id: 'nav', title: 'Selezione', icon: 'cursor', defaultView: 'tiles', defaultItems: ['select', 'hand'] },
      { id: 'actions', title: 'Azioni e vista', icon: 'fit', defaultView: 'rows', defaultItems: ['lock', 'fit', 'split', 'undo', 'redo'] },
    ],
    defaultTabs: () => [
      { id: 'draw', name: 'Disegna', icon: 'shapes', boxes: [{ id: 'shapes', w: 'fit', view: 'tiles' }, { id: 'lines', w: 'fit', view: 'tiles' }, { id: 'draw', w: 'fit', view: 'rows' }] },
      { id: 'nav', name: 'Scegli e vista', icon: 'cursor', boxes: [{ id: 'nav', w: 'fit', view: 'tiles' }, { id: 'actions', w: 'fit', view: 'rows' }] },
    ],
    resolve: resolveExv,
    catalog: () => ['undo', 'redo', 'select', 'hand', 'rectangle', 'diamond', 'ellipse', 'arrow', 'line', 'freedraw', 'text', 'eraser', 'style', 'lock', 'fit', 'split'].map((id) => resolveExv(id, 15)).filter(Boolean),
    utilHtml: () => {
      const H = EX_HAND;
      return {
        html: `<button type="button" class="gb" data-fb-u="lock" aria-pressed="${!!H.lock}" aria-label="${H.lock ? 'Lo strumento resta' : 'Tieni lo strumento'}" data-tip="${H.lock ? 'Lo strumento resta' : 'Tieni lo strumento'}|Q">${ic(H.lock ? 'lock' : 'unlock', 15)}</button>`,
      };
    },
    dockStyle: () => {
      const H = EX_HAND, S = v.mode === 'modifica' ? exvSelEls(v) : [], f = S[0];
      const c = f ? exCol(f.strokeColor) : H.style.stroke, bg = f ? exCol(f.backgroundColor, 'transparent') : H.style.bg;
      return {
        swatchKind: 'dot',
        html: `<i class="pdk-dot exk-dot"></i>`,
        vars: { '--c': svkInk(c, v), '--b': bg === 'transparent' ? 'transparent' : svkInk(bg, v) },
        label: 'Stile',
        shortLabel: 'Stile',
        tip: f ? 'Stile di ciò che è scelto' : 'Stile di ciò che disegni',
        disabled: false,
        run: (btn) => exkPop(v, btn, false),
      };
    },
    onUtil: (k) => {
      if (k === 'lock') { EX_HAND.lock = !EX_HAND.lock; for (const x of exvLive) { exkPaint(x); exvWhatSay(x); } }
    },
    onLayoutChange: () => { if (v.zm === 'fit' && typeof exvSized === 'function') exvSized(v); },
  });
  v._fb = fb;
  return fb;
}

/* ——— 5. ADATTATORE LAVAGNA (.canvas; 1 scheda completa di serie con 3 riquadri modulari) ——— */
function fbAttachCanvas(v) {
  if (!v || v._fb) return v && v._fb;
  const resolveCv = (id, iconSize = 16) => {
    const H = cvH(v.id), ed = cvCanEdit(v);
    if (id === 'undo') return { id, group: 'hist', label: 'Annulla', fullLabel: 'Annulla', key: 'Ctrl Z', icon: ic('undo', iconSize), on: false, disabled: !H.undo.length, isAction: true, run: () => cvUndo(v, false) };
    if (id === 'redo') return { id, group: 'hist', label: 'Ripeti', fullLabel: 'Ripeti', key: 'Ctrl Maiusc Z', icon: ic('redo', iconSize), on: false, disabled: !H.redo.length, isAction: true, run: () => cvUndo(v, true) };
    if (id === 'fit') return { id, group: 'act', label: 'Adatta', fullLabel: 'Mostra tutta la lavagna', key: 'Maiusc 1', icon: ic('fit', iconSize), on: false, disabled: false, isAction: true, run: () => cvFit(v, true) };
    if (id.startsWith('+')) {
      const aid = id.slice(1), info = CV_ADDS[aid];
      if (!info) return null;
      const shortMap = { file: 'Nota o file', link: 'Link web', group: 'Gruppo', draw: 'Disegno' };
      const tipParts = info[1].split('|');
      return {
        id, group: 'act', label: shortMap[aid] || tipParts[0], short: shortMap[aid] || tipParts[0],
        fullLabel: tipParts[0], key: tipParts[1] || '', icon: ic(info[0], iconSize),
        on: false, disabled: !ed, isAction: true, opensPop: aid === 'file' || aid === 'link',
        run: (b) => cvAdd(v, aid, b, undefined, false),
      };
    }
    const T = CV_TOOLS[id];
    if (!T) return null;
    const shortMap = { select: 'Scegli', hand: 'Mano', text: 'Testo', link: 'Collega' };
    return {
      id, group: 'tool', label: shortMap[id] || T[1], short: shortMap[id] || T[1], fullLabel: T[1], key: T[3] || '',
      icon: ic(T[0], iconSize), on: v.tool === id, disabled: !ed && (id === 'text' || id === 'link'), isAction: false,
      run: () => { cvTool(v, id); v.stage.focus({ preventScroll: true }); },
    };
  };

  const fb = fubBarraMount({
    key: 'canvas',
    el: v.el, bar: v.bar, ribAfter: v.bar, dock: v.dock, stage: v.stage, popHost: v,
    defaults: ['undo', 'redo', 'sep', 'select', 'hand', 'text', 'link', 'sep', '+file', '+group', '+draw'],
    custTabs: [['all', 'Tutti'], ['tool', 'Naviga'], ['act', 'Aggiungi'], ['hist', 'Cronologia']],
    active: () => v.mode !== 'sorgente',
    modules: () => [
      { id: 'nav', title: 'Strumenti', icon: 'cursor', defaultView: 'tiles', defaultItems: ['select', 'hand', 'text', 'link'] },
      { id: 'add', title: 'Aggiungi', icon: 'plus', defaultView: 'tiles', defaultItems: ['+file', '+link', '+group', '+draw'] },
      { id: 'vista', title: 'Cronologia e vista', icon: 'fit', defaultView: 'rows', defaultItems: ['undo', 'redo', 'fit'] },
    ],
    defaultTabs: () => [
      { id: 'lavagna', name: 'Lavagna', icon: 'grid', boxes: [{ id: 'nav', w: 'fit', view: 'tiles' }, { id: 'add', w: 'fit', view: 'tiles' }, { id: 'vista', w: 'fit', view: 'rows' }] },
    ],
    resolve: resolveCv,
    catalog: () => ['undo', 'redo', 'select', 'hand', 'text', 'link', '+file', '+link', '+group', '+draw', 'fit'].map((id) => resolveCv(id, 15)).filter(Boolean),
    onLayoutChange: () => { if (typeof cvSized === 'function') cvSized(v); },
  });
  v._fb = fb;
  return fb;
}

/* API di prova e ispezione per il banco Playwright */
function fbApi() {
  const ofKey = (k) => {
    for (const fb of FB_LIVE) if ((fb.key === k || fb.adapter.key === k) && fb.el.isConnected) return fb;
    return null;
  };
  return {
    get: ofKey,
    reset: (k) => {
      if (k) {
        const fb = ofKey(k);
        if (fb) fb.resetAll();
        for (const sk of [k, `${k}-full`, `${k}-simple`]) {
          FB_STORES.delete(sk);
          try {
            localStorage.removeItem(`fub.sim.bar3.${sk}`);
            localStorage.removeItem(`fub.sim.bar3fav.${sk}`);
            localStorage.removeItem(`fub.sim.bar2.${sk}`);
            localStorage.removeItem(`fub.sim.bar2fav.${sk}`);
          } catch {}
        }
      } else {
        for (const fb of FB_LIVE) fb.resetAll();
        for (const sk of ['svg', 'svg-full', 'svg-simple', 'docx', 'xlsx', 'pdf', 'exv', 'canvas']) {
          FB_STORES.delete(sk);
          try {
            localStorage.removeItem(`fub.sim.bar3.${sk}`);
            localStorage.removeItem(`fub.sim.bar3fav.${sk}`);
            localStorage.removeItem(`fub.sim.bar2.${sk}`);
            localStorage.removeItem(`fub.sim.bar2fav.${sk}`);
          } catch {}
        }
      }
    },
    pinned: (k, on) => { const fb = ofKey(k); if (fb) fb.setPinned(on); },
    favOn: (k, on) => { const fb = ofKey(k); if (fb) fb.setFavOn(on); },
    favLabels: (k, on) => { const fb = ofKey(k); if (fb) fb.setFavLabels(on); },
    ribLabels: (k, on) => { const fb = ofKey(k); if (fb) fb.setRibLabels(on); },
    setLibraryOpen: (k, on) => { const fb = ofKey(k); if (fb) (on ? fb.openLibrary(false, false) : fb.closeLibrary(false)); },
    setCustomizing: (k, on) => { const fb = ofKey(k); if (fb) fb.setCustomizing(on); },
    openTab: (k, tid) => {
      const fb = ofKey(k);
      if (!fb) return;
      if (!tid) { fb.st.pinned = false; fb.closeRib(true); return; }
      fb.openRib(tid, $(`[data-svb-head="${tid}"]`, fb.catsEl), false);
    },
    openCust: (k, mode = 'fav', tid = null) => { const fb = ofKey(k); if (fb) fb.openCust(fb.favAdd || fb.favBtn, mode, tid); },
    setBoxWidth: (k, tid, bid, w) => { const fb = ofKey(k); if (fb) fb.setBoxWidth(tid, bid, w); },
    setBoxSize: (k, tid, bid, s) => { const fb = ofKey(k); if (fb) fb.setBoxSize(tid, bid, s); },
    setBoxView: (k, tid, bid, v) => { const fb = ofKey(k); if (fb) fb.setBoxView(tid, bid, v); },
    addBox: (k, tid, bid) => { const fb = ofKey(k); if (fb) fb.addBoxToTab(tid, bid); },
    bringBox: (k, tid, bid) => { const fb = ofKey(k); if (fb) fb.bringBoxIntoView(tid, bid); },
    moveBox: (k, fromT, bid, toT) => { const fb = ofKey(k); if (fb) fb.moveBoxToTab(fromT, bid, toT); },
    state: (k) => {
      const fb = ofKey(k);
      if (!fb) return null;
      return {
        favOn: fb.st.favOn, favLabels: fb.st.favLabels, ribLabels: fb.st.ribLabels, pinned: fb.st.pinned,
        openTab: fb.st.openTab, customizing: fb.customizing, libOpen: fb.libOpen,
        items: fb.st.items.slice(),
        tabs: fbCloneTabs(fb.st.tabs),
      };
    },
  };
}
