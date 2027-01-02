# Recupero e versioni

> **Ambito:** cestino, rinomine recuperabili, versioning e snapshot globale:
> il comportamento visibile. Parte di [Vault e file](vault-and-files.md).
> Meccanismo in [storage-and-identity.md](../architecture/storage-and-identity.md),
> formato su disco in [on-disk-layout.md](../reference/on-disk-layout.md).

## Rinomine e archiviazione recuperabili

Prima di una rinomina Fub fotografa la revisione del file e le modifiche
necessarie ai backlink. Pubblica quindi un intent schema 1 sotto `.fub/` prima
di spostare dati per-documento o contenuto. Se il processo si interrompe, la
riapertura attende l'indice completo e confronta i byte osservati con la
preimmagine: riprende la rinomina in avanti, completa i backlink già preparati
oppure termina un rollback già dichiarato. Il formato dell'intent e le sue
regole di recupero sono in [on-disk-layout.md](../reference/on-disk-layout.md#stato-del-vault);
le regole che una rinomina deve rispettare sono in
[storage-and-identity.md](../architecture/storage-and-identity.md#rename).

La posizione dei file non basta a giustificare una sovrascrittura. Se compare
una destinazione, cambia la sorgente o entrambe le posizioni sono ambigue, Fub
lascia l'intent ispezionabile e segnala un conflitto. Un record illeggibile o
prodotto da uno schema futuro non blocca il recupero degli altri record. Lo
spazio per-documento rimasto a metà di una migrazione (`*.in-progress`) è
l'unica copia di quei dati: la raccolta degli spazi orfani non lo cancella.

Se la destinazione ha già uno spazio per-documento, per esempio il residuo di
una nota cancellata, i dati della nota rinominata la seguono comunque. Ciò che
occupava la destinazione si sposta accanto, sotto `<nome>~displaced` (poi
`~displaced-2` e così via), con i byte intatti, e l'avviso della rinomina dice
dove. La raccolta non tocca quei nomi. Se le cartelle dei plugin non si leggono,
o uno spazio non si lascia spostare per un guasto del disco, una rinomina fatta
da Fub si ferma prima di muovere il file e riporta indietro ciò che aveva già
spostato. Una rinomina fatta da
un'altra applicazione arriva a file già spostato: i dati restano sotto il nome
vecchio e l'avviso lo segnala. La raccolta non li tocca e Fub ritenta alla
prossima apertura ([come riconosce una rinomina](vault-and-files.md)).

Un ripristino dal cestino riporta i dati insieme al file. Se le cartelle dei
plugin non si leggono, o uno spazio non si lascia spostare, il ripristino non
riesce e la nota resta nel cestino con tutto ciò che è suo.

`vault.archive` applica la stessa regola a un insieme di file. Verifica tutte le
sorgenti, le revisioni e le destinazioni prima della prima mossa e pubblica un
record durevole dell'intero batch. Dopo ogni file registra l'avanzamento. Una
riapertura può quindi riconciliare sia una mossa già registrata sia una mossa
conclusa appena prima dell'interruzione, senza ripeterla e senza toccare una
destinazione estranea. Se una nota dell'insieme ne nomina un'altra, spostarla
ne cambia il testo: quel cambiamento è dell'archiviazione stessa, non un
conflitto, e la nota si sposta con le altre. Una nota cambiata da altri dopo il
comando resta invece dov'è, e l'esito la nomina; resta dov'è anche quando, a
metà, la riscrittura di un collegamento non è riuscita e non si sa più di chi
sia il cambiamento. I file completati formano un'unica operazione annullabile
nell'esito del comando.

Se un'archiviazione interrotta finisce con note rimaste indietro proprio quando
se ne chiede un'altra, l'esito parla di quella di prima: la sua cartella, le
note da guardare e l'annullamento delle sue mosse. Le note appena scelte non si
muovono, e l'avviso dice di archiviarle di nuovo. La prova a vuoto nomina le
note che non si possono spostare: ne basta una perché non si muova nessuna.

## Cestino

La cancellazione sposta la voce nel cestino del vault. Un sidecar può ricordare
la posizione originale e consentire il ripristino.

Cestinando una nota aperta dall'albero o dai menu, le ultime parole scritte si
salvano prima: nel cestino va la nota com'è a schermo, e «Annulla» la riporta
intera. Se non si riescono a salvare (il disco rifiuta, il file è cambiato da
fuori) la nota resta dov'è e un avviso lo dice; tra più note scelte insieme
restano solo quelle. Se è il cestino a rifiutarla, l'avviso dice quale nota.

Il sidecar è un aiuto, non l'unica copia della nota. Se manca o non è
compatibile, il comportamento di degrado deve preservare il contenuto e usare
una destinazione sicura. Un sidecar presente che il disco non sa leggere non
vale come assente: l'elenco del cestino e il ripristino si fermano con l'errore
invece di rimettere la nota nella radice.

Il cestino è piatto, quindi per una nota di una cartella il sidecar è l'unico
posto che ricorda da dove veniva. Se non si scrive, la nota torna dov'era e la
cancellazione fallisce con l'errore. Una nota della radice si cestina lo stesso,
perché il nome basta a riportarla.

Se il posto d'origine è occupato, il pannello chiede con che nome ripristinare:
la nota torna nella sua cartella col nome scritto, o altrove se si scrive un
path dalla radice del vault (`Archivio/Nota`, o `/Nota` per la radice). La
domanda resta aperta finché il nome scelto non va bene. «Svuota il cestino» vale
solo per le voci che c'erano quando lo si è chiesto: se intanto il cestino
cambia, la domanda si chiude e non torna da sé.

Finché una nota sta nel cestino, i suoi dati per-documento restano, ma non sotto
il suo path: il path è l'identità di una nota viva, e una nota cestinata lo
lascia libero. La cestinatura li parcheggia sotto l'identità che la voce ha nel
cestino e mette nel sidecar l'organizzazione della nota (icona, posto fra le
appuntate, posto nell'ordine della sua cartella); la storia delle versioni
segue la stessa regola. Una nota nuova che riprende quel path parte quindi da
zero, senza ereditare niente da quella cestinata, e un ripristino altrove non
porta via ciò che appartiene alla nota che ha preso il path. Il ripristino
riporta tutto sotto il path d'arrivo, anche se non è quello d'origine; se lì
c'è già uno spazio per-documento vale la regola delle rinomine
(`~displaced`), e un'icona già scelta per la nota che occupa quel path non si
sovrascrive. L'ordine a mano torna soltanto se la nota rientra nella stessa
cartella.

La raccolta degli spazi orfani conserva lo stato parcheggiato di ogni voce che
è ancora nel cestino e toglie quello delle altre. Una voce cestinata da una
versione precedente di Fub, o senza sidecar come quelle cestinate da Obsidian,
non ha parcheggiato niente e non dice la sua cartella: la raccolta conserva i
dati di ogni nota con quel nome, in qualunque cartella. Al ripristino di una voce
così i dati seguono la nota solo se il path d'origine è libero; se lo occupa una
nota viva Fub non indovina di chi siano, li lascia dove stanno e lo dice con un
avviso. Una nota che `trash.os` ha messo nel cestino del sistema non lascia
niente sotto il suo path: i dati dei plugin passano sotto un'identità che nessuna
voce del cestino tiene, e la prossima raccolta li toglie; icona, puntina e posto
nell'elenco si dimenticano; resta la storia delle versioni. Se la nota ripiega
sul cestino interno, lo stato si parcheggia come sempre. Se il disco non sa dire se il cestino c'è, se il cestino
non si elenca, o se un sidecar presente non si legge o viene da una versione più
nuova di Fub, la raccolta si ferma invece di indovinare da quale cartella
venisse la nota. Anche l'elenco del cestino risponde con l'errore invece di
mostrarsi vuoto.

L'impostazione di vault `files.trash` sceglie dove finisce una nota cancellata
dalla shell. `vault` (default) usa il cestino interno. `system` usa il comando
`trash.os`, che prova il cestino del sistema operativo e, se non è disponibile,
sposta la nota nel cestino interno; l'esito del comando segnala il ripiego con
un messaggio, lo stesso dalla shell e dalla palette. Col cestino
del vault la cancellazione non chiede conferma e offre «Annulla» nell'avviso;
col cestino di sistema, da cui Fub non può ripristinare, chiede conferma; la
chiede anche se le impostazioni non si leggono.
Svuotare il cestino interno resta un comando irreversibile separato.

Svuotare cancella soltanto le voci di cui Fub ha registrato l'arrivo. Una voce
senza sidecar resta nel cestino: l'ha messa lì un altro programma, come Obsidian,
oppure sta ancora arrivando da un'altra finestra. Si ripristina dal pannello o si
toglie a mano dalla cartella `.trash`.

Il pannello Cestino chiede prima di svuotare: la domanda, col numero di voci
che spariranno, prende il posto di «Svuota il cestino» con il sì e
«Annulla», e dice quante voci restano. Se svuotare non cancellerebbe niente, al
posto del bottone c'è soltanto quella frase; anche l'esito del comando conta le
voci rimaste. Se il nome d'origine di una voce è di nuovo occupato,
«Ripristina» chiede con che nome rimetterla, sotto la voce stessa, con un
nome libero già proposto nel campo. In entrambe Esc vale come «Annulla» e
riporta il fuoco sul bottone che ha aperto la domanda. Le domande non si
ricordano: al riavvio il cestino si riapre con i soli bottoni, e una domanda
salvata da una versione di prima si ignora e si cancella. Lo stesso vale per
il ripristino di una versione del server nel pannello «Versioni
sincronizzate» e per «Ritira il sito» e «Torna a questa versione» nel pannello
«Pubblicazione».

Il meccanismo (coda, journal, lock) è in
[storage-and-identity.md](../architecture/storage-and-identity.md#cancellazione);
i byte del sidecar e di `.trash/` sono in
[on-disk-layout.md](../reference/on-disk-layout.md#cestino).

## Versioning

Il versioning conserva snapshot del contenuto. L'impostazione del vault
`versioning.enabled` (accesa di serie) decide se ne nascono di nuovi, e vale
dalla scrittura successiva, senza riaprire il vault. Spenta, la storia già
registrata resta leggibile e segue le note rinominate o cancellate. Il
ripristino vale anche da spenta: `version.restore` mette da sé in cronologia il
contenuto che sta per sostituire, e se non riesce a salvarlo si rifiuta e non
scrive niente; l'annulla torna a quel contenuto. `version.restore` cattura la revisione
del documento, quindi verifica che il riferimento alla versione esista e che il
blob sia leggibile e integro (dimensione e impronta FNV-1a). La scrittura
condizionata usa quella revisione come confronto e scambio (CAS). Per gli writer
cooperativi, una modifica intervenuta durante la lettura viene rifiutata come
conflitto. Per gli writer esterni il controllo è best-effort: una modifica già
osservabile al confronto produce lo stesso conflitto. Un riferimento o un blob
non valido e gli errori di lettura o confronto non modificano il documento. Un
conflitto può però aver già fotografato il contenuto di adesso: quella versione
resta nell'indice. Anche un errore di scrittura lascia intatto il valore
precedente, perché il file si sostituisce intero; symlink, hardlink e file non
regolari non si scrivono, e il ripristino risponde con l'errore.

Il pannello Cronologia mostra le versioni, la più recente in cima, con la data
nella lingua dell'interfaccia (in italiano `18/11/2026 14:27`), come l'albero
descritto [più sotto](#lalbero-lanteprima-nella-pagina-e-i-rami). Una shell che
non sa disegnare l'albero mostra invece un elenco: ogni riga porta
il triangolo delle sezioni; scelta, si apre (il triangolo gira) e mostra la
versione; scelta di nuovo, si richiude. Da tastiera si apre con Invio o Spazio.
Una nota senza versioni dice perché: quando nasce la prima (al primo
salvataggio di una modifica, poi una a ogni salvataggio o, con
`versioning.interval`, una per intervallo nelle ultime 24 ore più l'ultima);
che il file supera il tetto e non avrà versioni; o che il versioning è spento,
e che si riaccende in Impostazioni › Vault, alla voce «Versioning». In
quest'ultimo caso sotto il testo c'è il bottone «Apri le Impostazioni», che le
apre su quella sezione: la vista risponde all'azione con l'intento
`fub.settings.open` (vedi [ipc-contract.md](../reference/ipc-contract.md)).

Nell'elenco il pannello mostra il testo di una versione oppure il suo confronto
riga per riga con la nota attuale. Il testo di una versione si può anche
copiare negli appunti, senza scrivere nel vault. Il confronto riassume le righe uguali
lontane dai cambiamenti e dichiara quante righe non mostra oltre il limite del
pannello. Se una delle due versioni non è testo, o la parte diversa è troppo
grande, il pannello lo dice invece di calcolarlo.

«Ripristina» chiede prima di scrivere: «Sì, ripristina» o «Annulla», al posto
del bottone. Esc vale come «Annulla» e riporta il fuoco su «Ripristina». La
domanda non si ricorda: l'anteprima aperta torna al riavvio, la domanda no, e
la cronologia si riapre con il solo bottone.

Quando riesce, il ripristino è una scrittura normale: non cancella niente —
ciò che c'era dopo resta in un ramo della cronologia — e sposta la versione
corrente su quella scelta. Se poi si continua a scrivere, la nuova versione si
innesta lì, formando un ramo accanto a quello precedente. Quando esiste una
versione precedente, il comando dichiara anche il ripristino inverso verso la
versione corrente di prima. Dopo un «Sì, ripristina» il pannello lo offre come
«Annulla», accanto alla riga «Ripristinata la versione del …»: esegue quel
ripristino inverso, non un meccanismo suo, e torna alla versione di prima.
L'offerta vale finché la nota resta quella del ripristino: una scrittura dopo
la toglie, un ripristino rifiutato no.

Una versione può anche nascere a mano, con `version.keep`: conserva un testo
dato (`doc`, `text`, `note`) senza toccare il file, con una nota obbligatoria
che dice perché c'è. È ciò che fa «Usa la versione su disco» in un conflitto:
prima di scartare il testo dell'utente lo conserva con la nota «Testo scartato
nel conflitto del …», e rilegge il disco solo dopo che la conservazione è
riuscita. Se la conservazione fallisce non si scarta niente, il conflitto resta
aperto e l'avviso dice perché. Se il testo è conservato ma il disco non si
rilegge, il conflitto resta aperto e l'avviso dice che il testo è già nella
Cronologia; ripetere la scelta sullo stesso testo non crea una seconda
versione uguale. Senza la Cronologia montata, o su un foglio di
calcolo (dove il testo in Fub è un giornale, non il file), la conferma avverte
che il testo andrà perso, e così la descrizione del comando nella palette.
Lo stesso vale nella [finestra documento a parte](../architecture/document-model.md#il-testo-non-salvato): «Scarta le modifiche locali»
conserva prima nella Cronologia il testo della finestra, attraverso la
finestra principale, e lo scarta solo a conservazione riuscita; la conferma,
dentro la finestra, dice se il testo resterà o andrà perso. Il pannello mostra la nota al posto della
variazione e in cima all'anteprima. Un testo conservato
non è il disco: «Versione attuale» resta sull'ultima fotografia del file, e il
ripristino inverso torna a quella. `version.keep` funziona anche a versioning
spento.

Le versioni si diradano a ogni nuova versione della nota: nelle ultime 24 ore
tutte, o una per `versioning.interval` (minuti, 0 di serie); fino a 7 giorni una
per ora, poi una al giorno fino a `versioning.retention` (giorni: 90 di serie, 0
per sempre); oltre, solo la più recente. I testi conservati con una nota non
si diradano mai e non contano nelle fasce. `version.clear` svuota la cronologia
del vault anche a versioning spento, con conferma rafforzata e senza ritorno.

Un file oltre 64 MiB non ha versioni: il versioning non lo apre e non lo
copia, e una scrittura su di lui passa senza fotografia, come a versioning
spento. Per la stessa ragione il ripristino rifiuta di sostituire una nota
cresciuta oltre quel limite, e il pannello non la legge per confrontarla.
L'anteprima nella pagina mostra e confronta testi fino a 4 MiB: se è la nota di
adesso a superarli, o a non essere testo, la banda non dice niente delle
differenze e il bottone del confronto riporta al testo della versione.

Una versione il cui contenuto è sparito dallo store, o non corrisponde più a
dimensione e impronta, non si apre: un avviso dice perché, e il pannello resta
con l'elenco e le altre versioni. Se si rompe mentre la si guarda, l'anteprima
si chiude al ridisegno seguente.

### L'albero, l'anteprima nella pagina e i rami

Il pannello della Cronologia (`fub:history-tree`) mostra le versioni come un
albero a corsie: la linea viva a sinistra con l'indicatore «sei qui» sulla
testa corrente e i rami laterali accanto quando si riparte da una versione
precedente. Se di una nota ci sono solo testi conservati a mano, nessuno è la
versione del disco: «sei qui» non compare e ognuno si può ripristinare. Tre o più versioni consecutive sulla linea viva senza note né rami
si piegano in una sola riga apribile con un clic. Il numero accanto al titolo
del riquadro conta tutte le versioni, anche le piegate, e manca quando la nota
non ne ha. Selezionando una versione
passata, l'anteprima si apre direttamente al posto della nota con una banda
superiore (confronto con la versione attuale, ripristino, copia del testo e
chiusura con `Esc`). Una nota si confronta a blocchi; un altro file di testo
riga per riga, con le righe aggiunte segnate e quelle sparite barrate al loro
posto. Dopo un ripristino un avviso offre «Annulla» per
tornare subito alla testa precedente, mentre alla prima biforcazione della
sessione un avviso spiega che la versione successiva resta nel proprio ramo.

I file dello store e le loro regole di scrittura sono in
[versioning-store.md](../reference/versioning-store.md).


## Snapshot globale e backup

Lo snapshot globale offline comprende l'intero stato autorevole del vault:
documenti, allegati, file sconosciuti, `.trash/`, stato autorevole sotto
`.fub/` e storage autorevole dei plugin, con le cartelle vuote e la data di
modifica di ogni file. La configurazione macchina è esclusa.
Le cache dichiarate ricostruibili vengono invalidate e ricostruite alla
riapertura, non copiate come se fossero autorità. In particolare,
`.fub/data/plugins/<id>/` è cache soltanto se contiene `.fub-cache-root`; senza
quel marker resta storage autorevole legacy.

Uno snapshot rifiutato dice nella lingua dell'app perché e che cosa fare, col
nome del file coinvolto; i dettagli tecnici vanno nel log.

Il meccanismo dello snapshot (manifest schema 1, preflight, staging, recovery
al crash e lock sibling) è in
[storage-and-identity.md](../architecture/storage-and-identity.md#snapshot-globale);
il formato su disco del contenitore è in
[vault-snapshot.md](../reference/vault-snapshot.md).

Questo flusso è distinto da `fub.versioning`:
`version.restore` ripristina un solo documento con CAS per-file e non è una
transazione dell'intero vault. È distinto anche dal drill backup/restore offline
dell'issue [#7](https://github.com/Fubeo/Fub/issues/7), che conserva il proprio
fixture e manifesto indipendente. La feature `fub.backup` resta invece uno
snapshot namespaced dei file nello stesso vault: note, allegati e i tipi che Fub
non riconosce. Copia i byte, mai il testo: un `.docx`, un PDF o una nota con un
encoding suo entrano e tornano byte per byte, e il ripristino scrive soltanto
dove il nome è ancora libero. Un nome occupato da un file che Fub non guarda
resta com'è, si conta nell'esito, e gli altri file tornano lo stesso. Il pannello
dice com'è andato il ripristino. Ogni snapshot contiene i file per intero: chi ha
molti allegati grandi li lascia fuori spegnendo `backup.attachments`, in
Impostazioni › Copie e sincronizzazione; le note entrano sempre.
Un file che non si legge non ferma il backup: lo snapshot nasce con il resto,
l'esito è parziale e il pannello nomina i primi cinque file saltati con il perché
e conta gli altri; uno
snapshot parziale non fa ruotare via i precedenti. Gli snapshot prendono il
nome dal giorno, e un secondo backup nello stesso giorno sostituisce il
precedente soltanto a copia finita. Se quel backup salta dei file, la copia che
lo snapshot sostituito aveva di ciascuno passa (verificata sull'inventario) nello
snapshot nuovo: nessun file perde la sua copia. Se quella copia non si rilegge,
il backup si ferma con un errore che nomina il file e lo snapshot di prima dello stesso giorno resta
com'era. La copia nuova si scrive nell'altra cartella
del giorno (`<data>.1/`), il manifest `snapshots.json` passa a lei e solo allora
la vecchia si cancella (se non si lascia cancellare, il backup è comunque
riuscito): un guasto a metà lascia intero lo snapshot precedente.
Accanto alla cartella di ogni snapshot sta il suo inventario
(`<data>.files.json`, o `<data>.1.files.json`): path, dimensione e impronta di
ogni file copiato. Il ripristino lo confronta con le copie prima di creare
qualsiasi file: una copia mancante, troncata o alterata ferma il ripristino con
un errore che la nomina, invece di riportare meno file dichiarando di esserci
riuscito. Gli snapshot scritti prima dell'inventario si controllano sul numero
di file che il manifest ricorda. Dopo ogni backup riuscito restano gli snapshot più recenti indicati da
`backup.keep` (10 di serie; 0 li tiene tutti). Un manifest scritto da una
versione più recente di Fub non si usa e non si riscrive; i campi che questa
versione non conosce tornano su disco come erano.
