//! **Le righe che si aggiungono alla coda** dell'anagrafe: il diff di un
//! salvataggio, e le rinomine appena successe.

use std::collections::BTreeMap;

use fub_abi::model::DocId;

use super::{load, EntryStore, Mutation, Record, StoredEntry, SCHEMA_VERSION};
use crate::rejoin::Rejoin;

/// Una riga che cambia (`None`: si toglie).
type Change = (DocId, Option<StoredEntry>);

/// Ciò che la memoria sa già e il file no, in ordine.
#[derive(Default)]
pub(super) struct Pending {
    rows: Vec<Mutation>,
    /// Le rinomine di una sessione che all'apertura non ha letto la tabella: le
    /// righe si compongono su quella del file, se adesso si legge.
    unread: Vec<UnreadMove>,
    /// Fra le righe c'è una rinomina: aspettano il disco.
    moved: bool,
    /// L'ultimo append non è riuscito: si riprova con la prossima riga, non a
    /// ogni evento del vault.
    stalled: bool,
}

struct UnreadMove {
    from: DocId,
    to: DocId,
    moves: Moves,
}

/// Le righe che una rinomina cambia nella tabella che le si dà.
type Moves = Box<dyn Fn(&BTreeMap<DocId, StoredEntry>) -> Vec<Change> + Send + Sync>;

impl Pending {
    fn is_empty(&self) -> bool {
        self.rows.is_empty() && self.unread.is_empty()
    }
}

impl EntryStore {
    /// **La nota `from` adesso si chiama `to`, e i suoi dati ci sono già.**
    ///
    /// La tabella intera si scrive a fine apertura e alla chiusura, e finché
    /// non lo fa racconta i nomi di prima: chi muore in mezzo, o ricostruisce
    /// l'indice, ritroverebbe la rinomina confrontando il vault con quelle
    /// righe, e sposterebbe i dati una seconda volta. Per una nota sola la
    /// mossa è a vuoto; per una catena (`b → c`, poi `a → b`) consegna a `c` i
    /// dati di `a`. Quindi la riga si sposta subito in memoria, e in coda al
    /// file con [`flush`](Self::flush), che chi chiama fa appena può: due record
    /// che chiunque sappia leggere la coda sa già leggere.
    ///
    /// **Qui non si tocca il disco**: chi rinomina tiene il prestito esclusivo
    /// del vault (IMP-1805).
    ///
    /// Va chiamata **dopo** aver spostato i dati: una riga che manca fa rifare
    /// una mossa già fatta, una riga di troppo direbbe finita una mossa che non
    /// lo è. `left` è il dubbio da lasciare sotto `from`, se qualcosa ci è
    /// rimasto, e `unlisted` la riga su cui scriverlo se `from` non ne ha una;
    /// `doubts` sono le righe delle note sparite che nominavano `from`.
    /// `is_to` dice se la riga che `to` ha già è quella del file di oggi: senza
    /// una riga di `from` da mettere al suo posto, resta.
    pub(crate) fn renamed(
        &self,
        from: &DocId,
        to: &DocId,
        left: Option<Rejoin>,
        unlisted: Option<StoredEntry>,
        doubts: Vec<(DocId, StoredEntry)>,
        is_to: impl Fn(&StoredEntry) -> bool + Send + Sync + 'static,
    ) -> Result<(), String> {
        let (old, new) = (from.clone(), to.clone());
        let moves = move |table: &BTreeMap<DocId, StoredEntry>| {
            let (from, to) = (&old, &new);
            let row = table.get(from);
            let mut changes: Vec<Change> = Vec::new();
            match row {
                Some(row) => changes.push((to.clone(), Some(certifies_nothing(row)))),
                None if table.get(to).is_some_and(&is_to) => {}
                None => changes.push((to.clone(), None)),
            }
            // Una nota di cui la riga non si è scritta: ciò che le è rimasto
            // indietro ne vuole una lo stesso, o alla prossima apertura è di
            // nessuno e la raccolta lo toglie.
            let left = row
                .or(unlisted.as_ref())
                .zip(left.clone())
                .map(|(row, left)| StoredEntry {
                    rejoin: left.written(),
                    ..certifies_nothing(row)
                });
            changes.push((from.clone(), left));
            changes
        };
        if self.unread.is_some() {
            let mut pending = self.pending.lock().map_err(|and| and.to_string())?;
            pending.stalled = false;
            pending.unread.push(UnreadMove {
                from: from.clone(),
                to: to.clone(),
                moves: Box::new(moves),
            });
            return Ok(());
        }
        self.change(|known| {
            let mut changes = moves(known);
            changes.extend(doubts.into_iter().map(|(id, row)| (id, Some(row))));
            changes
        })?;
        self.pending.lock().map_err(|and| and.to_string())?.moved = true;
        Ok(())
    }

