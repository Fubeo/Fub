# I motori Craft

Pagina sorella di [lo strato dei motori](motori.md) per le regole comuni ai
motori della famiglia Craft integrati sotto `vendor/` (fogli, documenti,
disegni e PDF), come stabilito in
[ADR 0253](../decisions/0253-una-base-per-i-motori-craft.md).

## Le librerie comuni dei motori

Le librerie condivise fra i motori Craft vivono in `vendor/craft-libs` a una
sola revisione per l'intero workspace Cargo:

- **Chi aggiorna:** ogni aggiornamento della copia pubblica viene portato in
  `vendor/craft-libs` in un passo esplicito e controllato dai presidi CI.
- **Come si aggiunge un crate:** un crate nuovo entra nell'elenco `gestiti`
  solo quando è referenziato dal workspace senza duplicare una versione già
  presente.
- **Revisione unica:** due motori Craft non possono puntare a revisioni diverse
  di `craft-libs` né a due versioni di `hayro`.
- **Intestazione delle patch:** ogni modifica locale in `vendor/` porta un
  commento in testa con il motivo e il riferimento al piano, così il diff
  rimane verificabile al prossimo aggiornamento.

### I dati delle lingue

Il correttore `craft-proof` porta in sé soltanto la lista di parole inglese
Moby; gli altri dizionari e i modelli di sillabazione li incorpora quando si
compila dalla cartella che
`CRAFT_I18N_DIR` nomina, e Fub la fissa in `.cargo/config.toml` sulla copia
`vendor/craft-i18n/` (i file che Fub portava già con WordCraft 0.10, i
dizionari inglesi SCOWL approvati il 2026-12-14 e l'elenco `manifest.toml`,
alla revisione di `craft-i18n.rev` di WordCraft v0.21.0; il perché e le licenze in
[`vendor/craft-i18n/UPSTREAM.md`](../../vendor/craft-i18n/UPSTREAM.md)). Senza
quella cartella l'inglese perderebbe le varianti per regione e cercherebbe i
dizionari Hunspell della macchina, e la sillabazione di italiano, tedesco,
polacco e portoghese resterebbe spenta: per questo la cartella sta nel
repository, `.cargo/config.toml` la impone (`force`) e chiede che ci sia tutta
(`CRAFT_I18N_REQUIRED = "1"`: un file che manca è un errore di compilazione,
non un avviso).

### Chi usa i crate di craft-libs

Dalla versione 0.19.1 WordCraft poggia sui crate di `vendor/craft-libs`
(formati, immagini, XML, ZIP, correttore). Il grafo, disegnato a pezzi di al più venti crate perché resti leggibile, è il seguito di
quelli di [panoramica](overview.md) e [disegno](disegno.md):
`crates/fub-abi/tests/dependency_invariant.rs` lo confronta con le dipendenze
vere, unendo i pezzi come per gli altri blocchi marcati `@grafo-dipendenze`. Di Fub soltanto
`fub-features` nomina un crate di craft-libs, il correttore `craft-proof`.

```mermaid
flowchart LR
    %% @grafo-dipendenze

    clx_fub_features["fub-features"]
    clx_wordcraft_doc["wordcraft-doc"]
    clx_wordcraft_docbin["wordcraft-docbin"]
    clx_wordcraft_docx["wordcraft-docx"]
    cl_codepage["craft-codepage"]
    cl_doc_binary["craft-doc-binary"]
    cl_docx["craft-docx"]
    cl_proof["craft-proof"]
    cl_wordmodel["craft-wordmodel"]
    cl_xml["craft-xml"]
    cl_zip["craft-zip"]

    clx_fub_features --> cl_proof
    clx_wordcraft_doc --> cl_codepage
    clx_wordcraft_doc --> cl_zip
    clx_wordcraft_docbin --> cl_doc_binary
    clx_wordcraft_docbin --> cl_wordmodel
    clx_wordcraft_docx --> cl_docx
    clx_wordcraft_docx --> cl_wordmodel
    clx_wordcraft_docx --> cl_xml
    clx_wordcraft_docx -.-> cl_zip
```

