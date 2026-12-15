/* ——— v28 · il selettore del colore e il menu radiale ———
   Due pezzi per chi disegna. Il selettore: una scheda sola per il colore di ciò che si disegna (dalla fila delle
   opzioni o, nel Completo, dal bottone riempimento/contorno in fondo all'astuccio). Il menu radiale: clic della rotella
   sul foglio, «Menu radiale» nel menu del tasto destro, pressione lunga col dito o la penna, Maiusc F10.
   Le figure sono quelle del catalogo del disegno dell'app («draw-…»). Nomi: .svc-* il selettore, .svr-* il radiale. */
// HOOK: collegare qui apps/client/src/editors/spatial/tools/editor/chrome (il colore di ciò che si disegna: riempimento, contorno, opacità del motore)

Object.assign(I, {
  'svc-swap': ['M7 4h7a3 3 0 0 1 3 3v7', 'M14 11l3 3 3-3', 'M17 20h-7a3 3 0 0 1-3-3v-7', 'M10 13l-3-3-3 3'],
  'svc-drop': ['M14 4.5a2.5 2.5 0 0 1 3.5 0l2 2a2.5 2.5 0 0 1 0 3.5L17 12.5 11.5 7z', 'M12.5 8l-7 7V19h4l7-7'],
  'svc-more': ['M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0', 'M12 8v8', 'M8 12h8'],
  'svc-chev': ['M9 6l6 6-6 6'],
  'svc-pin': ['M9 4h6l-1 5 3 3v2H7v-2l3-3z', 'M12 14v6'],
  'svc-warn': ['M12 4 21 20H3z', 'M12 10v4M12 17h.01'],
});

/* ——— la memoria (a parte da quella della v27, che ha le sue chiavi) ——— */
const SVC = { recent: [], saved: [], open: false, fmt: 'hex', hue: 160, kind: { fill: 'solid', stroke: 'solid' }, pick: null };
const SVR = {
  slots: { simple: { tools: ['rect', 'pen', 'mark'], colors: ['#1c1f1e', '#d2332b', '#1f6fd0'] }, full: { tools: ['rectangle', 'pen', 'pencil'], colors: ['#1c1f1e', '#d2332b', '#1f6fd0'] } },
  pins: { simple: {}, full: {} }, used: {}, tick: 10,
  v: null, el: null, x: 0, y: 0, hot: null, held: null, pending: null, down: null, mid: null, eat: false, items: [], mv: {}, nch: null, nX: 0,
  cKey: null, fsSwap: false, press: null, dwellT: 0, dwell: false, msg: '',
};
try {
  const o = JSON.parse(localStorage.getItem('fub.sim.svc') || '{}');
  for (const k of ['recent', 'saved', 'open', 'fmt']) if (o[k] !== undefined) SVC[k] = o[k];
  if (o.slots) SVR.slots = o.slots; if (o.pins) SVR.pins = o.pins; if (o.used) SVR.used = o.used;
} catch (x) { /* niente memoria: si parte dai valori di sempre */ }
function svcSave() {
  try { localStorage.setItem('fub.sim.svc', JSON.stringify({ recent: SVC.recent, saved: SVC.saved, open: SVC.open, fmt: SVC.fmt, slots: SVR.slots, pins: SVR.pins, used: SVR.used })); } catch (x) { /* pazienza */ }
}

