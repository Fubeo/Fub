//! Preimage-backed commit/restart control around existing ImportProvider ports.
//! Staging remains authoritative until the caller explicitly commits. A journal
//! is durable before the first target mutation, so interrupted work can be
//! inspected and rolled back after reopening the vault.
//!
//! # Che cosa è dell'import
//!
//! Il journal è scritto **prima** dell'apply, e fra l'apply e il rollback un
//! altro scrittore può creare un bersaglio o modificarne uno (FUB-007). Il
//! rollback quindi agisce soltanto su ciò che può provare scritto dall'import:
//!
//! - la **ricevuta** che l'importer lascia dopo ogni scrittura ([`receipts`])
//!   dice con quale revisione l'ha lasciato, e il rollback torna indietro solo
//!   se la revisione attuale è quella;
//! - per un importer senza ricevute vale ciò che il suo rapporto dichiara
//!   scritto, con l'impronta riletta subito dopo l'apply;
//! - una nota scritta **fuori dal piano** (il nome previsto è stato preso nel
//!   frattempo, e l'importer ne ha scelto un altro) entra nel journal dalla sua
//!   ricevuta, o dal rapporto: il rollback toglie anche quella;
//! - ciò che non ha né l'una né l'altra, e non è com'era prima, è **ambiguo**: il
//!   rollback non lo indovina, si ferma con un conflitto e tiene backup e
//!   journal.
//!
//! Il confronto e la mutazione sono un'operazione sola dell'host (scrittura o
//! cestinamento condizionati alla revisione controllata): rileggere una
//! revisione dopo aver guardato il contenuto non proteggerebbe ciò che si è
//! guardato.
//!
//! # Il rollback è tutto o niente, e ha una via d'uscita
//!
//! Il rollback controlla **ogni** bersaglio prima di cambiarne uno: un
//! rollback a metà lascerebbe un import riportato indietro in parte, che non è
//! né quello che l'utente ha approvato né ciò che c'era prima. Quando un
//! bersaglio non si può provare (un journal di prima delle ricevute, un import
//! interrotto di un importer di terzi) il rollback si ferma e journal e
//! preimmagini restano. L'utente ha due strade: sistemare a mano il bersaglio
//! ambiguo e rilanciare il rollback, oppure decidere di tenere il vault com'è e
//! [`abandon`]are il journal, che toglie journal, ricevute e preimmagini senza
//! toccare nessun bersaglio.
//!
//! [`receipts`]: crate::receipts

use std::collections::HashSet;

use fub_abi::edit::Revision;
use fub_abi::locale::Locale;
use fub_abi::model::DocId;
use fub_abi::text::Arg;
use fub_abi::traits::{DataRead, HostApi};
use fub_abi::transfer::{
    ImportMode, ImportOutcome, ImportProvider, ImportReport, ImportSource, ImportedDocument,
    NoteLevel, SourceContent, TransferNote,
};
use fub_abi::PluginError;

use crate::command_strings as strings;
use crate::common::{bad_args, content_hash_hex, MAX_MANIFEST_BYTES, MAX_TOTAL_UNCOMPRESSED};
use crate::receipts::{self, Proof};
use crate::source_errors as errors;
use crate::template::{Importer, StagingManifest};

const JOURNAL_SCHEMA: u32 = 1;

/// Quanto è grande al più un registro del commit. Un'anteprima accettata sta in
/// [`MAX_MANIFEST_BYTES`] e ogni nota ci occupa almeno una quarantina di byte;
/// nel registro la stessa nota prende il suo nome, circa trecento byte di
/// impronte e la riga del rapporto. Sedici volte l'anteprima bastano quindi
/// sempre: un'importazione riuscita non si annulla per il proprio registro.
const MAX_JOURNAL_BYTES: usize = 16 * MAX_MANIFEST_BYTES;

#[derive(Debug, serde::Serialize, serde::Deserialize)]
struct Preimage {
    doc: DocId,
    existed: bool,
    before_sha: Option<String>,
    after_sha: Option<String>,
    /// The apply did not write this target (skipped, failed or absent from
    /// its report): whatever it holds belongs to someone else.
    #[serde(default)]
    untouched: bool,
    /// La revisione che l'import ha lasciato sul bersaglio, dalla ricevuta
    /// dell'importer. Senza, il bersaglio si prova con l'impronta del dopo.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    receipt: Option<String>,
}

