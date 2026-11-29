/* ——— le attività e gli avvisi che chiedono qualcosa (proposta v41). Prefissi: at- (i lavori e la campanella),
   tf- (l'avviso a scheda, in core.js: toast), nb- (le schede in cima al foglio), cf- (il conflitto), sf- (il
   salvataggio non riuscito), rm- (i promemoria) ———
   Le differenze dall'app, ognuna col suo perché:
   - I lavori lunghi stanno nella campanella, nella sezione «In corso», e non in un centro Attività a parte
     (ui/activity.ts). Perché: un posto solo per ciò che succede da sé e un'icona sola nella barra del titolo; l'anello
     intorno alla campanella mostra che un lavoro va avanti anche a menu chiuso.
   - L'esportazione chiede dove salvare prima di partire; alla fine l'avviso dice «Pronto» con «Apri» e «Mostra nella
     cartella». Niente «Terminati da poco» con «Salva…» e «Stampa…». Perché: il file è già dove la persona l'ha voluto,
     senza un secondo dialogo né un file in sospeso che si perde chiudendo l'app.
   - Un avviso che aspetta una scelta è una scheda con l'icona e resta finché non si sceglie o non si chiude con ×; gli
     altri restano la pillola della v21 e se ne vanno da soli. Perché: ciò che aspetta una risposta non sparisce mentre
     lo si legge; ciò che informa soltanto non resta tra i piedi.
   - Tutto ciò che galleggia sopra l'app (pillole e schede) sta sull'inchiostro (`--ink-*`, scuro in luce chiara e
     chiaro al buio); le schede in cima al foglio stanno sulla carta. Tre gettoni nuovi per i toni sull'inchiostro:
     `--ink-muted`, `--ink-warning`, `--ink-danger` (testo tenue >= 5.7:1, ambra e rosso >= 6:1, >= 4.8:1 sul velo
     dell'icona, in tutte e due le luci). Nell'app oggi la scheda è `.toast` su bg-elev, accanto alla pillola scura.
     Perché: una pila con due superfici sembra due cose diverse; così «avviso di Fub» e «riguarda questa nota» si
     distinguono dalla superficie.
   - Al più tre avvisi a galla, come TOAST_STACK_LIMIT; il più nuovo in cima, sotto la campanella, e gli altri
     scivolano giù. Se ne va per primo il più vecchio che non aspetta una scelta. Perché: l'occhio lo cerca dove nasce.
   - Il guardiano dei file spento è una riga fissa in cima alla campanella (come notices.watcher_off) più un puntino
     ambra sulla campanella. Perché: è uno stato che dura, non un fatto passato.
   - Gli avvisi di una nota (conflitto, salvataggio non riuscito, nota sparita, nota ricaricata) sono schede in cima al
     foglio, dove sta la fascia della Cronologia, e spingono giù la pagina. Perché: riguardano quella nota e non
     coprono il testo; nell'app oggi sono avvisi volanti che si confondono con gli altri.
   - Le schede in cima al foglio hanno una pila per nota (`data-note`): passando a un'altra nota nello stesso pannello
     restano con la loro e tornano quando la si riapre. Anche «Non salvato» è della nota (nell'app: della
     DocumentSession), non del pannello che la mostra. Perché: un avviso su «Prestiti» sopra «Allestimento» mente.
   - Il conflitto non chiede conferma: tutte e due le versioni vanno nella Cronologia, e l'avviso che segue offre
     «Ripristina». Perché: nessuna delle due scelte perde testo, quindi una seconda domanda non serve.
   - Il salvataggio non riuscito riprova da solo dopo 8 s, poi 30 s, poi 2 min, e lo dice. Perché: un disco pieno o una
     chiavetta staccata spesso si sistemano con un gesto fuori da Fub, e la persona non deve ricordarsi di riprovare.
   - I promemoria passati: la finestra all'avvio ha anche «Rimanda», con le scelte nella riga e non in un altro menu, e
     «Fatto» è il cerchio del compito. Un promemoria che scatta ad app aperta lascia anche una scheda (la notifica di
     sistema resta com'è); «Rimanda» riscrive ⏰ nella nota. Perché: rimandare è il gesto più comune davanti a un
     promemoria, e la nota resta la verità su quando suonerà. */

