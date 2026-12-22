/* ——— lo scorrimento legato e la ripresa (v21) ———
   Riquadri collegati, come nell'app (shell.pane.link e shell.pane.unlink): i collegati seguono le stesse aperture e, quando
   mostrano lo stesso file, scorrono insieme. «Affianca la Lettura» (shell.pane.reading.beside) apre la Lettura accanto, già
   collegata: il riquadro di partenza passa a Sorgente se era in Lettura. Nessuno dei tre ha un tasto di serie, come nell'app.
   Proposte del simulatore: la catena nell'intestazione, che compare quando lo stesso file è in due riquadri e li lega o li
   slega; e «Si legano da sé» (panes.link: auto), che li fa scorrere insieme senza catena, finché non la rompi.
   La ripresa (proposta: nell'app non c'è): SPOT tiene per ogni file il punto in cui l'hai lasciato (nelle note il blocco in
   cima e quanto ne è passato, nei PDF la pagina e la frazione), READ la pagina più lontana a cui ti sei fermato in un PDF.
   I fogli di calcolo ricordano già da sé dove eri (xlsx-edit.js); un DOCX qui torna al suo punto in proporzione. */
const SPOT = {}, READ = {}, LK_OFF = new Set(), LK_ECHO = new WeakMap(), RP_LONG = 12;
/* il PDF lungo del vault finto è stato letto fino a pagina 38, e lasciato a pagina 37 */
SPOT['pdf-lungo'] = { pdf: { i: 36, fy: 0.02, raw: null } }; READ['pdf-lungo'] = 38;

const lkNoteKind = (p) => !p.view && (p.kind === 'static' || p.kind === 'mirror' || p.kind === 'live');
const rpKind = (p) => !!p && !p.view && (lkNoteKind(p) || p.kind === 'pdf' || p.kind === 'docx');   /* un DOCX ha una vista sola per file: si riprende, non si lega */
const lkScale = (sc) => { const h = sc.offsetHeight; return h ? sc.getBoundingClientRect().height / h : 1; };
const lkBlocks = (sc) => $$('.blocks > .blk', sc).filter((b) => b.offsetParent && !b.closest('.is-out'));
/* il punto di una nota: il blocco che sta in cima e quanto ne è già passato; senza blocchi (il Sorgente), la proporzione */
function lkNoteAt(sc) {
  const st = sc.scrollTop, max = sc.scrollHeight - sc.clientHeight, a = { r: max > 0 ? st / max : 0, top: st, i: -1, f: 0, n: 0 };
  if (st < 2) return a;
  const bl = lkBlocks(sc); a.n = bl.length; if (!bl.length) return a;
  const k = lkScale(sc), y0 = sc.getBoundingClientRect().top;
  for (let i = 0; i < bl.length; i++) { const r = bl[i].getBoundingClientRect(), y = (r.top - y0) / k, h = r.height / k; if (y + h > 0) { a.i = i; a.f = h ? -y / h : 0; break; } }
  return a;
}
function lkNotePut(sc, a) {
  if (a.top < 2) { sc.scrollTop = 0; return; }
  const bl = a.i >= 0 ? lkBlocks(sc) : [];
  if (bl.length && bl.length === a.n) { const k = lkScale(sc), r = bl[a.i].getBoundingClientRect(); sc.scrollTop = Math.round((r.top - sc.getBoundingClientRect().top) / k + sc.scrollTop + a.f * r.height / k); return; }
  sc.scrollTop = Math.round(a.r * (sc.scrollHeight - sc.clientHeight));
}
/* il punto di un riquadro, e il riquadro portato a un punto */
function lkAt(p) {
  if (!rpKind(p)) return null;
  if (p.kind === 'pdf') { const v = p.pdf; if (!v || !v.laid) return null; const a = pdvAnchor(v, v.cw / 2, 0); return { pdf: { i: a.i, fy: a.fy, raw: a.raw }, v }; }
  const sc = barScroll(p); return sc ? { note: lkNoteAt(sc) } : null;
}
function lkPut(p, s) {
  if (!s || !rpKind(p)) return;
  if (p.kind === 'pdf') { const v = p.pdf, a = s.pdf; if (v && v.laid && a && a.i < v.d.n) v.scroll.scrollTop = a.raw != null ? a.raw : Math.round(v.T[a.i] + a.fy * v.H[a.i]); return; }
  const sc = barScroll(p); if (sc && s.note) lkNotePut(sc, s.note);
}

