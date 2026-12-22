/* ——— il vassoio degli editor d'ufficio: documento (DOCX) e foglio di calcolo (XLSX) ———
   In Fub i due editor hanno la barra multifunzione di Word e di Excel (kit/ribbon/ribbon.ts): una riga di schede e,
   sotto, i gruppi coi loro nomi. Qui la stessa materia sta nel vassoio di Fub, quello della nota e del PDF: una riga
   sola, alta 34 px, allo stesso posto. Le schede della barra diventano le sezioni del vassoio (quella scelta dice il
   nome, le altre sono la loro figura); i comandi sono quelli del catalogo vero, coi loro nomi.
   Ciò che non entra non si stringe e non va a capo: esce da destra, per importanza, e si ritrova in «Altro».
   Nessuna misura si anima: quando il pannello cambia larghezza il vassoio si ridispone in un colpo solo. Si muove
   soltanto il cambio di sezione, che è un gesto di chi usa. */
const OF_TIGHT = 520;
/* un riquadro che nasce dal suo comando: tavolozze, gallerie, piccoli moduli. Uno alla volta. */
let ofPopNow = null;
function ofPopOff(refocus) {
  const o = ofPopNow; if (!o) return; ofPopNow = null;
  removeEventListener('pointerdown', o.out, true); hideTip();
  if (o.anchor) { o.anchor.setAttribute('aria-expanded', 'false'); if (refocus && o.anchor.isConnected) o.anchor.focus({ preventScroll: true }); }
  const el = o.el; el.style.pointerEvents = 'none';
  done(tween(el, [{ opacity: 1 }, { opacity: 0 }], 90, undefined, { fill: 'forwards' }), () => el.remove());
  if (o.done) o.done();
}
function ofPop(anchor, fill, o = {}) {
  const same = ofPopNow && ofPopNow.anchor === anchor && !o.at; ofPopOff(); closeMenu(); hideTip(); if (same) return null;
  const el = document.createElement('div'); el.className = `of-pop${o.cls ? ' ' + o.cls : ''}`; el.setAttribute('role', 'dialog'); if (o.label) el.setAttribute('aria-label', o.label); el.tabIndex = -1;
  fill(el); app.append(el);
  const a = app.getBoundingClientRect(), b = o.at || anchor.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight;
  const up = o.up !== undefined ? o.up : b.bottom - a.top + h + 12 > a.height && b.top - a.top > h + 12;
  const x = clamp((o.center ? b.left + b.width / 2 - w / 2 : b.left) - a.left, 6, a.width - w - 6), y = up ? b.top - a.top - h - 6 : b.bottom - a.top + 6;
  el.style.left = `${x}px`; el.style.top = `${clamp(y, 6, a.height - h - 6)}px`;
  el.style.transformOrigin = `${clamp(b.left + b.width / 2 - a.left - x, 0, w)}px ${up ? '100%' : '0'}`;
  spring(el, 'snap', (t) => ({ opacity: o01(t * 1.6), transform: `translateY(${(up ? 5 : -5) * (1 - t)}px) scale(${0.96 + 0.04 * t})` }));
  const me = { el, anchor: o.at ? null : anchor, done: o.done, out: (e) => { if (!el.contains(e.target) && !(anchor && anchor.contains(e.target)) && !e.target.closest('.context-menu')) ofPopOff(); } };
  ofPopNow = me; addEventListener('pointerdown', me.out, true);
  if (me.anchor) me.anchor.setAttribute('aria-expanded', 'true');
  el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); ofPopOff(true); if (o.back) o.back(); } else if (!o.keys) e.stopPropagation(); });
  if (o.focus !== false) { const f = $(o.focus || '[autofocus], [aria-checked="true"], [aria-pressed="true"], button, input', el); (f || el).focus({ preventScroll: true }); hideTip(); }
  return el;
}
/* un elenco di scelte che si mostrano per quello che sono: uno stile nel suo carattere, un formato col suo esempio.
   voci: { t, html, d, hint, check, style, cls, run } | '-' | { h } */
