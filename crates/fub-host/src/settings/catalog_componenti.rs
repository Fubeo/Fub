//! I rifiuti dei componenti installati e del loro catalogo firmato, in ogni
//! lingua: li scrivono `fub-wasm-host` e i comandi IPC della shell, e li legge
//! chi installa. Fuori da `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane dei componenti installati.
pub(super) fn componenti_it(it: StringCatalog) -> StringCatalog {
    it
        .with("host.wasm.source_folder", "Il file del componente va scelto col percorso intero, cartella compresa.")
        .with("host.wasm.source_name", "Il percorso scelto non porta a un file.")
        .with("host.wasm.source_file", "Il componente si installa da un file vero, non da una cartella né da un collegamento.")
        .with("host.wasm.source_size", "Il file del componente supera il limite di {max} MiB.")
        .with("host.wasm.inventory_fields", "L'elenco dei componenti installati ha campi che questa versione di Fub non conosce ({fields}): resta com'è.")
        .with("host.wasm.inventory_unreadable", "L'elenco dei componenti installati non si legge ({error}): resta com'è.")
        .with("host.wasm.inventory_schema", "L'elenco dei componenti installati viene da una versione di Fub che questa non conosce (formato {version}): resta com'è.")
        .with("host.wasm.inventory_broken", "L'elenco dei componenti installati è rovinato (campo «{field}»): resta com'è.")
        .with("host.wasm.inventory_changed", "L'elenco dei componenti installati è cambiato intanto: riapri la pagina e riprova.")
        .with("host.wasm.installations_exhausted", "Non ci sono più numeri liberi per un'altra installazione.")
        .with("host.wasm.installation_missing", "Questo componente non è più fra quelli installati.")
        .with("host.wasm.installation_damaged", "Il file di questo componente è cambiato dopo l'installazione: rimuovilo e installalo di nuovo.")
        .with("host.wasm.already_installed", "«{id}» è già installato alla versione {installed}; quella scelta è la {candidate}.")
        .with("host.wasm.abi", "Il componente è fatto per una versione dei componenti che Fub non serve («{version}»).")
        .with("host.wasm.release_revoked", "Questa versione è stata ritirata: serve un catalogo firmato più recente del ritiro.")
        .with("host.wasm.component_revoked", "Il componente è stato ritirato: serve una nuova versione firmata.")
        .with("host.wasm.update_identity", "L'aggiornamento deve essere dello stesso componente: serve «{expected}», il file scelto è «{candidate}».")
        .with("host.wasm.manifest_identity", "Il componente non dichiara un id, un nome o una versione validi.")
        .with("host.wasm.manifest_name", "Il componente dichiara «{name}», un nome che non può usare.")
        .with("host.wasm.manifest_setting", "Il componente dichiara l'impostazione «{name}» due volte, o con un nome riservato ai permessi.")
        .with("host.wasm.manifest_timers", "Il componente dichiara un timer senza nome o due volte lo stesso.")
        .with("host.wasm.manifest_uses", "Il componente dichiara un componente facoltativo senza nome o due volte lo stesso.")
        .with("host.wasm.manifest_download", "Il componente si dichiara da scaricare senza dire la sua dimensione o un'impronta valida.")
        .with("host.wasm.files", "Fub non riesce a leggere o scrivere i file dei componenti: {error}")
        .with("host.wasm.no_config_dir", "I componenti installati non ci sono, perché su questo computer Fub non ha una cartella di configurazione.")
        .with("host.wasm.unfinished", "L'operazione sui componenti si è interrotta: {error}")
        .with("host.wasm.installation_id", "«{id}» non è il numero di un'installazione.")
        .with("host.wasm.clock", "L'orologio di questo computer dà una data che il catalogo non può usare.")
        .with("host.wasm.catalog_off", "Il catalogo dei componenti non è configurato su questo computer.")
        .with("host.wasm.catalog_keys", "Il catalogo dei componenti è configurato senza nessuna chiave di cui fidarsi.")
        .with("host.wasm.catalog_trust", "La configurazione del catalogo dei componenti non si legge: {error}")
        .with("host.wasm.catalog_generation", "La configurazione del catalogo dei componenti ha un numero di edizione non valido («{value}»).")
        .with("host.wasm.catalog_feed", "Il catalogo firmato dei componenti non si legge: {error}")
        .with("host.wasm.config_unreadable", "Il file «{file}» della configurazione di Fub non si legge: {error}")
        .with("host.wasm.config_size", "Il file «{file}» della configurazione di Fub è troppo grande.")
        .with("host.wasm.limited_chosen", "L'avvio limitato è stato scelto nella configurazione di questo computer.")
        .with("host.wasm.timeout", "Il componente non ha risposto entro il tempo concesso ed è stato fermato.")
        .with("host.wasm.crashed", "Il componente è caduto: {error}")
        .with("host.wasm.limited_unreadable", "La scelta dell'avvio limitato non si legge: {error}")
}

