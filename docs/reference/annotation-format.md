# Formato delle annotazioni PDF

> **Ambito:** le annotazioni di FubDraw su un PDF del vault, cioè i file
> `.fubann` che Fub indicizza con il formato `fubann`. Versione 1.
> **Fonti autorevoli:** `crates/fub-scene/src/annotation.rs`,
> `crates/fub-format-svg/` e le sue fixture `tests/fixtures/annotations.*`.

Come Fub legge le annotazioni di un PDF: un file SVG accanto al PDF, con una
pagina SVG per ogni pagina annotata. Il formato estende il [formato della
scena](scene-format.md): lettura, elementi, inchiostro, contenuto estraneo,
limiti e diagnostica sono quelli di un disegno, e questa pagina dice solo ciò
che cambia. I `§` dei commenti nel codice che parlano di annotazioni sono le
sezioni di questa pagina.

## 1. Principi

1. **Il PDF non si tocca.** Le annotazioni stanno in un file loro, e il PDF
   resta un allegato identico byte per byte.
2. **Un SVG valido.** Il file si apre in un browser o in un altro editor; i
   dati in più stanno in attributi `fub:*` che gli altri ignorano.
3. **La sorgente è autorevole.** Il modello è una vista del testo, come per un
   disegno.
4. **Il provider legge solo il `.fubann`.** Impronta e numero di pagine del PDF
   li verifica chi apre il PDF accanto; il provider li riporta come sono
   scritti.

## 2. Documento

- **Nome:** `<nome>.pdf.fubann`, nella cartella di `<nome>.pdf`. L'estensione
  di un file è il suo ultimo segmento, quindi il file è un `fubann` e il PDF
  resta un PDF.
- **Sintassi:** quella di un disegno (formato della scena, §2): UTF-8 con il
  BOM conservato, XML 1.0 ben formato, radice `svg` nel namespace SVG,
  namespace `fub` riconosciuto dall'URI `https://fubeo.github.io/ns/scene/1`.
  Un file che non è una scena non è nemmeno un insieme di annotazioni.
- **Versione:** la radice porta `fub:version="1"`. Senza, il file è estraneo
  come un disegno estraneo e si indicizza allo stesso modo, con
  `foreign: true` nel riepilogo.
- **Coordinate:** punti PDF, cioè 1/72 di pollice, con l'origine nell'angolo in
  alto a sinistra della pagina e l'asse y verso il basso: la semantica è quella
  di SVG. La conversione allo spazio del PDF, con l'origine in basso, la fa
  l'export.

La radice porta tre attributi in più. Un valore fuori grammatica è soltanto
assente: il file si legge lo stesso.

| Attributo | Valore | Grammatica |
|---|---|---|
| `fub:annotates` | il PDF annotato | percorso del vault con la regola dell'`href` di un `a` (formato della scena, §4) |
| `fub:digest` | l'impronta dei byte del PDF | `sha256:` e 64 cifre esadecimali |
| `fub:pages` | il numero di pagine del PDF | intero positivo in cifre decimali, come `fub:version` |

- **`fub:annotates`** è relativo al `.fubann`, o dalla radice del vault se
  comincia con `/`, con il percent-encoding di un URL (`Bando%20di%20gara.pdf`)
  e gli spazi ai bordi tolti. Un URL esterno o un valore vuoto non nomina un
  PDF del vault. Un frammento si conserva nel collegamento e si ignora nei
  collegamenti alle pagine (§6).
- **`fub:digest`** ha il prefisso in minuscolo e le cifre in minuscolo o in
  maiuscolo; il modello lo porta tutto in minuscolo, così due impronte uguali
  sono la stessa stringa. Gli spazi ai bordi lo rendono non valido.
- **`fub:pages`** non ammette spazi, segni né lo zero, e deve stare in 32 bit.

Un file oltre 20 MiB porta all'indice solo la testa (formato della scena,
§11): gli attributi della radice ci sono, pagine e note no.

**Il legame con il PDF.** L'editor non scrive niente quando apre le
annotazioni: legge il PDF, ne calcola impronta e numero di pagine e li
confronta con la radice. I casi sono quattro:

