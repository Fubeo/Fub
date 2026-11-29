/* ——— prendere in mano un riquadro e posarlo altrove; e trascinarne il bordo per l'altezza ———
   Il primo è il gesto dei blocchi dell'editor, con gli stessi numeri (il suo «E2»):
   · sotto i 4 px è un clic, non un trascinamento; Esc annulla;
   · ciò che hai in mano resta compatto (al più 104 px, il resto sfuma), si alza appena (1,015) e prende l'ombra;
   · il posto dove andrà è un segnaposto: grigio finché è quello di partenza, dell'accento quando è un altro; i vicini
     si spostano per aprirlo (300 ms, una curva che arriva con un filo di slancio);
   · il posto cambia quando il centro di ciò che hai in mano supera il centro di un vicino: tornare indietro chiede di ripassarlo;
   · vicino al posto una calamita lo accosta, e si inclina appena quando corre di lato;
   · ai bordi la lista scorre da sé, partendo piano;
   · fuori dalle colonne si stacca e rimpicciolisce: lì può cadere su un bersaglio (una scheda), che si accende e si nomina;
   · alla posa scende nel suo posto e torna alla sua altezza, e i vicini gli fanno spazio con la stessa curva (340 ms).
   Le liste possono essere più d'una, affiancate (le due colonne della Scrivania): il riquadro passa dall'una all'altra.
   o = { item, items(), box | lists(): [{ box, items }], scroller, name, targets(), freeze(), thaw(), slot(el, item), drop(indice, lista), dropOn(el), click() } */
