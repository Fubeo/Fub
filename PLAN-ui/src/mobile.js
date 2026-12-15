/* ——— v50: il telefono (fogli dal basso, file in arrivo, spazio sul telefono, avvio) ———
   Le differenze dall'app, ognuna col suo perché:
   · Dove sta nell'app: apps/client/mobile.html, shells/mobile/* (bootstrap.ts, opened.ts, capture.ts, storage.ts,
     storage-ui.ts, viewport.ts), shells/scrittoio/mobile/* (bottom-sheets.ts, bottom-bar.ts, back.ts, mobile.css),
     public/avvio/* (avvio.css, stati.js) e src/avvio/consegna.ts.
   · «File e azioni in arrivo» (mobile-incoming): nell'app oggi usa colori di sistema grezzi (Canvas/CanvasText),
     senza velo né classi Fub e senza mostrare l'avviso incoming.capture.unverified che è già nel catalogo stringhe.
     Qui è un vero foglio dal basso di Fub con maniglia, velo, icona, badge coda («1 di 2»), fonte dichiarata, avviso
     ambra di sicurezza non verificata, campi stilati con validazione in linea e bottoni touch da 44 px.
   · «Spazio sul telefono» (mobile-storage): nell'app oggi è un <details> col testo di stato tecnico in inglese
     («shared: read_only · offline unverified») e frasi molto lunghe nei bottoni. Qui diventa un foglio dal basso con
     stato in italiano a pillole (connessione, spazio libero, stato del permesso), due schede di scelta chiare senza
     fallback silenzioso e i rimedi diretti per i casi Android SAF («Copia nel privato») e permesso revocato.
   · I fogli dal basso (Vault e Ispettore) riproducono la maniglia da 28 px (presa 44 px), il velo che schiarisce al
     trascinamento, la soglia di chiusura a 1/3 dell'altezza o slancio > 0,5 px/ms, lo snap-back e il binario inferiore
     a z-index 41 che permette di passare da un foglio all'altro con un tocco solo.
   · L'avvio riproduce i quattro stati reali (marchio, attesa, lento, guasto con Riprova e Copia i dettagli) e la
     consegna con la cascata mobile (#topbar, #panes, #rail scaglionati di 30 ms). */

const MB = {
  on: false,
  sheet: null,      /* 'sidebar' | 'inspector' | null */
  keyboard: false,
  incoming: [],
  storage: {
    mode: 'shared-ro',   /* 'choose' | 'private' | 'shared-rw' | 'shared-ro' | 'revoked' */
    online: true,
    freeMb: 2450,
    folder: 'Archivio condiviso',
    copied: false,
  },
  boot: null,       /* 'marchio' | 'attesa' | 'lento' | 'guasto' | null */
  prevWin: null,
  prevSide: 'open',
  prevInsp: 'open',
  wired: false,
};

