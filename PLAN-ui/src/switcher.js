/* ——— lo scambiatore dei file aperti (Ctrl Tab) ———
   Prende il posto della barra delle schede. I file aperti sono di tutta la finestra (BUF, dal più recente):
     · un colpo veloce di Ctrl Tab porta all'ultimo file usato, senza mostrare niente (avanti e indietro fra due);
     · tenendo giù Ctrl compare la tavola: Tab e le frecce scelgono, lasciare Ctrl apre;
     · dal nome del file in cima al pannello (o dal contatore) la tavola si apre ferma, col filtro già pronto.
   Nel codice vero il passo esiste già (shell.tab.recent, document-controller.ts: stepRecentTab) ma vale per un riquadro
   solo e non ha interfaccia; la tavola è un modo in più del lanciatore (shells/scrittoio/launcher), quello dei file aperti.
   Il browser tiene per sé Ctrl Tab: in questa pagina lo stesso gesto risponde anche a Ctrl Spazio. */
const SW = { open: false, hold: false, mod: 'Control', q: '', list: [], at: 0, host: null, back: null, wait: 0, pend: 0, off: null };
const SW_TAP = 170;   /* sotto questo tempo è un colpo: niente tavola */
const swTrig = (e) => (e.ctrlKey && !e.altKey && !e.metaKey && (e.key === 'Tab' || e.code === 'Tab' || e.code === 'Space')) || (e.altKey && !e.ctrlKey && !e.metaKey && e.code === 'Space');
const swMark = (text, s) => { const i = s ? kNorm(text).indexOf(kNorm(s)) : -1; return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<b class="sw-m">${esc(text.slice(i, i + s.length))}</b>${esc(text.slice(i + s.length))}`; };
/* dove sta un pannello, a parole: «in alto a destra», «a sinistra» */
function paneWhere(p) {
  const r = layRects().find((x) => x.p === p); if (!r || PANES.length < 2) return '';
  const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
  const v = r.h > 0.99 ? '' : cy < 0.4 ? 'in alto' : cy > 0.6 ? 'in basso' : 'in mezzo', h = r.w > 0.99 ? '' : cx < 0.4 ? 'a sinistra' : cx > 0.6 ? 'a destra' : 'al centro';
  return [v, h].filter(Boolean).join(' ');
}
const swDir = (id) => { const n = N[id]; return n.path && n.path.length ? n.path[n.path.length - 1] : n.view && !isPdf(id) && !isSvg(id) && !isOffice(id) && !isCanvas(id) && !isImg(id) ? 'Vista' : 'Vault'; };

/* andare a un file: se è già in vista in un altro pannello il fuoco va lì, altrimenti si apre in quello a fuoco */
function swGo(id) {
  if (!id || !N[id] || N[id].gone) return;
  const q = PANES.find((p) => p.active === id);
  if (q && q !== FOCUS) focusPane(q); else show(id);
}
function swKeydown(e) {
  if (SW.open) return swKeyOpen(e);
  if (!swTrig(e) || palOpen) return false;
  e.preventDefault(); e.stopPropagation();
  if (e.repeat) return true;
  const dir = e.shiftKey ? -1 : 1, mod = e.ctrlKey ? 'Control' : 'Alt';
  if (SW.wait) { clearTimeout(SW.wait); SW.wait = 0; openSwitcher({ hold: true, mod, step: SW.pend + dir }); return true; }   /* due colpi di fila: la tavola, già un passo più in là */
  if (BUF.length < 2) { toast(BUF.length ? 'C\'è un solo file aperto.' : 'Non ci sono file aperti.'); return true; }
  SW.mod = mod; SW.pend = dir;
  SW.wait = setTimeout(() => { SW.wait = 0; openSwitcher({ hold: true, mod, step: SW.pend }); }, SW_TAP);
  return true;
}
addEventListener('keyup', (e) => {
  if (e.key !== SW.mod) return;
  if (SW.wait) { clearTimeout(SW.wait); SW.wait = 0; const cur = FOCUS.active, rest = BUF.filter((x) => x !== cur); swGo(SW.pend < 0 ? rest[rest.length - 1] : rest[0]); return; }
  if (SW.open && SW.hold) swPick(null);
}, true);
addEventListener('blur', () => { if (SW.wait) { clearTimeout(SW.wait); SW.wait = 0; } if (SW.open && SW.hold) closeSwitcher(); });

function swKeyOpen(e) {
  const k = e.key, eat = () => { e.preventDefault(); e.stopPropagation(); return true; };
  if (swTrig(e) || k === 'Tab' || e.code === 'Tab') { swStep(e.shiftKey ? -1 : 1); return eat(); }
  if (k === 'ArrowDown' || k === 'ArrowUp') { swStep(k === 'ArrowDown' ? 1 : -1); return eat(); }
  if (k === 'Enter') { swPick(e.shiftKey ? 'bottom' : SW.hold || e.ctrlKey || e.metaKey ? 'right' : e.altKey ? 'here' : null); return eat(); }
  if (k === 'Escape') { closeSwitcher(); return eat(); }
  if (k === 'Delete' && (SW.hold || !SW.q)) { swShut(SW.at); return eat(); }
  if (SW.hold) return eat();   /* con Ctrl giù non si scrive: gli altri tasti non fanno niente */
  return true;                 /* il resto va al campo del filtro */
}
function swStep(d) { const n = SW.list.length; if (!n) return; SW.at = ((SW.at + d) % n + n) % n; swPaint(); }
function swPick(how) {
  const id = SW.list[SW.at]; closeSwitcher(!!id); if (!id) return;
  if (how === 'right' || how === 'bottom') splitPane(FOCUS, id, how);
  else if (how === 'here') showIn(FOCUS, id);
  else swGo(id);
}
function swShut(i) {
  const id = SW.list[i]; if (!id) return;
  closeBuf(id);
  if (!BUF.length) { closeSwitcher(); return; }
  swRender(); if (!SW.hold) $('.sw-q', SW.host).focus({ preventScroll: true }); else $('.sw-card', SW.host).focus({ preventScroll: true });
}

const SW_VIEW = { graph: 'Le note e i loro collegamenti.', settings: 'Aspetto, scrittura, vault e app.', desk: 'Il tavolo da cui si riparte.' };
function swPreview(id) {
  const n = N[id], many = PANES.length > 1, q = PANES.find((p) => p.active === id), dir = (n.path || []).join(' / ') || (n.view && !isPdf(id) && !isSvg(id) && !isOffice(id) && !isCanvas(id) && !isImg(id) ? '' : 'Vault');
  const meta = (rows) => `<div class="sw-meta">${rows.filter(Boolean).map(([i, h]) => `<div>${ic(i, 14)}<span>${h}</span></div>`).join('')}</div>`;
  const where = ['eye', !q ? 'aperto, non in vista' : q === FOCUS ? (many ? 'è nel pannello a fuoco' : 'è quello che vedi') : `in vista ${paneWhere(q)}`];
  const here = q && q !== FOCUS && ['arrow-left', `<kbd>Alt ↵</kbd> lo ${uniq(id) ? 'porta' : 'apre anche'} nel pannello a fuoco`];
  if (isPdf(id)) {
    const d = pdfDoc(id), marks = [...d.ann.values()].reduce((s, a) => s + ((a && (a.length || a.size)) || 0), 0);
    return `<div class="sw-pdf"><canvas width="1" height="1"></canvas></div>${meta([['folder', esc(dir)], ['pdf', d.state === 'ready' ? `${d.n} ${d.n === 1 ? 'pagina' : 'pagine'}${rpPct(id) ? ` · <span class="sw-read">letto il ${rpPct(id)}%</span>` : ''}${marks ? ` · ${marks} ${marks === 1 ? 'annotazione' : 'annotazioni'}` : ''}` : d.state === 'error' ? 'non si apre' : 'si sta aprendo…'], where, here])}`;
  }
  if (isOffice(id)) return `${n.view === 'docx' ? docxThumb(id) : xlsxThumb(id)}${meta([['folder', esc(dir)], [n.ico, esc(n.view === 'docx' ? docxInfo(id) : xlsxInfo(id))], where, here])}`;
  if (isCanvas(id)) return `<div class="sw-lv">${cvThumb(id)}</div>${meta([['folder', esc(dir)], ['grid', esc(cartFact(id))], where, here])}`;
  if (isImg(id)) return `${imgSwThumb(id)}${meta([['folder', esc(dir)], [n.ico, esc(n.info || '')], where, here])}`;
  if (isSvg(id)) return `${svgThumb(id)}${meta([['folder', esc(dir)], [n.ico, esc(n.info || '')], where, here])}`;
  if (n.view) return `<div class="sw-view"><span>${ic(n.ico, 26)}</span><h4>${esc(n.t)}</h4><p>${SW_VIEW[n.view] || ''} È una vista, non un file: nella finestra ce n'è una sola.</p></div>${meta([where, here])}`;
  const par = (n.live ? $$('#blocks > .blk[data-t="p"] .bc').map((b) => esc(b.textContent.trim())) : (n.p || []).map((t) => esc(t.replace(/<[^>]+>/g, '')))).filter(Boolean).slice(0, 2);
  return `<div class="sw-page"><div class="sw-emo">${n.e || ''}</div><h4>${esc(n.t)}</h4>${n.h ? `<h5>${esc(n.h)}</h5>` : ''}${par.map((t) => `<p>${t}</p>`).join('')}</div>${meta([['folder', esc(dir)], n.w && ['note', `${n.w} parole`], where, here])}`;
}
/* la prima pagina del PDF, resa dal motore vero; la richiesta si ritira se si passa a un'altra riga */
function swPdfThumb(id) {
  const d = pdfDoc(id); let off = null, live = true;
  const go = () => {
    const c = SW.host && $('.sw-pdf canvas', SW.host); if (!live || !c || d.state !== 'ready' || off) return;
    const w = d.sizes[0], h = d.sizes[1], th = Math.min(232, Math.round(176 * h / w)), tw = Math.round(th * w / h), z = Math.min(2, window.devicePixelRatio || 1), bw = Math.round(tw * z), bh = Math.round(th * z);
    c.style.width = `${tw}px`; c.style.height = `${th}px`;
    off = pdfRender(d, { i: 0, scale: bw / w, x: 0, y: 0, w: bw, h: bh, night: pdvTone().night }, 2, (bmp) => { off = null; if (!bmp) return; if (!live || !c.isConnected) { bmp.close(); return; } pdvPut(c, bmp); c.dataset.ok = ''; });
  };
  const sub = (what) => { if (what === 'state' && live && SW.open && SW.list[SW.at] === id) swPaint(); };
  d.subs.add(sub); go();
  return () => { live = false; d.subs.delete(sub); if (off) off(); };
}
const SW_FOOT = {
  still: '<span><kbd>↵</kbd> apre · <kbd>Ctrl ↵</kbd> a destra · <kbd>⇧ ↵</kbd> in basso · <kbd>Canc</kbd> chiude il file · <kbd>Esc</kbd></span>',
  hold: '<span><kbd>Tab</kbd> il prossimo · lascia <kbd>Ctrl</kbd> per aprirlo · <kbd>↵</kbd> a destra · <kbd>⇧ ↵</kbd> in basso · <kbd>Canc</kbd> chiude il file</span>',
  note: '<span class="sw-note">nel browser anche <kbd>Ctrl Spazio</kbd></span>',
};
function swPaint() {
  const h = SW.host; if (!h) return;
  const id = SW.list[SW.at], inp = $('.sw-q', h), card = $('.sw-card', h);
  $$('.sw-row', h).forEach((r) => r.setAttribute('aria-selected', String(Number(r.dataset.i) === SW.at)));
  const a = $('.sw-row[aria-selected="true"]', h); if (a) a.scrollIntoView({ block: 'nearest' });
  for (const el of [inp, card]) { if (a) el.setAttribute('aria-activedescendant', a.id); else el.removeAttribute('aria-activedescendant'); }
  if (SW.off) { SW.off(); SW.off = null; }
  $('.sw-prev', h).innerHTML = id ? swPreview(id) : '';
  if (id && isPdf(id)) SW.off = swPdfThumb(id);
  $('.sw-foot', h).innerHTML = (SW.hold ? SW_FOOT.hold : SW_FOOT.still) + SW_FOOT.note;
  $('.sw-count', h).textContent = SW.q ? `${SW.list.length} di ${BUF.length}` : BUF.length === 1 ? '1 aperto' : `${BUF.length} aperti`;
  card.toggleAttribute('data-hold', SW.hold);
}
function swRender() {
  const h = SW.host; if (!h) return;
  const words = kNorm(SW.q).split(/\s+/).filter(Boolean), many = PANES.length > 1;
  SW.list = BUF.filter((id) => { const t = kNorm(`${N[id].t} ${(N[id].path || []).join(' ')} ${fmtOf(id)}`); return words.every((w) => t.includes(w)); });
  SW.at = clamp(SW.at, 0, Math.max(0, SW.list.length - 1));
  const first = SW.q.trim().split(/\s+/)[0] || '';
  $('.sw-list', h).innerHTML = SW.list.map((id, i) => {
    const n = N[id], vis = PANES.some((p) => p.active === id);
    return `<div class="sw-row" role="option" id="sw-o-${i}" data-i="${i}" aria-selected="false"><span class="sw-f">${fmtChip(id)}</span><span class="sw-t">${swMark(n.t, first)}</span><span class="sw-d">${esc(swDir(id))}</span><span class="sw-w"${vis ? ' data-vis' : ''}>${many ? paneMap((p) => p.active === id, 16, 12) : '<i></i>'}</span><button type="button" class="sw-x" tabindex="-1" aria-label="Chiudi ${esc(n.t)}" data-tip="Chiudi il file|Canc">${ic('close', 14)}</button></div>`;
  }).join('') || `<p class="sw-none">${BUF.length ? `Nessun file aperto corrisponde a «${esc(SW.q.trim())}».<br><span><kbd>Ctrl O</kbd> cerca in tutto il vault</span>` : 'Non ci sono file aperti.'}</p>`;
  swPaint();
}
function closeSwitcher(ran) {
  if (!SW.open) return; SW.open = false; swOpen = false; SW.hold = false;
  if (SW.off) { SW.off(); SW.off = null; }
  const h = SW.host; SW.host = null; syncKeys(); hideTip();
  $$('.pane-head [aria-expanded]', app).forEach((b) => b.removeAttribute('aria-expanded'));
  h.style.pointerEvents = 'none'; done(tween(h, [{ opacity: 1 }, { opacity: 0 }], 120, undefined, { fill: 'forwards' }), () => h.remove());
  if (!ran && SW.back && SW.back.isConnected) SW.back.focus({ preventScroll: true });
}
/* o.pane: aperta dall'intestazione di quel pannello (che prende il fuoco) · o.hold: con Ctrl tenuto giù · o.step: di quanti passi parte */
function openSwitcher(o = {}) {
  if (SW.open) return;
  if (palOpen) closePalette(); closeMenu(); hideTip();
  if (o.pane && o.pane !== FOCUS && PANES.includes(o.pane)) focusPane(o.pane);
  SW.open = true; swOpen = true; SW.hold = !!o.hold; SW.mod = o.mod || SW.mod; SW.q = ''; SW.back = document.activeElement; syncKeys();
  const host = SW.host = document.createElement('div'); host.className = 'sw-veil';
  host.innerHTML = `<div class="sw-card" role="dialog" aria-modal="true" aria-label="File aperti" tabindex="-1"><div class="sw-in">${ic('search', 16)}<input class="sw-q" role="combobox" aria-expanded="true" aria-controls="sw-list" aria-autocomplete="list" autocomplete="off" spellcheck="false" placeholder="Filtra i file aperti" aria-label="Filtra i file aperti"><span class="sw-count"></span><button type="button" class="sw-esc" tabindex="-1" aria-label="Chiudi">Esc</button></div><div class="sw-cols"><div class="sw-list" id="sw-list" role="listbox" aria-label="File aperti, dal più recente"></div><aside class="sw-prev" aria-hidden="true"></aside></div><div class="sw-foot"></div></div>`;
  app.append(host);
  const card = $('.sw-card', host), inp = $('.sw-q', host), cur = FOCUS.active, base = BUF[0] === cur ? 0 : -1;
  SW.at = o.hold ? base + (o.step || 1) : base + 1;
  SW.at = ((SW.at % BUF.length) + BUF.length) % (BUF.length || 1);
  const head = $('.ph-doc', FOCUS.head); if (head) head.setAttribute('aria-expanded', 'true');
  swRender();
  host.addEventListener('keydown', (e) => e.stopPropagation());
  inp.addEventListener('input', () => { SW.q = inp.value; SW.at = 0; swRender(); });
  /* col puntatore la tavola smette di aspettare che si lasci Ctrl: resta lì */
  card.addEventListener('pointerdown', () => { if (SW.hold) { SW.hold = false; swPaint(); } });
  host.addEventListener('pointermove', (e) => { const r = e.target.closest('.sw-row'); if (r && Number(r.dataset.i) !== SW.at) { SW.at = Number(r.dataset.i); swPaint(); } });
  host.addEventListener('click', (e) => {
    e.stopPropagation();
    const t = e.target, r = t.closest('.sw-row');
    if (!t.closest('.sw-card') || t.closest('.sw-esc')) { closeSwitcher(); return; }
    if (t.closest('.sw-x')) { swShut(Number(r.dataset.i)); return; }
    if (r) { SW.at = Number(r.dataset.i); swPick(e.shiftKey ? 'bottom' : e.ctrlKey || e.metaKey ? 'right' : e.altKey ? 'here' : null); return; }
    if (!SW.hold) inp.focus({ preventScroll: true });
  });
  (o.hold ? card : inp).focus({ preventScroll: true });
  if (!reduced()) { fadeIn(host); spring(card, 'soft', (v) => ({ transform: `translateY(${-8 * (1 - v)}px) scale(${0.97 + 0.03 * v})`, opacity: o01(v * 1.6) })); }
}
