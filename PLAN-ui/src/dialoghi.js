/* ——— v42: i dialoghi: importare, esportare, copia completa, ripristino, rinomina, «Apri con», consenso ———
   Destinazione: ui/dialogs.ts (la cornice: openFrame), ui/note-import.ts, ui/vault-export.ts, ui/path-fields.ts,
   panels/open-with.ts, settings.ts (il consenso). La cornice è quella dell'app: div.modale.shell-dialog[role=dialog]
   > div.palette-box > h2.palette-heading, il velo che sfuma e la scatola che scende di 12 px (motion.ts, «.modale»),
   il clic sul velo che chiude, il fuoco che gira dentro, i bottoni «primario, Annulla» come actions().
   Le differenze dall'app, ognuna col suo perché:
   - La sorgente dell'import è a segmenti («Un file», «Notion», «Airtable») invece di un select. Perché: tre scelte si
     vedono tutte insieme; nel select la seconda e la terza restano nascoste finché non lo si apre.
   - Il file si lascia cadere nel riquadro o si sceglie con «Scegli un file…»; scelto, diventa una scheda con l'icona,
     il nome, il formato e il peso, e «Cambia…». Nell'app ci sono un bottone e la riga «nome (N KB)». Solo nel
     simulatore «Scegli un file…» apre un menu con tre esempi. Perché: si vede che cosa si sta per importare prima di
     chiedere l'anteprima; il simulatore non ha un disco da cui scegliere.
   - «Se una nota c'è già» sono tre righe con la loro spiegazione invece di un select. Perché: «Lasciala com'è»,
     «Entra accanto…», «Sostituiscila» da sole non dicono che cosa succede alla nota che c'è già e a quella che arriva.
   - La cartella di arrivo ha «Scegli…» con le cartelle del vault al posto del datalist, e sotto una riga che dice dove
     entrano le note. Perché: il datalist in WebKitGTK si apre male o non si apre; un percorso a memoria si sbaglia.
   - Il piano è in gettoni (nuove, sostituite, lasciate com'erano, non riuscite; gli zeri non si vedono) e in righe con
     l'icona dell'esito; le righe che chiedono attenzione (non riuscite, già presenti) vengono prima, poi le nuove; dopo
     sette righe «e altre N». Cambiare un campo toglie il piano e il bottone torna «Anteprima». Perché: il conto si legge
     a colpo d'occhio e ciò che va guardato non si perde in fondo; un piano vecchio non si conferma per sbaglio.
   - Confermato il piano, il dialogo si chiude e l'import diventa un lavoro nella campanella, con «Ferma»; alla fine un
     avviso «Note importate: N.» con «Annulla l'import» e «Mostra». Nell'app commit e annullamento girano dentro il
     dialogo. Due import insieme no: il secondo lo dice nel dialogo. Perché: un archivio grande tiene il dialogo fermo
     per minuti; nella campanella si continua a lavorare e si vede quanto manca.
   - Il formato dell'export è a schede con una frase ciascuna, invece di un select; le opzioni sotto cambiano col
     formato (nessuna per il CSV). Perché: «una nota per file» e «un file solo» si capiscono dalla frase, non dal nome.
   - La destinazione è già scritta («Export di Fub <data ora>» in Documenti, come path-fields.ts) e «Scegli…» offre i
     posti: Documenti, Scrivania, i dischi esterni collegati, con lo spazio libero. Perché: il caso comune è un clic, e
     un export va spesso su una chiavetta.
   - Sotto le opzioni una riga dice che cosa si esporta: «N note e M allegati da …». Perché: si sa quanto è grande ciò
     che si sta per scrivere prima di scriverlo.
   - «Esporta» prova prima a salvare (come flushPendingSave); se un documento non si salva, l'errore ha accanto
     «Riprova a salvare». Perché: chi esporta vuole il testo di adesso, e l'uscita sta accanto al problema.
   - Anche l'export è un lavoro nella campanella; alla fine un avviso con «Apri la cartella» e, se ci sono avvisi,
     «Vedi gli avvisi», che apre il risultato con il markup di showResult. Perché: come l'import; gli avvisi restano
     leggibili anche quando il dialogo non c'è più.
   - La copia completa mostra in una barra lo spazio del posto scelto (usato, la copia, libero) e spegne il bottone se
     non basta; durante la copia il dialogo resta aperto con la barra «N di 1.318 voci» e «Ferma». Perché: il vault si
     chiude mentre si copia, quindi dietro non c'è niente su cui lavorare; lo spazio che manca si scopre prima, non a metà.
   - Il ripristino sceglie la copia da un menu delle copie trovate (quelle che Fub ha scritto e quelle sui dischi
     collegati), scrive già il nome della cartella di sicurezza e lo spiega in una riga ambra; «Ripristina» è rosso e il
     fuoco non parte mai da lì; non si ferma a metà e lo dice. Perché: è il gesto più pericoloso del vault: prima si legge.
   - I testi della copia dicono «copia completa» dove l'ospite dice «snapshot» e «voce autorevole». Perché: sono parole
     tecniche; il menu dell'app dice già «Copia completa del vault…».
   - Il nome del vault si cambia con un dialogo stretto, dal menu del vault e dalla finestra di benvenuto. Nell'app si
     cambia solo in Impostazioni › Vault (set_vault_look). Perché: il nome si vede nel chip e nell'elenco dei vault, e
     si cambia dove lo si guarda.
   - «Apri con un'altra app» elenca l'app predefinita col suo nome (con «Predefinita»), le altre app del sistema per
     quel tipo di file, le app Craft, «Scegli un'altra app…» e «Mostra nella cartella». Nell'app ci sono «L'app
     predefinita del sistema» e le Craft. Qui è un menu a sé, nell'app un sottomenu. Perché: chi sceglie un'altra app
     vuole vedere quali ci sono; il simulatore non ha sottomenu.
   - Il consenso è un dialogo: chi chiede (nome, fiducia, versione, autore) e un permesso per riga con l'icona, il
     dettaglio e «Delicato»; se ce n'è uno delicato il fuoco parte da «Annulla». Nell'app è confirm() con righe
     «• permesso (dettaglio)». Perché: confirm() non ha lo stile di Fub, non dice chi chiede e mette tutto sullo stesso piano.
   - Gli avvisi stanno sotto il velo (65 contro 90): un dialogo dice i suoi errori dentro di sé e si chiude prima di
     mandare un avviso. Perché: un avviso coperto dal velo non si legge e non si clicca.
   - Le note importate non entrano nell'albero del simulatore; «Mostra» apre la cartella di arrivo. Perché: il vault del
     simulatore è fisso; si progettano il dialogo, il lavoro e l'avviso. */

Object.assign(I, {
  import: ['M4.75 14.25v2.5a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5v-2.5', 'M12 4.5v10', 'M8.25 10.75L12 14.5l3.75-3.75'],
  export: ['M4.75 14.25v2.5a2.5 2.5 0 0 0 2.5 2.5h9.5a2.5 2.5 0 0 0 2.5-2.5v-2.5', 'M12 14.5v-10', 'M8.25 8.25L12 4.5l3.75 3.75'],
  shield: ['M12 4.25l6.25 2.25v5.1c0 3.9-2.6 6.75-6.25 8.15-3.65-1.4-6.25-4.25-6.25-8.15V6.5z', 'M9.25 12l2 2 3.5-3.75'],
  globe: [dot(12, 12, 7.75), 'M4.25 12h15.5', 'M12 4.25c2.1 2.2 3.1 4.8 3.1 7.75s-1 5.55-3.1 7.75c-2.1-2.2-3.1-4.8-3.1-7.75s1-5.55 3.1-7.75z'],
  clipboard: ['M9 5.25H7.75a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h8.5a2 2 0 0 0 2-2v-11a2 2 0 0 0-2-2H15', 'M9.75 4h4.5a.75.75 0 0 1 .75.75v1a.75.75 0 0 1-.75.75h-4.5A.75.75 0 0 1 9 5.75v-1A.75.75 0 0 1 9.75 4z'],
  camera: ['M4.5 9a2 2 0 0 1 2-2h1.75l1.5-2h4.5l1.5 2h1.75a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2z', dot(12, 12.75, 3)],
  terminal: [PANEL, 'M8 10l2.25 2L8 14', 'M12.5 14.25H16'],
  plug: ['M9 4.5v3.75M15 4.5v3.75', 'M7 8.25h10v2.5a5 5 0 0 1-10 0z', 'M12 15.75v3.75'],
  archive: ['M4.75 6.75a1.5 1.5 0 0 1 1.5-1.5h11.5a1.5 1.5 0 0 1 1.5 1.5v1.5h-14.5z', 'M5.75 8.25v9.5a1.5 1.5 0 0 0 1.5 1.5h9.5a1.5 1.5 0 0 0 1.5-1.5v-9.5', 'M10 11.75h4'],
  drive: ['M4.75 13.5l2-7.25a1.5 1.5 0 0 1 1.45-1.1h7.6a1.5 1.5 0 0 1 1.45 1.1l2 7.25', 'M4.75 13.5h14.5v4a1.5 1.5 0 0 1-1.5 1.5H6.25a1.5 1.5 0 0 1-1.5-1.5z', dot(16, 16.25, 0.75)],
});
for (const t of ['Apri la cartella', 'Vedi gli avvisi']) TOAST_NAV.add(t);
/* i due lavori nuovi della campanella: etichetta e totale arrivano da chi li avvia (atStart(kind, o)) */
Object.assign(AT_KINDS, {
  importa: { label: 'Importazione', unit: 'note', total: 0, rate: 6 },
  export: { label: 'Esportazione', unit: 'file', total: 0, rate: 24 },
});