- **non ancora scritti**, cioè impronta assente e `fub:pages` assente o
  uguale: li scrive il primo gesto che modifica il file, nella stessa
  operazione e nello stesso passo di annulla;
- **stessa versione**, cioè la stessa impronta: niente da scrivere, e un
  `fub:pages` assente o diverso si corregge col primo gesto;
- **PDF cambiato**, cioè un'altra impronta, o pagine diverse senza impronta:
  le annotazioni restano dove sono e niente si scrive da sé. Un avviso lo
  dice, e «Conferma questa versione» scrive impronta e pagine nuove in un
  passo di annulla suo. Le annotazioni non si spostano mai da sole;
- **PDF assente o illeggibile**, o un `fub:annotates` che non nomina un PDF
  del vault: le pagine sono bianche, le annotazioni si modificano e la radice
  non cambia.

## 3. Pagine

Una pagina annotata è un `g` **figlio della radice** con `fub:page="k"`:

- `fub:page` è il numero della pagina, da 1 come nel frammento `#page=k` del
  visualizzatore dei PDF, con la grammatica di `fub:pages`;
- `fub:page-size="w h"` porta larghezza e altezza della pagina in punti PDF:
  due numeri positivi separati da spazi o da una virgola, come una lista di
  numeri SVG.

Un gruppo per pagina annotata, con dentro gli elementi modificabili del
formato della scena (§4): l'evidenziatore (`fub:tool="highlighter"` o un
rettangolo con opacità), la penna, le forme, le note (§4) e la **copertura**,
un rettangolo opaco. La copertura non è una redazione: il contenuto sotto
resta nel PDF, e solo il PDF redatto, che fa delle pagine coinvolte delle
immagini, lo elimina (§9).

Le regole di lettura:

- un `g` annidato non è una pagina, anche con `fub:page`;
- un `fub:page` fuori grammatica lascia un gruppo qualunque, e i suoi elementi
  stanno fuori dalle pagine; un `fub:page-size` fuori grammatica lascia la
  dimensione assente;
- le pagine restano nell'ordine del file, e due gruppi con lo stesso numero
  restano due gruppi: sono la stessa pagina e la stessa sezione (§5);
- i gruppi della radice di un `.fubann` sono pagine e non livelli: un file
  nuovo non ha `fub:layer`, `viewBox`, dimensioni né carta, perché ogni pagina
  ha le sue coordinate;
- gli elementi fuori dalle pagine si leggono e si indicizzano come in un
  disegno.

Le regole di scrittura dell'editor:

- il gruppo di una pagina nasce con il primo oggetto disegnato sulla pagina,
  nello stesso passo di annulla, con `id` `p` e il numero su almeno quattro
  cifre (`p0003`), `fub:page` e `fub:page-size` con la misura della pagina;
- nasce dopo il gruppo della pagina precedente più vicina, o in testa dopo
  titolo e descrizione: l'ordine del file segue quello delle pagine. Un gruppo
  precedente senza `id` riceve il suo;
- un oggetto nuovo va nell'ultimo gruppo della pagina, e un gruppo senza `id`
  riceve quello della pagina. Se l'`id` della pagina è già di un altro
  elemento, la pagina non riceve oggetti e l'editor lo dice;
- la misura e le coordinate sono quelle della pagina come si mostra, con la
  rotazione del PDF già applicata e scala 1. Senza PDF vale la misura scritta
  nel gruppo, poi quella del primo gruppo che ne ha una, poi A4
  (595,28 × 841,89 punti);
- si sfogliano le pagine del PDF, più ogni pagina annotata oltre l'ultima;
  senza PDF quelle di `fub:pages`, o fino alla pagina annotata più alta;
- l'evidenziatore è un tratto della penna (formato della scena, §5) con
  `fub:tool="highlighter"`, `fill-opacity="0.4"` e il pennello quattro volte
  più largo; la copertura è un `rect` con `fill` opaco e senza bordo; la nota
  è il `text` del §4, con il corpo in `fub:note` e un'etichetta di una riga.

## 4. Note

Una nota è un `text` di SVG con `fub:note`, che porta il **corpo esteso**. Il
contenuto del `text` è il testo disegnato sulla pagina, e può mancare: un
`text` autochiuso con il solo corpo è una nota senza testo disegnato.

