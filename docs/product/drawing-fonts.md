# Disegni, caratteri del vault

> **Per chi:** chi vuole i testi di un disegno in un carattere suo, oltre ai
> tre che Fub porta con sé.
> **Risultato:** sapere quali file valgono come caratteri, come un disegno ne
> nomina uno, come si sceglie la faccia, dove il carattere si vede e che cosa
> succede quando manca.

Fub porta con sé tre caratteri: Literata con le grazie, Inter senza grazie e
JetBrains Mono a spaziatura fissa. Un [disegno](drawing.md) può usarne altri:
i file di caratteri che stanno nel vault. Il disegno li nomina e basta, come
nomina le sue immagini; il file del carattere resta dov'è, e il disegno si
vede e si esporta uguale su ogni computer che apre lo stesso vault. Un
carattere del sistema non entra mai.

## Quali file

Un file `.ttf`, `.otf`, `.woff` o `.woff2`, in qualunque cartella del vault, è
un carattere che i disegni possono usare; un WOFF2 può anche portare più
facce. Un file vale per le famiglie che dice, con tutti i nomi che il file dà,
in ogni lingua. Due nomi sono la stessa famiglia senza badare a maiuscole e
minuscole, ma soltanto nelle lettere ASCII, come nei browser: «roboto» è
«Roboto», «ärger» non è «Ärger».

- **Una famiglia di Fub** resta di Fub: un file che si chiama Inter, Literata
  o JetBrains Mono non conta, e vince il carattere che Fub porta con sé.
- **Più file della stessa famiglia** sono le sue facce: il tondo, il corsivo,
  i pesi. Fra due facce che vanno bene uguali vince quella del file che
  l'anagrafe del vault dà per primo.
- **Un file illeggibile**, rovinato, che non è un carattere o più grande di
  64 MiB, non dà nessuna famiglia. Il campo «Carattere» lo nomina quando una
  famiglia che il disegno chiede non c'è.

Il vault si legge la prima volta che serve: quando un disegno nomina una
famiglia che Fub non ha. Un file che
arriva, cambia o se ne va nel vault cambia subito i disegni aperti.

## Il nome nel disegno

Il menu «Carattere» del [pannello delle proprietà](drawing-properties.md)
offre soltanto i tre caratteri di Fub: le famiglie del vault non sono fra le
scelte da quando il livello Esperto se n'è andato (decisione 0231). Un
disegno le nomina col nome della famiglia, seguito dalla famiglia generica a
cui somiglia: `Roboto, sans-serif`, `"Fira Code", monospace`, come le scrive
un altro programma o una versione precedente. Un testo che ne usa una la
mostra nel menu col suo nome, in tutti e due gli spazi: lo spazio sceglie che
cosa si può fare, non che cosa si vede.

## La faccia

Un testo chiede un peso e uno stile, anche in un suo pezzo; la larghezza è
sempre quella normale. Solo l'esportazione segue un `font-stretch` scritto a mano
nel sorgente, e lì la faccia può non essere quella del foglio.
La faccia si sceglie con le regole dei CSS: prima la larghezza, poi lo stile,
poi il peso, e a pari merito una faccia statica, poi l'ordine dei file. Un
carattere variabile vale per tutto il suo intervallo, e si fissa nel punto
chiesto: un peso 600 esce 600, non il 700 più vicino. La faccia fissata è la
stessa sul foglio, in Visualizzazione e nell'export: gli stessi byte, gli stessi a
capo.

Nessun grassetto e nessun corsivo si inventa: un carattere che non ha il
corsivo resta diritto, uno che non ha il grassetto resta del suo peso, sul
foglio come nel file esportato.

## Dove si vede

Il carattere del vault si vede dovunque il disegno si vede, e sempre con la
stessa faccia:

- sul foglio del Disegno, e nelle anteprime del pannello degli
  [stili](drawing-styles.md) quando la faccia è già arrivata;
- in Visualizzazione, nell'immagine del disegno intero;
- nell'anteprima della finestra «[Esporta](drawing-export.md)» e nei PNG, JPEG
  e PDF che esporta; l'SVG pulito nomina il carattere e non lo porta con sé;
- nel PNG che si [copia](drawing-clipboard.md) negli appunti;
- in un disegno incorporato in una nota, `![[disegno.svg]]`;
- nelle parti di un SVG che Fub conserva senza modificarle, quando il loro
  testo nomina il carattere con l'attributo `font-family`, con lo `style` o
  con un foglio di stile.