/* ——— legati ——— */
const lkAuto = () => setGet('panes.link') === 'auto';
const lkCount = (id) => PANES.reduce((k, q) => k + (q.active === id && !q.view ? 1 : 0), 0);
const lkPair = (p, q) => p !== q && rpKind(p) && rpKind(q) && p.active === q.active && ((p.link && q.link) || (lkAuto() && !LK_OFF.has(p.active)));
const lkMates = (p) => PANES.filter((q) => lkPair(p, q));
/* p ha appena scorso: i compagni vanno dove va lui. Il loro scorrere di ritorno è un'eco, e non torna indietro */
function lkFollow(p) {
  const m = lkMates(p); if (!m.length) return;
  const s = lkAt(p); if (!s) return;
  for (const q of m) { const sc = barScroll(q); if (!sc) continue; const was = sc.scrollTop; lkPut(q, s); if (sc.scrollTop !== was) LK_ECHO.set(sc, sc.scrollTop); }
}
document.addEventListener('scroll', (e) => {
  const t = e.target; if (!(t instanceof Element)) return;
  const p = PANES.find((q) => q.el.contains(t)); if (!p || !rpKind(p) || barScroll(p) !== t) return;
  const echo = LK_ECHO.get(t); if (echo != null) { LK_ECHO.delete(t); if (Math.abs(t.scrollTop - echo) <= 1) return; }
  lkFollow(p);
  if (p.rp && performance.now() - p.rp.at > 600) rpPillOff(p);
  clearTimeout(p.rpT); p.rpT = setTimeout(() => rpSave(p), 160);
}, { capture: true, passive: true });

/* la catena: c'è quando lo stesso file è in due riquadri, oppure quando il riquadro è collegato */
function lkHead(p) {
  const b = $('.lk-btn', p.head); if (!b) return;
  for (const id of LK_OFF) if (lkCount(id) < 2) LK_OFF.delete(id);
  const mates = lkMates(p).length > 0, vis = !p.view && (p.link || (rpKind(p) && lkCount(p.active) > 1));
  b.hidden = !vis; if (!vis) return;
  b.setAttribute('aria-pressed', String(mates || !!p.link));
  b.dataset.tip = mates ? 'Scorrono insieme · un clic li separa' : p.link ? 'Riquadro collegato: segue le aperture degli altri collegati · un clic lo scollega' : 'Fai scorrere insieme i riquadri di questo file';
}
function lkToggle(p) {
  const id = p.active, mates = lkMates(p);
  if (mates.length || p.link) { [p, ...mates].forEach((q) => { q.link = false; }); if (lkAuto() && mates.length) LK_OFF.add(id); }
  else { PANES.forEach((q) => { q.link = q.active === id && !q.view; }); LK_OFF.delete(id); lkFollow(p); }
  drawHeads();
}
function lkLink(p, on) {
  p.link = !!on;
  if (on) { const more = PANES.some((q) => q !== p && q.link); toast(more ? 'Riquadro collegato: segue le stesse aperture degli altri collegati.' : 'Riquadro collegato. Collegane un altro: i collegati seguono le stesse aperture.'); lkFollow(p); }
  drawHeads();
}
/* i collegati seguono le stesse aperture (show, panes.js) */
function lkSpread(p, id) {
  if (!p.link || uniq(id) || N[id].view === 'empty') return;
  for (const q of [...PANES]) if (q !== p && q.link && PANES.includes(q) && q.active !== id) show(id, { pane: q, bg: true, still: true, lk: true });
}
const lkReadable = (p) => !!p && !p.view && (p.kind === 'static' || p.kind === 'live');
function lkBeside(p = FOCUS) {
  if (!lkReadable(p)) { toast(p && p.kind === 'mirror' ? 'Questo riquadro è già la Lettura della nota: si scrive nell\'altro.' : 'La Lettura affiancata c\'è soltanto per una nota che ha una Lettura.'); return; }
  const id = p.active;
  if (modeOf(p) === 'lettura') setMode(p, 'sorgente');
  let q = null;
  if (PANES.length < PANE_MAX) q = splitPane(p, id, 'right', { bg: true });
  else { q = otherPane(p); show(id, { pane: q, bg: true, force: true, still: true, lk: true }); }
  if (!q) return;
  if (q.kind === 'static') { setStaticMode(q, 'lettura'); drawMode(q); }
  PANES.forEach((x) => { x.link = x === p || x === q; }); LK_OFF.delete(id);
  lkFollow(p); drawHeads();
}
const lkItems = (p) => [
  { t: 'Affianca la Lettura', i: 'owl', off: !lkReadable(p), d: lkReadable(p) ? '' : p.kind === 'mirror' ? 'Questo riquadro è già la Lettura' : 'C\'è soltanto per una nota che ha una Lettura', run: () => lkBeside(p) },
  p.link ? { t: 'Scollega il riquadro', i: 'link', run: () => lkLink(p, false) } : { t: 'Collega il riquadro', i: 'link', run: () => lkLink(p, true) },
];