function mbInitDOM() {
  if (MB.wired) return;
  MB.wired = true;
  /* barra di prova sopra il telefono (fuori da #app) */
  const dock = document.createElement('section');
  dock.className = 'mb-dock'; dock.id = 'mb-dock'; dock.hidden = true;
  dock.setAttribute('aria-label', 'Prove della vista telefono');
  dock.innerHTML = `<b>Telefono (390×780)</b>`
    + `<button type="button" class="pbtn" data-mb="sheet-side">${ic('folder', 14)}Foglio Vault</button>`
    + `<button type="button" class="pbtn" data-mb="sheet-insp">${ic('margin', 14)}Foglio Ispettore</button>`
    + `<button type="button" class="pbtn" data-mb="incoming">${ic('down', 14)}File in arrivo</button>`
    + `<button type="button" class="pbtn" data-mb="storage">${ic('collection', 14)}Spazio sul telefono</button>`
    + `<button type="button" class="pbtn" data-mb="boot-attesa">${ic('clock', 14)}Avvio: attesa</button>`
    + `<button type="button" class="pbtn" data-mb="boot-guasto">${ic('warn', 14)}Avvio: guasto</button>`
    + `<button type="button" class="pbtn" data-mb="kbd">${ic('keyboard', 14)}Tastiera</button>`;
  $('.scorri').before(dock);
  dock.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-mb]'); if (!b) return;
    const k = b.dataset.mb;
    if (k === 'sheet-side') mbSheet(MB.sheet === 'sidebar' ? null : 'sidebar');
    else if (k === 'sheet-insp') mbSheet(MB.sheet === 'inspector' ? null : 'inspector');
    else if (k === 'incoming') mbIncomingDemo();
    else if (k === 'storage') mbStorageOpen();
    else if (k === 'boot-attesa') mbBootShow('attesa');
    else if (k === 'boot-guasto') mbBootShow('guasto');
    else if (k === 'kbd') mbKeyboard(!MB.keyboard);
  });

  /* bottone ispettore nella barra inferiore (#rail-foot) */
  const rf = $('#rail-foot');
  if (rf && !$('.rail-btn-inspector', rf)) {
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'rail-btn rail-btn-inspector';
    btn.setAttribute('aria-controls', 'right-pane'); btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Mostra o nascondi l\'ispettore');
    btn.innerHTML = ic('margin', 20);
    btn.addEventListener('click', () => mbSheet(MB.sheet === 'inspector' ? null : 'inspector'));
    rf.prepend(btn);
  }

  /* velo dei fogli dal basso + maniglie in cima a #left e #right-pane */
  const scrim = document.createElement('div');
  scrim.className = 'drawer-scrim'; scrim.id = 'mb-scrim';
  scrim.addEventListener('click', () => mbSheet(null));
  app.append(scrim);

  for (const [which, sel] of [['sidebar', '#left'], ['inspector', '#right-pane']]) {
    const panel = $(sel);
    if (!panel || $('.sheet-grip', panel)) continue;
    const grip = document.createElement('button');
    grip.type = 'button'; grip.className = 'sheet-grip';
    grip.setAttribute('aria-controls', panel.id);
    grip.setAttribute('aria-label', 'Chiudi il pannello');
    panel.prepend(grip);
    mbWireGrip(grip, panel, which);
  }

  /* tastiera virtuale finta */
  const kbd = document.createElement('div');
  kbd.className = 'mb-kbd'; kbd.setAttribute('aria-hidden', 'true');
  kbd.innerHTML = `<div class="mb-kbd-row">${'QWERTYUIOP'.split('').map((c) => `<i>${c}</i>`).join('')}</div>`
    + `<div class="mb-kbd-row">${'ASDFGHJKL'.split('').map((c) => `<i>${c}</i>`).join('')}</div>`
    + `<div class="mb-kbd-row">${'ZXCVBNM'.split('').map((c) => `<i>${c}</i>`).join('')}</div>`
    + `<div class="mb-kbd-row"><i>123</i><i class="wide">Spazio</i><i class="act">Fine</i></div>`;
  app.append(kbd);

  /* contenitori modali: file in arrivo, spazio sul telefono, avvio */
  const incVeil = document.createElement('div');
  incVeil.className = 'mb-sheet-veil'; incVeil.id = 'mb-inc-veil'; incVeil.hidden = true;
  incVeil.innerHTML = `<section class="mobile-incoming" role="dialog" aria-modal="true" aria-label="Azione da un'altra app"></section>`;
  incVeil.addEventListener('click', (e) => { if (e.target === incVeil) mbIncomingDismiss(); });
  app.append(incVeil);

  const stVeil = document.createElement('div');
  stVeil.className = 'mb-sheet-veil'; stVeil.id = 'mb-st-veil'; stVeil.hidden = true;
  stVeil.innerHTML = `<section class="mobile-storage-sheet" role="dialog" aria-modal="true" aria-label="Spazio sul telefono"></section>`;
  stVeil.addEventListener('click', (e) => { if (e.target === stVeil) mbStorageClose(); });
  app.append(stVeil);

  const av = document.createElement('div');
  av.className = 'avvio'; av.id = 'mb-avvio'; av.hidden = true;
  av.setAttribute('role', 'region'); av.setAttribute('aria-label', 'Avvio di Fub');
  const logoSvg = $('.brand-mark')?.innerHTML || '';
  av.innerHTML = `<div class="avvio-colonna">`
    + `<div class="avvio-marchio">${logoSvg}<i class="avvio-segnale" aria-hidden="true"></i></div>`
    + `<div class="avvio-attesa"><p class="avvio-fase">Apro «Vault del banco»…</p><div class="avvio-traccia" aria-hidden="true"></div><p class="avvio-lento">Ci vuole più del solito.</p></div>`
    + `<div class="avvio-guasto"><p class="avvio-titolo">Fub non è partito</p><p class="avvio-motivo">Nessuna risposta da 30 secondi durante l'apertura del vault.</p>`
    + `<div class="avvio-azioni"><button type="button" class="mb-btn primary" data-av="retry">Riprova</button><button type="button" class="mb-btn" data-av="copy">Copia i dettagli</button></div></div>`
    + `</div>`;
  av.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-av]'); if (!b) return;
    if (b.dataset.av === 'retry') mbBootDeliver();
    else if (b.dataset.av === 'copy') {
      try { navigator.clipboard?.writeText('Fub mobile · guasto avvio: timeout 30s apertura vault')?.catch?.(() => {}); } catch {}
      b.textContent = 'Dettagli copiati';
    }
  });
  app.append(av);

  /* in modo telefono il clic sul chip del vault apre lo spazio sul telefono; i bottoni del binario aprono il foglio Vault */
  app.addEventListener('click', (e) => {
    if (!MB.on) return;
    if (e.target.closest('.vault-chip')) { e.preventDefault(); e.stopPropagation(); mbStorageOpen(); return; }
    if (e.target.closest('#rail-foot [data-act="settings"]')) { mbSheet(null); return; }
    const rb = e.target.closest('#views-ribbon [data-panel]');
    if (rb) {
      const p = rb.dataset.panel;
      if (p === 'grafo' || p === 'scrivania') { mbSheet(null); return; }
      if (MB.sheet === 'sidebar' && S.panel === p) { e.stopPropagation(); mbSheet(null); }
      else setTimeout(() => mbSheet('sidebar'), 0);
    }
    const row = e.target.closest('#left #rows .tree-row[data-nid]');
    if (row && !row.dataset.dir) setTimeout(() => mbSheet(null), 60);
  }, true);

  addEventListener('keydown', (e) => {
    if (!MB.on || e.key !== 'Escape') return;
    if (!$('#mb-inc-veil').hidden) { e.preventDefault(); e.stopPropagation(); mbIncomingDismiss(); }
    else if (!$('#mb-st-veil').hidden) { e.preventDefault(); e.stopPropagation(); mbStorageClose(); }
    else if (MB.sheet) { e.preventDefault(); e.stopPropagation(); mbSheet(null); }
  }, true);
}

