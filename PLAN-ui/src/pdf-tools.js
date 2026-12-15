/* ——— il PDF: l'astuccio ———
   Gli strumenti della Modifica. L'astuccio è una barra sola, flottante sul foglio: non toglie spazio alle
   pagine e non sposta niente quando compare. Sta in basso al centro; chi vuole lo prende per la maniglia e
   lo posa in verticale a sinistra o a destra (`PDF_HAND.side`, `PDK_SIDES`).

   · Una casella = uno strumento, o una famiglia (Mano/Zoom, le forme): un clic prende quello in vista,
     un secondo clic o la pressione lunga apre la famiglia. Una famiglia nuova è una riga in `PDK_SLOTS`.
   · Ogni penna ricorda il suo colore e il suo spessore (`PDF_HAND.style`), e la nota il colore del suo
     foglietto: un clic sullo strumento che hai già in mano li apre. La «mano» è una sola per tutta l'app: due fogli vedono lo stesso astuccio.
   · Il tratto si disegna su un canvas sopra le pagine, solo il pezzo nuovo a ogni evento; quando alzi
     la penna diventa un tracciato SVG in punti della pagina, che lo zoom scala senza ridisegnare.
   · Le penne (v31) sono quelle di `ink-core.js`, le stesse del documento di testo: sei tipi nella Penna, più
     l'Evidenziatore, con le penne salvate; `PDF_HAND.style.pen` e `.hi` leggono la mano dell'inchiostro (`INK_HAND`).
     Il lazo prende i segni dentro il giro: si spostano, si ricolorano, diventano forme, si riproducono, si cancellano.
   · I nomi cominciano per `pdk` (funzioni) e `.pdk-` (classi). */
const PDF_HAND = { tool: 'hi', nav: 'hand', shape: 'rect', side: 'basso', paper: 'sistema', paperOwn: 'orario', style: { get pen() { return inkStyle('pen'); }, get hi() { return inkStyle('hi'); }, shape: { c: '#d2332b', s: 2 }, note: { c: 'giallo' }, cover: { c: 'carta' } } };
/* strumento: [figura, nome, tasto] */
const PDK_TOOLS = {
  select: ['cursor', 'Selezione', 'V'], hand: ['hand', 'Mano', 'H'], zoom: ['zoom-in', 'Zoom', 'Z'],
  pen: ['nib', 'Penna', 'P'], hi: ['highlighter', 'Evidenziatore', 'Maiusc P'], eraser: ['eraser', 'Gomma', 'E'], lasso: ['lasso', 'Lazo', 'Maiusc V'],
  rect: ['rect', 'Rettangolo', 'R'], ellipse: ['ellipse', 'Ellisse', 'O'], line: ['line', 'Linea', 'L'], arrow: ['arrow-up-right', 'Freccia', 'Maiusc L'],
  note: ['sticky', 'Nota', 'N'], cover: ['cover', 'Copertura', 'C'],
};
/* l'astuccio, da sinistra: i gruppi e le caselle. Una casella con più strumenti è una famiglia. */
const PDK_SLOTS = [[['select'], ['hand', 'zoom']], [['pen'], ['hi'], ['eraser'], ['lasso']], [['rect', 'ellipse', 'line', 'arrow'], ['note'], ['cover']]];
const PDK_FAMILY = { hand: 'nav', zoom: 'nav', rect: 'shape', ellipse: 'shape', line: 'shape', arrow: 'shape' };
const PDK_INK = [['#1c1f1e', 'Nero'], ['#d2332b', 'Rosso'], ['#1f6fd0', 'Blu'], ['#1d8a4e', 'Verde'], ['#e07a12', 'Arancio'], ['#7d4cc2', 'Viola']];
const PDK_HI = [['#ffe45c', 'Giallo'], ['#a8ee9a', 'Verde'], ['#ffb3d0', 'Rosa'], ['#9fdcff', 'Azzurro'], ['#ffc98a', 'Arancio']];
const PDK_COVER = [['carta', 'Carta'], ['#1c1f1e', 'Nero']];
const PDK_W = { get pen() { return inkWidths('pen'); }, get hi() { return inkWidths('hi'); }, shape: [1, 2, 3.5, 6] };
/* i foglietti: il nome è ciò che si salva; i tre colori di ognuno (carta, piega, inchiostro) stanno in `pdf.css`, sotto `[data-pn]` */
const PDK_NOTE = [['giallo', 'Giallo'], ['menta', 'Menta'], ['rosa', 'Rosa'], ['azzurro', 'Azzurro'], ['lilla', 'Lilla'], ['pesca', 'Pesca']];
/* dove può stare l'astuccio: [lato, figura, nome]. Sui lati è in verticale, e ciò che apre si posa di fianco */
const PDK_SIDES = [['sinistra', 'dock-left', 'A sinistra'], ['basso', 'dock-bottom', 'In basso'], ['destra', 'dock-right', 'A destra']];
const PDK_FOLD = 532, PDK_HOLD = 300, PDK_NS = 'http://www.w3.org/2000/svg';
const pdkGroup = (t) => t === 'pen' || t === 'hi' || t === 'cover' || t === 'note' ? t : PDK_FAMILY[t] === 'shape' ? 'shape' : null;
const pdkTintMemo = new Map();
/* che cosa ha in mano chi usa l'astuccio, e come si vede un inchiostro sulla sua carta: il PDF guarda la mano dell'app,
   il documento di testo (v25c) il suo strumento e la sua carta; i colori e gli spessori sono gli stessi (`PDF_HAND.style`) */
const pdkIn = (v) => (v.inHand ? v.inHand() : PDF_HAND.tool);
const pdkInk = (v, c) => (v.tint ? v.tint(c) : pdkTint(c));
/* la penna e l'evidenziatore lasciano sotto la punta un segno del colore che hanno in questo momento; il tondo di Colore e spessore */
const pdkTrace = (t, c) => `<svg class="pdk-tr" data-k="${t}" data-pen="${t === 'hi' ? 'hi' : INK_HAND.pen}" viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" style="--c:${c}"><path d="${t === 'hi' ? 'M10.25 20.6h9.25' : 'M7.6 20.4c1.9 1.35 3.5-1.35 5.6-.1 1.9 1.15 3.5 1.2 5.6-.3'}"/></svg>`;
/* la figura e il nome della Penna: quelli della penna scelta */
const pdkPenIcon = (t, T) => (t === 'pen' ? INK_PENS[INK_HAND.pen][1] : T[0]);
const pdkPenName = (t, T) => (t === 'pen' ? `Penna: ${INK_PENS[INK_HAND.pen][0]}` : T[1]);
const pdkDot = (g, st, c) => `<i class="pdk-dot" style="${st ? `--c:${c};--s:${st.s ? clamp(5 + st.s * (g === 'hi' ? 0.75 : 2.2), 7, 20) : 18}px` : ''}"></i>`;

/* di notte l'inchiostro passa per la stessa trasformazione delle pagine (quella del motore): ciò che disegni sta sulla carta come il resto */
function pdkTint(c) {
  const tone = pdvTone(); if (c === 'carta') return tone.night ? `rgb(${tone.night.paper.join(',')})` : '#ffffff';
  if (!tone.night) return c;
  const key = `${tone.key}|${c}`; let out = pdkTintMemo.get(key); if (out) return out;
  const n = parseInt(c.slice(1), 16), r = 255 - (n >> 16 & 255), g = 255 - (n >> 8 & 255), b = 255 - (n & 255), p = tone.night.paper, k = tone.night.ink;
  const m = r === g && g === b ? [r, r, r] : [-0.574 * r + 1.43 * g + 0.144 * b, 0.426 * r + 0.43 * g + 0.144 * b, 0.426 * r + 1.43 * g - 0.856 * b].map((x) => clamp(x, 0, 255));
  out = `rgb(${m.map((x, j) => Math.round(p[j] + x * (k[j] - p[j]) / 255)).join(',')})`; pdkTintMemo.set(key, out); return out;
}

