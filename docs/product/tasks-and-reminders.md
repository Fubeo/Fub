# Compiti

Questa pagina risponde a una domanda: quali compiti aperti ci sono nel vault,
quando scadono e come si spuntano. I compiti sono le righe di Markdown che
iniziano con `- [ ]`, scritte come le scrive il plugin Tasks di Obsidian, e
restano nella nota dove stanno.

## Dove si vedono

La vista **Compiti** sta nell'ispettore, la colonna a destra. È una scheda
come le altre: si apre quando la si chiede, e non si apre da sola. Mostra i
compiti aperti di **tutte** le note del vault, non solo di quella aperta.

## Come sono raggruppati

Ogni compito cade in uno di cinque gruppi, nell'ordine in cui compaiono:

- **Scaduti**: la scadenza è prima del giorno corrente.
- il gruppo del **giorno corrente** (titolo `today_group` del catalogo): la
  scadenza è il giorno corrente.
- **Questa settimana**: la scadenza va dal giorno dopo all'ultimo giorno della
  settimana.
- **Più avanti**: la scadenza è dopo la fine di questa settimana.
- **Senza data**: il compito non ha una scadenza, oppure la data non si legge.

Il giorno corrente e la settimana sono quelli di chi guarda: seguono il fuso
orario e il primo giorno della settimana della macchina, o quelli scelti nelle
impostazioni del vault. A mezzanotte del
proprio fuso il giorno cambia e le viste aperte si ridisegnano: il compito del
giorno prima è in «Scaduti», anche se nessun file è cambiato. Se il computer
dormiva, succede entro un minuto dal risveglio.

La scadenza è la data scritta dopo l'ultimo `📅` del testo del compito, nel
formato `AAAA-MM-GG`. Il testo del compito è il primo paragrafo della sua voce,
righe che lo continuano comprese, senza la sintassi: conta ciò che si legge. Il
testo dentro un codice o un evidenziato, l'etichetta di un link e un wikilink
con ciò che mostra (`[[Mario]]` è «Mario», un alias conta per l'alias) contano;
l'indirizzo di un link, un'immagine, un embed, una formula, un commento, una
nota, le sottovoci e i blocchi sotto il primo paragrafo no. Così
`📅 [[2026-10-19]]`, la data collegata alla nota del giorno, è una scadenza. Una
data che non esiste, come `2026-02-30`, non sparisce: il compito va in «Senza
data» con l'etichetta «Data non leggibile». La regola è una sola, in `fub_abi::rules::tasks`, con la
gemella TypeScript `taskDue` in `apps/client/src/rules/mirrored.ts` legata alla
stessa fixture: la usano la ricerca (`due:`), la vista, il recinto e la
pastiglia nel testo. Il corpus del formato Markdown tiene d'accordo le tre
letture del testo (il modello, la Live e la Lettura) sugli stessi casi.

Nella vista il testo del compito si legge senza la data, che sta sotto in una
pastiglia accanto al nome della nota: **rossa** quando la scadenza è passata,
**arancione** quando è vicina, con la stessa regola della pastiglia nel testo
(vedi sotto).

Un compito annidato in un'altra lista, o dentro una citazione, conta come
qualunque altro. Un compito già fatto (`- [x]`) non compare.

Un compito ricorrente (`🔁 every week`, e le altre forme del plugin Tasks)
mostra la sua scadenza, come è scritta nella nota. Quando lo si spunta, la riga fatta resta nella
nota e la successiva nasce sopra di lei, come fa il plugin Tasks, con tutte le
sue date spostate degli stessi giorni: anche il promemoria (`⏰`), che tiene la
sua ora. I tag possono stare anche dopo la regola (`🔁 every week #casa`).
L'ancora (`^id`), l'id (`🆔`) e le dipendenze (`⛔`) restano alla riga fatta,
così i collegamenti a quel compito portano ancora a lui. Vale da
qualunque punto lo si spunti: la vista dei compiti, un recinto ```` ```tasks ````,
il dialogo dei promemoria, e nella nota la casella (in Scrittura e in Lettura),
la voce «Fatto» del menu del compito e `Ctrl+Invio`.

Nella nota la spunta è una modifica del testo aperto, non una scrittura del
file: l'editor chiede la riga successiva al componente dei compiti (la stessa
regola di `note.task.toggle`, dal canale dati) e scrive spunta e riga nuova
insieme, come una battuta. Si salvano con il resto della nota, e un solo
`Ctrl+Z` le toglie tutte e due. Togliere la spunta non cancella la riga nata.
Se il componente dei compiti è spento la casella si spunta lo stesso, senza
riga nuova.

## Come si spunta

Il riquadro accanto al testo spunta il compito. La spunta usa lo stesso comando
di sempre, `note.task.toggle`: cambia il carattere fra le parentesi e nient'altro
del compito. La vista passa al comando la revisione della nota che ha letto
(l'argomento `revision`): se la nota non è più quella, il comando risponde con
un conflitto e non scrive, e la scrittura stessa porta quella revisione, quindi
una modifica fatta nel frattempo non viene sovrascritta.

Due casi non scrivono niente e lo dicono nella vista:

- **La nota è cambiata sotto la vista.** Se in quella posizione non c'è più lo
  stesso compito, con lo stesso simbolo e lo stesso testo, o se la nota è
  cambiata anche altrove dopo che la vista l'ha letta, la vista si ridisegna e
  chiede di ricontrollare.
- **La nota è in sola lettura.** Il compito resta com'è.

Il nome della nota d'origine, accanto al compito, apre la nota.

## Limiti

- La vista tiene al più **10.000** compiti aperti e ne disegna al più **300**.
  Il taglio viene dopo l'ordine dei gruppi: fra i compiti delle note lette
  tiene i primi, non quelli delle prime note lette. Quando taglia lo scrive
  sotto la lista. Per restringere si usa la ricerca.
- A ogni ridisegno la vista legge al più **2.000** note con compiti aperti,
  nell'ordine dell'indice: oltre, le conta e scrive in cima che i compiti delle
  altre non ci sono. Su un vault di prova di 5.000 note e 15.000 compiti un
  ridisegno costa così circa 70 ms invece di 180.
- La vista legge le note con compiti aperti dall'indice di ricerca. Se il vault
  non ha un indice attivo, la vista lo dice invece di mostrare un elenco vuoto.
- Il `⏰` ha la sua pastiglia soltanto in Live: in Lettura e nel recinto dei
  compiti (```` ```tasks ````) resta testo.