```mermaid
flowchart LR
    %% @grafo-dipendenze

    clx_wordcraft_formats["wordcraft-formats"]
    clx_wordcraft_geom["wordcraft-geom"]
    cl_flow["craft-flow"]
    cl_html["craft-html"]
    cl_image_codecs["craft-image-codecs"]
    cl_latex["craft-latex"]
    cl_markdown["craft-markdown"]
    cl_math["craft-math"]
    cl_metafile["craft-metafile"]
    cl_mime["craft-mime"]
    cl_odf["craft-odf"]
    cl_ods["craft-ods"]
    cl_rtf["craft-rtf"]
    cl_sheet["craft-sheet"]
    cl_tiff["craft-tiff"]
    cl_wordmodel["craft-wordmodel"]
    cl_xls["craft-xls"]
    cl_xlsx["craft-xlsx"]
    cl_zip["craft-zip"]

    clx_wordcraft_formats --> cl_flow
    clx_wordcraft_formats --> cl_html
    clx_wordcraft_formats --> cl_latex
    clx_wordcraft_formats --> cl_markdown
    clx_wordcraft_formats --> cl_math
    clx_wordcraft_formats --> cl_metafile
    clx_wordcraft_formats --> cl_mime
    clx_wordcraft_formats --> cl_odf
    clx_wordcraft_formats --> cl_ods
    clx_wordcraft_formats --> cl_rtf
    clx_wordcraft_formats --> cl_sheet
    clx_wordcraft_formats --> cl_wordmodel
    clx_wordcraft_formats --> cl_xls
    clx_wordcraft_formats --> cl_xlsx
    clx_wordcraft_formats --> cl_zip
    clx_wordcraft_formats -.-> cl_image_codecs
    clx_wordcraft_geom --> cl_image_codecs
    clx_wordcraft_geom --> cl_tiff
```

```mermaid
flowchart LR
    %% @grafo-dipendenze

    cl_cfb["craft-cfb"]
    cl_codepage["craft-codepage"]
    cl_dds["craft-dds"]
    cl_doc_binary["craft-doc-binary"]
    cl_docx["craft-docx"]
    cl_drawingml["craft-drawingml"]
    cl_flow["craft-flow"]
    cl_html["craft-html"]
    cl_image_codecs["craft-image-codecs"]
    cl_jpeg["craft-jpeg"]
    cl_latex["craft-latex"]
    cl_markdown["craft-markdown"]
    cl_math["craft-math"]
    cl_metadata["craft-metadata"]
    cl_mime["craft-mime"]
    cl_offcrypto["craft-offcrypto"]
    cl_opc["craft-opc"]
    cl_tiff["craft-tiff"]
    cl_wordmodel["craft-wordmodel"]
    cl_xml["craft-xml"]

    cl_doc_binary --> cl_cfb
    cl_doc_binary --> cl_codepage
    cl_doc_binary --> cl_offcrypto
    cl_doc_binary --> cl_wordmodel
    cl_docx --> cl_drawingml
    cl_docx --> cl_math
    cl_docx --> cl_offcrypto
    cl_docx --> cl_opc
    cl_docx --> cl_wordmodel
    cl_docx --> cl_xml
    cl_docx -.-> cl_cfb
    cl_docx -.-> cl_flow
    cl_drawingml --> cl_xml
    cl_flow --> cl_wordmodel
    cl_html --> cl_codepage
    cl_html --> cl_flow
    cl_html --> cl_math
    cl_html --> cl_mime
    cl_html --> cl_wordmodel
    cl_image_codecs --> cl_dds
    cl_image_codecs --> cl_jpeg
    cl_image_codecs --> cl_metadata
    cl_image_codecs --> cl_tiff
    cl_latex --> cl_flow
    cl_latex --> cl_math
    cl_latex --> cl_mime
    cl_latex --> cl_wordmodel
    cl_latex -.-> cl_markdown
    cl_markdown --> cl_flow
    cl_markdown --> cl_html
    cl_markdown --> cl_wordmodel
    cl_math --> cl_xml
    cl_metadata --> cl_tiff
    cl_mime --> cl_codepage
```

