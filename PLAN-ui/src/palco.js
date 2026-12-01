/* ——— v51: palco pulito a schede e schermo intero ———
   Le differenze dall'app, ognuna col suo perché:
   · Questo modulo governa esclusivamente la pagina contenitore del simulatore (fuori da #app):
     non esiste nell'app desktop Tauri (che è già una finestra nativa dedicata).
   · Separa il simulatore vivo dalle scritte descrittive (titolo, spiegazioni, tabelle e appunti)
     tramite due schede in cima («Simulatore» e «Note e scelte»), senza perdere alcuna informazione.
   · I controlli del laboratorio (Luce, Moto, Cambio di file, Finestra, Giro dell'editor e piani)
     restano intatti dentro il cassetto «Controlli», chiuso di serie così all'avvio sullo schermo
     si vede solo la barra sottile in cima e il simulatore.
   · «Schermo intero» usa la Fullscreen API nativa del browser quando l'ambiente la consente e, in
     parallelo, attiva la vista bordo-a-bordo 100vw × 100dvh (funziona anche dentro un iframe
     sandbox come un artifact senza fullscreen nativo). Per uscire: linguetta a comparsa in cima,
     Alt+Maiusc+F, Esc del fullscreen nativo oppure dallo spazio comandi (Ctrl O). */

const PALCO = {
  tab: 'sim',        /* 'sim' | 'note' */
  controls: false,
  fs: false,
  prevWin: null,
  hintTimer: 0,
  seg: null,
  wired: false,
};

function palcoInit() {
  if (PALCO.wired) return;
  PALCO.wired = true;

  const tabsEl = $('#palco-tabs');
  if (tabsEl) {
    PALCO.seg = segm(tabsEl, 'sim', (v) => palcoTab(v));
    tabsEl.addEventListener('keydown', (e) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
      const list = $$('button[data-v]', tabsEl);
      const i = list.findIndex((b) => b.dataset.v === PALCO.tab);
      const j = e.key === 'Home' ? 0 : e.key === 'End' ? list.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : list.length - 1)) % list.length;
      e.preventDefault();
      e.stopPropagation();
      list[j].focus();
      palcoTab(list[j].dataset.v);
    });
  }

  const ctlBtn = $('#palco-ctl-btn');
  if (ctlBtn) ctlBtn.addEventListener('click', () => palcoControls(!PALCO.controls));

  const fsBtn = $('#palco-fs-btn');
  if (fsBtn) fsBtn.addEventListener('click', () => palcoFs(!PALCO.fs));

  /* se si aziona un controllo visivo del simulatore mentre si è in «Note e scelte», torna al Simulatore */
  const ctlBox = $('#palco-ctl');
  if (ctlBox) {
    ctlBox.addEventListener('click', (e) => {
      if (PALCO.tab !== 'sim' && e.target.closest('[data-act="tour"], #finestra button')) palcoTab('sim');
    }, true);
  }

  /* bottoni di comodità dentro la testata della scheda «Note e scelte» */
  const intro = $('#palco-intro');
  if (intro) {
    intro.addEventListener('click', (e) => {
      const b = e.target.closest('[data-palco-act]');
      if (!b) return;
      const a = b.dataset.palcoAct;
      if (a === 'tour') {
        palcoTab('sim');
        requestAnimationFrame(() => $('[data-act="tour"]')?.click());
      } else if (a === 'plan') {
        openPlan();
      } else if (a === 'plans') {
        openCraftPlans();
      } else if (a === 'sim') {
        palcoTab('sim');
      }
    });
  }

  /* zona sensibile in alto + pillola di uscita dallo schermo intero */
  const zone = $('#palco-fs-zone');
  const bar = $('#palco-fs-bar');
  const exitBtn = $('#palco-fs-exit');
  const showHint = (ms = 0) => {
    if (!bar || !PALCO.fs) return;
    clearTimeout(PALCO.hintTimer);
    bar.classList.add('is-shown');
    if (ms > 0) PALCO.hintTimer = setTimeout(() => bar.classList.remove('is-shown'), ms);
  };
  const hideHintSoon = () => {
    if (!bar) return;
    clearTimeout(PALCO.hintTimer);
    PALCO.hintTimer = setTimeout(() => bar.classList.remove('is-shown'), 420);
  };
  if (zone) {
    zone.addEventListener('pointerenter', () => showHint(0));
    zone.addEventListener('pointerdown', () => showHint(3000));
  }
  if (bar) {
    bar.addEventListener('pointerenter', () => clearTimeout(PALCO.hintTimer));
    bar.addEventListener('pointerleave', hideHintSoon);
  }
  if (exitBtn) exitBtn.addEventListener('click', () => palcoFs(false));

  /* se l'utente muove il puntatore nei primi 12 px dall'alto a schermo intero, mostra la pillola */
  addEventListener('pointermove', (e) => {
    if (!PALCO.fs) return;
    if (e.clientY <= 12) showHint(0);
    else if (e.clientY > 64 && bar && bar.classList.contains('is-shown') && !bar.matches(':hover')) hideHintSoon();
  }, { passive: true });

  /* sincronizza se l'utente esce dal fullscreen nativo del browser (Esc / F11) */
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && PALCO.fs) palcoFs(false, { native: false });
  });

  /* scorciatoia Alt+Maiusc+F per schermo intero del simulatore */
  addEventListener('keydown', (e) => {
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && (e.key === 'F' || e.key === 'f')) {
      e.preventDefault();
      e.stopPropagation();
      palcoFs(!PALCO.fs);
    }
  }, true);

  /* hash #note apre subito la scheda delle scritte */
  if (location.hash === '#note') palcoTab('note', { hash: false });
  else palcoSyncTabs();
}

