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

## Errori tipati (`DocumentPackageError`, tag `kind`)

- `conflict { current }` — revisione di base superata.
- `locked { reason }` — documento in sola lettura (`import`, `protected`, `lossy`).
- `too_large { limit }` — pacchetto o bozza oltre il tetto.
- `unreadable_package` — pacchetto o testata non leggibile (anche ripiego client per `kind` sconosciuti).
- `lossy { parts }` — salvataggio bloccato da perdita di parti non supportate.
- `exists` — creazione richiesta (`create: true`) su un percorso già esistente.
