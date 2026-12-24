//! **Le rinomine fatte ad app chiusa** (§23.1): cosa è sparito e cosa è
//! comparso, chi è chi, e i dati che seguono.
//!
//! In tre tempi. La scansione guarda i nomi e le identità
//! ([`Workspace::what_vanished`]): è già abbastanza per ricordare chi una nota
//! sparita potrebbe essere, anche se l'apertura si ferma lì. A indicizzazione
//! finita ci sono anche le impronte, e si decide
//! ([`Workspace::rejoin_renamed_while_closed`]). Poi i dati si spostano, fuori
//! dal prestito ([`PendingRejoin`]). Ciò che resta in dubbio sta sulla riga
//! della nota sparita ([`Rejoin`]), scritto da
//! [`store_entries`](Workspace::store_entries).

use super::*;
use crate::docdata::Occupant;
use crate::rejoin::{FirstSeen, Rejoin};
use crate::storage::FileIdentity;
use crate::vault::TrashOrigins;

/// Un file comparso ad app chiusa, com'era alla scansione.
#[derive(Clone, Debug)]
pub(super) struct Newcomer {
    /// La prima volta in assoluto: un'apertura fermata lascia il confronto a
    /// quella dopo, e in mezzo il file può essere cambiato.
    pub(super) first: FirstSeen,
    seen: FirstSeen,
    identity: Option<FileIdentity>,
}

/// Ciò che la scansione capisce di chi è sparito e di chi è comparso.
#[derive(Default)]
pub(super) struct Doubts {
    pub(super) vanished: BTreeMap<DocId, Rejoin>,
    pub(super) newcomers: BTreeMap<DocId, Newcomer>,
    pub(super) changed: BTreeSet<DocId>,
}

/// Una rinomina riconosciuta.
#[derive(Clone, Debug)]
pub(super) struct RejoinPair {
    from: DocId,
    to: DocId,
    /// Il nome nuovo era di una nota che non c'è più da nessuna parte: ciò che
    /// tiene si fa da parte, anche se chi arriva non porta niente. Altrimenti
    /// ciò che sta già sotto quel nome è più nuovo di ciò che arriva, e resta:
    /// non era di nessuno, e l'ha scritto qualcuno dopo la rinomina.
    replaces: bool,
}

/// **Le rinomine fatte ad app chiusa**, riconosciute alla fine di
/// un'indicizzazione, con i dati per-documento da portare dietro **fuori** dal
/// prestito esclusivo ([`Workspace::finalize_finish_index_detached`]).
///
/// Spostare l'organizzazione, lo stato per-documento e le bozze è scrivere sul
/// disco, una volta per ogni rinomina: dopo una riorganizzazione fatta con un
/// altro programma sono decine di scritture, e dentro il prestito ognuna
/// fermava le letture del vault (IMP-1805). Va eseguita sotto lo stesso turno
/// di scrittura della chiusura, e prima della raccolta degli spazi orfani
/// (`collect_doc_data`): prima si riconosce, poi si raccoglie.
#[must_use = "i dati delle rinomine vanno spostati con `invoke` e poi detti con `finish_rejoin`"]
pub struct PendingRejoin {
    pairs: Vec<RejoinPair>,
    organization: Arc<OrganizationStore>,
    drafts: Arc<Drafts>,
    entry_store: Arc<EntryStore>,
    storage: Arc<dyn crate::storage::VaultStorage>,
    doc_data_roots: Vec<Utf8PathBuf>,
    /// Gli spazi dati che non si sono lasciati elencare: ciò che ci sta dentro
    /// non segue, e la rinomina resta da finire.
    doc_data_fault: Option<KernelError>,
}

/// Le rinomine di un [`PendingRejoin`] con i dati già spostati: restano da
/// dire ([`Workspace::finish_rejoin`]).
#[must_use = "le rinomine vanno dette con `finish_rejoin`"]
pub struct CompletedRejoin {
    pairs: Vec<RejoinPair>,
    doc_data_warnings: Vec<String>,
    /// I nomi vecchi sotto cui è rimasto qualcosa.
    left_behind: BTreeSet<DocId>,
}

/// **Le righe dell'anagrafe che una rinomina ha accodato**, da appendere fuori
/// dal prestito esclusivo del vault ([`Workspace::pending_entry_rows`]).
///
/// La riga segue i dati, e finché non è nel file un processo che muore fa
/// rifare la mossa alla prossima apertura: di una nota sola è a vuoto, di una
/// catena no. Perciò si appende **a ogni rinomina**, prima che un'altra sposti
/// i suoi dati, sotto lo stesso turno di scrittura.
#[must_use = "le righe vanno appese con `append`"]
pub struct PendingEntryRows {
    entry_store: Arc<EntryStore>,
}

impl PendingEntryRows {
    /// Appende le righe, senza prestito del workspace. Un guasto si annota: le
    /// righe partono con la prossima rinomina, o con la chiusura.
    pub fn append(self) {
        if let Err(and) = self.entry_store.flush() {
            tracing::warn!(target: "fub.kernel", "anagrafe: {and}");
        }
    }
}

/// Una rinomina vista dal rilevatore, con la riga della nota che si chiamava
/// così ([`Workspace::rename_to_remember`]).
pub struct RenameToRemember {
    paths: [Utf8PathBuf; 2],
    ids: Option<(DocId, DocId)>,
    row: Option<StoredEntry>,
}

impl RenameToRemember {
    /// Il nome di prima e quello di adesso.
    pub fn paths(&self) -> [&Utf8Path; 2] {
        self.paths.each_ref().map(Utf8PathBuf::as_path)
    }
}

impl PendingRejoin {
    /// Nessuna rinomina da portare dietro.
    pub fn is_empty(&self) -> bool {
        self.pairs.is_empty()
    }

    /// Sposta i dati di ogni rinomina, senza prestito del workspace: gli
    /// stessi tre canali, con gli stessi avvisi, di
    /// [`Workspace::migrate_side_data`].
    ///
    /// Ogni mossa finita si scrive **subito** nell'anagrafe
    /// ([`EntryStore::renamed`]): se il processo muore a metà di una catena, la
    /// prossima apertura riprende dagli anelli che mancano invece di rifarla
    /// tutta su dati già al loro posto.
    pub fn invoke(self) -> CompletedRejoin {
        let PendingRejoin {
            pairs,
            organization,
            drafts,
            entry_store,
            storage,
            doc_data_roots,
            doc_data_fault,
        } = self;
        let mut doc_data_warnings = Vec::new();
        let mut left_behind = BTreeSet::new();
        for pair in &pairs {
            let RejoinPair { from, to, replaces } = pair;
            // In una catena chi occupava il nome nuovo se ne va per primo. Se
            // non ci è riuscito, i suoi dati sono ancora lì.
            if left_behind.contains(to) {
                left_behind.insert(from.clone());
                continue;
            }
            let note = |written: std::result::Result<(), String>| {
                if let Err(and) = written {
                    tracing::warn!(target: "fub.kernel", "anagrafe: {and}");
                }
            };
            // La nota di prima se ne va **e si scrive** prima che l'altra
            // arrivi: rifatta su un nome già occupato da chi doveva arrivare,
            // la mossa metterebbe da parte i dati giusti.
            let mut followed = doc_data_fault.is_none();
            if *replaces && followed {
                followed = set_aside_side_data(
                    &organization,
                    &drafts,
                    storage.as_ref(),
                    &doc_data_roots,
                    to,
                    &mut doc_data_warnings,
                );
                if followed {
                    note(entry_store.forget(to).and_then(|()| entry_store.flush()));
                }
            }
            if followed || !*replaces {
                followed = migrate_side_data_with(
                    &organization,
                    &drafts,
                    storage.as_ref(),
                    &doc_data_roots,
                    (from, to),
                    Occupant::Stays,
                    &mut doc_data_warnings,
                );
            }
            if let Some(fault) = &doc_data_fault {
                doc_data_warnings.push(format!(
                    "lo stato per-documento di {from} non ha potuto seguire la rinomina \
                     in {to} — {fault}"
                ));
            }
            if !followed || doc_data_fault.is_some() {
                left_behind.insert(from.clone());
            } else {
                note(
                    entry_store
                        .renamed(from, to, None, Vec::new(), |_| true)
                        .and_then(|()| entry_store.flush()),
                );
            }
        }
        CompletedRejoin {
            pairs,
            doc_data_warnings,
            left_behind,
        }
    }
}

