# Piano: Barra fluttuante unificata e libreria bianca

Branch: piano/cornice-barra-fluttuante
Obiettivo: portare nell'app desktop di Fub il motore condiviso della barra strumenti fluttuante stondata `v71`, i riquadri modulari `.fbx` (4 viste + mazzo `6+1` + guida magnetica), la `Libreria` bianca in tema chiaro (e coerente in tema scuro), il dock dei preferiti `.pdk` sui 3 lati con pastiglia stile `.fb7-fav-style`, le molle `SVB_SPRINGS` su `moto/` e il layout zero-compenetrazioni verificato automaticamente su tutti e 6 gli editor (`svg` Completo/Semplice, `docx`/`odt`, `xlsx`/`ods`, `pdf`, `exv` Excalidraw, `canvas` Lavagna).
Perché: il prototipo `v71` unifica l'esperienza di lavoro di tutti gli editor dello Scrittoio in un solo linguaggio visivo e di comando che non taglia né copre mai contenuti, testate, formule, bande di stato, miniature o pannelli laterali, restando calmo per chi inizia (personalizzazione protetta) e completamente riconfigurabile per chi è esperto.
Fuori scope:
- Riscrittura dei motori di documento, foglio, disegno, PDF o lavagna (restano quelli reali in `crates/` e `apps/client/src/editors/`).
- Lettura/scrittura su disco del formato `.excalidraw.md` (resta di un piano dedicato; qui si consegna il contratto `exv-host.ts`, l'adattatore `floating-bar-exv.ts`, `exv-surface.ts` e il banco di conformità/zero-overlap pronto all'aggancio).
- Shell del telefono (`mobile.html` e `shells/scrittoio/mobile/`, di `piano/cornice-finestra`).
- Modifiche a `fub-abi`, WIT o IPC di sistema non additive (lo stato personalizzato della barra e dei preferiti usa la porta esistente `api.viewState`/`api.setViewState` con fallback in memoria nei test).
- Modifiche a `editors/text/` (l'editor Markdown resta fuori dai piani della cornice).
Assunzioni:
- Tutte le scelte visibili (`v71` arrotondata, `Libreria` bianca `#fcfefd`/`#ffffff` in chiaro, pastiglia stile/dock 3 lati, personalizzazione protetta, politica zero-compenetrazioni) sono approvate dall'utente il 2026-12-01 e registrate in `DECISIONS.md`; nessuna `DOMANDE.md` aperta.
- I 5 piani fratelli della cornice (`piano/cornice-finestra`, `piano/cornice-margine`, `piano/cornice-disegno`, `piano/cornice-office`, `piano/cornice-pdf`) possiedono rispettivamente la cornice dei riquadri/testate/stato, il margine, il disegno SVG, Word/Fogli (`editors/documenti/`, `editors/grid/vassoio/`, `kit/office-bar/`) e il nuovo lettore PDF (`editors/pdf/`, `kit/pen-case/`). Gli adattatori di questo piano (`T14`–`T20`) si agganciano ai moduli reali prodotti da quei piani (con ordine d'integrazione e porte esplicitati nella tabella sotto).
- `origin/main` (`0a19baa09`) include già lo spezzamento di `structure/` (`structure/order.ts`), `bench/scene/`, `bench/conformita/animazioni.mjs`, `.github/scripts/check-source-size.mjs` e `.github/scripts/source-size-ceilings.txt`.
Ondate: T1 T2 T3 | T4 T5 T6 | T7 T8 T9 | T10 T11 T12 | T13 | T14 T15 T16 | T17 T18 T19 | T20 T21 | T22 T23 T24
Prototipo: `PLAN-ui/fub-simulatore.html` (copia congelata `v71` del 2026-12-01 su questo ramo, con i sorgenti leggibili in `PLAN-ui/src/`: `fub-barre.js`, `svg-barra.css`, `svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `pdf.css`, `obs-exv.js`, `obs-exv.css`, `obs-canvas.js`, `obs-canvas.css`, `tokens.css`, `dark.css`, `frame.css` e `PLAN-ui/LEGGIMI.md`). Approvato dall'utente il 2026-12-01.

## Modifiche

La più recente in cima: data · che cosa cambia · perché.

- 2026-12-05 · Riscrittura profonda a livello di riferimento (`T1`–`T24`, 9 ondate): anticipato il banco di conformità e animazioni con `attende` da Ondata 8 a Ondata 2 (`T5`), così il motore (`T13`) e ciascuno dei 6 adattatori (`T14`–`T19`) verificano subito la conformità al prototipo sul proprio file di pezzi disgiunto; riallineati `T15` (`docx`/`odt` su `editors/documenti/` + `kit/office-bar/`), `T16` (`xlsx`/`ods` su `editors/grid/vassoio/` + `comandi/`), `T17` (`pdf` su `editors/pdf/` + `kit/pen-case/`, non i file eliminati di `editors/media/`), `T14` (`svg` su `piano/cornice-disegno`) e `T20` (split su `piano/cornice-finestra` `T2`/`T6`/`T11`); aggiunte firme TypeScript esatte, formule geometriche verbatim, mappatura selettore-per-selettore di `svg-barra.css` (corretti i nomi reali `.gbar[data-v61="on"]`, `.svb-head`, `.fb7-locate-pulse`, `.fb7-mode-pill`), elenco congelato `FB_DATA_ATTRS` dai `data-*` reali del prototipo e stato `[ ] da fare` conforme a `PLAN.modello.md`. · Perché: l'audit del 2026-12-05 ha mostrato che la versione iniziale del piano aveva conformità tardiva, target pre-cornice incompatibili con i piani fratelli e metà dei task privi di firme contrattuali verificabili.
- 2026-12-01 · Prima stesura approvata del piano sulla versione `v71` del simulatore (24 task, 8 ondate). · Perché: consolidare barra fluttuante stondata, Libreria bianca e policy zero-overlap su tutti e 6 gli editor.

## Dal prototipo

Ogni pezzo del prototipo `PLAN-ui/src/` entra nell'app senza riscriverlo da zero: si sposta il codice/CSS, cambiando solo ciò che CSP, `sanitizeThemeCss` o l'architettura reale impongono (elencato nella tabella successiva).

| Pezzo in `PLAN-ui/` | Righe / simboli | Destinazione in `apps/client/` | Task |
|---|---|---|---|
| `src/fub-barre.js` store, cloni, sync multi-istanza | 15–181 (`FB_STORES`, `FB_LIVE`, `fbCloneTabs`, `fbStore`, `fbSave`, `fbRefreshKind`, `fbSideSync`) | `src/kit/floating-bar/types.ts`, `store.ts` | T1 |
| `src/svg-barra.js` molle + `fub-barre.js` uscite, chip in volo, halo | `svg-barra.js` 12–34 (`SVB_SPRINGS`); `fub-barre.js` 38–63 (`fb7ExitAnim`), 771–815 (`flyChipToDeckSlot`), 1727–1780 (`animateFlowOut`/`In`), 3354–3390 (`locateOnBar`) | `src/kit/floating-bar/springs.ts` (sopra `src/moto/spring.ts` e `moto/flip.ts`) | T2 |
| `src/fub-barre.js` geometria libera e posizionamento | 701–732 (`updateLibTop`, `getFreeBounds`), 1370–1405 (`availH`), 2161–2211 (`placeRib`); `obs-exv.js` 8, 146–170 (`exvRoom`); `obs-canvas.js` 319–326 (`cvFrame`) | `src/kit/floating-bar/collision.ts` | T3 |
| `src/svg-barra.css` stili v60–v71 + `tokens.css` / `dark.css` | 1–4734 (barra `.gbar[data-v61="on"]`, `.svb-head`, `.svb-thumb`, `.svb-rib.svb-v64`, `.fbx`, `.v64-folder`, `.v64-deck-more`, `.svb-more-pill`, `.svb-more-pop`, `.fb7-edit-banner`, `.fb7-fav-style`, `.svb-util-swatch`, `.fb7-library` bianca, `.svb-cust`, `.fbx-guide`) | `src/theme/scrittoio/skin/floating-bar.css`, `skin/floating-bar-boxes.css`, `skin/floating-bar-library.css`, `anatomia/floating-bar*.ts`, `structure/floating-bar.css` | T4, T21 |
| `fub-simulatore.html` 6 documenti demo + API `window.__fub.barre` | `svg-pianta`, `docx-lettera`, `xlsx-conti`, `pdf-modulo`, `ob-percorso`, `ob-lavagna`; `fub-barre.js` 4928–4991 (`fbApi`) | `bench/conformita/mappa-cornice-barra.mjs`, `bench/conformita/cornice-barra/*.mjs`, `src/host/fake-floating-bar.ts`, `bench/scene/shell-barra-fluttuante.mjs` | T5, T13, T23 |
| `src/fub-barre.js` riquadri `.fbx`, 4 viste, mazzo `6+1`, resize magnetico | 404–460 (`resolveBoxData`), 758–770 (`deckTopItems`), 1560–1855 (render `.fbx`/`.v64-folder`), 2522–2598 (`startBoxResize`, `.fbx-guide`), 2960–3035 (controlli `.fbx-cust-*`) | `src/kit/floating-bar/boxes.ts` | T6 |
| `src/fub-barre.js` dock preferiti `.pdk`, pastiglia stile `.fb7-fav-style` | 326–356, 3692–3790 (`.fav-rail`, `.fav-add`, `.fb7-fav-sep`, `.fb7-fav-style`, `.svb-util-swatch`), 4316–4340 (`fbMakeOfficeDock`), `fbSideSync` | `src/kit/floating-bar/favorites.ts`, `dock-swatch.ts` | T7 |
| `src/fub-barre.js` layout progressivo 6 stadi, auto-fold, stack destro | 1392–1558 (`closeMore`, `openMore`), 1856–2220 (`layoutRib`, `snapRibGeometry`, `placeRib`, `updateRibEnd`) | `src/kit/floating-bar/layout.ts` | T8 |
| `src/fub-barre.js` Libreria bianca laterale `.fb7-library` | 293–324, 692–699 (`recordRecent`), 3354–3608 (`locateOnBar`, `syncLibrarySegPill`, `openLibrary`, `closeLibrary`, `paintLibrary`) | `src/kit/floating-bar/library.ts` | T9 |
| `src/fub-barre.js` personalizzazione, banner, 4 drag & drop, modale `.svb-cust` | 161–181 (`fbGripExtraHtml`/`Action`), 669–691 (`pushUndo`/`popUndo`), 734–757 (`setCustomizing`), 2601–3350 (`startBoxDrag`, `maybeStartItemDrag`, `startTabDrag`, `spring-hold` 380 ms, `.svb-fav-tray`, `.svb-more-tray`), 3611–3689 (`openCust`) | `src/kit/floating-bar/customize.ts` | T10 |
| `src/fub-barre.js` assemblatore `fubBarraMount`, `openRib`/`closeRib`, `fbApi` | 188–375, 2221–2521 (`openRib`, `closeRib`, `placeThumb`, `sync`, `destroy`), 4928–4991 (`fbApi`) | `src/kit/floating-bar/mount.ts`, `index.ts` | T13 |
| `src/svg-barra.js` + `fub-barre.js` adattatore SVG Completo & Semplice | `svg-barra.js` 6–238 (`SVB_DEFAULTS`, `SVB_FULL_TO_SIMPLE`, `SVB_SIMPLE_TO_FULL`, `svbCanonTool`); `fub-barre.js` 4342–4476 (`fbAttachSvg`) | `src/editors/spatial/floating-bar-svg.ts` | T14 |
| `src/docx-bar.js` + `fub-barre.js` adattatore Office DOCX/ODT | `fub-barre.js` 4478–4714 (`FB_OFFICE_SHORT`, `fbAttachOffice` ramo `docx`); `docx-bar.js` 1–241 | `src/editors/documenti/floating-bar-docx.ts` | T15 |
| `src/xlsx-bar.js` + `fub-barre.js` adattatore Office XLSX/ODS | `fub-barre.js` 2169–2197, 4478–4714 (`fbAttachOffice` ramo `xlsx`); `xlsx-bar.js` 1–110 | `src/editors/grid/floating-bar-xlsx.ts` | T16 |
| `src/pdf-tools.js` + `pdf.css` + `fub-barre.js` adattatore PDF | `fub-barre.js` 4717–4797 (`fbAttachPdf`); `pdf-tools.js` 1–687; `pdf.css` 1–240 | `src/editors/pdf/floating-bar-pdf.ts` | T17 |
| `src/obs-exv.js` + `obs-exv.css` + `fub-barre.js` adattatore Excalidraw | `obs-exv.js` 8–30, 146–170; `fub-barre.js` 4800–4873 (`fbAttachExv`) | `src/editors/spatial/exv-host.ts`, `floating-bar-exv.ts`, `exv-surface.ts` | T12, T18 |
| `src/obs-canvas.js` + `obs-canvas.css` + `fub-barre.js` adattatore Lavagna | `obs-canvas.js` 1–968 (`lvDockPresets`, `cvFrame`); `fub-barre.js` 4876–4925 (`fbAttachCanvas`) | `src/editors/canvas/floating-bar-canvas.ts` | T19 |
| `src/frame.css` + `fub-barre.js` raccordo split e riquadri | `frame.css`, `fub-barre.js` 701–732, 1300–1369 | `src/panels/document*.ts`, `src/shells/scrittoio/sheets/panes.ts`, `src/editors/core/registry.ts` | T20 |

## Differenze forzate dal prototipo

Ogni scostamento da `PLAN-ui/` è dichiarato qui con la causa tecnica e va riportato nelle eccezioni del banco di conformità solo dove cambia uno stile calcolato:

| Differenza rispetto a `PLAN-ui/` | Motivo imposto dall'app |
|---|---|
| Rimozione di `backdrop-filter: blur(14px) saturate(1.22)` e `-webkit-backdrop-filter` (`svg-barra.css:2768-2769`) | `NEVER_PROPERTIES` di `apps/client/src/ui/sanitize-css.ts` vieta `backdrop-filter` perché blocca il compositor su WebKitGTK e degrada i 60 fps. Sostituito con superficie piena coerente `background: var(--sheet)` (chiaro `#fcfefd`, scuro `#131c16`), ombra `--svb-rib-shadow` e bordo `1px solid var(--border)`. |
| Zero attributi HTML `style="..."` (`fub-barre.js:1453` `--v64-tcols`, `fub-barre.js:3705` fallback swatch, stili inline vari) | CSP WebKitGTK (`nonce`, `unsafe-inline` ignorato) e guardia `.github/scripts/check-inline-styles.mjs`. Ogni valore dinamico (`--v64-tcols`, `--fb7-lib-top`, `--fbx-w`, `--c`, `--b`, `--fb-col`, `top`, `left`, `width`, `transform-origin`) si applica tramite `el.style.setProperty(...)` / CSSOM in TypeScript. |
| Zero `var(--ruolo)` in `apps/client/src/editors/**` | Guardia `.github/scripts/check-inline-theme.mjs`. I colori di swatch/dot negli adattatori passano solo da variabili locali del componente (`--c`, `--b`, `--fb-col`) o classi/attributi `data-*` vestiti in `skin/floating-bar*.css`. |
| Separazione rigorosa proprietà strutturali vs pelle (`structure/floating-bar.css` vs `skin/floating-bar*.css`) | `sanitizeThemeCss` e `anatomia.test.ts` separano le proprietà non tematizzabili (`position`, `z-index`, `display`, `grid-template-rows`, `margin-right: 328px`, `[hidden]`, `container-type`, `overscroll-behavior`, `.moto-ridotto`) in `structure/floating-bar.css` (non sanitizzato, importato dalla shell) dai colori/raggi/ombre/transizioni in `skin/floating-bar*.css` (con moduli `anatomia/floating-bar*.ts` 1:1). |
| Riserva sui token aggiunti da `piano/cornice-finestra` T1 (`--page`, `--chip`, `--sel`, `--block`, `--slip`, `--shadow-raise`, `--shadow-pop`, `--shadow-sheet`) | Un tema di terzi o un ramo prima di `cornice-finestra` T1 può non dichiarare i ruoli facoltativi: si scrivono sempre con riserva (`var(--chip, var(--bg-elev))`, `var(--sel, color-mix(in srgb, var(--accent) 10%, transparent))`, `var(--page, var(--bg))`), così in chiaro `.fb7-library` resta bianca (`--sheet` `#fcfefd`, `--bg-elev` `#ffffff`) in ogni caso. |
| Persistenza su `api.viewState` / `api.setViewState` al posto di `localStorage` | Regola di persistenza di Fub: `localStorage` non è la porta persistente della finestra. Chiavi `floating-bar.v1.<key>` e `floating-bar-fav.v1.<favKey>` tramite `FloatingBarStoragePort` (con adattatore in memoria nei test unitari e nel banco). |
| Molle `SVB_SPRINGS` (`bloom [460, 27]`, `tile [560, 31]`) eseguite su `moto/spring.ts` e `moto/flip.ts` | Un solo motore di movimento in Fub (integratore a passo fisso 480 Hz, campionamento al ritmo schermo `samplePeriodMs()` 60–240 Hz, `motionLevel() === "reduced"` e `calmPresence`/`critical`, zero `linear()`, zero View Transitions). |
| Tutti i testi visibili in `catalog-it-barra.ts` e `catalog-en-barra.ts` (zero stringhe italiane cablate in JS) | Regola i18n (`strings.test.ts`, `gergo.test.ts`, cambio lingua live tramite `onLanguage`). |
| Nomi penne dell'app in `pdf` e `docx` (`ballpoint`, `fountain`, `brush`, `marker`, `pencil`, `calligraphy`, `highlighter`) | Allineati a `src/ink/pens.ts` e `piano/cornice-pdf` T18 (`biro` → `ballpoint`, `stilo` → `fountain`, `pennello` → `brush`, `pennarello` → `marker`, `matita` → `pencil`, `calli` → `calligraphy`, `hi` → `highlighter`). |

## Allineamento e confini con gli altri piani

| Piano fratello | Moduli posseduti da quel piano | Come `piano/cornice-barra-fluttuante` si integra e ordine consigliato |
|---|---|---|
| `piano/cornice-finestra` | `recipe.ts` (ruoli `--page`, `--chip`, `--sel`, `--block`, `--slip`, `--shadow-*`), spezzamento `panels/document.ts` (`T2`: `document.ts`, `document-frames.ts`, `document-tabs.ts`, `document-head.ts`), `panels/pane-bar.ts` (`T6`), `shells/scrittoio/frame/pane-status.ts` (`T11`), `moto/glider.ts` (`T4`). | `T4` legge i nuovi token con riserva (`var(--chip, var(--bg-elev))`). `T20` si aggancia al pannello documenti dopo `cornice-finestra` T2/T6/T11 (e se integrato prima, tiene `panels/document.ts` entro il suo tetto 1934 righe senza aggiungere righe nette). `collision.ts` rispetta `.pane-head` in alto e `footer.pane-status` in basso. |
| `piano/cornice-margine` | `ui/lift.ts`, `ui/margin/tabs.ts`, `skin/sollevamento.css`, cassetti laterali del margine e classificatore file `ex` per `.excalidraw(.md)`. | `getFreeBounds()` (`T3`) sottrae la larghezza effettiva di qualsiasi cassetto laterale aperto; nessun import verso `ui/margin/`. |
| `piano/cornice-disegno` | Motore FubDraw `Completo`/`Semplice`, `ed/toolbar.ts` (`T6`), `ch/banda.ts` (`T8`), `ch/rail.ts` (`T9`), `ch/fila-opzioni.ts` (`T11`), `ch/workspace.ts`, `ch/pen-options.ts`, `skin/draw-*.css`. | Accordo registrato in `DECISIONS.md` (2026-12-01): `T14` (`floating-bar-svg.ts`) sostituisce/avvolge il vassoio piatto superiore di `cornice-disegno` `T6` con la barra fluttuante `v71`, mantiene `favKey: "svg"` condiviso tra `svg-full` e `svg-simple`, e coordina `collision.ts` con `draw-banda` (`bottomClearance: 36 px`) e `draw-opzioni`/`.draw-arrange`. |
| `piano/cornice-office` | `kit/office-bar/` (`T9`: `bar.ts`, `popover.ts`, `colors.ts`, `zoom-box.ts`, `find-row.ts`), `editors/documenti/` (`T21`–`T33`: `bar/spec.ts`, `ink/`, `bands/`, `views/`), `editors/grid/vassoio/` (`T36`–`T38`, `T43`: `sezioni.ts`, `vassoio.ts`), `editors/grid/comandi/` (`T43`: `TrayEngine`), `editors/grid/piede.ts` (`T40`). | `T15` (`editors/documenti/floating-bar-docx.ts`) avvolge `kit/office-bar/bar.ts` (`barObj`) + `editors/documenti/bar/spec.ts` esattamente come `fbAttachOffice('docx', ...)` in `fub-barre.js:4494-4714`, integrandosi con `editors/documenti/ink/` e `.dx-bands`/`.dx-scroll`. `T16` (`editors/grid/floating-bar-xlsx.ts`) avvolge `editors/grid/vassoio/` + `TrayEngine` (`comandi/`) + `piede.ts` (`.xl-tabs`, `bottomClearance: 38 px`) con la regola pinned sopra `.xl-fx` / unpinned sotto `.xl-fx`. Dipendenza esplicita: `T15` si esegue dopo `cornice-office` T27/T30; `T16` dopo `cornice-office` T36/T40/T43. |
| `piano/cornice-pdf` | Nuova superficie `apps/client/src/editors/pdf/` (`T5`–`T25`: `surface.ts`, `view.ts`, `state.ts`, `bar.ts`, `zoom.ts`, `thumbs.ts`, `astuccio.ts`, `hand.ts`, `status.ts`) e kit `apps/client/src/kit/pen-case/` (`T18`–`T19`), che in `T13` eliminano i vecchi `editors/media/pdf-view.ts`. | `T17` (`apps/client/src/editors/pdf/floating-bar-pdf.ts`) monta la barra fluttuante `v71` direttamente sulla nuova superficie `editors/pdf/` e su `kit/pen-case/` (NON sul vecchio `editors/media/pdf-view.ts` destinato alla cancellazione in `cornice-pdf` T13!), ricalcola `pdvSized` da `onLayoutChange`, esclude `.pdv-thumbs` e clampa `.pdv-zp`. Dipendenza esplicita: `T17` si esegue dopo `cornice-pdf` T19/T25. |
| *(Piano futuro Excalidraw)* | Codec/persistenza nativa `.excalidraw.md` su vault. | `T12` + `T18` consegnano `exv-host.ts`, `floating-bar-exv.ts` e `exv-surface.ts` già completi di test, conformità e suite zero-overlap. |

## Regole comuni a tutti i compiti

- **Shell sul PC**: `export PATH=$HOME/.cargo/bin:$PATH RUSTUP_TOOLCHAIN=1.95 CARGO_INCREMENTAL=0 RUSTC_WRAPPER=sccache CARGO_PROFILE_DEV_DEBUG=line-tables-only CARGO_PROFILE_TEST_DEBUG=line-tables-only SCCACHE_CACHE_SIZE=60G CHOKIDAR_USEPOLLING=1`.
- **Controlli pesanti**: `scripts/check.sh` (qualsiasi modo), `cargo nextest` su tutto il workspace, build release e `npm run bench:*` passano da `nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh <comando>` in background; test singoli (un file Vitest, `npm run typecheck`) restano fuori coda.
- **Tetto file sorgenti**: ogni file nuovo resta rigorosamente **<= 1500 righe** (`node .github/scripts/check-source-size.mjs`). I file già in `.github/scripts/source-size-ceilings.txt` (tra cui `skin/kit.css` 1910, `skin/draw.css` 1986, `kit/ribbon/ribbon.ts` 1898, `panels/document.ts` 1934, `host/fake.ts` 2448) non crescono di una sola riga.
- **CSP e temi**: `node .github/scripts/check-inline-styles.mjs` e `node .github/scripts/check-inline-theme.mjs` sempre verdi; zero `backdrop-filter`; ogni pezzo di `skin/` ha il suo modulo `anatomia/<pezzo>.ts` con corrispondenza 1:1 e zero `[data-*]` orfani (`anatomia.test.ts` + `gate.test.ts`).
- **Isolamento del kit**: `apps/client/src/kit/floating-bar/**` non importa mai da `apps/client/src/editors/**` né da `@tauri-apps/**` (dipendenze pulite verso `moto/`, `ui/lifetime.ts`, `kit/`, `i18n/`).
- **Disposer e race-safety**: ogni listener DOM, `ResizeObserver`, `MutationObserver`, timer (`spring-hold`, `locateOnBar` 1900 ms), animazione WAAPI/`moto` e popover vive dentro una `Lifetime` (`ui/lifetime.ts`), con smontaggio idempotente e zero perdite di memoria o eccezioni su nodi staccati.
- **Ondate disgiunte**: max 3 task per ondata; zero file in comune nei `Tocca:` di una stessa ondata; al più 1 task per ondata esegue `npm run theme:generate`; al più 1 task per ondata tocca `catalog-*-barra.ts` / `catalog.ts` / `catalog-en.ts`.
- **Conformità continua**: `T5` crea la mappa `mappa-cornice-barra.mjs` e tutti i file `cornice-barra/pezzi-*.mjs` con `attende`; `T13` sblocca il motore e la Libreria bianca; `T14`–`T19` sbloccano ciascuno il proprio `pezzi-editor-<id>.mjs` senza mai toccare i file degli altri adattatori; `T23` porta `attende` e `DA_COPRIRE` a zero.
- **Documentazione entro i tetti (`check-doc-size.mjs`)**: `docs/README.md` <= 150 righe (su `origin/main` è a 149/150), architettura/prodotto/mappe <= 450 (`motori.md` 449, `testing-and-quality.md` 449), reference <= 550 (`ipc-contract.md` 549). Ogni nuova pagina ha il suo link in `docs/map/pagine.md` (`check-doc-orphans.mjs`).

---

## T1 · Contratti tipati, `FB_DATA_ATTRS`, persistenza multi-vista e i18n base (`types.ts`, `store.ts`, `catalog-*-barra.ts`)

Perché: fissa in un solo punto i tipi pubblici del motore, tutti gli attributi `data-*` letti dal CSS (così `anatomia.test.ts` non vede mai attributi orfani), lo store persistente con preferiti condivisi (`favKey`) e stack di annullamento a 30 passi, e le chiavi IT/EN base del motore prima delle ondate parallele.
Tocca: `apps/client/src/kit/floating-bar/types.ts` (nuovo), `apps/client/src/kit/floating-bar/store.ts` (nuovo), `apps/client/src/kit/floating-bar/store.test.ts` (nuovo), `apps/client/src/i18n/catalog-it-barra.ts` (nuovo), `apps/client/src/i18n/catalog-en-barra.ts` (nuovo), `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`
Non toccare: `apps/client/src/theme/**`, `apps/client/src/editors/**`, `apps/client/src/moto/**`, `apps/client/bench/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/types.ts` (<= 350 righe) esportando il contratto pubblico completo:
   ```ts
   export type EditorBarKey = "svg-full" | "svg-simple" | "docx" | "xlsx" | "pdf" | "exv" | "canvas";
   export type EditorFavKey = "svg" | "docx" | "xlsx" | "pdf" | "exv" | "canvas";
   export type DockSide = "sinistra" | "destra" | "basso";
   export type BoxView = "tiles" | "rows" | "icons" | "folder";
   export type BoxSizeMode = "auto" | "open" | "fold";
   export type BoxWidth = "fit" | number;
   export type LibraryMode = "cats" | "all" | "other";
   export type LibraryFilter = "all" | "bar" | "lib" | "fav";

   export interface FloatingBarItem {
     readonly id: string;
     readonly group: "tool" | "fmt" | "act" | "hist" | string;
     readonly label: string;
     readonly short?: string;
     readonly fullLabel?: string;
     readonly key?: string;
     readonly icon: string;           // markup SVG fidato da ui/icons.ts o kit/*/icons.ts
     readonly on?: boolean;
     readonly disabled?: boolean;
     readonly disabledReason?: string;
     readonly isAction?: boolean;
     readonly opensPop?: boolean;
     readonly val?: string;
     readonly hasColor?: boolean;
     readonly color?: string;
     readonly customHtml?: string;    // zero attributi style="..."
     readonly cssVars?: Readonly<Record<string, string>>;
     readonly isFs?: boolean;
     readonly fsHtml?: string;
     readonly run: (anchor: HTMLElement) => void;
   }

   export interface FloatingBarBoxConfig {
     id: string;
     w: BoxWidth;
     size: BoxSizeMode;
     view: BoxView | null;
     order: string[] | null;
     extra: string[];
   }

   export interface FloatingBarTabConfig {
     id: string;
     name: string;
     icon: string;
     boxes: FloatingBarBoxConfig[];
     readonly ctx?: boolean;
   }

   export interface FloatingBarModule {
     readonly id: string;
     readonly title: string;
     readonly shortTitle?: string;
     readonly icon: string;
     readonly defaultView: Exclude<BoxView, "folder">;
     readonly defaultItems: readonly string[];
   }

   export interface FloatingBarDockStyleSpec {
     readonly swatchKind: "dot" | "swatch" | "dual";
     readonly html: string;           // zero attributi style="..."
     readonly fallbackHtml?: string;
     readonly fallbackCls?: string;
     readonly vars?: Readonly<Record<string, string>>;
     readonly label: string;
     readonly shortLabel?: string;
     readonly tip?: string;
     readonly disabled?: boolean;
     readonly run: (anchor: HTMLElement) => void;
   }

   export interface FloatingBarUtilSpec {
     readonly html: string;           // zero attributi style="..."
     readonly vars?: Readonly<Record<string, Readonly<Record<string, string>>>>;
   }

   export interface FloatingBarAdapter {
     readonly key: EditorBarKey;
     readonly favKey?: EditorFavKey;
     readonly groupKey?: string;
     readonly el: HTMLElement;
     readonly bar: HTMLElement;
     readonly ribAfter: HTMLElement;
     readonly dock: HTMLElement | null;
     readonly stage: HTMLElement;
     readonly popHost?: HTMLElement | null;
     readonly defaults: readonly string[];
     readonly keepFocus?: boolean;
     readonly bottomClearancePx?: number; // 36 per svg, 38 per xlsx, 0 di serie
     readonly custTabs: readonly (readonly [string, string])[];
     active(): boolean;
     modules(): readonly FloatingBarModule[];
     defaultTabs(): readonly FloatingBarTabConfig[];
     ctxTabs?(): readonly FloatingBarTabConfig[];
     normId?(id: string): string;
     resolve(id: string, iconSize?: number): FloatingBarItem | null;
     catalog(): readonly FloatingBarItem[];
     utilHtml?(): FloatingBarUtilSpec | string;
     onUtil?(actionKey: string, anchor: HTMLElement): void;
     dockStyle?(): FloatingBarDockStyleSpec | null;
     extraExclusions?(): readonly HTMLElement[];
     onLayoutChange?(insets: FloatingBarInsets): void;
     onAfterRun?(itemId: string): void;
   }
   ```
   Aggiungere anche `FloatingBarInsets`, `FloatingBarUndoSnapshot`, `FloatingBarStoreState`, `FloatingBarStoragePort` (`read<T>(key): Promise<T | null> | T | null`, `write(key, value): Promise<void> | void`, `remove?(key): Promise<void> | void`), `FloatingBarController` (tutti i metodi usati da adattatori e `window.__fub.barre`) e la costante congelata **`FB_DATA_ATTRS`** con l'elenco esatto di tutti gli attributi `data-*` usati in `svg-barra.css` e `fub-barre.js` (`data-v61`, `data-v64`, `data-fb`, `data-fb-pinned`, `data-fb-rib-labels`, `data-fb-customizing`, `data-fb-lib`, `data-fb-lib-narrow`, `data-favbar`, `data-fav-labels`, `data-side`, `data-density`, `data-boxes`, `data-view`, `data-eff-view`, `data-folded`, `data-auto-fold`, `data-sizing`, `data-sq`, `data-stack`, `data-open`, `data-active`, `data-has-active`, `data-ctx`, `data-pinned`, `data-pinned-dot`, `data-quiet`, `data-compact`, `data-svb-compact`, `data-svb-slim`, `data-svb-drag`, `data-svb-dragging`, `data-dragging`, `data-drop`, `data-axis`, `data-w`, `data-deck-n`, `data-nocol`, `data-none`, `data-on-bar`, `data-kb`, `data-tone`, `data-disabled`, `data-has-arrow`, `data-has-val`, `data-sep`, `data-v64-pop`, `data-v64-sep`, `data-v64-src`, `data-fb7-swatch`, `data-ro`, `data-broken`, `data-mode`, `data-pdv`, `data-svv`, `data-exv-b`, `data-lv-cam`, `data-pn`).
2. Creare `apps/client/src/kit/floating-bar/store.ts` (<= 450 righe):
   - Costanti `MAX_FAV_ITEMS = 32`, `MAX_UNDO = 30`, `BAR_STATE_PREFIX = "floating-bar.v1."`, `FAV_STATE_PREFIX = "floating-bar-fav.v1."`, `DOCK_SIDE_KEY = "floating-bar.v1.dock-side"`.
   - Classe/factory `createFloatingBarStoreHub(storage: FloatingBarStoragePort)` (con istanza predefinita collegata a `api.viewState`/`api.setViewState` e istanze isolate iniettabili nei test):
     - `cloneTabs(tabs)`: porting letterale di `fbCloneTabs` (`fub-barre.js:22-36`), normalizzando `w: b.w ?? "fit"`, `size: b.size ?? "auto"`, `view: b.view ?? null`, `order`, `extra`.
     - `sanitizeSavedBar(raw, defaultTabs)` e `sanitizeSavedFav(raw, defaults)`: scartano tipi non validi, JSON corrotto, versioni sconosciute, tagliano `items` a `MAX_FAV_ITEMS` (`32`), garantiscono sempre `tabs.length >= 1` (se vuoto o corrotto ripristina `defaultTabs`).
     - `getStore(key, favKey, defaults, defaultTabsFn)`: restituisce lo stato condiviso e idrata in modo asincrono da `storage` senza sovrascrivere mutazioni più recenti (`revision` monotona).
     - `saveStore(st)`: salva separatamente la configurazione della barra (`BAR_STATE_PREFIX + st.key`: `pinned`, `ribLabels`, `lastTab`, `seq`, `tabs`) e i preferiti (`FAV_STATE_PREFIX + st.favKey`: `favOn`, `favLabels`, `items`), propagando subito `favOn`, `favLabels`, `items` a ogni altro store vivo con lo stesso `favKey` (es. `svg-full` <-> `svg-simple` -> `favKey: "svg"`) e notificando i sottoscrittori (`subscribe(listener)` con disposer).
     - `getDockSide()` / `setDockSide(side: DockSide)`: stato globale del lato dock (`"basso"` di serie o `"sinistra"`/`"destra"`), persistito su `DOCK_SIDE_KEY` con notifica sincronizzata a tutte le istanze montate (equivalente di `fbSideSync`, `fub-barre.js:138-149`).
     - `createUndoStack(max = MAX_UNDO)`: `push(snapshot)`, `pop()`, `size()`, `clear()` con troncamento FIFO oltre 30 voci (`fub-barre.js:669-690`).
3. Creare `apps/client/src/i18n/catalog-it-barra.ts` e `apps/client/src/i18n/catalog-en-barra.ts` con tutte le chiavi del motore base (`barra.libreria.*`, `barra.modifica.*`, `barra.menu.*`, `barra.dock.*`, `barra.altro.*`, `barra.riquadro.*`, `barra.preferiti.*`, `barra.personalizza.*`), esportando `IT_BARRA` e `EN_BARRA: Record<keyof typeof IT_BARRA, string>` e registrandoli in `catalog.ts` e `catalog-en.ts`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 15–181 (`FB_STORES`, `FB_LIVE`, `fbCloneTabs`, `fbStore`, `fbSave`, `fbRefreshKind`, `fbSideSync`), 669–691 (`pushUndo`, `popUndo`).
Casi limite: JSON corrotto o campi di tipo sbagliato in `viewState` (ripristina i preset senza eccezioni né dati persi); tentativo di rimuovere l'ultima scheda (rifiutato, resta almeno 1 scheda); aggiunta del 33° preferito (bloccato con risultato tipato `{ ok: false, reason: "limit" }`); idratazione asincrona che arriva dopo una modifica locale dell'utente (la revisione più alta vince, nessuna regressione); `pop()` su stack vuoto (restituisce `null`); due `svg-full`/`svg-simple` montati insieme (cambiare un preferito aggiorna entrambi, cambiare una scheda aggiorna solo il profilo proprio).
Fatto quando: `npx vitest run src/kit/floating-bar/store.test.ts src/i18n/strings.test.ts src/i18n/gergo.test.ts` verde con test su sincronia `favKey: "svg"`, migrazione/corruzione JSON, race di idratazione, cap 32 preferiti, undo 30 passi, cambio lato dock globale e parità IT/EN; `npm run typecheck` verde; ogni file <= 500 righe.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T2 · Molle `SVB_SPRINGS`, uscite interrompibili, FLIP e helper di volo (`springs.ts`)

Perché: integra le molle `v71` (`bloom`, `tile`) e tutte le micro-animazioni della barra (chiusure interrompibili, FLIP orizzontale, chip in volo nel mazzo, ghost verso stack, alone verde di localizzazione) nel motore unico `moto/`, rispettando `motionLevel() === "reduced"` e il campionamento a 480 Hz senza `linear()` né View Transitions.
Tocca: `apps/client/src/kit/floating-bar/springs.ts` (nuovo), `apps/client/src/kit/floating-bar/springs.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/types.ts`, `apps/client/src/moto/**`, `apps/client/src/theme/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/springs.ts` (<= 320 righe) importando da `../../moto` (`SPRINGS`, `sampleSpring`, `animate`, `halt`, `flip`, `motionLevel`, `motionDriver`, `type Spring`, `type Motion`) e `../../ui/lifetime` (`Lifetime`).
2. Esportare le costanti fedeli a `PLAN-ui/src/svg-barra.js:13` e `fub-barre.js`:
   ```ts
   export const FLOATING_BAR_SPRINGS = {
     bloom: { stiffness: 460, damping: 27 } as Spring,
     tile: { stiffness: 560, damping: 31 } as Spring,
     snap: SPRINGS.snap,
     soft: SPRINGS.soft,
   } as const;

   export const FLOATING_BAR_EXIT_MS = {
     closeRib: 115,
     closeMore: 120,
     closeLibrary: 140,
   } as const;

   export const EXIT_EASING = "cubic-bezier(0.25, 0.1, 0.25, 1)";
   export const LOCATE_HALO_MS = 1900;
   ```
3. Implementare e esportare le primitive:
   - `sampleFloatingSpring(name: keyof typeof FLOATING_BAR_SPRINGS, from = 0, to = 1)`: delega a `sampleSpring(FLOATING_BAR_SPRINGS[name], { from, to })` (integratore 480 Hz di `moto/spring.ts`, campionamento adattivo `samplePeriodMs()`).
   - `playSpringPose(el, name, fromPose, toPose, lifetime, delayMs?)`: anima solo `transform`/`opacity` tramite `animate(el, ...)` di `moto/`, rispettando `motionLevel() === "reduced"` e `calm` (`calmPresence` di `moto/spring.ts`), registrando l'arresto nella `Lifetime`.
   - `exitInterruptible(el, spec: { kind: keyof typeof FLOATING_BAR_EXIT_MS; keyframes: Keyframe[]; isStillClosing: () => boolean }, onDone: () => void, lifetime: Lifetime): () => void`:
     - Porting esatto di `fb7ExitAnim` (`fub-barre.js:38-63`): chiama `halt(el)` e cancella tutte le `el.getAnimations()` in corso sullo stesso nodo.
     - Se `motionLevel() === "reduced"` o `motionDriver().instant`, pulisce subito `opacity`/`transform` ed esegue `onDone()` sincrono se `isStillClosing()` è vero.
     - Altrimenti esegue l'animazione (`duration: FLOATING_BAR_EXIT_MS[spec.kind]`, `easing: EXIT_EASING`, `fill: "forwards"`). Al termine (`onfinish`) chiama `onDone()` **solo se** non è stata annullata (`!settled && spec.isStillClosing()`), poi cancella l'animazione e rimuove `opacity`/`transform` dallo stile inline. Restituisce una funzione di annullamento esplicito (usata quando l'utente riapre durante la chiusura) e la registra in `lifetime`.
   - `flipHorizontal(targets: Iterable<Element>, mutate: () => void, lifetime: Lifetime, spring: keyof typeof FLOATING_BAR_SPRINGS = "soft"): Motion`: wrappa `flip(targets, mutate, { spring: FLOATING_BAR_SPRINGS[spring], scale: false, lifetime })` saltando subito se `motionLevel() === "reduced"`.
   - `flyChipToSlot(fromRect: DOMRect, toRect: DOMRect, iconSvg: string, label: string, host: HTMLElement, lifetime: Lifetime): void`: crea `.fb7-fly-chip` posizionata con `el.style.setProperty(...)` (mai `style=""` HTML), anima `translate`/`scale`/`opacity` con `FLOATING_BAR_SPRINGS.tile`, rimuove il nodo al termine e su `lifetime.add(...)`.
   - `animateFlowGhost(el: HTMLElement, toRect: DOMRect, dir: "out" | "in", host: HTMLElement, lifetime: Lifetime): void`: crea `.svb-flow-ghost` per ingresso/uscita dallo stack `.svb-more-pill`, solo `transform`/`opacity`, rimossa sempre al termine o al teardown.
   - `triggerLocateHalo(el: HTMLElement, lifetime: Lifetime): void`: rimuove `.fb7-locate-pulse`, forza un solo reflow (`void el.offsetWidth`) solo se `motionLevel() !== "reduced"`, aggiunge `.fb7-locate-pulse`, programma rimozione a `LOCATE_HALO_MS` (`1900 ms`) con `clearTimeout` registrato in `lifetime` (con `reduced`: aggiunge lo stato evidenziato statico per 600 ms senza pulsazione).
Dal prototipo: `PLAN-ui/src/svg-barra.js` righe 12–34 (`SVB_SPRINGS`, `svbSamples`, `svbSpring`); `PLAN-ui/src/fub-barre.js` righe 38–63 (`fb7ExitAnim`), 771–815 (`flyChipToDeckSlot`), 1727–1780 (`animateFlowOut`/`animateFlowIn`), 3361–3388 (`locateOnBar` `.fb7-locate-pulse`); `PLAN-ui/src/svg-barra.css` righe 3624–3636 (`@keyframes fb7LocateHalo`, `.fb7-locate-pulse`).
Casi limite: riapertura a 40 ms dall'avvio di `exitInterruptible` (`isStillClosing()` diventa `false` o si chiama il cancellatore: `onDone` non scatta e non nasconde il pannello appena riaperto); doppio `triggerLocateHalo` ravvicinato sullo stesso elemento (il primo timer viene cancellato, nessuno spegnimento prematuro); `motionLevel() === "reduced"` (zero animazioni WAAPI, chiusura sincrona); `lifetime.close()` a metà volo di `.fb7-fly-chip` o `.svb-flow-ghost` (tutti i nodi fantasma rimossi dal DOM, zero leak).
Fatto quando: `npx vitest run src/kit/floating-bar/springs.test.ts` verifica i campioni `bloom`/`tile` a 480 Hz, l'interrompibilità `open -> close -> open` con driver manuale (`createManualDriver`), il ramo `reduced`, il doppio halo e la pulizia di `flyChipToSlot`/`animateFlowGhost` al `lifetime.close()`; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T3 · Calcolatore puro della geometria libera e motore anti-compenetrazioni (`collision.ts`)

Perché: concentra in un solo modulo puro (senza DOM né `window`, verificabile al pixel in Node su tutte le larghezze e tutti e 6 gli editor) il calcolo delle aree libere, del tetto della Libreria `--fb7-lib-top`, del posizionamento del ripiano `.svb-rib.svb-v64` (pinned, unpinned, eccezione `xlsx`) e del ribaltamento/clamp dei popover sui 3 lati del dock.
Tocca: `apps/client/src/kit/floating-bar/collision.ts` (nuovo), `apps/client/src/kit/floating-bar/collision.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/types.ts`, `apps/client/src/editors/**`, `apps/client/src/theme/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/collision.ts` (<= 380 righe) puro (zero riferimenti a `document`/`window`), esportando i tipi e le costanti geometriche fedeli a `PLAN-ui/src/fub-barre.js:701-732`, `1370-1405`, `2161-2211` e `svg-barra.css:2803-2839, 3992-4000`:
   ```ts
   export const COLLISION_CONSTANTS = {
     LIB_WIDTH: 316,
     LIB_DOCK_RESERVE: 328,      // margin-right del body editor quando Libreria docked
     LIB_RIB_RESERVE: 336,       // riserva destra del ripiano (316 + 20)
     LIB_NARROW_BREAKPOINT: 780, // sotto 780 px la Libreria va in overlay
     EDGE_PAD: 10,
     LIB_TOP_MIN: 40,
     LIB_TOP_GAP: 6,
     XLSX_FX_GAP: 6,             // floatTop = fxr.bottom - er.top + 6
     DOCK_RESERVE_SIDE: 64,
     DOCK_RESERVE_BOTTOM: 90,
     SVG_BOTTOM_CLEAR: 36,       // banda inferiore Semplice/Completo
     XLSX_BOTTOM_CLEAR: 38,      // linguette fogli .xl-tabs + stato
     MIN_AVAIL_W: 220,
     MIN_RIGHT_MAX: 250,
   } as const;

   export interface RectBox {
     readonly left: number;
     readonly top: number;
     readonly right: number;
     readonly bottom: number;
     readonly width: number;
     readonly height: number;
   }

   export interface StageCollisionInput {
     readonly editorRect: RectBox;
     readonly stageRect: RectBox | null;
     readonly libOpen: boolean;
     readonly dockVisible: boolean;
     readonly dockSide: "sinistra" | "destra" | "basso";
     readonly dockThickness?: number;
     readonly bottomStatusHeight?: number;
     readonly editorBottomClear?: number; // 36 svg, 38 xlsx, 0 altri
     readonly exclusions?: readonly RectBox[]; // miniature, split sorgente, ispettore, cassetto margine
   }

   export interface FreeStageBounds {
     readonly erW: number;
     readonly erH: number;
     readonly libOpen: boolean;
     readonly narrowLib: boolean;
     readonly leftMin: number;
     readonly rightMax: number;
     readonly availW: number;
     readonly bottomMax: number;
     readonly insets: { top: number; right: number; bottom: number; left: number };
   }
   ```
2. Implementare `computeFreeBounds(input: StageCollisionInput): FreeStageBounds`:
   - `narrowLib = erW > 0 && erW < 780`.
   - Parte da `leftMin = 10` e `rightMax = Math.max(250, Math.round(erW - (libOpen && !narrowLib ? 336 : 10)))`.
   - Se `stageRect` esiste e `stageRect.width > 120`, restringe con `leftMin = Math.max(10, Math.round(stageRect.left - editorRect.left + 10))` e `stageRight = Math.round(stageRect.right - editorRect.left - 10)` (aggiornando `rightMax = Math.min(rightMax, stageRight)` se `stageRight > leftMin + 120`).
   - Applica ogni rettangolo di `exclusions` laterali (es. colonna miniature sinistra `.pdv-thumbs`, pannello sorgente `.svs`/`.exv-src`, ispettore destro) restringendo `leftMin`/`rightMax` solo quando l'esclusione sta realmente sul bordo sinistro o destro dello stage.
   - Calcola gli `insets` da comunicare agli editor (`left`, `right`, `bottom`, `top`) includendo il dock `.pdk` visibile sul lato attivo (`sinistra` → `left += dockW`, `destra` → `right += dockW`, `basso` → `bottom += dockH`), la Libreria docked (`right += 328`), `bottomStatusHeight` e `editorBottomClear`.
   - `availW = Math.max(220, rightMax - leftMin)`.
3. Implementare `computeLibraryTop(input: { editorTop: number; refBottom: number; bandsBottom?: number | null }): number`:
   - `bottom = Math.max(refBottom, bandsBottom ?? -Infinity)`.
   - Restituisce `Math.max(40, Math.round(bottom - editorTop + 6))` (identico a `updateLibTop`, `fub-barre.js:701-713`).
4. Implementare `computeRibbonPlacement(input: { key: string; pinned: boolean; ribWidth: number; top: number; bounds: FreeStageBounds; anchorRect?: RectBox | null; editorLeft: number; editorTop: number; xlsxFxBottom?: number | null }): RibbonPlacement`:
   - Caso `pinned && key === "xlsx"`: `{ mode: "flow-xlsx", marginLeft: 10, marginRight: bounds.libOpen && !bounds.narrowLib ? 336 : 10 }` (nessun `top`/`left` assoluto: la barra sta in flusso sopra `.xl-fx`).
   - Caso `pinned` (tutti gli altri 5 editor): `left = clamp(Math.round(bounds.leftMin + (bounds.availW - ribWidth) / 2), bounds.leftMin, Math.max(bounds.leftMin, bounds.rightMax - ribWidth))`, `top`, `originX = Math.round(ribWidth / 2)`.
   - Caso `unpinned`: `floatTop = (key === "xlsx" && xlsxFxBottom != null) ? Math.round(xlsxFxBottom - editorTop + 6) : top`; `left` ancorato a `anchorRect.left - editorLeft` clampato in `[bounds.leftMin, Math.max(bounds.leftMin, bounds.rightMax - ribWidth)]`; `originX = clamp(anchorCenter - editorLeft - left, 24, Math.max(24, ribWidth - 24))`.
5. Implementare `computePopoverPlacement(input: { anchor: RectBox; popSize: { width: number; height: number }; bounds: FreeStageBounds; editorRect: RectBox; dockVisible: boolean; dockSide: "sinistra" | "destra" | "basso"; preferAbove?: boolean }): PopoverPlacement`:
   - Calcola `left`, `top`, `maxHeight`, `flippedY` in modo che il rettangolo risultante stia **interamente** dentro `[bounds.leftMin, bounds.rightMax]` e `[topMin, bottomSafe]`, dove `bottomSafe` sottrae `90 px` quando `dockVisible && dockSide === "basso"` + `bottomStatusHeight` + `editorBottomClear`. Se sotto l'ancora non basta lo spazio, ribalta sopra l'ancora (`flippedY: true`) e limita `maxHeight` senza mai superare `.pane-head`.
6. Esportare helper geometrico riusabile anche dai test Playwright: `rectsOverlapArea(a: RectBox, b: RectBox): number`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 701–732 (`updateLibTop`, `getFreeBounds`), 1370–1405 (`openMore` `availH`), 2161–2211 (`placeRib`); `PLAN-ui/src/svg-barra.css` righe 2803–2839, 3992–4000; `PLAN-ui/src/obs-exv.js` 8, 146–170; `PLAN-ui/src/obs-canvas.js` 319–326.
Casi limite: split stretto `418 px` con Libreria aperta (`narrowLib === true`: la Libreria non sottrae 336 px e va in overlay); soglia esatta `779 px` vs `780 px`; `xlsx` pinned e unpinned con barra della formula di altezza variabile (`28 px` vs `96 px` multiriga); popover aperto dalla pastiglia `.fb7-fav-style` quando `dockSide === "basso"` (deve aprirsi sopra il dock, mai tagliato in fondo) e quando `dockSide === "destra"` con Libreria aperta (si apre verso sinistra nell'area libera); `editorRect.width === 0` (riquadro nascosto: nessun `NaN` né `Infinity`).
Fatto quando: `npx vitest run src/kit/floating-bar/collision.test.ts` dimostra `rectsOverlapArea === 0` e pieno contenimento per tutte le combinazioni (6 profili × larghezze `1280`, `800`, `780`, `779`, `418` × 3 lati dock × Libreria aperta/chiusa × `pinned`/`unpinned`); `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T4 · Pelle, anatomia e struttura `v71` (barra stondata, riquadri `.fbx`, Libreria bianca, dock e anti-overlap)

Perché: porta l'intero CSS di `PLAN-ui/src/svg-barra.css` nella serie Scrittoio rispettando la separazione pelle/struttura di `sanitizeThemeCss`, il limite di 1500 righe per file e il contratto `anatomia.test.ts` prima che il DOM del motore venga montato.
Tocca: `apps/client/src/theme/scrittoio/skin/floating-bar.css` (nuovo), `apps/client/src/theme/scrittoio/skin/floating-bar-boxes.css` (nuovo), `apps/client/src/theme/scrittoio/skin/floating-bar-library.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar.ts` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar-boxes.ts` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar-library.ts` (nuovo), `apps/client/src/theme/scrittoio/structure/floating-bar.css` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/structure/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`, `apps/client/src/theme/scrittoio/skin.css` (generato), `apps/client/src/theme/scrittoio/structure.css` (generato), `apps/client/theme/author/README.md` (generato)
Non toccare: `apps/client/src/theme/scrittoio/skin/kit.css`, `apps/client/src/theme/scrittoio/skin/draw.css`, `apps/client/src/theme/scrittoio/recipe.ts`, `apps/client/src/kit/**`, `apps/client/bench/**`
Dipende da: T1
Ondata: 2
Cosa fare:
1. Spostare (non riscrivere) `PLAN-ui/src/svg-barra.css` (righe 1–4734) nei 3 pezzi di pelle (ciascuno **<= 1250 righe**) e nel pezzo di struttura (**<= 1100 righe**), applicando le sole differenze forzate della tabella in cima:
   - **`skin/floating-bar.css`** (pelle della barra superiore, ripiano, banner, dock, pastiglia, popover e modale):
     - barra superiore `.gbar[data-v61="on"]`, `.svb-cats`, linguette `.svb-head` (0 px/8 px come da `svg-barra.css:2516-2548`), cursore elastico `.svb-thumb` (`L117`), `+` `.svb-add-tab`, utility `.svb-util`, fallback `.svb-util-swatch` (`L1842-1845`), pulsante `.svb-lib-btn` (`L2550-2590`);
     - ripiano fluttuante stondato `.svb-rib.svb-v64` (`L2593-2808`, `border-radius: 14px`, `background: var(--sheet)`, bordo `1px solid var(--border)`, ombra `--svb-rib-shadow` con sostituzione esplicita dei due `backdrop-filter` a `L2768-2769` con sfondo pieno `var(--sheet)`);
     - banner `.fb7-edit-banner` + badge `.fb7-undo-cnt`, dock preferiti `.pdk[data-favbar="on"]`, `.fav-rail`, `.fav-btn`, `.fav-sep`, `.fav-add`, separatore `.fb7-fav-sep`, pastiglia stile `.fb7-fav-style` (`L799-880, 3877-3972`);
     - popup `.svb-more-pop` (`L350-560, 3680-3750`), modale `.svb-cust` (`L965-1393`), fantasmi `.fb7-fly-chip` / `.svb-flow-ghost` e `@keyframes fb7LocateHalo` / `.fb7-locate-pulse` (`L3624-3636`).
   - **`skin/floating-bar-boxes.css`** (pelle dei riquadri `.fbx`, 4 viste, mazzo `6+1`, stack destro e adattamenti visivi editor):
     - riquadri `.fbx`, presa `.fbx-h`, stato drag/tilt, `.fbx-btn`, `.fbx-cust-*`, `.fbx-size`, guida magnetica `.fbx-guide` (`L1983-2463`);
     - viste `.v64-tile`, `.v64-row`, `.v64-ico`, mazzo `6+1` `.v64-folder`, `.v64-deck-top`, `.v64-deck-card`, `.v64-deck-more` (`L2979-3606`);
     - stack destro `.svb-more-pill[data-stack="on"]` (`L3637-3711`);
     - vestiti specifici per gli editor con barra attiva (`.of-bar[data-fb="on"]`, `.pdv[data-mode="modifica"] .pdv-bar`, `.svv.exv`, `.lv`).
   - **`skin/floating-bar-library.css`** (pelle della **Libreria bianca** `.fb7-library`, `svg-barra.css:3974-4734`):
     - `.fb7-library`: **`background: var(--sheet)`** (`#fcfefd` in chiaro, `#131c16` in scuro; mai `--bg`, `--bg-hover` o `--slip`!), bordo `1px solid var(--border)`, ombra `var(--shadow-pop, ...)`;
     - categorie aperte `.fb7-cat[data-open="true"]`, campo ricerca `.fb7-lib-search` e chip recenti `.fb7-rec-chip`: **`background: var(--bg-elev)`** (`#ffffff` in chiaro, `#1e2923` in scuro);
     - controllo segmentato `.fb7-mode-seg` con pillola `.fb7-mode-pill`: **`background: var(--chip, var(--bg-elev))`** (`#ffffff` in chiaro);
     - filtri `.fb7-filters`, anteprime 7 icone `+N`, righe `.fb7-item` (stella, occhio, `+`, nota `.fb7-edit-note`), piede `.fb7-lib-foot`, stato vuoto.
   - Tutte le letture dei ruoli facoltativi usano la riserva (`var(--chip, var(--bg-elev))`, `var(--sel, color-mix(in srgb, var(--accent) 10%, transparent))`, `var(--page, var(--bg))`, `var(--shadow-raise, ...)`).
2. Creare **`structure/floating-bar.css`** (<= 1100 righe) con tutte le proprietà non tematizzabili/strutturali: `position`, `z-index`, `display`, `inset`/`top`/`left`/`right`/`bottom`, `width`/`height`/`min-*`/`max-*`, `padding`/`margin`, `flex`/`grid`/`gap`, `overflow`, `overscroll-behavior`, `grid-template-rows: 0fr -> 1fr` per `.fb7-edit-banner`, `[hidden] { display: none !important }`, protezione principianti (controlli `.fbx-cust-*`, `.fbx-resize`, `.svb-add-tab`, `.fav-add`, `.fb7-edit-note` nascosti fuori da `[data-fb-customizing="true"]`), `--fb7-lib-top`, riserva laterale `margin-right: 328px` sul corpo editor (`[data-fb-lib="true"]:not([data-fb-lib-narrow="true"])`), `padding-top` di sicurezza su `.dx-scroll` (`102px`/`84px`), `.svv-msg`/`.lv-msg` (`104px`/`88px`), margini inferiori Libreria (`36px` `.svv`, `38px` `.xl`), layout 3 lati `.pdk[data-side="sinistra"|"destra"|"basso"]`, modalità ridotta `.moto-ridotto` / `@media (prefers-reduced-motion: reduce)`.
3. Creare i 3 moduli di anatomia `anatomia/floating-bar.ts`, `anatomia/floating-bar-boxes.ts`, `anatomia/floating-bar-library.ts` (strato `"cornice"`): ogni classe dei 3 CSS dichiarata 1:1 senza duplicati con altri pezzi, e tutti i selettori `[data-*]` coerenti con `FB_DATA_ATTRS` di `T1`.
4. Registrare:
   - in `skin/order.ts` (appena prima di `"fogli-stretti"` e `"motion"`, riga 62 di `origin/main`): `"floating-bar"`, `"floating-bar-boxes"`, `"floating-bar-library"`;
   - in `anatomia.ts`: import e voci in `DECLARED` nello stesso ordine;
   - in `structure/order.ts` (dopo `"draw-panels"`, riga 25 di `origin/main`): `"floating-bar"`.
5. Eseguire `npm run theme:generate && npm run theme:verify`.
Dal prototipo: `PLAN-ui/src/svg-barra.css` righe 1–4734; `PLAN-ui/src/tokens.css` righe 3–25; `PLAN-ui/src/dark.css` righe 1–24.
Casi limite: proprietà strutturale sfuggita in `skin/` o `backdrop-filter` residuo (`gate.test.ts` deve passare in tutte e 4 le varianti `light`/`dark` × `normal`/`high`); attributo `data-*` non scritto in `FB_DATA_ATTRS` (`anatomia.test.ts` 0 orfani); classe già dichiarata in `skin/vassoio.css` o `skin/astuccio.css` (zero conflitti di strato in `LAYER_CONFLICTS`: se `.gbar`/`.pdk` sono già dichiarati da un piano fratello, riusare lo stesso strato `"cornice"` senza ridefinirli in doppio); alto contrasto (confini netti su `.svb-rib.svb-v64`, `.fb7-library`, `.fb7-fav-style`).
Fatto quando: `npm run theme:generate && npm run theme:verify` verdi; `npx vitest run src/theme/scrittoio/anatomia.test.ts src/theme/scrittoio/gate.test.ts src/theme/scrittoio/recipe-cost.test.ts` verdi; `node .github/scripts/check-source-size.mjs` verde (tutti i file nuovi <= 1500 righe, `skin/kit.css` e `skin/draw.css` invariati).
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): `skin/floating-bar*.css` e `structure/floating-bar.css`.

---

## T5 · Banco di conformità precoce, animazioni e fixture di prova per `cornice-barra`

Perché: come in `piano/cornice-pdf` (`T1`) e `piano/cornice-disegno` (`T2`), la mappa di conformità e i valori estratti dal prototipo devono nascere subito con `attende`, così il motore (`T13`) e ciascuno dei 6 adattatori (`T14`–`T19`) provano sul posto la parità al pixel e al fotogramma col prototipo, senza accumulare derive fino alla fine.
Tocca: `apps/client/bench/conformita/mappa-cornice-barra.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/comuni.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/viste.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-barra.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-riquadri.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-dock.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-libreria.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-modifica.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-svg.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-docx.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-xlsx.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-pdf.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-exv.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi-editor-canvas.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/animazioni.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra.json` (nuovo, generato), `apps/client/bench/conformita/cornice-barra-animazioni.json` (nuovo, generato), `apps/client/bench/conformita/eccezioni-cornice-barra.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-barra-animazioni.json` (nuovo), `apps/client/src/host/fake-floating-bar.ts` (nuovo), `apps/client/src/host/fake-vault.ts`, `apps/client/src/host/fake-drawing.ts`, `apps/client/bench/scene/shell-barra-fluttuante.mjs` (nuovo), `apps/client/bench/scene.mjs`
Non toccare: `apps/client/bench/conformita/mappa-editor.mjs`, `apps/client/bench/conformita/mappa-disegno-completo.mjs`, `apps/client/src/host/fake.ts`, `apps/client/src/theme/**`, `apps/client/src/kit/**`
Dipende da: T1
Ondata: 2
Cosa fare:
1. Creare `apps/client/src/host/fake-floating-bar.ts` (<= 450 righe, senza toccare `host/fake.ts` che ha tetto 2448 righe): esporta i fixture deterministici dei 6 documenti demo del simulatore (`svg-pianta`, `docx-lettera`, `xlsx-conti`, `pdf-modulo`, `ob-percorso.excalidraw.md`, `ob-lavagna.canvas`) e l'aggancio `?exv=1` in `fake-vault.ts` / `fake-drawing.ts` con dati statici locali (zero file personali dell'utente, data congelata `MOMENT`).
2. Creare `apps/client/bench/scene/shell-barra-fluttuante.mjs` (registrato in `bench/scene.mjs`) esportando:
   - le sole 3 scene aggiuntive minime per `SCENE` dove quelle esistenti non bastano (`barra-svg-libreria`, `barra-exv`, `barra-dock-sinistra`), più la pagina kit dedicata (`kit-barra` su `bench/kit.html?barra=1` per `T13`);
   - la tabella esportata `BARRA_OVERLAP_TARGETS` riusata poi da `T22` su tutti e 6 gli editor.
   - Nota per il runner CI: le baseline PNG in `bench/baseline/` per i 3 nuovi ID di `SCENE` arrivano esclusivamente dal runner Linux (`baseline.yml`), mai da PC senza font tarati.
3. Creare `apps/client/bench/conformita/mappa-cornice-barra.mjs` e la cartella `cornice-barra/`:
   - `PROTOTIPO = { nome: "cornice-barra", ramo: "piano/cornice-barra-fluttuante", file: "PLAN-ui/fub-simulatore.html", radice: "#panes" }` con comandi di luce (`#luce [data-v=...]`) e larghezza (`#finestra [data-v=...]`) + `window.__fub.show(...)` / `window.__fub.barre`.
   - `TRADUZIONI`: corrispondenza esatta dai token `tokens.css`/`dark.css` (`--sheet`, `--sheet-2`, `--bg-elev`, `--chip`, `--sel`, `--accent`, `--accent-soft`, `--accent-wash`, `--overlay-hover`, `--overlay-active`, `--border`, `--border-strong`, `--text`, `--muted`, `--danger`) ai ruoli della serie Scrittoio.
   - `cornice-barra/comuni.mjs`: 4 stati (`chiaro-1280`, `scuro-1280`, `chiaro-760`, `scuro-760` — così verifica sia la Libreria docked `>= 780 px` sia la Libreria overlay `< 780 px`!).
   - `cornice-barra/viste.mjs`: viste `barra-base`, `barra-riquadri`, `barra-dock`, `barra-libreria`, `barra-modifica`, `editor-svg`, `editor-docx`, `editor-xlsx`, `editor-pdf`, `editor-exv`, `editor-canvas`.
   - **File di pezzi disgiunti per task** (ogni pezzo nasce con `attende: "piano/cornice-barra-fluttuante T<n>"`, zero conflitti nelle ondate parallele):
     - `pezzi-barra.mjs` (`attende: "... T13"`): `.gbar[data-v61="on"]`, `.svb-head`, `.svb-thumb`, `.svb-rib.svb-v64` (`border-radius: 14px`, sfondo `--sheet`, ombra), `.svb-lib-btn`;
     - `pezzi-riquadri.mjs` (`attende: "... T13"`): `.fbx`, `.fbx-h`, `.v64-tile`, `.v64-row`, `.v64-ico`, `.v64-folder`, `.v64-deck-more`, `.svb-more-pill`, `.svb-more-pop`, `.fbx-guide`;
     - `pezzi-dock.mjs` (`attende: "... T13"`): `.pdk[data-favbar="on"]`, `.fav-btn`, `.fb7-fav-sep`, `.fb7-fav-style`, `.svb-util-swatch`;
     - `pezzi-libreria.mjs` (`attende: "... T13"`): `.fb7-library` (**bianca `--sheet` `#fcfefd` in chiaro!**), `.fb7-cat[data-open="true"]` (`--bg-elev` `#ffffff`), `.fb7-lib-search`, `.fb7-mode-seg`, `.fb7-mode-pill`, `.fb7-filters`, `.fb7-rec-chip`, `.fb7-item`, `.fb7-lib-foot`;
     - `pezzi-modifica.mjs` (`attende: "... T13"`): `.fb7-edit-banner`, `.fb7-undo-cnt`, `.svb-cust`, `.fb7-locate-pulse`;
     - `pezzi-editor-{svg,docx,xlsx,pdf,exv,canvas}.mjs` (`attende: "... T14..T19"`): uno per editor, coprendo gli stili e posizionamenti specifici di ciascun adattatore.
   - `cornice-barra/animazioni.mjs`: voci `ANIMAZIONI` (con `attende: "... T13"`): scivolamento `.svb-thumb` (`snap`), apertura/chiusura `.svb-rib.svb-v64` (`bloom` / 115 ms), apertura/chiusura `.fb7-library` (140 ms), popover mazzo `6+1` (`tile`/`bloom`), popup `.svb-more-pop` (120 ms), FLIP orizzontale su cambio larghezza — in moto pieno e moto ridotto, chiaro e scuro.
4. Estrarre i valori attesi dal prototipo: `node bench/conformita/estrai.mjs cornice-barra --rev=HEAD` e `node bench/conformita/animazioni.mjs --estrai cornice-barra --rev=HEAD` generando `cornice-barra.json` e `cornice-barra-animazioni.json`; inizializzare `eccezioni-cornice-barra.json` con la sola eccezione forzata (`backdrop-filter` assente su `.svb-rib.svb-v64` per `NEVER_PROPERTIES` WebKitGTK) e `eccezioni-cornice-barra-animazioni.json` (`[]`).
Dal prototipo: `PLAN-ui/fub-simulatore.html`, `PLAN-ui/src/svg-barra.css`, `PLAN-ui/src/tokens.css`, `PLAN-ui/src/dark.css`.
Casi limite: un selettore della mappa che il prototipo non trova (errore immediato di `estrai.mjs`, corretto qui); `mappa-editor.mjs` e `editor.json` restano byte per byte identici; nessun percorso locale assoluto in nessun file generato.
Fatto quando: `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` e `npm run bench:animazioni -- --prototipo=cornice-barra` escono con codice 0 riportando solo i pezzi in `attende` (`T13`..`T19`) e zero rossi; `git diff --exit-code bench/conformita/editor.json` verde; `node .github/scripts/check-source-size.mjs` verde (`host/fake.ts` invariato).
Prova: `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra && npm run bench:animazioni -- --prototipo=cornice-barra` (in coda) e `scripts/check.sh --rapido`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): non c'è `mappa-cornice-barra.mjs`; la barra del disegno la confrontano le mappe `disegno-cornice-*` del piano del disegno.

---

## T6 · Riquadri `.fbx` modulari, 4 viste, mazzo `6+1` e guida magnetica (`boxes.ts`)

Perché: costruisce il cuore visivo della barra fluttuante — i riquadri `.fbx` nelle 4 viste (`tiles`, `rows`, `icons`, `folder`), il mazzo `6+1` con promozione dinamica degli strumenti recenti e il ridimensionamento con guida magnetica `.fbx-guide` — in un modulo isolato e testabile.
Tocca: `apps/client/src/kit/floating-bar/boxes.ts` (nuovo), `apps/client/src/kit/floating-bar/boxes.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2
Ondata: 2
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/boxes.ts` (<= 750 righe) esportando:
   ```ts
   export interface ResolvedBoxData {
     readonly config: FloatingBarBoxConfig;
     readonly mod: FloatingBarModule;
     readonly view: Exclude<BoxView, "folder">;
     readonly effView: BoxView;
     readonly items: readonly FloatingBarItem[];
     readonly extraItems: readonly FloatingBarItem[];
   }

   export interface BoxRenderCallbacks {
     readonly onRunItem: (item: FloatingBarItem, btn: HTMLElement, boxId: string) => void;
     readonly onOpenFolderPop: (anchor: HTMLElement, items: readonly FloatingBarItem[], title: string, boxId: string) => void;
     readonly onCycleSize: (boxId: string, next: BoxSizeMode) => void;
     readonly onCycleView: (boxId: string, next: BoxView) => void;
     readonly onRemoveBox: (boxId: string) => void;
     readonly onBoxWidthChange: (boxId: string, width: BoxWidth) => void;
     readonly onOpenBoxMenu?: (boxId: string, anchor: HTMLElement) => void;
   }

   export function resolveBoxData(
     boxCfg: FloatingBarBoxConfig,
     modulesMap: ReadonlyMap<string, FloatingBarModule>,
     adapter: FloatingBarAdapter,
   ): ResolvedBoxData | null;

   export function deckTopItems(
     items: readonly FloatingBarItem[],
     lastUsedId: string | undefined,
     maxTop?: number, // default 3
   ): { top: FloatingBarItem[]; rest: FloatingBarItem[] };

   export function renderBoxElement(
     data: ResolvedBoxData,
     opts: { ribLabels: boolean; customizing: boolean; lastUsedId?: string; isFirst: boolean },
     callbacks: BoxRenderCallbacks,
     lifetime: Lifetime,
   ): HTMLElement;

   export function startBoxResize(
     boxEl: HTMLElement,
     event: PointerEvent,
     opts: { minW: number; maxW: number; stepPx: number; hostEl: HTMLElement; onCommit: (w: BoxWidth) => void },
     lifetime: Lifetime,
   ): void;
   ```
2. Implementare le 4 viste fedeli a `PLAN-ui/src/fub-barre.js:1560-1855`:
   - `tiles`: griglia di tessere `.v64-tile` (icone `17 px`, etichetta sotto quando `ribLabels === true`, solo icona con `data-tip` quando `ribLabels === false`).
   - `rows`: righe compatte `.v64-row` su 2–3 colonne (icone `15 px`).
   - `icons`: bottoni compatti `.v64-ico` solo icona (`15 px`).
   - `folder` (`.v64-folder` mazzo `6+1`): usa `deckTopItems(items, lastUsedId, 3)` per disporre in `.v64-deck-top` fino a 3 strumenti frequenti/recenti (promuovendo l'ultimo usato in cima senza duplicati, e lanciando `flyChipToSlot` di `T2` quando l'utente sceglie una voce dal popover del mazzo) + `.v64-deck-more` pila visiva di 3 carte `.v64-deck-card` con badge `+N` (omesso se `rest.length === 0`, mai `+0`!) che apre il popover di cartella.
3. Intestazione `.fbx-h` e protezione principianti:
   - Presa `.fbx-h` con titolo breve e controlli `.fbx-cust-sz` (`auto`/`open`/`fold`), `.fbx-cust-vw` (`tiles`/`rows`/`icons`/`folder`), rimuovi/menu esposti nel DOM ma visibili e interattivi **solo sotto `[data-fb-customizing="true"]`** (`tabindex="-1"` / `inert` fuori modifica).
   - Doppio clic sull'intestazione in modifica alterna `fold`/`open`.
   - Roving `tabindex` (`ArrowLeft`/`ArrowRight`/`Home`/`End`) tra gli strumenti visibili del riquadro e supporto tastiera `Shift+ArrowLeft`/`Shift+ArrowRight` in modifica per il resize a passi di colonna.
4. Ridimensionamento diretto `startBoxResize` + guida magnetica `.fbx-guide` (`fub-barre.js:2522-2598`): cattura del puntatore (`setPointerCapture`), snap magnetico ai multipli di colonna con guida visiva `.fbx-guide` posizionata tramite `el.style.setProperty(...)`, annullamento su `Escape` o `pointercancel`, commit su `pointerup` via `onCommit` (ripristino a `"fit"` su doppio clic sulla maniglia). Zero `style=""` HTML: ogni larghezza usa `boxEl.style.setProperty("--fbx-w", ...)`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 404–460 (`resolveBoxData`), 758–815 (`deckTopItems`, `flyChipToDeckSlot`), 1560–1855, 2522–2598 (`startBoxResize`, `.fbx-guide`), 2960–3035.
Casi limite: modulo con 0 voci (non renderizzato o stato vuoto pulito senza crash); mazzo `6+1` con 2, 3, 4 e 15 voci (con <= 3 nessun bottone `.v64-deck-more`, mai `+0`; con 4 mostra 3 in testa e `+1`); voce disabilitata con `disabledReason` (`aria-disabled="true"` + tooltip col motivo, nessun `run` al clic); `pointercancel` o smontaggio durante `startBoxResize` (rimuove `.fbx-guide` e rilascia pointer capture).
Fatto quando: `npx vitest run src/kit/floating-bar/boxes.test.ts` prova tutte e 4 le viste, `deckTopItems` (2/3/4/15 voci + promozione senza duplicati), protezione controlli con `customizing=false`, `startBoxResize` + `Escape`/`pointercancel`, roving `ArrowLeft`/`ArrowRight` e zero `style=""` HTML; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T7 · Dock dei preferiti `.pdk`, pastiglia stile `.fb7-fav-style` e cambio lato (`favorites.ts`, `dock-swatch.ts`)

Perché: porta il dock rapido dei preferiti comune ai 6 editor (max 32 strumenti, etichette opzionali, stato sincronizzato su `favKey`) e la pastiglia compatta di stile/colore con cambio lato immediato (`sinistra`, `destra`, `basso`) e fallback nella barra alta quando il dock è nascosto.
Tocca: `apps/client/src/kit/floating-bar/favorites.ts` (nuovo), `apps/client/src/kit/floating-bar/dock-swatch.ts` (nuovo), `apps/client/src/kit/floating-bar/favorites.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/kit/floating-bar/customize.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T3
Ondata: 3
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/favorites.ts` (<= 450 righe) esportando:
   ```ts
   export interface FavoritesDockController {
     readonly railEl: HTMLElement;
     readonly addBtnEl: HTMLElement;
     sync(): void;
     toggleFavorite(itemId: string): { added: boolean; limitReached?: boolean };
     isFavorite(itemId: string): boolean;
     destroy(): void;
   }

   export function createFavoritesDock(opts: {
     dockEl: HTMLElement;
     adapter: FloatingBarAdapter;
     store: FloatingBarStoreState;
     hub: FloatingBarStoreHub;
     onMutate: (label: string) => void;
     onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
     onOpenCustomize: (anchor: HTMLElement) => void;
     onSideChange: (side: DockSide) => void;
     lifetime: Lifetime;
   }): FavoritesDockController;
   ```
   - Costruisce `.fav-rail[role=group]`, `.fav-add[data-fav="cust"]`, imposta `dockEl.dataset.favbar = "on"`, sincronizza `dockEl.dataset.side` dal lato globale di `hub` e `dockEl.dataset.favLabels = store.favLabels ? "on" : "off"`.
   - Renderizza fino a `MAX_FAV_ITEMS` (32) preferiti più i separatori `"sep"` (`.fav-sep`): supporta `.fav-btn`, `.fav-btn.fav-fs` (swatch doppi SVG), `.fav-btn.fav-val` (valore testuale), `.fav-btn.fav-custom` (customHtml) — applicando ogni variabile dinamica `item.cssVars` via `btn.style.setProperty(k, v)` (zero `style=""`).
   - Stato vuoto: `<span class="fav-empty">` localizzato.
   - Menu contestuale (via `showContextMenu` di `ui/menu.ts`): «Togli dai preferiti», «Sposta prima» / «Sposta dopo», «Mostra nomi» / «Solo icone», «Posizione dock ›» (`Sinistra` / `Destra` / `Basso`), «Personalizza barra e preferiti…».
2. Creare `apps/client/src/kit/floating-bar/dock-swatch.ts` (<= 320 righe) esportando:
   ```ts
   export interface DockSwatchController {
     sync(spec: FloatingBarDockStyleSpec | null, favOn: boolean, side: DockSide): void;
     openSidePopover(anchor: HTMLElement): void;
     closePopover(): void;
     destroy(): void;
   }

   export function createDockStyleSwatch(opts: {
     dockEl: HTMLElement | null;
     utilEl: HTMLElement;
     getFreeBounds: () => FreeStageBounds;
     getEditorRect: () => RectBox;
     getDockSide: () => DockSide;
     onSelectSide: (side: DockSide) => void;
     lifetime: Lifetime;
   }): DockSwatchController;
   ```
   - Appende in coda al `dockEl` (dopo `.fav-add`) il separatore `<i class="fb7-fav-sep">` e il pulsante `<button class="fb7-fav-style" data-fb7-dock-style="1" aria-haspopup="dialog">` (`fub-barre.js:342-353`).
   - Quando `favOn === false` (dock spento) e `spec !== null`, monta il pulsante di ripiego `.gb.svb-util-swatch[data-fb7-util-style="1"]` in testa a `utilEl` (`fub-barre.js:3704-3717`), applicando `spec.vars` con `el.style.setProperty(k, v)` (zero `style=""`).
   - Al clic sulla pastiglia: se l'adattatore dichiara `spec.run(btn)` apre il pannello stile dell'editor (con integrazione del selettore 3 lati `Sinistra`/`Destra`/`Basso` in piede o tramite menu dedicato sul tasto destro/freccia), posizionato sempre con `computePopoverPlacement` di `T3` ed entrata `bloom` di `T2`. Al cambio lato invoca `onSelectSide(side)` che aggiorna `hub.setDockSide(side)` e ricalcola le collisioni su tutte le barre vive.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 138–149 (`fbSideSync`), 326–356, 3692–3790, 4316–4340 (`fbMakeOfficeDock`); `PLAN-ui/src/svg-barra.css` righe 799–880, 1457–1620, 1842–1845, 2818–2830, 3877–3972.
Casi limite: dock nascosto (`favOn: false`: `.svb-util-swatch` visibile in barra alta e funzionante, nessun controllo irraggiungibile); 32 preferiti su schermo basso con `side="sinistra"` o `"destra"` (scorrimento interno su `.fav-rail` senza sconfinare sopra il ripiano pinned né sotto `footer.pane-status`); cambio lato da `"basso"` a `"destra"` con popover aperto su finestra stretta `760 px` (popover riposizionato o chiuso pulito senza tagli); adattatore senza `dockStyle` (es. `canvas` senza stile attivo: nasconde `.fb7-fav-sep` e `.fb7-fav-style` lasciando il cambio lato nel menu contestuale del dock).
Fatto quando: `npx vitest run src/kit/floating-bar/favorites.test.ts` prova aggiunta/rimozione fino a 32 preferiti, sincronizzazione `favKey`, fallback `.svb-util-swatch`, cambio lato `sinistra`/`destra`/`basso`, posizionamento popover dentro `FreeStageBounds` e zero `style=""` HTML; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T8 · Impaginazione progressiva a 6 stadi, auto-fold `6+1`, stack destro e FLIP (`layout.ts`)

Perché: realizza l'algoritmo esatto `layoutRib` di `v71` che degrada e recupera in modo simmetrico densità, etichette, cartelle `6+1` e stack destro `.svb-more-pill` a qualsiasi larghezza di finestra o split, con FLIP orizzontale e popup `.svb-more-pop` sempre clampati nell'area libera.
Tocca: `apps/client/src/kit/floating-bar/layout.ts` (nuovo), `apps/client/src/kit/floating-bar/layout.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/boxes.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/kit/floating-bar/customize.ts`
Dipende da: T1, T2, T3, T6
Ondata: 3
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/layout.ts` (<= 680 righe) esportando:
   ```ts
   export interface LayoutRibbonContext {
     readonly key: EditorBarKey;
     readonly el: HTMLElement;
     readonly ribEl: HTMLElement;
     readonly moreBtnEl: HTMLElement;
     readonly store: FloatingBarStoreState;
     readonly activeTabId: string | null;
     readonly anchorEl: HTMLElement | null;
     readonly bounds: FreeStageBounds;
     readonly libTop: number;
     readonly xlsxFxBottom: number | null;
     readonly boxElements: readonly HTMLElement[];
     readonly boxDataOf: (bx: HTMLElement) => ResolvedBoxData | null;
     readonly animate: boolean;
     readonly lifetime: Lifetime;
   }

   export interface LayoutRibbonResult {
     readonly density: 0 | 1 | 2;
     readonly autoFoldedIds: readonly string[];
     readonly overflowBoxIds: readonly string[];
     readonly placement: RibbonPlacement;
   }

   export function layoutRibbon(ctx: LayoutRibbonContext): LayoutRibbonResult;

   export function createMorePopoverController(opts: {
     ribEl: HTMLElement;
     hostEl: HTMLElement;
     getFreeBounds: () => FreeStageBounds;
     getEditorRect: () => RectBox;
     getDockState: () => { visible: boolean; side: DockSide };
     onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
     lifetime: Lifetime;
   }): {
     open(anchor: HTMLElement, sections: readonly { title: string; items: readonly FloatingBarItem[] }[], kind: "more" | "box", boxId?: string): void;
     close(immediate?: boolean): void;
     isOpen(): boolean;
     kind(): "more" | "box" | null;
   };
   ```
2. Implementare letteralmente la pipeline a 6 stadi di `PLAN-ui/src/fub-barre.js:1856-2211`:
   - Calcola `maxW = bounds.availW` e lo scrive via `ribEl.style.setProperty("max-width", `${maxW}px`)`.
   - Ripristina allo stato naturale i riquadri (`density = 0`, `autoFold` rimosso, `hidden = false`, etichette naturali, stack nascosto) misurando `fits()` (`ribEl.scrollWidth <= maxW + 1`).
   - **Stadio 1**: `density = 1`, poi se `!fits()` `density = 2` (`ribEl.dataset.density = String(d)`).
   - **Stadio 2**: da destra verso sinistra (`fromRight`), sui riquadri non primari (`!isPrimary`, dove `isPrimary = bx === first || data.config.size === "open"`), comprime etichette (`squeezeLabels(bx, true)`).
   - **Stadio 2b**: da destra, sui secondari non piegati con `data.items.length >= 4 && bx.offsetWidth > 96`, attiva `autoFold` (`bx.dataset.folded = "true"`, `bx.dataset.effView = "folder"`, `bx.dataset.autoFold = "true"`) trasformandoli al volo nel mazzo `6+1` senza mutare lo store persistito.
   - **Stadio 3**: da destra, i secondari ancora eccedenti (`bx !== first && data.config.size !== "open"`) vengono nascosti (`bx.hidden = true`) e accodati allo stack destro `.svb-more-pill[data-stack="on"]` (anteprima fino a 3 icone + contatore).
   - **Stadio 4**: comprime etichette sui primari visibili, poi sposta nello stack anche i `"open"` eccedenti (tranne `first`).
   - **Stadio 5 (recupero simmetrico)**: garantito dal ricalcolo pulito dall'alto a ogni allargamento della finestra o chiusura della Libreria: appena lo spazio torna, i riquadri escono dallo stack, si riaprono da `autoFold`, ripristinano le etichette e tornano a `density = 0`.
   - **Stadio 6 (emergenza `< 340 px`)**: se anche il solo `first` supera `maxW`, applica cap interno sui suoi bottoni e sposta le voci eccedenti nello stack `.svb-more-pill` con badge `+N`.
3. Animazioni e posizionamento:
   - Quando `ctx.animate === true` e `motionLevel() !== "reduced"`, wrappa la transizione con `flipHorizontal` (`T2`) sui riquadri visibili prima/dopo e lancia `animateFlowGhost` per i riquadri che entrano o escono dallo stack.
   - Invoca `computeRibbonPlacement` (`T3`) e applica `top`/`left`/`transform-origin` (oppure `margin-left`/`margin-right` per `xlsx` pinned) solo via `style.setProperty(...)`.
   - In `createMorePopoverController`: costruisce `.svb-more-pop` con colonne tessere impostate tramite `gridEl.style.setProperty("--v64-tcols", String(tcols))` (eliminando lo `style="--v64-tcols:..."` di `fub-barre.js:1453`!), posizionato con `computePopoverPlacement` (`T3`), apertura `bloom` e chiusura `exitInterruptible` (`closeMore` 120 ms).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 1392–1558 (`closeMore`, `openMore`), 1856–2220 (`layoutRib`, `snapRibGeometry`, `placeRib`, `updateRibEnd`); `PLAN-ui/src/svg-barra.css` righe 350–560, 2593–2808, 3637–3750.
Casi limite: ciclo completo `1400 px -> 900 px -> 680 px -> 418 px -> 320 px -> 1400 px` (ritorna esattamente a `density = 0`, 0 `autoFold`, 0 `overflowBoxIds`); `ResizeObserver` a raffica ogni 8 ms (coalescing su un solo `rAF`, zero ghost appesi); popup `.svb-more-pop` aperto mentre la finestra si riallarga svuotando lo stack (il popup si chiude subito con `exitInterruptible` e restituisce il fuoco pulito); zero `style=""` HTML nei popup generati.
Fatto quando: `npx vitest run src/kit/floating-bar/layout.test.ts` dimostra ciascuno dei 6 stadi, la soglia `items.length >= 4 && width > 96`, il recupero simmetrico, il cap `< 340 px`, il posizionamento `xlsx` pinned/unpinned e la chiusura pulita di `.svb-more-pop`; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T9 · Pannello laterale `Libreria` bianca (`library.ts`)

Perché: realizza il pannello laterale `.fb7-library` bianco in tema chiaro (`--sheet` `#fcfefd` / `--bg-elev` `#ffffff`, mai grigio) e coerente in scuro, con ricerca istantanea, navigazione completa da tastiera, 3 viste segmentate, 4 filtri, chip recenti, localizzazione con alone verde e drag diretto sulla barra.
Tocca: `apps/client/src/kit/floating-bar/library.ts` (nuovo), `apps/client/src/kit/floating-bar/library.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/customize.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T3, T4
Ondata: 3
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/library.ts` (<= 680 righe) esportando:
   ```ts
   export interface LibraryController {
     readonly el: HTMLElement;
     isOpen(): boolean;
     open(focusSearch?: boolean, animate?: boolean): void;
     close(animate?: boolean): void;
     toggle(focusSearch?: boolean): void;
     recordRecent(itemId: string): void;
     paint(): void;
     syncGeometry(bounds: FreeStageBounds, libTop: number): void;
     destroy(): void;
   }

   export function createFloatingBarLibrary(opts: {
     hostEl: HTMLElement;
     adapter: FloatingBarAdapter;
     store: FloatingBarStoreState;
     isCustomizing: () => boolean;
     isFavorite: (itemId: string) => boolean;
     findItemLocation: (itemId: string) => { tabId: string; boxId: string; boxTitle: string } | null;
     onRunItem: (item: FloatingBarItem, anchor: HTMLElement) => void;
     onToggleFavorite: (itemId: string) => void;
     onLocateItem: (itemId: string) => void;
     onAddItemToBar: (itemId: string) => void;
     onAddCategoryToBar: (moduleId: string) => void;
     onToggleCustomize: () => void;
     onStartDragItem?: (itemId: string, ev: PointerEvent) => void;
     onOpenChange: (open: boolean) => void;
     lifetime: Lifetime;
   }): LibraryController;
   ```
2. Costruire `<aside class="fb7-library" role="complementary" hidden>` con tutte le 7 sezioni di `PLAN-ui/src/fub-barre.js:293-324, 3392-3608`:
   - **Intestazione**: titolo «Libreria», contatore `[data-fb7-count]` (`filtrati / totali`), pulsante `[data-fb7-expand-all]` («Espandi tutto» / «Comprimi tutto») e chiudi `×` (`[data-fb7-close]`).
   - **Ricerca `.fb7-lib-search`**: campo `[data-fb7-q]` con pulsante pulisci `[data-fb7-clear]`, focus automatico su `open(true)` e tastiera completa: `ArrowDown`/`ArrowUp` muovono l'indice attivo `.fb7-item[data-kb="true"]` con `scrollIntoView({ block: "nearest" })`, `Enter` esegue (o aggiunge se in modifica), `Escape` pulisce prima la query e al secondo colpo chiude la Libreria restituendo il fuoco a `.svb-lib-btn`.
   - **Segmentato `.fb7-mode-seg`**: 3 pulsanti (`Categorie`, `Tutte`, `Altre` con badge numerico delle voci non esposte sulla barra) + pillola scorrevole `.fb7-mode-pill` posizionata via `style.setProperty("width", ...)` / `style.setProperty("transform", ...)`.
   - **Filtri `.fb7-filters`**: 4 chip (`Tutti`, `Sulla barra`, `In Libreria`, `Preferiti`).
   - **Recenti `.fb7-recents`**: fino a 5 chip `.fb7-rec-chip` (FIFO da `recordRecent`, nascosta quando vuota).
   - **Corpo `.fb7-lib-body`**:
     - in vista `Categorie`: fisarmoniche `.fb7-cat[data-open="true|false"]` (sfondo bianco `--bg-elev` quando aperta) con anteprima fino a 7 icone + `+N` quando chiusa, pulsante «Aggiungi riquadro» in modifica e righe `.fb7-item`;
     - ogni riga `.fb7-item` ha: clic esecuzione, stella `[data-fb7-star]` (`aria-pressed`), occhio `[data-fb7-locate]` («Mostra sulla barra»: apre la scheda, apre eventuale mazzo/stack e lancia `triggerLocateHalo` di `T2`), `+` `[data-fb7-add-item]` (aggiunge alla scheda attiva), nota `.fb7-edit-note` in modifica, e aggancio `pointerdown` verso `onStartDragItem`.
   - **Piede fisso `.fb7-lib-foot`**: CTA `[data-fb7-toggle-edit]` («Personalizza la barra» / «Esci da Modifica barra»).
3. Gestione soglia `780 px` (`syncGeometry`):
   - Applica `hostEl.dataset.fbLib = String(open)`, `hostEl.dataset.fbLibNarrow = String(bounds.narrowLib)` e `hostEl.style.setProperty("--fb7-lib-top", `${libTop}px`)`.
   - Sotto `< 780 px` (`narrowLib === true`), la Libreria fluttua in overlay chiudendosi anche su clic esterno (`pointerdown` fuori da `.fb7-library` e `.svb-lib-btn`) o `Escape`; sopra `>= 780 px`, resta ancorata a destra (`316 px`, riserva `328 px` sul corpo editor) senza chiudersi al clic sul documento.
   - Chiusura animata via `exitInterruptible` (`closeLibrary` 140 ms di `T2`), interrompibile se riaperta al volo.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 293–324, 692–699, 3354–3608; `PLAN-ui/src/svg-barra.css` righe 3974–4734.
Casi limite: ricerca con 0 corrispondenze (mostra stato vuoto con pulsante «Azzera filtri» che azzera query e filtri); restringimento finestra da `1024 px` a `740 px` mentre la Libreria è aperta con testo nella ricerca (passa live a overlay preservando query, scroll e categorie aperte, e torna docked a `1024 px`); voce solo in Libreria su cui si clicca «Mostra sulla barra» (avviso discreto via `ui/notify`, nessuna eccezione); `close()` durante animazione di apertura o riapertura durante chiusura 140 ms.
Fatto quando: `npx vitest run src/kit/floating-bar/library.test.ts` prova ricerca, tastiera (`ArrowDown`/`ArrowUp`/`Enter`/`Escape` a 2 colpi), segmenti `Categorie`/`Tutte`/`Altre` con badge, 4 filtri, recenti (cap 5), `onLocateItem`, transizione `780 px` docked <-> overlay e `lifetime.close()`; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T10 · Personalizzazione protetta, banner `0fr -> 1fr`, 4 drag & drop e modale `.svb-cust` (`customize.ts`)

Perché: offre piena personalizzazione (schede, riquadri, voci, preferiti) proteggendo chi è alle prime armi dietro `[data-fb-customizing="true"]`, con banner animato, Annulla a 30 passi, `spring-hold` a 380 ms, vassoi esterni di rilascio e modale `.svb-cust` accessibile.
Tocca: `apps/client/src/kit/floating-bar/customize.ts` (nuovo), `apps/client/src/kit/floating-bar/customize.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T6, T7
Ondata: 4
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/customize.ts` (<= 780 righe) esportando:
   ```ts
   export interface CustomizeController {
     readonly bannerEl: HTMLElement;
     isCustomizing(): boolean;
     setCustomizing(on: boolean): void;
     pushUndo(label: string): void;
     popUndo(): void;
     openModal(anchor: HTMLElement | null, mode?: "fav" | "tabs", tabId?: string | null): void;
     closeModal(): void;
     startExternalItemDrag(itemId: string, ev: PointerEvent): void;
     getGripExtraItems(): readonly GripExtraMenuItem[];
     handleGripAction(actionId: string, anchor: HTMLElement): void;
     destroy(): void;
   }

   export const SPRING_HOLD_MS = 380;
   ```
2. **Banner `.fb7-edit-banner`**:
   - Attivato da `setCustomizing(true)`: imposta `hostEl.dataset.fbCustomizing = "true"` (animazione `grid-template-rows: 0fr -> 1fr` definita in `structure/floating-bar.css`), aggiorna il contatore `.fb7-undo-cnt`, offre `Annulla` (`popUndo`), `Ripristina` (salva prima uno snapshot su `undo` così anche un ripristino accidentale si annulla in un clic!) e `Fine` (`setCustomizing(false)`).
3. **I 4 percorsi di drag & drop — bloccati quando `customizing === false`**:
   - **Drag riquadri `.fbx`** dalla presa `.fbx-h` (`startBoxDrag`, `fub-barre.js:2601-2950`): spostamento con inclinazione fluida `rAF`, FLIP orizzontale (`T2`) dei fratelli, rilascio in posizione nuova, su un'altra scheda `.svb-head` o su `.svb-add-tab` (crea nuova scheda).
   - **Drag singole voci** (`maybeStartItemDrag`, `fub-barre.js:3042-3185`): riordino interno al riquadro, spostamento fra riquadri, apertura a molla dopo **`SPRING_HOLD_MS` (380 ms)** tenendo fermo sopra una scheda `.svb-head` chiusa (aggiunge `.spring-hold`) o un riquadro piegato `.v64-folder`, rilascio sui vassoi temporanei `.svb-fav-tray` (compare quando il dock è nascosto) o `.svb-more-tray`, e trascinamento diretto dalla Libreria (`startExternalItemDrag`) o riordino/rimozione nel dock `.pdk`.
   - **Drag schede `.svb-head`** (`startTabDrag`, `fub-barre.js:3187-3350`): riordino orizzontale delle linguette (escluse le schede contestuali `ctx: true`).
   - Ogni drag supporta annullamento immediato su `Escape` o `pointercancel` senza mutare lo store, e pulisce tutti i listener puntatore/timer `spring-hold` su `lifetime.close()`.
4. **Modale `.svb-cust`** (`openCust`, `fub-barre.js:3611-3689`): costruita con focus-trap, `role="dialog"`, `aria-modal="true"`, chiusura su `Escape`/backdrop con ritorno del fuoco all'ancora; consente di gestire preferiti, linguette (aggiungi/rinomina/rimuovi con guardia almeno 1 scheda), viste/misure dei riquadri e reset del profilo.
5. **Azioni extra del menu presa** (`getGripExtraItems`, `handleGripAction` da `fub-barre.js:161-181`): «Solo icone» / «Con nomi» (`ribLabels`), «Personalizza barra e preferiti…», «Nascondi barra» / «Mostra barra».
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 161–181, 669–691, 734–757, 2601–3350, 3611–3689; `PLAN-ui/src/svg-barra.css` righe 965–1393, 2500–2549.
Casi limite: tentativo di drag di un riquadro, una voce o una scheda con `customizing === false` (bloccato al 100%, nessuna mutazione né fantasma); `Escape` a metà drag (stato intatto, `.spring-hold` e vassoi `.svb-fav-tray`/`.svb-more-tray` rimossi); `Ripristina` seguito da `Annulla` (recupera la barra personalizzata precedente); rimozione di una scheda che era `openTab` (sposta `openTab` alla prima scheda rimasta); smontaggio del riquadro durante un drag attivo (nessun listener globale rimasto su `window`).
Fatto quando: `npx vitest run src/kit/floating-bar/customize.test.ts` prova protezione principianti (`customizing=false`), banner + contatore undo 30 passi, `Ripristina -> Annulla`, tutti e 4 i percorsi drag, `spring-hold` 380 ms con fake timers, annullamento su `Escape`, modale `.svb-cust` e menu presa; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T11 · Vocabolario i18n completo IT/EN per tutti e 6 gli adattatori (`catalog-*-barra.ts`)

Perché: aggiunge in un unico task dedicato tutte le chiavi IT/EN dei moduli, schede, comandi, tooltip e categorie di ricerca per `svg`, `docx`, `xlsx`, `pdf`, `exv` e `canvas`, così le Ondate 6 e 7 costruiscono 3 adattatori in parallelo senza mai confliggere sui file di catalogo.
Tocca: `apps/client/src/i18n/catalog-it-barra.ts`, `apps/client/src/i18n/catalog-en-barra.ts`, `apps/client/src/i18n/strings.test.ts`
Non toccare: `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`, `apps/client/src/kit/**`, `apps/client/src/editors/**`
Dipende da: T1
Ondata: 4
Cosa fare:
1. Censire da `PLAN-ui/src/fub-barre.js:4342-4926` e dai 6 file adattatore del prototipo (`svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `obs-exv.js`, `obs-canvas.js`) ogni titolo di scheda, titolo/titolo breve di modulo, etichetta breve/estesa di voce, motivo di disabilitazione e categoria di personalizzazione.
2. Aggiungere in `catalog-it-barra.ts` e `catalog-en-barra.ts` con prefissi rigidi e disgiunti:
   - `barra.svg.*`: 4 schede Completo + 2 Semplice, 14 moduli Completo (`select`, `draw`, `path-pts`, `select-act`, `shapes`, `shapes-ext`, `cut`, `xform`, `arrange`, `deform`, `type`, `type-v`, `view`, `aids`) + 5 Semplice (`s-select`, `s-shapes`, `s-draw`, `s-type`, `s-act`) e relative etichette brevi (`SVG_SHORT`).
   - `barra.docx.*`: 3 schede (`Scrittura`, `Inserisci e pagina`, `Disegna e revisione`), 11 moduli (`carattere`, `testo`, `paragrafo`, `cronologia`, `inserisci`, `blocchi`, `pagina`, `inchiostro`, `penne`, `revisioni`, `segni`) + contestuali (`Tabella`, `Oggetto`) e nomi brevi `FB_OFFICE_SHORT`.
   - `barra.xlsx.*`: 3 schede (`Home`, `Formule e dati`, `Inserisci e foglio`), 10 moduli (`carattere`, `numero`, `allinea`, `foglio`, `calcoli`, `dati`, `funzioni`, `inserisci`, `vista`, `commenti`) + contestuale `Tabella`.
   - `barra.pdf.*`: 2 schede (`Scrivi e annota`, `Forme e pagina`), 6 moduli (`ink`, `pens`, `notes`, `shapes`, `nav`, `doc`), stili e motivi sola lettura/certificato.
   - `barra.exv.*`: 2 schede (`Disegna`, `Scegli e vista`), 5 moduli (`shapes`, `lines`, `draw`, `nav`, `actions`), lucchetto `Q` («Lo strumento resta» / «Tieni lo strumento») e stile Excalidraw.
   - `barra.canvas.*`: scheda `Lavagna`, 3 moduli (`nav`, `add`, `vista`) e azioni schede/inchiostro.
3. Riusare le chiavi già esistenti in `catalog.ts` / `catalog-it-pdf.ts` / `catalog-it-astuccio.ts` quando il testo è identico (senza introdurre sinonimi vietati da `gergo.ts`/`lexicon.ts`). Verificare che entrambi i file restino ben sotto 1500 righe.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4342–4926; `PLAN-ui/src/svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `obs-exv.js`, `obs-canvas.js`.
Casi limite: parametri `{n}` / `{tool}` presenti in IT devono esistere identici in EN (`strings.test.ts`); termini inglesi o gergo vietato nel catalogo italiano (`gergo.test.ts` e `fubdraw.test.ts`); controllo che la dimensione del bundle `shell-strings` resti sotto soglia.
Fatto quando: `npx vitest run src/i18n/strings.test.ts src/i18n/gergo.test.ts src/i18n/fubdraw.test.ts src/i18n/lexicon-settings.test.ts` tutti verdi; `catalog-it-barra.ts` e `catalog-en-barra.ts` ciascuno <= 1200 righe; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): vocabolario IT/EN dei 6 adattatori (1584dacd4, #567).

---

## T12 · Contratto tipizzato superficie Excalidraw (`exv-host.ts`)

Perché: definisce il contratto pulito tra l'adattatore `exv` (`T18`) e qualunque implementazione della tela Excalidraw (memoria per banco/test oggi, formato `.excalidraw.md` su disco nel piano futuro), incluse le metriche geometriche anti-sovrapposizione `exvRoom`.
Tocca: `apps/client/src/editors/spatial/exv-host.ts` (nuovo), `apps/client/src/editors/spatial/exv-host.test.ts` (nuovo)
Non toccare: `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/modes.ts`, `apps/client/src/editors/spatial/import/**`
Dipende da: T1, T3
Ondata: 4
Cosa fare:
1. Creare `apps/client/src/editors/spatial/exv-host.ts` (<= 420 righe) esportando i tipi, le costanti fedeli a `PLAN-ui/src/obs-exv.js:8-30` e la geometria `exvRoom` (`obs-exv.js:146-170`):
   ```ts
   export type ExvToolId =
     | "select" | "hand" | "rectangle" | "diamond" | "ellipse"
     | "arrow" | "line" | "freedraw" | "text" | "eraser";

   export type ExvFillStyle = "hachure" | "cross-hatch" | "solid";
   export type ExvStrokeStyle = "solid" | "dashed" | "dotted";

   export interface ExvStyleState {
     stroke: string;
     bg: string;
     fill: ExvFillStyle;
     strokeWidth: 1 | 2 | 4;
     strokeStyle: ExvStrokeStyle;
     roughness: 0 | 1 | 2;
     opacity: number; // 0..100
     fontSize: 16 | 20 | 28 | 36;
     fontFamily: 1 | 2 | 3;
     align: "left" | "center" | "right";
     round: boolean;
     startArrowhead: string | null;
     endArrowhead: string | null;
   }

   export interface ExvSurfaceHost {
     readonly isCard: boolean;
     mode(): "draw" | "read" | "source";
     tool(): ExvToolId;
     setTool(tool: ExvToolId): void;
     toolLocked(): boolean;
     setToolLocked(locked: boolean): void;
     style(): ExvStyleState;
     selectionCount(): number;
     selectionStyle(): ExvStyleState | null;
     updateStyle(patch: Partial<ExvStyleState>): void;
     canUndo(): boolean;
     canRedo(): boolean;
     undo(): void;
     redo(): void;
     zoom(): number;
     setZoom(value: number | "fit"): void;
     splitOpen(): boolean;
     toggleSplit(): void;
     isEditingText(): boolean;
     applyRoomInsets(insets: FloatingBarInsets): void;
     subscribe(listener: () => void): () => void;
   }

   export const EXV_METRICS = { MIN: 0.1, MAX: 30, PAD: 28, DOCK: 64 } as const;
   export const EXV_KEY_SHORTCUTS: Readonly<Record<string, ExvToolId | "lock" | "fit">> = {
     v: "select", "1": "select", h: "hand", "2": "rectangle", r: "rectangle",
     "3": "diamond", d: "diamond", "4": "ellipse", o: "ellipse",
     "5": "arrow", a: "arrow", "6": "line", l: "line",
     "7": "freedraw", p: "freedraw", "8": "text", t: "text",
     "0": "eraser", e: "eraser", q: "lock",
   };
   ```
2. Implementare `computeExvRoomBounds(containerRect, freeBounds, dockSide, splitWidth, isCard)` sopra `collision.ts` (`T3`): restituisce il rettangolo libero della tela escludendo `.exv-src` (quando `!isCard && splitWidth > 0`), i 3 lati del dock (`EXV_METRICS.DOCK = 64`), la barra pinned (`topClearance`), la Libreria docked (`328 px`) e la nota `.svv-msg`.
3. Implementare `createMemoryExvHost(initial?: Partial<{ tool: ExvToolId; style: Partial<ExvStyleState>; isCard: boolean; mode: "draw" | "read" | "source" }>): ExvSurfaceHost` con stack undo/redo funzionante, limiti zoom clampati a `[0.1, 30]` e notifiche ai sottoscrittori.
Dal prototipo: `PLAN-ui/src/obs-exv.js` righe 8–30 (`EXV`, `EXV_TOOLS`, `EXV_KEYS`, `EXV_STROKE`, `EXV_BG`), 146–170 (`exvRoom`).
Casi limite: tasti scorciatoia quando `isEditingText() === true` (non devono cambiare strumento); `isCard === true` (`toggleSplit()` no-op, nessuna riserva `.exv-src`); zoom richiesto sotto `0.1` o sopra `30` o `NaN` (clamp pulito); `stroke`/`bg` personalizzato fuori tavolozza preservato tal quale; zero stringhe `var(--ruolo)` nel modulo (`check-inline-theme.mjs`).
Fatto quando: `npx vitest run src/editors/spatial/exv-host.test.ts` verifica `EXV_KEY_SHORTCUTS`, clamp zoom `[0.1, 30]`, undo/redo, mutazioni stile e `computeExvRoomBounds` su split aperto/chiuso, scheda compatta e tutti e 3 i lati dock; `node .github/scripts/check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): motore `kit/floating-bar/` (68faef8f0, #567).

---

## T13 · Assemblatore `mountFloatingBar`, API di banco `window.__fub.barre` e conformità motore + Libreria bianca (`mount.ts`, `index.ts`)

Perché: cuce in un unico componente montabile tutti i pezzi del motore (`T1`–`T10`), espone l'API di ispezione `window.__fub.barre` in `DEV`/banco, monta la pagina kit dedicata e **sblocca subito tutta la conformità visiva e delle animazioni del motore e della Libreria bianca** (5 file `pezzi-*.mjs` + `animazioni.mjs`) prima ancora di avviare gli adattatori dei 6 editor.
Tocca: `apps/client/src/kit/floating-bar/mount.ts` (nuovo), `apps/client/src/kit/floating-bar/index.ts` (nuovo), `apps/client/src/kit/floating-bar/mount.test.ts` (nuovo), `apps/client/bench/kit-barra.ts` (nuovo), `apps/client/bench/kit.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-barra.mjs` (togliere `attende`), `apps/client/bench/conformita/cornice-barra/pezzi-riquadri.mjs` (togliere `attende`), `apps/client/bench/conformita/cornice-barra/pezzi-dock.mjs` (togliere `attende`), `apps/client/bench/conformita/cornice-barra/pezzi-libreria.mjs` (togliere `attende`), `apps/client/bench/conformita/cornice-barra/pezzi-modifica.mjs` (togliere `attende`), `apps/client/bench/conformita/cornice-barra/animazioni.mjs` (togliere `attende`), `apps/client/bench/conformita/eccezioni-cornice-barra.json` (solo se serve, col motivo)
Non toccare: `apps/client/src/theme/**`, `apps/client/src/i18n/**`, `apps/client/src/editors/**`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-*.mjs`
Dipende da: T4, T5, T6, T7, T8, T9, T10
Ondata: 5
Cosa fare:
1. Creare `apps/client/src/kit/floating-bar/mount.ts` (<= 750 righe) esportando:
   ```ts
   export interface MountFloatingBarDeps {
     readonly hub?: FloatingBarStoreHub;
     readonly onLanguage?: (cb: () => void) => () => void;
     readonly lifetime?: Lifetime;
   }

   export function mountFloatingBar(
     adapter: FloatingBarAdapter,
     deps?: MountFloatingBarDeps,
   ): FloatingBarController;
   ```
   - Costruisce nella barra ospite (`adapter.bar`) i segnaposti esatti del prototipo (`fub-barre.js:188-356`): imposta `bar.dataset.v61 = "on"`, `bar.dataset.fb = "on"`, monta `.svb-cats[role=tablist]` con `.svb-head` + `.svb-thumb` (scivolamento elastico `snap` via `moto/` o `createGlider` di `cornice-finestra` T4 se già in `main`) + `.svb-add-tab`, `.svb-util` (con `.svb-util-swatch`), `.svb-lib-btn` («Libreria»), banner `.fb7-edit-banner` (da `T10`), ripiano `.svb-rib.svb-v64` (dopo `adapter.ribAfter`) con `.svb-more-pill`, dock `.pdk.fb-dock` + `.fb7-fav-style` (da `T7`), e `aside.fb7-library` (da `T9`).
   - Implementa `openRib(tabId, anchor, animate)`, `closeRib(immediate)` (con `exitInterruptible` `closeRib` 115 ms), `setPinned(on)`, `setRibLabels(on)`, `setFavOn(on)`, `setFavLabels(on)`, `sync()`, `relayout()`, `resetAll()` e `destroy()`.
   - Collega `ResizeObserver` (coalescing via `requestAnimationFrame`) su `adapter.el`, `adapter.stage` e su `adapter.extraExclusions?.()` ricalcolando `computeLibraryTop` + `computeFreeBounds` + `layoutRibbon` + notificando `adapter.onLayoutChange?.(bounds.insets)`.
   - Tastiera: `Ctrl+F1` alterna `pinned`, frecce `ArrowLeft`/`ArrowRight` su `.svb-cats`, `Escape` a strati (prima popover → poi ricerca Libreria → poi ripiano unpinned → poi uscita modifica).
   - Aggiorna le etichette dal vivo su cambio lingua (`onLanguage` di `i18n/strings.ts`) senza chiudere schede o Libreria.
2. In `apps/client/src/kit/floating-bar/index.ts` (<= 80 righe): riesportare l'API pubblica pulita e registrare in `import.meta.env.DEV` (o ambiente banco) l'oggetto di ispezione `window.__fub.barre` con la stessa forma di `fbApi()` (`fub-barre.js:4928-4991`: `get`, `reset`, `pinned`, `favOn`, `favLabels`, `ribLabels`, `setLibraryOpen`, `setCustomizing`, `openTab`, `openCust`, `setBoxWidth`, `setBoxSize`, `setBoxView`, `addBox`, `bringBox`, `moveBox`, `state`).
3. Creare `apps/client/bench/kit-barra.ts` (registrato in `bench/kit.ts` su `?barra=1`) che monta un adattatore dimostrativo completo in tutti gli stati (`barra-base`, `barra-riquadri`, `barra-dock`, `barra-libreria`, `barra-modifica`), togliere `attende` dai 5 file `pezzi-{barra,riquadri,dock,libreria,modifica}.mjs` e da `cornice-barra/animazioni.mjs`, e verificare subito che `bench:conformita` e `bench:animazioni` passino al 100% in chiaro (`1280` e `760`) e scuro (`1280` e `760`), confermando in particolare la **Libreria bianca (`#fcfefd` / `#ffffff`) in tema chiaro**!
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 188–375, 2221–2521, 4928–4991 (`fubBarraMount`, `openRib`, `closeRib`, `fbApi`).
Casi limite: smontaggio (`destroy()`) mentre `rAF` o `exitInterruptible` sono in volo (nessun errore su nodo disconnesso, zero listener residui); due istanze montate contemporaneamente in split (`svg-full` + `docx`: nessuna contaminazione tra preferiti o popover); cambio `active()` da `true` a `false` (es. ingresso in modalità Lettura/Sorgente: nasconde ripiano, banner e Libreria puliti senza perdere lo stato salvato).
Fatto quando: `npx vitest run src/kit/floating-bar/mount.test.ts` prova montaggio, `pinned`/`unpinned`, `.svb-thumb`, split multipli, cambio lingua live, `window.__fub.barre` e teardown completo; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` e `npm run bench:animazioni -- --prototipo=cornice-barra` sono verdi su tutti e 5 i file sbloccati (restano in `attende` solo `pezzi-editor-*.mjs` di `T14`–`T19`); `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra && npm run bench:animazioni -- --prototipo=cornice-barra` (in coda) e `scripts/check.sh --rapido`
Stato: [~] avviato (inventario del 2026-12-15, sul codice di `main`): `mount.ts`, `index.ts` e `__fub.barre` in `main` (4f7614393); mancano la pagina `bench/kit-barra.ts` e la conformità del motore e della Libreria.

---

## T14 · Adattatore `svg` (Disegno Completo e Semplice) con `favKey: "svg"` e zero compenetrazioni

Perché: collega entrambi gli spazi di FubDraw (`svg-full` con 14 moduli su 4 linguette e `svg-simple` con 5 moduli su 2 linguette, condividendo dock e preferiti via `favKey: "svg"`) sostituendo il vassoio piatto superiore (accordo `piano/cornice-disegno` `T6`) e coordinando banda inferiore (`36 px`), opzioni strumento, barra selezione `.draw-arrange`, ispettore e split sorgente.
Tocca: `apps/client/src/editors/spatial/floating-bar-svg.ts` (nuovo), `apps/client/src/editors/spatial/floating-bar-svg.test.ts` (nuovo), `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/tools/editor.ts`, `apps/client/src/editors/spatial/tools/editor/toolbar.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/rail.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/workspace.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/pen-options.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-svg.mjs` (togliere `attende`)
Non toccare: `apps/client/src/editors/spatial/modes.ts`, `apps/client/src/editors/spatial/exv-host.ts`, `apps/client/src/editors/documenti/**`, `apps/client/src/editors/grid/**`
Dipende da: T11, T13 (e coordina con `piano/cornice-disegno` T6/T8/T9/T11 quando integrati)
Ondata: 6
Cosa fare:
1. Creare `apps/client/src/editors/spatial/floating-bar-svg.ts` (<= 650 righe) esportando:
   ```ts
   export interface SvgFloatingBarHost {
     readonly el: HTMLElement;
     readonly bar: HTMLElement;
     readonly dock: HTMLElement;
     readonly stage: HTMLElement;
     readonly isFull: () => boolean;
     readonly isActive: () => boolean;
     readonly isReadOnly: () => boolean;
     readonly resolveToolOrCommand: (id: string) => { on: boolean; disabled: boolean; reason?: string; run: (anchor: HTMLElement) => void } | null;
     readonly stylePreview: () => { fill: string; stroke: string; hasFill: boolean; hasStroke: boolean; openPicker: (anchor: HTMLElement) => void };
     readonly exclusions: () => readonly HTMLElement[];
     readonly onInsetsChange: (insets: FloatingBarInsets) => void;
   }

   export function mountSvgFloatingBar(host: SvgFloatingBarHost, lifetime: Lifetime): FloatingBarController;
   ```
   - Implementare i 14 moduli esatti di `svgModulesFull` (`select`, `draw`, `path-pts`, `select-act`, `shapes`, `shapes-ext`, `cut`, `xform`, `arrange`, `deform`, `type`, `type-v`, `view`, `aids`, `fub-barre.js:4345-4360`) e i 5 moduli di `svgModulesSimple` (`s-select`, `s-shapes`, `s-draw`, `s-type`, `s-act`, `fub-barre.js:4362-4368`), le mappe bidirezionali `SVB_FULL_TO_SIMPLE` / `SVB_SIMPLE_TO_FULL` (`svg-barra.js:36-47`) con `normId`, e i 9 preferiti predefiniti `SVB_DEFAULTS` (`act:undo`, `act:redo`, `sep`, `tool:selection`, `tool:pen`, `tool:rectangle`, `tool:eraser`, `tool:type`, `sep`, `tog:grid`).
   - Impostare `key: host.isFull() ? "svg-full" : "svg-simple"`, **`favKey: "svg"`**, `bottomClearancePx: 36` (riserva per la banda inferiore Semplice/Completo + stato di `cornice-disegno` T8).
   - Pastiglia stile `.fb7-fav-style` con doppio swatch riempimento/tratto (`vars: { "--c": stroke, "--b": fill }`, mai `var(--ruolo` nel TS!).
2. Integrare `surface.ts`, `tools/editor.ts`, `tools/editor/toolbar.ts`, `chrome/rail.ts`, `chrome/workspace.ts`, `chrome/pen-options.ts`:
   - In modalità disegno desktop (`!context.compact && folio === undefined`), sostituire/avvolgere il vassoio piatto superiore con `mountSvgFloatingBar`, mantenendo intatti il foglio compatto dentro nota (`context.compact`) e il foglio annotazioni PDF (`folio !== undefined`).
   - In `onInsetsChange(insets)`: posizionare dinamicamente la barra selezione `.draw-arrange` e la fila opzioni (`pen-options.ts` / `ch/fila-opzioni.ts` dopo `cornice-disegno` T11) sotto `insets.top` e dentro `[insets.left, right - insets.right]` così non toccano mai il ripiano pinned, il dock sui 3 lati né la Libreria docked (`328 px`).
   - Escludere in `exclusions()` il pannello ispettore, lo split sorgente `.svs` e le miniature quando visibili.
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-svg.mjs` e verificare subito `bench:conformita` su `editor-svg`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4342–4476 (`fbAttachSvg`); `PLAN-ui/src/svg-barra.js` righe 6–238; `PLAN-ui/src/svg-barra.css` righe 2803–2839, 3992–4000.
Casi limite: cambio dal vivo `Completo <-> Semplice` (i preferiti su `favKey: "svg"`, lo stato della Libreria e il lato dock restano intatti e gli strumenti si traducono tramite `SVB_FULL_TO_SIMPLE`/`SVB_SIMPLE_TO_FULL`); SVG in sola lettura o motore in errore (`data-err`: comandi di modifica disabilitati con motivo, zoom e lettura usabili); split sorgente `.svs` aperto con Libreria aperta a 900 px; scheda SVG dentro nota Markdown (`context.compact`: nessuna barra fluttuante invasiva).
Fatto quando: `npx vitest run src/editors/spatial/floating-bar-svg.test.ts src/drawing.e2e.test.ts` prova Completo/Semplice, `favKey: "svg"`, mappatura `SVB_FULL_TO_SIMPLE`, `.draw-arrange`/opzioni dentro gli inset e `context.compact`; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-svg`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): montato da `editors/spatial/tools/editor/chrome/barra-fluttuante.ts`, confrontato dalle mappe `disegno-cornice-*`.

---

## T15 · Adattatore `docx`/`odt` (Documenti Word) sopra `editors/documenti/` + `kit/office-bar/`

Perché: avvolge la barra dei documenti di videoscrittura `.docx`/`.odt`/`.rtf` (`piano/cornice-office` T9/T27/T30) con la barra fluttuante stondata `v71`, i mazzi `6+1`, la Libreria bianca e il dock preferiti con pastiglia stile inchiostro/testo, proteggendo `.dx-bands`, `.dx-scroll`, commenti a margine e modalità Lettura/sola lettura senza mai toccare i motori WordCraft.
Tocca: `apps/client/src/editors/documenti/floating-bar-docx.ts` (nuovo), `apps/client/src/editors/documenti/floating-bar-docx.test.ts` (nuovo), `apps/client/src/editors/documenti/bar/index.ts`, `apps/client/src/editors/documenti/ink/index.ts`, `apps/client/src/editors/documenti/surface.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-docx.mjs` (togliere `attende`)
Non toccare: `apps/client/src/kit/office-bar/bar.ts` (si avvolge dall'esterno come `fbAttachOffice` in `fub-barre.js:4695-4712`), `apps/client/src/editors/spatial/**`, `apps/client/src/editors/grid/**`, `crates/fub-format-rich/**`
Dipende da: T11, T13; `piano/cornice-office` T9, T27, T30 (che introducono `kit/office-bar/`, `editors/documenti/bar/`, `editors/documenti/ink/` e `editors/documenti/surface.ts`)
Ondata: 6
Cosa fare:
1. Creare `apps/client/src/editors/documenti/floating-bar-docx.ts` (<= 550 righe) esportando:
   ```ts
   export interface DocxFloatingBarHost {
     readonly el: HTMLElement;
     readonly body: HTMLElement;
     readonly scroll: HTMLElement;
     readonly barObj: OfficeBarController;      // da kit/office-bar/bar.ts
     readonly spec: OfficeBarSpec;              // da editors/documenti/bar/spec.ts
     readonly isBroken: () => boolean;
     readonly isReadOnly: () => boolean;
     readonly mode: () => "pagina" | "scrittura" | "lettura";
     readonly inkHost: DocxInkBridge | null;    // ponte verso editors/documenti/ink/ + kit/pen-case/
     readonly bandsEl: () => HTMLElement | null;
     readonly onLayoutRelayout: (insets: FloatingBarInsets) => void;
     readonly onAfterCommand: () => void;
   }

   export function mountDocxFloatingBar(host: DocxFloatingBarHost, lifetime: Lifetime): FloatingBarController;
   ```
   - Porting esatto di `fbAttachOffice('docx', ...)` (`PLAN-ui/src/fub-barre.js:4494-4714`):
     - crea il dock `.pdk.fb-dock` nel corpo del documento (`fbMakeOfficeDock`), nasconde il vecchio dock duplicato dell'inchiostro (`inkHost.setUnifiedDock(true)`);
     - 3 schede predefinite e 11 riquadri (`fub-barre.js:4640-4644`):
       - `home` («Scrittura»): `carattere` (`tiles`), `testo` (`rows`), `paragrafo` (`rows`), `cronologia` (`rows`);
       - `insert` («Inserisci e pagina»): `inserisci` (`tiles`), `blocchi` (`rows`), `pagina` (`rows`);
       - `draw` («Disegna e revisione»): `inchiostro` (`tiles`), `penne` (`rows`), `revisioni` (`rows`), `segni` (`rows`);
     - sezioni contestuali `ctxTabs`: `ctx-table` (Tabella) e `ctx-obj` (Oggetto) lette da `spec.sections.filter(s => s.ctx && s.when?.())`;
     - 12 preferiti di serie (`undo`, `redo`, `sep`, `b`, `i`, `u`, `ink`, `hl`, `sep`, `ul`, `link`, `cm`), `keepFocus: true` (così cliccare grassetto o colore non ruba la selezione del documento!);
     - voci `dxk:*` e `dxk:pk:*` mappate ai nomi penna reali dell'app (`ballpoint`, `fountain`, `brush`, `marker`, `pencil`, `calligraphy`, `highlighter`) di `editors/documenti/ink/` e `kit/pen-case/`.
   - Avvolgimento pulito di `barObj.sync`, `barObj.say` e `barObj.setSection` (`fub-barre.js:4695-4709`), mappando `layout -> insert` e `review -> draw` e spegnendo la barra (`active: () => !isBroken() && !barObj.el.hasAttribute("data-quiet")`) quando il documento è rotto o in modalità `lettura`.
2. Regole anti-sovrapposizione DOCX:
   - Passa `bandsEl()` (`.dx-bands`: Trova e sostituisci / banner revisione / sola lettura) a `extraExclusions()` e a `computeLibraryTop` così `--fb7-lib-top` scende sempre sotto la banda visibile.
   - `onInsetsChange` aggiorna su `.dx-scroll` il `padding-top` di sicurezza (`102 px` pinned con etichette, `84 px` pinned solo icone, `16 px` unpinned) via `style.setProperty(...)`, mantiene la riserva destra `328 px` con Libreria docked (`>= 780 px`) e tiene i commenti a margine e i popover di `kit/office-bar/popover.ts` dentro `FreeStageBounds`.
   - In modalità `context.compact` (scheda dentro nota/lavagna) non monta la barra fluttuante completa.
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-docx.mjs` e verificare `bench:conformita` su `editor-docx`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4316–4340, 4478–4714 (`fbMakeOfficeDock`, `FB_OFFICE_SHORT`, `fbAttachOffice` ramo `docx`); `PLAN-ui/src/docx-bar.js` righe 1–241; `PLAN-ui/src/svg-barra.css` righe 1457–1560, 2803–2839.
Casi limite: documento danneggiato (`data-broken`) o modalità `lettura` (`data-quiet`: barra, ripiano e Libreria nascosti puliti, zero fantasmi); `.rtf` in sola lettura (voci di modifica spente col motivo, Trova/Zoom/Commenti attivi); cursore che entra ed esce da una tabella o oggetto (`ctx-table`/`ctx-obj` compaiono e spariscono senza saltare la pagina né riordinare i preferiti); `Trova e sostituisci` (`.of-find` / `.dx-bands`) aperto con Libreria docked (`--fb7-lib-top` scende esattamente sotto la barra Trova); `keepFocus: true` (nessuna perdita di selezione durante il clic sul grassetto o colore).
Fatto quando: `npx vitest run src/editors/documenti/floating-bar-docx.test.ts` prova i 11 moduli, `ctx-table`/`ctx-obj`, `dxk:*` con i nomi penna reali, `keepFocus`, `.dx-bands`/`.dx-scroll` e sola lettura/Lettura; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-docx`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [~] avviato (inventario del 2026-12-15, sul codice di `main`): `editors/documenti/floating-bar-docx.ts` con i test, ma nessun codice di produzione lo monta (l'editor Word nuovo non è ancora acceso; il suo vassoio è `kit/office-bar/`, piano `cornice-office`).

---

## T16 · Adattatore `xlsx`/`ods` (Fogli di calcolo) sopra `editors/grid/vassoio/` con flusso `.xl-fx` e `38 px` `.xl-tabs`

Perché: avvolge il vassoio del foglio di calcolo (`piano/cornice-office` T36/T40/T43) con la barra fluttuante `v71` e la Libreria bianca, garantendo la regola critica XLSX (ripiano pinned in flusso **sopra** la barra della formula `.xl-fx`, ripiano unpinned flottante **sotto** `.xl-fx`, riserva inferiore `38 px` per `.xl-tabs` e statistiche) senza toccare il motore `GridEngine` né `kit/ribbon/ribbon.ts`.
Tocca: `apps/client/src/editors/grid/floating-bar-xlsx.ts` (nuovo), `apps/client/src/editors/grid/floating-bar-xlsx.test.ts` (nuovo), `apps/client/src/editors/grid/vassoio/vassoio.ts`, `apps/client/src/editors/grid/vassoio/sezioni.ts`, `apps/client/src/editors/grid/piede.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-xlsx.mjs` (togliere `attende`)
Non toccare: `apps/client/src/kit/ribbon/ribbon.ts` (tetto 1898), `apps/client/src/editors/grid/engine.ts`, `apps/client/src/editors/spatial/**`, `apps/client/src/editors/documenti/**`, `crates/fub-format-xlsx/**`
Dipende da: T11, T13; `piano/cornice-office` T36, T40, T43 (che introducono `editors/grid/vassoio/`, `editors/grid/comandi/` e `editors/grid/piede.ts`)
Ondata: 6
Cosa fare:
1. Creare `apps/client/src/editors/grid/floating-bar-xlsx.ts` (<= 520 righe) esportando:
   ```ts
   export interface XlsxFloatingBarHost {
     readonly el: HTMLElement;
     readonly body: HTMLElement;
     readonly formulaBarEl: HTMLElement | null;  // .xl-fx
     readonly sheetTabsEl: HTMLElement | null;   // .xl-tabs (piede.ts)
     readonly barObj: OfficeBarController;       // da kit/office-bar/bar.ts
     readonly spec: OfficeBarSpec;               // da editors/grid/vassoio/sezioni.ts
     readonly engine: TrayEngine;                // da editors/grid/comandi/engine.ts
     readonly onLayoutRelayout: (insets: FloatingBarInsets) => void;
   }

   export function mountXlsxFloatingBar(host: XlsxFloatingBarHost, lifetime: Lifetime): FloatingBarController;
   ```
   - Porting esatto di `fbAttachOffice('xlsx', ...)` (`PLAN-ui/src/fub-barre.js:4645-4714`):
     - 3 schede predefinite e 10 riquadri:
       - `home` («Home»): `carattere` (`tiles`), `numero` (`rows`), `allinea` (`rows`), `foglio` (`rows`);
       - `formulas` («Formule e dati»): `calcoli` (`tiles`), `dati` (`rows`), `funzioni` (`rows`);
       - `insert` («Inserisci e foglio»): `inserisci` (`tiles`), `vista` (`rows`), `commenti` (`rows`);
     - scheda contestuale `ctx-table` quando la cella attiva è in una tabella strutturata (`tableAt`);
     - 13 preferiti di serie (`undo`, `redo`, `sep`, `b`, `i`, `ink`, `fill`, `bord`, `sep`, `cur`, `pct`, `sum`, `sortf`), `keepFocus: true`, `bottomClearancePx: 38`;
     - pastiglia stile `.fb7-fav-style` con colore testo/riempimento cella attiva e accesso rapido bordi/formato + cambio lato dock.
   - Avvolgimento pulito di `barObj.sync`, `barObj.say` (Visualizzazione sola lettura) e `barObj.setSection` (`data -> formulas`, `review|view -> insert`).
2. **Invarianti geometriche XLSX** (`fub-barre.js:2169-2197`, `svg-barra.css:2810-2817, 3992-4000`):
   - **Pinned (`pinned === true`)**: il ripiano `.svb-rib.svb-v64` sta in flusso normale immediatamente **sopra** `.xl-fx` (`margin-left: 10px`, `margin-right: 336px` con Libreria docked `>= 780 px` oppure `10px`), senza mai coprire `.xl-fx` né le intestazioni colonne A/B/C.
   - **Unpinned (`pinned === false`)**: quando l'utente apre una scheda, `.svb-rib.svb-v64` fluttua **sotto** `.xl-fx` (`floatTop = Math.round(fxr.bottom - er.top + 6)`) così la formula attiva rimane sempre visibile e modificabile.
   - **Libreria docked (`>= 780 px`)**: sia `.xl-fx` sia `.xl-body` ricevono `margin-right: 328px` (regola in `structure/floating-bar.css`), e `.fb7-library` termina almeno `38 px` sopra il fondo per lasciare completamente libere `.xl-tabs` e le somme della selezione di `piede.ts`.
   - **`dock="basso"`**: si posiziona **sopra** `.xl-tabs` + `footer.pane-status`, mai sopra le linguette dei fogli.
   - `onLayoutChange` richiama il ricalcolo geometria/ridisegno del canvas griglia (`xlGeo`/`xlDraw` equivalente in `vassoio.ts`).
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-xlsx.mjs` e verificare `bench:conformita` su `editor-xlsx`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 2169–2205, 4645–4714; `PLAN-ui/src/xlsx-bar.js` righe 1–110; `PLAN-ui/src/svg-barra.css` righe 2810–2817, 3992–4000.
Casi limite: modifica di una formula lunga multiriga in `.xl-fx` mentre il ripiano unpinned si apre/chiude (il focus e la selezione nella formula non si perdono, `floatTop` segue l'altezza viva di `.xl-fx` via `ResizeObserver`); `engine.servesCommands?.() === false` o foglio in sola lettura (comandi bloccati col motivo del motore); selezione di un grafico/oggetto (voci cella spente come nel vassoio); split stretto `<= 780 px` con `dock="basso"` e `.xl-tabs` visibili.
Fatto quando: `npx vitest run src/editors/grid/floating-bar-xlsx.test.ts src/editors/grid/vassoio/vassoio.test.ts` prova i due regimi pinned/unpinned rispetto a `.xl-fx`, i 10 moduli + `ctx-table`, la riserva `38 px` di `.xl-tabs`, `dock="basso"` sopra `.xl-tabs` e `keepFocus`; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-xlsx`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [~] avviato (inventario del 2026-12-15, sul codice di `main`): `editors/grid/floating-bar-xlsx.ts` con i test, ma nessun codice di produzione lo monta.

---

## T17 · Adattatore `pdf` sopra il nuovo lettore `editors/pdf/` e `kit/pen-case/`

Perché: unifica il nuovo lettore PDF e l'astuccio condiviso (`piano/cornice-pdf` T5–T25) sotto la barra fluttuante stondata `v71`, la Libreria bianca e il dock a 3 lati con pastiglia stile, integrando `pdvSized`, miniature `.pdv-thumbs` e popup zoom `.pdv-zp` senza alcuna sovrapposizione né dipendenza dai vecchi file eliminati di `editors/media/`.
Tocca: `apps/client/src/editors/pdf/floating-bar-pdf.ts` (nuovo), `apps/client/src/editors/pdf/floating-bar-pdf.test.ts` (nuovo), `apps/client/src/editors/pdf/view.ts`, `apps/client/src/editors/pdf/bar.ts`, `apps/client/src/editors/pdf/zoom.ts`, `apps/client/src/editors/pdf/thumbs.ts`, `apps/client/src/editors/pdf/astuccio.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-pdf.mjs` (togliere `attende`)
Non toccare: `apps/client/src/editors/media/**` (eliminato/sostituito da `piano/cornice-pdf` T13), `apps/client/src/editors/pdf/annotations-port.ts`, `crates/fub-format-pdf/**`, `crates/fub-pdf-wasm/**`
Dipende da: T11, T13; `piano/cornice-pdf` T5, T6, T7, T9, T18, T19, T25 (che creano `editors/pdf/` e `kit/pen-case/`)
Ondata: 7
Cosa fare:
1. Creare `apps/client/src/editors/pdf/floating-bar-pdf.ts` (<= 550 righe) esportando:
   ```ts
   export interface PdfFloatingBarHost {
     readonly state: PdfViewState;             // da editors/pdf/state.ts
     readonly el: HTMLElement;
     readonly bar: HTMLElement;
     readonly dock: HTMLElement;
     readonly stage: HTMLElement;
     readonly thumbsEl: () => HTMLElement | null;
     readonly hand: PdfHandState;              // da editors/pdf/hand.ts
     readonly penCase: PenCaseBridge;          // ponte verso kit/pen-case/ + editors/pdf/astuccio.ts
     readonly isWritable: () => boolean;
     readonly isCertifiedLocked: () => boolean; // T44 di cornice-pdf (DocMDP 1/2)
     readonly onToggleThumbs: () => void;
     readonly onFitPage: () => void;
     readonly onInsetsChange: (insets: FloatingBarInsets) => void;
   }

   export function mountPdfFloatingBar(host: PdfFloatingBarHost, lifetime: Lifetime): FloatingBarController;
   ```
   - Porting esatto di `fbAttachPdf` (`PLAN-ui/src/fub-barre.js:4717-4797`):
     - attiva in modalità `edit` (`state.mode === "edit"`), con 2 schede predefinite e 6 riquadri:
       - `write` («Scrivi e annota»): `ink` (`tiles`: `pen`, `hi`, `eraser`, `lasso`), `pens` (`rows`: `pk:ballpoint`, `pk:fountain`, `pk:marker`, `pk:pencil`, `pk:brush`, `style`), `notes` (`rows`: `note`, `cover`, `undo`, `redo`);
       - `shapes` («Forme e pagina»): `shapes` (`tiles`: `rect`, `ellipse`, `line`, `arrow`), `nav` (`tiles`: `select`, `hand`, `zoom`), `doc` (`rows`: `thumbs`, `fit`, `style`, `undo`, `redo`);
     - 8 preferiti di serie (`undo`, `redo`, `sep`, `select`, `pen`, `hi`, `eraser`, `note`);
     - pastiglia stile `.fb7-fav-style`: mostra `.pdk-dot.pdk-leaf[data-pn=...]` quando lo strumento attivo è `note`, altrimenti `pdkDot` col colore/spessore dello strumento (`pen`, `hi`, `shapes`, `cover`), aprendo il popover stile di `kit/pen-case/` + selettore 3 lati dock (`sinistra`/`destra`/`basso`).
   - Quando `!isWritable()` (vault sola lettura o feature `draw` spenta) oppure `isCertifiedLocked()` (PDF certificato DocMDP livello 1/2, `cornice-pdf` T44): gli strumenti di scrittura restano spenti col motivo accessibile mentre navigazione, zoom, miniature e ricerca restano pienamente utilizzabili.
2. **Invarianti anti-sovrapposizione PDF** (`view.ts`, `bar.ts`, `zoom.ts`, `thumbs.ts`, `astuccio.ts`):
   - `extraExclusions()` include `.pdv-thumbs` quando aperta: con `dock="sinistra"` e miniature aperte, il dock `.pdk` rientra nello stage a destra della colonna miniature senza mai coprirle!
   - `onInsetsChange(insets)` aggiorna `pdvSized` (`layout.ts`/`view.ts`): «Adatta alla pagina» e «Adatta alla larghezza» centrano il foglio nell'area realmente libera (tenendo conto del ripiano pinned, del dock sui 3 lati e della Libreria docked `328 px`).
   - Il popup zoom `.pdv-zp` (`zoom.ts`) usa `computePopoverPlacement` (`T3`) così non si taglia mai sui bordi, non tocca `dock="basso"` né `footer.pane-status`.
   - Il cambio pagina (`#page=N` da link o barra) sopravvive intatto al cambio modalità `read <-> edit` e all'apertura/chiusura della Libreria.
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-pdf.mjs` e verificare `bench:conformita` su `editor-pdf`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4717–4797 (`fbAttachPdf`); `PLAN-ui/src/pdf-tools.js` righe 1–687; `PLAN-ui/src/pdf.css` righe 1–240.
Casi limite: PDF in sola lettura vs PDF annotabile `.fubann` vs PDF certificato DocMDP livello 1/2; `#page=42` aperto con barra pinned e Libreria aperta (resta a pagina 42); `dock="sinistra"` + colonna miniature aperta + finestra `800 px`; finestra `<= 780 px` con Libreria overlay e popup `.pdv-zp` aperto contemporaneamente (un clic chiude l'altro o li separa senza sovrapposizione).
Fatto quando: `npx vitest run src/editors/pdf/floating-bar-pdf.test.ts src/editors/pdf/view.dom.test.ts src/editors/pdf/astuccio.dom.test.ts` verifica i 6 moduli, i nomi penna reali, la pastiglia stile (incluso `note` `.pdk-leaf`), `pdvSized` con inset 3 lati + miniature + Libreria, `.pdv-zp` clampato e sola lettura/certificato; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-pdf`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [~] avviato (inventario del 2026-12-15, sul codice di `main`): `editors/pdf/floating-bar-pdf.ts` con i test, ma nessun codice di produzione lo monta (il lettore usa la sua barra e l'astuccio).

---

## T18 · Adattatore `exv` (Excalidraw) e superficie `exv-surface.ts` con zero compenetrazioni

Perché: porta l'adattatore completo `v71` di Excalidraw sopra `exv-host.ts` (`T12`) e una superficie conforme a `EditorSurface` pronta per il banco di conformità, la suite zero-overlap e il futuro collegamento alla persistenza nativa `.excalidraw.md`.
Tocca: `apps/client/src/editors/spatial/floating-bar-exv.ts` (nuovo), `apps/client/src/editors/spatial/floating-bar-exv.test.ts` (nuovo), `apps/client/src/editors/spatial/exv-surface.ts` (nuovo), `apps/client/src/editors/spatial/modes.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-exv.mjs` (togliere `attende`)
Non toccare: `apps/client/src/editors/spatial/floating-bar-svg.ts`, `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/import/**`
Dipende da: T11, T12, T13
Ondata: 7
Cosa fare:
1. Creare `apps/client/src/editors/spatial/floating-bar-exv.ts` (<= 520 righe) esportando:
   ```ts
   export function mountExvFloatingBar(opts: {
     readonly el: HTMLElement;
     readonly bar: HTMLElement;
     readonly dock: HTMLElement;
     readonly stage: HTMLElement;
     readonly splitEl: () => HTMLElement | null;
     readonly host: ExvSurfaceHost;
     readonly openStylePop: (anchor: HTMLElement) => void;
     readonly lifetime: Lifetime;
   }): FloatingBarController;
   ```
   - Porting letterale di `fbAttachExv` (`PLAN-ui/src/fub-barre.js:4800-4873`):
     - 2 schede predefinite e 5 riquadri:
       - `draw` («Disegna»): `shapes` (`tiles`: `rectangle`, `diamond`, `ellipse`), `lines` (`tiles`: `arrow`, `line`), `draw` (`rows`: `freedraw`, `text`, `eraser`, `style`);
       - `nav` («Scegli e vista»): `nav` (`tiles`: `select`, `hand`), `actions` (`rows`: `lock`, `fit`, `split`, `undo`, `redo`);
     - 9 preferiti di serie (`undo`, `redo`, `sep`, `select`, `rectangle`, `arrow`, `freedraw`, `text`, `eraser`);
     - utility in barra alta (`utilHtml`): pulsante lucchetto strumento `data-fb-u="lock"` (scorciatoia `Q`, `aria-pressed`, icona `lock`/`unlock`);
     - pastiglia stile `.fb7-fav-style` con `<i class="pdk-dot exk-dot"></i>` e variabili CSSOM `vars: { "--c": strokeColor, "--b": bgColor }` (mai `var(--ruolo` nel TS!).
2. Creare `apps/client/src/editors/spatial/exv-surface.ts` (<= 480 righe) esportando `mountExvSurface(context: SurfaceMountContext, host: ExvSurfaceHost): EditorSurface` e registrare in `editors/spatial/modes.ts` (solo additivo, senza toccare `DRAW_MODES` o `PDF_MODES` / `PDF_EXPORTS`) `EXV_MODES`:
   - Collega `mountExvFloatingBar`, `computeExvRoomBounds` (`T12`), lo split sorgente `.exv-src`, la nota `.svv-msg` (`top: 104px`/`88px`), il popup stile/colore posizionato con `computePopoverPlacement` (`T3`), il supporto scheda compatta `exv-card` (`context.compact`, nasconde `split` e barra completa lasciando `Fatto`/`Apri accanto`), e le scorciatoie `EXV_KEY_SHORTCUTS` (`v/1..e/0/q`) soppresse quando `host.isEditingText()` è vero.
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-exv.mjs` e verificare `bench:conformita` su `editor-exv`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4800–4873 (`fbAttachExv`); `PLAN-ui/src/obs-exv.js` righe 1–1133; `PLAN-ui/src/obs-exv.css` righe 1–67.
Casi limite: scheda compatta `.exv-card` dentro nota (`split` nascosto, nessun taglio di `Fatto`); split `.exv-src` aperto con Libreria docked a `900 px` (`getFreeBounds` stringe il ripiano prima che tocchi `.exv-src`); scrittura in `textarea.exv-type` (i tasti `1..8/v/r/t/q` scrivono testo e non cambiano strumento); tema chiaro vs tema scuro (contrasto di `exk-dot` e Libreria bianca in chiaro).
Fatto quando: `npx vitest run src/editors/spatial/floating-bar-exv.test.ts src/editors/core/registry.test.ts` prova i 5 moduli, lucchetto `Q`, pastiglia `exk-dot`, `exvRoom` su split + 3 lati dock + `exv-card` e soppressione tasti in `textarea.exv-type`; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-exv`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [x] fatto in `main` (inventario del 2026-12-15, sul codice di `main`): montato da `editors/spatial/exv-surface.ts` (48a3a363d).

---

## T19 · Adattatore `canvas` (Lavagna `.canvas`) con `selectionBarPlace` entro `FreeStageBounds`

Perché: porta la barra fluttuante `v71`, la Libreria bianca e il dock preferiti con pastiglia stile sulla Lavagna `.canvas`, armonizzando colonna, barra opzioni, inchiostro, ispettore, navigatore in basso a destra, schede live in scrittura e barra della selezione flottante senza sovrapposizioni.
Tocca: `apps/client/src/editors/canvas/floating-bar-canvas.ts` (nuovo), `apps/client/src/editors/canvas/floating-bar-canvas.test.ts` (nuovo), `apps/client/src/editors/canvas/surface.ts`, `apps/client/src/editors/canvas/chrome/rail.ts`, `apps/client/src/editors/canvas/chrome/options.ts`, `apps/client/src/editors/canvas/chrome/selection-bar.ts`, `apps/client/src/editors/canvas/chrome/workspace.ts`, `apps/client/bench/conformita/cornice-barra/pezzi-editor-canvas.mjs` (togliere `attende`)
Non toccare: `apps/client/src/editors/canvas/chrome/inspector.ts` (tetto 2182), `apps/client/src/editors/spatial/**`, `apps/client/src/kit/floating-bar/**`
Dipende da: T11, T13
Ondata: 7
Cosa fare:
1. Creare `apps/client/src/editors/canvas/floating-bar-canvas.ts` (<= 520 righe) esportando:
   ```ts
   export interface CanvasFloatingBarHost {
     readonly el: HTMLElement;
     readonly bar: HTMLElement;
     readonly dock: HTMLElement;
     readonly stage: HTMLElement;
     readonly isActive: () => boolean;         // false in modalità sorgente
     readonly isWritingCard: () => boolean;
     readonly engine: CanvasEngineBarPort;
     readonly inspectorEl: () => HTMLElement | null;
     readonly navigatorEl: () => HTMLElement | null;
     readonly onInsetsChange: (insets: FloatingBarInsets) => void;
   }

   export function mountCanvasFloatingBar(host: CanvasFloatingBarHost, lifetime: Lifetime): FloatingBarController;
   ```
   - Porting fedele di `fbAttachCanvas` (`PLAN-ui/src/fub-barre.js:4876-4925`):
     - 1 scheda predefinita `lavagna` («Lavagna») con 3 riquadri (`nav`: `select`, `hand`, `text`, `link`; `add`: `+file`, `+link`, `+group`, `+draw`; `vista`: `undo`, `redo`, `fit`) + tutte le azioni reali di `CanvasEngine` (`CANVAS_TOOL_IDS`, allinea/distribuisci, raggruppa, inchiostro/penne, righello, griglia/aggancio, «Il dito scrive», spazio Semplice/Completo) ricercabili in Libreria;
     - 11 preferiti di serie (`undo`, `redo`, `sep`, `select`, `hand`, `text`, `link`, `sep`, `+file`, `+group`, `+draw`);
     - pastiglia stile `.fb7-fav-style` (colore scheda o inchiostro attivo + cambio lato dock `sinistra`/`destra`/`basso`).
2. Aggiornare `canvas/surface.ts`, `chrome/rail.ts`, `chrome/options.ts`, `chrome/selection-bar.ts` e `chrome/workspace.ts`:
   - Rispettare la guardia `context.compact` (`surface.ts`): nelle lavagne incorporate come scheda resta la vista compatta pulita senza barra fluttuante.
   - **Anti-sovrapposizioni Lavagna (`cvFrame` + `collision.ts`)**:
     - Passare gli `insets` calcolati da `collision.ts` a `selectionBarPlace` in `chrome/selection-bar.ts` così la barra della selezione di schede/lazo non si sovrappone mai al ripiano pinned, al dock sui 3 lati né alla Libreria docked (`328 px`).
     - Includere `inspectorEl()` in `extraExclusions()`: con `dock="destra"` e ispettore della lavagna aperto, il dock rientra a sinistra dell'ispettore, mai sopra!
     - Spostare il navigatore in basso a destra (`chrome/navigator.ts` via CSSOM/variabili sullo stage) e gli avvisi `.lv-msg` (`top: 104px`/`88px`) fuori dal dock `destra`/`basso` e dalla riserva Libreria `328 px`.
     - Quando `isWritingCard() === true` (cursore dentro una scheda di testo/nota live), le scorciatoie della barra non intercettano i tasti di scrittura.
3. Togliere `attende` da `apps/client/bench/conformita/cornice-barra/pezzi-editor-canvas.mjs` e verificare `bench:conformita` su `editor-canvas`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4876–4925 (`fbAttachCanvas`); `PLAN-ui/src/obs-canvas.js` righe 1–968 (`lvDockPresets`, `cvFrame`); `PLAN-ui/src/obs-canvas.css` righe 1–220; `PLAN-ui/src/svg-barra.css` righe 2803–2839.
Casi limite: lavagna vuota (CTA centrale centrata sull'area realmente libera rispetto a barra/dock/Libreria); scrittura in scheda live (nessun tasto rubato, barra selezione mai sopra la scheda attiva); `dock="destra"` + ispettore aperto (`inspector.ts` intatto); spazio Semplice vs Completo con `canvas.toolbar` personalizzata; scheda compatta (`context.compact`).
Fatto quando: `npx vitest run src/editors/canvas/floating-bar-canvas.test.ts src/editors/canvas/chrome/selection-bar.test.ts src/editors/canvas/chrome/options.test.ts` prova i moduli della lavagna, `selectionBarPlace` dentro `FreeStageBounds`, compatibilità ispettore/navigatore/3 lati dock, `isWritingCard` e `context.compact`; `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` verde su `pezzi-editor-canvas`; `check-inline-theme.mjs` e `check-inline-styles.mjs` verdi; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [~] avviato (inventario del 2026-12-15, sul codice di `main`): `editors/canvas/floating-bar-canvas.ts` con i test, ma nessun codice di produzione lo monta.

---

## T20 · Raccordo riquadri split, divisori, testata `.pane-head` e banda stato `footer.pane-status`

Perché: assicura che dividere lo Scrittoio in 2–4 riquadri, trascinare i divisori split, aprire o chiudere i cassetti laterali della shell o cambiare scheda rilanci al fotogramma la geometria della barra attiva e chiuda ogni popover aperto senza mai compenetrare testate o banda di stato.
Tocca: `apps/client/src/editors/core/registry.ts` (solo campo facoltativo additivo `relayoutChrome?`), `apps/client/src/panels/document.ts` (o `panels/document-frames.ts` e `panels/pane-bar.ts` se `piano/cornice-finestra` T2/T6 è già in `main`), `apps/client/src/shells/scrittoio/sheets/panes.ts`, `apps/client/src/shells/scrittoio/sheets.ts`, `apps/client/src/panels/document.test.ts`
Non toccare: `apps/client/src/theme/**`, `apps/client/src/kit/floating-bar/**`, `apps/client/src/editors/spatial/**`, `apps/client/src/editors/documenti/**`, `apps/client/src/editors/grid/**`, `apps/client/src/editors/pdf/**`, `apps/client/src/editors/canvas/**`
Dipende da: T14, T15, T16, T17, T18, T19
Ondata: 8
Cosa fare:
1. Estendere in modo puramente additivo `EditorSurface` in `apps/client/src/editors/core/registry.ts` (intorno a riga 830 di `origin/main`):
   ```ts
   /** Chiamata dal contenitore del riquadro quando cambiano divisori split, cassetti laterali o stato visibilità del riquadro. */
   relayoutChrome?(hint?: { readonly closePopovers?: boolean; readonly statusHeight?: number }): void;
   ```
   Nessuna superficie esistente è obbligata a implementarla; tutti i 6 adattatori `T14`–`T19` la espongono (o vi si agganciano) chiamando `controller.relayout()` e chiudendo i popover aperti quando `closePopovers === true`.
2. Nel contenitore dei riquadri (`panels/document-frames.ts` + `panels/pane-bar.ts` dopo `piano/cornice-finestra` T2/T6, oppure `panels/document.ts` mantenendolo **<= 1934 righe** senza superarne il tetto in `source-size-ceilings.txt` estraendo un helper `panels/document-chrome-sync.ts` se occorre) e in `shells/scrittoio/sheets/panes.ts` + `sheets.ts`:
   - Al trascinamento di un divisore split (`pane.resize`) e al toggle di sidebar/ispettore/margine: invoca in `rAF` `surface.relayoutChrome?.({ statusHeight })` sulle superfici visibili.
   - Al cambio scheda o riquadro attivo: invoca `prevSurface.relayoutChrome?.({ closePopovers: true })` così nessun popover di stile o `.svb-more-pop` rimane sospeso su una scheda nascosta.
   - Verifica che l'altezza effettiva della banda di stato (`footer.pane-status` dopo `cornice-finestra` T11 o `#pane-status` prima) venga passata a `statusHeight`, tenendo `dock="basso"` e il piede di `.fb7-library` sempre staccati dalla banda di stato.
Dal prototipo: `PLAN-ui/src/frame.css`; `PLAN-ui/src/fub-barre.js` righe 701–732, 1300–1369.
Casi limite: 4 riquadri split contemporanei (`svg` + `docx` + `xlsx` + `pdf`) trascinando un divisore fino a `360 px` (tutti ricalcolano nel proprio riquadro senza incrociare i bordi del divisore); chiusura di una scheda con Libreria e modale `.svb-cust` aperte (nessun nodo orfano su `document.body`); cambio luce chiaro/scuro durante la personalizzazione (la barra aggiorna i token senza uscire dalla modifica).
Fatto quando: `npx vitest run src/panels/document.test.ts src/shells/scrittoio/sheets/desk.test.ts` verde; `node .github/scripts/check-source-size.mjs` verde (`panels/document.ts` <= 1934 righe se non ancora spezzato da `cornice-finestra` T2); `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): `relayoutChrome` non c'è nel registro degli editor.

---

## T21 · Rifinitura temi e struttura per strette (`<= 800/780/418 px`) e alto contrasto

Perché: chiude gli ultimi aggiustamenti di dettaglio su spaziature, `z-index`, strette e contrasto emersi integrando tutti e 6 gli editor, rigenerando pelle e struttura Scrittoio in un solo passaggio pulito.
Tocca: `apps/client/src/theme/scrittoio/skin/floating-bar.css`, `apps/client/src/theme/scrittoio/skin/floating-bar-boxes.css`, `apps/client/src/theme/scrittoio/skin/floating-bar-library.css`, `apps/client/src/theme/scrittoio/structure/floating-bar.css`, `apps/client/src/theme/scrittoio/anatomia/floating-bar.ts`, `apps/client/src/theme/scrittoio/anatomia/floating-bar-boxes.ts`, `apps/client/src/theme/scrittoio/anatomia/floating-bar-library.ts`, `apps/client/src/theme/scrittoio/skin.css` (generato), `apps/client/src/theme/scrittoio/structure.css` (generato)
Non toccare: `apps/client/src/theme/scrittoio/skin/kit.css`, `apps/client/src/theme/scrittoio/skin/draw.css`, `apps/client/src/editors/**`, `apps/client/src/panels/**`
Dipende da: T14, T15, T16, T17, T18, T19
Ondata: 8
Cosa fare:
1. Verificare e rifinire in `structure/floating-bar.css`:
   - soglia `780 px` (docked -> overlay della Libreria) e finestre strette `800 px`, `760 px`, `600 px`, split `418 px` (il pulsante `×` della Libreria overlay resta sempre raggiungibile sotto `.pane-head`);
   - stratificazione `z-index` ordinata: contenuto editor < bande/opzioni < dock `.pdk` < ripiano `.svb-rib.svb-v64` < Libreria overlay `.fb7-library` < popover `.svb-more-pop` / stile < modale `.svb-cust` < menu/tooltip della shell;
   - margini verso `.pane-status`, `.xl-fx`, `.xl-tabs` (`38 px`), `.dx-bands`, `.pdv-thumbs`, `.draw-banda` (`36 px`), `.draw-arrange`, `.canvas-selection-bar` su tutti e 3 i lati dock.
2. Verificare in `skin/floating-bar*.css`:
   - in tema chiaro (normale e alto contrasto) `.fb7-library` resta bianca (`--sheet` `#fcfefd`, categorie aperte/ricerca/recenti `--bg-elev` `#ffffff`, cursore `--chip` `#ffffff`);
   - in alto contrasto (chiaro e scuro) tutti i confini di `.svb-rib.svb-v64`, `.fbx`, `.v64-deck-more`, `.svb-more-pill`, `.fb7-fav-style` e `.fb7-library` hanno contrasto conforme a `gate.test.ts` (zero `backdrop-filter`, zero `data-*` orfani).
3. Rigenerare e verificare con `npm run theme:generate && npm run theme:verify`.
Dal prototipo: `PLAN-ui/src/svg-barra.css` righe 2465–4734; `PLAN-ui/src/pdf.css`; `PLAN-ui/src/obs-exv.css`; `PLAN-ui/src/obs-canvas.css`.
Casi limite: tutte e 4 le varianti del tema (`light`/`dark` × `normal`/`high`); `forced-colors`; split stretto `418 px` con Libreria overlay e popup stile aperto; moto ridotto.
Fatto quando: `npm run theme:generate && npm run theme:verify` verdi; `npx vitest run src/theme/scrittoio/anatomia.test.ts src/theme/scrittoio/gate.test.ts src/theme/scrittoio/recipe-cost.test.ts` verdi; `node .github/scripts/check-source-size.mjs` verde.
Prova: `scripts/check.sh --rapido`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): dipende dagli adattatori montati (T15–T17, T19).

---

## T22 · Suite Playwright automatizzata zero-overlap su tutti e 6 gli editor (`barra-zero-overlap.mjs`)

Perché: dimostra con misure reali in Chromium (`getBoundingClientRect()`) sulla matrice completa di editor, luci, posizioni dock, larghezze e pannelli aperti che nessuna compenetrazione né taglio ai bordi è possibile e che la `Libreria` in tema chiaro ha luminanza bianca.
Tocca: `apps/client/bench/barra-zero-overlap.mjs` (nuovo), `apps/client/src/barra-zero-overlap.e2e.test.ts` (nuovo), `apps/client/package.json` (solo script `"bench:barra-overlap"`)
Non toccare: `apps/client/bench/conformita/**`, `apps/client/bench/scene.mjs`, `docs/**`
Dipende da: T20, T21
Ondata: 9
Cosa fare:
1. Scrivere `apps/client/bench/barra-zero-overlap.mjs` (<= 550 righe) su `openStage()` / `openPage()` riusando `BARRA_OVERLAP_TARGETS` di `T5` e `rectsOverlapArea` di `T3`, e registrare `"bench:barra-overlap": "node bench/barra-zero-overlap.mjs"` in `apps/client/package.json`.
2. Eseguire e asserire **`overlapArea === 0`** e pieno contenimento nel viewport/riquadro su ogni combinazione della matrice:
   - **Editor (6)**: `svg` (Completo + Semplice), `docx`, `xlsx`, `pdf`, `exv`, `canvas`;
   - **Luci (2)**: `light` e `dark` (in `light` asserisce RGB calcolato di `.fb7-library` con luminanza relativa >= `0.95` e saturazione neutra — mai grigio — e `.fb7-cat[data-open="true"]` `#ffffff`!);
   - **Posizioni dock (3)**: `basso`, `sinistra`, `destra` (più caso `favOn: false` con verifica visibilità `.svb-util-swatch`);
   - **Larghezze (3)**: `1280×800`, `780×800` (docked limite) e `760×800` (overlay), più caso split `418 px`;
   - **Stati pannelli**: `Libreria` aperta/chiusa, popup `.svb-more-pop` o popover stile aperto/chiuso, `pinned` vs `unpinned`.
3. Asserzioni specifiche per ciascuno dei 6 editor:
   - `svg`: `.draw-arrange`, fila opzioni, `.draw-banda` (`36 px`), split `.svs` mai coperti;
   - `docx`: `.dx-bands` (Trova), `.dx-scroll` pagina (nessuna prima riga sotto la barra pinned) e commenti a margine mai coperti;
   - `xlsx`: `.svb-rib.svb-v64` sopra `.xl-fx` se pinned e sotto `.xl-fx` se unpinned; `.xl-tabs` e somme (`38 px`) mai coperte su nessun lato dock;
   - `pdf`: `.pdv-thumbs` mai coperte da `dock="sinistra"`; `.pdv-zp` mai tagliato né sopra `dock="basso"`;
   - `exv`: `.exv-src` split, `.svv-msg` e pastiglia `exk-dot` mai compenetrati;
   - `canvas`: `.canvas-selection-bar`, navigatore in basso a destra, ispettore e `.lv-msg` mai compenetrati.
4. Aggiungere test strutturale/logico `apps/client/src/barra-zero-overlap.e2e.test.ts` che copre gli stessi casi in Vitest/DOM e verifica zero errori console e zero `securitypolicyviolation`.
Dal prototipo: matrice completa dei 6 editor in `PLAN-ui/fub-simulatore.html` e `window.__fub.barre`.
Casi limite: porta dedicata (`--port=` >= 1451, mai 1431/1447/1448); nessun `backdrop-filter` e zero violazioni CSP su tutta la corsa; referto JSON dettagliato salvato in `bench/.output/barra-zero-overlap.json` in caso di fallimento (con le due classi sovrapposte e i rettangoli esatti).
Fatto quando: `cd apps/client && npm run bench:barra-overlap -- --port=1455` (in coda) termina con 0 sovrapposizioni, 0 tagli, luminanza bianca verificata sulla Libreria in tema chiaro e 0 violazioni CSP; `npx vitest run src/barra-zero-overlap.e2e.test.ts` verde.
Prova: `cd apps/client && npm run bench:barra-overlap -- --port=1455` (in coda) e `scripts/check.sh --rapido`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): non ci sono `bench/barra-zero-overlap.mjs` né il suo e2e.

---

## T23 · Chiusura conformità al prototipo, animazioni, a11y e controllo fluido finale

Perché: verifica sull'app integrata che la mappa `cornice-barra` abbia **zero** voci `attende`, zero rossi di stile o di animazione in entrambe le luci e larghezze, zero regressioni di accessibilità (`bench:a11y`) o moto (`bench:motion`), e raccoglie le misure A/B su questo PC prima della PR.
Tocca: `apps/client/bench/conformita/mappa-cornice-barra.mjs`, `apps/client/bench/conformita/eccezioni-cornice-barra.json`, `apps/client/bench/conformita/eccezioni-cornice-barra-animazioni.json`, `apps/client/bench/a11y.mjs` (solo se occorre registrare una nuova scena o regola focus della Libreria)
Non toccare: `apps/client/src/kit/**`, `apps/client/src/editors/**`, `apps/client/src/theme/**`, `docs/**`
Dipende da: T20, T21
Ondata: 9
Cosa fare:
1. Verificare con `git grep -n 'attende' apps/client/bench/conformita/cornice-barra/` che non resti alcuna voce in attesa in nessun file (`pezzi-*.mjs` né `animazioni.mjs`) e che `DA_COPRIRE` in `mappa-cornice-barra.mjs` sia vuoto (o elenchi solo ciò che non è stile CSS).
2. Eseguire (nella coda pesante `~/.cache/fub-coda/coda.sh`):
   - `npm run bench:conformita -- --prototipo=cornice-barra` (chiaro/scuro × 1280/760);
   - `npm run bench:animazioni -- --prototipo=cornice-barra` (chiaro/scuro × pieno/ridotto);
   - `npm run bench:a11y` (controllo axe-core + percorso Tab su barra, riquadri, dock, pastiglia stile, Libreria bianca e modale `.svb-cust`);
   - `npm run bench:motion` (nessuna regressione sulle coreografie della shell).
3. Verificare che `eccezioni-cornice-barra.json` e `eccezioni-cornice-barra-animazioni.json` contengano esclusivamente le differenze forzate dichiarate in cima al piano (ognuna col motivo scritto e verificabile), zero eccezioni «tampone».
Dal prototipo: `PLAN-ui/fub-simulatore.html` (tutti i 6 editor, chiaro e scuro, 1280 e 760).
Casi limite: differenza spuria solo in tema scuro o a `760 px` (si corregge la causa, non si nasconde in eccezione); trappola di tastiera dentro `.fb7-library` o `.svb-cust` (deve uscire pulita con `Escape` restituendo il fuoco).
Fatto quando: `bench:conformita -- --prototipo=cornice-barra`, `bench:animazioni -- --prototipo=cornice-barra`, `bench:a11y` e `bench:motion` tutti verdi con 0 voci `attende`; `git diff --exit-code bench/conformita/editor.json` verde.
Prova: `scripts/check.sh` (in coda) + `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra && npm run bench:animazioni -- --prototipo=cornice-barra && npm run bench:a11y && npm run bench:motion`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): dipende da T5 e T22.

---

## T24 · Documentazione canonica sotto i tetti di dimensione e chiusura del piano

Perché: allinea `docs/` al presente reale dopo l'introduzione del kit `floating-bar` e dei 6 adattatori, rispettando rigorosamente i tetti di `check-doc-size.mjs` (in particolare le pagine già a 149/150 o 449/450 righe su `origin/main`) e `check-doc-orphans.mjs`.
Tocca: `docs/architecture/floating-bar.md` (nuovo, <= 380 righe), `docs/map/pagine.md`, `docs/map/dove-sta-x.md`, `docs/map/repo.md`, `docs/product/drawing-view.md`, `docs/product/word-documents.md`, `docs/product/grid-editor.md`, `docs/product/pdf-annotations.md`, `docs/product/lavagna.md`, `docs/development/visual-bench.md`
Non toccare: `docs/README.md` (già a 149/150 righe: non serve aggiungerla se la pagina è indicizzata da `docs/map/pagine.md` e linkata dalle pagine prodotto/architettura; se si aggiunge un link, saldo righe <= 0!), `docs/architecture/motori.md` (449/450), `docs/development/testing-and-quality.md` (449/450), `docs/reference/ipc-contract.md` (549/550), `apps/client/src/**`
Dipende da: T20, T21
Ondata: 9
Cosa fare:
1. Creare **`docs/architecture/floating-bar.md`** (<= 380 righe, in italiano, stile `docs/development/documentation-style.md`): descrive il motore `apps/client/src/kit/floating-bar/`, il modello store + `favKey` condiviso, le molle `FLOATING_BAR_SPRINGS` su `moto/`, il calcolatore geometrico `collision.ts` (soglia `780 px`, `328 px`, regole `xlsx` `.xl-fx`, `36 px` SVG, `38 px` XLSX, 3 lati dock), la separazione pelle/struttura (`skin/floating-bar*.css` + `structure/floating-bar.css` + zero `backdrop-filter` + zero `style=""`), i 6 adattatori (incluso il contratto `exv-host.ts`), e i comandi di verifica (`bench:conformita`, `bench:animazioni`, `bench:barra-overlap`).
2. Registrare la pagina nuova in `docs/map/pagine.md`, mappare `kit/floating-bar/`, `mappa-cornice-barra.mjs` e `barra-zero-overlap.mjs` in `docs/map/dove-sta-x.md` e `docs/map/repo.md` (verificando di restare sotto 450 righe per ciascuna mappa!).
3. Aggiungere brevi sezioni/rimandi mirati (controllando il conteggio righe di ogni pagina <= 450) in `docs/product/drawing-view.md`, `docs/product/word-documents.md`, `docs/product/grid-editor.md`, `docs/product/pdf-annotations.md`, `docs/product/lavagna.md` e `docs/development/visual-bench.md` (descrivendo `cornice-barra` e `bench:barra-overlap`).
4. Verificare che tutti i controlli di documentazione siano verdi (`check-doc-size.mjs`, `check-doc-links.mjs`, `check-doc-orphans.mjs`, `check-markdown-style.mjs`, `check-prose.mjs`, `check-tables.mjs`).
Dal prototipo: nessuno (documentazione dello stato reale dell'app).
Casi limite: una pagina prodotto che supera le 450 righe dopo l'aggiunta (si sposta la descrizione dettagliata in `docs/architecture/floating-bar.md` e si lascia un rimando breve di 2 righe); link relativi rotti (`check-doc-links.mjs`); pagina orfana (`check-doc-orphans.mjs`).
Fatto quando: `node .github/scripts/check-doc-size.mjs && node .github/scripts/check-doc-links.mjs && node .github/scripts/check-doc-orphans.mjs && node .github/scripts/check-markdown-style.mjs && node .github/scripts/check-prose.mjs` tutti verdi con 0 avvisi; `scripts/check.sh --rapido` verde.
Prova: `scripts/check.sh --rapido`
Stato: [ ] da fare (inventario del 2026-12-15, sul codice di `main`): non c'è `docs/architecture/floating-bar.md`.
