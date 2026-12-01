# Piano: Grafo della cornice

Branch: piano/cornice-grafo
Obiettivo: il grafo diventa quello della cornice nuova. Ha un motore nuovo e sei aspetti, uno per preset. I nodi hanno tre stili. I nomi non lampeggiano più. C'è la plancia «Modifica», con strumenti e fasi. Nella barra destra c'è il grafo locale. E c'è la strada più corta fra due note.
Perché: l'utente ha approvato la cornice nuova il 29/11/2026 come direzione grafica dell'app. Il grafo di oggi è diverso: ha un altro motore e un pannello della fisica fatto di cursori. I suoi nomi lampeggiano mentre il grafo si muove. E non ha né il grafo locale né la strada.
Fuori scope:
- Pezzi del piano `piano/cornice-finestra`: i ruoli facoltativi della ricetta del tema (`--page`, `--chip`, `--sel`, `--block`, `--slip`, `--g1`…`--g8` in `sheet-*.css`, il suo T1: qui si leggono sempre con riserva), il componente a segmenti `.segm` / `createSegm` e `.titlebar-btn` (il suo T4), la testata del riquadro `.pane-head` / `.ph-r` (il suo T9), la riga di stato del riquadro col selettore di modo e `.status-words` (il suo T11), il lanciatore e la sua modalità «scegli».
- Pezzi del piano `piano/cornice-margine`: la pila del margine con le altezze dei riquadri, l'aggiunta una tantum della scheda `n3` (`vicini.js` 21–29), le regole `.box[data-box="vicini"]` (`vicini.css` 5–6), `.box-n` e la scelta di che cosa segue il margine quando il grafo grande ha il fuoco.
- Pezzi del piano `piano/cornice-impostazioni`: `.set-btn` e `.set-card`.
- L'editor Markdown: lo copre un altro lavoro.
- Niente IPC nuova, niente WIT nuovo, niente domanda nuova all'indice. Bastano `query_index` (`neighbors`) e la porta delle viste: il provider del grafo guadagna la vista `graph.local` e i campi `assets` e `group_by: "none"` (T13).
- Niente posizioni dei nodi su disco: la memoria della disposizione resta in RAM, come oggi.
- La linea del tempo del grafo di oggi non torna: il prototipo non la disegna, e l'utente ha approvato il 2026-12-01 di toglierla (D3, registrata in `DECISIONS.md`).
Assunzioni:
1. Le porte che ci sono bastano: la vista `graph` del provider (`crates/fub-features/src/graph.rs`) per il grafo grande, la vista `graph.local` dello stesso provider (T13) per la visita del grafo locale, e `IndexQuery::Neighbors` dal client solo per la strada più corta (T4). Verificato nel codice: `crates/fub-kernel/src/index/core/provider.rs:196`. Con più semi a profondità 1 nel verso uscente, la risposta dà ogni arco uscente di ogni seme.
2. Il motore del prototipo è deterministico: stesso seme, stessi numeri. Lo usa la prova della traiettoria (T2).
3. Dipendenze dalla cornice: i colori nuovi (`--page`, `--chip`, `--sel`, `--block`, `--slip`, `--g1`…`--g8`) sono ruoli facoltativi della ricetta nei file `sheet-*.css` (dopo T1 di `piano/cornice-finestra`) e qui si leggono sempre con la loro riserva, che resta anche dopo per i temi di terzi. I controlli a segmenti usano `createSegm` (dopo T4 di `piano/cornice-finestra`: T11, T16 e T18 dipendono da lui). «Modifica» si apre dalla palette (`shell.graph.mode`, T15) finché T24, dopo T1, T9 e T11 di `piano/cornice-finestra`, non collega il selettore di modo e il conto nella riga di stato del riquadro.
4. Tutte le scelte visibili previste (`D1–D4`) sono già state approvate dall'utente il 2026-12-01 nella forma consigliata e sono registrate in `DECISIONS.md` (nessun `DOMANDE.md` aperto): strada più corta completa, nel grafo locale e nel grafo grande (D1); filtro che accende al volo mentre si scrive e filtra con la sintassi della ricerca a Invio (D2); righe del verso, «Ricerca…» nei colori ed elenco accessibile conservati, linea del tempo tolta (D3); stati di caricamento, vuoto ed errore centrati con le classi del prototipo e un `.gbtn` «Riprova» (D4).
Ondate: T1 T2 T3 | T4 T5 T6 | T7 T8 T9 | T10 T11 T12 | T13 T14 T15 | T16 T17 T18 | T19 | T20 T21 | T22 | T23 | T24
Prototipo: `PLAN-ui/grafo.html`. È la direzione approvata dall'utente il 29/11/2026 («Fub, la cornice nuova», vista del grafo). I sorgenti sono in `PLAN-ui/*.js` e `PLAN-ui/*.css`, le note dell'autore in `PLAN-ui/LEGGIMI-grafo.md`, le sue prove in `PLAN-ui/prove/`.

## Modifiche

nessuna

## Quando si può andare su main

Ogni gruppo si unisce su main solo in uno di questi punti. Fra un punto e l'altro, chi usa Fub vedrebbe un grafo a metà.

| Punto | Dopo | Cosa vede chi usa Fub |
|---|---|---|
| A | ondata 3 (T9) | niente di nuovo: ci sono solo moduli non ancora montati |
| B | ondata 6 (T18) | compare il grafo locale nella barra destra, con la strada nella linea di metro; nella palette compaiono «Grafo: strada verso…» e «Grafo: Esplora o Modifica» |
| C | ondata 8 (T21) | il grafo grande nuovo, con plancia, strumenti, strada e aspetti; il grafo vecchio non c'è più |
| D | ondata 10 (T23) | niente di nuovo: il banco di conformità e le prove della tela controllano il grafo |
| E | T24 | il selettore Esplora / Modifica e il conto nella riga di stato del riquadro, coi colori veri della cornice e le eccezioni provvisorie tolte |

Mai su main fra l'ondata 7 e l'ondata 8: dopo T19 il grafo nuovo c'è, ma il codice vecchio è ancora nel repository e la strada nel grafo grande manca.

## Scelte prese nel piano