#[derive(Debug, serde::Serialize, serde::Deserialize)]
struct Journal {
    schema: u32,
    source_sha: String,
    entries: Vec<Preimage>,
    committed: Option<ImportReport>,
}

/// Dove stanno i registri dei commit, uno per importazione.
pub(crate) const JOURNAL_PREFIX: &str = "imports/commit/";

pub(crate) fn journal_path(job: &str) -> String {
    format!("{JOURNAL_PREFIX}{job}.json")
}
fn receipt_path(job: &str) -> String {
    format!("imports/commit-receipts/{job}.json")
}

fn backup_path(job: &str, index: usize) -> String {
    format!("imports/preimages/{job}/{index}")
}

fn save(job: &str, journal: &Journal, host: &mut dyn HostApi) -> Result<(), PluginError> {
    let raw = serde_json::to_vec(journal)
        .map_err(|e| bad_args(format!("commit journal cannot be serialized: {e}")))?;
    if raw.len() > MAX_JOURNAL_BYTES {
        return Err(errors::bad(errors::JOURNAL_TOO_BIG, Vec::new()));
    }
    host.data_write(&journal_path(job), &raw)
}

fn load(job: &str, host: &dyn DataRead) -> Result<Option<Journal>, PluginError> {
    StagingManifest::validate_job(job)?;
    let Some(raw) = host.data_read(&journal_path(job))? else {
        if host.data_read(&receipt_path(job))?.is_some() {
            return Err(PluginError::Conflict(errors::said(
                errors::JOURNAL_DAMAGED,
                Vec::new(),
            )));
        }
        return Ok(None);
    };
    if raw.len() > MAX_JOURNAL_BYTES {
        return Err(errors::bad(errors::JOURNAL_DAMAGED, Vec::new()));
    }
    let mut journal: Journal = serde_json::from_slice(&raw)
        .map_err(|_| errors::bad(errors::JOURNAL_DAMAGED, Vec::new()))?;
    if journal.schema != JOURNAL_SCHEMA {
        return Err(errors::bad(errors::JOURNAL_DAMAGED, Vec::new()));
    }
    if let Some(receipt) = host.data_read(&receipt_path(job))? {
        // A torn receipt never destroys the immutable preimage journal.
        if receipt.len() <= MAX_JOURNAL_BYTES {
            if let Ok(saved) = serde_json::from_slice::<Journal>(&receipt) {
                if saved.schema != JOURNAL_SCHEMA || saved.source_sha != journal.source_sha {
                    return Err(PluginError::Conflict(errors::said(
                        errors::JOURNAL_DAMAGED,
                        Vec::new(),
                    )));
                }
                journal = saved;
            }
        }
    }
    Ok(Some(journal))
}

fn save_receipt(job: &str, journal: &Journal, host: &mut dyn HostApi) -> Result<(), PluginError> {
    let raw = serde_json::to_vec(journal)
        .map_err(|e| bad_args(format!("commit receipt cannot be serialized: {e}")))?;
    if raw.len() > MAX_JOURNAL_BYTES {
        return Err(errors::bad(errors::JOURNAL_TOO_BIG, Vec::new()));
    }
    host.data_write(&receipt_path(job), &raw)
}

/// Quante volte si riprova una lettura che cambia mentre la si fa.
const STABLE_TRIES: usize = 4;

/// Un documento com'è adesso: i byte e la revisione che li identifica, letti in
/// modo che coincidano. La revisione si prende prima e dopo i byte, e vale solo
/// se è la stessa: chi la usa come condizione di una scrittura sa che ciò che ha
/// guardato è ciò che la condizione protegge. `None` = il documento non c'è.
fn stable_read(
    host: &dyn HostApi,
    doc: &DocId,
) -> Result<Option<(Vec<u8>, Revision)>, PluginError> {
    for _ in 0..STABLE_TRIES {
        let revision = match host.document_revision(doc) {
            Ok(revision) => revision,
            Err(PluginError::NotFound(_)) => return Ok(None),
            Err(error) => return Err(error),
        };
        let bytes = match host.read_document_bytes(doc) {
            Ok(bytes) => bytes,
            Err(PluginError::NotFound(_)) => return Ok(None),
            Err(error) => return Err(error),
        };
        match host.document_revision(doc) {
            Ok(again) if again == revision => return Ok(Some((bytes, revision))),
            Ok(_) => {}
            Err(PluginError::NotFound(_)) => return Ok(None),
            Err(error) => return Err(error),
        }
    }
    Err(PluginError::Conflict(errors::said(
        errors::DOC_UNSTABLE,
        vec![Arg::text("doc", doc.as_str())],
    )))
}