/* ——— i lavori: lo stato, il passo, la fine ——— */
const AT = { jobs: [], seq: 0, timer: 0, hold: false, watchOff: false, watchBye: null };
const atN = (n) => n.toLocaleString('it-IT');
/* rate: unità al secondo. L'indice e l'importazione hanno nomi proposti; l'esportazione usa activity.job.export */
const AT_KINDS = {
  indice: { label: 'Aggiornamento dell\'indice', unit: 'note', total: 1204, rate: 9 },
  pdf: { label: 'Esportazione di «Mostra di primavera» come PDF', unit: 'pagine', total: 14, rate: 0.35 },
  import: { label: 'Importazione di «Archivio Notion.zip»', unit: 'pagine', total: null, rate: 3.2, read: 'Lettura dell\'archivio…', later: 86, failAt: 37 },
};
const atLive = () => AT.jobs.filter((j) => j.st === 'run');
function atStart(kind, o = {}) {
  const k = AT_KINDS[kind], old = atLive().find((j) => j.kind === kind); if (old) return old;
  const j = { id: 'j' + ++AT.seq, kind, label: k.label, unit: k.unit, done: 0, total: k.total, rate: k.rate, st: 'run', wait: 0, skip: false, ...o };
  AT.jobs.push(j); atSync(true); atArm(); return j;
}
function atArm() { if (!AT.timer && atLive().length) AT.timer = setInterval(atTick, 400); }
function atTick() {
  if (AT.hold) return;
  const n = atLive().length;
  for (const j of atLive()) atStep(j, 0.4);
  AT.jobs = atLive();
  if (!AT.jobs.length) { clearInterval(AT.timer); AT.timer = 0; }
  atSync(AT.jobs.length !== n);
}
function atStep(j, dt) {
  const k = AT_KINDS[j.kind];
  if (j.total == null) { j.wait += dt; if (j.wait > 2.4) { j.total = k.later; atSync(true); } return; }
  j.done = Math.min(j.total, j.done + j.rate * dt * (0.75 + Math.random() * 0.5));
  if (k.failAt && !j.skip && j.done >= k.failAt) { j.done = k.failAt; atFail(j); return; }
  if (j.done >= j.total) atEnd(j);
}
/* la riga sotto la barra: quanto, di quanto, e quanto manca a spanne (mai un conto alla rovescia al secondo) */
function atSay(j) {
  if (j.total == null) return AT_KINDS[j.kind].read;
  const s = (j.total - j.done) / j.rate, eta = s < 10 ? 'pochi secondi' : s < 55 ? `circa ${Math.ceil(s / 5) * 5} s` : `circa ${Math.round(s / 60)} min`;
  return `${atN(Math.floor(j.done))} di ${atN(j.total)} ${j.unit} · ${eta}`;
}
function atEnd(j) {
  j.st = 'ok';
  if (j.end) return j.end(j);   /* i lavori avviati dai dialoghi dicono da sé come finiscono */
  if (j.kind === 'pdf') toast('Pronto: <b>Mostra di primavera.pdf</b>', { ms: 8000, action: 'Apri', run: () => toast('Si apre nel lettore di PDF del sistema.', { log: false }), more: [['Mostra nella cartella', () => toast('Si apre la cartella Documenti nel gestore dei file.', { log: false })]] });
  else if (j.kind === 'import') toast(`Importate <b>${atN(j.total - (j.skip ? 1 : 0))} pagine</b> da «Archivio Notion.zip».`, { ms: 8000 });
  else ntLog(`Indice aggiornato: ${atN(j.total)} note`, [], true);   /* un fatto di casa: nello storico, senza numero sulla campanella */
}
function atFail(j) {
  j.st = 'fail'; const n = Math.floor(j.done);
  toast('<b>Importazione di «Archivio Notion.zip»</b>: non riuscita.', { tone: 'guasto', sub: `La pagina «Bilancio 2025» ha un allegato che non si legge. Le ${n} pagine già copiate sono state tolte: il vault è com'era.`, action: 'Riprova', run: () => atStart('import'), more: [['Importa senza quella pagina', () => atStart('import', { skip: true })]] });
}
function atStop(j) {
  if (j.st !== 'run') return; j.st = 'stop'; AT.jobs = atLive();
  const n = Math.floor(j.done), say = j.stopSay ? j.stopSay(n) : {
    indice: 'Aggiornamento dell\'indice fermato: la ricerca usa l\'indice di prima.',
    pdf: 'Esportazione fermata: nessun file scritto.',
    import: j.total == null || !n ? 'Importazione fermata: niente è entrato nel vault.' : `Importazione fermata: le ${n} pagine già copiate sono state tolte.`,
  }[j.kind];
  toast(say, { action: 'Ricomincia', run: () => (j.restart ? j.restart() : atStart(j.kind)), valid: () => !atLive().some((x) => x.kind === j.kind) });
  atSync(true);
}
/* ——— la campanella: l'anello, il puntino ambra, il nome per chi non vede ——— */
function atSync(struct) {
  atRingSync();
  if (!bellOpen() || !menuEl) return;
  const rows = $$('.at-job', menuEl), live = atLive();
  if (struct || rows.length !== live.length) { menuDraw(); return; }
  for (const j of live) {
    const r = $(`.at-job[data-job="${j.id}"]`, menuEl); if (!r) { menuDraw(); return; }
    const pr = $('progress', r); if (j.total != null) { pr.max = j.total; pr.value = j.done; }
    $('.at-s', r).textContent = atSay(j);
  }
}
function atRingSync() {
  const b = $('.status-notice'); if (!b) return;
  const live = atLive(), det = live.filter((j) => j.total != null); let r = $('.at-ring', b);
  if (!live.length) { if (r) r.remove(); b.removeAttribute('data-at'); }
  else {
    if (!r) { b.insertAdjacentHTML('afterbegin', '<svg class="at-ring" viewBox="0 0 24 24" aria-hidden="true"><circle class="at-trk" cx="12" cy="12" r="10.75"/><circle class="at-bar" cx="12" cy="12" r="10.75" pathLength="100"/></svg>'); r = $('.at-ring', b); }
    b.dataset.at = det.length ? 'det' : 'ind';
    /* più lavori: la media delle parti fatte, così un lavoro di 14 pagine conta quanto uno di mille note */
    const f = det.length ? det.reduce((s, j) => s + j.done / j.total, 0) / det.length : 0, bar = r.lastElementChild;
    if (det.length) bar.style.setProperty('stroke-dasharray', `${Math.max(3, f * 100).toFixed(1)} 100`); else bar.style.removeProperty('stroke-dasharray');
  }
  const dot = $('.at-dot', b);
  if (AT.watchOff && !dot) b.insertAdjacentHTML('beforeend', '<i class="at-dot" aria-hidden="true"></i>'); else if (!AT.watchOff && dot) dot.remove();
  const n = S.notices, k = live.length, parts = [];
  if (AT.watchOff) parts.push('le modifiche fatte fuori da Fub non si vedono');
  if (k) parts.push(`${k} ${k === 1 ? 'lavoro' : 'lavori'} in corso`);
  if (n) parts.push(`${n} ${n === 1 ? 'avviso' : 'avvisi'} da leggere`);
  const s = parts.join(', '), say = s ? s[0].toUpperCase() + s.slice(1) : '';
  b.setAttribute('aria-label', say || 'Avvisi: niente da leggere'); b.dataset.tip = say || 'Avvisi e lavori';
}
/* le voci in cima al menu della campanella: lo stato che dura, poi i lavori; ntItems mette sotto lo storico */
const atJobRow = (j, i) => `<div class="at-job" role="none" data-job="${j.id}"><div class="at-l"><b>${esc(j.label)}</b><button type="button" tabindex="-1" role="menuitem" class="av-a" data-i="${i}" data-a="0" aria-label="Ferma questo lavoro: ${esc(j.label)}">Ferma</button></div><progress${j.total == null ? '' : ` max="${j.total}" value="${j.done}"`} aria-label="${esc(j.label)}"></progress><small class="at-s">${esc(atSay(j))}</small></div>`;
function atItems() {
  const out = [], live = atLive();
  if (AT.watchOff) out.push({ row: (i) => `<div class="at-pin" role="none">${ic('warn', 15)}<p><b>Le modifiche fatte fuori da Fub non si vedono più.</b> Riaprire il vault le rilegge.</p><button type="button" tabindex="-1" role="menuitem" class="av-a" data-i="${i}" data-a="0">Riapri il vault</button></div>`, acts: [{ run: () => atWatch(false) }] });
  if (live.length) out.push({ h: 'In corso' }, ...live.map((j) => ({ row: (i) => atJobRow(j, i), acts: [{ keep: true, run: () => atStop(j) }] })));
  return out.length ? [...out, '-'] : [];
}
/* il guardiano dei file: spento dal sistema (troppe cartelle da seguire, permesso tolto). La scheda non va nello
   storico: lo stato ha già la sua riga fissa in cima alla campanella */
