# Da fare

## In coda

- Editor delle note, Scrittura: i segni Markdown tornano a vista quando il cursore è sul loro elemento, come in Obsidian, e tutto l'editor si rifinisce attorno a questa regola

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

- lieve · Riprendere da dove eri: il punto ricordato non segue il file quando cambia nome o cartella (`state/resume.ts`); la barra di lettura dei PDF lo fa già

- lieve · Scrivania e foglio vuoto: davanti al nome di una nota c'è sempre il foglio, mentre il prototipo mostra la sua emoji e il calendario per le note del giorno; i dati della Scrivania (`dashboard/desk.rs`) devono portare la figura

## Impostazioni ([piano](https://github.com/Fubeo/Fub/blob/piano/cornice-impostazioni/PLAN.md))

## Segnalazioni aperte

- lieve · Impostazioni: le card a scelta (luce, contrasto, barre, diagrammi, modo dell'editor, link, date, ora, settimana…) hanno il riquadro della figura vuoto, e stanno in una colonna sola a destra invece che affiancate a tre come nel prototipo (`preferences/anteprima/figure.ts`: ci sono solo i campioni dei caratteri); col margine aperto a 1280 il cursore di «Larghezza della colonna» copre il suo nome (le misure strette guardano la finestra, non la linguetta)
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
- media · Il testo non confermato si perde ancora senza avviso chiudendo la scheda o il riquadro che lo contiene, e con un clic fuori dai riquadri a comparsa e dalle finestre col velo (nota del disegno, collegamento), dove anche la X di Fub conta come clic sul velo (`kit/popover.ts`, `ui/dialogs.ts`)
- lieve · Lavagna: Invio premuto su una scheda mentre la sua nota si carica non la attiva, nemmeno a caricamento finito (visto nel banco con la risposta rallentata, da provare)
- lieve · Disegno: dopo Annulla o Ripeti, o quando un altro riquadro cambia il testo, un oggetto scelto che non ha un id può scambiarsi con un altro (per Annulla dovrebbe bastare `followSteps`; letto, da provare)
- lieve · Documento Word: se il file viene cancellato da fuori mentre il motore tace, l'avviso dice che il testo è in bozza anche se l'ultimo tasto non c'è ancora; i fogli lo segnalano già (`lost`; letto, da provare)
- lieve · Margine: la disposizione arriva all'host 250 ms dopo la modifica, e chiudendo o ricaricando subito il nome appena dato a una scheda si può perdere (`ui/margin/vault-layout.ts`; letto, da provare)
- lieve · Scrivania: spuntando un compito da tastiera il ridisegno può far perdere il fuoco; Ctrl+Maiusc+↑↓ sposta il riquadro senza la sua corsa; «Altre 1 note con scadenze non lette» non ha il singolare (`ui/desk-board.ts`; letto, da provare)
- lieve · Foglio: con la cella aperta (non la barra della formula) la barra di scorrimento la conferma; disegno: spegnere il motore vettoriale da Componenti chiude la sessione senza registrare un tracciato aperto (`editors/spatial/motore/apertura.ts`, letto nel codice)
- lieve · Chiudendo o ricaricando Fub restano scoperti: i campi del disegno «Completo» che scrivono attraverso il motore (il nome di una tavola), una cartella nuova o un titolo già mandati e senza risposta; ricaricando si perde la cronologia del disegno, che sta solo in memoria (letto, da provare)
- media · Tutto Fub: aprendo un elemento per scriverci, l'aspetto e la posizione non devono cambiare, e il cursore va sul carattere cliccato (chiesto dal manutentore il 2026-12-22). Le note le copre già l'editor Markdown; da controllare: celle e barra dei fogli, testo nei disegni, documenti Word, Basi, schede e lavagne, nomi e titoli che si rinominano sul posto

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