/* ——— la barra ——— */
function pdkMake(v) {
  const el = document.createElement('div'); el.className = 'pdk'; el.hidden = true; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Strumenti di annotazione');
  const b = (k, cls = '') => `<button type="button" class="pdk-b${cls}" data-pdk="${k}"></button>`;
  el.dataset.side = PDF_HAND.side;
  el.innerHTML = `<button type="button" class="pdk-grip" aria-label="Sposta l'astuccio" aria-haspopup="dialog" data-tip="Sposta l'astuccio"></button><span class="pdk-g pdk-hist">${b('undo')}${b('redo')}</span><i class="pdk-sep pdk-hist"></i>`
    + PDK_SLOTS.map((g) => `<span class="pdk-g">${g.map((s) => s.length > 1 ? b(PDK_FAMILY[s[0]], ' pdk-fam') : b(s[0])).join('')}</span>`).join('<i class="pdk-sep"></i>')
    + `<i class="pdk-sep"></i><span class="pdk-g">${b('style', ' pdk-style')}</span>`;
  return el;
}
/* quando l'astuccio non ci sta per lungo (in basso conta la larghezza del foglio, sui lati l'altezza), Nota e Copertura rientrano fra le forme */
const pdkFolded = (v) => (PDF_HAND.side === 'basso' ? v.stage.clientWidth : v.stage.clientHeight) < PDK_FOLD;
const pdkAside = () => (PDF_HAND.side === 'sinistra' ? 'right' : PDF_HAND.side === 'destra' ? 'left' : '');   /* da che parte si apre ciò che l'astuccio apre */
/* che strumento mostra una casella-famiglia in questo momento */
function pdkSlot(v, k) { const H = PDF_HAND; return k === 'nav' ? H.nav : pdkFolded(v) && (H.tool === 'note' || H.tool === 'cover') ? H.tool : H.shape; }
function pdkPaint(v) {
  const H = PDF_HAND, d = v.d, g = pdkGroup(H.tool);
  v.el.dataset.tool = H.tool; v.dock.dataset.side = H.side; v.dock.dataset.tipside = pdkAside();
  for (const b of $$('[data-pdk]', v.dock)) {
    const k = b.dataset.pdk; let sig, html, tip, on = null, off = false;
    if (k === 'undo' || k === 'redo') { html = ic(k, 20); tip = k === 'undo' ? 'Annulla|Ctrl Z' : 'Ripeti|Ctrl Maiusc Z'; off = !(k === 'undo' ? d.undo : d.redo).length; sig = k; }
    else if (k === 'style') {
      const st = g && H.style[g]; off = !g; sig = `style|${g}|${st ? st.c : ''}|${st ? st.s : ''}|${pdvTone().key}|${INK_HAND.pen}`; tip = g ? (g === 'pen' ? 'Penna, colore e spessore' : PDK_W[g] ? 'Colore e spessore' : 'Colore') : 'Questo strumento non ha un colore';
      html = g === 'note' ? `<i class="pdk-dot pdk-leaf" data-pn="${st.c}"></i>` : pdkDot(g, st, st && (g === 'hi' ? st.c : pdkTint(st.c)));
    } else {
      const t = k === 'nav' || k === 'shape' ? pdkSlot(v, k) : k, T = PDK_TOOLS[t], gg = pdkGroup(t), fam = k === 'nav' || k === 'shape';
      on = H.tool === t; tip = `${pdkPenName(t, T)}|${T[2]}`; sig = `${t}|${t === 'pen' || t === 'hi' ? H.style[t].c + pdvTone().key + INK_HAND.pen : ''}`;
      html = (t === 'pen' || t === 'hi' ? pdkTrace(t, t === 'hi' ? H.style.hi.c : pdkTint(H.style.pen.c)) : '') + ic(pdkPenIcon(t, T), 20) + (fam ? '<i class="pdk-more"></i>' : '');
      b.setAttribute('aria-label', fam ? `${T[1]} (altri strumenti)` : pdkPenName(t, T));
      if (fam) b.setAttribute('aria-haspopup', 'menu'); if (gg && !fam) b.setAttribute('aria-haspopup', 'dialog');
    }
    if (b.dataset.sig !== sig) { b.dataset.sig = sig; b.innerHTML = html; }
    b.dataset.tip = tip; if (!b.hasAttribute('aria-label')) b.setAttribute('aria-label', tip.split('|')[0]);
    if (on !== null) b.setAttribute('aria-pressed', String(on)); b.disabled = off;
  }
  if (typeof fbAttachPdf === 'function') fbAttachPdf(v).sync();
  else if (typeof podSync === 'function') podSync(v, podSpecPdf(v));
  if (v.pop) pdkPopFill(v);
}
function pdkAll() { for (const v of pdvLive) pdkPaint(v); for (const k of dxkLive) dxkPaint(k); }   /* i documenti di testo hanno la stessa penna */
function pdkTool(v, t) {
  const H = PDF_HAND; if (!PDK_TOOLS[t]) return;
  if (PDK_FAMILY[t]) H[PDK_FAMILY[t]] = t;
  H.tool = t; for (const x of pdvLive) { pdkPopOff(x); if (t !== 'select' && !(t === 'lasso' && x.sel && x.sel.ids)) pdkSelect(x, null); }
  pdkAll();
}
function pdkFamilyMenu(v, b, kb) {
  const k = b.dataset.pdk, list = k === 'nav' ? ['hand', 'zoom'] : ['rect', 'ellipse', 'line', 'arrow', ...(pdkFolded(v) ? [null, 'note', 'cover'] : [])];
  openMenu(b, () => list.map((t) => t ? { t: PDK_TOOLS[t][1], i: PDK_TOOLS[t][0], hint: PDK_TOOLS[t][2], check: PDF_HAND.tool === t, run: () => pdkTool(v, t) } : '-'), { keyboard: kb, label: k === 'nav' ? 'Spostarsi' : 'Forme', side: pdkAside() });
}
function pdkDockClick(v, e) {
  const grip = e.target.closest('.pdk-grip'); if (grip) { if (v.dragged) v.dragged = false; else pdkPop(v, grip, 'side', e.detail === 0); return; }
  const b = e.target.closest('[data-pdk]'); if (!b || b.disabled) return;
  if (v.held) { v.held = false; return; }   /* la pressione lunga ha già aperto la famiglia */
  const k = b.dataset.pdk, H = PDF_HAND, kb = e.detail === 0;
  if (k === 'undo') pdkUndo(v); else if (k === 'redo') pdkRedo(v);
  else if (k === 'style') pdkPop(v, b);
  else if (k === 'nav' || k === 'shape') { const t = pdkSlot(v, k); if (H.tool === t) pdkFamilyMenu(v, b, kb); else pdkTool(v, t); }
  else if (H.tool === k && pdkGroup(k)) pdkPop(v, b);
  else pdkTool(v, k);
}

