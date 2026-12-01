/* ——— docx-cmd.js · v31: i comandi del documento sul modello ———
   Ogni comando cambia il modello (docx-model.js) dentro `dxDo`, che prende l'istantanea per Annulla e chiede di ridisegnare.
   Niente DOM modificabile: il testo vive nel modello, la barra, la barretta sulla selezione e le scorciatoie chiamano queste
   funzioni. Nell'app è il motore (il worker WordCraft) a fare le stesse operazioni; qui le fa il JS fedele. */

const dxBack = (d) => dxFocus(d);
/* si può cambiare? Un file che si legge soltanto, o la modalità Lettura, lo dicono con un avviso */
function dxCan(d) {
  if (d.ro) { toast(DX_RO); return false; }
  if (d.mode === 'lettura') { toast(DX_LOOK); return false; }
  return true;
}
const dxScrollTo = (d, pg, y) => d.scroll.scrollTo({ top: Math.max(0, (d.top[pg] + y) * d.u + d.stage.offsetTop - 24), behavior: reduced() ? 'auto' : 'smooth' });
/* andare a un titolo (dal sommario, dal pannello Struttura): la pagina scorre, il cursore va all'inizio del titolo */
function dxGo(d, head) {
  if (!head) return; if (d.hf) dxHFOff(d);
  dxScrollTo(d, head.pg, head.y);
  const pos = dxPeer(d, 'body', head.p, 1); if (pos) dxSetSel(d, pos, pos, { reveal: false });
  dxFocus(d);
}

/* ——— il formato dei caratteri ———
   Con una selezione cambia il testo scelto; col cursore fermo vale per ciò che si scrive dopo (`d.pend`), come in Word */
function dxIsOn(d, k) {
  const [a, f] = dxRange(d);
  if (dxSameP(a, f)) { const par = dxPar(d, a); return !!(par && par.k === 'p' && dxEff(d, par, dxTypeProps(d, a))[k]); }
  return dxAll(d, a, f, (r, p) => !!dxEff(d, p, r)[k]);
}
function dxFmt(d, k, v) {
  if (v === undefined) v = !dxIsOn(d, k);
  if (v === '') v = null;
  const [a, f] = dxRange(d);
  if (dxSameP(a, f)) {
    if (!dxCan(d)) return;
    const p = { ...(d.pend || {}), [k]: v };
    if (k === 'sub' && v) delete p.sup; if (k === 'sup' && v) delete p.sub;
    d.pend = p; d.join = null; dxChanged(d, { model: false });
  } else dxDo(d, () => dxFmtRange(d, a, f, k, v));
  dxFocus(d);
}
const dxInk = (d, c) => { if (c) d.lastInk = c; dxFmt(d, 'c', c || null); };
const dxHl = (d, c) => { if (c) d.lastHl = c; dxFmt(d, 'hl', c || null); };
const dxSetSize = (d, pt) => dxFmt(d, 'z', clamp(Math.round(Number(pt) * 2) / 2, 6, 96));
const dxSizeStep = (d, dir) => { const z = (d.st && d.st.size) || 11; dxSetSize(d, dir > 0 ? DX_SIZES.find((n) => n > z) || 96 : [...DX_SIZES].reverse().find((n) => n < z) || 6); };
const dxSetFont = (d, name) => dxFmt(d, 'f', name);

/* ——— il formato dei paragrafi: vale per tutti i paragrafi toccati dalla selezione ——— */
function dxBlockSet(d, fn) {
  const [a, f] = dxRange(d);
  dxDo(d, () => { for (const par of dxParsIn(d, a, f)) fn(par, dxStyle(d, par.st)); });
  dxFocus(d);
}
/* uguale allo stile: la chiave si toglie, così il paragrafo segue lo stile se lo stile cambia */
const dxAlign = (d, al) => dxBlockSet(d, (p, s) => { if ((s.al || 'left') === al) delete p.al; else p.al = al; });
const dxSpacing = (d, ls) => dxBlockSet(d, (p, s) => { if ((s.ls || 1) === ls) delete p.ls; else p.ls = ls; });
function dxIndent(d, dir) {
  dxBlockSet(d, (p) => {
    if (p.list) p.list = { ...p.list, lv: clamp((p.list.lv || 0) + dir, 0, 8) };
    else { const v = clamp((p.ind || 0) + dir, 0, 6); if (v) p.ind = v; else delete p.ind; }
  });
}
function dxList(d, t) {
  const [a, f] = dxRange(d), off = dxParsIn(d, a, f).every((p) => p.list && p.list.t === t);
  dxBlockSet(d, (p, s) => { if (off) delete p.list; else { p.list = { t, lv: p.list ? p.list.lv || 0 : 0 }; if (s.lvl) p.st = 'p'; } });
}
/* Cancella formattazione: il testo torna come lo vuole il suo stile (il link resta: è un collegamento, non un vestito) */
function dxClear(d) {
  let [a, f] = dxRange(d);
  if (dxSameP(a, f)) { const par = dxPar(d, a); if (!par || par.k !== 'p') return; a = { ...a, o: 0 }; f = { ...a, o: dxPLen(par) }; }
  dxDo(d, () => {
    for (const k of DX_RKEYS) if (k !== 'link') dxFmtRange(d, a, f, k, null);
    for (const par of dxParsIn(d, a, f)) { delete par.al; delete par.ls; delete par.ind; }
  });
  dxFocus(d);
}

