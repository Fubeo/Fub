/* ——— «Cita nella nota»: un punto preciso di un file, citato in una nota ———
   Proposta del simulatore. Di vero, in Fub (gli estratti, E25 e T49, `editors/text/profiles/markdown/live-cards.ts`):
   «Estrai» sulla scheda di un foglio dentro la nota scrive sotto `![[Conti.xlsx#Budget!B2:C4]]`, una finestra viva sulle
   celle; il passo di un PDF si scrive come in Obsidian (`#page=2&selection=4,0,4,163`) e si mostra come collegamento
   «nome · p. 2» che apre il PDF a quella pagina, perché il testo del passo aspetta il motore dei PDF; sulla lavagna gli
   estratti sono `fub:parts` (ADR 0242). Nuovo qui è il gesto dall'editor del file verso una nota, per quattro tipi:
   si sceglie, «Cita nella nota», e nella nota arriva un blocco citazione vero dell'editor, col collegamento che riapre
   il file su quel punto.
   Il punto si scrive dopo il «#» del collegamento, nella forma che quel tipo di file conosce già:
     PDF   Prova lunga.pdf#page=3&selection=12,4,15,20    voce e carattere d'inizio e di fine (come i link alle selezioni di Obsidian)
     XLSX  Conti.xlsx#Entrate!B2:D5                        il riferimento delle formule
     DOCX  Lettera di prestito.docx#Le opere               il titolo della sezione; il passo è il testo citato
     SVG   Pianta della sala.svg#teca-lettere              l'id dell'elemento, o #svgView(viewBox(x,y,l,a)) per una zona
   Un intervallo di celle e un disegno restano nella nota come figura viva: cambiano quando cambia il file. */
const CITE = { seq: 0, last: null, by: new Map(), raf: 0 };
const citeCan = (id) => isNote(id) && !isDirPage(id);
const citeIco = (id) => N[id].ico || 'file';
const citeRef = (c) => N[c.file].t + (c.sub ? `#${c.sub}` : '');
const citeLiveSeen = () => PANES.some((p) => p.active === LIVE_ID && (p.kind === 'live' || p.kind === 'mirror') && !p.view);
const citeStaticPanes = (id) => PANES.filter((p) => p.active === id && p.kind === 'static' && !p.view);

/* dove va: la nota che si vede in un altro pannello (la più recente); se no quella dell'ultima citazione; se no la nota viva */
function citeTarget(from) {
  const q = PANES.filter((p) => p !== from && !p.view && ['live', 'static', 'mirror'].includes(p.kind) && citeCan(p.active)).sort((a, b) => b.stamp - a.stamp)[0];
  return q ? q.active : CITE.last && citeCan(CITE.last) ? CITE.last : LIVE_ID;
}
/* le note da proporre quando si sceglie dove citare: l'ultima usata, poi le cronologie dei pannelli, poi la nota viva */
const citeRecent = () => [...new Set([CITE.last, ...[...PANES].sort((a, b) => b.stamp - a.stamp).flatMap((p) => [...p.hist].reverse()), LIVE_ID])].filter((id) => id && citeCan(id));

/* le due voci che ogni editor mette nel suo menu. `make` dà la citazione (anche più tardi: il testo del PDF arriva dal motore) */
function citeItems(make, from, what) {
  const to = citeTarget(from);
  return [
    { t: 'Cita nella nota', i: 'cite', d: what ? `${what} · in «${N[to].t}»` : N[to].t, run: () => citeRun(make, to, from) },
    { t: 'Cita in un\'altra nota…', run: () => openPalette('', { pick: { from, run: (id) => citeRun(make, id, from) } }) },
  ];
}
async function citeRun(make, to, from) {
  const c = await make(); if (!c || !N[to]) return;
  c.id = `cite${++CITE.seq}`; c.note = to; CITE.by.set(c.id, c); CITE.last = to;
  const seen = to === LIVE_ID ? citeLiveSeen() : citeStaticPanes(to).length > 0;
  const undo = to === LIVE_ID ? citeLive(c, seen) : citeStatic(c);
  toast(`Citato in «${esc(N[to].t)}».`, { action: 'Annulla', run: undo, more: seen ? [] : [['Apri a lato', () => { openBeside(to, from && from.el.isConnected ? from : FOCUS); requestAnimationFrame(() => citeFlash(citeFind(c))); }]] });
}

