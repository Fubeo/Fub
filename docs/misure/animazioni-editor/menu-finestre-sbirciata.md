# Le animazioni dell'editor: menu, finestre, sbirciata e avvisi

Inventario delle animazioni del prototipo dell'editor per ciò che si apre sopra la pagina: menu a tendina, menu del tasto destro con testata, appunti e sottomenu, pannelli, spazio comandi, anteprima al passaggio, sbirciata e avvisi, con quello che fa l'app per ognuna.

> **Per chi:** chi porta le animazioni del prototipo nell'app.
> **Risultato:** su 31 animazioni, 16 uguali, 11 diverse, nessuna manca nell'app, 4 non applicabili, dopo il terzo giro di correzioni del 2026-11-28; il banco delle animazioni ne misura sette (`menu.*`, `slash.entrata`, `sbirciata.entrata`, `avviso.entrata`, `lanciatore.velo`, `anteprima.entrata`), le altre sono lette dal codice.

## Come è misurato

- **Data:** 2026-11-28.
- **Prototipo:** `PLAN-ui/editor.html` sul ramo `piano/editor-completo`, commit `9a4cf1e94`.
- **App:** codice di `integra/editor-cornice-1` (base main `969b48510`) col ramo `fix/editor-anim-menu`; le righe col banco sono misurate da `npm run bench:animazioni`, le altre lette dal codice.
- Le righe del prototipo sono quelle del file; le righe dell'app sono relative a `apps/client/src/`.
- Esiti: **uguale** (stessa proprietà, durata e curva), **diverso** (l'app anima, ma con valori diversi: la riga dice quali), **manca nell'app** (nell'app quel passaggio avviene di colpo), **non applicabile** (con il motivo).
- Il prototipo non ha suggerimenti animati (usa il `title` del browser) e non ha finestre di dialogo oltre allo spazio comandi (`.k`) e a Esporta in PDF (`.px`, nella pagina [Formule ed esporta PDF](formule-esporta-pdf.md)). Il suggerimento dell'app (`ui/tooltip.ts`, `skin/controls.css:326`) non anima: non c'è niente da confrontare.

## Il moto ridotto e i valori dell'app

- **Moto ridotto.** Le regole generali (`136`, `667`, `668`, `2441`) sono spiegate nella pagina [Pagina, scrittura e commenti](pagina-scrittura-commenti.md#il-moto-ridotto). Quest'area ha in più `1237` (spazio comandi) e `1310`, che spegne `.pop.cx.in`, `.m.fresh *`, `.m[data-dir] *`, `.m-hl`, `.m-thl`, `.m-t`, `.m-op`. Nello script `openPop` mette `.in` solo `if (!reduced())` (`2568`), `closePop` non crea la copia che svanisce (`2578`), la pastiglia salta (`2620`) e la spunta degli appunti si salta (`2625`).
- **Il foglio.** Dal 2026-11-28 `theme/scrittoio/skin/motion.css` ferma soltanto la scrittura (righe, selezione, margine; [il moto dell'app dentro il foglio](pagina-scrittura-commenti.md#il-moto-dellapp-dentro-il-foglio)). I menu della scocca (`.context-menu`, avvisi, lanciatore, sbirciata) non sono toccati. Il pannello del «/» è un tooltip di CodeMirror dentro `.cm-editor`, fuori dalle righe: le sue transizioni CSS (`skin/menus.css:1042`) ora partono col moto pieno, e il suo moto d'entrata passa da `animate()` di `moto/`.
- **Valori dell'app.** `moto/spring.ts:31-41`: molle `snap` 560/38, `soft` 300/30, `wide` 170/24; durate `state` 90, `swap` 140, `short` 220 ms. Una corsa a tempo senza curva usa `cubic-bezier(.22, 1, .36, 1)` (`moto/easing.ts:16`). Col livello ridotto `animate()` fa una dissolvenza di 90 ms se la chiamata dice `whenReduced: "fade"`, altrimenti niente. Token CSS: `--duration-state` 90ms, `--duration-fast` 140ms, `--ease` `cubic-bezier(.25, .1, .25, 1)` (`theme/scrittoio/sheet-light.css:56-61`, uguale in `sheet-dark.css`).
- **Il menu dell'app.** Contestuale e a tendina sono lo stesso oggetto (`ui/menu.ts`, pelle `skin/menus.css`): aperto in un punto (tasto destro, tasto Menu) entra con `enterAtPoint` (`ui/menu-enter.ts`), aperto da un pulsante con `enterSurface` (`ui/motion.ts`, superficie `.context-menu`). Costanti in `ui/menu-enter.ts`: `POINT_ENTER_MS` 190, `ENTER_EASING` `cubic-bezier(0.2, 0.85, 0.25, 1)`, `GLIDE_EASING` `cubic-bezier(0.2, 0.8, 0.2, 1)`, `SUB_ENTER_MS` 200, `SUB_SHIFT` 12, `PRESS_POP` (scala .86, 200 ms sulla scelta, 220 ms sulla figura degli appunti); in `ui/menu.ts`: `GLIDE_MS` 150, `TAB_GLIDE_MS` 200, `PRESS_MS` 200. L'entrata dei pannelli (`popin`) sta in `kit/pop-enter.ts` (`POP_ENTER`: 140 ms, 4 px, scala .98).

## Animazioni

| n | elemento | causa | proprietà | da → a | durata | ritardo | curva | moto ridotto | righe | app | esito |
|---|---|---|---|---|---|---|---|---|---|---|---|
| 1 | `.pop.in` (menu a tendina: `openMenu` senza `cx`, es. modo 4345, azioni 2882, proprietà 2800) | `openPop` toglie e rimette `.in` (2568) | opacity, transform | 0, translateY(-4px) scale(.98) → 1, none (`popin`, 471); origine `top left` (468) | 140ms | — | cubic-bezier(.2, .8, .2, 1) | `if (!reduced())` 2568; 667, 668 | 470, 471, 2568 | `ui/menu.ts` `enterSurface` → `ui/motion.ts` `.context-menu`: opacity 0, y -4 e scale .98 → riposo, 140 ms, `cubic-bezier(.2, .8, .2, 1)`; aperto sopra il pulsante sale da y +4 (`[data-opens="above"]`); origine sul lato del pulsante (`growFrom` in `placeBeside`). Dal 2026-11-28 anche i menu a tendina dell'editor (il «…» del riquadro in `panels/document.ts`, la barra di formato e la mini-barra) si aprono sotto il pulsante invece che nel punto; ridotto: niente; banco `menu.tendina` | uguale dove il menu entra a destra del pulsante: cresce dall'angolo in alto a sinistra, come il prototipo (il «…» del riquadro dal 2026-11-29, da quando la spiegazione delle voci sta sotto il nome e il menu è largo 273 px); dove non entra si allinea a destra e cresce da quel lato |
| 2 | `.pop.slash.in` (menu del «/») | `openPop(…, { cls: "slash" })` (3141) | opacity, transform | come la riga 1 (`popin`) | 140ms | — | cubic-bezier(.2, .8, .2, 1) | `if (!reduced())` 2568; 667, 668 | 470, 471, 3141 | `panels/slash/panel.ts`: opacity 0, y -4, scale .98 → riposo, 140 ms, `cubic-bezier(.2, .8, .2, 1)` (`POP_ENTER` di `kit/pop-enter.ts`), origine in alto a sinistra; le voci arrivano col pannello; ridotto: niente; banco `slash.entrata`. Nel foglio del telefono il pannello resta col suo scatto a molla, che il prototipo non ha | uguale |
| 3 | `.pop.in` (pannelli: opzioni 2838, data 2851, commento 3242, link 3352, 3902) | `openPop` con un elemento (2568) | opacity, transform | come la riga 1 (`popin`) | 140ms | — | cubic-bezier(.2, .8, .2, 1) | `if (!reduced())` 2568; 667, 668 | 470, 471 | `kit/popover.ts` (`POP_ENTER`): opacity 0, scale .98, 4 px dal lato del pulsante → riposo, 140 ms, `cubic-bezier(.2, .8, .2, 1)`; origine al centro del lato attaccato al pulsante; ridotto: niente | diverso: cresce dal lato del pulsante, non dall'angolo in alto a sinistra e sempre dall'alto (eccezione in `eccezioni-editor-animazioni.json`) |
| 4 | `.pop.cx.in` (menu del tasto destro) | `openCtx` (4232) apre con `cls: "cx"`; `.in` (2568) | opacity, transform | 0, scale(.94) → 1, none (`cxin`); origine `top left` (468) | 190ms | — | cubic-bezier(.2, .85, .25, 1) | 1310; `if (!reduced())` 2568 | 1277, 2568 | `ui/menu-enter.ts` `enterAtPoint`: scale .94, opacity 0, 190 ms (`POINT_ENTER_MS`), `ENTER_EASING` uguale; origine nel punto del clic (`growFrom` in `ui/menu.ts`); ridotto: niente; banco `menu.entrata-selezione` | diverso: cresce dal punto del clic invece che dall'angolo in alto a sinistra |
| 5 | `.pop.cx.out` (copia che svanisce) | `closePop` (2578): copia del menu, tolta a `animationend` o dopo 260 ms; dentro la copia niente riparte (1279) | opacity, transform | 1, none → 0, scale(.965) (`cxout`, `forwards`) | 170ms | — | cubic-bezier(.4, 0, .8, .4) | `!reduced()` 2578 (nessuna copia) | 1278, 1279, 2578 | `ui/motion.ts` `.context-menu.menu-at-point`: copia (`exitSurface`) che va a opacity 0 e scale .965, 140 ms, `cubic-bezier(.4, 0, .8, .4)`; ridotto: nessuna copia. Il banco delle animazioni non la misura: la copia del prototipo non si lascia cogliere dal campionamento | diverso: 140 ms invece di 170, il tetto delle uscite del banco del moto (`EXIT_LIMIT_MS` in `bench/motion-rules.mjs`, regola 5) |
| 6 | `.m.fresh > .m-head`, `> .m-find`, `.m-l > *`, `> .m-tiles` (parti del menu del tasto destro) | `renderList` mette `.fresh` alla prima stesura (2615); solo con `.cx` (1297) | opacity, transform | 0, translateY(5px) → 1, none (`cxrow`, `both`) | 240ms | `calc(var(--n, 0) * 15ms + 20ms)`: testata 20, appunti (`--n` 1) 35, riga k dell'elenco (`--n` k+1, fino a k = 14) 20 + (k+1)·15, ricerca in fondo (`--n` 9) 155; dalla riga 15 in poi `--n` 0, cioè 20 | cubic-bezier(.2, .8, .2, 1) | 1310 | 1280–1297 | `ui/menu-enter.ts` `enterAtPoint`: testata, appunti (o campo), voci e piede da y 5 e opacity 0, 240 ms, `cubic-bezier(.2, .8, .2, 1)`; ritardo 20 + posto·15: testata 0, appunti 1, voci da 2 fino al posto 15, dalla quindicesima voce in poi posto 0 (20 ms) come `--n` 0 del prototipo; piede (la ricerca) sempre 9 (155 ms); ridotto: niente; banco `menu.entrata-selezione` | diverso solo nel piede, che parte 5 px più in basso perché il menu dell'app è più corto e la scala lo tira su meno; il campo dei menu che lo hanno in alto prende il posto 1 (eccezione in `eccezioni-editor-animazioni.json`) |
| 7 | `.m.fresh > .m-head .ic` (icona della testata) | come la riga 6 | opacity, transform | 0, scale(.5) rotate(-12deg) → 1, none (`cxpop`, `both`) | 340ms | 40ms | cubic-bezier(.3, 1.5, .5, 1) | 1310 | 1298 | `ui/menu-enter.ts` `enterAtPoint`: `.menu-head > svg` da scale .5, rotate -12°, opacity 0, 340 ms, 40 ms d'attesa, `cubic-bezier(.3, 1.5, .5, 1)`; ridotto: niente; banco `menu.entrata-selezione` | uguale |
| 8 | `.m[data-dir="in"] > .m-back`, `.m-l` (sottomenu che entra al posto del menu) | `pick` di una voce con `sub` (2639), freccia destra (2669); le righe non si sfalsano (1301) | opacity, transform | 0, translateX(12px) → 1, none (`cxsub`, `both`) | 200ms | — | cubic-bezier(.2, .8, .2, 1) | 1310 | 1299, 1301, 2639 | `ui/menu.ts` sottomenu a cascata accanto al menu: x ±12 (`SUB_SHIFT`), opacity 0, 200 ms (`SUB_ENTER_MS`), `cubic-bezier(.2, .8, .2, 1)` (`GLIDE_EASING`); col dito il menu nuovo prende il posto e si muovono le parti, non la scatola: x +12, 200 ms, stessa curva (`ui/menu-enter.ts`); ridotto: niente | diverso: col puntatore il sottomenu si apre a lato, non al posto (è il menu a cascata della scocca) |
| 9 | `.m[data-dir="back"] > :not(.m-hl):not(.m-find)`, `.m-l` (ritorno al menu di prima) | «Indietro» (2653), freccia sinistra o Backspace (2670) | opacity, transform | 0, translateX(-12px) → 1, none (`cxsubb`, `both`) | 200ms | — | cubic-bezier(.2, .8, .2, 1) | 1310 | 1300, 2653, 2670 | col dito (`ui/menu-enter.ts`): le parti da x -12 e opacity 0, 200 ms, `GLIDE_EASING`; col puntatore il sottomenu a cascata si toglie di colpo | diverso: col puntatore nessun ritorno animato, perché il menu di prima non se n'è mai andato |
| 10 | `.m-hl` (pastiglia della voce accesa) | `glide` (2617) a ogni cambio di voce, anche allo scorrimento (2633); la prima volta salta (2620–2622); senza voce va a opacity 0 (2619) | transform, height, width, opacity, background | posa e altezza della voce di prima → della voce nuova; 1 → 0 quando sparisce; tinta `.danger` (1272) | transform e height 150ms, width 150ms, opacity 100ms, background 120ms | — | transform e height cubic-bezier(.2, .8, .2, 1); il resto ease | 1310; salto 2620 | 1271, 1272, 2617–2622 | `ui/menu.ts` `slide`: `flip` 150 ms (`GLIDE_MS`), `cubic-bezier(.2, .8, .2, 1)`, `scale: false`; la prima volta salta; senza voce sfuma in 100 ms `ease` e poi si nasconde (`hideGlide` in `ui/menu-enter.ts`); tinta in 120 ms (`skin/menus.css`, `.menu-glide`); ridotto: niente; banco `menu.pastiglia-voce` | diverso solo nell'altezza, che si scrive di colpo: le voci dei menu dell'editor sono tutte alte 34 px (32 in quelli della cornice) |
| 11 | `.m-i .lb`, `.m-i .ic` (nome e icona della voce) | `.act` colora l'icona (1220); `:active:not(.m-o)` sposta il nome (1274) | transform, color | none → translateX(1px); colore → `--acc-ink` | 120ms | — | ease | 667, 668 | 1220, 1274 | `skin/menus.css` `.context-menu .menu-items .menu-label`, `.menu-icon`: transform e color 0.12s; `:active` sposta il nome di 1 px | uguale |
| 12 | `.m-i > .i.s:last-child` (freccia del sottomenu) | `.act` (1275) | transform, color | none → translateX(2px); `--faint` → `--muted` | transform 140ms, color 120ms | — | transform cubic-bezier(.2, .8, .2, 1); color ease | 667, 668 | 1223, 1275 | `skin/menus.css` `.menu-more`: stessa transizione, translateX(2px) con `.menu-lit`; il colore resta `--muted`, che è dove `--faint` arriva con la mappa dei token (`TRADUZIONI`) | uguale |
| 13 | `.m-op` (scelte in riga) | `:hover`, `.m-o.act .m-op.on`, `:active` (1308) | background, box-shadow, color, transform | → velo e anello d'accento; translateY(-1px) al passaggio; scale(.94) premuto | colori 120ms, transform 140ms | — | colori ease; transform cubic-bezier(.2, .8, .2, 1) | 1310 | 1307, 1308, 1314 | `skin/menus.css:427` `.menu-choice`: stessa transizione; `:hover` translateY(-1px), `:active` scale(.94) (`:439-444`) | uguale |
| 14 | `.m-op.done` (scelta in riga premuta) | `flash` (2626): spunta, poi il menu si chiude dopo 200 ms | transform | scale(.86) → none (`cxdone`) | 200ms | — | cubic-bezier(.3, 1.6, .5, 1) | 1310; `flash` salta 2625 | 1302, 1303, 2626 | `ui/menu.ts` `press` → `pressPop` (`ui/menu-enter.ts`): la scelta in riga da scale .86, 200 ms, `cubic-bezier(.3, 1.6, .5, 1)`; chiusura dopo 200 ms (`PRESS_MS`); ridotto: niente | uguale |
| 15 | `.m-thl` (linguetta degli appunti) | `paintTiles` (2643): scivola fra le parti; la prima volta salta la posa (2645) e appare con `.on` (2646); `.has-done` (2626) la fa d'accento | transform, opacity, background, box-shadow | `translateX(--ti·100%)` della parte di prima → della nuova; opacity 0 → 1; fondo chiaro → accento | transform 200ms; opacity, background, box-shadow 140ms | — | transform cubic-bezier(.2, .8, .2, 1); il resto ease | 1310 | 1319–1321, 2645, 2646 | `ui/menu.ts` `slide` sulla linguetta: `flip` 200 ms (`TAB_GLIDE_MS`), `GLIDE_EASING`; la prima posa di colpo; opacità, fondo e ombra in 0.14s (`skin/menus.css`, `.menu-clipboard-glide`) | uguale |
| 16 | `.m-t` (parte degli appunti) | `.cur` (1324), `:active` (1324) | color, transform | → `--ink`; none → scale(.97) premuta | 140ms | — | color ease; transform cubic-bezier(.2, .8, .2, 1) | 1310 | 1322, 1324 | `.menu-quick` (`skin/menus.css`): color 0.14s, transform 0.14s `cubic-bezier(.2, .8, .2, 1)`; `:active` scale(.97) | uguale |
| 17 | `.m-t .ti` (icona della parte) | `.cur` (1324) | color, transform | `--muted` → `--acc-ink` | color 140ms, transform 180ms | — | color ease; transform cubic-bezier(.2, .8, .2, 1) | 1310 | 1323, 1324 | `skin/menus.css` `.menu-quick svg`: color 0.14s | uguale |
| 18 | `.m-t + .m-t::before` (filo fra le parti) | `.m-tiles.on`, `.has-done` (1326) | opacity | 1 → 0 | 140ms | — | ease | 667, 668 | 1325, 1326 | `skin/menus.css` `.menu-quick + .menu-quick::before`: opacity 0.14s | uguale |
| 19 | `.m-t.done .ti` (spunta della parte premuta) | `flash` (2626), clic (2657), Invio (2665) | transform | scale(.86) → none (`cxdone`) | 220ms | — | cubic-bezier(.3, 1.6, .5, 1) | 1310; `flash` salta 2625 | 1328, 2626 | `pressPop` (`ui/menu-enter.ts`) sulla figura della parte (`.kit-tile-icon`): scale .86, 220 ms, `cubic-bezier(.3, 1.6, .5, 1)`; ridotto: niente | uguale |
| 20 | `.m.finding .m-fq::after` (cursore finto della ricerca del menu) | si scrive nel menu del tasto destro (2672): `.finding` (2614) | opacity | 1 → 0 a metà (`cxb`, `steps(1)`, all'infinito) | 1.1s | — | steps(1) | 667, 668 | 1232, 2614 | `ui/menu.ts:789` `.menu-field-input`: un campo vero col cursore nativo, che lampeggia al ritmo del sistema; il campo sta in alto | diverso: cursore nativo invece del cursore disegnato a 1,1 s (un campo vero, che si legge coi lettori di schermo) |
| 21 | `.veil` (velo dello spazio comandi) | Ctrl O (4173) mostra il velo | opacity | 0 → 1 (`fade`, 560) | 120ms | — | ease-out | 667, 668 | 559, 560, 4173 | `shells/scrittoio/launcher/launcher.ts` velo: opacity 0 → 1, 120 ms, `ease-out`; ridotto: niente; banco `lanciatore.velo` | uguale |
| 22 | `.k` (scatola dello spazio comandi) | come la riga 21; `kin` (1235) vince sul `popin` 0.16s della riga 561 | opacity, transform | 0, translateY(-6px) scale(.975) → 1, none (`kin`); origine `top center` | 200ms | — | cubic-bezier(.2, .8, .2, 1) | 1237 | 561, 1235–1237 | `launcher.ts` cresce dalla pillola della barra (`pillPose`) con opacità, molla `wide` (170/24), come vuole PLAN T82; senza pillola come `kin`: y -6, scale .975, opacity 0, 200 ms, `cubic-bezier(.2, .8, .2, 1)`, origine `top center`; ridotto: niente | diverso: con la pillola esce dalla pillola con una molla invece di scendere di 6 px in 200 ms (PLAN T82) |
| 23 | `.k-sc .ti` (tessere dei modi dello spazio comandi) | `:hover`, `aria-selected` (1244, 1245) | background, box-shadow, color | → `--tray-2`; scelta: velo, anello d'accento | 120ms | — | ease | 667, 668 | 1243–1245 | `skin/launcher.css` `.launcher-mode-tile`: background, box-shadow e color 0.12s `ease` | uguale |
| 24 | `.hovercard` (anteprima di un link con Ctrl) | `showHover` (3292): passaggio su un link con Ctrl (60 ms) o in Lettura (500 ms) (3297) | opacity, transform | come la riga 1 (`popin`) | 140ms | — | ease-out | 667, 668 | 555, 471, 3295 | `shells/scrittoio/sheets/link-card.ts` → `kit/hover-card.ts` → `kit/popover.ts`: `POP_ENTER` in `ease-out` (`enterEasing`), 140 ms, scale .98, 4 px dal lato del link; ridotto: niente; banco `anteprima.entrata` | diverso: si apre sopra il link e cresce dal suo lato, non dall'angolo in alto a sinistra (eccezione in `eccezioni-editor-animazioni.json`) |
| 25 | `.peek` (sbirciata) | `openPeek` (3285, 3287): Alt col clic o Alt Invio su un link | transform, opacity | translateX(24px), 0 → none, 1 (`slidein`) | 220ms | — | cubic-bezier(.2, .8, .2, 1) | 667, 668: niente | 577, 578, 3287 | `state/note-peek.ts:223`: x 24, opacity 0, 220 ms, stessa curva; ridotto: niente; banco `sbirciata.entrata` | uguale |
| 26 | `.toast` (avviso) | `toast()` (2514, 2517) | opacity, transform | 0, translate(-50%, 8px) → 1, translateX(-50%) (`toastin`) | 200ms | — | cubic-bezier(.2, .8, .2, 1) | 667, 668 | 631, 635, 2517 | `ui/notify.ts` `enterSurface` → `ui/motion.ts` `.toast`: y 8, opacity 0, 200 ms, `cubic-bezier(.2, .8, .2, 1)`; ridotto: niente; l'avviso sta in basso al centro come nel prototipo (`skin/centres.css`); banco `avviso.entrata` | uguale |
| 27 | `.ib` (bottone a icona; qui la chiusura della sbirciata, 3286) | `:hover` (190) | background, color | → `--hover`, `--ink` | 120ms | — | ease | 667, 668 | 189, 190 | `skin/sheets.css` `.note-peek-close`: background e color 0.12s | uguale |
| 28 | `.pill` (campo della barra del titolo) | `:hover` (200) | background, box-shadow | → `--sheet`, filo più scuro | 120ms | — | ease | 667, 668 | 199 | — | non applicabile: barra del titolo, fuori dal lavoro |
| 29 | `.win` (la finestra del prototipo) | `data-width` piena, 700, telefono (180, 181) | max-width | larghezza → larghezza | 280ms | — | cubic-bezier(.2, .8, .2, 1) | 667, 668 | 162 | — | non applicabile: è il selettore di larghezza del simulatore |
| 30 | `.hint` (suggerimento nella banda) | nessuna regola ne cambia l'opacità | opacity | — | 200ms | — | ease | 667, 668 | 622 | — | non applicabile: banda di stato, fuori dal lavoro, e nel prototipo non parte mai |
| 31 | ispettore acceso o spento | `#insp-btn` (4347) | — | — | — | — | — | — | 4347 | — | non applicabile: non è un'animazione (rAF che ridisegna il margine) |

## Animazioni in JavaScript

- `2568`: `popEl.classList.remove("in"); void popEl.offsetWidth; popEl.classList.add("in")`, solo `if (!reduced())`: fa ripartire `popin` o `cxin` a ogni apertura.
- `2578`: il menu del tasto destro che si chiude lascia una copia `pop cx out` senza `.fresh` né `data-dir`; la copia si toglie a `animationend` o dopo 260 ms. Solo `!reduced()`. Gli altri menu e pannelli si nascondono di colpo (`2579`).
- `2617–2622` (`glide`): la pastiglia salta (transizione `none`, riflusso, transizione di nuovo) la prima volta e col moto ridotto; poi scivola con la transizione di `1271`. Segue anche lo scorrimento dell'elenco (`2633`).
- `2624–2627` (`flash`): spunta, `.done` (e `.has-done` sulla barra), poi `closePop` e il gesto dopo 200 ms. Col moto ridotto subito.
- `2643–2646` (`paintTiles`): la linguetta salta alla prima posa, poi `.on` la fa apparire con la transizione d'opacità.
- `2639`, `2653`, `2670`: `root.dataset.dir = "in"` o `"back"` e nuova stesura: il sottomenu prende il posto del menu.
- L'app, per le stesse cause: `ui/menu.ts:565-575` (`enterAtPoint`), `:703` (cascata), `:1235` (`slide` con `flip`), `:1477` (`press`); `ui/motion.ts:32-56` (le superfici); `moto/stagger.ts:19-33`.

## Moto che l'app aggiunge

Passaggi che nel prototipo avvengono di colpo e nell'app animano. Non sono contati nel «Risultato».

- Chiusura dei menu aperti da un bottone (anche il «…» del riquadro e i menu della barra di formato): immagine a opacity 0 in 90 ms `ease-in` (`ui/motion.ts`, superficie `.context-menu`); nel prototipo `popEl.hidden = true` (`2579`).
- Chiusura dei popover del kit (pannelli, anteprima dei link): immagine a opacity 0, scale .98, 140 ms (`kit/popover.ts:292`).
- Chiusura del pannello del «/»: immagine a opacity 0, scale .98, 110 ms (`panels/slash/panel.ts:705`, `CLOSE_MS` `:51`); passi del «/» da x 14 con molla `snap` (`:471`, `:539`).
- Chiusura dello spazio comandi: la scatola torna nella pillola e il velo sfuma, 140 ms (`launcher.ts:1091-1092`); nel prototipo il velo si nasconde (`4213`).
- Chiusura di un avviso: immagine in 140 ms `ease-in`, e gli altri avvisi scivolano al posto (`ui/notify.ts:517-518`); nel prototipo `t.hidden = true` (`2518`, `2519`).

## Occorrenze coperte

`162:transition`
`189:transition`
`199:transition`
`470:animation`
`471:@keyframes`
`555:animation`
`559:animation`
`560:@keyframes`
`561:animation`
`577:animation`
`578:@keyframes`
`622:transition`
`631:animation`
`635:@keyframes`
`1232:animation`
`1232:@keyframes`
`1235:animation`
`1236:@keyframes`
`1237:animation`
`1237:data-motion`
`1243:transition`
`1271:transition`
`1274:transition`
`1275:transition`
`1277:animation`
`1277:@keyframes`
`1278:animation`
`1278:@keyframes`
`1279:animation`
`1279:transition`
`1280:animation`
`1281:@keyframes`
`1297:animation`
`1298:animation`
`1298:@keyframes`
`1299:animation`
`1299:@keyframes`
`1300:animation`
`1300:@keyframes`
`1301:animation`
`1302:animation`
`1303:@keyframes`
`1307:transition`
`1310:animation`
`1310:transition`
`1310:data-motion`
`1319:transition`
`1322:transition`
`1323:transition`
`1325:transition`
`1328:animation`
`2620:transition`
`2622:transition`
`2645:transition`
`4347:requestAnimationFrame`