function ofList(anchor, items, o = {}) {
  return ofPop(anchor, (el) => {
    el.classList.add('of-list'); el.setAttribute('role', 'listbox'); if (o.w) el.style.width = `${o.w}px`;
    el.innerHTML = items.map((it, i) => it === '-' ? '<hr>' : it.h ? `<div class="sec">${esc(it.h)}</div>` : `<button type="button" role="option" class="of-opt${it.cls ? ' ' + it.cls : ''}" aria-selected="${!!it.check}" data-i="${i}" tabindex="-1"><span class="of-ot"${it.style ? ` style="${esc(it.style)}"` : ''}>${it.html || esc(it.t)}</span>${it.d ? `<small>${esc(it.d)}</small>` : ''}${it.hint ? `<kbd>${esc(it.hint)}</kbd>` : ''}${ic('check', 14, 'of-ock')}</button>`).join('');
    const btns = () => $$('button', el);
    el.addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; const it = items[Number(b.dataset.i)]; ofPopOff(!o.keep); if (it.run) it.run(); });
    el.addEventListener('keydown', (e) => {
      const l = btns(), i = l.indexOf(document.activeElement), d = { ArrowDown: 1, ArrowUp: -1 }[e.key];
      if (d) { e.preventDefault(); (l[(i + d + l.length) % l.length] || l[0]).focus(); } else if (e.key === 'Home') { e.preventDefault(); l[0].focus(); } else if (e.key === 'End') { e.preventDefault(); l[l.length - 1].focus(); }
      else if (e.key === 'Tab') { e.preventDefault(); ofPopOff(true); }
    });
  }, { label: o.label, focus: '[aria-selected="true"], button', cls: o.cls, back: o.back });
}
/* una tavolozza: i colori hanno il loro nome, e in testa c'è la scelta «senza colore» del comando */
function ofColors(anchor, o) {
  return ofPop(anchor, (el) => {
    el.classList.add('of-colors');
    el.innerHTML = `${o.none ? `<button type="button" class="of-opt of-cnone" data-col="" aria-pressed="${!o.cur}"><i class="of-sw of-sw-none"></i><span class="of-ot">${esc(o.none)}</span></button>` : ''}<div class="of-swg" role="group" aria-label="${esc(o.label)}">${o.colors.map(([n, c]) => `<button type="button" class="of-sw" data-col="${c}" style="--c:${c}" aria-label="${esc(n)}" data-tip="${esc(n)}" aria-pressed="${o.cur === c}"></button>`).join('')}</div>`;
    el.addEventListener('click', (e) => { const b = e.target.closest('[data-col]'); if (!b) return; ofPopOff(true); o.pick(b.dataset.col); });
    el.addEventListener('keydown', (e) => {
      const l = $$('[data-col]', el), i = l.indexOf(document.activeElement), n = 8, d = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: n, ArrowUp: -n }[e.key]; if (!d || i < 0) return;
      e.preventDefault(); const j = o.none ? (i === 0 ? (d > 0 ? 1 : 0) : i + d < 1 ? 0 : i + d) : i + d; (l[clamp(j, 0, l.length - 1)]).focus();
    });
  }, { label: o.label, focus: '[aria-pressed="true"], button', back: o.back });
}
/* lo zoom: il riquadro del PDF (tre figure, un cursore con le sue tacche), con sotto ciò che l'editor aggiunge.
   o = { min, max, ticks, fits, get() → { z, mode }, zoom(z, live), mode(m), extra, wire(el), sync(el) } */