const DLG = { vault: null, n: 0, cur: null, fast: false };
const DLG_STAMP = `${TODAY} 16.40`;   /* l'ora fissa: le foto non cambiano a ogni corsa */
const DLG_VAULT_DIR = 'Bench vault';   /* la cartella del vault del banco (il suggerimento della prima voce del menu) */
const dlgVault = () => DLG.vault || 'Vault del banco';
const dlgGb = (n) => n.toLocaleString('it-IT', { maximumFractionDigits: 1 });
const dlgWait = (ms) => (DLG.fast ? 0 : ms);

/* ——— la cornice ——— */
function dlgOpen(o) {
  if (typeof obDlgClose === 'function') obDlgClose();
  if (DLG.cur) dlgClose(true);
  closeMenu(); hideTip();
  const id = `shell-dialog-title-${++DLG.n}`, m = document.createElement('div');
  m.className = 'modale shell-dialog'; m.tabIndex = -1;
  m.setAttribute('role', 'dialog'); m.setAttribute('aria-modal', 'true'); m.setAttribute('aria-labelledby', id);
  m.innerHTML = `<div class="palette-box${o.ask ? ' is-ask' : ''}"><h2 class="palette-heading" id="${id}">${esc(o.title)}</h2>${o.desc ? `<p class="palette-desc">${o.desc}</p>` : ''}</div>`;
  const box = m.firstElementChild, back = document.activeElement;
  const d = { m, box, kind: o.kind, back: back && back !== document.body ? back : null, busy: false, timers: [], onClose: o.onClose || null };
  d.later = (fn, ms) => { const t = setTimeout(fn, dlgWait(ms)); d.timers.push(t); return t; };
  DLG.cur = d; app.dataset.dlg = o.kind; app.append(m);
  o.build(d);
  spring(m, 'soft', (v) => ({ opacity: o01(v) }));
  spring(box, 'soft', (v) => ({ transform: `translateY(${-12 * (1 - v)}px)` }));
  const f = typeof o.focus === 'string' ? $(o.focus, box) : o.focus || dlgFocusables(d)[0];
  (f || m).focus({ preventScroll: true });
  if (f && f.select && f.type === 'text' && o.select) f.select();
  m.addEventListener('keydown', (e) => dlgKey(d, e));
  /* il clic sul velo chiude; con un menu aperto chiude solo il menu */
  m.addEventListener('pointerdown', (e) => { if (e.target !== m) return; if (menuEl) { closeMenu(); return; } if (!d.busy) dlgClose(false, 'cancel'); });
  m.addEventListener('mousedown', (e) => { if (e.target === m) e.preventDefault(); });
  return d;
}
function dlgClose(now, why) {
  const d = DLG.cur; if (!d) return; DLG.cur = null; delete app.dataset.dlg;
  d.timers.forEach(clearTimeout); clearInterval(d.tick);
  closeMenu(); hideTip();
  if (d.onClose) d.onClose(why);
  const m = d.m; m.inert = true;
  if (now) m.remove(); else done(tween(m, [{ opacity: 1 }, { opacity: 0 }], 140, 'cubic-bezier(0.32,0,0.67,0)', { fill: 'forwards' }), () => m.remove());
  if (now === true) return;
  const to = d.back && d.back.isConnected && d.back.offsetParent !== null ? d.back : $('.vault-chip');
  if (to) to.focus({ preventScroll: true });
}
/* i campi raggiungibili col Tab: visibili, accesi, e di un gruppo di radio solo quello scelto */
function dlgFocusables(d) {
  const seen = new Set();
  return $$('input, button, select, textarea, [tabindex="0"]', d.box).filter((el) => {
    if (el.disabled || el.tabIndex < 0 || el.offsetParent === null) return false;
    if (el.type !== 'radio') return true;
    if (seen.has(el.name)) return false; seen.add(el.name);
    const g = $$(`input[type="radio"][name="${el.name}"]`, d.box);
    return el === (g.find((x) => x.checked) || g[0]);
  });
}
function dlgKey(d, e) {
  e.stopPropagation();   /* le scorciatoie dell'app aspettano: si lavora nel dialogo */
  if (e.key === 'Escape') { e.preventDefault(); if (menuEl) closeMenu(true); else if (!d.busy) dlgClose(false, 'cancel'); return; }
  if (e.key !== 'Tab') return;
  /* niente da raggiungere (un ripristino che non si ferma): il fuoco resta sulla riga dell'avanzamento */
  const l = dlgFocusables(d); if (!l.length) { e.preventDefault(); return; }
  e.preventDefault();
  const i = l.indexOf(document.activeElement);
  l[i < 0 ? (e.shiftKey ? l.length - 1 : 0) : (i + (e.shiftKey ? -1 : 1) + l.length) % l.length].focus();
}
/* il fuoco fuori dal dialogo (sul corpo della pagina, o in un menu aperto dal dialogo) non porta i tasti all'app.
   Un tasto partito da un menu è del menu, anche se il gestore dei menu (menus.js, in cattura prima di questo) l'ha già
   chiuso: senza `closest`, Esc chiudeva il menu e poi anche il dialogo */
addEventListener('keydown', (e) => {
  const d = DLG.cur; if (!d || d.m.contains(e.target) || (menuEl && menuEl.contains(e.target)) || (e.target.closest && e.target.closest('.context-menu'))) return;
  e.stopPropagation();
  if (e.key === 'Escape') { e.preventDefault(); if (!d.busy) dlgClose(false, 'cancel'); }
  else if (e.key === 'Tab') { e.preventDefault(); (dlgFocusables(d)[0] || d.m).focus(); }
}, true);
app.addEventListener('keydown', (e) => {
  if (!DLG.cur || !menuEl || !menuEl.contains(e.target)) return;
  e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeMenu(true); }
});

