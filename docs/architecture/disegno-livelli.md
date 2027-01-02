# I livelli del motore nel Completo

> **Domanda:** come un livello di Fub e i comandi sui livelli, sulla selezione
> per carattere e sul livello corrente passano dal motore vettoriale al file?
> **Fonti autorevoli:** `crates/fub-disegno/src/differenza.rs` (e `differenza_livelli.rs`),
> `crates/fub-disegno/src/famiglie/`, `apps/client/src/editors/spatial/completo/`.
> **Decisioni:** [ADR 0250](../decisions/0250-il-disegno-completo-sul-motore.md),
> [ADR 0239](../decisions/0239-il-disegno-sul-motore-vettoriale.md).

Questa pagina continua [Il disegno completo](disegno-completo.md): lì il
percorso di un comando, la mappa, l'indice e il disco; qui i livelli.

Nel motore un livello di Fub si chiama col suo id, perché la mappa lega per
nome; il nome che si vede resta `fub:layer`, e `document.inspect` dà l'id.
Per la differenza (`crates/fub-disegno/src/differenza.rs`) un livello
rinominato è il `set` di `fub:layer`, l'occhio `display`, il lucchetto
`fub:locked`. Un livello nuovo in cima al documento del motore è l'`add` di
`<g id="l…" fub:layer="Livello N">` vuoto nella radice, al suo posto fra i
livelli (in fondo se va sopra tutti, se no dopo il livello che ha sotto), con
`fub:locked` e `display` se nasce bloccato o nascosto; il nome di serie è il
primo «Livello N» libero. Un nome vuoto, oltre 80 caratteri o con caratteri di
controllo è un errore `BadArgs` prima del motore, e la differenza lo rifiuta
di nuovo. Il colore, il modello, la stampa, l'anteprima e le immagini attenuate
di un livello non hanno un attributo nel formato: `Unsupported`, e le finestre
di Nuovo livello e Opzioni livello chiedono solo nome, occhio e lucchetto. Gli
elementi fuori da ogni livello stanno in un livello del motore senza elemento
nel file, che non si rinomina, non si nasconde e non si elimina (`Unmapped`);
un livello nuovo sotto di lui non ha un posto da scrivere (`Unsupported`).

Unire (`layer.merge`) e invertire (`layer.reverse`) vogliono almeno due righe,
e unire vuole livelli, non oggetti; invertire vuole righe dello stesso livello
o gruppo. Un argomento così è `BadArgs` col perché in italiano, prima del motore;
un livello bloccato si rifiuta (`Locked`). Il livello nel cui nome cade l'unione
è l'ultimo elencato in `ids`. Seleziona grafica (`layer.selectAll`) sceglie
l'arte visibile e sbloccata del livello, e con un livello bloccato non sceglie
niente (`Empty`). Nascondi altri e Blocca altri (`layer.hideOthers`,
`layer.lockOthers`) tengono i livelli di primo livello della selezione: Fub li
calcola e li passa al motore come `ids`; senza scelta né righe la voce è spenta
col suo perché e il comando rifiuta `Empty`.

Unire e appiattire non cambiano il disegno, anche quando un livello ha un aspetto
suo: opacità, fusione, isolamento, filtro, maschera, ritaglio, `transform` od
occhio chiuso. Il motore terrebbe solo gli oggetti; Fub
(`famiglie/livelli_uniti.rs`) tiene il livello unito come gruppo: nel file è lo
stesso `<g>`, con lo stesso id, senza `fub:layer`, e i suoi sottolivelli
diventano gruppi con lui. Se l'aspetto è del livello che prende gli altri, anche
lui diventa un gruppo, dentro un livello nuovo col suo nome. Un livello senza
aspetto dà i suoi oggetti da soli. Si rifiutano due casi: un livello con un
aspetto che sta attorno a uno solo dei livelli uniti (`BadArgs` col perché) e un
livello che si vede unito a uno nascosto (`Hidden`).