/* ——— i conti dei colori ——— */
const svcH2 = (n) => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
const svcToHex = ([r, g, b]) => `#${svcH2(r)}${svcH2(g)}${svcH2(b)}`;
const svcRgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
function svcHsvToRgb(h, s, v) { const f = (n) => { const k = (n + h / 60) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return [f(5) * 255, f(3) * 255, f(1) * 255]; }
function svcRgbToHsv([r, g, b], keepH) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn; let h = keepH || 0;
  if (d) { h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  return { h, s: mx ? d / mx : 0, v: mx };
}
function svcRgbToHsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2, d = mx - mn; let h = 0, s = 0;
  if (d) { s = d / (1 - Math.abs(2 * l - 1)); h = mx === r ? ((g - b) / d) % 6 : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h = (h * 60 + 360) % 360; }
  return [h, s, l];
}
const svcLin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
function svcOklch(rgb) {
  const [r, g, b] = rgb.map(svcLin);
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, A = 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, B = 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s;
  return [L, Math.hypot(A, B), (Math.atan2(B, A) * 180 / Math.PI + 360) % 360];
}
const svcLum = (rgb) => { const [r, g, b] = rgb.map(svcLin); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const svcContrast = (a, b) => { const x = svcLum(a), y = svcLum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
function svcCode(h, f) {
  const c = svcRgb(h);
  if (f === 'rgb') return `rgb(${c.join(' ')})`;
  if (f === 'hsl') { const [hh, s, l] = svcRgbToHsl(c); return `hsl(${Math.round(hh)} ${Math.round(s * 100)}% ${Math.round(l * 100)}%)`; }
  if (f === 'oklch') { const [L, C, hh] = svcOklch(c); return `oklch(${(L * 100).toFixed(1)}% ${C.toFixed(3)} ${Math.round(hh)})`; }
  return h;
}
let svcProbe = null;
/* qualunque scrittura CSS di un colore → #rrggbb (o null): la decide il browser */
function svcParse(t) {
  t = String(t || '').trim(); if (!t) return null;
  if (/^[0-9a-f]{3}([0-9a-f]{3})?$/i.test(t)) t = '#' + t;
  if (/^\d{1,3}\s*[, ]\s*\d{1,3}\s*[, ]\s*\d{1,3}$/.test(t)) t = `rgb(${t.split(/[\s,]+/).join(',')})`;
  if (!svcProbe) { const cv = document.createElement('canvas'); cv.width = cv.height = 1; svcProbe = cv.getContext('2d', { willReadFrequently: true }); }
  const p = svcProbe; p.fillStyle = '#010203'; p.fillStyle = t; const a = p.fillStyle; p.fillStyle = '#030201'; p.fillStyle = t;
  if (a === '#010203' && p.fillStyle === '#030201') return null;
  p.clearRect(0, 0, 1, 1); p.fillRect(0, 0, 1, 1); const d = p.getImageData(0, 0, 1, 1).data; p.clearRect(0, 0, 1, 1);
  return svcToHex([d[0], d[1], d[2]]);
}
const svcKey = (c) => (c === 'none' ? 'none' : c === 'currentColor' ? 'currentcolor' : String(c).toLowerCase());
/* il codice da cui si parte per le righe «a piacere»: «colore del testo» è quello che il disegno mostra davvero */
function svcHex(c, v) {
  if (!c || c === 'none') return null;
  if (c === 'currentColor') return svcParse(v && v.svg ? getComputedStyle(v.svg).color : '#1d1d1b') || '#1d1d1b';
  return svcParse(c);
}
/* il colore come si vede sul foglio (sulla carta di notte gli inchiostri sono adattati) */
const svcSeen = (c, v) => (c === 'none' ? 'transparent' : svkInk(c, v));
function svcPaper(v) { const n = v && v.el.dataset.paper === 'notte' && pdvTone().night; return n ? svcToHex(n.paper) : '#ffffff'; }
function svcName(c) {
  if (c === 'none') return 'Nessuno';
  if (c === 'currentColor') return 'Colore del testo';
  const k = svcKey(c), p = PDK_INK.find(([x]) => x.toLowerCase() === k); if (p) return p[1];
  const s = SVC.saved.find((x) => x.c === k); return s ? s.name : '';
}

/* ——— il modello: riempimento e contorno ———
   st.c il contorno (nel Semplice il colore di tutto) · st.f il riempimento (vuoto = segue st.c) · st.fill Vuoto/Tinta/Pieno
   · st.sn niente contorno · st.fa / st.sa opacità 0–100 · st.tgt che cosa si colora nel Completo. */
const svcFills = () => SVZ_SHAPES.has(SVG_HAND.tool);
const svcTgt = () => (svzFull() && svcFills() ? SVG_HAND.style.tgt || 'fill' : 'stroke');
function svcOf(which) {
  const st = SVG_HAND.style;
  if (which === 'fill') return st.fill === 'vuoto' ? 'none' : (svzFull() && st.f) || st.c;
  return svzFull() && st.sn ? 'none' : st.c;
}
const svcNow = () => svcOf(svcTgt());
const svcAlpha = () => { const st = SVG_HAND.style; return svcTgt() === 'fill' ? st.fa ?? 100 : st.sa ?? 100; };
function svcRecent(c) { if (!c || c === 'none') return; const k = svcKey(c); SVC.recent = [c, ...SVC.recent.filter((x) => svcKey(x) !== k)].slice(0, 8); svcSave(); }
function svcAll() { for (const x of svvLive) svkPaint(x); }
function svcSet(v, c, o = {}) {
  const st = SVG_HAND.style, t = svcTgt();
  if (!svzFull()) { if (c === 'none') return; st.c = c; st.f = null; }
  else if (t === 'fill') { if (c === 'none') st.fill = 'vuoto'; else { st.f = c; if (st.fill === 'vuoto') st.fill = 'pieno'; } }
  else if (c === 'none') st.sn = true; else { st.c = c; st.sn = false; }
  if (o.commit !== false) { svcRecent(c); SVR.used['c' + svcKey(c)] = ++SVR.tick; }
  svcAll();
}
function svcSetAlpha(a) {
  const st = SVG_HAND.style; a = Math.round(clamp(a, 0, 100));
  if (!svzFull()) { st.fa = st.sa = a; } else if (svcTgt() === 'fill') st.fa = a; else st.sa = a;
  svcAll();
}
function svcSwap() {
  const st = SVG_HAND.style, f = svcOf('fill'), s = svcOf('stroke'), fa = st.fa ?? 100, sa = st.sa ?? 100;
  if (s === 'none') st.fill = 'vuoto'; else { st.f = s; if (st.fill === 'vuoto') st.fill = 'pieno'; }
  if (f === 'none') st.sn = true; else { st.c = f; st.sn = false; }
  st.fa = sa; st.sa = fa; svcAll(); svcFsSoon('swap');
}
function svcDefaults() { Object.assign(SVG_HAND.style, { f: '#ffffff', fill: 'pieno', c: '#000000', sn: false, fa: 100, sa: 100 }); svcAll(); }
function svcToggle() { SVG_HAND.style.tgt = svcTgt() === 'fill' ? 'stroke' : 'fill'; svcAll(); svcFsSoon('toggle'); }
/* riempimento/contorno, nell'astuccio e nel radiale: X fa venire avanti quello che si colora (snap);
   Maiusc X fa passare i due colori uno al posto dell'altro. Si guarda al fotogramma dopo, quando tutto è ridisegnato. */
function svcFsSoon(how) { if (!SVC.fsAnim) requestAnimationFrame(svcFsPulse); SVC.fsAnim = how; }
function svcFsPulse() {
  const how = SVC.fsAnim; SVC.fsAnim = null; if (!how) return;
  for (const b of $$('.svz-fs, .svr-fs')) {
    const f = b.firstElementChild, s = f && f.nextElementSibling, d = 7; if (!s) continue;
    const go = (el, k) => spring(el, 'snap', (q) => ({ transform: `translate(${(k * d * (1 - q)).toFixed(2)}px, ${(k * d * (1 - q)).toFixed(2)}px)` }));
    if (how === 'swap') { go(f, 1); go(s, -1); }
    else spring(b.dataset.t === 'fill' ? f : s, 'snap', (q) => ({ transform: `scale(${(0.72 + 0.28 * q).toFixed(3)})` }));
  }
}

/* ciò che si disegna prende riempimento, contorno e opacità (sostituisce quella di svg-tools.js) */
function svkPaintAttrs(t) {
  const st = SVG_HAND.style, full = svzFull(), c = st.c, sa = (st.sa ?? 100) / 100, fa = (st.fa ?? 100) / 100, out = [], n = (x) => String(Math.round(x * 1000) / 1000);
  if (t === 'mark') return [['fill', 'none'], ['stroke', c], ['stroke-opacity', n(0.38 * sa)], ['stroke-width', svgN(st.s)], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']];
  if (t === 'rect' || t === 'ellipse' || t === 'rrect' || t === 'poly' || t === 'star') {
    if (st.fill === 'vuoto') out.push(['fill', 'none']);
    else { const k = (st.fill === 'tinta' ? 0.14 : 1) * fa; out.push(['fill', (full && st.f) || c]); if (k < 1) out.push(['fill-opacity', n(k)]); }
    if (full && st.sn) out.push(['stroke', 'none']);
    else { out.push(['stroke', c]); if (sa < 1) out.push(['stroke-opacity', n(sa)]); out.push(['stroke-width', svgN(st.s)]); }
  } else {
    if (t !== 'line') out.push(['fill', 'none']);
    out.push(['stroke', c]); if (sa < 1) out.push(['stroke-opacity', n(sa)]);
    out.push(['stroke-width', svgN(st.s)], ['stroke-linecap', 'round']);
    if (t !== 'line') out.push(['stroke-linejoin', 'round']);
  }
  return out;
}

/* ——— il selettore ——— */
/* i colori già scritti nel disegno, con quante volte riempiono e contornano */
function svcDocColors(v) {
  const m = new Map();
  for (const x of v.d.src.matchAll(/(fill|stroke)\s*[=:]\s*["']?\s*(#[0-9a-f]{3,8})\b/gi)) {
    const h = svcParse(x[2]); if (!h) continue; const e = m.get(h) || { c: h, f: 0, s: 0 }; e[x[1].toLowerCase() === 'fill' ? 'f' : 's']++; m.set(h, e);
  }
  for (const s of SVC.saved) if (!m.has(s.c)) m.set(s.c, { c: s.c, f: 0, s: 0 });
  return [...m.values()].slice(0, 12);
}
const svcPl = (n, a, b) => `${n} ${n === 1 ? a : b}`;
function svcSw(c, name, v, extra = '') {
  const on = svcKey(c) === svcKey(svcNow()), seen = svcSeen(c, v), h = c === 'none' ? null : svcParse(seen);
  const tick = h && svcContrast(svcRgb(h), [255, 255, 255]) > svcContrast(svcRgb(h), [0, 0, 0]) ? '#fff' : '#000';
  return `<button type="button" class="svc-sw${extra}" data-svc-c="${esc(c)}" aria-pressed="${on}" aria-label="${esc(name)}" data-tip="${esc(name)}"><span class="svc-chip${c === 'none' ? ' svc-none' : ''}" style="background:${seen}"></span>${c === 'none' ? '' : `<svg class="svc-tick" viewBox="0 0 24 24" aria-hidden="true"><path d="M5.5 12.5l4.25 4.25L18.5 7.5" stroke="${tick}"/></svg>`}${extra.includes('named') ? '<i class="svc-nm"></i>' : ''}</button>`;
}
function svcTab(k, v) {
  const c = svcOf(k), t = k === 'fill' ? 'Riempimento' : 'Contorno', dis = k === 'fill' && !svcFills();
  const chip = k === 'stroke' ? `border-color:${svcSeen(c, v)}` : `background:${svcSeen(c, v)}`;
  return `<button type="button" class="svc-tab" data-svc-tab="${k}" aria-pressed="${svcTgt() === k}"${dis ? ` aria-disabled="true" data-tip="${esc(`${(svzT(SVZ.id, true) || { n: 'Questo strumento' }).n} non riempie`)}"` : ` data-tip="${t}|X alterna"`}><i class="${k === 'stroke' ? 'svc-ring' : ''}${c === 'none' ? ' svc-none' : ''}" style="${chip}"></i><span>${t}</span></button>`;
}
function svcHtml(v, el) {
  const full = svzFull(), st = SVG_HAND.style, t = svcTgt(), kind = SVC.kind[t] || 'solid';
  let h = '';
  if (full) h += `<div class="svc-head"><div class="svc-tabs" role="group" aria-label="Che cosa colori">${svcTab('fill', v)}<button type="button" class="svc-ib" data-svc="swap" aria-label="Scambia riempimento e contorno" data-tip="Scambia|Maiusc X">${ic('svc-swap', 16)}</button>${svcTab('stroke', v)}</div></div>`;
  else h += `<div class="svc-title"><b>Colore</b><span>di ciò che disegni</span></div>`;
  if (!full && (el.dataset.fill || svcFills()) && !(el._a && el._a.closest('.svz-opts'))) h +=   /* la fila delle opzioni lo ha già, proprio sotto */ `<div class="svc-row"><span class="svc-lbl">Riempimento</span><div class="svc-seg" role="group" aria-label="Riempimento">${SVK_FILL.map(([f, n]) => `<button type="button" data-svc-fill="${f}" aria-pressed="${st.fill === f}">${n}</button>`).join('')}</div></div>`;
  if (full) {
    h += `<div class="svc-seg svc-type" role="group" aria-label="Tipo">${[['solid', 'Pieno'], ['linear', 'Lineare'], ['radial', 'Radiale']].map(([k, n]) => `<button type="button" data-svc-kind="${k}" aria-pressed="${kind === k}">${n}</button>`).join('')}</div>`;
    if (kind !== 'solid') h += `<div class="svc-grad"><div class="svc-gbar"><i></i></div><p class="svc-note">Nel simulatore si disegna col colore pieno; nell'app la sfumatura (punti, angolo, salvate) la scrive il Motore del disegno.</p></div>`;
  }
  const none = full ? svcSw('none', t === 'fill' ? 'Nessun riempimento' : 'Nessun contorno', v) : '';
  h += `<div class="svc-sec"><div class="svc-st"><span>Tavolozza</span></div><div class="svc-sws">${none}${svcSw('currentColor', 'Colore del testo', v)}${PDK_INK.map(([c, n]) => svcSw(c, n, v)).join('')}</div></div>`;
  const doc = svcDocColors(v);
  h += `<div class="svc-sec"><div class="svc-st"><span>In questo disegno</span>${full ? '<button type="button" class="svc-link" data-svc-app="Campioni (Risorse)">Campioni ›</button>' : ''}</div><div class="svc-sws">${doc.map((d) => {
    const sv = SVC.saved.find((x) => x.c === d.c), use = [d.f && svcPl(d.f, 'riempimento', 'riempimenti'), d.s && svcPl(d.s, 'contorno', 'contorni')].filter(Boolean).join(' · ') || 'campione salvato';
    return svcSw(d.c, `${sv ? sv.name + ' · ' : ''}${d.c} — ${use}`, v, sv ? ' named' : ''); }).join('')}<button type="button" class="svc-sw svc-add" data-svc="addsw" aria-label="Salva il colore come campione" data-tip="Salva come campione"><span class="svc-chip">${ic('plus', 14)}</span></button></div></div>`;
  if (SVC.recent.length) h += `<div class="svc-sec"><div class="svc-st"><span>Recenti</span></div><div class="svc-sws">${SVC.recent.map((c) => svcSw(c, svcName(c) || c, v)).join('')}</div></div>`;
  h += `<div class="svc-sec"><button type="button" class="svc-free-t" data-svc="free" aria-expanded="${SVC.open}"><span class="svc-rb"></span>Colore a piacere${ic('svc-chev', 14)}</button>`;
  if (SVC.open) h += `<div class="svc-free"><div class="svc-area" role="slider" tabindex="0" aria-label="Saturazione e luminosità"><span class="svc-thumb"></span></div><div class="svc-hue" role="slider" tabindex="0" aria-label="Tinta" aria-valuemin="0" aria-valuemax="360"><span class="svc-thumb"></span></div>`
    + `<div class="svc-code"><button type="button" class="svc-ib" data-svc="drop" aria-pressed="${!!SVC.pick}" aria-label="Contagocce" data-tip="Contagocce|I">${ic('svc-drop', 16)}</button><span class="svc-in"><input data-svc-code aria-label="Codice del colore" spellcheck="false" autocomplete="off"><span class="svc-tag"></span></span>`
    + `<select data-svc-fmt aria-label="Formato del codice">${['hex', 'rgb', 'hsl', 'oklch'].map((f) => `<option value="${f}"${SVC.fmt === f ? ' selected' : ''}>${f.toUpperCase()}</option>`).join('')}</select></div>`
    + `<div class="svc-warn" hidden>${ic('svc-warn', 14)}<span></span></div>`
    + (v.el.dataset.paper === 'notte' ? '<p class="svc-note">Carta di notte: i colori si vedono adattati, il file tiene il codice scritto.</p>' : '')
    + `<div class="svc-row"><span class="svc-lbl">Opacità</span><span class="svc-num" data-tip="Trascina o scrivi"><input inputmode="numeric" aria-label="Opacità"><span class="svc-u">%</span></span><span class="svc-prev"><i></i></span></div></div>`;
  h += '</div>';
  if (full) h += `<div class="svc-foot"><button type="button" class="svc-link" data-svc="reset" data-tip="Bianco e nero">Predefiniti</button><button type="button" class="svc-link" data-svc="same">Scegli uguali</button><button type="button" class="svc-link" data-svc-app="Armonie" data-svc-id="color.harmony">Armonie</button><button type="button" class="svc-link" data-svc-app="Ricolora tutto…" data-svc-id="ui.recolorDialog">Ricolora tutto…</button></div>`;
  return h;
}
/* ricostruisce la scheda e la rimette a posto, sopra il bottone che l'ha aperta */
function svcBuild(v, el, focusSel) {
  if (!el || !el.isConnected) return;
  const glide = svcGlideFrom(el), keep = el.scrollTop; el.innerHTML = svcHtml(v, el); svcWire(v, el); svcRefresh(v, el);
  svcPlace(v, el); el.scrollTop = keep; glide();
  if (focusSel) { const f = $(focusSel, el); if (f) f.focus({ preventScroll: true }); }
}
/* le schede Riempimento/Contorno e le file a scelta: la pastiglia scorre dalla scelta di prima, come i .segm di Fub (soft) */
function svcGlideFrom(el) {
  const was = new Map(), groups = () => $$('.svc-tabs, .svc-seg', el);
  for (const g of groups()) { const b = $(':scope > [aria-pressed="true"]', g); if (b) was.set(g.getAttribute('aria-label'), b.getBoundingClientRect()); }
  return () => {
    if (reduced()) return;
    for (const g of groups()) {
      const r0 = was.get(g.getAttribute('aria-label')), b = $(':scope > [aria-pressed="true"]', g); if (!r0 || !b) continue;
      const r1 = b.getBoundingClientRect(), gr = g.getBoundingClientRect(); if (Math.abs(r1.left - r0.left) < 1 || !r1.width) continue;
      for (const old of $$(':scope > .svc-glide', g)) old.remove();
      const pill = document.createElement('i'); pill.className = 'svc-glide'; pill.setAttribute('aria-hidden', 'true');
      pill.style.cssText = `left:${r1.left - gr.left - g.clientLeft}px;top:${r1.top - gr.top - g.clientTop}px;width:${r1.width}px;height:${r1.height}px`;
      g.prepend(pill); g.classList.add('svc-gliding');
      const dx = r0.left - r1.left, sw = r0.width / r1.width;
      done(spring(pill, 'soft', (q) => ({ transform: `translateX(${(dx * (1 - q)).toFixed(2)}px) scaleX(${(sw + (1 - sw) * q).toFixed(4)})` })), () => { pill.remove(); if (!$(':scope > .svc-glide', g)) g.classList.remove('svc-gliding'); });
    }
  };
}
/* il campione scelto: l'anello si stringe attorno e compare la spunta (snap) */
function svcChosen(el) {
  const b = $('.svc-sw[aria-pressed="true"]', el); if (!b) return;
  spring(b, 'snap', (q) => ({ transform: `scale(${(1.28 - 0.28 * q).toFixed(3)})`, opacity: o01(q) }), { pseudoElement: '::after' });
  const t = $('.svc-tick', b); if (t) spring(t, 'snap', (q) => ({ transform: `scale(${(0.5 + 0.5 * q).toFixed(3)})`, opacity: o01(q) }));
}
/* «Colore a piacere» si apre in altezza (soft) e si chiude in 140 ms; la freccia gira insieme */
function svcFree(v, el) {
  if (el._busy) return;
  const chev = (from, to, ms) => { const i = $('.svc-free-t > .ico', el); if (!i) return; if (ms) tween(i, [{ rotate: `${from}deg` }, { rotate: `${to}deg` }], ms); else spring(i, 'snap', (q) => ({ rotate: `${(from + (to - from) * q).toFixed(1)}deg` })); };
  if (SVC.open) {
    const f = $('.svc-free', el), h = f ? f.offsetHeight : 0; chev(-90, 90, 140);
    const end = () => { el._busy = false; SVC.open = false; svcSave(); svcBuild(v, el, '[data-svc="free"]'); };
    if (!f || reduced()) { end(); return; }
    el._busy = true; f.style.overflow = 'hidden'; done(tween(f, [{ height: `${h}px`, opacity: 1 }, { height: '0px', opacity: 0 }], 140, 'cubic-bezier(0.25,0.1,0.25,1)', { fill: 'forwards' }), end);
    return;
  }
  SVC.open = true; svcSave(); svcBuild(v, el, '[data-svc="free"]'); chev(90, -90);
  const f = $('.svc-free', el); if (!f) return; const h = f.offsetHeight; f.style.overflow = 'hidden';
  done(spring(f, 'soft', (q) => ({ height: `${(h * q).toFixed(1)}px`, opacity: o01(q * 1.4) })), () => { f.style.overflow = ''; });
}
function svcPlace(v, el) {
  const a = el._a, sr = v.stage.getBoundingClientRect();
  let room = sr.height - 16;
  if (a && a.isConnected && a.closest('.pdk') && PDF_HAND.side === 'basso') room = a.getBoundingClientRect().top - sr.top - 18;
  el.style.maxHeight = `${Math.max(220, Math.round(room))}px`;
  svzPlace(v, el, a && a.isConnected ? a : null, el._how);
}
function svcRefresh(v, el) {
  if (!el || !el.isConnected) return;
  const c = svcNow(), h = svcHex(c, v), hv = h ? svcRgbToHsv(svcRgb(h), SVC.hue) : { h: SVC.hue, s: 0, v: 0 };
  if (h && hv.s > 0.001) SVC.hue = hv.h;
  for (const b of $$('[data-svc-c]', el)) b.setAttribute('aria-pressed', String(svcKey(b.dataset.svcC) === svcKey(c)));
  for (const b of $$('[data-svc-fill]', el)) b.setAttribute('aria-pressed', String(b.dataset.svcFill === SVG_HAND.style.fill));
  for (const t of $$('[data-svc-tab]', el)) {
    const k = t.dataset.svcTab, q = svcOf(k), i = $('i', t); t.setAttribute('aria-pressed', String(svcTgt() === k));
    i.className = (k === 'stroke' ? 'svc-ring' : '') + (q === 'none' ? ' svc-none' : ''); i.style.cssText = k === 'stroke' ? `border-color:${svcSeen(q, v)}` : `background:${svcSeen(q, v)}`;
  }
  const gb = $('.svc-gbar i', el);
  if (gb) { const e = h || '#1d8a4e', lt = svcToHex(svcRgb(e).map((x) => x + (255 - x) * 0.75)); gb.style.background = SVC.kind[svcTgt()] === 'radial' ? `radial-gradient(circle, ${lt}, ${e})` : `linear-gradient(90deg, ${lt}, ${e})`; }
  const area = $('.svc-area', el);
  if (area) {
    area.style.background = `hsl(${SVC.hue} 100% 50%)`;
    const t = $('.svc-thumb', area); t.style.left = `${hv.s * 100}%`; t.style.top = `${(1 - hv.v) * 100}%`; t.style.background = h || 'transparent';
    area.setAttribute('aria-valuetext', `saturazione ${Math.round(hv.s * 100)} %, luminosità ${Math.round(hv.v * 100)} %`);
    const ht = $('.svc-hue .svc-thumb', el); ht.style.left = `${SVC.hue / 360 * 100}%`; ht.style.background = `hsl(${SVC.hue} 100% 50%)`; $('.svc-hue', el).setAttribute('aria-valuenow', String(Math.round(SVC.hue)));
    const inp = $('[data-svc-code]', el);
    if (document.activeElement !== inp) { inp.value = h ? svcCode(h, SVC.fmt) : ''; inp.removeAttribute('aria-invalid'); }
    inp.placeholder = h ? '' : 'Nessuno';
    $('.svc-tag', el).textContent = h ? svcName(c) || (c === 'currentColor' ? '' : 'Personalizzato') : '';
    const w = $('.svc-warn', el), seen = h && svcParse(svcSeen(c, v)), k = seen ? svcContrast(svcRgb(seen), svcRgb(svcPaper(v))) : 9;
    const show = k < 3 && svcTgt() === 'stroke'; w.hidden = !show;
    if (show) $('span', w).textContent = `Sul foglio si legge poco (contrasto ${String(Math.round(k * 10) / 10).replace('.', ',')}:1)`;
    const num = $('.svc-num input', el); if (document.activeElement !== num) num.value = String(svcAlpha());
    $('.svc-prev i', el).style.cssText = `background:${svcSeen(c, v)};opacity:${svcAlpha() / 100}`;
    const d = $('[data-svc="drop"]', el); d.setAttribute('aria-pressed', String(!!SVC.pick));
  }
}
function svcDrag(el, fn, done) {
  el.addEventListener('pointerdown', (ev) => {
    if (ev.button !== 0) return; ev.preventDefault(); el.focus({ preventScroll: true }); el.setPointerCapture(ev.pointerId);
    const r = el.getBoundingClientRect(), go = (m) => fn(clamp((m.clientX - r.left) / r.width, 0, 1), clamp((m.clientY - r.top) / r.height, 0, 1)); go(ev);
    const up = () => { el.removeEventListener('pointermove', go); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); if (done) done(); };
    el.addEventListener('pointermove', go); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  });
}
function svcWire(v, el) {
  const area = $('.svc-area', el); if (!area) return;
  const fromHsv = (s, val, commit) => { svcSet(v, svcToHex(svcHsvToRgb(SVC.hue, s, val)), { commit }); svcRefresh(v, el); };
  const base = () => svcHex(svcNow(), v) || '#ff0000';
  svcDrag(area, (x, y) => fromHsv(x, 1 - y, false), () => svcRecent(svcNow()));
  svcDrag($('.svc-hue', el), (x) => { SVC.hue = x * 360; const hv = svcRgbToHsv(svcRgb(base()), SVC.hue); fromHsv(hv.s || 1, hv.v || 1, false); }, () => svcRecent(svcNow()));
  area.addEventListener('keydown', (ev) => {
    const hv = svcRgbToHsv(svcRgb(svcHex(svcNow(), v) || '#000000'), SVC.hue), d = ev.shiftKey ? 0.1 : 0.01; let { s, v: val } = hv;
    if (ev.key === 'ArrowLeft') s -= d; else if (ev.key === 'ArrowRight') s += d; else if (ev.key === 'ArrowUp') val += d; else if (ev.key === 'ArrowDown') val -= d; else return;
    ev.preventDefault(); fromHsv(clamp(s, 0, 1), clamp(val, 0, 1), true);
  });
  $('.svc-hue', el).addEventListener('keydown', (ev) => {
    const d = ev.shiftKey ? 10 : 1;
    if (ev.key === 'ArrowLeft' || ev.key === 'ArrowDown') SVC.hue = (SVC.hue - d + 360) % 360; else if (ev.key === 'ArrowRight' || ev.key === 'ArrowUp') SVC.hue = (SVC.hue + d) % 360; else return;
    ev.preventDefault(); const hv = svcRgbToHsv(svcRgb(base()), SVC.hue); fromHsv(hv.s, hv.v, true);
  });
  const inp = $('[data-svc-code]', el);
  const take = () => { const h = svcParse(inp.value); if (!h) { inp.setAttribute('aria-invalid', 'true'); return false; } inp.removeAttribute('aria-invalid'); svcSet(v, h); svcRefresh(v, el); return true; };
  inp.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && !ev.isComposing) { ev.preventDefault(); if (take()) inp.select(); } });
  inp.addEventListener('input', () => { const h = svcParse(inp.value); inp.toggleAttribute('aria-invalid', !h && inp.value.trim() !== ''); if (h) { svcSet(v, h, { commit: false }); const keep = inp.value; svcRefresh(v, el); inp.value = keep; } });
  inp.addEventListener('blur', () => { if (inp.value.trim()) take(); svcRefresh(v, el); });
  $('[data-svc-fmt]', el).addEventListener('change', (ev) => { SVC.fmt = ev.target.value; svcSave(); svcRefresh(v, el); });
  /* l'opacità: si trascina (come la scheda dello spessore) o si scrive; niente cursori */
  const box = $('.svc-num', el), n = $('input', box);
  const put = (x) => { svcSetAlpha(x); n.value = String(svcAlpha()); svcRefresh(v, el); };
  box.addEventListener('pointerdown', (ev) => {
    if (document.activeElement === n || ev.button !== 0) return; ev.preventDefault(); const x0 = ev.clientX, a0 = svcAlpha(); let moved = false; box.setPointerCapture(ev.pointerId);
    const mv = (m) => { const dx = m.clientX - x0; if (Math.abs(dx) > 3) moved = true; if (moved) put(a0 + dx / (m.shiftKey ? 0.3 : 2)); };
    const up = () => { box.removeEventListener('pointermove', mv); box.removeEventListener('pointerup', up); if (!moved) { n.focus(); n.select(); } };
    box.addEventListener('pointermove', mv); box.addEventListener('pointerup', up);
  });
  n.addEventListener('keydown', (ev) => {
    if (ev.key === 'Enter') { const x = parseFloat(n.value.replace(',', '.')); if (!isNaN(x)) put(x); n.blur(); }
    else if (ev.key === 'ArrowUp' || ev.key === 'ArrowDown') { ev.preventDefault(); put(svcAlpha() + (ev.key === 'ArrowUp' ? 1 : -1) * (ev.shiftKey ? 10 : 1)); }
  });
  n.addEventListener('blur', () => { const x = parseFloat(n.value.replace(',', '.')); if (!isNaN(x)) put(x); else n.value = String(svcAlpha()); });
}
function svcClick(v, el, e) {
  const b = e.target.closest('button'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
  if (b.dataset.svcC) { const was = b.getAttribute('aria-pressed') === 'true'; svcSet(v, b.dataset.svcC); svcBuild(v, el, `[data-svc-c="${CSS.escape(b.dataset.svcC)}"]`); if (!was) svcChosen(el); return; }
  if (b.dataset.svcTab) { if (svcTgt() !== b.dataset.svcTab) svcFsSoon('toggle'); SVG_HAND.style.tgt = b.dataset.svcTab; svcAll(); svcBuild(v, el, `[data-svc-tab="${b.dataset.svcTab}"]`); return; }
  if (b.dataset.svcFill) { const glide = svcGlideFrom(el); SVG_HAND.style.fill = b.dataset.svcFill; svcAll(); svcRefresh(v, el); glide(); return; }
  if (b.dataset.svcKind) { SVC.kind[svcTgt()] = b.dataset.svcKind; svcBuild(v, el, `[data-svc-kind="${b.dataset.svcKind}"]`); return; }
  if (b.dataset.svcApp) { toast(`Nell'app: <b>${esc(b.dataset.svcApp)}</b> (Motore del disegno${b.dataset.svcId ? ` · <code>${esc(b.dataset.svcId)}</code>` : ''}).`, { log: false }); return; }
  const a = b.dataset.svc;
  if (a === 'swap') { svcSwap(); svcBuild(v, el, '[data-svc="swap"]'); }
  else if (a === 'reset') { svcDefaults(); svcBuild(v, el, '[data-svc="reset"]'); }
  else if (a === 'same') { if (!svkSimilar(v)) toast('Prima scegli una forma: poi «Scegli uguali» prende tutte quelle con gli stessi colori.', { log: false }); }
  else if (a === 'free') svcFree(v, el);
  else if (a === 'drop') { if (SVC.pick) svcPickEnd(v); else svcPickStart(v, el); }
  else if (a === 'addsw') {
    const h = svcHex(svcNow(), v); if (!h) return;
    if (!SVC.saved.some((x) => x.c === h)) SVC.saved.push({ c: h, name: `Campione ${SVC.saved.length + 1}` });
    svcSave(); svcBuild(v, el, '[data-svc="addsw"]'); toast('Salvato fra i campioni: lo trovi in «In questo disegno».', { log: false });
  }
}
/* sostituisce quella della v27: stesso nome, stessi due punti da cui si apre */
function svzColorPop(v, anchor, withFill, how) {
  const el = svzFloat(v, 'color', 'svc', '', anchor, {
    label: 'Colore di ciò che disegni', how,
    click: (e) => svcClick(v, el, e),
    keys: (e) => {
      if (e.target.matches('input, select')) return;
      if (svzFull() && svcFills() && (e.key === 'x' || e.key === 'X')) { e.preventDefault(); if (e.shiftKey) svcSwap(); else svcToggle(); svcBuild(v, el, '[data-svc-tab][aria-pressed="true"]'); return; }
      if (e.key === 'i' || e.key === 'I') { e.preventDefault(); if (SVC.pick) svcPickEnd(v); else svcPickStart(v, el); return; }
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        const sws = $$('.svc-sw', el), i = sws.indexOf(document.activeElement); if (i < 0) return;
        e.preventDefault(); const n = sws[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, sws.length - 1)]; n.focus();
      }
    },
  });
  if (!el) return;
  el._a = anchor || null; el._how = how; if (withFill) el.dataset.fill = '1';
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') e.stopPropagation(); });   /* Esc chiude la scheda e basta: lo strumento resta */
  svcBuild(v, el, '.svc-sw[aria-pressed="true"]');
  if (!$('.svc-sw[aria-pressed="true"]', el)) { const f = $('button', el); if (f) f.focus({ preventScroll: true }); }
}

