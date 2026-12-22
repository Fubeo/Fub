/* ——— le pillole dei file aperti nel pannello ———
   Proposta del simulatore. Nell'intestazione il numero dice quanti file sono aperti in quel pannello: un clic apre le
   loro pillole lì accanto, un altro clic le richiude. Passando su una pillola compare la «×»; la rotella sulle pillole
   passa da un file all'altro, con Ctrl fa scorrere la fila. La voce «Pillole dei file aperti» (chrome.tabs, segnata prop) dice come stanno di
   serie: chiuse ('head') o aperte in ogni pannello ('tabs'). Il clic sul numero vale per quel pannello (p.pills),
   finché la voce non cambia.

   I file aperti restano della finestra (BUF, in panes.js). Un file sta nel pannello che l'ha mostrato per ultimo: è il
   modello di Fub (PaneState.tabs, state/layout.ts), ricavato qui da due cose sole:
     TAB_ORD   l'ordine d'apertura, così le pillole non si rimescolano quando si passa da un file all'altro
     TAB_HOME  per ogni file, il pannello che l'ha mostrato per ultimo
   La tavola dei file aperti e Ctrl Tab restano della finestra, uguali a prima. */
const TAB_ORD = [], TAB_HOME = new Map();
const pillsOn = (p) => p.pills ?? root.dataset.tabs === 'tabs';
function pillsToggle(p) { p.pills = !pillsOn(p); drawHead(p); }
function tabsSync() {
  for (const id of BUF) if (!TAB_ORD.includes(id)) TAB_ORD.push(id);
  for (let i = TAB_ORD.length - 1; i >= 0; i--) if (!BUF.includes(TAB_ORD[i])) { TAB_HOME.delete(TAB_ORD[i]); TAB_ORD.splice(i, 1); }
}
const tabHome = (id) => { const h = TAB_HOME.get(id); return h && PANES.includes(h) ? h : PANES[0]; };
const tabsOf = (p) => { tabsSync(); return TAB_ORD.filter((id) => N[id] && !N[id].gone && (p.active === id || tabHome(id) === p)); };
const tabSeen = (id, p) => { if (N[id] && N[id].view !== 'empty') TAB_HOME.set(id, p); };
/* chiuso un pannello, i suoi file passano a quello che ne prende il posto */
function tabsAdopt(from, to) { for (const [id, h] of TAB_HOME) if (h === from) TAB_HOME.set(id, to); }
const tabPath = (id) => { const n = N[id], d = n.path && n.path.length ? (n.dirPage ? n.path.slice(0, -1) : n.path) : []; return [...d, n.t].join(' / '); };
/* il numero e, se sono aperte, le pillole: lo chiama drawHead a ogni ridisegno dell'intestazione */
function drawTabs(p) {
  const box = $('.ph-tabs', p.head), cnt = $('.ph-count', p.head); if (!box) return;
  const ids = tabsOf(p), on = pillsOn(p) && ids.length > 0, say = ids.length === 1 ? 'Un file aperto in questo pannello' : `${ids.length} file aperti in questo pannello`;
  cnt.textContent = String(ids.length); cnt.hidden = !ids.length; cnt.setAttribute('aria-expanded', String(on));
  cnt.dataset.tip = on ? 'Nascondi le pillole' : `${say}: mostrali`; cnt.setAttribute('aria-label', `${say}. ${on ? 'Nascondi' : 'Mostra'} le pillole`);
  p.head.toggleAttribute('data-pills', on);
  if (!on) { if (box.childElementCount) { box.replaceChildren(); delete box.dataset.key; } return; }
  const key = ids.join('|'), was = box.dataset.key === undefined ? null : box.dataset.key.split('|');
  if (box.dataset.key !== key) {
    box.innerHTML = ids.map((id) => `<div class="ph-tab" role="tab" tabindex="-1" data-tab="${id}"><span class="ph-tn"></span><button type="button" class="ph-tx" data-tab-x="${id}" tabindex="-1">${ic('close', 11)}</button></div>`).join('');
    box.dataset.key = key;
    /* all'apertura escono dal numero una dopo l'altra; poi si anima solo quella nuova */
    if (!reduced()) [...box.children].forEach((el, i) => { if (!was || !was.includes(el.dataset.tab)) tween(el, [{ opacity: 0, transform: 'translateX(-8px)' }, { opacity: 1, transform: 'none' }], 170, undefined, { delay: was ? 0 : Math.min(i, 8) * 22, fill: 'backwards' }); });
  }
  for (const el of box.children) {
    const id = el.dataset.tab, n = N[id], cur = id === p.active;
    el.setAttribute('aria-selected', String(cur)); el.tabIndex = cur ? 0 : -1; el.dataset.tip = tabPath(id);
    const tn = $('.ph-tn', el); if (tn.textContent !== n.t) tn.textContent = n.t;
    $('.ph-tx', el).setAttribute('aria-label', `Chiudi ${n.t}`);
  }
  if (!box._ro) { box._ro = new ResizeObserver(() => pillsFit(box)); box._ro.observe(box); box.addEventListener('scroll', () => pillsMore(box), { passive: true }); }
  pillsFit(box);
}
/* quando non ci stanno tutte la fila scorre, e quella del file in vista resta sempre visibile */
function pillsFit(box) {
  const cur = box.querySelector('.ph-tab[aria-selected="true"]');
  if (cur && box.scrollWidth > box.clientWidth + 1) { const b = box.getBoundingClientRect(), c = cur.getBoundingClientRect(); if (c.right > b.right) box.scrollLeft += c.right - b.right + 12; else if (c.left < b.left) box.scrollLeft -= b.left - c.left + 12; }
  pillsMore(box);
}
/* una sfumatura sul lato dove ce ne sono altre */
function pillsMore(box) { box.toggleAttribute('data-more-l', box.scrollLeft > 1); box.toggleAttribute('data-more-r', box.scrollLeft + box.clientWidth < box.scrollWidth - 1); }
function tabMenu(p, id, o) {
  const n = N[id], others = tabsOf(p).filter((x) => x !== id);
  openMenu(o.anchor || p.head, () => [{ h: n.t },
    { t: 'Chiudi', i: 'close', hint: 'tasto centrale', run: () => closeBuf(id) },
    { t: 'Chiudi gli altri di questo pannello', off: !others.length, run: () => others.forEach(closeBuf) },
    '-',
    { t: 'Apri a lato', i: 'split', run: () => openBeside(id, p) },
    ...(inTree(id) ? [{ t: 'Mostra nell\'albero', i: 'note', run: () => reveal(id) }] : []),
    '-',
    { t: 'Nascondi le pillole', d: 'Tornano con un clic sul numero', run: () => { p.pills = false; drawHead(p); } }], { ...o, label: `Azioni per ${n.t}` });
}
/* i gesti: un clic mostra il file nel pannello (Ctrl: accanto), la «×» e il tasto centrale lo chiudono;
   ← e → passano da una pillola all'altra, Canc chiude quella a fuoco */
