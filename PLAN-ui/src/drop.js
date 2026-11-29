/* ——— prendere e posare: l'intestazione di un pannello, o un file dall'albero ———
   Le zone sono quelle di shells/scrittoio/sheets/tab-drop.ts: un quarto del pannello per ogni bordo, il resto è il
   centro; l'intestazione del pannello d'arrivo vale come centro (là era la striscia delle linguette). In più, una fascia
   sui bordi di tutta l'area mette il pannello per l'intera altezza o larghezza.
     dall'albero      centro: il file si apre lì · bordo: nasce un pannello (fino a quattro)
     dall'intestazione centro: i due pannelli si scambiano · bordo: il pannello si sposta lì
   Si usa il puntatore, non il drag & drop del browser: funziona uguale dentro un iframe, e l'anteprima sta ferma sotto
   il dito senza transizioni. Mentre si trascina i pannelli non reagiscono: le zone si calcolano dai loro rettangoli. */
const DZ = { on: false, id: null, pane: null, tag: null, prev: null, zone: null, key: '', stop: null };
const DZ_EDGE = 0.25, DZ_OUT = 18, DZ_START = 5;
const DZ_SAY = { left: 'a sinistra', right: 'a destra', top: 'in alto', bottom: 'in basso' };
function dzZone(x, y) {
  const L = layEl.getBoundingClientRect(); if (x < L.left || x > L.right || y < L.top || y > L.bottom) return null;
  const src = DZ.pane, id = DZ.id, full = PANES.length >= PANE_MAX, box = (l, t, w, h) => ({ l: l - L.left, t: t - L.top, w, h });
  const hit = (r) => x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
  if (src && hit(src.el.getBoundingClientRect())) return null;   /* sul proprio pannello non succede niente */
  /* i bordi di tutta l'area */
  const out = PANES.length < 2 ? null : x - L.left < DZ_OUT ? 'left' : L.right - x < DZ_OUT ? 'right' : L.bottom - y < DZ_OUT ? 'bottom' : y - L.top < DZ_OUT ? 'top' : null;
  if (out) {
    const row = dirOf(out) === 'row', same = LAY.k === 'split' && LAY.dir === dirOf(out), share = same ? 1 / (src ? Math.max(2, LAY.kids.length) : LAY.kids.length + 1) : 0.5;
    const w = row ? L.width * share : L.width, h = row ? L.height : L.height * share, l = out === 'right' ? L.right - w : L.left, t = out === 'bottom' ? L.bottom - h : L.top;
    const rect = box(l, t + LINE, w, h - LINE), span = row ? 'per tutta l\'altezza' : 'per tutta la larghezza';
    if (src) {
      const r = layRects().find((z) => z.p === src);
      const there = out === 'left' ? r.x < 0.001 && r.h > 0.999 : out === 'right' ? r.x + r.w > 0.999 && r.h > 0.999 : out === 'top' ? r.y < 0.001 && r.w > 0.999 : r.y + r.h > 0.999 && r.w > 0.999;
      return there ? null : { key: `o-${out}`, ok: true, say: `Sposta ${DZ_SAY[out]}, ${span}`, rect, run: () => movePane(src, null, out) };
    }
    return { key: `o-${out}`, ok: !full, say: full ? 'Quattro pannelli sono il massimo' : `Nuovo pannello ${DZ_SAY[out]}, ${span}`, rect, run: () => splitPane(null, id, out) };
  }
  const q = PANES.find((p) => hit(p.el.getBoundingClientRect())); if (!q) return null;   /* su un divisore */
  const r = q.el.getBoundingClientRect(), fx = (x - r.left) / r.width, fy = (y - r.top) / r.height, m = Math.min(fx, 1 - fx, fy, 1 - fy);
  const edge = y < r.top + LINE || m >= DZ_EDGE ? 'center' : m === fx ? 'left' : m === 1 - fx ? 'right' : m === fy ? 'top' : 'bottom';
  const sl = r.left, st = r.top + LINE, sw = r.width, sh = r.height - LINE, k = `${PANES.indexOf(q)}-${edge}`;
  if (edge === 'center') {
    const rect = box(sl, st, sw, sh);
    if (src) return { key: k, ok: true, say: 'Scambia i due pannelli', rect, run: () => swapPanes(src, q) };
    return { key: k, ok: q.active !== id, say: q.active === id ? 'È già qui' : 'Apri qui', rect, run: () => showIn(q, id) };
  }
  const rect = edge === 'left' ? box(sl, st, sw / 2, sh) : edge === 'right' ? box(sl + sw / 2, st, sw / 2, sh) : edge === 'top' ? box(sl, st, sw, sh / 2) : box(sl, st + sh / 2, sw, sh / 2);
  if (src) {
    const f = layFind(src), g = layFind(q);   /* è già lì accanto, da quel lato: niente da fare */
    if (f.par && f.par === g.par && f.par.dir === dirOf(edge) && f.i === g.i + (isBefore(edge) ? -1 : 1)) return null;
    return { key: k, ok: true, say: `Sposta ${DZ_SAY[edge]}`, rect, run: () => movePane(src, q, edge) };
  }
  return { key: k, ok: !full, say: full ? 'Quattro pannelli sono il massimo: lascialo al centro' : `Dividi ${DZ_SAY[edge]}`, rect, run: () => splitPane(q, id, edge) };
}
function dzStart(src, pid) {
  closeMenu(); hideTip();
  DZ.on = true; DZ.id = src.id; DZ.pane = src.pane; DZ.zone = null; DZ.key = '';
  app.dataset.dragging = ''; if (src.pane) src.pane.el.dataset.held = '';
  try { app.setPointerCapture(pid); } catch (e) { /* senza cattura si va avanti lo stesso: gli ascolti sono sulla finestra */ }
  DZ.tag = document.createElement('div'); DZ.tag.className = 'dz-tag'; DZ.tag.innerHTML = `${fmtChip(src.id)}<span>${esc(N[src.id].t)}</span><em></em>`; app.append(DZ.tag);
  DZ.prev = document.createElement('div'); DZ.prev.className = 'dz-prev'; DZ.prev.hidden = true; layEl.append(DZ.prev);
}
function dzMove(x, y) {
  const a = app.getBoundingClientRect();
  DZ.tag.style.transform = `translate(${Math.round(x - a.left + 14)}px, ${Math.round(y - a.top + 16)}px)`;
  const z = DZ.zone = dzZone(x, y), key = z ? `${z.key}|${z.say}` : '';
  if (key === DZ.key) return; DZ.key = key;
  /* che cosa succederà lo dice il cartellino che segue il puntatore; dove, lo dice l'anteprima */
  const say = DZ.tag.lastChild; say.textContent = z ? z.say : ''; say.toggleAttribute('data-no', !!z && !z.ok);
  DZ.prev.hidden = !z; if (!z) return;
  DZ.prev.style.cssText = `left:${z.rect.l}px;top:${z.rect.t}px;width:${z.rect.w}px;height:${z.rect.h}px`;
  DZ.prev.toggleAttribute('data-no', !z.ok);
}
function dzStop(commit) {
  const z = DZ.zone, p = DZ.pane;
  DZ.on = false; delete app.dataset.dragging; if (p) delete p.el.dataset.held;
  DZ.tag.remove(); DZ.prev.remove(); DZ.tag = DZ.prev = DZ.zone = null; DZ.pane = null;
  /* il clic che il rilascio porta con sé non deve aprire niente */
  const kill = (e) => { e.stopPropagation(); e.preventDefault(); };
  addEventListener('click', kill, true); setTimeout(() => removeEventListener('click', kill, true), 0);
  if (commit && z && z.ok) z.run();
}
function dzArm(e, src) {
  const x0 = e.clientX, y0 = e.clientY, pid = e.pointerId; let on = false;
  const off = () => { removeEventListener('pointermove', mv, true); removeEventListener('pointerup', up, true); removeEventListener('pointercancel', no, true); DZ.stop = null; };
  const mv = (ev) => {
    if (ev.pointerId !== pid) return;
    if (!on) { if (Math.hypot(ev.clientX - x0, ev.clientY - y0) < DZ_START) return; on = true; dzStart(src, pid); }
    dzMove(ev.clientX, ev.clientY);
  };
  const up = (ev) => { if (ev.pointerId !== pid) return; off(); if (on) dzStop(true); };
  const no = (ev) => { if (ev && ev.pointerId !== pid) return; off(); if (on) dzStop(false); };
  DZ.stop = () => no(null);
  addEventListener('pointermove', mv, true); addEventListener('pointerup', up, true); addEventListener('pointercancel', no, true);
}
/* Esc mentre si trascina: tutto torna com'era */
function dzKeydown(e) { if (!DZ.on) return false; e.preventDefault(); e.stopPropagation(); if (e.key === 'Escape' && DZ.stop) DZ.stop(); return true; }
/* l'intestazione di un pannello si prende dovunque, tranne che dai suoi comandi; con un pannello solo non c'è dove portarla */
layEl.addEventListener('pointerdown', (e) => {
  if (e.button || !e.isPrimary) return;
  const head = e.target.closest('.pane-head'); if (!head || e.target.closest('.ph-r, [data-tab-x]')) return;
  const p = paneOf(head), tb = e.target.closest('[data-tab]'); if (!p) return;
  if (tb && tb.dataset.tab !== p.active) { if (e.pointerType !== 'touch' && N[tb.dataset.tab]) dzArm(e, { id: tb.dataset.tab, pane: null }); return; }   /* una linguetta non scelta si porta come un file dell'albero */
  if (PANES.length < 2 || !N[p.active]) return;
  dzArm(e, { id: p.active, pane: p });
});
/* una riga dell'albero: una nota, un PDF, un disegno, un documento */
rowsEl.addEventListener('pointerdown', (e) => {
  if (e.button || !e.isPrimary || e.pointerType === 'touch') return;
  const row = e.target.closest('.tree-row[data-nid]'); if (!row || e.target.closest('.row-act, input')) return;
  const id = row.dataset.nid; if (!N[id] || N[id].gone) return;
  dzArm(e, { id, pane: null });
});
