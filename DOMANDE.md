# Domande per l'utente: «Disegno SVG nella cornice»

Sei domande, nella forma dello strumento AskUserQuestion. Ognuna si legge da
sola. La prima opzione è la mia raccomandazione, col motivo. Sotto ogni
domanda: quali compiti di `PLAN.md` cambiano se la risposta è diversa.

Il prototipo è «Fub, la cornice nuova» (`PLAN-ui/fub-simulatore.html`). Le
parti del disegno chieste dall'utente (v26–v30c: i due spazi, l'astuccio, la
fila delle opzioni, la scheda dello spessore, l'invito sul foglio vuoto, il
menu radiale) si fanno senza domande. Qui ci sono solo le parti che il
prototipo chiama «proposta», quelle che non copre e i punti che il prompt del
disegno (12.3) dice «va scelto». Le scelte tecniche sono già prese nel piano,
col loro motivo.

---

## D1 · I nomi delle modalità del disegno

**Intestazione:** Modalità

**Domanda:** Un disegno SVG ha due modalità: una per guardarlo e una per
cambiarlo. Oggi l'app le chiama «Disegno» e «Lettura», e un disegno si apre
in «Disegno», pronto per disegnare. Il prototipo le chiama «Modifica» e
«Visualizzazione», e un disegno si apre in «Visualizzazione»: si passa a
Modifica con Ctrl E. Il prototipo dice che questa parte è una proposta. Come
le vuoi?

**Opzioni:**

1. **«Disegno» e «Lettura», si apre in Disegno (consigliata).** Sono i nomi
   di oggi; «Lettura» è la stessa parola del PDF; si disegna subito, senza un
   passo in più.
2. **«Modifica» e «Visualizzazione», si apre in Visualizzazione.** Come il
   prototipo: un disegno aperto per guardarlo non cambia per sbaglio, ma per
   disegnare serve un gesto in più.
3. **«Modifica» e «Visualizzazione», si apre in Modifica.** I nomi del
   prototipo, ma si disegna subito come oggi.

**Cambia:** T6 (i nomi in `sp/modes.ts` e nei cataloghi). Con la seconda
risposta cambia anche dove si apre un disegno. T8, T9, T11 e T14 si vedono
solo nella modalità per cambiare il disegno, qualunque sia il nome.

---

## D2 · Il testo del file accanto al disegno

**Intestazione:** Sorgente

**Domanda:** Un disegno SVG è anche un testo. Oggi il pulsante «Sorgente
accanto» apre questo testo in un riquadro nuovo a destra, con l'editor di
testo dell'app. Il prototipo invece divide la vista del disegno: il testo
occupa quasi metà della vista (al massimo 600 px), dentro lo stesso
riquadro. E ha una terza modalità, «Sorgente», che dà tutta la vista al
testo. Il prototipo dice che questa parte è una proposta. Come la vuoi?

**Opzioni:**

1. **Come oggi: un riquadro a destra, niente terza modalità
   (consigliata).** L'editor di testo dell'app ha già annulla, cerca e i
   colori del codice; un solo modo per tutti i file; niente da rifare.
2. **Come il prototipo: la vista divisa e la modalità «Sorgente».** Disegno
   e testo nello stesso riquadro, con l'errore del testo scritto sotto; ma è
   un secondo editor di testo da costruire e da tenere.

**Cambia:** T6 (che cosa fa il pulsante «Sorgente accanto» del vassoio).
Con la seconda risposta il piano aggiunge un compito nuovo per la vista del
testo dentro il disegno; T22 resta com'è.

---

## D3 · Il disegno sul telefono

**Intestazione:** Telefono

**Domanda:** Il prototipo non ha una veste del disegno pensata per il
telefono. Ha solo le regole per una vista stretta: l'astuccio scorre con due
frecce, la fila delle opzioni perde i nomi e tiene i comandi, il vassoio
nasconde Rimpicciolisci e Ingrandisci. Che cosa vuoi sul telefono?

**Opzioni:**

1. **Lo stesso editor, con le regole strette del prototipo (consigliata).**
   Semplice e Completo come sul computer; niente si perde, e le regole del
   prototipo bastano già a 390 px.
2. **Sul telefono solo lo spazio Semplice.** Caselle grandi e pochi
   strumenti per un dito; ma chi usa il Completo sul computer non lo trova.
3. **Sul telefono solo per guardare.** Nessun rischio di toccare il disegno
   per sbaglio; ma sul telefono non si disegna.

**Cambia:** lo stato `telefono` nelle mappe del banco di tutti i compiti
grafici; T8 (la banda), T9 (l'astuccio) e T11 (la fila delle opzioni).

---

## D4 · Lo spazio di lavoro condiviso col PDF

**Intestazione:** Spazio e PDF

**Domanda:** Lo spazio di lavoro (Semplice o Completo) oggi è una sola
scelta per i disegni e per le annotazioni dei PDF: se lo cambi in un
disegno, cambia anche nell'astuccio del PDF. Il prompt del disegno lo segna
come punto da decidere. Come lo vuoi?

**Opzioni:**

1. **Una sola scelta per disegni e PDF (consigliata).** È così oggi; chi
   usa tutti e due sceglie una volta e trova gli stessi strumenti.
2. **Una scelta per i disegni e una per i PDF.** Si può annotare i PDF col
   Semplice e disegnare col Completo; ma sono due scelte da ricordare.

**Cambia:** T8 (la banda: il menu dello spazio). Con la seconda risposta il
PDF legge una scelta sua, che porta il piano del PDF; il disegno continua a
leggere quella di oggi.

---

## D5 · Dove si cambia spazio di lavoro

**Intestazione:** Cambio spazio

**Domanda:** Nel disegno si passa da Semplice a Completo e ritorno. Le
regole scritte dell'app (l'ADR 0250) mettono il cambio nella banda in fondo
alla tavola e nel menu ≡. Il prototipo lo mette nel «+» dell'astuccio. Il
prompt del disegno dice «va scelto uno dei due». Dove lo vuoi?

**Opzioni:**

1. **Nella banda in fondo, e nel menu ≡ (consigliata).** La banda si vede
   sempre mentre si disegna e scrive lo spazio in uso; è ciò che dicono le
   regole dell'app.
2. **Nel «+» dell'astuccio, come il prototipo.** Accanto agli strumenti che
   cambiano; ma bisogna aprire il «+» per vedere lo spazio in uso.
3. **In tutti e tre: banda, menu ≡ e «+».** Si trova ovunque si cerchi; ma
   lo stesso comando compare tre volte.

**Cambia:** T8 (la banda), T10 (il foglio del «+»), T12 (il menu del
disegno).

---

## D6 · Le maniglie di mezzo su un oggetto piccolo

**Intestazione:** Maniglie

**Domanda:** Un oggetto scelto ha maniglie agli angoli e a metà dei lati.
Su un oggetto piccolo quelle di mezzo si nascondono, così gli angoli restano
facili da prendere. Oggi l'app le nasconde quando il lato è più corto di
32 px; il prototipo già sotto i 48 px. Nel Completo vale comunque la regola
del Motore del disegno. Quale regola vuoi nel Semplice?

**Opzioni:**

1. **32 px, come oggi (consigliata).** Su oggetti medi si può ancora
   stirare un lato solo; è la regola già scritta e provata.
2. **48 px, come il prototipo.** Su oggetti medi gli angoli sono ancora più
   facili da prendere; ma per stirare un lato serve un oggetto più grande.

**Cambia:** T7 (le maniglie della sovrapposizione).
