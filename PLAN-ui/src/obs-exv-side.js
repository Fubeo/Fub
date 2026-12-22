/* ——— v24: i riquadri del disegno di Excalidraw, la scheda nella nota, «Disegno a mano» ———
   Livelli, Design e Cronologia sono quelli dei disegni SVG (stesse righe, stessi campi − +, stesse note), letti dalla
   scena invece che dal sorgente. La scheda è la stessa superficie, più piccola, al posto dell'immagine incorporata:
   «Disegna qui» la apre, «Fatto» o Esc la chiudono. «Disegno a mano» crea il file come il comando del plugin
   («Create new drawing - EMBED into active document»): nome della nota + data, nella cartella degli allegati. */

/* ——— l'ingresso: margin.js chiede il contenuto di un riquadro ——— */
function exBoxBody(name, p) {
  const v = p && p.exv;
  if (!v) return ['', vuoto(`${name}-0`, 'Il disegno non è aperto.', 'Aprilo in un pannello: questo riquadro lo segue.')];
  if (name === 'ex-storia') return exhBody(v);
  if (!v.x || !v.x.ok) return ['', `<div class="svd-note svd-bad" data-k="${name}-note">${ic('code', 14)}<span>Il file non si legge: ${esc(v.x ? v.x.why : '')}. Il sorgente lo mostra com'è.</span></div>`];
  if (name === 'ex-livelli') return exlBody(v);
  if (name === 'ex-design') return exdBody(v);
  return ['', ''];
}
const EXD_VIEW = { 'ex-livelli': 'Per scegliere e chiudere col lucchetto', 'ex-design': 'Per cambiare colori e misure', 'ex-storia': 'Per tornare a un passo' };
const exdNote = (name) => `<div class="svd-note" data-k="${name}-note">${ic('pencil', 14)}<span>${EXD_VIEW[name]} passa a Modifica <kbd>Ctrl E</kbd></span></div>`;
const exdEdit = (v) => v.mode === 'modifica' && !!v.x && v.x.ok;
const exdSelKey = (v) => v.sel.join('|');