- **Corpo:** il valore dell'attributo dopo la normalizzazione di XML, che
  riduce a uno spazio ogni a capo letterale. Un ritorno a capo nel corpo si
  scrive quindi `&#10;`; `&#13;&#10;` e `&#13;` si leggono come `&#10;`. Il
  resto resta com'è.
- **Nota o testo:** un corpo fatto solo di spazi non fa una nota, e il `text`
  è un testo qualunque. Un `text` dentro un altro `text` non si disegna, e non
  è una nota. `fub:note` su un elemento che non è un `text` non conta.
- **Corpo per l'indice:** ogni riga con gli spazi XML ridotti a uno e senza
  spazi ai bordi, le righe vuote tolte.
- **Colore (`fub:note-color`):** attributo facoltativo sul `text` della nota,
  con uno dei sei valori fissi `yellow`, `mint`, `pink`, `blue`, `lilac`,
  `peach`. Un valore mancante o diverso vale `yellow` e resta nel file com'è;
  su un `text` che non è una nota si ignora.

## 5. Modello per l'indice

`fub-format-svg` produce il modello del documento di Fub
([architettura](../architecture/document-model.md)) come per un disegno
(formato della scena, §9), con queste differenze:

| Sorgente | Modello |
|---|---|
| `fub:annotates` | collegamento al PDF, con lo span del valore: backlink e grafo |
| `g` di pagina | blocco custom `fub.annotations.page` con gli elementi che contiene |
| nota | blocco custom `fub.annotations.note` |
| documento intero | blocco custom `fub.annotations.summary` |
| testo e corpo delle note | campo `text`, per la ricerca, insieme a titolo, descrizione e testi |

- **PDF annotato:** un paragrafo con il solo collegamento, senza etichetta. Il
  contesto del backlink è il testo delle annotazioni senza il titolo, fino a
  220 caratteri: il pannello dei backlink del PDF mostra cosa dicono.
- **Pagina:** `attrs` porta `page`, il numero, e `size`, `[w, h]` o `null`.
- **Nota:** `attrs` è vuoto, e i figli sono due paragrafi nell'ordine della
  sorgente: il corpo, con le righe separate da un a capo e lo span del valore
  di `fub:note`, e poi il testo disegnato, con lo span del contenuto del
  `text`, se c'è. Una nota dentro un `a` è l'etichetta del collegamento: testo
  e righe del corpo, separati da un a capo.

Il riepilogo porta in `attrs` quelli di un disegno senza `layers` e `bbox`,
perché le pagine non sono livelli e un rettangolo che le unisse non direbbe
dove sta niente, e in più:

- `annotates`: il percorso del PDF com'è scritto, o `null`;
- `digest`: l'impronta in minuscolo, o `null`;
- `pages`: il numero di pagine, o `null`;
- `sections`: il titolo, se non è vuoto, e poi `page=k` per ogni numero di
  pagina, nell'ordine del file. `![[Bando.pdf.fubann#page=3]]` incorpora le
  annotazioni della pagina 3; il titolo le incorpora tutte; un altro nome,
  anche quello di una pagina senza annotazioni, non è una sezione.

Il nome pagina di `Bando.pdf.fubann` è `Bando.pdf`, ma `[[Bando.pdf]]` e un
link a percorso verso `Bando.pdf` nominano il PDF: per il kernel una chiave che finisce con
l'estensione di un allegato noto nomina quel file, e non un documento che ha
un'estensione in più. Le annotazioni si nominano per intero,
`[[Bando.pdf.fubann]]`.

## 6. Anteprima, documento nuovo e riferimenti

- **`render_html`** elenca le annotazioni per pagina, in HTML statico e inerte:
  una `section` con classe `fub-annotations`, il PDF in `data-annotates` e il
  numero di pagine in `data-pages`. Dentro, in ordine di documento: titolo,
  descrizione, il collegamento al PDF (`fub-annotations-target`), gli elementi
  fuori dalle pagine e una `section` `fub-annotations-page` per gruppo, con
  `data-page` e `data-page-size`. Il titolo `h2` di una pagina è `p. k` e apre
  il PDF a quella pagina, `<pdf>#page=k`; l'elenco ha un `li`
  `fub-annotations-text` per testo e un `li` `fub-annotations-note` per nota,
  con il testo disegnato e poi il corpo (`fub-annotations-body`). Evidenziatore,
  tratti, forme e coperture non si elencano: li conta il riepilogo.