/* trascinamento della maniglia verso il basso (soglia 1/3 o velocità > 0.5 px/ms, bottom-sheets.ts) */
function mbWireGrip(grip, panel) {
  let drag = null;
  grip.addEventListener('pointerdown', (e) => {
    if (!MB.on || e.button) return;
    grip.setPointerCapture(e.pointerId);
    drag = { y0: e.clientY, dy: 0, t: performance.now(), vy: 0, moved: false };
  });
  grip.addEventListener('pointermove', (e) => {
    if (!drag) return;
    const now = performance.now(), dy = Math.max(0, e.clientY - drag.y0);
    if (!drag.moved && dy < 6) return;
    drag.moved = true;
    const dt = Math.max(1, now - drag.t);
    drag.vy = (dy - drag.dy) / dt;
    drag.dy = dy; drag.t = now;
    panel.style.setProperty('transform', `translateY(${Math.round(dy)}px)`);
    const travel = panel.offsetHeight || 420;
    $('#mb-scrim').style.setProperty('opacity', String(Math.max(0, 1 - dy / travel).toFixed(3)));
  });
  const end = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (!d.moved) { if (e.type === 'pointerup') mbSheet(null); return; }
    const travel = panel.offsetHeight || 420;
    const close = d.vy > -0.1 && (d.dy > travel / 3 || d.vy > 0.5);
    if (close) {
      mbSheet(null, d.dy);
    } else {
      panel.style.removeProperty('transform');
      $('#mb-scrim').style.removeProperty('opacity');
      spring(panel, 'snap', (v) => ({ transform: `translateY(${Math.round(d.dy * (1 - v))}px)` }));
    }
  };
  grip.addEventListener('pointerup', end);
  grip.addEventListener('pointercancel', end);
}

