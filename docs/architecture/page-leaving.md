# Quando la pagina se ne va

> **Domanda:** che cosa succede al testo degli ultimi istanti quando si chiude,
> si ricarica, si cambia vault o il sistema ferma Fub?
> **Fonti autorevoli:** `apps/client/src/state/close-guard.ts`,
> `apps/client/src/state/hold-surfaces.ts`,
> `apps/client/src/state/open-fields.ts`,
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
un'altra app registra prima di fermare. `commitPending` rifiuta con la ragione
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

Una ragione detta con una chiave del catalogo si traduce, e una che il
catalogo non ha diventa la frase generale.

La Modifica di Excalidraw (il testo sulla tela e la Sorgente prima della sua
pausa) e il disegno SVG (il testo battuto, un tracciato aperto dal secondo clic)
usano la stessa porta degli altri editor; l'SVG non ha `pendingText`, perché il
testo è nel motore. `recordHeld`, al contrario di `settled`, dice se qualcosa è
rimasto fuori.

## I campi aperti

Un campo che scrive fuori dal testo della sua superficie (il foglietto di un
PDF, la cella di una Base, il titolo e il valore in riga di una proprietà) si
dichiara con `declareField` (`state/open-fields.ts`): dice se tiene del testo, e
lo scrive aspettando la fine. `holdDocumentSurfaces` li fa scrivere dopo le
superfici; poi toglie il fuoco al campo attivo, come un clic fuori, e
ricontrolla. Un rifiuto (un conflitto, un nome già preso, il disco pieno) ferma
la chiusura con la ragione, il testo resta nel campo e il fuoco torna; l'avviso
dice anche come uscirne, con Esc che lascia il testo di prima. Un campo che dopo
una scrittura riuscita tiene ancora lo stesso testo non si riscrive nella stessa
chiusura: si resta e si dice, perché ripetere può voler dire altro (una rinomina
sposterebbe il file due volte). Lo svuotamento di chi cambia vault è uno solo
(`leave` in `state/vault-session.ts`), e la demo passa da lì. Un campo nuovo che
tiene testo e scrive chiudendosi va dichiarato qui.

Anche i segni fatti su un PDF mentre il suo `.fubann` sta nascendo
(`editors/pdf/annotation-session.ts`) sono un campo aperto: la sessione del
documento non c'è ancora, e una bozza non li tiene. Restano dichiarati anche a
scheda chiusa, finché entrano nella sessione o l'avviso dice perché no. Se l'host
non risponde, la prima chiusura lo dice e la seconda esce, come per le superfici.

Per un campo in cui si scrive decide che cosa farebbe un clic fuori. Se lo
scrive, chi chiude lo fa scrivere. Se non lo scrive, perché serve un gesto (inviare,
confermare), il campo si dichiara con `declareUnsent`, nello stesso file: la
chiusura non fa quel gesto al posto di chi scrive. Si ferma ogni volta che il
testo è ancora lì, dice se manca l'invio o la conferma e che Esc lo lascia, e
riporta il fuoco nel campo. Un campo vuoto, col testo di prima o non più nella
pagina non ferma niente. Sono così la risposta e il primo messaggio di un
commento, in una nota e in un documento Word; la nota di un disegno e la barra
che descrive un'immagine; i riquadri di data, elenco, copertina, sottopagina,
scadenza, promemoria e collegamento di una nota; il modulo del link di un
documento Word. Per data ed elenco un valore cambiato sotto è la ragione del
rifiuto.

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

Chiudendo Fub un testo rifiutato torna nel campo col fuoco e ferma ogni volta:
si ritenta, o lo si lascia con Esc. Tutto il resto (l'host che tace, un testo non
confermato, un campo spento o sparito) ferma una volta sola, nominando ciò che si
lascia; se niente è cambiato, la chiusura dopo esce. Conta come cambiato un testo
nuovo o una scrittura nuova, non il clic sulla X.

Un campo che aspetta un gesto (`data-needs-confirm`: una cartella o un sito da
aggiungere, i frammenti CSS, il nome e il JSON di un profilo) non si scrive: il
testo torna nel campo quando il campo torna, e la chiusura di Fub si ferma e lo
riapre lì, togliendo la ricerca. Diversamente dai campi di `declareUnsent`, che
fermano ogni volta, la chiusura dopo lo lascia. Un campo nuovo delle Impostazioni con un
pulsante suo porta quell'attributo, e il pulsante passa da `writeRow` o
`confirmText`. La chiusura aspetta anche le altre scritture di riga in volo. Col
vault se ne va anche il registro: un avviso ridice i testi non scritti e le
scritture ancora in fila, che non partono più, e poi l'errore di una partita
prima. Le righe del vault nuovo non ne sanno niente.

La finestra non ha la cornice del sistema: la X è nella pagina. Per i riquadri a
comparsa i pulsanti della finestra (`.window-controls`) non sono «fuori»
(`onWindowControls`, `kit/layers.ts`), o premere la X butterebbe il testo prima
che la chiusura lo chieda. Un clic fuori altrove, anche sul menu che cambia
vault, chiude il riquadro e il testo si perde.

## La ricarica chiede, non aspetta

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
