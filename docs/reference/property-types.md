# I tipi delle proprietà

> **Ambito:** il registro `properties.types` del vault, i tipi che dichiara,
> le opzioni di Selezione e Stato, il bersaglio delle Relazioni, il tipo
> Persone, la relazione
> inversa, il riepilogo di una Relazione nelle Basi e i comandi che scrivono
> il registro.
> **Fonti autorevoli:** `crates/fub-abi/src/model/property.rs`,
> `crates/fub-kernel/src/properties.rs`,
> `crates/fub-features/src/properties/commands.rs`,
> `crates/fub-features/src/properties/relation.rs`,
> `crates/fub-format-base/src/formula.rs`, `crates/fub-features/src/base.rs`.

Il valore di una proprietà resta nel frontmatter della nota. Il registro dei
tipi dice soltanto come leggerlo: quale editor mostrare, come filtrarlo, come
ordinarlo. Sta in `.fub/settings.json` sotto la chiave `properties.types`
(vedi [layout su disco](on-disk-layout.md)), è un'impostazione del vault e il
programma la può scrivere.

## La forma

```json
{
  "version": 1,
  "types": { "voto": "number", "fase": "status", "sito": "url" },
  "options": {
    "fase": [
      { "name": "Da fare", "color": "gray", "group": "todo" },
      { "name": "In corso", "color": "blue", "group": "doing" },
      { "name": "Fatto", "color": "green", "group": "done" }
    ]
  }
}
```

