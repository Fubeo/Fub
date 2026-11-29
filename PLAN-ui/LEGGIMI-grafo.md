# Note del prototipo sul grafo

Estratto di `~/.cache/fub-prealpha/simulatore-cornice/LEGGIMI.md` (copiato il 29/11/2026, il file intero ha 1101 righe):
righe 49–143 («Com'è fatto», «Dove mettere mano»), 867–912 («Versione 22: il grafo locale e la strada più corta»)
e 1045–1051 («Versione 17b: i nomi del grafo non lampeggiano»). Il testo è quello originale, senza ritocchi.
Le altre parti del LEGGIMI riguardano pezzi di altri piani.

Le prove citate qui (`sim-test.mjs`, `scena-grafo2.mjs`, `scena-v22.mjs`) sono copiate in `PLAN-ui/prove/`.

---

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


## Versione 17b: i nomi del grafo non lampeggiano

- `graphLabels(match, cen, seed, st, k, rest, dt)` in `graph.js` ha due regimi. **In moto** (`rest` falso: il grafo si assesta, un nodo è trascinato, la vista scorre o si ingrandisce) chi è acceso resta e non cambia lato; conta solo se gli coprono il cuore del nome; dopo `LAB_MOVE` (900 ms) coperto scivola su un lato libero, dopo `LAB_GRACE` (2400 ms) esce. Chi è spento entra dopo `LAB_WAIT` (1100 ms) di posto libero (`LAB_WAIT_NEAR`, 250 ms, per i vicini del nodo acceso), e chi c'è già passa davanti a tutti nell'ordine. **Da fermo** si rimette ordine una volta: lato suo con due pixel di tolleranza, poi gli altri lati, poi fuori.
- Chi chiama (`graphDraw`): `moving` = grafo caldo o vista mossa da meno di 180 ms; `G.labMov` tiene vivo un fotogramma in più per il giro da fermi. Ogni nome ricorda `was` (acceso al giro prima), `bad` (da quanto è coperto), `ps`/`sb` (il lato di prima e quanto ha scivolato).
- Per portarlo in Fub: lì la scelta è in `apps/client/src/graph/render/painter.ts` (`placeLabel`, e il blocco «Etichette» di `redraw`): si rifà a ogni fotogramma, su una griglia da 8 px, senza memoria e senza dissolvenza. Servono la memoria per nodo (acceso, da quanto è coperto) e i due regimi.
- Scene: `g1`…`g6` in `scena-grafo2.mjs`; contano accensioni, spegnimenti e cambi di lato durante un trascinamento (`g1`, `g2`), un gesto breve (`g3`), il grafo che respira (`g4`), il passaggio su uno snodo (`g5`), 400 note di prova (`g6`).

