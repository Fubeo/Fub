/* ——— i workspace salvati ———
   È la funzione F22 di Fub (state/workspaces.ts, state/workspaces-ui.ts), coi suoi testi: si salva con un nome la
   disposizione dei pannelli (la forma dell'albero, i file di ciascuno, quello in vista, la modalità) e la si ricarica.
   In Fub sta in un pannello della barra sinistra; qui sta nel lanciatore (Ctrl O), nell'ambito «|» (proposta del
   simulatore: è il tasto di Ctrl \, che divide). Ogni workspace porta la sua mappa dei pannelli, la stessa del cambio
   file. Caricare usa il palco dei pannelli: chi resta si sposta e si ridimensiona con la molla, chi nasce compare, chi
   se ne va lascia la sagoma. I file che non fanno parte del workspace si chiudono, come in Fub; «Annulla» rimette
   la disposizione di prima (proposta). I nomi possono ripetersi, gli id no (come in Fub). Niente resta: vive in memoria.

   Un workspace: { id, name, tree, focus, at, paths }
     tree   l'albero di panes.js; nelle foglie, al posto del pannello, { files, active, mode }
     focus  quale foglia aveva il fuoco, nell'ordine di layRects
     at     [giorno, ora] dell'ultimo salvataggio
     paths  il percorso dei file quando sono stati salvati: se uno manca, lo si nomina così (come missingDocs) */
const WS = [];
let WS_CUR = null, wsSeq = 0, wsBye = null;   /* wsBye: toglie l'avviso dell'ultimo caricamento, il cui «Annulla» non vale più dopo un altro */
const WS_EXT = { MD: '.md', PDF: '.pdf', SVG: '.svg', DOCX: '.docx', XLSX: '.xlsx', EX: '.excalidraw.md', BASE: '.base' };
const wsOk = (id) => !!(N[id] && !N[id].gone);
const wsPath = (id) => {
  const n = N[id], f = fmtOf(id); if (!f) return n.t;
  const d = n.path && n.path.length ? (n.dirPage ? n.path.slice(0, -1) : n.path) : [], ext = WS_EXT[f];
  return [...d, n.t.toLowerCase().endsWith(ext) ? n.t : n.t + ext].join('/');
};
const wsLeaves = (tree) => layRects(tree).map((r) => r.p);
/* «{panes} riquadri · {tabs} schede»: il testo di Fub, col singolare (il catalogo di Fub ha solo il plurale) */
const wsSum = (tree) => { const l = wsLeaves(tree), n = l.length, t = l.reduce((a, s) => a + s.files.length, 0); return `${n} ${n === 1 ? 'riquadro' : 'riquadri'} · ${t} ${t === 1 ? 'scheda' : 'schede'}`; };
const wsMiss = (w) => { const out = []; for (const s of wsLeaves(w.tree)) for (const id of s.files) if (!wsOk(id)) { const nm = (w.paths || {})[id] || id; if (!out.includes(nm)) out.push(nm); } return out; };
const wsNow = () => { const d = new Date(); return [TODAY, `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`]; };
const wsWhen = ([iso, hm]) => { const n = dayDiff(iso, TODAY), d = dateOf(iso); return n === 0 ? `oggi alle ${hm}` : n === -1 ? `ieri alle ${hm}` : `il ${d.getDate()} ${MESI[d.getMonth()]}`; };
const wsFind = (id) => WS.find((w) => w.id === id) || null;

/* la disposizione di adesso, nella forma di un workspace */
function wsCapture() {
  const paths = {};
  const copy = (n) => {
    if (n.k !== 'leaf') return { k: 'split', dir: n.dir, kids: n.kids.map(copy), sizes: n.sizes.slice() };
    const p = n.p, files = tabsOf(p).filter((id) => N[id].view !== 'empty'), active = N[p.active] && N[p.active].view !== 'empty' ? p.active : null;
    files.forEach((id) => { paths[id] = wsPath(id); });
    return { k: 'leaf', p: { files, active, mode: modesOf(p) && p.kind !== 'mirror' && !p.view ? modeOf(p) : null } };
  };
  return { tree: copy(LAY), focus: Math.max(0, layRects().findIndex((r) => r.p === FOCUS)), paths };
}

/* la mappa minuscola del workspace (paneMap su un albero salvato): acceso il pannello che aveva il fuoco */
const wsMap = (w, W = 16, H = 12) => { const f = wsLeaves(w.tree)[w.focus || 0]; return paneMap((s) => s === f, W, H, w.tree); };