function atWatch(off) {
  if (AT.watchOff === off) return; AT.watchOff = off; atRingSync(); if (bellOpen() && menuDraw) menuDraw();
  /* l'avviso a galla vale finché la campanella non si apre: lì lo stesso fatto resta in cima, col puntino ambra sull'icona */
  if (AT.watchBye) { AT.watchBye(); AT.watchBye = null; }
  if (off) AT.watchBye = toast('<b>Le modifiche fatte fuori da Fub non si vedono più.</b>', { log: false, stay: true, tone: 'warn', sub: 'Il sistema non lascia più a Fub seguire la cartella del vault. Riaprire il vault rilegge i file e riaccende il controllo.', action: 'Riapri il vault', run: () => atWatch(false), valid: () => AT.watchOff });
  else { atStart('indice', { done: 860 }); toast('Vault riaperto: le modifiche fatte fuori da Fub ora si vedono.'); }
}
const tfHideAll = () => $$('#toasts > .toast-f').forEach((t) => (t._hide ? t._hide() : t.remove()));
/* la pila degli avvisi a galla: chi resta scivola al suo posto nuovo invece di saltare (FLIP) */
function tfFlip(box, mutate) {
  const before = new Map([...box.children].map((c) => [c, c.getBoundingClientRect().top]));
  mutate();
  for (const c of box.children) { const y = before.get(c); if (y === undefined) continue; const dy = y - c.getBoundingClientRect().top; if (Math.abs(dy) > 0.5) tween(c, [{ transform: `translateY(${dy}px)` }, { transform: 'none' }], 220, 'cubic-bezier(0.2,0,0,1)'); }
}