/* i pezzi comuni */
const dlgActs = (pri, o = {}) => `<div class="palette-actions"><button type="submit" class="${o.danger ? 'danger' : 'primary'}" data-dlg="ok"${o.form ? ` form="${o.form}"` : ''}${o.off ? ' disabled' : ''}>${esc(pri)}</button><button type="button" data-dlg="cancel">${esc(o.cancel || 'Annulla')}</button>${o.extra || ''}</div>`;
const dlgPath = (name, label, value, o = {}) => {
  const id = `dlg-${name}-${DLG.n}`;
  return `<div class="dlg-field"><label class="palette-label" for="${id}">${esc(label)}</label><div class="palette-path"><input type="text" id="${id}" name="${name}" value="${esc(value)}" placeholder="${esc(o.ph || '')}" spellcheck="false" autocomplete="off"><button type="button" data-dlg="browse-${name}" aria-label="Scegli: ${esc(label)}" aria-haspopup="menu">Scegli…</button></div>${o.help !== undefined ? `<span class="palette-help" data-help="${name}">${o.help}</span>` : ''}</div>`;
};
const dlgErr = (extra = '') => `<div class="dlg-err-row" hidden><p class="palette-error" role="alert"></p>${extra}</div>`;
function dlgSay(d, msg, o = {}) {
  const row = $('.dlg-err-row', d.box); if (!row) return;
  row.hidden = !msg; $('.palette-error', row).innerHTML = msg || '';
  $$('button', row).forEach((b) => { b.hidden = !o.retry; });
  /* in un dialogo che scorre la riga sta sotto i bottoni fermi: dopo che il campo ha preso il fuoco (e si è fatto
     vedere), la scatola scorre quel tanto che basta perché la frase sia sopra i bottoni */
  if (msg) requestAnimationFrame(() => {
    const foot = $('.palette-actions', d.box); if (!foot || row.hidden) return;
    const dy = row.getBoundingClientRect().bottom - foot.getBoundingClientRect().top + 8;
    if (dy > 0) d.box.scrollTo({ top: d.box.scrollTop + dy, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  });
}
function dlgBind(d, ok) {
  const f = $('form', d.box);
  f.addEventListener('submit', (e) => { e.preventDefault(); if (!d.busy) ok(); });
  d.box.addEventListener('click', (e) => { if (e.target.closest('[data-dlg="cancel"]') && !d.busy) dlgClose(false, 'cancel'); });
  return f;
}
/* i posti per una cartella nuova (export, copia, cartella di sicurezza) */
const DLG_PLACES = [
  { t: 'Documenti', path: '~/Documenti', i: 'folder', free: 41, size: 238 },
  { t: 'Scrivania', path: '~/Scrivania', i: 'desk', free: 41, size: 238 },
  { t: 'Chiavetta «MARTA»', path: '/media/marta/MARTA', i: 'drive', free: 1.6, size: 14.6 },
  { t: 'Disco «Archivio»', path: '/media/marta/Archivio', i: 'drive', free: 512, size: 931 },
];
const dlgPlace = (v) => DLG_PLACES.find((p) => v === p.path || v.startsWith(p.path + '/')) || null;
const dlgBase = (v) => v.replace(/\/+$/, '').split('/').pop();
function dlgPlacesMenu(btn, input, name, after) {
  openMenu(btn, () => [{ h: 'Dove' },
    ...DLG_PLACES.map((p) => ({ t: p.t, i: p.i, d: `${p.path} · ${dlgGb(p.free)} GB liberi`, check: dlgPlace(input.value) === p, run: () => { input.value = name ? `${p.path}/${name}` : p.path; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); if (after) after(); } })),
    '-', { t: 'Un\'altra cartella…', i: 'more', run: note_('Nel programma apre il selettore delle cartelle del sistema.') }],
  { label: 'Dove scrivere', keyboard: true });
}
/* le cartelle del vault, in fila: per «Scegli…» della cartella di arrivo e di quella da esportare */
function dlgDirs() {
  const out = [];
  (function walk(list, path) { for (const x of list) if (isDir(x)) { const p = [...path, x[0]]; out.push({ key: dirKey(p), icon: x[1], n: notesIn(x).length }); walk(x[2], p); } })(TREE, []);
  return out;
}
const dlgDirName = (key) => key.split('/').join(' › ');
function dlgDirsMenu(btn, input, rootLabel) {
  openMenu(btn, () => [{ t: rootLabel, i: 'vault', check: !input.value.trim(), run: () => { input.value = ''; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); } }, '-',
    ...dlgDirs().map((x) => ({ t: dlgDirName(x.key), i: x.icon, check: input.value.trim() === x.key, run: () => { input.value = x.key; input.dispatchEvent(new Event('input', { bubbles: true })); input.focus(); } }))],
  { label: 'Cartelle del vault', keyboard: true });
}
/* le note che stanno proprio in una cartella (non nelle sottocartelle): con loro si scontra un nome importato */
function dlgNamesIn(key) {
  const ids = !key ? ROOT : (findDir(key) || [0, 0, []])[2].filter((x) => !isDir(x));
  return new Set(ids.map((id) => N[id] && N[id].t).filter(Boolean));
}
function dlgShowDir(key) {
  const d = key && findDir(key), first = d ? notesIn(d).find((id) => N[id] && !N[id].gone) : 'benvenuto';
  if (first) reveal(first);
}