/* ——— il colore e lo spessore di ciò che hai in mano ——— */
function pdkPopFill(v) {
  if (v.pop.dataset.kind === 'side') {
    v.pop.setAttribute('aria-label', 'Astuccio: posizione e stile');
    const extra = v.dock && v.dock._fb && typeof fbGripExtraHtml === 'function' ? fbGripExtraHtml(v.dock._fb)
      : v.dock && v.dock.classList.contains('svk') && typeof svbGripExtraHtml === 'function' ? svbGripExtraHtml()
      : (typeof podGripExtraHtml === 'function' ? podGripExtraHtml() : '');
    v.pop.innerHTML = `<div class="pdk-row" role="group" aria-label="Dove sta la barra">${PDK_SIDES.map(([k, i, t]) => `<button type="button" class="pdk-sd" data-side="${k}" aria-pressed="${PDF_HAND.side === k}" aria-label="${t}" data-tip="${t}">${ic(i, 20)}</button>`).join('')}</div>` + extra;
    return;
  }
  const H = PDF_HAND, t = pdkIn(v), g = pdkGroup(t), st = H.style[g]; if (!g) { pdkPopOff(v); return; }
  const cols = g === 'hi' ? PDK_HI : g === 'cover' ? PDK_COVER : g === 'note' ? PDK_NOTE : PDK_INK, name = g === 'shape' ? 'Forme' : pdkPenName(t, PDK_TOOLS[t]), ink = g === 'pen' || g === 'hi';
  v.pop.setAttribute('aria-label', `${name}: ${g === 'pen' ? 'penna, ' : ''}colore${PDK_W[g] ? ' e spessore' : ''}`);
  v.pop.innerHTML = (g === 'pen' ? pdkKinds(v) : '') + `<div class="pdk-row" role="group" aria-label="Colore">${cols.map(([c, t]) => `<button type="button" class="pdk-c" data-c="${c}" aria-pressed="${st.c === c}" aria-label="${t}" data-tip="${t}" ${g === 'note' ? `data-pn="${c}"` : `style="--c:${g === 'hi' ? c : pdkInk(v, c)}"`}></button>`).join('')}</div>`
    + (PDK_W[g] ? `<div class="pdk-row" role="group" aria-label="Spessore">${PDK_W[g].map((s) => `<button type="button" class="pdk-s" data-s="${s}" aria-pressed="${st.s === s}" aria-label="${String(s).replace('.', ',')} punti" data-tip="${String(s).replace('.', ',')} pt"><i style="height:${Math.min(14, g === 'hi' ? s * 0.8 : Math.max(1, s * 1.5))}px"></i></button>`).join('')}</div>` : '')
    + (ink ? pdkSaved(v, g) : '');
}
/* le sei penne: un clic cambia penna, e ognuna ha il colore e lo spessore che le hai dato l'ultima volta */
function pdkKinds(v) {
  const st = INK_HAND.style;
  return `<div class="pdk-row pdk-kinds" role="group" aria-label="Penna">${INK_KINDS.map((k) => `<button type="button" class="pdk-k" data-pen="${k}" aria-pressed="${INK_HAND.pen === k}" aria-label="${INK_PENS[k][0]}" data-tip="${INK_PENS[k][0]}" style="--c:${pdkInk(v, st[k].c)}">${ic(INK_PENS[k][1], 18)}<i class="pdk-kd"></i></button>`).join('')}</div>`;
}
/* le penne salvate (fino a 24) e, in fondo, «Salva questa penna». Canc (o il tasto destro) ne toglie una */
function pdkSaved(v, g) {
  const H = INK_HAND, cur = inkStyle(g), now = g === 'hi' ? 'hi' : H.pen;
  return `<div class="pdk-row pdk-saved" role="group" aria-label="Penne salvate">${H.saved.map((p, k) => `<button type="button" class="pdk-k" data-saved="${k}" aria-pressed="${p.pen === now && p.c === cur.c && p.s === cur.s}" aria-label="${inkSavedName(p)}" aria-keyshortcuts="Delete" data-tip="${inkSavedName(p)}|Canc la toglie">${inkSwatch(p.pen, p.s, p.pen === 'hi' ? p.c : pdkInk(v, p.c))}</button>`).join('')}`
    + `<button type="button" class="pdk-k pdk-add" data-save="1" aria-label="Salva questa penna" data-tip="Salva questa penna"${H.saved.length >= INK_MAX.pens ? ' disabled' : ''}>${ic('plus', 16)}</button></div>`;
}
/* prendere l'attrezzo di una penna salvata (penna o evidenziatore): il PDF usa la sua mano, il documento il suo strumento */
function pdkTake(v, t, kb) {
  if (pdkIn(v) === t) return;
  if (v.take) v.take(t); else pdkTool(v, t);
  const a = v.styleBtn ? v.styleBtn() : $('[data-pdk="style"]', v.dock); if (a && !v.pop) pdkPop(v, a, 'style', kb);
}
/* posa un riquadro accanto all'astuccio, dalla parte delle pagine: sopra se l'astuccio è in basso, di fianco se è su un lato */
function pdkPlace(v, el, anchor) {
  const s = v.stage.getBoundingClientRect(), a = anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, side = PDF_HAND.side;
  const dockEl = (v.dock && !v.dock.hidden && v.dock.contains(anchor)) ? v.dock : anchor.closest && anchor.closest('.pdk[data-favbar="on"]');
  if (!dockEl) {
    const x = a.left + a.width / 2 - s.left - w / 2;
    const below = a.bottom - s.top + 8;
    const y = (below + h > s.height - 8 && a.top - s.top - h - 8 >= 8) ? (a.top - s.top - h - 8) : below;
    el.style.left = `${clamp(x, 8, Math.max(8, s.width - w - 8))}px`;
    el.style.top = `${clamp(y, 8, Math.max(8, s.height - h - 8))}px`;
    spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${-6 * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
    return;
  }
  const dk = dockEl.getBoundingClientRect();
  let x = side === 'basso' ? a.left + a.width / 2 - s.left - w / 2 : side === 'sinistra' ? dk.right - s.left + 8 : dk.left - s.left - 8 - w;
  let y = side === 'basso' ? dk.top - s.top - 8 - h : a.top + a.height / 2 - s.top - h / 2;
  /* le posizioni si aprono dalla maniglia, che sta in capo alla barra: il riquadro non sporge oltre quel capo */
  if (el.dataset.kind === 'side') { if (side === 'basso') x = Math.max(x, dk.left - s.left); else y = Math.max(y, dk.top - s.top); }
  el.style.left = `${clamp(x, 8, Math.max(8, s.width - w - 8))}px`; el.style.top = `${clamp(y, 8, Math.max(8, s.height - h - 8))}px`;
  const dx = side === 'sinistra' ? -6 : side === 'destra' ? 6 : 0, dy = side === 'basso' ? 6 : 0;
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translate(${dx * (1 - t)}px, ${dy * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
}
/* un riquadro solo per volta: `style` (colore e spessore di ciò che hai in mano) o `side` (dove sta l'astuccio) */
function pdkPop(v, anchor, kind = 'style', kb = false) {
  const was = v.pop && v.pop.dataset.kind; pdkPopOff(v); if (was === kind) return;
  if (kind === 'style' && !pdkGroup(pdkIn(v))) return;
  if (typeof podClosePop === 'function') podClosePop(v); if (typeof svbClosePop === 'function') { svbClosePop(v); svbCloseCust(v); } if (kind === 'side' && typeof fbCloseAll === 'function') fbCloseAll(v); closeMenu(); hideTip();
  const el = document.createElement('div'); el.className = 'pdk-pop'; el.dataset.kind = kind; el.setAttribute('role', 'dialog'); v.pop = el; pdkPopFill(v); v.stage.append(el);
  pdkPlace(v, el, anchor); anchor.setAttribute('aria-expanded', 'true'); v.popBy = anchor;
  el.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.side) { pdkSide(v, b.dataset.side, e.detail === 0); return; }
    if (b.dataset.podStyle) { podStyleSet(b.dataset.podStyle); return; }
    if (b.dataset.podAc) { podAutoCloseSet(b.dataset.podAc === 'close'); return; }
    if (b.dataset.fbGrip && typeof fbGripAction === 'function') { fbGripAction(v.dock && v.dock._fb, b.dataset.fbGrip, v); return; }
    if (b.dataset.svbGrip) { const k = b.dataset.svbGrip; if (k === 'ico') svbSetFavLabels(false); else if (k === 'lbl') svbSetFavLabels(true); else if (k === 'cust') { pdkPopOff(v); svbOpenCust(v, v._favAdd || v.dock); } else if (k === 'hide') { pdkPopOff(v); svbSetFavOn(false); } return; }
    const g = pdkGroup(pdkIn(v)); if (!g) return;
    const back = (sel) => { const x = v.pop && $(sel, v.pop); if (x) x.focus({ preventScroll: true }); };
    if (b.dataset.pen) { INK_HAND.pen = b.dataset.pen; pdkAll(); back(`[data-pen="${b.dataset.pen}"]`); return; }
    if (b.dataset.saved) { const t = inkUse(Number(b.dataset.saved)); pdkTake(v, t, e.detail === 0); pdkAll(); back(`[data-saved="${b.dataset.saved}"]`); return; }
    if (b.dataset.save) { const why = inkSave(g); if (why) toast(why); pdkAll(); back('[data-save]'); return; }
    if (b.dataset.c) PDF_HAND.style[g].c = b.dataset.c; else PDF_HAND.style[g].s = Number(b.dataset.s);
    pdkAll(); back(b.dataset.c ? `[data-c="${b.dataset.c}"]` : `[data-s="${b.dataset.s}"]`);
  });
  const unsave = (b) => {
    const k = Number(b.dataset.saved), name = inkSavedName(INK_HAND.saved[k]); inkUnsave(k); pdkAll();
    const next = v.pop && ($(`[data-saved="${Math.min(k, INK_HAND.saved.length - 1)}"]`, v.pop) || $('[data-save]', v.pop)); if (next) next.focus({ preventScroll: true });
    toast(`Tolta dalle penne salvate: ${esc(name)}.`);
  };
  el.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.stopPropagation(); pdkPopOff(v); anchor.focus({ preventScroll: true }); return; }
    const b = e.target.closest('[data-saved]'); if (b && (e.key === 'Delete' || e.key === 'Backspace')) { e.preventDefault(); e.stopPropagation(); unsave(b); }
  });
  el.addEventListener('contextmenu', (e) => { const b = e.target.closest('[data-saved]'); if (!b) return; e.preventDefault(); openMenu(b, () => [{ t: 'Togli dalle penne salvate', i: 'trash', danger: true, run: () => unsave(b) }], { label: 'Penna salvata' }); });
  if (kb) { const on = $('[aria-pressed="true"]', el); if (on) on.focus({ preventScroll: true }); }
}
function pdkPopOff(v) { if (v.pop) { v.pop.remove(); v.pop = null; hideTip(); if (v.popBy) { v.popBy.removeAttribute('aria-expanded'); v.popBy = null; } } }

/* ——— il lato ———
   Dalla maniglia: un clic apre le tre posizioni; trascinandola l'astuccio segue la mano, si gira quando entra
   nel quarto sinistro o destro del foglio, e al rilascio va a posarsi al suo posto. */
