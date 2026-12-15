# Materiale di terzi

Questo file raccoglie gli avvisi di copyright e i testi di licenza del codice
di terzi da cui Fub deriva. Le dipendenze dichiarate nei manifest
(`Cargo.toml`, `package.json`) non stanno qui: le governano `deny.toml` e lo
SBOM.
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
