# Quando la pagina se ne va

> **Domanda:** che cosa succede al testo degli ultimi istanti quando si chiude,
> si ricarica, si cambia vault o il sistema ferma Fub? E al testo non confermato
> quando si chiude una scheda o si preme fuori da un riquadro?
> **Fonti autorevoli:** `apps/client/src/state/close-guard.ts`,
> `apps/client/src/state/hold-surfaces.ts`,
> `apps/client/src/state/document-session-surfaces.ts`,
> `apps/client/src/state/open-fields.ts`,
> `apps/client/src/state/leave-pane.ts`, `apps/client/src/kit/held-outside.ts`,
> `apps/client/src/state/vault-session.ts`, `crates/fub-app/src/segnali.rs`.

Il testo degli ultimi istanti può non essere ancora né nel file né nella bozza.
Ogni strada che porta via la pagina ha il suo modo di non perderlo:

| Strada | Chi la guida | Che cosa succede al testo |
| --- | --- | --- |
| Chiudere la finestra principale, uscire dal menu o dal sistema | `state/close-guard.ts`; l'host rifiuta ogni chiusura che non passa da `finish_main_close` | registrato, salvato o in bozza; altrimenti la chiusura si rifiuta con l'avviso |
| SIGTERM, SIGINT, SIGHUP su Linux | `crates/fub-app/src/segnali.rs` | come sopra, anche se il segnale va a tutti i processi di Fub (lo spegnimento, Ctrl+C in un terminale). Se la pagina è già caduta o non risponde, l'host esce da sé e resta la bozza |
| Chiudere o riaprire il vault | `state/vault-session.ts` | come sopra, ma serve il file scritto: una bozza non basta |
| Cambiare vault | `state/vault-session.ts` | registrato e salvato prima; ciò che si scrive durante l'apertura si salva nel vault lasciato, e se non riesce si dice |
| Chiudere una finestra di documento | `state/document-windows.ts` | ogni battuta è già alla finestra principale; la chiusura aspetta l'ultima conferma |
| Spegnere un componente dalla pagina «Componenti» | `state/before-switch-off.ts` | registrato nel documento prima di spegnere; se non entra non si spegne niente, e lo si dice |
| Ricaricare la pagina | `beforeunload` in `close-guard.ts` e nella finestra di documento | se manca una copia, o un campo aperto tiene del testo, le bozze partono subito e la webview chiede; altrimenti passa |
| Processo ucciso o webview caduta | nessuno | resta la bozza: l'ultimo secondo può mancare, e manca ciò che una bozza non prende (il testo aperto su un disegno SVG, una formula, un campo aperto) |

## I segnali

Allo spegnimento systemd manda SIGTERM a ogni processo dell'app, e la pagina deve
restare viva finché non ha salvato. I processi di WebKit nascono dal thread
principale e ne ereditano la maschera: `segnali::prepara` vi blocca SIGTERM,
SIGINT e SIGHUP prima della prima finestra. Ignorarli non basta, perché WebKit
rimette le azioni di serie. Pagina e rete escono da sé quando cade la
connessione con l'host, anche se l'host è ucciso. A ricevere sono i thread del
runtime, nati prima del blocco, e i programmi esterni partono da lì (un comando
`async`): avviati dal thread principale, o da un thread nato da lui, non si
fermerebbero più. Prima che la finestra ci sia un segnale fa uscire subito.