```mermaid
flowchart LR
    %% @grafo-dipendenze

    cl_cfb["craft-cfb"]
    cl_codepage["craft-codepage"]
    cl_drawingml["craft-drawingml"]
    cl_flow["craft-flow"]
    cl_html["craft-html"]
    cl_markdown["craft-markdown"]
    cl_math["craft-math"]
    cl_metafile["craft-metafile"]
    cl_mime["craft-mime"]
    cl_odf["craft-odf"]
    cl_ods["craft-ods"]
    cl_offcrypto["craft-offcrypto"]
    cl_opc["craft-opc"]
    cl_rtf["craft-rtf"]
    cl_sheet["craft-sheet"]
    cl_wordmodel["craft-wordmodel"]
    cl_xls["craft-xls"]
    cl_xlsx["craft-xlsx"]
    cl_xml["craft-xml"]
    cl_zip["craft-zip"]

    cl_odf --> cl_flow
    cl_odf --> cl_math
    cl_odf --> cl_metafile
    cl_odf --> cl_wordmodel
    cl_odf --> cl_xml
    cl_odf --> cl_zip
    cl_odf -.-> cl_html
    cl_odf -.-> cl_markdown
    cl_ods --> cl_odf
    cl_ods --> cl_sheet
    cl_ods --> cl_xml
    cl_ods -.-> cl_ods
    cl_offcrypto --> cl_cfb
    cl_offcrypto --> cl_xml
    cl_opc --> cl_xml
    cl_opc --> cl_zip
    cl_rtf --> cl_codepage
    cl_rtf --> cl_flow
    cl_rtf --> cl_metafile
    cl_rtf --> cl_mime
    cl_rtf --> cl_wordmodel
    cl_wordmodel --> cl_math
    cl_xls --> cl_cfb
    cl_xls --> cl_sheet
    cl_xls -.-> cl_xls
    cl_xlsx --> cl_drawingml
    cl_xlsx --> cl_opc
    cl_xlsx --> cl_sheet
    cl_xlsx --> cl_xml
    cl_xlsx -.-> cl_xlsx
    cl_zip -.-> cl_zip
```

Il motore del client: `fub-docx-wasm`, il [ponte](documenti-nel-client.md) che
il worker dei documenti istanzia, con il motore, l'impaginazione e i caratteri
di WordCraft. Dall'host, `fub-format-rich` prende il lettore dei metafile e le
regole di disegno dell'impaginazione per le rese in PNG delle immagini TIFF,
EMF e WMF che la pagina dell'editor non decodifica. I test del ponte usano
anche `fub-format-rich`, per salvare sul file ciò che il motore scrive.

