/* ——— Salta a ciò che vedi (jmp-), proposta della v23 ———
   Tieni premuto il tasto della voce «Salta a ciò che vedi» (di serie Alt J, nella scheda Scorciatoie): accanto a ogni
   controllo e collegamento visibile nella finestra compare una lettera. La batti e ci arrivi: un bottone o un
   collegamento si preme, un campo prende il fuoco. Finché nessuno lo chiama non c'è niente in vista.
   - Con Alt ancora premuto si batte la lettera; lasciato il tasto dopo averlo tenuto, le lettere spariscono (era uno
     sguardo). Un tocco breve invece le lascia accese finché non scegli, premi Esc, fai clic, scorri o la finestra
     cambia misura.
   - Le lettere sono quelle della tastiera, prima la riga di mezzo. Con più bersagli che lettere, gli ultimi in ordine di
     lettura ne hanno due, e nessuna etichetta è l'inizio di un'altra: si batte senza aspettare.
   - Vale un bersaglio solo se è davvero in vista: dentro la finestra, non coperto, non spento. Un punto della
     finestra appartiene al controllo più interno che lo contiene, così un bottone dentro una riga non si conta due volte.
   - Nell'editor contano i collegamenti e i controlli, non i blocchi di testo.
   Nell'app vera non c'è (nessuna traccia in apps/ né in crates/): è una proposta, e la voce porta «proposta». */
const JMP = { on: false, held: null, t0: 0, chord: '', typed: '', marks: [], layer: null, live: null };
const JMP_TAP = 300;   /* sotto questo tempo è un tocco: le lettere restano accese */
const JMP_ABC = 'asdfghjklqwertyuiopzxcvbnm';   /* prima la riga di mezzo, poi quella di sopra, poi quella di sotto */
const JMP_SEL = ['a[href]', 'a.lnk', 'button', 'input:not([type="hidden"])', 'select', 'textarea', 'summary', '[contenteditable="true"]', '[contenteditable="plaintext-only"]',
  '[role="button"]', '[role="link"]', '[role="tab"]', '[role="menuitem"]', '[role="menuitemradio"]', '[role="menuitemcheckbox"]', '[role="option"]', '[role="treeitem"]',
  '[role="checkbox"]', '[role="switch"]', '[role="radio"]', '[role="slider"]', '[role="spinbutton"]', '[role="gridcell"][tabindex]', '[data-note]', '.pill-in[data-person]',
  '[tabindex]:not([tabindex="-1"])'].join(', ');