/// Ciò che `gone` teneva si fa da parte: il suo nome è di un'altra nota. I dati
/// dei componenti restano sotto `~displaced`, la bozza sotto un nome di
/// recupero; icona, pin e posto nell'ordine erano del nome, e si tolgono.
fn set_aside_side_data(
    organization: &OrganizationStore,
    drafts: &Drafts,
    storage: &dyn crate::storage::VaultStorage,
    doc_data_roots: &[Utf8PathBuf],
    gone: &DocId,
    doc_data_warnings: &mut Vec<String>,
) -> bool {
    let aside = crate::docdata::set_aside(storage, doc_data_roots, gone);
    let draft = drafts.make_way(gone).map_err(|and| and.to_string());
    let organized = organization.forget(gone.as_str());
    let followed = aside.stranded.is_none() && draft.is_ok() && organized.is_ok();
    doc_data_warnings.extend(aside.messages);
    for error in [draft.err(), organized.err()].into_iter().flatten() {
        organization.warn(format!(
            "ciò che teneva la nota che prima si chiamava {gone} non si è \
             potuto mettere da parte: {error}"
        ));
    }
    followed
}

/// Il corpo di [`Workspace::migrate_side_data`] sugli handle posseduti, per la
/// rinomina vista accadere: ciò che occupa il nome nuovo è un residuo, e si fa
/// da parte.
///
/// Torna `false` se qualcosa è rimasto sotto `from`: per la raccolta quel nome
/// è una nota sparita, e chi chiama deve impedirle di toccarlo.
pub(super) fn migrate_side_data_on(
    organization: &OrganizationStore,
    drafts: &Drafts,
    storage: &dyn crate::storage::VaultStorage,
    doc_data_roots: &[Utf8PathBuf],
    from: &DocId,
    to: &DocId,
    doc_data_warnings: &mut Vec<String>,
) -> bool {
    migrate_side_data_with(
        organization,
        drafts,
        storage,
        doc_data_roots,
        (from, to),
        Occupant::GivesWay,
        doc_data_warnings,
    )
}

/// I canali che seguono una rinomina, scritti in un posto solo: li usano la via
/// con il workspace in mano e [`PendingRejoin::invoke`].
fn migrate_side_data_with(
    organization: &OrganizationStore,
    drafts: &Drafts,
    storage: &dyn crate::storage::VaultStorage,
    doc_data_roots: &[Utf8PathBuf],
    (from, to): (&DocId, &DocId),
    occupant: Occupant,
    doc_data_warnings: &mut Vec<String>,
) -> bool {
    let mut followed = true;
    if let Err(and) = organization.migrate(from.as_str(), to.as_str()) {
        organization.warn(format!(
            "l'organizzazione di {from} non ha potuto seguire la rinomina in \
             {to}: {and}"
        ));
        followed = false;
    }
    let migration = crate::docdata::migrate_with(storage, doc_data_roots, from, to, occupant);
    followed &= migration.stranded.is_none();
    for error in migration.messages {
        doc_data_warnings.push(format!(
            "lo stato per-documento di {from} non ha potuto seguire la rinomina \
             in {to} — {error}"
        ));
    }
    if let Err(and) = drafts.migrate(from, to) {
        organization.warn(format!(
            "la bozza non salvata di {from} non ha potuto seguire la \
             rinomina in {to}: {and}"
        ));
        followed = false;
    }
    followed
}

/// Lo stesso file con lo stesso contenuto: ciò che basta a riconoscere una nota
/// sotto un altro nome.
type Key = (FileIdentity, Revision);

/// Una voce che l'anagrafe conosceva e che il vault di oggi non ha.
struct Vanished {
    id: DocId,
    size: u64,
    mtime: u64,
    identity: Option<FileIdentity>,
    fingerprint: Option<Revision>,
    doubt: Rejoin,
    /// Il suo nome sta (anche) nel cestino: è recuperabile, e non si accoppia.
    in_trash: bool,
}

impl Vanished {
    fn key(&self) -> Option<Key> {
        Some((self.identity?, self.fingerprint.clone()?))
    }
}

/// Un file del vault di oggi che può essere una nota sparita.
struct Present<'a> {
    entry: &'a VaultEntry,
    identity: Option<FileIdentity>,
    /// Il nome era già di un'altra nota, e questo è ciò che la sua riga dice
    /// del contenuto di prima. `None` per un file comparso.
    before: Option<(Option<FileIdentity>, Option<Revision>)>,
    /// Misura e data della prima volta, se il file è comparso.
    first: Option<FirstSeen>,
}

impl Present<'_> {
    fn key(&self) -> Option<Key> {
        Some((self.identity?, self.entry.fingerprint.clone()?))
    }
}

/// I file di oggi per ciò che li può legare a una nota sparita. Si rifà a ogni
/// giro senza quelli che hanno già trovato la loro: scorrerli ogni volta per
/// scartarli costava il quadrato dei file (8.000 note uguali: il doppio
/// dell'apertura).
struct Index<'a> {
    by_identity: BTreeMap<FileIdentity, Vec<&'a Present<'a>>>,
    by_content: BTreeMap<(u64, &'a Revision), Vec<&'a DocId>>,
    /// Comparsi o cambiati e non letti, o cambiati dopo la prima volta: resta
    /// la misura che avevano, e non basta a escludere niente.
    unread: BTreeMap<u64, Vec<&'a DocId>>,
    /// Tutti i comparsi e i cambiati, per una nota sparita di cui manca
    /// l'impronta.
    by_size: BTreeMap<u64, Vec<&'a DocId>>,
}