/// Come [`componenti_it`], in inglese.
pub(super) fn componenti_en(en: StringCatalog) -> StringCatalog {
    en
        .with("host.wasm.source_folder", "Choose the component file with its full path, folder included.")
        .with("host.wasm.source_name", "The chosen path does not lead to a file.")
        .with("host.wasm.source_file", "A component installs from a real file, not from a folder or a link.")
        .with("host.wasm.source_size", "The component file is over the {max} MiB limit.")
        .with("host.wasm.inventory_fields", "The list of installed components has fields this version of Fub does not know ({fields}): it is left as it is.")
        .with("host.wasm.inventory_unreadable", "The list of installed components cannot be read ({error}): it is left as it is.")
        .with("host.wasm.inventory_schema", "The list of installed components comes from a version of Fub this one does not know (format {version}): it is left as it is.")
        .with("host.wasm.inventory_broken", "The list of installed components is damaged (field “{field}”): it is left as it is.")
        .with("host.wasm.inventory_changed", "The list of installed components changed in the meantime: reopen the page and try again.")
        .with("host.wasm.installations_exhausted", "There are no free numbers left for another installation.")
        .with("host.wasm.installation_missing", "This component is no longer among the installed ones.")
        .with("host.wasm.installation_damaged", "This component's file changed after it was installed: remove it and install it again.")
        .with("host.wasm.already_installed", "“{id}” is already installed at version {installed}; the chosen one is {candidate}.")
        .with("host.wasm.abi", "The component is made for a component version Fub does not serve (“{version}”).")
        .with("host.wasm.release_revoked", "This release was withdrawn: a signed catalog newer than the withdrawal is needed.")
        .with("host.wasm.component_revoked", "The component was withdrawn: a new signed release is needed.")
        .with("host.wasm.update_identity", "The update must be of the same component: “{expected}” is needed, the chosen file is “{candidate}”.")
        .with("host.wasm.manifest_identity", "The component does not declare a valid id, name or version.")
        .with("host.wasm.manifest_name", "The component declares “{name}”, a name it cannot use.")
        .with("host.wasm.manifest_setting", "The component declares the setting “{name}” twice, or with a name reserved for permissions.")
        .with("host.wasm.manifest_timers", "The component declares a timer with no name, or the same one twice.")
        .with("host.wasm.manifest_uses", "The component declares an optional component with no name, or the same one twice.")
        .with("host.wasm.manifest_download", "The component says it is to be downloaded without giving its size or a valid fingerprint.")
        .with("host.wasm.files", "Fub cannot read or write the component files: {error}")
        .with("host.wasm.no_config_dir", "Installed components are not available, because Fub has no configuration folder on this computer.")
        .with("host.wasm.unfinished", "The operation on components was interrupted: {error}")
        .with("host.wasm.installation_id", "“{id}” is not the number of an installation.")
        .with("host.wasm.clock", "This computer's clock gives a date the catalog cannot use.")
        .with("host.wasm.catalog_off", "The component catalog is not set up on this computer.")
        .with("host.wasm.catalog_keys", "The component catalog is set up without any key to trust.")
        .with("host.wasm.catalog_trust", "The component catalog configuration cannot be read: {error}")
        .with("host.wasm.catalog_generation", "The component catalog configuration has an invalid edition number (“{value}”).")
        .with("host.wasm.catalog_feed", "The signed component catalog cannot be read: {error}")
        .with("host.wasm.config_unreadable", "The file “{file}” in Fub's configuration cannot be read: {error}")
        .with("host.wasm.config_size", "The file “{file}” in Fub's configuration is too large.")
        .with("host.wasm.limited_chosen", "Limited startup was chosen in this computer's configuration.")
        .with("host.wasm.timeout", "The component did not answer in time and was stopped.")
        .with("host.wasm.crashed", "The component crashed: {error}")
        .with("host.wasm.limited_unreadable", "The limited startup choice cannot be read: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Le due lingue dicono le stesse cose, coi medesimi argomenti.
    #[test]
    fn le_due_lingue_hanno_le_stesse_chiavi_e_gli_stessi_argomenti() {
        let it = componenti_it(StringCatalog::new("it"));
        let en = componenti_en(StringCatalog::new("en"));
        let args = |s: &str| {
            let mut args: Vec<String> = s
                .split('{')
                .skip(1)
                .filter_map(|p| p.split_once('}').map(|(name, _)| name.to_owned()))
                .collect();
            args.sort();
            args
        };
        assert_eq!(it.entries.len(), en.entries.len());
        for (key, phrase) in &it.entries {
            assert_eq!(args(phrase), args(&en.entries[key]), "{key}");
        }
    }
}