/* ——— il blocco: una citazione dell'editor (data-t="quote", così il suo Markdown è «> …»), più la figura viva se c'è ——— */
function citeBlock(c, o = {}) {
  const ed = o.live ? ` contenteditable="${win.dataset.mode === 'scrittura'}" data-ph="Una citazione"` : '';
  const fig = citeFig(c), link = `<a class="lnk fcite-src" data-note="${esc(citeRef(c))}"><span class="li">${ic(citeIco(c.file), 14)}</span>${esc(c.label)}</a>`;
  return `<div class="blk fcite" data-t="quote" data-id="${c.id}"${c.one ? ' data-one' : ''}${o.got ? ' data-got' : ''}>${fig ? `<figure class="fcite-fig" data-cite="${c.id}">${fig}</figure>` : ''}<div class="bc"${ed}>${c.text ? `${esc(c.text)} ` : ''}${link}</div></div>`;
}
const citeHasFig = (c) => (c.kind === 'xlsx' && !c.one) || c.kind === 'svg';
const citeFig = (c) => (!citeHasFig(c) ? '' : c.kind === 'xlsx' ? citeXlTable(c) : citeSvgFig(c));
/* il Markdown della pagina ferma: la stessa forma che l'editor scrive per la nota viva */
const citeMd = (c) => (citeHasFig(c) ? `<span class="l">![[${esc(citeRef(c))}]]</span>` : `&gt; ${c.text ? `${esc(c.text)} ` : ''}<span class="l">[[${esc(citeRef(c))}|${esc(c.label)}]]</span>`);
function citeFind(c) {
  if (c.note === LIVE_ID) return $(`#blocks > .blk[data-id="${c.id}"]`, win);
  for (const p of citeStaticPanes(c.note)) { const b = $(`.blk[data-id="${c.id}"]`, p.scroll); if (b) return b; }
  return null;
}
function citeFlash(b) {
  if (!b) return; b.scrollIntoView({ block: 'center' });
  b.classList.add('fub-flash'); setTimeout(() => b.classList.remove('fub-flash'), 1200);
}
/* nella nota viva: il blocco entra nel foglio dell'editor dopo quello in cui si scrive (o in fondo); l'evento «input» è quello
   che l'editor ascolta per sé (salvataggio, margine, parole), e la cornice ne fa una versione come per ogni battuta */
function citeLive(c, seen) {
  const box = $('#blocks', win); if (!box) return () => {};
  const t = document.createElement('div'); t.innerHTML = citeBlock(c, { live: true }); const b = t.firstElementChild, cur = $(':scope > .blk.cur', box);
  if (cur) cur.after(b); else box.append(b);
  const say = (n) => { const bc = n && $(':scope > .bc', n); if (bc) bc.dispatchEvent(new InputEvent('input', { bubbles: true })); };
  say(b); if (seen) citeFlash(b);
  return () => { if (!b.isConnected) return; const near = b.previousElementSibling || b.nextElementSibling; b.remove(); say(near); };
}
/* in una nota ferma: arriva in fondo, come i blocchi lasciati da un'altra nota; se è aperta, sotto gli occhi */
function citeStatic(c) {
  const n = N[c.note], e = { t: 'cite', cite: c }; n.extra = n.extra || []; n.extra.push(e);
  for (const q of citeStaticPanes(c.note)) { staticBack(q); citeFlash($(`.blk[data-id="${c.id}"]`, q.scroll)); q.bar.ask(); }
  return () => { n.extra = (n.extra || []).filter((x) => x !== e); for (const q of citeStaticPanes(c.note)) { const top = q.scroll.scrollTop; staticBack(q); q.scroll.scrollTop = top; } };
}
function citeCopy(text) {
  const t = String(text || '').trim(); if (!t) return;
  try { navigator.clipboard.writeText(t).then(() => toast('Copiato.'), () => toast('Non riesco a copiare da qui: usa Ctrl C.')); } catch (e) { toast('Non riesco a copiare da qui: usa Ctrl C.'); }
}

/* ——— il ritorno: il collegamento riapre il file e ci mostra il punto ———
   Clic: nel pannello della nota, come ogni collegamento; Ctrl clic: a lato. Se il file è già in un pannello, si va lì. */
