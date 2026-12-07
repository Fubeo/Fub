# 0255 — I documenti di testo girano su WordCraft nel worker

- **Stato:** accettata
- **Data:** 2026-12-06
- **Ambito:** frontend, contratto
- **Sostituisce:** [0224](0224-scrittura-il-nucleo-del-testo-ricco.md); in parte [0209](0209-videoscrittura-come-proiezione.md) (l'editor) e [0226](0226-inchiostro-e-disegni-nei-documenti.md) (punti 3 e 5); allarga [0213](0213-provenienza-dei-motori-esterni.md) (un proprietario in più)
- **Sostituita da:** —

## Contesto

L'editor dei documenti di testo basato su ProseMirror (`editors/rich/`) e sulla proiezione `fub-rich` non impagina le pagine come Word, non condivide la geometria reale di WordCraft e costringe a mantenere due modelli paralleli di testo ricco. Le misure della sonda sul motore WordCraft compilato per `wasm32-unknown-unknown` in un worker dedicato (`PLAN-ui/sonda/MISURE.md`, inclusa la verifica su WebKit con compilazione in ~52 ms e apertura in ~189 ms) confermano che il motore può girare interamente nel worker del client con costi sostenibili e senza chiamate IPC a ogni battuta.

## Decisione

1. WordCraft v0.19.1 (`engine`, `layout`, `fonts`, `doc`, `docx`) viene compilato per `wasm32-unknown-unknown` senza alcun import esterno, dentro un module worker della stessa origine (mai un worker `blob:`). Il worker tiene modello, comandi, impaginazione, cursore e la lista di disegno di ogni pagina; non disegna pixel: la finestra dipinge tasselli Canvas2D usando caratteri `FontFace` creati dagli stessi byte letti dal motore.
2. L'host resta padrone del file sul disco: apre il documento, converte `.odt`, `.rtf` e `.doc` in un pacchetto `.docx` in memoria, esegue i controlli di preservazione, innesta le parti non modificate e scrive su disco. Il worker non vede mai il disco.
3. Fra worker e host passano i byte del pacchetto `.docx` tramite un contratto tipato dedicato (`crates/fub-host/src/document_package.rs`, `apps/client/src/host/contract-documents.ts`). Raster, codec e generazione PDF restano nativi nell'host.
4. Le chiamate WASM a ogni battuta sono ammesse soltanto dentro il worker dei documenti. Le chiamate IPC a ogni battuta restano sempre vietate.
5. Annulla per documento: esiste una sola sessione del motore e una sola cronologia di annulla per documento; ogni riquadro mantiene selezione, scorrimento e fuoco propri e invia la propria selezione con ogni comando.
6. Inchiostro nuovo o modificato: salvato come forma libera (`custGeom`) col tratto centrale più l'estensione `https://fubeo.github.io/ns/ink/1` con `fub:brush` (una delle 7 penne di `PEN_IDS`) e `fub:ink` (pressione e tempo codificati a delta). L'InkML scritto da Fub torna modificabile; l'InkML di altri resta opaco ed è elencato in «Che cosa manca?». L'inchiostro non toccato riscrive il proprio markup originale. Cambia il punto 3 della [0226](0226-inchiostro-e-disegni-nei-documenti.md).
7. Il PNG di ripiego delle immagini SVG (`asvg:svgBlip`) viene prodotto dall'host con `resvg` al salvataggio, non dal client. Cambia il punto 5 della [0226](0226-inchiostro-e-disegni-nei-documenti.md). In `.odt` l'inchiostro diventa SVG come oggi. Il punto 7 («Inserisci › Disegno», doppio clic o Invio per aprire il disegno) resta invariato.
8. ProseMirror esce dai documenti di testo (sostituisce la [0224](0224-scrittura-il-nucleo-del-testo-ricco.md)). La proiezione `fub-rich` v4 resta soltanto per migrare le bozze precedenti e per l'esportazione delle copie nell'host.
9. Proprietari di WordCraft (allarga [0213](0213-provenienza-dei-motori-esterni.md)): si aggiunge `fub-docx-wasm` (il ponte del worker) accanto a `fub-format-rich`, `fub-features` e `fub-host`; i crate `craft-*` copiati in `vendor/craft-libs` hanno gli stessi proprietari.

## Conseguenze

- Un modulo WASM di circa 7 MB brotli scaricato una volta sola e compilato in circa 250 ms (~52 ms su WebKit caldo).
- Circa 46 MB di memoria per documento aperto; caratteri gemelli distribuiti con Fub.
- Il correttore integrato del motore resta spento: la correzione ortografica continua a passare da `fub.proof`.
- Nuovi file del tema per il documento e per il vassoio d'ufficio; l'editor ProseMirror e `src/scrittura` vengono rimossi a transizione completata.

## Alternative scartate

- **Motore nativo nell'host che invia immagini:** richiederebbe un giro IPC a ogni tasto (vietato).
- **ProseMirror con pagine finte:** non riproduce l'impaginazione reale di Word.
- **Una seconda copia di WordCraft accanto alla 0.10:** aumenterebbe le librerie duplicate (invariante del repository).
- **Interfaccia `egui` del motore:** vietata dal presidio `check-motori.mjs`.

## Verifica

- Budget di dimensione e istanziazione del modulo `fub-docx-wasm`.
- Test del worker con il modulo WASM reale e test di specchio del contratto (`ts_document_package`, `contract-documents.test.ts`).
- Verifica CSP reale nelle scene del banco e nell'applicazione (fallisce a ogni violazione).
- Test di preservazione di andata e ritorno dell'inchiostro e delle parti opache in `fub-format-rich`.
