# Snapshot globale offline

> **Ambito:** lo snapshot dell'intero vault: che cosa contiene, il manifest,
> l'applicazione, la recovery e i comandi.
> **Fonti autorevoli:** `crates/fub-kernel/src/snapshot.rs`,
> `crates/fub-host/src/session/host_commands.rs` e i loro test.

Il quadro di tutti i file su disco è in [on-disk-layout.md](on-disk-layout.md);
il flusso per chi usa Fub è in
[vault, recupero e versioni](../product/vault-recupero-e-versioni.md).

## Che cosa comprende

L'applicazione globale di uno snapshot è distinta dal backup per-file di
`fub.versioning` e dal drill indipendente dell'issue
[#7](https://github.com/Fubeo/Fub/issues/7). Lo scope completo comprende
documenti, allegati, file sconosciuti, `.trash/`, ogni voce autorevole sotto
`.fub/` e lo storage autorevole dei plugin. La configurazione macchina resta
fuori dal vault. Le cache dichiarate ricostruibili non entrano nel manifest:
`.fub/data/plugins/<id>/` è cache solo quando contiene `.fub-cache-root`;
altrimenti è storage autorevole legacy. Le letture e le scritture dei dati di
un plugin scelgono la radice con la stessa regola: se il disco non sa dire se
la radice o il marker ci sono, rispondono con l'errore invece di scegliere.
La prima scrittura di cache posa il marker soltanto dopo aver portato i dati
legacy in `.fub/plugins/<id>/`, sia dal percorso diretto sia da un job. Se la
radice canonica esiste già, le voci passano una per una senza sostituzione.
Un nome presente in entrambe le radici ferma la scrittura di cache: il marker
non si posa e la radice legacy resta autorevole.

## Il manifest

Il modulo `fub_kernel::snapshot` usa un manifest schema 1, ordinato per path
relativo normalizzato. Ogni entry registra classe, proprietario, schema quando
applicabile, dimensione e digest SHA-256. Il kernel non possiede il
`FormatRegistry`: documenti, allegati e sconosciuti usano una sola classe
`user`; settings/organizzazione/drafts/journal, cestino, sidecar e plugin hanno
classi proprie. Il preflight rifiuta versioni future, path assoluti o con
traversal, duplicati, symlink, file speciali, entry mancanti e mismatch di
dimensione o digest.

Un nome che solo Windows non accetta (`Perché?.md`, `CON`, uno spazio in fondo)
entra nello snapshot sugli altri sistemi. Su Windows uno snapshot che ne
contiene uno viene rifiutato alla lettura, con il nome del file, prima di
toccare il vault.

Accanto al manifest, in `manifest.json`, due campi facoltativi portano ciò che
le entry non dicono:

- `folders`: le cartelle in cui non c'era niente da portare, come una cartella
  vuota;
- `modified`: la data di ultima modifica di ogni file, in secondi e nanosecondi
  dal 1970.

Stanno fuori dal digest, che resta quello del contenuto: uno snapshot scritto
prima che esistessero si legge ancora, e una versione di Fub che non li conosce
li ignora. Una cartella con un path non valido o una data senza il suo file
fermano il preflight. Un disco che rifiuta una data non ferma il ripristino: il
file prende la data del momento e il registro lo dice. La data di creazione dei
file e le date delle cartelle non si conservano.

## Applicazione e recovery

La base revision è il digest deterministico del manifest autorevole live.
L'applicazione richiede un vault chiuso/quiescente e una radice canonica priva
di symlink, prende un lock cooperativo stabile sibling, prepara uno staging
privato e ricontrolla la base revision
immediatamente prima del commit. Un record persistente coordina `prepare`,
`commit` e `finalize`: la root precedente resta in un contenitore `.old` finché
la nuova è pubblicata. La recovery startup riconosce solo schema, id e nomi
propri, completa o annulla la fase osservata e non cancella artefatti ignoti.
Se la root pubblicata non corrisponde al manifest atteso e la precedente è
ancora intera, la recovery rimette la precedente al suo posto e sposta la
pubblicata accanto, in un contenitore `.rejected` che non cancella: il vault
si riapre invece di restare bloccato.

Dove la cartella madre non si può scrivere uno snapshot non si applica, e
l'apertura salta la recovery. Si ferma soltanto se accanto alla radice c'è un
record rimasto da prima, che lì non si può risolvere.

Per lo schema 1 la pubblicazione ricrea il contenitore con directory POSIX
`0700` e file `0600`, anche se la sorgente aveva permessi più permissivi:
owner, ACL, xattr e bit executable non fanno parte del manifest e non vengono
preservati. Su Windows non c'è questa normalizzazione POSIX: ACL e proprietà
sono quelle con cui il filesystem crea lo staging (normalmente ereditate dal
parent), non sono rappresentate né garantite dallo snapshot.
Writer cooperativi ottengono all-or-old-or-new. Writer esterni, filesystem senza
rename o fsync durevoli e guasti che impediscono il rollback sono fuori dalla
garanzia universale; l'esito espone una necessità di recovery invece di fingere
atomicità. Alla riapertura le cache escluse sono invalidate e ricostruite.

## I comandi

I comandi dell'host `vault.snapshot.create` (`target`) e `vault.snapshot.apply`
(`source`, `backup`) portano questo protocollo nel registro dei comandi. Le
destinazioni sono path assoluti, nuovi e fuori dal vault. Entrambi chiudono il
vault, lavorano sotto il claim di applicazione e lo riaprono anche dopo un
errore, così la recovery dell'apertura completa o annulla la fase osservata.
È il «chiudi, fai, riapri» di ogni altra riapertura: chi ascolta riceve
`vault_closed` e poi `vault_opened` dello stesso vault, anche se il comando
fallisce, e il vault corrente resta quello di prima.
Se una finestra di documento è aperta su quel vault, l'app rifiuta con
`permission_denied` prima di chiuderlo; la shell le chiude da sé prima di
applicare ([la regola](../architecture/page-leaving.md#riaprire-il-vault-con-finestre-di-documento-aperte)).
Il ripristino legge e valida lo snapshot prima di chiudere il vault. Poi
cattura lo stato attuale e lo scrive in `backup`, e riallinea la base revision
dello snapshot su quella appena catturata prima di applicarlo. La prova a vuoto
esegue gli stessi controlli di destinazione e di lettura senza chiudere niente.
Dopo il ripristino la shell ricarica la finestra, perché ogni stato in memoria
appartiene al contenuto sostituito.

Chiudere Fub durante uno snapshot chiude subito gli altri vault, poi aspetta al
più 30 secondi che quello occupato finisca e si riapra, e chiude anche lui.
Oltre, Fub esce lo stesso e la chiusura dice quale vault è rimasto occupato.
La shell offre i due comandi nel menu File e nel menu del chip del vault. Nel
loro modulo ogni path ha un «Scegli…» che apre il dialogo di sistema: una
cartella esistente per `source`, il dialogo di salvataggio per un nome nuovo in
`target` e `backup`. Il path scelto resta nel campo e arriva al comando di
sempre: non esiste una porta IPC dedicata.

## Il drill dell'issue #7

Il drill backup/restore dell'issue #7 resta una prova offline separata del
fixture storico e del restore completo con `Host`; non è l'applicatore globale
e il suo manifesto indipendente può mantenere l'impronta legacy prevista dal
drill. `fub.versioning::version.restore` resta invece una scrittura CAS di un
solo documento.