/* ——— gli stili ——— */
const dxSetStyle = (d, st) => dxBlockSet(d, (p) => { p.st = st; if (d.styles[st] && d.styles[st].lvl) delete p.list; });
/* l'aspetto di uno stile, per la galleria e per l'anteprima del modulo; sulla carta scura il colore si schiarisce */
function dxStyleCss(d, e, big) {
  const c = e.c ? (isDark() ? ofNight(e.c) : e.c) : '';
  return `font-family:${dxFontRow(e.f || 'Cambria')[1]};font-size:${clamp((e.z || 11) * (big ? 1.333 : 1.1), 11, big ? 30 : 19).toFixed(1)}px;font-weight:${e.b || (e.w || 400) >= 600 ? 700 : 400};font-style:${e.i ? 'italic' : 'normal'}${c ? `;color:${c}` : ''}${e.caps ? ';text-transform:uppercase;letter-spacing:.04em' : ''}`;
}
function dxStyleMenu(d, b) {
  const cur = (d.st && d.st.style) || 'p', cs = d.styles[cur] || d.styles.p;
  const items = Object.entries(d.styles).filter(([, s]) => !s.hide).map(([k, s]) => ({ t: s.name, check: k === cur, style: dxStyleCss(d, dxStyle(d, k), false), run: () => dxSetStyle(d, k) }));
  ofList(b, [...items, '-', { t: `Modifica lo stile «${cs.name}»…`, cls: 'dx-stl-x', run: () => dxStyleForm(d, b, cur) }, { t: 'Nuovo stile dal testo scelto…', cls: 'dx-stl-x', run: () => dxStyleForm(d, b, null) }], { label: 'Stili', w: 260, cls: 'dx-stl', back: () => dxBack(d) });
}
/* il modulo di uno stile: cambiarlo cambia tutti i paragrafi che lo usano; «nuovo» lo crea dal testo sotto il cursore */
function dxStyleForm(d, b, key) {
  if (!dxCan(d)) return;
  const par = dxPar(d, d.sel.f), ps = par && par.k === 'p' ? par : dxP('p', ['']), e = dxEff(d, ps, dxTypeProps(d, d.sel.f)), sty = dxStyle(d, ps.st);
  const src = key ? dxStyle(d, key) : { ...sty, f: e.f, z: e.z, b: e.b, i: e.i, c: e.c, sb: ps.sb ?? sty.sb, sa: ps.sa ?? sty.sa, ls: ps.ls ?? sty.ls };
  const v = { name: key ? d.styles[key].name : 'Stile nuovo', f: src.f || 'Cambria', z: src.z || 11, b: !!src.b || (src.w || 400) >= 600, i: !!src.i, caps: !!src.caps, c: src.c || '', sb: src.sb || 0, sa: src.sa || 0, ls: src.ls || 1, next: src.next || '' };
  const colors = [['', 'Automatico'], ...OF_INK.slice(0, 9).map(([n, c]) => [c, n])]; if (v.c && !colors.some(([c]) => c === v.c)) colors.push([v.c, 'Colore dello stile']);
  const spac = [...new Set([...DX_SPACINGS, v.ls])].sort((x, y) => x - y), opt = (val, t, on) => `<option value="${esc(String(val))}"${on ? ' selected' : ''}>${esc(t)}</option>`;
  const others = Object.entries(d.styles).filter(([k, s]) => !s.hide && k !== key);
  ofPop(b, (el) => {
    el.classList.add('of-form', 'dx-stf');
    el.innerHTML = `<div class="dx-stf-pv" aria-hidden="true"><span>Il testo di prova, nello stile scelto.</span></div>`
      + `<label>Nome<input class="of-in" data-v="name" type="text" value="${esc(v.name)}" spellcheck="false"></label>`
      + `<div class="dx-stf-row"><label class="grow">Carattere<select class="dx-sel" data-v="f">${DX_FONTS.map(([n]) => opt(n, n, n === v.f)).join('')}${DX_FONTS.some(([n]) => n === v.f) ? '' : opt(v.f, v.f, true)}</select></label>`
      + `<label class="dx-stf-n">Dimensione<input class="of-in" data-v="z" type="number" min="6" max="96" step="0.5" value="${v.z}"></label></div>`
      + `<div class="dx-seg" role="group" aria-label="Aspetto"><button type="button" class="dx-segb" data-t="b" aria-pressed="${v.b}" aria-label="Grassetto" data-tip="Grassetto"><b>G</b></button><button type="button" class="dx-segb" data-t="i" aria-pressed="${v.i}" aria-label="Corsivo" data-tip="Corsivo"><i>C</i></button><button type="button" class="dx-segb" data-t="caps" aria-pressed="${v.caps}" aria-label="Tutto maiuscolo" data-tip="Tutto maiuscolo"><span class="dx-caps">Aa</span></button></div>`
      + `<div class="dx-stf-c" role="radiogroup" aria-label="Colore">${colors.map(([c, n]) => `<button type="button" role="radio" aria-checked="${c === v.c}" tabindex="${c === v.c ? 0 : -1}" data-c="${c}" aria-label="${esc(n)}" data-tip="${esc(n)}"><i style="--c:${c || 'var(--ink)'}"${c ? '' : ' data-auto'}></i></button>`).join('')}</div>`
      + `<div class="dx-stf-row"><label class="dx-stf-n">Spazio prima<input class="of-in" data-v="sb" type="number" min="0" max="200" step="1" value="${v.sb}"></label><label class="dx-stf-n">Spazio dopo<input class="of-in" data-v="sa" type="number" min="0" max="200" step="1" value="${v.sa}"></label><label class="grow">Interlinea<select class="dx-sel" data-v="ls">${spac.map((x) => opt(x, String(x).replace('.', ','), x === v.ls)).join('')}</select></label></div>`
      + `<label>Stile successivo<select class="dx-sel" data-v="next">${opt('', 'Lo stesso', !v.next)}${others.map(([k, s]) => opt(k, s.name, k === v.next)).join('')}</select></label>`
      + `<div class="of-row">${key ? '<button type="button" class="of-btn" data-x="pick">Aggiorna dal testo scelto</button>' : ''}<span class="grow"></span><button type="button" class="of-btn" data-x="no">Annulla</button><button type="button" class="of-btn go" data-x="ok">Salva</button></div>`;
    const pv = $('.dx-stf-pv span', el), field = (k) => $(`[data-v="${k}"]`, el);
    const paint = () => { pv.setAttribute('style', dxStyleCss(d, v, true)); pv.parentElement.style.setProperty('--sb', clamp(v.sb, 0, 18)); pv.parentElement.style.setProperty('--sa', clamp(v.sa, 0, 18)); };
    const read = () => { v.name = field('name').value.trim(); v.f = field('f').value; v.z = clamp(Number(field('z').value) || 11, 6, 96); v.sb = clamp(Number(field('sb').value) || 0, 0, 200); v.sa = clamp(Number(field('sa').value) || 0, 0, 200); v.ls = Number(field('ls').value) || 1; v.next = field('next').value; paint(); };
    const pickColor = (btn) => { for (const x of $$('[role="radio"]', el)) { const on = x === btn; x.setAttribute('aria-checked', String(on)); x.tabIndex = on ? 0 : -1; } v.c = btn.dataset.c; paint(); };
    el.addEventListener('input', read); el.addEventListener('change', read);
    el.addEventListener('click', (ev) => {
      const t = ev.target.closest('[data-t]'), c = ev.target.closest('[data-c]'), x = ev.target.closest('[data-x]');
      if (t) { v[t.dataset.t] = !v[t.dataset.t]; t.setAttribute('aria-pressed', String(v[t.dataset.t])); paint(); }
      else if (c) pickColor(c);
      else if (x && x.dataset.x === 'no') { ofPopOff(); dxBack(d); }
      else if (x && x.dataset.x === 'pick') {   /* lo stile prende il vestito del testo sotto il cursore */
        Object.assign(v, { f: e.f, z: e.z, b: e.b, i: e.i, c: e.c || '' }); field('f').value = v.f; field('z').value = v.z;
        for (const k of ['b', 'i']) $(`[data-t="${k}"]`, el).setAttribute('aria-pressed', String(v[k]));
        const cb = $(`[data-c="${v.c}"]`, el); if (cb) pickColor(cb); else paint();
      } else if (x && x.dataset.x === 'ok') save();
    });
    $('.dx-stf-c', el).addEventListener('keydown', (ev) => {
      const dd = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[ev.key]; if (!dd) return; ev.preventDefault();
      const l = $$('[role="radio"]', el), i = l.findIndex((x) => x.getAttribute('aria-checked') === 'true'), n = l[(i + dd + l.length) % l.length]; pickColor(n); n.focus();
    });
    el.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.matches('input')) { ev.preventDefault(); save(); } });
    const save = () => {
      read(); let name = v.name || 'Stile nuovo';
      const taken = (n) => Object.entries(d.styles).some(([k, s]) => k !== key && s.name.toLowerCase() === n.toLowerCase());
      for (let n = 2, base = name; taken(name); n++) name = `${base} ${n}`;
      ofPopOff();
      const [a, f] = dxRange(d);
      dxDo(d, () => {
        const k = key || dxNewId(d, 's'), s = { ...(d.styles[k] || { base: 'p' }) };
        Object.assign(s, { name, f: v.f, z: v.z, b: v.b, i: v.i, caps: v.caps, c: v.c, sb: v.sb, sa: v.sa, ls: v.ls });
        if (!v.b && (s.w || 0) >= 600) s.w = 400;
        if (v.next && v.next !== k) s.next = v.next; else delete s.next;
        d.styles[k] = s;
        if (!key) for (const p of dxParsIn(d, a, f)) p.st = k;
      });
      dxFocus(d);
      toast(key ? `Lo stile <b>${esc(name)}</b> è cambiato in tutto il documento.` : `Lo stile <b>${esc(name)}</b> è pronto: lo trovi nella galleria degli stili.`, { action: 'Annulla', run: () => dxUndo(d, -1), valid: dxValid(d) });
    };
    paint();
  }, { label: key ? `Stile «${v.name}»` : 'Nuovo stile', focus: 'input', back: () => dxBack(d), cls: 'dx-stf-pop' });
}

/* ——— i blocchi: tabella e sommario entrano fra due paragrafi; a metà riga il paragrafo si divide ——— */
function dxPutBlock(d, a, blk) {
  const st = d.S.body, par = st[a.p];
  const at = par.k === 'p' && a.o > 0 ? dxSplit(d, a).p : a.p;
  st.splice(at, 0, blk);
  if (!st[at + 1] || st[at + 1].k !== 'p') st.splice(at + 1, 0, dxP('p', ['']));   /* dopo un blocco c'è sempre un paragrafo dove scrivere */
  return at;
}
/* dove si può mettere un blocco o una nota: il testo della pagina (il corpo); una nota anche in una cella o in una casella */
const dxBodyOnly = (d, what) => { if (d.sel.f.s === 'body') return true; toast(`${what} va nel testo della pagina: porta lì il cursore.`); return false; };
const dxNoteOK = (s) => s === 'body' || dxIsCell(s) || s.startsWith('tb:');
const dxIsNote = (s) => /^(fn|en):/.test(s);