/* ——— importare ——— */
const DLG_SOURCES = {
  notion: { name: 'Archivio Notion.zip', fmt: 'Archivio di Notion', size: '2,3 MB', i: 'collection', n: 86,
    docs: ['Prestiti', 'Allestimento', 'Fornitori', 'Biblioteca civica', 'Idee sparse', 'Bilancio 2025', 'Calendario delle aperture', 'Comunicato stampa', 'Contatti degli artisti', 'Elenco delle opere', 'Inaugurazione', 'Luci della sala'],
    fail: { 'Bilancio 2025': 'un allegato non si legge (bilancio.xlsx)' },
    losses: ['Le viste filtrate dei database di Notion non passano: resta la tabella intera.', 'I commenti delle pagine non passano.', 'I colori del testo non passano: resta il testo.'] },
  enex: { name: 'Ricette.enex', fmt: 'Export di Evernote', size: '412 KB', i: 'book', n: 24,
    docs: ['Pane di casa', 'Risotto alla zucca', 'Torta di mele', 'Ragù della nonna', 'Minestrone', 'Crostata di albicocche', 'Tiramisù', 'Focaccia'],
    fail: {}, losses: ['I promemoria di Evernote diventano testo in cima alla nota.'] },
  csv: { name: 'Prestiti 2025.csv', fmt: 'CSV', size: '18 KB', i: 'table', n: 31,
    docs: ['riga 18', 'Museo civico di Treviso', 'Collezione Bassi', 'Fondazione Rocca', 'Galleria Ponti', 'Archivio Morandi', 'Pinacoteca di Feltre', 'Casa Gaia'],
    fail: { 'riga 18': 'manca il titolo' }, losses: [] },
  'api-notion': { name: 'Mostra di primavera (Notion)', n: 14, docs: ['Prestiti', 'Allestimento', 'Programma', 'Ufficio stampa', 'Visite guidate'], fail: {}, losses: ['I commenti delle pagine non passano.'] },
  'api-airtable': { name: 'Archivio opere (Airtable)', n: 56, docs: ['Le barche', 'Veduta del porto', 'Natura morta', 'Il molo', 'Ritratto di bambina'], fail: {}, losses: ['I campi «allegato» diventano link al file su Airtable.'] },
};
const DLG_TOKENS = { notion: true, airtable: false };   /* c'è un token salvato su questa macchina? */
const DLG_CONFLICT = [
  ['skip', 'Lasciala com\'è', 'La nota del vault non cambia; quella che arriva non entra.'],
  ['rename', 'Entra accanto con un nome libero', 'Quella che arriva entra come «Prestiti 2»: restano tutte e due.'],
  ['replace', 'Sostituiscila', 'Il testo che arriva prende il posto di quello del vault. «Annulla l\'import» lo riporta com\'era.'],
];
function dlgImport(folder) {
  const s = { src: 'file', file: null, dir: folder || '', conflict: 'skip', plan: null };
  dlgOpen({ kind: 'import', title: 'Importa note', focus: '.dlg-drop > button', build: (d) => {
    const token = (k, label) => `<fieldset class="note-import-token" data-token="${k}"><legend class="palette-label">Token</legend><p class="note-import-token-state"></p><div class="note-import-token-row"><input type="password" name="token-${k}" aria-label="Token del connettore" autocomplete="off" spellcheck="false" placeholder="${esc(label)}"><button type="button" data-dlg="token-save"></button><button type="button" data-dlg="token-forget">Togli il token</button></div></fieldset>`;
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form note-import" novalidate>
      <div class="dlg-field"><span class="palette-label" id="dlg-src-${DLG.n}">Sorgente</span><div class="segm dlg-src" role="radiogroup" aria-labelledby="dlg-src-${DLG.n}"><button type="button" role="radio" data-v="file">Un file</button><button type="button" role="radio" data-v="notion">Notion</button><button type="button" role="radio" data-v="airtable">Airtable</button></div></div>
      <div class="note-import-file" data-sec="file"></div>
      <div class="note-import-remote" data-sec="notion" hidden><div class="dlg-field"><label class="palette-label" for="dlg-nid-${DLG.n}">Pagina o database Notion</label><input type="text" id="dlg-nid-${DLG.n}" name="notion" placeholder="Link o id della pagina" spellcheck="false" autocomplete="off"></div>${token('notion', 'secret_…')}</div>
      <div class="note-import-remote" data-sec="airtable" hidden><div class="dlg-field"><label class="palette-label" for="dlg-base-${DLG.n}">Base Airtable</label><input type="text" id="dlg-base-${DLG.n}" name="base" placeholder="Link o id della base (app…)" spellcheck="false" autocomplete="off"></div><div class="dlg-field"><label class="palette-label" for="dlg-tab-${DLG.n}">Tabelle</label><input type="text" id="dlg-tab-${DLG.n}" name="tables" placeholder="Separate da virgole; vuoto per tutte" autocomplete="off"></div>${token('airtable', 'pat…')}</div>
      ${dlgPath('dir', 'Cartella del vault', s.dir, { ph: 'Vuoto: la radice del vault', help: '' })}
      <fieldset class="dlg-choices"><legend class="palette-label">Se una nota c'è già</legend>${DLG_CONFLICT.map(([v, t, h]) => `<label class="dlg-choice"><input type="radio" name="conflict" value="${v}"${v === s.conflict ? ' checked' : ''}><span><b>${esc(t)}</b><small>${esc(h)}</small></span></label>`).join('')}</fieldset>
      <div class="dlg-busy" tabindex="-1" hidden><i><b></b></i><span></span></div>
      <section class="note-import-plan" hidden aria-live="polite"></section>
      ${dlgErr()}
      ${dlgActs('Anteprima')}
    </form>`);
    const f = dlgBind(d, () => (s.plan ? commit() : preview()));
    const pri = $('[data-dlg="ok"]', f), planEl = $('.note-import-plan', f), busy = $('.dlg-busy', f);
    const where = () => { const k = f.dir.value.trim(), ok = !k || findDir(k); $('[data-help="dir"]', f).innerHTML = !k ? 'Le note entrano nella radice del vault.' : ok ? `Le note entrano in «${esc(dlgDirName(k))}».` : `«${esc(k)}» non c'è ancora: la cartella si crea con l'import.`; };
    const drawFile = () => {
      const x = s.file, box = $('[data-sec="file"]', f);
      box.innerHTML = x
        ? `<div class="dlg-file"><i>${ic(x.i, 18)}</i><span><b>${esc(x.name)}</b><small>${esc(x.fmt)} · ${esc(x.size)}</small></span><button type="button" data-dlg="choose" aria-haspopup="menu">Cambia…</button></div>`
        : `<div class="dlg-drop">${ic('import', 24)}<b>Trascina qui un file</b><small>Notion o Markdown in .zip, Evernote in .enex, CSV</small><button type="button" data-dlg="choose" aria-haspopup="menu">Scegli un file…</button></div>`;
      box.classList.toggle('has-file', !!x);
    };
    const drawTokens = () => $$('[data-token]', f).forEach((fs) => {
      const k = fs.dataset.token, saved = DLG_TOKENS[k], who = k === 'notion' ? 'Notion' : 'Airtable';
      $('.note-import-token-state', fs).textContent = saved ? `C'è un token di ${who} salvato su questa macchina.` : `Nessun token di ${who} su questa macchina: incollalo qui, resta leggibile solo da te.`;
      $('[data-dlg="token-save"]', fs).textContent = saved ? 'Sostituisci il token' : 'Salva il token';
      $('[data-dlg="token-forget"]', fs).hidden = !saved;
    });
    const stale = () => { if (!s.plan) return; s.plan = null; planEl.hidden = true; planEl.innerHTML = ''; pri.textContent = 'Anteprima'; };
    const src = segm($('.dlg-src', f), s.src, (v) => { s.src = v; $$('[data-sec]', f).forEach((x) => { x.hidden = x.dataset.sec !== v; }); stale(); dlgSay(d, ''); });
    d.src = src;
    d.pick = (k) => { s.file = DLG_SOURCES[k]; drawFile(); stale(); dlgSay(d, ''); };
    drawFile(); drawTokens(); where();
    f.addEventListener('input', (e) => { if (e.target.name === 'dir') where(); if (!e.target.name || !e.target.name.startsWith('token-')) stale(); });
    f.addEventListener('change', (e) => { if (e.target.name === 'conflict') { s.conflict = e.target.value; stale(); } });
    f.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-dlg]'); if (!b) return;
      const k = b.dataset.dlg;
      if (k === 'choose') openMenu(b, () => [{ h: 'Esempi del simulatore' }, ...['notion', 'enex', 'csv'].map((x) => ({ t: DLG_SOURCES[x].name, i: DLG_SOURCES[x].i, d: `${DLG_SOURCES[x].fmt} · ${DLG_SOURCES[x].size}`, check: s.file === DLG_SOURCES[x], run: () => { d.pick(x); $('[data-dlg="choose"]', f).focus(); } }))], { label: 'Scegli un file', keyboard: e.detail === 0 });
      else if (k === 'browse-dir') dlgDirsMenu(b, f.dir, 'Radice del vault');
      else if (k === 'token-save') { const fs = b.closest('[data-token]'), inp = $('input', fs); if (!inp.value.trim()) { dlgSay(d, 'Incolla prima il token.'); inp.focus(); return; } DLG_TOKENS[fs.dataset.token] = true; inp.value = ''; drawTokens(); dlgSay(d, ''); }
      else if (k === 'token-forget') { const fs = b.closest('[data-token]'); DLG_TOKENS[fs.dataset.token] = false; drawTokens(); stale(); $('input', fs).focus(); }
    });
    /* un file lasciato cadere: si riconosce dall'estensione */
    f.addEventListener('dragover', (e) => { const z = $('.dlg-drop', f); if (!z) return; e.preventDefault(); z.dataset.over = ''; });
    f.addEventListener('dragleave', (e) => { const z = $('.dlg-drop', f); if (z && !z.contains(e.relatedTarget)) delete z.dataset.over; });
    f.addEventListener('drop', (e) => {
      e.preventDefault(); const z = $('.dlg-drop', f); if (z) delete z.dataset.over;
      const x = e.dataTransfer && e.dataTransfer.files[0]; if (!x) return;
      const ext = (x.name.split('.').pop() || '').toLowerCase(), k = { zip: 'notion', enex: 'enex', csv: 'csv' }[ext];
      if (!k) { dlgSay(d, `Fub non sa importare i file .${esc(ext)}: sceglie un archivio di Notion, un export di Evernote, un CSV o dei Markdown.`); return; }
      d.pick(k); s.file = { ...s.file, name: x.name, size: x.size > 1e6 ? `${dlgGb(x.size / 1048576)} MB` : `${Math.max(1, Math.round(x.size / 1024))} KB` }; drawFile();
    });
    const source = () => (s.src === 'file' ? s.file : DLG_SOURCES[`api-${s.src}`]);
    function preview() {
      if (s.src === 'file' && !s.file) { dlgSay(d, 'Scegli il file da importare.'); $('[data-dlg="choose"]', f).focus(); return; }
      if (s.src === 'notion' && !f.notion.value.trim()) { dlgSay(d, 'Scrivi il link o l\'id della pagina Notion.'); f.notion.focus(); return; }
      if (s.src === 'airtable' && !f.base.value.trim()) { dlgSay(d, 'Scrivi il link o l\'id della base Airtable.'); f.base.focus(); return; }
      if (s.src !== 'file' && !DLG_TOKENS[s.src]) { dlgSay(d, `Serve un token di ${s.src === 'notion' ? 'Notion' : 'Airtable'}: salvalo nel riquadro «Token».`); $(`[name="token-${s.src}"]`, f).focus(); return; }
      dlgSay(d, ''); f.setAttribute('aria-busy', 'true'); busy.hidden = false; pri.disabled = true; busy.focus({ preventScroll: true });
      const bar = $('b', busy), say = $('span', busy);
      say.textContent = s.src === 'file' ? 'Lettura del file…' : `Lettura da ${s.src === 'notion' ? 'Notion' : 'Airtable'}…`; bar.style.setProperty('width', '8%');
      d.later(() => { bar.style.setProperty('width', '55%'); }, 120);
      d.later(() => { say.textContent = 'Preparazione dell\'anteprima…'; bar.style.setProperty('width', '86%'); }, 700);
      d.later(() => { bar.style.setProperty('width', '100%'); }, 1150);
      d.later(() => { busy.hidden = true; f.removeAttribute('aria-busy'); pri.disabled = false; s.plan = dlgImpPlan(source(), f.dir.value.trim(), s.conflict); drawPlan(); }, 1400);
    }
    function drawPlan() {
      const p = s.plan, c = p.count, chip = (cls, n, t) => `<span class="dlg-chip ${cls}" data-n="${n}"><b>${atN(n)}</b> ${t}</span>`;
      const rows = p.rows.slice(0, 7).map((r) => `<li class="note-import-doc is-${r.st}">${ic({ created: 'plus', replaced: 'replace', skipped: 'minus', failed: 'warn' }[r.st] || 'plus', 14)}<span>${esc(r.t)}</span><small>${esc(r.say)}</small></li>`).join('');
      const more = p.total - Math.min(7, p.rows.length);
      planEl.innerHTML = `<h3 class="note-import-plan-title">Cosa entrerebbe da «${esc(p.name)}»</h3>
        <p class="note-import-tally">${chip('is-created', c.created, c.created === 1 ? 'nuova' : 'nuove')}${chip('is-replaced', c.replaced, c.replaced === 1 ? 'sostituita' : 'sostituite')}${chip('', c.skipped, c.skipped === 1 ? 'lasciata com\'era' : 'lasciate com\'erano')}${chip('is-failed', c.failed, c.failed === 1 ? 'non riuscita' : 'non riuscite')}</p>
        <ul class="note-import-docs">${rows}${more > 0 ? `<li class="note-import-more">e altre ${atN(more)}</li>` : ''}</ul>
        ${p.losses.length ? `<h3 class="note-import-plan-title">Ciò che non passa: ${p.losses.length}</h3><ul class="note-import-losses">${p.losses.map((l) => `<li class="note-import-loss">${esc(l)}</li>`).join('')}</ul>` : ''}`;
      planEl.hidden = false; enter(planEl, -4);
      const n = c.created + c.replaced; pri.textContent = n ? `Importa ${atN(n)} note` : 'Anteprima'; pri.disabled = !n;
      if (!n) dlgSay(d, 'Non entrerebbe niente: cambia la scelta per le note che ci sono già, o la cartella.');
      /* il fuoco era sulla riga di lettura, ora nascosta: torna sul bottone, che adesso dice quante note entrano;
         la scatola scorre fino al piano, così chi ha chiesto l'anteprima la vede */
      if (!d.box.contains(document.activeElement) || document.activeElement === busy) (n ? pri : $('input[name="conflict"]:checked', f) || pri).focus({ preventScroll: true });
      const dy = planEl.getBoundingClientRect().top - d.box.getBoundingClientRect().top - 20;
      if (d.box.scrollHeight > d.box.clientHeight && dy > 0) d.box.scrollTo({ top: d.box.scrollTop + dy, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
    }
    function commit() {
      if (atLive().some((j) => j.kind === 'importa')) { dlgSay(d, 'Un\'altra importazione è in corso: aspetta che finisca, o fermala dalla campanella.'); return; }
      const p = s.plan; dlgClose(false, 'ok'); dlgImpRun(p);
    }
  } });
}
function dlgImpPlan(src, dir, conflict) {
  const have = dlgNamesIn(dir), rows = [], c = { created: 0, replaced: 0, skipped: 0, failed: 0 };
  for (const t of src.docs) {
    if (src.fail[t]) { rows.push({ t, st: 'failed', say: `non riuscita: ${src.fail[t]}`, w: 0 }); c.failed++; }
    else if (have.has(t) && conflict === 'skip') { rows.push({ t, st: 'skipped', say: 'lasciata com\'era', w: 1 }); c.skipped++; }
    else if (have.has(t) && conflict === 'replace') { rows.push({ t, st: 'replaced', say: 'sostituita', w: 1 }); c.replaced++; }
    else if (have.has(t)) { rows.push({ t: `${t} 2`, st: 'created', say: `nuova: «${t}» c'era già`, w: 1 }); c.created++; }
    else { rows.push({ t, st: 'created', say: 'nuova', w: 2 }); c.created++; }
  }
  c.created += src.n - src.docs.length;
  rows.sort((a, b) => a.w - b.w);
  return { name: src.name, dir, rows, total: src.n, count: c, losses: src.losses };
}
function dlgImpRun(p) {
  const n = p.count.created + p.count.replaced;
  atStart('importa', { label: `Importazione di «${p.name}»`, total: n,
    end: () => {
      let undone = false;
      toast(`Note importate: <b>${atN(n)}</b>.`, { ms: 9000, action: 'Annulla l\'import', valid: () => !undone,
        run: () => { undone = true; toast('Import annullato: i file sono tornati com\'erano.'); },
        more: [['Mostra', () => dlgShowDir(p.dir)]] });
    },
    stopSay: (k) => (k ? `Importazione fermata: le ${atN(k)} note già entrate sono state tolte.` : 'Importazione fermata: niente è entrato nel vault.'),
    restart: () => dlgImpRun(p) });
}