impl<'a> Index<'a> {
    fn new(present: &'a [Present<'a>], taken: &BTreeSet<DocId>) -> Self {
        let mut index = Index {
            by_identity: BTreeMap::new(),
            by_content: BTreeMap::new(),
            unread: BTreeMap::new(),
            by_size: BTreeMap::new(),
        };
        for file in present {
            let entry = file.entry;
            if taken.contains(&entry.id) {
                continue;
            }
            if let Some(identity) = file.identity {
                index.by_identity.entry(identity).or_default().push(file);
            }
            // Anche un nome che c'era già e oggi ha altri byte: se sono quelli
            // della nota sparita può esserle finito sopra lei, e dove il disco
            // non dà identità non lo dice nient'altro.
            index.by_size.entry(entry.size).or_default().push(&entry.id);
            match &entry.fingerprint {
                Some(read) => index
                    .by_content
                    .entry((entry.size, read))
                    .or_default()
                    .push(&entry.id),
                None => index.unread.entry(entry.size).or_default().push(&entry.id),
            }
            let Some(first) = file.first else { continue };
            if (first.size, first.mtime) != (entry.size, entry.mtime) {
                index.unread.entry(first.size).or_default().push(&entry.id);
            }
        }
        index
    }

    /// Chi può essere `gone`, senza ciò che la sua riga ricorda.
    fn candidates<'s>(&'s self, gone: &'s Vanished) -> impl Iterator<Item = &'a DocId> + 's {
        let (size, mtime) = (gone.size, gone.mtime);
        let read = gone.fingerprint.clone();
        let same_file = gone
            .identity
            .and_then(|identity| self.by_identity.get(&identity))
            .into_iter()
            .flatten()
            .filter(move |file| {
                // Un'identità si riusa: sopra un file che c'era già, e che un
                // programma ha salvato sostituendolo, può capitare quella di
                // una nota cancellata. Lì serve una prova in più.
                file.first.is_some()
                    || (file.entry.size == size
                        && (file.entry.mtime == mtime || file.entry.fingerprint == read))
            })
            .map(|file| &file.entry.id);
        let same_text = match &gone.fingerprint {
            Some(read) => self.by_content.get(&(size, read)),
            None => self.by_size.get(&size),
        };
        same_file
            .chain(same_text.into_iter().flatten().copied())
            .chain(self.unread.get(&size).into_iter().flatten().copied())
    }
}

/// Chi può essere una nota sparita, a conti fatti.
#[derive(Default)]
struct Candidates {
    live: BTreeSet<DocId>,
    /// Nomi registrati che stanno nel cestino: la nota è recuperabile.
    held: BTreeSet<DocId>,
    /// Quelli raggiunti seguendo una rinomina riconosciuta adesso.
    through_pair: BTreeSet<DocId>,
    certain: bool,
    more: bool,
}

/// Il confronto, con ciò che serve a rispondere e senza prestiti in scrittura.
struct Matching<'a> {
    entries: &'a BTreeMap<DocId, VaultEntry>,
    trashed: Option<&'a TrashOrigins>,
    gone: &'a BTreeMap<DocId, Vanished>,
    paired: BTreeMap<DocId, DocId>,
    taken: BTreeSet<DocId>,
    /// Tutto il vault per contenuto, composto alla prima domanda: scorrerlo per
    /// ogni nota con troppi nomi costava il quadrato dei file.
    all: std::cell::OnceCell<ByContent<'a>>,
}

type ByContent<'a> = BTreeMap<(u64, &'a Revision), Vec<&'a DocId>>;

impl<'a> Matching<'a> {
    fn all_by_content(&self) -> &ByContent<'a> {
        self.all.get_or_init(|| {
            let mut all = ByContent::new();
            for entry in self.entries.values() {
                if let Some(read) = &entry.fingerprint {
                    all.entry((entry.size, read)).or_default().push(&entry.id);
                }
            }
            all
        })
    }

    fn of(&self, gone: &Vanished, index: &Index<'a>, seen: &mut BTreeSet<DocId>) -> Candidates {
        let mut found = Candidates {
            certain: gone.doubt.certain && gone.doubt.names.len() == 1,
            ..Candidates::default()
        };
        for name in &gone.doubt.names {
            self.resolve(name, index, seen, &mut found);
        }
        if found.certain && !(found.live.is_empty() && found.held.is_empty()) {
            return found;
        }
        found.certain = false;
        // Ciò che è già di un'altra nota non è un candidato nuovo: l'indice non
        // lo tiene.
        for id in index.candidates(gone) {
            if found.live.len() > crate::rejoin::NAMES {
                found.more = true;
                break;
            }
            found.live.insert(id.clone());
        }
        // Ce n'erano altri, e non si è scritto quali: resta il contenuto, su
        // tutto il vault.
        if gone.doubt.more && !found.more {
            let all = self.all_by_content();
            let same = gone.fingerprint.as_ref();
            for id in same
                .and_then(|read| all.get(&(gone.size, read)))
                .into_iter()
                .flatten()
                .filter(|id| !self.taken.contains(**id))
            {
                if found.live.len() > crate::rejoin::NAMES {
                    found.more = true;
                    break;
                }
                found.live.insert((*id).clone());
            }
        }
        found
    }

    /// Dov'è adesso la nota che ieri poteva chiamarsi `name`.
    fn resolve(
        &self,
        name: &DocId,
        index: &Index<'a>,
        seen: &mut BTreeSet<DocId>,
        found: &mut Candidates,
    ) {
        // Oltre il tetto non si decide più niente: seguire ogni nome di tante
        // note uguali, sparite una seconda volta, costa il quadrato.
        if found.live.len() > crate::rejoin::NAMES {
            found.more = true;
            return;
        }
        if let Some(to) = self.paired.get(name) {
            found.live.insert(to.clone());
            found.through_pair.insert(to.clone());
            return;
        }
        let live = self.entries.contains_key(name);
        // Un cestino che non si legge può avere dentro chi non si trova altrove.
        let held = self.trashed.map_or(!live, |trashed| trashed.may_hold(name));
        if live {
            found.live.insert(name.clone());
        }
        if held {
            found.held.insert(name.clone());
            // Sotto quel nome c'è un'altra nota, o c'è stata: quale delle due
            // sia non lo dice più nessuno.
            found.certain &= !live;
        }
        if live || held {
            return;
        }
        // È sparito anche lui: chi può essere lui può essere anche questa.
        if let Some(hop) = self.gone.get(name).filter(|_| seen.insert(name.clone())) {
            let hop = self.of(hop, index, seen);
            found.certain &= hop.certain;
            found.more |= hop.more;
            found.live.extend(hop.live);
            found.held.extend(hop.held);
            found.through_pair.extend(hop.through_pair);
        }
    }
}

/// Aggiunge i nomi finché c'è posto.
fn add_all<'a>(doubt: &mut Rejoin, names: impl IntoIterator<Item = &'a DocId>) {
    for name in names {
        if !doubt.add(name) {
            break;
        }
    }
}

/// Se una chiave è di uno solo.
enum Unique<T> {
    None,
    One(T),
    Many,
}

fn unique<T: Copy>(all: Option<&Vec<T>>) -> Unique<T> {
    match all.map(Vec::as_slice) {
        None | Some([]) => Unique::None,
        Some([only]) => Unique::One(*only),
        Some(_) => Unique::Many,
    }
}

