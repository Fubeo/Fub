# Barra fluttuante unificata e libreria bianca

Branch: piano/cornice-barra-fluttuante
Obiettivo: portare nell'app desktop di Fub la barra strumenti fluttuante arrotondata `v71`, i riquadri modulari `.fbx`, la `Libreria` bianca in tema chiaro (e coerente in tema scuro), il dock dei preferiti con pastiglia stile e cambio posizione su 3 lati, il motore a molle compatibile con `moto/` e il layout anti-sovrapposizioni verificato automaticamente su tutti e 6 gli editor (`svg` Completo/Semplice, `docx`/`odt`, `xlsx`/`ods`, `pdf`, `exv` Excalidraw, `canvas` Lavagna).
Perché: il prototipo `v71` unifica l'esperienza di lavoro di tutti gli editor dello Scrittoio in una sola barra adattiva che non taglia né copre mai contenuto, pannelli laterali, formule o bande di stato, offrendo ai principianti un'interfaccia pulita e agli utenti esperti piena personalizzazione e ricerca immediata degli strumenti.
Fuori scope:
- Riscrittura dei motori di documento/calcolo/disegno/PDF/lavagna (restano quelli reali in `editors/` e `crates/`).
- Persistenza completa su disco e formato file nativo di `.excalidraw.md` (resta di un piano dedicato successivo; qui si fornisce l'adattatore `exv` completo + contratto host + harness di prova e conformità per garantire piena parità e zero compenetrazioni).
- Shell del telefono (`mobile.html` e `shells/scrittoio/mobile/`, coperta da `piano/cornice-finestra`).
- Modifica di contratti `fub-abi`, WIT o IPC di sistema non additivi; i dati di layout della barra usano la porta già esistente delle viste (`api.viewState`/`setViewState` con fallback per test in memoria).
Assunzioni:
- I cinque piani paralleli della cornice (`piano/cornice-finestra`, `piano/cornice-margine`, `piano/cornice-disegno`, `piano/cornice-office`, `piano/cornice-pdf`) possiedono le rispettive superfici e kit condivisi secondo la tabella di allineamento sotto; dove uno di essi non fosse ancora unito su `main`, gli adattatori di questo piano usano porte opzionali tipizzate e i selettori reali presenti nel worktree.
- Le scelte estetiche `v71`, la `Libreria` bianca in tema chiaro, la pastiglia compatta di stile/dock e la politica zero-compenetrazioni sono già approvate dall'utente (registrate in `DECISIONS.md`; nessuna `DOMANDE.md` aperta).
Ondata: 1 = T1, T2, T3 | 2 = T4, T5, T6 | 3 = T7, T8, T9 | 4 = T10, T11, T12 | 5 = T13, T14, T15 | 6 = T16, T17, T18 | 7 = T19, T20, T21 | 8 = T22, T23, T24

## Prototipo

Copia locale congelata in `PLAN-ui/` su questo ramo:
- `PLAN-ui/fub-simulatore.html`: simulatore completo con i 6 file dimostrativi (`svg-pianta`, `docx-lettera`, `xlsx-conti`, `pdf-modulo`, `ob-percorso`, `ob-lavagna`) e API di banco `window.__fub.barre`.
- `PLAN-ui/LEGGIMI.md`: guida storica delle versioni (`v24`–`v66`/`v71`).
- `PLAN-ui/src/fub-barre.js`: motore unificato `fubBarraMount`, store `FB_STORES`, animazioni `fb7ExitAnim`/`flyChipToDeckSlot`/`fb7LocateHalo`, docking `.pdk`, pastiglia `.fb7-fav-style`, `.fb7-library` bianca, layout 6 stadi, personalizzazione drag & drop, guida magnetica e adattatori `svg`, `docx`, `xlsx`, `pdf`, `exv`, `canvas`.
- `PLAN-ui/src/svg-barra.css`: stili completi della barra arrotondata (`v60`–`v71`, in particolare righe 2465–4734: densità, deck `6+1`, stack destro `.svb-more-pill`, collisioni, `.fb7-library` bianca in chiaro `#fcfefd`/`#ffffff` e coerente in scuro).
- `PLAN-ui/src/svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `pdf.css`, `obs-exv.js`, `obs-exv.css`, `obs-canvas.js`, `obs-canvas.css`, `tokens.css`, `dark.css`, `frame.css`.

## Modifiche

La nuova architettura separa rigorosamente il motore neutro del kit dagli adattatori dei 6 editor (preservando il caricamento pigro dei componenti K2) e rispetta il limite di **1500 righe** per ogni file sorgente e la separazione pelle/struttura di `sanitizeThemeCss`:

1. **Motore condiviso in `apps/client/src/kit/floating-bar/`** (zero import da `editors/*`):
   - `types.ts`: contratti `FloatingBarAdapter`, `FloatingBarTab`, `FloatingBarBox`, `FloatingBarItem`, `DockSide`, `BoxView`, `BoxSize`, `FB_DATA_ATTRS`.
   - `store.ts`: persistenza per profilo + `favKey` condiviso (`svg-full`/`svg-simple` -> `svg`), migrazione e sanificazione JSON, undo stack a 30 passi, sincronizzazione live multi-riquadro e multi-istanza tramite `api.viewState`/`setViewState` con fallback per ambienti di test.
   - `springs.ts`: molle `SVB_SPRINGS` (`bloom [460, 27]`, `tile [560, 31]`) integrate col campionatore 480 Hz di `moto/spring.ts`, bridge verso `animate`/`flip`/`enter`/`exitGhost` di `moto/`, uscite interrompibili `exitInterruptible` (`115–140 ms`, azzerate con `motionLevel() === "reduced"`), `flyChipToSlot` e `triggerLocateHalo`.
   - `collision.ts`: motore geometrico `getFreeBounds()`, `updateLibTop()`, misurazione delle esclusioni (testata `.pane-head`, miniature laterali, pannello sorgente split, cassetto margine, banda `.dx-bands`, barra formula `.xl-fx`, linguette `.xl-tabs`, barra selezione `.draw-arrange`/`.canvas-selection-bar`, banda stato `footer.pane-status`, navigatore in basso a destra, zoom popup, dock `.pdk` sui 3 lati e Libreria docked/overlay a soglia `780 px`).
   - `boxes.ts`: rendering riquadri `.fbx` nelle 4 viste (`tiles`, `rows`, `icons`, `folder`), mazzo `6+1` `.v64-folder`/`.v64-deck-more` (3 strumenti rapidi + pila 3 tessere `+N`), taglie semantiche (`auto`, `open`, `fold`), controlli di modifica nascosti fuori da `[data-fb-customizing="true"]`, e ridimensionamento diretto con guida magnetica `.fbx-guide` dove il profilo o la tastiera lo attivano.
   - `favorites.ts` & `dock-swatch.ts`: dock dei preferiti `.pdk` (max 32 voci, riordino/rimozione drag, nomi opzionali `favLabels`) e pastiglia compatta di stile/colore `.fb7-fav-style` (con ripiego `.svb-util-swatch` nella barra alta quando il dock è nascosto) + popover stile/colore e cambio posizione dock (`sinistra` / `destra` / `basso`) senza tagli ai bordi.
   - `layout.ts`: impaginazione progressiva a 6 stadi (`layoutRib`: densità 0 -> densità 1..2 -> compressione etichette secondari -> auto-fold `>= 4` voci & `> 96 px` nel mazzo `6+1` -> spostamento nello stack destro `.svb-more-pill` con popup `.svb-more-pop` -> compressione primari/aperti tranne `first` -> passata di recupero -> cap emergenza `+N`), animata con FLIP orizzontale e ghost di flusso in/out.
   - `library.ts`: panello laterale `Libreria` `.fb7-library` **bianco in tema chiaro** (`--sheet` / `--bg-elev` / `--chip`, mai grigio) e coerente in tema scuro, larghezza `316 px` (`margin-right: 328 px` sul corpo quando area editor `>= 780 px`, overlay sopra lo stage sotto `< 780 px`), ricerca istantanea + `ArrowUp`/`ArrowDown`/`Enter`/`Escape`, 3 viste segmentate (`Categorie`, `Tutte`, `Altre` con contatore badge), filtri (`Tutti`, `Sulla barra`, `In Libreria`, `Preferiti`), chip `Usati di recente` (max 5), anteprime a 7 icone + `+N`, localizza con halo e trascinamento diretto sulla barra.
   - `customize.ts`: banner animato `.fb7-edit-banner` (`0fr -> 1fr`) con `Annulla` + contatore `.fb7-undo-cnt`, `Ripristina`, `Fine`; modale `Personalizza barra`; drag di riquadri (`raf` tilt + FLIP), voci, linguette, aggiunta scheda e trascinamento verso `spring-hold` (380 ms su linguetta o riquadro piegato) e vassoi esterni `.svb-fav-tray` / `.svb-more-tray`; extra nel menu presa (`Solo icone`/`Con nomi`, `Personalizza barra e preferiti…`, `Nascondi barra`).
   - `mount.ts` & `index.ts`: assemblatore `mountFloatingBar(adapter)`, barra alta 0 px con cursore elastico `.svb-thumb` (molla `snap`), `ResizeObserver`, smontaggio deterministico via `Lifetime`.

2. **Stili di tema e struttura** (`theme/scrittoio/`):
   - Pelle divisa in 3 pezzi (`<= 1500` righe ciascuno): `skin/floating-bar.css`, `skin/floating-bar-boxes.css`, `skin/floating-bar-library.css`, ognuno con modulo speculare `anatomia/floating-bar*.ts` registrato in `skin/order.ts` e `anatomia.ts`.
   - Struttura e regole non tematizzabili/anti-overlap in `structure/floating-bar.css` registrata in `structure/order.ts`: posizionamento, `z-index`, margini workspace `--fb7-lib-top` / `328 px`, padding superiore documenti fissi (`.dx-scroll`, `.svv-msg`, `.lv-msg`), margini inferiori Libreria (`.svv`, `.xl`), layout dock `sinistra`/`destra`/`basso` e protezioni `[data-fb-customizing]`, `[hidden]`, `.moto-ridotto`.
   - **Zero `backdrop-filter`**, zero `<style>` o `style=""` inline (CSP WebKitGTK): ogni variabile dinamica applicata via `element.style.setProperty(...)` in TS, nessun `var(--ruolo` in `editors/`.

3. **Adattatori per tutti e 6 gli editor** (nei rispettivi proprietari):
   - `svg` (Completo + Semplice, `favKey: "svg"`): `editors/spatial/floating-bar-svg.ts`.
   - `docx`/`odt`: `editors/rich/floating-bar-docx.ts`.
   - `xlsx`/`ods`: `editors/grid/floating-bar-xlsx.ts`.
   - `pdf` (`fubann`/visore): `editors/media/floating-bar-pdf.ts`.
   - `exv` (Excalidraw): `editors/spatial/exv-host.ts` + `editors/spatial/floating-bar-exv.ts` + `editors/spatial/exv-surface.ts`.
   - `canvas` (Lavagna Semplice/Completo): `editors/canvas/floating-bar-canvas.ts`.

## Allineamento e confini con gli altri piani

| Piano fratello | Cosa possiede quel piano | Cosa possiede `piano/cornice-barra-fluttuante` e come si integra |
|---|---|---|
| `piano/cornice-finestra` | Token base (`--page`, `--chip`, `--sel`, `--block`, `--slip`, `--shadow-sheet`, `--shadow-raise`, `--shadow-pop` in `recipe.ts`), testata `.pane-head`, banda `footer.pane-status`, commutatore, divisori split, 4 riquadri, `bench/conformita/cornice/comuni.mjs`. | Consuma token e segnaposti di `.pane-sheet`/`.pane-body`; posiziona la barra sotto `.pane-head` lasciando intatta la testata del riquadro; coordina `collision.ts` e `T19` affinché `dock="basso"` e `.fb7-library` non tocchino mai `footer.pane-status` né i divisori split. |
| `piano/cornice-margine` | `ui/lift.ts` (`LIFT`, `liftDrag`, `liftStep`, `edgeDrag`, `gripEyes()`), `skin/sollevamento.css`, `openIconPicker` in `ui/margin/tabs.ts`, schede/cassetti margine laterale e classificatore gruppo `ex` per `.excalidraw(.md)`. | Usa `showContextMenu`/`ui/notify` (`Annulla`) esistenti e supporta il raccordo opzionale con `ui/lift.ts`; `getFreeBounds()` sottrae la larghezza dei cassetti laterali aperti senza invadere `ui/margin/`. |
| `piano/cornice-disegno` | Motore FubDraw `Completo`/`Semplice`, ispettore, righelli, griglia, `draw-banda` (`ch/banda.ts`), `draw-fila-opzioni` (`ch/fila-opzioni.ts`), menu disegno, `draw-*.css`. | Fornisce `floating-bar-svg.ts` (profili `svg-full` e `svg-simple`, `favKey: "svg"`) che sostituisce il vecchio vassoio piatto superiore (accordo già registrato in `piano/cornice-disegno`); `collision.ts` coordina `.draw-arrange`/opzioni e banda inferiore (`36 px` fondo Libreria). |
| `piano/cornice-office` | Worker WordCraft e motore GridCraft XLSX/ODS, proiezione `.docx`/`.odt`, formula bar `.xl-fx`, tabs fogli `.xl-tabs`, bande `.dx-bands`, pannelli Office e `skin/ufficio.css` / `docx.css` / `xlsx.css` / `vassoio.css`. | Fornisce `floating-bar-docx.ts` e `floating-bar-xlsx.ts` per i 2 editor Office; mantiene la barra formula `.xl-fx` sopra o sotto il vassoio in base a `pinned` e mantiene il flusso `GridEngine.command` e `RICH_ACTION_IDS` intatti. |
| `piano/cornice-pdf` | Superficie PDF, worker PdfCraft, `AnnotationStore`, `pdf.carta` (`pdfPaperNight`/`onPaperChange`), e il kit condiviso dell'astuccio `kit/pen-case/` (`T18`–`T23`). | Fornisce `floating-bar-pdf.ts` che avvolge visore + `kit/pen-case/` nella barra arrotondata `v71`, `Libreria` bianca e dock a 3 lati, evitando miniature, popup zoom `.pdv-zp` e banda di stato. |
| *(Piano futuro Excalidraw)* | Lettura/scrittura nativa su disco di `.excalidraw.md` e viste persistite su vault. | Fornisce ora `exv-host.ts`, `floating-bar-exv.ts`, `exv-surface.ts` e harness di banco/conformità: appena la vista `.excalidraw.md` entra in produzione, si aggancia a `mountExvFloatingBar(host)`. |

## Dal prototipo

Mappatura letterale da `PLAN-ui/src/` (differenze solo dove imposte da CSP, `sanitizeThemeCss` o architettura reale, ciascuna motivata):

1. **Token colori e superfici (`PLAN-ui/src/tokens.css`, `dark.css`, `svg-barra.css:2465-4734`)**:
   - **Libreria bianca in tema chiaro (mai grigia)**: `.fb7-library` mappa `background: var(--sheet)` (`#fcfefd` in `sheet-light.css`, `#131c16` in `sheet-dark.css`); categoria aperta `.fb7-cat[data-open="true"]`, campo ricerca `.fb7-lib-search` e chip recenti `.fb7-rec-chip` mappano `var(--bg-elev)` (`#ffffff` in chiaro, `#1e2923` in scuro); cursore `.fb7-seg-thumb` mappa `var(--chip, var(--bg-elev))` (`#ffffff` in chiaro); separatori `var(--border)`; hover `var(--overlay-hover)`; attivo `var(--overlay-active)`; accento `--accent`, veli `--accent-wash` / `--accent-veil` (`--acc-soft` prototipo -> `--accent-soft` testo / `--accent-veil` fondo), rosso `--danger` / `--danger-wash`, evidenziazione `--highlight`.
   - **Barra fluttuante arrotondata `.svb-rib.svb-v64` & linguette 0 px**: barra superiore `.svb-bar` con schede `.svb-cat` a `0 px` di raggio esterno (`border-radius: 0`), cursore attivo `.svb-thumb` in `--bg-elev` con ombra `--shadow-1`; ripiano fluttuante `.svb-rib.svb-v64` con `border-radius: 14px`, `background: var(--sheet)` (`--svb-rib-bg`), bordo `1px solid var(--border)`, ombra `--svb-rib-shadow` (`0 12px 32px -12px rgb(0 0 0 / 0.14), 0 2px 8px -2px rgb(0 0 0 / 0.08)` in chiaro, più profonda in scuro); bottoni modulari `.fbx-btn` e tessere `.v64-tile` su `--sheet-2` / `--bar-tray`.
   - **Modifica per `sanitizeThemeCss`**: ogni proprietà di layout (`display`, `position`, `z-index`, `top/left/right/bottom`, `width/height`, `min/max-*`, `padding*`, `margin*`, `overflow*`, `flex*`, `grid*`, `gap`) va in `structure/floating-bar.css`; ogni colore, raggio, ombra e transizione va in `skin/floating-bar*.css`. **Esclusione esplicita**: `svg-barra.css` usava in alcuni popup `backdrop-filter`; in Fub `NEVER_PROPERTIES` di `sanitize-css.ts:281` lo vieta perché blocca il compositor su WebKitGTK: si usa sfondo pieno ad alta opacità coerente (`var(--sheet)` / `var(--bg-elev)`).
   - **Modifica per CSP (`check-inline-styles.mjs` e `check-inline-theme.mjs`)**: nel prototipo `fub-barre.js` scrive `style="..."` nei template HTML (es. `--c1`, `--c2`, `--fb-col`) e usa `element.style.left/top/maxWidth`. In Fub nessun template HTML può contenere `style=`: tutti gli stili per-istanza si applicano via `el.style.setProperty("--fb-col", col)` ecc., e in `editors/*` non compaiono mai stringhe `var(--ruolo)`.
2. **Motore di moto e molle (`PLAN-ui/src/svg-barra.js:12-40`, `fub-barre.js:38-63`, `svg-barra.css:2720-2960, 3550-3730`)**:
   - `SVB_SPRINGS`: `bloom: { stiffness: 460, damping: 27 }`, `tile: { stiffness: 560, damping: 31 }`, eseguiti sul campionatore unificato a 480 Hz di `moto/spring.ts` (`sampleSpring` + `animate`), più `SPRINGS.snap` e `SPRINGS.soft`.
   - FLIP orizzontale nei riposizionamenti dei riquadri e delle voci al cambio densità/larghezza/drag via `moto/flip.ts`.
   - Uscite interrompibili (`fb7ExitAnim` -> `closeMore` 120 ms, `closeRib` 115 ms, `closeLibrary` 140 ms): annulla le animazioni correnti sullo stesso elemento, verifica che lo stato logico resti chiuso prima di applicare `hidden = true`, salta a fine corsa istantaneamente se `motionLevel() === "reduced"`.
3. **Pastiglia stile/colore e cambio posizione dock (`PLAN-ui/src/fub-barre.js:330-420`, `svg-barra.css:3877-3972`)**:
   - Pastiglia `.fb7-fav-style` separata da `.fb7-fav-sep` in coda al dock `.pdk`, più fallback `.svb-util-swatch` nella barra alta quando `favOn === false`. Il clic apre il popover compatto stile + selettore lato dock (`sinistra` / `destra` / `basso`) con posizionamento clamped all'area libera.
4. **Riquadri `.fbx`, 4 viste, mazzo `6+1` e guida magnetica (`PLAN-ui/src/fub-barre.js:1650-2600, 2900-3320`, `svg-barra.css:1885-2463, 3446-3606`)**:
   - Supporto nativo per tutte e 4 le viste (`tiles`, `rows`, `icons`, `folder`), auto-fold nel mazzo `6+1` `.v64-folder` (`deckTopItems` 3 bottoni rapidi + mazzo impilato 3 carte `+N` `.v64-deck-more`), e `startBoxResize` + guida magnetica `.fbx-guide` a passi di colonna quando abilitata in modifica/tastiera, nel pieno rispetto della protezione principianti `[data-fb-customizing="true"]`.

## Regole comuni a tutti i compiti

- **Nessun file sopra 1500 righe**: ogni file nuovo resta abbondantemente sotto le 1500 righe; i file già in `.github/scripts/source-size-ceilings.txt` (come `skin/kit.css` 1910, `kit/ribbon/ribbon.ts` 1898, `panels/document.ts` 1934, `host/fake.ts` 2448) non devono crescere.
- **CSP e sanitizzatore CSS**: `node .github/scripts/check-inline-styles.mjs` e `node .github/scripts/check-inline-theme.mjs` sempre verdi; in `theme/scrittoio/` ogni pezzo di pelle ha il suo modulo `anatomia/<pezzo>.ts` con corrispondenza 1:1 tra classi CSS e hook dichiarati, e zero attributi `data-*` orfani in `anatomia.test.ts`.
- **Nessuna sovrapposizione di `Tocca:` per ondata**: max 3 task per ondata; al più 1 task per ondata esegue `theme:generate`; al più 1 task per ondata tocca cataloghi i18n condivisi (`catalog.ts` / `catalog-en.ts` o `catalog-*-barra.ts`).
- **Disposer e race-safety**: ogni listener, `ResizeObserver`, `MutationObserver`, animazione e popover vive dentro `Lifetime` (`ui/lifetime.ts`), con pulizia integrale al cambio scheda/modalità o chiusura del riquadro.
- **Documentazione entro i tetti**: rispettare `check-doc-size.mjs` (150 righe `docs/README.md`, 450 righe architettura/prodotto/mappe, 550 reference) e `check-doc-orphans.mjs`.

---

## T1 · Tipi, persistenza multi-vista e i18n base (`types.ts`, `store.ts`, `catalog-*-barra.ts`)

Perché: fonda il modello dati condiviso, la condivisione dei preferiti tra Semplice e Completo e tutto il vocabolario italiano/inglese base in un solo punto prima delle ondate parallele.
Tocca: `apps/client/src/kit/floating-bar/types.ts` (nuovo), `apps/client/src/kit/floating-bar/store.ts` (nuovo), `apps/client/src/kit/floating-bar/store.test.ts` (nuovo), `apps/client/src/i18n/catalog-it-barra.ts` (nuovo), `apps/client/src/i18n/catalog-en-barra.ts` (nuovo), `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`
Non toccare: `apps/client/src/theme/**`, `apps/client/src/editors/**`, `apps/client/src/moto/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Creare `types.ts` con tutti i tipi pubblici del motore: `EditorBarKey` (`"svg-full" | "svg-simple" | "docx" | "xlsx" | "pdf" | "exv" | "canvas"`), `DockSide` (`"sinistra" | "destra" | "basso"`), `BoxView` (`"tiles" | "rows" | "icons" | "folder"`), `BoxSizeMode` (`"auto" | "open" | "fold"`), `FloatingBarItem`, `FloatingBarBox`, `FloatingBarTab`, `FloatingBarFavorites`, `FloatingBarPreset`, `FloatingBarStyleState`, `FloatingBarAdapter`, `FloatingBarController`, e l'elenco congelato `FB_DATA_ATTRS` con tutti i `dataset` e attributi `data-*` usati da barra, riquadri, dock e Libreria (garantendo che `anatomia.test.ts` non veda mai `data-*` orfani nei task successivi).
2. Creare `store.ts` porting fedele di `FB_STORES`, `fbStore`, `fbSave`, `fbRefreshKind`, `fbSideSync`, `fbCloneTabs`, sanitizzazione schema e limiti (`MAX_FAV_ITEMS = 32`, `MAX_UNDO = 30`), separando la chiave barra (`key`, es. `"svg-full"` vs `"svg-simple"`) dalla chiave preferiti/stile (`favKey`, es. `"svg"` condiviso tra Completo e Semplice!). Persistere su `api.viewState`/`api.setViewState` con cache in memoria e supporto storage iniettaibile per i test senza IPC. Implementare stack `pushUndo` / `popUndo` a 30 passi ed emissione eventi verso le istanze montate sullo stesso `key` o `favKey`.
3. Creare `catalog-it-barra.ts` e `catalog-en-barra.ts` con le chiavi base del motore (`barra.libreria`, `barra.libreria.cerca`, `barra.libreria.vuoto`, `barra.libreria.modi.*`, `barra.libreria.filtri.*`, `barra.libreria.recenti`, `barra.libreria.aggiungi`, `barra.libreria.mostra`, `barra.libreria.personalizza`, `barra.libreria.esci`, `barra.modifica.banner`, `barra.modifica.annulla`, `barra.modifica.ripristina`, `barra.modifica.fine`, `barra.menu.solo_icone`, `barra.menu.con_nomi`, `barra.menu.personalizza`, `barra.menu.nascondi`, `barra.dock.lato.*`, `barra.dock.stile`, `barra.altro`, `barra.riquadro.*`, `barra.preferiti.*`) e registrarli in `catalog.ts` e `catalog-en.ts`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 15–181 (`FB_STORES`, `FB_LIVE`, `fbStore`, `fbSave`, `fbRefreshKind`, `fbSideSync`, `fbGripExtraHtml`, `fbGripAction`).
Casi limite: JSON corrotto o versione ignota in `viewState` (ripristina i preset dell'adattatore senza perdere la sessione); rimozione dell'ultima scheda (impedita, resta almeno 1 scheda); superamento di 32 preferiti (blocco con messaggio chiaro e nessuna corruzione dell'elenco); doppio clic su «Annulla» oltre i 30 passi (stack vuoto gestito in modo pulito).
Fatto quando: `store.ts`, `types.ts` e i cataloghi it/en rispettano `<= 1500` righe; `npx vitest run src/kit/floating-bar/store.test.ts src/i18n/strings.test.ts` verifica sincronia `svg-full`/`svg-simple` su `favKey: "svg"`, undo 30 passi, cap 32 preferiti e parità chiavi IT/EN; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T2 · Molle (`SVB_SPRINGS`), uscite interrompibili e helper di volo (`springs.ts`)

Perché: porta le molle specifiche `v71` (`bloom`, `tile`) e le animazioni di flusso/localizzazione dentro il motore unico di `moto/`, garantendo interrompibilità su WebKitGTK e rispetto automatico di `motionLevel() === "reduced"`.
Tocca: `apps/client/src/kit/floating-bar/springs.ts` (nuovo), `apps/client/src/kit/floating-bar/springs.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/types.ts`, `apps/client/src/moto/**`, `apps/client/src/theme/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Dichiarare `FLOATING_BAR_SPRINGS` con i parametri esatti del prototipo: `bloom: { stiffness: 460, damping: 27 }`, `tile: { stiffness: 560, damping: 31 }`, più riferimento diretto a `SPRINGS.snap` e `SPRINGS.soft` di `moto/spring.ts`. Esporre helper pura `sampleFloatingSpring` sopra `sampleSpring` (campionamento a 480 Hz, zero `linear()`, zero View Transitions).
2. Implementare `exitInterruptible(el, spec, onHidden, lifetime)`: replica fedelmente `fb7ExitAnim` cancellando eventuali WAAPI o `halt(el)` pendenti sullo stesso elemento, applicando il moto d'uscita (`closeMore` 120 ms, `closeRib` 115 ms, `closeLibrary` 140 ms), verificando prima di impostare `el.hidden = true` che una riapertura non abbia annullato l'uscita, e chiudendo istantaneamente senza fotogrammi intermedi quando `motionLevel() === "reduced"`.
3. Implementare `flipHorizontal(items, mutate, lifetime)` sopra `moto/flip.ts` per i cambi densità/larghezza del vassoio, `flyChipToSlot(fromRect, toRect, iconSvg, label, host, lifetime)` (`.fb7-fly-chip`), `animateFlowGhost(el, dir, host, lifetime)` (`.svb-flow-ghost`) e `triggerLocateHalo(el, lifetime)` (`.fb7-locate-halo`), usando esclusivamente `transform`/`opacity` e classi CSS senza mai scrivere attributi `style=""` HTML né `backdrop-filter`.
Dal prototipo: `PLAN-ui/src/svg-barra.js` righe 12–41 (`SVB_SPRINGS`, `svbSamples`, `svbSpring`); `PLAN-ui/src/fub-barre.js` righe 38–63 (`fb7ExitAnim`), 1409–1413, 1810–1850 (`flyChipToDeckSlot`, `animateFlowOut`, `animateFlowIn`), 2489–2494, 3598–3603, 3980–4010 (`locateOnBar`).
Casi limite: riaprire la barra a 40 ms dall'inizio della chiusura (l'uscita precedente viene annullata e non nasconde la barra appena riaperta); `motionLevel() === "reduced"` (stato d'arrivo immediato, durata animazione 0); target smontato durante il volo del chip (teardown pulito dentro `Lifetime`, zero nodi orfani nel DOM).
Fatto quando: `npx vitest run src/kit/floating-bar/springs.test.ts` prova i profili `bloom`/`tile` a 480 Hz, l'interrompibilità `open -> close -> open` senza `hidden = true` spurio, l'istantaneità con `reduced` e la pulizia al `lifetime.close()`; `node .github/scripts/check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T3 · Geometria libera e motore anti-compenetrazioni (`collision.ts`)

Perché: centralizza in un solo calcolatore puro la geometria di tutti i bordi liberi (`getFreeBounds`, `updateLibTop`, posizionamento barra/Libreria/popover/dock su 3 lati) così nessun editor può mai compenetrare testate, formule, margini, bande stato o zoom.
Tocca: `apps/client/src/kit/floating-bar/collision.ts` (nuovo), `apps/client/src/kit/floating-bar/collision.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/types.ts`, `apps/client/src/editors/**`, `apps/client/src/theme/**`
Dipende da: nessuno
Ondata: 1
Cosa fare:
1. Dichiarare i tipi geometrici autonomi (`StageCollisionInput`, `ExclusionRect`, `FreeStageBounds`, `RibbonPlacement`, `PopoverPlacement`, `DockInset`) e implementare `computeFreeBounds(input)`: parte dal rettangolo dello stage dell'editor, sottrae eventuali pannelli laterali visibili (colonna miniature sinistra PDF/SVG, riquadro sorgente/ispettore destro, cassetto margine), applica la riserva laterale destra di `336 px` (Libreria `316 px` + margine `20 px`) quando la Libreria è aperta con area editor `>= 780 px` (passando in overlay centrato o laterale sotto `< 780 px`), e sottrae gli ingombri del dock `.pdk` su `sinistra`/`destra` (`64 px` + aria).
2. Implementare `computeLibraryTop(input)`: misura il bordo inferiore della barra attiva (banner di modifica `.fb7-edit-banner` se visibile, altrimenti `.svb-bar`), tiene conto dell'eventuale banda secondaria visibile (`.dx-bands` DOCX), calcola `--fb7-lib-top` >= `40 px`, e rispetta il margine inferiore per editor (`36 px` su SVG per banda inferiore, `38 px` su XLSX per schede fogli `.xl-tabs` e banda stato, `bottom` stato shell dove presente).
3. Implementare `computeRibbonPlacement(bounds, rule)`: gestisce le 3 modalità (`pinned` centrato nell'area libera a `topRib`, `unpinned` ancorato alla linguetta attiva con clamp rigido a `[bounds.leftMin, bounds.rightMax - width]`, ed eccezione `xlsx` pinned in flusso sopra `.xl-fx` vs unpinned sotto `.xl-fx`), calcolando gli inset di sicurezza da comunicare ai viewport/camere degli editor (`topClearance`, `bottomClearance`, `leftClearance`, `rightClearance`).
4. Implementare `computePopoverPlacement(anchorRect, popSize, freeBounds, dockSide)`: posiziona popup `.svb-more-pop`, menu stile/colore della pastiglia `.fb7-fav-style` e finestre flottanti ribaltandoli verso l'alto/l'interno e limitandone `max-height` (riservando `90 px` quando `dockSide === "basso"` + altezza banda di stato) affinché non siano mai tagliati né finiscano sopra la testata `.pane-head` o sotto `footer.pane-status`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 701–732 (`updateLibTop`, `getFreeBounds`), 2161–2211 (`placeRib`), 1370–1405 (`openMore` `availH` + clamp); `PLAN-ui/src/svg-barra.css` righe 2803–2839, 3992–4000; `PLAN-ui/src/obs-exv.js:8` e `146–150` (`exvRoom`); `PLAN-ui/src/obs-canvas.js:319–326` (`cvFrame`).
Casi limite: pannello split stretto (`418 px`) con dock a sinistra e Libreria aperta (< 780 px, Libreria va in overlay senza azzerare `availW`); XLSX pinned e unpinned con barra della formula ridimensionata; popup aperto da una linguetta vicino al bordo destro o sopra `dock="basso"`; zoom a livello alto con controlli camera nell'angolo.
Fatto quando: `npx vitest run src/kit/floating-bar/collision.test.ts` dimostra assenza matematica di intersezioni fra rettangolo barra, rettangolo Libreria, rettangolo popover, rettangolo dock (tutti e 3 i lati) e rettangoli esclusi a `1280 px`, `800 px`, `779 px`, `418 px` per tutti e 6 i profili; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T4 · Pelle, anatomia e struttura `v71` (barra arrotondata, riquadri `.fbx`, Libreria bianca, dock & collisioni)

Perché: porta l'estetica `v71` approvata e le regole strutturali nella serie Scrittoio in file modulari sotto le 1500 righe, conformi al sanitizzatore `sanitizeThemeCss` e alle invarianti di `anatomia.test.ts`.
Tocca: `apps/client/src/theme/scrittoio/skin/floating-bar.css` (nuovo), `apps/client/src/theme/scrittoio/skin/floating-bar-boxes.css` (nuovo), `apps/client/src/theme/scrittoio/skin/floating-bar-library.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar.ts` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar-boxes.ts` (nuovo), `apps/client/src/theme/scrittoio/anatomia/floating-bar-library.ts` (nuovo), `apps/client/src/theme/scrittoio/structure/floating-bar.css` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/structure/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`, `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`
Non toccare: `apps/client/src/theme/scrittoio/skin/kit.css`, `apps/client/src/theme/scrittoio/skin/draw.css`, `apps/client/src/kit/**`
Dipende da: T1
Ondata: 2
Cosa fare:
1. Creare i 3 fogli di pelle sotto `theme/scrittoio/skin/` (ciascuno <= 1200 righe):
   - `floating-bar.css`: `.svb-bar`, linguette 0 px `.svb-cat`, cursore elastico `.svb-thumb`, utility, `.svb-rib.svb-v64` arrotondata `14px` con `--svb-rib-shadow`, banner `.fb7-edit-banner` + badge `.fb7-undo-cnt`, dock `.pdk`, pastiglia stile `.fb7-fav-style`/`.svb-util-swatch`, popup `.svb-more-pop`, modale `.svb-cust` e fantasmi di flusso/drag.
   - `floating-bar-boxes.css`: riquadri `.fbx`, maniglia `.fbx-h` e drag tilt, dimensioni e viste (`.v64-tile`, `.v64-row`, `.v64-ico`, deck `6+1` `.v64-folder`/`.v64-deck-card`/`.v64-deck-more`), `.fbx-size` + guida magnetica `.fbx-guide`, stack destro `.svb-more-pill[data-stack="on"]` e adattatori visivi `.of-bar[data-fb="on"]`, `.pdv[data-mode="modifica"] .pdv-bar`, `.lv`, `.svv.exv`.
   - `floating-bar-library.css`: `.fb7-library` **bianca in tema chiaro (`background: var(--sheet)`)** e coerente in tema scuro (`--sheet` `#131c16`), categorie aperte `var(--bg-elev)` (`#ffffff` in chiaro), ricerca, segm `.fb7-mode-seg` con thumb `var(--chip)`, filtri `.fb7-filters`, recenti `.fb7-recents`, righe voce + stella/occhio/`+`, CTA piede, `fb7LocateHalo`. Zero `backdrop-filter`; usare solo token ed estensioni ammesse in `THEME_2_VOCABULARY`.
2. Creare `anatomia/floating-bar.ts`, `anatomia/floating-bar-boxes.ts`, `anatomia/floating-bar-library.ts` dichiarando 1:1 tutti gli hook e stati (`cornice`), e registrare i 3 pezzi prima di `fogli-stretti` / `motion` in `skin/order.ts` e `anatomia.ts`. Verificare che ogni selettore `[data-*]` usi soli attributi già censiti in `FB_DATA_ATTRS` di `T1` (`types.ts`).
3. Creare `structure/floating-bar.css` (<= 1100 righe) con tutte le proprietà strutturali (`display`, `position`, `z-index`, `inset/top/left/right/bottom`, `width/height`, `min/max-*`, `padding*`, `margin*`, `flex*`, `grid*`, `gap`, `overflow*`, protezioni `[data-fb-customizing="true"]`, transizione banner `grid-template-rows: 0fr -> 1fr`, padding top `.dx-scroll` `102px`/`84px`, `.svv-msg`/`.lv-msg` `104px`/`88px`, margini workspace `328px` con `.fb7-library` docked, regole 3 lati `.pdk` e clearance inferiore `.svv`/`36px`, `.xl`/`38px`) e registrarlo in `structure/order.ts`.
4. Eseguire `npm run theme:generate && npm run theme:verify`.
Dal prototipo: `PLAN-ui/src/svg-barra.css` righe 1–4734 (in particolare v60–v71 righe 2465–4734).
Casi limite: regola strutturale finita per sbaglio in `skin/` (`gate.test.ts` deve passare in tutte e 4 le varianti light/dark normal/high); selettore CSS con attributo `data-*` non scritto nei `.ts` (`anatomia.test.ts` deve passare con 0 orfani); alto contrasto (confini `--outline` sempre visibili).
Fatto quando: `npm run theme:generate && npm run theme:verify` verdi; `npx vitest run src/theme/scrittoio/anatomia.test.ts src/theme/scrittoio/gate.test.ts src/theme/scrittoio/recipe-cost.test.ts` verdi; tutti i nuovi file <= 1500 righe; nessuna crescita di `skin/kit.css` o `skin/draw.css`.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T5 · Riquadri `.fbx` modulari, 4 viste, mazzo 6+1 e ridimensionamento con guida magnetica (`boxes.ts`)

Perché: incapsula la costruzione e il comportamento dei moduli nella barra fluttuante (`tiles`, `rows`, `icons`, `folder` `6+1`, misure semantiche + resize magnetico opzionale) mantenendo ogni file coeso e testabile da solo.
Tocca: `apps/client/src/kit/floating-bar/boxes.ts` (nuovo), `apps/client/src/kit/floating-bar/boxes.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2
Ondata: 2
Cosa fare:
1. Implementare il costruttore dei riquadri `.fbx`: intestazione `.fbx-h` (maniglia drag + titolo + controlli di personalizzazione visibili solo sotto `[data-fb-customizing="true"]`: selettore misura `.fbx-cust-sz` `auto`/`open`/`fold`, selettore vista `.fbx-cust-vw` `tiles`/`rows`/`icons`/`folder`, duplica/sposta/rimuovi).
2. Implementare il rendering delle 4 viste (`tiles` a griglia/tessere con etichetta o solo icone via `ribLabels`, `rows` a righe compatte 2–3 colonne, `icons` compatte e `folder` / `.v64-folder`) + helper `deckTopItems` e costruzione del mazzo `6+1` (`.v64-deck-top` fino a 3 strumenti frequenti promossi in testa + `.v64-deck-more` pila visiva di 3 tessere con contatore `+N` che apre il popover di cartella con animazione `bloom` di `T2`!).
3. Implementare doppio clic su riquadro in modifica per aprire/chiudere, gestione di focus/roving `ArrowLeft/Right/Home/End` dentro la barra, e supporto completo a `startBoxResize` + guida magnetica `.fbx-guide` a scatti di colonna (sia via puntatore dove attivato dal profilo/impostazione sia via tastiera `Shift+Arrow` in modalità personalizzazione), calcolando la larghezza via CSSOM `setProperty("--fbx-w", ...)`, mai attributi `style=""` HTML.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 1560–1855 (`deckTopItems`, rendering `.v64-folder`, `flyChipToDeckSlot`, viste), 2497–2598 (`startBoxResize`, `.fbx-guide`), 2960–3325 (controlli `.fbx-cust-*`, doppio clic fold).
Casi limite: modulo vuoto o con 1 sola voce; mazzo `6+1` con esattamente 3 vs 4 vs 15 voci (nessun `+0`, promozione dell'ultimo usato senza duplicati); modulo rimosso/nascosto da adattatore (stato disabled con motivo accessibile); cambio lingua live con rilancio etichette senza perdere focus.
Fatto quando: `npx vitest run src/kit/floating-bar/boxes.test.ts` verifica tutte e 4 le viste, il mazzo `6+1` + promozione chip, la protezione controlli fuori da `customizing`, il resize con snap magnetico e `roving` da tastiera; `check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T6 · Dock dei preferiti, pastiglia stile/colore e cambio posizione dock (`favorites.ts`, `dock-swatch.ts`)

Perché: realizza la fascia rapida dei preferiti `.pdk` comune ai 6 editor con la pastiglia compatta di stile e il cambio posizione istantaneo su `sinistra`, `destra` e `basso` senza tagli né sovrapposizioni.
Tocca: `apps/client/src/kit/floating-bar/favorites.ts` (nuovo), `apps/client/src/kit/floating-bar/dock-swatch.ts` (nuovo), `apps/client/src/kit/floating-bar/favorites.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/kit/floating-bar/customize.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T3
Ondata: 2
Cosa fare:
1. Implementare `favorites.ts` (`createFavoritesDock`): gestisce il dock `.pdk.fb-dock` fino a 32 strumenti, pulsanti con icona + opzionale etichetta compatta (`favLabels`), stato attivo sincronizzato col documento corrente, sincronizzazione live via `T1` (`favKey`), menu contestuale rapido (togli dai preferiti, sposta su/giù, mostra/nascondi etichette, personalizza), più pulsante rapido `+` in fondo quando `customizing === true`. Esporre `toggleFavoriteItem(id)` riusabile da Libreria e personalizzazione.
2. Implementare `dock-swatch.ts` (`createDockStyleSwatch`): renderizza la pastiglia compatta di stile `.fb7-fav-style` dopo il separatore `.fb7-fav-sep` in coda al dock `.pdk`, e sincronizza l'eventuale pastiglia speculare `.svb-util-swatch` nella barra alta quando `favOn === false` (dock spento: l'accesso allo stile/posizione dock non sparisce mai!).
3. Popover della pastiglia stile: si apre usando `computePopoverPlacement` di `T3` e l'entrata `bloom` di `T2`; mostra i controlli di stile correnti dichiarati dall'adattatore (colore tratto/testo, riempimento/evidenziazione, spessore/opacità/stile) tramite variabili CSSOM (`--fb-col`, `--fb-fill`) e i 3 pulsanti segmentati di posizione dock (`Sinistra`, `Destra`, `Basso`) con aggiornamento immediato di `data-side` e ricalcolo collisioni `T3`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 330–470 (`.pdk`, `fbMakeOfficeDock`, `.fb7-fav-style`, `.svb-util-swatch`, cambio lato dock `fbSideSync`), `PLAN-ui/src/svg-barra.css` righe 1457–1620, 2818–2830, 3877–3972.
Casi limite: dock nascosto (`favOn: false`) su un editor (`.svb-util-swatch` resta accessibile nella barra superiore e il cambio lato `basso`/`sinistra`/`destra` rimane coerente); cambio lato con finestra stretta (`<= 800 px`) mentre il popover è aperto (il popover si chiude o si riposiziona dentro l'area libera senza restare tagliato); 32 preferiti su schermo basso (`data-side="sinistra"` o `"destra"` abilita scorrimento interno senza invadere la fascia superiore del vassoio pinned!).
Fatto quando: `npx vitest run src/kit/floating-bar/favorites.test.ts` prova aggiunta/rimozione fino al limite 32, fallback `.svb-util-swatch`, popover su tutti e 3 i lati dock senza intersezione coi bordi viewport di `T3`, e zero `style=""` HTML; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T7 · Motore di layout progressivo a 6 stadi, deck auto-fold e FLIP orizzontale (`layout.ts`)

Perché: replica esattamente l'algoritmo progressivo di restringimento e recupero della barra `v71` così che, a qualunque larghezza di finestra o split, ogni strumento resti raggiungibile con zero strabordamenti e transizioni fluide.
Tocca: `apps/client/src/kit/floating-bar/layout.ts` (nuovo), `apps/client/src/kit/floating-bar/layout.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/boxes.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/kit/floating-bar/customize.ts`
Dipende da: T1, T2, T3, T5
Ondata: 3
Cosa fare:
1. Implementare la pipeline `layoutRibbon(ctx)` di `PLAN-ui/src/fub-barre.js:1856-2096`:
   - Calcola `bounds = computeFreeBounds(...)` tramite `T3` e misura i requisiti naturali dei riquadri della linguetta attiva tramite `boxes.ts`.
   - **Stadio 0**: `density = 0` (pieno respiro, etichette complete, viste scelte).
   - **Stadio 1**: `density = 1` poi `density = 2` (compattazione spazi e padding della barra `v64`).
   - **Stadio 2**: compressione etichette (`squeezeLabels`) sui riquadri secondari (`rows` -> `icons`, `tiles` -> tessere compatte).
   - **Stadio 2b**: `autoFold` sui riquadri secondari ampi (`items.length >= 4 && width > 96 px`), trasformandoli temporaneamente in deck `6+1` `.v64-folder` senza toccare la preferenza salvata nello store.
   - **Stadio 3**: spostamento dei riquadri secondari eccedenti nello stack destro `.svb-more-pill[data-stack="on"]` (anteprima max 3 icone + apertura popup `.svb-more-pop` tramite `T2`/`T3`).
   - **Stadio 4**: compressione controllata dei primari e degli aperti (escluso il primo riquadro `first`).
   - **Stadio 5 (recupero)**: al riallargarsi del riquadro o chiudendo la Libreria, ripristina nell'ordine inverso riquadri dallo stack, deck `autoFold`, etichette e densità.
   - **Stadio 6 (emergenza)**: sotto i `340 px` comprime anche un singolo riquadro largo con cap e voce `+N` accessibile nello stack.
2. Applicare FLIP orizzontale (`flipHorizontal` di `T2`) sui riquadri superstiti tra lo stato precedente e quello finale e animare ingresso/uscita dallo stack (`animateFlowGhost` + impulso leggero su `.svb-more-pill`), azzerando subito a fine corsa se `motionLevel() === "reduced"` o se si sta ancora trascinando.
3. Applicare `computeRibbonPlacement` (`T3`) per centrare o ancorare `.svb-rib.svb-v64` con `max-width` dinamico e supporto esplicito `xlsx` in flusso / sotto formula.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 1856–2211 (`layoutRib`, `snapRibGeometry`, `placeRib`, `animateSqueeze`, `animateFlowOut`, `animateFlowIn`).
Casi limite: pannello ridotto progressivamente da `1400 px` a `340 px` e poi riallargato a `1280 px` (ritorna al pixel alla configurazione di stadio 0 senza residui DOM); resize rapido a raffica in 16 ms (coalescing via rAF + nessun ghost appeso); utente apre «Oltre il bordo» mentre il pannello si riallarga e gli elementi tornano sulla barra (il popup si aggiorna o si chiude pulito con `exitInterruptible`).
Fatto quando: `npx vitest run src/kit/floating-bar/layout.test.ts` verifica tutti i 6 stadi di degrado + recupero simmetrico, `autoFold` sopra soglia `items >= 4 && width > 96`, overflow stack `<= 3` icone anteprima e clamp `max-width` entro `FreeStageBounds`; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T8 · Libreria bianca con ricerca, modalità, filtri, recenti, localizzazione e drag (`library.ts`)

Perché: porta la `Libreria` `.fb7-library` esattamente come progettata in `v71` (superficie bianca in tema chiaro, mai grigia; coerente in scuro) con navigazione completa tastiera/mouse, localizzazione visiva e drag diretto sulla barra.
Tocca: `apps/client/src/kit/floating-bar/library.ts` (nuovo), `apps/client/src/kit/floating-bar/library.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/customize.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T3, T4
Ondata: 3
Cosa fare:
1. Implementare il pannello `aside.fb7-library`: superficie ancorata dinamicamente tramite `--fb7-lib-top` calcolato da `computeLibraryTop` (`T3`), larghezza `316 px` in colonna destra con riserva spazio `328 px` sul body dell'editor quando area `>= 780 px` (`data-lib-docked="true"`), oppure pannello overlay (`z-index` corretto da `structure/floating-bar.css`) con chiusura su `Escape` o clic esterno quando `< 780 px`.
2. Popolare tutte le sezioni fedeli al prototipo:
   - Intestazione con conteggio voci totali/filtrate, pulsante «Espandi/Comprimi tutto» e pulsante chiudi `×`.
   - Barra di ricerca `.fb7-lib-search` con pulsante pulisci, focus automatico all'apertura e navigazione da tastiera (`ArrowUp`/`ArrowDown` fra voci visibili, `Enter` attiva/aggiunge, `Escape` svuota prima e chiude al secondo colpo).
   - Controllo segmentato `.fb7-mode-seg` a 3 vie (`Categorie`, `Tutte`, `Altre` con badge numerico delle voci attualmente non esposte sulla barra).
   - Chip filtri rapidi `.fb7-filters` (`Tutti`, `Sulla barra`, `In Libreria`, `Preferiti`).
   - Striscia `Usati di recente` `.fb7-recents` (fino a 5 chip cliccabili/trascinabili, nascosta se vuota).
   - Fisarmoniche di categoria `.fb7-cat` (sfondo `--bg-elev` bianco quando aperta) con striscia anteprima a 7 icone + `+N`, e righe `.fb7-item` con: stella preferito, pulsante occhio `Mostra sulla barra` (apre la scheda giusta sulla barra ed esegue `triggerLocateHalo`), pulsante `+` per aggiungere alla linguetta corrente, e nota `.fb7-edit-note` (visibile solo in modifica) + drag diretto verso barra/linguette/`+`.
   - Piede fisso `.fb7-lib-foot` con CTA `Personalizza la barra` (o `Esci da Modifica barra` se attiva) rispettando il margine inferiore di `T3` (`36 px` SVG, `38 px` XLSX).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 293–324, 3330–4070 (`openLibrary`, `closeLibrary`, `renderLibrary`, `locateOnBar`, `fb7-mode-seg`, `fb7-filters`, `fb7-recents`); `PLAN-ui/src/svg-barra.css` righe 3974–4734.
Casi limite: ricerca senza risultati (mostra stato vuoto onesto con pulsante «Azzera filtri»); viewport che scende sotto `780 px` con Libreria già aperta (commuta dal vivo a overlay senza perdere query/scroll e ripristina quando torna larga); editor con banda stato o linguette in fondo (piede della Libreria mai sovrapposto); verifica stile calcolato in tema chiaro (`--sheet` / `--bg-elev` bianco, mai grigio).
Fatto quando: `npx vitest run src/kit/floating-bar/library.test.ts` prova ricerca, filtri `Categorie`/`Tutte`/`Altre` con badge, toggle preferito, `locateOnBar` + apertura linguetta, navigazione tastiera, soglia `780 px` docked/overlay e teardown completo su `lifetime.close()`; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T9 · Banner di modifica, modale «Personalizza barra» e trascinamenti (`customize.ts`)

Perché: fornisce l'esperienza completa di personalizzazione (protetta dietro attivazione esplicita così chi inizia non sposta niente per sbaglio) con Undo immediato a 30 passi, modale dedicata e drag fluidi di schede, riquadri e comandi.
Tocca: `apps/client/src/kit/floating-bar/customize.ts` (nuovo), `apps/client/src/kit/floating-bar/customize.test.ts` (nuovo)
Non toccare: `apps/client/src/kit/floating-bar/layout.ts`, `apps/client/src/kit/floating-bar/library.ts`, `apps/client/src/theme/**`
Dipende da: T1, T2, T5, T6
Ondata: 3
Cosa fare:
1. Implementare il banner di modifica `.fb7-edit-banner` (attivabile da `Personalizza barra e preferiti…` nel menu presa, dal piede della Libreria o da azione esterna): anima `0fr -> 1fr` su `[data-fb-customizing="true"]`, mostra badge `Modifica barra`, pulsante `Annulla` con contatore `.fb7-undo-cnt` legato a `T1`, pulsante `Ripristina` (con richiesta conferma o passo Undo recuperabile, nessun dato perso per sbaglio) e pulsante `Fine`.
2. Implementare i 4 percorsi di drag & drop attivi **solo quando `customizing === true`**:
   - Drag dei riquadri `.fbx` dalla presa `.fbx-h` con inclinazione fluida via `requestAnimationFrame` + FLIP dei fratelli durante l'inserimento nella barra o spostamento in un'altra scheda / nuova scheda `.svb-add-tab`.
   - Drag delle singole voci dentro lo stesso riquadro, fra riquadri diversi, sopra una linguetta chiusa (apertura a molla dopo `spring-hold` 380 ms), sopra un riquadro piegato (`380 ms` hold), sopra il vassoio esterno `.svb-fav-tray` (se il dock è spento) o `.svb-more-tray`, e riordino/rimozione dal dock `.pdk`.
   - Drag per riordinare le linguette nella testata `.svb-cats`.
   - Ricezione di categorie/riquadri/voci trascinati dalla `Libreria` (`library.ts`).
3. Implementare la modale/dialogo `.svb-cust` (`Personalizza barra e preferiti`) conforme a focus-trap/Escape/chiusura sicura e le voci aggiuntive del menu presa (`getGripExtraItems`, `handleGripAction`: `Solo icone`/`Con nomi`, `Personalizza barra e preferiti…`, `Nascondi barra`).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 161–181 (`fbGripExtraHtml`, `fbGripAction`), 2220–2485 (`setCustomizing`, `.fb7-edit-banner`), 2600–2950 (`startBoxDrag`, `maybeStartItemDrag`, `startTabDrag`, `spring-hold` 380 ms, `.svb-fav-tray`, `.svb-more-tray`), 3150–3329 (`openCust`).
Casi limite: clic accidentale o trascinamento mentre `customizing === false` (nessun drag parte mai: protezione principianti); rilascio di un drag con `Escape` a metà corsa (annulla il trascinamento senza mutare lo store); `Annulla` dopo rimozione di una linguetta o spostamento di un riquadro (ripristina stato e linguetta attiva); chiusura improvvisa del riquadro durante un drag (teardown listener puntatore garantito da `Lifetime`).
Fatto quando: `npx vitest run src/kit/floating-bar/customize.test.ts` verifica blocco totale dei drag con `customizing=false`, attivazione banner + undo 30 passi, `spring-hold` 380 ms, riordino linguette/riquadri/voci, modale `.svb-cust` e menu presa; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T10 · Assemblatore unificato `mountFloatingBar`, testata linguette e ciclo di vita (`mount.ts`, `index.ts`)

Perché: cuce insieme store, molle, collisioni, riquadri, dock/pastiglia, layout progressivo, Libreria e personalizzazione in un solo componente montabile con ciclo di vita `Lifetime` pulito.
Tocca: `apps/client/src/kit/floating-bar/mount.ts` (nuovo), `apps/client/src/kit/floating-bar/index.ts` (nuovo), `apps/client/src/kit/floating-bar/mount.test.ts` (nuovo)
Non toccare: `apps/client/src/i18n/**`, `apps/client/src/theme/**`, `apps/client/src/editors/**`
Dipende da: T4, T5, T6, T7, T8, T9
Ondata: 4
Cosa fare:
1. Implementare `mountFloatingBar(adapter, deps)` in `mount.ts`: costruisce l'albero DOM (`svb-root` con `.svb-bar`, `.svb-cats[role=tablist]` + `.svb-thumb` animato con `snap`, `.svb-add-tab`, `.svb-util`, separatori `sepA`/`sepB`, `favBtn`, `.svb-util-swatch`, `.svb-lib-btn` `Libreria`, banner `.fb7-edit-banner`, ripiano `.svb-rib.svb-v64`, stack `.svb-more-pill`, dock `.pdk.fb-dock` + `.fb7-fav-style`, `aside.fb7-library`) rispettando `aria-*`, tastiera (`Ctrl+F1`, `Alt` suggerimenti dove applicabili, frecce su `tablist`, `Escape`) e **zero `style=""` HTML** (solo `style.setProperty(...)`).
2. Collegare gli osservatori `ResizeObserver` sull'host dell'editor e sugli ingombri esterni (`extraExclusions` passate dall'adattatore, es. `.xl-fx`, `.dx-bands`, `.draw-arrange`, ispettore, divisori split) affinché ogni resize o toggle di pannello riesegua in rAF `updateLibTop`, `layoutRibbon` e notifica `onInsetsChange` al motore ospite.
3. Gestire l'apertura/chiusura della barra (`pinned` vs `unpinned`: in `unpinned`, il clic su una scheda apre `.svb-rib.svb-v64` ancorato, il clic su canvas/secondo clic sulla stessa scheda lo richiude con `exitInterruptible` 115 ms; in `pinned`, resta aperta centrata sull'area libera). Esporre su `index.ts` l'API pulita (`mountFloatingBar`, tipi pubblici e utilità per i 6 adattatori) e registrare l'eventuale teardown in `Lifetime`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 188–700, 1200–1560 (`fubBarraMount`, `placeThumb`, `openRib`, `closeRib`, `setPinned`, `update`, `destroy`).
Casi limite: smontaggio rapido prima dello scadere di un timer `rAF`/`exitInterruptible` (nessuna eccezione su nodo disconnesso); cambio lingua runtime (`onLanguage` rilancia etichette barra/Libreria/tooltip senza resettare lo stato aperto); due editor montati in split affiancati (`svg-full` a sinistra, `docx` a destra) dove il cambio preferiti dell'uno non contamina l'altro mentre due `svg-full`/`svg-simple` condividono il dock.
Fatto quando: `npx vitest run src/kit/floating-bar/mount.test.ts` prova montaggio completo, pin/unpin con uscita interrompibile, `.svb-thumb`, split multipli e zero listener residui dopo `destroy()`; `check-inline-styles.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T11 · Stringhe i18n it/en complete per i 6 adattatori e comandi barra

Perché: fornisce in un unico task dedicato tutte le etichette, suggerimenti e descrizioni IT/EN dei moduli, strumenti e opzioni dei 6 adattatori (`svg`, `docx`/`odt`, `xlsx`/`ods`, `pdf`, `exv`, `canvas`), permettendo alle due ondate successive di montare 3 adattatori per volta senza mai confliggere su `catalog-*-barra.ts`.
Tocca: `apps/client/src/i18n/catalog-it-barra.ts`, `apps/client/src/i18n/catalog-en-barra.ts`, `apps/client/src/i18n/strings.test.ts`
Non toccare: `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`, `apps/client/src/kit/**`, `apps/client/src/editors/**`
Dipende da: T1
Ondata: 4
Cosa fare:
1. Censire dai file `PLAN-ui/src/svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `obs-exv.js`, `obs-canvas.js` e `fub-barre.js:4340-4926` ogni nome di linguetta, titolo di riquadro, nome strumento, opzione stile e descrizione ricerca Libreria per tutti e 6 gli editor.
2. Aggiungere in `catalog-it-barra.ts` e `catalog-en-barra.ts` tutte le chiavi raggruppate per prefisso (`barra.svg.*`, `barra.docx.*`, `barra.xlsx.*`, `barra.pdf.*`, `barra.exv.*`, `barra.canvas.*`), mantenendo l'italiano naturale della shell di Fub (`CLAUDE.md`, `lexicon.ts` / `gergo.ts`) e traduzioni inglesi complete.
3. Assicurare che `strings.test.ts` (inclusi controlli di gergo e completezza chiavi IT=EN) resti verde al 100% senza superare il tetto righe di ciascun file catalogo (< 1500 righe per file).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4342–4926; `PLAN-ui/src/svg-barra.js`, `docx-bar.js`, `xlsx-bar.js`, `pdf-tools.js`, `obs-exv.js`, `obs-canvas.js`.
Casi limite: chiavi duplicate tra editor (prefissi rigidi per editor e chiavi comuni in `barra.*`); parole vietate dal controllo `gergo.test.ts` o termini inglesi in italiano (`lexicon.ts`); parametri `{n}` o `{tool}` incoerenti fra IT ed EN.
Fatto quando: `npx vitest run src/i18n/strings.test.ts src/i18n/gergo.test.ts src/i18n/fubdraw.test.ts` tutto verde; `catalog-it-barra.ts` e `catalog-en-barra.ts` ciascuno <= 1500 righe; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T12 · Ponte e contratto superficie Excalidraw (`exv`) nello strato spaziale

Perché: prepara il contratto tipizzato tra il motore barra unificata `exv` e una superficie Excalidraw reale o simulata in `editors/spatial/`, senza toccare ancora `modes.ts` o la persistenza su disco, in modo da sbloccare l'adattatore completo in Ondata 6.
Tocca: `apps/client/src/editors/spatial/exv-host.ts` (nuovo), `apps/client/src/editors/spatial/exv-host.test.ts` (nuovo)
Non toccare: `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/modes.ts`, `apps/client/src/editors/spatial/import/**`
Dipende da: T1, T3
Ondata: 4
Cosa fare:
1. Definire in `exv-host.ts` il contratto `ExvToolId` (`"select" | "hand" | "rectangle" | "diamond" | "ellipse" | "arrow" | "line" | "freedraw" | "text" | "eraser"`), `ExvStyleState` (`stroke`, `bg`, `fill`, `strokeWidth`, `strokeStyle`, `roughness`, `opacity`, `fontSize`, `fontFamily`, `align`, `round`, `startArrowhead`, `endArrowhead`), `ExvSurfaceHost` (lettura/scrittura strumento attivo, blocco strumento, proprietà stile, comandi allinea/ordina/raggruppa/lucchetto, cronologia undo/redo, zoom `MIN=0.1`..`MAX=30`/presets/fit, toggle split sorgente, avvisi e callback di layout).
2. Definire le costanti fedeli di `obs-exv.js`: `EXV_METRICS` (`MIN: 0.1`, `MAX: 30`, `PAD: 28`, `DOCK: 64`), `EXV_STROKE_SWATCHES`, `EXV_BG_SWATCHES`, `EXV_KEY_SHORTCUTS` (`v/1..e/0`), più l'helper `computeExvRoomBounds(containerRect, freeBounds, dockSide, splitOpen)` su `T3` per garantire zero sovrapposizione con lo split `.exv-src`, la nota `.svv-msg`, il popup zoom `.pdv-zp` e i 3 lati dock.
3. Fornire un host di memoria `createMemoryExvHost(initial)` usabile sia nei test che dalla scena harness di banco.
Dal prototipo: `PLAN-ui/src/obs-exv.js` righe 8–30 (`EXV`, `EXV_TOOLS`, `EXV_KEYS`, `EXV_STROKE`, `EXV_BG`), 146–170 (`exvRoom`).
Casi limite: cambio tool da scorciatoia quando si sta editando testo (`textarea.exv-type` attiva -> non ruba i tasti `1..8/v/r/t`); apertura in scheda compatta `card = true` (niente pulsante split sorgente, barra scheda con `Fatto` e `Apri accanto` tenuta distinta); `stroke` o `bg` personalizzato fuori dalla tavolozza base preservato nella pastiglia stile.
Fatto quando: `npx vitest run src/editors/spatial/exv-host.test.ts` verifica shortcut map, limiti zoom, mutazioni stile/tool e `computeExvRoomBounds` su split + 3 lati dock; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T13 · Adattatore `svg` (Disegno Completo e Semplice) con preferiti condivisi e zero compenetrazioni

Perché: collega l'editor dei disegni SVG (sia spazio Completo con i suoi 14 moduli su 4 linguette, sia spazio Semplice con 5 moduli su 2 linguette, condividendo dock e preferiti tramite `favKey: "svg"`) eliminando compenetrazioni con colonna, opzioni, barra selezione `.draw-arrange`, miniature, sorgente e banda inferiore.
Tocca: `apps/client/src/editors/spatial/floating-bar-svg.ts` (nuovo), `apps/client/src/editors/spatial/floating-bar-svg.test.ts` (nuovo), `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/tools/editor.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/rail.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/workspace.ts`, `apps/client/src/editors/spatial/tools/editor/chrome/pen-options.ts`
Non toccare: `apps/client/src/editors/spatial/modes.ts`, `apps/client/src/editors/spatial/exv-host.ts`, `apps/client/src/editors/rich/**`, `apps/client/src/editors/grid/**`
Dipende da: T10, T11
Ondata: 5
Cosa fare:
1. Implementare `mountSvgFloatingBar` in `floating-bar-svg.ts` con due configurazioni adattatore: `svg-full` (4 linguette predefinite + tutti i 14 moduli: Disegna, Forme, Tratto, Colore, Testo, Disponi, Allinea, Livelli, Effetti/Maschere, Vista/Griglia/Righelli, Esporta/Risorse, Simboli/Tavole, Ripetizioni/Connettori) e `svg-simple` (2 linguette compatte + 5 moduli essenziali), entrambi con **`favKey: "svg"`**!
2. Mappare ogni voce ai comandi reali di `DrawEditor` / `DISEGNO_COMPLETO` e della penna (`pen-options.ts`, `rail.ts`, `workspace.ts`), sostituendo il vecchio vassoio piatto superiore (accordo `piano/cornice-disegno` `T6`) mantenendo astuccio/inchiostro e ispettore coerenti, e aggiornando la pastiglia stile `.fb7-fav-style` con colore tratto, riempimento e spessore della selezione o strumento corrente. In modalità scheda compatta (`context.compact`) lasciare pulito l'embedding rispettando `CARD_WORKSPACE`.
3. Anti-sovrapposizioni SVG: registrare in `collision.ts` pannello miniature/ispettore, split sorgente `.svs`, banda stato in basso (`bottomClearance: 36 px` su Libreria per banda Semplice/Completo + stato), riposizionare dinamicamente `.draw-arrange` e `.svz-opts`/barra contestuale **sotto** `topClearance` (`topRib` quando pinned) e fuori dai bordi laterali della Libreria/dock su tutti e 3 i lati (`sinistra`/`destra`/`basso`) e su `<= 800 px`. Non scrivere mai `var(--ruolo` nei sorgenti TS (`check-inline-theme.mjs`).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4342–4475 (`fbAttachSvg`); `PLAN-ui/src/svg-barra.js` righe 1–238 (`SVB_DEFAULTS`, `SVB_FULL_TO_SIMPLE`, `SVB_SIMPLE_TO_FULL`, `svbCatalog`, `svbBandWhat`); `PLAN-ui/src/svg-barra.css` righe 2803–2839, 3992–4000.
Casi limite: passaggio dal vivo `Completo <-> Semplice` (rimonta o scambia adapter mantenendo intatti i preferiti `favKey: "svg"`, lo stato della Libreria e il lato dock); documento SVG estraneo o in sola lettura (comandi che modificano il file restano disabilitati con ragione leggibile, barra zoom/lettura resta usabile); apertura split `.svs` con Libreria aperta a 900 px (`getFreeBounds` stringe lo spazio utile senza tagliare `.svb-rib`).
Fatto quando: `npx vitest run src/editors/spatial/floating-bar-svg.test.ts src/drawing.e2e.test.ts` prova Completo/Semplice, condivisione preferiti `favKey: "svg"`, pastiglia stile, riposizionamento `.draw-arrange`/opzioni senza compenetrazioni su 3 lati dock e switch Completo<->Semplice; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T14 · Adattatore `docx`/`odt` (Videoscrittura) con inchiostro, banda e zero compenetrazioni

Perché: porta la barra fluttuante `v71`, i mazzi `6+1`, la Libreria bianca e il dock preferiti con pastiglia stile sui documenti di videoscrittura `.docx`/`.odt`/`.rtf`, integrandosi con le bande `.dx-bands`, la barra di stato, i commenti a margine e le opzioni inchiostro senza compenetrazioni.
Tocca: `apps/client/src/editors/rich/floating-bar-docx.ts` (nuovo), `apps/client/src/editors/rich/floating-bar-docx.test.ts` (nuovo), `apps/client/src/editors/rich/surface.ts`, `apps/client/src/editors/rich/ribbon.ts`, `apps/client/src/editors/rich/ink.ts`, `apps/client/src/editors/rich/panels.ts`, `apps/client/src/editors/rich/status.ts`
Non toccare: `apps/client/src/editors/spatial/**`, `apps/client/src/editors/grid/**`, `apps/client/src/kit/floating-bar/**`
Dipende da: T10, T11
Ondata: 5
Cosa fare:
1. Implementare `mountDocxFloatingBar` in `floating-bar-docx.ts` collegando tutti i comandi reali di `RichEngine` / `RICH_ACTION_IDS` (Home, Inserisci, Layout, Revisione, Visualizza, Tabella contestuale, Disegna/Inchiostro sopra `rich/ink.ts` e compatibile con `kit/pen-case` di `cornice-pdf` quando presente, come previsto da `cornice-office` `T27`/`T30`), montando il dock `.pdk.fb-dock` e la pastiglia stile `.fb7-fav-style` (colore testo, evidenziatore, stile/colore penna inchiostro) con le porte di `rich/panels.ts` (popover colore, tabella, nota, link, spaziatura).
2. Integrare `rich/ribbon.ts` e `rich/surface.ts` in modo che la vista `Pagina` / `Scrittura` monti la barra unificata `v71`, gestisca correttamente la sola lettura (`.rtf` o documento bloccato: comandi di scrittura spenti col motivo, Trova/Zoom/Commenti accesi) e la modalità scheda compatta (`context.compact`).
3. Anti-sovrapposizioni DOCX: collegare `computeLibraryTop` alla presenza della banda `.dx-bands` (trova e sostituisci / banner revisione / stato lettura), applicare dinamicamente `padding-top` di sicurezza su `.dx-scroll` (`102 px` con nomi, `84 px` solo icone quando `pinned === true`, `16 px` se `unpinned`) e spostare `.dx-scroll` / pagina a sinistra di `328 px` quando la Libreria è docked (`>= 780 px`); evitare intersezioni tra popover di `panels.ts`, barra di stato, commenti a margine e `dock="basso"`/`"sinistra"`/`"destra"`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4494–4610 (`fbAttachOffice` ramo `docx`, `fbMakeOfficeDock`), `PLAN-ui/src/docx-bar.js` righe 1–241, `PLAN-ui/src/svg-barra.css` righe 1457–1560, 2803–2839.
Casi limite: documento danneggiato (`data-broken`) o sola lettura `.rtf` (nasconde barra/Libreria dove inerte, non mostra fantasmi); cursore entra ed esce da una tabella (schede/moduli contestuali appaiono e scompaiono senza saltare il contenuto sottostante); `Trova e sostituisci` (`.rich-findbar` / `.dx-bands`) aperto sotto la barra (`.fb7-library` scende di `--fb7-lib-top` sotto la banda, zero sovrapposizioni!).
Fatto quando: `npx vitest run src/editors/rich/floating-bar-docx.test.ts src/editors/rich/ribbon.test.ts src/editors/rich/surface.test.ts` verifica comandi reali, deck `6+1`, dock 3 lati, pastiglia stile, gestione `.dx-bands` / `.dx-scroll` e stato sola lettura; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T15 · Adattatore `xlsx`/`ods` (Fogli di calcolo) con flusso formula bar e zero compenetrazioni

Perché: porta la barra fluttuante `v71` e la `Libreria` bianca nei fogli di calcolo preservando l'ordine naturale della barra della formula `.xl-fx`, le linguette dei fogli `.xl-tabs` in basso e l'intera operatività di `GridEngine` e `GridCommands` senza sovrapposizioni.
Tocca: `apps/client/src/editors/grid/floating-bar-xlsx.ts` (nuovo), `apps/client/src/editors/grid/floating-bar-xlsx.test.ts` (nuovo), `apps/client/src/editors/grid/ribbon/ribbon.ts`, `apps/client/src/editors/grid/ribbon/tabs.ts`, `apps/client/src/editors/grid/engine.ts`, `apps/client/src/editors/grid/engine-sheets.ts`
Non toccare: `apps/client/src/editors/spatial/**`, `apps/client/src/editors/rich/**`, `apps/client/src/kit/ribbon/ribbon.ts`
Dipende da: T10, T11
Ondata: 5
Cosa fare:
1. Implementare `mountXlsxFloatingBar` in `floating-bar-xlsx.ts` mappando i gruppi/comandi di `grid/ribbon/tabs.ts`, `palette.ts` e `GridEngine.command` nel formato `FloatingBarTab` / `FloatingBarBox` (`xlTabs`, `xlDockPresets`), montando il dock `.pdk.fb-dock` e la pastiglia stile `.fb7-fav-style` (colore riempimento cella, colore testo cella, stile bordi/formato rapido).
2. Adattare il montaggio in `grid/ribbon/ribbon.ts` & `grid/engine.ts` lasciando invariati `kit/ribbon/ribbon.ts` (che ha tetto in `source-size-ceilings.txt` e serve altri contesti) e i contratti bytes verso `fub-format-xlsx`.
3. **Regole specifiche zero-compenetrazioni XLSX** (`fub-barre.js` 2170–2200 & `svg-barra.css` 2810–2817, 3992–4000):
   - Quando `pinned === true`: `.svb-rib.svb-v64` resta in flusso (`data-xlsx-pinned="true"`) immediatamente **sopra** la barra della formula `.xl-fx` senza coprire né `.xl-fx` né l'intestazione colonne A/B/C.
   - Quando `pinned === false` e l'utente apre temporaneamente una scheda: `.svb-rib.svb-v64` fluttua **sotto** `.xl-fx` (`bottom` della `.xl-fx + 4 px`) così è sempre possibile vedere/modificare la formula attiva.
   - Quando la Libreria è docked (`>= 780 px`), sia `.xl-fx` sia `.xl-body` ricevono `margin-right: 328 px`, e `.fb7-library` ha `bottom clear: 38 px` affinché la striscia `.xl-tabs` dei fogli e le statistiche in basso (somma/media + stato) non siano mai coperte su nessuno dei 3 lati dock (`sinistra`, `destra`, `basso`).
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 2170–2205, 4611–4714 (`fbAttachOffice` ramo `xlsx`); `PLAN-ui/src/xlsx-bar.js` righe 1–110; `PLAN-ui/src/svg-barra.css` righe 2810–2817, 3992–4000.
Casi limite: modifica di una formula in `.xl-fx` con barra `unpinned` che si chiude o apre (il focus in `.xl-fx` e il cursore della cella non si perdono); selezione su tabella strutturata (scheda contestuale Tabella compare e scompare senza riordinare gli altri preferiti); `dock="basso"` con striscia fogli `.xl-tabs` in fondo (il dock sta sopra `.xl-tabs` + `footer.pane-status`, mai sopra le etichette foglio!); foglio largo in split a `<= 780 px`.
Fatto quando: `npx vitest run src/editors/grid/floating-bar-xlsx.test.ts src/editors/grid/ribbon/ribbon.test.ts` prova i due modi pinned (sopra `.xl-fx`) vs unpinned (sotto `.xl-fx`), la riserva `38 px` per `.xl-tabs`, la Libreria docked su `.xl-fx`+`.xl-body`, e i 3 lati dock senza sovrapposizioni; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T16 · Adattatore `pdf` (Visore e Annotazioni) con dock 3 lati, zoom popup e zero compenetrazioni

Perché: unifica visore PDF e annotazioni `.fubann` sotto la barra `v71`, la `Libreria` bianca e il dock a 3 lati con pastiglia stile e raccordo con l'astuccio condiviso, senza mai coprire miniature laterali, pagine PDF, popover zoom né banda di stato.
Tocca: `apps/client/src/editors/media/floating-bar-pdf.ts` (nuovo), `apps/client/src/editors/media/floating-bar-pdf.test.ts` (nuovo), `apps/client/src/editors/media/pdf-view.ts`, `apps/client/src/editors/media/media-surface.ts`, `apps/client/src/editors/media/zoom-view.ts`
Non toccare: `apps/client/src/editors/media/pdf-annotations.ts`, `apps/client/src/editors/spatial/**`, `apps/client/src/kit/floating-bar/**`
Dipende da: T10, T11
Ondata: 6
Cosa fare:
1. Implementare `mountPdfFloatingBar` in `floating-bar-pdf.ts` collegando strumenti di navigazione/lettura/ricerca/rotazione/adatta di `pdf-view.ts`, le azioni annotazione (penna, evidenziatore, copertura/rettangolo, testo/nota, gomma, lazo, selezione — progettate per agganciarsi in modo pulito a `kit/pen-case/` di `piano/cornice-pdf` quando disponibile), il dock `.pdk.fb-dock` e la pastiglia stile `.fb7-fav-style` (colore penna/evidenziatore, spessore, opacità e cambio lato dock `sinistra`/`destra`/`basso`).
2. Aggiornare `pdf-view.ts`, `media-surface.ts` e `zoom-view.ts` in modo coerente per ospitare la barra unificata in modalità annotazione e di lettura (nascondendo gli strumenti di modifica dove in sola lettura o senza feature `draw` abilitata, tenendo comunque pulita la barra/controlli di navigazione e zoom).
3. Anti-sovrapposizioni PDF (`pdvSized` + `collision.ts`):
   - `getFreeBounds()` esclude la colonna sinistra miniature/indice (`.pdf-thumbs`/outline) quando aperta e la riserva destra della `Libreria` docked (`>= 780 px`).
   - Il ricalcolo pagina/viewport `pdvSized` applica gli inset di sicurezza restituiti dal motore (`topClearance` barra pinned + `dock` `sinistra`/`destra`/`basso` `64 px`), così il bottone «Adatta alla larghezza» / «Adatta alla pagina» centra il PDF nell'area realmente libera e nessun pollice di testo o badge pagina viene mai nascosto sotto il dock o la barra.
   - Il popup zoom `.pdv-zp` e i menu contestuali vengono posizionati con `computePopoverPlacement` evitando dock `basso`, barra in alto e banda di stato inferiore.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4717–4797 (`fbAttachPdf`), `PLAN-ui/src/pdf-tools.js` righe 1–687, `PLAN-ui/src/pdf.css` righe 1–240.
Casi limite: PDF in solo visore vs PDF con `.fubann` annotabile vs `#page=N` da link (mantiene pagina richiesta durante remount barra); `dock="sinistra"` con colonna miniature PDF aperta (dock si posiziona all'interno dello stage a destra della colonna miniature senza coprirle!); `<= 800 px` con Libreria overlay e popup zoom aperto.
Fatto quando: `npx vitest run src/editors/media/floating-bar-pdf.test.ts src/editors/media/pdf-view.test.ts src/editors/media/zoom-view.test.ts` prova fit pagina/larghezza con inset dock 3 lati + miniature + Libreria, pastiglia stile, popup zoom senza tagli e modalità sola lettura; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T17 · Adattatore `exv` (Excalidraw) con 6 moduli nativi, pastiglia stile e zero compenetrazioni

Perché: porta l'adattatore completo di Excalidraw (`v71`) dal prototipo nell'app vera sopra il contratto `exv-host.ts`, con i suoi 6 moduli nativi, tasti rapidi, pastiglia stile dedicata e posizionamento sicuro con split sorgente e scheda in nota.
Tocca: `apps/client/src/editors/spatial/floating-bar-exv.ts` (nuovo), `apps/client/src/editors/spatial/floating-bar-exv.test.ts` (nuovo), `apps/client/src/editors/spatial/exv-surface.ts` (nuovo), `apps/client/src/editors/spatial/modes.ts`
Non toccare: `apps/client/src/editors/spatial/floating-bar-svg.ts`, `apps/client/src/editors/spatial/surface.ts`, `apps/client/src/editors/spatial/import/**`
Dipende da: T10, T11, T12
Ondata: 6
Cosa fare:
1. Implementare `mountExvFloatingBar` in `floating-bar-exv.ts` fedele a `fbAttachExv` e `obs-exv.js`:
   - 6 moduli/riquadri completi in 2+ linguette e catalogo completo in `Libreria`: Strumenti base (`Scegli`, `Mano`, `Disegno a mano`, `Gomma`), Forme & Frecce (`Rettangolo`, `Rombo`, `Ellisse`, `Freccia`, `Linea`), Testo & Allineamento (`Testo`, allinea/distribuisci), Tratto & Aspetto (`Colore tratto`, `Sfondo`, `Riempimento` a tratteggio/incrociato/pieno, `Spessore`, `Tratteggio`, `Sbozzato/Sloppiness`, `Opacità`, `Carattere/Taglia/Allinea testo`, `Punte frecce`), Azioni (`Duplica`, `Raggruppa`, `Blocca`, `Porta avanti/indietro`, `Elimina`), Vista (`Zoom -/%/+`, `Adatta`).
   - Pastiglia stile `.fb7-fav-style` specifica per Excalidraw (preview tratto+sfondo+riempimento e popup completo rapido + cambio lato dock).
2. Implementare `exv-surface.ts` (`mountExvSurface(context, host)`) conforme a `EditorSurface` di `editors/core/registry.ts` (modalità `draw` / `read` / `source` definite in `modes.ts` senza alterare i profili `vector`/`pdf` esistenti): integra la barra `v71`, `computeExvRoomBounds` di `T12` per calcolare i margini stage verso dock 3 lati, split sorgente `.exv-src`, scheda `.exv-card` e avviso `.svv-msg` (`top: 104px`/`88px`), e i collegamenti tasti `V/1..E/0`.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4800–4873 (`fbAttachExv`), `PLAN-ui/src/obs-exv.js` righe 1–1133, `PLAN-ui/src/obs-exv.css` righe 1–67.
Casi limite: apertura come scheda compatta dentro una nota (`exv-card` -> nasconde split e adatta i margini senza tagliare `Fatto`); apertura pannello sorgente `.exv-src` accanto con Libreria aperta a 900 px (`getFreeBounds` riduce la barra prima ancora che tocchi lo split); inserimento testo su tela (`textarea.exv-type` attiva -> scorciatoie `1..0` disattive); tema chiaro vs tema scuro (Libreria bianca in chiaro, foglio adattato senza perdere leggibilità).
Fatto quando: `npx vitest run src/editors/spatial/floating-bar-exv.test.ts src/editors/core/registry.test.ts` verifica i 6 moduli `exv`, la pastiglia stile Excalidraw, l'interazione `exvRoom` su split + scheda + 3 lati dock e i tasti `V/1..E/0`; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T18 · Adattatore `canvas` (Lavagna Semplice/Completo) con inchiostro, barra selezione e zero compenetrazioni

Perché: porta la barra `v71`, la `Libreria` bianca e il dock rapidi con pastiglia stile sulla Lavagna `.canvas`, armonizzando colonna strumenti, barra opzioni, inchiostro, navigatore in basso a destra, schede in scrittura e barra della selezione flottante senza sovrapposizioni.
Tocca: `apps/client/src/editors/canvas/floating-bar-canvas.ts` (nuovo), `apps/client/src/editors/canvas/floating-bar-canvas.test.ts` (nuovo), `apps/client/src/editors/canvas/surface.ts`, `apps/client/src/editors/canvas/chrome/rail.ts`, `apps/client/src/editors/canvas/chrome/options.ts`, `apps/client/src/editors/canvas/chrome/selection-bar.ts`, `apps/client/src/editors/canvas/chrome/workspace.ts`
Non toccare: `apps/client/src/editors/canvas/chrome/inspector.ts`, `apps/client/src/editors/spatial/**`, `apps/client/src/kit/floating-bar/**`
Dipende da: T10, T11
Ondata: 6
Cosa fare:
1. Implementare `mountCanvasFloatingBar` in `floating-bar-canvas.ts` collegando i comandi reali di `CanvasEngine` (`CANVAS_TOOL_IDS`, aggiungi scheda testo/nota/file/gruppo, allinea/distribuisci, raggruppa, colore scheda & tratti `JSON_CANVAS_COLORS`/`NOTE_COLORS`/`INK_PALETTE`, spessori inchiostro, righello, griglia/aggancio, fit/zoom, spazio Semplice/Completo e «Il dito scrive»), montando `.pdk.fb-dock` e `.fb7-fav-style` (colore scheda o inchiostro corrente + cambio lato dock `sinistra`/`destra`/`basso`).
2. Aggiornare `canvas/surface.ts`, `rail.ts`, `options.ts`, `selection-bar.ts` e `workspace.ts`: in modalità cornice con barra unificata, sostituire la barra doppia/fissa con la barra arrotondata `v71` rispettando `context.compact` (nella scheda dentro nota resta la vista compatta pulita come da regola di `surface.ts:203`).
3. Anti-sovrapposizioni Lavagna (`cvFrame` + `collision.ts`):
   - Quando l'utente seleziona schede o tratti col lazo, `selectionBarPlace` in `selection-bar.ts` riceve gli inset liberi da `collision.ts` (`topClearance` barra pinned + `dock` 3 lati + `Libreria` 328 px) così la barra della selezione non si incastra mai sotto la barra in alto, sotto il dock o sotto la Libreria!
   - Il navigatore in basso a destra (`chrome/navigator.ts`) e gli avvisi `.lv-msg` (`top: 104px`/`88px`) restano fuori dal dock `destra`/`basso` e dalla Libreria (`bottomClearance` + `margin-right: 328px` su `.lv-body`).
   - Quando una scheda live apre l'editor interno di testo/formula (`writing`), la barra contestuale o la scheda stessa resta pienamente visibile senza essere coperta dalla barra superiore.
Dal prototipo: `PLAN-ui/src/fub-barre.js` righe 4876–4925 (`fbAttachCanvas`), `PLAN-ui/src/obs-canvas.js` righe 1–968 (`lvDockPresets`, `cvFrame`), `PLAN-ui/src/obs-canvas.css` righe 1–220; `PLAN-ui/src/svg-barra.css` righe 2803–2839.
Casi limite: lavagna vuota (CTA centrale centrata sull'area realmente libera rispetto a barra/dock/Libreria); scrittura in scheda live (scorciatoie della barra non rubano i tasti mentre il cursore sta nella scheda); `dock="destra"` con ispettore della lavagna aperto (il dock rientra a sinistra dell'ispettore tramite `getFreeBounds`, mai sopra l'ispettore!); spazio Semplice vs Completo con `canvas.toolbar` personalizzata.
Fatto quando: `npx vitest run src/editors/canvas/floating-bar-canvas.test.ts src/editors/canvas/chrome/selection-bar.test.ts src/editors/canvas/chrome/options.test.ts` verifica i moduli della lavagna, `selectionBarPlace` entro `FreeStageBounds`, compatibilità ispettore/navigatore/3 lati dock e modalità compatta; `check-inline-theme.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T19 · Raccordo riquadri split, banda stato e menu della shell con la barra fluttuante

Perché: garantisce che dividere i riquadri, ridimensionare i divisori, cambiare scheda, aprire i menu dell'intestazione o mostrare la banda di stato in basso non generi mai ritardi di layout né compenetrazioni in nessuno dei 6 editor.
Tocca: `apps/client/src/panels/document.ts`, `apps/client/src/shells/scrittoio/sheets.ts`, `apps/client/src/shells/scrittoio/sheets/panes.ts`, `apps/client/src/ui/desk.ts`, `apps/client/src/editors/core/registry.ts`
Non toccare: `apps/client/src/theme/**`, `apps/client/src/kit/floating-bar/**`, `apps/client/src/editors/spatial/**`, `apps/client/src/editors/rich/**`, `apps/client/src/editors/grid/**`, `apps/client/src/editors/media/**`, `apps/client/src/editors/canvas/**`
Dipende da: T13, T14, T15, T16, T17, T18
Ondata: 7
Cosa fare:
1. Estendere in modo puramente additivo `editors/core/registry.ts` (se necessario per esporre un hook opzionale `relayoutChrome?(insets)` o notifica variazione di geometria dal contenitore riquadro verso la superficie montata) senza rompere nessuna superficie esistente.
2. Nei pannelli e fogli (`document.ts`, `shells/scrittoio/sheets.ts`, `sheets/panes.ts`, `ui/desk.ts`):
   - Notificare la barra attiva al trascinamento di ogni divisore split e al cambio visibilità dei cassetti laterali della shell (`sidebar` / `inspector` / `margine`) così `layoutRibbon` e `computeFreeBounds` ricalcolano al fotogramma senza artefatti.
   - Assicurare chiusura ordinata di eventuali popover aperti della barra (e sincronia del pulsante `Libreria`) quando l'utente cambia scheda o riquadro attivo.
   - Verificare in CSS/DOM che `footer.pane-status` e i divisori split mantengano priorità/spazio separato rispetto a `dock="basso"` e al margine inferiore di `.fb7-library` (non far crescere `panels/document.ts` oltre il suo tetto di 1934 righe in `source-size-ceilings.txt`!).
Dal prototipo: `PLAN-ui/src/frame.css`, `PLAN-ui/src/fub-barre.js` righe 701–735, 1300–1369.
Casi limite: due o quattro riquadri aperti in split (es. `svg` a fianco di `docx`, o `xlsx` sopra `pdf`) trascinando il divisore fino a 360 px; chiusura di una scheda con Libreria aperta; cambio di luce giorno/notte mentre una barra è in personalizzazione.
Fatto quando: `npx vitest run src/panels/document.test.ts src/shells/scrittoio/sheets/desk.test.ts` verde; `node .github/scripts/check-source-size.mjs` verde (`panels/document.ts` <= 1934 righe!); `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T20 · Messa a punto pelle/struttura zero-compenetrazioni per i 6 editor e rigenerazione temi

Perché: raccoglie gli ultimi aggiustamenti di dettaglio su padding, `z-index`, stretta (`<= 800 px`) e contrasto emersi dall'integrazione reale dei 6 adattatori e rigenera in un colpo solo pelle e struttura della serie Scrittoio.
Tocca: `apps/client/src/theme/scrittoio/skin/floating-bar.css`, `apps/client/src/theme/scrittoio/skin/floating-bar-boxes.css`, `apps/client/src/theme/scrittoio/skin/floating-bar-library.css`, `apps/client/src/theme/scrittoio/structure/floating-bar.css`, `apps/client/src/theme/scrittoio/anatomia/floating-bar.ts`, `apps/client/src/theme/scrittoio/anatomia/floating-bar-boxes.ts`, `apps/client/src/theme/scrittoio/anatomia/floating-bar-library.ts`, `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`
Non toccare: `apps/client/src/theme/scrittoio/skin/kit.css`, `apps/client/src/theme/scrittoio/skin/draw.css`, `apps/client/src/editors/**`, `apps/client/src/panels/**`
Dipende da: T13, T14, T15, T16, T17, T18
Ondata: 7
Cosa fare:
1. Verificare e rifinire in `structure/floating-bar.css` le regole per finestra stretta (`<= 800 px`, `<= 780 px` soglia overlay della `Libreria`, `<= 600 px` / split stretto `418 px`), i margini verso `.pane-status`, `.xl-fx`, `.xl-tabs`, `.dx-bands`, `.pdf-thumbs`, `.draw-arrange`, `.canvas-selection-bar` su tutti e 3 i lati dock (`sinistra`, `destra`, `basso`).
2. Verificare in `skin/floating-bar*.css` il bianco della `Libreria` in tema chiaro (`--sheet` `#fcfefd`, `--bg-elev` `#ffffff`, `--chip` `#ffffff` — mai grigio!) e la leggibilità ad alto contrasto (chiaro e scuro) per pillola, mazzo `6+1`, stack `.svb-more-pill`, pastiglia `.fb7-fav-style` e badge numerici.
3. Aggiornare eventuali nuovi hook o stati in `anatomia/floating-bar*.ts` e rieseguire `npm run theme:generate && npm run theme:verify`.
Dal prototipo: `PLAN-ui/src/svg-barra.css` righe 2465–4734; `PLAN-ui/src/pdf.css`; `PLAN-ui/src/obs-exv.css`; `PLAN-ui/src/obs-canvas.css`.
Casi limite: alto contrasto chiaro e scuro (`gate.test.ts`); finestra stretta a `760 px` e `418 px` con Libreria overlay che non nasconde il bottone di chiusura né l'intestazione `.pane-head`; zero `backdrop-filter` e zero `data-*` orfani.
Fatto quando: `npm run theme:generate && npm run theme:verify` verdi; `npx vitest run src/theme/scrittoio/anatomia.test.ts src/theme/scrittoio/gate.test.ts` verdi; `check-source-size.mjs` verde; `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T21 · Scene del banco e fixture di prova per i 6 editor + `exv`

Perché: predispone i dati demo deterministici e le scene del banco così che conformità al prototipo, animazioni e suite Playwright zero-overlap possano girare su tutti e 6 gli editor in modo riproducibile senza toccare file veri dell'utente.
Tocca: `apps/client/bench/scene/shell-barra-fluttuante.mjs` (nuovo), `apps/client/bench/scene.mjs`, `apps/client/src/host/fake-floating-bar.ts` (nuovo), `apps/client/src/host/fake-vault.ts`, `apps/client/src/host/fake-drawing.ts`
Non toccare: `apps/client/src/host/fake.ts`, `apps/client/src/theme/**`, `apps/client/src/panels/**`
Dipende da: T13, T14, T15, T16, T17, T18
Ondata: 7
Cosa fare:
1. Creare `fake-floating-bar.ts` (<= 500 righe, senza appesantire `host/fake.ts` che ha tetto 2448 righe) con fixture deterministiche per il test banco dei 6 editor, incluso un documento di prova `.excalidraw.md` collegabile tramite query parametro `?exv=1` / vault finto in `fake-vault.ts` / `fake-drawing.ts`.
2. Creare `apps/client/bench/scene/shell-barra-fluttuante.mjs` esportando:
   - le scene minime per `SCENE` di `bench/scene.mjs` necessarie a `verifica.mjs` / `animazioni.mjs` quando non bastano quelle esistenti (`draw-open`, `docx-due-righe`, `grid-ribbon`, `pdf-domanda`, `lavagna`): `barra-svg-libreria` (SVG Completo + Libreria bianca aperta), `barra-exv` (Excalidraw con barra + pastiglia stile), `barra-dock-sinistra` (PDF con dock a sinistra);
   - la matrice esportata `BARRA_OVERLAP_TARGETS` riusata da `T23` per i 6 editor senza moltiplicare oltre misura le immagini baseline di `SCENE`.
3. Nota esplicita per la CI: le baseline PNG in `bench/baseline/` per i nuovi ID aggiunti in `SCENE` vengono generate dal runner Linux CI (`baseline.yml`) sulla PR pronta; nessuna foto generata localmente su PC senza font tarati va committata.
Dal prototipo: `PLAN-ui/fub-simulatore.html` (`svg-pianta`, `docx-lettera`, `xlsx-conti`, `pdf-modulo`, `ob-percorso`, `ob-lavagna`).
Casi limite: nessun file o percorso locale dell'utente nei fixture; determinismo totale (ora congelata `MOMENT`, font pronti, zero timer instabili nei `prepare`).
Fatto quando: tutte le scene nuove si aprono pulite nel banco Playwright locale (`prepareScene` senza `securitypolicyviolation` né errori console) e `BARRA_OVERLAP_TARGETS` copre tutti e 6 gli editor; `check-source-size.mjs` verde (`host/fake.ts` invariato); `npm run typecheck` verde.
Prova: `scripts/check.sh --rapido`
Stato: da fare

---

## T22 · Mappa di conformità e animazioni (`bench:conformita`, `bench:animazioni`) per `cornice-barra`

Perché: dimostra numericamente che colori (inclusa `Libreria` bianca `#fcfefd`/`#ffffff`), raggi `14px`/`0px`, ombre, spaziature, molle (`SVB_SPRINGS`), FLIP orizzontali e uscite interrompibili dell'app vera coincidono al pixel e al fotogramma col prototipo `PLAN-ui/fub-simulatore.html`.
Tocca: `apps/client/bench/conformita/mappa-cornice-barra.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/pezzi.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra/animazioni.mjs` (nuovo), `apps/client/bench/conformita/cornice-barra.json` (nuovo), `apps/client/bench/conformita/cornice-barra-animazioni.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-barra.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-barra-animazioni.json` (nuovo)
Non toccare: `apps/client/bench/conformita/mappa-editor.mjs`, `apps/client/bench/conformita/mappa-disegno-completo.mjs`, `apps/client/bench/scene.mjs`
Dipende da: T19, T20, T21
Ondata: 8
Cosa fare:
1. Scrivere `mappa-cornice-barra.mjs`:
   - `PROTOTIPO`: `nome: "cornice-barra"`, `ramo: "piano/cornice-barra-fluttuante"`, `file: "PLAN-ui/fub-simulatore.html"`, `radice: "#panes"`, comandi di luce (`#luce [data-v=...]`) e larghezza (`#finestra [data-v=...]`) + `window.__fub.barre` / `window.__fub.show(...)`.
   - `TRADUZIONI`: tabella di corrispondenza dai token di `tokens.css`/`dark.css` (`--sheet`, `--bg-elev`, `--chip`, `--sel`, `--acc`, `--acc-soft`, `--acc-wash`, `--hover`, `--line`, `--ink`, `--muted`, `--danger`) ai ruoli Fub (`--sheet`, `--bg-elev`, `--chip`, `--accent`, `--accent-soft`, `--accent-veil`, `--overlay-hover`, `--border`, `--text`, `--muted`, `--danger`).
2. Definire in `cornice-barra/pezzi.mjs` i pezzi controllati in **luce chiara e scura** + **larghezze 1280 px e 760 px**:
   - barra alta 0 px (`.svb-bar`, `.svb-cat`, `.svb-thumb`), ripiano fluttuante arrotondato (`.svb-rib.svb-v64` `border-radius: 14px`, ombre, sfondo), riquadro `.fbx` nelle 4 viste + mazzo `6+1` `.v64-folder`, stack destro `.svb-more-pill`, banner `.fb7-edit-banner`, dock `.pdk`, pastiglia `.fb7-fav-style` (+ `.svb-util-swatch`), e **tutti i pezzi della `.fb7-library` bianca** (`background`, `.fb7-cat[data-open="true"]`, `.fb7-lib-search`, `.fb7-seg-thumb`, `.fb7-rec-chip`, `.fb7-item`).
3. Definire in `cornice-barra/animazioni.mjs` le voci di `ANIMAZIONI` per `bench:animazioni`:
   - scivolamento `.svb-thumb` su cambio linguetta (`snap`), apertura/chiusura ripiano `.svb-rib.svb-v64` (`bloom`/uscita 115 ms), apertura/chiusura `.fb7-library` (uscita 140 ms), apertura popover mazzo `6+1` (`tile`/`bloom`), apertura popup «Oltre il bordo» (uscita 120 ms) e FLIP orizzontale su cambio larghezza — provate in moto pieno e moto ridotto, in luce chiara e scura.
4. Estrarre i valori attesi dal prototipo (`node bench/conformita/estrai.mjs cornice-barra --rev=HEAD` e `node bench/conformita/animazioni.mjs --estrai cornice-barra` finché il ramo è locale, poi contro `origin/piano/cornice-barra-fluttuante` quando spinto) e documentare in `eccezioni-cornice-barra*.json` le eventuali sole differenze intenzionali (es. assenza `backdrop-filter` su WebKitGTK), zero voci in `DA_COPRIRE` aperte.
Dal prototipo: `PLAN-ui/fub-simulatore.html`, `PLAN-ui/src/svg-barra.css`, `PLAN-ui/src/tokens.css`, `PLAN-ui/src/dark.css`.
Casi limite: verifica esplicita che nessun pezzo `cornice-barra` accetti un grigio su `.fb7-library` in tema chiaro; `verifica.mjs` e `animazioni.mjs` passano in entrambe le luci senza `ROSSO` né eccezioni inutili.
Fatto quando: `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra` e `npm run bench:animazioni -- --prototipo=cornice-barra` escono con codice 0 e 0 differenze non giustificate.
Prova: `cd apps/client && npm run bench:conformita -- --prototipo=cornice-barra && npm run bench:animazioni -- --prototipo=cornice-barra` (poi `scripts/check.sh --rapido`)
Stato: da fare

---

## T23 · Suite Playwright automatizzata zero-overlap su tutti e 6 gli editor

Perché: prova con misure reali di Chromium (`getBoundingClientRect()`) in tutte le combinazioni critiche che barra, dock, pastiglia stile, popover, mazzi, Libreria bianca e controlli propri di ciascuno dei 6 editor non si sovrappongano né vengano tagliati mai.
Tocca: `apps/client/bench/barra-zero-overlap.mjs` (nuovo), `apps/client/src/barra-zero-overlap.e2e.test.ts` (nuovo), `apps/client/package.json`
Non toccare: `apps/client/bench/conformita/**`, `apps/client/bench/scene.mjs`, `docs/**`
Dipende da: T19, T20, T21
Ondata: 8
Cosa fare:
1. Scrivere `apps/client/bench/barra-zero-overlap.mjs` su `openStage()` / `openPage()` e registrare lo script npm `"bench:barra-overlap": "node bench/barra-zero-overlap.mjs"` in `apps/client/package.json`. La suite esegue la matrice completa e asserisce zero intersezioni (`overlapArea === 0`) e pieno contenimento entro la finestra/riquadro su ogni combinazione:
   - **Editor (6)**: `svg` (Completo + Semplice), `docx`, `xlsx`, `pdf`, `exv`, `canvas`;
   - **Luci (2)**: `light`, `dark` (in `light` asserisce anche RGB computato della `.fb7-library` = bianco `#fcfefd` / luminanza >= 0.95, mai grigio!);
   - **Posizioni dock (3)**: `basso`, `sinistra`, `destra`;
   - **Larghezze (2)**: normale `1280×800` e stretta `780×800` (più verifica `<= 800 px`, oltre a caso split `418 px`);
   - **Stati pannelli**: `Libreria` (`aperta` / `chiusa`), `Altro` / stack destro o popover stile (`aperto` / `chiuso`).
2. Per ciascun editor verifica esplicitamente le superfici critiche:
   - **Comuni**: `.pane-head`, `footer.pane-status`, `.svb-bar`, `.svb-rib.svb-v64`, `.pdk.fb-dock`, `.fb7-fav-style`/`.svb-util-swatch`, `.fb7-library`, `.svb-more-pop`, controlli zoom dell'editor.
   - **Specifiche**: `svg` (`.draw-arrange`, miniature/ispettore, banda in basso `36 px`), `docx` (`.dx-bands` / trova e pagina scorrevole sotto `topClearance`, margini/commenti), `xlsx` (`.xl-fx` sopra in pinned e sopra la barra in unpinned, `.xl-tabs` in basso `38 px`), `pdf` (miniature laterali, pagina, `.pdv-zp`), `exv` (split `.exv-src`, avviso `.svv-msg`, scheda), `canvas` (`.canvas-selection-bar`, navigatore in basso a destra, schede in vista, CTA vuota).
   - Fail immediato alla prima `securitypolicyviolation` (CSP).
3. Scrivere `apps/client/src/barra-zero-overlap.e2e.test.ts` (Vitest DOM end-to-end veloce che monta la barra sui 6 adattatori verificando `getFreeBounds`, switching `dock` 3 lati e rispetto limiti `customizing=false`).
Dal prototipo: `PLAN-ui/src/fub-barre.js`, `PLAN-ui/src/svg-barra.css`, `PLAN-ui/fub-simulatore.html`.
Casi limite: popover «Oltre il bordo» o pastiglia stile aperto vicino al bordo con `dock="basso"` (nessun taglio sotto `viewport.height` né collisione con `footer.pane-status`); resize dinamico `1280 -> 760 -> 418 -> 1280` senza intersezioni residue.
Fatto quando: `cd apps/client && npm run bench:barra-overlap` chiude con 0 violazioni su tutta la matrice 6 editor × light/dark × 3 dock × normale/stretta × Libreria/Altro; `npx vitest run src/barra-zero-overlap.e2e.test.ts` verde; `npm run typecheck` verde.
Prova: `cd apps/client && npm run bench:barra-overlap && npx vitest run src/barra-zero-overlap.e2e.test.ts` (poi `scripts/check.sh --rapido`)
Stato: da fare

---

## T24 · Documentazione canonica aggiornata (architettura, prodotto e mappe dentro i tetti)

Perché: allinea la documentazione canonica al comportamento reale della barra fluttuante unificata e della Libreria bianca su tutti e 6 gli editor, rispettando rigorosamente i tetti di riga (`check-doc-size.mjs`) e la raggiungibilità da `docs/README.md` (`check-doc-orphans.mjs`).
Tocca: `docs/architecture/floating-bar.md` (nuovo), `docs/architecture/grid-ribbon.md`, `docs/architecture/editor-surfaces.md`, `docs/architecture/disegno.md`, `docs/architecture/disegno-strumenti.md`, `docs/architecture/rich-surface-and-proofing.md`, `docs/architecture/ink-on-canvas.md`, `docs/product/editor-toolbar.md`, `docs/product/drawing-custom.md`, `docs/product/pdf-annotations.md`, `docs/product/lavagna.md`, `docs/product/word-documents.md`, `docs/development/testing-and-quality.md`, `docs/map/pagine.md`, `docs/map/dove-sta-x.md`, `docs/README.md`
Non toccare: `apps/client/**`, `crates/**`, `DECISIONS.md`
Dipende da: T19, T20, T21
Ondata: 8
Cosa fare:
1. Creare `docs/architecture/floating-bar.md` (<= 350 righe, limite 450): descrive motore in `kit/floating-bar/`, i 6 adattatori, il modello dati `favKey`, il motore molle su `moto/`, l'algoritmo a 6 stadi, la `Libreria` bianca (`--sheet`/`--bg-elev`), la pastiglia stile + 3 lati dock e le regole di `collision.ts` + separazione `skin/`/`structure/`.
2. Aggiornare le pagine con ampio margine di righe: `docs/product/editor-toolbar.md` (86 -> <= 300), `docs/product/drawing-custom.md` (149 -> <= 320, documentando 4 viste, mazzo `6+1`, guida magnetica e personalizzazione), `docs/architecture/grid-ribbon.md` (99 -> <= 200, adattatore `xlsx` sopra/sotto `.xl-fx`), `docs/product/pdf-annotations.md` (258 -> <= 310), `docs/product/lavagna.md` (388 -> <= 430), `docs/architecture/disegno-strumenti.md` (151 -> <= 200), `docs/architecture/ink-on-canvas.md` (188 -> <= 220).
3. Per le pagine attualmente a **449 righe** (tetto 450: `editor-surfaces.md`, `disegno.md`, `rich-surface-and-proofing.md`, `word-documents.md`, `testing-and-quality.md`) e **`docs/README.md` (149 righe, tetto 150)**: aggiornare con **saldo righe <= 0** sostituendo o comprimendo 1–2 righe esistenti col rinvio a `floating-bar.md` / `editor-toolbar.md` / `bench:barra-overlap` così nessuna pagina superi mai il tetto! In `docs/README.md` aggiungere il link a `architecture/floating-bar.md` sulla riga già esistente delle superfici (riga 77–83) tenendo il totale `<= 150`.
4. Aggiornare `docs/map/pagine.md` e `docs/map/dove-sta-x.md` con `floating-bar.md`, `kit/floating-bar/`, `SVB_SPRINGS` / `FLOATING_BAR_SPRINGS`, i 6 adattatori e `bench:barra-overlap`.
Dal prototipo: architettura e regole verificate nei compiti T1–T23 e in `PLAN-ui/LEGGIMI.md`.
Casi limite: nessuna pagina > 450 righe (150 per `docs/README.md`), nessun collegamento rotto, nessuna pagina orfana, nessun percorso locale utente nei testi.
Fatto quando: `node .github/scripts/check-doc-size.mjs && node .github/scripts/check-doc-links.mjs && node .github/scripts/check-doc-orphans.mjs && node .github/scripts/check-markdown-style.mjs && node .github/scripts/check-tables.mjs` tutti verdi.
Prova: `scripts/check.sh --rapido`
Stato: da fare