pub fn status(job: &str, host: &dyn DataRead) -> Result<&'static str, PluginError> {
    Ok(match load(job, host)? {
        Some(Journal {
            committed: Some(_), ..
        }) => "committed",
        Some(_) => "recovery_required",
        None => "staged",
    })
}

/// Recheck the full plan on staged bytes, save preimages, then apply. Repeating
/// an already committed job returns the recorded report without another write.
/// An interrupted journal must be rolled back explicitly before retrying.
pub fn commit(
    job: &str,
    provider: &mut dyn ImportProvider,
    host: &mut dyn HostApi,
) -> Result<ImportReport, PluginError> {
    commit_with(job, Importer::Provider(provider), host)
}

/// Like [`commit`], with the importer the host has registered for the staged
/// source ([`HostServices::run_import`]).
///
/// [`HostServices::run_import`]: fub_abi::traits::HostServices::run_import
pub fn commit_registered(job: &str, host: &mut dyn HostApi) -> Result<ImportReport, PluginError> {
    commit_with(job, Importer::Registered, host)
}

fn commit_with(
    job: &str,
    mut importer: Importer<'_>,
    host: &mut dyn HostApi,
) -> Result<ImportReport, PluginError> {
    let manifest = StagingManifest::load(job, host)?;
    if manifest.schema != 2 {
        return Err(errors::bad(errors::PREVIEW_DAMAGED, Vec::new()));
    }
    let request = manifest
        .request
        .as_ref()
        .ok_or_else(|| errors::bad(errors::PREVIEW_DAMAGED, Vec::new()))?;
    if let Some(journal) = load(job, host)? {
        if journal.source_sha != manifest.source_sha {
            return Err(PluginError::Conflict(errors::said(
                errors::JOURNAL_DAMAGED,
                Vec::new(),
            )));
        }
        return journal.committed.ok_or_else(|| {
            PluginError::Conflict(strings::named(strings::ERR_INTERRUPTED, manifest.label()))
        });
    }
    let bytes = manifest.verify(host)?;
    let source = ImportSource {
        name: manifest.source_name.clone(),
        media_type: manifest.media_type.clone(),
        content: SourceContent::Bytes(bytes),
    };
    importer
        .check(&source)
        .map_err(|_| errors::bad_file(errors::NO_IMPORTER, &manifest.source_name))?;
    let mut dry = request.clone();
    dry.mode = ImportMode::Preview;
    let current_plan = importer.import(&source, &dry, host)?;
    if current_plan.documents != manifest.preview.documents
        || current_plan.log != manifest.preview.log
    {
        return Err(PluginError::Conflict(strings::named(
            strings::ERR_PREVIEW_STALE,
            manifest.label(),
        )));
    }
    let mut seen = HashSet::new();
    let mut journal = Journal {
        schema: JOURNAL_SCHEMA,
        source_sha: manifest.source_sha.clone(),
        entries: Vec::new(),
        committed: None,
    };
    let mut total = 0u64;
    // La revisione che il preflight ha visto su ogni bersaglio da sostituire:
    // l'importer la usa come condizione della propria scrittura.
    let mut expect = Vec::new();
    for document in &manifest.preview.documents {
        let existed = match document.outcome {
            ImportOutcome::Replaced => true,
            ImportOutcome::Created => false,
            _ => continue,
        };
        if !seen.insert(document.doc.clone()) {
            return Err(errors::bad_doc(errors::DOC_TWICE, document.doc.as_str()));
        }
        let (before, before_revision) = match stable_read(host, &document.doc)? {
            Some((bytes, revision)) => (Some(bytes), Some(revision)),
            None => (None, None),
        };
        if before.is_some() != existed {
            return Err(PluginError::Conflict(strings::about_doc(
                strings::ERR_DOC_CHANGED,
                &document.doc,
            )));
        }
        if let Some(revision) = before_revision {
            expect.push((document.doc.clone(), revision));
        }
        total = total.saturating_add(before.as_ref().map_or(0, |b| b.len() as u64));
        if total > MAX_TOTAL_UNCOMPRESSED {
            return Err(errors::bad(
                errors::BACKUP_TOO_BIG,
                vec![errors::limit_mib(MAX_TOTAL_UNCOMPRESSED)],
            ));
        }
        let before_sha = before.as_ref().map(|b| content_hash_hex(b));
        let index = journal.entries.len();
        if let Some(bytes) = before {
            host.data_write(&backup_path(job, index), &bytes)?;
        }
        journal.entries.push(Preimage {
            doc: document.doc.clone(),
            existed,
            before_sha,
            after_sha: None,
            untouched: false,
            receipt: None,
        });
    }
    // Ciò che un ritorno indietro interrotto può aver lasciato non è di questo
    // import: si toglie prima che ci sia un journal a cui attribuirlo.
    receipts::clear(host, job)?;
    save(job, &journal, host)?;
    let mut apply = request.clone();
    apply.mode = ImportMode::Apply;
    receipts::arm(&mut apply, job, expect);
    let result = importer.import(&source, &apply, host);
    // Le ricevute che l'importer ha lasciato entrano nel journal: da qui in poi
    // sono la prova di ciò che è dell'import. Una che non si legge vale come
    // assente, cioè ambigua.
    for entry in &mut journal.entries {
        entry.receipt = match receipts::read(host, job, &entry.doc) {
            Ok(Some(Proof::Written(revision))) => Some(revision.0),
            _ => None,
        };
    }
    let planned = journal.entries.len();
    let off_plan = add_off_plan(job, &mut journal, result.as_ref().ok(), host);
    let mut persist_error = off_plan.err();
    if let Ok(report) = &result {
        let refused = report
            .documents
            .iter()
            .any(|d| matches!(d.outcome, ImportOutcome::Failed(_)));
        let absent = left_out(&manifest.preview.documents, report).filter(|_| !refused);
        if let (None, Some(absent)) = (&persist_error, absent) {
            // Il journal committato è ciò che protegge dal rollback le
            // modifiche successive dell'utente: senza l'impronta del dopo, il
            // rollback non distinguerebbe l'import da ciò che l'utente ha
            // scritto poi. Un bersaglio che non si rilegge — assente dopo un
            // Created/Replaced, o un disco che non risponde — non si committa.
            for entry in &mut journal.entries {
                // Ciò che l'import ha detto di non aver portato non è suo, a
                // meno di una ricevuta che dica il contrario.
                if absent.contains(&entry.doc) && entry.receipt.is_none() {
                    entry.untouched = true;
                    continue;
                }
                match host.read_document_bytes(&entry.doc) {
                    Ok(bytes) => entry.after_sha = Some(content_hash_hex(&bytes)),
                    Err(error) => {
                        persist_error = Some(error);
                        break;
                    }
                }
            }
            if persist_error.is_none() {
                // I documenti sono quelli dell'anteprima, e lo stesso vale per
                // le note che si registrano: il registro resta nel suo limite
                // anche se l'apply ha avuto molto da dire.
                journal.committed = Some(ImportReport {
                    log: if report.log.len() > manifest.preview.log.len() {
                        let mut log = manifest.preview.log.clone();
                        log.extend(why_left_out(&manifest.preview.documents, &absent, report));
                        log
                    } else {
                        report.log.clone()
                    },
                    ..report.clone()
                });
                if let Err(e) = save_receipt(job, &journal, host) {
                    persist_error = Some(e);
                } else {
                    // Le ricevute sono ora nel journal committato: quelle
                    // sciolte non servono più, e se non si tolgono restano
                    // solo file orfani.
                    let _ = receipts::clear(host, job);
                    return Ok(report.clone());
                }
            }
        }
    }
    // Il rollback tocca soltanto ciò che l'apply ha scritto. Una ricevuta lo
    // prova; senza, vale ciò che il rapporto dichiara scritto, e un bersaglio
    // che nessuno dei due rivendica (per esempio uno che un altro scrittore ha
    // creato dopo l'anteprima) non è dell'import e non si tocca. Quelli
    // rivendicati dal solo rapporto si fissano all'impronta di adesso, perché
    // le modifiche successive restino protette. Con un apply finito in errore
    // non c'è rapporto: restano le ricevute, e il rollback ferma ciò che non sa
    // provare.
    journal.committed = None;
    if let Ok(report) = &result {
        for (at, entry) in journal.entries.iter_mut().enumerate() {
            let created = said(report, &entry.doc, &ImportOutcome::Created);
            let replaced = said(report, &entry.doc, &ImportOutcome::Replaced);
            entry.untouched = !created && !replaced && entry.receipt.is_none();
            // Una sostituita fuori dal piano non ha una copia di prima: senza
            // impronta il rollback si ferma e la nomina, invece di cancellarla.
            let provable = created || (replaced && at < planned);
            entry.after_sha = if provable && entry.receipt.is_none() {
                host.read_document_bytes(&entry.doc)
                    .ok()
                    .map(|bytes| content_hash_hex(&bytes))
            } else {
                None
            };
        }
    }
    if let Err(error) = save(job, &journal, host) {
        return Err(needs_recovery(
            &manifest.label(),
            &error,
            &host.user_locale(),
        ));
    }
    match rollback(job, host) {
        Ok(()) => {
            if let Some(e) = persist_error {
                Err(e)
            } else {
                match result {
                    Ok(_) => Err(PluginError::Conflict(strings::named(
                        strings::ERR_DIVERGED,
                        manifest.label(),
                    ))),
                    Err(error) => Err(error),
                }
            }
        }
        Err(rollback_error) => Err(needs_recovery(
            &manifest.label(),
            &rollback_error,
            &host.user_locale(),
        )),
    }
}

