/* ——— le immagini: la vista nel pannello, lo zoom, la lightbox ———
   Rifà image-view.ts e zoom-view.ts (editors/media) e ui/lightbox.ts di Fub. I conti della camera e i gesti sono quelli
   di zoom-view.ts, uguali: fitScale (palco meno 16 px per lato, mai oltre il 100 %), clampPan (sul palco intero),
   zoomAt (il punto sotto il puntatore resta fermo), un quarto di giro alla volta, la rotella (0,0015, 0,01 col Ctrl,
   le righe valgono 16), il doppio clic, i tasti (+ − 0 1 R, le frecce di 48 px, Invio), il ResizeObserver che riadatta
   finché si segue il palco, l'orientamento EXIF (rotazione e specchio della foto, non dell'utente).
   Le differenze, ognuna col suo perché:
   · la barra è una .gbar in alto, come il PDF e il disegno: i comandi stanno dove l'occhio li cerca negli altri visori.
     Nell'app la .zoom-bar sta sotto, con sei bottoni a testo che in un pannello stretto non entrano.
   · «1:1» e i fondi stanno nel riquadro dello zoom (come nel PDF), e c'è Riempi: l'immagine copre il palco, utile per
     un ritratto in un pannello largo; come Adatta, segue il palco.
   · il fondo delle trasparenze si sceglie fra tre campioni con il nome, invece del bottone ◩ che gira: si vede prima
     che cosa si sceglie. Resta per immagine.
   · il navigatore: in basso a destra, quando l'immagine è ingrandita e durante i gesti; dice dove sei e si trascina.
   · gli stati: l'attesa (dopo 120 ms, con la sagoma dell'immagine al posto dove arriverà), il file rotto e il formato
     che Fub non sa mostrare hanno ciascuno il suo perché e i suoi rimedi; nell'app sono una riga di testo.
   · il menu, col tasto destro e col bottone ⋯: copiare l'immagine o il collegamento, la vista, aprire fuori.
   · la barra destra ha la scheda Immagine: i dati della foto (EXIF, i voti della libreria) e le note che la mostrano.
   · la lightbox ha le sorelle (le immagini della cartella, o le figure della nota), la striscia, le frecce, il gesto
     di scorrere, e si apre dalla figura con un FLIP. Nell'app è un .modale con un'immagine sola.
   · la misura si fa con width e height invece di scale(): l'anello di 1 px e il raggio restano nitidi a ogni zoom.
     Nell'app si può tenere scale() dividendo bordo e raggio per la scala, come fa già con la scacchiera.
   Nomi: .imv-* (il prefisso che l'editor non usa). Niente style="…" nelle stringhe: le misure vanno con setProperty. */

Object.assign(I, {
  rotate: ['M19.25 12A7.25 7.25 0 1 1 12 4.75a7.85 7.85 0 0 1 5.43 2.2l1.82 1.8', 'M19.25 4.75v4h-4'],
  'img-one': [PANEL, 'M8 10.5l1.5-1.25v6', 'M14.5 10.5l1.5-1.25v6', dot(12, 11.25, 0.5) + dot(12, 14.25, 0.5)],
  'img-fill': [PANEL, 'M8 12h8', 'M10.5 9.5L8 12l2.5 2.5', 'M13.5 9.5L16 12l-2.5 2.5'],
  copy: ['M8.75 8.75h9.5a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-9.5a1 1 0 0 1-1-1v-9.5a1 1 0 0 1 1-1z', 'M15.25 5.25v-.5a1 1 0 0 0-1-1h-9.5a1 1 0 0 0-1 1v9.5a1 1 0 0 0 1 1h.5'],
  'open-with': [BOX, 'M14.5 4.5h5v5', 'M19.5 4.5l-7 7'],
  reveal: [FOLDER, 'M9.5 13.25h5', 'M12.5 11l2.25 2.25-2.25 2.25'],
  info: [RING, 'M12 11v5', dot(12, 8, 0.6)],
});

const IMV = { MIN: 0.05, MAX: 32, STEP: 1.25, PAN: 48, MARGIN: 16, PRESETS: [25, 50, 100, 200, 400], WAIT: 120, NAV: 1600, NAV_W: 120, NAV_H: 90 };
/* le immagini del vault: ciò che l'host legge dall'intestazione del file (formato, misure, peso, EXIF, XMP) */
const IMG = {
  'img-barche': { name: 'Le barche.jpg', src: 'opere/barche.jpg', fmt: 'JPEG', w: 1600, h: 1200, kb: 169,
    exif: [['Macchina', 'Fujifilm X-T5'], ['Obiettivo', 'XF 23 mm f/2'], ['Esposizione', 'f/8 · 1/60 s · ISO 200'], ['Scattata', '18 novembre 2026, 10:42'], ['Luogo', 'Museo Rossi, sala 4'], ['Autrice', 'Sara Ferri']],
    lib: { stars: 4, label: ['Verde', 'green'], words: ['mostra', 'olio', 'prestito'] } },
  'img-ritratto': { name: 'Ritratto di S.jpg', src: 'opere/ritratto.jpg', fmt: 'JPEG', w: 1200, h: 1600, kb: 139,
    exif: [['Macchina', 'Fujifilm X-T5'], ['Obiettivo', 'XF 33 mm f/1,4'], ['Esposizione', 'f/5,6 · 1/30 s · ISO 400'], ['Scattata', '18 novembre 2026, 11:05'], ['Luogo', 'Museo Rossi, sala 2'], ['Autrice', 'Sara Ferri']],
    lib: { stars: 3, label: null, words: ['mostra', 'ritratto'] } },
  'img-porto': { name: 'Veduta del porto.jpg', src: 'opere/porto.jpg', fmt: 'JPEG', w: 1800, h: 1200, kb: 65, scan: true, lib: { stars: 0, label: null, words: [] } },
  'img-logo': { name: 'Logo della mostra.png', src: 'opere/logo.png', fmt: 'PNG', w: 1200, h: 600, kb: 45, alpha: true },
  'img-heic': { name: 'Sala, lato nord.heic', fmt: 'HEIC', kb: 2355, fail: 'heic' },
  'img-rotta': { name: 'Etichetta.png', src: 'data:image/png;base64,iVBORw0KGgo=', fmt: 'PNG', kb: 12, bad: true },
};
const IMG_ORDER = Object.keys(IMG);
const IMV_HOLD = new Set();   /* il banco ferma il caricamento di queste, per fotografare l'attesa */
const IMV_BACK = new Map();   /* il fondo sotto le trasparenze, per immagine */
/* il tono della scacchiera, per immagine: un logo a inchiostro scuro sparisce sulle caselle scure, uno bianco su quelle
   chiare. Si guarda una volta sola la luce media dei pixel pieni, su 48 × 48; 'light' vuol dire caselle chiare. Nei casi
   misti, o se il file non si lascia leggere (tela «sporcata» da un'altra origine), resta '' e si segue il tema. */