const JMP_FIELD = ['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'image'];

/* il tasto premuto è quello della voce? (una sola battuta; le sequenze le riconosce kbWhich in menus.js) */
function jmpIs(e) {
  const c = kbEvent(e); if (!c) return false;
  const p = kbParse(kbBind('shell.jump'), KB_IX['shell.jump'].def);
  return p.ok && p.alts.some((a) => a.length === 1 && kbSame(a[0]) === kbSame(c));
}
/* per gli altri ascoltatori dei tasti (xlsx-edit.js): mentre le lettere sono accese, le lettere sono nostre */
const jmpBusy = (e) => JMP.on || jmpIs(e);

/* trasparente o nascosto, anche per via di un antenato (i controlli che compaiono solo al passaggio del puntatore) */
function jmpSeen(el) {
  if (getComputedStyle(el).pointerEvents === 'none') return false;
  if (el.checkVisibility) return el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  for (let n = el; n && n !== app; n = n.parentElement) { const cs = getComputedStyle(n); if (cs.visibility === 'hidden' || +cs.opacity < 0.05) return false; }
  return true;
}
/* i bersagli in vista, in ordine di lettura */
function jmpTargets() {
  const ar = app.getBoundingClientRect(), out = [], seen = new Set();
  const inWin = (el) => !!el.closest('#win');
  for (const el of app.querySelectorAll(JMP_SEL)) {
    if (el.closest('.jmp-layer, [hidden], [inert], [aria-hidden="true"]') || el.matches(':disabled, [aria-disabled="true"]')) continue;
    /* nell'editor: i blocchi di testo non sono controlli */
    if (inWin(el) && el.matches('[contenteditable], [tabindex]:not(a, button, input, select, textarea, [role])')) continue;
    const r = el.getBoundingClientRect();
    if (r.width < 4 || r.height < 4 || r.right <= ar.left || r.left >= ar.right || r.bottom <= ar.top || r.top >= ar.bottom) continue;
    if (!jmpSeen(el)) continue;
    /* davvero in vista: il punto colpito appartiene a questo bersaglio e non a uno che ci sta dentro o sopra */
    const x0 = Math.max(r.left, ar.left) + 1, x1 = Math.min(r.right, ar.right) - 1, y0 = Math.max(r.top, ar.top) + 1, y1 = Math.min(r.bottom, ar.bottom) - 1;
    const pts = [[(x0 + x1) / 2, (y0 + y1) / 2], [x0 + Math.min(6, (x1 - x0) / 2), (y0 + y1) / 2], [(x0 + x1) / 2, y0 + Math.min(4, (y1 - y0) / 2)]];
    let ok = false;
    for (const [x, y] of pts) { const h = document.elementFromPoint(x, y); if (h && (h === el || el.contains(h)) && h.closest(JMP_SEL) === el) { ok = true; break; } }
    if (!ok || seen.has(el)) continue;
    seen.add(el); out.push({ el, svg: el instanceof SVGElement, inl: getComputedStyle(el).display === 'inline', r: { left: Math.max(r.left, ar.left), top: Math.max(r.top, ar.top), right: Math.min(r.right, ar.right), bottom: Math.min(r.bottom, ar.bottom) } });
  }
  /* righe di 14 px: chi sta più o meno alla stessa altezza si legge da sinistra a destra */
  out.sort((a, b) => Math.round((a.r.top + a.r.bottom) / 28) - Math.round((b.r.top + b.r.bottom) / 28) || a.r.left - b.r.left);
  return out;
}

/* le etichette: tutte di una lettera se bastano; altrimenti le lettere meno comode diventano l'inizio di quelle di due */
function jmpLabels(n, abc) {
  const L = abc.length; if (n <= L) return [...abc].slice(0, n);
  let k = 1; while (k < L && (L - k) + k * L < n) k++;
  const singles = [...abc].slice(0, L - k), out = [...singles];
  for (const p of [...abc].slice(L - k)) for (const c of abc) out.push(p + c);
  return out.slice(0, n);
}

function jmpOpen(e) {
  if (JMP.on) { jmpClose(); return; }
  if (!tip.hidden) hideTip();   /* un menu aperto resta: anche le sue voci hanno una lettera */
  const held = [];
  if (e.altKey) held.push('Alt'); if (e.ctrlKey) held.push('Control'); if (e.metaKey) held.push('Meta'); if (e.shiftKey) held.push('Shift');
  JMP.held = held.length ? held : [e.key]; JMP.t0 = performance.now(); JMP.chord = kbEvent(e) || ''; JMP.typed = '';
  const own = JMP.chord.split('-').pop(), abc = [...JMP_ABC].filter((c) => c !== own).join('');   /* la lettera del tasto stesso chiude, non salta */
  const ts = jmpTargets(), labs = jmpLabels(ts.length, abc);
  if (!ts.length) { toast('Qui non c\'è niente da raggiungere.'); return; }
  const layer = JMP.layer = document.createElement('div');
  layer.className = 'jmp-layer' + (reduced() ? ' rm' : ''); layer.setAttribute('aria-hidden', 'true');
  const ar = app.getBoundingClientRect(), ox = ar.left + app.clientLeft, oy = ar.top + app.clientTop, W = app.clientWidth, H = app.clientHeight, placed = [];
  JMP.marks = ts.slice(0, labs.length).map((t, i) => {
    const lab = labs[i], w = 8 + lab.length * 8, h = 16, r = t.r, bw = r.right - r.left, bh = r.bottom - r.top;
    /* un'icona piccola o un collegamento nel testo: sull'angolo in alto a sinistra, sollevata, così l'icona e la parola
       restano leggibili. Una riga o un bottone largo: sul bordo sinistro, quasi tutta fuori (7 px dentro), a metà altezza
       (in alto, se è alto). Un nodo di un disegno (il grafo): al centro, sul pallino, perché il nome gli sta intorno. */
    const corner = t.inl || (bw <= 40 && bh <= 40), mid = t.svg && bw <= 40 && bh <= 40;
    let x = mid ? (r.left + r.right) / 2 - ox - w / 2 : corner ? r.left - ox - 4 : r.left - ox - w + 7;
    let y = mid ? (r.top + r.bottom) / 2 - oy - h / 2 : corner ? r.top - oy - 7 : bh > 30 ? r.top - oy + 2 : (r.top + r.bottom) / 2 - oy - h / 2;
    x = clamp(x, 2, W - w - 2); y = clamp(y, 2, H - h - 2);
    /* se ne copre un'altra prova di poco a sinistra, poi poco più su o più giù, poi a destra (fino a quattro volte) */
    const hits = (x, y) => placed.some((p) => x < p.x + p.w + 1 && p.x < x + w + 1 && y < p.y + p.h && p.y < y + h);
    if (hits(x, y)) {
      const alt = [[x - 4, y], [x, y - 9], [x, y + 9]].map(([a, b]) => [clamp(a, 2, W - w - 2), clamp(b, 2, H - h - 2)]).find(([a, b]) => !hits(a, b));
      if (alt) [x, y] = alt;
      else for (let k = 0; k < 4 && hits(x, y); k++) x = clamp(x + w + 2, 2, W - w - 2);
    }
    placed.push({ x, y, w, h });
    const b = document.createElement('span');
    b.className = 'jmp-mark'; b.style.left = x + 'px'; b.style.top = y + 'px'; b.style.width = w + 'px';
    b.innerHTML = [...lab].map((c) => `<i>${c.toUpperCase()}</i>`).join('');
    layer.append(b);
    return { el: t.el, lab, b };
  });
  app.append(layer);
  JMP.on = true; app.dataset.jumping = '';
  jmpSay();
  requestAnimationFrame(() => layer.classList.add('on'));
}
function jmpClose() {
  if (!JMP.on) return;
  JMP.on = false; JMP.held = null; JMP.typed = ''; JMP.marks = [];
  delete app.dataset.jumping;
  JMP.layer?.remove(); JMP.layer = null;
  if (typeof FOCUS !== 'undefined' && FOCUS) setHints(FOCUS);
}
/* nella riga dei suggerimenti, solo se è accesa (editor.hints, spenta di serie) */
function jmpSay() {
  if (!hintsOn()) return;
  stHints.innerHTML = 'Batti la lettera per arrivarci · <kbd>Esc</kbd> chiude';
  statusFit();
}
function jmpPaint() {
  const t = JMP.typed;
  for (const m of JMP.marks) {
    const hit = m.lab.startsWith(t);
    m.b.classList.toggle('off', !hit);
    [...m.b.children].forEach((c, i) => c.classList.toggle('done', hit && i < t.length));
  }
}
function jmpNo() {
  const l = JMP.layer; if (!l) return;
  l.classList.remove('no'); void l.offsetWidth; l.classList.add('no');
}
/* ci arriva: un campo prende il fuoco, il resto si preme */
function jmpGo(el) {
  jmpClose();
  const tag = el.tagName, typ = (el.getAttribute('type') || '').toLowerCase();
  const field = el.isContentEditable || tag === 'TEXTAREA' || tag === 'SELECT' || (tag === 'INPUT' && !JMP_FIELD.includes(typ)) || el.matches('[role="slider"], [role="spinbutton"]');
  el.focus?.({ preventScroll: true });
  if (field) { if (tag === 'INPUT' || tag === 'TEXTAREA') { try { const n = el.value.length; el.setSelectionRange(n, n); } catch (_) { /* i campi senza cursore */ } } return; }
  if (typeof el.click === 'function') el.click();
  else el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));   /* i nodi SVG non hanno click() */
}
/* la lettera battuta: con Alt premuto il sistema può dare un altro segno (il Mac), e allora vale il tasto fisico */
function jmpChar(e) {
  let c = [...e.key].length === 1 ? e.key.toLowerCase() : '';
  if (!/^[a-z]$/.test(c) && (e.altKey || e.metaKey) && /^Key[A-Z]$/.test(e.code)) c = e.code.slice(3).toLowerCase();
  return /^[a-z]$/.test(c) ? c : '';
}

