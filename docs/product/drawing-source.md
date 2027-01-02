# Disegni, sorgente

> **Per chi:** chi vuole leggere o correggere il testo SVG di un disegno.
> **Risultato:** sapere come si passa al testo dentro il riquadro o accanto,
> che cosa succede quando l'SVG non si legge, e come torna al disegno.

## La modalità Sorgente

**Sorgente** (il codice) mostra il testo del file nell'editor SVG, nello stesso
riquadro (`editors/spatial/vector-source.ts`). Proietta su `source`, quindi
il comando Sorgente la raggiunge. L'id è `svg-source`, non `source`: la
famiglia `canvas` è anche quella della lavagna, che ha la sua `source`.

In Sorgente ogni battuta va alla sessione dall'editor del testo; il disegno,
nascosto, riceve il testo solo quando si legge, dopo la pausa con cui si
controlla (150 ms), e all'uscita: così l'ultima versione buona è davvero
l'ultima; aprire «Esporta» porta subito al disegno le battute che aspettano la
pausa, così l'esportazione vede ciò che si è appena scritto. Un rimando
(ricerca, rinomina) che arriva mentre l'editor del testo carica aspetta lui, non
il disegno nascosto; se si lascia la Sorgente prima che arrivi, il rimando va al
disegno, o un avviso dice che non lo raggiunge. Un caricamento fallito si
riprova al prossimo ingresso, e quando riesce l'avviso del guasto se ne va.
La radice può avere un prefisso (`<s:svg xmlns:s="http://www.w3.org/2000/svg">`).
Sotto il testo una riga
dice se l'SVG non si legge («Riga N: motivo») e, se il disegno ne tiene una,
che resta all'ultima versione buona; quando il motivo dice la riga,
«Vai alla riga» porta lì e la riga sbagliata si accende nel testo e nel margine
dei numeri. Se si torna al disegno con il testo rotto e il disegno si leggeva
prima, resta all'ultima versione buona, spento,
con l'avviso «Il sorgente ha un errore alla riga N» e «Mostra», che riporta in
Sorgente; editor e cronologia restano, e in Visualizzazione l'immagine e le sue
misure sono quelle dell'ultima versione buona. Vale anche per un testo oltre i
20 MiB, di cui il disegno legge solo la testa: se c'era un disegno buono, il
testo si legge tutto e un errore più in là lo lascia al suo posto. Un disegno
che non si è mai letto in questa apertura non ha una versione buona da tenere:
il riquadro dice che il file non si legge come disegno, e «Apri come sorgente»
ne mostra il testo. Sul telefono il riquadro compatto non ha
la Sorgente: c'è «Apri come sorgente».

La cronologia è una sola, quella del disegno, come nel simulatore: in Sorgente
Ctrl Z e Ctrl Shift Z (o Ctrl Y) percorrono i passi del disegno, gli stessi di
Modifica. Ciò che si scrive è un passo, «Scritto nel sorgente» (le battute di
fila sono un passo solo), e si annulla anche dal foglio o dal pannello
Cronologia. Con un testo che non si legge Ctrl Z riporta l'ultima versione
buona, e Ctrl Shift Z rimette il testo di prima; in sola lettura i due tasti
non fanno niente.

Copia, Taglia e Incolla vanno a chi ha il fuoco. Col fuoco sul foglio
riguardano gli oggetti, e il testo della sorgente, nascosta o aperta accanto,
non cambia anche se lì era rimasta una selezione.

## Apri come sorgente

«Apri come sorgente», nella palette e nel menu del riquadro, mostra lo stesso
documento come testo SVG, con l'anteprima accanto. È la stessa sessione: le
modifiche non salvate restano e il disco non si rilegge. «Chiudi la vista
sorgente» torna al disegno.

La scelta è della linguetta. Resta col layout dopo un riavvio, e non passa alle
altre linguette: un altro disegno nello stesso riquadro si apre come disegno.

«Apri come sorgente accanto», negli stessi due posti, apre il testo in un
riquadro nuovo a destra e lascia il disegno dov'è: ogni gesto si legge subito
nel testo, e il testo scritto a mano si vede subito nel disegno. Il testo si
apre senza anteprima, perché l'anteprima è il disegno accanto, e prende il
fuoco. Se un altro riquadro mostra già il testo dello stesso disegno, il
comando porta lì invece di aprirne un altro.