    /// La riga di `id` non dice più niente: ciò che stava sotto quel nome si è
    /// fatto da parte.
    pub(crate) fn forget(&self, id: &DocId) -> Result<(), String> {
        self.change(|_| vec![(id.clone(), None)])
    }

    /// La riga di una nota sparita, con scritto accanto chi è adesso.
    pub(crate) fn remember(&self, id: DocId, row: StoredEntry) -> Result<(), String> {
        self.change(|_| vec![(id, Some(row))])
    }

    /// Porta in memoria le righe che `compose` cambia, e le accoda per il file.
    fn change(
        &self,
        compose: impl FnOnce(&BTreeMap<DocId, StoredEntry>) -> Vec<Change>,
    ) -> Result<(), String> {
        let mut known = self.known.write().map_err(|and| and.to_string())?;
        let changes = only_real(&known, compose(&known));
        let mut pending = self.pending.lock().map_err(|and| and.to_string())?;
        pending.rows.extend(changes.iter().cloned().map(mutation));
        pending.stalled = false;
        // La memoria va avanti prima del disco: i dati si sono già spostati, e
        // ciò che manca al file sta in `pending`.
        known.amend(|table| {
            for (id, row) in changes {
                apply(table, id, row);
            }
        });
        Ok(())
    }

    /// C'è qualcosa da appendere adesso?
    pub(crate) fn has_rows_to_append(&self) -> bool {
        self.pending
            .lock()
            .is_ok_and(|pending| !pending.is_empty() && !pending.stalled)
    }

    /// **Appende al file le righe accodate.** Va chiamata senza il prestito
    /// esclusivo del vault: mentre il disco scrive, chi accoda un'altra riga
    /// non aspetta.
    ///
    /// Un append che fallisce non ferma niente: la memoria è giusta lo stesso, e
    /// le righe tornano davanti a quelle arrivate intanto, per partire con la
    /// prossima.
    pub(crate) fn flush(&self) -> Result<(), String> {
        if !self.has_rows_to_append() {
            return Ok(());
        }
        let _writer = self.writer.lock().map_err(|and| and.to_string())?;
        let mut taken = {
            let mut pending = self.pending.lock().map_err(|and| and.to_string())?;
            std::mem::take(&mut *pending)
        };
        let written = self
            .append_rows(&taken.rows, taken.moved)
            .and_then(|()| self.append_unread(&taken.unread));
        if written.is_err() {
            let mut pending = self.pending.lock().map_err(|and| and.to_string())?;
            taken.rows.append(&mut pending.rows);
            taken.unread.append(&mut pending.unread);
            taken.moved |= pending.moved;
            taken.stalled = true;
            *pending = taken;
        }
        written
    }

    /// `moved`: fra le righe c'è una rinomina, i cui dati sono già sul disco
    /// sotto il nome nuovo.
    fn append_rows(&self, rows: &[Mutation], moved: bool) -> Result<(), String> {
        if rows.is_empty() {
            return Ok(());
        }
        let bytes = serialize(rows);
        let written = if moved {
            self.storage.append_synced(&self.path, &bytes)
        } else {
            self.storage.append(&self.path, &bytes)
        };
        written.map_err(|and| format!("cannot write {}: {and}", self.path))
    }

