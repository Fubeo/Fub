/* ——— l'editor dei documenti: commenti, revisioni e i riquadri della barra destra (v31) ———
   I tre riquadri sono quelli che l'editor vero dichiara (editors/rich/side.ts: Commenti, Revisioni, Proprietà).
   Qui sono vivi: leggono il modello del documento che hai davanti (docx-model.js: `dxRevs`, `dxCmSpan`), un clic porta al
   punto, e ciò che fai nel riquadro (accettare, rifiutare, rispondere, risolvere) cambia il documento in un passo solo
   di Annulla. La pagina è dipinta: i lampi e i veli dei gesti sono riquadri sopra di lei (`.dx-over`). */

/* ——— le revisioni ——— */
/* dei riquadri sopra dei pezzi di testo: il lampo di una sostituzione trovata, il velo color carta di ciò che va via */
function dxPartBoxes(d, parts, cls) {
  const L = d.L; if (!L) return [];
  return parts.flatMap((x) => dxRects(d, L, { s: x.s, p: x.p, o: x.o0 }, { s: x.s, p: x.p, o: x.o1 })).map((r) => {
    const el = document.createElement('i'); el.className = `dx-r ${cls}`; el.setAttribute('style', dxBox(d, r)); d.over.append(el); return el;
  });
}
function dxFlash(d, parts) {
  if (reduced()) return;
  for (const el of dxPartBoxes(d, parts, 'dx-flash')) done(tween(el, [{ opacity: 1 }, { opacity: 0 }], 900, 'ease-out', { fill: 'forwards' }), () => el.remove());
}
/* accettare o rifiutare: ciò che va via sbiadisce sotto un velo color carta, poi il documento cambia (un passo solo) */
function dxResolve(d, revs, accept) {
  if (!revs.length || !dxCan(d)) return;
  const ids = revs.flatMap((r) => r.ids), gone = revs.flatMap((r) => r.parts.filter((x) => (x.k === 'ins') !== accept));
  const veil = reduced() ? [] : dxPartBoxes(d, gone, 'dx-veil');
  const fin = () => { for (const el of veil) el.remove(); dxDo(d, () => dxResolveIds(d, ids, accept)); };
  if (!veil.length) { fin(); return; }
  let last = null; for (const el of veil) last = tween(el, [{ opacity: 0 }, { opacity: 1 }], 170, undefined, { fill: 'forwards' });
  done(last, fin);
}
function dxRevHere(d, accept) { const r = dxRevAt(d, d.sel.f); if (r) dxResolve(d, [r], accept); }
/* la revisione scelta: il suo testo si seleziona e la pagina scorre fin lì; una sostituzione fa lampeggiare ciò che tolse */
function dxRevShow(d, r) {
  const a = r.parts[0], b = r.parts.filter((x) => x.s === a.s).pop(), A = { s: a.s, p: a.p, o: a.o0 }, B = { s: b.s, p: b.p, o: b.o1 };
  if (dxIsHF(A.s) && !d.hf) { const c = d.L && dxCaretAt(d.L, A); if (c) dxHFOn(d, c.pg); }
  else if (!dxIsHF(A.s) && d.hf) dxHFOff(d);
  dxSetSel(d, A, B); dxFocus(d);
  if (r.k === 'rep') requestAnimationFrame(() => requestAnimationFrame(() => dxFlash(d, r.parts.filter((x) => x.k === 'del'))));
}
/* l'ordine di lettura fra le storie del documento (corpo, celle, note, intestazioni), per «precedente» e «successiva» */
function dxReadOrder(d) {
  const at = new Map(); dxWalk(d, (par, s) => { if (!at.has(s)) at.set(s, at.size); });
  return (x) => [at.has(x.s) ? at.get(x.s) : 1e9, x.p, x.o];
}
const dxKeyCmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
function dxRevStep(d, dir) {
  const list = dxRevs(d); if (!list.length) return;
  const key = dxReadOrder(d), [a] = dxRange(d), here = key(a), at = list.map((r) => key({ s: r.parts[0].s, p: r.parts[0].p, o: r.parts[0].o0 }));
  let i = dir > 0 ? at.findIndex((k) => dxKeyCmp(k, here) > 0) : at.map((k) => dxKeyCmp(k, here) < 0).lastIndexOf(true);
  if (i < 0) i = dir > 0 ? 0 : list.length - 1;   /* in fondo si ricomincia dall'inizio, come in Word */
  dxRevShow(d, list[i]);
}

