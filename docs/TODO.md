# Da fare

## In coda

- Editor delle note, Scrittura: i segni Markdown tornano a vista quando il cursore è sul loro elemento, come in Obsidian, e tutto l'editor si rifinisce attorno a questa regola
- CI: il banco della WebView vera non resta più appeso per ore quando l'app non parte (main ferma 5 ore il 22 dicembre)
- Telemetria: ogni numero dice da dove viene e con quale assetto di lavoro è nato, i cambi del modo di lavorare si confrontano prima e dopo, e una o due volte al giorno chi lavora rilegge il proprio metodo

## Documenti e fogli di calcolo ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-office/PLAN.md))

- Alcune baseline dei documenti sono di prima che il vassoio avesse Trova: le foto nuove ne differiscono sotto la soglia (Trova c'è, una voce passa in «Altri comandi») e il bot rifà solo quelle oltre la soglia; nella manutenzione degli strumenti, un modo di rinfrescare le baseline sotto la soglia
- Scrivere gli `.odt`: si aprono in sola lettura e se ne salva una copia `.docx`; serve un codec che riporti il pacchetto sul file senza perdere niente
- [#920](https://github.com/Fubeo/Fub/issues/920) Aprire e chiudere tanti file di ogni tipo lascia ancora circa 1,5 MB a giro nella WebView, senza i documenti Word: causa da cercare
- Foto di fine area dei documenti e dei fogli (ramo `foto/documenti`), dopo T33

## PDF ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-pdf/PLAN.md))

In pausa ([scelte temporanee](project/scelte-temporanee.md)), il cambio del motore:

- T27 · La cartella comune `vendor/craft-libs`
- T28 · Un solo `hayro` nell'esportazione dei PDF
- T33 · La copia di PdfCraft, con le parti spente
- T34 · Il modulo WebAssembly del worker (`fub-pdf-wasm`)
- T35 · Il client del worker PdfCraft: ritiro, notte, riavvio
- T36 · `PdfEngine` su PdfCraft, dietro l'impostazione `pdf.engine`
- T37 · Il corpus e il banco di confronto fra PdfCraft e pdf.js
- T38 · Gli elementi di testo come pdf.js e i passi nelle schede vive
- T39 · L'adattatore nativo nell'host (`fub-format-pdf`) e lo split di `dependency_invariant`
- T40 · Il testo dei PDF nell'indice di ricerca del vault
- T41 · Il cancello di qualità e la ricerca del motore: `pdf.engine` passa a `pdfcraft`
- T42 · La password dei PDF protetti
- T43 · Il salvataggio verificato del PDF (`pdf_save`)
- T44 · I PDF firmati e certificati
- T45 · Le annotazioni vere dentro il PDF (`annotations-inside.ts`)
- T46 · Dove vanno le annotazioni (`pdf.annotations`) e «Porta dentro il PDF»
- T47 · Esportare un PDF con annotazioni (accanto, dentro e miste)
- T48 · Tempi, memoria, file grandi e limite `MAX_BYTES_APERTI`
- T49 · File ostili e mutazioni con seme
- T50 · `pdf.js` esce dal prodotto

## Barra fluttuante ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-barra-fluttuante/PLAN.md))

In pausa ([scelte temporanee](project/scelte-temporanee.md)).

- T5 · Banco di conformità precoce, animazioni e fixture di prova per `cornice-barra`
- T13 · Assemblatore `mountFloatingBar`, API di banco `window.__fub.barre` e conformità motore + Libreria bianca (`mount.t
- T15 · Adattatore `docx`/`odt` (Documenti Word) sopra `editors/documenti/` + `kit/office-bar/`
- T16 · Adattatore `xlsx`/`ods` (Fogli di calcolo) sopra `editors/grid/vassoio/` con flusso `.xl-fx` e `38 px` `.xl-tabs`
- T17 · Adattatore `pdf` sopra il nuovo lettore `editors/pdf/` e `kit/pen-case/`
- T19 · Adattatore `canvas` (Lavagna `.canvas`) con `selectionBarPlace` entro `FreeStageBounds`
- T20 · Raccordo riquadri split, divisori, testata `.pane-head` e banda stato `footer.pane-status`
- T21 · Rifinitura temi e struttura per strette (`<= 800/780/418 px`) e alto contrasto
- T22 · Suite Playwright automatizzata zero-overlap su tutti e 6 gli editor (`barra-zero-overlap.mjs`)
- T23 · Chiusura conformità al prototipo, animazioni, a11y e controllo fluido finale
- T24 · Documentazione canonica sotto i tetti di dimensione e chiusura del piano

## Margine ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-margine/PLAN.md))

- T18 · La barra di lettura nei PDF lunghi
- lieve · Scrivania e foglio vuoto: davanti al nome di una nota c'è sempre il foglio, mentre il prototipo mostra la sua emoji e il calendario per le note del giorno; i dati della Scrivania (`dashboard/desk.rs`) devono portare la figura

## Impostazioni ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-impostazioni/PLAN.md))

- T14 · Le impostazioni in una linguetta

## Segnalazioni aperte

- [#577](https://github.com/Fubeo/Fub/issues/577) Banco WebView R1: la pendenza della memoria per giro oscilla attorno alla soglia
- Notte: il referto dice macchina e scheda video, e il confronto è solo fra notti dello stesso PC (una notte su un altro PC dà falsi allarmi sulla memoria)
- [#576](https://github.com/Fubeo/Fub/issues/576) Disegni grandi: la pressione con Selezione è più lenta dopo #558 (regole `:has` del tema)
- [#555](https://github.com/Fubeo/Fub/issues/555) Editor Markdown sul telefono: conformità al prototipo della cornice
- [#525](https://github.com/Fubeo/Fub/issues/525) PDF: sfogliare una pagina blocca il thread principale per circa 22 ms
- [#509](https://github.com/Fubeo/Fub/issues/509) Script di guardia e banchi: punti a rischio basso dell'audit del 20/11
- [#440](https://github.com/Fubeo/Fub/issues/440), [#254](https://github.com/Fubeo/Fub/issues/254), [#253](https://github.com/Fubeo/Fub/issues/253) Valutare gli aggiornamenti di VectorCraft, WordCraft e GridCraft segnalati ogni settimana
- [#314](https://github.com/Fubeo/Fub/issues/314) Skin facili da creare: una pelle che eredita da quella di serie
- [#283](https://github.com/Fubeo/Fub/issues/283) S7 nella WebView vera: nessun fotogramma oltre 33 ms, misura su una macchina con la GPU
- [#865](https://github.com/Fubeo/Fub/issues/865) macOS: 6 test rossi nella corsa settimanale (temi collegati, pennello a macchia)

## Difetti del collaudo del 10 novembre

Riverificati sul codice di `main` il 17 dicembre; restano quelli ancora veri.

- media · «Ricrea la nota» su un avviso di file tolto riscrive sopra il file che intanto è rinato con lo stesso nome, senza confrontarlo (`state/document-controller.ts`, `document_removed`: base `dictated`; i file senza formato usano già una creazione esclusiva; letto, da provare)
- media · Il testo non confermato si perde ancora senza avviso chiudendo la scheda o il riquadro che lo contiene, e con un clic fuori dai riquadri a comparsa e dalle finestre col velo (nota del disegno, collegamento), dove anche la X di Fub conta come clic sul velo (`kit/popover.ts`, `ui/dialogs.ts`)
- lieve · Chiudendo Fub si perde ancora il testo di altri campi che aspettano un gesto: nuova corsia, filtro e rinomina delle proprietà nelle Basi, dati del grafico, nuova tavola, nome di uno stile Word, nuova proprietà, nuova cartella e rinomina nell'albero, rinomina del vault, commenti e finestre del foglio (`declareUnsent`, `state/open-fields.ts`)
- lieve · I campi che si scrivono quando perdono il fuoco si salvano chiudendo Fub ma non ricaricando la pagina: ispettore della lavagna, titolo, proprietà e livelli del disegno, punti della cronologia, didascalie dei diagrammi
- lieve · PDF: se l'host tace e un altro campo ferma la seconda chiusura, i segni in attesa del loro file risultano già lasciati, e le chiusure dopo non chiedono più (`left` in `editors/pdf/annotation-session.ts`; letto, da provare)
- lieve · Lavagna: Invio premuto su una scheda mentre la sua nota si carica non la attiva, nemmeno a caricamento finito (visto nel banco con la risposta rallentata, da provare)
- lieve · Disegno: dopo Annulla o Ripeti, o quando un altro riquadro cambia il testo, un oggetto scelto che non ha un id può scambiarsi con un altro (per Annulla dovrebbe bastare `followSteps`; letto, da provare)
- lieve · Documento Word: se il file viene cancellato da fuori mentre il motore tace, l'avviso dice che il testo è in bozza anche se l'ultimo tasto non c'è ancora; i fogli lo segnalano già (`lost`; letto, da provare)
- lieve · `insertAtCursor` dell'editor di testo lascia il cursore prima del testo inserito (`editors/text/engine.ts`)
- lieve · Foglio: Annulla dalla barra con una cella aperta, l'apertura di un'altra cella e la sola lettura decisa dalla shell chiudono la cella senza provare la sua formula; alcune superfici del disegno si staccano senza aspettare (letto nel codice, non provato)

- lieve · Scrivania: spuntando un compito da tastiera il ridisegno può far perdere il fuoco; Ctrl+Maiusc+↑↓ sposta il riquadro senza la sua corsa; «Altre 1 note con scadenze non lette» non ha il singolare (`ui/desk-board.ts`; letto, da provare)

## Più avanti

- Il piano sospeso dell'editor delle note completo ([piano](https://github.com/Fubeo/Fub/blob/piano/editor-completo/PLAN.md))
- Il piano sospeso della cronologia ad albero ([piano](https://github.com/Fubeo/Fub/blob/piano/cronologia-albero/PLAN.md))
- Il piano sospeso della base per l'AI ([piano](https://github.com/Fubeo/Fub/blob/piano/a1-base-per-ai/PLAN.md))
- Una versione con meno funzioni: quelle avanzate spente, nel gruppo «In prova» dei Componenti
- La consegna dei motori (K4): le edizioni dell'installatore, compilate con feature diverse per profilo, e i dati grandi scaricati al primo uso con impronta sha256 ([ADR 0233](decisions/0233-i-motori-arrivano-in-edizioni.md)); fatto quando il peso dell'installatore sta nei tetti
- Gli estratti di PDF nella lavagna (P4): pagine, blocchi e zone scelti, la scheda con più pagine, il gesto dal visore alla lavagna e l'inchiostro sugli estratti, dopo il passaggio a PdfCraft del piano dei PDF ([lavagna](product/lavagna.md#che-cosa-non-fa-ancora))
- Gli strati nativi della penna e la scelta fra egui e la WebView per le tele (N5, N9): una tabella di numeri e la decisione in un ADR, prima delle foto, perché decide come si mostra la loro tela
- Le foto e la libreria delle foto (K7, K8) su PhotoCraft e LightCraft, misurati in [K0](misure/2026-10-31-motori-linux-ryzen.md): fatto quando ogni comando del motore si raggiunge da Fub
- [#785](https://github.com/Fubeo/Fub/issues/785) La wiki del vault scritta da un modello, con citazioni verificate: tre scelte del manutentore aperte
- [#692](https://github.com/Fubeo/Fub/issues/692) Portable Markdown: riguardarlo quando la specifica si stabilizza
- [#9](https://github.com/Fubeo/Fub/issues/9) Endurance e riconciliazione della sincronizzazione
- [#90](https://github.com/Fubeo/Fub/issues/90) Portare il prodotto su mobile
- [#93](https://github.com/Fubeo/Fub/issues/93) Pubblicazione e siti condivisi
