//! **Chi può essere una nota sparita**: i file di oggi per ciò che li può legare
//! a lei, e i nomi che la sua riga ricorda. Qui si cercano i candidati; quanti
//! ne bastano per una coppia lo decide il modulo sopra.

use super::*;
use crate::vault::TrashOrigins;

/// Lo stesso file con lo stesso contenuto: ciò che basta a riconoscere una nota
/// sotto un altro nome.
pub(super) type Key = (FileIdentity, Revision);

/// Una voce che l'anagrafe conosceva e che il vault di oggi non ha.
pub(super) struct Vanished {
    pub(super) id: DocId,
    pub(super) size: u64,
    pub(super) mtime: u64,
    pub(super) identity: Option<FileIdentity>,
    pub(super) fingerprint: Option<Revision>,
    pub(super) doubt: Rejoin,
    /// Il suo nome sta (anche) nel cestino: è recuperabile, e non si accoppia.
    pub(super) in_trash: bool,
}

impl Vanished {
    /// `None` anche se la nota può essere un altro file, mai letto: di prove ce
    /// ne sono due, e una sola non decide.
    pub(super) fn key(&self) -> Option<Key> {
        if self.doubt.unread.is_some() {
            return None;
        }
        Some((self.identity?, self.fingerprint.clone()?))
    }
}

/// Un file del vault di oggi che può essere una nota sparita.
pub(super) struct Present<'a> {
    pub(super) entry: &'a VaultEntry,
    pub(super) identity: Option<FileIdentity>,
    /// Il nome era già di un'altra nota, e questo è ciò che la sua riga dice
    /// del contenuto di prima. `None` per un file comparso.
    pub(super) before: Option<(Option<FileIdentity>, Option<Revision>)>,
    /// Misura e data della prima volta, se il file è comparso.
    pub(super) first: Option<FirstSeen>,
}

impl Present<'_> {
    pub(super) fn key(&self) -> Option<Key> {
        Some((self.identity?, self.entry.fingerprint.clone()?))
    }

    /// Sotto quel nome c'è ancora il file di ieri. Un'identità diversa da
    /// quella di una nota sparita non basta a dirlo: un disco che si rinumera
    /// le cambia tutte.
    pub(super) fn kept_its_file(&self) -> bool {
        self.before
            .as_ref()
            .is_some_and(|(was, _)| was.is_some() && *was == self.identity)
    }

    /// Il nome era di un'altra nota. Non lo dice una riga senza impronta con
    /// l'identità di oggi: è lo stesso file, che si rilegge.
    pub(super) fn took_a_name(&self) -> bool {
        match &self.before {
            None => false,
            Some((_, read)) => read.is_some() || !self.kept_its_file(),
        }
    }
}

/// I file di oggi per ciò che li può legare a una nota sparita. Si rifà a ogni
/// giro senza quelli che hanno già trovato la loro: scorrerli ogni volta per
/// scartarli costava il quadrato dei file (8.000 note uguali: il doppio
/// dell'apertura).
///
/// Un nome che c'era già e oggi ha altri byte può essere quello su cui la nota
/// è finita. Non lo è se ha ancora l'identità che aveva **lui** ieri: è un'altra
/// nota che ha gli stessi byte. Un'identità solo diversa da quella della nota
/// sparita non lo esclude: può essere un file nuovo, o un disco rinumerato.
pub(super) struct Index<'a> {
    by_identity: BTreeMap<FileIdentity, Vec<&'a Present<'a>>>,
    by_content: BTreeMap<(u64, &'a Revision), Names<'a>>,
    /// Comparsi o cambiati e non letti, o cambiati dopo la prima volta: resta
    /// la misura che avevano, e non basta a escludere niente.
    unread: BTreeMap<u64, Names<'a>>,
    /// Tutti i comparsi e i cambiati, per una nota sparita di cui manca
    /// l'impronta.
    by_size: BTreeMap<u64, Names<'a>>,
}

/// I nomi che valgono sempre, e quelli rimasti al loro file di ieri, per data:
/// questi contano solo per chi la sua identità non la sa, o ha la stessa data.
/// Un numero può ricapitare, e misura, contenuto e data insieme pesano di più.
#[derive(Default)]
struct Names<'a> {
    open: Vec<&'a DocId>,
    known: BTreeMap<u64, Vec<&'a DocId>>,
}

