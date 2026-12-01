/* ——— il vault di prova ———
   Le note che l'editor nomina (persone, riunioni, tipi, luoghi) ci sono davvero: i loro testi arrivano
   dall'editor stesso (ED.NOTES, estratto al montaggio), così un collegamento della nota viva apre la nota giusta. */
const TODAY = '2026-11-21';
const N = {
  mostra: { t: 'Mostra di primavera', e: '🌱', icon: '🌱', live: true, w: 418, h: 'Il punto di oggi', tags: ['mostra', 'biblioteca'], type: 'Progetto' },
  allestimento: { t: 'Allestimento', e: '🧰', icon: '🧰', w: 356, s: ['Da fare', 'gray'], tags: ['mostra'], type: 'Progetto', ed: 'Allestimento', h: 'La sala grande' },
  prestiti: { t: 'Prestiti', e: '🤝', w: 288, s: ['In attesa', 'yellow'], tags: ['mostra', 'biblioteca'], h: 'Chi presta che cosa', p: ['Tre conferme mancano ancora: l\'archivio comunale, la collezione Ferri e il liceo artistico.', 'Le lettere di richiesta sono partite il 4 novembre.'] },
  barche: { t: 'Le barche', fig: 'img-barche', e: '🖼️', w: 142, s: ['In prestito', 'orange'], tags: ['mostra'], type: 'Opera', h: 'Olio su tela, 1921', p: ['Chiude il percorso, sulla parete lunga. Arriva dal Museo Rossi con la sua cassa.', 'Assicurazione chiodo a chiodo; la cornice è quella originale.'] },
  ritratto: { t: 'Ritratto di S.', fig: 'img-ritratto', e: '🖼️', w: 118, s: ['Da chiedere', 'gray'], tags: ['mostra'], type: 'Opera', h: 'Carboncino, 1934', p: ['Sta in una teca: la carta non regge più di <a class="lnk web-ext" href="https://www.lucedimuseo.it/carta-e-luce">cinquanta lux</a>.', 'Il prestatore chiede la conferma entro il 30 novembre.'] },
  intervista: { t: 'Intervista alla curatrice', fig: 'av-intervista', e: '🎙️', w: 164, s: ['Da trascrivere', 'yellow'], tags: ['mostra', 'fonti'], h: 'Sara Ferri, 12 novembre', p: ['Il titolo viene da una lettera del pittore alla sorella <a class="lnk av-at" data-av="av-intervista" data-t="83" data-l="Il titolo della mostra" href="Progetti/Mostra/Media/Intervista%20alla%20curatrice.m4a#t=83">1:23</a>: «il porto la mattina, quando la luce è ancora di nessuno».', 'Le barche chiudono il percorso perché sono l\'ultimo quadro che ha finito <a class="lnk av-at" data-av="av-intervista" data-t="412" data-l="Le barche in fondo" href="Progetti/Mostra/Media/Intervista%20alla%20curatrice.m4a#t=412">6:52</a>. Per il ritratto la luce resta a cinquanta lux <a class="lnk av-at" data-av="av-intervista" data-t="745" data-l="La luce della sala" href="Progetti/Mostra/Media/Intervista%20alla%20curatrice.m4a#t=745">12:25</a>.'] },
  visita: { t: 'Visita guidata', fig: 'av-visita', e: '🎬', w: 58, s: ['Montata', 'green'], tags: ['mostra'], h: 'Il video per il sito', p: ['Due minuti e mezzo, girati il 20 novembre con la sala già allestita.', 'I sottotitoli in italiano e in inglese stanno accanto al video, con lo stesso nome.'] },
  veduta: { t: 'Veduta del porto', fig: 'img-porto', e: '🖼️', w: 96, s: ['Arrivata', 'green'], tags: ['mostra'], type: 'Opera', h: 'Acquerello, 1910', p: ['È già in deposito, nella cassettiera della sala piccola.', 'Va incorniciata: passe-partout chiaro, vetro museale.'] },
  bando: { t: 'Bando 2027', e: '📄', w: 204, s: ['In corso', 'orange'], type: 'Progetto', ed: 'Bando 2027', h: 'La domanda alla Regione' },
  banco: { t: 'Il banco che vede', e: '🔭', w: 730, tags: ['banco'], type: 'Progetto', h: 'Fotografare ogni scena', p: ['Il banco apre l\'app su un vault di prova e fotografa ogni scena in giorno e in notte.', 'Le foto si confrontano con quelle di riferimento: una differenza è un difetto, oppure una scelta da scrivere.'] },
  benvenuto: { t: 'Benvenuto', e: '👋', w: 182, tags: ['tema'], h: 'Benvenuto in Fub', p: ['Questa è la nota che il banco apre per prima. Serve a fotografare lo stato normale: un titolo, due paragrafi di prosa, un elenco e un paio di riferimenti.', 'La sintassi per intero sta in <a class="lnk" data-go="sintassi">Sintassi di Fub</a>, i colori dei linguaggi in <a class="lnk" data-go="frammenti">Frammenti di codice</a>, le prove del visore in <a class="lnk" data-go="pdf-modulo">Il modulo PDF, da capo.pdf</a>.'] },
  idee: { t: 'Idee sparse', e: '💡', w: 140, s: ['Bozza', 'gray'], tags: ['idee'], h: 'Da non perdere', p: ['Un posto dove appoggiare le cose prima che trovino la loro nota.', 'Ogni tanto si svuota: le idee buone diventano note, le altre si lasciano andare.'] },
  live: { t: 'Live', e: '🧭', w: 412, tags: ['viaggio'], h: 'Viaggio a Lisbona', p: ['Il <b>treno</b> parte alle <i>otto</i>, il bus no. Energia e acqua, il sito e l\'<a class="lnk" data-go="letture">itinerario</a>.', 'Tre giorni bastano per l\'Alfama, Belém e una mattina sul fiume.'] },
  lunga: { t: 'Nota lunga', e: '📜', w: 2140, h: 'Una pagina che scorre', p: ['Questa nota serve a vedere come si comporta il foglio quando il testo è molto più lungo della finestra.', 'Ogni capitolo aggiunge qualche paragrafo, e la struttura a destra li elenca tutti.'] },
  sintassi: { t: 'Sintassi di Fub', e: '✍️', w: 964, s: ['Fatto', 'green'], tags: ['tema'], h: 'Titoli e testo', p: ['Prosa normale, con <b>grassetto</b>, <i>corsivo</i> e una nota a piè di pagina.', 'Tutto resta Markdown sul disco: Fub non converte niente.'] },
  frammenti: { t: 'Frammenti di codice', e: '🧩', w: 508, tags: ['tema'], h: 'I colori dei linguaggi', p: ['Un blocco per ciascun linguaggio, con gli stessi colori in giorno e in notte.', 'I recinti restano testo: si copiano e si incollano come sono.'], diagrams: ['mm-motore', 'mm-sintassi', 'mm-live'] },
  scorciatoie: { t: 'Scorciatoie', e: '⌨️', w: 230, h: 'I tasti che servono', p: ['Ctrl O cerca o esegue, «/» inserisce un blocco, Esc seleziona il blocco in cui stai scrivendo.', 'Le altre si imparano dal menu: ogni voce porta scritto il suo tasto.'] },
  d09: { t: '2026-11-09', e: '📅', w: 152, date: '2026-11-09', ed: 'Oggi', h: 'Lunedì' },
  d12: { t: '2026-11-12', e: '📅', w: 58, date: '2026-11-12', h: 'Giovedì', p: ['Telefonata con la tipografia: le prove di stampa arrivano lunedì.', 'Niente altro.'] },
  d14: { t: '2026-11-14', e: '📅', w: 206, date: '2026-11-14', h: 'Sabato', p: ['Mattina in archivio: trovate le lettere del 1921 sul prestito delle Barche.', 'Trascritte le prime due; la terza è da fotografare meglio.'] },
  d17: { t: '2026-11-17', e: '📅', w: 74, date: '2026-11-17', h: 'Martedì', p: ['Luca in ufficio: i trasporti si decidono giovedì.', 'Chiedere a Sara gli orari della sala.'] },
  d18: { t: '2026-11-18', e: '📅', w: 88, date: '2026-11-18', h: 'Mercoledì', p: ['Sopralluogo in sala con Anna. La parete nord regge dodici pannelli, non quattordici.', 'Da chiedere: il preventivo per le cornici.'] },
  d19: { t: '2026-11-19', e: '📅', w: 96, date: '2026-11-19', h: 'Giovedì', p: ['Sistemato il banco delle prove; domani le foto in notte.', 'Da riprendere: i margini del foglio stretto.'] },
  d20: { t: '2026-11-20', e: '📅', w: 121, date: '2026-11-20', h: 'Venerdì', p: ['Le foto in notte sono a posto. Il foglio stretto no.', 'Riguardare il rientro degli elenchi.'] },
  d21: { t: '2026-11-21', e: '📅', w: 64, date: '2026-11-21', h: 'Sabato', p: ['Mattina sulla cornice: via le barre, linguette in cima.', 'Pomeriggio libero.'] },
  letture: { t: 'Letture', e: '📚', w: 263, tags: ['idee'], h: 'Da leggere', p: ['Una lista corta di cose da leggere quando c\'è tempo.', 'Le più utili finiscono fra le appuntate.'] },
  biblioteca: { t: 'Biblioteca civica', e: '🏛️', w: 190, tags: ['biblioteca'], ed: 'Biblioteca civica', h: 'La sala grande' },
  fornitori: { t: 'Fornitori', e: '📇', w: 174, tags: ['mostra'], h: 'Cornici, luci, stampa', p: ['Due corniciai, un elettricista, la tipografia di via Roma.', 'Per ogni fornitore: tempi, prezzi dell\'ultima volta e chi chiamare.'], web: { url: 'https://www.openstreetmap.org/?mlat=45.0677&mlon=7.6824#map=17/45.0677/7.6824', site: 'openstreetmap', name: 'OpenStreetMap', kind: 'map' } },
  glossario: { t: 'Glossario', e: '🔤', w: 320, h: 'Le parole di Fub', p: ['Foglio, cassetto, binario, linguetta, margine: i nomi delle cose della finestra.', 'Vault è la cartella che Fub apre; spazio è una parte del vault che si guarda da sola.'] },
  anna: { t: 'Anna Bianchi', e: '👤', w: 46, type: 'Persona', ed: 'Anna Bianchi', h: 'Testi e didascalie' },
  luca: { t: 'Luca Ferri', e: '👤', w: 41, type: 'Persona', ed: 'Luca Ferri', h: 'Prestiti e trasporti' },
  sara: { t: 'Sara Conti', e: '👤', w: 22, type: 'Persona', ed: 'Sara Conti', h: 'Biblioteca civica' },
  riunione: { t: 'Riunione del 4 novembre', e: '🗓', w: 133, type: 'Riunione', ed: 'Riunioni/2026-11-04', h: 'Didascalie, prestiti, data' },
  'tipo-progetto': { t: 'Progetto', e: '◆', w: 84, ed: 'Tipi/Progetto', kind: 'Progetto', h: 'Il tipo delle note di progetto' },
  'tipo-opera': { t: 'Opera', e: '◆', w: 61, kind: 'Opera', h: 'Il tipo delle opere', p: ['Proprietà: Artista (Testo), Stato (Stato), Consegna (Data), Valore (Numero). In evidenza: Artista, Stato.', 'Sotto, la Base delle opere della mostra.'] },
  'tipo-persona': { t: 'Persona', e: '◆', w: 48, kind: 'Persona', h: 'Il tipo delle persone', p: ['Proprietà: Ruolo (Testo), Telefono (Testo), Note in cui compare (Relazione).', 'Ogni «@» nel testo porta alla sua nota in Persone.'] },
  'tipo-riunione': { t: 'Riunione', e: '◆', w: 52, kind: 'Riunione', h: 'Il tipo delle riunioni', p: ['Proprietà: Data (Data), Presenti (Persone), Progetto (Relazione).', 'Il modello mette l\'ordine del giorno e le decisioni.'] },
  grafo: { t: 'Grafo', view: 'graph', ico: 'graph' },
  scrivania: { t: 'Scrivania', view: 'desk', ico: 'desk' },
  vuoto: { t: 'Foglio vuoto', view: 'empty', ico: 'note' },
  impostazioni: { t: 'Impostazioni', view: 'settings', ico: 'settings' },
  /* i PDF: file del vault come le note, ma si aprono nella loro vista (pdf-view.js) */
  'pdf-modulo': { t: 'Il modulo PDF, da capo.pdf', view: 'pdf', ico: 'pdf', src: 'modulo-pdf.pdf' },
  'pdf-lungo': { t: 'Prova lunga.pdf', view: 'pdf', ico: 'pdf', src: 'prova-lunga.pdf' },
  /* un disegno, un documento di testo e un foglio di calcolo, ciascuno col suo editor: svg-*.js, docx*.js, xlsx-*.js.
     `info` è la riga dell'albero e dello scambiatore: per il disegno la riscrive svgInfo leggendo il file */
  'svg-pianta': { t: 'Pianta della sala.svg', view: 'svg', ico: 'layers', info: '4 livelli · 1200 × 800' },
  'docx-lettera': { t: 'Lettera di prestito.docx', view: 'docx', ico: 'f-docx', info: '2 pagine' },
  /* v31: un solo editor per tutti i documenti di testo; l'.odt si modifica e si salva col codec di Fub, l'.rtf si legge
     soltanto («Salva una copia .docx»), il .docx senza testo principale mostra la scheda del file danneggiato */
  'docx-verbale': { t: 'Verbale di consegna.odt', view: 'docx', ico: 'f-docx', info: '1 pagina' },
  'docx-vecchio': { t: 'Elenco delle opere 2019.rtf', view: 'docx', ico: 'f-docx', info: '1 pagina' },
  'docx-rotto': { t: 'Preventivo allestimento.docx', view: 'docx', ico: 'f-docx', broken: true, info: 'danneggiato' },
  'xlsx-conti': { t: 'Conti.xlsx', view: 'xlsx', ico: 'f-xlsx', info: '3 fogli' },
  /* le immagini: si aprono nella loro vista (media.js), che ingrandisce, ruota e porta a tutto schermo. `info` la scrive
     media.js leggendo IMG (formato, misure, peso), come l'host la legge dall'intestazione del file */
  'img-barche': { t: 'Le barche.jpg', view: 'img', ico: 'image' },
  'img-ritratto': { t: 'Ritratto di S.jpg', view: 'img', ico: 'image' },
  'img-porto': { t: 'Veduta del porto.jpg', view: 'img', ico: 'image' },
  'img-logo': { t: 'Logo della mostra.png', view: 'img', ico: 'image' },
  'img-heic': { t: 'Sala, lato nord.heic', view: 'img', ico: 'image' },
  'img-rotta': { t: 'Etichetta.png', view: 'img', ico: 'image' },
  /* l'audio e il video: la stessa vista dei file da guardare (view: 'img'), che per questi monta il lettore (av.js); `av`
     dice la famiglia, come il tipo MIME che l'host legge */
  'av-intervista': { t: 'Intervista alla curatrice.m4a', view: 'img', ico: 'music', av: 'audio' },
  'av-visita': { t: 'Visita alla mostra.mp4', view: 'img', ico: 'video', av: 'video' },
  'av-sala': { t: 'Ripresa della sala.mov', view: 'img', ico: 'video', av: 'video' },
  'av-prova': { t: 'Prova microfono.webm', view: 'img', ico: 'music', av: 'audio' },
  /* le pagine delle cartelle (in Fub: `Cartella/_index.md`, che si chiama come la cartella — decisione 0229). Sono note
     come le altre; `fx` sono gli strumenti della cartella che ospitano (cartella.js) */
  'c-mostra': { t: 'Mostra', e: '🗂️', icon: '🗂️', w: 96, s: ['In corso', 'orange'], tags: ['mostra'], h: 'Che cosa c\'è qui', p: ['Tutto quello che serve alla <a class="lnk" data-go="mostra">Mostra di primavera</a>: le opere, i prestiti, l\'allestimento della sala.', 'Le decisioni stanno nella nota del progetto; qui sotto, ciò che la cartella contiene oggi.'],
    fx: [{ k: 'glance' }, { k: 'index', look: 'list', deep: true, sort: 'name' }, { k: 'status' }, { k: 'todo' }] },
  'c-risorse': { t: 'Risorse', e: '📦', icon: '📦', w: 31, h: 'A che cosa serve', p: ['Le cose che servono a più di un progetto: indirizzi, fornitori, parole, letture.', 'Niente di qui dentro ha una scadenza.'], fx: [] },
};
/* le cartelle: [nome, figura, figli, pagina]; un figlio è una nota oppure un'altra cartella; la pagina, se c'è, è la nota
   della cartella: non sta tra i figli, si apre dal nome della cartella */
