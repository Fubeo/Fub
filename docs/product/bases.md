# Basi (file `.base`)

Una Base è un file `.base`, testo YAML che si scrive anche a mano, e mostra le
note del vault come tabella, schede, elenco, bacheca, mappa, calendario o linea
del tempo. Fub lo cambia solo nelle righe che un comando tocca.

```mermaid
flowchart LR
    NOTE["note del vault"] --> FILTRI["filtri e colonne"]
    FILE[".base"] --> FILTRI
    FILTRI --> VISTA["vista: tabella, schede, elenco, bacheca, mappa, calendario, linea del tempo"]
    COMANDO["comando base.view.*"] --> FILE
```

Le proprietà restano nelle note; il file `.base` dice quali note vedere e come
mostrarle, escludendo sempre i `.base`, i `.fubann` dei PDF e la nota che la
incorpora (`derive`, `crates/fub-features/src/base.rs`).

## Che cosa contiene un file

| Chiave | A che serve |
|---|---|
| `version` | la versione del formato: esiste solo la `1`. Un numero diverso non si legge |
| `filters` | il filtro del file intero, che vale per tutte le viste |
| `formulas` | formule con nome, da usare nelle colonne e nei filtri |
| `properties` | nomi da mostrare per le proprietà (`key`, `display_name`) |
| `views` | la lista delle viste, una per voce |

Le chiavi che Fub non conosce restano nel file e non vengono interpretate.

## Le viste

Ogni voce di `views` ha una chiave `name` (obbligatoria, unica nel file) e una
chiave `type`, che è una fra `table`, `cards`, `list`, `kanban`, `map`,
`calendar` e `timeline`. Un `type` che Fub non conosce rende il file illeggibile
come Base. La Base le disegna tutte e sette. Le altre chiavi sono facoltative:

| Chiave | A che serve |
|---|---|
| `order` | le colonne da mostrare, in ordine |
| `filters` | il filtro di questa vista, che si somma a quello del file |
| `sort` | l'ordinamento: una lista di `key` con `descending` |
| `group` | il raggruppamento, con una `key` |
| `summaries` | i riepiloghi (conteggio, somma, media, minimo, massimo…) |
| `limit` | quante righe al massimo, da 1 a 10000 |
| `search` | un testo da cercare fra i valori delle righe |
| `map` | le coordinate e il fornitore dei tasselli, per [la vista mappa](bases-map.md) |
| `fub` | il blocco di Fub per il calendario e la linea del tempo (vedi sotto) |

## Calendario e linea del tempo

Il calendario mostra le note nel giorno di una proprietà data, e si sposta
una nota trascinandola su un altro giorno ([Il calendario della Base](bases-calendar.md)).
La linea del tempo mostra ogni nota come una barra fra la proprietà d'inizio e
quella di fine, o come un punto se manca la fine, e la barra si trascina per
spostare le date ([La linea del tempo della Base](bases-timeline.md)). Tutte e
due leggono le proprietà delle note; le chiavi che dicono quali sono stanno nel
blocco `fub:` della vista:

| Chiave in `fub` | Vista | A che serve |
|---|---|---|
| `date` | calendario | la proprietà della data |
| `start` | linea del tempo | la proprietà d'inizio |
| `end` | linea del tempo | la proprietà di fine, facoltativa |

Il nome della proprietà si scrive con o senza il prefisso `prop.` (`due` e
`prop.due` sono la stessa cosa). Solo le proprietà contano: `file.*` e le
formule non sono date del calendario. Una vista senza la sua chiave si
legge, e il piano dice che la chiave manca (`date_key` o `start_key` vuoti).

**La forma su disco.** Obsidian non conosce `calendar` e `timeline`, quindi
Fub scrive il calendario come `type: table` con un blocco `fub:` che porta il
tipo vero. Obsidian mostra quella vista come una tabella e conserva il blocco:

```yaml
views:
  - name: Calendario
    type: table
    fub:
      view: calendar
      date: scadenza
  - name: Linea
    type: table
    fub:
      view: timeline
      start: inizio
      end: fine
```

Fub legge anche la forma nativa (`type: calendar` con lo stesso blocco `fub:`),
e passare a quella è cambiare le due righe di `disk_form`, in
`crates/fub-format-base/src/model.rs`: lì sta la scelta di come si scrive. Una vista `type: table` senza `fub:` è
una tabella, come prima. Una vecchia versione di Fub legge la forma di ripiego
come tabella, senza errori; la forma nativa la rifiuta come tipo sconosciuto.

Che cosa fa Obsidian con le due forme, e come si rifà la prova:
[il calendario della Base](bases-calendar.md#la-prova-con-obsidian).

**Che cosa legge la vista.** Per ogni nota la valutazione dà il suo giorno. Il
giorno è la data come è scritta: l'ora e il fuso non lo spostano. Un valore che
non è una data non ha giorno.

- calendario: `day`, come `2026-11-14`, o vuoto;
- linea del tempo: `start` e `end`, come giorni, e `inverted` quando la fine
  viene prima dell'inizio. Senza fine, `end` è vuoto e la nota è un punto.

Il tempo è in giorni: due note nello stesso giorno non si distinguono per l'ora.

**Come si scrive.** `base.view.set` con `key` `date`, `start` o `end` scrive
la chiave nel blocco `fub:` della vista, e riscrive quel blocco per intero, coi
suoi commenti. Le altre chiavi della vista restano com'erano.
Il valore è un nome di proprietà, come `"scadenza"`. La chiave si rifiuta se la
vista non è del tipo giusto (`date` solo nel calendario, `start` e `end` solo
nella linea del tempo). Cambiare il tipo di una vista di calendario o di linea
del tempo cambia il suo blocco `fub:`: passare a un altro tipo lo toglie e le
date si perdono; passare fra calendario e linea del tempo lascia solo `view`.

## Filtri

Un filtro è `all` (nessun filtro), oppure un albero con `and`, `or` o `not`,
oppure una condizione. Una condizione dice su che cosa agisce (`property`,
`file`, `formula` o `tag`), con quale operatore (`op`) e con quale valore (`value`).

| Operatore | Vero quando |
|---|---|
| `is`, `is_not` | il valore è uguale, o non è uguale |
| `contains`, `not_contains` | il testo o la lista contengono il valore, o non lo contengono |
| `greater_than`, `less_than` (e le versioni con `_or_equal`) | il confronto fra numeri, date o testi regge |
| `is_empty`, `is_not_empty` | la proprietà è vuota, o non lo è |
| `in_folder` | la nota sta in quella cartella o in una sua sottocartella |
| `has_tag` | la nota ha quel tag |

Un valore scritto come testo vale per quello che è il valore della nota: una data ISO
(`"2026-03-18"`) contro una data si confronta come data, un numero in forma canonica
(`"3000"`, `"2.5"`) contro un numero come numero. Un numero si cerca anche nei testi:
`contains` con `3` trova «Capitolo 3». Una data senza orario dice un giorno: contro una data
con l'orario si confronta il giorno scritto nella nota, non l'istante
(`2026-03-18T09:30+01:00` «è» `2026-03-18`, «dopo» parte dal 19); una data con l'orario nel
filtro confronta l'istante. Un orario senza fuso (`2026-08-10T10:30`) vale com'è scritto, come
in `date()`. «contiene» ignora le maiuscole; su un numero è l'uguaglianza.

Contro una data (`is`, `is_not`, `greater_than`, `less_than` e le versioni con
`_or_equal`) conta come data anche un testo ISO scritto nella nota
(`"2026-11-01"`). Un valore che non è una data (un testo come
«October 2, 2026», un numero) non si confronta in ordine alfabetico: il filtro
lo lascia fuori, tranne `is_not`, che lo tiene. Una nota senza la proprietà
segue la regola di prima. `derive` dice in `not_dates`, per ogni proprietà,
quante note hanno un valore che non è una data, e il menu ⋯ del riquadro lo scrive
accanto al conteggio, con l'invito a scrivere la data come `2026-11-19`. La
Base non indovina le date scritte in altri modi: legge solo l'ISO e il formato
che il vault dichiara (ADR 0003).

Un file che non si legge come Base (un filtro scritto come testo libero) resta
com'è: la Base dice quale parte sistemare nel Sorgente, e «Riprova» la rilegge.

## Limiti

Il modello ha dei limiti fissi. Oltre, il file non si legge come Base.

| Cosa | Limite |
|---|---|
| il file intero | 1 MiB |
| le viste | 64 |
| le colonne di una vista | 128 |
| le formule | 256 |
| il filtro del file, e quello di una vista | 64 KiB |
| una vista | 64 KiB |
| i riepiloghi di una vista | 32 |
| una formula: la sua lunghezza; un valore che costruisce (oltre, la cella dice `#BUDGET!`); i risultati di tutta la vista (oltre, lo dice la vista) | 8 KiB; 8 MiB e 64 liste una dentro l'altra; 256 MiB |
| le note del vault che una Base legge (due domande all'indice; oltre, lo dice e non ne mostra una parte) | 20000 |

## Come si scrive il file

I comandi creano una Base, cambiano una chiave di una vista, aggiungono una
vista o ne tolgono una. Sono comandi del registro, come gli altri.

| Comando | Che cosa fa | Parametri |
|---|---|---|
| `base.create` | «Nuova Base»: fa nascere un `.base` con una vista Tabella sulle note della sua cartella (nella radice, su tutto il vault) e lo apre; senza `folder` nasce nella cartella delle note nuove, senza `name` col primo nome libero fra «Base», «Base 1», …; un nome preso è un conflitto, mai una sovrascrittura; si annulla col cestino. Sta nella palette e nei menu «Nuovo» (l'albero, il menu File, una cartella, dove nasce lì), e il «/» di una nota passa da qui, con la cartella della nota ([Una Base dal «/»](editor-menus.md#una-base-dal-)) | `name`, `folder`, `view` |
| `base.view.set` | scrive una chiave di una vista; senza `value`, o con `null`, la toglie | `doc`, `view`, `key`, `value` (JSON), `base` |
| `base.view.add` | aggiunge in fondo la vista con nome e tipo; `type` è `table` se manca; `calendar` e `timeline` nascono nella forma di ripiego | `doc`, `name`, `type`, `base` |
| `base.view.remove` | toglie una vista con tutte le sue chiavi | `doc`, `view`, `base` |

Il campo `base` è facoltativo: se c'è, il comando scrive solo se il file è
ancora quello della revisione detta. Altrimenti risponde con un conflitto e
non scrive niente. Il valore di `value` è JSON: una stringa va fra virgolette
(`"\"table\""`), un numero no (`5`).

Con l'anteprima (`dry run`) il comando dice che cosa scriverebbe, e non scrive.
Ogni scrittura si annulla in un passo, e l'annulla riporta i byte di prima.

### Che cosa resta com'era

Il comando cambia solo le righe della chiave o della vista che tocca. Il resto
del file resta byte per byte:

- i commenti, anche quelli fra due viste o sulla riga di una chiave; in un valore
  riscritto (`order`, `sort`, `filters`, `fub`) i commenti di ogni voce, in coda
  alla riga o sopra, vanno con la loro voce, e una voce tolta porta via i suoi.
  Dove un testo, o una lista o mappa fra parentesi, del valore va su più righe i
  commenti di quel valore non restano;
- l'ordine delle chiavi che non si toccano;
- le virgolette, i rientri e le righe vuote;
- le fini di riga (`\n` o `\r\n`), il BOM in testa e l'a capo che manca in fondo;
- le chiavi che Fub non conosce, fuori dal valore riscritto: in una voce di `sort`,
  `group`, `summaries` o `filters` riscritta restano solo quelle del formato.

Una chiave nuova va al suo posto, prima della prima chiave che la segue nella
lista delle chiavi (`name`, `type`, `order`, `filters`, `sort`, `group`,
`summaries`, `limit`, `search`, `map`). Un commento scritto subito sopra quella
chiave resta sopra di lei. Il blocco `fub:` di un calendario nuovo nasce in
fondo alla vista, o accanto a `type` quando è il tipo a cambiare; un cambio di tipo
toglie il blocco `fub:` che c'era.

Togliere una vista lascia i commenti fra le viste; togliere l'ultima scrive
`views: []`, e il commento della riga `views` resta. Se il file non ha la chiave
`views`, aggiungere una vista la crea in fondo.

## Quando il file non si tocca

La scrittura si ferma, e il comando dice il motivo, quando:

- il file non si legge come Base (YAML rotto, versione diversa da `1`, una
  vista senza `name`, un file vuoto);
- una chiave o una vista è scritta in YAML di flusso, come `order: [a, b]`, e
  il comando la vuole cambiare: si cambia dal sorgente;
- il file usa ancore (`&nome`), alias (`*nome`) o etichette (`!tag`), che
  spostare potrebbe rompere;
- ci sono tabulazioni nell'indentazione, più documenti nello stesso file, direttive
  (`%`) o `...`, una chiave ripetuta, o una riga della vista che non è una chiave;
- il nome della vista non c'è, o c'è già;
- la chiave obbligatoria (`name` o `type`) si vuole togliere;
- `date`, `start` o `end` si vuole scrivere in una vista di un altro tipo;
- il valore non ha la forma giusta per la chiave, o supera un limite;
- la revisione detta non è più quella del file.

In tutti questi casi il file resta com'era: prima di scrivere si controlla che il testo nuovo
si rilegga come Base valida, e che il suo albero sia quello atteso, con la sola modifica chiesta.

## La barra della Base

La Base è una scatola dal bordo sottile e dagli angoli tondi: in alto, dentro,
la barra; sotto, la vista, con la tabella fino ai bordi. È alta quanto il suo
contenuto, fino al riquadro; dentro una nota sta in colonna col testo.

Sopra la Base c'è una barra. A sinistra le viste del file come linguette, con
la figura del loro tipo: un clic sceglie la vista. Quando manca spazio (sotto i
700 px della pagina, o con tante viste) le viste non scelte restano la figura,
col nome nel titolo; sotto i 420 px anche la scelta. Se nemmeno così stanno, le
ultime passano in «Altre N viste» (una freccia e il numero), che le elenca in un
menu; la scelta resta sempre nella barra. Se nemmeno lei sta accanto agli
attrezzi (al telefono) la barra va su due file: sopra le linguette, col nome
della scelta, e «+»; sotto gli attrezzi e «Nuova». Subito dopo le linguette,
«+» aggiunge una vista nuova (vedi sotto). A destra gli attrezzi:

| Attrezzo | Che cosa fa | Che cosa scrive |
|---|---|---|
| Filtro | compone il filtro della vista a vista (proprietà, operatore, valore) o come riga di ricerca (`[stato:Arrivata]`); le due forme mostrano lo stesso filtro | `filters` |
| Ordina | un menu «Ordina per» con una voce per colonna, ognuna con Crescente e Decrescente: la scelta sostituisce l'ordinamento con quel solo criterio, e quello in vigore ha la spunta. Più criteri si aggiungono dal menu dell'intestazione di colonna. In fondo, separati, «Raggruppa» e «Ordine dei gruppi» di questa finestra | `sort` |
| Proprietà | quali colonne mostrare e in che ordine: si trascinano, o Alt+↑ e Alt+↓ dalla tastiera. In cima c'è sempre la colonna della nota, spuntata e fissa («sempre la prima»): non si sposta e non si nasconde, e un `file.name` scritto in `order` resta al suo posto. Sotto, le colonne della vista e poi le proprietà delle note non mostrate; se le note non hanno proprietà, il pannello lo dice | `order` |
| Cerca | filtra le righe mentre scrivi | niente |
| «…» | copia ed esporta le righe come CSV | niente |
| Nuova | crea una nota con le proprietà iniziali della vista, nella cartella che il filtro chiede a ogni riga (`in_folder` su `file.path`) o, senza, nella cartella della Base (del `.base`, o della nota che ha il blocco); la freccia accanto la crea da un modello della cartella dei modelli (`template.folder`, di serie `Templates`), nella stessa cartella | la nota nuova |

Sotto la barra il filtro e l'ordinamento della vista si vedono come etichette;
la × di un'etichetta toglie quella condizione o quella chiave. Ogni gesto
scrive una sola chiave con `base.view.set`, con la revisione del file che la Base
mostra: le altre chiavi, i commenti e le altre viste restano com'erano.
Dopo il gesto, «Nel file .base» (in fondo alla Base, chiuso finché non lo apri)
mostra la riga da cui il file è cambiato e le righe uscite ed entrate. Mentre
un gesto è in volo la barra non ne accetta un altro.

Il file riscritto da un gesto si ricarica **in silenzio**: niente avviso «è
cambiato su disco», perché il cambio l'ha chiesto chi usa la Base, e la tabella
resta dove era scorsa. La frase del comando arriva come avviso con «Annulla»,
che disfa l'ultima operazione del vault come dalla tavolozza o con Ctrl+Alt+Z: se
quella non riscrive il `.base` (niente da annullare, o era su un altro file), la
Base non resta in attesa e un cambio che arriva dopo si dice. Un cambio fatto da
un'altra app, da un'altra finestra o da un altro comando si dice come sempre. Se
il `.base` è aperto anche come testo con modifiche non salvate, il gesto prima
le salva; se non si salvano, il gesto non parte e la barra lo dice.

La riga di ricerca diventa filtro quando ogni suo pezzo è una proprietà con un
valore (`[stato:Arrivata]`, `[valore:>3000]`), unito con uno spazio (tutte vere)
o con `OR`, anche negato (`-[stato:Prenotata]`). Il testo libero no: la Base
dice perché non lo scrive e lascia il filtro com'era. Una proprietà che nessuna
nota ha si applica lo stesso, ma la Base avverte di controllare il nome: un
nome sbagliato non diventa in silenzio un filtro che non trova niente. Le scelte e i valori
suggeriti vengono dalle righe lette prima del filtro, così un filtro che non trova niente si corregge.

Nella forma a vista una proprietà che nelle righe è sempre una data o sempre
un numero si scrive nella sua specie: la data come `2026-03-18`, il numero coi
decimali della lingua (`3,5` in italiano, `3.5` in inglese; `1.000` è mille).
Il file riceve la data ISO e il numero, e un valore che non si legge così la
Base lo dice e non lo applica. Per una data e un numero non c'è «contiene».
Una proprietà con numeri e testi si filtra come testo: un numero scritto coi
decimali della lingua (`3000,5`) resta testo, e la Base dice come scriverlo per
cercare il numero (`3000.5`). Una condizione che non tocchi resta com'è nel file, anche
una data con l'orario, che qui non si scrive, e non blocca le altre.
La riga di ricerca usa sempre la forma canonica (`[valore:>3000.5]`).

Se il filtro cambia nel file mentre il pannello è aperto, il pannello si
aggiorna; se avevi già cambiato qualcosa, la tua bozza non si scrive sopra il
filtro nuovo: la Base lo dice, e «Ricarica» mostra il filtro com'è ora. La riga `[stato:Arrivata]`
vuol dire «contiene»: un «è» della forma a vista, riscritto come ricerca,
diventa «contiene», e la Base lo avverte. Un filtro scritto nel file che la
forma a vista non sa dire (un `or`, un `not` su una proprietà) resta come riga
di ricerca, e la Base lo dice; uno che neppure la ricerca sa dire (una formula,
un valore lista) la Base lo dice, e si cambia dal file `.base`.

Filtro e Proprietà propongono le proprietà delle note del vault (prima quelle
delle righe, al più 200 nomi) coi loro valori, anche in una Base appena creata;
a `derive` vanno solo quelle del piano (`required_props`, tutte con `all_properties`).

Il gesto non scrive, e la barra lo dice sotto le etichette, quando:

- il comando rifiuta la toppa (vedi «Quando il file non si tocca»): il motivo
  è quello del comando;
- il file è cambiato da fuori dopo che la Base l'ha letto: la vista mostra il
  file com'è ora, e il gesto si rifà da lì;
- la Base è in sola lettura: gli attrezzi che scrivono sono spenti, filtro,
  ordine e colonne si guardano soltanto;
- la Base sta in un blocco ```` ```base ```` dentro una nota: i comandi scrivono solo un file `.base`,
  quindi la barra la mostra in sola lettura e lo dice. «Apri come file» apre la nota che contiene il
  blocco, dove filtro, ordine e colonne si cambiano. Un `![[Nome.base]]` non è un blocco: ha i gesti di
  un `.base` aperto e li scrive nel file, con la sua revisione, mai nella nota che lo incorpora.

Il piano della vista (`op: "plan"` della query `fub.base`) porta per questo,
oltre alle colonne, il filtro (`filters`), l'ordinamento (`sort`), le colonne
scritte (`order`) e i riepiloghi (`summaries`, ognuno con `key`, `aggregate`,
`expression`, `name` e la `label` con cui `derive` ne dà il valore) come il
modello li legge, e `create_folder`, la cartella che il filtro chiede a ogni
riga (in un `and` la più interna, se le altre la contengono; in un `or` la
stessa in ogni ramo; altrimenti `null`); l'elenco delle viste (`op: "parse"`)
porta il tipo di ognuna (`types`).

### Una vista nuova

«+» apre il menu «Nuova vista»: Tabella, Schede, Elenco, Bacheca, Mappa,
Calendario, Linea del tempo. La vista nuova prende il primo nome libero del tipo («Tabella», «Tabella 2»…) e
**eredita il filtro e le colonne** della vista aperta; una bacheca prende le
corsie che dice [La bacheca della Base](bases-kanban.md), mai una data; una
mappa le coordinate della vista aperta o le proprietà `lat` e
`lon` (`latitude`/`longitude`) delle righe, un calendario la data della vista
aperta o la proprietà data che più note della vista hanno (la
linea del tempo la prende come inizio, e la seconda come fine). Senza
corsie, senza coordinate o senza date la voce è spenta e dice perché. Sono
più scritture, una chiave per volta come ogni gesto: `base.view.add` aggiunge la vista in fondo al file, poi `base.view.set`
scrive `filters`, `order` e, se servono, `group`, `map`, `date` o `start` ed `end`, ognuna con la
revisione. Un filtro che la Base non sa ridire (un valore lista, per esempio)
si copia com'è scritto. Alla fine la vista si apre, e l'avviso ha «Annulla»,
che toglie la vista con tutte le sue chiavi (`base.view.remove`). Se un passo è
rifiutato la vista c'è ma non ha tutto: la vista aperta non cambia, il motivo
resta sotto la barra e l'avviso lo dice, sempre con «Annulla». «+» è spento in
sola lettura, in una Base dentro una nota e mentre un gesto sta scrivendo il
file. Cambiare vista chiude i menu aperti su quella di prima; una scelta
arrivata da un menu di un piano che non c'è più non scrive niente.

Una vista tolta da un'altra finestra mentre è aperta lascia il posto alla
vista ricordata o alla prima del file.

### Il menu della colonna

Un clic sull'intestazione di una colonna (o il tasto destro, con le stesse voci) apre il suo menu:

| Voce | Che cosa fa | Che cosa scrive |
|---|---|---|
| Ordina crescente / decrescente | mette la colonna in testa all'ordinamento; le altre chiavi restano dopo | `sort` |
| Raggruppa | raggruppa la tabella, le schede o l'elenco per la colonna; di nuovo, toglie il gruppo. Toglie anche il raggruppamento scelto in questa finestra con Ordina (che torna se il file rifiuta la scrittura); togliere un gruppo scelto solo in questa finestra toglie la scelta e non scrive il file | `group` |
| Riepilogo › | il riepilogo della colonna nel piede: Conteggio, Vuote, Piene; per i numeri anche Somma, Media, Minimo, Massimo; per le date La prima e L'ultima; per una Relazione anche Note legate e Somma, Media, Minimo, Massimo delle note legate › una proprietà numero (o data) del registro | `summaries` |
| Rinomina la proprietà… | cambia il nome della proprietà in tutte le note (`property.key.rename`, che si annulla dalla tavolozza), poi nelle viste di questo file che la nominano | le note, poi `filters`, `sort`, `order`, `group`, `map`, `date`, `start`, `end`, `summaries` |
| Tipo › | il tipo della proprietà nel registro del vault (`property.type.set`) | il registro dei tipi |
| Copia la colonna | i valori della colonna, uno per riga | niente |
| Nascondi | toglie la colonna da quelle mostrate; l'ultima non si nasconde | `order` |

La specie di una colonna (numeri, date o testo) si legge dai valori delle
righe: una colonna di testo ha solo Conteggio, Vuote e Piene. Il riepilogo
scelto dal menu è uno per colonna, senza nome e senza formula; quello di una
Relazione è un `rollup` ([Le Relazioni](../reference/property-types.md#il-riepilogo-in-una-base))
nell'`expression`, col nome («Somma di pagine»): spento se la chiave ha spazi.
Gli altri scritti a mano restano. La colonna della nota ha solo Ordina e
Copia; le colonne `file.*`, `container.*`, `linked_from.*` e le formule non si rinominano e non hanno un tipo.
In sola lettura e in una Base dentro una nota le voci che scrivono il `.base`
sono spente col perché; in una Base dentro una nota anche Rinomina e Tipo (il
blocco resterebbe sulla chiave vecchia): la voce dice di farlo dal `.base`.

Rinominare tocca solo questo file `.base`, comprese le chiavi della mappa e delle date
e le colonne «Collegata da» della proprietà: **le formule (anche dei riepiloghi), i nomi
di `column_labels` e le altre Basi del vault non cambiano**. Le viste si riscrivono una
chiave per volta, senza un «Annulla» unico: annullare la rinomina delle note
non rimette i nomi vecchi nelle viste. Se una vista non si riesce a riscrivere, le note
hanno il nome nuovo e quella vista no: sotto la barra resta quali e perché, e l'avviso lo dice.

### La tabella

La prima colonna è la nota: il suo titolo in grassetto (il nome del file senza
cartella e senza `.md`, col percorso intero nel suggerimento), che la apre. La
colonna `file.name` del file è questa stessa colonna, che prende anche la sua
etichetta; le altre colonne seguono nell'ordine della vista. Ogni intestazione
ha davanti la figura della specie dei suoi valori (testo, numero, data,
casella, lista, collegamento), letta dalle righe come per i riepiloghi, e un
filo divide le colonne. Le date si leggono come giorno e mese («2 mar», con
l'anno se non è questo) e i numeri col separatore delle migliaia («2.600»):
è solo da guardare, perché il campo di una cella col fuoco torna al valore
com'è, e la ricerca, il CSV e le copie usano il valore. Le colonne `file.*`,
`container.*`, `linked_from.*` e le formule sono di sola lettura: la loro cella è testo. Anche un elenco e un collegamento qui si leggono e basta: si cambiano nelle proprietà della nota. La cella di una Selezione o di uno Stato è la pastiglia dell'opzione, e il clic apre il menu delle opzioni ([Nella tabella di una Base](../reference/property-types.md#nella-tabella-di-una-base)). In fondo alle righe
«Nuova nota» fa quello che fa «Nuova» nella barra; in sola lettura non c'è. La colonna `linked_from.<chiave>` mostra le note che legano la riga: [la colonna «Collegata da»](bases-linked-from.md).
Una modifica chiesta (cella, colonna della bacheca, nota spostata nel calendario o nella linea del tempo, gesto della barra) passa anche se il vault cambia o la Base si chiude; se la nota o il file è cambiato o la Base è in sola lettura no, e lo dice la riga di stato o, a Base chiusa, un avviso, che per un gesto rimasto a metà dice che cosa manca. Il testo di una cella non ancora confermato e la nota cambiata da fuori: [la cella in modifica](bases-cell-edit.md).

Ogni valore sta su una riga sola e le colonne prendono la misura del loro
contenuto: la tabella è larga quanto la scatola e mai meno di 560 px; quando
non ci sta, scorre di lato dentro la scatola.

### Il piede

Sotto la tabella il piede dice quante note mostra la vista e, sotto ogni
colonna, il suo riepilogo: il nome («Somma», o il `name` scritto nel file) e il
valore, coi numeri e le date nel formato della lingua (`12.345,68` in italiano,
`12,345.68` in inglese; «2 apr»). Un riepilogo di una colonna non mostrata, o
con una formula, sta accanto al conteggio col nome della colonna. Il piede
resta in fondo alla finestra mentre la tabella scorre. Le schede, l'elenco, la
bacheca e la mappa hanno lo stesso piede in fila sotto la vista. I valori li
calcola il core (`op: "derive"`): il piede non ricalcola niente, e un
riepilogo in errore dice «errore» col perché nel titolo. Con la ricerca della
barra il conteggio dice quante delle note della vista si vedono («3 di 50
note»), e i riepiloghi, che restano su tutte le note della vista, si vedono più
tenui e lo dicono («su tutte le 50 note della vista»).

## Tabella e Sorgente

Una Base in un riquadro ha due modalità, dal selettore nella testata del foglio
(non con `Ctrl E`): **Tabella**, dove si ordina, si cerca e si scrivono le celle
semplici, e **Sorgente**, il YAML del file, salvato come una nota, da cui la Tabella
si rilegge. La scelta vale per quel file in quel riquadro, finché il riquadro resta aperto. Il Sorgente va
a capo come l'editor e riceve i rimandi; una Base incorporata mostra la Tabella. Un file riscritto da fuori o da un gesto della Base arriva subito a tutte e due; ciò che si scrive nel Sorgente, alla Tabella quando torna.

## Dove si vede una Base

Una Base va in una nota con un blocco ```` ```base ````, un `![[Nome.base#Vista]]`
(col `#` la vista nominata, senza la prima) o «Base» del [menu «/»](editor-menus.md#una-base-dal-),
che crea il file accanto. Per `![[…]]` il kernel manda il testo e il path del file (`base` nel payload di `fub:base`, come la scrivania), per il blocco solo il testo.
Nella pagina si allarga fino al margine (64 dei 96 px di destra), resta nella colonna sotto i 940 px e non ha il filo delle note.

## Vedi anche

- [Editor e anteprima](editor-and-preview.md): dove una Base appare nella nota.
- [Tasto destro, mini-barra e «/»](editor-menus.md): i menu della Base.
- [Modello del documento](../architecture/document-model.md): come il formato
  espone le viste di un `.base`.