/// Ciò che il piano prometteva e l'apply non ha portato: un allegato che non si
/// è scaricato non deve costare le note che c'erano. Vale solo se il resto è
/// quello del piano, nello stesso ordine, e se di ogni assente il rapporto dice
/// perché con un avviso sulla stessa voce; altrimenti `None`, cioè l'apply non
/// ha fatto ciò che l'anteprima diceva.
fn left_out(plan: &[ImportedDocument], report: &ImportReport) -> Option<HashSet<DocId>> {
    let mut done = report.documents.iter().peekable();
    let mut absent = HashSet::new();
    for planned in plan {
        if done.next_if_eq(&planned).is_some() {
            continue;
        }
        if !report.log.iter().any(|note| explains(note, planned)) {
            return None;
        }
        absent.insert(planned.doc.clone());
    }
    done.next().is_none().then_some(absent)
}

/// `note` è l'avviso che dice perché `planned` non è entrato?
fn explains(note: &TransferNote, planned: &ImportedDocument) -> bool {
    note.level == NoteLevel::Warning && note.entry.is_some() && note.entry == planned.entry
}

/// Gli avvisi sugli assenti: restano nel registro anche quando il resto delle
/// note è quello dell'anteprima.
fn why_left_out(
    plan: &[ImportedDocument],
    absent: &HashSet<DocId>,
    report: &ImportReport,
) -> Vec<TransferNote> {
    plan.iter()
        .filter(|planned| absent.contains(&planned.doc))
        .filter_map(|planned| report.log.iter().find(|note| explains(note, planned)))
        .cloned()
        .collect()
}