Lo stesso segnale ripetuto dopo mezzo secondo ed entro dieci termina subito;
segnali diversi, o lo stesso nello stesso istante, sono una richiesta sola
(systemd può mandare SIGTERM e SIGHUP insieme). Una pagina che rifiuta ha una
ragione, e Fub resta. Una pagina che non c'è più non risponderà: l'host lo sa da
`web-process-terminated` ed esce, anche se la finestra si chiude con la X. Se
dopo 45 secondi la finestra è ancora lì, l'host fa una domanda a cui risponde
qualunque pagina viva (`eval_with_callback`): con una risposta resta, col
silenzio per altri 5 secondi esce. Una pagina che non ascoltava ancora (Fub che
si avvia, una ricarica durante l'attesa) non ha rifiutato: finché la richiesta è
aperta le si rimanda quando la sua guardia è montata, cioè al primo
`session_notice`, e i 45 secondi ripartono.

## Prima si registra, poi si ferma

La sola lettura butta ciò che una superficie tiene ancora per sé (la cella
aperta di un foglio, il testo che si scrive su un disegno).
`holdDocumentSurfaces` (`state/hold-surfaces.ts`) chiama `recordHeld` su tutte
le sessioni, aspetta anche le registrazioni asincrone, ricontrolla, e ferma le
superfici nello stesso passo sincrono del controllo: un tasto arrivato durante
l'attesa si registra al giro dopo, e uno arrivato dopo trova gli editor fermi.
Una registrazione che fallisce, che non risponde entro 15 secondi
(`HELD_WAIT_MS`; 20 in tutto con i campi, `RECORD_WAIT_MS`, perché la somma con
le finestre di documento stia sotto i 45 dell'host) o che lascia andare il testo
senza che la sessione l'abbia avuto rifiuta la chiusura: gli editor non si
fermano e l'avviso dice di quale documento e perché. Anche il prestito a
un'altra app registra prima di fermare. Un foglio che
riceve la sola lettura senza questo giro (una cancellazione che aspetta la
risposta) registra da sé la cella aperta, poi si ferma; un testo rifiutato lo
riporta nell'avviso. `commitPending` rifiuta con la ragione
se il testo non entra, e dà `"nothing"` se non c'era niente da scrivere (un
testo battuto e poi tolto) o se la sessione ha già tutto: quello non ferma
nessuno. Un foglio mostra una cella prima che l'host la accetti, e a un rifiuto
rimette il giornale di prima: la sessione vede due modifiche accettate, quindi
il rifiuto lo dice `commitPending` di `editors/core/grid-mount.ts`, da
`refusal()` del motore: conta le sole scritture non entrate, non gli altri
avvisi del foglio.

Ciò che è confermato ma non ancora accettato dall'host è un'altra cosa: una
**scrittura in viaggio** (`inFlight` della superficie). In un foglio sono la
formula, la cella di un foglio con comandi e il comando che cambia la cartella,
finché l'host non risponde, anche mentre una riapertura dopo un salvataggio li
riscrive; un valore che è già nel giornale della sessione no. Non sono testo
tenuto: `holdsText()`, la bozza e chi legge il disco non le guardano. Le
guardano soltanto chi salva o chiude, che le aspetta e riceve la ragione di un
rifiuto (anche di una riapertura fallita prima), e `beforeunload`, che chiede
conferma. Una formula confermata che il motore sta ancora provando non è partita:
è testo tenuto, con ciò che si è premuto dopo. Una formula che non si legge resta
aperta nella sua cella col suo testo, anche se si chiude senza aver dato Invio:
non è un silenzio, la chiusura si rifiuta ogni volta e l'avviso dice Esc per
lasciarla ([Grid Editor](../product/grid-editor.md)). Se intanto il foglio va da
parte e torna, la sessione lo risà appena la superficie si riattacca
(`watchPending` avvisa subito di ciò che è già tenuto).

Ciò che si è premuto mentre un salto aspetta il motore ha il limite della sua
coda (10 secondi senza un passo, `HELD_WAIT` in `editors/grid/engine-leap.ts`),
sotto quello di chi chiude; vale anche per una scrittura in viaggio. Il testo
resta in coda e si scrive quando il foglio risponde.

Un host che tace non tiene aperta la finestra per sempre. La prima chiusura si
rifiuta e dice che chiudendo di nuovo quella modifica si perde; la seconda rifà
la strada di sempre (registra, aspetta, salva), con un'attesa breve (2 secondi,
`LEAVE_WAIT_MS`): se intanto l'host ha ripreso si salva tutto. Si lascia
soltanto ciò che tace ancora ed era già in sospeso, uguale, all'inizio della
prima attesa; prima, il testo che `pendingText` sa dire va in bozza, e il file di
quel documento resta com'è, perché un salvataggio toglierebbe la bozza. Se non
sa dirlo si salva il resto. Il permesso nasce solo da un'attesa scaduta, o da una
riapertura fallita già detta: il rifiuto di un altro riquadro non lo dà, e ciò
che si è scritto durante l'attesa ha la sua. Vale per un giro solo: `Closing`
(`state/document-session-held.ts`) passa da chi registra a chi salva, e chi non
lo riceve (la bozza, `beforeunload`, il giro dopo) conta tutto, quindi se Fub
resta aperto la ricarica chiede ancora. «Le stesse modifiche» si riconosce da
ciò che fa chi scrive (`mark` di `inFlight`), non dai passi che il foglio fa da
sé per portarle avanti. Cambiando vault, un documento lasciato in bozza si dice
in bozza, non perso. Un valore che allo scadere è già nel
giornale non manca a nessuno: si salva e si esce.