/* ——— le schede in cima al foglio (nb-): riguardano la nota del pannello e spingono giù la pagina ——— */
const atPaneOf = (id) => PANES.find((q) => q.active === id) || FOCUS;
/* una pila per nota: le schede di «Prestiti» non seguono il pannello quando passa ad «Allestimento» */
const nbStack = (p, note = p.active) => $$(':scope > .nb-stack', p.sheet).find((s) => s.dataset.note === note) || null;
const nbHtml = (c) => `<span class="nb-ic" aria-hidden="true">${ic(c.icon, 16)}</span><div class="nb-b">${c.min ? `<p>${c.title}</p>` : `<b>${c.title}</b><p>${c.text}</p>`}</div><div class="nb-a">${c.acts.map((a, k) => `<button type="button" class="bb${a.primary ? ' primary' : ''}${a.t ? '' : ' icon'}${a.ghost ? ' nb-ghost' : ''}" data-nba="${k}"${a.label ? ` aria-label="${esc(a.label)}"` : ''}${a.tip ? ` data-tip="${esc(a.tip)}"` : ''}>${a.icon ? ic(a.icon, 15) : ''}${a.t ? `<span>${esc(a.t)}</span>` : ''}</button>`).join('')}${c.when ? '<small class="nb-when"></small>' : ''}</div>`;
function nbShow(p, c) {
  const note = c.note || p.active; let s = nbStack(p, note);
  if (!s) { s = document.createElement('div'); s.className = 'nb-stack'; s.dataset.note = note; p.sheet.append(s); s._ro = new ResizeObserver(() => nbFit(p)); s._ro.observe(s); s._ro.observe(p.sheet); }
  s.hidden = note !== p.active;
  const old = $(`.nb-card[data-nb="${c.id}"]`, s), el = document.createElement('section');
  el.className = `nb-card${c.min ? ' is-min' : ''}`; el.dataset.nb = c.id; el.dataset.tone = c.tone;
  /* chi arriva interrompe solo se c'è da fare qualcosa; la riga corta che aspetta è un posto, non un annuncio */
  el.setAttribute('role', c.min ? 'region' : c.tone === 'info' ? 'status' : 'alert'); el.setAttribute('aria-label', ntPlain(c.title));
  el.innerHTML = nbHtml(c); el._c = c;
  el.addEventListener('click', (e) => { const b = e.target.closest('button[data-nba]'); if (!b) return; const a = c.acts[Number(b.dataset.nba)]; if (a && a.run) a.run(b); });
  if (old) { clearTimeout(old._t); old.replaceWith(el); fadeIn(el); } else { s.append(el); enter(el, -6); }
  nbFit(p); return el;
}
function nbDrop(p, id, now, note = p.active) {
  const s = nbStack(p, note), el = s && $(`.nb-card[data-nb="${id}"]`, s); if (!el || el.hasAttribute('data-leaving')) return;
  clearTimeout(el._t); el.setAttribute('data-leaving', '');
  const end = () => { el.remove(); if (!s.children.length) { s._ro.disconnect(); s.remove(); } nbFit(p); };
  if (now) end(); else done(tween(el, [{ opacity: 1 }, { opacity: 0, transform: 'translateY(-4px)' }], 140, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), end);
}
/* la pila sta sotto la barra di formattazione, che resta da usare; la pagina scende quanto basta perché la sua prima
   cosa visibile (copertina, icona o titolo) cominci 12px sotto l'ultima scheda. Si misura, perché la nota viva parte
   dalla copertina e la statica ha 52px d'aria sopra l'icona */
function nbFit(p) {
  const s = nbStack(p), on = !!(s && !s.hidden && s.childElementCount), cs = p.sheet.style;
  p.sheet.toggleAttribute('data-nb', on);
  if (!on) { cs.removeProperty('--nb-top'); cs.removeProperty('--nb-push'); return; }
  const r0 = p.sheet.getBoundingClientRect().top, vis = (sel, el = p.sheet) => [...el.querySelectorAll(sel)].find((x) => x.offsetHeight);
  const bar = vis('.fbar'), top = bar ? Math.round(bar.getBoundingClientRect().bottom - r0) + 6 : 8;
  cs.setProperty('--nb-top', `${top}px`);
  const sc = vis('.scroll'), pg = sc && vis('.page', sc), first = pg && vis('.cover, .picon, .ptitle', pg);
  if (!first) { cs.setProperty('--nb-push', `${s.offsetHeight + 12}px`); return; }
  const natural = first.getBoundingClientRect().top - r0 - (parseFloat(getComputedStyle(pg).marginTop) || 0) + sc.scrollTop;
  cs.setProperty('--nb-push', `${Math.max(0, Math.round(top + s.offsetHeight + 12 - natural))}px`);
}
/* un'altra nota nel pannello: le schede restano con la loro nota e tornano quando lei torna */
function nbSync(p) { $$(':scope > .nb-stack', p.sheet).forEach((s) => { s.hidden = s.dataset.note !== p.active; }); if (N[p.active] && N[p.active].saveFail) setSaved(p, 'fail'); nbFit(p); }

/* ——— il conflitto: il file è cambiato su disco mentre lo modificavi ——— */
const CF = {};
const cfB = (b, h) => ({ ...b, h, x: h.replace(/<[^>]+>/g, '') });
const cfT = (id) => esc(N[id].t);
function cfOpen(id = 'prestiti') {
  const p = atPaneOf(id), H = histOf(id), base = H.v.get(H.head).snap;
  const mine = { title: base.title, blocks: base.blocks.map((b) => (b.k === 's2' ? cfB(b, 'Le lettere di richiesta sono partite il 4 novembre. Il liceo ha risposto il 20: vuole vedere la sala prima di firmare.') : b)) };
  const disk = { title: base.title, blocks: [...base.blocks.map((b) => (b.k === 's1' ? cfB(b, 'Due conferme mancano ancora: l\'archivio comunale e il liceo artistico. La collezione Ferri ha detto sì.') : b)), cfB({ k: 's6', t: 'task', d: false }, 'Mandare il contratto alla collezione Ferri')] };
  CF[id] = { mine, disk, base: H.head, at: '16:12' }; N[id].hv = mine;
  for (const q of PANES) if (q.active === id && !q.view) staticBack(q);
  p.head.setAttribute('data-dirty', '');   /* il tuo testo non è su disco: il puntino lo dice anche a scheda chiusa */
  nbShow(p, cfCard(id));
}
const cfCard = (id) => ({ id: 'cf', tone: 'warn', icon: 'warn', title: `Conflitto su «${cfT(id)}»`, text: 'Il file è cambiato su disco mentre lo modificavi. Scegli quale testo tenere: nessuna scelta è automatica, e quello che non tieni resta nella Cronologia.', acts: [
  { t: 'Confronta', icon: 'compare', run: () => cfCompare(id) },
  { t: 'Mantieni il mio testo', primary: true, run: () => cfPick(id, 'mine') },
  { t: 'Usa la versione su disco', run: () => cfPick(id, 'disk') },
  { t: 'Decidi dopo', ghost: true, run: () => cfLater(id) }] });
