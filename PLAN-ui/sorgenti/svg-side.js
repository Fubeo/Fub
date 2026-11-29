/* ——— il disegno nella barra destra: Livelli, Design, Cronologia, Accessibilità ———
   I quattro riquadri leggono il file che hai davanti e lo cambiano con gli stessi passi degli strumenti (svkCommit):
   ciò che fai qui si disfa con Ctrl Z come un tratto sul disegno, e il sorgente accanto lo segue.
   In Visualizzazione si guarda soltanto (si sceglie solo il livello di lavoro); con un errore nel sorgente resta viva
   la Cronologia, che è il modo più svelto per tornare a un testo buono. */

const SVD_NS = { inkscape: 'http://www.inkscape.org/namespaces/inkscape', sodipodi: 'http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd' };
/* i campi a passi di Design: `geo` legge il riquadro di ciò che è scelto (in unità del disegno), `prop` una proprietà */
const SVD_F = {
  x: { t: 'X', geo: 0, step: 1 }, y: { t: 'Y', geo: 1, step: 1 }, w: { t: 'L', long: 'Larghezza', geo: 2, min: 0.01, step: 1 }, h: { t: 'A', long: 'Altezza', geo: 3, min: 0.01, step: 1 },
  sw: { t: 'Spessore', prop: 'stroke-width', min: 0, max: 400, step: 1 }, op: { t: 'Opacità', prop: 'opacity', min: 0, max: 100, step: 10, unit: ' %', scale: 100 },
  fs: { t: 'Dimensione', prop: 'font-size', min: 1, max: 999, step: 1 },
};
const SVD_SAID = { x: 'Spostato', y: 'Spostato', w: 'Ridimensionato', h: 'Ridimensionato', sw: 'Cambiato lo spessore', op: 'Cambiata l\'opacità', fs: 'Cambiata la dimensione del testo' };
const SVL_MAX = 60;   /* gli oggetti elencati sotto il livello di lavoro: oltre, una riga dice quanti altri ce ne sono */

/* ——— l'ingresso: margin.js chiede il contenuto di un riquadro ——— */
function svgBoxBody(name, p) {
  const v = p && p.svg;
  if (!v) return ['', vuoto(`${name}-0`, 'Il disegno non è aperto.', 'Aprilo in un pannello: questo riquadro lo segue.')];
  if (name === 'svg-storia') return svhBody(v);
  if (!v.d.good) return ['', svdNote(v, name, 'err')];
  if (v.d.err) return ['', svdNote(v, name, 'err')];
  if (name === 'svg-livelli') return svlBody(v);
  if (name === 'svg-design') return svdBody(v);
  if (name === 'svg-a11y') return svaBody(v);
  return ['', ''];
}
/* la riga che spiega perché il riquadro non si tocca */
const SVD_VIEW = { 'svg-livelli': 'Per cambiarli', 'svg-design': 'Per scegliere e cambiare', 'svg-storia': 'Per tornare a un passo', 'svg-a11y': 'Per scriverli' };
function svdNote(v, name, why) {
  if (why === 'view') return `<div class="svd-note" data-k="${name}-note">${ic('pencil', 14)}<span>${SVD_VIEW[name]} passa a Modifica <kbd>Ctrl E</kbd></span></div>`;
  const e = v.d.err;
  return `<div class="svd-note svd-bad" data-k="${name}-note">${ic('code', 14)}<span>${e ? `Il sorgente ha un errore alla riga ${e.line}: correggilo e qui torna tutto.` : 'Il file non si legge.'}</span>${e ? '<button type="button" class="of-btn" data-svd-go>Vai alla riga</button>' : ''}</div>`;
}
const svdEdit = (v) => v.mode === 'modifica' && !v.d.err && !!v.d.good;
/* la scelta in una parola: i campi scritti a metà valgono solo finché la scelta è la stessa */
const svdSelKey = (v) => v.sel.map(svvK).join('|');
const svdNum = (x) => svgN(x).replace('.', ',');
function svdParse(s) { const t = String(s).trim().replace(/\s*[%°]$/, '').replace(',', '.'); if (!/^[-+]?(\d+\.?\d*|\.\d+)$/.test(t)) return null; return Number(t); }
/* il livello di lavoro e la scelta seguono quando nella radice si aggiunge o si toglie un elemento prima di loro */
function svdShift(v, from, delta) {
  const sel = v.sel.map((p) => p.slice()); svkShiftPaths(sel, [], from, delta);
  for (const k of ['layer', 'scope']) { const q = v[k]; if (q && q.length && q[0] >= from) v[k] = [q[0] + delta, ...q.slice(1)]; }
  return sel;
}
/* un prefisso usato negli attributi va dichiarato nella radice, se no il file non è più XML */
function svdNs(d, pre) { if (svgA(d.good.svg, `xmlns:${pre}`) === null) svgSet(d, [], { [`xmlns:${pre}`]: SVD_NS[pre] }); }