document.addEventListener('click', (e) => {
  const a = e.target.closest && e.target.closest('a.fcite-src'); if (!a) return;
  e.preventDefault(); e.stopPropagation();
  const b = a.closest('.blk'), c = b && CITE.by.get(b.dataset.id), raw = a.dataset.note || '', k = raw.indexOf('#');
  const title = k < 0 ? raw : raw.slice(0, k), id = c && N[c.file] && !N[c.file].gone ? c.file : fromEditor(title);
  if (!id) { toast(`«${esc(title)}» non c'è più nel vault.`); return; }
  citeOpen(id, k < 0 ? '' : raw.slice(k + 1), { side: e.ctrlKey || e.metaKey, from: PANES.find((p) => p.el.contains(a)) || FOCUS, text: c ? c.text : '' });
}, true);
function citeOpen(id, sub, o = {}) {
  const at = visIn(id);
  if (at) { if (at !== FOCUS) focusPane(at); } else if (o.side) openBeside(id, o.from); else show(id, { pane: o.from });
  const p = visIn(id); if (!p || !sub) return;
  const go = isPdf(id) ? () => citePdfGo(p, id, sub) : N[id].view === 'xlsx' ? () => citeXlGo(id, sub) : N[id].view === 'docx' ? () => citeDxGo(id, sub, o.text) : isSvg(id) ? () => citeSvgGo(p, id, sub) : null;
  if (go) requestAnimationFrame(go);
}
/* aspetta che la vista sia pronta (al più un paio di secondi), poi fa */
function citeWait(ok, fn, n = 120) { if (ok()) fn(); else if (n > 0) requestAnimationFrame(() => citeWait(ok, fn, n - 1)); }
/* il segno del punto resta finché non si tocca il file */
function citeClearOn(v, el, fn) {
  if (v.citeOff) v.citeOff();
  const f = () => { el.removeEventListener('pointerdown', f, true); v.citeOff = null; fn(); };
  v.citeOff = () => { el.removeEventListener('pointerdown', f, true); v.citeOff = null; };
  setTimeout(() => { if (v.citeOff) el.addEventListener('pointerdown', f, true); }, 0);
}

/* ——— PDF: il testo scelto sulla pagina ———
   Gli span dello strato di testo nascono solo per le voci non vuote del motore: j (span) → k (voce) si rifà sull'indice. */
function citePdfMenu(v, e) {
  const s = getSelection(); if (!s.rangeCount || s.isCollapsed) return;
  const rg = s.getRangeAt(0), r = [...v.pages.values()].filter((q) => q.txt && rg.intersectsNode(q.txt)).sort((a, b) => a.i - b.i)[0]; if (!r) return;
  const spans = $$(':scope > span', r.txt), on = spans.map((x, j) => (rg.intersectsNode(x) ? j : -1)).filter((j) => j >= 0); if (!on.length) return;
  const len = (j) => spans[j].textContent.length, off = (x, node, k, end) => (x.contains(node) ? (node.nodeType === 3 ? k : k > 0 ? x.textContent.length : 0) : end ? x.textContent.length : 0);
  let j0 = on[0], j1 = on[on.length - 1], o0 = off(spans[j0], rg.startContainer, rg.startOffset, false), o1 = off(spans[j1], rg.endContainer, rg.endOffset, true);
  if (o0 >= len(j0) && j0 < j1) { j0++; o0 = 0; }
  if (o1 <= 0 && j1 > j0) { j1--; o1 = len(j1); }
  if (j0 === j1 && o1 <= o0) return;
  e.preventDefault();
  const id = v.id, i = r.i, plain = s.toString();
  const make = async () => {
    const x = await pdfIndex(v.d, i), ne = []; x.items.forEach((it, k) => { if (it.s) ne.push(k); });
    const k0 = ne[j0], k1 = ne[j1]; if (k0 === undefined || k1 === undefined) return null;
    let t = ''; for (let k = k0; k <= k1; k++) { const it = x.items[k]; t += it.s.slice(k === k0 ? o0 : 0, k === k1 ? o1 : undefined); if (it.eol && k < k1) t += ' '; }
    return { kind: 'pdf', file: id, sub: `page=${i + 1}&selection=${k0},${o0},${k1},${o1}`, label: `${N[id].t} · p. ${i + 1}`, text: t.replace(/\s+/g, ' ').trim() };
  };
  openMenu(null, () => [...citeItems(make, v.p), '-', { t: 'Copia', hint: 'Ctrl C', run: () => citeCopy(plain) }], { at: { x: e.clientX, y: e.clientY }, label: 'Testo scelto' });
}
function citePdfGo(p, id, sub) {
  const m = /^page=(\d+)(?:&selection=(\d+),(\d+),(\d+),(\d+))?/.exec(sub);
  citeWait(() => p.pdf && p.pdf.id === id && p.pdf.laid && p.pdf.d.state === 'ready', async () => {
    const v = p.pdf, i = m ? clamp(Number(m[1]) - 1, 0, v.d.n - 1) : 0; let rects = [];
    if (m && m[2] !== undefined) { const x = await pdfIndex(v.d, i), [k0, o0, k1, o1] = m.slice(2).map(Number); if (x.items[k0] && x.items[k1]) rects = pdvSpanRects(x, x.st[k0] + o0, x.st[k1] + o1); }
    v.cite = rects.length ? { i, rects } : null; pdvMarksAll(v); pdvGo(v, i, rects.length ? rects[0][1] : 0);
    if (v.cite) citeClearOn(v, v.scroll, () => { v.cite = null; pdvMarksAll(v); });
  });
}