const IMV_TONE = new Map();
function imvTone(id, pic) {
  if (IMV_TONE.has(id)) return IMV_TONE.get(id);
  let tone = '';
  try {
    const c = document.createElement('canvas'); c.width = c.height = 48;
    const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(pic, 0, 0, 48, 48);
    const d = x.getImageData(0, 0, 48, 48).data; let sum = 0, wt = 0;
    for (let i = 0; i < d.length; i += 4) { const a = d[i + 3] / 255; if (a < 0.5) continue; sum += a * (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255; wt += a; }
    if (wt > 24) { const L = sum / wt; tone = L < 0.42 ? 'light' : L > 0.66 ? 'dark' : ''; }
  } catch { tone = ''; }
  IMV_TONE.set(id, tone); return tone;
}
const imvToneAttr = (id) => (IMG[id] && IMG[id].alpha ? ` data-alpha=""${IMV_TONE.get(id) ? ` data-tone="${IMV_TONE.get(id)}"` : ''}` : '');
/* le miniature della striscia prendono il tono appena il loro file è decodificato, senza aspettare che l'immagine sia
   aperta: il conto è lo stesso, e la cache lo fa una volta sola */
function imvToneThumbs(root) {
  for (const im of $$('img[data-alpha]:not([data-tone])', root)) {
    const id = im.dataset.id; if (!id) continue;
    im.decode().then(() => { const t = imvTone(id, im); if (t) im.dataset.tone = t; }, () => {});
  }
}
const imvKB = (kb) => (kb >= 1000 ? `${(kb / 1024).toFixed(1).replace('.', ',')} MB` : `${kb} kB`);
const imvSized_ = (m) => !!(m.w && !m.fail && !m.bad);
const imgMeta = (id) => { const m = IMG[id]; return [m.fmt, imvSized_(m) ? `${m.w} × ${m.h} px` : '', imvKB(m.kb)].filter(Boolean).join(' · '); };
for (const id in IMG) if (typeof N !== 'undefined' && N[id]) N[id].info = imgMeta(id);

/* ——— la camera: i conti di zoom-view.ts ——— */
const imvTurned = (m, rot) => (rot % 180 ? { w: m.h, h: m.w } : { w: m.w, h: m.h });
const imvClampS = (s) => clamp(s, IMV.MIN, IMV.MAX);
function imvFitScale(v, rot, limit = 1) {
  const t = imvTurned(v.m, rot);
  return imvClampS(Math.min(limit, Math.max(1, v.W - 2 * IMV.MARGIN) / t.w, Math.max(1, v.H - 2 * IMV.MARGIN) / t.h));
}
function imvFillScale(v, rot) { const t = imvTurned(v.m, rot); return imvClampS(Math.max(v.W / t.w, v.H / t.h)); }
function imvClampPan(v, s) {
  const t = imvTurned(v.m, s.rotation), lim = (ext, room, val) => { const spare = (ext * s.scale - room) / 2; return spare <= 0 ? 0 : clamp(val, -spare, spare); };
  return { ...s, x: lim(t.w, v.W, s.x), y: lim(t.h, v.H, s.y) };
}
function imvZoomAt(v, s, f, at = { x: 0, y: 0 }) {
  const scale = imvClampS(s.scale * f), k = scale / s.scale;
  return imvClampPan(v, { ...s, scale, x: at.x - (at.x - s.x) * k, y: at.y - (at.y - s.y) * k });
}
const imvR = (n) => Math.round(n * 100) / 100;
const imvIsZoomed = (v) => v.ready && v.s.scale > imvFitScale(v, v.s.rotation) + 1e-6;
function imvPaint(v, s = v.s) {
  if (!v.ready) return;
  const st = v.pic.style;
  st.setProperty('width', `${imvR(v.m.w * s.scale)}px`); st.setProperty('height', `${imvR(v.m.h * s.scale)}px`);
  st.setProperty('transform', `translate(-50%, -50%) translate(${imvR(s.x)}px, ${imvR(s.y)}px) rotate(${imvR(s.rotation)}deg)${v.mir ? ' scaleX(-1)' : ''}`);
  const z = imvIsZoomed(v); v.stage.dataset.zoomed = String(z);
  v.stage.toggleAttribute('data-px', s.scale >= 4);   /* da vicino i pixel si vedono come sono */
  if (!z) delete v.nav.dataset.show;
  imvNavPaint(v, s);
  if (v.bar) imvBarPaint(v);
}
/* va a uno stato: subito, o con la molla dal punto che si vede (cambiare idea a metà corsa non fa salti) */
function imvGo(v, next, anim) {
  next = imvClampPan(v, next);
  if (v.stop) { v.stop(); v.stop = null; }
  const from = v.shown || v.s; v.s = next; v.shown = null;
  if (!anim || reduced() || !v.ready) { imvPaint(v, next); return; }
  let dr = ((next.rotation - from.rotation) % 360 + 540) % 360 - 180; if (dr === -180) dr = 180;
  const ratio = next.scale / from.scale;
  v.stop = runSpring('snap', 0, 1, (t) => {
    v.shown = { scale: from.scale * Math.pow(ratio, t), x: from.x + (next.x - from.x) * t, y: from.y + (next.y - from.y) * t, rotation: from.rotation + dr * t };
    imvPaint(v, v.shown);
  }, () => { v.stop = null; v.shown = null; imvPaint(v, v.s); });
}
/* un gesto prende l'immagine dove si trova adesso */
function imvGrab(v) { if (!v.stop) return; v.stop(); v.stop = null; if (v.shown) { v.s = imvClampPan(v, { ...v.shown, rotation: v.s.rotation }); v.shown = null; imvPaint(v); } }
function imvFit(v, anim) { if (!v.ready) return; v.follow = 'fit'; imvGo(v, { scale: imvFitScale(v, v.s.rotation), x: 0, y: 0, rotation: v.s.rotation }, anim); }
function imvFill(v, anim) { if (!v.ready) return; v.follow = 'fill'; imvGo(v, { scale: imvFillScale(v, v.s.rotation), x: 0, y: 0, rotation: v.s.rotation }, anim); }
function imvActual(v, anim) { if (!v.ready) return; v.follow = null; imvGo(v, { ...v.s, scale: 1, x: 0, y: 0 }, anim); }
function imvZoom(v, f, at, anim) { if (!v.ready) return; v.follow = null; imvGo(v, imvZoomAt(v, v.s, f, at), anim); }
function imvTo(v, scale, anim) { imvZoom(v, scale / v.s.scale, undefined, anim); }
function imvRotate(v) {
  if (!v.ready) return;
  const r = (v.s.rotation + 90) % 360;
  if (v.follow === 'fit') imvGo(v, { scale: imvFitScale(v, r), x: 0, y: 0, rotation: r }, true);
  else if (v.follow === 'fill') imvGo(v, { scale: imvFillScale(v, r), x: 0, y: 0, rotation: r }, true);
  else imvGo(v, { ...v.s, rotation: r }, true);
  imvSay(v, r ? `Vista ruotata di ${r}°` : 'Vista dritta');
}
function imvPan(v, dx, dy) {
  if (!v.ready) return;
  const n = imvClampPan(v, { ...v.s, x: v.s.x + dx, y: v.s.y + dy });
  if (n.x === v.s.x && n.y === v.s.y) return;
  v.follow = null; imvGo(v, n, true); imvNudge(v);
}
function imvSized(v) {
  const W = v.stage.clientWidth, H = v.stage.clientHeight; if (!W || !H) return;
  if (W === v.W && H === v.H) return;
  v.W = W; v.H = H;
  if (!v.ready) { imvSkel(v); return; }
  if (v.follow === 'fit') imvFit(v, false); else if (v.follow === 'fill') imvFill(v, false); else imvGo(v, v.s, false);
}
const imvAtXY = (v, cx, cy) => { const r = v.stage.getBoundingClientRect(); return { x: cx - r.left - r.width / 2, y: cy - r.top - r.height / 2 }; };
const imvPct = (v) => Math.round(v.s.scale * 100);
function imvSay(v, t) { v.live.textContent = t || `Zoom ${imvPct(v)}%`; }

/* ——— il navigatore: la foto piccola e il riquadro di ciò che si vede ——— */
function imvNavPaint(v, s) {
  const t = imvTurned(v.m, s.rotation), k = Math.min(IMV.NAV_W / t.w, IMV.NAV_H / t.h), nw = t.w * k, nh = t.h * k;
  const ni = v.navIn.style, np = v.navPic.style, nb = v.navBox.style;
  ni.setProperty('width', `${imvR(nw)}px`); ni.setProperty('height', `${imvR(nh)}px`);
  np.setProperty('width', `${imvR(v.m.w * k)}px`); np.setProperty('height', `${imvR(v.m.h * k)}px`);
  np.setProperty('transform', `translate(-50%, -50%) rotate(${imvR(s.rotation)}deg)${v.mir ? ' scaleX(-1)' : ''}`);
  const bw = t.w * s.scale, bh = t.h * s.scale, left = v.W / 2 + s.x - bw / 2, top = v.H / 2 + s.y - bh / 2;
  const x0 = o01(-left / bw), x1 = o01((v.W - left) / bw), y0 = o01(-top / bh), y1 = o01((v.H - top) / bh);
  nb.setProperty('left', `${imvR(x0 * nw)}px`); nb.setProperty('top', `${imvR(y0 * nh)}px`);
  nb.setProperty('width', `${imvR((x1 - x0) * nw)}px`); nb.setProperty('height', `${imvR((y1 - y0) * nh)}px`);
}
function imvNudge(v) {
  if (!imvIsZoomed(v)) return;
  v.nav.dataset.show = ''; clearTimeout(v.navT);
  v.navT = setTimeout(() => { if (!v.navHover && !v.navDrag) delete v.nav.dataset.show; }, IMV.NAV * SLOW);
}
function imvNavTo(v, e) {
  const r = v.navIn.getBoundingClientRect(), fx = o01((e.clientX - r.left) / r.width), fy = o01((e.clientY - r.top) / r.height);
  const t = imvTurned(v.m, v.s.rotation);
  v.follow = null; imvGo(v, { ...v.s, x: t.w * v.s.scale * (0.5 - fx), y: t.h * v.s.scale * (0.5 - fy) }, false);
}

/* ——— il palco, uguale nel pannello e nella lightbox ———
   o: { host (dove si posano i riquadri), bar (i bottoni data-imv), pane, lb, enter, swipe, bg, panel, status } */
function imvCore(id, o) {
  const m = IMG[id], body = document.createElement('div');
  body.className = 'imv-body'; body.dataset.status = 'loading';
  body.innerHTML = `<div class="imv-stage" tabindex="0" role="img" aria-roledescription="immagine ingrandibile" aria-label="${esc(imvSized_(m) ? `${m.name}, ${m.w} × ${m.h} px` : m.name)}" data-back="${IMV_BACK.get(id) || 'checker'}" data-zoomed="false">`
    + `<img class="imv-pic" alt="" draggable="false" decoding="async"${m.alpha ? ' data-alpha=""' : ''}>`
    + `<div class="imv-nav" aria-hidden="true"><div class="imv-nav-in"><img alt="" draggable="false"><i></i></div></div></div>`
    + `<div class="pdv-state imv-state" hidden></div><span class="sr" aria-live="polite"></span>`;
  const v = {
    id, m, o, body, host: o.host, bar: o.bar || null, stage: $('.imv-stage', body), pic: $('.imv-pic', body), nav: $('.imv-nav', body), navIn: $('.imv-nav-in', body),
    state: $('.imv-state', body), live: $('.sr', body), status: 'loading', ready: false, loaded: false, seq: 0, waitT: 0,
    s: { scale: 1, x: 0, y: 0, rotation: 0 }, shown: null, follow: 'fit', stop: null, W: 0, H: 0, mir: !!m.mirror,
    ptr: new Map(), pinch: null, drag: null, navT: 0, navHover: false, navDrag: false, zpop: null, zout: null, on: false,
  };
  v.navPic = $('img', v.navIn); v.navBox = $('i', v.navIn);
  if (m.orient) v.s.rotation = m.orient;
  v.ro = new ResizeObserver(() => imvSized(v));
  imvWire(v);
  return v;
}
function imvWire(v) {
  const st = v.stage;
  st.addEventListener('wheel', (e) => {
    if (!v.ready) return; e.preventDefault();
    imvGrab(v);
    const d = e.deltaY * (e.deltaMode === 1 ? 16 : 1);
    imvZoom(v, Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0015)), imvAtXY(v, e.clientX, e.clientY), false); imvNudge(v);
  }, { passive: false });
  st.addEventListener('dblclick', (e) => {
    if (!v.ready || e.target.closest('.imv-nav')) return;
    const at = imvAtXY(v, e.clientX, e.clientY);
    if (v.follow === 'fit' && imvFitScale(v, v.s.rotation) < 1) imvZoom(v, 1 / v.s.scale, at, true);
    else if (v.follow === 'fit') imvZoom(v, 2, at, true);
    else imvFit(v, true);
    imvSay(v);
  });
  st.addEventListener('pointerdown', (e) => {
    if ((e.pointerType === 'mouse' && e.button !== 0) || e.target.closest('.imv-nav')) return;
    st.setPointerCapture(e.pointerId);
    v.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    imvGrab(v);
    if (v.ptr.size === 2 && v.ready) {
      const [a, b] = [...v.ptr.values()];
      v.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, m: imvAtXY(v, (a.x + b.x) / 2, (a.y + b.y) / 2), s: { ...v.s } }; v.drag = null;
      if (v.swiping) imvSwipeBack(v);
      return;
    }
    v.drag = { x: e.clientX, y: e.clientY, s: { ...v.s }, moved: false, onPic: e.target === v.pic, zoomed: imvIsZoomed(v) };
  });
  st.addEventListener('pointermove', (e) => {
    if (!v.ptr.has(e.pointerId)) { if (e.pointerType === 'mouse' && imvIsZoomed(v)) imvNudge(v); return; }
    v.ptr.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (v.pinch && v.ptr.size >= 2) {
      const [a, b] = [...v.ptr.values()], mid = imvAtXY(v, (a.x + b.x) / 2, (a.y + b.y) / 2);
      const z = imvZoomAt(v, v.pinch.s, Math.hypot(a.x - b.x, a.y - b.y) / v.pinch.d, v.pinch.m);
      v.follow = null; imvGo(v, { ...z, x: z.x + mid.x - v.pinch.m.x, y: z.y + mid.y - v.pinch.m.y }, false); imvNudge(v);
      return;
    }
    const g = v.drag; if (!g || !v.ready) return;
    const dx = e.clientX - g.x, dy = e.clientY - g.y;
    if (!g.moved && Math.hypot(dx, dy) < 4) return;
    g.moved = true;
    if (g.zoomed) { st.dataset.dragging = ''; v.follow = null; imvGo(v, { ...g.s, x: g.s.x + dx, y: g.s.y + dy }, false); imvNudge(v); }
    else if (v.o.swipe && Math.abs(dx) > Math.abs(dy)) { v.swiping = dx; v.pic.style.setProperty('translate', `${imvR(dx * 0.5)}px 0`); }
  });
  const up = (e) => {
    if (!v.ptr.has(e.pointerId)) return;
    v.ptr.delete(e.pointerId);
    if (v.ptr.size === 1) { const [q] = [...v.ptr.values()]; v.pinch = null; v.drag = { x: q.x, y: q.y, s: { ...v.s }, moved: true, zoomed: imvIsZoomed(v) }; return; }
    v.pinch = null; const g = v.drag; v.drag = null; delete st.dataset.dragging;
    if (v.swiping !== undefined) {
      const dx = v.swiping, dir = e.type === 'pointerup' && Math.abs(dx) > 60 ? (dx < 0 ? 1 : -1) : 0;
      if (!dir || !v.o.swipe(dir)) imvSwipeBack(v); else v.swiping = undefined;
      return;
    }
    if (g && !g.moved && !g.onPic && !g.zoomed && e.type === 'pointerup' && v.o.bg) v.o.bg();
  };
  st.addEventListener('pointerup', up); st.addEventListener('pointercancel', up);
  st.addEventListener('keydown', (e) => { if (!v.o.lb && imvKey(v, e)) { e.preventDefault(); e.stopPropagation(); } });
  st.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); imvMenu(v, null, { x: e.clientX, y: e.clientY }, false); });
  const nav = v.nav;
  nav.addEventListener('pointerenter', () => { v.navHover = true; clearTimeout(v.navT); });
  nav.addEventListener('pointerleave', () => { v.navHover = false; imvNudge(v); });
  nav.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); nav.setPointerCapture(e.pointerId); v.navDrag = true; nav.dataset.drag = ''; imvGrab(v); imvNavTo(v, e); });
  nav.addEventListener('pointermove', (e) => { if (v.navDrag) imvNavTo(v, e); });
  const navUp = () => { v.navDrag = false; delete nav.dataset.drag; imvNudge(v); };
  nav.addEventListener('pointerup', navUp); nav.addEventListener('pointercancel', navUp);
  v.state.addEventListener('click', (e) => { const b = e.target.closest('[data-imv-do]'); if (b && !b.disabled) imvAct(v, b.dataset.imvDo); });
}
function imvSwipeBack(v) {
  const x0 = v.swiping || 0; v.swiping = undefined;
  v.pic.style.removeProperty('translate');
  spring(v.pic, 'snap', (t) => ({ translate: `${imvR(x0 * 0.5 * (1 - t))}px 0` }));
}