const LIFT = { H: 104, ease: 'cubic-bezier(0.22, 1.18, 0.36, 1)', ms: 300, land: 'cubic-bezier(0.22, 1.12, 0.36, 1)', landMs: 340 };
let lifting = null;
function liftDrag(e, o) {
  if (e.button || lifting) return;
  const sx = e.clientX, sy = e.clientY; let d = null;
  const move = (ev) => { if (!d) { if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 4) return; d = lifting = liftStart(o, sx, sy); } liftTo(d, ev.clientX, ev.clientY); };
  const off = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', stop); removeEventListener('keydown', key, true); };
  const key = (ev) => { if (ev.key === 'Escape' && d) { ev.preventDefault(); ev.stopPropagation(); off(); liftEnd(d, true); } };
  const up = () => { off(); if (d) liftEnd(d, false); else if (o.click) o.click(); };
  const stop = () => { off(); if (d) liftEnd(d, true); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', stop); addEventListener('keydown', key, true);
}
/* i vicini vanno da dove si vedevano a dove la disposizione li mette adesso */
function liftFlip(els, before, ms, ease) {
  for (const el of els) {
    const a = before.get(el); el.getAnimations().forEach((n) => { if (n.id === 'lift') n.cancel(); });
    if (!a || reduced()) continue;
    const b = el.getBoundingClientRect(), dx = a.left - b.left, dy = a.top - b.top;
    if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) el.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: 'none' }], { duration: ms * SLOW, easing: ease, id: 'lift' });
  }
}
const liftRects = (els) => new Map(els.map((x) => [x, x.getBoundingClientRect()]));
function liftPlace(d) { const L = d.lists[d.li], n = L.items.length; if (d.s < n) L.items[d.s].before(d.slot); else if (n) L.items[n - 1].after(d.slot); else L.box.prepend(d.slot); }
function liftStart(o, px, py) {
  const item = o.item, A = app.getBoundingClientRect(), lists = (o.lists ? o.lists() : [{ box: o.box, items: o.items() }]).map((l) => ({ box: l.box, home: l.items.indexOf(item), items: l.items.filter((x) => x !== item) }));
  const li0 = lists.findIndex((l) => l.home >= 0), i0 = lists[li0].home, every = lists.flatMap((l) => l.items);
  hideTip(); closeMenu(); if (o.freeze) o.freeze();
  const r = item.getBoundingClientRect(), h0 = r.height, H = Math.min(h0, LIFT.H), before = liftRects(every), bg = getComputedStyle(item).backgroundColor;   /* in mano tiene il colore che aveva al suo posto */
  const lift = document.createElement('div'); lift.className = `fub-lift${h0 > H ? ' clip' : ''}`;
  lift.innerHTML = `<div class="fub-lift-c"></div><span class="fub-lift-tags">${h0 > H && o.name ? `<span class="more">${esc(o.name)}</span>` : ''}<span class="to" hidden></span></span>`;
  const c = item.cloneNode(true); c.removeAttribute('id'); $$('[id]', c).forEach((n) => n.removeAttribute('id')); c.inert = true; c.classList.add('fub-held'); c.style.cssText += `;margin:0;width:100%;height:${h0}px;flex:none;background:${bg}`;
  $('.fub-lift-c', lift).append(c);
  const gy = clamp(py - r.top, 12, Math.max(12, H - 12));
  lift.style.cssText = `--lift-bg:${bg};--fs:${Math.min(0.86, 250 / r.width).toFixed(3)};width:${r.width}px;height:${h0}px;transform:translate(${r.left - A.left}px,${r.top - A.top}px);transform-origin:${clamp(px - r.left, 0, r.width)}px ${gy}px`;
  const slot = document.createElement('div'); slot.className = 'fub-slot home'; slot.style.height = `${H}px`; if (o.slot) o.slot(slot, item);
  item.before(slot); item.classList.add('fub-lifted'); app.append(lift); app.dataset.lifting = '';
  const d = { o, item, lists, every, lift, slot, li0, i0, li: li0, s: i0, h0, H, gy, gx: px - r.left, px0: px, left0: r.left, w: r.width, x: px, y: py, tx: r.left - A.left, ty: r.top - A.top, cx: r.left - A.left, cy: r.top - A.top, rot: 0, raf: 0, hot: null, edge: 0 };
  lift.getBoundingClientRect(); lift.style.height = `${H}px`; lift.classList.add('up');
  liftFlip(every, before, LIFT.ms, LIFT.ease);
  if (!reduced()) d.raf = requestAnimationFrame(() => liftFrame(d));
  return d;
}
function liftTo(d, x, y) {
  d.x = x; d.y = y;
  const o = d.o, A = app.getBoundingClientRect(), many = d.lists.length > 1, boxes = d.lists.map((l) => l.box.getBoundingClientRect()), sr = (o.scroller || d.lists[0].box).getBoundingClientRect();
  let hot = null; for (const t of o.targets ? o.targets() : []) { const q = t.el.getBoundingClientRect(); if (x >= q.left && x <= q.right && y >= q.top && y <= q.bottom) { hot = t; break; } }
  if ((d.hot && d.hot.el) !== (hot && hot.el)) { if (d.hot) d.hot.el.classList.remove('drop'); if (hot) hot.el.classList.add('drop'); }
  d.hot = hot;
  const out = !!hot || x < Math.min(...boxes.map((b) => b.left)) - 90 || x > Math.max(...boxes.map((b) => b.right)) + 90;   /* fuori dalle colonne si stacca */
  d.lift.classList.toggle('free', out);
  let left = out ? x + 14 : many ? x - d.gx : d.left0 + clamp((x - d.px0) * 0.3, -28, 28);   /* in una colonna sola di lato segue per un terzo; fra due colonne va col puntatore */
  let top = out ? y + 16 : clamp(y - d.gy, sr.top + 4, Math.max(sr.top + 4, sr.bottom - d.H - 4));
  const li0 = d.li, s0 = d.s, mid = (el) => el.offsetTop + el.offsetHeight / 2;
  if (out) { d.li = d.li0; d.s = d.i0; }
  else {
    /* la colonna è quella sopra cui sta il centro di ciò che hai in mano (conta di più lo scarto di lato: sotto la fine di una colonna corta si resta in quella) */
    let li = d.li; if (many) { const cx = left + d.w / 2, cy = top + d.H / 2; let best = Infinity; boxes.forEach((b, k) => { const dist = (cx < b.left ? b.left - cx : cx > b.right ? cx - b.right : 0) * 4 + (cy < b.top ? b.top - cy : cy > b.bottom ? cy - b.bottom : 0); if (dist < best) { best = dist; li = k; } }); }
    const it = d.lists[li].items, n = it.length, yc = top + d.H / 2 - boxes[li].top;
    if (li !== d.li) { d.li = li; d.s = 0; while (d.s < n && yc > mid(it[d.s])) d.s++; }   /* in un'altra colonna: il posto si conta da capo */
    else for (;;) { if (d.s < n && yc > mid(it[d.s])) d.s++; else if (d.s > 0 && yc < mid(it[d.s - 1])) d.s--; else break; }
  }
  if (d.li !== li0 || d.s !== s0) { const before = liftRects(d.every); liftPlace(d); liftFlip(d.every, before, LIFT.ms, LIFT.ease); }
  d.slot.classList.toggle('home', d.li === d.li0 && d.s === d.i0);
  const to = $('.to', d.lift); to.hidden = !hot; if (hot) to.textContent = hot.say;
  if (!out) {   /* la calamita: vicino al posto ci si accosta, così spazio e riquadro coincidono */
    const br = d.lists[d.li].box.getBoundingClientRect(), gap = br.top + d.slot.offsetTop - top; if (Math.abs(gap) < 36) top += gap * 0.42 * (1 - (gap / 36) ** 2);
    if (many) { const gl = br.left + d.slot.offsetLeft - left; if (Math.abs(gl) < 36) left += gl * 0.42 * (1 - (gl / 36) ** 2); }
  }
  d.tx = left - A.left; d.ty = top - A.top;
  if (reduced()) { d.cx = d.tx; d.cy = d.ty; d.lift.style.transform = `translate(${d.cx}px,${d.cy}px)`; }
}
function liftFrame(d) {
  const sc = d.o.scroller;
  if (sc && !d.lift.classList.contains('free')) {
    const sr = sc.getBoundingClientRect(), e = 72; let v = 0;
    if (d.y < sr.top + e) v = -(Math.min(1, (sr.top + e - d.y) / e) ** 2) * 13; else if (d.y > sr.bottom - e) v = Math.min(1, (d.y - (sr.bottom - e)) / e) ** 2 * 13;
    d.edge = v ? Math.min(1, d.edge + 0.04) : 0; v *= d.edge;   /* parte piano: mezzo secondo per arrivare alla velocità piena */
    if (v) { const st = sc.scrollTop; sc.scrollTop = st + v; if (sc.scrollTop !== st) liftTo(d, d.x, d.y); }
  }
  const vx = d.tx - d.cx; d.cx += vx * 0.5; d.cy += (d.ty - d.cy) * 0.72; d.rot += (clamp(vx * 0.045, -1.1, 1.1) - d.rot) * 0.18;
  d.lift.style.transform = `translate(${d.cx.toFixed(2)}px,${d.cy.toFixed(2)}px) rotate(${d.rot.toFixed(3)}deg)`;
  d.raf = requestAnimationFrame(() => liftFrame(d));
}
function liftEnd(d, cancel) {
  cancelAnimationFrame(d.raf); lifting = null; delete app.dataset.lifting;
  const o = d.o, hot = cancel ? null : d.hot; if (d.hot) d.hot.el.classList.remove('drop');
  const lr = $('.fub-lift-c', d.lift).getBoundingClientRect(), before = liftRects(d.every);
  if (hot) {   /* caduto su un bersaglio: ci vola dentro, e chi l'ha chiamato fa il resto */
    const q = hot.el.getBoundingClientRect(), A = app.getBoundingClientRect();
    done(tween(d.lift, [{ opacity: 1 }, { opacity: 0, transform: `translate(${q.left + q.width / 2 - A.left - d.w * 0.15}px,${q.top + q.height / 2 - A.top - 10}px) scale(0.3)` }], 180, 'cubic-bezier(0.4, 0, 1, 1)', { fill: 'forwards' }), () => d.lift.remove());
    d.slot.replaceWith(d.item); d.item.classList.toggle('fub-lifted', false); if (o.thaw) o.thaw(); o.dropOn(hot.el); return;
  }
  if (cancel) { d.li = d.li0; d.s = d.i0; liftPlace(d); }
  d.slot.replaceWith(d.item); d.item.classList.toggle('fub-lifted', false);
  if (o.thaw) o.thaw();
  d.lift.remove();
  if ((d.li !== d.li0 || d.s !== d.i0) && o.drop) o.drop(d.s, d.li);
  if (reduced()) return;
  /* la posa: scende nel suo posto e torna alla sua altezza; i vicini gli fanno spazio con la stessa curva. Finisce lì. */
  liftFlip(d.every, before, LIFT.landMs, LIFT.land);
  const br = d.item.getBoundingClientRect(), cut = Math.max(0, br.height - d.H);
  d.item.style.zIndex = '5';
  done(d.item.animate([{ transform: `translate(${lr.left - br.left}px,${lr.top - br.top}px) scale(1.015)`, clipPath: `inset(-30px -30px ${cut}px -30px round 10px)`, boxShadow: '0 0 0 1px var(--border-strong), 0 18px 40px -18px rgb(0 0 0 / 42%)' }, { transform: 'none', clipPath: 'inset(-30px -30px 0px -30px round 10px)', boxShadow: '0 0 0 1px transparent, 0 0 0 0 rgb(0 0 0 / 0%)' }], { duration: LIFT.landMs * SLOW, easing: LIFT.land, id: 'lift' }), () => { d.item.style.zIndex = ''; });
}
/* lo stesso spostamento, dai tasti (Ctrl Maiusc e le frecce, come nei riquadri della Scrivania dell'app): chi resta scivola al suo posto */
function liftStep(items, change) {
  const before = liftRects(items);
  change();
  liftFlip(items, before, LIFT.ms, LIFT.ease);
}
/* il bordo in basso di un riquadro, trascinato: l'altezza segue il puntatore, senza moto, e si incastra (a 7 px; non con Alt)
   sulle guide che chi chiama propone. o = { el, min, cands: [{ h, say, mode }], apply(h), guide(y | null, say), done(h, guida) } */