/* il contagocce: tocca una forma del disegno (il colore del riempimento o del contorno, secondo che cosa colori) */
function svcPickAt(v, ov, e) {
  ov.style.pointerEvents = 'none'; const t = document.elementFromPoint(e.clientX, e.clientY); ov.style.pointerEvents = '';
  const p = t && svvHitAt(v, e.clientX, e.clientY, t), el = p && v.ctx && v.ctx.byPath.get(svvK(p)); if (!el) return null;
  const cs = getComputedStyle(el), f = cs.fill === 'none' ? null : svcParse(cs.fill), s = cs.stroke === 'none' ? null : svcParse(cs.stroke);
  return svcTgt() === 'fill' ? f || s : (svzFull() ? s || f : s || f);
}
function svcPickStart(v, el) {
  if (!SVC.open) { SVC.open = true; svcSave(); svcBuild(v, el); }
  const ov = document.createElement('div'), lp = document.createElement('div');
  ov.className = 'svc-pick'; lp.className = 'svc-loupe'; lp.hidden = true; v.stage.append(ov, lp);
  SVC.pick = { v, el, ov, lp, by: v.svzFBy }; v.svzFBy = ov;   /* il clic sul foglio non chiude la scheda */
  const at = (e) => { const r = v.stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  ov.addEventListener('pointermove', (e) => { const [x, y] = at(e), c = svcPickAt(v, ov, e); lp.hidden = !c; if (c) { lp.style.left = `${x}px`; lp.style.top = `${y}px`; lp.style.background = svcSeen(c, v); } });
  ov.addEventListener('pointerleave', () => { lp.hidden = true; });
  ov.addEventListener('pointerdown', (e) => { e.stopPropagation(); e.preventDefault(); });
  ov.addEventListener('click', (e) => {
    e.stopPropagation(); const c = svcPickAt(v, ov, e);
    if (!c) { toast('Niente sotto il contagocce: tocca una forma colorata.', { log: false }); return; }
    svcSet(v, c); svcPickEnd(v); svcRefresh(v, el);
  });
  svcRefresh(v, el); toast('Tocca una forma del disegno · Esc annulla', { log: false });
}
function svcPickEnd(v) {
  const P = SVC.pick; if (!P) return; SVC.pick = null; P.ov.remove(); P.lp.remove();
  if (P.v.svzFBy === P.ov) P.v.svzFBy = P.by;
  svcRefresh(P.v, P.el);
}
document.addEventListener('keydown', (e) => { if (SVC.pick && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); const el = SVC.pick.el; svcPickEnd(SVC.pick.v); const d = $('[data-svc="drop"]', el); if (d) d.focus(); } }, true);

