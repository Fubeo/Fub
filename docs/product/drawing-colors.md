# Disegni, colori

> **Per chi:** chi vuole colori coerenti in tutto un disegno.
> **Risultato:** sapere che cos'è un campione, che cosa dice il contrasto e
> quali colori sono recenti.

Un disegno ha i suoi colori: i **campioni**, colori con un nome che gli
oggetti usano per riferimento, così che cambiarne uno cambia tutti quelli che
lo usano, e quelli scelti di recente. Il campo di un colore, nel [pannello
delle proprietà](drawing-properties.md), li offre tutti. Senza scelta, il
Design elenca i **colori usati** dal più usato, e un clic su uno lo cambia in
tutto il disegno ([pannello delle proprietà, in cima](drawing-properties.md#in-cima-al-pannello)).
Il cambio lascia com'è un oggetto bloccato, anche se il colore gli viene dal suo
gruppo, e lo dice; il numero è quello degli oggetti.
L'elenco segue il disegno a ogni passo, Annulla compreso; dopo un passo si
riconta solo il livello che il passo ha toccato.
Il **contagocce** (`I`) prende lo stile di una forma per ciò che si disegna dopo
([fila delle opzioni](drawing-options.md)). I campioni sono in
`apps/client/src/editors/spatial/tools/swatches.ts`.

## I campioni

Un campione è un colore del documento con un nome, «Blu mare» o «Rosso del
logo». Chi lo usa non scrive il colore ma il campione: quando il campione
cambia colore, cambiano tutti insieme, in un passo di annulla. Il file resta
un SVG che ogni programma apre, perché il campione è una sfumatura di un
colore solo, e chi lo usa scrive anche il colore, come ripiego.

```xml
<linearGradient id="r7k2m9q4x" fub:role="swatch" fub:name="Blu mare" gradientUnits="userSpaceOnUse"><stop stop-color="#0072b2"/></linearGradient>
…
<rect id="o3c5e7g9j" x="40" y="40" width="200" height="120" fill="url(#r7k2m9q4x) #0072b2"/>
```

- **Nell'editor di sempre si usano e se ne aggiunge uno, non si cambiano.**
  Il «+» della scheda del colore (sotto) salva il colore con cui si disegna
  come campione nuovo, «Campione», in un passo di annulla (nel Completo col
  motore lo scrive `swatch.new`, come Risorse › Campioni); non li rinomina,
  non ne cambia il colore e non li elimina. È un cambio parziale della
  decisione 0231, che li voleva solo usati (registro del piano
  `piano/cornice-disegno`). Il campo di un colore li offre col loro nome, e
  chi ne sceglie uno lo usa. Col Disegno completo si fanno e si cambiano da
  Risorse › Campioni (sotto).
- **Ogni campione del file è globale**: cambiarlo cambia ogni oggetto che lo
  usa. Il formato non ha tinte né colori spot; i campioni si possono
  raccogliere in [gruppi di colori](drawing.md#campioni-e-gruppi-di-colori).
- **I testi** usano un campione intero. Le righe e le parole non ne usano,
  perché il formato non dà loro riferimenti: quelle che scrivono un colore
  loro lo tengono.

Un colore lo usa chi lo mostra: il riempimento delle forme e dei testi, il
contorno, il colore di un tratto a penna, anche ereditati da un gruppo o da
un livello, e il nero di SVG dove nessuno scrive un riempimento. Contano anche
le forme dei motivi e dei marcatori, che dipingono chi li usa; non i punti
delle sfumature, né il contenuto dei ritagli e delle maschere.

## Il campo del colore e il contrasto

Nel pannello delle proprietà il campo di un colore legge anche il nome di un
campione, con le maiuscole a parte, e lo mostra col suo nome; il nome di un
campione vale prima di quello di un colore, perché è del disegno. Il
pulsante accanto al campo apre il selettore dei colori, con «Nessuno», i
consigliati della tavolozza, i colori del documento, i recenti e un colore
qualunque.

Sotto il Riempimento e il Contorno una riga dice il **contrasto con la
carta**, con l'opacità degli oggetti se è una sola. Per il riempimento di un
testo dà il livello di WCAG del testo normale e di quello grande, per il blu
`#0072b2` sul bianco «Contrasto con la carta 5,18:1. Testo normale: AA;
testo grande: AAA.»; per il resto dice se basta il 3:1 di una forma. La
carta è quella della tavola su cui sta il centro della selezione; fuori da
ogni tavola è la prima del disegno, o il bianco. La riga non c'è per nessun
colore, un valore misto, una sfumatura o un motivo, e con una carta di
colore ignoto.

## La scheda del colore

Il colore con cui si disegna si sceglie in una scheda sola, che galleggia
sopra il pulsante che l'ha aperta: «+» («Altri colori») della fila delle
opzioni, il campione «Riempimento e contorno» della barra, «Altri colori…»
del menu radiale. Esc, o un secondo clic su «+», la chiude; con Esc il fuoco torna
a quel pulsante. Il codice è
in `apps/client/src/editors/spatial/tools/editor/chrome/colore-scheda.ts`,
sopra il selettore del kit (`apps/client/src/kit/color/picker.ts`).

- **Nel Semplice** la testata dice «Colore di ciò che disegni»; con una forma
  e aperta da altrove c'è anche il riempimento Vuoto, Tinta, Pieno.
- **Nel Completo** due schede, Riempimento e Contorno, dicono che cosa si
  colora, con «Scambia» in mezzo; la pastiglia della scelta scorre dall'una
  all'altra. Riempimento è spento, col perché nel fumetto, quando lo
  strumento non riempie. Sotto, Pieno, Lineare, Radiale: con Lineare o
  Radiale la scheda mostra la sfumatura dal colore schiarito al colore e dice
  che si disegna col colore pieno e che la sfumatura (punti, angolo) si fa con
  lo strumento Sfumatura (G). In fondo Predefiniti (bianco e nero).
- **Tavolozza**: Nessuno (solo nel Completo) e i colori di sempre.
  **In questo disegno**: fino a 12 colori usati, col conto dei riempimenti e
  dei contorni nel nome, tutti i campioni salvati e «+» Salva come campione
  (con Nessuno non salva, e lo dice). Un campione scelto qui dà il suo colore
  a ciò che si disegna, senza legarlo al campione.
  **Recenti**: gli ultimi 8, anche del riempimento; trascinando nel quadrato o
  nella tinta ci entra solo il colore del rilascio.
- **Colore a piacere** si apre e si chiude e la macchina lo ricorda, col modo
  del codice (HEX, RGB, HSL, OKLCH), nello stato di vista `draw.colorSheet`.
  Dentro: il quadrato e la tinta, che si muovono anche con le frecce; il
  contagocce; il codice; un avviso quando il contorno si legge poco sulla
  carta che sta al centro della vista (sotto il 3:1); la nota della carta di notte; l'opacità in
  percentuale, scritta o trascinata, con l'anteprima. Un codice che non si
  legge resta rosso e il colore non cambia. Un OKLCH che lo schermo non sa
  mostrare si porta al più vicino che mostra, e la scheda lo dice.
- **Il contagocce** prende il colore da una forma del disegno: un velo copre
  la tavola, una lente col colore che c'è sotto segue il puntatore, un clic lo
  prende (il riempimento o il contorno, secondo che cosa si colora; nel
  Semplice prima il contorno). Esc lo annulla e la scheda resta aperta;
  sotto una forma senza colore lo dice e aspetta.
- **I tasti**, fuori dai campi: X alterna Riempimento e Contorno, Maiusc X li
  scambia (nel Completo, con uno strumento che riempie), I apre il
  contagocce. Il campione «Riempimento e contorno» della barra pulsa quando
  cambia: i due quadrati si scambiano di posto, o viene avanti quello che si
  colora. Col moto ridotto niente molle.

## I colori recenti

I recenti e i due colori del riempimento e del tratto si leggono dal motore
con `paint.recent` e `paint.proxies` (letture, senza cambiare il file). La
sfumatura a forma libera (punti e linee, `paint.freeform.*`) non si scrive
ancora: il formato della scena ha solo sfumature lineari e radiali, e il
Disegno non la accetta come argomento di una sfumatura.

Un colore scritto e scelto entra fra i recenti, al massimo 8: dal campo del
riempimento o del contorno e come colore con cui si disegna; anche il colore con cui si disegnava prima resta fra loro. Un
campione no, perché ha la sua griglia. I recenti valgono per tutti i disegni
e li ricorda la macchina, nello stato di vista `draw.colors`; i primi tre
sono anche nel menu radiale ([Disegni, vista ruotata, gesti e menu
radiale](drawing-view.md)).

## Fra disegni

Lo stile copiato vale per tutti i disegni aperti, e un campione che il
disegno non ha lascia il posto a quello con lo stesso nome, con le maiuscole
a parte, e lo stesso colore, o al suo colore; un'altra risorsa che manca, al
colore di ripiego. Incollando oggetti, un campione resta quello del disegno
con lo stesso id, o diventa quello con lo stesso nome e lo stesso colore, e
chi lo usa ne prende il colore come ripiego; altrimenti arriva, e con un nome
già preso, o che si legge come un colore, prende il primo libero, «Vermiglio
2» ([Disegni, risorse](drawing-resources.md#copiare-e-incollare)).

## Nel Disegno completo

Col Disegno completo acceso il colore degli oggetti scelti si cambia dalla
sezione **Colore** della scheda Design, e i campi del colore di Riempimento e
Contorno escono dal pannello; Spessore e Tratteggio vanno nella sezione
Contorno del Design, con le altre opzioni del contorno e le punte di freccia
del motore, e le punte di Fub restano nel pannello
([Disegni, pannello delle proprietà](drawing-properties.md)). Spento il
Completo, i campi tornano.

- **Riempimento e Contorno**, uno sotto l'altro, col colore che il pannello ha
  già: un colore, «nessuno», una sfumatura o un motivo per nome. Uno dei due è
  il **lato attivo**, col bordo accento e il nome in grassetto; aprire il
  colore dell'altro lo fa attivo, anche per i tasti del motore. Il tasto X
  passa all'altro lato e la sezione lo mostra; il tasto / toglie il colore del
  lato attivo. Un colore scelto va sul suo lato con un comando solo.
- **Scambia** scambia riempimento e contorno; **Nessuno** toglie il colore del
  lato attivo; **Di serie** rimette il riempimento bianco e il contorno nero;
  **Sfumatura** dà al lato attivo l’ultima sfumatura usata (la prima volta, dal
  bianco al nero), che poi si cambia dalla sezione Sfumatura
  ([Disegni, pannello delle proprietà](drawing-properties.md#le-sezioni)). Un
  pulsante che adesso non fa niente è spento e dice perché: tutti senza niente
  di scelto, Nessuno e Sfumatura su un lato che la selezione non ha, Sfumatura
  anche con soli testi o con un oggetto bloccato.
- Senza niente di scelto la sezione è spenta; un lato che gli oggetti scelti
  non hanno si spegne da solo e dice «Nessuno», col perché nel suggerimento
  («Contorno: la selezione non ne ha»): un'immagine non ha contorno, e
  nemmeno un testo, perché Fub non ne dà ai testi. «Misto» vuol dire solo
  oggetti scelti con colori diversi.

### I campioni nella scheda Risorse

Nella scheda **Risorse** la sezione **Campioni** mostra i campioni del
documento in una griglia, col conto («24 campioni»); con molti campioni la
griglia scorre dentro la scheda. La scheda segue il disegno e la selezione
mentre è aperta, e il fuoco resta dov'era.

- **Un clic sceglie** un campione (il segno ✓) e, se ci sono oggetti scelti,
  lo dà al lato attivo della sezione Colore, riempimento o contorno, con un
  comando solo. Il doppio clic apre le opzioni. Le frecce, Inizio e Fine
  muovono il fuoco fra i campioni.
- **Nuovo…** apre la finestra «Nuovo campione»: il nome, il colore col
  selettore dei colori e la nota che il campione è globale. Un nome vuoto, già
  di un altro campione (anche con altre maiuscole), che è un colore (`#ff0000`)
  o riservato (`[None]`, `[Registration]`) tiene la finestra aperta e lo dice.
- **Opzioni…** apre «Opzioni del campione» per quello scelto: rinominarlo o
  cambiarne il colore cambia tutti gli oggetti che lo usano, in un passo.
- Due campioni con lo stesso nome possono arrivare da un altro programma: i
  comandi valgono sul primo, e il secondo si può scegliere ma non usare finché
  il primo non cambia nome. Lo stesso per un campione col nome riservato. Le
  azioni sono spente e dicono perché.
- **Elimina** toglie il campione scelto: chi lo usava tiene il suo colore.
- **Duplica** fa una copia del campione scelto, subito dopo di lui; il motore
  la chiama «… copy», e si rinomina con Opzioni. **Ordina per nome** mette i
  campioni in ordine di nome, e il file salva quell'ordine. Il motore sa
  anche unire e spostare i campioni (`swatch.merge`, `swatch.move`), ma non c'è ancora
  un'interfaccia: vogliono i campioni su cui lavorare, e Ctrl+/ non li mostra.
  «Ordina per tipo» non cambia niente, perché ogni campione è un colore.
- **Nuovo gruppo colori…** (Ctrl+/) apre la finestra «Nuovo gruppo colori»: il nome
  (senza nome il gruppo si chiama «Gruppo colori», o «Color group» in inglese) e, con una casella per campione, i
  campioni di colore pieno che ci entrano. OK li mette nel gruppo in un solo passo di
  Annulla. Un gruppo senza campioni non si salva: la finestra lo dice, e non parte
  niente. Gradienti, motivi e «Nessuno» non si mostrano.
- **Aggiungi i colori usati** fa un campione per ogni colore degli oggetti
  scelti, o di tutto il disegno senza niente di scelto.
- **Togli i non usati** elimina in un passo i campioni che nessun oggetto,
  gruppo o altra risorsa usa; spento se sono usati tutti. Un campione che ha lo
  stesso nome di uno usato resta.
- **Librerie di campioni**: la finestra «Librerie di campioni» (Ctrl+/) elenca
  le librerie di base, mostra i campioni di quella scelta, col nome e il colore,
  e **Aggiungi tutti** o **Aggiungi quelli scelti** li copia nel disegno, come
  campioni globali senza gruppo, nell'ordine della libreria. Un nome già presente
  con lo stesso colore non si raddoppia; con un colore diverso prende un numero
  (per esempio «Clay 1 2»). Le librerie di sfumature non si aggiungono: il formato
  ha solo colori pieni, e la finestra lo dice prima. «Altra libreria…» (caricare
  un file) non c'è ancora. Anche «Salva libreria campioni…» non c'è ancora: il
  motore sa dare il contenuto di una libreria da salvare e caricarne una dai suoi
  dati, ma il client non lo usa, perché l'indice non legge lo schema di questi due
  comandi (`path` e `data` senza tipo). Le librerie dell'utente staranno in
  `.fub/plugins/fub.draw/librerie/` (D11): le scrive Fub, il motore non tocca il disco.

Le stesse finestre si aprono dal menu ≡ e da Ctrl+/: «Nuovo campione…» e
«Opzioni campione…», spenta finché non c'è un campione scelto.

Modifica › **Modifica colori** cambia i colori degli oggetti scelti tutti
insieme: Regola bilanciamento colore… e Satura…, poi Fondi dal davanti al
retro, in orizzontale e in verticale, poi Converti in CMYK, in scala di grigi
e in RGB, poi Inverti colori e Sovrastampa nero…. Satura chiede l'intensità,
da -100 a 100 %; Regola bilanciamento colore il rosso, il verde e il blu in %
e se cambiare il riempimento, il contorno o tutti e due; Sovrastampa nero la
percentuale e quali neri. Con «Anteprima» la finestra mostra sul foglio i
contorni di ciò che cambierebbe, e il disegno cambia solo con il pulsante della
finestra.

- Con un oggetto bloccato fra quelli scelti, o un disegno di sola lettura, le
  voci sono spente e lo dicono: «Il disegno è di sola lettura, o un oggetto
  scelto è bloccato.». Con un tratto dell'Inchiostro di Fub scelto: «Un tratto
  dell'Inchiostro di Fub non si cambia da qui.».
- Le fusioni vogliono almeno tre oggetti con un riempimento; Converti in RGB e
  Sovrastampa nero non cambiano un SVG, che ha già i colori in RGB e non ha la
  sovrastampa. Quando non c'è niente da cambiare il file resta com'è.
- **Selettore colore…** apre il selettore del pozzo, nello stesso menu e in Ctrl+/:
  parte dal riempimento, o dal contorno se è quello attivo nel pozzo, e OK applica il
  colore a tutti gli oggetti scelti in un solo passo di Annulla. Con colori diversi fra
  gli oggetti, una sfumatura o un motivo il selettore parte senza colore, e lo dice;
  senza niente di scelto la voce è spenta, con la frase del pozzo. Un oggetto bloccato
  dice il suo perché, il colore non cambia, e la finestra resta aperta.
- **Campione più vicino (T14 giro 9).** Oggetto › Plug-ins › Colore: «Applica
  campione più vicino» dà a ogni colore pieno del riempimento e del tratto il
  campione più vicino del documento, per differenza di colore (ΔE); il colore
  diventa il campione globale, collegato. «Seleziona per tipo di colore» sceglie
  gli oggetti con tinte piatte, effetti di colore o immagini di un tipo (RGB,
  CMYK, scala di grigi), con una finestra per il tipo. Sono «da fare» la stampa
  con correzione degli inchiostri (serve un documento CMYK, che Fub non ha ancora)
  e il filtro di colore: «Inverti» funziona, ma Luminosità e contrasto il motore
  le lascia com'erano, e gli altri effetti vanno verificati uno per uno (T18).
  Le tinte piatte non ci sono: il formato del campione non le ha.

- **Temi di colore (K6 T14, temi).** Nella scheda Risorse, il pannello «Temi di
  colore» elenca i temi della libreria con i loro colori. «Salva tema dai colori
  scelti» prende il riempimento e il contorno della selezione, se sono colori pieni
  e uguali per tutti gli oggetti scelti (se no il pulsante è spento, con la frase); un nome vuoto o già di un tema si dice sotto il
  campo prima del motore. «Togli tema» toglie quello scelto. Se la lista non
  arriva il pannello lo dice, con «Riprova». La libreria sta nelle
  preferenze del motore (`draw.motore`): salvare e togliere non cambiano il disegno,
  restano accesi anche su un disegno di sola lettura. Il pannello non ha
  ancora «Aggiungi ai campioni», che il motore sa già fare (`colorTheme.addToSwatches`).

La sezione è in `apps/client/src/editors/spatial/completo/colore-sezione.ts`,
Campioni in `completo/campioni-sezione.ts`;
le parole delle finestre nella famiglia `colore`
(`apps/client/src/editors/spatial/completo/famiglie/colore/`), i comandi nel
motore (`crates/fub-disegno/src/famiglie/colore.rs`), i campioni del file in
`crates/fub-disegno/src/campioni.rs`.

### Ricolora grafica

**Modifica › Modifica colori › Ricolora grafica…** apre una riga per ogni
colore degli oggetti scelti: a sinistra il colore attuale, a destra il colore
nuovo, col selettore del kit. **Riduci colori** e **Colori casuali** riempiono
le righe con le proposte del motore: con lo stesso seme la proposta è sempre
la stessa, con un seme diverso un'altra. Ogni cambio mostra l'anteprima sul
foglio senza passi nella cronologia; **OK** scrive un solo passo, **Annulla**
ed Esc non lasciano niente. **Riprova** rilegge i colori degli oggetti e toglie
l'anteprima.

- Senza niente di scelto, con un oggetto bloccato o con un tratto
  dell'Inchiostro di Fub la voce è spenta, col perché.
- Un testo cambia il colore del testo; un'immagine non ha colori da cambiare
  e viene rifiutata.
- Un oggetto legato a un campione globale si stacca dal campione quando lo
  ricolori: il campione e gli altri oggetti che lo usano restano com'erano.
- Una sfumatura cambia il colore delle sue fermate, e resta una sfumatura.
- Lo stesso colore su riempimento e contorno cambia su tutti e due.
- Un gruppo scelto cambia i colori dei suoi oggetti.

### La guida dei colori

La sezione **Guida colori** del Design mostra le armonie del colore di
riempimento o di contorno, calcolate dal motore: una riga per colore della
guida, con i suoi passi e il colore di partenza al centro. Un clic su un passo
dà quel colore al lato attivo degli oggetti scelti, in un solo passo della
cronologia.

- **Opzioni guida colori…** sceglie l'armonia (ventuno), i passi (da 1 a 20),
  la variazione (tinte e ombre, caldo e freddo, vivi e spenti) e l'ampiezza
  (da 0 a 100%). Non cambia il disegno: la guida si ridisegna.
- **Limita guida colori…** sceglie fra nessun limite, una libreria di colori di
  base del motore, o i campioni del documento. Se il disegno non ha campioni,
  quella scelta è spenta e la frase lo dice. Le librerie personali non ci sono
  ancora.
- La guida segue il disegno: cambiando il colore attivo, o un campione quando
  il limite sono i campioni del documento, si ridisegna.
- Senza niente di scelto la guida parte dal colore attivo del lato, e i suoi
  passi sono spenti: scegli un oggetto per dargli il colore.
- Le scelte della guida valgono per la pagina aperta: non si salvano nel file,
  e riaprendo il disegno si parte da quelle di serie.
- Se il motore non risponde, la sezione lo dice. Una lettura che arriva dopo
  un cambio più recente non sostituisce quella nuova.

## Chi monta l'editor

I recenti arrivano con `colors`, dal più recente, e ogni scelta li manda a
`onColorsChange`; `setRecentColors` li cambia senza tornare a
`onColorsChange` (`apps/client/src/editors/spatial/tools/editor.ts`). Il
formato del campione, i riferimenti e la raccolta stanno in [formato della
scena, risorse](../reference/scene-format-resources.md).