/* ——— Livelli ——— */
/* ciò che un contenitore ha di disegnato (niente defs, stili, titoli, cose di Inkscape; nella radice, niente livelli) */
function svlKids(d, pp) {
  const n = svgAt(d, pp); if (!n) return [];
  return svgEls(n).map((k, i) => ({ n: k, p: [...pp, i] })).filter(({ n: k }) => !SVG_NOPICK.has(k.tag) && !k.tag.includes(':') && !(pp.length === 0 && svgLayerish(k)));
}
function svlBody(v) {
  const d = v.d, edit = svdEdit(v), L = svgLayers(d), cur = v.layer ? svvK(v.layer) : null, out = [];
  if (!edit) out.push(svdNote(v, 'svg-livelli', 'view'));
  const objs = (pp, depth) => {
    const ks = svlKids(d, pp).reverse(), top = pp.length ? svgAt(d, pp) : null;
    if (top && svgLocked(top)) { out.push(`<div class="svl-say" data-k="svg-livelli-lock" style="--d:${depth}">Col lucchetto: toglilo per scegliere ciò che contiene.</div>`); return; }
    if (!ks.length) { out.push(`<div class="svl-say" data-k="svg-livelli-none" style="--d:${depth}">Vuoto: ciò che disegni adesso finisce qui.</div>`); return; }
    for (const x of ks.slice(0, SVL_MAX)) out.push(svlRow(v, x.n, x.p, { depth, edit }));
    if (ks.length > SVL_MAX) out.push(`<div class="svl-say" data-k="svg-livelli-more" style="--d:${depth}">E altri ${ks.length - SVL_MAX}: sceglili sul disegno.</div>`);
  };
  if (L.length) {
    L.slice().reverse().forEach((x, i, all) => {
      const on = cur === svvK(x.p);
      out.push(svlRow(v, x.n, x.p, { layer: true, cur: on, count: svlKids(d, x.p).length, edit, first: i === 0, last: i === all.length - 1 }));
      if (on && edit) objs(x.p, 1);
    });
  } else if (edit) objs([], 0);
  else out.push('<div class="svl-say" data-k="svg-livelli-flat">Nessun livello: il disegno sta tutto su un piano.</div>');
  if (edit) out.push(`<button type="button" class="svl-new" data-k="svg-livelli-new" data-svl-new data-tip="Un livello vuoto sopra quello di lavoro">${ic('plus', 14)}<span>Nuovo livello</span></button>`);
  return [L.length || svlKids(d, []).length || '', out.join('')];
}
function svlRow(v, n, p, o) {
  const k = svvK(p), name = svgName(n), q = svkQ(n), hid = svgHidden(n), lock = o.layer && svgLocked(n), ren = o.edit && v.ren && v.ren.k === k;
  const inSel = !o.layer && v.sel.some((s) => svvStarts(s, p)), exact = inSel && v.sel.some((s) => svvK(s) === k);
  const btn = (what, on, icOn, icOff, tOn, tOff) => (o.edit
    ? `<button type="button" class="svl-b" id="svgl-${what}-${k}" data-svl-${what}${on ? ' data-on' : ''} aria-pressed="${on}" aria-label="${esc(`${on ? tOn : tOff} ${q}`)}" data-tip="${on ? tOn : tOff}">${ic(on ? icOn : icOff, 15)}</button>`
    : on ? `<span class="svl-b" data-on aria-hidden="true">${ic(icOn, 15)}</span>` : '');
  const kind = (SVG_KIND[n.tag] || [n.tag, 'rect']);
  const label = o.layer ? `Livello ${name}${o.cur ? ', di lavoro' : ''}${hid ? ', nascosto' : ''}${lock ? ', col lucchetto' : ''}` : `${kind[0]} ${name}${hid ? ', nascosto' : ''}${exact ? ', scelto' : ''}`;
  return `<div class="tree-row svl${o.layer ? '' : ' svo'}" data-k="svg-livelli-${o.layer ? 'L' : 'O'}${k}" data-svl="${k}"${o.layer ? ' data-layer' : ''} style="--d:${o.depth || 0}" tabindex="0" role="button" aria-label="${esc(label)}"`
    + `${o.cur ? ' aria-current="true"' : ''}${exact ? ' data-sel' : inSel ? ' data-in' : ''}${hid ? ' data-hid' : ''}${lock ? ' data-lock' : ''}${o.first ? ' data-first' : ''}${o.last ? ' data-last' : ''}>`
    + ic(o.layer ? 'layers' : kind[1])
    + (ren ? `<input type="text" class="row-edit" id="svgl-ren" value="${esc(v.ren.val)}" aria-label="Nuovo nome di ${esc(q)}" spellcheck="false" autocomplete="off">` : `<span class="row-name">${esc(name)}</span>`)
    + (o.layer && !ren ? `<span class="row-count">${o.count}</span>` : '')
    + `<span class="svl-acts">${btn('eye', hid, 'eyeoff', 'eye', 'Mostra', 'Nascondi')}${o.layer ? btn('lock', lock, 'lock', 'unlock', 'Togli il lucchetto a', 'Chiudi col lucchetto') : ''}</span></div>`;
}
const svlNode = (v, k) => { const p = svvP(k), n = svgAt(v.d, p); return n ? { n, p } : null; };
function svlPick(v, k) {
  const x = svlNode(v, k); if (!x) return;
  if (svgLayerish(x.n)) { if (v.layer && svvK(v.layer) === k) return; v.layer = x.p; renderStack(false); return; }
  if (!svdEdit(v)) return;
  svvSelect(v, [x.p]); svkReveal(v, x.p);
}
function svlToggle(v, k, what) {
  const x = svlNode(v, k); if (!x || !svdEdit(v)) return; const d = v.d, q = svkQ(x.n), layer = svgLayerish(x.n);
  const drop = () => v.sel.filter((s) => !svvStarts(s, x.p));
  if (what === 'eye') {
    const hid = svgHidden(x.n);
    svkCommit(v, `${hid ? 'Mostrat' : 'Nascost'}${layer ? 'o il livello' : 'o'} ${q}`, () => { svgSet(d, x.p, svgPropEdits(d, x.n, 'display', hid ? null : 'none', false)); return hid ? v.sel : drop(); });
  } else {
    const lock = svgLocked(x.n);
    svkCommit(v, `${lock ? 'Tolto il lucchetto al' : 'Chiuso col lucchetto il'} livello ${q}`, () => {
      if (!lock) svdNs(d, 'sodipodi');
      svgSet(d, x.p, { 'sodipodi:insensitive': lock ? null : 'true' }); return lock ? v.sel : drop();
    });
  }
}
/* rinominare: lo stato sta nella vista, così un ridisegno della barra non perde ciò che si è scritto */
function svlRename(v, k) {
  const x = svlNode(v, k); if (!x || !svdEdit(v)) return;
  v.ren = { k, val: svgA(x.n, 'inkscape:label') || svgName(x.n).replace(/^«|»$/g, '') };
  renderStack(false);
  const i = document.getElementById('svgl-ren'); if (i) { i.focus({ preventScroll: true }); i.select(); }
}
function svlRenameEnd(v, ok, refocus = true) {
  const r = v.ren; if (!r) return; v.ren = null;
  const x = svlNode(v, r.k), val = r.val.trim();
  if (ok && x && val && val !== svgA(x.n, 'inkscape:label')) {
    const d = v.d;
    svkCommit(v, `Rinominato ${svkQ(x.n)} in «${val}»`, () => { svdNs(d, 'inkscape'); svgSet(d, x.p, { 'inkscape:label': val }); });
  }
  renderStack(false);
  const row = refocus && $(`[data-svl="${r.k}"]`, stackEl); if (row) row.focus({ preventScroll: true });
}
/* su e giù fra i livelli: si salta il livello vicino, anche se fra i due ci sono altre cose del file */
function svlMove(v, k, dir) {
  const x = svlNode(v, k); if (!x || !svdEdit(v)) return; const d = v.d, L = svgLayers(d), i = L.findIndex((y) => svvK(y.p) === k), to = L[i + dir];
  if (!to) return;
  let p = x.p;
  svkCommit(v, `Portato ${dir > 0 ? 'su' : 'giù'} il livello ${svkQ(x.n)}`, () => {
    const steps = Math.abs(to.p[0] - x.p[0]);
    for (let s = 0; s < steps; s++) p = svgReorder(d, p, dir);
    return [];
  }, { struct: true });
  v.layer = p; renderStack(false);
  const row = $(`[data-svl="${svvK(p)}"]`, stackEl); if (row) row.focus({ preventScroll: true });
}
function svlNew(v) {
  if (!svdEdit(v)) return;
  const d = v.d, L = svgLayers(d), names = new Set(L.map((x) => svgA(x.n, 'inkscape:label')));
  let n = L.length + 1; while (names.has(`Livello ${n}`)) n++;
  const name = `Livello ${n}`, id = svgFreeId(d, 'livello'), after = v.layer && svgAt(d, v.layer) ? v.layer : L.length ? L[L.length - 1].p : null;
  const sib = after ? svgAt(d, after) : svgEls(d.good.svg).slice(-1)[0], ind = sib ? svgIndent(d.src, sib.s) : `${svgIndent(d.src, d.good.svg.s)}  `;
  let np = null;
  svkCommit(v, `Nuovo livello «${name}»`, () => {
    svdNs(d, 'inkscape');
    np = svgInsert(d, [], `<g id="${id}" inkscape:groupmode="layer" inkscape:label="${name}">\n${ind}</g>`, after || undefined);
    return np ? svdShift(v, np[0], 1) : v.sel;
  }, { struct: true });
  if (!np) return;
  v.layer = np; svlRename(v, svvK(np));
}
function svlDelete(v, k) {
  const x = svlNode(v, k); if (!x || !svdEdit(v)) return; const d = v.d, q = svkQ(x.n), i = x.p[0];
  const ok = svkCommit(v, `Eliminato il livello ${q}`, () => {
    const sel = v.sel.filter((s) => !svvStarts(s, x.p)); svgRemove(d, x.p); v.layer = null;
    if (v.scope && svvStarts(v.scope, x.p)) v.scope = null;
    svkShiftPaths(sel, [], i + 1, -1); if (v.scope && v.scope[0] > i) v.scope = [v.scope[0] - 1, ...v.scope.slice(1)];
    return sel;
  }, { struct: true });
  if (ok) toast(`Livello ${esc(q)} eliminato.`, { action: 'Annulla', run: () => svkUndo(v), valid: svkValid(v) });
}
function svlMenu(v, row, at) {
  const k = row.dataset.svl, x = svlNode(v, k); if (!x || !svdEdit(v)) return;
  const layer = svgLayerish(x.n), hid = svgHidden(x.n), lock = layer && svgLocked(x.n), L = svgLayers(v.d), i = L.findIndex((y) => svvK(y.p) === k);
  const kids = layer ? svvPickables(v, x.p) : [];
  openMenu(at ? null : row, () => [
    { h: svgName(x.n) },
    { t: 'Rinomina', i: 'pencil', hint: 'F2', run: () => svlRename(v, k) },
    { t: hid ? 'Mostra' : 'Nascondi', i: hid ? 'eye' : 'eyeoff', run: () => svlToggle(v, k, 'eye') },
    ...(layer ? [
      { t: lock ? 'Togli il lucchetto' : 'Chiudi col lucchetto', i: lock ? 'unlock' : 'lock', run: () => svlToggle(v, k, 'lock') }, '-',
      { t: 'Porta su', i: 'caret-up', off: i === L.length - 1, run: () => svlMove(v, k, 1) },
      { t: 'Porta giù', i: 'caret-down', off: i <= 0, run: () => svlMove(v, k, -1) },
      { t: 'Scegli ciò che contiene', i: 'lasso', off: lock || hid || !kids.length, run: () => { v.layer = x.p; svvSelect(v, kids); } }, '-',
      { t: 'Elimina livello', i: 'trash', danger: true, run: () => svlDelete(v, k) },
    ] : [
      '-', { t: 'Mostra nel sorgente', i: 'code', hint: 'Ctrl U', run: () => { svvSelect(v, [x.p]); svkShowSrc(v); } },
    ]),
  ], at ? { at, label: layer ? 'Livello' : 'Oggetto' } : { keyboard: true, label: layer ? 'Livello' : 'Oggetto' });
}

