# Misure della prova WASM (28/11/2026)

Motore WordCraft v0.19.1 compilato per `wasm32-unknown-unknown`, profilo `sonda`
(release, lto=true, codegen-units=1, panic=abort), porta C a mano
(scratchpad `apps/fub-probe/src/lib.rs`). Patch di prova: orologio e fuso dati
dall'host al posto di js-sys in `engine/src/cmd.rs`.

## Peso

| | byte |
|---|---|
| grezzo | 40 737 294 |
| senza sezioni custom (nomi, bindgen) | 37 560 543 |
| gzip -9 | 12 500 289 |
| brotli 11 | 7 156 047 |

Codice 30,3 MB, dati 7,1 MB (13 caratteri inclusi nel crate fonts: Source
Sans 3, Source Serif 4, Inter, JetBrains Mono).

Chi pesa nel codice (prime voci): core/alloc/serde ~25 %, wordcraft_engine
7,9 %, craft_image_codecs 6,5 %, wordcraft_doc 8,3 %, tiff 2,1 %, zune_jpeg
2,1 %, image 2,8 %, image_webp 1,3 %, exr 0,8 %, krilla (PDF) 1 %, craft_xlsx
0,7 %, skrifa+read_fonts 4,2 %, harfrust 1,5 %, craft_proof 1,6 %.

Import ancora presenti (contro ADR 0237, da togliere con patch):
`__wbindgen_placeholder__` (getRandomValues da getrandom 0.3 di craft-odf e
craft-offcrypto, getrandom 0.4 di zip; now; jspi_spawn_poll; throw) e
`__wbindgen_externref_xform__`. 1404 export (descrittori di wasm-bindgen).

## Tempi (documento generato di 48 pagine A4, Calibri→Carlito, giustificato)

| | WebKitGTK 2.54 (xvfb) | Chromium 149 headless |
|---|---|---|
| compilazione del modulo | 254 ms | 53 ms |
| istanza | 5 ms | 5 ms |
| 7 caratteri gemelli (3,6 MB) | 97 ms | 82 ms |
| apertura + impaginazione 48 pagine | 986 ms | 619 ms |
| battuta: scrittura + reimpaginazione (mediana / p95) | 0 / 1 ms | 0,1 / 0,2 ms |
| battuta: disegno della fascia della riga, raster del motore, scala 2 | 7 / 15–19 ms | 6 / 9–13 ms |
| Invio all'inizio (sposta 48 pagine) mediana / p95 | 13 / 40 ms | 5 / 22 ms |
| pagina intera raster 1191×1684 | 180 ms | 113 ms |
| memoria WASM dopo le prove | 45,6 MB | 45,6 MB |

WebKit arrotonda `performance.now()` al millisecondo nei worker.

## Che cosa dicono

1. L'impaginazione incrementale del motore è gratis alla battuta. Il costo è
   il raster software (tiny-skia): 7 ms a riga, 180 ms a pagina.
2. Il motore espone `wordcraft_layout::display::page_display` → `Vec<Draw>`
   (Glyphs con posizioni per lettera e testo per gruppo, Fill, Line, Image,
   Shape, Ink, Path, Figure, Turned, Rotated, Clip, Art, Mark). Fub può
   dipingere le pagine nella WebView da quell'elenco (Canvas2D, caratteri
   registrati con FontFace dagli stessi byte): testo con il rasterizzatore
   della WebView, immagini decodificate dalla WebView. Seconda sonda in corso
   (`fub_display`).
3. Togliendo raster, codec d'immagine, PDF e xlsx dal modulo del client il
   peso scende molto (export PDF e salvataggio pesante restano nativi
   nell'host, che è padrone del file).
4. Il controllo ortografico del motore è acceso di serie e in inglese:
   sottolinea tutto l'italiano. Fub deve dare lingua e dizionario o spegnerlo.

## Seconda sonda: Fub dipinge dall'elenco del motore (`fub_display`)

`fub_display(page)` serializza `page_display` in JSON (Glyphs con `[x, y,
gruppo]` per lettera, Fill, Line, Ink, Image; Figure/Turned/Rotated/Clip
appiattiti per la prova). Il thread principale registra gli stessi 7 file con
`FontFace` e dipinge con Canvas2D a scala 2: una `fillText` per parola, e una
parola si spezza quando la x attesa (`measureText`) scarta di oltre 0,25 pt.

| | WebKitGTK 2.54 (xvfb) | Chromium 149 headless |
|---|---|---|
| battuta: scrittura + impaginazione + elenco JSON della pagina (mediana / p95) | 1 / 1 ms | 0,5 / 0,8 ms |
| JSON di una pagina piena | 64 KB | 64 KB |
| pittura Fub pagina intera (parse + disegno), mediana / p95 / prima | 3 / 5 / 14 ms | 0,6 / 1,4 / 4,8 ms |
| pittura Fub della sola fascia della riga | 0–1 ms | 0,2 / 0,3 ms |

Seconda corsa WebKit (macchina più scarica, carico 4): compilazione 52 ms,
apertura 48 pagine 189 ms, Invio all'inizio 3 / 4 ms. La prima corsa (254 ms,
986 ms, 13 / 40 ms) era a freddo: nel piano valgono i numeri peggiori.

Confronto a occhio (scratchpad `pagina-wk.png` raster del motore,
`pagina-wk-fub.png` pittura Fub): stesse righe, stesse andate a capo, stesso
giustificato, margine destro esatto. Mancano solo gli stili di linea
(ondulata del controllo ortografico disegnata dritta dalla prova): il pittore
vero implementa ogni `Stroke`.

## Decisione che ne segue

- Il modulo del client fa modello, comandi, impaginazione, posizione del
  cursore, elenco da disegnare. Non disegna pixel.
- Fub dipinge le pagine (Canvas2D a tasselli per pagina, testo con i
  caratteri registrati dagli stessi byte, immagini decodificate dalla
  WebView), e mette nel DOM cursore, selezione, segni di revisione, fumetti,
  maniglie, inchiostro vivo.
- Il raster del motore (wordcraft-render, tiny-skia, codec d'immagine) non
  entra nel modulo del client: resta nativo nell'host per miniature ed
  esportazione PDF.