function ofZoomBox(anchor, o) {
  const zt = (z) => Math.log(z / o.min) / Math.log(o.max / o.min), zz = (t) => o.min * Math.exp(t * Math.log(o.max / o.min));
  const sync = (el) => {
    const s = o.get(), t = clamp(zt(s.z), 0, 1), pct = Math.round(s.z * 100), inp = $('input[type="range"]', el);
    $('.pdv-zk', el).style.setProperty('--p', t.toFixed(4)); inp.value = Math.round(t * 1000); inp.setAttribute('aria-valuetext', `${pct} %`);
    for (const b of $$('[data-zm]', el)) b.setAttribute('aria-pressed', String(b.dataset.zm === s.mode));
    for (const b of $$('[data-zto]', el)) b.toggleAttribute('data-on', Number(b.dataset.zto) === pct);
    if (o.sync) o.sync(el);
  };
  const el = ofPop(anchor, (el) => {
    el.classList.add('pdv-zp', 'of-zoom');
    el.innerHTML = `${o.fits ? `<div class="pdv-zr" role="group" aria-label="Come si adatta la pagina">${o.fits.map(([m, i, t]) => `<button type="button" class="pdv-zf" data-zm="${m}" aria-label="${t}" data-tip="${t}">${ic(i, 18)}</button>`).join('')}</div>` : ''}`
      + `<div class="pdv-zk"><span class="pdv-zt">${o.ticks.map((x) => `<i style="--d:${zt(x / 100).toFixed(4)}"${x === 100 ? ' class="def"' : ''}></i>`).join('')}<input type="range" min="0" max="1000" step="1" aria-label="Zoom"></span>`
      + o.ticks.map((x) => `<button type="button" class="pdv-zl" data-zto="${x}" style="--d:${zt(x / 100).toFixed(4)}" aria-label="${x} per cento" tabindex="-1">${x}</button>`).join('') + '</div>' + (o.extra ? `<i class="pdv-zh"></i>${o.extra}` : '');
    el.addEventListener('click', (e) => { const x = e.target.closest('button'); if (!x) return; if (x.dataset.zm) o.mode(x.dataset.zm); else if (x.dataset.zto) o.zoom(Number(x.dataset.zto) / 100, false); else if (o.wire) o.wire(x, el); sync(el); });
    el.addEventListener('input', (e) => { if (e.target.type !== 'range') return; let t = Number(e.target.value) / 1000; for (const x of o.ticks) { const tt = zt(x / 100); if (Math.abs(t - tt) < 0.016) t = tt; } o.zoom(zz(t), true); sync(el); });
    el.addEventListener('pointerdown', (e) => { if (e.target.type === 'range') { el.dataset.drag = ''; addEventListener('pointerup', () => delete el.dataset.drag, { once: true, capture: true }); } });
    sync(el);
  }, { label: 'Zoom', center: true, focus: '[aria-pressed="true"], input' });
  return el ? { el, sync: () => sync(el) } : null;
}

/* ——— il vassoio ———
   spec = { label, left: [c], sections: [{ id, name, icon, key, items: [c], when }], right: [c], state() }
   c = '|' oppure { id, name, key, icon | glyph (+ gcls), text, pri, on(s), off(s) → motivo, val(s), w, color(s), run(b, e), menu(s) → voci, open(b), arrow(b), when(s) }
   when: il comando c'è solo quando serve (una linguetta sola per tutti gli oggetti, coi comandi del tipo preso); se non c'è non conta nemmeno per lo spazio.
   pri: più è alto, più a lungo resta in vista (di serie 5). */