/* ——— Livelli: gli elementi dall'alto; i testi dentro una forma vanno con la forma ——— */
function exlBody(v) {
  const edit = exdEdit(v), out = [];
  if (!edit) out.push(exdNote('ex-livelli'));
  const L = exvLiveEls(v).filter((q) => !(q.type === 'text' && q.containerId && v.by[q.containerId] && !v.by[q.containerId].isDeleted)).reverse();
  if (!L.length) return ['', out.join('') + vuoto('ex-livelli-0', 'Il disegno è vuoto.', edit ? 'Ciò che disegni compare qui, dal più alto.' : 'Passa a Modifica per disegnare.')];
  for (const q of L.slice(0, SVL_MAX)) out.push(exlRow(v, q, edit));
  if (L.length > SVL_MAX) out.push(`<div class="svl-say" data-k="ex-livelli-more">E altri ${L.length - SVL_MAX}: sceglili sul disegno.</div>`);
  return [L.length, out.join('')];
}
function exlRow(v, q, edit) {
  const id = q.id, name = exvName(q, v.by), kind = exvKindOf(q), hid = v.hide.has(id), lock = !!q.locked, sel = edit && v.sel.includes(id);
  const btn = (what, on, icOn, icOff, tOn, tOff, live) => (live
    ? `<button type="button" class="svl-b" id="exl-${what}-${id}" data-exl-${what}${on ? ' data-on' : ''} aria-pressed="${on}" aria-label="${esc(`${on ? tOn : tOff} ${name}`)}" data-tip="${on ? tOn : tOff}">${ic(on ? icOn : icOff, 15)}</button>`
    : on ? `<span class="svl-b" data-on aria-hidden="true">${ic(icOn, 15)}</span>` : '');
  const label = `${kind[1]} ${name}${hid ? ', nascosto alla vista' : ''}${lock ? ', col lucchetto' : ''}${sel ? ', scelto' : ''}`;
  return `<div class="tree-row svl svo" data-k="ex-livelli-${id}" data-exl="${id}" tabindex="0" role="button" aria-label="${esc(label)}"${sel ? ' data-sel' : ''}${hid ? ' data-hid' : ''}${lock ? ' data-lock' : ''}>`
    + ic(kind[0]) + `<span class="row-name">${esc(name)}</span>`
    /* l'occhio nasconde solo alla vista (il file non cambia), quindi vale anche guardando; il lucchetto scrive nel file */
    + `<span class="svl-acts">${btn('eye', hid, 'eyeoff', 'eye', 'Mostra', 'Nascondi alla vista', true)}${btn('lock', lock, 'lock', 'unlock', 'Togli il lucchetto a', 'Chiudi col lucchetto', edit)}</span></div>`;
}
function exlPick(v, id, add) {
  const q = v.by[id]; if (!q || q.isDeleted) return;
  if (!exdEdit(v)) {   /* guardando: la riga porta la vista sull'elemento */
    const B = exvBounds([q]); if (!B) return;
    const pad = Math.max(B[2] - B[0], B[3] - B[1]) * 0.25 + 24, c = exvFrame(v, [B[0] - pad, B[1] - pad, B[2] + pad, B[3] + pad], 2);
    v.zm = 'free'; exvCam(v, c.z, c.ox, c.oy, true); return;
  }
  if (v.hide.has(id)) { v.hide.delete(id); exvRender(v); }
  exvSelect(v, add ? (v.sel.includes(id) ? v.sel.filter((k) => k !== id) : [...v.sel, id]) : [id]);
  /* se è fuori dalla vista, la vista lo raggiunge senza cambiare ingrandimento */
  const B = exvBounds([q]); if (!B) return;
  const [x0, y0, w, h] = exvRoom(v), [ax, ay] = exvScr(v, [B[0], B[1]]), [bx, by] = exvScr(v, [B[2], B[3]]);
  if (ax < x0 || ay < y0 || bx > x0 + w || by > y0 + h) { const cx = (B[0] + B[2]) / 2, cy = (B[1] + B[3]) / 2; v.zm = 'free'; exvCam(v, v.z, x0 + w / 2 - cx * v.z, y0 + h / 2 - cy * v.z, true); }
}
function exlEye(v, id) {
  const q = v.by[id]; if (!q) return; const on = !v.hide.has(id);
  if (on) { v.hide.add(id); v.sel = v.sel.filter((k) => k !== id); } else v.hide.delete(id);
  exvRender(v); exvOverlay(v); exkPaint(v); exvWhatSay(v); exvSide(v);
  exvSay(v, `${on ? 'Nascosto' : 'Di nuovo visibile'} «${exvName(q, v.by)}»${on ? ': solo alla vista, il file non cambia' : ''}`);
}
function exlLock(v, id) {
  const q = v.by[id]; if (!q || !exdEdit(v)) return;
  const on = !q.locked, all = [...exvMoveSet(v, [id])].map((k) => v.by[k]);
  for (const e of all) e.locked = on;
  if (on) v.sel = v.sel.filter((k) => k !== id);
  exvCommit(v, `${on ? 'Chiuso col lucchetto' : 'Tolto il lucchetto a'} ${exvWhat(v, [q])}`, all);
}