/// Il rapporto dà a `doc` l'esito `outcome`?
fn said(report: &ImportReport, doc: &DocId, outcome: &ImportOutcome) -> bool {
    report
        .documents
        .iter()
        .any(|d| d.doc == *doc && d.outcome == *outcome)
}

/// Aggiunge al journal i documenti che l'importer ha scritto fuori dal piano:
/// quelli di cui ha detto qualcosa (una ricevuta o un'intenzione), e quelli che
/// il rapporto dichiara creati. Senza, il rollback finirebbe bene lasciandoli nel
/// vault.
///
/// Fuori dal piano un importer crea soltanto: [`receipts::may_replace`] gli nega
/// di sostituire ciò che il preflight non ha visto. Uno di terzi che dichiara di
/// averlo fatto non ha una copia di prima da rimettere: la voce resta senza
/// prova, e il rollback si ferma nominandola.
fn add_off_plan(
    job: &str,
    journal: &mut Journal,
    report: Option<&ImportReport>,
    host: &dyn HostApi,
) -> Result<(), PluginError> {
    let receipts = receipts::list(host, job)?
        .into_iter()
        .map(|(doc, proof)| match proof {
            Proof::Written(revision) => (doc, Some(revision.0)),
            Proof::Intended(_) => (doc, None),
        });
    let reported = report
        .into_iter()
        .flat_map(|report| report.changed())
        .map(|doc| (doc.clone(), None));
    let mut known: HashSet<DocId> = journal.entries.iter().map(|e| e.doc.clone()).collect();
    for (doc, receipt) in receipts.chain(reported) {
        if known.insert(doc.clone()) {
            journal.entries.push(Preimage {
                doc,
                existed: false,
                before_sha: None,
                after_sha: None,
                untouched: false,
                receipt,
            });
        }
    }
    Ok(())
}

