# Simulatore della cornice di Fub — sorgenti

Sorgenti dell'artifact «Fub, la cornice nuova»: https://claude.ai/artifact/865K1bxKB1AfoWsRCssUmu
Stanno fuori dal repository di Fub: sono una copia di lavoro, si possono cancellare.

## Montare e provare

    ./check.sh                      # monta out/fub-simulatore.html e out/editor.html, controlla la sintassi
    node t.mjs base light           # una foto in shots/; le scene stanno in scene.mjs
    node t.mjs margine,scrivania dark 1440 1 rm     # più scene, notte, moto ridotto
    node t.mjs motore,preset light  # il grafo: quiete, hover a fotogrammi, plancia, estremi, carico; poi i preset uno per uno e le frecce
    PAG=tema,testo node t.mjs impostazioni dark     # le impostazioni, una foto per pagina; impscorri (PAG=una pagina, a pezzi), implargo (anteprima accanto), impstretto (foglio diviso), impvivo (prova, scelta, ricerca, modificate), impfx (effetti sulla nota viva)
    node sim-test.mjs tutto         # il motore del grafo da solo, senza browser: tenuta, estremi, caso, velocita, fasi
    node jitter.mjs old/graph-sim-v5.js   # il tremore del motore di prima, per confronto (lo stesso con src/graph-sim.js)
    node px.mjs shots/x.png col 300 0 90            # i colori di una foto lungo una colonna (o `row`)
    node montage.mjs tav.png 3 400 0,0,400,300 a.png b.png c.png   # più foto in una tavola

    node t.mjs pdf1,pdfscorri,pdfzoom light        # il PDF: le scene stanno in scena-pdf.mjs (t.mjs carica ogni scena-*.mjs); pdfscorri e pdfzoom stampano fotogrammi e compiti lunghi: non si usano più come misura (l'efficienza si controlla durante la realizzazione)
    node t.mjs pdfmod,pdfastuccio,pdfocchio dark   # Modifica, astuccio, selettore di modalità (pdfocchio: 4° argomento 2 per vederlo al doppio)
    node t.mjs pdflato,pdfcarta light              # l'astuccio sui lati (APPH=500 davanti: una cornice più bassa) e la carta chiara/scura (ritagli pdk-*, carta-*)
    node t.mjs pdfzp,pdfpostit light 1440 2        # il riquadro dello zoom e i foglietti (ritagli zp-*, postit-* in shots/, col suffisso -light/-dark)
    node prova-occhio.mjs           # le figure candidate di occhi.mjs a 16, 20 e 72 px, giorno e notte → shots/occhi.png
    FIG=astuccio SOLO=1 ONLY=nib,hi,eraser TAG=penne ZOOM=3 PX=20 node prova-occhio.mjs   # il banco delle figure: FIG = file dei candidati (astuccio.mjs tiene le figure scelte),
                                    # SOLO toglie i confronti, ONLY sceglie, TAG dà il nome allo scatto, ZOOM ingrandisce le misure piccole, PX è il lato; STAMPA=1 stampa i tracciati da incollare in icons.js
    (cd pdf && node genera.mjs modulo)             # rigenera out/modulo-pdf.pdf da pdf/modulo.html (`lunga` per la prova da 240 pagine)

La pagina dei piani dei motori (`out/piani-craft.html`) si monta con lo stesso `./check.sh`: la forma sta in
`piani-craft.html`, i dati in `dati/*.js` (intro, base, PDF, libreria, ritocco, in ordine di nome). Si cambiano
solo i file in `dati/`: `build3.py` li unisce in `piani-craft-dati.js` a ogni montaggio, quella copia non si tocca.

L'artifact si pubblica con cinque file: `out/fub-simulatore.html` (la pagina), `editor.html`
(`out/editor.html`, il piano dell'editor intatto, che la pagina carica quando si apre la sua sezione),
`pdf-motore.js` (pdf.js 6.3.289 col suo worker, in un file solo), `modulo-pdf.pdf` e `prova-lunga.pdf`
(questi due con `contentType: application/pdf`).

Due cose del banco da sapere: dopo uno scatto (`shot`) i clic del mouse arrivano spostati, quindi gli
scatti vanno in fondo alle scene; e una foto riscritta con lo stesso nome può essere mostrata vecchia:
per esserne certi, cambiarle nome.

**La guardia delle omonimie.** L'editor ha le sue classi (`.fg`, `.tb`…): se la cornice ne usa una
uguale, il suo stile entra nell'editor e lo cambia (è successo: la barra dell'editor era diventata alta
il doppio). `build3.py` (`EDITOR_OWNS`, `homonyms`) ferma il montaggio se un selettore della cornice
comincia con una classe dell'editor. Le classi nuove della cornice hanno un prefisso loro (`pdv-`, `pdk-`).

