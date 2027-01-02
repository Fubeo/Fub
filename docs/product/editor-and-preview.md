# Editor e anteprima

> **Per chi:** chi usa o modifica l'esperienza di scrittura.
> **Risultato:** capire la sessione documento, il buffer condiviso, il
> salvataggio e le responsabilità locali.

## La testata del foglio

Sul computer ogni riquadro ha una sola riga in alto (`.pane-head`): a sinistra il chip del formato (grigio se sconosciuto o quando il fuoco è su un altro riquadro), la cartella genitore (che si apre nell'esplora) e il nome, che si rinomina col doppio clic, F2 o scrivendo col fuoco sul nome (la prima lettera apre il campo e ne è l'inizio), il punto di modifica, l'eventuale chip di stato («Sola lettura») e il numerino dei file aperti; al centro lo spazio di presa; a destra Dividi, «…» e Chiudi (con lo stato di salvataggio solo in caso di errore o conflitto). Sotto i 430 px esce la cartella; sotto i 350 px esce Dividi (resta nel menu). La finestra documento separata (`document.html`) ha la stessa testata con chip, cartella e nome; non si trascina, il nome non apre il cambio di file, e a destra mostra sempre lo stato del collegamento con la finestra principale, perché non ha la riga di stato in fondo. Sul telefono resta la testata `.pane-toolbar` col percorso a briciole e la spunta di salvataggio. Sotto il titolo di una nota c'è la [riga dei dati](editor-note-facts.md): modifica, collegamenti, etichette. Al cambio di file nel riquadro a fuoco il foglio nuovo levita sopra il precedente (`stage-motion.ts`, `LEV`); col moto ridotto resta una sfumatura breve.

## Modalità

Ogni superficie dichiara le modalità che supporta. Il documento Markdown offre
**Scrittura** (con i [blocchi](editor-blocks.md) dentro), **Sorgente** e **Lettura**:
sono descritte in [Scrittura](editor-writing.md), coi livelli di presenza degli elementi
sul foglio. La superficie plain text offre soltanto **sorgente**. Un file `.svg` si apre
come testo in **Diviso** (predefinita, con l'anteprima accanto o sotto), **Sorgente** e
**Anteprima**, o come [disegno](drawing.md) con la feature `draw` dell'host. L'anteprima
si ridisegna dopo una pausa di scrittura, come immagine inerte; una versione rotta
lascia l'ultima buona, attenuata, sotto il motivo con riga e colonna. Uno script `.js`
ha **Script** e **Sorgente** ([gli script](script-files.md)). I documenti `.xlsx` usano
la famiglia Grid, con **Modifica** e **Visualizzazione** (la stessa griglia in sola
lettura; vedi la [griglia](grid-editor.md)). Il commutatore è il bottone con la figura
della modalità nella testata del foglio, [sul telefono un
tondo](../architecture/shell-behaviours.md); con una sola modalità non c'è, né i comandi
di modalità, che trovano la modalità per ruolo (Scrittura, sulla tela, riporta alle
carte). Il riquadro ricorda la modalità scelta per ogni famiglia di superfici: una nota
in Sorgente non fa aprire la tela seguente come JSON, e la tela non cambia la modalità
in cui si riapre la nota. Le scorciatoie seguono il riquadro attivo. In un campo in cui
si scrive, un accordo senza Ctrl e senza ⌘ resta del campo: Alt+← muove il cursore lì e
torna indietro fuori. Una scorciatoia scrive `Mod` per ⌘ sul Mac e Ctrl altrove, e
`Ctrl` per Control anche sul Mac: il giro delle schede in ordine d'uso è `Ctrl-Tab`,
perché ⌘-Tab è del sistema. Fuori dal Mac `Ctrl-k` e `Mod-k` sono lo stesso tasto, e le
impostazioni li segnalano come conflitto. Le impostazioni dicono anche quando un accordo
lo prende il sistema (⌘-Tab sul Mac, Alt-F4 altrove): si salva lo stesso, ma lì non
arriva. Sul Mac PgDn e PgUp si leggono `Fn↓` e `Fn↑`, come si premono. La modalità delle
note in una finestra nuova viene da `editor.default-mode`; un riquadro diviso eredita
quelle del riquadro da cui nasce. I divisori fra riquadri si trascinano, si spostano con
le frecce e tornano a parti uguali con un doppio clic; le proporzioni restano nel layout
finché la fila non cambia. **Affianca la
Lettura** apre la Lettura in un riquadro collegato che scorre con la sorgente.

Il tema di serie è quieto: neutri con un filo della tinta dell'accento, una
carta scura al buio e chiara in luce (mai il nero o il bianco puri), e un
accento smeraldo, il verde del logo, per focus e azioni primarie. La selezione del testo usa un fondo neutro; nella scocca la
voce scelta si legge dal fondo, senza tacche d'accento. Le superfici che si
aprono si posano con un moto lento e morbido; con il moto ridotto compaiono
subito. I titoli usano l'inchiostro del documento in tutte e tre le modalità —
solo i `#` restano sintassi colorata — e i link resi usano lo stesso inchiostro
dei wikilink. Il ritmo verticale è lo stesso in Scrittura e Lettura: un passo sotto
ogni blocco, due passi sopra i titoli di sezione. In Scrittura il ritmo vive sui
widget (i margini dei figli non escono dal blocco isolato). Testo, codice e
interfaccia hanno caratteri propri; corpo, interlinea e misura sono preferenze.

L'editor testuale supporta folding, selezioni multiple e rettangolari,
indentazione, liste intelligenti, matching e chiusura delle parentesi. L'incolla
da HTML passa dal sanitizzatore e diventa Markdown, anche da Google Docs, Word e VS Code: formati, elenchi coi livelli, attività,
tabelle, codice con rientri e lingua, formule col loro TeX; le immagini remote restano il loro indirizzo; testo semplice e Markdown dichiarato restano input
autorevole, e ciò che viene da una nota di Fub torna com'era, link interni compresi. Copiare
o tagliare aggiunge l'HTML della selezione, senza link interni. Un allegato incollato o trascinato si incorpora se la lettura lo sa
mostrare (immagini, audio, video, PDF), altrimenti diventa un link col suo nome;
una nota trascinata dall'albero diventa un wikilink nel punto in cui cade.
Correttore ortografico, modalità Vim, numeri di riga (visibili in Sorgente), a
capo automatico, unità di rientro e cursore che lampeggia (di serie fermo) sono
preferenze di macchina aggiornate senza rimontare la sessione; il tasto destro sul margine mostra o nasconde numeri di
riga e frecce di piegatura. Valgono per le superfici di documento: la barra
delle formule e l'editor di cella della griglia sono campi con una disposizione
fissa, senza numeri di riga, Vim o correttore. La direzione del testo è
automatica per riga e la misura leggibile riusa la preferenza di aspetto.

## Codice e diagrammi Mermaid

I blocchi di codice dichiarano il linguaggio dopo i backtick di apertura.
Sorgente e Scrittura caricano la colorazione del linguaggio quando serve, senza
caricare tutti i parser all'avvio.

In Scrittura i recinti non si vedono: c'è una testata con la lingua (un menu con
filtro; ciò che segue la lingua nel recinto resta), «A capo» (della vista, non del
file) e «Copia». ↑ e ↓ escono dal blocco, Backspace lo toglie se è vuoto; con
`elemento` i recinti tornano col cursore nel blocco, con `riga` restano.