const TREE = [
  ['Documenti', 'folder', ['pdf-modulo', 'pdf-lungo', 'svg-pianta', 'docx-lettera', 'docx-verbale', 'docx-vecchio', 'docx-rotto', 'xlsx-conti']],
  ['Diario', 'calendar', ['d09', 'd12', 'd14', 'd17', 'd18', 'd19', 'd20', 'd21']],
  ['Guida', 'book', ['frammenti', 'live', 'lunga', 'scorciatoie', 'sintassi']],
  ['Persone', 'folder', ['anna', 'luca', 'sara']],
  ['Progetti', 'folder', [['Mostra', 'folder', [['Foto', 'folder', ['img-barche', 'img-ritratto', 'img-porto', 'img-logo', 'img-heic', 'img-rotta']], ['Media', 'folder', ['av-intervista', 'av-visita', 'av-sala', 'av-prova']], ['Opere', 'folder', ['barche', 'ritratto', 'veduta']], 'allestimento', 'intervista', 'prestiti', 'visita'], 'c-mostra'], 'bando', 'banco', 'mostra']],
  ['Riunioni', 'folder', ['riunione']],
  ['Risorse', 'folder', ['biblioteca', 'fornitori', 'glossario', 'letture'], 'c-risorse'],
  ['Tipi', 'folder', ['tipo-opera', 'tipo-persona', 'tipo-progetto', 'tipo-riunione']],
];
const ROOT = ['benvenuto', 'idee'];
const isDir = (x) => Array.isArray(x);
const dirKey = (path) => path.join('/');
(function place(list, path) { for (const x of list) { if (isDir(x)) { place(x[2], [...path, x[0]]); if (x[3]) Object.assign(N[x[3]], { path: [...path, x[0]], dir: path[0] || x[0], dirPage: dirKey([...path, x[0]]) }); } else { N[x].path = path; N[x].dir = path[0] || ''; } } })(TREE, []);
for (const id of ROOT) { N[id].path = []; N[id].dir = ''; }
for (const n of Object.values(N)) if (n.ed && ED.NOTES[n.ed]) { n.p = n.p || ED.NOTES[n.ed].p; }
const findDir = (key, list = TREE, path = []) => { for (const x of list) if (isDir(x)) { const k = dirKey([...path, x[0]]); if (k === key) return x; const f = findDir(key, x[2], [...path, x[0]]); if (f) return f; } return null; };
const pageOfDir = (key) => { const d = findDir(key); return d && d[3] && N[d[3]] && !N[d[3]].gone ? d[3] : null; };
const isDirPage = (id) => !!(N[id] && N[id].dirPage);
const notesIn = (dir) => dir[2].flatMap((x) => isDir(x) ? notesIn(x) : [x]);
/* la nota del vault che corrisponde a un nome dell'editor: per chiave («Riunioni/2026-11-04») o per titolo */
const fromEditor = (name) => Object.keys(N).find((id) => !N[id].gone && (N[id].ed === name || N[id].t === name || (N[id].ed && ED.NOTES[N[id].ed] && ED.NOTES[N[id].ed].t === name))) || null;

