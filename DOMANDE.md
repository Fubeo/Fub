# Domande per l'utente: «Cornice: finestra e fogli»

Dieci domande, nella forma dello strumento AskUserQuestion. Ognuna si legge
da sola. La prima opzione è la mia raccomandazione, col motivo. Sotto ogni
domanda: quali compiti di `PLAN.md` cambiano se la risposta è diversa.

Il prototipo è «Fub, la cornice nuova» (`PLAN-ui/fub-simulatore.html`).
Le scelte tecniche sono già prese nel piano, col loro motivo.

---

## D1 · Le schede dei file aperti in un riquadro

**Intestazione:** Schede del riquadro

**Domanda:** Nella cornice nuova non c'è più la fila delle linguette. Ogni
riquadro ha una sola riga in alto: il nome del file e un numerino con quanti
file ha aperti. I file aperti diventano piccole «pillole» nella stessa riga.
Il prototipo le chiama «proposta» e ha già un'impostazione con due valori.
Quale valore vuoi di serie?

**Opzioni:**

1. **Al clic sul numero (consigliata).** Le pillole compaiono quando si
   tocca il numerino e spariscono al secondo tocco. È il valore del
   prototipo, e lascia la riga pulita.
2. **Sempre in vista.** Le pillole restano sempre nella riga, come le
   linguette di oggi. Più vicino a ciò che la persona conosce già, ma la riga
   è più piena.

**Cambia:** T3 (valore di serie di `chrome.tabs`), T10.

---

## D2 · La riga che ricorda i tasti

**Intestazione:** Aiuti dei tasti

**Domanda:** In fondo al lanciatore e alla tavola dei file aperti, il
prototipo può mostrare una riga sottile che ricorda i tasti («↵ apri ·
Ctrl ↵ accanto · Esc chiudi»). Il prototipo la chiama «proposta», con
un'impostazione a due valori. Quale vuoi di serie?

**Opzioni:**

1. **Minimale (consigliata).** La riga non c'è: i tasti stanno nei
   suggerimenti dei pulsanti e nell'Aiuto. È il valore del prototipo.
2. **Comandi in vista.** La riga c'è sempre. Aiuta chi comincia, ma ruba
   una riga di spazio.

**Cambia:** T3 (valore di serie di `chrome.keys`), T5, T16.

---

## D3 · Il moto quando si cambia file nello stesso riquadro

**Intestazione:** Cambio di file

**Domanda:** Quando si passa a un altro file nello stesso riquadro, il
prototipo offre due moti. «Levita»: per un attimo i fogli sono due, quello
nuovo sale sopra il vecchio con la sua ombra. «Sfuma»: il vecchio svanisce e
il nuovo compare, senza movimento. Quale vuoi?

**Opzioni:**

1. **Levita (consigliata).** È il moto del prototipo di serie e dice dove va
   il foglio. Col moto ridotto diventa comunque una sfumatura breve.
2. **Sfuma.** Più calmo, ma non dice da dove arriva il foglio.
3. **Tutti e due, con un'impostazione (di serie «Levita»).** Costa un
   compito in più nel piano delle impostazioni, che deve disegnarla.

**Cambia:** T14 (se 3: anche T3, che aggiunge la chiave; poi il piano delle
impostazioni la disegna).

---

## D4 · Quanto portare della campanella e degli avvisi

**Intestazione:** Campanella

**Domanda:** Il prototipo (nota «proposta v41») rifà gli avvisi. Una parte è
la cornice: i lavori in corso nella campanella con un anello che si riempie,
gli avvisi volanti scuri («inchiostro») in alto a destra (al massimo tre), le
schede che aspettano una scelta e restano finché non si sceglie, la riga «la
cartella non è più osservata». Un'altra parte cambia come si comportano le
note: schede in cima al foglio per ogni nota, il conflitto senza conferma in
più (tutte e due le versioni in Cronologia), il salvataggio che riprova da
solo dopo 8 s, 30 s e 2 min, i promemoria con «Rimanda», l'esportazione che
chiede prima dove salvare. Cosa portiamo in questo piano?

**Opzioni:**

1. **Solo la parte della cornice; il resto in un piano a sé (consigliata).**
   La seconda parte tocca il salvataggio e i conflitti delle note: merita il
   suo piano, con le sue prove contro la perdita di testo.
2. **Tutto in questo piano.** Un piano solo, ma molto più lungo, e i compiti
   sul salvataggio si mescolano con quelli della grafica.
3. **Niente: la campanella resta com'è oggi.** Si cambia solo il pulsante
   nella barra in alto.

**Cambia:** T13 (se 2: tre compiti in più dopo T13; se 3: T13 si riduce allo
stile del pulsante).

---

## D5 · I workspace salvati

**Intestazione:** Workspace

**Domanda:** Oggi i workspace salvati (la disposizione dei riquadri con i
loro file) si gestiscono da un pannello a sé. Nel prototipo stanno nel
lanciatore, nella sezione «|»: si cercano, si caricano, si rinominano. Il
prototipo dice «proposta» anche per «Annulla» dopo aver caricato un
workspace, perché caricarlo chiude i file che non ne fanno parte.