/// Un commit fermato a metà che non è riuscito a tornare indietro da solo.
///
/// La frase la sceglie chi conosce la lingua di chi guarda, cioè l'host col
/// catalogo del plugin: qui esce una chiave con i suoi argomenti, non testo
/// già composto. Un argomento però è sempre testo finito, e un messaggio non
/// si annida in un altro; per questo un motivo che è una frase del nostro
/// catalogo (al rollback: una nota sparita, cambiata dopo l'importazione o che
/// niente prova scritta dall'importazione) ha una frase intera sua, con la nota
/// come argomento.
///
/// Un motivo tecnico (un guasto dell'host, un registro che non si scrive)
/// resta tra parentesi così com'è, perché chi aiuta a recuperare ne ha
/// bisogno. Un messaggio che quelle frasi non coprono si compone nella lingua
/// di chi guarda ([`HostApi::user_locale`]): l'ultima strada prima della
/// chiave nuda.
fn needs_recovery(label: &str, reason: &PluginError, locale: &Locale) -> PluginError {
    use fub_abi::text::{Strings, Text};
    let message = reason.message();
    if let Some(found) = message.as_message() {
        let whole = match found.key.as_str() {
            strings::ERR_VANISHED => Some(strings::ERR_NEEDS_RECOVERY_VANISHED),
            strings::ERR_CHANGED_AFTER => Some(strings::ERR_NEEDS_RECOVERY_CHANGED_AFTER),
            strings::ERR_UNPROVEN => Some(strings::ERR_NEEDS_RECOVERY_UNPROVEN),
            _ => None,
        };
        if let (Some(key), Some(doc)) = (whole, found.arg("doc")) {
            return PluginError::Conflict(Text::message(
                key,
                vec![Arg::text("name", label), Arg::new("doc", doc.clone())],
            ));
        }
    }
    let reason = match message {
        Text::Literal(text) => text.clone(),
        message => {
            let catalogs = strings::catalog();
            Strings::new(&catalogs, crate::notes::DEFAULT_LOCALE, locale).render(message)
        }
    };
    PluginError::Conflict(Text::message(
        strings::ERR_NEEDS_RECOVERY,
        vec![Arg::text("name", label), Arg::text("reason", reason)],
    ))
}

/// Che cosa fare di un bersaglio al rollback.
enum Undo {
    /// Non è dell'import, o è già com'era: non si tocca.
    Leave,
    /// È dell'import e ha ancora la revisione controllata: si riporta indietro
    /// con una scrittura (o un cestinamento) condizionata a quella revisione.
    Revert(Revision),
}

/// Decide, **senza cambiare niente**, che cosa il rollback fa di `entry`.
fn decide(
    entry: &Preimage,
    proof: Option<Proof>,
    current: Option<(Vec<u8>, Revision)>,
) -> Result<Undo, PluginError> {
    let Some((bytes, revision)) = current else {
        return if entry.existed {
            Err(PluginError::Conflict(strings::about_doc(
                strings::ERR_VANISHED,
                &entry.doc,
            )))
        } else {
            // Creato e poi tolto da chi l'ha voluto: non c'è niente da riportare.
            Ok(Undo::Leave)
        };
    };
    let sha = content_hash_hex(&bytes);
    if entry.before_sha.as_deref() == Some(sha.as_str()) {
        return Ok(Undo::Leave);
    }
    let ours = match (proof, entry.after_sha.as_deref()) {
        (Some(Proof::Written(receipt)), _) => receipt == revision,
        (_, Some(after)) => after == sha,
        (Some(Proof::Intended(intended)), None) if intended == sha => true,
        _ => {
            return Err(PluginError::Conflict(strings::about_doc(
                strings::ERR_UNPROVEN,
                &entry.doc,
            )))
        }
    };
    if ours {
        Ok(Undo::Revert(revision))
    } else {
        Err(PluginError::Conflict(strings::about_doc(
            strings::ERR_CHANGED_AFTER,
            &entry.doc,
        )))
    }
}