/* i link fra le note, da chi a chi */
const LINKS = [['c-mostra', 'mostra'], ['mostra', 'allestimento'], ['mostra', 'barche'], ['mostra', 'prestiti'], ['mostra', 'biblioteca'], ['mostra', 'riunione'], ['mostra', 'anna'], ['mostra', 'luca'], ['mostra', 'tipo-progetto'],
  ['allestimento', 'mostra'], ['riunione', 'mostra'], ['anna', 'mostra'], ['d09', 'mostra'],
  ['allestimento', 'fornitori'], ['allestimento', 'biblioteca'], ['allestimento', 'veduta'], ['barche', 'prestiti'], ['ritratto', 'prestiti'], ['prestiti', 'biblioteca'], ['prestiti', 'luca'], ['sara', 'biblioteca'], ['riunione', 'anna'], ['riunione', 'luca'], ['bando', 'allestimento'],
  ['banco', 'sintassi'], ['benvenuto', 'sintassi'], ['benvenuto', 'frammenti'], ['sintassi', 'frammenti'], ['sintassi', 'scorciatoie'], ['lunga', 'sintassi'], ['live', 'letture'],
  ['d14', 'barche'], ['d17', 'luca'], ['d18', 'allestimento'], ['d19', 'banco'], ['d20', 'banco'], ['d21', 'glossario'], ['idee', 'letture'], ['glossario', 'benvenuto'], ['fornitori', 'prestiti'],
  ['bando', 'tipo-progetto'], ['barche', 'tipo-opera'], ['anna', 'tipo-persona'], ['riunione', 'tipo-riunione']];
