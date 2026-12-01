/* ——— lo spazio comandi (Ctrl O) ———
   È quello del piano dell'editor (E9), con le sue stesse classi e quindi i suoi stessi stili: sei ambiti
   come tessere, righe a una linea con a destra ciò che serve, l'anteprima che cambia con la specie. Qui
   vive a livello di finestra, così vale su ogni foglio, e lavora sul vault della cornice: «Apri a lato»
   divide davvero il foglio. I tasti stanno in fondo allo spazio stesso, e cambiano con la riga.
   Cerca anche fra le impostazioni (proposta del simulatore): con un testo, fra i risultati di «Tutto»; con la virgola,
   solo loro, e senza testo le pagine. Invio apre la voce nelle Impostazioni; su un interruttore, Ctrl Invio lo cambia da qui. */
let palOpen = false, palHost = null, palBack = null;
const kNorm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const kMark = (text, s) => { const i = s ? kNorm(text).indexOf(kNorm(s)) : -1; return i < 0 ? esc(text) : `${esc(text.slice(0, i))}<b class="sl-m">${esc(text.slice(i, i + s.length))}</b>${esc(text.slice(i + s.length))}`; };
const PAL_SC = [['', 'Tutto', 'search', 1], ['>', 'Comandi'], [',', 'Impostazioni'], ['#', 'Etichette'], ['@', 'Persone e giorni'], ['/', 'Blocchi'], ['|', 'Workspace'], ['?', 'Aiuto', '', 1]];   /* 1: solo la tessera, col nome nel suggerimento (con i workspace le otto non stavano in 740 px) */
const palCmds = () => [
  ['pen', 'Nuova nota', '', () => newNote(), 'Una nota semplice, subito aperta.', 'Note › il «+» in cima all\'albero'],
  ['type', 'Nuova nota di tipo…', '', () => { if (app.dataset.sidebar !== 'open' || S.panel !== 'note') setPanel('note', true); const b = $('[data-act="new-typed"]'); if (b) openMenu(b, typedMenu, { keyboard: true, label: 'Nuova nota di tipo' }); }, 'Crea una nota del tipo che scegli: le sue proprietà, il suo modello, la sua cartella.', 'Note › nuova nota'],
  ['template', 'Nuova nota da modello…', '', () => { if (app.dataset.sidebar !== 'open' || S.panel !== 'note') setPanel('note', true); const b = $('[data-act="new-typed"]'); if (b) openMenu(b, tplMenu, { keyboard: true, label: 'Nuova nota da modello' }); }, 'Come «Create new note from template» di Templater: le domande del modello, poi la nota.', 'Note › nuova nota di tipo'],
  ['calendar', 'Nota di oggi', '', () => newDaily(TODAY), 'La nota del giorno, col modello e il nome delle impostazioni di Obsidian se il vault li ha.', 'il calendario'],
  ['owl', 'Arrivo da Obsidian', '', () => show('obs-arrivo'), 'Che cosa Fub ha letto del vault di Obsidian: i plugin, le loro impostazioni, ciò che non ha capito, i file che ha riscritto.', 'la campanella, all\'apertura del vault'],
  ['layers', 'Nuovo disegno', '', () => svgNew(), 'Un file SVG vuoto con un livello, subito aperto in modifica.', 'il menu di Fub, e quello di una cartella nell\'albero'],
  ['layers', 'Disegno a mano', '', () => exNewInNote(FOCUS && FOCUS.active), 'Un disegno di Excalidraw nella cartella degli allegati, col nome della nota: lo incorpora in fondo alla nota e lo apre accanto, già in modifica.', 'il menu di Fub, e «/» nei Blocchi'],
  ['mic', 'Registra audio', 'Ctrl Alt R', () => avRecToggle(), 'Registra dal microfono; il file va nella cartella degli allegati e il collegamento nella nota a fuoco.', 'il menu del pannello, Ctrl Alt R'],
  ['file', 'File aperti…', 'Ctrl Tab', () => openSwitcher({}), 'L\'elenco dei file aperti, dal più recente: per passare da uno all\'altro, chiuderli, metterli in un pannello nuovo.', 'il nome del file, in cima al pannello'],
  ['panel-r', 'Dividi a destra', 'Ctrl \\', () => splitFrom(FOCUS, 'right'), 'Un pannello in più accanto a questo: fino a quattro.', 'l\'intestazione del pannello'],
  ['panel-r', 'Dividi in basso', '', () => splitFrom(FOCUS, 'bottom'), 'Un pannello in più sotto questo: fino a quattro.', 'l\'intestazione del pannello, con Maiusc'],
  ...(PANES.length > 1 ? [['x', 'Chiudi il pannello', '', () => closePane(FOCUS), 'Il pannello se ne va; il file resta fra quelli aperti.', 'la «×» del pannello'], ['panel-r', 'Pannelli: parti uguali', '', () => equalize(), 'Rimette i pannelli alla stessa misura.', 'doppio clic su un divisore']] : []),
  FOCUS && FOCUS.link ? ['link', 'Scollega il riquadro', '', () => lkLink(FOCUS, false), 'Rende indipendente la navigazione di questo riquadro.', 'il menu del pannello, la catena nell\'intestazione']
    : ['link', 'Collega il riquadro', '', () => lkLink(FOCUS, true), 'Collega la navigazione di questo riquadro agli altri riquadri collegati.', 'il menu del pannello'],
  ['read', 'Affianca la Lettura', '', () => lkBeside(FOCUS), 'Apre la Lettura della nota in un riquadro accanto, collegato a questo: i due scorrono insieme e seguono le stesse aperture.', 'il menu del pannello'],
  ['grid', 'Salva il workspace', '', (pal) => pal.name('save'), 'Salva la disposizione attuale con un nome.', 'il lanciatore, con «|»', { html: ic('box-add'), ti: ic('box-add', 22), stay: true }],
  ['grid', 'Carica un workspace', '', (pal) => pal.scope('|'), 'Sceglie una disposizione salvata da ripristinare.', 'il lanciatore, con «|»', { html: ic('grid'), ti: ic('grid', 22), stay: true }],
  ...(wsFind(WS_CUR) ? [['grid', 'Aggiorna il workspace', '', () => wsUpdate(wsFind(WS_CUR)), 'Sostituisce la disposizione salvata del workspace corrente.', 'il lanciatore, con «|» e Tab', { html: ic('restore'), ti: ic('restore', 22) }],
    ['grid', 'Rinomina il workspace', '', (pal) => pal.name('rename', wsFind(WS_CUR)), 'Cambia il nome del workspace corrente.', 'il lanciatore, con «|» e F2', { html: ic('pencil'), ti: ic('pencil', 22), stay: true }],
    ['grid', 'Elimina il workspace', '', (pal) => pal.ask(wsFind(WS_CUR)), 'Rimuove la disposizione salvata, non i documenti.', 'il lanciatore, con «|» e Tab', { html: ic('trash'), ti: ic('trash', 22), stay: true }]] : []),
  ['target', 'Concentrazione', '', () => edFocus(true), 'Cassetti, intestazioni e barra si ritirano: resta il testo.', '«…» del foglio'],
  ['owl', 'Passa a Lettura', 'Ctrl E', () => setMode(FOCUS, 'lettura'), 'La nota com\'è, senza cursore.', 'la modalità, in alto a destra del pannello'],
  ['code', 'Passa a Sorgente', '', () => setMode(FOCUS, 'sorgente'), 'Il file com\'è sul disco.', 'la modalità, in alto a destra del pannello'],
  ['pen', 'Passa a Scrittura', '', () => setMode(FOCUS, 'scrittura'), 'Si scrive sulla pagina, coi blocchi.', 'la modalità, in alto a destra del pannello'],
  ['blocks', 'Blocchi: maniglie e selezione', '', () => edPref('Blocchi: maniglie e selezione'), 'Accende o spegne maniglie e selezione dei blocchi.', 'Impostazioni › Editor'],
  ['comment', 'Commenta la selezione', 'Ctrl Alt M', () => edKey({ key: 'm', ctrlKey: true, altKey: true }), 'Un commento sul testo scelto, scritto nel file in CriticMarkup.', 'la mini-barra, il tasto destro'],
  ['task', 'Apri i compiti', '', () => openSection('compiti'), 'I compiti aperti, per scadenza.', 'Barra destra › Compiti'],
  ['clock', 'Promemoria passati…', '', () => rmStartup(), 'I promemoria la cui ora è passata e il compito non è fatto: segnali, rimandali o apri la nota.', 'all\'apertura del vault, e Barra destra › Compiti'],
  ['history', 'Cronologia delle versioni', '', () => openSection('cronologia'), 'Le versioni della nota, ad albero: da guardare, confrontare e ripristinare.', 'Margine › Cronologia'],
  ['open', 'Esporta in PDF…', '', () => edPdf(), 'Le pagine come usciranno, con tema, colori e pagina regolati dal vivo.', '«…» del foglio'],
  ['eye', 'Presenta come slide', 'F5', () => prOpen(), 'La nota a tutta finestra, una slide alla volta: le divide alle righe --- o ai titoli; le note del relatore dopo «note:».', 'il menu del riquadro'],
  ['eye', 'Presenta da questa slide', 'Maiusc F5', () => prOpen({ from: 'here' }), 'Come «Presenta come slide», ma parte dalla slide dove sei arrivato nella nota.', 'il menu del riquadro'],
  ['globe', 'Apri una pagina web…', '', () => webAsk(), 'Un indirizzo https nel visore isolato, accanto alla nota.', 'un link https di una nota (Alt+clic)'],
  ['window', 'Prova sul telefono', '', () => mbMode(!MB.on), 'Apre o chiude la vista telefono (390×780) con fogli dal basso, azioni in arrivo, spazio sul telefono e avvio.', 'barra in alto › Controlli › Telefono'],
  ['expand', 'Schermo intero del simulatore', 'Alt Maiusc F', () => palcoFs(!PALCO.fs), 'Porta il simulatore a tutto schermo, senza barra esterna né bordi.', 'barra in alto › Schermo intero'],
  ['book', 'Note e scelte del simulatore', '', () => palcoTab(PALCO.tab === 'note' ? 'sim' : 'note'), 'Apre o chiude la scheda con tutte le note, le scelte di progetto e i limiti del simulatore.', 'barra in alto › Note e scelte'],
  ['layers', 'Astuccio: riquadri o compatto', '', () => { podStyleSet(PODS.style === 'pods' ? 'compact' : 'pods'); toast(`Astuccio in modalità <b>${PODS.style === 'pods' ? 'Riquadri' : 'Compatto'}</b>.`); }, 'Cambia lo stile dell\'astuccio di disegno fra riquadri che esplodono e fila compatta di sole icone.', 'maniglia dell\'astuccio'],
  ['pin', 'Disegno: mostra o nascondi barra preferiti', '', () => { svbSetFavOn(!SVB.favOn); toast(SVB.favOn ? 'Barra preferiti <b>visibile</b>.' : 'Barra preferiti <b>nascosta</b>.'); }, 'Accende o spegne la barra personalizzabile degli strumenti preferiti nell\'editor SVG.', 'barra in alto del disegno'],
  ['settings', 'Disegno: personalizza barra preferiti', '', () => { const v = FOCUS && FOCUS.svg; if (v) { if (!SVB.favOn) svbSetFavOn(true); svbOpenCust(v, v._favAdd || v._svbFavBtn); } else toast('Apri prima un disegno SVG.'); }, 'Sceglie quali strumenti e comandi fissare nella barra rapida del disegno e dove posizionarla.', 'tasto «+» della barra preferiti'],
  ['link', 'Copia il link alla nota', '', () => toast(`Copiato: <b>[[${esc(N[act()].t)}]]</b>`), 'Mette negli appunti il link alla nota aperta.', '«…» del foglio'],
  ['search', 'Cerca nel vault', 'Ctrl Maiusc F', () => setPanel('cerca', true), 'La ricerca in tutte le note, con gli operatori.', 'il binario'],
  ['graph', 'Apri il grafo', '', () => show('grafo'), 'Le note e i loro collegamenti.', 'il binario'],
  ['route', 'Grafo: strada verso…', '', () => pathAsk(null, true), 'La strada più corta fra la nota aperta e un\'altra, accesa nel grafo.', 'la scheda Grafo della barra destra, e Maiusc clic su un nodo'],
  ['sliders', 'Impostazioni', '', () => show('impostazioni'), 'Aspetto, scrittura, vault e app: tutte le impostazioni, con la ricerca. Per cercarne una da qui: la virgola.', 'in fondo al binario'],
  ['file', setGet('chrome.tabs') === 'tabs' ? 'Pillole dei file: solo al clic sul numero' : 'Pillole dei file: sempre in vista', '', () => setPut('chrome.tabs', setGet('chrome.tabs') === 'tabs' ? 'head' : 'tabs'), 'Le pillole dei file aperti nel pannello, accanto al numero nell\'intestazione.', 'Impostazioni › Finestra e pannelli'],
  ['moon', 'Cambia luce', '', () => light(null, $('[data-act="light"]')), 'Dal giorno alla notte, e ritorno.', 'in fondo al binario'],
  ['sidebar', 'Mostra o nascondi il vault', '', () => drawer('sidebar', app.dataset.sidebar !== 'open'), 'Il cassetto di sinistra.', 'il binario'],
  ['panel-r', 'Mostra o nascondi la barra destra', '', () => drawer('inspector', app.dataset.inspector !== 'open'), 'Il cassetto di destra, con le sezioni della nota.', 'in alto a destra'],
  ['keyboard', 'Suggerimenti di tasti sotto il foglio', '', () => { win.dataset.hints = hintsOn() ? 'off' : 'on'; }, 'Una riga che cambia col contesto. Spenta di serie.', 'Impostazioni › Editor'],
  ['import', 'Importa note…', '', () => dlgImport(), 'Da un archivio di Notion, un export di Evernote, un CSV, o da Notion e Airtable col token.', 'Menu del vault'],
  ['export', 'Esporta il vault…', '', () => dlgExport(), 'In Markdown o in CSV, in una cartella nuova fuori dal vault.', 'Menu del vault'],
  ['archive', 'Copia completa del vault…', '', () => dlgCopy(), 'Ogni voce del vault in una cartella nuova: per tenerla da parte o portarla altrove.', 'Menu del vault'],
  ['history', 'Ripristina da una copia completa…', '', () => dlgRestore(), 'Il vault torna com\'era nella copia; quello di adesso si salva prima.', 'Menu del vault'],
  ['pencil', 'Rinomina il vault…', '', () => dlgRename(), 'Il nome che si vede nel chip e nella finestra di benvenuto. La cartella non cambia.', 'Menu del vault'],
];
/* una voce delle impostazioni come riga: a destra la pagina in cui sta; l'anteprima dice che cosa fa e com'è ora */
const palSay = (it) => { const v = setGet(it.k); return it.kind === 'tog' ? (v ? 'acceso' : 'spento') : it.opts ? ((it.opts.find((o) => o[0] === v) || [])[1] || '') : it.kind === 'range' ? setFmt(it, v) : it.kind === 'hue' ? ((SET_HUES.find((h) => h[0] === v) || [])[1] || `${v}°`) : it.kind === 'list' ? `${v.length} ${v.length === 1 ? 'voce' : 'voci'}` : it.kind === 'key' ? (kbTip(it.cmd) || 'nessuna') : it.kind === 'text' ? String(v || '') : ''; };
const palSetRow = (it) => ({ kind: it.kind === 'tog' ? 'settog' : 'set', html: ic(SET_PAGES[it.page].ico), l: it.t, r: SET_PAGES[it.page].t, it, run: () => { show('impostazioni'); requestAnimationFrame(() => setJump(it.k)); } });
const palSetPages = () => SET_GROUPS.flatMap(([, ids]) => ids).filter((id) => SET_PAGES[id]);
const palPageRow = (id) => ({ kind: 'setpage', html: ic(SET_PAGES[id].ico), l: SET_PAGES[id].t, r: 'pagina', page: id, run: () => { show('impostazioni'); requestAnimationFrame(() => setGo(id)); } });
function palToggle(it) { const was = setGet(it.k); setPut(it.k, !was); toast(`<b>${esc(it.t)}</b>: ${was ? 'spento' : 'acceso'}.`, { action: 'Annulla', run: () => setPut(it.k, was), valid: () => setGet(it.k) === !was }); }
const KH = { set: '<kbd>↵</kbd> apre la voce nelle Impostazioni · <kbd>Esc</kbd> chiude', settog: '<kbd>↵</kbd> apre la voce nelle Impostazioni · <kbd>Ctrl ↵</kbd> la cambia da qui · <kbd>Esc</kbd> chiude', setpage: '<kbd>↵</kbd> apre la pagina · <kbd>Esc</kbd> chiude', note: '<kbd>↵</kbd> apre · <kbd>Ctrl ↵</kbd> a lato · <kbd>Alt ↵</kbd> sbircia · <kbd>Tab</kbd> le azioni · <kbd>Esc</kbd> chiude', person: '<kbd>↵</kbd> apre la sua nota · <kbd>Alt ↵</kbd> sbircia · <kbd>Tab</kbd> le azioni · <kbd>Esc</kbd> chiude', cmd: '<kbd>↵</kbd> esegue · <kbd>&gt;</kbd> solo i comandi · <kbd>Esc</kbd> chiude', head: '<kbd>↵</kbd> ci va · <kbd>Esc</kbd> chiude', block: '<kbd>↵</kbd> lo mette nella nota · <kbd>Esc</kbd> chiude', act: '<kbd>↵</kbd> esegue · <kbd>Tab</kbd> o <kbd>Esc</kbd> torna ai risultati', help: '<kbd>Esc</kbd> chiude', tag: '<kbd>↵</kbd> cerca le note · <kbd>Esc</kbd> chiude', day: '<kbd>↵</kbd> apre la giornaliera, o la crea · <kbd>Esc</kbd> chiude', none: '<kbd>Maiusc ↵</kbd> crea la nota · <kbd>Esc</kbd> chiude', pick: '<kbd>↵</kbd> cita in questa nota · <kbd>Maiusc ↵</kbd> in una nota nuova · <kbd>Esc</kbd> chiude', pickNone: '<kbd>Maiusc ↵</kbd> crea la nota e ci mette la citazione · <kbd>Esc</kbd> chiude' };
function closePalette(ran) {
  if (!palOpen) return; palOpen = false; const h = palHost; palHost = null; syncKeys();
  h.style.pointerEvents = 'none'; done(tween(h, [{ opacity: 1 }, { opacity: 0 }], 120, undefined, { fill: 'forwards' }), () => h.remove());
  if (!ran && palBack && palBack.isConnected) palBack.focus({ preventScroll: true });
}
function openPalette(prefix = '', o = {}) {
  const pick = o.pick || null;   /* «Cita in un'altra nota…»: solo note, e Invio cita lì */
  if (palOpen) return; closeMenu(); hideTip(); palOpen = true; syncKeys(); palBack = document.activeElement;
  const host = palHost = document.createElement('div'); host.className = 'win win-k';
  for (const k of ['light', 'density', 'motion']) host.dataset[k] = win.dataset[k];
  host.innerHTML = `<div class="veil"><div class="k" role="dialog" aria-modal="true" aria-label="Cerca o esegui"><div class="k-in">${use('search', 'i')}<input id="fk-q" autocomplete="off" spellcheck="false" placeholder="${pick ? pick.ph || 'In quale nota citare?' : 'Cerca note, titoli e impostazioni, o scrivi un comando'}" aria-label="${pick ? pick.al || 'In quale nota citare' : 'Cerca o esegui'}" aria-controls="fk-list"><button type="button" class="k-x" data-kx aria-label="Chiudi">Esc</button></div><div class="k-sc" role="tablist" aria-label="Dove cercare"${pick ? ' style="display:none"' : ''}>${PAL_SC.map(([p, l, i, bare]) => `<button type="button" role="tab" data-p="${esc(p)}"${bare ? ` class="fk-bare" aria-label="${l}" data-tip="${l}"` : ''}><span class="ti">${i ? use(i) : esc(p)}</span>${bare ? '' : l}</button>`).join('')}</div><div class="k-cols"><div class="k-list" id="fk-list" role="listbox" aria-label="Risultati"></div><aside class="k-prev" aria-live="polite"></aside></div><div class="k-foot" aria-hidden="true"></div></div></div>`;
  app.append(host); host.addEventListener('keydown', (e) => e.stopPropagation());
  const v = $('.veil', host), q = $('#fk-q', host), listEl = $('.k-list', host), prev = $('.k-prev', host), foot = $('.k-foot', host), CMDS = palCmds();
  let act_ = 0, list = [], actions = null, s = '', wsm = null;   /* wsm: azioni, conferma o nome di un workspace */
  const PH = q.placeholder, AL = q.getAttribute('aria-label');
  q.value = prefix;
  const cmd = ([i, l, k, run, d, w, o]) => ({ kind: 'cmd', i, l, r: k, mono: true, run, d, w, ...o });
  const noteRowK = (id) => ({ kind: 'note', emo: N[id].icon, i: N[id].kind ? 'type' : N[id].type === 'Persona' ? 'user' : N[id].date ? 'cal' : 'file', l: N[id].t, r: (N[id].path || []).join(' / ') || 'Vault', note: id });
  const groups = () => {
    if (wsm && wsm.k === 'name') { $$('.k-sc [data-p]', host).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.p === '|'))); s = ''; return [[wsm.how === 'save' ? 'Salva workspace' : `Rinomina «${wsm.w.name}»`, [wsNameRow(wsm, q.value)]]]; }
    const raw = q.value, p = !pick && /^[>#@/?,|]/.test(raw) ? raw[0] : ''; s = (p ? raw.slice(1) : raw).trim(); const has = (t) => !s || kNorm(t).includes(kNorm(s));
    $$('.k-sc [data-p]', host).forEach((b) => b.setAttribute('aria-selected', String(b.dataset.p === p)));
    if (pick) { const can = pick.can || citeCan, ns = s ? notes().filter((id) => can(id) && has(N[id].t + ' ' + (N[id].path || []).join(' '))) : pick.recent ? pick.recent() : citeRecent(); return [[s ? 'Note' : 'Recenti', ns.slice(0, s ? 8 : 6).map((id) => ({ ...noteRowK(id), kind: 'pick', ...(pick.row ? pick.row(id) : {}) }))]].filter(([, l]) => l.length); }
    if (wsm && wsm.k === 'acts') return [[`Azioni su «${wsm.w.name}»`, wsActRows(wsm.w)]];
    if (wsm && wsm.k === 'ask') return [['Elimina workspace', wsAskRows(wsm.w)]];
    if (p === '|') return wsGroups(s, has);
    if (actions) return [[`Azioni su «${actions.l}»`, [['expand', 'Apri qui', '↵', () => show(actions.note)], ['panel-r', 'Apri a lato', 'Ctrl ↵', () => openBeside(actions.note)], ['eye', 'Sbircia', 'Alt ↵', () => peek(actions.note)], ['pen', 'Rinomina', 'F2', () => { reveal(actions.note); rename(actions.note); }], ['move', 'Sposta in…', '', () => toast('Nel programma: scegli la cartella, e i link che la nominano la seguono.')], ['link', 'Copia il link', '', () => toast(`Copiato: <b>[[${esc(actions.l)}]]</b>`)], ['pin', S.pinned.includes(actions.note) ? 'Togli dalle appuntate' : 'Appunta', '', () => togglePin(actions.note)]].map(([i, l, k, run]) => ({ kind: 'act', i, l, r: k, mono: true, on: actions, run }))]];
    if (p === ',') { const pg = palSetPages().filter((id) => has(SET_PAGES[id].t)).map(palPageRow); return (s ? [['Voci', setFind(s).slice(0, 40).map(palSetRow)], ['Pagine', pg]] : [['Pagine delle impostazioni', pg]]).filter(([, l]) => l.length); }
    if (p === '>') return [['Comandi', CMDS.filter((c) => has(c[1])).map(cmd)]];
    if (p === '#') return [['Etichette', tagsAll().filter(([t]) => has(t)).map(([t, n]) => ({ kind: 'tag', i: 'hash', l: t, r: `${n} ${n === 1 ? 'nota' : 'note'}`, n, run: () => { S.sq = '#' + t; setPanel('cerca', true); } }))]];
    if (p === '@') return [['Persone', Object.keys(ED.PEOPLE).filter(has).map((n) => ({ kind: 'person', html: `<span class="av ${ED.PEOPLE[n].c}">${ED.PEOPLE[n].a}</span>`, l: n, r: ED.PEOPLE[n].role, note: fromEditor(n) })).filter((x) => x.note)], ['Giorni', [0, 1, 4].map((d) => addDays(TODAY, d)).map((iso) => ({ kind: 'day', i: 'cal', l: cap(dueLabel(iso)), r: dayLong(iso), iso, run: () => { if (dailyOf(iso)) show(dailyOf(iso)); else newDaily(iso); } })).filter((x) => has(x.l + ' ' + x.r))]].filter(([, l]) => l.length);
    if (p === '/') return [['Blocchi, nella nota aperta', ED.SL.filter((x) => has(x[1])).slice(0, 12).map((x) => ({ kind: 'block', i: x[2].length <= 2 ? 'text' : x[2], l: x[1], r: x[3], mono: true, x, run: () => edInsert(x[1]) }))]];
    if (p === '?') return [['Che cosa posso fare qui', [...shortNow(), ...ED.HELP].filter(([k, d]) => has(k + d)).map(([k, d]) => ({ kind: 'help', i: 'keyboard', l: d, r: k, mono: true }))]];
    const recent = [...new Set([...FOCUS.hist].reverse())].filter(isNote), ns = (s ? notes().filter((id) => has(N[id].t + ' ' + (N[id].path || []).join(' '))) : recent).map(noteRowK);
    const hs = s ? heads().map((b, i) => [b, i]).filter(([b]) => has(b.textContent)).map(([b, i]) => ({ kind: 'head', i: 'hash', l: b.textContent.trim(), r: 'in questa nota', go: i })) : [];
    const here = ['File aperti…', 'Dividi a destra', 'Cronologia delle versioni', 'Esporta in PDF…'];
    return [[s ? 'Note' : 'Recenti', ns.slice(0, s ? 6 : 4)], ['Titoli', hs.slice(0, 4)], [s ? 'Comandi' : 'In questo foglio', CMDS.filter((c) => (s ? has(c[1]) : here.includes(c[1]))).slice(0, 4).map(cmd)], ['Workspace salvati', s ? WS.filter((w) => has(w.name)).slice(0, 3).map(wsRow) : []], ['Impostazioni', s.length > 1 ? setFind(s).slice(0, 4).map(palSetRow) : []]].filter(([, l]) => l.length);
  };
  const meta = (rows) => `<div class="kp-meta">${rows.filter(Boolean).map(([i, h]) => `<div>${use(i)}<span>${h}</span></div>`).join('')}</div>`;
  const preview = (x) => {
    if (!x) return '';
    if (x.kind.startsWith('ws')) return wsPreview(x);
    if (x.kind === 'note' || x.kind === 'person' || x.kind === 'pick') { const n = N[x.note], par = n.live ? $$('#blocks > .blk[data-t="p"] .bc').slice(0, 2).map((b) => esc(b.textContent.trim())) : (n.p || []).map((t) => esc(t.replace(/<[^>]+>/g, ''))); return `<div class="kp-sheet"><div class="kp-e">${n.e}</div><h4>${esc(n.t)}</h4>${par.map((t) => `<p>${t}</p>`).join('')}</div>${meta([['folder', esc((n.path || []).join(' / ') || 'Vault')], ['clock', n.live ? 'la stai scrivendo' : `${n.w.toLocaleString('it-IT')} parole`], isOpen(x.note) && ['file', 'è fra i file aperti']])}`; }
    if (x.kind === 'head') { const hs = heads(), b = hs[x.go], nx = []; let e = b && b.nextElementSibling; while (e && nx.length < 3 && !/^h[23]$/.test(e.dataset.t || '')) { const t = (e.querySelector('.bc') || e).textContent.trim(); if (t) nx.push(t); e = e.nextElementSibling; } return `<div class="kp-sheet"><h4>${esc(x.l)}</h4>${nx.map((t) => `<p>${esc(t)}</p>`).join('') || '<p>…</p>'}</div>${meta([['file', esc(N[act()].t)], ['hash', 'un titolo di questa nota']])}`; }
    if (x.kind === 'block') return `<div class="kp-cmd"><span class="sl-th">${ED.slThumb(x.x)}</span><h4>${esc(x.l)}</h4><p>${esc(x.x[4])}</p></div>${meta([x.x[3] && ['keyboard', `scrivendo <kbd>${esc(x.x[3])}</kbd> a inizio riga`], ['plus', 'lo mette nella nota che stai scrivendo']])}`;
    if (x.kind === 'tag') return `<div class="kp-cmd"><span class="ti">${use('hash', 'i')}</span><h4>#${esc(x.l)}</h4><p>${x.n === 1 ? 'Una nota porta' : x.n + ' note portano'} questa etichetta. Invio le cerca nel vault.</p></div>`;
    if (x.kind === 'day') return `<div class="kp-cmd"><span class="ti">${use('cal', 'i')}</span><h4>${esc(cap(x.r))}</h4><p>${dailyOf(x.iso) ? 'La giornaliera c\'è già: Invio la apre.' : 'Non c\'è ancora una giornaliera: Invio la crea.'}</p></div>`;
    if (x.kind === 'set' || x.kind === 'settog') { const it = x.it, v = palSay(it); return `<div class="kp-cmd"><span class="ti">${ic(SET_PAGES[it.page].ico)}</span><h4>${esc(it.t)}</h4><p>${esc(it.d || '')}</p></div>${meta([['sliders', `Impostazioni › ${esc(SET_PAGES[it.page].t)}`], v && ['eye', `ora: <b>${esc(v)}</b>${setMod(it.k) ? ' · cambiata' : ''}`], it.prop && ['comment', 'proposta del simulatore: in Fub oggi non c\'è']])}`; }
    if (x.kind === 'setpage') { const l = Object.values(SET_IX).filter((it) => it.page === x.page && thShown(it)); return `<div class="kp-cmd"><span class="ti">${ic(SET_PAGES[x.page].ico)}</span><h4>${esc(x.l)}</h4><p>${esc(SET_PAGES[x.page].lead || '')}</p></div>${meta([['sliders', `${l.length} ${l.length === 1 ? 'voce' : 'voci'}`]])}`; }
    if (x.kind === 'help') return `<div class="kp-cmd"><span class="ti">${use('keyboard', 'i')}</span><h4>${esc(x.l)}</h4></div>${meta([['keyboard', `<kbd>${esc(x.r)}</kbd>`]])}`;
    if (x.kind === 'act') return `<div class="kp-cmd"><span class="ti">${use(x.i, 'i')}</span><h4>${esc(x.l)}</h4><p>Su «${esc(x.on.l)}», senza aprirla prima.</p></div>${meta([x.r && ['keyboard', `<kbd>${esc(x.r)}</kbd>`]])}`;
    return `<div class="kp-cmd"><span class="ti">${x.ti || use(x.i, 'i')}</span><h4>${esc(x.l)}</h4><p>${esc(x.d || '')}</p></div>${meta([x.r && ['keyboard', `<kbd>${esc(x.r)}</kbd>`], x.w && ['dots', `anche in: ${esc(x.w)}`]])}`;
  };
  const paint = () => { $$('.k-i', listEl).forEach((b) => { const on = Number(b.dataset.ix) === act_; b.classList.toggle('act', on); b.setAttribute('aria-selected', String(on)); }); const a = $('.k-i.act', listEl); if (a) a.scrollIntoView({ block: 'nearest' }); const cur = list[act_]; prev.innerHTML = preview(cur); foot.innerHTML = (pick && (cur ? cur.kind === 'pick' && (cur.dis ? pick.footDis : pick.foot) : pick.footNone)) || KH[cur ? cur.kind : pick ? 'pickNone' : 'none']; };
  const render = () => {
    const gs = groups(); list = gs.flatMap(([, l]) => l); act_ = Math.min(act_, Math.max(0, list.length - 1)); let i = 0;
    listEl.innerHTML = gs.length ? gs.map(([g, l]) => `<div class="k-g">${esc(g)}</div>` + l.map((x) => { const j = i++; return `<button type="button" class="k-i" data-ix="${j}" role="option" tabindex="-1"${x.cur ? ' aria-current="true"' : ''}${x.danger ? ' data-danger' : ''}${x.dis ? ' aria-disabled="true"' : ''}><span class="ic">${x.html || (x.emo ? esc(x.emo) : use(x.i, 'i'))}</span><span class="nm">${kMark(x.l, s)}</span>${x.cur ? '<span class="wsv-cur">corrente</span>' : ''}${x.r ? `<span class="rt${x.mono ? ' mono' : ''}">${esc(x.r)}</span>` : ''}</button>`; }).join('')).join('') : `<div class="k-none"><b>Niente con «${esc(s)}».</b><span><kbd>Maiusc ↵</kbd> crea la nota «${esc(s)}»${pick ? ' e ci mette la citazione.' : '; <kbd>&gt;</kbd> cerca fra i comandi.'}</span></div>`;
    paint();
  };
  const run = (x, how) => {
    if (!x || x.kind === 'help' || x.dis) return;
    if (x.stay) return x.run(pal);   /* resta nel lanciatore: chiede un nome o una conferma */
    closePalette(true);
    if (x.kind === 'pick') return pick.run(x.note);
    if (x.kind === 'settog' && how === 'ctrl') return palToggle(x.it);
    if (x.run) return x.run();
    if (x.kind === 'head') return goHeading(x.go);
    if (x.note) { if (how === 'alt') peek(x.note); else if (how === 'ctrl') openBeside(x.note); else show(x.note); }
  };
  /* i workspace: il campo diventa quello del nome, e torna com'era */
  const qIcon = (n) => { const u = $('.k-in > svg use', host); if (u) u.setAttribute('href', '#i-' + n); };
  const wsReset = () => { if (wsm && wsm.k === 'name') { q.value = wsm.keep; q.placeholder = PH; q.setAttribute('aria-label', AL); qIcon('search'); } wsm = null; };
  const wsBack = (to, sel) => { wsReset(); wsm = to || null; act_ = to && to.at || 0; render(); if (sel) { const j = list.findIndex((x) => x.ws === sel); if (j >= 0) { act_ = j; paint(); } } q.focus({ preventScroll: true }); };
  const pal = {
    name: (how, w) => { const keep = wsm && wsm.k === 'name' ? wsm.keep : q.value; wsm = { k: 'name', how, w, keep, from: wsm ? { ...wsm, at: act_ } : null }; q.value = how === 'rename' ? w.name : ''; q.placeholder = how === 'rename' ? 'Nuovo nome del workspace' : 'Nome del workspace'; q.setAttribute('aria-label', q.placeholder); qIcon('pen'); act_ = 0; render(); q.focus({ preventScroll: true }); q.select(); },
    ask: (w) => { wsm = { k: 'ask', w }; act_ = 0; render(); },
    scope: (p) => { wsReset(); q.value = p; act_ = 0; render(); q.focus({ preventScroll: true }); },
    back: (w, sel) => wsBack(w ? { k: 'acts', w, at: 3 } : null, sel),
  };
  q.addEventListener('input', () => { act_ = 0; actions = null; if (wsm && wsm.k !== 'name') wsm = null; render(); });
  q.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { act_ = (act_ + 1) % Math.max(1, list.length); paint(); }
    else if (e.key === 'ArrowUp') { act_ = (act_ - 1 + list.length) % Math.max(1, list.length); paint(); }
    else if (e.key === 'Enter') { if (e.shiftKey && s && !actions && !wsm && q.value[0] !== '|' && !(pick && pick.noNew)) { closePalette(true); const id = newNote(s[0].toUpperCase() + s.slice(1), pick ? { beside: true, from: pick.from && pick.from.el.isConnected ? pick.from : FOCUS } : {}); if (pick) pick.run(id); } else run(list[act_], e.altKey ? 'alt' : e.ctrlKey || e.metaKey ? 'ctrl' : ''); }
    else if (e.key === 'Tab') { if (wsm) { if (wsm.k !== 'name') wsBack(null, wsm.w); } else if (list[act_] && list[act_].kind === 'ws') { wsm = { k: 'acts', w: list[act_].ws }; act_ = 0; render(); } else { if (actions) actions = null; else if (!pick && list[act_] && list[act_].note) actions = list[act_]; else { e.preventDefault(); return; } act_ = 0; render(); } }
    else if (e.key === 'F2' && (wsm ? wsm.k === 'acts' : list[act_] && list[act_].kind === 'ws')) pal.name('rename', wsm ? wsm.w : list[act_].ws);
    else if (e.key === 'Escape') { if (wsm) { if (wsm.k === 'name') wsBack(wsm.from && wsm.from.k === 'acts' ? wsm.from : null, wsm.w); else if (wsm.k === 'ask') wsBack({ k: 'acts', w: wsm.w, at: 3 }); else wsBack(null, wsm.w); } else if (actions) { actions = null; render(); } else closePalette(); }
    else return;
    e.preventDefault();
  });
  v.addEventListener('mousedown', (e) => { if (e.target !== q) e.preventDefault(); });
  v.addEventListener('click', (e) => { if (e.target === v || e.target.closest('[data-kx]')) return closePalette(); const c = e.target.closest('[data-p]'); if (c) { wsReset(); q.value = c.dataset.p; act_ = 0; actions = null; render(); q.focus(); return; } const r = e.target.closest('[data-ix]'); if (r) run(list[Number(r.dataset.ix)], e.altKey ? 'alt' : e.ctrlKey || e.metaKey ? 'ctrl' : ''); });
  v.addEventListener('contextmenu', (e) => { const r = e.target.closest('[data-ix]'), x = r && list[Number(r.dataset.ix)]; if (x && x.kind === 'ws') { e.preventDefault(); wsm = { k: 'acts', w: x.ws }; act_ = 0; render(); q.focus({ preventScroll: true }); } });
  v.addEventListener('mousemove', (e) => { const r = e.target.closest('[data-ix]'); if (r && Number(r.dataset.ix) !== act_) { act_ = Number(r.dataset.ix); paint(); } });
  render(); q.focus({ preventScroll: true }); q.setSelectionRange(q.value.length, q.value.length);
}
