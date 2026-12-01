/* ——— strumenti ——— */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const app = $('#app'), win = $('#win'), keys = $('#editor-keys'), root = document.documentElement;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const o01 = (v) => clamp(v, 0, 1);
const cap = (s) => s[0].toUpperCase() + s.slice(1);
/* dove sta un elemento dentro un contenitore, secondo la disposizione: non lo ingannano le corse in volo */
const layTop = (el, box) => { let y = 0; for (let n = el; n && n !== box; n = n.offsetParent) y += n.offsetTop; return y; };
const use = (n, cls = 'i s') => `<svg class="${cls}" aria-hidden="true"><use href="#i-${n}"/></svg>`;   /* le figure dell'editor, dove si disegna con i suoi stili */

/* ——— il moto: le molle di moto/spring.ts (Eulero semi-implicito a 1/480 s, campioni a 60 Hz) ——— */
let SLOW = 1, motionPref = 'pieno';
const reduced = () => motionPref === 'ridotto' || matchMedia('(prefers-reduced-motion: reduce)').matches;
const SPRING = { snap: [560, 38], soft: [300, 30], wide: [170, 24], glide: [1400, 75], slide: [700, 53] };   /* glide e slide sono quelle dei segni della griglia (editors/grid/grid-motion.ts): appena sovrasmorzate, non passano mai il bersaglio */
const cache = {};
function samples(name) {
  if (cache[name]) return cache[name];
  const [k, c] = SPRING[name], h = 1 / 480, out = [0];
  let x = 0, v = 0;
  for (let i = 1; i <= 120; i++) {
    for (let s = 0; s < 8; s++) { v += (-k * (x - 1) - c * v) * h; x += v * h; }
    if (Math.abs(x - 1) < 0.001 && Math.abs(v) < 0.02) break;
    out.push(x);
  }
  out.push(1);
  return (cache[name] = out);
}
const springMs = (name) => (samples(name).length - 1) * 1000 / 60 * SLOW;
function spring(el, name, pose, opts = {}) {
  if (reduced() || !el) return null;
  const vals = samples(name);
  if (opts.delay) opts.delay *= SLOW;
  return el.animate(vals.map(pose), { duration: (vals.length - 1) * 1000 / 60 * SLOW, easing: 'linear', ...opts });
}
function tween(el, frames, ms, easing = 'cubic-bezier(0.25,0.1,0.25,1)', opts = {}) {
  if (reduced() || !el) return null;
  return el.animate(frames, { duration: ms * SLOW, easing, ...opts });
}
const enter = (el, y = -6, delay = 0) => spring(el, 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${y * (1 - v)}px)` }), { delay, fill: 'backwards' });
const fadeIn = (el) => tween(el, [{ opacity: 0 }, { opacity: 1 }], 140);
const done = (a, fn) => { if (a) a.finished.then(fn, fn); else fn(); };
/* un numero che va da qui a lì con una molla: per ciò che non è uno stile (la larghezza della finestra, la parte dei due fogli) */
function runSpring(name, from, to, frame, end) {
  if (reduced() || from === to) { frame(to, 1); if (end) end(); return () => {}; }
  const vals = samples(name), dur = (vals.length - 1) * 1000 / 60 * SLOW, t0 = performance.now(); let raf = 0, dead = false;
  const tick = (now) => {
    if (dead) return;
    const t = clamp((now - t0) / dur, 0, 1), f = t * (vals.length - 1), i = Math.floor(f), v = t >= 1 ? 1 : vals[i] + (vals[i + 1] - vals[i]) * (f - i);
    frame(from + (to - from) * v, v);
    if (t < 1) raf = requestAnimationFrame(tick); else if (end) end();
  };
  raf = requestAnimationFrame(tick);
  return () => { dead = true; cancelAnimationFrame(raf); };
}

/* numeri che inseguono un bersaglio, un passo di molla per fotogramma: cambiare bersaglio a metà corsa non fa salti.
   È il motore dei segni della griglia (grid-motion.ts): un evento cambia solo il bersaglio, e si ridisegna da ciò che si vede. */
function chaser(n, name, draw) {
  const x = new Float64Array(n), v = new Float64Array(n), g = new Float64Array(n); let raf = 0, last = 0, live = false;
  const tick = (now) => {
    raf = 0; const [k, c] = SPRING[name], dt = Math.min(0.05, last ? (now - last) / 1000 : 1 / 60) / SLOW; last = now;
    for (let s = Math.max(1, Math.ceil(dt * 480)), h = dt / s; s > 0; s--) for (let i = 0; i < n; i++) { v[i] += (-k * (x[i] - g[i]) - c * v[i]) * h; x[i] += v[i] * h; }
    let rest = true; for (let i = 0; i < n; i++) if (Math.abs(x[i] - g[i]) > 0.1 || Math.abs(v[i]) > 2) rest = false;
    if (rest) { x.set(g); v.fill(0); last = 0; } else raf = requestAnimationFrame(tick);
    draw(x);
  };
  return {
    set(goal, snap) { g.set(goal); if (snap || reduced() || !live) { x.set(g); v.fill(0); live = true; cancelAnimationFrame(raf); raf = 0; last = 0; draw(x); } else if (!raf) { last = 0; raf = requestAnimationFrame(tick); } },
    rest() { live = false; cancelAnimationFrame(raf); raf = 0; last = 0; },
    get live() { return live; },
  };
}

/* «sei qui» che scorre: da dov'era a dove va; la tacca si allunga un poco mentre corre */
function glider(el, axis, bar) {
  let at = null;
  const pose = (p) => ({ transform: axis === 'y' ? `translateY(${p.a}px)` : `translateX(${p.a}px)`, ...(p.b !== undefined ? { [axis === 'y' ? 'height' : 'width']: `${p.b}px` } : {}) });
  return (to, animate, name = 'soft') => {
    if (to === null) { el.style.opacity = '0'; at = null; return; }
    const from = at; at = to;
    Object.assign(el.style, pose(to)); el.style.opacity = '1';
    if (!animate) return;
    if (!from) { tween(el, [{ opacity: 0 }, { opacity: 1 }], 90); return; }
    if (from.a === to.a && from.b === to.b) return;
    spring(el, name, (v) => pose({ a: from.a + (to.a - from.a) * v, b: to.b === undefined ? undefined : (from.b ?? to.b) + (to.b - (from.b ?? to.b)) * v }));
    if (bar && !reduced()) {
      const d = Math.abs(to.a - from.a), vals = samples(name);
      el.animate(vals.map((v, i) => ({ transform: `scaleY(${1 + Math.min(0.85, Math.abs(vals[Math.min(vals.length - 1, i + 1)] - vals[Math.max(0, i - 1)]) / 2 * d * 0.085)})` })), { duration: (vals.length - 1) * 1000 / 60 * SLOW, easing: 'linear', pseudoElement: '::before' });
    }
  };
}
const segms = new Set();
function segm(el, value, onChange) {
  const thumb = document.createElement('i'); thumb.className = 'thumb'; el.prepend(thumb);
  const move = glider(thumb, 'x'); let cur = null;
  const btns = () => $$('button[data-v]', el);
  const place = (animate) => { const b = btns().find((x) => x.dataset.v === cur); if (b && b.offsetWidth) move({ a: b.offsetLeft, b: b.offsetWidth }, animate); else if (!b) move(null); };
  const set = (v, animate) => { cur = v; btns().forEach((b) => { const on = b.dataset.v === v; b.setAttribute(b.getAttribute('role') === 'radio' ? 'aria-checked' : 'aria-pressed', String(on)); if (el.getAttribute('role') === 'radiogroup') b.tabIndex = on || (cur === null && b === btns()[0]) ? 0 : -1; }); place(animate); };
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-v]'); if (!b || b.dataset.v === cur) return; set(b.dataset.v, true); onChange(b.dataset.v, b); });
  el.addEventListener('keydown', (e) => {
    if (el.getAttribute('role') !== 'radiogroup' || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const list = btns(), i = list.findIndex((b) => b.dataset.v === cur), j = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length;
    e.preventDefault(); e.stopPropagation(); list[j].focus(); list[j].click();
  });
  set(value, false);
  const api = { set, place, el }; segms.add(api);
  return api;
}
/* un elenco che cambia, anche a più livelli: chi resta scivola (soft), chi entra scende di 6 px, chi esce sbiadisce in 140 ms */
function flipList(box, html, animate) {
  const top0 = () => box.getBoundingClientRect().top, items = () => $$('[data-k]', box);
  const t0 = top0(), l0 = box.getBoundingClientRect().left, old = new Map(items().map((el) => [el.dataset.k, el]));
  const was = new Map([...old].map(([k, el]) => { const r = el.getBoundingClientRect(); return [k, { top: r.top - t0, left: r.left - l0, width: r.width }]; }));
  const tmp = document.createElement('div'); tmp.innerHTML = html;
  const keep = new Set($$('[data-k]', tmp).map((el) => el.dataset.k));
  const ghosts = [];
  if (animate && !reduced()) for (const [k, el] of old) if (!keep.has(k)) { const g = el.cloneNode(true), w = was.get(k); for (const a of ['data-k', 'aria-selected', 'aria-current', 'tabindex', 'id', 'data-note']) g.removeAttribute(a); g.classList.remove('drop-ok', 'row'); g.setAttribute('aria-hidden', 'true'); g.inert = true; g.style.cssText += `;position:absolute;left:${w.left}px;width:${w.width}px;top:${w.top}px;margin:0;pointer-events:none;z-index:0`; ghosts.push(g); }
  const f = document.activeElement, fk = f && box.contains(f) ? (f.id ? '#' + f.id : f.closest('[data-k]') && f === f.closest('[data-k]') ? f.dataset.k : '') : '';
  box.innerHTML = html;
  for (const g of ghosts.slice(0, 18)) { box.append(g); done(tween(g, [{ opacity: 1 }, { opacity: 0 }], 140, undefined, { fill: 'forwards' }), () => g.remove()); }
  if (fk) { const n = fk[0] === '#' ? document.getElementById(fk.slice(1)) : $(`[data-k="${fk}"]`, box); if (n) { n.focus({ preventScroll: true }); if (n.setSelectionRange) n.setSelectionRange(n.value.length, n.value.length); } }
  if (!animate || reduced()) return;
  let fresh = 0; const t1 = top0();
  for (const el of items()) {
    const w = was.get(el.dataset.k);
    if (!w) { enter(el, -6, Math.min(fresh++, 8) * 12); continue; }
    const dy = w.top - (el.getBoundingClientRect().top - t1);
    if (Math.abs(dy) > 0.5) spring(el, 'soft', (v) => ({ transform: `translateY(${dy * (1 - v)}px)` }));
  }
}

/* ——— i nomi dei comandi: dopo un attimo la prima volta, poi subito; anche al fuoco da tastiera ——— */
const tip = $('#tip'); let tipT = null, tipFor = null, tipWarm = 0;
function showTip(el) {
  if (!el.isConnected || !el.dataset.tip) return;
  /* `data-tip-solo`: la parola del bottone dice già il nome; il suggerimento serve solo quando lo stretto la toglie */
  if ('tipSolo' in el.dataset) { const s = el.querySelector(':scope > span'); if (s && s.getClientRects().length) return; }
  tipFor = el; const [t, k, l] = el.dataset.tip.split('|');
  tip.innerHTML = `${esc(t)}${k ? `<small>${esc(k)}</small>` : ''}${l ? `<span class="svz-tipl">${esc(l)}</span>` : ''}`; tip.hidden = false;
  tip.classList.toggle('svz-tip', !!l);
  const a = app.getBoundingClientRect(), r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
  let x, y;
  const by = el.closest('[data-tipside]'), side = el.closest('.rail') ? 'right' : by ? by.dataset.tipside : '';   /* una barra in piedi mette i nomi di fianco */
  if (side) { x = side === 'right' ? r.right - a.left + 8 : r.left - a.left - w - 8; y = r.top - a.top + (r.height - h) / 2; }
  else { x = r.left - a.left + (r.width - w) / 2; y = r.top - a.top > a.height / 2 ? r.top - a.top - h - 6 : r.bottom - a.top + 6; }
  tip.style.left = `${clamp(x, 6, a.width - w - 6)}px`; tip.style.top = `${clamp(y, 6, a.height - h - 6)}px`;
  tween(tip, [{ opacity: 0 }, { opacity: 1 }], 90);
}
function hideTip() { clearTimeout(tipT); if (tipFor) tipWarm = Date.now(); tipFor = null; tip.hidden = true; }
function askTip(el) {
  if (el === tipFor) return;
  hideTip(); if (!el || el.getAttribute('aria-expanded') === 'true') return;
  tipT = setTimeout(() => showTip(el), Date.now() - tipWarm < 400 ? 0 : 450 * SLOW);
}
const inEditor = (t) => !!t.closest?.('#win');
app.addEventListener('pointerover', (e) => { if (e.pointerType === 'touch') return; askTip(inEditor(e.target) ? null : e.target.closest('[data-tip]')); });
app.addEventListener('pointerleave', hideTip); app.addEventListener('pointerdown', hideTip);
app.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); if (el && !inEditor(e.target) && e.target.matches(':focus-visible')) askTip(el); });
app.addEventListener('focusout', hideTip);

/* ——— i menu: nascono dal comando che li apre, in 90 ms, senza spostarsi; si usano anche da tastiera ——— */
let menuEl = null, menuBtn = null, menuDone = null, menuDraw = null;
function closeMenu(refocus) {
  if (!menuEl) return;
  const m = menuEl, b = menuBtn, after = menuDone; menuEl = menuBtn = menuDone = menuDraw = null;
  if (b) { b.setAttribute('aria-expanded', 'false'); b.removeAttribute('data-menu-open'); if (refocus && b.isConnected) b.focus({ preventScroll: true }); }
  m.style.pointerEvents = 'none';
  done(tween(m, [{ opacity: 1 }, { opacity: 0 }], 90, undefined, { fill: 'forwards' }), () => m.remove());
  if (after) after();
}
/* voci: { t, d, i, hint, check, danger, keep, off, run } | '-' | { h: 'titolo' } | { note: 'testo' }
   | { row: (i) => html, acts: [{ keep, run }] }: una riga disegnata da chi apre il menu; i suoi bottoni portano data-i e data-a */
function openMenu(anchor, items, o = {}) {
  const same = menuBtn === anchor && anchor; closeMenu(); hideTip(); if (same) return;
  const m = document.createElement('div'); m.className = 'context-menu'; m.setAttribute('role', 'menu'); m.tabIndex = -1;
  if (o.label) m.setAttribute('aria-label', o.label); if (o.cls) m.classList.add(o.cls);
  const draw = () => { m.innerHTML = items().map((it, i) => it === '-' ? '<hr>' : it.row ? it.row(i) : it.h ? `<div class="sec">${esc(it.h)}</div>` : it.note ? `<div class="menu-note">${it.note}</div>` : `<button type="button" tabindex="-1" role="${it.check === undefined ? 'menuitem' : 'menuitemcheckbox'}"${it.check === undefined ? '' : ` aria-checked="${!!it.check}"`}${it.off ? ' aria-disabled="true"' : ''} class="${it.danger ? 'danger' : ''}${it.d ? ' two' : ''}" data-i="${i}">${it.i ? ic(it.i) : it.emo ? `<span class="emo">${it.emo}</span>` : it.gl || ''}<span>${esc(it.t)}${it.d ? `<small>${esc(it.d)}</small>` : ''}</span>${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : ''}</button>`).join(''); };
  draw(); app.append(m);
  const a = app.getBoundingClientRect(), w = m.offsetWidth, h = m.offsetHeight;
  let x, y;
  if (o.at) { x = o.at.x - a.left; y = o.at.y - a.top; }
  else {
    const b = anchor.getBoundingClientRect();
    const side = o.side || (anchor.closest('.rail') ? 'right' : '');
    if (side) { x = side === 'right' ? b.right - a.left + 8 : b.left - a.left - w - 8; y = b.top - a.top > a.height / 2 ? b.bottom - a.top - h : b.top - a.top; }
    else { y = b.top - a.top > a.height / 2 ? b.top - a.top - h - 4 : b.bottom - a.top + 4; x = b.left - a.left > a.width / 2 ? b.right - a.left - w : b.left - a.left; }
  }
  m.style.left = `${clamp(x, 6, a.width - w - 6)}px`; m.style.top = `${clamp(y, 6, a.height - h - 6)}px`;
  menuEl = m; menuBtn = anchor || null; menuDone = o.done || null; menuDraw = () => { const f = document.activeElement, k = f && m.contains(f) ? [f.dataset.i, f.dataset.a] : null; draw(); if (k) { const n = $(`button[data-i="${k[0]}"]${k[1] === undefined ? '' : `[data-a="${k[1]}"]`}`, m); (n || btns()[0] || m).focus({ preventScroll: true }); } };
  if (anchor) { anchor.setAttribute('aria-expanded', 'true'); if (o.mark) anchor.setAttribute('data-menu-open', ''); }
  tween(m, [{ opacity: 0 }, { opacity: 1 }], 90);
  const btns = () => $$('button:not([aria-disabled="true"])', m);
  const go = (d) => { const l = btns(), i = l.indexOf(document.activeElement); (l[d === 'first' ? 0 : d === 'last' ? l.length - 1 : (i + d + l.length) % l.length] || m).focus(); };
  if (o.keyboard) go('first'); else m.focus({ preventScroll: true });
  m.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || b.getAttribute('aria-disabled') === 'true') return;
    const it = items()[Number(b.dataset.i)];
    if (b.dataset.a !== undefined) { const a = it && it.acts && it.acts[Number(b.dataset.a)]; if (!a) return; if (a.keep) { const l = btns(), at = l.indexOf(b); a.run(); draw(); const r = btns(); (r[Math.min(at, r.length - 1)] || m).focus({ preventScroll: true }); } else { closeMenu(true); a.run(); } return; }
    if (it.keep) { if (it.run) it.run(); const i = b.dataset.i; draw(); const n = $(`button[data-i="${i}"]`, m); if (n) n.focus(); return; }
    closeMenu(true); if (it.run) it.run();
  });
  m.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') go(1); else if (e.key === 'ArrowUp') go(-1); else if (e.key === 'Home') go('first'); else if (e.key === 'End') go('last');
    else if (e.key === 'Tab') { closeMenu(true); return; }
    else if (e.key.length === 1 && /\S/.test(e.key)) { const l = btns(), i = l.indexOf(document.activeElement), k = e.key.toLowerCase(), n = [...l.slice(i + 1), ...l.slice(0, i + 1)].find((b) => b.textContent.trim().toLowerCase().startsWith(k)); if (n) n.focus(); }
    else return;
    e.preventDefault(); e.stopPropagation();
  });
}

/* ——— gli avvisi brevi: scendono da sotto la campanella, in alto a destra, se ne vanno da soli, e ciò che si può disfare ha il suo «Annulla» ——— */
/* Lo storico (proposta v21). In Fub (ui/notify.ts) lo storico tiene il testo e l'ora, al più 50 avvisi, e unisce due
   avvisi uguali di fila («×N»); il gesto vive quanto l'avviso volante. Qui il gesto resta anche nella campanella finché
   vale: `valid` lo dice (la pila d'annullamento è ancora lì, la nota è ancora nel cestino…). Usarlo lo spende, e la riga
   dice «Annullato» o «Fatto»; i gesti che portano altrove (Apri, Mostra) si possono ripetere. Chi chiama il valore
   restituito da toast() (un avviso nuovo che sostituisce il vecchio) fa scadere il gesto. `log: false` non scrive.
   Un gesto: { t, run, valid, nav, spent, gone, menu }. Un gesto con menu (Rimanda ▾) vive solo nell'avviso volante. */
const NT = [], NT_MAX = 50, TOAST_NAV = new Set(['Apri', 'Mostra', 'Apri a lato', 'Apri il piano', 'Apri il vault', 'Mostra nella cartella', 'Apri nel visore']);
const ntLive = (a) => !a.spent && !a.gone && (!a.valid || !!a.valid());
const bellOpen = () => !!menuBtn && menuBtn.classList.contains('status-notice');
/* quiet: un fatto di casa (l'indice aggiornato) va nello storico senza alzare il numero sulla campanella */
function ntLog(html, acts, quiet) {
  const top = NT[0], now = Date.now();
  if (top && top.html === html && !acts.length && !top.acts.some(ntLive)) { top.times++; top.when = now; }
  else { NT.unshift({ html, acts, when: now, times: 1, bye: null }); if (NT.length > NT_MAX) NT.length = NT_MAX; }
  if (bellOpen()) menuDraw(); else if (!quiet) { S.notices++; drawNotices(); }
  return NT[0];
}
/* usare un gesto, dall'avviso volante o dalla campanella: si spende, e l'avviso volante, se c'è ancora, se ne va */
function ntUse(a, ent) {
  if (ent && ent.bye) ent.bye();
  if (!a || !ntLive(a)) return;
  if (!a.nav) a.spent = true;
  if (a.run) a.run();
  if (bellOpen() && menuDraw) menuDraw();
}
/* la pila scende sotto una barra di ricerca aperta che le sta sotto (.of-find: note, documenti, fogli), così non ne copre i
   bottoni; e «Annulla» dopo «Tutte» cade proprio sotto il bottone appena usato. Nell'app la pila sta in basso a destra
   (centres.css:15) e l'incontro non c'è: qui serve perché la cornice nuova la mette in alto */
function tfDodge() {
  const box = $('#toasts'); if (!box) return;
  box.style.removeProperty('--toast-top');
  const b = box.getBoundingClientRect(), a = app.getBoundingClientRect();
  let y = 0;
  for (const el of $$('.of-find')) {
    const r = el.getBoundingClientRect(); if (!r.width || !el.checkVisibility?.()) continue;
    if (r.left < b.right && r.right > b.left && r.top < b.top + 160) y = Math.max(y, Math.round(r.bottom - a.top + 8));
  }
  if (y) box.style.setProperty('--toast-top', `${y}px`);
}
function toast(html, o = {}) {
  /* un gesto può aprire un menu (il quarto elemento: { menu }); il primo gesto di una scheda è quello principale */
  const acts = [...(o.action ? [[o.action, o.run, o.valid]] : []), ...(o.more || [])].map(([t, run, valid, x = {}]) => ({ t, run: run || null, valid: valid || null, menu: x.menu || null, nav: TOAST_NAV.has(t), spent: false, gone: false }));
  const ent = o.log === false ? null : ntLog(o.sub ? `${html}<br><small>${o.sub}</small>` : html, acts, o.quiet);
  /* la scheda: aspetta una scelta (stay, o un guasto) o porta un'icona; la pillola scura informa e se ne va da sola */
  const tone = o.tone || '', stay = !!(o.stay || tone === 'guasto'), card = stay || !!(o.icon || o.sub || tone);
  const box = $('#toasts'), t = document.createElement('div'); tfDodge();
  t.className = `toast-f${card ? ' is-card' : ''}`; if (tone) t.dataset.tone = tone; if (stay) t.dataset.stay = '';
  t.setAttribute('role', tone === 'guasto' || tone === 'warn' ? 'alert' : 'status');
  const btn = (a, k) => `<button type="button" data-k="${k}"${card && k === 0 && !a.menu ? ' class="tf-pri"' : ''}${a.menu ? ' aria-haspopup="menu" aria-expanded="false"' : ''}>${esc(a.t)}${a.menu ? ic('caret-down', 12) : ''}</button>`;
  t.innerHTML = card
    ? `<span class="tf-ic" aria-hidden="true">${ic(o.icon || (tone ? 'warn' : 'bell'), 15)}</span><div class="tf-b"><p class="tf-t">${html}</p>${o.sub ? `<small>${o.sub}</small>` : ''}${acts.length ? `<div class="tf-a">${acts.map(btn).join('')}</div>` : ''}</div><button type="button" class="tf-x" aria-label="Chiudi l'avviso" data-tip="${ent ? 'Chiudi: resta nella campanella' : 'Chiudi'}">${ic('close', 14)}</button>`
    : `<span>${html}</span>${acts.map(btn).join('')}`;
  /* la pila: al più tre (TOAST_STACK_LIMIT); il più nuovo in cima, sotto la campanella; esce il più vecchio che non aspetta */
  tfFlip(box, () => {
    const live = [...box.children].filter((c) => !c.hasAttribute('data-leaving'));
    while (live.length >= 3) { const v = [...live].reverse().find((c) => !c.hasAttribute('data-stay')) || live[live.length - 1]; live.splice(live.indexOf(v), 1); if (v._hide) v._hide(true); else v.remove(); }
    box.prepend(t);
  });
  spring(t, 'soft', (v) => ({ opacity: o01(v), transform: `translateY(${-10 * (1 - v)}px)` }));
  let timer = null;
  const hide = (now) => {
    clearTimeout(timer); if (ent && ent.bye === hide) ent.bye = null;
    if (!t.isConnected || t.hasAttribute('data-leaving')) return; t.setAttribute('data-leaving', '');
    if (now === true) { t.remove(); return; }   /* chi lo toglie sposta già gli altri */
    done(tween(t, [{ opacity: 1 }, { opacity: 0 }], 140, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), () => { if (t.isConnected) tfFlip(box, () => t.remove()); });
  };
  t._hide = hide; if (ent) ent.bye = hide;
  /* il tempo si ferma sotto il puntatore, col fuoco dentro e col suo menu aperto; una scheda che aspetta non scade */
  const arm = () => { clearTimeout(timer); if (stay || t.matches(':hover, :focus-within') || (menuBtn && t.contains(menuBtn))) return; timer = setTimeout(hide, (o.ms || 5200) * Math.max(1, SLOW / 2)); };
  const pause = () => clearTimeout(timer);
  t.addEventListener('pointerenter', pause); t.addEventListener('pointerleave', () => setTimeout(arm));
  t.addEventListener('focusin', pause); t.addEventListener('focusout', () => setTimeout(arm));
  t.addEventListener('click', (e) => {
    if (e.target.closest('.tf-x')) { hide(); return; }
    const b = e.target.closest('button[data-k]'); if (!b) return; const a = acts[Number(b.dataset.k)]; if (!a) return;
    if (a.menu) {
      pause();
      openMenu(b, () => a.menu().map((it) => (it && it.run ? { ...it, run: () => { if (!a.nav) a.spent = true; hide(); it.run(); if (bellOpen() && menuDraw) menuDraw(); } } : it)), { keyboard: e.detail === 0, label: a.t, done: () => setTimeout(arm) });
      return;
    }
    hide(); ntUse(a, null);
  });
  arm();
  return () => { acts.forEach((a) => { if (!a.nav) a.gone = true; }); hide(); };
}
const note_ = (t) => () => toast(t);
/* un elenco di comandi che si percorre con le frecce e tiene un solo punto di sosta per il Tab */
function roving(box, sel, o = {}) {
  const items = () => $$(sel, box).filter((b) => !b.disabled && b.offsetParent !== null);
  const sync = (cur) => { const l = items(); const on = cur && l.includes(cur) ? cur : l.find((b) => b.tabIndex === 0) || l[0]; l.forEach((b) => { b.tabIndex = b === on ? 0 : -1; }); };
  box.addEventListener('keydown', (e) => {
    const next = o.vertical ? 'ArrowDown' : 'ArrowRight', prev = o.vertical ? 'ArrowUp' : 'ArrowLeft';
    if (![next, prev, 'Home', 'End'].includes(e.key) || !e.target.matches(sel)) return;
    const l = items(), i = l.indexOf(e.target); if (i < 0) return;
    const n = l[e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : clamp(i + (e.key === next ? 1 : -1), 0, l.length - 1)];
    e.preventDefault(); e.stopPropagation(); sync(n); n.focus();
  });
  box.addEventListener('focusin', (e) => { if (e.target.matches(sel)) sync(e.target); });
  sync();
  return sync;
}

/* ——— le manopole a corsa: il nome, il valore, una tacca sul valore di serie; un doppio clic ci torna ———
   o = { k, label, min, max, step, v, def, log, fmt, tip }. La corsa va da 0 a 1000; con `log` i valori piccoli hanno la loro parte di corsa. */
/* la corsa di una manopola: lineare, logaritmica (log), a potenza (pow: più fine in basso), o rovesciata (flip: a destra il valore più basso) */
const knobPos = (o, v) => { const p = o.log ? Math.log(v / o.min) / Math.log(o.max / o.min) : o.pow ? Math.pow(Math.max(0, (v - o.min) / (o.max - o.min)), 1 / o.pow) : (v - o.min) / (o.max - o.min); return o.flip ? 1 - p : p; };
const knobVal = (o, p) => { if (o.flip) p = 1 - p; const raw = o.log ? o.min * Math.pow(o.max / o.min, p) : o.min + (o.max - o.min) * (o.pow ? Math.pow(p, o.pow) : p), st = o.log ? Math.pow(10, Math.floor(Math.log10(raw)) - 1) * 5 : o.step; return clamp(Number((Math.round(raw / st) * st).toPrecision(6)), o.min, o.max); };
const knobFmt = (o, v) => o.fmt ? o.fmt(v) : Math.abs(v) >= 100 ? String(Math.round(v)) : String(Number(v.toFixed(3))).replace('.', ',');
function knobHTML(o) {
  const p = o01(knobPos(o, o.v)), d = o01(knobPos(o, o.def));
  return `<label class="knob" data-knob="${o.k}"${o.tip ? ` data-tip="${esc(o.tip)}"` : ''}><span class="knob-n">${esc(o.label)}</span><output>${knobFmt(o, o.v)}</output><span class="knob-t" style="--p:${p.toFixed(4)};--d:${d.toFixed(4)}"><input type="range" min="0" max="1000" step="${o.log ? 5 : Math.max(1, Math.round(1000 * o.step / (o.max - o.min)))}" value="${Math.round(p * 1000)}"><i class="knob-def"></i></span></label>`;
}
/* spec(k) dà la descrizione della manopola; onInput(k, v) riceve il valore nuovo */
function wireKnobs(box, spec, onInput) {
  const put = (el, o, v) => { const p = o01(knobPos(o, v)); $('.knob-t', el).style.setProperty('--p', p.toFixed(4)); $('output', el).textContent = knobFmt(o, v); $('input', el).value = Math.round(p * 1000); el.toggleAttribute('data-moved', Math.abs(v - o.def) > 1e-9); };
  box.addEventListener('input', (e) => { const el = e.target.closest('.knob'); if (!el || e.target.type !== 'range') return; const o = spec(el.dataset.knob), v = knobVal(o, Number(e.target.value) / 1000); const p = o01(knobPos(o, v)); $('.knob-t', el).style.setProperty('--p', p.toFixed(4)); $('output', el).textContent = knobFmt(o, v); el.toggleAttribute('data-moved', Math.abs(v - o.def) > 1e-9); onInput(el.dataset.knob, v); });
  box.addEventListener('dblclick', (e) => { const el = e.target.closest('.knob'); if (!el) return; e.preventDefault(); const o = spec(el.dataset.knob); put(el, o, o.def); onInput(el.dataset.knob, o.def); });
  box.addEventListener('pointerdown', (e) => { const el = e.target.closest('.knob'); if (el && e.target.type === 'range') { el.dataset.drag = ''; addEventListener('pointerup', () => delete el.dataset.drag, { once: true }); } });
  return (k, v) => { const el = $(`.knob[data-knob="${k}"]`, box); if (el) put(el, spec(k), v); };
}
const togHTML = (k, label, on, tip) => `<button type="button" class="tog" role="switch" aria-checked="${!!on}" data-tog="${k}"${tip ? ` data-tip="${esc(tip)}"` : ''}><span>${esc(label)}</span><i></i></button>`;