/* ——— DOCX: il testo scelto nel modello; il punto è il titolo della sezione, il passo si ritrova dal testo ———
   (v31: la pagina è dipinta, la scelta è `d.sel` del modello; le cancellazioni proposte e gli oggetti non sono testo) */
const citeDxLvl = (d, par) => (par && par.k === 'p' ? dxParSet(d, par).lvl || 0 : 0);
function citeDocxCap(d) {
  const [a, f] = dxRange(d), raw = dxSlice(d, a, f).map(dxPText).join(' ').replace(/￼/g, '');
  let head = '';
  if (a.s === 'body') for (let i = a.p; i >= 0; i--) { const par = d.S.body[i], lv = citeDxLvl(d, par); if (lv && lv <= 3) { head = dxPText(par).replace(/￼/g, '').replace(/\s+/g, ' ').trim(); break; } }
  return { kind: 'docx', file: d.id, sub: head, label: head ? `${N[d.id].t} · ${head}` : N[d.id].t, text: raw.replace(/\s+/g, ' ').trim(), plain: dxSlice(d, a, f).map(dxPText).join('\n').replace(/￼/g, '') };
}
const citeDxHas = (d) => { const [a, f] = dxRange(d); return !dxSameP(a, f) && !!dxSlice(d, a, f).map(dxPText).join('').replace(/￼/g, '').trim(); };
function citeDocxMenu(d, e) {
  if (!citeDxHas(d)) return;
  e.preventDefault(); const c = citeDocxCap(d);
  openMenu(null, () => [...citeItems(async () => ({ ...c }), d.p), '-', { t: 'Copia', hint: 'Ctrl C', run: () => citeCopy(c.plain) }], { at: { x: e.clientX, y: e.clientY }, label: 'Testo scelto' });
}
/* dalla barretta del formato rapido: dritto nella nota proposta */
function citeFromDocx(d) { if (!citeDxHas(d)) return; const c = citeDocxCap(d); citeRun(async () => c, citeTarget(d.p), d.p); }
/* il testo di una sezione, con gli spazi ridotti a uno, e per ogni carattere il suo punto nel modello: per selezionare il
   passo ritrovato */