- Quali promemoria sono già visti lo sa soltanto la macchina che li ha
  mostrati: su un altro computer, o dopo aver cancellato la configurazione di
  Fub, un promemoria già visto torna nell'elenco dei promemoria passati.
  Con l'impostazione «All'avvio, anche i promemoria già visti» accesa, un
  promemoria passato di un compito aperto torna a ogni apertura del vault,
  finché il compito non è fatto o il `⏰` non è cambiato.

## La scadenza nel testo

Nella nota, in Live e in Lettura, il `📅` con la sua data diventa una
pastiglia: grigia di solito; col compito aperto, **rossa** quando la scadenza
è passata e **arancione** quando è vicina, cioè del giorno corrente o dei sei
seguenti (la regola `due_urgency`, con la gemella `dueUrgency`: la stessa della
pastiglia nella vista e nel recinto). Il contratto delle viste non ha un
intento «avviso»: la vista dice la scaduta `danger` e la vicina `primary`, e la
shell veste `primary` d'arancio nelle viste dei compiti. La
pastiglia mostra la data com'è scritta: il file non cambia. Un compito fatto
resta grigio. A mezzanotte le pastiglie di una nota aperta si rivestono da sole,
e un promemoria del giorno prima mostra anche il giorno. Una data che non si
legge (`2026-02-30`, `📅 domani`) ha la pastiglia tratteggiata in rosso, e
passandoci sopra dice come si scrive. In Live la pastiglia resta anche sulla riga del cursore: la data si scrive dentro. Una
pastiglia non si spezza mai: se la data sta a metà di un codice, di un link o di
un evidenziato, la pastiglia prende l'elemento intero.

