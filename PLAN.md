# Piano: Cornice: finestra e fogli

Branch: piano/cornice-finestra
Obiettivo: La finestra di Fub prende la cornice del prototipo «Fub, la cornice nuova». Cambia questo:
- la barra in alto è più sottile, con le frecce e una sola campanella;
- il logo sta in cima al binario e apre il menu di Fub;
- l'albero e il cassetto sono rifiniti;
- ogni riquadro ha una sola testata, con le pillole dei suoi file;
- i fogli affiancati sono fino a quattro, e si spostano e si scambiano;
- c'è «Apri accanto»;
- c'è il commutatore dei file aperti (Ctrl Tab);
- il lanciatore copre la finestra e cerca anche impostazioni e workspace.
Perché: L'utente ha scelto «Fub, la cornice nuova» come direzione grafica. L'editor ci è già allineato (referto del 29/11); la cornice attorno no. Questo piano fa anche la base comune (token, misure, classi, moto) che gli altri sette piani della cornice usano.
Fuori scope:
- il telefono (D8);
- la testata della finestra documento separata (`document.html`): T18 apre la sua segnalazione;
- trascinare un blocco dell'editor su un altro riquadro (frame.css 168–172 e 228–235, tree.css 48–58);
- la seconda parte della campanella, cioè come si comportano le note (D4);
- margine, Scrivania, calendario, scorrimento legato e `.lk-btn` (piano `cornice-margine`; tree.css 59–86 è suo);
- cronologia, grafo, PDF, disegno, docx e xlsx, impostazioni e scorciatoie: sono degli altri piani;
- pagina di benvenuto, immagini, audio, pagina di una cartella e i dialoghi della versione 42 (D9);
- l'editor Markdown.
Assunzioni: Tutte le scelte consigliate D1–D10 (registrate in `DECISIONS.md`) sono state approvate dall'utente il 2026-12-01, inclusa l'estensione di T16 con l'anteprima del file richiesta da `piano/cornice-office` T45.
- D1: le pillole compaiono al clic sul numero (`chrome.tabs` = `head`, impostazione cambiabile a `tabs`).
- D2: la riga dei tasti è minimale (`chrome.keys` = `min`, impostazione cambiabile a `show`).
- D3: il cambio di file levita.
- D4: della campanella si porta solo la parte della cornice; salvataggio/conflitti note in un piano dedicato.
- D5: i workspace stanno solo nel lanciatore (`|`), il pannello si toglie, e c'è «Annulla».
- D6: le impostazioni si cercano nel lanciatore, anche con Ctrl↵.
- D7: quattro riquadri di serie, più un'impostazione (`chrome.panes.max`, `2–8`).
- D8: il telefono resta com'è. Il piano tiene ferme le sue misure.
- D9: le parti senza piano avranno un piano a sé dopo questi.
- D10: il menu di Fub ha le voci del prototipo, poi i cinque menu di oggi come sottomenu.
Ondate: T1 T2 T3 | T4 T6 | T5 T8 T14 | T7 T9 | T10 T13 | T11 T15 T19 | T12 T16 T17 | T18
Prototipo: `PLAN-ui/fub-simulatore.html`. È «Fub, la cornice nuova», la direzione grafica che l'utente ha scelto: istantanea del 29/11/2026 21:12, sha256 `c00647354c54489cb1c57d8d54bd02aff3ad4566ae23362b71eef9c1645234ed`. Tutte le scelte di `DOMANDE.md` sono chiuse e registrate in `DECISIONS.md`.

## Modifiche

- 2026-12-05 · Spostato `T5` in Ondata 3 (`T1 T2 T3 | T4 T6 | T5 T8 T14 | T7 T9 | T10 T13 | ...`) perché `T5` dipende da `T4` (e non può girare in parallelo a `T4` nella stessa ondata), mantenendo zero sovrapposizioni di `Tocca:` in ogni ondata · audit del 2026-12-05 · Ondate.
- 2026-12-01 · aggiunta l'anteprima del file nel commutatore (`swPreview` + registro estensibile per specie) e chiuse le decisioni D1–D10 in `DECISIONS.md` · allineamento chiesto da `piano/cornice-office` T45 e scelte approvate dall'utente · T16.

## Dal prototipo

| Pezzo | Destinazione | Task |
|---|---|---|
| colori, ombre e misure (tokens.css 3–28) | `apps/client/src/theme/scrittoio/recipe.ts`, `measures.ts`, `structure/foundation.css` | T1 |
| molle del moto (`GLIDE`, `SLIDE`) | `apps/client/src/moto/spring.ts` | T1 |
| pulsante della barra (frame.css 10–17) | `apps/client/src/theme/scrittoio/skin/cornice.css` (nuovo) | T4 |
| pastiglia che scivola (frame.css 61–68), forzati (frame.css 255) | `skin/cornice.css`, `apps/client/src/moto/glider.ts` (nuovo) | T4 |
| scelta a segmenti (tokens.css 96–102) | `skin/cornice.css`, `apps/client/src/kit/segm.ts` (nuovo) | T4 |
| suggerimento scuro (overlays.css 22–23, core.js 137) | `apps/client/src/theme/scrittoio/skin/controls.css` | T4 |
| lanciatore su tutta la finestra (overlays.css 32–41, palette.js) | `skin/launcher.css`, `apps/client/src/shells/scrittoio/launcher/` | T5 |
| pannelli, divisori, barra di scorrimento (frame.css 93–118 e 155–161, tabs.css 8–11, panes.js) | `skin/sheets.css`, `apps/client/src/state/layout-*.ts`, `apps/client/src/panels/pane-bar.ts` | T6 |
| finestra e barra in alto (frame.css 1–29, tabs.css 1–7 e 42–45), menu di Fub (menus.js 3) | `apps/client/index.html`, `skin/frame.css`, `apps/client/src/shells/scrittoio/frame/brand-menu.ts` | T7 |
| cassetto (frame.css 69–92), righe dell'albero (tree.css 1–47 e 87–91), velo (tree.js 79) | `skin/drawers.css`, `skin/tree.css`, `apps/client/src/panels/explorer-veil.ts` (nuovo) | T8 |
| testata del riquadro (frame.css 119–149 e 200–204, tabs.css 12–19, panes.js 13 e 82) | `skin/pane-head.css` (nuovo), `apps/client/src/panels/document-head.ts` | T9 |
| pillole (tabs.css 20–41, tabs.js) | `skin/sheets.css`, `apps/client/src/panels/document-tabs.ts` | T10 |
| riga di stato del riquadro (frame.css 173–199, sheet.js 168, tabs.css 53–54) | `skin/centres.css`, `apps/client/src/shells/scrittoio/frame/pane-status.ts` (nuovo) | T11 |
| binario (frame.css 42–60, tree.js 6–20, overlays.css 31) | `skin/frame.css`, `structure/rail.css`, `apps/client/src/panels/rail.ts` | T12 |
| campanella e avvisi (avvisi.css, attivita.css 1–59, tabs.css 46–51, overlays.css 24–30, attivita.js) | `skin/notices.css` (nuovo), `apps/client/src/ui/notify.ts`, `apps/client/src/panels/activity.ts` | T13 |
| levitazione (frame.css 162–167, sheet.js 100–128) | `skin/motion.css`, `apps/client/src/shells/scrittoio/stage-motion.ts` | T14 |
| posa dei riquadri (frame.css 236–254 e 258–259, drop.js, panes.js 69 e 167, palette.js 92 e 133) | `apps/client/src/shells/scrittoio/sheets/pane-drag.ts` (nuovo), `skin/sheets.css` | T15 |
| commutatore (switcher.css, frame.css 150–154, switcher.js) e anteprima per specie (`switcher.css` 31–48, `switcher.js` 71–88) | `apps/client/src/shells/scrittoio/tab-switcher/` (nuovo, con `preview.ts`), `skin/tab-switcher.css` (nuovo) | T16 |
| workspace nel lanciatore (ws.css, workspaces.js, palette.js `|`) | `apps/client/src/shells/scrittoio/launcher/workspaces-mode.ts` (nuovo), `skin/launcher.css` | T17 |
| testi | `apps/client/src/i18n/catalog-it-finestra.ts`, `catalog-en-finestra.ts` (nuovi, una sezione per compito) | T1 e tutti |
| banco della conformità e delle animazioni | `apps/client/bench/conformita/mappa-cornice-<x>.mjs` (nuovi) | T4–T17 |

## Come leggere questo piano

- «frame.css 10–17» vuol dire `PLAN-ui/src/frame.css`, righe da 10 a 17. Il codice del prototipo sta in `PLAN-ui/src/`. `PLAN-ui/fub-simulatore.html` è il simulatore da aprire nel browser (4,6 MB). `PLAN-ui/LEGGIMI.md` dice quale modulo fa che cosa.
- Si porta lo **stile calcolato finale**, nelle due luci, non il testo della regola. Il riferimento è il codice del prototipo, mai una foto. Le foto servono solo a confermare alla fine.
- Il CSS e l'HTML del prototipo si **spostano** nell'app, non si riscrivono. Si cambia solo ciò che l'app impone: un token che c'è già, il DOM del componente vero, una chiave di testo, un limite del filtro della pelle. Ogni differenza ha il suo motivo: nella tabella «Differenze forzate» qui sotto, o in `eccezioni-cornice-<x>.json` con il rimando «PLAN.md T<n>».
- I nomi del prototipo diventano quelli dell'app così:

| Prototipo | App |
|---|---|
| `--line` come altezza della riga in alto | `--titlebar-h` |
| `--line` come altezza della testata e della riga di stato | `--sheet-head-h` |
| `--line` come colore di un filo | `--border` |
| `--side-w` | `--sidebar-w` |
| `--insp-w` | `--inspector-w` |
| `--state` | `--duration-state` |
| `--ease` | `--ease` |
| `--f-mono` | `--font-mono` |
| `.m` (pulsante medio) | `.titlebar-btn--m` |
| `.small` (pastiglia piccola) | `.sel-glide--small` |
| `.pane-split[data-dir="row"]` / `[data-dir="col"]` | `.pane-split.row` / `.pane-split.col` |

## Base comune per gli altri piani

Questi nomi li usano anche gli altri piani della cornice. Un altro piano li cita come «dopo T<n> di piano/cornice-finestra».

**Colori (T1).** Sono ruoli facoltativi della ricetta del tema. Stanno nei file generati `apps/client/src/theme/scrittoio/sheet-{light,dark,light-high,dark-high}.css`, **non** in `structure/foundation.css`. Chi li legge scrive sempre la riserva, perché un tema di terzi può non averli:

| Token | Valore chiaro / scuro | Come si legge |
|---|---|---|
| `--page` | #f3f7f4 / #050b07 | `var(--page, var(--bg))` |
| `--chip` | #fff / #17221b | `var(--chip, var(--bg-elev))` |
| `--sel` | accento al 10% / 15% | `var(--sel, color-mix(in srgb, var(--accent) 10%, transparent))` |
| `--block` | accento al 4,5% / 6% | `var(--block, color-mix(in srgb, var(--accent) 5%, transparent))` |
| `--slip` | #dde9e2 / #0d1c13 | `var(--slip, var(--bg-panel))` |
| `--ins`, `--del` | come `--doc-ins` / `--doc-del` | `var(--ins, var(--doc-link))`, `var(--del, var(--doc-danger))` |
| `--ins-wash`, `--del-wash`, `--chg-wash` | velo al 10/14%, 8/12%, avviso al 10/14% | `var(--ins-wash, transparent)` e simili |
| `--ink-bg`, `--ink-fg` | #1b2620 / #e9efeb, #eef3f0 / #142019 | `var(--ink-bg, var(--doc-tooltip-bg))`, `var(--ink-fg, var(--bg))` |
| `--ink-accent`, `--ink-muted`, `--ink-warning`, `--ink-danger` | #8fe0b5 / #006e46, #afb6b2 / #545e58, #f0b357 / #7d4d00, #ff8f86 / #b0111a | `var(--ink-accent, var(--accent))` e simili |
| `--g1` … `--g6` | i colori del documento | `var(--gN, var(--accent))` |
| `--g7`, `--g8` | #5d6b00 / #c2cb72, #1f6f73 / #7fcdd1 | `var(--gN, var(--accent))` |
| `--check-a`, `--check-b` | #e6ebe7 / #2a332d, #fff / #1b221e | `var(--check-a, var(--bg-panel))`, `var(--check-b, var(--bg))` |