const MISSING = [['Catalogo 2019', 'barche'], ['Verbale del 4 novembre', 'prestiti']];
const ATTACH = [['piantina.pdf', 'allestimento'], ['Conti.xlsx', 'mostra']];
const isNote = (id) => N[id] && !N[id].view && !N[id].gone;
const isPdf = (id) => !!N[id] && N[id].view === 'pdf';
const isSvg = (id) => !!N[id] && N[id].view === 'svg';
const isOffice = (id) => !!N[id] && (N[id].view === 'docx' || N[id].view === 'xlsx');   /* il documento e il foglio di calcolo: hanno il loro editor (docx.js, xlsx.js) */
const isCanvas = (id) => !!N[id] && N[id].view === 'canvas';   /* v25: una Lavagna (.canvas di Obsidian): ha la sua superficie (obs-canvas.js) */
const isImg = (id) => !!N[id] && N[id].view === 'img';   /* le immagini: una vista che guarda e non modifica (media.js) */
const inTree = (id) => isNote(id) || isPdf(id) || isSvg(id) || isOffice(id) || isCanvas(id) || isImg(id);   /* ciò che l'albero mostra: le note e i documenti */
const notes = () => Object.keys(N).filter(isNote);
const linksIn = (id) => LINKS.filter((l) => l[1] === id).map((l) => l[0]).filter(isNote);
const linksOut = (id) => LINKS.filter((l) => l[0] === id).map((l) => l[1]).filter(isNote);
const tagsAll = () => { const m = new Map(); for (const id of notes()) for (const t of N[id].tags || []) m.set(t, (m.get(t) || 0) + 1); return [...m].sort((a, b) => b[1] - a[1]); };
const snippet = (from, to) => `…${N[from].date ? 'da riprendere con' : 'vedi anche'} ${N[to].t}, ${(N[from].h || 'nota').toLowerCase()}.`;
const TYPES = [['Progetto', 'Progetti', 'tipo-progetto'], ['Opera', 'Opere', 'tipo-opera'], ['Persona', 'Persone', 'tipo-persona'], ['Riunione', 'Riunioni', 'tipo-riunione']];
const ofType = (t) => notes().filter((id) => N[id].type === t);
/* i compiti con una data: stanno nelle note, e il calendario li mostra nel loro giorno */
const TODO = [{ t: 'Scrivere le didascalie', due: '2026-11-20', from: 'mostra' }, { t: 'Provare le luci in sala', due: '2026-11-21', from: 'allestimento' }, { t: 'Chiedere il preventivo per le cornici', due: '2026-11-23', from: 'd18' }, { t: 'Confermare i prestiti', due: '2026-11-25', from: 'prestiti' }, { t: 'Rispondere al liceo artistico', due: '2026-12-02', from: 'prestiti' }];
const doneTodo = new Set();
const dailyOf = (iso) => Object.keys(N).find((id) => N[id].date === iso && !N[id].gone) || null;