    /// Le rinomine di una tabella che all'apertura non si leggeva. Il file può
    /// essere intatto, e la prossima apertura lo leggerà: se adesso si legge, le
    /// righe si spostano lì. La sessione resta senza «ieri».
    fn append_unread(&self, renames: &[UnreadMove]) -> Result<(), String> {
        if renames.is_empty() {
            return Ok(());
        }
        let table = load(&self.path, self.storage.as_ref())
            .map_err(|and| format!("cannot read {}: {and}", self.path))?;
        let Some(mut table) = table else {
            return Ok(());
        };
        let mut rows = Vec::new();
        for UnreadMove { from, to, moves } in renames {
            let mut changes = moves(&table);
            for (id, row) in &table {
                let mut row = row.clone_if(|doubt| doubt.names.contains(from));
                if let Some(doubt) = row.as_mut().and_then(|row| row.rejoin.as_mut()) {
                    doubt.follow(from, to);
                }
                if id != from && id != to {
                    changes.extend(row.map(|row| (id.clone(), Some(row))));
                }
            }
            for (id, row) in only_real(&table, changes) {
                rows.push(mutation((id.clone(), row.clone())));
                apply(&mut table, id, row);
            }
        }
        self.append_rows(&rows, true)
    }

    /// Il file ha tutto ciò che la memoria sa? Lo chiede chi tiene `writer`.
    pub(super) fn all_written(&self) -> bool {
        self.pending.lock().is_ok_and(|pending| pending.is_empty())
    }

    /// La tabella si è scritta intera: non resta niente da aggiungere.
    pub(super) fn forget_pending(&self) {
        if let Ok(mut pending) = self.pending.lock() {
            *pending = Pending::default();
        }
    }
}

impl StoredEntry {
    /// Una copia della riga, se il suo dubbio passa la prova.
    fn clone_if(&self, holds: impl FnOnce(&Rejoin) -> bool) -> Option<Self> {
        self.rejoin
            .as_ref()
            .is_some_and(holds)
            .then(|| self.clone())
    }
}

/// La riga sotto un altro nome: dice ancora che file è, per il
/// ricongiungimento, e non certifica il contenuto. La prossima apertura rilegge
/// il file, come dopo ogni rinomina.
fn certifies_nothing(row: &StoredEntry) -> StoredEntry {
    StoredEntry {
        size: row.size,
        mtime: row.mtime,
        change_stamp: None,
        identity: row.identity,
        fingerprint: row.fingerprint.clone(),
        metadata: None,
        rejoin: row.rejoin.clone(),
    }
}

fn apply(table: &mut BTreeMap<DocId, StoredEntry>, id: DocId, row: Option<StoredEntry>) {
    match row {
        Some(row) => table.insert(id, row),
        None => table.remove(&id),
    };
}

/// Le righe che cambiano davvero.
fn only_real(table: &BTreeMap<DocId, StoredEntry>, changes: Vec<Change>) -> Vec<Change> {
    changes
        .into_iter()
        .filter(|(id, row)| table.get(id) != row.as_ref())
        .collect()
}

fn mutation((id, row): Change) -> Mutation {
    match row {
        Some(row) => Mutation::Upsert {
            id,
            entry: Box::new(row),
        },
        None => Mutation::Remove { id },
    }
}

/// Le mutazioni che portano `old` a `new`, in ordine di id: un `upsert`
/// per ogni voce che cambia o nasce, un `remove` per ogni voce che sparisce.
/// È ciò che si appende, e la sua lunghezza è il costo di un salvataggio —
/// non la dimensione della tabella (difetto 0112).
pub(super) fn diff(
    new: &BTreeMap<DocId, StoredEntry>,
    old: &BTreeMap<DocId, StoredEntry>,
) -> Vec<Mutation> {
    let mut mutations = Vec::new();
    for (id, entry) in new {
        match old.get(id) {
            Some(previous) if previous == entry => {}
            _ => mutations.push(Mutation::Upsert {
                id: id.clone(),
                entry: Box::new(entry.clone()),
            }),
        }
    }
    for id in old.keys() {
        if !new.contains_key(id) {
            mutations.push(Mutation::Remove { id: id.clone() });
        }
    }
    mutations
}

