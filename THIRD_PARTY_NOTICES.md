# Materiale di terzi

Questo file raccoglie gli avvisi di copyright e i testi di licenza del
materiale di terzi che Fub porta con sé: il codice copiato o da cui deriva, i
caratteri, le icone, i dati delle lingue e ciò che le librerie incorporano.
`node .github/scripts/check-avvisi.mjs` controlla che ogni carattere e ogni
cartella di `vendor/` compaiano qui.

Le dipendenze dichiarate nei manifest (`Cargo.toml`, `package.json`) non
stanno qui: le governano `deny.toml` e lo SBOM, e le loro licenze entrano in
ogni pacchetto di Fub nel file che scrive `packaging/licenze/licenze.mjs`,
insieme a questi avvisi.
Il logo in `assets/logo/` non è materiale di terzi né codice: è dell'autore,
con tutti i diritti riservati ([`assets/logo/LICENZA.md`](assets/logo/LICENZA.md)).

## Stabilizzatore del tratto

Derivato da codice di PhotoCraft, distribuito sotto `MIT OR Apache-2.0`; Fub
lo usa sotto la licenza MIT.

- Copyright (c) 2026 ArtCraft Team and the PhotoCraft contributors.
- File derivati in Fub: `crates/fub-ink/src/stabilizer.rs` e
  `apps/client/src/ink/input/stabilizer.ts`.

```text
MIT License

Copyright (c) 2026 ArtCraft Team and the PhotoCraft contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Anteprima incrementale del tratto

Derivata da perfect-freehand 1.2.3, distribuito sotto licenza MIT. Il
pacchetto è anche una dipendenza dichiarata del client; l'avviso sta qui perché
Fub ne ripete i due passi del contorno in forma incrementale.

- Copyright (c) 2021 Stephen Ruiz Ltd.
- File derivato in Fub: `apps/client/src/ink/pf1-live.ts`.

```text
MIT License

Copyright (c) 2021 Stephen Ruiz Ltd

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Compressione dei disegni di Excalidraw