/* ——— esportare ——— */
const DLG_FORMATS = [
  ['markdown.files', 'Markdown, una nota per file', 'Le cartelle restano cartelle. Si apre con qualunque editor di testo, e con Fub.', [['frontmatter', 'Con le proprietà (frontmatter)'], ['attachments', 'Con gli allegati']]],
  ['markdown.single', 'Markdown, un file solo', 'Tutte le note una dopo l\'altra, per leggerle di fila o mandarle.', [['frontmatter', 'Con le proprietà (frontmatter)']]],
  ['csv', 'CSV (una riga per nota)', 'Le proprietà diventano colonne: per un foglio di calcolo.', []],
];
const dlgIsFile = (id) => /^(img|av|pdf|svg|docx|xlsx)-/.test(id);
const dlgFileName = (id) => (typeof IMG !== 'undefined' && IMG[id] && IMG[id].name) || (typeof AV !== 'undefined' && AV[id] && AV[id].name) || (N[id] && N[id].t) || id;
function dlgExportSet(key) {
  const d = key ? findDir(key) : null, ids = d ? notesIn(d) : [...ROOT, ...TREE.flatMap((x) => (isDir(x) ? notesIn(x) : [x]))];
  const live = ids.filter((id) => N[id] && !N[id].gone);
  return { notes: live.filter((id) => !dlgIsFile(id)), files: live.filter(dlgIsFile) };
}
function dlgExportNotes(fmt, opt, set) {
  const out = [];
  if (fmt === 'markdown.files' && !opt.attachments) for (const id of set.files) out.push([dlgFileName(id), 'lasciato fuori, come chiesto', false]);
  if (fmt === 'markdown.single') for (const id of set.files) out.push([dlgFileName(id), /^(img|av)-/.test(id) ? 'un file solo porta il testo: l\'allegato resta fuori' : 'non è una nota Markdown: resta fuori', true]);
  if (fmt === 'csv') {
    out.push(['tags', 'una lista: nella cella diventa testo separato da virgole', false]);
    out.push(['Fornitori · costo', 'comincia con «=»: davanti c\'è un apostrofo, così il foglio non lo calcola', true]);
    for (const id of set.files) out.push([dlgFileName(id), 'non è una nota: resta fuori', false]);
  }
  return out;
}
function dlgExport(folder) {
  dlgOpen({ kind: 'export', title: 'Esporta', build: (d) => {
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form vault-export" novalidate>
      <fieldset class="dlg-choices is-grid"><legend class="palette-label">Formato</legend>${DLG_FORMATS.map(([v, t, h], i) => `<label class="dlg-choice"><input type="radio" name="fmt" value="${v}"${i ? '' : ' checked'}><span><b>${esc(t)}</b><small>${esc(h)}</small></span></label>`).join('')}</fieldset>
      ${dlgPath('dir', 'Cartella del vault', folder || '', { ph: 'Vuoto: tutto il vault' })}
      <fieldset class="vault-export-options"><legend class="palette-label">Opzioni</legend></fieldset>
      ${dlgPath('target', 'Cartella di destinazione (nuova, fuori dal vault)', `~/Documenti/Export di Fub ${DLG_STAMP}`)}
      <p class="palette-help vault-export-sum" aria-live="polite"></p>
      ${dlgErr('<button type="button" data-dlg="resave">Riprova a salvare</button>')}
      ${dlgActs('Esporta')}
    </form>`);
    const f = dlgBind(d, run), opts = $('.vault-export-options', f), keep = { frontmatter: true, attachments: true };
    const fmt = () => f.fmt.value;
    const drawOpts = () => { const o = DLG_FORMATS.find((x) => x[0] === fmt())[3]; opts.hidden = !o.length; opts.innerHTML = '<legend class="palette-label">Opzioni</legend>' + o.map(([k, t]) => `<label class="vault-export-option"><input type="checkbox" name="${k}"${keep[k] ? ' checked' : ''}> ${esc(t)}</label>`).join(''); };
    const sum = () => {
      const k = f.dir.value.trim(), set = dlgExportSet(k), from = k ? `«${esc(dlgDirName(k))}»` : 'tutto il vault', att = fmt() === 'markdown.files' && keep.attachments;
      $('.vault-export-sum', f).innerHTML = k && !findDir(k) ? `La cartella «${esc(k)}» non c'è, o non contiene niente che questo formato sappia esportare.` : `${atN(set.notes.length)} note${att ? ` e ${atN(set.files.length)} allegati` : ''} da ${from}.`;
    };
    drawOpts(); sum();
    f.addEventListener('change', (e) => { if (e.target.name === 'fmt') drawOpts(); if (e.target.type === 'checkbox') keep[e.target.name] = e.target.checked; sum(); dlgSay(d, ''); });
    f.addEventListener('input', (e) => { if (e.target.name === 'dir') sum(); dlgSay(d, ''); });
    f.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-dlg]'); if (!b) return;
      if (b.dataset.dlg === 'browse-dir') dlgDirsMenu(b, f.dir, 'Tutto il vault');
      else if (b.dataset.dlg === 'browse-target') dlgPlacesMenu(b, f.target, `Export di Fub ${DLG_STAMP}`);
      else if (b.dataset.dlg === 'resave') { SF.disk = null; if (SF.p) sfOk(); dlgSay(d, ''); $('[data-dlg="ok"]', f).focus(); }
    });
    function run() {
      const target = f.target.value.trim(), k = f.dir.value.trim();
      if (!target) { dlgSay(d, 'Scegli dove scrivere l\'export.'); f.target.focus(); return; }
      if (k && !findDir(k)) { dlgSay(d, `La cartella «${esc(k)}» non c'è, o non contiene niente che questo formato sappia esportare.`); f.dir.focus(); return; }
      /* prima si salva ciò che aspetta (flushPendingSave); se non si salva, l'export non parte */
      const un = Object.keys(N).filter((id) => N[id].saveFail);
      if (un.length && SF.disk) { dlgSay(d, `Non si esporta mentre questi documenti non sono salvati: ${un.map((id) => `«${esc(N[id].t)}»`).join(', ')}. Il disco è pieno.`, { retry: true }); $('[data-dlg="resave"]', f).focus(); return; }
      if (un.length && SF.p) sfOk();
      const set = dlgExportSet(k), opt = { ...keep }, files = fmt() === 'markdown.single' || fmt() === 'csv' ? 1 : set.notes.length + (opt.attachments ? set.files.length : 0);
      const r = { target, fmt: fmt(), files, notes: dlgExportNotes(fmt(), opt, set) };
      dlgClose(false, 'ok'); dlgExpRun(r);
    }
  } });
}
function dlgExpRun(r) {
  const base = dlgBase(r.target);
  atStart('export', { label: `Esportazione in «${base}»`, total: Math.max(r.files, 6),
    end: () => {
      const n = r.notes.length;
      toast(n ? `Export scritto in «${esc(base)}»: ${atN(r.files)} ${r.files === 1 ? 'file' : 'file'}, ${atN(n)} avvisi su ciò che non è passato.` : `Export scritto in «${esc(base)}»: ${atN(r.files)} file.`,
        { ms: 9000, action: 'Apri la cartella', run: () => toast(`Si apre «${esc(base)}» nel gestore dei file.`, { log: false }), more: n ? [['Vedi gli avvisi', () => dlgExportResult(r)]] : [] });
    },
    stopSay: () => `Export fermato: la cartella «${esc(base)}» è stata tolta.`,
    restart: () => dlgExpRun(r) });
}
/* il risultato con gli avvisi: il markup di showResult (vault-export.ts), riaperto dall'avviso */
function dlgExportResult(r) {
  const base = dlgBase(r.target), n = r.notes.length, show = n > 7 ? r.notes.slice(0, 6) : r.notes;
  dlgOpen({ kind: 'export-result', title: 'Export scritto', focus: '[data-dlg="ok"]', build: (d) => {
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
      <section class="vault-export-result" role="status"><p class="vault-export-summary">Export scritto in «${esc(base)}»: ${atN(r.files)} file, ${atN(n)} avvisi su ciò che non è passato.</p>
        <h3 class="vault-export-notes-title palette-label">Avvisi: ${atN(n)}</h3>
        <ul class="vault-export-notes">${show.map(([e, msg, warn]) => `<li class="vault-export-note${warn ? ' is-warn' : ''}">${ic(warn ? 'warn' : 'info', 14)}<span>${esc(e)}<small>${esc(msg)}</small></span></li>`).join('')}${n > show.length ? `<li class="vault-export-note note-import-more"><span></span><span>e altri ${atN(n - show.length)}</span></li>` : ''}</ul>
      </section>
      ${dlgActs('Chiudi', { cancel: 'Apri la cartella' })}
    </form>`);
    $('form', d.box).addEventListener('submit', (e) => { e.preventDefault(); dlgClose(false, 'ok'); });
    $('[data-dlg="cancel"]', d.box).addEventListener('click', () => { dlgClose(false, 'ok'); toast(`Si apre «${esc(base)}» nel gestore dei file.`, { log: false }); });
  } });
}

/* ——— copia completa ——— */
const DLG_COPY = { entries: 1318, gb: 2.1 };
function dlgCopy() {
  const name = `Copia completa di Fub ${DLG_STAMP}`;
  dlgOpen({ kind: 'copy', title: 'Copia completa del vault', desc: 'Chiude il vault, ne copia ogni voce in una cartella nuova fuori dal vault e lo riapre.', build: (d) => {
    const fid = `dlg-form-${DLG.n}`;
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" id="${fid}" novalidate>
      ${dlgPath('target', 'Cartella di destinazione (nuova, fuori dal vault)', `~/Documenti/${name}`)}
      <div class="dlg-space"><i><b></b><b></b></i><small></small></div>
      <div class="dlg-busy" tabindex="-1" hidden><i><b></b></i><span></span></div>
      ${dlgErr()}
    </form>
    <p class="palette-summary"></p>
    ${dlgActs('Copia', { form: fid })}`);
    const f = dlgBind(d, run), pri = $('[data-dlg="ok"]', d.box), sec = $('[data-dlg="cancel"]', d.box), sp = $('.dlg-space', f), busy = $('.dlg-busy', f);
    const check = () => {
      const v = f.target.value.trim(), p = dlgPlace(v);
      $('.palette-summary', d.box).textContent = v ? `Copia ogni voce di «${dlgVault()}» in «${dlgBase(v)}». Il vault si chiude e si riapre.` : '';
      sp.hidden = !p;
      if (p) {
        const used = p.size - p.free, copy = Math.min(DLG_COPY.gb, p.free), [a, b] = $$('i > b', sp);
        a.style.setProperty('width', `${(used / p.size) * 100}%`); b.style.setProperty('width', `${Math.max(0.6, (copy / p.size) * 100)}%`);
        $('small', sp).textContent = `Servono circa ${dlgGb(DLG_COPY.gb)} GB · ${p.t}: ${dlgGb(p.free)} GB liberi su ${dlgGb(p.size)}`;
      }
      const short = p && p.free < DLG_COPY.gb;
      dlgSay(d, short ? `${p.t === 'Documenti' || p.t === 'Scrivania' ? 'Sul disco' : `Su ${p.t.replace(/^C/, 'c').replace(/^D/, 'd')}`} restano ${dlgGb(p.free)} GB: la copia ne chiede circa ${dlgGb(DLG_COPY.gb)}. Scegli un altro posto.` : !v ? 'Scegli dove scrivere la copia.' : '');
      pri.disabled = !!short || !v;
    };
    check();
    f.addEventListener('input', check);
    f.addEventListener('click', (e) => { const b = e.target.closest('[data-dlg="browse-target"]'); if (b) dlgPlacesMenu(b, f.target, name); });
    sec.addEventListener('click', () => { if (d.busy) stop(); });
    function run() {
      const target = f.target.value.trim(); if (!target || pri.disabled) return;
      d.busy = true; d.prog = 0; f.setAttribute('aria-busy', 'true'); busy.hidden = false; sp.hidden = true; pri.disabled = true;
      sec.textContent = 'Ferma'; f.target.readOnly = true; $('[data-dlg="browse-target"]', f).disabled = true;
      const bar = $('b', busy), say = $('span', busy);
      const draw = () => { const k = Math.round(d.prog * DLG_COPY.entries); bar.style.setProperty('width', `${d.prog * 100}%`); say.textContent = `${atN(k)} di ${atN(DLG_COPY.entries)} voci · il vault si riapre alla fine`; };
      draw(); sec.focus();
      d.tick = setInterval(() => { if (d.hold) return; d.prog = Math.min(1, d.prog + (DLG.fast ? 1 : 0.035)); draw(); if (d.prog >= 1) { clearInterval(d.tick); d.later(() => { d.busy = false; dlgClose(false, 'ok'); toast(`Copia completa scritta in «${esc(dlgBase(target))}»: ${atN(DLG_COPY.entries)} voci.`, { ms: 9000, action: 'Apri la cartella', run: () => toast(`Si apre «${esc(dlgBase(target))}» nel gestore dei file.`, { log: false }) }); }, 300); } }, 160);
      d.at = (x) => { d.hold = true; d.prog = x; draw(); };
    }
    function stop() { clearInterval(d.tick); d.busy = false; dlgClose(false, 'stop'); toast('Copia fermata: la cartella a metà è stata tolta. Il vault è di nuovo aperto.'); }
  } });
}

