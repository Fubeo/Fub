# 2026-12-21, le licenze dei motori Craft

Questa pagina è il censimento delle licenze dei tre motori Craft che i piani
portano dentro Fub (piano `cornice-pdf`, T31): ogni pacchetto Rust la cui
licenza non è MIT o Apache-2.0, ogni risorsa incorporata (caratteri, CMap,
profili colore, dizionari, modelli) e ogni pezzo di codice C. Per ciascuna
riga dice chi la porta, se `deny.toml` la ammette già, se serve un avviso in
`THIRD_PARTY_NOTICES.md` e che cosa si raccomanda.

> **Per chi:** chi copia PdfCraft (T33) e chi pianificherà LightCraft e
> PhotoCraft.
> **Risultato:** il motore di PdfCraft con stampa, firma, OCR e JavaScript
> spenti porta solo licenze che `deny.toml` ammette già e nessun codice C.
> I caratteri Foxit (BSD-3-Clause) sono negli avvisi; le CMap di Adobe ci
> vanno quando un pacchetto le accende, e `check-avvisi.mjs` lo controlla, come
> i caratteri OFL che la copia tiene. Nessuna riga rossa
> per PdfCraft; LightCraft ha tre righe da tenere fuori.

La regola che il manutentore ha scelto per queste righe sta in
[`decisioni.md`](../project/decisioni.md), «Licenze dei motori Craft».

## Come è stato letto

- Sorgenti: `storytold/pdfcraft` al tag `v0.22.0` (`ac140f8`),
  `storytold/lightcraft` `v0.22.0` (`84fad67`), `storytold/photocraft`
  `v0.23.1` (`45066c4`), scaricati in una cartella temporanea e cancellati
  dopo la lettura. Le copie `Fubeo/pdfcraft`, `Fubeo/lightcraft` e
  `Fubeo/photocraft` previste dalla scelta D8 sono nate il 2026-12-21 come
  copie di quegli originali e portano gli stessi tre commit ai tre tag.
- Pacchetti: `cargo metadata --locked` su ciascun `Cargo.lock` (nessuna
  compilazione, nessuno script eseguito), dipendenze normali e di build
  raggiungibili dai membri del workspace, quelle di sviluppo escluse.
  «Ammessa» vuol dire una scelta di licenza che sta tutta nell'elenco `allow`
  di `deny.toml`.
- Risorse: `NOTICE`, `ATTRIBUTION.md` e `LICENSES.toml` dei motori, e una
  ricerca di caratteri, CMap, profili ICC, modelli e file C fuori da `tests/`.

## PdfCraft, la parte che Fub tiene

T33 tiene `pdfcraft-engine` e spegne a compilazione stampa (`pdfcraft-print`),
firma nativa (`pdfcraft-sign`), OCR (`pdfcraft-ocr`) e JavaScript
(`pdfcraft-js`). Così restano 301 pacchetti, 269 MIT o Apache-2.0; i nativi
sono solo `rayon-core` e `wasm-bindgen-shared`, che non contengono C.

| Licenza | Chi la porta | In `deny.toml` | Avviso | Raccomandazione |
|---|---|---|---|---|
| BSD-3-Clause | `alloc-no-stdlib`, `alloc-stdlib`, `exr`, `lebe`, `subtle` | sì | no: le governano `deny.toml` e lo SBOM | entra |
| BSD-3-Clause AND MIT | `brotli` 8.0.4 | sì | no | entra |
| Unicode-3.0 | i crate `icu_*`, `zerovec`, `yoke`, `litemap`, `tinystr`, `writeable`, `potential_utf` | sì | l'avviso dei dati ICU4X (`icu_segmenter_data`, dizionari thai, lao, khmer e birmano) | entra, con l'avviso |
| Zlib | `foldhash` 0.2.0, `zlib-rs` | sì | no | entra |

Le risorse che la parte tenuta incorpora:

| Risorsa | Licenza | Chi la porta | Avviso | Raccomandazione |
|---|---|---|---|---|
| I 14 caratteri standard di Foxit (sostituti dei caratteri PDF di base) | BSD-3-Clause, «Copyright 2014 PDFium Authors» | `hayro-interpret`, funzione `embed-fonts` | sì, il testo di `LICENSE_FOXIT` | entra: senza, un PDF che non incorpora i suoi caratteri si legge male |
| CMap di Adobe (testo cinese, giapponese, coreano) | BSD-3-Clause, «Copyright 1990-2023 Adobe» | `hayro-cmap` | sì, e il nome di Adobe non si usa per promuovere Fub | entra |
| Profilo colore `CGATS001Compat-v2-micro.icc` | CC0-1.0 | `hayro-interpret` | no | entra |
| Inter, JetBrains Mono | OFL-1.1 | `assets/fonts/` (caratteri dell'interfaccia egui) | il file `OFL-*.txt` accanto | non serve: l'interfaccia è quella di Fub; si lascia fuori |
| Dancing Script | OFL-1.1, nome riservato «Dancing Script» | `assets/fonts/` (aspetto della firma scritta) | il file `OFL-DancingScript.txt` accanto | entra solo se la firma scritta lo usa, col suo file di licenza |
| Caratteri di `craft-fonts` (BIZ UDPGothic, Shippori Mincho, BIZ UDMincho, Noto Sans Thai) | OFL-1.1 | ingresso facoltativo della build (`CRAFT_FONTS_DIR`) | il file `OFL-*.txt` di ciascuno | fuori per ora: i caratteri di ripiego di Fub restano quelli già suoi |
| Nome, marchio e logo ArtCraft (`docs/brand/`) | marchio, non libero | il repository | no | fuori: la copia non tiene `docs/brand/` |

## PdfCraft intero, le parti spente

Quello che le parti spente porterebbero, scritto perché un domani qualcuno
potrebbe volerle accendere.

| Licenza o codice | Chi la porta | In `deny.toml` | Raccomandazione |
|---|---|---|---|
| Codice C e assembly di crittografia: `aws-lc-sys` (ISC, Apache-2.0, MIT, BSD-3-Clause) | `pdfcraft-sign` ← `aws-lc-rs` | le licenze sì, il codice C è un'altra domanda | resta spento; per riaccendere la firma prima un'alternativa tutta in Rust, il C solo col sì del manutentore |
| `ring` (Apache-2.0 AND ISC, C e assembly) | `pdfcraft-sign` ← `rustls` | sì; Fub lo ha già nel suo `Cargo.lock` | resta spento con la firma |
| CDLA-Permissive-2.0 | `webpki-root-certs` (i certificati radice) | **no** | resta spento con la stampa; da ammettere solo se una parte tenuta lo chiede |
| BSD-3-Clause | `curve25519-dalek`, `ed25519-dalek`, `verifysign`, `winprint`, `tiny-skia` | sì | segue la sua parte |
| BSL-1.0 | `clipboard-win`, `error-code` (interfaccia egui su Windows) | sì | fuori con l'interfaccia |
| ISC | `rustls-webpki`, `untrusted`, `libloading` | sì | segue la sua parte |
| Ubuntu Font Licence 1.0, Bitstream Vera, MIT | caratteri di egui (`epaint_default_fonts`) | non è un crate da controllare | fuori con l'interfaccia |

## LightCraft e PhotoCraft

Nessun pacchetto Rust con licenza copyleft; le stesse famiglie di PdfCraft
(BSD-2-Clause per `rav1e`, `av1-grain`, `v_frame` in LightCraft; Zlib,
Unicode-3.0, BSL-1.0). Codice C: `ring` in entrambi (aggiornamenti e
scaricamenti, `craft-update`, `lightcraft-fetch`), `aws-lc-sys` in PhotoCraft
tramite `ureq`, e in PhotoCraft le librerie di sistema della cattura dello
schermo (`pipewire-sys`, `libspa-sys`, `clang-sys` per `bindgen`) e
`yeslogic-fontconfig-sys`.

Le righe da decidere quando quei piani partiranno:

| Riga | Licenza | Motore | Raccomandazione |
|---|---|---|---|
| Pesi del modello SAM 3 | Meta SAM License, non OSI | LightCraft, scaricati su richiesta | **rossa**: fuori; Fub non li offre |
| Pesi RawNIND per togliere il rumore | GPL-3.0 | LightCraft, funzione facoltativa `rawnind-model` | **rossa**: fuori, la funzione resta spenta |
| Nomi dei luoghi GeoNames | CC-BY-4.0 | LightCraft, scaricati su richiesta | **gialla**: fuori finché non si decide il riconoscimento da mostrare |
| `crates/segment` | solo Apache-2.0 (codice di Hugging Face) | LightCraft | entra se serve: Apache-2.0 è ammessa |
| Matrici colore delle fotocamere | Apache-2.0 e CIE CC-BY-4.0 | LightCraft, `spectral_table.rs` | **gialla**: entra con l'avviso della CIE, da chiedere quando il piano parte |
| Elenco di parole SCOWL | licenza SCOWL, non SPDX | PhotoCraft, `assets/dict/` | **gialla**: da chiedere quando il piano parte |
| Pesi di `libfacedetection` | BSD-3-Clause | PhotoCraft, riconoscimento dei volti | entra con l'avviso |
| Inter, JetBrains Mono, i caratteri di `craft-fonts` | OFL-1.1 | entrambi | come per PdfCraft |
| Icone Lucide | ISC e MIT | entrambi | entrano se servono, con l'avviso |

## Che cosa cambia per T33

- Nessuna licenza nuova in `deny.toml` per la parte tenuta.
- `THIRD_PARTY_NOTICES.md` riceve gli avvisi dei caratteri Foxit, delle CMap
  di Adobe e dei dati ICU4X, e quello di Dancing Script se la firma scritta
  lo tiene, col suo file di licenza accanto al carattere.
- Se la parte tenuta tirasse dentro un pacchetto con licenza o codice C non
  elencati qui, T33 si ferma, come dice il piano.