/* ——— caricare: l'attesa si vede solo se dura, il file rotto e il formato ignoto dicono perché ——— */
function imvLoad(v, again) {
  clearTimeout(v.waitT); v.ready = false; const seq = ++v.seq;
  if (v.m.fail === 'heic') { imvState(v, 'heic'); return; }
  imvState(v, 'loading');
  const t0 = performance.now(), min = again ? 450 : 0;
  v.waitT = setTimeout(() => { if (seq === v.seq && v.status === 'loading') imvState(v, 'wait'); }, again ? 0 : IMV.WAIT * SLOW);
  if (IMV_HOLD.has(v.id)) return;
  v.pic.src = v.m.src;
  v.pic.decode().then(() => true, () => false).then((ok) => {
    setTimeout(() => {
      if (seq !== v.seq) return; clearTimeout(v.waitT);
      if (ok && v.pic.naturalWidth) imvReady(v); else imvState(v, 'failed', again);
    }, Math.max(0, min - (performance.now() - t0)));
  });
}
function imvReady(v) {
  const was = v.status;
  v.ready = true; v.status = 'ready'; v.body.dataset.status = 'ready';
  v.state.hidden = true; v.state.replaceChildren();
  v.navPic.src = v.m.src;
  if (v.m.alpha) { const t = imvTone(v.id, v.pic); if (t) v.pic.dataset.tone = t; else delete v.pic.dataset.tone; }
  v.W = 0; imvSized(v);
  if (was === 'wait') tween(v.pic, [{ opacity: 0 }, { opacity: 1 }], 160);
  if (v.bar) imvBarPaint(v);
  if (v.o.status) v.o.status(v);
}
function imvState(v, st, again) {
  const m = v.m, box = v.state;
  v.status = st === 'wait' ? 'wait' : st; v.body.dataset.status = st === 'wait' ? 'loading' : st;
  if (st === 'loading') { box.hidden = true; box.replaceChildren(); }
  else if (st === 'wait') {
    box.hidden = false;
    box.innerHTML = `<div class="imv-wait"><i class="imv-skel"></i><span class="imv-wait-t"><i></i><span>Apro «${esc(m.name)}»…</span></span></div>`;
    imvSkel(v); fadeIn(box.firstElementChild);
  } else {
    const heic = st === 'heic';
    box.hidden = false;
    box.innerHTML = `<div class="pdv-fail imv-fail" data-kind="${st}">${ic(heic ? 'image' : 'warn', 22)}`
      + (heic ? `<b>Fub non sa ancora mostrare le foto HEIC.</b><p class="imv-why">Il file è intatto. Aprilo con un'altra app, oppure convertilo in JPEG da lì.</p><span>HEIC · ${imvKB(m.kb)}</span>`
        : `<b>Questa immagine non si apre.</b><p class="imv-why">Il file c'è, ma i suoi dati non sono un'immagine valida: forse è stato copiato a metà. Il file resta com'è.</p><span>${esc(m.fmt)} · ${imvKB(m.kb)} · dati interrotti</span>`)
      + `<div class="imv-acts">${heic ? '' : `<button type="button" class="pbtn primary" data-imv-do="retry">${ic('rotate')}Riprova</button>`}`
      + `<button type="button" class="pbtn${heic ? ' primary' : ''}" data-imv-do="open-with">${ic('open-with')}Apri con un'altra app</button>`
      + `<button type="button" class="pbtn" data-imv-do="reveal">${ic('reveal')}Mostra nell'albero</button></div></div>`;
    if (again) { imvSay(v, 'Ancora non si apre: i dati restano interrotti.'); const r = $('[data-imv-do="retry"]', box); if (r) r.focus({ preventScroll: true }); }
    enter(box.firstElementChild, 6);
  }
  if (v.bar) imvBarPaint(v);
  if (v.o.status) v.o.status(v);
}
/* la sagoma dell'immagine, già della misura e al posto dove arriverà */
function imvSkel(v) {
  const k = $('.imv-skel', v.state); if (!k) return;
  const m = imvSized_(v.m) ? v.m : { w: 4, h: 3 }, W = Math.max(1, (v.W || 480) - 2 * IMV.MARGIN), H = Math.max(1, (v.H || 360) - 2 * IMV.MARGIN);
  const s = Math.min(1, W / m.w, H / m.h);
  k.style.setProperty('width', `${Math.round(m.w * s)}px`); k.style.setProperty('height', `${Math.round(m.h * s)}px`);
}
function imvAct(v, k) {
  if (k === 'retry') imvLoad(v, true);
  else if (k === 'open-with') toast(`Apro «${esc(v.m.name)}» con l'app che il sistema usa per i file ${esc(v.m.fmt)}.`);
  else if (k === 'reveal') { if (v.o.lb) imgLbClose(); reveal(v.id); }
}
function imvCopy(v) { if (v.ready) toast('Immagine copiata negli appunti.'); }