/* ——— caricare ———
   I pannelli che già mostrano il file giusto restano dove sono, senza rimontare niente; gli altri prendono le foglie
   che restano, nell'ordine in cui stanno; quelli in più si chiudono, quelli che mancano nascono. */
function wsApply(w, o = {}) {
  const prior = o.quiet ? null : { ...wsCapture(), cur: WS_CUR };
  const miss = wsMiss(w);
  const leaves = wsLeaves(w.tree).map((s) => { const files = s.files.filter(wsOk); return { files, active: wsOk(s.active) ? s.active : files[0] || 'vuoto', mode: s.mode }; });
  const pool = layRects().map((r) => r.p), map = leaves.map(() => null);
  leaves.forEach((l, i) => { const q = pool.find((p) => p.active === l.active && p.kind !== 'mirror') || pool.find((p) => p.active === l.active); if (q) { map[i] = q; pool.splice(pool.indexOf(q), 1); } });
  const born = [];
  leaves.forEach((l, i) => { if (!map[i]) map[i] = pool.length ? pool.shift() : (born.push(makePane()), born[born.length - 1]); });
  const drop = pool, a = layEl.getBoundingClientRect(), ghosts = reduced() ? [] : drop.map((p) => p.el.getBoundingClientRect());
  const keep = new Set(leaves.flatMap((l) => [...l.files, l.active]));
  stage(() => {
    /* chi cambia file prima si svuota: così il grafo, le impostazioni e l'editor vivo lasciano il posto senza contese */
    for (const q of [...map.filter((q, i) => q.active && q.active !== leaves[i].active), ...drop]) show('vuoto', { pane: q, bg: true, still: true });
    for (const q of drop) { for (const n of [win, graphRoot, settingsRoot]) if (n && q.el.contains(n)) park.append(n); pdfDrop(q); imgDrop(q); svgDrop(q); exDrop(q); cvDrop(q); q.el.remove(); PANES.splice(PANES.indexOf(q), 1); }
    PANES.push(...born); PANES.sort((x, y) => map.indexOf(x) - map.indexOf(y));
    let k = 0; const build = (n) => n.k === 'leaf' ? { k: 'leaf', p: map[k++] } : { k: 'split', dir: n.dir, kids: n.kids.map(build), sizes: n.sizes.slice() };
    LAY = build(w.tree); rebuild();
    const F = map[clamp(w.focus || 0, 0, map.length - 1)];
    FOCUS = F; F.stamp = ++focusSeq; PANES.forEach((q) => q.el.toggleAttribute('data-focus', q === F));
    /* i file del workspace entrano fra gli aperti, nell'ordine salvato, ciascuno a casa del suo pannello */
    leaves.forEach((l, i) => { for (const id of l.files) { if (!BUF.includes(id)) BUF.push(id); const j = TAB_ORD.indexOf(id); if (j >= 0) TAB_ORD.splice(j, 1); TAB_ORD.push(id); TAB_HOME.set(id, map[i]); } });
    leaves.forEach((l, i) => show(l.active, { pane: map[i], bg: true, still: true, force: true }));
    if (!PANES.some((x) => x.el.contains(win))) { const q = PANES.find((x) => x.active === LIVE_ID && !x.view); if (q) { q.kind = null; swapSheet(q, LIVE_ID, false); caption(q, false); drawMode(q); } }
    leaves.forEach((l, i) => { const q = map[i], ms = modesOf(q); if (l.mode && ms && q.kind !== 'mirror' && !q.view && ms.some((m) => m[0] === l.mode) && modeOf(q) !== l.mode) setMode(q, l.mode); });
    /* i file che non ne fanno parte si chiudono (in Fub: le schede escluse, senza perdere modifiche) */
    for (const id of [...BUF]) if (!keep.has(id)) { BUF.splice(BUF.indexOf(id), 1); for (const q of PANES) { if (isPdf(id)) pdfDrop(q, id); else if (isImg(id)) imgDrop(q, id); else if (isSvg(id)) svgDrop(q, id); else if (isCanvas(id)) cvDrop(q, id); else exDrop(q, id); } }
    bufTouch(F.active);
  });
  if (!reduced()) {
    born.forEach((p) => { p.el.style.zIndex = '1'; done(spring(p.el, 'wide', (v) => ({ opacity: o01(v * 1.8), transform: `scale(${(0.97 + 0.03 * v).toFixed(4)})` })), () => { p.el.style.zIndex = ''; }); });
    ghosts.forEach((r) => { const g = document.createElement('i'); g.className = 'pane-ghost'; g.style.cssText = `left:${r.left - a.left}px;top:${r.top - a.top + LINE}px;width:${r.width}px;height:${r.height - LINE}px`; layEl.prepend(g); done(tween(g, [{ opacity: 1, transform: 'scale(1)' }, { opacity: 0, transform: 'scale(0.97)' }], 220, undefined, { fill: 'forwards' }), () => g.remove()); });
  }
  WS_CUR = o.quiet ? (o.cur ?? null) : w.id;
  syncKeys(); refresh(FOCUS, true); fitFrame(); drawHeads();
  /* il fuoco: dov'era prima del lanciatore se è ancora nel pannello col fuoco, altrimenti sul nome del file in cima */
  const fa = document.activeElement;
  if (!fa || fa === document.body || !fa.isConnected || fa.closest('.win-k, .toast-f')) { const t = palBack && palBack.isConnected && FOCUS.el.contains(palBack) ? palBack : $('.ph-doc', FOCUS.head); if (t) t.focus({ preventScroll: true }); }
  if (wsBye) wsBye(); wsBye = null;
  if (o.quiet) return;
  const undo = () => wsApply(prior, { quiet: true, cur: prior.cur });
  if (miss.length) wsBye = toast(`Workspace caricato con elementi non disponibili. Documenti: ${esc(miss.join(', '))}. Viste: —.`, { action: 'Annulla', run: undo, ms: 9000 });
  else wsBye = toast('Workspace caricato.', { action: 'Annulla', run: undo });
}