/* ——— le tabelle ——— */
function dxTablePick(d, b) {
  if (!dxCan(d) || !dxBodyOnly(d, 'Una tabella')) return;
  ofPop(b, (el) => {
    el.classList.add('of-tg'); el.innerHTML = `<div class="of-tgg" role="grid" aria-label="Righe e colonne">${'<i></i>'.repeat(48)}</div><div class="of-tgs">Passa sopra per scegliere</div>`;
    const cells = $$('i', el), say = $('.of-tgs', el); let r = 0, c = 0;
    const mark = (i) => { r = Math.floor(i / 8) + 1; c = i % 8 + 1; cells.forEach((x, j) => x.toggleAttribute('data-on', Math.floor(j / 8) < r && j % 8 < c)); say.textContent = `${r} ${r === 1 ? 'riga' : 'righe'} × ${c} ${c === 1 ? 'colonna' : 'colonne'}`; };
    el.addEventListener('pointermove', (e) => { const i = cells.indexOf(e.target); if (i >= 0) mark(i); });
    el.addEventListener('click', (e) => { if (cells.includes(e.target)) { ofPopOff(); dxInsertTable(d, r, c); } });
    el.addEventListener('keydown', (e) => { const dd = { ArrowRight: [0, 1], ArrowLeft: [0, -1], ArrowDown: [1, 0], ArrowUp: [-1, 0] }[e.key]; if (dd) { e.preventDefault(); mark((clamp(r - 1 + dd[0], 0, 5)) * 8 + clamp(c - 1 + dd[1], 0, 7)); } else if (e.key === 'Enter' && r) { ofPopOff(); dxInsertTable(d, r, c); } });
    mark(18);
  }, { label: 'Inserisci tabella', focus: false, back: () => dxBack(d) });
}
function dxInsertTable(d, rows, cols) {
  if (!dxBodyOnly(d, 'Una tabella')) return;
  dxDo(d, () => {
    let [a, f] = dxRange(d); if (!dxSameP(a, f)) f = dxDelRange(d, a, f);   /* la tabella prende il posto del testo scelto */
    const id = dxNewId(d, 't');
    const grid = Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => { const k = `c:${id}:${r}:${c}`; d.S[k] = [dxP('tab', [''])]; return k; }));
    dxPutBlock(d, f, { k: 'tbl', id, head: 0, cols: Array(cols).fill(1 / cols), bord: 'grid', shd: {}, rows: grid });
    const c0 = { s: grid[0][0], p: 0, o: 0 }; d.sel = { a: c0, f: c0 };
  }, { animate: true });
  dxFocus(d);
}
/* una cella nuova prende il vestito della cella accanto (stile, allineamento, carattere); `plain` quando la riga nuova
   esce dall'intestazione: lì il grassetto dell'intestazione non deve seguirla */
function dxCellLike(story, plain) {
  if (plain) return [dxP('tab', [''])];
  const p0 = (story || []).find((b) => b.k === 'p') || dxP('tab', ['']), look = dxLook(p0.runs.find((r) => !r.a) || {}); delete look.link;
  return [{ k: 'p', ...dxPProps(p0), runs: [{ ...look, t: '' }] }];
}
/* la tabella cambia forma: le celle si rinumerano (c:<tabella>:<riga>:<colonna>) e le loro storie le seguono */
function dxTblEdit(d, c, edit) {
  const t = c.t, grid = t.rows.map((row) => row.map((k) => d.S[k])), shd = t.rows.map((_, r) => (t.shd && t.shd[r]) || null);
  for (const row of t.rows) for (const k of row) delete d.S[k];
  edit(grid, shd);
  t.rows = grid.map((row, r) => row.map((story, cc) => { const k = `c:${t.id}:${r}:${cc}`; d.S[k] = story; return k; }));
  t.shd = {}; shd.forEach((x, r) => { if (x) t.shd[r] = x; });
}
function dxTableOp(d, op, col) {
  const c = dxCellAt(d, d.sel.f.s); if (!c) return;
  dxDo(d, () => {
    const t = c.t, R = t.rows.length, C = t.rows[0].length;
    if (op === 'del-tbl' || (op === 'del-row' && R === 1) || (op === 'del-col' && C === 1)) {   /* l'ultima riga o colonna porta via la tabella */
      for (const row of t.rows) for (const k of row) delete d.S[k];
      const st = d.S[c.s]; st.splice(c.p, 1);
      if (!st[c.p] || st[c.p].k !== 'p') st.splice(c.p, 0, dxP('p', ['']));
      const at = { s: c.s, p: c.p, o: 0 }; d.sel = { a: at, f: at }; return;
    }
    let to = [c.r, c.c];
    dxTblEdit(d, c, (grid, shd) => {
      if (op === 'tr-a' || op === 'tr-b') {
        /* la riga nuova è d'intestazione se nasce fra righe d'intestazione; colore e vestito li copia solo dalla stessa zona */
        const r = op === 'tr-a' ? c.r : c.r + 1, inHead = r < t.head, same = inHead === c.r < t.head;
        grid.splice(r, 0, grid[c.r].map((story) => dxCellLike(story, !same))); shd.splice(r, 0, same ? shd[c.r] : null);
        if (inHead) t.head++; to = [r, c.c];
      } else if (op === 'tc-l' || op === 'tc-r') {
        const cc = op === 'tc-l' ? c.c : c.c + 1; for (const row of grid) row.splice(cc, 0, dxCellLike(row[c.c]));
        const half = t.cols[c.c] / 2; t.cols.splice(c.c, 1, half, half); to = [c.r, cc];
      } else if (op === 'del-row') {
        grid.splice(c.r, 1); shd.splice(c.r, 1); if (c.r < t.head) t.head--; to = [Math.min(c.r, grid.length - 1), c.c];
      } else if (op === 'del-col') {
        for (const row of grid) row.splice(c.c, 1); const w = t.cols.splice(c.c, 1)[0]; t.cols[c.c > 0 ? c.c - 1 : 0] += w; to = [c.r, Math.min(c.c, t.cols.length - 1)];
      }
    });
    if (col != null) to[1] = col;
    const at = { s: `c:${t.id}:${to[0]}:${to[1]}`, p: 0, o: 0 }; d.sel = { a: at, f: at };
  }, { animate: true });
  dxFocus(d);
}
/* Tab in una tabella: la cella dopo, col suo testo scelto; dopo l'ultima nasce una riga nuova */
function dxCellStep(d, dir) {
  const c = dxCellAt(d, d.sel.f.s); if (!c) return;
  const cells = c.t.rows.flat(), i = cells.indexOf(d.sel.f.s) + dir;
  if (i < 0) return;
  if (i >= cells.length) { if (!dxCan(d)) return; dxTableOp(d, 'tr-b', 0); return; }
  const k = cells[i]; dxSetSel(d, { s: k, p: 0, o: 0 }, dxEnd(d, k));
}