/* ——— ripristino ——— */
const DLG_COPIES = [
  { t: 'Copia completa di Fub 2026-11-14 18.02', path: '/media/marta/Archivio/Copia completa di Fub 2026-11-14 18.02', where: 'Disco «Archivio»', n: 1296 },
  { t: 'Copia completa di Fub 2026-10-30 09.15', path: '~/Documenti/Copia completa di Fub 2026-10-30 09.15', where: 'Documenti', n: 1240 },
  { t: 'Foto delle vacanze', path: '/media/marta/Archivio/Foto delle vacanze', where: 'Disco «Archivio»', n: 0 },
];
function dlgRestore() {
  const bk = `Fub prima del ripristino ${DLG_STAMP}`;
  dlgOpen({ kind: 'restore', title: 'Ripristina da una copia completa', desc: 'Salva il vault com\'è adesso in una cartella nuova, poi ne sostituisce il contenuto con la copia e lo riapre.', focus: '[data-dlg="browse-source"]', build: (d) => {
    const fid = `dlg-form-${DLG.n}`;
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" id="${fid}" novalidate>
      ${dlgPath('source', 'Copia da ripristinare', '', { ph: 'La cartella di una copia completa' })}
      ${dlgPath('backup', 'Dove salvare il vault di adesso (cartella nuova)', `~/Documenti/${bk}`)}
      <p class="dlg-warn">${ic('shield', 16)}<span>Prima di toccare il vault, Fub lo copia così com'è in questa cartella. Se la copia scelta non è quella giusta, si torna indietro da lì.</span></p>
      <div class="dlg-busy" tabindex="-1" hidden><i><b></b></i><span></span></div>
      ${dlgErr()}
    </form>
    <p class="palette-summary" hidden></p>
    ${dlgActs('Ripristina', { form: fid, danger: true, off: true })}`);
    const f = dlgBind(d, run), pri = $('[data-dlg="ok"]', d.box), sec = $('[data-dlg="cancel"]', d.box), busy = $('.dlg-busy', f), sum = $('.palette-summary', d.box);
    const check = () => {
      const v = f.source.value.trim(), b = f.backup.value.trim(), c = DLG_COPIES.find((x) => x.path === v);
      let err = '';
      if (v && (!c || !c.n)) err = `Non è una copia completa leggibile: ${esc(v)}`;
      else if (v && b && v === b) err = 'La copia e la cartella di sicurezza devono essere cartelle diverse.';
      else if (v && !b) err = 'Scegli dove salvare il vault di adesso.';
      dlgSay(d, err);
      const ok = !!(c && c.n && !err);
      sum.hidden = !ok; if (ok) sum.textContent = `Sostituisce il contenuto di «${dlgVault()}» con le ${atN(c.n)} voci di «${c.t}». Il vault di adesso viene salvato prima in «${dlgBase(b)}».`;
      pri.disabled = !ok; d.copy = c;
    };
    check();
    f.addEventListener('input', check);
    f.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-dlg]'); if (!b) return;
      if (b.dataset.dlg === 'browse-backup') dlgPlacesMenu(b, f.backup, bk);
      else if (b.dataset.dlg === 'browse-source') openMenu(b, () => [{ h: 'Copie trovate' }, ...DLG_COPIES.filter((x) => x.n).map((x) => ({ t: x.t, i: 'archive', d: `${x.where} · ${atN(x.n)} voci`, check: f.source.value === x.path, run: () => pick(x) })), '-',
        ...DLG_COPIES.filter((x) => !x.n).map((x) => ({ t: x.t, i: 'folder', d: `${x.where} · non è una copia completa`, run: () => pick(x) })),
        { t: 'Un\'altra cartella…', i: 'more', run: note_('Nel programma apre il selettore delle cartelle del sistema.') }], { label: 'Copie complete', keyboard: e.detail === 0 });
    });
    const pick = (x) => { f.source.value = x.path; check(); $('[data-dlg="browse-source"]', f).focus(); };
    d.pick = (i) => pick(DLG_COPIES[i]);
    function run() {
      const c = d.copy; if (!c || pri.disabled) return;
      d.busy = true; d.prog = 0; f.setAttribute('aria-busy', 'true'); busy.hidden = false; pri.disabled = true; sec.disabled = true;
      $$('.palette-path > input', f).forEach((x) => { x.readOnly = true; }); $$('.palette-path > button', f).forEach((x) => { x.disabled = true; });
      const bar = $('b', busy), say = $('span', busy), back = dlgBase(f.backup.value.trim());
      const draw = () => { const k = Math.round(d.prog * c.n); bar.style.setProperty('width', `${d.prog * 100}%`); say.textContent = d.prog < 0.45 ? `Salvo il vault di adesso in «${back}»…` : `${atN(k)} di ${atN(c.n)} voci · non si ferma a metà: il vault resterebbe mezzo vecchio e mezzo nuovo`; };
      draw(); busy.focus({ preventScroll: true });
      d.tick = setInterval(() => { if (d.hold) return; d.prog = Math.min(1, d.prog + (DLG.fast ? 1 : 0.03)); draw(); if (d.prog >= 1) { clearInterval(d.tick); d.later(() => { d.busy = false; dlgClose(false, 'ok'); toast(`Vault ripristinato da «${esc(c.t)}»: ${atN(c.n)} voci. Lo stato precedente è in «${esc(back)}».`, { ms: 10000, stay: true, icon: 'archive', action: 'Apri la cartella', run: () => toast(`Si apre «${esc(back)}» nel gestore dei file.`, { log: false }) }); }, 300); } }, 160);
      d.at = (x) => { d.hold = true; d.prog = x; draw(); };
    }
  } });
}

/* ——— il nome del vault ——— */
function dlgRename(o = {}) {
  const v = o.v || null, folder = v ? dlgBase(v.root) : DLG_VAULT_DIR, cur = v ? welName(v) : dlgVault();
  dlgOpen({ kind: 'rename', ask: true, title: 'Rinomina il vault', desc: 'Il nome si vede qui e nella finestra di benvenuto. La cartella sul disco non cambia.', focus: 'input', select: true, build: (d) => {
    const id = `dlg-name-${DLG.n}`;
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
      <div class="dlg-field"><label class="palette-label" for="${id}">Nome del vault</label><input type="text" id="${id}" name="name" maxlength="120" value="${esc(cur)}" autocomplete="off"><span class="palette-help">Vuoto: il nome della cartella, «${esc(folder)}».</span></div>
      ${dlgErr()}
      ${dlgActs('Rinomina')}
    </form>`);
    const f = dlgBind(d, () => {
      const t = f.name.value.trim(), next = t || folder; if (next === cur) { dlgClose(false, 'ok'); return; }
      dlgClose(false, 'ok');
      const put = (x) => {
        if (v) { v.name = x === folder ? '' : x; if (app.dataset.welcome !== undefined) welRender(); }
        else { DLG.vault = x; const el = $('.vault-chip-name'); if (el && app.dataset.welcome === undefined) el.textContent = x; if (typeof WEL !== 'undefined') WEL.chipName = x; }
      };
      put(next);
      toast(`Il vault ora si chiama «${esc(next)}».`, { action: 'Annulla', run: () => put(cur) });
    });
  } });
}