function pdkEnter(v) {
  const s = PDF_HAND.side, dx = s === 'sinistra' ? -14 : s === 'destra' ? 14 : 0, dy = s === 'basso' ? 14 : 0;
  spring(v.dock, 'soft', (x) => ({ opacity: o01(x), transform: `translate(${dx * (1 - x)}px, ${dy * (1 - x)}px) scale(${0.96 + 0.04 * x})` }));
}
function pdkSideSet(side) {
  PDF_HAND.side = side; for (const x of pdvLive) { pdkPopOff(x); pdkPaint(x); if (x.note) pdkNotePlace(x); }
  for (const x of svvLive) { pdkPopOff(x); svkPaint(x); if (x.zm === 'fit') svvSized(x); }   /* il disegno: l'astuccio cambia lato e la tavola si riadatta allo spazio che resta */
  for (const x of exvLive) { pdkPopOff(x); exkPaint(x); if (x.zm === 'fit') exvSized(x); }
  for (const x of cvLive) { pdkPopOff(x); cvkPaint(x); }   /* la Lavagna (v25): la camera resta dov'è */
  for (const x of dxkLive) { pdkPopOff(x); dxkPaint(x); dxkRoom(x.d); }   /* il documento di testo (v25c): sui lati la pagina fa posto */
  if (typeof fbSideSync === 'function') fbSideSync();
}
function pdkSide(v, side, kb) {
  closeMenu(); hideTip();
  if (side === PDF_HAND.side || !PDK_SIDES.some((s) => s[0] === side)) pdkPopOff(v);
  else {
    pdkSideSet(side);
    const seen = new Set();
    for (const x of [...pdvLive, ...svvLive, ...exvLive, ...cvLive, ...dxkLive]) { if (x.dock && !x.dock.hidden && !seen.has(x.dock)) { seen.add(x.dock); pdkEnter(x); } }
    if (typeof FB_LIVE !== 'undefined') for (const fb of FB_LIVE) { if (fb.dock && !fb.dock.hidden && !seen.has(fb.dock)) { seen.add(fb.dock); pdkEnter({ dock: fb.dock }); } }
  }
  (kb ? $('.pdk-grip', v.dock) : v.scroll).focus({ preventScroll: true });   /* dalla tastiera il fuoco torna alla maniglia; col puntatore alle pagine, dove valgono i tasti degli strumenti */
}
function pdkGrip(v, e) {
  const grip = e.target.closest('.pdk-grip'); v.dragged = false; if (!grip || e.button !== 0) return;
  const dock = v.dock, x0 = e.clientX, y0 = e.clientY; let rest = null, dx = 0, dy = 0;
  const centre = () => { dock.style.transform = ''; const r = grip.getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; };
  const move = (m) => {
    if (!rest) {
      if (Math.hypot(m.clientX - x0, m.clientY - y0) < 5) return;
      v.dragged = true; closeMenu(); hideTip(); pdkPopOff(v); for (const a of dock.getAnimations()) a.cancel(); dock.dataset.drag = ''; rest = centre();
    }
    const s = v.stage.getBoundingClientRect(), f = (m.clientX - s.left) / s.width, side = f < 0.25 ? 'sinistra' : f > 0.75 ? 'destra' : 'basso';
    if (side !== PDF_HAND.side) { pdkSideSet(side); rest = centre(); }
    dx = m.clientX - rest[0]; dy = m.clientY - rest[1]; dock.style.transform = `translate(${dx}px, ${dy}px)`;
  };
  const up = () => {
    grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
    if (!rest) return;
    dock.style.transform = ''; delete dock.dataset.drag; v.scroll.focus({ preventScroll: true });
    spring(dock, 'soft', (t) => ({ transform: `translate(${dx * (1 - t)}px, ${dy * (1 - t)}px)` }));
  };
  try { grip.setPointerCapture(e.pointerId); } catch (err) { /* il puntatore non c'è più: il clic farà il resto */ }
  grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
}

/* ——— le annotazioni sulla pagina: due strati SVG in punti, che la pagina scala da sé ——— */
function pdkSvg(tag, at) { const n = document.createElementNS(PDK_NS, tag); for (const k in at) n.setAttribute(k, at[k]); return n; }
function pdkNode(v, it) {
  const f = (x) => +x.toFixed(2), line = { fill: 'none', stroke: it.k === 'hi' ? it.c : pdkTint(it.c || '#1c1f1e'), 'stroke-width': it.s || 1, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'data-id': it.id || '' };
  if (it.pts) return pdkInkNode(v, it, line);
  if (it.k === 'rect') return pdkSvg('rect', { ...line, x: f(it.x), y: f(it.y), width: f(it.w), height: f(it.h), rx: 0.75 });
  if (it.k === 'ellipse') return pdkSvg('ellipse', { ...line, cx: f(it.x + it.w / 2), cy: f(it.y + it.h / 2), rx: f(it.w / 2), ry: f(it.h / 2) });
  if (it.k === 'line') return pdkSvg('path', { ...line, d: `M${f(it.x)} ${f(it.y)}L${f(it.x2)} ${f(it.y2)}` });
  if (it.k === 'arrow') {
    const a = Math.atan2(it.y2 - it.y, it.x2 - it.x), l = Math.min(Math.hypot(it.x2 - it.x, it.y2 - it.y) * 0.6, 5 + it.s * 2.6), p = (s) => `${f(it.x2 - l * Math.cos(a + s))} ${f(it.y2 - l * Math.sin(a + s))}`;
    return pdkSvg('path', { ...line, d: `M${f(it.x)} ${f(it.y)}L${f(it.x2)} ${f(it.y2)}M${p(0.46)}L${f(it.x2)} ${f(it.y2)}L${p(-0.46)}` });
  }
  if (it.k === 'cover') return pdkSvg('rect', { x: f(it.x), y: f(it.y), width: f(it.w), height: f(it.h), fill: pdkTint(it.c), 'data-id': it.id || '', class: it.c === 'carta' ? 'pdk-cv' : '' });
  /* la nota: un foglietto del suo colore, posato appena storto, con l'angolo che si alza. L'ombra sono due copie
     scure sfalsate: niente filtri, che sulle pagine grandi costano */
  const g = pdkSvg('g', { class: 'pdk-n', transform: pdkNoteAt(it), 'data-id': it.id || '', 'data-pn': it.c || 'giallo', role: 'button', 'aria-label': 'Nota' });
  g.innerHTML = `<path class="pdk-n0" d="${PDK_LEAF}" transform="translate(.3 1.7)"/><path class="pdk-n0" d="${PDK_LEAF}" transform="translate(0 .7)"/><path class="pdk-n1" d="${PDK_LEAF}"/><path class="pdk-n2" d="M18.5 12.5h-4.25a1.75 1.75 0 0 0-1.75 1.75v4.25z"/><path class="pdk-n3" d="M5 6.4h10M5 9.9h6"/>`;
  return g;
}
/* un tratto: le penne a larghezza fissa sono un tracciato col tratto tondo, le altre un contorno pieno; la matita ha la sua grana */
function pdkInkNode(v, it, line) {
  const pen = inkPen(it), col = it.k === 'hi' ? it.c : pdkTint(it.c || '#1c1f1e'), d = inkPath(it), op = INK_ALPHA[pen] ? { opacity: INK_ALPHA[pen] } : {};
  if (INK_LINE.has(pen) || it.poly) return pdkSvg('path', { ...line, ...op, d });
  return pdkSvg('path', { d, fill: pen === 'matita' ? `url(#${inkDefs(col)})` : col, ...op, 'data-id': it.id || '' });
}
const PDK_LEAF = 'M3 1.5h14A1.5 1.5 0 0 1 18.5 3v9.5l-6 6H3A1.5 1.5 0 0 1 1.5 17V3A1.5 1.5 0 0 1 3 1.5z';
const pdkNoteAt = (it) => `translate(${+it.x.toFixed(2)} ${+it.y.toFixed(2)}) rotate(-4 10 10)`;
function pdkLayer(v, r, hi) {
  let s = hi ? r.hi : r.ann; if (s) return s;
  s = pdkSvg('svg', { class: hi ? 'pdv-hi' : 'pdv-ann', viewBox: `0 0 ${v.d.sizes[2 * r.i]} ${v.d.sizes[2 * r.i + 1]}`, preserveAspectRatio: 'none', 'aria-hidden': hi ? 'true' : 'false' });
  if (hi) { r.hi = s; r.el.insertBefore(s, r.marks); } else { r.ann = s; r.el.append(s); }
  return s;
}
const pdkFind = (r, id) => (r.ann && r.ann.querySelector(`[data-id="${id}"]`)) || (r.hi && r.hi.querySelector(`[data-id="${id}"]`)) || null;
/* posa (o rimette) il nodo di una voce al suo posto nella pila */
function pdkPut(v, r, it) {
  const hi = it.k === 'hi', s = pdkLayer(v, r, hi), old = pdkFind(r, it.id), node = pdkNode(v, it);
  if (old) { old.replaceWith(node); return; }
  const list = pdfAnn(v.d, r.i); let next = null;
  for (let k = list.indexOf(it) + 1; k < list.length && !next; k++) if ((list[k].k === 'hi') === hi) next = s.querySelector(`[data-id="${list[k].id}"]`);
  s.insertBefore(node, next || s.querySelector('.pdk-sel'));
}
/* senza `a` ridisegna la pagina; con `a` (un'operazione appena fatta o disfatta) tocca solo i nodi che cambiano */
function pdkPage(v, r, a) {
  const list = pdfAnn(v.d, r.i); if (a && a.op.t === 'swap') a = null;
  if (a && a.op.t === 'set') { for (const [id] of a.op.items) { const it = list.find((x) => x.id === id); if (it) pdkPut(v, r, it); } }
  else if (a && (a.op.t === 'add') !== a.back) { for (const [, it] of a.op.items) pdkPut(v, r, it); }
  else if (a) { for (const [, it] of a.op.items) { const n = pdkFind(r, it.id); if (n) n.remove(); } }
  else { for (const s of [r.hi, r.ann]) if (s) s.replaceChildren(); for (const it of list) pdkLayer(v, r, it.k === 'hi').append(pdkNode(v, it)); }
  if (v.sel && v.sel.i === r.i) pdkSelPaint(v);
  if (v.note && v.note.i === r.i && !list.some((x) => x.id === v.note.id)) pdkNoteOff(v, true);
}

