//! **Le righe delle note nate, scritte e sparite a Fub aperto.** L'anagrafe si
//! scrive intera a fine indicizzazione e alla chiusura
//! ([`store_entries`](Workspace::store_entries)); qui le cambia una riga alla
//! volta, perché una nota si riconosca sotto un altro nome anche se Fub muore
//! prima di chiudersi, o se la sua rinomina arriva come due fatti staccati.
//!
//! Niente di qui decide una coppia: lo fa la prossima apertura, che ha il disco
//! intero davanti.

use super::*;

/// Fra i file comparsi a Fub aperto, quelli che possono essere una delle note
/// sparite di `retained`: hanno il suo peso, o il suo file.
pub(in crate::workspace) struct Resembling {
    sizes: BTreeSet<u64>,
    identities: BTreeSet<FileIdentity>,
}

impl Resembling {
    pub(in crate::workspace) fn new(retained: &BTreeMap<DocId, StoredEntry>) -> Self {
        Resembling {
            sizes: retained.values().map(|row| row.size).collect(),
            identities: retained.values().filter_map(|row| row.identity).collect(),
        }
    }

    /// La prima volta di `newcomer`, da scrivere sulla sua riga. Per uno nato a
    /// Fub aperto conta solo se una nota sparita gli somiglia: scritta su tutti,
    /// alla prima riorganizzazione fatta a Fub chiuso ognuno sarebbe un nome in
    /// più nel dubbio di ogni nota dello stesso peso.
    pub(in crate::workspace) fn first_seen(&self, newcomer: &Newcomer) -> Option<FirstSeen> {
        let resembles = !newcomer.live
            || [newcomer.first.size, newcomer.seen.size]
                .iter()
                .any(|size| self.sizes.contains(size))
            || newcomer
                .identity
                .is_some_and(|identity| self.identities.contains(&identity));
        resembles.then_some(newcomer.first)
    }
}

impl Workspace {
    /// L'anagrafe su disco si può correggere una riga alla volta? Non finché
    /// l'indicizzazione non è arrivata in fondo: il confronto con ieri usa le
    /// righe com'erano.
    fn rows_can_change(&self) -> bool {
        self.indexes.core.watch.indexing == fub_abi::traits::IndexingState::Ready
            && self.entry_store.unread_fault().is_none()
    }

    fn row_of(&self, entry: &VaultEntry, identity: Option<FileIdentity>) -> StoredEntry {
        StoredEntry {
            size: entry.size,
            mtime: entry.mtime,
            // Senza timbro la prossima apertura rilegge il file: la riga serve
            // a riconoscerlo, non a credergli.
            change_stamp: None,
            identity,
            fingerprint: entry.fingerprint.clone(),
            metadata: None,
            rejoin: None,
        }
    }

    /// La riga della voce `id` come Fub la conosceva **prima** che sparisse, con
    /// l'identità del file da cui viene la sua impronta, o niente.
    pub(super) fn row_before_vanishing(&self, id: &DocId) -> Option<StoredEntry> {
        let entry = self.indexes.core.entries.get(id)?;
        let identity = match self.indexes.core.learned_on(id) {
            Some(read) => read.identity,
            None => self
                .entry_store
                .ask_known(id, |row| {
                    row.identity
                        .filter(|_| row.fingerprint == entry.fingerprint)
                })
                .flatten(),
        };
        Some(self.row_of(entry, identity))
    }

    fn remember_row(&self, id: &DocId, row: StoredEntry) {
        if let Err(and) = self.entry_store.remember(id.clone(), row) {
            tracing::warn!(target: "fub.kernel", "anagrafe: {and}");
        }
    }

    /// La voce `id` è appena entrata in anagrafe, o è cambiata: `before` è
    /// com'era. Un file mai elencato prende la sua prima riga; una scrittura di
    /// Fub aggiorna quella che c'è, perché salvare cambia file e contenuto e la
    /// riga di prima non riconoscerebbe più la nota.
    ///
    /// Un cambiamento **visto** non la aggiorna: sotto quel nome può essere
    /// finita un'altra nota, e la riga di prima è l'unica a dire di chi sono i
    /// dati.
    pub(in crate::workspace) fn list_live(&mut self, id: &DocId, before: Option<&VaultEntry>) {
        if !self.rows_can_change() {
            return;
        }
        let Some(entry) = self.indexes.core.entries.get(id) else {
            return;
        };
        if before == Some(entry) {
            return;
        }
        let seen = FirstSeen {
            size: entry.size,
            mtime: entry.mtime,
        };
        let outside = self.dispatch.actor() == &Actor::Watcher;
        // Tornata sotto il suo nome: non è più sparita. Se il dubbio ha dei
        // nomi lo scioglie la prossima apertura.
        if before.is_none()
            && self
                .suspended_from_rejoin
                .get(id)
                .is_some_and(Rejoin::is_empty)
        {
            self.suspended_from_rejoin.remove(id);
        }
        let doubtful = self.unsettled.contains(id) || self.suspended_from_rejoin.contains_key(id);
        let known = self.entry_store.ask_known(id, |row| {
            let as_before = before.is_none_or(|before| row.describes(before.size, before.mtime));
            let first = row.rejoin.as_ref().and_then(|doubt| doubt.appeared);
            (as_before, first.filter(|_| before.is_some()))
        });
        let appeared = match known {
            None => outside.then_some(seen),
            Some((true, first)) if !outside && !doubtful => first,
            Some(_) => {
                if outside && before.is_none() {
                    self.newcomer_seen_live(id, seen, self.docs.vault.file_identity(id));
                }
                return;
            }
        };
        let identity = self.docs.vault.file_identity(id);
        let mut row = self.row_of(entry, identity);
        row.rejoin = Rejoin {
            appeared,
            ..Rejoin::default()
        }
        .written();
        self.remember_row(id, row);
        if outside && before.is_none() {
            self.newcomer_seen_live(id, seen, identity);
        }
    }

    fn newcomer_seen_live(&mut self, id: &DocId, seen: FirstSeen, identity: Option<FileIdentity>) {
        self.newcomers
            .entry(id.clone())
            .or_insert_with(|| Newcomer {
                first: seen,
                seen,
                identity,
                live: true,
            });
    }

    /// La voce `id` sta per uscire dall'anagrafe perché **da fuori** il suo file
    /// non c'è più. Può essere la prima metà di una rinomina: la riga resta, la
    /// raccolta non tocca i suoi dati, e alla prossima apertura si accoppia o,
    /// se niente le somiglia, si raccoglie.
    pub(in crate::workspace) fn vanish_live(&mut self, id: &DocId) {
        if !self.rows_can_change() || !self.indexes.core.entries.contains_key(id) {
            return;
        }
        if self.newcomers.get(id).is_some_and(|new| new.live) {
            self.newcomers.remove(id);
        }
        // Di una nota cambiata e mai confrontata vale la riga di ieri.
        if !self.unsettled.contains(id) {
            if let Some(row) = self.row_before_vanishing(id) {
                let told = self.entry_store.ask_known(id, |known| {
                    known.describes(row.size, row.mtime) && known.fingerprint == row.fingerprint
                });
                if told != Some(true) {
                    self.remember_row(id, row);
                }
            }
        }
        self.suspended_from_rejoin.entry(id.clone()).or_default();
    }
}