/* ——— Design: i colori, poi le misure e il tratto, per ciò che è scelto ——— */
const EXD_F = {
  x: { t: 'X', step: 1 }, y: { t: 'Y', step: 1 }, w: { t: 'L', long: 'Larghezza', min: 1, step: 1 }, h: { t: 'A', long: 'Altezza', min: 1, step: 1 },
  a: { t: 'Rotazione', unit: '°', step: 15, wrap: 360 }, sw: { t: 'Spessore', min: 0.5, max: 40, step: 1 },
  op: { t: 'Opacità', unit: ' %', min: 0, max: 100, step: 10 }, fs: { t: 'Testo', long: 'Dimensione del testo', min: 4, max: 400, step: 4 },
};
/* il valore comune di una proprietà, o null se la scelta è mista */
function exdSame(list, f) { const vals = list.map(f); return vals.length && vals.every((x) => x === vals[0]) ? vals[0] : null; }
function exdBody(v) {
  if (!exdEdit(v)) return ['', exdNote('ex-design')];
  const S = exvSelEls(v);
  if (!S.length) return ['', vuoto('ex-design-0', 'Niente di scelto.', 'Scegli qualcosa sul disegno o nei Livelli: qui ne cambi i colori, il tratto, il testo e le misure.')];
  const E = S.flatMap((q) => [q, ...exvInner(v, q)]), fits = (k) => E.filter((e) => exvFits(e, k)), one = S.length === 1 ? S[0] : null, sk = exdSelKey(v);
  const B = exvBounds(S), kind = one ? exvKindOf(one) : null;
  const head = `<div class="svd-head" data-k="ex-design-head">${ic(one ? kind[0] : 'layers')}<b>${esc(one ? exvName(one, v.by) : `${S.length} elementi`)}</b>${one && exvName(one, v.by) !== kind[1] ? `<small>${esc(kind[1])}</small>` : ''}${S.some((q) => q.locked) ? `<small>${ic('lock', 12)} col lucchetto</small>` : ''}</div>`;
  const swatches = (k, base) => {
    const cur = exdSame(fits(k), (e) => exCol(e[EXV_PROP[k]], k === 'bg' ? 'transparent' : '#1e1e1e'));
    const list = [...base]; if (cur && !list.includes(cur)) list.push(cur);
    const t = k === 'bg' ? 'Sfondo' : 'Tratto';
    return `<div class="svd-sw" role="group" aria-label="${t}" data-k="ex-design-sw-${k}">${list.map((c) => `<button type="button" class="pdk-c svd-c" id="exd-${k}-${c.replace('#', '')}" data-exd-c="${k}" data-c="${c}" aria-pressed="${c === cur}" aria-label="${esc(`${t}: ${c === 'transparent' ? 'nessuno' : c}`)}" data-tip="${c === 'transparent' ? 'Nessuno' : c}"${c === 'transparent' ? ' data-none' : ''} style="--c:${c === 'transparent' ? 'transparent' : svkInk(c, v)}"></button>`).join('')}</div>`;
  };
  const deg = (q) => Math.round((((q.angle || 0) * 180) / Math.PI) % 360);
  const V = { x: B[0], y: B[1], w: B[2] - B[0], h: B[3] - B[1], a: exdSame(S, deg), sw: exdSame(fits('sw'), (e) => e.strokeWidth), op: exdSame(E, (e) => e.opacity ?? 100), fs: exdSame(fits('fs'), (e) => e.fontSize) };
  const field = (k, off) => {
    const f = EXD_F[k], val = V[k], txt = val === null || val === undefined ? '' : `${svdNum(val)}${f.unit || ''}`, dr = v.ed && v.ed.sel === sk && v.ed.k === k ? v.ed.val : txt;
    const lo = f.min !== undefined && val !== null && val <= f.min, hi = f.max !== undefined && val !== null && val >= f.max;
    return `<div class="svd-f" data-k="ex-design-f-${k}"><label for="exdf-${k}"${f.long ? ` title="${f.long}"` : ''}>${f.t}</label><div class="set-step svd-step" data-exd="${k}"${off ? ' data-off' : ''}>`
      + `<button type="button" class="st-b" data-exd-b="-1" tabindex="-1" aria-label="Diminuisci: ${f.long || f.t}"${off || lo ? ' disabled' : ''}>${ic('minus', 14)}</button>`
      + `<input type="text" class="st-v" id="exdf-${k}" inputmode="decimal" role="spinbutton" autocomplete="off" spellcheck="false" aria-label="${f.long || f.t}" value="${esc(dr)}" data-was="${esc(txt)}" data-sel="${esc(sk)}" placeholder="Misto"${val !== null ? ` aria-valuenow="${val}"` : ''}${off ? ' disabled' : ''}>`
      + `<button type="button" class="st-b" data-exd-b="1" tabindex="-1" aria-label="Aumenta: ${f.long || f.t}"${off || hi ? ' disabled' : ''}>${ic('plus', 14)}</button></div></div>`;
  };
  const locked = S.some((q) => q.locked), hasBg = fits('bg').length > 0;
  return ['', head
    + subHead('ex-design', 'stroke', 'Tratto', '') + swatches('stroke', EXV_STROKE)
    + (hasBg ? subHead('ex-design', 'bg', 'Sfondo', '') + swatches('bg', EXV_BG) : '')
    + subHead('ex-design', 'geo', 'Misure', '')
    + `<div class="svd-grid" data-k="ex-design-grid">${field('x', locked)}${field('y', locked)}${field('w', locked || V.w < 1e-6)}${field('h', locked || V.h < 1e-6)}${field('a', locked)}`
    + `${fits('sw').length ? field('sw', locked) : ''}${field('op', locked)}${fits('fs').length ? field('fs', locked) : ''}</div>`];
}
/* scrive un campo: le misure spostano o stirano tutta la scelta come le maniglie; il resto è lo stile di Excalidraw */
function exdApply(v, k, x) {
  const f = EXD_F[k], S = exvSelEls(v); if (!S.length || !exdEdit(v)) return false;
  if (f.wrap) x = ((x % f.wrap) + f.wrap) % f.wrap;
  if (f.min !== undefined) x = Math.max(f.min, x); if (f.max !== undefined) x = Math.min(f.max, x);
  if (k === 'sw' || k === 'fs') { exvStyle(v, k, exvR(x)); return true; }
  if (k === 'op') { exvStyle(v, 'op', Math.round(x)); return true; }
  if (S.some((q) => q.locked)) return false;
  const all = exvMoveSet(v, v.sel), o = { join: `exd-${k}:${exdSelKey(v)}`, wait: 1200 };
  const done = (label, ch) => { const re = exvRebind(exvEls(v), v.by, all).map((id) => v.by[id]); return exvCommit(v, `${label} ${exvWhat(v, S)}`, [...ch, ...re], o); };
  if (k === 'a') {
    const rad = exvR((x * Math.PI) / 180), ch = [];
    for (const q of S) for (const e of [q, ...exvInner(v, q)]) if (exvR(e.angle || 0) !== rad) { e.angle = rad; ch.push(e); }
    return ch.length ? done('Ruotato', ch) : false;
  }
  const B = exvBounds(S);
  if (k === 'x' || k === 'y') {
    const dx = k === 'x' ? x - B[0] : 0, dy = k === 'y' ? x - B[1] : 0; if (Math.abs(dx) + Math.abs(dy) < 1e-9) return false;
    for (const id of all) { const q = v.by[id]; q.x = exvR(q.x + dx); q.y = exvR(q.y + dy); }
    return done('Spostato', [...all].map((id) => v.by[id]));
  }
  /* larghezza e altezza: si stira dall'angolo in alto a sinistra; i testi restano in proporzione, come con le maniglie */
  const W = B[2] - B[0], H = B[3] - B[1], texty = S.some((q) => q.type === 'text');
  let sx = 1, sy = 1;
  if (k === 'w') { if (W < 1e-9) return false; sx = x / W; if (texty) sy = sx; } else { if (H < 1e-9) return false; sy = x / H; if (texty) sx = sy; }
  if (Math.abs(sx - 1) < 1e-9 && Math.abs(sy - 1) < 1e-9) return false;
  const mx = (px) => B[0] + (px - B[0]) * sx, my = (py) => B[1] + (py - B[1]) * sy;
  for (const id of all) {
    const q = v.by[id]; if (q.type === 'text' && q.containerId && all.has(q.containerId)) continue;
    if (q.points && q.points.length) { exvSetPts(q, exvAbs(q).map(([px, py]) => [mx(px), my(py)])); continue; }
    const nx = mx(q.x), ny = my(q.y); q.width = exvR(q.width * sx); q.height = exvR(q.height * sy); q.x = exvR(nx); q.y = exvR(ny);
    if (q.type === 'text') q.fontSize = exvR(Math.max(4, q.fontSize * sy));
  }
  for (const id of all) { const q = v.by[id]; for (const t of exvInner(v, q)) exvFitText(q, t); }
  return done('Ridimensionato', [...all].map((id) => v.by[id]));
}
/* un passo col meno e col più (Maiusc: dieci passi), a partire da ciò che c'è scritto nel campo */
function exdStep(v, box, dir, big) {
  const k = box.dataset.exd, f = EXD_F[k], i = $('.st-v', box);
  if (i.dataset.sel !== exdSelKey(v)) return;
  const base = svdParse(i.value) ?? svdParse(i.dataset.was) ?? exdFirst(v, k); if (base === null) return;
  v.ed = null; exdApply(v, k, base + dir * f.step * (big ? 10 : 1));
}
/* per un campo «Misto»: si parte dal primo elemento */
function exdFirst(v, k) {
  const q = exvSelEls(v)[0]; if (!q) return null;
  const t = q.type === 'text' ? q : exvInner(v, q)[0];
  return { a: Math.round(((q.angle || 0) * 180) / Math.PI), sw: q.strokeWidth, op: q.opacity ?? 100, fs: t ? t.fontSize : null }[k] ?? null;
}
function exdCommit(v, i) {
  const box = i.closest('.svd-step'), k = box.dataset.exd, s = i.value.trim();
  if (i.dataset.sel !== exdSelKey(v)) { v.ed = null; return; }
  if (s === i.dataset.was || (!s && !i.dataset.was)) { v.ed = null; box.removeAttribute('data-bad'); return; }
  const x = svdParse(s.replace(/°$/, ''));
  if (x === null) { box.setAttribute('data-bad', ''); i.setAttribute('aria-invalid', 'true'); return; }
  v.ed = null; box.removeAttribute('data-bad');
  if (!exdApply(v, k, x)) i.value = i.dataset.was;
}