/* ——— riprendi da dove eri ——— */
function rpSave(p) {
  if (!PANES.includes(p) || !p.active) return;
  const id = p.active, s = lkAt(p); if (!s) return;
  SPOT[id] = s;
  if (s.pdf) { const v = s.v, far = pdvAt(v, v.scroll.scrollTop + v.ch - 40) + 1; if (far > (READ[id] || 0)) { READ[id] = far; PANES.forEach((q) => { if (q.active === id) rpHead(q); }); } }
}
/* prima di lasciare un file (show, closePane): il punto, subito */
function rpLeave(p) { clearTimeout(p.rpT); rpSave(p); rpPillOff(p); }
/* una nota (o un DOCX) appena messa sul foglio (swapSheet): al suo punto, o in cima. Il DOCX si posa al fotogramma dopo (docxMount) */
function rpPut(p, id) {
  if (p.kind === 'docx') { requestAnimationFrame(() => { if (p.active === id && p.kind === 'docx') rpPutNow(p, id); }); return; }
  if (lkNoteKind(p)) rpPutNow(p, id);
}
function rpPutNow(p, id) {
  const sc = barScroll(p); if (!sc) return;
  const s = setGet('files.resume') === 'top' ? null : SPOT[id], before = sc.scrollTop;
  if (s && s.note) lkNotePut(sc, s.note); else sc.scrollTop = 0;
  const d = sc.scrollTop - before; if (d) for (const o of $$('.page.is-out', sc)) o.style.top = `${(parseFloat(o.style.top) || 0) + d}px`;   /* la pagina che sfuma resta dov'era */
}
/* un PDF alla prima posa (pdvSized): il punto da cui ripartire */
function rpKeep(v) {
  rpHead(v.p); if (v.p.rp) v.p.rp.at = performance.now();   /* il salto alla pagina non è il tuo scorrere: l'avviso resta */
  if (setGet('files.resume') === 'top') return { i: 0, fy: 0, fx: 0.5, sx: v.cw / 2, sy: 0, raw: 0 };
  const s = SPOT[v.id]; if (!s || !s.pdf || s.pdf.i >= v.d.n) return v.keep;
  if (s.v === v && v.keep) return v.keep;   /* è la stessa vista: anche lo spostamento di lato */
  return { ...s.pdf, fx: 0.5, sx: v.cw / 2, sy: 0 };
}
/* dopo un'apertura: l'avviso piccolo, se il punto è lontano dall'inizio e il file non si vede già in un altro riquadro */
function rpArrive(p, id, o) {
  if (!o.bg && !o.lk) rpPill(p, id);
  if (!o.lk) lkSpread(p, id);
}
function rpPill(p, id) {
  rpPillOff(p);
  if (setGet('files.resume') !== 'spot' || !setGet('files.resume-note') || !rpKind(p)) return;
  const s = SPOT[id]; if (!s || PANES.some((q) => q !== p && q.active === id)) return;
  if (!(s.pdf ? s.pdf.i > 0 || s.pdf.fy > 0.25 : s.note && s.note.top > 120)) return;
  const el = document.createElement('div'); el.className = 'rp-pill'; el.setAttribute('role', 'status');
  el.innerHTML = `<span>${s.pdf ? `Ripreso a pagina ${s.pdf.i + 1}` : 'Ripreso da dove eri'}</span><button type="button">Dall'inizio</button>`;
  p.sheet.append(el);
  const r = p.rp = { el, at: performance.now(), t: 0 };
  const later = (ms) => { r.t = setTimeout(() => { if (p.rp !== r) return; if (el.matches(':hover, :focus-within')) later(1500); else rpPillOff(p); }, ms); };
  later(4000);
  $('button', el).addEventListener('click', () => {
    const sc = barScroll(p); rpPillOff(p); if (!sc) return;
    sc.scrollTo({ top: 0, behavior: reduced() || sc.scrollTop > 4 * sc.clientHeight ? 'auto' : 'smooth' });
    sc.focus({ preventScroll: true });
  });
  if (!reduced()) tween(el, [{ opacity: 0, transform: 'translate(-50%, 6px)' }, { opacity: 1, transform: 'translate(-50%, 0)' }], 180);
}
function rpPillOff(p) {
  const r = p.rp; if (!r) return; p.rp = null; clearTimeout(r.t);
  if (reduced() || !r.el.isConnected) { r.el.remove(); return; }
  r.el.style.pointerEvents = 'none'; done(tween(r.el, [{ opacity: 1 }, { opacity: 0 }], 160, undefined, { fill: 'forwards' }), () => r.el.remove());
}
/* quanto hai letto di un PDF lungo: fino alla pagina più lontana a cui ti sei fermato */
const rpPct = (id) => { const d = isPdf(id) ? pdfDoc(id) : null, n = d && d.state === 'ready' ? d.n : 0, far = READ[id] || 0; return n >= RP_LONG && far > 0 && setGet('files.read-progress') ? Math.max(1, Math.round(Math.min(1, far / n) * 100)) : 0; };
function rpHead(p) {
  if (!PANES.includes(p) || !N[p.active]) return;
  const id = p.active, pct = p.view ? 0 : rpPct(id), doc = $('.ph-doc', p.head); let bar = $(':scope > .rp-bar', doc);
  doc.setAttribute('aria-label', `${N[id].t}${pct ? `, letto il ${pct}%` : ''}. Passa a un altro file aperto`);
  doc.dataset.tip = `${pct ? `Letto il ${pct}% · p` : 'P'}assa a un altro file aperto|Ctrl Tab`;
  if (!pct) { if (bar) bar.remove(); return; }
  if (!bar) { bar = document.createElement('i'); bar.className = 'rp-bar'; bar.setAttribute('aria-hidden', 'true'); doc.append(bar); }
  bar.style.setProperty('--rp', `${pct}%`);
}