**Ombre (T1).** `--shadow-sheet` (ricalcolata), `--shadow-sheet-focus` (resta com'è), `--shadow-raise`, `--shadow-pop`.

**Misure (T1).** Sono in `apps/client/src/theme/scrittoio/measures.ts` (`CHROME_MEASURES`, `[ampio, stretto]`). I valori ampi stanno anche in `structure/foundation.css`:

| Token | Valore |
|---|---|
| `--titlebar-h` | 30 / 26 |
| `--chrome-btn` | 24 / 22 |
| `--win-ctrl-w` | 24 / 22 |
| `--rail-w` | 40 / 28 |
| `--rail-target` | 28 / 24 |
| `--tree-indent` | 14 / 8 |
| `--drawer-head-h` | 44 / 28 |
| `--sidebar-w` | 248 / 216 |
| `--inspector-w` | 284 / 216 |
| `--sheet-head-h` | 30, fisso (il foglio non cambia con la compattezza) |
| `--tab-h` | 34, come oggi |
| `--mobile-top-ref`, `--mobile-rail-ref` (nuovi) | 40 / 28 e 44 / 28: le misure del telefono di oggi, ferme |

**Moto (T1, T4).**
- `GLIDE` e `SLIDE` si importano da `apps/client/src/moto/spring.ts`.
- `--duration-state` (il `--state` del prototipo, 90 ms) e `--ease`.
- `createGlider` sta in `apps/client/src/moto/glider.ts`.

**Classi (T4).** Stanno in `apps/client/src/theme/scrittoio/skin/cornice.css`, con anatomia in `anatomia/cornice.ts`:
- `.titlebar-btn` e `.titlebar-btn--m`;
- `.sel-glide` e `.sel-glide--small`;
- `.segm` con `.segm > .thumb`, dal componente `createSegm` di `apps/client/src/kit/segm.ts`.

**Impostazioni (T3).**
- Le chiavi: `chrome.tabs` (`head` | `tabs`), `chrome.keys` (`min` | `show`), `chrome.panes.max` (numero).
- Le applica `apps/client/src/state/chrome-prefs.ts`: mette gli attributi `:root[data-tabs]` e `:root[data-keys]`, dà `paneMax()` e manda l'evento `fub:chrome-prefs`.

**Altri pezzi.**
- `.tree-row` con la sua pastiglia (T8): la usa il piano delle impostazioni.
- La testata `.pane-head`, con lo spazio vuoto `.ph-r` per i pulsanti di un altro piano (T9). `.lk-btn` va lì, dopo T9.
- La riga dei suggerimenti `hints-row.ts` dentro la riga di stato (T11).
- La linguetta della shell `registerShellTab` (T19): per il piano delle impostazioni, forse anche per quello del grafo.
- La mappa minuscola dei riquadri `.ph-map` (T16).
- Il codice comune del banco `apps/client/bench/conformita/cornice/comuni.mjs` (T4).

## Regole comuni a tutti i compiti

1. **Testi.** `catalog-it-finestra.ts` e `catalog-en-finestra.ts` li crea T1, con una sezione vuota per ogni compito: `// T<n> · <titolo>` … `// fine T<n>`, con una riga vuota fra le sezioni. Ogni compito scrive solo dentro la sua sezione. È la sola eccezione scritta alla regola dei Tocca separati nella stessa ondata. I testi già esistenti si riusano. Un testo nuovo va in queste due parti, mai in `strings.ts`.
2. **Pelle.** Al massimo una parte nuova della pelle per ondata: `cornice` (T4), `pane-head` (T9), `notices` (T13), `tab-switcher` (T16). Una parte nuova tocca quattro posti: il CSS, `anatomia/<parte>.ts`, `skin/order.ts` (`ORDER`) e l'import in `anatomia.ts` (`DECLARED`). Le regole `@container` e le proprietà che il filtro della pelle rifiuta vanno nei file di `theme/scrittoio/structure/` già esistenti; niente file di struttura nuovi.
3. **File generati.** Non si scrivono a mano e non stanno nei Tocca: `theme/scrittoio/skin.css`, `structure.css`, `sheet-*.css`, `bench/conformita/editor.json` e `*-animazioni.json`, `cornice-*.json`. Ogni compito li rigenera col loro comando (`npm run theme:generate && npm run theme:verify`; `estrai`) e li mette nel suo commit. Chi unisce due compiti della stessa ondata li rigenera, invece di risolvere i conflitti a mano.
4. **Banco della conformità.** Ogni compito grafico ha la sua mappa `apps/client/bench/conformita/mappa-cornice-<x>.mjs`:
   - importa `PROTOTIPO`, `STATI` e `TRADUZIONE` da `cornice/comuni.mjs`;
   - dichiara `PEZZI` e `DA_COPRIRE` completi, e `ANIMAZIONI` con `DA_COPRIRE_ANIMAZIONI` per ogni moto che porta;
   - il lato app usa una **scena che c'è già** più un `prepara`. Niente scene nuove: una scena nuova è una foto di riferimento in più, e `bench/scene.mjs` diventerebbe un file conteso;
   - l'estrazione è fissata al commit che ha aggiunto il simulatore:
     ```bash
     REV=$(git log --format=%H --diff-filter=A -- PLAN-ui/fub-simulatore.html | tail -1)
     node bench/conformita/estrai.mjs cornice-<x> --rev=$REV
     node bench/conformita/animazioni.mjs --estrai cornice-<x> --rev=$REV
     ```
   - verde vuol dire: `npm run bench:conformita -- --prototipo=cornice-<x>` e `npm run bench:animazioni -- --prototipo=cornice-<x>`, col moto pieno e ridotto, nelle due luci, senza proprietà scoperte. Ogni eccezione ha il motivo e il rimando.
5. **Mappa dell'editor.** Quando un compito sposta un pezzo della cornice che la mappa dell'editor misurava, toglie quel pezzo da lì (`bench/conformita/editor/*.mjs`) e lo porta nella sua mappa. Poi rigenera `editor.json` con `node bench/conformita/estrai.mjs editor --rev=9a4cf1e94` (il commit del prototipo dell'editor), pulisce `eccezioni-editor.json` e aggiorna l'attesa di `confronto.test.ts` sulle aree escluse.
6. **Controlli pesanti.** `scripts/check.sh` in ogni modo, `cargo nextest` su tutto il workspace, le build di rilascio e `npm run bench:*` passano dalla coda: `nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh <comando>`, in background.
7. **Righe.** Un file sorgente (CSS compreso) resta entro 1500 righe. Un file che le supera si divide in un file nuovo nella stessa cartella. I file sopra il limite hanno un tetto in `.github/scripts/source-size-ceilings.txt` e non crescono: `desktop-shell.ts` 1547, `explorer.ts` 1600, `catalog.rs` 1627, `document.ts` (che T2 riporta sotto 1500). File vicini al limite da toccare con attenzione: `state/layout.ts` 1310, `skin/sheets.css` 1250, `launcher/launcher.ts` 1206, `skin/launcher.css` 1118.
8. **Telefono.** Ogni cambio di DOM o di stile vale solo sul computer. `mobile.html` non cambia. Il test `apps/client/src/shells/scrittoio/mobile/mobile-html.test.ts` vuole gli stessi id nelle due pagine: chi toglie un id da `index.html` lo aggiunge alla lista degli id solo del telefono, col motivo «D8: il telefono resta com'è».
9. **Guardare l'interfaccia.** Con la skill `banco`: le due luci, finestra stretta (760) e larga (1100), stati vuoti e d'errore, il fuoco. Le foto di riferimento cambiano: le scatta il runner (`baseline.yml`), mai questa macchina.

## Differenze forzate dal prototipo

| Il prototipo | L'app | Perché | Task |
|---|---|---|---|
| `.win-grip` per ridimensionare, angoli e ombra di `.app` | niente | la finestra senza bordi la ridimensiona già tao, e gli angoli li disegna il sistema | T7 |
| larghezza minima 760 | `minWidth` 720 in `crates/fub-app/tauri.conf.json` (oggi 800) | la finestra stretta del prototipo, 760, deve entrare con un margine | T7 |
| la barra dei menu non c'è | sul computer niente menubar; i cinque menu diventano sottomenu del menu di Fub (D10). Sul telefono resta la ricerca nei menu | «Cerca o esegui» trova gli stessi comandi; il telefono resta com'è (D8) | T7 |
| la pillola al centro non c'è | tolta da `index.html`; `frame/pill.ts` resta | il telefono la usa (`mobile.html`) | T7 |
| il commutatore si apre con Ctrl Spazio | Ctrl Tab (il comando `shell.tab.recent`) | Ctrl Spazio serviva solo al simulatore, che nel browser non può prendere Ctrl Tab | T16 |
| `.sw-veil` con `backdrop-filter` | senza | il filtro della pelle lo vieta: su WebKitGTK blocca la finestra | T16 |
| `@container` e `touch-action` nelle regole dei pezzi | nei file di `structure/` | il filtro della pelle accetta solo `@keyframes` e `@media` | T9, T10, T11, T13, T16, T17 |
| l'ombra del foglio con la sfocatura | `sheetShadow` scritta con `sharpLayers`, strati netti | WebKitGTK senza GPU rallenta con le ombre sfocate grandi; eccezione su `box-shadow` | T1 |
| zoom e adatta nella riga di stato | nel menu ⋯ del riquadro, sotto «Pagina» | la riga di stato del prototipo non li ha, e non devono perdersi | T11 |
| «Salvato» sempre nella testata | `.save-state` nella testata solo con un errore o un conflitto | la riga di stato dice già «Salvato» | T9 |
| «Apri a lato» (palette.js, core.js, tabs.js) e «Apri accanto» (tree.js) | sempre «Apri accanto» | una parola sola per lo stesso gesto | T15 |
| le pillole `.pl` | restano `.tab-entry` / `.tab` / `.tab-name` / `.tab-close` dentro `.ph-tabs[role=tablist]` | i test, la tastiera e il lettore di schermo le conoscono già | T10 |
| trascinare dall'albero al riquadro con i puntatori | resta il trascinamento HTML5 | porta anche i file da fuori della finestra; la testata invece usa i puntatori, come il prototipo | T15 |
| `:` nel lanciatore | resta | c'è già nell'app (vai alla riga) | T5 |
| Alt↵ «Sbircia» | `openIn` / sbirciata dell'app (`frame/peek.ts`) | c'è già | T5 |

## T1 · Token e misure

Perché: È la base comune. Gli altri piani usano questi colori, ombre e misure.
Tocca:
- `apps/client/src/theme/scrittoio/recipe.ts`, `apps/client/src/theme/scrittoio/profile.ts`, `apps/client/src/theme/recipe.test.ts`
- `apps/client/src/theme/scrittoio/measures.ts`, `apps/client/src/theme/scrittoio/measures.test.ts`
- `apps/client/src/theme/scrittoio/structure/foundation.css`, `apps/client/src/theme/structure.test.ts`, `apps/client/src/theme/scrittoio/gate.test.ts`
- `apps/client/bench/scene/shell-lanciatore-avvio.mjs` (solo la riga 68)
- `apps/client/src/shells/scrittoio/mobile/mobile.css`
- `apps/client/src/moto/spring.ts`, `apps/client/src/editors/grid/grid-motion.ts`
- `apps/client/src/i18n/catalog-it-finestra.ts` (nuovo), `apps/client/src/i18n/catalog-en-finestra.ts` (nuovo), `apps/client/src/i18n/catalog.ts`, `apps/client/src/i18n/catalog-en.ts`
- documentazione: `docs/reference/theme-ipc.md`, `docs/architecture/frontend-and-ipc.md`, `docs/reference/permissions-and-security.md`, `docs/architecture/phone-frame.md`
Non toccare: `skin/foundation.css` (i colori non vanno nella pelle); i token che il prototipo ha e l'app no (tabella sotto); `--shadow-sheet-focus`.
Dipende da: nessuno
Cosa fare:
- In `recipe.ts` aggiungi `CORNICE_ROLES`: 26 ruoli facoltativi della ricetta, con i valori della tabella «Colori» della base comune, nelle due luci. Il contrasto alto usa gli stessi valori, come le altre ombre e i ruoli di oggi. Il test sul numero dei ruoli cresce di 26.
- Non si portano:
  - `--guide`, `--sheet-ring`, `--raise-ring`: l'app disegna gli anelli dentro le ombre;
  - `--shadow-tongue`: è dei disegni del piano Scrivania;
  - `--graph-node`: è del piano del grafo;
  - `--svr-shadow`: è del piano del disegno.
  Scrivi il motivo di ognuno in un commento accanto a `CORNICE_ROLES`.
- `--head-bg`, `--pill` e `--pill-on` non sono token. Restano `color-mix` dentro la pelle (T9, T10).
- Ricalcola `sheetShadow(light, false)` col prototipo (tokens.css): un anello netto, poi
  - di giorno gli strati `[1,2,0,5]`, `[8,22,-10,14]`, `[24,48,-26,20]`, inchiostro `20 44 30`;
  - di notte `[10,30,-12,60]`, inchiostro `0 0 0`, con un anello bianco al 4%.
  Resta scritta con `sharpLayers` (vedi «Differenze forzate»). Confronta `raiseShadow` e `popShadow` col prototipo: oggi coincidono, lasciale.
- In `measures.ts` (`CHROME_MEASURES`) metti i valori della tabella «Misure». Aggiorna i valori ampi in `structure/foundation.css`: `--titlebar-h` 30 (riga 18), `--rail-w` 40 (riga 21), `--sheet-head-h` 30 (riga 45). Sul telefono `--sheet-head-h` resta `var(--touch)`.
- Aggiungi `--mobile-top-ref` e `--mobile-rail-ref` a `CHROME_MEASURES` e a `STRUCTURE_TOKEN` in `theme/structure.test.ts`. `mobile/mobile.css` (righe 36–38) li usa al posto di `--titlebar-h` e `--rail-w`: il telefono non cambia misura.
- Sposta `GLIDE` e `SLIDE` in `moto/spring.ts` (esportati, col loro commento). `grid-motion.ts` li importa e li riesporta col nome di oggi, così la griglia non cambia.
- Crea `catalog-it-finestra.ts` (`IT_FINESTRA`) e `catalog-en-finestra.ts` (`EN_FINESTRA`), come le altre parti del catalogo (`catalog-it-esplora.ts`). Mettici le sezioni vuote `// T1 · …` … `// fine T19` di tutti i compiti, e spargile in `catalog.ts` e `catalog-en.ts`.
- Aggiorna i test che fissano le misure vecchie: `gate.test.ts:127` (titlebar da 28 a 26), la riga 68 di `shell-lanciatore-avvio.mjs`, e ogni altro trovato con `grep -rn "titlebar-h: 28\|rail-w: 28" apps/client/src`.
- Documentazione:
  - `theme-ipc.md` e `permissions-and-security.md`: i ruoli nuovi della ricetta e le riserve;
  - `frontend-and-ipc.md`: le misure;
  - `phone-frame.md`: le misure ferme del telefono.
Dal prototipo: tokens.css 3–28.
Casi limite:
- un tema di terzi senza i ruoli nuovi: le riserve danno un colore leggibile;
- il contrasto alto;
- compattezza da 0 a 4;
- il telefono identico a oggi (foto del banco `mobile` senza differenze).
Fatto quando:
- `npm run theme:verify` è verde;
- `recipe.test.ts` conta 26 ruoli in più;
- `measures.test.ts` e `gate.test.ts` passano coi valori nuovi;
- sul telefono le misure calcolate di barra e binario sono quelle di prima (un test in `structure.test.ts`).
Prova: scripts/check.sh --rapido
Stato: [~] pronto su finestra/t1-token-e-misure @ cefa6cbdc (da revisionare e integrare in integra/finestra-1)

## T2 · Dividere il pannello dei documenti

Perché: `panels/document.ts` ha 1921 righe e un tetto di 1934. Testata, pillole e riquadri cambiano in tre compiti diversi: servono tre file.
Tocca:
- `apps/client/src/panels/document.ts`
- `apps/client/src/panels/document-frames.ts` (nuovo), `apps/client/src/panels/document-tabs.ts` (nuovo), `apps/client/src/panels/document-head.ts` (nuovo)
- `.github/scripts/source-size-ceilings.txt`
- la sola riga `import` dei file che usano un nome spostato
Non toccare: il comportamento. È uno spostamento puro: nessuna riga cambia, a parte gli import e gli export.
Dipende da: nessuno
Cosa fare:
- In `document-frames.ts` sposta i tipi e le mappe condivise: `PaneFrame` (oggi riga 158), le mappe dei riquadri, le dipendenze, `panesEl` e `paneStatusEl`.
- In `document-tabs.ts` sposta il disegno della striscia delle linguette (oggi righe 655–1200). `drawEmptyPane` (riga 766) resta in `document.ts`.
- In `document-head.ts` sposta la barra del riquadro e il suo menu (oggi righe 1201–1528, con `openPaneMenu`).
- Niente import circolari usati al caricamento: ciò che serve a più file sta in `document-frames.ts`.
- Lancia `node .github/scripts/check-source-size.mjs --aggiorna`: `document.ts` scende sotto 1500 e la sua riga esce dai tetti. Solo T2 lo fa in quest'ondata.
- Controlla con grep che nessuna pagina di `docs/` nomini le funzioni spostate col loro file. Se ne trovi, aggiorna il percorso.
Dal prototipo: nessuno.
Casi limite: un test che importa da `document.ts` un nome spostato: aggiorna l'import. Nessun export di comodo per non toccarlo.
Fatto quando:
- `npm run typecheck` e i test di `panels/` passano senza cambiare nessuna attesa;
- `document.ts` sotto 1500 righe;
- ogni file nuovo sotto 1500;
- `git diff --stat` mostra righe spostate, non riscritte (`git diff -M --color-moved` le colora tutte come spostate).
Prova: scripts/check.sh --rapido
Stato: [~] pronto su finestra/t2-dividi-document @ 535b72881 (da revisionare e integrare in integra/finestra-1)

## T3 · Impostazioni della cornice

Perché: Le pillole, la riga dei tasti e il numero massimo di riquadri sono scelte della persona: servono tre chiavi con valori di serie sicuri.
Tocca:
- `crates/fub-host/src/settings/keys.rs`, `crates/fub-host/src/settings/specs.rs`, `crates/fub-host/src/settings/catalog_keys.rs`, `crates/fub-host/src/settings/catalog.rs` (solo due righe), `crates/fub-host/src/settings/tests.rs`, `crates/fub-host/src/settings/catalog_chrome.rs` (nuovo), `crates/fub-host/src/settings.rs` (la riga `mod`)
- `apps/client/src/state/chrome-prefs.ts` (nuovo), `apps/client/src/state/chrome-prefs.test.ts` (nuovo)
- `apps/client/src/desktop-shell.ts` (saldo zero righe)
- documentazione: `docs/architecture/setting-values.md`, `docs/architecture/shell-behaviours.md`
Non toccare: `ui/shell-ids.generated.ts` a mano (rigeneralo col comando scritto nella sua intestazione); la pagina delle impostazioni (la disegna il piano `cornice-impostazioni`).
Dipende da: nessuno
Cosa fare:
- In `keys.rs`:
  - `CHROME_TABS = "chrome.tabs"`, scelta `head` | `tabs`, di serie `head` (D1);
  - `CHROME_KEYS = "chrome.keys"`, scelta `min` | `show`, di serie `min` (D2);
  - `CHROME_PANES_MAX = "chrome.panes.max"`, numero da 2 a 8, di serie 4 (D7).
  Ognuna col commento che dice cosa fa.
- In `specs.rs` le tre voci vanno nel gruppo della cornice, con la stessa portata di `chrome.compactness`.
- Le chiavi dei testi vanno in `catalog_keys.rs`. I testi italiani e inglesi vanno in `catalog_chrome.rs`, con due funzioni `chrome_it(it)` / `chrome_en(en)` chiamate da `catalog.rs`, come `catalog_math.rs`. `catalog.rs` è al tetto: crescono solo le due righe di chiamata.
- `state/chrome-prefs.ts`:
  - `applyChromePrefs(entries: SettingEntry[]): void` mette `document.documentElement.dataset.tabs` e `dataset.keys`;
  - `paneMax(): number` dà il numero di serie finché le impostazioni non sono arrivate;
  - quando un valore cambia, manda `window.dispatchEvent(new CustomEvent("fub:chrome-prefs"))`;
  - un valore sconosciuto o assente vale quello di serie.
- In `desktop-shell.ts` chiama `applyChromePrefs(entries)` dentro `apply`. Il file è al tetto (1547): per ogni riga che aggiungi, sposta in `chrome-prefs.ts` una riga che già c'è (per esempio l'attributo `data-status-off`).
- Le tre chiavi stanno nel form generico: non vanno in `SETTINGS_WITH_THEIR_OWN_GESTURE`.
- Documentazione: le chiavi in `setting-values.md`, il loro effetto in `shell-behaviours.md`.
Dal prototipo: vault.js 165–167 (le preferenze), tabs.js 14 (`data-tabs`), overlays.css 39 e switcher.css 50 (`data-keys`).
Casi limite:
- un valore fuori lista o fuori intervallo nel file delle impostazioni: vale quello di serie, e il file non si riscrive;
- impostazioni non ancora caricate.
Fatto quando:
- `cargo nextest run -p fub-host settings` è verde, con un test per ogni chiave (valore di serie, valore sbagliato);
- `chrome-prefs.test.ts` mostra gli attributi su `:root`, l'evento e `paneMax()` con i casi limite.
Prova: scripts/check.sh --rapido
Stato: [~] pronto su finestra/t3-impostazioni-cornice @ 7557bcce8 (da revisionare e integrare in integra/finestra-1)

## T4 · Pezzi comuni della cornice

Perché: Pulsanti, pastiglia che scivola e scelta a segmenti servono a quasi tutti gli altri compiti e agli altri piani.
Tocca:
- `apps/client/src/moto/glider.ts` (nuovo), `apps/client/src/moto/glider.test.ts` (nuovo), `apps/client/src/moto/index.ts`
- `apps/client/src/kit/segm.ts` (nuovo), `apps/client/src/kit/segm.test.ts` (nuovo), `apps/client/src/kit/form.ts`, `apps/client/src/kit/index.ts`
- `apps/client/src/theme/scrittoio/skin/cornice.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/cornice.ts` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`
- `apps/client/src/theme/scrittoio/skin/frame.css`, `apps/client/src/theme/scrittoio/anatomia/frame.ts`
- `apps/client/src/theme/scrittoio/skin/controls.css`, `apps/client/src/theme/scrittoio/anatomia/controls.ts`
- `apps/client/bench/conformita/cornice/comuni.mjs` (nuovo), `apps/client/bench/conformita/mappa-cornice-base.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-base.json` (nuovo)
- la sezione T4 di `catalog-it-finestra.ts` e `catalog-en-finestra.ts`
- documentazione: `docs/development/visual-bench.md`
Non toccare:
- la pastiglia dei menu (`ui/menu.ts`, `ui/menu-enter.ts`, `[data-kit-glide]`): resta com'è. Rifarla col glider è un lavoro a sé;
- `formChoice` resta com'è fuori dalla parte comune estratta.
Dipende da: T1
Cosa fare:
- `moto/glider.ts` esporta `createGlider(track: HTMLElement, glide: HTMLElement, options?: { spring?: Spring; lifetime: Lifetime }): { to(target: HTMLElement | null, options?: { instant?: boolean }): void; dispose(): void }`:
  - porta `glide` sul rettangolo di `target`, misurato rispetto a `track`, con `springValue` (`moto/value.ts`) e la molla `GLIDE` di serie;
  - `null` lo spegne (`opacity: 0`);
  - col moto ridotto, o con `instant`, salta senza moto;
  - non legge il layout a ogni fotogramma: misura una volta per spostamento;
  - è il `glider` di core.js 77.
- `kit/segm.ts` esporta `createSegm(options: { label: string; choices: { value: string; label: string; icon?: string }[]; value: string; onChange(value: string): void; lifetime: Lifetime }): { element: HTMLElement; value(): string; set(value: string, animate?: boolean): void }`:
  - disegna un `div.segm[role=radiogroup]` con i pulsanti `role=radio` e un `i.thumb` mosso da `createGlider`;
  - le frecce: estrai da `formChoice` la gestione delle frecce in una funzione di `kit/form.ts`, `radioKeys(buttons, choose, lifetime)`, e usala nei due.
- `skin/cornice.css` (parte nuova `cornice`):
  - `.titlebar-btn` e `.titlebar-btn--m`, spostati da `skin/frame.css` (righe 172–230) e da `anatomia/frame.ts`, poi allineati a frame.css 10–17;
  - `.sel-glide` e `.sel-glide--small` (frame.css 61–68);
  - `.segm` e `.segm > .thumb` (tokens.css 96–102);
  - i colori forzati di frame.css 255.
- Il suggerimento `.shell-tooltip` in `skin/controls.css` prende l'inchiostro (`--ink-bg` / `--ink-fg` con riserva) e le misure di overlays.css 22–23.
- `bench/conformita/cornice/comuni.mjs`:
  - `PROTOTIPO = { nome: "cornice-<area>", ramo: "piano/cornice-finestra", file: "PLAN-ui/fub-simulatore.html", radice: "#app", comandi }`, dove `comandi` clicca `#luce [data-v=…]`, `#finestra [data-v=760|1100]` e `#passo [data-v=1]`;
  - `STATI`: chiaro e scuro × 760 e 1100;
  - `TRADUZIONE`: la tabella «Come leggere».
  Ogni mappa lo importa e cambia solo `nome`.
- `mappa-cornice-base.mjs` misura il pulsante della barra, la pastiglia e il suggerimento, sulla scena della cornice che c'è già. La scelta a segmenti non ha ancora un posto nell'app: la misura la mappa del primo compito che la monta. Qui sta in `DA_COPRIRE` col motivo «la monta il primo che la usa». Niente pagine nuove nel banco.
- Perché pezzi nuovi e non quelli del kit: il kit ha `markGlideHost` (`kit/row.ts`), ma è solo un segno per la pastiglia dei menu, che vive dentro `ui/menu.ts`. Non c'è un pezzo che muove una pastiglia qualsiasi. `formChoice` (`kit/form.ts`) è una scelta a segmenti senza pastiglia: `createSegm` ne riusa le frecce invece di copiarle.
- In `visual-bench.md` aggiungi un paragrafo su `cornice/comuni.mjs`, sui nomi `mappa-cornice-<x>` e sul `--rev` fissato.
Dal prototipo: frame.css 10–17, 61–68, 255; overlays.css 22–23; tokens.css 96–102; core.js 77 (glider), 137 (suggerimento).
Casi limite:
- il glider su un bersaglio staccato dal documento o nascosto: si spegne;
- un ridimensionamento della finestra a metà moto;
- il moto ridotto;
- i colori forzati;
- `createSegm` con una sola scelta, o con un valore che non c'è.
Fatto quando:
- `glider.test.ts` e `segm.test.ts` passano (moto ridotto, `null`, frecce);
- `npm run bench:conformita -- --prototipo=cornice-base` è verde nelle due luci;
- `npm run theme:verify` è verde;
- le foto della cornice non cambiano più di quanto il pulsante allineato spiega.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T5 · Lanciatore su tutta la finestra, con le impostazioni

Perché: Nel prototipo il lanciatore copre la finestra intera e trova anche le impostazioni (D6). Senza pillola in alto, non può più nascere da lì.
Tocca:
- `apps/client/src/shells/scrittoio/launcher/model.ts`, `apps/client/src/shells/scrittoio/launcher/model.test.ts`, `apps/client/src/shells/scrittoio/launcher/sources.ts`, `apps/client/src/shells/scrittoio/launcher/sources.test.ts`, `apps/client/src/shells/scrittoio/launcher/launcher.ts`, `apps/client/src/shells/scrittoio/launcher/launcher.test.ts`, `apps/client/src/shells/scrittoio/launcher/launcher.css`
- `apps/client/src/shells/scrittoio/launcher/settings-mode.ts` (nuovo), `apps/client/src/shells/scrittoio/launcher/settings-mode.test.ts` (nuovo)
- `apps/client/src/theme/scrittoio/skin/launcher.css`, `apps/client/src/theme/scrittoio/anatomia/launcher.ts`
- banco, i clic su `#pill` che aprono il lanciatore: `apps/client/bench/gesti/voci-formule-lanciatore-menu-pagina.mjs`, `apps/client/bench/scene/shell-lanciatore-avvio.mjs`, `apps/client/bench/scene/altre-pagine.mjs`, `apps/client/bench/scene/gesti-scrittura.mjs`, `apps/client/bench/conformita/editor/viste-aree.mjs`, `apps/client/bench/motion-choreographies.mjs`
- la mappa dell'editor: `apps/client/bench/conformita/editor/pezzi-lanciatore-menu.mjs`, `apps/client/bench/conformita/editor/animazioni.mjs`, `apps/client/bench/conformita/eccezioni-editor.json`, `apps/client/bench/conformita/eccezioni-editor-animazioni.json`
- `apps/client/bench/conformita/mappa-cornice-lanciatore.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-lanciatore.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-lanciatore-animazioni.json` (nuovo)
- la sezione T5 dei cataloghi
- documentazione: `docs/product/command-space.md`
Non toccare:
- la pillola (`frame/pill.ts`, `index.html`): la toglie T7;
- il modo `|` dei workspace (T17);
- `launcher.ts` oltre 1500 righe: se serve spazio, la parte nuova sta in `settings-mode.ts`.
Dipende da: T3, T4
Cosa fare:
- Il lanciatore si apre al posto di `.win-k` (overlays.css 32–41): sopra tutta la finestra (`inset: 0`, `z-index` sopra i fogli), col velo che lascia scoperta la barra in alto (`padding-top` = `--titlebar-h` + 4). Non si allarga più dalla pillola. La coreografia «la pillola si allarga» di `motion-choreographies.mjs` (riga 610) diventa quella del prototipo: il velo sfuma e la scheda scende.
- La riga dei tasti `.k-foot` c'è solo con `:root[data-keys="show"]` (D2).
- Il modo `,` (impostazioni) in `model.ts`, accanto agli altri prefissi:
  - `settings-mode.ts` legge le voci con la stessa porta che usa la pagina delle impostazioni (le voci con titolo, descrizione e gruppo) e le cerca col motore di ricerca del lanciatore;
  - in «Tutto», le impostazioni che somigliano alla parola compaiono in un gruppo loro, dopo i file e i comandi;
  - ↵ apre la pagina delle impostazioni sulla voce;
  - Ctrl↵ su un interruttore lo accende o lo spegne senza aprire niente, e la riga lo dice («Acceso» / «Spento»). Su una voce che non è un interruttore, Ctrl↵ fa come ↵ (D6).
- I clic su `#pill` nel banco diventano la scorciatoia del comando `shell.switcher` (`Control+o`); senza vault, `shell.palette` (`Control+Shift+p`). Così T7 può togliere la pillola.
- La mappa dell'editor: i pezzi `lanciatore.*` e l'animazione `lanciatore.velo` che misurano la posizione o il velo passano a `mappa-cornice-lanciatore.mjs`. Il prototipo nuovo è la fonte; nella mappa dell'editor restano i pezzi interni che non cambiano. Regola comune 5.
- `mappa-cornice-lanciatore.mjs`: il velo, la scheda, il campo, i modi, una riga, la riga dei tasti con `data-keys=show`, il gruppo delle impostazioni; le animazioni di apertura e chiusura.
- `command-space.md`: il lanciatore non nasce più dalla pillola; il modo `,`.
Dal prototipo: overlays.css 32–41; palette.js (il modo `,` e la sua riga).
Casi limite:
- nessuna impostazione trovata;
- un interruttore bloccato da un criterio (Ctrl↵ non fa nulla e dice perché);
- Ctrl↵ mentre la scrittura del file delle impostazioni fallisce: il valore di prima resta e la riga dice l'errore;
- finestra stretta (760);
- Esc;
- il fuoco torna dove era.
Fatto quando:
- `settings-mode.test.ts` copre ↵, Ctrl↵ su un interruttore, Ctrl↵ su una scelta, la scrittura fallita;
- `npm run bench:conformita -- --prototipo=cornice-lanciatore` e `npm run bench:animazioni -- --prototipo=cornice-lanciatore` sono verdi;
- la mappa dell'editor resta verde;
- nel banco nessun clic su `#pill` (`grep -rn '"#pill"' apps/client/bench` vuoto).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T6 · Fogli affiancati

Perché: Il prototipo ha fino a quattro fogli: ognuno è una carta con la sua ombra, a 8 px dagli altri, col divisore sottile e la barra di scorrimento sul bordo.
Tocca:
- `apps/client/src/state/layout-limits.ts` (nuovo), `apps/client/src/state/layout-limits.test.ts` (nuovo)
- `apps/client/src/state/layout-moves.ts` (nuovo), `apps/client/src/state/layout-moves.test.ts` (nuovo)
- `apps/client/src/state/layout.ts` (solo la guardia in `split`)
- `apps/client/src/panels/pane-bar.ts` (nuovo), `apps/client/src/panels/pane-bar.test.ts` (nuovo), `apps/client/src/panels/document.ts`
- `apps/client/src/theme/scrittoio/skin/sheets.css`, `apps/client/src/theme/scrittoio/anatomia/sheets.ts`
- `apps/client/bench/conformita/mappa-cornice-pannelli.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-pannelli.json` (nuovo)
- la sezione T6 dei cataloghi
- documentazione: `docs/architecture/shell-behaviours.md`
Non toccare: la testata (T9) e le linguette (T10); `.pane-tabs` (resta per il telefono e la finestra documento).
Dipende da: T2, T3
Cosa fare:
- `layout-limits.ts`: `canSplit(l: Layout): boolean` dice se i riquadri sono meno di `paneMax()`. In `layout.ts`, `split` chiama `canSplit` e non divide oltre il limite. Il comando, se rifiutato, lo dice con un avviso breve («Al massimo N riquadri: si cambia in Impostazioni»). Una disposizione salvata con più riquadri si apre intera (D7).
- `layout-moves.ts`, regole pure per T15:
  - `swapPanes(a, b, l)` scambia due riquadri;
  - `movePane(id, target, edge: "left" | "right" | "top" | "bottom", l)` stacca un riquadro e lo rimette sul lato di un altro.
  Tutte e due tengono il fuoco sul riquadro mosso e non perdono linguette.
- La carta del riquadro: `.pane::before` con `--shadow-sheet` per quello a fuoco; `--shadow-raise` per gli altri quando i riquadri sono più d'uno (frame.css 104–107).
- Le misure del prototipo: `PANE_MIN` 300, `PANE_MIN_H` 180, `GAP` 8. I divisori sono `.pane-divider` (frame.css 110–118): verticale dentro gli 8 px, orizzontale sul bordo di sopra; `data-snap` quando aggancia. Nell'app `.pane-split.row/.col`.
- `pane-bar.ts`: la barra di scorrimento sul bordo della carta (frame.css 155–161, panes.js 19):
  - legge lo scorrimento della superficie del riquadro con la porta che la superficie già espone (lo scroller del foglio);
  - si trascina; `data-live` mentre scorre, `data-drag` mentre la si prende;
  - nasconde la barra di sistema solo dove la sostituisce;
  - una superficie senza scroller (la tela, il disegno) non ha la barra.
  La monta `document.ts`, accanto a `splitDivider`.
- `shell-behaviours.md`: il limite dei riquadri, scambio e spostamento.
Dal prototipo: frame.css 93–118, 155–161; tabs.css 8–11; panes.js (costanti, `layFit` 234, `paneDivider` 267).
Casi limite:
- quattro riquadri con la finestra stretta: i minimi si rispettano, e il riquadro in più non si apre;
- `chrome.panes.max` abbassato con più riquadri aperti: restano tutti;
- una superficie che cambia scroller (cambio di modalità);
- il foglio più corto della finestra: niente barra;
- il moto ridotto.
Fatto quando:
- `layout-limits.test.ts` e `layout-moves.test.ts` coprono il limite, la disposizione salvata intera, scambio e spostamento sui quattro lati;
- `pane-bar.test.ts` copre il trascinamento e la superficie senza scroller;
- `npm run bench:conformita -- --prototipo=cornice-pannelli` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T7 · Finestra, barra in alto e menu di Fub

Perché: La barra in alto del prototipo ha solo il vault, le frecce, la campanella, l'ispettore e i controlli della finestra. Il logo va in cima al binario e apre il menu di Fub.
Tocca:
- `apps/client/index.html`
- `apps/client/src/theme/scrittoio/skin/frame.css`, `apps/client/src/theme/scrittoio/anatomia/frame.ts`
- `apps/client/src/shells/scrittoio/frame/titlebar-buttons.ts`, `apps/client/src/shells/scrittoio/frame/titlebar-buttons.test.ts`
- `apps/client/src/shells/scrittoio/frame/vault-chip.ts`, `apps/client/src/shells/scrittoio/frame/vault-chip.test.ts`
- `apps/client/src/shells/scrittoio/frame/brand-menu.ts`, `apps/client/src/shells/scrittoio/frame/brand-menu.test.ts`
- `apps/client/src/shells/scrittoio/frame/pill.ts`, `apps/client/src/shells/scrittoio/frame/pill.test.ts` (solo il ramo del computer)
- `apps/client/src/shells/scrittoio/frame/rail.test.ts`
- `apps/client/src/ui/app-menu.ts`, `apps/client/src/ui/app-menu.test.ts`, `apps/client/src/ui/titlebar.ts`, `apps/client/src/ui/views.test.ts`
- `apps/client/src/shells/scrittoio/stage-motion.ts` (solo se un selettore della barra cambia)
- `crates/fub-app/tauri.conf.json`
- `apps/client/src/shells/scrittoio/mobile/mobile-html.test.ts`
- test: `apps/client/src/new-drawing.e2e.test.ts`, `apps/client/src/import-drawing.e2e.test.ts`, `apps/client/src/shell-finestra.e2e.test.ts`
- banco: `apps/client/bench/interaction.mjs`, `apps/client/bench/motion-choreographies.mjs`, `apps/client/bench/scene/shell-cornice.mjs`
- la mappa dell'editor: `apps/client/bench/conformita/editor/pezzi-cornice-pannelli.mjs` (righe 12–43), `apps/client/bench/conformita/confronto.test.ts`, `apps/client/bench/conformita/eccezioni-editor.json`
- `apps/client/bench/conformita/mappa-cornice-finestra.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-finestra.json` (nuovo)
- la sezione T7 dei cataloghi
- documentazione: `docs/architecture/shell-behaviours.md`
Non toccare:
- `#status-band` (T11);
- i pulsanti della campanella `#activity-button` e `#notify-button` (T13);
- `mobile.html`;
- `ui/app-menu-search.ts` (il telefono lo usa ancora);
- il resto del binario (T12).
Dipende da: T1, T4, T5
Cosa fare:
- `index.html`:
  - sposta `#brand-menu` come primo figlio di `#rail` (classe `.brand-mark`, il marcuzzo);
  - togli `#titlebar-center` con `#pill`. Il manico nascosto `#command-search` resta, nascosto, in `#titlebar-left`;
  - togli `nav#app-menu`. I manici nascosti `#app-menu-toggle` e `#open-vault` restano;
  - la barra resta `#topbar`, alta `--titlebar-h`.
- `mobile-html.test.ts`: gli id tolti vanno nella lista solo del telefono (regola comune 8).
- `skin/frame.css`: la riga in alto, il vault, le frecce (`#frame-nav`: `margin-left: 4px`, che va a 0 col cassetto chiuso, tabs.css 42–45) e il logo nel binario, come frame.css 1–29 e 42–60 (solo la parte del logo).
- Il menu di Fub (D10):
  - `ui/app-menu.ts` esporta `appSubmenus(): MenuItem[]`, i cinque menu di oggi (File, Modifica, Vista, Vai, Strumenti) come voci con `submenu`, costruiti con `itemsOf` come la menubar;
  - `frame/brand-menu.ts` sul computer apre un menu con le voci del prototipo (menus.js 3): Nuova nota, Nuovo disegno, Cerca o esegui, Apri il grafo, Apri la Scrivania, separatore, Impostazioni, Aiuto e scorciatoie; poi un separatore e i cinque sottomenu. Una voce che oggi non ha un comando (Apri la Scrivania prima del piano `cornice-margine`) non compare;
  - sul telefono il marchio fa ciò che fa oggi.
- `ui/titlebar.ts` e `ui/app-menu.ts` non si rompono quando `#app-menu` manca (sul computer): controllalo con un test.
- `frame/pill.ts`: togli il ramo `data-pill="command"` e i suoi casi di prova. Il telefono resta com'è.
- `tauri.conf.json`: `minWidth` da 800 a 720.
- Adatta i test e il banco che cliccano `#app-menu > button` (`interaction.mjs` 78–80, `motion-choreographies.mjs` 511, `shell-cornice.mjs` 63): ora si apre il menu di Fub e poi il sottomenu.
- La mappa dell'editor: togli i pezzi `cornice.*` di `pezzi-cornice-pannelli.mjs` (righe 12–43), che ora misura `mappa-cornice-finestra.mjs`. Se nessuna voce esclusa comincia più con `cornice`, aggiorna l'attesa di `confronto.test.ts` (riga 302). Regola comune 5.
- `mappa-cornice-finestra.mjs`: la riga in alto, il vault, le frecce, il logo, il menu di Fub aperto, i controlli della finestra.
- `shell-behaviours.md`: il menu di Fub e la barra in alto.
Dal prototipo: frame.css 1–29 (senza `.win-grip` e senza gli angoli), 42–60 (il logo), 212–222 (la barra in modo concentrazione); tabs.css 1–7, 42–45; menus.js 3.
Casi limite:
- nessun vault aperto: il vault dice «Apri un vault» e il menu ha le voci senza vault;
- finestra a 720;
- cassetto chiuso;
- la cornice di sistema (`chrome.frame` = `system`): niente controlli disegnati;
- modo concentrazione;
- tastiera: Alt apre il menu di Fub e le frecce lo percorrono.
Fatto quando:
- `brand-menu.test.ts` mostra le voci e i cinque sottomenu, e la tastiera;
- `mobile-html.test.ts` è verde con la lista del telefono;
- `npm run bench:conformita -- --prototipo=cornice-finestra` è verde;
- la mappa dell'editor è verde senza `cornice.*`.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T8 · Albero e cassetto

Perché: L'app ha già l'albero e il cassetto. Il piano porta solo le differenze del prototipo: rientri, righe, freccia, velo della cartella, puntino dei file aperti, testata del cassetto.
Tocca:
- `apps/client/src/theme/scrittoio/skin/tree.css`, `apps/client/src/theme/scrittoio/anatomia/tree.ts`
- `apps/client/src/theme/scrittoio/skin/drawers.css`, `apps/client/src/theme/scrittoio/anatomia/drawers.ts`
- `apps/client/src/panels/explorer-rows.ts`, `apps/client/src/panels/explorer-veil.ts` (nuovo), `apps/client/src/panels/explorer-veil.test.ts` (nuovo)
- `apps/client/bench/conformita/mappa-cornice-albero.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-albero.json` (nuovo)
- la sezione T8 dei cataloghi
- documentazione: `docs/product/explorer-and-folders.md`
Non toccare:
- `panels/explorer.ts` (è al tetto, 1600);
- i nomi delle classi delle righe (`.tree-row`, `.row-name`, `.row-count`, `.chevron`, `.row-icon`): i test e-2-e li cercano, e `shell-albero.e2e.test.ts` è di T9 in quest'ondata;
- tree.css 48–58 (blocchi dell'editor) e 59–86 (margine).
Dipende da: T1, T4
Cosa fare:
- Le righe (tree.css 1–37): `--row-pad` 8 e `--row-step` 14 (= `--tree-indent`), altezza 28, raggio 8, la freccia nella colonna delle figure (`.chevron` dell'app = `.twist` del prototipo), le sezioni `.sec`.
- La pastiglia della riga scelta: `.sel-glide` dentro la lista, mossa da `createGlider` (T4). La riga scelta non ha più un fondo suo.
- Il velo della cartella (tree.css 43–47, tree.js 79): `explorer-veil.ts` monta un solo `i.tree-veil` nella lista e lo porta sotto la cartella su cui passa il puntatore e ciò che contiene. Usa `springValue` con `GLIDE`: cresce verso la cartella madre, si stringe al ritorno. Lo monta `explorer-rows.ts`.
- I file aperti (tree.css 87–91, tree.js 116): `.row-open` accanto al nome. Un puntino tenue per un file aperto ma non in vista, d'accento per uno in vista. La mappa dei riquadri al posto del puntino arriva con T16.
- Il cassetto (frame.css 69–92): la testata alta `--drawer-head-h`, i bordi, il divisore `.layout-divider`.
- `explorer-and-folders.md`: il velo e il puntino.
Dal prototipo: frame.css 69–92; tree.css 1–47, 87–91; tree.js 79 (`veilSync`), 100 (`placeTree`), 116 (`markOpen`).
Casi limite:
- un albero di 10 000 righe: il velo non misura a ogni movimento del puntatore, solo al cambio di cartella;
- una cartella chiusa mentre il velo ci sta sopra;
- una riga rinominata;
- compattezza 4 (`--tree-indent` 8);
- il moto ridotto: il velo appare senza moto;
- i colori forzati.
Fatto quando:
- `explorer-veil.test.ts` copre cartella madre e figlia, la cartella chiusa e il moto ridotto;
- `npm run bench:conformita -- --prototipo=cornice-albero` e `npm run bench:animazioni -- --prototipo=cornice-albero` sono verdi;
- i test e-2-e dell'albero passano senza cambiare.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T9 · La testata del riquadro

Perché: Nel prototipo ogni riquadro ha una sola riga in alto. Ci sono il formato, la cartella e il nome, il numerino dei file aperti, e i comandi del riquadro. Si prende per spostare il riquadro.
Tocca:
- `apps/client/src/theme/scrittoio/skin/pane-head.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/pane-head.ts` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`, `apps/client/src/theme/scrittoio/anatomia.test.ts`
- `apps/client/src/panels/document-head.ts`, `apps/client/src/panels/document.ts` (solo `createPane`)
- `apps/client/src/theme/scrittoio/structure/sheets.css`
- test che cercano `.pane-toolbar` sul computer: `apps/client/src/shell-albero.e2e.test.ts`, `apps/client/src/shell-linguette-fuoco.e2e.test.ts`, `apps/client/src/shell-vault-scrittura.e2e.test.ts`, `apps/client/src/shell-riquadri-tela.e2e.test.ts`, `apps/client/src/panels/document.test.ts`, `apps/client/src/panels/standing.test.ts`, `apps/client/src/shells/scrittoio/sheets/save-state.test.ts`, `apps/client/src/shells/scrittoio/sheets/title-rename.test.ts`, `apps/client/src/shells/scrittoio/sheets/heading-thread.test.ts`
- banco: `apps/client/bench/scene/gesti-disegno.mjs`, `apps/client/bench/scene/altre-pagine.mjs`, `apps/client/bench/scene/shell-lanciatore-avvio.mjs`
- `apps/client/bench/conformita/mappa-cornice-testata.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-testata.json` (nuovo)
- la sezione T9 dei cataloghi
- documentazione: `docs/product/editor-and-preview.md` («La testata del foglio»)
Non toccare:
- le linguette (T10);
- la riga di stato (T11);
- `.pane-tabs` e `.pane-toolbar` sul telefono e nella finestra documento;
- `bench/motion-choreographies.mjs` (è di T7 in quest'ondata).
Dipende da: T2, T4, T6
Cosa fare:
- Sul computer (`activeShell().id !== "mobile"`), `createPane` costruisce `.pane-head` al posto di `.pane-toolbar`:
  - `.ph-l`: `.ph-doc` (`.ph-fmt` col chip del formato `.ph-chip[data-f]`, `.ph-dir`, `.ph-name`, `.ph-dirty`), poi `.ph-count`, poi un posto vuoto `.ph-tabs[role=tablist]` che riempie T10;
  - `.ph-grab`: lo spazio che si prende;
  - `.ph-r`: i comandi del riquadro (Dividi, ⋯) e un posto per i pulsanti di altri piani (`.lk-btn` del piano `cornice-margine`);
  - il telefono tiene `.pane-tabs` + `.pane-toolbar`.
- Il nome viene da `tabLabel`, come nella linguetta. La rinomina (doppio clic, F2) e il filo dei titoli (`sheets/title-rename.ts`, `sheets/heading-thread.ts`) si appoggiano al nome nuovo.
- `.save-state` sta in `.ph-r` solo con un errore o un conflitto (vedi «Differenze forzate»).
- Il fondo della testata (tabs.css 12–19): `color-mix` locale (`--head-bg`).
- In `structure/sheets.css`: `.pane-head { touch-action: none }` e `@container pane` a 430 e 350 px (frame.css 200–204: a 430 sparisce la cartella, a 350 il numerino).
- Il menu ⋯ resta `openPaneMenu` (spostato da T2), agganciato al pulsante nuovo.
- Adatta test e banco: `.pane-toolbar > .sheet-title` diventa `.pane-head .ph-name`, e così via.
- `editor-and-preview.md`: la testata nuova.
Dal prototipo: frame.css 119–149, 200–204, 212–222 (la testata in modo concentrazione); tabs.css 12–19; panes.js 13 (lo stampo), 82 (`drawHead`).
Casi limite:
- nome lunghissimo: si taglia con «…» e `min-width` 28;
- file senza cartella;
- formato sconosciuto: il chip è grigio;
- riquadro vuoto;
- file in sola lettura (il chip di stato accanto al nome);
- riquadro a 300 px;
- il fuoco su un altro riquadro: il chip diventa grigio.
Fatto quando:
- i test elencati passano con la testata nuova;
- un test di `document.test.ts` mostra che sul telefono la barra resta `.pane-toolbar`;
- `npm run bench:conformita -- --prototipo=cornice-testata` è verde a 760 e 1100.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T10 · Le pillole dei file aperti

Perché: Senza la fila delle linguette, i file aperti di un riquadro diventano pillole nella testata. Compaiono al clic sul numero o sempre, secondo `chrome.tabs` (D1).
Tocca:
- `apps/client/src/panels/document-tabs.ts`
- `apps/client/src/shells/scrittoio/sheets/tab-strip.ts`, `apps/client/src/shells/scrittoio/sheets/tab-strip.test.ts`, `apps/client/src/shells/scrittoio/sheets/tab-drop.ts`, `apps/client/src/shells/scrittoio/sheets/tab-drop.test.ts`
- `apps/client/src/theme/scrittoio/skin/sheets.css`, `apps/client/src/theme/scrittoio/anatomia/sheets.ts`
- `apps/client/src/theme/scrittoio/structure/sheets.css`
- i test della striscia (circa 13: `grep -rlnE "pane-tabs|tab-entry|\.tab-name|\.tab-close" apps/client/src --include='*.test.ts'`)
- il banco che cerca la striscia (circa 17 file: `grep -rlnE "pane-tabs|tab-entry|\.tab-name|\.tab-close|\.tab\b|role=.?tab\b" apps/client/bench`), `apps/client/bench/motion-choreographies.mjs` compreso. Nessuno di questi file è di T13 o T14
- `apps/client/bench/conformita/mappa-cornice-pillole.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-pillole.json` (nuovo)
- la sezione T10 dei cataloghi
- documentazione: `docs/product/tree-and-tab-menus.md`
Non toccare:
- le regole `.pane-tabs` di `skin/sheets.css` (il telefono e la finestra documento);
- `state/layout.ts`;
- `panels/document-head.ts` (il posto `.ph-tabs` c'è già).
Dipende da: T3, T9
Cosa fare:
- Le pillole vanno in `.ph-tabs[role=tablist]` della testata. Le classi restano `.tab-entry` / `.tab` / `.tab-name` / `.tab-close`.
- Con `:root[data-tabs="head"]` la fila è chiusa. `.ph-count` la apre e la chiude (`aria-expanded`), e Esc la chiude. Con `data-tabs="tabs"` è sempre aperta. Ogni riquadro può tenerla aperta per conto suo (`pills` in panes.js); questo stato non si salva.
- Lo stile è quello di tabs.css 20–41: × al passaggio (riga 32); `@container pane (max-width: 540px)` (riga 39), che va in `structure/sheets.css`.
- `tab-strip.ts` e `tab-drop.ts` cercano `.pane-tabs, .ph-tabs`: il trascinamento delle linguette funziona nei due posti.
- Tastiera: le frecce fra le pillole, Ctrl W chiude, il menu col tasto destro (`tree-and-tab-menus.md`).
- Adatta test e banco che cercano `.pane-tabs` sul computer.
Dal prototipo: tabs.css 20–41; tabs.js (`drawTabs` 27, `pillsOn` 14).
Casi limite:
- 40 file aperti in un riquadro stretto: le pillole scorrono e la scelta resta in vista;
- un file solo: niente pillole e niente numero;
- una linguetta fissata;
- il cambio di `chrome.tabs` a finestra aperta (evento `fub:chrome-prefs`);
- il trascinamento di una pillola su un altro riquadro;
- il lettore di schermo.
Fatto quando:
- `tab-strip.test.ts` copre le due modalità e il cambio a caldo;
- i test della striscia passano sul computer con le pillole;
- `npm run bench:conformita -- --prototipo=cornice-pillole` è verde nelle due modalità.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T11 · La riga di stato del riquadro

Perché: Il prototipo non ha la banda in fondo alla finestra. Ogni riquadro ha sotto la carta una riga sua: percorso, «Salvato», parole, suggerimenti dei tasti, uscita dal modo concentrazione.
Tocca:
- `apps/client/index.html`, `apps/client/src/shells/scrittoio/mobile/mobile-html.test.ts`
- `apps/client/src/shells/scrittoio/frame/pane-status.ts` (nuovo), `apps/client/src/shells/scrittoio/frame/pane-status.test.ts` (nuovo)
- `apps/client/src/shells/scrittoio/frame/status-band.ts`, `apps/client/src/shells/scrittoio/frame/status-band.test.ts`, `apps/client/src/shells/scrittoio/frame/hints-row.ts`, `apps/client/src/shells/scrittoio/frame/hints-row.test.ts`, `apps/client/src/shells/scrittoio/frame/selection-sum.ts`, `apps/client/src/shells/scrittoio/frame/selection-sum.test.ts`, `apps/client/src/shells/scrittoio/frame/status-workspace.test.ts`
- `apps/client/src/panels/document-head.ts` (`hostPaneStatus`), `apps/client/src/panels/pane-menu.ts`
- `apps/client/src/theme/scrittoio/skin/centres.css`, `apps/client/src/theme/scrittoio/anatomia/centres.ts`
- `apps/client/src/theme/scrittoio/structure/sheets.css`
- `apps/client/bench/motion-choreographies.mjs` (riga 867, le fonti)
- la mappa dell'editor: i pezzi `banda.*` e `suggerimenti.*` (`apps/client/bench/conformita/editor/pezzi-cornice-pannelli.mjs`), `apps/client/bench/conformita/confronto.test.ts`, `apps/client/bench/conformita/eccezioni-editor.json`
- `apps/client/bench/conformita/mappa-cornice-stato.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-stato.json` (nuovo)
- la sezione T11 dei cataloghi
- documentazione: `docs/product/editor-and-preview.md`, `docs/product/tree-and-tab-menus.md`
Non toccare:
- `skin/frame.css`;
- `mobile.html` (il telefono tiene la sua banda);
- il salvataggio (`.status-save` mostra lo stato che c'è già).
Dipende da: T7, T9
Cosa fare:
- `index.html`: togli `#status-band` con i suoi figli (`#status-start`, `#status-index`, `#status-saving`, `#views-status`, `#status-end`, `#status-workspace`, `#status-mode`, `#status-fit-width`, `#status-fit-page`, `#status-zoom`). Gli id vanno nella lista del telefono (regola comune 8).
- `pane-status.ts` monta `footer.pane-status` sotto la carta del riquadro a fuoco, tramite `hostPaneStatus` di `document-head.ts`:
  - `.cap-l`: `nav.crumbs` (il percorso, cliccabile), `.status-save`, `.status-words` (con `selection-sum.ts` per la selezione);
  - `.status-hints`: `hints-row.ts`;
  - `.cap-r`: `.status-focus-exit` in modo concentrazione;
  - il commutatore delle modalità, che oggi sta in fondo alla banda, va in `.cap-r`.
- Il container `stato` (sheet.js 168, `statusFit`) va in `structure/sheets.css`: a riga stretta spariscono prima i suggerimenti, poi le parole.
- Zoom e adatta (larghezza, pagina) vanno nel menu ⋯ del riquadro, sotto «Pagina» (`pane-menu.ts` e il ramo generico di `openPaneMenu`), con gli stessi comandi di oggi.
- Il pulsante dei workspace della banda (`#status-workspace`) sparisce. Fino a T17 i workspace restano raggiungibili dai loro comandi.
- `left-col` e `right-col` hanno `padding-bottom: 8px` (tabs.css 53–54).
- La mappa dell'editor: togli `banda.*` e `suggerimenti.*` e aggiorna `confronto.test.ts`. Regola comune 5.
- `editor-and-preview.md`: la riga di stato e il commutatore delle modalità. `tree-and-tab-menus.md`: «Pagina» nel menu ⋯.
Dal prototipo: frame.css 173–199, 212–222 (la riga in modo concentrazione); sheet.js 168; tabs.css 53–54.
Casi limite:
- nessun documento: la riga è vuota ma c'è;
- più riquadri: la riga segue il fuoco;
- `chrome.status.visible` spento (`data-status-off`);
- salvataggio fallito: «Non salvato» rosso, e la testata mostra `.save-state`;
- riquadro a 300 px;
- modo concentrazione ed esportazione.
Fatto quando:
- `pane-status.test.ts` copre il fuoco che cambia, la riga stretta e lo stato spento;
- un test del menu ⋯ trova zoom e adatta sotto «Pagina»;
- `npm run bench:conformita -- --prototipo=cornice-stato` è verde;
- la mappa dell'editor è verde senza `banda.*`.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T12 · Il binario

Perché: Il binario del prototipo è più stretto, con la pastiglia che scivola sulla vista scelta e la scena della luce.
Tocca:
- `apps/client/src/panels/rail.ts`, `apps/client/src/shells/scrittoio/frame/rail.ts`, `apps/client/src/shells/scrittoio/frame/rail.test.ts`
- `apps/client/src/theme/scrittoio/structure/rail.css`
- `apps/client/src/theme/scrittoio/skin/frame.css` (la parte del binario), `apps/client/src/theme/scrittoio/anatomia/frame.ts`
- `apps/client/bench/conformita/mappa-cornice-binario.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-binario.json` (nuovo)
- la sezione T12 dei cataloghi
- documentazione: `docs/architecture/shell-behaviours.md`
Non toccare:
- il logo (T7);
- l'ordine e le viste nascoste del binario (`chrome.rail.*`): restano;
- `mobile/bottom-bar.ts`.
Dipende da: T4, T7
Cosa fare:
- Il binario `#rail` largo `--rail-w`, i bersagli `--rail-target` (frame.css 42–60).
- La pastiglia `.sel-glide.rail-glide` in `#views-ribbon`, mossa da `createGlider` sulla vista scelta (tree.js 14, `markRail`).
- `fitRail` (tree.js 20): con poco spazio le viste in più vanno in un menu «Altre».
- La scena della luce (overlays.css 31): il passaggio fra chiaro e scuro col pulsante `#toggle-light`. Col moto ridotto è un cambio secco.
- `shell-behaviours.md`: il binario.
Dal prototipo: frame.css 42–60; tree.js 6 (`RAIL`), 14, 20; overlays.css 31.
Casi limite:
- 20 viste di estensioni: il menu «Altre»;
- una vista nascosta da impostazione;
- compattezza 4 (binario 28);
- finestra bassa;
- il moto ridotto;
- i colori forzati.
Fatto quando:
- `rail.test.ts` copre la pastiglia e il menu «Altre»;
- `npm run bench:conformita -- --prototipo=cornice-binario` e `npm run bench:animazioni -- --prototipo=cornice-binario` sono verdi.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T13 · La campanella

Perché: Nel prototipo un solo pulsante raccoglie lavori in corso e avvisi, con l'anello che si riempie e gli avvisi scuri in alto a destra. Si porta solo la parte della cornice (D4).
Tocca:
- `apps/client/src/theme/scrittoio/skin/notices.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/notices.ts` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`
- `apps/client/src/ui/notify.ts`, `apps/client/src/ui/notify.test.ts`, `apps/client/src/panels/activity.ts`, `apps/client/src/panels/activity.test.ts`
- `apps/client/src/shells/scrittoio/frame/titlebar-buttons.ts`, `apps/client/src/shells/scrittoio/frame/titlebar-buttons.test.ts`
- `apps/client/index.html`, `apps/client/src/shells/scrittoio/mobile/mobile-html.test.ts`
- `apps/client/src/theme/scrittoio/structure/window.css`
- `apps/client/bench/conformita/mappa-cornice-avvisi.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-avvisi.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-avvisi-animazioni.json` (nuovo)
- la sezione T13 dei cataloghi
- documentazione: `docs/architecture/shell-behaviours.md`
Non toccare:
- le schede delle note in cima al foglio, il conflitto, il salvataggio che riprova, i promemoria, l'esportazione (attivita.css 60–134: D4);
- `mobile.html`.
Dipende da: T4, T7
Cosa fare:
- `index.html`: `#notify-button` diventa la campanella `.titlebar-btn.status-notice`, con il numerino `.n` e l'anello. `#activity-button` esce dal computer e va nella lista del telefono.
- La campanella apre un pannello solo:
  - in cima i lavori in corso (dal pannello delle attività: l'anello che si riempie, la rotella per i lavori senza misura);
  - poi gli avvisi;
  - poi la riga ambra «la cartella non è più osservata» quando l'osservatore del vault è caduto.
  Lo stile è quello di avvisi.css e attivita.css 1–59.
- Senza avvisi il numerino ha `data-n="0"` e la campanella `opacity: .62` (tabs.css 46–51).
- Gli avvisi volanti (overlays.css 24–30, `.toasts`, `.toast-f`) usano l'inchiostro (`--ink-*`). Stanno in alto a destra sotto la barra (`top: calc(var(--titlebar-h) + 4px)`, `right: 10px`, larghi `min(440px, …)`), al massimo tre. Quelli che aspettano una scelta restano finché non si sceglie. `notify.ts` esporta l'avviso con un'azione (`{ label, run }`), che T17 usa per «Annulla».
- `transform-box` dell'anello (attivita.css 11) va in `structure/window.css`.
- `shell-behaviours.md`: la campanella.
Dal prototipo: avvisi.css; attivita.css 1–59; tabs.css 46–51; overlays.css 24–30; attivita.js (la parte della campanella).
Casi limite:
- 50 avvisi insieme: tre in vista, gli altri nella campanella;
- un lavoro che fallisce;
- un lavoro senza misura;
- un avviso con scelta mentre la finestra perde il fuoco;
- il lettore di schermo (`aria-live` gentile; assertivo solo per gli errori);
- il moto ridotto.
Fatto quando:
- `notify.test.ts` copre il tetto di tre, l'avviso che aspetta e l'azione;
- `activity.test.ts` copre l'anello e la rotella;
- `mobile-html.test.ts` è verde;
- `npm run bench:conformita -- --prototipo=cornice-avvisi` e `npm run bench:animazioni -- --prototipo=cornice-avvisi` sono verdi.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T14 · Il foglio che levita al cambio di file

Perché: Quando un riquadro passa a un altro file, il prototipo fa salire il foglio nuovo sopra il vecchio per un attimo, ognuno con la sua ombra (D3).
Tocca:
- `apps/client/src/shells/scrittoio/stage-motion.ts`, `apps/client/src/shells/scrittoio/stage-motion.test.ts`
- `apps/client/src/theme/scrittoio/skin/motion.css`, `apps/client/src/theme/scrittoio/anatomia/motion.ts`
- `apps/client/bench/conformita/mappa-cornice-moto.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-moto-animazioni.json` (nuovo)
- la sezione T14 dei cataloghi
- documentazione: `docs/product/editor-and-preview.md`
Non toccare:
- il caricamento del documento: il moto non lo ritarda mai;
- `panels/document-tabs.ts` (di T10 in quest'ondata).
Dipende da: T6
Cosa fare:
- Al cambio di file nello stesso riquadro:
  - il foglio vecchio diventa `.sheet-view.lev-out` e si abbassa appena (`small` 0,974);
  - il nuovo `.lev-in` sale sopra con l'ombra `--shadow-sheet`;
  - `.pane[data-lev]` nasconde la carta di fondo (frame.css 162–167).
- I tempi: `LEV = { out: 120, wait: 30, drop: 9, rise: 11, small: 0.974 }` (sheet.js 100–128).
- Il moto parte solo:
  - se il riquadro è a fuoco e già montato;
  - se il moto non è ridotto;
  - se non è il primo disegno.
  Col moto ridotto è una sfumatura breve (`--duration-state`).
- Un secondo cambio a metà moto chiude subito il primo: un risultato vecchio non copre mai quello nuovo.
- `editor-and-preview.md`: il cambio di file.
Dal prototipo: frame.css 162–167; sheet.js 100–128; panes.js 150.
Casi limite:
- tre cambi rapidi;
- una superficie che si monta lenta (il PDF): il foglio nuovo sale quando c'è, il vecchio resta fino ad allora;
- il riquadro chiuso a metà moto;
- il moto ridotto.
Fatto quando:
- `stage-motion.test.ts` copre il cambio interrotto e il moto ridotto;
- `npm run bench:animazioni -- --prototipo=cornice-moto` è verde col moto pieno e ridotto.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T15 · Apri accanto e posa dei riquadri

Perché: «Apri accanto» mostra un file nell'altro riquadro senza perdere quello che si legge. La testata si prende per spostare o scambiare i riquadri.
Tocca:
- `apps/client/src/state/document-controller-open.ts`, `apps/client/src/state/pane-recency.ts` (nuovo), `apps/client/src/state/pane-recency.test.ts` (nuovo)
- `apps/client/src/panels/explorer-rows.ts` (le voci alle righe 275 e 311)
- `apps/client/src/shells/scrittoio/launcher/actions.ts`, `apps/client/src/shells/scrittoio/launcher/actions.test.ts`
- `apps/client/src/i18n/catalog-it-esplora.ts`, `apps/client/src/i18n/catalog-en-esplora.ts` (solo l'etichetta)
- `apps/client/src/shells/scrittoio/sheets/tab-drop.ts`, `apps/client/src/shells/scrittoio/sheets/tab-drop.test.ts`, `apps/client/src/shells/scrittoio/sheets/link-drag.ts`, `apps/client/src/shells/scrittoio/sheets/pane-drag.ts` (nuovo), `apps/client/src/shells/scrittoio/sheets/pane-drag.test.ts` (nuovo), `apps/client/src/shells/scrittoio/sheets.ts`
- `apps/client/src/theme/scrittoio/skin/sheets.css`, `apps/client/src/theme/scrittoio/anatomia/sheets.ts`
- `apps/client/bench/conformita/mappa-cornice-posa.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-posa.json` (nuovo)
- la sezione T15 dei cataloghi
- documentazione: `docs/product/explorer-and-folders.md`
Non toccare:
- `state/layout.ts` (usa `layout-moves.ts` di T6);
- `panels/document-head.ts` (il gesto si aggancia da fuori);
- `fub://open`, che tiene `openDocumentBeside`.
Dipende da: T6, T9, T10
Cosa fare:
- `pane-recency.ts`: l'ordine in cui i riquadri hanno avuto il fuoco; `recentOther(from: string): string | null`.
- `openDocumentAside(id, options)` in `document-controller-open.ts`:
  - con un riquadro solo divide a destra, se `canSplit` lo permette;
  - altrimenti mostra il file nel riquadro diverso da quello a fuoco che ha avuto il fuoco più di recente;
  - se il file è già in vista là, gli dà solo il fuoco.
- Chi lo chiama:
  - la voce dell'albero «Apri accanto» (`explorer-rows.ts` 275 e 311; il testo diventa «Apri accanto» anche in inglese, «Open beside»);
  - Ctrl↵ nel lanciatore (`launcher/actions.ts:60`).
- `pane-drag.ts`, montato in `shells/scrittoio/sheets.ts`:
  - ascolta `pointerdown` delegato su `#panes .pane-head` (non sui pulsanti), e parte dopo 5 px (`DZ_START`);
  - mostra il fantasma `.pane-ghost` e le zone di posa `.dz-*`: il bordo è il 25% della carta (`DZ_EDGE`), e 18 px fuori (`DZ_OUT`) è un lato nuovo; la frase della zona viene da `DZ_SAY`;
  - lasciato al centro di un altro riquadro: `swapPanes`. Su un lato: `movePane`;
  - Esc annulla.
- Il trascinamento dall'albero e dalle linguette (`tab-drop.ts`) e dei link (`link-drag.ts`) usa le stesse zone e la stessa anteprima `.tab-drop-preview`, restando HTML5.
- `explorer-and-folders.md`: «Apri accanto».
Dal prototipo: frame.css 236–254, 258–259; drop.js; panes.js 69 (`otherPane`), 167 (`openBeside`); palette.js 92, 133.
Casi limite:
- quattro riquadri e `paneMax` 4: «Apri accanto» usa il riquadro più recente e non divide;
- il file già aperto altrove;
- un riquadro vuoto;
- il trascinamento lasciato fuori dalla finestra;
- un riquadro solo (niente da scambiare);
- la tastiera: il comando «Sposta il riquadro» col menu ⋯, per chi non usa il mouse.
Fatto quando:
- `pane-recency.test.ts` e un test di `openDocumentAside` coprono uno, due e quattro riquadri;
- `pane-drag.test.ts` copre scambio, spostamento sui quattro lati ed Esc;
- `npm run bench:conformita -- --prototipo=cornice-posa` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T19 · La linguetta della shell

Perché: Il piano delle impostazioni (e forse quello del grafo) apre una pagina della shell come linguetta di un riquadro. Il modello delle linguette conosce solo documenti e viste: serve una terza specie che non si salva su disco.
Tocca:
- `apps/client/src/state/layout.ts`, `apps/client/src/state/layout.test.ts`
- `apps/client/src/state/shell-tabs.ts` (nuovo), `apps/client/src/state/shell-tabs.test.ts` (nuovo)
- `apps/client/src/state/document-controller-draw.ts`, `apps/client/src/state/document-controller.ts`, `apps/client/src/state/document-controller-commands.ts` (solo il giro di chiusura, circa riga 402)
- `apps/client/src/state/workspaces.ts`, `apps/client/src/state/bookmarks.ts`, `apps/client/src/state/bookmarks-ui.ts`, `apps/client/src/state/recent.ts`
- la sezione T19 dei cataloghi
- documentazione: `docs/architecture/shell-behaviours.md`
Non toccare:
- il formato su disco della disposizione: la linguetta della shell non si scrive mai;
- `state/shell-commands.ts` (riga 60: è un segnalibro, non una linguetta).
Dipende da: T10
Cosa fare:
- Nell'unione `Tab` (`layout.ts:58`) aggiungi `{ k: "shell"; shell: string; pinned?: boolean; stack?: string }`:
  - l'id della shell deve rispettare `/^[a-z][a-z0-9.-]{0,63}$/`; nella lettura (circa riga 1285) un id sbagliato si scarta;
  - uguaglianza e copia (righe 453, 591, 607) conoscono la specie nuova.
- `persistableLayout(l)` toglie le linguette della shell, e `changed()` scrive quella. Una disposizione vecchia si legge identica.
- `shell-tabs.ts`:
  - `registerShellTab(id, spec: { label(): string; icon: string; mount(host: HTMLElement, lifetime: Lifetime): void }): () => void` (dà il disposer);
  - `shellTabSpec(id)`;
  - `openShellTab(id)`: una sola per finestra; se c'è già, le dà il fuoco.
- `document-controller-draw.ts`:
  - `tabLabel` (62) e `nameTab` (403) leggono `label()`;
  - montaggio e smontaggio alle righe 132, 291, 440, 454–460;
  - la vita della pagina segue la linguetta.
- `document-controller.ts:693` smonta alla chiusura. `document-controller-commands.ts` (circa 402): nel giro di chiusura, la linguetta della shell si smonta.
- Workspace, segnalibri e recenti ignorano o tolgono le linguette della shell.
- Un id non registrato mostra il riquadro vuoto con un messaggio («Questa pagina non c'è più»), e la linguetta si chiude.
- `shell-behaviours.md`: la linguetta della shell.
Dal prototipo: nessuno (è un contratto interno per gli altri piani).
Casi limite:
- la stessa linguetta aperta due volte;
- la registrazione tolta con la linguetta aperta;
- un workspace salvato con la linguetta aperta;
- `fub://` verso un id della shell (rifiutato);
- chiusura della finestra.
Fatto quando: un test di `shell-tabs.test.ts`
- registra una linguetta finta e la apre due volte (una sola pillola);
- mostra che la disposizione salvata non ha la linguetta della shell e che una disposizione vecchia si legge uguale;
- mostra che un id sconosciuto dà lo stato vuoto e si chiude.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T16 · Il commutatore dei file aperti

Perché: Ctrl Tab oggi gira fra le linguette di un riquadro senza mostrarle. Il prototipo mostra una tavola con i file aperti di tutta la finestra, dove si vedono e l'anteprima a destra del file scelto.
Tocca:
- `apps/client/src/shells/scrittoio/tab-switcher/tab-switcher.ts` (nuovo), `apps/client/src/shells/scrittoio/tab-switcher/tab-switcher.test.ts` (nuovo), `apps/client/src/shells/scrittoio/tab-switcher/pane-map.ts` (nuovo), `apps/client/src/shells/scrittoio/tab-switcher/pane-map.test.ts` (nuovo), `apps/client/src/shells/scrittoio/tab-switcher/preview.ts` (nuovo), `apps/client/src/shells/scrittoio/tab-switcher/preview.test.ts` (nuovo)
- `apps/client/src/state/open-order.ts` (nuovo), `apps/client/src/state/open-order.test.ts` (nuovo)
- `apps/client/src/state/document-controller-commands.ts` (`stepRecentTab`)
- `apps/client/src/theme/scrittoio/skin/tab-switcher.css` (nuovo), `apps/client/src/theme/scrittoio/anatomia/tab-switcher.ts` (nuovo), `apps/client/src/theme/scrittoio/skin/order.ts`, `apps/client/src/theme/scrittoio/anatomia.ts`
- `apps/client/src/theme/scrittoio/structure/window.css`
- `apps/client/src/panels/explorer-rows.ts` (`.ph-map` nella riga), `apps/client/src/panels/document-head.ts` (clic su `.ph-doc`)
- `apps/client/bench/conformita/mappa-cornice-commutatore.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-commutatore.json` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-commutatore-animazioni.json` (nuovo)
- la sezione T16 dei cataloghi
- documentazione: `docs/product/editor-and-preview.md`
Non toccare:
- il comando `shell.switcher` (Ctrl O, il lanciatore): il nome somiglia, ma è un'altra cosa. Per questo la cartella si chiama `tab-switcher`;
- le scorciatoie (`crates/fub-host/src/shell.rs`: Ctrl Tab c'è già).
Dipende da: T3, T8, T9, T15
Cosa fare:
- `open-order.ts`: l'ordine d'uso dei file aperti in tutta la finestra (documento e riquadro), aggiornato quando un file va in vista. Non si salva.
- `stepRecentTab` (Ctrl Tab, `shell.tab.recent` / `.back`):
  - una pressione breve, sotto 170 ms (`SW_TAP`), torna al file di prima, come oggi;
  - tenendo giù il modificatore si apre la tavola: le pressioni scendono nell'ordine di `open-order.ts`;
  - lasciato il modificatore, si apre il file scelto nel suo riquadro (`endRecentRound`).
  Il giro per riquadro (`recentRound`) resta la regola; la tavola lo disegna.
- La tavola (`switcher.css` 1–55): colonne `.sw-cols` con l'elenco a sinistra (nome, cartella, mappa `.ph-map` di `paneMap`) e l'anteprima `.sw-prev` a destra (`switcher.css` 31–48). Sotto 640 px (`@container sw`), `.sw-prev` si nasconde.
- **L'anteprima per specie** (`tab-switcher/preview.ts`, `switcher.js` 71–88 `swPreview`):
  - esporta `registerSwitcherPreview(kind: string, render: SwitcherPreviewRenderer): () => void` (per estensioni o `viewKind`, usato da `piano/cornice-office` T45 per `.xl-th` e da `piano/cornice-pdf`/`disegno`/lavagna);
  - resa predefinita per le note Markdown (`.sw-page`: titolo, primi due paragrafi, cartella, conto parole, in quale riquadro si vede) e per le viste della shell (`.sw-view`);
  - le anteprime asincrone ricevono un `AbortSignal`: se l'utente passa a un'altra riga o chiude la tavola, la lettura in corso si annulla subito e nessun dato vecchio entra in `.sw-prev`.
- Nella tavola, Ctrl↵ usa `openDocumentAside`.
- La riga dei tasti `.sw-foot` c'è solo con `data-keys="show"`. Il container della tavola va in `structure/window.css`, senza `backdrop-filter`.
- La mappa `.ph-map` va anche nell'albero (`explorer-rows.ts`) al posto del puntino d'accento, quando i riquadri sono più d'uno (tree.css 87–91).
- Il clic su `.ph-doc` nella testata apre la tavola sui file di quel riquadro.
- `editor-and-preview.md`: Ctrl Tab, la tavola e l'anteprima per specie (`registerSwitcherPreview`).
Dal prototipo: switcher.css; frame.css 150–154; switcher.js (`swTrig`, `SW_TAP`, `swPreview`); panes.js 226 (`paneMap`).
Casi limite:
- un file solo aperto: Ctrl Tab non fa niente;
- 60 file: la tavola scorre;
- un file chiuso mentre la tavola è aperta;
- cambio rapido di riga durante il caricamento asincrono dell'anteprima (`AbortSignal`, zero risposte tardive);
- il modificatore lasciato fuori dalla finestra (perdita del fuoco: si chiude senza cambiare);
- il lettore di schermo (`listbox`);
- il moto ridotto.
Fatto quando:
- `tab-switcher.test.ts` copre il tocco breve, il tenere giù, il rilascio e la perdita del fuoco;
- `preview.test.ts` copre la registrazione esterna per specie (`registerSwitcherPreview`), la nota/vista predefinita e l'annullamento col cambio riga;
- `open-order.test.ts` e `pane-map.test.ts` passano;
- `npm run bench:conformita -- --prototipo=cornice-commutatore` e `npm run bench:animazioni -- --prototipo=cornice-commutatore` sono verdi.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T17 · I workspace nel lanciatore

Perché: Nel prototipo i workspace si cercano, si caricano e si rinominano dal lanciatore, col prefisso `|`. Il pannello a sé si toglie, e dopo un caricamento c'è «Annulla» (D5).
Tocca:
- `apps/client/src/shells/scrittoio/launcher/workspaces-mode.ts` (nuovo), `apps/client/src/shells/scrittoio/launcher/workspaces-mode.test.ts` (nuovo), `apps/client/src/shells/scrittoio/launcher/model.ts`, `apps/client/src/shells/scrittoio/launcher/model.test.ts`, `apps/client/src/shells/scrittoio/launcher/launcher.ts`
- `apps/client/src/state/workspaces-ui.ts`, `apps/client/src/state/shell-commands.ts`
- `apps/client/src/desktop-shell.ts`, `.github/scripts/source-size-ceilings.txt`
- `apps/client/src/theme/scrittoio/skin/launcher.css`, `apps/client/src/theme/scrittoio/anatomia/launcher.ts`
- `apps/client/src/theme/scrittoio/structure/frame-states.css`
- `apps/client/bench/conformita/mappa-cornice-workspace.mjs` (nuovo), `apps/client/bench/conformita/eccezioni-cornice-workspace.json` (nuovo)
- la sezione T17 dei cataloghi
- documentazione: `docs/product/command-space.md`
Non toccare:
- il formato su disco dei workspace;
- `state/workspaces.ts` oltre ciò che serve all'annullo (T19 lo ha già toccato).
Dipende da: T5, T13, T19
Cosa fare:
- Il modo `|` in `model.ts`:
  - `workspaces-mode.ts` elenca i workspace salvati con la mappa dei riquadri (`paneMap` di T16 se c'è, altrimenti la mappa di ws.css 5–13) e i file;
  - ↵ carica;
  - F2 o «Rinomina» rinomina sul posto;
  - «Salva la disposizione di adesso» è la prima riga.
- «Annulla»:
  - prima di caricare, si tiene la disposizione di adesso (`persistableLayout`);
  - dopo, un avviso con l'azione «Annulla» (T13) la rimette, file chiusi compresi;
  - l'annullo vale finché non si cambia di nuovo la disposizione.
- Togli il montaggio del pannello dei workspace da `desktop-shell.ts`, poi abbassa il suo tetto con `--aggiorna`. I comandi dei workspace (`shell-commands.ts`) aprono il lanciatore sul modo `|`.
- La scheda del workspace (ws.css 14–27) e le righe dei fogli (ws.css 28+) vanno in `skin/launcher.css`. `forced-color-adjust` (ws.css 43) va in `structure/frame-states.css`.
- `command-space.md`: il modo `|`.
Dal prototipo: ws.css; workspaces.js; palette.js 29 e 91 (`wsGroups`).
Casi limite:
- nessun workspace salvato;
- un workspace con un file che non c'è più: si apre il resto e un avviso lo dice;
- un nome doppio;
- «Annulla» dopo aver chiuso un file a mano (si rimette la disposizione salvata prima);
- un workspace con più riquadri di `paneMax` (si apre intero, D7).
Fatto quando:
- `workspaces-mode.test.ts` copre il caricamento, la rinomina, il file mancante e «Annulla»;
- il pannello vecchio non si monta più;
- `npm run bench:conformita -- --prototipo=cornice-workspace` è verde.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T18 · Chiusura del piano

Perché: Alla fine la mappa del repository, il banco e le pagine del prodotto devono descrivere la cornice di adesso.
Tocca:
- `docs/map/dove-sta-x.md`, `docs/development/visual-bench.md`, `docs/product/command-space.md`, `docs/product/tree-and-tab-menus.md`, `docs/product/explorer-and-folders.md`, `docs/product/editor-and-preview.md`, `docs/architecture/shell-behaviours.md`
Non toccare: il codice. Un difetto trovato qui diventa un compito nuovo nelle «Modifiche», non una correzione di passaggio.
Dipende da: tutti
Cosa fare:
- `dove-sta-x.md`: dove stanno la testata, le pillole, la riga di stato, la campanella, il commutatore, la linguetta della shell, i token della cornice.
- `visual-bench.md`: l'elenco delle mappe `cornice-*`.
- Rileggi le pagine del prodotto contro l'app.
- Apri una segnalazione su GitHub per la testata della finestra documento separata (`document.html`), che resta con la barra vecchia.
- Lancia per intero il banco della conformità e delle animazioni, nelle due luci, col moto pieno e ridotto. Poi guarda l'app vera sullo schermo: le due luci, 760 e 1100, quattro riquadri, il fuoco.
Dal prototipo: nessuno.
Casi limite: una pagina che nomina ancora la pillola, la banda o la menubar del computer (`grep -rn "pillola\|banda di stato\|barra dei menu" docs/product docs/architecture`).
Fatto quando:
- `npm run bench:conformita` e `npm run bench:animazioni` sono verdi su tutte le mappe;
- il grep sopra non trova descrizioni del computer superate;
- la segnalazione è aperta.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare
