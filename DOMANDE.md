# Domande per l'utente: Word e foglio nella cornice

Otto domande. Ognuna si legge da sola. La prima opzione è quella che consiglio, col motivo in una riga. Sotto ogni domanda c'è che cosa cambia nel piano per ogni risposta.

## 1 · L'aspetto dei documenti Word

**Domanda.** Il piano porta i documenti Word (.docx) dentro la cornice nuova. Al posto del nastro di oggi c'è un vassoio: una barra sottile divisa in sezioni. Di questo vassoio esistono due versioni. La prima è nel simulatore «Fub, la cornice nuova» (versione 31). La seconda è nella bozza del piano Word del 28/11, che non hai ancora approvato. Quale segue il piano?

**Opzioni.**
1. **La cornice, versione 31 (consigliata).** Sezioni Home, Inserisci, Disegna, Layout e Revisione; Tabella e Oggetto compaiono solo quando servono. Note a piè di pagina e sommario stanno in Inserisci. Trova e zoom stanno a destra del vassoio. Pagina, Scrittura e Lettura si scelgono dal commutatore delle modalità, nella riga sotto il pannello. Per scrivere a mano c'è lo stesso astuccio dei PDF. Perché: è la direzione che hai scelto, e foglio e PDF usano lo stesso vassoio e lo stesso astuccio.
2. **La bozza.** In più ci sono le sezioni «Riferimenti» e «Visualizza», e lo zoom sta nella banda di stato in basso. Perché: è più vicina a Word, ma le voci di «Visualizza» starebbero in due posti (la sezione e il commutatore delle modalità), e il documento sarebbe diverso dal foglio.
3. **Aspetta: prima guardo il simulatore.** Perché: decidi dopo averlo provato; intanto il motore e il foglio vanno avanti.

**Nel piano.** Con 1 resta com'è. Con 2 cambiano soprattutto T27 (le sezioni del vassoio) e T28 (i modi e lo zoom), un po' anche T5, T6 e T11. Con 3, i compiti dell'interfaccia del documento (T11 e T21–T31) aspettano la risposta; gli altri continuano: il motore, il tema, il vassoio in comune e tutto il foglio.

## 2 · Le licenze delle librerie di WordCraft

**Domanda.** Il motore dei documenti è WordCraft 0.19.1, che hai già scelto. Per usarlo, Fub deve copiare dentro di sé (nella cartella `vendor/`) anche le sue librerie «craft-libs»: 44 pacchetti scaricati da GitHub. Le loro licenze sono MIT e Apache-2.0: le stesse che Fub accetta già oggi (sono nella lista di `deny.toml`) e le stesse di WordCraft. Accetti che entrino?

**Opzioni.**
1. **Sì, MIT e Apache-2.0 vanno bene (consigliata).** Un pacchetto con un'altra licenza si ferma e te lo chiedo a parte. Perché: sono licenze che Fub usa già, e il controllo automatico (`cargo deny`) blocca ogni licenza fuori lista.
2. **Prima fammi vedere l'elenco dei pacchetti.** Perché: decidi su un elenco preciso, ma il lavoro sul motore aspetta.
3. **No.** Perché: niente codice nuovo di terzi; però WordCraft 0.19.1 non può entrare.

**Nel piano.** Con 1 resta com'è. Con 2, T2 misura i pacchetti che servono, scrive l'elenco con le licenze e si ferma prima di copiare; il resto riparte dopo il tuo sì. Con 3, la parte del documento (T2, T4, T7, T13–T33) si ferma e va ripianificata; il foglio va avanti.

## 3 · L'ordine del lavoro

**Domanda.** Il piano ha 48 compiti: una parte per il documento Word, una parte per il foglio di calcolo, più alcuni pezzi in comune (il vassoio, il tema, le prove di aspetto). Come li ordino?

**Opzioni.**
1. **Le due parti insieme, come sono ora (consigliata).** Il foglio nella cornice arriva prima (compito T43, ondata 12 di 17); il documento nuovo arriva alla fine (T32 e T33). Perché: nessuno aspetta l'altro, e il vassoio in comune si prova prima sul foglio, che è più semplice.
2. **Prima tutto il foglio, poi il documento.** Perché: il foglio arriva un po' prima, ma il documento arriva più tardi.
3. **Prima tutto il documento, poi il foglio.** Perché: il documento arriva un po' prima, ma il foglio aspetta a lungo, e il vassoio si prova sulla parte più difficile.

**Nel piano.** Con 1 restano le 17 ondate di oggi. Con 2 vanno prima i pezzi in comune (T5, T6, T9, T12) e i compiti del foglio (T15, T34–T48); i compiti del documento cominciano dopo T44. Con 3, i compiti del foglio cominciano dopo T33.

## 4 · I riquadri accanto al foglio

**Domanda.** Nella cornice, accanto a un foglio di calcolo, il margine laterale ha due schede. «Foglio» mostra la cella scelta: che cosa contiene, da quali celle legge la sua formula, quali celle la usano; e l'elenco di tutti i commenti della cartella. «File» mostra i dati del file. Nel simulatore questi riquadri sono segnati come «proposta». Li faccio?

**Opzioni.**
1. **Sì, quando il margine nuovo è pronto (consigliata).** Perché: aiutano a capire le formule senza aprirle, e usano il margine del piano «margine» senza codice doppio.
2. **No, per ora.** Perché: meno lavoro adesso; il foglio resta senza pannello laterale, come oggi.

