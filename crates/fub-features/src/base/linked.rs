//! Le note legate di una derivazione: quali Relazioni il piano chiede di
//! risolvere (`rollup_deps`) e le note legate della richiesta, per cartella.
use std::collections::{BTreeMap, BTreeSet};
use std::sync::Arc;

use fub_abi::error::PluginError;
use fub_format_base::formula::{BaseValue, Formula, LinkedNote, LinkedNotes};

use super::{
    bad, check_intermediate, property_value, InputLinked, Planned, MAX_BASE_ROWS_PER_CALL,
};

/// Le Relazioni che i riepiloghi (`rollup`) della vista leggono, e le
/// proprietà delle note legate che chiedono: dalle formule della base e dalle
/// espressioni dei riepiloghi della vista. Il piano le dice alla superficie,
/// che risolve i link di quelle Relazioni e manda le note legate a `derive`.
pub(super) fn rollup_deps(plan: &Planned<'_>) -> (Vec<String>, Vec<String>) {
    let mut relations = BTreeSet::new();
    let mut linked = BTreeSet::new();
    let summaries = plan
        .view
        .summaries
        .iter()
        .filter_map(|summary| summary.expression.as_deref())
        .filter_map(|source| Formula::parse(source).ok());
    for formula in plan
        .formulas
        .values()
        .filter_map(|f| f.as_ref().ok())
        .cloned()
        .chain(summaries)
    {
        relations.extend(formula.relation_deps);
        linked.extend(formula.linked_deps);
    }
    (
        relations.into_iter().collect(),
        linked.into_iter().collect(),
    )
}
/// Le note legate della richiesta, una volta per derivazione, come le legge
/// ogni riga: quelle senza cartella valgono per tutte (`any`), quelle con una
/// cartella per le righe di quella (`folders`, già unite a `any`).
pub(super) struct LinkedByFolder {
    any: Arc<LinkedNotes>,
    folders: BTreeMap<String, Arc<LinkedNotes>>,
}

impl LinkedByFolder {
    /// Le note legate dal punto di vista della riga `doc`.
    pub(super) fn of_row(&self, doc: &str) -> Arc<LinkedNotes> {
        let folder = doc.rsplit_once('/').map(|(f, _)| f).unwrap_or("");
        Arc::clone(self.folders.get(folder).unwrap_or(&self.any))
    }
}

pub(super) fn linked_notes(linked: Vec<InputLinked>) -> Result<LinkedByFolder, PluginError> {
    if linked.len() > MAX_BASE_ROWS_PER_CALL {
        return Err(bad("base: troppe note legate per derivazione"));
    }
    let mut notes = LinkedNotes::new();
    let mut by_folder: BTreeMap<String, LinkedNotes> = BTreeMap::new();
    for input in linked {
        if input.target.is_empty() || input.doc.is_empty() {
            return Err(bad("base: nota legata senza pagina o documento"));
        }
        let props: BTreeMap<String, BaseValue> = input
            .props
            .iter()
            .map(|(k, v)| (k.clone(), property_value(v)))
            .collect();
        for value in props.values() {
            check_intermediate(value)?;
        }
        let note = LinkedNote {
            doc: input.doc,
            props,
        };
        match input.folder {
            Some(folder) => by_folder
                .entry(folder)
                .or_default()
                .insert(input.target, note),
            None => notes.insert(input.target, note),
        };
    }
    let folders = by_folder
        .into_iter()
        .map(|(folder, own)| {
            let mut all = notes.clone();
            all.extend(own);
            (folder, Arc::new(all))
        })
        .collect();
    Ok(LinkedByFolder {
        any: Arc::new(notes),
        folders,
    })
}