/* ——— salvare, aggiornare, rinominare, eliminare: i flussi di workspaces-ui.ts ——— */
function wsSave(name) {
  const nm = String(name || '').trim(); if (!nm) return null;
  const w = { id: 'ws-' + ++wsSeq, name: nm, ...wsCapture(), at: wsNow() };
  WS.push(w); WS_CUR = w.id; toast('Workspace salvato.');
  return w;
}
function wsUpdate(w) { if (!WS.includes(w)) { toast('Impossibile aggiornare il workspace.'); return; } Object.assign(w, wsCapture(), { at: wsNow() }); WS_CUR = w.id; toast('Workspace aggiornato.'); }
function wsRename(w, name) { const nm = String(name || '').trim(); if (!nm || !WS.includes(w)) { toast('Impossibile rinominare il workspace.'); return false; } w.name = nm; return true; }
function wsDelete(w) { const i = WS.indexOf(w); if (i < 0) return; WS.splice(i, 1); if (WS_CUR === w.id) WS_CUR = null; }

/* ——— nel lanciatore: le righe e le anteprime (palette.js le chiama) ——— */
const wsRow = (w) => ({ kind: 'ws', html: wsMap(w), l: w.name, r: wsSum(w.tree), ws: w, cur: WS_CUR === w.id, run: () => wsApply(w) });
const wsNewRow = (name) => ({ kind: 'wsnew', html: ic('box-add'), l: name ? `Salva workspace «${name}»` : 'Salva workspace', r: wsSum(wsCapture().tree), stay: !name, run: name ? () => wsSave(name) : (pal) => pal.name('save') });
const WS_ACTS = [
  ['load', 'Carica', 'grid', '↵', 'Ripristina questa disposizione: i file che non ne fanno parte si chiudono.'],
  ['update', 'Aggiorna dalla disposizione attuale', 'restore', '', 'Sostituisce la disposizione salvata con quella di adesso.'],
  ['rename', 'Rinomina', 'pencil', 'F2', 'Cambia il nome del workspace.'],
  ['delete', 'Elimina workspace', 'trash', '', 'Rimuove la disposizione salvata, non i documenti.'],
];
const wsActRows = (w) => WS_ACTS.map(([id, l, i, k, d]) => ({ kind: 'wsact', html: ic(i), l, r: k, mono: true, d, on: w, danger: id === 'delete',
  stay: id === 'rename' || id === 'delete',
  run: id === 'load' ? () => wsApply(w) : id === 'update' ? () => wsUpdate(w) : id === 'rename' ? (pal) => pal.name('rename', w) : (pal) => pal.ask(w) }));
