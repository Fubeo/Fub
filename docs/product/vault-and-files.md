# Vault e file

> **Per chi:** chi vuole capire che cosa Fub legge, scrive e conserva.
> **Risultato:** distinguere documenti, stato autorevole e dati ricostruibili.

## Il vault

Un vault è una cartella scelta dall'utente. I path pubblici sono relativi alla
radice e usano `/`; nel contratto sono rappresentati da `DocId`.

Fub non sposta i documenti in un contenitore proprietario. Un file Markdown
resta un file Markdown e può essere aperto da altri strumenti.

```mermaid
flowchart TD
    ROOT["vault/"]
    ROOT --> DOCS["documenti e allegati"]
    ROOT --> SERVICE[".fub/"]
    SERVICE --> AUTH["stato non ricostruibile"]
    SERVICE --> DERIVED["cache e indici ricostruibili"]
    SERVICE --> PLUGIN["dati per-plugin"]
```

## Apertura

L'apertura procede a fasi:

1. riconosce la struttura del vault;
2. rende disponibili albero e operazioni di base;
3. legge e indicizza i documenti;
4. segnala i file non leggibili senza rendere inutilizzabile l'intero vault.

Durante l'indicizzazione il pannello di ricerca e il lanciatore dicono, accanto
al numero dei risultati, che l'indicizzazione è in corso: sono quelli trovati
finora, e alla fine la domanda si rifà da sola.

Il lavoro (`vault.index`) sta nel centro attività: l'anello attorno alla
campanella avanza, e la riga dice il conto («12345 / 170001») con la barra;
finché il lavoro non sa quanti file ha davanti dice solo che è in corso. Alla
fine una riga nello storico conta i file letti, senza avviso. Sul tablet lo
dice anche la barra di stato, che sul telefono non c'è: «Indicizzazione: 12.345
di 170.001». Il conto viene dal `job_progress` del lavoro, non dallo stato del
vault, che dice solo *se* sta indicizzando. I file creati
fuori da Fub mentre il vault è aperto entrano dalla sorveglianza del disco: un
lotto di almeno 200 cambiamenti apre lo stesso lavoro `vault.index`, e il
centro attività lo mostra come quello dell'apertura. I lotti che seguono a
breve ne allungano il totale, così uno script che crea 170.000 file è un
lavoro solo; il lavoro finisce un secondo e mezzo dopo la fine dell'ultimo
lotto, e un lotto lento a leggersi o a scriversi non conta come silenzio. Il
totale è quello dei cambiamenti già arrivati: quanti ne tiene ancora il
sistema operativo non lo sa nessuno. Durante l'apertura la sorveglianza non ne
apre un secondo, e il suo lavoro non si ferma dal centro attività: l'indice
resterebbe indietro rispetto al disco.

Un file o una cartella il cui nome non si scrive in UTF-8, per esempio un nome
in Latin-1 estratto da un vecchio archivio, resta fuori dal vault: non compare
nell'albero, non ferma l'apertura e il log lo annota. Nessun `DocId` lo sa
nominare, quindi nessun documento del vault può trovarsi lì. Una cartella che
non si lascia elencare invece ferma l'apertura: senza il suo contenuto l'elenco
dei documenti sarebbe incompleto, e gli indici poterebbero ciò che non vedono.
Le cartelle che il sistema scrive nella radice di un disco (`lost+found`,
`System Volume Information`, `$RECYCLE.BIN`) stanno fra le cartelle escluse di
serie, quindi un vault nella radice di una chiavetta si apre.

Le righe del `.gitignore` che non sono scritte in UTF-8, spesso un commento in
Latin-1, si saltano con un avviso nel log: le altre valgono e il vault si apre.
Con il vault aperto, un `.gitignore` cambiato vale subito per i file che
riammette e per quelli nuovi; ciò che comincia a escludere ed era già
nell'elenco ne esce alla prossima apertura.

L'anagrafe ricorda i file dell'apertura precedente: da lì Fub riconosce una
nota rinominata ad app chiusa, per esempio da un client di sync, e le fa
seguire icona, bozza e dati per-documento. Serve che il file sia lo stesso, con
lo stesso contenuto. Se combacia una cosa sola, o se le candidate sono più
d'una, Fub non sceglie: icona, bozza e dati restano sotto il nome vecchio e la
raccolta non li tocca. Succede anche quando un client di sync mette la nota sopra
un'altra come file nuovo, o quando il disco cambia i numeri con cui distingue i
file, per esempio dopo un riavvio. Vale lo stesso se l'indicizzazione si è fermata prima
della fine o se qualcosa non si è lasciato spostare.