Duplica livello (`layer.duplicate`) copia le righe di `ids`: la copia va subito
sopra l'originale, come livello del file, col nome «… copia» e i suoi oggetti
(`differenza_livelli.rs`, `livello_nuovo`). Anche un livello bloccato si copia: la copia
nasce sbloccata, prende gli oggetti e si blocca con un `set` alla fine, perché
la scena non mette niente in un livello bloccato; per la stessa ragione una riga
che sta dentro un livello o un gruppo bloccato non si duplica (`Locked`). Sposta righe (`layer.move`,
`ids`, `target`, `place` sopra, sotto o dentro, `copy`) e Riordina
(`node.move`) spostano righe nella scena; come in VectorCraft un livello o un
gruppo bloccato non prende niente e una riga non va dentro se stessa
(`Unsupported`); in più una riga bloccata non si sposta, la sua copia sì.
Appiattisci (`layer.flatten`, `id`) porta tutto nel livello della riga data e
scarta i livelli nascosti; un livello nascosto non prende niente (`Hidden`) e un
livello bloccato ferma il comando (`Locked`). Quando il motore tiene i livelli del
file dentro un livello suo, perché uno ha un aspetto o qualcosa sta fuori da ogni
livello, Fub dà gli stessi passi coi livelli del file: toglie i nascosti e unisce
gli altri. Seleziona per colore
(`select.color`) vuole `fill`, `stroke` o tutti e due, controllati in italiano
prima del motore (`BadArgs`). Senza righe questi comandi non partono (`Empty`):
il motore prenderebbe il suo livello corrente, che non è quello del client.
Nuovo livello (`layer.new`) riceve quello corrente nel `value` (`layer`) e nasce
subito sopra; senza, o se non c'è più, sopra tutti. Il client, se il livello
corrente non ha un id, lo crea da sé.
Nuovo sottolivello (`layer.newSublayer`, `parent`, `bottom`, `name`) mette un
livello vuoto in cima al livello `parent` (in fondo con `bottom`), un
sottolivello del formato (ADR 0251); senza `parent` il comando rifiuta `Empty`,
un `parent` che non è un livello `Unsupported`, uno bloccato `Locked`. Raccogli
in un nuovo livello (`layer.collectInNew`) prende le righe di `ids` o, senza,
gli oggetti scelti, e le mette in un livello nuovo accanto alla più alta: alla
radice se stanno alla radice, altrimenti un sottolivello del loro livello. Il
nome libero «Livello N» lo dà la mappa (`famiglie/livelli.rs`,
`nome_della_raccolta`); `differenza_livelli.rs` scrive il livello nuovo con un `add` e
vi sposta gli oggetti di prima con `move`, e rifiuta un livello nuovo che mescola
oggetti di prima e oggetti nuovi. Crea o rilascia maschera di ritaglio del
livello (`layer.clippingMask.toggle`) prende la riga `id`, un livello o un
gruppo, o senza riga il gruppo scelto da solo: il suo oggetto più alto, un
tracciato, diventa la forma che ritaglia il resto. Nel file la forma esce ed
entra in un `clipPath` privato della `fub-defs`, nelle coordinate del
contenitore, e il contenitore riceve `clip-path` con un `set`; di nuovo, la
forma torna il primo oggetto, senza colore, e il `clipPath` se ne va
(`differenza_ritagli.rs`, `ritaglio_messo` e `ritaglio_tolto`). Un contenitore
vuoto rifiuta `Empty`; uno con in cima un gruppo, un'immagine o un testo
`Unsupported`; uno bloccato `Locked` (`famiglie/livelli.rs`,
`livello_che_ritaglia`). Duplica livello di un livello che ritaglia scrive la
copia con un `clipPath` privato suo, con la copia della forma
(`ritaglio_del_livello_nuovo`), come in VectorCraft. Il `clipPath` tiene soltanto
la geometria della forma: spostarla o cambiarne i punti riscrive quella, mentre
opacità, colore, visibilità o blocco non hanno un posto lì. In un gruppo fanno
riscrivere la maschera intera con la sua [ricetta](disegno.md#la-ricetta), che li
tiene ([Un gruppo riscritto intero](disegno-strumenti.md#un-gruppo-riscritto-intero)); in un livello, che non ha ricetta, il
comando rifiuta `Unsupported` (`forma_del_ritaglio`). Nel client la voce sta nel
menu dei livelli, con «Crea» o «Rilascia» secondo il `clip-path` del livello,
spenta su un livello vuoto o bloccato; con un gruppo scelto da solo la voce è
del gruppo, come in VectorCraft, spenta su un gruppo vuoto. Imposta livello corrente e Individua oggetto sono del
client.

Il livello corrente sta nel client, nella sessione del documento
(`apps/client/src/editors/spatial/livello-corrente.ts`): una cella per
`DocumentSession`, per chiave del livello (id di Fub, o `@posto` col testo in cui
vale), condivisa dagli editor sullo stesso documento e mai scritta nel file né
nella sessione del motore, che `Banco::ripristina` rifà a ogni comando. Un
livello senza id si ritrova in un testo nuovo con la regola della selezione
(`tools/editor/follow-layer.ts`,
[la scelta segue i suoi oggetti](disegno-strumenti.md)): lui o nessuno. Un
livello sparito o che non si riconosce non svuota la cella: finché manca si usa
il più alto né nascosto né bloccato. Un menu o una finestra aperti ricordano il
loro livello allo stesso modo e, se non c'è più, non cambiano niente e lo dicono
(`draw.layer.gone`).

Il motore conosce i livelli solo per id. Se quello corrente non ne ha uno e non è
quello in cui il motore disegnerebbe da sé, le forme che Fub sa fare si disegnano
senza motore e gli danno un id nello stesso passo; agli strumenti e ai comandi
che vogliono il motore l'editor dà un **id provvisorio**
(`motore/livello-provvisorio.ts`), che viaggia come quello di ogni altro livello
e che solo due punti risolvono:

- la sessione, prima della richiesta, manda al motore il testo con quell'id
  (`preparaLivello`); la copia torna al testo del documento con la richiesta dopo
  che non lo porta, o col cambio dopo;
- il passo dell'editor scrive l'id nel file insieme alle operazioni che lo
  nominano (`scriviOps`). Un rifiuto, o un'anteprima, non scrive niente.

Se fra i due il documento cambia, il livello si ritrova con la regola di sopra:
se intanto ha preso un id vale quello, se non c'è più non si scrive niente e lo
si dice. Un tracciato a più clic tiene il livello con cui è cominciato. In un
livello senza id nascosto, bloccato o schiacciato il gesto non parte, e
l'annuncio dice perché.

Sposta sul livello corrente (`object.arrange.sendToCurrentLayer`, famiglia
`nucleo`) riceve l'id nel `value` (`layer`); il ponte lo toglie prima del motore
(`famiglie/nucleo.rs`), lo risolve sui livelli della copia e lo mette come
livello attivo del documento del motore. Un id che non c'è, o nessuno, vale il
livello più alto libero; il livello nascosto è `Hidden`, quello bloccato
`Locked`, un id che non è testo `BadArgs`; senza livelli di Fub gli oggetti
vanno in cima alla radice.

La carta (`fub-paper`) resta fuori dalla copia del motore quando gli altri figli
della radice sono tutti livelli di Fub (`src/apertura.rs`): così il motore apre
i livelli di Fub come suoi livelli di primo livello, e Oggetto › Nascondi e
Blocca (sopra, altri livelli) lavorano per livello. La carta non conta come
perdita, una scelta che la nomina è bloccata (`Locked`), e un livello portato in
fondo si scrive subito dopo di lei (`after: fub-paper`), mai sotto. Con un
oggetto fuori dai livelli la carta resta nella copia, dentro il livello del
motore senza elemento nel file, come prima. Il file non cambia: la carta resta
il primo figlio della radice.

Nel client la scheda Livelli del Completo è l'albero nativo
(`apps/client/src/editors/spatial/tools/objects.ts`): l'occhio, il lucchetto,
il nome, Nuovo livello ed Elimina livello chiedono a
`apps/client/src/editors/spatial/completo/livelli-porta.ts`, che legge
`document.inspect`, lega l'id della scena all'id del motore
(`completo/livelli-modello.ts`) e manda `disegno.layer.setProps`, `new` o
`delete` con quegli `ids`. Le operazioni che tornano passano dal commit di
sempre. Quando la porta risponde `nativo` (motore assente, famiglia non pronta,
livello che il motore non conosce) l'editor scrive le stesse operazioni da sé;
un livello bloccato si ferma prima, col motivo `draw.livelli.bloccato`.
Col motore, la scheda ha in testa il bottone «Menu dei livelli» (il menu del
pannello Livelli di VectorCraft: nel Completo la riga delle opzioni non ha il
pulsante dei livelli), con quattro voci in più: Duplica, Nuovo sottolivello (nel
livello corrente), Raccogli in un nuovo livello (gli oggetti scelti; spenta
senza scelta) e Appiattisci, che mandano `disegno.layer.duplicate`,
`newSublayer`, `collectInNew` e `flatten`. Il livello corrente resta un livello
della radice (`rootLayers` in `tools/layers.ts`): i sottolivelli stanno
nell'albero, e scegliere un oggetto in un sottolivello sceglie il livello della
radice che lo contiene. Queste voci non hanno una strada
nativa: senza motore non partono, e lo dicono (`draw.livelli.senzaMotore`). Lo
spostamento delle righe della scheda resta nativo: `layer.move` e `node.move`
sono comandi del motore, ma la scheda non li chiama ancora.
L'albero si rifà dalla scena dopo ogni commit, quindi non serve un aggancio in
più per sapere che il motore ha cambiato il documento.

Seleziona testo per font (`select.font`) sceglie i testi che hanno il carattere,
e lo stile se c'è, in una delle loro parti (anche dentro un gruppo), fra quelli
visibili e sbloccati: la selezione di prima non conta, e il comando non cambia il
file. Un carattere che nel disegno non c'è, o c'è solo su testi nascosti o
bloccati, è un `BadArgs` col perché in italiano, prima del motore. Le opzioni
della modifica globale (`select.globalEditOptions`) cambiano la sessione del
motore e non il file: rispondono con una lettura, le opzioni e il conteggio di
ciò che Avvia prenderebbe (la stessa regola di appartenenza del motore), e
restano nella sessione finché il disegno è aperto. Avvia la modifica globale
(`select.globalEdit`) non è ancora nel Completo: il suo stato sta nel documento
del motore, che Fub ricrea a ogni comando, e la causa è nella mappa.