/* ——— i commenti ——— */
const dxQuote = (d, id) => { const sp = dxCmSpan(d, id); return sp ? sp.q : ''; };
function dxCommentNew(d) {
  const [a, f] = dxRange(d);
  if (dxSameP(a, f) || !dxSlice(d, a, f).map(dxPText).join('').replace(/￼/g, '').trim()) { toast('Seleziona prima il testo da commentare.'); return; }
  if (!dxCan(d)) return;
  const A = { ...a }, F = { ...f }, rect = dxCaretRect(d); dxMiniOff(d);
  ofPop(null, (el) => {
    el.classList.add('of-form', 'dx-thread'); el.innerHTML = `<label>Nuovo commento<textarea class="of-in" rows="3" placeholder="Scrivi che cosa ne pensi…"></textarea></label><div class="of-row"><span class="of-note">↵ invia · Maiusc ↵ va a capo</span><span class="grow"></span><button type="button" class="of-btn go" data-x="ok">Commenta</button></div>`;
    const ta = $('textarea', el), ok = () => {
      const text = ta.value.trim(); if (!text) return; ofPopOff(); dxBack(d);
      dxDo(d, () => {
        const id = dxNewId(d, 'c'), x = dxClampPos(d, A), y = dxClampPos(d, F); dxCmAdd(d, x, y, id); if (!dxCmSpan(d, id)) return false;
        d.comments.push({ id, who: DX_ME, when: 'adesso', text, replies: [], done: false }); d.sel = { a: { ...y }, f: { ...y } }; d.cmFresh = id;
      });
      requestAnimationFrame(() => requestAnimationFrame(() => { const b = d.cmFresh && $(`[data-cm-open="${d.cmFresh}"]`, d.marks); d.cmFresh = null; if (b && !reduced()) spring(b, 'soft', (v) => ({ transform: `scale(${0.4 + 0.6 * v})`, opacity: o01(v) })); }));
    };
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ok(); } });
    $('[data-x="ok"]', el).addEventListener('click', ok);
  }, { label: 'Nuovo commento', at: rect, center: true, focus: 'textarea', back: () => dxBack(d) });
}
const dxSay = (who, when, text) => `<div class="dx-say"><div><b>${esc(who)}</b><time>${esc(when)}</time></div><p>${esc(text)}</p></div>`;
/* il filo di un commento, dal suo fumetto nel margine */
function dxThread(d, id, anchor) {
  if (!dxCm(d, id)) return; d.cmOpen = id; dxRead(d); anchor = $(`[data-cm-open="${id}"]`, d.marks) || anchor;   /* il fumetto si è appena ridisegnato acceso */
  const who = dxCm(d, id).who, el = ofPop(anchor, (el) => {
    el.classList.add('of-form', 'dx-thread');
    /* il filo rilegge il commento ogni volta: dopo un passo di storia l'oggetto è un altro */
    const fill = () => { const c = dxCm(d, id); if (!c) { ofPopOff(); return; } el.innerHTML = `<q>${esc(dxQuote(d, id))}</q><div class="dx-says">${dxSay(c.who, c.when, c.text)}${c.replies.map((r) => dxSay(r.who, r.when, r.text)).join('')}</div><textarea class="of-in" rows="2" placeholder="Rispondi…" aria-label="Rispondi"></textarea><div class="of-row"><button type="button" class="of-btn" data-x="done">${c.done ? 'Riapri' : 'Risolvi'}</button><button type="button" class="of-btn" data-x="rm">Elimina</button><span class="grow"></span><button type="button" class="of-btn go" data-x="re">Rispondi</button></div>`; };
    fill();
    const reply = () => { const ta = $('textarea', el), text = ta.value.trim(); if (!text) { ta.focus(); return; } if (!dxDo(d, () => { const c = dxCm(d, id); if (!c) return false; c.replies.push({ who: DX_ME, when: 'adesso', text }); })) return; fill(); enter($('.dx-says', el).lastElementChild, 6); $('textarea', el).focus(); };
    el.addEventListener('click', (e) => { const x = e.target.closest('[data-x]'); if (!x) return; const k = x.dataset.x; if (k === 're') reply(); else if (k === 'done') { ofPopOff(); dxCommentDone(d, id); } else { ofPopOff(); dxCommentDrop(d, id); } });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.matches('textarea')) { e.preventDefault(); reply(); } });
  }, { label: `Commento di ${who}`, focus: 'textarea', done: () => { d.cmOpen = null; dxRead(d); } });
  if (!el) { d.cmOpen = null; dxRead(d); }
}
const dxCommentDone = (d, id) => dxDo(d, () => { const c = dxCm(d, id); if (!c) return false; c.done = !c.done; });
/* eliminare un commento toglie il segno dal testo e il filo; Annulla li riporta tutti e due */
function dxCommentDrop(d, id) {
  const c = dxCm(d, id); if (!c) return;
  if (dxDo(d, () => { dxCmDrop(d, id); d.comments = d.comments.filter((x) => x.id !== id); })) toast(`Commento di ${esc(c.who)} eliminato.`, { action: 'Annulla', run: () => dxUndo(d, -1), valid: dxValid(d) });
}
function dxCommentGo(d, id) {
  const sp = dxCmSpan(d, id); if (!sp) return;
  if (d.hf && !dxIsHF(sp.a.s)) dxHFOff(d);
  dxSetSel(d, sp.a, sp.a); dxFocus(d);
  requestAnimationFrame(() => requestAnimationFrame(() => { const b = $(`[data-cm-open="${id}"]`, d.marks); if (b && d.mode !== 'lettura') dxThread(d, id, b); }));
}
/* il commento sotto il cursore si accende anche nella barra destra, senza ridisegnarla */
function dxSideMark(d) { for (const x of $$('[data-dx-cm]', stackEl)) { if (x.dataset.dxCm === d.cmOn) x.setAttribute('aria-current', 'true'); else x.removeAttribute('aria-current'); } }