function cfLater(id) {
  const p = atPaneOf(id); p.head.setAttribute('data-conflict', '');
  nbShow(p, { id: 'cf', tone: 'warn', icon: 'warn', min: true, title: `Conflitto su «${cfT(id)}»: la scelta aspetta, niente è stato scritto.`, acts: [{ t: 'Scegli ora', run: () => nbShow(p, cfCard(id)) }] });
}
/* Confronta: la versione su disco al posto della pagina, coi segni del confronto (diffSnap) rispetto al tuo testo; la
   fascia è quella dell'anteprima della Cronologia, con le due scelte */
function cfCompare(id) {
  const p = atPaneOf(id), c = CF[id], n = N[id]; if (!c) return; c.cmp = p;
  const d = diffSnap(c.mine, c.disk), dd = delta(c.mine, c.disk), s = nbStack(p); if (s) s.hidden = true; nbFit(p);
  $$('.page', p.scroll).forEach((x) => x.remove()); if (p.src) p.src.hidden = true;
  p.scroll.insertAdjacentHTML('afterbegin', `<article class="page"><div class="phead cf-phead"><button type="button" class="picon" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools"></div><div class="ptitle">${esc(d.snap.title)}</div></div><div class="blocks">${versionBlocks(d.snap, d.marks, false)}</div></article>`);
  p.scroll.scrollTop = 0; p.winB.classList.add('is-preview'); p.banner.hidden = false;
  p.banner.innerHTML = `${ic('compare')}<b>Su disco · cambiato alle ${c.at}</b><small>rispetto al tuo testo ${dd.add ? '+' + dd.add : ''}${dd.add && dd.del ? ' ' : ''}${dd.del ? '−' + dd.del : ''} parole</small><span class="grow"></span><button type="button" class="bb" data-cf="mine">${ic('restore')}<span>Tieni il mio</span></button><button type="button" class="bb primary" data-cf="disk">${ic('check')}<span>Usa questo</span></button><button type="button" class="bb icon" data-cf="back" aria-label="Torna all'avviso" data-tip="Torna all'avviso">${ic('close')}</button>`;
  if (!p.banner._cf) { p.banner._cf = true; p.banner.addEventListener('click', (e) => { const b = e.target.closest('[data-cf]'); if (!b) return; const k = Object.keys(CF).find((x) => CF[x].cmp === p); if (!k) return; if (b.dataset.cf === 'back') cfBack(k); else cfPick(k, b.dataset.cf); }); }
  enter($('.page', p.scroll), 6); enter(p.banner, -6);
}
function cfBack(id) {
  const c = CF[id], p = c && c.cmp; if (!p) return; c.cmp = null;
  p.winB.classList.remove('is-preview'); p.banner.hidden = true; p.banner.innerHTML = '';
  staticBack(p); fadeIn(p.scroll); const s = nbStack(p); if (s) s.hidden = false; nbFit(p);
}
function cfPick(id, which) {
  const c = CF[id]; if (!c) return; const p = atPaneOf(id), H = histOf(id);
  if (c.cmp) cfBack(id);
  const keep = which === 'mine' ? c.mine : c.disk, drop = which === 'mine' ? c.disk : c.mine;
  /* tutte e due figlie della versione da cui erano partite: due rami, nessuno perso */
  const vDrop = addVersion(H, c.base, drop, 0, which === 'mine' ? `Su disco, non tenuta · conflitto delle ${c.at}` : `Il tuo testo, non tenuto · conflitto delle ${c.at}`);
  const vKeep = addVersion(H, c.base, keep, 0, which === 'mine' ? `Il tuo testo · conflitto delle ${c.at}` : `Su disco · conflitto delle ${c.at}`);
  delete CF[id]; nbDrop(p, 'cf', false, id); p.head.removeAttribute('data-dirty'); p.head.removeAttribute('data-conflict');
  const put = (vid, snap) => { H.head = vid; N[id].hv = snap; for (const q of PANES) if (q.active === id && !q.view) { staticBack(q); fadeIn(q.scroll); } PANES.forEach((q) => { if (q.active === id) setWords(q, true); }); p.cur = null; if (p === FOCUS) { spy(); renderStack(true); } };
  put(vKeep, keep);
  toast(which === 'mine' ? `Tenuto il tuo testo di «${cfT(id)}». Quello su disco è nella Cronologia, con l'ora del conflitto.` : `Usata la versione su disco di «${cfT(id)}». Il tuo testo è nella Cronologia, con l'ora del conflitto.`, { ms: 8000, action: 'Ripristina', run: () => put(vDrop, drop), valid: () => H.head === vKeep && PANES.some((q) => q.active === id), more: [['Cronologia', () => openSection('cronologia')]] });
}