/// Le righe dei record, ognuna auto-delimitante (`\n{…}\n`): chi appende dopo
/// un'interruzione non si attacca in fondo a ciò che il crash ha lasciato, e
/// l'ultima riga di un file scritto per intero è finita come le altre. È il
/// formato del [`crate::journal`], e per la stessa ragione.
pub(super) fn serialize(mutations: &[Mutation]) -> Vec<u8> {
    let mut lines = Vec::new();
    for mutation in mutations {
        let record = Record {
            v: SCHEMA_VERSION,
            mutation: mutation.clone(),
        };
        let json = serde_json::to_vec(&record).expect("an entry-store record serializes");
        lines.push(b'\n');
        lines.extend_from_slice(&json);
        lines.push(b'\n');
    }
    lines
}

#[cfg(test)]
mod tests {
    use std::sync::atomic::{AtomicUsize, Ordering};
    use std::sync::Arc;

    use camino::Utf8Path;

    use super::*;
    use crate::storage::{DirEntry, MemStorage, Merge, Stat, VaultStorage};

    /// Conta le aggiunte che aspettano il disco e quelle che no.
    #[derive(Default)]
    struct Counting {
        inner: MemStorage,
        plain: AtomicUsize,
        synced: AtomicUsize,
    }

    impl VaultStorage for Counting {
        fn read(&self, path: &Utf8Path) -> std::io::Result<Vec<u8>> {
            self.inner.read(path)
        }
        fn write(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<Stat> {
            self.inner.write(path, bytes)
        }
        fn update(&self, path: &Utf8Path, merge: Merge<'_>) -> std::io::Result<()> {
            self.inner.update(path, merge)
        }
        fn append(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<()> {
            self.plain.fetch_add(1, Ordering::Relaxed);
            self.inner.append(path, bytes)
        }
        fn append_synced(&self, path: &Utf8Path, bytes: &[u8]) -> std::io::Result<()> {
            self.synced.fetch_add(1, Ordering::Relaxed);
            self.inner.append(path, bytes)
        }
        fn rename(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
            self.inner.rename(from, to)
        }
        fn rename_no_replace(&self, from: &Utf8Path, to: &Utf8Path) -> std::io::Result<()> {
            self.inner.rename_no_replace(from, to)
        }
        fn remove(&self, path: &Utf8Path) -> std::io::Result<()> {
            self.inner.remove(path)
        }
        fn list(&self, dir: &Utf8Path) -> std::io::Result<Vec<DirEntry>> {
            self.inner.list(dir)
        }
        fn stat(&self, path: &Utf8Path) -> std::io::Result<Stat> {
            self.inner.stat(path)
        }
        fn remove_empty_dir(&self, dir: &Utf8Path) -> std::io::Result<()> {
            self.inner.remove_empty_dir(dir)
        }
    }

    fn row(size: u64) -> StoredEntry {
        StoredEntry {
            size,
            mtime: 1,
            change_stamp: None,
            identity: None,
            fingerprint: None,
            metadata: None,
            rejoin: None,
        }
    }

    /// Senza corrente subito dopo una rinomina, la riga che la racconta deve
    /// esserci: i dati sono già sotto il nome nuovo. Il salvataggio di una nota
    /// non aspetta niente.
    #[test]
    fn only_a_rename_waits_for_the_disk() {
        let storage = Arc::new(Counting::default());
        let store = EntryStore::open(Utf8Path::new("/v"), storage.clone());
        let (from, to) = (DocId::new("a.md"), DocId::new("b.md"));
        let counts = || {
            (
                storage.plain.load(Ordering::Relaxed),
                storage.synced.load(Ordering::Relaxed),
            )
        };

        store.remember(from.clone(), row(1)).unwrap();
        store.flush().unwrap();
        assert_eq!(counts(), (1, 0));

        store
            .renamed(&from, &to, None, None, Vec::new(), |_| false)
            .unwrap();
        store.flush().unwrap();
        assert_eq!(counts(), (1, 1));

        store.remember(to, row(2)).unwrap();
        store.flush().unwrap();
        assert_eq!(counts(), (2, 1));
    }
}
