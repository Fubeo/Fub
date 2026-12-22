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
| SIGTERM, SIGINT, SIGHUP su Linux | `crates/fub-app/src/segnali.rs` | come sopra. Se il sistema ferma anche il processo della pagina, o se la pagina non risponde, l'host esce da sé e resta la bozza |
| Chiudere o riaprire il vault | `state/vault-session.ts` | come sopra, ma serve il file scritto: una bozza non basta |
| Cambiare vault | `state/vault-session.ts` | registrato e salvato prima; ciò che si scrive durante l'apertura si salva nel vault lasciato, e se non riesce si dice |
| Chiudere una finestra di documento | `state/document-windows.ts` | ogni battuta è già alla finestra principale; la chiusura aspetta l'ultima conferma |
| Ricaricare la pagina | `beforeunload` in `close-guard.ts` e nella finestra di documento | se manca una copia, o un campo aperto tiene del testo, le bozze partono subito e la webview chiede; altrimenti passa |
| Processo ucciso o webview caduta | nessuno | resta la bozza: l'ultimo secondo può mancare, e manca ciò che una bozza non prende (il testo aperto su un disegno SVG, una formula, un campo aperto) |

## I segnali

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
testo battuto e poi tolto): quello non ferma nessuno. Una ragione detta con una
chiave del catalogo si traduce, e una che il catalogo non ha diventa la frase
generale.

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

## La ricarica chiede, non aspetta

Una pagina che si ricarica non aspetta le promesse, quindi una bozza partita in
quel momento può non arrivare: finché la copia manca si chiede. Le bozze partono
comunque subito, perché mentre la domanda è aperta di solito finiscono. Il testo
tenuto da una superficie che non sa dirlo (`pendingText` nullo: il testo su un
disegno SVG, una formula) non è nella bozza, e per lui si chiede sempre.

## Vedi anche

- [Bozze e salvataggio](runtime-events-and-jobs.md#bozze-e-salvataggio)
- [Frontend e IPC](frontend-and-ipc.md)
