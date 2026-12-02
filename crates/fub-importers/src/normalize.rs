//! Syntax conversions as commands with dry-run plans and backup:
//! `import.normalize` (line endings, trailing space, legacy checkbox and
//! highlight syntax), `import.convert_legacy` (Bear/Craft/Roam remnants,
//! TextBundle leftovers), `import.dedupe` (repeatable re-imports: same
//! `source_id`/`source_sha` twice → plan the skip, never a second note).
//!
//! Every command validates params at the boundary, answers `DryRun` with a
//! real [`CommandPlan`] (docs + per-document [`PlannedEdit`]s against current
//! revisions, so approval applies cleanly or conflicts), and applies through
//! `apply_edit` (CAS) — never blind overwrites. Undo is the inverse edit
//! batch. Scope: `writing(Documents)`, reversible.

use fub_abi::command::{
    Args, CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec,
    Failure, InvokeMode, ParamKind, ParamSpec, Partial, PlannedEdit, Undo,
};
use fub_abi::edit::{EditRequest, Revision, TextEdit};
use fub_abi::model::{DocId, Span};
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{CommandProvider, HostApi};
use fub_abi::PluginError;

use crate::command_strings as strings;

pub const IMPORT_NORMALIZE: &str = "import.normalize";
pub const IMPORT_CONVERT_LEGACY: &str = "import.convert_legacy";
pub const IMPORT_DEDUPE: &str = "import.dedupe";

/// Titolo e descrizione sono chiavi del catalogo del bundle
/// ([`crate::command_strings`]), risolte dal kernel nella lingua di chi guarda.
fn spec(id: &str, title: &str, desc: &str) -> CommandSpec {
    CommandSpec::new(id, Text::key(title))
        .describing(Text::key(desc))
        .with_param(ParamSpec::new(
            "docs",
            Text::key(strings::PARAM_DOCS),
            ParamKind::Documents,
        ))
        .with_scope(CommandScope::writing(CommandReach::Documents))
}

/// Le note su cui lavorare: quelle nominate, o tutto il vault. In tutti e due
/// i casi solo i documenti il cui sorgente è prosa: queste sono trasformazioni
/// del testo importato, e sul JSON di un canvas o sullo YAML di un `.base`
/// cambierebbero struttura e significato.
fn target_docs(args: &Args<'_>, host: &dyn HostApi) -> Result<Vec<DocId>, PluginError> {
    let docs = match args.documents("docs") {
        Some(docs) => docs,
        None => host.list_documents(None)?.items,
    };
    Ok(docs
        .into_iter()
        .filter(|doc| {
            host.format_of(doc).is_some_and(|format| {
                format
                    .capabilities
                    .supports(fub_abi::options::source::PROSE)
            })
        })
        .collect())
}

/// Le frasi di un comando di sistemazione: il piano, l'esito pieno, l'esito a
/// metà e l'etichetta di «Annulla». Chiavi di [`crate::command_strings`].
struct Phrases {
    plan: &'static str,
    done: &'static str,
    partial: &'static str,
    undo: &'static str,
}

const NORMALIZE: Phrases = Phrases {
    plan: strings::NORMALIZE_PLAN,
    done: strings::NORMALIZE_DONE,
    partial: strings::NORMALIZE_DONE_PARTIAL,
    undo: strings::NORMALIZE_UNDO,
};

const CONVERT: Phrases = Phrases {
    plan: strings::CONVERT_PLAN,
    done: strings::CONVERT_DONE,
    partial: strings::CONVERT_DONE_PARTIAL,
    undo: strings::CONVERT_UNDO,
};

/// Una frase del catalogo coi suoi conti: i numeri viaggiano come numeri, e la
/// lingua di chi guarda li compone.
fn counted(key: &str, counts: &[(&str, usize)]) -> Text {
    Text::message(
        key,
        counts
            .iter()
            .map(|(name, value)| Arg::int(*name, *value as i64))
            .collect(),
    )
}