«Scadenza», nel gruppo **Compito** della barra di formato (anche per un compito
in una citazione o in un riquadro), apre il
**calendario della scadenza**: un campo che capisce le parole delle date
(«venerdì», «fra due settimane», «20 marzo»), le scelte rapide per il giorno stesso, domani,
fra una settimana e venerdì, il mese, che comincia dal primo giorno della
settimana scelto nelle impostazioni. Il giorno scelto
scrive `📅 AAAA-MM-GG`: al posto della scadenza che c'era, o in fondo al testo
del compito; si annulla in un passo. Ciò che non si capisce resta scritto e lo
dice, senza toccare la scadenza. Una data dentro un codice, un link o un
evidenziato cambia lì dentro. «Togli la data» la cancella con lo spazio prima, e
con lei l'elemento che non mostra altro; un link che porta altrove resta. La scadenza non ha ora: «Aggiungi l'ora» passa alla scelta del
promemoria, sullo stesso giorno.

## I promemoria

Un compito aperto suona all'ora scritta dopo `⏰`:

```markdown
- [ ] Chiamare Mario ⏰ 2026-11-13 09:30 📅 2026-11-14
- [ ] Pagare l'affitto ⏰ 2026-12-01
```

La data è `AAAA-MM-GG`, l'ora `HH:MM` dalle `00:00` alle `23:59`; senza ora il
promemoria suona alle **9:00**. Conta l'ultimo `⏰` del compito. L'ora è quella
**del muro**, cioè dell'orologio di chi guarda: un promemoria delle 9:30 suona
alle 9:30 anche dopo un volo in un altro fuso o dopo il cambio dell'ora legale.
L'ora è quella del computer anche se il vault ha un altro fuso nelle
impostazioni. Fub non cambia il `⏰` di un compito da solo: lo scrive soltanto
chi lo sceglie (vedi sotto); il compito che nasce da uno ricorrente ha il suo.

### Nella nota

In Live il `⏰` con la sua data diventa una **pastiglia blu** con la sveglia e
l'ora: l'ora sola nel giorno stesso, altrimenti anche il giorno breve («ven 13 nov,
09:00»), e l'anno se non è questo. Col compito fatto la pastiglia è grigia,
perché non suona più. Col cursore sulla riga il testo torna com'è scritto,
segnato di blu, e si corregge a mano. Un `⏰` che non si legge resta testo,
tratteggiato in rosso come la scadenza illeggibile. Passandoci sopra la
pastiglia dice quando suona, se è già passato e, con le notifiche spente, che
resta nella nota ma non suona.

Il clic sulla pastiglia apre la **scelta del giorno e dell'ora**: un campo
che capisce le parole delle date («venerdì 9», «domani alle 18:30», «alle
17», «2026-11-20 08:15»; senza ora le 9:00), i giorni vicini, il mese e l'ora.
Ciò che non si capisce resta scritto e lo dice, senza toccare il promemoria.
«Togli il promemoria» lo cancella con lo spazio prima. La scelta scrive
sempre `⏰ AAAA-MM-GG HH:MM`: al posto di quello che c'era, se c'era, o in
fondo al testo del compito; si annulla in un passo.

Lo stesso promemoria si mette:

- dal gruppo **Compito** della barra di formato, accanto a «Scadenza», col
  cursore in un compito;
- dal **«/»**: «Promemoria» fa della riga un compito, se non lo è, e apre la
  scelta; «/promemoria venerdì 9» (anche «/ricordami lunedì», «/reminder
  friday 7») lo scrive subito, senza la scelta.

### Quando suona

- Con l'app aperta arriva una **notifica del sistema** all'ora scritta.
  Cliccarla apre la nota sulla sezione del compito (il titolo sopra di lui).
- Ciò che è passato mentre l'app era chiusa **non** arriva come notifica: va
  nell'elenco dei promemoria passati (vedi sotto). Per la stessa ragione un
  promemoria scritto per un'ora già passata non suona.