/* ——— attivazione / uscita modalità telefono ——— */
function mbMode(on) {
  mbInitDOM();
  if (MB.on === !!on) return;
  MB.on = !!on;
  $('#mb-dock').hidden = !on;
  if (on) {
    MB.prevWin = WIN.w; MB.prevSide = app.dataset.sidebar; MB.prevInsp = app.dataset.inspector;
    while (PANES.length > 1) closePane(PANES[PANES.length - 1]);
    setWin(null);
    app.dataset.mobile = 'phone';
    app.dataset.sidebar = 'closed';
    app.dataset.inspector = 'closed';
    mbSheet(null);
    if (winSeg) winSeg.set('phone', true);
  } else {
    mbSheet(null); mbKeyboard(false); mbStorageClose(); mbIncomingClear(); mbBootHide();
    delete app.dataset.mobile;
    app.dataset.sidebar = MB.prevSide || 'open';
    app.dataset.inspector = MB.prevInsp || 'open';
    setWin(MB.prevWin);
    if (typeof markWin === 'function') markWin();
    if (typeof fitFrame === 'function') fitFrame();
  }
  settle();
}

/* ——— Parte 1: fogli dal basso ——— */
function mbSheet(which, fromY = 0) {
  mbInitDOM();
  const prev = MB.sheet;
  MB.sheet = which;
  const left = $('#left'), right = $('#right-pane'), scrim = $('#mb-scrim');
  const closeEl = (el) => {
    if (!el.classList.contains('mb-open')) return;
    el.style.removeProperty('transform');
    if (reduced()) { el.classList.remove('mb-open'); return; }
    const h = el.offsetHeight || 420;
    done(tween(el, [{ transform: `translateY(${fromY}px)` }, { transform: `translateY(${h}px)` }], 140, 'cubic-bezier(0.4, 0, 1, 1)'), () => el.classList.remove('mb-open'));
  };
  if (prev === 'sidebar' && which !== 'sidebar') closeEl(left);
  if (prev === 'inspector' && which !== 'inspector') closeEl(right);
  scrim.style.removeProperty('opacity');
  scrim.classList.toggle('is-open', !!which);
  const inspBtn = $('.rail-btn-inspector');
  if (inspBtn) inspBtn.setAttribute('aria-expanded', String(which === 'inspector'));
  if (!which) return;
  const target = which === 'sidebar' ? left : right;
  target.style.removeProperty('transform');
  target.classList.add('mb-open');
  if (which === 'sidebar') renderSide(false);
  else renderStack(false);
  if (!reduced()) {
    const h = target.offsetHeight || 440;
    spring(target, 'wide', (v) => ({ transform: `translateY(${Math.round(h * (1 - v))}px)` }));
    if (!prev) tween(scrim, [{ opacity: 0 }, { opacity: 1 }], 220);
  }
  const grip = $('.sheet-grip', target);
  if (grip) grip.focus({ preventScroll: true });
}

function mbKeyboard(on) {
  MB.keyboard = !!on;
  app.dataset.mobileKeyboard = on ? 'visible' : 'hidden';
  if (on) mbSheet(null);
}