Il dubbio si rivede a ogni apertura, e l'anagrafe ricorda quali file potrebbero
essere quella nota. Finisce quando la nota si riconosce, quando il nome vecchio
ricompare, o quando di quei file non ne resta nessuno, né nel vault né nel
cestino. In quest'ultimo caso la nota conta come cancellata, e la raccolta
scrive nel log ogni spazio che toglie. Modificare, rinominare o cestinare una
candidata non chiude il dubbio, e un limite di tempo non c'è. Se la rinomina era
certa e soltanto lo spostamento non è finito, Fub lo ritenta anche dopo una
modifica.

Più rinomine in fila si riconoscono tutte, anche quando una nota prende il nome
che un'altra ha appena lasciato, e anche se l'apertura si ferma a metà. Quelle
fatte in Fub non si rifanno se il programma si chiude all'improvviso.

Le rinomine fatte da fuori mentre Fub è aperto seguono le stesse regole, anche
quando arrivano insieme: l'ordine non conta, e con una cartella rinominata
seguono tutte le sue note. Se il nome nuovo era già di una nota che c'è, i dati
restano sotto quello vecchio fino alla prossima apertura.

Se di una rinomina fatta a Fub aperto non arriva notizia, vale come una fatta ad
app chiusa: alla chiusura l'anagrafe scrive il file che aveva letto, non quello
che trova sotto quel nome, e l'apertura dopo riconosce la nota. Non la riconosce,
e i dati restano sotto il nome vecchio, in tre casi: la nota è stata scritta o
cambiata in quella sessione; sotto il nome c'è un altro file che Fub non ha letto
(un altro editor che salva mettendo un file nuovo al posto del vecchio), e poi la
nota sparisce; il disco non sa dire se un file è lo stesso.

Se la nota ha preso il posto di un'altra che non c'è più, non ne eredita niente:
i dati di quella finiscono in uno spazio `~displaced`, la sua bozza si ritrova
fra quelle senza nota (`<nome>~recovery`), la sua icona si toglie. Se invece Fub
riconosce la nota tardi e sotto il nome nuovo ci sono già dati, restano quelli e
in `~displaced` vanno i vecchi.

Due note che si sono scambiate il nome non si riconoscono: icona, bozza e dati
restano sotto il nome che avevano. Una nota nuova creata con il nome vecchio,
mentre il dubbio dura, si ritrova icona, bozza e dati di quella di prima.

Un'anagrafe assente, rotta o di una
versione più nuova si ricostruisce dal vault. Un'anagrafe che il disco non sa
leggere parte vuota allo stesso modo, ma in quella sessione non si riscrive e
la raccolta degli spazi orfani non gira: i dati delle note rinominate restano
dove sono, e le riconosce la prima apertura che torna a leggerla.

La raccolta toglie lo spazio per-documento soltanto di una nota che non c'è più
sul disco, e non gira se le cartelle dei dati dei plugin non si lasciano
elencare. Una nota che le impostazioni escludono dal vault, perché sta in una
cartella di `files.excluded-folders` o perché è un file nascosto, esce
dall'albero e dagli indici ma conserva i suoi dati: togliere l'esclusione la
rimette com'era.

Un documento oltre 64 MiB non si legge per intero. Il parse costa decine di
volte la sorgente, e una nota da qualche centinaio di MB esauriva la memoria a
ogni apertura. Oltre quel limite il documento resta nell'albero e si rinomina,
si sposta, si cestina e torna dal cestino come un allegato, ma non si apre,
non entra negli indici e un salvataggio che lo farebbe crescere oltre è
rifiutato. Il file non viene toccato. La stessa regola vale per ogni formato,
documenti Word e fogli Excel compresi, e un formato può averne una più stretta.

## Modifiche sicure

Le scritture usano una revisione di base. Se il file è cambiato da quando una
modifica è stata calcolata, l'esito è un conflitto, non una sovrascrittura
silenziosa.

Le operazioni principali emettono eventi tipizzati. Rename e cancellazione
aggiornano identità, indici e sessioni attraverso il kernel e l'host, invece di
essere semplici chiamate filesystem dalla UI.

## Indice delle pagine

- [Operazioni sul vault](vault-operazioni.md): destinazione delle note,
  explorer, cattura, `fub://`, bozze, cartelle esterne, import/export;
- [Recupero e versioni](vault-recupero-e-versioni.md): rinomine, cestino,
  versioning, snapshot globale e backup.

## Limiti

- Fub non sincronizza automaticamente il vault con un servizio remoto;
- il backup completo include ogni dato classificato come autorevole;
- eliminare l'intera `.fub/` può perdere impostazioni, organizzazione, bozze,
  versioni e dati di plugin;
- eliminare soltanto una cache è sicuro solo quando il riferimento tecnico la
  dichiara ricostruibile.

La prova del drill storico è tracciata nell'issue
[#7](https://github.com/Fubeo/Fub/issues/7); il suo fixture resta distinto dalla
verifica del protocollo globale #5.