/* ——— i riquadri della barra destra ——— */
const dxCut80 = (t) => (t.length > 80 ? `${t.slice(0, 78)}…` : t);
function dxBoxBody(v, id) {
  const d = DX[id]; if (!d) return ['', ''];
  const act = (k, rid, name, icon) => `<button type="button" class="dx-ca" data-dx-${k}="${rid}" aria-label="${name}" data-tip="${name}">${ic(icon, 14)}</button>`;
  if (v === 'docx-revisioni') {
    const list = dxRevs(d), tog = `<div class="dx-side-top" data-k="docx-rev-top"><button type="button" class="tog" role="switch" aria-checked="${d.track}" data-dx-track><span>Registra modifiche</span><i></i></button></div>`;
    const body = (r) => (r.k === 'rep' ? `Cambiato: <del>${esc(dxCut80(r.text))}</del> → <ins>${esc(dxCut80(r.text2))}</ins>` : `${r.k === 'ins' ? 'Aggiunto' : 'Tolto'}: <${r.k}>${esc(dxCut80(r.text))}</${r.k}>`);
    return [list.length || '', tog + (list.length ? list.map((r) => `<div class="note-card click dx-card" data-k="docx-rev-${r.id}" data-dx-rev="${r.id}" role="link" tabindex="0"><div><b>${esc(r.who)}</b><time>${esc(r.when)}</time><span class="dx-cas">${act('acc', r.id, 'Accetta', 'check')}${act('rej', r.id, 'Rifiuta', 'close')}</span></div><p>${body(r)}</p></div>`).join('') + (list.length > 1 ? `<div class="dx-side-all" data-k="docx-rev-all"><button type="button" class="of-btn" data-dx-all="1">Accetta tutte</button><button type="button" class="of-btn" data-dx-all="0">Rifiuta tutte</button></div>` : '') : vuoto('docx-rev-0', 'Nessuna revisione.', 'Con «Registra modifiche» acceso, ciò che scrivi e ciò che togli restano segnati, da accettare o rifiutare.'))];
  }
  if (v === 'docx-commenti') {
    const key = dxReadOrder(d), list = d.comments.map((c) => [c, dxCmSpan(d, c.id)]).filter((x) => x[1]).sort((x, y) => dxKeyCmp(key(x[1].a), key(y[1].a)));
    return [list.length || '', list.length ? list.map(([c, sp]) => `<div class="note-card click dx-card" data-k="docx-cm-${c.id}" data-dx-cm="${c.id}" role="link" tabindex="0"${c.done ? ' data-done' : ''}${d.cmOn === c.id ? ' aria-current="true"' : ''}><q>${esc(dxCut80(sp.q))}</q><div><b>${esc(c.who)}</b><time>${esc(c.when)}</time><span class="dx-cas">${act('done', c.id, c.done ? 'Riapri' : 'Risolvi', c.done ? 'restore' : 'check')}${act('drop', c.id, 'Elimina', 'trash')}</span></div><p>${esc(c.text)}</p>${c.replies.map((r) => `<div class="dx-re"><div><b>${esc(r.who)}</b><time>${esc(r.when)}</time></div><p>${esc(r.text)}</p></div>`).join('')}${c.done ? '<small class="dx-res">Risolto</small>' : ''}</div>`).join('') : vuoto('docx-cm-0', 'Nessun commento.', 'Seleziona un pezzo di testo e premi <kbd>Ctrl Alt M</kbd>, oppure «Commento» nella sezione Revisione.')];
  }
  const text = dxPlain(d), [pw, ph] = dxSize(d), paper = DX_PAPER.find((x) => x[0] === d.paper) || DX_PAPER[0], marg = DX_MARGINS.find((x) => x[0] === d.marg), cm = (pt) => (pt / 72 * 2.54).toLocaleString('it-IT', { maximumFractionDigits: 1 });
  const title = id === 'docx-lettera' ? 'Richiesta di prestito' : N[id].t.replace(/\.\w+$/, ''), live = d.comments.filter((c) => dxCmSpan(d, c.id)).length;
  return ['', [['Titolo', title], ['Autore', 'Biblioteca civica'], ['Pagine', dxPaged(d) ? d.pages : '—'], ['Parole', d.words.toLocaleString('it-IT')], ['Caratteri', text.replace(/\s/g, '').length.toLocaleString('it-IT')], ['Carta', `${paper[1]} ${d.land ? 'orizzontale' : 'verticale'} · ${cm(pw)} × ${cm(ph)} cm`], ['Margini', marg ? marg[1] : '—'], ['Revisioni', dxRevs(d).length], ['Commenti', live], ['Segni a mano', dxInkIds(d).length], ['Cartella', (N[id].path || []).join(' / ') || 'Documenti']].map(([k, val], i) => qrow(v, i, k, 0, null, val)).join('')];
}
stackEl.addEventListener('click', (e) => {
  const d = dxOf(FOCUS); if (!d) return; const t = e.target, q = (k) => { const x = t.closest(`[data-dx-${k}]`); return x ? x.getAttribute(`data-dx-${k}`) : null; }, rev = (id) => dxRevs(d).filter((r) => r.id === id);
  let v;
  if (t.closest('[data-dx-track]')) dxTrack(d);
  else if ((v = q('acc')) !== null) dxResolve(d, rev(v), true);
  else if ((v = q('rej')) !== null) dxResolve(d, rev(v), false);
  else if ((v = q('all')) !== null) dxResolve(d, dxRevs(d), v === '1');
  else if ((v = q('done')) !== null) dxCommentDone(d, v);
  else if ((v = q('drop')) !== null) dxCommentDrop(d, v);
  else if ((v = q('rev')) !== null) { const r = rev(v)[0]; if (r) dxRevShow(d, r); }
  else if ((v = q('cm')) !== null) dxCommentGo(d, v);
});