/* ——— la selezione ———
   `v.sel` è { i, id } (una voce, presa con la freccia) o { i, ids } (i segni presi col lazo, con la loro barretta). */
const pdkSelIds = (v) => (!v.sel ? new Set() : v.sel.ids ? new Set(v.sel.ids) : new Set([v.sel.id]));
const pdkSelItems = (v) => { const ids = pdkSelIds(v); return v.sel ? pdfAnn(v.d, v.sel.i).filter((x) => ids.has(x.id)) : []; };
function pdkSelBox(items) { let b = null; for (const it of items) { const q = pdfBox(it); b = b ? [Math.min(b[0], q[0]), Math.min(b[1], q[1]), Math.max(b[2], q[2]), Math.max(b[3], q[3])] : q; } return b; }
function pdkSelPaint(v) {
  if (v.selEl) { v.selEl.remove(); v.selEl = null; }
  const s = v.sel; if (!s) { pdkBarOff(v); return; }
  const r = v.pages.get(s.i) || v.parked.get(s.i), items = pdkSelItems(v);
  if (!items.length) { v.sel = null; pdkBarOff(v); return; }
  if (s.ids && items.length !== s.ids.length) s.ids = items.map((x) => x.id);
  if (!r) return;
  const b = pdkSelBox(items), m = 3 / (v.W[s.i] / v.d.sizes[2 * s.i]);
  v.selEl = pdkSvg('rect', { class: s.ids ? 'pdk-sel pdk-lsel' : 'pdk-sel', x: b[0] - m, y: b[1] - m, width: b[2] - b[0] + 2 * m, height: b[3] - b[1] + 2 * m, rx: m });
  pdkLayer(v, r, false).append(v.selEl);
  if (s.ids) pdkBar(v, items); else pdkBarOff(v);
}
function pdkSelect(v, s) { if (!s && !v.sel) return; if (v.play) v.play.stop(); v.sel = s; pdkSelPaint(v); }
function pdkDelete(v) { const s = v.sel; if (!s) return false; const ids = pdkSelIds(v); v.sel = null; pdkSelPaint(v); pdfDel(v.d, s.i, ids); return true; }

/* ——— il lazo: un giro intorno ai segni li prende tutti; dentro il riquadro si trascinano; un tocco prende un segno solo ——— */
const pdkSamples = (it) => it.pts ? it.pts : it.k === 'line' || it.k === 'arrow' ? [it.x, it.y, (it.x + it.x2) / 2, (it.y + it.y2) / 2, it.x2, it.y2] : it.k === 'note' ? [] : [it.x, it.y, it.x + it.w, it.y, it.x + it.w, it.y + it.h, it.x, it.y + it.h, it.x + it.w / 2, it.y + it.h / 2];
function pdkLasso(v, e, a) {
  const s = v.sel, m = 4 / a.zp;
  if (s && s.i === a.i) { const b = pdkSelBox(pdkSelItems(v)); if (b && a.x >= b[0] - m && a.y >= b[1] - m && a.x <= b[2] + m && a.y <= b[3] + m) { pdkMoveSel(v, e, a); return; } }
  pdkSelect(v, null);
  const r = v.pages.get(a.i); if (!r) return;
  const pts = [a.x, a.y], path = pdkSvg('path', { class: 'ink-loop', d: '' }); pdkLayer(v, r, false).append(path);
  pdkDrag(v, e, (ev) => {
    for (const x of ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]) { const p = pdkAt(v, x, a.i), l = pts.length; if (Math.hypot(p.x - pts[l - 2], p.y - pts[l - 1]) >= 1.5 / a.zp) pts.push(p.x, p.y); }
    path.setAttribute('d', inkLoopPath(inkLoop(pts)));
  }, (cancel) => {
    path.remove(); if (cancel) return;
    if (pts.length < 8) { const it = pdkTop(v, a.i, a.x, a.y, 5 / a.zp); if (it && it.k !== 'note') pdkSelect(v, { i: a.i, ids: [it.id] }); return; }
    const loop = inkLoop(pts), ids = pdfAnn(v.d, a.i).filter((it) => it.k !== 'note' && inkLassoed(loop, pdkSamples(it))).map((it) => it.id);
    if (ids.length) pdkSelect(v, { i: a.i, ids });
  });
}
function pdkMoveSel(v, e, a) {
  const items = pdkSelItems(v), r = v.pages.get(a.i), b = pdkSelBox(items), nodes = r ? items.map((it) => [pdkFind(r, it.id), it.k === 'note' ? ' ' + pdkNoteAt(it) : '']) : [];
  let dx = 0, dy = 0, moved = false;
  const put = (tr) => { for (const [n, base] of nodes) if (n) { if (tr) n.setAttribute('transform', tr + base); else if (base) n.setAttribute('transform', base.trim()); else n.removeAttribute('transform'); } if (v.selEl) { if (tr) v.selEl.setAttribute('transform', tr); else v.selEl.removeAttribute('transform'); } };
  pdkDrag(v, e, (ev) => {
    const p = pdkAt(v, ev, a.i); if (!moved && Math.hypot(p.sx - a.sx, p.sy - a.sy) < 3) return; moved = true;
    dx = clamp(p.x - a.x, -b[0], a.w - b[2]); dy = clamp(p.y - a.y, -b[1], a.h - b[3]);
    put(`translate(${dx.toFixed(2)} ${dy.toFixed(2)})`); pdkBarPlace(v, dx, dy);
  }, (cancel) => {
    put(''); if (cancel || !moved || (!dx && !dy)) { pdkBarPlace(v); return; }
    pdfSet(v.d, a.i, items.map((it) => [it.id, pdfPlace(it), pdfMoved(it, dx, dy)]));
  });
}

/* ——— la barretta del lazo ——— */
function pdkBar(v, items) {
  let el = v.inkBar;
  if (!el) {
    el = v.inkBar = document.createElement('div'); el.className = 'ink-sel'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', 'Segni presi col lazo');
    el.addEventListener('pointerdown', (e) => e.stopPropagation());
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-ink]'); if (b && !b.disabled) pdkBarRun(v, b.dataset.ink, b, e.detail === 0); });
    el.addEventListener('keydown', (e) => {
      /* Esc a strati: prima ferma Riproduci (i segni restano presi), poi lascia i segni */
      if (e.key === 'Escape') { e.stopPropagation(); if (v.play) { v.play.stop(); return; } pdkSelect(v, null); v.scroll.focus({ preventScroll: true }); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); pdkDelete(v); v.scroll.focus({ preventScroll: true }); }
    });
    v.stage.append(el); enter(el);
  }
  const ink = items.filter((x) => x.k !== 'hi' && x.k !== 'cover'), first = ink[0] || items[0];
  const keep = document.activeElement && el.contains(document.activeElement) ? document.activeElement.dataset.ink : null;
  el.innerHTML = inkSelBar(items.length, { color: first.k === 'hi' ? first.c : pdkTint(first.c || '#1c1f1e'), shape: items.some((x) => x.k === 'pen' && !x.poly && inkShape(x.pts)), play: items.some((x) => x.pts), playing: !!v.play });
  inkSelKeep(el, keep);
  pdkBarPlace(v);
}
function pdkBarOff(v) { if (!v.inkBar) return; const el = v.inkBar; v.inkBar = null; if (el.contains(document.activeElement)) v.scroll.focus({ preventScroll: true }); el.remove(); hideTip(); }
/* sopra il riquadro preso, nelle coordinate del palco; dx, dy mentre lo si trascina */
function pdkBarPlace(v, dx = 0, dy = 0) {
  const el = v.inkBar, s = v.sel; if (!el || !s) return;
  const items = pdkSelItems(v), b = items.length && pdkSelBox(items); if (!b) return;
  const zp = v.W[s.i] / v.d.sizes[2 * s.i], X = (x) => pdvX(v, s.i) + (x + dx) * zp - v.scroll.scrollLeft, Y = (y) => v.T[s.i] + (y + dy) * zp - v.scroll.scrollTop;
  const box = [X(b[0]), Y(b[1]), X(b[2]), Y(b[3])]; el.hidden = box[3] < 0 || box[1] > v.ch;
  if (!el.hidden) inkSelPlace(el, box, v.cw, v.ch);
}
function pdkBarRun(v, k, b, kb) {
  const s = v.sel; if (!s) return; const items = pdkSelItems(v);
  if (k === 'del') { pdkDelete(v); v.scroll.focus({ preventScroll: true }); return; }
  if (k === 'play') { pdkReplay(v); return; }
  if (k === 'shape') { pdkToShapes(v); return; }
  /* il colore: un passo solo per tutti i segni; se sono tutti evidenziatori, i colori dell'evidenziatore */
  const allHi = items.every((x) => x.k === 'hi'), cur = (items.find((x) => (x.k === 'hi') === allHi) || {}).c;
  openMenu(b, () => inkColorItems(allHi, cur, allHi ? (c) => c : pdkTint, (c) => {
    pdfSet(v.d, s.i, items.filter((x) => (x.k === 'hi') === allHi && x.k !== 'cover' && x.k !== 'note' && x.c !== c).map((x) => [x.id, { c: x.c }, { c }]));
  }), { label: 'Colore dei segni', keyboard: kb });
}
/* «Trasforma in forma»: i tratti che somigliano a una forma la diventano; gli altri restano come sono */
function pdkToShapes(v) {
  const s = v.sel; if (!s) return; const out = [], ids = new Set();
  let kind = '';
  for (const it of pdkSelItems(v)) { if (it.k !== 'pen' || it.poly) continue; const sh = inkShape(it.pts); if (!sh) continue; ids.add(it.id); out.push(pdkFromShape(sh, inkPen(it), it)); kind = sh.k; }
  if (!ids.size) { toast('Nessun segno somiglia a una forma.'); return; }
  const rest = s.ids.filter((id) => !ids.has(id));
  pdfSwap(v.d, s.i, ids, out); pdkSelect(v, { i: s.i, ids: [...rest, ...out.map((x) => x.id)] });
  toast(out.length === 1 ? `Il segno è diventato ${INK_SHAPE_ONE[kind]}.` : `${out.length} segni sono diventati forme.`);
}
/* Riproduci: i tratti presi tornano a scriversi sul canvas vivo, nell'ordine e al ritmo in cui sono nati */
function pdkReplay(v) {
  if (v.play) { v.play.stop(); return; }
  const s = v.sel, r = s && v.pages.get(s.i); if (!r) return; const i = s.i, list = pdkSelItems(v).filter((it) => it.pts).map((it) => ({ it })); if (!list.length) return;
  const nodes = list.map(({ it }) => pdkFind(r, it.id)).filter(Boolean), c = v.lctx || (v.lctx = v.live.getContext('2d', { desynchronized: true }));
  const paint = (it) => inkPaint(c, it, it.k === 'hi' ? it.c : pdkTint(it.c || '#1c1f1e'), { alpha: it.k === 'hi' ? 0.42 : 1 });
  for (const n of nodes) n.classList.add('pdk-play');
  pdkLiveSize(v); v.live.dataset.k = 'play';
  v.play = inkPlay(list, (k, n, cut) => {
    const [K, ox, oy] = pdkFrame(v, i); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, v.live.width, v.live.height); c.setTransform(K, 0, 0, K, ox, oy);
    for (let j = 0; j < Math.min(k, n); j++) paint(list[j].it); if (cut) paint(cut);
  }, () => {
    for (const n of nodes) n.classList.remove('pdk-play');
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, v.live.width, v.live.height); delete v.live.dataset.k; v.play = null;
    if (v.inkBar && v.sel) pdkBar(v, pdkSelItems(v));
  });
  pdkBar(v, pdkSelItems(v));
}
/* la voce più in alto sotto un punto della pagina */
function pdkTop(v, i, x, y, r) { const l = pdfAnn(v.d, i); for (let k = l.length - 1; k >= 0; k--) if (pdfHit(l[k], x, y, r)) return l[k]; return null; }