function edgeDrag(e, o) {
  const y0 = e.clientY, h0 = o.el.offsetHeight; let snap = null, now = h0;
  o.el.dataset.sizing = ''; app.dataset.resizing = 'b'; hideTip();
  const mv = (ev) => {
    let h = clamp(h0 + ev.clientY - y0, o.min, 1600); snap = null;
    if (!ev.altKey) for (const c of o.cands) if (c.h >= o.min && Math.abs(c.h - h) <= 7 && (!snap || Math.abs(c.h - h) < Math.abs(snap.h - h))) snap = c;
    if (snap) h = snap.h;
    now = Math.round(h); o.apply(now); o.guide(snap ? o.el.getBoundingClientRect().bottom : null, snap ? snap.say : '');
  };
  const up = () => { removeEventListener('pointermove', mv); delete o.el.dataset.sizing; delete app.dataset.resizing; o.guide(null, ''); o.done(now, snap); };
  addEventListener('pointermove', mv); addEventListener('pointerup', up, { once: true }); addEventListener('pointercancel', up, { once: true });
}
/* la maniglia: i due occhi dell'editor, che si chiudono quando la si tiene */
const gripEyes = () => '<svg class="grip-eyes" viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false"><path class="open" d="M4.8 8h.01M11.2 8h.01"/><path class="held" d="M3 7.4q1.7 1.6 3.4 0M9.6 7.4q1.7 1.6 3.4 0"/></svg>';