/* ——— il menu radiale (v30c, approvato il 26/11/2026) ———
   Piccolo, solo icone: un anello di otto spicchi attorno al centro, a sinistra l'arco dei colori, a destra i pallini
   degli spessori (grandi come la punta; il numero sta solo nella pillola). Si apre con il clic della rotella (la rotella
   trascinata sposta il foglio, come prima), con «Menu radiale» nel menu del tasto destro, con Maiusc F10 e, su tocco e
   penna, con la pressione lunga. Il tasto destro apre sempre il menu contestuale; sul radiale aperto fissa una voce.
   Alla scelta il menu se ne va in 80 ms e il pezzo scelto diventa una bolla che rimbalza come una gelatina e scoppia. */
const SVR_G = { hub: 22, r0: 27, r1: 84, r2: 90, r3: 116, ic: 55.5, oc: 103, lift: 3, stepL: 12.4, stepR: 14, sp: 4 };
const SVR_DIRS = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'];
const SVR_NS = 'http://www.w3.org/2000/svg';
const SVR_EASE_IN = 'cubic-bezier(0.32,0,0.67,0)', SVR_EXPO = 'cubic-bezier(0.16,1,0.3,1)', SVR_FAST = 'cubic-bezier(0.2,0,0.4,1)';
if (!SPRING.elastic) SPRING.elastic = [420, 20];   /* la molla «elastic» di Fub, per la puntina che compare */
const svrRad = (d) => d * Math.PI / 180;
const svrPos = (a, r) => [r * Math.sin(svrRad(a)), -r * Math.cos(svrRad(a))];
const svrF = (n) => Math.round(n * 100) / 100;
const svrPt = (p) => `${svrF(p[0])} ${svrF(p[1])}`;
const svrLoc = (a, x, y) => { const A = svrRad(a), s = Math.sin(A), c = Math.cos(A); return [x * c + y * s, x * s - y * c]; };
const svrPassi = (n) => (n === 1 ? '1 passo' : `${n} passi`);
/* una fetta d'anello con gli angoli tondi veri (raccordi tangenti ai lati e agli archi) */
function svrTile(r0, r1, a0, a1, g, ro, ri) {
  const d = g / 2;
  const fo = (() => { const cx = d + ro, cy = Math.sqrt(Math.max(0, (r1 - ro) ** 2 - cx * cx)), k = r1 / (r1 - ro); return { L: [d, cy], C: [cx * k, cy * k] }; })();
  const fi = (() => { const cx = d + ri, cy = Math.sqrt(Math.max(0, (r0 + ri) ** 2 - cx * cx)), k = r0 / (r0 + ri); return { L: [d, cy], C: [cx * k, cy * k] }; })();
  const m = (p) => [-p[0], p[1]];
  return `M${svrPt(svrLoc(a0, ...fi.L))}L${svrPt(svrLoc(a0, ...fo.L))}A${ro} ${ro} 0 0 1 ${svrPt(svrLoc(a0, ...fo.C))}`
    + `A${r1} ${r1} 0 0 1 ${svrPt(svrLoc(a1, ...m(fo.C)))}A${ro} ${ro} 0 0 1 ${svrPt(svrLoc(a1, ...m(fo.L)))}`
    + `L${svrPt(svrLoc(a1, ...m(fi.L)))}A${ri} ${ri} 0 0 1 ${svrPt(svrLoc(a1, ...m(fi.C)))}`
    + `A${r0} ${r0} 0 0 0 ${svrPt(svrLoc(a0, ...fi.C))}A${ri} ${ri} 0 0 1 ${svrPt(svrLoc(a0, ...fi.L))}Z`;
}
const svrDonut = (r0, r1) => `M${r1} 0A${r1} ${r1} 0 1 1 ${-r1} 0A${r1} ${r1} 0 1 1 ${r1} 0ZM${r0} 0A${r0} ${r0} 0 1 0 ${-r0} 0A${r0} ${r0} 0 1 0 ${r0} 0Z`;
const svrAngIn = (a, s0, s1) => { const x = ((a - s0) % 360 + 360) % 360; return x <= ((s1 - s0) % 360 + 360) % 360; };
/* un'icona di Fub (o del motore) dentro il disegno del radiale, centrata in 0,0 */
const svrIco = (html, s) => html.replace('<svg ', `<svg x="${-s / 2}" y="${-s / 2}" width="${s}" height="${s}" `);
const svrDot = (w) => Math.min(13, 2.5 + Math.sqrt(w) * 2.6);   /* il pallino dello spessore: cresce come la punta, mai oltre 13 */
function svrRainbow(r) {
  const cols = ['#d55e00', '#e69f00', '#f0e442', '#009e73', '#56b4e9', '#0072b2', '#cc79a7'];
  return cols.map((c, i) => { const a0 = i * 360 / cols.length, a1 = (i + 1) * 360 / cols.length + 0.6; return `<path d="M0 0L${svrPt(svrPos(a0, r))}A${r} ${r} 0 0 1 ${svrPt(svrPos(a1, r))}Z" fill="${c}"/>`; }).join('')
    + '<path class="svr-plus" d="M0 -3.2V3.2M-3.2 0H3.2"/>';
}
/* il colore della bolla e dell'alone: il nero e «del testo» prendono il colore del testo, «Nessuno» il rosso */
const svrBurst = (c, v) => (c === 'none' ? 'var(--danger)' : c === 'currentColor' || svcKey(c) === '#1c1f1e' ? 'var(--text)' : svcSeen(c, v));
const svrWs = () => (svzFull() ? 'full' : 'simple');
const svrCurTool = () => (svzFull() ? SVZ.id : SVG_HAND.tool);
const svrUnit = () => SVZ.unit[svzWs()];
const svrW = (px) => `${svzNum(svzTo(px, svrUnit()))} ${svrUnit()}`;
/* posti stabili: ciò che si usa entra al posto del meno usato che non è fissato */
function svrPlace(arr, val, kind) {
  if (val == null || arr.some((x) => svcKey(x) === svcKey(val))) return;
  let best = -1, low = Infinity;
  arr.forEach((x, i) => { if (SVR.pins[svrWs()][kind + i]) return; const u = SVR.used[kind + svcKey(x)] || 0; if (u < low) { low = u; best = i; } });
  if (best >= 0) { arr[best] = val; svcSave(); }
}
function svrSync() { const sl = SVR.slots[svrWs()], id = svrCurTool(); if (id && svzT(id, svzFull())) svrPlace(sl.tools, id, 't'); const c = svcNow(); if (c !== 'none') svrPlace(sl.colors, c, 'c'); }
function svrItems(v) {
  const ws = svrWs(), full = ws === 'full', sl = SVR.slots[ws], st = SVG_HAND.style, cur = svcNow(), tgt = svcTgt(), fills = full && svcFills();
  const toWhat = fills ? (tgt === 'fill' ? 'al riempimento' : 'al contorno') : '';
  const U = v.d.undo, R2 = v.d.redo, L = [];
  L.push({ key: 'n', a: 0, kind: 'cmd', icon: 'undo', label: 'Annulla', stay: true, disabled: !U.length, why: 'Niente da annullare',
    detail: U.length ? `«${U[U.length - 1].label}»` : '', run: () => { const x = U[U.length - 1].label; svkUndo(v); SVR.msg = `Annullato «${x}»`; } });
  L.push({ key: 's', a: 180, kind: 'cmd', icon: 'redo', label: 'Ripeti', stay: true, disabled: !R2.length, why: 'Niente da ripetere',
    detail: R2.length ? `«${R2[R2.length - 1].label}»` : '', run: () => { const x = R2[R2.length - 1].label; svkRedo(v); SVR.msg = `Ripetuto «${x}»`; } });
  [['e', 90], ['ne', 45], ['se', 135]].forEach(([k, a], i) => {
    const id = sl.tools[i], T = svzT(id, full, 18); if (!T) return; const on = id === svrCurTool();
    L.push({ key: k, a, kind: 'tool', slot: 't' + i, tool: id, iconHtml: T.icon, label: T.n, on, detail: on ? 'in uso' : '', flash: [T.n, ''], run: () => { svzPick(v, id); SVR.used['t' + id] = ++SVR.tick; svcSave(); } });
  });
  [['w', 270], ['nw', 315], ['sw', 225]].forEach(([k, a], i) => {
    const c = sl.colors[i], nm = svcName(c) || c.toUpperCase();
    L.push({ key: k, a, kind: 'color', slot: 'c' + i, c, label: nm, on: svcKey(c) === svcKey(cur), detail: [c === 'currentColor' ? '' : c.toUpperCase(), toWhat].filter(Boolean).join(' · '), flash: [nm, toWhat], run: () => svcSet(v, c) });
  });
  for (const it of L) { it.pin = !!(it.slot && SVR.pins[ws][it.slot]); it.s0 = it.a - 22.5; it.s1 = it.a + 22.5; }
  /* l'arco dei colori, dal basso: «Altri colori…» · (Nessuno, nel Completo) Del testo e i colori di sempre · (riempimento o contorno, in cima) */
  const oc = [...(full ? ['none'] : []), 'currentColor', ...PDK_INK.map((x) => x[0])];
  const span = (oc.length + 1 + (fills ? 1 : 0)) * SVR_G.stepL + SVR_G.sp * (fills ? 2 : 1);
  let a = 270 - span / 2; const left = [];
  const put = (o) => { o.s0 = a; o.s1 = a + SVR_G.stepL; o.a = a + SVR_G.stepL / 2; o.outer = true; a += SVR_G.stepL; left.push(o); };
  put({ key: 'more', kind: 'more', label: 'Altri colori…', detail: 'il selettore completo', noFlash: true, run: () => svrMore(v) });
  a += SVR_G.sp;
  oc.forEach((c, i) => { const nm = svcName(c) || c.toUpperCase(); put({ key: 'o' + i, kind: 'color', c, label: nm, on: svcKey(c) === svcKey(cur), detail: [c === 'none' || c === 'currentColor' ? '' : c.toUpperCase(), toWhat].filter(Boolean).join(' · '), flash: [nm, toWhat], run: () => svcSet(v, c) }); });
  if (fills) { a += SVR_G.sp; put({ key: 'fs', kind: 'fs', stay: true, label: 'Riempimento o contorno', detail: tgt === 'fill' ? 'ora colori il riempimento' : 'ora colori il contorno', run: () => { svcToggle(); SVR.fsSwap = true; } }); }
  const W = SVZ.wmine, n = W.length;
  const right = W.map((w, i) => {
    const s0 = 90 - n * SVR_G.stepR / 2 + SVR_G.stepR * i, on = Math.abs(w - st.s) < 1e-6;
    return { key: 'w' + i, kind: 'width', wd: w, s0, s1: s0 + SVR_G.stepR, a: s0 + SVR_G.stepR / 2, outer: true, label: `Spessore ${svrW(w)}`, on, detail: on ? 'in uso' : '', flash: [`Spessore ${svrW(w)}`, ''], run: () => svzWSet(v, w) };
  });
  return [...L, ...left, ...right];
}
/* ogni segno è disegnato attorno a 0,0: così salta e si schiaccia sul suo centro */
function svrSign(o, v) {
  if (o.kind === 'tool') return svrIco(o.iconHtml, 18);
  if (o.kind === 'cmd') return svrIco(ic(o.icon, 18), 18);
  if (o.kind === 'width') return `<circle class="svr-wd" r="${svrF(svrDot(o.wd) / 2)}"/>`;
  if (o.kind === 'more') return svrRainbow(6.5);
  if (o.kind === 'fs') {
    const fc = svcSeen(svcOf('fill'), v), sc = svcSeen(svcOf('stroke'), v), front = svcTgt(), other = front === 'fill' ? 'stroke' : 'fill';
    const none = (r) => `<path class="svr-x" d="M${-r * 0.66} ${r * 0.66}L${r * 0.66} ${-r * 0.66}"/>`;
    const dot = (w) => (w === 'fill' ? `<circle class="svr-sw" r="4.6" fill="${fc}"/>${svcOf('fill') === 'none' ? none(4.6) : ''}`
      : `<circle r="3.7" fill="var(--tile)" stroke="${svcOf('stroke') === 'none' ? 'var(--tile)' : sc}" stroke-width="2.2"/><circle r="5" fill="none" class="svr-sw"/>${svcOf('stroke') === 'none' ? none(5) : ''}`);
    return `<g data-fs="${other}" transform="translate(2.8 2.8)">${dot(other)}</g><g data-fs="${front}" transform="translate(-2.8 -2.8)">${dot(front)}</g>`;
  }
  const r = o.outer ? 6.5 : 7;
  const body = o.c === 'none' ? `<circle r="${r}" fill="var(--tile)" stroke="var(--muted)" stroke-width="1.2"/>${`<path class="svr-x" d="M${-r * 0.66} ${r * 0.66}L${r * 0.66} ${-r * 0.66}"/>`}`
    : `<circle class="svr-sw" r="${r}" fill="${svcSeen(o.c, v)}"/>`;
  return `${body}${o.on ? `<circle class="svr-ring-on" r="${r + 3}"/>` : ''}<circle class="svr-ring-hot" r="${r + 3}"/>`;
}
const svrWhere = (o) => svrPos(o.a, o.outer ? SVR_G.oc : SVR_G.ic);
const svrFind = (k) => SVR.items.find((i) => i.key === k);
function svrRender() {
  const v = SVR.v; if (!SVR.el || !v) return;
  for (const k in SVR.mv) SVR.mv[k].ch.rest();
  if (SVR.nch) SVR.nch.rest();
  SVR.items = svrItems(v);
  const left = SVR.items.filter((i) => i.outer && i.kind !== 'width'), right = SVR.items.filter((i) => i.kind === 'width');
  const band = (L) => (L.length ? `<path class="svr-band" d="${svrTile(SVR_G.r2, SVR_G.r3, L[0].s0 - 1.6, L[L.length - 1].s1 + 1.6, 0, 12.5, 12.5)}"/>` : '');
  const its = SVR.items.map((o) => {
    const p = svrWhere(o);
    const hw = o.outer ? `<circle class="svr-hw" cx="${svrF(p[0])}" cy="${svrF(p[1])}" r="11"/>` : `<path class="svr-hw" d="${svrTile(SVR_G.r0 + 3, SVR_G.r1 - 3, o.s0, o.s1, 4, 10, 6)}"/>`;
    const q = svrPos(o.a, 76), on = !o.outer && o.on && o.kind === 'tool' ? `<circle class="svr-ondot" cx="${svrF(q[0])}" cy="${svrF(q[1])}" r="1.7"/>` : '';
    const pin = o.pin ? `<g class="svr-pin" transform="translate(${svrPt(svrPos(o.a, 38))})"><g data-pin>${svrIco(ic('svc-pin', 10), 10)}</g></g>` : '';
    const role = o.kind === 'color' || o.kind === 'width' ? `menuitemradio" aria-checked="${!!o.on}` : 'menuitem';
    return `<g class="svr-it" id="svr-${o.key}" role="${role}" aria-label="${esc(o.label + (o.detail ? ', ' + o.detail : ''))}" data-svr="${o.key}"${o.on ? ' data-on=""' : ''}${o.disabled ? ' data-off="" aria-disabled="true"' : ''}>${hw}${on}${pin}<g class="svr-mv" transform="translate(${svrPt(p)})"><g class="svr-rp">${svrSign(o, v)}</g></g></g>`;
  }).join('');
  SVR.el.innerHTML = `<div class="svr-at" style="left:${SVR.x}px;top:${SVR.y}px"><div class="svr-ring"><svg class="svr-svg" viewBox="-160 -160 320 320">`
    + `<g class="svr-rs" aria-hidden="true"><path class="svr-donut" fill-rule="evenodd" d="${svrDonut(SVR_G.r0, SVR_G.r1)}"/><circle class="svr-well" r="${SVR_G.r0 + 0.5}"/>${band(left)}${band(right)}<circle class="svr-hub-b" r="${SVR_G.hub}"/></g>`
    + `<g class="svr-hub" id="svr-c" role="menuitem" aria-label="Chiudi"><circle class="svr-hub-glow" r="${SVR_G.hub + 3}"/><circle class="svr-hub-line" r="${SVR_G.hub + 0.4}"/><circle class="svr-hub-ring" r="${SVR_G.hub - 1.6}"/><g class="svr-hub-in"></g></g>`
    + `<path class="svr-notch" d="M0 -26.2L-3.2 -23L3.2 -23Z" aria-hidden="true"/>${its}</svg></div><div class="svr-read" aria-live="polite"></div></div>`;
  /* lo spicchio indicato sale di 3 px verso fuori e il suo segno cresce appena: molla snap, inseguita */
  const prev = SVR.mv; SVR.mv = {};
  for (const o of SVR.items) {
    const mv = $(`[data-svr="${o.key}"] .svr-mv`, SVR.el), p = svrWhere(o), ux = Math.sin(svrRad(o.a)), uy = -Math.cos(svrRad(o.a));
    const lift = o.outer ? 0 : SVR_G.lift, grow = o.outer ? (o.kind === 'width' ? 0.25 : 0.16) : 0.12;
    const ch = chaser(1, 'snap', (x) => mv.setAttribute('transform', `translate(${svrF(p[0] + ux * lift * x[0])} ${svrF(p[1] + uy * lift * x[0])}) scale(${(1 + grow * x[0]).toFixed(3)})`));
    const goal = prev[o.key] ? prev[o.key].goal : 0; ch.set([goal], true); SVR.mv[o.key] = { ch, goal };
  }
  const nEl = $('.svr-notch', SVR.el), nWas = SVR.nX || 0;
  SVR.nch = chaser(1, 'snap', (x) => { SVR.nX = x[0]; nEl.setAttribute('transform', `rotate(${svrF(x[0])})`); }); SVR.nch.set([nWas], true);
  SVR.cKey = null; svrHot(SVR.hot, true);
  if (SVR.fsSwap) {
    SVR.fsSwap = false;
    for (const g of $$('[data-fs]', SVR.el)) { const front = g.dataset.fs === svcTgt(); spring(g, 'snap', (q) => { const s = front ? 5.6 * (1 - q) - 2.8 : -5.6 * (1 - q) + 2.8; return { transform: `translate(${svrF(s)}px, ${svrF(s)}px)` }; }); }
  }
}
/* il centro: lo strumento in uso cerchiato del suo colore; mentre si indica, l'anteprima */
function svrCenter(o) {
  const v = SVR.v, h = $('.svr-hub', SVR.el); if (!h) return;
  let col = svcNow(), icon = null, dot = 0;
  if (o && o.kind === 'color') col = o.c;
  if (o && o.kind === 'tool') icon = o.iconHtml;
  if (o && o.kind === 'width') dot = o.wd;
  const ring = $('.svr-hub-ring', h);
  ring.style.stroke = col === 'none' ? 'var(--danger)' : svcSeen(col, v); ring.style.strokeDasharray = col === 'none' ? '3 3' : '';
  h.toggleAttribute('data-quiet', !!(o && (o.kind === 'cmd' || o.kind === 'more' || o.kind === 'fs')));
  let html;
  if (dot) { const d = clamp(2 + dot * 2.6 * v.z, 2, 18); html = `<circle class="svr-sw" r="${svrF(d / 2)}" fill="${svcSeen(col === 'none' ? 'currentColor' : col, v)}"/>`; }
  else { if (!icon) { const T = svzT(svrCurTool(), svzFull(), 18); icon = T ? T.icon : ic('pencil', 18); } html = svrIco(icon, 18); }
  if (html === SVR.cKey) return;
  const first = SVR.cKey === null; SVR.cKey = html; const inn = $('.svr-hub-in', h); inn.innerHTML = `<g class="svr-hub-g">${html}</g>`;
  /* l'anteprima cambia: il nuovo segno arriva con la molla snap, da un poco più piccolo */
  if (!first) spring(inn.firstElementChild, 'snap', (q) => ({ transform: `scale(${(0.82 + 0.18 * q).toFixed(3)})`, opacity: o01(0.35 + 0.65 * q) }));
}
/* la pillola che dice tutto, sopra il radiale */
function svrRead(o) {
  const el = $('.svr-read', SVR.el); if (!el) return;
  const T = svzT(svrCurTool(), svzFull()), nm = T ? T.n : 'Disegno';
  if (SVR.hot === 'c') { el.innerHTML = 'Chiudi <span>senza fare niente</span>'; return; }
  if (!o) {
    const what = svcName(svcNow()) || svcNow();
    el.innerHTML = `${esc(nm)} <span>${esc(what)} · ${esc(svrW(SVG_HAND.style.s))}</span>`; return;
  }
  if (SVR.msg && (o.key === 'n' || o.key === 's')) { const left = SVR.v.d.undo.length; el.innerHTML = `${esc(SVR.msg)} <span>${left ? `ancora ${svrPassi(left)}` : 'era il primo passo'}</span>`; return; }
  if (o.disabled) { el.innerHTML = `${esc(o.label)} <span class="svr-warn">${esc(o.why)}</span>`; return; }
  const tip = SVR.dwell && o.slot ? ` <span>· tasto destro: ${o.pin ? 'non fissare più' : 'fissa qui'}</span>` : '';
  el.innerHTML = `${esc(o.label)}${o.detail ? ` <span>${esc(o.detail)}</span>` : ''}${o.pin && !SVR.dwell ? ' <span>· fissato</span>' : ''}${tip}`;
}
function svrHot(k, force) {
  if (k !== SVR.hot) { SVR.msg = ''; SVR.dwell = false; clearTimeout(SVR.dwellT); }
  const changed = k !== SVR.hot; SVR.hot = k; if (!SVR.el) return;
  for (const g of $$('[data-svr]', SVR.el)) g.toggleAttribute('data-hot', g.dataset.svr === k);
  $('.svr-hub', SVR.el).toggleAttribute('data-hot', k === 'c');
  if (k) SVR.el.setAttribute('aria-activedescendant', `svr-${k}`); else SVR.el.removeAttribute('aria-activedescendant');
  const o = svrFind(k);
  for (const it of SVR.items) { const m = SVR.mv[it.key], g = it === o && !it.disabled ? 1 : 0; if (m && (m.goal !== g || force)) { m.goal = g; m.ch.set([g]); } }
  /* la tacca verde sul bordo del centro gira verso la voce indicata (snap), per la via più corta */
  const n = $('.svr-notch', SVR.el);
  if (o) { const back = !n.classList.contains('svr-on'), cur = SVR.nX || 0, goal = back ? o.a : cur + ((o.a - cur + 540) % 360 - 180); SVR.nch.set([goal], back); n.classList.add('svr-on'); }
  else n.classList.remove('svr-on');
  svrCenter(o && !o.disabled ? o : null); svrRead(o);
  if (o && o.slot && (changed || force) && !SVR.dwell) SVR.dwellT = setTimeout(() => { if (SVR.hot === k && SVR.el) { SVR.dwell = true; svrRead(o); } }, 1100);
}
function svrOpen(v, x, y, held) {
  svrClose(); svzFloatOff(v); pdkPopOff(v); closeMenu(); hideTip();
  const W = v.stage.clientWidth, Hh = v.stage.clientHeight;
  SVR.v = v; SVR.x = W >= 270 ? clamp(x, 130, W - 130) : W / 2; SVR.y = Hh >= 300 ? clamp(y, 165, Hh - 125) : Hh / 2;
  SVR.held = held; SVR.hot = null; SVR.msg = ''; SVR.down = null; SVR.mv = {}; SVR.nX = 0; svrSync();
  const el = SVR.el = document.createElement('div'); el.className = 'svr'; el.setAttribute('role', 'menu'); el.setAttribute('aria-label', 'Menu radiale'); el.tabIndex = -1;
  v.stage.append(el); svrRender(); el.focus({ preventScroll: true });
  /* come il .draw-radial dell'app: si accende con la molla soft, l'anello arriva da 0,8, le otto voci da 0,6 una dopo l'altra */
  const at = $('.svr-at', el);
  spring(at, 'soft', (q) => ({ opacity: o01(q) }));
  spring($('.svr-ring', el), 'soft', (q) => ({ transform: `scale(${(0.8 + 0.2 * q).toFixed(4)})` }));
  spring($('.svr-read', el), 'snap', (q) => ({ transform: `translateY(${svrF(-4 * (1 - q))}px)` }));
  SVR_DIRS.forEach((k, i) => spring($(`[data-svr="${k}"] .svr-rp`, el), 'soft', (q) => ({ transform: `scale(${(0.6 + 0.4 * q).toFixed(3)})`, opacity: q }), { delay: i * 12, fill: 'backwards' }));
}
/* l'alone dietro il pezzo scelto: sfumato, senza linee */
function svrBloom(o, mv, r) {
  const b = document.createElementNS(SVR_NS, 'circle');
  b.setAttribute('class', 'svr-bloom'); b.setAttribute('r', r); b.style.fill = o.kind === 'color' ? svrBurst(o.c, SVR.v) : 'var(--accent)';
  mv.insertBefore(b, mv.firstChild); return b;
}
/* la gelatina della scelta: una molla tesa e veloce (k 1500, c 24): va oltre di un terzo a 85 ms, torna indietro a 170.
   Campionata a 240 Hz, così anche al rallentatore resta tonda. */