/* ——— il puntatore ——— */
/* dov'è il puntatore: la pagina sotto, e il punto in punti di quella pagina */
function pdkAt(v, e, fix) {
  const b = v.scroll.getBoundingClientRect(), sx = e.clientX - b.left, sy = e.clientY - b.top, d = v.d;
  const i = fix !== undefined ? fix : pdvAt(v, v.scroll.scrollTop + sy), w = d.sizes[2 * i], h = d.sizes[2 * i + 1], zp = v.W[i] / w;
  const x = (v.scroll.scrollLeft + sx - pdvX(v, i)) / zp, y = (v.scroll.scrollTop + sy - v.T[i]) / zp;
  return { i, x: clamp(x, 0, w), y: clamp(y, 0, h), zp, w, h, sx, sy, in: x >= 0 && y >= 0 && x <= w && y <= h };
}
/* un gesto: cattura il puntatore finché non lo si alza; `v.g.stop(true)` lo annulla da fuori */
function pdkDrag(v, e, move, up, extra = {}) {
  const el = v.scroll, id = e.pointerId; try { el.setPointerCapture(id); } catch (x) { /* il puntatore non c'è già più */ }
  const mv = (ev) => { if (ev.pointerId === id) move(ev); };
  const end = (ev) => { if (ev.pointerId === id) stop(ev.type === 'pointercancel', ev); };
  function stop(cancel, ev) {
    el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', end); el.removeEventListener('pointercancel', end);
    try { el.releasePointerCapture(id); } catch (x) { /* già lasciato */ }
    v.g = null; delete v.el.dataset.drag; up(cancel, ev);
  }
  el.addEventListener('pointermove', mv); el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  v.g = { stop: (cancel) => stop(cancel, null), ...extra };
}
function pdkDown(v, e) {
  if (v.mode !== 'modifica' || v.d.state !== 'ready' || !v.laid || e.button !== 0 || !e.isPrimary || v.g) return;
  const t = PDF_HAND.tool, a = pdkAt(v, e);
  pdkPopOff(v); closeMenu();
  if (e.pointerType === 'touch' || t === 'hand') { if (e.pointerType !== 'touch') e.preventDefault(); v.scroll.focus({ preventScroll: true }); pdkPan(v, e); return; }
  e.preventDefault(); v.scroll.focus({ preventScroll: true });
  if (v.note) { pdkNoteOff(v); if (t === 'note') return; }
  if (t === 'zoom') { pdvZoomTo(v, v.z * (e.altKey || e.shiftKey ? 1 / 1.5 : 1.5), a.sx, a.sy); return; }
  if (!a.in) { if (t === 'select' || t === 'lasso') pdkSelect(v, null); return; }
  if (t === 'pen' || t === 'hi') pdkStroke(v, e, a);
  else if (t === 'eraser') pdkErase(v, e, a);
  else if (t === 'select') pdkPick(v, e, a);
  else if (t === 'lasso') pdkLasso(v, e, a);
  else if (t === 'note') pdkNoteNew(v, a);
  else pdkShape(v, e, a);
}
function pdkPan(v, e) {
  const x0 = e.clientX, y0 = e.clientY, sl = v.scroll.scrollLeft, st = v.scroll.scrollTop; v.el.dataset.drag = '';
  pdkDrag(v, e, (ev) => { v.scroll.scrollLeft = sl - (ev.clientX - x0); v.scroll.scrollTop = st - (ev.clientY - y0); }, () => {});
}

/* ——— il tratto vivo ———
   Il canvas sta sopra le pagine ed è grande quanto la finestra: `inkLive` aggiunge solo il pezzo nuovo a ogni
   punto, così il costo non cresce con la lunghezza del tratto. Tenendo ferma la penna mezzo secondo il tratto
   diventa la forma che somiglia (Forma automatica) e si posa così alzando la penna; Maiusc lo tiene dritto. */
function pdkLiveSize(v) {
  const on = v.mode === 'modifica' && v.cw > 0, w = on ? Math.round(v.cw * v.dpr) : 0, h = on ? Math.round(v.ch * v.dpr) : 0;
  if (v.live.width !== w || v.live.height !== h) { v.live.width = w; v.live.height = h; }
  v.live.style.width = `${v.cw}px`; v.live.style.height = `${v.ch}px`;
}
/* il sistema di riferimento: punti della pagina → pixel del canvas (cambia se si scorre a metà tratto) */
const pdkFrame = (v, i) => [v.W[i] / v.d.sizes[2 * i] * v.dpr, (pdvX(v, i) - v.scroll.scrollLeft) * v.dpr, (v.T[i] - v.scroll.scrollTop) * v.dpr];
function pdkStroke(v, e, a) {
  const hi = PDF_HAND.tool === 'hi', pen = hi ? 'hi' : INK_HAND.pen, st = inkStyle(hi ? 'hi' : 'pen'), i = a.i, zp = a.zp, min = 0.7 / zp;
  pdkLiveSize(v); v.live.dataset.k = hi ? 'hi' : 'pen';
  const L = inkLive(v.live, pen, st.s, hi ? st.c : pdkTint(st.c)), meter = inkMeter(pen), T = [], frame = () => pdkFrame(v, i);
  let straight = false, moved = false, shape = null;
  const push = (p, ev) => { const [f, t] = meter(p.x, p.y, ev); L.add(p.x, p.y, f); T.push(t); };
  /* la penna ferma: se il tratto somiglia a una forma, la forma prende il suo posto (l'evidenziatore si raddrizza soltanto) */
  const hold = inkHold(() => {
    if (straight || shape || L.P.length < 6) return; const sh = inkShape(L.P);
    if (!sh || (hi && sh.k !== 'line' && sh.k !== 'arrow')) return;
    shape = hi ? { k: 'line', x: sh.x, y: sh.y, x2: sh.x2, y2: sh.y2 } : sh;
    L.shape(frame(), inkShapePath(shape)); v.live.dataset.shape = '';
  });
  push(a, e); L.draw(frame(), true); hold.move(e.clientX, e.clientY);
  pdkDrag(v, e, (ev) => {
    if (shape) return;   /* la forma è presa: si posa alzando la penna */
    const evs = ev.getCoalescedEvents ? ev.getCoalescedEvents() : null, was = straight; straight = ev.shiftKey; hold.move(ev.clientX, ev.clientY);
    if (straight) { const p = pdkAt(v, ev, i), f0 = L.F[0], t = meter(p.x, p.y, ev)[1]; L.reset([L.P[0], L.P[1], p.x, p.y], [f0, f0]); T.length = 1; T.push(t); moved = true; L.draw(frame(), true); return; }
    let add = false;
    for (const x of evs && evs.length ? evs : [ev]) {
      const p = pdkAt(v, x, i), l = L.P.length; if (l / 2 >= INK_MAX.points) break;
      if (Math.hypot(p.x - L.P[l - 2], p.y - L.P[l - 1]) < min) continue; push(p, x); add = true;
    }
    if (add) { moved = true; L.draw(frame(), was); }
  }, (cancel) => {
    hold.stop(); delete v.live.dataset.shape;
    if (!cancel) {
      if (shape) pdfAdd(v.d, i, pdkFromShape(shape, pen, st));
      else pdfAdd(v.d, i, { k: hi ? 'hi' : 'pen', ...(hi ? {} : { pen }), c: st.c, s: st.s, ...inkFinish(L.P, INK_LINE.has(pen) ? null : L.F, T, 0.35 / zp, straight || !moved) });
    }
    L.clear();   /* il tracciato SVG è già sulla pagina: nello stesso compito il canvas si svuota */
  }, { redraw: () => (shape ? L.shape(frame(), inkShapePath(shape)) : L.draw(frame(), true)) });
}
/* una forma riconosciuta diventa la voce del PDF che le somiglia: rettangolo, ellisse, linea, freccia;
   il triangolo e il poligono restano un tratto chiuso a larghezza fissa */
