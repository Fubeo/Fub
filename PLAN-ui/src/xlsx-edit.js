/* ——— il foglio di calcolo: scegliere le celle, muoversi, scrivere ———
   Il fuoco della tastiera sta sempre in un campo di testo che non si vede, posato sulla cella attiva: ciò che si
   batte ci finisce dentro da solo (accenti e metodi di scrittura compresi), e il campo diventa la cella che si scrive.
   Tre stati, detti nella riga di stato come in Excel: Pronto, Inserisci (le frecce confermano e spostano),
   Modifica (le frecce muovono il cursore; F2 passa dall'uno all'altro). Mentre si scrive una formula, un clic o
   una freccia su una cella ne mettono il riferimento: è «Punta». */

/* ——— la selezione ——— */
function xlReveal(x, r, c) {
  const sc = x.scroll, fx = x.cx[x.fc], fy = x.ry[x.fr], vw = x.W - x.hw - fx, vh = x.H - x.hh - fy;
  if (c >= x.fc && vw > 0) { const a = x.cx[c] - fx, b = x.cx[c + 1] - fx; if (a < sc.scrollLeft) sc.scrollLeft = a; else if (b > sc.scrollLeft + vw) sc.scrollLeft = Math.min(a, b - vw + 1); }
  if (r >= x.fr && vh > 0) { const a = x.ry[r] - fy, b = x.ry[r + 1] - fy; if (a < sc.scrollTop) sc.scrollTop = a; else if (b > sc.scrollTop + vh) sc.scrollTop = Math.min(a, b - vh + 1); }
  x.sx = sc.scrollLeft; x.sy = sc.scrollTop;
}
function xlSelChanged(x, reveal, snap) { if (reveal) xlReveal(x, reveal[0], reveal[1]); xlGoal(x, snap); xlEdPlace(x); xlNoteOff(x); xlAsk(x); xlRead(x); }
function xlSelect(x, r, c, o = {}) {
  const s = x.sel; r = clamp(r, 0, XL_ROWS - 1); c = clamp(c, 0, XL_COLS - 1);
  if (o.extend) { s.r2 = r; s.c2 = c; } else { s.r = s.r2 = s.ar = r; s.c = s.c2 = s.ac = c; s.whole = null; }
  if (o.whole !== undefined) s.whole = o.whole;
  xlSelChanged(x, o.reveal === false ? null : [r, c], o.snap);
}
function xlSelectRange(x, a, o = {}) { Object.assign(x.sel, { r: a.r1, c: a.c1, r2: a.r2, c2: a.c2, ar: a.r1, ac: a.c1, whole: o.whole || null }); xlSelChanged(x, o.reveal === false ? null : [a.r1, a.c1], o.snap); }
const xlRowOK = (x, r) => x.ry[r + 1] > x.ry[r], xlColOK = (x, c) => x.cx[c + 1] > x.cx[c];
const xlStepR = (x, r, d) => { for (let n = r + d; n >= 0 && n < XL_ROWS; n += d) if (xlRowOK(x, n)) return n; return r; };
const xlStepC = (x, c, d) => { for (let n = c + d; n >= 0 && n < XL_COLS; n += d) if (xlColOK(x, n)) return n; return c; };
function xlMove(x, dr, dc, extend) { const s = x.sel; let r = extend ? s.r2 : s.ar, c = extend ? s.c2 : s.ac; if (dr) r = xlStepR(x, r, dr); if (dc) c = xlStepC(x, c, dc); xlSelect(x, r, c, { extend }); }
/* Invio e Tab: dentro una selezione di più celle la cella attiva gira, e la selezione resta */
function xlStep(x, dr, dc) {
  const s = x.sel, a = xlNorm(s); if (a.r1 === a.r2 && a.c1 === a.c2) { xlMove(x, dr, dc, false); return; }
  let r = s.ar, c = s.ac;
  if (dr) { r += dr; if (r > a.r2) { r = a.r1; c = c < a.c2 ? c + 1 : a.c1; } else if (r < a.r1) { r = a.r2; c = c > a.c1 ? c - 1 : a.c2; } }
  else { c += dc; if (c > a.c2) { c = a.c1; r = r < a.r2 ? r + 1 : a.r1; } else if (c < a.c1) { c = a.c2; r = r > a.r1 ? r - 1 : a.r2; } }
  s.ar = r; s.ac = c; xlSelChanged(x, [r, c]);
}
/* Ctrl + freccia: fino al bordo dei dati */
function xlJump(x, dr, dc, extend) {
  const si = x.wb.active, s = x.sel, inb = (r, c) => r >= 0 && r < XL_ROWS && c >= 0 && c < XL_COLS; let r = extend ? s.r2 : s.ar, c = extend ? s.c2 : s.ac; if (!inb(r + dr, c + dc)) return;
  if (xlFull(x, si, r, c) && xlFull(x, si, r + dr, c + dc)) { while (inb(r + dr, c + dc) && xlFull(x, si, r + dr, c + dc)) { r += dr; c += dc; } }
  else { do { r += dr; c += dc; } while (!xlFull(x, si, r, c) && inb(r + dr, c + dc)); }
  xlSelect(x, r, c, { extend });
}
/* il blocco di celle piene attorno a una cella: su quello lavorano ordinamento, filtro e tabella quando non si è scelto altro */
function xlRegion(x, r, c) {
  const si = x.wb.active, a = { r1: r, c1: c, r2: r, c2: c }, rowFull = (rr) => { for (let cc = a.c1; cc <= a.c2; cc++) if (xlFull(x, si, rr, cc)) return true; return false; }, colFull = (cc) => { for (let rr = a.r1; rr <= a.r2; rr++) if (xlFull(x, si, rr, cc)) return true; return false; };
  for (let grew = true; grew;) { grew = false; if (a.r1 > 0 && rowFull(a.r1 - 1)) { a.r1--; grew = true; } if (a.r2 < XL_ROWS - 1 && rowFull(a.r2 + 1)) { a.r2++; grew = true; } if (a.c1 > 0 && colFull(a.c1 - 1)) { a.c1--; grew = true; } if (a.c2 < XL_COLS - 1 && colFull(a.c2 + 1)) { a.c2++; grew = true; } }
  return a;
}

/* ——— ciò che c'è sotto la cella attiva: lo leggono il vassoio, la barra della formula, la riga di stato ——— */
function xlStats(x) {
  const sh = xlSh(x), si = x.wb.active, a = xlNorm(x.sel); if (a.r1 === a.r2 && a.c1 === a.c2) return '';
  let n = 0, cnt = 0, sum = 0; for (const k in sh.cells) { const r = xlKR(k), c = xlKC(k); if (!xlIn(a, r, c) || x.hid.has(r)) continue; const v = xlVal(x.wb, si, r, c); if (v === null || v === '') continue; cnt++; if (typeof v === 'number') { n++; sum += v; } }
  if (!cnt) return ''; const cell = sh.cells[xlK(x.sel.ar, x.sel.ac)], f = cell && cell.s && (cell.s.fmt === 'cur' || cell.s.fmt === 'pct') ? cell.s : null, say = (v) => (f ? xlShow(v, f)[0] : xlNum(v, Number.isInteger(v) ? 0 : 2, true));
  return n > 1 ? `<span>Media <b>${say(sum / n)}</b></span><span>Conteggio <b>${cnt}</b></span><span>Somma <b>${say(sum)}</b></span>` : `<span>Conteggio <b>${cnt}</b></span>`;
}
function xlRead(x) {
  const sh = xlSh(x), si = x.wb.active, s = x.sel, a = xlNorm(s), cell = sh.cells[xlK(s.ar, s.ac)], cs = (cell && cell.s) || {}, val = xlVal(x.wb, si, s.ar, s.ac);
  x.st = { canUndo: x.hi > 0, canRedo: x.hi < x.hist.length - 1, b: !!cs.b, i: !!cs.i, u: !!cs.u, s: !!cs.st, al: cs.al || '', va: cs.va || 'mid', wrap: !!cs.wrap, fmt: cs.fmt || 'gen', chk: !!cs.chk, table: xlTableAt(sh, s.ar, s.ac), filter: !!sh.filter, filtered: x.hid.size > 0, frozen: !!(sh.fr || sh.fc), grid: sh.grid, heads: sh.heads, showF: x.showF, multi: a.r1 !== a.r2 || a.c1 !== a.c2, cm: !!(cell && cell.cm), cms: xlComments(x).length, clip: !!x.clip, lastInk: x.lastInk, lastFill: x.lastFill, paint: !!x.paint, ed: !!x.ed, num: typeof val === 'number', sheets: x.wb.sheets.length };
  if (document.activeElement !== x.name) x.name.value = xlA1(s.ar, s.ac);
  if (!x.ed) { const t = xlEditText(cell); if (x.fin.value !== t) x.fin.value = t; x.finMir.textContent = ''; x.fxw.removeAttribute('data-f'); x.inp.setAttribute('aria-label', `Cella ${xlA1(s.ar, s.ac)}${cell ? ': ' + xlShown(x, si, s.ar, s.ac, cell)[0] : ', vuota'}`); }
  $('.xl-fxe', x.el).hidden = !x.ed;
  const stats = xlStats(x); if (x.stats.dataset.t !== stats) { x.stats.dataset.t = stats; x.stats.innerHTML = stats; }
  x.bar.sync(); if (x.p) setWords(x.p);
  if (x.p && FOCUS === x.p && !stackEl.contains(document.activeElement)) { clearTimeout(x.sideT); x.sideT = setTimeout(() => { if (x.on && FOCUS === x.p) renderStack(false); }, 90); }
  return x.st;
}