/// Restore every target the import can prove it wrote, most recent first.
/// A target is the import's when its receipt names the revision it holds now,
/// or, without a receipt, when the report claimed it and its digest is the one
/// read right after the apply: later user edits are a conflict, never erased.
/// A write cut short before its receipt is proven by the intention left before
/// it, when the target holds exactly those bytes.
/// A target that is neither as it was nor provably the import's (a crash during
/// provider.import, a writer that raced the apply) stops the rollback with a
/// conflict before anything changes: backups and journal stay.
pub fn rollback(job: &str, host: &mut dyn HostApi) -> Result<(), PluginError> {
    let Some(mut journal) = load(job, host)? else {
        return Ok(());
    };
    // Un import committato si prova col solo journal. Dopo una chiusura
    // improvvisa invece il journal è ancora quello del preflight.
    let interrupted = journal.committed.is_none();
    if interrupted {
        add_off_plan(job, &mut journal, None, host)?;
    }
    // Check every target and backup before changing any of them. A later
    // user edit in one document must not make us partly roll back the others.
    let mut undo = Vec::with_capacity(journal.entries.len());
    for (index, entry) in journal.entries.iter().enumerate() {
        let proof = match &entry.receipt {
            Some(revision) => Some(Proof::Written(Revision::new(revision.clone()))),
            None if interrupted => receipts::read(host, job, &entry.doc)?,
            None => None,
        };
        if entry.untouched && proof.is_none() {
            undo.push(Undo::Leave);
            continue;
        }
        let step = decide(entry, proof, stable_read(host, &entry.doc)?)?;
        if matches!(step, Undo::Revert(_)) && entry.existed {
            let original = host
                .data_read(&backup_path(job, index))?
                .ok_or_else(|| errors::bad_doc(errors::BACKUP_LOST, entry.doc.as_str()))?;
            if entry.before_sha.as_deref() != Some(content_hash_hex(&original).as_str()) {
                return Err(PluginError::Conflict(errors::said(
                    errors::BACKUP_LOST,
                    vec![Arg::text("doc", entry.doc.as_str())],
                )));
            }
        }
        undo.push(step);
    }
    for (index, (entry, step)) in journal.entries.iter().zip(&undo).enumerate().rev() {
        let Undo::Revert(revision) = step else {
            continue;
        };
        if entry.existed {
            let original = host
                .data_read(&backup_path(job, index))?
                .ok_or_else(|| errors::bad_doc(errors::BACKUP_LOST, entry.doc.as_str()))?;
            host.write_document_bytes(&entry.doc, &original, Some(revision.clone()))?;
        } else {
            host.trash_document_if(&entry.doc, revision)?;
        }
    }
    // Removing the receipt then journal leaves only orphaned backup bytes if
    // interrupted during cleanup, never a dangling journal.
    host.data_remove(&receipt_path(job))?;
    host.data_remove(&journal_path(job))?;
    for (index, entry) in journal.entries.iter().enumerate() {
        if entry.existed {
            host.data_remove(&backup_path(job, index))?;
        }
    }
    receipts::clear(host, job)
}

