/* ——— il sorgente del disegno ———
   Il testo del file con i colori della sintassi: una textarea trasparente sopra un <pre> colorato, con lo stesso
   carattere e le stesse misure, dentro un solo contenitore che scorre. La textarea è alta e larga quanto il testo, così
   le due cose scorrono insieme senza inseguirsi.

   Ciò che si scrive cambia il disegno dopo un attimo (SVS.WAIT), in un passo della cronologia che unisce la scrittura
   di seguito: Ctrl Z qui annulla come sul disegno. Se il file non si legge più, il disegno resta all'ultima versione
   buona e la riga dell'errore si accende nel margine. Il cursore nel testo sceglie l'elemento in cui sta; la scelta
   fatta sul disegno accende qui le sue righe e le porta in vista, senza togliere il fuoco a nessuno.
   Tab rientra di due spazi; Esc e poi Tab esce dal testo, come negli editor di codice. */
const SVS = { LH: 20, PAD: 8, WAIT: 250 };
function svsMake(v) {
  const el = document.createElement('div'); el.className = 'svs';
  el.innerHTML = `<div class="svs-scroll"><div class="svs-gut" aria-hidden="true"><div class="svs-nums"></div><div class="svs-gm"></div></div>`
    + `<div class="svs-code"><div class="svs-bands" aria-hidden="true"></div><pre class="svs-hl" aria-hidden="true"></pre>`
    + `<textarea class="svs-ta" spellcheck="false" autocomplete="off" autocapitalize="off" wrap="off" aria-label="Sorgente del disegno"></textarea></div></div>`
    + `<div class="svs-err" role="status" hidden></div>`;
  const s = { el, scroll: $('.svs-scroll', el), nums: $('.svs-nums', el), gm: $('.svs-gm', el), bands: $('.svs-bands', el), hl: $('.svs-hl', el), ta: $('.svs-ta', el), err: $('.svs-err', el), t: 0, raf: 0, lines: -1, esc: false, ls: null, lsOf: null };
  const ta = s.ta;
  ta.addEventListener('input', () => svsInput(v));
  ta.addEventListener('keydown', (e) => svsKey(v, e));
  ta.addEventListener('keyup', (e) => { if (!/^(Shift|Control|Alt|Meta)$/.test(e.key)) svsCaretSoon(v); });
  ta.addEventListener('pointerup', () => svsCaretSoon(v));
  ta.addEventListener('focus', () => { s.esc = false; });
  ta.addEventListener('blur', () => svsFlush(v));
  s.err.addEventListener('click', (e) => { if (e.target.closest('[data-svs=go]')) svsShowError(v); });
  return s;
}

