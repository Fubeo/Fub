/* ——— le impostazioni: l'inventario ———
   Voci, etichette e descrizioni sono quelle dell'app (fub-host/src/settings.rs, fub-kernel/src/locale.rs,
   fub-features/src/backup.rs, il pannello Preferenze del client): qui se ne decide soltanto la casa, cioè in che
   pagina stanno, con che controllo si scelgono e che cosa mostra l'anteprima mentre le si tocca.

   Una voce: { kind, k, t, d, def, … }
     kind   cards (scelte con figura) · seg (scelte brevi) · pick (tendina) · tog (interruttore) · range (corsa)
            hue (tinta) · text (campo) · list (elenco) · theme (la galleria dei temi) · snip (i frammenti CSS)
     opts   [valore, nome, nota?] per cards, seg e pick
     art    la famiglia della figura di una card: win · tx · diagram · doc · bar · peek · props · week
     scene  l'anteprima che la voce chiede, se non è quella della pagina
     hl     che cosa accendere nell'anteprima mentre la voce è sotto mano
     cam    dove stringe l'anteprima (foglio: l'angolo della carta)
     live   la scelta vale anche sulla cornice vera di questo simulatore
     ex     [ciò che scrivi, ciò che ottieni] per la striscia «Scrivi → ottieni»
     dep    [chiave, valore]: la voce ha senso solo con quella scelta
     theme  la voce è dichiarata da quel tema: vale, e si vede, soltanto finché il tema è montato
   Una sezione: { h, d, lay, items }; lay 'togs' è l'elenco compatto degli interruttori, a due colonne, 'knobs' le
   manopole grandi, 'bare' una voce sola che riempie la sezione, senza la sua etichetta. Con theme la sezione è
   quella delle voci di un tema; con strip la pagina porta in testa la striscia del tema che sta regolando. */
const sCards = (k, t, d, def, opts, x) => ({ kind: 'cards', k, t, d, def, opts, ...x });
const sSeg = (k, t, d, def, opts, x) => ({ kind: 'seg', k, t, d, def, opts, ...x });
const sPick = (k, t, d, def, opts, x) => ({ kind: 'pick', k, t, d, def, opts, ...x });
const sTog = (k, t, d, def, x) => ({ kind: 'tog', k, t, d, def: !!def, ...x });
const sRange = (k, t, d, def, min, max, step, x) => ({ kind: 'range', k, t, d, def, min, max, step, ...x });
const sText = (k, t, d, def, x) => ({ kind: 'text', k, t, d, def: def || '', ...x });
const sList = (k, t, d, def, x) => ({ kind: 'list', k, t, d, def: def || [], ...x });
/* la combinazione di un comando (keys.js): il valore è il testo che la scrive, come in Fub */
const sKey = (c) => ({ kind: 'key', k: c.k, t: c.t, d: c.d, def: c.def, live: c.live, prop: c.prop, cmd: c.id });