/* ——— Parte 2: file e azioni in arrivo (mobile-incoming) ——— */
function mbIncomingDemo() {
  mbIncomingPush([
    {
      kind: 'capture',
      title: 'Illuminazione delle teche',
      body: 'Verificare i filtri antiriflesso e la distanza minima delle lampade LED da 3000 K per le opere su carta.',
      sourceUrl: 'https://www.lucedimuseo.it/teche',
      vault: dlgVault(),
    },
    {
      kind: 'open',
      note: 'prestiti',
      title: 'Apri nota «Prestiti»',
      vault: dlgVault(),
    },
  ]);
}
function mbIncomingPush(items) {
  mbInitDOM();
  mbSheet(null);
  MB.incoming.push(...(Array.isArray(items) ? items : [items]));
  mbIncomingPaint();
}
function mbIncomingClear() {
  MB.incoming.length = 0;
  const v = $('#mb-inc-veil'); if (v) v.hidden = true;
}
function mbIncomingDismiss() {
  MB.incoming.shift();
  mbIncomingPaint();
}
function mbIncomingPaint() {
  const veil = $('#mb-inc-veil'); if (!veil) return;
  const cur = MB.incoming[0];
  if (!cur) { veil.hidden = true; return; }
  const sheet = $('.mobile-incoming', veil), n = MB.incoming.length, cap = cur.kind === 'capture' || cur.kind === 'http_share';
  sheet.innerHTML = `<div class="mb-sh-grip" aria-hidden="true"><i></i></div>`
    + `<div class="mb-sh-head"><span class="mb-sh-ic">${ic(cap ? 'down' : 'link', 18)}</span>`
    + `<div class="mb-sh-t"><h3>${esc(cap ? 'Ritaglio da un\'altra app' : 'Azione da un\'altra app')}</h3>`
    + `<span class="mb-sh-sub">${esc(cur.sourceUrl ? `Fonte dichiarata: ${cur.sourceUrl}` : `Azione esterna: ${cur.title || cur.kind} · vault ${cur.vault || dlgVault()}`)}</span></div>`
    + (n > 1 ? `<span class="mb-q-badge">1 di ${n}</span>` : '')
    + `</div>`
    + `<div class="mb-warn">${ic('warn', 16)}<span>Qualunque pagina web può aprire questo collegamento, e la provenienza che dichiara non è verificata: salva soltanto se il ritaglio l'hai mandato tu.</span></div>`
    + (cap
      ? `<div class="mb-field"><label for="mb-cap-t">Titolo della cattura</label><input id="mb-cap-t" type="text" value="${esc(cur.title || '')}" autocomplete="off"></div>`
        + `<div class="mb-field"><label for="mb-cap-b">Testo da acquisire</label><textarea id="mb-cap-b">${esc(cur.body || '')}</textarea></div>`
      : `<p class="palette-desc">Apre la nota «${esc(N[cur.note]?.t || cur.note)}» in questo vault.</p>`)
    + `<p class="mb-err" role="alert" hidden></p>`
    + `<div class="mb-acts"><button type="button" class="mb-btn" data-inc="no">Rifiuta</button><button type="button" class="mb-btn primary" data-inc="ok">Conferma</button></div>`;
  veil.hidden = false;
  if (!reduced()) spring(sheet, 'wide', (v) => ({ transform: `translateY(${Math.round(120 * (1 - v))}px)` }));
  $('[data-inc="no"]', sheet).onclick = () => mbIncomingDismiss();
  $('[data-inc="ok"]', sheet).onclick = () => {
    const err = $('.mb-err', sheet);
    if (cap) {
      const t = $('#mb-cap-t', sheet).value.trim(), b = $('#mb-cap-b', sheet).value.trim();
      if (!t) { err.textContent = 'Scrivi un titolo per la cattura.'; err.hidden = false; $('#mb-cap-t', sheet).focus(); return; }
      if (!b) { err.textContent = 'Il testo da acquisire è vuoto.'; err.hidden = false; $('#mb-cap-b', sheet).focus(); return; }
      const id = `mob-${Date.now() % 10000}`;
      N[id] = { t, e: '📲', s: ['Da leggere', 'gray'], tags: ['ritagli'], path: [], dir: '', h: t, src: cur.sourceUrl || '', w: 60, hv: { blocks: [{ t: 'p', h: esc(b) }] } };
      ROOT.push(id); renderSide(false);
      MB.incoming.shift(); mbIncomingPaint();
      show(id);
      toast(`Ritaglio salvato in <b>${esc(t)}.md</b>.`);
      return;
    }
    const target = cur.note;
    MB.incoming.shift(); mbIncomingPaint();
    if (target && N[target]) show(target);
  };
}

