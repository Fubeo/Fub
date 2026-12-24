# Documentazione di Fub

Questa è la porta della documentazione: una riga per pagina, e per prima
cosa la domanda «che cosa devi fare?». La documentazione descrive **ciò che
esiste**; le attività eseguibili vivono nelle GitHub Issues; una decisione
costosa da invertire vive negli ADR; la cronologia resta in Git.

```mermaid
flowchart LR
    START["Che cosa devi fare?"] --> ORIENTA["Orientarsi"]
    START --> USARE["Usare o capire Fub"]
    START --> CODE["Modificare il codice"]
    START --> DESIGN["Capire l'architettura"]
    START --> STATUS["Vedere stato e direzione"]
    ORIENTA --> MAP["map/"]
    USARE --> PRODUCT["product/"]
    CODE --> DEV["development/"]
    DESIGN --> ARCH["architecture/ e reference/"]
    STATUS --> PROJECT["project/ e decisions/"]
```

## Orientarsi

| Pagina | Risponde |
|---|---|
| [La mappa del repository](map/repo.md) | dove sta ogni cosa, e come si prova da sola |
| [Chi possiede che cosa](map/ownership.md) | ogni regola, il file che la possiede e il test che la presidia |
| [Dove sta X](map/dove-sta-x.md) | un tipo, un comando, un'impostazione: il file che lo definisce |
| [Le pagine per domanda](map/pagine.md) | ogni pagina di `docs/`, con la domanda a cui risponde |
| [Le sigle](map/sigle.md) | che cosa sono K3, N6, P17, M5, S1, T17, D07, A1 |
| [Orientarsi nella repository](getting-started/repository-tour.md) | il percorso guidato, per chi comincia |

## Iniziare

- [Installare, avviare e verificare](getting-started/install-and-run.md)

## Capire il prodotto