/// **Rinuncia al rollback di un import interrotto** (FUB-007): toglie il
/// journal, la sua ricevuta, le preimmagini e le ricevute dei bersagli, e non
/// tocca nessun bersaglio. Il job torna `staged`: un commit nuovo ricalcola il
/// piano sul vault di adesso.
///
/// È la via d'uscita di un rollback che non può provare niente — un journal di
/// prima delle ricevute, un import interrotto senza rapporto — e che per questo
/// si ferma con un conflitto per sempre. Chi la sceglie dice di tenere il vault
/// com'è, comprese le note che l'import ha scritto: non c'è modo di annullarle
/// dopo.
///
/// Un import **committato** non si abbandona: il suo journal è ciò che permette
/// il rollback, e il rollback c'è. Un journal che non si legge (schema
/// sconosciuto, JSON rotto) invece sì: il rollback non lo userebbe comunque, e
/// senza questa via resterebbe lì per sempre. Si cancella per elenco e non per
/// voci, perché l'elenco delle voci è proprio ciò che non si legge.
///
/// Non c'è niente da abbandonare se il job non ha un journal: torna `Ok`.
pub fn abandon(job: &str, host: &mut dyn HostApi) -> Result<(), PluginError> {
    StagingManifest::validate_job(job)?;
    // Un journal che non si legge non ha un rollback da proteggere: si rifiuta
    // soltanto quello committato.
    if let Ok(Some(Journal {
        committed: Some(_), ..
    })) = load(job, host)
    {
        return Err(PluginError::Conflict(strings::named(
            strings::ERR_ABANDON_COMMITTED,
            crate::template::source_label(job, host),
        )));
    }
    // Come il rollback: prima la ricevuta e il journal, poi i byte. Se si
    // interrompe resta al più qualche byte orfano, mai un journal appeso.
    host.data_remove(&receipt_path(job))?;
    host.data_remove(&journal_path(job))?;
    // L'elenco è della cartella; un altro job che ne condivide il prefisso
    // (`a` e `ab`) non è di questo.
    let dir = format!("imports/preimages/{job}");
    let under = format!("{dir}/");
    for path in host.data_list(&dir)? {
        if path.starts_with(&under) {
            host.data_remove(&path)?;
        }
    }
    receipts::clear(host, job)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::text::{Strings, Text};

    fn locale(language: &str) -> Locale {
        Locale {
            language: language.into(),
            ..Locale::default()
        }
    }

    /// Ciò che legge chi guarda in `language`: l'host compone l'errore col
    /// catalogo del plugin e la lingua dell'interfaccia.
    fn shown(error: &PluginError, language: &str) -> String {
        let catalogs = strings::catalog();
        let locale = locale(language);
        Strings::new(&catalogs, crate::notes::DEFAULT_LOCALE, &locale).render(error.message())
    }

    /// Il motivo per cui il ritorno indietro si è fermato arriva nella lingua
    /// di chi guarda, anche se il plugin non la conosce: prima era composto in
    /// italiano dal plugin, e l'interfaccia inglese mostrava
    /// «… did not undo itself («Diario.md» è cambiata dopo l'importazione: …)».
    #[test]
    fn il_motivo_del_ritorno_indietro_fallito_segue_la_lingua_di_chi_guarda() {
        let reasons = [
            (strings::ERR_VANISHED, "non c'è più", "is gone"),
            (
                strings::ERR_CHANGED_AFTER,
                "è stata modificata nel frattempo",
                "was edited in the meantime",
            ),
            (
                strings::ERR_UNPROVEN,
                "non risulta che «Diario.md» l'abbia scritta",
                "nothing shows the import wrote «Diario.md»",
            ),
        ];
        for (key, italian, english) in reasons {
            let reason = PluginError::Conflict(strings::about_doc(key, "Diario.md"));
            // Il plugin non sa la lingua di chi guarderà: qualunque sia quella
            // che l'host gli dice, l'errore resta una chiave.
            for plugin_locale in ["it", "en", ""] {
                let error = needs_recovery("Diario.enex", &reason, &locale(plugin_locale));
                assert!(
                    error.message().as_message().is_some(),
                    "{key}: l'errore esce già composto"
                );
                let it = shown(&error, "it");
                let en = shown(&error, "en");
                assert!(it.contains("«Diario.enex»") && it.contains(italian), "{it}");
                assert!(it.contains("«Diario.md»"), "{it}");
                assert!(en.contains("«Diario.enex»") && en.contains(english), "{en}");
                assert!(en.contains("«Diario.md»"), "{en}");
                for word in ["nota", "importazione", "modificata", "più", "risulta"] {
                    assert!(!en.contains(word), "italiano in inglese: {en}");
                }
            }
        }
    }

    /// Un motivo tecnico resta tra parentesi com'è; un messaggio che le frasi
    /// intere non coprono si compone nella lingua che l'host dice.
    #[test]
    fn un_motivo_tecnico_resta_tra_parentesi_e_gli_altri_seguono_la_lingua() {
        let technical = PluginError::Conflict(Text::Literal("disk full".into()));
        let error = needs_recovery("Diario.enex", &technical, &locale("en"));
        assert!(shown(&error, "en").contains("(disk full)"));
        assert!(shown(&error, "it").contains("(disk full)"));

        let other = PluginError::Conflict(strings::named(strings::ERR_DIVERGED, "Diario.enex"));
        let error = needs_recovery("Diario.enex", &other, &locale("en"));
        let en = shown(&error, "en");
        assert!(
            en.contains("(The import of «Diario.enex» wrote something"),
            "{en}"
        );
        let error = needs_recovery("Diario.enex", &other, &locale("it"));
        assert!(shown(&error, "it").contains("(L'importazione di «Diario.enex» ha scritto"));
    }
}
