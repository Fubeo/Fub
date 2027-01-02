//! Il testo di partenza dei link per percorso che una rinomina ha riscritto.
//!
//! Vive in memoria e per la sessione, come un suggerimento e non come un dato:
//! senza, una rinomina disfatta scrive il testo canonico. Una voce vale finché
//! la nota è esattamente come l'ultima rinomina l'ha lasciata: una scrittura di
//! altri, o la nota che se ne va, la tolgono dalle stesse porte da cui passa
//! l'anagrafe ([`CoreIndex::set_entry`], [`CoreIndex::remove_entry`]).

use std::collections::HashMap;

use super::*;

/// La destinazione carattere per carattere: escape ed entità decodificati non
/// si ricompongono, quindi si ricorda la fetta della sorgente.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct RawText {
    /// Com'era scritta prima che Fub la toccasse.
    pub(crate) original: String,
    /// Com'è scritta adesso: serve a ritrovarne gli estremi, che il formato
    /// può avere allargato (`a\(b.png` → `<../a(b.png>`).
    pub(crate) now: String,
}

/// Il testo che un link aveva prima che Fub lo riscrivesse.
#[derive(Clone, Debug)]
pub(crate) struct OriginalLink {
    pub(crate) written: String,
    /// Il file a cui puntava. Un testo impreciso (altro caso, senza estensione)
    /// torna solo se il file è di nuovo lì, o ha ancora quel nome nelle cartelle
    /// che il testo nomina: dopo `A.png` → `a.png`, `A.png` non è più giusto.
    pub(crate) target: DocId,
    /// Lo stesso testo com'è nella sorgente; `None` se se n'è persa traccia.
    pub(crate) raw: Option<RawText>,
}

/// Una rinomina: il nome di prima e quello di dopo.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) struct Renamed {
    pub(crate) from: DocId,
    pub(crate) to: DocId,
}

impl Renamed {
    pub(crate) fn undoes(&self, other: &Renamed) -> bool {
        self.from == other.to && self.to == other.from
    }
}

/// Ciò che si ricorda di un link per percorso.
#[derive(Clone, Debug, Default)]
pub(crate) struct LinkState {
    pub(crate) original: Option<OriginalLink>,
    /// La rinomina che ha fatto puntare per caso a un file un link rotto, e che
    /// non ne ha toccato il testo: disfarla lo lascia com'è.
    pub(crate) broken: Option<Renamed>,
}

impl LinkState {
    fn is_empty(&self) -> bool {
        self.original.is_none() && self.broken.is_none()
    }
}

/// I link di un documento, per testo di adesso. Più link possono finire sullo
/// stesso testo: per ogni testo c'è una voce per **ciascun** link che lo porta,
/// anche di quelli che Fub non ha toccato, nell'ordine in cui compaiono.
#[derive(Debug)]
pub(crate) struct DocTexts {
    /// L'impronta del documento a cui queste voci si riferiscono.
    revision: Revision,
    pub(crate) links: HashMap<String, Vec<LinkState>>,
}

impl DocTexts {
    pub(crate) fn new(
        revision: Revision,
        states: impl IntoIterator<Item = (String, LinkState)>,
    ) -> Self {
        let mut links: HashMap<String, Vec<LinkState>> = HashMap::new();
        for (written, state) in states {
            links.entry(written).or_default().push(state);
        }
        links.retain(|_, states| !states.iter().all(LinkState::is_empty));
        DocTexts { revision, links }
    }
}

#[derive(Debug, Default)]
pub(crate) struct LinkTexts(HashMap<DocId, DocTexts>);

impl LinkTexts {
    /// Il documento ha ora questa impronta: se non è quella delle sue voci,
    /// qualcun altro l'ha scritto.
    pub(super) fn now_is(&mut self, doc: &DocId, fingerprint: Option<&Revision>) {
        if self
            .0
            .get(doc)
            .is_some_and(|texts| Some(&texts.revision) != fingerprint)
        {
            self.0.remove(doc);
        }
    }

    pub(super) fn forget(&mut self, doc: &DocId) {
        self.0.remove(doc);
    }

    pub(super) fn clear(&mut self) {
        self.0.clear();
    }
}

impl CoreIndex {
    /// I testi ricordati di `doc`, se è ancora come l'ultima rinomina l'ha
    /// lasciato (una riscrittura fallita lascia una voce che non lo descrive).
    pub(crate) fn link_texts_of(&self, doc: &DocId) -> Option<&DocTexts> {
        let texts = self.link_texts.0.get(doc)?;
        let now = self.entries.get(doc)?.fingerprint.as_ref();
        (now == Some(&texts.revision)).then_some(texts)
    }

    /// Le voci di `doc` dopo una rinomina, al posto di quelle che aveva.
    pub(crate) fn remember_link_texts(&mut self, doc: DocId, texts: Option<DocTexts>) {
        match texts.filter(|texts| !texts.links.is_empty()) {
            Some(texts) => self.link_texts.0.insert(doc, texts),
            None => self.link_texts.0.remove(&doc),
        };
    }

    /// Toglie le voci di `doc`, che sta per cambiare nome.
    pub(crate) fn take_link_texts(&mut self, doc: &DocId) -> Option<DocTexts> {
        self.link_texts.0.remove(doc)
    }

    /// Se il percorso già risolto `path` nominerà un file dopo che `gone` se ne
    /// sarà andato. Nel dubbio (stesso nome, altra estensione) dice di sì.
    pub(crate) fn path_is_taken(&self, path: &str, gone: &DocId) -> bool {
        let key = fub_abi::rules::path::resolution_key(path);
        self.names
            .with_path_key(&key)
            .chain(self.graph.sharing_path(&key))
            .any(|id| id != gone)
    }

    #[cfg(test)]
    pub(crate) fn remembered_link_texts(&self) -> usize {
        self.link_texts.0.len()
    }
}
