//! I testi dello snapshot completo del vault: comandi, parametri, piani ed esiti.

use super::*;

pub(super) fn snapshot_it(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with("host.snapshot.create.title", "Snapshot completo del vault")
        .with("host.snapshot.create.desc", "Chiude il vault, ne copia ogni voce autorevole in una cartella esterna nuova e lo riapre.")
        .with("host.snapshot.apply.title", "Ripristina uno snapshot completo")
        .with("host.snapshot.apply.desc", "Salva lo stato attuale in una cartella esterna nuova, poi sostituisce il contenuto del vault con lo snapshot e lo riapre.")
        .with("host.param.snapshot_target", "Cartella di destinazione (path assoluto)")
        .with("host.param.snapshot_source", "Snapshot da ripristinare (path assoluto)")
        .with("host.param.snapshot_backup", "Dove salvare lo stato attuale (path assoluto)")
        .with("host.snapshot.plan.create", "Copia ogni voce autorevole di «{root}» in «{target}». Il vault si chiude e si riapre.")
        .with("host.snapshot.plan.apply", "Sostituisce il contenuto di «{root}» con le {count} voci di «{source}». Lo stato attuale viene salvato prima in «{backup}».")
        .with("host.snapshot.done.create", "Snapshot completo scritto in «{target}»: {count} voci.")
        .with("host.snapshot.done.apply", "Vault ripristinato da «{source}»: {count} voci. Lo stato precedente è in «{backup}».")
        .with("host.snapshot.distinct", "Lo snapshot e il backup devono essere cartelle distinte.")
        .with("host.snapshot.unreadable", "Non è uno snapshot leggibile: {path}")
        .with("host.snapshot.invalid_root", "La cartella del vault non si può usare per uno snapshot: {path}.")
        .with("host.snapshot.bad_path", "«{path}» ha un nome che uno snapshot non ammette. Rinominalo e riprova.")
        .with("host.snapshot.special", "«{path}» è un collegamento o un file speciale, e uno snapshot completo contiene solo file e cartelle. Spostalo altrove e riprova.")
        .with("host.snapshot.damaged", "Lo snapshot è danneggiato o incompleto ({path}), quindi non si può ripristinare. Scegline un altro.")
        .with("host.snapshot.newer", "Lo snapshot viene da una versione più recente di Fub ({path}). Aggiorna Fub e riprova.")
        .with("host.snapshot.other_schema", "Lo snapshot contiene dati in un formato che questa versione di Fub non legge ({path}).")
        .with("host.snapshot.changed", "Il vault è cambiato mentre Fub preparava il ripristino, quindi non è stato toccato. Riprova.")
        .with("host.snapshot.interrupted", "Il ripristino si è interrotto a metà. Chiudi e riapri il vault: Fub lo porta a termine o rimette lo stato di prima.")
        .with("host.snapshot.bad_recovery", "Le informazioni su un ripristino interrotto non si leggono ({path}), quindi Fub non prosegue per non perdere dati.")
        .with("host.snapshot.io", "Lo snapshot si è fermato su «{path}»: {reason}. Controlla i permessi e lo spazio libero, poi riprova.")
        .with("host.snapshot.failed", "Lo snapshot non è riuscito: {reason}")
}

pub(super) fn snapshot_en(catalog: StringCatalog) -> StringCatalog {
    catalog
        .with("host.snapshot.create.title", "Full vault snapshot")
        .with("host.snapshot.create.desc", "Closes the vault, copies every authoritative entry into a new external folder and reopens it.")
        .with("host.snapshot.apply.title", "Restore a full snapshot")
        .with("host.snapshot.apply.desc", "Saves the current state into a new external folder, then replaces the vault content with the snapshot and reopens it.")
        .with("host.param.snapshot_target", "Destination folder (absolute path)")
        .with("host.param.snapshot_source", "Snapshot to restore (absolute path)")
        .with("host.param.snapshot_backup", "Where to save the current state (absolute path)")
        .with("host.snapshot.plan.create", "Copies every authoritative entry of “{root}” into “{target}”. The vault closes and reopens.")
        .with("host.snapshot.plan.apply", "Replaces the content of “{root}” with the {count} entries of “{source}”. The current state is saved first in “{backup}”.")
        .with("host.snapshot.done.create", "Full snapshot written to “{target}”: {count} entries.")
        .with("host.snapshot.done.apply", "Vault restored from “{source}”: {count} entries. The previous state is in “{backup}”.")
        .with("host.snapshot.distinct", "The snapshot and the backup must be different folders.")
        .with("host.snapshot.unreadable", "Not a readable snapshot: {path}")
        .with("host.snapshot.invalid_root", "The vault folder cannot be used for a snapshot: {path}.")
        .with("host.snapshot.bad_path", "“{path}” has a name a snapshot does not allow. Rename it and try again.")
        .with("host.snapshot.special", "“{path}” is a link or a special file, and a full snapshot only holds files and folders. Move it elsewhere and try again.")
        .with("host.snapshot.damaged", "The snapshot is damaged or incomplete ({path}), so it cannot be restored. Choose another one.")
        .with("host.snapshot.newer", "The snapshot comes from a newer version of Fub ({path}). Update Fub and try again.")
        .with("host.snapshot.other_schema", "The snapshot holds data in a format this version of Fub does not read ({path}).")
        .with("host.snapshot.changed", "The vault changed while Fub was preparing the restore, so it was left untouched. Try again.")
        .with("host.snapshot.interrupted", "The restore stopped halfway. Close and reopen the vault: Fub completes it or puts the previous state back.")
        .with("host.snapshot.bad_recovery", "The details of an interrupted restore cannot be read ({path}), so Fub does not go on, to avoid losing data.")
        .with("host.snapshot.io", "The snapshot stopped at “{path}”: {reason}. Check the permissions and the free space, then try again.")
        .with("host.snapshot.failed", "The snapshot failed: {reason}")
}