/* ——— i colori ——— */
const svsE = (x) => x.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const svsSpan = (c, x) => (x ? `<span class="${c}">${svsE(x)}</span>` : '');
const svsEnt = (x) => svsE(x).replace(/&amp;(#?[\w]+);/g, '<span class="sx-e">&amp;$1;</span>');
const SVS_ATTR = /(\s+)|([^\s=/>"'<]+)|(=)|("[^"]*"?|'[^']*'?)|(\/?>)|([\s\S])/y;
function svsColor(t) {
  let out = '', i = 0; const n = t.length;
  while (i < n) {
    const lt = t.indexOf('<', i);
    if (lt < 0) { out += svsEnt(t.slice(i)); break; }
    out += svsEnt(t.slice(i, lt));
    if (t.startsWith('<!--', lt)) { const e = t.indexOf('-->', lt + 4), j = e < 0 ? n : e + 3; out += svsSpan('sx-c', t.slice(lt, j)); i = j; continue; }
    if (t.startsWith('<![CDATA[', lt)) { const e = t.indexOf(']]>', lt), j = e < 0 ? n : e + 3; out += svsSpan('sx-d', '<![CDATA[') + svsE(t.slice(lt + 9, e < 0 ? n : e)) + svsSpan('sx-d', e < 0 ? '' : ']]>'); i = j; continue; }
    if (t[lt + 1] === '?' || t[lt + 1] === '!') { const e = t.indexOf('>', lt), j = e < 0 ? n : e + 1; out += svsSpan('sx-d', t.slice(lt, j)); i = j; continue; }
    const m = /^<\/?([A-Za-z_][\w:.-]*)/.exec(t.slice(lt, lt + 120));
    if (!m) { out += svsSpan('sx-x', '<'); i = lt + 1; continue; }
    out += svsSpan('sx-p', m[0].slice(0, m[0].length - m[1].length)) + svsSpan('sx-t', m[1]); i = lt + m[0].length;
    /* gli attributi, fino alla fine del tag; un «<» a metà vuol dire che il tag non è finito: lì riparte il testo */
    const re = SVS_ATTR; re.lastIndex = i; let mm, closed = false;
    while (i < n && (mm = re.exec(t))) {
      if (mm[6] === '<') break;
      i = re.lastIndex;
      if (mm[1]) out += mm[1]; else if (mm[2]) out += svsSpan('sx-a', mm[2]); else if (mm[3]) out += svsSpan('sx-p', '=');
      else if (mm[4]) out += `<span class="sx-v">${svsEnt(mm[4])}</span>`;
      else if (mm[5]) { out += svsSpan('sx-p', mm[5]); closed = true; break; }
      else out += svsSpan('sx-x', mm[6]);
    }
    if (!closed && !mm) i = n;
  }
  return out;
}

/* ——— righe e misure ——— */
/* la riga (da 1) di un punto del testo: gli inizi di riga si contano una volta per testo */
function svsLine(s, t, at) {
  if (s.lsOf !== t) { s.lsOf = t; s.ls = [0]; for (let i = t.indexOf('\n'); i >= 0; i = t.indexOf('\n', i + 1)) s.ls.push(i + 1); }
  const L = s.ls; let a = 0, b = L.length - 1;
  while (a < b) { const m = (a + b + 1) >> 1; if (L[m] <= at) a = m; else b = m - 1; }
  return a + 1;
}
const svsTop = (line) => SVS.PAD + (line - 1) * SVS.LH;
function svsPaint(v) {
  const s = v.src, t = s.ta.value, lines = t.split('\n'), n = lines.length;
  s.hl.innerHTML = `${svsColor(t)}\n`;
  if (n !== s.lines) { s.lines = n; s.nums.textContent = Array.from({ length: n }, (_, i) => i + 1).join('\n'); s.el.style.setProperty('--svs-digits', String(String(n).length)); }
  let w = 0; for (const l of lines) { const k = l.length + (l.match(/\t/g) || []).length; if (k > w) w = k; }
  s.ta.style.width = `calc(${w + 3}ch + 24px)`; s.ta.style.height = `${n * SVS.LH + 2 * SVS.PAD}px`;
  svsGutter(v);
}

/* ——— scrivere ——— */
function svsInput(v) {
  const s = v.src; svsPaint(v); svsCaretReveal(v);
  clearTimeout(s.t); s.t = setTimeout(() => { s.t = 0; svsCommit(v); }, SVS.WAIT);
}
function svsCommit(v) {
  const s = v.src, d = v.d, t = s.ta.value; if (t === d.src) return;
  svgDo(d, 'Scritto nel sorgente', () => { d.src = t; svgReparse(d); }, { join: `src:${v.key}`, wait: 1500, sel: v.sel.map((p) => p.slice()) });
  svvChanged(d, v);
}
function svsFlush(v) { const s = v.src; if (!s || !s.t) return; clearTimeout(s.t); s.t = 0; svsCommit(v); }
function svsInsert(v, x) { const ta = v.src.ta; ta.setRangeText(x, ta.selectionStart, ta.selectionEnd, 'end'); svsInput(v); }
function svsKey(v, e) {
  const s = v.src, ta = s.ta, mod = e.ctrlKey || e.metaKey, k = e.key.length === 1 ? e.key.toLowerCase() : e.key, ro = ta.readOnly;
  if (e.key === 'Escape') { s.esc = true; return; }
  if (mod && !e.altKey && !e.shiftKey && k === 'u' && v.mode !== 'sorgente') { e.preventDefault(); e.stopPropagation(); svsFlush(v); svvSplit(v, false); v.stage.focus({ preventScroll: true }); return; }
  if (mod && !e.altKey && (k === 'z' || k === 'y')) {
    e.preventDefault(); e.stopPropagation(); if (ro) return;
    svsFlush(v); if (k === 'y' || e.shiftKey) svkRedo(v); else svkUndo(v); return;
  }
  if (ro || mod || e.altKey) return;
  if (e.key === 'Tab' && !e.shiftKey && !s.esc) { e.preventDefault(); svsInsert(v, '  '); return; }
  if (e.key === 'Enter') {
    const t = ta.value, a = ta.selectionStart, ls = t.lastIndexOf('\n', a - 1) + 1, ind = /^[ \t]*/.exec(t.slice(ls, a))[0];
    e.preventDefault(); svsInsert(v, `\n${ind}`); return;
  }
  s.esc = false;
}
/* il cursore resta in vista anche quando il testo cresce */
function svsCaretReveal(v) {
  const s = v.src, sc = s.scroll, top = svsTop(svsLine(s, s.ta.value, s.ta.selectionEnd)), h = sc.clientHeight;
  if (top < sc.scrollTop) sc.scrollTop = top - SVS.PAD; else if (top + SVS.LH > sc.scrollTop + h) sc.scrollTop = top + SVS.LH - h + SVS.PAD;
}

/* ——— il disegno e il testo si seguono ——— */
/* il testo torna quello del file (dopo un ritocco sul disegno, un annulla, un'altra vista): il cursore resta dov'era il
   primo cambiamento, così chi scrive non perde il segno */
function svsSync(v) {
  const s = v.src; if (!s) return; if (s.t) svsFlush(v);
  const ta = s.ta, d = v.d, t = d.src;
  ta.readOnly = v.mode === 'visualizzazione';
  if (ta.value !== t) {
    const old = ta.value, focus = document.activeElement === ta, top = s.scroll.scrollTop, left = s.scroll.scrollLeft;
    let i = 0; const m = Math.min(old.length, t.length); while (i < m && old.charCodeAt(i) === t.charCodeAt(i)) i++;
    ta.value = t;
    if (focus) ta.setSelectionRange(i, i);
    s.scroll.scrollTop = top; s.scroll.scrollLeft = left;
    svsPaint(v);
  } else if (s.lines < 0) svsPaint(v);
  else svsGutter(v);
}
/* le righe della scelta e la riga dell'errore */
function svsGutter(v) {
  const s = v.src, d = v.d; if (!s) return;
  const t = s.ta.value, same = t === d.src, LH = SVS.LH, band = [], gut = [];
  if (same && !d.err && d.good) {
    for (const p of v.sel) {
      const n = svgAt(d, p); if (!n) continue;
      const a = svsLine(s, t, n.s), b = svsLine(s, t, Math.max(n.s, n.ce - 1)), st = `top:${svsTop(a)}px;height:${(b - a + 1) * LH}px`;
      band.push(`<i class="svs-b" style="${st}"></i>`); gut.push(`<i class="svs-gb" style="${st}"></i>`);
    }
  }
  if (d.err) { const l = d.err.line; band.push(`<i class="svs-b svs-be" style="top:${svsTop(l)}px;height:${LH}px"></i>`); gut.push(`<i class="svs-ge" style="top:${svsTop(l)}px">${l}</i>`); }
  const hb = band.join(''), hg = gut.join('');
  if (s.bands._h !== hb) { s.bands.innerHTML = hb; s.bands._h = hb; }
  if (s.gm._h !== hg) { s.gm.innerHTML = hg; s.gm._h = hg; }
  const msg = d.err ? `${ic('code', 14)}<span>Riga ${d.err.line}: ${esc(d.err.msg)}.${d.good ? ' Il disegno resta all\'ultima versione buona.' : ''}</span><button type="button" class="of-btn" data-svs="go">Vai alla riga</button>` : '';
  if (s.err._h !== msg) { s.err._h = msg; s.err.innerHTML = msg; s.err.hidden = !msg; }
  s.el.toggleAttribute('data-err', !!d.err);
}
/* la scelta fatta sul disegno: le sue righe si accendono e, se non si vedono, vengono in vista */
function svsMark(v, fromSrc) {
  const s = v.src; if (!s) return; svsGutter(v);
  if (fromSrc || !(v.split || v.mode === 'sorgente') || !v.sel.length || v.d.err || s.ta.value !== v.d.src) return;
  const n = svgAt(v.d, v.sel[0]); if (!n) return;
  const sc = s.scroll, a = svsTop(svsLine(s, s.ta.value, n.s)), b = svsTop(svsLine(s, s.ta.value, Math.max(n.s, n.ce - 1))) + SVS.LH, h = sc.clientHeight;
  if (a >= sc.scrollTop + SVS.LH && b <= sc.scrollTop + h - SVS.LH) return;
  const top = b - a > h * 0.6 ? a - SVS.LH : a - h / 3;
  sc.scrollTo({ top: Math.max(0, top), left: 0, behavior: reduced() ? 'auto' : 'smooth' });
}
/* il cursore nel testo sceglie l'elemento in cui sta (fra due elementi, la scelta resta com'è) */
function svsCaretSoon(v) { const s = v.src; if (!s.raf) s.raf = requestAnimationFrame(() => { s.raf = 0; svsCaret(v); }); }
function svsCaret(v) {
  const s = v.src, d = v.d; if (s.t || s.ta.value !== d.src || d.err || !d.good || !v.ctx) return;
  const c = s.ta.selectionStart; let n = d.good.svg; const path = [];
  if (c < n.s || c > n.ce) return;
  for (;;) { const kids = svgEls(n), i = kids.findIndex((k) => c >= k.s && c <= k.ce); if (i < 0) break; n = kids[i]; path.push(i); }
  if (!path.length || (svgEls(n).length && c >= n.oe && c < n.cs)) return;
  while (path.length && !v.ctx.byPath.has(svvK(path))) path.pop();   /* <title>, <defs>: si sceglie ciò che li contiene */
  if (!path.length || (v.sel.length === 1 && svvK(v.sel[0]) === svvK(path))) return;
  if (v.scope && !(svvStarts(path, v.scope) && path.length > v.scope.length)) v.scope = null;
  svvSelect(v, [path], { fromSrc: true });
}
/* «Mostra» nell'avviso: il sorgente si apre e il cursore va sull'errore */
function svsShowError(v) {
  if (v.mode !== 'sorgente' && !v.split) svvSplit(v, true);
  const s = v.src, d = v.d; if (!d.err) return;
  requestAnimationFrame(() => {
    s.ta.focus({ preventScroll: true });
    if (s.ta.value === d.src) s.ta.setSelectionRange(d.err.at, d.err.at);
    const sc = s.scroll, top = svsTop(d.err.line);
    sc.scrollTo({ top: Math.max(0, top - sc.clientHeight / 3), behavior: reduced() ? 'auto' : 'smooth' });
  });
}