function svrJelly(ms, k = 1500, c = 24) {
  const n = Math.round(ms * 0.24), h = ms / n / 8000, out = []; let x = 0, v = 0;
  for (let i = 0; i <= n; i++) { out.push({ t: i / n, ms: ms * i / n, x, v }); for (let j = 0; j < 8; j++) { v += (k * (1 - x) - c * v) * h; x += v * h; } }
  return out;
}
/* il pezzo scelto diventa una bolla: schizza fuori allungato nel verso in cui corre, va oltre, torna indietro schiacciandosi,
   a 200 ms scoppia (×1,34 e via in 70 ms). Finito a 270. */
const SVR_POP = 200, SVR_POP_MS = 70, SVR_PICK = SVR_POP + SVR_POP_MS;
function svrPicked(keep, o) {
  const it = $('.svr-it', keep), hw = $('.svr-hw', it), mv = $('.svr-mv', it), rp = $('.svr-rp', it), ux = Math.sin(svrRad(o.a)), uy = -Math.cos(svrRad(o.a));
  rp.classList.remove('svr-down'); for (const r of it.querySelectorAll('.svr-ring-hot, .svr-ring-on, .svr-pin')) r.remove();
  if (o.kind === 'color') it.style.setProperty('--pick', `color-mix(in srgb, ${svrBurst(o.c, SVR.v)} 34%, var(--tile))`);
  const jl = document.createElementNS(SVR_NS, 'g'), bub = document.createElementNS(SVR_NS, 'circle');
  bub.setAttribute('class', 'svr-bub'); bub.setAttribute('r', o.outer ? 12.5 : 17);
  const glow = svrBloom(o, mv, o.outer ? 14 : 19); mv.appendChild(jl); jl.append(bub, rp);
  const th = o.a - 90, out = o.outer ? 3 : 5, J = [], B = [], P = [];
  for (const s of svrJelly(SVR_PICK)) {
    const u = clamp((s.ms - SVR_POP) / SVR_POP_MS, 0, 1);
    const burst = 1 + 0.34 * (1 - (1 - u) * (1 - u));      /* lo scoppio: cresce di colpo… */
    const sq = clamp(s.v * 0.011, -0.16, 0.16);             /* …mentre corre si allunga nel suo verso e si stringe di traverso */
    const jel = (sc) => `rotate(${svrF(th)}deg) scale(${(sc * burst * (1 + sq)).toFixed(3)}, ${(sc * burst * (1 - 0.8 * sq)).toFixed(3)}) rotate(${svrF(-th)}deg)`;
    J.push({ offset: s.t, transform: `translate(${svrF(ux * out * s.x)}px, ${svrF(uy * out * s.x)}px)`, opacity: (1 - u * u).toFixed(3) });
    B.push({ offset: s.t, transform: jel(0.55 + 0.45 * s.x) });
    P.push({ offset: s.t, transform: jel(0.82 + 0.46 * s.x) });
  }
  const T = { duration: SVR_PICK * SLOW, easing: 'linear', fill: 'both' };
  jl.animate(J, T); bub.animate(B, T); rp.animate(P, T);
  hw.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90 * SLOW, easing: SVR_FAST, fill: 'both' });
  glow.animate([{ transform: 'scale(.5)', opacity: 0.4 }, { transform: 'scale(1.7)', opacity: 0 }], { duration: 220 * SLOW, easing: SVR_EXPO, fill: 'both' });
}
/* chiudere: senza scelta svanisce come gli altri menu di Fub (120 ms); con una scelta se ne va in 80 ms allargandosi appena,
   e resta solo la bolla. Le immagini che escono sono copie ferme: niente ruoli né id, non si toccano. */