/* ——— note, sommario, interruzioni, numero di pagina ——— */
function dxInsertNote(d, kind = 'fn') {
  if (!dxCan(d)) return;
  if (!dxNoteOK(d.sel.f.s)) { toast('Una nota si mette nel testo, non qui: porta il cursore dove va il suo numero.'); return; }
  dxDo(d, () => {
    const [, f] = dxRange(d), id = dxNewId(d, 'n'), s = `${kind}:${id}`;
    d.S[s] = [dxP('fn', [''])]; dxInsAtom(d, f, dxAtom(kind, id));
    const at = { s, p: 0, o: 0 }; d.sel = { a: at, f: at };
  });
  toast(kind === 'fn' ? 'Scrivi la nota a piè di pagina. Esc ti riporta al testo.' : 'Scrivi la nota di chiusura, in fondo al documento. Esc ti riporta al testo.');
  dxFocus(d);
}
/* Esc dentro una nota: il cursore torna subito dopo il suo numero nel testo */
function dxNoteBack(d) {
  const [k, id] = d.sel.f.s.split(':'); let to = null;
  dxWalk(d, (par, s, p) => { if (to) return; let o = 0; for (const r of par.runs) { if (r.a === k && r.id === id) { to = { s, p, o: o + 1 }; return; } o += r.t.length; } });
  if (to) dxSetSel(d, to);
}
function dxInsertToc(d) {
  if (!dxCan(d)) return;
  if (d.S.body.some((b) => b.k === 'toc')) {
    for (const pg of (d.L ? d.L.pages : [])) { const it = pg.items.find((x) => x.k === 'tocbox'); if (it) { dxScrollTo(d, pg.i, it.y); break; } }
    toast('Il sommario c\'è già: si aggiorna da solo quando cambi un titolo.'); return;
  }
  if (!dxBodyOnly(d, 'Il sommario')) return;
  dxDo(d, () => { const [, f] = dxRange(d), at = dxPutBlock(d, f, { k: 'toc' }), pos = { s: 'body', p: at + 1, o: 0 }; d.sel = { a: pos, f: pos }; }, { animate: true });
  if (!d.S.body.some((b) => b.k === 'p' && dxStyle(d, b.st).lvl)) toast('Il sommario elenca i titoli: dai lo stile Titolo 1, 2 o 3 ai paragrafi che vuoi vederci.');
  dxFocus(d);
}
function dxInsertBreak(d) {
  if (!dxCan(d) || !dxBodyOnly(d, 'L\'interruzione di pagina')) return;
  dxDo(d, () => {
    let [a, f] = dxRange(d); if (!dxSameP(a, f)) a = dxDelRange(d, a, f);
    const n = dxSplit(d, a); d.S.body[n.p].pb = true; d.sel = { a: n, f: n };
  }, { animate: true });
  dxFocus(d);
}
function dxInsertPnum(d) {
  if (!dxCan(d)) return;
  dxDo(d, () => { const [, f] = dxRange(d), at = dxInsAtom(d, f, { a: 'pg' }); d.sel = { a: at, f: at }; });
  dxFocus(d);
}

/* ——— gli oggetti: immagine, disegno del vault, forma, casella di testo, formula ———
   Un oggetto è un segnaposto (￼) nel suo paragrafo, l'«ancora», più la sua scheda in `d.objs`. In linea sta nella riga come
   una lettera grande; «quadrato» e «sopra e sotto» spostano il testo; «davanti» resta sopra il testo senza spostarlo, «dietro» sotto (come l'evidenziatore a mano). */
