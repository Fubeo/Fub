//! Le note legate di una derivazione: quali Relazioni il piano chiede di
//! risolvere (`rollup_deps`), le note legate della richiesta, per cartella, e
//! il loro inverso, le colonne `linked_from.<chiave>` (`invert`).
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

use fub_abi::error::PluginError;
use fub_format_base::formula::{linked_notes_of, BaseValue, Formula, LinkedNote, LinkedNotes};

use super::{
    bad, check_intermediate, columns, property_value, InputLinked, InputRow, Planned,
    MAX_BASE_ROWS_PER_CALL,
};

/// Lo spazio solo di Fub delle colonne «Collegata da»: `linked_from.libri` è
/// la colonna delle note che legano la riga nella Relazione `libri`. La
/// chiave è tutto ciò che segue il primo `linked_from.`, punti compresi.
pub(super) const LINKED_FROM: &str = "linked_from.";

/// Le chiavi delle colonne `linked_from.*` (colonne, ordinamento, gruppo,
/// riepiloghi), senza ripetizioni.
pub(super) fn linked_from_keys(plan: &Planned<'_>) -> BTreeSet<String> {
    let columns = columns(plan);
    columns
        .iter()
        .chain(plan.view.sort.iter().map(|sort| &sort.key))
        .chain(plan.view.group.iter().map(|group| &group.key))
        .chain(plan.view.summaries.iter().map(|summary| &summary.key))
        .filter_map(|key| key.strip_prefix(LINKED_FROM))
        .filter(|key| !key.is_empty())
        .map(str::to_string)
        .collect()
}

/// L'inverso: per ogni riga R e chiave K, le note D a cui i link di R.K
/// risolvono (`linked_notes_of` con `linked.of_row(R)`); D riceve R.
/// Ogni cella: `BaseValue::List` di `BaseValue::Link { target: <path senza
/// .md>, label: Some(<nome del file senza .md>) }`, sorgenti ordinate per path
/// e senza ripetizioni. Un link rotto non lega; R che lega sé stessa compare.
pub(super) fn invert(
    rows: &[InputRow],
    keys: &BTreeSet<String>,
    linked: &LinkedByFolder,
) -> HashMap<String, BTreeMap<String, BaseValue>> {
    if keys.is_empty() {
        return HashMap::new();
    }
    // Nota legata → chiave → righe che la legano, per path.
    let mut sources: HashMap<String, BTreeMap<&str, BTreeSet<&str>>> = HashMap::new();
    for row in rows {
        let notes = linked.of_row(&row.doc);
        for key in keys {
            let Some(value) = row.props.get(key) else {
                continue;
            };
            for note in linked_notes_of(&property_value(value), &notes) {
                sources
                    .entry(note.doc.clone())
                    .or_default()
                    .entry(key.as_str())
                    .or_default()
                    .insert(row.doc.as_str());
            }
        }
    }
    sources
        .into_iter()
        .map(|(doc, by_key)| {
            let cells = by_key
                .into_iter()
                .map(|(key, rows)| {
                    let links = rows.into_iter().map(source_link).collect();
                    (key.to_string(), BaseValue::List(links))
                })
                .collect();
            (doc, cells)
        })
        .collect()
}

/// Il link a una nota che lega la riga, come lo scriverebbe una Relazione:
/// il path senza `.md` (`[[Autori/Asimov]]`), col nome del file per testo.
fn source_link(doc: &str) -> BaseValue {
    let target = doc.strip_suffix(".md").unwrap_or(doc);
    let name = target.rsplit('/').next().unwrap_or(target);
    BaseValue::Link {
        target: target.to_string(),
        label: Some(name.to_string()),
    }
}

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
    // Le colonne «Collegata da» leggono gli stessi link, al contrario: la
    // superficie li risolve come quelli dei riepiloghi.
    relations.extend(linked_from_keys(plan));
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
        return Err(super::refusals::too_many(MAX_BASE_ROWS_PER_CALL));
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
