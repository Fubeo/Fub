# Banco visivo e accessibilità

Le scene fotografate, le baseline, le soglie, il palco che tiene ferma la
pagina e il banco dell'accessibilità. I comandi sono nella tabella dei
[banchi](testing-and-quality.md#banchi); come la CI rifà le baseline sulle PR
sta in [le baseline dal runner](testing-and-quality.md#le-baseline-dal-runner).

Il banco visuale usa scene deterministiche e baseline del runner Linux. In caso
di differenza, la CI conserva immagini attuali, diff e foglio di contatto. In
CI le due luci sono due job paralleli (`bench:verify -- --light=dark|light`),
ognuno col suo artefatto `banco-visivo-<sha>-<luce>`.

I banchi che aprono il server di Vite partono sulla porta 1431, o su quella di
`FUB_BENCH_PORT`; `bench:conformita`, `bench:animazioni`, `bench:motion` e
`bench:giro` accettano anche `-- --port=<n>` per una corsa sola. Due banchi
insieme vogliono due porte: il secondo sulla stessa cade.

Le scene stanno in [`bench/scene.mjs`](../../apps/client/bench/scene.mjs) (i pezzi in `bench/scene/`).
Quali si fotografano, e in quale luce, lo dice
[`bench/scene/foto.mjs`](../../apps/client/bench/scene/foto.mjs): la schermata
di ogni area e i suoi stati maggiori nelle due luci; le altre scene, anche
quelle nuove, in una sola, sempre la stessa; una finestra stretta per area; il
telefono in nessuna, finché la sua interfaccia non si rifà. Il contrasto e la
tastiera le aprono comunque tutte, nelle due luci.

`--aree=foglio,nota` (anche `tutte` e `nessuna`) limita alle scene di quelle aree `bench:verify`,
`bench:a11y`, `bench:conformita`, `bench:animazioni` e `bench:motion` (gli ultimi tre su una PR girano solo
se ne cambia il banco, `aspetto` di `ci.yml`). Su una PR lo sceglie `cosa cambia` dai file cambiati, con le
due tabelle di [`bench/aree.mjs`](../../apps/client/bench/aree.mjs) (di quale area è una scena, quali aree
tocca un file): un file condiviso, o senza una riga, le fa guardare tutte, come `main`. Una scena nuova
vuole lì la sua riga, se il nome non la porta già (`aree.test.ts` lo controlla); i file di un'area nuova
pure, o ogni sua PR rifà tutto. `node bench/aree.mjs <elenco di file>` dice le aree.

Le scene del foglio nella cornice (`foglio-*`, in `bench/scene/foglio/`, una
per area della sua mappa) seguono quelle della griglia: `foglio-stretto` a
800×800 (la finestra minima di una scena da scrivania; gli stati `*-700`
della mappa li stringe solo `verifica.mjs`).
L'ambiente di riferimento usa Ubuntu, Node 22, Chromium della revisione
Playwright fissata dal lockfile e i font del runner, inclusi DejaVu Sans Mono.
Prima di usare un ambiente Ubuntu ricostruito, eseguire il banco sul commit
di riferimento con le baseline invariate: tutte le scene devono passare.
Questa prova separa una differenza dell'ambiente da una modifica della UI.

La soglia colore resta `0.01` e una foto passa con al massimo lo `0.1%` di pixel
diversi: un sistema che rasterizza diversamente non è un motivo per alzarli.

Una foto diversa dalla baseline, o una scena che non arriva allo scatto (un
tempo scaduto, una scena che non sta ferma), si rifà una volta sola in una
pagina nuova; mai su `--update`. Se il secondo scatto è uguale, l'esito è
«instabile ma ripresa»: il banco non cade, ma la foto ha una riga nel
riepilogo, nella pagina della corsa e nel foglio di contatto (col primo
scatto e la sua differenza), ed è elencata in `.output/instabili.json`, perché
va aperta una issue. Il primo scatto sta in `.output/instabili/`, fuori da
`attuale/` e `differenze/`, quindi `baseline.yml` non lo committa. Se anche il
secondo scatto è diverso, la foto resta «cambiata». `--only=<id>,…` fotografa
soltanto le scene chieste.

Una foto uguale ma con una differenza sotto la soglia e sopra il rumore (almeno
lo `0.005%` dei pixel, il rumore misurato è lo `0.003%`: un'icona di 14 × 14
punti cambiata sta tutta qui) non fa cadere il banco, ma si dice: una riga nel
riepilogo, una nella pagina della corsa, la foto con la sua differenza nel
foglio di contatto, e `.output/sottosoglia.json`; la CI carica l'artefatto anche
col job verde. Chi approva la PR la guarda (`foto.sh <pr> ultima`). La
differenza sta in `.output/sottosoglia/`, fuori da `differenze/`. Se il banco
cade per un'altra scena della stessa luce, il robot di `baseline.yml` rifà anche
queste foto, così nessuna baseline resta indietro; quelle entro il rumore no.

Nel foglio di contatto ogni esito ha il suo colore: verde «uguale» e
«scritta», rosso «cambiata», «senza baseline» e «instabile», giallo
«instabile ma ripresa» e «sotto la soglia». Lo stile del foglio e la classe di ogni esito stanno in
[`bench/photos-outcomes.mjs`](../../apps/client/bench/photos-outcomes.mjs), e
`photos-outcomes.test.ts` controlla che ogni classe del foglio abbia la sua
regola: un nome cambiato da una parte sola lascia il foglio senza colori.

Un confronto locale fuori da questo ambiente può superare il limite per
rasterizzazione di testo o canvas pur senza una regressione applicativa. Va
esaminato il diff; non va promosso a baseline. Un cambiamento intenzionale
richiede invece revisione del foglio, spiegazione delle scene coinvolte e
rigenerazione nell'ambiente Ubuntu validato: la fa la CI, a fine area
([le baseline dal runner](testing-and-quality.md#le-baseline-dal-runner)).

Oltre a ora, fuso, lingua, moto e finestra, il palco (`bench/stage.mjs`) tiene
fermi due casi che la pagina non dichiara da sé. `Math.random` è a seme fisso,
per avere la stessa foto a ogni corsa; ma il seme nasconde anche un difetto che
dipende dal caso (CodeMirror fino alla 6.43.7 cercava col caso la posizione
sotto un punto e dipingeva a volte tre lettere come una riga intera, #399): lo
si prova con una sonda che rimette il caso vero. E un elemento che sta per
riscriversi da sé porta `data-pending` (la riga dei suggerimenti durante la sua
pausa): `prepareScene` e `stillShot` aspettano che non ce ne sia più nessuno, e
dopo 5 s falliscono nominandolo. Un componente con un timer che cambia ciò che
si vede usa lo stesso attributo, non un'attesa a tempo del banco.

Una regola `page.route` di una scena la toglie solo `prepareScene`, prima della
scena dopo (`bench/scene.test.ts` lo controlla): `page.unroute` a pagina viva
spegne l'intercettazione di Chromium e lascia appese le richieste ferme in
quell'istante, come gli import di un modulo appena liberato (#926).

Una nota della Live scorsa in fondo non si fotografa subito dopo
`scrollTop = scrollHeight`: CodeMirror stima le altezze fuori dal suo viewport,
che dipende da quando le schede vive finiscono di montarsi, e le righe in vista
si spostavano di una frazione di pixel da un giro all'altro (#510). Le scene col
fondo di una nota con schede (`schede-vive-03-mancante`,
`mobile-schede-mancante`) passano da `scrollLiveToEnd` in
`bench/scene/gesti-scrittura.mjs`: la finestra si allunga finché la nota è
disegnata tutta e misurata, poi torna com'era e si scorre in fondo; la scena
fallisce se in fondo restano vuoti stimati (`.cm-gap`).

Il banco gira senza kernel, e la sua resa finta (`plainHtml`) non scrive
ripiegabili, formule né figure. La scena `esporta-pdf-pagine` stampa allora la
resa vera del provider per la stampa: `render_print` risponde con il campo
`print` del caso Live (`esporta-pagine` in `bench/live-fixture.ts`), che viene
da `src/__fixtures__/export-pages-print.json`, scritta da `UPDATE_MIRROR=1 cargo
test -p fub-format-markdown --test ts_bench_print`; senza la variabile lo stesso
test controlla che la fixture sia ancora la resa del provider.

Nella nota delle schede vive (`live=schede-vive&workbook=1`) la cartella del
banco scrive davvero le celle (`bench/fake-ipc-celle.ts`): una patch entra nel
giornale della sessione, le finestre la mostrano, e il salvataggio la innesta
nei byte, così la cartella riaperta tiene il valore. Non ricalcola le formule.
Le altre scene della cartella rispondono ancora coi commit registrati.

Le Statistiche (vista `status_bar`, che si legge nella nota del menu ⋯) contano la nota davanti, come il provider
vero (`bench/fake-stats.ts`): «Parole: N · Caratteri: M» dal sorgente della
nota pubblicata col contesto, la selezione o il tempo di lettura in Lettura,
«non è testo» davanti a un PDF, niente senza nota. Una nota nuova dice le sue
parole, non quelle di una nota fissa: un numero uguale su ogni nota, nelle foto,
è un difetto, non la scenografia. Il finto conta le parole come sequenze di
non-spazi, e una lavagna o una Base, che il vero conta sulla proiezione del
modello, le lascia senza conteggio.

Lo strato d'avvio ha quattro scene: `avvio-attesa` (il marchio e la riga del
vault che si apre), `avvio-lento` («Ci vuole più del solito.», a 10 s),
`avvio-guasto` (il motivo, col fuoco su Riprova) e `avvio-telefono` (l'attesa
su `mobile.html`). Il fake del banco ferma l'avvio dalla query: `avvio=attesa`
trattiene `openVault`, `avvio=guasto` fa cadere `initialVault`. Una scena che
non arriva a `data-bench="ready"` dichiara la sua condizione d'arrivo
(`ready`), e il palco ferma la scia (`.avvio-scia`) prima dello scatto.

Gli stati di Scrittoio 2 hanno sei scene: `banda-modalita` (la nota col menu
delle modalità aperto dalla testata del foglio), `nota-stretta` (la nota a 800×800, la
finestra minima del computer), `barra-formato` e `barra-formato-stretta` (la
barra di formato della nota a 1280 e a 800, con `?formatbar=1`, che dà alla
finestra principale i comandi di formato del telefono senza cambiare le altre
scene), `icone-figure` e `icone-emoji` (il selettore dell'icona aperto su una
cartella, con le figure del vault del banco e con `?icone=emoji`).

La guardia del lampo (`npm run bench:lampo`, `-- --port <n> --strictPort` per
un'altra porta) trattiene il modulo d'ingresso di `index.html` e di
`mobile.html` e guarda la pagina com'è prima di ogni modulo, in luce scura,
chiara e con una cache `fub.avvio` chiara su un sistema scuro: il fondo di
`<html>` è pieno e della luce attesa, `.avvio` copre la finestra (nove punti
cadono dentro di lui), `#app` è `inert` e nessun bottone dell'app si vede con
l'aspetto nativo. Poi rilascia il modulo e, ad avvio finito, verifica che non
restino `.avvio`, `#avvio-stile`, `data-avvio-*` né `--avvio-*` e che `#app`
sia vivo. Esce diverso da zero nominando la pagina, il caso e il controllo
caduto: senza il foglio dello strato in una pagina cade. In CI gira nel job
del banco visivo della luce scura, dopo le scene: prova da sé le due luci.

Il banco del moto (`npm run bench:motion`) misura le coreografie dello
Scrittoio nel browser: lo stato d'arrivo coincide con quello a moto ridotto,
non resta nessuna animazione viva né uno stile di moto in linea che il moto
ridotto non lascia (non conta ciò che la pagina aveva già, uguale, prima del
gesto), i fotogrammi chiave toccano soltanto
`transform` e `opacity` (e così lo stile in linea riscritto a ogni
fotogramma, anche durante un trascinamento, dove il puntatore avanza di un
passo per fotogramma e una proprietà estranea cambiata in due fotogrammi di
fila è un errore; mentre passa soltanto il tempo lo è anche una proprietà
scritta in tre fotogrammi con tre valori diversi, di fila o no), un gesto invertito a metà torna allo stato di
partenza senza salti (ogni riquadro in corsa prosegue da dov'era, lui o la
sua immagine che esce, e il referto dice com'era e com'è il riquadro che
salta; il «dopo» si legge al primo fotogramma che il gesto contrario dipinge,
dopo le sue richiamate di `requestAnimationFrame` e prima del disegno, non
appena torna il clic; non conta un salto che la coreografia dichiara venire
dal prototipo, `prototypeJumps` col motivo, come la zona del vassoio che
segue le linguette), e un'uscita (un lanciatore, un cassetto, un dialogo che si chiude)
finisce entro 140 ms. Ogni file della shell e del kit che fa partire una corsa
ha la sua coreografia, e ogni gesto del trascinamento dei
[Blocchi](../product/editor-blocks.md) la sua (`blocchi-*`: la presa di un
blocco basso e di uno alto, il passaggio oltre un blocco alto, «Accanto»,
annidare e staccare, il cartellino, lo scorrimento al bordo, il rilascio, Esc,
Mod+Maiusc+↑/↓); i loro casi ai bordi hanno un test ciascuno in
`blocks/blocks.dom.test.ts`. I confronti restano al pixel, e per questo il banco apre
Chromium con `--disable-partial-raster` (`BROWSER_ARGS` in
`bench/motion-rules.mjs`): col raster parziale lo stesso stato raggiunto per
due strade dava ogni tanto un pixel di antialiasing diverso. Per la stessa
ragione ogni pagina del banco del moto parte senza lavoro a riposo in
sospeso: dopo la scena aspetta che la coda dei riscaldamenti
(`ui/warmup.ts`, `warmups.pending()`) sia vuota, perché un carattere caricato
mentre si scatta lascia sotto il blocco in mano livelli diversi di un'unità
da quelli della stessa pagina a caricamento finito. Per tutti i banchi che
passano da `prepareScene` la coda si fa subito e prima dei gesti
(`warmups.hurry()`): senza, ogni scena aspettava a vuoto i due secondi della
partenza e le pause di 600 ms fra i passi, il 21% del banco
dell'accessibilità. E il suo server di Vite non guarda il disco né manda
aggiornamenti (`openStage({ watch: false })`, come la prova del PDF): un file
salvato durante la corsa non ricarica la pagina sotto la misura. Per tutti e due
vale anche `hmr: false`: niente aggiornamenti a caldo. Il `null` lo mette un
plugin a configurazione risolta, perché `mergeConfig` scarta un `watch: null` in
linea. Anche il budget d'interazione (`npm run bench:interaction`) apre la
pagina col movimento acceso e l'ora vera: misura in quanti millisecondi un menu,
la palette e una nota arrivano al primo fotogramma e alla fine del moto, contro
i budget del [budget prestazionale](../product/performance-budget.md#il-budget-dinterazione).
Nessuno dei due vede la webview del sistema: per quella c'è la [prova manuale
del moto](motion-smoke-test.md).

La conformità al prototipo (`npm run bench:conformita`, `-- --light=dark|light`,
`-- --only=<inizio dell'id>`, `-- --viste=<vista>,…`) confronta gli stili
calcolati dell'app con quelli del prototipo di un piano, proprietà per proprietà: la base grafica del
prototipo è obbligatoria, e se ne devia solo con un motivo scritto. Vive in
[`bench/conformita/`](../../apps/client/bench/conformita/), in due tempi.

- **L'estrazione**, a mano e fuori dalla CI, perché il prototipo sta sul ramo
  del piano e non in `main`: `node bench/conformita/estrai.mjs editor` (dopo
  `git fetch`) prende `PLAN-ui/editor.html` dal ramo che la mappa nomina, lo
  porta in ogni stato (Giorno/Notte, Piena/700, moto ridotto, i gesti della
  vista), legge `getComputedStyle` di ogni pezzo e scrive `editor.json`, un
  file generato con commit e sorgente nell'intestazione. Legge quattro coppie
  di vista e stato insieme, ognuna nel suo contesto del browser
  (`--paralleli=<n>` lo cambia), e scrive una riga per coppia finita
  (`[n/N] vista «…» [stato]: k pezzi in X s`). Ogni passo (apertura, luce e
  larghezza, `prepara`, attesa delle animazioni, ogni pezzo) ha due minuti:
  uno che non finisce ferma l'estrazione con un errore che dice vista, stato
  e passo, invece di lasciarla appesa. Un prototipo che carica file con
  `fetch` (`PROTOTIPO.servi`, il PDF) si apre da `http://fub.test/`, servito
  dalla cartella estratta (`servi.mjs`), invece che da `file:`; lo stesso
  vale per le animazioni.
- **La verifica**, in CI nel job della conformità, una luce per job:
  apre la scena del banco che la mappa nomina, alla finestra dello stato,
  legge gli stessi stili sugli elementi corrispondenti e confronta. Una vista
  che non si apre (una pagina oltre i 30 s a PC carico) è un `ROSSO` con il
  suo nome e il suo stato, e le altre si leggono lo stesso: `--viste=` rilegge
  solo quelle.

La mappa `mappa-<prototipo>.mjs`, scritta a mano, dice per ogni pezzo la vista
(come ci si arriva nel prototipo e quale scena del banco), gli stati, il
selettore del prototipo dentro `#win`, quello dell'app e le proprietà: di base
padding, margin, gap, bordi, raggi, ombre, carattere, colore, fondo e opacità,
più dimensioni e allineamenti dove sono fissi. Gli elementi si identificano per
classi e struttura, mai a occhio. Le tolleranze sono mezzo pixel per le
lunghezze, due punti per canale (0–255) e un centesimo d'alfa per i colori, le
ombre e i gradienti parte per parte, i caratteri per famiglia principale (il
taglio «Variable» è lo stesso carattere); il perché sta in `confronto.mjs`.

Le due tavolozze non coincidono, e il piano dice con quale token di Fub si
scrive ogni token del prototipo (`TRADUZIONE` nella mappa). L'estrazione legge
ogni pezzo una seconda volta con quei token sostituiti da colori sentinella, e
così sa di quale token, o di quale `color-mix` di due token, è fatto ogni
colore; la verifica risolve la stessa espressione coi token di Fub sotto
l'elemento dell'app. Un colore scritto a mano nel prototipo si confronta crudo.
Oltre alla tabella del piano, la traduzione dice che il velo di passaggio
`--hover` è `--overlay-hover` della pelle e che `--danger` è il `--danger` del
tema, generato dalla ricetta col contrasto garantito. Un'ombra del prototipo
scritta tutta in un token (`--sh-pop`) non passa dalle sentinelle: si confronta
per valore, parte per parte.

La traduzione dipende dal contesto del pezzo (`TRADUZIONI` nella mappa). Un
pezzo dell'interfaccia (menu, lanciatore, banda) usa `TRADUZIONE`. Un pezzo
dentro la pagina del documento (`contesto: "documento"`: tabella Markdown,
testata, proprietà, riga dei dati, maniglie) usa `TRADUZIONE_DOCUMENTO`, perché
la pagina ha una tavolozza sua, che si personalizza a parte: `--ink` diventa
`--doc-fg`, `--muted` e `--faint` diventano `--doc-gutter-fg`, `--line`
diventa `--doc-rule-soft`, `--hover` diventa `--doc-block-hover` e `--danger`
`--doc-danger`, e così via. Le traduzioni nominano gli stessi token
del prototipo, così le sentinelle sono le stesse; un colore che resta diverso
dopo la traduzione del suo contesto è una differenza vera.

È rosso, con pezzo, stato, i due selettori, proprietà, atteso e trovato, se una
proprietà differisce senza eccezione, se un selettore dell'app non trova un
elemento visibile, se `editor.json` non è quello della mappa, o se
un'eccezione non copre più niente. Le eccezioni (`eccezioni-<prototipo>.json`)
hanno pezzo, proprietà, motivo e il riferimento alla voce di DECISIONS o del
piano che le giustifica; un'eccezione con `instabile` (il perché, in una frase)
copre una differenza che dipende dai fotogrammi della macchina e in qualche
corsa sparisce, e non diventa mai «non più usata». `DA_COPRIRE` nella mappa elenca invece ciò che va
ancora corretto: un pezzo intero non si confronta; una proprietà di un pezzo
coperto si confronta, e diventa rossa quando coincide, perché la si tolga
(`stati` restringe la voce a una differenza che c'è solo in alcuni stati, per
esempio solo di giorno). Una voce con `escluso` (la ragione: per l'editor «fuori dal foglio della cornice»,
sulla cornice della finestra, la banda di stato e l'ispettore) vale come le
altre, ma è fuori dal lavoro che corregge queste: la riga di riepilogo conta a
parte le differenze da coprire e quelle escluse, coi pezzi interi di ognuna,
e una riga `esclusi:` dice per ogni ragione quante voci e quante differenze;
il referto le scrive in `esclusi`. Un task grafico aggiunge i suoi pezzi alla mappa, rigenera l'estrazione e passa il
controllo; il referto intero va in `bench/.output/conformita/`.

Uno stato può montare i due lati prima della vista: `prototipo.monta` e
`app.monta` in `STATI`. Gli stati `chiaro-foglio-N` e `scuro-foglio-N`
dell'editor (620, 540, 400 e 340 px) mettono il prototipo dentro un foglio come
quello della cornice, con la copia delle regole del simulatore
(`editor/cornice-embed.css`), e stringono a N px il foglio a fuoco dell'app. Il
gesto di un pezzo può essere un elenco di selettori, percorsi in ordine: serve a
un pulsante che compare solo col puntatore sopra un altro elemento.

Un pezzo con `attende: "#<PR>"` ha i valori attesi già estratti, ma la verifica
non lo legge finché quella PR non è in `main`: il suo selettore, e a volte la
sua scena, nascono lì. La riga di riepilogo conta i pezzi che attendono, per
lavoro. Per misurare la PR prima di unirla, su un ramo locale che la contiene:
`npm run bench:conformita -- --attese`. Chi la unisce toglie `attende` dai suoi
pezzi, e da quel momento ogni differenza è rossa come le altre.
Una mappa i cui pezzi attendono tutti è verde e lo dice («attendono …»), non
«nessun pezzo confrontato».

L'accessibilità verifica la pagina resa, non soltanto una tabella teorica di
colori. In CI ogni luce gira in due job, una scena ogni due (`-- --parte=k/2`); il
job `contrasto e tastiera (dark|light)` riunisce le due parti
(`bench/a11y-riunisci.mjs`) ed è verde solo se ci sono tutte e due, verdi, e
se ogni voce del debito di contrasto dichiarato (`bench/a11y-debito.mjs`) si
vede ancora in una: una voce che non si vede più è riparata e si toglie. La carta dei fogli è uno pseudo-elemento, che axe non sa leggere dietro
il testo: per la sola misura, a scena ferma, il banco la porta sui fratelli che
le stanno sopra, col suo colore, e il contrasto del testo sul foglio diventa un
esito invece di un «da verificare».
Il catalogo (cuore in `src/dev/catalogo/`, come «Tutti i componenti») ha i
campioni nei loro riquadri; le regioni che scorrono hanno nome e un Tab. Il
controllo del focus distingue i discendenti di un `details` chiuso dagli
elementi realmente visibili e raggiungibili. In ogni scena con la modalità,
Invio sul suo bottone (`.mode-btn` nella testata del foglio, sul telefono
`#status-mode` nella banda) apre il menu (che prende il fuoco) ed Esc lo chiude
riportando il fuoco sul bottone; la barra di formato e quella del PDF sono un
solo punto di Tab ciascuna. Il combobox modale (il lanciatore) mostra il fuoco
col cursore e la riga attiva, senza anello: eccezione stretta e casi in
`bench/a11y-rules.mjs`. La griglia dei fogli mostra il fuoco coi pezzi del
motore dei segni (l'anello della cella attiva, o il rettangolo quando è la cella
sola), elementi a parte sopra la cella: vale come indicatore un pezzo visibile
sul bordo della cella `aria-activedescendant`. La sua cella aperta sta nel
livello dei segni e la cella la dichiara sua con `aria-owns`, che
`aria-required-children` di axe non segue: il banco rifà la stessa visita di axe
senza i sottoalberi dichiarati da un altro elemento della griglia, e il rilievo
cade solo se così non resta niente fuori posto. Il Tab esce dal foglio con
Ctrl+End, che aspetta il motore: le risposte tenute ferme da una scena
(`window.bench.throttle`) si lasciano solo lì (`releaseAll`), dopo foto e
contrasto, e Tab si preme a cella attiva spostata. Lo scroller dell'editor di
testo (`.cm-scroller`) ha l'anello dipinto dal velo `::after` del suo
`.cm-editor`, che deve coprirlo tutto (`editorFrameRingGap`, stesso file). Un
riquadro che tiene del testo riprende il fuoco: il giro del Tab è il suo, ai capi
l'avviso si vede e si annuncia, ed Esc esce (`bench/a11y-held.mjs`).

Regole:

- controllare luce chiara e scura;
- non aggiornare baseline da un ambiente non validato sul riferimento;
- spiegare ogni cambiamento intenzionale;
- usare moto ridotto nelle scene pertinenti;
- non mascherare una regressione alzando la soglia.

## Le animazioni

Il banco delle animazioni (`npm run bench:animazioni`, `-- --light=dark|light`,
`-- --only=<inizio dell'id>`) fa lo stesso gesto nel prototipo e nell'app e
confronta il moto che ne nasce. Vive accanto alla conformità, in
[`bench/conformita/`](../../apps/client/bench/conformita/), e ne riusa la
lettura degli stili (`leggi.mjs`), il confronto a riposo (`confronto.mjs`), la
mappa e la forma delle eccezioni. Va in due tempi, come la conformità:
`node bench/conformita/animazioni.mjs --estrai editor` (dopo `git fetch`) prende
il prototipo dal ramo del piano e scrive `editor-animazioni.json`, un file
generato con commit e sorgente nell'intestazione; la verifica apre la scena del
banco e confronta. Gira in Chromium di Playwright, senza GPU.

Per ogni voce, in ogni luce, col moto pieno e col moto ridotto: il `prepara`
della voce porta al punto di partenza a tempo vero, si legge a riposo, si ferma
il tempo, si fa il gesto, si leggono le corse nate (`document.getAnimations()`:
proprietà, ritardo, durata, curva) e le pose ai punti 0, 25, 50, 75 e 100 %
della corsa del prototipo, poi si ridà il tempo e si rilegge a riposo.

Il tempo si ferma in un modo per tipo di animazione (il perché in
`campiona.mjs`):

| Animazione | Come si ferma | Perché |
| --- | --- | --- |
| Transizioni CSS, `@keyframes`, `el.animate()` | CDP `Animation.setPlaybackRate(0)`, poi `currentTime` a mano | le ferma tutte senza sapere chi le crea, anche quelle che nascono un fotogramma dopo il gesto: nascono già ferme |
| Corse del moto dell'app (`src/moto`) | l'orologio manuale del moto (`createManualDriver`) | il motore vero chiude la corsa con un timer a tempo vero, che a linea del tempo ferma la toglierebbe a metà |
| Moto scritto a mano in JS | `page.clock` di Playwright, nel `prepara` della voce | tiene i timer e `requestAnimationFrame`, non la linea del tempo delle animazioni |

`anim.pause()` da solo arriva tardi (una transizione nata dopo il gesto ha già
fatto un passo) e serve solo a spostare il tempo di ciò che è già fermo. Lo
zero di ogni lato è la nascita della prima animazione del gesto: la latenza
prima del moto non si misura qui.

I campioni contano più del modo. Si confronta il progresso di ogni canale
(geometria, opacità, colori premoltiplicati): 0 alla partenza, 1 a riposo,
oltre 1 se una molla oltrepassa. Il progresso dell'app al tempo `t` deve stare
fra il minimo e il massimo del prototipo fra `t − 16,7 ms` e `t + 16,7 ms`, più
0,02 della corsa, o la tolleranza assoluta del canale divisa per la corsa se è
più larga. Un fotogramma di scarto non si vede a 60 Hz e assorbe la latenza
del gesto; 0,02 della corsa è sotto il mezzo pixel di quasi ogni movimento
dell'editor. Così una molla e una `cubic-bezier` che si muovono uguali sono
uguali. Durata e curva diverse sono rosse solo se lo sono anche i campioni di
quel canale; altrimenti finiscono fra le note del referto. Il ritardo resta
stretto (1 ms) sempre: è lo scaglionamento, e un passo di 15 ms starebbe dentro
la finestra. Contano anche il punto di partenza (lo scarto dalla posa di
riposo, l'opacità alla nascita) e i colori a riposo prima e dopo il gesto, coi
token tradotti come nella conformità. Col moto ridotto le corse rimaste devono
essere le stesse dai due lati.

Le trappole note:

- CodeMirror rifà le righe dopo una modifica: un elemento dell'app si può
  cercare per testo, `{ css, testo }` (solo per la geometria);
- una transizione che parte un fotogramma dopo il gesto nasce già ferma; col
  motore manuale il banco fa passare un fotogramma alla volta finché nasce;
- un'animazione infinita si confronta su un periodo; quelle vive a riposo (il
  cursore) non sono del gesto;
- una copia che svanisce e si toglie da sé (`onfinish = remove`) si lascia
  andare nel `prepara`, e i selettori la escludono (`:not(.out)`);
- un elemento che parte da dove l'ha lasciato la mano (un blocco trascinato)
  ha `corsa: true`: se ne confronta il progresso, non lo scarto di partenza.

### Aggiungere una voce

L'inventario delle animazioni ha una riga per moto, con le colonne elemento,
causa, proprietà, da → a, durata, ritardo, curva, moto ridotto, righe (dove sta
nel prototipo) e app (dove sta nell'app). Una riga diventa una voce di
`ANIMAZIONI` in `bench/conformita/editor/animazioni.mjs`, la cui intestazione
ne dice la forma:

1. «causa» diventa il `gesto` dei due lati, con il `prepara` che porta al punto
   di partenza e la scena del banco (`app.scena`);
2. «elemento» e «proprietà» diventano gli `elementi`: i selettori di prototipo
   (dentro `#win`) e app, e le proprietà fra `geometria`, `opacity` e i colori;
3. «da → a», durata, ritardo, curva e moto ridotto non si scrivono: li misura
   il banco;
4. si rigenera `editor-animazioni.json` con `--estrai editor` e si passa
   `npm run bench:animazioni -- --only=<id>`.

È rosso, con elemento, stato (`chiaro-1280/pieno`), i due selettori, atteso e
trovato, se una differenza non ha un'eccezione
(`eccezioni-editor-animazioni.json`, la forma di `eccezioni-editor.json`) né
una voce in `DA_COPRIRE_ANIMAZIONI`, se un elemento non si trova, se i valori
estratti non sono quelli delle voci, o se una copertura non copre più niente.
`DA_COPRIRE_ANIMAZIONI` elenca le differenze vere da correggere, con
`{ id: "<voce>.<elemento>", proprieta: ["durata.opacity", …], perche }`: chi
corregge il moto nell'app toglie la sua voce. Il referto intero, con i
campioni dei due lati, va in `bench/.output/conformita/editor-animazioni.json`.

Una voce di `ANIMAZIONI` può avere `attende` come un pezzo: `--estrai` la
legge dal prototipo come le altre, la verifica non la misura e la conta «in
attesa» per lavoro, `--attese` la misura lo stesso. Il banco campiona le corse
di `document.getAnimations()` (CSS e Web Animations): un moto mosso da una
molla in JavaScript nel prototipo non ha campioni e non diventa una voce.

Un elemento di una voce può dire `moti: ["pieno"]` quando il prototipo lo
disegna solo con quel moto (la bolla del radiale, che col moto ridotto non
c'è): con gli altri moti non si estrae, e la verifica controlla soltanto che
l'app non lo mostri.

### Le mappe dei prototipi

Le mappe una per una (documenti, foglio, PDF, cornice, grafo, cronologia) e le prove della
tela del grafo: [`mappe-di-conformita.md`](mappe-di-conformita.md).