/* ——— i tasti del palco (nella lightbox li smista il suo gestore, prima della cornice) ——— */
function imvKey(v, e) {
  if (e.altKey || e.metaKey) return false;
  const k = e.key;
  if (e.ctrlKey) { if (!e.shiftKey && k.toLowerCase() === 'c') { imvCopy(v); return true; } return false; }
  if ((e.shiftKey && k === 'F10') || k === 'ContextMenu') { imvMenu(v, null, null, true); return true; }
  if (e.shiftKey && k !== '+' && k !== '_') return false;
  if (k === 'Enter') { if (!v.o.lb && v.o.enter) { v.o.enter(); return true; } return false; }
  if (!v.ready) return false;
  switch (k) {
    case '+': case '=': imvZoom(v, IMV.STEP, undefined, true); imvSay(v); break;
    case '-': case '_': imvZoom(v, 1 / IMV.STEP, undefined, true); imvSay(v); break;
    case '0': imvFit(v, true); imvSay(v); break;
    case '1': imvActual(v, true); imvSay(v); break;
    case 'r': case 'R': imvRotate(v); break;
    case 'ArrowLeft': imvPan(v, IMV.PAN, 0); break;
    case 'ArrowRight': imvPan(v, -IMV.PAN, 0); break;
    case 'ArrowUp': imvPan(v, 0, IMV.PAN); break;
    case 'ArrowDown': imvPan(v, 0, -IMV.PAN); break;
    default: return false;
  }
  return true;
}