function pdkFromShape(sh, pen, st) {
  const r = (x) => +x.toFixed(2), c = st.c, s = pen === 'hi' ? st.s : clamp(st.s, 1, 6);
  if (pen === 'hi') return { k: 'hi', c, s, pts: [sh.x, sh.y, sh.x2, sh.y2].map(r) };
  if (sh.k === 'rect' || sh.k === 'ellipse') return { k: sh.k, c, s, x: r(sh.x), y: r(sh.y), w: r(sh.w), h: r(sh.h) };
  if (sh.k === 'line' || sh.k === 'arrow') return { k: sh.k, c, s, x: r(sh.x), y: r(sh.y), x2: r(sh.x2), y2: r(sh.y2) };
  return { k: 'pen', pen, poly: true, c, s, pts: sh.pts.map(r) };
}

/* ——— la gomma: toglie i segni interi che tocca; finché non alzi, sono solo attenuati ——— */
function pdkErase(v, e, a) {
  const gone = new Map();
  const at = (p) => {
    if (!p.in) return; const l = pdfAnn(v.d, p.i), r = v.pages.get(p.i), set = gone.get(p.i) || new Set();
    for (const it of l) if (!set.has(it.id) && pdfHit(it, p.x, p.y, 7 / p.zp)) { set.add(it.id); gone.set(p.i, set); const n = r && pdkFind(r, it.id); if (n) n.classList.add('pdk-out'); }
  };
  at(a);
  pdkDrag(v, e, (ev) => { for (const x of ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev]) at(pdkAt(v, x)); }, (cancel) => {
    for (const [i, set] of gone) { if (cancel) { const r = v.pages.get(i); if (r) for (const id of set) { const n = pdkFind(r, id); if (n) n.classList.remove('pdk-out'); } } else pdfDel(v.d, i, set); }
  });
}

/* ——— le forme e la copertura: si tirano da un angolo all'altro; Maiusc le tiene regolari ——— */
function pdkShape(v, e, a) {
  const t = PDF_HAND.tool, i = a.i, r = v.pages.get(i), st = t === 'cover' ? PDF_HAND.style.cover : PDF_HAND.style.shape, flat = t === 'line' || t === 'arrow'; if (!r) return;
  const it = flat ? { k: t, c: st.c, s: st.s, x: a.x, y: a.y, x2: a.x, y2: a.y } : t === 'cover' ? { k: t, c: st.c, x: a.x, y: a.y, w: 0, h: 0 } : { k: t, c: st.c, s: st.s, x: a.x, y: a.y, w: 0, h: 0 };
  let node = null;
  pdkDrag(v, e, (ev) => {
    const p = pdkAt(v, ev, i); let dx = p.x - a.x, dy = p.y - a.y;
    if (flat) { if (ev.shiftKey) { const ang = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * Math.PI / 4, l = Math.hypot(dx, dy); dx = l * Math.cos(ang); dy = l * Math.sin(ang); } it.x2 = clamp(a.x + dx, 0, a.w); it.y2 = clamp(a.y + dy, 0, a.h); }
    else { if (ev.shiftKey && t !== 'cover') { const m = Math.min(Math.abs(dx), Math.abs(dy)); dx = Math.sign(dx) * m; dy = Math.sign(dy) * m; } it.x = Math.min(a.x, a.x + dx); it.y = Math.min(a.y, a.y + dy); it.w = Math.abs(dx); it.h = Math.abs(dy); }
    const n = pdkNode(v, it); n.classList.add('pdk-draft'); if (node) node.replaceWith(n); else pdkLayer(v, r, false).append(n); node = n;
  }, (cancel) => {
    if (node) node.remove();
    const big = flat ? Math.hypot(it.x2 - it.x, it.y2 - it.y) : Math.max(it.w, it.h);
    if (!cancel && big * a.zp >= 4) pdfAdd(v.d, i, it);
  });
}

/* ——— prendere e spostare ——— */
function pdkPick(v, e, a) {
  const it = pdkTop(v, a.i, a.x, a.y, 5 / a.zp);
  if (!it) { pdkSelect(v, null); return; }
  pdkSelect(v, { i: a.i, id: it.id });
  const r = v.pages.get(a.i), node = r && pdkFind(r, it.id), b = pdfBox(it), base = it.k === 'note' ? ' ' + pdkNoteAt(it) : ''; let dx = 0, dy = 0, moved = false;
  pdkDrag(v, e, (ev) => {
    const p = pdkAt(v, ev, a.i); if (!moved && Math.hypot(p.sx - a.sx, p.sy - a.sy) < 3) return; moved = true;
    dx = clamp(p.x - a.x, -b[0], a.w - b[2]); dy = clamp(p.y - a.y, -b[1], a.h - b[3]);
    const tr = `translate(${dx.toFixed(2)} ${dy.toFixed(2)})`; if (node) node.setAttribute('transform', tr + base); if (v.selEl) v.selEl.setAttribute('transform', tr);
  }, (cancel) => {
    if (cancel || !moved || (!dx && !dy)) { if (node) { if (base) node.setAttribute('transform', base.trim()); else node.removeAttribute('transform'); } if (v.selEl) v.selEl.removeAttribute('transform'); if (!cancel && !moved && it.k === 'note') pdkNoteOpen(v, a.i, it.id); return; }
    pdfSet(v.d, a.i, [[it.id, pdfPlace(it), pdfMoved(it, dx, dy)]]);
  });
}

/* ——— le note: un foglietto piccolo sulla pagina e lo stesso foglietto, grande, accanto ———
   Il foglietto aperto è il post-it: ha il colore del segno, l'angolo piegato, la fascia della colla in alto;
   ci si scrive sopra direttamente. In basso i sei colori: cambiarlo ricolora il segno e diventa il colore
   delle prossime note. */