/* ——— Cronologia: i passi del file, dal più recente; quelli disfatti stanno sopra, in grigio ——— */
function exhBody(v) {
  const H = exvHist(v.id), edit = exdEdit(v), un = H.undo, re = H.redo;
  if (!un.length && !re.length) return ['', vuoto('ex-storia-0', 'Nessun passo, per ora.', 'Ciò che cambi nel disegno o nel sorgente compare qui, dal più recente. Un clic ci torna.')];
  const row = (h, k, cur, fut) => `<div class="tree-row svh${fut ? ' svh-fut' : ''}" data-k="ex-storia-${k}" data-exh="${k}"${edit ? ' role="button" tabindex="0"' : ''}${cur ? ' aria-current="step"' : ''}`
    + ` aria-label="${esc(`${h ? h.label : 'Il file com\'era all\'apertura'}${cur ? ', adesso' : fut ? ', disfatto' : ''}`)}"><i class="svh-dot" aria-hidden="true"></i><span class="row-name">${esc(h ? h.label : un.length >= 200 ? 'Com\'era prima di questi passi' : 'Il file com\'era all\'apertura')}</span>${h ? `<time class="row-count">${svhWhen(h.at)}</time>` : ''}</div>`;
  const out = [];
  if (!edit) out.push(exdNote('ex-storia'));
  for (let j = 0; j < re.length; j++) out.push(row(re[j], `r${j}`, false, true));
  for (let i = un.length - 1; i >= 0; i--) out.push(row(un[i], `u${i}`, i === un.length - 1, false));
  out.push(row(null, 'o', !un.length, false));
  return [un.length || '', out.join('')];
}