impl Workspace {
    /// Ciò che ieri c'era e oggi no, con chi può essere adesso, e ciò che è
    /// comparso. È la metà del confronto che si può fare **prima** di leggere:
    /// scritta anche se l'apertura si ferma qui, non si perde.
    ///
    /// Il conto delle righe riconosciute (`already_known`) dice già se c'è
    /// qualcosa da cercare: una riapertura ferma non percorre la tabella una
    /// seconda volta, e senza spariti nessun file si interroga di nuovo.
    pub(super) fn what_vanished<'e>(
        &self,
        entries: impl Iterator<Item = &'e VaultEntry> + Clone,
        already_known: usize,
    ) -> Doubts {
        struct Row {
            size: u64,
            mtime: u64,
            identity: Option<FileIdentity>,
            read: bool,
        }
        let mut doubts = Doubts::default();
        let mut rows: BTreeMap<DocId, Row> = BTreeMap::new();
        let mut appeared: Vec<(&VaultEntry, FirstSeen)> = Vec::new();
        let mut changed: Vec<&VaultEntry> = Vec::new();
        // I comparsi di un'apertura fermata che non ci sono più, per misura.
        let mut left: BTreeMap<u64, Vec<DocId>> = BTreeMap::new();
        self.entry_store.with_all_known(|known| {
            if already_known == known.len() {
                return;
            }
            let found: HashSet<&DocId> = entries.clone().map(|entry| &entry.id).collect();
            for (id, row) in known.iter().filter(|(id, _)| !found.contains(id)) {
                // Ciò che si è capito in questa sessione vince sulla riga, che
                // può essere di prima.
                let mut doubt = self
                    .suspended_from_rejoin
                    .get(id)
                    .cloned()
                    .or_else(|| row.rejoin.clone())
                    .unwrap_or_default();
                if let Some(first) = row.rejoin.as_ref().and_then(|own| own.appeared) {
                    left.entry(first.size).or_default().push(id.clone());
                }
                doubt.appeared = None;
                doubts.vanished.insert(id.clone(), doubt);
                rows.insert(
                    id.clone(),
                    Row {
                        size: row.size,
                        mtime: row.mtime,
                        identity: row.identity,
                        read: row.fingerprint.is_some(),
                    },
                );
            }
            if rows.is_empty() {
                return;
            }
            for entry in entries.filter(|entry| entry.size != 0) {
                let now = FirstSeen {
                    size: entry.size,
                    mtime: entry.mtime,
                };
                let first = self.newcomers.get(&entry.id).map(|new| new.first);
                match known.get(&entry.id) {
                    None => appeared.push((entry, first.unwrap_or(now))),
                    Some(row) => match row.rejoin.as_ref().and_then(|doubt| doubt.appeared) {
                        Some(first) => appeared.push((entry, first)),
                        None if !row.describes(entry.size, entry.mtime) => changed.push(entry),
                        None => {}
                    },
                }
            }
        });

        // Un comparso che nessuno ha confrontato e che è già sparito — nel
        // cestino, o sotto un altro nome — può essere la nota: lo dice solo la
        // sua riga ([`retained_rows`](Self::retained_rows)).
        for (id, row) in rows.iter().filter(|(_, row)| row.size != 0) {
            let Some(names) = left.get(&row.size) else {
                continue;
            };
            let doubt = doubts.vanished.get_mut(id).expect("ogni riga ha il dubbio");
            if !doubt.certain {
                add_all(doubt, names.iter().filter(|name| *name != id));
            }
        }
        doubts.changed = changed.iter().map(|entry| entry.id.clone()).collect();

        // Le identità si chiedono fuori dal lucchetto dell'anagrafe. Una coppia
        // già riconosciuta non ha altri nomi da cercare.
        let mut by_identity: BTreeMap<FileIdentity, Vec<&DocId>> = BTreeMap::new();
        for (id, row) in &rows {
            let doubt = &doubts.vanished[id];
            let settled = doubt.certain && !doubt.names.is_empty();
            if let Some(identity) = row.identity.filter(|_| row.size != 0 && !settled) {
                by_identity.entry(identity).or_default().push(id);
            }
        }
        let ask = |entry: &VaultEntry| {
            (!by_identity.is_empty())
                .then(|| self.docs.vault.file_identity(&entry.id))
                .flatten()
        };
        let mut sightings: BTreeMap<FileIdentity, Vec<(&VaultEntry, bool)>> = BTreeMap::new();
        for (entry, first) in appeared {
            let identity = ask(entry);
            if let Some(identity) = identity.filter(|identity| by_identity.contains_key(identity)) {
                sightings.entry(identity).or_default().push((entry, true));
            }
            doubts.newcomers.insert(
                entry.id.clone(),
                Newcomer {
                    first,
                    seen: FirstSeen {
                        size: entry.size,
                        mtime: entry.mtime,
                    },
                    identity,
                },
            );
        }
        for entry in changed {
            if let Some(identity) = ask(entry).filter(|id| by_identity.contains_key(id)) {
                sightings.entry(identity).or_default().push((entry, false));
            }
        }
        for (identity, seen) in &sightings {
            let gone = &by_identity[identity];
            for id in gone {
                let row = &rows[*id];
                let doubt = doubts
                    .vanished
                    .get_mut(*id)
                    .expect("ogni riga ha il dubbio");
                let first_time = doubt.names.is_empty() && !doubt.more;
                let as_it_was =
                    |entry: &VaultEntry| (entry.size, entry.mtime) == (row.size, row.mtime);
                for (entry, new) in seen {
                    // Per un nome che era di un'altra nota l'identità sola non
                    // basta ([`Index::candidates`]).
                    if (*new || as_it_was(entry)) && !doubt.add(&entry.id) {
                        break;
                    }
                }
                // Lo stesso file, con la misura e la data di prima, e nessun
                // altro da nessuna delle due parti: è la nota, e lo resta
                // qualunque cosa ci si scriva dopo.
                doubt.certain = first_time
                    && row.read
                    && gone.len() == 1
                    && matches!(seen.as_slice(), [(entry, true)] if as_it_was(entry));
            }
        }
        doubts
    }

    /// Un file ha cambiato nome mentre Fub guardava: il nome scritto nei dubbi
    /// lo segue, e con lui la prima volta che si è visto.
    pub(super) fn follow_rejoin_names(&mut self, from: &DocId, to: &DocId) {
        for doubt in self.suspended_from_rejoin.values_mut() {
            doubt.follow(from, to);
        }
        if let Some(newcomer) = self.newcomers.remove(from) {
            self.newcomers.insert(to.clone(), newcomer);
        }
        if self.unsettled.remove(from) {
            self.unsettled.insert(to.clone());
        }
    }

    /// La riga dell'anagrafe segue una rinomina **a dati spostati**
    /// ([`EntryStore::renamed`]), e con lei le righe delle note sparite che
    /// nominavano `from`. Solo in memoria: al file la porta chi ha lasciato il
    /// prestito ([`pending_entry_rows`](Self::pending_entry_rows)).
    pub(super) fn record_rename(&mut self, from: &DocId, to: &DocId) {
        // La mossa svuota il nome vecchio: ciò che ci si trova ancora non ha
        // potuto seguire, qualunque via abbia portato fin qui.
        if self.left_something(from, to) {
            self.suspended_from_rejoin
                .insert(from.clone(), Rejoin::sure(to.clone()));
        }
        // Sotto il nome vecchio resta la riga solo se ci è rimasto qualcosa di
        // questa nota. Ogni altro dubbio lì era di una nota di prima, il cui
        // nome è stato preso.
        let left = self
            .suspended_from_rejoin
            .get(from)
            .filter(|doubt| **doubt == Rejoin::sure(to.clone()))
            .cloned();
        if left.is_none() {
            self.suspended_from_rejoin.remove(from);
        }
        self.suspended_from_rejoin.remove(to);
        let doubts = match self
            .suspended_from_rejoin
            .iter()
            .any(|(id, doubt)| id != from && doubt.names.contains(to))
        {
            true => self
                .retained_rows()
                .into_iter()
                .filter(|(id, row)| {
                    id != from
                        && row
                            .rejoin
                            .as_ref()
                            .is_some_and(|doubt| doubt.names.contains(to))
                })
                .collect(),
            false => Vec::new(),
        };
        let now = self.indexes.core.entries.get(to);
        let now = now.map(|now| (now.size, now.mtime));
        let is_to =
            move |row: &StoredEntry| now.is_some_and(|(size, mtime)| row.describes(size, mtime));
        if let Err(and) = self.entry_store.renamed(from, to, left, doubts, is_to) {
            tracing::warn!(target: "fub.kernel", "anagrafe: {and}");
        }
    }

    /// Le righe dell'anagrafe accodate dalle rinomine e non ancora nel file, se
    /// ce ne sono.
    pub fn pending_entry_rows(&self) -> Option<PendingEntryRows> {
        self.entry_store
            .has_rows_to_append()
            .then(|| PendingEntryRows {
                entry_store: Arc::clone(&self.entry_store),
            })
    }

    /// Dopo la mossa di `from` in `to`, qualcosa è ancora sotto `from`? Uno
    /// spazio che non si riesce a guardare vale sì.
    fn left_something(&self, from: &DocId, to: &DocId) -> bool {
        // Cambiate solo le maiuscole, su un disco che non le distingue i due
        // nomi sono lo stesso posto: lo dice lui.
        if self.indexes.core.entries.contains_key(from) || self.docs.vault.same_file(from, to) {
            return false;
        }
        let (roots, fault) = self.docs.plugin_data_roots_and_fault();
        fault.is_some()
            || crate::docdata::holds(self.docs.vault.storage().as_ref(), &roots, from)
            || !matches!(self.drafts.get(from), Ok(None))
    }

    /// [`record_rename`](Self::record_rename) di una rinomina vista dal
    /// rilevatore. Se qualcosa è rimasto indietro la coppia è certa, e la
    /// prossima apertura riprova.
    pub(super) fn record_external_rename(&mut self, from: &DocId, to: &DocId, left_behind: bool) {
        if left_behind && !self.indexes.core.entries.contains_key(from) {
            self.suspended_from_rejoin
                .insert(from.clone(), Rejoin::sure(to.clone()));
        }
        self.record_rename(from, to);
    }

    /// Il file a questo path è una voce del vault?
    pub fn has_entry_at(&self, path: &Utf8Path) -> bool {
        self.docs
            .vault
            .doc_id_for_path(path)
            .is_ok_and(|id| self.indexes.core.entries.contains_key(&id))
    }

    /// I path delle voci che stanno sotto la cartella `folder`.
    pub fn entries_inside(&self, folder: &Utf8Path) -> Vec<Utf8PathBuf> {
        let Ok(id) = self.docs.vault.doc_id_for_path(folder) else {
            return Vec::new();
        };
        let prefix = format!("{id}/");
        self.indexes
            .core
            .entries
            .range(DocId::new(prefix.clone())..)
            .take_while(|(id, _)| id.as_str().starts_with(&prefix))
            .map(|(id, _)| folder.join(&id.as_str()[prefix.len()..]))
            .collect()
    }

    /// Ciò che serve a ricordare una rinomina vista dal rilevatore, se poi i
    /// dati non potranno seguirla. Si prende prima di toccare i due path: dopo,
    /// di `from` non c'è più la voce.
    pub fn rename_to_remember(&self, from: &Utf8Path, to: &Utf8Path) -> RenameToRemember {
        let id = |path| self.docs.vault.doc_id_for_path(path).ok();
        let ids = id(from).zip(id(to)).filter(|(from, to)| from != to);
        let row = ids.as_ref().and_then(|(from, _)| {
            let entry = self.indexes.core.entries.get(from)?;
            Some(StoredEntry {
                size: entry.size,
                mtime: entry.mtime,
                change_stamp: None,
                identity: self
                    .entry_store
                    .ask_known(from, |row| row.identity)
                    .flatten(),
                fingerprint: entry.fingerprint.clone(),
                metadata: None,
                rejoin: None,
            })
        });
        RenameToRemember {
            paths: [from.to_owned(), to.to_owned()],
            ids,
            row,
        }
    }

    /// Una rinomina che si è applicata come due path qualunque: il nome nuovo
    /// era occupato, o il file non si è lasciato leggere. Se `from` non c'è più,
    /// i suoi dati sono ancora lì e la nota è `to`: resta scritto, la raccolta
    /// non li tocca e la prossima apertura li porta dietro.
    pub fn remember_rename(&mut self, rename: RenameToRemember) {
        let Some((from, to)) = rename.ids else { return };
        if self.indexes.core.entries.contains_key(&from) {
            return;
        }
        // Anche `from` può essere il nome di passaggio di un'altra.
        self.follow_rejoin_names(&from, &to);
        let Some(mut row) = rename.row else { return };
        let doubt = Rejoin::sure(to);
        row.rejoin = doubt.written();
        self.suspended_from_rejoin.insert(from.clone(), doubt);
        if let Err(and) = self.entry_store.remember(from, row) {
            tracing::warn!(target: "fub.kernel", "anagrafe: {and}");
        }
    }

    /// Una nota che stava nel cestino è tornata sotto un altro nome. Il nome
    /// d'origine resta fra i possibili solo se lo porta un'altra.
    pub(super) fn follow_rejoin_restore(&mut self, original: &DocId, target: &DocId) {
        if original == target {
            return;
        }
        let taken = self.indexes.core.entries.contains_key(original);
        // Comparso ad app chiusa e mai confrontato: lo resta sotto il nome con
        // cui torna.
        let newcomer = match taken {
            true => self.newcomers.get(original).cloned(),
            false => self.newcomers.remove(original),
        };
        if let Some(newcomer) = newcomer {
            self.newcomers.insert(target.clone(), newcomer);
        }
        let naming = self
            .suspended_from_rejoin
            .values_mut()
            .filter(|doubt| doubt.names.contains(original));
        for doubt in naming {
            if taken {
                doubt.add(target);
            } else {
                doubt.follow(original, target);
            }
        }
    }

    /// Le righe delle note sparite la cui sorte non è decisa, con scritto
    /// accanto chi possono essere ([`store_entries`](Workspace::store_entries)).
    ///
    /// Un file comparso che non c'è più — cestinato prima che un'apertura
    /// arrivasse in fondo — entra fra i nomi per la sola misura: senza, la
    /// prossima apertura non saprebbe che nel cestino può esserci la nota.
    ///
    /// Con loro le righe dei file cambiati ad app chiusa di cui il confronto
    /// non è finito, com'erano: sotto quel nome i dati sono ancora della nota di
    /// ieri, e se oggi il file è un altro (`b → c`, poi `a → b`) lo dice solo
    /// quella riga.
    pub(super) fn retained_rows(&self) -> BTreeMap<DocId, StoredEntry> {
        let live = &self.indexes.core.entries;
        let mut left: BTreeMap<u64, Vec<&DocId>> = BTreeMap::new();
        for (id, new) in self
            .newcomers
            .iter()
            .filter(|(id, _)| !live.contains_key(*id))
        {
            left.entry(new.first.size).or_default().push(id);
        }
        self.suspended_from_rejoin
            .iter()
            .filter(|(id, _)| !live.contains_key(*id))
            .filter_map(|(id, doubt)| {
                let mut row = self.entry_store.known(id)?;
                let mut doubt = doubt.clone();
                if !doubt.certain && row.size != 0 {
                    add_all(
                        &mut doubt,
                        left.get(&row.size).into_iter().flatten().copied(),
                    );
                }
                row.rejoin = doubt.written();
                Some((id.clone(), row))
            })
            .chain(
                self.unsettled
                    .iter()
                    .filter(|id| live.contains_key(*id))
                    .filter_map(|id| Some((id.clone(), self.entry_store.known(id)?))),
            )
            .collect()
    }

    /// **Riconosce le rinomine che non ha visto nessuno** (§23.1), e restituisce
    /// i documenti su cui il dubbio ha sospeso il giudizio, con chi possono
    /// essere.
    ///
    /// # Il problema
    ///
    /// Il path è la chiave, e lo è per sempre
    /// ([0043](../../../docs/decisions/0188-identita-path-e-rename.md)). Chi
    /// rinomina una nota mentre Fub è aperto — dalla shell, dal Finder, da un
    /// client di sync — la fa seguire da tutto ciò che le sta attaccato, perché
    /// il rilevatore accoppia i due path e si finisce in
    /// [`migrate_identity`](Workspace::migrate_identity). Chi la rinomina mentre
    /// Fub è **chiuso** non ha nessuno che accoppi: alla riapertura una nota
    /// risulta sparita e ne risulta nata un'altra, e lo spazio per-documento, le
    /// versioni e — l'unica copia di un testo mai salvato — la **bozza** restano
    /// attaccati a un nome che non esiste più.
    ///
    /// Non è il caso di frontiera: un client di sync che rinomina ad app chiusa
    /// è il caso *normale* di chi tiene il vault su due macchine.
    ///
    /// # La terza strada
    ///
    /// La 0043 ha scartato l'id esterno, e giustamente — una tabella
    /// `path → id` tenuta dal kernel è «il path con un costume addosso». Ma la
    /// riassociazione non deve passare da un id: passa dal **contenuto**. Il
    /// materiale è già tutto su disco e non costa una lettura in più:
    /// l'anagrafe è durevole fra un avvio e l'altro
    /// ([0046](../../../docs/decisions/0188-identita-path-e-rename.md)) e porta
    /// l'impronta di ogni documento che qualcuno ha letto, e l'impronta di ciò
    /// che è comparso oggi l'ha appena calcolata
    /// [`plan_batch`](Workspace::plan_batch) leggendolo.
    ///
    /// # Le tre regole, e perché nessuna si poteva scrivere senza deciderla
    ///
    /// 1. **Uno a uno, o niente.** Due impronte uguali sono una rinomina solo se
    ///    una nota è *sparita*: due file identici comparsi senza che sparisse
    ///    niente sono una copia, e trattarli come una rinomina sposterebbe la
    ///    bozza dell'uno sull'altro. E quando ne spariscono N e ne compaiono N
    ///    con la stessa impronta, l'accoppiamento non è unico.
    /// 2. **Nel dubbio non si accoppia**, ed è il verso *opposto* a quello della
    ///    [0085](../../../docs/decisions/0187-autorita-e-schemi-su-disco.md): là nel
    ///    dubbio si conta come cambiamento, perché una rilettura di troppo costa
    ///    un file aperto. Qui un accoppiamento sbagliato consegna il testo non
    ///    salvato di una nota a un'altra, e non c'è nessun «di troppo» che
    ///    costi così poco.
    /// 3. **Nel dubbio non si nemmeno raccoglie.** Se le due mosse restano una
    ///    sola — non accoppiare — il dubbio finisce a `remove_dir_all`, che è
    ///    irreversibile, mentre aspettare costa qualche byte fermo. Quindi ciò
    ///    che questa funzione mette in dubbio esce dalla porta e la raccolta lo
    ///    salta: se domani l'ambiguità si scioglie (l'utente cancella la copia
    ///    di troppo), il giro dopo accoppia.
    ///
    ///    È in dubbio anche ciò che non si accoppia per una prova sola: un file
    ///    comparso con la **stessa impronta** e un'altra identità (un client di
    ///    sync che riscarica la nota sotto il nome nuovo e toglie il vecchio),
    ///    con la **stessa identità** e un altro contenuto (rinominata e
    ///    modificata sul posto), o della stessa misura e mai letto.
    ///
    /// # Quanto dura il dubbio
    ///
    /// Finché uno dei file che possono essere la nota c'è, o è nel cestino e si
    /// può ripristinare, **qualunque cosa ci sia scritto adesso**. I loro nomi
    /// stanno sulla riga della nota sparita ([`Rejoin`]), che resta
    /// nell'anagrafe ([`store_entries`](Workspace::store_entries)), e seguono le
    /// rinomine: quelle fatte in Fub subito, quelle ad app chiusa qui. Si
    /// rivaluta a ogni apertura, e finisce quando si accoppia, quando il nome
    /// vecchio ricompare, o quando di quei file non ne resta nessuno: allora è
    /// una cancellazione, e la raccolta scrive nel log cosa toglie.
    ///
    /// Una coppia **riconosciuta** e non finita — un'apertura fermata, una mossa
    /// fallita — si riprova anche se intanto la nota è cambiata.
    ///
    /// # Cosa resta fuori, e non per dimenticanza
    ///
    /// - **Il file vuoto**, che con un altro file vuoto ha per forza la stessa
    ///   impronta: zero byte non sono una prova di identità, sono l'assenza di
    ///   una prova. È il caso in cui la regola 1 sarebbe soddisfatta e la
    ///   conclusione falsa.
    /// - **Il cestino**: una nota cestinata non è sparita, è recuperabile, e
    ///   spostarne i dati su un omonimo li toglierebbe a chi la ripristina.
    /// - **Gli allegati**: la seconda fase calcola la stessa impronta dei
    ///   documenti direttamente dai byte, così una rinomina ad app chiusa può
    ///   ricongiungersi qui senza una riga di codice dedicata.
    /// - **Due nomi scambiati** fra note che ci sono tutte e due: nessuna è
    ///   sparita, e i dati restano sotto il nome che avevano.
    /// - **Un'anagrafe che non si è potuta leggere** (versione ignota, file
    ///   rotto): niente ieri, niente spariti, nessuna rinomina da vedere. Il
    ///   ricongiungimento è una capacità di un **derivato**, e perso il derivato
    ///   si perde anche lei — per un giro, e in silenzio.
    pub(super) fn rejoin_renamed_while_closed(&self) -> (Vec<RejoinPair>, BTreeMap<DocId, Rejoin>) {
        // Un cestino che non si legge non ferma le coppie: chiedono lo stesso
        // file, e un file che sta nel cestino non è una voce del vault di oggi.
        // Conta invece come «può essere lì» per i nomi registrati.
        let trashed = self.trashed_originals().ok();
        let entries = &self.indexes.core.entries;
        // C'era ieri, oggi non c'è, e portava l'impronta di un contenuto.
        //
        // La domanda si fa sulla tabella dov'è, senza copiarla (#523): si
        // leggono misura, identità e impronta, e si copia l'impronta delle
        // sole righe sparite. Dentro solo lavoro in memoria, e nessuna
        // domanda all'anagrafe: rientrare nel suo lucchetto di lettura con
        // uno scrittore in attesa può bloccarsi.
        let disappeared: BTreeMap<DocId, Vanished> = self.entry_store.with_all_known(|known| {
            known
                .iter()
                .filter(|(id, row)| row.size != 0 && !entries.contains_key(*id))
                .map(|(id, row)| {
                    let doubt = self.suspended_from_rejoin.get(id).cloned();
                    let gone = Vanished {
                        id: id.clone(),
                        size: row.size,
                        mtime: row.mtime,
                        identity: row.identity,
                        fingerprint: row.fingerprint.clone(),
                        doubt: doubt.unwrap_or_default(),
                        in_trash: trashed.as_ref().is_some_and(|all| all.may_hold(id)),
                    };
                    (id.clone(), gone)
                })
                .collect()
        });
        if disappeared.is_empty() {
            return (Vec::new(), BTreeMap::new());
        }
        let present = self.appeared_or_changed();
        let mut matching = Matching {
            entries,
            trashed: trashed.as_ref(),
            gone: &disappeared,
            paired: BTreeMap::new(),
            taken: BTreeSet::new(),
            all: std::cell::OnceCell::new(),
        };
        let mut pairs: Vec<RejoinPair> = Vec::new();

        // Prima le coppie che si vedono da sole: lo stesso file con lo stesso
        // contenuto, uno a uno.
        self.pair_by_key(&present, &mut matching, &mut pairs);

        // Poi ciò che la riga ricorda, e ciò che oggi si può soltanto
        // sospettare. Un giro in più per ogni nota che ne segue un'altra
        // trovata nel giro prima.
        let mut keys: BTreeMap<Key, usize> = BTreeMap::new();
        for key in disappeared.values().filter_map(Vanished::key) {
            *keys.entry(key).or_default() += 1;
        }
        // I nomi che erano di un'altra nota e non hanno più il suo contenuto: o
        // la catena si è capita sopra, o non basta l'essere rimasti soli.
        let replaced: BTreeSet<&DocId> = present
            .iter()
            .filter(|file| file.before.is_some())
            .map(|file| &file.entry.id)
            .collect();
        let mut suspended = BTreeMap::new();
        loop {
            let index = Index::new(&present, &matching.taken);
            let before = pairs.len();
            suspended.clear();
            for (id, gone) in &disappeared {
                if matching.paired.contains_key(id) {
                    continue;
                }
                let found = matching.of(gone, &index, &mut BTreeSet::from([id.clone()]));
                if let Some(to) = self.settles(gone, &found, &matching, &keys, &replaced) {
                    matching.paired.insert(id.clone(), to.clone());
                    matching.taken.insert(to.clone());
                    pairs.push(RejoinPair {
                        from: id.clone(),
                        to,
                        replaces: false,
                    });
                    continue;
                }
                // Nessun candidato: non è una rinomina, è una cancellazione. La
                // raccolta se ne occupa come si è sempre occupata.
                let mut doubt = Rejoin::default();
                for name in found.live.iter().chain(&found.held) {
                    if !doubt.add(name) {
                        break;
                    }
                }
                if !doubt.names.is_empty() {
                    doubt.certain = found.certain && doubt.names.len() == 1;
                    doubt.more |= found.more;
                    suspended.insert(id.clone(), doubt);
                }
            }
            if pairs.len() == before {
                break;
            }
        }

        for (id, doubt) in &suspended {
            tracing::warn!(
                target: "fub.kernel",
                "{id} non c'è più, e {} potrebbe essere la stessa nota rinominata: \
                 i suoi dati restano finché non si sa",
                doubt.names.first().map_or("un altro file", DocId::as_str)
            );
        }
        for RejoinPair { from, to, .. } in &pairs {
            // Il pavimento e la porta insieme (0062): una riga nel log per chi
            // fa assistenza, e l'evento di `announce_rejoin` per chi sta dentro
            // l'app.
            tracing::info!(
                target: "fub.kernel",
                "rinomina fatta ad app chiusa riconosciuta dall'impronta: {from} → {to}"
            );
        }
        (pairs, suspended)
    }

    /// I file che oggi ci sono e ieri no, e quelli che sotto lo stesso nome non
    /// hanno più il contenuto di ieri. Un file di zero byte non dice niente.
    fn appeared_or_changed(&self) -> Vec<Present<'_>> {
        let mut present = Vec::new();
        for entry in self.indexes.core.entries.values() {
            if entry.size == 0 {
                continue;
            }
            let now = FirstSeen {
                size: entry.size,
                mtime: entry.mtime,
            };
            let new = self.newcomers.get(&entry.id);
            // Senza copiare la riga: basta sapere se c'è, e se dice ancora il
            // file di oggi.
            let before = self.entry_store.ask_known(&entry.id, |row| {
                let still =
                    row.describes(entry.size, entry.mtime) && row.fingerprint == entry.fingerprint;
                (!still).then(|| (row.identity, row.fingerprint.clone()))
            });
            let (before, first) = match (new, before) {
                (Some(new), _) => (None, Some(new.first)),
                (None, None) => (None, Some(now)),
                (None, Some(Some(before))) => (Some(before), None),
                (None, Some(None)) => continue,
            };
            // L'identità della scansione vale finché il file è quello.
            let identity = match new.filter(|new| new.seen == now) {
                Some(Newcomer {
                    identity: Some(identity),
                    ..
                }) => Some(*identity),
                _ => self.docs.vault.file_identity(&entry.id),
            };
            present.push(Present {
                entry,
                identity,
                before,
                first,
            });
        }
        present
    }

    /// Le coppie con la stessa identità e la stessa impronta, uniche da tutte e
    /// due le parti, fra una nota sparita di cui non si sospetta già altro e un
    /// file di oggi.
    ///
    /// Se il nome nuovo era di un'altra nota, si segue anche lei: è una catena
    /// (`b → c`, poi `a → b`), e i suoi dati si spostano **prima**. Se il suo
    /// contenuto non è da nessuna parte, `a` è stata messa al suo posto: è la
    /// nota che non c'è più, e i suoi dati si fanno da parte. Se non si sa,
    /// nessuna delle due si muove.
    fn pair_by_key(
        &self,
        present: &[Present<'_>],
        matching: &mut Matching<'_>,
        pairs: &mut Vec<RejoinPair>,
    ) {
        let mut targets: BTreeMap<Key, Vec<&Present<'_>>> = BTreeMap::new();
        let mut identities: BTreeSet<FileIdentity> = BTreeSet::new();
        let mut contents: BTreeSet<&Revision> = BTreeSet::new();
        for file in present {
            if let Some(key) = file.key() {
                targets.entry(key).or_default().push(file);
            }
            identities.extend(file.identity);
            contents.extend(&file.entry.fingerprint);
        }
        // Un nome scritto accanto alla riga non toglie la nota da qui se è
        // comparso o cambiato **adesso**: è la scansione di questa apertura che
        // l'ha scritto, o quella di una che si è fermata.
        let open: BTreeSet<&DocId> = present.iter().map(|file| &file.entry.id).collect();
        let free: Vec<&Vanished> = matching
            .gone
            .values()
            .filter(|gone| {
                !gone.in_trash
                    && !gone.doubt.more
                    && gone.doubt.names.iter().all(|name| open.contains(name))
            })
            .collect();
        let mut sources: BTreeMap<Key, usize> = BTreeMap::new();
        let before = present.iter().filter_map(|file| {
            let (identity, read) = file.before.clone()?;
            Some((identity?, read?))
        });
        for key in free.iter().filter_map(|gone| gone.key()).chain(before) {
            *sources.entry(key).or_default() += 1;
        }
        'gone: for gone in free {
            let Some(mut key) = gone.key() else { continue };
            let mut from = gone.id.clone();
            let mut route: Vec<RejoinPair> = Vec::new();
            loop {
                if sources.get(&key) != Some(&1) {
                    continue 'gone;
                }
                let to = match unique(targets.get(&key)) {
                    Unique::One(to) => to,
                    // L'inizio della catena non ha coppia. Un anello dopo il
                    // primo invece sì: la nota che stava lì non c'è più, a patto
                    // che di lei non resti nessuna traccia.
                    Unique::None => {
                        let traces = identities.contains(&key.0) || contents.contains(&key.1);
                        match route.last_mut() {
                            Some(last) if !traces => last.replaces = true,
                            _ => continue 'gone,
                        }
                        break;
                    }
                    Unique::Many => continue 'gone,
                };
                let name = &to.entry.id;
                if matching.taken.contains(name) || route.iter().any(|pair| pair.to == *name) {
                    continue 'gone;
                }
                route.push(RejoinPair {
                    from: from.clone(),
                    to: name.clone(),
                    replaces: false,
                });
                match &to.before {
                    None => break,
                    Some((Some(identity), Some(read))) => {
                        key = (*identity, read.clone());
                        from = name.clone();
                    }
                    Some(_) => continue 'gone,
                }
            }
            for pair in route.into_iter().rev() {
                matching.paired.insert(pair.from.clone(), pair.to.clone());
                matching.taken.insert(pair.to.clone());
                pairs.push(pair);
            }
        }
    }

    /// Il file che `gone` è diventata, se i candidati ne lasciano uno e la prova
    /// basta: la coppia era già riconosciuta, o l'ambiguità si è sciolta e il
    /// file è lo stesso con lo stesso contenuto.
    fn settles(
        &self,
        gone: &Vanished,
        found: &Candidates,
        matching: &Matching<'_>,
        keys: &BTreeMap<Key, usize>,
        replaced: &BTreeSet<&DocId>,
    ) -> Option<DocId> {
        if gone.in_trash || found.more || !found.held.is_empty() || found.live.len() != 1 {
            return None;
        }
        let to = found.live.first()?;
        let entry = matching.entries.get(to)?;
        let taken = matching.taken.contains(to);
        if found.certain {
            // Con la misura e la data di prima il contenuto dev'essere quello:
            // se non lo è, o non si è potuto leggere, la prova era sbagliata.
            let as_it_was = (entry.size, entry.mtime) == (gone.size, gone.mtime);
            let contradicted =
                as_it_was && (entry.fingerprint.is_none() || entry.fingerprint != gone.fingerprint);
            return (!contradicted && (!taken || found.through_pair.contains(to)))
                .then(|| to.clone());
        }
        // Unica anche dalla parte delle note sparite. Uno dei suoi nomi
        // possibili, sparito anche lui, non è un'altra nota: era lo stesso file.
        let key = gone.key()?;
        let own =
            |name: &&DocId| matching.gone.get(*name).and_then(Vanished::key).as_ref() == Some(&key);
        if keys.get(&key) != Some(&(1 + gone.doubt.names.iter().filter(own).count())) {
            return None;
        }
        (!taken
            && !replaced.contains(to)
            && entry.fingerprint.as_ref() == Some(&key.1)
            && self.docs.vault.file_identity(to) == Some(key.0))
        .then(|| to.clone())
    }

    /// Le rinomine riconosciute, portate dietro **subito**: è la via di chi
    /// tiene il workspace intero (`finish_index`, `reindex`).
    pub(super) fn rejoin_now(&mut self, pairs: Vec<RejoinPair>) {
        let completed = self.pending_rejoin(pairs).invoke();
        self.absorb_rejoin(completed);
    }

    /// Accoglie ciò che il confronto ha deciso. Fino a dati spostati anche una
    /// coppia riconosciuta resta scritta: se il processo muore in mezzo, la
    /// prossima apertura la riprova.
    pub(super) fn settle_doubts(
        &mut self,
        pairs: &[RejoinPair],
        mut suspended: BTreeMap<DocId, Rejoin>,
    ) {
        for RejoinPair { from, to, .. } in pairs {
            if !self.indexes.core.entries.contains_key(from) {
                suspended.insert(from.clone(), Rejoin::sure(to.clone()));
            }
        }
        self.suspended_from_rejoin = suspended;
        // Di una mossa non finita resta anche ciò che serve a riconoscerla:
        // chi è comparso, e di chi era il nome preso. Se chi lo teneva non ha
        // ancora ceduto il posto, senza la sua riga i suoi dati passerebbero
        // per quelli di chi arriva.
        let (from, to): (BTreeSet<&DocId>, BTreeSet<&DocId>) =
            pairs.iter().map(|pair| (&pair.from, &pair.to)).unzip();
        self.newcomers.retain(|id, _| to.contains(id));
        let replaced: BTreeSet<&DocId> = pairs
            .iter()
            .filter(|pair| pair.replaces)
            .map(|pair| &pair.to)
            .collect();
        self.unsettled
            .retain(|id| from.contains(id) || replaced.contains(id));
    }

    /// Le rinomine riconosciute, con gli handle per portarne dietro i dati.
    pub(super) fn pending_rejoin(&self, pairs: Vec<RejoinPair>) -> PendingRejoin {
        // Senza rinomine non c'è niente da spostare, e l'elenco non si chiede.
        let (doc_data_roots, doc_data_fault) = if pairs.is_empty() {
            (Vec::new(), None)
        } else {
            self.docs.plugin_data_roots_and_fault()
        };
        PendingRejoin {
            pairs,
            organization: Arc::clone(&self.organization),
            drafts: Arc::clone(&self.drafts),
            entry_store: Arc::clone(&self.entry_store),
            storage: Arc::clone(self.docs.vault.storage()),
            doc_data_roots,
            doc_data_fault,
        }
    }

    /// Accoglie ciò che le mosse hanno detto. Un nome vecchio sotto cui è
    /// rimasto qualcosa resta in sospeso con la sua coppia: la raccolta non lo
    /// tocca, e la prossima apertura riprova, anche se intanto la nota è
    /// cambiata.
    fn absorb_rejoin(&mut self, completed: CompletedRejoin) {
        let CompletedRejoin {
            pairs,
            doc_data_warnings,
            left_behind,
        } = completed;
        self.doc_data_warnings.extend(doc_data_warnings);
        for RejoinPair { from, to, replaces } in &pairs {
            if !left_behind.contains(from) {
                self.suspended_from_rejoin.remove(from);
                self.unsettled.remove(from);
                if *replaces {
                    self.unsettled.remove(to);
                }
                self.newcomers.remove(to);
            }
        }
        self.announce_rejoin(pairs);
    }

    /// **E poi si dice**, con lo stesso evento della rinomina vista: chi tiene
    /// stato per-documento fuori dallo spazio dichiarato — il versioning, che
    /// ha uno store suo perché deve sopravvivere alla cancellazione (0044) —
    /// non ha altro modo di saperlo. Che la coda possa troncare (0034) è la
    /// ragione per cui i tre dati autorevoli che il kernel sa spostare sono
    /// stati spostati **prima**, e non aspettando che qualcuno ascoltasse.
    ///
    /// Non passa da [`emit_event`](Workspace::emit_event): racconta una rinomina
    /// di ieri, e i nomi scritti nei dubbi sono già quelli di oggi.
    fn announce_rejoin(&mut self, pairs: Vec<RejoinPair>) {
        if pairs.is_empty() {
            return;
        }
        self.as_actor(Actor::Kernel, |ws| {
            for RejoinPair { from, to, .. } in pairs {
                ws.dispatch.emit(Event::DocumentRenamed { from, to });
            }
        });
    }

    /// Dice le rinomine di un [`PendingRejoin`] già eseguito: gli avvisi dei
    /// dati che non hanno seguito, e un `DocumentRenamed` per ognuna. Non
    /// tocca il disco.
    pub fn finish_rejoin(&mut self, completed: CompletedRejoin) {
        self.absorb_rejoin(completed);
        self.dispatch_pending();
    }
}