function svrClose(refocus, o) {
  clearTimeout(SVR.dwellT); svrPressStop();
  const v = SVR.v, el = SVR.el;
  for (const k in SVR.mv) SVR.mv[k].ch.rest(); SVR.mv = {}; if (SVR.nch) SVR.nch.rest();
  if (el) {
    const at = $('.svr-at', el);
    if (!reduced() && at && v) {
      const ghost = (keepKey) => {
        const g = at.cloneNode(true); g.classList.add('svr-ghost'); g.inert = true; g.setAttribute('aria-hidden', 'true');
        for (const n of g.querySelectorAll('[id]')) n.removeAttribute('id');
        for (const n of g.querySelectorAll('[role]')) n.removeAttribute('role');
        if (keepKey) { $('.svr-read', g).remove(); for (const n of [...$('.svr-svg', g).children]) if (n.dataset.svr !== keepKey) n.remove(); }
        v.stage.append(g); return g;
      };
      const g = ghost(null);
      if (o) {
        const was = $(`[data-svr="${o.key}"]`, g); if (was) was.style.visibility = 'hidden';
        const keep = ghost(o.key); keep.classList.add('svr-keep');
        g.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 80 * SLOW, easing: SVR_FAST, fill: 'both' }).finished.then(() => g.remove(), () => g.remove());
        $('.svr-ring', g).animate([{ transform: 'scale(1)' }, { transform: 'scale(1.1)' }], { duration: 80 * SLOW, easing: SVR_EXPO, fill: 'both' });
        svrPicked(keep, o); setTimeout(() => keep.remove(), (SVR_PICK + 30) * SLOW);
      } else g.animate([{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(.96)' }], { duration: 120 * SLOW, easing: SVR_EASE_IN, fill: 'both' }).finished.then(() => g.remove(), () => g.remove());
    }
    el.remove();
  }
  SVR.el = null; SVR.hot = null; SVR.held = null; SVR.down = null;
  if (refocus && v && v.on !== false) v.stage.focus({ preventScroll: true });
}
function svrHit(x, y, held) {
  const dx = x - SVR.x, dy = y - SVR.y, d = Math.hypot(dx, dy);
  if (d < SVR_G.hub + 3) return 'c';
  const a = (Math.atan2(dx, -dy) * 180 / Math.PI + 360) % 360;
  if (d >= SVR_G.r1 + 2) { if (d > SVR_G.r3 + 22 && !held) return null; const o = SVR.items.find((i) => i.outer && svrAngIn(a, i.s0, i.s1)); if (o) return o.key; }
  return SVR_DIRS[Math.round(a / 45) % 8];
}
/* il nome di ciò che si è scelto, al centro: arriva con la molla snap dopo 60 ms, a 600 ms sbiadisce */
function svrFlash(v, fl, x, y) {
  const f = document.createElement('div'); f.className = 'svr-flash'; f.setAttribute('aria-hidden', 'true');
  f.innerHTML = `${esc(fl[0])}${fl[1] ? ` <span>${esc(fl[1])}</span>` : ''}`;
  f.style.left = `${x}px`; f.style.top = `${y}px`; v.stage.append(f);
  if (!spring(f, 'snap', (q) => ({ opacity: o01(q), transform: `translateY(${svrF(4 * (1 - q))}px)` }), { delay: 60, fill: 'both' })) f.style.opacity = 1;
  setTimeout(() => { if (reduced()) { f.remove(); return; } done(tween(f, [{ opacity: 1 }, { opacity: 0 }], 120, SVR_EASE_IN, { fill: 'forwards' }), () => f.remove()); }, 600 * SLOW);
}
function svrRun(k) {
  if (k === 'c') { svrClose(true); return; }
  const o = svrFind(k); if (!o) return;
  if (o.disabled) { svrHot(k); return; }   /* una voce spenta non chiude: dice perché nella pillola */
  if (o.stay) { o.run(); SVR.held = null; const m = SVR.msg; svrRender(); SVR.msg = m; svrHot(k, true); svrRead(svrFind(k)); svrPulse(k); return; }
  const v = SVR.v, x = SVR.x, y = SVR.y; svrClose(!o.noFlash, o); o.run(); if (!o.noFlash && o.flash) svrFlash(v, o.flash, x, y);
}
/* Annulla, Ripeti, riempimento/contorno: il menu resta, il segno fa un piccolo rimbalzo a gelatina con un alone appena */
function svrPulse(k) {
  const o = svrFind(k), mv = SVR.el && $(`[data-svr="${k}"] .svr-mv`, SVR.el); if (!o || !mv || reduced()) return;
  $('.svr-rp', mv).animate(svrJelly(420).map((s) => ({ offset: s.t, transform: `scale(${(0.8 + 0.2 * s.x).toFixed(3)})` })), { duration: 420 * SLOW, easing: 'linear' });
  const b = svrBloom(o, mv, o.outer ? 11 : 14);
  b.animate([{ transform: 'scale(.45)', opacity: 0.28 }, { transform: 'scale(1.35)', opacity: 0 }], { duration: 300 * SLOW, easing: SVR_EXPO, fill: 'both' }).finished.then(() => b.remove(), () => b.remove());
}
function svrPin(k) {
  const o = svrFind(k); if (!o || !o.slot) return; const P = SVR.pins[svrWs()]; P[o.slot] = !P[o.slot]; svcSave(); SVR.dwell = false; svrRender(); svrHot(k, true);
  const pin = P[o.slot] && $(`[data-svr="${k}"] [data-pin]`, SVR.el); if (pin) spring(pin, 'elastic', (q) => ({ transform: `scale(${(0.4 + 0.6 * q).toFixed(3)})`, opacity: o01(q * 1.5) }));
}
function svrPress(k, on) { const g = SVR.el && k && $(`[data-svr="${k}"]:not([data-off]) .svr-rp`, SVR.el); if (g) g.classList.toggle('svr-down', on); }
function svrMore(v) {
  const a = svzFull() ? $('[data-svz="fs"]', v.dock) : v.svzO && !v.svzO.hidden ? $('[data-svzo="pal"]', v.svzO) : null;
  if (a && a.offsetParent) svzColorPop(v, a, svzFull()); else svzColorPop(v, null, false, 'center');
}
const svrAt = (v, e) => { const r = v.stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
/* dove il radiale si può aprire: il disegno in modifica, con l'astuccio. `touch`: la pressione lunga, che con Scegli e Nodi
   servirebbe a trascinare, lì non apre */
function svrOk(v, t, touch) {
  if (v.mode !== 'modifica' || v.d.err || !v.d.good || v.type || v.dock.hidden) return false;
  if (touch && (SVG_HAND.tool === 'select' || SVG_HAND.tool === 'nodes')) return false;
  return !(t && t.closest && t.closest(SVK_OWN));
}
const svrViewOf = (t) => { for (const v of svvLive) if (v.stage.contains(t)) return v; return null; };
function svrPressStop() { if (SVR.press) { cancelAnimationFrame(SVR.press.raf); SVR.press.el.remove(); SVR.press = null; } }
/* i tasti del mouse. Rotella: cliccata apre il radiale (o lo chiude, se ci si clicca sopra), trascinata sposta il foglio come
   sempre. Tasto destro: il menu contestuale; sul radiale aperto, su uno strumento o un colore, lo fissa. Sinistro sul radiale
   sceglie al rilascio; fuori lo chiude e basta. */
document.addEventListener('pointerdown', (e) => {
  SVR.eat = false;
  if (SVR.el) {
    const v = SVR.v;
    if (!v.stage.contains(e.target)) { svrClose(false); return; }
    const [x, y] = svrAt(v, e), k = svrHit(x, y, false);
    if (e.button === 2) { if (k) { SVR.eat = true; e.preventDefault(); e.stopPropagation(); if (k !== 'c') svrPin(k); } else svrClose(false); return; }
    if (e.button === 1) {
      if (k) { e.preventDefault(); e.stopPropagation(); SVR.mid = { v, x, y, moved: false, on: true }; return; }
      svrClose(false);   /* fuori: si sposta il foglio o, se non si trascina, il radiale si riapre qui */
    } else {
      e.preventDefault(); e.stopPropagation();
      if (!k || e.button !== 0) { svrClose(true); return; }
      SVR.down = { k, id: e.pointerId }; svrPress(k, true); return;
    }
  }
  const v = svrViewOf(e.target); if (!v || !svrOk(v, e.target)) return;
  const [x, y] = svrAt(v, e);
  if (e.button === 1) { SVR.mid = { v, x, y, moved: false, ox: v.ox, oy: v.oy }; return; }   /* la pressione va avanti: svkDown sposta il foglio */
  if (e.button === 0 && (e.pointerType === 'touch' || e.pointerType === 'pen') && svrOk(v, e.target, true)) {   /* pressione lunga: un anello si riempie, il menu non arriva di sorpresa */
    const q = SVR.pending = { v, x, y, id: e.pointerId, t: 0 }, t0 = performance.now();
    const tick = () => {
      if (SVR.pending !== q) { svrPressStop(); return; }
      const p = (performance.now() - t0) / 450;
      if (p > 0.22 && !SVR.press) { const el = document.createElement('div'); el.className = 'svr-press'; el.style.left = `${x}px`; el.style.top = `${y}px`; v.stage.append(el); SVR.press = { el, raf: 0 }; }
      if (SVR.press) SVR.press.el.style.setProperty('--p', Math.min(1, (p - 0.22) / 0.78).toFixed(3));
      const raf = requestAnimationFrame(tick); if (SVR.press) SVR.press.raf = raf;
    };
    requestAnimationFrame(tick);
    q.t = setTimeout(() => { if (SVR.pending !== q) return; SVR.pending = null; svrPressStop(); if (v.drag) v.drag.stop(true); svrOpen(v, x, y, e.pointerId); }, 450);
  }
}, true);
document.addEventListener('pointermove', (e) => {
  if (SVR.mid) { const m = SVR.mid, [x, y] = svrAt(m.v, e); if (!m.moved && Math.hypot(x - m.x, y - m.y) > 6) m.moved = true; return; }
  if (SVR.pending) { const q = SVR.pending, [x, y] = svrAt(q.v, e); if (Math.hypot(x - q.x, y - q.y) > 8) { SVR.pending = null; clearTimeout(q.t); svrPressStop(); } return; }
  if (!SVR.el) return;
  const [x, y] = svrAt(SVR.v, e), k = svrHit(x, y, !!SVR.down || SVR.held !== null);
  if (k !== SVR.hot) { if (SVR.down) svrPress(SVR.down.k, false); svrHot(k); if (SVR.down) { SVR.down.k = k; svrPress(k, true); } }
}, true);
document.addEventListener('pointerup', (e) => {
  if (SVR.mid && e.button === 1) {
    const m = SVR.mid; SVR.mid = null; if (m.moved) return;
    if (m.on) { e.stopPropagation(); svrClose(true); return; }
    /* un clic, non un trascinamento: il foglio torna dov'era (si era mosso al più di 6 px) e il radiale si apre qui */
    if (Number.isFinite(m.ox) && (m.v.ox !== m.ox || m.v.oy !== m.oy)) setTimeout(() => { svvPan(m.v, m.ox, m.oy); svvApply(m.v); }, 0);
    setTimeout(() => svrOpen(m.v, m.x, m.y, null), 0); return;
  }
  if (SVR.pending) { const q = SVR.pending; SVR.pending = null; clearTimeout(q.t); svrPressStop(); return; }
  if (!SVR.el) return;
  const [x, y] = svrAt(SVR.v, e);
  if (SVR.held !== null) {
    if (e.pointerId !== SVR.held) return; const k = svrHit(x, y, true);
    if (k && k !== 'c') svrRun(k); else { SVR.held = null; if (k === 'c') svrHot(null); }
    return;
  }
  if (!SVR.down) return;
  e.stopPropagation(); const k = SVR.down.k; SVR.down = null; svrPress(k, false); if (k) svrRun(k);
}, true);
document.addEventListener('contextmenu', (e) => {
  if (SVR.eat || SVR.held !== null) { SVR.eat = false; e.preventDefault(); e.stopPropagation(); }
}, true);
document.addEventListener('wheel', (e) => { if (SVR.el && SVR.v && SVR.v.stage.contains(e.target)) { e.preventDefault(); e.stopPropagation(); } }, { capture: true, passive: false });
const SVR_NUM = { Numpad8: 'n', Numpad9: 'ne', Numpad6: 'e', Numpad3: 'se', Numpad2: 's', Numpad1: 'sw', Numpad4: 'w', Numpad7: 'nw' };
document.addEventListener('keydown', (e) => {
  if (!SVR.el) {
    if (!((e.shiftKey && e.key === 'F10') || e.key === 'ContextMenu')) return;
    const ae = document.activeElement, v = [...svvLive].find((x) => x.el.contains(ae)) || ((!ae || ae === document.body) && SVZ.ptr && svvLive.has(SVZ.ptr.v) ? SVZ.ptr.v : null);
    if (!v || !svrOk(v, null) || (ae && ae.matches('input, textarea, select, [contenteditable]'))) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const p = SVZ.ptr && SVZ.ptr.v === v ? SVZ.ptr : null;
    svrOpen(v, p ? p.X : v.stage.clientWidth / 2, p ? p.Y : v.stage.clientHeight / 2, null);
    return;
  }
  e.stopImmediatePropagation();
  const order = SVR.items.map((i) => i.key), k = e.key;
  const ok = () => e.preventDefault();
  if (k === 'Escape' || e.code === 'Numpad5') { ok(); svrClose(true); return; }
  if (SVR_NUM[e.code]) { ok(); svrHot(SVR_NUM[e.code]); svrRun(SVR_NUM[e.code]); return; }
  const dir = { ArrowUp: 'n', ArrowRight: 'e', ArrowDown: 's', ArrowLeft: 'w' }[k];
  if (dir) { ok(); svrHot(dir); return; }
  if (k === 'Tab') { ok(); const i = order.indexOf(SVR.hot); svrHot(order[(i + (e.shiftKey ? -1 : 1) + order.length) % order.length]); return; }
  if ((k === 'Enter' || k === ' ') && SVR.hot) { ok(); svrRun(SVR.hot); return; }
  if ((k === 'ContextMenu' || (e.shiftKey && k === 'F10')) && SVR.hot) { ok(); svrPin(SVR.hot); return; }
  if ((k === 'x' || k === 'X') && svzFull() && svcFills()) { ok(); if (e.shiftKey) svcSwap(); else svcToggle(); SVR.fsSwap = true; const h = SVR.hot; svrRender(); svrHot(h, true); return; }
  if (k === '[' || k === ']') {
    ok(); const L = SVZ.wmine, i = L.findIndex((w) => Math.abs(w - SVG_HAND.style.s) < 1e-6);
    svzWSet(SVR.v, L[clamp((i < 0 ? 2 : i) + (k === ']' ? 1 : -1), 0, L.length - 1)]); const h = SVR.hot; svrRender(); svrHot(h, true); return;
  }
  ok();
}, true);
/* dal menu del tasto destro (senza scelta): il radiale dove si era cliccato */
function svrOpenAt(v, at) {
  const r = v.stage.getBoundingClientRect(), ok = at && Number.isFinite(at.x) && at.x >= r.left && at.x <= r.right;
  setTimeout(() => svrOpen(v, ok ? at.x - r.left : r.width / 2, ok ? at.y - r.top : r.height / 2, null), 0);
}