const DX_SHAPES = [['rect', 'Rettangolo', 'sh-rect'], ['round', 'Rettangolo arrotondato', 'sh-round'], ['ellipse', 'Ellisse', 'sh-ellipse'], ['line', 'Linea', 'sh-line'], ['arrow', 'Freccia', 'sh-arrow'], ['star', 'Stella', 'sh-star']];
const DX_WRAPS = [['inline', 'In linea col testo', 'wrap-inline'], ['square', 'Quadrato: il testo gli gira attorno', 'wrap-square'], ['topbot', 'Sopra e sotto: il testo salta l\'oggetto', 'wrap-topbot'], ['front', 'Davanti al testo', 'wrap-front'], ['behind', 'Dietro al testo: il testo gli passa sopra', 'wrap-behind']];
function dxObjNew(d, ob, o = {}) {
  if (!dxCan(d)) return null;
  const s = d.sel.f.s; if (s !== 'body' && ob.wrap !== 'inline') ob.wrap = 'inline';   /* fuori dal corpo (celle, note, caselle) un oggetto sta in linea */
  const id = dxNewId(d, 'o');
  dxDo(d, () => {
    const [, f] = dxRange(d); d.objs[id] = ob; if (o.story) d.S[`tb:${id}`] = o.story;
    const at = dxInsAtom(d, f, dxAtom('obj', id)); const pos = o.story ? { s: `tb:${id}`, p: 0, o: 0 } : at; d.sel = { a: pos, f: pos };
  }, { animate: true });
  if (!o.story) dxObjPick(d, id);
  dxFocus(d);
  return id;
}
function dxInsertObj(d, src) {
  const m = /viewBox="[-\d.]+[ ,]+[-\d.]+[ ,]+([\d.]+)[ ,]+([\d.]+)"/.exec(svgStatic(src, 'dx-svg') || ''), vw = m ? +m[1] : 4, vh = m ? +m[2] : 3;
  let w = 220, h = Math.round((w * vh) / vw); if (h > 320) { h = 320; w = Math.round((h * vw) / vh); }
  dxObjNew(d, { k: 'svg', src, wrap: 'inline', w, h, alt: N[src] ? N[src].t.replace(/\.svg$/i, '') : '' });
}
const dxInsertShape = (d, shape) => dxObjNew(d, { k: 'sh', shape, c: '#2563c9', fill: shape === 'line' || shape === 'arrow' ? '' : '#dce8f8', lw: 1.5, wrap: 'front', x: 24, y: 0, w: shape === 'line' || shape === 'arrow' ? 140 : 120, h: shape === 'line' || shape === 'arrow' ? 36 : 80 });
const dxInsertBox = (d) => dxCan(d) && dxBodyOnly(d, 'La casella di testo') && dxObjNew(d, { k: 'tb', wrap: 'square', x: 0, y: 0, w: 160, h: 0, fill: '#f6f1e6', line: '#cfc4ab' }, { story: [dxP('box', [''])] });
function dxInsertImg(d) {
  if (dxObjNew(d, { k: 'img', art: 'barche', wrap: 'square', x: 0, y: 0, w: 148, h: 111, alt: '', cap: '' })) toast('Immagine inserita: trascinala per spostarla, tira un angolo per cambiarne la misura. Il testo alternativo è nella sezione Oggetto.');
}
function dxInsertEq(d) {
  if (!dxObjNew(d, { k: 'eq', wrap: 'inline', src: 'a^2 + b^2 = c^2' })) return;
  requestAnimationFrame(() => requestAnimationFrame(() => dxEqEdit(d)));   /* il modulo si apre sulla cornice, quando è disegnata */
}
/* la prima riga le strutture (la frazione per prima, come in Word), la seconda i simboli; Δ, α, β, ≠ si scrivono (\\Delta…) */
const DX_EQ_KEYS = [['<span class="dx-eqfr"><i>a</i><i>b</i></span>', '\\frac{a}{b}', 'Frazione'], ['x²', '^{2}', 'Esponente'], ['xᵢ', '_{i}', 'Pedice'], ['√', '\\sqrt{x}', 'Radice'], ['∑', '\\sum_{i} ', 'Somma'], ['∫', '\\int ', 'Integrale'], ['π', '\\pi ', 'Pi greco'], ['×', '\\times ', 'Per'], ['±', '\\pm ', 'Più o meno'], ['≤', '\\le ', 'Minore o uguale'], ['≥', '\\ge ', 'Maggiore o uguale'], ['∞', '\\infty ', 'Infinito']];
/* la formula si scrive come in LaTeX e si vede cambiare mentre scrivi; Invio la chiude */
function dxEqEdit(d, b) {
  const id = d.obj, ob = id && d.objs[id]; if (!ob || ob.k !== 'eq' || !dxCan(d)) return;
  const at = b || d.$frame(); if (!at) return;
  const was = ob.src; if (d.hist[d.hi]) d.hist[d.hi].sel = structuredClone(d.sel);
  ofPop(at, (el) => {
    el.classList.add('of-form', 'dx-eqf');
    el.innerHTML = `<label>Formula<textarea class="of-in dx-eqi" rows="2" spellcheck="false">${esc(ob.src)}</textarea></label><div class="dx-eqk" role="group" aria-label="Simboli">${DX_EQ_KEYS.map(([t, ins, name]) => `<button type="button" class="dx-eqb" data-ins="${esc(ins)}" aria-label="${name}" data-tip="${name}">${t}</button>`).join('')}</div><p class="of-note">Si scrive come in LaTeX: <code>x^2</code> per l'esponente, <code>v_i</code> per il pedice, <code>\\frac{a}{b}</code> per la frazione, <code>\\sum</code> per la somma.</p>`;
    /* il campo cresce con la formula, fino a sei righe; oltre scorre */
    const ta = $('textarea', el), fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 6 * 19 + 16)}px`; };
    const put = () => { fit(); const o2 = d.objs[id]; if (o2) { o2.src = ta.value; dxChanged(d, { quiet: true }); } };
    ta.addEventListener('input', put);
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ofPopOff(); dxBack(d); } });
    /* un tasto con segnaposto ({a}): il pezzo scelto prima entra nel primo, e resta scelto il segnaposto seguente, da scrivere */
    el.addEventListener('click', (e) => {
      const k = e.target.closest('[data-ins]'); if (!k) return;
      const s0 = ta.selectionStart, s1 = ta.selectionEnd, sel = ta.value.slice(s0, s1), slots = (v) => [...v.matchAll(/\{([^{}]*)\}/g)]; let ins = k.dataset.ins;
      const ph = slots(ins); if (ph.length && sel) ins = ins.slice(0, ph[0].index + 1) + sel + ins.slice(ph[0].index + 1 + ph[0][1].length);
      ta.setRangeText(ins, s0, s1, 'end'); const nx = slots(ins)[ph.length && sel ? 1 : 0];
      if (nx) ta.setSelectionRange(s0 + nx.index + 1, s0 + nx.index + 1 + nx[1].length);
      ta.focus(); put();
    });
    const n = ta.value.length; ta.setSelectionRange(n, n); requestAnimationFrame(fit);
  }, { label: 'Formula', focus: 'textarea', back: () => dxBack(d), done: () => { const o2 = d.objs[id]; if (o2 && !o2.src.trim()) o2.src = was || 'x'; if (dxCommit(d)) dxChanged(d); } });
}
/* il testo alternativo: ciò che il lettore di schermo legge al posto dell'oggetto */
function dxObjAlt(d, b) {
  const id = d.obj, ob = id && d.objs[id]; if (!ob || !dxCan(d)) return;
  const what = ob.k === 'tb' ? 'della casella' : ob.k === 'sh' ? 'della forma' : ob.k === 'svg' ? 'del disegno' : 'dell\'immagine';
  ofPop(b, (el) => {
    el.classList.add('of-form'); el.innerHTML = `<label>Testo alternativo<textarea class="of-in" rows="3" spellcheck="true" placeholder="Che cosa mostra, in una o due frasi">${esc(ob.alt || '')}</textarea></label><p class="of-note">Lo leggono i lettori di schermo al posto ${what}. Lascialo vuoto se è solo decorazione.</p><div class="of-row"><span class="grow"></span><button type="button" class="of-btn go" data-x="ok">Fatto</button></div>`;
    const ta = $('textarea', el), ok = () => { const v = ta.value.trim(); ofPopOff(); const o2 = d.objs[id]; if (o2 && v !== (o2.alt || '')) dxDo(d, () => { if (v) o2.alt = v; else delete o2.alt; }); dxBack(d); };
    el.addEventListener('click', (e) => { if (e.target.closest('[data-x="ok"]')) ok(); });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ok(); } });
  }, { label: 'Testo alternativo', focus: 'textarea', back: () => dxBack(d) });
}
/* il colore di una forma o di una casella: contorno (c, line) o riempimento (fill) */
function dxObjColor(d, k, c) {
  const id = d.obj; if (!id || !d.objs[id]) return;
  dxDo(d, () => { const ob = d.objs[id]; if (c) ob[k] = c; else ob[k] = ''; });
}
function dxObjPick(d, id) {
  id = id || null; if (d.obj === id) return;
  if (!id && d.bar.section === 'obj') d.bar.setSection(d.secWas || 'home', true);   /* prima di nascondere la linguetta: si torna dove si era */
  d.obj = id; if (d.st) d.st.obj = id; d.bar.sync();
  if (id) { dxMiniOff(d); if (d.bar.section !== 'obj') d.secWas = d.bar.section; d.bar.setSection('obj', true); }
  dxChanged(d, { model: false });
}
function dxObjWrap(d, mode) {
  const id = d.obj, ob = id && d.objs[id]; if (!ob || ob.wrap === mode || ob.k === 'eq') return;
  if (mode !== 'inline' && !dxObjAnchor(d, id, 'body')) { toast('Fuori dal testo della pagina un oggetto sta in linea col testo.'); return; }
  const ib = ob.wrap === 'inline' && d.L ? dxInlineBox(d, id) : null;
  dxDo(d, () => {
    const o2 = d.objs[id]; o2.wrap = mode;
    if (mode !== 'inline' && ib) { o2.x = Math.max(0, ib.x - d.L.ml); o2.y = 0; }   /* esce dalla riga dove stava */
    if (o2.k === 'tb' && mode === 'inline' && !o2.h) o2.h = 0;
  }, { animate: true });
  requestAnimationFrame(() => { const fr = d.$frame(); if (fr && !reduced()) spring(fr, 'soft', (v) => ({ opacity: o01(v), transform: `scale(${0.96 + 0.04 * v})` })); });
}
/* dove sta il segnaposto di un oggetto (la sua ancora); con `s` solo se è in quella storia */
function dxObjAnchor(d, id, s) {
  for (const sk of s ? [s] : Object.keys(d.S)) {
    const st = d.S[sk]; if (!st) continue;
    for (let p = 0; p < st.length; p++) { const par = st[p]; if (par.k !== 'p') continue; let o = 0; for (const r of par.runs) { if (r.a === 'obj' && r.id === id) return { s: sk, p, o }; o += r.t.length; } }
  }
  return null;
}
/* trascinare: dalla cornice si sposta (se non è in linea), dalle maniglie si allarga; dagli angoli immagini e disegni
   tengono le proporzioni. Si ridisegna a ogni fotogramma e si ricorda un passo solo, al rilascio */
function dxObjSize(d, e, h) {
  const id = d.obj, ob = id && d.objs[id]; if (!ob || ob.k === 'eq' || d.mode === 'lettura') return;
  if (d.ro) { if (h) toast(DX_RO); return; }
  const L = d.L, box = L && (L.objs[id] || dxInlineBox(d, id)); if (!box) return;
  const float = ob.wrap !== 'inline', keep = (ob.k === 'img' || ob.k === 'svg') && h && h.length === 2, ratio = box.h / Math.max(1, box.w);
  const [mt, mb] = dxMarg(d), X0 = e.clientX, Y0 = e.clientY, o0 = { x: ob.x || 0, y: ob.y || 0, w: box.w, h: box.h };
  if (d.hist[d.hi]) d.hist[d.hi].sel = structuredClone(d.sel);
  let moved = false;
  const move = (m) => {
    const dx = (m.clientX - X0) / d.u, dy = (m.clientY - Y0) / d.u; if (!moved && Math.hypot(dx, dy) * d.u < 3) return; moved = true;
    const o2 = d.objs[id]; if (!o2) return;
    if (!h) {
      if (!float) return;
      o2.x = clamp(o0.x + dx, 0, Math.max(0, L.tw - box.w));
      const y = box.y + dy; o2.y = o0.y + clamp(y, mt, Math.max(mt, L.ph - mb - box.h)) - box.y;   /* resta nella pagina */
    } else {
      let w = o0.w + (h.includes('e') ? dx : h.includes('w') ? -dx : 0), hh = o0.h + (h.includes('s') ? dy : h.includes('n') ? -dy : 0);
      w = clamp(w, 24, L.tw); hh = Math.max(16, hh); if (keep) hh = w * ratio;
      if (float) { if (h.includes('w')) o2.x = Math.max(0, o0.x + (o0.w - w)); if (h.includes('n')) o2.y = o0.y + (o0.h - hh); }
      o2.w = Math.round(w); if (o2.k !== 'tb' || /[ns]/.test(h) || o2.h) o2.h = Math.round(hh);
    }
    dxChanged(d, { quiet: true });
  };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); if (moved && dxCommit(d)) dxChanged(d); };
  addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
}
function dxObjDel(d) {
  const id = d.obj; if (!id || !dxCan(d)) return;
  const at = dxObjAnchor(d, id); dxObjPick(d, null); if (!at) return;
  dxDo(d, () => {
    if (d.track) { dxDelRange(d, at, { ...at, o: at.o + 1 }); }   /* con Registra modifiche resta, segnato come tolto */
    else { const par = dxPar(d, at), i = dxCut(par, at.o); dxCut(par, at.o + 1); par.runs.splice(i, 1); dxNorm(par); delete d.objs[id]; delete d.S[`tb:${id}`]; }
    d.sel = { a: at, f: at };
  }, { animate: true });
  dxFocus(d);
}

/* ——— i link ——— */
/* il link sotto il cursore si estende ai pezzi vicini con lo stesso indirizzo */
function dxLinkSpan(d, pos, link) {
  const par = dxPar(d, pos); if (!par || par.k !== 'p') return null;
  const segs = []; let o = 0; for (const r of par.runs) { segs.push([o, o + r.t.length, r]); o += r.t.length; }
  let i = segs.findIndex(([x, y, r]) => r.link === link && pos.o >= x && pos.o <= y); if (i < 0) return null;
  let j = i; while (i > 0 && segs[i - 1][2].link === link) i--; while (j < segs.length - 1 && segs[j + 1][2].link === link) j++;
  return [{ ...pos, o: segs[i][0] }, { ...pos, o: segs[j][1] }];
}
function dxLinkPop(d, b) {
  if (!dxCan(d)) return;
  const [a, f] = dxRange(d), coll = dxSameP(a, f), cur = dxRead(d).link || '', span = cur ? dxLinkSpan(d, d.sel.f, cur) : null, tgt = !coll ? [a, f] : span;
  const vis = b && b.isConnected && b.offsetParent, at = !vis ? dxCaretRect(d) : b.closest('.of-mini') ? b.getBoundingClientRect() : null;   /* dalla barretta o da tastiera: il riquadro sta sul testo */
  dxMiniOff(d);
  ofPop(at ? null : b, (el) => {
    el.classList.add('of-form'); el.innerHTML = `<label>Indirizzo del link<input class="of-in" type="text" value="${esc(cur || '')}" placeholder="https://… oppure il nome di una nota" spellcheck="false"></label><div class="of-row">${cur ? '<button type="button" class="of-btn" data-x="rm">Togli il link</button>' : ''}<span class="grow"></span><button type="button" class="of-btn go" data-x="ok">${cur ? 'Cambia' : 'Collega'}</button></div>`;
    const inp = $('input', el), ok = () => {
      const v = inp.value.trim(); if (!v) return; ofPopOff();
      dxDo(d, () => { if (tgt) dxFmtRange(d, tgt[0], tgt[1], 'link', v); else { const pos = dxInsText(d, a, v, { ...dxTypeProps(d, a), link: v }); d.sel = { a: pos, f: pos }; } });
      dxFocus(d);
    };
    el.addEventListener('click', (e) => { const x = e.target.closest('[data-x]'); if (!x) return; if (x.dataset.x === 'ok') ok(); else { ofPopOff(); if (tgt) dxDo(d, () => dxFmtRange(d, tgt[0], tgt[1], 'link', null)); dxFocus(d); } });
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } });
  }, { label: 'Link', focus: 'input', back: () => dxBack(d), at });
}
/* Ctrl+clic su un link: una nota del vault si apre accanto (se non c'è nasce), un indirizzo web va al browser */
function dxLinkGo(d, link) {
  const raw = String(link).trim(), m = /^\[\[([^\]|#]+)/.exec(raw);
  if (!m && /^[a-z][\w+.-]*:/i.test(raw)) { toast(`Si apre nel browser: <b>${esc(raw)}</b>`); return; }
  const name = (m ? m[1] : raw).trim(), id = obResolve(name);
  if (id) { openBeside(id, d.p || FOCUS); return; }
  newNote(name, { path: N[d.id].path || [], beside: true, from: d.p });
  toast(`La nota <b>${esc(name)}</b> non c'era: è nata accanto, vuota.`);
}