/* ——— i gesti nei riquadri del disegno ——— */
const exdOf = (e) => { const p = FOCUS; return p && p.exv && e.target.closest && e.target.closest('.box[data-box^="ex-"]') ? p.exv : null; };
stackEl.addEventListener('click', (e) => {
  const v = exdOf(e); if (!v) return; const t = e.target; let x;
  if ((x = t.closest('.svd-step .st-b'))) { exdStep(v, x.closest('.svd-step'), Number(x.dataset.exdB), e.shiftKey); return; }
  if ((x = t.closest('[data-exd-c]'))) { if (exdEdit(v)) exvStyle(v, x.dataset.exdC, x.dataset.c); return; }
  if ((x = t.closest('[data-exh]'))) { if (exdEdit(v)) exvHistGo(v, x.dataset.exh); return; }
  const row = t.closest('[data-exl]'); if (!row) return;
  if (t.closest('[data-exl-eye]')) { exlEye(v, row.dataset.exl); return; }
  if (t.closest('[data-exl-lock]')) { exlLock(v, row.dataset.exl); return; }
  exlPick(v, row.dataset.exl, e.shiftKey || e.ctrlKey || e.metaKey);
});
stackEl.addEventListener('input', (e) => {
  const v = exdOf(e); if (!v) return; const t = e.target;
  if (t.matches('.svd-step .st-v')) { v.ed = { sel: t.dataset.sel, k: t.closest('.svd-step').dataset.exd, val: t.value }; t.closest('.svd-step').removeAttribute('data-bad'); t.removeAttribute('aria-invalid'); }
});
/* uscire da un campo lo scrive; ma se il fuoco torna subito a un campo con lo stesso id, era solo il riquadro che si ridisegnava */
stackEl.addEventListener('focusout', (e) => {
  const v = exdOf(e); if (!v) return; const t = e.target, id = t.id;
  if (!t.matches('.svd-step .st-v')) return;
  setTimeout(() => {
    const a = document.activeElement; if (a && a.id === id && a !== t) return;
    if (t.isConnected) exdCommit(v, t);
    else if (v.ed && v.ed.sel === exdSelKey(v)) { const k = v.ed.k, x = svdParse(v.ed.val); v.ed = null; if (x !== null) exdApply(v, k, x); }
  }, 0);
});
stackEl.addEventListener('keydown', (e) => {
  const v = exdOf(e); if (!v) return; const t = e.target, mod = e.ctrlKey || e.metaKey;
  const stop = () => { e.preventDefault(); e.stopPropagation(); };
  if (t.matches('.svd-step .st-v')) {
    const n = { ArrowUp: 1, ArrowDown: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (n) { stop(); exdStep(v, t.closest('.svd-step'), Math.sign(n), e.shiftKey || Math.abs(n) === 10); }
    else if (e.key === 'Enter') { stop(); exdCommit(v, t); }
    else if (e.key === 'Escape' && t.value !== t.dataset.was) { stop(); v.ed = null; t.value = t.dataset.was; t.closest('.svd-step').removeAttribute('data-bad'); t.removeAttribute('aria-invalid'); t.select(); }
    return;
  }
  if (t.closest('input, textarea')) return;
  /* fuori dai campi, Ctrl Z e Ctrl Y valgono per il disegno, come sulla superficie */
  if (mod && !e.altKey && (e.key.toLowerCase() === 'z' || e.key.toLowerCase() === 'y') && exdEdit(v)) { stop(); exvUndo(v, e.key.toLowerCase() === 'y' || e.shiftKey); return; }
  const row = t.closest('[data-exl], [data-exh]'); if (!row) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    const all = $$('[data-exl], [data-exh][tabindex]', row.closest('.box')), i = all.indexOf(row), to = all[i + (e.key === 'ArrowDown' ? 1 : -1)];
    stop(); if (to) to.focus({ preventScroll: false }); return;
  }
  if (row.dataset.exl && t === row && (e.key === 'Delete' || e.key === 'Backspace') && exdEdit(v)) {
    const q = v.by[row.dataset.exl]; if (!q || q.locked) return;
    stop(); const all = $$('[data-exl]', row.closest('.box')), next = all[all.indexOf(row) + 1] || all[all.indexOf(row) - 1], nk = next && next.dataset.k;
    exvRemove(v, [q.id]);
    requestAnimationFrame(() => { const n = nk && $(`[data-k="${CSS.escape(nk)}"]`, stackEl); if (n) n.focus({ preventScroll: true }); });
  }
});

