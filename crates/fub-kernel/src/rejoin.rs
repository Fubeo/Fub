//! **Chi potrebbe essere una nota sparita** (§23.1): ciò che la riga
//! dell'anagrafe ricorda del dubbio, da un'apertura all'altra.
//!
//! Qui c'è il solo dato, senza disco e senza workspace. La regola che lo
//! riempie e lo scioglie sta in `workspace/rejoin.rs`.

use std::collections::BTreeSet;

use fub_abi::model::DocId;
use serde::{Deserialize, Serialize};

use crate::storage::FileIdentity;

/// Quanti nomi si tengono per una nota sola. Una cartella di file tutti uguali
/// ricreata da un sync vale un nome per file **per ogni** nota sparita: oltre
/// questo numero si ricorda soltanto che ce n'erano altri
/// ([`Rejoin::more`]).
pub(crate) const NAMES: usize = 32;

/// Misura e data con cui un file nuovo si è visto la **prima** volta.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct FirstSeen {
    pub(crate) size: u64,
    pub(crate) mtime: u64,
}

/// Un file visto sotto il nome di una nota e **mai letto**: non è quello di cui
/// la riga dice impronta e identità.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Unread {
    pub(crate) size: u64,
    pub(crate) mtime: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) identity: Option<FileIdentity>,
}

/// Il campo facoltativo `rejoin` di una riga dell'anagrafe
/// ([`StoredEntry`](crate::entries::StoredEntry)).
///
/// Dice due cose, a seconda della riga. Sulla riga **conservata** di una nota
/// sparita: sotto quali nomi può essere adesso (`names`, `certain`, `more`).
/// Sulla riga di un file **presente**: che è comparso, e che nessuna apertura
/// arrivata in fondo l'ha ancora confrontato con le note sparite (`appeared`).
///
/// Il dubbio sta sulla riga sparita e non sull'assenza di quella presente: un
/// file che c'è ha sempre la sua riga, o la rinomina dopo — la **sua** — non
/// si riconoscerebbe più.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct Rejoin {
    #[serde(default, skip_serializing_if = "BTreeSet::is_empty")]
    pub(crate) names: BTreeSet<DocId>,
    /// L'unico nome è **la** nota, non una che potrebbe esserlo: la coppia si
    /// era riconosciuta. Vale anche se poi il file cambia contenuto.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) certain: bool,
    /// C'erano altri nomi oltre a quelli scritti.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) more: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) appeared: Option<FirstSeen>,
    /// Alla chiusura sotto il nome della nota c'era un altro file, senza che
    /// nessuno l'avesse detto: un editor che salva mettendo un file nuovo al
    /// posto del vecchio, o un'altra nota finita lì. La nota può essere l'uno o
    /// l'altro: si aspetta, e non si accoppia con nessuno dei due.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub(crate) unread: Option<Unread>,
    /// Quando il dubbio è nato, uno dei nomi era di un'altra nota: sotto quel
    /// nome ci sono i dati di **quella**, e dopo non lo dice più nessuno.
    /// L'essere rimasti soli non basta ad accoppiarsi.
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub(crate) occupied: bool,
}

impl Rejoin {
    /// La coppia riconosciuta: la nota è `to`.
    pub(crate) fn sure(to: DocId) -> Self {
        Rejoin {
            names: BTreeSet::from([to]),
            certain: true,
            ..Rejoin::default()
        }
    }

    /// Un nome in più. Con due nomi nessuno è certo. `false` se il posto è
    /// finito: chi scorre un elenco di candidati si ferma.
    pub(crate) fn add(&mut self, name: &DocId) -> bool {
        if self.names.contains(name) {
            return true;
        }
        self.certain = false;
        if self.names.len() == NAMES {
            self.more = true;
            return false;
        }
        self.names.insert(name.clone())
    }

    /// Il file `from` adesso si chiama `to`: il nome registrato lo segue.
    pub(crate) fn follow(&mut self, from: &DocId, to: &DocId) {
        if self.names.remove(from) {
            self.names.insert(to.clone());
        }
    }

    /// Niente da ricordare: la riga si scrive senza il campo.
    pub(crate) fn is_empty(&self) -> bool {
        *self == Rejoin::default()
    }

    pub(crate) fn written(&self) -> Option<Self> {
        (!self.is_empty()).then(|| self.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::entries::StoredEntry;

    /// La riga com'era prima di questo campo, dichiarata qui per intero: è
    /// ciò con cui la legge un Fub più vecchio.
    #[derive(Debug, PartialEq, Serialize, Deserialize)]
    struct OlderEntry {
        size: u64,
        mtime: u64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        change_stamp: Option<u64>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        identity: Option<crate::storage::FileIdentity>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        fingerprint: Option<fub_abi::edit::Revision>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        metadata: Option<crate::entries::StoredMeta>,
    }

    const BEFORE: &str =
        r#"{"size":3,"mtime":7,"identity":{"volume":1,"file":2},"fingerprint":"ab"}"#;

    #[test]
    fn an_older_fub_reads_a_row_that_remembers_the_doubt() {
        let mut row: StoredEntry = serde_json::from_str(BEFORE).unwrap();
        for rejoin in [
            Rejoin::sure(DocId::new("b.md")),
            Rejoin {
                appeared: Some(FirstSeen { size: 3, mtime: 7 }),
                ..Rejoin::default()
            },
            Rejoin {
                unread: Some(Unread {
                    size: 4,
                    mtime: 9,
                    identity: None,
                }),
                occupied: true,
                ..Rejoin::default()
            },
        ] {
            row.rejoin = Some(rejoin);
            let line = serde_json::to_string(&row).unwrap();
            assert!(line.contains("\"rejoin\""));
            let older: OlderEntry = serde_json::from_str(&line).expect("non la rifiuta");
            assert_eq!(serde_json::to_string(&older).unwrap(), BEFORE);
            assert_eq!(serde_json::from_str::<StoredEntry>(&line).unwrap(), row);
        }
    }

    #[test]
    fn a_row_without_the_field_reads_and_writes_as_before() {
        let row: StoredEntry = serde_json::from_str(BEFORE).unwrap();
        assert_eq!(row.rejoin, None);
        assert_eq!(serde_json::to_string(&row).unwrap(), BEFORE);
        assert_eq!(Rejoin::default().written(), None);
    }

    #[test]
    fn a_second_name_takes_certainty_away_and_the_names_have_a_ceiling() {
        let mut doubt = Rejoin::sure(DocId::new("b.md"));
        assert!(doubt.add(&DocId::new("b.md")) && doubt.certain);
        assert!(doubt.add(&DocId::new("c.md")) && !doubt.certain);
        for n in 0..NAMES {
            doubt.add(&DocId::new(format!("n{n}.md")));
        }
        assert_eq!(doubt.names.len(), NAMES);
        assert!(doubt.more);
    }
}