Riscrittura dell'algoritmo di LZ-String 1.5.0 di pieroxy
(<https://github.com/pieroxy/lz-string>), distribuito sotto licenza MIT; le
prove usano i vettori di compatibilità del suo `tests/lz-string-spec.js`.

- Copyright (c) 2013 pieroxy.
- File derivati in Fub: `apps/client/src/editors/spatial/lz-string.ts` e
  `apps/client/src/editors/spatial/lz-string.test.ts`.

```text
MIT License

Copyright (c) 2013 pieroxy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Entità nominate di HTML

La tabella delle entità nominate con cui il client scioglie `&nome;` nel
Markdown (`apps/client/src/editors/text/profiles/markdown/html-entities.generated.ts`)
deriva da `entities.json` dell'HTML Living Standard, sezione «Named character
references», © WHATWG (Apple, Google, Mozilla, Microsoft),
<https://html.spec.whatwg.org/>, sotto licenza Creative Commons Attribution
4.0 International (<https://creativecommons.org/licenses/by/4.0/>). La copia
intatta, con URL, data e sha256, è in `vendor/whatwg-entities/`; la tabella
derivata tiene soltanto i nomi con il `;` finale e i loro caratteri.

## Caratteri gemelli dei documenti

Carlito, Caladea, Liberation Sans, Liberation Serif e Liberation Mono, in
`apps/client/public/fonts/documenti/`, sono distribuiti sotto la SIL Open Font
License 1.1 e non sono modificati. Ogni famiglia ha accanto il suo testo di
licenza (`OFL-Carlito.txt`, `OFL-Caladea.txt`, `OFL-Liberation.txt`);
provenienza, versioni e impronte in `PROVENIENZA.md` della stessa cartella.

- Copyright 2013 The Carlito Project Authors (https://github.com/googlefonts/carlito), with Reserved Font Name "Carlito".
- Copyright 2012 The Caladea Project Authors (https://github.com/huertatipografica/Caladea).
- Digitized data copyright (c) 2010 Google Corporation with Reserved Font Arimo, Tinos and Cousine; Copyright (c) 2012 Red Hat, Inc. with Reserved Font Name Liberation.

## Caratteri dell'interfaccia

Inter, JetBrains Mono, Literata, Newsreader, Hanken Grotesk e IBM Plex Mono
sono distribuiti sotto la SIL Open Font License 1.1. I file di
`apps/client/public/fonts/` vengono dai pacchetti `@fontsource` e
`@fontsource-variable` 5.3.0, che dividono i caratteri per alfabeto; gli
stessi file stanno in `crates/fub-features/fonts/` per l'esportazione, con le
istanze a peso fisso di Inter, JetBrains Mono e Literata (`.ttf`) ricavate dai
caratteri variabili. Il testo della licenza è accanto ai file, in `OFL.txt`.

- Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
- Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
- Copyright 2017 The Literata Project Authors (https://github.com/googlefonts/literata)
- Copyright 2020 The Newsreader Project Authors (https://github.com/productiontype/Newsreader)
- Copyright 2021 The Hanken Grotesk Project Authors (https://github.com/marcologous/hanken-grotesk)
- Copyright © 2017 IBM Corp. with Reserved Font Name "Plex" (IBM Plex Mono, https://github.com/IBM/plex)

## Motori Craft

Fub copia in `vendor/` parti dei progetti Craft dell'ArtCraft Team,
distribuiti sotto `MIT OR Apache-2.0`. Ogni copia tiene i due testi di licenza
(`LICENSE-MIT`, `LICENSE-APACHE`) e, dove l'upstream lo ha, il suo `NOTICE`;
`UPSTREAM.md` dice da quale commit viene e che cosa Fub ha cambiato.

| Copia | Progetto | Copyright |
|---|---|---|
| `vendor/wordcraft/` | WordCraft, <https://github.com/storytold/wordcraft> | Copyright (c) 2026 ArtCraft Team and the WordCraft contributors |
| `vendor/gridcraft/` | GridCraft, <https://github.com/storytold/gridcraft> | Copyright (c) 2026 ArtCraft Team and the GridCraft contributors |
| `vendor/vectorcraft/` | VectorCraft, <https://github.com/storytold/vectorcraft> | Copyright (c) 2026 ArtCraft Team and the VectorCraft contributors |
| `vendor/craft-libs/`, `vendor/craft-docpath/`, `vendor/craft-vectorcraft-format/` | craft-libs, <https://github.com/storytold/craft-libs> | Copyright (c) 2026 ArtCraft Team and the craft-libs contributors |
| `vendor/craft-i18n/` | craft-i18n, <https://github.com/storytold/craft-i18n> | Copyright (c) 2026 ArtCraft Team and the craft-i18n contributors |

Le copie di WordCraft e VectorCraft portano anche dei caratteri, in
`vendor/wordcraft/assets/fonts/` e `vendor/vectorcraft/assets/fonts/`, sotto
la SIL Open Font License 1.1, ognuno con il suo testo accanto
(`OFL-Inter.txt`, `OFL-JetBrainsMono.txt`, `OFL-SourceSans3.txt`,
`OFL-SourceSerif4.txt`):

- Inter: Copyright (c) 2016 The Inter Project Authors (https://github.com/rsms/inter)
- JetBrains Mono: Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono)
- Source Sans 3: Copyright 2010-2024 Adobe (http://www.adobe.com/), with Reserved Font Name 'Source'. All Rights Reserved. Source is a trademark of Adobe in the United States and/or other countries.
- Source Serif 4: Copyright 2014 - 2023 Adobe (http://www.adobe.com/), with Reserved Font Name ‘Source’. All Rights Reserved. Source is a trademark of Adobe in the United States and/or other countries.

## Dati delle lingue

Il correttore e la sillabazione usano i dati di
`vendor/craft-i18n/language-data/`.

I dizionari inglesi (`en-us`, `en-gb`, `en-ca`, `en-au`: `spelling.dic` e
`spelling.aff`) sono quelli per Hunspell di SCOWL 2026.02.25,
<https://wordlist.aspell.net>. L'avviso intero, con le condizioni di ciascun
autore, è accanto a ogni dizionario in `LICENCE-SCOWL.txt`, per esempio
`vendor/craft-i18n/language-data/en-us/LICENCE-SCOWL.txt`.

- Copyright 2000-2026 by Kevin Atkinson
- Copyright 2016 by Benjamin Titze
- Copyright 1993, Geoff Kuenning, Granada Hills, CA

La lista di parole inglesi (`en-us/en-us.dic`) deriva da Moby Hyphenator II di
Grady Ward, di pubblico dominio (Project Gutenberg #3204); i modelli di
sillabazione inglesi ne sono ricavati, e i collaboratori di DesignCraft li
hanno rilasciati sotto CC0 1.0. Le aggiunte `en-extra.txt`, `en-variants.txt` e
`ru-extra.txt` sono dei collaboratori di WordCraft, sotto `MIT OR Apache-2.0`.

I modelli di sillabazione delle altre lingue vengono dal pacchetto hyph-utf8,
<http://www.hyphenation.org/tex>.

### Tedesco

Licenza MIT.

```text
Copyright (c) 2013-2024
Stephan Hennig, Werner Lemberg, Günter Milde,
Sander van Geloven, Georg Pfeiffer, Gisbert W. Selke,
Tobias Wendorf, Keno Wehr

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the “Software”), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or
sell copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT.  IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