function pdkNoteNew(v, a) {
  const hit = pdkTop(v, a.i, a.x, a.y, 4 / a.zp);
  if (hit && hit.k === 'note') { pdkNoteOpen(v, a.i, hit.id); return; }
  const it = pdfAdd(v.d, a.i, { k: 'note', x: clamp(a.x - PDF_NOTE / 2, 0, a.w - PDF_NOTE), y: clamp(a.y - PDF_NOTE / 2, 0, a.h - PDF_NOTE), text: '', c: PDF_HAND.style.note.c });
  pdkNoteOpen(v, a.i, it.id, true);
}
function pdkNoteOpen(v, i, id, fresh) {
  if (v.note) pdkNoteOff(v);
  const it = pdfAnn(v.d, i).find((x) => x.id === id); if (!it) return;
  const edit = v.mode === 'modifica', col = it.c || 'giallo', el = document.createElement('div'); el.className = 'pdk-note'; el.dataset.pn = col; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', `Nota a pagina ${i + 1}`);
  el.innerHTML = `<div class="pdk-nh"><span>p. ${i + 1}</span>${edit ? `<button type="button" class="pdk-nb" data-pdk-note="del" aria-label="Elimina la nota" data-tip="Elimina la nota">${ic('trash', 14)}</button>` : ''}<button type="button" class="pdk-nb" data-pdk-note="close" aria-label="Chiudi" data-tip="Chiudi|Esc">${ic('close', 14)}</button></div>`
    + (edit ? '<textarea rows="1" placeholder="Scrivi qui la nota…" aria-label="Testo della nota" spellcheck="false"></textarea>' : `<div class="pdk-nt${it.text ? '' : ' none'}">${it.text ? esc(it.text) : 'Nota vuota.'}</div>`)
    + (edit ? `<div class="pdk-nf" role="group" aria-label="Colore del foglietto">${PDK_NOTE.map(([c, t]) => `<button type="button" class="pdk-nc" data-c="${c}" data-pn="${c}" aria-pressed="${c === col}" aria-label="${t}" data-tip="${t}"></button>`).join('')}</div>` : '');
  const ta = $('textarea', el), grow = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(260, ta.scrollHeight)}px`; };
  v.note = { i, id, el, fresh: !!fresh, ta }; if (ta) ta.value = it.text || '';
  v.stage.append(el); if (ta) grow(); pdkNotePlace(v);
  /* nasce dal segno: si apre dal suo angolo, raddrizzandosi */
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `scale(${0.86 + 0.14 * t}) rotate(${-3 * (1 - t)}deg)` }));
  if (ta) ta.addEventListener('input', () => { grow(); pdkNotePlace(v); });
  el.addEventListener('click', (e) => {
    const c = e.target.closest('.pdk-nc'), b = e.target.closest('[data-pdk-note]'), n = v.note;
    if (c) {   /* il colore: una nota appena posata non ha ancora storia, le altre lo cambiano con un passo che si annulla */
      const now = pdfAnn(v.d, n.i).find((x) => x.id === n.id), to = c.dataset.c; if (!now) return;
      if ((now.c || 'giallo') !== to) { if (n.fresh) { now.c = to; const r = v.pages.get(n.i); if (r) pdkPut(v, r, now); } else pdfSet(v.d, n.i, [[n.id, { c: now.c || 'giallo' }, { c: to }]]); }
      el.dataset.pn = to; for (const x of $$('.pdk-nc', el)) x.setAttribute('aria-pressed', String(x === c));
      PDF_HAND.style.note.c = to; pdkAll(); if (e.detail && n.ta) n.ta.focus({ preventScroll: true });   /* col mouse si torna a scrivere; dalla tastiera si resta sui colori */
      return;
    }
    if (!b) return;
    if (b.dataset.pdkNote === 'del') { pdkNoteOff(v, true); if (n.fresh) pdfRetract(v.d, n.id); else pdfDel(v.d, n.i, new Set([n.id])); } else pdkNoteOff(v);
    v.scroll.focus({ preventScroll: true });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); pdkNoteOff(v); v.scroll.focus({ preventScroll: true }); } else e.stopPropagation(); });
  if (ta) ta.focus({ preventScroll: true });
}
/* chiude il foglietto e scrive ciò che c'è: una nota appena posata e lasciata vuota non è mai esistita */
function pdkNoteOff(v, drop) {
  const n = v.note; if (!n) return; v.note = null; n.el.remove(); hideTip();
  if (drop || !n.ta) return;
  const it = pdfAnn(v.d, n.i).find((x) => x.id === n.id), text = n.ta.value.trim(); if (!it) return;
  if (n.fresh) { if (!text) pdfRetract(v.d, n.id); else it.text = text; }
  else if (text !== (it.text || '')) pdfSet(v.d, n.i, [[n.id, { text: it.text || '' }, { text }]]);
}
function pdkNotePlace(v) {
  const n = v.note, it = n && pdfAnn(v.d, n.i).find((x) => x.id === n.id); if (!it) return;
  const zp = v.W[n.i] / v.d.sizes[2 * n.i], x = pdvX(v, n.i) + it.x * zp - v.scroll.scrollLeft, y = v.T[n.i] + it.y * zp - v.scroll.scrollTop, s = PDF_NOTE * zp, w = n.el.offsetWidth, h = n.el.offsetHeight;
  if (y + s < -v.ch * 0.5 || y > v.ch * 1.5) { pdkNoteOff(v); return; }   /* il segno è lontano: il foglietto non resta appeso al bordo */
  const bar = v.mode === 'modifica' ? 60 : 8, L = PDF_HAND.side === 'sinistra' ? bar : 8, R = PDF_HAND.side === 'destra' ? bar : 8;   /* il foglietto non finisce sotto l'astuccio */
  const right = x + s + 8 + w <= v.cw - R || x - 8 - w < L, left = clamp(right ? x + s + 8 : x - 8 - w, L, Math.max(L, v.cw - w - R)), top = clamp(y - 4, 8, Math.max(8, v.ch - h - 8));
  n.el.style.left = `${left}px`; n.el.style.top = `${top}px`; n.el.style.transformOrigin = `${(x + s / 2 - left).toFixed(1)}px ${(y + s / 2 - top).toFixed(1)}px`;
}
function pdkFollow(v) { if (v.g && v.g.redraw) v.g.redraw(); if (v.note) pdkNotePlace(v); if (v.inkBar) pdkBarPlace(v); }

/* ——— annulla, ripeti, i tasti ——— */
function pdkHist(v, op) {
  if (!op) return; const st = v.scroll.scrollTop;
  if (v.T[op.i] + v.H[op.i] < st + 40 || v.T[op.i] > st + v.ch - 40) pdvGo(v, op.i);   /* si va a vedere che cosa è cambiato */
}
function pdkUndo(v) { pdkNoteOff(v); pdkHist(v, pdfUndo(v.d)); }
function pdkRedo(v) { pdkNoteOff(v); pdkHist(v, pdfRedo(v.d)); }
function pdkKey(v, e) {
  if (v.mode !== 'modifica') { if (e.key === 'Escape' && v.note) { pdkNoteOff(v); return true; } return false; }
  const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
  if (mod && k === 'z') { if (e.shiftKey) pdkRedo(v); else pdkUndo(v); return true; }
  if (mod && k === 'y') { pdkRedo(v); return true; }
  if (mod || e.altKey) return false;
  if (e.key === 'Escape') { if (v.play) v.play.stop(); else if (v.pop) pdkPopOff(v); else if (v.note) pdkNoteOff(v); else if (v.sel) pdkSelect(v, null); else return false; return true; }
  if (e.key === 'Delete' || e.key === 'Backspace') return pdkDelete(v);
  if (e.target.closest('button') && (e.key === ' ' || e.key === 'Enter')) return false;
  const t = { v: e.shiftKey ? 'lasso' : 'select', h: 'hand', z: 'zoom', p: e.shiftKey ? 'hi' : 'pen', e: 'eraser', r: 'rect', o: 'ellipse', l: e.shiftKey ? 'arrow' : 'line', n: 'note', c: 'cover' }[k];
  if (!t) return false; pdkTool(v, t); return true;
}

/* ——— accendere e spegnere ——— */
function pdkMode(v) {
  const on = v.mode === 'modifica';
  if (v.g) v.g.stop(true); pdkPopOff(v); pdkNoteOff(v); pdkSelect(v, null); pdkLiveSize(v);
  if (on) {
    const s = getSelection(); if (s && v.el.contains(s.anchorNode)) s.removeAllRanges();
    v.dock.hidden = false; pdkPaint(v);
    if (!v.dock.hidden) pdkEnter(v);
  } else {
    if (v._fb) v._fb.sync();
    if (!v.dock.hidden) done(tween(v.dock, [{ opacity: 1 }, { opacity: 0 }], 110), () => { if (v.mode !== 'modifica') v.dock.hidden = true; });
  }
}
/* la vista si spegne (il foglio mostra altro): niente gesti a metà, niente foglietti appesi */
function pdkQuiet(v) { if (v.g) v.g.stop(true); if (v.play) v.play.stop(); pdkPopOff(v); pdkNoteOff(v); if (v.live.width) { v.live.width = 0; v.live.height = 0; } }
function pdkWire(v) {
  v.scroll.addEventListener('pointerdown', (e) => pdkDown(v, e));
  v.dock.addEventListener('click', (e) => pdkDockClick(v, e));
  v.dock.addEventListener('pointerdown', (e) => pdkGrip(v, e));
  /* la pressione lunga (o il tasto destro) su una famiglia la apre senza cambiare strumento */
  v.dock.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.pdk-fam'); v.held = false; if (!b || e.button !== 0) return;
    const t = setTimeout(() => { v.held = true; pdkFamilyMenu(v, b, false); }, PDK_HOLD), off = () => { clearTimeout(t); removeEventListener('pointerup', off, true); removeEventListener('pointercancel', off, true); };
    addEventListener('pointerup', off, true); addEventListener('pointercancel', off, true);
  });
  v.dock.addEventListener('contextmenu', (e) => { const b = e.target.closest('.pdk-fam'); if (b) { e.preventDefault(); pdkFamilyMenu(v, b, false); } });
  /* in Visualizzazione le note si leggono con un clic sul segno */
  v.space.addEventListener('click', (e) => { const n = e.target.closest('.pdk-n'); if (!n || v.mode !== 'visualizzazione') return; const pg = n.closest('.pdv-page'); pdkNoteOpen(v, Number(pg.dataset.n) - 1, n.dataset.id); });
  /* un clic fuori chiude colore e spessore */
  v.el.addEventListener('pointerdown', (e) => { if (v.pop && !v.pop.contains(e.target) && !(v.popBy && v.popBy.contains(e.target)) && !v.dock.contains(e.target)) pdkPopOff(v); if (v.note && v.mode === 'visualizzazione' && !v.note.el.contains(e.target) && !e.target.closest('.pdk-n')) pdkNoteOff(v); }, true);
}