const wsAskRows = (w) => [
  { kind: 'wsask', html: ic('trash'), l: 'Elimina workspace', r: '↵', mono: true, on: w, danger: true, stay: true, run: (pal) => { wsDelete(w); pal.back(); } },
  { kind: 'wsask', html: ic('undo'), l: 'Annulla', r: 'Esc', mono: true, on: w, stay: true, run: (pal) => pal.back(w) },
];

/* il campo del nome: Invio salva (o rinomina); un nome vuoto non vale. I nomi possono ripetersi, come in Fub. */
const wsNameRow = (m, v) => { const nm = v.trim(); return m.how === 'save'
  ? { kind: 'wsname', html: ic('box-add'), l: nm ? `Salva workspace «${nm}»` : 'Scrivi il nome del workspace', nm, dis: !nm, run: () => wsSave(nm) }
  : { kind: 'wsren', html: ic('pencil'), l: nm ? `Rinomina in «${nm}»` : 'Scrivi il nuovo nome', nm, ren: m.w, dis: !nm, stay: true, run: (pal) => { if (wsRename(m.w, nm)) pal.back(null, m.w); } }; };
/* l'ambito «|»: senza testo i workspace salvati e poi «Salva workspace»; con un testo quelli che lo contengono,
   e «Salva workspace «testo»», che salva subito con quel nome */
function wsGroups(s, has) {
  const rows = WS.filter((w) => has(w.name)).map(wsRow), none = { kind: 'wsnone', html: ic('grid'), l: 'Non ci sono workspace salvati.', dis: true };
  if (!s) return WS.length ? [['Workspace salvati', rows], ['Disposizione attuale', [wsNewRow('')]]] : [['Disposizione attuale', [wsNewRow('')]], ['Workspace salvati', [none]]];
  return [['Workspace salvati', rows], ['Disposizione attuale', [wsNewRow(s)]]].filter(([, l]) => l.length);
}
Object.assign(KH, {
  ws: '<kbd>↵</kbd> carica · <kbd>Tab</kbd> le azioni · <kbd>F2</kbd> rinomina · <kbd>Esc</kbd> chiude',
  wsnew: '<kbd>↵</kbd> salva con un nome · <kbd>Esc</kbd> chiude',
  wsname: '<kbd>↵</kbd> salva · <kbd>Esc</kbd> torna indietro',
  wsren: '<kbd>↵</kbd> rinomina · <kbd>Esc</kbd> torna indietro',
  wsact: '<kbd>↵</kbd> esegue · <kbd>Tab</kbd> o <kbd>Esc</kbd> torna ai workspace',
  wsask: '<kbd>↵</kbd> sceglie · <kbd>Esc</kbd> torna alle azioni',
  wsnone: '<kbd>Esc</kbd> chiude',
});
const wsMeta = (rows) => `<div class="kp-meta">${rows.filter(Boolean).map(([i, h, c]) => `<div${c ? ` class="${c}"` : ''}>${ic(i, 16, 'i')}<span>${h}</span></div>`).join('')}</div>`;
/* la carta del workspace: i pannelli come stanno, ciascuno col formato e il nome del file in vista, quanti altri file
   ha, e la modalità. Il pannello col fuoco ha il bordo d'accento; uno a cui manca un file ha il segno d'avviso. */