/* ——— «Apri con un'altra app» ——— */
const OW_APPS = {
  image: { def: ['Visualizzatore di immagini', 'image'], more: [['GIMP', 'pencil'], ['Krita', 'nib']], craft: 'PhotoCraft' },
  audio: { def: ['Decibels', 'music'], more: [['VLC', 'play'], ['Audacity', 'wave']] },
  video: { def: ['Celluloid', 'video'], more: [['VLC', 'play'], ['Kdenlive', 'layers']] },
};
function owMenu(anchor, m, kind, o = {}) {
  const a = OW_APPS[kind] || OW_APPS.image, sys = (t) => () => toast(`Apro «${esc(m.name)}» con ${esc(t)}.`, { log: false });
  const at = anchor && anchor.offsetParent !== null ? anchor : null;
  const box = !at ? (o.box || app).getBoundingClientRect() : null;
  openMenu(at, () => [{ h: `Apri «${m.name}» con` },
    { t: a.def[0], i: a.def[1], d: 'Predefinita del sistema', run: sys(a.def[0]) },
    ...a.more.map(([t, i]) => ({ t, i, run: sys(t) })),
    ...(a.craft ? ['-', { t: a.craft, i: 'nib', d: 'App Craft: Fub lo presta e lo riprende', run: () => toast(`Aperto in ${a.craft}. Fub non lo modifica finché non lo riprendi.`, { stay: true, icon: 'open-with', action: 'Riprendi qui', run: () => toast(`«${esc(m.name)}» è di nuovo in Fub.`) }) }] : []),
    '-', { t: 'Scegli un\'altra app…', i: 'more', run: note_('Nel programma apre la scelta delle app del sistema.') },
    { t: 'Mostra nella cartella', i: 'reveal', run: () => toast(`Si apre la cartella di «${esc(m.name)}» nel gestore dei file.`, { log: false }) }],
  { label: 'Apri con un\'altra app', keyboard: o.keyboard, ...(box ? { at: { x: box.left + box.width / 2 - 120, y: box.top + box.height / 3 } } : {}) });
}