/* lo stato della cornice (i fogli hanno il loro, in panes.js) */
const S = { open: { Documenti: true, Progetti: true, 'Progetti/Mostra': true }, shut: { tipi: true }, space: 'vault', filter: false, q: '', sq: '', panel: 'note', untitled: 0,
  pinned: ['mostra', 'sintassi'], trash: [{ t: 'Bozza di ottobre', when: 'ieri' }, { t: 'Appunti sparsi', when: '3 g' }, { t: 'Vecchio indice', when: '12 g' }],
  margin: null, linksAll: false, words: 0, notices: 2 };
/* il margine: schede di riquadri. Ogni riquadro è una vista della barra destra con la sua altezza: pixel, 'fit' (quanto il contenuto) o 'fill' (a filo) */
const MARGIN_KEY = 'fub-sim-margine-7';
const MARGIN_GROUPS = ['nota', 'pdf', 'svg', 'ex', 'canvas', 'docx', 'xlsx', 'img', 'vault'];
/* side: da che lato si sta guardando (le schede del file, o quelle del Vault) · vtab: la scheda del Vault scelta ·
   last: per ogni tipo di file, l'ultima sua scheda guardata */
const marginDefault = () => ({ side: 'ctx', vtab: 'v1', last: { nota: 'n1', pdf: 'p1', svg: 's1', docx: 'x1', xlsx: 'c1', ex: 'e1', canvas: 'l1', img: 'i1' }, seq: 0, tabs: [
  { id: 'n1', g: 'nota', name: 'Nota', icon: 'outline', boxes: [{ v: 'struttura', h: 'fit' }, { v: 'cronologia', h: 'fill' }] },
  { id: 'n2', g: 'nota', name: 'Legami', icon: 'link', boxes: [{ v: 'legami', h: 'fill' }, { v: 'proprieta', h: 'fit' }] },
  { id: 'n3', g: 'nota', name: 'Grafo', icon: 'graph', boxes: [{ v: 'vicini', h: 'fill' }] },
  { id: 'p1', g: 'pdf', name: 'Indice', icon: 'outline', boxes: [{ v: 'pdf-indice', h: 'fill' }] },
  { id: 'p2', g: 'pdf', name: 'Segni', icon: 'highlighter', boxes: [{ v: 'pdf-note', h: 'fill' }, { v: 'pdf-info', h: 'fit' }] },
  { id: 's1', g: 'svg', name: 'Disegno', icon: 'layers', boxes: [{ v: 'svg-livelli', h: 'fit' }, { v: 'svg-design', h: 'fit' }, { v: 'svg-storia', h: 'fill' }] },
  { id: 's2', g: 'svg', name: 'Accessibilità', icon: 'eye', boxes: [{ v: 'svg-a11y', h: 'fit' }] },
  { id: 'e1', g: 'ex', name: 'Disegno', icon: 'layers', boxes: [{ v: 'ex-livelli', h: 'fit' }, { v: 'ex-design', h: 'fit' }, { v: 'ex-storia', h: 'fill' }] },
  { id: 'l1', g: 'canvas', name: 'Lavagna', icon: 'grid', boxes: [{ v: 'lv-schede', h: 'fill' }] },
  { id: 'x1', g: 'docx', name: 'Revisione', icon: 'o-review', boxes: [{ v: 'docx-revisioni', h: 'fit' }, { v: 'docx-commenti', h: 'fill' }] },
  { id: 'x2', g: 'docx', name: 'Documento', icon: 'properties', boxes: [{ v: 'docx-info', h: 'fit' }] },
  { id: 'c1', g: 'xlsx', name: 'Foglio', icon: 'f-xlsx', boxes: [{ v: 'xlsx-cella', h: 'fit' }, { v: 'xlsx-commenti', h: 'fill' }] },
  { id: 'c2', g: 'xlsx', name: 'File', icon: 'properties', boxes: [{ v: 'xlsx-info', h: 'fit' }] },
  { id: 'i1', g: 'img', name: 'Dettagli', icon: 'properties', boxes: [{ v: 'img-info', h: 'fill' }] },
  { id: 'i2', g: 'img', name: 'Nelle note', icon: 'link', boxes: [{ v: 'img-dove', h: 'fill' }] },
  { id: 'v1', g: 'vault', name: 'Agenda', icon: 'calendar', boxes: [{ v: 'calendario', h: 'fit' }, { v: 'compiti', h: 'fill' }] },
  { id: 'v2', g: 'vault', name: 'Tag e ricerche', icon: 'tag', boxes: [{ v: 'etichette', h: 'fill' }, { v: 'ricerche', h: 'fit' }] }] });