function citeDxText(d, ps) {
  const map = []; let flat = '', sp = true;
  for (const p of ps) {
    if (!sp && map.length) { flat += ' '; map.push(map[map.length - 1]); sp = true; }
    const par = d.S.body[p]; let o = 0;
    for (const r of par.runs) {
      const skip = r.a || (r.rev && r.rev.k === 'del');
      if (!skip) for (let i = 0; i < r.t.length; i++) { const ch = /\s/.test(r.t[i]) ? ' ' : r.t[i]; if (ch === ' ' && sp) continue; sp = ch === ' '; flat += ch; map.push({ s: 'body', p, o: o + i }); }
      o += r.t.length;
    }
  }
  return { flat, map };
}
function citeDxGo(id, sub, text) {
  citeWait(() => DX[id] && DX[id].on && DX[id].el.isConnected && DX[id].L, () => {
    const d = DX[id], body = d.S.body, hp = body.findIndex((par) => { const lv = citeDxLvl(d, par); return lv && lv <= 3 && dxPText(par).replace(/￼/g, '').replace(/\s+/g, ' ').trim() === sub; });
    if (hp < 0) { toast(`La sezione «${esc(sub)}» non c'è più in «${esc(N[id].t)}».`); return; }
    const lv = citeDxLvl(d, body[hp]), sec = [];
    for (let p = hp + 1; p < body.length; p++) { const l = citeDxLvl(d, body[p]); if (l && l <= lv) break; if (body[p].k === 'p') sec.push(p); }
    const head = d.L.heads.find((h) => h.p === hp), { flat, map } = citeDxText(d, sec), want = String(text || '').trim();
    let k = want ? flat.indexOf(want) : -1, n = want.length;
    if (k < 0 && want.length > 40) { n = 40; k = flat.indexOf(want.slice(0, n)); }
    if (k < 0) { dxGo(d, head); if (want) toast('Il passo citato è cambiato: ti porto alla sua sezione.'); return; }
    const A = map[k], B = map[k + n - 1];
    dxSetSel(d, A, { ...B, o: B.o + 1 }); dxFocus(d);
  });
}

/* ——— XLSX: le celle scelte; un intervallo resta nella nota come tabella viva ——— */
function citeXlMake(x) {
  const sh = xlSh(x), u = xlUsed(sh); let a = xlNorm(x.sel);
  if (x.sel.whole) a = { r1: a.r1, c1: a.c1, r2: Math.min(a.r2, u.r2), c2: Math.min(a.c2, u.c2) };   /* righe o colonne intere: fin dove c'è qualcosa */
  const ref = xlRangeName(a), one = a.r1 === a.r2 && a.c1 === a.c2, si = x.wb.active, cell = one && sh.cells[xlK(a.r1, a.c1)];
  const val = cell ? xlShown({ wb: x.wb, showF: false }, si, a.r1, a.c1, cell)[0] : '';
  return async () => ({ kind: 'xlsx', file: x.id, sheet: sh.name, a, one, sub: `${xlQ(sh.name)}!${ref}`, label: `${N[x.id].t} · ${sh.name}!${ref}`, text: one ? String(val) : '' });
}
function citeXlTable(c) {
  const x = XL[c.file], si = x ? x.wb.sheets.findIndex((s) => s.name === c.sheet) : -1;
  if (si < 0) return `<p class="fcite-more">Il foglio «${esc(c.sheet)}» non c'è più.</p>`;
  const sh = x.wb.sheets[si], a = c.a, fake = { wb: x.wb, showF: false }, R = Math.min(a.r2, a.r1 + 11), C = Math.min(a.c2, a.c1 + 7); let rows = '';
  for (let r = a.r1; r <= R; r++) {
    let tds = '';
    for (let cc = a.c1; cc <= C; cc++) {
      const cell = sh.cells[xlK(r, cc)], s = (cell && cell.s) || {}, tb = xlTableAt(sh, r, cc), head = tb && tb.head && r === tb.r1, [t, nat] = cell ? xlShown(fake, si, r, cc, cell) : ['', 'left'];
      tds += `<td style="text-align:${s.al || nat}${s.b || head ? ';font-weight:600' : ''}${head ? `;background:color-mix(in srgb, ${XL_TSTYLES[tb.st][1]} 16%, transparent)` : ''}">${s.chk ? (t === 'VERO' ? '☑' : '☐') : esc(t)}</td>`;
    }
    rows += `<tr>${tds}</tr>`;
  }
  const more = [a.r2 > R && `${a.r2 - R} righe`, a.c2 > C && `${a.c2 - C} colonne`].filter(Boolean).join(' e ');
  return `<div class="fcite-tab"><table>${rows}</table></div>${more ? `<p class="fcite-more">e altre ${more}, nel foglio</p>` : ''}`;
}
/* il foglio è cambiato: le sue tabelle citate si rifanno (nella nota viva anche se nessun pannello la mostra) */
const citeFigs = () => [...new Set([...$$('.fcite-fig[data-cite]'), ...$$('.fcite-fig[data-cite]', win)])];
function citeSheetChanged(x) {
  if (!CITE.by.size) return;
  for (const f of citeFigs()) { const c = CITE.by.get(f.dataset.cite); if (c && c.kind === 'xlsx' && c.file === x.id) { const h = citeXlTable(c); if (f._h !== h) { f.innerHTML = h; f._h = h; } } }
}
function citeA1(ref) {
  const m = /^\$?([A-Z]+)\$?(\d+)(?::\$?([A-Z]+)\$?(\d+))?$/i.exec(ref); if (!m) return null;
  const c1 = xlColIx(m[1]), r1 = Number(m[2]) - 1, c2 = m[3] ? xlColIx(m[3]) : c1, r2 = m[3] ? Number(m[4]) - 1 : r1;
  return { r1: Math.min(r1, r2), c1: Math.min(c1, c2), r2: Math.max(r1, r2), c2: Math.max(c1, c2) };
}
function citeXlGo(id, sub) {
  citeWait(() => XL[id] && XL[id].on && XL[id].W, () => {
    const x = XL[id], k = sub.lastIndexOf('!'), name = k < 0 ? '' : sub.slice(0, k).replace(/^'(.*)'$/, '$1'), a = citeA1(k < 0 ? sub : sub.slice(k + 1));
    const si = name ? x.wb.sheets.findIndex((s) => s.name === name) : x.wb.active;
    if (si < 0) { toast(`Il foglio «${esc(name)}» non c'è più in «${esc(N[id].t)}».`); return; }
    if (!a) return;
    if (si !== x.wb.active) xlSheetGo(x, si, false);
    xlSelectRange(x, a); xlFocus(x);
  });
}

