# Il pacchetto dei documenti

> **Per chi:** chi lavora al ponte fra host e worker del motore documenti (`.docx`, `.odt`, `.rtf`, `.doc`).
> **Risultato:** conoscere forme, limiti e codici d'errore del contratto del pacchetto.

L'host resta padrone del file sul disco e scambia con il worker i byte del pacchetto `.docx` (conversione in memoria per `.odt`, `.rtf`, `.doc`). Le forme vivono in `crates/fub-host/src/document_package.rs`, specchiate in `apps/client/src/host/contract-documents.ts` e verificate tramite `apps/client/src/__fixtures__/document-package.json`.

## Forme

- **`PackageMeta`**: `{ v: 1, format: "docx" | "odt" | "rtf" | "doc", readonly: "import" | "protected" | "lossy" | null, missing: string[], lang: string | null, body_only: boolean, size: number }`. L'elenco `missing` ha al più 64 voci (`MISSING_MAX`, oltre chiude con `…`); una `lang` vuota viene normalizzata a `null`.
- **`DocumentWriteHeader`** (testata HTTP `x-fub-document-write`): `{ id, base, vault?, open?, create }`, dove `base` è la revisione `u64` scritta come stringa decimale; campi sconosciuti o `base` non numerica sono rifiutati.
- **`DocumentText::Package`** (`"package"`): affianca `"source"` e `"grid_journal"` per i documenti aperti come pacchetto.

## Limiti

- Pacchetto massimo in memoria: `256 MiB` (`PACKAGE_MAX_BYTES`).
- Bozza di recupero massima: `64 MiB` (`DRAFT_PACKAGE_MAX_BYTES`), con testata `fub-docx-pacchetto` e versione `1`.

## Comandi

L'editor dei documenti legge e scrive il documento come pacchetto intero, con le stesse prove della proiezione ([Contratto IPC](ipc-contract.md#documenti-di-videoscrittura)); i comandi girano fuori dal thread principale.

- `read_document { id, vault?, open?, prefer: "package" }`: per un documento di videoscrittura `text` è vuoto, `text_kind` è `"package"` e `package` porta i `PackageMeta`, con le prove d'apertura sotto la chiave `open`; ogni altro documento risponde come sempre. Un altro valore di `prefer` è `BadArgs`.
- `read_document_package { id, vault?, base }`: i byte del pacchetto come corpo binario (`ArrayBuffer`), un `.docx` com'è e un `.odt`, un `.rtf` o un `.doc` convertiti in memoria. `base` è la revisione letta con i metadati: un file cambiato nel frattempo è `conflict { current }`.
- `write_document_package`: i byte come corpo binario, i parametri in `DocumentWriteHeader` (testata `x-fub-document-write`, JSON con percent-encoding, al più 16 KiB; mancante, malformata o con campi sconosciuti è `BadArgs`). Dentro il turno di scrittura confronta la `base`, salva un `.docx` per innesto (`fub_format_rich::save_package`: le parti che il pacchetto non cambia restano byte per byte) e scrive con il CAS della stessa revisione; dà la revisione nuova. Un pacchetto uguale al file non scrive; un errore di scrittura lascia il file com'era.
- `read_document_font { family, bold, italic }`: i byte del file del carattere installato nel sistema per la famiglia `family` nello stile chiesto, come corpo binario; vuoto quando il sistema non ha la famiglia o quello stile (mai lo stile più vicino), quando il file non si legge o supera `32 MiB` (`FONT_FILE_MAX_BYTES`, una raccolta `.ttc` conta intera). Si cerca per nome, senza vault, nelle cartelle dei caratteri del sistema e dell'utente (`fub_format_rich::assets`), mai un carattere compilato in WordCraft; il catalogo si costruisce alla prima richiesta e le risposte si ricordano. Un nome vuoto, con caratteri di controllo o oltre 128 caratteri (`FAMILY_MAX_CHARS`) è `BadArgs`. Sotto Flatpak si vedono solo i caratteri che il manifest espone.
- `read_document_rendition`: i byte di un'immagine del documento come corpo binario (`InvokeBody::Raw`, al più `64 MiB`, `RENDITION_INPUT_MAX_BYTES`, oltre è `BadArgs` prima della copia), e in risposta il suo PNG come corpo binario: un TIFF (la prima pagina, col decodificatore delle immagini di WordCraft, entro 512 MiB di memoria) o un EMF o un WMF (il lettore dei metafile di craft-libs, disegnato con `tiny-skia` e le regole di disegno di WordCraft, testo compreso), a due pixel per pixel CSS e col lato lungo al più `4096` px (si riduce). Vuoto quando non c'è resa: un altro formato, un file che non si legge, oltre 10 s. Senza vault: i byte li manda il client, che li ha già letti dal pacchetto. Le rese sono una alla volta e si ricordano per impronta del contenuto (64 MiB, `fub_format_rich::assets::rendition`).
- `.odt`, `.rtf` e `.doc` si leggono convertiti e in sola lettura (`import`): si salvano con nome con `create: true` su un nome `.docx` che non c'è (`exists` se c'è), e i byte devono essere un `.docx` leggibile.

Gli errori del contratto escono nella forma di `DocumentPackageError`; quelli dell'host (vault chiuso, file sparito, nome che non è un documento di videoscrittura) restano `PluginError`, senza `current`. Sul client `api.readPackage` e `api.writePackage` (`apps/client/src/host/document-package-transport.ts`) soddisfano `DocumentPackagePort`: `readPackage` dà `{ meta, bytes, revision }` e rilegge fino a tre volte se il file cambia fra metadati e byte; gli errori del contratto diventano `DocumentPackageFailure`.

## Errori tipati (`DocumentPackageError`, tag `kind`)

- `conflict { current }` — revisione di base superata.
- `locked { reason }` — documento in sola lettura (`import`, `protected`, `lossy`).
- `too_large { limit }` — pacchetto o bozza oltre il tetto.
- `unreadable_package` — pacchetto o testata non leggibile (anche ripiego client per `kind` sconosciuti).
- `lossy { parts }` — salvataggio bloccato da perdita di parti non supportate: `block:N` per un blocco chiuso del corpo cambiato, `outside` per una parte fuori dal corpo che il codec non riscrive senza perdite.
- `exists` — creazione richiesta (`create: true`) su un percorso già esistente.