function palcoSyncTabs() {
  const tabsEl = $('#palco-tabs');
  if (tabsEl) {
    for (const b of $$('button[data-v]', tabsEl)) {
      const on = b.dataset.v === PALCO.tab;
      b.setAttribute('aria-selected', String(on));
      b.tabIndex = on ? 0 : -1;
    }
  }
  root.dataset.stageTab = PALCO.tab;
  const sim = $('#palco-sim'), note = $('#palco-note');
  if (sim) sim.hidden = PALCO.tab !== 'sim';
  if (note) note.hidden = PALCO.tab !== 'note';
}

function palcoTab(which, o = {}) {
  const next = which === 'note' ? 'note' : 'sim';
  if (typeof hideTip === 'function') hideTip();
  if (next === 'note' && PALCO.fs) palcoFs(false);
  PALCO.tab = next;
  if (PALCO.seg) PALCO.seg.set(next, true);
  palcoSyncTabs();
  if (o.hash !== false) {
    try {
      if (next === 'note') history.replaceState(null, '', '#note');
      else if (location.hash === '#note') history.replaceState(null, '', location.pathname + location.search);
    } catch {}
  }
  if (next === 'sim') {
    requestAnimationFrame(() => {
      settle();
      if (typeof fitFrame === 'function') fitFrame();
    });
  } else {
    scrollTo({ top: 0, behavior: 'instant' });
  }
}

function palcoControls(open) {
  PALCO.controls = !!open;
  const ctl = $('#palco-ctl'), btn = $('#palco-ctl-btn');
  if (ctl) ctl.hidden = !PALCO.controls;
  if (btn) btn.setAttribute('aria-expanded', String(PALCO.controls));
  if (PALCO.controls) {
    requestAnimationFrame(() => segms.forEach((x) => x.place(false)));
  }
}

function palcoFs(on, o = {}) {
  const next = !!on;
  if (typeof hideTip === 'function') hideTip();
  if (next && PALCO.tab !== 'sim') palcoTab('sim');
  if (PALCO.fs === next) return;
  PALCO.fs = next;
  const btn = $('#palco-fs-btn');
  const bar = $('#palco-fs-bar');
  if (btn) btn.setAttribute('aria-pressed', String(next));
  clearTimeout(PALCO.hintTimer);

  if (next) {
    if (PALCO.controls) palcoControls(false);
    PALCO.prevWin = WIN.w;
    if (app.dataset.mobile !== 'phone') setWin(null);
    root.dataset.stageFs = 'on';
    if (o.native !== false && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      try { document.documentElement.requestFullscreen().catch(() => {}); } catch {}
    }
    if (bar) {
      bar.classList.add('is-shown');
      PALCO.hintTimer = setTimeout(() => bar.classList.remove('is-shown'), 2400);
    }
  } else {
    delete root.dataset.stageFs;
    if (bar) bar.classList.remove('is-shown');
    if (o.native !== false && document.fullscreenElement && document.exitFullscreen) {
      try { document.exitFullscreen().catch(() => {}); } catch {}
    }
    if (app.dataset.mobile !== 'phone') {
      setWin(PALCO.prevWin);
      if (typeof markWin === 'function') markWin();
    }
  }
  requestAnimationFrame(() => {
    settle();
    if (typeof fitFrame === 'function') fitFrame();
  });
}

function palcoApi() {
  return {
    tab: (which) => palcoTab(which),
    controls: (open) => palcoControls(open),
    fullscreen: (on) => palcoFs(on, { native: false }),
    state: () => ({
      tab: PALCO.tab,
      controls: PALCO.controls,
      fullscreen: PALCO.fs,
      appRect: (() => { const r = app.getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top) }; })(),
      notesVisible: !$('#palco-note')?.hidden,
      headVisible: getComputedStyle($('.testa')).display !== 'none',
    }),
  };
}