- Ogni riferimento è un collegamento interno `a.internal-path` con
  `data-path`, anche un'immagine: mai un `<img>` né un URL di risorsa. Ogni
  blocco porta `data-fub-source-start` e `data-fub-source-end`. La sola parola
  dell'HTML è l'etichetta `p. k`.
- **`serialize`** genera le annotazioni nuove di un PDF in forma canonica, con
  righe LF e a capo finale: la radice con i namespace, `fub:version="1"`,
  `fub:annotates` e il titolo, come per un disegno nuovo. Il PDF viene dal
  nome: `Bando.pdf.fubann` annota `Bando.pdf` nella stessa cartella, scritto
  relativo e con gli escape di un `href`; un nome che non finisce in
  `.pdf.fubann` dà annotazioni senza `fub:annotates`. Impronta, numero di
  pagine e gruppi li scrive l'editor col primo gesto (§2 e §3). Il documento
  si rilegge prima di uscire.
- **`rewrite_links`** riscrive i riferimenti come in un disegno (formato della
  scena, §9) e, quando il PDF cambia nome, i soli byte del valore di
  `fub:annotates`, virgolette escluse: le annotazioni seguono il PDF.
- **`format_link`** scrive un riferimento come in un disegno.

Un `.fubann` che cambia cartella non riscrive `fub:annotates`, come una nota o
un disegno non riscrivono i propri collegamenti agli allegati: il PDF e le sue
annotazioni si spostano insieme.

## 7. Versioni e compatibilità

Valgono le regole del formato della scena (§10). Una nuova versione può
aggiungere algoritmi d'impronta con un prefisso diverso da `sha256:`, che un
lettore della versione 1 legge come impronta assente.

## 8. Esempio completo

```xml
<svg xmlns="http://www.w3.org/2000/svg" xmlns:fub="https://fubeo.github.io/ns/scene/1" fub:version="1" fub:annotates="Bando%20di%20gara.pdf" fub:digest="sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08" fub:pages="12">
  <title>Revisione del bando</title>
  <g id="p0001" fub:page="1" fub:page-size="595.28 841.89">
    <path id="o7k2m9x4q" fub:tool="highlighter" fub:at="2026-10-01T09:20:31.250Z" fub:brush="pf1 size=16 thinning=0 smoothing=0.5 streamline=0.5 taperStart=0 taperEnd=0 capStart=0 capEnd=0 sim=1" d="M72 140 L320 140 L320 156 L72 156 Z" fill="#f0e442" fill-opacity="0.4" fub:ink="1 s100 cxypt 7200,14800,128,0 24800,0,0,120"/>
    <text id="o5p6q7r8s" x="330" y="150" fill="#000000" font-family="Inter, sans-serif" font-size="12" fub:note="L'importo a base d'asta è cambiato.&#10;&#10;Chiedere conferma all'ufficio gare.">
      <tspan x="330" dy="0">Importo da rivedere</tspan>
    </text>
  </g>
  <g id="p0003" fub:page="3" fub:page-size="595.28 841.89">
    <rect id="o1a2b3c4d" x="72" y="300" width="200" height="40" fill="#000000"/>
    <text id="o4d5e6f7g" x="300" y="400" fill="#000000" font-family="Inter, sans-serif" font-size="12" fub:note="Manca la firma del RUP: vedi l'allegato B."/>
  </g>
</svg>
```

Pagina 1 ha un tratto d'evidenziatore e una nota con il testo «Importo da
rivedere» e un corpo di due righe; pagina 3 una copertura e una nota senza
testo disegnato.

## 9. Export