### Italiano

Offerto sotto LPPL 1.3 o successiva, oppure MIT; Fub lo usa sotto MIT.

```text
Copyright (C) 2008-2011 Claudio Beccari

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the "Software"), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

### Polacco

Offerto sotto MIT, oppure come macro di pubblico dominio; Fub lo usa sotto
MIT.

```text
Copyright (C) 1987-1995 Hanna Kołodziejska, Bogusław Jackowski, Marek Ryćko

Permission is hereby granted, free of charge, to any person
obtaining a copy of this software and associated documentation
files (the “Software”), to deal in the Software without
restriction, including without limitation the rights to use,
copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the
Software is furnished to do so, subject to the following
conditions:

The above copyright notice and this permission notice shall be
included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES
OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT
HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY,
WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING
FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR
OTHER DEALINGS IN THE SOFTWARE.
```

### Portoghese

Licenza BSD a tre clausole.

```text
Copyright (C) 1987, 1994, 1996, 2015 Pedro J. de Rezende, 1996, 2015 J. Joao Dias Almeida, 2024 Leonardo Araujo and Aline Benevides

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions
are met:
* Redistributions of source code must retain the above copyright
  notice, this list of conditions and the following disclaimer.
* Redistributions in binary form must reproduce the above copyright
  notice, this list of conditions and the following disclaimer in the
  documentation and/or other materials provided with the
  distribution.
* Neither the name of the University of Campinas, of the University
  of Minho nor the names of its contributors may be used to endorse
  or promote products derived from this software without specific
  prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL PEDRO J. DE
REZENDE OR J.JOAO DIAS ALMEIDA BE LIABLE FOR ANY DIRECT, INDIRECT,
INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING,
BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS
OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED
AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT
LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY
WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE
POSSIBILITY OF SUCH DAMAGE.
```

## Icone di Lucide

Cinque icone di Fub hanno il disegno di icone di Lucide,
<https://lucide.dev>, distribuite sotto licenza ISC: `dashboard`
(`layout-dashboard` di Lucide) in `apps/client/src/ui/icons.ts`,
`draw-live-paint-bucket` (`paint-bucket`) e `draw-live-paint-selection`
(`square-mouse-pointer`) in `apps/client/src/editors/spatial/icons.ts`,
`fmt-undo` (`undo-2`) e `fmt-redo` (`redo-2`) in
`apps/client/src/panels/format-bar.ts`. Il testo di Lucide, qui intero,
elenca anche le icone che vengono da Feather, sotto licenza MIT.

```text
ISC License