/* ——— la barra ——— */
const IMV_KEYS = { '0': '0', R: 'R', Invio: 'Enter', Esc: 'Escape', '+': '+', '−': '-' };
const imvGb = (k, icon, label, key, o = {}) => `<button type="button" class="gb${o.cls ? ' ' + o.cls : ''}" data-imv="${k}"${o.pressed ? ' aria-pressed="false"' : ''}${o.pop ? ` aria-haspopup="${o.pop}" aria-expanded="false"` : ''} aria-label="${label}"${key && IMV_KEYS[key] ? ` aria-keyshortcuts="${IMV_KEYS[key]}"` : ''} data-tip="${label}${key ? '|' + key : ''}">${ic(icon)}</button>`;
const imvCamHTML = () => imvGb('rot', 'rotate', 'Ruota la vista di 90°', 'R') + '<i class="gsep"></i>' + imvGb('out', 'min', 'Rimpicciolisci', '−')
  + '<button type="button" class="gb pdv-zoom" data-imv="zoom" aria-haspopup="dialog" aria-expanded="false" aria-label="Zoom" data-tip="Zoom">100%</button>' + imvGb('in', 'plus', 'Ingrandisci', '+');
const IMV_CAM = new Set(['rot', 'out', 'zoom', 'in', 'fit', 'full']);
function imvBarPaint(v) {
  const b = v.bar; if (!b) return;
  const ok = v.ready, pct = imvPct(v);
  for (const x of $$('[data-imv]', b)) {
    const k = x.dataset.imv; if (!IMV_CAM.has(k)) continue;
    x.disabled = (!ok && k !== 'full') || (k === 'out' && v.s.scale <= IMV.MIN + 1e-9) || (k === 'in' && v.s.scale >= IMV.MAX - 1e-9);
  }
  const z = $('[data-imv="zoom"]', b); if (z) { const t = ok ? `${pct}%` : '—'; if (z.textContent !== t) z.textContent = t; }
  const f = $('[data-imv="fit"]', b); if (f) f.setAttribute('aria-pressed', String(ok && v.follow === 'fit'));
  if (v.zpop) imvZoomPopPaint(v);
}
function imvBarClick(v, e) {
  const b = e.target.closest('[data-imv]'); if (!b || b.disabled || !v) return;
  const k = b.dataset.imv;
  if (k === 'rot') imvRotate(v);
  else if (k === 'out' || k === 'in') { imvZoom(v, k === 'in' ? IMV.STEP : 1 / IMV.STEP, undefined, true); imvSay(v); }
  else if (k === 'zoom') imvZoomPop(v, b, e.detail === 0);
  else if (k === 'fit') { imvFit(v, true); imvSay(v); }
  else if (k === 'full' && v.o.enter) v.o.enter();
  else if (k === 'more') imvMenu(v, b, null, e.detail === 0);
}