/* ——— la scheda: il disegno incorporato si disegna dentro la nota ——— */
const exCardHost = (p, v) => $(`[data-exv-emb="${CSS.escape(`${v.id}|${v.at}`)}"]`, p.scroll);
function exCardPlace(p, v) {
  const c = exCardHost(p, v); if (!c) return false;
  const blk = c.closest('.ob-emb-ex'); blk.dataset.exvOpen = '';
  if (c.nextElementSibling !== v.el) c.after(v.el);
  return true;
}
function exCardOpen(p, to, at) {
  if (!p || !N[to] || !exIs(to)) return;
  if (p.exvCard) { if (p.exvCard.id === to && p.exvCard.at === at) { p.exvCard.stage.focus({ preventScroll: true }); return; } exCardClose(p, true); }
  const v = exvMake(p, to, true); v.at = at;
  if (!exCardPlace(p, v)) return;
  v.el.addEventListener('focusin', () => { v.foc = true; });
  /* dopo un giro: se la nota si ridisegna, la scheda esce e rientra nella pagina, e il fuoco va ridato (exCardRemount) */
  v.el.addEventListener('focusout', () => { setTimeout(() => { if (v.el.isConnected) v.foc = v.el.contains(document.activeElement); }, 0); });
  p.exvCard = v; exvOn(v); enter(v.el, 6);
  v.el.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' });
}
/* «Fatto», Esc o un altro file nel pannello: la scheda si chiude e torna l'immagine, ridisegnata */
function exCardClose(p, quiet) {
  const v = p && p.exvCard; if (!v) return;
  const hadFocus = v.el.contains(document.activeElement) || v.foc;
  exvOff(v); v.el.remove(); p.exvCard = null;
  const c = exCardHost(p, v), blk = c && c.closest('.ob-emb-ex'); if (blk) delete blk.dataset.exvOpen;
  if (quiet) return;
  obRefresh();
  if (hadFocus) { const b = $(`[data-exv-card="${CSS.escape(`${v.id}|${v.at}`)}"]`, p.scroll); if (b) b.focus({ preventScroll: true }); }
}
/* la nota si è ridisegnata (un'altra scrittura): la scheda torna al suo posto, e si rilegge se il disegno è cambiato altrove */
function exCardRemount(p) {
  const v = p.exvCard; if (!v) return;
  if (!exCardPlace(p, v)) { exCardClose(p, true); return; }
  if (exvLoad(v)) { exvRender(v); exkPaint(v); exvWhatSay(v); }
  if (v.foc && (!document.activeElement || document.activeElement === document.body)) v.stage.focus({ preventScroll: true });
}
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-exv-card]'); if (!b) return;
  const p = paneOf(b); if (!p) return;
  e.preventDefault(); const s = b.dataset.exvCard, i = s.lastIndexOf('|');
  exCardOpen(p, s.slice(0, i), Number(s.slice(i + 1)));
});