/* ——— Design ——— */
/* un colore come lo scriverebbe una persona: #rrggbb, none, currentColor; una sfumatura è «url» */
function svdHex(s) {
  const t = String(s || '').trim(), l = t.toLowerCase(); let m;
  if (!l || l === 'none' || l === 'transparent') return 'none';
  if (l === 'currentcolor') return 'currentColor';
  if ((m = /^#([0-9a-f]{3})$/.exec(l))) return `#${[...m[1]].map((c) => c + c).join('')}`;
  if (/^#[0-9a-f]{6}$/.test(l)) return l;
  if ((m = /^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)(?:[,\s/]+([\d.]+)(%?))?\s*\)$/.exec(l))) {
    if (m[4] !== undefined && Number(m[4]) === 0) return 'none';
    return `#${[m[1], m[2], m[3]].map((x) => Math.round(Number(x)).toString(16).padStart(2, '0')).join('')}`;
  }
  if (l.startsWith('url(')) return 'url';
  return l;
}
/* il valore scritto nel file, se c'è; se no quello che il disegno usa davvero (da una classe, o ereditato) */
function svdColor(v, it, prop) {
  const w = svkStyleOf(svgAt(v.d, it.p)).get(prop); if (w) return svdHex(w);
  const cs = getComputedStyle(it.el), c = svdHex(cs[prop === 'fill' ? 'fill' : 'stroke']);
  return c !== 'none' && c === svdHex(cs.color) ? 'currentColor' : c;   /* una classe che dice currentColor: lo si chiama col suo nome */
}
const svdSay = (c) => (c === null ? 'Misto' : c === 'none' ? 'Nessuno' : c === 'currentColor' ? 'Colore del testo' : c === 'url' ? 'Sfumatura o motivo' : c);
const svdSame = (list) => (list.every((x) => x === list[0]) ? list[0] : null);
function svdVals(v, its) {
  const r2 = (x) => Math.round(x * 100) / 100, cs = its.map((it) => getComputedStyle(it.el)), B = svvUnion(its.map((it) => it.g.box));
  const num = (f) => svdSame(its.map((it, i) => r2(f(it, cs[i]))));
  return {
    B, ...svxVals(v, its), fill: svdSame(its.map((it) => svdColor(v, it, 'fill'))), stroke: svdSame(its.map((it) => svdColor(v, it, 'stroke'))),
    x: r2(B[0]), y: r2(B[1]), w: r2(B[2]), h: r2(B[3]),
    sw: num((it, c) => parseFloat(svkStyleOf(svgAt(v.d, it.p)).get('stroke-width')) || parseFloat(c.strokeWidth) || 0),
    op: num((it, c) => (parseFloat(c.opacity) || 0) * 100),
    fs: its.every((it) => it.el.tagName === 'text') ? num((it, c) => parseFloat(c.fontSize) || 16) : undefined,
    font: its.every((it) => it.el.tagName === 'text') ? svdSame(its.map((it) => (svkStyleOf(svgAt(v.d, it.p)).get('font-family') || svgA(svgAt(v.d, it.p), 'font-family') || getComputedStyle(it.el).fontFamily).trim())) : undefined,
  };
}
function svdBody(v) {
  if (!svdEdit(v)) return ['', svdNote(v, 'svg-design', 'view')];
  const its = svkItems(v);
  if (!its.length) return ['', svzDesignNone(v)];   /* v27: senza scelta, il foglio e i colori usati */
  const V = svdVals(v, its), one = its.length === 1 ? svgAt(v.d, its[0].p) : null, kind = one ? (SVG_KIND[one.tag] || [one.tag, 'rect']) : null, sk = svdSelKey(v);
  const head = `<div class="svd-head" data-k="svg-design-head">${ic(one ? kind[1] : 'layers')}<b>${esc(one ? svgName(one) : `${its.length} oggetti`)}</b>${one && svgName(one) !== kind[0] ? `<small>${esc(kind[0])}</small>` : ''}</div>`;
  const { own, ink } = svkPalette(v);
  /* due righe come nell'astuccio: sopra nessuno e i colori del disegno, sotto quelli di sempre */
  const swatches = (prop, cur) => {
    const mine = [['none', 'Nessuno'], ...own];
    if (cur && cur !== 'url' && ![...mine, ...ink].some(([c]) => c.toLowerCase() === cur.toLowerCase())) mine.splice(1, 0, [cur, `Adesso: ${cur}`]);
    const t = prop === 'fill' ? 'Riempimento' : 'Contorno';
    const row = (list, k) => `<div class="svd-sw" role="group" aria-label="${t}: ${k ? 'altri colori' : 'dal disegno'}" data-k="svg-design-sw-${prop}${k}">${list.map(([c, n]) => `<button type="button" class="pdk-c svd-c" id="svgd-${prop}-${c.replace('#', '')}" data-svd-c="${prop}" data-c="${c}" aria-pressed="${!!cur && c.toLowerCase() === cur.toLowerCase()}" aria-label="${esc(`${t}: ${n}`)}" data-tip="${esc(n)}"${c === 'none' ? ' data-none' : ''} style="--c:${c === 'none' ? 'transparent' : svkInk(c, v)}"></button>`).join('')}</div>`;
    return row(mine, '') + (ink.length ? row(ink, '-2') : '');
  };
  const field = (k, val, off) => {
    const f = SVD_F[k], txt = val === null || val === undefined ? '' : `${svdNum(val)}${f.unit || ''}`, dr = v.sd && v.sd.sel === sk && v.sd.k === k ? v.sd.val : txt, lo = f.min !== undefined && val !== null && val <= f.min, hi = f.max !== undefined && val !== null && val >= f.max;
    return `<div class="svd-f" data-k="svg-design-f-${k}"><label for="svgf-${k}"${f.long ? ` title="${f.long}"` : ''}>${f.t}</label><div class="set-step svd-step" data-svd="${k}"${off ? ' data-off' : ''}>`
      + `<button type="button" class="st-b" data-svd-b="-1" tabindex="-1" aria-label="Diminuisci: ${f.long || f.t}"${off || lo ? ' disabled' : ''}>${ic('minus', 14)}</button>`
      + `<input type="text" class="st-v" id="svgf-${k}" inputmode="decimal" role="spinbutton" autocomplete="off" spellcheck="false" aria-label="${f.long || f.t}" value="${esc(dr)}" data-was="${esc(txt)}" data-sel="${esc(sk)}" placeholder="Misto"${val !== null && val !== undefined ? ` aria-valuenow="${val}"` : ''}${f.min !== undefined ? ` aria-valuemin="${f.min}"` : ''}${f.max !== undefined ? ` aria-valuemax="${f.max}"` : ''}${off ? ' disabled' : ''}>`
      + `<button type="button" class="st-b" data-svd-b="1" tabindex="-1" aria-label="Aumenta: ${f.long || f.t}"${off || hi ? ' disabled' : ''}>${ic('plus', 14)}</button></div></div>`;
  };
  const font = V.font === undefined ? '' : `<div class="svd-f svd-wide" data-k="svg-design-f-font"><label for="svgd-font">Carattere</label><button type="button" class="svd-font" id="svgd-font" data-svd-font aria-haspopup="menu"><span>${esc(V.font === null ? 'Misto' : V.font.replace(/["']/g, ''))}</span>${ic('caret-down', 14)}</button></div>`;
  return ['', head + svzQuick(v, its)   /* v27: le azioni rapide sopra le proprietà */
    + subHead('svg-design', 'fill', 'Riempimento', svdSay(V.fill)) + swatches('fill', V.fill)
    + subHead('svg-design', 'stroke', 'Contorno', svdSay(V.stroke)) + swatches('stroke', V.stroke)
    + subHead('svg-design', 'geo', 'Misure', '')
    + `<div class="svd-grid" data-k="svg-design-grid">${field('x', V.x)}${field('y', V.y)}${field('w', V.w, V.B[2] < 1e-6)}${field('h', V.h, V.B[3] < 1e-6)}${field('sw', V.sw)}${field('op', V.op)}${V.fs !== undefined ? field('fs', V.fs) : ''}${font}</div>${svxDesignMore(v, V, field)}`];
}
/* scrive un campo: le misure spostano o stirano tutta la scelta come le maniglie, le proprietà vanno su ciascuno */
function svdApply(v, k, x) {
  if (SVD_F[k] && SVD_F[k].svx) return svxFieldApply(v, k, x);
  const f = SVD_F[k], d = v.d, its = svkItems(v); if (!its.length || !svdEdit(v)) return false;
  if (f.min !== undefined) x = Math.max(f.min, x); if (f.max !== undefined) x = Math.min(f.max, x);
  const one = its.length === 1 ? svkQ(svgAt(d, its[0].p)) : `${its.length} oggetti`, o = { join: `side-${k}:${svdSelKey(v)}`, wait: 1200 };
  const label = `${SVD_SAID[k]}${f.geo !== undefined ? ' ' : ' di '}${one}`;   /* «Spostato «teca centrale»», «Cambiata l'opacità di 3 oggetti» */
  if (f.geo !== undefined) {
    const B = svvUnion(its.map((it) => it.g.box));
    if (f.geo < 2) { const DX = f.geo === 0 ? x - B[0] : 0, DY = f.geo === 1 ? x - B[1] : 0; if (Math.abs(DX) + Math.abs(DY) < 1e-9) return false; return svkMoveBy(v, its, DX, DY, label, o); }
    const texty = its.some((it) => it.el.tagName === 'text'); let sx = 1, sy = 1;
    if (f.geo === 2) { if (B[2] < 1e-9) return false; sx = x / B[2]; if (texty) sy = sx; } else { if (B[3] < 1e-9) return false; sy = x / B[3]; if (texty) sx = sy; }
    if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9) return false;
    return svkFitBy(v, its, new DOMMatrix([sx, 0, 0, sy, B[0] - B[0] * sx, B[1] - B[1] * sy]), label, o);
  }
  const val = svgN(f.scale ? x / f.scale : x);
  return svkCommit(v, label, () => {
    for (const it of its) {
      const n = svgAt(d, it.p); if (!n) continue;
      svgSet(d, it.p, k === 'fs' ? svkFontPref(v, it, n).fsSet(val) : svgPropEdits(d, n, f.prop, val, svkRuled(v, it.el, f.prop)));
    }
  }, o);
}
function svdPaint(v, prop, c) {
  const d = v.d, its = svkItems(v); if (!its.length || !svdEdit(v)) return;
  const what = prop === 'fill' ? 'il riempimento' : 'il contorno';
  svkCommit(v, `Cambiato ${what}${its.length > 1 ? ` di ${its.length} oggetti` : ` di ${svkQ(svgAt(d, its[0].p))}`}`, () => {
    for (const it of its) { const n = svgAt(d, it.p); if (n) svgSet(d, it.p, svgPropEdits(d, n, prop, c, svkRuled(v, it.el, prop))); }
  });
}
function svdFontMenu(v, b, kb) {
  const d = v.d, seen = new Set(), fams = [];
  for (const m of d.src.matchAll(/font-family\s*[:=]\s*(["']?)([^;"'<>}\n]+)\1/g)) { const f = m[2].trim(); if (f && !seen.has(f.toLowerCase())) { seen.add(f.toLowerCase()); fams.push(f); } }
  for (const f of ['sans-serif', 'serif', 'monospace']) if (!seen.has(f)) fams.push(f);
  const cur = ($('span', b).textContent || '').trim();
  openMenu(b, () => fams.map((f) => ({ t: f.replace(/["']/g, ''), check: f.replace(/["']/g, '') === cur, run: () => {
    const its = svkItems(v);
    svkCommit(v, `Cambiato il carattere${its.length > 1 ? ` di ${its.length} testi` : ''}`, () => { for (const it of its) { const n = svgAt(d, it.p); if (n) svgSet(d, it.p, svgPropEdits(d, n, 'font-family', f, svkRuled(v, it.el, 'font-family'))); } });
  } })), { keyboard: kb, label: 'Carattere' });
}
/* un passo col meno e col più (Maiusc: dieci passi), a partire da ciò che c'è scritto nel campo */
function svdStep(v, box, dir, big) {
  const k = box.dataset.svd, f = SVD_F[k], i = $('.st-v', box);
  if (i.dataset.sel !== svdSelKey(v)) return;
  const base = svdParse(i.value) ?? svdParse(i.dataset.was) ?? svdFirst(v, k); if (base === null) return;
  v.sd = null; svdApply(v, k, base + dir * f.step * (big ? 10 : 1));
}
/* per un campo «Misto»: si parte dal primo oggetto */
function svdFirst(v, k) { const its = svkItems(v); if (!its.length) return null; const V = svdVals(v, its.slice(0, 1)); return V[k] ?? null; }
function svdCommit(v, i) {
  const box = i.closest('.svd-step'), k = box.dataset.svd, s = i.value.trim();
  if (i.dataset.sel !== svdSelKey(v)) { v.sd = null; return; }
  if (s === i.dataset.was || (!s && !i.dataset.was)) { v.sd = null; box.removeAttribute('data-bad'); return; }
  const x = svdParse(s);
  if (x === null) { box.setAttribute('data-bad', ''); i.setAttribute('aria-invalid', 'true'); return; }
  v.sd = null; box.removeAttribute('data-bad');
  if (!svdApply(v, k, x)) { i.value = i.dataset.was; }
}

/* ——— Cronologia ——— */
const svhIds = new WeakMap(); let svhSeq = 0;
const svhId = (h) => { let k = svhIds.get(h); if (!k) { k = ++svhSeq; svhIds.set(h, k); } return k; };
function svhWhen(at) {
  const s = (Date.now() - at) / 1000;
  if (s < 45) return 'adesso';
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min fa`;
  return new Date(at).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' });
}
function svhBody(v) {
  const d = v.d, edit = v.mode === 'modifica', un = d.undo, re = d.redo;
  if (!un.length && !re.length) return ['', vuoto('svg-storia-0', 'Nessun passo, per ora.', 'Ciò che cambi nel disegno o nel sorgente compare qui, dal più recente. Un clic ci torna.')];
  const row = (h, k, cur, fut) => `<div class="tree-row svh${fut ? ' svh-fut' : ''}" data-k="svg-storia-${k}" data-svh="${k}"${edit ? ' role="button" tabindex="0"' : ''}${cur ? ' aria-current="step"' : ''}`
    + ` aria-label="${esc(`${h ? h.label : 'Il file com\'era all\'apertura'}${cur ? ', adesso' : fut ? ', disfatto' : ''}`)}"><i class="svh-dot" aria-hidden="true"></i><span class="row-name">${esc(h ? h.label : un.length >= 200 ? 'Com\'era prima di questi passi' : 'Il file com\'era all\'apertura')}</span>${h ? `<time class="row-count">${svhWhen(h.at)}</time>` : ''}</div>`;
  const out = [];
  if (!edit) out.push(svdNote(v, 'svg-storia', 'view'));
  for (let j = 0; j < re.length; j++) out.push(row(re[j], svhId(re[j]), false, true));
  for (let i = un.length - 1; i >= 0; i--) out.push(row(un[i], svhId(un[i]), i === un.length - 1, false));
  out.push(row(null, 'o', !un.length, false));
  return [un.length || '', out.join('')];
}
/* torna a un passo: annulla o rifà quante volte serve, e ritrova la scelta di allora */
function svhGo(v, key) {
  if (v.mode !== 'modifica') return;
  const d = v.d; let steps;
  if (key === 'o') steps = -d.undo.length;
  else {
    const id = Number(key), i = d.undo.findIndex((h) => svhId(h) === id), j = d.redo.findIndex((h) => svhId(h) === id);
    if (i >= 0) steps = -(d.undo.length - 1 - i); else if (j >= 0) steps = d.redo.length - j; else return;
  }
  if (!steps) return;
  svsFlush(v); svkTypeDone(v, false);
  let last = null;
  for (let s = 0; s < Math.abs(steps); s++) { const h = steps < 0 ? svgUndo(d) : svgRedo(d); if (!h) break; last = h; }
  if (!last) return;
  svvSelSet(v, steps < 0 ? last.selB : last.selA);
  svkHistOthers(v); svvChanged(d);
}

/* ——— Accessibilità ——— */
function svaBody(v) {
  const d = v.d, edit = svdEdit(v), kids = svgEls(d.good.svg), ti = kids.find((n) => n.tag === 'title'), de = kids.find((n) => n.tag === 'desc'), sa = v.sa || {};
  const field = (w, n, label, ph) => {
    const deep = n && svgEls(n).length, val = sa[w] !== undefined ? sa[w] : n ? svgText(n).trim() : '', ro = !edit || deep;
    const ctl = w === 't'
      ? `<input type="text" class="svd-in" id="svga-${w}" data-svga="${w}" value="${esc(val)}" placeholder="${ph}" spellcheck="true" autocomplete="off"${ro ? ' readonly' : ''}>`
      : `<textarea class="svd-in" id="svga-${w}" data-svga="${w}" rows="3" placeholder="${ph}" spellcheck="true"${ro ? ' readonly' : ''}>${esc(val)}</textarea>`;
    return `<div class="svd-f svd-wide" data-k="svg-a11y-${w}"><label for="svga-${w}">${label}</label>${ctl}${deep ? '<small>Ha delle parti con un loro stile: si cambia nel sorgente.</small>' : ''}</div>`;
  };
  return [(ti ? 1 : 0) + (de ? 1 : 0) || '', (edit ? '' : svdNote(v, 'svg-a11y', 'view'))
    + field('t', ti, 'Titolo', 'Nessun titolo') + field('d', de, 'Descrizione', 'Che cosa mostra il disegno, in una o due frasi')
    + '<p class="svd-hint" data-k="svg-a11y-p">Chi usa un lettore di schermo sente il titolo e la descrizione al posto del disegno. Nel file sono <code>&lt;title&gt;</code> e <code>&lt;desc&gt;</code>.</p>'];
}
function svaSet(v, w, raw) {
  if (!svdEdit(v)) return;
  const d = v.d, tag = w === 't' ? 'title' : 'desc', kids = svgEls(d.good.svg), i = kids.findIndex((n) => n.tag === tag), n = kids[i], s = raw.trim();
  if (n && svgEls(n).length) return;
  if ((n ? svgText(n).trim() : '') === s) return;
  const label = w === 't' ? `${!s ? 'Tolto' : n ? 'Cambiato' : 'Aggiunto'} il titolo` : `${!s ? 'Tolta' : n ? 'Cambiata' : 'Aggiunta'} la descrizione`;
  svkCommit(v, label, () => {
    if (n && !s) { svgRemove(d, [i]); return svdShift(v, i + 1, -1); }
    if (n) { svgSetText(d, [i], s); return v.sel; }
    /* il titolo va per primo; la descrizione subito dopo il titolo, se c'è */
    const root = d.good.svg, all = svgEls(root), ti = all.findIndex((x) => x.tag === 'title'), first = all[0];
    const ind = first ? svgIndent(d.src, first.s) : `${svgIndent(d.src, root.s)}  `, mk = `<${tag}>${svgEscT(s)}</${tag}>`;
    if (w === 'd' && ti >= 0) { svgInsert(d, [], mk, [ti]); return svdShift(v, ti + 1, 1); }
    svgSplice(d, [{ a: root.oe, b: root.oe, t: `\n${ind}${mk}` }]); return svdShift(v, 0, 1);
  }, { struct: true });
}

/* ——— i gesti nei riquadri del disegno ——— */
const svdOf = (e) => { const p = FOCUS; return p && p.svg && e.target.closest && e.target.closest('.box[data-box^="svg-"]') ? p.svg : null; };
stackEl.addEventListener('click', (e) => {
  const v = svdOf(e); if (!v) return; const t = e.target; let x;
  if (t.closest('[data-svd-go]')) { svsShowError(v); return; }
  if ((x = t.closest('.svd-step .st-b'))) { svdStep(v, x.closest('.svd-step'), Number(x.dataset.svdB), e.shiftKey); return; }
  if ((x = t.closest('[data-svd-c]'))) { svdPaint(v, x.dataset.svdC, x.dataset.c); return; }
  if ((x = t.closest('[data-svd-font]'))) { svdFontMenu(v, x, e.detail === 0); return; }
  if (t.closest('[data-svl-new]')) { svlNew(v); return; }
  if ((x = t.closest('[data-svh]'))) { svhGo(v, x.dataset.svh); return; }
  const row = t.closest('[data-svl]'); if (!row || t.closest('.row-edit')) return;
  if (t.closest('[data-svl-eye]')) { svlToggle(v, row.dataset.svl, 'eye'); return; }
  if (t.closest('[data-svl-lock]')) { svlToggle(v, row.dataset.svl, 'lock'); return; }
  if (!row.hasAttribute('data-layer') && (e.shiftKey || e.ctrlKey || e.metaKey) && svdEdit(v)) {
    const p = svvP(row.dataset.svl); svvSelect(v, svvHas(v, p) ? v.sel.filter((q) => svvK(q) !== svvK(p)) : [...v.sel, p]); return;
  }
  svlPick(v, row.dataset.svl);
});
stackEl.addEventListener('dblclick', (e) => { const v = svdOf(e); if (!v) return; const row = e.target.closest('[data-svl]'); if (row && e.target.closest('.row-name')) svlRename(v, row.dataset.svl); });
stackEl.addEventListener('contextmenu', (e) => {
  const v = svdOf(e); if (!v) return; const row = e.target.closest('[data-svl]'); if (!row || !svdEdit(v) || e.target.closest('.row-edit')) return;
  e.preventDefault(); row.focus({ preventScroll: true }); svlMenu(v, row, { x: e.clientX, y: e.clientY });
});
stackEl.addEventListener('input', (e) => {
  const v = svdOf(e); if (!v) return; const t = e.target;
  if (t.id === 'svgl-ren' && v.ren) v.ren.val = t.value;
  else if (t.matches('.svd-step .st-v')) { v.sd = { sel: t.dataset.sel, k: t.closest('.svd-step').dataset.svd, val: t.value }; t.closest('.svd-step').removeAttribute('data-bad'); t.removeAttribute('aria-invalid'); }
  else if (t.dataset.svga) { v.sa = { ...(v.sa || {}), [t.dataset.svga]: t.value }; }
});
/* uscire da un campo lo scrive; ma se il fuoco torna subito a un campo con lo stesso id, era solo la barra che si ridisegnava */
stackEl.addEventListener('focusout', (e) => {
  const v = svdOf(e); if (!v) return; const t = e.target, id = t.id, val = t.value;
  if (id !== 'svgl-ren' && !t.matches('.svd-step .st-v') && !t.dataset.svga) return;
  setTimeout(() => {
    const a = document.activeElement; if (a && a.id === id && a !== t) return;
    if (id === 'svgl-ren') { if (v.ren) { v.ren.val = val; svlRenameEnd(v, true, false); } }
    else if (t.dataset.svga) { const w = t.dataset.svga; if (v.sa) delete v.sa[w]; svaSet(v, w, val); }
    else if (t.isConnected) svdCommit(v, t);
    else if (v.sd && v.sd.sel === svdSelKey(v)) { const k = v.sd.k, x = svdParse(v.sd.val); v.sd = null; if (x !== null) svdApply(v, k, x); }
  }, 0);
});
stackEl.addEventListener('keydown', (e) => {
  const v = svdOf(e); if (!v) return; const t = e.target, mod = e.ctrlKey || e.metaKey;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (t.id === 'svgl-ren') {
    if (e.key === 'Enter') { stop(); svlRenameEnd(v, true); } else if (e.key === 'Escape') { stop(); svlRenameEnd(v, false); }
    return;
  }
  if (t.matches('.svd-step .st-v')) {
    const n = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (n) { stop(); svdStep(v, t.closest('.svd-step'), Math.sign(n), e.shiftKey || Math.abs(n) === 10); }
    else if (e.key === 'Enter') { stop(); svdCommit(v, t); }
    else if (e.key === 'Escape' && t.value !== t.dataset.was) { stop(); v.sd = null; t.value = t.dataset.was; t.closest('.svd-step').removeAttribute('data-bad'); t.removeAttribute('aria-invalid'); t.select(); }
    return;
  }
  if (t.dataset && t.dataset.svga) {
    if ((e.key === 'Enter' && (t.tagName === 'INPUT' || mod))) { stop(); const w = t.dataset.svga; if (v.sa) delete v.sa[w]; svaSet(v, w, t.value); }
    else if (e.key === 'Escape' && v.sa && v.sa[t.dataset.svga] !== undefined) { stop(); delete v.sa[t.dataset.svga]; renderStack(false); }
    return;
  }
  if (t.closest('input, textarea')) return;
  /* fuori dai campi, Ctrl Z e Ctrl Y valgono per il disegno, come sulla scena */
  if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y') && v.mode === 'modifica') { stop(); if (e.key.toLowerCase() === 'y' || e.shiftKey) svkRedo(v); else svkUndo(v); return; }
  const row = t.closest('[data-svl], [data-svh]'); if (!row) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const all = $$('[data-svl], [data-svh][tabindex]', row.closest('.box')), i = all.indexOf(row), to = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
    stop(); if (to) to.focus({ preventScroll: false }); return;
  }
  if (!row.dataset.svl || t !== row) return;
  if (e.key === 'F2') { stop(); svlRename(v, row.dataset.svl); }
  else if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) { stop(); svlMenu(v, row, null); }
  else if (e.key === 'Delete' && row.hasAttribute('data-layer')) { stop(); svlDelete(v, row.dataset.svl); }
});

/* all'avvio: la riga del disegno nell'albero e nello scambiatore dice livelli e misure lette dal file */
for (const id in SVG_FILES) if (N[id]) N[id].info = svgInfo(id);
