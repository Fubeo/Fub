# Decisioni del lavoro a piani

Questo file serve al workflow a piani (`/pianifica`, `/fub-orchestrator`, vedi
`CLAUDE.md`). Dice che cosa l'orchestratore decide da solo e che cosa chiede,
e tiene il registro delle scelte fatte durante il lavoro, perché il piano dopo
ne tenga conto. Le scelte di architettura vere vanno in un ADR
(`docs/decisions/`); qui resta una riga che lo nomina.

## Il criterio

Il risultato migliore, anche quando costa più tempo, più lavoro o più coder:
fra due strade si sceglie quella più solida, non quella più corta. E poche
domande: l'utente decide ciò che vede e ciò che non si può disfare; il resto lo
decide l'orchestratore, lo scrive nel registro e lo dice nel resoconto. Nel
dubbio su una scelta tecnica si decide, non si chiede.

## L'orchestratore decide da solo

- l'ordine dei task pronti e quanti agenti far lavorare insieme. Dal
  2026-11-14 lavorano al massimo cinque agenti Opus con ragionamento medio,
  revisioni comprese (regola dell'utente, che la cambia solo lui; prima erano
  due coder dal 2026-11-07 e uno dal 2026-11-04). Un task particolarmente
  semplice, e solo quello, può andare a un coder Haiku con ragionamento
  xhigh, mai in una sessione lunga. Dal 2026-11-20 gli aiutanti Haiku di un
  coder Opus fanno il lavoro di difficoltà bassa o media, anche lungo (la
  lunghezza non è difficoltà) (ricerche
  larghe nel repo, pezzi di codice grandi ma su terreno noto e con poco
  margine d'errore), scelto e disegnato dal coder Opus, che lo tiene d'occhio
  riga per riga e fa da sé le cose rapide e quelle difficili (regola
  dell'utente). Mai una sessione senza fine
  per un Haiku. I controlli pesanti passano dalla coda della macchina (vedi
  `CLAUDE_DEVICE.md`);
- il come che il piano approvato lascia aperto: nomi, tipi, dove sta una
  funzione, la forma di un messaggio d'errore, la forma dei test;
- un piccolo refactor dentro i file del task;
- i formati interni che solo Fub legge e scrive (chiavi delle impostazioni,
  file di cache, il canale fra CLI e app), dentro ciò che il piano ha approvato;
- una dipendenza nuova fra crate del workspace che il piano implica, con il
  diagramma di `docs/architecture/overview.md` e `dependency_invariant`
  aggiornati;
- allargare il perimetro di un task a un file strettamente legato (il suo
  test, un chiamante, un file generato, la pagina di `docs/` che lo descrive),
  anche su richiesta del coder;
- i conflitti banali quando unisce (una riga in una lista, un indice, una
  tabella di testi);
- rilanciare un coder con un'indicazione più precisa, o finire da sé una
  correzione piccola;
- correggere un rosso di fmt, clippy o test causato dal task;
- dividere un task troppo grande in due, senza cambiarne il «Fatto quando».

Ogni decisione presa da solo che un altro piano dovrebbe conoscere va nel
registro.

## Decide da solo, con più cura

Dal 2026-11-08 l'utente lascia all'orchestratore anche le scelte che prima
chiedeva, merge compresi: «fai sempre la scelta più adatta per ottenere il
massimo risultato, anche mettendoci un po' di più. E ti lascio libero anche
di fondere le branch con il main quando vuoi tu, quindi non aspettare le mie
risposte. Basta che ottieni il massimo risultato e la massima
personalizzazione e libertà dell'utente. E ovviamente mantenendo un certo
grado di sicurezza e affidabilità del progetto.»

Queste scelte l'orchestratore le prende da solo, ma con una soglia più alta,
le scrive nel registro e le dice nel resoconto:

- **il merge in `main`** di una consegna o di un ramo di piano: solo con la
  PR pronta (non bozza), la CI completa verde sull'ultima testa (Linux e
  Windows, banchi compresi quando tocca `apps/client/`; macOS è in pausa,
  ADR 0245), la
  revisione del diff fatta, le baseline prese dal runner e guardate, e
  nessun rosso tranne un instabile noto con la sua issue, rilanciato una
  volta e passato. Mai `--admin`, mai saltare un controllo richiesto, mai
  forzare. Dopo il merge, `origin/main` entra nei rami di piano puliti;
- ciò che chi usa Fub vede o fa in modo diverso dal piano approvato: si
  sceglie la strada che dà più qualità, più personalizzazione e più libertà
  a chi usa Fub, e si fotografa;
- il contratto pubblico (ABI, WIT, IPC, formati su disco letti da altri):
  solo additivo, con le guardie di compatibilità verdi; mai rompere un
  formato già pubblicato;
- sicurezza e permessi: si sceglie sempre la strada più stretta; mai
  allargare un permesso, una CSP o una capacità WASM per comodità;
- una dipendenza esterna nuova: solo se il piano la implica, con licenza
  compatibile e `cargo deny check` verde; mai cambiare la politica delle
  licenze o della catena di fornitura;
- cambiare «Fatto quando» o «Fuori scope», rinviare o dividere un task:
  solo per un risultato migliore, mai per chiudere prima;
- un test: si corregge la causa. Disattivarlo o metterlo in quarantena solo
  se è instabile per una causa fuori da Fub, con una issue aperta, e mai un
  test che prova sicurezza o dati.

## Resta all'utente

Solo ciò che l'orchestratore non può fare o che esce dal repository:

- ciò che si fa con le mani o con persone: la prova di K2 con una persona,
  la prova con cinque persone, il giro su un Mac, avviare il piano del
  telefono;
- licenze di opere altrui (il logo e ArtCraft), account e segreti
  (SignPath, chiavi di firma);
- la pubblicazione della pre-release (il tag `v0.2.0-prealpha.1` e la
  release su GitHub): il 2026-11-14 l'utente ha detto «Pubblica pure tag e
  pre-release», quindi l'orchestratore la pubblica quando le condizioni di
  T24 ci sono tutte.

Quando chiede: le domande di un momento tutte insieme, solo quelle la cui
risposta cambia davvero il risultato, con la conseguenza pratica di ogni
scelta e la raccomandazione per prima. Non si ferma ad aspettare: lavora su
ciò che non dipende dalla risposta.

## Registro

La più recente in cima: data · piano · decisione · perché.

- 2026-12-14 · cornice-office · **T10 in due PR, e lo schema opaco 6.** La
  prima porta `brush` e `samples` nella forma libera (craft-wordmodel e il
  modello di WordCraft) e l'estensione `https://fubeo.github.io/ns/ink/1` nel
  codec DOCX; la seconda l'importatore InkML (`ReadOptions.ink`), la
  riscrittura come markup originale di un inchiostro InkML non toccato e il
  ripiego PNG da SVG. Perché: la prima tocca un formato su disco e lo schema
  dei dati opachi, la seconda il percorso di lettura; separate si rileggono e
  si provano da sole. Oggi Fub scrive l'inchiostro come InkML (patch 0004 di
  craft-libs): la seconda PR lo tiene leggibile, come vuole l'ADR 0255 al
  punto 6. I campi nuovi cambiano la superficie serde dei dati opachi, quindi
  lo schema sale da 5 a 6 come chiede `tests/opaque_schema.rs`, con la bozza
  dello schema 6 e il 5 letto come il 6 senza i due campi.
- 2026-12-05 · Word e foglio nella cornice (`piano/cornice-office`) · Potenziati `T8` e `T20` con firme TypeScript/Rust esplicite e contratti di errore/dedup; esplicitato il punto di aggancio `OfficeBarController` in `T9` per `piano/cornice-barra-fluttuante` (`T15`–`T16`) · Perché: allineamento al livello di riferimento dall'audit del 2026-12-05.

- 2026-12-01 · Word e foglio nella cornice (`piano/cornice-office`) · L'utente approva tutte le 8 scelte consigliate (D1–D8) e le licenze delle librerie `craft-libs`:
  - **D1 · Aspetto dei documenti Word e raccordo barra:** segue la cornice (v31 per sezioni/funzioni, integrato visivamente dalla barra fluttuante stondata, cartelle 6+1 e Libreria bianca di `piano/cornice-barra-fluttuante` `v71`).
  - **D2 · Licenze dei 44 pacchetti `craft-libs` per WordCraft v0.19.1 (`MIT` e `Apache-2.0`):** APPROVATE ESPLICITAMENTE dall'utente il 2026-12-01. Regola ferrea: se in `T2` o `cargo deny` spunta qualsiasi pacchetto con licenza diversa da `MIT` o `Apache-2.0`, il coder si ferma subito e l'orchestratore chiede conferma all'utente.
  - **D3 · Ordine del lavoro:** le due parti (foglio e Word) procedono insieme nelle 17 ondate previste.
  - **D4 · Riquadri accanto al foglio («Foglio» e «File» nel margine):** sì (`T46` dopo `piano/cornice-margine` T4/T7).
  - **D5 · Comandi fuori dalla barra principale del foglio:** pulsante «Comandi» + palette (`T37`, `T43`).
  - **D6 · Mini-barra e dialoghi del foglio:** mini-barra stile cornice (`T38`), i 24 dialoghi restano invariati.
  - **D7 · «Cita nella nota»:** rinviato a un piano dedicato successivo.
  - **D8 · Barra di scorrimento orizzontale del foglio:** restano le barre sottili del sistema accessibili (`T40`).
  - **Allineamento barra degli editor (`piano/cornice-barra-fluttuante`):** `kit/office-bar/bar.ts` (`T9`), `editors/documenti/bar/spec.ts` (`T27`) ed `editors/grid/vassoio/` (`T36`–`T37`) forniscono il contratto pulito che `piano/cornice-barra-fluttuante` `T15`–`T16` avvolgono con la barra fluttuante `v71` e la Libreria bianca.

- 2026-11-22 · K6 T13 · Nel Completo non ci sono «Posizione e misure» né i gruppi Distribuisci: li dà la sezione Trasforma e la sezione Allinea. Decisione del coordinatore (giro 4).
  - Il Semplice non cambia. La sezione Trasforma prende i valori dalla vista del
    pannello, senza chiedere il motore, e li mostra nell'unità del pannello. Il
    valore scritto va alle unità della scena (1 px è 1 unità) prima del comando.
- 2026-11-22 · K6 T13 · Le finestre di Sposta, Ruota, Scala, Rifletti e Inclina misurano in px, cioè nelle unità della scena, non in pt. Correzione del giro 3.
  - Il motore sposta in unità della scena; l'etichetta «pt» diceva un'altra misura.
- 2026-11-22 · K6 T13 · Nel Completo il gruppo a icone dei sei allineamenti del Design non c'è: resta la sezione Allinea, con «alla tavola». Decisione del coordinatore (giro 3).
  - Il Semplice non cambia. Nel Completo restano le due icone di «Distribuisci» e le
    quattro di «Disponi», che la sezione Allinea non ripete.
- 2026-11-22 · K6 T13 · La finestra delle forme si apre solo col clic sul foglio, come oggi. Decisione del coordinatore (giro 3).
  - Scegliere una forma nella colonna non apre la finestra: la apre il clic sul foglio.
- 2026-11-22 · K6 T13 · I valori di partenza delle finestre sono misure vere, non 0. Decisione del coordinatore (giro 3).
  - Il predefinito dello schema del comando; se manca, 100 per larghezza, altezza e
    raggio. Un valore sotto il minimo (0,01 per una misura, 0,01 % per la scala) è in
    errore accanto al campo e OK resta spento; la prova è in finestre.test.ts, con il
    DOM. Un valore fuori dai limiti non fa partire l'anteprima.
- 2026-11-22 · K6 T13 · Allinea resta solo nell'app: il prototipo non la disegna. Decisione del coordinatore (giro 3).
  - Lo dice PLAN.md. La mappa della conformità non la confronta, e il prototipo non
    va toccato per questo.
- 2026-11-22 · K6 T13 · Una trasformazione con un oggetto bloccato nella selezione è rifiutata, e la frase dice di sbloccarlo o toglierlo; il motore non la salta.
  - È la stessa regola della decisione (b) dell'allineamento, estesa a Sposta, Ruota,
    Scala, Rifletti, Inclina e alla sezione Trasforma. Il piano diceva «il motore lo
    salta, e lo si dice»: la differenza resta dichiarata, e il salto richiede una
    modifica del motore o della famiglia, da decidere.
- 2026-11-22 · K6 T13 · La sezione «Allinea» sta nel Completo, costruita dall'indice; la famiglia `trasforma` si porta al primo clic, decisa dal coordinatore.
  - Perché: la sezione deve esserci in una sessione nuova senza caricare la
    famiglia per mostrarla. Le voci `align.*` dell'indice hanno già comando e
    valore; acceso o spento lo dice il client dal numero di oggetti scelti (due,
    alla tavola uno). Il comando passa dal percorso unico, e un errore di
    preparazione si dice e si riprova al clic successivo. Il prototipo non mostra
    la barra Allinea (sta in un modello nascosto): la mappa della conformità non
    la confronta, e la scelta «selezione o tavola» non è nel prototipo.
- 2026-11-22 · K6 T13 · Oggetto bloccato nella selezione dell'allineamento: opzione (b), decisa dal coordinatore.
  - Niente cambio a fub-abi: il comando resta rifiutato con il messaggio
    «sblocca o togli dalla selezione». Il piano voleva che il motore saltasse
    l'elemento bloccato e lo dicesse: quel salto con la perdita resta un lavoro
    dichiarato, da riprendere solo con un cambio ABI approvato.
- 2026-11-22 · K6 T13 · Oggetto chiave di «allinea a»: opzione (a), decisa dal coordinatore.
  - La riga select.key (T15, «livelli») resta «da fare» con la nota «aspetta
    T15»: l'oggetto chiave non c'è nel Completo finché T15 non la porta.
- 2026-11-22 · K6 T13 · Il Riflesso (flare) torna «da fare», strumento e comando.
  - Il suo alone è un g senza id: la scena del client non lo applica, e la
    prova dei casi del client (casi.test.ts) lo ha trovato, non il banco Rust.
    Aspetta T27, come le griglie: il gruppo con sfumature è un costrutto ricco.

- 2026-11-21 · K6 T28 · Il motore senza disco, scelte del coder.
  - Le radici vuote si chiamano `AutomationRoots::deny_all()`, non
    `nessuna()`: è un nome dell'API del motore, in inglese come il resto. La
    patch 0008 aggiunge anche `set_system_fonts(false)` (D12: nessuna
    scansione dei caratteri del sistema) e il registro
    `vectorcraft_engine::tables` delle otto tabelle che crescono con l'uso.
  - `user_profiles` (profili di colore caricati) e `font_faces` (caratteri)
    non si svuotano: i documenti aperti li usano per nome, e svuotarli
    cambierebbe i colori e il testo sotto i piedi della persona. Il loro
    peso entra lo stesso nei conti.
  - Restano fuori dal registro, perché non crescono con l'uso o hanno già un
    tetto: le tabelle di grandezza fissa (cataloghi), le cache di glifi e
    contorni, le impostazioni, le cache per thread, il MEMO dei documenti
    collocati (spento quando ci sono radici), i nomi dei blob del recupero e
    l'intern dei plug-in (feature spenta).
  - `come` di `disco.tsv` ha due valori in più: `ambiente` (legge thread,
    memoria o data dall'ambiente, non un file) e `nessuno` (nessun comando
    di Fub ci arriva); entrambi vogliono «—» e una nota.
  - La guardia rifiuta i comandi delle righe `fub` dell'elenco (salvataggio,
    recupero, `file.saveAsTemplate`), non ogni comando di famiglia `fub`
    della mappa: `prefs.*` serve a T11. `file.saveAsTemplate` è `fub`
    perché senza percorso il motore creerebbe la cartella dei modelli sotto
    `HOME`, e i modelli sono di Fub.
  - `text.addFontFiles` e `text.findFontFiles` sono esclusi per D12: i
    caratteri vengono dal vault, il motore non li cerca né li copia.
  - Il test della memoria fa crescere soltanto le tabelle che Fub raggiunge
    oggi (`image_cache`, `font_faces`); per le altre stampa il task che le
    apre (T14, T20, T23).

- 2026-11-21 · K6 · l'utente approva il prototipo rifatto sulla cornice di
  oggi (`PLAN-ui/disegno-completo.html` a `6462d5b0e`) e sceglie D9 (a):
  «Formati del disegno» acceso di serie, lo script del motore compilato
  dentro, i plug-in WebAssembly del motore fuori finché un'ADR non li
  ammette. Ogni dipendenza nuova chiede ancora il suo sì. Dal 2026-11-21
  lavorano al più due agenti insieme, coder o pianificatori · sbloccati
  T6–T26 per la parte del prototipo, T23 e T26 per D9.
- 2026-11-21 · K6 · D9 (formati, script e plug-in del motore) resta aperta:
  è una scelta di dipendenze e di porte verso codice di terzi, che
  `CLAUDE.md` lascia al manutentore. Raccomandazione (a): «Formati del
  disegno» come sottocomponente acceso di serie, lo script compilato dentro,
  i plug-in WebAssembly fuori finché un'ADR non li ammette. T23 e T26 la
  aspettano · nessuna decisione presa.
- 2026-11-21 · K6 · D12 decisa dall'orchestratore il 2026-11-21: (a), perché
  i caratteri aggiunti stanno nel vault, in
  `.fub/plugins/fub.draw/librerie/caratteri/`, e si ritrovano su un altro
  computer; il motore non scandisce mai le cartelle del sistema
  (`fornisci_caratteri` c'è già, e il motore non tocca il disco, T28).
- 2026-11-21 · K6 · D11 decisa dall'orchestratore il 2026-11-21: (a), perché
  le librerie dell'utente stanno in `.fub/plugins/fub.draw/librerie/`, nella
  cartella del plug-in che `docs/reference/on-disk-layout.md` prevede e che
  `HostApi` (`data_*`) già serve; il vault resta intero e il motore non
  tocca il disco.
- 2026-11-21 · K6 · D10 decisa dall'orchestratore il 2026-11-21: (b), perché
  la ricetta in `<metadata>` (spazio dei nomi del motore, con l'impronta
  dell'elemento) lascia un solo file, un SVG che si vede ovunque, e un
  elemento cambiato fuori da Fub perde solo la sua ricetta, dicendolo. La
  scrive la patch 0009 `ricetta-per-elemento` (T27; nel piano del
  2026-11-05 era la 0005, ma 0003–0007 sono già prese).
- 2026-11-21 · K6 · D8 decisa dall'orchestratore il 2026-11-21: (a), perché
  la parità chiede raster e 3D, e da famiglie pigre non occupano memoria
  finché non si usano (il `Budget` di K3 li libera).
- 2026-11-21 · K6 · D7 decisa dall'orchestratore il 2026-11-21: (a), perché
  gli insiemi di tasti del motore da scegliere in Impostazioni › Scorciatoie
  costano poco e chiudono una riga della mappa (`shortcutSet.read`).
- 2026-11-21 · K6 · D6 decisa dall'orchestratore il 2026-11-21: (a), perché
  le 12 righe escluse (5 link dell'Aiuto del motore, 2 voci della barra
  contestuale mobile, 5 dell'aggancio libero dei pannelli) non portano
  funzioni del disegno, e farle vorrebbe dire un'interfaccia che non è
  quella di Fub; ognuna resta nella mappa col suo perché.
- 2026-11-21 · K6 · D5 decisa dall'orchestratore il 2026-11-21: (a), perché
  «Penna» è il nome che ogni editor vettoriale dà alla penna di Bézier; la
  penna a mano libera di Fub (oggi `draw.tool.pen`, «Penna») diventa
  «Inchiostro», nello stesso gruppo. «Penna e dita» (lo stilo) non cambia
  nome.
- 2026-11-21 · K6 · D4 decisa dall'orchestratore il 2026-11-21: (a), perché
  lo spazio di lavoro nella banda, accanto a `#status-mode`, è lo stesso
  gesto della modalità che Scrittoio 2 ha già messo lì
  (`status-mode-name`, `status-mode-arrow`); resta anche in ≡.
- 2026-11-21 · K6 · D3 decisa dall'orchestratore il 2026-11-21: (a), perché
  uno spazio in più confonde: con il componente acceso il Completo è quello
  del motore, con il componente spento resta il Completo nativo di oggi
  (`draw.workspace` = `full`, di serie). La superficie compatta dentro una
  nota (ADR 0248) resta nel Semplice e non carica il Completo.
- 2026-11-21 · K6 · D2 decisa dall'orchestratore il 2026-11-21: (a), perché
  i 43 pannelli diventano sezioni delle schede dell'ispettore, più
  «Pannelli ›» in ≡: è il disegno di Scrittoio 2, e a 264 px
  (`--inspector-w`) le schede non possono essere 43.
- 2026-11-21 · K6 · D1 decisa dall'orchestratore il 2026-11-21: (a), perché
  nel Completo chi viene dal motore ritrova i suoi tasti, e i tasti globali
  di Fub (Ctrl+P, Ctrl+K, Ctrl+W, Ctrl+Tab) vincono sempre, così Fub non
  perde i suoi tasti di finestra.
- 2026-11-15 · manutenzione · La revisione del merge: `erase_along` su un
  tratto di pagina o di cella non taglia (la pagina che la scheda mostra e il
  riquadro della cella li sa solo la resa) e scrive la nota `ink_kept` con la
  ragione, se il cammino passa sulla scheda; prima non diceva niente. E prende
  `aspect`, la proporzione del contenuto come `move_strokes`, ma solo con `on`
  su una scheda (con `auto` il cammino passa su più contenuti: `Invalid`);
  `erase-along-aspect.json` lo prova anche contro la gomma della tela · tagliare
  quei tratti in codice vorrebbe la pagina mostrata e il riquadro della cella,
  che il nucleo non ha: la nota dice che restano.
- 2026-11-15 · manutenzione · `origin/main` (222c6d476, con N6 #302) entra nella
  lavagna in codice. Le operazioni del Lazo di N6, `move_strokes` e
  `restyle_strokes`, entrano in `spec::OPS` (con esempi, nella guida, nella
  descrizione MCP di `fub_canvas_apply` e in `mcp-server.md`) e in
  `CanvasOp::name`: R6 e `ogni_variante_ha_la_sua_voce` vogliono ogni variante
  nello schema. Per `dx`, `dy`, `size` e `aspect`, che N6 legge come numeri con
  la virgola, lo schema ha un tipo nuovo, `float`; il `color` di
  `restyle_strokes` resta `text` (`#rrggbb` lo controlla la compilazione, come
  in N6), così `validate` e serde dicono la stessa cosa · le operazioni restano
  quelle di N6, senza cambiarne la forma; lo schema le descrive com'è.
- 2026-11-15 · manutenzione · R7 dopo N6: N6 entra in `merged` e le sue voci
  hanno i `gui` veri al posto dei `plan` (menu, tasti, appunti, e gesti nuovi
  in `GESTURES`); le voci di main e N4 che la GUI di N6 ha rifatto (il colore,
  Allinea e Distribuisci in un menu, Disponi, Collega…) dicono i loro id nuovi;
  due voci nuove, `N6.text.style` (la misura e l'allineamento, T92) e
  `N6.clipboard.cut`. `parity.test.ts` monta anche `p1`, la nota `n1` (nuova in
  `board.json`) e lo strumento Penna, con le note e le parti finte, e conosce
  `Mod+G` · senza, R7 non vede i comandi che le voci di N6 dichiarano, e il
  pulsante delle penne di N4 esiste solo con la Penna.
- 2026-11-15 · manutenzione · Una sola regola di misura dell'inchiostro:
  `InkFit::of(node, anchor, aspect)` in `ink.rs`, con la proporzione del
  contenuto di N6 (T39, T98); `ops.rs` (il `Fit` privato di N6, con i suoi
  `scales` e `SCALED_EXTENSIONS`) la usa, e la riga doppia esce dal registro
  di `a_named_rule_is_declared.rs`. La lettura dell'inchiostro (`describe/ink.rs`,
  T17) la usa senza proporzione, che non sa; per le ancore `page` e `cell` di N6 fa come le
  operazioni sui tratti (il nucleo non sa dove la pagina o la cella sta nella
  scheda): il tratto conta nella riga dell'outline ma non nel riquadro, e in
  `ink_read` porta `anchor` coi punti nelle unità dell'ancora · senza, i punti
  di una pagina PDF sembrerebbero della scheda. T19 può ridefinirlo.
- 2026-11-15 · manutenzione · `CanvasColor::Unknown` di N6 (un colore che Fub
  non conosce): l'outline lo scrive com'è, la forma breve non lo scrive (la
  scheda va nella forma intera), l'anteprima la disegna grigia come la tela ·
  il colore del file non si perde nella lettura, e fa il giro di `code` →
  `compile` → toppe intero (test `an_unknown_colour_survives_the_round_trip`);
  lo rifiuta solo `check_colors` della scrittura di una sessione che non l'ha
  letto, come il vettore 31 di N6.
- 2026-11-15 · manutenzione · Dopo il merge `docs/reference/canvas-ink.md` era a
  667 righe (tetto 550): la sezione «In codice» (T16–T17) va in una pagina sua,
  `docs/reference/canvas-ink-code.md`, con un rimando in `canvas-ink.md`, la voce
  in `docs/map/pagine.md` e i link di `canvas-code.md` e `canvas-operations.md`
  aggiornati. T18 e T19, che il piano manda a «In codice» di `canvas-ink.md`,
  scrivono in `canvas-ink-code.md` · il codice batte il piano sui tetti, e la
  parte in codice dell'inchiostro è un argomento suo, come le ancore di N6.
- 2026-11-15 · manutenzione · Il registro di `main` aveva perso, con #302, la
  testata giusta (presa da `piano/fub-pre-alpha`, 7a2f5483b) e quattro voci
  (N4 T23a del 2026-11-13; la PR #298, il riallineamento di T25 e la prova con
  Obsidian di T24 del 2026-11-14): qui ci sono tutte.
- 2026-11-13 · N6 T20a · L'orchestratore aggiunge il task del gesto che perde
  il rilascio. Perché: T20 ha visto la lavagna ferma in uno spostamento mai
  chiuso (nessuna scheda viva) quando il rilascio non arriva, e nella vita
  vera il rilascio si perde con un cambio di finestra a metà gesto; la regola
  di autonomia del 2026-11-13 lascia all'orchestratore le scelte tecniche.
- 2026-11-13 · N6 (merge di `main` fino a 05437b3db) · Dopo il merge `docs/reference/ipc-contract.md` era a 565 righe (tetto 550) e `docs/architecture/ink-and-tools.md` a 455 (tetto 450). Invece di comprimere, le parti di N6 hanno una pagina loro: «Depositare un file» (T3) va in `docs/reference/resource-write.md`, con un rimando nella sezione omonima del contratto (il commento di `host/ipc.ts` resta vero); «Lo strato della lavagna» e «Come lo usa la lavagna» vanno in `docs/architecture/ink-on-canvas.md`, con un rimando in `ink-and-tools.md`. Entrambe in `docs/map/pagine.md` · Perché: il codice batte il piano sui tetti delle pagine, e una pagina per argomento resta leggibile anche quando N6 aggiunge altro.
- 2026-11-11 · N6 T89/T100 · la prova del pigro ha trovato che il doppio clic nel vuoto metteva la scheda al centro e solo scelta: l'orchestratore l'ha corretto da sé (T100, 4ee8c904b, una riga: `#placeText` come il doppio tocco) invece di passarlo al pianificatore; corretto anche `components.e2e.test.ts` (la spia di `getContext` che chiamava sé stessa) · Perché: `canvas-view.md` diceva già il comportamento giusto, la correzione è una riga con un test rosso prima e verde dopo; aprire un task per il pianificatore costava più del lavoro.
- 2026-11-11 · N6 T99 · in revisione l'orchestratore ha chiesto al coder di togliere il lettore dei titoli Markdown scritto in `excerpt.ts` (il terzo nel client, con `headingOffset`): la copia delle sezioni usa il sommario del provider (`documentOutline`, byte dei titoli) e l'abbinamento delle chiavi del selettore delle parti · Perché: i titoli sono del provider Markdown; con due regole la scheda poteva mostrare una sezione (anche un titolo col trattino sotto) che la copia diceva sparita. `headingOffset` di `state/card-editors.ts` resta: fuori da N6, da segnalare.
- 2026-11-11 · N6 T77 · integrato (merge 74001bf2d); l'orchestratore scrive T99 con gli avanzi di T70 (già promessi qui), di T77 (un solo `cardTarget`, il salto in Indietro) · Perché: piccoli pezzi che toccano `engine.ts`, insieme in un task dopo T98 invece che sparsi; l'ispettore della shell nello spazio Semplice resta fuori perché vuole un contratto della shell.
- 2026-11-11 · N6 T39 · integrato (merge 678bd2093). L'orchestratore aggiunge T98: il nucleo non conosce la proporzione del contenuto, e col Lazo un tratto su una scheda d'immagine o PDF ridimensionata con un'altra proporzione si sposta male · Perché: è un difetto vero lasciato da T39, che tocca il nucleo e l'operazione: un task suo, dopo T39, invece di allargare T39.
- 2026-11-11 · N6 T61 · integrato. Alt+← e Alt+→ vanno alla scheda vicina solo col fuoco su una scheda: la lavagna prende il tasto (preventDefault + stopPropagation) e Indietro non parte, anche se da quella parte non c'è niente (lo dice la regione viva); sulla lavagna senza una scheda a fuoco, e fuori, restano `shell.pane.back`/`forward` (T56). Altri scostamenti accettati: i comandi `canvas.nudge.<direzione>.fine` (Alt+Maiusc+frecce, 1 px) in `chrome/commands.ts`, che possiede i tasti; le schede `role="article"` (axe non ammette `group` su un `article`); il percorso Tab di `bench/a11y.mjs` segue le applicazioni che spostano il Tab sui loro figli; i docs in `canvas-view.md`, perché `canvas-cards.md` è al limite delle righe; nelle schede non attive i pulsanti interni si raggiungono dopo Invio. Le 6 baseline delle scene nuove arrivano dal runner · Perché: il piano dice «Alt da solo va alla scheda vicina»; un tasto ha un proprietario per contesto, come un editor di testo a fuoco tiene i suoi tasti.
- 2026-11-11 · N6 T63 · integrato. Prima il tasto laterale della penna cancellava sempre; ora segue `canvas.pen_button`, e il valore di serie `radial` apre il menu: chi lo usava per cancellare sceglie «Cancella» nelle Impostazioni. Il Testo nel menu ha l'icona `canvas-text`, non `fmt-text` del prototipo; a sud-ovest il Nero, perché il Blu di adesso sta nel mezzo · Perché: è la regola di F10 del piano, e le icone della lavagna sono quelle della colonna.
- 2026-11-11 · N6 T60 · integrato. Nel `.canvas` la ricerca ignora maiuscole e accenti (`resolutionKey` di `rules/mirrored.ts`); il contenuto delle note passa da `searchExpression`, che ignora le maiuscole ma non gli accenti: «citta» trova «città» in una scheda di testo e non in una nota. Resta così finché la ricerca del vault non cambia (è dell'indice, fuori da N6). Scrivere non muove la vista: il primo Invio va al primo risultato · Perché: la regola del piano («come la ricerca del vault») vale per le note; per il testo della lavagna si riusa la chiave di risoluzione che il client ha già.
- 2026-11-11 · N6 · fuori piano, coder Haiku: il nome di una scheda di testo è la prima riga senza i segni del Markdown (`card-name.ts`, `textCardName`), una regola sola per la testata del menu, l'avviso del Lazo, l'etichetta della penna, il titolo da lontano e l'ispettore (tre copie prima) · Perché: «Ora fa parte di # Idee» e «Un **appunto**» da lontano si leggevano male.
- 2026-11-11 · N6 · fuori piano, coder Opus: la nota ferma tiene la resa. La causa era la porta della shell (`document-controller.ts`), che attacca alla `life` il teardown di `mountMarkdown`, e quello svuota il contenitore; nuova opzione facoltativa `keepOnTeardown` di `MarkdownMountOptions`, passata solo dalla scheda di nota (gli altri consumatori svuotano come prima) · Perché: `note.ts` era già giusta, il difetto stava nella montatura condivisa; le altre specie di scheda non l'hanno.
- 2026-11-11 · N6 T54 · integrato. Il titolo grande scala con `--canvas-detail-zoom`, scritto solo a fine gesto, invece di `--canvas-zoom` del prototipo: durante il gesto niente si rimpagina; a riposo è uguale. Il blocco usa il colore come `background` (nel codice non c'è `--canvas-paper` né l'anello `::after` del prototipo). Visto nelle foto: le note `still` sono riquadri vuoti, perché `cards/note.ts` chiudendo `contentLife` perde la resa che il suo commento dice di tenere; si corregge fuori piano nel proprietario (`note.ts`) · Perché: al fit di una lavagna grande (0,15–0,35) le note sarebbero tutte bianche.
- 2026-11-11 · N6 · fuori piano, coder Opus: in `patch.rs` le toppe `ink` vicine sullo stesso livello si applicano leggendo e riscrivendo il livello una volta (`ink_run`); 2000 tratti spostati: compile 4,35 s → 17 ms, commit 4,29 s → 12 ms, annulla 4,24 s → 13 ms; `tests/ink_runs.rs` confronta 600 serie casuali con l'applicazione di prima (stesso testo o stesso errore con lo stesso `index`) · Perché: la fluidità viene prima, e il contratto delle toppe non cambia. Resta da misurare nella WebView il ridisegno del client dopo lo spostamento (~120 ms in jsdom).
- 2026-11-11 · N6 T86 · Integrato il Lazo. Fuori dal Tocca, accettati: `ink-paint.ts`, `icon-names.json` (l'icona) e la regola `ops.rs::scales` dichiarata in `a_named_rule_is_declared.rs` (porta in Rust `inkFitMode`, con gli stessi vettori `canvas-ink-fit/`). Niente prototipo per il lazo in azione: la barra dei tratti riusa le classi del menu della penna. Da fare dopo, come task a parte: in `patch.rs` ogni toppa `ink` rilegge e riscrive tutto il livello (O(n²): 2000 tratti spostati ~7,7 s, anche `erase_strokes`); le toppe consecutive dello stesso livello vanno applicate in un passaggio. Il nome «# Idee» nell'avviso viene da `cardMenuName`, come l'etichetta di T69 · fonte: report del coder, revisione dell'orchestratore.
- 2026-11-11 · N6 T42 · integrato; la domanda del coder (un accessore del motore della griglia per la formula, al posto della lettura dalla barra nascosta) diventa il task T97, dopo il porto di `grid/engine.ts` del piano griglia; la cella che esce dalla vista nelle righe bloccate è del motore e c'è già nel riquadro: issue all'utente, non in N6 · Perché: si corregge la causa nel proprietario, e `grid/engine.ts` ha conflitti aperti con la griglia.
- 2026-11-11 · N6 · fuori piano, coder Haiku: il bundle d'avvio non porta più la lavagna (la CI era rossa dal 2026-11-10 sulla guardia «un componente che si può spegnere arriva all'avvio»); chiavi, valori di serie e lettura pura delle impostazioni `canvas.*` passano in `src/rules/canvas-settings.ts`, `editors/canvas/preferences.ts` le riesporta · Perché: la radice era un import statico di `preferences.ts` da `document-controller.ts` e `canvas-intake.ts`; un modulo neutro taglia lì senza import dinamici né cambi di tempi.
- 2026-11-11 · N6 T57 · il lavoro del ramo `wip/n6-t57` era finito: l'orchestratore lo integra da sé (cherry-pick sulla punta di N6 dopo il merge di `main`, check rapido verde) invece di passarlo a un coder solo per rilanciare il check; il lampo della scheda raggiunta usa l'accento · Perché: stesso risultato, un worktree e una compilazione in meno sul PC dove l'utente lavora.
- 2026-11-11 · N6 T45 · integrato con T45b (la parte della shell, decisa dall'orchestratore dopo il report di T45): `#page=N` arriva alla pagina del PDF accanto, il riquadro vicino che mostra già il documento si riusa (`BesideOptions.reuse`, solo da `openPathBeside`: `fub://open`, l'esplorazione e i wikilink dividono come prima), un frammento che non arriva apre in cima e lo dice; il punto dal cursore della scheda e il menu dell'editor nella scheda passano dopo T97 · Perché: senza la pagina e il riuso «allo stesso punto» non era vero, e il punto dal cursore tocca i file della griglia che aspettano il suo porto.
- 2026-11-11 · N6 T65 · Ctrl+. (`Mod-.`) sulla lavagna come nel disegno (`draw.bare`, D8): stesso tasto, stesso significato, `data-bare` sulla superficie; vale solo dentro l'editor che ha il fuoco, quindi i due non si sovrappongono · Perché: un tasto per una funzione in tutti gli editor, ed è ciò che il prototipo T26 approvato mostra.
- 2026-11-11 · N6 T65 · integrato. Fuori dal Tocca, accettati: `engine.ts` (il montaggio, `data-bare`, il navigatore), `chrome/commands.ts` (il comando `canvas.bare`), le due pagine di `docs/reference/`. Chiudere l'ispettore della shell nello spazio Semplice vuole un contratto della shell che oggi non c'è: resta aperto, da fare come task a parte · fonte: report del coder, foto del banco a 700 px confrontate col prototipo.
- 2026-11-11 · N6 T64 · integrato. Fuori dal Tocca, accettati: `ink-layer.ts` (l'opzione `fingerWrites`), `chrome/icons.ts` e `icon-names.json` (l'icona), `structure.css` (le regole di `.canvas-rail-finger` accanto a «Completo»). Il palmo senza penna vicina che conta come secondo dito resta così: riconoscerlo è di N4 (`ink/`). «Il dito scrive» fra i comandi (Ctrl+/) va nel prossimo task che tocca `chrome/commands.ts` · fonte: report del coder, foto del banco.
- 2026-11-11 · N6 T70 · integrato, con «Il dito scrive» nel catalogo dei comandi (aggiunta dell'orchestratore). Fuori dal Tocca, accettati: `chrome/commands.ts` e il suo test, due test che usavano `onCreateNote`, le pagine di `docs/`. «Sostituisci il file…» nell'ispettore, la sezione in «Copia il testo qui» e il test di `canvasFreeName` vanno in un task di rifinitura dopo T92 · fonte: report del coder, lettura del diff di `document-controller.ts`.
- 2026-11-11 · N6 T78 · integrato dopo una correzione chiesta in revisione: la barra del taglio era dentro la scheda e scalava con lo zoom (a 35% non si premeva) e usciva dalla vista dopo una rotazione; ora sta come la barra della selezione, a misura fissa e sempre in vista. Fuori dal Tocca, accettati: `chrome/commands.ts`, `chrome/selection-bar.ts` (la posa sotto) coi loro test, `docs/reference/canvas-parts.md` · fonte: foto del banco a 1280, 700 e zoom 32%.
- 2026-11-10 · n6 · T51 integrato: «Raggruppa» diventa il comando `canvas.group` (Ctrl+G); «Collega» con tre o più schede è spento col perché, anche se il prototipo lo mostra acceso · Perché: una barra che chiama comandi del catalogo resta una sola strada (tasti, menu, ricerca); collegare venti schede non ha un significato unico, e un pulsante spento che dice perché è più chiaro di uno che indovina.
- 2026-11-10 · n6 · Le differenze di T41, su richiesta dell'utente («la soluzione più pulita e di qualità più alta, anche se ci vuole più tempo»): gli stati del salvataggio, la bozza ritrovata, la rinomina e i due punti aperti di T40 vanno nel task nuovo T96, che li prende dalla sessione e dalla banda, senza copie; la sola lettura segue la nota e non la lavagna (una lavagna che non si scrive non toglie la scrittura di una nota che si scrive); l'anello e la pillola vanno in T22. Restano come sono: il tasto centrale sposta la vista senza uscire dalla scrittura (si scrive, si guarda accanto, si continua); niente numeri di riga nella scheda (come la trasclusione del piano dell'editor); la barra di formato solo con `fub.formatting` (una funzione spenta non ne rende obbligatoria un'altra); `data-option="format"` è solo un nome · Perché: la scheda e il riquadro sono la stessa sessione e devono dire le stesse cose; ogni altra scelta dà più libertà o segue un'architettura che c'è già.
- 2026-11-10 · n6 · T41 integrato: la nota si scrive nella scheda con l'editor Live vero, sulla stessa sessione del riquadro; le differenze (stati ridotti, niente avviso di bozza, anello solo su `[data-card-editing]`) aspettano T22 e T44; le pagine `canvas-input.md` e `canvas-cards.md` superavano 550 righe, quindi muoversi, griglia, navigatore e «Riaprire dove eri» vanno in una pagina nuova, `canvas-view.md` · Perché: la regola delle 550 righe è un controllo di CI, e quei capitoli parlano tutti della vista.
- 2026-11-10 · n6 · L'utente sceglie (a) per la griglia di T71: i punti si vedono ogni 32 unità, la griglia resta accesa di serie, l'aggancio resta di 8; task T95, fatto dall'orchestratore · Perché: lo sfondo resta calmo come nel prototipo e la griglia si scopre da sola; le guide verdi restano (l'utente non ha chiesto altro).
- 2026-11-10 · n6 · T71 integrato con guide d'accento e punti della griglia ogni 8 px, accesi di serie come dice il piano; l'aspetto (densità dei punti, griglia accesa di serie) è chiesto all'utente perché il prototipo T26 non lo mostra · Perché: è una scelta visibile su ogni lavagna, e il prototipo approvato ha lo sfondo liscio.
- 2026-11-10 · n6 · L'utente sceglie (a) per il tratto libero negli appunti lasciato fuori da T68: un campo `fub:ink` alla radice della forma, versione sempre 1; task nuovo T94, dopo il lazo (T86) · Perché: è la stessa forma del livello della radice del `.canvas`, e chi non conosce il campo lo ignora senza rompersi.
- 2026-11-10 · n6 · L'utente sceglie (a) per il doppio clic su una scheda mancante o illeggibile (diagnosi di T91): «Ritrova…» o «Apri» al posto del campo del percorso; task nuovo T93 · Perché: il campo del percorso lì non aiuta, i pulsanti di T16 dicono già che cosa fare.
- 2026-11-10 · n6 · T74 integrato: il selettore va sotto la scheda dove a destra non c'è posto, la lista non è virtualizzata, le sezioni si scrivono nell'ordine della nota · Perché: sotto è la variante approvata a 700 px; `kit/list` non virtualizza e 300 righe reggono; l'ordine della nota è quello che la scheda mostra.
- 2026-11-10 · n6 · T56 integrato: Alt+← e Alt+→ restano di `shell.pane.back`/`forward`, che chiedono prima alla lavagna e poi passano alla cronologia del riquadro · Perché: un tasto, un proprietario; un secondo comando sulla stessa chiave avrebbe litigato col registro dei tasti.
- 2026-11-10 · n6 · T59 diviso in due passate (opzione c): prima l'ispettore con una porta finta, poi, dopo T69, tre metodi pubblici del motore (`selection()`, `doc()`, `commitPatches()`) e il cablaggio nella superficie; «Avanzate» resta dentro «Scheda» come nel prototipo · Perché: il motore era in mano a T69 e T53; un commit e un annulla passano da `#commit`, senza una seconda strada per scrivere.
- 2026-11-10 · n6 · T72: «Spargi le pagine…» resta accesa finché un PDF non si è rivelato illeggibile, poi si spegne col perché; la soglia della conferma (200) conta le pagine scelte · Perché: il menu si costruisce senza aspettare pdf.js, e la conferma serve a non creare troppe schede, non a giudicare il file.
- 2026-11-10 · n6 · T91 aggiunto al piano dopo il collaudo dell'area 12, e fatto: i gruppi stanno sempre sotto i fili, le prese di riattacco sopra i punti, la scheda PDF chiude il task di pdf.js 6 · Perché: erano difetti visti sulla 1432; l'ordine del file decideva se un gruppo copriva i fili, e un gruppo sotto è ciò che la persona si aspetta.
- 2026-11-10 · n6 · L'utente sceglie (a) per la misura e l'allineamento del testo lasciati fuori da T50: un task nuovo, T92, con un campo `fub:text` accanto a `fub:ink` e `fub:parts` · Perché: il formato resta JSON Canvas, che Obsidian legge, e il campo nuovo sta fra quelli che gli altri programmi conservano o ignorano.
- 2026-11-10 · n6 · L'utente approva i prototipi T27 (la modifica) e T28 (gli estratti) con le varianti consigliate, sapendo che cambieranno più avanti · Perché: sbloccano T41–T46 e T74–T78.
- 2026-11-10 · n6 · T55: Nascondi e Mostra il navigatore sono due comandi del catalogo, non una spunta in un menu Vista che non c'è; i tratti d'inchiostro non contano per i bordi della mappa · Perché: esiste solo ciò che si può usare, e la mappa delle schede resta leggibile.
- 2026-11-10 · n6 · T69: il bordo del tratto in corso è fatto di quattro lati sulla scena e l'etichetta vive nella vista, in coordinate dello schermo; `#render` non toglie `.canvas-ink-frames` né la cornice della scelta di T66 · Perché: il contorno sulla scheda ridipingeva tutta la scena di S8 e creava nodi a ogni tratto; così S8 resta come prima.
- 2026-11-10 · n6 · T53: l'inerzia dopo uno spostamento viene solo dal dito, non dal
  touchpad; + e − e lo zoom della banda non volano, volano i salti (0, Maiusc+1, Maiusc+2).
  · Perché: il touchpad arriva come rotella e la tela non lo distingue dal mouse; un'inerzia
  nostra raddoppierebbe quella del sistema. I passi piccoli col volo sembrano lenti.
- 2026-11-11 · N4 T23 · La seconda misura non chiude la voce del cancello:
  174 ms a penna sul foglio vivo (meta 33), 47 fotogrammi lunghi su 215, di cui
  11 col tratto in movimento, 10 al rilascio e 26 senza evento del puntatore;
  con la GPU sullo schermo vero il numero non scende (168, 180 ms). Come dice
  T23 serve un task prima di T25 che profili il disegno della scheda viva
  sotto la scia e il commit del tratto; il limite degli agenti non prevede un
  pianificatore per N4, quindi la forma del task si chiede all'utente.
  Per N6: al fit della lavagna di S8 (zoom 0,33) la scheda del foglio resta un
  segnaposto, perché `LIVE_ZOOM_MIN` è 0,35; S8 ingrandisce fuori dalla misura
  · fonte: `docs/misure/lavagna-inchiostro-foglio-2026-11-11.md`.
- 2026-11-09 · N4 T15 · Nessun task prima di T23 per i 205 ms a penna e
  gli 879 ms alla posa della scheda (S8, caso simile, Xvfb in software).
  Perché: la posa costa perché `#render` rifà tutte le schede, e N6 T11 la
  rende a chiavi prima di tutto il resto; una correzione qui andrebbe
  buttata. Il ridisegno sotto la scia pesa per la tabella di testo, che T23
  sostituisce col foglio vivo. T23 rimisura dopo N6 T11 e, se resta oltre
  33 ms, si chiede al pianificatore un task prima di T25, come dice T23.
- 2026-11-09 · N4 (PA T2, fusione di `main`) · `operation.ts` è quello di
  `main` (le toppe le applica il nucleo in WebAssembly) con i tipi della
  toppa `ink` e i costruttori `addStrokePatch`, `eraseStrokePatch`,
  `eraseStrokePatches`; `inkStep` e la copia TS se ne vanno, come diceva
  T17. Le prove dei costruttori, di `ink-record` e dei 28 vettori
  dell'inchiostro leggono e scrivono col nucleo (`openCore`,
  `openCoreNow`); una toppa illeggibile il nucleo la rifiuta come
  `request`, non `invalid` come la copia TS. L'ADR dell'inchiostro diventa
  la 0241 (la 0238 è di `main`, la 0239 di K5, la 0240 di `main`); i
  vettori `ink-*` delle toppe vanno da 87 a 103, dopo gli 86 di `main`, e i
  test dei vettori li ordinano per numero; `fub-canvas-wasm` dà `kind` ai
  due errori nuovi (`UnknownStroke` con `id`, `ForeignLayer`) · è la
  fusione più piccola che lascia verdi i due lati; `ink_layers` nel
  `.wasm` e la fine di `readInkLayers` restano a T17.

- 2026-11-10 · n6 · T66: la cornice di più schede scelte (non disegnata nel prototipo
  T25) è tratteggiata d'accento come il fantasma del rilascio, e i gruppi tengono le
  maniglie anche se il prototipo non le mostra. · Perché: il piano chiede la cornice, e
  senza maniglie un gruppo non si ridimensiona più; il linguaggio è quello già approvato.

- 2026-11-10 · n6 · T58: «prima i gruppi» resta alla lettera, e la regola
  «più di metà» vince sull'esempio del prototipo. · Perché: è quello che
  dice il piano, l'ordine serve anche al lettore di schermo (T61) e una
  regola scritta si prova; l'esempio del prototipo cadeva proprio sul
  confine della metà.

- 2026-11-10 · n6 · T62: «Aggiungi file…» col selettore del browser
  (`<input type="file">`) invece di `host/dialog.ts`. · Perché: il deposito
  vuole dei `File` come un rilascio, `pickFile` dà un percorso solo; lo fa
  già «Importa file…» dell'esplora, quindi non è una strada nuova.

- 2026-11-10 · n6 · T15b: «Fanne una copia» si offre anche quando il
  deposito si ferma a metà, per i file riusati prima dell'errore. · Perché:
  quelle schede nascono come nel deposito riuscito, e negare la copia solo
  perché un altro file è stato rifiutato lascerebbe la persona senza modo
  di separarle.

- 2026-11-10 · n6 · T47 integrato senza il caso del colore sconosciuto, che
  diventa T47b (sul nucleo); tolto il vecchio selettore dei colori della
  barra di N4. · Perché: il rifiuto viene da `validate_color` del nucleo,
  fuori dalla riga «Tocca» di T47; il colore resta raggiungibile dal menu e
  dalla riga delle opzioni con la stessa lista, quindi un secondo selettore
  diverso sarebbe un doppione.

- 2026-11-10 · n6 · T32b integrato con il ricordo di `reuse` tenuto da
  `host/ipc.ts`, fuori dalla riga «Tocca». · Perché: è l'unico chiamante
  di `writeResource` con la vita di una finestra; un globale di modulo
  non si potrebbe azzerare nei test.

- 2026-11-10 · n6 · T17 integrato con l'avviso di «Togli» senza stile suo
  e Ctrl+] che sulla tastiera italiana non si fa. · Perché: nessun file
  della pelle era nel task (lo stile arriva con T22/T89), e cambiare un
  tasto del catalogo è una scelta che il piano non ha fatto: resta scritta
  per chi rivede i tasti.

- 2026-11-10 · n6 · T73 integrato: `fub:parts` ha un lettore TypeScript in
  proprio accanto a quello Rust, tenuti uguali dai vettori comuni; ADR
  0242. · Perché: le schede leggono il campo senza aspettare il `.wasm`,
  e i vettori scritti a mano sono la prova del formato pubblico; il
  numero dell'ADR va ricontrollato quando N4 e N6 arrivano in `main`.

- 2026-11-10 · n6 · T34 integrato; la banda di T52 segue subito
  `canvas.drop_folder` (correzione dell'orchestratore), e l'avviso della
  cartella esclusa uscirà a ogni deposito in una cartella esclusa (in
  T32b, che tocca lo stesso file). · Perché: banda e deposito devono dire
  la stessa cartella; e un avviso solo la prima volta tacerebbe proprio
  quando la cartella cambia verso una esclusa.

- 2026-11-10 · n6 · T52 integrato: la banda dice la cartella dove il
  deposito scrive davvero oggi, non quella che `canvas.drop_folder`
  prometterà con T34. · Perché: una banda che dice una cartella sbagliata
  inganna; T34 cambia il deposito e `dropFolderOf` insieme.

- 2026-11-10 · n6 · T50 integrato senza misura e allineamento del testo,
  in attesa della risposta dell'utente. · Perché: servono un campo nuovo
  nel `.canvas`, formato che leggono altri programmi (Obsidian): è fra le
  cose che si chiedono sempre.

- 2026-11-10 · n6 · T32 diviso in T32 (il riuso chiesto all'host, fatto) e
  T32b («Fanne una copia» con la scheda ripuntata, e il ricordo della
  seduta per l'host senza `reuse`), stesso «Fatto quando». · Perché:
  l'azione richiede una porta in `engine.ts`, che T32 non poteva toccare
  e che T50 e T52 stavano cambiando; T32b parte dopo di loro. Fino ad
  allora, sul ramo, un file già nel vault non si ricopia dalla lavagna.

- 2026-11-10 · n6 · T40 integrato: le battute di una scheda passano dal
  registro delle superfici della finestra (`onChange` con un id
  `card-editor:<n>`) e la porta le smista, invece di un registro a parte.
  · Perché: una sola strada per le modifiche, la stessa dei riquadri;
  i due casi rari della rinomina e di `release` diretto restano scritti
  nello `Stato:` per T41, che è il primo a usare la porta.

- 2026-11-10 · n6 · T49 integrato: la colonna degli strumenti affianca la
  barra di N4 invece di toglierla subito, e la sola lettura spegne tutti
  gli strumenti che scrivono. · Perché: il menu della penna e le azioni
  della barra hanno già i loro task (T50, T51), e spostarli qui avrebbe
  rifatto il loro lavoro; spegnere e non nascondere segue il prototipo
  approvato.

- 2026-11-10 · n6 · T31 integrato: il riuso è un parametro esplicito del
  trait `ResourceWrite` (non un default nascosto), e il client rifà il
  deposito senza `reuse` quando l'host risponde `bad_args`. · Perché: la
  forma deve dire sempre che cosa fa un deposito, come `expected`; e un
  host di prima rifiuta il campo che non conosce: per lui è un «non so»,
  e nel dubbio si scrive.
- 2026-11-10 · n6 · T48 integrato. (1) I tasti valgono solo coi
  modificatori scritti, anche se Ctrl+Maiusc+A e Alt+frecce smettono di
  fare ciò che facevano. (2) «Entrare e uscire», «La rotella» e «Comandi e
  tasti» passano da `canvas-cards.md` a `canvas-input.md`. · Perché: (1)
  un tasto con un modificatore in più è un altro tasto, e Alt+← è
  Indietro dello Scrittoio (ADR 0223); (2) con T35 e T48 la pagina era a
  573 righe su 550, e quelle tre sezioni parlano della tela, non dei
  renderer.
- 2026-11-10 · n6 · T35 integrato così com'è: anche in `pan` le righe e
  le pagine della rotella si convertono in pixel. · Perché: un mouse che
  manda righe spostava la lavagna di pochi pixel a scatto; la conversione
  è la stessa della lavagna del grafo.
- 2026-11-10 · n6 · T30 integrato: l'impronta calcolata da «lo stesso
  contenuto» si registra con un append fuori dal lucchetto del workspace,
  dopo aver riosservato il file e riletto la coda, invece di rientrare
  nella custodia come diceva il piano. · Perché: è la stessa disciplina
  che `EntryStore::store` già segue (0067) per un dato ricostruibile; il
  caso peggiore è un'impronta persa o una voce vecchia, che la prossima
  scansione rifà, mai una risposta sbagliata (i byte decidono sempre).
- 2026-11-10 · n6 · T33 integrato: il campo «Strumenti della colonna» usa
  le caselle a chip della skin (come `draw.toolbar`), non le caselle
  grigie del prototipo, e a valore vuoto mostra accesi i sette strumenti di
  serie. · Perché: `.setting-features` è condiviso con `draw.toolbar`,
  l'esclusione della sincronizzazione e gli indirizzi permessi; cambiarlo
  per una riga li cambierebbe tutti, e il pannello deve avere un solo
  aspetto per le liste. Le caselle accese dicono che cosa c'è davvero.
- 2026-11-10 · n6 · T36 integrato: la vista ricordata si applica quando
  arriva, ma solo a ciò che nessuno ha cambiato dall'apertura (camera,
  scelta); se la lettura fallisce non si scrive fino alla prossima
  apertura. Le rinominate ripartono dalla vista intera e lasciano una
  chiave orfana: la shell non porta gli stati di vista con il nome. ·
  Perché: lo stato si legge in modo asincrono e non deve coprire un gesto
  dell'utente né uno stato di un'altra versione; spostare gli stati con il
  nome è lavoro della shell, fuori da T36.
- 2026-11-10 · n6 · T33: (1) `canvas.toolbar` si registra in
  `panels/settings.ts` come `draw.toolbar`, con le caselle del prototipo
  approvato (il piano diceva che il pannello disegna le righe da sé, ma per
  le liste serve la registrazione). (2) Un `canvas.drop_folder_path` che
  non vale (vuoto, `..`, assoluto, dentro `.fub/`) vale `Allegati`, il
  valore di serie della chiave; il testo approvato della riga non cambia,
  e a dire dove sono andati i file ci pensa la notifica di T34. T34
  aggiornato: la cartella delle note solo se la pulizia svuota il percorso.
  Perché: fedeltà al prototipo approvato, e una regola sola per il valore
  che non vale (quella di ogni impostazione: vale quello di serie).

- 2026-11-10 · n6 · T16: se il file torna o la scheda cambia mentre
  «Ritrova…» è aperto, la scelta si scarta. Perché: regola di CLAUDE.md,
  un risultato vecchio non sovrascrive lo stato nuovo; il file tornato
  rimonta già la scheda da sé. Primo task di un Haiku a effort xhigh:
  diff pulito, un commento vecchio in `cards.ts` sistemato da me.

- 2026-11-10 · n6 · T14 provato in un Chromium vero (link non seguiti
  fuori dalla scheda attiva, Ctrl+clic li segue, rotella dentro e fuori,
  Esc, visore dell'immagine, «Apri»): un difetto, corretto prima di
  chiudere (il fuoco andava al link e non alla scheda). Perché: i test di
  jsdom non vedono il fuoco vero; la prova nel browser sì.

- 2026-11-10 · n6 · T15 integrato senza il caso «l'host rifiuta un file a
  metà»: va al task nuovo T15b, dopo T32 e T34. Perché: serve un errore
  tipizzato in `canvas-intake.ts`, che T15 non poteva toccare e che T32 e
  T34 cambiano prima; farlo dopo di loro evita conflitti, e intanto
  l'errore si vede come prima (nessuna scheda nasce, i file copiati restano
  nel vault). Ho anche rimesso al suo posto il commento di `isVaultPath`,
  spostato per sbaglio sopra `measuredImage`.

- 2026-11-10 · N6 · T14 integrato tenendo Ctrl+trascinare per spostare
  la lavagna (il piano diceva che Ctrl+clic «oggi aggiunge alla scelta», il
  codice invece sposta): Ctrl+clic senza movimento aggiunge o toglie dalla
  scelta, Ctrl+clic su un link lo segue · Perché: togliere uno spostamento
  che c'era è un cambio non chiesto; così valgono tutte e tre le cose. Una
  scheda ferma ha il contenuto `inert`: Ctrl+clic sui suoi link non li
  trova (solo le schede vive, cioè in vista, li seguono).
- 2026-11-10 · N6 · T13 integrato con gli scostamenti del coder: la
  scelta delle schede vive si rifà anche dopo ogni resa e con lo zoom da
  pulsanti e tasti; la lavagna conta nascosta se un antenato è `[hidden]` o
  `checkVisibility()` è falso (una vista nascosta con `visibility` o fuori
  schermo resta trattata come visibile: le schede in vista restano vive,
  niente si perde); la sezione nuova della pagina si chiama «Quando la tela
  cambia il modo», per non confondersi con «Schede vive e ferme» · Perché:
  ogni cambio di camera e di documento deve finire in una scelta nuova, e
  il caso scoperto costa solo memoria.
- 2026-11-10 · N6 · T29 integrato seguendo «Cosa fare» e non il «Fatto
  quando»: le misure di nascita si arrotondano a interi anche per PDF e
  immagini (PDF 360×509, non 512), e il test di T9 che le agganciava è
  riscritto; anche il rettangolo del gruppo resta coi lati interi, non
  multipli di 8. Superano il registro del 2026-11-02 («480×304»,
  «agganciate a 8 px») · Perché: è A-16 (le misure di nascita non si
  agganciano, le posizioni sì); il «Fatto quando» aveva contato solo il
  foglio.
- 2026-11-10 · N6 · T28 fatto, da approvare: `PLAN-ui/lavagna-estratti.html`
  con otto stati (selettore di nota e di PDF, blocchi, scheda-estratto,
  lettore, fonti, ritaglio, menu) e quattro note «Da decidere guardando»
  (consigliate: al rilascio, la testata con le parti, «Mostra tutto il
  file» nel menu, sotto la scheda a 700 px); una lavagna senza file dice
  una riga nella linguetta Fonti invece di togliere la sezione. · Perché:
  A-26 vuole la pagina prima di T74–T85; la quarta nota nasce dal caso
  limite dei 700 px, e una linguetta vuota senza parole sembrava rotta.

- 2026-11-10 · N6 · T12 integrato con due scostamenti accettati: `watch`
  delle schede ascolta `document_changed/removed/renamed` oltre agli
  `entry_*` (una nota cambiata manda solo `document_*`: col solo
  `entry_changed` la scheda non si rifarebbe mai), e `snapshots.forget`
  lo chiama `bootstrap.ts`, che tiene la cache · Perché: il piano diceva
  `entry_changed` pensando ai file senza formato; il comportamento chiesto
  (la scheda segue il file) vuole tutti e due.
- 2026-11-10 · N6 · prototipo T26 (`PLAN-ui/lavagna-impianto.html`)
  approvato con le varianti consigliate: la colonna del disegno con le
  tendine, il navigatore in basso a destra, l'ispettore chiuso la prima
  volta e poi come lo si lascia, sei strumenti nello spazio Semplice; il
  menu delle penne nella riga delle opzioni è solo da guardare · parole
  dell'utente: «accetto i tuoi consigli per tutte e 5». Perché: A-26, da
  qui T49–T65 possono partire quando le loro dipendenze ci sono.
- 2026-11-10 · N6 (A-15) · Riallineato a `piano/n4-inchiostro` @ bd38a567
  (N4 fino a T22 e T15, N3 dentro) prima di T11, con un merge. Conflitti:
  `PLAN.md` e `DECISIONS.md` restano quelli di N6; `i18n/catalog.ts` e
  `docs/README.md` prendono le due parti. Perché: A-15, T11 lavora sopra
  l'`engine.ts` di N4. Prove sul merge: `check.sh --rapido` verde (un
  rosso noto e instabile, `new-drawing.e2e`, verde da solo), vitest intero
  660 file / 11 620 test verdi.
- 2026-11-09 · N6 · prototipo T26 (`PLAN-ui/lavagna-impianto.html`) fatto,
  da approvare: l'impianto della lavagna copia i valori del disegno con
  classi `canvas-*` nuove (`editors/spatial/` non si tocca, K5); il menu
  delle penne di N4 passa nella riga delle opzioni; cinque note «Da
  decidere guardando», consigliate: la colonna del disegno con le tendine,
  il navigatore in basso a destra, l'ispettore chiuso la prima volta, sei
  strumenti nello spazio Semplice · Perché: T49–T65 aspettano la riga
  «Approvato» (A-26).
- 2026-11-04 · N6 · prototipo T25 (`PLAN-ui/lavagna-schede.html`)
  approvato con le varianti consigliate: titolo sopra la scheda (D-21 (a)
  confermata), gemelle con la luce calda, «Esc per uscire» nella testata,
  nomi delle impostazioni come frasi, notifica col percorso, colori come
  oggi (il filo non prende il colore) · parole dell'utente: «preferisco
  quella del piano originale. Mi piace il piano in schede della lavagna».
- 2026-11-03 · N6 · merge di piano/n4-inchiostro (509772da) in
  piano/n6-lavagna, come chiede A-15 prima di T11: PLAN.md resta quello di
  N6, DECISIONS.md tiene le voci dei due rami in ordine di data, PLAN-
  ui/lavagna-penne.html resta solo su N4; la PR #302 ora punta a
  piano/n4-inchiostro. · Perché: T11, T73 e gli altri task che usano fub-
  canvas-core e fub:ink hanno bisogno della base di N4.
- 2026-11-03 · N6 · le risposte dell'utente alle domande nuove: D-20 (a), i
  CSV in un piano suo che finisce con T88; D-21 (a), il titolo sopra la
  scheda, come Obsidian (da rivedere sul prototipo T25; N4 lo usa per il
  riquadro dell'inchiostro); D-22 (a), lazo e forme adesso sull'inchiostro
  di N4 · le consigliate, accettate dall'utente («ci sto»).
- 2026-11-03 · N4 · D-13 (a), nuova: il cursore dello spessore anche nei
  disegni e nei documenti, non solo sulla lavagna; il task lo scrive il
  pianificatore · parole dell'utente («si»): la stessa penna si usa allo
  stesso modo in tutta Fub.
- 2026-11-03 · N4 · terzo merge di `piano/n3-logica-in-rust` (fino a N3 T17
  e alla fusione di main con #303, `async-executor` 1.14.1) dentro
  `piano/n4-inchiostro`; PLAN.md resta quello di N4 e DECISIONS.md tiene le
  righe di tutti e due · senza main la versione ritirata 1.14.0 teneva rosso
  il controllo delle librerie, e N4 riceve main solo attraverso N3.
- 2026-11-02 · N6 · Le risposte dell'utente a D-1…D-19 (e merge-n3n4,
  ci-soglia): la v1 intera di `lavagna.md` (gli estratti di PDF aspettano
  PdfCraft); i file trascinati vanno dove dice un'impostazione della
  lavagna, che di serie segue quella delle note; «già nel vault» vuol dire
  lo stesso contenuto ovunque, con l'impronta come dato derivato, i byte
  provati uno per uno e dei limiti, e nel dubbio si copia; la pagina del PDF
  sta nello stato della vista; l'inchiostro si attacca alla pagina e alla
  cella; si scrive dentro le schede, sulla stessa sessione del riquadro; S9
  nasce accanto a S3; i sei colori e in più ogni colore esatto; il CSV
  aspetta il motore dei fogli (D-20); la rotella ha un'impostazione;
  Ctrl+clic apre un link; il foglio nasce 480×300; N6 va avanti sopra il
  ramo di N4 e si fonde dopo N3 e N4, con la CI completa e la revisione
  (T90). Restano D-20, D-21 e D-22 · l'utente ha risposto, e dove la
  risposta lasciava la scelta il piano ha preso la strada più sicura: nessun
  byte perso, nessun formato rotto, Obsidian vede la stessa lavagna.
- 2026-11-02 · N6 · T10: le porte della lavagna stanno in `state/canvas-
  intake.ts`. Dall'albero si tengono solo gli id che l'host conferma: una
  domanda sola a `existingDocuments` per tutte le voci, e per i file che
  l'indice dei documenti non conosce (immagini, PDF) una domanda
  `vaultEntries` per cartella invece di un `resourceOpen` per file; una nota
  non confermata si scarta. Dal computer ogni file passa da
  `depositOrReuse`; le notifiche («N file già nel vault, uso quelli», e la
  prima volta «Copiati in cartella/» con «Cambia cartella») dicono anche ciò
  che è stato fatto prima di un errore. `revealSetting` sceglie la scheda
  dalla chiave (permessi → Componenti, scorciatoie → Scorciatoie, il resto →
  Impostazioni) e apre un eventuale `<details>`. Resta in `engine.ts` (fuori
  da T10): se nessuna voce dell'albero è confermata e il trascinamento porta
  anche `text/plain`, nasce una scheda di testo. Perché: un trascinamento è
  un dato che chiunque può scrivere, e un file non si copia due volte.
- 2026-11-02 · N6 · T7: la scheda di foglio legge solo le finestre di celle
  in vista (al massimo 256×128, scorrimento a righe e colonne intere), riusa
  paintCell e le classi del foglio, chiude la sessione da ferma e a destroy
  una volta sola e non chiama mai applyGridBytes; Stale arriva come errore
  "conflict" e si riprova una volta. La copia: in produzione
  writeClipboardText scrive con navigator.clipboard, che non accetta
  un'attesa, quindi la selezione si allarga solo su celle già lette e Ctrl+C
  non scrive niente se ne trova una non letta (l'orchestratore ha rimandato
  indietro la prima versione, che copiava vuote le celle mai lette). In v1
  non mostra grafici, immagini, barre di dati, icone, commenti, riquadri
  bloccati né lo zoom; il bordo d'accento e «Esc per uscire» li disegna la
  tela (data-card-entered). Perché: una copia non deve mai contenere dati
  diversi dal file.
- 2026-11-02 · N6 · T9: le schede portate sulla lavagna nascono in griglia
  per righe (ogni colonna larga quanto la sua scheda più larga), ordinate
  per nome e poi per percorso, agganciate a 8 px e mai sotto 40; il foglio
  nasce 480×304 invece di 480×300 di D-11, perché 300 non è multiplo di 8;
  un'immagine senza misura nasce 480×360 (4:3); un PDF largo 360 con
  l'altezza della prima pagina (senza misura 360×480); un file Craft
  320×160. DROP_SNAP e DROP_MIN_SIZE copiano le costanti di engine.ts (che
  porta il DOM) e un test le tiene uguali. Perché: tutto ciò che nasce sta
  sulla griglia della tela.
- 2026-11-02 · N6 · T8: la scheda web non fa richieste da sé: mostra
  indirizzo e dominio, e l'anteprima solo con «Mostra l'anteprima» (una
  richiesta per clic); l'icona passa solo se è un data: di immagine raster
  (la regola di safeIcon delle note, perché isAllowedLink ammetterebbe icone
  http che farebbero rete); un'anteprima fallita resta sobria, col motivo
  nel suggerimento e il pulsante per riprovare; un indirizzo non valido non
  ha pulsanti. Tutte le schede dicono lo stato in data-card-state e la
  specie in data-card-kind (allineate dall'orchestratore: l'immagine usava
  data-state). Manca una chiave «Scarico l'anteprima…»: per ora «Apro…».
  Perché: una lavagna aperta non contatta nessun sito senza che lo si
  chieda.
- 2026-11-02 · N6 · T6: la scheda PDF disegna la pagina in un canvas fuori
  dal DOM e la copia in quello visibile (la cache chiude le immagini che
  scarta), larga scheda × zoom × densità, al più 2× la scheda; la parte in
  cache è snapshotPart("page-N", larghezza); la pagina di partenza viene da
  #page con pdfPageFromFragment di pdf-view.ts; PgSu/PgGiù/Home/Fine senza
  modificatori; un PDF rotto o cifrato dice «Non riesco a mostrare…». Da
  decidere in T12/T13: un cambio di zoom ridisegna solo se la tela chiama
  resize() o setMode. Perché: una scheda ferma resta leggibile senza tenere
  aperto il motore PDF.
- 2026-11-02 · N6 · T5: la scheda d'immagine riduce alla misura della scheda
  con una sola decodifica (per JPEG, WebP e BMP la larghezza si legge
  dall'intestazione), tiene in cache la parte `whole@<larghezza>` come dice
  canvas-cards.md, mostra l'SVG solo come <img> da blob (mai svg o script
  nel DOM) e, dipinto, lo tiene in cache come canvas; oltre 64 MiB, HEIC e
  AVIF dicono «Non riesco a mostrare…» con «Apri». Rischio: il canvas della
  scheda è una copia del bitmap in cache, quindi la memoria per scheda viva
  raddoppia; lo stile delle classi nuove spetta a T12/T22. Perché: una foto
  grande non pesa sulla tela più della sua scheda.
- 2026-11-02 · N6 · T4: la scheda di nota non rende da sé ma chiede alla
  shell (NoteCardPort.show, più watch e un open facoltativo per «Apri»);
  ogni accensione rifà la resa, una scheda ferma non tiene ascoltatori e
  mostra la resa di prima inerte, un contatore di generazione scarta le
  risposte tardive; lo stato sta in data-card-state; `#A#B` mostra la
  sezione più interna. Perché: la tela non importa l'editor di testo e la
  scheda legge senza mai scrivere il file.
- 2026-11-02 · N6 · T3: depositOrReuse riusa un file già depositato con gli
  stessi byte (ricevuta ReusableReceipt, esito SameFile) invece di
  duplicarlo. Perché: incollare due volte la stessa immagine non riempie il
  vault di copie.
- 2026-11-02 · N6 · T1: il contratto delle schede
  (`editors/canvas/cards.ts`, `docs/reference/canvas-cards.md`). PenQuiet
  non c'è ancora in main: `cards.ts` ha un tipo strutturale suo, `CardQuiet
  { defer(key, work) }`, con la chiave `cards`. `snapshotPart` dà sempre
  `prefisso@larghezza` (multiplo di 32, minimo 32). «Più vicine al centro»
  si misura dal centro della vista al punto più vicino della scheda; se un
  `setMode` lancia, le altre schede cambiano lo stesso e l'errore esce alla
  fine; lo stesso renderer che nomina due volte una specie non è un
  doppione.
- 2026-11-02 · N6 · T2: la cache delle immagini ferme
  (`editors/canvas/card-cache.ts`) ha un tipo suo, `CardCacheSnapshot`,
  uguale per forma a quello del contratto di T1 senza importarlo; percorso e
  parte restano chiavi separate (mai unite in una stringa); rimettere la
  stessa immagine sotto la sua chiave non la chiude; un tetto negativo o NaN
  vale 0, i byte 0, negativi o NaN contano 1. Il tetto di 64 MiB è un valore
  di partenza.
- 2026-11-02 · N4 · T20: l'utente approva il prototipo delle penne con una
  modifica: lo spessore si sceglie con un cursore (la penna da 0,5 a 20
  pixel, l'evidenziatore da 4 a 48), non con Sottile, Medio e Spesso;
  A19–A23 valgono; nei disegni e nei documenti restano i tre spessori finché
  l'utente non dice altro · l'ha chiesto guardando il prototipo, e un
  cursore dà più scelta; il prototipo ora fa anche scrivere col mouse,
  perché l'utente voleva provare le penne e non solo guardarle.
- 2026-11-02 · N4 · Le risposte dell'utente a D-1…D-11: il posto
  dell'inchiostro si decide dopo la prova con Obsidian (fino ad allora il
  `.canvas`; D-12 se si perde); il menu delle penne e la gomma che taglia
  già in N4, dopo il prototipo; due impostazioni spente di serie (ricorda
  «Scrivi col mouse», il dito sposta le schede); su immagini e PDF
  l'inchiostro scala senza deformarsi, sulle altre schede resta fermo; due
  misure, la seconda sul foglio vero con N6; N4 in `main` solo dopo N3, con
  la CI completa · D-1, D-4–D-7, D-9, D-10 e merge-n3n4 sono diverse dalla
  prima opzione con cui il piano era andato avanti: task nuovi T17–T25, T4
  e T5 da rivedere.
- 2026-11-02 · N4 · T11: la toppa ink nel client sta in `operation.ts`, con
  i costruttori dei tratti e `eraseStrokePatches` per la gomma; i vettori di
  T10 passano anche dal lato della shell. `operation.ts` e `ink-record.ts`
  si importano a vicenda, ma usano i valori dell'altro solo dentro le
  funzioni, mai al caricamento del modulo, quindi il ciclo non rompe
  l'ordine ESM. Perché: la tela e il nucleo devono costruire la stessa
  toppa.
- 2026-11-02 · N4 · T10: la toppa `ink` e le operazioni
  `add_strokes`/`erase_strokes` stanno nel nucleo; l'id di un tratto nuovo
  nasce dal seme dell'operazione, così due giri con lo stesso seme danno lo
  stesso file. Due errori nuovi, `E_OP_UNKNOWN_STROKE` ed
  `E_OP_FOREIGN_LAYER`, con le frasi anche in `fub-features` (lavagna.rs e
  lavagna/apply.rs), che altrimenti non compilava. `source.rs` non si tocca:
  il test prova che gli array annidati si accoppiano già per id. I vettori
  ink sono numerati 46–62, dopo il 45 di N3, per non avere doppioni dopo la
  fusione. Misura: su una scheda con 2000 tratti spostare la scheda dà una
  toppa d'annulla di circa 6 MB mentre il file cambia di 1 byte; un tratto
  nuovo aggiunge circa 1,5 KB al file. Perché: un agente deve poter
  aggiungere e cancellare tratti con la stessa strada dell'annulla.
- 2026-11-02 · N4 · T8: l'inchiostro fub:ink sta in fub-canvas-core (modulo
  ink), che ora dipende anche da fub-ink-codec; i campi noti di un tratto
  sono Option<Value>, così un tratto non valido si conserva com'era e il suo
  stato si calcola a parte (Drawn o Kept con il perché); la versione del
  livello resta il Number del file (1.0 resta 1.0). Aggiunti
  InkAnchor::card_of/to_value e InkLayer::is_bare per T10. Perché: leggere
  l'inchiostro non deve mai riscrivere ciò che non si capisce, e 28 vettori
  danno lo stesso esito del TypeScript.
- 2026-11-02 · N4 · T6: il codec dell'inchiostro in un crate suo,
  `fub-ink-codec`, spostato con git mv; fub-scene lo riesporta e non dipende
  più da fub-ink (`SCENE_ALLOWED_DIRECT=[fub-ink-codec, quick-xml, serde]`,
  `INK_ALLOWED_DEPENDENTS=[fub-ink-codec, fub-format-rich]`,
  `INK_CODEC_ALLOWED_DIRECT=[fub-ink]`, clienti `[fub-scene,
  fub-canvas-core]`); in overview.md un quinto diagramma, perché il primo
  era già a 20 nodi · la lavagna e il disegno leggono l'inchiostro dallo
  stesso codec senza tirarsi dietro la scena. Nel check, fub-cli
  `second_process_cannot_take_writer_and_sigint_exits_repl` è caduto per il
  timeout di 10 s sotto carico e passa da solo (3 su 3); i commenti TS
  dicono ancora «di fub-scene».
- 2026-11-02 · N4 · secondo merge di `piano/n3-logica-in-rust` (fino a N3
  T7, il commit e i vettori delle toppe) dentro `piano/n4-inchiostro`;
  PLAN.md resta quello di N4 e DECISIONS.md tiene le righe di tutti e due:
  senza il merge la PR #298 era in conflitto con la sua base e la CI non
  partiva.
- 2026-11-13 · N4 T23a · L'orchestratore scrive da solo il task che profila e
  corregge i 174 ms a penna sopra il foglio vivo, invece di chiedere
  all'utente la forma del task (come diceva la voce del 2026-11-11). Perché:
  il 2026-11-13 l'utente ha dato autonomia sulle scelte tecniche («fai sempre
  la scelta che porterà al massimo della qualità»), e vuole l'app
  «estremamente fluida»; la meta di 33 ms non si alza. Il costo che sta nelle
  schede di N6 diventa un task del piano di N6, non una correzione in N4.
- 2026-11-13 · K5 T30 · il piano si chiude col sì dell'utente; restano fuori, come issue o limiti noti: il tetto alle istanze dei motori per vault (`issue-istanze-motore.md`), i `detail` delle parti solo in italiano, il campo «Testo» per un `<text>` senza `tspan`, `ripristina` fuori da `catch_panic`, le proposte a monte per VectorCraft (bozza non inviata) e il test instabile `close_a_vault_and_latest_round_in_which_and_again_open` visto una volta sotto carico · non cambiano il comportamento che K5 promette, e ognuno è più piccolo o più largo del piano.
- 2026-11-13 · K5 T30 · la prova sull'app vera ha trovato gli errori delle sei porte del disegno consegnati con la chiave del catalogo (un oggetto sul filo): il client leggeva ogni `unserved` come un guasto, e un disegno riaperto a motore spento restava «fermo» anche dopo la riaccensione. Corretto nel proprietario, `fub-app` (`drawing_port` passa da `for_the_shell`, come Componenti), non rilassando `asPluginError` nel client; il `BadArgs` di un sync resta un fermo della sessione (con «Riprova») e si sono corretti commento e docs che dicevano il contrario · il contratto vuole messaggi già tradotti, e cambiare il comportamento della sessione in T30 non serviva: un `BadArgs` del sync è solo un difetto, e il fermo è la strada sicura.
- 2026-11-13 · K5 T23 · accettati i due `kind` nuovi del chip (`reduced`, `stopped`) in `editors/core/registry.ts` al posto di `body`, e il ramo resta con `bench/scene.test.ts` rosso finché le 6 baseline delle scene nuove non arrivano dal runner (primo passo di T30) · Perché: il prototipo approvato usa quei due segni (vuoto e rosso), e le baseline si fanno solo sul runner Linux.
- 2026-11-13 · K5 T35 · accettati `gesti/mod.rs` (`Strumento::unita`, `Contesto::memo`) e la chiamata in `comandi.rs` fuori dal Tocca stretto, e il caso nuovo dei due figli scelti insieme (la `transform` a ciascuno, registrato dal client) · Perché: il caso visto da T33 nasce da gesti fatti dal motore, e le unità si sanno solo al commit; il memo toglie il costo in più (circa 3 ms su 1 MiB) di rifare l'analisi.
- 2026-11-13 · K5 T22 · il coder si è fermato: il prototipo approvato (scena 7a, «poi scrivilo nell'ispettore») conta su un campo che cambia le parole di un testo, e nel client non c'è (la `textarea` di `properties.ts` è la Descrizione del documento; nessuno scrive `op: "text"` su un testo libero). T22 si allarga a quel campo (`fields.ts`, `properties.ts`, `panel.ts`), che non c'è per un testo che `op: "text"` non riscrive senza perdite · Perché: è ciò che l'utente ha approvato nel prototipo, e senza il campo lo strumento scriverebbe sempre «Testo»; un editor sul foglio sarebbe un disegno nuovo da far vedere.
- 2026-11-13 · K5 T21 · accettati i file toccati fuori da Tocca (`lazy.ts`, `panels/standing.ts`, la skin `sheets.css` con i rigenerati): senza `lazy.ts` il chip non arrivava alla shell, e il taglio dei nomi lunghi con l'elenco che scorre serve anche al chip del rich. Il `detail` delle perdite resta in italiano anche con l'interfaccia in inglese: si nota in T30 come limite noto, non si traduce ora · Perché: il motore scrive il `detail` come testo; tradurlo vuol dire un codice per ogni motivo nel contratto, una scelta più grande del chip.
- 2026-11-13 · K5 T34 · il commit sul disegno di 1 MiB scende da p95 99 ms a 9,3–9,9 ms senza toccare VectorCraft: la differenza non scrive più in JSON il sottoalbero di un livello e prende per uguali i rami condivisi (`Arc::ptr_eq`); il ritorno della sessione alla copia (0,2 ms) resta com'è. Dei 9 ms rimasti, ~7,5 crescono col disegno dentro VectorCraft (eventi del commit 3,6 ms, `hit_test` della Selezione 4 ms): non si toccano ora · Perché: il tetto di A8 (50 ms) è passato con margine; una patch a `vendor/vectorcraft` per pochi millisecondi non vale il costo.
- 2026-11-13 · K5 T33 · accettata la strada della mappa: i livelli che il lettore SVG del motore crea da gruppi di Fub tornano gruppi in `apertura.rs`, e il motore li disegna uguale. Il caso visto dal coder (un gruppo di un figlio solo riceve la `transform` sul figlio, il client sul gruppo) diventa T35, dopo T34; T30 ne dipende · Perché: il motore deve scrivere il testo che scrive oggi il client, non solo disegnare lo stesso, e la regola «un figlio solo» non sa che cosa l'utente ha scelto.
- 2026-11-12 · K5 T20 · il cancello passa (32 file su 32) e ne nascono due task: T33 (un gruppo-livello di Inkscape figlio della radice è un livello nel motore e non si sposta, mentre oggi il client lo sposta) e T34 (il commit su un disegno di 1 MiB costa 82 ms di mediana e 99 ms al 95° percentile, contro i 50 di A8); T30 dipende da tutti e due. Il motore continua a prendere dal sistema i caratteri che le facce di Fub non hanno (greco, cirillico, CJK, emoji), anche se `FontDb::set_system_fallback(false)` lo spegnerebbe senza patch: la WebView disegna quei caratteri con le facce del sistema, e il motore deve colpire il testo che l'utente vede; la misura scrive che il risultato su quei testi dipende dalla macchina · Perché: chi usa Fub non deve perdere un gesto di oggi né sentire un disegno grande più lento, e un colpo su un testo deve seguire ciò che si vede.
- 2026-11-12 · K5 T32 · il contorno delle linee a spessore variabile è una traduzione in Rust del calcolo del client (`src/profilo/`, ~3 700 righe), non le operazioni sui tracciati di VectorCraft: il risultato deve essere lo stesso `d` che scrive il client, e un algoritmo diverso darebbe un contorno diverso. Rimandato il coder una volta perché togliesse un lettore del `d` copiato da `fub-scene`: ora `fub-scene` rende pubblici `parse_path` e il suo segmento (`PathSegment`), fuori dal `Tocca` di T32 per decisione dell'orchestratore · Perché: due lettori dello stesso `d` possono divergere in silenzio, e uno basta.
- 2026-11-12 · K5 T24 · il `Tocca` di T24 si allarga alla skin della casa (`theme/scrittoio/skin/settings.css`, i ganci in `anatomia/` e i derivati rigenerati): il prototipo approvato mette lì la classe `.components-row--found` della riga segnata · Perché: il codice del client non scrive stili, e la riga segnata del prototipo si vede solo con la sua regola nella skin.
- 2026-11-12 · K5 T17 · accettati i tre file fuori dal `Tocca` di T17: la riga `vectorcraft-text` del workspace (`default-features = false`, già nel grafo: nessuna libreria nuova), `VECTORCRAFT_OWNERS` del test delle dipendenze e il paragrafo di `scene-gestures.md`; le facce di Fub entrano nella `FontDb::global()` del motore invece che in una nuova, perché è quella che il motore usa in tutto il suo codice. Che la `FontDb` catalogi anche i caratteri del sistema quando una famiglia manca resta una nota in T20 · Perché: una seconda `FontDb` non la vedrebbe nessuno, e spegnere il catalogo del sistema chiede una patch nella copia di VectorCraft, da provare prima col cancello.
- 2026-11-12 · K5 T29 · accettati `motore_disegno_spento` con una funzione che legge le chiavi (serve al `Workspace` di `serves` e alle impostazioni del vault dell'host) e la lettura delle impostazioni solo quando un'istanza manca; l'orchestratore aggiunge i testi IT/EN delle cinque chiavi `host.drawing.*` nel catalogo di `settings.rs`, che T19 aveva lasciato senza. Le istanze restano aperte se le impostazioni cambiano fuori da `apply_components` (un profilo, il file cambiato a mano): non si sorvegliano le impostazioni per il disegno, e la pagina Componenti, la CLI e l'MCP passano tutti da `apply_components` · Perché: un errore deve arrivare con una frase, non con la sua chiave, e leggere le impostazioni a ogni gesto costerebbe su ogni tratto.
- 2026-11-12 · K5 T28 · tenuti i due file fuori dal `Tocca` di T28: le chiavi `draw.reason.engine_off` e `draw.reason.engine_stopped` in `strings/tools.ts` (servono a dire perché il motore manca) e `colori.test.ts` (`motoreDa` prende ora una funzione che apre, per poter riaprire un'istanza nuova). Accettati anche `spento()`, `quandoChiusa()` e la riapertura col `session.id`: il motore spento lo dice subito, una `DocumentSession` chiusa non si riapre, un file rinominato riapre col nome nuovo · Perché: senza, il motore riacceso riaprirebbe col nome vecchio o su un documento già chiuso.
- 2026-11-12 · K5 T18 · lo spessore delle linee a spessore variabile resta `unsupported` in T18 (il client riscala il profilo e ricalcola il contorno pieno con `widthTo`, un calcolo che in Rust non c'è) e diventa il task nuovo T32, da cui dipendono T20 e T30; accettati i cambi di T18 in `src/differenza.rs` e `src/motore.rs` (un tratto o un riempimento nuovi, il `fill` dei testi, la punta delle frecce, i tratteggi rimisurati) · Perché: col motore acceso il campo dello spessore oggi si spegne su quelle linee, e chi usa Fub non deve perdere un comando che senza motore funziona.
- 2026-11-12 · K5 T15 · chiuso con la selezione che usa lo strumento del motore solo dove dà il risultato di Fub, e la matrice di Fub negli altri casi (nessun gesto `unsupported`); rimandato al coder una volta perché rifacesse Ctrl/⌘ dentro i gruppi e la soglia di trascinamento ricordata, che oggi Fub ha. La cornice girata tenuta fra due gesti su più oggetti la sa solo il client (`ctx.kept`): diventa il task nuovo T31 (un campo additivo in `DrawingGesture`, il client che lo manda, la selezione che lo usa), e T30 ne dipende · Perché: chi usa Fub non deve perdere un gesto che oggi funziona, e il contratto cambia solo con un campo opzionale.
- 2026-11-12 · K5 T15 · `gesti/mod.rs` si allarga ancora di poco: il `Banco` tiene anche la pressione di Fub (il Down prima di `Strumento::evento`) e la passa a due metodi nuovi del tratto, con un'implementazione di base che le forme non riscrivono. Serve alla selezione per il riquadro (Fub sceglie solo ciò che sta dentro per intero, il motore ciò che il riquadro tocca) e per le maniglie (quella di Fub sta 4 px fuori dalla cornice e si prende entro 8 px, quella del motore sulla cornice entro 5 px). Una cornice inclinata da ridimensionare non si rifiuta con `unsupported`: il client, su `unsupported`, dice solo «rifiutato» senza ricadere sugli strumenti semplici, quindi si fa con la regola di Fub in `selezione.rs` · Perché: chi usa Fub non deve vedere la selezione cambiare regole né perdere un gesto che oggi funziona.
- 2026-11-12 · K5 T14 · tenuti i due cambi di T14 fuori dal suo `Tocca`: in `src/gesti/mod.rs` il braccio delle forme in `strumento()` e l'aggancio `Strumento::evento(e, inizio, cx)` (le regole di Fub su griglia, Maiusc, Alt e Ctrl/⌘ prima dello strumento del motore, che le leggerebbe a modo suo); in `src/apertura.rs` un livello vuoto di Fub diventa un livello vuoto del motore (il lettore SVG del motore toglie i gruppi vuoti, e un disegno nuovo comincia con uno). T15 e T17 aggiungono il loro braccio in `strumento()` e impostano le loro tolleranze magnetiche (le forme le mettono a zero nelle prefs della sessione, che è condivisa) · Perché: senza, quattro vettori delle forme fallivano e in un disegno nuovo nessuna forma si scriveva; T15 ha bisogno dello stesso aggancio per la griglia di `snappedDelta`.
- 2026-11-12 · K5 T13 · riaccesi i disegni, il Motore del disegno resta spento se il risolutore di K2 lo aveva spento con loro: il risolutore non ricorda lo stato di prima, e cambiarne le regole è fuori da K5. Il piano diceva «torna com'era prima»; vale il codice, scritto nel test di `fub-host/tests/componenti.rs`. Accettati anche `fub-disegno` per percorso in `fub-host` e i test della lavagna sotto la feature `lavagna`. Il caso di `fub.draw` in `plugins.disabled` va a T29 (nota nel piano) · Perché: una regola sola per le righe che ne richiedono un'altra, e il motore si riaccende con un clic nella pagina Componenti.
- 2026-11-12 · K5 T11 · i caratteri non arrivano ancora alla `FontDb` del motore: costruirla dai `Caratteri` di T7 vuole `vectorcraft-text` come dipendenza diretta di `fub-disegno` (`Cargo.toml` e `Cargo.lock`, fuori dal `Tocca` di T11). Lo fa T17, a cui si aggiungono `crates/fub-disegno/Cargo.toml`, `Cargo.lock` e la sola `FontDb` in `src/motore.rs`; fino ad allora il motore usa i suoi caratteri di ripiego. Altre differenze di T11 accettate: `sincronizza`, `gesto` e `comando` rendono `Result<…, PluginError>`; l'import toglie le etichette e segna i livelli con `data-vc-layer`; un import rifiutato apre una copia vuota in sola lettura; nessun `.tsv` di differenze ammesse ancora (il lettore c'è, i file li scrivono T14–T17) · Perché: i caratteri servono solo al testo, che è T17, e la crate è già nel grafo (nessuna libreria nuova).
- 2026-11-12 · K5 T27 · `hayro` passa da 0.5 a 0.6 in `fub-features` (rasterizzatore del PDF redatto e annotato): legge JPEG 2000 e fax e disegna con le stesse versioni del motore, e toglie quattro doppie; il motivo della 0.5 (un compilatore più nuovo) non vale con Rust 1.95; feature come prima (`embed-fonts` sì, `embed-cmaps` no). Provato uguale byte per byte su un PDF redatto semplice; su PDF complessi (JPEG 2000, JBIG2) i pixel possono cambiare. Il tetto `librerie_doppie` scende a 55 · Perché: D-3 (a), «allineo dove posso», e un rasterizzatore in comune col motore costa meno da tenere.
- 2026-11-09 · K5 T9 · `cargo fmt --all` segue le dipendenze a percorso e
  con `fub-disegno` nel workspace controlla anche le copie di VectorCraft e
  craft-libs: il `rustfmt.toml` dell'upstream entra fra i file gestiti
  (come per WordCraft e GridCraft) e le patch si riformattano senza
  cambiare effetto · scelta dell'orchestratore fra questo e togliere
  `vendor/` dal controllo di fmt, che sarebbe diverso per motore.
- 2026-11-09 · K5 T9 · la licenza IJG di `jpeg-encoder` entra con
  un'eccezione stretta in `deny.toml` (solo quel crate) e la frase di
  ringraziamento in `THIRD_PARTY_NOTICES.md`; l'IJG non entra nell'elenco
  generale · l'utente, fra A (eccezione stretta), B (IJG sempre ammessa) e
  C (l'encoder di `image`): «A». L'utente vuole che le immagini restino di
  chi le crea e nessuna responsabilità per i file rovinati: l'IJG non tocca
  né l'una né l'altra (esclude anche lei ogni garanzia).
- 2026-11-12 · Scrittoio 2 T26 · S3 restava rosso anche con l'ombra senza sfocatura (1235–2332 ms in tre corse): le corse CI con la cronologia dei fotogrammi (rami `prova/s3-*`) mostrano che il buco cade prima del primo `pointerdown`, nel primo disegno delle 300 schede (lavagna ferma a 1798 ms su main, 2582–2636 sul ramo), e che lo spostamento costa uguale (130–210 ms a fotogramma). Togliere `translateZ(0)` da `.pane::before` non accorcia l'apertura (2718 ms) e porta S1 a 537 ms: lo strato resta. Il difetto è di S3, che misurava dalla prima scheda: corretto in main con la PR #342 (`S3.apertura` solo referto). Baseline dell'ombra nuova dal runner (c965ede72, run 43160817254): 137 scene chiare, cambia solo l'anello dell'ombra. Il merge finale lo decide l'orchestratore, non più l'utente · parole dell'utente: «ma non eravamo d'accordo sul fatto che i merge li decidevi tu?». Delle cinque domande di gusto resta aperta solo il vassoio della barra a una riga e della colonna (vedi 2026-11-04).
- 2026-11-11 · Scrittoio 2 T26 · la WebView del runner era rossa due volte su S3 (massimo fra fotogrammi 1754 e 1806 ms, soglia 1600; main 471): rilanciata una volta, poi indagata; la causa è la `box-shadow` sfocata a tre strati del foglio (T27), che WebKit senza GPU ridipinge a ogni passo della camera (~20 ms a fotogramma); ogni strato sfocato diventa una pila di ombre nette (`sharpLayers` in `recipe.ts`), stessa forma entro pochi livelli di colore; misura con la WebKitGTK di Playwright: max 74→49 ms (main 58) · Perché: l'utente vuole l'app «estremamente fluida» e il foglio con l'ombra approvata si tiene uguale a occhio.
- 2026-11-05 · K2 · Il componente «File delle app Craft» (`fub.craft`, N7,
  arrivato da main) entra nella tabella degli editor dei componenti come
  `editors/craft`: la sua scheda si registra solo col componente acceso, e
  un `.vectorcraft`, `.pcraft`, `.figcraft` o `.xmp` a componente spento si
  apre «solo come file» invece di «Nessuna superficie disponibile», come i
  file degli altri componenti. Una foto RAW resta com'era in main (senza il
  componente non ha vista), perché non ha un formato del vault. I profili non
  toccano il gruppo «Disegnare», quindi `fub.craft` resta acceso anche con
  «Solo note». Aggiunta la descrizione che mancava · fonte: l'orchestratore
  durante l'allineamento a main.
- 2026-11-05 · K2 · Allineato a main, dove la lavagna è diventata il bundle
  `fub.lavagna` (feature cargo `lavagna`): il suo stato sta in
  `plugins.disabled` come per ogni bundle, e `components.off` resta solo per
  il PDF. Spenta, l'host non registra nemmeno il formato `.canvas` (letto da
  `plugins.disabled` prima del montaggio) e riaccenderla rimonta il vault.
  Niente migrazione: K2 non è mai uscito. Riaccesa, `plugins.disabled` resta
  scritto vuoto come per ogni bundle, e il cancello lo conta come assente ·
  fonte: l'orchestratore durante l'allineamento a main.
- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T40 si integra anche se
  10.000 icone cambiate si ridisegnano in 18–35 ms (headless, macchina
  carica) e non sotto i 16 ms del piano · il ridisegno è già un passaggio
  solo con un modello per nome, il costo resta nel DOM, e la shell vera ha
  qualche centinaio di icone; il limite di 512 nomi resta, e S2 T14, che ne
  aggiunge, guarda il margine (oggi 440).
- 2026-11-08 · fub-pre-alpha (orchestratore) · la correzione del difetto
  di PA T47 trovato dalle baseline del runner (la maniglia del cassetto a
  44 px) la faccio io, e le esclusioni della regola dei 44 px stanno in
  `:not(:where(…))` · è una riga, il difetto è di peso dei selettori, e un
  `:not(.classe)` avrebbe tolto a ogni classe del telefono il diritto di
  smentire la regola.
- 2026-11-08 · fub-pre-alpha (orchestratore) · in PA T61 anche
  `Cargo.lock` fa partire la CI Mobile; le righe `cfg` del telefono nei
  crate comuni no · un aggiornamento delle dipendenze Tauri può rompere
  solo Android o iOS ed è raro; i crate comuni cambiano spesso, e quelle
  righe si provano sul push in `main`.
- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T47 si allarga al
  pallino dello stato della testata dei documenti (`pane-standing-chip`),
  che la regola dei 44 px faceva diventare un cerchio · è lo stesso difetto
  della stessa regola, e il task nasce per toglierlo.
- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T39 non si integra finché
  la regola dei caratteri, scritta in Rust e in TS, non è legata dal mirror
  delle regole (`rules_mirror.rs`) · due copie senza legame divergono, e il
  repo ha già il posto per legarle.
- 2026-11-08 · fub-pre-alpha (utente) · l'orchestratore decide da solo
  anche il merge in `main` e le scelte che prima chiedeva, con la soglia
  più alta di «Decide da solo, con più cura»; restano all'utente solo le
  prove con persone, licenze e segreti, e la pubblicazione della
  pre-release · l'utente vuole il risultato migliore senza aspettare le sue
  risposte, tenendo sicurezza e affidabilità.
- 2026-11-08 · fub-pre-alpha (utente) · nuovo task PA T61: i `paths` di
  `mobile.yml` coprono anche la cornice del telefono · una PR che cambia
  solo `shells/scrittoio/mobile/` non costruiva l'APK (trovato da PA T8).
- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T35 accolto con le sue
  differenze: il fascio porta `inherited: { skin }` e un `extends` senza di
  esso è rifiutato; la pelle di serie ereditata non ripassa dal
  sanificatore; `replaceTheme` inserisce prima del primo canale dopo
  `pelle-tema`, quindi senza preferenze i frammenti restano ultimi (prima
  la pelle finiva dopo di loro) · la serie è codice nostro, e l'ordine
  dichiarato dei canali deve valere anche quando un canale manca.
- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T60 si allarga alle 4
  sonde di test di `crates/fub-host/src/session.rs`, fuori dal suo `Tocca`
  · hanno lo stesso schema a un colpo solo delle cadute, e nessun altro
  task toccava il file; il codice vero di `session.rs` non cambia.
- 2026-11-08 · fub-pre-alpha (orchestratore) · nuovo task PA T60: tutte
  le prove che aspettano libero il lucchetto del workspace lo chiedono con
  una scadenza, come quelle corrette da PA T19; quelle che lo aspettano
  preso restano a un colpo solo · due prove dello stesso schema sono cadute
  dopo T19 (in locale e su macOS nella CI della consegna 1), e la
  pre-alpha chiede la CI completa verde sul commit del tag.

- 2026-11-08 · fub-pre-alpha · dove le persone leggono, «FubDraw» diventa
  «Fub» o «il disegno» (frasi della shell, dei disegni, dei descrittori dei
  formati e degli errori che arrivano alla shell, in italiano e in inglese);
  resta solo come nome tecnico del formato, una riga nell'«Ambito» di
  `docs/reference/scene-format.md` e una nota in coda all'ADR 0203, che non
  si riscrive; una guardia in Vitest e due test Rust lo tengono fuori (PA
  T33) · D14 A dell'utente (2026-11-07): FubDraw vive dentro Fub e la sua
  app è archiviata (ADR 0231)

- 2026-11-08 · fub-pre-alpha · un file senza permesso di scrittura (0444
  su Unix, l'attributo di sola lettura su Windows) non si sovrascrive: il
  kernel rifiuta con `PermissionDenied` tipizzato e i byte restano (nuovo
  task PA T59) · T13 ha trovato che oggi su Linux il rename del salvataggio
  atomico lo sovrascrive; alla domanda fra rifiutare e scrivere lo stesso
  l'utente: «Rifiutare (Consigliato)»

- 2026-11-08 · k3-motori · il piano è concluso: #295 è in `main`
  (fb722164) col sì dell'utente, e `PLAN.md` e
  `PLAN-ui/menu-comandi-fogli.html` escono da `main` come per gli altri
  piani conclusi · erano entrati con l'unione, e ogni ramo di piano aperto
  andava in conflitto su `PLAN.md` a ogni allineamento con `main`.

- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T1: il finto del banco
  porta tutto il gruppo Aspetto dell'host (18 voci, nell'ordine di
  `appearance_settings`), non solo «Animazioni»; lo stato `aspetto` del
  simulatore ne mostra meno, ed è una differenza del simulatore · il task
  chiede «le voci che mancano», e ne mancavano nove: il finto deve dire
  quello che fa l'host, i testi vengono dai cataloghi Rust.

- 2026-11-08 · fub-pre-alpha · da 0.2.0 in poi un `enum` o un `variant`
  che attraversa il confine non prende casi nuovi, e un'interfaccia
  esportata dal plugin non prende funzioni nuove: le novità arrivano con
  interfacce nuove, come per i record; la guardia, l'ADR 0235 e i commenti
  di `abi.wit` lo dicono (nuovo task PA T58, che prova prima anche gli
  import) · T7 ha provato con componenti veri che l'una e l'altra cosa
  impediscono di caricare un plugin già compilato; alla domanda fra
  stringere la guardia e scriverlo solo nella pagina l'utente: «non importa
  quanto tempo ci vorrà, meglio la qualità»

- 2026-11-08 · fub-pre-alpha (orchestratore) · #295 unita in `main` col sì
  dell'utente (fb722164); i file del piano K3 entrati con lei escono da
  `main` con #316 (PLAN.md e PLAN-ui erano in conflitto con ogni ramo di
  piano); gli altri rami si allineano a `main` dopo #316 · l'utente: «Sì,
  unisci #295»

- 2026-11-08 · fub-pre-alpha (orchestratore) · ogni componente
  d'esempio (`esempi/*/Cargo.toml`) e `tools/varco-wasm` ha un
  `[workspace]` suo, vuoto (844c5f5b) · i coder lavorano in worktree
  annidati sotto `~/Progetti/Fub/.claude/worktrees/`: lì cargo risaliva al
  `Cargo.toml` del checkout esterno, che non li elenca, e i passi WASM di
  `check.sh` cadevano. Il comportamento fuori dai worktree annidati non
  cambia (erano già esclusi dalla radice). Serve prima di PA T7, che prova
  un componente vero.

- 2026-11-08 · fub-pre-alpha (orchestratore) · PA T3 si divide in due
  parti fatte dallo stesso coder: prima `fub-kernel` dà ai comandi in sola
  lettura (`!spec.scope.writes`) un frame tutto loro (niente batch, nessun
  cambio dell'attore condiviso, `in_provider_call` giù, la ricorsione
  controllata nel prepared, mai undo), poi `fub-host` toglie loro il turno;
  il perimetro si allarga a `workspace.rs` (e `jobs.rs` se è lo stesso
  schema); il «Fatto quando» non cambia; un comando che scrive in DryRun
  tiene il turno · il coder ha trovato che il frame di `prepare` vive nello
  stato condiviso fino a `finish` ed è il turno a isolarlo: senza turno gli
  eventi di una scrittura parallela restavano chiusi nel batch della
  lettura, e due letture MCP insieme si rifiutavano a vicenda. Il «Non
  toccare `fub-kernel`» del piano partiva da un'ipotesi sbagliata.

- 2026-11-08 · fub-pre-alpha (orchestratore) · la prima coppia è PA T3 e
  PA T4, non T3 e T13 come dice l'ondata; PA T13 parte quando #295 è in
  `main` · T13 chiede di aprire fogli e documenti come la shell, con
  `open_key` e `document_closed` dei motori, che arrivano con #295: fatto
  prima, il corpus coprirebbe metà del percorso e andrebbe rifatto. T4
  invece non aspetta niente, sta in un altro strato (il client) e sblocca
  T5 e T30.

- 2026-11-07 · fub-pre-alpha · il piano è approvato, coi 130 stati
  composti e nuovi del simulatore; resta da confermare solo la licenza del
  logo, prima di PA T49 · l'utente: «Per il resto il piano è approvato»
- 2026-11-07 · fub-pre-alpha · lavorano due coder alla volta, Opus con
  ragionamento medio, e nessun altro agente; il pianificatore del telefono
  (D1 B) lo avvia l'utente · l'utente: «il prompt per l'orchestratore che
  si occuperà di avviare 2 sub-agent per volta, Opus con effort medio che
  saranno i coder»
- 2026-11-07 · fub-pre-alpha (pianificatore) · i task PA si integrano sul
  ramo del piano ed entrano in `main` con rami di consegna
  `pre-alpha/consegna-<n>` (i commit di codice portati da `origin/main`
  con `cherry-pick -x`, la PR pronta con la CI completa, l'OK dell'utente);
  il ramo del piano non si unisce · porta `PLAN-ui/` (13 MB), e la Fase B
  ha bisogno di T48 e della skin facile già in `main`; regole in «Come si
  implementa», «Il ramo, le consegne e i due coder»
- 2026-11-07 · fub-pre-alpha (D20) · la firma di Apple per ora non si fa:
  PA T50 firma solo Windows (SignPath Foundation, o un certificato OV), il
  dmg esce con la firma ad hoc e senza notarizzazione, e «Prova la
  pre-alpha» spiega «Apri comunque» · l'utente: «Quello di Apple per ora ce
  ne freghiamo assolutamente»
- 2026-11-07 · fub-pre-alpha (D28) · Marcuzzo è un disegno dell'utente,
  ritoccato con l'AI in ArtCraft e poi passato in VectorCraft; prima di PA
  T49 l'orchestratore chiede la licenza (consiglio: CC BY-SA 4.0 con la
  nota per i fork) e il modello usato in ArtCraft, e ne legge le
  condizioni · l'utente: «Ho fatto il logo di Marcuzzo. Con l'intelligenza
  artificiale l'ho ritoccato dopo con Artcraft. Vectorcraft.»
- 2026-11-07 · fub-pre-alpha (il logo) · le forme piccole di Marcuzzo
  (minima 24, minima 16 e la simbolica che ne viene) tolgono solo i
  dettagli minuti e non ingrandiscono niente: l'occhio, la pupilla,
  l'occhiolino e il becco restano quelli del disegno · l'utente: «non mi
  piace l'icona con l'occhio strizzato ingrandito»; la prima minima aveva
  l'occhiolino più spesso e la pupilla più grande per leggersi a 16 px
- 2026-11-07 · fub-pre-alpha (il logo) · Marcuzzo, il gufo nella cartella
  dell'utente, è il logo (D26); il gufo ha colori fissi, la cartella e i
  fogli seguono la tinta, il tema e il contrasto con `logoColors()` della
  ricetta, e la cartella e il retro reggono la soglia dei controlli (3, o
  4,5 col contrasto alto) contro `--bg` e `--bg-elev` · l'utente: «la
  cartella dovrà avere il colore del tema scelto […] in modo tale che non si
  vada a sovrapporre il colore attuale con quello di sfondo»; i fondi sono
  quelli dove sta il logo (la barra e l'avvio su `--bg`, le Informazioni su
  `--bg-elev`), e le 42 varianti misurate reggono tutte
  (`logo/misure.json`).
- 2026-11-07 · fub-pre-alpha (il logo) · un tema installato che non
  dichiara `--logo-*` li riceve dalla serie al montaggio (un campo
  facoltativo nuovo di `ThemeSeries`, chiamato da `theme.ts` prima di
  `mountThemeBundle`), non dal caricatore dei temi né da un file del tema ·
  il bundle è già per luce e il contrasto si legge lì; il caricatore non
  conosce la ricetta, e chiedere i colori del logo a chi scrive un tema
  sarebbe un obbligo nuovo nel contratto. I gettoni restano facoltativi.
- 2026-11-07 · fub-pre-alpha (il logo) · l'icona del sistema è Smeraldo
  (scelta del pianificatore, l'utente la può cambiare); Menta è la scala di
  notte della ricetta, Kraft resta fra gli originali · Smeraldo è il verde di
  serie (160) e regge sia su una barra delle applicazioni chiara sia su una
  scura; Menta su una barra chiara si perde.
- 2026-11-07 · fub-pre-alpha (il logo) · la forma simbolica si fa dalla
  forma a 24 px con un filo vuoto di 45 unità dentro la cartella davanti,
  tagliato nell'ordine del disegno (`logo-simbolico.mjs`, valori di
  partenza) · un filo fuori dalla cartella o tagliato dopo tutto il disegno
  mangiava la faccia e l'ala; un filo limitato a una distanza lasciava gli
  angoli seghettati. La cartella davanti si stringe un poco ai lati e sotto,
  e a 16–24 px non si vede.
- 2026-11-07 · fub-pre-alpha (il logo) · D28 resta aperta e PA T49 aspetta
  lei; il consiglio è CC BY-SA 4.0 per i file del logo, con una nota che
  chiede ai fork di cambiare nome e logo · la risposta «A, AI» di prima
  riguardava il primo logo; per Marcuzzo servono lo strumento (le sue
  condizioni d'uso) e la licenza, che sono dell'utente.

- 2026-11-07 · fub-pre-alpha (D19) · i difetti veri del controllo di tutte
  le viste vanno in due task nuovi, PA T56 (la carta del file e il fuoco) e
  PA T57 (i bersagli e i nomi interi), più due punti in PA T47 (le righe
  che si toccano, il tondo della modalità); il simulatore li mostra già
  corretti (`92-prealpha-viste.css`) · un difetto che il coder copia dal
  simulatore torna nel prodotto: si corregge prima, e la guardia di PA T55
  lo tiene lontano.
- 2026-11-07 · fub-pre-alpha (D19) · la carta del file al buio prende
  l'anello, la sintassi e i segni della griglia dai `--paper-*` che ci sono,
  senza ruoli nuovi nel contratto del tema; la formula nella cella in
  modifica è d'inchiostro, come in Excel, e solo i riferimenti hanno colore ·
  un ruolo nuovo è un contratto pubblico (temi di terzi), e la carta ne ha
  già abbastanza; l'utente può chiedere la formula colorata, ma allora
  servono colori pensati per il bianco.
- 2026-11-07 · fub-pre-alpha (D19) · la freccia di un pulsante diviso
  della barra a schede è larga 24 px (prima 14): la fila si allunga di 10 px
  per pulsante diviso, e a piena larghezza ci sta ancora · WCAG 2.5.8 vuole
  24 px o la distanza dai vicini, e la freccia è attaccata al pulsante; è
  il cambio che si vede di più (27 stati dei fogli), quindi l'utente lo
  guarda nel simulatore.
- 2026-11-07 · fub-pre-alpha (D19) · i riscontri della sonda al telefono,
  tranne ciò che deforma la regola dei 44 px, vanno al piano del telefono
  (`prompt-piano-telefono.md`); quelli dentro le pagine dei piani (gli
  strati) vanno ai piani che le possiedono · il telefono si ridisegna (D1
  B) e una correzione di adesso sarebbe buttata; una pagina di un altro
  piano si cambia nel suo piano.

- 2026-11-07 · fub-pre-alpha (il verde) · la tinta di serie è 160
  «Smeraldo», non 159 come ha detto l'utente guardando il logo · le tinte
  della «f» del logo vanno da 157,6 a 164 e il suo foglio scuro è 160,6; i
  campioni dell'accento vanno a passi di 5°, e fra 159 e 160 l'occhio non
  vede differenza. Prima di PA T48 si chiede il sì su 160 col logo
  definitivo. (Superata lo stesso giorno: la cartella di Marcuzzo sta a
  160,1 in Smeraldo e in Menta, quindi il logo conferma 160 e PA T48 non
  aspetta altro.)
- 2026-11-07 · fub-pre-alpha (il verde) · il vassoio delle barre di S2 T16
  segue la tinta da solo (col verde #f8faf8 di giorno, #18211c di notte):
  né PA T11 né PA T48 toccano la ricetta per il vassoio · è la formula di
  S2 (`paper` = tinta − 10 di giorno, − 3 di notte); i valori a metà strada
  scritti prima erano sbagliati.
- 2026-11-07 · fub-pre-alpha (il verde) · le catture si rifanno verdi con
  due toppe sopra quelle del finto (`verde.patch`, `verde-avvio.patch`), le
  pagine dei piani con la mappa dei colori (`verde-mappa.json`); la lavagna
  (`s2/lavagna*`) resta una foto blu col DOM verde, unica eccezione ai pixel
  · il simulatore resta il client che PA T48 scriverà, e si rifà da
  un'altra macchina; la lavagna non ha una definizione per rifarla.
- 2026-11-07 · fub-pre-alpha (il logo) · il logo resta quello provvisorio
  (il nastro «f» con la pagina davanti) finché l'utente porta i file; PA T49
  aspetta i file e D28 · l'utente: «intanto lascia il logo che avevi fatto
  prima, poi ci penso io al logo, te pensa a finire il progetto».
  (Superata lo stesso giorno: l'utente ha portato Marcuzzo, D26.)
- 2026-11-07 · fub-pre-alpha (le scelte) · i consigli delle domande si
  pesano solo sulla qualità del risultato (aperto, personalizzabile, senza
  problemi), e il tempo non conta. Cambiano sei consigli (D1 B, D6 C, D8 B,
  D9 B, D11 B, D17 C), e arrivano D19–D24 dalle voci di «Fuori scope» che
  urtano col criterio (il controllo di tutte le viste, la firma, #237
  R05–R08 e A03, #242, le parti della finestra, K6). D23 e D24 consigliano
  comunque di aspettare, per una ragione di qualità. Le risposte e i 118
  stati, in 14 gruppi, si danno nella pagina «Le scelte di Fub pre-alpha»
  (https://claude.ai/artifact/Q5Lydynyn4DV8xwFDLZt18, `scelte.html`). Le
  risposte stanno nel db dell'artifact (`risposte/<D>`, `stati/<gruppo>`):
  solo il proprietario scrive, e il pianificatore le legge con
  ArtifactData. · L'utente l'ha chiesto il 2026-11-07: «voglio la qualità
  massima… open, personalizzabile… che funzioni da Dio».
- 2026-11-07 · fub-pre-alpha (simulatore v2) · il simulatore mostra il
  telefono corretto da PA T47 (`92-prealpha-telefono.css`): l'interruttore
  resta il binario di 32 × 18 della pelle, con un tocco di 44 px dato da un
  `::after` trasparente, e le schede delle impostazioni scorrono intere. Il
  confronto dei pixel toglie interruttori e schede e misura le righe che si
  accorciano · il cerchio di 44 px e i nomi in «…» sono un difetto di
  `shells/mobile/mobile.css` (differenza 47), non una forma da approvare;
  l'aspetto dell'interruttore è già approvato con Scrittoio 2. Un
  interruttore più grande solo sul telefono sarebbe stato una forma nuova
  da approvare, e non serve: il tocco di 44 px non deve per forza vedersi.
- 2026-11-07 · fub-pre-alpha (simulatore v2) · la scheda di un componente
  fermato porta `data-state="stopped"` nelle toppe, e il rosso del
  pericolo vale solo per la sua riga dello stato (`.setting-source[role=
  "status"]`) · la riscrittura delle toppe dal codice l'aveva perso, e la
  riga «Fermato…» usciva grigia come le altre; «Rimuovi» e le altre righe
  della scheda restano col loro colore.

- 2026-11-07 · fub-pre-alpha (simulatore v2) · nel confronto dei pixel lo
  spazio che il DOM nuovo prende si misura: il simulatore si riprova scorso
  di quanto il DOM nuovo spinge giù il resto, e un quadretto di 16 px che
  differisce conta come spiegato solo se si ritrova uguale nella foto del
  client spostato (in verticale o di lato, al massimo l'altezza del DOM
  nuovo più 64 px, mai oltre 480). Si tolgono anche gli elementi a cui una
  toppa cambia testo, attributi o classi · prima «spazio che il DOM nuovo
  prende» era una frase senza misura, e 37 righe restavano sopra la soglia
  con quella sola spiegazione; il quadretto deve ritrovarsi uguale, quindi
  un colore, un carattere o un CSS sbagliato resta una differenza.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · le toppe dei componenti
  (S204–S208) copiano `renderInstalledComponent` e la richiesta del
  consenso com'è oggi («Abilitato», «Consenso all'esecuzione», «Rimuovi»,
  «Concedere i permessi»); le righe nuove (lo stato «Fermato…», «Riavvia»,
  «Copia il motivo») hanno il loro commento · il codice vince sul piano
  finché l'utente non risponde a D18; il primo giro aveva inventato
  «Disinstalla» e un dialogo «Installare …?» che il codice non ha. D18
  consiglia A perché la regola del 2026-10-30 («Accendi, Spegni… Togli»)
  e il commento di `i18n/lexicon.ts` dicono «dappertutto».
- 2026-11-06 · fub-pre-alpha (simulatore v2) · nei livelli senza script
  (le pagine dei piani dentro la cornice) ogni `canvas` è sostituito da
  un'`img` con le sue misure · in un documento senza script il canvas non
  ha misura propria, e la pagina del PDF della lavagna usciva bianca.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · nel confronto dei pixel
  una differenza sopra lo 0,5 % è spiegata solo se togliendo la sua zona
  (il bottone della modalità spostato di S2 T3, l'anello del fuoco) il resto
  scende sotto la soglia; `script/foto-sim.mjs` scrive nella riga quanto
  resta. Il tema d'esempio e l'ispettore compatto di S2 T9 sono spiegati
  per stato, senza zona · una spiegazione che non si misura copre anche gli
  errori veri; così ogni riga dice se basta.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · con la finestra compatta il
  simulatore mostra l'ispettore di S2 T9 (264 → 216 px in cinque passi,
  `measures.ts`), non quello della foto: nella foto i blocchi, montati dopo
  le preferenze, lo tengono a 264 · nell'app `structure.css` viene prima
  delle preferenze e il passo compatto vince; il simulatore deve far vedere
  il prodotto dopo T9, non l'ordine dei fogli del banco.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · nelle pagine dei piani i
  caratteri di Google (Hanken Grotesk, Newsreader, IBM Plex Mono) si
  prendono dai file `@fontsource` del client · il simulatore gira senza rete
  (dentro l'artifact e da `file://`), e senza quei caratteri lo strato si
  disegnava con quelli di riserva e andava a capo altrove.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · `cattura.mjs` aspetta che
  menu, dialoghi e finestrelle di CodeMirror restino fermi due fotogrammi
  prima della foto; le tre catture del menu «/» sono rifatte così · la foto
  vecchia era presa mentre il menu si sistemava, e non coincideva col DOM
  copiato subito dopo.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · la pagina dell'artifact
  (`script/costruisci-hub.mjs`) non tiene più numeri scritti a mano: stati,
  scenari e quanti aspettano un sì vengono da `sim-stati.js`; la fase di
  ogni task dalle tabelle di «L'ordine» (con «aspetta Dn» quando la riga lo
  dice); una domanda è decisa quando il suo corpo comincia con «**Decisa
  dall'utente…**», e allora la tabella riassuntiva mostra la decisione al
  posto del consiglio · nel primo giro le fasi e i conti erano copiati
  nello script, e al secondo giro erano già sbagliati (T1–T24 contro
  T1–T45, D5 data per decisa).
- 2026-11-06 · fub-pre-alpha (simulatore v2) · gli script del ramo trovano
  Playwright, pngjs, pixelmatch, happy-dom e i caratteri in `FUB_CLIENT`
  (`script/client.mjs`), di serie `apps/client` del repository che li
  contiene; nessun percorso della macchina resta negli script del ramo
  (`script/ricattura-tutto.sh` prende i due client come argomenti) · uno
  script che punta a `~/.cache/…` non gira su un'altra macchina, e la
  richiesta del secondo giro vuole il simulatore rifacibile dal repository.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · D12 B è fatta come la
  pagina Aspetto dell'app: densità, contrasto e accento si scelgono in S234
  e restano negli altri stati finché «Aspetto di serie» non li toglie; non
  c'è una riga apposta sopra lo schermo · è il gesto del prodotto, e una
  seconda via nel simulatore sarebbe un comando che l'app non ha.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · tutte le catture si sono
  rifatte in un colpo (`script/ricattura.mjs`, 632 foto del client più 248
  delle pagine dei piani), e le vecchie stanno in `prove/catture-vecchie/`
  sulla macchina; restano le sole `s2/lavagna*`, senza definizione · metà
  delle foto vecchie aveva il CSS di prima dei blocchi o un cassetto aperto
  per sbaglio, e il confronto dei pixel non diceva più niente. Una foto
  vecchia superata da una cartella più in alto (`aspetto`, `toast`, le note
  in Blocchi, Sorgente e Lettura, «Comandi» del foglio) non si rifà: non la
  usa nessuno.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · le pagine dei piani si
  fotografano con gli argomenti di Chromium del banco anche quando la foto
  vecchia era diversa: le schede della lavagna (`p-lav-*`) vanno a capo in
  un altro punto (2–3 % dei pixel) perché le foto vecchie avevano il
  «hinting» dei caratteri acceso · la pagina è la stessa byte per byte, e
  la foto nuova si rifà uguale (0 pixel diversi) con lo script del ramo.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · `piani/ricette.html` si
  fotografa dalla copia avvolta del simulatore (con `<!doctype html>`), non
  dal file grezzo · grezzo il browser lo apre in «quirks mode» e le misure
  cambiano; nel simulatore e nell'artifact la pagina è sempre avvolta.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · i due temi d'esempio
  (`blocchi/93-tema-*`) non entrano nelle catture (`cattura.mjs` li salta) e
  il simulatore li monta solo sugli stati che li vestono · non sono CSS del
  prodotto; montati sempre, avrebbero vestito ogni foto.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · «il DOM» nel piano vuol dire
  una cosa sola per provenienza: per una cattura il DOM del client di oggi
  (uguale o cambiato da un task di Scrittoio 2), per una composta quello
  della pagina del piano, per una nuova quello di `toppe/*.html` · la
  richiesta del secondo giro diceva che la frase «si copia il DOM» non
  diceva quale.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · il file nuovo col tipo
  diventa tre task: PA T43 (il menu «Nuovo» chiede il tipo, S34), PA T44
  (il documento e il foglio vuoti, in `fub-host`) e PA T45 (la misura con
  5.000 file, S253) · un task che tocca client, host e banco non sta nella
  misura di un coder medio; il menu mostra solo i tipi che hanno un comando
  dichiarato, così T43 non aspetta T44.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · `t-foglio-errore` diventa uno
  stato suo (S286, «Telefono: l'errore di un comando») e non è più il
  telefono di «Foglio: una formula sbagliata» · la cattura è l'errore di un
  comando della griglia, non un #DIV/0! in una cella: mostrarla come la
  stessa cosa al telefono era sbagliato.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · nel menu «Nuovo» la voce
  «Cartella» non ha scorciatoia · Ctrl+Shift+N l'avevo scritta io, e il
  client non la ha: una scorciatoia inventata nel prototipo finirebbe nel
  codice.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · ogni stato ha una
  provenienza (cattura, composta, nuova) e un numero S che non cambia più
  (`script/numeri-sim.json` cresce soltanto); da approvare sono le composte
  e le nuove, 118 su 286 · l'utente approva per numero («approvo tutto
  tranne S23»), e un numero che cambiasse farebbe approvare la cosa
  sbagliata.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · il CSS nuovo ha una fonte
  sola. Per Scrittoio 2 vince il prototipo approvato del suo piano
  (`PLAN-ui/scrittoio-2.html` di `piano/scrittoio-2`), e
  `script/prova-css-fonte.mjs` controlla che i 18 blocchi del simulatore
  che vengono da lì coincidano con i suoi, tolte le varianti «com'era», i
  commenti e gli spazi. Per i pezzi di questo giro la fonte è il blocco del
  simulatore (`blocchi/92-*` e `93-*`), con destinazione e task. La
  cattura monta i blocchi per la foto ma non li copia (`cattura.mjs`), e il
  simulatore li rimonta sopra ogni cattura · due copie dello stesso CSS
  prima o poi divergono, e il coder copierebbe quella vecchia.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · le catture (560 MB) restano
  fuori dal repository; nel repository la fonte delle catture sono i dati
  già impacchettati (`sim-dati-*.js`), e `DATI=<cartella> node
  script/costruisci-sim.mjs <uscita>` rifà la pagina uguale byte per byte ·
  così blocchi, toppe, scenari e vista si cambiano dal repository senza il
  server, e la prova dice se la ricostruzione è fedele.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · una cattura presa prima di
  un cambio dei blocchi si rifà (`script/ricattura.mjs`, coi blocchi e coi
  mod di oggi) · il simulatore monta i blocchi di oggi: una foto col CSS di
  allora non confronta più niente.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · le foto del confronto, anche
  quelle delle pagine dei piani (`script/cattura-piani.mjs`), usano gli
  argomenti di Chromium del banco (`bench/stage.mjs`) · senza, il testo si
  disegna diverso e ogni parola conta come differenza.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · nel confronto dei pixel si
  nasconde la riga dei dati della nota (il mod `datiNota` la mette nel DOM
  da copiare, la foto del client non ce l'ha), si coprono le toppe e i
  pezzi composti, e gli strati si confrontano solo a tutta larghezza · la
  pagina approvata è fotografata alla sua misura; a 700 px e al telefono lo
  strato è la stessa pagina che si adatta, e la differenza è attesa.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · i gesti del telefono sono
  provvisori come il telaio A (D1): una strisciata orizzontale di almeno
  60 px apre e chiude i cassetti, dal bordo (24 px) torna indietro, la
  pressione lunga (500 ms) apre il menu del tocco; vale anche sul testo, e
  il documento ha `touch-action: pan-y pinch-zoom` · senza `pan-y` il
  browser prende la strisciata per sé (`pointercancel`); il guscio mobile
  vero li decide nel piano del telefono.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · i tempi del simulatore
  (`setTimeout`) stanno sulla finestra del simulatore, non nello schermo ·
  lo schermo è un iframe senza `allow-scripts`, e lì un timer non scatta mai.
  Solo simulatore.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · Indietro salta lo stato di
  adesso nella storia e, senza storia, torna alla «casa» dello stato (il
  foglio per un dialogo del foglio) · Indietro deve portare sempre altrove.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · il clic sul velo di un
  dialogo del kit annulla (`kit/dialog.ts`); il velo delle impostazioni le
  chiude come × (`preferences/scrim.ts`); l'icona del binario del pannello
  già davanti chiude e riapre la colonna (`panels/rail.ts`, `railClick`);
  l'indice delle impostazioni scorre, dà il fuoco al titolo e segna la voce
  con `aria-current` (`jumpTo` di `panels/settings.ts`) · il simulatore fa
  ciò che fa il prodotto, anche dove la foto non c'è.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · la colonna della lavagna
  (toppa `lav-colonna`) scrive `data-tool` e `data-tools` come
  `kit/tool-rail.ts:126` e `:244` · è lo stesso kit del disegno, e il coder
  copia il DOM che il kit produce davvero.
- 2026-11-06 · fub-pre-alpha (simulatore v2) · `prova-sim.mjs` conta come
  «coperto» solo un controllo sotto qualcosa che non è un controllo; non
  conta chi è tagliato da un antenato che scorre o ritaglia, né chi sta
  sotto un velo, uno strato, un pannello o un menu aperto, o sotto la
  striscia del bordo del cassetto (`frame/peek.ts`); dopo ogni montaggio
  aspetta le animazioni finite (al più 1,5 s) · senza, l'elenco dei
  controlli cambia fra il movimento calmo e il ridotto, e i falsi allarmi
  nascondono quelli veri.
- 2026-11-05 · fub-pre-alpha (skin facile) · la richiesta del manutentore
  («se non è facile creare una skin non andiamo da nessuna parte») entra nel
  piano come PA T34–T42 e «Fatto quando» 9, con tre domande (D15 il nome del
  campo, D16 le icone, D17 l'aspetto dei due temi) · è una scelta di
  prodotto già presa dal manutentore; il pianificatore ha deciso solo il
  come, qui sotto.
- 2026-11-05 · fub-pre-alpha (skin facile) · l'ordine: la pelle che eredita
  e i caratteri in Fase A (T34, T35, T39, T40); gli strumenti dell'autore in
  Fase B dopo le Impostazioni di S2 (T36–T38); gli hook congelati per
  ultimi, dopo tutta la Fase C (T41); i temi d'esempio dopo il congelamento
  (T42) · si congela solo ciò che la pre-alpha mostra, quando non cambia
  più; i temi d'esempio provano lo snapshot, non un contratto che si muove.
- 2026-11-05 · fub-pre-alpha (skin facile) · i canali del loader diventano
  `caratteri`, `caratteri-tema`, `foglio`, `pelle`, `pelle-tema`,
  `preferenze`, `snippets`; senza `extends` tutto resta come oggi, byte per
  byte · un canale separato, e non una fusione dei testi, tiene le
  preferenze dell'utente sopra ogni pelle e lascia smontare il tema senza
  toccare la serie.
- 2026-11-05 · fub-pre-alpha (skin facile) · `extends` accetta solo
  `fub.serie`; ereditare da un altro tema è fuori · una catena di temi
  vorrebbe un ordine, i cicli e le versioni; nessun caso lo chiede adesso.
- 2026-11-05 · fub-pre-alpha (skin facile) · una «Modalità sviluppatore»
  (`developer.mode`, gruppo «Sviluppo», livello macchina, spenta) apre
  installare e collegare da cartella; la regola sta nell'host, non solo nel
  bottone; un tema collegato alla volta, con fiducia «In sviluppo» · è la
  stessa idea dei temi in sviluppo che `TRUST_LABELS` sa già dire, e un
  programma non può accenderla da sé.
- 2026-11-05 · fub-pre-alpha (skin facile) · i caratteri del tema: le regole
  `@font-face` le scrive il loader dai campi del manifest (woff2 fra gli
  asset, firma `wOF2`, 8 file, 2 MiB l'uno, 6 MiB in tutto); `@font-face`
  resta vietato nel CSS · un `src:` scritto a mano potrebbe chiamare la
  rete; la CSP non cambia (ha già `font-src data:`).
- 2026-11-05 · fub-pre-alpha (skin facile) · le icone del tema (se D16 è A o
  C) passano `PATH_DATA` come il registro di oggi; un nome che nessuno
  disegna è un avviso nella diagnosi, non un rifiuto · i moduli registrano
  le loro icone quando si caricano, quindi al montaggio del tema non tutti i
  nomi ci sono ancora.
- 2026-11-05 · fub-pre-alpha (skin facile) · al ricaricamento di un tema
  collegato, un fascio rifiutato lascia montato l'ultimo buono (non la
  serie) e mostra la diagnosi con l'ora · chi scrive il tema salva spesso
  file a metà; cadere sulla serie a ogni errore farebbe lampeggiare l'app.
- 2026-11-05 · fub-pre-alpha (skin facile) · il codice vince sulla
  richiesta: `contract.json` è cambiato in 12 commit (non 11); `install_theme`
  c'è già nell'host senza IPC; la fiducia `development` c'è già · scritto in
  «Differenze fra piani e codice», 28–36.
- 2026-11-05 · fub-pre-alpha (secondo giro) · un coder alla volta, più al
  massimo un pianificatore, anche in questo file (prima diceva «al massimo
  tre») · è la regola dell'utente dal 2026-11-04; le «ondate» del piano sono
  file, una dopo l'altra. Stima scritta in «L'ordine»: 7–9 settimane.
- 2026-11-05 · fub-pre-alpha (secondo giro) · task nuovi decisi dal
  pianificatore: PA T25 (il controllo degli aggiornamenti vede le
  pre-release: `/releases/latest` non le dà), T26–T30 (T14 diviso in sei
  task, 27 compiti), T31 (l'APK di debug x86_64 parte in un emulatore della
  CI, senza action di terzi), T32 (`![[x.pdf#page=3]]`) · ognuno chiude un
  buco fra «Fatto quando» e il codice; le ragioni sono nelle loro sezioni.
- 2026-11-05 · fub-pre-alpha (secondo giro) · PA T4: R01 si prova con un
  test sui tre chiamanti di `release()` prima di correggere, e si chiude se
  non si riproduce; niente `demo.unsaved` · `release()` ritorna già
  `CloseResult` e `dismissIfUnwatched` tiene il testo non salvato.
- 2026-11-05 · fub-pre-alpha (secondo giro) · l'MSI usa
  `bundle.windows.wix.version = 0.2.0.N` (N di `prealpha.N`), con la
  guardia; se l'aggiornamento su Windows lascia due voci, le note dicono di
  disinstallare prima (PA T22, T23) · il `MajorUpgrade` di Tauri sostituisce
  la voce di prima, ma va visto su Windows.
- 2026-11-05 · fub-pre-alpha (secondo giro) · la proposta MCP «vista e
  accettata in Fub» esce dalla pre-alpha e va in A1 F5 («L'assistente
  dentro Fub»); PA T23 prova i flussi MCP che ci sono (`fub_write` con la
  base, `fub_canvas_apply` in prova e davvero, la ricetta proposta) ·
  nessun task la costruiva.
- 2026-11-05 · fub-pre-alpha (secondo giro) · due domande nuove per
  l'utente: D13 (la prova di K2 prima del merge di #290, come dice K2 D-2;
  consiglio A) e D14 (il nome «FubDraw» nelle frasi che le persone leggono;
  consiglio A). PA T33 aspetta D14 · cambiano ciò che si vede o una regola
  che l'utente aveva scritto.
- 2026-11-05 · fub-pre-alpha (secondo giro) · scelte dell'utente: D3 = A
  (disegnare ora N6 T26–T28 nel simulatore), D4 = A (le pagine dei piani
  composte nella cornice di Scrittoio 2, con le barre nel kit), D5 composte
  tutte e due, D12 = B (densità, contrasto e accento cambiano davvero il
  simulatore).
- 2026-11-05 · fub-pre-alpha (pianificatore) · definizione confermata
  dall'utente: gli otto punti di «Fatto quando» del piano; dentro tutti i
  piani aperti tranne K6; computer più un APK Android di prova segnato
  «sperimentale»; pre-release pubblica `v0.2.0-prealpha.1`, con #289 · scelte
  dell'utente, date con le domande della pianificazione.
- 2026-11-05 · fub-pre-alpha · «il blocco di scrittura in sola lettura» entra
  come PA T3: i comandi in sola lettura non prendono `write_turn()` in
  `FubSession::invoke_command` · nella pre-alpha l'AI legge (MCP,
  `canvas.read`) mentre la persona scrive; l'issue che N7 (2026-11-04)
  prometteva non è mai stata aperta, e il task la sostituisce.
- 2026-11-05 · fub-pre-alpha · N6 «v1 senza T79» vuol dire senza T79–T85 e
  T88 · T80–T84 dipendono da T79 e da PdfCraft P1, P2 e P4, T85 da T82, T88
  da D-20 (il piano dei CSV, che non c'è): sono le dipendenze scritte nel
  piano di N6.
- 2026-11-05 · fub-pre-alpha · `fub:abi@0.2.0` si congela nella fase A (PA
  T6, T7), non alla fine · nessun piano dentro tocca `wit/fub/abi.wit`
  (verificato su tutti i rami): la guardia stretta protegge da subito il
  lavoro delle fasi B e C.
- 2026-11-05 · fub-pre-alpha · il corpus senza perdite (PA T13) entra nella
  fase A e si allarga quando K5 e N4 entrano · ogni piano unito dopo lo deve
  tenere verde, e un difetto si trova presto.
- 2026-11-05 · fub-pre-alpha · Scrittoio 2 T23 contro N6 sulla lavagna: vince
  N6, e S2 T23 aggiunge solo l'icona · N6 ha il prototipo approvato
  `lavagna-schede` (T25, 2026-11-04). S2 T22 contro K5 (la testa del
  disegno) resta una domanda (D5), perché cambia ciò che si vede.
- 2026-11-05 · fub-pre-alpha · il simulatore scrive il corpo del testo a 18,
  il valore di S2 T11, anche dove il prototipo approvato di S2 mostra il 17
  del finto del banco · il simulatore mostra il prodotto dopo S2; è la sola
  differenza col prototipo approvato (stato `impostazioni`).
- 2026-11-05 · fub-pre-alpha · i sedici test instabili aperti entrano come tre
  task (PA T19–T21): 200 corse o la causa; la quarantena la decide l'utente ·
  la pre-alpha chiede la CI completa verde sul commit del tag.

- 2026-11-05 · k3-motori · T17, la scena `window-document` aspetta di nuovo
  che lo strato d'avvio se ne sia andato dopo aver ricaricato la pagina, come
  fa `prepareScene` · perché: la corsa 42045342312 l'ha fotografata col
  marchio fermo (93% di pixel diversi, nelle due luci). È una gara del banco
  arrivata con il piano del caricamento (#308), uguale su `main`: la scena
  ricarica la pagina dopo l'attesa comune, e quell'attesa non la copriva più.
  Correzione piccola del banco, la baseline non cambia; in prova locale 0 su
  24 foto con lo strato.
- 2026-11-05 · k3-motori · T17, il finto host del banco dichiara
  `chrome.sidebar.visible` e `chrome.inspector.visible` quando la scena apre
  una cartella di Excel (`workbook=1`), come l'host vero (`fub-host`) · perché:
  le scene della barra dei fogli chiudono i due pannelli e senza la
  dichiarazione la scrittura falliva, così le foto del runner tenevano
  l'avviso «Non ho potuto ricordare come hai lasciato i pannelli» e il 2 sulla
  campanella. Correzione piccola del banco, nessun cambio di ciò che l'utente
  vede nel prodotto; le scene delle Impostazioni non cambiano (d90a09d0).
- 2026-11-05 · k3-motori · T19, risposta dell'utente alla scelta aperta qui
  sotto: D, la griglia non cambia altezza durante la tenda, senza salti né
  bande scure. Fatto così: per la durata della corsa la griglia e chi le sta
  sotto tengono l'altezza che avevano prima del gesto, con un margine
  negativo in fondo che li fa passare sotto la barra dei fogli; a corsa
  finita (e allo smontaggio) il margine se ne va e la griglia è alta quanto
  la parte che si vede · perché: la D alla lettera, la griglia sempre alta
  come a nastro chiuso, nasconderebbe sotto la barra dei fogli la barra di
  scorrimento orizzontale e le ultime righe, e il motore usa `clientHeight`
  in più di dieci posti. Così si vede la D durante la corsa e a riposo non si
  nasconde niente. Il margine è uno stile fermo, non animato: la regola 3 del
  banco resta verde. Un'inversione a metà corsa riparte dalle altezze di
  prima del primo gesto.
- 2026-11-05 · k3-motori · T19, ciò che cambia forma o se ne va mentre era
  ancora in corsa (un foglietto che si richiude a metà apertura, i foglietti
  di una sezione lasciata a metà entrata, la scheda della tabella che
  scompare mentre compariva) lascia un'immagine (`moto/prepareExit`) che
  svanisce da dove si vedeva; chi tiene la forma prosegue dalla sua posa ·
  perché: con solo `transform` e `opacity` un riquadro che cambia misura non
  può proseguire, e la regola 4 del banco vuole che niente salti. Il banco
  dice ora com'era e com'è il riquadro che salta (`was`, `is`). Provato e
  tolto: misurare soltanto la parte visibile dei riquadri, che faceva saltare
  concentration e rich-reading senza aiutare il ritiro. Aperto: nel ritiro a
  metà riapertura la griglia cambia altezza (92 px) e il suo bordo di sotto
  non può proseguire; la scelta è dell'utente.
- 2026-11-04 · k3-motori · T18, al telefono i bottoni della barra dei fogli
  restano a 44 px, la regola della shell mobile, e non 38/88 come nel
  prototipo; la risposta dell'utente: «i tasti ok a 44px» · perché: la
  misura del tocco vale per tutta la shell mobile, e un'eccezione solo per
  la barra la romperebbe.
- K3 T15, le differenze accettate: in sola lettura un esito con modifiche si
  scarta e il provider riparte dal giornale confermato
  (`#openWorkbook(#confirmedJournal)`), invece di applicarlo;
  `setCommandEffects` e `servesCommands` nel motore, perché sia lui a sapere
  quali comandi passano in sola lettura; `READ_ONLY_DIALOGS` lascia aprire
  in sola lettura le finestre scritte a mano che non cambiano niente (find,
  goTo, goToSpecial, printPreview, nameManager); un comando `legge` con un
  parametro obbligatorio apre prima il modulo. Nella finestra del risultato
  i valori lunghi vanno a capo (`overflow-wrap: anywhere`), i numeri restano
  a precisione piena (il prototipo arrotondava a due decimali, che per un
  risultato da copiare perde dati), e `.grid-dialog-error` usa il colore del
  testo perché il rosso scuro del prototipo stava a 4.01:1. Le foto strette
  del banco sono a 1016 px (foglio 700 px), perché sotto 800 px parte la
  shell del telefono. Restano note per T17: in sola lettura «trova e
  sostituisci» rifiuta le sostituzioni dal motore, le voci di menu che
  cambiano non fanno niente, «1 celle» viene dal prototipo.
- K3 T14 (e3b8afc0): il menu «Comandi» è `editors/grid/menu-comandi.ts`
  (`openCommandMenu`) agganciato alla fila `quick` della barra; i comandi
  che la barra non ha passano da una seconda istanza della tavolozza
  (`mountGridPalette` dentro `ribbon/ribbon.ts`, vive quanto la barra).
  `ui/menu.ts` ha tre opzioni nuove (`label`, `fullSearch`,
  `reachDisabled`); la ricerca piena tiene l'altezza del posto e scorre.
  Scarti dal prototipo: il tooltip del gettone è «Comandi» e «Tutti i
  comandi del foglio» è l'aria-label del menu; l'icona è `outline` perché
  `ribbon/icons.ts` era fuori dai Tocca (da rivedere in T17 col prototipo);
  la scena `grid-commands-search` usa una ricerca senza risultati perché con
  testo lo Spazio scrive nella ricerca e la regola tastiera dell'a11y la
  boccerebbe; nessuna scena sotto 560 px (scene.test vuole finestre ≥ 800
  px; il gettone senza nome lo mostra `mobile-grid-ribbon`). Restano: il
  piede del menu non resta fisso in fondo nelle ricerche lunghe; le baseline
  delle scene nuove e di `mobile-grid-ribbon` dal runner (T17).
- K3 T13, dopo la CI di 8493f177: effetto.rs cadeva sul runner perché
  review.spelling chiede l'elenco di parole del sistema
  (/usr/share/dict/words), che il runner non ha, e GridCraft rifiuta il
  controllo prima di toccare la cartella. L'orchestratore accetta quel solo
  rifiuto, per i comandi review.*, come «non provato» (lo stampa); con
  l'elenco il comando gira e la prova vale. Provato in locale nei due modi
  (con l'elenco, e con l'elenco coperto in uno spazio dei nomi).
- K3 T13 integrata (4f244e0d). Gli effetti sono 250 cambia, 31 legge, 22
  mostra (il prototipo ne dice 250/29/24, il piano 249/29/24).
  L'orchestratore tiene la regola del piano, provata da effetto.rs, al posto
  dei conti: view.normal, view.split, view.customViews e
  formulas.watchWindow scrivono nel giornale e passano fra i Cambia (il
  prototipo li dice mostra o legge); insert.chartRecommendations,
  data.scenarioManager e file.printPreview (legge) e file.exportPdf (mostra)
  lasciano commit.edit vuoto e restano accesi in sola lettura (il prototipo
  li dice cambia). La tavolozza scrive «Scheda X della barra» solo se la
  barra mostra la scheda e il gruppo del posto, altrimenti «Comando del
  foglio di calcolo»: file, draw e pivot non hanno testi della barra, e i
  testi del menu sono di T14. Toccati in più palette/form.ts e form.test.ts,
  dove sta il tipo CatalogCommand. Rischio: l'effetto vale per comando, non
  per parametri.
- 2026-11-04 · K3 · T18 integrato con i bottoni a 44 px al telefono. La
  shell mobile impone ai bottoni almeno 44×44 (`mobile.css`), e il prototipo
  non ne teneva conto: al telefono i gruppi chiusi impilati sono alti 44
  invece di 38, il vassoio 100 invece di 88, Dati ha 0 gruppi aperti su 4
  invece di 1, Inserisci scorre di 61 invece di 54. Perché: abbassare un
  bersaglio del dito sotto il minimo della shell è una scelta di
  accessibilità e cambia il «Fatto quando», quindi è dell'utente; finché non
  risponde resta la regola della shell, che non tocca il resto del lavoro
  (un'eccezione sarebbe solo CSS dentro `.grid-ribbon`). Le baseline delle 9
  scene nuove arrivano dal runner con T17; fino ad allora `bench/scene.test`
  «ci sono tutte» resta rosso.

- 2026-11-05 · griglia-celle · D-1…D-6 e D-8: l'utente «seguo i tuoi
  consigli». Valgono B1–B4, B6, B7 e «coperte» come sono scritte; in più,
  come l'orchestratore aveva consigliato, il segno della copia (D-1) e la
  velocità della selezione (D-5) diventano due preferenze in Impostazioni
  (`editor.grid.copy-mark`, `editor.grid.selection-speed`), con di norma la
  scelta del prototipo: il task nuovo T9, fra T6 e T8. È l'unico lavoro
  nell'host del piano (due voci in `settings.rs`, nessuna porta) · perché:
  l'utente vuole il prodotto più personalizzabile possibile e il consiglio
  dato a D-1 e D-5 era «di norma come il prototipo, più una scelta in
  Impostazioni»; la lettura che le preferenze facciano parte del consiglio
  seguito è dell'orchestratore, ed è scritta nel rapporto all'utente.
- 2026-11-04 · griglia-celle · D-7, la selezione col puntatore: «scivola»,
  la risposta dell'utente («in celle dei fogli voglio selezione del
  puntatore -> scivola sempre»). Il puntatore usa le regole dei tasti; B5,
  T3 (regole del passo, prove, «Fatto quando» di g3-mouse-fitto) e la scelta
  del prototipo cambiano di conseguenza · perché: l'utente preferisce il
  moto di prima anche se un lato che cala mostra per un attimo qualche cella
  non scelta.
- 2026-11-04 · Celle dei fogli · terzo giro sul movimento, D-7 e D-8
  (l'utente: «un po' glitchata… la velocizzerei leggermente», «per una
  frazione di secondo… una porzione maggiore di superficie», «glitcha e esce
  dal normale funzionamento e seleziona male il tutto»). Le cause, provate
  sul prototipo di prima con una sonda a 1000 Hz (`probe5.mjs` e
  `analyze5.mjs` in `/home/fubeo/.cache/fub-k1/tmp/griglia-moto3/`: 9 stati,
  1280 e 390 px, CPU 1× e 4×, più `pointermove` per fotogramma) e coi
  fotogrammi dipinti: (1) le corse WAAPI annullate a ogni cella restavano
  dipinte dal compositore, poi la selezione saltava di circa 200 px; (2)
  anche i lati che calano scivolavano, quindi la selezione mostrava celle
  non scelte: 1777 fotogrammi a 1280 px, fino a 509 px, e 98 dei 240
  dipinti; (3) un bersaglio nuovo ereditava la velocità: 39 fotogrammi oltre
  il bersaglio e 276 all'indietro; (4) il moto dipendeva da quanti eventi
  arrivano in un fotogramma: con lo stesso bersaglio finale la velocità di
  partenza andava da 0 a 7097 px/s; (5) le maniglie del tocco nella colonna
  bloccata stavano 3,5 px fuori posto (origine CSS al centro, corsa
  calcolata dall'angolo); (6) la cella sotto il puntatore non si rileggeva
  allo scorrimento né al rilascio, come nel prodotto; (7) il quadratino e le
  maniglie del tocco si tagliavano per zona come i lati, già nel prototipo
  che l'utente ha provato: sul filo del blocco un tondo diventava due ovali
  con una cucitura bianca, quattro pezzi su B2, dopo uno scorrimento di lato
  ne restava uno spicchio sul filo, e del quadratino di A5 restavano 4 px;
  la sonda li vede divisi o tagliati in 464–1586 fotogrammi per giro
  (`maniglia/confronto-v5.png`). Scelto: un motore solo, con il bersaglio,
  la posa mostrata e un passo per fotogramma (un evento cambia solo il
  bersaglio); nessuna velocità all'indietro, un tetto alla radice lenta
  della molla, niente oltre il bersaglio; col puntatore il modo «segue» (il
  lato che cala salta, quello che cresce scivola); la cella riletta allo
  scorrimento e al rilascio; i segni d'angolo un pezzo solo, intero, nel
  livello della zona del loro angolo, coperto dalla fascia ferma come le
  celle, e presi dove si vede l'angolo (B7). Dopo, la stessa sonda: zero
  difetti in 44 900 fotogrammi nei quattro giri, segni d'angolo compresi, e
  in 334 dipinti; `sim.mjs` zero su 600 gesti simulati con due semi (272 954
  e 295 127 fotogrammi); il gestore del puntatore costa come prima (al 99°
  percentile 1,2 ms per fotogramma). D-7 resta all'utente: «segue» è
  consigliato perché tiene il moto un po' più svelto che l'utente vuole e
  non mostra mai una cella non scelta, ma mentre cresce ne mostra qualcuna
  in meno (fino a 341 px a 1280); «salta» è la lettura stretta di «mai
  un'area diversa» (zero fotogrammi diversi); «scivola» è il moto di prima
  senza i salti, con la porzione maggiore (fino a 507 px). D-8 resta
  all'utente: «coperte» è consigliato perché la maniglia la sposta lo
  scorrimento del browser insieme alle celle, senza ritardo, ed è la regola
  di tutti gli altri segni; «sopra» tiene il tondo intero sul filo (con la
  sua regola la sonda vede 122–131 pezzi saliti sopra la fascia per giro, a
  1280 e 390 px e con la CPU 4×, tutti interi e al posto giusto, e zero
  difetti), ma lo sposta lo script un fotogramma dietro le celle e quando
  l'angolo passa sotto la fascia torna giù di colpo.
- Celle dei fogli, secondo giro sul movimento (l'utente: «per una frazione
  di secondo viene selezionata una porzione maggiore»). Causa: quando la
  selezione passava la riga o la colonna bloccata, i lati e le fasce della
  zona nuova comparivano già alla misura finale (in dissolvenza) mentre il
  resto scivolava ancora, e uscendo sparivano di colpo. Scelto: ogni pezzo
  che compare o se ne va durante una corsa corre con gli altri dalla stessa
  geometria, uscendo dal filo del blocco o rientrandoci. Sonda su 21 gesti
  (clic, Maiusc, frecce svelte, trascinamenti, pagine, Home, oltre il
  blocco) a 1280 e 390 px: 0 fotogrammi con un pezzo fuori dal bordo; stato
  finale uguale con e senza movimento.
- Celle dei fogli, il movimento dei segni (richiesta dell'utente: «un po'
  glitchata», «la velocizzerei leggermente»). Nel prototipo il velo usciva
  dal bordo durante la corsa, un tasto tenuto giù ripartiva ogni volta da
  fermo, l'anello e il velo sparivano di colpo e la molla snap rimbalzava di
  2 px. Scelto: una sola geometria di dieci numeri per tutti i pezzi, una
  molla per numero con la velocità che si conserva, l'anello e il velo
  sempre presenti che crescono dal bordo, e due molle della griglia smorzate
  al punto critico, GLIDE 1400/75 e SLIDE 700/53, in cima a grid-motion.ts,
  al posto di snap e soft: circa il 30 % più svelte e senza rimbalzo.
  moto/spring.ts non cambia. Misurato con le sonde: 0 fotogrammi col velo
  fuori dal bordo, stato finale uguale con e senza movimento.
- Griglia-celle · piano nuovo, scritto dal pianificatore di K3 il 2026-11-03
  sulla richiesta dell'utente di portare le celle dei fogli al livello della
  barra: 16 difetti misurati, otto task (T1 | T2 | T3 | T4 T7 | T5 | T6 |
  T8), prototipo PLAN-ui/celle-griglia.html. Il ramo nasce da
  piano/k3-motori @ 06e054c8 per avere la barra e il prototipo di K3
  accanto; il primo task parte solo dopo che T19 di K3 è integrato, e allora
  piano/k3-motori si unisce in questo ramo tenendo il PLAN.md della griglia
  (il PLAN.md di K3 resta su piano/k3-motori). Le domande D-1…D-6 sono
  all'utente; i default B1–B6 valgono finché non risponde.
- K3 · D-7 (il foglietto chiuso della variante C): l'utente ha scelto
  l'ibrida il 2026-11-03, due o più chiusi a pila alti 38 px, uno rimasto
  solo a tessera alta quanto la barra (80 px). Il pianificatore l'ha scritta
  in T18, nella tabella «Dal prototipo» e nel Cancello; pila, tessera e
  dorso restano nel prototipo solo per confronto. Le varianti A e B non
  cambiano. Il piano delle celle della griglia (16 difetti misurati) è un
  piano a parte, piano/griglia-celle, perché tocca gli stessi file di T14,
  T15, T18 e T19.
- 2026-11-03 · K3 · risposta dell'utente al terzo prototipo della barra: la
  variante C (i riquadri sollevati) e le animazioni piacciono («stupenda»,
  l'apertura sul posto di Allineamento e Carattere «bellissima e comoda»,
  anche pensando al telefono). D-6 = C; A e B non piacciono e restano come sono, senza altro lavoro. Un solo difetto di C, che blocca
  l'approvazione del gruppo chiuso: il gruppo ripiegato (nome sopra, icona e
  freccia sotto, tanto spazio vuoto, proporzioni sbilanciate) è «grezzo» e
  va ridisegnato dal pianificatore prima di T18. Chiesto anche di
  pianificare le celle della griglia (oggi sulla 1432 ci sono difetti di
  disegno e animazioni povere) allo stesso livello della barra.
- 2026-11-03 · K3 · T11 integrato (95cd097e..1cfcca49): ogni DocumentSession
  ha una chiave di apertura, fatta prima della lettura e chiusa da un'uscita
  sola (#release), e tutte le letture e scritture della sessione la passano;
  RICH_FORMAT_IDS è tolto; un presidio sull'AST di TypeScript vieta
  openDocument, documentClosed e la scrittura con chiave fuori dalle
  sessioni; fuori da «Tocca» il coder ha aggiornato sei helper dei banchi e
  tre e2e, perché documentClosed è ora obbligatorio nell'API, senza
  indebolire asserzioni · dopo un ricaricamento della finestra le chiavi
  vecchie restano nell'host fino alla chiusura del vault o al tetto di 1024:
  è scritto in motori.md, e non serve codice perché il tetto LRU le
  richiude.
- 2026-11-03 · K3 · T10 integrato (d94cd18f..ed10cc56): le letture semplici
  non aprono un documento nel motore, solo una chiave di apertura (OpenKey)
  lo tiene aperto; quando le chiavi sono troppe si chiude quella usata meno
  di recente (LRU) e non la più vecchia, perché un documento appena
  riguardato non deve perdere la sua prova; Host::open_keys esiste per i
  test e per l'host finto; la pagina motori.md la aggiorna T11 · il piano
  diceva «la più vecchia», ma con l'LRU un documento in uso non si richiude
  sotto le mani.
- 2026-11-03 · K3 · D-5 (b): i nomi dei gruppi sulla barra dei fogli
  restano, ma discreti (grigi, poco evidenti, eleganti); il prototipo
  rifatto non è approvato e si rifà una terza volta, con un'organizzazione
  della barra nuova invece di quella di Excel, più identità di Fub, meno
  spazio vuoto sotto e le animazioni predisposte · parole dell'utente («mi
  piace la variante B con i nomi … un po' più discreti … in un grigio»,
  «l'organizzazione della barra mi sembra proprio una copia rispetto a
  Excel. vorrei qualcosa di nuovo, qualcosa di più bello … predisposte anche
  le animazioni»).
- 2026-11-03 · K3 · T10: l'utente dà l'OK al cambio dell'IPC (read_document
  e write_document con open?, document_closed con {open}, al più 1024 chiavi
  per vault) · parole dell'utente («ok»): le letture semplici non tengono
  più aperti i documenti; la riga nel piano la scrive l'orchestratore quando
  il pianificatore della barra ha finito.
- 2026-11-03 · K3 · il prototipo di T12 non è approvato: la barra
  multifunzione dei fogli va ridisegnata nello stile di Fub (moderno,
  minimale, stondato) invece che come Excel; si comincia dai fogli, e i
  documenti e le altre modalità la riprenderanno più avanti, quindi in K3 la
  barra degli altri editor non cambia · parole dell'utente; il menu
  «Comandi» resta, con la barra nuova.
- 2026-11-02 · K3 · Le risposte dell'utente a D-1…D-4 (e merge-k3,
  ci-soglia): D-2 (c), T8 unito e una lettura conta come apertura solo con
  la chiave di una sessione della shell, che la chiude in ogni uscita
  (contratto IPC cambiato: T10, T11); D-3 (c), un menu «Comandi» vero per i
  fogli, con il prototipo T12 da approvare prima di T13–T15, un posto e un
  effetto per ogni comando; D-4 (a), K3 si chiude e la memoria della WebView
  va in un piano a parte; il merge solo dopo la CI completa e la revisione
  (T17); il limite di R1 non si alza · ogni cosa che apre un documento lo
  deve chiudere, un comando che si trova solo con una scorciatoia è
  nascosto, e un numero rosso non si nasconde alzando la soglia.
- 2026-11-02 · K3 · T9: la misura del cancello prima (cb4213ec, codice di
  620f0acd) e dopo (c5851334) sulla stessa macchina, tre giri R1/S1/S6
  alternati per lato sotto Xvfb e i banchi; T8 non misurato. L'avvio e i
  banchi passano; gli obiettivi di R1 no, per la WebView: lo segno come
  fatto perché il «Fatto quando» di T9 è la pagina col giudizio, e il
  cancello va all'utente come D-4. In tempi.rs la lettura dopo un'altra
  cartella chiusa costa 6–15% in più (malloc_trim di T5): annotato, non
  abbassato nessun tetto.
- 2026-11-02 · K3 · T7: i titoli dei 303 comandi e i nomi dei campi stanno
  in un catalogo dei testi a parte (`editors/grid/palette/strings.ts`),
  caricato col foglio, e non in `i18n/catalog.ts`, per non gonfiare i testi
  della shell; i valori delle scelte restano come li scrive il catalogo. La
  finestra costruita dai campi serve ai 106 comandi con parametri
  obbligatori e chiede solo la forma principale; i 197 senza partono subito
  sulla selezione, come il pulsante della barra; quelli con una finestra
  scritta a mano aprono quella. Un comando spento resta in elenco col motivo.
  I comandi compaiono anche nel lanciatore dello Scrittoio. Limiti noti: i
  comandi che leggono soltanto non mostrano il risultato; due comandi hanno
  lo stesso titolo «Riempimento rapido» e si distinguono dalla scheda.

- 2026-11-02 · K3 · T8 (branch `piano/k3-ipc-motori`, in attesa di D-2):
  `Host::warm_engine` e `Host::document_closed` hanno nomi inglesi come il
  resto di `fub-host`; l'host sa quali documenti ricchi sono aperti dalle
  revisioni che ha dato alla shell (al più otto per documento) e dimentica la
  prova a vuoto per revisione (`MotoreDocumenti::dimentica`, pubblica); il
  client scalda dopo 300 ms di puntatore fermo e solo i tipi con un motore,
  e avvisa la chiusura da `DocumentSessionCollection.close`. · La revisione è
  già l'impronta dei byte con cui il motore ricorda la prova: niente disco da
  rileggere. Limite noto: le letture fuori da una sessione (l'anteprima della
  ricerca) contano come aperture senza chiusura, e allora la cache resta fino
  alla chiusura del vault.
- 2026-11-02 · K3 · `scripts/check.sh --rapido` fa girare i test di
  `fub-abi` anche quando il diff tocca soltanto documenti. · Un riquadro
  doppio nel grafo di `overview.md` è passato verde in locale e rosso in CI:
  `dependency_invariant` legge i documenti ma girava solo se cambiava un
  crate.
- 2026-11-02 · K3 · T4: `importa` e `verifica_copertura` ricevono un
  `Adattamento` dell'adattatore (posti dei menu, lessico dei nomi nudi dei
  parametri, correzioni per comando) e restituiscono tutte le mancanze, non la
  prima; `Modulo::da_schema` prende il lessico, differenza dal piano che lo
  voleva dal solo schema. Il catalogo dei fogli ha 303 comandi, 43 non serviti
  con il loro perché e 75 solo nella tavolozza. · Lo schema del motore scrive
  spesso nomi nudi (`range`, `at`) senza tipo: senza lessico i campi
  sarebbero tutti testo libero. I tipi del lessico vengono dal codice di
  GridCraft; alcune scelte portano nomi del motore (il tema «Craft») che la
  shell non deve mostrare così come sono.
- 2026-11-02 · K3 · T5 e T6: il motore dei fogli conta le istanze aperte con
  una `Presa` (cade l'ultima, si svuotano le sue cache); le cache dei documenti
  (le prove a vuoto, `documenti.prove`, con la stima dei byte misurata sul
  corpus) e i dizionari del correttore (`correttore.dizionari`) si svuotano
  alla chiusura dell'ultimo vault, passando da `fub-host/src/rich.rs` e da
  `fub_features::proof` senza nominare WordCraft · perché: chi chiude non deve
  sapere quali motori ci sono. Rischi annotati: lo svuotamento dei fogli gira
  sotto il lucchetto della superficie della griglia del kernel (toglierlo vuol
  dire toccare `fub-kernel`/`fub-host`); svuotare i dizionari toglie anche la
  sillabazione, che si ricostruisce alla prima richiesta.
- 2026-11-02 · K3 · Il test di copertura dei comandi (T4): la regola sta in
  `fub-motori` (`catalogo`, provata con specifiche finte in
  `crates/fub-motori/tests/copertura.rs`), il test vero sul motore dei fogli
  in `crates/fub-format-xlsx/tests/copertura.rs`; `fub-motori` non dipende
  da nessun adattatore, nemmeno nei test (differenza dal piano, che diceva
  una dev-dipendenza da `fub-format-xlsx`) · perché: ADR 0236, e ogni motore
  che verrà usa la stessa regola dal suo adattatore.
- 2026-11-02 · K3 · `check-motori.mjs` ammette `rfd` solo se lo porta
  `tauri-plugin-dialog` (i dialoghi di sistema della shell di Fub, non
  l'interfaccia di un motore); «librerie doppie» sono i nomi in due o più
  versioni (45 con tutte le feature e tutte le piattaforme), non i 61 nomi di
  `cargo tree -d`, che conta anche la stessa versione ripetuta · fonte:
  report del coder di T2, accettato dall'orchestratore.
- 2026-11-02 · K3 · Lavoro di notte senza l'utente: le domande del «Chiede
  sempre» si raccolgono in `PLAN.md` (D-1…D-3) e intanto vale la scelta più
  sicura e reversibile; i due IPC nuovi (scaldare, «documento chiuso») si
  scrivono su un branch a parte, `piano/k3-ipc-motori`, e non entrano nel
  branch del piano senza un sì; nessun merge · fonte: l'utente («voglio che
  tu implementi più parti possibili durante la notte … segui il piano»).
- 2026-11-02 · K3 · `fub-motori` non nomina nessun motore: dà `Pigro<T>`,
  `Servizi`, `Budget`, `Cache`, il catalogo e un registro `Motori` dinamico in
  cui ogni adattatore iscrive il suo motore («fogli», «documenti»); servizi e
  registro unici nel processo · perché: solo gli adattatori nominano i motori
  (`check-engine-boundary.mjs`, `GRIDCRAFT_OWNERS`, `WORDCRAFT_OWNERS`) e un
  campo per motore farebbe un ciclo fra `fub-motori` e gli adattatori; ADR
  0236.
- 2026-11-02 · K3 · `rayon` (gruppo di thread dei motori, suo e con un nome)
  e `libc` (`malloc_trim` su glibc) diretti in `fub-motori`: erano già
  nell'albero, nessun crate nuovo · fonte: `Cargo.lock` (rayon 1.12 da
  tantivy; libc 0.2 come in `fub-kernel`).
- 2026-11-02 · K3 · Scheda grafica e archivio dei caratteri non entrano in K3:
  nessun motore acceso li usa e `wgpu` sarebbe una dipendenza nuova; arrivano
  col primo motore che li chiede · domanda D-1 per l'utente.

- 2026-11-05 · lavagna-in-codice · le risposte dell'utente: D1 (a), D2
  (a), D3 (a), D4 (a), D5 (b), D6 (a). Con D5 (b) l'anteprima scrive il
  testo vero delle schede con i caratteri che `draw` incorpora già
  (`draw.rs`, `FACES`: Inter, Literata, JetBrains Mono, SIL OFL 1.1), mai
  quelli di sistema · perché: l'utente vuole la qualità maggiore; il
  costo in byte che la domanda temeva è già pagato da `draw`, quindi niente
  dipendenze né caratteri nuovi, e la stessa lavagna dà gli stessi pixel
  ovunque.
- 2026-11-05 · caricamento · scelta dell'utente (A): il banco del moto non
  conta come residuo la `transform: scale(1, 1)` che CodeMirror lascia sui
  suoi strati (`.cm-layer`) dopo la cascata d'avvio, che scala il riquadro a
  0,98; la cascata resta com'è. L'eccezione vale solo per la scala neutra e
  solo sull'elemento `.cm-layer` (`editorLayerIdentity` in
  `bench/motion-rules.mjs`) · l'altra strada era togliere la scala dalla
  cascata, cioè cambiare ciò che si vede all'avvio.

- 2026-11-04 · caricamento · piano concluso. `bench:lampo` entra in CI nel
  job del banco visivo e in `ci-required`. Il controllo completo locale è
  verde salvo le otto baseline `avvio-*`, che arrivano dal runner, e quattro
  test a tempo (`runtime`, `engine`, `diagnostics`, `tips`) scaduti sotto
  carico e verdi da soli. Il rosso di «i test del workspace» nella corsa
  41910733616 era il runner senza spazio su disco: rifatto, verde.

- 2026-11-04 · caricamento (orchestratore) · lo stile dello strato d'avvio
  esce dai tre HTML: `<link id="avvio-stile">` verso `public/avvio/avvio.css`,
  e il `<noscript>` carica `public/avvio/senza-js.css`. Il piano lo voleva in
  linea, contando su `style-src 'unsafe-inline'`, ma Tauri mette un nonce a
  ogni `<style>` delle pagine e lo aggiunge a `style-src`, e con un nonce la
  WebView ignora `'unsafe-inline'`: i sei `<style>` che CodeMirror aggiunge a
  pagina avviata erano rifiutati (senza foglio) e gli editor dell'app vera
  restavano senza stile. Lo ha mostrato S7 di `bench:webview`, rosso da T1 in
  tutte le corse (la maniglia a y≈38.200: `.cm-scroller` alto quanto la nota),
  riprodotto su server-di-fub; il banco Chromium passa da Vite e non ha la CSP
  di Tauri. `pagine.test.ts` ora tiene le pagine senza `<style>` né script in
  linea. `R1.giri.pendenza` sopra soglia nelle stesse corse non è del piano:
  su main va da 3,6 a 56,8 MiB (run 41809459543, 41538788842, 41325487648).

- 2026-11-04 · caricamento T4 · perimetro allargato dall'orchestratore per due
  difetti di T1 trovati dalle scene: col moto ridotto il guasto e l'attesa
  sono visibili subito e solo l'opacità dissolve (prima `visibility` arrivava
  dopo 90 ms e «Riprova» non prendeva il fuoco); lo strato è `role=region`
  col nome `app.avvio.regione`. Nel banco `openPage` riporta a zero
  `performance.now()` a ogni documento, perché l'orologio finto di Playwright
  lo tiene per contesto e lo strato passerebbe al guasto per tempo dopo
  qualche scena. `openStage` prende `port`, `bench:lampo` `--port`.
- 2026-11-04 · caricamento T2 · tolto da «Fatto quando» il limite di 25 ms
  fra due fotogrammi con la CPU rallentata 4×. Su server-di-fub, senza
  scheda grafica, il primo fotogramma ne prende 50–67 e la pulizia 67–83;
  alla domanda l'utente ha scelto «Lasciar perdere». Restano le foto della
  cascata e `bench:motion`.
- 2026-11-04 · caricamento · prototipo approvato dall'utente: attesa «scia» e
  passaggio «cascata» (le regioni dell'app entrano in ordine di lettura con la
  molla `elastic` di `moto`, 30 ms l'una dall'altra); il passaggio «si posa»
  resta solo nel prototipo · l'utente trovava il primo passaggio «troppo
  noioso» e ha voluto un effetto elastico in linea con lo stile di Fub.
- 2026-11-04 · caricamento · lo strato d'avvio sta in linea nei tre HTML (uno
  `<style>` uguale, due script classici in `public/avvio/`, una cache
  `fub.avvio` sua) e lo consegna la shell con `moto` a finestra e vault
  pronti · deve valere al primo disegno, prima di ogni modulo e col JS spento;
  la CSP vieta lo script in linea e la pelle arriva solo dopo il sanitizer.


- 2026-11-04 · Scrittoio 2 · le cinque domande di gusto: l'ombra resta
  quella di T27 ma la linguetta accesa la condivide, con la sagoma fusa col
  foglio; di notte nessun filo chiaro; le sezioni a 13 px (12 sotto i 900);
  la sezione scelta col nome a 600, con un doppio invisibile che tiene ferma
  la fila; il vassoio della barra a una riga e della colonna degli strumenti
  resta da decidere · parole dell'utente: «Deve sembrare fuso con il foglio
  anche per l'ombra». Il «sì» alla terza domanda («13 px, 12 sugli schermi
  stretti, o sempre 12?») l'orchestratore lo legge come la prima delle due.
- 2026-11-04 · Scrittoio 2 · T1: la voce del menu delle modalità deve portare
  il fuoco al suo riquadro prima di `setMode` (nota in T2), perché dove il
  clic non dà il fuoco al bottone il menu rende il fuoco all'editor dell'altro
  riquadro · visto in jsdom scrivendo T1; nessun file di produzione cambia in
  T1, la correzione va con T2, che riscrive quel menu.
- 2026-11-04 · Scrittoio 2 · il telefono è approvato per ora con la A, il
  tondo in basso a destra, scelta dall'orchestratore perché era la
  raccomandata e l'utente non ha scelto fra le due; la B esce dal prototipo.
  Il telefono si rifà a fondo in un piano successivo · parole dell'utente:
  «Per ora do l'ok, la aggiustiamo più avanti, ma è sicuramente da modificare
  pesantemente». Lo stesso giorno, tre richieste che entrano nel piano:
  l'ombra del foglio morbida, visibile ai fianchi e sfumata sotto (T27, nuovo,
  ruoli `--shadow-sheet` e `--shadow-sheet-focus`); il vassoio delle barre
  meno staccato dalla carta, `--bar-tray` a #f8fafc di giorno e #1a1f27 di
  notte (T16); le sezioni della barra a schede come le schede dell'ispettore
  (T20, T21). Sono eccezioni dichiarate alla «tavolozza intatta».
- 2026-11-04 · Scrittoio 2 · le risposte dell'utente: D1–D9 tutte A, titolo a
  600, «Figure» prima di «Emoji», prototipo del computer approvato. Il
  telefono è in revisione su sua richiesta: foglio da bordo a bordo,
  «Salvato» e la modalità come icone, il bottone della modalità in basso a
  destra sulla riga di Annulla e Ripeti, niente marchio in alto a sinistra.
  La lavagna segue il prototipo di N6 anche sul computer («il discorso del
  Canvas che fosse meglio nel prototipo originale è vero anche per il
  computer»): T23 fa solo l'icona della modalità.
- 2026-11-04 · scrittoio-2 · il menu delle modalità è il B, la spunta blu a
  destra con le scorciatoie in pastiglie (T10 porta il blocco `menu-b` in
  `skin/menus.css`) · parole dell'utente: «al momento preferisco la spunta
  blu a destra».
- 2026-11-04 · scrittoio-2 · la barra dei fogli diventa lo standard in `kit/` e
  `skin/kit.css` (`kit-bar`, `kit-ribbon`, `kit-rail`, `kit/toolbar-keys.ts`), e
  le baseline si rifanno una volta sola alla fine: T24 svuota `bench/baseline/`
  e T25 la riempie dal runner · la forma va scritta una volta nel proprietario
  e ogni barra la adotta, e `bench/scene.test.ts` vuole tutte le baseline o
  nessuna; il menu delle modalità nasce in `state/mode-menu.ts` e non in
  `document-controller.ts`, perché quel file lo sta cambiando N6.
- CI di PR #297 (orchestratore): i job dei banchi (visual, a11y, graph,
  benches) non avevano il toolchain Rust col bersaglio wasm32-unknown-
  unknown, e Vite non poteva compilare il nucleo della lavagna quando
  serviva la pagina: la shell del banco non partiva. Aggiunto lo stesso
  passo del job client. Nella stessa corsa la WebView vera è caduta solo su
  S1 per GTK che non si inizializza sotto Xvfb (tao event_loop), con tutte
  le altre misure, L1 compreso, sotto soglia: non è di N3 · fonte: log dei
  job 126262963796, 126262963801, 126262963812, 126262963882, 126262787875
- Orchestratore, CI di #297 (client in OOM): la causa è la prima build
  fredda del nucleo WebAssembly dentro il tempo massimo della prima prova
  (shell.e2e): con target/canvas-wasm vuoto le prove scadevano una dopo
  l'altra e la memoria cresceva. Riprodotto in locale (16 prove scadute a
  freddo). Correzione: un globalSetup di Vitest (build/canvas-wasm.global-
  setup.mjs) compila il modulo una volta prima delle prove; se cargo manca
  la suite parte lo stesso e falliscono solo le prove della lavagna, col
  messaggio del plugin. A freddo dopo la correzione: 117/117, compilazione
  23 s, memoria massima come su main (circa 1,4 GB). Commit d2783ebf.
- N3 T22 (6d5fb197, dal coder ed4d8c1c): una lavagna con una chiave doppia
  si apre in sola lettura con l'avviso `canvas.unwritable` (IT ed EN, le
  sole lingue del catalogo) e torna scrivibile da sola quando la chiave se
  ne va. Differenze dal piano: la domanda al nucleo è `preview([])` e non
  `commit([])` (stessi passi, non tocca la lavagna e tiene la regola di T16
  «mai una lista vuota a commit»); la sola lettura è `#unwritable` sommata a
  `#panelReadOnly` in un getter `#readOnly`; l'avviso si calcola in
  `#drawToolbar` (prima l'avviso dell'ultimo gesto, se no
  `canvas.unwritable`, mai oltre il limite interattivo); `syncDoc` chiede al
  nucleo solo se il testo è cambiato. Aspetta: l'avviso sta in fondo alla
  barra, che va oltre lo schermo anche a 1280 px, quindi senza scorrerla non
  si vede (vale già per gli avvisi di prima); spostarlo cambia la pelle o il
  layout, fuori dal Tocca: chiesto all'utente (all'inizio della barra, una
  striscia sopra la lavagna, o com'è). Rischi: un testo con la chiave doppia
  che arriva da un'altra superficie mentre si scrive in una scheda chiude il
  campo e quel testo si perde, come con `setReadOnly` del pannello; ogni
  testo nuovo costa una `preview` in più nel nucleo, non misurata.
- N3 T21 (b652f0c1, dal coder cbdc32cf): annulla e ripeti della tela
  rimettono il tratto di prima byte per byte con un `reset` quando il testo
  è ancora quello lasciato dal passo; se no passano le toppe inverse al
  nucleo, come prima. Differenze dal piano: la versione non è un contatore
  che cresce soltanto: ogni testo nuovo (gesto, annulla per toppe, `setDoc`,
  `syncDoc` che cambia il testo) prende un numero mai usato, mentre un
  annulla o ripeti a byte ridà al testo il numero che aveva (ogni passo
  tiene `version` e `restores`), se no dopo annulla e ripeti la storia più
  vecchia ricadeva sulle toppe; il passo tiene anche le toppe dirette
  (`back`) per il passo opposto, perché un `reset` non dà inverse; oltre
  alla versione si controlla che il tratto sia davvero nel testo, e se
  `reset` rifiuta restano le toppe. Controprova del coder: forzando la via
  delle toppe cadono 11 test su 13. Rischio: un passo grande tiene in
  memoria il testo tolto, al massimo 100 passi e senza limite di byte.
- N3 T20 (1c3c37c0, dal coder f42acbcb): la riscrittura di una lavagna tiene
  i null dei campi noti, non aggiunge gli array `nodes`/`edges` assenti e le
  toppe dei collegamenti portano `at`; spostare una scheda di Obsidian
  cambia solo i byte della coordinata (test in `fub-
  features/src/lavagna/apply.rs`). Differenze dal piano: il coder ha
  rigenerato `canvas-mirror.json` con UPDATE_MIRROR, che la nota diceva di
  non toccare ma è un file derivato (25 casi cambiati, verificati uno per
  uno: solo collegamenti, null e tratti più piccoli); `operation.test.ts`
  ora ha `at: 0`; una scheda ricomposta tiene i byte dei campi che non
  cambiano; il vettore 18 è diventato `18-null-kept-on-rewrite.json`.
  Rischio: un null che prende un valore e poi si annulla sparisce del tutto
  (vettori 74 e 86), scritto nella pagina del formato; i casi del null
  richiesto e di BOM+CRLF su una riga stanno in `source_edit.rs`.
- 2026-11-03 · N3 T18 · Il TypeScript della lavagna è tolto (model.ts resta
  solo tipi; parseCanvas, serializeCanvas, isValidCanvas, emptyCanvas,
  isCanvasOperation, source-edit.ts e i loro test via): i 101 casi tolti
  sono diventati vettori canvas-read/01–81 e canvas-patches/46–70, letti da
  Rust (tests/read_vectors.rs) e dal mirror wasm; la tabella caso → vettore
  è nel resoconto del coder. Una lavagna rotta tenuta mentre il nucleo si
  carica passa alla superficie d'errore per un canale onFail
  (SurfaceCallbacks → document-controller.failSurface), toccando
  editors/canvas/surface.ts; due e2e aspettano con waitFor la superficie
  d'errore e controllano che nel frattempo non si veda niente di
  modificabile. Scartato un ready?() nel registro: rallenterebbe l'apertura
  di una lavagna buona e toglierebbe il riquadro aria-busy. I vettori di
  lettura hanno un campo extra. Rischi rimasti: commit([]) arriva al nucleo,
  che su una sorgente vuota scrive la lavagna intera (il motore non lo manda
  mai; scritto in canvas-format.md e wasm/core.test.ts); i disegni
  (spatial/lazy.ts) mostrano ancora avviso più toast invece della superficie
  d'errore; il messaggio di panic di ts_mirror.rs nomina ancora il vecchio
  mirror.test.ts · perché la regola del formato vive una volta sola, in Rust
- N3 T19 (orchestratore): `settlePending()` è pubblico invece di
  `#settlePending`, perché anche i metodi della collezione (release,
  discardUnsaved, handleExternalRemoval, il congedo) lo chiamano prima di
  leggere `dirty`. La porta ha anche `watchPending`, un'iscrizione col suo
  disposer, per check-listeners. La descrizione della porta e della cadenza
  sta in frontend-and-ipc.md («Il testo in sospeso») perché editor-
  surfaces.md era al limite delle 450 righe: lì c'è un rimando. `written()`
  usa il documento mostrato dal riquadro, perché durante un cambio di tab il
  testo registrato allo stacco è del documento di prima. Un salvataggio
  riuscito con testo ancora in sospeso tiene la bozza e la riscrive sulla
  base nuova. Ho rimesso al suo posto il commento di `renderMarkdownForCard`
  (f56444dc).
- T16 (7592cc3a): la tela usa il nucleo. Il campo di una scheda resta aperto
  attraverso `syncDoc` e il suo testo in sospeso si registra subito dopo,
  sulla scheda com'è nel testo nuovo; Invio in una scheda di testo registra
  all'input che segue (l'a capo); `setReadOnly(true)` chiude il campo; la
  seconda trappola di fila mostra l'avviso e non riprova fino al testo dopo.
  Durante il caricamento pigro la superficie usa ancora `parseCanvas` per
  dire subito che un testo non è una lavagna: T18, che toglie il modello
  TypeScript, lo sostituisce. Chiave nuova `canvas.card_invalid` accanto a
  `canvas.card_too_long` e `canvas.core_unavailable`. La porta del nucleo è
  iniettabile (`CanvasEngineOptions.core`) per i test che contano le
  chiamate; `registry.test.ts` carica il nucleo in un `beforeAll`. La tela
  non manda mai una lista vuota a `Core::commit` (risponde `request`), così
  il rischio di T14 non si presenta. Resta: un intero oltre 2^53 in un campo
  sconosciuto si arrotonda passando dal JavaScript; a 700 px la barra degli
  strumenti della tela esce a destra (già così sulla base). Il banco apre un
  `.canvas` solo dal lanciatore: l'host finto lo elenca senza visualizzatore
  (già così).
- 2026-11-03 · N3 · T15 integrato (d3c348be la CSP, il test e la decisione
  0237; 4b45dbd0 lo scenario L1; 8adf925e la misura). La CSP apre solo
  `'wasm-unsafe-eval'` in `script-src`; il test di `platform_configs.rs`
  legge la config fusa di ogni piattaforma e `devCsp`, con 16 casi in
  negativo (anche `script-src-elem`/`-attr` e una direttiva doppia). L1 in
  `bench:webview` fallisce con un messaggio chiaro su un errore di CSP;
  l'orchestratore l'ha messo nel job `webview` (57f11a32, solo il nome del
  passo e `--only`: il nome del job resta, perché lo cita il cancello del
  rilascio). Misure: modulo 449,5 KiB grezzi, 164 182 B gzip (contro i ~56
  KB della prova 1 del piano), commit su 2000 schede 5–8 ms al p95 in Node e
  in WebKitGTK 2.54; soglie ci di L1 provvisorie (3× il peggiore locale,
  minimo 10 ms), da ritarare a 1,5× il peggiore del runner dopo il primo
  giro (T23). Da sapere su server-di-fub: con sccache un cambio della sola
  `tauri.conf.json` non ricompila `generate_context!` e il binario tiene la
  CSP vecchia; per provarla si tocca `crates/fub-app/src/lib.rs` o si
  compila senza sccache.
- 2026-11-03 · N3 · le risposte dell'utente alle domande nuove: D-9 (b), le
  lavagne con valori sconosciuti in un campo noto si aprono dentro N3 (un
  prototipo e due task prima di T23, li scrive il pianificatore); D-10 (a),
  Esc registra e chiude; A14–A18 approvate; la riga di CLAUDE.md di T14
  approvata · D-9 (b) è il consiglio dell'orchestratore contro quello del
  pianificatore (a): N3 cambia già il modello della lavagna, e un file
  dell'utente che non si apre è il difetto più grave.
- 2026-11-02 · N3 · Le risposte dell'utente a D-1…D-8 e a merge-n3n4: le non
  ovvie sono tre. D-5 (c): il testo di una scheda si registra a pause di
  circa 250 ms, Esc registra invece di buttare (la D-10 nuova chiede
  conferma), il testo ancora nel campo va nelle bozze, e il ritardo della
  bozza diventa una cadenza per ogni documento (T16, T19). D-7 (c): Fub
  riscrive conservando i null dei campi noti, gli array assenti e il posto
  degli archi, l'annulla della tela torna ai byte di prima, e una lavagna
  che non si riscrive senza perdere niente si apre in sola lettura (T20–T22;
  i valori sconosciuti dei campi noti restano fuori, D-9). merge-n3n4 (b):
  N3 entra in main solo finito, dopo la CI completa e una revisione riga per
  riga (T23) · non perdere dati e non cambiare senza dirlo i file degli
  altri programmi vengono prima della comodità, e N3 a metà in main
  lascerebbe due copie della logica.
- 2026-11-02 · N3 · T17: fatto con D-4 (a), solo la misura: il banco
  `tools/ink-wasm-banco/` (nessuna crate nuova nel lock) e `wasm.bench.ts`,
  che si salta senza il `.wasm`. Il primo giro era a macchina carica; la
  pagina tiene i tre giri rifatti con il carico sotto 2,5. La condizione del
  passo 12a non è vera per intero: un evento per chiamata, il WebAssembly è
  4,3 volte più lento col mouse e il 16% con lo stabilizzatore, pari con la
  penna; il riduttore da solo è pari o più veloce. La pagina non dice che
  cosa fare: resta all'utente con D-4.
- 2026-11-02 · N3 · ADR 0234 allineato: la lavagna non è più fra i
  componenti senza bundle, perché da T10 è il bundle fub.lavagna. Perché:
  l'ADR deve dire com'è fatto il codice.
- 2026-11-02 · N3 · T12: gli strumenti MCP fub_canvas_create e
  fub_canvas_apply chiamano canvas.create e canvas.apply con gli id scritti
  come costanti, come note.create, perché fub-cli non dipende da fub-
  features; fub_canvas_apply risponde {doc, dry_run, outcome} in prova e
  {doc, dry_run, created, revision} applicato, e check_read più check_write
  valgono anche in prova (in sola lettura nemmeno la prova passa); l'MCP non
  passa il seme, quindi gli id nuovi vengono dalla revisione. Se
  fub_canvas_create crea un nome diverso da quello provato, lo dice invece
  di tacerlo. Perché: un agente crea e riempie una lavagna con le stesse
  regole di accesso degli altri strumenti.
- 2026-11-02 · N3 · T11: canvas.create scrive come sorgente la lavagna vuota
  del nucleo (patch_source su Canvas::default, riletta con Core::open prima
  di scrivere), perché il nucleo non ha una funzione apposta; senza nome
  prende il primo libero («Lavagna», «Lavagna 1», in inglese «Whiteboard»),
  e un nome preso è un conflitto che non sovrascrive. Il codice dei nomi è
  una copia di drawing.create, perché le feature non si importano fra loro;
  l'annulla porta la lavagna nel cestino e richiede la feature commands,
  come drawing.create. Perché: un file nuovo è già una lavagna che il nucleo
  apre.
- 2026-11-02 · N3 · T10: il componente «Lavagna» (fub.lavagna) porta
  canvas.apply; il seme degli id usa l'Fnv1a del contratto; spegnere
  fub.lavagna toglie solo canvas.apply, e il test fub-cli
  spegnere_la_lavagna_dice_che_la_penna_non_serve_piu è stato aggiornato di
  conseguenza (opzione a: dice con precisione che cosa sparisce, non è
  indebolito). Resta da allineare l'ADR 0234, che mette ancora la Lavagna
  fra i componenti senza bundle. Perché: la lavagna diventa un componente
  che si scrive come gli altri, e un componente spento toglie solo ciò che
  porta.
- 2026-11-02 · N3 · T9: lo specchio a caso fra fub-canvas-core e la lavagna
  TypeScript ha 2051 casi (1333 sorgenti, 718 prove con toppe) in una
  fixture di 501 KB, un sorgente per riga con le sue prove per stare sotto i
  512 KB. Ha trovato una divergenza (26 casi): in una toppa il TS trattava
  un campo noto a null diversamente dal nucleo Rust; corretto il lato TS
  secondo R7 (null vale come assente, sia nel dopo sia nel confronto del
  prima), vettori 44 e 45.
- 2026-11-02 · N3 T7 · il commit in Rust (`fub-canvas-core/src/commit.rs`:
  `Core`, `Committed{source,inverse,edit}`, `Edit::between/apply` ai confini
  di carattere, `CommitError` Stale/Invalid/Rejected/Unstable con
  `reason()`) e 43 vettori in `apps/client/src/__fixtures__/canvas-patches/`
  letti da Rust e da TS; in TS `canvasCommitOutcome` accanto a
  `commitCanvasPatches`, che non cambia; `parseNode` di `model.ts` allineato
  a Rust (limiti solo per il campo del tipo della scheda, niente limite
  sullo sfondo) · i due lati devono dare gli stessi byte; rischi: il TS ora
  scrive i campi nuovi nell'ordine di Rust (stesso valore, byte diversi),
  un'immagine con le chiavi in un altro ordine e uno sfondo di 9000 byte ora
  si aprono; manca un vettore «unstable»; una lista di toppe vuota fa in
  Rust un commit che non cambia niente, in TS dà null.
- 2026-11-02 · N4 T9 · la lettura e la scrittura dei record nel client
  (`editors/canvas/ink-record.ts`): `readInkLayers` nell'ordine dei vettori
  di T5, `inkLayerWritable`, `defaultInkLook(zoom, pressure)` con la biro di
  4 px dello schermo, `strokeRecord` coi rifiuti `full`, `failed`, `empty`,
  `toDry` e `dryStroke` con la cache dei percorsi; `ink-vectors.test.ts`
  legge i 28 vettori · lo strato chiama `look()` all'inizio del tratto: T12
  deve applicare `joined` ai pezzi `continued`.
- 2026-11-02 · N4 T7 · il kit della prova con Obsidian in
  `tools/prova-obsidian/` (una lavagna con l'inchiostro, `confronta.mjs` che
  confronta per valore prima e dopo, coi suoi test `node --test`) e la
  sezione «Obsidian» in `canvas-ink.md`; si confronta anche il `fub:ink` di
  un arco come prova sui campi sconosciuti; il test del kit non entra in CI,
  si lancia a mano · i nomi dei menu di Obsidian nel README sono in inglese
  e non verificati su un Obsidian vero.
- 2026-11-02 · N4 · merge di `piano/n3-logica-in-rust` (fino a T8) dentro
  `piano/n4-inchiostro`, con un merge e non un rebase: PLAN.md resta quello
  di N4, DECISIONS.md e `docs/README.md` tengono le righe di tutti e due ·
  senza, la PR #298 era in conflitto con la sua base e la CI non partiva; va
  rifatto quando N3 cambia di nuovo PLAN.md o DECISIONS.md.
- 2026-11-02 · N4 T5 · la forma `fub:ink` in `docs/reference/canvas-ink.md`
  con 28 vettori, uno per file, in
  `apps/client/src/__fixtures__/canvas-ink/`; ADR 0238 «proposta» (0236 è di
  K3, 0237 di N3 T15); le ragioni si guardano nell'ordine tool, anchor,
  color, brush, ink; un canale sconosciuto vale `ink`; id vuoto, tratto non
  oggetto, `fub:ink` non oggetto o `v` assente fanno il livello estraneo,
  con `strokes: []`; i livelli nell'ordine di `nodes`, poi la radice; i
  campi sconosciuti dell'ancora restano dopo kind, width, height · T8 in
  Rust e T9 in TypeScript leggono gli stessi vettori e devono dire le stesse
  ragioni.
- 2026-11-02 · N4 T4 · lo strato d'inchiostro
  (`editors/canvas/ink-layer.ts`, `ink-paint.ts`): una penna alla volta,
  perché la sessione fa un tratto alla volta (la seconda è fermata e
  ignorata); i suoi eventi si fermano con `stopImmediatePropagation` prima
  della lavagna, i click solo con `detail > 0`; un SVG annidato per ogni
  gruppo consecutivo di tratti con la stessa misura; `InkPathCache` con
  `sweep()`; `INK_ASPECT = "none"` (D-9 a); `data-ink-stroke` sui tratti per
  la gomma di T13 · la lavagna non vede mai un tratto come un trascinamento;
  rischio: l'SVG sta in `inset: 0` e un bordo vero della scheda (T16) lo
  sposterebbe.
- 2026-11-02 · N4 T3 · la scheda sotto il tratto
  (`editors/canvas/anchor.ts`): solo geometria sulle coordinate della
  lavagna, il riquadro del tratto allargato di metà spessore, nessun `NaN`
  (punti non finiti saltati, riquadro che trabocca = tratto libero) · lo
  chiede lo strato una volta sola, quando la penna si alza.
- 2026-11-02 · N4 T1 · la politica del mouse in `fub-ink` (`roles.rs`,
  `setMousePolicy`): `ink` di serie, `ignore` lascia il tasto principale a
  chi sta sotto; vale dal prossimo appoggio; un puntatore di tipo
  sconosciuto segue il mouse · la regola di serie resta com'era per i
  disegni, e la lavagna può tenere il mouse per selezionare.
- 2026-11-02 · N4 T2 · `PenQuiet` (`ink/quiet.ts`) con la coda per chiave letta viva mentre gira (un `defer` da un lavoro toglie il vecchio della stessa chiave e gira subito; un `enter` da un lavoro ferma il giro), `dispose` azzera il conto; `idleSchedule` (`ink/dom/idle.ts`) usa la `Lifetime` di `ui/lifetime.ts` con un solo smontaggio per tutte le richieste in attesa · così un lavoro vecchio non gira mai dopo uno nuovo della stessa chiave, e una lavagna aperta a lungo non accumula smontaggi; più errori nello stesso giro: si rilancia il primo e gli altri si perdono, come in `dom/pointer-adapter.ts`.
- 2026-11-02 · N4 · piano: il formato `fub:ink` sulla lavagna (campi nel
  `.canvas`, strada A, con la stringa dei punti della §5 dei disegni e la
  misura della scheda al momento del tratto) è un'assunzione del
  pianificatore, scritta di notte: l'utente la conferma (D-1, D-2) prima
  dell'ondata 2, perché altri programmi leggeranno il file e cambiarlo dopo
  vuol dire una `v: 2` e una conversione.
- 2026-11-02 · N4 · piano: il codice dei punti e dei pennelli (`ink.rs`,
  `brush.rs` di `fub-scene`) passa in un crate piccolo, `fub-ink-codec`, che
  dipende solo da `fub-ink`; il nucleo della lavagna lo usa con
  un'eccezione nominata nell'invariante delle dipendenze: il nucleo non può
  portarsi dietro il lettore XML dei disegni, e una seconda copia del codec
  sarebbe una divergenza da tenere d'occhio per sempre.
- 2026-11-02 · N4 · piano: ogni tratto è una toppa `ink` sul suo livello
  (`LayerRef`: la lavagna o una scheda), non un `upsert-node` della scheda
  intera: con 2000 tratti l'annulla terrebbe due copie della scheda intera
  per ogni tratto (la misura dei byte la fa T10).
- 2026-11-02 · N4 · piano: `PenQuiet` è puro, con lo scheduler passato da
  fuori e una chiave per lavoro: il nucleo dell'inchiostro non usa globali
  del DOM (ADR 0204), i timer passano da una `Lifetime`, e due richieste per
  la stessa cosa ne fanno una.
- 2026-11-02 · N3 T8 · operazioni d'intento (`ops.rs`): un id che non è né
  scheda né arco in `remove`/`set` dà `UnknownEdge`; `set` vale anche sugli
  archi; un id dato già preso o ripetuto in `ids` dà `DuplicateId`; `reorder
  {ids}` porta in cima gli id dati, nell'ordine dato; gli id nuovi vengono
  da SplitMix64 sul seme (`IdSource`, sedici cifre esadecimali); ogni scheda
  e arco messi passano `Canvas::validate`; l'`at` delle `remove-node` è la
  posizione all'inizio della serie, anche fra due operazioni; i vettori
  hanno l'esito `malformed` per un'operazione che non si legge · così il
  TypeScript (T14, T16) rifà lo stesso generatore e le stesse posizioni dai
  vettori, e l'inversa rimette ogni scheda al suo posto.
- 2026-11-02 · N3 · T5: `patch_source` ritocca il sorgente con uno
  scanner suo, più severo di quello TypeScript (rifiuta virgola finale e
  valori vuoti, si ferma a 256 livelli, `SourceError::TooDeep`); gli archi
  nuovi si scrivono nell'ordine di R10 (fromNode, fromSide, fromEnd,
  toNode…), costruito in `edge_value` e non dall'ordine della struct; una
  radice ricomposta senza `edges` lo riceve in fondo, come in TypeScript; un
  array che non corrisponde al modello di prima si riscrive per intero. Le
  schede si confrontano come struct e diventano JSON solo se cambiate: 2000
  schede, una cambiata, ~0,8 ms in release (macchina carica). Il confronto
  per valore è uno solo, `patch::same_value`, usato anche dal ritocco.
  Perché: stessi byte di TypeScript dove TypeScript segue R1–R10; T7 porta
  il TypeScript all'ordine R10 degli archi e lo specchio di T9 lo controlla.
- 2026-11-02 · N3 · T6: `PatchError` ha una variante per ogni rifiuto
  (`Stale` con il soggetto, `AtOutOfRange`, `NodeHasEdges`,
  `MissingEndpoint`, `NotAPermutation`), tutte con la posizione della toppa,
  dove TypeScript dà solo `null`; `after: null` si legge solo da `null`;
  `at` negativo o con la virgola è un errore di lettura (TypeScript lo
  scarta nella bozza); `draft` non chiama `Canvas::validate`, come
  `canvasDraft`: il modello di dopo lo controlla il commit (T7). Portate
  anche `upsert_node_patch` e le sorelle, che servono a T8. Restano come in
  TypeScript l'inversa di un inserimento senza `at` e l'arco rimesso in
  fondo, fissati da un test. Perché: errori tipati e stessa forma JSON.
- 2026-11-02 · N3 · T3: in Rust R2 è un solo visitor (`SafeInteger`) che
  porta il nome del campo nell'errore, R7 un `null_as_empty` su `nodes` ed
  `edges`; il nucleo espone `read::is_blank` (la regola di
  `isBlankCanvasSource`) e `model::MAX_SAFE_INTEGER`, nessuna variante nuova
  di `CanvasError`. R3, R4 e R5 li rifiutava già `serde_json`: i test li
  fissano. Fuori da R1-R10 la validazione diverge ancora: TypeScript limita
  `background` a 8192 byte e `subpath`/`url` su ogni scheda, Rust no e solo
  sul loro tipo; per la regola «nel dubbio si apre» si allinea il
  TypeScript a Rust in T7, e lo specchio di T9 lo controlla.

- 2026-11-02 · N3 · T4: `js.rs` espone, oltre a `js_number`, `js_string`,
  `encode` ed `encode_pretty`, anche `js_json_number`, `is_array_index` e
  `js_entries` (l'ordine delle chiavi di JavaScript, che serve a T5 per
  R10); `encode_pretty` non mette il `"\n"` finale, lo aggiunge chi scrive il
  file; `js_number` su `NaN` e infiniti fa come `String(x)`. Il pareggio
  esatto si cerca sull'espansione decimale solo quando è possibile
  (`x = M·2^E` con `E = unit − 1`): in release un numero costava circa 2 µs,
  ora 0,1-0,3; i test confrontano la strada veloce con l'espansione intera su
  202 000 numeri, e fuori dal repo 400 000 numeri contro Node non danno
  differenze.

- 2026-11-02 · N3 · T1: `fub-canvas-core` ha un blocco suo nel grafo delle
  dipendenze di `overview.md` (il quarto diagramma), perché il primo era già
  a 20 riquadri; `read.rs` tiene il BOM e gli spazi come li leggeva
  `fub-format-canvas` (le regole di R1-R8 sono di T3); il nucleo riesporta
  `PresetColor` e `parse`, e `fub-format-canvas/src/model.rs` è un `pub use`
  del nucleo più `FORMAT_ID` e `SCHEMA_VERSION`. Il controllo per
  `wasm32-unknown-unknown` sta nel giro completo di `scripts/check.sh` e nel
  job `invariants` della CI, che l'orchestratore ha aggiunto.

- 2026-11-02 · N3 · T2: in TypeScript i controlli di R3, R4 e R5 stanno
  nello scanner di `source-edit.ts` (`inspectCanvasJson`), una passata sola
  sul testo dopo `JSON.parse`, e non in un reviver: misurato a 2000 schede,
  il reviver portava la lettura da circa 17 a 23 ms, lo scanner la lascia a
  13-14. La regola del vuoto (`isBlankCanvasSource`) è una sola, per il
  lettore e per il riscrittore. `backgroundStyle` è qualunque stringa senza
  limite suo (resta quello di 16 MiB del file), come in Rust; `-0` si legge
  `0`, come un intero Rust.

- T33 integrata (fino a 1e104305). Differenze accettate: un RAW con più di
  64 intervalli distinti è TooLarge; le chiavi JSON doppie contano una per
  una; Contents.json sostituito dai link; la pulizia delle cartelle private
  lasciate (prefisso fub-craft-render-, di questo utente, 0700, ferme da più
  di 1 h, mai un link) gira al montaggio e solo su unix, perché senza
  permessi unix non si può dire di chi è una cartella; la CLI delle
  anteprime muore con Fub solo su Linux (PR_SET_PDEATHSIG, legato al thread
  che l'avvia: lo stesso thread la aspetta fino alla fine, le app staccate
  non lo hanno); waitid NOWAIT esclude OpenBSD, che Fub non costruisce.
- CI completa su 1ba7a3c6 (run 41779586263), le cause rosse: (1) Windows,
  craft::channel a_closed_port_is_unreachable_at_once dava TimedOut perché
  Windows ritenta circa 2 s una porta chiusa invece di rifiutare; deciso che
  sul loopback una connessione che non riesce è sempre Unreachable (TimedOut
  solo per un'app che ha accettato e tace), il test su Windows ammette
  2×CONNECT_TIME+1 s, Linux e macOS restano «subito»; pagina permissions-
  and-security aggiornata. (2) Windows, session::snapshot_command_tests con
  os error 32 (file in uso) sullo spostamento della radice: codice che N7
  non tocca, trattato come instabile di Windows, da riguardare se torna. (3)
  banchi del movimento, rich-review-list 1 prova su 5 (37 px): verde nella
  run precedente, instabile. (4) scene.test, banco visivo e a11y: attesi, li
  chiudono T34 e le baseline di T32.
- N7 T32, la revisione riga per riga del client (un revisore in sola lettura
  sul diff di apps/client/src): otto difetti, verificati da me i due più
  seri leggendo il codice. (1) Il clic su una figura passa da
  `openWikilink`, che per un bersaglio che non risolve crea una nota: un
  clic poteva scrivere nel vault. (2) Fra `reserveLend` e `commit` del
  prestito la scheda resta scrivibile. Gli altri: il fuoco perso nella
  domanda sulle anteprime, un `job_done` vecchio preso per attuale, il
  biglietto condiviso fra render e load in `surface.ts`, `asking` non pulito
  nelle miniature, i `row.close()` che si accumulano in `photo-data.ts`.
  Diventano T34 con i tre difetti del visore PDF; la causa del percorso Tab
  interrotto è la pagina PDF che scorre e che Chromium rende raggiungibile
  con `tabIndex` -1. Il visore PDF è codice di main: si corregge qui perché
  la scena nuova di N7 lo prova e il banco lo vuole verde, non per allargare
  il piano. Lasciati fuori, perché minori e senza un caso che fallisca:
  `figure.ts` che ignora un annuncio vuoto, e l'errore tradotto di `open-
  with.ts` (`new Error(t("lend.save_failed"))`) che nessuno distingue per
  tipo. Le lingue diverse da IT/EN del catalogo non le ha guardate il
  revisore: il test del catalogo le conta.
- N7 T32, la CI completa su ceee30de (run 41776318335): rossi quattro
  lavori, ognuno con la sua causa. (1) Windows: `crates/fub-
  cli/tests/mcp.rs` (T-MCP, 85bbb4d1) usava
  `std::os::unix::fs::PermissionsExt` senza cfg; corretto dall'orchestratore
  come parte di T32 (solo un test, nessun comportamento): la sezione Craft
  del file sta in un modulo `#[cfg(unix)]`, come i test Craft di `fub-host`
  (`craft_cli.rs`, `craft_open_with.rs` hanno `#![cfg(all(unix, feature =
  "craft"))]`), perché le app finte sono script `/bin/sh`. (2) contrasto e
  tastiera, in tutte e due le luci: la scena nuova `pdf-domanda` è la prima
  che apre il visore PDF (`editors/media/pdf-view.ts`, già in main e non
  toccato da N7) e ne trova tre difetti: `.media-pdf-page` scorre ma non si
  raggiunge con Tab, la casella di ricerca non ha nome accessibile, e il
  percorso Tab finisce su nessun elemento. Diventano un task (T34) e non si
  tolgono dalla scena: nascondere la scena sarebbe indebolire un test. (3)
  banco visivo: 36 foto senza baseline (le scene nuove di T14–T31), nessuna
  differenza sulle 240 che c'erano; le baseline si prendono dal runner
  sull'ultimo giro, dopo T33 e T34, guardate una per una contro il
  prototipo. (4) client: solo `bench/scene.test` «ci sono tutte», che segue
  il (3). macOS e Ubuntu verdi.
- 2026-11-04 · N7 · La revisione Rust di T32 (un revisore in sola lettura)
  ha trovato difetti medi e bassi, nessuno alto: il RAW ostile senza budget
  di lavoro, il JSON intero in `Value`, la coda ZIP, l'XMP letto fino a 64
  MiB e poi scartato, l'errore non tipizzato di `craft_render`, «Apri con»
  su una cartella, `stop_group` dopo la raccolta, la CLI orfana se Fub esce
  di colpo, e `craft.preview` che calcola la revisione di un file grande col
  turno dello scrittore preso. Li correggo tutti in un task nuovo, T33,
  senza cambiare né ciò che si vede né il contratto. Resta fuori il turno
  dei comandi in sola lettura in `session.rs`: è di tutto l'host (vale anche
  su `main` per ogni comando di un provider), va in un'issue e nel
  resoconto. Il Job Object di Windows resta fuori perché vuole `windows-
  sys`.
- 2026-11-04 · N7 · T26 è entrato con questi scarti presi da me: una nota
  con un'icona scelta da chi scrive tiene l'icona e non prende la miniatura
  (`data-own-icon`); le miniature compaiono solo se `craftServed()`, cioè
  col componente acceso; la miniatura resta in memoria finché la riga è
  nell'albero (niente richiesta di nuovo a ogni ridisegno); l'osservatore
  guarda 64 px oltre la vista; il decoder base64 è locale in `state/tree-
  thumbnails.ts` perché quello di `figure.ts` è privato; tocca anche
  `bench/fake-ipc.ts` (`?albero=`), `bench/raw-fixture.ts` (un `export`) e i
  derivati del tema con l'hook `tree-thumb`. Un vault con soli XMP nascosti
  non mostra il richiamo del vault vuoto.
- 2026-11-04 · N7 · T31 è entrato con quattro scarti dal piano, presi da me:
  tocca anche `ui/link-preview.ts` e `markdown/mount.ts`
  (`hydrateVaultMedia` riceve un sesto parametro `open`), perché la figura
  di un PDF o di un documento nella nota passa da lì; `craftServed()` in
  `state/craft-previews.ts` chiede `craft.preview` solo se il componente lo
  serve, altrimenti l'apertura di un PDF senza componente rompeva le
  annotazioni (annotations.e2e); la scena del prestito del banco usa un
  `.docx` invece del PDF; `craft-subjects.test.ts` gira in node, non nel
  DOM. `noticeLinesOf` passa da `action` ad `actions` (lista di uno per la
  riga del prestito di T17). T26 parte sulla base 977dc88b con le miniature
  da 16 px del prototipo approvato, quindi senza `--tree-thumb` né la regola
  da 24 px.
- N7 T28 (1d0f8949, 6660e5f4): un RAW va al profilo `media-raw` della
  famiglia `viewer` (il registro ha un solo legame per i byte), che monta la
  superficie di `editors/craft` col profilo `raw`; `selectSourceProfile` lo
  sceglie solo se `craft.preview` è nell'elenco dei comandi, altrimenti il
  RAW resta senza vista. Alla revisione l'orchestratore ha trovato che
  l'elenco arriva dopo l'apertura del vault, quindi una scheda RAW
  ripristinata all'avvio restava sulla via del testo: la correzione
  (6660e5f4) aggiunge `Pane.bytes` e `commandsChanged` in `state/document-
  controller.ts`, che su `on("commands")` rimonta senza gesto solo i
  riquadri il cui legame coi byte è cambiato (e riprova quelli rimasti senza
  tab mostrata), con `craft-raw.e2e.test.ts` che fallisce senza.
  `state/craft-photos.ts` e `editors/craft/index.ts` toccati fuori dai Tocca
  (identità della superficie, riga «Foto RAW · CR3 · peso»). Con il JPEG la
  scheda non chiama mai `craftRender`. Da guardare in T32: in `crates/fub-
  host/src/craft/preview.rs`, senza prestito, `hosted_preview` → `raw::read`
  dà absent e `offer()` propone LightCraft anche per un RAW col JPEG (il job
  ricontrolla e la CLI non parte); la linguetta mostra il nome senza la
  sigla CR3, che sta nell'intestazione.
- N7 T23 (6a50629f): il gesto vive in `gestureBirths` per riquadro, solo per
  la durata dell'apertura che fa nascere la scheda; passano il gesto
  l'albero (clic, Invio, «Apri»), la ricerca, il passaggio veloce, i link e
  le figure nelle note (anche nella finestra staccata). Restano senza gesto,
  per scelta, le riaperture all'avvio, il ripristino della sessione, le
  aperture «accanto», le viste, il grafo, le note create o duplicate e il
  tocco su mobile (il piano non lo elenca: al telefono una scheda Craft
  mostra il pulsante e non fa partire l'app da sola; da riprendere se
  l'utente lo vuole). «No» chiama forgetConsent; l'errore di salvataggio del
  consenso usa la classe esistente `.setting-error`; i link alle
  impostazioni compaiono solo se la shell passa onOpenSettings
  (`openSettingsAt` in panels/settings.ts). Le 12 scene craft-* aspettano le
  baseline dal runner (T32).
- N7 T29 integrata (e31e9b9b). Decisioni dell'orchestratore, senza contratti
  toccati: la copia si chiama in.<estensione così come è scritta> solo se
  PreviewSubject::of_extension la riconosce come del soggetto (input_name al
  posto di input_extension), senza regole nuove; read_png diventa read_image
  (PNG o JPEG dalla firma), MAX_PNG_BYTES diventa MAX_IMAGE_BYTES,
  Failure::BadPng diventa BadImage, la chiave render.bad_png resta con il
  testo «PNG o JPEG» nel catalogo del bundle; il file d'uscita resta out.png
  anche per un JPEG. Non verificati su app vere: gli argomenti delle tre CLI
  (dal passo 12c e dalle misure large) e l'orientamento di un JPEG scritto
  dalla CLI (preso come 1). La via senza lease di preview.rs offrirebbe
  LightCraft anche per un RAW col JPEG, ma il job ricontrolla con la lease e
  la CLI non parte: da guardare in T28 o T32.
- N7 T17 integrata (cecb7d85..f9853a5d). Decisioni dell'orchestratore, senza
  contratti toccati: lend.ts esporta anche la prenotazione (reserveLend, che
  segue la rinomina e muore con il vault, così una risposta vecchia di
  openWith non presta), la porta LendGate che il controller registra e
  mountLends; open-with.ts avvolge l'host in lendingHost senza toccare
  external-editors.ts. Si presta solo un documento con una scheda aperta che
  non mostra soli byte (immagini, PDF, media no: lì c'è il solo openWith).
  Il visore media ora riceve openExternal = handToSystem(id, true), così la
  voce «Apri con» di T16 compare anche lì. Toccati in più panels/open-
  with.test.ts e docs/product/editor-menus.md. Resta, fuori da N7: durante
  il prestito (come già con una cancellazione in sospeso) il bollino della
  barra dei documenti dice «Si scrive» e la barra Home sembra attiva, perché
  lo stato del bollino guarda il formato e non il sola lettura della
  sessione (editors/rich/standing.ts); da segnalare all'utente.
- T16 integrata (b8a20bf1). Scostamenti dal piano, decisi dall'orchestratore
  perché non toccano contratti: le voci del sottomenu usano
  `description`/`disabled` già esistenti in SurfaceMenuItem invece di
  `hint`/`enabled:false`; SurfaceMenuItem ha un campo additivo `load?` per
  caricare le scelte quando il sottomenu si apre (solo TypeScript, nessun
  IPC). Nel visore dei media la voce «Apri con» c'è ma in produzione non
  compare perché document-controller non passa `openExternal`: il
  collegamento passa a T17, che tocca lo stesso controller.
- 2026-11-03 · n7-file-craft · L'aiuto di «fub help mcp» elenca fub_preview,
  fub_external_editors e fub_open_with già dopo T13 (non in T16, come diceva
  la voce sotto) · T16 non tocca fub-cli; aiuto e strumenti devono dire la
  stessa cosa.
- 2026-11-03 · n7-file-craft · T13: sopra gli 8 MiB fub_preview risponde
  missing:"absent" invece di troncare, e l'aiuto di cli.rs non elenca ancora
  gli strumenti nuovi · un'anteprima tagliata sembrerebbe vera; l'aiuto lo
  aggiorna T16 insieme alla pagina degli strumenti.
- 2026-11-03 · n7-file-craft · T12: fub-app prende CraftPreview e
  PreviewSize da fub_host::craft_render (riesportate sotto la feature craft)
  e non dipende da fub-format-craft · la colla IPC non deve conoscere i
  crate dei formati (strati di dependency_invariant);
  docs/architecture/overview.md torna com'era.
- N7 T30 (b8131b11, dal coder 22ae7bf3): un `.docx` o un `.odt` dà la
  miniatura che porta dentro, letta a pezzi (la coda dello ZIP,
  `_rels/.rels` fino a 64 KiB, la voce della miniatura fino a 8 MiB), senza
  revisione e senza cache; un PDF, un `.rtf` o un `.doc` restano `absent`.
  Differenze dal piano: errori `OfficeError { NotZip, TooLarge,
  BadRelationships }`; conta solo la prima relazione miniatura; rifiutati
  `TargetMode=External` e i bersagli con segmenti vuoti, `.`, `..` o `\\`;
  una miniatura oltre 8 MiB o in EMF/WMF è `absent`, relazioni rotte o
  troppo grandi `unreadable`, come un docx cifrato; il tipo di pacchetto lo
  dicono le voci e non l'estensione; l'apertura dello ZIP ripete la sequenza
  di `zip_preview` perché `container.rs` è cambiato solo nella visibilità
  (anche `zip_tail.rs` e `craft_files.rs`, fuori dal Tocca); nuova regola di
  case-fold ASCII `office.rs::is_package_extension` in
  `a_named_rule_is_declared.rs`; sulla via dell'host senza lease i documenti
  restano `absent`, come i RAW. Rischi:
  `mounting_external_path_does_not_take_workspace_lock` (3 s) e
  `crossed_moves_take_the_locks_in_one_order` (30 s) sono caduti sotto
  carico e possono cadere in CI; nessuna prova con un docx salvato da Word
  vero, solo pacchetti fatti nei test.
- N7 T11 (9790d2ef): le anteprime con la CLI dopo un gesto, col biglietto.
  Differenze dal piano: `Host::craft_render` accoda con `Host::spawn_job`
  (l'esito arriva con `JobDone`) ed è dietro `#[cfg(feature = "craft")]`,
  perché `CraftPreview` e `PreviewSize` vivono in `fub-format-craft`, che è
  facoltativo: senza la feature il metodo non c'è (il piano lo voleva sempre
  compilato con `host.craft_render.off`); T12 e T23 lo chiamano sotto la
  stessa feature. I biglietti usati, scaduti, di un altro doc o misura, di
  un vault chiuso e il consenso ritirato si provano negli unit test di
  `craft/render.rs` (il biglietto non esce mai); i biglietti di un vault
  chiuso cadono alla riapertura e quando il lettore risulta chiuso; un
  errore di copia o I/O non segna «già provato»; l'offerta `render` vuole la
  CLI trovata e la revisione non già fallita. L'annullamento passa dal
  `JobHost` che smette di servire (il consenso letto dal job non risulta più
  `on`). Rischi: i test di tempo scaduto e annullamento allungano
  `craft_cli` di circa 25 s; `craft::open_with::tests::channel::a_single_ins
  tance_app_is_forwarded_on_its_systems` è caduto sotto carico nel check del
  coder (non toccato, verde da solo); `craft::launch::tests` cade in
  parallelo e passa con un thread solo, dalla base. Niente prova con una CLI
  vera.
- N7 T25 (a7b9223c): i dati dell'XMP di LightCraft sotto la foto. Differenze
  dal piano: acceso o spento si legge dal kernel (`craft.photo` fra i
  comandi), bootstrap passa sempre `photoData`; tre file fuori da «Tocca»
  (desktop-shell.ts per mountCraftPhotos, bench/fake-ipc.ts con
  `?photo=xmp|senza`, bench/photo-fixture.ts); `LABEL_COLORS` e
  `COLOR_NAMES` esportati da xmp-view.ts; la domanda parte dopo che la foto
  è disegnata (o dopo la frase d'errore di TIFF/HEIC); craft-photos ascolta
  anche gli eventi `entry_*` (una foto è una risorsa); il fake host elenca
  `craft.preview` e `craft.photo` col componente acceso; il voto -1 mostra
  «Scartata». Rischi: i RAW non contano come foto (`isPhotoDoc`), T28 deve
  allargarlo; il fake host copia la regola dei candidati XMP; le baseline
  delle 2 scene nuove vengono dal runner; niente prova sull'host vero. Nel
  check, block-id.test (seme fisso) è caduto sotto carico: il campo si
  calcola con l'albero a metà e `ensureSyntaxTree` dopo non lo ricalcola;
  verde da solo, non è di T25.
- 2026-11-03 · N7 · T22 (fd595ce4, cb2bd25e): l'orchestratore ha permesso al
  coder di toccare `craft/preview.rs` (`limit_of`, `over_limit(limit)`,
  `fill(limit)`), perché il tetto per formato vive lì e nessun altro task lo
  possiede ora. `embedded_preview_from` restituisce `Embedded`; il nuovo
  `zip_tail.rs` legge la coda dello ZIP con un budget (`Budgeted`). La
  versione di FigCraft si legge da `document.json` con un tetto di 1 MiB;
  uno ZIP sulla via dell'host senza lease ha un tetto di 64 MiB. Toccata una
  riga di `product/craft-files.md`. La prova da 1 GiB dura circa 33 s;
  `Stale` è provato solo da un test unitario. L'orchestratore ha rimesso a
  misura un commento troppo lungo (cb2bd25e). Check d'integrazione
  `--rapido` verde (21 passi).
- T27 (0284ab88, d8562abf): il coder si è fermato sul filo in
  `craft/preview.rs` (in «Non toccare» per non scontrarsi con T19 e T24, e
  nessun task lo possedeva). L'orchestratore l'ha applicato (una decina di
  righe in `ranged_preview`: un RAW passa da `raw::read_from`, `Stale`
  riprova, ogni altro errore torna alla via dell'host), perché nessun task
  in corso tocca quel file. Il test vecchio
  `a_raw_photo_is_a_subject_from_its_extension` aspettava `absent` per un
  `.CR3` di 9 byte che non è un RAW: ora è `unreadable`, come vuole il piano
  (un `.CR3` che non è un RAW). Differenze dal piano: `JpegRange` ha anche
  `width` e `height`; costanti in più `MAX_BOXES` (10 000) e
  `MAX_CANDIDATES` (64); un JPEG senza perdita (SOF C3, C7, CB, CF) si
  scarta perché sono dati del sensore, un JPEG progressivo si tiene;
  l'orientamento di un RAF viene dall'EXIF del suo JPEG; un ORF dà `absent`
  (le sue anteprime stanno nella MakerNote, che non si legge); il test delle
  «70 000 voci» usa 65 535 e 1001 perché il conteggio è un u16; il cammino
  dei segmenti JPEG ricalca `jpeg::size` perché `jpeg.rs` non si tocca.
  Rischio: provato solo su file costruiti nei test, non su RAW di fotocamere
  vere (resta per T32 e per le prove a mano).
- T24 (a62ce774): craft.photo ha un suo elenco paginato della cartella,
  perché `Folder` sta in preview.rs, che è di T27 (quando T27 lo tocca, le
  due letture si possono unire). Una foto senza XMP dà `photo.missing`
  (NotFound); le chiavi del catalogo sono `cmd.photo` e `cmd.photo.doc`. Un
  XMP troppo grande conta come rotto e una lettura fallita passa al
  candidato dopo; un documento `.xmp` si riconosce da `CraftApp::Xmp` e ha
  modifiche vuote. Rischio accettato e provato da un test: `a.b.jpg` prende
  `a.b.xmp` come secondo candidato, mentre l'anteprima di quell'XMP punta ad
  «a.b» (asimmetria scritta in `docs/reference/xmp-sidecars.md`).
- 2026-11-03 · N7 · T19 integrato (3bda61f1). `craft.cli-previews` è una
  scelta ask/on/off di macchina e non `program_writable` (un bundle riceve
  `PermissionDenied`, un vault importato non la cambia); i valori vecchi
  (true, false, "forse") valgono `ask` per la regola di risoluzione del
  kernel, senza migrazione, e il valore salvato resta com'è.
  `consent::current` e `consent::max_bytes` per T11 e T22. Allargato a `fub-
  cli/src/login.rs`: `config --set` prende la specie dallo schema (prima
  `on` diventava un interruttore e la scelta veniva rifiutata), con un test
  unitario e uno e2e. Restano: le 2 baseline della scena `settings-external-
  apps` (chiara e scura) vanno prese dal runner in T32, e fino ad allora
  `bench/scene.test.ts` resta rosso in locale e in CI; `cargo test -p fub-
  host --no-default-features` non compila già alla base (import di
  fub_features), da guardare in T32; `fub-wasm-
  host::the_instance_and_the_turn::an_index_feed_and_a_job…` è caduto dopo
  353 s sotto il carico di tre build ed è verde da solo.
- 2026-11-03 · N7 · T21 integrato (921de8db il lettore nel kernel, 30038ed9
  le anteprime a pezzi, 14a0947d lo scrittore di fuori). Il kernel ha
  `ResourceReader` (`Workspace::resource_reader()`): apre e legge le lease
  fuori dal lucchetto del workspace, con un `AtomicBool` che `prepare_close`
  spegne; fub-host lo passa ai comandi Craft con `Registrar::craft_reader()`
  (pub(crate), solo con la feature `craft`). Differenze dal piano:
  `mount.rs` non toccato; i percorsi delle lease rispondono `revision: null`
  per RAW, PDF, documenti e file oltre il limite; senza lettore si ricade
  sul percorso dell'host; il caso /etc/passwd tolto (la / iniziale si
  toglie). Rischi: il lettore non passa dal Guard di `HostApi` (A14, come
  `fub-asset:`): va ricordato nella revisione di T32; la ricaduta è provata
  solo con MemoryHost; `ranged::revision` resta inutilizzato fino a T11.
- 2026-11-03 · N7 · T10 integrato (279c1859): Started.channel è
  Option<Arc<Channel>> e si usa fuori dal lucchetto del registro; gli errori
  sono off=Unserved, unknown_editor e wrong_kind=BadArgs, not_installed e
  missing=NotFound, launch_failed=Io; su macOS la pagina va dopo --args di
  open; senza il programma flatpak l'errore è launch_failed; sul canale page
  si ignora · InRunning non scatta con nessuna delle sette app (nessuna ha
  un canale col token, D-2) ed è provato solo con un editor di prova nei
  test unitari.
- 2026-11-03 · N7 · T20 integrato (ecf05750 lo spostamento, 1c3ed3df la
  forma 2): il parametro render resta dichiarato e invoke lo ignora, perché
  senza la dichiarazione l'host rifiuterebbe una domanda della versione 1;
  craft.preview non avvia mai l'app, quindi la shell non chiede più
  l'anteprima da sola e il pulsante richiede soltanto; unreadable e failed
  mostrano craft.no_preview finché le frasi non arrivano in catalog.ts; un
  file che comincia col punto (.pdf) non ha soggetto · le foto T14/T15 sono
  15 su 16 uguali, xmp-dark-1280 cambia 10 pixel dell'angolo arrotondato di
  1–2 livelli, contenuto identico.
- 2026-11-03 · N7 · T9 integrato (d331e67f): Framing è lo stesso tipo di
  Protocol di T7, Channel::new restituisce io::Result perché il token può
  mancare, Channel::for_control decide con un match esaustivo su Auth,
  l'autenticazione è {method: auth, params: {token}} scritta solo in
  auth_request · il formato non è documentato dalle app, così si cambia in
  un punto solo; T10 prende il token da Channel::token.
- 2026-11-03 · N7 · T8: l'avvio sta in `craft/launch.rs`; il gruppo di una
  CLI si ferma con `rustix::process::kill_process_group` (la feature
  `process` di rustix, che cap-primitives accendeva già: nessun crate nuovo
  e Cargo.lock uguale), anche dopo un'uscita normale; il registro delle
  uscite è `on_exit(pid, callback)` più `running(pid)`; un programma con un
  percorso non assoluto è `NotFound`, mai una ricerca nel PATH; un'uscita da
  segnale è `Failed(-segnale)`; il filtro `FUB_` su Windows non distingue il
  maiuscolo (la sua voce in `a_named_rule_is_declared`). Restano scritti
  nella pagina: su Windows il tempo ferma solo la CLI e non i suoi figli
  (servirebbe un job object, cioè windows-sys, una dipendenza nuova), e una
  CLI lasciata da Fub che esce arriva in fondo da sola · un programma
  esterno non passa mai da una shell e non lascia processi dietro di sé.
- 2026-11-03 · N7 · il prototipo delle anteprime (T18) è approvato così
  com'è, con le sei scelte da decidere guardando come le propone (le due
  risposte con lo stesso peso, le miniature da 16 px, la tendina, le parole
  chiave su tre righe che poi scorrono, la riga dei dati senza etichette
  scritte, il PDF con filo e ombra); D-10 (a), le cinque cose restano fuori
  · parole dell'utente («si, mi piace» e «si»); T19, T23, T25, T26, T28 e
  T31 possono partire quando tocca a loro.
- 2026-11-02 · N7 · Le risposte dell'utente a D-1…D-9: D-1 (b), le anteprime
  fatte dalle app spente finché chi usa Fub non le accende, con la domanda
  la prima volta («Chiedi la prima volta», non un permesso dei plugin), e
  un'app parte solo dal core, per la shell principale, dopo un gesto, col
  biglietto del job (T11, T12, T19, T23); D-5 (d), i dati dell'XMP anche
  sulla foto e un'impostazione per nascondere gli `.xmp` dall'albero
  (T24–T26); D-7 (d), le miniature nell'albero dietro un'impostazione
  spenta, che non avviano mai un'app (T26); D-8 (c), per l'anteprima Fub
  legge solo il pezzo che serve con le lease del kernel, senza porte nuove
  nell'ABI, e i 64 MiB restano per ciò che va letto intero come impostazione
  (T21, T22); D-9 (c), N7 comprende i RAW, PdfCraft e WordCraft (T27–T31) e
  si chiude con la CI completa e la revisione (T32); il contratto
  `CraftPreview` passa alla versione 2 in un task solo (T20), con `revision`
  vuota per ciò che si legge a pezzi; il prototipo
  `PLAN-ui/craft-anteprime.html` va approvato prima dei task che si vedono
  (T18); D-10 nuova, il piano segue la (a) · avviare un programma è
  un'azione e la decide chi usa Fub, non un plugin, un agente o un file
  riaperto; un file grande non deve costare la sua lettura intera, e una
  forma che cambia una volta sola non lascia la shell e l'host a parlare due
  lingue.
- 2026-11-02 · N7 · T15: la figura di un file Craft in una nota e nella
  finestrella al passaggio (`editors/craft/figure.ts`) chiede sempre
  `render: false`: un test in ognuno dei tre file lo controlla. Un embed da
  solo nel paragrafo ha già la didascalia K10, come i disegni, quindi la
  figura non ne aggiunge una seconda e il riquadro senza anteprima non
  ripete il nome; la didascalia propria compare solo nella finestrella e in
  un embed dentro una riga. Il clic nella nota apre il file con
  `openWikilink` (se non riesce, `preview.open_failed`); nella finestrella
  la figura non ha clic, come il resto. Niente CSS nuovo: il riquadro usa
  `.image-missing`, l'immagine le regole delle immagini della nota. Perché:
  un'anteprima in una nota non deve mai avviare un'app.
- 2026-11-02 · N7 · T14: la scheda dei file Craft e degli XMP è in sola
  lettura (`editors/craft/`). Con l'anteprima si vede nella vista delle
  immagini con la riga dei dati sotto; senza, la riga dei dati sta dentro il
  riquadro (niente riga doppia), con lo stato e il pulsante «Crea
  l'anteprima con …». L'anteprima con `render: true` si chiede da sola una
  volta per montaggio della scheda (D-1, prima opzione). Lo store
  `state/craft-previews.ts` si monta da `desktop-shell.ts` come
  `mountLinkCards` (un file fuori dal «Tocca», una riga). Il componente
  spento si riconosce dall'errore `unknown_command` e mostra «Nessuna
  superficie disponibile». Le etichette XMP sono tradotte (Red → «Rossa»);
  il tetto di 64 MiB e la regola dei tag sono quelli di `xmp.rs`. Restano
  fuori: la Struttura mostra lo schema della nota precedente su un file
  Craft, e il toast generico dei job scrive l'id grezzo `craft.render`.
  Perché: un file Craft si guarda in Fub e si cambia nella sua app.
- 2026-11-02 · N7 · T7: il registro delle sette app Craft sta in
  `craft/editors.rs` e trova i programmi senza mai avviarne uno (un test lo
  controlla). `Env` ha in più `root` (`/` fuori dai test), per provare
  `/usr/bin` e `/Applications` su una cartella finta. `detect` dà una riga
  per ognuna delle 7 app, con `How::Missing` per quelle che non trova. Una
  riga di `craft.editor-paths` che punta a un file sparito non ferma la
  ricerca: si passa ai posti standard. Per gli AppImage il nome va seguito
  da `-`, `_` o `.` e deve finire in `.AppImage`; i `-cli` sono esclusi, e
  fra più file vince il nome più grande in ordine di byte. La cache di 30 s
  (`FindCache`) si rifà da sola quando cambiano l'ambiente o le righe. I
  nomi dei campi di installed.json vanno confermati con un file vero.
  Perché: «Apri con» deve sapere quali app ci sono senza lanciare niente.
- 2026-11-02 · N7 · T6: il bundle fub.craft sta in fub-host dietro la
  feature `craft`, nel default, sul modello di LinkCardBundle; il comando
  craft.preview è in sola lettura e il job craft.render per ora risponde
  «niente CLI» (lo riempie T11). I test dell'inventario e delle estensioni
  conoscono fub.craft. Il check è rosso solo per i due test a tempo di fub-
  services (stalled publish/vault), che rilanciati da soli passano. Perché:
  il formato si monta come gli altri componenti e si spegne con la sua
  feature.
- 2026-11-02 · N7 · T5: un file a byte che non sa riscriversi (provider
  assente o `Ok(None)`) non ferma più la rinomina;
  `invoke_prepared_link_rewrites` restituisce `PreparedLinkRewriteOutcome {
  edits, unwritable_bytes }`, le righe «un file a byte non si riscrive, il
  link punta ancora a …» passano per Parsed/Pending/Completed in
  `stale_byte_links` e si aggiungono ai `rewrite_failures` solo in
  `finish_*`, così l'intent di recupero si chiude; l'unione di note
  (`PreparedLinkRetarget::edits`) invece si ferma ancora con l'errore di
  prima · D-3 (a): la rinomina si fa e Fub avvisa; nell'unione non c'è una
  rinomina già fatta a cui appendere l'avviso, e si cestinerebbe un file a
  cui il link punta ancora.
- 2026-11-02 · N7 T4 · `linked.rs` prende come file collegati i valori
  stringa dei campi `href`, `src`, `path`, `file`, `uri` e `link` a ogni
  profondità fino a 64 livelli, al massimo 1000 senza doppioni, ripuliti
  come un URL e senza la parte da `#` o `?`; in un file Craft un percorso
  che comincia con `/` è del disco e si scarta come `C:` e gli schemi, a
  differenza dei disegni SVG dove `/` è la radice del vault; il `%20` resta
  scritto e lo decodifica il kernel; Fub non riscrive mai il file Craft
  quando il file collegato si sposta; integrato dopo T2, perché i suoi test
  vogliono il documento vero di `read_meta`.
- 2026-11-02 · N7 T2 · `container.rs` legge i tre contenitori con un tetto a
  ogni lettura: prima di aprire uno ZIP conta le voci che dichiara la fine
  della directory centrale (anche ZIP64), poi ricontrolla quelle aperte,
  così un file ostile di 64 MiB non fa leggere un milione di voci; una voce
  che si dichiara piccola e si scompatta grande la ferma il crate zip (CRC,
  NotZip) e dopo il `take`; fra le due anteprime di un `.pcraft` si passa
  alla riserva anche quando la voce c'è ma non è un PNG o è troppo grande;
  il base64 di `/preview/data` accetta il riempimento mancante e gli a capo
  e ha il tetto sulla stringa e sul decodificato; titolo e versione vuoti
  contano come assenti; il testo si raccoglie con una pila, non per
  ricorsione; il documento di FigCraft e VectorCraft sta in `Contents.json`,
  che serve ai file collegati di T4; il modello del documento non ha un
  posto per la versione, che si legge da `read_meta`.
- 2026-11-02 · N7 T3 · `xmp.rs` legge `xmp:Rating`, `lc:label`, `lc:flag`
  (pick, reject, none) e `dc:subject` dalle forme attributo ed elemento, con
  un lettore XML ristretto: le entità non predefinite non si espandono mai e
  il DOCTYPE si ignora, così un XMP ostile non gonfia la memoria; un voto
  scritto "5.0" vale 5; l'URI dello spazio `lc:` e i valori di `lc:flag`
  vengono dal piano e vanno confermati con un XMP vero di LightCraft, perché
  nel repo non ce n'è uno.
- 2026-11-02 · N7 T1 · il crate `fub-format-craft` con i quattro provider a
  byte in sola lettura, `CraftApp` (con `id()` ed `editor_name()` in più del
  piano) e il contratto `CraftPreview` v1 con la gemella TS `host/craft.ts`
  legata dalla fixture `craft-preview.json` (UPDATE_MIRROR=1); `revision` è
  `fub_abi::Revision`, in JSON una stringa; il lettore TS accetta solo
  `image/png`; le costanti dei limiti stanno in container, xmp e linked per
  T2–T4; nel grafo di `overview.md` il crate ha un blocco suo, perché il
  primo superava 20 nodi · i provider non sono ancora registrati: chi usa
  Fub non vede niente finché non arriva il task che li monta.
- 2026-11-05 · K5 · il prototipo di T25 è approvato così com'è: il chip
  del disegno ha due `kind` nuovi, `"reduced"` (motore spento, e la build
  senza motore: segno vuoto) e `"stopped"` (motore fermo: segno
  `--danger`), al posto del solo `"body"` che T23 proponeva; lo strumento
  Testo resta anche senza motore (A17); le parole restano quelle del
  prototipo «per ora» · perché: l'utente («2a: ridotto e fermo, 2b: resta,
  2c: lascia così per ora»); due segni distinguono lo spento voluto dal
  guasto, e il rosso compare solo per un errore.
- 2026-11-03 · K5 · D-14 (a): il Motore del disegno ha un interruttore suo
  in «Disegnare», acceso di serie; il repository Fubeo/vectorcraft si crea
  come fork di storytold/vectorcraft, come WordCraft e GridCraft (l'utente
  ha detto sì; il comando lo lancia lui, perché all'orchestratore è negato)
  · le consigliate, accettate dall'utente («ci sto»).
- 2026-11-02 · K5 · Le risposte dell'utente a D-1…D-13: tutte come le
  consigliate tranne D-8, (c): senza motore il disegno usa gli strumenti
  semplici di prima e il chip lo dice. Ne nascono D-14 (il motore come riga
  sua, che si spegne: consigliata e seguita), Testo anche senza motore
  (A17), i task T25–T30 (il prototipo prima dei task grafici, l'ultimo con
  la CI completa e la revisione prima del merge) e il tetto
  `librerie_doppie` alzato una volta sola, con `usvg` doppio · disegnare
  deve restare possibile con un componente spento, e un motore di supporto
  che `fub.draw` richiede non si potrebbe spegnere mai.
- 2026-11-02 · K5 · Dopo T8: la CI era rossa su `fub-
  app/tests/ipc_permissions.rs` perché `host/ipc.ts` chiamava i sei comandi
  del disegno, che l'app registra solo con T19 (D-4). Le porte ora
  rispondono `unserved` senza chiamare l'app, lo stesso rifiuto dell'host
  senza il motore (prima l'app avrebbe dato un errore «comando sconosciuto»,
  cioè motore «errore» e non «spento»); con T19 tornano `invoke`. Il test
  non si tocca. Il ciclo rapido non l'aveva visto: `check-scope.mjs` ora
  aggiunge i crate i cui test nominano un file del client cambiato.
- 2026-11-02 · K5 · T5: chiuso con la fermata del piano. Nessun `svg2pdf`
  pubblicato usa `usvg` 0.48 (l'ultimo, 0.13.0, chiede ^0.45; anche `krilla-
  svg` 0.8.1 chiede ^0.47; letto da crates.io il 2026-11-02), quindi
  `Cargo.lock` e i `Cargo.toml` non cambiano e l'export resta com'è. Il file
  di misura `docs/misure/disegno-versioni-2026-11.md` conta le librerie
  doppie per nome (45 nomi, 109 versioni, prima e dopo uguali) e dice quali
  resteranno doppie col motore (`usvg`, `svgtypes`, `roxmltree`, `tiny-skia-
  path`, `imagesize`, `kurbo`; `skrifa` a tre versioni, `peniko` a due). D-3
  resta aperta: l'opzione consigliata è tenere due `usvg`, 0.45 per l'export
  e 0.48 per il motore. Perché: non si cambia l'export per una libreria che
  non c'è.
- 2026-11-02 · K5 · T12: i comandi di colore e spessore partono dai campi
  Contorno, Riempimento e Spessore del pannello delle proprietà
  (`changeField`), perché il pozzo colore della barra non tocca la selezione
  e cambia solo lo stile dei gesti dopo, che arriva già al motore con
  `DrawingGesture.style`. L'esito passa da `changeFromPanel` (la stessa
  strada del pannello: sola lettura, lucchetto, rifiuto) e non da
  `ctx.commit` diretto. Al motore vanno solo `#rrggbb`, il riempimento
  «nessuno» come `null` e gli spessori ≥ 0 in unità della scena; il resto lo
  scrive il pannello come prima. Un comando che `drawingCommands` non elenca
  vale spento (`ctx.campiDelMotore` in `panel.ts`, una riga fuori dal
  «Tocca»). Se il motore manca o smette di rispondere, il pannello scrive da
  sé solo se disegno e selezione sono ancora quelli di partenza. Fra comandi
  e gesti non c'è una fila comune: un comando lanciato mentre l'esito di un
  gesto è in volo si calcola sulla copia senza quel gesto, e un rifiuto si
  annuncia. Perché: senza motore la barra scrive come prima.
- 2026-11-02 · K5 · T10: i gesti di select, rect, ellipse, line e arrow
  passano dal motore (`editors/spatial/motore/gesti.ts`) e ogni esito è un
  passo di annulla. L'opzione dell'editor è una porta `MotoreDelDisegno` che
  può essere ancora «in apertura» (non la `SessioneMotore` del piano): la
  superficie la passa subito, un gesto aspetta l'apertura fino a 2 s e poi
  non scrive niente; con il motore assente, o se l'apertura fallisce, fanno
  gli strumenti TypeScript come prima, in silenzio. Il motore non si usa sui
  fogli PDF né dentro un gruppo isolato; il doppio clic resta del client; il
  movimento senza tasto premuto non si manda. I connettori seguono con
  l'hook `follow` del motore della scena dentro il commit, quindi
  `followConnectors` non si chiama a mano. Toccati anche `marks.ts` e
  `stroke-shapes.ts` (maniglie e lazo dall'anteprima del motore). I motivi
  dei rifiuti usano le chiavi che ci sono, fino a T21. Perché: senza motore
  niente deve cambiare, e con il motore un gesto è un solo passo.
- 2026-11-02 · K5 · T8: la sessione del motore nel client
  (`editors/spatial/motore/sessione.ts`) segue la `DocumentSession` come
  superficie `motore-disegno:<n>` (un id per sessione, come `live:<n>`, così
  due sessioni sullo stesso documento non si rimpiazzano) e non origina mai
  modifiche. Le sei porte di `host/ipc.ts` usano i nomi della D-4
  (`open_drawing`…`close_drawing`), ancora da confermare: l'host le avrà con
  T19. Le richieste vanno in fila con un tempo limite di 10 s; a uno `stale`
  si rimanda il testo intero (in LF) e si riprova una volta, anche per
  `drawing_command`; qualunque errore o tempo scaduto ferma la sessione come
  `{ perche: "errore" }`, la stacca dal documento e chiude l'istanza come
  può. Il finto `DrawingFake` tiene la sua copia e controlla che ogni
  differenza si applichi. Perché: il client deve essere pronto prima del
  motore, e un motore che non risponde non deve bloccare il disegno.
- 2026-11-02 · K5 · T4: il contratto del disegno in fub-abi ha limiti
  espliciti (20 MiB di testo, 100 000 eventi per gesto, 10 000 operazioni, 8
  MiB di operazioni, 50 000 perdite) e un validate() per ogni messaggio; gli
  specchi TS sono controllati da ts_mirror e mirror.test.ts. Perché: un
  messaggio fuori misura si rifiuta al confine, prima del motore.
- 2026-11-02 · K5 · T2: l'oracolo a pixel sta in fub-testkit dietro la
  feature `pixel`, fuori dal default e in FUORI_DAL_DEFAULT; resvg diventa
  dipendenza di workspace e il banco lo prende con il solo `text` (niente
  raster, niente caratteri di sistema); l'altezza viene da width/height
  dell'SVG, con tetto di 8192 px, sfondo bianco opaco e famiglie generiche
  sulla prima faccia. Ho aggiunto io in ci.yml clippy e nextest con
  `--features pixel`. Perché: il confronto è identico su ogni macchina e chi
  usa il banco per il kernel non compila un rasterizzatore.
- 2026-11-02 · K5 · T3: i vettori dei gesti (49) sono registrati dagli
  strumenti TypeScript così come sono; la loro forma sta in una pagina
  nuova, docs/reference/scene-gestures.md, e il §10 di scene-operations.md è
  un rimando, perché quella pagina era al tetto delle righe. `refused` ha
  due valori in più del piano, `locked` e `hidden`, perché gli strumenti
  rifiutano già quei due casi; il vettore ridimensiona-estraneo registra che
  un elemento estraneo si ridimensiona già, non solo si sposta: il motore
  lo rifà o lo scrive nel .tsv.
- 2026-11-02 · K5 · T1: l'ADR 0239 «Il disegno passa dal motore vettoriale,
  e il file lo scrive il client» (stato proposta, ambito contratto) e la
  pagina docs/architecture/disegno.md; le domande D-1…D-13 stanno nell'ADR
  come «Da decidere»; ciò che non esiste ancora è nominato come percorso in
  codice con «(arriva con T…)» · il numero 0239 segue 0236–0238 di K3, N3 e
  N4, e si rinumera alla fusione se serve.
- 2026-11-02 · K2 · I comandi della sessione live dei disegni arrivano col
  codice dei disegni, la prima volta che un disegno si apre, e non più
  all'avvio quando `editors/spatial` è acceso: la prima misura di C1 li ha
  trovati con «Solo note», perché per A4 nessun profilo tranne «Tutto» tocca
  `fub.draw`, che quindi resta acceso, mentre la riga di «Fatto quando» vuole
  «Solo note» senza `editors/spatial`. Servono solo con un disegno a
  fuoco o una sessione aperta, quindi chi usa Fub non vede differenze; il
  disegno si monta quando sono arrivati (`withDrawings` delle opzioni del
  registro). C1 vale per «Solo note» e per «Tutto» · fonte: l'orchestratore,
  dalla misura di C1 (D-1, A4).
- 2026-11-01 · K2 · C1 entra nel job `webview` con un controllo vero, non
  solo con l'elenco: il build scrive `dist/switchable-chunks.json` (i chunk di
  ogni pezzo di `NOT_AT_STARTUP`) e C1 fallisce se con «Solo note» uno di
  questi arriva nella WebView (`C1.solo-note.spegnibili`, soglia 0). L'avvio
  a freddo e il numero dei chunk di C1 restano senza soglia `ci` finché non
  c'è una misura del runner; il nome del job resta quello del cancello di
  rilascio · fonte: l'orchestratore, sezione «Fine» del piano (D-1, A8).
- 2026-11-01 · K2 · T3b: la riga «0 motori avviati» dell'anteprima non era
  vera (l'host monta i provider dei bundle accesi) ed è diventata una frase
  vera; `VAULT_REMOUNT_GRACE_MS` resta, perché serve alla chiusura del
  pannello a un rimontaggio; icone `fub.proof` = `footnote` e `fub.rich` =
  `format-word`; una sola lettura della mappa in `state/components.ts`
  (`onComponentsRead`, al più una lettura in volo e un giro `again`,
  `queueMicrotask` solo come risparmio); le voci di «Nuovo» in `newKinds()` di
  `ui/commands.ts`, chiamata da esploratore e riquadro; `editorFiles` in
  `component-surfaces.ts`; A12 verificato senza correzioni · fonte: report e
  revisione di T3b.
- 2026-11-01 · K2 · T5: «Non toccare i fake» allargato in modo additivo
  (`initialVault` nel fake, `?vault=nuovo` nel banco, la partenza `nuovo` e
  il rifiuto di «Grafica» nello scenario registrato); la riga dei profili
  spostata in `panels/component-profiles.ts`, condivisa da pagina e
  schermata; `reloadProvider` estratto in `init` di `desktop-shell.ts`; la
  schermata è un `role=dialog`; dopo «Solo note» la shell aspetta il
  rimontaggio al più `PROFILE_REMOUNT_WAIT_MS` = 2000 ms. Chiudere l'app con
  la schermata aperta lascia il vault senza `components.*`, cioè come prima
  di K2 · fonte: report e revisione di T5.
- 2026-11-01 · K2 · Spegnere il componente di un file aperto salva il file
  prima di mostrarlo «solo come file», senza chiedere; la conferma del
  profilo compare solo quando spegne qualcosa · fonte: l'orchestratore su T3
  e T4, da sottoporre all'utente con la prova delle persone (D-2).
- 2026-11-01 · K2 · L'alias di profilo «note» è tolto e l'host manda i
  profili nell'ordine dell'anteprima (Solo note, Solo PDF, Studio, Grafica,
  Fotografia, Tutto); `fub.draw` dichiara la ui `editors/spatial` · fonte:
  revisione dell'orchestratore su T1 e T2.
- 2026-11-01 · K2 · Fuori dal Tocca, per far passare i controlli: la guardia
  della griglia (7c1793ff) e `check-scope` (9617077d); la parte del client
  sui componenti documentata in `docs/architecture/frontend-and-ipc.md` ·
  fonte: l'orchestratore durante l'integrazione.
- 2026-11-01 · K2 · T2b e T3b aggiunti dall'orchestratore: T2 mandava alla
  shell le chiavi del catalogo invece di nomi e descrizioni tradotti, con uno
  scenario del fake di pochi gesti (T2b); T3 aveva consegnato la pagina senza
  il riquadro laterale dell'anteprima, con una lettura della mappa sua accanto
  a quella di T4 (T3b) · fonte: revisione dell'orchestratore.
- 2026-11-01 · regole · L'orchestratore e i coder decidono da soli il come
  tecnico, i formati interni, le dipendenze fra crate del workspace e i file
  legati al task; «Chiede sempre» resta per ciò che si vede, il contratto
  pubblico, sicurezza, dipendenze esterne, scope, test e merge; il criterio è
  il risultato migliore, non la strada più corta · fonte: l'utente («mi stai
  facendo troppe domande … ti voglio più autonomo»; «voglio sempre ottenere il
  risultato migliore, non importa se ci mettiamo più tempo o più risorse»).
- 2026-11-01 · K1 · L'assunzione A2 era sbagliata: un campo in coda a un
  record rompe i plugin compilati prima (il guest a undici campi del manifest
  non si istanzia nell'host a sedici); `0.2.0` non è pubblicata e K1 resta, ma
  dal primo rilascio un record pubblicato non cresce e le novità passano da
  interfacce nuove · fonte: prova dell'orchestratore con `ping-wasm` compilato
  su `d235d3f6`, decisione con l'utente; ADR 0235. Fuori dal Tocca, con
  l'OK dell'utente: la riga dell'esempio in `exclude` del `Cargo.toml` della
  radice e la frase sull'additività in `docs/architecture/document-model.md`.
- 2026-11-01 · K1 · Via MCP accendere e spegnere un componente con `apply`
  vogliono tutto il vault fra le radici di scrittura, come un piano che non
  dice quali note tocca: un componente cambia il comportamento di tutto il
  vault · fonte: revisione dell'orchestratore su T4 (il coder chiedeva una
  radice qualsiasi); ADR 0234.
- 2026-11-01 · K1 · `fub-cli` dipende da `fub-componenti` (con la freccia nel
  grafo di `overview.md`): i tipi del risolutore (`Stato`, `Effetto`,
  `Perche`, `Errore`) non sono riesportati da `fub-features` e la CLI li
  usa nelle firme e nei `match` · fonte: blocco del coder di T4, scelta
  dell'orchestratore (l'alternativa toccava `fub-features`, fuori dal Tocca).
- 2026-11-01 · K1 · La mappa vera (`fub-features::componenti`): le righe
  senza feature Cargo sono 7, non 4 (anche `fub.core`, `fub.maintenance`,
  `fub.importers`, che oggi si compilano sempre); `SOLO_DELLA_MAPPA` è
  `fub.markdown`, `fub.dizionari`, `fub.penna` e i due motori, ognuno col suo
  perché; una feature marcatore nuova `http-client` per le righe di sync,
  publish, updates e linkcard; `rich` e `xlsx` portano con sé i loro motori ·
  fonte: report del coder di T3; il codice vince sul «Fatto quando» del piano.
- 2026-11-01 · K1 · I requisiti che esistono solo per la mappa
  (`fub.markdown`, `fub.dizionari`: nucleo e componenti senza bundle) stanno
  nella riga di `fub-features::componenti`, non nel manifest; il manifest tiene
  i `requires` di oggi, perché il kernel soddisfa un requisito solo col
  `provides` di un bundle montato (`provider_of`) · fonte: risposta
  dell'utente al blocco del coder di T3; altrimenti le feature delle note non
  si monterebbero più.
- 2026-11-01 · K1 · T3 tocca anche i due blocchi di `mount.rs` che montano
  `fub.rich` e `fub.xlsx` fuori dal ciclo ufficiale (~376–404), solo per i
  campi della riga; righe anche per `fub.core` e `fub.maintenance` (il nucleo
  deve avere una riga); `fub.draw` resta fuori dal `default` come oggi e non
  richiede `fub.markdown` · fonte: risposta dell'utente; il resto deciso
  dall'orchestratore (il codice vince).
- 2026-11-01 · K1 · `Delivery` nel JSON è un enum con tag interno `kind`
  (`{"kind":"download","url":…}`), e la validazione di `fub-wasm-host` accetta
  lo sha256 in esadecimale maiuscolo o minuscolo; la conversione WIT → Rust di
  0.2.0 sta in `translate.rs`, `compat.rs` (ABI legacy) prende i default ·
  fonte: report del coder di T1.
- 2026-11-01 · K1 · Le regole di `fub-componenti` che il piano lasciava aperte:
  un requisito offerto via `provides` da più componenti è un errore della mappa
  (`RequisitoAmbiguo`); `attivi` segue i `requires` anche dal nucleo;
  `applica_profilo` svuota `in_attesa`; `Richiesto { da }` elenca i dipendenti
  a catena, e `spegni_con_dipendenti` dà `Nucleo` se la catena lo tocca;
  `perche` ha anche `Nucleo` e `Sconosciuto` · fonte: report del coder di T2,
  accettato dall'orchestratore; chi costruisce la mappa (T3) non può dichiarare
  due offerenti dello stesso requisito.
- 2026-11-01 · K1 · T1 tocca anche `crates/fub-abi/src/lib.rs` (`ComponentKind`
  e `Delivery` nel `pub use`, per `superficie_della_radice`) e
  `apps/client/src/host/enums.generated.ts`, solo rigenerato con
  `UPDATE_MIRROR=1 cargo test -p fub-abi --test ts_enums` · fonte: risposta
  dell'utente al blocco del coder; un enum senza payload in `fub-abi` porta
  sempre con sé la sua riga nel derivato TS.
- 2026-11-01 · K1 · Le PR #261–#269 (N13, N1, N2, K0) sono tutte in `main`:
  #269 è stata unita con lo stack intero, le altre chiuse perché contenute,
  #264 unita il 31/10 · fonte: `gh pr list`; nessun task di K1 aspetta una PR.
- 2026-10-31 · K0 · Il livello 3 della consegna sono le **edizioni**; niente
  librerie caricate a runtime (ADR 0233) · fonte: `piani/STATO.md`, risposte
  del 31/10 mattina; in K1 è il caso `Delivery::Edition` del manifest.
- 2026-10-31 · K0 · La tolleranza di R1 sta in
  `apps/client/bench/webview/budgets.json` (residuo 50 MiB, pendenza 1 MiB a
  giro; nella CI 480 e 20) · fonte: `piani/STATO.md`; è il metro di «spento non
  costa» per i task che misurano.
- 2026-10-31 · N2 · Il server MCP sta in `fub-cli mcp` sulla stessa
  `Connection` (passa dall'app se tiene il vault), protocollo scritto a mano
  (stdio, JSON-RPC sincrono), niente `rmcp` (ADR 0232,
  `docs/reference/mcp-server.md`) · fonte: `piani/STATO.md`; gli strumenti
  nuovi (i componenti di K1) seguono la stessa forma e i nomi `fub_*`.
- 2026-10-31 · N2 · Senza `--automation-write-root` il server è in sola
  lettura; senza `--automation-read-root` si legge tutto il vault;
  `fub_invoke` senza `apply` è una prova · fonte: `piani/STATO.md`; vale anche
  per accendere e spegnere componenti via MCP.
- 2026-10-30 · tasto destro (piano 2) · Le parole dei componenti sono
  Accendi, Spegni, Serve a…, Non serve più, Togli, Tienili, «Accendi…»; regola
  12: un componente spento non ha voci · fonte: `piani/STATO.md`; K1 le usa
  nei testi della CLI, K2 nel client.
- 2026-10-31 · piani · Le domande aperte dei piani seguono il loro
  «Consiglio» se l'utente non dice altro · fonte: `piani/STATO.md`,
  «Questions for the user».

- 2026-10-31 · workflow · Il piano vive in `PLAN.md` (e il prototipo in
  `PLAN-ui/`) sul branch del piano, e se ne va con l'ultimo commit prima del
  merge · una sessione sul web vede solo ciò che è su GitHub; dopo il merge
  restano il codice e questo registro.
- 2026-10-31 · workflow · Una PR in bozza ha la CI corta (Linux); segnata
  pronta ha la CI completa. I banchi del client girano sulle PR pronte solo se
  cambia `apps/client/`; su `main` gira sempre tutto · Windows, macOS e banchi
  costano tanto e servono una volta per piano, prima del merge.
- 2026-10-31 · workflow · I coder non lanciano altri agenti, non pushano e non
  toccano la CI; pusha solo l'orchestratore, una volta per task unito · un solo
  punto che integra, e la CI di ogni push copre tutto ciò che c'è prima.
- 2026-11-11 · banco · I due rossi della CI completa (79c3045a4) corretti fuori lista
  prima di T25: col menu aperto la pila dei toast si fa da parte (`structure.css`; da
  T3 il menu della modalità si apre in basso a destra, dove scendono i toast, e
  `#app` isola i suoi piani); `menu-edge` clicca l'ultima riga visibile (la riga dei
  dati di T12 spinge l'ultima del DOM sotto la banda); la pastiglia del titolo non
  fa più crescere la riga del cursore (salto di 7–9 px, già su `main`) · le
  baseline di T25 si prendono dopo, con questi cambi dentro.
- 2026-11-13 · parità · T1 toglie `{ "gesture": "marquee" }` dalla voce `main.select`: in main trascinare nel vuoto sposta la vista, non sceglie. Nemmeno N6 lo fa (la Selezione nel vuoto chiama `#beginPan`), anche se il suo suggerimento `canvas.options.select_hint` dice «trascina nel vuoto per sceglierne più d'una»: è un difetto di N6, tracciato come N6 T20b. Quando N6 lo porta, la voce `N6.select.marquee` entra in `n6.json` col suo gesto · l'inventario registra ciò che c'è, non ciò che un suggerimento promette.
- 2026-11-13 · nucleo · T2 si scosta dal piano in punti piccoli, tenuti: `CardKind` sta in `layout.rs`; `place_near` riceve specie, testo e contenuto e torna `Option<Rect>`; `group_rect` torna `Option<Rect>`; una misura non finita torna a quella di serie. La specie di un file segue `cardKindOf` di N6 (il `#` del sottopercorso si toglie, un nome che comincia col punto non ha estensione) e la regola ha la sua riga in `a_named_rule_is_declared.rs`. `drop-layout.ts` di N6 arrotonda all'intero le misure di immagini e PDF, il piano dice `snap`: si allinea in T9 e T24 · la GUI e il codice devono dare la stessa scheda.
- 2026-11-14 · decisioni · L'ADR di questo piano diventa la 0244 (era 0241): 0241 è di N4 (`0241-inchiostro-sulla-lavagna.md`), 0242 e 0243 di N6; i tre rami andranno in `main` e due file con lo stesso numero si scontrerebbero.
- 2026-11-14 · nucleo · T10 tenuto con i suoi scostamenti (varianti newtype, `width`/`height` facoltativi in `resize`, `set` che normalizza e rifiuta `#abc` in ingresso, `pdf_first_page`). Le tre code del suo rapporto (anteprima che non misura i file, descrizione MCP, tetto di `move` con `contents`) diventano T10b, scritto dall'orchestratore per la regola di autonomia: anteprima e scrittura devono dare la stessa lavagna.
- 2026-11-14 · nucleo · T11, `reverse`: la freccia cambia verso (scelta a del coder). L'operazione inverte nodi e lati e tiene le punte per ruolo (`fromEnd` alla partenza, `toEnd` all'arrivo), così «Inverti la direzione» fa ciò che dice; lo scambio letterale di `engine.ts` (#reverse) scambiava anche le punte e la freccia restava dov'era. In T23 la GUI passa all'operazione del nucleo e cambia ciò che si vede (R8).
- 2026-11-14 · T12 · `N6.card.drop_many` passa nella parità da `by_hand` a
  `code`: R4 non ammette `target_ops` che compilano, e il gruppo oltre 12
  schede lo compone T24 (`layout` poi `group`) · la voce dice ciò che il nucleo
  sa fare oggi.
- 2026-11-14 · T12 · La griglia del nucleo adotta la regola di N6 (la colonna
  dopo parte al primo multiplo di 8 che lascia almeno 24), non il contrario:
  nuovo task T12a · è il comportamento che l'utente vede già nel rilascio dei
  file, e tiene le schede sulla griglia di 8 della tela.
- 2026-11-14 · T12a · Il nucleo non porta il minimo di 40 px di `roundSize` di N6:
  `layout` conta la scheda con la sua misura vera · `roundSize` vale per le
  misure di nascita delle schede nuove, che sono già ≥ 40 quando T24 le passa a
  `layout`; una scheda più piccola scritta a mano nel file resta com'è, e la
  griglia non deve gonfiarla.
- 2026-11-14 · T13 · Il frammento di `insert` lo legge il compilatore: i suoi errori
  sono `Invalid`, e un campo della radice che non conosce (anche `fub:ink`) è
  `Invalid` invece di sparire · i tratti liberi di un frammento non si perdono in
  silenzio; T24 li incolla con le operazioni dell'inchiostro.
- 2026-11-14 · T20 · `from_outline` si dispone di serie verso destra (`right`), non verso il basso: lo chiedono i compiti 02 e 19 del corpus, che sono come un modello scrive una scaletta · i compiti sono il riferimento del piano per la forma attesa.
- 2026-11-14 · T20 · L'esito di `canvas.apply` porta sempre `notes` e `notes_omitted` (campi aggiunti): un client che rifiuta i campi sconosciuti li vedrebbe, ma i client di Fub (GUI, CLI, MCP) li leggono o li ignorano · ciò che l'importazione perde si dice sempre, anche quando è niente.
- 2026-11-14 · workflow · La PR #298 si era chiusa da sola il 2026-11-10: GitHub
  chiude una PR quando ne cancella il ramo base (`piano/n3-logica-in-rust`, dopo il
  merge di N3). Riaperta con base `main`. La PR #302 (N6) ha base
  `piano/n4-inchiostro`: va portata su `main` prima del merge di N4, o si chiude
  allo stesso modo · un ramo base cancellato chiude senza avviso le PR sopra.
- 2026-11-14 · T25 · Riallineato con `main` (0caf21879, poi db07c9995): le due
  sezioni sulla lavagna a penna passano in `docs/architecture/ink-on-canvas.md`
  perché `ink-and-tools.md` superava la soglia di 450 righe; in `overview.md` il
  blocco Mermaid di `fub-ink-codec` è unito al precedente · nessuna soglia alzata.
- 2026-11-14 · T24 · La prova con Obsidian l'ha fatta l'orchestratore, su
  indicazione dell'utente («Non aspettare la mia approvazione, te vai! Io avevo già
  approvato il piano. Se è conforme, allora ci sei»): Obsidian 1.13.7 di questo PC,
  avviato isolato (HOME temporanea, `xvfb-run`, senza GPU, porta CDP 9333), vault
  di prova vuoto nello scratchpad, «Spostami» trascinata e «Ridimensionami» tirata
  dall'angolo col mouse (eventi veri, non scritture nel file), lavagna chiusa.
  `confronta.mjs` → uscita 0, 8 livelli uguali per valore (n3 400×300 → 500×360,
  n4 1400,500 → 1100,760). Primo caso di T24: ADR 0241 accolta, sezione «Obsidian»
  riscritta senza la copia B · D-12 non serve.
- 2026-11-14 · T15 · `lib.rs` di `fub-ink-codec` riesporta tutto ciò che
  `pens.rs` rende pubblico, come già fa per `brush` e `ink`. `pen_brush` è uguale
  a `penBrush` dentro l'intervallo delle misure. Fuori stringe con `clamp_size`
  come i menu, e NaN vale la misura di serie. Lo specchio copre solo l'intervallo,
  il test Rust copre il resto. Resta aperto per T16: `PenTool` ripete `InkTool`
  di `fub-canvas-core` (stesse stringhe), da non convertire a mano due volte.
- 2026-11-14 · T17 · Nel json `fub:ink` resta com'è nel file: la lettura
  decodificata è `describe::ink_read`, nel campo `ink_read` del payload di
  canvas.read, così una scheda presa dal modello e rimandata con `set` non perde
  l'inchiostro (test byte per byte). Niente rifiuto difensivo in `set`/`add_card`:
  un tratto che sembra una lettura non si distingue da uno vero che non si disegna.
  max_chars con json taglia solo i punti di `ink_read` (`points_omitted`), il
  modello mai. Nel `code` `add_strokes` porta un livello solo se il testo scritto
  da Fub è uguale a quello del file; il resto sta nella scheda intera. `kind_of_path`
  tiene il taglio al `#` (vettori di canvas-layout), il fit dell'inchiostro no,
  come nella GUI: scritto in canvas-ink.md. Revisione media: un solo difetto (la
  descrizione di max_chars), corretto.
- 2026-11-15 · T16 · `draw` scrive il tool del tratto con `PenTool::as_str()`
  di `fub-ink-codec`: è l'unico punto di conversione, e lo rilegge come `InkTool`
  solo il controllo di `add_strokes` (un test lega le parole di tutte le penne).
  Un gruppo vale come `on`, come in engine.ts:1656 (ogni livello non estraneo).
  `on` come pagina o cella resta a T19 (malformato fino ad allora). Nessun `at`
  sui tratti (il nucleo non ha orologio); pressione costante, `sim=0`. Le forme
  sono scelte del nucleo (stella r/2, ellisse con almeno 64 parti dall'alto, ali
  della freccia max(12, 3·size) a 30°). Revisione media: path di ForeignLayer
  (/i/on o /i), regola dell'ancora detta giusta in spec, `draw` in
  canvas-operations.md, corretti. canvas-code.md è a 550 righe, sulla soglia:
  la prossima aggiunta accorcia o divide la pagina.
- 2026-11-13 · lavagna · Il trascinamento nel vuoto col mouse sceglie con un rettangolo, come in Obsidian, e la vista si sposta con Spazio, tasto di mezzo, rotella, Mano e dito (T20b); un'impostazione tiene il comportamento di prima («sposta la vista») · il suggerimento della Selezione prometteva già il rettangolo, e chi viene da Obsidian se lo aspetta; l'impostazione non toglie niente a chi si è abituato.
- 2026-11-13 · fluidità · Il profilo di N4 T23a mette i fotogrammi lunghi della penna sopra il foglio vivo in codice di N6, non dell'inchiostro: i riquadri dei bersagli (T20c), la croce della penna ereditata su tutta la lavagna (T20d), il commit e l'`onChange` al rilascio (T20e). Sono task di N6, prima del cancello (T21) · l'utente vuole l'app «estremamente fluida», e la meta di 33 ms vale sopra il foglio vivo come altrove.
- 2026-11-13 · N6 T20d · accettato il velo della croce sopra le schede (il menu, il filo, il doppio clic, la rotella e il deposito guardano sotto di lui); il velo resta quando il mouse esce dalla vista, e lo tolgono solo un dito o la penna fuori dal raggio; nuovo T20f per i 30–40 ms di pittura dei riquadri di T20c all'inizio del tratto, prima di T21 · Perché: con `cursor` sul viewport ogni pressione di D ricalcolava lo stile di tutta la lavagna (67–152 ms); il velo cambia un elemento solo. Toglierlo all'uscita del mouse farebbe perdere `:hover` e ridipingere la scheda a ogni rientro. I riquadri sono di T20c e la correzione chiede una misura sua.
- 2026-11-14 · lavagna · T20a: alla cattura persa e al blur il tratto della penna si chiude e si salva fino all'ultimo campione (come dice il task), non si annulla come faceva l'adattatore di N4; `pointercancel` resta un annullamento, perché lì il sistema si prende il gesto (palmo, gesto del sistema). Perdere l'inchiostro disegnato per un Alt+Tab è una perdita di dati. Il coder tocca `src/ink/dom/pointer-adapter.ts` fuori da Tocca con l'OK dell'orchestratore. Il dito non si chiude alla cattura persa: T64 gliela toglie quando passa a scrivere.
- 2026-11-14 · N6 T20a · La regola nuova dell'adattatore (cattura persa e blur salvano fino all'ultimo campione) vale per tutti i suoi consumatori: anche l'inchiostro del testo (`editors/rich/ink.ts`) e la curvatura di FubDraw, che già salvavano · un tratto perso non si butta, in nessun editor; restringerla alla lavagna terrebbe due regole per lo stesso gesto.
- 2026-11-14 · lavagna · In `main` (#353) le punte di serie di JSON Canvas: `edgeEnd()` e `DEFAULT_EDGE_END` in `editors/canvas/model.ts` (senza `toEnd` la freccia alla fine, senza `fromEnd` nessuna all'inizio); l'inversione in `engine.ts` scrive solo ciò che non è di serie. Quando N6 riunisce `main`, `chrome/inspector.ts` (`tipsOf`, `reversedEdge`) e `#tipEnds` usano `edgeEnd()` invece di copiare la regola · una regola sola per le punte, nel client.
- 2026-11-14 · N6 T20b · I testi della riga «Trascinare nel vuoto» («Sceglie», «Sposta la vista», la descrizione) e le due frasi del suggerimento li ha scritti il coder nello stile delle altre righe: il prototipo T25 non li aveva. Si tengono; se il prototipo li cambia, cambia anche il test Rust che li controlla · non è una scelta di gusto che l'utente ha chiesto di vedere.
- 2026-11-14 · T22 · L'utente: «Non aspettare la mia approvazione, te vai! Io avevo
  già approvato il piano. Se è conforme, allora ci sei». Il prototipo T25 (`PLAN-ui/
  lavagna-schede.html`) vale come approvato con le varianti consigliate (D-10 (a):
  bordo d'accento, «Esc per uscire», «↩ N» e «×2»); T22 parte senza mostrarlo prima.
- 2026-11-15 · T14 · Le pagine sparse seguono `spreadLayout` della GUI (la
  prima al primo multiplo di 8 che lascia 24 dopo la scheda, a capo ogni 10,
  gruppo oltre 12), non «a 48» del piano: la GUI e il codice devono dare la
  stessa scheda. Le misure di nascita hanno una regola sola, `layout::born_size`:
  ora arrotonda all'intero come `bornSize` (A-16, la voce del 2026-11-13 che
  rimandava l'allineamento a T9 e T24), così `add_card` e le pagine sparse dello
  stesso PDF nascono uguali (una A4 360×509, non 512); la GUI ha una funzione
  sola (`bornSize`, usata dal deposito e da «Spargi»). Un lato di nascita oltre
  100 000 (`MAX_BORN_SIDE`: una zona quasi senza larghezza, una pagina assurda)
  vale la misura di serie, dove la GUI non ha tetto. `page_count` letto dal file
  vince su quello dato, con la nota `page_count_from_file`; `excerpt` ha anche
  lui `page_count` e rifiuta le pagine oltre l'ultima. L'etichetta del gruppo
  la mette `canvas.apply` nella lingua di chi scrive (`canvas.spread.group`); il
  nucleo da solo scrive «N pagine». `in_place` tiene l'altezza: è come il
  selettore delle sezioni, non come il ritaglio della GUI. File toccati fuori da
  «Tocca»: `fub-canvas-core` `check.rs`, `layout.rs`, `tests/{check,spec,
  op_vectors}.rs`; `canvas-layout.json`, `canvas-ops/add-card-pdf-page.json`;
  `fub-features` `draw.rs`, `lavagna.rs`, `lavagna/{apply,check,preview,guide}.rs`,
  `guida.md`, `tests/lavagna.rs`; `fub-cli` `mcp/tools.rs`, `tests/mcp.rs`;
  `apps/client/src/editors/canvas/spread-pages-parity.test.ts`; in `docs/`
  `canvas-check`, `canvas-code` (resta a 549 righe), `canvas-schema`,
  `canvas-parts`, `mcp-server`, `map/pagine` e la nuova `canvas-pages-code`.

- 2026-11-15 · LIC T19 · Il vettore `draw-on-page-object-is-malformed.json` e il test `on_e_una_parola_o_un_id_finche_non_arrivano_pagina_e_cella` di `tests/spec.rs` erano nati provvisori («arrivano con LIC T19»): T19 li sostituisce con `draw-on-page-of-a-text-card-is-rejected.json` e coi test della pagina e della cella. È una deroga alla regola «un vettore di `canvas-ops/` che c'è non cambia esito», valida solo per questi due, perché il loro esito diceva soltanto che la pagina non c'era ancora.
- 2026-11-15 · LIC T23 · Le voci di parità di T14: `N6.pages.spread` entra in R8 («Spargi le pagine» scrive l'operazione `spread_pages`, con le misure delle pagine non ancora misurate a [0,0]); `N6.parts.excerpt` resta saltata con la sua ragione, perché sono quattro gesti e il ritaglio arriva con T24. `spreadLayout` del client resta solo come oracolo dei test: la pulizia è di T26.
- 2026-11-15 · LIC T23 · Il nucleo segue la GUI dove la revisione ha trovato differenze: `group_rect` aggancia a 8 i quattro bordi e ne ricava le misure, come «Raggruppa» (fuori griglia dà 304×104, non 296×112); `duplicate` aggancia solo lo spostamento di serie, uno scritto resta com'è, come Ctrl+D ripetuto (T68); `reverse` porta lati e punte con la loro scheda, come `reversedEdge` (#353), e scrive solo le punte diverse da quelle di serie del loro posto (due inversioni tolgono punte di serie scritte); `sides: "auto"` prova le sedici coppie di punti di mezzo come `nearestSides`, a pari distanza vince la prima nell'ordine top, right, bottom, left, una scheda con sé stessa va right→top, lo stesso rettangolo top→top, e il confronto è esatto negli interi (la GUI usa `hypot`, può differire solo su coordinate enormi).
- 2026-11-15 · LIC T23 · L'orchestratore aggiunge `"sides": "auto"` alle `ops` di `main.edge.connect` in `canvas-parity/main.json`, perché «Collega» della GUI scrive i lati più vicini; R8 confronta la voce senza sovrascriverne le `ops`. La forma breve di `connect` resta senza lati di serie: il contratto non cambia.
- 2026-11-15 · LIC T23 · Ctrl+Invio dentro una scheda (`#addTextNext`) e i gesti e gli appunti di T24 danno ancora id da `newNodeId`, scritto in `canvas-input.md`: li porta T24. I comandi e gli id del seme sono in `canvas-input.md`, perché `canvas-cards.md` non ha una sezione «Comandi e tasti».
- 2026-11-15 · LIC T19 · Correzioni della revisione: l'ancora di pagina scala col fattore minore fra larghezza e altezza (vettore con `page_size` [1190,1000], s = 1,1876, e test unitario di `on_page` con NaN, zero, infinito e negativi); una `page_size` data che differisce dal file di più di mezzo punto per lato dà la nota `page_size_not_file` (nuovo `NoteCode`/`WarningCode` `PageSizeNotFile`); un numero di pagina oltre 2^53−1 è `bad_value` e malformato, con la regola in un posto solo (`ink::page_from_number`, usata dall'ancora letta, da serde e da `validate`; lo schema ha `maximum`); `ink_read` dà `width` e `height` per le ancore di pagina. Nei test di parità il rettangolo della pagina ha le proporzioni della pagina mostrata ({12,44, W/k, H/k}, k = 595/360), come `pageBox` della GUI.
- 2026-11-15 · LIC T19 · Differenza del client, fuori da T19: la penna (`strokeRecord`) scala con larghezza della pagina / larghezza del rettangolo, mentre la resa (`pageFit`) usa il fattore minore. Coincidono finché il rettangolo ha le proporzioni della pagina, come fa sempre `pageBox`; se un giorno il rettangolo può avere altre proporzioni, la penna va portata sul fattore minore del nucleo. Da guardare con T24 (l'inchiostro passa da `add_strokes`).
- 2026-11-15 · T24 · Q1 della revisione: `main.card.drop_files` nell'inventario passa ad `add_card` con `id` e poi `layout` a griglia, come `N6.card.drop_many` e come la decisione T23 su `main.edge.connect`; lo cambia l'orchestratore perché l'inventario è in «Non toccare». T24 toglie il suo skip e aggiunge la riga SETUP del gesto `drop-files`.
- 2026-11-15 · T24 · Q2: un frammento con un arco penzolante resta testo: `readCanvasClipboard` di N6 T68 lo segna come rotto prima di `insert`, e Fub non ne produce mai. Il caso limite del piano («insert lo rifiuta») vale per chi chiama il nucleo direttamente.
- 2026-11-15 · T24 · Accolte dalla revisione: una sola `move` per gesto; un file solo è `add_card` senza `layout` (stesso posto, come `N6.card.drop_vault`); le patch dell'ispettore restano a mano fino a T26 (`chrome/inspector.ts` non è nel Tocca); la regola dei lati resta in TypeScript per il filo partito da un lato, l'estremo riattaccato e la sola punta, perché la forma breve del nucleo non ha un `to` automatico; `bornSize` e `spreadLayout` restano esportati in `drop-layout.ts` come confronto per i test fino a T26. Non accolto: R8 oltre il tetto di 5; con T19 la gomma di pagina e cella passa a `erase_along` già in T24.
- 2026-11-15 · T24 · R8 ha scoperto che sulla pagina mostrata a metà la penna scriveva gli assottigliamenti senza scalarli (size 4, taper 2/8, mentre draw scrive 4/16: le penne danno l'assottigliamento in proporzione alla misura, `pen_brush`). `ink-record.ts` ora con k≠1 scala anche gli assottigliamenti di pf1; nib1 resta com'è. È una correzione del record, non della codifica dei punti di N4, che resta invariata.
- 2026-11-15 · T24 · Un gruppo oltre `MAX_MOVED` (1000) si trascina con una `move` sugli id espliciti senza `contents`; una passata di gomma oltre `MAX_ERASE_POINTS` o il lavoro si divide in pezzi consecutivi in una lista sola (un passo d'annulla). Resta per T26: l'anteprima della gomma «Solo il pezzo» ricalcola il taglio su tutto il cammino a ogni movimento (costo quadratico, già prima di T24: ~12 ms a movimento oltre 10 000 punti).

- 2026-11-15 · LIC T25 · «Incolla codice» di una lista con schede già presenti (il giro copia → assistente → incolla): la finestra offre «Aggiorna le schede» (proposta: aggiornamento al posto, archi e altre schede intatti, nessuna cancellazione) e «Aggiungi come copie» (id nuovi, riferimenti rimappati), un solo annulla; traduzione fuori dal nucleo se le operazioni bastano. Il testo degli appunti si legge una volta in TS e `canvas_check` perde `{text}` (ABI interno). · Perché: senza, il «Perché» del piano non funziona mai sulla stessa lavagna; aggiornare senza cancellare non perde dati.
- 2026-11-21 · K6 coder · Scelta dell'utente, con le sue parole: «gradirei che tu ti spostassi sull'editor SVG, però mantieni lo stesso workflow con i coder Haiku perché voglio vedere come si comportano»; prima, sullo stesso giro: «prova a far partire anche 5 agenti haiku max. Va bene opus medio per quei task» e sessioni lunghe permesse agli Haiku. Quindi in K6 i task grafici e d'interfaccia (T6–T10 e le righe delle famiglie copiate dal prototipo) li fanno coder Haiku a sforzo max, anche lunghi; motore, ricetta, contratti e disco restano a coder Opus medio. La regola generale «coder Haiku solo per task brevi» per questi task non vale. L'orchestratore rivede ogni consegna a campione prima dell'unione.
- 2026-11-21 · K6 T8 · Deciso dall'orchestratore (non dall'utente): la fila delle opzioni nella testata (il punto 4 di T8) passa a T11, il primo strumento del motore, con l'opzione a): il Completo passa i testi della famiglia all'editor quando la famiglia è pronta, e solo allora la fila si monta, con i controlli del kit al posto di quelli nativi di `costruisciFila`. La prova della colonna a 44×550 px passa a quando le caselle sono più di 6. Riga scritta dal coder di T8 su richiesta dell'orchestratore · fonte: orchestratore, giro finale di T8.
- 2026-11-21 · K6 coder · Scelta dell'utente, dopo tre lavori lunghi Haiku chiusi a metà (T7, T10, T8): «Va bene, procedi con questo workflow. Comunque voglio puntare il più possibile sugli agenti Haiku, perché comunque se sono abbastanza bravi per me possiamo sfruttarli bene, perché costano veramente poco.» Da qui: Haiku max è il coder di serie ovunque possa farcela; ogni lavoro va a giri di 2–4 punti con una fine che si verifica, lo stesso coder per i giri dello stesso lavoro, e l'orchestratore guarda le foto a ogni giro prima di mandarlo avanti. Opus medio resta per motore, contratti, disco e logica che può perdere dati. Più Haiku insieme quando i lavori non toccano gli stessi file. Per questo T9 si divide in T9a (≡ e Ctrl+/, Haiku), T9b (le regole dei tasti del Completo, Haiku) e T9c (`draw.keys`, Impostazioni › Scorciatoie e gli insiemi di tasti attraverso il kernel, Opus).
- 2026-11-22 · K6 T15 giro 3 · I livelli: rinomina e livello nuovo non cambiano il formato (il `<g fub:layer>` con id `l…` c'è già, scene-format §3), li impara `differenza.rs`; il colore del livello non è nel formato e resta spento (unsupported); `visible` e `locked` entrano nel lessico di fub-motori, solo additivi; scelto corrente e trascinamento al giro dopo, senza toccare `vendor/vectorcraft`. Motore e disco a un coder Opus, la scheda all'Haiku in parallelo · Perché: il formato pubblicato ha già nome, blocco e visibilità; estenderlo per il colore non vale la base, e la patch al motore vendorizzato aspetta il giro del trascinamento.
- 2026-11-22 · K6 T15 giro 3 · Deciso dall'orchestratore: la scheda Livelli del Completo non sostituisce l'albero nativo finché non lo eguaglia (filtro, trascinamento, miniature, oggetti dentro i livelli, tastiera). La prima versione (ramo `feat/k6-t15-livelli`, Haiku) era una lista piatta con due pulsanti e toglieva funzioni che oggi vanno: non entra. Il giro dopo (Opus) parte da quell'albero, con occhio, lucchetto, rinomina e livello nuovo dai comandi del motore, e riusa dal ramo Haiku solo le parti sane (nome da `fub:layer`, `document.inspect` nel banco, il gancio del cambio di scena).
- 2026-11-22 · K6 T12 giro 5 · Deciso dall'orchestratore: Elaborazione tracciati (le dieci `object.pathfinder.*` senza finestra, il menu e la sezione in Design) entra nella base invece che dopo, perché un editor SVG decente unisce, sottrae e interseca forme. Trapping, Opzioni e le maschere di ritaglio (T27) restano fuori.
- 2026-11-22 · K6 T11 · Deciso dall'orchestratore: «Tutta la grafica soprastante», «Altri livelli» (blocca e nascondi) e «Sposta sul livello corrente» restano «da fare» e fuori dalla base. Nel motore i livelli di Fub sono sottolivelli dell'unico livello radice (`promote_sublayers`), e questi comandi guardano solo i livelli radice e i loro figli diretti: con livelli veri rispondono 0. La via scelta per dopo è una famiglia di Fub che calcola «sopra» e «altri livelli» sui livelli di Fub, a un coder Opus, senza toccare `vendor/vectorcraft`. Riseleziona aspetta uno stato fra le richieste (contratto) · Perché: cambiare il motore vendorizzato costa la sincronia con upstream, e togliere le voci dal menu nasconderebbe un buco che la mappa già spiega.
- 2026-11-23 · K6 T14 librerie · Deciso dall'orchestratore: `swatch.library.add` copia i campioni di una libreria come campioni globali del documento, e i gruppi della libreria si appiattiscono in campioni senza gruppo, nell'ordine della libreria (opzione a del coder) · Perché: il formato scrive già campioni globali senza gruppo; i gruppi dei campioni non hanno un posto nella scena, e aggiungerlo vale un giro sul disco che la base non chiede.
- 2026-11-23 · K6 T15 stili · Deciso dall'orchestratore: gli stili grafici passano da un giro Opus sul ponte (importare le defs di stile all'apertura, scrivere defs e `fub:style` nella differenza, togliere `StileGrafico` dalla ricetta) prima di `graphicStyle.list/apply/breakLink`; il formato pubblicato (scene-format-styles §3–4) non cambia. Viene dopo il modello dei livelli · Perché: è scrittura su disco, e senza ponte `apply` lascerebbe un legame senza lo stile nel file.
- 2026-11-23 · K6 coder · Rinforzo dell'utente: «orchestrali bene questi haiku che visto che si fermano solitamente prima di finire i task hanno bisogno di fare pochi lavori per volta con un piano pregresso ben congegnato, sennò rischiano di perdersi molti scenari di utilizzo/dettagli importanti». Da qui ogni giro Haiku è un solo gruppo di 1–4 righe, con l'elenco degli scenari scritto dall'orchestratore (quelli comuni più quelli della riga), un giro di sola ricerca quando il formato è in dubbio, e nel rapporto la tabella scenario → test, controllata leggendo i test all'unione.
- 2026-11-23 · K6 T14 librerie · Deciso dall'orchestratore: la finestra delle librerie entra senza risposte nuove nel banco (opzione b del coder); la finestra con una libreria scelta si guarda nell'app vera, alla prova per l'utente. «Altra libreria…» resta «da fare» · Perché: il banco è comune a tutti i coder, e allargarlo per una foto vale meno di una prova sull'app vera.
- 2026-11-23 · K6 T14 Ricolora · Deciso dall'orchestratore: un oggetto legato a un campione globale si stacca dal campione quando lo si ricolora; il campione e gli altri oggetti restano com'erano (opzione a del coder, scritta in drawing-colors.md). Entra solo il commit di Ricolora: la guida colori parcheggiata riparte in un giro suo · Perché: cambiare il campione cambierebbe oggetti che l'utente non ha scelto.
- 2026-11-23 · K6 T15 · Deciso dall'orchestratore: i difetti delle ricette trovati dai giri Haiku (nascondi e blocca senza ricetta aggiornata, ricetta riscritta su un oggetto con maschera, sfumatura privata «@1», oggetto nascosto con id esplicito) vanno al giro Opus sulle ricette, prima del modello dei livelli. Nel modello dei livelli entra anche la carta: con il rect `fub-paper` figlio della radice il motore importa un solo livello (`import.rs` `layer_mode`), e «gli altri livelli» si contano sul livello corrente, non sulla scelta; Nascondi e Blocca altri restano «da fare» fino ad allora · Perché: sono scritture su disco e strutture di ogni disegno, non giri da Haiku.
- 2026-11-23 · K6 T14 temi · Deciso dall'orchestratore: i temi del colore si salvano nelle preferenze del motore (`draw.motore`, come gli altri preset senza codice loro), non nel disegno (opzione b del coder); salvare un tema non scrive il file. `addToSwatches` resta «da fare» finché il formato non ha i gruppi di colori.
- 2026-11-23 · K6 T15 nascondi e blocca altri · Deciso dall'orchestratore: Nascondi altri e Blocca altri restano «da fare» fino al modello dei livelli (opzione b del coder): con la carta il motore conta «gli altri» sul livello corrente, non sulla scelta.
- 2026-11-23 · K6 T13 Sposta leggermente · Deciso dall'orchestratore: Sposta leggermente su un oggetto nascosto scelto a mano lo sposta, come le altre trasformazioni con una scelta esplicita; fissato nei casi.
- 2026-11-23 · K6 T12 angoli · Deciso dall'orchestratore: il difetto visto con Imposta angoli era del banco di prova (metadata della ricetta prima della carta), non del comando; il banco Rust si allinea al client in un giro a parte.
- 2026-11-23 · K6 T12 tagli · Deciso dall'orchestratore: i tagli rifiutano un `rect` primitivo (`unsupported`), un taglio col rettangolo tutto fuori toglie l'oggetto come fa il motore, e una ricetta con due riempimenti si taglia in copie per riempimento; accettati e fissati nei casi, la forma della ricetta tagliata si rivede col modello dei livelli.
- 2026-11-23 · K6 T13 testo · Deciso dall'orchestratore: sul testo in area Ruota, Inclina e Rifletti si rifiutano con la frase prima del motore (il riquadro di `fub:wrap` resta dritto); Scala e Sposta lo riscrivono. Sul testo di punto e su tracciato il `transform` va sul `<text>`.
- 2026-11-23 · K6 T15 seleziona per carattere · Deciso dall'orchestratore: `select.font` e `select.globalEditOptions` sono «fatto» senza la finestra, che è lavoro del client; `select.globalEdit` resta «da fare» perché lo stato della modifica globale vive nella sessione del motore e si azzera a ogni ripristino: si ripensa col livello corrente.
- 2026-11-23 · K6 modello dei livelli · Deciso dall'orchestratore: sì alla proposta dell'Opus (punti 1–7): la carta esce dall'import quando gli altri figli della radice sono livelli di Fub e rientra con `after: fub-paper`; gli id dei livelli scendono di uno; Nascondi altri e Blocca altri usano i livelli di primo livello della scelta. Il livello corrente (punto 8) si decide dopo, su una proposta a parte.
- 2026-11-23 · K6 T13 · Deciso dall'orchestratore: lo strumento Shaper resta fuori dalla base; la Marionetta rifiuta un oggetto nascosto con la frase prima del motore; «Fai scorrere» su un tracciato chiuso scrive una matrice, come il motore.
- 2026-11-23 · K6 T12 gomma · Deciso dall'orchestratore: `addon.pathtools.erase` è «fatto» col gesto della gomma dei punti (casi in `motore/gomma-punti*.test.ts`); il segno del gesto ha per ora un colore fisso, difetto d'aspetto annotato e non bloccante.
- 2026-11-23 · K6 T12 Semplifica e Smussa · Deciso dall'orchestratore: le frasi italiane di Semplifica e Smussa entrano con il gancio `rifiuto_prima_dei_nodi` di `famiglie/mod.rs` (chiamato in `esegui` prima di `nodi_scelti`), così il rifiuto arriva con la sua frase anche quando nessun nodo è scelto; «Altre opzioni» resta «da fare».
- 2026-11-23 · K6 T13 testo in area · Deciso dall'orchestratore: la perdita del testo in area dentro un gruppo o un livello è ritratta (il markup della prova non era conforme; il test resta attivo). Difetto vero: Scala su un testo in area scala il `dy` delle righe (`differenza_righe.rs`) ma non il corpo, e con s = 0,5 l'importatore del motore non vede più la riga nuova, quindi alla riapertura il testo diventa di punto. Correzione all'Opus: Scala scala anche il corpo; `vendor/` non si tocca.
- 2026-11-23 · K6 T14 regola di riempimento · Deciso dall'orchestratore: il formato della scena non cambia ora per `fill-rule`; `path.setFillRule` resta «da fare». Un tracciato con `fill-rule` scritto da un altro programma resta al byte: i comandi che lo cambierebbero sono rifiutati (`unmapped`), gli altri non toccano la sua riga (`tests/regola_di_riempimento_straniera.rs`). Limite d'uso da dire all'utente alla prova.
- 2026-11-23 · K6 T15 voci dell'aspetto · Deciso dall'orchestratore: le tre voci dell'aspetto tornano indietro con un revert (opzione a del coder) e restano «da fare» (opzione b) finché non c'è il pannello Aspetto nel client e una lettura della pila nel motore; il pannello non è d'uso quotidiano, quindi non entra nella base.
- 2026-11-23 · K6 T14 campioni · Deciso dall'orchestratore: `swatch.sortByKind` è «fatto» come comando onesto che dà sempre un passo vuoto (l'ordine dei campioni non è nel formato); `swatch.setSpot`, `swatch.resetDefaults` e `swatch.spotOptions` restano «da fare» con la causa del formato.
- 2026-11-23 · K6 T14 librerie · Deciso dall'orchestratore: le letture `swatch.library.save` e `load` del motore sono pronte e provate (`librerie_colore.rs`), ma le righe restano «da fare» finché la finestra non c'è; lo schema dei dati (percorso o contenuto) non si sceglie ora. La libreria dell'utente vivrà in `.fub/plugins/fub.draw/librerie/` (D11).
- 2026-11-23 · K6 livello corrente · Deciso dall'orchestratore: il livello corrente vive nella sessione del documento nel client, per id del livello di Fub, e si rimette dopo una riapertura o una risincronizzazione; se il livello sparisce torna quello in cima. `object.arrange.sendToCurrentLayer` viene dopo, sullo stesso giro dell'Opus.
- 2026-11-23 · K6 T14 filtro colore · Deciso dall'orchestratore: `addon.color.filter` resta «da fare» finché non c'è la finestra degli effetti di T18 (`effect.dialog`); nessuna finestra provvisoria solo per questa riga.
- 2026-11-23 · K6 T11 modello della pagina · Deciso dall'orchestratore: `view.template` tocca il formato su disco (un livello modello va scritto e riaperto), quindi va all'Opus dopo i gruppi di colori; nessun livello modello solo nella sessione del client.
- 2026-11-23 · K6 T11 widget d'angolo · Deciso dall'orchestratore: `view.cornerWidget` resta «da fare» finché il motore non dà una lettura del raggio per vertice; il trascinamento usa poi `cornerSet`. Una preferenza senza il widget non conta come fatta.
- 2026-11-23 · K6 T11 ruota sulla selezione · Deciso dall'orchestratore: `view.rotateToSelection` aspetta un giro del motore che legga la rotazione condivisa della selezione; Ruota vista (`view.rotate`) è fatta da sola.
- 2026-11-23 · K6 voci senza posto nel menu · Deciso dall'orchestratore: i comandi che non hanno ancora un posto nei menu del Completo si raggiungono dalla ricerca (Ctrl+/); per la base basta questo, i menu si riprogettano con la grafica nuova.
- 2026-11-23 · K6 doppio clic · Deciso dall'orchestratore: `lancia` del Completo ignora una voce uguale (stesso id, stessa chiamata, stessa selezione) mentre la prima è ancora in volo, così un doppio clic manda un solo comando e lascia un solo passo di Annulla.
- 2026-11-23 · K6 T11 modo di disegno · Deciso dall'orchestratore: nessuna fonte nuova di voci e vendor intatto; `view.drawMode` è una sola voce del menu Visualizza del client che offre Normale, Dietro e Dentro, con le parole nelle stringhe del client. La riga è «fatto» solo se i tre modi funzionano; un modo che il motore non sa fare resta spento con il perché.
- 2026-11-23 · K6 T12 Unisci (gesto) · Deciso dall'orchestratore: `path.joinScrub` chiede una selezione di tracciati, come Smussa (senza selezione è spento con `no_selection`); come nel motore lega solo le estremità e non taglia i pezzi sporgenti.
- 2026-11-23 · K6 prove · Deciso dall'orchestratore: un `apriFinestra` finto nei test deve consumare la promessa `pronto`, perché col motore assente si rifiuta; la prova completa ora cerca anche «Unhandled Rejection» ed «Errors» nell'uscita di vitest.
- 2026-11-23 · K6 T11 modo di disegno (seconda scelta) · Deciso dall'orchestratore, supera la voce precedente sul modo di disegno: `view.drawMode` è «fatto» con Normale e Dietro; Dentro resta spenta con la sua frase, perché il motore crea un gruppo di ritaglio che la differenza del file rifiuta (`unsupported`, test `tests/modo_di_disegno.rs`). Il segno nel menu viene dal valore accettato dal motore; la scelta vive in `completo/modo-disegno.ts`.
- 2026-11-23 · K6 T14 gruppi di colori · Deciso dall'orchestratore: sì alla proposta dell'Opus. Il gruppo è l'attributo `fub:group` sui campioni (`campioni.rs`), senza versione né migrazione; un gruppo vuoto si rifiuta con la frase (1a); `swatch.resetDefaults` entra (2a) a tre condizioni: gli oggetti tengono il colore, le perdite sono dichiarate in `losses`, i nomi italiani si fanno come le altre parole del motore. La finestra `ui.newColorGroup` resta «da fare» per un giro dopo.
- 2026-11-23 · K6 T11 aggancio al pixel · Deciso dall'orchestratore: il pixel viaggia come passo 1 nello stesso campo di aggancio del gesto e la griglia vince, come nel motore; nel Semplice l'aggancio al pixel non agisce (il valore resta salvato). Le guide intelligenti restano come sono (scelta a del coder): nessun contratto cambia. Da dire nella prova dell'utente: con la griglia accesa la voce è spuntata ma non fa nulla; le frecce vanno di 1 px, con Maiusc di 5.
- 2026-11-23 · K6 T11 zoom sulla selezione · Deciso dall'orchestratore: la voce passa per `chrome/status.ts` (`ctx.comandoVista`), la stessa strada degli altri zoom del Completo; la prova in due pezzi (spia sulla strada e calcolo della vista) basta, e la riga sta in T11/vista.
- 2026-11-23 · K6 T12 Pennello tondo · Deciso dall'orchestratore: lo strumento `blobBrush` si sceglie dalla colonna «Matita», con Maiusc+B e dalla ricerca; dei 25 strumenti del motore con un tasto solo Maiusc+B arriva al Completo (scelta a del coder): gli altri tasti restano spenti finché non sono approvati. Le due voci della ricerca per lo stesso strumento (`path.blob` e `blobBrush`) restano per ora. La riga dello strumento ha il suo caso in `tests/famiglie/pennelli.json`.
- 2026-11-23 · K6 T14 Selettore colore · Deciso dall'orchestratore: «Selettore colore…» sta in Modifica › Colori e nella ricerca (scelta a del coder); parte dall'ultimo colore visto dalla sezione Colore, perché il motore non ha una lettura dei colori della selezione; senza selezione la voce è spenta come il pozzo.
- 2026-11-23 · K6 T12 Aggiungi punti e Dividi in griglia · Deciso dall'orchestratore: si segue il motore. Aggiungi punti chiede solo quanti punti (il motore non ha una distanza) e rifiuta forme e testi con la frase; Dividi in griglia fa una sola griglia sul riquadro di tutti i tracciati scelti (scelta a del coder) e non chiede le guide, che il formato non scrive.
- 2026-11-23 · K6 prove · Deciso dall'orchestratore: la prova di `carica.test.ts` che importa tutte le famiglie ha 30 s invece dei 5 di serie: da sola è sotto il secondo, ma cadeva a ogni prova completa con la macchina carica.
- 2026-11-23 · K6 T12 Pulisci · Deciso dall'orchestratore: la finestra offre le caselle come le offre il motore (scelta a del coder) e agisce su tutto il disegno; due caselle non hanno effetto sui file aperti da Fub, limite da dire all'utente alla prova.
- 2026-11-23 · K6 T14 Nuovo gruppo colori · Deciso dall'orchestratore: la finestra è il dialogo del kit, dalle risorse dell'ispettore e dalla ricerca; il gruppo vuoto lo ferma la finestra prima del motore. Un nome già usato diventa «Nome 2» senza dirlo: difetto annotato, non bloccante.
- 2026-11-23 · K6 argomenti rifiutati · Deciso dall'orchestratore: un `bad_args` a un gesto o a un comando non spegne la sessione del motore; la risposta è `{ kind: "argomenti", message }` e la frase arriva all'utente. Restano un guasto il `bad_args` di un `sync` o della chiusura di un tracciato aperto e `permission_denied`. Alcune frasi del motore sono ancora in inglese o cominciano con un id: limite annotato.
- 2026-11-23 · K6 build · Deciso dall'orchestratore: la build del client era sopra la soglia dei chunk (`search` 524 KB, nessuna CI girava perché le PR del disegno e dell'editor 3 sono in conflitto con main). Le parole del motore vanno nel chunk `settings-panel` e un chunk `shell-shared` raccoglie ciò che la shell divide con le Impostazioni; `search` torna a 493 KB come nell'editor 3. La prova completa dell'orchestratore aggiunge `npm run build`.
- 2026-11-23 · K6 avvio dell'app · Deciso dall'orchestratore: la build del 23/11 era verde ma l'app vera diceva «Fub non è partito»: le Impostazioni leggevano al caricamento tre foglie rimaste in `search`, che importa le Impostazioni (ciclo fra chunk). Le foglie vanno in `shell-shared` e la build si ferma a ogni ciclo statico fra chunk fuori dai quattro che c'erano già nell'editor 3 (`build/chunk-cycles.mjs`). Prima di dare l'app all'utente si prova l'avvio vero, non solo la build.
- 2026-11-23 · K6 tasti degli strumenti · Deciso dall'orchestratore, su richiesta dell'utente («il funzionamento pratico … identico a quello di Artcraft»): nel Completo ogni strumento del motore pronto prende la sua lettera del catalogo di VectorCraft (V, A, P, M, L, R, O, T, H, Maiusc+B…), anche sopra lo strumento di Fub con la stessa lettera; uno non pronto la lascia a Fub (E resta la gomma). I tasti con Ctrl/Alt e Maiusc+H/Maiusc+V con una selezione restano di Fub (D1). Il Completo si apre sulla Selezione del motore e ci torna dopo Esc e dal testo; nelle caselle gli strumenti del motore vengono prima di quelli di Fub.
- 2026-11-23 · K6 niente del vecchio editor nel Completo · Deciso dall'orchestratore, su richiesta dell'utente («non devi assolutamente lasciare niente del vecchio editor di FUB … tutto ciò che non è uguale ad Artcraft nel funzionamento»): supera in parte la voce sopra. Col motore presente (indice arrivato) la colonna ha solo gli strumenti del motore pronti; le lettere senza uno strumento del motore pronto non scelgono più uno strumento di Fub (E non fa niente), e Maiusc+H/Maiusc+V non capovolgono; il Completo parte sempre dalla Selezione del motore. Senza motore restano i tasti e gli strumenti di Fub, perché si possa disegnare. Prossimi passi: i tasti con Ctrl/Alt del motore sopra quelli dell'editor, i tasti di un solo carattere (X, D, /…), le frecce e Canc come VectorCraft.
- 2026-11-23 · K6 tasti con Ctrl di VectorCraft · Deciso dall'orchestratore, stessa richiesta dell'utente: col motore presente i comandi del motore vincono su tutti i tasti dell'editor e della shell tranne quelli della finestra (`TASTI_DELLA_FINESTRA`: salva, chiudi, schede, tavolozza, apri, nuova nota, impostazioni, zone). L'editor tiene come VectorCraft annulla/ripeti (cronologia del disegno, da cui passano anche i comandi del motore), gli appunti (gli eventi del browser vanno già agli appunti del Completo) e i tasti della vista di VectorCraft (Ctrl+Y, Ctrl+', Ctrl+0, Ctrl+1, Ctrl+=/-, Ctrl+Maiusc+/). Perdono il tasto nel disegno: Ctrl+1…8 delle schede, Ctrl+F cerca, Ctrl+Maiusc+O apri cassaforte, perché in VectorCraft sono blocca, nascondi, incolla davanti, crea contorni. Sostituisce il punto «i tasti con Ctrl/Alt restano di Fub (D1)» per il Completo col motore.
- 2026-11-23 · K6 tasti nudi di VectorCraft · Deciso dall'orchestratore, stessa richiesta: col motore le frecce fanno `object.nudge` del motore (Maiusc grande, Alt copia, come `nudge_and_clear`), Canc e Backspace `edit.clear`, i comandi con un tasto di un carattere dell'indice (D, X, Maiusc+X, /, `,`, `.`, Maiusc+D) partono dal montaggio; Esc e Invio vanno prima allo strumento. I tasti nudi solo di Fub (Tab fra gli oggetti, Pag, Home/Fine, Spazio, F2, ?, cifre, Maiusc+1/2, [ ], # %) non valgono. Tab per i pannelli e lo Spazio tenuto per la Mano di VectorCraft restano da fare. I tasti del motore partono solo col Completo acceso (`attivo`), non nel Semplice con il Completo caricato.
- 2026-11-23 · K6 Tab e Spazio di VectorCraft · Deciso dall'orchestratore: dal foglio Tab fa `window.dock` (barra, colonna, pannelli; rimostra ciò che ha nascosto) e Maiusc+Tab `window.panels`; nello Scrittoio i pannelli sono l'ispettore, mostrato e nascosto con `shell.inspector.toggle`. Solo dal foglio, perché fuori Tab serve a muovere il fuoco fra i comandi (accessibilità), dove VectorCraft non ha comandi da raggiungere. Lo Spazio tenuto era già la Mano; ora lo prende il Testo mentre scrive.
- 2026-11-23 · K6 barra in alto di VectorCraft · Deciso dall'orchestratore: col motore presente la riga delle opzioni ha solo la fila dello strumento del motore scelto (le sue opzioni, come la parte «Tool Options» della barra di controllo di VectorCraft); i gruppi di Fub (colore, spessori, modifica, livelli, vista) escono, perché in VectorCraft colore, livelli e zoom stanno nei pannelli, nel menu e nella banda. Gli altri gruppi della barra di controllo di VectorCraft (riempimento e contorno, opacità, allinea, X/Y/L/A, opzioni di punti e tavola) non ci sono ancora: vanno aggiunti uno alla volta dai comandi del motore. Restano menu ≡, Annulla, Ripeti ed Esporta, che stanno fuori dalla riga.

- 2026-11-23 · K6 punti delle forme e Trasformazione libera. Con uno strumento
  del motore un `<rect>`, `<circle>` o `<ellipse>` scelto mostra contorno e punti
  come in VectorCraft, che all'import li legge come tracciati (usvg): gli angoli
  del rettangolo, otto con gli angoli tondi, e i quattro punti dell'ellisse.
  La Trasformazione libera (`E`) è nella colonna: scala, sposta e deforma un
  tracciato; deformare con Ctrl un `<rect>` è rifiutato finché la differenza non
  sa cambiarlo in `<path>` con lo stesso id. La sua fila (modo e Vincola) manca.
- 2026-11-23 · K6 le forme diventano tracciati · Deciso dall'orchestratore, su
  richiesta dell'utente («la stessa tecnica che viene usata da Vectorcraft per
  disegnare i tracciati delle figure»): come in VectorCraft rettangoli, ellissi,
  cerchi e poligoni si comportano da tracciati per tutti gli strumenti. Nel file
  cambia solo l'oggetto deformato: la differenza manda un `set` con `tag: "path"`,
  che lo riscrive `<path>` al suo posto con id, attributi e figli; l'inversa col
  `tag` di prima lo rimette com'era, byte per byte. Una forma solo spostata,
  scalata o ruotata resta quella che era, con una `transform`. Le linee restano
  rifiutate (un tracciato aperto senza riempimento le cambierebbe nel Semplice);
  un documento con `<style>` o una freccia (`marker-*`) rifiuta il cambio, perché
  il tracciato sarebbe estraneo. Contratto: `docs/reference/scene-operations.md`
  §2, vettore 94. Supera «deformare con Ctrl un `<rect>` è rifiutato» sopra.
- 2026-11-23 · K6 guide sensibili e agganci di Visualizza · Deciso
  dall'orchestratore: il motore aveva già guide sensibili, aggancio al punto e
  ai glifi, ma il gesto non gli diceva se erano accesi. `DrawingSnap` prende
  `guides`, `points` e `glyphs`, facoltativi (assenti = i valori di serie di
  VectorCraft: accese, acceso, spento), così i gesti e i vettori di prima non
  cambiano. Il client li tiene nella griglia ricordata (`smartGuidesOff`,
  `snapPointOff`, `snapGlyph`, scritti solo se diversi da quelli di serie) e
  le tre voci sono in ≡ › Visualizza.
- 2026-11-25 · K6 le letture dei pannelli non chiudono il testo · Deciso da
  solo, per la CI della #313. Il banco a 800 px mostrava il difetto: la
  sezione Trasforma chiedeva `prefs.get` poco prima del clic del Testo, la
  richiesta arrivava alla sessione dopo, e la sessione chiudeva il testo
  appena aperto (ogni comando chiude il tracciato aperto). Ora `chiama`
  (le sole letture dei pannelli) passa `{ lettura: true }` e la sessione la fa
  aspettare finché il tracciato aperto non si chiude; un comando chiesto da
  una persona lo chiude ancora prima di partire, come vuole il motore
  (`prefs.get` e `col_motore` annullano un gesto a metà).

- **2026-12-14, WordCraft 0.21.0 invece della 0.19.1 (T4).** Il manutentore ha
  chiesto di guardare le versioni più recenti. La #689 porta la 0.19.1 come da
  piano; il ramo `feat/wordcraft-0-21` la porta alla 0.21.0, con craft-libs e
  craft-i18n alle revisioni che la 0.21 fissa. Le patch della copia restano le
  stesse più una (`0008`, `craft-testkit` senza `geom` e `font-coverage`);
  `jpeg-encoder` resta 0.6 per non avere una libreria doppia.
- **2026-12-14, i dati delle lingue (T4).** Il manutentore ha scelto una copia di
  craft-i18n sotto `Fubeo` e ha approvato la licenza SCOWL: l'inglese torna a
  distinguere americano, britannico, canadese e australiano.
- **2026-12-14, T7 senza la feature `native`.** Il piano voleva le parti che
  il modulo del browser non porta (stampa e PDF, immagini delle pagine,
  scorciatoie personalizzate, icone, archivio dei pacchetti di lingua) dietro
  una feature `native` del motore. Non si può: Cargo risolve anche le
  dipendenze opzionali, quindi `wordcraft-render`, `wordcraft-pdf`,
  `craft-keymap`, `wordcraft-font-store` e il catalogo dei caratteri
  andrebbero copiati comunque, ed è proprio il codice che la copia non porta.
  Le patch del motore li tolgono: i loro comandi rispondono `Disabled`
  (`customizeKeyboard`, `printPdf`, `strictReport`, `exportPng`,
  `insert.icon`) e i test che li provavano escono con loro. Il tempo arriva da
  Fub con `set_host_clock` (impaginazione, date inserite, date delle
  revisioni ODT); `getrandom` e `js-sys` escono da `odf` e `offcrypto` in
  wasm32: un salvataggio con password nel modulo del browser dice che non si
  può, come vuole il piano (nel client non si cifra).
- **2026-12-14, `zip` tiene `getrandom` 0.4 in wasm32 (T7).** Il piano voleva
  `zip` senza `getrandom` togliendo le feature che lo chiedono. In `zip` 9.1
  però `getrandom` 0.4 con `wasm_js` è una dipendenza fissa per wasm32, non
  legata a una feature; serve soltanto alla cifratura AES (spenta) e
  all'estrazione su disco (`read/stream.rs`), che il motore non chiama. Resta
  nell'albero, e la garanzia passa al test di T13 che vuole vuota la sezione
  degli import del `.wasm` costruito: il codice mai chiamato non arriva al
  modulo. Correggere `zip` stesso vorrebbe una copia di un crate di crates.io,
  una scelta di catena di fornitura che spetta al manutentore.
- **2026-12-14, T10: un'estensione generica invece dei campi di Fub.** Il piano
  voleva in `Freeform` due campi fatti per Fub (`brush`, `samples`). Al loro
  posto una forma tiene ogni `a:ext` di `wps:spPr/a:extLst` che il motore non
  legge, com'era (`ShapeExtra::extensions`: URI e markup autonomo; al più 16 e
  1 MiB per forma, dentro il budget delle estensioni del file), e il codec la
  riscrive; Fub ci mette `fub:brush` e `fub:ink` e li legge dal proprio strato.
  Perché: meno codice nostro dentro la copia e nessun concetto di Fub nel
  modello, quindi aggiornare WordCraft costa meno; la modifica serve a
  chiunque e si può proporre all'upstream (scelta del manutentore); tiene anche
  i dati di altri programmi. Resta una riga di Fub nella copia: lo spazio dei
  nomi `fub` fra quelli che il lettore sa nominare, perché il parser perde l'URI
  degli spazi sconosciuti e un'estensione così non si riscriverebbe intera.
  Chiesto dal manutentore il 14/12 («generalizzare il più possibile»).
- **2026-12-14, T10: la parte B non entra nella copia.** L'aggancio InkML non
  serve: il motore tiene già l'InkML di Word com'era
  (`InlineObject::Graphic { kind: Ink, source: Embedded }`) e Fub lo legge già
  con `fub_ink::inkml::from_inkml` (`fub-format-rich/src/projection.rs`); per
  modificarlo lo strato di Fub (T13) lo trasforma in una forma libera con
  l'estensione di Fub quando lo si tocca. Il PNG di ripiego di un SVG lo
  calcola chi inserisce la figura (T16, l'host con resvg) prima di passarla al
  motore, che lo scrive come ogni altro PNG. T13 e T16 si leggono con questa
  riga al posto dei due agganci di `ReadOptions`.
- **2026-12-15, T13: i comandi del ponte sono un elenco chiuso, i parametri
  restano del motore.** `fub-docx-wasm/src/commands.rs` elenca gli id che il
  worker può mandare (circa 290, in ordine, un test verifica che il motore li
  abbia tutti); i parametri passano com'è, perché il motore li controlla già e
  risponde `params`. Fuori dall'elenco salvare, stampare, leggere ad alta voce
  e tutto ciò che tocca il disco o la rete: lo fa l'host.
- **2026-12-15, T13: niente seme dei numeri casuali.** Il piano voleva un
  `seed` fra le opzioni d'apertura: il motore 0.21 non ne ha una API, e usa
  numeri casuali solo per i salvataggi cifrati (`odf`, `offcrypto`), che nel
  client non ci sono (patch `0010` di craft-libs). Le opzioni sono l'ora, il
  fuso, la lingua, l'autore e le iniziali.
- **2026-12-15, T13: pagine sporche per confronto.** Il motore non dice quali
  pagine cambia un comando: il ponte tiene le liste delle ultime 4 pagine date
  e, se l'impaginazione è cambiata (`Arc::ptr_eq`), le rifà e manda quelle
  diverse. Le altre la finestra le chiede quando le mostra.
- **2026-12-15, T13: la lista di disegno mantiene le trasformazioni.** La sonda
  appiattiva i gruppi ruotati, ritagliati e girati; il ponte li manda come
  gruppi con la matrice di Canvas2D (`t`) o il ritaglio (`x`). Forme,
  tracciati, segni di formattazione e WordArt si contano in `skip` finché il
  disegno a tasselli (T14) non li sa dipingere.
- **2026-12-17, T13: il plugin Vite, il `globalSetup` di Vitest e
  `engine/virtual.d.ts` passano a T17.** Senza chi carica il modulo, ogni
  `vite build` e ogni giro di Vitest compilerebbero il motore intero in
  WebAssembly (minuti, con LTO) per niente. Che il modulo si faccia e non
  importi niente lo prova già `check-docx-wasm.mjs`, nella CI e nello scope
  `docxwasm` di `check.sh --rapido`; T17, il primo che lo carica, aggiunge il
  plugin sullo stampo di `canvas-wasm.mjs` e i tipi del modulo virtuale.
- **2026-12-17, T13: gli import si leggono da Node, non da un test nativo.**
  Un test di cargo che compila il `.wasm` lancerebbe cargo dentro cargo (lo
  stesso lucchetto della cartella); `check-docx-wasm.mjs` compila il modulo
  come il client, lo istanzia con un oggetto d'import vuoto e fallisce su ogni
  import.
- **2026-12-17, T13: il tempo d'istanziazione si stampa, non è un tetto.** Su
  un runner condiviso un tempo di pochi millisecondi cambia da una corsa
  all'altra e darebbe rossi a caso; il tetto vero è il peso brotli. Il tempo
  di apertura conta nel banco del worker (T17), dove il modulo si carica
  davvero.
- **2026-12-17, T13: l'andata e ritorno del ponte non è byte per byte.** Il
  motore riscrive quasi ogni parte XML anche se il comando tocca solo il
  corpo; le parti non toccate le tiene uguali l'innesto dell'host (ADR 0255,
  punto 2), che si prova con T14. La prova del ponte vuole il cambio dopo la
  riapertura e nessuna parte persa, e stampa le parti diverse.
- **2026-12-17, T13: `Docs::package`, non `serialize`.** La guardia di
  `fub-abi` (`serialize_non_riscrive.rs`) conta ogni `.serialize` del codice
  di produzione: il ponte non è il `serialize` lossy del modello, quindi il
  metodo ha un nome suo invece di una riga nuova nell'allowlist. La funzione
  C resta `fub_serialize`, come nel piano.
- **2026-12-17, T14: le storie si sostituiscono intere e gli id non si
  rinumerano.** Una storia cambiata (intestazione, piè di pagina, note,
  commenti con le parti accanto, stili) entra intera coi byte del codec, con
  le sue relazioni rifatte; i numeri di note e commenti seguono l'identità e i
  separatori prendono quelli del file. Non si rinumera il documento voluto
  contro la base, perché il markup tenuto da WordCraft (`kept`) lega le
  impronte delle storie all'id della parte: dove la rilettura numera le
  storie diversamente dal file, i controlli rifiutano l'innesto e si ripiega
  sulla scrittura intera o sul blocco, come prima di T14.
- **2026-12-17, T14 senza resvg.** Il piano voleva che l'host disegnasse il
  PNG di ripiego degli SVG al salvataggio, attraverso l'aggancio di T10; per
  il Registro del 14/12 quell'aggancio non c'è e il PNG lo fa chi inserisce
  l'immagine (T16). Qui il test prova che il pacchetto porta l'SVG e il suo
  PNG com'erano; resvg non entra in `fub-format-rich` (eviterebbe anche di
  copiare due volte i caratteri incorporati, che stanno in `fub-features`).
  L'SVG ostile e il tetto di tempo passano con il rasterizzatore a T16.
- **2026-12-17, T14: i test delle storie in un file nuovo.** Il piano li
  voleva in `tests/graft.rs`, che ha già 1166 righe: stanno in
  `tests/innesto_storie.rs`, un modulo del binario `tutti` come
  `preservation.rs`, col costruttore del file in `tests/common/storie.rs`; la
  ricaduta e il blocco in `tests/preservation.rs` come voleva il piano.
- **2026-12-17, T14: cosa l'innesto non conta come modifica.** Il pacchetto
  riletto non è mai il file: per innestare solo ciò che è cambiato,
  `preservation.rs` e `save_package` non contano l'id durevole che lo
  scrittore inventa per i commenti che il file non numerava; riconoscono
  intestazioni e piè della sezione dal loro posto fra quelli del loro genere,
  perché una nota tolta sposta i numeri delle parti; lasciano a una nota il
  solo cambio della sua parte, senza toccare il paragrafo che la nomina (le
  caselle di testo sì, perché si scrivono dentro il blocco); lasciano andare e
  venire le relazioni verso una parte toccata; attribuiscono una parte copiata
  persa alla regione che la nomina invece di bloccare tutto. Nel corpus un
  commento nuovo su `oggetti.docx` ora si salva (era rifiutato).
- **2026-12-17, T16: la lettura dei byte porta la `base`, non la chiave.**
  `read_document_package { id, vault?, base }` invece di `{ id, vault?, open }`:
  la chiave la tiene già `read_document` con `prefer: "package"`, e la `base`
  impedisce di dare al worker i byte di un'altra revisione sotto i metadati di
  prima (file cambiato fra le due letture → `conflict`, e il client rilegge
  fino a tre volte). Per questo `DocumentPackagePort.readPackage` dà anche la
  `revision`, la base della scrittura dopo.
- **2026-12-17, T16: un `.odt` nel pacchetto è in sola lettura (`import`).**
  Il piano voleva il codec ODT di Fub per riscriverlo. Il pacchetto è un
  `.docx` convertito da WordCraft, e i suoi blocchi non corrispondono uno a uno
  alla proiezione ODT di Fub: innestarlo così perderebbe dati. Finché non c'è
  quella corrispondenza (compito da aggiungere prima di T33, che toglie la
  proiezione), un `.odt` si apre nel nuovo editor in sola lettura e si salva
  con nome come `.docx`; l'editor di oggi continua a scriverlo.
- **2026-12-17, T16: forme e posti.** Gli errori dei due comandi sono una
  forma senza involucro (`PackageFailure`: `DocumentPackageError` o
  `PluginError`, distinti da `current`). `DocumentPackageFailure` passa da
  `fake-document-package.ts` a `contract-documents.ts`, perché la lancia anche
  la porta vera; i comandi lato client stanno in
  `host/document-package-transport.ts`, con la `invoke` iniettata da
  `host/ipc.ts`, così si provano senza Tauri. L'elenco ammesso di `lean_ipc`
  va in `tests/lean_ipc/elenco.rs`, il posto del modulo figlio in Rust (il
  test è un modulo di `tutti`), non in `tests/lean_ipc_elenco/mod.rs`. Nel
  finto lo spread del pacchetto va in testa all'`api`, così la `saveDraft` di
  testo del finto resta quella fino alle bozze (T18).
- **2026-12-17, T16: le prove dei comandi.** `fub-app` non ha un runtime
  Tauri finto: i corpi dei comandi sono sottili, e le prove di giro
  (lettura, scrittura, conflitto, `.odt`, `.rtf` salvato con nome, cartella in
  sola lettura, chiave) passano per l'host vero in
  `crates/fub-host/tests/rich_packages.rs`; in `fub-app` restano le prove
  della testata e della revisione, l'elenco ammesso e i permessi.
- **2026-12-17, T17: il plugin del motore e le prove col modulo vero.** Il
  plugin che T13 lasciava a T17 è `apps/client/build/docx-wasm.mjs`, sopra un
  passo comune con la lavagna (`build/rust-wasm.mjs`, che `canvas-wasm.mjs`
  ora usa). Compila solo quando qualcuno importa `virtual:fub-docx-wasm`
  (WordCraft a freddo sono minuti): lo importa solo il worker, e nella build
  sta in `worker.plugins`. `virtual.d.ts` lo scrive T17, perché T13 non l'ha
  fatto. Le prove col modulo vero stanno in `worker-core.motore.test.ts` e
  girano solo con `FUB_DOCX_WASM=1`, nella CI nel job degli invarianti dopo
  `check-docx-wasm.mjs` (che ora compila con la stessa funzione del plugin, e
  lascia il modulo pronto): nel job del client il motore andrebbe compilato
  una seconda volta. `worker-core.test.ts` prova le stesse regole con un ponte
  finto, e gira sempre.
- **2026-12-17, T17: il protocollo segue il ponte.** Il seme di `open` non
  c'è: il ponte non lo prende (ora, fuso, lingua, autore, iniziali). Il
  riquadro di `cmd` non c'è: il ponte non lo conosce, e la selezione che il
  riquadro manda basta. Il numero di sequenza del piano è la revisione del
  documento che il ponte dà con ogni comando: `display` la riporta, e una
  pagina più vecchia dell'ultimo comando non si dipinge. Gli id dei documenti
  sono del client: un worker nuovo ricomincia a contare i suoi handle, e una
  chiamata per un documento del worker caduto risponde `trap` invece di finire
  su un altro documento. Un'eccezione del modulo durante una chiamata è
  `trap` per sempre per quell'istanza: con `panic=abort` lo stato del motore
  non è più affidabile.
- **2026-12-17, T19: due rami.** Il pittore (`paint/`) non dipende dal
  protocollo del worker, il mediatore dei caratteri sì (`broker.ts` chiede
  le facce al worker e rifà l'impaginazione): il pittore va da solo, i
  caratteri in un secondo ramo sopra T17. Il pittore riceve da chi lo monta
  (T21) il nome di una faccia, lo stato di un'immagine e le scritte: non
  conosce il worker né l'i18n.
- **2026-12-17, T19: il testo dei gruppi nel ponte.** WordCraft dà a ogni
  lettera di un gruppo lo stesso intervallo di testo: il ponte scriveva il
  testo del gruppo a ogni lettera, e il pittore avrebbe dipinto due volte una
  legatura («fi») e l'accento a parte di una lettera. Il ponte ora scrive il
  testo alla prima lettera del gruppo e vuoto alle altre; una lettera senza
  intervallo si conta in `skip`.
- **2026-12-17, T19: la penna dell'inchiostro.** La lista dà i punti, la
  larghezza, il colore e l'opacità del tratto, non la penna: un tratto pieno
  si ridisegna col Pennarello (larghezza costante), uno velato con
  l'Evidenziatore, che si fonde con la carta come nelle altre superfici.
- **2026-12-17, T19: grassetto e corsivo finti come il motore.** Il ripasso
  del grassetto è 0,03 della misura (`wordart.rs`, `embolden`), il corsivo
  un'inclinazione di 0,21: la faccia si chiede col peso e lo stile che il
  motore ha usato davvero (`w`, `i` della voce), così un grassetto finto non
  diventa anche un grassetto del browser.
- **2026-12-17, T19: la memoria delle tele.** 64 MiB come nel piano, ma
  almeno due schermi pieni alla densità della finestra: su uno schermo 6K i
  tasselli visibili passano i 64 MiB, e la cache lascerebbe tasselli appena
  dipinti.
- **2026-12-17, T19: da dove vengono i byte delle immagini.** Il pittore li
  chiede a una funzione che gli dà chi lo monta (T21): dal pacchetto letto
  dall'host o dal worker. La resa di TIFF, EMF e WMF arriva con T22; fino ad
  allora quelle immagini sono la cornice «Immagine non mostrata».
- **2026-12-17, T19: le lettere senza testo.** Il motore dà senza intervalli
  il numero o il punto di un elenco, il trattino a fine riga e i riempitivi
  delle tabulazioni: senza testo la finestra non li scriverebbe. Il ponte
  cerca il carattere di ogni lettera nella faccia, prima fra quelli del testo
  del gruppo, poi fra i riempitivi e il `#` delle cancellazioni; nella prima
  pagina del corpus `skip` scende da 2 a 0 (i due punti dell'elenco).
- **2026-12-17, T19: ogni tassello dipinge solo ciò che lo tocca.** Il
  prototipo ha una tela per pagina; con i tasselli ognuno rifarebbe la pagina
  intera (dodici volte a densità 2). Il pittore calcola il rettangolo di ogni
  voce (ricordato per l'oggetto della lista) e salta quelle fuori. Riempire
  insieme i tratti dello stesso colore con un tracciato solo è stato provato
  e misurato più lento in Chromium (2000 tratti: 33 ms contro 18 su una tela,
  49 contro 21 a tasselli): ogni tratto resta un riempimento suo.
- **2026-12-17, T19: le immagini senza angoli tondi.** Il prototipo ritaglia
  la sua immagine finta con un angolo di 1,5 punti; un'immagine vera del file
  si dipinge com'è, come in Word.
- **2026-12-17, T19: le facce per numero, i byte dal ponte.** Il piano voleva
  che il mediatore mandasse alla finestra i byte che manda al motore. Così
  però la finestra non avrebbe le facce che il motore ha già (quelle dentro
  il documento, che carica da solo all'apertura, e Source Sans 3 del modulo),
  e per un nome di famiglia non saprebbe quale file ha scelto il motore. Ogni
  voce di lettere porta allora il numero della sua faccia (`fi`); la finestra
  ne chiede i byte una volta (`fub_face`) e ne fa un `FontFace`: sono per
  costruzione quelli con cui il motore ha misurato. Il passo «prima i
  caratteri del documento» lo fa il motore stesso. Una faccia dentro una
  raccolta `.ttc` esce dal ponte come carattere a sé, perché `FontFace` non
  sa scegliere l'indice; di un carattere variabile la finestra muove solo
  l'asse del peso (`FontFace` non ne riceve altri). Il nome del `FontFace`
  viene dall'impronta SHA-256 dei byte, così lo stesso file sotto due numeri
  resta uno.
- **2026-12-17, T19: una chiamata `relayout`.** «Una sola nuova
  impaginazione» dopo `addFont` non esisteva nel ponte: `fub_relayout` rifà
  l'impaginazione e alza la revisione, così le pagine vecchie non passano per
  nuove.
- **2026-12-17, T19: i sostituti sono una lista.** Il motore dice per ogni
  carattere che manca tutte le famiglie con cui lo mostra (il sostituto e
  quelle di ripiego); il worker si aspettava un solo nome e col modulo vero
  avrebbe risposto `invalid_reply`. Ora `shownAs` è una lista, e il
  mediatore non rifà le pagine per un carattere che l'impaginazione mostra già
  col suo gemello (Calibri con Carlito).
- **2026-12-17, T19: `system.ts` dà una lista vuota, non `null`.** Una famiglia
  di sistema può avere fino a quattro file (gli stili): la stessa forma dei
  gemelli, vuota finché T22 non la riempie con l'host.
- **2026-12-17, T18: la lettura della bozza è un corpo binario.** Una riga
  JSON `{"base","at"}`, un a capo e i byte del pacchetto: fino a 64 MiB non
  passano da JSON né da base64 sull'IPC. La scrittura riusa l'intestazione
  della scrittura del pacchetto (`create: false`), con gli stessi limiti.
- **2026-12-17, T18: spostare a parte è del kernel.** `DraftPort::set_aside`
  rinomina la bozza `~recovery` solo se è ancora quella letta, così una bozza
  riscritta nel frattempo non si perde. Il piano diceva «come oggi»: oggi lo
  faceva solo la migrazione delle bozze, non c'era una porta.
- **2026-12-17, T18: due versioni.** La `v` del record JSON resta del kernel,
  com'era; la versione nuova è quella della riga `fub-docx-pacchetto N`. Una
  più nuova si sposta a parte senza errore; una rotta, una senza `base` o una
  proiezione che il codec non converte si spostano a parte con
  `unreadable_package`. Una bozza senza `base` non si converte contro il file
  di adesso: nasconderebbe un conflitto.
- **2026-12-17, T18: i nomi sull'api.** `saveDraft` sull'api è già la bozza di
  testo di ogni documento: la scrittura del pacchetto è `saveDocumentDraft`,
  e la porta `DocumentPackagePort` la vede come il suo `saveDraft`.
- **2026-12-17, T18: le bozze vecchie di `.rtf` e `.doc` non si convertono.**
  L'editor di prima li apriva in sola lettura (`import`) e non ne scriveva
  bozze; il suo salvataggio li rifiuta. Una che ci fosse lo stesso si sposta a
  parte intera con `unreadable_package`. Le bozze vecchie di `.docx` e `.odt`
  (che l'editor di prima scriveva) si convertono.
- **2026-12-17, T20: `UPDATE_MIRROR=1`, non `UPDATE_CORPUS=1`.** Il resto del
  repo rigenera specchi e fixture con `UPDATE_MIRROR=1` (`CLAUDE.md`, «File
  generati»): una variabile sola per tutto. `corpus_banco.rs` è un modulo del
  binario di test `tutti` di `fub-format-rich`, come gli altri test del crate,
  e non un binario nuovo (ognuno si collega da capo).
- **2026-12-17, T20: chi scrive l'`.odt` e l'`.rtf`.** Il codec ODT di Fub
  legge soltanto: `verbale.odt` lo scrive l'esportatore ODT di WordCraft, come
  `vecchio.rtf` quello RTF. Il banco serve all'editor ciò che l'host gli dà:
  per questi due il `.docx` in cui l'importatore li converte
  (`banco/convertiti/`), e ciò che l'host dice di ogni pacchetto
  (`banco/meta.json`), scritti dallo stesso test con le funzioni dell'host.
- **2026-12-17, T20: il nome e la forma del finto.** `bench/fake-ipc-documenti.ts`
  c'è già (i casi del banco dei documenti di oggi): il finto nuovo è
  `bench/fake-ipc-banco-documenti.ts`. Non ha `readDocumentMeta` e
  `readDocumentPackage` del piano: T16 ha fatto la porta `DocumentPackagePort`
  (il pacchetto si legge coi suoi metadati e la revisione in una volta), e il
  finto la espone riusando le regole di `host/fake-document-package.ts`
  (conflitto, sola lettura, tetti), caricando i byte alla prima lettura.
  `?documento=<nome>` mette il file nel vault del banco e instrada le porte;
  la fila delle bozze è quella del finto di sempre.
- **2026-12-17, T20: `revisioni.docx` si apre in sola lettura, e lo si lascia
  così.** Il piano chiede revisioni di formato (`w:rPrChange`), e l'host chiude
  ogni documento che ne ha (`policy` in `fub-format-rich/src/session.rs`:
  `RevisionKind::Format` → `ReadOnly::Revisions`, nel contratto `lossy`, con
  `missing` = `format:1`, `format:4`). La regola nasce per l'editor della
  proiezione, che quelle revisioni non le sa mostrare; il motore di WordCraft
  le tiene. Il banco serve ciò che l'host dice davvero (`meta.json`), quindi
  oggi il comunicato si apre bloccato, mentre nel simulatore le revisioni sono
  soltanto aggiunte e cancellazioni, accettabili. Da decidere in T29 (il
  riquadro delle revisioni), che ne ha bisogno: se sul percorso del pacchetto
  la regola cade, perché il motore tiene le revisioni di formato, il documento
  si apre scrivibile senza toccare il corpus; se resta, la scena del riquadro
  usa un documento con le sole aggiunte e cancellazioni.
- **2026-12-17, T20: la lingua dell'elenco vecchio.** L'esportatore RTF di
  WordCraft scrive sempre `\deflang1033` (inglese): il generatore scrive 1040,
  come Word per un testo italiano. Il lettore RTF però la lingua non la legge
  (né `\deflang` né `\lang`): ogni `.rtf` si apre in `en-US`, il valore del
  modello, e il controllo ortografico lo legge in inglese. È un limite del
  lettore di craft-libs, fuori da questo piano: annotato nelle aree.
- **2026-12-17, T20: il banco instrada solo lettura e scrittura.** Sull'api
  `saveDraft` è la bozza di testo di ogni documento (vedi T18): il finto del
  banco non la tocca, e le bozze dei suoi documenti restano quelle del finto
  di sempre.
- **2026-12-17, T22: due PR, prima i caratteri, poi le rese.** Sono due
  comandi senza niente in comune oltre alla porta `DocumentAssetPort`: i
  caratteri non dipendono da un vault né da un documento, le rese sì. Una PR
  per uno tiene corte le letture e lascia entrare i caratteri, che servono a
  ogni documento, senza aspettare il rasterizzatore dei metafile.
- **2026-12-17, T22: i caratteri del sistema.** `read_document_font` cerca
  solo nelle cartelle del sistema e dell'utente (`system_font_dirs` di
  WordCraft) e mai fra i caratteri compilati in WordCraft: quelli il client li
  ha già (gemelli e `faces.ts`), e il ripiego Source Sans 3 non deve passare
  per un carattere installato. Dà solo lo stile chiesto, o niente: lo stile
  più vicino lo sceglie il client (`broker.ts`), che sa cosa ha già. Un nome
  che non si cerca (vuoto, con caratteri di controllo, oltre 128 caratteri) è
  `BadArgs` con il testo `host.document.bad_font_family`, non una nuova
  variante di `DocumentPackageError`: non è un guasto del pacchetto. «Niente»
  viaggia come corpo binario vuoto (`tauri::ipc::Response` non porta un
  `null`), e il trasporto del client lo fa `null`. Il catalogo è uno per
  processo, si costruisce alla prima richiesta fuori dal thread principale
  (`off_main`), e le risposte si ricordano fino a 1024 famiglie e stili.
  Sotto Flatpak si vedono solo i caratteri che il manifest espone.
- **2026-12-17, T22: le rese, da decidere nella loro PR.** Il piano chiede
  `read_document_rendition(id, vault?, open, part)` con la cache per
  documento, revisione e parte. L'host però non tiene i byte del pacchetto
  per chiave (`open_rich` ricorda solo le prove), un `.odt` o un `.rtf`
  andrebbero riconvertiti per trovare la parte, e un'immagine inserita e non
  ancora salvata nel file non c'è. `paint/images.ts` ha già i byte della parte
  quando chiede la resa: la strada più semplice e più giusta è mandare
  all'host quei byte (corpo binario, tetto) e ricordare la resa per hash del
  contenuto. Cambia la firma di `readRendition`, che nessuno implementa
  ancora; si decide e si scrive qui quando la PR delle rese comincia.
- **2026-12-17, T22: le rese, deciso (scostamento dal piano).**
  `read_document_rendition` prende i byte dell'immagine come corpo binario
  (al più 64 MiB, il tetto delle immagini della pagina) e dà il PNG, vuoto
  quando non c'è resa; niente `id`, `vault`, `open` né `part`. `readRendition`
  diventa `(image: Uint8Array)`, `Rendition` pure, e `images.ts` passa i byte
  che ha già letto. Perché: vale per ogni formato e per un'immagine non ancora
  salvata, e l'host non deve tenere o riconvertire il pacchetto. La cache è per
  impronta SHA-256 del contenuto (64 MiB, 1024 risposte), una resa alla volta.
  Il disegno è nostro, con `tiny-skia` (già nel grafo con `resvg`): il
  rasterizzatore di WordCraft (`wordcraft-render`) porterebbe `vello_cpu`, una
  dipendenza nuova da chiedere. Le regole di disegno (tratteggi, spigoli,
  colore medio dei motivi fitti, testo) sono quelle di `wordcraft-layout`, e
  il TIFF si decodifica con `wordcraft_geom::picture` (CCITT, tetto di memoria
  prima di allocare). `craft-metafile` entra in `fub-format-rich` col nome
  `wordcraft-metafile`, come il correttore, perché soltanto gli adattatori di
  WordCraft lo nominano.

- **T21 in tre pezzi** (2026-12-17). T21 tocca la superficie, la sessione,
  il montaggio, le scene e la mappa: una PR sola sarebbe troppo grande da
  leggere e da provare. T21a (`feat/documenti-montaggio`): la bandiera, il
  contesto delle parti, le otto parti vuote, la superficie in sola lettura e
  il montaggio. T21b: il buffer del pacchetto nella sessione (salvataggio,
  bozze, `conflict`, worker morto, due riquadri) e il test di giro col
  modulo vero. T21c: le scene `documenti-lettera` e
  `documenti-lettera-stretta`, la mappa `pagina` senza `attende` e le
  figure. Le scene stanno in T21c e non in T21a perché nel banco visivo,
  nell'accessibilità e nella conformità il server di sviluppo compilerebbe il
  motore intero, con LTO, in ognuno degli otto job: T21c porta anche il
  modulo compilato una volta per corsa e passato ai job dei banchi.
- **L'editor nuovo solo nella build di sviluppo** (2026-12-17). `bootstrap.ts`
  importa `documenti-mount.ts` solo quando `import.meta.env.DEV`: la build
  vera non contiene la superficie nuova e non compila il motore (il piano
  dice «nella build vera non esiste»; senza la condizione, l'`import()` del
  worker farebbe compilare il motore a ogni `vite build`).
- **`fub_media` nel ponte** (2026-12-17, T21a). Le immagini del documento
  aperto arrivano dal motore (`media(docId, key)`), con la chiave che il
  motore mette nella lista (il nome del file, non il percorso nel pacchetto).
  Tocca `crates/fub-docx-wasm`, che T21 diceva di non toccare: senza, il
  pittore non ha i byte delle immagini, perché la superficie non deve
  rileggere il pacchetto.
- **`editors/documenti/icons.ts` nasce con T23** (2026-12-17, T21c). Il
  piano lo fa nascere con T21, ma T21 non disegna ancora nessuna icona del
  documento (la superficie è in sola lettura, le parti sono vuote): un
  registratore senza chiamate in produzione sarebbe codice morto. Nasce col
  primo task che ne usa una, le schede (T23), con le icone che quel task
  chiama.
- **Il motore compilato una volta, in cache** (2026-12-17, T21c).
  `invarianti` lo compila e lo prova già; lo salva in una cache con la
  chiave di `rustc` e dell'impronta dei sorgenti, e i tre job dei banchi la
  leggono (`FUB_PRECOMPILED_WASM`). Un artefatto con `needs: invariants`
  farebbe aspettare i banchi dietro gli invarianti; la cache no, e su un
  mancato aggancio il job compila da sé. Un modulo che non viene dai
  sorgenti di adesso è un errore, mai un ripiego.
- **`review.wordCount` fra i comandi del ponte** (2026-12-17, T21a). La banda
  di stato dice le parole come l'editor di prima; il comando è `pure` nel
  motore (non cambia il documento né la revisione).
- **Le tessere al posto della tela sola** (2026-12-17, T21a). La carta del
  prototipo ha un `<canvas>` solo; quella dell'app ha le tessere del pittore
  (T19), che si toccano: `docx.css` dà loro `border-radius: 0` (con
  l'angolo tondo della carta ereditato si vedrebbero le giunture).
- **La carta chiara in ogni tema, per ora** (2026-12-17, T21a). `data-ink` e
  `data-paper` restano `light` e `white`: la carta scura o adattata vuole i
  colori del file portati sul tema nel pittore, che è T28.
- **La sessione del pacchetto accanto a `DocumentSession`, non dentro**
  (2026-12-17, T21b). `document-session.ts` è al suo tetto di righe, e il
  pacchetto non ha buffer di testo, coda delle modifiche né eco a battute:
  stare dentro voleva dire un ramo per metodo. La collezione delle sessioni
  la interroga con un'interfaccia sola (`PackageCompanion`,
  `attachPackages`): la shell vede sporco, stato, chiusura, conflitto,
  rinomina e cancellazione come per una nota.
- **Un motore per documento, condiviso dai riquadri** (2026-12-17, T21b).
  T21a dava un worker a ogni riquadro: due riquadri sullo stesso documento
  avrebbero avuto due storie dell'annulla e due salvataggi in gara. Ora il
  worker, il documento aperto, i caratteri e le immagini stanno in
  `engine/shared.ts`, presi in prestito dai riquadri; ogni comando porta la
  selezione del riquadro (ADR 0252).
- **Gli avvisi della sessione nella banda di stato** (2026-12-17, T21b).
  «Modifiche ritrovate», «riaperto dopo un guasto» e «bozza da parte» sono
  una voce della banda della superficie, non una notifica: restano finché il
  documento è aperto e non coprono la pagina.
- **Le bozze del pacchetto fuori dal banco del recupero** (2026-12-17, T21b).
  Il banco rimette un testo in un buffer; una bozza del pacchetto è base64 di
  un `.docx` e la riprende la sessione all'apertura. `toRecover` la salta
  (nome di documento e intestazione `fub-docx-pacchetto <n>`); il recupero
  dal banco per i documenti è un lavoro a parte, quando l'editor esce dalla
  bandiera.
- **Il riquadro di un documento a pacchetto non si parcheggia** (2026-12-17,
  T21b). Cambiando scheda la superficie si smonta e il prestito torna: se era
  l'ultimo, la sessione salva e chiude il motore. Tornando, il documento si
  riapre dal file salvato. Parcheggiare voleva tenere vivo un worker per
  scheda nascosta.
- **Il giro col motore vero non prova i byte delle parti non toccate**
  (2026-12-17, T21b, piano contro codice). Il «Fatto quando» di T21 voleva,
  col finto host che tiene i byte, le parti non toccate uguali byte per byte.
  Il motore riscrive quasi ogni parte XML e aggiunge tabella dei caratteri,
  tema e id dei commenti (come già visto in T13): a tenerle uguali è
  l'innesto dell'host alla scrittura (`save_package`, T14), che il finto host
  non fa. La prova del client (`sessione.motore.test.ts`) controlla il cambio
  dopo la riapertura, il numero di pagine, nessuna parte persa e l'immagine
  identica; l'innesto del pacchetto scritto da WordCraft resta provato in
  `crates/fub-format-rich/tests/`.
- **Il catalogo dei caratteri dell'host è quello del processo** (2026-12-17,
  T22). `SystemFonts::new` cerca in `FontDb::global()`, lo stesso catalogo
  che le rese delle immagini EMF e WMF usano per il loro testo: le cartelle
  dei caratteri si scorrono una volta sola. Le prove tengono un catalogo
  loro, su cartelle temporanee.
- **Una libreria doppia in più, chiesta al manutentore** (2026-12-17, T22,
  piano contro codice). Con `wordcraft-fonts` nell'host (T22 lo chiede, e le
  rese lo portano con `wordcraft-layout`) l'albero di `fub-app` passa da 54 a
  55 librerie doppie: `harfrust` 0.15 di WordCraft 0.21 accanto alla 0.13 di
  VectorCraft, che resta alla 0.13 anche nella 0.26 upstream; fra le due
  l'interfaccia cambia, quindi nessun motore si allinea senza riscriverne il
  testo. Nessun'altra doppia si toglie con poco (`tauri-plugin-deep-link` 2.6
  chiede Tauri 2.12; nessun `hayro` usa `vello_cpu` 0.2; `infer` 0.22 chiede
  `cfb` 0.14). Cercare i caratteri con `fontdb`, che c'è già, perderebbe i
  nomi di famiglia di prima («Calibri Light»), il nome completo e PostScript
  e le cartelle di Flatpak. Il tetto si può solo abbassare, quindi alzarlo a
  55 lo decide il manutentore: il 2026-12-17 ha scelto di alzarlo («Alza a
  55»), con la ragione in `docs/reference/budgets.json` e la riga di
  `harfrust` in `docs/misure/disegno-versioni-2026-11.md`.