/* ——— la pagina: margini, verso, carta, intestazione ——— */
/* le impostazioni della sezione dove sta il cursore: l'ultimo paragrafo di ogni sezione le porta (`sect`), l'ultima sta in `d.last` */
function dxSecOf(d) {
  const body = d.S.body, secs = []; let from = 0;
  body.forEach((b, i) => { if (b.k === 'p' && b.sect) { secs.push({ from, to: i, set: b.sect }); from = i + 1; } });
  if (from < body.length || !secs.length) secs.push({ from, to: body.length - 1, set: d.last });
  const f = d.sel.f;
  if (dxIsHF(f.s) && d.L && d.L.pages[d.cpg]) return (secs[d.L.pages[d.cpg].sec] || secs[secs.length - 1]).set;
  const c = dxCellAt(d, f.s), p = f.s === 'body' ? f.p : c ? c.p : 0;
  return (secs.find((x) => p >= x.from && p <= x.to) || secs[secs.length - 1]).set;
}
/* carta, verso, margini, intestazione accesa: sono parte del documento, quindi passano da Annulla come il testo */
function dxSetup(d, set) {
  if (!dxCan(d)) return;
  if (d.hist[d.hi]) d.hist[d.hi].sel = structuredClone(d.sel);
  Object.assign(d, set); if (dxPaged(d) && d.zm !== 'free') d.z = dxFit(d, d.zm);
  dxCommit(d); dxChanged(d, { animate: true });
}
/* intestazione e piè di pagina: acceso o spento su ogni pagina; il testo semplice si scrive qui, quello con un formato suo
   (un numero di pagina, più righe) si modifica sulla pagina, col doppio clic sul margine */
function dxRunning(d, b, which) {
  if (!dxCan(d)) return;
  const head = which === 'head', on = head ? 'head' : 'foot', name = head ? 'Intestazione' : 'Piè di pagina', sk = head ? 'hdr' : 'ftr', sec = dxSecOf(d);
  const story = sec[sk] && d.S[sec[sk]], simple = !story || (story.length === 1 && story[0].k === 'p' && !story[0].runs.some((r) => r.a)), many = d.S.body.some((x) => x.sect);
  const ensure = () => { let k = sec[sk]; if (!k || !d.S[k]) { k = `${sk}:${dxNewId(d, 's')}`; sec[sk] = k; d.S[k] = [dxP(sk, [''])]; } return k; };
  ofPop(b, (el) => {
    el.classList.add('of-form');
    el.innerHTML = `${togHTML('on', `${name} su ogni pagina`, d[on])}${simple ? `<label>Testo${many ? ' di questa sezione' : ''}<input class="of-in" type="text" value="${esc(story ? dxPText(story[0]) : '')}" spellcheck="false"></label>` : ''}<p class="of-note">Sta nel margine ${head ? 'alto' : 'basso'} di ogni pagina, fuori dal testo.${simple ? '' : ' Ha un formato suo: modificalo sulla pagina.'}</p><div class="of-row"><span class="grow"></span><button type="button" class="of-btn" data-x="page">Modifica sulla pagina</button></div>`;
    const inp = $('input', el);
    el.addEventListener('click', (e) => {
      const t = e.target.closest('[data-tog]');
      if (t) { const v = !d[on]; t.setAttribute('aria-checked', String(v)); dxSetup(d, { [on]: v }); return; }
      if (e.target.closest('[data-x="page"]')) {
        ofPopOff(); const c = d.L && dxCaretAt(d.L, d.sel.f, dxHint(d)), pg = c ? c.pg : d.at;
        if (!d[on] || !sec[sk] || !d.S[sec[sk]]) dxDo(d, () => { ensure(); d[on] = true; }, { animate: true });
        requestAnimationFrame(() => { const k = sec[sk]; dxHFOn(d, pg); dxSetSel(d, dxEnd(d, k)); dxFocus(d); });
      }
    });
    if (inp) {
      inp.addEventListener('input', () => {
        const k = ensure(), p0 = d.S[k][0], look = dxLook(p0.runs.find((r) => !r.a) || {}); p0.runs = [{ ...look, t: inp.value }]; dxNorm(p0);
        if (!d[on]) { d[on] = true; $('[data-tog]', el).setAttribute('aria-checked', 'true'); }
        dxChanged(d, { quiet: true });
      });
      inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ofPopOff(true); } });
    }
  }, { label: name, focus: simple ? 'input' : '[data-tog]', done: () => { if (dxCommit(d)) dxChanged(d); } });
}