/* ——— scrivere in una cella ——— */
const xlEdInput = (x) => (x.ed && x.ed.src === 'bar' ? x.fin : x.inp);
const xlEdText = (x) => xlEdInput(x).value;
/* la formula coi riferimenti colorati: lo stesso colore che ha il loro contorno sulla griglia */
function xlMirror(x, t) {
  const ed = x.ed; ed.refs = []; if (t[0] !== '=') return '';
  const seen = new Map(); let out = '', at = 0;
  for (const [a, b, name, r1, c1, r2, c2] of xlRefsOf(t.slice(1))) {
    const si = name === null ? ed.si : x.wb.sheets.findIndex((s) => s.name.toLowerCase() === name.toLowerCase()), key = `${si}:${r1}:${c1}:${r2}:${c2}`; if (!seen.has(key)) seen.set(key, seen.size % XL_REF.length); const ci = seen.get(key);
    if (si >= 0 && r2 < XL_ROWS && c2 < XL_COLS) ed.refs.push({ si, r1, c1, r2, c2, ci, a: a + 1 });
    out += `${esc(t.slice(at, a + 1))}<span class="xl-r${ci}">${esc(t.slice(a + 1, b + 1))}</span>`; at = b + 1;
  }
  return out + esc(t.slice(at));
}
function xlEdPlace(x) {
  const ed = x.ed, box = x.edEl, s = x.sel, r = ed ? ed.r : s.ar, c = ed ? ed.c : s.ac, l = xlX(x, c), t = xlY(x, r), w = x.cx[c + 1] - x.cx[c], h = x.ry[r + 1] - x.ry[r], on = !!ed && ed.si === x.wb.active;
  box.toggleAttribute('data-on', on); box.style.transform = `translate(${l - 1}px, ${t - 1}px)`; box.style.height = `${Math.max(h, Math.round(20 * x.z)) + 1}px`;
  if (!on) { box.style.width = `${Math.max(2, w)}px`; return; }
  const cell = x.wb.sheets[ed.si].cells[xlK(r, c)], cs = (cell && cell.s) || {}, font = xlFont(x, cs, !!cs.b), pad = Math.round(6 * x.z);
  box.style.font = font; box.style.setProperty('--pad', `${pad - 1}px`); x.ctx.font = font;
  box.style.width = `${clamp(Math.max(w + 1, x.ctx.measureText(x.inp.value).width + 2 * pad + 10), 24, Math.max(48, x.W - l - 3))}px`;
}
function xlEdSync(x, from) {
  const ed = x.ed, t = from.value, other = from === x.inp ? x.fin : x.inp; if (other.value !== t) other.value = t;
  const html = xlMirror(x, t); x.inpMir.innerHTML = html; x.finMir.innerHTML = html; xlEdPlace(x);
  x.edEl.toggleAttribute('data-f', !!html && x.inp.scrollWidth <= x.inp.clientWidth + 1); x.fxw.toggleAttribute('data-f', !!html && x.fin.scrollWidth <= x.fin.clientWidth + 1);
  xlHint(x); xlMarks(x); if (x.p) { setWords(x.p); setHints(x.p); }
  void ed;
}
function xlEdSet(x, text, caret) { const inp = xlEdInput(x); inp.value = text; if (document.activeElement !== inp) inp.focus({ preventScroll: true }); inp.setSelectionRange(caret, caret); xlEdSync(x, inp); }
function xlEdit(x, kind, text, src = 'cell') {
  if (x.ed) return true; if (!xlCan(x)) return false;
  const s = x.sel, sh = xlSh(x), t = text !== undefined ? text : xlEditText(sh.cells[xlK(s.ar, s.ac)]), inp = src === 'bar' ? x.fin : x.inp;
  x.ed = { si: x.wb.active, r: s.ar, c: s.ac, kind, src, pick: null, refs: [], ac: null, err: '', acOff: false }; x.el.dataset.ed = kind; xlReveal(x, s.ar, s.ac);
  inp.value = t; if (document.activeElement !== inp) inp.focus({ preventScroll: true }); inp.setSelectionRange(t.length, t.length); xlEdSync(x, inp); xlRead(x); return true;
}
function xlEdEnd(x) {
  const ed = x.ed; x.ed = null; delete x.el.dataset.ed; x.inp.value = ''; x.inpMir.textContent = ''; x.edEl.removeAttribute('data-f'); x.hint.hidden = true;
  if (x.wb.active !== ed.si) xlSheetGo(x, ed.si, false);
  xlEdPlace(x); if (x.el.contains(document.activeElement)) x.inp.focus({ preventScroll: true }); xlMarks(x); if (x.p) setHints(x.p);
}
function xlCancel(x) { if (!x.ed) return; xlEdEnd(x); xlRead(x); }
/* si conferma ciò che si è scritto; una formula che non si legge resta lì, e dice perché */
function xlCommit(x, move, o = {}) {
  const ed = x.ed; if (!ed) return true; let t = xlEdText(x);
  if (t[0] === '=' && t.length > 1) {
    let open = 0, str = false; for (const ch of t) { if (ch === '"') str = !str; else if (!str && ch === '(') open++; else if (!str && ch === ')') open--; } if (open > 0 && !str) t += ')'.repeat(open);
    if (xlParse(xlTidyF(t.slice(1)))[0] === 'bad') { ed.err = 'La formula non si legge: controlla le parentesi, e che gli argomenti siano separati da un punto e virgola.'; xlHint(x); tween(ed.si === x.wb.active && ed.src === 'cell' ? x.edEl : x.fxw, [{ translate: '0' }, { translate: '-4px' }, { translate: '4px' }, { translate: '-2px' }, { translate: '0' }], 220); return false; }
  }
  xlEdEnd(x);
  const sh = x.wb.sheets[ed.si], before = xlEditText(sh.cells[xlK(ed.r, ed.c)]), a = o.all ? xlNorm(x.sel) : null;
  if (a) xlDo(x, () => { const rd = xlParseEntry(t); for (let r = a.r1; r <= a.r2; r++) for (let c = a.c1; c <= a.c2; c++) xlWrite(sh, r, c, rd.f !== undefined ? `=${xlShift(rd.f, r - ed.r, c - ed.c)}` : t); });
  else if (t !== before) xlDo(x, () => { xlWrite(sh, ed.r, ed.c, t); const cell = sh.cells[xlK(ed.r, ed.c)]; if (ed.fmt && cell && !(cell.s && cell.s.fmt)) xlPatch(cell, { fmt: ed.fmt }); });   /* una somma automatica prende il formato di ciò che somma */
  else xlRead(x);
  if (move) xlStep(x, move[0], move[1]);
  return true;
}
/* una cella prende ciò che si è scritto: il suo stile e il suo commento restano */
function xlWrite(sh, r, c, text) {
  const k = xlK(r, c), old = sh.cells[k], asText = old && old.s && old.s.fmt === 'txt', rd = asText ? { v: text === '' ? null : text } : xlParseEntry(text);
  if (rd.v === null && rd.f === undefined) { if (old) { delete old.v; delete old.f; delete old.k; if (old.s && old.s.chk) old.v = false; else if (!old.s && !old.cm) delete sh.cells[k]; } return; }
  const cell = old || (sh.cells[k] = {}); delete cell.v; delete cell.f; delete cell.k;
  if (rd.f !== undefined) cell.f = rd.f; else cell.v = rd.v;
  if (rd.fmt && !(cell.s && cell.s.fmt)) cell.s = { ...cell.s, fmt: rd.fmt, ...(rd.dec !== undefined ? { dec: rd.dec } : {}) };
  if (cell.s && cell.s.chk && typeof cell.v !== 'boolean') { const s = { ...cell.s }; delete s.chk; cell.s = s; }
}
/* si può mettere un riferimento qui? Sì se il cursore viene dopo un segno che ne aspetta uno */
const xlWantsRef = (t, caret) => t[0] === '=' && /[=(;+\-*\/^&<>:]\s*$/.test(t.slice(0, caret));
const xlPicking = (x) => { const ed = x.ed; if (!ed) return false; const inp = xlEdInput(x); return inp.value[0] === '=' && (!!ed.pick || xlWantsRef(inp.value, inp.selectionStart)); };
function xlPickSet(x, r, c, r2, c2) {
  const ed = x.ed, inp = xlEdInput(x), t = inp.value, a = ed.pick ? ed.pick.a : inp.selectionStart, b = ed.pick ? ed.pick.b : inp.selectionEnd, si = x.wb.active;
  const name = (si !== ed.si ? `${xlQ(x.wb.sheets[si].name)}!` : '') + xlRangeName(xlNorm({ r, c, r2, c2 }));
  ed.pick = { a, b: a + name.length, r, c, r2, c2, si }; xlEdSet(x, t.slice(0, a) + name + t.slice(b), a + name.length); xlReveal(x, r2, c2); xlAsk(x);
}
function xlPickKey(x, dr, dc, extend) {
  const ed = x.ed, p = ed.pick && ed.pick.si === x.wb.active ? ed.pick : null; let r = p ? p.r2 : ed.si === x.wb.active ? ed.r : 0, c = p ? p.c2 : ed.si === x.wb.active ? ed.c : 0;
  if (dr) r = xlStepR(x, r, dr); if (dc) c = xlStepC(x, c, dc);
  if (p && extend) xlPickSet(x, p.r, p.c, r, c); else xlPickSet(x, r, c, r, c);
}
/* F4: il riferimento sotto il cursore gira fra A1, $A$1, A$1, $A1 */
function xlAbsCycle(x) {
  const inp = xlEdInput(x), t = inp.value, caret = inp.selectionStart; if (t[0] !== '=') return;
  const hit = xlRefsOf(t.slice(1)).find(([a, b]) => caret >= a + 1 && caret <= b + 1); if (!hit) return;
  const a = hit[0] + 1, b = hit[1] + 1, ref = t.slice(a, b), bang = ref.lastIndexOf('!') + 1, body = ref.slice(bang);
  const next = body.replace(/(\$?)([A-Za-z]{1,2})(\$?)(\d+)/g, (m, d1, col, d2, row) => (d1 && d2 ? `${col}$${row}` : !d1 && d2 ? `$${col}${row}` : d1 && !d2 ? `${col}${row}` : `$${col}$${row}`));
  x.ed.pick = null; xlEdSet(x, t.slice(0, a) + ref.slice(0, bang) + next + t.slice(b), a + bang + next.length);
}
/* sotto la cella che si scrive: i nomi delle funzioni che cominciano così, oppure gli argomenti di quella in cui si è */
function xlHint(x) {
  const ed = x.ed, el = x.hint; if (!ed) { el.hidden = true; return; } ed.ac = null;
  const inp = xlEdInput(x), t = inp.value, caret = inp.selectionStart === null ? t.length : inp.selectionStart; let html = '';
  if (ed.err) html = `<div class="xl-err">${esc(ed.err)}</div>`;
  else if (t[0] === '=') {
    const before = t.slice(0, caret), m = /(?:^=|[=(;+\-*\/^&<>,\s])([A-Za-zÀ-ÿ][\wÀ-ÿ.]*)$/.exec(before);
    if (m && t[caret] !== '(' && !ed.acOff) {
      const q = m[1].toUpperCase(), list = Object.keys(XL_FN).filter((n) => n.startsWith(q)).sort().slice(0, 7);
      if (list.length) { ed.ac = { list, i: 0, a: caret - m[1].length, b: caret }; html = `<div class="xl-ac" role="listbox" aria-label="Funzioni">${list.map((n, i) => `<button type="button" class="xl-aco" role="option" tabindex="-1" data-i="${i}" aria-selected="${i === 0}"><code><b>${esc(n.slice(0, q.length))}</b>${esc(n.slice(q.length))}</code><small>${esc(XL_FN[n][1])}</small></button>`).join('')}</div>`; }
    }
    if (!html) {
      const stack = []; let str = false; for (let i = 1; i < before.length; i++) { const ch = before[i]; if (ch === '"') str = !str; else if (str) continue; else if (ch === '(') { const nm = /([A-Za-zÀ-ÿ][\wÀ-ÿ.]*)$/.exec(before.slice(0, i)); stack.push({ n: nm ? nm[1].toUpperCase() : '', arg: 0 }); } else if (ch === ')') stack.pop(); else if (ch === ';' && stack.length) stack[stack.length - 1].arg++; }
      const top = stack[stack.length - 1], fn = top && XL_FN[top.n];
      if (fn) { const parts = fn[0] ? fn[0].split('; ') : []; let at = Math.min(top.arg, parts.length - 1); if (parts[at] === '…') at--; html = `<div class="xl-sig"><code>${esc(top.n)}(${parts.map((p, i) => (i === at ? `<b>${esc(p)}</b>` : esc(p))).join('; ')})</code><small>${esc(fn[1])}</small></div>`; }
    }
  }
  el.hidden = !html; if (!html) return; el.innerHTML = html;
  const host = x.el.getBoundingClientRect(), b = (ed.src === 'bar' || ed.si !== x.wb.active ? x.fxw : x.edEl).getBoundingClientRect(), h = el.offsetHeight, up = b.bottom + h + 10 > host.bottom && b.top - host.top > h + 10;
  el.style.left = `${clamp(b.left - host.left, 6, Math.max(6, host.width - el.offsetWidth - 6))}px`; el.style.top = `${up ? b.top - host.top - h - 6 : b.bottom - host.top + 6}px`;
}
function xlAcTake(x, i) { const ed = x.ed, ac = ed.ac; if (!ac) return; const inp = xlEdInput(x), t = inp.value, name = ac.list[i === undefined ? ac.i : i]; ed.pick = null; xlEdSet(x, `${t.slice(0, ac.a)}${name}(${t.slice(ac.b)}`, ac.a + name.length + 1); }

/* ——— la tastiera ——— */
function xlKey(x, e) {
  const mod = e.ctrlKey || e.metaKey, k = e.key, sh = e.shiftKey, hit = (fn) => { e.preventDefault(); e.stopPropagation(); fn(); };
  const arrow = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[k];
  if (x.ed) {
    const ed = x.ed, inp = e.target, ac = ed.ac;
    if (ac && (k === 'ArrowDown' || k === 'ArrowUp')) return hit(() => { ac.i = (ac.i + (k === 'ArrowDown' ? 1 : ac.list.length - 1)) % ac.list.length; $$('.xl-aco', x.hint).forEach((b, i) => b.setAttribute('aria-selected', String(i === ac.i))); });
    if (ac && (k === 'Tab' || k === 'Enter')) return hit(() => xlAcTake(x));
    if (k === 'Escape') return hit(() => { if (ac) { ed.acOff = true; xlHint(x); } else xlCancel(x); });
    if (k === 'Enter') return hit(() => xlCommit(x, mod ? null : [sh ? -1 : 1, 0], { all: mod }));
    if (k === 'Tab') return hit(() => xlCommit(x, [0, sh ? -1 : 1]));
    if (k === 'F2') return hit(() => { ed.kind = ed.kind === 'ins' ? 'mod' : 'ins'; x.el.dataset.ed = ed.kind; if (x.p) setWords(x.p); });
    if (k === 'F4') return hit(() => xlAbsCycle(x));
    if (arrow && !mod) {
      if (inp.value[0] === '=' && (ed.pick || (ed.kind === 'ins' && xlWantsRef(inp.value, inp.selectionStart)))) return hit(() => xlPickKey(x, arrow[0], arrow[1], sh));
      if (ed.kind === 'ins' && ed.src === 'cell' && !sh) return hit(() => xlCommit(x, arrow));
    }
    if (mod && !e.altKey && /^[biu]$/i.test(k)) return hit(() => xlToggle(x, k.toLowerCase()));
    e.stopPropagation(); return undefined;   /* il resto è del campo di testo: il cursore, la selezione, l'annulla di ciò che si scrive */
  }
  if (e.target !== x.inp) return undefined;
  if (e.altKey && !mod && (k === '=' || e.code === 'Digit0' || k === '≠')) return hit(() => xlAutoSum(x, 'SOMMA'));
  if (arrow) return hit(() => (mod ? xlJump(x, arrow[0], arrow[1], sh) : xlMove(x, arrow[0], arrow[1], sh)));
  if (k === 'Tab') return hit(() => xlStep(x, 0, sh ? -1 : 1));
  if (k === 'Enter') return hit(() => xlStep(x, sh ? -1 : 1, 0));
  if (k === 'F2') return hit(() => (sh ? xlCommentPop(x) : xlEdit(x, 'mod')));
  if (k === 'F3' && sh) return hit(() => xlFnPop(x));
  if (k === 'Delete') return hit(() => xlClear(x, 'content'));
  if (k === 'Backspace') return hit(() => xlEdit(x, 'ins', ''));
  if (k === 'Home') return hit(() => (mod ? xlSelect(x, x.fr, x.fc) : xlSelect(x, x.sel.ar, x.fc, { extend: false })));
  if (k === 'End' && mod) return hit(() => { const u = xlUsed(xlSh(x)); xlSelect(x, u.r2, u.c2); });
  if (k === 'PageDown' || k === 'PageUp') return hit(() => { const n = Math.max(1, Math.floor((x.H - x.hh - x.ry[x.fr]) / (XL_RH * x.z)) - 1), d = k === 'PageDown' ? 1 : -1; let r = x.sel.ar; for (let i = 0; i < n; i++) r = xlStepR(x, r, d); xlSelect(x, r, x.sel.ac, { extend: sh }); });
  if (k === 'Escape' && x.clip) return hit(() => { x.clip = null; xlAsk(x); xlRead(x); });
  if (k === 'Escape' && x.paint) return hit(() => xlPaintOff(x));
  if (k === ' ' && !mod && x.st.chk) return hit(() => xlCheck(x, x.sel.ar, x.sel.ac));
  if (!mod || e.altKey) return undefined;
  const c = e.code;
  if (sh) {
    if (c === 'KeyL') return hit(() => xlFilterToggle(x));
    if (c === 'KeyZ') return hit(() => xlUndo(x, 1));
    if (c === 'Backquote') return hit(() => xlStyle(x, { fmt: null, dec: null }));
    if (c === 'Digit1') return hit(() => xlStyle(x, { fmt: 'num', dec: 2 }));
    if (c === 'Digit3') return hit(() => xlStyle(x, { fmt: 'date', dec: null }));
    if (c === 'Digit5') return hit(() => xlStyle(x, { fmt: 'pct', dec: null }));
    if (c === 'Digit7') return hit(() => xlBorders(x, 'outside'));
    if (c === 'Minus') return hit(() => xlBorders(x, 'none'));
    if (c === 'Digit9') return hit(() => xlHide(x, 'row', false));
    if (c === 'Digit0') return hit(() => xlHide(x, 'col', false));
    return undefined;
  }
  if (c === 'KeyZ') return hit(() => xlUndo(x, -1));
  if (c === 'KeyY') return hit(() => xlUndo(x, 1));
  if (c === 'KeyB' || c === 'Digit2') return hit(() => xlToggle(x, 'b'));
  if (c === 'KeyI' || c === 'Digit3') return hit(() => xlToggle(x, 'i'));
  if (c === 'KeyU' || c === 'Digit4') return hit(() => xlToggle(x, 'u'));
  if (c === 'Digit5') return hit(() => xlToggle(x, 'st'));
  if (c === 'Digit9') return hit(() => xlHide(x, 'row', true));
  if (c === 'Digit0') return hit(() => xlHide(x, 'col', true));
  if (c === 'KeyA') return hit(() => xlSelectRange(x, { r1: 0, c1: 0, r2: XL_ROWS - 1, c2: XL_COLS - 1 }, { whole: 'all', reveal: false }));
  if (c === 'KeyD') return hit(() => xlFillDir(x, 'down'));
  if (c === 'KeyR') return hit(() => xlFillDir(x, 'right'));
  if (c === 'KeyG') return hit(() => { x.name.focus(); x.name.select(); });
  if (c === 'Space') return hit(() => { const a = xlNorm(x.sel); xlSelectRange(x, { r1: 0, r2: XL_ROWS - 1, c1: a.c1, c2: a.c2 }, { whole: 'col', reveal: false }); });
  return undefined;
}

/* ——— il puntatore ——— */
function xlHit(x, e, inside) {
  const b = x.body.getBoundingClientRect(), sh = xlSh(x), z = x.z; let px = e.clientX - b.left, py = e.clientY - b.top;
  if (inside) { px = clamp(px, x.hw + 1, x.W - 2); py = clamp(py, x.hh + 1, x.H - 2); }
  const r = xlRowAt(x, py), c = xlColAt(x, px), h = { px, py, r, c, zone: 'cell' };
  if (px < x.hw && py < x.hh) h.zone = 'corner';
  else if (py < x.hh) { const l = xlX(x, c), rt = l + x.cx[c + 1] - x.cx[c]; if (rt - px <= 5) h.zone = 'colb'; else if (px - l <= 4 && c > 0) { h.zone = 'colb'; h.c = c - 1; } else h.zone = 'colh'; }
  else if (px < x.hw) { const t = xlY(x, r), bt = t + x.ry[r + 1] - x.ry[r]; if (bt - py <= 4) h.zone = 'rowb'; else if (py - t <= 3 && r > 0) { h.zone = 'rowb'; h.r = r - 1; } else h.zone = 'rowh'; }
  else {
    const a = xlNorm(x.sel), fx = xlX(x, a.c2) + x.cx[a.c2 + 1] - x.cx[a.c2] - 1, fy = xlY(x, a.r2) + x.ry[a.r2 + 1] - x.ry[a.r2] - 1, cell = sh.cells[xlK(r, c)], cl = xlX(x, c), cw = x.cx[c + 1] - x.cx[c];
    if (!x.ed && !x.sel.whole && !x.paint && x.mode === 'modifica' && Math.abs(px - fx) <= 6 && Math.abs(py - fy) <= 6) h.zone = 'fill';
    else if (sh.filter && r === sh.filter.r1 && c >= sh.filter.c1 && c <= sh.filter.c2 && px >= cl + cw - 21 * z) h.zone = 'filter';
    else if (cell && cell.s && cell.s.chk && typeof xlVal(x.wb, x.wb.active, r, c) === 'boolean' && Math.abs(px - cl - cw / 2) <= 11 * z) h.zone = 'check';
  }
  return h;
}
function xlDown(x, e) {
  if (e.button !== 0) return; const h = xlHit(x, e); ofPopOff(); closeMenu(); xlNoteOff(x);
  const drag = (kind, o) => { x.drag = { kind, last: e, ...o }; try { x.scroll.setPointerCapture(e.pointerId); } catch (err) { /* un puntatore finto non si cattura */ } xlMarks(x); };
  if (x.ed && xlPicking(x) && h.zone !== 'corner' && h.zone !== 'colb' && h.zone !== 'rowb') {
    if (h.zone === 'colh') xlPickSet(x, 0, h.c, XL_ROWS - 1, h.c); else if (h.zone === 'rowh') xlPickSet(x, h.r, 0, h.r, XL_COLS - 1); else { xlPickSet(x, h.r, h.c, h.r, h.c); drag('ref', { r: h.r, c: h.c }); }
    return;
  }
  if (x.ed && !xlCommit(x, null)) return;
  if (document.activeElement !== x.inp) x.inp.focus({ preventScroll: true });
  const s = x.sel;
  if (h.zone === 'corner') xlSelectRange(x, { r1: 0, c1: 0, r2: XL_ROWS - 1, c2: XL_COLS - 1 }, { whole: 'all', reveal: false });
  else if (h.zone === 'colb' || h.zone === 'rowb') { if (!xlCan(x)) return; drag(h.zone, { i: h.zone === 'colb' ? h.c : h.r, moved: false }); }
  else if (h.zone === 'colh') { if (e.shiftKey) { s.c2 = h.c; s.r = 0; s.r2 = XL_ROWS - 1; s.whole = 'col'; xlSelChanged(x, null); } else xlSelectRange(x, { r1: 0, r2: XL_ROWS - 1, c1: h.c, c2: h.c }, { whole: 'col', reveal: false }); x.sel.ar = xlRowAt(x, x.hh + x.ry[x.fr] + 1); xlSelChanged(x, null); drag('colh'); }
  else if (h.zone === 'rowh') { if (e.shiftKey) { s.r2 = h.r; s.c = 0; s.c2 = XL_COLS - 1; s.whole = 'row'; xlSelChanged(x, null); } else xlSelectRange(x, { r1: h.r, r2: h.r, c1: 0, c2: XL_COLS - 1 }, { whole: 'row', reveal: false }); x.sel.ac = xlColAt(x, x.hw + x.cx[x.fc] + 1); xlSelChanged(x, null); drag('rowh'); }
  else if (h.zone === 'fill') drag('fill', { fill: null });
  else if (h.zone === 'filter') { xlSelect(x, h.r, h.c); xlFilterPop(x, h.c); }
  else { if (e.shiftKey) xlSelect(x, h.r, h.c, { extend: true }); else xlSelect(x, h.r, h.c); if (h.zone === 'check' && !e.shiftKey && !x.paint) xlCheck(x, h.r, h.c); else drag('sel'); }
}
function xlDragMove(x, e) {
  const d = x.drag, h = xlHit(x, e, true), s = x.sel; d.last = e;
  if (d.kind === 'sel') { if (h.r !== s.r2 || h.c !== s.c2) xlSelect(x, h.r, h.c, { extend: true }); }
  else if (d.kind === 'colh') { if (h.c !== s.c2) { s.c2 = h.c; xlSelChanged(x, [s.ar, h.c]); } }
  else if (d.kind === 'rowh') { if (h.r !== s.r2) { s.r2 = h.r; xlSelChanged(x, [h.r, s.ac]); } }
  else if (d.kind === 'ref') { const p = x.ed && x.ed.pick; if (p && (h.r !== p.r2 || h.c !== p.c2)) xlPickSet(x, d.r, d.c, h.r, h.c); }
  else if (d.kind === 'fill') {
    const a = xlNorm(s), dr = h.r > a.r2 ? h.r - a.r2 : h.r < a.r1 ? h.r - a.r1 : 0, dc = h.c > a.c2 ? h.c - a.c2 : h.c < a.c1 ? h.c - a.c1 : 0;
    d.fill = !dr && !dc ? null : Math.abs(dr) * XL_RH >= Math.abs(dc) * XL_CW ? { r1: Math.min(a.r1, h.r), r2: Math.max(a.r2, h.r), c1: a.c1, c2: a.c2 } : { r1: a.r1, r2: a.r2, c1: Math.min(a.c1, h.c), c2: Math.max(a.c2, h.c) };
    if (d.fill) xlReveal(x, dr ? h.r : s.ar, dc && !dr ? h.c : s.ac); xlAsk(x);
    /* accanto al puntatore, ciò che finirà nell'ultima cella: la serie si vede prima di lasciarla */
    let say = ''; if (d.fill) { const sh = xlSh(x), vert = d.fill.c1 === a.c1 && d.fill.c2 === a.c2 && (d.fill.r1 !== a.r1 || d.fill.r2 !== a.r2), src = []; if (vert) for (let r = a.r1; r <= a.r2; r++) src.push(sh.cells[xlK(r, a.c1)] || null); else for (let c = a.c1; c <= a.c2; c++) src.push(sh.cells[xlK(a.r1, c)] || null); const cell = xlSeries(src, vert ? dr : dc, vert ? 1 : 0, vert ? 0 : 1); if (cell && cell.f === undefined && cell.v !== undefined) say = xlShow(cell.v, cell.s)[0]; }
    x.tip.hidden = !say; if (say) { const b = x.body.getBoundingClientRect(); x.tip.textContent = say; x.tip.style.transform = `translate(${Math.min(e.clientX - b.left + 14, x.W - x.tip.offsetWidth - 6)}px, ${Math.min(e.clientY - b.top + 18, x.H - 28)}px)`; }
  }
  else if (d.kind === 'colb' || d.kind === 'rowb') {
    const sh = xlSh(x), col = d.kind === 'colb', b = x.body.getBoundingClientRect(), pos = col ? e.clientX - b.left : e.clientY - b.top, from = col ? xlX(x, d.i) : xlY(x, d.i), size = clamp(Math.round((pos - from) / x.z), col ? 18 : 14, col ? 640 : 320);
    d.moved = true; if (col) { sh.cw[d.i] = size; delete sh.hc[d.i]; } else { sh.rh[d.i] = size; delete sh.hr[d.i]; }
    xlGeo(x); xlGoal(x, true); d.guide = from + Math.round(size * x.z); x.tip.hidden = false; x.tip.textContent = col ? `${size} px` : `${size} px`; x.tip.style.transform = `translate(${col ? d.guide + 8 : x.hw + 6}px, ${col ? x.hh + 6 : d.guide + 8}px)`; xlAsk(x);
  }
  /* trascinando oltre il bordo, il foglio scorre da solo */
  clearInterval(x.auto); x.auto = 0;
  if (d.kind !== 'colb' && d.kind !== 'rowb') { const b = x.body.getBoundingClientRect(), dx = e.clientX < b.left + x.hw ? -1 : e.clientX > b.right - 6 ? 1 : 0, dy = e.clientY < b.top + x.hh ? -1 : e.clientY > b.bottom - 6 ? 1 : 0; if (dx || dy) x.auto = setInterval(() => { if (!x.drag) { clearInterval(x.auto); return; } x.scroll.scrollLeft += dx * 46; x.scroll.scrollTop += dy * XL_RH * 2; x.sx = x.scroll.scrollLeft; x.sy = x.scroll.scrollTop; xlDragMove(x, x.drag.last); }, 70); }
}
function xlDragEnd(x) {
  const d = x.drag; if (!d) return; clearInterval(x.auto); x.auto = 0; x.drag = null; x.tip.hidden = true;
  if (d.kind === 'fill' && d.fill) xlFillTo(x, d.fill);
  else if ((d.kind === 'colb' || d.kind === 'rowb') && d.moved) xlDo(x, () => {}, { quiet: true, noflash: true });
  else if (d.kind === 'sel' && x.paint) xlPaintApply(x);
  xlAsk(x);
}
function xlHover(x, e) {
  const h = xlHit(x, e), cur = x.paint ? 'copy' : { colb: 'col-resize', rowb: 'row-resize', fill: 'crosshair', filter: 'pointer', check: 'pointer', cell: 'cell' }[h.zone] || 'default';
  if (x.scroll.style.cursor !== cur) x.scroll.style.cursor = cur;
  const cell = h.zone === 'cell' || h.zone === 'check' ? xlSh(x).cells[xlK(h.r, h.c)] : null, key = cell && cell.cm ? xlK(h.r, h.c) : -1;
  if (key === x.noteKey) return; clearTimeout(x.noteT); x.noteKey = key;
  if (key < 0) { xlNoteOff(x); return; } x.noteT = setTimeout(() => xlNoteShow(x, h.r, h.c), 260);
}
/* il cartellino di un commento, accanto alla sua cella */
function xlNoteShow(x, r, c) {
  const cell = xlSh(x).cells[xlK(r, c)], cm = cell && cell.cm, el = x.note; if (!cm || x.drag || x.ed) return;
  el.innerHTML = `<div><b>${esc(cm.who)}</b><time>${esc(cm.when)}</time></div><p>${esc(cm.text)}</p>${(cm.replies || []).map((q) => `<div class="xl-nre"><div><b>${esc(q.who)}</b><time>${esc(q.when)}</time></div><p>${esc(q.text)}</p></div>`).join('')}`;
  el.hidden = false; const l = xlX(x, c), w = x.cx[c + 1] - x.cx[c], t = xlY(x, r), nw = el.offsetWidth, nh = el.offsetHeight, right = l + w + 8 + nw <= x.W - 4;
  el.style.left = `${right ? l + w + 8 : Math.max(4, l - nw - 8)}px`; el.style.top = `${clamp(t - 2, x.hh + 2, Math.max(x.hh + 2, x.H - nh - 4))}px`;
  spring(el, 'snap', (v) => ({ opacity: o01(v * 1.5), transform: `translateX(${(right ? -6 : 6) * (1 - v)}px)` }));
}
function xlNoteOff(x) { clearTimeout(x.noteT); x.noteKey = -1; if (!x.note.hidden) x.note.hidden = true; }
/* un rettangolo dello schermo per una cella: lì nascono i riquadri che la riguardano */
function xlCellBox(x, r, c) { const b = x.body.getBoundingClientRect(), l = b.left + xlX(x, c), t = b.top + xlY(x, r), w = x.cx[c + 1] - x.cx[c], h = x.ry[r + 1] - x.ry[r]; return { left: l, top: t, right: l + w, bottom: t + h, width: w, height: h }; }

/* ——— le linguette dei fogli ——— */
function xlTabs(x, animate) {
  const box = x.tabs, wb = x.wb;
  box.innerHTML = `<i class="xl-sthumb" aria-hidden="true"></i>${wb.sheets.map((s, i) => `<button type="button" class="xl-st" role="tab" aria-selected="${i === wb.active}" tabindex="${i === wb.active ? 0 : -1}" data-si="${i}" data-tip="${esc(s.name)}"><i class="xl-dot"${s.color ? ` style="--c:${xlInk(x, s.color)}"` : ''}></i><span>${esc(s.name)}</span></button>`).join('')}`;
  x.tabSlide = glider($('.xl-sthumb', box), 'x'); xlTabPlace(x, false); void animate;
}
function xlTabPlace(x, animate) { const b = $(`.xl-st[data-si="${x.wb.active}"]`, x.tabs); if (b && b.offsetWidth && x.tabSlide) { x.tabSlide({ a: b.offsetLeft, b: b.offsetWidth }, animate, 'snap'); b.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } }
function xlSheetGo(x, i, animate = true) {
  const wb = x.wb, from = wb.active; if (i === from || i < 0 || i >= wb.sheets.length) return;
  if (x.ed && xlEdText(x)[0] !== '=') { if (!xlCommit(x, null)) return; }   /* una formula a metà resta aperta: si va a prendere un riferimento nell'altro foglio */
  xlNoteOff(x); xlFindOff(x); x.ui[from] = { sel: { ...x.sel }, sx: x.sx, sy: x.sy };
  wb.active = i; const u = x.ui[i]; x.sel = u ? { ...u.sel } : { r: 0, c: 0, r2: 0, c2: 0, ar: 0, ac: 0, whole: null };
  xlRefilter(x); xlGeo(x); x.scroll.scrollLeft = x.sx = u ? u.sx : 0; x.scroll.scrollTop = x.sy = u ? u.sy : 0;
  for (const b of $$('.xl-st', x.tabs)) { const on = Number(b.dataset.si) === i; b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1; } xlTabPlace(x, animate);
  xlGoal(x, true); xlEdPlace(x); xlDraw(x); xlMarks(x); xlRead(x); if (x.ed) xlHint(x);
  if (animate) spring(x.view, 'soft', (v) => ({ opacity: o01(0.3 + v), transform: `translateX(${(i > from ? 12 : -12) * (1 - v)}px)` }));
}

/* ——— nasce l'editor di un foglio di calcolo ——— */
function xlMake(id) {
  const x = XL[id] = { id, wb: xlSample(), z: 1, mode: 'modifica', sel: { r: 4, c: 0, r2: 4, c2: 0, ar: 4, ac: 0, whole: null }, cx: new Float64Array(XL_COLS + 1), ry: new Float64Array(XL_ROWS + 1), hid: new Set(), sx: 0, sy: 0, W: 0, H: 0, dpr: 1, hw: XL_HW, hh: XL_HH, fr: 0, fc: 0, hist: [], hi: 0, ed: null, clip: null, flash: [], find: null, showF: false, lastInk: '#d93a2b', lastFill: '#fff3bf', st: {}, on: false, col: {}, fam: '', wcache: new Map(), ui: {}, drag: null, paint: null, slide: null, pop: null, noteKey: -1, now: 0 };
  xlCalc(x.wb); x.hist = [{ json: xlSnap(x), si: 0, sel: { ...x.sel } }];
  const el = x.el = document.createElement('div'); el.className = 'xl'; el.dataset.mode = x.mode;
  x._barSpec = xlBarSpec(x);
  x.bar = ofBar(x._barSpec);
  el.innerHTML = `<div class="xl-fx"><input class="xl-name" type="text" spellcheck="false" autocomplete="off" aria-label="Casella del nome" data-tip="Casella del nome: scrivi un riferimento e premi Invio|Ctrl G"><button type="button" class="gb xl-fxb" data-fx="fn" aria-label="Inserisci funzione" data-tip="Inserisci funzione|Maiusc F3">${ic('fx')}</button><span class="xl-fxe" hidden><button type="button" class="gb" data-fx="no" aria-label="Annulla" data-tip="Annulla|Esc">${ic('close')}</button><button type="button" class="gb" data-fx="ok" aria-label="Conferma" data-tip="Conferma|↵">${ic('check')}</button></span><div class="xl-fxw"><div class="xl-mir" aria-hidden="true"></div><input class="xl-fin" type="text" spellcheck="false" autocomplete="off" aria-label="Barra della formula"></div></div>`
    + `<div class="xl-body"><div class="xl-view"><canvas class="xl-cv"></canvas><canvas class="xl-mk"></canvas></div><div class="xl-scroll"><div class="xl-space"></div></div><div class="xl-ed"><div class="xl-mir" aria-hidden="true"></div><input class="xl-in" type="text" spellcheck="false" autocomplete="off" autocapitalize="off" aria-label="Cella"></div><div class="xl-note" hidden></div><span class="xl-tip" hidden></span><i class="xl-hbar" aria-hidden="true"></i></div>`
    + `<div class="xl-foot"><div class="xl-sheets" role="tablist" aria-label="Fogli"></div><button type="button" class="gb xl-add" data-add aria-label="Inserisci foglio" data-tip="Inserisci foglio">${ic('plus')}</button><span class="xl-stats" aria-live="polite"></span></div><div class="xl-hint" hidden></div>`;
  el.prepend(x.bar.el);
  const q = (s) => $(s, el);
  Object.assign(x, { body: q('.xl-body'), view: q('.xl-view'), cv: q('.xl-cv'), mk: q('.xl-mk'), scroll: q('.xl-scroll'), space: q('.xl-space'), edEl: q('.xl-ed'), inp: q('.xl-in'), inpMir: q('.xl-ed .xl-mir'), note: q('.xl-note'), tip: q('.xl-tip'), hbar: q('.xl-hbar'), name: q('.xl-name'), fxw: q('.xl-fxw'), fin: q('.xl-fin'), finMir: q('.xl-fxw .xl-mir'), tabs: q('.xl-sheets'), stats: q('.xl-stats'), hint: q('.xl-hint') });
  if (typeof fbAttachOffice === 'function') fbAttachOffice('xlsx', x, x.bar, x._barSpec);
  x.ctx = x.cv.getContext('2d'); x.mtx = x.mk.getContext('2d');
  x.chase = chaser(8, 'glide', (v) => { x.cvv = v; xlMarks(x); });
  /* la griglia */
  x.scroll.addEventListener('mousedown', (e) => e.preventDefault());   /* il fuoco resta nel campo della cella */
  x.scroll.addEventListener('pointerdown', (e) => xlDown(x, e));
  x.scroll.addEventListener('pointermove', (e) => { if (x.drag) xlDragMove(x, e); else xlHover(x, e); });
  x.scroll.addEventListener('pointerup', () => xlDragEnd(x)); x.scroll.addEventListener('pointercancel', () => xlDragEnd(x));
  x.scroll.addEventListener('pointerleave', () => { if (!x.drag) xlNoteOff(x); });
  x.scroll.addEventListener('dblclick', (e) => { const h = xlHit(x, e); if (h.zone === 'colb') xlAutoFit(x, 'col', h.c); else if (h.zone === 'rowb') xlAutoFit(x, 'row', h.r); else if (h.zone === 'cell') xlEdit(x, 'mod'); });
  x.scroll.addEventListener('contextmenu', (e) => { e.preventDefault(); xlCtx(x, e); });
  x.scroll.addEventListener('scroll', () => { x.sx = x.scroll.scrollLeft; x.sy = x.scroll.scrollTop; if (x.slide) xlSlideOff(x); xlEdPlace(x); xlNoteOff(x); xlHbar(x, true); if (x.ed) xlHint(x); xlAsk(x); }, { passive: true });
  x.scroll.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); if (x.zstop) { x.zstop(); x.zstop = null; } xlZoomSet(x, x.z * Math.exp(-e.deltaY * 0.0016)); }, { passive: false });
  /* i due campi di testo: la cella e la barra della formula dicono sempre la stessa cosa */
  for (const inp of [x.inp, x.fin]) {
    inp.addEventListener('input', () => {
      if (x.mode !== 'modifica') { xlCan(x); inp.value = inp === x.fin ? xlEditText(xlSh(x).cells[xlK(x.sel.ar, x.sel.ac)]) : ''; return; }
      if (!x.ed) { x.ed = { si: x.wb.active, r: x.sel.ar, c: x.sel.ac, kind: 'ins', src: 'cell', pick: null, refs: [], ac: null, err: '', acOff: false }; el.dataset.ed = 'ins'; xlReveal(x, x.sel.ar, x.sel.ac); xlNoteOff(x); xlRead(x); }
      Object.assign(x.ed, { pick: null, err: '', acOff: false, src: inp === x.fin ? 'bar' : 'cell' }); xlEdSync(x, inp);
    });
    for (const ev of ['keyup', 'pointerup']) inp.addEventListener(ev, () => { if (x.ed && !x.ed.err) xlHint(x); });
  }
  x.fin.addEventListener('focus', () => { if (x.mode !== 'modifica') return; if (!x.ed) xlEdit(x, 'mod', undefined, 'bar'); else x.ed.src = 'bar'; });
  x.inp.addEventListener('focus', () => { if (x.ed) x.ed.src = 'cell'; });
  x.inp.addEventListener('copy', (e) => { if (x.ed) return; e.preventDefault(); e.clipboardData.setData('text/plain', xlCopy(x, false)); });
  x.inp.addEventListener('cut', (e) => { if (x.ed) return; e.preventDefault(); if (xlCan(x)) e.clipboardData.setData('text/plain', xlCopy(x, true)); });
  x.inp.addEventListener('paste', (e) => { if (x.ed) return; e.preventDefault(); xlPaste(x, e.clipboardData.getData('text/plain')); });
  x.hint.addEventListener('mousedown', (e) => { e.preventDefault(); const b = e.target.closest('.xl-aco'); if (b) xlAcTake(x, Number(b.dataset.i)); });
  q('.xl-fx').addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  q('.xl-fx').addEventListener('click', (e) => { const b = e.target.closest('[data-fx]'); if (!b) return; if (b.dataset.fx === 'ok') xlCommit(x, null); else if (b.dataset.fx === 'no') xlCancel(x); else xlFnPop(x, b); });
  /* la casella del nome: si scrive dove andare */
  x.name.addEventListener('focus', () => x.name.select());
  x.name.addEventListener('keydown', (e) => {
    e.stopPropagation(); if (e.key === 'Escape') { x.name.value = xlA1(x.sel.ar, x.sel.ac); x.inp.focus({ preventScroll: true }); return; } if (e.key !== 'Enter') return; e.preventDefault();
    const m = /^(?:(?:'([^']+)'|([^!]+))!)?\$?([A-Za-z]{1,2})\$?(\d+)(?::\$?([A-Za-z]{1,2})\$?(\d+))?$/.exec(x.name.value.trim()), si = m && (m[1] || m[2]) ? x.wb.sheets.findIndex((s) => s.name.toLowerCase() === (m[1] || m[2]).toLowerCase()) : x.wb.active;
    const a = m && xlNorm({ r: Number(m[4]) - 1, c: xlColIx(m[3]), r2: m[5] ? Number(m[6]) - 1 : Number(m[4]) - 1, c2: m[5] ? xlColIx(m[5]) : xlColIx(m[3]) });
    if (!m || si < 0 || a.r2 >= XL_ROWS || a.c2 >= XL_COLS) { tween(x.name, [{ translate: '0' }, { translate: '-3px' }, { translate: '3px' }, { translate: '0' }], 180); x.name.select(); return; }
    if (si !== x.wb.active) xlSheetGo(x, si); x.inp.focus({ preventScroll: true }); xlSelectRange(x, a);
  });
  x.name.addEventListener('blur', () => { x.name.value = xlA1(x.sel.ar, x.sel.ac); });
  /* le linguette */
  x.tabs.addEventListener('click', (e) => { const b = e.target.closest('.xl-st'); if (b && !b.classList.contains('editing')) { xlSheetGo(x, Number(b.dataset.si)); if (!x.ed) x.inp.focus({ preventScroll: true }); } });
  x.tabs.addEventListener('dblclick', (e) => { const b = e.target.closest('.xl-st'); if (b) xlSheetRename(x, Number(b.dataset.si)); });
  x.tabs.addEventListener('contextmenu', (e) => { const b = e.target.closest('.xl-st'); if (!b) return; e.preventDefault(); xlSheetMenu(x, Number(b.dataset.si), b, { x: e.clientX, y: e.clientY }); });
  x.tabs.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!d || e.target.closest('input')) return; e.preventDefault(); e.stopPropagation(); const n = clamp(x.wb.active + d, 0, x.wb.sheets.length - 1); xlSheetGo(x, n); const b = $(`.xl-st[data-si="${n}"]`, x.tabs); if (b) b.focus(); });
  q('.xl-add').addEventListener('click', () => xlSheetAdd(x));
  el.addEventListener('keydown', (e) => {
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && !e.altKey && !e.shiftKey && (k === 'f' || k === 'h')) { e.preventDefault(); e.stopPropagation(); xlFindOpen(x, k === 'h'); return; }
    if (e.key === 'Escape' && x.find && !x.ed) { e.stopPropagation(); xlFindOff(x); x.inp.focus({ preventScroll: true }); return; }
    if (e.target === x.inp || e.target === x.fin) { xlKey(x, e); return; }
    if (mod && !e.altKey && (k === 'z' || k === 'y') && !e.target.closest('input, textarea')) { e.preventDefault(); e.stopPropagation(); xlUndo(x, k === 'y' || e.shiftKey ? 1 : -1); }
  });
  /* il vassoio non ruba il fuoco alla griglia: un clic su un comando lascia la tastiera dov'era, e un menu che si
     chiude la restituisce. Chi invece ci arriva con Tab ci resta: il vassoio si usa anche da tastiera. */
  x.bar.el.addEventListener('mousedown', (e) => { if (e.target.closest('button')) e.preventDefault(); });
  x.bar.el.addEventListener('focusin', () => { if (performance.now() - xlTabT > 120) xlBack(x); });
  /* uscendo dall'editor, ciò che si stava scrivendo si conferma */
  el.addEventListener('focusout', (e) => { const to = e.relatedTarget; if (x.ed && to && !el.contains(to) && !to.closest('.of-pop, .context-menu')) { if (!xlCommit(x, null)) xlCancel(x); } });
  x.ro = new ResizeObserver(() => { if (!x.on || !x.fam) return; if (xlSize(x)) { xlDraw(x); xlMarks(x); xlEdPlace(x); xlHbar(x, false); xlTabPlace(x, false); } });
  return x;
}
/* quando il fuoco non è da nessuna parte (un riquadro appena chiuso se l'è portato via) i tasti vanno al foglio che si guarda */
let xlTabT = 0;
addEventListener('keydown', (e) => {
  if (jmpBusy(e)) return;   /* salta a ciò che vedi (salta.js) */
  if (e.key === 'Tab' || e.key.startsWith('Arrow')) xlTabT = performance.now();
  const a = document.activeElement; if (a && a !== document.body) return; const x = typeof FOCUS !== 'undefined' && FOCUS ? xlOf(FOCUS) : null;
  if (!x || !x.on || !x.el.isConnected || menuEl || ofPopNow || e.key === 'Tab') return; x.inp.focus({ preventScroll: true }); xlKey(x, e);
}, true);
/* l'indicatore dello scorrimento orizzontale: quello verticale è del pannello, come per ogni altro editor */
function xlHbar(x, show) {
  const sc = x.scroll, max = sc.scrollWidth - sc.clientWidth, track = x.W - x.hw - 12; if (max <= 0 || track <= 40) { x.hbar.style.opacity = '0'; return; }
  const w = Math.max(28, track * sc.clientWidth / sc.scrollWidth); x.hbar.style.width = `${w}px`; x.hbar.style.transform = `translateX(${x.hw + 6 + (track - w) * sc.scrollLeft / max}px)`;
  if (show) { x.hbar.style.opacity = '1'; clearTimeout(x.hbT); x.hbT = setTimeout(() => { x.hbar.style.opacity = '0'; }, 900); }
}
function xlsxMount(p, id) {
  const x = XL[id] || xlMake(id); x.p = p; x.on = true; x.W = 0; x.ro.observe(x.body);
  requestAnimationFrame(() => {
    if (!x.el.isConnected) return; xlTone(x); xlRefilter(x); xlGeo(x); xlSize(x); x.scroll.scrollLeft = x.sx; x.scroll.scrollTop = x.sy; xlGoal(x, true); xlTabs(x); xlEdPlace(x);
    xlDraw(x); xlMarks(x); xlRead(x); xlZoomSay(x); x.bar.fit(); x.bar.place(false); setHints(p); if (xlBusy(x)) xlLoop(x);
  });
  return x.el;
}
function xlsxLeave(p, keep) { for (const id in XL) { const x = XL[id]; if (x.p === p && x.on && id !== keep) { if (x.ed && !xlCommit(x, null)) xlCancel(x); x.on = false; x.ro.disconnect(); xlNoteOff(x); xlFindOff(x); cancelAnimationFrame(x.raf); cancelAnimationFrame(x.dirty); x.raf = x.dirty = 0; } } }
const xlsxScroller = (p) => { const x = xlOf(p); return x ? x.scroll : null; };
function xlsxWords(p) {
  const x = xlOf(p); if (!x) return ''; const sh = xlSh(x), ed = x.ed;
  const state = x.mode !== 'modifica' ? 'Visualizzazione' : !ed ? 'Pronto' : ed.pick ? 'Punta' : ed.kind === 'ins' ? 'Inserisci' : 'Modifica';
  if (x.hid.size && sh.filter) { const tot = sh.filter.r2 - sh.filter.r1; return `${state} · ${tot - x.hid.size} di ${tot} righe`; }
  return `${state} · ${xlA1(x.sel.ar, x.sel.ac)}`;
}
const xlsxHints = (p) => { const x = xlOf(p); return !x ? '' : x.mode !== 'modifica' ? 'Si guarda, si seleziona, si copia · <kbd>Ctrl F</kbd> cerca · <kbd>Ctrl</kbd> + rotella ingrandisce' : x.ed ? (xlEdText(x)[0] === '=' ? 'Un clic su una cella ne mette il riferimento · <kbd>F4</kbd> lo blocca col $ · <kbd>↵</kbd> conferma · <kbd>Esc</kbd> annulla' : '<kbd>↵</kbd> conferma e scende · <kbd>Tab</kbd> conferma e va a destra · <kbd>Esc</kbd> annulla') : '<kbd>F2</kbd> modifica · <kbd>=</kbd> comincia una formula · <kbd>Alt =</kbd> somma · <kbd>Ctrl F</kbd> cerca'; };
function xlsxMode(p, m) {
  const x = xlOf(p); if (!x) return 'modifica'; if (m === undefined || m === x.mode) return x.mode;
  if (x.ed && !xlCommit(x, null)) xlCancel(x);
  x.mode = m; x.el.dataset.mode = m; ofPopOff(); xlPaintOff(x); x.fin.readOnly = m !== 'modifica';
  x.bar.say(m === 'modifica' ? '' : `${ic('owl')}<span>Visualizzazione: il foglio com'è. Si guarda, si seleziona, si copia.</span>`);
  xlRead(x); xlAsk(x); setHints(p);
  return m;
}
const xlsxInfo = (id) => { const x = XL[id]; if (!x) return N[id].info; const n = x.wb.sheets.length, f = x.wb.sheets.reduce((a, s) => a + Object.values(s.cells).filter((c) => c.f !== undefined).length, 0); return `${n} ${n === 1 ? 'foglio' : 'fogli'} · ${f} formule`; };
/* la miniatura per lo scambiatore: l'angolo in alto del foglio aperto */
let xlThumbWb = null;
function xlsxThumb(id) {
  const x = XL[id]; if (!x && !xlThumbWb) { xlThumbWb = xlSample(); xlCalc(xlThumbWb); }
  const wb = x ? x.wb : xlThumbWb, si = wb.active, sh = wb.sheets[si], fake = { wb, showF: false }; let rows = '';
  for (let r = 0; r < 18; r++) { let tds = ''; for (let c = 0; c < 5; c++) { const cell = sh.cells[xlK(r, c)], s = (cell && cell.s) || {}, tb = xlTableAt(sh, r, c), head = tb && tb.head && r === tb.r1, [t, nat] = cell ? xlShown(fake, si, r, c, cell) : ['', 'left']; tds += `<td style="text-align:${s.al || nat}${s.b || head ? ';font-weight:600' : ''}${head ? `;background:${xlMix('#ffffff', XL_TSTYLES[tb.st][1], 0.16)};color:#1d1d1b` : ''}">${s.chk ? (t === 'VERO' ? '☑' : '☐') : esc(t)}</td>`; } rows += `<tr>${tds}</tr>`; }
  return `<div class="xl-th"><table><colgroup>${[0, 1, 2, 3, 4].map((c) => `<col style="width:${Math.round((sh.cw[c] || XL_CW) * 0.44)}px">`).join('')}</colgroup>${rows}</table></div>`;
}
const xlToneAll = () => { for (const id in XL) { const x = XL[id]; if (!x.fam) continue; xlTone(x); if (x.on) { xlTabs(x); xlAsk(x); } } };
new MutationObserver(xlToneAll).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', xlToneAll);
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { for (const id in XL) { XL[id].wcache.clear(); xlAsk(XL[id]); } });