function ofBar(spec) {
  const el = document.createElement('div'); el.className = 'gbar of-bar'; el.setAttribute('role', 'toolbar'); el.setAttribute('aria-label', spec.label);
  const byId = new Map(); let sec = null, secEl = null, tight = false, lastW = 0, st = {};
  const ctl = (c) => {
    if (c === '|') return '<i class="gsep"></i>';
    byId.set(c.id, c);
    const tipv = `${esc(c.name)}${c.key ? '|' + esc(c.key) : ''}`, fig = c.icon ? ic(c.icon) : c.glyph ? `<span class="of-gl ${c.gcls || ''}" aria-hidden="true">${c.glyph}</span>` : '';
    const pri = ` data-pri="${c.pri === undefined ? 5 : c.pri}"`;
    if (c.val) return `<button type="button" class="gb of-f" data-c="${c.id}"${pri} aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(c.name)}" data-tip="${tipv}" style="--w:${c.w || 96}px"><span class="of-fv"></span>${ic('caret-down', 12)}</button>`;
    if (c.color || c.split) return `<span class="of-split${c.split ? ' of-plain' : ''}"${pri}><button type="button" class="gb of-b" data-c="${c.id}" aria-label="${esc(c.name)}" data-tip="${tipv}">${fig}${c.split ? '' : '<i class="of-cbar"></i>'}</button><button type="button" class="gb of-arr" data-c="${c.id}" data-arrow aria-haspopup="${c.split ? 'listbox' : 'dialog'}" aria-expanded="false" aria-label="${esc(c.name)}: ${c.split ? 'altre scelte' : 'scegli il colore'}" data-tip="${esc(c.arrowTip || 'Scegli il colore')}">${ic('caret-down', 12)}</button></span>`;
    if (c.label) return `<button type="button" class="gb ${c.cls || ''}" data-c="${c.id}"${pri} aria-haspopup="dialog" aria-expanded="false" aria-label="${esc(c.name)}" data-tip="${tipv}"><span></span></button>`;
    return `<button type="button" class="gb of-b${c.text ? ' of-t' : ''}" data-c="${c.id}"${pri}${c.on ? ' aria-pressed="false"' : ''}${c.menu || c.open ? ' aria-haspopup="true" aria-expanded="false"' : ''} aria-label="${esc(c.name)}" data-tip="${tipv}">${fig}${c.text ? `<span>${esc(c.text)}</span>` : ''}${c.menu && !c.plain ? ic('caret-down', 12, 'of-car') : ''}</button>`;
  };
  el.innerHTML = `<div class="of-left">${(spec.left || []).map(ctl).join('')}</div><div class="of-tabs" role="tablist" aria-label="Sezioni"><i class="of-thumb" aria-hidden="true"></i>${spec.sections.map((s) => `<button type="button" class="of-tab" role="tab" aria-selected="false" data-sec="${s.id}"${s.ctx ? ' data-ctx' : ''} data-tip="${esc(s.name)}${s.key ? '|' + esc(s.key) : ''}" tabindex="-1">${ic(s.icon)}<span>${esc(s.name)}</span></button>`).join('')}</div><i class="gsep of-ts"></i><div class="of-zone"></div><button type="button" class="gb of-more" data-more hidden aria-haspopup="menu" aria-expanded="false" aria-label="Altro" data-tip="Altri comandi della sezione">${ic('more')}</button><span class="of-say"></span><div class="of-right">${(spec.right || []).map(ctl).join('')}</div>`;
  const tabs = $('.of-tabs', el), thumb = $('.of-thumb', el), zone = $('.of-zone', el), more = $('.of-more', el), slide = glider(thumb, 'x');
  const tabOf = (id) => $(`.of-tab[data-sec="${id}"]`, tabs);
  const place = (animate) => { const b = sec && tabOf(sec.id); if (b && b.offsetWidth) slide({ a: b.offsetLeft, b: b.offsetWidth }, animate, 'snap'); };
  const vis = (n) => !n.hidden && !n.hasAttribute('data-gone');
  const seps = (box) => { let last = null, seen = false; for (const n of box.children) { if (n.classList.contains('gsep')) { n.hidden = !seen || last === 'sep'; if (!n.hidden) last = 'sep'; } else if (vis(n)) { seen = true; last = 'c'; } } for (let i = box.children.length - 1; i >= 0; i--) { const n = box.children[i]; if (!vis(n)) continue; if (n.classList.contains('gsep')) n.hidden = true; else break; } };
  /* ciò che non entra esce da destra, il meno importante per primo; i separatori rimasti soli spariscono con lui */
  function fit() {
    if (!secEl) return;
    const list = $$(':scope > [data-pri]:not([data-gone])', secEl); list.forEach((n) => { n.hidden = false; }); seps(secEl); more.hidden = true;
    if (secEl.offsetWidth <= zone.clientWidth + 0.5) return;
    more.hidden = false;
    const order = list.map((n, i) => [n, Number(n.dataset.pri), i]).sort((a, b) => a[1] - b[1] || b[2] - a[2]);
    for (const [n] of order) { n.hidden = true; seps(secEl); if (secEl.offsetWidth <= zone.clientWidth + 0.5) break; }
    /* tolto un comando largo può esserci di nuovo posto per uno piccolo: rientra, il più importante per primo */
    for (const [n] of order.filter((o) => o[0].hidden).reverse()) { n.hidden = false; seps(secEl); if (secEl.offsetWidth > zone.clientWidth + 0.5) { n.hidden = true; seps(secEl); } }
  }
  function sync() {
    st = spec.state ? spec.state() : {}; let moved = false;
    for (const b of $$('[data-c]', el)) {
      const c = byId.get(b.dataset.c); if (!c) continue;
      if (c.when) { const top = b.parentElement.classList.contains('of-split') ? b.parentElement : b, gone = !c.when(st); if (top.hasAttribute('data-gone') !== gone) { top.toggleAttribute('data-gone', gone); moved = true; } }
      if (b.dataset.arrow !== undefined) { const why = c.off && c.off(st); b.toggleAttribute('data-off', !!why); continue; }
      if (c.on) b.setAttribute('aria-pressed', String(!!c.on(st)));
      const why = c.off ? c.off(st) : ''; b.toggleAttribute('data-off', !!why); b.setAttribute('aria-disabled', String(!!why)); b.dataset.tip = `${c.name}${why ? ': ' + why : c.key ? '|' + c.key : ''}`;
      if (c.val) { const v = c.val(st), t = $('.of-fv', b); if (t.textContent !== v) t.textContent = v; }
      if (c.color) { const v = c.color(st); $('.of-cbar', b).style.background = v || 'none'; b.toggleAttribute('data-nocol', !v); }
      if (c.fig) { const f = c.fig(st); if (b.dataset.fig !== f) { b.dataset.fig = f; const old = $('.ico', b); if (old) old.outerHTML = ic(f); } }
    }
    if (moved && secEl) fit();
    for (const s of spec.sections) { const b = tabOf(s.id), show = !s.when || s.when(st); if (b.hidden === show) { b.hidden = !show; if (!show && sec === s) setSection(spec.sections[0].id, true); place(false); } }
  }
  function setSection(id, animate) {
    const s = spec.sections.find((x) => x.id === id) || spec.sections[0]; if (sec === s && secEl) return;
    const dir = sec ? Math.sign(spec.sections.indexOf(s) - spec.sections.indexOf(sec)) || 1 : 1, old = secEl; sec = s;
    for (const b of $$('.of-tab', tabs)) { const on = b.dataset.sec === s.id; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; }
    secEl = document.createElement('div'); secEl.className = 'of-sec'; secEl.dataset.sec = s.id; secEl.setAttribute('role', 'group'); secEl.setAttribute('aria-label', s.name); secEl.innerHTML = s.items.map(ctl).join('');
    zone.append(secEl); el.dataset.sec = s.id;
    if (old) { old.classList.add('is-out'); old.inert = true; done(animate ? tween(old, [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: `translateX(${-10 * dir}px)` }], 110, 'cubic-bezier(0.4,0,1,1)', { fill: 'forwards' }) : null, () => old.remove()); }
    sync(); fit(); place(animate);
    if (animate) {
      const lab = $('span', tabOf(s.id)); if (lab) tween(lab, [{ opacity: 0 }, { opacity: 1 }], 140);
      let g = 0, n = 0; for (const c of secEl.children) { if (c.classList.contains('gsep')) { g++; continue; } if (c.hidden) continue; spring(c, 'snap', (v) => ({ opacity: o01(v * 1.4), transform: `translateX(${14 * dir * (1 - v)}px)` }), { delay: Math.min(g * 22 + n++ * 5, 120), fill: 'backwards' }); }
    }
    if (spec.onSection) spec.onSection(s.id);
  }
  const trigger = (c, b, e, fromMore) => {
    const why = c.off && c.off(st); if (why) { toast(`${esc(c.name)}: ${esc(why)}.`); return; }
    if (b.dataset.arrow !== undefined || (fromMore && c.arrow)) { c.arrow(b); return; }
    if (c.menu) { openMenu(b, () => c.menu(st), { label: c.name, keyboard: e && e.detail === 0 }); return; }
    if (c.open) { c.open(b, e); return; }
    if (c.run) c.run(b, e);
    sync();
  };
  el.addEventListener('click', (e) => {
    const t = e.target.closest('.of-tab'); if (t) { if (tight && t.getAttribute('aria-selected') === 'true') openMenu(t, () => spec.sections.filter((s) => !s.when || s.when(st)).map((s) => ({ t: s.name, i: s.icon, hint: s.key, check: s === sec, run: () => setSection(s.id, true) })), { label: 'Sezioni', keyboard: e.detail === 0 }); else setSection(t.dataset.sec, true); return; }
    if (e.target.closest('[data-more]')) {
      const hid = $$(':scope > [data-pri]:not([data-gone])', secEl).filter((n) => n.hidden).map((n) => byId.get((n.dataset.c ? n : $('[data-c]', n)).dataset.c)).filter(Boolean);
      openMenu(more, () => hid.map((c) => { const why = c.off && c.off(st); return { t: c.name, i: c.icon, gl: c.icon ? '' : `<span class="of-gl of-mgl ${c.glyph ? c.gcls || '' : ''}">${c.glyph || ''}</span>`, hint: c.key, check: c.on ? !!c.on(st) : undefined, off: !!why, d: why || (c.val ? c.val(st) : ''), run: () => trigger(c, more, null, true) }; }), { label: 'Altri comandi', keyboard: e.detail === 0 }); return;
    }
    const b = e.target.closest('[data-c]'); if (b) trigger(byId.get(b.dataset.c), b, e);
  });
  /* i comandi del vassoio non rubano la selezione al documento: un clic col mouse lascia il cursore dov'è */
  el.addEventListener('mousedown', (e) => { if (e.target.closest('button') && !e.target.closest('input')) e.preventDefault(); });
  tabs.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return; const l = $$('.of-tab:not([hidden])', tabs), i = l.findIndex((b) => b.getAttribute('aria-selected') === 'true');
    const n = l[e.key === 'Home' ? 0 : e.key === 'End' ? l.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : l.length - 1)) % l.length]; e.preventDefault(); e.stopPropagation(); setSection(n.dataset.sec, true); n.focus();
  });
  new ResizeObserver(() => { const w = el.clientWidth; if (!w || w === lastW) return; lastW = w; tight = w < OF_TIGHT; el.toggleAttribute('data-tight', tight); el.toggleAttribute('data-slim', w < 380); fit(); place(false); }).observe(el);
  setSection(spec.sections[0].id, false);
  /* chi guarda soltanto: il vassoio tace e dice perché; con una stringa vuota torna a parlare */
  const say = (html) => { const q = !!html; if (q) $('.of-say', el).innerHTML = html; if (el.hasAttribute('data-quiet') === q) return; el.toggleAttribute('data-quiet', q); if (!q) { fit(); place(false); } };
  return { el, sync, fit, setSection, place, say, get section() { return sec.id; }, btn: (id) => $(`[data-c="${id}"]:not([data-arrow])`, el), get st() { return st; } };
}
/* un inchiostro scelto per la carta chiara, schiarito quanto basta per leggersi su quella scura */
const ofRgb = (hex) => { const n = parseInt(hex.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const ofNight = (hex) => { const c = ofRgb(hex).map((x) => x / 255), l = (Math.max(...c) + Math.min(...c)) / 2, want = l < 0.2 ? 0.84 : 0.68, f = l >= want ? 0 : (want - l) / (1 - l); return `rgb(${c.map((x) => Math.round((x + (1 - x) * f) * 255)).join(' ')})`; };
/* i nomi dei colori sono quelli del catalogo (rich.color.name.*, ribbon.*): le tinte sono scelte per stare bene sulla carta chiara e su quella scura */
const OF_INK = [['Nero', '#1d1d1b'], ['Grigio scuro', '#5f6661'], ['Rosso scuro', '#9b2226'], ['Rosso', '#d93a2b'], ['Arancione', '#e07a12'], ['Giallo scuro', '#b08900'], ['Verde', '#2f8f46'], ['Verde acqua', '#00897b'], ['Azzurro', '#2e9bd6'], ['Blu', '#2563c9'], ['Blu scuro', '#1e3a8a'], ['Viola', '#7b3fb5'], ['Porpora', '#a2308f'], ['Rosa', '#d6417f'], ['Grigio chiaro', '#a9b0ab'], ['Bianco', '#ffffff']];
const OF_MARK = [['Giallo', '#ffe66b'], ['Verde chiaro', '#b6f0c1'], ['Turchese', '#a5efe6'], ['Azzurro', '#b9e2fb'], ['Viola', '#dcc8f7'], ['Rosa', '#fbc4d8'], ['Arancione', '#ffd19a'], ['Grigio chiaro', '#e3e6e4']];
const OF_FILL = [['Giallo', '#fff3bf'], ['Arancione', '#ffe3c2'], ['Rosso', '#fbd5d0'], ['Rosa', '#f8d4e4'], ['Viola', '#e6daf8'], ['Blu', '#d4e4fb'], ['Azzurro', '#d2eefb'], ['Verde acqua', '#cdeee9'], ['Verde', '#d3efd9'], ['Verde chiaro', '#e6f4c9'], ['Grigio chiaro', '#eceeed'], ['Grigio scuro', '#c9cfcb'], ['Giallo scuro', '#f2c94c'], ['Verde brillante', '#7fd18b'], ['Turchese', '#6fd0e0'], ['Blu scuro', '#8fb3ef']];