| Campo | Che cosa vale |
|---|---|
| `version` | `1`. Un'altra versione non si legge |
| `types` | per ogni chiave, il suo tipo |
| `options` | facoltativo: per ogni chiave, le opzioni di Selezione e Stato, nell'ordine in cui si mostrano |
| `targets` | facoltativo: per ogni chiave, il bersaglio di una Relazione (vedi [Le Relazioni](#le-relazioni)) |

Un registro senza opzioni né bersagli non scrive i campi `options` e
`targets`: si riscrive byte per byte com'era prima che esistessero.

## I tipi

| Tipo | Nome (it · en) | Il valore nel frontmatter | Che cosa diventa |
|---|---|---|---|
| `text` | Testo · Text | un testo | testo |
| `number` | Numero · Number | un numero, o un testo che è un numero | numero |
| `select` | Selezione · Select | un testo | il testo dell'opzione |
| `status` | Stato · Status | un testo | il testo dell'opzione, col suo gruppo |
| `checkbox` | Casella · Checkbox | `true`/`false`, anche scritti come testo | vero o falso |
| `date` | Data · Date | una data ISO, o nel formato che il vault dichiara | data senza ora |
| `date_time` | Data e ora · Date and time | una data con l'ora | data con l'ora |
| `list` | Elenco · List | una lista, o un testo solo | lista |
| `tags` | Etichette · Tags | una lista di testi, o un testo solo | lista di tag |
| `people` | Persone · People | una lista di `[[link]]` alle note delle persone, o un link solo | lista di link a note, come `relation` |
| `relation` | Relazione · Relation | una lista di `[[link]]`, o un link solo | lista di link a note |
| `url` | URL · URL | un testo | testo, così com'è scritto |

### I nomi dei tipi

Nel file e nel registro sta l'id (`select`, `date_time`); chi usa Fub vede
soltanto il nome, e un tipo ha **un nome solo** in tutta l'interfaccia: il
dialogo «Dichiara tipo proprietà» (un elenco di tipi, non un campo da
scrivere), l'esito del comando, l'avviso di un tipo in conflitto, il pannello
Proprietà, il menu Tipo della testata e il menu Tipo della colonna di una
Base. I nomi italiani sono quelli del prototipo approvato della cornice; i menu
li offrono nell'ordine della tabella.

La tavola è una sola, in `crates/fub-features/src/property_kinds.rs`
(`kind_name`). Il core la mette nei suoi cataloghi con le chiavi
`property.kind.<id>`; la shell la riceve generata in
`apps/client/src/i18n/catalog-{it,en}-tipi.ts`, con le stesse chiavi
(`UPDATE_MIRROR=1 cargo test -p fub-features --test ts_property_kinds`). Un
nome si cambia nella tavola e si rigenera; `property_kind_names.rs` e
`apps/client/src/i18n/property-kinds.test.ts` controllano ogni posto.

Un valore che non ha la forma del suo tipo resta com'è nel file e si mostra
come sorgente: niente si converte. Un valore YAML che non è un testo (`3`,
una lista, un oggetto) in un `select`, `status`, `url` o `text` non è un
testo. Scritti dal pannello, `3` o `true` in uno di questi tipi si salvano
come testo.

Una `date` si mostra nella lingua di Fub, non in quella del sistema: nel
pannello Proprietà dell'ispettore è `30/01/2027` in italiano e `01/30/2027`
in inglese; nella testata della nota è scritta per esteso («30 gennaio
2027») e nelle celle delle Basi in breve («30 gen 2027», senza l'anno
corrente). Il file riceve sempre il giorno ISO
(`2027-01-30`). Il campo del pannello capisce anche le date a parole come la
testata («venerdì», «20 marzo», `30/1/2027`, con le cifre nell'ordine della
lingua) e accanto ha il calendario; un testo che non è una data resta scritto
in rosso e la data di prima non cambia. Il campo è `apps/client/src/ui/date-field.ts`,
il `date_picker` delle viste.

Una `date_time`, nel pannello, si mostra allo stesso modo con l'ora della
testata: `30/01/2027 14:30` in italiano, `01/30/2027 02:30 PM` in inglese. Il
campo capisce il giorno e l'ora scritti nell'ordine della lingua (anche a
dodici ore) o a parole («venerdì alle 9»), un giorno solo (l'ora resta quella
di prima) o un'ora sola (il giorno resta quello di prima), e ha lo stesso
calendario, che cambia il giorno
e tiene l'ora. Il file riceve sempre la sua forma: lo stesso separatore (`T` o
spazio), i secondi finché l'ora e i minuti non cambiano, il fuso sempre
(`2027-01-30T14:30:15+02:00` diventa `2027-01-12T14:30:15+02:00` scegliendo il
12 sul calendario, `2027-01-30T16:00+02:00` scrivendo `16:00`). Il pannello la
manda come nodo `UiKind::Custom` di `ns` `fub.date_time`
(`fub_abi::ui::DATE_TIME_NS`, payload `{}`): il `fallback` è il campo di testo
con la forma del file, la sua etichetta e l'azione `set`, ed è ciò che vede
una shell che non conosce il `ns`.

Senza dichiarazione valgono le chiavi convenzionali: `tags` è `tags`;
`aliases`, `alias`, `cssclasses` e `cssclass` sono `list`.

## Le opzioni

Un'opzione ha tre campi:

| Campo | Che cosa vale |
|---|---|
| `name` | il testo che il frontmatter porta quando il valore è quest'opzione |
| `color` | facoltativo: uno dei nove colori, `gray`, `brown`, `orange`, `yellow`, `green`, `blue`, `purple`, `pink`, `red`. Sono i colori dei Blocchi; assente vale `gray` |
| `group` | facoltativo, solo per lo Stato: `todo` (Da fare), `doing` (In corso) o `done` (Fatto); assente vale `todo` |

Un valore di Selezione o di Stato è il testo dell'opzione, e la proiezione
(`PropertyTypes::option_match`) dice se il testo è il nome di un'opzione o
se è **fuori dalle opzioni**. Il confronto è esatto, carattere per carattere:
`Fatto ` con lo spazio in fondo è fuori. Un valore fuori dalle opzioni resta
testo, segnato. Nel pannello laterale delle proprietà una Selezione o uno Stato dentro
le opzioni è una tendina; fuori dalle opzioni resta un campo di testo.

Un colore o un gruppo che questo Fub non conosce si legge lo stesso: si
mostra grigio, o Da fare, e la parola resta nel file se il registro si
riscrive. Due opzioni con lo stesso nome, scritte a mano, si leggono: vale la
prima. Un campo che questo Fub non conosce, invece, rende illeggibile tutto
il registro.

### Nella testata della nota

Nelle proprietà in testa a una nota una Selezione o uno Stato si mostra come
pastiglia del colore della sua opzione (lo Stato col pallino). Il clic, o
Invio, apre l'elenco delle opzioni con una ricerca: lo Stato le divide in Da
fare, In corso e Fatto. Scrivere un nome che non c'è offre «Crea «nome»»:
l'opzione nasce nel registro con `property.option.set`, col primo colore
che le opzioni della chiave non hanno già (lo Stato in Da fare), e poi il
valore si scrive nella nota. Se il registro rifiuta (illeggibile, di una
versione futura), l'elenco lo dice e la nota resta com'è. Un valore fuori
dalle opzioni, anche dopo un'opzione rinominata nel registro, resta testo,
sottolineato e segnato «Fuori dalle opzioni».

Un Url che comincia con `http://` o `https://` è un link: il clic lo apre,
la matita accanto (o F2) lo modifica. Ogni altro testo resta un campo.

### Nella Bacheca di una Base

Una Bacheca raggruppata per una Selezione o uno Stato ha una corsia per ogni
opzione, anche vuota, nell'ordine del registro; lo Stato le mette nei tre
gruppi, Da fare, In corso, Fatto. Dopo vengono i valori fuori dalle opzioni,
come corsie di testo: solo queste si rinominano dalla Bacheca. Trascinare
una scheda in un'altra corsia, o Alt ← e Alt → sulla scheda, scrive il
valore nella nota con `note.property.set` e il valore letto come confronto:
se la nota è cambiata nel frattempo non si scrive niente. Dopo la scrittura
un avviso dice la nota, la proprietà e il valore, «con la revisione letta».
Una corsia aggiunta dalla Bacheca è un'opzione nuova del registro. Il
registro si rilegge quando cambia (`setting_changed` di `properties.types`).

### Nella tabella di una Base

Nella Tabella la cella di una Selezione o di uno Stato è la pastiglia del
colore della sua opzione, come nella testata della nota; una cella vuota
dice «Vuoto». Il clic apre il menu delle opzioni nell'ordine della Bacheca,
ognuna col pallino del suo colore e la spunta su quella di adesso. La scelta
scrive il valore nella nota con `note.property.set` e il valore letto come
confronto, e un avviso dice «Scritto in «nota»: proprietà: valore.». Se la
nota è cambiata nel frattempo non si scrive niente e la pastiglia resta. In
sola lettura la pastiglia si vede e non apre il menu. Una colonna che il
registro non dichiara, o un valore che non è un testo, resta un campo. Il
codice è `apps/client/src/editors/base/choice-cell.ts`.

Le note che legano la riga con una Relazione sono la colonna di sola lettura
`linked_from.<chiave>` ([La colonna «Collegata da»](../product/bases-linked-from.md)).

## Le Relazioni

Una Relazione lega una nota ad altre: il valore è una lista di link,
`libri: ["[[Dune]]", "[[Fondazione]]"]`, e un link solo (`"[[Dune]]"`) è una
lista di uno. Una voce che non è un `[[link]]` resta testo (un link rotto a
parole) e non diventa una data; una voce che non è un testo resta com'è nel
file.

### Il bersaglio

Il registro può dire fra quali note si sceglie il valore, con una parola per
chiave in `targets`:

```json
{
  "version": 1,
  "types": { "autori": "relation", "libri": "relation" },
  "targets": { "autori": "[[Tipi/Persona]]", "libri": "Libri" }
}
```

| Parola | Bersaglio |
|---|---|
| `[[Tipi/Persona]]` | le note di un tipo: la pagina del tipo è quella del link |
| `Libri`, `Libri/` | le note della cartella e delle sue sottocartelle |

Senza bersaglio vale ogni nota. Il bersaglio restringe la scelta
nell'editor, non il valore: un link già scritto a una nota fuori dal
bersaglio resta un link. Una parola che non si legge (vuota, `[[]]`, una
cartella con `..`) vale ogni nota e resta nel file com'è; un bersaglio che
non è una parola (un oggetto) rende illeggibile il registro.

### Nell'editor

Nella testata della nota una Relazione mostra i nomi delle note legate
(`[[Libri/Dune]]` si legge «Dune», l'alias se c'è); un clic sul nome apre la
nota (Alt+Invio la prima), un clic altrove apre il riquadro. Il riquadro
cerca per nome fra le note del bersaglio (20 al più; per un tipo, fra le
prime 200 con la chiave `tipo`), lega o slega con un clic o con Invio, e
«Crea …» fa una nota nuova col nome scritto: dal modello del tipo
(`note.from_type`) o nella cartella del bersaglio. Le note legate restano in
cima, spuntate; il valore resta un link solo se era un link solo. Un link
scritto da solo come testo (`tipo: "[[Tipi/Libro]]"`) si mostra come una
Relazione anche senza tipo nel registro. In sola lettura il nome apre la
nota e niente si scrive.

### Persone

Il tipo `people` (Persone) è una Relazione con le persone del vault: il
valore si scrive e si legge come quello di una Relazione,
`persone: ["[[Persone/Anna Bianchi]]", "[[Persone/Luca Ferri]]"]`, e un link
solo è una lista di uno. Un numero o un sì/no non virgolettati non sono una
persona: la riga resta testo, segnata. Non ha bersaglio nel registro: le
persone sono le note della cartella delle persone (`files.people-folder`, di
norma `Persone`), la stessa sorgente della menzione `@` nel testo, e la
scelta segue un cambio di quella cartella. `property.target.set` su una
chiave Persone si rifiuta (`bad_args`).

Nella testata ogni persona è una pastiglia con le iniziali e il nome.
Il riquadro cerca fra le persone («Cerca una persona…»), mette o toglie con
un clic, Invio o Spazio (più persone insieme), e scrive il link per percorso
senza estensione (`[[Persone/Anna Bianchi]]`). Un nome che la ricerca non
trova crea la nota nella cartella delle persone, come `@`; senza cartella
diventa solo un link. Nel menu «Tipo» della proprietà e della colonna di una
Base, Persone sta subito prima della Relazione. Rinominare una persona
riscrive i suoi link nella proprietà come per ogni Relazione (sotto), e
«Collegata da» della persona mostra le note che la nominano.

Rinominare o spostare una nota legata (`note.rename`, `note.move` per più
note in una cartella, `folder.rename` per le voci di una cartella, e
`vault.archive` che la sposta nell'archivio)
riscrive anche i link delle proprietà che la
nominano: un link solo, una lista di link, o un testo che è soltanto un
`[[…]]`, in qualunque chiave. I link del frontmatter non sono link del
corpo, quindi non li riscrive la rinomina del kernel: li cerca il comando
prima di rinominare, col nome vecchio, con la foglia `fub:property-link`
(sotto), e li riscrive dopo (`fub_features::commands::relink`). Le regole sono quelle dei link del
corpo: si riscrive un link che arrivava per nome o per percorso, mai per
alias; il nome resta un nome e il percorso un percorso, col percorso se il
nome nuovo è ambiguo; cambia soltanto la pagina dentro `[[…]]` (titolo,
blocco, testo mostrato, virgolette e resto dello YAML restano). Si riscrive
esattamente ciò che l'indice conta come link: un `[[…]]` dentro altro testo,
in un commento YAML o in una chiave resta com'è, e un `[[` letterale non
chiuso non nasconde il link che lo segue. Vale
anche per un link sulla riga sotto la chiave, e per uno scritto con gli escape
dello YAML (`''` fra apici, `\"` o `\u00e0` fra virgolette): la pagina si legge e
si riscrive come la vuole quella scrittura. Ogni nota si scrive con la sua
revisione, nello stesso annullamento della rinomina. Un link che non si può
scrivere resta col nome vecchio senza trattenere gli altri della stessa nota:
succede se la nota è cambiata nel frattempo, se il nome nuovo ha caratteri che
in una proprietà cambierebbero il link (`|`, `#`, `[`…), o se il link sta in una
forma che Fub non riscrive (una pagina spezzata su due righe). La rinomina
riesce, e l'esito nomina ogni nota così una volta, col motivo (in `partial`, o
nell'avviso di `folder.rename`), che
l'app mostra come un avviso di guasto. Un'archiviazione
interrotta dopo lo spostamento, ripresa al lancio seguente, cerca i link
di proprietà rimasti al percorso vecchio e li riscrive allo stesso modo
(una nota già riscritta non cambia due volte).

### Collegata da

La relazione inversa di una nota sono le note che la legano con una
Relazione (`fub_features::properties::linked_from`), e non scrive niente in
nessuna nota. Contano solo le chiavi dichiarate `relation` o `people`; un link rotto
non lega; una nota che lega sé stessa compare fra chi la lega.

La testata della nota la mostra in fondo alle proprietà, una riga per
chiave nell'ordine del registro: «Collegata da · libri» e i nomi delle note,
al più 20 nell'ordine dell'indice (per id), poi «e altre N» come testo. La
riga è di sola lettura anche in Scrittura; il clic su un nome apre la nota.
Non entra in «Altre N proprietà», e nella sezione nascosta (`hidden`) si
vede quando la si apre. Si chiedono al più 32 chiavi Relazione; le altre
restano nel pannello Collegamenti. La legge la gemella client
`apps/client/src/state/relation-linkers.ts` (`relationKeys`,
`readRelationLinkers`), che fa le stesse domande da `query_index` perché i
dati passano da lì e non da un comando; le due regole si nominano nei
commenti e hanno ognuna i suoi test. Si rilegge al segnale `documents`, a
un `document_changed` di qualunque nota che tocca i link o una chiave
Relazione (o senza `changes`), a un lotto chiuso e a una nota tolta o
rinominata, raccolti in 150 ms: mai per battuta, perché quegli eventi
seguono un salvataggio. Senza indice (all'apertura, durante una scansione)
la domanda risponde `unserved`: il gruppo resta vuoto, la riga non c'è e
torna al segnale `documents`.

### I link nelle proprietà, all'indice

Un link della proprietà è una stringa che è soltanto un `[[…]]`, come valore
o come voce di un elenco, in qualunque chiave e con qualunque tipo
dichiarato (`fub_abi::rules::properties::links`); un `[[…]]` dentro altro
testo no. Il grafo dei link del kernel li risolve con le regole dei wikilink
(nome, percorso anche parziale, alias, con `#Titolo` o `^blocco` che non
cambiano la nota) e li tiene in archi suoi, separati da backlink e uscenti
del corpo, aggiornati a ogni scrittura come gli altri. Un allegato
(`fonte: "[[contratto.pdf]]"`) non è un nodo del grafo: la foglia lo risolve
al momento della domanda come i link del corpo, con la cartella degli
allegati, e così la rinomina dell'allegato riscrive anche le proprietà. Una
nota tornata dal cestino rientra negli archi da sola, perché il grafo
risolve di nuovo i link che la nominano. I controlli di salute contano
questi link come quelli del corpo: una nota nominata solo in una proprietà
non è orfana, una che nomina solo in una proprietà non è un vicolo cieco,
un allegato nominato in una proprietà è usato, e un link di proprietà che
non porta a niente è fra i link rotti, senza span e con la destinazione
scritta come `detail`. Il filtro «orfane» del grafo usa la stessa regola.

`query_index` li chiede con la foglia custom `fub:property-link` dentro
una domanda `documents`:

```json
{"kind": "custom", "ns": "fub:property-link",
 "predicate": {"targets": ["Progetti/Scorte.md"], "key": "progetto"}}
```

Risponde le note che nominano uno dei `targets` in un link di proprietà,
nella sola `key` se c'è (assente = ogni chiave); la nota che nomina sé
stessa compare, un link rotto no, un payload diverso è `bad_args`. Il costo
cresce coi link che arrivano ai bersagli, non col vault. È custom e non un
caso nuovo di `query-predicate` perché da `0.2.0` la WIT non prende casi
nuovi (ADR 0238), e così la foglia arriva anche ai plugin già compilati.
«Collegata da» è questa foglia, una domanda per ogni chiave dichiarata Relazione o Persone,
sia in `fub_features::properties::linked_from` sia nella riga della testata
(`state/relation-linkers.ts`). La colonna `linked_from.<chiave>` di una Base
dà la stessa risposta senza la foglia: `derive` rovescia le note legate che
riceve per i riepiloghi (`fub_features::base::linked`), fra le righe della
Base; un test confronta le due strade.
Il pannello Collegamenti la mostra nella sezione «Dalle proprietà»
(`fub_features::backlinks::property_links`): ogni nota che nomina quella
aperta in una proprietà, di qualunque chiave, con le chiavi accanto.

### Il riepilogo in una Base

Una formula della Base riepiloga una proprietà delle note legate:

```yaml
formulas:
  - {name: pagine, expression: 'rollup(prop.libri, "sum", "pagine")'}
  - {name: quanti, expression: 'rollup(libri, "count")'}
```

| Argomento | Che cosa vale |
|---|---|
| primo | la Relazione, scritta come proprietà (`prop.libri` o `libri`) |
| secondo | `count`, `sum`, `average`, `min` o `max`, scritto come testo |
| terzo | la proprietà delle note legate, scritta come testo; non serve per `count` |

`count` conta le note legate trovate: un link rotto e una voce che non è un
link non contano, due link alla stessa nota sono una nota, una nota che
lega sé stessa conta come le altre. `sum` e `average` vogliono numeri,
`min` e `max` numeri o date: un valore pieno di un'altra specie è
`#VALUE!`. Senza valori pieni il risultato è vuoto, il conteggio zero. Il
riepilogo legge le proprietà delle note legate come sono scritte, mai le
loro formule o i loro riepiloghi: un giro di relazioni si ferma al primo
livello.

Il calcolo è nel core (`fub.base`). Il `plan` dice in `relations` le
Relazioni da risolvere (anche le chiavi delle colonne `linked_from.<chiave>`) e in `linked_props` le proprietà delle note legate da
chiedere; il `derive` riceve le note legate in `linked`, una per pagina di
link risolta, `{target, folder, doc, props}`. Un link si risolve dal punto di
vista della riga che lo scrive: lo stesso `[[Indice]]` o `./nota.md` in due
cartelle può portare a due note. La superficie chiede una risoluzione per
(cartella della riga, pagina) e manda la cartella in `folder` (`""` la
radice); `derive` dà a ogni riga le note della sua cartella. Una voce senza
`folder` vale per tutte le righe. Una pagina che non risolve non si
manda ed è un link rotto. Una formula che non dice per scritto la Relazione,
il riepilogo o la proprietà non si legge (`#PARSE!`).

Il menu della colonna di una Relazione scrive questi riepiloghi nel piede
(`summaries` della vista, con `expression` e `name`), non come colonne
`formulas`: nessuna porta scrive le formule. Il piede mette insieme le righe
(somma per `count` e `sum`, media, minimo, massimo). Una colonna per riga si
scrive a mano in `formulas`.

## Quando il registro non si legge

Un registro di una versione futura, con un campo sconosciuto o rotto non si
legge: Fub usa le chiavi convenzionali e **non lo riscrive mai**. I comandi
che scrivono nel registro (`property.type.set`, `property.key.rename`,
`property.option.set`, `property.target.set`, `property.types.restore`) si
rifiutano e lo lasciano com'è. Un Fub più vecchio che trova `options`,
`targets` o i tipi `relation` o `people` nel registro fa lo stesso: per lui
il campo o il tipo è sconosciuto. Non si perde niente: i valori restano nel
frontmatter, il testo del registro resta in `.fub/settings.json` così
com'è, e il Fub nuovo lo rilegge intero.

## I comandi

| Comando | Che cosa fa |
|---|---|
| `property.type.set` | dichiara il tipo di una chiave; le opzioni restano |
| `property.key.rename` | rinomina la chiave nelle note; il tipo, le opzioni e il bersaglio passano alla chiave nuova, se non ne ha già |
| `property.option.set` | aggiunge, rinomina, colora e raggruppa un'opzione |
| `property.target.set` | dice o toglie il bersaglio di una Relazione |
| `property.types.restore` | rimette il registro a un testo di prima: è l'annullo delle opzioni e del bersaglio, e con `key` quello di una rinomina |

`property.option.set` prende:

| Parametro | Che cosa vale |
|---|---|
| `key` | la chiave, dichiarata `select` o `status` |
| `option` | il nome dell'opzione; se non c'è, si aggiunge in fondo |
| `name` | facoltativo: il nome nuovo dell'opzione |
| `color` | facoltativo: uno dei nove colori |
| `group` | facoltativo, solo per lo Stato: `todo`, `doing`, `done` |
| `expected` | facoltativo: il testo del registro che si è letto |

Rinominare un'opzione non cambia le note: i valori scritti col nome vecchio
restano fuori dalle opzioni. Gli errori hanno un tipo:

| Caso | Errore |
|---|---|
| la chiave non è `select` né `status`; il gruppo su una Selezione; un nome vuoto; un colore o un gruppo sconosciuto; un registro illeggibile | `bad_args` |
| `expected` diverso dal registro di adesso; un nome nuovo che un'altra opzione ha già | `conflict` |
| `name` su un'opzione che non c'è | `not_found` |

Lo stesso gesto due volte non scrive la seconda volta e non ha annullo. Ogni
scrittura ha un annullo: `property.types.restore` col testo di prima e il
testo che la scrittura ha lasciato. Rimette il testo di prima byte per byte,
e solo se il registro vale ancora il testo lasciato: un registro cambiato nel
frattempo non si sovrascrive (`conflict`). Con `key`, di un registro cambiato
rimette la sola voce di quella chiave (tipo, opzioni, bersaglio), se è ancora
quella lasciata; se no non tocca niente, e non è un errore. Un testo illeggibile
non entra nel registro da qui.

## Il mirror

`PropertyType`, `PropertyColor` e `StatusGroup` attraversano l'IPC come
stringhe `snake_case`, nel mirror generato
`apps/client/src/host/enums.generated.ts`
(`UPDATE_MIRROR=1 cargo test -p fub-abi --test ts_enums`). Il registro non
passa dalla WIT.
