# craft-libs vendorizzato

Questa cartella contiene i crate di
[craft-libs](https://github.com/storytold/craft-libs) che WordCraft v0.19.1
usa per i crate che Fub compilerà: la loro chiusura, non tutta la libreria.
WordCraft li prende via Git a una revisione fissa, e `deny.toml` ammette
soltanto crates.io (`unknown-git = "deny"`): per questo sono copiati qui.
Per ora nessun crate di Fub li usa; li prenderà la copia di WordCraft v0.19.1
(il piano dell'editor dei documenti, `piano/cornice-office`, compito T4).

Il fork [`Fubeo/craft-libs`](https://github.com/Fubeo/craft-libs) è il mirror:
il campo `mirror` di `upstream.lock` lo nomina, e `verify-upstream` prova la
revisione anche lì.

## Riferimento

- repository: `https://github.com/storytold/craft-libs`
- commit: `93dac78c93a7f1fd66e2022edeb089233b1dc45a` (2026-11-17), quello che
  il `Cargo.lock` di WordCraft v0.19.1 fissa per craft-libs
- licenza del codice: `MIT OR Apache-2.0` (`LICENSE-MIT`, `LICENSE-APACHE`),
  la stessa per ogni crate copiato
- dimensione: 31 crate, 18 MB, circa 320.000 righe di Rust (compresi test e
  fixture)

## Come è misurata la chiusura

Con `cargo tree -e normal,build` in un checkout di WordCraft v0.19.1, per
`wasm32-unknown-unknown` e per Linux, su `wordcraft-doc`, `-docx`, `-docbin`,
`-formats`, `-geom`, `-engine`, `-layout`, `-fonts` e `craft-proof`. I crate
che ne escono, meno quelli esclusi qui sotto, sono copiati; in più i due
`testkit` che servono soltanto ai test della copia.

## Cosa è copiato

| Percorso qui | Perché |
|---|---|
| `crates/cfb`, `codepage`, `doc-binary`, `offcrypto`, `rtf` | i formati vecchi: `.doc`, `.rtf`, i file cifrati |
| `crates/docx`, `opc`, `xml`, `zip`, `drawingml`, `wordmodel`, `flow` | il `.docx` e il modello del documento |
| `crates/odf`, `ods` | `.odt` (`ods` lo vuole `wordcraft-formats`) |
| `crates/sheet`, `xls`, `xlsx` | le tabelle incollate e importate (`wordcraft-formats`) |
| `crates/html`, `markdown`, `latex`, `math`, `mime` | copia e incolla, equazioni, riconoscimento del tipo |
| `crates/image-codecs`, `jpeg`, `tiff`, `dds`, `metadata`, `metafile` | le immagini dentro i documenti |
| `crates/proof` | il correttore (`craft-proof`) |
| `crates/testkit`, `media-testkit` | soltanto i test della copia (dipendenze di sviluppo) |
| `licenses/jpeg-encoder-0.6.1/` | gli avvisi di `jpeg-encoder`, che `crates/image-codecs/NOTICE` cita |
| `LICENSE-MIT`, `LICENSE-APACHE`, `NOTICE`, `ATTRIBUTION.md` | le licenze e gli avvisi |
| `rustfmt.toml` | lo stile dell'upstream |

## Cosa non è copiato, e perché

| Crate | Perché resta fuori |
|---|---|
| `craft-pdf` (e con lui `krilla`, `hayro`, `craft-svg`, `craft-stream-codecs`) | lo tira dentro soltanto `wordcraft-pdf`, la stampa in PDF di WordCraft, che Fub non copia; `wordcraft-engine` lo nomina senza feature, e il compito che copierà il motore ce lo metterà dietro con una patch |
| `craft-font-store`, `craft-font-catalog`, `craft-atomic` | lo scaricamento dei pacchetti di caratteri, solo nativo; Fub ha i suoi caratteri gemelli |
| `craft-ssip` | la lettura ad alta voce su Linux (Speech Dispatcher), solo nativa |
| `craft-heif`, `craft-video` | i decodificatori HEIF e AV1, dietro le feature non di default `heif` e `avif-decode` di `craft-image-codecs` (patch `0002`) |
| ogni altro crate di craft-libs (interfaccia, finestre, stampa, audio, video, CAD, RAW…) | nessun crate della chiusura lo usa |

## Le patch

| Patch | Che cosa fa |
|---|---|
| `0001-notice-del-materiale-copiato.patch` | il `NOTICE` elenca soltanto il materiale di terzi di questa copia: i dati di `craft-proof`, la provenienza di `craft-image-codecs` e l'avviso di `jpeg-encoder` |
| `0002-senza-heif-e-av1.patch` | `craft-image-codecs` senza le feature `heif` e `avif-decode` e le loro dipendenze (`craft-heif`, `craft-video`); il codice dietro i loro `cfg` resta com'è, e il `Cargo.toml` di questa cartella dichiara i due nomi in `check-cfg` |

`cargo deny check licenses advisories` sul workspace della copia, con il
`deny.toml` di Fub: licenze tutte ammesse. Gli avvisi RUSTSEC su `zip` che il
piano temeva non ci sono (la copia ha `zip` 9.1.3): nessuna patch per `zip`.
`serde_json`, `serde` e `pin-project-lite` nel lock sono alle versioni del
`Cargo.lock` di Fub, che chiudono RUSTSEC-2026-0649, -0650, -0659 e tre crate
ritirati. Resta un avviso: `chrono` 0.4.45 senza manutenzione
(RUSTSEC-2026-0543). Fub ha la stessa versione, e `deny.toml` lo segnala solo
per le dipendenze dirette del workspace (`unmaintained = "workspace"`): qui lo
è, in Fub sarà indiretta.

## Il workspace

`Cargo.toml` e `Cargo.lock` di questa cartella sono di Fub: un workspace con
i soli crate copiati, fuori da quello di Fub (`exclude` nel `Cargo.toml`
radice). `[workspace.dependencies]` ha le righe dell'upstream per le sole
dipendenze che i crate copiati ereditano; `rayon` ha la riga di Fub
(`vendor.mjs` vuole le stesse versioni dove i due workspace si incontrano).
Il lock è quello dell'upstream alla stessa revisione, ridotto da Cargo ai
pacchetti che restano.

## Controllare e aggiornare

```text
node tools/vendor-craft/vendor.mjs craft-libs check
cargo test --manifest-path vendor/craft-libs/Cargo.toml --workspace --locked --no-fail-fast
node tools/vendor-craft/vendor.mjs craft-libs update --rev <sha>
node tools/vendor-craft/vendor.mjs craft-libs gate
```

La revisione segue quella del `Cargo.lock` di WordCraft: si aggiorna insieme
a `vendor/wordcraft/`.