layEl.addEventListener('click', (e) => {
  const x = e.target.closest('[data-tab-x]'), tb = e.target.closest('[data-tab]'); if (!tb) return;
  const p = paneOf(tb); if (!p) return; e.stopPropagation();
  if (x) { closeBuf(x.dataset.tabX); return; }
  if (e.ctrlKey || e.metaKey) openBeside(tb.dataset.tab, p); else show(tb.dataset.tab, { pane: p });
});
layEl.addEventListener('keydown', (e) => {
  const tb = e.target.closest?.('[data-tab]'); if (!tb || e.target !== tb) return;
  const p = paneOf(tb), all = $$('.ph-tab', tb.parentElement), i = all.indexOf(tb);
  if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { const nx = all[(i + (e.key === 'ArrowLeft' ? -1 : 1) + all.length) % all.length]; show(nx.dataset.tab, { pane: p }); const f = $(`.ph-tab[data-tab="${nx.dataset.tab}"]`, p.head); if (f) f.focus({ preventScroll: true }); }
  else if (e.key === 'Delete') closeBuf(tb.dataset.tab);
  else if (e.key === 'Enter' || e.key === ' ') show(tb.dataset.tab, { pane: p });
  else return;
  e.preventDefault(); e.stopPropagation();
});
/* la rotella: sulle pillole passa da un file all'altro (un passo per scatto, senza giro: ai due capi si ferma);
   con Ctrl, su tutta l'intestazione, fa scorrere la fila */
const PILL_WHEEL = { acc: 0, at: 0 };
layEl.addEventListener('wheel', (e) => {
  const h = e.target.closest?.('.pane-head[data-pills]'); if (!h) return;
  const box = $('.ph-tabs', h), d = Math.abs(e.deltaY) >= Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
  if (e.ctrlKey || e.metaKey) { e.preventDefault(); box.scrollLeft += d; pillsMore(box); return; }
  if (!e.target.closest('.ph-tabs')) return;
  e.preventDefault(); const W = PILL_WHEEL;
  if (e.timeStamp - W.at > 350) W.acc = 0;   /* un gesto nuovo riparte da zero */
  W.acc += d; if (Math.abs(W.acc) < 50 || e.timeStamp - W.at < 70) return;
  const p = paneOf(h), ids = tabsOf(p), i = ids.indexOf(p.active), j = clamp(i + Math.sign(W.acc), 0, ids.length - 1);
  W.acc = 0; W.at = e.timeStamp; if (j !== i) show(ids[j], { pane: p });
}, { passive: false });

/* ——— le frecce della cronologia, in alto a sinistra ———
   Sono quelle di Fub (frame/titlebar-buttons.ts: «shell.pane.back», «shell.pane.forward»): valgono per il pannello a
   fuoco, e una freccia che non porta da nessuna parte lo dice prima che la si prema. Il tasto destro mostra i passi. */
function navDraw() {
  const b = $('[data-act="back"]', $('#frame-nav')), f = $('[data-act="fwd"]', $('#frame-nav')), p = FOCUS; if (!b || !p) return;
  b.disabled = p.hi <= 0; f.disabled = p.hi >= p.hist.length - 1;
  const say = (id) => N[id] ? N[id].t : '';
  const kb = (id) => kbTip(id) ? `|${kbTip(id)}` : '';   /* la combinazione di adesso: si cambia dalle Impostazioni */
  b.dataset.tip = `${b.disabled ? 'Indietro' : `Indietro: ${say(p.hist[p.hi - 1])}`}${kb('shell.pane.back')}`; f.dataset.tip = `${f.disabled ? 'Avanti' : `Avanti: ${say(p.hist[p.hi + 1])}`}${kb('shell.pane.forward')}`;
}
$('#frame-nav').addEventListener('contextmenu', (e) => {
  e.preventDefault(); const p = FOCUS; if (!p || p.hist.length < 2) return;
  const from = Math.max(0, p.hi - 6), rows = p.hist.slice(from, p.hi + 7).map((id, k) => ({ id, i: from + k })).reverse();
  openMenu($('#frame-nav'), () => [{ h: 'I passi di questo pannello' }, ...rows.map(({ id, i }) => ({ t: N[id] ? N[id].t : id, check: i === p.hi, run: () => { if (i === p.hi || !N[id] || N[id].gone) return; p.hi = i; show(id, { pane: p, hist: true }); navDraw(); } }))], { label: 'I passi di questo pannello' });
});
