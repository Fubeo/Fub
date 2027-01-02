# Le convenzioni scritte nelle note

> **Ambito:** le forme che Fub legge e riscrive dentro il testo di una nota
> Markdown, oltre a CommonMark e alle estensioni di Obsidian: i commenti con
> la discussione e l'archivio dei risolti, i tipi di nota, il promemoria di
> un compito, l'interruzione di pagina e le macro delle formule.
> **Fonti autorevoli:** `crates/fub-format-markdown/src/parse/comments.rs`,
> `crates/fub-abi/src/model.rs` (`custom_kind::COMMENT_RANGE`,
> `custom_kind::COMMENT_MESSAGE`), i casi «discussione» di
> `crates/fub-format-markdown/tests/corpus/mod.rs`;
> `crates/fub-features/src/note_types.rs` per i tipi di nota;
> `crates/fub-abi/src/rules/tasks.rs` (`task_reminder`) per il promemoria;
> `is_page_break` in `crates/fub-format-markdown/src/render.rs` e
> `apps/client/src/rules/page-break.ts` per l'interruzione di pagina;
> `apps/client/src/editors/text/profiles/markdown/math/macros.ts` per le
> macro delle formule.

Una convenzione di questa pagina è testo semplice nel file: un'altra app la
mostra così com'è, e Fub la rilegge e la riscrive byte per byte. Nessuna
richiede un file accanto alla nota: i commenti stanno nel testo, il tipo in
un campo del frontmatter.

## I commenti con la discussione