/* ——— il salvataggio non riuscito: la scheda resta, il punto di stato lo dice, e si riprova da solo ——— */
const SF = { p: null, n: 0, left: 0, timer: 0, disk: 'pieno' }, SF_WAIT = [8, 30, 120];
const sfSec = (s) => (s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`);
function sfStart(p = FOCUS) { SF.p = p; SF.note = p.active; SF.n = 0; SF.disk = 'pieno'; N[SF.note].saveFail = true; setSaved(p, 'fail'); sfCard(); sfArm(); }
function sfCard() {
  const p = SF.p;
  nbShow(p, { id: 'sf', note: SF.note, tone: 'danger', icon: 'warn', when: true, title: `Non riesco a salvare «${esc(N[SF.note].t)}»`, text: 'Il disco è pieno. Quello che hai scritto è ancora qui, ma non è su disco: libera un po\' di spazio, oppure salvane una copia altrove.', acts: [
    { t: 'Riprova', primary: true, run: () => sfTry() },
    { t: 'Salva una copia…', run: () => toast('Si apre il dialogo per scegliere dove salvare la copia.', { log: false }) }] });
}
function sfArm() { clearInterval(SF.timer); SF.left = SF_WAIT[Math.min(SF.n, SF_WAIT.length - 1)]; sfCount(); SF.timer = setInterval(() => { if (AT.hold) return; if (--SF.left <= 0) sfTry(); else sfCount(); }, 1000); }
function sfCount(txt) { const el = SF.p && $('.nb-card[data-nb="sf"] .nb-when', SF.p.sheet); if (el) el.textContent = txt || `Nuovo tentativo tra ${sfSec(SF.left)}`; }
function sfTry() {
  if (!SF.p) return; clearInterval(SF.timer); const here = SF.p.active === SF.note; if (here) setSaved(SF.p, 'saving'); sfCount('Provo a salvare…');
  setTimeout(() => { if (!SF.p) return; if (SF.disk) { SF.n++; if (SF.p.active === SF.note) setSaved(SF.p, 'fail'); sfArm(); } else sfOk(); }, 700 * SLOW);
}
function sfOk() { const p = SF.p, note = SF.note || p.active; clearInterval(SF.timer); SF.p = null; N[note].saveFail = false; if (p.active === note) setSaved(p, 'done'); nbDrop(p, 'sf', false, note); toast(`Salvato «${esc(N[note].t)}».`); }

/* ——— la nota sparita dal vault, la nota ricaricata ——— */
function goneCard(id = 'prestiti') {
  const p = atPaneOf(id), t = cfT(id);
  nbShow(p, { id: 'gone', tone: 'warn', icon: 'trash', title: `«${t}» non è più nel vault`, text: 'È stata cancellata o spostata fuori da Fub. Il testo resta qui finché la linguetta è aperta.', acts: [
    { t: 'Ricrea la nota', primary: true, run: () => { nbDrop(p, 'gone', false, id); toast(`Ricreata «${t}» col testo di questa linguetta.`); } },
    { t: 'Chiudi la linguetta', run: () => { nbDrop(p, 'gone', true, id); closeBuf(id); toast(`Chiusa «${t}».`, { action: 'Riapri', run: () => { show(id); goneCard(id); } }); } }] });
}
/* nessuna modifica in sospeso: si ricarica da solo, e la riga lo dice; il blocco cambiato si accende un momento */
function reloadCard(id = 'prestiti') {
  const p = atPaneOf(id), H = histOf(id), base = H.v.get(H.head).snap;
  /* il blocco cambiato su disco, scritto per la nota che si ricarica */
  const txt = { prestiti: 'Due conferme mancano ancora: l\'archivio comunale e il liceo artistico. La collezione Ferri ha detto sì.', allestimento: 'La sala grande è nostra dal 10 al 25 marzo; le pareti mobili arrivano il 3, montate in due giorni.' }[id] || 'Aggiornato da un altro programma.';
  const disk = { title: base.title, blocks: base.blocks.map((b) => (b.k === 's1' ? cfB(b, txt) : b)) };
  H.head = addVersion(H, H.head, disk, 0, 'Ricaricata dal disco'); N[id].hv = disk;
  for (const q of PANES) if (q.active === id && !q.view) { staticBack(q); const b = $$('.page .blk', q.scroll)[1]; if (b) b.classList.add('fub-flash'); }
  const arm = (el) => { clearTimeout(el._t); el._t = setTimeout(() => nbDrop(p, 'rl', false, id), 6000 * SLOW); };
  const el = nbShow(p, { id: 'rl', tone: 'info', icon: 'replay', min: true, title: `«${cfT(id)}» è cambiato su disco ed è stato ricaricato.`, acts: [
    { t: 'Cronologia', run: () => { nbDrop(p, 'rl', false, id); openSection('cronologia'); } },
    { icon: 'close', label: 'Chiudi l\'avviso', tip: 'Chiudi', run: () => nbDrop(p, 'rl', false, id) }] });
  el.addEventListener('pointerenter', () => clearTimeout(el._t)); el.addEventListener('pointerleave', () => arm(el)); el.addEventListener('focusin', () => clearTimeout(el._t)); arm(el);
  ntLog(`«${cfT(id)}» è cambiato su disco ed è stato ricaricato.`, [], true);
}

/* ——— i promemoria ——— */
const RM = [
  { id: 'r1', t: 'Confermare i prestiti', at: '2026-11-21 09:00', note: 'prestiti', todo: 3, st: '' },
  { id: 'r2', t: 'Scrivere le didascalie', at: '2026-11-20 18:00', note: 'mostra', todo: 0, st: '' },
];
const rmDay = (iso) => { const d = Math.round((new Date(iso.slice(0, 10)) - new Date(TODAY)) / 864e5); return d === 0 ? 'oggi' : d === -1 ? 'ieri' : d === 1 ? 'domani' : dueLabel(iso.slice(0, 10)); };
const rmWhen = (iso) => `${rmDay(iso)} alle ${Number(iso.slice(11, 13))}:${iso.slice(14, 16)}`;
const rmIso = (days, h, m) => { const d = new Date(TODAY); d.setDate(d.getDate() + days); return `${d.toISOString().slice(0, 10)} ${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; };
const rmSoon = (min) => { const d = new Date(); d.setMinutes(d.getMinutes() + min); return rmIso(d.getHours() < new Date().getHours() ? 1 : 0, d.getHours(), d.getMinutes()); };
const RM_CHOICES = () => [['Tra un\'ora', rmSoon(60)], ['Stasera alle 18:00', rmIso(0, 18, 0)], ['Domani alle 9:00', rmIso(1, 9, 0)]];
/* la finestra all'avvio: il cerchio segna fatto, «Rimanda» apre le scelte nella riga, «Apri» porta alla nota */
const rmRow = (r) => `<li class="rm-row" data-rm="${r.id}"${r.st ? ` data-st="${r.st}"` : ''}><button type="button" class="rm-chk" role="checkbox" aria-checked="${r.st === 'done'}" aria-label="Segna come fatto «${esc(r.t)}»">${ic('check', 12)}</button><div class="rm-t"><b>${esc(r.t)}</b><small>${r.st === 'moved' ? `Rimandato a ${rmWhen(r.moved)}` : `${rmWhen(r.at)} · ${esc(N[r.note].t)}`}</small></div>${r.st === 'moved' ? '<button type="button" class="rm-btn" data-rma="undo">Annulla</button>' : `<button type="button" class="rm-btn" data-rma="open" aria-label="Apri il compito «${esc(r.t)}»">Apri</button>${r.st === 'done' ? '' : `<button type="button" class="rm-btn" data-rma="snooze" aria-expanded="${!!r.open}" aria-label="Rimanda «${esc(r.t)}»">Rimanda</button>`}`}${r.open && !r.st ? `<div class="rm-snz" role="group" aria-label="Rimanda «${esc(r.t)}» a">${RM_CHOICES().map(([l, v]) => `<button type="button" class="rm-c" data-rmv="${v}">${l}</button>`).join('')}${r.pick ? `<span class="rm-pick"><input type="date" value="${rmIso(1, 9, 0).slice(0, 10)}" aria-label="Giorno"><input type="time" value="09:00" aria-label="Ora"><button type="button" class="rm-c rm-ok" data-rma="pickok">Rimanda</button></span>` : '<button type="button" class="rm-c" data-rma="pick">Scegli…</button>'}</div>` : ''}</li>`;
function rmStartup() {
  RM.forEach((r) => { if (r.st === 'moved') r.st = ''; r.open = r.pick = false; });
  const list = RM.filter((r) => r.st !== 'done' && !doneTodo.has(r.todo)); if (!list.length) { toast('Nessun promemoria passato.', { log: false }); return; }
  const k = list.length, h = k === 1 ? 'Un promemoria passato' : `${k} promemoria passati`;
  obDlgOpen(`<div class="ob-dlg-h">${ic('clock')}<span>${h}</span></div><p class="rm-sub">La loro ora è arrivata mentre Fub era chiuso, o è passata e il compito non è ancora fatto.</p><ul class="rm-list">${list.map(rmRow).join('')}</ul><div class="ob-dlg-f"><span class="ob-dlg-note">${ic('task')}Li ritrovi anche nei Compiti</span><button type="button" class="ob-pri-btn" data-rma="close" data-ob-focus>Chiudi</button></div>`, { label: h, cls: 'rm-dlg' });
  const box = OB_DLG.box;
  box.addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b) return; const li = b.closest('.rm-row'), r = li && RM.find((x) => x.id === li.dataset.rm), a = b.dataset.rma;
    if (a === 'close') { obDlgClose(); return; }
    if (!r) return;
    const redraw = (focus) => { $('.rm-list', box).innerHTML = list.map(rmRow).join(''); const n = $(`.rm-row[data-rm="${r.id}"] ${focus}`, box); if (n) n.focus(); };
    if (b.classList.contains('rm-chk')) { r.st = r.st === 'done' ? '' : 'done'; r.open = r.pick = false; if (r.st) doneTodo.add(r.todo); else doneTodo.delete(r.todo); redraw('.rm-chk'); return; }
    if (a === 'open') { obDlgClose(); show(r.note); return; }
    if (a === 'snooze') { const on = !r.open; RM.forEach((x) => { x.open = x.pick = false; }); r.open = on; redraw(on ? '.rm-c' : '[data-rma="snooze"]'); return; }
    if (a === 'pick') { r.pick = true; redraw('.rm-pick input'); return; }
    if (a === 'pickok') { const [d, t] = $$('.rm-pick input', li).map((x) => x.value); if (!d || !t) return; r.moved = `${d} ${t}`; r.st = 'moved'; r.open = r.pick = false; redraw('[data-rma="undo"]'); return; }
    if (b.dataset.rmv) { r.moved = b.dataset.rmv; r.st = 'moved'; r.open = r.pick = false; redraw('[data-rma="undo"]'); return; }
    if (a === 'undo') { r.st = ''; r.moved = null; redraw('[data-rma="snooze"]'); }
  });
}
/* un promemoria che scatta con Fub aperto: il compito della nota viva, col suo ⏰ */
const rmBlk = () => $('#blocks .blk[data-id="task1"]');
function rmFire() {
  const b = rmBlk(), chip = b && $('.rem', b); if (!chip) return;
  const open = () => !b.classList.contains('done') && b.isConnected;
  toast('<b>Chiedere il preventivo per le cornici</b>', { stay: true, icon: 'clock', sub: `Promemoria delle ${chip.dataset.rem.slice(11)} · ${esc(N[LIVE_ID].t)}`, action: 'Fatto', run: () => rmDone(b), valid: open, more: [['Rimanda', null, open, { menu: () => rmSnoozeItems(chip) }], ['Apri', () => { show(LIVE_ID); requestAnimationFrame(() => { b.classList.remove('fub-flash'); void b.offsetWidth; b.classList.add('fub-flash'); b.scrollIntoView({ block: 'center', behavior: reduced() ? 'auto' : 'smooth' }); }); }]] });
}
function rmDone(b) {
  const c = $(':scope > .chk', b); if (c && !b.classList.contains('done')) c.click();
  doneTodo.add(2);
}
const rmSnoozeItems = (chip) => [{ h: 'Rimanda a' }, { t: 'Tra 10 minuti', i: 'clock', run: () => rmMove(chip, rmSoon(10)) }, ...RM_CHOICES().map(([t, v]) => ({ t, i: 'clock', run: () => rmMove(chip, v) })), '-', { t: 'Scegli giorno e ora…', i: 'history', run: () => rmPick(chip) }];
/* rimandare riscrive ⏰ nella nota: è la nota a dire quando suonerà, e l'editor salva come per ogni altra modifica */
function rmMove(chip, iso, quiet) {
  const was = chip.dataset.rem; chip.dataset.rem = iso; chip.lastChild.textContent = iso.slice(11);
  const bc = chip.closest('.bc'); if (bc) bc.dispatchEvent(new Event('input', { bubbles: true }));
  if (!quiet) toast(`Promemoria spostato a <b>${rmWhen(iso)}</b>.`, { action: 'Annulla', run: () => rmMove(chip, was, true), valid: () => chip.isConnected && chip.dataset.rem === iso });
}
function rmPick(chip) {
  const d0 = rmIso(1, 9, 0);
  obDlgOpen(`<div class="ob-dlg-h">${ic('clock')}<span>Rimanda il promemoria</span></div><div class="rm-pickrow"><label class="ob-fl"><span>Giorno</span><input type="date" value="${d0.slice(0, 10)}" data-ob-focus></label><label class="ob-fl"><span>Ora</span><input type="time" value="09:00"></label></div><div class="ob-dlg-f"><button type="button" data-rmp="no">Annulla</button><button type="button" class="ob-pri-btn" data-rmp="ok">Rimanda</button></div>`, { label: 'Rimanda il promemoria', cls: 'rm-pickdlg', onKey: (e) => { if (e.key === 'Enter') { e.preventDefault(); ok(); } } });
  const box = OB_DLG.box, ok = () => { const [d, t] = $$('input', box).map((x) => x.value); if (!d || !t) return; obDlgClose(); rmMove(chip, `${d} ${t}`); };
  box.addEventListener('click', (e) => { const b = e.target.closest('[data-rmp]'); if (!b) return; if (b.dataset.rmp === 'ok') ok(); else obDlgClose(true); });
}