| Pagina | Risponde |
|---|---|
| [Panoramica](product/overview.md) | che cosa offre Fub |
| [Vault e file](product/vault-and-files.md) | che cosa Fub legge, scrive e conserva |
| [Operazioni sul vault](product/vault-operazioni.md) | note, cartelle, cattura, import/export |
| [Recupero e versioni](product/vault-recupero-e-versioni.md) | cestino, rinomine, versioni, snapshot |
| [Explorer e cartelle](product/explorer-and-folders.md) e [il margine](product/margin.md) | l'albero, le appuntate, gli spazi e la barra destra a riquadri |
| [Editor e anteprima](product/editor-and-preview.md), [riquadri e lettura](product/panes-and-reading.md), [la barra di formato](product/editor-toolbar.md) e [le formule](product/editor-math.md); [la griglia dei fogli](product/grid-editor.md) | le superfici di scrittura; la ripresa del punto di lettura; la barra sopra il foglio e le sue forme; la formula che si modifica toccandola; le celle di una cartella di Excel |
| [Scrittura](product/editor-writing.md), [Link, sbirciata e pagine incorporate](product/editor-links.md) e [I commenti nel testo](product/editor-comments.md) | le modalità di una nota, i livelli di presenza, la riga dei suggerimenti e la concentrazione; il clic su un link, la sbirciata, l'incolla degli indirizzi e le pagine web; il passo commentato |
| [Blocchi](product/editor-blocks.md), [Colori, colonne, persone e date](product/editor-note-extras.md), [Sposta in…](product/editor-move-to.md) e [Tabelle](product/editor-tables.md) | i blocchi di Scrittura; colori, ripiegabili, colonne, indice, persone e date nel file; un blocco in un'altra nota; i gesti delle tabelle in note, documenti e fogli |
| [Tasto destro, mini-barra e «/»](product/editor-menus.md), [i menu dell'albero e delle schede](product/tree-and-tab-menus.md) e [i diagrammi](product/editor-diagrams.md) | i menu degli editor, dell'esploratore e del riquadro; il disegno Mermaid, il suo menu e i tasti del blocco |
| [Basi (file `.base`)](product/bases.md), [la loro bacheca](product/bases-kanban.md), [il calendario](product/bases-calendar.md) [la linea del tempo](product/bases-timeline.md) e [la mappa](product/bases-map.md), [la cella in modifica](product/bases-cell-edit.md), [la colonna «Collegata da»](product/bases-linked-from.md) | le viste, i filtri, i limiti e che cosa si scrive sul file; le corsie e la loro proprietà; il mese e le note trascinate fra i giorni; le barre fra due date; i segnaposti e le tessere ammesse dalla macchina; il testo di una cella quando la nota cambia da fuori; le note che legano la riga |
| [La testata](product/editor-header.md), [la riga dei dati](product/editor-note-facts.md), [la trasclusione viva](product/editor-transclusion.md) e [le schede vive](product/live-cards.md), con [la tabella in foglio](product/editor-table-sheet.md) e [le misure e Obsidian](product/live-cards-measures.md); [i tipi di nota](product/editor-note-types.md) | titolo, proprietà e copertina in cima alla nota; modifica, collegamenti ed etichette sotto il titolo; la sezione di un'altra nota che si scrive dove è riportata; un PDF, un foglio o un file Craft usato dentro la nota, quante schede regge e che cosa ne vede Obsidian |
| [Correttore](product/proofing.md) | l'ortografia mentre si scrive |
| [Documenti di Word](product/word-documents.md) | la videoscrittura nel vault |
| [Annotazioni dei PDF](product/pdf-annotations.md) | scrivere accanto ai PDF |
| [File delle app Craft](product/craft-files.md) | disegni, immagini e foto delle app Craft |
| [La lavagna](product/lavagna.md) | schede, fili, inchiostro ed estratti nei file `.canvas` |
| [Ricerca, link e grafo](product/search-links-and-graph.md), [spazio comandi (Ctrl O)](product/command-space.md) | trovare, seguire e comandare dalla tastiera |
| [Compiti](product/tasks-and-reminders.md) e [Calendario](product/calendar.md) | i compiti del vault per scadenza, la Scrivania e il mese di foglietti |
| [Importare ed esportare](product/import-and-export.md), [da Notion e Airtable](product/notion-import.md) ed [Esporta in PDF](product/pdf-export.md) | dentro e fuori dal vault; che cosa diventano pagine e database di Notion; le pagine vere di una nota e la stampa |
| [Plugin ed estensioni](product/plugins-and-extensions.md) | come Fub cresce |
| [Budget prestazionali](product/performance-budget.md) | i numeri e i gate della CI |
| [Criteri di accettazione](product/acceptance.md) | quando una modifica è accettabile |

I disegni sono una famiglia di pagine, con l'indice in [Disegni](product/drawing.md):
dalla penna alle tavole, dall'import all'export, fino ai disegni grandi.

## Capire l'architettura

- [Vista d'insieme](architecture/overview.md) e
  [Componenti e confini](architecture/components-and-boundaries.md)
- [Modello del documento](architecture/document-model.md) e
  [Storage e identità](architecture/storage-and-identity.md)
- [Runtime, eventi e job](architecture/runtime-events-and-jobs.md) e [quando la pagina se ne va](architecture/page-leaving.md)
- [Frontend e IPC](architecture/frontend-and-ipc.md),
  [i comportamenti della shell](architecture/shell-behaviours.md), [il fuoco e la tastiera nella shell](architecture/shell-focus.md), [i valori delle impostazioni](architecture/setting-values.md) e
  [la cornice del telefono](architecture/phone-frame.md)
- [Superfici dell'editor](architecture/editor-surfaces.md), [il disegno di Excalidraw](architecture/excalidraw-surface.md) e [l'aspetto del contenuto](architecture/content-look.md), [quelle da parte](architecture/parked-surfaces.md),
  [quella su un tratto](architecture/range-surface.md), il
  [salvataggio dei documenti e il correttore](architecture/rich-surface-and-proofing.md), la
  [superficie dei fogli](architecture/grid-surface.md) e gli [editor dei componenti](architecture/component-editors.md)
- [Inchiostro e strumenti](architecture/ink-and-tools.md),
  [l'inchiostro sulla lavagna](architecture/ink-on-canvas.md) e
  [il disegno sul motore](architecture/disegno.md), con [il completo](architecture/disegno-completo.md)
- [Runtime dei plugin](architecture/plugin-runtime.md), i [provider WASM](architecture/wasm-providers.md) e [capability e sandbox](architecture/plugin-security.md)
- [Lo strato dei motori](architecture/motori.md) e [i motori Craft](architecture/motori-craft.md); [il motore dei documenti nel client](architecture/documenti-nel-client.md) e [la sua superficie](architecture/documenti-superficie.md)

## Sviluppare

- [Workflow](development/workflow.md), [test e qualità](development/testing-and-quality.md), [il banco visivo](development/visual-bench.md) e [le mappe di conformità dei prototipi](development/mappe-di-conformita.md)
- Prove manuali: [l'inchiostro](development/ink-input-smoke-test.md), [il moto](development/motion-smoke-test.md) e [la lavagna](development/canvas-smoke-test.md)
- [Le misure nella WebView](development/webview-measurements.md), [la memoria (R1)](development/webview-memory.md) e [le misure prese](misure/README.md)
- [Creare un plugin](development/plugin-authoring.md)
- [La parità della lavagna](development/canvas-parity.md): l'inventario di ciò che la GUI fa e della sua forma in codice
- [Stile della documentazione](development/documentation-style.md) e [versionamento e release](development/versioning-and-releases.md)

## Consultare i contratti

- [ABI e WIT](reference/abi-and-wit.md), [contratto IPC](reference/ipc-contract.md)
  (con il [contratto dei componenti](reference/components-contract.md)),
  [layout su disco](reference/on-disk-layout.md), [snapshot globale](reference/vault-snapshot.md) e
  [permessi e sicurezza](reference/permissions-and-security.md) (con [gli stili e la CSP](reference/styles-and-csp.md))
- [Il formato della scena](reference/scene-format.md) con le sue
  pagine di dettaglio, fra cui [la ricetta di un oggetto](reference/scene-format-recipe.md), e le
  [operazioni sulla scena](reference/scene-operations.md)
- [Le annotazioni PDF](reference/annotation-format.md), [l'esportazione in PDF](reference/pdf-export-format.md), la
  [proiezione dei documenti di videoscrittura](reference/rich-projection.md)
  e la [sessione live](reference/live-session.md)
- Le porte del [disegno](reference/drawing-ipc.md), della [griglia](reference/grid-ipc.md) e dei [temi](reference/theme-ipc.md): l'IPC dei loro motori
- [Il formato della lavagna](reference/canvas-format.md) (`fub-canvas-core`),
  le [toppe](reference/canvas-operations.md) con la loro inversa,
  [la lavagna come codice](reference/canvas-code.md) (letture, misure, operazioni
  d'intento) col suo [schema](reference/canvas-schema.md), [Mermaid e le
  scalette](reference/canvas-import.md), [il controllo](reference/canvas-check.md),
  [l'inchiostro](reference/canvas-ink.md) (`fub:ink`) con [le ancore di pagina e
  di cella](reference/canvas-ink-anchors.md), e [gli estratti](reference/canvas-parts.md) (`fub:parts`)
- [Il server MCP](reference/mcp-server.md), [il clipper del browser](reference/web-clipper.md) e [le tessere delle mappe](reference/map-tiles.md)
- [Le schede della lavagna](reference/canvas-cards.md): specie, schede vive e
  ferme, il contratto dei renderer; [la scheda dei file Craft](reference/canvas-craft.md)
- [I tasti e i gesti della lavagna](reference/canvas-input.md), [la sua
  vista](reference/canvas-view.md), [l'ispettore](reference/canvas-inspector.md)
  e [convertire le schede](reference/canvas-convert.md)
- [Le convenzioni scritte nelle note](reference/note-conventions.md): i commenti (`{==passo==}{>>messaggio<<}`)
- [I tipi delle proprietà](reference/property-types.md): il registro
  `properties.types`, le opzioni di Selezione e Stato e i loro comandi
- [I formati dei file Craft](reference/craft-formats.md), gli
  [XMP accanto alle foto](reference/xmp-sidecars.md) e le
  [app esterne](reference/external-editors.md)

## Vedere stato e direzione

- [Da fare](TODO.md), tutto ciò che resta; le [decisioni del manutentore](project/decisioni.md); le sue [scelte temporanee](project/scelte-temporanee.md); le [domande aperte](project/domande-aperte.md) che aspettano lui; lo [stato del progetto](project/status.md): dove siamo, il rilascio, M5

## Capire le decisioni

- [Indice ADR](decisions/README.md)

## Gerarchia delle fonti

Quando due fonti divergono, usa questo ordine:

1. codice e test;
2. WIT, schemi e formati persistenti;
3. pagine architetturali e riferimenti canonici;
4. ADR, limitatamente alla motivazione;
5. stato e TODO attivi;
6. cronologia Git.

Una pagina non sostituisce il codice. Deve spiegare i confini, i flussi e le
proprietà che una persona deve conoscere per modificarlo senza romperli.
