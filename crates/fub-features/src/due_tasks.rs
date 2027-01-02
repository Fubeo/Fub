//! I compiti con scadenza in un giorno o in un intervallo, letti dal modello di
//! una nota, più la spunta difensiva condivisa fra calendario e Scrivania
//! (`piano/cornice-margine`, T3).
//!
//! La pagina del giorno (`template/view/day.rs`), il calendario (`calendar_grid.rs`)
//! e la Scrivania (`dashboard/desk.rs`) fanno la stessa domanda: l'indice dice
//! quali note hanno un compito che scade nell'intervallo ([`QueryPredicate::TaskDue`]),
//! e qui si leggono i compiti di ciascuna nota.

use fub_abi::error::PluginError;
use fub_abi::model::{Block, DocumentModel, TaskMarker};
use fub_abi::rules::tasks::{task_due, task_text};
use fub_abi::traits::HostApi;
use fub_abi::DocId;
use serde_json::{json, Value};

const CMD_TASK_TOGGLE: &str = "note.task.toggle";

/// Un compito con scadenza letto dal modello: nota, offset byte del marcatore,
/// giorno di scadenza (dall'epoca), simbolo del marcatore, stato e testo senza
/// la scadenza.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct DueTask {
    pub(crate) doc: DocId,
    pub(crate) at: usize,
    pub(crate) day: i64,
    pub(crate) symbol: Option<char>,
    pub(crate) done: bool,
    pub(crate) text: String,
}

fn marker_symbol(marker: TaskMarker) -> Option<char> {
    marker.symbol
}

/// I compiti (aperti **e fatti**) di un modello che scadono nell'intervallo
/// chiuso `[from, to]` (giorni dall'epoca), in ordine di posizione.
pub(crate) fn due_between(model: &DocumentModel, doc: &DocId, from: i64, to: i64) -> Vec<DueTask> {
    let mut found = Vec::new();
    let mut pending: Vec<&Block> = model.body.iter().rev().collect();
    while let Some(block) = pending.pop() {
        match block {
            Block::List { items, .. } => {
                for item in items.iter().rev() {
                    pending.extend(item.blocks.iter().rev());
                }
                for item in items {
                    let Some(marker) = item.task else { continue };
                    let text = task_text(&item.blocks);
                    let Some(due) = task_due(&text) else { continue };
                    let Some(day) = due.day else { continue };
                    if day < from || day > to {
                        continue;
                    }
                    // Il testo senza la scadenza: chi lo mostra dice già il giorno.
                    let before = text[..due.from].trim_end();
                    let after = text[due.to..].trim_start();
                    let label = match (before.is_empty(), after.is_empty()) {
                        (_, true) => before.to_string(),
                        (true, false) => after.to_string(),
                        (false, false) => format!("{before} {after}"),
                    };
                    found.push(DueTask {
                        doc: doc.clone(),
                        at: marker.span.start,
                        day,
                        symbol: marker_symbol(marker),
                        done: marker.checked(),
                        text: label,
                    });
                }
            }
            Block::Quote { blocks, .. } | Block::Custom { blocks, .. } => {
                pending.extend(blocks.iter().rev())
            }
            _ => {}
        }
    }
    found.sort_by_key(|task| task.at);
    found
}

/// I compiti aperti di un modello che scadono il giorno `day` (giorni dall'epoca).
pub(crate) fn due_on(model: &DocumentModel, doc: &DocId, day: i64) -> Vec<DueTask> {
    due_between(model, doc, day, day)
        .into_iter()
        .filter(|task| !task.done)
        .collect()
}

/// Riferimento difensivo a un compito nel payload di un'azione (`doc`, `at`,
/// `symbol`, `text`, `revision`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct TaskRef {
    pub(crate) doc: DocId,
    pub(crate) at: usize,
    pub(crate) symbol: Option<char>,
    pub(crate) text: String,
    pub(crate) revision: Option<String>,
}

impl TaskRef {
    pub(crate) fn of(payload: &Value) -> Option<Self> {
        let doc = payload.get("doc")?.as_str()?;
        let at = usize::try_from(payload.get("at")?.as_u64()?).ok()?;
        let symbol = payload
            .get("symbol")
            .and_then(|v| v.as_str())
            .and_then(|s| s.chars().next());
        let text = payload.get("text")?.as_str()?.to_string();
        let revision = payload
            .get("revision")
            .and_then(|v| v.as_str())
            .map(ToString::to_string);
        Some(Self {
            doc: DocId::new(doc),
            at,
            symbol,
            text,
            revision,
        })
    }

    pub(crate) fn to_payload(&self) -> Value {
        let mut obj = json!({
            "doc": self.doc.as_str(),
            "at": self.at,
            "text": self.text,
        });
        if let Some(sym) = self.symbol {
            obj["symbol"] = json!(sym.to_string());
        }
        if let Some(ref rev) = self.revision {
            obj["revision"] = json!(rev);
        }
        obj
    }
}

/// Esito di rifiuto di [`toggle_task`].
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Refusal {
    Changed,
    ReadOnly,
    Failed,
}

impl Refusal {
    pub(crate) fn as_str(self) -> &'static str {
        match self {
            Self::Changed => "changed",
            Self::ReadOnly => "read_only",
            Self::Failed => "failed",
        }
    }
}

/// Spunta un compito solo se nel documento c'è ancora esattamente lo stesso
/// compito (stesso `at`, stesso `symbol` e stesso `text` senza la scadenza).
pub(crate) fn toggle_task(host: &mut dyn HostApi, task: &TaskRef) -> Result<(), Refusal> {
    let model = match host.read_model(&task.doc) {
        Ok(m) => m,
        Err(PluginError::Conflict(_) | PluginError::NotFound(_)) => return Err(Refusal::Changed),
        Err(PluginError::PermissionDenied(_)) => return Err(Refusal::ReadOnly),
        Err(_) => return Err(Refusal::Failed),
    };
    let still_there = due_between(&model, &task.doc, i64::MIN, i64::MAX)
        .into_iter()
        .any(|t| t.at == task.at && t.symbol == task.symbol && t.text == task.text);
    if !still_there {
        return Err(Refusal::Changed);
    }
    let mut args = json!({
        "doc": task.doc.as_str(),
        "at": [task.at],
    });
    if let Some(ref rev) = task.revision {
        args["revision"] = json!(rev);
    }
    match host.run_command(CMD_TASK_TOGGLE, args) {
        Ok(_) => Ok(()),
        Err(PluginError::Conflict(_) | PluginError::NotFound(_)) => Err(Refusal::Changed),
        Err(PluginError::PermissionDenied(_)) => Err(Refusal::ReadOnly),
        Err(_) => Err(Refusal::Failed),
    }
}