- Quando l'orologio torna indietro (l'ora legale che finisce, un viaggio verso
  ovest) i promemoria dell'ora ripetuta non suonano due volte. Quando salta
  avanti (verso est, l'ora legale che inizia) suonano subito quelli del salto.
- Più di cinque promemoria alla stessa ora diventano quattro notifiche e una
  che dice quanti altri ce ne sono.
- Un compito spuntato, un `⏰` cancellato o una nota cestinata non suonano più,
  dal salvataggio della nota. Un `⏰` con una data che non esiste
  (`⏰ 2026-02-30`) o un'ora che non si legge (`⏰ 2026-11-13 25:00`) non suona.

Le notifiche hanno un interruttore: **Impostazioni → Componenti → Compiti →
Può mostrare notifiche del sistema**. Spento, i promemoria restano nella nota e
non arriva nessuna notifica; riacceso, non arriva la raffica di quelli suonati
nel frattempo. Se il sistema non mostra notifiche (le ha negate a Fub, o su
Linux non c'è un servizio di notifiche) l'app lo scrive nel log e va avanti.

### I promemoria passati, all'avvio

Quando il vault si apre e il suo indice è pronto (di solito una o due decine di
secondi dopo l'avvio, di più in un vault grande: il dialogo aspetta l'indice per
non mostrare un elenco a metà), un dialogo elenca i compiti aperti il cui
promemoria è passato **senza che la persona l'abbia visto**: la sua ora è
arrivata a Fub chiuso, con le notifiche spente, o il sistema non ha mostrato la
notifica, e il dialogo non l'ha ancora mostrato. Sono in ordine dal più
vecchio, al più 50 (oltre, una riga dice che ce ne sono altri). I già visti
non tolgono posto agli altri: se l'indice ne dà tanti da riempire la risposta
(molte righe della stessa nota, ora e testo), il dialogo chiede ancora, fino a
mille promemoria per volta.

Ciò che il dialogo mostra conta come visto: all'avvio dopo non torna, anche
se lo chiudi senza toccare niente. Torna solo un promemoria nuovo, la cui ora
è passata dopo: per esempio uno spostato più avanti col `⏰` (una nuova ora è
un nuovo promemoria) e scaduto a Fub chiuso. Lo ricorda il dialogo, nello stato
di vista di questa macchina e di questo vault (la chiave `reminders.seen` di
`view-state.json`, accanto a `reminders.rung`): un altro vault con le stesse
note ha il suo ricordo. Se il ricordo non si scrive resta quello di prima, e
all'avvio dopo quei promemoria si rivedono.

Un promemoria suonato a schermo con l'app aperta, di serie, non torna: la sua
notifica l'hai già vista. Lo ricorda l'app quando il sistema accetta la
notifica, nello stato di vista di questa macchina e di questo vault (la chiave
`reminders.rung` del file `view-state.json` nella configurazione di Fub, mai
nella nota), e il ricordo resta dopo un riavvio. Una notifica rifiutata, o
quella che conta «altri N promemoria» senza nominarli, non conta come vista:
quei promemoria tornano all'avvio. Se il ricordo non si legge, il dialogo
mostra tutto: rivedere un promemoria è meglio che perderne uno.

Chi vuole ritrovarli tutti accende **Impostazioni → Componenti → Compiti →
All'avvio, anche i promemoria già visti**: i promemoria già visti (suonati a
schermo o già mostrati dal dialogo) con il compito ancora aperto tornano allora
a ogni avvio, in fondo all'elenco, sotto la riga «Già visti, compito ancora
aperto». Ogni riga ha il testo del compito, l'ora e la
nota (con la sezione), e due pulsanti: **Apri** chiude il dialogo e porta al
compito; **Fatto** lo spunta nella nota d'origine e toglie la riga. Il titolo
conta le righe rimaste («2 promemoria passati», «Un promemoria passato»; con la
riga «altri» il conto resta «N+») e il fuoco passa al **Fatto** della riga
dopo (o su **Chiudi**, se non c'è: il fuoco resta nel dialogo ed Esc lo
chiude sempre). Con la riga «altri», dopo l'ultimo **Fatto** il dialogo rilegge l'indice
e mostra i successivi (al più altri 50, senza quelli appena fatti anche se
l'indice non ha ancora riletto la nota), col fuoco sul primo **Fatto**; se
l'indice non risponde il dialogo resta aperto e lo dice nella riga «altri».
Quando non resta nessun promemoria, l'ultimo **Fatto** chiude il dialogo: non
resta niente da decidere. Prima
di spuntare il dialogo rilegge l'indice: un compito già spuntato altrove
sparisce senza essere rovesciato. Se la spunta non riesce lo dice nella riga. Senza
promemoria passati il dialogo non c'è. Si mostra una volta per vault e per
finestra (`apps/client/src/panels/reminders.ts`).

È un dialogo e non gli avvisi della barra di stato perché è un elenco con due
azioni per voce, e gli avvisi sono al più tre e le loro azioni spariscono con
loro.

L'indice dei promemoria si ricava dalle note e si conserva fra un'apertura e
l'altra (`crates/fub-features/src/tasks/reminders.rs`): si rileggono solo le
note cambiate, e un file perso o rotto si rifà. Li tiene anche in ordine d'ora, così la domanda di ogni minuto costa i promemoria di
quel minuto e non quelli del vault; la notifica
la mostra l'app (`crates/fub-app/src/promemoria.rs`), con `notify-rust`. Guarda a ogni minuto,
e subito quando un vault si apre.
Provato su Linux; macOS e Windows usano la stessa libreria, senza una prova a
mano.

## Il recinto ```` ```tasks ````

Un recinto di codice con la parola `tasks` mostra, dentro la nota, i compiti
che rispondono alle sue righe, come il plugin Tasks di Obsidian. Si vede in Live
(fuori dal cursore) e in Lettura; il testo del recinto resta nel file com'è.

```tasks
not done
due before tomorrow
path includes Progetti
tag includes #lavoro
sort by due
```

Ogni riga restringe la lista (valgono tutte insieme). Le righe capite:

| Riga | Cosa fa |
| --- | --- |
| `not done` | tiene i compiti aperti |
| `done` | tiene i compiti fatti |
| `due before <data>`, `due after <data>`, `due on <data>`, `due <data>` | tiene i compiti, aperti o fatti, con la scadenza prima, dopo o in quel giorno |
| `path includes <testo>` | tiene i compiti delle note il cui percorso contiene il testo, letterale e senza badare alle maiuscole |
| `tag includes <tag>` | tiene i compiti con quel tag, o con un suo figlio (`#lavoro/fub`) |
| `sort by due`, `sort by path`, con `reverse` in fondo | mette in ordine per scadenza (i compiti senza data in fondo) o per nota |
| `limit <n>`, `limit to <n> tasks` | tiene i primi `n`, dopo l'ordine |

La data è `AAAA-MM-GG`, oppure `today`, `tomorrow`, `yesterday`. Le righe
vuote e quelle che iniziano con `#` non contano. Senza una riga sullo stato il
recinto mostra aperti e fatti, come il plugin. Una riga che Fub non capisce
(`group by`, `hide`…) non ferma il recinto: è saltata, e il recinto scrive quale
sopra la lista. Un recinto senza righe che scelgono dei compiti non mostra tutto
il vault: dice cosa scriverci. Senza un ordine la lista va per scadenza.

Il recinto lo dichiara e lo disegna il componente «Compiti»: una regola di
sintassi riconosce il recinto (così la resa lo tratta come un blocco e non come
codice), e la vista `tasks_query` del componente, con le righe del recinto come
parametro, lo disegna con gli stessi nodi della vista dell'ispettore. Le righe
diventano una ricerca nell'indice (stato, tag e scadenza), e il componente
controlla ogni compito trovato contro tutte le righe, percorso compreso. Il
riquadro accanto a un compito lo spunta come nella vista, con la revisione letta;
il nome della nota apre la nota. Il recinto si ridisegna quando l'indice cambia,
come la vista dell'ispettore: una spunta, o un'altra nota che cambia, si vede da
sola.

Un `path includes` si guarda prima di leggere la nota: una nota fuori dal
percorso non si legge. Per i compiti fatti l'indice non tiene la scadenza (il
predicato `task_due` della ricerca vale per le task aperte, e resta così): una
riga `due` su un recinto che mostra anche i fatti la controlla il componente
sulle note lette, e a restringere quelle note sono le righe `tag` e `path`.

Il recinto tiene al più **10.000** compiti e ne disegna al più **100**; il
taglio, come il `limit`, viene dopo l'ordine. Quando il vault ne ha di più lo
scrive. La vista e il recinto leggono al più **2.000** note per ridisegno, il
recinto contando solo quelle dentro il suo `path includes`: le altre si
contano, e la vista lo scrive. Se il componente «Compiti» è spento il recinto non è dichiarato e resta
un blocco di codice; spegnendolo con la nota aperta, il recinto torna codice, e
riaccendendolo torna la vista.

La lettura delle righe è in `crates/fub-features/src/tasks/query.rs`, il
disegno in `crates/fub-features/src/tasks.rs`. Nella shell il recinto riceve il
posto in `apps/client/src/editors/text/profiles/markdown/query-block.ts`, che
monta la vista attraverso `apps/client/src/ui/embedded-views.ts`; la pastiglia è
in `task-due.ts` (con `query-block.ts` per la Lettura e `livepreview.ts` per la
Live).

## La pagina del giorno

In fondo alla nota del giorno, in Live, dopo l'ultima riga, Fub mostra la
**pagina del giorno**: tre gruppi che si chiudono con un clic sul titolo.

- **Compiti del giorno** (sulla giornaliera del giorno corrente il titolo lo
  dice): i compiti aperti che scadono quel giorno, in tutto il vault, col nome
  della nota accanto.
- **Stesso giorno**: le note con una proprietà data di quel giorno (anche in
  una lista di date), con accanto il nome della proprietà.
- **Create e cambiate**: le note cambiate quel giorno, la più recente in cima,
  con l'ora. La giornaliera stessa non c'è.

Una riga apre la sua nota. Il giorno è quello del nome della nota, non il giorno
corrente: la giornaliera di ieri mostra i compiti di ieri. Il giorno di una
modifica e l'ora seguono il fuso e il formato dell'ora di chi guarda.

La pagina **non è nel file**: non si scrive, non entra in ciò che si copia né
nell'esportazione, e il cursore non ci entra. È la vista `day_page` del
componente dei template (`crates/fub-features/src/template/view/day.rs`), che
legge tutto dall'indice con `query_index`; la shell la monta in fondo alla nota
con `apps/client/src/editors/text/profiles/markdown/day-page.ts`, attraverso
`apps/client/src/ui/embedded-views.ts`. Si ridisegna quando l'indice cambia,
mai a ogni tasto. Una nota è una giornaliera quando il suo percorso, tolta
l'estensione, è quello che la cartella e il formato delle note del giorno
scrivono per la sua data: la shell lo riconosce (`dailyDate` in
`apps/client/src/state/dates.ts`) e il componente lo ricontrolla; una nota che
non lo è non ha la pagina, e nemmeno una richiesta in più.

Limiti:

- ogni gruppo mostra al più **50** righe e scrive quante ne restano;
- i compiti si leggono al più da **50** note con compiti di quel giorno, e la
  pagina scrive quante altre note non ha letto;
- i compiti vengono dall'indice di ricerca: senza un indice attivo il gruppo lo
  dice invece di restare vuoto;
- «Create e cambiate» guarda l'ultima modifica del file: il vault non tiene la
  data di nascita, e una nota creata e poi ricambiata un altro giorno compare
  in quel giorno;
- i compiti nella pagina non si spuntano: la riga apre la nota.

## La Scrivania

La **Scrivania** è una pagina dell'area principale che mette insieme ciò che
serve per cominciare la giornata. Si apre dallo spazio dei comandi
(«Scrivania»), dal menu Vista e dal suo bottone nel binario a sinistra. È fatta
di riquadri:

- **Appuntate**: le note appuntate, nello stesso ordine della barra laterale,
  con l'estratto del primo paragrafo fino a 96 caratteri (saltato per file non
  testuali o oltre 1 MiB);