function wsCard(w) {
  const f = wsLeaves(w.tree)[w.focus || 0];
  const cells = layRects(w.tree).map((r) => {
    const s = r.p, ok = s.files.filter(wsOk), act = wsOk(s.active) ? s.active : ok[0] || null, more = ok.length - (act ? 1 : 0), lost = s.files.length > ok.length;
    const fam = act ? (N[act].view === 'pdf' ? 'pdf' : N[act].view === 'svg' ? 'svg' : N[act].view === 'docx' ? 'docx' : N[act].view === 'xlsx' ? 'xlsx' : N[act].view === 'canvas' ? 'canvas' : N[act].view === 'img' ? 'img' : N[act].view ? null : 'note') : null;
    const m = s.mode && fam && (MODES[fam] || []).find((x) => x[0] === s.mode);
    const pct = (v) => `${(v * 100).toFixed(3)}%`;
    return `<div class="wsv-p"${s === f ? ' data-on' : ''}${act && N[act].view ? ` data-v="${esc(N[act].view)}"` : ''} style="left:${pct(r.x)};top:${pct(r.y)};width:${pct(r.w)};height:${pct(r.h)}"><div class="wsv-h">${act ? `<span class="wsv-f">${fmtChip(act)}</span><span class="wsv-n">${esc(N[act].t)}</span>` : '<span class="wsv-n wsv-0">Nessun file</span>'}${more > 0 ? `<span class="wsv-more">+${more}</span>` : ''}${lost ? `<span class="wsv-x" title="Un file manca">${ic('warn', 12)}</span>` : ''}${m ? `<span class="wsv-m">${ic(m[1], 12)}</span>` : ''}</div><i class="wsv-l"></i><i class="wsv-l"></i><i class="wsv-l s"></i></div>`;
  }).join('');
  return `<div class="wsv-card"><div class="wsv-map" aria-hidden="true">${cells}</div></div>`;
}
function wsPreview(x) {
  if (x.kind === 'ws') { const w = x.ws, miss = wsMiss(w); return `${wsCard(w)}<h4 class="wsv-t">${esc(w.name)}</h4>${wsMeta([['grid', esc(wsSum(w.tree))], ['clock', `aggiornato ${esc(wsWhen(w.at))}`], miss.length && ['warn', `Documenti mancanti: ${esc(miss.join(', '))}`, 'wsv-wrap wsv-miss'], WS_CUR === w.id && ['check', 'è il workspace corrente']])}`; }
  if (x.kind === 'wsnew' || x.kind === 'wsname' || x.kind === 'wsren') { const c = { ...wsCapture() }, ren = x.ren; return `${wsCard(ren || c)}<h4 class="wsv-t">${esc(x.nm || (ren ? ren.name : 'Salva workspace'))}</h4>${wsMeta([['grid', esc(wsSum((ren || c).tree))], ren ? ['pencil', `ora si chiama «${esc(ren.name)}»`] : ['layers', 'la disposizione di adesso: i pannelli, i file aperti in ciascuno, la modalità', 'wsv-wrap']])}`; }
  if (x.kind === 'wsact') return `<div class="kp-cmd"><span class="ti">${ic(WS_ACTS.find((a) => a[1] === x.l)[2], 22)}</span><h4>${esc(x.l)}</h4><p>${esc(x.d)}</p></div>${wsMeta([['grid', `su «${esc(x.on.name)}» · ${esc(wsSum(x.on.tree))}`]])}`;
  if (x.kind === 'wsask') return `<div class="kp-cmd"><span class="ti wsv-danger">${ic('trash', 22)}</span><h4>Elimina workspace</h4><p>${esc(`Eliminare il workspace «${x.on.name}»? I documenti restano nel vault.`)}</p></div>`;
  if (x.kind === 'wsnone') return `<div class="kp-cmd"><span class="ti">${ic('grid', 22)}</span><h4>Workspace salvati</h4><p>Salva la disposizione di adesso con un nome: poi la richiami da qui.</p></div>`;
  return '';
}

/* tre workspace di prova: uno a un pannello, uno a due, uno a tre a cui manca un file (per vedere l'avviso) */
const wsLeaf = (files, active, mode) => ({ k: 'leaf', p: { files, active, mode } });
WS.push(
  { id: 'ws-scrittura', name: 'Scrittura', tree: wsLeaf(['mostra', 'allestimento', 'prestiti'], 'mostra', 'scrittura'), focus: 0, at: ['2026-11-21', '8:40'], paths: {} },
  { id: 'ws-ricerca', name: 'Ricerca per la mostra', tree: { k: 'split', dir: 'row', kids: [wsLeaf(['mostra', 'allestimento'], 'mostra', 'scrittura'), wsLeaf(['pdf-lungo', 'pdf-modulo'], 'pdf-lungo', 'visualizzazione')], sizes: [0.55, 0.45] }, focus: 0, at: ['2026-11-20', '17:12'], paths: {} },
  { id: 'ws-catalogo', name: 'Revisione del catalogo', tree: { k: 'split', dir: 'row', kids: [wsLeaf(['barche', 'ritratto'], 'barche', 'lettura'), { k: 'split', dir: 'col', kids: [wsLeaf(['svg-pianta'], 'svg-pianta', 'visualizzazione'), wsLeaf(['xlsx-conti', 'bozza-catalogo'], 'xlsx-conti', 'modifica')], sizes: [0.5, 0.5] }], sizes: [0.5, 0.5] }, focus: 0, at: ['2026-11-14', '11:05'], paths: { 'bozza-catalogo': 'Progetti/Mostra/Bozza del catalogo.md' } },
);