S.margin = marginDefault();
/* la disposizione scelta resta in questo browser, se può: è una comodità, non un dato */
try { const m = JSON.parse(localStorage.getItem(MARGIN_KEY) || 'null'); if (m && Array.isArray(m.tabs) && m.tabs.every((t) => t && MARGIN_GROUPS.includes(t.g) && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.icon === 'string' && Array.isArray(t.boxes) && t.boxes.every((x) => x && typeof x.v === 'string' && (typeof x.h === 'number' || x.h === 'fit' || x.h === 'fill')))) S.margin = { side: m.side === 'vault' ? 'vault' : 'ctx', vtab: String(m.vtab || ''), last: { ...(m.last && typeof m.last === 'object' ? m.last : {}) }, seq: m.seq | 0, tabs: m.tabs.map((t) => ({ id: t.id, g: t.g, name: t.name.slice(0, 20), icon: t.icon, boxes: t.boxes.map((x) => ({ v: x.v, h: x.h })) })) }; } catch (e) { /* si parte dalle schede di serie */ }
for (const g of MARGIN_GROUPS) if (!S.margin.tabs.some((t) => t.g === g)) S.margin.tabs.push(...marginDefault().tabs.filter((t) => t.g === g));   /* un gruppo nuovo arriva con le sue schede di serie */
/* le preferenze: quelle della cornice e, per comodo, quelle dell'editor che la cornice sa comandare */
const PREF = { nodeStyle: 'cerchi', motion: 'pieno', tabSwitch: 'levita' };
const prefWatch = [];
function setPref(k, v) { if (PREF[k] === v) return; PREF[k] = v; if (k === 'motion') { motionPref = v; root.classList.toggle('moto-ridotto', v === 'ridotto'); } prefWatch.forEach((f) => f(k, v)); }