**Nel piano.** Con 1 resta il compito T46, che aspetta i compiti T4 e T7 del piano del margine. Con 2, T46 non si fa, e i suoi pezzi restano nell'elenco di quelli non coperti, col motivo.

## 5 · I comandi che non stanno nel vassoio

**Domanda.** Il nastro di oggi del foglio ha molti comandi. Il vassoio della cornice ne mostra meno, perché deve stare in una riga sottile. Gli altri dove li trovi?

**Opzioni.**
1. **Nel vassoio, più un pulsante «Comandi» a destra, più la palette (consigliata).** «Comandi» apre il menu con tutti i comandi della cartella, divisi come le schede del nastro. Perché: chi conosce Excel ritrova ogni comando, e una prova automatica controlla che nessun comando del nastro si perda.
2. **Solo nella palette (Ctrl Maiusc P).** Perché: il vassoio resta più pulito, ma chi non conosce la palette non trova i comandi rari.
3. **Tieni anche il nastro di oggi, scelto da un'impostazione.** Perché: chi è abituato al nastro lo ritrova uguale, ma ci sono due barre da provare e da tenere in ordine.

**Nel piano.** Con 1 resta com'è (il pulsante in T37, la prova in T43). Con 2, T37 non mette il pulsante; la prova di T43 controlla la palette e il menu del tasto destro. Con 3, T43 non toglie il nastro; serve un'impostazione nuova, e la sua pagina è del piano delle impostazioni.

## 6 · I pezzi che la cornice non disegna

**Domanda.** Alcune parti del foglio non sono nel simulatore: la mini-barra che compare col tasto destro (carattere, dimensione, grassetto, percentuale, decimali), i 24 dialoghi (per esempio Formato celle, Imposta pagina, Convalida) e i menu dell'angolo, delle linguette dei fogli e degli oggetti. Che cosa ne faccio?

**Opzioni.**
1. **La mini-barra prende l'aspetto della mini-barra dei documenti; dialoghi e menu restano come oggi (consigliata).** Perché: la mini-barra è comoda e così è uguale nei due editor; dialoghi e menu funzionano già e il simulatore non dice come cambiarli.
2. **Tutto come oggi, anche l'aspetto della mini-barra.** Perché: meno lavoro, ma la mini-barra del foglio sarebbe diversa da quella del documento.
3. **Togli la mini-barra del foglio.** Perché: è come nel simulatore, ma chi formatta col tasto destro perde una scorciatoia.

**Nel piano.** Con 1 resta com'è (T38). Con 2, T38 non cambia l'aspetto della mini-barra. Con 3, T38 non costruisce la mini-barra (il file `mini.ts` non nasce). In ogni caso i dialoghi restano come sono.

## 7 · «Cita nella nota»

**Domanda.** Nel simulatore, il menu del tasto destro e la mini-barra hanno «Cita nella nota», segnato come proposta. Scegli un passo del documento o alcune celle del foglio, poi «Cita nella nota»: nella nota arriva una citazione con un collegamento che riapre il file su quel punto. Per il foglio la forma del collegamento esiste già: è quella degli estratti di oggi (`Conti.xlsx#Entrate!B2:D5`). Manca il gesto che parte dal foglio. Per il documento Word serve una forma nuova (`Lettera.docx#Titolo della sezione`), che resterà scritta nelle tue note. Lo faccio qui?

**Opzioni.**
1. **Non ora: un piano a parte, dopo (consigliata).** Perché: lo stesso gesto serve anche ai PDF e alla lavagna; la forma nuova per Word resta nelle note per sempre e merita le sue prove di compatibilità.
2. **Solo per il foglio, in questo piano.** Perché: la forma c'è già, quindi niente di nuovo nelle note; ma il gesto ci sarebbe nel foglio e non nel documento.
3. **Sì, per foglio e documento, in questo piano.** Perché: la funzione arriva subito, ma questo piano già lungo cresce, e la forma per Word si decide in fretta.

**Nel piano.** Con 1, la voce manca e la differenza col simulatore è scritta (T6, T27, T38). Con 2 serve un compito nuovo dopo T38 per il gesto del foglio, che scrive la forma degli estratti di oggi. Con 3 servono anche i compiti per la forma nuova del documento e la sua prova di andata e ritorno; il piano va riaperto.

## 8 · La barra di scorrimento orizzontale del foglio

**Domanda.** Nel simulatore, sotto il foglio c'è una barra di scorrimento orizzontale finta: sottile, compare quando scorri e sparisce dopo un secondo. Oggi l'app usa le barre di scorrimento del sistema, sottili. Quale tengo?

**Opzioni.**
1. **Le barre del sistema, sottili come oggi (consigliata).** Perché: si trascinano sempre e il lettore di schermo le capisce.
2. **La barra del simulatore, che sparisce dopo 900 millisecondi.** Perché: è uguale al simulatore, ma va costruita sopra la barra vera nascosta, e quando sparisce non si può trascinare.

**Nel piano.** Con 1, T40 non copia la barra e la segna fra i pezzi non coperti, col motivo (T34 lo prevede già). Con 2, T40 costruisce la barra in `piede.ts` sopra la barra vera nascosta.