const SET_HUES = [[160, 'Smeraldo'], [265, 'Matita blu'], [300, 'Viola'], [340, 'Prugna'], [55, 'Terracotta'], [80, 'Ocra'], [130, 'Salvia'], [205, 'Petrolio']];
const SET_SPACE = ['Ampia', 'Larga', 'Media', 'Stretta', 'Minima'];
const SET_FONTS = {
  newsreader: '"Newsreader", Georgia, "Times New Roman", serif', literata: '"Literata", Georgia, serif',
  hanken: '"Hanken Grotesk", system-ui, sans-serif', inter: '"Inter", system-ui, sans-serif',
  plex: '"IBM Plex Mono", ui-monospace, monospace', jetbrains: '"JetBrains Mono", ui-monospace, monospace',
};
const setFont = (v, kind) => SET_FONTS[v] || (kind === 'mono' ? 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace' : kind === 'read' ? 'ui-serif, Georgia, "Times New Roman", serif' : 'system-ui, -apple-system, "Segoe UI", Roboto, sans-serif');
const SYS = ['system', 'Come il sistema'];

/* ——— i temi ———
   Scrittoio è il tema di serie, quello vero: fub.serie, due luci, nessuna voce dichiarata. Seppia e Notte sono
   esempi di questo simulatore (demo): servono a far vedere che il tema si sostituisce. Di Notte sono veri l'id e
   le tre voci, presi dal banco dell'app (theme/options.test.ts); aspetto ed etichette sono dell'esempio.
     lights  le luci che il tema offre; con una luce che non offre il tema non monta, e torna Scrittoio
     pal     come si ricava la tavolozza da quella di Scrittoio, a parità di chiarezza (settings-themes.js):
             h la tinta dei neutri, k e m quanto colore (per e più l'intensità di serie), a la tinta dell'accento */
const SET_TRUST = { core: 'Parte di Fub', verified: 'Verificato', community: 'Della comunità', development: 'In sviluppo' };
const SET_LIGHTS = { light: 'chiaro', dark: 'scuro' };
const SET_THEMES = [
  { id: 'fub.serie', name: 'Scrittoio', ver: '2.0.0', trust: 'core', lights: ['light', 'dark'], d: 'Il tema di serie: carta chiara, verde smeraldo, i fogli sulla scrivania.' },
  { id: 'com.acme.seppia', name: 'Seppia', ver: '1.2.0', trust: 'verified', demo: true, lights: ['light', 'dark'], d: 'Carta color crema, inchiostro bruno, accento terracotta.', pal: { h: 82, k: 1, m: 0.009, a: 55 } },
  { id: 'com.acme.notte', name: 'Notte', ver: '0.4.0', trust: 'community', demo: true, lights: ['dark'], d: 'Blu notte e oro, fogli col filo. Offre soltanto la luce scura.', pal: { h: 265, k: 2.3, m: 0.012, a: 80 } },
];
const NOTTE = { theme: 'com.acme.notte', live: true };

/* i gruppi della navigazione; il primo è il tema, e porta il suo nome */
const SET_GROUPS = [['Tema', ['temi', 'colore', 'testo', 'spazio']], ['Scrittura', ['editor', 'scrivi', 'scorciatoie']], ['Vault', ['file', 'copie', 'componenti', 'script']], ['App', ['generali', 'finestra', 'avanzate', 'info']]];

const SET_PAGES = {
  temi: { t: 'Temi', ico: 'layers', lead: 'Colori, superfici e forme di Fub non fanno parte del programma: li disegna un tema. Quello di serie si chiama Scrittoio. Qui lo sostituisci; nelle tre pagine qui sotto lo regoli.', secs: [
    { h: 'Temi installati', d: 'Scegli un tema per provarlo senza salvare. Applica rende la scelta autorevole; Annulla ripristina il tema precedente. La prova è questa finestra.', lay: 'bare', items: [
      { kind: 'theme', k: 'appearance.theme-id', t: 'Tema installato', d: 'Il tema montato; si sceglie dal catalogo dei temi.', def: 'fub.serie', opts: SET_THEMES.map((t) => [t.id, t.name]), live: true },
    ] },
    { theme: 'com.acme.notte', d: 'Le voci che questo tema dichiara. Valgono finché il tema resta montato.', items: [
      sTog('com.acme.notte:bordi', 'Filo dei fogli', 'Un filo netto attorno ai fogli, al posto dell\'ombra.', true, { ...NOTTE, cam: 'foglio' }),
      sRange('com.acme.notte:raggio', 'Raggio degli angoli', 'Quanto sono arrotondati gli angoli dei fogli.', 8, 0, 16, 1, { ...NOTTE, cam: 'foglio', unit: ' px', ends: ['Vivi', 'Tondi'] }),
      sSeg('com.acme.notte:trama', 'Trama della scrivania', 'Il puntinato dietro i fogli.', 'fine', [['fine', 'Fine'], ['grossa', 'Grossa']], NOTTE),
    ] },
    { h: 'Gli strati', d: 'Ciò che vedi è la somma di quattro strati. Chi sta più in alto vince su chi sta sotto.', custom: 'layers', items: [] },
    { h: 'Frammenti CSS', d: 'Solo CSS dell\'utente locale. L\'anteprima è temporanea; selettori e risorse passano dal sanitizzatore CSS.', lay: 'bare', items: [
      { kind: 'snip', k: 'appearance.css-snippets', t: 'Frammenti CSS locali', d: 'Frammenti attivabili, locali e limitati agli hook visivi; nessuna rete o importazione CSS.', def: '{"version":1,"snippets":[]}', scene: 'none' },
    ] },
  ] },

  colore: { t: 'Colore e luce', ico: 'drop', scene: 'win', strip: true, lead: 'In che luce disegna il tema, il colore che guida l\'occhio, quanto stacca il segno dal fondo.', secs: [
    { items: [
      sCards('appearance.theme', 'Luce', 'In che luce disegnare l\'interfaccia. «Come il sistema» segue le preferenze del sistema operativo, anche quando cambiano mentre Fub è aperto.', 'system', [SYS, ['light', 'Chiaro'], ['dark', 'Scuro']], { art: 'win', live: true }),
      { kind: 'hue', k: 'appearance.accent', t: 'Tinta dell\'accento', d: 'Il colore di collegamenti, fuoco e selezione. Chiarezza e intensità si adattano da sole per restare leggibili.', def: 160, live: true, hl: '.pw-side .on, .pw-page .lk, .pw-tabs .on' },
      sCards('appearance.contrast', 'Contrasto', 'Segue il sistema oppure usa sempre il contrasto normale o alto.', 'system', [SYS, ['normal', 'Normale'], ['high', 'Alto']], { art: 'win', live: true }),
    ] },
    { h: 'Diagrammi e documenti', items: [
      sCards('appearance.diagram-style', 'Stile dei diagrammi', 'Colori e tratto dei diagrammi Mermaid; «%% stile: nome» lo cambia per uno solo.', 'armonia', [['armonia', 'Armonia', 'segue il tema'], ['acquerello', 'Acquerello', 'tinte pastello'], ['aurora', 'Aurora', 'colori vivi e profondi'], ['blueprint', 'Blueprint', 'tavola tecnica'], ['inchiostro', 'Inchiostro', 'editoriale']], { art: 'diagram', scene: 'none', w: 118 }),
      sCards('appearance.content-look', 'Aspetto dei documenti', 'Come si mostra un file che ha un aspetto suo, come un documento: la sua pagina, o la pagina adattata alla luce del tema. Automatico sceglie la pagina, e quella adattata con il contrasto alto.', 'auto', [['auto', 'Automatico'], ['page', 'Pagina'], ['adapted', 'Pagina adattata']], { art: 'doc', scene: 'none', w: 118 }),
    ] },
  ] },

  testo: { t: 'Caratteri e testo', ico: 'book', scene: 'foglio', strip: true, lead: 'I caratteri e il passo della pagina. L\'anteprima è un foglio vero: stesso carattere, stesso corpo, stessa misura.', secs: [
    { h: 'Caratteri', items: [
      sCards('appearance.font', 'Carattere di lettura', 'Famiglia usata per la prosa lunga.', 'newsreader', [['newsreader', 'Newsreader'], ['hanken', 'Hanken Grotesk'], ['literata', 'Literata'], ['inter', 'Inter'], ['system', 'Del sistema']], { art: 'tx', face: 'read', live: true, w: 112 }),
      sCards('appearance.font-ui', 'Carattere dell\'interfaccia', 'Famiglia di barre, cassetti, menu e finestre.', 'hanken', [['hanken', 'Hanken Grotesk'], ['inter', 'Inter'], ['system', 'Del sistema']], { art: 'tx', face: 'ui', live: true, w: 112, hl: '.pf-ui' }),
      sCards('appearance.font-mono', 'Carattere del codice', 'Famiglia a spaziatura fissa del codice e del sorgente.', 'plex', [['plex', 'IBM Plex Mono'], ['jetbrains', 'JetBrains Mono'], ['system', 'Del sistema']], { art: 'tx', face: 'mono', live: true, w: 112, hl: '.pf-paper pre' }),
    ] },
    { h: 'Passo della pagina', items: [
      sRange('appearance.body', 'Corpo del testo', 'Dimensione del testo nelle superfici di lettura.', 18, 12, 28, 1, { unit: ' px', live: true }),
      sRange('appearance.line-height', 'Interlinea', 'Passo verticale della prosa lunga.', 1.65, 1.2, 2.4, 0.05, { live: true }),
      sRange('appearance.measure', 'Misura della riga', 'Larghezza massima della colonna di lettura.', 58, 40, 100, 1, { unit: ' caratteri', live: true, hl: '.pf-ruler' }),
    ] },
  ] },

  spazio: { t: 'Barre e spazio', ico: 'expand', scene: 'win', strip: true, lead: 'Quanto posto prende ciò che sta intorno al foglio, quanto stacca dalla carta, quanto si muove.', secs: [
    { items: [
      sCards('appearance.bars', 'Le barre', 'Il vassoio sotto le schede, le barre dei comandi e la colonna degli strumenti: chiaro, vicino alla carta, o marcato, che si stacca di più.', 'light', [['light', 'Chiare'], ['marked', 'Marcate']], { art: 'win', hl: '.pw-tray, .pw-rail' }),
    ] },
    { h: 'Spazio', d: 'Due misure diverse: quanta aria c\'è fra i controlli, e quanto posto prende ciò che sta intorno al foglio. Passa su una scelta per vederla nell\'anteprima.', items: [
      sSeg('appearance.density', 'Densità', 'Compatta o allarga la spaziatura dei controlli senza cambiare la disposizione dei pannelli.', 'comfortable', [['compact', 'Compatta'], ['comfortable', 'Comoda'], ['relaxed', 'Rilassata']], { hl: '.pw-side', glyph: 'dens' }),
      sSeg('chrome.compactness', 'Spazio dell\'interfaccia', 'Quanto posto prendono barre, binario e cassetti. Il foglio e la sua intestazione non cambiano.', 0, SET_SPACE.map((t, i) => [i, t]), { hl: '.pw-rail, .pw-side, .pw-insp' }),
    ] },
    { h: 'Movimento', items: [
      sSeg('appearance.motion', 'Animazioni', 'Segue la preferenza del sistema, oppure toglie rimbalzi e scene, oppure riduce sempre le animazioni dell\'interfaccia.', 'system', [SYS, ['calm', 'Calme'], ['reduced', 'Ridotte']], { live: true, play: true }),
    ] },
  ] },

  editor: { t: 'Editor', ico: 'pencil', scene: 'scrittura', lead: 'Come si presenta il foglio mentre scrivi: che cosa mostra, e che cosa ti mette sotto mano.', secs: [
    { h: 'Il foglio', items: [
      sCards('editor.default-mode', 'Modalità iniziale', 'La modalità di una finestra nuova o di un vault aperto per la prima volta. Un riquadro diviso eredita quella del riquadro da cui nasce, e ognuno ricorda la sua.', 'live_preview', [['live_preview', 'Scrittura'], ['source', 'Sorgente'], ['reading', 'Lettura']], { art: 'tx', face: 'mode' }),
      sCards('editor.live-reveal', 'Segni del Markdown in Scrittura', 'I segni del Markdown si vedono in Sorgente; qui si sceglie se mostrarli anche in Scrittura.', 'mai', [['mai', 'Mai'], ['elemento', 'Dell\'elemento del cursore'], ['riga', 'Della riga del cursore']], { art: 'tx', face: 'reveal' }),
      sCards('editor.properties', 'Proprietà nel testo', 'Come Scrittura mostra il frontmatter in cima alla nota. Un click sulle proprietà riapre lo YAML da scrivere; in Sorgente resta sempre YAML.', 'visible', [['visible', 'Visibili'], ['hidden', 'Nascoste'], ['source', 'YAML']], { art: 'props', hl: '.pe-props, .pe-yaml' }),
    ] },
    { h: 'Barre e menu', items: [
      sCards('editor.toolbar', 'Barra di formato', 'Sopra il foglio. Compatta: poche cose fisse, lo stile e gli strumenti del blocco in cui sta il cursore. Completa: tutti i pulsanti. Nascosta: resta la mini-barra sul testo scelto.', 'compatta', [['compatta', 'Compatta'], ['completa', 'Completa'], ['nascosta', 'Nascosta']], { art: 'bar', live: true, hl: '.pe-bar' }),
      sPick('editor.minibar', 'Mini-barra di formattazione', 'I gesti di formattazione accanto al puntatore: sopra il menu del tasto destro e, se si vuole, sul testo scelto.', 'auto', [['auto', 'Col tasto destro, e sul testo scelto se la barra non è completa'], ['always', 'Col tasto destro e su ogni testo scelto'], ['menu', 'Soltanto col tasto destro'], ['off', 'Mai']], { hl: '.pe-mini' }),
      sTog('editor.slash', 'Menu «/» nel testo', 'Un «/» a inizio riga o dopo uno spazio apre i blocchi e i comandi, filtrati da ciò che si scrive dopo. Esc lo lascia come testo.', true, { hl: '.pe-slash' }),
      sList('editor.slash.sections', 'Ordine delle sezioni del menu «/»', 'Le sezioni dopo Suggeriti, Preferiti e Recenti. Quelle non elencate seguono nel loro ordine.', ['Testo', 'Elenchi', 'Blocchi', 'Codice e formule', 'Dati', 'Schede vive', 'Collegamenti'], { order: true, hl: '.pe-slash', dep: ['editor.slash', true] }),
      sList('editor.slash.hidden', 'Voci nascoste dal menu «/»', 'I comandi che il menu «/» non mostra. Restano nella palette e da tastiera.', [], { ph: 'id del comando', hl: '.pe-slash', dep: ['editor.slash', true] }),
      sTog('editor.hints', 'Riga dei suggerimenti', 'Al centro della banda in basso, i tasti utili per ciò che stai facendo, con le tue scorciatoie. Non c\'è al telefono né in una finestra più stretta di 620 px.', false, { live: true, hl: '.pe-hint' }),
    ] },
    { h: 'Blocchi e link', items: [
      sTog('editor.blocks', 'Blocchi: maniglie e selezione', 'Accesi, ogni blocco ha la maniglia e il «+», Esc seleziona il blocco e Ctrl A prende il blocco, poi tutti. Spenti, Scrittura è un editor di testo: Ctrl A seleziona tutto il testo e Ctrl D la prossima occorrenza.', true, { live: true, hl: '.pe-h' }),
      sCards('editor.link-click', 'Clic su un link a una nota', 'Che cosa fa il clic che apre un link: portare la nota nel riquadro, o aprirla nella sbirciata, sopra la destra del foglio, dove si scrive senza lasciare la nota di prima. Alt col clic, o Alt Invio, sbircia sempre.', 'apri', [['apri', 'Apre la nota'], ['sbircia', 'Sbircia la nota']], { art: 'peek', hl: '.pe-peek, .pe-doc a' }),
      sTog('editor.preview-modifier', 'Anteprima dei link solo con Ctrl', 'Passando sopra un link, l\'anteprima della nota si apre solo tenendo premuto Ctrl (Cmd sul Mac), anche in Lettura. Mentre si scrive serve sempre.', false, { live: true, hl: '.pe-card' }),
    ] },
    { h: 'Cerca nella nota', lay: 'togs', items: [
      sTog('editor.find.accents', 'Ignora gli accenti', 'Ctrl F trova «perché» scrivendo «perche», e «città» scrivendo «citta». Spenta, gli accenti contano.', true),
      sTog('editor.find.case', 'Maiuscole e minuscole', 'Accesa, «Sala» non trova «sala». Nella barra di ricerca è il bottone «Aa», o Alt C.', false),
      sTog('editor.find.word', 'Solo parole intere', 'Accesa, «sala» non trova «salame». Nella barra è il bottone «ab», o Alt W.', false),
      sTog('editor.find.regex', 'Espressioni regolari', 'Ciò che scrivi è un\'espressione regolare, e in «Sostituisci con» valgono $1, $& e $<nome>. Nella barra è il bottone «.*», o Alt R.', false),
    ] },
    /* v45: presenta come slide (presenta.js) */
    { h: 'Presentazioni', items: [
      sSeg('editor.slides.split', 'Dove finisce una slide', 'Automatica: alle righe --- se la nota ne ha, altrimenti a ogni titolo. Alle righe ---: solo lì, come in Obsidian e nell\'app di oggi. Ai titoli: a ogni titolo di secondo e terzo livello.', 'auto', [['auto', 'Automatica'], ['rule', 'Alle righe ---'], ['heading', 'Ai titoli']]),
      sSeg('editor.slides.transition', 'Passaggio fra le slide', 'Con le animazioni ridotte resta sempre «Nessuna».', 'fade', [['fade', 'Dissolvenza'], ['slide', 'Scorrimento'], ['none', 'Nessuna']]),
      sTog('editor.slides.progress', 'Barra di avanzamento', 'Un filo in fondo alla slide, lungo quanto la strada fatta.', true),
      sTog('editor.slides.loop', 'Ricomincia dopo l\'ultima', 'Dopo l\'ultima slide si torna alla prima, per una presentazione che gira da sola a un banco. Spenta, alla fine c\'è la schermata «Fine della presentazione».', false),
    ] },
  ] },

  scrivi: { t: 'Mentre scrivi', ico: 'bolt', scene: 'scrittura', lead: 'Gli automatismi della tastiera e i dettagli del motore del testo. Passa su una voce: l\'anteprima mostra che cosa cambia.', secs: [
    { h: 'Aiuti alla scrittura', lay: 'togs', items: [
      sTog('editor.guide', 'Guida mentre scrivi', 'In Scrittura un segno aperto dà subito lo stile al testo e mostra in grigio la chiusura che manca; lo spazio chiude apice e pedice.', true, { hl: '.pe-ghost' }),
      sTog('editor.typography', 'Tipografia italiana', 'Mentre scrivi, le virgolette diventano « », due trattini —, tre punti … e l\'apostrofo ’. Vale nelle note in italiano, fuori da codice, formule e link; Backspace subito dopo rimette ciò che avevi scritto.', true, { ex: ['"ciao" -- e...', '«ciao» — e…'] }),
      sTog('editor.smart-lists', 'Elenchi intelligenti', 'Invio continua la voce dell\'elenco e su una voce vuota chiude l\'elenco. Spenti, Invio va a capo e basta.', true, { ex: ['- pane ↵', '- pane\n- ▏'], exOff: '- pane\n▏' }),
      sTog('editor.auto-pairs', 'Chiusura automatica di parentesi', 'Scrivendo una parentesi, una virgoletta o un simbolo di apertura, chiude da sé la coppia.', true, { ex: ['(', '(▏)'], exOff: '(▏' }),
      sTog('editor.paste-html', 'Converti l\'HTML incollato', 'Incollando testo formattato da un\'altra app, lo trasforma in Markdown. Spento, incolla il testo semplice.', true, { ex: ['incolli  grassetto', '**grassetto**'], exOff: 'grassetto' }),
      sTog('editor.spellcheck', 'Controllo ortografico', 'Usa il controllo ortografico del sistema mentre scrivi.', true, { hl: '.pe-doc .sp' }),
    ] },
    { h: 'Righe e cursore', lay: 'togs', items: [
      sTog('editor.wrap', 'A capo automatico', 'Manda a capo le righe lunghe invece di farle scorrere in orizzontale.', true, { hl: '.pe-long' }),
      sTog('editor.strict-breaks', 'Interruzioni di riga rigorose', 'Acceso, una riga a capo singola in Lettura si unisce alla riga prima, come in CommonMark. Spento, resta un\'interruzione.', false, { ex: ['Ritrovo in piazza ↵\nalle nove.', 'Ritrovo in piazza alle nove.'], exOff: 'Ritrovo in piazza\nalle nove.', exLabel: 'In Lettura' }),
      sTog('editor.rtl', 'Testo da destra a sinistra', 'Per l\'arabo, l\'ebraico e le altre scritture da destra a sinistra: l\'editor e la Lettura partono dal margine destro.', false, { hl: '.pe-doc' }),
      sTog('editor.typewriter', 'Macchina da scrivere', 'La riga del cursore resta a metà altezza del foglio e il testo le scorre sotto, come il foglio in una macchina da scrivere. In cima a una nota corta il testo non scende oltre l\'inizio.', false, { hl: '.pe-cur' }),
      sTog('editor.cursor-blink', 'Cursore che lampeggia', 'Il cursore dell\'editor si accende e si spegne. Di serie sta fermo, per non distrarre mentre si legge.', false, { hl: '.pe-caret' }),
      sTog('editor.cursor-smooth', 'Cursore morbido', 'Nei Blocchi il cursore scivola fino al punto nuovo invece di saltarci. Mai mentre scrivi, e mai col movimento ridotto.', false, { hl: '.pe-caret' }),
    ] },
    { h: 'Sorgente', lay: 'togs', items: [
      sTog('editor.line-numbers', 'Numeri di riga', 'Mostra i numeri di riga in modalità Sorgente.', false, { src: true, hl: '.pe-src .ln' }),
      sTog('editor.indent-guides', 'Guide di rientro', 'Disegna una riga verticale per ogni livello di rientro. Funziona in modalità Sorgente.', false, { src: true, hl: '.pe-src .ig' }),
      sTog('editor.fold-gutter', 'Margine di piegatura', 'Mostra nel margine le frecce per piegare titoli e blocchi.', true, { src: true, hl: '.pe-src .fd' }),
      sTog('editor.vim', 'Modalità Vim', 'Usa i comandi Vim nel motore testuale; spenta per impostazione predefinita.', false, { src: true, hl: '.pe-vim' }),
    ] },
    { items: [
      sSeg('editor.indent', 'Rientro', 'Cosa inserisce Tab e come si rientrano gli elenchi.', '2', [['tab', 'Tabulazione'], ['2', '2 spazi'], ['4', '4 spazi']], { src: true, hl: '.pe-src .in' }),
    ] },
    { h: 'Formule', items: [
      sTog('editor.math.source', 'Mostra il LaTeX delle formule', 'Accesa, sotto la formula toccata c\'è il campo del suo LaTeX e si scrive lì; il clic sulla formula porta solo agli spazi vuoti. Spenta, la formula resta disegnata e si modifica toccandola: si clicca dove si vuole scrivere.', false, { scene: 'formula' }),
      sSeg('editor.math.help', 'Aiuti nel LaTeX delle formule', 'Con «Mostra il LaTeX delle formule» accesa. Pieni: parentesi che si chiudono, completamento dopo \\, scrittura veloce (a/b, alpha, ->) e tavolozza. Discreti: solo parentesi e completamento, la tavolozza a richiesta. Spenti: il campo è testo e basta.', 'piene', [['piene', 'Pieni'], ['discrete', 'Discreti'], ['spente', 'Spenti']], { scene: 'formula', dep: ['editor.math.source', true] }),
    ] },
    { h: 'Fogli di calcolo', items: [
      sSeg('editor.grid.copy-mark', 'Segno della copia nei fogli di calcolo', 'Che cosa resta sulle celle che copi: un tratteggio largo finché non incolli, un battito che si accende e svanisce, o tutti e due. Il taglio resta sempre un tratteggio fitto.', 'dash-pulse', [['dash-pulse', 'Tratteggio e battito'], ['dash', 'Solo il tratteggio'], ['pulse', 'Solo il battito']], { scene: 'griglia', stack: true }),
      sSeg('editor.grid.selection-speed', 'Velocità della selezione nei fogli di calcolo', 'Come la selezione va alla cella nuova, coi tasti e col puntatore: scivola più svelta, come di norma o più morbida, oppure salta di cella in cella. Col movimento ridotto si ferma subito, qualunque sia la scelta.', 'normal', [['quick', 'Svelta'], ['normal', 'Come di norma'], ['soft', 'Morbida'], ['none', 'A scatti']], { scene: 'griglia', stack: true }),
    ] },
  ] },

  scorciatoie: { t: 'Scorciatoie', ico: 'keyboard', lead: 'Una riga per comando, con la combinazione che lo esegue. Un clic sulla combinazione la cambia.', custom: 'keys', secs: [
    { h: 'Comandi di questa finestra', lay: 'keys', items: KB_SHELL.map(sKey) },
  ] },

  file: { t: 'File e link', ico: 'folder', scene: 'vault', lead: 'Dove nascono le note, come si scrivono i collegamenti e che cosa si apre all\'avvio.', secs: [
    { h: 'All\'avvio', items: [
      sCards('files.startup', 'All\'avvio apri', 'Che cosa si apre all\'avvio, sopra le schede della volta precedente.', '', [['', 'Le schede della volta precedente'], ['daily', 'La nota del giorno'], ['new', 'Una nota nuova'], ['note', 'Una nota precisa']], { art: 'win', scene: 'win', hl: '.pw-tabs', w: 132 }),
      sText('files.startup-note', 'Nota da aprire all\'avvio', 'Il percorso nel vault della nota che «Una nota precisa» apre; senza estensione vale .md.', '', { ph: 'Progetti/Concerto/Scaletta', mono: true, dep: ['files.startup', 'note'], scene: 'win' }),
    ] },
    { h: 'Note nuove', items: [
      sText('files.new-folder', 'Cartella delle nuove note', 'La cartella del vault per le note create senza un path esplicito; vuota indica la radice. Con `./` davanti segue la nota aperta: `./` è la sua cartella, `./Bozze` una sua sottocartella.', '', { ph: 'la radice del vault', empty: 'la radice del vault', mono: true, hl: '.pt-new' }),
      sText('files.new-ext', 'Estensione delle nuove note', 'L\'estensione data a una nota creata senza estensione. Deve appartenere a un formato installato.', 'md', { mono: true, short: true, hl: '.pt-new' }),
      sText('files.attachments', 'Cartella degli allegati', 'La cartella del vault in cui cercare e depositare gli allegati. Con `./` davanti segue la nota: `./` è la sua cartella, `./allegati` una sua sottocartella.', 'Allegati', { mono: true, hl: '.pt-att' }),
      sText('files.people-folder', 'Cartella delle persone', '@ in una nota propone le note di questa cartella e scrive il link alla persona; una persona nuova nasce qui. Vuota, @ non propone persone.', 'Persone', { mono: true, hl: '.pt-ppl' }),
      sText('files.types-folder', 'Cartella dei tipi di nota', 'Ogni nota di questa cartella è un tipo: il suo frontmatter dice icona, proprietà e cartella delle note nuove, il suo testo è il modello. Vuota, i tipi sono spenti.', 'Tipi', { mono: true, hl: '.pt-typ' }),
    ] },
    { h: 'Collegamenti', items: [
      sCards('files.link-style', 'Nuovi link', 'Come si scrive il link a una nota trascinata nel testo o copiata. I link Markdown li leggono anche gli altri programmi.', 'wiki', [['wiki', 'Wikilink'], ['markdown', 'Link Markdown']], { art: 'tx', face: 'link', hl: '.pt-link' }),
      sCards('files.link-format', 'Percorso dei nuovi link', 'Un link Markdown è sempre un percorso: «più corto» lo scrive relativo. Un wikilink non ha forma relativa: «relativo» lo scrive dalla radice del vault.', 'shortest', [['shortest', 'Il più corto possibile'], ['relative', 'Relativo alla nota'], ['absolute', 'Dalla radice del vault']], { art: 'tx', face: 'path', hl: '.pt-link' }),
    ] },
    { h: 'Esplora e cestino', items: [
      sSeg('files.trash', 'Note cancellate', 'Dove finisce una nota cancellata: il cestino del vault o quello del sistema. Se il sistema non ne ha uno, si usa il cestino del vault.', 'vault', [['vault', 'Cestino del vault'], ['system', 'Cestino del sistema']], { hl: '.pt-trash' }),
    ] },
    { lay: 'togs', items: [
      sTog('files.confirm-trash', 'Conferma prima di cestinare una cartella', 'Spenta, la cartella va subito nel cestino del vault; «Annulla» nell\'avviso la riporta. Svuotare il cestino chiede sempre.', true, { hl: '.pt-trash' }),
      sTog('files.auto-reveal', 'Mostra la nota aperta nell\'esplora', 'Cambiando nota, l\'esplora apre le cartelle che la contengono e la porta in vista.', true, { hl: '.pt-open' }),
      sTog('files.show-hidden', 'Mostra i file nascosti', 'Mostra nell\'esplora anche i file e le cartelle il cui nome comincia con un punto.', false, { hl: '.pt-dot' }),
      sTog('files.legacy-folder-pages', 'Riconosci i vecchi nomi della pagina della cartella', 'Oltre a Cartella/_index.md, apre come pagina della cartella anche Cartella/Cartella.md e Cartella/index.md, come Obsidian. Nessun file cambia nome.', false, { hl: '.pt-idx' }),
      sTog('files.folder-page-hint', 'Consiglia gli strumenti nella pagina della cartella', 'Finché la pagina di una cartella non ha un indice, una riga in fondo propone l\'indice dei file e gli altri strumenti della cartella. Spenta, restano in «Inserisci» e nella testata della pagina.', true, { hl: '.pt-idx', live: true, prop: true }),
      sTog('craft.tree-thumbnails', 'Miniature nell\'albero', 'Accanto al nome di un file Craft, di un RAW, di un PDF o di un documento, la piccola anteprima che il file ha già. L\'albero non avvia mai un\'app.', true, { hl: '.pt-thumb' }),
      sTog('craft.tree-show-xmp', 'Mostra i file XMP nell\'albero', 'Spento, gli XMP spariscono dall\'albero: la ricerca li trova e la foto mostra i loro dati.', false, { hl: '.pt-xmp' }),
    ] },
    { items: [
      sList('files.excluded', 'Cartelle escluse', 'Le cartelle del vault che l\'esplora, la ricerca e il grafo non guardano.', [], { ph: 'una cartella, per esempio Archivio', hl: '.pt-exc' }),
    ] },
    { h: 'Proprietà', items: [
      sCards('properties.date-format', 'Formato delle date', 'Come si scrivono e si leggono le date nelle proprietà di una nota.', 'iso', [['iso', 'Solo ISO-8601'], ['dmy', 'Giorno/mese/anno'], ['mdy', 'Mese/giorno/anno'], ['ymd', 'Anno/mese/giorno']], { art: 'tx', face: 'date', scene: 'data', w: 124 }),
    ] },
  ] },

  copie: { t: 'Copie e sincronizzazione', ico: 'cloud', lead: 'Che cosa Fub conserva del tuo lavoro, e dove lo manda.', secs: [
    { h: 'Versioni', items: [
      sTog('versioning.enabled', 'Cronologia delle versioni', 'Conserva le versioni passate di ogni nota, da riaprire e confrontare.', true),
      sRange('versioning.interval', 'Intervallo fra le versioni', 'Ogni quanto, mentre scrivi, si mette da parte una versione nuova.', 5, 1, 60, 1, { unit: ' minuti', dep: ['versioning.enabled', true] }),
      sRange('versioning.retention', 'Durata della cronologia', 'Per quanto tempo restano le versioni passate.', 90, 7, 365, 1, { unit: ' giorni', dep: ['versioning.enabled', true] }),
    ] },
    { h: 'Backup', items: [
      sRange('backup.keep', 'Snapshot da tenere', 'Dopo ogni backup riuscito si cancellano gli snapshot più vecchi oltre questo numero. 0 li tiene tutti.', 7, 0, 60, 1, { fmt: (v) => v ? `${v}` : 'tutti' }),
      { kind: 'act', k: '~backup', t: 'Backup del vault', d: 'Nessuno snapshot.', label: 'Backup ora', ico: 'box-add', say: 'Salvate 86 note in «2026-11-21»' },
    ] },
    { h: 'Sincronizzazione', items: [
      sText('sync.server_url', 'Server di sincronizzazione', 'URL HTTPS del servizio; HTTP è ammesso solo in loopback. Vuoto significa nessun server configurato.', '', { ph: 'https://', empty: 'nessun server', mono: true, url: true }),
      sTog('sync.paused', 'Sospendi sincronizzazione', 'Ferma le nuove operazioni di replica senza cancellare i dati o la coda locale.', false),
      sList('sync.exclude', 'Esclusioni aggiuntive', 'Elementi da non replicare. Le esclusioni di sicurezza restano sempre attive.', [], { ph: 'una cartella o un file' }),
    ] },
    { h: 'Pubblicazione', items: [
      sText('publish.server_url', 'Server di pubblicazione', 'URL HTTPS del servizio; HTTP è ammesso solo in loopback. Vuoto significa nessun server configurato.', '', { ph: 'https://', empty: 'nessun server', mono: true, url: true }),
      sList('publish.map-tiles', 'Tessere delle mappe', 'I siti da cui la vista Mappa di una Base può scaricare le tessere, quando premi «Attiva». Vuota, le mappe restano offline e nessuna richiesta esce dal computer.', [], { ph: 'tile.openstreetmap.org', host: true }),
    ] },
  ] },

  componenti: { t: 'Componenti', ico: 'box-add', lead: 'Accendi solo ciò che usi. Quello che serve agli altri si aggiunge da sé, e quello che non serve più si toglie.', custom: 'components', secs: [
    { h: 'App esterne', d: 'I file che Fub non apre da sé li affida all\'app che li conosce.', items: [
      sSeg('craft.cli-previews', 'Anteprime fatte dalle app', 'Fub fa fare l\'anteprima di un file che non ne ha una all\'app che lo apre, su una copia, solo quando apri il file tu.', 'ask', [['ask', 'Chiedi la prima volta'], ['on', 'Accese'], ['off', 'Spente']]),
      sRange('craft.preview-max-mib', 'Peso massimo da leggere per un\'anteprima', 'Un file che va letto intero per l\'anteprima e pesa di più resta senza: i file che si leggono a pezzi non hanno limite.', 64, 1, 4096, 1, { log: true, unit: ' MiB' }),
      sList('craft.editor-paths', 'Dove sono le app Craft', 'Una riga per programma, come vectorcraft=/opt/vc/vectorcraft, o vectorcraft-cli=… per la riga di comando. Il percorso intero vince su quello che Fub trova da solo.', [], { ph: 'vectorcraft=/opt/vc/vectorcraft', mono: true }),
    ] },
  ] },

  generali: { t: 'Generali', ico: 'user', scene: 'data', lead: 'Chi sei per Fub, in che lingua ti parla e che cosa ricorda di te.', secs: [
    { h: 'Profilo', items: [
      sText('profile.name', 'Il tuo nome', 'Firma i commenti che scrivi nelle note. Il nome finisce nel file della nota: chi lo apre, anche con un altro programma, lo legge. Cambiarlo vale per i commenti nuovi.', '', { ph: 'Il tuo nome', scene: 'firma' }),
      sSeg('comments.author', 'Firma dei commenti in questo vault', 'Che cosa scrive Fub accanto a ogni commento nuovo di questo vault. Senza firma il commento si legge «Senza nome».', 'name', [['name', 'Il nome'], ['initials', 'Le iniziali'], ['none', 'Nessuna firma']], { scene: 'firma' }),
    ] },
    { h: 'Lingua e formati', items: [
      sPick('locale.language', 'Lingua', 'La lingua dell\'interfaccia. Se resta «Come il sistema» vale quella del sistema.', '', [['', 'Come il sistema'], ['it', 'Italiano'], ['en-US', 'English (US)']]),
      sText('locale.timezone', 'Fuso orario', 'Il nome IANA del fuso (`Europe/Rome`). Se resta vuoto vale quello del sistema. Cambiarlo qui non cambia l\'orologio del sistema: cambia come Fub mostra le date.', '', { ph: 'quello del sistema', empty: 'quello del sistema', mono: true, tz: true }),
      sCards('locale.first-day', 'Primo giorno della settimana', 'Da che giorno comincia la settimana nel calendario.', 'system', [SYS, ['mon', 'Lunedì'], ['sat', 'Sabato'], ['sun', 'Domenica']], { art: 'week', w: 112, hl: '.pd-cal' }),
      sCards('locale.hour-cycle', 'Orologio', 'Se mostrare le ore da 0 a 23 o da 1 a 12 con AM/PM.', 'system', [SYS, ['h23', '24 ore'], ['h12', '12 ore']], { art: 'tx', face: 'clock', w: 112, hl: '.pd-clock' }),
    ] },
    { h: 'Privacy', items: [
      sTog('history.enabled', 'Ricerche e note recenti', 'Ricorda cosa hai cercato e quali note hai aperto, per riproporteli quando torni. Resta su questo computer e non entra nel vault. Spegnendolo, ciò che era già stato ricordato viene cancellato.', true, { scene: 'none' }),
      sRange('privacy.audit-days', 'Conserva il registro delle modifiche per', 'Per quanti giorni resta il registro di ciò che è cambiato nel vault.', 30, 1, 365, 1, { unit: ' giorni', scene: 'none' }),
    ] },
    { h: 'Visore web', items: [
      sTog('viewer.links', 'Apri i link web nel visore', 'Un link https di una nota si apre nel visore isolato invece che nel browser di sistema. Alt+clic, Ctrl+clic o il clic centrale lo aprono nel visore in ogni caso.', false, { scene: 'none' }),
      sSeg('viewer.where', 'Dove si apre una pagina web', 'Accanto alla nota, per leggere la fonte mentre scrivi; oppure al posto della nota, nel riquadro a fuoco.', 'beside', [['beside', 'Accanto alla nota'], ['here', 'Al posto della nota']], { scene: 'none', prop: true }),
      sList('viewer.hosts', 'Siti approvati', 'I siti che il visore apre senza chiedere, uno per riga (per esempio it.wikipedia.org). Solo https; un sottodominio va scritto a parte.', [], { ph: 'it.wikipedia.org', host: true, scene: 'none' }),
      sText('viewer.clip-folder', 'Cartella delle pagine salvate', 'Dove finiscono le note create con «Salva come nota». Se è vuota si usa la cartella delle nuove note.', 'Ritagli', { ph: 'Ritagli', empty: 'quella delle nuove note', scene: 'none', prop: true }),
    ] },
  ] },

  finestra: { t: 'Finestra e pannelli', ico: 'window', scene: 'win', lead: 'Ciò che è di Fub e non del tema: che cosa resta in vista, in che ordine, quanto è grande tutto. Vale con qualunque tema.', secs: [
    { h: 'Che cosa si vede', lay: 'togs', items: [
      sTog('chrome.rail.visible', 'Mostra barra laterale', 'Mostra la colonna di icone che apre i pannelli.', true, { hl: '.pw-rail' }),
      sTog('chrome.sidebar.visible', 'Mostra il pannello a sinistra', 'Lo affianca ai riquadri quando la finestra è larga abbastanza; altrimenti si apre a richiesta.', true, { hl: '.pw-side' }),
      sTog('chrome.inspector.visible', 'Mostra il pannello a destra', 'Lo affianca ai riquadri quando la finestra è larga abbastanza; altrimenti si apre a richiesta.', true, { hl: '.pw-insp' }),
      sTog('chrome.toolbar.visible', 'Mostra strumenti del pannello', 'Mostra i comandi contestuali del pannello.', true, { hl: '.pw-tools' }),
      sTog('chrome.formatbar.visible', 'Mostra la barra di formattazione', 'Spenta, i comandi di formattazione compaiono sulla selezione.', true, { hl: '.pw-tray' }),
      sTog('chrome.status.visible', 'Mostra lo stato del documento', 'Mostra salvataggio e statistiche nella barra del riquadro.', true, { hl: '.pw-status' }),
    ] },
    /* proposta del simulatore (prop): l'app oggi ha le linguette, una riga per riquadro. Qui i file del pannello sono pillole che si aprono dal numero (tabs.js) */
    { h: 'File aperti', items: [
      sSeg('chrome.tabs', 'Pillole dei file aperti', 'Nell\'intestazione del pannello il numero dice quanti file sono aperti lì: un clic apre le loro pillole, un altro le richiude. «Sempre in vista» le tiene aperte in ogni pannello. Ctrl Tab e la tavola dei file aperti valgono in tutti e due i modi.', 'head', [['head', 'Al clic sul numero'], ['tabs', 'Sempre in vista']], { live: true, prop: true })
    ] },
    /* proposta del simulatore (prop): nell'app i riquadri collegati ci sono (Collega il riquadro, Affianca la Lettura), la catena e la ripresa no (legato.js) */
    { h: 'Riquadri e lettura', items: [
      sSeg('panes.link', 'Lo stesso file in due riquadri', 'Con la catena: quando lo stesso file è aperto in due riquadri, nell\'intestazione compare una catena, e un clic li fa scorrere insieme. Da sé: scorrono insieme subito, e la catena li separa. Collega il riquadro, nel menu del pannello, lega anche le aperture.', 'chain', [['chain', 'Con la catena'], ['auto', 'Da sé']], { live: true, prop: true }),
      sSeg('files.resume', 'Riapri un file', 'Dove l\'avevi lasciato: una nota torna al blocco che avevi in cima, un PDF alla sua pagina. Dall\'inizio: sempre in cima.', 'spot', [['spot', 'Dove l\'avevi lasciato'], ['top', 'Dall\'inizio']], { live: true, prop: true }),
      sTog('files.resume-note', 'Dillo quando riprende', 'Per qualche secondo, in basso nel foglio, «Ripreso a pagina 37», con un pulsante per tornare all\'inizio.', true, { live: true, prop: true }),
      sTog('files.read-progress', 'Quanto hai letto nei PDF lunghi', 'Dai 12 pagine in su, una riga sottile sotto il nome del file dice fin dove sei arrivato; la stessa cifra sta nella tavola dei file aperti.', true, { live: true, prop: true }),
    ] },
    /* proposta del simulatore (prop): l'app oggi non ha questa voce. Vale per le righe di tasti in fondo alla tavola dei file e al lanciatore */
    { h: 'Tavole e lanciatore', items: [
      sSeg('chrome.keys', 'Aiuti dei tasti', 'In fondo alla tavola dei file aperti e al lanciatore, la riga che ricorda i tasti. Minimale la toglie: i tasti valgono lo stesso, e si ritrovano in Scorciatoie.', 'min', [['min', 'Minimale'], ['show', 'Comandi in vista']], { live: true, prop: true }),
    ] },
    { h: 'Barra laterale', items: [
      sList('chrome.rail.order', 'Ordine della barra laterale', 'I pannelli nell\'ordine desiderato; quelli non elencati restano visibili.', ['files', 'search', 'graph', 'tags', 'calendar'], { order: true, hl: '.pw-rail', names: { files: 'Esplora', search: 'Ricerca', graph: 'Grafo', tags: 'Tag', calendar: 'Calendario' } }),
      sList('chrome.rail.hidden', 'Pannelli nascosti dalla barra laterale', 'I pannelli che la barra laterale non mostra.', [], { ph: 'id del pannello', hl: '.pw-rail' }),
    ] },
    { h: 'Finestra', items: [
      sRange('appearance.zoom', 'Zoom interfaccia', 'Quanto è grande tutta l\'interfaccia, dal 50% al 200%.', 1, 0.5, 2, 0.05, { scale: 100, unit: '%' }),
      sCards('chrome.frame', 'Cornice finestra', 'Il cambio di cornice richiede la riapertura e dipende dalle capacità del sistema.', 'custom', [['custom', 'Personalizzata'], ['system', 'Del sistema']], { art: 'win', hl: '.pw-sys, .pw-tabs' }),
    ] },
  ] },

  avanzate: { t: 'Avanzate', ico: 'gauge', lead: 'Prestazioni, collegamenti dall\'esterno, diagnostica. Di solito non serve toccarle.', secs: [
    { h: 'Prestazioni', items: [
      sSeg('appearance.rendering', 'Disegno delle pagine', 'Chi disegna le finestre di Fub. Automatico lascia la scelta a WebKit e ti avvisa dei problemi noti; Processore aiuta con alcuni driver che sfarfallano. Vale dal prossimo avvio.', 'auto', [['auto', 'Automatico'], ['gpu', 'Scheda grafica'], ['cpu', 'Processore']], { restart: true }),
      sPick('appearance.frame-rate', 'Fotogrammi al secondo', 'Tetto delle animazioni disegnate dall\'interfaccia. Il massimo segue il refresh dello schermo, qualunque sia.', '', [['', 'Massimo dello schermo'], ...[240, 180, 165, 144, 120, 90, 60, 30].map((n) => [String(n), `${n} fps`])]),
    ] },
    { h: 'Dall\'esterno', items: [
      sList('uri.allowed', 'Collegamenti fub:// che scrivono senza chiedere', 'Le azioni scelte (nota nuova, giornaliera, nota unica) scrivono appena il collegamento arriva, senza conferma. Una cattura e l\'apertura di un altro vault chiedono sempre. Vale su questo computer.', [], { choices: [['new', 'Nota nuova'], ['daily', 'Giornaliera'], ['unique', 'Nota unica']] }),
      sRange('live.port', 'Porta della sessione live', 'La porta su cui il PC aspetta il tablet. 0 sceglie una porta libera a ogni sessione; un numero fisso serve alle reti con regole del firewall.', 0, 0, 65535, 1, { num: true, fmt: (v) => v ? String(v) : 'libera' }),
    ] },
    { h: 'Diagnostica', items: [
      sPick('log.level', 'Livello del log', 'Quanto dettaglio va nel file di log. Il predefinito tiene ciò che serve a capire cosa è successo dopo, senza rumore; alzatelo solo per cercare un difetto.', 'info', [['error', 'Errori'], ['warn', 'Avvisi'], ['info', 'Informazioni'], ['debug', 'Debug'], ['trace', 'Traccia']]),
      sList('log.verbose', 'Componenti verbosi', 'I componenti di cui vedere tutto, fino al debug, qualunque sia il livello. È il modo di seguire un solo componente senza alzare il rumore di tutti gli altri.', [], { ph: 'id del componente', mono: true }),
      sTog('perf.probe', 'Sonda delle prestazioni', 'Misura quanto passa da un tasto, un clic o un tratto di penna al fotogramma che lo mostra, e conta i fotogrammi lunghi. I numeri restano su questo computer: servono ai banchi di misura.', false),
    ] },
    { h: 'Sviluppo', items: [
      sTog('developer.mode', 'Modalità sviluppatore', 'Per chi scrive un tema: in «Temi installati» compaiono «Installa da cartella…», che lo controlla e lo installa dalla sua cartella, «Collega una cartella…», che lo rimonta a ogni salvataggio, e «Tutti i componenti», che mostra ogni componente in ogni stato.', false),
      sText('developer.theme-folder', 'Cartella collegata', 'La cartella del tema in sviluppo: Fub la guarda e rimonta il tema a ogni salvataggio. Si sceglie e si scollega da «Temi installati».', '', { ph: 'nessuna cartella collegata', empty: 'nessuna cartella collegata', mono: true, dep: ['developer.mode', true] }),
    ] },
    { h: 'Profili', d: 'I profili conservano chiavi e valori JSON sconosciuti. Esporta prima di azzerare.', custom: 'profiles', items: [] },
  ] },

  /* v25: gli script JavaScript dei vault di Obsidian (obs-script*.js; nell'app QuickJS, PROMPT sezione 8). Vale per questo vault. */
  script: { t: 'Script', ico: 'code', lead: 'I vault di Obsidian portano codice JavaScript: i blocchi DataviewJS, i modelli di Templater con <%* %>, gli script personali, i comandi. Fub lo fa girare in una scatola che vede solo ciò che scegli qui. Vale per questo vault.', custom: 'script', secs: [
    { h: 'Che cosa possono fare', items: [
      sSeg('script.level', 'Gli script di questo vault', 'Spenti: il codice resta nelle note, così com\'è. Solo il vault: leggono e cambiano le note di questo vault, nient\'altro. Vault e internet: anche le pagine dei siti. Tutto il computer: anche i file fuori dal vault e i programmi.', 'off', [['off', 'Spenti'], ['vault', 'Solo il vault'], ['net', 'Vault e internet'], ['all', 'Tutto il computer']], { prop: true }),
    ] },
    { h: 'Dataview', items: [
      sTog('script.dv-force', 'Esegui DataviewJS anche se Dataview lo tiene spento', 'Fub segue le impostazioni del plugin Dataview del vault («Enable JavaScript Queries» e quella per le righe `$=`). Accesa, gli script girano lo stesso, senza toccare le impostazioni di Dataview.', false, { prop: true }),
    ] },
    { h: 'Programmi', d: 'Solo col gradino «Tutto il computer».', items: [
      sTog('script.ask-program', 'Chiedi prima di avviare un programma nuovo', 'La prima volta che uno script vuole avviare un programma, Fub chiede: Sempre, Solo ora o No. Spenta, i programmi partono senza domande.', true, { prop: true, dep: ['script.level', 'all'] }),
      sList('script.programs', 'Programmi permessi', 'Quelli a cui hai detto «Sempre»: partono senza chiedere. Uno per riga, il nome del programma.', [], { ph: 'pandoc', mono: true, prop: true, dep: ['script.level', 'all'] }),
    ] },
  ] },

  info: { t: 'Informazioni', ico: 'help', lead: '', custom: 'about', secs: [] },
};

/* i componenti ufficiali, con le loro voci: una scheda ciascuno, l'interruttore in testa */
const SET_COMPS = [
  { id: 'template', t: 'Template e giornaliere', ico: 'calendar', d: 'La nota del giorno, i modelli e le note dal nome unico.', on: true, items: [
    sText('daily.folder', 'Cartella delle giornaliere', '', 'Diario', { mono: true }), sText('daily.template', 'Template della giornaliera', '', 'Modelli/Giornaliera', { mono: true }),
    sText('daily.name', 'Nome della giornaliera', '', 'YYYY-MM-DD', { mono: true, short: true }), sText('unique.prefix', 'Prefisso delle note univoche', '', 'YYYYMMDDHHmm', { mono: true, short: true }),
  ] },
  { id: 'correttore', t: 'Correttore', ico: 'check', d: 'Ortografia e grammatica mentre scrivi, con il tuo dizionario.', on: true, items: [
    sPick('spell.language', 'Lingua del testo', '', 'it', [['it', 'Italiano'], ['en', 'English'], ['auto', 'Quella della nota']]), sTog('spell.grammar', 'Regole grammaticali', '', true),
    sTog('spell.ignore-caps', 'Ignora le parole in maiuscolo', '', true), sTog('spell.ignore-digits', 'Ignora le parole con cifre', '', true),
    sList('spell.dictionary', 'Dizionario personale', '', ['Fub', 'wikilink'], { ph: 'una parola' }),
  ] },
  { id: 'disegni', t: 'Disegni', ico: 'pencil', d: 'La lavagna a mano libera dentro una nota.', on: true, items: [
    sSeg('draw.workspace', 'Spazio di lavoro', '', 'full', [['full', 'Completo'], ['simple', 'Semplice']]), sText('draw.templates', 'Cartella dei modelli', '', 'Modelli/Disegni', { mono: true }),
    sTog('draw.hints', 'Suggerimenti brevi', '', true),
  ] },
  { id: 'ricerca', t: 'Ricerca', ico: 'search', d: 'Quanto pesa ogni parte di una nota nell\'ordine dei risultati.', on: true, items: [
    sRange('search.w-name', 'Peso del nome', '', 4, 0, 8, 0.5), sRange('search.w-headings', 'Peso dei titoli', '', 2, 0, 8, 0.5),
    sRange('search.w-text', 'Peso del testo', '', 1, 0, 8, 0.5), sRange('search.w-tags', 'Peso dei tag', '', 2, 0, 8, 0.5),
  ] },
  { id: 'obsidian', t: 'Da Obsidian', ico: 'owl', d: 'Come Fub legge e scrive i file dei plugin: compiti, interrogazioni, modelli, bacheche, disegni.', on: true, items: [
    sSeg('ob.donedate', 'Data quando spunti un compito', 'Il ✅ con la data del giorno. «Come in Tasks» segue l\'impostazione del plugin.', 'segui', [['segui', 'Come in Tasks'], ['sempre', 'Sempre'], ['mai', 'Mai']], { prop: true }),
    sSeg('ob.dvdate', 'Date nelle tabelle di Dataview', 'In italiano («23 nov 2026») o come le scrive Dataview («November 23, 2026»).', 'it', [['it', 'In italiano'], ['obsidian', 'Come Dataview']], { prop: true }),
    sSeg('ob.tpcancel', 'Esc nelle domande di un modello', 'Templater lascia il campo vuoto e crea la nota lo stesso.', 'annulla', [['annulla', 'Annulla la nota'], ['campo', 'Lascia il campo vuoto']], { prop: true }),
    sSeg('ob.kblang', 'Parole nuove nelle bacheche', 'La prima corsia «fatte» e il primo archivio: come le altre bacheche del vault, o in inglese come Kanban.', 'vault', [['vault', 'Come nel vault'], ['en', 'In inglese']], { prop: true }),
    sSeg('ob.exstyle', 'Tratto dei disegni', 'A mano come Excalidraw, o pulito come il resto di Fub. Il file non cambia.', 'mano', [['mano', 'A mano'], ['pulito', 'Pulito']], { prop: true, live: true }),
  ] },
  { id: 'scrivania', t: 'Scrivania', ico: 'desk', d: 'La pagina d\'apertura con i tuoi riquadri.', on: true, items: [
    sList('desk.panes', 'Riquadri della Scrivania', '', ['Oggi', 'In corso', 'Recenti'], { order: true }), sText('desk.base', 'Base della Scrivania', '', 'Basi/Progetti', { mono: true }),
  ] },
  { id: 'lavagna', t: 'Lavagna', ico: 'grid', d: 'Schede e frecce su un piano senza bordi: i file .canvas di Obsidian.', on: true, items: [
    sSeg('canvas.style', 'Stile delle schede', 'Fub, o a mano come i disegni di Excalidraw: bordi e frecce tremano un po\'.', 'fub', [['fub', 'Fub'], ['mano', 'A mano']], { prop: true, live: true }),
  ] },
  { id: 'pdf', t: 'PDF', ico: 'book', d: 'Legge i PDF del vault e ne annota i passi.', on: false, items: [] },
  { id: 'live', t: 'Sessione live', ico: 'wave', d: 'Il tablet come seconda superficie, sulla stessa rete.', on: true, consent: 'Concesso', items: [] },
  { id: 'meteo', t: 'Meteo nel diario', ico: 'cloud', d: 'Scrive il tempo di oggi in cima alla nota del giorno.', on: false, consent: 'Da decidere', items: [] },
];