**Opzioni:**

1. **Solo nel lanciatore, pannello tolto, con «Annulla» (consigliata).** Un
   posto solo per trovarli; «Annulla» rimette i file chiusi, così caricare
   un workspace non fa paura.
2. **Nel lanciatore e anche nel pannello di oggi, con «Annulla».** Due strade
   per la stessa cosa: più da mantenere.
3. **Solo nel lanciatore, senza «Annulla».** Più semplice, ma un caricamento
   per sbaglio chiude file senza ritorno facile.

**Cambia:** T17.

---

## D6 · Cercare le impostazioni dal lanciatore

**Intestazione:** Impostazioni nel lanciatore

**Domanda:** Il prototipo (nota «proposta») mette le impostazioni nel
lanciatore. Scrivendo una parola in «Tutto» compaiono anche le impostazioni
che le somigliano. Col prefisso «,» si cercano solo quelle. Invio apre la
pagina giusta delle Impostazioni; Ctrl Invio accende o spegne un interruttore
senza aprire nulla. Lo vuoi?

**Opzioni:**

1. **Sì, tutto (consigliata).** Trovare un'impostazione per nome è più
   veloce che cercarla nelle pagine, e Ctrl Invio serve a chi usa la
   tastiera.
2. **Sì, ma senza Ctrl Invio.** Invio apre sempre la pagina: niente cambi
   «al buio».
3. **No.** Le impostazioni si cercano solo dentro la loro pagina.

**Cambia:** T5.

---

## D7 · Quanti riquadri affiancati al massimo

**Intestazione:** Riquadri al massimo

**Domanda:** Il prototipo arriva a quattro riquadri insieme (affiancati o
impilati). Oggi l'app non ha un limite. Cosa vuoi?

**Opzioni:**

1. **Quattro di serie, con un'impostazione (consigliata).** Quattro bastano
   quasi sempre e tengono i fogli leggibili; chi ha uno schermo grande ne
   sceglie di più. Una disposizione salvata con più riquadri si apre intera,
   mai tagliata.
2. **Quattro e basta.** Come il prototipo, senza impostazione.
3. **Nessun limite.** Come oggi: si può arrivare a fogli troppo stretti.

**Cambia:** T3 (chiave `chrome.panes.max`), T6.

---

## D8 · Il telefono

**Intestazione:** Telefono

**Domanda:** Il prototipo disegna la finestra del computer. Il telefono ha
oggi una sua cornice (la pillola in alto e la barra in fondo). Questo piano
la tocca?

**Opzioni:**

1. **Resta com'è oggi (consigliata).** Il prototipo non disegna il telefono:
   portarci la cornice vorrebbe dire inventare la grafica. I colori nuovi
   arrivano anche lì; le misure del telefono restano quelle di oggi (il
   piano le tiene ferme apposta, anche se quelle del computer cambiano).
2. **Portiamo la cornice anche sul telefono.** Prima serve un prototipo del
   telefono: un piano a sé.

**Cambia:** T1 (le misure ferme del telefono), T7, T11 (se 2: nessun
compito qui, si apre un piano nuovo).

---

## D9 · Le parti del prototipo che nessun piano copre

**Intestazione:** Parti senza piano

**Domanda:** Il prototipo ha alcune parti che non stanno in nessuno degli
otto piani: la pagina di benvenuto, le immagini (versione 39), l'audio
(versione 40), la pagina di una cartella (versione 14). In più, mentre
scrivevo il piano, nel prototipo è arrivata la versione 42, ancora in
lavorazione: i dialoghi (importare note, esportare il vault, copia completa,
ripristino, rinomina, «Apri con», consenso). Anche quella non ha un piano.
Cosa ne facciamo?

**Opzioni:**

1. **Un piano a sé, dopo questi (consigliata).** Sono schermate intere, non
   cornice: meritano il loro piano e il loro banco. Per i dialoghi il piano
   aspetta che la versione 42 sia finita.
2. **Le aggiungo a questo piano.** Il piano cresce molto e si allunga.
3. **Per ora non si fanno.**

**Cambia:** nessun compito di questo piano.

---

## D10 · Il menu col logo di Fub

**Intestazione:** Menu di Fub

**Domanda:** Nella cornice nuova la barra dei menu (File, Modifica, Vista,
Vai, Strumenti) e la pillola al centro della barra in alto non ci sono più.
Il logo di Fub va in cima al binario a sinistra
e apre un menu. Il prototipo lo riempie con poche voci: Nuova nota, Nuovo
disegno, Cerca o esegui, Apri il grafo, Apri la Scrivania, poi Impostazioni
e Aiuto e scorciatoie (le ultime due voci, sui piani del simulatore, non si
copiano). Cosa ci mettiamo?

**Opzioni:**

1. **Le voci del prototipo, poi i cinque menu di oggi come sottomenu
   (consigliata).** Niente comando si perde: chi cercava «Vista» lo trova
   ancora, un livello più in giù.
2. **Solo le voci del prototipo.** Più pulito; gli altri comandi restano nel
   lanciatore e nelle scorciatoie.

**Cambia:** T7.