/* ——— Parte 3: lo spazio sul telefono (mobile-storage) ——— */
function mbStorageOpen(mode) {
  mbInitDOM();
  mbSheet(null);
  if (mode) MB.storage.mode = mode;
  mbStoragePaint();
  const veil = $('#mb-st-veil');
  veil.hidden = false;
  if (!reduced()) spring($('.mobile-storage-sheet', veil), 'wide', (v) => ({ transform: `translateY(${Math.round(120 * (1 - v))}px)` }));
}
function mbStorageClose() {
  const v = $('#mb-st-veil'); if (v) v.hidden = true;
}
function mbStoragePaint() {
  const veil = $('#mb-st-veil'); if (!veil) return;
  const s = MB.storage, sheet = $('.mobile-storage-sheet', veil);
  const freeLabel = s.freeMb >= 1024 ? `${(s.freeMb / 1024).toFixed(1).replace('.', ',')} GB liberi` : `${s.freeMb} MB liberi`;
  const permPill = s.mode === 'private' ? ['is-ok', 'Spazio privato · lettura e scrittura']
    : s.mode === 'shared-rw' ? ['is-ok', 'Cartella condivisa · accesso attivo']
    : s.mode === 'shared-ro' ? ['is-warn', 'Sola lettura · copia richiesta']
    : s.mode === 'revoked' ? ['is-danger', 'Permesso revocato']
    : ['', 'Da scegliere'];
  const warnBox = s.mode === 'shared-ro'
    ? `<div class="mb-warn">${ic('warn', 16)}<span>Su questo dispositivo la cartella condivisa «${esc(s.folder)}» si apre come copia: usa «Copia nel privato» per lavorarci senza perdere modifiche.</span></div>`
    : s.mode === 'revoked'
    ? `<div class="mb-warn is-danger">${ic('warn', 16)}<span>Il permesso per «${esc(s.folder)}» è stato revocato dal sistema. Il vault è stato chiuso: Fub non passa mai allo spazio privato senza chiedertelo.</span></div>`
    : s.mode === 'choose'
    ? `<div class="mb-warn">${ic('help', 16)}<span>Scegli esplicitamente spazio privato o cartella condivisa prima di aprire le note.</span></div>`
    : '';
  sheet.innerHTML = `<div class="mb-sh-grip" aria-hidden="true"><i></i></div>`
    + `<div class="mb-sh-head"><span class="mb-sh-ic">${ic('collection', 18)}</span><div class="mb-sh-t"><h3>Spazio sul telefono</h3><span class="mb-sh-sub">${esc(s.mode === 'private' ? 'Spazio privato di Fub' : s.mode === 'choose' ? 'Nessuno spazio scelto' : `Cartella condivisa: ${s.folder}`)}</span></div></div>`
    + `<div class="mb-pills" role="status">`
    + `<span class="mb-pill ${permPill[0]}">${esc(permPill[1])}</span>`
    + `<span class="mb-pill${s.freeMb < 20 ? ' is-warn' : ''}">${esc(freeLabel)}</span>`
    + `<span class="mb-pill">${s.online ? 'In linea' : 'Fuori linea'}</span>`
    + `</div>`
    + warnBox
    + `<div class="mb-choices" role="group" aria-label="Dove tenere il vault">`
    + `<button type="button" class="mb-choice" data-st="private" aria-pressed="${s.mode === 'private'}"><i>${ic('vault', 17)}</i><span><b>Usa spazio privato</b><small>Resta dentro Fub. Rimosso alla disinstallazione dell'app.</small></span></button>`
    + `<button type="button" class="mb-choice" data-st="shared" aria-pressed="${s.mode === 'shared-rw' || s.mode === 'shared-ro'}"><i>${ic('folder', 17)}</i><span><b>Usa cartella condivisa</b><small>Una cartella del telefono scelta da te, visibile anche ad altre app.</small></span></button>`
    + `</div>`
    + `<div class="mb-acts">`
    + (s.mode === 'shared-ro' ? `<button type="button" class="mb-btn primary" data-st="copy">Copia nel privato</button>` : '')
    + (s.mode === 'revoked' ? `<button type="button" class="mb-btn primary" data-st="regrant">Scegli di nuovo la cartella</button>` : '')
    + `<button type="button" class="mb-btn" data-st="close">Chiudi</button>`
    + `</div>`;
  sheet.onclick = (e) => {
    const b = e.target.closest('button[data-st]'); if (!b) return;
    const k = b.dataset.st;
    if (k === 'private') { s.mode = 'private'; mbStoragePaint(); toast('Spazio privato attivo.'); }
    else if (k === 'shared') { s.mode = 'shared-ro'; mbStoragePaint(); }
    else if (k === 'copy') { s.mode = 'private'; s.copied = true; mbStorageClose(); toast(`Copiati 14 file in «${esc(s.folder)}».`); }
    else if (k === 'regrant') { s.mode = 'shared-rw'; mbStoragePaint(); toast('Permesso rinnovato sulla cartella condivisa.'); }
    else if (k === 'close') mbStorageClose();
  };
}