Un disegno porta al più 64 MiB di caratteri fissati, quelli di Fub e quelli
del vault insieme, contati nell'ordine dei testi: una famiglia che non ci sta
più vale come una che non c'è. Le facce che nessun disegno aperto usa più si
tolgono quando il disegno si chiude.

## Gli a capo

Gli a capo di un testo in area, che un disegno porta da una versione
precedente, sono scritti nel file: aprire il disegno non li rifà, e restano
quelli dell'export anche se il carattere nel frattempo è cambiato. Un cambio
di stile o di peso che tocca un testo con una famiglia del vault aspetta che
la sua faccia arrivi, di solito un istante; se nel frattempo il disegno
cambia, il cambio non si fa e si può ripetere. Mentre si scrive un testo, le
sue facce, il peso del testo e il grassetto, diritti e corsivi, si chiedono
subito: quando il campo si chiude sono già pronte.

## Quando manca

Una famiglia che non c'è, che supera il tetto o che il browser non legge passa
la mano alla seguente della lista di `font-family`, poi al carattere di Fub
della sua generica: `serif` e `cursive` sono Literata, `sans-serif` e `fantasy`
Inter, `monospace` JetBrains Mono. In fondo c'è sempre Literata, come il
carattere di serie di un browser. È la stessa scelta nell'export, quindi il
file esce come il foglio.

Il disegno lo dice:

- **un avviso**, una volta per famiglia mentre il disegno resta aperto, con
  le famiglie che non si caricano: «Il disegno «Casa» usa caratteri che non
  può caricare: Roboto. I testi si vedono con altri caratteri, anche
  nell'export.»;
- **sotto il campo «Carattere»**, per i testi scelti, perché e con quale
  carattere si vedono: «Roboto non è fra i caratteri del vault: il testo usa
  Inter.», coi primi tre file che il vault non sa leggere se ce ne sono;
- **nella finestra «Esporta»**, sotto l'anteprima, le famiglie che il file
  scriverà con altri caratteri.

Un disegno incorporato in una nota non avvisa: lo fa il disegno, quando si
apre.

## Ciò che resta fuori

- **I caratteri del sistema e quelli dal web** non entrano mai, nemmeno se un
  testo li nomina: lo stesso disegno uscirebbe diverso su un altro computer.
- **Le annotazioni dei PDF** ([Annotazioni dei PDF](pdf-annotations.md))
  usano soltanto i caratteri di Fub.
- **Un carattere la cui licenza non lascia incorporarlo** in un documento
  (`fsType` di OpenType) si vede e si esporta in PNG e in JPEG; nel PDF il
  suo testo diventa tracciati, che si vedono uguali ma non si selezionano.
- **Un foglio di stile**, in una parte di un SVG che Fub conserva senza
  modificarla, dà un carattere ai suoi testi senza che Fub sappia quali
  sono. Sul foglio e in Visualizzazione il primo nome che dice, se non è di Fub né
  del vault, si vede nel carattere di Fub che l'export userebbe; una famiglia
  generica come `sans-serif` che viene per prima, o un nome che viene prima di
  un carattere del vault, lo sceglie il browser, che può prenderlo dal
  sistema.

## Dove sta il codice

La scelta delle facce sta in `crates/fub-features/src/draw/fonts.rs` e nei suoi
moduli in `fonts/`, che le descrivono (`describe.rs`), le scelgono
(`choose.rs`) e le fissano (`instance.rs`, con `settle.rs` per GPOS e GSUB), e
il client la ripete in
`apps/client/src/editors/spatial/fonts/faces.ts`: i vettori di
`apps/client/src/__fixtures__/scene-fonts/choose.json` provano tutti e due.
Il catalogo del vault e le facce registrate nel browser stanno in
`apps/client/src/editors/spatial/fonts/vault.ts`, che le fa dai byte
[senza `load()`](../architecture/documenti-nel-client.md#i-caratteri); il caricamento dell'export
in `crates/fub-features/src/draw/typefaces.rs`. Il formato è descritto in
[formato della scena, testo](../reference/scene-format-text.md#9-i-caratteri).

Il banco di fedeltà (`apps/client/bench/fidelity.mjs`) prova una famiglia del
vault in tondo, in grassetto, in corsivo a un peso fissato e in un pezzo più
leggero: il foglio, la Visualizzazione e il PNG danno gli stessi pixel, e il banco
vede una Visualizzazione che non porta dentro le facce del vault.