/* i tasti: chiamata da menus.js prima di ogni altra cosa (dopo il trascinamento e lo scambiatore) */
function jmpKeydown(e) {
  if (!JMP.on) {
    if (e.repeat || !jmpIs(e)) return false;
    e.preventDefault(); e.stopPropagation(); jmpOpen(e); return true;
  }
  if (['Alt', 'Control', 'Meta', 'Shift', 'AltGraph'].includes(e.key)) return true;
  if (e.repeat) { e.preventDefault(); e.stopPropagation(); return true; }
  if (kbEvent(e) === JMP.chord) { e.preventDefault(); e.stopPropagation(); jmpClose(); return true; }   /* di nuovo il tasto: spegne */
  if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); jmpClose(); return true; }
  if (e.key === 'Backspace' && JMP.typed) { e.preventDefault(); e.stopPropagation(); JMP.typed = JMP.typed.slice(0, -1); jmpPaint(); return true; }
  const c = jmpChar(e);
  if (c) {
    e.preventDefault(); e.stopPropagation();
    const t = JMP.typed + c, hits = JMP.marks.filter((m) => m.lab.startsWith(t));
    if (!hits.length) { jmpNo(); return true; }
    if (hits.length === 1 && hits[0].lab === t) { jmpGo(hits[0].el); return true; }
    JMP.typed = t; jmpPaint(); return true;
  }
  /* un segno che non è una lettera non arriva al foglio; Tab, le frecce, Invio spengono e fanno il loro lavoro */
  if ([...e.key].length === 1) { e.preventDefault(); e.stopPropagation(); jmpNo(); return true; }
  jmpClose(); return false;
}
addEventListener('keyup', (e) => {
  if (!JMP.on || !JMP.held || !JMP.held.includes(e.key)) return;
  JMP.held = null;
  if (!JMP.typed && performance.now() - JMP.t0 > JMP_TAP) jmpClose();   /* tenuto e lasciato senza scegliere: era uno sguardo */
}, true);
addEventListener('blur', jmpClose);
addEventListener('resize', jmpClose);
document.addEventListener('pointerdown', () => { if (JMP.on) jmpClose(); }, true);
document.addEventListener('wheel', () => { if (JMP.on) jmpClose(); }, { capture: true, passive: true });
/* scorre un pannello: le lettere non starebbero più accanto ai loro bersagli. La pagina intera invece porta con sé la finestra e le lettere */
document.addEventListener('scroll', (e) => { if (JMP.on && e.target !== document && e.target !== document.documentElement) jmpClose(); }, true);