```mermaid
flowchart LR
    %% @grafo-dipendenze

    clx_fub_docx_wasm["fub-docx-wasm"]
    clx_fub_format_rich["fub-format-rich"]
    clx_wordcraft_doc["wordcraft-doc"]
    clx_wordcraft_docbin["wordcraft-docbin"]
    clx_wordcraft_docx["wordcraft-docx"]
    clx_wordcraft_engine["wordcraft-engine"]
    clx_wordcraft_fonts["wordcraft-fonts"]
    clx_wordcraft_formats["wordcraft-formats"]
    clx_wordcraft_geom["wordcraft-geom"]
    clx_wordcraft_layout["wordcraft-layout"]
    cl_codepage["craft-codepage"]
    cl_metafile["craft-metafile"]
    cl_mime["craft-mime"]
    cl_odf["craft-odf"]
    cl_proof["craft-proof"]
    cl_ssip["craft-ssip"]
    cl_zip["craft-zip"]

    clx_fub_docx_wasm --> clx_wordcraft_doc
    clx_fub_docx_wasm --> clx_wordcraft_docx
    clx_fub_docx_wasm --> clx_wordcraft_engine
    clx_fub_docx_wasm --> clx_wordcraft_fonts
    clx_fub_docx_wasm --> clx_wordcraft_geom
    clx_fub_docx_wasm --> clx_wordcraft_layout
    clx_fub_format_rich --> cl_metafile
    clx_fub_format_rich --> clx_wordcraft_layout
    clx_wordcraft_engine --> cl_codepage
    clx_wordcraft_engine --> cl_metafile
    clx_wordcraft_engine --> cl_mime
    clx_wordcraft_engine --> cl_odf
    clx_wordcraft_engine --> cl_proof
    clx_wordcraft_engine --> cl_ssip
    clx_wordcraft_engine --> clx_wordcraft_doc
    clx_wordcraft_engine --> clx_wordcraft_docbin
    clx_wordcraft_engine --> clx_wordcraft_docx
    clx_wordcraft_engine --> clx_wordcraft_fonts
    clx_wordcraft_engine --> clx_wordcraft_formats
    clx_wordcraft_engine --> clx_wordcraft_geom
    clx_wordcraft_engine --> clx_wordcraft_layout
    clx_fub_docx_wasm -.-> clx_fub_format_rich
    clx_wordcraft_engine -.-> cl_zip
    clx_wordcraft_layout --> cl_metafile
    clx_wordcraft_layout --> cl_proof
    clx_wordcraft_layout --> clx_wordcraft_doc
    clx_wordcraft_layout --> clx_wordcraft_fonts
    clx_wordcraft_layout --> clx_wordcraft_geom
```

## Buffer condivisi dei documenti nel budget di memoria

Un motore come PdfCraft tiene il documento aperto in un buffer condiviso
(`Arc<Vec<u8>>`) passato fra host e motore. `Budget::registra_buffer` in
`crates/fub-motori/src/memoria.rs` registra una `Weak<Vec<u8>>`:

- due registrazioni dello stesso `Arc` contano una volta sola (`Weak::ptr_eq`);
- alla caduta dell'ultimo `Arc` il buffer esce dal conto automaticamente;
- `Budget::usati()` e `Budget::rispetta()` sommano i byte dei buffer vivi con
  aritmetica a saturazione (`u64::saturating_add`), ma `rispetta()` scarica
  **solo** dalle `Cache` iscritte, mai dai buffer dei documenti aperti.

## Il motore dei PDF

Secondo [ADR 0254](../decisions/0254-pdfcraft-al-posto-di-pdfjs.md), il
passaggio da `pdf.js` a PdfCraft si articola su due componenti distinti dietro
la stessa interfaccia `PdfEngine` della vista:

- **`fub-pdf-wasm`** (worker della WebView): espone apertura del documento,
  misure di pagina, sommario, `pageText` e `renderTile` (compresa la carta da
  notte) senza dipendere da `fub-host` né da Tauri. La password di un PDF
  protetto resta solo in memoria nel worker.
- **`fub-format-pdf`** (adattatore nativo nell'host): usa PdfCraft con le
  parti di rete, GPU, OCR e JS spente per estrarre il testo nell'indice del
  vault e per il salvataggio verificato (`pdf_save`, incrementale sui PDF
  firmati). Registra i buffer dei documenti in `fub-motori` tramite
  `Budget::registra_buffer`.

## Librerie vietate ed eccezioni

`.github/scripts/check-motori.mjs` controlla sull'albero `normal` con
`--all-features --target all` sia l'interfaccia delle app Craft sia l'elenco
`vietate` in `docs/reference/budgets.json` (GPU, rete, OCR, motori JS,
crittografia nativa). Un'eccezione legittima già presente nel prodotto si
dichiara in `permessi` come `[libreria, genitore, perché]`; qualsiasi altra
catena fallisce il presidio stampando il percorso completo.