/* ——— SVG: un elemento (per id), più elementi o la zona in vista (per svgView) ——— */
function citeSvgFind(d, eid) {
  const walk = (n) => { for (const k of svgEls(n)) { if (svgA(k, 'id') === eid) return k; const r = walk(k); if (r) return r; } return null; };
  const n = d.good && walk(d.good.svg); return n ? svgPath(n) : null;
}
/* la parte del disegno che si vede, nelle unità del disegno */
function citeSvgSeen(v) {
  const x0 = Math.max(v.vb[0], v.vb[0] - v.ox / v.z), y0 = Math.max(v.vb[1], v.vb[1] - v.oy / v.z);
  const x1 = Math.min(v.vb[0] + v.vb[2], v.vb[0] + (v.cw - v.ox) / v.z), y1 = Math.min(v.vb[1] + v.vb[3], v.vb[1] + (v.ch - v.oy) / v.z);
  return x1 > x0 && y1 > y0 ? [x0, y0, x1 - x0, y1 - y0] : v.vb.slice();
}
const citeRound = (b) => b.map((n) => Math.round(n));
/* si fotografa subito (la scelta e la camera possono cambiare prima del clic); l'id mancante si scrive solo se si cita davvero */
function citeSvgMake(v, paths) {
  const d = v.d, id = v.id;
  if (paths && paths.length === 1) {
    const path = paths[0].slice(), n = svgAt(d, path), g = svvGeom(v, path); if (!n) return async () => null;
    const name = svgName(n), had = svgA(n, 'id');
    return async () => {
      let eid = had;
      if (!eid) {
        const m = svgAt(d, path); if (!m) return null; eid = svgFreeId(d, citeIdBase(m));
        svkCommit(v, 'Id per la citazione', () => { svgSplice(d, [svgAttrEdit(d, m, 'id', eid)]); return v.sel; });
      }
      return { kind: 'svg', file: id, sub: eid, label: `${N[id].t} · ${name}`, text: '', box: g ? g.box.slice() : null };
    };
  }
  const gs = paths && paths.length ? paths.map((p) => svvGeom(v, p)).filter(Boolean) : [], box = citeRound(gs.length ? svvUnion(gs.map((g) => g.box)) : citeSvgSeen(v));
  return async () => ({ kind: 'svg', file: id, sub: `svgView(viewBox(${box.join(',')}))`, label: `${N[id].t} · ${gs.length ? `${gs.length} oggetti` : 'la zona in vista'}`, text: '', box, zone: !gs.length });
}
/* l'id nuovo dice che cosa è: le parole del testo, o il nome del tipo («rettangolo», «gruppo»), mai il nome del tag */
const citeSlug = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+/, '').slice(0, 24).replace(/-+$/, '');
function citeIdBase(m) {
  const k = citeSlug(m.tag === 'text' ? svgText(m) : (SVG_KIND[m.tag] || [m.tag])[0]) || 'elemento';
  return /^[a-z]/.test(k) ? k : `n-${k}`;
}
/* la figura: la zona citata così com'è; un elemento invece con un po' del disegno intorno (almeno un terzo del foglio)
   e il suo contorno, come quando il collegamento riapre il disegno */