Un blocco con linguaggio `mermaid` mostra un diagramma in Scrittura e Lettura,
anche dentro una nota trasclusa. In Scrittura, portare il cursore nel blocco o usare
**Apri sorgente** rende nuovamente modificabile il testo, e il disegno resta
sotto: si rifà dopo 300 ms di quiete e, se il sorgente ha un errore, resta
l'ultimo buono con un avviso. Selezioni e multi-cursori mantengono visibili i
blocchi che toccano; un blocco ancora privo della chiusura resta sorgente.

La resa usa Mermaid incluso nell'app, senza un servizio esterno, e conserva la
sorgente in una sezione espandibile. Un errore di sintassi o di caricamento
mostra il motivo e apre la sorgente: non modifica il documento e non impedisce
di rendere i diagrammi successivi.

Ogni diagramma ha uno stile, con una variante chiara e una scura scelte dalla
luce del tema: **Armonia** (predefinito, derivato dai token del tema),
**Acquerello** (pastelli su carta calda), **Aurora** (colori vivi e profondi),
**Blueprint** (tavola tecnica su griglia) e **Inchiostro** (tratto sottile su
avorio, una nota rossa). Lo stile generale è l'impostazione di macchina
`appearance.diagram-style`. Sul disegno niente pulsanti: i gesti stanno nel
menu del tasto destro e nel gruppo «Diagramma» della barra ([I diagrammi](editor-diagrams.md)). Il commento
Mermaid `%% stile: <stile>` in cima al recinto (dopo l'eventuale frontmatter)
vale soltanto per quel diagramma, e GitHub lo ignora; a mano vale anche
`style:` con `harmony`, `watercolor` o `ink`. I font dello stile sono
incorporati nell'SVG, perché un'immagine non vede i webfont della pagina. Una
resa con lo stesso sorgente, stile e luce si riusa senza ridisegnare.

Dentro un recinto `mermaid` ancora vuoto (righe vuote e commenti `%%` non
contano) il completamento propone i modelli di diagramma: flusso, sequenza,
classi, stati, entità e relazioni, Gantt, torta, mappa mentale, linea del
tempo, grafo git, percorso utente, quadranti, grafico XY e Sankey. Si apre
scrivendo il tipo o il nome, in italiano o in inglese, oppure con `Ctrl-Space`
su una riga vuota. Il modello entra nella lingua dell'interfaccia, col rientro
della riga e la chiusura se manca; un Gantt parte dalla data corrente.

La configurazione usa la modalità di sicurezza `strict`, protegge i limiti di
Mermaid e non consente alla nota di sostituire la policy o il CSS della shell.
La vista finale è un SVG inerte, senza callback né navigazione propria, sotto
la CSP della webview. Il rendering accetta fino a 50.000 caratteri per
diagramma e 500 archi. Il cambio di superficie rilascia osservatori e URL delle
immagini; una risposta vecchia non rimonta il diagramma.

I link espliciti del diagramma diventano controlli adiacenti, soltanto per
`http`, `https`, `mailto` o frammenti locali; un nodo con la classe
`internal-link` aggiunge un wikilink alla nota col suo testo.

## Formule

Le formule inline usano `$…$`; quelle a blocco `$$…$$`, sole nel paragrafo.
Lettura, Scrittura e stampa seguono la regola di `math_dollars` del
provider: una formula va a capo nel paragrafo, un `$` prima di una cifra non
chiude, `$$…$$` fra il testo resta in riga e il codice in riga vince. Codice,
dollari escapati e delimitatori incompleti non sono formule; dentro una formula
non c'è altra sintassi, né tag né wikilink. KaTeX e il suo CSS si caricano solo
se una superficie ha una formula. Una formula oltre 20.000 caratteri o i limiti
di espansione e dimensione mostra un errore leggibile e conserva il testo.

## Sintassi estesa e viste strutturali

La resa condivisa supporta task, highlight, callout annidati e ripiegabili, wikilink con alias,
heading e block id, tabelle, note a piè di pagina etichettate e inline. Nelle immagini Markdown il
suffisso dell'alt `|larghezza` o `|larghezzaxaltezza` è una dimensione, non testo alternativo. I
[commenti `%%…%%`](../reference/note-conventions.md#i-commenti-), con tutto ciò che hanno dentro, restano nel file, non nella resa; in Scrittura si vedono, attenuati, col cursore dentro o al bordo (con `mai` e `riga`, sulla sua riga). Dei
[commenti con la discussione](../reference/note-conventions.md) la resa mostra il passo, non i messaggi.
Gli evidenziati non attraversano link, wikilink, tag, codice, enfasi, formule o note in riga; una nota attraversata si perde.

`editor.live-reveal` dice quanto si vede dei segni. Con `elemento`, il predefinito,
tornano a vista quelli dell'elemento del cursore, attenuati, e con `riga` quelli di
tutta la riga ([I segni al cursore](editor-writing.md#i-segni-al-cursore)). Con `mai` `**`,
`^…^`, `~…~`, `#` e `>` non si vedono col cursore dentro: la barra dice gli stili
premuti, il cursore si ferma due volte al bordo, Backspace cancella oltre i segni o il
prefisso. Un link ha una pastiglia col dominio: Mod-k o un clic aprono il riquadro del link;
col cursore dentro `](…)`, mentre si scrive l'indirizzo a mano, resta sorgente. I gesti di formato, come in Word, a metà di una parola la formattano tutta (un wikilink, un tag, un codice o una formula attorno, mai dentro), al bordo
aprono una coppia nascosta che sparisce se il cursore esce o con Esc prima di scrivere,
in un elemento lo tolgono e alla fine ne escono. Formato e colore prendono intero un collegamento, un indirizzo, un tag, un rimando, una formula in riga o del codice toccati a metà (del testo di un link solo quello scelto), e lasciano
com'è un'immagine, un embed o una formula grande soli nella riga, le proprietà e i blocchi di codice. Segni che non reggono (`^a b^`) passano al tag gemello (`<sup>`);
un taglio a metà elemento ne tiene i segni, e lo spazio chiude apice e pedice (Backspace lo annulla). Queste correzioni valgono solo con `mai`: a vista, i segni li
cambia chi scrive. `~x~` è pedice (ADR 0228); un rimando `[^nota]` definito è un apice e la
definizione ha un ↩. La guida (`editor.live-guide`) dà lo stile al testo dopo un segno
aperto a mano e mostra in grigio la chiusura: Tab la scrive, e così → subito dopo aver
scritto; Esc la spegne; un segno lasciato aperto è ondulato. Senza i blocchi il titolo del cursore ha «H2» nel margine, che apre i livelli
(coi blocchi quel margine è della maniglia, [Scrittura](editor-writing.md)); la riga
vuota un segnaposto. Le righe vuote dopo un blocco reso (tabella, richiamo, embed) sono
alte zero, e lo stacco è del blocco; col cursore su una di loro la riga si vede e prende
lo stacco, così il testo sotto non si sposta. Invio su un recinto senza chiusura la scrive; `[] ` diventa `- [ ] `.
Chi scrive il Markdown a mano ottiene quello che ha scritto: `**grassetto**` battuto
segno per segno resta grassetto; la `]` battuta subito dopo una casella è quella già
messa (niente `- [ ]]`); sulla voce che Invio ha appena aperto, `- `, `* ` o `1. `
cambiano il segno della voce invece di annidarne una a vista; un blocco `$$…$$`
scritto su una riga resta testo, chiusura compresa, finché il cursore non ne esce, e
poi si disegna; così una tabella battuta con le pipe, che poi è una griglia. Fine dopo un link in fondo alla riga va dopo il link. Invio sul menu dei linguaggi di ` ```mermaid ` va nel corpo e scrive la
chiusura che manca, anche a metà nota, e la ` ``` ` scritta sopra la chiusura già messa è quella; `[!tip]` è sorgente finché si scrive.

In un elenco Invio continua la voce (puntata, numerata o compito, rinumerando
quelle dopo). Invio su una voce vuota esce dall'elenco con un paragrafo vero:
toglie il segno e lascia una riga vuota sopra, così il testo scritto dopo non
resta la riga pigra dell'ultima voce (`- tre` poi `quattro` dà `- tre`, una
riga vuota, `quattro`). Lo stesso fa Invio sulla riga vuota in fondo a una
citazione o a un riquadro; in una citazione annidata, o in un elenco dentro una
citazione, si sale di un livello e si resta nella citazione di fuori. Una voce
annidata vuota sale di un livello e diventa la sorella della voce che la
conteneva, col suo segno. Sopra una riga già vuota la riga in più non si
aggiunge.

Immagini e media del vault si risolvono con la regola dei link del kernel:
un'immagine Markdown con path relativo parte dalla nota, un embed `![[nome]]`
si cerca per nome. I byte arrivano dal protocollo `fub-asset`
(`fub-asset://localhost/…`, su Windows `http://fub-asset.localhost/…`) tramite
un lease chiuso quando la resa si smonta; un riferimento che non si risolve
resta marcato come non risolto. In `![[file|120]]` e `![[file|200x100]]` il
suffisso è una dimensione. Audio e video diventano un player, un PDF un link
al visualizzatore, con la figura della prima pagina se ce n'è già l'anteprima; un media incorporato non ha la cornice delle trasclusioni.

Un clic su un'immagine del vault in Lettura apre la lightbox, una finestra
modale su fondo scuro: rotella, pizzico, `+` e `−` ingrandiscono, `0` adatta,
`1` mostra le dimensioni reali, trascinamento e frecce spostano, `R` ruota di
90°, `Esc` chiude. In Scrittura un'immagine resta resa: un clic la seleziona, con
contorno e maniglia, e la maniglia scrive `|larghezza` al rilascio, un passo di
annulla. Con `mai` Invio o il doppio clic aprono «Immagine» (testo alternativo,
file, larghezza), con `elemento` la sorgente, con l'immagine accanto; `Mod`-clic apre la lightbox. Sola
nel paragrafo è una figura con la didascalia dal testo alternativo, anche in
Lettura e nell'export. `data:` resta sorgente; una remota è un
[segnaposto](../reference/permissions-and-security.md#immagini-remote).

Un callout è una scheda con l'icona del tipo (💡, 📝, ⚠️, ❓, ✅, ⛔, 💬) e il titolo sopra il testo. In Scrittura
uno fatto di sole righe di testo (paragrafi, elenchi, titoli, codice) è testo anche a riposo, come una citazione: col cursore dentro resta lo stesso riquadro, con la stessa cornice e il testo allo stesso posto, e `[!tip]` si vede solo col cursore sulla riga del titolo. Uno ripiegabile, le colonne, e chi ha dentro una tabella, un'immagine, un incorporato, una formula, un diagramma o un altro callout, a riposo sono resi, e col cursore dentro tornano righe nella stessa cornice (la tabella e il callout di dentro mostrano allora la loro sorgente). Col cursore dentro l'icona diventa un pulsante che apre i cinque tipi Consiglio, Nota, Attenzione, Domanda e Fatto (un altro tipo di Obsidian che il riquadro ha già resta in cima; gli altri si scrivono a mano), la freccia scambia `+` e `-`. Le voci d'elenco (e le righe che
ne continuano il paragrafo) vanno a capo sotto il testo; cancellare o spostare righe rinumera le seguenti. L'HTML ammesso
(`<kbd>`, `<u>`, i [colori](editor-note-extras.md#i-colori)) si vede senza tag. I
recinti con info string dichiarata (Mermaid, formule) tornano sorgente col
cursore dentro, con la resa sotto. Con `mai` una formula si modifica
toccandola, senza vedere il LaTeX ([le formule](editor-math.md)); con
«Mostra il LaTeX delle formule», o con Vim, un clic o le frecce aprono il
riquadro col TeX e l'anteprima. Con `elemento`, di serie, torna la sorgente, con
la resa accanto e «Modifica» per il campo visuale. L'ID di blocco finale è nascosto.

La vista Struttura può spostare una sezione fra fratelli adiacenti con una
singola modifica protetta dalla revisione osservata; se intanto la nota è cambiata, o la sezione sta in una citazione o in un elenco, non sposta niente e dice perché. Le righe vuote fra le due sezioni e in fondo restano dov'erano; un titolo sottolineato (`===`) ne ha sempre una sopra, e un blocco di codice lasciato aperto si chiude, così i titoli restano titoli. La vista Note a piè di
pagina raggruppa riferimenti, definizioni, note nel testo e orfani; ogni voce
mantiene lo span UTF-8 usato per rivelare la sorgente.

## Flusso

```mermaid
flowchart LR
    FILE["file e revisione"] --> SESSION["DocumentSession"]
    SESSION --> BUFFER["buffer autorevole"]
    SESSION --> SAVE["debounce e scrittura"]
    SESSION --> SURFACE_A["superficie nel riquadro A"]
    SESSION --> SURFACE_B["superficie nel riquadro B"]
    SURFACE_A -->|modifica tipizzata| SESSION
    SURFACE_B -->|modifica tipizzata| SESSION
    SESSION -->|sincronizzazione| SURFACE_A
    SESSION -->|sincronizzazione| SURFACE_B
    SAVE --> FILE
```

## Documento e superficie

Un documento aperto in più riquadri condivide, tramite un'unica
`DocumentSession`, testo, revisione di base, stato dirty, coda di salvataggio,
bozza e ultimo esito di scrittura. La sessione coordina questo buffer autorevole
e il suo lifecycle. Ogni superficie conserva invece cursore e selezioni, scroll,
modalità, focus e la propria history nativa di undo e redo.

Questa distinzione impedisce di creare due copie concorrenti dello stesso
buffer e, allo stesso tempo, evita che il cursore di un riquadro muova quello
dell'altro. Il pannello collega e scollega le superfici visibili, ma non
coordina il buffer, il salvataggio o il fan-out delle modifiche.

Una nota che va a capo tutta CRLF (scritta su Windows, per esempio) resta
tutta CRLF: ogni a capo che l'editor scrive (Invio, barra, «/», proprietà,
tabelle, completamento, incolla, trascinamento, Vim) prende quello della nota.
Una nota già mista si normalizza a LF quando la si modifica; fino ad allora le
posizioni date ai comandi si contano sul testo del file (`sourceText`). Chi
compone un inserimento lo fa con `"\n"`, e un filtro sulle transazioni porta
ogni a capo nudo al separatore della nota (`editors/text/line-breaks.ts`);
Vim legge le righe unite da `"\n"` (`editors/text/vim-lines.ts`).

## Undo, redo e selezione

L'editor offre due piani distinti:

1. undo e redo del contenuto, legati alla superficie;
2. undo di un comando applicato dal core, descritto nel suo esito.

Nel piano del contenuto `Mod-z` annulla e `Mod-y` rifà, come `Mod-Shift-z` su
macOS e `Ctrl-Shift-z` su Linux. `Mod-u` annulla l'ultima selezione e `Alt-u`
la rifà, tranne nelle note Markdown, dove `Mod-u` sottolinea come in Word; su macOS il redo della selezione è `Mod-Shift-u`. `Mod` indica il
modificatore della piattaforma.

Gli undo e redo del contenuto sono disponibili anche negli eventi di modifica del
browser `historyUndo` e `historyRedo`. Le battute adiacenti (entro mezzo secondo) vengono raggruppate
secondo le regole native dell'editor; composizione, incolla, cancellazione,
sostituzione e modifiche multi-cursore conservano i propri confini osservabili. La
history della selezione è distinta da quella del contenuto, che tiene almeno 10 000 passi (`TEXT_HISTORY_DEPTH`, come i documenti Word): annullando tutto il testo torna com'era all'apertura.

Una modifica ricevuta da un altro riquadro aggiorna il testo ma non diventa una
battuta nella history della superficie destinataria. Se il cambio esterno è
disgiunto, i rami locali restano disponibili e seguono il nuovo testo. Se
invece tocca in modo ambiguo il contenuto che una superficie potrebbe ancora
annullare, l'editor mantiene il testo esterno e scarta in sicurezza i rami undo
e redo di quella superficie. Questa perdita conservativa impedisce a un undo
stale di riportare contenuto già sovrascritto.

I filtri dei profili regolano l'input locale, non il testo ricevuto dalla
sessione. La sincronizzazione li esclude e verifica testo e origine della
transazione prima di applicarla: un profilo non può riscrivere il buffer
autorevole o trasformare un cambio remoto in un undo locale.

## Salvataggio e conflitti

La `DocumentSession` accoda le scritture per documento. Il core applica la
revisione di base. Un contenuto esterno più recente produce un conflitto
esplicito. Un conflitto non si ritenta da solo: autosave e flush aspettano la
scelta dell'utente, e «Usa disco» scarta il buffer e la bozza solo dopo aver
letto il file. Prima ancora, se la Cronologia è montata, il buffer va nella
cronologia del documento (`version.keep`, con la nota datata del conflitto):
una conservazione fallita non scarta niente, e un tasto premuto mentre si
conserva rende la lettura superata, col conflitto ancora aperto
([versioni](vault-recupero-e-versioni.md#versioning)). Una bozza recuperata senza revisione di base, su un file che
esiste, rientra direttamente in conflitto invece di sovrascriverlo. Una
bozza che ha lo stesso testo del file, come quella lasciata da una chiusura
veloce a salvataggio già arrivato, non è un conflitto: si toglie da sola alla
riapertura. Una bozza diversa dal file resta finché la persona non sceglie.

Un testo che nessun formato serve, come un SVG, non passa da `write_document`,
che il kernel rifiuterebbe: la sessione lo scrive a byte con `resource_write`
sulla stessa revisione di base, e le sue modifiche arrivano come
`entry_changed`, con le stesse regole di eco e di conflitto.

Il rilascio dell'ultima tab esegue il flush della scrittura e, se necessario,
della bozza prima di chiudere la sessione; il lifecycle del riquadro e
dell'editor resta separato da quello del documento. Durante la conferma di una
cancellazione gli editor del documento restano aperti ma in sola lettura finché
la decisione non risolve.

## Preview e contenuto non fidato

La preview usa le forme prodotte dal provider e le policy della webview. I
blocchi HTML attraversano l'allowlist del sanitizzatore prima di diventare nodi
DOM; classi e attributi `data-*` scritti nella nota non possono imitare i
contratti privati della shell. Script, iframe, handler e URL di risorsa remoti
restano inattivi; un `<img src>` si risolve come un'immagine Markdown (dei
`data-*` restano solo i due canali dell'immagine scritti dal sanitizzatore). Un
blocco senza elementi consentiti resta sorgente, e il suo Markdown non si rilegge. Un link `https` apre il browser, o il [visore web](../reference/permissions-and-security.md#visore-web).

La UI dichiarativa di un plugin WASM passa da `UiNode::validate_untrusted()`
prima di raggiungere la shell; `Html` e `WebView` sono rifiutati per
`Trust::Community`, e il percorso consegnato passa da `ViewProvider`.

## Superfici condivise

`DocumentSurfaceRegistry` sceglie la superficie con precedenza esplicita:
override dell'utente, formato, specie della sorgente, fallback testuale, viewer
per byte ed errore. Le collisioni nominano entrambi gli owner; la rimozione di
un owner distrugge le istanze che possiede.

Registratore, slide e stampa compaiono nel menu del riquadro soltanto quando la
superficie montata li sa fare: la stampa c'è anche per il canvas, non per lo
sheet, che non ha un provider di stampa. La stampa di una nota salva prima il
buffer, perché la resa di stampa si legge dal disco, poi aspetta diagrammi,
formule e immagini del vault, al massimo per `PRINT_WAIT_MS`. La carta è chiara
anche col tema scuro, i diagrammi usano la variante chiara del loro stile, e
didascalie, sorgenti e bottoni di copia non si stampano. Le formule si stampano
composte come in Lettura. Trascinare una nota o un allegato scrive un rimando
nella sintassi del formato. Un punto chiesto da outline, backlink, ricerca o
segnalibri si apre nel riquadro che mostra quel documento; sul canvas è la carta
che lo contiene. Se la vista corrente non ci arriva, un avviso lo dice.

`TextEngine` è il motore testuale condiviso. Markdown e plain text sono percorsi
utente distinti montati dal registro sullo stesso motore; `FormulaProfile`
alimenta la formula bar e l'unico editor in-cell riusabile della griglia.

La `DocumentSession` coordina buffer, salvataggio, bozza, conflitti e lifecycle;
il pannello collega le superfici e aggiorna la resa. Nessun profilo invia una
chiamata IPC o WASM per ogni battuta.

Popup e keymap locale precedono i comandi della superficie. La shell ordina poi
i layer superficie, profilo, documento, riquadro e globale. I comandi
indisponibili sulla superficie attiva non entrano nella palette né nel router;
i renderer non installano listener globali propri.
Note giornaliere, template, note uniche e casuali, inserimento data/ora,
slash, compositore e statistiche sono comandi e provider ufficiali sullo
stesso buffer e registro: giornaliere con cartella, `daily.format`, formato data e template
configurabili e orologio deterministico; template con variabili chiuse e merge
delle proprietà; slash e palette condividono registro, contesto valido e flush
senza toccare il buffer. Il menu `/` offre i comandi che lo dichiarano nella
propria spec (`surfaces`: `slash` sempre, `slash_selection` solo con del testo
selezionato, che riempie il primo parametro di testo obbligatorio): la shell
non ne tiene un elenco, e un plugin vi entra con la stessa dichiarazione;
estrazione e merge pianificano riferimenti e dati prima di eliminare la
sorgente, e la selezione va in coda a un template che non la colloca; le
statistiche contano anche lingue senza spazi con aggiornamenti incrementali.
Contano il sorgente di una nota in prosa, e di un formato strutturato (canvas,
base) il testo del modello; la view `stats.document` li dà a `fub-cli wordcount`.
Un file che nessun formato rivendica si conta sul sorgente se è testo UTF-8;
se non lo è (un PDF, un'immagine) il pannello dice che non ci sono parole da
contare, senza errore: un MIME binario noto dall'estensione basta a deciderlo
senza aprire il file, altrimenti decide la decodifica dei byte. Allo stesso
modo il pannello proprietà, su un file senza formato, dice che non ha
proprietà da mostrare, e `fub-cli wordcount` rifiuta il file come argomento.

## Barra di formattazione

Sopra il testo di una nota Markdown in Scrittura o in Sorgente c'è la barra
di formato. La forma compatta, di serie, il gruppo del blocco del cursore e
«+ Inserisci» sono in [La barra di formato](editor-toolbar.md); la forma
completa (`editor.toolbar` a `completa`) ha tutte le funzioni testuali: annulla e ripeti, lo stile del paragrafo
(testo normale, titoli da 1 a 6), grassetto, corsivo, sottolineato, barrato,
apice, pedice, evidenziato, codice e formula in riga, commento `%%`, cancella
formattazione, link, link a una nota, immagine, nota a piè di pagina, elenchi
puntati, numerati e di attività, rientro, citazione, riquadro `> [!note]`,
blocchi di codice e di formula, separatore e tabella, con un menu per righe,
colonne e ordinamento. Dove si scrive col dito, col cursore in una tabella la
barra apre in testa Tab, Invio e «+ riga» ([Tabelle](editor-tables.md)). In
Lettura la barra non c'è.

Un pulsante agisce sulla selezione, o sulla parola sotto il cursore, come la
scorciatoia corrispondente, e la modifica entra nella cronologia locale del
riquadro. La barra dice lo stato: il grassetto è premuto col cursore in un
grassetto, lo stile dice «Titolo 2» su un titolo di secondo livello, la tabella
è spenta fuori da una tabella e il formato in riga dentro il codice; in sola
lettura tutto è spento. Il tasto destro toglie una nota e i suoi richiami.

La barra sta in un vassoio un tono sotto la carta coi gruppi
come foglietti (al telefono una fila piatta); ciò che non entra va in «…». Un
solo arresto di tabulazione: dall'editor, dove Tab rientra, Escape e poi
Maiusc+Tab risalgono. Le frecce girano ai capi, Home ed End vanno al primo e
all'ultimo pulsante acceso, Escape torna al testo; il suggerimento dice il tasto.

La barra è il componente ufficiale `fub.formatting` («Barra di formattazione»): si spegne e
si riaccende dal pannello dei componenti, e ogni suo pulsante è anche un
comando della palette, a cui si può assegnare una scorciatoia. Invocato dalla
palette, il comando agisce nel riquadro col fuoco; se lì non c'è una nota
Markdown in scrittura, un avviso lo dice.

Il tasto destro, la mini-barra e il menu «/» nel testo sono descritti in
[Tasto destro, mini-barra e «/»](editor-menus.md).

## Tabelle nelle note

In Scrittura ogni tabella è una griglia da foglio di calcolo, coi gesti della
Tabella condivisi con i documenti e i fogli: sono descritti in
[Tabelle](editor-tables.md).

## La griglia

La griglia dei fogli di calcolo (tastiera, valori del file, protocollo a byte
e preferenze dei segni) è descritta in [La griglia dei fogli di
calcolo](grid-editor.md).

## La riga di stato del riquadro

Sul computer la banda in fondo alla finestra è sostituita da `footer.pane-status` (`pane-status.ts`) sotto la carta, che segue il riquadro a fuoco. Come nel simulatore **di solito non si vede**: c'è solo con i suggerimenti dei tasti accesi (`.status-hints`, spenti di serie, `editor.hints`), in concentrazione (con «Esci dalla concentrazione»), mentre si scelgono delle celle (la loro somma, a destra) o finché un salvataggio è fallito (solo `.status-save`, perché un errore di scrittura non passi inosservato: è la sola aggiunta al simulatore). Con i suggerimenti spenti una frase del momento senza tasti (quella del grafo mentre si trascina, `data-moment`) compare da sola, sospesa sopra la carta (`data-fit="float"`, come `statusFit()` del simulatore). Il puntino accanto al nome nella testata dice anche com'è andato il salvataggio: ambra per un conflitto, rosso per un fallimento (`data-conflict`, `data-fail`). Le viste `status_bar` del nucleo e dei plugin (`#views-status`) non accendono la riga: il loro testo si legge nella nota del menu ⋯. Percorso, parole e voci della superficie non stanno più qui: il nome e la cartella sono nella testata del foglio, e com'è il documento lo dice la nota grigia in cima al menu ⋯ del riquadro (`panels/pane-stats.ts`, la `note` del simulatore): le voci della superficie («1.234 parole», la pagina di un PDF, il conto del grafo), il contenuto delle viste `status_bar` (senza il titolo del pannello, senza «non è testo», e senza le parole del nucleo quando la superficie conta da sé) e il salvataggio. Di un file che il riquadro non ha potuto leggere (un disegno, una lavagna, una Base, delle annotazioni, un documento Word o un foglio rotti: `SurfaceStatus.unreadable`, o la superficie d'errore) nessuno dice «Salvato»: né la nota, né `#save-state`, né `.status-save`; ciò che resta da scrivere, un fallimento e un conflitto si dicono sempre (`shownSaveState`, `state/saving.ts`), e dalla Sorgente, dove il testo si legge, torna anche «Salvato». Nella nota, i bottoni e i link di quelle viste diventano voci del menu, che premono quelli veri. Se ⋯ si preme su un riquadro che prende il fuoco solo in quel momento, le viste, che parlano ancora dell'altro documento, si tacciono; sul telefono, dove `#status-band` dice già tutto, la nota non c'è; le voci che si potevano premere (lo zoom di una lavagna, il conteggio che apre i dettagli) sono gesti dello stesso menu. Il commutatore delle modalità sta nella testata del foglio (`.mode-btn`). Lo stato normale del documento, «Si scrive», non ha un chip nella testata: come nel simulatore è la prima voce del menu ⋯, che ne apre la spiegazione; gli altri stati (sola lettura, un'altra versione) restano nel chip, dove si vedono. A riga stretta (`@container stato`) spariscono prima i suggerimenti; con `chrome.status.visible` spento la riga sparisce. Sul telefono resta `#status-band`. Con `Ctrl+Tab` (tocco breve sotto 170 ms) si torna subito al file precedente; tenendo giù `Ctrl` o cliccando `.ph-doc` si apre la tavola dei file aperti (`tab-switcher.ts`, ordine `open-order.ts`) con mappa dei riquadri `.ph-map` e anteprima estensibile per specie (`registerSwitcherPreview`, annullata con `AbortSignal`).

## Dove si trova

- `apps/client/src/editors/core/`
- `apps/client/src/editors/text/profiles/markdown/`
- `apps/client/src/editors/text/profiles/svg.ts`, `script.ts` e `apps/client/src/editors/media/`
- `apps/client/src/ui/mermaid.ts`, `mermaid-styles.ts`, `lightbox.ts` e `theme/diagram-style.ts`
- `apps/client/src/panels/document.ts`
- `apps/client/src/panels/format-bar.ts` e `apps/client/src/kit/toolbar-keys.ts`
- `apps/client/src/state/`
- `crates/fub-features/src/formatting.rs`
- `crates/fub-abi/src/edit.rs`
- `crates/fub-abi/src/session.rs`
- `crates/fub-kernel/src/drafts.rs`
- `apps/client/src/editors/grid/`
- `crates/fub-format-xlsx/src/grid.rs`