/* ——— Parte 4: l'avvio (avvio.css + consegna.ts con cascata mobile) ——— */
function mbBootShow(stato = 'attesa') {
  mbInitDOM();
  mbSheet(null); mbStorageClose(); mbIncomingClear();
  MB.boot = stato;
  const av = $('#mb-avvio');
  av.dataset.stato = stato;
  const cp = $('[data-av="copy"]', av); if (cp) cp.textContent = 'Copia i dettagli';
  av.hidden = false;
  if (stato === 'guasto') $('[data-av="retry"]', av)?.focus({ preventScroll: true });
}
function mbBootHide() {
  MB.boot = null;
  const av = $('#mb-avvio'); if (av) av.hidden = true;
}
function mbBootDeliver() {
  const av = $('#mb-avvio'); if (!av) return;
  MB.boot = null;
  if (reduced()) { av.hidden = true; return; }
  const mark = $('.avvio-marchio', av);
  spring(mark, 'snap', (v) => ({ transform: `scale(${1 - 0.06 * v})` }));
  done(tween(av, [{ opacity: 1 }, { opacity: 0 }], 90, 'linear'), () => { av.hidden = true; });
  /* cascata mobile (consegna.ts, CASCATA_TELEFONO): #topbar (-8), #panes (+16, scale 0.98), #rail (+8), stagger 30 ms */
  const parts = [[$('#topbar'), -8, 1], [$('#panes'), 16, 0.98], [$('#rail'), 8, 1]];
  parts.forEach(([el, y, sc], i) => {
    if (!el) return;
    spring(el, 'wide', (v) => ({ opacity: o01(v), transform: `translateY(${Math.round(y * (1 - v))}px) scale(${(sc + (1 - sc) * v).toFixed(4)})` }), { delay: i * 30, fill: 'backwards' });
  });
}

function mbApi() {
  return {
    mode: (on = true) => mbMode(on),
    sheet: (which) => mbSheet(which),
    keyboard: (on) => mbKeyboard(on),
    incoming: (items) => (items ? mbIncomingPush(items) : mbIncomingDemo()),
    incomingDismiss: () => mbIncomingDismiss(),
    storage: (mode) => mbStorageOpen(mode),
    storageClose: () => mbStorageClose(),
    boot: (stato) => (stato ? mbBootShow(stato) : mbBootDeliver()),
    state: () => ({
      on: MB.on, sheet: MB.sheet, keyboard: MB.keyboard,
      incoming: MB.incoming.length, storage: { ...MB.storage }, boot: MB.boot,
      width: Math.round(app.getBoundingClientRect().width),
    }),
  };
}
