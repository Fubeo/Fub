/* ——— v24: l'arrivo da Obsidian ———
   Quando il vault ha una cartella `.obsidian/`, Fub la legge (plugin attivi e loro impostazioni) e lo dice una volta,
   con una pagina che è un resoconto, non un file del vault: che cosa di ogni plugin funziona in Fub, in che modo, che
   cosa è diverso, quali impostazioni ha preso, che cosa non ha capito. Qui vive anche l'ascoltatore dei clic comune
   alle pagine scritte con Obsidian (spunte, callout, link mancanti, modelli). */

function obWarn(msg, id) {
  if (OBS.warn.some((w) => w.msg === msg && w.id === id)) return;
  OBS.warn.push({ msg, id: id || null });
  if (OBS.booted) ntLog(`${ic('owl', 14)}${esc(msg)}`, [{ t: 'Mostra', nav: true, run: () => show('obs-arrivo') }]);
}
/* che cosa fa Fub di ogni plugin: «ok» funziona, «fub» lo fa Fub con le sue funzioni, «part» in parte, «no» non ancora */
const OB_PLUG = {
  'dataview': { n: 'Dataview', s: 'ok', try: 'ob-letture', d: 'Le interrogazioni <code>dataview</code> (TABLE, LIST, TASK con FROM, WHERE, SORT, GROUP BY, FLATTEN, LIMIT), le funzioni, i campi <code>chiave:: valore</code> e le espressioni <code>= …</code> nel testo. I risultati si vedono con le Basi di Fub: TABLE è la Tabella, LIST l\'Elenco, CALENDAR il Calendario, TASK i Compiti. I blocchi DataviewJS e le espressioni <code>$= …</code> girano nella scatola degli script, se il vault lo permette (Impostazioni › Script).', diff: ['DataviewJS parte solo quando lo accendi per questo vault: fino ad allora il blocco mostra il suo codice.', 'In DataviewJS <code>dv.paragraph</code> e <code>dv.el</code> disegnano il Markdown di una riga (grassetti, link, tag); un elenco o una tabella scritti in Markdown dentro una stringa no: si fanno con <code>dv.list</code> e <code>dv.table</code>.', 'Ordinare e cercare dalla barra valgono solo per la vista: la query nel file non cambia.', 'Dalle celle si cambiano solo le proprietà semplici del frontmatter.', 'Di serie le date si scrivono in italiano; un\'opzione usa il formato di Obsidian.'] },
  'obsidian-tasks-plugin': { n: 'Tasks', s: 'ok', try: 'ob-settimana', d: 'Spunta con la data di fine, ricorrenze, priorità, date di inizio, programmata e scadenza, le interrogazioni <code>tasks</code>. I compiti con una scadenza entrano nell\'agenda di Fub, e spuntarli lì riscrive la riga.', diff: ['I filtri scritti in JavaScript (<code>filter by function</code>) restano nel file e non filtrano.', 'Le spunte nelle tabelle di Dataview seguono le regole di Tasks.'] },
  'templater-obsidian': { n: 'Templater', s: 'ok', try: 'ob-m-libro', d: 'I modelli con <code>&lt;% %&gt;</code>: date, file, domande e scelte (nelle finestre di Fub), i modelli per cartella e quello della nota del giorno. Il codice semplice Fub lo legge da sé; quello che ha bisogno di JavaScript (<code>&lt;%* %&gt;</code> con cicli, <code>tp.user</code>, <code>tp.web</code>, <code>app</code>) gira nella scatola degli script, se il vault lo permette.', diff: ['Gli script spenti (il punto di partenza): il codice che Fub non sa leggere da sé resta nella nota con un avviso.', '<code>tp.web</code> chiede il gradino «Vault e internet»; le coppie di comandi di sistema e <code>require(\'child_process\')</code> chiedono «Tutto il computer».', 'Esc annulla la nota nuova; Templater lascerebbe il campo vuoto (c\'è l\'opzione).', 'Anche nei modelli di Templater Fub sostituisce <code>{{date}}</code> e <code>{{title}}</code>.'] },
  'obsidian-kanban': { n: 'Kanban', s: 'ok', try: 'ob-bacheca', d: 'La bacheca a colonne: trascini le carte (anche da tastiera), le archivi, le date <code>@{…}</code> diventano scadenze, la corsia «Completato» spunta le carte che ci arrivano. Il file resta quello di Kanban, byte per byte.', diff: ['Le tre viste di Kanban sono la Bacheca, la Tabella e l\'Elenco delle Basi di Fub; la vista scelta si scrive nel file come fa Kanban.', 'Le impostazioni della bacheca si leggono e si rispettano, ma si cambiano in Obsidian.'] },
  'obsidian-excalidraw-plugin': { n: 'Excalidraw', s: 'ok', try: 'ob-percorso', d: 'Il disegno si apre in una superficie sua, coi pezzi di Fub (l\'astuccio, Livelli, Design, Cronologia) e gli strumenti, gli stili e i tasti di Excalidraw: forme, frecce che si agganciano, testi, tratto a mano, gruppi, lucchetto. Si disegna anche dentro la nota («Disegna qui»), e «Disegno a mano» crea un disegno nuovo incorporato, col nome e nella cartella che userebbe il plugin. Il file è riscritto compresso, come lo scrive il plugin, e cambia solo ciò che tocchi.', diff: ['Le immagini, le formule e le pagine incorporate nel disegno compaiono come segnaposto: restano nel file intatte.', 'Gli script di Excalidraw Automate non partono mai: Fub non esegue codice preso dal vault.', 'Il tratto a mano somiglia a quello del plugin ma non è identico: Fub lo disegna da sé.'] },
  'calendar': { n: 'Calendar', s: 'fub', d: 'Il calendario di Fub usa le stesse note del giorno: stessa cartella, stesso nome, stesso modello.' },
  'obsidian-admonition': { n: 'Admonition', s: 'ok', d: 'I riquadri <code>ad-…</code> diventano i callout di Fub, con titolo e chiusura.' },
  'omnisearch': { n: 'Omnisearch', s: 'fub', d: 'Fub cerca già nel testo delle note, nei testi dei disegni e nelle proprietà: non serve un plugin.' },
  'nldates-obsidian': { n: 'Natural Language Dates', s: 'part', d: 'I link alle date che ha già scritto (<code>[[2026-11-23]]</code>) portano alle note del giorno. Le date scritte a parole mentre scrivi non ci sono ancora.' },
  'table-editor-obsidian': { n: 'Advanced Tables', s: 'fub', d: 'Le tabelle Markdown si modificano nell\'editor di Fub, cella per cella.' },
  'obsidian-icon-folder': { n: 'Iconize', s: 'no', d: 'Le icone che hai scelto per le cartelle non si leggono ancora: Fub usa le sue.' },
};
const OB_S = { ok: ['Funziona', 'ob-s-ok', 'check'], fub: ['Lo fa Fub', 'ob-s-fub', 'owl'], part: ['In parte', 'ob-s-part', 'layers'], no: ['Non ancora', 'ob-s-no', 'clock'] };