/* ——— il consenso ——— */
const DLG_PERMS = {
  'read-vault': ['vault', 'Può leggere tutte le tue note e i file che tieni nel vault.', true],
  'write-vault': ['pencil', 'Può cambiare le tue note: scriverle, crearne di nuove, rinominarle e cestinarle.', true],
  network: ['globe', 'Può connettersi a internet e mandare fuori ciò che legge.', true],
  'read-clipboard': ['clipboard', 'Può leggere gli appunti di sistema: ciò che hai copiato da qualunque applicazione.', true],
  'write-clipboard': ['clipboard', 'Può copiare del testo negli appunti di sistema.', false],
  camera: ['camera', 'Può usare la fotocamera.', true],
  microphone: ['wave', 'Può usare il microfono.', true],
  'external-fs': ['folder', 'Può leggere e scrivere file fuori dal vault.', true],
  'run-command': ['terminal', 'Può eseguire i comandi di Fub, compresi quelli che cambiano le tue note.', true],
  'call-service': ['plug', 'Può chiamare i servizi che gli altri componenti offrono.', false],
  'read-session': ['eye', 'Può sapere quale nota stai guardando, e in che modalità.', false],
  'read-drafts': ['compose', 'Può leggere ciò che stai scrivendo e non hai ancora salvato.', true],
  notifications: ['bell', 'Può mostrare notifiche del sistema, anche quando Fub non è in primo piano.', false],
  'write-settings': ['settings', 'Può cambiare le impostazioni che si sono dichiarate scrivibili da un programma.', false],
  'read-selection': ['text', 'Può leggere il testo che selezioni, mentre lo selezioni.', false],
};
const DLG_TRUST = { core: 'Parte di Fub', verified: 'Verificato', community: 'Della comunità', development: 'In sviluppo' };
const DLG_COMPS = {
  meteo: { trust: 'community', ver: 'v0.3.1', by: 'Elia Conti', perms: [['network', 'solo verso: api.open-meteo.com'], ['write-vault'], ['read-session']] },
  live: { trust: 'core', ver: 'v1.4', by: 'Fub', perms: [['network', 'verso qualunque indirizzo'], ['read-session'], ['read-drafts']] },
};
function dlgConsent(id, onGrant) {
  const c = SET_COMPS.find((x) => x.id === id), k = DLG_COMPS[id] || { trust: 'community', ver: '', by: '', perms: [] };
  const delicate = k.perms.some(([p]) => DLG_PERMS[p] && DLG_PERMS[p][2]);
  dlgOpen({ kind: 'consent', ask: true, title: 'Concedere i permessi', focus: delicate ? '[data-dlg="cancel"]' : '[data-dlg="ok"]', build: (d) => {
    const rows = k.perms.map(([p, det]) => { const [ico, t, del] = DLG_PERMS[p] || ['help', 'Questa versione di Fub non conosce questo permesso: non concede niente, e non c\'è niente da negare.', false]; return `<li class="dlg-perm${del ? ' is-delicate' : ''}">${ic(ico, 16)}<span>${esc(t)}${det ? `<small>${esc(det)}</small>` : ''}</span>${del ? '<em>Delicato</em>' : ''}</li>`; }).join('');
    d.box.insertAdjacentHTML('beforeend', `<form class="palette-form" novalidate>
      <div class="dlg-who"><i>${ic(c.ico, 18)}</i><span><b>${esc(c.t)}</b><small><span class="dlg-trust is-${k.trust}">${esc(DLG_TRUST[k.trust])}</span>${esc([k.ver, k.by].filter(Boolean).join(' · '))}</small></span></div>
      ${rows ? `<div class="dlg-field"><p class="palette-label" id="dlg-perms-${DLG.n}">${esc(c.t)} potrà:</p><ul class="dlg-perms" aria-labelledby="dlg-perms-${DLG.n}">${rows}</ul></div>` : '<p class="palette-desc">Non chiede nessun permesso.</p>'}
      <p class="palette-help">I permessi si possono togliere uno per uno anche dopo, qui nelle impostazioni del componente.</p>
      ${dlgActs('Concedi')}
    </form>`);
    dlgBind(d, () => { dlgClose(false, 'ok'); onGrant(); toast(`Permessi concessi a «${esc(c.t)}».`); });
  } });
}

/* ——— per le scene ——— */
function dlgApi() {
  return {
    open: (k, ...a) => ({ import: dlgImport, export: dlgExport, copy: dlgCopy, restore: dlgRestore, rename: dlgRename, consent: dlgConsent, result: dlgExportResult })[k](...a),
    cur: () => DLG.cur,
    close: () => dlgClose(true),
    fast: (x = true) => { DLG.fast = x; },
    ow: (kind, name = 'Le barche.jpg') => owMenu(null, { name }, kind),
    result: (fmt = 'markdown.single') => { const set = dlgExportSet(''); dlgExportResult({ target: `~/Documenti/Export di Fub ${DLG_STAMP}`, fmt, files: 1, notes: dlgExportNotes(fmt, { frontmatter: true, attachments: true }, set) }); },
  };
}