/* ——— per il banco di prova (boot.js: window.__fub.at) ——— */
const atApi = () => ({ AT, AT_KINDS, CF, SF, RM, start: atStart, stop: (k) => { const j = atLive().find((x) => x.kind === k); if (j) atStop(j); },
  set: (k, done) => { const j = atLive().find((x) => x.kind === k); if (j) { j.done = done; if (j.total == null && done) j.total = AT_KINDS[k].later; atSync(true); } }, hold: (v) => { AT.hold = !!v; }, tick: atTick,
  live: () => atLive().map((j) => ({ kind: j.kind, done: Math.floor(j.done), total: j.total })), watch: atWatch, conflict: cfOpen, later: cfLater, compare: cfCompare, pick: cfPick,
  /* per le scene: toglie tutte le schede in cima ai fogli, come se ogni faccenda fosse chiusa */
  cards: () => PANES.forEach((p) => { $$(':scope > .nb-stack', p.sheet).forEach((s) => { s._ro.disconnect(); s.remove(); }); nbFit(p); }),
  saveFail: () => sfStart(FOCUS), diskOk: () => { SF.disk = null; }, gone: goneCard, reload: reloadCard, rmStartup, rmFire, toasts: () => $$('#toasts > .toast-f:not([data-leaving])').map((t) => t.textContent.trim().slice(0, 60)) });