- **Recenti**: le ultime note cambiate, la più recente in cima;
- **I compiti del giorno**: i compiti aperti in ritardo e i compiti con
  scadenza nel giorno corrente (`📅`, vedi «La scadenza nel testo»), spuntabili sul posto con
  `desk.toggle`, con la nota da cui vengono. I conteggi di testata (`late`,
  `today_open`) si calcolano anche se il riquadro è tolto. Li trova la ricerca
  (`TaskDue`, quindi una nota con soli compiti già fatti non compare): con la
  ricerca spenta il riquadro lo dice, e gli altri funzionano;
- **Base**: una Base scelta dalla tendina del riquadro, mostrata intera. Se la
  Base scelta viene spostata o cancellata, il riquadro dice quale era e ne fa
  scegliere un'altra;
- **Il mese**: il mese navigabile (memorizzato nello stato di vista
  `desk.month`), con le settimane che cominciano dal giorno scelto nelle
  impostazioni e i dati di `fub:calendar`. Un giorno apre la sua nota del giorno, e la
  crea se non c'è, come il calendario.

Davanti al nome di ogni nota, in Appuntate, Recenti e Base e nelle righe del
foglio vuoto, c'è la sua figura: l'icona scelta (un'emoji o una figura, la
stessa dell'albero), altrimenti il calendario per una nota del giorno, il segno
del formato per ciò che non è una nota e il foglio per le altre. Cambia appena
l'icona cambia, senza ridisegnare la pagina. Le Basi aperte da sole o dentro
una nota non hanno figure.

Ogni riquadro si toglie con «Togli dalla Scrivania», nel menu che aprono i tre
puntini in testa o un clic sulla sua figura; l'avviso ha «Annulla», e i bottoni
di «Rimetti:» in fondo alla pagina lo fanno tornare. Un riquadro si sposta
trascinandolo per la testata, dallo stesso menu («Sposta su», «Sposta giù»,
l'altra colonna), oppure con **Ctrl Maiusc** e una freccia quando il fuoco è
nel riquadro. Un riquadro spostato corre al suo posto nuovo coi vicini,
comunque lo si sposti; col movimento ridotto ci arriva subito. Tasti ripetuti
in fretta contano tutti. In una finestra stretta i riquadri stanno in colonna.

Quando la pagina si ridisegna, chi è alla tastiera resta dov'era: sulla presa
del riquadro spostato, sulla riga del compito appena spuntato o, se la riga se
n'è andata, su quella che ne ha preso il posto (poi la precedente, poi la
testata del riquadro). Tolto un riquadro, il fuoco va su quello che ne ha preso
il posto (poi il precedente, poi l'altra colonna) o, se non ne restano, sul
bottone che lo rimette; un bottone di «Rimetti:» lo dà al riquadro tornato.
Restano anche lo scorrimento e le misure.

L'ordine a due colonne e i riquadri tolti sono un'impostazione **del vault**
(`desk.tiles`, con `"|"` a separare la colonna di sinistra da quella di destra;
un elenco precedente senza `"|"` mette ogni riquadro nella sua colonna di
serie, senza riscrivere il valore finché non si sposta un riquadro), e così la
Base scelta (`desk.base`): due vault hanno due Scrivanie. Si vedono anche nelle
impostazioni, nel gruppo «Scrivania».

La pagina è dichiarata da `crates/fub-features/src/dashboard/desk.rs` come nodo
`fub:desk` con il proprio albero di ripiego, con la sua prova in
`crates/fub-features/tests/dashboard_e2e.rs`; la maniglia, il trascinamento e
i tasti li disegna la shell in `apps/client/src/ui/desk-board.ts`, il passaggio
da un disegno al successivo sta in `desk-redraw.ts` e le figure delle note in
`note-figure.ts`, nella stessa cartella.

## Il componente

«Compiti» è un componente di Fub, con la sua riga nella pagina **Componenti**
delle impostazioni, dove si spegne. Nel codice è la cargo feature `tasks` di
`fub-features`, che accende la ricerca: la vista e il recinto sono in
`crates/fub-features/src/tasks.rs`, e la loro prova end-to-end è
`crates/fub-features/tests/tasks_e2e.rs`.
