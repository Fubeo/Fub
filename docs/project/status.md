# Stato del progetto

> **Aggiornato al 17 dicembre 2026.**
> **Per chi:** chi apre una sessione e deve sapere che cosa esiste e che cosa
> gira.
> **Risultato:** partire dal presente, non dalla cronologia. Che cosa resta da
> fare, e in che ordine, sta in [Da fare](../TODO.md).
> **Fonti:** il codice in `main` e le PR citate; la regola con cui si aggiorna
> questa pagina sta in fondo.

## Dove siamo

- **Nessun rilascio pubblico.** Il primo release candidate `v0.1.0-rc.1` è
  stato ritirato con il suo tag remoto: le modifiche restano non rilasciate e
  un nuovo candidato richiede la matrice CI sul proprio SHA (vedi
  [Rilascio](#il-rilascio)). Workspace e shell dichiarano `0.1.0`; il
  contratto plugin è `fub:abi@0.2.0`.
- **I piani aperti** sono quelli della cornice nuova: documenti e fogli di
  calcolo, PDF (con il passaggio da pdf.js a PdfCraft,
  [ADR 0254](../decisions/0254-pdfcraft-al-posto-di-pdfjs.md)), barra
  fluttuante, margine e impostazioni. I loro passi aperti sono le sezioni
  omonime di [Da fare](../TODO.md); il lavoro che non ha ancora un piano sta
  in «Più avanti».
- **Le fasi K, N e P** dell'ordine di lavoro deciso a fine ottobre sono in
  [sigle](../map/sigle.md): per ciascuna, la PR che l'ha chiusa o la riga di
  Da fare che la tiene aperta.

Le milestone #5, #6, #7, #8, #10, #11, #12, #13, #17 e #56 sono chiuse con
evidenze riferite a codice, test, documentazione e CI.

## Stato di M5

Il runtime WASM dei plugin è consegnato in `main` dalla
[PR #53](https://github.com/Fubeo/Fub/pull/53). Le capacità presenti:

| Capacità | Stato |
|---|---|
| lifecycle `Plugin` | presente |
| `CommandProvider` | presente |
| `FormatProvider` | presente: parse/render/serialize e validazione |
| `ViewProvider` | presente: spec/interests/render/`Replace`/`Patch` |
| `GridBytesProvider` | presente: protocollo `grid` 2, nativo/WASM, finestre, giornale e innesto |
| lettura modello | presente |
| eventi host | presente |
| timeout e memoria | presenti |
| capability negate | presenti |
| `IndexProvider` e `EventHandler` inbound | presenti |
| inventario, installazione, consenso, enabled, restart e remove | presenti |
| startup autorizzato e gestione desktop | presenti |
| UI non fidata | presente per provider `Trust::Community`; `Trust::Core` ammesso |

Queste famiglie non retrocedono. I limiti accettati da G15 (WASM-002 e
WASM-003) sono in [sicurezza dei plugin](../architecture/plugin-security.md).

## Il rilascio

Un tag `vX.Y.Z` costruisce gli installer desktop per Linux e Windows (macOS è
in pausa, [ADR 0245](../decisions/0245-macos-e-ios-in-pausa.md)) e li
carica in una release **bozza**: la pubblica una persona, dopo averli
provati (`.github/workflows/release.yml`). Requisiti da verificare sul
candidato: versione, changelog e compatibilità degli schemi coerenti; WIT
frozen e compatibilità ABI verificate; test e guard pertinenti verdi;
supply chain Rust e npm con SBOM; benchmark richiesti registrati; visuali e
accessibilità delle superfici incluse; artefatti per le piattaforme
supportate; documentazione di avvio coerente col prodotto.

## Capacità consegnate in `main`

- vault local-first: revisioni, bozze, cestino, versioning con snapshot
  globale offline e ripristino;
- ricerca full-text, link, backlink, Graph View con gate di memoria e
  [budget prestazionali](../product/performance-budget.md); criteri di
  accettazione della Graph View consegnati e chiusi (SHA `4383a7c9`, CI #808 e
  #809 verdi, gate a 16 finestre superato in esecuzioni consecutive); #12 e
  #40 sono chiuse come consegna integrata, e i budget di frame time restano
  review-only, non gate CI;
- superfici condivise per documento (`DocumentSession` e registro delle
  superfici), con la versione 2 del protocollo dei fogli a byte e la barra
  dei fogli sopra la facciata di GridCraft (ADR 0219);
- documenti di Word come proiezione senza perdite silenziose
  ([documenti](../product/word-documents.md)) e cartelle di Excel con
  innesto dei valori ([fogli](../product/grid-editor.md)); il nuovo editor
  dei documenti, con WordCraft nel worker del client
  ([ADR 0255](../decisions/0255-documenti-con-wordcraft-nel-worker.md)),
  si monta solo nella build di sviluppo con la bandiera
  `?documenti=wordcraft` finché il piano dei documenti non lo finisce;
- disegni SVG con il formato scena, l'import da Excalidraw e draw.io e
  l'editor sul motore vettoriale (`vendor/vectorcraft`) con gli spazi di
  lavoro Completo e Semplice
  ([ADR 0250](../decisions/0250-il-disegno-completo-sul-motore.md),
  [disegno completo](../architecture/disegno-completo.md)); FubDraw è chiuso
  ([ADR 0231](../decisions/0231-la-chiusura-di-fubdraw.md)) e il tag
  `fubdraw-completo` ne conserva l'ultima versione intera;
- la lavagna (JSON Canvas, aperta anche da Obsidian): schede di note, fogli,
  PDF e immagini, fili, estratti e inchiostro su tutte le schede, con il
  nucleo in Rust (`crates/fub-canvas-core`) ([lavagna](../product/lavagna.md),
  ADR 0241–0244);
- il visore dei PDF, con le annotazioni nel file `.fubann` accanto al PDF
  ([annotazioni dei PDF](../product/pdf-annotations.md)); il motore di resa è
  ancora pdf.js;
- i file Craft nel vault, in sola lettura (`crates/fub-format-craft`,
  [file Craft](../product/craft-files.md));
- il modello a componenti e la pagina «Componenti» con i profili
  ([ADR 0234](../decisions/0234-il-modello-dei-componenti.md),
  [contratto](../reference/components-contract.md));
- lo strato dei motori `fub-motori`, che costruisce i motori copiati solo
  quando servono ([motori](../architecture/motori.md)); il suo cancello sulla
  memoria nella WebView vera (R1) non passa per intero
  ([misura](../misure/2026-11-02-k3-motori-macchina-di-sviluppo.md));
- il controllo settimanale dei motori copiati
  (`.github/workflows/motori-upstream.yml`), le cui segnalazioni aperte sono
  in [Da fare](../TODO.md#segnalazioni-aperte);
- la finestra Scrittoio, i temi installabili (`theme-1`, `theme-2`) e il
  banco visuale con a11y;
- plugin nativi e runtime WASM dei plugin (M5): installazione da file con
  consenso, capability, catalogo firmato, limiti; `IndexProvider` ed
  `EventHandler` inbound presenti (tabella [Stato di M5](#stato-di-m5)); i
  limiti non promessi (nessuna quota assoluta CPU/RAM di processo, vedi #57 e
  #58) sono in [sicurezza dei plugin](../architecture/plugin-security.md);
- automazione locale: CLI con REPL, `fub://`, clipper del browser, canale di
  controllo, server MCP (`fub-cli mcp`,
  [ADR 0232](../decisions/0232-il-server-mcp-di-fub.md));
- le Basi (file `.base`): viste tabella, schede, elenco, bacheca, mappa,
  calendario e linea del tempo sopra le proprietà delle note
  ([Basi](../product/bases.md)).

## Fuori dalla prima release

- [#9](https://github.com/Fubeo/Fub/issues/9) sincronizzazione distribuita:
  esclusa dalla prima release; resta OPEN come lavoro futuro. Watcher,
  catch-up, rejoin e sincronizzazione fra superfici restano capacità locali.
  Rientra in scope soltanto con una capacità end-to-end dimostrata.
- Collaborazione, publishing, AI e marketplace non sono capacità consegnate:
  il servizio di pubblicazione c'è nel codice, ma non un sito messo in linea
  ([#93](https://github.com/Fubeo/Fub/issues/93)).
- Le quote assolute CPU/RAM di processo per i plugin WASM restano fuori, per
  scelta scritta in `crates/fub-wasm-host/src/budgets.rs` (#58, chiusa): il
  limite è cooperativo, con un tetto alle istanze vive.

## Regola di avanzamento

Una capacità è consegnata quando è in `main` e possiede evidenza sufficiente
nei test e nella documentazione. Un criterio trasferito deve avere una issue
proprietaria esplicita; non può essere spuntato per inferenza. Una capacità
consegnata non torna incompleta soltanto perché un follow-up è aperto.

Chi consegna una capacità grande la aggiunge qui sopra, con la pagina che la
descrive e, se un cancello misurato è passato, i numeri in
[misure](../misure/README.md). Il lavoro che resta ha la sua riga in
[Da fare](../TODO.md), non in questa pagina.

## Fonti

- [Changelog](../../CHANGELOG.md)
- [Da fare](../TODO.md)
- [Issue aperte](https://github.com/Fubeo/Fub/issues)
- [La mappa del repository](../map/repo.md)
