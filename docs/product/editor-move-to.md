# Sposta in…

«Sposta in…» manda il blocco (o i blocchi selezionati) **in un'altra nota**:
dal menu della maniglia, dallo spazio comandi (Ctrl O, «Sposta
in…», sul blocco del cursore o sulla tabella con la cella attiva, anche in
Sorgente) e trascinandolo su una nota del cassetto. Dal menu le domande sono
due: prima la nota, in un elenco per nome che si filtra scrivendo («Cerca
una nota…»; la nota stessa è l'ultima e dice «questa nota»); poi una finestra «Sposta in
«Progetto»» con **Dove** («In fondo alla nota», o «In fondo a «Titolo»» per
ogni titolo, rientrato per livello) e **Al suo posto** («Un link alla nota»,
«Niente», «Una trasclusione del blocco», quest'ultima per un blocco solo).
Le scelte di serie sono in fondo e col link: Invio sposta subito. Il blocco
è quello del momento del menu: se la nota cambia mentre si sceglie, non si
sposta niente e lo dice («La nota è cambiata mentre sceglievi»). I titoli si
leggono dopo aver salvato il testo in sospeso: c'è anche uno appena scritto.

Lo fa il comando del nucleo `note.block.move`
(`crates/fub-features/src/commands/move_block.rs`), con i byte del blocco e
il testo letto lì: se la nota è cambiata e fra quei byte c'è altro, non si
muove niente. Il blocco arriva con gli a capo della nota d'arrivo e senza il
rientro che aveva in un elenco (un codice rientrato lo tiene, o sarebbe testo;
sotto un elenco o una nota a piè di pagina, che lo prenderebbero come loro
testo, arriva fra due recinti ` ``` `); una voce entra nell'elenco che chiude la
nota.
Un codice, un commento HTML o un `<pre>` lasciati aperti in fondo alla nota si
chiudono quando qualcosa va dopo di loro, e così il blocco spostato, se dopo di
lui c'è altro. Vale anche per il blocco sincronizzato, «Unisci note», «Estrai in
una nota» e le schede della lavagna portate in una nota (`source_lines.rs`).
Al posto del blocco il link è `[[Progetto]]`, o `[[Progetto#^id]]` se il
blocco ha un id; una voce d'elenco tiene il suo segno (`- [[Progetto]]`), non
la casella. La trasclusione è `![[Progetto#^id]]`: un blocco senza id ne
riceve uno nuovo, scritto dove lo scrive «Copia il link al blocco».

**Due scritture, un annulla.** La nota d'arrivo, quella di partenza, le note
e le lavagne i cui link seguono il blocco si scrivono insieme o per niente (il piano su più
documenti del kernel): una nota cambiata da fuori, una nota in sola lettura o
un disco pieno lasciano tutte le note com'erano, e il messaggio lo dice. La
notifica «Spostato in fondo a «Progetto». Qui resta il link.» ha «Annulla»,
che rimette tutte le note in un passo, oppure non tocca niente se una è
cambiata dopo.

Un `^id` scritto da solo sulla riga sotto il blocco (una tabella, un codice,
una citazione) si sposta con lui, e così quelli di fila sotto al primo: non
passano al blocco di sopra. L'id di un elenco è dell'elenco intero, e una voce
sola lo lascia lì.

**I link seguono il blocco.** Un id (`^abc123`) e un titolo restano col
blocco, e i link che li nominano nella nota di partenza, in quella
d'arrivo e nelle note che linkano la partenza (`[[Riunione#^abc123]]`,
`[[#^abc123]]`, `[[Riunione#Titolo]]`) puntano alla nota nuova: cambia solo
il nome della pagina, alias e frammento restano. Vale anche per un link
Markdown (testo fra quadre e il percorso `Riunione.md#^abc123` fra tonde).
I link dentro il blocco spostato puntano ancora dove puntavano: un
`[[#Titolo]]` o un `[[#^id]]` verso ciò che resta nella partenza diventa
`[[Riunione#Titolo]]`; uno verso ciò che si sposta col blocco resta com'è, e
un `[[Riunione#^id]]` verso ciò che si sposta diventa `[[Progetto#^id]]`.

Seguono anche **le lavagne** che nominano il blocco: i link delle schede di
testo, e le schede di file che ne mostrano un titolo o un `^id`. Una scheda con
un estratto di più sezioni segue solo se se ne vanno tutte, perché mostra una
nota sola. Il resto della lavagna non cambia di un byte.

**Un link per riferimento** (`[testo][rif]`, con `[rif]: destinazione`
altrove) la cui definizione resta dall'altra parte diventa un link normale, con
la sua destinazione e il suo titolo, sia nel blocco sia in ciò che resta. Una
definizione che nomina il blocco, in questa nota o in un'altra, segue come un
link. Le note a piè di pagina che il blocco richiama vanno in fondo alla nota
d'arrivo. Le stesse regole valgono per l'estrazione e per il passaggio su una
lavagna ([Schede vive](live-cards.md)).

**Nella stessa nota** il blocco va in fondo alla nota o alla sezione scelta
e non lascia niente; un titolo dentro ciò che si sposta non è una
destinazione.

## Sul cassetto

Col blocco fuori dalla colonna ([Blocchi](editor-blocks.md)) sono bersagli
anche **le note del cassetto** (le note Markdown dell'albero e delle
appuntate, del vault della nota): la riga si accende col bordo d'accento e
l'etichetta dice «Sposta in «Progetto»». Lasciato lì, il blocco va in fondo a
quella nota col link al suo posto, come «Sposta in…» con le scelte di serie;
il cartellino si posa e il blocco sparisce dalla nota quando le due scritture
sono fatte. Il cassetto offre le sue righe con la porta dei bersagli
(`offerDropTargets`, `kind: "note"`).

## Dove si trova

- `crates/fub-features/src/commands/move_block.rs`: il comando
  `note.block.move`, coi suoi casi in `move_block_tests.rs`; i link che
  seguono, lavagne comprese, in `crates/fub-features/src/carried.rs`;
- `apps/client/src/editors/text/profiles/markdown/blocks/move-to.ts`: le due
  domande e i byte del blocco; la voce del menu e il rilascio sul cassetto in
  `handles.ts`, i bersagli in `drop-targets.ts`
  ([Blocchi](editor-blocks.md));
- `apps/client/src/state/move-block.ts`: la strada dal client al comando, con
  l'annulla;
- `apps/client/src/panels/explorer.ts`: le note del cassetto come bersagli.