Con la feature `draw` le annotazioni si esportano con due destinazioni del
bundle `fub.draw` (`crates/fub-features/src/draw/annotated.rs`):
`draw.annotated-pdf`, il **PDF annotato**, e `draw.redacted-pdf`, il **PDF
redatto**. Un export prende i documenti `fubann` della selezione, salta gli
altri e dà un file per documento, che chi esporta salva dove sceglie. Il PDF
del vault non si scrive mai.

**Il PDF e la sua versione.** Il PDF è quello che trova l'editor (§2): il
valore di `fub:annotates` senza frammento o, senza `fub:annotates`, il nome
del file senza `.fubann`, se quel che resta è il nome di un PDF. Impronta e
pagine si confrontano come nell'editor, e il PDF è cambiato negli stessi
casi. Il PDF annotato di un PDF cambiato esce con un avviso; il PDF redatto
non esce, perché una copertura potrebbe non stare più su ciò che nasconde, e
l'errore chiede di confermare prima la versione. Un PDF che manca, che non si
legge, senza pagine o che chiede una password per aprirsi non si esporta.

**Le pagine.** Ogni gruppo di pagina (§3) si disegna sulla pagina del PDF con
lo stesso numero, nella geometria con cui l'editor la mostra: l'intersezione
di `CropBox` e `MediaBox`, la rotazione e `UserUnit`, con i casi limite di
pdf.js. Il disegno segue le regole dell'export dei disegni (formato della
scena, §9): niente oltre al documento, e i caratteri di Fub. Le pagine
annotate oltre l'ultima del PDF, gli elementi fuori dalle pagine e le note che
non mostrano niente non si esportano, e il log dell'export lo dice; dice anche
quando la misura scritta in `fub:page-size` non è quella della pagina.