/* ——— il riquadro dello zoom: le misure, e il fondo sotto le trasparenze ——— */
const IMV_BACKS = [['checker', 'Scacchi'], ['light', 'Chiaro'], ['dark', 'Scuro']];
function imvZoomPop(v, b, kb) {
  if (v.zpop) { imvZoomPopOff(v); return; }
  closeMenu(); hideTip();
  const el = document.createElement('div'); el.className = 'pdv-zp svz imv-zp'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-label', 'Zoom');
  el.innerHTML = `<button type="button" class="pdv-zf svz-r" data-zm="fit" aria-pressed="false">${ic('fit')}<span>Adatta</span><kbd>0</kbd></button>`
    + `<button type="button" class="pdv-zf svz-r" data-zm="one" aria-pressed="false">${ic('img-one')}<span>Dimensioni reali</span><kbd>1</kbd></button>`
    + `<button type="button" class="pdv-zf svz-r" data-zm="fill" aria-pressed="false">${ic('img-fill')}<span>Riempi</span></button>`
    + `<i class="pdv-zh"></i><div class="pdv-zr" role="group" aria-label="Misure">${IMV.PRESETS.map((z) => `<button type="button" class="pdv-zf svz-p" data-zto="${z}" aria-pressed="false">${z}%</button>`).join('')}</div>`
    + (v.m.alpha ? `<i class="pdv-zh"></i><div class="svz-wh" id="imv-wh-${v.seq}">Sotto le trasparenze</div><div class="pdv-zr imv-backs" role="group" aria-labelledby="imv-wh-${v.seq}">${IMV_BACKS.map(([k, t]) => `<button type="button" class="pdv-zf imv-back" data-back="${k}" aria-pressed="false"><i class="imv-sw" data-back="${k}"${k === 'checker' && IMV_TONE.get(v.id) ? ` data-tone="${IMV_TONE.get(v.id)}"` : ''}></i><span>${t}</span></button>`).join('')}</div>` : '');
  v.zpop = el; v.host.append(el); imvZoomPopPaint(v);
  const a = b.getBoundingClientRect(), s = v.host.getBoundingClientRect(), w = el.offsetWidth;
  el.style.setProperty('left', `${clamp(a.left + a.width / 2 - s.left - w / 2, 8, Math.max(8, s.width - w - 8))}px`); el.style.setProperty('top', `${a.bottom - s.top + 6}px`);
  b.setAttribute('aria-expanded', 'true');
  spring(el, 'snap', (t) => ({ opacity: o01(t), transform: `translateY(${-5 * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
  el.addEventListener('click', (e) => {
    const x = e.target.closest('button'); if (!x || x.disabled) return;
    if (x.dataset.back) { imvBack(v, x.dataset.back); return; }   /* il fondo si prova: il riquadro resta aperto */
    const z = x.dataset.zm;
    if (z === 'fit') imvFit(v, true); else if (z === 'one') imvActual(v, true); else if (z === 'fill') imvFill(v, true); else imvTo(v, +x.dataset.zto / 100, true);
    imvSay(v); imvZoomPopOff(v); if (e.detail === 0) b.focus({ preventScroll: true });
  });
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); imvZoomPopOff(v); b.focus({ preventScroll: true }); } });
  v.zout = (e) => { if (!el.contains(e.target) && !b.contains(e.target)) imvZoomPopOff(v); };
  addEventListener('pointerdown', v.zout, true);
  if (kb) ($('[aria-pressed="true"]', el) || $('button', el)).focus({ preventScroll: true });
}
function imvZoomPopPaint(v) {
  const el = v.zpop; if (!el) return;
  const pct = imvPct(v), set = (sel, on) => { const x = $(sel, el); if (x) x.setAttribute('aria-pressed', String(!!on)); };
  set('[data-zm="fit"]', v.follow === 'fit'); set('[data-zm="fill"]', v.follow === 'fill'); set('[data-zm="one"]', !v.follow && pct === 100);
  for (const x of $$('[data-zto]', el)) x.setAttribute('aria-pressed', String(!v.follow && pct === +x.dataset.zto));
  for (const x of $$('[data-back]', el)) if (x.tagName === 'BUTTON') x.setAttribute('aria-pressed', String(x.dataset.back === v.stage.dataset.back));
}
function imvZoomPopOff(v) {
  if (!v || !v.zpop) return; v.zpop.remove(); v.zpop = null; removeEventListener('pointerdown', v.zout, true); hideTip();
  const z = v.bar && $('[data-imv="zoom"]', v.bar); if (z) z.setAttribute('aria-expanded', 'false');
}
function imvBack(v, k) {
  IMV_BACK.set(v.id, k);
  for (const x of imvLive) if (x.id === v.id) x.stage.dataset.back = k;
  imvZoomPopPaint(v);
  imvSay(v, `Sotto le trasparenze: ${IMV_BACKS.find((b) => b[0] === k)[1].toLowerCase()}`);
}

/* ——— il menu: col tasto destro sul palco, col bottone ⋯, con Maiusc F10 ——— */
function imvMenuItems(v) {
  const ok = v.ready, inLb = !!v.o.lb, real = ok && !v.follow && imvPct(v) === 100;
  return [
    { t: 'Copia l\'immagine', i: 'copy', hint: 'Ctrl C', off: !ok, run: () => imvCopy(v) },
    { t: 'Copia il collegamento', i: 'link', run: () => toast(`Collegamento copiato: <code>![[${esc(v.m.name)}]]</code>`) },
    '-',
    { t: 'Adatta', i: 'fit', hint: '0', check: ok && v.follow === 'fit', off: !ok, run: () => { imvFit(v, true); imvSay(v); } },
    { t: 'Dimensioni reali', i: 'img-one', hint: '1', check: real, off: !ok, run: () => { imvActual(v, true); imvSay(v); } },
    { t: 'Ruota la vista di 90°', i: 'rotate', hint: 'R', off: !ok, run: () => imvRotate(v) },
    inLb ? { t: 'Apri nel pannello', i: 'window', run: () => v.o.panel() } : { t: 'A tutto schermo', i: 'expand', hint: 'Invio', run: () => v.o.enter() },
    '-',
    { t: 'Apri con un\'altra app', i: 'open-with', run: () => imvAct(v, 'open-with') },
    { t: 'Mostra nell\'albero', i: 'reveal', run: () => imvAct(v, 'reveal') },
  ];
}
function imvMenu(v, btn, at, kb) {
  if (v.zpop) imvZoomPopOff(v);
  if (!btn && !at) { const r = v.stage.getBoundingClientRect(); at = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }
  openMenu(btn, () => imvMenuItems(v), { at: btn ? undefined : at, keyboard: kb, label: 'Immagine', mark: !!btn });
}

/* ——— nel pannello ——— */
const imvOf = new WeakMap(), imvLive = new Set();
function imvMake(p, id) {
  const el = document.createElement('div'); el.className = 'imv';
  el.innerHTML = `<div class="gbar imv-bar" role="toolbar" aria-label="Immagine"><span class="imv-meta">${esc(imgMeta(id))}</span><span class="grow"></span>`
    + imvCamHTML() + '<i class="gsep"></i>' + imvGb('fit', 'fit', 'Adatta', '0', { pressed: true }) + imvGb('full', 'expand', 'A tutto schermo', 'Invio')
    + imvGb('more', 'more', 'Altro', '', { pop: 'menu' }) + '</div>';
  const v = imvCore(id, { host: el, bar: $('.imv-bar', el), pane: p, enter: () => imvFull(v) });
  el.append(v.body);
  v.bar.addEventListener('click', (e) => imvBarClick(v, e));
  return v;
}
function imvFull(v) {
  const flat = v.ready && !imvIsZoomed(v) && v.s.rotation === 0;
  imgLightbox(v.id, { list: IMG_ORDER.filter((x) => typeof N === 'undefined' || N[x]), from: flat ? v.pic : null, fromFor: (x) => (x === v.id && v.on && flat ? v.pic : null) });
}
function imgMount(p, id) {
  if (AV[id]) return avMount(p, id);   /* l'audio e il video: il lettore (av.js) */
  avLeave(p);
  let m = imvOf.get(p); if (!m) imvOf.set(p, (m = new Map()));
  let v = m.get(id); if (!v) m.set(id, (v = imvMake(p, id)));
  if (p.img && p.img !== v) imvOff(p.img);
  p.img = v; imvOn(v); return v.host;
}
function imgLeave(p) { if (p.img) { imvOff(p.img); p.img = null; } avLeave(p); }
function imgDrop(p, id) {
  avDrop(p, id);
  const m = imvOf.get(p); if (!m) return;
  for (const [k, v] of m) if (id === undefined || k === id) { imvOff(v); if (p.img === v) p.img = null; m.delete(k); }
}
function imvOn(v) {
  if (v.on) return; v.on = true; imvLive.add(v);
  v.ro.observe(v.stage);
  if (!v.loaded) { v.loaded = true; imvLoad(v); }
  requestAnimationFrame(() => {
    if (!v.on) return; imvSized(v);
    if (v.o.pane && FOCUS === v.o.pane && (!document.activeElement || document.activeElement === document.body)) v.stage.focus({ preventScroll: true });
  });
}
function imvOff(v) {
  if (!v.on) return; v.on = false; imvLive.delete(v);
  v.ro.disconnect(); imvGrab(v); imvZoomPopOff(v); clearTimeout(v.navT); delete v.nav.dataset.show;
}
/* il banco: lascia andare un caricamento fermato */
function imgRelease(id) { IMV_HOLD.delete(id); for (const v of imvLive) if (v.id === id && v.status !== 'ready') imvLoad(v); }
const imgHints = (p) => p && AV[p.active] ? avHints(p) : 'Rotella ingrandisce · trascina per spostare · <kbd>0</kbd> adatta · <kbd>1</kbd> dimensioni reali · <kbd>R</kbd> ruota · <kbd>Invio</kbd> a tutto schermo';

/* ——— le figure nelle note: ![[nome]] si mostra senza didascalia, e si apre nella lightbox ——— */
function imgFigBlk(id) {
  if (AV[id]) return avFigBlk(id);
  const m = IMG[id]; if (!m) return '';
  if (!imvSized_(m)) return `<div class="blk" data-t="img"><div class="bc"><figure class="imv-fig"><span class="imv-fig-miss">${ic('image')}Immagine non disponibile: ${esc(m.name)}</span></figure></div></div>`;
  return `<div class="blk" data-t="img"><div class="bc"><figure class="imv-fig"><button type="button" class="imv-fig-b" data-imv-fig="${id}" aria-label="Apri «${esc(m.name)}» a tutto schermo">`
    + `<img src="${m.src}" alt="" width="${m.w}" height="${m.h}" draggable="false"><i class="imv-fig-x" aria-hidden="true">${ic('expand')}</i></button></figure></div></div>`;
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('.imv-fig-b'); if (!b) return;
  e.preventDefault();
  const page = b.closest('.page') || b.parentElement, list = [...new Set($$('.imv-fig-b', page).map((x) => x.dataset.imvFig))];
  imgLightbox(b.dataset.imvFig, { list, from: $('img', b), fromFor: (x) => (page.isConnected ? $(`.imv-fig-b[data-imv-fig="${x}"] img`, page) : null) });
});

/* ——— lo scambiatore: la foto stessa, nella sua forma; senza un'immagine leggibile, la figura del formato ——— */
function imgSwThumb(id) {
  if (AV[id]) return avSwThumb(id);
  const m = IMG[id];
  if (!m || !imvSized_(m) || m.bad) return `<div class="sw-img" data-none>${ic('image', 26)}</div>`;
  return `<div class="sw-img"><img src="${m.src}" alt="" width="${m.w}" height="${m.h}" draggable="false"${imvToneAttr(id)}></div>`;
}

/* ——— la barra destra: la scheda Immagine ——— */
function imgBoxBody(v, p) {
  if (p && p.kind === 'img' && AV[p.active]) return avBoxBody(v, p);
  const id = p && p.kind === 'img' ? p.active : null, m = id && IMG[id];
  if (!m) return ['', vuoto(`${v}-0`, 'Nessun file a fuoco.', 'Apri un\'immagine, un audio o un video: questo riquadro lo segue.')];
  if (v === 'img-dove') {
    const notes = Object.keys(N).filter((x) => N[x].fig === id && !N[x].gone);
    if (!notes.length) return [0, vuoto('img-dove-0', 'Ancora in nessuna nota.', `Scrivi <code>![[${esc(m.name)}]]</code> in una nota per mostrarla lì.`)];
    return [notes.length, notes.map((x) => `<div class="tree-row two" data-k="img-dove-${x}" data-nid="${x}" role="link" tabindex="0">${rowIcon(x)}<span class="row-two"><b>${esc(N[x].t)}</b><small>${esc(N[x].h || 'Nel testo')}</small></span></div>`).join('')];
  }
  const kv = (k, t, val, cls = '') => `<div class="tree-row quiet xl-kv imv-kv${cls}" data-k="img-info-${k}"><span class="row-name">${esc(t)}</span><span class="row-count">${val}</span></div>`;
  let h = subHead('img-info', 'file', 'File') + kv('f', 'Formato', esc(m.fmt));
  if (imvSized_(m)) h += kv('m', 'Misure', `${m.w} × ${m.h} px · ${(m.w * m.h / 1e6).toFixed(1).replace('.', ',')} MP`);
  h += kv('p', 'Peso', imvKB(m.kb)) + kv('c', 'Cartella', esc((N[id].path || []).join(' › ') || 'Vault'));
  if (m.fail || m.bad) return ['', h];
  h += subHead('img-info', 'scatto', 'Scatto');
  h += m.exif ? m.exif.map(([k, val], i) => kv(`e${i}`, k, esc(val))).join('')
    : vuoto('img-info-noexif', 'Nessun dato di scatto.', m.scan ? 'La foto è una scansione: il file non dice macchina né data.' : 'Il file non porta i dati della macchina.');
  if (m.lib) {
    const L = m.lib;
    h += subHead('img-info', 'lib', 'Nella libreria');
    h += kv('stars', 'Voto', L.stars ? `<span class="imv-stars" role="img" aria-label="${L.stars} ${L.stars === 1 ? 'stella' : 'stelle'} su 5">${'★'.repeat(L.stars)}<i>${'★'.repeat(5 - L.stars)}</i></span>` : 'nessuno');
    h += kv('label', 'Etichetta', L.label ? `<span class="imv-tag" data-c="${L.label[1]}">${esc(L.label[0])}</span>` : 'nessuna');
    h += kv('words', 'Parole chiave', L.words.length ? `<span class="imv-words">${L.words.map((w) => `<span>${esc(w)}</span>`).join('')}</span>` : 'nessuna', L.words.length ? ' imv-kv-wrap' : '');
    h += '<p class="imv-side-note">Si cambiano nella libreria; qui si leggono soltanto.</p>';
  }
  return ['', h];
}

/* ——— la lightbox: la foto a tutta finestra, con le sorelle ——— */
let IMV_LB = null;
const imvThumb = (id, i) => { const m = IMG[id]; return `<button type="button" class="imv-lb-th" role="option" aria-selected="false" tabindex="-1" data-i="${i}" aria-label="${esc(m.name)}" data-tip="${esc(m.name)}">${imvSized_(m) ? `<img src="${m.src}" alt="" draggable="false" data-id="${id}"${imvToneAttr(id)}>` : ic(m.fail ? 'image' : 'warn')}</button>`; };
function imgLightbox(id, o = {}) {
  if (IMV_LB) imgLbClose(true);
  closeMenu(); hideTip();
  let list = (o.list || []).filter((x) => IMG[x]); if (!list.includes(id)) list = [id];
  const many = list.length > 1, el = document.createElement('div');
  el.className = 'imv-lb'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true');
  el.innerHTML = '<div class="imv-lb-veil"></div>'
    + `<div class="imv-lb-top"><div class="imv-lb-cap"><b></b><span class="imv-lb-meta"></span>${many ? '<span class="imv-lb-n"></span>' : ''}</div><span class="grow"></span>`
    + `<div class="imv-lb-tools" role="toolbar" aria-label="Immagine">${imvCamHTML()}<i class="gsep"></i>${imvGb('panel', 'window', 'Apri nel pannello')}${imvGb('close', 'close', 'Chiudi', 'Esc')}</div></div>`
    + '<div class="imv-lb-body"></div>'
    + (many ? `<button type="button" class="imv-lb-go" data-go="-1" aria-label="Immagine precedente" data-tip="Precedente|←">${ic('caret-left', 18)}</button>`
      + `<button type="button" class="imv-lb-go" data-go="1" aria-label="Immagine seguente" data-tip="Seguente|→">${ic('caret-right', 18)}</button>`
      + `<div class="imv-lb-strip" role="listbox" aria-label="Immagini" aria-orientation="horizontal">${list.map(imvThumb).join('')}</div>` : '');
  app.append(el); app.dataset.imvLb = ''; imvToneThumbs(el);
  const L = { el, list, i: list.indexOf(id), o, prev: document.activeElement, v: null, body: $('.imv-lb-body', el), tools: $('.imv-lb-tools', el), flip: !!o.from, closing: false, bg: null };
  IMV_LB = L;
  L.tools.addEventListener('click', (e) => {
    const b = e.target.closest('[data-imv]'); if (!b) return;
    if (b.dataset.imv === 'close') imgLbClose(); else if (b.dataset.imv === 'panel') imvLbPanel(L); else imvBarClick(L.v, e);
  });
  el.addEventListener('click', (e) => {
    const g = e.target.closest('[data-go]'); if (g) { imvLbStep(L, +g.dataset.go); return; }
    const t = e.target.closest('.imv-lb-th'); if (t) imvLbGo(L, +t.dataset.i);
  });
  /* il fondo chiude: fuori dalla foto, dalle pillole e dalla striscia, senza trascinare */
  const isBg = (t) => t === el || t === L.body || t.classList.contains('imv-lb-veil') || t.classList.contains('imv-lb-top') || t.classList.contains('grow');
  el.addEventListener('pointerdown', (e) => { L.bg = isBg(e.target) ? { x: e.clientX, y: e.clientY } : null; });
  el.addEventListener('pointerup', (e) => { const g = L.bg; L.bg = null; if (g && isBg(e.target) && Math.hypot(e.clientX - g.x, e.clientY - g.y) < 4) imgLbClose(); });
  if (L.flip && !reduced()) L.body.dataset.hold = '';   /* la foto aspetta il suo volo, per non comparire due volte */
  imvLbShow(L, L.i, 0);
  const veil = $('.imv-lb-veil', el);
  tween(veil, [{ opacity: 0 }, { opacity: 1 }], 200);
  $$('.imv-lb-top, .imv-lb-strip, .imv-lb-go', el).forEach((x) => tween(x, [{ opacity: 0, transform: 'translateY(-4px)' }, { opacity: 1, transform: 'none' }], 200, undefined, { delay: 70, fill: 'backwards' }));
  if (L.body.dataset.hold !== undefined) setTimeout(() => { if (IMV_LB === L && L.flip) { L.flip = false; imvLbUnhold(L, true); } }, 180 * SLOW);
  L.v.stage.focus({ preventScroll: true });
  return L;
}
function imvLbUnhold(L, fade) {
  if (L.body.dataset.hold === undefined) return;
  delete L.body.dataset.hold;
  if (fade) tween(L.body, [{ opacity: 0, transform: 'scale(0.97)' }, { opacity: 1, transform: 'none' }], 180);
}
/* da dove vola la foto: la figura della nota o la foto del pannello, se si vede ancora */
function imvLbFrom(L, id) { const f = L.o.fromFor ? L.o.fromFor(id) : id === L.list[0] ? L.o.from : null; return f && f.isConnected && imvSeen(f) ? f : null; }
function imvSeen(el) {
  const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false;
  for (let n = el.parentElement; n && n !== document.body; n = n.parentElement) {
    if (n.hidden) return false;
    const s = getComputedStyle(n); if (s.overflow === 'visible' && n !== app) continue;
    const q = n.getBoundingClientRect(); if (r.bottom <= q.top + 1 || r.top >= q.bottom - 1 || r.right <= q.left + 1 || r.left >= q.right - 1) return false;
    if (n === app) break;
  }
  return true;
}
function imvLbPose(L, from) {
  const v = L.v, O = from.getBoundingClientRect(), S = v.stage.getBoundingClientRect(), T = v.pic.getBoundingClientRect();
  if (!T.width || !O.width) return null;
  const s = O.width / T.width, tx = O.left - S.left - s * (T.left - S.left), ty = O.top - S.top - s * (T.top - S.top);
  return (t) => ({ transform: `translate(${imvR(tx * (1 - t))}px, ${imvR(ty * (1 - t))}px) scale(${s + (1 - s) * t})` });
}
function imvLbFlipIn(L) {
  L.flip = false;
  const v = L.v, from = imvLbFrom(L, v.id), pose = from && imvLbPose(L, from);
  if (!pose) { imvLbUnhold(L, true); return; }
  v.stage.classList.add('imv-flying'); from.classList.add('imv-away');
  imvLbUnhold(L, false);
  done(spring(v.stage, 'soft', pose), () => { v.stage.classList.remove('imv-flying'); from.classList.remove('imv-away'); });
}
function imvLbStatus(L, v) {
  if (v !== L.v) return;
  if (L.flip && v.ready) imvLbFlipIn(L); else if (v.status !== 'loading' && v.status !== 'ready') { L.flip = false; imvLbUnhold(L, true); }
}
function imvLbShow(L, i, dir) {
  const id = L.list[i], old = L.v, m = IMG[id], hadFocus = old && old.body.contains(document.activeElement);
  L.i = i;
  const v = imvCore(id, { host: L.el, bar: L.tools, lb: L, swipe: (d) => { const j = L.i + d; if (j < 0 || j >= L.list.length) return false; imvLbShow(L, j, d); return true; }, bg: () => imgLbClose(), panel: () => imvLbPanel(L), status: (x) => imvLbStatus(L, x) });
  L.v = v; L.body.append(v.body); imvOn(v);
  $('.imv-lb-cap b', L.el).textContent = m.name;
  $('.imv-lb-meta', L.el).textContent = imgMeta(id);
  const n = $('.imv-lb-n', L.el); if (n) n.textContent = `${i + 1} di ${L.list.length}`;
  L.el.setAttribute('aria-label', m.name);
  for (const t of $$('.imv-lb-th', L.el)) { const on = +t.dataset.i === i; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; if (on && dir) t.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: reduced() ? 'auto' : 'smooth' }); }
  for (const g of $$('.imv-lb-go', L.el)) g.disabled = +g.dataset.go < 0 ? i === 0 : i === L.list.length - 1;
  imvBarPaint(v);
  if (old) {
    imvOff(old); old.seq++; clearTimeout(old.waitT); const ob = old.body; ob.classList.add('imv-out'); ob.removeAttribute('aria-live');
    done(tween(ob, [{ opacity: 1, translate: '0 0' }, { opacity: 0, translate: `${-24 * dir}px 0` }], 140, undefined, { fill: 'forwards' }), () => ob.remove());
    spring(v.body, 'soft', (t) => ({ opacity: o01(t), translate: `${imvR(24 * dir * (1 - t))}px 0` }));
    if (hadFocus || document.activeElement === document.body) v.stage.focus({ preventScroll: true });
    imvSay(v, `${m.name}, ${i + 1} di ${L.list.length}`);
  }
}
function imvLbStep(L, d) {
  const j = L.i + d;
  if (j < 0 || j >= L.list.length) { const p = L.v.pic; spring(p, 'snap', (t) => ({ translate: `${imvR(-10 * d * Math.sin(Math.PI * o01(t)))}px 0` })); return false; }
  imvLbShow(L, j, d); return true;
}
function imvLbGo(L, j) { if (j !== L.i && j >= 0 && j < L.list.length) imvLbShow(L, j, j > L.i ? 1 : -1); }
function imvLbPanel(L) { const id = L.v.id; imgLbClose(true); show(id); }
function imgLbClose(now) {
  const L = IMV_LB; if (!L || L.closing) return;
  L.closing = true; IMV_LB = null; closeMenu(); hideTip();
  const v = L.v, el = L.el; imvZoomPopOff(v); el.dataset.closing = '';
  const fin = () => { imvOff(v); el.remove(); if (!IMV_LB) delete app.dataset.imvLb; };
  if (L.prev && L.prev.isConnected) L.prev.focus({ preventScroll: true });
  if (now || reduced()) { fin(); return; }
  for (const x of $$('.imv-lb-veil, .imv-lb-top, .imv-lb-strip, .imv-lb-go', el)) tween(x, [{ opacity: 1 }, { opacity: 0 }], 180, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' });
  const from = v.ready && v.follow === 'fit' && v.s.rotation === 0 && !v.stop ? imvLbFrom(L, v.id) : null, pose = from && imvLbPose(L, from);
  if (pose) {
    from.classList.add('imv-away'); v.stage.classList.add('imv-flying');
    done(spring(v.stage, 'snap', (t) => pose(1 - t), { fill: 'forwards' }), () => { from.classList.remove('imv-away'); fin(); });
  } else done(tween(L.body, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(0.96)' }], 140, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), fin);
}
/* i tasti, finché la lightbox è aperta: prima della cornice (questo file si carica prima di menus.js), così le
   scorciatoie dell'app aspettano. Un menu aperto sopra la lightbox tiene i suoi tasti. */
addEventListener('keydown', (e) => {
  const L = IMV_LB; if (!L || L.closing || menuEl || (typeof OB_DLG !== 'undefined' && OB_DLG)) return;
  const v = L.v, k = e.key, plain = !e.ctrlKey && !e.metaKey && !e.altKey, stop = () => { e.preventDefault(); e.stopImmediatePropagation(); };
  if (k === 'Escape') { if (v.zpop) { imvZoomPopOff(v); $('[data-imv="zoom"]', L.tools).focus({ preventScroll: true }); } else imgLbClose(); stop(); return; }
  if (k === 'Tab') {
    const l = $$('button:not(:disabled), [tabindex="0"]', L.el).filter((x) => x.offsetParent !== null && !x.closest('.imv-out'));
    const at = l.indexOf(document.activeElement); if (l.length) l[(at + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus({ preventScroll: true });
    stop(); return;
  }
  if (v.zpop && v.zpop.contains(e.target)) { e.stopImmediatePropagation(); return; }
  const inStrip = !!(e.target.closest && e.target.closest('.imv-lb-strip'));
  if (plain && (k === 'ArrowLeft' || k === 'ArrowRight') && (inStrip || !imvIsZoomed(v))) {
    imvLbStep(L, k === 'ArrowLeft' ? -1 : 1); if (inStrip) { const t = $('.imv-lb-th[aria-selected="true"]', L.el); if (t) t.focus({ preventScroll: true }); }
    stop(); return;
  }
  if (plain && (k === 'Home' || k === 'End') && L.list.length > 1) { imvLbGo(L, k === 'Home' ? 0 : L.list.length - 1); if (inStrip) { const t = $('.imv-lb-th[aria-selected="true"]', L.el); if (t) t.focus({ preventScroll: true }); } stop(); return; }
  if ((k === 'Enter' || k === ' ') && e.target.closest && e.target.closest('button')) { e.stopImmediatePropagation(); return; }   /* i bottoni si premono da sé */
  if (imvKey(v, e)) { stop(); return; }
  e.stopImmediatePropagation();
}, true);
