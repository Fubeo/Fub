//! Le frasi dei lavori in background che un lavoro non scrive da sé: perché
//! non è partito, che è stato fermato, che la lettura del vault si è
//! interrotta. Le dicono il runner e [`JobHost`](crate::jobs::JobHost); le
//! risolve [`job_phrases`](crate::job_phrases).

use super::*;

pub(super) fn lavori_it(it: StringCatalog) -> StringCatalog {
    it.with(
        "host.job.component_closing",
        "L'operazione non è partita: il componente che la esegue si sta spegnendo. \
         Riprova quando è di nuovo acceso.",
    )
    .with(
        "host.job.vault_closing",
        "L'operazione non è partita: il vault si sta chiudendo. Riaprilo e ripetila.",
    )
    .with(
        "host.job.pool_stopped",
        "L'operazione non è partita: per un guasto Fub ha smesso di eseguire i lavori \
         di questo vault. Chiudilo, riaprilo e ripetila.",
    )
    .with(
        "host.job.not_mounted",
        "Il componente «{component}» è spento o non c'è: accendilo nelle impostazioni e riprova.",
    )
    .with(
        "host.job.cancelled_before",
        "L'operazione è stata annullata prima di partire.",
    )
    .with("host.job.cancelled", "L'operazione è stata fermata.")
    .with(
        "host.job.index_stopped",
        "La lettura del vault è stata fermata: la ricerca trova solo una parte delle note. \
         Chiudi e riapri il vault per completarla.",
    )
    .with(
        "host.job.index_failed",
        "La lettura del vault si è interrotta per un guasto: la ricerca può trovare solo una \
         parte delle note. Chiudi e riapri il vault. Dettaglio: {reason}",
    )
    .with(
        "host.job.index_not_rebuilt",
        "L'indice non è stato rifatto: Fub non riesce a leggere un file o una cartella del \
         vault. Controlla che si possa aprire e riprova. Dettaglio: {reason}",
    )
    .with(
        "host.job.vault_folder_gone",
        "L'indice non è stato rifatto: la cartella del vault non c'è più, quindi Fub ha tenuto \
         quello che aveva. Rimetti la cartella al suo posto, poi chiudi e riapri il vault.",
    )
    .with(
        "host.job.no_threads",
        "Il vault non si apre: il sistema non lascia avviare altri lavori a Fub. Chiudi \
         qualche programma e riprova. Dettaglio: {reason}",
    )
}

pub(super) fn lavori_en(en: StringCatalog) -> StringCatalog {
    en.with(
        "host.job.component_closing",
        "The operation did not start: the component that runs it is turning off. \
         Try again when it is back on.",
    )
    .with(
        "host.job.vault_closing",
        "The operation did not start: the vault is closing. Reopen it and repeat.",
    )
    .with(
        "host.job.pool_stopped",
        "The operation did not start: after a fault Fub stopped running the background work \
         of this vault. Close it, reopen it and repeat.",
    )
    .with(
        "host.job.not_mounted",
        "The component “{component}” is off or missing: turn it on in the settings and try again.",
    )
    .with(
        "host.job.cancelled_before",
        "The operation was cancelled before it started.",
    )
    .with("host.job.cancelled", "The operation was stopped.")
    .with(
        "host.job.index_stopped",
        "Reading the vault was stopped: search finds only part of the notes. \
         Close and reopen the vault to complete it.",
    )
    .with(
        "host.job.index_failed",
        "Reading the vault was interrupted by a fault: search may find only part of the \
         notes. Close and reopen the vault. Detail: {reason}",
    )
    .with(
        "host.job.index_not_rebuilt",
        "The index was not rebuilt: Fub cannot read a file or folder of the vault. Check that \
         it can be opened and try again. Detail: {reason}",
    )
    .with(
        "host.job.vault_folder_gone",
        "The index was not rebuilt: the vault folder is no longer there, so Fub kept what it \
         had. Put the folder back in its place, then close and reopen the vault.",
    )
    .with(
        "host.job.no_threads",
        "The vault does not open: the system does not let Fub start more work. Close some \
         programs and try again. Detail: {reason}",
    )
}
