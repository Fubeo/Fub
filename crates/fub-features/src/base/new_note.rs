//! Dove e come nasce una nota nuova dalla Base: le proprietà che il filtro
//! chiede a ogni riga (`create_defaults`) e la cartella (`create_folder`).

use std::collections::{BTreeMap, BTreeSet};

use fub_format_base::model::FilterOp;
use fub_format_base::FilterDef;
use serde_json::Value;

/// Only equalities implied by every branch are safe for a newly created note.
/// Contradictory equalities are dropped instead of manufacturing a match.
fn defaults_for(filter: &FilterDef) -> BTreeMap<String, Value> {
    match filter {
        FilterDef::Condition {
            property: Some(key),
            op: FilterOp::Is,
            value,
            ..
        } if !value.is_null() && !key.starts_with("file.") && !key.starts_with("formula.") => {
            BTreeMap::from([(
                key.strip_prefix("prop.").unwrap_or(key).to_string(),
                value.clone(),
            )])
        }
        FilterDef::And(parts) => {
            let mut out = BTreeMap::new();
            let mut conflicts = BTreeSet::new();
            for part in parts {
                for (key, value) in defaults_for(part) {
                    if out.get(&key).is_some_and(|prior| prior != &value) {
                        conflicts.insert(key.clone());
                    } else if !conflicts.contains(&key) {
                        out.insert(key, value);
                    }
                }
            }
            for key in conflicts {
                out.remove(&key);
            }
            out
        }
        FilterDef::Or(parts) => {
            let Some(first) = parts.first() else {
                return BTreeMap::new();
            };
            let mut out = defaults_for(first);
            for part in &parts[1..] {
                let branch = defaults_for(part);
                out.retain(|key, value| branch.get(key) == Some(value));
            }
            out
        }
        _ => BTreeMap::new(),
    }
}
pub(super) fn create_defaults(global: &FilterDef, local: &FilterDef) -> BTreeMap<String, Value> {
    defaults_for(&FilterDef::And(vec![global.clone(), local.clone()]))
}
/// La cartella che il filtro chiede a ogni riga (`file: path`, `in_folder`),
/// perché una nota nuova nasca dove la vista la mostra (IMP-717). Come per
/// [`defaults_for`], solo ciò che vale in ogni ramo: in un `and` la cartella
/// più interna, se le altre la contengono; in un `or` la stessa in ogni ramo.
/// Altrimenti nessuna, e la nota nasce nella cartella della Base.
fn folder_for(filter: &FilterDef) -> Option<String> {
    let inside = |inner: &str, outer: &str| {
        outer.is_empty() || inner == outer || inner.starts_with(&format!("{outer}/"))
    };
    match filter {
        FilterDef::Condition {
            file: Some(field),
            op: FilterOp::InFolder,
            value: Value::String(folder),
            ..
        } if field == "path" => Some(folder.trim().trim_matches('/').to_string()),
        FilterDef::And(parts) => {
            let folders: Vec<String> = parts.iter().filter_map(folder_for).collect();
            let deepest = folders.iter().max_by_key(|folder| folder.len())?;
            folders
                .iter()
                .all(|folder| inside(deepest, folder))
                .then(|| deepest.clone())
        }
        FilterDef::Or(parts) => {
            let first = folder_for(parts.first()?)?;
            parts[1..]
                .iter()
                .all(|part| folder_for(part).as_deref() == Some(first.as_str()))
                .then_some(first)
        }
        _ => None,
    }
}
pub(super) fn create_folder(global: &FilterDef, local: &FilterDef) -> Option<String> {
    folder_for(&FilterDef::And(vec![global.clone(), local.clone()]))
}