/* ——— Registra modifiche e lo strumento in mano ——— */
function dxTrack(d) { d.track = !d.track; dxRead(d); if (d.p) setHints(d.p); if (d.p && FOCUS === d.p) renderStack(false); toast(d.track ? 'Si registrano le modifiche: ciò che scrivi resta verde, ciò che togli resta rosso e barrato.' : 'Le modifiche non si registrano più. Quelle già segnate restano, da accettare o rifiutare.'); }
function dxTool(d, t) {
  const was = d.tool; d.tool = t; if (t) { d.el.dataset.tool = t; d.lastTool = t; } else delete d.el.dataset.tool;
  dxMiniOff(d); if (t) dxObjPick(d, null); if (d.inkSel && t !== 'lasso') dxInkPick(d, null);
  if (d.st) { d.st.tool = t; d.bar.sync(); }
  if (d.k) { if (was !== t) pdkPopOff(d.k); dxkPaint(d.k); } if (d.p) setHints(d.p);
  dxChanged(d, { model: false });   /* con uno strumento in mano il cursore si nasconde */
}

/* ——— le scorciatoie (quelle dell'editor di oggi, commands.ts) ———
   Le chiama `dxImeWire` prima di tutto il resto; restituiscono true se il tasto è stato usato. Ctrl Z, Y, A e Tab restano a
   `dxImeWire`; Ctrl F e Ctrl H al documento intero (dxMake) */
function dxKey(d, e) {
  const mod = e.ctrlKey || e.metaKey, sh = e.shiftKey, k = e.key;
  if (d.tool && d.k && dxkKey(d.k, e)) return true;
  if (k === 'Escape' && !mod) {
    if (d.inkPlay) { d.inkPlay.stop(); return true; }
    if (d.inkSel) { dxInkPick(d, null); return true; }
    if (d.tool) { dxTool(d, null); return true; }
    if (!d.obj && dxIsNote(d.sel.f.s)) { dxNoteBack(d); return true; }
    return false;
  }
  if (d.obj && !mod && k === 'Enter' && d.objs[d.obj] && d.objs[d.obj].k === 'eq') { dxEqEdit(d); return true; }
  if (!mod) return false;
  if (e.altKey) {
    const alt = sh ? null : { KeyM: () => dxCommentNew(d), KeyF: () => dxInsertNote(d, 'fn'), KeyD: () => dxInsertNote(d, 'en') }[e.code];
    if (!alt) return false; alt(); return true;
  }
  if (k === 'Enter') { if (sh) return false; dxInsertBreak(d); return true; }
  if (e.code === 'KeyK' && !sh) { dxLinkPop(d, d.bar.btn('link')); return true; }
  const run = (sh ? { KeyX: () => dxFmt(d, 's'), Digit8: () => dxList(d, 'ul'), Digit7: () => dxList(d, 'ol'), KeyM: () => dxIndent(d, -1), Equal: () => dxFmt(d, 'sup') }
    : { KeyB: () => dxFmt(d, 'b'), KeyI: () => dxFmt(d, 'i'), KeyU: () => dxFmt(d, 'u'), KeyL: () => dxAlign(d, 'left'), KeyE: () => dxAlign(d, 'center'), KeyR: () => dxAlign(d, 'right'), KeyJ: () => dxAlign(d, 'justify'),
      KeyM: () => dxIndent(d, 1), Equal: () => dxFmt(d, 'sub'), Digit1: () => dxSpacing(d, 1), Digit5: () => dxSpacing(d, 1.5), Digit2: () => dxSpacing(d, 2), BracketRight: () => dxSizeStep(d, 1), BracketLeft: () => dxSizeStep(d, -1) })[e.code];
  if (!run) return false;
  run(); return true;
}

/* ——— la barretta sulla selezione («Formato rapido») ———
   Compare quando il mouse lascia una selezione; segue la selezione a ogni ridisegno (`dxFlush`) e sparisce se la selezione
   si chiude, se si scorre, con uno strumento in mano o con un riquadro aperto */
function dxMiniOff(d) { if (d.mini) { d.mini.remove(); d.mini = null; } }
function dxMini(d) {
  const r0 = d.sels.firstChild, [a, f] = dxRange(d);
  if (!d.on || dxSameP(a, f) || !r0 || d.mode === 'lettura' || d.ro || d.tool || d.obj || d.drag || ofPopNow || !dxSlice(d, a, f).map(dxPText).join('').replace(/￼/g, '').trim()) { dxMiniOff(d); return; }
  const r = r0.getBoundingClientRect(); let m = d.mini; const fresh = !m;
  if (fresh) {
    m = d.mini = document.createElement('div'); m.className = 'of-mini'; m.setAttribute('role', 'toolbar'); m.setAttribute('aria-label', 'Formato rapido');
    const g = (k, name, key, glyph, cls) => `<button type="button" class="gb of-b" data-m="${k}" aria-pressed="false" aria-label="${name}" data-tip="${name}${key ? '|' + key : ''}"><span class="of-gl ${cls}">${glyph}</span></button>`, b = (k, name, icon, key) => `<button type="button" class="gb of-b" data-m="${k}" aria-label="${name}" data-tip="${name}${key ? '|' + key : ''}">${ic(icon)}</button>`;
    m.innerHTML = `${g('b', 'Grassetto', 'Ctrl B', 'G', '')}${g('i', 'Corsivo', 'Ctrl I', 'C', 'i')}${g('u', 'Sottolineato', 'Ctrl U', 'S', 'u')}<i class="gsep"></i>${b('hl', 'Evidenzia', 'highlighter')}${b('ink', 'Colore del testo', 'drop')}<i class="gsep"></i>${b('cm', 'Nuovo commento', 'comment', 'Ctrl Alt M')}${b('link', 'Link', 'link', 'Ctrl K')}${b('cite', 'Cita nella nota', 'cite')}`;
    m.addEventListener('mousedown', (e) => e.preventDefault());
    m.addEventListener('click', (e) => {
      const x = e.target.closest('[data-m]'); if (!x) return; const k = x.dataset.m;
      if (k === 'b' || k === 'i' || k === 'u') dxFmt(d, k);
      else if (k === 'hl') dxHl(d, d.st.hl ? null : d.lastHl);
      else if (k === 'ink') dxInk(d, d.st.color === d.lastInk ? null : d.lastInk);
      else if (k === 'cm') { dxMiniOff(d); dxCommentNew(d); return; }
      else if (k === 'link') { dxLinkPop(d, x); return; }
      else if (k === 'cite') { citeFromDocx(d); dxMiniOff(d); return; }
      dxMiniSync(d);
    });
    d.body.append(m);
  }
  const b = d.body.getBoundingClientRect(), w = m.offsetWidth, up = r.top - b.top > 48;
  m.style.left = `${clamp(r.left + r.width / 2 - b.left - w / 2, 8, b.width - w - 8)}px`; m.style.top = `${clamp(up ? r.top - b.top - 42 : r.bottom - b.top + 8, 6, b.height - 44)}px`;
  dxMiniSync(d); if (fresh) spring(m, 'snap', (v) => ({ opacity: o01(v * 1.5), transform: `translateY(${(up ? 6 : -6) * (1 - v)}px) scale(${0.94 + 0.06 * v})` }));
}
function dxMiniSync(d) { if (!d.mini) return; const st = d.st || dxRead(d); for (const k of ['b', 'i', 'u']) $(`[data-m="${k}"]`, d.mini).setAttribute('aria-pressed', String(!!st[k])); }

/* ——— trova e sostituisci, sul modello ———
   I risultati sono posizioni nel modello ({s, p, a, b}): si cercano nel corpo e nelle storie che il corpo contiene (celle,
   caselle, note), saltando il testo tolto in revisione; si mostrano come rettangoli nel sovrapposto, il corrente più marcato */