`editor-artifact.html` è la pagina dell'artifact «L'editor di Fub»
(https://claude.ai/artifact/EYe7e9baTxYujXXnPirXjw) così com'è. Per aggiornarla: rileggere
quell'artifact e sostituire il file. `build3.py` controlla che abbia la forma attesa.

## Com'è fatto

L'editor entra **senza una riga cambiata**: i suoi stili vengono confinati alla sua finestra
(`:where(.win)` davanti a ogni selettore), markup, figure e script entrano come sono. La cornice gli
parla da fuori: preme i suoi bottoni, ascolta ciò che scrive nei suoi avvisi e pannelli, gli offre i
bersagli che cerca. Tutto ciò che dipende dai nomi dell'editor sta in `src/editor.js`.
Dal suo codice si estraggono al montaggio solo dei dati (note, persone, blocchi del «/», aiuto): `ED`.

I moduli si concatenano in una sola funzione, nell'ordine di `build3.py`:

| File | Che cosa tiene |
| --- | --- |
| `icons.js` | Le figure di Fub (griglia 24, soli tracciati). |
| `core.js` | Strumenti, le molle, `chaser` (numeri che inseguono un bersaglio), FLIP degli elenchi, cartellini, menu, avvisi, manopole e interruttori. |
| `vault.js` | Il vault di prova: note, cartelle, tipi, compiti, collegamenti; lo stato; le preferenze; le schede del margine di serie. |
| `calendar.js` | Il calendario (mese, agenda, giornaliere): vive in un riquadro del margine e sulla Scrivania. |
| `lift.js` | **Prendere un riquadro e posarlo altrove** (`liftDrag`: il gesto dei blocchi dell'editor, su una lista o su più liste affiancate) e **trascinarne il bordo per l'altezza** (`edgeDrag`, con le guide che chi chiama propone). Per il margine e la Scrivania. |
| `tree.js` | Il binario e il cassetto del vault: pannelli, albero, righe, il velo delle cartelle. |
| `panes.js` | I fogli: linguette (e la linguetta come pezzo della carta), «Apri accanto», divisore, moto della carta (`stage`), la barra di scorrimento sul bordo della carta, cassetti, finestra. |
| `sheet.js` | Che cosa c'è su un foglio: nota viva, pagine ferme, specchio; il cambio di linguetta a levitazione; didascalia; selettore della modalità. |
| `margin.js` | **Il margine**: schede (nome e figura) di riquadri (viste della barra destra) con la loro altezza e le guide. |
| `desk.js` | **La Scrivania** (due colonne indipendenti di riquadri: `DESK.cols`, `DESK.split`; altezze e guide come nel margine) e il foglio vuoto. |
| `history.js` | La cronologia ad albero. |
| `graph-sim.js` | **Il motore del grafo**: array piatti, Barnes–Hut, griglia dei vicini, passo implicito sulla diagonale (stabile a ogni rigidità), contatti come molle, quiete sulla deriva netta, preset (`PRESETS`). Non tocca il DOM. |
| `graph-styles.js` | Gli stili dei nodi: una voce di `NODE_STYLES` per stile. |
| `graph.js` | La vista del grafo: dal vault al mondo, disegno (legami da bordo a bordo, punte, etichette a tre pesi, accensione al passaggio senza oscurare), l'aspetto dei preset (`LOOKS`), gesti, strumenti. |
| `graph-edit.js` | La plancia di «Modifica»: preset, i quattro comandi in vista (`MAINS`), le regolazioni avanzate a sezioni (`KNOBS`, `GSECS`, `TOGS`), tempo, polso, prova di carico. |
| `pdf-doc.js` | **Il PDF, il documento**: un motore per documento (worker con pdf.js; ripiego via `blob:` in `pdfSpawn`), misure delle pagine, sommario, testo in memoria per la ricerca, annotazioni, coda delle rese con priorità e annullamento. Niente DOM. |
| `pdf-view.js` | **Il PDF, la vista** (una per foglio; la stessa in Visualizzazione e in Modifica): colonna continua con le sole pagine vicine nel DOM, base + tessere sopra i 5 MP, zoom (`pdvZoomPop`: il riquadro con le tre tessere `PDV_FITS` e il cursore logaritmico con le tacche `PDV_TICKS`), pagina corrente e sommario (`pdvCur`), ricerca, miniature, selezione del testo. I numeri stanno in `PDV`. |
| `pdf-tools.js` | **Il PDF, l'astuccio**: i gruppi e le famiglie (`PDK_SLOTS`), il tratto vivo, forme, note, gomma, annulla/ripeti, i foglietti a colori (`PDK_NOTE`, `pdkNoteOpen`; il colore viaggia in `[data-pn]`), la stretta nei fogli piccoli (`PDK_FOLD` e le container query di `pdf.css`). |
| `svg-doc.js` | **Il disegno, il file**: il testo è la verità (`SVG_FILES`). `svgParse` lo legge ricordando dove sta ogni pezzo, `svgSplice` lo cambia a pezzi, `svgDo` fa un passo della cronologia; `svgSet`, `svgSetText` e gli altri scrivono come una persona, lasciando rientri, commenti e attributi di Inkscape dove sono. `svgNew`: il disegno nuovo. |
| `svg-view.js` | **Il disegno, la vista** (una per pannello, `svvMake`): il disegno ricostruito elemento per elemento con il filtro (`SVG_SKIP`, `SVG_WARN`: niente script, gestori, HTML incorporato), la camera (`SVV`), il passaggio del puntatore, la scelta (`svvSelect`), la carta (`svvPaper`), le miniature (`svgStatic`, `svgThumb`). |
| `svg-tools.js` | **Il disegno, l'astuccio e i gesti**: `SVK_TOOLS`, `SVG_HAND` (strumento, forma e stile in mano, uno per l'app), anteprima sul disegno vero e scrittura al rilascio (`svkCommit`), maniglie, riquadro, testo sul disegno (`svkType*`), tasti (`svkKey`), menu. |
| `svg-src.js` | **Il disegno, il sorgente**: textarea trasparente su un `<pre>` colorato (`svsColor`), scrittura che arriva al disegno dopo `SVS.WAIT`, errore nel margine (`svsGutter`), cursore e scelta che si seguono (`svsCaret`, `svsMark`). |
| `svg-side.js` | **Il disegno nella barra destra**: Livelli (`svl*`), Design (`svd*`, campi in `SVD_F`), Cronologia del disegno (`svh*`), Accessibilità. Ogni cambio passa da `svkCommit`, quindi si annulla come un tratto. |
| `svg-punti.js` | **Il disegno, i punti** (v26): ancore, maniglie, punti a metà tratto, tipo del punto, forme che diventano tracciati (`svxNode*`, `svxToPath`). |
| `svg-modi.js` | **Il disegno, Semplice e Completo** (v26): spazi (`svxWsApply`), cornice e rotazione, agganci e guide (`svxSnap*`), misure, penna a curve (`svxBez*`), gomma, barretta (`svxBar*`), il «+» (`svxMorePop`), tasti (`svxKey`). |
| `keys.js` | **Le scorciatoie**: i comandi della finestra con la loro combinazione (`KB_SHELL`), la grammatica di Fub (`kbParse`), la diagnosi (`kbIssues`) e chi risponde a un tasto premuto (`kbWhich`). |
| `settings-data.js` | **Le impostazioni, come dati**: gruppi e pagine (`SET_GROUPS`, `SET_PAGES`), ogni voce con chiave vera dell'app, predefinito e forma (`sCards`, `sSeg`, `sPick`, `sTog`, `sRange`, `sText`, `sList`), i componenti (`SET_COMPS`). Una voce in più è una riga qui. |
| `settings-preview.js` | **Il mini-simulatore**: la finestrina in scala (`pwHTML`, `pwPaint`), le figure delle card (`pvArt`), le scene (`PV_SCENES`: finestra, foglio, editor, file, formati…), didascalia, «Prova» al passaggio. |
| `settings-themes.js` | **Il tema, a sé**: i temi installati (`SET_THEMES` in `settings-data.js`; Scrittoio è quello vero, Seppia e Notte sono esempi dichiarati), le tavolozze ritinte dai token di Scrittoio (`thBase`, `thHex`), il foglio `#set-theme` che sta sotto `#set-live` (`thCss`, `thMount`), anteprima / applica / annulla (`thPick`, `thApply`, `thCancel`, la fascia `thDock`, `thLeave` all'uscita), il ripiego su Scrittoio quando manca la luce (`thFor`), galleria, strati, striscia del tema, frammenti CSS (`snipRead` coi rifiuti veri dell'app). |
| `settings.js` | La scheda delle impostazioni: valori (`SETV`, `setPut`), ciò che vale dal vivo sulla cornice (`setLive`, `SET_FX`), disegno delle voci, ricerca, «Solo modificate», profili. |
| `palette.js` | Lo spazio comandi (la forma è quella dell'editor). |
| `workspaces.js` | I workspace salvati, nel lanciatore: salvare, caricare col moto dei fogli, aggiornare, rinominare, eliminare (vedi «Versione 20»). |
| `legato.js` | Lo scorrimento legato e la ripresa: riquadri collegati, la catena, «Affianca la Lettura», il punto di ogni file (`SPOT`), quanto hai letto dei PDF lunghi (`READ`). Sta subito dopo `core.js` (vedi «Versione 21»). |
| `editor.js` | Il ponte con l'editor: comandi, dati dei suoi pannelli, sbirciata, PDF, giro guidato, blocchi che arrivano su un'altra nota. |
| `plan.js` | La sezione col piano intero dell'editor. |
| `menus.js` | I menu, i clic, i tasti, la luce. |
| `boot.js` | Il primo disegno. |

Gli stili: `tokens.css` (+ `dark.css`), `frame.css` (finestra, fogli, linguette), `tree.css` (righe e albero),
`calendar.css`, `overlays.css` (menu, avvisi), `margin.css` (riquadri, schede, guide, ciò che si ha in mano),
`desk.css`, `history.css`, `graph.css` (grafo, banco), `pdf.css` (vista `.pdv-*`, astuccio `.pdk-*`), `svg.css` (vista `.svv-*`, gesti `.svk-*`, sorgente `.svs-*`, barra destra `.svd-*`), `svg-modi.css` (i due spazi, `.svx-*`, token `--svx-*`), `settings.css` (la scheda delle impostazioni: impianto, card, tessere, anteprima, le tre larghezze), `plan.css`, `embed.css` (l'editor dentro il foglio), `ws.css` (i workspace nel lanciatore, `.wsv-*`), `avvisi.css` (lo storico nella campanella, `.av-*`), `legato.css` (la catena `.lk-*`, l'avviso della ripresa e la riga di lettura `.rp-*`).

## Dove mettere mano

- Una vista in più nel margine: una riga in `MVIEWS` e il suo ramo in `boxBody` (`margin.js`).
- Le schede di serie del margine: `marginDefault` (`vault.js`).
- I numeri del gesto «prendi e posa»: `LIFT` e i commenti in testa a `lift.js`.
- Le guide a cui si incastra l'altezza di un riquadro: `boxResize` (`margin.js`).
- Un riquadro in più sulla Scrivania: `TILES` e `tileBody` (`desk.js`); la disposizione di serie è `DESK.cols`.
- Il colore dei riquadri del margine: `--slip` in `tokens.css` e `dark.css` (il velo delle cartelle sopra lo sfondo, pieno). Un riquadro non ha effetti al passaggio del puntatore: solo `.box-h:hover` (la testata) e `.box-size` (il bordo), in `margin.css`.
- Le guide della Scrivania: i candidati in `tileResize` (`desk.js`); quelle del margine in `boxResize` (`margin.js`).
- Il binario: `RAIL` (`tree.js`). Vale la regola dell'app: icone della shell, viste `Main` senza argomenti, viste `LeftSidebar`.
- Un preset: le forze in `PRESETS` e il nome in `PRESET_INFO` (`graph-sim.js`), l'aspetto in `LOOKS` (`graph.js`). Quali comandi stanno in vista: `MAINS` (`graph-edit.js`).
- Come si accende un nodo al passaggio: `hlSync`, `nearSync` e i tre punti di `graphDraw` che usano `G.hl` (`graph.js`). La forma dei legami e delle punte: `edgeGeom`, `arrowHead`.
- Le soglie della figura «solido / liquido / gas»: `phaseMeasure` (`graph.js`).
- Una forza nuova: `forces` (`graph-sim.js`), la sua manopola in `KNOBS` e la sezione in `GSECS` (`graph-edit.js`).
- Quando il grafo si ferma: `worldCanRest`, `SLEEP_V`, `SLEEP_ALPHA`, `SLEEP_WIN` (`graph-sim.js`). La stabilità del passo: `GAMMA`, `CONTACT_K` e il commento in testa al file.
- Uno strumento del puntatore: `TOOLS`, `TOOL_K` (`graph.js`) e il suo ramo in `forces`.
- Un nuovo stile dei nodi: una voce in `NODE_STYLES` (`graph-styles.js`).
- Le modalità di un editor: `MODES` e `modesOf` (`sheet.js`). La figura di «si guarda» (Lettura, Esplora, Visualizzazione) è `owl` in `icons.js`, la civetta con due occhi tondi spalancati e il becco; `eye` resta agli altri usi.
- Uno strumento in più nell'astuccio del PDF: il suo posto in `PDK_SLOTS` e il suo ramo in `pdf-tools.js`; quante pagine restano vive e quanto pesano: `PDV` (`pdf-view.js`).
- I colori dei foglietti: `PDK_NOTE` (`pdf-tools.js`) e le tre tinte per colore (`--pn` carta, `--pn2` lembo e fascia, `--pni` inchiostro) sotto `[data-pn=…]` in `pdf.css`; il segno sulla pagina (`.pdk-n*`) e il riquadro aperto (`.pdk-note`) prendono da lì.
- Il posto dell'astuccio: `PDF_HAND.side` (`basso`, di partenza, `sinistra`, `destra`; mai in alto), uno per tutta l'app. I lati e le loro figure stanno in `PDK_SIDES`; la maniglia `.pdk-grip` in capo alla barra apre le tre posizioni (`pdkPop(…, 'side')`) o si trascina (`pdkGrip`: si gira entrando nel quarto sinistro o destro del foglio). In piedi è solo CSS (`.pdk:not([data-side="basso"])` in `pdf.css`), con le stesse soglie di ripiego lette sull'altezza (`@container pdvs`, `PDK_FOLD`); riquadri, menu e nomi si aprono di fianco (`pdkPlace`, `o.side` di `openMenu`, `[data-tipside]` per `showTip`).
- La carta del PDF: `PDF_HAND.paper` (`sistema`, di partenza: come la luce di Fub; altrimenti `chiara`, `scura`, `orario`) e `paperOwn` (la scelta ricordata a interruttore spento). Le tre scelte stanno in `PDV_PAPERS`, i colori e gli orari della notte (20–7, dimostrativi) in `PDV_NIGHT`; `pdvPaperNight()` decide, `pdvPaper()` cambia. Il banco finge l'ora con `window.__fub.pdfHour`.
- Scene del banco: `shot()` solo in fondo (dopo, i clic arrivano spostati); a metà scena i ritagli con `crop()` (`scena-pdf.mjs`). Un `p.click` su un elemento che si sta ancora aprendo può far scorrere il documento: lì si clicca con `dispatchEvent`.
- Il documento «Il modulo PDF, da capo»: `pdf/modulo.html`, poi `node genera.mjs modulo`.
- Il cambio di linguetta: `LEV`, `levOut`, `levIn` (`sheet.js`).
- La linguetta e l'angolo del foglio: `placePaper` (`panes.js`), `.tab-paper` (`frame.css`).
- Rientri dell'albero: `--row-pad` e `--row-step` (`tree.css`); il velo: `veilSync` (`tree.js`).
- Il moto dei fogli: `stage`, `splitPane`, `closePane` (`panes.js`).
- Ciò che l'editor annuncia e la cornice fa davvero: `SAID` (`editor.js`).
- **Un'impostazione in più**: una riga nella sua pagina in `SET_PAGES` (`settings-data.js`), con la chiave vera dell'app. Le voci sono l'inventario dell'app installata: non se ne inventano.
- Una pagina o un gruppo di impostazioni: `SET_PAGES`, `SET_GROUPS` (`settings-data.js`).
- Che forma prende una voce: card (`sCards`, con `art` per la figura e `w` per la larghezza minima), segmenti (`sSeg`), menu (`sPick`), tessera a interruttore (`sTog`), numero col campo a passi (`sRange`: meno, valore, più; `scale` e `unit` per come si legge), scorciatoia (`sKey`), campo (`sText`), elenco (`sList`). Quante colonne fanno le card: `.set-cards[data-n]` (`settings.css`).
- **Un tema in più** (d'esempio): una riga in `SET_THEMES` con `pal: { h, k, m, a }` (tinta, croma × k + m, tinta dell'accento) e le luci offerte; le sue voci: una sezione `theme: '<id>'` nella pagina `temi` e il loro effetto in `thShape` (`settings-themes.js`).
- Quale scena mostra l'anteprima per una voce: `pvSceneOf`; una scena nuova: una voce in `PV_SCENES` (`settings-preview.js`) e i suoi stili `.sc-*` (`settings.css`).
- Far valere una voce dal vivo sulla cornice: `live: true` nella voce, poi `setLive` (ciò che è variabile CSS) o `SET_FX` (ciò che è un gesto) in `settings.js`.
- Le tre larghezze della scheda (anteprima accanto da 1160 px, in fascia sotto, navigazione in alto sotto 640): le container query in fondo a `settings.css`.
- **Uno strumento in più nel disegno**: una riga in `SVK_TOOLS` (`svg-tools.js`), il suo gesto nel ramo di `svkDown` e la sua lettera in `svkKey` (le lettere del Completo stanno in `svxKey`, i nomi in `SVX_NAMES`, `svg-modi.js`). Lo stile di ciò che si disegna: `SVG_HAND.style`; i riempimenti: `SVK_FILL`.
- Che cosa del file non si mostra: `SVG_SKIP` e `SVG_WARN` (`svg-view.js`). Gli elementi che non si scelgono col clic: `SVG_NOPICK`.
- Un campo in più in Design: una voce in `SVD_F` (`svg-side.js`, `geo` per le misure, `prop` per una proprietà) e il suo posto in `svdBody`.
- Il disegno d'esempio e i file nuovi: `SVG_FILES` e `svgNew` (`svg-doc.js`); il modo con cui si apre: `MODE[id]` (nasce in `sheet.js`, lo legge `svvMake`).

## Versione 12: senza barra delle schede

    node t.mjs uno,due,tre,quattro light          # scena-v12.mjs: da uno a quattro pannelli (ogni invocazione riparte da uno)
    node t.mjs sw,swtasti dark                    # lo scambiatore: dal nome del file, e con Ctrl Spazio (colpo, tenuto, rilascio)
    node t.mjs trascina,sposta,divisore light     # trascinamenti dall'albero e dall'intestazione, il divisore (stampa le animazioni in corso)
    node t.mjs barradx,fuoco light                # la barra destra a due gruppi; nota a sinistra e PDF a destra
    node t.mjs pdfpostit,segni dark               # il riquadro Annotazioni del PDF dopo i foglietti
    node t.mjs stringi,appunti light              # il segno della scheda quando la finestra cambia larghezza; le sezioni degli appunti

- `src/panes.js`: l'albero dei pannelli (`LAY`, al più `PANE_MAX` = 4), le intestazioni (`.pane-head`), i file aperti
  della finestra (`BUF`, dal più recente), `layFit` (nessun pannello nasce sotto il minimo), `stage` (il moto).
- `src/switcher.js`, `switcher.css`: la tavola dei file aperti. `src/drop.js`: il trascinamento, con gli eventi del puntatore.
- `src/margin.js`: la barra destra. Le schede hanno un gruppo (`g`: `nota`, `pdf`, `svg`, `docx`, `vault`); `ctxKind()` dice
  il tipo del file a fuoco, `curIx()` la scheda che si vede; `M.side`, `M.vtab`, `M.last` sono il ricordo. Le schede di serie
  stanno in `vault.js` (`marginDefault`, chiave `fub-sim-margine-3`).
- Il disegno: `src/svg-*.js`, `svg.css` e `svg-modi.css` (vedi «Versione 18» e «Versione 26»). Il documento e il foglio: «Versione 13».
- «Cita nella nota»: `src/cite.js` e `cite.css` (vedi «Versione 19»).
- I workspace salvati: `src/workspaces.js` e `ws.css` (vedi «Versione 20»).
- Gli avvisi nella campanella, lo scorrimento legato, la ripresa: «Versione 21».
- Nelle scene: dopo `keyboard.press('Escape')` durante un trascinamento serve comunque `mouse.up()`.
- In `scene.mjs` le scene di prima che cliccano le linguette (`.tablist .tab`, `PANES[0].tabs`) non valgono più: le linguette
  non ci sono. Restano buone `base`, le scene del grafo, delle impostazioni e del PDF.
- L'editor usa anche le classi `ph`, `ph-n`, `sw`: nella cornice si chiamano `pane-head`, `ph-count`, `sw-card`.


## Versione 13: il documento e il foglio di calcolo

    node t.mjs dx,dxsez,dxcmd,dxrev light         # scena-ufficio.mjs: il documento (vassoio, comandi, revisioni e commenti)
    node t.mjs dxviste,dxlayout,dxpenna dark      # le tre viste, margini e oggetti, la penna
    node t.mjs xl,xlscrivi,xlformato light 1840   # scena-foglio.mjs: il foglio (formule, puntamento, formati); a 1840 Home mostra più comandi
    node t.mjs xldati,xltabella,xlvarie light 1840  # ordina, filtra, tabella, riempimento, somma automatica, riquadri bloccati
    node t.mjs xlcommenti,xltrova,xlfogli,xlvista light 1840
    node t.mjs xlsw,xldue light                   # la miniatura nella tavola dei file; foglio e documento affiancati
    node ../monta.mjs out.png a.png b.png         # più foto in colonna, per guardarle insieme

- `src/office.js`, `office.css`: ciò che i due editor hanno in comune. `ofBar(spec)` è il vassoio a sezioni (un comando è
  `{ id, name, icon | glyph, key, pri, on, off, val, run, arrow, split }`; `fit()` nasconde per `pri` e riempie «Altro»);
  `ofPop`, `ofList`, `ofColors`, `ofZoomBox` sono i riquadri.
- Il documento: `docx.js` (pagine, scrittura, storia), `docx-bar.js` (le sezioni: `dxBarSpec`; barretta, trova),
  `docx-side.js` (commenti, revisioni, riquadri), `docx.css`.
- Il foglio: `xlsx-calc.js` (celle, formule, formati: niente di grafico; una funzione in più è una riga in `XL_FN`),
  `xlsx.js` (file d'esempio, geometria, disegno sulle due tele), `xlsx-edit.js` (selezione, tastiera, scrittura, puntatore,
  linguette, `xlMake`), `xlsx-ops.js` (ogni comando, sempre attraverso `xlDo`), `xlsx-bar.js` (le sezioni: `xlBarSpec`),
  `xlsx-side.js` (i riquadri della barra destra), `xlsx.css`.
- Un comando in più nel foglio: la funzione in `xlsx-ops.js` e una riga nella sua sezione in `xlBarSpec`.
- Gli innesti nella cornice: `MODES.docx` / `MODES.xlsx` (`sheet.js`), i gruppi `docx` e `xlsx` della barra destra
  (`margin.js`), le miniature della tavola (`switcher.js`), `window.__fub.DX` e `.XL` per le scene (`boot.js`).
- Le figure dei due editor stanno in fondo a `src/icons.js` (da `o-home` in giù). Per guardarle ingrandite, giorno e notte:
  `node ../figure.mjs tavola.png o-home o-insert currency …` (senza nomi: tutte).
- La riga sotto al foglio: `statusFit()` in `sheet.js` (`row`, `float`, `none`) e le sue regole in `frame.css`.
- «Aiuti dei tasti» (`chrome.keys`, proposta): `settings-data.js`, `SET_FX` in `settings.js`, `:root[data-keys]` in `switcher.css` e `overlays.css`.

## Versione 66: grafica ripulita e stretta animata prima di «oltre il bordo» (SVG)

- **Grafica:** i riquadri non hanno più uno sfondo proprio (una regola vecchia, `.svb-rib[data-pinned] .fbx`, vinceva e disegnava scatole nella scatola); restano solo filetti corti tra un riquadro e l'altro. Icone compatte senza bordi, come le righe della 58. Titoli mai tagliati coi puntini: quando la fascia si stringe compare il titolo corto (`.fbx-ts`). Il nome dello strumento sotto il puntatore copre il titolo invece di allargare il riquadro. Il menu `⋯` del riquadro compare sopra la fine del titolo, con una sfumatura del colore della fascia (`--v64-bg`). Gli occhi di trascinamento non coprono più il titolo: col mouse si prende tutta la testatina (il titolo si scurisce), con la tastiera resta il bottone e Invio apre il menu.
- **Stretta in tre gradini (`data-density` 0 · 1 · 2, `layoutRib`):** prima si stringono spazi e margini (variabili `--bx-px`, `--tl-w`, `--rw-gap`…), poi i riquadri secondari raccolgono le etichette (righe → icone, medaglioni senza nome, da destra), poi ciò che resterebbe troppo stretto va **oltre il bordo** (pila destra, da destra; i «Sempre aperto» per ultimi; il primo riquadro mai). Alla fine si recupera tutto il recuperabile: rientrano i riquadri, tornano le etichette, si allargano gli spazi. Le cartelle automatiche e il `+N` sui singoli riquadri restano solo come ultima risorsa o scelta esplicita.
- **Animazione «stringi e scivola»:** ogni nuovo calcolo fotografa la fascia (`snapRibGeometry`, anche prima di ricostruirla in `fillRib`) e anima con FLIP riquadri e strumenti verso il nuovo posto (solo `transform`, con un piccolo rimbalzo); chi raccoglie le etichette fa un mezzo «sbuffo», chi esce vola verso la pila. Le misure usano solo `offsetWidth` e l'altezza della fascia non cambia mai.
- **Misure stabili:** la fascia flottante si misura con tutto lo spazio della finestra e poi torna sotto la sua scheda (prima una scheda lontana a destra riduceva lo spazio e la fascia sbordava); la pila ha larghezza fissa (58 px), così il suo contenuto non cambia lo spazio dei riquadri; il vassoio della pila si chiama «Oltre il bordo».

    node t.mjs asvg light 1440 1     # scena 4b: stretta animata, zero tagli, altezza fissa, ritorno identico

## Versione 65: rifiniture Fase 2 su SVG (hover a 0 px, drag identico, menu azioni barra ed etichette opzionali)

Quattro rifiniture mirate sull'editor SVG a chiusura della Fase 2 (`src/svg-barra.css`, `src/fub-barre.js`, `scena-astuccio.mjs`):

- **Hover matematicamente a 0 px di spostamento:** testata `.fbx-h` vincolata alla larghezza del corpo (`width: 0; min-width: 100%`), occhi di trascinamento `.fbx-grip` in sovrimpressione a sinistra, bottone `⋯` a larghezza fissa (`opacity: 0 → 1`) e puntina `.svb-row-pin` in sovrimpressione senza cambiare mai `padding-right` delle righe. Passare su testate, righe, icone compatte o medaglioni (anche con nome live `[data-v64-live]`) non cambia mai la larghezza né sposta i vicini.
- **Trascinamento dei riquadri fedele al pixel:** la carta sollevata `.fbx-lift` ora porta la stessa classe `.svb-v64` (con `data-v64`, `data-rib-labels`, `data-pinned` e larghezza identica) della fascia, mantenendo l'aspetto esatto del riquadro durante tutto il trascinamento.
- **Pulsante unico «Azioni della barra»:** sostituiti i due bottoni `Fissa` e `Chiudi` sul lato destro della fascia con un unico pulsante `⋯` discreto (con puntino verde quando la barra è fissata) che apre il menu completo della barra: *Fissa la barra sopra il foglio*, *Etichette degli strumenti*, *Barra preferiti visibile*, *Aggiungi un riquadro…*, *Nuova scheda…*, *Personalizza…*, *Rimetti le schede di serie* e *Chiudi la fascia*.
- **Mostra/nascondi etichette degli strumenti (`st.ribLabels`):** attivabile dal menu azioni della barra o da `Personalizza → Schede e riquadri` (salvato nel browser); in modalità *Solo icone* (`data-rib-labels="off"`) i medaglioni si compattano senza testo, i gruppi `Righe` scalano a `Icone compatte` e al passaggio su qualsiasi strumento il nome appare dal vivo accanto al titolo del riquadro.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light

## Versione 64: veste pulita 58/59 evoluta con 4 tipi di riquadro, auto-arrangiamento a 4 stadi e continuità sulla pila destra (Fase 1 su SVG)

Ripristinata l'estetica pulita e ariosa della **58/59** sull'editor SVG (`data-v64="on"`, `src/svg-barra.css`, `src/fub-barre.js`), unendola alla personalizzazione dei riquadri, a **4 tipi di riquadro**, a un **auto-arrangiamento progressivo a 4 stadi** e alla **continuità visiva e fisica** quando un riquadro sfora nella pila destra:

- **Estetica 58/59 senza scatole pesanti:** una sola fascia continua (`var(--sheet)` flottante, `var(--sheet-2)` fissata), zero cornici grigie attorno ai singoli riquadri a riposo, sottili filetti verticali (`data-v64-sep="true"`) solo tra riquadri visibili, titolino maiuscolo discreto, occhi di trascinamento e menu `⋯` a comparsa solo al passaggio sulla testatina.
- **Quattro tipi di riquadro (`setBoxView` / menu `⋯` / `Personalizza`):**
  1. **Medaglioni (`tiles`):** icone grandi con nome breve sotto, identici ai principali della 58.
  2. **Righe a 2 livelli (`rows`):** icona + nome intero leggibile su 2 righe, identiche ai secondari della 58.
  3. **Icone compatte (`icons`):** griglia ordinata a 2 righe di sole icone (`28×25 px`) per altissima densità; passando col puntatore su qualsiasi icona il nome appare dal vivo accanto al titolo del riquadro (`[data-v64-live]`).
  4. **Cartella (`folder` / `size: 'fold'`):** tessera verticale leggera nello stile dei medaglioni 58 con linguetta cartella, badge numerico in alto a destra, nome breve e freccina `▾`; doppio clic sulla testatina di un riquadro aperto lo chiude subito in Cartella; al clic si apre elasticamente sul posto con `Apri nella barra` / `Tieni aperto`.
- **Auto-arrangiamento progressivo a 4 stadi (`layoutRib`, senza resize manuale a pixel):**
  1. **Stadio 1 (Tutto aperto):** tutti i riquadri nel loro formato scelto.
  2. **Stadio 2 (Compattazione locale sul posto):** prima di chiudere qualsiasi riquadro, i gruppi `Automatici` `rows` scalano a `icons` (tenendo visibili tutti i comandi in metà larghezza) o riducono le colonne eccedenti aprendo un discreto `+N` locale sulla testatina.
  3. **Stadio 3 (Trasformazione in Cartella sul posto):** se un vicino è `Sempre aperto` o nello schermo diviso (`418 px`), i riquadri secondari si trasformano in Cartelle riconoscibili con FLIP sui vicini e recupero virtuoso dello spazio (appena una cartella libera spazio, i riquadri prima di lei tornano a distendersi).
  4. **Stadio 4 (Continuità oltre la larghezza massima — Pila destra):** se perfino le Cartelle sforano (es. 9 riquadri nella stessa scheda), la pillola destra mostra le **micro-icone reali** (fino a 3) dei riquadri raccolti + elenco nomi al passaggio; i riquadri che escono scivolano fisicamente verso la pila destra (`animateFlowOut`, che risponde con un rimbalzo verde `svb-more-pulse`), e quelli che rientrano scivolano fuori dalla pila (`animateFlowIn`). Dentro il vassoio della pila destra ogni riquadro mantiene la propria sezione e il pulsante **`Porta in vista`** (`bringBoxIntoView`). Il calcolo di larghezza è immune ai `transform` delle animazioni in corso.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light

## Versione 63: Bento Scrittoio e animazioni fisiche sull'editor SVG

Rifatta da zero la barra multifunzione dell'editor SVG (`v61: true` su `fbAttachSvg`, CSS dedicato sotto `[data-bento="on"]` / `[data-v61="on"]` in `src/svg-barra.css` e motore evoluto in `src/fub-barre.js`) sullo stile **Bento Scrittoio** (Alternativa J) coerente con Fub e con animazioni fisiche curate nei minimi dettagli:

- **Estetica Bento pulita e coerente con Fub:** fascia più compatta (`72 px` invece di `90 px`) in un vassoio traslucido a raggi morbidi (`16 px`, `backdrop-filter: blur(18px) saturate(1.18)`), blocchi Bento arrotondati (`12 px`) senza testate grigie maiuscole; bottoni quadrati (`38×36 px`) rialzati su superficie foglietto con bottone `+N` integrato della stessa identica altezza; didascalia sobria in basso (`.bnt-foot`) che mostra il nome del gruppo e lo strumento attivo in verde (`Selezione · Scegli`) e aggiorna il nome dal vivo al passaggio del puntatore su qualsiasi icona (`[data-bnt-live]`). I blocchi compatti (`.bnt-cap`, `74–98 px`) mostrano l'icona con il bollino del numero nell'angolo e l'etichetta breve sotto, accendendosi di verde pieno quando contengono lo strumento attivo.
- **Animazioni fisiche di fascia alta:**
  - **Shared-Element Morph reale (`openMore` / `closeMore`):** l'isola espansa (`.svb-more-pop[data-bento="on"]`) nasce esattamente sopra il rettangolo del blocco Bento sorgente (`getBoundingClientRect()`), morphando elasticamente (`SVB_SPRINGS.bloom`) da `dx, dy, sx, sy` fino alla forma espansa mentre il blocco sorgente affonda a impronta (`opacity: 0.16; scale(0.94)`) e i blocchi vicini arretrano (`opacity: 0.56; scale(0.972)`). Le voci interne entrano con onde radiali scaglionate dal centro del blocco (medaglioni Bento `.bnt-mtile` per gruppi a icone come `Forme base`, griglia pulita a 2/3 colonne per gruppi a righe come `Punti`). La chiusura richiude il morph all'indietro dentro il blocco sorgente; scegliendo uno strumento il blocco conferma con un rimbalzo tattile (`scale(1.065) → 1`).
  - **Pillola attiva scorrevole (`.bnt-active-pill`):** dentro ogni blocco aperto un cursore verde bosco scivola fisicamente da uno strumento all'altro con molla `runSpring('snap')` e leggero allungamento elastico in volo.
  - **Tattilità e adattamento continuo:** sollevamento elastico sui bottoni (`translateY(-2.5px) scale(1.055)` al passaggio, `scale(0.91)` al clic), morph di larghezza/posizione della fascia al cambio scheda, trascinamento `lift.js` dei blocchi dal piede o dal blocco compatto, apertura a molla (*spring-loaded*) su schede e blocchi compatti, transizioni FLIP su `Automatica / Sempre aperto / Compatto`, e copertura totale `21/21` senza tagli né `+15` anonimi anche nello schermo diviso a `418 px`.
  - **Tastiera e moto ridotto:** corretto `onEsc` in `src/fub-barre.js` perché `Escape` su un menu contestuale aperto chiuda solo il menu (anche in modalità moto ridotto dove il menu viene rimosso in modo sincrono), lasciando aperta la fascia Bento.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light

## Versione 62: dimensione intelligente a capsule esplodibili (via il resize manuale su SVG)

Sostituito il ridimensionamento manuale a pixel (`.fbx-size`) sull'editor SVG (`v61: true`) con una gestione semantica e adattiva basata su **capsule esplodibili** (`src/fub-barre.js`, `src/svg-barra.css`):

- **Tre scelte chiare al posto dei pixel (`box.size`):** dal menu `⋯` di ogni riquadro (o da `Personalizza → Schede e riquadri`) si sceglie fra **Automatica** (di serie: si adatta allo spazio), **Sempre aperto** (priorità alta nella fascia) e **Compatto (esplodibile)** (capsula compatta con icona, titolo corto e contatore, che al clic esplode elasticamente con tutti gli strumenti). Un doppio clic sulla testata di un riquadro aperto lo ripiega subito in capsula; dal riquadro esploso il bottone `Apri nella barra` / `Tieni aperto` lo riapre con animazione morbida FLIP sui vicini.
- **Dimensionamento intelligente a 4 livelli (`layoutRib`):**
  1. Comprime dolcemente solo le righe compatte dei riquadri secondari (mai i medaglioni principali) fino a 2 colonne senza lasciare spazi bianchi vuoti.
  2. Quando lo spazio non basta, ripiega uno alla volta i riquadri secondari `Automatici` in **capsule esplodibili** (`.fbx[data-folded="true"]`, larghe 74–104 px): così su 1440 px `Selezione` (5/5) e `Disegno` (5/5) restano integri affiancati alle capsule `Punti (11 ▾)` e `Modifica (8 ▾)`, e in `Testo e vista` restano integri `Testo` (4/4) e `Naviga` (4/4) accanto alla capsula `Testo vert. (3 ▾)`. Quando una capsula libera spazio, i riquadri rimasti aperti si allargano automaticamente a sfruttarlo.
  3. Su pannelli stretti (es. pannello affiancato a 418 px), comprime i medaglioni del primo riquadro mantenendo comunque visibili e riconoscibili le capsule accanto (`Forme base +3` + `Curve 7` + `Taglio 8`, senza più l'anonimo `⋯ +15`).
  4. Solo nei casi estremi sposta le ultime capsule nel `+N` generale, garantendo matematicamente zero tagli e zero voci perse.
- **Esplosione elastica su misura e trascinamento completo delle capsule:** il vassoio esploso si dimensiona a 1, 2 o 3 colonne in base a numero e lunghezza dei nomi (zero troncamenti inutili), fiorisce elasticamente dal centro della capsula con ingresso scaglionato delle voci (`SVB_SPRINGS.bloom` + `tile`), e la capsula stessa si trascina dalla sua superficie per riordinarla o spostarla su un'altra scheda; trascinando un singolo strumento sopra una capsula per `380 ms`, questa si apre a molla (*spring-loaded*) durante il trascinamento.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light

## Versione 61: barra SVG rifinita (grafica, animazioni fisiche, popover su misura e adattamento intelligente)

Passaggio mirato di qualità sull'editor SVG (`v61: true` su `fbAttachSvg`, stili confinati sotto `[data-v61="on"]` in `src/svg-barra.css` e motore evoluto in `src/fub-barre.js`), pronto per essere esteso agli altri 5 editor una volta confermato:

- **Grafica e gerarchia più pulite:** vassoio traslucido a raggi morbidi (`14 px`, `backdrop-filter: blur(14px)`), riquadri `.fbx` alti `90 px` su superficie foglietto chiara/scura con filetti sottilissimi e zero doppie cornici pesanti; medaglioni ariosi (`34×30 px`) e griglie a 2 righe da `28 px`; segnalino preferiti ultra-discreto (puntino verde di `5 px` a riposo, che si apre nella puntina al passaggio senza mai coprire il testo); rimosso il secondo `+` duplicato dentro la fascia; barretta verde sotto la scheda chiusa che contiene lo strumento attivo; colonnina destra sottile e centrata; etichette italiane brevi e leggibili su tutti gli strumenti secondari (`SVG_SHORT`).
- **Popover `+N` su misura:** addio alla scatola fissa da `492 px` semivuota: ora si dimensiona esattamente al contenuto (`1` colonna per `<= 4` voci, `2` colonne da `5` in su), ancorato direttamente sotto il riquadro che lo apre e con il bottone morbido `Allarga tutto`.
- **Animazioni e fisica viva:** cambio scheda con **morph elastico** di larghezza e posizione della fascia flottante (`runSpring('snap')`) più ingresso direzionale dei riquadri (`±16 px`, scaglionati di `24 ms`) e fioritura radiale all'apertura; molla morbida (`spring('soft')`) su doppio clic, cambio formato `Medaglioni ↔ Righe` e larghezza da menu; trascinamento dei riquadri con fisica completa stile `lift.js` (inseguimento `rAF`, inclinazione legata alla velocità, calamita sul posto, atterraggio FLIP e volo-restringimento dentro la scheda bersaglio); pausa tattile di `85 ms` al clic su uno strumento prima di richiudere la fascia flottante; micro-entrata delle voci quando allarghi un riquadro dal bordo destro.
- **Adattamento intelligente in ogni situazione:** compressione proporzionale a 2 stadi in `layoutRib()` — prima comprime le colonne in eccesso lasciando visibili tutti i riquadri affiancati (senza mai scavare buchi bianchi sotto testate larghe), e solo su pannelli davvero stretti (`760 px` o pannello affiancato al 50%) sposta interi riquadri nel `+N` generale, riaprendo lo spazio sui riquadri rimasti visibili e garantendo matematicamente che nessuna voce venga mai tagliata o persa.
- **Schede *spring-loaded* e tastiera completa:** trascinando un singolo strumento sopra un'altra scheda in alto per `380 ms`, quella scheda si apre da sola durante il trascinamento per posarlo esattamente nel riquadro e nella posizione voluta (oppure rilasciandolo subito si sposta lì con toast `Mostra`). Tastiera: frecce `←/→/Home/End` fra le schede, `↓` per entrare nei comandi, frecce + guida magnetica temporanea su `.fbx-size`.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light

## Versione 60: barra superiore a schede personalizzabili e riquadri ridimensionabili su tutti gli editor

Riorganizzata l'intera barra superiore di tutti e sei gli editor (SVG Completo e Semplice, DOCX/ODT, XLSX/ODS, PDF, Excalidraw e Lavagna) sul modello «accorpa e organizza» della barra destra di Fub (`src/fub-barre.js`, `src/svg-barra.css`, `src/svg-barra.js`):

- **Zero schede mezze vuote (accorpamento intelligente di serie + fascia flottante su misura):** le sezioni corte sono state accorpate in schede piene e bilanciate di serie (DOCX: `Scrittura`, `Inserisci e pagina`, `Disegna e revisione`; XLSX: `Home`, `Formule e dati`, `Inserisci e foglio`; PDF: `Scrivi e annota`, `Forme e pagina`; Excalidraw: `Disegna`, `Scegli e vista`; Lavagna: `Lavagna`; SVG Completo: `Disegna`, `Forme e taglio`, `Trasforma`, `Testo e vista`; SVG Semplice: `Disegna`, `Testo e aiuti`). Inoltre in modalità flottante la fascia si adatta alla larghezza esatta dei propri riquadri (`width: fit-content`), eliminando ogni spazio vuoto morto a destra.
- **Schede personalizzabili come nella barra destra:** bottone `+` accanto alle schede per accendere/spegnere riquadri o creare una nuova scheda; doppio clic, `F2` o tasto destro sulla scheda per cambiare **nome e figura sul posto** (`iconPick`), riordinare le schede, eliminarle (con `Annulla`) o rimettere quelle di serie. Le schede contestuali (`Tabella`, `Oggetto`) restano automatiche.
- **Riquadri orizzontali modulari e ridimensionabili (`.fbx`):** ogni gruppo di comandi è una vera scheda con mini-testata `.fbx-h` (maniglia a due occhi di Fub `gripEyes()`, titolo, menu `⋯` con larghezza `Quanto il contenuto / Compatto / Spazio restante`, aspetto `Medaglioni grandi / Righe compatte`, sposta in un'altra scheda o togli con `Annulla`) e **bordo destro trascinabile** (`.fbx-size`) con **guide magnetiche verticali** (`.fbx-guide`: «tutto il contenuto», «compatto», «come «…»», «un terzo / metà / spazio restante»; `Alt` libero; doppio clic per tornare a `fit`; accessibile anche con le frecce da tastiera).
- **Badge `+N ▾` per singolo riquadro:** restringendo un riquadro, gli strumenti che non entrano non vengono mai tagliati ma passano in tempo reale nel badge `+N ▾` sulla testata di quel riquadro (che apre un riquadro elastico dedicato con pulsante `Allarga tutto`).
- **Accorpamento diretto con trascinamento dalla testata + trascinamento strumenti tra riquadri:** afferrando la testata `.fbx-h` di un riquadro puoi riordinarlo nella scheda (con animazione FLIP orizzontale) oppure trascinarlo sopra un'altra scheda in alto per spostarcelo (o sopra `+` per creare una scheda nuova con quel riquadro dentro). Afferrando un singolo strumento puoi spostarlo dentro il suo riquadro, trasferirlo in un altro riquadro della scheda (adattandosi tra medaglioni e righe) oppure copiarlo/riordinarlo/toglierlo dalla barra preferiti.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/fub-barre.js`.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light
                                  # scena-astuccio.mjs: verifica su tutti e 6 gli editor il ridimensionamento
                                  # col mouse (.fbx-size) con comparsa del badge +N e ripristino al doppio clic,
                                  # il trascinamento di un riquadro su un'altra scheda (accorpamento) e su +
                                  # (nuova scheda), il trasferimento di uno strumento tra due riquadri,
                                  # la rinomina sul posto, zero tagli a riposo e su 760 px, e barra preferiti

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).
- Lo stato si legge da `window.__fub.barre` (`fbApi()`): `get`, `reset`, `pinned`, `favOn`, `favLabels`, `openTab`, `openCust`, `setBoxWidth`, `moveBox`, `state`.

## Versione 59: barra multifunzione unificata, Altro e barra preferiti su tutti gli editor (DOCX, XLSX, PDF, Excalidraw, Lavagna)

Lo stesso sistema dell'editor SVG (v58) è stato portato su tutti gli altri editor di Fub con un unico motore condiviso (`src/fub-barre.js`, `src/svg-barra.css`), mantenendo lo stesso stile minimale, le stesse molle elastiche (`SVB_SPRINGS`), il trascinamento a zero tagli e tutte le possibilità di personalizzazione (l'editor Markdown delle note resta invece l'artifact approvato e non viene toccato):

- **DOCX e ODT (`docx-view.js`, `docx-bar.js`, `fub-barre.js`):** barra superiore ferma (`Home`, `Inserisci`, `Disegna`, `Layout`, `Revisione` più le categorie contestuali `Tabella` e `Oggetto`), fascia orizzontale flottante o fissabile con tutti i controlli nativi intatti (campo valore `Stile`, `Carattere`, `Misura`, barre tinta live con freccina tavolozza su `Colore` ed `Evidenzia`), strumenti di inchiostro (`Seleziona`, `Penna`, `Evidenzia`, `Gomma`, `Lazo`, le 6 penne rapide `Biro`, `Stilografica`, `Pennarello`, `Matita`, `Pennello`, `Calligrafica` e il riquadro `Tratto`) integrati dentro `Disegna` senza doppio astuccio, barra preferiti personalizzabile in basso/sinistra/destra; in modalità `Lettura` la fascia e i preferiti si ritirano lasciando lo striscione silenzioso.
- **XLSX e ODS (`xlsx-edit.js`, `fub-barre.js`):** stesse categorie ferme (`Home`, `Inserisci`, `Formule`, `Dati`, `Revisione`, `Visualizza`, più `Tabella` contestuale), pillola `Altro` per le voci in eccedenza, `Formato numero`, tavolozze `Colore` e `Sfondo` con freccia dedicata, pulsante diviso `Somma automatica` e barra preferiti posizionabile sui tre lati.
- **PDF, Excalidraw e Lavagna (`pdf-tools.js`, `obs-exv.js`, `obs-canvas.js`, `fub-barre.js`):**
  - **PDF** (in `Modifica`; `Visualizzazione` invariata): categorie `Naviga`, `Scrivi`, `Forme`, `Annota`, campione colore live nella barra in alto e riquadro `Stile` ancorato sotto la fascia senza chiuderla.
  - **Excalidraw** (sul foglio intero in `Modifica`; le schede incastrate nelle note restano invariate): categorie `Scegli`, `Forme`, `Linee`, `Tratto`, interruttore `Tieni` e campione stile nella barra in alto.
  - **Lavagna** (fuori da `Sorgente`): categorie `Naviga` (con `Annulla`, `Ripeti`, `Adatta`) e `Aggiungi`.
- **Calcolo esatto della pillola `Altro` su finestre strette (`svg-barra.js`, `fub-barre.js`):** durante il calcolo dell'overflow voce-per-voce da destra a sinistra, la pillola `Altro` riserva subito la larghezza massima del contatore prima della misura, eliminando i 15 px di sbordo su finestre strette (`760 px`).

Le differenze dall'app, ognuna col suo perché, stanno nei commenti in testa a `src/fub-barre.js` e `src/svg-barra.js`.

    node t.mjs asvg,adocx,axlsx,apdf,aexv,acanvas light
                                  # scena-astuccio.mjs: verifica su tutti e 6 gli editor (SVG, DOCX, XLSX,
                                  # PDF, Excalidraw, Lavagna): 0 px spostamento categorie, zero tagli a riposo
                                  # e durante il trascinamento, Altro elastico, controlli ricchi (Stile, tavolozze
                                  # colore, Disegna integrato senza doppio astuccio, Stile PDF/Excalidraw),
                                  # copia/riordino/rimozione preferiti, maniglia laterale, Personalizza 2 schede
                                  # e modalità Lettura/Visualizzazione/Sorgente pulite

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).
- Lo stato si legge da `window.__fub.barre` (`fbApi()`): `get`, `reset`, `pinned`, `favOn`, `openCat`, `openCust`, `state`.

## Versione 58: trascinamento a zero tagli, overflow voce-per-voce e riordino preciso a 2 righe (SVG)

Risolti tutti i casi limite del trascinamento e dell'adattamento in larghezza nella fascia multifunzione e nella barra preferiti:

- **Zero elementi tagliati durante il trascinamento (`src/svg-barra.css`, `src/svg-barra.js`):** avviare un trascinamento su una categoria che non aveva `Altro` (`Forme`, `Scegli`, `Taglia`, `Testo`, `Vista`) non inserisce più la pillola dentro il flusso orizzontale della fascia (che sottraeva ~86 px e tagliava le voci più a destra); al suo posto compare un **vassoio galleggiante esterno** (`⋯ Sposta in Altro`) agganciato sotto l'angolo destro della fascia, con 0 px di spostamento sulla fascia.
- **Overflow voce-per-voce da destra a sinistra:** quando una categoria supera la larghezza disponibile (o promuovi uno strumento nei Principali), `svbLayoutRib` sposta in `Altro` solo le singole voci più a destra che non entrano invece di far sparire di colpo l'intero gruppo; il gruppo sparisce solo quando tutte le sue voci sono passate in `Altro`.
- **Riordino preciso su griglia a 2 righe e trascinamento bidirezionale con `Altro` aperto:** nei gruppi secondari a 2 righe l'inserimento usa una barra orizzontale sopra/sotto la riga (così scambiare riga superiore e inferiore nella stessa colonna funziona al primo colpo); iniziare un trascinamento dalla fascia mentre `Altro` è aperto lascia aperto `Altro` per rilasciare direttamente dentro `Spostati in Altro` (anch'esso riordinabile); `Altro` riserva sempre spazio sopra la barra preferiti in basso così non la copre mai su finestre strette; `Esc` chiude sempre `Altro` o la fascia flottante anche subito dopo un trascinamento; bloccato il trascinamento nativo del browser e aggiunto lo scorrimento automatico sui bordi della barra preferiti quando ha molte icone.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf light
                                  # scena-astuccio.mjs: verifica 0 px di taglio durante il trascinamento
                                  # in Forme + vassoio galleggiante Altro, promozione di Riflesso con
                                  # tutte le sezioni ancora visibili, scambio riga 0 <-> riga 1 su voci
                                  # disabilitate (Raggruppa <-> Separa), rilascio diretto in Altro aperto,
                                  # riordino voce disabilitata nei preferiti e vassoio inferiore con barra nascosta

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).