/* ——— «Disegno a mano»: un disegno nuovo incorporato nella nota, come il comando del plugin ——— */
/* la cartella, creata se manca: le cartelle stanno prima delle note, in ordine */
function exFolderMake(path) {
  let list = TREE;
  for (const name of path) {
    let d = list.find((x) => isDir(x) && x[0] === name);
    if (!d) { d = [name, 'folder', []]; const i = list.findIndex((x) => !isDir(x) || x[0].localeCompare(name, 'it') > 0); if (i < 0) list.push(d); else list.splice(i, 0, d); }
    list = d[2];
  }
}
/* il file del disegno, vuoto: nella cartella che il plugin chiede («./» vuol dire accanto a `near`), col nome `base` e l'ora.
   v25: lo usano «Disegno a mano» in una nota e «Disegno nuovo» sulla Lavagna */
function exMakeFile(near, base) {
  const c = OBS.cfg['obsidian-excalidraw-plugin'] || {}, app = OBS.cfg.app || {};
  /* dove: la cartella di Excalidraw se il plugin lo chiede, se no quella degli allegati di Obsidian («/» è la radice, «./» la cartella della nota) */
  const raw = c.embedUseExcalidrawFolder ? (c.folder ?? 'Excalidraw') : (app.attachmentFolderPath ?? '/');
  const rel = raw.startsWith('./'), parts = raw.replace(/^\.\//, '').split('/').filter((s) => s && s !== '.');
  const path = rel || raw === '.' ? [...near, ...parts] : parts;
  /* il nome: quello della nota, lo spazio, la data e l'ora (i valori del plugin, se il vault li cambia) */
  const name = `${c.drawingEmbedPrefixWithFilename !== false ? base : ''}${c.drawingFilnameEmbedPostfix ?? ' '}${obMoment(TODAY, c.drawingFilenameDateTime ?? 'YYYY-MM-DD HH.mm.ss')}`.trim() || 'Drawing';
  const title = obUnique(name.replace(/[*"\\/<>:|?#^[\]]/g, ' ').replace(/\s+/g, ' '), path);
  exFolderMake(path);
  const id = `ob-n${++OB_SEQ}`;
  const md = exToMd({ head: EX_HEAD, commented: false, compressed: c.compress !== false, embedded: '', scene: { type: 'excalidraw', version: 2, source: OB_EX_SCENE.source, elements: [], appState: { gridSize: null, viewBackgroundColor: '#ffffff' }, files: {} } });
  N[id] = { t: title, file: `${title}.excalidraw.md`, e: '✏️', w: 0, ob: true, md, path, dir: path[0] || '', ctime: TODAY }; OBS.orig[id] = '';
  const d = path.length && findDir(path.join('/')); if (d) d[2].push(id); else ROOT.push(id);
  obChanged(id);
  return { id, title, path };
}
function exNewInNote(nid) {
  if (!nid || !N[nid] || !N[nid].ob || exIs(nid)) { toast('«Disegno a mano» vale per le note di un vault di Obsidian: aprine una e riprova.'); return null; }
  const { id, title, path } = exMakeFile(N[nid].path || [], obName(nid));
  /* il collegamento più corto, come «shortest» di Obsidian; in fondo alla nota, perché qui non c'è un cursore */
  const tg = obResolve(`${title}.excalidraw`) === id ? `${title}.excalidraw` : [...path, `${title}.excalidraw`].join('/');
  N[nid].md = `${(N[nid].md || '').replace(/\n*$/, '')}\n\n![[${tg}]]\n`;
  obChanged(nid, { note: 'Incorporato un disegno nuovo' });
  MODE[id] = 'modifica';
  openBeside(id, PANES.find((q) => q.active === nid) || FOCUS); renderSide(true);
  toast(`<b>${esc(title)}</b> è nato in <b>${esc(path.join(' / ') || 'radice del vault')}</b> ed è incorporato in fondo a <b>${esc(N[nid].t)}</b>.`, { action: 'Mostra', run: () => reveal(id), valid: () => isNote(id) });
  return id;
}