| Scelta | Motivo |
|---|---|
| **Il motore si porta, non si rifà.** `PLAN-ui/graph-sim.js` (346 righe) diventa `apps/client/src/grafo/sim/` in TypeScript, con gli stessi numeri. | Il motore è il comportamento che l'utente ha approvato: come si muove ogni preset, quando si ferma, le fasi solido / liquido / gas, la gelatina. Rifarlo vorrebbe dire inseguirlo a occhio. Portarlo si controlla con una prova: la traiettoria di 450 nodi deve restare uguale entro 1e-6 (T2). Il motore di oggi (`src/graph/sim/`, più di 2000 righe) ha altri preset e altre forze, e piegarlo costerebbe più che portare 346 righe. Il prototipo è nato da lui: stesse idee (array piatti, Barnes–Hut, griglia dei vicini, gelatina), quindi non si perde niente. |
| Il disegno, le etichette e i gesti si portano da `graph.js`, divisi in moduli piccoli sotto `grafo/`. | Ogni file resta lontano dal tetto di 1500 righe, e ogni pezzo ha la sua prova. I dati degli strumenti stanno in `grafo/tools-spec.ts` senza DOM; la lettura del payload sta in `grafo/payload.ts`. |
| I dati del grafo grande vengono dalla vista `graph`, quelli del grafo locale dalla vista nuova `graph.local` (T13). `neighbors()` dal client serve solo alla strada più corta (T4). | Sono le porte generiche (CLAUDE.md, «Generic ports before new IPC»). Il provider già filtra, raggruppa, fa la portata locale e la ricerca; fare anche la visita locale nel provider evita che il client interroghi l'indice a ogni cambio di nota e tiene profondità e verso nello stato della vista (`fub-sim-vicini` era un ripiego del simulatore). |
| La strada si ricostruisce dal campo `via` di `neighbors`. Il `via` è quello che la visita del kernel incontra per primo (frontiera in ordine d'ingresso, vicini in ordine di percorso), non per titolo come nel prototipo. | La risposta dell'indice è un albero costruito così (`link_graph.rs:354–387`). Il motivo del prototipo — una strada che non cambia da una volta all'altra — resta: anche l'ordine del kernel è deterministico. |
| La configurazione del grafo diventa la v3 (`fub.graph.conf.v3`) e resta in `localStorage`. Migra dalla v2 e porta anche lo stile dei nodi. | È una preferenza di questa macchina, come oggi (commento in `src/graph/config.ts`). Il prototipo teneva lo stile dei nodi in `PREF.nodeStyle`; una conf sola con una migrazione è più sicura. Profondità e verso del grafo locale stanno invece nello stato della vista del provider. |
| I gesti girano in un modulo unico, `grafo/gestures.ts` (più `grafo/tools.ts`), che riceve il disegno come interfaccia. | Il disegno e i gesti cambiano per ragioni diverse. Il disegno si prova senza puntatore e i gesti senza canvas. |
| La strada entra nel grafo grande da un aggancio facoltativo, `PathLayer`, che `chart.ts` e `draw.ts` chiamano negli stessi punti di `graph.js`. | T20 aggiunge la strada senza toccare il disegno, che a quel punto è già unito e provato. |
| La vista nuova `graph.local` sta sulla barra destra, si aggiorna su `[IndexUpdated, BatchEnded]`, segue `ContextMask::document()`, non ha `open_by_default` e non include allegati. | È così che una vista entra nel margine: la disposizione del margine (`piano/cornice-margine`, scheda `n3` di T4) decide dove sta. Gli allegati sono foglie nella visita del kernel e si scartano con `format_of`. La tinta per cartella nel grafo locale è sempre accesa (prime 8 cartelle della visita in `--g1`…`--g8`, il resto `--graph-node`). |
| Il difetto del verso `outbound` nel provider si corregge in `save_direction` (condivisa fra `graph` e `graph.local`). | Oggi `DIRECTION_ACTION` scrive `None` per `outbound`, ma `LocalSelection::of` legge `None` come `Both`: `outbound` non si poteva scegliere. Ora `outbound` e `inbound` si scrivono espliciti e `both` è `None` (il valore di serie). |
| Il raggruppamento «nessuno» (`group_by: "none"`) e il campo `assets` stanno nel provider (T13). | La regola sta in chi possiede i dati: il provider conosce già `format_of` (nessuna lista di estensioni nel client) e salta `groups_for` con `"none"`. |
| I colori della cornice si leggono sempre con la riserva di `piano/cornice-finestra` T1; `--g1`…`--g8` hanno una catena in due passi (`--gN` → `GROUP_TOKENS[N-1]` `--syn-*` → `--accent`), `--state` diventa `var(--duration-state, 90ms)`, il carattere è `--font-ui`. | I ruoli della cornice sono facoltativi nei temi di terzi: la riserva resta per sempre, e senza `--gN` i gruppi restano distinti fra loro come oggi. I gruppi colorati sono i primi 8 per numero di note e poi per nome; dal nono in poi vale `--graph-node`, così la legenda non mente. |
| I controlli a segmenti usano `createSegm` (`kit/segm.ts`, dopo T4 di `piano/cornice-finestra`), e gli interruttori della plancia usano `switchInput` (`panels/settings-fields.ts:424`). | Un solo controllo a segmenti e un solo interruttore in tutta l'app. Il grafo tiene solo le regole di contesto di `.segm` e la misura 28×16 dell'interruttore dentro `.gbench`. |
| Un solo file di struttura per il grafo: `theme/scrittoio/structure/graph.css` (creato da T11, esteso da T16 e T19). | Raccoglie le sole dichiarazioni rifiutate dal sanificatore della pelle (`url("data:…")` di `.pers-c::after`, `paint-order`, `forced-color-adjust`, `container`, `touch-action`). I `@container` restano nei file di pelle (ammessi da `profile.ts:206`), così la cascata dopo `structure.css` li fa vincere. |
| La frase di stato del grafo grande (`say`) passa da `editors/core/hints.ts` (con una voce senza tasti `keys: []` supportata in `hints-row.ts`) più una regione viva `aria-live="polite"` nascosta visivamente; `.graph-count` sparisce (il conto va in `.gmeter` e, da T24, in `.status-words`). | Usa la riga dei suggerimenti della finestra senza inventarne una seconda, e mantiene gli annunci per lettori di schermo. Nel grafo locale resta visibile `span.lgv-say[aria-live="polite"]`. |
| Il punto di lettura del riquadro del grafo è `panels/graph-pane.ts` (T7), senza dipendenze dal grafo, con `mode`, `count`, `say` e `note()`. | Lo leggono palette (T15), plancia (T14), grafo (T19) e riga di stato della finestra (T24) senza cicli fra moduli. |
| I comandi della shell sono `shell.graph.mode` (unico comando a commutazione, coerente con `shell.focus.toggle`) e `shell.graph.path`, dichiarati in `SHELL_COMMANDS` (`crates/fub-host/src/shell.rs`) con mirror rigenerato; tutte le chiavi i18n dei comandi stanno già in T1. | Rispetta `shell_keys_mirror.rs` (un id di shell vive prima in `fub-host`) e libera lo slot di catalogo dell'ondata 5 (T15 non tocca i cataloghi). |
| Le icone del grafo si registrano in `grafo/icons.ts`, col prefisso `grafo-` (18 figure da `PLAN-ui/icons.js`, comprese `grafo-restore` e `grafo-owl`). | La serie dell'app (`ui/icons.ts`) non ha queste figure (`restore` lì è la finestra ripristinata, non la freccia circolare). Il prefisso evita scontri con le icone che la finestra porterà dalla stessa serie. |
| Le frasi nuove stanno in `catalog-it-grafo.ts` e `catalog-en-grafo.ts`, aggiunte da T1; `npm run theme:generate` gira al più in un task per ondata (T1, T11, T16, T19, T20, T24). | Evita contese sui cataloghi e sui file generati (`skin.css`, `structure.css`, `contract.json`, `README.md`, `sample/skin.css`). |
| Nel grafo locale lo scheletro SVG si parcheggia con una coppia di microtask (`panels/graph-local.ts`, T16). | `ui/node.ts` monta il nuovo `custom` prima di chiamare il disposer del vecchio (righe 509–524): parcheggiando nel disposer e attaccando in `queueMicrotask` si riusa lo stesso SVG e si anima il cambio di nota senza perdite di memoria. |
| «Mostra nel grafo» e la strada dalla palette passano da `showGraph()` (`panels/graph-show.ts`, T15) e `launchCommand("graph.open")`. | Se un riquadro del grafo è montato lo mette a fuoco; altrimenti va su un altro riquadro o divide (`split(..., "row")`) e lancia `graph.open` (chiudendo un riquadro diviso rimasto vuoto se il grafo era già una scheda nascosta altrove). Così la shell non scrive mai il letterale `"graph"` (`graph_has_two_halves.rs`). |
| Gli avvisi «Annulla» di «Libera» e «Reimposta» (T14) si ritirano con `NoticeHandle.withdraw()` al primo cambio di stato; il trascinamento di una manopola manda `preview: true` e non salva fino al rilascio (`change`). | Sostituisce il `valid` del prototipo usando la porta dell'app (`ui/notify.ts:248`) ed evita scritture in `localStorage` a ogni fotogramma. |
| «Strada verso…» sceglie l'arrivo con `pickFromList` (`ui/dialogs.ts:163`), solo fra le note raggiungibili, con «N passi» accanto, e `registerPathAsk` per il lanciatore della finestra. | Il lanciatore in modalità «scegli» è del piano della finestra, che potrà collegarlo senza toccare questo piano. |
| Nel grafo locale al massimo 150 note (`LOCAL_LIMIT = 150` nel provider), con «Le 150 più vicine di N». | Il pannello è una colonna stretta in SVG: con più note gli anelli non si leggono e il disegno rallenta. Il kernel risponde in ordine di distanza, quindi si tengono le più vicine. |
| Il ritmo dei fotogrammi passa da `createFramePacer` (`theme/frame-rate.ts:123`). | Rispetta il tetto scelto nelle impostazioni (`appearance.frame-rate`) e segue lo schermo a qualunque frequenza (memoria «fluidità prima»). La fisica resta a passo fisso di 1/60 s, come nel prototipo. |

## Dal prototipo

Ogni pezzo del prototipo, dove va nell'app e quale task lo porta. I numeri sono le righe dei file in `PLAN-ui/`. Le icone e le frasi di tutti i pezzi le porta T1.

| Pezzo (file, righe, selettore o funzione) | Destinazione | Task |
|---|---|---|
| `graph-sim.js` 1–346, tutto il motore (`organic`, `PRESETS`, costanti, `worldMake`…`worldNear`, `WOB`) | `apps/client/src/grafo/sim/` (`world.ts`, `tree.ts`, `grid.ts`, `forces.ts`, `step.ts`, `presets.ts`, `index.ts`) | T2 |
| `graph-sim.js` 36 `PRESET_INFO` (nomi e frasi dei preset) | le chiavi `grafo.preset.*` in `catalog-*-grafo.ts`; gli id in `grafo/sim/presets.ts` | T1, T2 |
| `prove/sim-test.mjs` (tenuta, estremi, caso) | `grafo/sim/sim.test.ts` | T2 |
| `graph.js` 16–26 `gfxDefault`, `LOOKS`, `lookOf` | `grafo/looks.ts` | T6 |
| `PREF.nodeStyle` (`vault.js` 165) | `grafo/config.ts` (v3); profondità e verso del grafo locale stanno nello stato della vista `graph.local` (T13) | T6, T13 |
| `graph-styles.js` 1–63 (cerchi, sfumato, anelli) | `grafo/paint/styles.ts` | T8 |
| `graph.js` 133–161 `FONT`, `sprite`, `EG`, `edgeGeom`, `HEAD_*`, `arrowHead` | `grafo/paint/sprites.ts`, `grafo/paint/edges.ts`, `grafo/paint/draw.ts` | T8 |
| `graph.js` 217–337 `graphDraw` (la tela `g-grid` e la tela `g-main`) | `grafo/paint/draw.ts` | T8 |
| `graph.js` 162–216 la memoria delle etichette (`graphLabels`) | `grafo/labels.ts` | T5 |
| `graph.js` 28–115 `G`, `graphBuild`, `graphSizes`, `zf`, `drawR`, `toWorld`, `graphBounds`, `fitOf`, `graphFit` | `grafo/build.ts`, `grafo/camera.ts`, `grafo/state.ts`, `grafo/paint/scene.ts` | T8, T10 |
| `graph.js` 116–132 `nodeColor`, `centre`, `hlSync`, `otherEnd`, `nearSync`, `matchSet` | `grafo/paint/scene.ts`, `grafo/chart.ts` | T8, T10 |
| `graph.js` 338–410 `phaseMeasure`, `graphFrame`, `calm`, `graphJump`, `graphKick`, `graphResize` | `grafo/frame.ts`, `grafo/chart.ts`, `grafo/lazy.ts`, `grafo/warmup.ts` | T10 |
| `graph.js` 454–475 `graphSeed`, `graphFocus`, `graphShuffle`, `graphPick`, `graphPin`, `graphSelect` | `grafo/chart.ts` (comandi del disegno) | T10 |
| `graph.js` 476–478 `TOOL_R`, `TOOLS`, `TOOL_K` | `grafo/tools-spec.ts` (dati), `grafo/tools.ts` (azione sul mondo) | T8, T17 |
| `graph.js` 479–540 `graphWire`: puntatore, rotella, doppio clic, tastiera, perdita del fuoco | `grafo/gestures.ts`, `grafo/tools.ts` | T17 |
| `graph.js` 419–426 `graphCount`, `nodeSays`, `graphSay`, `graphLegend` | `panels/graph-pane.ts` (`say`, `count`, `note`), `grafo/chart.ts`, `panels/graph-legend.ts` | T7, T10, T18 |
| `graph.js` 434–441 `graphBar`, `seedLabel` (`.gbar`, `#g-scope`, `#g-depth`, `.gfilter`, `[data-g]`) | `panels/graph-bar.ts` (con `createSegm`, dopo T4 di `piano/cornice-finestra`) | T18 |
| `graph.js` 541–553 il clic sulla barra, i menu «Colora i nodi per» e «Nel grafo», il filtro, il clic sulla legenda | `panels/graph-bar.ts`, `panels/graph-legend.ts` | T18 |
| `graph.js` 442–453 `graphMount` (`.graph`, `.gbody`, `.gstage`, le due tele, `.glegend`, `.gmeter`, `aside.gbench`), 427 `graphRebuild`, 454–460 `graphOpen`, `graphClose` | `panels/graph.ts` (`renderGraph`, `grafo/payload.ts`, `grafo/lazy.ts`, `grafo/warmup.ts`) | T10, T19 |
| `graph-edit.js` 11–116 e 163–209 la plancia: `MAINS`, `KNOBS`, `TOGS`, `ARROWS`, `GSECS`, `nodeCard`, `stylePick`, `benchRender`, `benchSync`, `setPreset`, `benchWire`, `core.js` 305–320 manopole | `panels/graph-bench.ts`, `panels/graph-bench-knob.ts` | T11 |
| `graph-edit.js` 44 `LOADS`, 118–129 `PHASES`, `benchMeter`, 167–175 `graphMode`, 197–198 «Annulla» | `panels/graph-bench-live.ts` | T14 |
| `graph.css` 1–35 e 111–114 il vassoio, la barra, la tela, la legenda, `.gmeter`, il cursore in Modifica | `theme/scrittoio/skin/graph.css` (riscritto); `container` (riga 2) e `touch-action` (riga 25) in `theme/scrittoio/structure/graph.css` | T19 |
| `graph.css` 37–110, 115–136, 144–151, 157–163 la plancia (testa, preset, principali, avanzate, strumenti, tempo, stili dei nodi, manopole, `.gbtn`, `.unpin-n`, `.gcard`; `.segm` solo contesto 104–105, 110) | `theme/scrittoio/skin/graph-bench.css`; la riga 67 (`.pers-c[aria-checked="true"]::after`, URL `data:`) in `theme/scrittoio/structure/graph.css` | T11 |
| `vicini.js` 10–19 e 32–45 `lgvSalti`, `lgvPassi`, forma di `lgvWalk`, `lgvCount` | `grafo/vicini/walk.ts` (lettura del payload), `crates/fub-features/src/graph/local.rs` (visita nel provider) | T4, T13 |
| `vicini.js` 46–65 `lgvLayout` | `grafo/vicini/layout.ts` | T9 |
| `vicini.js` 66–290 e 417–425 `lgvMake`, `lgvRender`, `lgvPark`, `lgvRefresh`, `lgvNode`, `lgvSays`, `lgvPlace`, etichette (176–229), `lgvAnim`, `lgvEdgeD`, `lgvPaint`, `lgvTmp`, `lgvSay`, `lgvRove`, `lgvMetro` | `panels/graph-local.ts`, `panels/graph-local-labels.ts`, `grafo/vicini/anim.ts` | T16 |
| `vicini.js` 291–316 `gpNb`, `gpFind`, `gpDist`, `gpSet`, `gpClear` | `grafo/path.ts` | T4 |
| `vicini.js` 313–319 `gpShow`, 394–416 `gpTo`, `pathAsk`; simulatore `palette.js` 46 | `grafo/path.ts` (`askPath`), `panels/graph-show.ts` (`showGraph`), `panels/graph-commands.ts`, gesto `gpTo` in `grafo/path-view.ts` | T4, T15, T20 |
| `vicini.js` 321–393 `gpIx`, `gpScopeAll`, `gpApply`, `gpBounds`, `gpDraw`, `gpRings`, `gpPill` | `grafo/path-view.ts` | T20 |
| `vicini.css` 7–64 e 74–84 (tranne 5–6 che sono del margine; 65–73 vanno a T20) | `theme/scrittoio/skin/graph-vicini.css`; `paint-order` (riga 30) e `forced-color-adjust` (riga 79) in `theme/scrittoio/structure/graph.css` | T16 |
| `vicini.css` 65–73 e 83 `.gp-pill` | `theme/scrittoio/skin/graph.css` | T20 |
| `icons.js`: snow 38, route 49, play 35, pause 36, step 37, stir 39, hand 40, min 50, restore 65, owl 73, fit 82, drop 84, heat 99, magnet 100, wave 101, shake 102, note 14, folder 16 | `grafo/icons.ts`, coi nomi `grafo-<nome>` | T1 |
| `tokens.css`, `dark.css` | ruoli facoltativi della ricetta in `sheet-*.css` (T1 di `piano/cornice-finestra`), letti sempre con la loro riserva; T24 toglie le eccezioni provvisorie di conformità | T24 |
| `sheet.js` 196 `MODES.graph`, `graphCount` nella riga di stato | `shells/scrittoio/frame/pane-status.ts`, `state/mode-menu.ts` | T24 |
| `prove/scena-grafo2.mjs` (g1–g6: le etichette che cambiano mentre il grafo si muove) | `bench/conformita/tela.mjs` | T23 |
| `prove/scena-v22.mjs` (vg1 il grafo locale, vg2 la strada) | `bench/scene/shell-grafo.mjs`, `bench/conformita/mappa-grafo.mjs` | T22 |

## Differenze dal prototipo, col motivo

Il codice del prototipo si sposta. Queste sono le sole differenze ammesse. Ogni coder che ne trova un'altra la scrive qui, nel `Registro` di `DECISIONS.md` e nella sua PR.

| Pezzo | Nel prototipo | Nell'app | Motivo |
|---|---|---|---|
| Le due tele | `canvas.g-grid`, `canvas.g-main` | `canvas.graph-bg`, `canvas.graph-main` | Il banco di scala (`bench/graph-scale.mjs`), il banco WebView (`bench/webview/run.mjs`) e le scene (`shell-cornice.mjs`, `gesti-documenti.mjs`) cercano questi nomi. Le regole CSS restano le stesse (`.gstage canvas`), cambia solo il nome della classe. |
| L'interruttore della plancia | `<label class="tog"><span>…</span><input type="checkbox"></label>` disegnato da `graph.css` 137–143 | `switchInput` (`panels/settings-fields.ts:424`, `input.setting-switch[role=switch]`) dentro `label`, con la misura 28×16 (pomello 12) solo dentro `.gbench` | Un solo interruttore in tutta l'app, come il piano delle impostazioni. |
| I controlli a segmenti | `segm()` di `core.js` | `createSegm` (`kit/segm.ts`, dopo T4 di `piano/cornice-finestra`); il grafo tiene solo le regole di contesto (`graph.css` 4–9, 104–105, 110; `vicini.css` 12) | Un solo componente a segmenti in tutta l'app. |
| I token della cornice | `--page`, `--chip`, `--sel`, `--block`, `--slip`, `--g1`…`--g8` in `tokens.css` e `dark.css` | letti sempre con riserva: `var(--page, var(--bg))`, `var(--chip, var(--bg-elev))`, `var(--sel, color-mix(in srgb, var(--accent) 10%, transparent))`, `var(--block, color-mix(in srgb, var(--accent) 5%, transparent))`, `var(--slip, var(--bg-panel))`; `--gN` con riserva `GROUP_TOKENS[N-1]` (`--syn-*`), poi `--accent` | Sono ruoli facoltativi della ricetta del tema (`piano/cornice-finestra` T1): la riserva resta per sempre per i temi di terzi. |
| La durata degli stati | `var(--state)` | `var(--duration-state, 90ms)` | È il nome dello stesso token nell'app (`sheet-light.css:56`, 90 ms come nel prototipo). |
| Il carattere del disegno | `FONT` scritto a mano («Hanken Grotesk») | `--font-ui`, con riserva `system-ui, sans-serif` | Il grafo segue il carattere del tema scelto dalla persona. |
| Le variabili scritte nel markup | `style="--c:var(--gN)"` (legenda), `style="--p:…;--d:…"` (manopole), `style="--lgv-f:…"` (metro e nodi del grafo locale) | lo stesso valore con `el.style.setProperty(…)` via CSSOM | La CSP vieta l'attributo `style` (`style-src-attr 'none'`, guardia `check-inline-styles.mjs`). Il CSSOM è ammesso. |
| Il markup | stringhe in `innerHTML`, con `esc()` e `ic()` | elementi creati con `document.createElement`, testi con `textContent`, icone con `iconEl(…)` (`ui/icons.ts:409`) | Un titolo di nota non entra mai in `innerHTML`. Classi, attributi e ordine dei figli restano quelli del prototipo. |
| I suggerimenti | `data-tip` e `#tip` di `core.js` | `attachTooltip(el, testo)` (`ui/tooltip.ts:34`), col suo disposer | È il suggerimento dell'app: stesso testo, stessa attesa. |
| Le animazioni del DOM | `spring`, `tween`, `enter`, `fadeIn` di `core.js` | `animate(el, { spring: "wide", … })`, `enter` di `apps/client/src/moto/` e 140 ms in uscita | Le molle dell'app sono le stesse (`moto/spring.ts:31`: wide 170/24, soft 300/30) e rispettano i livelli di moto. |
| La barra con le frecce | `roving(bar, …)` | `rovingToolbar(bar, …, lifetime)` (`kit/toolbar-keys.ts:76`) | È la barra con le frecce dell'app. |
| Moto ridotto | `.moto-ridotto` e `@media (prefers-reduced-motion: reduce)` | `:root[data-motion="reduced"]` più `@media (prefers-reduced-motion: reduce)` nel CSS; `reducedMotion()` e `onReducedMotionChange` (`theme/reduced-motion.ts`) nel codice | Nell'app il moto ridotto è anche un'impostazione della persona, non solo del sistema. |
| I menu | `openMenu` | `showContextMenu` (`ui/menu.ts:434`) | È il menu dell'app: tastiera, fuoco, chiusura. |
| I messaggi brevi e «Annulla» | `toast` con `valid: () => boolean` | `notify` (`ui/notify.ts:208`), ritirato con `NoticeHandle.withdraw()` appena lo stato cambia | È l'avviso dell'app; `withdraw()` impedisce di annullare su uno stato già superato, come `valid`. |
| Le misure della plancia | `benchMeter` con `toLocaleString('it-IT')` e testo fisso | `Intl.NumberFormat(resolvedLanguage(), …)` e frasi pluralizzate dal catalogo (`grafo.meter.*`) | Segue la lingua dell'app (italiano e inglese). |
| Il salvataggio delle manopole | cambio in memoria | `setConf(next, { preview: true })` su `input`, `saveConf` solo su `change` e altri cambi, svuotato al `dispose` | Niente scritture in `localStorage` a ogni fotogramma del trascinamento. |
| La frase di stato e il conto del grafo grande | `G.pane.say` nella riga di stato (visibile anche senza suggerimenti) e `.graph-count` assente | `openHintSource` (`editors/core/hints.ts`, con supporto a `keys: []` in `hints-row.ts`) più regione `role="status" aria-live="polite"` nascosta visivamente; conto in `.gmeter` e in `.status-words` (T24); `.graph-count` tolto | Usa la porta dei suggerimenti dell'app. Differenza: la riga visiva sparisce con `editor.hints` spento o sotto 620 px; la regione viva resta per i lettori di schermo. |
| I gruppi colorati | ogni cartella colorata con `g % 8` | primi 8 gruppi per numero di note e poi per nome in `--g1`…`--g8`; dal nono in poi `g = −1` (`--graph-node`) | Con più di otto cartelle due gruppi avrebbero lo stesso colore e la legenda mentirebbe. |
| I nodi `file` (allegati) | lista `ATTACH` nel vault di prova | campo `assets` del payload del provider, calcolato con `format_of` | Nessuna lista di estensioni tenuta nel client. |
| Il grafo locale nel margine | `lgvWalk` nel client, `fub-sim-vicini` in `localStorage`, auto-aggiunta scheda (`vicini.js` 21–29), `.box[data-box="vicini"]` (`vicini.css` 5–6), `.box-n` | vista del provider `graph.local` sulla barra destra, non `open_by_default`, profondità e verso nello stato della vista; auto-aggiunta, `.box*` e `.box-n` sono di `piano/cornice-margine` | La vista passa dalla porta ufficiale e la pila del margine la ospita nella scheda `n3` (T4 del margine). |
| Tinta, allegati e limite nel grafo locale | tinta cartella solo se `G.group === 'cartella'`, tutte le note, nessun allegato | tinta per cartella sempre accesa (classifica sulla visita, prime 8 `--gN`, resto `--graph-node`); nessun allegato (`format_of`); massimo 150 note (`LOCAL_LIMIT`) con «Le 150 più vicine di N»; tinta del metro dalla stessa classifica | Il pannello locale è indipendente dallo stato del grafo grande e resta leggibile in una colonna stretta in SVG. |
| Lo scheletro del grafo locale | `lgvRender` / `lgvPark` chiamati da `renderStack` | parcheggio a microtask in `panels/graph-local.ts` | `ui/node.ts` monta il nuovo `custom` prima di smontare il vecchio (righe 509–524). |
| Il grafo locale quando il grafo grande ha il fuoco | il margine segue `graphNote` (`margin.js:71`) | `graph.local` mostra «Nessuna nota aperta.» (`LOCAL_NO_DOC`) | `paneContext()` (`state/document-controller-modes.ts:407–426`) usa `activeDoc()`, come per i backlink; spingere la selezione del grafo nel contesto farebbe agire i comandi «sulla nota aperta» su un nodo del grafo. Che cosa segue il margine è del piano `piano/cornice-margine`. |
| «Mostra nel grafo» | `showIn(otherPane(FOCUS), 'grafo')` / `openBeside('grafo')` | `showGraph()` (`panels/graph-show.ts`) con `launchCommand("graph.open")` | La shell non nomina mai il letterale `"graph"` (`graph_has_two_halves.rs`). |
| Le preferenze | `localStorage` sparso (`PREF.nodeStyle`, `fub-sim-vicini`) | `grafo/config.ts` v3 (`fub.graph.conf.v3`) per il grafo grande; stato della vista del provider per il grafo locale | Una configurazione sola con migrazione dalla v2. |
| La scelta dell'arrivo della strada | il lanciatore in modalità «scegli», note irraggiungibili spente | `pickFromList` (`ui/dialogs.ts:163`) con le sole note raggiungibili, «N passi» accanto | Il lanciatore è del piano della finestra. Aggancio: `registerPathAsk`. |
| Pari nella strada e nella disposizione | strada: vince il titolo; disposizione locale: si ferma al titolo | strada: vince l'ordine della visita del kernel (`link_graph.rs:354–387`); disposizione locale: a parità di titolo vince l'id | Deterministico anche con note con lo stesso titolo in cartelle diverse. |
| Invio nel filtro dei nodi | il filtro accende soltanto | il filtro accende mentre si scrive; Invio filtra con la sintassi della ricerca, come oggi | Approvato il 2026-12-01 (D2, `DECISIONS.md`). Il provider sa già leggere `query` / `query_invalid`. |
| «nessuno» fra i colori | lo decide il disegno | `group_by: "none"` nel provider | La regola sta in chi raggruppa. |
| Selettori condivisi con le impostazioni e CSS morto | `.gbtn, .set-btn`; `.pers-c::after, .set-card::after`; `.gesti` (`graph.css` 152–156) | solo `.gbtn` e `.pers-c::after`; `.gesti` non si copia | `.set-btn` e `.set-card` sono di `piano/cornice-impostazioni`; nessun codice usa `.gesti`. |
| Il vassoio e il nome della linguetta | `.graph` è il vassoio; niente `.tab-view .tab-name` | `.graph` in `skin/graph.css` (vassoio comune in `piano/cornice-pdf` T3); `.tab-view .tab-name` resta in `skin/graph.css` finché non lo toglie la finestra | Nessuna attesa fra piani. |
| Il passaggio a «Modifica» e il comando strada | selettore nella testata; voce «Grafo: strada verso…» (`palette.js:46`) | comando unico `shell.graph.mode` e comando `shell.graph.path` (testi da `palette.js:46`) fino a T24; T24 collega il selettore di modo e `.status-words` della finestra | Il selettore è del piano della finestra (T9, T11). |
| Cose dell'app che il prototipo non disegna | non ci sono | righe «Verso» in «Nel grafo» (in locale), voce «Ricerca…» in «Colora i nodi per» (`promptText`), elenco accessibile `<details class="graph-list">` chiuso sotto il disegno; linea del tempo tolta | Approvato il 2026-12-01 (D3, `DECISIONS.md`). |
| Gli stati vuoti, caricamento ed errore | non ci sono | frasi centrate con le classi del prototipo, e un `.gbtn` «Riprova» | Approvato il 2026-12-01 (D4, `DECISIONS.md`). |
| Le dichiarazioni rifiutate dalla pelle | nel CSS del pezzo | in `theme/scrittoio/structure/graph.css` | Vedi «Scelte prese nel piano». |
| I nomi delle icone | `ic('magnet')` | `grafo-magnet` (18 icone in `grafo/icons.ts`) | Vedi «Scelte prese nel piano». |

## La vista `graph.local`

Contratto fra `crates/fub-features/src/graph/local.rs` (T13), `apps/client/bench/fake-ipc-grafo.ts` (T12) e `apps/client/src/grafo/vicini/walk.ts` / `panels/graph-local.ts` (T4, T16).

- **Identità:** view id `GRAPH_LOCAL_VIEW = "graph.local"`, namespace `GRAPH_LOCAL_NS = "fub:graph-local"`, superficie `ViewSurface::RightSidebar`, icona `"graph"`, **senza** `open_by_default` (la posiziona il layout del margine, scheda `n3` di `piano/cornice-margine`).
- **Interessi:** `refresh: EventMask::of([EventKind::IndexUpdated, EventKind::BatchEnded])`, `follows: ContextMask::document()`.
- **Senza nota attiva:** `UiNode::empty_state(Text::key(LOCAL_NO_DOC))` («Nessuna nota aperta.» / «No note open.»).
- **Con nota attiva (`seed`):** `UiKind::Custom { ns: "fub:graph-local", payload, fallback: [empty_state(LOCAL_FALLBACK)] }`, con payload JSON:

```json
{
  "seed": "Progetti/Mostra.md",
  "depth": 1,
  "direction": "both",
  "total": 12,
  "nodes": [
    { "doc": "Progetti/Allestimento.md", "depth": 1, "via": "Progetti/Mostra.md", "fw": true, "bw": true }
  ],
  "groups": {
    "Progetti/Mostra.md": "Progetti",
    "Progetti/Allestimento.md": "Progetti"
  }
}
```

- **Regole del payload:**
  - `depth`: `1 | 2 | 3` (stato di vista `depth`, di serie 1).
  - `direction`: `"outbound" | "inbound" | "both"` (stato di vista `direction`, di serie `"both"`).
  - `nodes`: al massimo `LOCAL_LIMIT = 150` elementi, in ordine del kernel (distanza, poi `DocId`), senza il `seed` e senza allegati (filtrati con `format_of`). Ogni `via` è il `seed` o un nodo che compare prima (con filtro difensivo).
  - `total`: numero di documenti raggiunti (senza il `seed`) prima del taglio a 150.
  - `fw` / `bw`: da una seconda domanda `neighbors(Docs{kept ∪ seed}, Outbound, 1)`, che dà le coppie `(via, doc)` reali nei due versi.
  - `groups`: cartella (`rsplit_once('/')`, vuoto per la radice) di tutti i `nodes` più il `seed`.
- **Azioni:**
  - `"open"` con `{ "doc": "<id>" }` → `ViewUpdate::Navigate { doc_id }`.
  - `"depth"` con `{ "depth": 1 | 2 | 3 }` → salva lo stato via `save_depth` e risponde `ViewUpdate::Replace { root }`.
  - `"direction"` con `{ "direction": "outbound" | "inbound" | "both" }` → salva lo stato via `save_direction` e risponde `ViewUpdate::Replace { root }`.
  - Ogni altra azione o valore fuori gamma → `ViewUpdate::None`.

## Confini e dipendenze

| Da chi | Che cosa | Dove serve |
|---|---|---|
| `piano/cornice-finestra` | i ruoli facoltativi della ricetta del tema (`--page`, `--chip`, `--sel`, `--block`, `--slip`, `--g1`…`--g8`, T1); `createSegm` / `.segm` e `bench/conformita/cornice/comuni.mjs` (T4); `.pane-head` (T9); `.pane-status`, `.status-words` e il selettore di modo (T11); il lanciatore in modalità «scegli» | T11, T16, T18 e T22 dipendono da T4; T24 dipende da T1, T9 e T11. Fino ad allora: riserve sui token, palette (`shell.graph.mode`), `pickFromList`. |
| `piano/cornice-margine` | la pila del margine, le regole `.box[data-box="vicini"]` (`vicini.css` 5–6), `.box-n`, l'auto-aggiunta della scheda (`vicini.js` 21–29) e la regola su cosa segue il margine col grafo grande a fuoco | la vista `graph.local` (T13) entra nella scheda `n3` col suo T4. |
| `piano/cornice-impostazioni` | `.set-btn`, `.set-card`, l'interruttore `.tog` → `.setting-switch` | nessuna attesa: il grafo usa solo `.gbtn` e `.pers-c`, e `switchInput` già nell'app. |
| `piano/cornice-pdf` | il vassoio comune (il suo T3) | nessuna attesa: chi arriva secondo riusa la regola. |

Che cosa questo piano offre agli altri:

- `panels/graph-pane.ts`: il modo, la frase di stato, il conto e `note()` di ogni grafo montato. Lo leggono la testata, la riga di stato e il selettore di modo della finestra.
- `grafo/path.ts`: `registerPathAsk`, per mettere il lanciatore al posto di `pickFromList`.
- La vista `graph.local` (`"fub:graph-local"`), per la scheda `n3` del margine.
- I comandi `shell.graph.mode` e `shell.graph.path`.
- Le 18 icone `grafo-*`.

## Rischi

| Rischio | Cosa si fa |
|---|---|
| La scala: 10 000 note col motore nuovo. Il motore di oggi ha i livelli (`calculateTier`), il prototipo no. | T19 misura con `bench/graph-scale.mjs` a 2 000 e 10 000 nodi e mette i numeri nella PR. I controlli duri (risorse a zero dopo la chiusura, heap stabile a 10 000 con 16 finestre) devono passare. Se la fluidità a 10 000 è peggiore di oggi, T19 lo scrive nel `Registro` di `DECISIONS.md` e apre una segnalazione: il passo si accorcia per i grafi grandi, non si cambia il motore. |
| Il banco di scala gira in CI e cerca le classi vecchie (`.graph-panel-azioni button`, `src/graph/`, `setPointerCapture` sul canvas) e `waitIdle` aspetta zero `rAF` (ma `benchLoop` gira finché `.gbench` è visibile). | T19 lo riallinea: aggiorna `graphOwned`/`moduleOwned`/`setPointerCapture` (`.gstage`), apre «Modifica», preme `[data-gact="warm"]`, raccoglie i 120 fotogrammi e richiude «Modifica» prima di `waitIdle`. Così resta fedele a `docs/product/performance-budget.md`. |
| I file generati `skin.css` e `structure.css` cambiano anche negli altri sette piani. | Un task per ondata li rigenera (T1, T11, T16, T19, T20, T24). Su un conflitto si rigenera da capo con `npm run theme:generate`, mai a mano. |
| Le foto del banco visivo (`graph-light.png`, `graph-dark.png` e le nuove scene di T22) cambiano con T19 e T22. | Vengono solo dal runner (`baseline.yml`), mai da questa macchina. |
| «Modifica» si raggiunge solo dalla palette (`shell.graph.mode`), finché non arriva T24 dopo `piano/cornice-finestra`. | È scritto nel piano e il comando ha un nome chiaro («Grafo: Esplora o Modifica»). |
| Le foto del prototipo hanno i colori della cornice (`piano/cornice-finestra` T1), l'app le riserve; e `.segm` era rimasto in `DA_COPRIRE` di finestra T4. | T22 misura `.segm` ed elenca le eccezioni sui token una per una col motivo; T24 le toglie quando la finestra è unita. |
| La frase di stato del grafo (`say`) passa da `hints-row.ts`, che sparisce con `editor.hints` spento o sotto 620 px. | Una regione `role="status" aria-live="polite"` nascosta visivamente mantiene gli annunci per i lettori di schermo; la differenza è registrata. |
| La correzione di `outbound` in `save_direction` (T13) cambia il comportamento per chi aveva salvato `direction` nel vecchio provider. | Il vecchio codice scartava `outbound` per errore: la correzione fa funzionare il verso scelto senza rompere `both` (che resta il valore di serie). |
| Il parcheggio a microtask dello scheletro del grafo locale (T16) poggia sull'ordine di `ui/node.ts` (nuovo `render` prima del vecchio `dispose`). | È verificato su `ui/node.ts:509–524` e coperto da un test dedicato in `panels/graph-local.test.ts`, con pulizia garantita se nessuno reclama lo scheletro. |
| Nel finto host del banco (T12) `graph.local` usa un seme fisso e non segue la nota aperta; nell'app vera, col grafo grande a fuoco, `graph.local` mostra «Nessuna nota aperta.». | Al banco bastano il seme fisso e i gesti del pannello; per l'app vera il comportamento è allineato ai backlink e segnalato al piano `piano/cornice-margine`. |
| `docs/product/search-links-and-graph.md` è a 449 righe su un tetto di 450 (`check-doc-size.mjs`). | T13, T19 e T20 sostituiscono i paragrafi superati invece di accodare, e controllano con `node .github/scripts/check-doc-size.mjs`. |
| Gli id `shell.graph.mode` e `shell.graph.path` toccano `crates/fub-host/src/shell.rs` e il mirror `shell-keys.generated.ts`. | T15 rigenera il mirror con `UPDATE_MIRROR=1` e verifica `shell_keys_mirror.rs`. |

## T1 · Le frasi e le icone del grafo

Perché: quasi tutti i task dopo hanno bisogno di frasi e di icone. Se le aggiunge un task solo, nessuno si contende i cataloghi o l'elenco delle icone.
Tocca:
- `apps/client/src/i18n/catalog-it-grafo.ts` (nuovo)
- `apps/client/src/i18n/catalog-en-grafo.ts` (nuovo)
- `apps/client/src/i18n/catalog.ts`
- `apps/client/src/i18n/catalog-en.ts`
- `apps/client/src/grafo/icons.ts` (nuovo)
- `apps/client/src/ui/icon-names.test.ts`
- `apps/client/theme/author/icon-names.json`
- `apps/client/theme/author/README.md` (generato da `npm run theme:generate`)
Non toccare:
- `catalog-it-esplora.ts` e `catalog-en-esplora.ts`: le chiavi `graph.*` di oggi restano finché il grafo vecchio c'è. Le toglie T21.
- `apps/client/src/ui/icons.ts`: le icone si registrano da fuori, con `registerIcon`.
- I file di `PLAN-ui/`: si leggono soltanto.
Dipende da: nessuno
Cosa fare:
1. **I cataloghi.** Crea `catalog-it-grafo.ts` con `export const IT_GRAFO = { … }` e `catalog-en-grafo.ts` con `export const EN_GRAFO = { … }`. Copia l'intestazione di `catalog-it-menu.ts`: «Solo dati, senza import». In `catalog.ts` aggiungi `import { IT_GRAFO }` e `...IT_GRAFO` in fondo a `IT`. In `catalog-en.ts` fai lo stesso con `EN_GRAFO`. `EN` è un `Record<Key, string>`: una chiave italiana senza inglese non passa `npm run typecheck`.
2. **Le frasi del prototipo.** Ogni testo italiano che si vede a schermo in `PLAN-ui/graph.js`, `graph-edit.js`, `vicini.js`, `graph-styles.js` (nomi e righe degli stili dei nodi) e `graph-sim.js` (`PRESET_INFO`) diventa una chiave. Sono circa 170: nomi, suggerimenti (`tip`), `aria-label`, avvisi, frasi di stato, le parole delle manopole (`word(…)` di `KNOBS`, `MAINS`), le fasi. Usa i prefissi della tabella sotto. Il testo resta identico al prototipo, virgolette « » comprese. Una parte variabile diventa `{nome}`. Un singolare e un plurale diventano due chiavi `.one` e `.other`, da leggere con `plural()` (`i18n/strings.ts:219`), come «1 salto / 2 salti» (`lgvSalti`) e «1 passo / 2 passi» (`lgvPassi`).
3. **Le frasi che il prototipo non ha.** Servono al piano. Il titolo e la riga di «Grafo: strada verso…» vengono dalla palette del simulatore completo (`~/.cache/fub-prealpha/simulatore-cornice/src/palette.js:46`). Il testo è questo:

| Chiave | Italiano | Inglese |
|---|---|---|
| `grafo.cmd.edit` | Grafo: Modifica | Graph: Edit |
| `grafo.cmd.explore` | Grafo: Esplora | Graph: Explore |
| `grafo.cmd.path` | Grafo: strada verso… | Graph: path to… |
| `grafo.cmd.path.desc` | La strada più corta fra la nota aperta e un'altra, accesa nel grafo. | The shortest path between the open note and another one, lit in the graph. |
| `grafo.cmd.mode` | Grafo: Esplora o Modifica | Graph: Explore or Edit |
| `grafo.cmd.edit.desc` | Apre la plancia del grafo: preset, regolazioni e strumenti. | Opens the graph deck: presets, settings and tools. |
| `grafo.cmd.explore.desc` | Chiude la plancia e torna a esplorare il grafo. | Closes the deck and goes back to exploring the graph. |
| `grafo.mode.explore` | Esplora | Explore |
| `grafo.mode.explore.desc` | Si guarda e si naviga: un clic apre la nota | Look around and navigate: a click opens the note |
| `grafo.mode.edit` | Modifica | Edit |
| `grafo.mode.edit.desc` | Si dispongono i nodi, si regolano aspetto e forze | Arrange nodes, tune look and forces |
| `grafo.path.pick.title` | Strada verso… | Path to… |
| `grafo.path.none_from` | Da «{from}» non parte nessuna strada: non è collegata a nessun'altra nota. | No path starts from “{from}”: it is not linked to any other note. |
| `grafo.local.more` | Le {shown} più vicine di {total} | The {shown} closest of {total} |
| `grafo.state.loading` | Carico il grafo… | Loading the graph… |
| `grafo.state.error` | Il grafo non si è caricato. | The graph did not load. |
| `grafo.state.retry` | Riprova | Try again |
| `grafo.undo.unpin` | Rimette fermi i nodi liberati | Pins the freed nodes again |
| `grafo.undo.reset` | Rimette le regolazioni di prima | Puts the previous settings back |

4. **Le frasi che il grafo di oggi ha già** e che il piano tiene (scelte D2–D4 approvate il 2026-12-01, `DECISIONS.md`). Copia il testo della chiave vecchia, uguale, in una chiave nuova:

| Chiave nuova | Copia il testo di |
|---|---|
| `grafo.empty` | `graph.empty` |
| `grafo.dir.label`, `grafo.dir.outbound`, `grafo.dir.inbound`, `grafo.dir.both` | `graph.local.direction`, `graph.local.outbound`, `graph.local.inbound`, `graph.local.both` |
| `grafo.color.query`, `grafo.color.queries_placeholder` | `graph.group.query`, `graph.group.queries_placeholder` |
| `grafo.query.invalid` | `graph.query.invalid` |
| `grafo.list.label`, `grafo.list.open`, `grafo.list.more`, `grafo.list.empty`, `grafo.list.previous`, `grafo.list.next`, `grafo.list.page` | le chiavi `graph.list.*` con lo stesso nome |
| `grafo.local.none` | `graph.local.none` |

5. **I prefissi.**

| Prefisso | Che cosa |
|---|---|
| `grafo.bar.*` | la barra: «Tutto», «Attorno a «{note}»», salti, filtro, i due menu, lo zoom |
| `grafo.color.*`, `grafo.show.*` | le voci dei menu «Colora i nodi per» e «Nel grafo», anche «Rimetti in ordine» |
| `grafo.legend.*`, `grafo.say.*`, `grafo.count.*` | la legenda, la frase di stato (`graphSay`, `nodeSays`), il conto (`graphCount`) |
| `grafo.preset.<id>.name`, `grafo.preset.<id>.line` | i sei preset di `PRESET_INFO`; `<id>` è la chiave del prototipo (`lettura`, `organico`, …) |
| `grafo.style.<id>.name`, `grafo.style.<id>.line` | i tre stili dei nodi (`cerchi`, `sfumato`, `anelli`) |
| `grafo.bench.*`, `grafo.meter.*` | la plancia: testa, sezioni (`GSECS`), preset personale, piede, scheda del nodo (`nodeCard`), avvisi di «Annulla» (`unpin_done`, `reset_done`), e le misure di `benchMeter` |
| `grafo.knob.<k>.label`, `grafo.knob.<k>.tip`, `grafo.knob.<k>.w<N>` | le manopole di `KNOBS`; `w<N>` sono le parole di `word(…)`, nell'ordine; `MAINS` va in `grafo.knob.<k>.lo` e `.hi` |
| `grafo.tog.*`, `grafo.arrows.*` | gli interruttori (`TOGS`) e le frecce (`ARROWS`) |
| `grafo.tool.<id>.*` | i sette strumenti (`TOOLS`): nome e suggerimento |
| `grafo.phase.*`, `grafo.load.*` | le fasi (`PHASES`) e i carichi di prova (`LOADS`) |
| `grafo.local.*` | il grafo locale (`vicini.js` 66–290 e 417–425): testata, comandi, piede, metro |
| `grafo.path.*` | la strada: le frasi di `pathAsk`, `gpSet`, `gpPill` e del metro, elencate in `LEGGIMI-grafo.md` |
| `grafo.cmd.*`, `grafo.mode.*`, `grafo.state.*`, `grafo.dir.*`, `grafo.query.*`, `grafo.list.*`, `grafo.undo.*` | le frasi dei punti 3 e 4 |

6. **L'inglese.** Ogni chiave ha la sua traduzione, breve e semplice come l'italiano. `gergo.test.ts` controlla le parole vietate nelle due lingue.
7. **Le icone.** Crea `grafo/icons.ts` sul modello di `editors/media/icons.ts`: `GRAFO_ICONS` (nome → tracciati) e `useGrafoIcons(): Teardown`, contato (il primo che monta registra, l'ultimo che smonta toglie). I tracciati vengono da `PLAN-ui/icons.js`, righe: snow 38, route 49, play 35, pause 36, step 37, stir 39, hand 40, min 50, restore 65 (`BACK`, perché `restore` di `ui/icons.ts:103` è il ripristino finestra), owl 73 (per «Esplora» in T24), fit 82, drop 84, heat 99, magnet 100, wave 101, shake 102, note 14, folder 16. Il nome nell'app è `grafo-<nome>`: `grafo-snow`, `grafo-route`, … Copia i tracciati come sono. Se in `icons.js` una figura ha cerchi o rettangoli, scrivili come tracciati `d` equivalenti, perché `registerIcon` accetta solo tracciati: la regola è `themeIconFault` (`rules/mirrored.ts`).
8. **L'elenco delle icone.** In `ui/icon-names.test.ts` aggiungi `"../grafo/icons.ts"` a `REGISTRARS` (riga 36), l'import di `useGrafoIcons` e `life.add(useGrafoIcons());` accanto a `useMediaIcons()`. Aggiungi i diciotto nomi, in ordine alfabetico, a `theme/author/icon-names.json`. Poi lancia `npm run theme:generate`: riscrive l'elenco in `theme/author/README.md`. Chiudi con `npm run theme:verify`.
Dal prototipo: `PRESET_INFO` (`graph-sim.js` 36); tutti i testi di `graph.js`, `graph-edit.js`, `vicini.js` e `graph-styles.js`; le diciotto figure di `icons.js`.
Casi limite:
- Una frase del prototipo costruita con pezzi (`'Una regolazione tua'` oppure `n + ' regolazioni tue'`, poi `' su «' + nome + '».'`) diventa una frase intera per numero (`.one` e `.other`), con `{name}` dentro. Mai pezzi di frase incollati: in inglese l'ordine cambia.
- Un testo che il prototipo scrive dentro un attributo (`aria-label`, `data-tip`) è una frase come le altre.
- Le chiavi non usate restano finché un task dopo non le usa: nel repository non c'è una guardia sulle chiavi inutilizzate.
- Il numero di icone non supera il limite dei temi: oggi sono 614, il tetto è 1024 (`THEME_ICON_LIMITS.icons`).
Fatto quando:
- `npm run typecheck` passa: ogni chiave italiana ha la sua inglese.
- `npx vitest run src/ui/icon-names.test.ts src/i18n` passa.
- `npm run theme:verify` passa.
- Il catalogo italiano contiene «Strada più corta», «Riscalda», «Lettura pulita» e «Rimetti in ordine», scritti come nel prototipo.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T2 · Il motore del grafo, portato

Perché: il motore del prototipo è il comportamento che l'utente ha approvato: come si muove ogni preset, quando si ferma, le fasi, la gelatina. Si porta in TypeScript con gli stessi numeri, e una prova lo dimostra.
Tocca:
- `apps/client/src/grafo/sim/constants.ts` (nuovo)
- `apps/client/src/grafo/sim/presets.ts` (nuovo)
- `apps/client/src/grafo/sim/world.ts` (nuovo)
- `apps/client/src/grafo/sim/tree.ts` (nuovo)
- `apps/client/src/grafo/sim/grid.ts` (nuovo)
- `apps/client/src/grafo/sim/forces.ts` (nuovo)
- `apps/client/src/grafo/sim/step.ts` (nuovo)
- `apps/client/src/grafo/sim/index.ts` (nuovo)
- `apps/client/src/grafo/sim/sim.test.ts` (nuovo)
- `apps/client/src/grafo/sim/traiettoria.fixture.json` (nuovo, generato)
- `apps/client/scripts/grafo-traiettoria.mjs` (nuovo)
Non toccare:
- `apps/client/src/graph/`: il motore di oggi resta com'è finché T21 non lo toglie.
- `PLAN-ui/graph-sim.js`: si legge e basta.
Dipende da: nessuno
Cosa fare:
1. **Porta `PLAN-ui/graph-sim.js` riga per riga**, nei file di sotto. Stesse operazioni, nello stesso ordine: niente formule riscritte, niente `Math.hypot` al posto di `Math.sqrt`, niente cicli riordinati. I numeri di JavaScript sono gli stessi double: se le operazioni restano quelle, i risultati restano uguali al bit.

| File | Che cosa ci va (righe di `graph-sim.js`) |
|---|---|
| `constants.ts` | le costanti di 37–47 (`TIME_SCALE` … `FWD`) e `WOB` (346) |
| `presets.ts` | `organic` (26), `PRESETS` (28–35), il tipo `PhysicsConfig` (i campi di `organic()`), `PresetId` e `PRESET_IDS` nell'ordine `lettura, organico, compatto, densa, arioso, elastico`, `alive` (49) |
| `world.ts` | il tipo `World` (i campi di `worldMake`), `clampN`, `worldMake`, `crowd`, `worldPrep`, `worldWake`, `worldSeed`, `worldCanRest`, `worldLand`, `worldSettle`, `worldShake`, `worldShock`, `worldNear` |
| `grid.ts` | `gridMake`, `cellHash`, `gridFill` |
| `tree.ts` | `treeMake`, `treeGrow`, `treeNode`, `treeAdd`, `treeBuild` |
| `forces.ts` | `forces`, `collide` |
| `step.ts` | `worldStep` |
| `index.ts` | rende pubblico ciò che serve fuori: i tipi, `PRESETS`, `PRESET_IDS`, `organic`, `G_DT`, `WOB` e le funzioni `world*` |

   I nomi e i commenti restano quelli del prototipo, in italiano. `PRESET_INFO` non si porta: i nomi e le righe dei preset sono già nel catalogo (T1), con le chiavi `grafo.preset.<id>.*`.
2. **Il generatore della traiettoria**, `scripts/grafo-traiettoria.mjs`.
   - Legge il motore da `--da=<file>`. Senza `--da` usa `PLAN-ui/graph-sim.js` se c'è, se no `git show origin/piano/cornice-grafo:PLAN-ui/graph-sim.js`.
   - Lo esegue con `node:vm`, passando `performance` nel contesto. Ne prende le funzioni come fa `PLAN-ui/prove/sim-test.mjs` (riga 7).
   - Costruisce un vault finto di 450 nodi con `fake(450, 7)` di `sim-test.mjs`, e la semina con `rnd(3)` e `ready()` della stessa prova.
   - Per ogni preset fa 300 passi di `worldStep` e annota, ai passi 1, 30, 120 e 300: `alpha`, la somma di |x|+|y| su tutti i nodi, `x` e `y` di 24 nodi (gli indici `0, 19, 38, …`).
   - Scrive `src/grafo/sim/traiettoria.fixture.json` con: la chiave `"_generato"` (il comando che lo rigenera), `n`, gli archi del vault finto, i raggi `r`, il seme e i valori annotati.
   - Con `--rapporto=velocita` o `--rapporto=fasi` stampa le due misure di `sim-test.mjs` (tempo per passo; le fasi solido, liquido e gas), senza scrivere niente.
3. **`sim.test.ts`.**
   - **traiettoria**: legge la fixture, ricostruisce il mondo dagli archi e dai raggi, semina con la copia di `rnd` (una riga), fa gli stessi passi. Ogni valore annotato combacia entro 1e-6.
   - **tenuta**, da `sim-test.mjs`: per n = 36 e n = 300, con ogni preset, il grafo si posa entro 3600 passi e si ferma (`worldCanRest`). Dopo `worldWake(w, 0.3)` e una spinta (`w.vx[1] += 600`) si posa di nuovo, e per altri 30 passi non si muove.
   - **estremi**: ogni manopola a ciascuno dei suoi due capi, su 36 nodi, per le cinque forme (`vault`, `stella`, `cricca`, `catena`, `griglia`), più il vault da 300 nodi: 1500 passi, controllati dal passo 360. Nessun numero diventa infinito o `NaN`. I capi delle manopole sono i `min` e `max` di `KNOBS` (`PLAN-ui/graph-edit.js` 15–40); copiali nella prova.
   - **caso**: circa 120 prove a caso da 500 passi, con n fra 36 e 120. Nessun numero non finito.
Dal prototipo: `graph-sim.js` 1–346; le prove di `prove/sim-test.mjs` (tenuta, estremi, caso; velocità e fasi come rapporto).
Casi limite:
- Un grafo vuoto (`n = 0`) e un grafo di un nodo solo: `worldMake`, `worldStep` e `worldNear` non cadono. Aggiungi due prove.
- Archi che chiudono su sé stessi (`a === b`): la prova li toglie come `world()` di `sim-test.mjs`. Il motore li riceve già tolti (T10).
- `worldSettle` dipende dall'orologio (`performance.now`): la traiettoria non la usa.
- `tenuta` è lenta: se la prova supera i 20 secondi, usa n = 36 e n = 120, e scrivi la scelta nel `Registro` di `DECISIONS.md`.
Fatto quando:
- `npx vitest run src/grafo/sim` passa.
- `node scripts/grafo-traiettoria.mjs` rigenera la fixture identica: `git diff --exit-code src/grafo/sim/traiettoria.fixture.json` non trova differenze.
- Cambiare un solo numero di `presets.ts` (prova a mano, poi rimetti il valore) fa fallire la traiettoria.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T3 · I test di graph.rs in un file loro

Perché: `crates/fub-features/src/graph.rs` ha 1641 righe e un tetto (`.github/scripts/source-size-ceilings.txt`, riga 75): non può crescere. T13 ci deve aggiungere la vista del grafo locale. Spostare i test libera circa 370 righe.
Tocca:
- `crates/fub-features/src/graph.rs`
- `crates/fub-features/src/graph/tests.rs` (nuovo)
- `.github/scripts/source-size-ceilings.txt`
Non toccare:
- Il codice di `graph.rs` sopra i test: solo spostamento, nessun cambiamento.
- `crates/fub-features/tests/graph_view_e2e.rs` e `tests/graph_has_two_halves.rs`.
Dipende da: nessuno
Cosa fare:
1. Sposta il contenuto di `mod tests { … }` (da riga 1272 di `graph.rs` alla fine) in `crates/fub-features/src/graph/tests.rs`, senza cambiare una riga. Al suo posto, in `graph.rs`, resta `#[cfg(test)]\nmod tests;`, come in `search.rs:355`.
2. Lancia `node .github/scripts/check-source-size.mjs --aggiorna`: abbassa o toglie il tetto di `graph.rs`.
3. Confronta il numero dei test prima e dopo: `cargo nextest run -p fub-features graph::tests` (con `NEXTEST_STATUS_LEVEL=pass` per vederli tutti).
Dal prototipo: nessuno
Casi limite:
- I test usano `super::*` e degli import propri: restano validi, perché il modulo resta figlio di `graph`.
- Un helper `#[cfg(test)]` fuori da `mod tests`, se c'è, resta in `graph.rs`.
Fatto quando:
- `graph.rs` ha meno di 1300 righe.
- La riga di `graph.rs` in `source-size-ceilings.txt` è scesa sotto 1300 righe, o non c'è più.
- `cargo nextest run -p fub-features` passa con lo stesso numero di test di prima.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T4 · I vicini e la strada più corta, dall'indice

Perché: la strada più corta chiede all'indice chi è collegato a chi. La porta c'è già: `query_index` con la domanda `neighbors`. Manca solo chi la chiede dal client. Il grafo locale invece riceve la visita già fatta dal provider (T13): qui serve solo chi la legge.
Tocca:
- `apps/client/src/host/query.ts`
- `apps/client/src/host/query.test.ts`
- `apps/client/src/grafo/data.ts` (nuovo)
- `apps/client/src/grafo/data.test.ts` (nuovo)
- `apps/client/src/grafo/path.ts` (nuovo)
- `apps/client/src/grafo/path.test.ts` (nuovo)
- `apps/client/src/grafo/vicini/walk.ts` (nuovo)
- `apps/client/src/grafo/vicini/walk.test.ts` (nuovo)
Non toccare:
- `host/contract-query.ts`: la domanda `neighbors` e `NeighborRef` (`doc`, `via`, `depth`) ci sono già (righe 306, 394, 480).
- Il kernel (`crates/`): nessuna domanda nuova.
- I cataloghi: le frasi le ha messe T1.
Dipende da: T1
Cosa fare:
1. **`neighbors()` in `host/query.ts`**, vicino a `linkedFrom` (riga 444):
   `export async function neighbors(seeds: readonly string[], direction: LinkDirection, depth: number, window: PageWindow): Promise<Paged<NeighborRef>>`.
   I semi vanno come `{ any: [{ all: [{ negated: false, predicate: { kind: "docs", docs: [...seeds] } }] }] }`. `depth` va da 1 a 255. Con `seeds` vuoto risponde `{ items: [], offset: 0, total: 0 }` senza chiedere. Aggiungi la prova in `query.test.ts`, come le altre: la domanda che parte e la risposta che si apre.
2. **`grafo/data.ts`**: tre domande, tutte con `neighbors()` o `vaultEntries()`.
   - `reach(seed, direction, depth)`: la visita da una nota, senza finestra, in ordine di distanza e poi di percorso, come la dà il kernel (`crates/fub-kernel/src/graph/link_graph.rs:354`). Restituisce `{ d: Map<string, number>, via: Map<string, string> }`: `d` viene dal campo `depth` di `NeighborRef`, `via` dal campo `via`.
   - `linkPairs(docs)`: tutti gli archi uscenti di quelle note, con `neighbors(docs, "outbound", 1, WITHOUT_PAGE)`. Restituisce un `Set` di chiavi `` `${via}\u0000${doc}` ``. Il provider visita ogni seme per conto suo (`crates/fub-kernel/src/index/core/provider.rs:196`): ogni arco uscente di ogni seme c'è.
   - `assetDocs()`: i percorsi degli allegati, con `vaultEntries(WITHOUT_PAGE, "asset")`.
3. **`grafo/vicini/walk.ts`**: legge la visita che manda la vista `graph.local` (T13). Prende il posto di `lgvWalk` (`vicini.js` 32–43), che nel prototipo faceva la visita da sé. Non fa domande all'indice.
   - `readWalk(payload: unknown): Walk | null`, con `Walk = { seed: string; depth: 1 | 2 | 3; dir: "out" | "in" | "both"; d: Map<string, number>; via: Map<string, string>; edges: { k: string; a: string; b: string; fw: boolean; bw: boolean }[]; total: number; groups: Map<string, string> }`.
   - La forma del payload è quella della sezione «La vista graph.local» di questo piano. `outbound` diventa `out`, `inbound` diventa `in`, `both` resta `both`.
   - `d` ha il seme a 0 e ogni nodo alla sua `depth`. `via` ha il genitore di ogni nodo. `edges` ha un arco per nodo, dal genitore al figlio, come nel prototipo: `a = via`, `b = doc`, `k = a + ">" + b`, `fw` e `bw` dal payload.
   - Si legge in ordine. Un nodo il cui `via` non è il seme né un nodo letto prima si salta: così non resta mai un nodo senza genitore.
   - Spazzatura (`null`, un numero, `seed` vuoto, `nodes` che non è una lista): `null`. Un campo sbagliato dentro un nodo (una `depth` fuori da 1…3, un `fw` che non è un booleano): si salta quel nodo. `total` che manca o è più piccolo dei nodi letti vale il numero dei nodi letti. `depth` e `direction` che mancano valgono 1 e `both`.
   - `walkCount(walk)` porta `lgvCount` senza la parte della strada: `walk.d.size − 1`.
4. **`grafo/path.ts`**: porta `gpNb`, `gpFind`, `gpDist`, `gpSet` e `gpClear` (`vicini.js` 291–316), e `pathAsk` (401–416).
   - Il tipo: `GraphPath = { from: string; to: string; ids: readonly string[]; dirs: readonly ("→" | "←" | "↔")[]; root: string }`. `root` è il vault aperto quando la strada è nata (`openVaultRoot()`).
   - `findPath(from, to)`: una chiamata `reach(from, "both", 255)` senza finestra. Si risale da `to` a `from` lungo `via`. Le direzioni di ogni passo vengono da `linkPairs(ids)`: `↔` se c'è l'arco nei due versi, `→` se c'è solo da `ids[i]` a `ids[i+1]`, se no `←`. Restituisce `GraphPath`, oppure `{ miss: "none" | "same" | "not-note" }`.
   - Lo stato: `setPath(p)`, `clearPath()`, `currentPath()`, `onPathChange(fn): Teardown`. Una strada sola per finestra, come `G.path`. `currentPath()` restituisce `null` se il vault aperto non è più `root`: così una strada non sopravvive al cambio di vault, e non serve un ascoltatore globale.
   - `pathDistances(from)`: le note raggiungibili, senza allegati, con la loro distanza. Una chiamata `reach` e una `assetDocs`.
   - La scelta dell'arrivo: `type PathAsk = (from: string, reachable: ReadonlyMap<string, number>) => Promise<string | null>` e `registerPathAsk(ask): Teardown`. Senza nessuno registrato vale `pickFromList` (`ui/dialogs.ts:163`): titolo `grafo.path.pick.title`, segnaposto con la frase del prototipo («Da «A» fino a quale nota?»), una voce per nota raggiungibile in ordine di distanza e poi di titolo. L'etichetta è `docTitle(doc)` (`state/document-controller-draw.ts:418`), il dettaglio è «N passi» (`plural`).
   - `askPath(from: string | null): Promise<GraphPath | null>`: restituisce la strada accesa, oppure `null` (nessuna nota, nessuna strada, scelta annullata, risposta superata). Chi la chiama decide se mostrare il grafo grande (T15, T16). Senza nota, l'avviso «Apri prima una nota: la strada parte da lì.». Senza note raggiungibili, `grafo.path.none_from`. Poi si chiede l'arrivo e si chiama `findPath`. Se la strada c'è, `setPath`. Se no, l'avviso del prototipo per ogni `miss` («Nessuna strada fra…», ««X» è la nota da cui parte…», «La strada va da una nota a un'altra nota.»). Gli avvisi passano da `notify` (`ui/notify.ts:208`).
   - Le risposte vecchie non vincono: ogni `askPath` e ogni `findPath` passa da un `Race` (`ui/race.ts:84`). Se nel frattempo è partita un'altra domanda, o il vault è cambiato, il risultato si butta (`.github/scripts/check-races.mjs`).
5. **Le prove.** `path.test.ts` e `data.test.ts` usano `vi.mock` di `../host/query`, come `host/query.test.ts`, con un vault finto di 8–10 note.
   - `walk.test.ts` (senza mock: `readWalk` è puro): un payload a 1, 2 e 3 salti nei tre versi; `fw` e `bw` passano uguali; `total` più grande dei nodi (il taglio del provider); un nodo con `via` sconosciuto si salta, e con lui i suoi figli; spazzatura dà `null`; `depth` e `direction` assenti.
   - `path.test.ts`: la strada più corta su una catena e su un anello; `askPath` restituisce la strada accesa, e `null` quando la persona annulla la scelta; i pari: la strada segue il `via` che la risposta dà (quello del kernel), e il client non riordina niente; `miss` per una nota irraggiungibile, per la stessa nota e per un allegato; `currentPath()` torna `null` dopo un cambio di vault; una risposta che arriva dopo un `clearPath()` non riaccende la strada.
Dal prototipo: `vicini.js` 10–19 (`lgvSalti`, `lgvPassi`), 32–43 (`lgvWalk` e `lgvCount`: la forma di `Walk` resta la loro), 291–316 (`gpNb`, `gpFind`, `gpDist`, `gpSet`, `gpClear`), 401–416 (`pathAsk`).
Casi limite:
- Una strada più lunga di 255 passi non si trova: il kernel si ferma lì (`depth` è un `u8`). È «nessuna strada».
- Gli allegati sono foglie nella visita del kernel: non sono mai in mezzo a una strada, e non sono mai un arrivo.
- Una nota appena rinominata: la strada vecchia resta finché la persona non ne chiede un'altra. Il disegno (T16, T20) salta i percorsi che non trova.
- Un vault di 10 000 note: `findPath` è una domanda sola, non una per passo. La risposta può avere 10 000 righe, ed è accettabile perché parte solo su un gesto.
- `vaultEntries` che fallisce (vault chiuso a metà): l'errore arriva a `askPath`, che lo dice con `notify` e non lascia una strada a metà.
Fatto quando:
- `npx vitest run src/host/query.test.ts src/grafo` passa, con le prove dei punti 1 e 5.
- Nessun file sotto `src/grafo/` chiama `api.queryIndex`: le domande passano tutte da `host/query.ts` (`git grep -n queryIndex -- apps/client/src/grafo` non trova niente).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T5 · La memoria delle etichette

Perché: oggi i nomi del grafo lampeggiano mentre il grafo si muove. Il prototipo li tiene fermi: chi c'è resta, chi entra aspetta di avere il posto, chi esce sfuma. Questa regola sta in un modulo suo, che si prova senza tela.
Tocca:
- `apps/client/src/grafo/labels.ts` (nuovo)
- `apps/client/src/grafo/labels.test.ts` (nuovo)
Non toccare:
- `apps/client/src/graph/render/`: le etichette di oggi restano finché T21 non le toglie.
- Il disegno: lo scrive T8, che legge questo modulo.
Dipende da: nessuno
Cosa fare:
1. Porta `graphLabels` (`PLAN-ui/graph.js` 162–216) e la parte delle etichette di `graphDraw` (le righe 299–321 di `graph.js`: quando ricalcolare, `was`/`on`, le dissolvenze). Stesse costanti, stessi numeri, stesso ordine dei lati (sotto, sopra, destra, sinistra).
2. L'interfaccia, senza tela e senza `G`:
   - `createLabelMemory()` restituisce `{ lab: Map<number, LabelState>, wait: Map<number, number>, … }`, con `LabelState = { a, on, was, side, ps, sb, tier, px, tw, bad }` come nel prototipo.
   - `placeLabels(input, memory, measure)`. `input` porta ciò che `graphLabels` legge da `G`: `n`, le posizioni a schermo `sx` e `sy`, i raggi `rr`, le opacità `a`, le note (`title`, `deg`, `kind`, `id`, `open`), `match`, `cen`, `seed`, l'insieme della strada (`pathSet`, `pathEnds`), `k`, `rest`, `dt`, `busy`, `labelDensity`, `labelSize`, `sfumato`, `W`, `H`. `measure(text, font)` restituisce la larghezza: nel disegno è `measureText` della tela, nelle prove un numero finto.
   - `tickLabels(memory, now, input, measure, reduced): { more: boolean }`. Decide se ricalcolare: ogni 125 ms mentre il grafo si muove, una volta quando si ferma, e quando cambiano lo zoom o la densità. `dt` è limitato a 250 ms. Poi fa avanzare le dissolvenze: 0,12 per entrare, 0,16 per uscire, scatto sotto 0,03; con il moto ridotto il passo è 1. `more` dice se serve un altro fotogramma.
3. `FONT` (`graph.js` 133) resta nel disegno: `labels.ts` riceve la stringa del font già pronta.
4. Le prove (`labels.test.ts`):
   - un nome già acceso resta dov'è mentre il grafo si muove, anche se un altro gli passa sopra per meno di `LAB_MOVE`;
   - coperto per più di `LAB_MOVE` scivola su un lato libero; coperto per più di `LAB_GRACE` esce, se non è forte;
   - un nome nuovo entra in moto solo dopo `LAB_WAIT` (dopo `LAB_WAIT_NEAR` se è vicino al nodo acceso);
   - da fermo un nome prova prima il suo lato;
   - il nome del nodo acceso c'è sempre;
   - al massimo 320 candidati;
   - con `labelDensity` 0 e nessun nodo acceso non c'è nessun nome;
   - le dissolvenze arrivano a 1 e a 0 senza oscillare.
Dal prototipo: `graph.js` 162–216 (`LAB_GRACE`, `LAB_MOVE`, `LAB_WAIT`, `LAB_WAIT_NEAR`, `graphLabels`) e 299–321 (le etichette in `graphDraw`).
Casi limite:
- Più di 3000 nodi: i dischi non occupano la griglia (`n <= 3000` nel prototipo). Resta così.
- Un nodo che sparisce (il grafo si ricostruisce con meno nodi): la sua voce si toglie (`i >= n`).
- `measure` che restituisce 0 (font non ancora caricato): il nome occupa poco posto e il giro dopo si corregge. Nessun errore.
- La griglia a celle da 64 px usa una chiave `cy * 4096 + cx`: le coordinate negative fuori schermo sono già scartate prima (60 px di margine).
Fatto quando:
- `npx vitest run src/grafo/labels.test.ts` passa con le otto prove del punto 4.
- `labels.ts` non importa niente dal DOM né da `apps/client/src/graph/`.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T6 · Gli aspetti dei preset e la configurazione

Perché: ogni preset porta un suo aspetto (`LOOKS`). La configurazione del grafo deve ricordare preset, regolazioni e stile dei nodi. E chi ha già una configurazione non la deve perdere. Le scelte del grafo locale (salti e verso) non stanno qui: le ricorda il provider, nello stato della sua vista (T13).
Tocca:
- `apps/client/src/grafo/looks.ts` (nuovo)
- `apps/client/src/grafo/config.ts` (nuovo)
- `apps/client/src/grafo/config.test.ts` (nuovo)
Non toccare:
- `apps/client/src/graph/config.ts`: la chiave `fub.graph.conf.v2` si legge, ma non si scrive e non si cancella.
- `grafo/sim/`: si importa, non si cambia.
Dipende da: T2
Cosa fare:
1. **`looks.ts`**: porta `gfxDefault`, `LOOKS` e `lookOf` (`graph.js` 16–26). Il tipo `Graphics` ha i campi di `gfxDefault`: `arrows` è `"never" | "hover" | "always"`. Esporta anche `NODE_STYLE_IDS = ["cerchi", "sfumato", "anelli"]` e il tipo `NodeStyleId`.
2. **`config.ts`**, la configurazione v3.
   - La forma: `GraphConf = { v: 3; physics: PhysicsConfig; graphics: Graphics; preset: PresetId | "custom"; base: PresetId; nodeStyle: NodeStyleId }`.
   - La chiave è `fub.graph.conf.v3`, in `localStorage`, perché è una preferenza di questa macchina. Copia il commento di `graph/config.ts` che lo spiega.
   - Il valore di serie è il preset `organico`, con `lookOf("organico")`, e lo stile `cerchi`: è la partenza del prototipo (`graph.js` 32, `vault.js` 165).
   - `KNOB_RANGES`: il `min` e il `max` di ogni manopola di `KNOBS` (`graph-edit.js` 15–40), copiati qui. La plancia (T11) li legge da qui e non li riscrive.
   - `loadConf(storage = localStorage)`. Non si fida di niente: un campo che non è un numero finito torna al valore del preset, un numero fuori dalla sua corsa si stringe dentro, un preset ignoto diventa `organico`, uno stile ignoto diventa `cerchi`. Con `preset: "custom"` la fisica e la grafica si rileggono dai numeri salvati. Con un preset noto si rifanno da `PRESETS[base]()` e `lookOf(base)`, come in `setPreset` (`graph-edit.js` 163).
   - **La migrazione dalla v2.** Se la v3 non c'è e la v2 sì: `base` viene dalla tabella sotto, `physics = PRESETS[base]()`, `graphics = lookOf(base)` con sopra i campi grafici della v2 che hanno lo stesso significato (`pulse`, `trail`, `grid`, `labelDensity`, `wobble`, `nodeSize`, `edgeWidth`, stretti nella loro corsa), e `arrows` da `true`/`false` a `"always"`/`"never"`. `edgeCurvature` e `glow` non passano: la scala della curvatura è un'altra, e il bagliore non c'è più. Se la grafica migrata è diversa da `lookOf(base)`, `preset` è `"custom"`. La fisica della v2 non passa: era tarata sul motore di prima, come già nel passaggio dalla v1 alla v2.

| preset della v2 | `base` della v3 | perché |
|---|---|---|
| `organica` | `organico` | lo stesso |
| `gelatina` | `elastico` | gli stessi numeri |
| `costellazione` | `arioso` | gli stessi numeri, tranne la gravità |
| `alveare` | `compatto` | stretto al centro |
| `nebulosa` | `arioso` | lento e largo |
| `rigido` | `lettura` | fermo, senza rimbalzo |
| `custom` o altro | `organico` | la partenza |

   - `saveConf(conf, storage = localStorage)` passa dagli stessi controlli e scrive. Se `localStorage` lancia (quota, modalità privata), non fa niente: il grafo vive anche senza memoria.
3. **Le prove** (`config.test.ts`):
   - il valore di serie;
   - un giro scrivi e rileggi;
   - spazzatura (JSON rotto, campi `NaN`, stringhe al posto di numeri, preset ignoto);
   - ogni riga della tabella di migrazione;
   - la v2 resta dov'è dopo la migrazione;
   - `localStorage` che lancia sia in lettura sia in scrittura;
   - `"custom"` che conserva i numeri salvati.
Dal prototipo: `graph.js` 16–26 (`gfxDefault`, `LOOKS`, `lookOf`) e 32 (la conf di partenza); `graph-edit.js` 15–40 (le corse di `KNOBS`) e 163–166 (`setPreset`); `vault.js` 165 (`PREF.nodeStyle`).
Casi limite:
- Due finestre di Fub aperte scrivono la stessa chiave: vince l'ultima che salva, come oggi. Non serve di più per una preferenza.
- Una v3 scritta da una versione futura con campi in più: i campi ignoti si ignorano, quelli noti si leggono.
- `temperature` e `swirl` maggiori di zero tengono il grafo sempre vivo (`alive`): sono valori ammessi, e si salvano.
Fatto quando:
- `npx vitest run src/grafo/config.test.ts` passa con le prove del punto 3.
- `npm run typecheck` passa.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T7 · Il punto di lettura del riquadro del grafo

Perché: la palette (T15), la plancia (T14), il grafo (T19) e la riga di stato della finestra (T24) devono sapere quale riquadro del grafo ha il fuoco, in che modo è («Esplora» o «Modifica»), quante note mostra, che cosa dice e da quale nota parte una strada chiesta dalla palette. Serve un registro piccolo, senza dipendenze dal grafo, che tutti leggono.
Tocca:
- `apps/client/src/panels/graph-pane.ts` (nuovo)
- `apps/client/src/panels/graph-pane.test.ts` (nuovo)
Non toccare:
- `apps/client/src/state/layout.ts` e `state/store.ts`: si importano, non si cambiano.
- `apps/client/src/panels/graph.ts`: lo collega T19.
- `apps/client/src/grafo/`: questo modulo non importa niente da lì, né da `panels/graph.ts`.
Dipende da: nessuno
Cosa fare:
1. **I tipi.** `export type GraphMode = "esplora" | "modifica"`, `export const GRAPH_MODES = ["esplora", "modifica"] as const`, `export interface GraphCount { notes: number; links: number }`, `export interface GraphPaneState { mode: GraphMode; count: GraphCount | null; say: string }`.
2. **La registrazione.** `export function registerGraphPane(host: HTMLElement, hooks: GraphPaneHooks): GraphPaneEntry`, con `GraphPaneHooks = { setMode(mode: GraphMode): void; note(): string | null }` e `GraphPaneEntry = { readonly host: HTMLElement; state(): GraphPaneState; update(patch: Partial<GraphPaneState>): void; touch(): void; note(): string | null; dispose(): void }`.
   - `note()` gira la domanda a `hooks.note()`: è la nota da cui parte «Grafo: strada verso…» quando il grafo ha il fuoco (T15). Il grafo risponde col nodo selezionato se è una nota, se no col nodo a fuoco, se no col seme (T19, come `graphNote` del simulatore completo, `graph.js:45`). Dopo `dispose()` rende `null` senza chiamare l'aggancio.
   - Lo stato iniziale è `{ mode: "esplora", count: null, say: "" }`.
   - Una seconda registrazione sullo stesso `host` chiude prima la vecchia (come `dispose`). Così un rimontaggio non lascia mai due voci.
   - `update` confronta campo per campo (`count` per valore, `notes` e `links`). Avvisa solo se qualcosa cambia davvero.
   - `touch()` segna la voce come l'ultima toccata, con un contatore che cresce. Anche la registrazione conta come tocco. La chiama `panels/graph.ts` su `pointerdown` e `focusin` (T19).
   - `dispose()` toglie la voce e avvisa. Una seconda chiamata non fa niente.
3. **Le letture.**
   - `graphPanes(): readonly GraphPaneEntry[]`, nell'ordine di registrazione.
   - `focusedGraphPane(focus = layout.focus): GraphPaneEntry | null`. L'ordine: la voce il cui `host.closest("[data-pane]")?.dataset.pane === focus`; se no, l'ultima toccata; se no, l'unica; se no, `null`. `layout` è l'esportazione viva di `state/layout.ts` (riga 182): leggila dentro la funzione, mai copiata in una costante. Il riquadro scrive `data-pane` in `panels/document.ts:486`. Lo stesso `closest` lo usa `shells/scrittoio/sheets/panes.ts:77`.
   - `graphPaneOf(paneId: string): GraphPaneEntry | null`: la voce dentro `[data-pane="<paneId>"]`.
4. **Il cambio di modo.** `setGraphMode(mode: GraphMode, entry = focusedGraphPane()): boolean`. Senza voce, o col modo già quello, rende `false`. Altrimenti chiama `hooks.setMode(mode)` e rende `true`. Lo stato non lo cambia qui: lo cambia il grafo, che risponde con `update({ mode })`. Così il modo ha un padrone solo.
5. **L'avviso.** `onGraphPaneChange(fn: () => void): Teardown` (`Teardown` da `ui/lifetime.ts:33`).
   - Avvisa dopo una registrazione, un `update` che cambia qualcosa, un `dispose`, e quando cambia la voce che `focusedGraphPane()` restituisce.
   - Per l'ultimo caso si iscrive a `on("layout", …)` (`state/store.ts:106`) quando arriva il primo ascoltatore, e chiude l'iscrizione quando se ne va l'ultimo. Al segnale confronta la voce a fuoco di prima con quella di adesso, e avvisa solo se è cambiata.
   - Gli avvisi non rientrano: se un ascoltatore chiama `update` mentre l'avviso gira, si segna «ancora un giro» e il giro parte dopo (CLAUDE.md, «events are queued facts, never reentrant»).
   - Un ascoltatore che lancia non ferma gli altri: l'errore va in `console.error`, come `emit` di `state/store.ts`.
   - Il disposer si può chiamare più volte.
6. **Le prove** (`graph-pane.test.ts`, con `happy-dom`):
   - due riquadri con `data-pane="a"` e `data-pane="b"`: `focusedGraphPane("b")` dà la voce di `b`; con un fuoco su un riquadro senza grafo vince l'ultima toccata; con una voce sola vince lei; senza voci `null`;
   - `update` con gli stessi valori non avvisa; con un `count` diverso avvisa una volta;
   - `setGraphMode` chiama `setMode` e non cambia lo stato da solo; rende `false` senza voci e col modo uguale;
   - `note()` rende quello che dà l'aggancio, e `null` dopo `dispose()`;
   - un ascoltatore che chiama `update` dentro l'avviso: un secondo giro, mai una chiamata annidata;
   - un ascoltatore che lancia: gli altri ricevono l'avviso;
   - la seconda registrazione sullo stesso `host` lascia una voce sola;
   - dopo l'ultimo disposer, `on("layout")` non ha più l'iscrizione del modulo (si prova con un `emit("layout")` che non avvisa più nessuno).
Dal prototipo: nessun pezzo grafico. Il modo e la frase vengono da `graph.js` (`G.mode`, `graphSay` 421, `graphCount` 419) e `graph-edit.js` (`graphMode` 167–175).
Casi limite:
- Un `host` staccato dal documento: `closest` dà `null`. La voce resta nell'elenco, vale come ultima toccata o come unica, ma non vince mai per fuoco.
- Due grafi nello stesso riquadro non ci sono (un riquadro mostra una scheda per volta). Se capitasse, vince il primo registrato.
- `layout` viene sostituito per intero dal ripristino del workspace (`state/layout.ts`, sotto la riga 182): per questo si legge vivo.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-pane.test.ts` passa con tutti i casi del punto 6.
- `git grep -n "from \"../grafo\|from \"./graph\"" -- apps/client/src/panels/graph-pane.ts` non trova niente.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T8 · Il disegno del grafo, portato

Perché: il disegno del prototipo (dischi, legami da bordo a bordo, punte a pennino, stampini, tre stili dei nodi, campioni piccoli) è ciò che l'utente ha approvato. Si porta così com'è, in moduli piccoli che si provano senza il resto del grafo.
Tocca:
- `apps/client/src/grafo/paint/types.ts` (nuovo)
- `apps/client/src/grafo/paint/styles.ts` (nuovo)
- `apps/client/src/grafo/paint/styles.test.ts` (nuovo)
- `apps/client/src/grafo/paint/edges.ts` (nuovo)
- `apps/client/src/grafo/paint/edges.test.ts` (nuovo)
- `apps/client/src/grafo/paint/sprites.ts` (nuovo)
- `apps/client/src/grafo/paint/scene.ts` (nuovo)
- `apps/client/src/grafo/paint/scene.test.ts` (nuovo)
- `apps/client/src/grafo/paint/draw.ts` (nuovo)
- `apps/client/src/grafo/paint/draw.test.ts` (nuovo)
- `apps/client/src/grafo/tools-spec.ts` (nuovo)
Non toccare:
- `apps/client/src/graph/`: il grafo di oggi resta fino a T21. `GROUP_TOKENS` di `graph/render/atlas.ts` si copia, non si importa.
- `grafo/sim/`, `grafo/labels.ts`, `grafo/looks.ts`, `grafo/config.ts`: si importano, non si cambiano.
- I fogli del tema: questo task non scrive CSS.
Dipende da: T2, T5, T6
Cosa fare:
1. **`types.ts`**: i tipi che il disegno legge.
   - `NodeKind = "note" | "tag" | "file" | "ghost"`.
   - `NodeMeta = { id: string; t: string; kind: NodeKind; g: number; deg: number; fake?: boolean }`. `t` è il titolo, `g` il gruppo (−1 per nessuno).
   - `ThemeColors = { text; muted; line; edge; soft; accent; wash; sheet; chip; node: string; g: readonly string[]; dark: boolean; font: string }`, tutte stringhe tranne `dark`.
   - `Ripple = { x: number; y: number; age: number; r: number }`, con i campi che `graphFrame` scrive (`graph.js` 353–388).
   - `PathIx = { ix: readonly (number | undefined)[]; set: ReadonlySet<number>; end: ReadonlySet<number>; edges: readonly (readonly number[])[]; ok: boolean }`, la forma di `gpIx` (`vicini.js` 321–329).
   - `PathLayer`: l'aggancio della strada, che riempie T20. `ix(): PathIx | null`; `bounds(ix: PathIx): [number, number, number, number]`; `frame: boolean`; `draw(c, C, ew, hs, batch, sway, gfx, now, rm): boolean` con gli argomenti di `gpDraw` (`vicini.js` 349); `rings(c, st): void` come `gpRings` (371).
   - `DrawScene`: il pezzo di `G` (`graph.js` 28–34) che il disegno legge, con gli stessi nomi: `W`, `H`, `dpr`, `cam`, `C`, `conf` (`GraphConf` di T6: `graphics`, `physics`, `nodeStyle`), `w` (`World` di T2), `meta`, `sx`, `sy`, `rr`, `a`, `ws`, `wa`, `wv`, `sprites`, `hl`, `near`, `adjO`, `adjE`, `hover`, `focus`, `sel`, `lit`, `hot`, `paused`, `panned`, `to`, `ripples`, `toolAt`, `tool`, `mode`, `seed` (l'indice della nota «in cui sei», o −1), `open` (`ReadonlySet<number>`: le note aperte), `q`, `only`, `try` (lo stile in prova, o `null`), `labels` (la memoria di T5), `reduced: boolean`.
2. **`styles.ts`**: porta `graph-styles.js` intero (63 righe): `TAU`, `diamond`, `kindPath`, `rgba`, `mixCol`, `dashed`, `NODE_STYLES`, `nodeStyleOf(id: NodeStyleId)` (al posto di `nodeStyle()`, che leggeva `PREF`), `MINI_S`, `MINI`, `paintMini(cv, key, C)`. L'elenco degli stili viene da `NODE_STYLE_IDS` di T6, non da `Object.keys`.
   - I nomi e le righe degli stili si leggono dal catalogo: `t("grafo.style.<id>.name")` e `t("grafo.style.<id>.line")` (T1).
   - **`themeColors(el = document.documentElement): ThemeColors`**, da `graph-styles.js` 49–52, con le riserve scritte. Un token vuoto prende la riserva:

| Campo | Token | Riserva |
|---|---|---|
| `chip` | `--chip` | `--bg-elev` |
| `g[N-1]` | `--gN` (1…8) | `GROUP_TOKENS[N-1]`, poi `--accent` |
| `font` | `--font-ui` | `system-ui, sans-serif` |
| gli altri | `--text`, `--muted`, `--border-strong`, `--border`, `--accent`, `--accent-wash`, `--sheet`, `--graph-node` | nessuna: ci sono già in tutti i temi |

   - `GROUP_TOKENS` si copia qui da `graph/render/atlas.ts:102`, con il suo commento. Motivo della riserva in due passi: `--g1`…`--g8` sono ruoli facoltativi della ricetta (dopo T1 di piano/cornice-finestra). Un tema che non li ha tiene colori di gruppo diversi fra loro, come oggi, invece di otto gruppi tutti del colore d'accento. L'ultima riserva resta `--accent`, come chiede la finestra.
   - `font` sostituisce `FONT` (`graph.js` 133): il prototipo scrive «Hanken Grotesk» a mano, l'app legge il carattere del tema.
   - `colorKey(C)`: una stringa con tutti i campi, per sapere se il tema è cambiato davvero (la usa T10).
3. **`edges.ts`**: `EG`, `edgeGeom(scene, e, bendK, sway, pad)`, `HEAD_L`, `HEAD_W`, `HEAD_N`, `arrowHead` (`graph.js` 142–154). Al posto di `G` riceve la scena come primo argomento. Le operazioni restano quelle, nello stesso ordine.
4. **`sprites.ts`**: `sprite(scene, key, st, col, r, m, S_)` (`graph.js` 135–138), con la cache in `scene.sprites`. Il canvas nasce con `document.createElement("canvas")`. Se `getContext("2d")` dà `null` (`happy-dom`), rende `null` e il disegno salta quel nodo senza lanciare.
5. **`scene.ts`**: gli aiuti di `graph.js` che leggono la scena, con la scena come primo argomento: `zf` (97), `drawR` (98), `nodeColor` (116), `centre` (118), `hlSync` (121), `otherEnd` (122), `nearSync` (124), `matchSet` (126–131), più `baseR` (49). `matchSet` chiede la strada a `PathLayer.ix()` invece di `gpIx()`. Li usano anche i gesti (T17).
6. **`draw.ts`**: `drawGraph(scene: DrawScene, main: CanvasRenderingContext2D, grid: CanvasRenderingContext2D, now: number, path: PathLayer | null, measure: (text: string, font: string) => number): boolean`. Porta `graphDraw` (`graph.js` 217–332) riga per riga e rende `more` come il prototipo.
   - `LAB_GRACE`, `LAB_MOVE`, `LAB_WAIT` e `LAB_WAIT_NEAR` stanno già in `grafo/labels.ts` (T5): si importano. Le etichette passano da `tickLabels` e `placeLabels` di T5, con `measure` per la larghezza del testo.
   - Le chiamate `gpDraw` (263) e `gpRings` (298) diventano `path?.draw(…)` e `path?.rings(…)`.
   - Il canvas `main` riceve `setTransform(dpr, …)` come nel prototipo. `graphDraw` cercava i due canvas con `$`: qui arrivano già come contesti.
7. **`tools-spec.ts`**: i dati degli strumenti, senza DOM. `TOOL_IDS = ["hand", "magnet", "blow", "stir", "heat", "ice", "wave"] as const` (l'ordine di `TOOLS`, `graph.js` 477), `ToolId`, `TOOL_R = 150`, `TOOL_K = { magnet: 5200, blow: 9000, stir: 7000, heat: 3200, ice: 1 }`, `TOOL_TONE` (`heat` → `"hot"`, `ice` → `"cold"`, gli altri `""`), `TOOL_ICON` (`hand` → `grafo-hand`, `magnet` → `grafo-magnet`, `blow` → `grafo-wave`, `stir` → `grafo-stir`, `heat` → `grafo-heat`, `ice` → `grafo-snow`, `wave` → `grafo-shake`). I nomi e i suggerimenti sono nel catalogo (`grafo.tool.<id>.*`, T1).
8. **Le prove.** In `happy-dom` `getContext` dà `null`: le prove del disegno usano un contesto finto che registra le chiamate (un oggetto con i metodi di `CanvasRenderingContext2D` usati da `draw.ts`, passato con `as unknown as CanvasRenderingContext2D`).
   - `styles.test.ts`: `themeColors` con `--gN` presenti, con solo `--syn-*`, con nessuno dei due (otto volte `--accent`), con `--chip` mancante (vale `--bg-elev`); `colorKey` cambia se cambia un colore e resta uguale se non cambia niente; `kindPath` disegna un rombo per `tag` e un rettangolo arrotondato per `file`.
   - `edges.test.ts`: `edgeGeom` rende 0 per due dischi che si toccano; la curva piega sempre a sinistra di chi va (stessa coppia nei due versi: punti di controllo opposti); la punta finisce a `pad` dal disco d'arrivo.
   - `scene.test.ts`: `centre` sceglie hover, poi fuoco, poi scelta; `hlSync` aggiunge il centro nuovo e manda a 0 il vecchio; `nearSync` accende i vicini col valore del centro; `matchSet` con filtro, con gruppo isolato, con strada.
   - `draw.test.ts`: con una scena di 5 nodi e 4 archi il disegno chiama `arc` o `drawImage` per ogni nodo visibile e rende `false` a grafo fermo; con `hot` vero e scie accese usa `destination-out`; con `path` finto chiama `path.draw` e `path.rings`; con più di 4000 nodi e `cam.k < 0.5` disegna punti (`dots`).
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| stili dei nodi, campioni, colori del tema | `graph-styles.js` 1–63 | `grafo/paint/styles.ts` |
| stampini | `graph.js` 133–138 | `grafo/paint/sprites.ts` |
| curve e punte | `graph.js` 142–154 | `grafo/paint/edges.ts` |
| aiuti della scena | `graph.js` 49, 97–98, 116–131 | `grafo/paint/scene.ts` |
| il disegno | `graph.js` 217–332 | `grafo/paint/draw.ts` |
| strumenti | `graph.js` 476–478 | `grafo/tools-spec.ts` |

Casi limite:
- Un colore del tema in una forma che `rgba` non sa leggere (per esempio `color-mix(…)` non risolto): `rgba` lo passa da un `<canvas>` di prova come nel prototipo. Se il canvas non c'è, rende il colore così com'è con l'opacità ignorata, senza lanciare.
- Un `meta[i].g` oltre 7: il colore è `C.g[g % 8]`, come `nodeColor` del prototipo. I gruppi oltre l'ottavo arrivano già con `g = −1` da T10.
- `W` o `H` a 0 (riquadro chiuso): `drawGraph` rende `false` subito.
- Il moto ridotto (`scene.reduced`): niente scie, niente ondulazione, come `rm` nel prototipo.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/grafo/paint` passa con tutti i casi del punto 8.
- Ogni file di `grafo/paint/` resta sotto le 600 righe.
- Confronto col prototipo: ogni costante numerica di `graph.js` 133–154 e 217–332 e di `graph-styles.js` compare uguale nel modulo che la porta (lo controlla chi rivede, riga per riga, sulla tabella sopra).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T9 · La disposizione del grafo locale

Perché: il grafo locale mette le note ad anelli attorno alla nota in cui sei, un anello per salto. Il calcolo è puro e va provato da solo, prima del pannello (T16).
Tocca:
- `apps/client/src/grafo/vicini/layout.ts` (nuovo)
- `apps/client/src/grafo/vicini/layout.test.ts` (nuovo)
Non toccare:
- `apps/client/src/grafo/vicini/walk.ts`: si importa il tipo `Walk`, non si cambia.
- Il DOM: questo modulo non ne tocca.
Dipende da: T4
Cosa fare:
1. **`lgvLayout`** si porta da `PLAN-ui/vicini.js` 46–64 come `export function layoutRings(walk: Walk, W: number, H: number, title: (id: string) => string): RingLayout`, con `RingLayout = { pos: Map<string, [number, number]>; D: number; radii: [number, number][]; cx: number; cy: number }`. Il seme è `walk.seed`.
   - Gli anelli seguono la distanza (`walk.d`). `D` è la distanza più grande. Il centro è `(W/2, H/2)` e il seme sta lì, all'angolo `−π/2`.
   - `Rx = max(40, W/2 − 34)`, `Ry = max(40, min(H/2 − 30, Rx·1.45))`.
   - I semiassi dell'anello `k` sono `[Rx·f, Ry·f]`, con `f = 0.74` se `D = 1`, altrimenti `f = 0.3 + 0.7·k/D`. Finiscono in `radii`, un paio per anello.
   - L'anello 1 è in ordine di titolo (`title(a).localeCompare(title(b), "it")`) e parte da `−π/2`. Un anello `k > 1` si ordina per l'angolo del genitore (`walk.via`), girato di `+π/2` e riportato fra 0 e 2π, poi per titolo. Lo scarto di partenza è `atan2(Σ sin t, Σ cos t)` con `t = angolo del genitore − j/n·2π`, come nel prototipo.
   - Il nodo `j` di un anello di `n` sta all'angolo `scarto + j/n·2π`, nel punto `(cx + cos·rx, cy + sin·ry)`.
   - Le operazioni restano quelle di `vicini.js`, nello stesso ordine.
2. **Le prove** (`layout.test.ts`):
   - con un seme e tre vicini a un salto: tre punti sull'ellisse `[0.74·Rx, 0.74·Ry]`, il primo in alto, nell'ordine dei titoli;
   - con due salti: i figli stanno vicini all'angolo del genitore;
   - due figli dello stesso genitore che stanno a cavallo dell'angolo 0 (per esempio 350° e 10°): la media circolare li tiene vicini, non li manda a 180°;
   - un riquadro stretto (`W = 60`): i raggi non scendono sotto 40;
   - un `walk` col seme solo: `pos` ha il seme al centro, `D = 0`, `radii` vuoto.
Dal prototipo: `vicini.js` 46–64 (`lgvLayout`).
Casi limite:
- Titoli uguali: a parità di titolo si confronta l'id, così l'ordine non cambia da una volta all'altra. Differenza dal prototipo, che lì si ferma al titolo: nel vault di prova i titoli non si ripetono, in un vault vero sì.
- Un nodo il cui genitore non ha posto (non dovrebbe capitare: `walk` tiene sempre il genitore, T4): va in coda all'anello, senza lanciare.
- `W` o `H` a 0: i raggi valgono 40, il pannello è nascosto comunque.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/grafo/vicini/layout.test.ts` passa con i cinque casi del punto 2.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T10 · Il grafo che si muove: dati, mondo, camera e fotogrammi

Perché: è il cuore del grafo nuovo. Dai dati della vista `graph` nasce il mondo del motore (T2), la camera lo inquadra, e a ogni fotogramma la fisica avanza e il disegno (T8) ridisegna. Un fotogramma solo quando qualcosa cambia: a grafo fermo il processore riposa.
Tocca:
- `apps/client/src/grafo/payload.ts` (nuovo)
- `apps/client/src/grafo/payload.test.ts` (nuovo)
- `apps/client/src/grafo/build.ts` (nuovo)
- `apps/client/src/grafo/build.test.ts` (nuovo)
- `apps/client/src/grafo/camera.ts` (nuovo)
- `apps/client/src/grafo/camera.test.ts` (nuovo)
- `apps/client/src/grafo/state.ts` (nuovo)
- `apps/client/src/grafo/frame.ts` (nuovo)
- `apps/client/src/grafo/frame.test.ts` (nuovo)
- `apps/client/src/grafo/chart.ts` (nuovo)
- `apps/client/src/grafo/chart.test.ts` (nuovo)
- `apps/client/src/grafo/lazy.ts` (nuovo)
- `apps/client/src/grafo/warmup.ts` (nuovo)
- `apps/client/src/grafo/warmup.test.ts` (nuovo)
Non toccare:
- `apps/client/src/graph/` e `apps/client/src/panels/graph.ts`: il grafo di oggi resta acceso fino a T19. `readData` di `panels/graph.ts` si copia, non si sposta: lo toglie T19.
- `grafo/sim/`, `grafo/paint/`, `grafo/labels.ts`, `grafo/looks.ts`, `grafo/config.ts`, `grafo/data.ts`, `panels/graph-pane.ts`: si importano, non si cambiano.
- `structure/foundation.css`: le classi `graph-warmup` e `graph-warmup-stage` (righe 103–120) restano quelle.
- `bench/graph-scale.mjs`: lo riallinea T19.
Dipende da: T2, T4, T6, T7, T8
Cosa fare:
1. **`payload.ts`.** `export interface GraphPayload` copia i campi di `interface GraphData` (`panels/graph.ts` 90–109) e aggiunge `assets: ReadonlySet<string>`. `export function readGraphPayload(payload: unknown): GraphPayload` copia `readData` (`panels/graph.ts` 153–211), con le costanti `QUERY`, `QUERY_INVALID` e `GROUP_QUERIES` (78–80). `assets` si legge come `tags` e `missing`: se manca, è vuoto. Il provider lo manda da T13.
   - Prove (`payload.test.ts`): un payload intero; un payload vecchio con solo `nodes` e `edges` (tutto il resto ai valori di serie); spazzatura (`null`, un numero, `nodes` non lista, archi senza `from`): un grafo vuoto, mai un lancio; `assets` assente e presente.
2. **`build.ts`.** `export function buildGraph(payload: GraphPayload, input: BuildInput): Built`, da `graphBuild` (`graph.js` 52–93) **senza** la portata locale né i filtri: li fa già il provider (`graph.rs`).
   - `BuildInput = { conf: GraphConf; load: number; shuffle: number; pos: Map<string, [number, number]>; pins: ReadonlySet<string> }`.
   - `Built = { w: World; meta: NodeMeta[]; idx: Map<string, number>; adjO: Int32Array; adjE: Int32Array; a: Float32Array; groups: readonly string[] }`.
   - Il tipo di ogni nodo: `tag` se sta in `payload.tags`; `ghost` se sta in `payload.missing`; `file` se sta in `payload.assets`; altrimenti `note`.
   - Il titolo: per un tag l'id intero (`#nome`); per gli altri `docTitle(id)` (`state/document-controller-draw.ts:418`).
   - Gli archi verso un tag o un allegato sono morbidi (`soft = 1`), come nel prototipo (`graph.js` 59–60). Gli archi chiusi su sé stessi e quelli verso nodi che non ci sono si tolgono.
   - **I gruppi** seguono la regola dell'app di oggi (`graph/chart.ts` 821–840): si contano le note per gruppo (`payload.groups[id]`), si ordinano per numero decrescente e poi per nome (`localeCompare`). I primi otto prendono `g = 0…7`, gli altri `g = −1` (colore `C.node`). `groups` rende i nomi dei primi otto, nell'ordine: la legenda (T18) li mostra. Differenza dal prototipo, che dà un colore a ogni cartella con `g % 8`: con più di otto cartelle due gruppi avrebbero lo stesso colore, e la legenda mentirebbe.
   - **La prova di carico** (`load > 0`) aggiunge note finte come il prototipo (`graph.js` 62–69): `rnd(4242)`, `hubs = max(2, round(load/16))`, id `x<i>`, `fake: true`. Le cartelle finte sono i gruppi veri del payload, nell'ordine dei gruppi; se non ce ne sono, una sola, `""`.
   - `seedOf`, `rnd` e `baseR` (`graph.js` 40, 41, 49): `seedOf` e `rnd` in `build.ts`, `baseR` da `grafo/paint/scene.ts` (T8).
   - Le posizioni ricordate (`pos`) e i nodi fermati (`pins`) tornano al loro posto. Chi è nuovo nasce con `worldSeed` e `rnd(seedOf("fub" + shuffle))`, come alle righe 82–84.
   - Prove (`build.test.ts`): i quattro tipi; gli archi morbidi; il cappio tolto; un arco verso un nodo che non c'è tolto; l'ordine dei gruppi (conta, poi nome) e il nono gruppo a −1; la prova di carico uguale a sé stessa con lo stesso `load` (stessi archi); `pos` e `pins` rispettati; `a[i] = 1` per chi aveva un posto.
3. **`camera.ts`**: `graphBounds`, `fitOf`, `toWorld` (`graph.js` 99–108) e lo scalare della camera quando cambia la larghezza (`graphResize`, 410–418: `cam.k` segue il rapporto delle larghezze, stretto fra 0.02 e 3; `dpr` al massimo 2). Le funzioni sono pure: ricevono `{ w, W, H, conf, path }` e rendono numeri. `graphBounds` chiede la strada a `PathLayer` (`ix()`, `frame`, `bounds()`), come alle righe 101.
   - Prove (`camera.test.ts`): `fitOf` di un riquadro noto; un preset vivo con più di 8 nodi inquadra media ± 2,4 scarti (un nodo lontano non sposta la vista); il primo `resize` inquadra, i successivi scalano.
4. **`state.ts`**: `GraphState`, la forma di `G` (`graph.js` 28–34) per un'istanza. Estende `DrawScene` (T8) con i campi che il disegno non legge: `raf`, `last`, `acc`, `follow`, `down`, `slow`, `pos`, `pins`, `idx`, `ready`, `shuffle`, `asleep`, `speed`, `load`, `ms`, `fps`, `ema`, `phase`, `pulse` (`Float32Array(96)`), `pulseAt`, `jump`, `litTo`, `depth`, `group`. `createGraphState(conf: GraphConf): GraphState` dà i valori di partenza del prototipo. Il campo `pane` e `scope` del prototipo non servono (il riquadro lo sa T7, la portata il provider).
5. **`frame.ts`**: il passo di un fotogramma, senza DOM, con lo stato e l'ora come argomenti.
   - `stepFrame(s: GraphState, now: number, budget: { max: number }): FrameResult`, da `graphFrame` (`graph.js` 353–388), con tutti i numeri: `dt` stretto a 0,05; `fps` media 0,08; al massimo 3 passi (1 sopra i 3000 nodi), `acc` azzerato al massimo; `ms` media 0,12; risparmio su quando `ms·min(max, max(1, speed)) > 7,5` per 20 fotogrammi (`ms·0,7`), giù quando `ms < 2,2` per 90; increspature al massimo 4, solo fino a 2000 nodi, raggio `min(110, hit·0,07)`, età `dt/0,75`; polso `log1p(√(2E))/log1p(900)`; ondulazione fino a 700 nodi; inseguimento 0,03 se vivo, 0,06 se no; `to` 0,2; accensione su 0,22, giù 0,13, a zero sotto 0,012; `lit` 0,28; `a` + 0,09.
   - `FrameResult = { draw: boolean; again: boolean; phaseChanged: boolean }`. `again` falso vuol dire: niente fotogramma dopo, il grafo dorme.
   - `measurePhase(s, dt)`, da `phaseMeasure` (338–351): temperatura > 0, 6 ≤ n ≤ 4000, solo in «Modifica»; `beta = dt/1,2`; `d` levigata con `dt/0,8`; dopo 1,6 s le soglie: solido 0,18 / 0,15, liquido 0,5 / 0,6.
   - `kick(s, t)` e `jump(s, now, budget)`, da `graphKick` (403–409) e `graphJump` (392–402): moto ridotto; 90 / 420 passi; 12 / 45 ms; la continuazione a 24 ms; dopo, l'inquadratura.
   - Prove (`frame.test.ts`, con un orologio finto): a grafo fermo `again` è falso; dopo `kick` torna vero; 20 fotogrammi lenti accendono il risparmio, 90 veloci lo spengono; con 3500 nodi un passo solo per fotogramma; le increspature non superano 4; la fase passa a «solido» con un preset fermo dopo 1,6 s e non prima; con moto ridotto `jump` salta all'arrivo.
6. **`chart.ts`**: un grafo per istanza, niente stato di modulo.
   - `export function createGrafoChart(options: GrafoChartOptions): GrafoChart`.
   - `GrafoChartOptions = { conf: GraphConf; events: GrafoChartEvents; clock?: () => number; schedule?: (run: FrameRequestCallback) => number; cancel?: (id: number) => void; pacer?: FramePacer; path?: PathLayer }`. Senza `pacer` lo crea con `createFramePacer()` (`theme/frame-rate.ts:123`): ogni fotogramma passa da `pacer.admit(t)`.
   - `GrafoChartEvents = { say(text: string): void; count(c: GraphCount): void; groups(names: readonly string[]): void; phase(p: "" | "solido" | "liquido" | "gas"): void; meter(m: ChartMeter): void; select(id: string | null): void; pins(n: number): void; pick(node: NodeMeta, beside: boolean): void; focus(id: string | null): void }`. Prendono il posto di `benchSync`, `benchMeter`, `benchPhase`, `graphSay`, `setWords` e `renderStack` del prototipo. `ChartMeter = { nodes; links; ms; fps; eco; asleep; paused; alive: boolean }` con i valori di `benchMeter` (`graph-edit.js` 122–129); `meter` parte al massimo ogni 250 ms.
   - `GrafoChart`:

| Metodo | Che cosa fa | Dal prototipo |
|---|---|---|
| `mount(stage: HTMLElement)` | mette `canvas.graph-bg` e `canvas.graph-main` in `stage` (nomi della sezione «Differenze», cercati dal banco di scala e da `bench/webview/run.mjs`), accende `ResizeObserver`, l'osservatore del tema e il moto ridotto. Una seconda chiamata non fa niente | `graphMount` 442–453 |
| `unmount()` | ferma il fotogramma, toglie i canvas e ogni ascoltatore. Una seconda chiamata non fa niente | `graphClose` 458 |
| `setData(payload: GraphPayload)` | ricostruisce il mondo con `buildGraph`, tenendo posizioni e nodi fermati; manda `count` e `groups` | `graphRebuild` 427–433 |
| `setSeed(id: string \| null)`, `setOpen(ids: ReadonlySet<string>)` | la nota in cui sei e le note aperte | `graphSeed` 460, `isOpen` 47 |
| `setConf(conf: GraphConf)`, `tryStyle(id: NodeStyleId \| null)` | cambia preset, regolazioni e stile; `tryStyle` è l'anteprima al passaggio | `setPreset` (`graph-edit.js` 163–166), `G.try` |
| `setMode(mode: GraphMode)` | lasciando «Modifica»: nessun nodo scelto, strumento `hand`, pausa tolta | `graphMode` 167–175, la parte del mondo |
| `setTool(id: ToolId)`, `setPaused(on)`, `step()`, `setSpeed(v)`, `setLoad(n)` | i comandi della plancia | `graph-edit.js` 176–209 |
| `warm()`, `reheat()`, `shuffle()`, `kick(t?: number)`, `unpinAll(): string[]`, `pin(id: string, on?: boolean)`, `select(id: string \| null)`, `pick(id: string, beside: boolean)` | `unpinAll` rende gli id liberati, per l'«Annulla»; `kick` dà energia e schedula il fotogramma; `pick` dà il sussulto alla nota e chiama `events.pick(node, beside)` | `graphKick` 403–409, `graphShuffle` 462, `graphPick` 463–469, `graphPin` 470–473, `graphSelect` 474 |
| `zoomBy(f)`, `fitAll(animate?)`, `resize()`, `refreshSay()`, `focusNode(id)`, `focusedNode()`, `setFilter(q)`, `isolateGroup(g \| null)`, `setPath(layer: PathLayer \| null)`, `setA11yLabel(text)` | vista, ridimensionamento, frase di stato, fuoco, filtro, gruppo isolato, aggancio facoltativo della strada (T20) | `graphFit` 109–115, `graphResize` 410–418, `graphSay` 420–421, `graphFocus` 461 |
| `nodeCount()`, `snapshot()`, `pulse(): { data: Float32Array; at: number }`, `state(): GraphState` | letture; `state()` serve ai gesti (T17) e alla plancia (T14) | |

   - **Il tema.** Copia l'osservatore di `graph/render/painter.ts` 730–738 (`MutationObserver` su `data-theme` di `documentElement`) e aggiungi l'ascolto di `matchMedia("(prefers-color-scheme: dark)")` (`graph.js` 37–38). A ogni avviso rilegge `themeColors()` e svuota gli stampini solo se `colorKey` è cambiata.
   - **Il moto ridotto** viene da `reducedMotion()` e `onReducedMotionChange` (`theme/reduced-motion.ts` 76 e 81).
   - **La memoria delle posizioni** resta in RAM per tutta la vita della finestra, come `rememberedLayout` di oggi (`panels/graph.ts`): `chart.snapshot()` rende le posizioni, e `createGrafoChart` accetta `options.layout` per ripartire da lì.
   - **La frase** (`graphSay`, `nodeSays`, `graph.js` 420–421) e **il conto** (`graphCount`, 419) si costruiscono qui, con le chiavi `grafo.say.*` e `grafo.count.*` (T1), e partono con `events.say` e `events.count`.
   - Prove (`chart.test.ts`, con `clock`, `schedule` e `cancel` finti): `mount` e `unmount` due volte; dopo `unmount` nessun fotogramma in coda, `MutationObserver` e `ResizeObserver` staccati, `matchMedia` senza ascoltatore; un `setData` con le stesse note tiene le posizioni; `unpinAll` rende gli id e `pins` vale 0; un cambio di `data-theme` con gli stessi colori non svuota gli stampini, con colori diversi sì; `setMode("esplora")` toglie scelta, strumento e pausa; `meter` non parte più spesso di ogni 250 ms.
7. **`lazy.ts`**: rende pubblici `createGrafoChart`, `noteGraphOpened` e `warmGraph`. È il modulo che `panels/graph.ts` caricherà con `import()` (T19), come oggi `graph/lazy.ts`.
8. **`warmup.ts`**: copia il contratto di `graph/warmup.ts` (101 righe): `warmupData` (16 nodi), `WARMUP_FRAMES = 3`, `warmupHost` (`.graph-warmup`, `inert`, `aria-hidden`), `noteGraphOpened`, `warmGraph(next, { frame? })`. Il grafo di prova è `createGrafoChart`, montato in un figlio `.graph-warmup-stage` per tre fotogrammi, poi smontato e tolto. Le prove (`warmup.test.ts`) copiano quelle di `graph/warmup.test.ts` sul modulo nuovo.
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| dai dati al mondo | `graph.js` 39–93 | `grafo/build.ts` |
| camera | `graph.js` 99–115, 410–418 | `grafo/camera.ts` |
| stato | `graph.js` 28–34 | `grafo/state.ts` |
| fotogramma, fase, spinta, salto | `graph.js` 338–409 | `grafo/frame.ts` |
| montaggio, tema, conto, frase, ricostruzione, comandi | `graph.js` 36–38, 419–433, 442–474 | `grafo/chart.ts` |

Casi limite:
- Un payload vuoto: nessun nodo, `count` vale `{ notes: 0, links: 0 }`, nessun fotogramma in coda.
- Il riquadro largo 0 (nascosto): `ResizeObserver` dà 0, il fotogramma non disegna e non si rimette in coda finché la larghezza non torna.
- Un `setData` che arriva mentre un fotogramma è in coda: il fotogramma vecchio legge lo stato nuovo, mai un mondo a metà (il mondo si sostituisce intero, alla fine di `setData`).
- 10 000 nodi: un passo per fotogramma, niente increspature né ondulazione, come nel prototipo. La misura vera la fa T19.
- Un tetto dei fotogrammi scelto nelle impostazioni (`appearance.frame-rate`): lo rispetta `pacer.admit`.
- `localStorage` non si tocca qui: la configurazione la salva chi chiama (T14 e T19), con `saveConf` di T6.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/grafo` passa, con tutte le prove dei punti 1–8.
- `git grep -n "from \"../graph/\|from \"../panels/" -- apps/client/src/grafo | grep -v "panels/graph-pane"` non trova niente: il grafo nuovo non dipende da quello vecchio né dai pannelli. L'unico pannello che può importare è `panels/graph-pane.ts` (T7), per i tipi `GraphCount` e `GraphMode`: è un registro senza dipendenze, fatto apposta per essere letto da tutti.
- Ogni file nuovo resta sotto le 900 righe.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T11 · La plancia «Modifica»

Perché: la plancia è il pannello di «Modifica»: preset vivi, due manopole grandi, regolazioni avanzate a sezioni, strumenti, tempo, misure. Nasce contro un'interfaccia (`BenchHost`), così si prova senza il grafo vero, e T14 la collega.
Tocca:
- `apps/client/src/panels/graph-bench.ts` (nuovo)
- `apps/client/src/panels/graph-bench-knob.ts` (nuovo)
- `apps/client/src/panels/graph-bench.test.ts` (nuovo)
- `apps/client/src/theme/scrittoio/skin/graph-bench.css` (nuovo)
- `apps/client/src/theme/scrittoio/anatomia/graph-bench.ts` (nuovo)
- `apps/client/src/theme/scrittoio/skin/order.ts`
- `apps/client/src/theme/scrittoio/anatomia.ts`
- `apps/client/src/theme/scrittoio/structure/graph.css` (nuovo)
- `apps/client/src/theme/scrittoio/structure/order.ts`
- i derivati di `npm run theme:generate`: `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`, `apps/client/theme/author/contract.json`, `apps/client/theme/author/README.md`, `apps/client/theme/author/sample/skin.css`
Non toccare:
- `apps/client/src/kit/segm.ts`, `skin/cornice.css`: sono del piano della finestra (T4). Si usano.
- `apps/client/src/panels/settings-fields.ts`: si importa `switchInput`, non si cambia.
- `skin/graph.css` e `anatomia/graph.ts`: li riscrive T19.
- `skin/controls.css`: l'interruttore di base resta quello; la plancia lo rimpicciolisce solo dentro di sé.
- `grafo/`: si importa, non si cambia.
Dipende da: T1, T6, T7, T8, dopo T4 di `piano/cornice-finestra`
Cosa fare:
1. **L'interfaccia.** In `graph-bench.ts`:
   - `export interface BenchHost { conf(): GraphConf; setConf(next: GraphConf, o?: { preview?: boolean }): void; selected(): NodeMeta | null; pinnedCount(): number; tool(): ToolId; setTool(id: ToolId): void; paused(): boolean; setPaused(on: boolean): void; step(): void; speed(): number; setSpeed(v: number): void; load(): number; setLoad(n: number): void; warm(): void; unpinAll(): void; reset(): void; shuffle(): void; pin(id: string, on: boolean): void; open(id: string, beside: boolean): void; tryStyle(id: NodeStyleId | null): void; pulse(): { data: Float32Array; at: number }; asleep(): boolean; colors(): ThemeColors }`.
   - `export function createGraphBench(host: BenchHost, lifetime: Lifetime): GraphBench`, con `GraphBench = { element: HTMLElement; sync(): void; setPhase(p: "" | "solido" | "liquido" | "gas"): void; setState(state: "moto" | "fermo" | "pausa", label: string): void; dispose(): void }`. `Lifetime` viene da `ui/lifetime.ts:44`.
   - `setState` porta la seconda metà di `benchMeter` (`graph-edit.js` 127): scrive `label` nell'`em` di `.deck-state` e `state` nel suo `data-state`, solo se il testo è cambiato. Le misure in cifre non sono della plancia: vanno in `.gmeter`, sul disegno (T14 e T19).
   - L'«Annulla» di `unpinAll` e `reset` non sta qui: lo fa T14.
2. **Il disegno** porta `benchRender` (`graph-edit.js` 70–100) con lo stesso albero, le stesse classi e gli stessi attributi. L'elemento è `aside.gbench[aria-label]`, con dentro `.gb-scroll` e `.gb-foot`:
   - `header.deck-h` con `b` e `span.deck-state[data-state]` (`i` e `em`);
   - `.gb-node` con la scheda del nodo (`nodeCard`, 63–66: `.gcard`, `.gcard-t`, `.gcard-a` con i `.gbtn` «Ferma», «Apri», «Apri accanto»);
   - `.deck-l` «Preset» e `.pers[role=radiogroup]` con un `button.pers-c[role=radio][data-preset]` per preset: `canvas[data-sim]`, `b`, la riga;
   - `p.gnote[data-custom]` con `span` e il bottone «Torna al preset»;
   - `.mains` con le due manopole grandi (`mainHTML`, 68): `.knob.big`, `.knob-ends`, e accanto alla temperatura `i.phase[data-phase]`;
   - `.adv[data-open]` con `.adv-h` («Regolazioni avanzate», «Reimposta») e le sezioni di `GSECS` (42): `section.gsec[data-gsec]` con `button.gsec-h[aria-expanded]` (`span`, `i.gdot`, `em`, `i.twist`) e, se aperta, `.gsec-b`;
   - dentro le sezioni: «Nodi» con `.gsub` «Stile» e `.styles` (`stylePick`, 67: `button.style-c[role=radio][data-style]` con `canvas[data-mini]`); le manopole; «Archi» con `.gsub.pad` «Frecce» e il controllo a segmenti `[data-arrows]`; gli interruttori in `.togs`; «Strumenti» con `.tools` (`button.tool-c[role=radio][data-tool]`) e `p.gsay[data-toolsay]`; «Motore» con `.gsub.pad`, `p.gsay` e il controllo a segmenti `[data-loads]`;
   - `.gb-time`: `.gbtn.icon` pausa, `.gbtn.icon` passo, `canvas.gpulse`, il controllo a segmenti `[data-speeds]` (¼×, 1×, 2×);
   - `.gb-foot`: «Riscalda», «Libera» con `span.unpin-n`, `span.grow`, «Riordina».
   - Ogni testo viene dal catalogo (T1). Ogni icona da `iconEl` (`ui/icons.ts:409`): quelle dell'app (`pin`, `tag`, `cloud`) e quelle di T1 (`grafo-restore`, `grafo-heat`, `grafo-step`, `grafo-play`, `grafo-pause`, `grafo-note`, `grafo-folder`, `grafo-snow`, `grafo-drop` e quelle di `TOOL_ICON`). `useGrafoIcons()` si chiama alla nascita e il suo `Teardown` va in `lifetime`.
   - Si costruisce col DOM (`document.createElement`), mai con `innerHTML` di testo che contiene frasi.
3. **I controlli a segmenti.** Frecce, velocità e carichi usano `createSegm` (`kit/segm.ts`, dopo T4 di piano/cornice-finestra), con `lifetime`. L'elemento ha la classe `segm` e, per le frecce, anche `wide3`; per i carichi `loads`; per le velocità `[data-speeds]`. La plancia tiene solo le regole di contesto `.gbench .segm` (`graph.css` 104–105 e 110). Il resto di `.segm` è della finestra.
4. **Gli interruttori.** `TOGS` (40) usano `switchInput(id, checked)` (`panels/settings-fields.ts:424`): un `input[type=checkbox].setting-switch[role=switch]`, dentro una `label` con il nome e la riga. La misura più piccola (28×16, pomello 12) vale solo dentro `.gbench`, in `skin/graph-bench.css`. È la regola del piano delle impostazioni (`.tog` → `.setting-switch`): un interruttore solo in tutta l'app. Le regole `.togs`/`.tog` del prototipo (137–143) non si copiano.
5. **Le manopole** in `graph-bench-knob.ts`: `knobPos`, `knobVal`, `knobFmt` (`core.js` 305–307), il markup di `knobHTML` (308–312) costruito col DOM, e `wireKnobs` (313–320): `input` sul cursore, doppio clic che rimette il valore del preset, `pointerdown` con `data-drag`. `--p` e `--d` si scrivono con `style.setProperty`, mai con un attributo `style` scritto a mano. Le corse vengono da `KNOB_RANGES` (T6); `KNOBS` (`graph-edit.js` 15–40) porta il resto (gruppo, passo, scala logaritmica, formato).
   - Mentre la manopola si muove (`input`) la plancia chiama `host.setConf(next, { preview: true })`. Al rilascio (`change`), col doppio clic e per ogni altro cambio (preset, stile, interruttori, frecce) chiama `host.setConf(next)`, senza `preview`. Chi salva (T14) salva solo i secondi: niente scritture su disco a ogni fotogramma del trascinamento.
6. **Ciò che cambia spesso** si aggiorna sul posto, come `benchSync` (101–117), senza rifare la plancia: `aria-checked` dei preset (con `data-moved`), degli stili, degli strumenti; `em` e `.gdot` delle sezioni (`secSays`, 51–62; `changed`, 49); la nota «N regolazioni tue»; «Reimposta» spento senza regolazioni; il bottone della pausa (icona, `aria-pressed`, `aria-label`, suggerimento); «Libera» col numero; la scheda del nodo, che entra con `enter(card, -6)` (`moto/`). `data-cur` sul contenitore del grafo non lo scrive la plancia: lo scrive T14 (`graph-bench-live.ts`).
7. **I campioni.** `miniWorld` (131–136) e `benchLoop` (137–162): i preset vivi, una spinta ogni `2600 + seedOf(k) % 900` ms, scala 0,105, colori `C.g[(i+1) % 6]` e il seme in `C.accent`; il polso su `canvas.gpulse`. Gli stili fermi con `paintMini` (T8). Il ciclo usa `requestAnimationFrame` e si ferma con la plancia nascosta, staccata, o col moto ridotto. Il suo `cancelAnimationFrame` va in `lifetime`.
8. **I gesti della plancia** (`benchWire`, 176–209): i preset (`setPreset`, 163–166, tramite `host.setConf`), gli stili con l'anteprima al passaggio (`host.tryStyle`), gli strumenti, le sezioni (aprire o chiudere rifà la sezione e la fa entrare con `enter(body, -6)`; «Regolazioni avanzate» scorre in vista con `nearest`, liscio solo senza moto ridotto), i bottoni `data-gact`. I tre gruppi `.pers-c`, `.style-c` e `.tool-c` si girano con le frecce tramite `rovingToolbar` (`kit/toolbar-keys.ts:76`). I suggerimenti `data-tip` diventano `attachTooltip` (`ui/tooltip.ts:34`).
9. **La fase**: `setPhase` porta `benchPhase` (118–119): l'icona (`grafo-snow`, `grafo-drop`, `cloud`) e il suggerimento; entra con la scala da 0,6, 260 ms, `cubic-bezier(0.3, 1.4, 0.5, 1)`, con `animate` di `moto/`. Col moto ridotto compare senza animazione.
10. **Il CSS.**
    - `skin/graph-bench.css`: le regole di `PLAN-ui/graph.css` 37–110, 115–136, 144–151 e 157–163, uguali. Fuori: 111–114 (sono del grafo, T19), 137–143 (interruttore, punto 4), 152–156 (`.gesti`: nessun codice del prototipo scrive quella classe).
    - Due selettori del prototipo sono condivisi con le impostazioni: da `.gbtn, .set-btn` (144–146, 149) si prende solo `.gbtn`; da `.pers-c[aria-checked="true"]::after, .set-card…` (67) si prende solo `.pers-c[aria-checked="true"]::after`. `.set-btn` e `.set-card` sono del piano delle impostazioni.
    - I colori nuovi si leggono con la riserva scritta: `var(--chip, var(--bg-elev))`, `var(--sel, color-mix(in srgb, var(--accent) 10%, transparent))`, `var(--block, color-mix(in srgb, var(--accent) 5%, transparent))`, `var(--slip, var(--bg-panel))`, `var(--page, var(--bg))`. Sono ruoli facoltativi della ricetta (dopo T1 di piano/cornice-finestra). `--state` diventa `var(--duration-state, 90ms)`.
    - `.moto-ridotto .deck-state i` (50) diventa `:root[data-motion="reduced"] .deck-state i` più lo stesso blocco sotto `@media (prefers-reduced-motion: reduce)`, come fa l'app (`skin/diagrams.css:361`).
    - Le dichiarazioni che il sanificatore della pelle rifiuta vanno, uguali, in `structure/graph.css` (nuovo), con lo stesso selettore: `background: var(--accent) url("data:image/svg+xml,…") center/10px no-repeat;` di `.pers-c[aria-checked="true"]::after` (riga 67; le altre proprietà geometriche della stessa regola restano in `skin/graph-bench.css`, senza `background`, così `[data-moved]::after` in pelle la sovrascrive per specificità e cascata). `@container graph (max-width: 640px)` (riga 39) resta invece in `skin/graph-bench.css` (ammesso da `profile.ts:206`, e necessario dopo la riga 38 nella cascata). Registra `"graph"` in `ORDER` di `structure/order.ts`, dopo `"draw-panels"`. T16 e T19 aggiungono le loro righe in fondo allo stesso file.
    - `anatomia/graph-bench.ts`, sul modello di `anatomia/graph.ts`: `part: "graph-bench"`, `layer: "cornice"`, i componenti (testa, preset, manopole, sezioni, strumenti, tempo, piede, scheda) e come `hooks` esattamente le classi che `skin/graph-bench.css` nomina (`segm`, `wide3`, `loads` comprese). Registra `GRAPH_BENCH` in `anatomia.ts` (accanto a `GRAPH`, riga 87) e `"graph-bench"` in `skin/order.ts` subito dopo `"graph"` (riga 50). Il presidio `anatomia.test.ts` («classi del CSS e hook dichiarati coincidono») dice se manca qualcosa.
    - Poi `npm run theme:generate` e `npm run theme:verify`.
11. **Le prove** (`graph-bench.test.ts`, con un `BenchHost` finto che registra le chiamate):
    - l'albero ha le classi e gli attributi del punto 2;
    - un clic su un preset chiama `setConf` col preset e `aria-checked` lo segue;
    - spostare una manopola segna `data-moved` sul preset, accende `.gdot` della sua sezione, mostra la nota «Una regolazione tua su «…».» e accende «Reimposta»; due manopole danno «2 regolazioni tue»;
    - il doppio clic su una manopola torna al valore del preset;
    - un interruttore è un `input.setting-switch[role=switch]` e Invio lo cambia;
    - le frecce si spostano fra gli strumenti con le frecce della tastiera;
    - aprire una sezione mette `aria-expanded="true"` e crea `.gsec-b`;
    - `dispose` ferma il ciclo dei campioni (nessun `requestAnimationFrame` dopo) e toglie gli ascoltatori;
    - col moto ridotto (`data-motion="reduced"`) il ciclo non parte.
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| dati della plancia (`KNOBS`, `TOGS`, `ARROWS`, `GSECS`, `LOADS`, `MAINS`) | `graph-edit.js` 11–45 | `panels/graph-bench.ts` (le corse in `grafo/config.ts`, T6) |
| `changed`, `secSays`, `nodeCard`, `stylePick`, `mainHTML`, `benchRender`, `benchSync`, `benchPhase`, `benchKnobs` | `graph-edit.js` 46–120 | `panels/graph-bench.ts` |
| campioni e polso | `graph-edit.js` 130–162 | `panels/graph-bench.ts` |
| gesti della plancia | `graph-edit.js` 176–209 | `panels/graph-bench.ts` |
| manopole | `core.js` 305–320 | `panels/graph-bench-knob.ts` |
| CSS della plancia | `graph.css` 37–110, 115–136, 144–151, 157–163 | `skin/graph-bench.css` e `structure/graph.css` |

Casi limite:
- Un preset `"custom"` salvato: nessun preset ha `aria-checked="true"` vero da solo; vale `base`, con `data-moved`.
- La plancia più stretta di 640 px: la regola `@container` del prototipo (39) la porta a una colonna.
- Un valore logaritmico sotto il minimo (`log`): `knobSpec` lo stringe al minimo come il prototipo (47).
- Il polso tutto a zero: una riga piatta, non un canvas vuoto.
- Le frasi lunghe in inglese: le classi del prototipo vanno a capo (`white-space: normal` dove il prototipo lo scrive); nessuna larghezza nuova.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-bench.test.ts src/theme/scrittoio/anatomia.test.ts` passa.
- `npm run theme:verify` passa.
- Confronto col prototipo: per ogni regola di `PLAN-ui/graph.css` 37–163 copiata, `skin/graph-bench.css` (più `structure/graph.css`) ha le stesse dichiarazioni; le sole differenze sono quelle della sezione «Differenze» del piano. Lo misura il banco di conformità in T22, nelle due luci; qui lo controlla chi rivede, regola per regola.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T12 · Il grafo nel finto host del banco

Perché: il banco e le prove dei pannelli girano col finto host (`apps/client/bench/fake-ipc.ts`). Oggi il finto host non risponde a `neighbors`, e non ha la vista `graph.local`. Senza, il grafo locale (T16) e la strada (T19, T20) non si vedono sul banco. E `fake-ipc.ts` (1468 righe) è vicino al tetto: il grafo esce in un file suo.
Tocca:
- `apps/client/bench/fake-ipc-grafo.ts` (nuovo)
- `apps/client/bench/fake-ipc-grafo.test.ts` (nuovo)
- `apps/client/bench/fake-ipc.ts`
- `apps/client/bench/fake-ipc-impostazioni.ts`
Non toccare:
- `apps/client/src/host/fake.ts`: è fermo a 2448 righe. Il finto host del banco è `bench/fake-ipc.ts`.
- `apps/client/bench/fake-ipc-casi.ts` e `fake-ipc-documenti.ts`: si importano (`params`), non si cambiano.
- `crates/`: questo task non tocca il provider.
Dipende da: nessuno
Cosa fare:
1. **Sposta il grafo di serie.** In `fake-ipc.ts` la voce `graph:` di `TREES` (righe 536–557, `payload: GRAPH_PAYLOAD ?? {…}`, la riserva «Il grafo, per chi non sa disegnarlo.») va in `fake-ipc-grafo.ts`, in `export const GRAFO_TREES`. In `TREES` (riga 405) al suo posto c'è `...GRAFO_TREES`. Il payload di serie diventa `export const DEFAULT_GRAPH_PAYLOAD`, uguale a quello di oggi.
2. **`neighbors`.** `export const GRAFO_RESPONSES` con la voce `neighbors`, sparsa in `RESPONSES` (riga 221) come le altre. La richiesta ha la forma di `IndexQuery::Neighbors` (`seeds`, `direction`, `depth`, `window` con `offset` e `limit`): la stessa che manda `neighbors()` di `host/query.ts` (T4).
   - La risposta è una visita in ampiezza sugli archi di `GRAPH_PAYLOAD ?? DEFAULT_GRAPH_PAYLOAD`, nel verso chiesto (`outbound`, `inbound`, `both`), fino a `depth`.
   - Ogni voce porta `doc`, `via` (il nodo da cui la visita è arrivata) e `depth` (la distanza), con i nomi di `NeighborRef` (`host/contract-query.ts:480`). Il seme non compare.
   - L'ordine è per distanza, poi per percorso (`doc`), come il kernel (`crates/fub-kernel/src/graph/link_graph.rs:354`).
   - Il `via` è quello che la visita incontra per primo, come nel kernel (`link_graph.rs` 354–387): la frontiera di ogni passo segue l'ordine d'ingresso, e i vicini di un nodo si guardano in ordine di percorso. Al primo passo la frontiera è quindi in ordine di percorso; dal terzo in poi non per forza. Ordina solo la lista finale, mai la frontiera.
   - La pagina: `offset`, `limit`, e `total` col numero intero. Senza `window`, tutte le voci.
3. **`graph.local`.** Il finto host fa la stessa visita del provider (T13), con la stessa forma di payload (sezione «La vista graph.local»).
   - `localWalk(graph, seed, depth, direction, limit = 150)`: usa la visita del punto 2 sugli archi di `GRAPH_PAYLOAD ?? DEFAULT_GRAPH_PAYLOAD`. Tiene le prime `limit` voci, scrive `fw` (c'è l'arco da `via` a `doc`) e `bw` (c'è l'arco da `doc` a `via`), `total` (tutte le voci prima del taglio) e `groups` (la cartella di ogni nota, seme compreso: il percorso fino all'ultima `/`, vuoto per la radice).
   - Lo stato del finto: `seed = "Benvenuto.md"`, `depth = 1`, `direction = "both"`, in variabili del modulo. Il finto host non segue la nota aperta: il seme resta quello. Basta al banco, che fotografa il pannello e i suoi gesti.
   - `grafoLocalTree()` dà `{ node: "custom", ns: "fub:graph-local", payload: localWalk(…), fallback: [{ node: "text", content: "I vicini della nota, per chi non sa disegnarli." }] }`. In `GRAFO_TREES` la voce `"graph.local"` usa un getter, così ogni `renderView` rilegge lo stato.
   - `grafoLocalAction(action, payload)`: `depth` con `{ depth: 1 | 2 | 3 }` e `direction` con `{ direction: "outbound" | "inbound" | "both" }` cambiano lo stato e danno l'albero nuovo; un valore sbagliato dà l'albero di prima. Ogni altra azione dà `null`. In `fake-ipc.ts`, in `viewAction` (riga 1430), una riga in testa: `if (view === "graph.local") { const root = grafoLocalAction(action, payload); if (root) return { kind: "replace" as const, root }; }`. L'azione `open` passa a `behind.viewAction`, come oggi per le viste che il finto non conosce.
   - La vista entra in `VIEWS` (`fake-ipc-impostazioni.ts` 47–64) solo con `params.get("grafo") === "locale"`, sul modello di `DAY_PAGE = params.get("giorno") === "1"` (`fake-ipc-documenti.ts:89`; `params` viene da `fake-ipc-casi.ts:92`). Con `view("graph.local", "Grafo locale", "right_sidebar", "graph", 4)` (la funzione di riga 20). Così le scene di oggi non cambiano.
4. **Le prove** (`fake-ipc-grafo.test.ts`): `neighbors` su una catena a 1, 2 e 3 salti; i tre versi; l'ordine e il `via` dei pari; la pagina con `offset` e `limit` e il `total` giusto; un seme che non c'è dà zero voci; `GRAFO_TREES.graph` dà lo stesso payload di prima dello spostamento; `localWalk` col taglio (`limit = 2`, `total` intero), `fw` e `bw` nei due versi, `groups` col seme; `grafoLocalAction` che cambia salti e verso, e un valore sbagliato che non cambia niente.
Dal prototipo: nessun pezzo grafico. Il seme di prova è la nota iniziale del simulatore (`vault.js`).
Casi limite:
- Un arco che chiude su sé stesso nel payload di prova: la visita lo salta.
- `depth` oltre 255: si stringe a 255, come il kernel.
- `GRAPH_PAYLOAD` impostato da una scena (`bench/graph-scale.mjs`, righe 78–81): la visita usa quello. Le scene di oggi non cambiano.
- Il file del banco resta sotto il tetto: dopo lo spostamento `fake-ipc.ts` ha meno righe di prima.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run bench/fake-ipc-grafo.test.ts` passa.
- `wc -l apps/client/bench/fake-ipc.ts` dà meno di 1468.
- `node .github/scripts/check-source-size.mjs` passa.
- Le scene del banco che usano il grafo di oggi (`bench/scene/shell-cornice.mjs:428`, `waitForGraphToSettle` in `bench/scene/gesti-documenti.mjs:695`) danno le stesse foto: `npm run bench:verify` sul runner, nella CI della PR.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T13 · La vista `graph.local` e i campi nuovi del provider

Perché: il grafo locale della barra destra deve arrivare dalla porta delle viste del provider (`graph.local`), non da chiamate dirette del client a ogni cambio di nota. Nello stesso componente servono il raggruppamento `"none"`, l'elenco `assets` per i nodi allegato e la correzione del difetto su `direction: "outbound"`.
Tocca:
- `crates/fub-features/src/graph.rs`
- `crates/fub-features/src/graph/local.rs` (nuovo)
- `crates/fub-features/src/graph/tests.rs`
- `crates/fub-features/src/lib.rs`
- `crates/fub-features/tests/graph_view_e2e.rs`
- `docs/product/search-links-and-graph.md`
Non toccare:
- `crates/fub-features/tests/graph_has_two_halves.rs`: i test gemelli di `graph.local` li aggiunge T16, quando esiste la metà shell `panels/graph-local.ts`.
- `crates/fub-kernel/` e `crates/fub-abi/`: nessuna domanda o variante nuova.
- `apps/client/`: nessuna modifica nel client qui.
Dipende da: T3
Cosa fare:
1. **Costanti e moduli in `crates/fub-features/src/graph.rs`.**
   - Aggiungi `mod local;`, `pub const GRAPH_LOCAL_VIEW: &str = "graph.local";` e `pub const GRAPH_LOCAL_NS: &str = "fub:graph-local";`. Riesportale in `crates/fub-features/src/lib.rs:186` accanto a `GRAPH_VIEW` e `GRAPH_NS`.
   - Aggiungi le costanti private `ASSETS: &str = "assets"`, `GROUP_NONE: &str = "none"`, `LOCAL_TITLE: &str = "graph.local.title"`, `LOCAL_FALLBACK: &str = "graph.local.fallback"`, `LOCAL_NO_DOC: &str = "graph.local.no_doc"`.
   - In `catalog()` (`graph.rs:205–224`) aggiungi per italiano e inglese:
     - `LOCAL_TITLE`: «Grafo locale» / «Local graph»;
     - `LOCAL_FALLBACK`: «Questa shell non sa disegnare il grafo locale: le manca il renderer di «fub:graph-local».» / «This shell cannot draw the local graph: it has no renderer for `fub:graph-local`.»;
     - `LOCAL_NO_DOC`: «Nessuna nota aperta.» / «No note open.».
2. **Specifica, interessi e smistamento di `GraphView`.**
   - In `views()` (`graph.rs:249–264`) aggiungi `ViewSpec::new(GRAPH_LOCAL_VIEW, Text::key(LOCAL_TITLE), ViewSurface::RightSidebar).with_icon("graph")`, **senza** `.open_by_default()`. Metti un commento che spiega il perché: la posizione la sceglie la disposizione del margine (scheda `n3` di `piano/cornice-margine`).
   - In `interests(&self, instance: &ViewInstance)` (`graph.rs:235–247`): se `instance.view == GRAPH_LOCAL_VIEW`, restituisci `ViewInterests { refresh: EventMask::of([EventKind::IndexUpdated, EventKind::BatchEnded]), follows: ContextMask::document() }` (modello `backlinks.rs:85–95`; rispetta il presidio `tests/view_refresh_masks.rs`). Per `GRAPH_VIEW` lascia invariato (`EventMask::of([])`, `ContextMask::default()`).
   - In `render_view` e `on_action`: se `instance.view == GRAPH_LOCAL_VIEW`, smista a `local::local_tree(host)` e `local::local_action(action, host)`.
3. **Correzione di `outbound` e aiuti condivisi.**
   - Estrai in `graph.rs` due funzioni `pub(super)`: `save_depth(host: &mut dyn HostApi, payload: &serde_json::Value) -> Result<bool, PluginError>` (stessa logica di `DEPTH_ACTION` righe 316–326) e `save_direction(host: &mut dyn HostApi, payload: &serde_json::Value) -> Result<bool, PluginError>`.
   - **Correzione del difetto in `save_direction`:** oggi `DIRECTION_ACTION` (righe 329–339) scrive `None` per `"outbound"` e `Some("both")` per `"both"`, ma `LocalSelection::of` (righe 578–588) legge `None` come `LinkDirection::Both`, quindi `"outbound"` non si poteva mai scegliere. Ora `"outbound"` scrive `Some(json!("outbound"))`, `"inbound"` scrive `Some(json!("inbound"))`, `"both"` scrive `None` (il default), e qualsiasi altro valore restituisce `Ok(false)` (cioè `ViewUpdate::None`). Usale sia in `GraphView::on_action` (`GRAPH_VIEW`) sia in `local::local_action` (`GRAPH_LOCAL_VIEW`).
4. **`crates/fub-features/src/graph/local.rs` (nuovo).** Implementa il contratto della sezione «La vista `graph.local`»:
   - Costanti `TOTAL = "total"`, `VIA = "via"`, `FW = "fw"`, `BW = "bw"`, `LOCAL_LIMIT: usize = 150`.
   - `local_tree(host: &dyn ReadApi) -> Result<UiNode, PluginError>`:
     - Se `host.active_context().and_then(|c| c.doc)` è `None`, restituisce `Ok(UiNode::empty_state(Text::key(LOCAL_NO_DOC)))`.
     - Legge `selection = LocalSelection::of(host)?` (stato di vista per istanza `"graph.local"`).
     - Prima domanda: `neighbors(host, QueryExpr::of(QueryPredicate::Docs { docs: vec![seed.clone()] }), selection.direction, selection.depth)?`.
     - Tiene solo i documenti (`host.format_of(&n.doc).is_some()`): gli allegati sono foglie nella visita del kernel e qui non entrano.
     - Registra `let total = docs_only.len();` prima del taglio, poi tronca a `LOCAL_LIMIT` (150).
     - Filtro difensivo in ordine: tiene un `BTreeSet<String>` dei nodi ammessi inizializzato con `{ seed }` e scarta ogni voce il cui `via` non è già nell'insieme (così ogni `via` è il seme o un nodo che compare prima).
     - Seconda domanda (solo se i nodi tenuti non sono vuoti): `neighbors(host, QueryExpr::docs(seed + kept), LinkDirection::Outbound, 1)?` → raccoglie `BTreeSet<(String, String)>` delle coppie `(via, doc)` reali nei due versi; per ogni nodo tenuto calcola `fw = pairs.contains(&(via, doc))` e `bw = pairs.contains(&(doc, via))`.
     - `groups`: chiama `groups_for(host, &[seed + kept], GROUP_FOLDER)?` (copre anche il seme).
     - Restituisce `UiNode::new(UiKind::Custom { ns: GRAPH_LOCAL_NS.to_string(), payload, fallback: vec![UiNode::empty_state(Text::key(LOCAL_FALLBACK))] })` con `{ seed, depth, direction, total, nodes: [{ doc, depth, via, fw, bw }], groups }`.
   - `local_action(action: UiAction, host: &mut dyn HostApi) -> Result<ViewUpdate, PluginError>`:
     - `OPEN` con `DOC` → `ViewUpdate::Navigate { doc_id }` (senza `DOC` → `None`);
     - `DEPTH_ACTION` → `save_depth` → se `true`, `ViewUpdate::Replace { root: local_tree(host)? }`, else `None`;
     - `DIRECTION_ACTION` → `save_direction` → se `true`, `ViewUpdate::Replace { root: local_tree(host)? }`, else `None`;
     - altro → `ViewUpdate::None`.
5. **Campi nuovi del grafo grande (`graph.rs`).**
   - **`group_by: "none"`:** `group_of` (riga 651) accetta anche `GROUP_NONE`; `GROUP_ACTION` (riga 341) salva `Some(json!(GROUP_NONE))`; in `tree()` (riga 476), se `group_by == GROUP_NONE`, salta `groups_for` lasciando `groups` vuoto (così `payload[GROUPS]` è omesso e `payload[GROUP_BY]` vale `"none"`).
   - **`assets`:** in fondo a `tree()` (dopo `drop_orphans_but`, riga 498), solo se `filter.show_attachments`, raccoglie i nodi di `nodes` che non sono in `tags`, non sono in `missing` e hanno `host.format_of(&DocId::new(n)).is_none()`; se la lista non è vuota, `payload[ASSETS] = json!(assets)`.
6. **Prove (`src/graph/tests.rs` e `tests/graph_view_e2e.rs`).**
   - Unitarie in `graph/tests.rs` con `MemoryHost::new().with_instance(GRAPH_LOCAL_VIEW)`:
     - senza documento attivo (`set_active(None)`) rende `EmptyState(LOCAL_NO_DOC)`;
     - visita a 1, 2 e 3 salti nei tre versi con `fw` e `bw` esatti (link singolo in uscita, singolo in entrata, doppio);
     - allegati scartati con `with_format` (nessun allegato in `nodes`, né contato in `total`);
     - taglio a 150 nodi su un grafo di 165 note: `nodes.len() == 150`, `total == 165`;
     - `groups` copre anche il seme (cartella o stringa vuota per la radice);
     - azioni `open`, `depth`, `direction`, valore fuori gamma, azione sconosciuta;
     - **correzione `outbound`**: `on_action(DIRECTION_ACTION, { "direction": "outbound" })` su `GRAPH_VIEW` e `GRAPH_LOCAL_VIEW` fa restituire `Outbound` a `LocalSelection::of`; `"both"` rimuove la chiave di stato;
     - grafo grande: `group_by: "none"` omette `groups` e manda `"group_by": "none"`; `show_attachments: true` manda `assets` coi soli allegati (mai documenti, tag o note mancanti).
   - E2e in `tests/graph_view_e2e.rs`: monta `GraphView`, imposta contesto attivo con `ws.set_active_context(Some(ViewContext::new(MAIN_PANE).with_doc(Some(doc))))` (modello `commands_e2e.rs:141`), chiama `ws.render_view(&ViewInstance::only(GRAPH_LOCAL_VIEW))` e verifica `view_action` di `depth`, `direction` e `open`.
7. **Documentazione.** In `docs/product/search-links-and-graph.md` (§ Backlink e vicini 212 e § Graph View 253) descrivi `graph.local`, `group_by: "none"` e `assets`. Il file è a 449 righe su un limite di 450 (`check-doc-size.mjs`): sostituisci le frasi superate così il totale resta ≤ 450 righe.
Dal prototipo: nessuno (contratto dati lato provider, allineato alla forma di `vicini.js` 32–43).
Casi limite:
- Nota attiva cancellata o senza collegamenti: `nodes` vuoto, `total: 0`, `groups` contiene il solo seme; nessun errore.
- Nota attiva che è un allegato o fuori indice: `neighbors` risponde vuoto, nessun lancio.
- Azione `depth` con stringa o numero 0 o 99: `save_depth` resta coerente con `GRAPH_VIEW` (valore non numerico → `Ok(false)` / `ViewUpdate::None`; 0 o 99 → salva `None`, cioè default 1).
- `graph.rs` deve restare sotto 1400 righe (largo margine sotto il tetto di 1500; tutta la logica locale sta in `graph/local.rs`).
Fatto quando:
- `cargo nextest run -p fub-features` e `cargo nextest run -p fub-host --test official_views` passano con tutti i casi del punto 6.
- `wc -l crates/fub-features/src/graph.rs` dà ≤ 1400 e `node .github/scripts/check-source-size.mjs` passa.
- `node .github/scripts/check-doc-size.mjs` e `node .github/scripts/check-doc-links.mjs` passano.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T14 · La plancia dal vivo: misure, modo e «Annulla»

Perché: T11 costruisce la plancia contro `BenchHost` senza conoscere il grafo vero. Serve il modulo che collega la plancia a `GrafoChart` (T10), salva la configurazione solo a fine gesto, mostra le misure in `.gmeter`, anima l'apertura/chiusura della plancia al cambio di modo e gestisce gli «Annulla» con `notify`.
Tocca:
- `apps/client/src/panels/graph-bench-live.ts` (nuovo)
- `apps/client/src/panels/graph-bench-live.test.ts` (nuovo)
Non toccare:
- `apps/client/src/panels/graph-bench.ts` (T11): si importa `createGraphBench` e `BenchHost`.
- `apps/client/src/grafo/chart.ts` (T10) e `grafo/config.ts` (T6): si importano, non si cambiano.
- `apps/client/src/panels/graph.ts`: il montaggio lo fa T19.
- `apps/client/src/i18n/`: tutte le frasi (`grafo.meter.*`, `grafo.bench.*`, `grafo.undo.*`, `app.undo`) sono già in T1.
Dipende da: T10, T11
Cosa fare:
1. **L'interfaccia.**
   - `export interface BenchLiveOptions { readonly root: HTMLElement; readonly stage: HTMLElement; readonly meter: HTMLElement; readonly chart: GrafoChart; readonly pane: GraphPaneEntry; readonly conf: GraphConf; readonly open: (id: string, beside: boolean) => void; readonly lifetime: Lifetime }`.
   - `export interface BenchLive { readonly element: HTMLElement; setMode(mode: GraphMode): void; meter(m: ChartMeter): void; phase(p: "" | "solido" | "liquido" | "gas"): void; sync(): void; dispose(): void }`.
   - `export function createBenchLive(options: BenchLiveOptions): BenchLive`.
   - Ordine di creazione (per T19): chi chiama crea prima `chart` con `events` che inoltrano a `live?.meter(m)` / `live?.phase(p)` / `live?.sync()`, poi crea `live` passando `chart`.
2. **`BenchHost` sopra `chart`.**
   - Implementa `BenchHost` (T11) inoltrando a `chart` e chiama `createGraphBench(host, lifetime)`.
   - `setConf(next, o)`: aggiorna `conf` e chiama sempre `chart.setConf(next)`; chiama `saveConf(next)` (T6) **solo** se `!o?.preview`, tenendo un flag `dirtyPreview` per salvare l'ultimo stato in anteprima al `dispose` (così chi chiude la scheda mentre trascina non perde la regolazione, ma non si scrive in `localStorage` a ogni fotogramma).
   - `setTool(id)`: chiama `chart.setTool(id)` e aggiorna `root.dataset.cur = mode === "modifica" ? id : "hand"`.
   - `selected()`, `pinnedCount()`, `tool()`, `paused()`, `setPaused`, `step`, `speed`, `setSpeed`, `load`, `setLoad`, `warm`, `shuffle`, `pin`, `open`, `tryStyle`, `pulse`, `asleep`, `colors`: inoltrano a `chart` / `chart.state()` / `options.open`.
3. **«Annulla» con `NoticeHandle.withdraw()`** (`PLAN-ui/graph-edit.js` 197–198).
   - Tiene `activeNotice: NoticeHandle | null` (`ui/notify.ts:248`). Ogni volta che la configurazione o i pin cambiano fuori dall'«Annulla» (`setConf`, `pin`, `shuffle`, `unpinAll`, `reset`, `dispose`), ritira subito l'avviso precedente (`activeNotice?.withdraw(); activeNotice = null`). È l'equivalente app del `valid` del prototipo.
   - `unpinAll()`: `const was = chart.unpinAll()`; se vuoto non fa niente; aggiorna `bench.sync()` e chiama `notify(plural(was.length, "grafo.bench.unpin_done.one", "grafo.bench.unpin_done.other", { count: was.length }), "info", { label: t("app.undo"), hint: t("grafo.undo.unpin"), run })` (`ui/notify.ts:208, 280`). `run` rimette fermi tutti gli id con `chart.pin(id, true)` e chiama `bench.sync()`.
   - `reset()`: salva una copia profonda di `{ physics, graphics, preset, base }`, richiama `setConf({ ...conf, physics: PRESETS[conf.base](), graphics: lookOf(conf.base), preset: conf.base })` e apre `notify(t("grafo.bench.reset_done", { name: t(`grafo.preset.${conf.base}.name`) }), "info", { label: t("app.undo"), hint: t("grafo.undo.reset"), run })`, dove `run` ripristina la copia salvata via `setConf`.
4. **Le misure (`.gmeter` e `.deck-state`)**, da `benchMeter` (`graph-edit.js` 122–129):
   - Esporta `meterText(m: ChartMeter): string` per provarla in isolamento. Formatta i numeri con `Intl.NumberFormat(resolvedLanguage(), …)` (modello `editors/canvas/chrome/selection-bar.ts:248`) e frasi pluralizzate dal catalogo (`catalog-it-grafo.ts`, T1): nodi, legami, «fermo» oppure `{ms} ms a passo · {fps} fot/s` (`ms < 1` a 2 decimali, altrimenti 1; `fps` limitato a 240), `· risparmio {eco}` se `eco > 0 && !asleep`, `· in pausa` se `paused`.
   - `meter(m)`: imposta `meter.hidden = !(mode === "modifica" || chart.state().load > 0)`; se visibile scrive `meter.textContent = meterText(m)` e chiama `bench.setState(state, label)` con `state = m.paused ? "pausa" : m.asleep ? "fermo" : "moto"` e testo «in pausa» / «fermo» / «vivo» / «si assesta» (dal catalogo T1).
5. **Il cambio di modo (`setMode`)**, da `graphMode` (`graph-edit.js` 167–175):
   - Se `m === mode`, non fa niente. Aggiorna `mode = m`, `root.dataset.mode = m`.
   - Ferma animazioni correnti su `bench.element` (`getAnimations().forEach((a) => a.cancel())`).
   - Entrando in `"modifica"`: `bench.element.hidden = false`, `root.dataset.cur = chart.state().tool`, `bench.sync()`, poi anima l'entrata con `animate` (`moto/animate.ts:496`) usando la molla `"wide"` (170/24: `translateX(28·(1−v))`, opacità `clamp(v·1,6, 0, 1)`; col moto ridotto nessun moto).
   - Uscendo verso `"esplora"`: chiama `chart.setMode("esplora")` (azzera `sel`, rimette `tool = "hand"`, toglie `paused`), mette `root.dataset.cur = "hand"`; chiude `bench.element` con dissolvenza 140 ms (opacità 1→0, fill forwards; col moto ridotto immediato), e al termine, se il modo è ancora `"esplora"`, mette `bench.element.hidden = true` e cancella le animazioni.
   - Pulisce `stage.style.cursor = ""`, aggiorna `meter.hidden`, chiama `pane.update({ mode: m })` e pianifica un `requestAnimationFrame` (cancellato al `dispose`) che chiama `chart.resize()` (inquadra se `follow`) e `chart.kick(0)`.
6. **Le prove (`graph-bench-live.test.ts`, `happy-dom` con `GrafoChart` e `GraphPaneEntry` finti):**
   - `setConf` con `{ preview: true }` aggiorna il chart senza chiamare `saveConf`; senza `preview` salva; un preview non salvato viene salvato al `dispose`;
   - `unpinAll` mostra l'avviso con «Annulla» e `grafo.undo.unpin`; chiamare `run` richiama `chart.pin(id, true)` per ogni id; un altro `pin` ritira l'avviso (`withdraw`);
   - `reset` torna al preset `base`, apre l'avviso con `grafo.undo.reset`, e `run` ripristina fisica e grafica; una modifica successiva ritira l'avviso;
   - `meterText` formatta in italiano e in inglese con plurali, `fermo`, `risparmio` e `in pausa`; `meter` nasconde `.gmeter` in Esplora con `load === 0` e lo mostra in Modifica o con `load > 0`, chiamando `bench.setState`;
   - `setMode("modifica")` toglie `hidden`, mette `data-mode="modifica"` e chiama `pane.update({ mode: "modifica" })`; `setMode("esplora")` chiama `chart.setMode("esplora")`, rimette `data-cur="hand"` e nasconde la plancia (subito col moto ridotto);
   - `dispose` ritira eventuali avvisi, cancella il `rAF` in coda e chiude `bench`.
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| misure e stato (`benchMeter`) | `graph-edit.js` 122–129 | `panels/graph-bench-live.ts` |
| cambio di modo (`graphMode`) | `graph-edit.js` 167–175 | `panels/graph-bench-live.ts` |
| «Annulla» di Libera e Reimposta | `graph-edit.js` 197–198 | `panels/graph-bench-live.ts` |

Casi limite:
- `setMode("modifica")` seguito subito da `setMode("esplora")` (o viceversa) a metà animazione: le animazioni in corso si cancellano e la chiusura controlla `mode !== "modifica"` prima di nascondere.
- `unpinAll()` quando `pinnedCount() === 0`: nessun avviso inutile.
- `dispose()` mentre un avviso «Annulla» è sullo schermo: `withdraw()` lo toglie subito, così non resta un bottone che punta a un grafo smontato.
- `meter()` chiamato più volte con lo stesso stato: `bench.setState` non riscrive il DOM se l'etichetta non è cambiata.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-bench-live.test.ts` passa con tutti i casi del punto 6.
- `graph-bench-live.ts` resta sotto le 350 righe.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T15 · I comandi della shell e «Mostra nel grafo»

Perché: la persona deve poter aprire «Modifica» dalla palette (fino a T24 e anche dopo) e lanciare «Grafo: strada verso…» da qualunque nota o dal grafo. Inoltre sia «Grafo: strada verso…» sia il bottone «Mostra nel grafo» del grafo locale (T16) devono aprire o mettere a fuoco il grafo grande senza che la shell scriva il letterale `"graph"` (`graph_has_two_halves.rs`).
Tocca:
- `crates/fub-host/src/shell.rs`
- `apps/client/src/ui/shell-keys.generated.ts` (rigenerato da `UPDATE_MIRROR=1`)
- `apps/client/src/panels/graph-commands.ts` (nuovo)
- `apps/client/src/panels/graph-commands.test.ts` (nuovo)
- `apps/client/src/panels/graph-show.ts` (nuovo)
- `apps/client/src/panels/graph-show.test.ts` (nuovo)
Non toccare:
- `apps/client/src/ui/commands.ts` (1367 righe): si importano `registerShellCommand`, `unregisterShellCommand` e `launchCommand`, non si modifica il file.
- `apps/client/src/i18n/`: tutte le chiavi (`grafo.cmd.mode`, `grafo.cmd.edit.desc`, `grafo.cmd.explore.desc`, `grafo.cmd.path`, `grafo.cmd.path.desc`) sono già in T1.
- `apps/client/src/panels/graph.ts` e `apps/client/src/desktop-shell.ts`: `mountGraphCommands` lo chiama `mountGraph` da T16 (`desktop-shell.ts` non cresce).
Dipende da: T1, T4, T7
Cosa fare:
1. **Gli id di shell in `crates/fub-host/src/shell.rs`.**
   - In `SHELL_COMMANDS` (`shell.rs:58`) aggiungi due voci **senza accordo** (`None`), ciascuna con un commento italiano sul modello delle voci vicine (`// … **Senza accordo**: …`):
     - `("shell.graph.mode", None)` — alterna Esplora e Modifica sul grafo montato (un solo comando a commutazione, come `shell.focus.toggle`);
     - `("shell.graph.path", None)` — sceglie l'arrivo e accende la strada più corta nel grafo.
   - Rigenera il mirror: `UPDATE_MIRROR=1 cargo test -p fub-host --test shell_keys_mirror` (aggiorna `apps/client/src/ui/shell-keys.generated.ts`), poi verifica `cargo nextest run -p fub-host` (i quattro controlli di `shell_keys_mirror.rs`: `emitted_bindings_match_table`, `no_binding_declared_by_both_registries`, `no_id_in_both_registries`, `no_binding_shadows_another`).
2. **`panels/graph-show.ts` (nuovo)** — porta `gpShow` (`PLAN-ui/vicini.js` 314–319):
   - `export function showGraph(): boolean`.
   - Se esiste almeno un grafo montato (`const entry = focusedGraphPane() ?? graphPanes()[0]`): risale a `entry.host.closest<HTMLElement>("[data-pane]")?.dataset.pane`; se trovato chiama `focusPane(paneId)` (`state/layout.ts:332`) e restituisce `true`.
   - Altrimenti salva `const origin = layout.focus`, cerca un altro riquadro in `panes()` (`layout.ts:194`) diverso da `origin`:
     - se esiste, chiama `focusPane(other)`;
     - se c'è un riquadro solo, crea un riquadro accanto con `const created = split(origin, "row")` (`layout.ts:287`, che gli dà il fuoco).
   - Lancia `const ok = launchCommand("graph.open")` (`ui/commands.ts:230`). L'effetto `OpenView` chiama `openViewIn(layout.focus, view)` (`state/shell-commands.ts:61`), che riattiva la linguetta se il grafo era già aperto nascosto in un altro riquadro (IMP-114).
   - Pulizia dello split vuoto: se era stato creato `created` e dopo `launchCommand` `pane(created)?.tabs.length === 0`, chiama `closePane(created)` (`layout.ts:311`); se `!ok`, riporta `focusPane(origin)`.
   - Restituisce `ok`. Non nomina mai il letterale `"graph"` (usa solo `"graph.open"`).
3. **`panels/graph-commands.ts` (nuovo).**
   - `export function mountGraphCommands(lifetime: Lifetime): void`.
   - Registra i due comandi con `registerShellCommand` (`ui/commands.ts:136`) e mette `unregisterShellCommand` in `lifetime`:
     - `id: "shell.graph.mode"`, `title: "grafo.cmd.mode"`, `description: () => focusedGraphPane()?.state().mode === "modifica" ? "grafo.cmd.explore.desc" : "grafo.cmd.edit.desc"`, `layer: "global"`, `available: () => focusedGraphPane() !== null`, `run: () => { const entry = focusedGraphPane(); if (entry) setGraphMode(entry.state().mode === "esplora" ? "modifica" : "esplora", entry); }`.
     - `id: "shell.graph.path"`, `title: "grafo.cmd.path"`, `description: "grafo.cmd.path.desc"`, `layer: "global"`, `available: () => Boolean(graphPaneOf(layout.focus)?.note() ?? activeDoc())`, `run: () => { const from = graphPaneOf(layout.focus)?.note() ?? activeDoc(); void askPath(from).then((path) => { if (path) showGraph(); }); }` (fedele a `palette.js:46` del simulatore: `pathAsk(null, true)`, che parte dalla nota del grafo se il grafo ha il fuoco, altrimenti dalla nota aperta `activeDoc()` di `state/layout.ts:228`, e mostra il grafo grande quando la strada viene accesa).
4. **Le prove.**
   - `graph-show.test.ts`: grafo già montato → mette a fuoco il suo riquadro senza chiamare `launchCommand`; due riquadri senza grafo → mette a fuoco l'altro e chiama `launchCommand("graph.open")`; un riquadro solo → `split(..., "row")` + `launchCommand("graph.open")`; grafo già nascosto altrove → lo split rimasto vuoto viene chiuso con `closePane`; componente grafo spento (`launchCommand` rende `false`) → lo split vuoto si chiude, il fuoco torna a `origin` e rende `false`.
   - `graph-commands.test.ts`: `shell.graph.mode` non è `available` senza grafo montato; con un grafo in `"esplora"` ha `grafo.cmd.edit.desc` e chiama `setGraphMode("modifica")`; in `"modifica"` ha `grafo.cmd.explore.desc` e torna a `"esplora"`; `shell.graph.path` usa `pane.note()` se il grafo ha il fuoco e `activeDoc()` altrimenti, e chiama `showGraph()` solo quando `askPath` rende una strada; `lifetime.close()` toglie entrambi i comandi.
Dal prototipo: `vicini.js` 314–319 (`gpShow`), simulatore completo `palette.js:46` («Grafo: strada verso…»).
Casi limite:
- Componente `fub.graph` spento dall'utente nelle Impostazioni: `launchCommand("graph.open")` rende `false`, nessuno split vuoto resta aperto.
- Nessuna nota aperta e nessun grafo a fuoco: `shell.graph.path` ha `available() === false`; se invocato comunque, `askPath(null)` mostra l'avviso «Apri prima una nota…» e non chiama `showGraph()`.
- Cambio rapido di fuoco mentre `askPath` è aperto: `askPath` usa già `Race` (T4) e se annullato rende `null`, quindi `showGraph()` non parte.
Fatto quando:
- `cargo nextest run -p fub-host` passa (tutti i test di `shell_keys_mirror.rs`).
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-show.test.ts src/panels/graph-commands.test.ts` passa.
- `git grep -n '"graph"' -- apps/client/src/panels/graph-show.ts apps/client/src/panels/graph-commands.ts` non trova niente.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T16 · Il pannello del grafo locale e la linea di metro

Perché: porta nella barra destra il grafo locale ad anelli della cornice (`fub:graph-local`), con planata fluida al cambio di nota, etichette senza sovrapposizioni, navigazione da tastiera e la linea di metro della strada più corta. Qui entra in funzione il punto B di «Quando si può andare su main».
Tocca:
- `apps/client/src/grafo/vicini/anim.ts` (nuovo)
- `apps/client/src/panels/graph-local-labels.ts` (nuovo)
- `apps/client/src/panels/graph-local.ts` (nuovo)
- `apps/client/src/panels/graph-local.test.ts` (nuovo)
- `apps/client/src/panels/graph.ts` (solo in `mountGraph`: collega `mountLocalGraph(lifetime)` e `mountGraphCommands(lifetime)`)
- `apps/client/src/theme/scrittoio/skin/graph-vicini.css` (nuovo)
- `apps/client/src/theme/scrittoio/anatomia/graph-vicini.ts` (nuovo)
- `apps/client/src/theme/scrittoio/skin/order.ts`
- `apps/client/src/theme/scrittoio/anatomia.ts`
- `apps/client/src/theme/scrittoio/structure/graph.css` (accoda le due dichiarazioni rifiutate dalla pelle)
- `crates/fub-features/tests/graph_has_two_halves.rs` (aggiunge i test gemelli di `graph.local`)
- i derivati di `npm run theme:generate`: `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`, `apps/client/theme/author/contract.json`, `apps/client/theme/author/README.md`, `apps/client/theme/author/sample/skin.css`
Non toccare:
- `apps/client/src/desktop-shell.ts` (1547 righe, non cresce): il montaggio passa da `mountGraph`.
- `apps/client/src/ui/node.ts` e `apps/client/src/ui/custom.ts`: si usano come sono.
- `apps/client/src/theme/scrittoio/skin/graph.css`: `.gp-pill` la porta T20.
- `PLAN-ui/vicini.css` 5–6 (`.box[data-box="vicini"]`) e `PLAN-ui/vicini.js` 21–29 (auto-aggiunta scheda): sono di `piano/cornice-margine`.
Dipende da: T1, T4, T9, T11, T12, T13, T15, dopo T4 di `piano/cornice-finestra`
Cosa fare:
1. **`grafo/vicini/anim.ts` (nuovo)** — porta `lgvAnim`, `lgvEdgeD` e `lgvPaint` (`PLAN-ui/vicini.js` 232–272):
   - Durata 260 ms (uscita 160 ms), curva `1 − (1 − k)^3`, `k` limitato in basso a `0` (`clamp((now - t0) / dur, 0, 1)`) così il primo fotogramma non va mai all'indietro.
   - Con `reducedMotion()` (`theme/reduced-motion.ts`) o `dur === 0`, salta all'arrivo senza `requestAnimationFrame`.
   - `lgvEdgeD(A, B, fw, bw)` disegna l'arco dal bordo di A al bordo di B con le punte nei versi reali (`fw`, `bw`).
   - Restituisce un `cancel()` che annulla `requestAnimationFrame`.
2. **`panels/graph-local-labels.ts` (nuovo)** — porta le etichette (`vicini.js` 176–229):
   - `lgvMeasure`, `lgvCut`, `lgvWrap`, `lgvSides`, `lgvLabelFor`, `lgvLabelTight`, `lgvLabels`, `lgvText`, `lgvLabApply`.
   - Se `document.createElement("canvas").getContext("2d")` dà `null` (`happy-dom`), `lgvMeasure` ripiega su `txt.length * (center ? 7 : 6.5)` senza lanciare.
   - `lgvText` crea i `<tspan>` con `document.createElementNS("http://www.w3.org/2000/svg", "tspan")` e `textContent`, mai `innerHTML`.
   - `lgvLabApply` commuta la classe `on` su `s.t` (uguale a `.lgv-l.on` del prototipo: stesso strato `"cornice"` di `base-bar`, nessun conflitto di anatomia).
3. **`panels/graph-local.ts` (nuovo)** — il renderer di `"fub:graph-local"`:
   - Dichiara `export const GRAPH_LOCAL_NS = "fub:graph-local";` e le costanti di protocollo `"open"`, `"doc"`, `"depth"`, `"direction"`, più gli accessi ai campi del payload (`seed`, `total`, `nodes`, `via`, `fw`, `bw`, `groups` tramite `readWalk` di T4). **Non** scrivere mai il letterale `"graph.local"` in questo file (`graph_has_two_halves.rs`).
   - `export function mountLocalGraph(lifetime: Lifetime): void`: registra `useGrafoIcons()` (teardown in `lifetime`) e `registerCustomRenderer(GRAPH_LOCAL_NS, renderLocalGraph)`.
   - **Parcheggio a microtask** (verifica su `ui/node.ts:509–524` e `1409–1440`):
     - `ui/node.ts` chiama il nuovo `renderLocalGraph` su un `div.ui-custom` ancora staccato prima di chiamare il disposer del vecchio.
     - `renderLocalGraph(host, payload, onAction)` pianifica l'attacco in `queueMicrotask`: se nel frattempo è già stato chiamato il suo disposer, non fa niente. Al risveglio controlla lo scheletro parcheggiato con lo stesso `host.parentElement` (altrimenti il primo parcheggiato, altrimenti ne crea uno nuovo con `lgvMake`); anima la planata (`animate = true`) **solo** se ha ripreso uno scheletro parcheggiato nello stesso giro.
     - Il disposer parcheggia lo scheletro solo se `skeleton.owner === host`, annota `parent = host.parentElement` e pianifica `queueMicrotask(() => queueMicrotask(sweep))`. `sweep` smonta definitivamente (`ResizeObserver.disconnect()`, `anim.cancel()`, chiusura `Lifetime` dello scheletro) ogni scheletro ancora parcheggiato e non reclamato.
   - **Scheletro `.lgv`** (`vicini.js` 66–112, costruito col DOM):
     - `.lgv-ctl`: `.lgv-r` con `<span id="lgv-dl">` («Profondità») + `createSegm` `.lgv-depth` (1, 2, 3 con `aria-label` «1 salto / 2 salti / 3 salti», dopo T4 di `piano/cornice-finestra`); `createSegm` `.lgv-dir` («in uscita» `outbound`, «in entrata» `inbound`, «entrambi» `both`, con `aria-label` «Collegamenti»). Ogni cambio invia `onAction({ action: "depth", payload: { depth } }, [])` o `onAction({ action: "direction", payload: { direction } }, [])`.
     - `.lgv-stage` con `svg.lgv-svg[role=group]` (`g.lgv-rings`, `g.lgv-es`, `g.lgv-ns`, `g.lgv-ls`), osservata da `ResizeObserver` che aggiorna `viewBox` e ridispone con `layoutRings` (T9) senza animazione.
     - `.lgv-foot`: `span.lgv-say[aria-live=polite]` e `button.lgv-go[data-lgv=path]` con `iconEl("grafo-route")`, «Strada verso…» e `attachTooltip`.
     - `.lgv-path[hidden]`.
   - **Tinta per cartella e taglio a 150:**
     - Calcola la classifica delle cartelle su `walk.groups` (numero decrescente, poi nome `localeCompare`): le prime 8 mappano su `var(--gN, var(${GROUP_TOKENS[N-1]}, var(--accent)))`, le altre su `var(--graph-node)`; il seme usa `var(--accent)`. Impostato con `style.setProperty("--lgv-f", …)`.
     - Se `walk.total > walk.d.size - 1`, `.lgv-say` a riposo mostra `t("grafo.local.more", { shown: walk.d.size - 1, total: walk.total })` («Le 150 più vicine di N»).
     - Se `readWalk(payload)` dà `null`: mostra uno stato errore centrato (D4 approvato) con `t("grafo.state.error")` e `.gbtn` `t("grafo.state.retry")`.
   - **Gesti e tastiera** (`vicini.js` 79–111):
     - Clic su `.lgv-n`: `onAction({ action: "open", payload: { doc: id } }, [])`; Ctrl/Cmd+clic: `openDocumentBeside(id, "row")` (`state/document-controller-open.ts:252`); Maiusc+clic: se `id !== walk.seed`, chiama `findPath(walk.seed, id)` + `setPath` (T4, con `Race` e avviso se `miss`).
     - Passaggio / `focusin`: mostra il nome intero con `lgvTmp` e aggiorna `.lgv-say` (pezzi separati da ` · ` in `<span class="lgv-nw">` via DOM).
     - Tastiera su `svg.lgv-svg`: `tabindex="0"` su un solo nodo (`lgvRove`), frecce al vicino nella direzione (`along > 2`, `along + off * 2.2`), `Home` al seme, `Invio`/`Spazio` aprono (Ctrl accanto, Maiusc+Invio strada).
   - **Linea di metro della strada** (`vicini.js` 118–121, 417–425):
     - Si iscrive a `onPathChange` (T4). Quando `currentPath()` non è `null`: nasconde `.lgv-ctl`, `.lgv-stage`, `.lgv-foot` e mostra `.lgv-path` costruita col DOM: `.lgv-ph` («Strada più corta», «N passi», `button.lgv-x[data-lgv=x]` con `close`), `ol.lgv-metro > li.lgv-st(.here)(.end) > button[data-lgv-go][aria-current=location?]` (`i.lgv-dot`, `span.lgv-t`, `<small>` «sei qui», `--lgv-f` dalla stessa classifica o `var(--graph-node)`), segni `↓` / `↑` / `↕` in `.lgv-hop`, e `button.lgv-show[data-lgv=show]` con `graph` e «Mostra nel grafo» (chiama `showGraph()`, T15).
     - Clic su `[data-lgv=path]` chiama `askPath(walk.seed)` (T4); se restituisce una strada, sposta il fuoco sul primo `[data-lgv-go]`.
     - `Esc` o clic su `[data-lgv=x]` chiama `clearPath()` e rimette il fuoco su `.lgv-go`.
   - **Collegamento in `panels/graph.ts`:** in `mountGraph(lifetime)` aggiungi solo due righe: `mountLocalGraph(lifetime);` e `mountGraphCommands(lifetime);`.
4. **CSS e anatomia.**
   - `skin/graph-vicini.css` (nuovo): `PLAN-ui/vicini.css` righe 7–64 e 74–84 (escluse 5–6 del margine, 65–73 `.gp-pill` e riga 83 `.gp-pill` nei colori forzati che vanno in T20). Token con riserva (`var(--slip, var(--bg-panel))`, `var(--duration-state, 90ms)`). Moto ridotto: `:root[data-motion="reduced"] .lgv-l, :root[data-motion="reduced"] .lgv-h { transition: none; }` più `@media (prefers-reduced-motion: reduce)`.
   - `structure/graph.css`: accoda `.lgv-l { paint-order: stroke; }` (`vicini.css` 30) e `@media (forced-colors: active) { .lgv-d { forced-color-adjust: none; } }` (`vicini.css` 79).
   - `anatomia/graph-vicini.ts` (nuovo): `part: "graph-vicini"`, `layer: "cornice"`, tutti gli hook di `skin/graph-vicini.css` (`lgv`, `lgv-ctl`, `lgv-r`, `segm`, `lgv-dir`, `lgv-stage`, `lgv-svg`, `lgv-rings`, `lgv-e`, `lgv-n`, `lgv-d`, `lgv-c`, `lgv-h`, `lgv-l`, `on`, `lgv-lc`, `lgv-lt`, `lgv-foot`, `lgv-say`, `lgv-nw`, `lgv-go`, `lgv-show`, `lgv-path`, `lgv-ph`, `lgv-x`, `lgv-metro`, `lgv-st`, `lgv-dot`, `end`, `lgv-t`, `here`, `lgv-hop`). Registra `"graph-vicini"` in `skin/order.ts` dopo `"graph-bench"` e `GRAPH_VICINI` in `anatomia.ts`. Poi `npm run theme:generate && npm run theme:verify`.
5. **Test gemelli in `crates/fub-features/tests/graph_has_two_halves.rs`.**
   - Importa `GRAPH_LOCAL_NS, GRAPH_LOCAL_VIEW` da `fub_features::graph`.
   - Aggiunge helper che leggono il provider locale (`src/graph.rs` + `src/graph/local.rs`) e la metà shell (`apps/client/src/panels/graph-local.ts` + `apps/client/src/grafo/vicini/walk.ts`).
   - Verifica: `panels/graph-local.ts` contiene `"fub:graph-local"` e **non** contiene `"graph.local"`; `GRAPH_LOCAL_NS` compare come letterale una volta sola nel provider; tutti i letterali di protocollo (`open`, `doc`, `depth`, `direction`, `seed`, `total`, `nodes`, `via`, `fw`, `bw`, `groups`) compaiono su entrambi i lati.
6. **Le prove (`panels/graph-local.test.ts`):**
   - rendering SVG con anelli, nodi e archi orientati (`fw`/`bw`);
   - cambio profondità e verso chiama `onAction` con `{ depth }` e `{ direction }`;
   - clic apre con `onAction(open)`, Ctrl+clic chiama `openDocumentBeside`, Maiusc+clic calcola e accende la strada;
   - frecce, `Home` e `Invio` sulla tastiera;
   - parcheggio a microtask: rimontaggio su un secondo `host` con lo stesso `parentElement` riusa lo stesso `.lgv`; smontaggio definitivo pulisce `ResizeObserver` e `rAF`;
   - taglio a 150 (`total: 200`, 150 nodi) mostra «Le 150 più vicine di 200»;
   - linea di metro con `setPath`: nasconde il palco, mostra stazioni e «sei qui», «Mostra nel grafo» chiama `showGraph()`, `Esc` chiama `clearPath()` e rimette il fuoco su `.lgv-go`.
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| scheletro, gesti, tastiera, linea di metro | `vicini.js` 66–173, 274–288, 417–425 | `panels/graph-local.ts` |
| etichette del grafo locale | `vicini.js` 176–229 | `panels/graph-local-labels.ts` |
| planata e disegno archi | `vicini.js` 232–272 | `grafo/vicini/anim.ts` |
| CSS del grafo locale e del metro | `vicini.css` 7–64, 74–84 (tranne 65–73 e 83) | `skin/graph-vicini.css`, `structure/graph.css` |

Casi limite:
- Payload di un seme senza vicini: un nodo solo al centro, nessun arco, `.lgv-say` dice «Nessun link in uscita / in entrata / Nessun collegamento».
- Strada accesa che contiene una nota non presente nella visita locale corrente: la metro la disegna comunque con `docTitle(id)` e colore `var(--graph-node)`.
- Cambio lingua a pannello aperto (`onLanguage`): riscrive le etichette dei controlli, `.lgv-say` e la metro.
- Ogni file nuovo resta sotto le 600 righe.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-local.test.ts src/theme/scrittoio/anatomia.test.ts` passa.
- `cargo nextest run -p fub-features --test graph_has_two_halves` passa.
- `npm run theme:verify` passa.
- Confronto col prototipo: ogni regola di `PLAN-ui/vicini.css` 7–64 e 74–84 (escluso `.gp-pill`) compare uguale in `skin/graph-vicini.css` + `structure/graph.css`; le sole differenze sono nella sezione «Differenze».
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T17 · I gesti e gli strumenti del puntatore

Perché: il grafo nuovo ha trascinamento con lancio, pan, rotella al punto, doppio clic, navigazione con le frecce e i sei strumenti di campo di «Modifica» (calamita, soffio, mestolo, fiamma, ghiaccio, onda). Tenerli in moduli loro, separati dal disegno (T8) e dalla barra (T18), permette di provarli senza canvas vero.
Tocca:
- `apps/client/src/grafo/tools.ts` (nuovo)
- `apps/client/src/grafo/gestures.ts` (nuovo)
- `apps/client/src/grafo/gestures.test.ts` (nuovo)
Non toccare:
- `apps/client/src/grafo/tools-spec.ts` (T8), `grafo/chart.ts` (T10), `grafo/paint/`: si importano, non si cambiano.
- `apps/client/src/panels/graph-bar.ts` (T18) e `panels/graph.ts` (T19).
Dipende da: T10
Cosa fare:
1. **`grafo/tools.ts` (nuovo)** — l'azione degli strumenti di «Modifica» sul mondo (`PLAN-ui/graph.js` 483–485):
   - `export function setToolField(state: GraphState, x: number, y: number, down: boolean): void`: converte `(x, y)` in coordinate del mondo con `toWorld` (`grafo/camera.ts`), aggiorna `state.toolAt = { x, y, down }`, e imposta `state.w.tool = down && TOOL_K[state.tool] ? { kind: state.tool, x: wx, y: wy, r: TOOL_R / state.cam.k, k: TOOL_K[state.tool] } : null`.
   - `export function triggerShock(state: GraphState, x: number, y: number): void`: `R = 280 / state.cam.k`, chiama `worldShock(state.w, wx, wy, R * 0.5, 1500)`, accoda `{ x: wx, y: wy, age: 0, r: R }` in `state.ripples` (solo se `!state.reduced` per l'anello visivo).
2. **`grafo/gestures.ts` (nuovo)** — porta `graphWire` (`PLAN-ui/graph.js` 479–541) senza la barra né la legenda:
   - `export interface GestureHost { readonly stage: HTMLElement; readonly chart: GrafoChart; readonly onPathTo?: (index: number) => void; readonly onClearPath?: () => boolean }`.
   - `export function attachGraphGestures(host: GestureHost, lifetime: Lifetime): void`.
   - Registra tutti i listener su `host.stage` con `lifetime.listen` (nessun listener appeso al teardown):
     - `hit(x, y)`: `worldNear(w, wx, wy, 7 / k, (i) => drawR(state, i, nodeStyleOf(state.conf.nodeStyle)) / k)`.
     - `pointermove`: in modalità campo (`mode === "modifica" && tool !== "hand"`), senza `down`, aggiorna `toolAt`, toglie `hover` e fa `chart.kick(0)`. Fuori campo, senza `down`, ignora `pointerType === "touch"` per `hover`, aggiorna `hover` e cursore (`grab` in modifica, `pointer` in esplora), chiama `chart.refreshSay()` e `chart.kick(0)`. Con `down`: aggiorna la coda `track` (ultimi 90 ms); se `down.tool` chiama `setToolField(..., true)` e `chart.kick(0.25)`; altrimenti controlla le soglie `3 px` sul nodo / `4 px` sul vuoto, dà sussulto `wv[i] += 0.35 * WOB.omega * 0.6` e `grabbing`, trascina il nodo (`w.drag = i`, `w.px`, `w.py`, `chart.kick(0.3)`) oppure fa pan (`cam.x/y`, `to = null`, `follow = false`, `panned = true`, `chart.kick(0)`).
     - `pointerdown`: ignora clic su `.glegend, .gp-pill`; tasto centrale (`button === 1`) o `Shift+sinistro` con strumento campo fa pan con `stage.setPointerCapture(e.pointerId)`; ignora altri tasti ≠ 0; in modalità campo cattura il puntatore e lancia `triggerShock` (`wave`) oppure `setToolField(..., true)` + `chart.kick(0.3)`; altrimenti `hit`, cattura il puntatore su `stage` e avvia `track`.
     - `pointerup`: azzera `down` e cursore; se `d.tool` spegne `w.tool` e `chart.kick(0.25)`; se trascinamento di un nodo (`const id = state.meta[d.i]?.id`), azzera `w.drag`: in `"modifica"` chiama `chart.pin(id, true)` e `chart.select(id)`, in `"esplora"` (solo se `!state.reduced`) applica il lancio da `track` (`ms > 8 && now - b[2] < 60`, `× 1000 / k * 0.6`, limite `900`, altrimenti `vx = vy = 0`); su clic fermo: su un nodo in `"modifica"` chiama `chart.select(id)`, in `"esplora"` con `Shift` chiama `host.onPathTo?.(d.i)`, altrimenti `chart.pick(id, e.ctrlKey || e.metaKey)`; sul vuoto azzera `focus` e chiama `chart.select(null)`.
     - `pointercancel`: azzera `down`, `state.down = false`, `w.drag = -1`, `w.tool = null`, cursore vuoto.
     - `pointerleave`: se `!down`, toglie `hover` e `toolAt`, chiama `chart.refreshSay()` e `chart.kick(0)`.
     - `wheel` (`{ passive: false }`): `e.preventDefault()`, zoom attorno al puntatore con `Math.exp(-clamp(e.deltaY, -160, 160) * (e.ctrlKey ? 0.01 : 0.0016))`, `k` stretto in `0.02…3`.
     - `dblclick`: ignora `.glegend, .gp-pill` e strumenti campo; su un nodo in `"modifica"` chiama `chart.pin(state.meta[i].id)`; sul vuoto chiama `chart.fitAll(true)`.
     - `keydown`: frecce (`along > 4`, `along + off * 2.2`; parte dal seme o da `0` se `focus < 0`; centra se fuori margini `60 / 60 / W-60 / H-70`; chiama `chart.refreshSay()` e `chart.kick(0)`), `Enter`/`Space` (`chart.select(id)` in modifica, `Shift+Enter` → `onPathTo(focus)`, altrimenti `chart.pick(id, e.ctrlKey || e.metaKey)`), `p`/`P` in modifica (`chart.pin(id)`), `+`/`=` (`chart.zoomBy(1.25)`), `-` (`chart.zoomBy(0.8)`), `f`/`F`/`0` (`chart.fitAll(true)`), `Escape` (prima toglie `focus` e chiama `chart.select(null)`; se già vuoti chiama `host.onClearPath?.()`). Chiama `preventDefault` e `stopPropagation` sui tasti gestiti.
     - `blur`: se `focus >= 0`, lo azzera e ridisegna.
3. **Le prove (`gestures.test.ts`, `happy-dom` con `GrafoChart` finto):**
   - spostamento < 3 px su un nodo è clic (`pick` in Esplora, `select` in Modifica); ≥ 3 px trascina: in Modifica fissa e seleziona, in Esplora applica la velocità di lancio (spenta col moto ridotto);
   - `Shift+clic` su un nodo in Esplora chiama `onPathTo`; `Ctrl+clic` passa `beside = true`;
   - clic dentro `.glegend` o `.gp-pill` è ignorato;
   - `pointercancel` a metà drag libera `w.drag` e `w.tool`;
   - `wheel` chiama `preventDefault` e scala attorno al punto (fattore diverso con `ctrlKey`);
   - strumento `wave` chiama `worldShock` e aggiunge un ripple; strumento `magnet` imposta `w.tool` e lo spegne al `pointerup`; tasto centrale fa pan anche con `magnet`;
   - tastiera: frecce scelgono il vicino giusto, `Enter`, `Shift+Enter`, `P` in Modifica, `+`/`-`/`F`, `Escape` prima deseleziona e al secondo `Escape` chiama `onClearPath`;
   - `lifetime.close()` rimuove ogni listener.
Dal prototipo: `graph.js` 479–541 (`graphWire`, parte della tela).
Casi limite:
- `setPointerCapture` assente o che lancia (test `happy-dom` o puntatore sintetico): incapsulato in un controllo sicuro senza fermare il gesto.
- Grafo con 0 nodi: frecce, doppio clic e clic sul vuoto non lanciano.
- `deltaY` enorme (mouse a rotella libera): stretto a `±160` come nel prototipo.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/grafo/gestures.test.ts` passa con tutti i casi del punto 3.
- `gestures.ts` e `tools.ts` restano sotto le 350 righe ciascuno.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T18 · La barra e la legenda del grafo

Perché: la barra superiore (`.gbar`) e la legenda (`.glegend`) del grafo grande sono la cornice operativa della tela: portata Tutto / Attorno a, salti, filtro al volo e ricerca a Invio (D2), menu «Colora i nodi per» con «Ricerca…» e «Nessuno», menu «Nel grafo» con le righe «Verso» (D3), aggiornamento quando il vault cambia, zoom e legenda cliccabile.
Tocca:
- `apps/client/src/panels/graph-bar.ts` (nuovo)
- `apps/client/src/panels/graph-bar.test.ts` (nuovo)
- `apps/client/src/panels/graph-legend.ts` (nuovo)
- `apps/client/src/panels/graph-legend.test.ts` (nuovo)
Non toccare:
- `apps/client/src/panels/graph.ts`: il montaggio lo fa T19.
- `apps/client/src/i18n/`: tutte le frasi (`grafo.bar.*`, `grafo.color.*`, `grafo.show.*`, `grafo.dir.*`, `grafo.query.*`, `grafo.legend.*`, `grafo.local.none`) sono già in T1.
- `apps/client/src/kit/segm.ts`, `kit/toolbar-keys.ts`, `ui/menu.ts`, `ui/dialogs.ts`: solo import.
Dipende da: T1, T7, T10, dopo T4 di `piano/cornice-finestra`
Cosa fare:
1. **`panels/graph-bar.ts` (nuovo)** — porta `graphBar`, `seedLabel` e i gesti della barra (`PLAN-ui/graph.js` 434–441, 542–552):
   - `export interface GraphBarHost { readonly data: () => GraphPayload; readonly seedDoc: () => string | null; readonly onAction: (action: string, payload: Record<string, unknown>) => void; readonly onFilterInput: (q: string) => void; readonly onShuffle: () => void; readonly onZoom: (factor: number) => void; readonly onFit: () => void; readonly focusStage: () => void }`.
   - `export interface GraphBar { readonly element: HTMLElement; sync(): void; setIndexStale(stale: boolean): void; dispose(): void }`.
   - `export function createGraphBar(host: GraphBarHost, lifetime: Lifetime): GraphBar`.
   - Dichiara le costanti di protocollo della barra (`SEED = "seed"`, `DOC = "doc"`, `DEPTH = "depth"`, `DIRECTION = "direction"`, `GROUP_BY = "group_by"`, `FILTER = "filter"`, `FILTER_KEY = "key"`, `SHOW_ORPHANS = "show_orphans"`, `SHOW_ATTACHMENTS = "show_attachments"`, `SHOW_TAGS = "show_tags"`, `SHOW_MISSING = "show_missing"`, `QUERY = "query"`, `GROUP_QUERIES = "group_queries"`, `REFRESH = "refresh"`): le verifica `graph_has_two_halves.rs` da T19.
   - **DOM (`div.gbar[role=toolbar][aria-label]`)**, costruito con `document.createElement` e `useGrafoIcons()` in `lifetime`:
     - `#g-scope`: `createSegm` (`kit/segm.ts`, dopo T4 di `piano/cornice-finestra`) con scelte `all` («Tutto») e `local` («Attorno a «{note}»», icona `target`, testo in `<span>` troncato; disabilitato se `!data.local && !seedDoc()` con `grafo.local.none`). Scrive `data-v="all"` e `data-v="local"` sui bottoni così `.gbar .segm > button[data-v="local"]` combacia sempre. Il cambio manda `seed` (`{ doc: "" }` o `{ doc: seed }`).
     - `span.gdepth#g-depth` (`hidden = !data.local`): `button.gb[data-g=less]` (`grafo-min`), `output[aria-live=polite]` («N salto / salti»), `button.gb[data-g=more]` (`plus`). Manda `depth` (`{ depth: clamp(depth ± 1, 1, 3) }`).
     - `i.gsep`.
     - `label.gfilter`: icona `search` + `input#g-filter[autocomplete=off][spellcheck=false]`.
       - **Regola D2 (approvata 2026-12-01):** `input` chiama `host.onFilterInput(value)` (accende i nodi al volo); **`Enter`** manda `query` (`{ query: value }`) al provider; **`Escape`** svuota il campo, chiama `onFilterInput("")`, se `data.query !== ""` manda `query: ""` al provider, e chiama `host.focusStage()`. Su `keydown` fa `stopPropagation()`. Se `data.queryInvalid`, imposta `aria-invalid="true"` e `attachTooltip(input, t("grafo.query.invalid"))`.
     - `button.gb[data-g=color][aria-haspopup=menu][aria-expanded=false]`: `grafo-drop`, `<b>` col nome del raggruppamento corrente, `caret-down`. Apre `showContextMenu` (`ui/menu.ts:434`):
       - intestazione «Colora i nodi per» (`heading: true`);
       - scelte `radio`: «Cartella» (`folder`), «Tag» (`tag`), **«Ricerca…»** (`query`, D3 approvato: apre `promptText` di `ui/dialogs.ts:109` col valore `data.groupQueries.join("; ")` e segnaposto `grafo.color.queries_placeholder`; confermato, manda `group_queries` con la lista spezzata per `;` e `group_by: "query"`), «Nessuno» (`none`).
     - `button.gb[data-g=show][aria-haspopup=menu][aria-expanded=false]`: `eye`, `caret-down`. Apre `showContextMenu`:
       - intestazione «Nel grafo» (`heading: true`);
       - interruttori `checkbox` con `keep: true`: «Note isolate» (`show_orphans`), «Allegati» (`show_attachments`), «Tag» (`show_tags`), «Note che non ci sono ancora» (`show_missing`);
       - **se `data.local` è attivo (D3 approvato):** separatore e gruppo «Verso» (`heading: true`) con tre `radio`: «In uscita» (`outbound`), «In entrata» (`inbound`), «Entrambi» (`both`) che mandano `direction`;
       - separatore e «Rimetti in ordine» (`icon: "grafo-restore"`, `run: host.onShuffle`).
     - `button.gb[data-g=refresh]` (`hidden = true` finché `setIndexStale(true)`): al clic manda `refresh` (`{}`).
     - `span.grow`, `button.gb[data-g=out]` (`grafo-min`, `onZoom(1 / 1.3)`), `button.gb[data-g=in]` (`plus`, `onZoom(1.3)`), `button.gb[data-g=fit]` (`grafo-fit`, `onFit()`).
   - Navigazione con le frecce tramite `rovingToolbar(bar, '.gb:not([hidden]), .segm > button[aria-checked="true"]', lifetime)` (`kit/toolbar-keys.ts:76`). Tutti i suggerimenti con `attachTooltip` (`ui/tooltip.ts:34`).
2. **`panels/graph-legend.ts` (nuovo)** — porta `graphLegend` (`graph.js` 422–426 e 553):
   - `export interface GraphLegend { readonly element: HTMLElement; render(names: readonly string[], counts: readonly number[], only: number | null): void; dispose(): void }`.
   - `export function createGraphLegend(onToggle: (index: number) => void, lifetime: Lifetime): GraphLegend`.
   - Costruisce `div.glegend[role=group][aria-label]`. Per ogni gruppo con `counts[i] > 0`, crea `button[type=button][data-leg=i][aria-pressed]`, imposta `style.setProperty("--c", \`var(--g${i + 1}, var(${GROUP_TOKENS[i]}, var(--accent)))\`)` (mai attributo `style` inline), `data-dim` quando `only !== null && only !== i`, `<i>`, testo nome (`"/"` per radice vuota) e `<small>` formattato con `Intl.NumberFormat(resolvedLanguage())`. Se nessun gruppo ha nodi, `element.hidden = true`. Al clic chiama `onToggle(i)`.
3. **Le prove.**
   - `graph-bar.test.ts`:
     - portata Tutto ↔ Attorno a manda `seed` e mostra/nasconde `#g-depth`; senza nota né seme «Attorno a» è disabilitato;
     - più/meno salti manda `depth` stretto fra 1 e 3;
     - `input` nel filtro chiama `onFilterInput`, `Enter` manda `query`, `Escape` svuota, azzera la `query` se attiva e chiama `focusStage`; `queryInvalid` mette `aria-invalid="true"`;
     - menu «Colora i nodi per» manda `folder`, `tag`, `none`, e «Ricerca…» apre `promptText`, spezza per `;` e manda `group_queries` + `group_by: "query"`;
     - menu «Nel grafo» manda `filter` con `keep: true`, mostra le tre righe «Verso» solo con `data.local` attivo, e «Rimetti in ordine» chiama `onShuffle`;
     - `setIndexStale(true)` mostra `[data-g=refresh]` che manda `refresh`;
     - zoom e `fit` chiamano i callback.
   - `graph-legend.test.ts`:
     - disegna i gruppi con `--c` via CSSOM e `aria-pressed`;
     - clic su un gruppo chiama `onToggle`;
     - `only !== null` mette `data-dim` sugli altri;
     - gruppi con conteggio 0 nascosti; lista vuota mette `hidden = true`.
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| barra e menu (`graphBar`, `seedLabel`, clic) | `graph.js` 434–441, 542–552 | `panels/graph-bar.ts` |
| legenda (`graphLegend`, clic) | `graph.js` 422–426, 553 | `panels/graph-legend.ts` |

Casi limite:
- Prompt «Ricerca…» annullato dall'utente (`promptText` rende `null`): nessuna azione mandata al provider.
- Titolo della nota seme lunghissimo: `<span>` dentro `#g-scope [data-v="local"]` tronca con `text-overflow: ellipsis` come nel prototipo (`graph.css` 8).
- Cambio lingua a caldo (`sync()`): aggiorna etichette, `aria-label`, `output` dei salti, segnaposto del filtro e intestazione della legenda.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph-bar.test.ts src/panels/graph-legend.test.ts` passa con tutti i casi del punto 3.
- `graph-bar.ts` resta sotto le 450 righe e `graph-legend.ts` sotto le 150 righe.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T19 · Il grafo nuovo in `panels/graph.ts`, la pelle e il banco di scala

Perché: collega insieme tutti i moduli costruiti fin qui (motore, disegno, etichette, barra, legenda, gesti, plancia dal vivo) sostituendo il vecchio renderer in `panels/graph.ts`, riscrive `skin/graph.css` e riallinea il banco di scala `bench/graph-scale.mjs`. Qui il grafo grande nuovo si vede e si misura a 2 000 e 10 000 nodi (ricorda: non andare su `main` prima dell'ondata 8, T20 + T21).
Tocca:
- `apps/client/src/panels/graph.ts`
- `apps/client/src/panels/graph.test.ts`
- `apps/client/src/shells/scrittoio/frame/hints-row.ts`
- `apps/client/src/shells/scrittoio/frame/hints-row.test.ts`
- `apps/client/src/theme/scrittoio/skin/graph.css`
- `apps/client/src/theme/scrittoio/anatomia/graph.ts`
- `apps/client/src/theme/scrittoio/structure/graph.css`
- `apps/client/src/theme/scrittoio/structure/foundation.css` (commento riga 103 `grafo/warmup.ts` e rimozione di `.graph-main:focus-visible` righe 193–196)
- `apps/client/src/theme/scrittoio/file-paper.test.ts` (riga 102: toglie `.graph-main:focus-visible`)
- `crates/fub-features/tests/graph_has_two_halves.rs`
- `apps/client/bench/graph-scale.mjs`
- `docs/product/search-links-and-graph.md`
- i derivati di `npm run theme:generate`: `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`, `apps/client/theme/author/contract.json`, `apps/client/theme/author/README.md`, `apps/client/theme/author/sample/skin.css`
Non toccare:
- `apps/client/src/graph/` e `apps/client/src/i18n/catalog-*-esplora.ts`: li toglie T21.
- `apps/client/src/grafo/path-view.ts` e `.gp-pill`: li aggiunge T20.
- `apps/client/src/desktop-shell.ts`: `mountGraph(lifetime)` mantiene la stessa firma.
- `apps/client/bench/scene/shell-cornice.mjs`: la scena `graph` (riga 428) deve restare verde senza modifiche grazie a `canvas.graph-main` e `details.graph-list` / `summary.graph-list-summary`.
Dipende da: T10, T11, T14, T15, T16, T17, T18
Cosa fare:
1. **Supporto a `keys: []` in `shells/scrittoio/frame/hints-row.ts`.**
   - Oggi `resolveHints` (`hints-row.ts:115–116`) scarta le voci con `item.keys.length === 0` (`if (fresh.length === 0 ...) continue`), e `drawParts` (riga 142) mette sempre uno spazio davanti a `say`.
   - Quando `"keys" in item` e `item.keys.length === 0`: se `item.say !== ""`, aggiungi `{ keys: [], say: item.say }` e prosegui; in `drawParts`, aggiungi `" "` solo se `part.keys.length > 0`.
   - Aggiungi una prova in `hints-row.test.ts` che verifica una voce `{ keys: [], say: "Benvenuto · 4 collegamenti" }`: viene resa senza `<kbd>` e senza spazio iniziale.
2. **Riscrittura di `apps/client/src/panels/graph.ts` (resta sotto le 600 righe).**
   - **`mountGraph(lifetime)`:** mantiene `on("active-doc", …)` per `lastDocument`, registra `GRAPH_NS` (`"fub:graph"`), mantiene `mountLocalGraph(lifetime)` e `mountGraphCommands(lifetime)` (aggiunti da T16), e aggiorna il warmup lazy da `import("../graph/lazy")` a `import("../grafo/lazy")`.
   - **Esportazione di ispezione per il banco (T23):** `export function activeGraphChart(): GrafoChart | null` restituisce il `GrafoChart` del riquadro del grafo a fuoco (se montato), senza scrivere niente su `window` nel codice di produzione.
   - **Albero DOM di `renderGraph(host, payload, onAction)`**, fedele a `graphMount` (`PLAN-ui/graph.js:446`):
     - `const data = readGraphPayload(payload);` (`grafo/payload.ts`, T10) e `const conf = loadConf();` (`grafo/config.ts`, T6).
     - `div.graph[data-mode="esplora"][data-cur="hand"]` con dentro:
       - `bar.element` (`createGraphBar`, T18);
       - `div.gbody` con `div.gstage[tabindex=0][role=application][aria-label]` (dentro: `legend.element` di T18, `div.gmeter[aria-hidden=true][hidden]`, e il nodo di stato centrato `.graph-state` per caricamento / vuoto / errore D4) più il posto per `aside.gbench` (attaccato da `createBenchLive` quando arriva il motore).
     - Sotto `.gbody` (fuori dal hit-testing della tela): la regione viva nascosta visivamente (`div.graph-status[role=status][aria-live=polite]`) e `<details class="graph-list">` chiuso di serie con `summary.graph-list-summary`, `ul.graph-list-items` paginata a 50 nodi e classi `.graph-list-open` / `.graph-list-empty` / `.graph-list-page` / `.graph-list-info` / `.graph-list-more` (scelta D3 approvata; stessi selettori di oggi così `shell-cornice.mjs:434` passa). La linea del tempo (`.graph-timeline`) è tolta (D3).
     - Tutti i testi vengono dalle chiavi `grafo.*` di T1 (nessuna chiave `graph.*` vecchia).
   - **Caricamento lazy del motore e stati D4 (approvato 2026-12-01):**
     - Finché `import("../grafo/lazy")` è in volo, `stage.setAttribute("aria-busy", "true")` e `.graph-state` centrato mostra `t("grafo.state.loading")`.
     - Se l'import fallisce (`failEngine`), toglie `aria-busy`, mostra `.graph-state` centrato con `t("grafo.state.error")` e un `button.gbtn` `t("grafo.state.retry")` che rilancia il caricamento (con `Race`, mai un retry automatico) e chiama `notify(errorText(error), "guasto")`.
     - Quando il grafo ha 0 nodi, `.graph-state` centrato mostra `t("grafo.empty")` (senza bloccare tastiera né resize).
   - **Collegamento a `GrafoChart`, `BenchLive`, `GraphPaneEntry`, `HintSource`, `Gestures`:**
     - Registra `pane = registerGraphPane(root, { setMode: (m) => live?.setMode(m), note: () => selectedOrFocusedOrSeedNote() })` (T7; `note()` segue `graphNote` del simulatore `graph.js:45`: nodo selezionato se è una nota, se no nodo a fuoco se è una nota, se no `data.local?.seed ?? lastDocument`). Su `pointerdown` e `focusin` su `root` chiama `pane.touch()`.
     - Apre `hints = openHintSource(() => currentSay ? { id: "grafo", items: [{ keys: [], say: currentSay }] } : null)` (`editors/core/hints.ts`); a ogni `events.say(text)` aggiorna `currentSay`, la regione viva `.graph-status`, `pane.update({ say: text })` e `hints.changed(true)`.
     - All'arrivo di `grafo/lazy`: chiama `engine.noteGraphOpened()`, crea `chart = engine.createGrafoChart({ conf, layout: rememberedLayout, events })` (in cui `events` inoltra a `live?.meter(m)`, `live?.phase(p)`, `live?.sync()`, `pane.update({ count })`, `legend.render(...)`, `say`, `drawList`, `openNode`), chiama `chart.mount(stage)`, `chart.setData(data)`, `chart.setSeed(data.local?.seed ?? lastDocument)`, `chart.setOpen(openDocuments())`; poi crea `live = createBenchLive({ root, stage, meter, chart, pane, conf, open: openDoc, lifetime })` (T14), appende `live.element` in `.gbody`, e collega `attachGraphGestures({ stage, chart }, lifetime)` (T17).
     - `openNode(node, beside)`: nota `fake` → `notify` («È una nota di prova…»); `tag` → `onAction({ action: OPEN, payload: { [TAG]: node.id.slice(1) } }, [])`; `ghost` → `openWikilink(node.id)` (con `catch` → `notify`); `file` → `notify` (««X» è un allegato.»); `note` → se `beside` chiama `openDocumentBeside(node.id, "row")`, altrimenti `onAction({ action: OPEN, payload: { [DOC]: node.id } }, [])`.
     - Ascolta `on("layout", () => chart?.setOpen(openDocuments()))`, `on("active-doc", …)` (aggiorna `seed` e `bar.sync()`), `onEvent("index_updated", () => bar.setIndexStale(true))` e `onLanguage(() => { … })`.
     - **Teardown:** segna `disposed = true`, salva `rememberedLayout = chart?.snapshot() ?? rememberedLayout`, chiama `chart?.unmount()`, chiude `lifetime` (che smonta `live`, gesti, barra, legenda, `hints`, `pane` e tutti gli ascoltatori) e ripristina gli stili di `host`.
3. **CSS, struttura e anatomia.**
   - **`skin/graph.css`** (riscritto):
     - Mantiene `.tab-view .tab-name { font-style: italic; }` (per la testata, fino a `piano/cornice-finestra`).
     - Porta `PLAN-ui/graph.css` 1–35 e 111–114 uguali (`.graph`, `.gbar`, `.gbar .segm` contesto 4–9, `.gb`, `.gsep`, `.gfilter`, `.gdepth`, `.gbody`, `.gstage`, `.gstage canvas`, `.gstage:focus-visible::after`, `.glegend`, `@container graph (max-width: 560px)`, `.gmeter`, `.graph[data-mode="modifica"] .glegend`, `.graph[data-cur]:not([data-cur="hand"]) .gstage`), coi token a riserva (`var(--duration-state, 90ms)`, ecc.).
     - Aggiunge `.graph-state` (stato centrato dentro `.gstage` con flex column, gap, `color: var(--muted)`, `pointer-events: none` eccetto `.gbtn` dentro di lui) e mantiene `.graph-status` (nascosta visivamente stile `sr-only`, leggibile ai lettori di schermo) e le regole di `.graph-list*` (righe 652–751 del vecchio `skin/graph.css`, ripulite da tutto il resto).
   - **`structure/graph.css`:** accoda `.graph { container: graph / inline-size; }` (`graph.css` 2) e `.gstage { touch-action: none; }` (`graph.css` 25).
   - **`structure/foundation.css` e `file-paper.test.ts`:** in `foundation.css` aggiorna il commento di riga 103 (`grafo/warmup.ts`) e toglie `.graph-main:focus-visible` (righe 193–196: resta `.pane-preview:focus-visible`, perché nel grafo nuovo il fuoco è su `.gstage`, che disegna `.gstage:focus-visible::after`). In `file-paper.test.ts:102` aggiorna l'array a `[".pane-preview:focus-visible"]`.
   - **`anatomia/graph.ts`:** riscritto con `part: "graph"`, `layer: "cornice"`, e gli hook esatti di `skin/graph.css` (`tab-view`, `tab-name`, `graph`, `gbar`, `segm`, `thumb`, `grow`, `gb`, `gsep`, `gfilter`, `gdepth`, `gbody`, `gstage`, `glegend`, `gmeter`, `graph-state`, `graph-status`, `graph-list`, `graph-list-summary`, `graph-list-items`, `graph-list-open`, `graph-list-empty`, `graph-list-page`, `graph-list-info`, `graph-list-more`).
   - Lancia `npm run theme:generate && npm run theme:verify`.
4. **Test gemelli (`crates/fub-features/tests/graph_has_two_halves.rs`).**
   - Aggiorna `metadata_shell()` perché concateni `apps/client/src/panels/graph.ts`, `apps/client/src/panels/graph-bar.ts` e `apps/client/src/grafo/payload.ts` (le costanti della barra e la lettura del payload vivono ora lì).
   - Aggiunge `("assets", "o.assets")` alla lista di `the_keys_of_the_payload_is_agree_between_the_two_ends`.
5. **Riallineamento di `apps/client/bench/graph-scale.mjs` e misura a 2 000 / 10 000 nodi.**
   - `graphOwned` (riga 78): `target.closest(".graph, canvas.graph-main, canvas.graph-bg, .gstage, .gbench")`.
   - `moduleOwned` (riga 81): riconosce `src/grafo/` e `src/panels/graph(?:-[a-z-]+)?\.ts` (aggiorna anche la descrizione di `report.resources.scope` a riga 424).
   - `setPointerCapture` (riga 190): `this.matches?.("canvas.graph-main, canvas.graph-bg, .gstage")`.
   - Aggiunge un piccolo aiuto `setGraphEditMode(page, open)`: se `Boolean(document.querySelector("aside.gbench:not([hidden])")) !== open`, preme `Control+Shift+P`, scrive `"Grafo: Esplora o Modifica"` in `.palette-input, .launcher-input`, preme `Enter` e aspetta che `aside.gbench` diventi visibile (`open`) o nascosto (`!open`).
   - `warmFrameSample(page, sample)`: apre «Modifica» con `setGraphEditMode(page, true)`, aspetta `[data-gact="warm"]`, arma `window.__graphScaleProbe.startFrames(...)` e clicca `[data-gact="warm"]` nella stessa chiamata (fedele a `docs/product/performance-budget.md`). Nelle finestre soak, subito dopo `stopFrames()` e **prima** di `waitIdle()`, chiama `setGraphEditMode(page, false)` così `benchLoop` ferma il suo `rAF` e `waitIdle` misura la quiete del grafo vero.
   - Esegui in coda (`nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh`, sulla tua porta) `npm run bench:graph-scale -- --nodes=2000 --seed=6 --cycles=3 --soak-windows=1` e `--nodes=10000 --seed=6 --cycles=1 --soak-windows=16` e scrivi i numeri nella PR (se la fluidità a 10 000 è peggiore dei numeri di `docs/product/performance-budget.md`, annota il risultato nel `Registro` di `DECISIONS.md` e segnala una issue).
6. **Prove (`panels/graph.test.ts`) e documentazione.**
   - Riscrivi `panels/graph.test.ts` sul renderer nuovo (mock di `../grafo/lazy`): ciclo di vita e teardown (nessun listener o timer appeso, `rememberedLayout` salvato), stati caricamento / vuoto / errore con «Riprova», `registerGraphPane` (`setMode`, `note()`, `touch`), `openHintSource` + `.graph-status`, lista accessibile paginata a 50, click su nota / Ctrl+click / tag / ghost / fake, `index_updated` che mostra `[data-g=refresh]`, cambio lingua.
   - Aggiorna `docs/product/search-links-and-graph.md` § Graph View sostituendo i paragrafi del vecchio motore 2.0 e della linea del tempo con il motore portato, i sei preset/aspetti, i tre stili dei nodi, la memoria etichette, la plancia Modifica, gli strumenti e i gesti. Verifica `node .github/scripts/check-doc-size.mjs` (≤ 450 righe).
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| montaggio e stati della vista (`graphMount`, `graphOpen`, `graphClose`) | `graph.js` 427–433, 442–460 | `panels/graph.ts` |
| CSS del vassoio, barra, tela, legenda, `.gmeter`, cursore | `graph.css` 1–35, 111–114 | `skin/graph.css`, `structure/graph.css` |

Casi limite:
- Smontaggio mentre `import("../grafo/lazy")` è ancora in volo: `disposed` è vero, il motore arrivato dopo non monta niente e non lascia `rAF`.
- Errore dell'import e clic su «Riprova»: riparte un tentativo pulito; se riesce, `.graph-state` sparisce e il grafo si monta.
- `bench:graph-scale` chiude il grafo e verifica `deltaByKind === 0`: ogni listener di barra, legenda, gesti, plancia e `ResizeObserver`/`MutationObserver` deve chiudersi al teardown.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/panels/graph.test.ts src/shells/scrittoio/frame/hints-row.test.ts src/theme/scrittoio/anatomia.test.ts src/theme/scrittoio/file-paper.test.ts` passa.
- `cargo nextest run -p fub-features --test graph_has_two_halves` passa.
- `npm run theme:verify` e `node .github/scripts/check-doc-size.mjs` passano.
- `bench/graph-scale.mjs` passa a 2 000 e 10 000 nodi (risorse a 0, heap stabile), con i numeri riportati nella PR.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T20 · La strada più corta nel grafo grande

Perché: quando la persona accende una strada (dal grafo locale con «Mostra nel grafo», dalla palette con «Grafo: strada verso…», o con Maiusc+clic / Maiusc+Invio su un nodo), il grafo grande accende i nodi della strada spegnendo gli altri, anima il percorso da A verso B, inquadra i nodi della strada e mostra la pillola in alto `.gp-pill`.
Tocca:
- `apps/client/src/grafo/path-view.ts` (nuovo)
- `apps/client/src/grafo/path-view.test.ts` (nuovo)
- `apps/client/src/panels/graph.ts`
- `apps/client/src/theme/scrittoio/skin/graph.css`
- `apps/client/src/theme/scrittoio/anatomia/graph.ts`
- `docs/product/search-links-and-graph.md`
- i derivati di `npm run theme:generate`: `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`, `apps/client/theme/author/contract.json`, `apps/client/theme/author/README.md`, `apps/client/theme/author/sample/skin.css`
Non toccare:
- `apps/client/src/graph/` e `apps/client/src/i18n/catalog-*-esplora.ts`: sono di T21 nella stessa ondata.
- `apps/client/src/grafo/paint/draw.ts` e `grafo/camera.ts`: leggono già `PathLayer` (T8, T10).
- `apps/client/src/grafo/path.ts`: si importa (`currentPath`, `onPathChange`, `findPath`, `setPath`, `clearPath`), non si cambia.
Dipende da: T4, T15, T19
Cosa fare:
1. **`apps/client/src/grafo/path-view.ts` (nuovo)** — porta `vicini.js` 321–399:
   - `export interface PathViewOptions { readonly stage: HTMLElement; readonly chart: GrafoChart; readonly isLocalScope: () => boolean; readonly switchToAllScope: () => void; readonly seedNote: () => string | null; readonly lifetime: Lifetime }`.
   - `export interface PathView { readonly layer: PathLayer; pathTo(index: number): void; clear(): boolean; onRebuild(): void }`.
   - `export function createPathView(options: PathViewOptions): PathView`.
   - **`layer: PathLayer` (interfaccia di T8):**
     - `ix()` (`gpIx`, 321–329): calcola `ix`, `set`, `end` e `edges` (solo archi `!w.soft[e]`), memorizzandoli per `(path, state.w)`; rende `null` se un nodo manca nel mondo corrente.
     - `bounds(ix)` (`gpBounds`, 341–347): riquadro dei nodi della strada con margine `w.r[i] + 30` (`+ 18` in basso) e minimi `(W - 150) / 1.15`, `(H - 150) / 1.15`.
     - `draw(c, C, ew, hs, batch, sway, gfx, now, rm)` (`gpDraw`, 349–369): cresce da A verso B in `180 * L + 260` ms (`T = 1` con `rm`), suddivisione de Casteljau sulla curva di `edgeGeom`, alone `0.2 * al` largo `ew * 2 + 6`, tratto pieno `ew * 2.1`, punta `arrowHead(..., hs * 1.15)` con `u >= 0.999 && len > 30`; rende `T < 1`.
     - `rings(c, st)` (`gpRings`, 371–375): anello esterno `rr[i] + 6`, `lineWidth = 2`, `C.accent` sui due capi (`end`).
   - **Applicazione e cambio portata (`gpApply`, `gpScopeAll`, 330–340):**
     - Si iscrive a `onPathChange` (teardown in `lifetime`). Quando la strada cambia o in `onRebuild()` dopo un nuovo payload:
       - se `!currentPath()` rimuove `.gp-pill`, sporca le etichette e chiama `chart.kick(0)`;
       - se un nodo della strada manca e `isLocalScope()` è vero, chiama `switchToAllScope()` (manda `seed: { doc: "" }` al provider);
       - altrimenti imposta `layer.frame = true`, `t0 = performance.now()`, inquadra `fitOf(bounds)` (immediato con `reducedMotion()`, se no `to`), sporca le etichette, disegna `.gp-pill` e chiama `chart.kick(0)`.
     - Se la persona preme «Tutto nel foglio» (`fitAll`), `layer.frame` diventa `false` (rinuncia all'inquadratura della strada ma la tiene accesa).
   - **La pillola `.gp-pill` (`gpPill`, 377–392):**
     - `div.gp-pill[role=status][aria-label]` dentro `stage`, costruita col DOM: `iconEl("grafo-route")`, `span.gp-t` (`<b>A</b>`, `' → '` / `' → B → '` / `' → … → '`, `<b>Z</b>`, con `attachTooltip` del percorso intero `A → … → Z`), `span.gp-n` («N passi» con `plural`), `button[type=button][data-gp=x][aria-label]` con `iconEl("close")` e `attachTooltip`. Clic su `[data-gp=x]` chiama `clearPath()` e rimette il fuoco su `stage`. Entra con dissolvenza (niente col moto ridotto).
   - **`pathTo(index)` (`gpTo`, 394–399) e `clear()`:**
     - `pathTo`: controlla che `meta[index]` sia `kind === "note" && !fake` (altrimenti `notify`), che `seedNote()` esista (altrimenti `notify`), che `seed !== meta[index].id` (altrimenti `notify`), poi chiama `findPath(seed, meta[index].id)` dentro un `Race` e accende con `setPath` (o `notify` per `miss === "none"`).
     - `clear`: se `currentPath()` non è `null`, chiama `clearPath()` e rende `true`; altrimenti `false`.
2. **Collegamento in `panels/graph.ts`.**
   - Dopo la creazione di `chart`, crea `pathView = createPathView({ stage, chart, isLocalScope: () => data.local !== null, switchToAllScope: () => act(SEED, { [DOC]: "" }), seedNote: () => data.local?.seed ?? lastDocument, lifetime })` e collega subito `chart.setPath(pathView.layer)`.
   - Passa `onPathTo: (i) => pathView.pathTo(i)` e `onClearPath: () => pathView.clear()` a `attachGraphGestures`, e chiama `pathView.onRebuild()` dopo `setData`. Su `fitAll` dalla barra imposta `pathView.layer.frame = false`.
3. **CSS e anatomia.**
   - Aggiunge a `skin/graph.css` le regole di `PLAN-ui/vicini.css` 65–73 (`.gp-pill`, `.gp-pill > svg`, `.gp-t`, `.gp-t b`, `.gp-n`, `.gp-n::before`, `.gp-pill button`, `.gp-pill button:hover`, con `var(--duration-state, 90ms)`) e la riga 83 (`@media (forced-colors: active) { .gp-pill { border: 1px solid CanvasText; } }`).
   - Aggiunge gli hook `gp-pill`, `gp-t`, `gp-n` in `anatomia/graph.ts`.
   - Lancia `npm run theme:generate && npm run theme:verify`.
4. **Prove (`grafo/path-view.test.ts`) e docs.**
   - `gpIx` si ricalcola al cambio di mondo e scarta gli archi `soft`;
   - `gpBounds` rispetta la soglia di zoom minimo;
   - `gpDraw` anima progressivamente `0→1` e rende `false` a fine corsa (subito con `rm`); `gpRings` disegna solo i due capi;
   - `.gp-pill` formatta 1 passo, 2 passi e 3+ passi (`→ … →`), la × chiama `clearPath()` e rimette il fuoco su `stage`;
   - in portata locale senza un nodo della strada chiama `switchToAllScope`;
   - `pathTo` su tag/allegato/fake/stessa nota mostra l'avviso giusto e non accende una strada;
   - `docs/product/search-links-and-graph.md`: breve paragrafo sulla strada più corta, restando ≤ 450 righe (`node .github/scripts/check-doc-size.mjs`).
Dal prototipo:

| Pezzo | Righe | Destinazione |
|---|---|---|
| strada sul grafo grande (`gpIx`, `gpScopeAll`, `gpApply`, `gpBounds`, `gpDraw`, `gpRings`, `gpPill`, `gpTo`) | `vicini.js` 321–399 | `grafo/path-view.ts` |
| CSS della pillola `.gp-pill` | `vicini.css` 65–73, 83 | `skin/graph.css` |

Casi limite:
- Strada già accesa prima che il grafo grande venga aperto (es. da «Mostra nel grafo»): `onRebuild()` la applica appena il mondo è pronto, cambiando portata a `all` se il grafo si era aperto in locale.
- Nota della strada cancellata o filtrata da una ricerca: `gpIx()` rende `null` e la pillola sparisce senza lanciare.
- Cambio lingua con la pillola aperta: aggiorna «N passi», `aria-label` e suggerimento della ×.
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/grafo/path-view.test.ts src/panels/graph.test.ts src/theme/scrittoio/anatomia.test.ts` passa.
- `npm run theme:verify` e `node .github/scripts/check-doc-size.mjs` passano.
- Confronto col prototipo: ogni regola di `PLAN-ui/vicini.css` 65–73 e 83 compare uguale in `skin/graph.css`.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T21 · Via il grafo vecchio e le chiavi vecchie

Perché: dopo T19 nessuno usa più `apps/client/src/graph/` né le vecchie chiavi `graph.*`. Toglierli chiude il punto C di «Quando si può andare su main» e lascia un solo motore e un solo catalogo.
Tocca:
- `apps/client/src/graph/` (tutta la cartella, rimossa)
- `apps/client/src/i18n/catalog-it-esplora.ts`
- `apps/client/src/i18n/catalog-en-esplora.ts`
- `apps/client/bench/graph-fixture.ts`
- `apps/client/src/theme/reduced-motion.test.ts`
- `apps/client/src/ui/motion.ts`
- `apps/client/src/README.md`
- `docs/map/repo.md`
- `docs/product/acceptance.md`
Non toccare:
- `apps/client/src/panels/graph.ts`, `skin/graph.css`, `anatomia/graph.ts`, `structure/graph.css`, `docs/product/search-links-and-graph.md`: sono di T20 nella stessa ondata.
- `apps/client/src/theme/scrittoio/structure/foundation.css`: già aggiornato in T19 (così T21 non lancia `theme:generate` in ondata 8).
- Le chiavi `graph.create`, `graph.setData`, `graph.setType` in `src/editors/spatial/completo/`: sono i grafici del disegno vettoriale, non la vista grafo.
- La stringa `"fub.graph.conf.v2"` letta in sola lettura da `grafo/config.ts` (T6) per la migrazione.
Dipende da: T19
Cosa fare:
1. **Rimuovi `apps/client/src/graph/`** (tutti i file di `src/graph/`, `src/graph/sim/` e `src/graph/render/`).
2. **Slega gli ultimi riferimenti al vecchio modulo:**
   - `apps/client/bench/graph-fixture.ts`: togli `import type { GraphData } from "../src/graph/sim/types";` (riga 1) e dichiara in linea `export interface GraphFixture { readonly nodes: string[]; readonly edges: { from: string; to: string }[]; readonly digest: string; }`.
   - `apps/client/src/theme/reduced-motion.test.ts` (righe 164–191): sostituisci `const { pulseOpacity } = await import("../graph/render/painter");` con `tickLabels` + `createLabelMemory` da `../grafo/labels` (verifica che col moto ridotto `a` salti a `1` in un passo e col moto pieno salga di `0.12`).
   - `apps/client/src/ui/motion.ts` (riga 66): `".dock-panel, .graph-panel-popover"` diventa `".dock-panel"`.
3. **Rimuovi le vecchie chiavi `graph.*`** da `apps/client/src/i18n/catalog-it-esplora.ts` e `apps/client/src/i18n/catalog-en-esplora.ts` (tutte le chiavi `graph.*` usate solo dal vecchio grafo; tieni ovviamente `IT_GRAFO` / `EN_GRAFO` di T1). Verifica con `git grep -n '"graph\.' -- apps/client/src/` che restino solo i grafici di `editors/spatial/completo/` e `graph.open`.
4. **Aggiorna gli indici:**
   - `apps/client/src/README.md:29`: `graph/` → `grafo/` («Grafo della cornice: motore, disegno, memoria etichette, vicini e strada»).
   - `docs/map/repo.md:74`: `src/graph/` → `src/grafo/`.
   - `docs/product/acceptance.md`: verifica che i link e le descrizioni del grafo siano allineati.
Dal prototipo: nessuno
Casi limite:
- Una vecchia chiave `graph.*` ancora usata da un test o da un pannello dimenticato: `npm run typecheck` la segnala subito (perché `t(key)` è tipizzato su `Key`).
- `source-size-ceilings.txt`: controlla con `node .github/scripts/check-source-size.mjs` che nessuna riga punti a file rimossi.
Fatto quando:
- `apps/client/src/graph/` non esiste più.
- `git grep -n "src/graph/\|\.\./graph/" -- apps/client/` non trova niente.
- `npm run typecheck` passa.
- `npx vitest run src/i18n src/theme/reduced-motion.test.ts bench/scene.test.ts` passa.
- `node .github/scripts/check-doc-links.mjs`, `check-doc-size.mjs` e `check-source-size.mjs` passano.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T22 · Il banco di conformità e le scene del grafo

Perché: ogni pezzo grafico della cornice nuova deve essere misurato dal banco di conformità contro il codice del prototipo (`PLAN-ui/grafo.html`), in entrambe le luci e a finestra stretta e larga, comprese le animazioni e il widget `.segm` che T4 di `piano/cornice-finestra` aveva lasciato in `DA_COPRIRE`.
Tocca:
- `apps/client/bench/fake-ipc-grafo.ts`
- `apps/client/bench/scene/shell-grafo.mjs` (nuovo)
- `apps/client/bench/scene.mjs`
- `apps/client/bench/conformita/mappa-grafo.mjs` (nuovo)
- `apps/client/bench/conformita/grafo.json` (nuovo, generato)
- `apps/client/bench/conformita/grafo-animazioni.json` (nuovo, generato)
- `apps/client/bench/conformita/eccezioni-grafo.json` (nuovo)
- `apps/client/bench/conformita/eccezioni-grafo-animazioni.json` (nuovo)
- `apps/client/bench/conformita/confronto.test.ts`
- `docs/development/visual-bench.md`
Non toccare:
- `apps/client/bench/baseline/`: le foto delle nuove scene le scatta il runner (`baseline.yml`), mai questa macchina (`scene.test.ts:147` ammette una scena nuova senza nessuna foto).
- `apps/client/bench/conformita/mappa-editor.mjs` e `mappa-disegno-completo.mjs`: non si cambiano.
- `apps/client/src/`: nessuna modifica di prodotto qui (se la verifica scopre una differenza non motivata nel codice del grafo, si apre una correzione mirata sul file proprietario prima di chiudere).
Dipende da: T16, T20, dopo T4 di `piano/cornice-finestra`
Cosa fare:
1. **Vault di prova `?grafo=cornice` in `apps/client/bench/fake-ipc-grafo.ts`.**
   - Quando `params.get("grafo")` include `cornice` (es. `?grafo=cornice` o `?grafo=locale&grafoVault=cornice`), usa un payload fedele alle note, cartelle e collegamenti di `PLAN-ui/vault.js` (cartelle `Progetti/Mostra`, `Persone`, `Risorse`, `Diario`, `Guida`, `Riunioni`; note come `Progetti/Mostra/Mostra di primavera.md`, `Progetti/Mostra/Opere/Le barche.md`, `Progetti/Mostra/Prestiti.md`, `Riunioni/Riunione del 4 novembre.md` e i loro archi di `LINKS`), con seme locale `Progetti/Mostra/Mostra di primavera.md`.
   - Senza questo parametro resta invariato `DEFAULT_GRAPH_PAYLOAD`, così le scene esistenti (`graph` di `shell-cornice.mjs`) non cambiano.
2. **Le scene del grafo in `apps/client/bench/scene/shell-grafo.mjs` (nuovo)**, registrate in `apps/client/bench/scene.mjs` (`S_GRAFO` dentro `onPage("shell", …)`):
   - `grafo-esplora` (`query: "grafo=cornice"`): apre il grafo dal binario e attende `waitForGraphToSettle`.
   - `grafo-modifica` (`query: "grafo=cornice"`): apre il grafo, entra in «Modifica» (palette `Grafo: Esplora o Modifica`), apre «Regolazioni avanzate» e la sezione «Nodi», attende quiete.
   - `grafo-locale` (`query: "grafo=locale&grafoVault=cornice"`): apre la scheda `graph.local` nella barra destra (`#right-pane`), attende gli anelli SVG (modello `PLAN-ui/prove/scena-v22.mjs` `vg1`).
   - `grafo-strada` (`query: "grafo=locale&grafoVault=cornice"`): accende la strada «Le barche» → «Riunione del 4 novembre» (via `shell.graph.path` o Maiusc+clic) e verifica visibili sia `.gp-pill` nel grafo grande sia `.lgv-metro` nel grafo locale (modello `scena-v22.mjs` `vg2`).
3. **`apps/client/bench/conformita/mappa-grafo.mjs` (nuovo).**
   - Importa `STATI`, `TRADUZIONE` e `comandi` da `./cornice/comuni.mjs` (dopo T4 di `piano/cornice-finestra`).
   - Dichiara `PROTOTIPO = { nome: "grafo", ramo: "piano/cornice-grafo", file: "PLAN-ui/grafo.html", radice: "#app", comandi }`.
   - Dichiara `VISTE` e `PEZZI` (in entrambe le luci e a 760 e 1100 px, verificando anche le soglie `@container` a 560 e 640 px):
     - `esplora`: `.gbar`, `.segm` e `.segm > .thumb` (coprendo il pezzo lasciato in `DA_COPRIRE` da finestra T4), `.gb`, `.gfilter`, `.glegend`, `.glegend button`, `.gstage`;
     - `modifica`: `.gbench`, `.deck-h`, `.deck-state`, `.pers-c`, `.pers-c[aria-checked="true"]`, `.knob.big`, `.knob`, `.gsec-h`, `.style-c`, `.tool-c`, `.gb-time`, `.gb-foot`, `.gbtn`, `.gmeter`, `.gcard`;
     - `locale`: `.lgv`, `.lgv-ctl`, `.lgv-r`, `.lgv-stage`, `.lgv-foot`, `.lgv-say`, `.lgv-go`;
     - `strada`: `.gp-pill`, `.gp-t`, `.gp-n`, `.lgv-path`, `.lgv-ph`, `.lgv-metro`, `.lgv-st`, `.lgv-dot`, `.lgv-hop`, `.lgv-show`.
   - Dichiara `ANIMAZIONI`: apertura/chiusura `.gbench` (molla `wide` / uscita 140 ms), comparsa `.phase` (scala 0,6 → 1 in 260 ms), planata del grafo locale, in moto pieno e ridotto.
   - Scrive `eccezioni-grafo.json` ed `eccezioni-grafo-animazioni.json` con le **sole** eccezioni motivate della sezione «Differenze» (i token provvisori in attesa di T1 di `piano/cornice-finestra`, con riferimento a T24; `.setting-switch` al posto di `.tog`; eventuali pezzi che attendono T24 in `attende`).
4. **Estrazione, verifica e test unitario.**
   - Estrai dal commit fissato del prototipo:
     ```bash
     REV=$(git log --format=%H --diff-filter=A -- PLAN-ui/grafo.html | tail -1)
     node bench/conformita/estrai.mjs grafo --rev=$REV
     node bench/conformita/animazioni.mjs --estrai grafo --rev=$REV
     ```
   - Lancia in coda (`nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh`, sulla tua porta):
     - `npm run bench:conformita -- --prototipo=grafo --port=<porta>`
     - `npm run bench:animazioni -- --prototipo=grafo --port=<porta>`
   - Aggiorna `bench/conformita/confronto.test.ts` per validare `mappa-grafo.mjs` contro `grafo.json` e `eccezioni-grafo.json` anche dentro `npm test`.
   - Documenta la mappa `grafo` e `shell-grafo.mjs` in `docs/development/visual-bench.md` (resta ≤ 450 righe).
Dal prototipo: `PLAN-ui/grafo.html`, `PLAN-ui/prove/scena-v22.mjs` (`vg1`, `vg2`).
Casi limite:
- Una proprietà che differisce per colpa di un token di riserva (prima di finestra T1) deve stare in `eccezioni-grafo.json` con `riferimento: "piano/cornice-grafo T24"`, così T24 le trova e le toglie tutte.
- `bench/scene.test.ts`: ogni nuova scena ha `id` in minuscolo con trattini, `title`, `prepare` e nessuna foto a metà luce.
Fatto quando:
- `npx vitest run bench/scene.test.ts bench/conformita/confronto.test.ts` passa.
- `npm run bench:conformita -- --prototipo=grafo` è verde in entrambe le luci (760 e 1100 px) senza proprietà scoperte.
- `npm run bench:animazioni -- --prototipo=grafo` è verde in entrambe le luci, moto pieno e ridotto.
- `node .github/scripts/check-doc-size.mjs` passa.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T23 · Le prove della tela del grafo (g1–g6)

Perché: la conformità DOM (T22) non vede ciò che succede sul `<canvas>` mentre il grafo si muove. Le sei prove `g1`–`g6` di `PLAN-ui/prove/scena-grafo2.mjs` dimostrano sul browser vero che le etichette non lampeggiano durante il trascinamento, lo zoom, il respiro e il passaggio su uno snodo, e che il carico di prova gira senza errori.
Tocca:
- `apps/client/bench/fake-ipc-grafo.ts` (espone la sonda di sola lettura `window.bench.grafo` usando `activeGraphChart()` di `panels/graph.ts`, solo nel banco)
- `apps/client/bench/fake-ipc.ts` (tipo opzionale `grafo?` su `Window["bench"]`, 2 righe; resta sotto 1468 righe)
- `apps/client/bench/conformita/tela.mjs` (nuovo)
- `apps/client/package.json` (aggiunge lo script `"bench:grafo-tela": "node bench/conformita/tela.mjs"`)
- `docs/development/visual-bench.md` (documenta `npm run bench:grafo-tela` e le soglie g1–g6)
Non toccare:
- `apps/client/src/grafo/labels.ts` e `grafo/paint/`: se una delle sei prove fallisce, si apre una correzione mirata sulla causa invece di allentare le soglie.
- `apps/client/src/panels/graph.ts`: `activeGraphChart()` esiste già da T19, e il codice di produzione non scrive niente su `window`.
Dipende da: T22
Cosa fare:
1. **La sonda solo-banco `window.bench.grafo` in `bench/fake-ipc-grafo.ts`.**
   - Importa `activeGraphChart` da `../src/panels/graph`.
   - Espone su `window.bench.grafo` un oggetto piccolo per Playwright:
     - `snapshot()`: legge dal `chart.state()` vivo `{ n, hot, hub: { x, y, deg, title } (coordinate client sullo stage del nodo di grado massimo), labels: Array<{ i, a, on, side }> }`;
     - `setLabelDensity(v)` e `setTemperature(v)`: cambiano solo `conf.graphics.labelDensity` / `conf.physics.temperature` sul chart vivo (e sporcano le etichette / danno un `kick(0)`) come facevano `g2`, `g4` e `g5` in `scena-grafo2.mjs`.
2. **`apps/client/bench/conformita/tela.mjs` (nuovo)** — porta tutte e sei le prove di `PLAN-ui/prove/scena-grafo2.mjs` contro l'app vera del banco (`openStage`, `openPage`, `?grafo=cornice`, supporto `--port=<n>` e `--only=g1,g2,…`):
   - **g1 (trascinamento a otto dello snodo principale):** muove lo snodo su un otto di 70 passi × 50 ms poi 2,5 s di assestamento, registrando a ogni `rAF` quali etichette hanno `a > 0.5` e il loro `side`. Verifica che `lampeggianti` (`flips >= 2`) e `cambiDiLato` non peggiorino rispetto al prototipo `PLAN-ui/grafo.html` (soglia esplicita fissata in testa al file dopo aver misurato il prototipo nella stessa sessione, con tolleranza motivata).
   - **g2 (molti nomi, `labelDensity = 0.9`):** stesso trascinamento a otto + 24 passi di rotella (`-60` poi `+60`), stesse verifiche sui lampeggi.
   - **g3 (spostamento di un palmo):** 20 passi × 50 ms sullo snodo, poi 2,5 s; verifica `lampeggianti === 0` (o entro la soglia del prototipo).
   - **g4 (grafo che respira, `temperature = 40`):** leggero spostamento poi 6 s di registrazione continua; verifica `inMoto === true` e lampeggi entro soglia.
   - **g5 (pochi nomi, `labelDensity = 0.15`, passaggio su uno snodo):** misura nomi accesi lontano (`a`), passando sullo snodo (`b`), uscendo (`c`); verifica `b > a` (i vicini si accendono subito) e `c <= a` (si spengono uscendo).
   - **g6 (carico di prova):** entra in «Modifica», apre «Regolazioni avanzate» › «Motore», attiva la prima taglia `> 0` in `[data-loads]`, attende, fa lo spostamento di un palmo, riporta `[data-loads] button[data-v="0"]` e torna in «Esplora»; verifica `pageErrors.length === 0` e che `n` sia salito col carico.
   - Scrive il referto JSON in `bench/.output/conformita/grafo-tela.json` ed esce con `1` se una prova viola la sua soglia o ha un errore di pagina.
3. **Script e documentazione.**
   - Aggiungi `"bench:grafo-tela": "node bench/conformita/tela.mjs"` in `apps/client/package.json`.
   - Documenta `npm run bench:grafo-tela` e le sei prove `g1`–`g6` in `docs/development/visual-bench.md` (resta ≤ 450 righe).
Dal prototipo: `PLAN-ui/prove/scena-grafo2.mjs` (`g1`–`g6`).
Casi limite:
- Esecuzione con `--only=g5`: permette di rilanciare una sola prova in pochi secondi.
- Chiusura pulita di browser e server anche su errore (`try / finally`, come `bench/graph-scale.mjs`).
- `fake-ipc.ts` resta sotto il tetto (≤ 1468 righe).
Fatto quando:
- `npm run typecheck` passa.
- `nice -n 19 ionice -c 3 ~/.cache/fub-coda/coda.sh npm run bench:grafo-tela -- --port=<porta>` è verde su tutte e sei le prove `g1`–`g6` (referto `bench/.output/conformita/grafo-tela.json` con `pass: true`).
- `node .github/scripts/check-source-size.mjs` e `check-doc-size.mjs` passano.
Prova: scripts/check.sh --rapido
Stato: [ ] da fare

## T24 · Finestra: selettore Esplora / Modifica, conto nella riga di stato e chiusura eccezioni

Perché: quando `piano/cornice-finestra` (T1, T9, T11) è unito in `main`, il grafo si integra nella testata e nella riga di stato della cornice: il selettore di modo in `.cap-r` alterna «Esplora» e «Modifica», `.status-words` in `.cap-l` mostra il conto «N note · M collegamenti», e tutte le eccezioni provvisorie di conformità sui token e sul selettore si tolgono. È il punto E di «Quando si può andare su main».
Tocca:
- `apps/client/src/state/mode-menu.ts`
- `apps/client/src/state/mode-menu.test.ts`
- `apps/client/src/shells/scrittoio/frame/pane-status.ts` (creato da T11 di `piano/cornice-finestra`)
- `apps/client/src/shells/scrittoio/frame/pane-status.test.ts` (creato da T11 di `piano/cornice-finestra`)
- `apps/client/bench/conformita/mappa-grafo.mjs`
- `apps/client/bench/conformita/grafo.json` (rigenerato da `estrai.mjs grafo`)
- `apps/client/bench/conformita/eccezioni-grafo.json`
- `apps/client/src/theme/scrittoio/skin/graph.css` (solo se finestra T10 ha spostato `.tab-view .tab-name`, altrimenti non toccare)
- i derivati di `npm run theme:generate`: `apps/client/src/theme/scrittoio/skin.css`, `apps/client/src/theme/scrittoio/structure.css`, `apps/client/theme/author/contract.json`, `apps/client/theme/author/README.md`, `apps/client/theme/author/sample/skin.css` (solo se `apps/client/src/theme/scrittoio/skin/graph.css` cambia)
- `docs/product/search-links-and-graph.md`
Non toccare:
- Le riserve dei token nei CSS e in `grafo/paint/styles.ts` (`var(--chip, var(--bg-elev))`, `var(--sel, …)`, `var(--slip, …)`, catena `--gN` → `GROUP_TOKENS[N-1]` → `--accent`): **restano per sempre** perché quei ruoli sono facoltativi per i temi di terzi (`piano/cornice-finestra` T1).
- `apps/client/src/theme/scrittoio/recipe.ts` e `sheet-*.css`: li possiede `piano/cornice-finestra` T1.
- `apps/client/src/panels/graph-pane.ts`: solo import (`graphPaneOf`, `onGraphPaneChange`, `setGraphMode`, `GRAPH_MODES`).
Dipende da: T19, T22, dopo T1, T9 e T11 di `piano/cornice-finestra`
Cosa fare:
1. **Modalità del grafo in `state/mode-menu.ts`.**
   - In `modeMenuItems(paneId)` (`mode-menu.ts:66`): se il riquadro non ha una superficie documento ma `const gp = graphPaneOf(paneId)` (T7) non è `null`, costruisce le due voci `radio` del grafo, fedeli a `sheet.js:196` del simulatore (usando le chiavi già messe in T1):
     - `esplora`: `label: t("grafo.mode.explore")` («Esplora»), `description: t("grafo.mode.explore.desc")`, `icon: "grafo-owl"`, `checked`/`selected` quando `gp.state().mode === "esplora"`;
     - `modifica`: `label: t("grafo.mode.edit")` («Modifica»), `description: t("grafo.mode.edit.desc")`, `icon: "pen"`, `checked`/`selected` quando `gp.state().mode === "modifica"`.
   - Cliccare una voce chiama `focusPane(paneId)` e `setGraphMode(mode, gp)`.
   - Esporta `graphModeSummary(paneId)` (o estende l'helper letto da `pane-status.ts`) così il bottone della modalità mostra l'icona (`grafo-owl` / `pen`) e l'etichetta del modo attivo del grafo.
2. **Conto e selettore nella riga di stato (`shells/scrittoio/frame/pane-status.ts`).**
   - Si iscrive a `onGraphPaneChange` (T7), aggiungendo il disposer al `lifetime`.
   - Quando `graphPaneOf(layout.focus)` è presente:
     - il selettore di modo in `.cap-r` è visibile, mostra il modo attivo del grafo (`Esplora` o `Modifica`) e apre `openModeMenu` sul riquadro;
     - `.status-words` in `.cap-l` mostra il conto `gp.state().count` formattato con `Intl.NumberFormat(resolvedLanguage())` e le chiavi `grafo.count.*` («N note · M collegamenti»; vuoto se `count === null`).
   - Quando il fuoco passa a una nota o a un altro riquadro, `pane-status.ts` torna senza scorie alle parole e alle modalità del documento.
3. **Chiusura della conformità (`mappa-grafo.mjs`, `grafo.json`, `eccezioni-grafo.json`).**
   - Aggiungi in `mappa-grafo.mjs` i pezzi della riga di stato del grafo (bottone di modo in `.cap-r` e `.status-words` in `.cap-l`) e togli eventuali `attende`.
   - Togli da `eccezioni-grafo.json` tutte le eccezioni provvisorie sui token della cornice (ora forniti da `piano/cornice-finestra` T1) e sul selettore di modo: restano solo le differenze permanenti dichiarate nella sezione «Differenze» (come `.setting-switch`).
   - Rigenera `grafo.json` dal commit fissato del prototipo (`node bench/conformita/estrai.mjs grafo --rev=$REV`) e verifica in coda `npm run bench:conformita -- --prototipo=grafo` e `npm run bench:animazioni -- --prototipo=grafo` in entrambe le luci.
4. **Prove e documentazione.**
   - `state/mode-menu.test.ts`: con un riquadro registrato in `graph-pane.ts` in `"esplora"`, `modeMenuItems` rende «Esplora» (spuntato) e «Modifica»; scegliere «Modifica» chiama `setGraphMode("modifica", gp)`.
   - `shells/scrittoio/frame/pane-status.test.ts`: su un riquadro col grafo, `.status-words` mostra il conto e si aggiorna su `gp.update({ count })`; il selettore di modo mostra «Esplora», passa a «Modifica» su `gp.update({ mode: "modifica" })`, e cede al documento quando il fuoco cambia.
   - `docs/product/search-links-and-graph.md`: aggiorna la riga sull'apertura di «Modifica» (selettore di modo del riquadro e palette) restando ≤ 450 righe (`check-doc-size.mjs`).
Dal prototipo: `sheet.js:196` (`MODES.graph`), `graph.js:419` (`graphCount` nella riga di stato).
Casi limite:
- Due riquadri affiancati (una nota e un grafo): spostare il fuoco fra i due aggiorna subito selettore di modo e `.status-words`.
- Cambio di lingua col grafo a fuoco: aggiorna sia «Esplora» / «Modifica» sia «N note · M collegamenti».
- Grafo appena aperto prima che arrivi il chunk lazy (`count === null`): `.status-words` resta vuoto e il selettore mostra «Esplora».
Fatto quando:
- `npm run typecheck` passa.
- `npx vitest run src/state/mode-menu.test.ts src/shells/scrittoio/frame/pane-status.test.ts bench/conformita/confronto.test.ts` passa.
- `npm run bench:conformita -- --prototipo=grafo` e `npm run bench:animazioni -- --prototipo=grafo` sono verdi in entrambe le luci senza alcuna eccezione provvisoria sui token della cornice.
- `node .github/scripts/check-doc-size.mjs` passa (e `npm run theme:verify` se `skin/graph.css` è stato toccato).
Prova: scripts/check.sh --rapido
Stato: [ ] da fare