impl<'a> Names<'a> {
    fn push(&mut self, file: &Present<'a>) {
        let entry = file.entry;
        match file.kept_its_file() {
            true => self.known.entry(entry.mtime).or_default().push(&entry.id),
            false => self.open.push(&entry.id),
        }
    }
}

/// I nomi di `names` per una nota con questa identità e questa data.
fn names_for<'a, 's>(
    names: Option<&'s Names<'a>>,
    identity: Option<FileIdentity>,
    mtime: u64,
) -> impl Iterator<Item = &'a DocId> + 's {
    let dates = match identity {
        None => 0..=u64::MAX,
        Some(_) => mtime..=mtime,
    };
    let known = names.into_iter().flat_map(move |names| {
        let dated = names.known.range(dates.clone());
        dated.flat_map(|(_, names)| names)
    });
    names
        .into_iter()
        .flat_map(|names| &names.open)
        .chain(known)
        .copied()
}

impl<'a> Index<'a> {
    pub(super) fn new(present: &'a [Present<'a>], taken: &BTreeSet<DocId>) -> Self {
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
            index.by_size.entry(entry.size).or_default().push(file);
            match &entry.fingerprint {
                Some(read) => index
                    .by_content
                    .entry((entry.size, read))
                    .or_default()
                    .push(file),
                None => index.unread.entry(entry.size).or_default().push(file),
            }
            let Some(first) = file.first else { continue };
            if (first.size, first.mtime) != (entry.size, entry.mtime) {
                index.unread.entry(first.size).or_default().push(file);
            }
        }
        index
    }

    /// Chi può essere `gone`, senza ciò che la sua riga ricorda.
    pub(super) fn candidates<'s>(
        &'s self,
        gone: &'s Vanished,
    ) -> impl Iterator<Item = &'a DocId> + 's {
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
        // Del file mai letto che stava sotto il nome della nota si sanno solo
        // identità e misura: bastano a tenere il dubbio, che è tutto ciò che ne
        // può nascere.
        let unread = gone.doubt.unread;
        let other_file = unread
            .and_then(|unread| self.by_identity.get(&unread.identity?))
            .into_iter()
            .flatten()
            .map(|file| &file.entry.id);
        let other_size = unread.and_then(|unread| self.by_size.get(&unread.size));
        same_file
            .chain(names_for(same_text, gone.identity, mtime))
            .chain(names_for(self.unread.get(&size), gone.identity, mtime))
            .chain(other_file)
            .chain(names_for(
                other_size,
                unread.and_then(|unread| unread.identity),
                unread.map_or(mtime, |unread| unread.mtime),
            ))
    }
}

/// Chi può essere una nota sparita, a conti fatti.
#[derive(Default)]
pub(super) struct Candidates {
    pub(super) live: BTreeSet<DocId>,
    /// Nomi registrati che stanno nel cestino: la nota è recuperabile.
    pub(super) held: BTreeSet<DocId>,
    /// Quelli raggiunti seguendo una rinomina riconosciuta adesso.
    pub(super) through_pair: BTreeSet<DocId>,
    pub(super) certain: bool,
    pub(super) more: bool,
}

/// Il confronto, con ciò che serve a rispondere e senza prestiti in scrittura.
pub(super) struct Matching<'a> {
    pub(super) entries: &'a BTreeMap<DocId, VaultEntry>,
    pub(super) trashed: Option<&'a TrashOrigins>,
    pub(super) gone: &'a BTreeMap<DocId, Vanished>,
    pub(super) paired: BTreeMap<DocId, DocId>,
    pub(super) taken: BTreeSet<DocId>,
    /// Tutto il vault per contenuto, composto alla prima domanda: scorrerlo per
    /// ogni nota con troppi nomi costava il quadrato dei file.
    pub(super) all: std::cell::OnceCell<ByContent<'a>>,
}

pub(super) type ByContent<'a> = BTreeMap<(u64, &'a Revision), Vec<&'a DocId>>;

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

    pub(super) fn of(
        &self,
        gone: &Vanished,
        index: &Index<'a>,
        seen: &mut BTreeSet<DocId>,
    ) -> Candidates {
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