function citeSvgFig(c) {
  const d = svgDoc(c.file); if (!d.good) return '';
  const { svg, ctx } = svgMakeEl(d.good, `fc-${c.id}`), vb = ctx.vb, b = c.box || vb, mark = c.box && !c.zone;
  let crop = b;
  if (mark) {
    const pad = Math.max(b[2], b[3]) * 0.12 + 4 * ctx.u, w = Math.max(b[2] + 2 * pad, vb[2] / 3), h = Math.max(b[3] + 2 * pad, vb[3] / 3);
    const fit = (lo, len, a, alen) => (len >= alen ? a + (alen - len) / 2 : clamp(lo, a, a + alen - len));
    crop = [fit(b[0] + b[2] / 2 - w / 2, w, vb[0], vb[2]), fit(b[1] + b[3] / 2 - h / 2, h, vb[1], vb[3]), w, h];
  }
  const r2 = (n) => Math.round(n * 100) / 100, vbs = crop.map(r2).join(' ');
  svg.setAttribute('viewBox', vbs); svg.setAttribute('class', 'fcite-svgd'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  const hl = mark ? `<svg class="fcite-hl" viewBox="${vbs}" aria-hidden="true" focusable="false"><rect x="${r2(b[0])}" y="${r2(b[1])}" width="${r2(b[2])}" height="${r2(b[3])}" rx="${r2(2 * ctx.u)}"/></svg>` : '';
  return `<div class="fcite-svg"${svgPaperAttr()}>${svg.outerHTML}${hl}</div>`;
}
/* il disegno è cambiato: le citazioni di un elemento ne riprendono la misura da una vista viva, poi le figure si rifanno */
function citeSvgChanged(d) {
  if (!CITE.by.size || CITE.raf) return;
  CITE.raf = requestAnimationFrame(() => {
    CITE.raf = 0; const v = [...svvLive].find((x) => x.d === d && x.ctx);
    for (const f of citeFigs()) {
      const c = CITE.by.get(f.dataset.cite); if (!c || c.kind !== 'svg' || c.file !== d.id) continue;
      if (v && !/^svgView\(/.test(c.sub)) { const path = citeSvgFind(d, c.sub), g = path && svvGeom(v, path); if (g) c.box = g.box.slice(); }
      const h = citeSvgFig(c); if (f._h !== h) { f.innerHTML = h; f._h = h; }
    }
  });
}
function citeSvgGo(p, id, sub) {
  citeWait(() => p.svg && p.svg.id === id && p.svg.ctx && p.svg.cw, () => {
    const v = p.svg, m = /^svgView\(viewBox\(([^)]*)\)\)$/.exec(sub); let box, path = null, g = null;
    if (m) { box = svgNums(m[1]); if (box.length !== 4) return; }
    else { path = citeSvgFind(v.d, sub); g = path && svvGeom(v, path); if (!g) { toast(`«${esc(sub)}» non c'è più nel disegno.`); return; } box = g.box; }
    if (path && v.mode === 'modifica') { svvSelect(v, [path]); svvFrameSel(v); return; }
    v.cite = [g ? g.pts : [[box[0], box[1]], [box[0] + box[2], box[1]], [box[0] + box[2], box[1] + box[3]], [box[0], box[1] + box[3]]]];
    const pad = Math.max(box[2], box[3]) * 0.08 + 4 / v.z, cam = svvFrame(v, [box[0] - pad, box[1] - pad, box[2] + 2 * pad, box[3] + 2 * pad], 4 * v.u);
    v.zm = 'free'; svvCam(v, cam.z, cam.ox, cam.oy, true); svvOverlay(v);
    citeClearOn(v, v.stage, () => { v.cite = null; svvOverlay(v); });
  });
}