/* i numeri del vault, letti dall'indice */
function obCounts() {
  const ids = obNoteIds(), c = { notes: 0, tpl: 0, dv: 0, dvjs: 0, inl: 0, tasks: 0, tq: 0, boards: 0, draws: 0 };
  for (const id of ids) {
    const x = obIndex(id); if (obIsTpl(id)) { c.tpl++; continue; }
    c.notes++; c.tasks += x.tasks.length;
    if (x.data['kanban-plugin']) c.boards++;
    if (x.data['excalidraw-plugin']) c.draws++;
    c.dv += (N[id].md.match(/^```dataview\s*$/gm) || []).length; c.dvjs += (N[id].md.match(/^```dataviewjs\s*$/gm) || []).length;
    c.tq += (N[id].md.match(/^```tasks\s*$/gm) || []).length; c.inl += (N[id].md.match(/`= [^`]+`/g) || []).length;
  }
  return c;
}
const obNum = (n, one, many) => `${n} ${n === 1 ? one : many}`;
function obPlugCount(k, c) {
  return { 'dataview': [obNum(c.dv, 'interrogazione', 'interrogazioni'), c.inl && obNum(c.inl, 'espressione nel testo', 'espressioni nel testo'), c.dvjs && `${c.dvjs} DataviewJS`], 'obsidian-tasks-plugin': [obNum(c.tasks, 'compito', 'compiti'), c.tq && obNum(c.tq, 'interrogazione', 'interrogazioni')], 'templater-obsidian': [obNum(c.tpl, 'modello', 'modelli')], 'obsidian-kanban': [obNum(c.boards, 'bacheca', 'bacheche')], 'obsidian-excalidraw-plugin': [obNum(c.draws, 'disegno', 'disegni')] }[k]?.filter(Boolean).join(' · ') || '';
}
function obArrivoPage() {
  const c = obCounts(), cfg = OBS.cfg, dn = cfg['daily-notes'], tp = cfg['templater-obsidian'], tk = cfg['obsidian-tasks-plugin'], dv = cfg.dataview, kb = cfg['obsidian-kanban'], ex = cfg['obsidian-excalidraw-plugin'];
  const rows = OBS.plugins.map((k) => {
    const p = OB_PLUG[k] || { n: k, s: 'no', d: 'Fub non conosce questo plugin: i suoi file restano com\'erano.' }, [sl, scls, sic] = OB_S[p.s], cnt = obPlugCount(k, c);
    return `<li class="ob-pl">
      <div class="ob-pl-h"><span class="ob-pl-n">${esc(p.n)}</span><span class="ob-st ${scls}">${ic(sic, 12)}${sl}</span>${cnt ? `<span class="ob-pl-c">${cnt}</span>` : ''}${p.try ? `<a class="lnk ob-pl-try" data-go="${p.try}">Prova: ${esc(N[p.try].t)}</a>` : ''}</div>
      <p class="ob-pl-d">${p.d}</p>
      ${p.diff ? `<details class="ob-pl-diff"><summary>${obNum(p.diff.length, 'differenza', 'differenze')} da Obsidian</summary><ul>${p.diff.map((d) => `<li>${d}</li>`).join('')}</ul></details>` : ''}
    </li>`;
  }).join('');
  const kv = (k, v) => `<div class="ob-kv"><dt>${k}</dt><dd>${v}</dd></div>`, code = (s) => `<code>${esc(s)}</code>`;
  const read = `<dl class="ob-kvs">
    ${kv('Note del giorno', `cartella ${code(dn.folder + '/')}, nome ${code(dn.format)}, modello «${esc(dn.template.split('/').pop())}»`)}
    ${kv('Modelli', `cartella ${code(cfg.templates.folder + '/')}; Templater li applica anche ${tp.trigger_on_file_creation ? 'alle note nuove' : 'solo a mano'}`)}
    ${tp.enable_folder_templates ? kv('Modelli per cartella', tp.folder_templates.map((f) => `${code(f.folder + '/')} → «${esc(f.template.split('/').pop().replace(/\.md$/, ''))}»`).join(', ')) : ''}
    ${kv('Tasks', `data di fine ${tk.setDoneDate !== false ? 'sì' : 'no'}, ricorrenza ${tk.recurrenceOnNextLine ? 'sulla riga dopo' : 'sulla riga prima'}`)}
    ${kv('Dataview', `valore vuoto ${code(dv.renderNullAs.replace(/\\\\/g, '\\'))}, date ${code(dv.defaultDateFormat)}, colonna ${code(dv.tableIdColumnName)}`)}
    ${kv('Kanban', `date con ${code(kb['date-trigger'] + '{' + kb['date-format'] + '}')}, colonne larghe ${kb['lane-width']} px`)}
    ${kv('Excalidraw', `cartella ${code(ex.folder + '/')}, file ${ex.compress ? 'compressi' : 'in chiaro'}`)}
  </dl>`;
  const warns = OBS.warn.length ? `<ul class="ob-warns">${OBS.warn.map((w) => `<li>${ic('warn', 14)}<span>${esc(w.msg)}</span>${w.id && N[w.id] ? ` <a class="lnk" data-go="${w.id}">${esc(N[w.id].t)}</a>` : ''}</li>`).join('')}</ul>` : `<p class="ob-quiet">${ic('check', 14)}Niente da segnalare: Fub ha capito tutto quello che ha letto.</p>`;
  const wrote = [...OBS.wrote].filter((id) => N[id]);
  const lead = `<div class="ob-arr-lead"><p>Questo vault viene da <b>Obsidian</b>. Fub ha letto la cartella <code>.obsidian/</code>: ${obNum(OBS.plugins.length, 'plugin attivo', 'plugin attivi')}, ${obNum(c.notes, 'nota', 'note')} che li usano, ${obNum(c.tpl, 'modello', 'modelli')}.</p><p>I file restano quelli di Obsidian. Quando Fub ne cambia uno, lo riscrive nel formato del plugin: se torni a Obsidian, ritrovi tutto.</p><div class="ob-arr-acts"><button type="button" class="ob-pri-btn" data-ob-settings>${ic('settings', 14)}Le scelte «Da Obsidian»</button></div></div>`;
  const blocks = `<div class="blk ob-arr-sec" data-t="h2"><h2 class="ob-h2">I plugin che usavi</h2><ul class="ob-pls">${rows}</ul></div>
    <div class="blk ob-arr-sec" data-t="h2"><h2 class="ob-h2">Le impostazioni prese da Obsidian</h2>${read}</div>
    <div class="blk ob-arr-sec" data-t="h2"><h2 class="ob-h2">Che cosa Fub non ha capito <small>${OBS.warn.length || ''}</small></h2>${warns}</div>
    <div class="blk ob-arr-sec" data-t="h2"><h2 class="ob-h2">File riscritti da Fub <small>${wrote.length || ''}</small></h2>${wrote.length ? `<ul class="ob-wrote">${wrote.map((id) => `<li><a class="lnk" data-go="${id}">${esc(N[id].file || N[id].t + '.md')}</a></li>`).join('')}</ul>` : `<p class="ob-quiet">Ancora nessuno: finché non cambi niente, i file restano identici.</p>`}</div>`;
  const n = N['obs-arrivo'];
  return `<article class="page ob-page ob-arr" data-ob="obs-arrivo"><div class="phead" style="padding-top:52px"><button type="button" class="picon" style="margin-top:0" tabindex="-1" aria-hidden="true">${n.e}</button><div class="ptools"></div><div class="ptitle">${esc(n.t)}</div><div class="facts"><span class="ob-fact is-static">${ic('owl', 14)}Resoconto di Fub, non è un file del vault</span></div></div>${lead}<div class="blocks">${blocks}</div></article>`;
}
function obOpenSettings() { show('impostazioni'); requestAnimationFrame(() => { setGo('componenti'); SET.comp = 'obsidian'; setDrawBody(); }); }

/* ——— i clic comuni alle pagine di Obsidian ——— */
const obKey = (s) => { const i = s.lastIndexOf(':'); return [s.slice(0, i), +s.slice(i + 1)]; };
document.addEventListener('click', (e) => {
  const t = e.target; let el;
  if ((el = t.closest('[data-ob-tk]')) && !el.disabled) { const [id, line] = obKey(el.dataset.obTk); tkToggle(id, line); return; }
  if ((el = t.closest('[data-ob-tkedit]'))) { const [id, line] = obKey(el.dataset.obTkedit); tkEdit(id, line); return; }
  if ((el = t.closest('[data-ob-fold]'))) { const open = el.getAttribute('aria-expanded') !== 'true', b = el.closest('.callout').querySelector('.ob-co-b'); el.setAttribute('aria-expanded', open); if (b) b.hidden = !open; return; }
  if ((el = t.closest('[data-ob-arrivo]'))) { show('obs-arrivo'); return; }
  if ((el = t.closest('[data-ob-src]'))) { const p = PANES.find((x) => x.kind === 'static' && x.active === el.dataset.obSrc); if (p) setMode(p, 'sorgente'); return; }
  if ((el = t.closest('[data-ob-settings]'))) { obOpenSettings(); return; }
  if ((el = t.closest('[data-ob-new]'))) { e.preventDefault(); newNote(el.dataset.obNew, {}); return; }
  if ((el = t.closest('[data-ob-tpl]'))) {
    const tpl = el.dataset.obTpl, tp = OBS.cfg['templater-obsidian'], ft = (tp.folder_templates || []).find((f) => obResolve(f.template.replace(/\.md$/, '')) === tpl);
    obNewFromTemplate(tpl, { path: ft ? ft.folder.split('/') : [] }); return;
  }
  /* il rimando di un compito: menus.js apre la nota, qui si va alla riga */
  if ((el = t.closest('[data-ob-line-go]'))) { const id = el.dataset.go, line = +el.dataset.obLineGo; requestAnimationFrame(() => requestAnimationFrame(() => obFlashLine(id, line))); }
});
document.addEventListener('keydown', (e) => {
  const g = e.target.closest && e.target.closest('[data-ob-new][role="button"]');
  if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); g.click(); }
});

/* ——— all'avvio: l'indice, l'agenda, e una volta l'avviso ——— */
function obBoot() {
  for (const id of obNoteIds()) obIndex(id);
  obSyncTodo();
  OBS.orig = Object.fromEntries(obNoteIds().map((id) => [id, N[id].md]));   /* il file com'era all'arrivo: la prima versione della Cronologia */
  OBS.booted = true;
  /* le scelte che cambiano il disegno ridisegnano le pagine aperte (il file non cambia) */
  for (const k of ['ob.exstyle', 'ob.dvdate', 'ob.kblang']) SET_FX[k] = () => obRefresh();
  const hintFx = SET_FX['editor.hints']; SET_FX['editor.hints'] = (v, el) => { if (hintFx) hintFx(v, el); obRefresh(); };
  ntLog(`${ic('owl', 14)}Vault di Obsidian: Fub ha letto ${obNum(OBS.plugins.length, 'plugin', 'plugin')} e le loro impostazioni.`, [{ t: 'Mostra', nav: true, run: () => show('obs-arrivo') }]);
}