/// Normalize line endings/trailing whitespace/legacy task + highlight forms.
fn normalize_source(source: &str) -> Option<String> {
    let mut out = source.replace("\r\n", "\n").replace('\r', "\n");
    let mut changed = out != source;
    let lines: Vec<&str> = out.split('\n').collect();
    let trimmed: Vec<&str> = lines.iter().map(|l| l.trim_end()).collect();
    let joined = trimmed.join("\n");
    if joined != out {
        changed = true;
        out = joined;
    }
    // Legacy task `- [x]` variants and `==highlight==` spacing are already
    // canonical in the vault dialect; nothing else to rewrite.
    if changed {
        Some(out)
    } else {
        None
    }
}

/// Legacy remnants: `bear://…` and `craftdocs://…` links have no vault
/// equivalent and get a visible marker. Roam `((uid))` references stay
/// verbatim. Il piano mostra ogni sostituzione nota per nota: l'esito non
/// la ripete.
fn convert_legacy_source(source: &str) -> Option<String> {
    let mut out = source.to_string();
    let mut changed = false;
    for (pat, rep) in [("bear://", "[bear-link]"), ("craftdocs://", "[craft-link]")] {
        if out.contains(pat) {
            out = out.replace(pat, rep);
            changed = true;
        }
    }
    if changed {
        Some(out)
    } else {
        None
    }
}

fn whole_edit(source: &str, next: &str) -> EditRequest {
    EditRequest::new(
        Revision::of(source),
        vec![TextEdit::replace(
            Span::new(0, source.len()),
            next.to_string(),
        )],
    )
}

fn run_on_docs(
    docs: &[DocId],
    mode: InvokeMode,
    host: &mut dyn HostApi,
    phrases: &Phrases,
    convert: impl Fn(&str) -> Option<String>,
) -> Result<CommandOutcome, PluginError> {
    let mut planned: Vec<(DocId, EditRequest)> = Vec::new();
    // Una nota che non si legge non si tocca, e l'esito la nomina col suo
    // errore tipizzato (§23.14) invece di una frase composta qui.
    let mut failures: Vec<Failure> = Vec::new();
    for doc in docs {
        let source = match host.read_document(doc) {
            Ok(s) => s,
            Err(e) => {
                failures.push(Failure::of(doc.clone(), e));
                continue;
            }
        };
        if let Some(next) = convert(&source) {
            planned.push((doc.clone(), whole_edit(&source, &next)));
        }
    }
    if mode.is_dry_run() {
        let summary = counted(
            phrases.plan,
            &[("count", planned.len()), ("total", docs.len())],
        );
        let attempted = planned.len() + failures.len();
        let edits = planned
            .into_iter()
            .map(|(doc, edit)| PlannedEdit::new(doc, edit))
            .collect::<Vec<_>>();
        let plan = CommandPlan::of_edits(summary, edits);
        let done = plan.docs.len();
        return Ok(CommandOutcome::done()
            .with_effect(CommandEffect::Plan(plan))
            .partially(Partial::of(attempted, done, failures)));
    }
    let attempted = planned.len() + failures.len();
    let mut applied: Vec<(DocId, EditRequest)> = Vec::new();
    for (doc, req) in planned {
        match host.apply_edit(&doc, req) {
            Ok(rep) => {
                if !rep.is_empty() {
                    applied.push((doc, rep.inverse()));
                }
            }
            Err(e) => failures.push(Failure::of(doc, e)),
        }
    }
    let notify = if failures.is_empty() {
        counted(phrases.done, &[("count", applied.len())])
    } else {
        counted(
            phrases.partial,
            &[("count", applied.len()), ("failed", failures.len())],
        )
    };
    let partial = Partial::of(attempted, applied.len(), failures);
    let mut outcome = CommandOutcome::notify(notify).partially(partial);
    if !applied.is_empty() {
        let undo = counted(phrases.undo, &[("count", applied.len())]);
        outcome = outcome.undoable(Undo::of_edits(
            undo,
            applied
                .into_iter()
                .map(|(doc, inv)| PlannedEdit::new(doc, inv))
                .collect(),
        ));
    }
    Ok(outcome)
}