Un commento su un passo della nota usa la forma di
[CriticMarkup](https://github.com/CriticMarkup/CriticMarkup-toolkit): il passo
fra `{==` e `==}`, e subito dopo uno o più messaggi fra `{>>` e `<<}`. Un
messaggio senza passo davanti commenta il punto in cui sta.

```markdown
Il {==passo da rivedere==}{>>@Anna Bianchi 2026-11-08 17:40: troppo lungo<<}{>>@Bruno 2026-11-08 18:02: d'accordo<<} e il resto.

Un commento su un punto {>>2026-11-09: qui manca una fonte<<} della frase.
```

I messaggi uno dopo l'altro, senza niente in mezzo, sono una discussione: il
primo apre, gli altri rispondono.

### L'intestazione di un messaggio

Il messaggio comincia con chi l'ha scritto e quando, poi `: ` e il testo:

| Forma | Autore | Data |
|---|---|---|
| `@Anna Bianchi 2026-11-08 17:40: testo` | `Anna Bianchi` | `2026-11-08 17:40` |
| `@Anna Bianchi 2026-11-08: testo` | `Anna Bianchi` | `2026-11-08` |
| `@Anna: testo` | `Anna` | nessuna |
| `2026-11-08 17:40: testo` | nessuno | `2026-11-08 17:40` |
| `testo` | nessuno | nessuna |

L'autore va da `@` fino alla data o ai primi due punti: una data più avanti è
del testo. La data è `AAAA-MM-GG`, con ` HH:MM` se c'è. Un messaggio che non segue nessuna di queste forme (scritto
a mano, o da un'app che non conosce la convenzione) è tutto testo, senza
autore né data. Il file conserva i byte come sono: l'intestazione si legge,
non si normalizza.

### Le regole

- Il passo e i messaggi stanno nello stesso paragrafo, titolo, voce, citazione
  o cella. Il passo può andare a capo; un messaggio sta su una riga sola.
- `{==…==}` è un commento solo se lo segue `{>>`: da solo resta testo.
- Si chiude al primo `==}` e al primo `<<}`. Un `{==` dentro un passo aperto
  lo rompe, e il passo resta testo; dentro un messaggio `{>>`, `<<` e `>>`
  sono testo.
- I segni dentro codice in riga, formule o una nota in riga `^[…]` non aprono
  niente (nella nota restano testo della nota, byte per byte); `\{==` e
  `\{>>` sono i caratteri, non un commento. Il passo invece è testo della nota
  come ogni altro: link, tag, enfasi e formule restano suoi.
- Il testo di un messaggio non è testo della nota: non fa link né tag e non
  entra nel testo del blocco. In una cella di tabella una `|` del messaggio si
  scrive `\|`, come in tutta la cella.
- I commenti si leggono quando la sintassi `fub:comments` è accesa, la stessa
  dei commenti `%%…%%`.

### Dove si vedono

- **Ricerca**: `comment:parola` cerca nei messaggi, autore compreso;
  `content:` e la ricerca semplice non li vedono (il passo sì).
- **Resa**: il passo si legge come il resto del testo, i messaggi non si
  vedono. La resa di stampa li porta in un `<template class="comment-note">`
  inerte, che il browser non mostra.
- **Export HTML**: senza opzioni i messaggi non entrano nel file; con
  `{"comments": true}` ogni discussione diventa un rimando numerato dopo il
  passo e una nota in fondo alla pagina.
- **Pubblicazione**: il passo resta, i messaggi no.
- **Editor**: in Scrittura e in Lettura il passo ha il fondo del commento e
  segni e messaggi non si vedono; in Sorgente si vede tutto, colorato. Come si
  scrive, si cancella e si copia: [I commenti nel testo](../product/editor-comments.md).

### L'archivio dei risolti

«Risolvi» toglie i segni dal passo (il passo resta testo della nota) e
archivia la discussione in fondo alla nota, in commenti `%%…%%` di una riga:
la testa con la data della risoluzione e la citazione, poi un messaggio per
riga, com'era scritto.

```markdown
%%fub:risolto 2026-11-16 14:02: la conferma dei prestiti%%
%%> @Anna Bianchi 2026-11-08 17:40: Il Museo Rossi risponde entro venerdì.%%
%%> @Luca Ferri 2026-11-09 09:12: Confermato.%%
```

- Le righe dell'archivio stanno in un paragrafo solo in fondo alla nota,
  staccato dal testo da una riga vuota; una discussione risolta dopo si
  aggiunge in coda.
- Dentro una riga `%%` si scrive `%\%` (`%%%` è `%\%\%`), un `%` in fondo `%\`, e `{==`, `{>>`
  hanno la barra davanti; una barra in fondo (`C:\foto\`) ha uno spazio dopo:
  niente chiude il commento prima, né lo lascia aperto, né apre un commento
  vivo. Un messaggio va su una riga sola: un a capo diventa uno spazio.
- Una riga `%%> …%%` senza una testa prima non è archivio: resta un commento
  `%%` come gli altri.
- Obsidian e la Lettura di Fub non mostrano i commenti `%%`, e l'export e la
  pubblicazione li tolgono: l'archivio resta nel file, per chi lo vuole
  rileggere.

### I commenti `%%…%%`

Ciò che sta fra due `%%` è per chi scrive: resta nel file e non si vede in
Lettura, anteprima, stampa, export HTML e pagine pubblicate, qualunque cosa
contenga (tag, link, enfasi, codice, formule, un a capo).

- I due segni stanno nello stesso paragrafo, titolo o cella, e allo stesso
  livello: uno dentro un'enfasi e uno fuori non si accoppiano. Il titolo di un
  riquadro, una nota in riga e un testo alternativo sono testi a sé.
- `%%` dentro codice, formule o l'indirizzo di un link è testo. Un `%` scritto
  `\%` o con un'entità (`&#37;`) non fa mai parte di un segno. Un `%%` senza
  compagno resta com'è scritto e non nasconde niente («100%%»); `%%%%` anche.
- Il comando Commento nasconde tutta la scelta: ogni paragrafo, voce o cella ha
  i suoi segni, un commento già dentro si fonde in quello nuovo, un `%%` solo
  diventa `%\%`.
- I tag e i link dentro un commento restano della nota per la ricerca e il
  grafo, come prima.
- L'indirizzo di un titolo, dentro Fub, tiene il testo dei suoi commenti: i link
  già scritti a `#quel-titolo` continuano a funzionare. Nell'anteprima, nella
  stampa, nell'export e sul sito l'indirizzo si calcola senza, e i link fra le
  pagine pubblicate lo seguono.

### Ciò che la pubblicazione trattiene

- Una nota va sul sito solo con `publish: true`. `private` e `draft` la
  trattengono, comunque siano le maiuscole (`Private: true`), e vincono su
  `publish`.
- Se in una nota o in una scheda di lavagna resta un `%%` nel testo, fuori dal
  codice, il sito non si pubblica e il messaggio dice in quale. Vale anche per
  un `%%` solo: un commento che attraversa due paragrafi è fatto di due segni
  senza compagno, e Fub non può distinguerlo da «100%%». Si chiude il commento
  nel suo paragrafo, o si scrivono i due segni come codice, fra apici inversi.
- Il sito si ferma anche se fra due segni c'è un'enfasi, un link o una nota in
  riga con un `%%` solo dentro (`%%a **b%%** c%%`): i segni si accoppierebbero
  in un altro ordine, e una parola nascosta si vedrebbe.
- Lo stesso vale per un `%%` in una formula, nell'indirizzo di un link o di
  un'immagine, in un blocco HTML e, se è solo, nel titolo di un link: lì il
  commento si vedrebbe nella pagina o nella sua sorgente, o sposterebbe gli
  altri. Si toglie da lì, e il sito si pubblica.
- Una nota a piè di pagina richiamata solo da un commento non si pubblica.
- Un link a una nota che non è pubblica ferma il sito, e così un'immagine che la
  nota non nomina in `publish_assets` e il nome di un file non pubblico scritto
  nel testo: il messaggio dice in quale nota e che cosa. Un link a una sezione
  che non c'è porta alla pagina.
- Un'attività si pubblica con la sua casella come segno, ☐ o ☑: dal sito non si
  spunta.

Le modifiche suggerite di CriticMarkup (`{++ ++}`, `{-- --}`, `{~~ ~> ~~}`)
non sono una convenzione di Fub: restano testo.

## I tipi di nota

Un tipo di nota (Libro, Persona, Riunione) è una nota Markdown nella cartella
dei tipi: `Tipi/` di partenza, l'impostazione del vault `files.types-folder`
(Impostazioni › File) la sposta, e vuota spegne i tipi. Il nome del file è il
nome del tipo; il frontmatter dice com'è fatto, il corpo è il modello del
testo delle note nuove, con le variabili `{{…}}` dei template.

```markdown
---
icon: book
properties:
  autore: testo
  letto: casella
  generi: elenco
featured: [autore]
folder: Biblioteca
---
# {{title}}

Note di lettura.
```

- `properties`: le proprietà del tipo, una per riga col tipo di proprietà
  (il nome che Fub mostra, in italiano o in inglese: `testo`, `numero`,
  `casella`, `data`, `data e ora`, `elenco`, `etichette`, `selezione`, `stato`,
  `persone`, `relazione`, `url`; o l'id del registro, `date_time`); anche soltanto i nomi, `properties: [autore, anno]`.
  Una parola che Fub non conosce lascia la proprietà senza tipo.
- `featured`: le proprietà da tenere in vista; `icon`: l'icona del tipo, un'emoji
  o una figura (`book` o `fub:book`), letta come l'icona di una pagina;
  `folder`: dove nascono le note del tipo (un percorso del vault, senza `..`).
  Tutti i campi sono facoltativi.
- Il registro dei tipi di proprietà resta uno per vault: se il registro dice
  per una proprietà un tipo diverso da quello scritto nel tipo, vale il
  registro, e il pannello delle proprietà aperto sul tipo lo dice riga per
  riga.

Una nota dice il suo tipo con `tipo`, un link alla nota del tipo:

```markdown
---
tipo: "[[Tipi/Libro]]"
autore: Frank Herbert
letto: false
generi: []
---
```

- Fub scrive sempre il link col percorso nella cartella dei tipi
  (`[[Tipi/Libro]]`, `[[Tipi/Lavoro/Progetto]]`): è la forma che usano anche
  le relazioni verso un tipo (`Tipi/<Nome>`). Legge anche un link senza
  cartella o il nome in testo semplice (`tipo: Libro`), senza distinguere
  maiuscole e minuscole.
- `tipo` è una chiave comune anche fuori da Fub (`tipo: cliente` in Obsidian,
  `tipo: fornitore` nell'import da Notion o da un CSV). Un valore che non porta
  a nessun tipo e non nomina la cartella dei tipi (`cliente`, `[[Cliente]]`, un
  numero, un elenco) è una proprietà come le altre: la nota è senza tipo,
  nessun avviso, il file resta com'è. Solo un nome col percorso dei tipi
  (`"[[Tipi/Quadro]]"`, anche senza virgolette, o `Tipi/Quadro`) che non c'è
  più è un tipo perso, e la nota lo dice (`note_types::state_of`, in
  `crates/fub-features/src/note_types.rs`). Con i tipi spenti nessuna nota ha
  un tipo.
- Due tipi con lo stesso nome in sottocartelle diverse vanno nominati col
  percorso: il nome solo non sceglie, e la nota lo dice.
- «Nuova nota di un tipo» (`note.from_type`) scrive `tipo`, poi le proprietà
  del tipo vuote (`false` una casella, `[]` un elenco, le etichette, le
  persone o una relazione, niente le altre), poi il modello; la nota nasce nella cartella chiesta, se no in
  quella del tipo, se no alla radice.
- «Cambia il tipo della nota» (`note.type.set`) riscrive `tipo` e aggiunge in
  fondo al frontmatter le proprietà del tipo che mancano. Non toglie niente,
  né le proprietà del tipo di prima né i valori scritti, e si annulla in un
  passo.
- Un tipo che non c'è, che è di più o che non si legge (frontmatter rotto, un
  campo della forma sbagliata) lascia la nota com'è: il pannello delle
  proprietà dice che cosa non va, e i due comandi non scrivono niente.
- Rinominare o spostare un tipo da Fub aggiorna il `tipo` delle note scritto
  come link, come [ogni link di una proprietà](property-types.md#collegata-da).
  Quello in testo semplice (`tipo: Libro`) non è un link e resta com'è: la nota
  torna senza tipo finché `tipo` non nomina quello nuovo.

## Il promemoria di un compito

Accanto alla scadenza `📅` del plugin Tasks di Obsidian, un compito può
portare un promemoria: `⏰`, poi la data e, se si vuole, l'ora.

```markdown
- [ ] Chiamare Mario ⏰ 2026-11-13 09:30 📅 2026-11-14
- [ ] Pagare l'affitto ⏰ 2026-12-01
```

- La data è `AAAA-MM-GG` e deve esistere; l'ora è `HH:MM` dalle `00:00` alle
  `23:59`, separata dalla data da spazi. Senza ora suona alle **9:00**.
- Conta l'ultimo `⏰` del testo del compito. Una data o un'ora che non si
  leggono (`⏰ 2026-02-30`, `⏰ 2026-11-13 25:00`) fanno un promemoria che non
  suona.
- L'ora non ha fuso: è l'ora dell'orologio di chi legge la nota, quando la
  legge.
- È testo semplice, come la scadenza: il parser Markdown non lo tocca, Obsidian
  lo mostra così com'è, e Fub non riscrive mai la riga per suonarlo. La regola
  che lo legge è una sola, nel contratto (`task_reminder`), e cosa succede
  quando suona sta in [Compiti](../product/tasks-and-reminders.md#i-promemoria).

## Interruzione di pagina

Una riga `<!-- pagina -->` prima di un blocco fa cominciare quel blocco su
una pagina nuova, quando la nota si stampa o si esporta in PDF. La scrive il
gesto «Comincia qui una pagina nuova» dello spazio
[Esporta in PDF](../product/pdf-export.md#il-clic-sulla-pagina), e la si può
scrivere a mano.

```markdown
Fine del capitolo.

<!-- pagina -->
## Il capitolo dopo
```

- È un commento HTML, da solo sulla sua riga: gli spazi dentro e attorno
  non contano (`<!--pagina-->` vale), un commento che dice altro resta un
  commento. Il riconoscimento è uno solo, nel provider Markdown
  (`is_page_break`), con la sua copia nel client per la Scrittura.
- Gli altri programmi non lo mostrano. In Fub non si vede in Lettura né in
  Scrittura, salvo sulla riga del cursore, dove lo si può cancellare.
- Nella resa per la stampa e per il PDF diventa un segnaposto vuoto che
  volta pagina; altrove (a schermo, nel sito statico) non lascia niente.
  Vale sempre, anche con il separatore `---` che disegna la sua linea; due
  interruzioni di fila, o una in cima alla nota, non fanno pagine bianche.

## Le macro delle formule

Le macro di tutte le formule di un vault stanno nella nota `Formule/Macro.md`:
una nota normale, che si scrive come le altre e che Fub legge soltanto.

```markdown
# Macro

$$
\newcommand{\R}{\mathbb{R}}
\newcommand{\vect}[1]{\mathbf{#1}}
\DeclareMathOperator{\sgn}{sgn}
$$
```

- Valgono le righe `\newcommand`, `\renewcommand`, `\providecommand`,
  `\DeclareMathOperator` (anche `*`), `\def`, `\gdef`, `\edef`, `\xdef` e
  `\let`, dovunque stiano nella nota; metterle in un blocco `$$` le fa vedere
  anche lì. Il resto del testo non conta, e nemmeno una dichiarazione dopo un
  `%` sulla sua riga.
- Un nome che KaTeX conosce già (`\R`) si ridefinisce senza `\renewcommand`.
  Un `\renewcommand` di un nome che KaTeX non ha vale come `\newcommand`, e la
  forma con l'asterisco (`\newcommand*`) come quella senza.
  Gli argomenti facoltativi (`[2][a]`) non si leggono.
- Una dichiarazione che non si legge, scritta a metà o che chiama sé stessa
  senza fine si salta, con un avviso che dice la riga; le altre valgono. Oltre
  300 macro si usano le prime 300; una nota oltre 100 000 caratteri si ignora.
- Le formule restano scritte con i nomi delle macro: un altro programma che
  non legge questa nota le mostra col nome che non conosce.