Anche un documento Word ha le sue scritture in viaggio, tenute dalla sessione
del pacchetto e non dalla superficie, così valgono anche dopo che il riquadro si
è chiuso: i comandi dati e non ancora eseguiti dal motore, i byte che il motore
sta preparando, la riapertura dopo un guasto. Finché ce ne sono il documento non
si dice salvato e la ricarica chiede. Un motore che tace vale come un host che
tace: la prima chiusura lo dice, la seconda esce. Un disco lento non è un motore
che tace: registrare chiede al motore solo i byte, e chi salva aspetta l'host
come per gli altri testi. Un motore caduto con delle
modifiche che non sono tornate, anche se il documento non si è più riaperto,
ferma una chiusura sola, con la ragione
([Documenti nel client](documenti-nel-client.md#la-sessione-del-pacchetto)).

Una ragione detta con una chiave del catalogo si traduce, e una che il
catalogo non ha diventa la frase generale.

La Modifica di Excalidraw (il testo sulla tela e la Sorgente prima della sua
pausa) e il disegno SVG (il testo battuto, un tracciato aperto dal secondo clic)
usano la stessa porta degli altri editor; l'SVG non ha `pendingText`, perché il
testo è nel motore. Ha anche le sue scritture in viaggio (`InViaggio`,
`editors/spatial/motore/in-viaggio.ts`): un gesto finito o un comando chiesto al
motore, come il nome di una tavola, finché la risposta non è nel documento. Un
comando senza finestra è in viaggio dalla pressione, anche mentre la sua
famiglia si carica (`eseguiVoce`, `completo/esegui.ts`); una finestra che
aspetta la persona e una lettura (`lettura`, `nonScrive`) non ci sono mai. Una
risposta che rifiuta, o che non arriva entro i 10 secondi del motore, ferma una
chiusura sola, con la ragione. `recordHeld`, al contrario di `settled`, dice se qualcosa è
rimasto fuori.

## La superficie che se ne va mentre Fub resta aperto

Una superficie può sparire prima di aver finito: si chiude la scheda o il
riquadro, un'altra linguetta passa davanti, la scheda di una lavagna si chiude,
il file cambia nome o sparisce. Chi la porta via la stacca con `wait`
(`DetachSurface`, `state/document-session-surfaces.ts`): se tiene del testo o ha
una scrittura in viaggio riceve una promessa, e la smonta quando si compie. Fino
ad allora la sessione la conta e le manda il testo degli altri. Il conto è per
superficie, non per identità: la staccata e quella montata al suo posto hanno la
stessa. Chi non sa aspettare stacca senza `wait` (un PDF, la sessione di un
disegno col motore), e da lì non conta più.

| Che cosa succede | Che cosa fa Fub |
| --- | --- |
| Si chiude la scheda o il riquadro | la linguetta sparisce subito, il foglio finisce di scrivere e poi si smonta |
| La formula non si legge, o l'host tace | la linguetta torna con la cella aperta, e si chiede se tenerla o scartarla |
| La formula non si legge e il foglio non può tornare davanti: si chiude il suo riquadro, lo stesso documento è aperto altrove, il nome nuovo ha un'altra estensione, il componente si spegne mentre è da parte | il foglio si smonta e l'avviso ridice il testo (`forsaken`, `state/document-controller-surfaces.ts`). Un foglio non passa mai a un altro riquadro: parla col nome del suo, che uno nuovo può riprendere |
| L'host rifiuta una scrittura mentre il foglio non è davanti | l'avviso ridice il testo appena arriva il rifiuto, anche se la linguetta è ancora aperta |
| Il foglio è da parte (un'altra linguetta davanti) | non si smonta finché ha da scrivere, anche oltre il limite delle superfici da parte. Chiudendo Fub una formula rifiutata torna davanti, e l'avviso la nomina |
| Si chiude la scheda di una lavagna | la scheda è libera subito. Una formula rifiutata non ha più una cella dove tornare: l'avviso ridice il suo testo |
| Il file cambia nome | la superficie segue il nome nuovo, col suo cursore e il suo annulla; si rimonta solo se cambia l'estensione. Una modifica che arriva ancora col nome di prima trova la sua sessione, se viene da una superficie di quel documento, in vista o che sta finendo di scrivere |
| Cambia nome il file delle annotazioni di un PDF | la superficie scrive a un percorso, accanto al suo PDF, e non segue il file (`fixedName`, `state/document-session-contract.ts`): il segno dopo ne fa nascere uno nuovo, e quello rinominato non cambia |
| L'eliminazione fallisce | ciò che era in viaggio entra lo stesso |
| Il file sparisce da fuori | si aspettano fino a 2 secondi prima della bozza e dell'avviso, che dice se l'ultima modifica non c'è |

Un testo che non entra o è davanti a chi scrive (nella sua cella, o nella
striscia del foglio) o lo ridice un avviso, col testo, una volta. Lo decide un
posto solo, `Leaving` (`state/document-session-held.ts`), per i riquadri e per le
schede della lavagna: ascolta i rifiuti della superficie (`watchRefused`) da
quando se ne va a quando torna davanti, e non guarda se la sua linguetta c'è
ancora. Chi mette via il foglio spesso lo fa registrare prima, quindi il motore
passa anche i rifiuti degli ultimi secondi (`UNREAD_MS`): la striscia è sparita col
foglio, e nessuno l'ha letta. Una superficie che non sa avvisare (un disegno) dà
soltanto la ragione: la sessione la fa registrare con `commitBuffer`, che tiene il
rifiuto per `Leaving` anche quando è arrivato a chi salvava. Che cosa sarà di una superficie da parte lo dice uno stato
solo (`ParkedFate`): resta, finisce e si smonta, o finisce e non torna.

Il nome del file mostrato sta soltanto nella scheda del riquadro (`shown`), e le
rinomine lo cambiano subito, anche due di fila prima di un ridisegno. Se la
superficie non regge il nome nuovo, `remount` la fa rimontare.

Un documento nuovo non aspetta un foglio che tace: dopo mezzo secondo si apre, e
il foglio finisce da parte (`SAVE_BEHIND_MS`).

## La bozza di un documento Word

Il documento sta nel motore, in un worker, e la sessione ne prende una bozza ogni
secondo (o quattro volte il tempo di una serializzazione, se è più lungo). Se il
worker cade si riapre dall'ultima bozza, e l'avviso lo dice: ciò che si è battuto
dopo quella bozza non c'è più. La bozza vale per la revisione del file su cui è
nata, quindi un salvataggio riuscito mentre si scrive ancora la fa rifare sulla
revisione nuova (`state/document-session-package.ts`).

## Spegnere un componente

Spento un componente, l'host chiude subito ciò che gli appartiene: un tracciato
aperto nel motore vettoriale non si registra più. Chi tiene del lavoro in un
componente lo dice con `beforeSwitchOff` (`state/before-switch-off.ts`), e la
pagina «Componenti» fa registrare prima di applicare una scelta che lo spegne: il
suo interruttore, un componente da cui dipende, un profilo, il supporto rimasto
senza chi lo usa. Se qualcosa non entra non si spegne niente, con la ragione. Il
disegno usa `recordHeld`, come chi chiude. Spento da un'altra parte (la CLI, MCP,
un'altra finestra) è tardi: ciò che era aperto si perde, e un annuncio lo dice
subito.

## I campi aperti

Un campo che scrive fuori dal testo della sua superficie (il foglietto di un
PDF, la cella di una Base, la cartella nuova nell'albero, il titolo e il valore in
riga di una proprietà) si dichiara con `declareField` (`state/open-fields.ts`):
dice se tiene del testo, e lo scrive aspettando la fine. `holdDocumentSurfaces` li fa scrivere dopo le
superfici; poi toglie il fuoco al campo attivo, come un clic fuori, e
ricontrolla. Un rifiuto (un conflitto, un nome già preso, il disco pieno) ferma
la chiusura con la ragione, il testo resta nel campo e il fuoco torna; l'avviso
dice anche come uscirne, con Esc che lascia il testo di prima. Un campo che dopo
una scrittura riuscita tiene ancora lo stesso testo non si riscrive nella stessa
chiusura: si resta e si dice, perché ripetere può voler dire altro (una rinomina
sposterebbe il file due volte). Lo svuotamento di chi cambia vault è uno solo
(`leave` in `state/vault-session.ts`), e la demo passa da lì. Un campo nuovo che
tiene testo e scrive chiudendosi va dichiarato qui.

I campi dei pannelli del disegno scrivono uscendone, e li conferma il fuoco tolto
da chi chiude. Uno che tiene un valore rifiutato (un numero che non si legge,
`aria-invalid`) non ha scritto: `tools/campi-rifiutati.ts` lo dichiara, la
chiusura si ferma su di lui, ed Esc lascia il valore di prima.

Anche i segni fatti su un PDF mentre il suo `.fubann` sta nascendo
(`editors/pdf/annotation-session.ts`) sono un campo aperto: la sessione del
documento non c'è ancora, e una bozza non li tiene. Restano dichiarati anche a
scheda chiusa, finché entrano nella sessione o l'avviso dice perché no.

Una scrittura già partita non ha più un campo dove premere Esc. Se l'host non
risponde vale la regola delle superfici, in un posto solo per ogni campo
dichiarato (`commitFields`): la prima chiusura lo dice, la seconda aspetta poco ed
esce. `mark` distingue una scrittura dalla prossima, che ha il suo tempo.

Per un campo in cui si scrive decide che cosa farebbe un clic fuori. Se lo
scrive, chi chiude lo fa scrivere. Se non lo scrive, perché serve un gesto (inviare,
confermare), il campo si dichiara con `declareUnsent`, nello stesso file: la
chiusura non fa quel gesto al posto di chi scrive. Si ferma ogni volta che il
testo è ancora lì, dice se manca l'invio o la conferma e che Esc lo lascia, e
riporta il fuoco nel campo. Un campo vuoto, col testo di prima o non più nella
pagina non ferma niente. Se il riquadro si chiude ma il suo testo resta tenuto
da parte (la risposta a un commento), lo dichiara `declareKept`: ferma allo
stesso modo, e riapre il riquadro col testo nel campo. Sono così la risposta e il primo messaggio di un
commento, in una nota e in un documento Word; la nota di un disegno e la barra
che descrive un'immagine; i riquadri di data, elenco, copertina, sottopagina,
scadenza, promemoria e collegamento di una nota; il modulo del link di un
documento Word; il nome del vault, il titolo sopra
la nota e la corsia nuova di una bacheca. Per data ed elenco un valore cambiato
sotto è la ragione del rifiuto.

Una finestra di dialogo lo dice da sé, in un punto solo (`kit/typed.ts`, da
`openDialog` e `openFrame`): ferma chi chiude finché un suo campo ha un testo
diverso da quando si è aperta. Non contano gli elenchi in cui si cerca; una
finestra che cerca soltanto passa `typed: false`, e una che resta aperta dopo
aver preso il testo chiama `taken()`. Un riquadro a comparsa spesso scrive da sé,
quindi lo chiede con `typed` (il filtro e il nome di una proprietà nelle Basi, lo
stile Word, la proprietà nuova o rinominata di una nota, l'immagine, la risposta
nella scheda di un commento dei fogli).

Le Impostazioni stanno in una linguetta che si smonta anche solo passando dietro
un'altra, e WebKit, tolto dalla pagina un campo col fuoco, non manda il suo
`change`. `panels/settings-held.ts` tiene allora un registro del testo non
salvato, una voce per campo, fuori dalla pagina: un ridisegno, un cambio di
pagina, la ricerca e la linguetta che si smonta non lo toccano, e una voce
finisce solo quando il testo è salvato, chi scrive lo lascia o un avviso lo
ridice. Smontandola la linguetta scrive il testo battuto; se il valore non va o
l'host rifiuta, anche prima e sotto la riga, l'avviso riporta ciò che c'era
scritto; riaprendola il campo mostra il valore salvato, con sotto il motivo e il
testo provato. Ciò che si batte mentre una scrittura è in volo resta nel campo al suo
esito. Le scritture delle righe, una fila per chiave, stanno in
`panels/settings-writes.ts`; ognuna ha il suo biglietto (`Flight`), con cui il
registro sa di quale testo parla un esito.

Esc lascia il testo, sempre: sopra uno in viaggio torna a quello, e di nuovo al
valore salvato. Un altro gesto riuscito sulla stessa voce («Azzera», «Ripristina
gruppo», un profilo applicato) la chiude: chi scrive ha scelto. Se invece il
valore di un testo rifiutato cambia da fuori, il testo torna nel campo e la riga
dice che il valore salvato è cambiato. I tasti del Disegno completo stanno in un
valore solo: si scrivono in fila, ognuno sopra il valore appena riletto.

Chi chiude trova una dichiarazione per voce, e una per ogni riga con una scrittura
in volo senza testo: l'host che tace e la seconda chiusura seguono la regola di
sopra, uguale per tutti. Alle Impostazioni resta solo di riportare il testo dove si
può correggere: riaprono la linguetta sulla sua pagina, senza la ricerca, col testo
e il fuoco nel campo, una pagina alla volta (con più testi il fuoco va al primo).
Un rifiuto che arriva quando chi chiudeva ha già rinunciato si dice da sé, e non
sposta il fuoco.

Un campo che aspetta un gesto (`data-needs-confirm`: una cartella o un sito da
aggiungere, i frammenti CSS, il nome e il JSON di un profilo) ferma ogni volta,
come quelli di `declareUnsent`; non passa da lì perché il suo testo vale anche
quando il campo non è nella pagina. Dove Esc non arriva c'è un'uscita: un testo il
cui campo è spento o sparito si ridice nell'avviso e finisce, e uno in una riga
spenta che aspetta l'host segue la sua scrittura. Un campo nuovo delle
Impostazioni con un pulsante suo porta quell'attributo, e il pulsante passa da
`writeRow` o `confirmText`. Col vault se ne va anche il registro: un avviso ridice
i testi non scritti e le scritture ancora in fila, che non partono più, e poi
l'errore di una partita prima. Le righe del vault nuovo non ne sanno niente.

La finestra non ha la cornice del sistema: la X è nella pagina. Per i riquadri a
comparsa i pulsanti della finestra (`.window-controls`) non sono «fuori»
(`onWindowControls`, `kit/layers.ts`), o premere la X butterebbe il testo prima
che la chiusura lo chieda. Il velo di una finestra di dialogo copre i pulsanti:
premerli lì sotto vale per loro e non come un clic sul velo (`ui/titlebar.ts`).

### La scheda e il riquadro

Chi porta via la scheda che si vede fa la stessa domanda della chiusura di Fub,
stretta ai campi che stanno lì (`leaveArea`, `state/leave-pane.ts`). Un campo
dichiarato con `declareField` scrive e la scheda va; uno di `declareUnsent`, o un
rifiuto, la tiene, col fuoco nel campo e l'avviso; un host che tace la tiene una
volta sola. Una scheda che non si vede non ha campi aperti e non chiede.

A quali riquadri si chiede lo decide la disposizione, non chi preme. Un gesto può
cambiare la scheda di un riquadro che non ha il fuoco: una vista già aperta
altrove, i riquadri collegati, una scheda riaperta al suo posto, una disposizione
caricata. Per questo un cambio passa da `leaving(change)`:

1. `change` si prova su una copia (`foresee`, `state/layout.ts`), senza annunci
   né scritture;
2. si chiede soltanto ai riquadri in cui la scheda che si vede è un'altra, o che
   spariscono. Se non ce n'è nessuno il fuoco non si tocca;
3. se nessuno tiene niente `change` si fa nello stesso passo. Se si è aspettato si
   ricomincia dal punto 1, sulla disposizione di adesso.

`change` lavora solo sulla disposizione che riceve, e una scheda presa per indice
la ritrova con `at(riquadro, indice)`: la segue se intanto si è spostata o ha
cambiato nome, e rende -1 se non c'è più. Chi prima del cambio deve salvare
(`openDocument`, `applyShellLayout`) chiede con `mayLeave` e richiede subito prima
di cambiare, perché mentre salvava si può aver scritto. Una disposizione caricata
lascia andare i documenti vecchi soltanto dopo il cambio: se la seconda domanda
dice no, niente se n'è già andato. Un'altra modalità della stessa scheda non cambia la disposizione e chiede con
`leavesShown`.

Dove sta un campo lo dice lui (`at`): conta il posto e non il documento, che può
essere aperto anche altrove, e una finestra o un riquadro contano per la scheda
da cui sono nati (`belongsTo`, `kit/layers.ts`). Senza `at` un campo non è di
nessuna scheda: è così solo per le Impostazioni, che tengono il testo anche a
linguetta chiusa e lo scrivono, lo dicono o lo rimettono nel campo. La loro
linguetta si chiude, e a fermarsi è chi chiude Fub. Ogni altro campo dichiara `at`
(`state/open-fields-at.guard.test.ts`).

Un campo che perdendo il fuoco lascia il suo testo (il titolo) l'avrebbe già perso
quando la scheda chiede. Finché il riquadro tiene del testo, premere la cornice
non glielo toglie (`keepFieldOnFrame`): vale per tutto ciò che prenderebbe il
fuoco, tolti i campi in cui si scrive, il contenuto dei riquadri e ciò che sta
sopra la pagina, senza un elenco di pulsanti da tenere aggiornato. Riaprire la
nota che già si vede non la porta via, ma sposterebbe il fuoco: anche lì il campo
in cui si scrive lo tiene (`leavesFocused`). Un clic altrove, nella nota per
esempio, lascia il nome di prima come sempre.

Un **comando** che porta il fuoco in un altro riquadro non è un clic altrove:
dividere, aprire accanto, andare al riquadro vicino o alla zona dopo, una scheda
già aperta di là. Chiede prima di spostarlo (`takingFocus`, o `command` di
`leaving`), e se il campo tiene del testo non succede niente.

Chi apre sa com'è andata: `openDocument` e le altre aperture rendono `false` se un
campo ha tenuto la scheda, e chi poi farebbe altro (il cursore nella nota, un
punto da mostrare, la ricerca da chiudere) si ferma. Chi crea una nota per aprirla
chiede **prima** di crearla (`leavesFor`), o resterebbe un file che nessuno ha
voluto.

Il riquadro è quello del gesto, letto prima di aspettare: se intanto si passa a un
altro, il cambio avviene dov'era stato chiesto e il fuoco resta dove si è andati.
Un'apertura il cui riquadro non c'è più va in quello col fuoco. Le aperture dello
stesso riquadro restano in ordine; un campo che aspetta l'host non ferma quelle
degli altri.

Una scheda che la shell rimette da sé, senza che nessuno l'abbia chiesta (un
documento che non si è salvato, uno che tiene ancora del testo), non copre un
campo con del testo: sta dietro, nella striscia (`behindHeld`, `coversHeld`).

Non chiedono: il file eliminato o sparito, la chiusura del vault, che ha già
chiesto, e una scheda ritirata perché il suo componente non c'è più.

### I nomi scritti nell'albero

La cartella nuova e la rinomina in posto scrivono perdendo il fuoco, come un clic
altrove; passare a un'altra finestra non è lasciarle, e il nome a metà resta.
L'albero però si ridisegna anche da solo: il campo è lo stesso nodo prima e dopo,
col testo, la scelta, il fuoco e la ragione di un rifiuto (`keepFields`,
`panels/explorer-rename-field.ts`). Se il suo posto non c'è più, perché la
cartella o la voce sono sparite, un avviso ridice il nome scritto.

### Il clic fuori

Un clic fuori da un riquadro a comparsa o sul velo di una finestra non butta il
testo battuto e non confermato (`staysOpen`, `kit/held-outside.ts`): la superficie
resta, il fuoco torna nel campo e l'avviso dice il gesto che conferma, o Esc. Il
clic **si consuma**: lasciato passare aprirebbe un altro riquadro o cambierebbe
scheda, e il testo si perderebbe lo stesso. Un clic dentro una finestra aperta
sopra, o sul suo velo, non è «fuori»: è di quella finestra. Il nome del vault, che
non è in un riquadro, segue la stessa regola. Esc e «Annulla» lasciano il testo
subito, senza domande. Senza testo battuto il clic chiude e arriva dove doveva.
Lo stesso per la tastiera (`keepsFocus`): il fuoco portato via torna nel campo, e
Tab o Maiusc+Tab dal capo del riquadro resta e ripete l'avviso, che si annuncia.
Non è una trappola, perché Esc esce sempre: lo prova `bench:a11y`.

L'avviso, qui e quando una chiusura si ferma, si legge mentre si scrive: sta sopra
il velo e, se coprirebbe il campo o la sua finestra, scende in fondo
(`showBesideField`, `ui/notify.ts`).

Gli altri modi in cui un riquadro si chiude (`PopoverCloseReason`):

| Ragione | Col testo non confermato |
| --- | --- |
| `escape` | si chiude: è il gesto che lo lascia |
| `outside`, col clic o col fuoco portato altrove | resta, come sopra; gli avvisi, i menu e una finestra aperta sopra non contano |
| `tab` dal primo o dall'ultimo campo | resta |
| `detached` (l'ancora è sparita: un ridisegno, il documento cambiato) | resta dov'è finché tiene il testo. Lo scorrere dell'ancora sposta il riquadro e non lo chiude |
| `parent` | il riquadro da cui è nato resta aperto, perché conta anche il testo dei nati da lui |
| `lifetime` (si smonta la superficie) | si ferma prima, dalla domanda di chi chiude la scheda; ciò che non chiede lo smonta |
| `manual` | lo decide chi l'ha aperto, dopo il gesto. Nel vassoio un altro riquadro non prende il posto di uno che tiene del testo |

## La scrittura dopo la chiusura

Una sessione chiusa mentre scrive finisce da sola, col suo ultimo testo, ma solo
sul file che conosceva: la revisione da cui il testo discende o quella vista a
«Mantieni il mio testo». Se è cambiato, sparito o illeggibile, il testo va in
bozza, e la bozza di un file che c'era ha sempre una base: senza, il recupero
rifarebbe un file cancellato. Chi riapre il documento, e il recupero delle bozze,
la aspettano al più `LEAVE_WAIT_MS`. Oltre, il documento è della sessione nuova:
quella chiusa non scrive più né file né bozza, e lo dice (`save-failed` con
`left`). La regola sta in `ClosedWrites` (`state/document-session-parts.ts`).

## La ricarica chiede, non aspetta

Un campo che scrive quando perde il fuoco (l'ispettore di una lavagna, il titolo
e i livelli di un disegno, una didascalia) ricaricando non lo perde: prima di
rispondere la pagina gli toglie il fuoco, guarda se da lì è nata una scrittura, e
glielo rende (`asksBeforeLeaving`, `state/open-fields.ts`). La cella di un foglio,
che è già nella bozza, resta aperta.

Una pagina che si ricarica non aspetta le promesse, quindi una bozza partita in
quel momento può non arrivare: finché la copia manca si chiede. Le bozze partono
comunque subito, perché mentre la domanda è aperta di solito finiscono. Il testo
tenuto da una superficie che non sa dirlo (`pendingText` nullo: il testo su un
disegno SVG, una formula) non è nella bozza, e per lui si chiede sempre.

La ricarica che segue la chiusura del vault è voluta e non chiede
(`expectReload` in `state/hold-surfaces.ts`): l'host ha già lasciato quel vault,
e restare vorrebbe dire una pagina ferma senza niente dietro.

## Vedi anche

- [Bozze e salvataggio](runtime-events-and-jobs.md#bozze-e-salvataggio)
- [Frontend e IPC](frontend-and-ipc.md)