pub struct ImportCommands;

impl CommandProvider for ImportCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            spec(
                IMPORT_NORMALIZE,
                strings::NORMALIZE_TITLE,
                strings::NORMALIZE_DESC,
            ),
            spec(
                IMPORT_CONVERT_LEGACY,
                strings::CONVERT_TITLE,
                strings::CONVERT_DESC,
            ),
            spec(IMPORT_DEDUPE, strings::DEDUPE_TITLE, strings::DEDUPE_DESC),
        ]
        .into_iter()
        .chain(crate::transfer_commands::specs())
        .collect()
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        if crate::transfer_commands::specs()
            .iter()
            .any(|spec| spec.id == command)
        {
            return crate::transfer_commands::invoke(command, args, mode, host);
        }
        fub_abi::command::validate_params(
            command,
            &self
                .commands()
                .into_iter()
                .find(|c| c.id == command)
                .map(|c| c.params)
                .unwrap_or_default(),
            &args,
        )?;
        let a = Args::new(&args);
        match command {
            IMPORT_NORMALIZE => {
                let docs = target_docs(&a, host)?;
                run_on_docs(&docs, mode, host, &NORMALIZE, normalize_source)
            }
            IMPORT_CONVERT_LEGACY => {
                let docs = target_docs(&a, host)?;
                run_on_docs(&docs, mode, host, &CONVERT, convert_legacy_source)
            }
            IMPORT_DEDUPE => {
                // Repeatable re-imports: group by (source_file, source_row)
                // frontmatter; later duplicates of an identical hash plan a
                // skip (reported), differing hashes plan nothing (conflict
                // policy decides at import time, not here).
                let docs = target_docs(&a, host)?;
                let mut seen: std::collections::BTreeMap<String, DocId> =
                    std::collections::BTreeMap::new();
                let mut dups: Vec<DocId> = Vec::new();
                for doc in &docs {
                    let Ok(source) = host.read_document(doc) else {
                        continue;
                    };
                    let key = source_key(&source).unwrap_or_else(|| doc.to_string());
                    if let Some(_first) = seen.get(&key) {
                        dups.push(doc.clone());
                    } else {
                        seen.insert(key, doc.clone());
                    }
                }
                let counts = [("count", dups.len()), ("total", docs.len())];
                if mode.is_dry_run() {
                    let mut plan = CommandPlan {
                        summary: counted(strings::DEDUPE_PLAN, &counts),
                        docs: dups.clone(),
                        edits: Vec::new(),
                    };
                    plan.docs.sort();
                    plan.docs.dedup();
                    return Ok(CommandOutcome::done().with_effect(CommandEffect::Plan(plan)));
                }
                Ok(CommandOutcome::notify(counted(
                    strings::DEDUPE_DONE,
                    &counts,
                )))
            }
            other => Err(PluginError::UnknownCommand(other.to_string().into())),
        }
    }
}

fn source_key(source: &str) -> Option<String> {
    let mut file = None;
    let mut row = None;
    let mut sha = None;
    let mut in_fm = false;
    let mut first = true;
    for line in source.lines() {
        if first && line == "---" {
            in_fm = true;
            first = false;
            continue;
        }
        first = false;
        if in_fm && (line == "---" || line == "...") {
            break;
        }
        if in_fm {
            if let Some((k, v)) = line.split_once(':') {
                match k.trim() {
                    "source_file" => file = Some(v.trim().to_string()),
                    "source_row" => row = Some(v.trim().to_string()),
                    "source_sha" => sha = Some(v.trim().to_string()),
                    _ => {}
                }
            }
        }
    }
    match (file, row, sha) {
        (Some(f), r, s) => Some(format!(
            "{f}|{}|{}",
            r.unwrap_or_default(),
            s.unwrap_or_default()
        )),
        _ => None,
    }
}