## Versione 57: medaglioni leggeri a sinistra, pillola «Altro» e posizionamento esatto nella fascia (SVG)

Tre rifiniture mirate sull'editor SVG per un aspetto più pulito e il controllo completo sulla disposizione di ogni strumento:

- **Funzioni principali a sinistra più leggere** (`src/svg-barra.css`, `src/svg-barra.js`): tolti i riquadri grigi pieni dietro ogni tessera a riposo; ogni strumento principale ora usa un medaglione morbido sull'icona (che si illumina con la tinta d'accento di Fub quando è attivo) ed etichetta pulita sotto, coerente sia in modalità flottante sia fissata.
- **Pillola compatta «Altro»:** al posto della colonna ingombrante sul bordo destro c'è una pillola snella centrata in altezza (`⋯ +N ▾`, 28 px) con freccina che ruota all'apertura e tinta d'accento se lo strumento attivo è al suo interno.
- **Posizionamento esatto nella fascia e copia/rimozione nei preferiti:**
  - Trascina qualsiasi strumento o azione dalla fascia o dal riquadro `Altro` nella posizione esatta dentro **Principali**, dentro qualsiasi **gruppo** della fascia o dentro **Altro** (durante il trascinamento la pillola `Altro` compare anche sulle categorie che non avevano eccedenze).
  - Trascina dalla fascia o da `Altro` dentro la **barra preferiti** per creare una copia nella posizione esatta (anche se la barra preferiti era nascosta, compare un vassoio di rilascio in basso); riordina i preferiti trascinandoli dentro la barra o toglili tirandoli fuori.
  - Tutto funziona anche senza trascinare: pulsantino `↑` nel riquadro `Altro`, menu completo al clic destro su ogni voce e nuova scheda **Fascia multifunzione** dentro **Personalizza** (con ripristino per singola categoria). Ogni scelta si salva nel browser.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf light
                                  # scena-astuccio.mjs: verifica medaglioni principali, pillola Altro
                                  # compatta, trascinamento reale Vortice da Altro al 2° posto dei
                                  # principali, Libera dai principali in Altro, copia e rimozione di
                                  # Vortice dalla barra preferiti e scheda Personalizza → Fascia

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).

## Versione 56: riquadro elastico «Altro» al posto dello scorrimento orizzontale (SVG)

La fascia multifunzione orizzontale dell'editor SVG non scorre più in larghezza: quando una categoria ha più gruppi o strumenti di quanti entrano nella fascia visibile (per esempio `Trasforma` o `Tratto`, oppure qualsiasi categoria su finestre strette), ciò che eccede viene raccolto automaticamente in un pulsante **`Altro` (`⋯ +N`)** sul lato destro, che apre un **riquadro elastico compatto (non a tutta larghezza)** con lo stile della v54:

- **Nessuno scorrimento orizzontale né voci tagliate a metà** (`src/svg-barra.css`, `src/svg-barra.js`): `svbLayoutRib` misura la larghezza reale della fascia al cambio categoria e a ogni ridimensionamento, nasconde pulitamente i gruppi secondari da destra a sinistra finché tutto ciò che resta entra senza tagli, e porta ogni gruppo nascosto dentro `Altro`.
- **Riquadro compatto elastico «Altro»:** cliccando `Altro`, subito sotto il pulsante sboccia con la molla elastica di Fub un riquadro compatto (`min(476 px, 100% - 24 px)`), suddiviso per sezioni a 2 colonne senza bordi con scorciatoie da tastiera e puntina per fissare direttamente qualsiasi funzione nella barra preferiti (rimanendo aperto finché fissi).
- **Segnale dello strumento attivo e chiusura naturale:** se lo strumento attivo vive dentro `Altro`, il pulsante `Altro` si evidenzia con icona in tinta d'accento e sfondo attivo; un clic fuori o `Esc` chiude prima il riquadro `Altro` (lasciando aperta la fascia se fissata, oppure chiudendo anche la fascia se flottante).

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf light
                                  # scena-astuccio.mjs: verifica 0 px di spostamento sulle categorie,
                                  # zero scorrimento/tagli orizzontali su Forme e Trasforma, chiusura
                                  # flottante al clic fuori, fissaggio fascia, apertura del riquadro
                                  # compatto Altro, pin e scelta di Vortice con segnale attivo su Altro,
                                  # Tratto › Altro, Scegli completo e ripiegamento finale

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).

## Versione 55: fascia multifunzione orizzontale (flottante o fissabile) per l'editor SVG

La barra superiore fissa dell'editor SVG (v54, 0 px di spostamento al clic) apre ora una **fascia multifunzione orizzontale lunga e bassa (~90 px)** invece di un riquadro verticale alto, pensata per lasciare libero il foglio e ricordare la praticità delle barre di Word/Office mantenendo lo stile minimale e le molle elastiche di Fub:

- **Organizzazione orizzontale a gruppi affiancati** (`src/svg-barra.css`, `src/svg-barra.js`): ogni categoria si divide in gruppi separati da un filo sottile verticale, con il gruppo principale a tessere tattili (`58 px` di altezza) e i gruppi secondari/azioni in griglie compatte a 2 righe della stessa altezza esatta (`28 + 2 + 28 px`). `Forme`, `Vista`, `Taglia`, `Testo` e le categorie Semplice entrano per intero senza scorrimento; le categorie molto ricche (`Trasforma`, `Tratto`) scorrono dolcemente in orizzontale anche con la rotella del mouse e con frecce laterali leggere.
- **Flottante di serie, fissabile sopra il foglio:** di serie la fascia sboccia elasticamente dal bottone cliccato sopra il bordo alto del disegno e si ritira dopo una scelta o cliccando fuori. Col tasto puntina sul bordo destro (`Fissa la barra multifunzione`) entra nel flusso sopra il foglio senza coprire mai il disegno (che si riadatta da solo) e resta aperta al cambio categoria e al clic sul foglio; il tasto freccia su (`Ripiega`) la sgancia e la richiude.
- **Preferiti e scorciatoie pulite:** ogni tessera e ogni voce della fascia mostra al passaggio del cursore la puntina per fissarla nella barra preferiti; le scorciatoie da tastiera vivono nei suggerimenti al passaggio per mantenere la fascia leggera e leggibile.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf light
                                  # scena-astuccio.mjs: verifica 0 px di spostamento sulle categorie, fascia
                                  # orizzontale bassa (<= 115 px) e lunga quanto la barra, pin su Spirale,
                                  # chiusura al clic fuori, fissaggio stabile su Trasforma/Forme/Scegli/Vista,
                                  # ripiegamento con freccia su e accensione/spegnimento della barra preferiti

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).

## Versione 54: barra superiore ferma con pannelli a esplosione elastica (SVG)

Per eliminare ogni movimento laterale delle categorie nella barra superiore dell'editor SVG (memoria spaziale intatta a 0 px di spostamento), le categorie (`Scegli`, `Tratto`, `Forme`, `Taglia`, `Trasforma`, `Testo`, `Vista` in Completo; `Scegli`, `Forme`, `Linee`, `Disegna`, `Testo` in Semplice) restano sempre inchiodate nella stessa posizione con icona e nome:

- **Pastiglia elastica + pannello che sboccia dal pulsante:** cliccando una categoria, la pastiglia neutra (`--chip`) scivola dolcemente su di essa e subito sotto sboccia elasticamente il pannello completo (origine di trasformazione centrata esattamente sul bottone cliccato, molla fisica dedicata di Fub con leggero rimbalzo).
- **Tessere principali a ventaglio + funzioni complete in un clic:** in cima al pannello le 2–6 tessere degli strumenti principali si aprono a ventaglio in sequenza radiale; subito sotto compaiono in due colonne pulite tutte le funzioni secondarie e le azioni (senza più doppio clic `+N`). Ogni tessera e ogni riga ha la puntina per fissarla nella barra preferiti.
- **Tieni aperto:** un interruttore discreto nell'intestazione del pannello (`Tieni aperto`, salvato nel browser) permette di scegliere se il pannello si ritira elasticamente dopo ogni scelta (di serie) oppure resta aperto per cambiare più strumenti di seguito.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf light
                                  # scena-astuccio.mjs: verifica 0 px di spostamento sulle categorie,
                                  # pannello Forme a 6 tessere + 2 colonne, pin diretto su Spirale,
                                  # Tieni aperto + Stella, passaggio a Trasforma e Scegli compatto,
                                  # Personalizza preferiti e accensione/spegnimento dalla barra in alto

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).
- Estensione agli altri editor (`.docx`, PDF, Excalidraw, Lavagna): rimandata al giudizio dopo la prova dal vivo sull'editor SVG.

## Versione 53: barra multifunzione unificata in alto (SVG) e barra preferiti personalizzabile

Nell'editor SVG (in modalità Modifica) le categorie espandibili salgono nella barra superiore unica (`.gbar.svv-bar`), lo stile grafico di tutti gli editor di disegno diventa minimale e monocromatico come il resto di Fub, e in basso (o sui lati) nasce una **barra preferiti opzionale e completamente personalizzabile**:

- **Barra superiore unificata e minimale** (`src/svg-barra.css`, `src/svg-barra.js`): sostituisce la vecchia barra semivuota (`Pianta della sala grande` + zoom) con un'unica barra piatta da 34 px in stile Fub (`--sheet-2`), senza riquadri annidati né bordi colorati. Le categorie (`Scegli`, `Tratto`, `Forme`, `Taglia`, `Trasforma`, `Testo`, `Vista` in Completo; `Scegli`, `Forme`, `Linee`, `Disegna`, `Testo` in Semplice) esplodono in linea nella stessa barra su capsula neutra (`--chip`), con il verde d'accento riservato esclusivamente all'icona dello strumento attivo; `+N` (o i pannelli stretti) apre un vassoio a due colonne ancorato sotto la barra. A destra restano colore riempimento/contorno, ricerca (`Ctrl /`), menu del disegno, sorgente accanto (`Ctrl U`), zoom e il pulsante puntina per accendere o spegnere la barra preferiti. Il nome del foglio o della selezione scende con discrezione nella banda di stato in fondo, allineata allo zoom corrente.
- **Barra preferiti opzionale e personalizzabile** (`.pdk.svk[data-favbar="on"]`): si attiva o si nasconde con un clic dalla puntina nella barra superiore (o da `Ctrl O`), si sposta in basso, a sinistra o a destra trascinando la maniglia o dal menu, e accetta **qualsiasi strumento o azione di disegno** (Annulla, Ripeti, tutti gli strumenti Semplice/Completo, Duplica, Raggruppa, Separa, Ordine, Allinea, Ruota, Blocca, Nascondi, Griglia, Aggancia, Guide, Contorni, Zoom, Sorgente accanto, Colori e separatori). Si personalizza in tre modi: clic diretto sulla puntina di ogni voce nei pannelli della barra superiore, tasto destro sugli strumenti esplosi o sui bottoni già fissati, oppure pulsante `+` (pannello «Personalizza» con ricerca, filtri per gruppo, riordino `‹ ›`, separatori, `Solo icone` / `Con nomi` e `Ripristina`).
- **Stile minimale esteso agli altri editor** (`src/astuccio.css`): PDF, Excalidraw, Documento › Disegna e Lavagna abbandonano riquadri annidati, contatori numerici e bordi verdi attorno a ogni bottone, adottando la stessa grammatica monocromatica e silenziosa.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/svg-barra.js`.

    node t.mjs asvg,apdf,adocx light
                                  # scena-astuccio.mjs: SVG barra superiore unificata (riposo, Forme esploso in linea,
                                  # vassoio +7 con pin su Spirale, pannello Personalizza con Duplica, barra preferiti a
                                  # sinistra, barra preferiti spenta dalla barra in alto e riattivata), PDF e Documento

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima (insieme a `plsim,plnote,plfs`).
- Lo stato si legge da `window.__fub.svgBarra` (`svbApi()`): `openCat`, `favOn`, `favLabels`, `togglePin`, `addSep`, `moveItem`, `reset`, `openCust`, `state`.
- Toccati anche: `build3.py`, `svg-v27.js`, `svg-tools.js`, `svg-view.js`, `pdf-tools.js`, `palette.js`, `boot.js`.
- Cose da portare nel piano dell'app: barra multifunzione superiore unificata e barra preferiti opzionale/personalizzabile come modello definitivo dell'editor SVG (`tools/editor/toolbar.ts` + `chrome/`), mantenendo lo stile minimale privo di riquadri annidati anche su PDF, Lavagna e Documento › Disegna.

## Versione 52: astuccio a riquadri che esplodono

L'astuccio flottante di tutti gli editor di disegno (SVG Semplice e Completo, PDF in Modifica, Excalidraw, Documento Word › Disegna e Lavagna) passa da una fila stretta di icone nude con tendine nascoste a **riquadri nominati che esplodono al clic**:

- **Da chiuso**: ogni famiglia è un riquadro compatto con icona dello strumento attivo e nome chiaro (per esempio in SVG Completo: `Scegli`, `Tratto`, `Forme`, `Taglia`, `Trasforma`, `Testo`, `Vista`; nel PDF: `Sposta`, `Scrivi`, `Forme`, `Annota`; in Documento › Disegna: `Scegli`, `Inchiostro`). Solo il riquadro dello strumento in mano è acceso di verde.
- **Al clic sul riquadro**: il riquadro esplode in linea dentro la barra mostrando tutti gli strumenti e le azioni principali con icona ed etichetta leggibile, mentre i riquadri fratelli si restringono alla sola icona (come le schede del vassoio DOCX/XLSX) così restano cliccabili con un solo tocco. Se il riquadro ha funzioni secondarie (SVG Completo: `Tratto`, `Forme`, `Trasforma`, `Taglia`, `Testo`, `Vista`), il pulsante `+N` — oppure automaticamente su pannelli stretti o astuccio verticale — apre la plancia a sezioni raggruppate ancorata sopra la barra opzioni, senza mai sovrapporsi.
- **Personalizzabile dalla maniglia**: cliccando la maniglia dell'astuccio (o dallo spazio comandi `Ctrl O` › «Astuccio: riquadri o compatto») si sceglie dal vivo tra **Stile astuccio** (`Riquadri` di serie | `Compatto` classico) e **Dopo una scelta** (`Resta aperto` di serie | `Richiudi`), salvati nel browser.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/astuccio.js`.

    node t.mjs asvg,apdf,adocx light
                                  # scena-astuccio.mjs: SVG Completo (chiuso, Forme esploso, Trasforma, passaggio
                                  # a Semplice), PDF (Scrivi, Forme, menu maniglia con cambio Riquadri/Compatto),
                                  # Documento › Disegna (Inchiostro esploso con punte penna rapide)

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima.
- Lo stato si legge da `window.__fub.astuccio` (`podApi()`): `style`, `autoClose`, `open`, `state`.
- Toccati anche altri pezzi del simulatore: `svg-v27.js`, `pdf-tools.js`, `obs-exv.js`, `docx-bar.js`, `obs-canvas.js`, `palette.js`, `boot.js`.
- Cose da portare nel piano dell'app: valutare questo schema a riquadri che esplodono come astuccio unico degli editor di disegno (`tools/editor/toolbar.ts` e astucci PDF/Lavagna/Documento), tenendo come impostazione la scelta tra riquadri espandibili e barra compatta.

## Versione 51: palco pulito a schede e schermo intero

La pagina del simulatore si divide ora in due schede nella barra fissa in cima, così all'apertura si vede esclusivamente il simulatore senza muri di testo sotto e con la possibilità di portarlo a schermo intero:

- **Scheda «Simulatore»** (attiva all'avvio): mostra solo la sottile barra superiore e la finestra di Fub che riempie comodamente lo schermo senza scorrimento verticale inutile.
- **Scheda «Note e scelte»**: raccoglie senza perdere una sola riga l'intestazione descrittiva originale (`Fub, la cornice nuova`), l'accesso rapido al Giro dell'editor e ai piani, e tutte le sezioni di `#appunti` (versioni, tabelle, scelte aperte, regole di movimento, motore del grafo e limiti del simulatore). Raggiungibile anche con `#note` nell'indirizzo o dallo spazio comandi (`Ctrl O`).
- **Cassetto «Controlli»**: chiuso di serie nella barra in cima; raccoglie tutti i controlli di laboratorio (`Giorno`/`Notte`, `Moto normale`/`Rallentato 5×`, `Cambio di file`, `Telefono`/`Stretta`/`Media`/`Piena`, `Giro dell'editor`, `Il piano dell'editor`, `I piani di PDF e foto`) così restano a un clic senza occupare spazio finché non servono.
- **Schermo intero**: dal bottone in alto a destra, con `Alt Maiusc F` oppure dallo spazio comandi (`Ctrl O` › «Schermo intero del simulatore»). Nasconde la barra delle schede e porta il simulatore bordo-a-bordo su tutta la finestra (`100vw × 100dvh`), attivando anche la Fullscreen API nativa del browser quando consentita (e funzionando comunque al 100% anche dentro un iframe sandbox senza fullscreen nativo). All'ingresso mostra per 2,4 s la pillola `Schermo intero · Alt ⇧ F · Esci`, che poi si ritira e riappare appena il puntatore sfiora il bordo superiore.

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/palco.js`.

    node t.mjs plsim,plnote,plfs light
                                  # scena-palco.mjs: schermata iniziale col solo simulatore e zero scroll verticale,
                                  # cassetto Controlli (verifica posizione dei cursori), scheda Note e scelte con
                                  # titolo e tutte le sezioni intatte, modalità schermo intero con pillola a comparsa,
                                  # uscita al passaggio in alto e scorciatoia Alt+Maiusc+F

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa finale in luce chiara a `1440` si rifà per ultima.
- Lo stato si legge da `window.__fub.palco` (`palcoApi()`): `tab`, `controls`, `fullscreen`, `state`.
- Toccati anche altri pezzi del simulatore:
  - `body.html`: barra superiore `.testa.palco-head` con le due schede, cassetto `#palco-ctl`, pannelli `#palco-sim` e `#palco-note`, zona sensibile e pillola di uscita `#palco-fs-bar`;
  - `panes.js`, `menus.js`, `palette.js`, `boot.js`: larghezza finestra a schermo intero in `deskW`, uscita dallo schermo intero col tasto massimizza della finestra, comandi nello spazio comandi e `palcoInit()`.
- Cose da portare nel piano dell'app: nessuna (riguarda solo la pagina contenitore del simulatore, fuori da `#app`).

## Versione 50: il telefono

La barra in alto della pagina (e lo spazio comandi, con «Prova sul telefono») porta la cornice a 390×780 px, il telefono vero sotto i 600 px di `shells/scrittoio/mobile/mobile.css`: barra superiore da 52 px col chip del vault e la campanella, foglio a piena larghezza bordo-a-bordo, barra inferiore da 56 px con bersagli da 44 px a `z-index: 41` sopra i fogli dal basso (`z-index: 40`). Copre i quattro pezzi della piattaforma mobile:

1. **Fogli dal basso (`#left` e `#right-pane`)**: salgono dal basso con maniglia da 28 px (presa 44 px) e velo `.drawer-scrim` che si schiarisce mentre si trascina; si chiudono superando 1/3 dell'altezza o con uno slancio sopra 0,5 px/ms, altrimenti tornano su con la molla `snap`; dalla barra inferiore si passa da Vault a Ispettore con un tocco solo; con la tastiera virtuale aperta (`data-mobile-keyboard="visible"`) la barra inferiore si ritira.
2. **File e azioni in arrivo (`mobile-incoming`)**: ridisegnato da zero con i gettoni di Fub al posto dei colori grezzi `Canvas`/`CanvasText`, con maniglia, velo, badge coda (`1 di 2`), fonte dichiarata, avviso ambra `incoming.capture.unverified` (provenienza non verificata), campi con validazione in linea e bottoni touch da 44 px. Confermando un ritaglio crea davvero la nota nel vault e la apre.
3. **Spazio sul telefono (`mobile-storage`)**: ridisegnato da zero come foglio dal basso al posto del vecchio `<details>` tecnico in inglese (`shared: read_only · offline unverified`), con stato in italiano a pillole (permesso, spazio libero, connessione), due schede di scelta chiare («Usa spazio privato» e «Usa cartella condivisa») senza fallback silenzioso, avviso e azione diretta per i due casi critici Android SAF (`Copia nel privato`) e permesso revocato (`Scegli di nuovo la cartella`).
4. **Avvio (`avvio`)**: i quattro stati reali (`marchio`, `attesa` con barra d'avanzamento, `lento`, `guasto` col pallino rosso, `Riprova` e `Copia i dettagli`) e la consegna con la cascata mobile (`#topbar`, `#panes`, `#rail` scaglionati di 30 ms).

Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/mobile.js`: il piano le copia da lì.

    node t.mjs mbbase,mbinc,mbstor,mbboot light
                                  # scena-mobile.mjs: vista base 390×780, foglio Vault, passaggio diretto al foglio
                                  # Ispettore dal binario inferiore, chiusura con Escape, tastiera virtuale; coda di
                                  # file/azioni in arrivo (validazione titolo vuoto, salvataggio nota, apertura nota);
                                  # spazio sul telefono (sola lettura Android SAF e permesso revocato con rinnovo);
                                  # avvio in attesa, lento, guasto (Copia i dettagli + Riprova con consegna) e uscita

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.mobile` (`mbApi()`): `mode`, `sheet`, `keyboard`, `incoming`, `incomingDismiss`, `storage`, `storageClose`, `boot`, `state`.
- Toccati anche altri pezzi del simulatore:
  - `body.html`, `boot.js`, `panes.js`: scelta «Telefono» nel selettore della finestra (`#finestra`), `fitFrame` e `markWin` preservano la modalità telefono;
  - `palette.js`: comando «Prova sul telefono».
- Scelte di progetto:
  - la barra inferiore mostra le cinque viste principali più Ispettore e Impostazioni (sette bersagli da 44 px ben distribuiti in 390 px, senza separatori verticali e senza icone tagliate);
  - sia «File e azioni in arrivo» sia «Spazio sul telefono» diventano fogli dal basso veri con maniglia, velo e bottoni da 44 px affiancati, uniformi a Vault e Ispettore;
  - lo stato dello spazio usa solo italiano chiaro a pillole al posto della stringa tecnica inglese.
- Cose da portare nel piano dell'app, oltre al commento:
  - sostituire gli stili grezzi `Canvas`/`CanvasText` di `.mobile-incoming` e `.mobile-storage` in `apps/client/src/shells/mobile/mobile.css` con i fogli dal basso coerenti a `mobile.css` e i gettoni di `sheet-light.css`/`sheet-dark.css`;
  - mostrare l'avviso `incoming.capture.unverified` (già nel catalogo stringhe) nel foglio di acquisizione esterna;
  - sostituire la stringa tecnica inglese di `storage-ui.ts` con pillole localizzate in italiano (stato permesso, spazio libero, rete) e azioni dirette (`Copia nel privato` / `Scegli di nuovo la cartella`), mantenendo la regola di nessun fallback silenzioso allo spazio privato.

## Versione 49: la pagina dei componenti

Impostazioni › Componenti sostituisce il vecchio elenco piatto con la pagina dei componenti vera dell'app: barra di ricerca istantanea, i sei profili (`Solo note`, `Solo PDF`, `Studio` consigliato, `Grafica`, `Fotografia`, `Tutto`, più l'etichetta `personalizzato`), i sette gruppi per uso (`Scrivere`, `Leggere`, `Pensare`, `Disegnare`, `Ufficio`, `Altro` e `Di supporto` chiuso di serie), le dipendenze automatiche e la barra sticky degli orfani («Non serve più a nessun componente» con `Tienilo` e `Togli`), il riquadro laterale sticky «Fub con questi componenti» (menu «Nuovo», «Che cosa si apre dentro Fub», «Che cosa pesa») e, sotto, la sezione ripulita «Su questa macchina» con i componenti aggiuntivi, il loro consenso e i permessi dei componenti inclusi in un riquadro apribile.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/componenti.js`: il piano le copia da lì.

    node t.mjs cpbase,cpdip,cpprof,cpcerca light
                                  # scena-componenti.mjs: vista iniziale col profilo «Studio» e il riquadro laterale;
                                  # accensione di Documenti Word (attiva Codec di supporto + avviso), spegnimento
                                  # (orfano in attesa con barra sticky Tienilo/Togli); profilo «più avanti» (Grafica),
                                  # dialogo di conferma per spegnere un componente di supporto richiesto da PDF e per
                                  # passare a «Solo note»; ricerca istantanea e sezione «Su questa macchina»

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.componenti` (`cpApi()`): `profile`, `toggle`, `search`, `support`, `reset`, `state`.
- Toccati anche altri pezzi del simulatore:
  - `settings.js`: `pg.custom === 'components'` chiama `cpPageHTML()` al posto della vecchia lista piatta;
  - `settings-data.js`: sottotitolo di `componenti` allineato a `components-page.ts`.
- Scelte di progetto:
  - i vecchi blocchi grezzi accodati da `panels/settings.ts` sotto `componentsPage.element` («Aggiungi componenti», «Catalogo verificato», «Permessi dei componenti inclusi», «Installati su questa macchina») diventano un'unica sezione «Su questa macchina» coerente col resto della pagina, con i permessi inclusi in un `<details>` chiuso di serie;
  - le impostazioni dei singoli componenti restano raggiungibili direttamente dalla loro riga (pulsante «N impostazioni») senza uscire dalla pagina;
  - sotto 680 px di larghezza del contenitore, il riquadro «Fub con questi componenti» sale fra i profili e l'elenco come in `settings.css:2020-2040`.
- Cose da portare nel piano dell'app, oltre al commento:
  - sostituire i blocchi vecchi di `panels/settings.ts:3195-3500` con la sezione unica «Su questa macchina» (`.cp-extra`, `.cp-inst`, `.cp-details`), riusando gli stessi gettoni e dialoghi di consenso (`dlgConsent`);
  - esporre in linea sulla riga di un componente il pulsante «Impostazioni» quando il componente dichiara voci proprie;
  - allineare i profili «più avanti» (`Solo PDF`, `Grafica`, `Fotografia`) mantenendoli nel giro del Tab (`aria-disabled="true"`) con avviso esplicito su quale motore attendono.

## Versione 48: «Riprova» nei blocchi Mermaid

Quando un diagramma Mermaid non riesce a disegnarsi, il blocco ora offre un bottone «Riprova» accanto al messaggio d'errore, invece di chiedere all'utente di chiudere e riaprire la nota. Sugli errori ritentabili (motore non caricato o immagine non decodificata) il bottone «Riprova» è primario; al clic passa in caricamento («Disegno del diagramma…») e, se il guasto persiste, aggiorna la frase e riporta il fuoco sul bottone. Sugli errori di sintassi il blocco apre subito il sorgente modificabile con il numero di riga dell'errore e il bottone «Riprova» secondario. In modifica dal vivo, se esisteva un disegno precedente, questo resta visibile attenuato (`.is-stale`) sopra la barra `.cm-fub-diagram-notice` con «Riprova».
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/mermaid.js`: il piano le copia da lì.

    node t.mjs mmerrore,mmriprova,mmsintassi light
                                  # scena-mermaid.mjs: nella nota «Frammenti di codice», blocco con motore non caricato
                                  # + blocco con errore di sintassi (riga 2, sorgente aperto); clic su «Riprova» (attesa,
                                  # secondo guasto col fuoco che torna al bottone, poi riuscita con SVG); correzione della
                                  # riga 2 e ritorno al diagramma; blocco Live attenuato con barra di avviso

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.mermaid` (`mmApi()`): `retry`, `setSrc`, `hold`, `finish`, `failEngine`, `state`, `reset`.
- Toccati anche altri pezzi del simulatore:
  - `sheet.js`: `staticPage` monta i blocchi Mermaid di `n.diagrams`;
  - `vault.js`: tre blocchi d'esempio nella nota `frammenti` (`mm-motore`, `mm-sintassi`, `mm-live`).
- Scelte di progetto:
  - il bottone «Riprova» è primario solo sugli errori di motore/immagine (`unavailable`, `image_failed`) dove ritentare ha senso subito, e secondario sugli errori di sintassi dove prima va corretto il testo;
  - il testo `mermaid.problem.unavailable` non invita più a «chiudi e riapri la nota», ma dice «Il disegno dei diagrammi non si è caricato.» accanto al rimedio diretto;
  - dopo un tentativo fallito il fuoco torna su «Riprova» così chi naviga da tastiera o lettore di schermo non perde la posizione.
- Cose da portare nel piano dell'app, oltre al commento:
  - aggiungere `.mm-head` e il pulsante `button.mm-retry` dentro `createMermaidView` (`ui/mermaid.ts:907-1004`), cablato a `render()` (le promise dei chunk `library`/`drawing`/`styles` si azzerano già sul `.catch()`);
  - aggiornare la chiave `mermaid.problem.unavailable` in `i18n/catalog.ts` togliendo «chiudi e riapri la nota» e aggiungere `mermaid.problem.retry_failed`;
  - in `diagram-live.ts`, aggiungere il bottone «Riprova» in `.cm-fub-diagram-notice` quando l'errore viene dal caricamento del motore.

## Versione 47: anteprima dei link

Passando sopra un wikilink compare una scheda fluttuante con il contenuto della nota (o la prima pagina di un PDF con anteprima piccola, T31). In Lettura basta passare sopra (arriva dopo 350 ms; con Ctrl/Cmd subito); in Scrittura serve sempre Ctrl/Cmd; l'impostazione `editor.preview-modifier` («Anteprima dei link solo con Ctrl») chiede Ctrl dappertutto. La scheda è larga 340 px, si apre sotto il link o sopra se sotto non c'è abbastanza spazio, e si chiude 250 ms dopo l'uscita (oppure subito con Esc, clic fuori o scorrimento della nota). Il menu del tasto destro su un wikilink ha «Anteprima», che la apre subito senza bisogno di Ctrl.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/anteprima.js`: il piano le copia da lì.

    node t.mjs lpnota,lplive,lppdf,lpmenu,lpsopra light
                                  # scena-anteprima.mjs: passaggio in Lettura (350 ms) e chiusura dopo uscita (250 ms),
                                  # editor.preview-modifier acceso, Live senza e con Ctrl, Esc, prima pagina PDF T31,
                                  # menu tasto destro con «Anteprima», apertura sopra il link quando sotto manca spazio

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.anteprima` (`lpApi()`): `open`, `close`, `state` (stato aperto, bersaglio, sopra/sotto, larghezza, presenza pagina PDF, impostazione `editor.preview-modifier`).
- Toccati anche altri pezzi del simulatore:
  - `settings-data.js` e `settings-preview.js`: la chiave `editor.link-preview-ctrl` diventa la chiave vera dell'app `editor.preview-modifier` (con `live: true`);
  - `vault.js`: link a «Il modulo PDF, da capo.pdf» in `benvenuto` per provare l'anteprima piccola dei PDF (T31).
- Scelte di progetto:
  - larghezza 340 px (invece dei 480 px di `skin/document.css:3152`) per distinguere subito il cartellino rapido dalla Sbirciata e non coprire la colonna di lettura;
  - soglia verticale di 300 px (come `ui/link-preview.ts:154`) così le anteprime alte (come la prima pagina PDF) si aprono sopra il link invece di tagliarsi contro il bordo inferiore;
  - testata compatta (icona, titolo, cartella) in cima alla scheda, così anche le note senza titolo H1 interno sono subito riconoscibili.
- Cose da portare nel piano dell'app, oltre al commento:
  - valutare la riduzione di `.link-preview` da `480px` a `340px` in `theme/scrittoio/skin/document.css:3152` (e adeguare il calcolo orizzontale in `ui/link-preview.ts:152`);
  - aggiungere la testata compatta (titolo e cartella) sopra il corpo di `renderEmbed` in `state/preview.ts`;
  - mantenere la resa della prima pagina PDF/documento tramite `previewOf(doc, "small")` senza mai avviare un'app esterna.

## Versione 46: il visore web

Un link `https:` in una nota o un segnaposto incorporato («Carica») apre la pagina dentro un pannello di Fub, separato dalla nota e isolato dal vault. La barra del pannello ha Indietro, Avanti, Ricarica (o Ferma mentre carica), il campo dell'indirizzo (host leggibile, percorso spento, indirizzo intero selezionato al fuoco), «Salva come nota» (solo icona sotto 560 px) e il menu ⋯ (Apri nel browser, Copia l'indirizzo, Copia come link Markdown, Approva/Dimentica questo sito, Siti approvati…). Ogni sito nuovo chiede il consenso prima di aprirsi; dentro una pagina, un link verso un sito non approvato mostra la barra di cambio sito (Apri e approva, Solo questa volta, Resta qui). Salvare come nota crea il file Markdown nella cartella `Ritagli` (o in `viewer.clip-folder`), chiedendo l'approvazione permanente se il sito era aperto solo per la sessione.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/web.js`: il piano le copia da lì.

    node t.mjs wvlink,wvleave,wvfail,wvembed light
                                  # scena-web.mjs: «cinquanta lux» in Ritratto di S. (consenso, caricamento fermo,
                                  # articolo a lato); link esterno nella pagina (barra di cambio sito, Solo questa volta,
                                  # Indietro ritrova il punto); /archivio (tempo scaduto), it.wikipedia.org (non c'è),
                                  # http:// e spazi (avvisi); segnaposto OpenStreetMap in Fornitori (rifiuto e mappa)
    node t.mjs wvsave,wvmenu,wvset light
                                  # Salva come nota (dialogo di approvazione, avviso, nota in Ritagli con Fonte);
                                  # menu ⋯ e pannello stretto (a 760 px sparisce la scritta «Salva come nota»);
                                  # Impostazioni › Generali › Visore web

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.web` (`webApi()`): `open`, `approve`, `hold`, `finish`, `state`, `ask`, `leave`, `save`, `reset`.
- Toccati anche altri pezzi del simulatore:
  - `keys.js`: due tasti nuovi, `Ctrl L` (Indirizzo della pagina web) e `Ctrl R` (Ricarica la pagina web), più F5 nel visore web;
  - `menus.js`: i tasti del visore vengono gestiti da `webKey` prima dei comandi della cornice (incluso Alt ← / Alt → che scorre prima la cronologia della pagina e poi quella del riquadro, e Ctrl F che avvisa e offre «Apri nel browser»);
  - `sheet.js` e `panes.js`: vista `web`, segnaposto `.web-embed` nelle note, proprietà `Fonte` e frontmatter `fonte:` / `salvata:` nelle note salvate, chiusura pulita del caricamento;
  - `history.js`: `seedStatic` legge `n.hv.blocks` se la nota è nata con blocchi propri (come le pagine salvate dal visore);
  - `settings-data.js`: gruppo «Visore web» aggiornato alle chiavi reali `viewer.links`, `viewer.hosts` e alle nuove proposte `viewer.where` e `viewer.clip-folder`;
  - `palette.js`: voce «Apri una pagina web…» con dialogo di indirizzo;
  - `vault.js`: link «cinquanta lux» in `ritratto` e segnaposto OpenStreetMap in `fornitori`.
- Scelte di progetto:
  - la casella «Ricorda il sito fra quelli approvati» sta a sinistra della sua frase (override su `.wv-opt`) e parte accesa, così il caso più comune è un clic e il bottone principale cambia subito testo («Apri e approva» ↔ «Apri solo questa volta»);
  - i siti finti riempiono sempre l'intera altezza della cornice (anche una scheda breve o una mappa su tema scuro non lasciano bande vuote in fondo);
  - nel campo dell'indirizzo l'host si abbrevia coi puntini se il pannello è molto stretto, invece di tagliarsi a metà lettera.
- Cose da portare nel piano dell'app, oltre al commento:
  - il visore passa dalla finestra separata (`fub-viewer`) a un webview figlio sopra il riquadro, uno per pagina;
  - i menu e i dialoghi della cornice che passano sopra il webview chiedono una sua foto ferma, o di nasconderlo;
  - le approvazioni di sessione accanto a `viewer.hosts`; il salvataggio (`web.clip`) solo per i siti approvati per sempre;
  - le impostazioni nuove `viewer.where` e `viewer.clip-folder`;
  - cercare nella pagina: wry non espone `WebKitFindController`; da Tauri si arriva al `WebKitWebView` con `with_webview`: verificarlo.

## Versione 45: presentazioni

F5 nelle note apre «Presenta come slide»: la nota a tutta finestra, una slide alla volta, su una tela 16:9 con i colori
e i caratteri della nota. La barra in basso compare quando si muove il mouse e sparisce da sola. S apre la vista del
relatore (la slide di ora, quella dopo, le note, il tempo), G tutte le slide in griglia, B e W lo schermo nero e
bianco, ? l'elenco dei tasti. Maiusc F5 parte dalla slide dove sei nella nota. Alla fine c'è «Fine della presentazione».
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/presenta.js`: il piano le copia da lì.

    node t.mjs prapri,prgriglia,prrelatore,prtitoli light
                                  # scena-presenta.mjs: la nota «Presentazione ai volontari» (scritta come in Obsidian:
                                  # righe ---, note del relatore dopo «note:»): copertina, elenco, riquadro, tabella,
                                  # un clic che manda avanti. G con frecce e Invio. S con le note, la nota lunga e la loro
                                  # grandezza. La nota viva senza righe: «Automatica» divide ai titoli, una slide stretta
                                  # e una lunga (↓ e rotella la fanno scorrere), poi «Alle righe ---» e «Ai titoli»
    node t.mjs prfine,prnero,prqui,prnon light
                                  # la schermata finale e «Ricomincia dopo l'ultima»; B, W, il numero più Invio, ?, il
                                  # menu del tasto destro; Maiusc F5 da metà nota in Scrittura e in Sorgente; F5 su un PDF
                                  # (avviso), sul foglio di calcolo (lì F5 è «Vai a» e non apre niente), il menu del
                                  # riquadro, Impostazioni › Editor › Presentazioni

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.presenta` (`prApi()`): `st()` dà slide corrente e totale, vista, griglia, schermo
  nero o bianco, fine, titolo, note, quanto la slide si è stretta, se scorre, la barra, il numero scritto e come divide;
  `fix({ timer, clock })` ferma il tempo e l'ora per le foto.
- Le scene partono da nessuna presentazione aperta e dalle impostazioni di fabbrica; `prnon` apre le impostazioni prima
  di saltare a una voce (`setJump` cerca la voce nella pagina aperta).
- Toccati anche altri pezzi del simulatore:
  - `keys.js`: due tasti nuovi, F5 e Maiusc F5, con la loro riga in Impostazioni › Scorciatoie;
  - `menus.js`: i tasti vanno alla presentazione finché è aperta; F5 nel foglio di calcolo resta «Vai a»; la voce nel
    menu del riquadro (spenta, col perché, su PDF, immagini, disegni e il resto); la luce cambia anche sulle slide;
  - `palette.js`: «Presenta come slide» e «Presenta da questa slide» nella palette;
  - `settings-data.js`: il gruppo «Presentazioni» in Impostazioni › Editor;
  - `obs-vault.js`: la nota «Presentazione ai volontari» in Progetti › Mostra.
- Cose da portare nel piano dell'app, oltre al commento:
  - una tela di 960×540 per ogni slide, ingrandita per riempire lo schermo: la slide è uguale in finestra, a schermo
    intero e sul proiettore; il testo si stringe fino al 60 %, oltre la slide scorre con ↓, Pag ↓, Spazio e la rotella,
    e solo a fondo il tasto passa alla slide dopo; la rotella la fa scorrere ovunque sia il puntatore, anche sui margini
    della tela (lo scorrimento del browser muoverebbe solo ciò che sta sotto il puntatore, e le copie dei blocchi non
    prendono il mouse);
  - le slide sono copie della nota resa (come fa già `ui/slides.ts`), ma non si toccano: caselle, link, bottoni dei
    blocchi non rispondono e un clic manda avanti; gli id nelle copie cambiano, così i disegni SVG restano giusti;
  - le tabelle della nota diventano la tabella di `.slide table` dell'app (larga quanto serve, carattere dell'interfaccia,
    un filo sotto ogni riga, intestazione grigia in neretto), non la griglia del foglio con le linee;
  - la divisione con l'impostazione a tre scelte (Automatica, Alle righe ---, Ai titoli); con «Alle righe ---» su una
    nota senza righe, un avviso dice perché c'è una slide sola e dove si cambia;
  - le note del relatore: i paragrafi dopo «note:» non vanno sulla slide; nella vista del relatore la loro grandezza si
    cambia coi bottoni − e + («Note più piccole», «Note più grandi») e resta per la sessione;
  - nella vista del relatore il tempo sta in alto, grande, e non si ripete nella barra; la slide di ora e quella dopo
    stanno in alto, sotto le loro etichette;
  - il menu del tasto destro ha le scorciatoie in colonna; «Vista del relatore» diventa «Vista della sala» quando sei già
    lì, invece di una spunta che spezzerebbe la colonna;
  - l'elenco dei tasti si apre col fuoco sul riquadro, non sulla ×: il fumetto della × coprirebbe la prima riga;
  - con due schermi la sala va sul secondo e la vista del relatore resta sul primo (una seconda finestra Tauri);
    all'apertura lo schermo intero di Tauri, all'uscita la finestra torna com'era e la nota torna dove eri;
  - impostazioni nuove in Editor › Presentazioni, con default: Dove finisce una slide (Automatica), Passaggio fra le
    slide (Dissolvenza; con le animazioni ridotte sempre Nessuna), Barra di avanzamento (accesa), Ricomincia dopo
    l'ultima (spenta);
  - chiavi i18n nuove: «Presenta come slide», «Presenta da questa slide», i perché di «Presentazione non disponibile»
    (PDF, immagine, documento, foglio, disegno, lavagna, grafo, base, script, versione di prima), «N di M», «Ora»,
    «Dopo», «Note del relatore», «Nessuna nota per questa slide», «Fine della presentazione», le voci del menu e dell'elenco dei
    tasti, «Vai alla slide N», l'avviso della nota senza righe, gli annunci per chi usa il lettore di schermo.

## Versione 44: cerca nella nota

Ctrl F nelle note apre il cartellino dei documenti sopra l'angolo destro della pagina: contatore «2 di 4», tre opzioni
nel campo (maiuscole, parola intera, espressione regolare), le tacche sul bordo del foglio. Ctrl H aggiunge
«Sostituisci» e «Tutte»; il messaggio dopo «Tutte» dice quante ne ha lasciate e perché, con «Annulla».
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/cerca-nota.js`: il piano le copia da lì.

    node t.mjs cttrova,ctopzioni,ctsostituisci,ctmodi light
                                  # scena-cerca.mjs: «sala» nella nota viva (4 risultati, uno nella scritta di un
                                  # diagramma); Invio, F3, Maiusc F3; Ctrl G e Maiusc F3 dal cursore nella nota. «Sala»
                                  # con le maiuscole, «prestit» a parola intera, un'espressione giusta e una sbagliata,
                                  # «intensita» con e senza gli accenti. Ctrl H «sala» → «stanza»: una, Tutte (resta
                                  # quella del disegno), Annulla, Ctrl Z. La stessa ricerca in Sorgente e in Lettura, Esc
                                  # nella barra, nella nota e sul disegno; una nota ferma; il cambio di nota la chiude

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.trova` (`ctApi()`): `st()` dà testo, contatore, risultati, opzioni, perché un
  risultato non si sostituisce e dove sta il fuoco; `opt(k, v)` cambia un'impostazione (anche «Ignora gli accenti», che
  non ha un bottone).
- Le scene partono tutte dalla nota della mostra in Scrittura, col cursore nel testo e la barra chiusa; `ctsostituisci`
  finisce con Ctrl Z, così la scena dopo ritrova la nota com'era.
- Toccati anche altri pezzi del simulatore:
  - la pila dei messaggi scende sotto una barra di ricerca aperta (note, documenti, fogli: `tfDodge()` in `core.js`);
    «Annulla» dopo «Tutte» cade proprio sotto il bottone appena usato;
  - le note delle persone si aprivano con un errore nella cronologia (`seedStatic`, `history.js`): ora nascono coi
    blocchi vuoti.
- Cose da portare nel piano dell'app, oltre al commento:
  - un cartellino solo per note, documenti, PDF e lavagne (oggi sono quattro: il pannello di CodeMirror,
    `rich-findbar` di `editors/rich/panels.ts`, `editors/canvas/chrome/find-bar.ts` e la ricerca di
    `editors/media/pdf-view.ts`), con le opzioni che ogni motore sa fare;
  - in Scrittura si cerca nel testo che si vede, non nel Markdown coi segni nascosti: serve la mappa dalle posizioni del
    testo reso a quelle del Markdown (la stessa che serve a sostituire e a ignorare gli accenti);
  - cambiato il modo (Scrittura, Sorgente, Lettura) la ricerca si rifà e il risultato corrente è il primo che si vede
    per intero, sotto la barra di formato: la vista non salta;
  - F3 e Ctrl G col cursore nella nota ripartono dal cursore (findNext di CodeMirror lo fa già: va tenuto anche nel
    testo reso), e il risultato diventa la selezione;
  - Esc: il risultato diventa la selezione; una scritta di un disegno non si seleziona, e il fuoco va al disegno;
  - i risultati nelle scritte dei disegni hanno un fondo in uno strato fuso col foglio (scurisci in chiaro, schiarisci
    in scuro): il colore è quello dei risultati nel testo e la scritta resta leggibile; il corrente ha il fondo più
    carico e il contorno;
  - «Tutte» è un passo solo per Ctrl Z; i gettoni (date, promemoria, menzioni, collegamenti) si trovano ma non si
    sostituiscono, e il messaggio lo dice;
  - la pila dei messaggi dell'app sta in basso a destra (`centres.css:15`): se la cornice nuova la porta in alto, deve
    scendere sotto le barre di ricerca come qui;
  - impostazioni nuove in Editor › Cerca nella nota, con default: Ignora gli accenti (acceso), Maiuscole e minuscole,
    Parola intera, Espressione regolare (spenti);
  - chiavi i18n nuove: «Trova nella nota», «Sostituisci con», le tre opzioni coi tasti, «N di M», «Nessun risultato»,
    «Espressione non valida», il messaggio di «Tutte» coi perché (scritte dei disegni, gettoni, celle, testo fisso),
    il perché nel suggerimento di «Sostituisci» spento.

## Versione 43: l'esportazione in PDF

«Esporta» nello spazio PDF della nota non apre più la stampa del sistema: apre il dialogo «Esporta in PDF» di Fub,
che chiede nome e posto, avvisa se il file c'è già e poi scrive il PDF come lavoro della campanella.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/pdf-esporta.js`: il piano le copia da lì.

    node t.mjs pxfile light       # scena-pdfx.mjs: scrive una volta out/mostra-di-primavera.pdf, il PDF che «Apri»
                                  # mostra nel lettore (le pagine dello spazio stampate da Chromium, 7 segnalibri)
    node t.mjs pxdlg,pxferma light
                                  # il file di ieri in Documenti («Sostituisci» rosso, «Tieni tutti e due»), «Nel vault»,
                                  # il menu delle cartelle e Esc, un nome vuoto, il lavoro nella campanella, «Pronto»,
                                  # il PDF aperto; di nuovo col posto ricordato e il file di oggi, Esc, Esc; poi un PDF
                                  # su una chiavetta fermato a metà: nessun file scritto

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima. `pxfile` si
  rifà solo quando cambia la nota della mostra o lo spazio dell'editor.
- Lo stato si legge da `window.__fub.pdfx` (`pdfApi()`): `PDFX` è il posto ricordato, `PDFX_HAS` i file già fuori dal
  vault. Il lavoro si ferma o si fa avanzare con `window.__fub.at` (`hold`, `set`, `tick`, `stop`).
- Lo spazio si apre come fa una persona: Ctrl O, poi «>Esporta in PDF» (il «>» cerca solo i comandi: c'è anche una nota
  con quel nome).
- Lo spazio dell'editor (in `editor-artifact.html`, che qui non si tocca) impagina senza aspettare le immagini: alla
  prima apertura conta 4 pagine invece di 5. Le scene lo aprono, aspettano le immagini e lo riaprono.
- Corretto anche nella v42: Esc dentro un menu aperto da un dialogo («Scegli…») chiudeva menu e dialogo insieme; ora
  chiude solo il menu e il fuoco torna al bottone che l'ha aperto.
- Cose da portare nel piano dell'app, oltre al commento:
  - lo spazio della nota riceve `exportPdf` (oggi lo riceve solo l'export senza finestra): «Esporta» apre il dialogo e
    il PDF lo scrive lo stesso motore di `startHeadlessExport`, come lavoro della campanella con «N di M pagine»;
  - il file si scrive accanto con un nome provvisorio e si rinomina alla fine: fermato o fallito non resta niente, e un
    file che si stava sostituendo resta quello di prima;
  - il PDF ha i segnalibri delle sezioni della nota (gli stessi che conta la banda dello spazio) e il titolo della nota
    nei metadati;
  - l'impaginazione aspetta le immagini (o si rifà quando arrivano): il numero di pagine della banda, del dialogo e del
    file deve essere lo stesso;
  - Esc in un menu aperto da un dialogo chiude solo il menu (il gestore dei menu agisce per primo, in cattura);
  - chiuso lo spazio, il fuoco torna dov'era (`returnFocus` di `export/space.ts` lo fa già: va solo tenuto);
  - il posto ricordato è un'impostazione con un default sicuro (Documenti, fuori dal vault); il peso nella riga è a
    spanne e va tarato sul motore vero;
  - chiavi i18n nuove: titolo, descrizione, le due schede, la riga (pagine, peso, posto, conflitto), i cinque errori,
    «Tieni tutti e due», «Sostituisci», l'etichetta del lavoro, «Pronto», «Esportazione fermata».

## Versione 42: i dialoghi

I dialoghi del menu del vault (importa, esporta, copia completa, ripristina, rinomina), il menu «Apri con un'altra
app» dei file che Fub non apre, e il consenso ai permessi di un componente.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/dialoghi.js`: il piano le copia da lì.

    node t.mjs dlgimporta,dlgesporta,dlgcopia,dlgripristina,dlgapri,dlgconsenso,dlgnome light
                                  # scena-dialoghi.mjs: import vuoto, senza file, piano con 85 nuove e 1 non riuscita,
                                  # conflitto cambiato, Airtable senza token, lavoro e fine; export coi posti, con un
                                  # documento non salvato e con gli avvisi; copia su una chiavetta troppo piccola, in
                                  # corso, Esc e «Ferma»; ripristino con una cartella che non è una copia e in corso;
                                  # «Apri con» di un'immagine e di un video; consenso con Esc e «Concedi»; rinomina dal
                                  # chip e dalla finestra di benvenuto

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima, e `dlgnome`
  sempre ultima (chiude il vault).
- Lo stato si legge da `window.__fub.dlg` (`dlgApi()` in `src/dialoghi.js`): `cur()` dice titolo, fuoco, errore,
  bottone principale, misura della scatola e se scorre; `fast()` accorcia i lavori finti.
- Le voci di menu con la spunta sono `menuitemcheckbox` e il loro nome comprende la riga sotto: la scena le cerca per
  testo, dall'inizio. A finestra stretta il chip del vault è nascosto: la scena passa da Ctrl O, come una persona.
- Cose da portare nel piano dell'app, oltre al commento:
  - i bottoni in fondo restano fermi quando il dialogo scorre, con una sfumatura sopra; sotto, il riempimento della
    scatola è coperto (la copertura usa la stessa variabile del riempimento, sennò a 760 il dialogo scorre di 4 px);
  - un errore che compare sotto i bottoni fermi fa scorrere la scatola quel tanto che basta a leggerlo; il piano
    dell'import, quando arriva, scorre in vista;
  - mentre il dialogo lavora (anteprima, copia, ripristino) il fuoco riposa sulla riga dell'avanzamento, che non è un
    comando: Tab resta nel dialogo; alla fine il fuoco va al bottone principale o alla scelta del conflitto;
  - copia e ripristino tengono il dialogo aperto e occupato; Esc non chiude; la copia si ferma con «Ferma», il
    ripristino no («non si ferma a metà») e lo dice;
  - il consenso è un dialogo, non `confirm()`: chi l'ha fatto, da dove viene, i permessi uno per riga con «Delicato»;
    Esc lascia «Da decidere»; l'elenco ha l'etichetta collegata;
  - etichetta, campo e aiuto stanno in `.dlg-field` con il passo di `.palette-form label`; la selezione nei campi ha il
    colore di `foundation.css`;
  - un menu aperto da dentro un dialogo sta sopra il velo (z-index 96, il suggerimento 97);
  - «Apri con» elenca l'app predefinita col suo nome, le altre che il sistema conosce, «Scegli un'altra app…» e
    «Mostra nella cartella»; il costo per piattaforma (GIO, `SHAssocEnumHandlers`, la scelta del sistema come
    ripiego) va nel piano;
  - import ed export sono lavori della campanella; la rinomina dalla finestra di benvenuto passa da `set_vault_look`;
  - nell'app, valutare `role=progressbar` per le righe dell'avanzamento.

## Versione 41: attività e avvisi

I lavori lunghi, gli avvisi che aspettano una scelta, gli avvisi di una nota (conflitto con il disco, salvataggio non
riuscito, nota sparita, nota ricaricata) e i promemoria passati.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/attivita.js`: il piano le copia da lì.

    node t.mjs attivita,attivitafine,scelta,conflitto,notadisco,promemoria light
                                  # scena-attivita.mjs: campanella con l'anello e menu, pila di tre avvisi, guardiano
                                  # spento, promemoria con «Rimanda»; conflitto, confronto, scelta e Cronologia;
                                  # salvataggio non riuscito; nota sparita e ricaricata; promemoria passati all'avvio

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.at` (`atApi()` in `src/attivita.js`); `cards()` toglie tutte le schede in cima ai
  fogli: lo chiama `quiet()` all'inizio di `conflitto` e `notadisco`, così una scheda della scena prima non resta.
- `fermo()` aspetta che il pannello abbia finito di scorrere (`.pane[data-lev]`, `.lev-ghost`): con il PC molto
  carico le foto prese troppo presto mostravano ancora la pagina vecchia.
- Cose da portare nel piano dell'app, oltre al commento:
  - i lavori nella campanella, con l'anello che gira a menu chiuso; il menu dice «N lavori in corso, M avvisi da
    leggere» al passaggio;
  - avvisi a scheda: al più tre, fermi finché aspettano una scelta; il più vecchio che non aspetta se ne va per primo;
  - inchiostro per tutto ciò che galleggia, carta per le schede nel foglio; i tre gettoni nuovi con i contrasti misurati;
  - il guardiano spento: riga fissa in cima alla campanella e puntino ambra;
  - le schede di una nota stanno sotto la barra di formattazione e spingono giù la pagina della loro altezza misurata;
    la barra resta usabile;
  - una pila di schede per nota; «Non salvato» è della DocumentSession;
  - il conflitto non ha una scelta automatica: «Confronta», «Mantieni il mio testo», «Usa la versione su disco»,
    «Decidi dopo»; tutte e due le versioni vanno nella Cronologia e l'avviso dopo offre «Ripristina»;
  - salvataggio non riuscito: riprova da solo dopo 8 s, 30 s e 2 min e lo dice; «Salva una copia…» come uscita;
  - la riga corta «è cambiato su disco ed è stato ricaricato» va a capo nel pannello stretto, non coi puntini;
  - promemoria passati all'avvio con «Rimanda» nella riga; un promemoria fatto perde «Rimanda»; nella scheda del
    promemoria «Rimanda» apre le scelte e riscrive ⏰ nella nota.

## Versione 40: audio, video e registratore

L'audio e il video aperti in un pannello, le loro figure nelle note, i link a un istante, il registratore.
Usano la vista dei file da guardare della Versione 39 (`view: 'img'`), che per questi monta il lettore.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/av.js`: il piano le copia da lì.

    node t.mjs audio,audioplay,audiodove,audiomenu,video,videofs,avfail,avwait,avfig,avfigvideo,avvia,rec,recstati,recstretto light
                                  # scena-av.mjs: audio fermo e in corsa, «Nelle note», menu e velocità, video,
                                  # tutto schermo, errori, attesa, figure nelle note, pausa quando il file non si
                                  # vede, registratore nella nota viva, stati difficili, capsula stretta

- Ogni scena gira anche `dark`, a `760` e con `1 rm`; la corsa piena in luce chiara si rifà per ultima.
- Lo stato si legge da `window.__fub.av` (`boot.js`): `AV_HOLD` e `avRelease` fermano e lasciano andare il
  caricamento; `rec('deny' | 'nomic' | 'crash' | 'ok')` sceglie come risponde il microfono finto; `recLost()` lo stacca.
- Le scene col pannello accanto lo chiudono alla fine: la scena dopo parte da un pannello solo.
- Cose da portare nel piano dell'app, oltre al commento:
  - comandi propri del lettore (Spazio o K, J e L, frecce, `<` `>`, M, F, C); i tasti valgono solo col fuoco nel
    lettore (`avKbd`);
  - le cime dell'onda le calcola l'host in un job, una volta per file, in cache per hash;
  - i link a un istante sono link normali con `#t=` (Markdown valido ovunque); il clic fa partire la figura nella nota;
  - il tempo segue l'orologio, non i fotogrammi;
  - il file che suona e non si vede più va in pausa; l'avviso offre «Riprendi accanto»;
  - il file vuoto ha un solo rimedio, «Mostra nell'albero», come bottone principale;
  - la riga dei dati del lettore resta fino a 300 px di pannello;
  - il sottotitolo si fa da parte sotto l'anteprima della barra;
  - la pillola dell'attesa non allarga la sagoma e il nome finisce coi puntini (vale anche per le immagini);
  - registratore: `shell.recorder.toggle` (Ctrl Alt R); mentre si scrive il cursore resta nel testo; dopo Salva
    il fuoco e il cursore tornano dove si scriveva; durante «Salvo…» il fuoco resta nella capsula;
  - nomi leggibili («Registrazione 2026-11-21 17.43.webm»), nella cartella degli allegati, il collegamento nella nota;
  - capsula stretta: registrando «Salva» diventa il quadrato rosso; nei messaggi il rimedio tiene la parola e
    l'alternativa resta solo icona; `data-tip-solo` mostra il nome al passaggio solo quando la parola è nascosta;
  - la scheda «Dettagli» dell'ispettore e «Nelle note» valgono per immagini, audio e video;
  - il difetto del .webm: una registrazione solo audio oggi si apre come un video nero; l'host guarda le tracce,
    non l'estensione.

## Versione 39: le immagini e il benvenuto

Due parti dell'app che il simulatore non aveva ancora: la vista delle immagini e la scrivania senza vault.
Le differenze dall'app, ognuna col suo perché, stanno nel commento in testa a `src/media.js` e `src/welcome.js`:
il piano le copia da lì.

    node t.mjs img,imgdove,imgbig,imgzp,imgfail,imgwait,imglb,imgfig,imgmenu light
                                  # scena-immagine.mjs: pannello, zoom e fondi, errori, attesa, lightbox, figura, menu
    node t.mjs avvio,avviorec,avvioapre,avvioerr,avvioprof,avvioguasto,avviodemo,avviochip,avviores light
                                  # scena-avvio.mjs: primo avvio, recenti, apertura, vault perso, profilo, problemi,
                                  # demo, pillola senza vault, finestra che cambia larghezza (le pile e il fuoco)

- Ogni scena gira anche `dark`, a `760` e con `1 rm` (senza animazioni). Le foto hanno solo il nome della luce:
  la corsa a 760 e quella rm sovrascrivono le `-light`; si rifà la corsa piena per ultima.
- Le note del simulatore («Nel simulatore. …») non entrano nella campanella (`log: false`).
- Cose da portare nel piano dell'app, oltre ai due commenti:
  - immagini: il tono della scacchiera si adatta al fondo; l'anello del fuoco del palco segue `--accent-wash`;
  - benvenuto: le chiavi di testo nuove (descrizioni delle carte, presentazioni e righe «Accende» dei profili,
    «Un altro vault», le righe «quando», «Altri vault…», «Apri con i componenti di base», il suggerimento,
    «Chiudi il vault»);
  - i banchi stretti a 760 per tutte e due.
- Menu con emoji: `.context-menu button > .emo` in `overlays.css` tiene la colonna larga 16 px come le icone.

## Versione 31: il documento di testo col motore di WordCraft

    node t.mjs dx,dxsez,dxsel,dxfind,dxcmd,dxrev,dxviste,dxlayout,dxpenna,dxstretto,dxfondo light
                                  # scena-ufficio.mjs: la pagina dipinta, le sezioni, i comandi, le revisioni, le viste
    node t.mjs dxk1,dxk2,dxk3,dxk4 dark
                                  # scena-dxk.mjs: l'astuccio della penna, i tre lati, la Lettura, tre pannelli
    node t.mjs dx31carica,dx31formati,dx31quali,dx31testa,dx31lazo,dx31ime,dx31eq,dx31stile light
                                  # scena-dx31.mjs: caricamento, formati, parti conservate, intestazione, lazo, IME,
                                  # equazione, modulo dello stile
    node t.mjs pdflazo dark       # scena-pdf.mjs: il lazo nel PDF, il colore, Riproduci, Trasforma in forma, Annulla

### Cosa simula

- L'editor dei documenti dell'app oggi è ProseMirror (`apps/client/src/editors/rich/`). Qui lo sostituisce il motore
  di WordCraft v0.19.1, compilato in WASM e chiuso in un worker.
- Il motore tiene il modello, impagina e dice cosa disegnare. Fub disegna le pagine in un canvas ciascuna.
- Fub tiene il resto: la cornice, l'astuccio, la barra destra, le tre viste, «Carta adattata».
- Qui il motore è imitato in JS, con le stesse idee. La prova WASM vera sta fuori:
  `~/.cache/fub-prealpha/piano-docx-wordcraft/` (`SCELTE.md`, `MISURE.md`).
- Il vecchio `docx.js` non entra più nella build. La sua copia è `docx.js.pre31`.

### I file

| File | Cosa tiene |
|---|---|
| `docx-model.js` | storie, paragrafi, pezzi di testo, oggetti; una posizione è `{s, p, o}`; i caratteri e i gemelli metrici |
| `docx-layout.js` | righe, pagine, colonne, note, oggetti col testo attorno, tabelle con l'intestazione ripetuta |
| `docx-paint.js` | un canvas per pagina, dipinto a strati; solo le pagine vicine allo schermo |
| `docx-view.js` | cursore, selezione, maniglie nel DOM; l'area nascosta per tastiera, IME e appunti; la copia HTML per chi legge con la voce |
| `docx-cmd.js` | i comandi, tutti dentro `dxDo`: un comando è un passo di Annulla |
| `docx-bar.js` | le sezioni come la barra di Word (Home, Inserisci, Disegna, Layout, Revisione, più Tabella e Oggetto) e l'astuccio |
| `docx-side.js` | Commenti, Revisioni, Proprietà nella barra destra |
| `docx-ink.js` | i segni a mano come oggetti del documento |
| `ink-core.js` | le penne comuni al documento e al PDF (`INK_HAND`), la curva, Riproduci, la barretta del lazo |
| `docx.css`, `ink.css` | lo stile; le figure nuove sono in fondo a `icons.js` (da `pen-biro` in giù) |

Per le scene: `window.__fub.DX[id]` è lo stato di un documento, `window.__fub.dxApi` le sue funzioni.

### I documenti di prova

| Documento | Formato | Cosa mostra |
|---|---|---|
| `docx-lettera` | .docx | la lettera di due pagine: quasi tutte le scene |
| `docx-verbale` | .odt | si cambia come un .docx; si salva col codec di Fub |
| `docx-vecchio` | .rtf | si legge soltanto; la fascia offre «Salva una copia .docx» |
| `docx-rotto` | .docx | manca il testo principale: il riquadro accanto al corpo recupera il testo in un file nuovo |
| `docx-commenti`, `docx-revisioni`, `docx-info` | .docx | i tre riquadri della barra destra |

### Le capacità

- **Le pagine:** si annunciano mentre il motore impagina (380 ms), poi i fogli salgono al loro posto.
- **Intestazione e piè di pagina:** doppio clic sopra o sotto il corpo. Un clic nel corpo li chiude.
- **«Quali?»:** elenca le parti che Fub non sa mostrare. Il salvataggio le lascia identiche.
- **Gli stili:** la galleria, «Modifica lo stile …» col suo modulo, il formato preso da uno stile.
- **Gli oggetti:** caselle, forme, immagini, equazioni. Testo attorno: quadrato, sopra e sotto, davanti, dietro.
- **L'equazione:** Invio apre il modulo. Il campo cresce da solo con le righe.
  `\frac` e il tasto «Frazione» mettono i segnaposto; ci sono anche ± e ≠.
- **L'IME:** la parola in composizione si vede nel suo riquadro. Si scrive alla fine, in un passo solo di Annulla.
- **Lo zoom:** da 25% a 300%. Il 25% serve al pannello stretto, dove la pagina adattata lascia posto
  all'astuccio in piedi e ai fumetti.

### L'inchiostro, uguale nel documento e nel PDF

- Sette penne: biro, stilografica, pennello, pennarello, matita, calligrafica, evidenziatore.
- Ogni penna ricorda il suo colore e il suo spessore. Le penne salvate valgono in tutti e due.
- Gli attrezzi del documento: Seleziona, Penna, Evidenziatore, Gomma, Lazo. Nel PDF il lazo è il quarto.
- Un tratto è un passo di Annulla. L'evidenziatore sta sotto il testo, la penna sopra.
- Un segno è un oggetto ancorato al paragrafo vicino: si sposta col testo.
- **La forma automatica:** tieni ferma la penna alla fine del tratto (`inkHold`). Maiusc tiene dritto.
- **Il lazo** prende i segni e le forme libere davanti al testo. La barretta: colore, «Trasforma in forma»,
  «Riproduci», Elimina.
- **La gomma** toglie solo l'inchiostro, come in Word.
- Le forme nate dalla penna (`k: 'sh'`) sono oggetti del documento: restano fuori da Nascondi e da Riproduci.
- Il disegno SVG, Excalidraw e la Lavagna tengono i loro attrezzi. Non passano da `ink-core.js`.

### Le correzioni di questo giro

- **Le guide dei margini** compaiono solo quando la geometria cambia, non a ogni ridisegno.
- **Tabelle e sommario** vanno sotto gli oggetti con testo attorno «quadrato», non sopra.
- **Seleziona** resta in mano quando torni a «Disegna».
- **I clic ravvicinati:** `pointerdown` porta sempre `detail` 0 (Chromium e WebKit). Il doppio e il triplo clic
  si contano a mano (`dxClicks`).
- **Il file rotto:** il riquadro sta accanto al corpo, non dentro. Il clic su «Recupera il testo» ha il suo
  ascoltatore sull'editor.
- **La curva:** Chaikin taglia ogni angolo di un quarto del lato, ma al più `cap`. Prima un rettangolo a mano
  diventava un ovale.
- **Riproduci** resta animato anche con «Riduci il movimento»: è un comando chiesto, non un effetto.
- **Il pannello stretto:** si accetta una revisione dal menu «…» della scheda.
- **Il PDF, Annulla dopo un colore:** disfare un `set` aggiungeva il «prima» come annotazione nuova, senza
  posizione (`pdkNoteAt` andava in errore). Il difetto c'era già prima della v31. Ora `pdfApply` tratta solo
  `add` e `del` come l'uno il rovescio dell'altro.
- **Esc a strati:** prima ferma Riproduci (i segni restano presi), poi lascia i segni, poi lo strumento.
  Vale nella barretta, nella pagina e nell'astuccio, nel documento e nel PDF.
- **Il fuoco nella barretta** (`inkSelKeep`): dopo «Trasforma in forma» quel tasto si spegne. Il fuoco va al tasto
  acceso più vicino, non cade sulla pagina, così Ctrl+Z e Canc arrivano ancora.
- **I pallini del colore** nel menu del lazo erano ovali. `flex: none` in `ink.css` li tiene tondi.

### Le scene

- `pdflazo` è nuova. Le scene del PDF ora usano `edit()`: se il PDF è già in modifica, non ripremono Ctrl+E
  (che lo riportava alla lettura).
- Le foto durante un tasto tenuto premuto: usa `clip`, non `shot`.
- Tutte le scene girano nella stessa pagina e lo stato passa dall'una all'altra (zoom, modalità, posizione).
  Per questo v27 `z9` e `z13` falliscono solo dopo `z8`, che svuota il disegno. Da sole passano.
- Le copie di prima hanno i suffissi `.pre31`…`.pre31z`, in `src/` e accanto alle scene.

### Per l'app

Il piano «Editor dei documenti con WordCraft», ramo `piano/docx-wordcraft`: `PLAN.md` e `PLAN-ui/`.

## Versione 30c: il menu radiale nuovo (approvato il 2026-11-26)

    node t.mjs z1 dark 1440 2     # scena-v30.mjs: rotella trascinata e cliccata, le voci indicate, il destro che fissa,
                                  # la scelta al rallentatore 5× (z1-slow-*), il menu del tasto destro, il Semplice

- **Il radiale** (`svr*` in `svg-v28.js`, dal blocco «il menu radiale (v30c)» in fondo; stile in `svg-v28.css`) è
  rifatto dallo schizzo approvato: piccolo, solo icone, un anello di otto fette con gli angoli tondi, due archi
  stretti (colori a sinistra, pallini degli spessori a destra), il centro con lo strumento cerchiato del suo colore,
  una tacca verde che gira verso la voce indicata, una pillola sola sopra. Tutto è un SVG dentro `.svr-at`; il
  menu non prende i puntatori, i colpi si contano con le coordinate nei listener del documento.
- **Come si apre:** il clic della rotella (trascinata sposta il foglio: oltre 6 px non apre, sotto i 6 px il foglio
  torna dov'era), «Menu radiale» nel menu del tasto destro, Maiusc F10, la pressione lunga di dito e penna. Il
  tasto destro apre sempre il menu contestuale; sul radiale aperto, su strumento o colore, lo fissa. Via il gesto
  col tasto destro tenuto, la scia e la sosta.
- **L'animazione:** apertura come prima (molla `soft`, voci da 0,6 in fila); la scelta fa sparire il menu in 80 ms
  e il pezzo scelto diventa una bolla a gelatina (`svrJelly`, k 1500 c 24, 240 campioni al secondo) che scoppia a
  200 ms; poi il nome al centro. Annulla, Ripeti e riempimento/contorno restano aperti con un piccolo rimbalzo
  (`svrPulse`). La molla `elastic` (`SPRING.elastic`) è aggiunta qui per la puntina.
- **I file toccati:** `svg-v28.js` (il blocco del radiale, lo stato `SVR`), `svg-v28.css` (lo stile `.svr-*`, resta
  `.svr-press`), `svg-tools.js` (la voce del menu dice «Clic della rotella · Maiusc F10»). Le copie di prima hanno
  il suffisso `.pre30c` (in `src/` e accanto a `t.mjs`, `LEGGIMI.md`, al PROMPT).
- **Per l'app:** il PROMPT, sezione 12.4 (parte «v30c»).

## Versione 28: il colore e il menu radiale

    node t.mjs y1,y2 light        # scena-v28.mjs: il selettore nel Semplice (y1) e nel Completo, con le schede (y2)
    node t.mjs y3,y4,y5 dark      # il radiale: gesto col tasto destro e sosta (y3), Maiusc F10 nel Completo (y4), pressione lunga (y5)

- **Il selettore del colore** (`svg-v28.js`, prefisso `svc*`; stile in `svg-v28.css`) sostituisce `svzColorPop`. Si
  apre dal bottone del colore della fila delle opzioni o, nel Completo, dal bottone riempimento/contorno dell'astuccio.
  Dentro: le schede Riempimento | Scambia | Contorno (solo nel Completo), Pieno / Lineare / Radiale, Tavolozza, In
  questo disegno, Recenti e «Colore a piacere», chiuso di serie, con quadrato, tinta, codice, contagocce e opacità
  (trascina o scrivi). I tasti sono X, Maiusc X, I, le frecce ed Esc.
- **Il modello:** `st.c` è il colore (nel Semplice di tutto), `st.f` il riempimento del Completo (`null` = come il
  contorno), `st.sn` vuol dire senza contorno, `st.fa`/`st.sa` sono le opacità e `st.tgt` il lato attivo.
  `svkPaintAttrs` è riscritta qui e scrive `fill-opacity` e `stroke-opacity`.
- **Il menu radiale** (`svr*`) è un disco con otto voci più due archi: la tavolozza a sinistra, gli spessori a
  destra. Al centro c'è lo strumento, e nel Completo il bottone riempimento/contorno. Una pillola sopra dice il nome.
  Si apre:
  - col tasto destro tenuto e trascinato; un trascinamento veloce mostra solo la scia e il nome, la sosta fa
    comparire il menu;
  - con la pressione lunga della penna o del dito, con l'anello che si riempie;
  - con Maiusc F10;
  - con «Menu radiale» nel menu del tasto destro.

  Il clic destro senza trascinare resta il menu di sempre. Il tasto destro su una voce la fissa al posto di una
  recente. Si salva in `localStorage` (`fub.sim.svc`).
- **I file toccati:**
  - `svg-v27.js`: il bottone riempimento/contorno disegna i due lati; i colori della fila passano da `svcSet`.
  - `svg-tools.js`: la voce «Menu radiale» nel menu senza selezione.
  - `tokens.css` e `dark.css`: `--svr-shadow`, `--check-a`, `--check-b`.
  - `build3.py`: aggiunti `svg-v28.css` e `svg-v28.js`.
  - Le copie di prima sono `svg-v27.pre28.js` e `svg-tools.pre28.js`.
- **Per l'app:** il PROMPT, sezione 12.4. Nell'app radiale e selettore ci sono già (`tools/radial.ts`,
  `kit/color/picker.ts`): si allargano, non si copia il codice `svc*`/`svr*`.

## Versione 27: l'astuccio per trovare tutto subito

    node t.mjs z1 light 1600 1 "" 1000        # scena-v27.mjs: l'astuccio nel Semplice e nel Completo, con la banda in fondo
    node t.mjs z2,z3 dark 1600 1 "" 1000      # la fila delle opzioni e la scheda dello spessore; la ricerca (Ctrl /)
    node t.mjs z4,z5 dark 1600 1 "" 1000      # il ≡ e un suo gruppo, il cassetto «+»; la tendina di una casella (tasto destro)
    node t.mjs z6,z7 dark 1600 1 "" 1000      # le azioni rapide nel Design; il foglio senza scelta (misure, colori usati)
    node t.mjs z8 dark 1600 1 "" 1000         # un disegno vuoto: il suggerimento al centro
    node t.mjs z9 dark 1600 1 "" 1000         # sonda: Alt+trascina lascia una copia, Ctrl D la ripete, forme nuove, evidenziatore
    node t.mjs z10 light 1600 1 "" 1000       # l'astuccio a sinistra
    (la pagina del simulatore è più alta della finestra: le scene fotografano con fullPage, altrimenti la banda resta fuori)

- **L'astuccio.** Nel Semplice le caselle sono grandi (44 px) e poche: Selezione, Mano | Forme, Linea, Penna,
  Gomma, Testo, Contagocce. Nel Completo ci sono il ≡ (i menu del motore) e le caselle del motore, con le sue
  lettere. Una casella con il triangolino ha fratelli: **tasto destro, pressione lunga o ↑** aprono la tendina
  senza cambiare strumento; «Tieni aperta» la lascia lì mentre si disegna; «Fissa» mette uno strumento
  nell'astuccio (al massimo 6, con un puntino sotto; tasto destro per toglierlo). In coda, **sempre in vista**
  anche quando le caselle scorrono: (Completo) riempimento e contorno, il «+» e **Cerca**.
- **La fila delle opzioni**, sopra l'astuccio, cambia con lo strumento: colori, **spessore** (scheda versione A:
  numero sulla carta, trascina o scrivi, rotella, unità pt/px/mm, «I tuoi spessori»), levigatura, riempimento,
  raggio, lati, punte. Se non ci sta, perde i nomi e tiene i comandi.
- **Trovare.** `Ctrl /` (o «Cerca») cerca fra strumenti, comandi e proprietà, con le chip Tutto/Strumenti/Comandi;
  a ricerca vuota propone «Per questa scelta» o «Per cominciare», «Di recente», «Fissati da te». Scegliendo, la
  casella dove la cosa abita **si accende**, così la volta dopo la si trova da sé. Il «+» apre il **cassetto** con
  tutti gli strumenti per famiglia, a colonne, con un filtro. Le voci col puntino le fa il Motore del disegno: qui
  un avviso, nell'app il comando vero.
- **Comodità.** Alt+trascina lascia una copia (con l'invito in alto) e `Ctrl D` ripete lo stesso passo; `[` `]`
  cambiano lo spessore mentre si disegna (Maiusc ×10) con un anello che mostra la punta; misure in una pillola
  mentre si sposta; nel Design le **azioni rapide** (Duplica, Raggruppa, Allinea, In primo piano, Ruota, Blocca,
  Nascondi, «Scegli quelli uguali», «Inverti la scelta», «Tutto per questa scelta»); senza scelta, il **foglio**
  con le misure e i **colori usati** (un clic li cambia tutti); sul foglio vuoto un invito a cominciare.
- **La banda in fondo** (solo in Modifica): spazio Semplice/Completo, zoom, angolo della vista (Completo),
  coordinate del puntatore, Aggancia, Navigatore (Completo), Viste.
- **Strumenti nuovi del simulatore:** evidenziatore (`mark`, nella casella della Penna), rettangolo arrotondato,
  poligono, stella (nella casella delle Forme), contagocce (`drop`).
- **I file.**
  - `svg-v27.js`: tutto il nuovo (stato `SVZ` in `localStorage` `fub.sim.svz`, astuccio, fogli, ricerca, menu,
    cassetto, tendina, spessore, fila delle opzioni, banda, foglio vuoto, azioni rapide, tasti).
  - `svg-k6.js`: generato da `../gen-k6.py` dall'indice degli strumenti e dei comandi del motore. Non si scrive a mano.
  - `svg-v27.css`: solo token del simulatore, classi `.svz-*`.
  - `scena-v27.mjs`: le scene `z1`…`z10`.
- **Le ancore nei file di prima** (tutte chiamano funzioni `svz*`): `svg-tools.js` (svkMake: la zona che scorre,
  le frecce; svkPaint → `svzDockPaint`; svkTool → `svzToolSet`; svkDown/svkMove/svkPen per evidenziatore,
  contagocce, Alt+copia; svkShapeGeom → `svzGeom`; svkEsc e svkKey); `svg-modi.js` (forme nuove in svxDown e
  svxMeasShape); `svg-view.js` (`svzWire`); `svg-side.js` (azioni rapide e foglio senza scelta); `core.js`
  (suggerimenti in tre parti `nome|tasto|riga`); `build3.py` (`svg-v27.css`; `svg-k6.js` e `svg-v27.js` dopo
  `svg-modi.js`).
- **Per chi implementa nell'app:** **non copiare il codice `svx*`, `svk*`, `svz*`**. Gli strumenti, i comandi, le
  lettere e i gesti del Completo sono quelli del Motore del disegno; le comodità si costruiscono con le sue
  funzioni. Le righe `// HOOK: collegare qui …` in `svg-v27.js` dicono dove vive la stessa cosa nell'app.
- **Che cosa qui manca** (nell'app va fatto con il motore): menu radiale; guide a distanze uguali; misura delle
  distanze con Alt; Risorse; il Design sovrapposto quando la finestra è stretta; calcoli dentro i campi; aggancio a
  punti, pixel e glifi (c'è solo l'interruttore); strumenti presi tenendo premuto un tasto; il tipo di ancoraggio
  della Penna; il Navigatore e gli strumenti solo del motore (qui un avviso); copia e incolla dalla ricerca;
  l'angolo della vista resta a 0°; Alt+copia e `Ctrl D` qui fanno due passi di cronologia invece di uno.

## Versione 26: l'editor del disegno, Semplice e Completo

    node t.mjs svm1,svm2,svm3 light        # scena-svgmodi.mjs, Completo: cornice e rotazione con la manopola; punti e maniglia; penna a curve
    node t.mjs svm4,svm5,svm6 dark         # Semplice con la barretta; il «+» nei due spazi; griglia, misura e guide
    node t.mjs svm7 light                  # i tasti: lettere del Completo, ] e }, Ctrl Y, gomma con Ctrl Z, blocco dalla barretta
    node t.mjs svm0,svg1,svg2,svg6 light   # svm0 rimette il Semplice: le prove vecchie (svg1…svg6) usano le lettere di Fub

- **Due spazi che si vedono sul foglio.** `draw.workspace` (Impostazioni › Disegno, oppure il «+» in fondo
  all'astuccio) sceglie fra **Semplice** e **Completo**. Il Completo ha le lettere del Motore del disegno
  (V, A, P, M, L, `\`, N, Maiusc E, T, H, Z), la Selezione diretta, la Penna a curve, i Livelli e Allinea e
  distribuisci nella barra destra. Il Semplice ha le lettere di Fub, ancore più grandi, agganci più larghi
  (12 px contro 8) e la barretta sopra la scelta.
- **I file nuovi.**
  - `svg-modi.js`: spazi, astuccio, cornice con la manopola, rotazione, agganci, guide e misure, penna a curve,
    gomma, barretta, il «+», tasti, campi in più nella barra destra.
  - `svg-punti.js`: modificare i punti di un tracciato (ancore, maniglie, punti nuovi a metà tratto, tipo del
    punto, forme che diventano tracciati).
  - `svg-modi.css`: solo token (`--svx-guide`, `--svx-grid`, `--svx-grid-big`, chiaro e scuro) e regole.
  - `scena-svgmodi.mjs`: le scene `svm0`…`svm7`.
- **Le ancore nei file di prima** sono poche righe, tutte con un nome `svx*`:
  - `svg-view.js`: `svxWire`, `svxFrame`, `svxOverlay`, `svxHints`; un oggetto bloccato non si sceglie (`svxFree`).
  - `svg-tools.js`: l'astuccio nuovo (`svxDockPaint`), `svxToolSwitch`, `svxDown`, `svxSnapMove`, `svxSnapPt`,
    `svxMeasShape`, `svxKey`, `svxMenuMore`, `svxMenuEmpty`; `svkDrag` spegne guide e misure a fine gesto.
  - `svg-side.js`: Rotazione e Punto in Design (`svxVals`, `svxFieldApply`); `svdParse` accetta anche «°».
  - `margin.js`: le schede della barra destra passano da `svxBoxes` (il Semplice non ha Livelli).
  - `build3.py`: `svg-modi.css` dopo `svg.css`; `svg-punti.js` e `svg-modi.js` prima di `menus.js`.
- **Per chi implementa nell'app** (scritto anche in testa ai file e nel PROMPT, sezione 12): **non copiare questo
  codice**. Il Completo si fa con il Motore del disegno (ADR 0250, `docs/architecture/disegno-completo.md` e
  `disegno-strumenti.md`, `docs/product/drawing-*.md`). Le comodità che qui si vedono (agganci, guide, misure,
  barretta, «+») si raggiungono con le funzioni del motore (guide e agganci, segni `Overlay`, `DrawingToolState`).
  Le righe `// HOOK: collegare qui …` dicono dove vive la stessa cosa nell'app.
- **Da decidere** (elenco intero nel PROMPT, 12.3): dove si cambia spazio (il «+» qui, la banda e il ≡ nell'ADR);
  `draw.workspace` condiviso col PDF; lettere diverse fra i due spazi; `sodipodi:insensitive` qui contro
  `fub:locked` nell'app; la gomma che qui toglie oggetti interi; maniglie di mezzo da 48 px contro 32.

## Versione 25c: la penna del documento nell'astuccio

    node t.mjs dxk1,dxk2,dxk3 light   # scena-dxk.mjs: entrare in «Disegna», penna, evidenziatore, colore, gomma, annulla, tasti; i tre lati; Lettura e altre sezioni
    node t.mjs dxk1,dxk3 dark         # l'inchiostro che si schiarisce sulla carta scura
    node t.mjs dxk4 dark              # tre riquadri: l'astuccio stretto, in basso e a destra

- **Stessa penna, stesso posto.** Gli strumenti per scrivere a mano sul documento non stanno più nella sezione
  «Disegna» del vassoio: stanno nell'astuccio in basso, lo stesso del PDF, del disegno, di Excalidraw e della Lavagna
  (`.pdk`, con in più la classe `.dxk`). Dentro: la maniglia, Annulla e Ripeti, Seleziona, Penna, Evidenziatore,
  Gomma, Colore e spessore. La sezione «Disegna» resta nel vassoio, vuota: sceglierla fa comparire l'astuccio.
- **Quando c'è.** Compare con «Disegna» (`dxkShow`, dall'aggancio `onSection` del vassoio), con in mano l'ultimo
  strumento usato (la penna la prima volta). Se ne va passando a un'altra sezione o alla Lettura, e allora si torna
  a scrivere. Il fuoco va al foglio, dove valgono V, P, Maiusc P, E ed Esc (`dxkKey`); col cursore nel testo quelle
  lettere si scrivono.
- **Una mano sola.** Colori e spessori sono quelli del PDF (`PDF_HAND.style`): cambiarli da un documento li cambia
  anche nel PDF, e viceversa. Il lato dell'astuccio è uno per tutta l'app (`pdkSideSet` ora ridisegna anche i
  documenti, `dxkLive`). Un secondo clic sulla penna che hai in mano apre Colore e spessore, come nel PDF.
- **I pezzi in comune.** In `pdf-tools.js`: `pdkIn(v)` (che cosa ha in mano chi usa l'astuccio: il PDF guarda la
  mano dell'app, il documento il suo strumento) e `pdkInk(v, c)` (come si vede un colore sulla sua carta), più
  `pdkTrace` e `pdkDot`, il segno sotto la punta e il tondo, prima scritti dentro `pdkPaint`.
- **I tratti** si salvano col loro colore e il loro spessore in punti (`{t, c, w, p}`). Sulla carta scura la penna
  si schiarisce come il testo colorato (`ofNight`), l'evidenziatore no. Tolti `DX_PENS`, `inkCol`, `inkW` e le voci
  `t-*` / `w*` del vassoio.
- **Sui lati** l'astuccio si tiene una striscia sua (`.dx[data-dxk]` in `docx.css`, 68 px): la pagina adattata si
  stringe di quel tanto (`dxFit`, `dxkRoom`), così non copre i fumetti dei commenti sul margine destro. In basso
  il foglio ha più spazio sotto, per portare l'ultima riga sopra l'astuccio.
- La scena `dxpenna` di `scena-ufficio.mjs` usa ora l'astuccio.

## Versione 25b: le schede della barra destra

    node t.mjs sch1 light         # scena-schede.mjs: poche e tante schede, il menu del «⋯N», la scelta, la rotella, le frecce, il nome lungo, la barra larga
    node t.mjs sch1 dark 1100     # lo stesso di notte, con la finestra stretta (ritagli sch-* in shots/)

- **Niente sigla del formato.** Il gruppo delle schede del file non comincia più con la sigla (MD, PDF…): il tipo si
  vede già sul foglio e lo spazio serve alle schede. Tolti `followTip()` (e le sue chiamate in `renderStack`,
  `syncTabs` e `retitle` di `tree.js`) e la regola `.mgroup > .ph-chip`.
- **Le schede che non ci stanno vanno nel «⋯N».** Ogni gruppo (quelle del file, quelle del Vault) finisce con un
  bottone `.mmore` nascosto. `fitTabs()` in `margin.js` misura la fila a larghezza naturale (classe `fit`): se esce a
  destra, prima stringe il nome della scheda scelta fino a `TAB_NAME_MIN` (68 px, lo stesso numero del `min-width` in
  `margin.css`), poi nasconde (`.over`) le ultime schede del gruppo che ne mostra di più (a parità cede il Vault) e
  mostra il «⋯N» col numero. La scheda ricordata di ogni gruppo (`groupIx`) non va mai nel «⋯». Se non basta ancora,
  il campo del nome che si sta scrivendo scorre dentro sé stesso e, in ultimo, la scheda scelta resta solo figura
  (`tight`). Si rimisura a ogni cambio di scheda, di larghezza (ResizeObserver) e a ogni lettera del nome.
- **Il menu del «⋯N»** (`moreMenu`) elenca le schede nascoste con figura e nome; sceglierne una la porta nella fila al
  posto dell'ultima. Da tastiera le frecce passano anche per le schede nascoste.
- **La rotella sopra le schede** (`MT_WHEEL`, come la rotella delle pillole: uno scatto, una scheda, ferma ai capi)
  scorre il gruppo sotto il puntatore; sopra l'altro gruppo il primo scatto va alla sua scheda ricordata.
- I riquadri si trascinano solo sulle schede visibili; verso una nascosta c'è «Sposta nella scheda» nel menu del
  riquadro.

## Versione 25: gli script e la Lavagna

    node t.mjs sc1,sc2 light      # scena-v25.mjs: la prima domanda, DataviewJS e `$=`, gli errori alla riga giusta, il ciclo che non finisce; «Esegui», Annulla, i gradini, la domanda del programma, il registro
    node t.mjs sc3 dark           # le foto: la nota con gli script, la pagina di un .js, Impostazioni › Script, la domanda del programma
    node t.mjs sc4 light          # la shell finta: ~ e $HOME come in bash, cwd, un ~ tra virgolette che non si espande
    node t.mjs lv1,lv2,lv3 light  # scena-lavagna.mjs: le foto, i gesti, il disegno dal vivo sulla lavagna
    node t.mjs lv4 dark           # l'astuccio a sinistra e a destra, il menu della maniglia, i due Esc, Testo da tastiera, stretto con due riquadri

Proposta, scritta per l'app in `PROMPT-agente-v24-obsidian.md`: sezione 8 (gli script) e sezione 9 (la Lavagna).

**Gli script.** I blocchi `dataviewjs`, le righe `$=`, i modelli di Templater con `<%* %>`, `tp.user` e i file `.js` del
vault girano in una scatola chiusa. Nell'app la scatola sarà QuickJS in WASM; qui è un Web Worker, uno per ogni
esecuzione, che non è un confine di sicurezza: il simulatore mostra il comportamento, non la sicurezza.
- `obs-script.js`: la scatola (`scWorkerRT`). Il suo corpo diventa testo e gira nel Worker, caricato da un Blob: niente
  `eval`, e `fetch`, `XMLHttpRequest`, `WebSocket` e `importScripts` tolti prima che parta il codice. Dentro c'è il finto
  Obsidian (`app`, `dv`, `tp`, `require`, `moment`, `Notice`) sopra una fotografia del vault.
- `obs-script-run.js`: la parte di Fub. Monta il sorgente a pezzi e sa dove sta ogni riga, così un errore indica la riga
  della nota (`scSource`). Fa girare blocchi, righe, modelli e comandi (`scRun`, `scRunCmd`) con un limite di 2 secondi
  per ciò che si mostra e 30 per comandi e modelli (con «Ferma» nell'avviso); il tempo non corre mentre si risponde a una
  domanda. Applica le scritture tutte insieme, con un solo «Annulla», e scrive il registro (`SC.log`). Un blocco si
  ricalcola solo se cambia una nota che ha letto.
- `obs-script-ui.js`: i pulsanti delle schede, Impostazioni › Script (`scLvHTML`, `SC_LVTEXT`) e il registro;
  `obs-script.css` (prefisso `sc-`).
- I gradini, per vault, in Impostazioni › Script (`script.level`, a segmenti): Spenti · Solo il vault · Vault e
  internet · Tutto il computer. Di serie Spenti. La prima volta una scheda nella nota chiede «Li lascio girare?» (per un
  modello o un comando è una finestrella, `scAllow`); «Sì» porta a «Solo il vault».
- Al gradino «Tutto il computer» uno script può avviare programmi: la prima volta Fub chiede «Sempre · Solo ora · No»
  (`scAskProgram`, `script.ask-program`); «Sempre» lo mette in `script.programs`. Un programma parte nella cartella del
  vault, salvo un `cwd` dato dallo script. Internet (`scNetBody`) e i programmi e i file del computer (`SC.fs`) sono finti.
- Gli script d'esempio stanno in `obs-vault.js` (cartella `Script`, scritti da me). Excalidraw Automate (il menu «Script»
  del disegno) non è nel simulatore: è nel PROMPT.

**La Lavagna** (`obs-canvas.js`, `obs-canvas.css`, prefissi `lv-` e `lvk-`). Un file `.canvas` di Obsidian (JSON
Canvas 1.0) si apre come lavagna: schede di testo, file, pagine web e gruppi, i collegamenti fra loro, tre modi
(Visualizzazione, Modifica, Sorgente). L'app ha già una Lavagna molto più ricca (`apps/client/src/editors/canvas`):
qui c'è solo ciò che serve per decidere.
- **Gli strumenti stanno nell'astuccio in basso**, come nel PDF, negli SVG e in Excalidraw (deciso dal maintainer il
  2026-11-24): Annulla e Ripeti, Selezione (V) e Mano (H), Testo (T) e Collega (C), le aggiunte (File, Pagina web,
  Gruppo, Disegno nuovo). `cvkMake`, `cvkPaint`, `cvkClick`. La maniglia lo sposta a sinistra o a destra, e il lato è
  lo stesso degli altri astucci: `cvLive` è nel giro di `pdkSideSet` e `pdkSide` in `pdf-tools.js`.
- **Stretto.** Sotto 560 px (di larghezza se è in basso, di altezza se è a lato) le quattro aggiunte diventano un «+»
  con un menu; sotto 442 px spariscono Annulla e Ripeti, come nel PDF (`@container pdvs`).
- **«Mostra tutta la lavagna»** lascia libero lo spazio dell'astuccio (`cvFrame`, `CV_DOCK` = 64 px sul suo lato).
- La barra in alto tiene il nome di ciò che è scelto e lo zoom. In Sorgente l'astuccio non c'è; mentre si disegna dal
  vivo sulla lavagna si vede solo quello di Excalidraw (`.lv[data-live]`).
- **Il file.** Ogni gesto riscrive il file; i campi che la Lavagna non conosce restano. Il simulatore riscrive tutto il
  JSON con le tabulazioni, come Obsidian; l'app cambia solo i byte toccati. Un file che non si legge dice riga e colonna
  e lascia l'ultima lavagna buona, ferma; un file vuoto è una lavagna vuota.
- **Il disegno sulla lavagna.** «Disegno nuovo» crea un `.excalidraw.md` e ne mette la scheda; «Disegna qui» (o il
  doppio clic) apre la superficie di Excalidraw sulla scheda, «Fatto» la chiude (`cvExOpen`, `cvExClose`).
- **Il resto.** «Stile delle schede: Fub · A mano» (`canvas.style`, proposta, uno solo per tutto il vault); la sigla
  CANVAS sul titolo; la scheda «Schede» nel margine (`lv-schede`, proposta); la miniatura in Ctrl Tab (`cvThumb`); i
  collegamenti delle schede nei rimandi della nota (`cvLinksOf`), ma non nel grafo; le schede web senza anteprima.
- La voce «Disegno a mano» del menu «/» qui non c'è, perché l'editor non si tocca: si trova nel lanciatore (Ctrl O). Nel
  PROMPT è scritta per l'app.

I ganci negli altri file: `build3.py` (i file nuovi dopo `obs-exv-side.js`), `sheet.js` (`kind` `canvas`, `cvMount`,
`cvLeave`, `cvMode`, `cvWords`, `cvHints`), `panes.js` (`fmtOf`: CANVAS e JS; `cvDrop`), `workspaces.js` (`cvDrop`),
`obs-md.js` (`cvLinksOf`, `cvRefresh`), `pdf-tools.js` (`cvLive`), `switcher.js` (`cvThumb`), `margin.js` (`lv-schede`,
`cvBoxBody`), `vault.js` (`MARGIN_KEY` `fub-sim-margine-6`), `settings-data.js` (la sezione Script e `canvas.style`),
`obs-vault.js` (gli script d'esempio e la lavagna «Mappa della mostra», `ob-lavagna`), `boot.js` (`SC`, `scRun` e gli
altri aiuti del banco in `window.__fub`).

Deciso il 2026-11-24: la scatola degli script, la rete spenta di serie e accesa per vault, una domanda sola per vault,
QuickJS, e il gradino «Tutto il computer» coi programmi («Fub vuole essere all'insegna della libertà»); gli strumenti
della Lavagna nell'astuccio in basso. I testi delle domande, i limiti di tempo, `canvas.style`, la sigla CANVAS e la
scheda «Schede» aspettano il verdetto.

## Versione 24: arrivi da Obsidian

    node t.mjs ob1 light          # scena-v24.mjs: il motore. Andata e ritorno di Kanban ed Excalidraw (anche coi file d'esempio dei plugin, letti da ~/.cache/fub-prealpha/plugin-src), LZ, ricorrenze, spunte, Dataview
    node t.mjs ob2 dark           # le pagine: l'arrivo, Tasks, Dataview, un libro coi richiami, la bacheca, il disegno
    node t.mjs ob3,ob7 light      # i modelli: le domande, il Verbale dal menu, la nota del giorno, il pannello Modelli
    node t.mjs ob4,ob5 light      # la bacheca trascinata (anche Alt e le frecce), il disegno spostato e corretto, la spunta, il sorgente che si scrive
    node t.mjs ob6 light          # le superfici di Fub: Dataview come le Basi, le tre viste della bacheca, Tasks come i Compiti
    node t.mjs ob8 light          # la superficie di Excalidraw, la scheda «Disegna qui», «Disegno a mano»
    node t.mjs ob8 light 1440 1 rm
    node t.mjs ob9 light          # «Trasforma in Base»: le voci, i rifiuti, il file .base, le stesse note di Dataview, la nota intatta, le sigle EX e BASE

Proposta. Una parte del vault del banco è scritta con Obsidian e coi suoi plugin più scaricati: in `obs-vault.js` ci sono
la cartella `.obsidian` (i `data.json` dei plugin, coi nomi di campo veri) e le note nel formato esatto che quei plugin
scrivono. Fub non esegue il codice dei plugin: legge i loro file, li mostra coi suoi componenti e, quando si cambia
qualcosa, li riscrive nello stesso formato. Il testo del file è la verità, la pagina si rifà da lì. Ogni plugin poggia su
un pezzo che Fub ha già (le Basi, la vista Compiti, la vista dei disegni SVG, le finestre, il calendario): nessuna
interfaccia presa da fuori. Nell'app tutto questo è Rust in `crates/fub-features`: `PROMPT-agente-v24-obsidian.md`.

I file, nell'ordine di `build3.py`: `obs-vault.js` (prima dei dati delle note), poi `obs-md.js` (le proprietà, i campi
in riga, i link, la pagina), `obs-base.js` (la superficie delle Basi condivisa), `obs-tasks.js`, `obs-dataview.js`, `obs-basefile.js`,
`obs-templater.js`, `obs-kanban.js`, `obs-excalidraw.js`, `obs-exv-motore.js`, `obs-exv.js`, `obs-exv-side.js`,
`obs-arrivo.js`; le regole in `obs.css` (prefisso `ob-`) e `obs-exv.css` (prefissi `exv-`, `exk-`, `exd-`, `exl-`,
`exh-`, `exs-`). Nessun selettore parte da una classe dell'editor: l'editor Markdown resta identico al byte.

- **L'arrivo** (`obs-arrivo.js`). Con una cartella `.obsidian/` Fub lo dice una volta: una pagina che è un resoconto, non
  un file del vault. Per ogni plugin che cosa funziona («Funziona», «Lo fa Fub», «In parte», «Non ancora»), in che modo,
  che cosa è diverso (`OB_PLUG`), quali impostazioni ha preso, che cosa non ha capito, che cosa ha riscritto. Le
  Impostazioni hanno una sezione «Da Obsidian» (`ob.donedate`, `ob.dvdate`, `ob.tpcancel`, `ob.kblang`, `ob.exstyle`).
- **Tasks** (`obs-tasks.js`, formato di obsidian-tasks 8.6, MIT). I segni si leggono dalla fine della riga e si
  riscrivono nel suo ordine; la spunta mette ✅ con la data; una ricorrenza crea il compito dopo, sopra quello fatto; i
  compiti con una data entrano nell'agenda di Fub e spuntarli lì riscrive la riga. Le interrogazioni `tasks` filtrano,
  ordinano per urgenza, raggruppano, si spiegano, e si vedono come la vista Compiti. Le aggiunte di Fub sono segnate
  «proposta».
- **Dataview** (`obs-dataview.js`, logica di dataview 0.5.68, MIT). TABLE, LIST, TASK, CALENDAR con FROM, WHERE, SORT,
  GROUP BY, FLATTEN, LIMIT nell'ordine in cui sono scritti, e `= espressione` nel testo. I risultati usano la superficie
  delle Basi (`obs-base.js`): Tabella, Elenco, Calendario, Compiti, i gruppi. Ordinare e cercare dalla barra valgono solo
  per la vista; una cella si cambia solo se è una proprietà semplice (`obFmSet`, che tocca una riga sola). DataviewJS non
  si esegue: resta nel file e lo dice.
- **«Trasforma in Base»** (`obs-basefile.js`, menu ⋯ di una tabella di Dataview). Crea un file `.base` vero, nel formato
  di `crates/fub-format-base` (`version: 1`, `filters` con `and`/`or`/`not`/`condition`, `properties` con `display_name`,
  `views` con `order`, `sort`, `limit`), accanto alla nota: si chiama «nota - titoletto» (con ` 1`, ` 2` se c'è già) e
  si apre a destra. **Il blocco di Dataview resta nella nota, com'era**: la nota non cambia di un byte. Prima di
  scrivere, Fub fa girare la Base con le regole di `base.rs` (tag solo dal frontmatter e uguali, `file.name` con
  l'estensione, i vuoti in fondo in tutti e due i versi, i campi in riga non letti) e la confronta con Dataview: stesse
  note, stesso ordine, stessi valori nelle colonne. Se no la voce è spenta e dice perché. Restano spente: LIST, TASK e
  CALENDAR (le Basi fanno tabelle), GROUP BY, FLATTEN, date che si muovono (`today`, `now`, `dur(`), `this.`, FROM con un
  collegamento, colonne calcolate, `file.name` in un filtro (Dataview lo legge senza «.md»), i campi del file che le Basi
  non hanno (`file.ctime` e simili), un campo in riga. Passano: tag, cartelle, `-` e `!`, `=`, `!=`, `<`, `>`, `contains`,
  `null`, `AS`, più SORT, LIMIT, `file.path`, `file.folder`, `file.ext`. Il file si apre in due modi (Tabella e Sorgente,
  `MODES.base`), senza la barra del Markdown; se il testo non si legge, la pagina dice perché e il testo resta com'è.
- **Le sigle sul titolo del riquadro.** Un `.excalidraw.md` dice EX (viola, `--g4`), un `.base` dice BASE (verde acqua,
  `--g8`): i colori sono una mia scelta.
- **Templater** (`obs-templater.js`, AGPL: niente codice copiato). Gli stessi tag (`<% %>`, `<%* %>`, `-` e `_`); niente
  `eval`: un piccolo interprete capisce il JavaScript che si scrive nei modelli e le funzioni `tp.date`, `tp.file`,
  `tp.system` (le domande nelle finestre di Fub). Valgono i modelli per cartella, quello della nota del giorno e i
  `{{date:FORMATO}}` dei Modelli di Obsidian. Ciò che non capisce resta nella nota com'era, con un avviso.
- **Kanban** (`obs-kanban.js`, GPL: niente codice copiato). Il motore legge e riscrive il file byte per byte (se non
  cambi niente resta identico; le righe vuote fuori norma restano). La bacheca si disegna con la Bacheca delle Basi, le
  carte piatte. Si trascinano le carte (anche da tastiera, con Alt e le frecce), si aggiungono, rinominano, spostano e
  tolgono corsie, si ordina una corsia, «Nuova nota dalla carta», si archiviano le carte fatte. Le tre viste di Kanban
  sono Bacheca, Tabella ed Elenco; la vista sta nel file come la scrive Kanban (`kanban-plugin: board`, `table`, `list`):
  la bacheca si apre così e cambiarla riscrive quella riga sola (`kbViewOf`, `kbSetView`).
- **Excalidraw.** `obs-excalidraw.js` legge e scrive il file `.excalidraw.md` (le proprietà, i testi con `^id`, i link,
  la scena compressa con LZ a pezzi di 256 caratteri, come LZString, MIT) e disegna l'immagine che compare nelle note
  (`exSvg`). `obs-exv-motore.js` ha ciò che serve a tutti e due: famiglie e colori del formato, tratteggi, tratto a mano
  libera, punte, misure dei testi, id di 8 caratteri, indici d'ordine, elementi nuovi con tutti i campi. I testi della
  sezione Markdown vincono sulla scena (`exMdWins`), come quando il plugin apre il file.
  - *La superficie* (`obs-exv.js`). Un file `.excalidraw.md` si apre come gli SVG (`kind` `ex` in `sheet.js`): la barra
    con lo zoom, l'astuccio (`exkMake`: disfa, rifà, selezione, mano, forme, linee, matita, testo, gomma, lucchetto,
    stile), tre modi (Visualizzazione, Modifica, Sorgente). Gli strumenti e i tasti sono quelli di Excalidraw
    (`EXV_KEYS`: V/1, H, R/2, D/3, O/4, A/5, L/6, P/7, T/8, E/0, Q); le frecce si agganciano alle forme e le seguono; il
    testo si scrive sulla tela (`exvTypeOpen`), doppio clic in una forma fa il testo legato. Ogni gesto riscrive il
    file come il plugin (`exvCommit`); ciò che non si tocca resta com'era. «A mano» è il tratto di serie, «Pulito» cambia
    solo lo sguardo (finestra dello zoom). La carta notte dei PDF vale anche qui.
  - *I riquadri* (`obs-exv-side.js`, scheda «Disegno» del margine, `e1`). Livelli (l'occhio nasconde solo alla vista,
    il lucchetto scrive `locked`), Design (tratto, sfondo, misure coi campi − +, rotazione, spessore, opacità, testo),
    Cronologia (i passi della superficie; un clic salta lì in un colpo).
  - *La scheda nella nota.* Sotto l'immagine di un disegno incorporato, «Disegna qui» apre la stessa superficie, più
    piccola, al posto dell'immagine (`exCardOpen`, «Fatto» la chiude). Il disegno resta un file suo: Fub non scrive mai
    un disegno dentro la nota.
  - *«Disegno a mano»* (lanciatore, `exNewInNote`). Come il plugin: il file va nella cartella degli allegati (o in quella
    di Excalidraw se `embedUseExcalidrawFolder`), si chiama nome della nota + `YYYY-MM-DD HH.mm.ss` + `.excalidraw.md`, in
    fondo alla nota si scrive `![[…]]` e il disegno si apre accanto, già in Modifica.
  - *La Lavagna* ha in Impostazioni «Stile delle schede: Fub · A mano» (`canvas.style`, proposta). Dalla v25 la
    Lavagna è nel simulatore: vedi la sezione «Versione 25».
- **Calendar.** Lo fa il calendario di Fub, con le stesse note del giorno; CALENDAR di Dataview è la vista Calendario
  delle Basi.

I ganci negli altri file: `sheet.js` (`kindFor`, `MODES.ex`, `MODES.base`, `exMount`/`exLeave`, le parole e gli aiuti), `panes.js` e
`workspaces.js` (`exDrop`), `margin.js` (`KIND.ex`, le tre viste `ex-*`), `vault.js` (`MARGIN_KEY` `fub-sim-margine-5`, la
scheda `e1`), `menus.js`, `pdf-view.js` e `pdf-tools.js` (`exvLive`: la carta e il lato dell'astuccio), `palette.js`
(«Disegno a mano»), `settings-data.js`, `icons.js` (`diamond`), `boot.js` (gli aiuti del banco in `window.__fub`);
per le Basi: `obs-md.js` (un `.base` non ha indice Markdown, `obsPage` → `bfPage`, `obsSrc` → `bfSrc`), `obs-tasks.js`
(`obNoteIds` salta i `.base`), `obs-dataview.js` (la voce nel menu), `panes.js` (`fmtOf`), `workspaces.js` (`WS_EXT`).

Provato nel banco, in chiaro, in scuro e col moto ridotto, nessun errore nella pagina: i tre file di Kanban (quello del
vault e i due d'esempio del plugin) e i due disegni (quello del vault e il 2389 d'esempio) tornano identici al byte; LZ
6/6; le ricorrenze tutte giuste; dei 905 compiti di Tasks-Demo 892 si riscrivono identici; gli altri 13 cambiano come li
cambia Tasks quando riscrive un compito (spazi doppi tolti, la priorità prima della scadenza), e solo se li tocchi.
Nella superficie: R e un trascinamento fanno un rettangolo, il doppio clic ci scrive dentro (il testo arriva nel file con
un `^id` di 8 caratteri), la larghezza da Design, due Ctrl Z e Ctrl Shift Z, il file che torna da sé; la scheda nella nota prende il fuoco e lo ridà alla chiusura; «Disegno a mano» crea
`Compiti della mostra 2026-11-21 10.30.00.excalidraw.md` in Allegati (l'orologio del simulatore è fisso). La vista della
bacheca: board → table → list → board, e il file torna com'era. «Trasforma in Base» (ob9): delle cinque interrogazioni
della nota «Le mie letture» si accende solo «Letti» (le altre sono LIST, CALENDAR, GROUP BY e TASK); il file nasce, la
nota resta identica, le righe della Base sono quelle di Dataview; altre nove interrogazioni provate a mano danno i
rifiuti giusti o le stesse note nello stesso ordine; un file rotto (`type: torta`) mostra l'errore; una seconda volta
nasce `Le mie letture - Letti 1.base`.

Deciso il 2026-11-24 (il maintainer ha accettato le proposte): «Disegno a mano» resta il nome; le icone degli strumenti
restano; la sigla del titolo dice EX per un `.excalidraw.md`; la Cronologia schiacciata resta; `canvas.style` resta
un'impostazione sola per tutto il vault; la barra vuota in Sorgente resta; un disegno vuoto non ha inviti; il gruppo
«Oggi» dei Compiti va portato nell'app (`tasks.rs`, solo nel PROMPT); «Trasforma in Base» si fa davvero, lasciando il
blocco di Dataview nella nota.

Non verificato: che Obsidian legga i `.base` di Fub. Fub scrive i filtri come `condition:` e le proprietà senza `note.`,
Obsidian li scrive come stringhe (`file.hasTag("libro")`, `note.stato == "letto"`): va provato come la prova T17a.

## Versione 23: salta a ciò che vedi

    node t.mjs sj1 light          # scena-v23.mjs: Alt J tenuto (quante lettere, sovrapposte, fuori), una scheda del margine battendo, tenuto e lasciato, tocco breve, due lettere e Backspace, un numero, Esc, una riga dell'albero, un collegamento nell'editor e uno in un foglio statico, il clic
    node t.mjs sj2 dark           # la voce nelle Scorciatoie, l'avviso con Ctrl O, F9 al posto di Alt J, il lanciatore aperto, la riga dei suggerimenti
    node t.mjs sj1,sj2 light 1440 1 rm

Proposta: nell'app non c'è. Tutto sta in `salta.js` e `salta.css` (prefisso `jmp-`); i ganci negli altri file li mette
`../v23.py`: il montaggio (`build3.py`, `salta.js` prima di `menus.js`), la voce `shell.jump` in `keys.js` (sesto campo `prop`,
che `sKey` in `settings-data.js` passa avanti, e la pagina «Scorciatoie» la segna «proposta»), la chiamata in `menus.js`,
l'uscita in `xlsx-edit.js` e gli aiuti del banco in `boot.js`.

- **Il tasto.** `shell.jump`, di serie `Alt-j`: non lo usano Fub (cercato nel codice di `integra3`), l'editor, Chrome e
  Firefox (nemmeno i menu in italiano), né niri. Si cambia nella pagina «Scorciatoie» come gli altri, e `kbIssues` segnala
  da solo gli scontri (con `Mod-o`: «Ctrl O è assegnata anche a Vai alla nota»). `jmpIs(e)` confronta l'accordo con la voce
  attuale; se la voce è una sequenza ci arriva `kbWhich` in `menus.js`.
- **L'ordine dei tasti.** In `menus.js`, ascoltatore in cattura sulla finestra: dopo il piano, il trascinamento e lo
  scambiatore viene `jmpKeydown(e)`, prima di Esc e di tutto il resto. Il foglio di calcolo ha un ascoltatore in cattura
  registrato prima: esce con `jmpBusy(e)`.
- **Tenuto o toccato.** `jmpOpen` si segna i modificatori tenuti (`JMP.held`) e l'ora. Al `keyup` di uno di loro: se non hai
  battuto niente e sono passati più di 300 ms (`JMP_TAP`) le lettere spariscono; con un tocco breve restano. Premere di nuovo il
  tasto, Esc, un clic, la rotella, lo scorrimento di un pannello, il ridimensionamento o la finestra che perde il fuoco le
  spengono. Lo scorrimento della pagina intera no: le lettere stanno dentro `.app` e si muovono con lei.
- **I bersagli** (`jmpTargets`). Tutto ciò che corrisponde a `JMP_SEL` dentro `.app`, tranne ciò che è nascosto, inerte,
  disabilitato, trasparente (`jmpSeen`, anche per via di un antenato: i controlli che compaiono al passaggio del puntatore) o
  coperto: `elementFromPoint` in tre punti deve trovare il bersaglio stesso. Nell'editor (`#win`) niente blocchi
  `contenteditable`, solo collegamenti e controlli. Un menu o il lanciatore aperti restano, e coprono ciò che sta sotto.
  L'ordine è di lettura: righe di 14 px, poi da sinistra.
- **Le etichette** (`jmpLabels`). L'alfabeto parte dalla riga di casa (`JMP_ABC`) e toglie la lettera del tasto stesso.
  Se i bersagli sono più delle lettere, le ultime k lettere fanno da prefisso di etichette doppie e le prime restano singole:
  nessuna etichetta è l'inizio di un'altra. Battuta una lettera, quelle che non combaciano si spengono (`.off`) e la lettera
  fatta prende il colore d'accento; una lettera che non porta a niente fa lo scossone (`.no`); Backspace torna indietro; un
  numero o un segno vengono inghiottiti; gli altri tasti spengono e passano.
- **Dove sta la tessera.** Icone piccole e collegamenti nel testo: sull'angolo in alto a sinistra, sollevata. Righe e bottoni
  larghi: sul bordo sinistro, con 7 px dentro, a metà altezza (in alto se il bersaglio è alto più di 30 px). Nodi di un SVG
  piccoli (il grafo): al centro. Se ne copre un'altra prova 4 px a sinistra, poi 9 px su o giù, poi a destra.
- **Arrivarci** (`jmpGo`). Un campo (testo, area, select, slider, contenteditable) prende il fuoco col cursore in fondo; il
  resto riceve un `click()` (un nodo SVG un `MouseEvent`), quindi un collegamento si apre, una riga dell'albero apre la nota,
  una scheda si accende.
- **La riga in basso.** Con `editor.hints` accesa dice «Batti la lettera per arrivarci · Esc chiude»; alla chiusura torna
  quella di prima (`setHints(FOCUS)`).
- **Lo stile.** `.jmp-layer` sopra i menu (z-index 85) e senza clic; la tessera usa `--ink-bg`/`--ink-fg` con un filo di
  `--bg` attorno. Col moto ridotto (del sistema o del simulatore, classe `.rm`) niente comparsa né scossone: un'attenuazione.
  In `forced-colors` usa Highlight.

Provato nel banco, in chiaro, in scuro e col moto ridotto: sulla nota «Mostra di primavera» 107 lettere (21 singole, 86
doppie), nessuna sovrapposta né fuori, nessun blocco dell'editor; tenuto e lasciato spegne, il tocco breve no; la scheda
«Grafo», una riga dell'albero, un collegamento dell'editor e uno di un foglio statico ci arrivano; nel lanciatore aperto solo
le sue 16-18 voci prendono una lettera; F9 al posto di Alt J funziona e Alt J smette. Nessun errore nella pagina. Ciò che sta
fuori dallo schermo non prende lettera (nel banco, in fondo alla barra, «Cambia luce»).

## Versione 22: il grafo locale e la strada più corta

    node t.mjs vg1 light          # scena-v22.mjs: la scheda «Grafo» su «Mostra», profondità 1-2-3, i versi, il passaggio, segue la nota, la tastiera, il vuoto
    node t.mjs vg2 dark           # la strada barche → riunione nel grafo grande e nella scheda, «nessuna strada», il lanciatore, la pillola
    node t.mjs vg1,vg2 light 1440 1 rm

Tutto sta in `vicini.js` e `vicini.css` (prefissi `lgv-` e `gp-`); i ganci negli altri file li mette `../v22.py`.

**Il grafo locale** (riquadro `vicini` nel catalogo di `margin.js`; scheda `n3` «Grafo» di serie nel gruppo della nota, e
aggiunta una volta sola a chi aveva già una barra salvata: il segno è `fub-sim-vicini-scheda`). Di vero in Fub: il grafo
locale dentro la vista del grafo, `neighbors()` in `link_graph.rs`, con profondità 1-3 e verso (in uscita, in entrata,
entrambi). `lgvWalk(seed, depth, dir)` fa la stessa visita in ampiezza: ogni nota una volta, alla distanza più corta, con
l'arco che l'ha raggiunta (`via`). Gli archi disegnati sono solo quelli della visita, come nell'app; la freccia però segue il
verso vero del link (`fw`, `bw`: due punte se il link va nei due versi), mentre l'app con «entrambi» disegna il verso della
visita. `renderStack` affida il riquadro a `lgvRender(rows, nid, animate)`, che costruisce lo scheletro una volta e lo
riattacca; `lgvPark()` lo stacca quando il riquadro non ha una nota. La firma `nid|depth|dir|LINKS.length` evita di ridisegnare
per niente.
- La disposizione (`lgvLayout`): anelli ellittici, uno per salto, un po' più alti che larghi; il primo anello in ordine di
  titolo da mezzogiorno, gli altri vicino all'angolo del genitore. Un `ResizeObserver` sul palco ridispone senza animazione.
- Il moto (`lgvPlace`, `lgvAnim`): chi resta plana al posto nuovo, chi entra spunta dal genitore, chi esce sfuma (260 ms; niente
  col moto ridotto). Il tempo del fotogramma è limitato in basso a zero, altrimenti il primo passo andrebbe all'indietro.
- I nomi (`lgvLabels`, `lgvLabelFor`, `lgvWrap`): la nota a fuoco e il primo anello, su due righe se serve (si spezza fra le
  parole; una parola che non ci sta fa provare un altro posto). I posti, in ordine: di lato verso l'esterno, poi sopra o sotto.
  Un nome che urterebbe un altro nome o un pallino non si accende. Le etichette non lampeggiano: quella che resta dallo
  stesso lato viaggia col nodo, quella che cambia lato aspetta la fine del moto. Al passaggio o col fuoco (`lgvTmp`,
  `lgvLabelTight`) il nome intero su una riga, e la riga in fondo (`lgvSay`) dice nome, salti e verso; va a capo solo fra un
  pezzo e l'altro (`.lgv-nw`).
- Clic: apre la nota; Ctrl clic: accanto; Maiusc clic: la strada da qui a lì. Tastiera: un nodo solo nel giro del Tab, le
  frecce vanno al vicino in quella direzione, Home al centro, Invio apre, Maiusc Invio fa la strada. Profondità e verso stanno in
  `localStorage` (`fub-sim-vicini`).

**La strada più corta** (proposta: nell'app non c'è). `gpFind(a, b)` è una visita in ampiezza sui link nei due versi, con i
vicini in ordine di titolo, quindi a parità di passi vince la strada coi titoli che vengono prima; restituisce le note e il
verso di ogni passo. `gpSet(a, b, o)` la accende (`G.path`), o dice con un avviso che non c'è. Si chiede:
- da «Strada verso…» nella scheda, o dal comando del lanciatore «Grafo: strada verso…» (`pathAsk`): il lanciatore in modo
  «scegli una nota» (`pick` con `ph`, `al`, `can`, `recent`, `row`, `foot`, `footDis`, `footNone`, `noNew`), ogni riga coi passi;
  le note che non hanno strada sono spente. Esc riporta il fuoco dov'era;
- da Maiusc clic (o Maiusc Invio) su un nodo, nella scheda o nel grafo grande (`gpTo`).
Nella scheda la strada diventa una linea di metro (`lgvMetro`): le stazioni sono pulsanti che aprono la nota, fra l'una e
l'altra il verso del link; «Mostra nel grafo» apre il grafo grande. Lì (`gpIx`, `gpApply`, `gpDraw`, `gpRings`, `gpPill`) i nodi
della strada restano accesi e il resto si spegne (`matchSet`), l'inquadratura li prende tutti (`gpBounds`; col moto ridotto
senza volo), la strada cresce da A verso B con un alone e la punta in fondo, e la pillola in alto dice «A → … → B · n passi ×».
Esc nel grafo o la × la tolgono; «Adatta» rinuncia all'inquadratura ma tiene la strada. Se nella portata locale del grafo grande
mancano dei nodi della strada, si passa alla portata intera. `window.__fub`: `LGV`, `gpSet`, `gpClear`, `gpTo`, `gpIx`,
`pathAsk`, `lgvWalk`, `gpFind`.

## Versione 21: avvisi che tengono il gesto, riquadri legati, riprendi da dove eri

    node t.mjs av1 light                      # scena-v21.mjs: il cestino → «Annulla» dalla campanella; un gesto che scade; «×2»
    node t.mjs lg1 light 1280 1 "" 620        # scena-v21b.mjs: la catena, «Da sé», Affianca la Lettura, aperture che seguono, PDF in due
    node t.mjs rp1 dark 1280 2 "" 620         # il PDF lungo a pagina 37, la riga di lettura, la nota che torna al suo blocco, «Dall'inizio», Ctrl Tab
    node t.mjs rp2,st1 light 1280 1 "" 620    # l'editor vivo, il DOCX e il foglio di calcolo riaperti; la sezione «Riquadri e lettura»

Una finestra bassa (620) serve perché la nota più lunga del vault finto scorra abbastanza.

**Gli avvisi.** `NT` (`core.js`, al più `NT_MAX` = 50) è lo storico: `{ html, acts, when, times, bye }`. `toast(html, o)` ci scrive
sempre (`ntLog`; `o.log === false` no), e un avviso uguale al primo della lista ne alza `times`. Un gesto è `{ t, run, valid,
nav, spent }`: vale finché `ntLive(a)` (né usato, né scaduto, `valid()` se c'è). `ntUse` lo esegue da dove capita, volante o
campanella, e lo segna usato. `bye` è la funzione che toglie l'avviso volante: aprire la campanella (`ntOpen`, `menus.js`) li
toglie tutti e segna letto. La lista è `ntItems` (`menus.js`), con le righe a pulsanti di `openMenu` (`{ row, acts }`) e
«Pulisci» in fondo; lo stile in `avvisi.css`. Tre avvisi d'esempio in fondo a `menus.js`. I gesti che scadono davvero:
`dxValid`, `xlValid`, `svkValid` (il documento, il foglio, il disegno: «Annulla» vale finché quel passo è l'ultimo).

**Riquadri legati** (`legato.js`, `legato.css`). Di vero in Fub: `shell.pane.link` / `shell.pane.unlink` («Collega il
riquadro» / «Scollega il riquadro») e `shell.pane.reading.beside` («Affianca la Lettura»), nessuno con un tasto di serie; i
testi sono quelli del catalogo. Qui `p.link` dice che un riquadro è collegato: i collegati seguono le stesse aperture
(`lkSpread`, chiamato da `show` attraverso `rpArrive`; non per le viste uniche né per il foglio vuoto) e, sullo stesso file,
scorrono insieme. Proposte del simulatore:
- la catena `.lk-btn` nell'intestazione (`paneTpl`, `lkHead` da `drawHead`): c'è quando lo stesso file è in due riquadri o
  quando il riquadro è collegato; un clic (`lkToggle`) lega tutti i riquadri di quel file o li separa;
- `panes.link` = `auto` («Da sé», Impostazioni › Finestra › «Riquadri e lettura»): due riquadri sullo stesso file scorrono
  insieme senza catena; separati a mano, il file va in `LK_OFF` finché resta in due riquadri.
Lo scorrere: un ascoltatore `scroll` in cattura su `document` trova il riquadro (`barScroll(p) === e.target`), porta i
compagni al suo punto (`lkFollow`) e ricorda in `LK_ECHO` lo scorrimento che ha causato, per non farselo rimandare
indietro. Il punto di una nota (`lkNoteAt` / `lkNotePut`) è il blocco in cima e quanto ne è passato, così Scrittura e Lettura
affiancate restano sullo stesso paragrafo; con un numero di blocchi diverso si ripiega sulla proporzione. Il punto di un
PDF è pagina e frazione (`pdvAnchor`). Un DOCX e un foglio di calcolo hanno una vista sola per file: non si legano.
«Affianca la Lettura» è `lkBeside(p)`: se il riquadro è in Lettura passa a Sorgente, apre la stessa nota a destra in
Lettura (o nel riquadro accanto, con quattro già aperti) e collega i due. Per un riquadro che è già lo specchio dice che si
scrive nell'altro. I comandi stanno nel menu del pannello (`lkItems` in fondo a `paneItems`) e nel lanciatore; per l'editor
vivo il menu del pannello è quello dell'editor, quindi lì si passa dal tasto destro sull'intestazione o dal lanciatore.
Il modo di un foglio statico ora è del riquadro (`modeOf` legge `p.winB.dataset.mode`): due riquadri sulla stessa nota possono
stare uno in Scrittura e uno in Lettura.

**Riprendi da dove eri** (proposta: nell'app non c'è). `SPOT[id]` è l'ultimo punto lasciato di un file (`rpSave`, 160 ms
dopo che smetti di scorrere, e subito prima di lasciarlo: `rpLeave` in `show` e `closePane`). Una nota o un DOCX ci tornano in
`swapSheet` (`rpPut`; il DOCX al fotogramma dopo, quando ha posato le pagine), un PDF alla prima posa (`rpKeep` in
`pdvSized`). Il foglio di calcolo lo faceva già da sé (`x.sx`, `x.sy`). L'avviso `.rp-pill` («Ripreso a pagina 37 ·
Dall'inizio», `rpPill`) compare solo se il punto è lontano dall'inizio, il file non si vede già in un altro riquadro e
l'apertura non è in sottofondo; se ne va dopo 4 s (aspetta finché c'è sopra il puntatore o il fuoco) o al primo scorrere.
`READ[id]` è la pagina più lontana a cui ti sei fermato in un PDF; `rpPct(id)` ne fa la percentuale dalle `RP_LONG` = 12
pagine in su; `rpHead` la mette come riga sotto il nome del file (`.rp-bar` dentro `.ph-doc`), nel nome per i lettori di
schermo e nel suggerimento; la carta di Ctrl Tab la scrive accanto alle pagine. Il lanciatore non elenca i PDF, quindi lì la
cifra non c'è. Il PDF lungo d'esempio parte letto fino a pagina 38 e lasciato a pagina 37 (in testa a `legato.js`).
Le impostazioni (tutte `prop`): `panes.link`, `files.resume` (`spot` / `top`), `files.resume-note`, `files.read-progress`,
coi loro effetti in `SET_FX`. `window.__fub`: `SPOT`, `READ`, `LK_OFF`, `lkBeside`, `lkToggle`, `lkLink`, `lkAt`, `rpPct`.

## Versione 20: i workspace nel lanciatore

    node t.mjs ws1 light              # scena-ws.mjs: l'ambito «|», le anteprime, «mos» in «Tutto», «>works» fra i comandi
    node t.mjs ws2 dark               # carica «Revisione del catalogo» (tre riquadri, una nota che manca), il moto a 160 ms, «Annulla»
    node t.mjs ws3 light              # salva col nome, la riga «corrente», Tab per le azioni, rinomina, conferma dell'eliminazione
    node t.mjs ws4 light 1440 1 rm    # da «Ricerca per la mostra» (due riquadri, PDF in Visualizzazione) a «Scrittura»

- `src/workspaces.js`, `ws.css` (classi `wsv-`). I dati: `WS` (solo in memoria; i tre d'esempio in fondo al file) e
  `WS_CUR`. Un workspace è `{ id, name, tree, focus, at: [giorno, 'H:MM'], paths }`: `tree` ricalca `LAY` e ogni foglia è
  `{ files, active, mode }` (`wsLeaf`); `focus` è l'indice del riquadro in `layRects`; `paths` dà il percorso dei file
  che non ci sono più, per dirli nell'avviso.
- `wsCapture()` legge la disposizione (`tabsOf` per riquadro; `modeOf` solo se il riquadro non è uno specchio né una
  vista). `wsApply(w, o)` la rimette dentro `stage`: riusa i riquadri che mostrano già il file giusto, ne crea o ne toglie,
  chiude i file che non fanno parte del workspace; fuori da `stage` anima chi nasce (molla `wide`) e chi se ne va
  (`.pane-ghost`). `o.quiet` è il ritorno di «Annulla»; `wsBye` toglie l'avviso del caricamento precedente.
- Il lanciatore (`palette.js`): l'ambito `|` in `PAL_SC`; le righe da `wsGroups(s, has)`; `wsm` è il sotto-modo
  (`acts` le azioni di un workspace, `ask` la conferma, `name` il campo per il nome); `pal` raccoglie i gesti che le righe
  usano (`name`, `ask`, `scope`, `back`). Una riga con `stay` non chiude il lanciatore, una con `dis` non fa nulla. Il
  settimo elemento di una voce di `palCmds` è un oggetto che si fonde nella riga. Tasti: Tab apre e chiude le azioni, F2
  rinomina, Esc torna indietro di un passo, il tasto destro su una riga apre le azioni.
- Le tessere degli ambiti: il quarto elemento di `PAL_SC` a `1` lascia il solo segno col nome nel suggerimento («Tutto»,
  «Aiuto»); `.fk-bare` e lo spazio fra le tessere in `overlays.css`. Con otto tessere i nomi pieni non stavano in 740 px.
- L'anteprima: `wsPreview` e la carta `wsCard` (i riquadri in percentuale, il chip del formato, il segno dei mancanti,
  la figura della modalità presa da `MODES`). La mappa piccola della riga è `paneMap(on, W, H, tree)` (`panes.js`), che
  ora prende l'albero; anche `layRects(tree)`. La figura `warn` è in `icons.js`.
- `window.__fub`: `WS`, `wsApply`, `wsSave`, `wsCapture`, `wsCur`, `openPalette`.
- Di vero in Fub (F22): `apps/client/src/state/workspaces-ui.ts` (un pannello nella barra sinistra; menu Carica, Aggiorna,
  Rinomina, Elimina; i nomi con `promptText`), `shell-commands.ts` (il caricamento e i due avvisi, quello parziale col tono
  «guasto», senza «Annulla»), i testi `workspaces.*` in `i18n/catalog.ts`. Due difetti visti lì: `workspaces.summary` ha
  solo il plurale («1 riquadri · 1 schede»); `previewWorkspaceReport` (riga 192) scrive a mano «riquadri · tab».

## Versione 19: «Cita nella nota»

    node t.mjs cita1,cita2 light      # scena-cita.mjs: il passo di un PDF; le celle di un foglio (tabella viva, cella sola, il foglio cambia)
    node t.mjs cita3,cita4 dark       # il passo di un documento (menu e barretta); un oggetto del disegno e la zona in vista
    node t.mjs cita5 light            # una nota ferma, «Cita in un'altra nota…» dal lanciatore, «Apri a lato», «Annulla»

- `src/cite.js`, `cite.css`. `citeItems(make, from, what)` dà le due voci che ogni editor mette nel suo menu: `make` è
  asincrona, perché il testo del PDF arriva dal motore. `citeTarget` sceglie la nota, `citeRun` fa la citazione (in
  `CITE.by`, con id `citeN`) e l'avviso con «Annulla» e «Apri a lato».
- Nella nota viva il blocco entra nel foglio dell'editor (`citeLive`): un `div.blk.fcite[data-t="quote"]`, poi l'evento
  `input` che l'editor ascolta da sé. In una nota ferma va in `N[id].extra` (`citeStatic`): la pagina lo disegna con
  `citeBlock`, il sorgente con `citeMd` (`> …` per il testo, `![[…]]` per tabella e disegno).
- Le figure vive: `citeXlTable`, ridisegnata da `citeSheetChanged` (chiamata da `xlAfter` in `xlsx-ops.js`, dopo ogni comando), e
  `citeSvgFig`, ridisegnata da `citeSvgChanged` (in `svg-view.js`). Le regole delle figure cominciano con `.fcite`.
- Il ritorno: un clic su `a.fcite-src` (ascoltato in cattura) chiama `citeOpen(id, sub)`, poi `citePdfGo`, `citeXlGo`,
  `citeDxGo` o `citeSvgGo`. Il segno del punto resta finché non si tocca il file (`citeClearOn`).
- Gli innesti: il menu del testo del PDF (`pdf-view.js`), del documento (`docx.js`, e il tasto `cite` della barretta in
  `docx-bar.js`), del foglio (`xlsx-ops.js`) e del disegno (`svg-tools.js`); il lanciatore in modo scelta
  (`openPalette('', { pick })`); `window.__fub.CITE` e `.citeOpen` per le scene.
- `runSpring` in `core.js`: il tempo della molla è fermato fra 0 e 1. Prima, un primo fotogramma con l'ora precedente a
  `t0` dava un indice negativo e valori NaN per un fotogramma.
- Di vero in Fub, letto in `apps/client/src/editors/text/profiles/markdown/live-cards.ts` e `media.ts`: «Estrai» sulla
  scheda di un foglio nella nota scrive `![[Conti.xlsx#Budget!B2:C4]]`; un passo di PDF `#page=2&selection=…` si mostra
  come collegamento «nome · p. 2», perché il testo aspetta il motore dei PDF; sulla lavagna gli estratti sono `fub:parts`
  (`docs/reference/canvas-parts.md`, ADR 0242). Il gesto dall'editor del file verso la nota è una proposta.

## Versione 18: l'editor del disegno

    node t.mjs svg1,svg2 light        # scena-svg.mjs: il giro largo (si guarda, Modifica, sorgente accanto, Sorgente); si disegna
    node t.mjs svg3,svg4 dark         # la barra destra (Design, livelli, cronologia); il sorgente accanto con un errore riparato
    node t.mjs svg5,svg6 light        # Accessibilità e due pannelli sullo stesso disegno; il disegno nuovo e il disegno nella lettera

- **Il file è la verità.** Ogni gesto è una modifica piccola al testo (`svgSplice`): annulla, cronologia e sorgente vengono
  da sé, e due pannelli sullo stesso file guardano lo stesso `svgDoc(id)`. La vista non usa mai il testo come HTML: lo
  ricostruisce dall'albero letto, e prefissa id e regole di `<style>` con la chiave della vista (`sv1`, `sv2`…). Nelle
  scene un elemento si cerca quindi con `[id$="-teca"]`, non con `#teca`.
- **I modi** stanno in `MODES.svg` (`sheet.js`): Visualizzazione, Modifica, Sorgente. Il sorgente accanto è una cosa in
  più della vista (`Ctrl U`), non un modo. Con un errore nel testo `v.d.err` è pieno: gli strumenti si fermano, la vista
  resta all'ultima versione buona (`d.good`) e la Cronologia resta viva.
- **La carta** è quella dei PDF (`pdvTone()`, `svvPaper`): con la carta scura il disegno passa da
  `invert(1) hue-rotate(180deg)`, e `svkInk` dà ai campioni il colore come appare (`SVK_NIGHT`).
- **Gli innesti**: la scheda `svg` della barra destra (`margin.js`), la miniatura della tavola (`svgThumb` in
  `switcher.js`), «Nuovo disegno» nel menu di Fub (`menus.js`), in quello della cartella (`cartella.js`) e nel lanciatore
  (`palette.js`), Inserisci › Disegno nel documento (`dxInsertObj` in `docx-bar.js`, una copia ferma: `svgStatic`).
- Di vero in Fub, letto in `apps/client/src/editors/text/profiles/svg.ts`: un SVG si apre come testo, accanto a
  un'anteprima che è un `<img>` (inerte); tre modi, Sorgente, Diviso, Anteprima; l'ultima versione buona col motivo.
  Il resto di questo editor è una proposta.
- Scene: `svg1`…`svg6` in `scena-svg.mjs`. Gli aiuti in testa al file danno il centro di un elemento per id, un punto del
  disegno sullo schermo, le righe cambiate del sorgente e il cursore subito dopo un pezzo di testo.

## Versione 17b: i nomi del grafo non lampeggiano

- `graphLabels(match, cen, seed, st, k, rest, dt)` in `graph.js` ha due regimi. **In moto** (`rest` falso: il grafo si assesta, un nodo è trascinato, la vista scorre o si ingrandisce) chi è acceso resta e non cambia lato; conta solo se gli coprono il cuore del nome; dopo `LAB_MOVE` (900 ms) coperto scivola su un lato libero, dopo `LAB_GRACE` (2400 ms) esce. Chi è spento entra dopo `LAB_WAIT` (1100 ms) di posto libero (`LAB_WAIT_NEAR`, 250 ms, per i vicini del nodo acceso), e chi c'è già passa davanti a tutti nell'ordine. **Da fermo** si rimette ordine una volta: lato suo con due pixel di tolleranza, poi gli altri lati, poi fuori.
- Chi chiama (`graphDraw`): `moving` = grafo caldo o vista mossa da meno di 180 ms; `G.labMov` tiene vivo un fotogramma in più per il giro da fermi. Ogni nome ricorda `was` (acceso al giro prima), `bad` (da quanto è coperto), `ps`/`sb` (il lato di prima e quanto ha scivolato).
- Per portarlo in Fub: lì la scelta è in `apps/client/src/graph/render/painter.ts` (`placeLabel`, e il blocco «Etichette» di `redraw`): si rifà a ogni fotogramma, su una griglia da 8 px, senza memoria e senza dissolvenza. Servono la memoria per nodo (acceso, da quanto è coperto) e i due regimi.
- Scene: `g1`…`g6` in `scena-grafo2.mjs`; contano accensioni, spegnimenti e cambi di lato durante un trascinamento (`g1`, `g2`), un gesto breve (`g3`), il grafo che respira (`g4`), il passaggio su uno snodo (`g5`), 400 note di prova (`g6`).

## Versione 17: le impostazioni, senza cursori

- **Il campo a passi** (`setStep`, `stepRead`, `stepBy` in `settings.js`; `.set-step` in `settings.css`) sta al posto dei cursori in tutte le Impostazioni. I cursori (`knobHTML`, `wireKnobs` in `core.js`) restano solo nel banco del grafo. La tinta su misura è una striscia di 24 tinte (`.hue-strip`) più il campo a passi dei gradi (chiave finta `~hue`).
- **«Barre e spazio»**: sezione «Spazio» con due `sSeg`. Una scelta a segmenti può avere valori numerici (`setOptV` riporta la stringa di `data-v` al valore vero) e un piccolo segno (`glyph`, `setGlyph`).
- **Le scorciatoie** (`keys.js`): `KB_SHELL` è l'elenco dei 41 comandi della finestra che nascono con una combinazione, coi titoli e i predefiniti letti in Fub; `kbParse` è la grammatica (`Mod-Shift-f`, spazio per le sequenze, `||` per le alternative), `kbIssues` la diagnosi (doppia, coperta, presa dal sistema), `kbWhich(e)` dice a quale comando tocca un tasto premuto. Il gestore dei tasti in `menus.js` passa da `kbWhich`: un comando in più si collega lì e si segna `live` in `KB_SHELL`. Le voci sono di tipo `key` (`sKey`), chiave `keys.<id>` come nell'app; la riga è `setKeyCtl`, la scrittura `keyEdit`/`keyCommit`, il filtro `setKeysFilter`.
- Scene: `j1`…`j5` in `scena-imp2.mjs` (pagine, gesti del campo a passi, scorciatoie riscritte e provate coi tasti, «Solo modificate», fondo della scheda).

## Versione 16: la barra del pannello e le pillole

- La barra del pannello sta in una riga sua: `#panes { padding-top }` in testa a `tabs.css`, che dà anche il fondo
  (`--head-bg`, la fascia `.pane::after` dietro la carta) e allinea le schede dei cassetti. Le regole d'angolo
  (`data-corner`) non servono più e sono state tolte. Lì stanno anche le misure in verticale delle righe in alto
  (scena `vg` per rileggerle) e lo spazio fra due pannelli impilati (`.pane-divider` in colonna, 5 px).
- Le linguette della versione 15 sono diventate pillole: stesso `tabs.js`, stesse classi (`.ph-tabs`, `.ph-tab`,
  `.ph-tn`, `.ph-tx`). Si aprono dal numero (`.ph-count`, azione `pills` in `doAct`, `pillsToggle`); lo stato è
  `p.pills` per pannello, e `chrome.tabs` (`head` = al clic, `tabs` = sempre in vista) dice com'è di serie.
  `drawTabs` disegna anche il numero, che ora conta i file del pannello (`tabsOf(p)`).
- La rotella: un solo ascoltatore in fondo alla parte delle pillole di `tabs.js` (sulle pillole cambia file, con
  Ctrl fa scorrere la fila). Colori delle pillole: `--pill`, `--pill-on`.
- Scene: `v9` (clic sul numero, rotella, Ctrl e rotella, «×»), `v10` (la barra da vicino).

## Versione 15: frecce, avvisi in alto, impostazioni nel lanciatore

- `src/tabs.js` e `src/tabs.css`: le linguette (`chrome.tabs`, proposta: `head` di serie, `tabs`) e le frecce della
  cronologia (`#frame-nav` in `body.html`, `navDraw`). Le linguette non hanno uno stato loro: si ricavano da `BUF`
  con `TAB_ORD` (ordine d'apertura) e `TAB_HOME` (il pannello che ha mostrato il file per ultimo). `drawHead` chiama
  `drawTabs`, `show` chiama `tabSeen`, `closePane` chiama `tabsAdopt`. In `tabs.css` stanno anche la campanella in
  alto (`.status-notice > .n`) e il posto dei messaggi brevi (`.toasts`). Com'è oggi: vedi la versione 16, qui sopra.
- La ricerca delle impostazioni nel lanciatore: `palette.js` (ambito `,` in `PAL_SC`, `palSetRow`, `palSetPages`,
  `palPageRow`, `palToggle`); legge `SET_IX` e `setFind` di `settings.js`, non ha un elenco suo.
- Tolti: le due righe `status-band` in fondo alle colonne e l'etichetta `#follows`; al suo posto `followTip()` in
  `margin.js` (suggerimento sulla sigla delle schede del file). (Tolta anche la sigla nella v25b.) La campanella la disegna `drawNotices` in `menus.js`.
- `scena-linguette.mjs`: `v1` aspetto, `vz` e `vt` ritagli da vicino, `v2` frecce, `v3` avvisi, `v4` e `v4b`
  linguette su uno e due pannelli, `v5` impostazioni nel lanciatore, `v6` cassetti chiusi, `v7` la voce nelle Impostazioni.

## Versione 14: la pagina della cartella

La nota di una cartella con i suoi strumenti (indice dei file e altri). Tutto in tre file:

- `src/cartella.js`: i dati d'esempio (`CART_MOD`, `CART_SIZE`), l'elenco degli strumenti (`CART_KINDS`), le rese (`cartList`, `cartCards`, `cartTable`, `cartGlance`, `cartRecent`, `cartTodo`, `cartStatus`), il consiglio (`cartHint`), i gesti (`cartAdd`, `cartRemove`, `cartMove`, `cartFreeze`, `cartCreate`, `cartAdopt`) e i menu (`cartMenu`, `cartBlockMenu`, `dirMenu`).
- `src/cartella.css`: tutte le classi `cart-*`. Usa solo le variabili dell'editor: giorno e notte vengono da sé.
- `scena-cartella.mjs`: le scene `c1`–`c8` (pagina, consiglio, aspetti dell'indice, testata e sorgente, albero, gesti, Impostazioni, due pannelli).

Gli innesti altrove sono piccoli: `vault.js` (le pagine `c-mostra`, `c-risorse`; il quarto elemento di una cartella in `TREE` è l'id della sua pagina; `pageOfDir`, `isDirPage`), `tree.js` e `menus.js` (riga della cartella: nome apre la pagina, freccia apre la cartella, menu), `sheet.js` (`staticPage` chiama `cartText`, `cartTools`, `cartBody`), `settings-data.js` e `settings.js` (`files.folder-page-hint`, proposta).

Una pagina tiene i suoi strumenti in `N[id].fx`, in ordine: `{ k: 'index', look, sort, deep }`, `{ k: 'glance' }`, e così via.

Per aggiungere uno strumento: una riga in `CART_KINDS` (chiave, nome, figura, descrizione), la sua resa in `cartInner`, il conto in `cartCount`, il nome nel recinto in `CART_MD`. Menu, consiglio, sorgente e ridisegno lo prendono da lì.

Che cosa è vero di Fub e che cosa è proposta sta scritto in testa a `cartella.js` e negli appunti della pagina.