function dxFindOff(d) { if (!d.find) return; d.find.el.remove(); d.find = null; tfDodge(); d.hits.innerHTML = ''; d.hits._h = ''; }
function dxFindRun(d, keep) {
  const f = d.find; if (!f) return; const q = f.q.toLowerCase(), was = f.i; f.hits = [];
  if (q) dxWalk(d, (par, s, p) => {
    if (f.hits.length >= 500) return;
    let t = ''; const map = []; let o = 0;
    for (const r of par.runs) { const del = r.rev && r.rev.k === 'del'; if (!del) for (let i = 0; i < r.t.length; i++) { t += r.a ? '\u0000' : r.t[i]; map.push(o + i); } o += r.t.length; }
    const lt = t.toLowerCase();
    for (let i = lt.indexOf(q); i >= 0 && f.hits.length < 500; i = lt.indexOf(q, i + q.length)) f.hits.push({ s, p, a: map[i], b: map[i + q.length - 1] + 1 });
  });
  const n = f.hits.length, c = d.sel.f;
  const after = n && c.s === 'body' ? f.hits.findIndex((h) => h.s === 'body' && (h.p > c.p || (h.p === c.p && h.a >= c.o))) : -1;   /* si comincia dal cursore, come in Word */
  f.i = n ? clamp(keep ? was : after >= 0 ? after : 0, 0, n - 1) : -1; dxFindPaint(d, !keep);
}
function dxFindPaint(d, go) {
  const f = d.find; if (!f) return; const n = f.hits.length, say = $('.of-fn', f.el), L = d.L;
  say.textContent = !f.q ? '' : n ? `${f.i + 1} di ${n}` : 'Nessun risultato'; say.toggleAttribute('data-none', !!f.q && !n);
  for (const b of $$('[data-f="prev"], [data-f="next"], [data-f="one"], [data-f="all"]', f.el)) b.disabled = !n;
  let html = '';
  if (L) f.hits.forEach((h, i) => { for (const r of dxRects(d, L, { s: h.s, p: h.p, o: h.a }, { s: h.s, p: h.p, o: h.b })) html += `<i class="dx-r" style="${dxBox(d, r)}"${i === f.i ? ' data-cur' : ''}></i>`; });
  if (d.hits._h !== html) { d.hits.innerHTML = html; d.hits._h = html; }
  if (n && go && L) {
    const h = f.hits[f.i], c = dxCaretAt(L, { s: h.s, p: h.p, o: h.a }); if (!c) return;
    const sc = d.scroll, y = (d.top[c.pg] + c.y) * d.u + d.stage.offsetTop;
    if (y < sc.scrollTop + 70 || y > sc.scrollTop + sc.clientHeight - 40) sc.scrollTo({ top: y - sc.clientHeight * 0.35, behavior: reduced() ? 'auto' : 'smooth' });
    dxSetSel(d, { s: h.s, p: h.p, o: h.a }, { s: h.s, p: h.p, o: h.b }, { reveal: false });   /* il risultato è anche la selezione: Esc e si scrive al suo posto */
  }
}
const dxFindAgain = (d) => { if (d.find && d.find.q) dxFindRun(d, true); };
function dxFindStep(d, dir) { const f = d.find; if (!f || !f.hits.length) return; f.i = (f.i + dir + f.hits.length) % f.hits.length; dxFindPaint(d, true); }
function dxReplace(d, all) {
  const f = d.find; if (!f || !f.hits.length) return;
  if (d.mode === 'lettura') { toast('In Lettura non si sostituisce: passa a Pagina o a Scrittura.'); return; }
  if (d.ro) { toast(DX_RO); return; }
  const to = $('.of-fr2 input', f.el).value, list = all ? [...f.hits].reverse() : [f.hits[f.i]], n = list.length;
  dxDo(d, () => {
    let last = null;
    for (const h of list) {   /* dall'ultimo al primo: gli scarti di quelli prima restano giusti */
      const a = { s: h.s, p: h.p, o: h.a }, b = { s: h.s, p: h.p, o: h.b }, look = dxLook(dxRunAt(dxPar(d, a), a.o, false) || {});   /* il vestito del testo trovato, senza revisione né commento */
      const mine = d.track ? dxMineIn(d, a, b) : 0;
      let at = dxDelRange(d, a, b); if (d.track) at = { ...a, o: b.o - mine };   /* con Registra modifiche il nuovo va dopo il vecchio barrato */
      if (to) at = dxInsText(d, at, to, look);
      if (!last) last = at;
    }
    if (last) d.sel = { a: last, f: last };
  });
  dxFindRun(d, true); if (all) toast(`${n === 1 ? 'Sostituita 1 occorrenza' : `Sostituite ${n} occorrenze`}.`, { action: 'Annulla', run: () => dxUndo(d, -1), valid: dxValid(d) });
}
function dxFindOpen(d, replace) {
  let f = d.find; const [a, b] = dxRange(d);
  let pre = !dxSameP(a, b) && a.s === b.s && a.p === b.p ? dxPText(dxPar(d, a)).slice(a.o, b.o) : ''; if (pre.length >= 60 || /[\n￼]/.test(pre)) pre = '';
  if (!f) {
    const el = document.createElement('div'); el.className = 'of-find'; el.setAttribute('role', 'search');
    const btn = (k, name, icon, key) => `<button type="button" class="gb" data-f="${k}" aria-label="${name}" data-tip="${name}${key ? '|' + key : ''}">${ic(icon)}</button>`;
    el.innerHTML = `<div class="of-fr">${ic('search')}<input class="of-fi" type="text" placeholder="Trova nel documento" aria-label="Trova" spellcheck="false"><span class="of-fn" aria-live="polite"></span>${btn('prev', 'Precedente', 'caret-up', 'Maiusc ↵')}${btn('next', 'Successivo', 'caret-down', '↵')}<i class="gsep"></i><button type="button" class="gb" data-f="rep" aria-expanded="false" aria-label="Sostituisci" data-tip="Sostituisci|Ctrl H">${ic('replace')}</button>${btn('close', 'Chiudi', 'close', 'Esc')}</div><div class="of-fr of-fr2" hidden>${ic('replace')}<input class="of-fi" type="text" placeholder="Sostituisci con" aria-label="Sostituisci con" spellcheck="false"><button type="button" class="of-btn" data-f="one">Sostituisci</button><button type="button" class="of-btn" data-f="all">Tutte</button></div>`;
    d.body.append(el); f = d.find = { el, q: '', hits: [], i: -1 }; tfDodge();
    const q = $('input', el);
    q.addEventListener('input', () => { clearTimeout(f.t); f.t = setTimeout(() => { f.q = q.value; dxFindRun(d); }, 120); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); if (e.target.closest('.of-fr2')) dxReplace(d, false); else dxFindStep(d, e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.stopPropagation(); dxFindOff(d); dxFocus(d); } else if (!((e.ctrlKey || e.metaKey) && /^[fh]$/i.test(e.key))) e.stopPropagation(); });
    el.addEventListener('click', (e) => { const x = e.target.closest('[data-f]'); if (!x) return; const k = x.dataset.f; if (k === 'prev') dxFindStep(d, -1); else if (k === 'next') dxFindStep(d, 1); else if (k === 'close') { dxFindOff(d); dxFocus(d); } else if (k === 'one') dxReplace(d, false); else if (k === 'all') dxReplace(d, true); else if (k === 'rep') dxFindRep(d, $('.of-fr2', el).hidden); });
    spring(el, 'snap', (v) => ({ opacity: o01(v * 1.5), transform: `translateY(${-8 * (1 - v)}px)` }));
  }
  dxFindSync(d);
  if (replace && dxCanRep(d)) dxFindRep(d, true); else replace = false;
  const q = $('input', f.el); if (pre) { q.value = pre; f.q = pre; dxFindRun(d); } if (!replace || !q.value) { q.focus({ preventScroll: true }); q.select(); }   /* Ctrl H con «trova» vuoto: si scrive prima cosa cercare, come in Word */
}
/* in Lettura e nei file che si leggono soltanto si cerca e basta: il bottone e la riga di «Sostituisci» non ci sono */
const dxCanRep = (d) => d.mode !== 'lettura' && !d.ro;
function dxFindSync(d) {
  const f = d.find; if (!f) return; const can = dxCanRep(d), b = $('[data-f="rep"]', f.el);
  b.hidden = !can; b.previousElementSibling.hidden = !can;
  if (!can) { $('.of-fr2', f.el).hidden = true; b.setAttribute('aria-expanded', 'false'); }
}
function dxFindRep(d, on) { const row = $('.of-fr2', d.find.el); if (row.hidden === !on) return; row.hidden = !on; $('[data-f="rep"]', d.find.el).setAttribute('aria-expanded', String(on)); if (on) { enter(row, -6); $('input', row).focus({ preventScroll: true }); } }