**Le note** (§4) diventano note del PDF (`/Text`), con il corpo in
`/Contents`, sul riquadro del testo disegnato o, per una nota senza testo, con
un'icona nel punto della nota. Ogni nota porta il colore del suo foglietto in
`/C` (e nel riempimento dell'icona), giallo senza `fub:note-color`.

**Il PDF annotato** comincia con i byte del PDF, identici, e le annotazioni
sono un aggiornamento incrementale in coda. Il disegno di ogni pagina è un
Form XObject dentro `/Artifact`, e disegno e note stanno in un gruppo di
contenuto facoltativo che porta il titolo delle annotazioni, o il nome del
file: i lettori lo mostrano fra i livelli. Ciò che il PDF ha resta com'è,
comprese firme, moduli e metadati. Un PDF la cui tabella dei riferimenti non
si legge non regge un aggiornamento, e si riscrive intero.

**Il PDF redatto** è un file nuovo con le sole pagine, nel loro ordine, i
livelli che le pagine copiate usano e la lingua del documento, se è scritta
come una lingua (`it`, `en-US`). Una pagina con
almeno una **copertura** diventa un'immagine opaca, di serie a 200 punti per
pollice (opzione `dpi`, da 72 a 600), entro 16 384 pixel per lato e
33 554 432 pixel in tutto: la pagina come la mostra l'editor, coi livelli
spenti che restano spenti, e sopra le annotazioni. Una copertura è un `rect`
visibile, o un `use` che ne richiama uno, con un riempimento opaco a opacità
piena. Gli altri segni opachi, un tratto di penna o un'immagine, nascondono
soltanto alla vista: una pagina che ha solo quelli si copia, e il log lo dice.
Le altre pagine si copiano con il contenuto, le annotazioni sopra e le sole
risorse che il contenuto nomina, e così i moduli, i motivi, i caratteri Type 3
e le maschere che usa. Una pagina di cui Fub non legge con certezza che cosa
usa diventa un'immagine anche lei, e un avviso lo dice. Su ogni
pagina le annotazioni del PDF (commenti, timbri, campi dei moduli) si
disegnano dentro la pagina col loro aspetto e smettono di essere annotazioni;
restano annotazioni soltanto le note e, sulle pagine copiate, i collegamenti
verso un indirizzo o un'altra pagina. Del documento non restano segnalibri,
allegati, script e azioni, moduli, struttura per l'accessibilità, metadati e
miniature. Un'annotazione o un campo del PDF senza un aspetto scritto manca, e
un avviso li conta. Una nota delle annotazioni che ha una copertura sopra non
si esporta, e il log lo dice. Le stesse annotazioni sullo stesso PDF danno
sempre gli stessi byte.

Che cosa garantisce: di una pagina coperta nel file c'è solo la sua immagine.
Non c'è il suo testo, nemmeno quello invisibile di una scansione, né un
oggetto che usava solo lei, nemmeno se le risorse erano in comune con altre
pagine. Che cosa non garantisce:

- una pagina senza coperture si copia con tutto ciò che disegna, anche quello
  che non si vede: fuori dal foglio, ritagliato, sotto un altro disegno, in un
  livello spento;
- un oggetto che una pagina copiata usa resta intero, anche se lo usa pure la
  pagina coperta, e nessun avviso lo dice. Un'immagine in comune resta. Un
  carattere in comune tiene anche i disegni delle lettere che servivano solo
  alla pagina coperta: si vede quali lettere c'erano, non il testo. Le
  immagini compresse in JBIG2 possono avere una parte in comune
  (`/JBIG2Globals`), con le forme delle lettere di tutte le pagine
  scansionate: restano anche quelle della pagina coperta;
- lo stesso testo su un'altra pagina senza coperture resta;
- i titoli dei livelli usati dalle pagine copiate, e gli indirizzi dei loro
  collegamenti, restano.

Prima di diventare un'immagine una pagina si controlla, perché un PDF rovinato
o fatto apposta può chiedere un disegno che non finisce. Se supera uno di
questi limiti l'export si ferma con un errore che nomina la pagina, e nessun
file si scrive. Un PDF vero ne sta lontano:

| Che cosa | Al più |
| --- | --- |
| disegni uno dentro l'altro (moduli, motivi, lettere Type 3, maschere) | 40, e mai uno dentro se stesso |
| disegni diversi in una pagina | 100 000 |
| operatori eseguiti, contando le ripetizioni | circa 20 milioni |
| superficie dipinta, contando le sovrapposizioni | 50 miliardi di pixel |
| un'immagine del PDF | 600 milioni di pixel, 1 GiB decompressa, 6 miliardi di byte di memoria mentre si legge |
| le immagini di una pagina, grandi come si disegnano, contando le ripetizioni | 600 milioni di pixel |
| le immagini scritte dentro i contenuti di una pagina | 1 GiB decompresse in tutto |
| un contenuto, un carattere o un'altra parte decompressa | 64 MiB, e così una riga di un predittore |
| i contenuti di una pagina | 1 GiB decompressi in tutto |
| parentesi aperte in un contenuto | un milione |
| il lavoro di tutto l'export | 16 GiB decompressi, oltre a 64 MiB per ogni pagina |

La memoria si calcola prima di leggere l'immagine, dalle sue misure, dai suoi
colori e dalla sua maschera: una scansione A0 a 600 punti per pollice in
bianco e nero ne chiede 5,1 miliardi di byte, e una a colori ci sta fino a un
A1. Ciò che sta fra le risorse e che la pagina non usa non conta e non si
legge.

L'export si ferma allo stesso modo, invece di dare una pagina a cui manca
qualcosa, se una parte che la pagina usa non dice quanto è lunga (`/Length`
manca o non porta a niente), ha un filtro che Fub non conosce, sta in un altro
file, o è un contenuto che non si decomprime. Per la lunghezza vale anche per
le pagine da copiare. Di un contenuto interrotto a metà si disegna ciò che c'è,
e un avviso dice che qualcosa manca.

Anche leggere che cosa usa una pagina da copiare ha un tetto: 1 GiB di
contenuti decompressi per export, 10 000 stati grafici aperti insieme, 1024
operandi per operatore. Chi lo supera diventa un'immagine, con l'avviso.

**Il nome** è quello del PDF senza estensione, con una parola fra parentesi:
`Bando (annotated).pdf`, `Bando (redacted).pdf`, o `Bando (annotated) 2.pdf`
se due documenti della selezione darebbero lo stesso nome. L'opzione `suffix`
cambia la parola, al più 40 caratteri e senza `/ \ : * ? " < > |` né
caratteri di controllo: la shell la manda nella lingua dell'interfaccia.