Copyright (c) 2026 Lucide Icons and Contributors

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

---

The following Lucide icons are derived from the Feather project:

airplay, alert-circle, alert-octagon, alert-triangle, aperture, arrow-down-circle, arrow-down-left, arrow-down-right, arrow-down, arrow-left-circle, arrow-left, arrow-right-circle, arrow-right, arrow-up-circle, arrow-up-left, arrow-up-right, arrow-up, at-sign, calendar, cast, check, chevron-down, chevron-left, chevron-right, chevron-up, chevrons-down, chevrons-left, chevrons-right, chevrons-up, circle, clipboard, clock, code, columns, command, compass, corner-down-left, corner-down-right, corner-left-down, corner-left-up, corner-right-down, corner-right-up, corner-up-left, corner-up-right, crosshair, database, divide-circle, divide-square, dollar-sign, download, external-link, feather, frown, hash, headphones, help-circle, info, italic, key, layout, life-buoy, link-2, link, loader, lock, log-in, log-out, maximize, meh, minimize, minimize-2, minus-circle, minus-square, minus, monitor, moon, more-horizontal, more-vertical, move, music, navigation-2, navigation, octagon, pause-circle, percent, plus-circle, plus-square, plus, power, radio, rss, search, server, share, shopping-bag, sidebar, smartphone, smile, square, table-2, tablet, target, terminal, trash-2, trash, triangle, tv, type, upload, x-circle, x-octagon, x-square, x, zoom-in, zoom-out

The MIT License (MIT) (for the icons listed above)

Copyright (c) 2013-present Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Materiale incorporato da hayro

`hayro`, la libreria che disegna le pagine dei PDF, incorpora nell'eseguibile
del materiale con una licenza sua.

I quattordici caratteri Foxit, che sostituiscono quelli di serie di un PDF
quando il file non li porta, vengono da PDFium:

```text
Copyright 2014 PDFium Authors. All rights reserved.

Redistribution and use in source and binary forms, with or without
modification, are permitted provided that the following conditions are
met:

   * Redistributions of source code must retain the above copyright
notice, this list of conditions and the following disclaimer.
   * Redistributions in binary form must reproduce the above
copyright notice, this list of conditions and the following disclaimer
in the documentation and/or other materials provided with the
distribution.
   * Neither the name of Google Inc. nor the names of its
contributors may be used to endorse or promote products derived from
this software without specific prior written permission.

THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS
"AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT
LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR
A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT
OWNER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL,
SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT
LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE,
DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY
THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT
(INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE
OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

Original code copyright 2014 Foxit Software Inc. http://www.foxitsoftware.com
```

I profili di colore `CGATS001Compat-v2-micro.icc` e, dal decodificatore JPEG
2000, `ProPhoto-v2-micro.icc` sono dei Compact ICC Profiles di Clinton Ingram,
<https://github.com/saucecontrol/Compact-ICC-Profiles>, sotto CC0 1.0.

## Avvisi richiesti dalle dipendenze

Le dipendenze dichiarate nei manifest non stanno in questo file, salvo quelle
la cui licenza chiede un avviso nella documentazione di chi distribuisce
l'eseguibile. Ognuna ha la sua eccezione in `deny.toml`, con il perché.

### jpeg-encoder

`jpeg-encoder` 0.7 (`(MIT OR Apache-2.0) AND IJG`) scrive i JPEG del motore
del disegno e delle immagini dei documenti; lo portano `vectorcraft-render` e
`craft-image-codecs`. La trasformata discreta del coseno
deriva dal codice dell'Independent JPEG Group, passato da mozjpeg e
libjpeg-turbo: i file `src/fdct.rs` e `src/avx2/fdct.rs` del crate. La
licenza IJG chiede, a chi la usa in un programma, di riconoscerlo nella
documentazione:

```text
This software is based in part on the work of the Independent JPEG Group.
```
