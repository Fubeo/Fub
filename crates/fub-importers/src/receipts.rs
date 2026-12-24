//! **Le ricevute di un import** (FUB-007).
//!
//! # Il problema
//!
//! Il commit di un import tiene un journal con la preimmagine di ogni bersaglio
//! del piano, e lo scrive **prima** dell'apply. L'apply lo fa l'importer, e può
//! durare: le scritture degli altri non si fermano (il job non prende il turno
//! di scrittura del vault per tutta la durata), quindi fra il journal e la fine
//! dell'apply un altro scrittore può creare un bersaglio che il piano dava per
//! nuovo, o modificare uno che l'import ha già sostituito. Se l'apply poi
//! fallisce, il rollback deve sapere **che cosa ha scritto l'import**: il
//! journal non lo dice, perché è scritto prima. Senza una prova, cestinerebbe la
//! nota di un altro o riporterebbe indietro la sua modifica.
//!
//! # La ricevuta
//!
//! Chi scrive un bersaglio è l'importer, e solo lui sa che l'ha scritto e con
//! quale **revisione** l'ha lasciato. Ci pensa lui, nello spazio dati del plugin e
//! in due tempi: **prima** di scrivere dice che cosa sta per scrivere
//! (`{doc, intends}`, l'impronta dei byte), subito dopo mette al suo posto la
//! ricevuta `{doc, revision}`, e solo allora passa al bersaglio dopo. Il rollback
//! agisce soltanto dove la revisione attuale è quella della ricevuta: se è
//! cambiata, la modifica non è dell'import e non si tocca.
//!
//! Il committer dice all'importer *dove* lasciare le ricevute con un'opzione
//! riservata della richiesta, [`OPTION`], che porta il nome del job e, per ogni
//! bersaglio che l'apply sostituisce, la revisione vista dal preflight. Quella
//! seconda metà serve alla scrittura: la sostituzione è condizionata alla
//! revisione del preflight (`DescendsFrom`), così una modifica arrivata dopo non
//! viene coperta. Confronto e scrittura sono un'operazione sola dell'host.
//!
//! Un importer che non conosce l'opzione (un componente di terzi) scrive senza
//! ricevute: per i suoi bersagli il rollback torna alla prova di prima — ciò che
//! il rapporto dell'import dichiara scritto, con l'impronta riletta a
//! posteriori — e dove non c'è nemmeno quella, si ferma con un conflitto.
//!
//! # Dove stanno
//!
//! ```text
//! imports/receipts/<job>/<impronta del documento>.json
//! ```
//!
//! Una per bersaglio. Un crash fra la scrittura e la ricevuta lascia
//! l'intenzione: se il bersaglio ha proprio quei byte è dell'import, se non c'è
//! non è mai stato scritto, e con altri byte è ambiguo: il rollback non lo tocca
//! e lo nomina. Una versione di Fub che non conosce le intenzioni le legge come
//! ricevute mancanti. Il commit toglie quelle rimaste da prima, le raccoglie nel
//! proprio journal quando chiude, e le toglie: un import committato si prova col
//! solo journal.

use fub_abi::edit::{Revision, WriteBase};
use fub_abi::model::DocId;
use fub_abi::traits::HostApi;
use fub_abi::transfer::ImportRequest;
use fub_abi::PluginError;
use serde_json::{Map, Value};

use crate::command_strings as strings;
use crate::common::content_hash_hex;

/// La chiave riservata di [`ImportRequest::options`] con cui il committer arma
/// le ricevute: `{"job": "...", "expect": {"<documento>": "<revisione>"}}`.
pub const OPTION: &str = "fub.receipts";

#[derive(serde::Serialize, serde::Deserialize)]
struct Receipt {
    doc: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    revision: Option<String>,
    /// L'impronta dei byte che l'import sta per scrivere.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    intends: Option<String>,
}

/// Che cosa l'import ha lasciato detto di un documento.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Proof {
    /// L'ha scritto, e l'ha lasciato con questa revisione.
    Written(Revision),
    /// Stava per scriverci byte con questa impronta.
    Intended(String),
}

impl Receipt {
    fn proof(self) -> Option<Proof> {
        match (self.revision, self.intends) {
            (Some(revision), _) => Some(Proof::Written(Revision::new(revision))),
            (None, Some(sha)) => Some(Proof::Intended(sha)),
            (None, None) => None,
        }
    }
}

fn save(host: &mut dyn HostApi, job: &str, receipt: &Receipt) -> Result<(), PluginError> {
    let raw = serde_json::to_vec(receipt)
        .map_err(|e| PluginError::Internal(format!("receipt cannot be serialized: {e}").into()))?;
    host.data_write(&path(job, &DocId::new(receipt.doc.as_str())), &raw)
}

fn path(job: &str, doc: &DocId) -> String {
    format!(
        "imports/receipts/{job}/{}.json",
        content_hash_hex(doc.as_str().as_bytes())
    )
}

/// Arma la richiesta di un apply: le ricevute vanno sotto `job`, e ogni
/// bersaglio di `expect` si sostituisce solo se ha ancora quella revisione.
/// Rende `false` se le opzioni della richiesta non sono un oggetto: l'apply
/// procede come prima, senza ricevute.
pub(crate) fn arm(
    request: &mut ImportRequest,
    job: &str,
    expect: impl IntoIterator<Item = (DocId, Revision)>,
) -> bool {
    let expect: Map<String, Value> = expect
        .into_iter()
        .map(|(doc, revision)| (doc.as_str().to_owned(), Value::String(revision.0)))
        .collect();
    let armed = serde_json::json!({ "job": job, "expect": expect });
    match &mut request.options {
        Value::Object(options) => {
            options.insert(OPTION.to_owned(), armed);
        }
        Value::Null => {
            request.options = Value::Object(Map::from_iter([(OPTION.to_owned(), armed)]));
        }
        _ => return false,
    }
    true
}

fn job(request: &ImportRequest) -> Option<&str> {
    request.options.get(OPTION)?.get("job")?.as_str()
}

/// Questa richiesta chiede le ricevute?
pub fn armed(request: &ImportRequest) -> bool {
    job(request).is_some()
}

/// La base con cui sostituire `doc`: la revisione che il preflight ha visto, se
/// il committer l'ha detta; altrimenti la scrittura cieca di sempre.
pub fn base_for(request: &ImportRequest, doc: &DocId) -> WriteBase {
    request
        .options
        .get(OPTION)
        .and_then(|armed| armed.get("expect"))
        .and_then(|expect| expect.get(doc.as_str()))
        .and_then(Value::as_str)
        .map_or(WriteBase::Dictated, |revision| {
            WriteBase::DescendsFrom(Revision::new(revision))
        })
}

/// Si può sostituire `doc`? Un commit ha una copia di prima soltanto di ciò che
/// il preflight ha visto: una nota apparsa dopo non ce l'ha, e coprirla
/// perderebbe il testo di chi l'ha scritta. Fuori da un commit sì, sempre.
pub(crate) fn may_replace(request: &ImportRequest, doc: &DocId) -> Result<(), PluginError> {
    if armed(request) && expected(request, doc).is_none() {
        return Err(PluginError::Conflict(strings::about_doc(
            strings::ERR_DOC_CHANGED,
            doc,
        )));
    }
    Ok(())
}

/// La revisione che il preflight ha visto su `doc`, se l'ha detta.
pub fn expected(request: &ImportRequest, doc: &DocId) -> Option<Revision> {
    match base_for(request, doc) {
        WriteBase::DescendsFrom(revision) => Some(revision),
        WriteBase::Dictated => None,
    }
}

/// Dice che l'import sta per scrivere `bytes` su `doc`. Da chiamare **prima**
/// della scrittura: se l'intenzione non si salva, la nota non si scrive, e ogni
/// nota che l'import può aver lasciato ha un nome. Non fa niente se la richiesta
/// non chiede ricevute.
pub fn intend(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
    bytes: &[u8],
) -> Result<(), PluginError> {
    let Some(job) = job(request) else {
        return Ok(());
    };
    save(
        host,
        job,
        &Receipt {
            doc: doc.as_str().to_owned(),
            revision: None,
            intends: Some(content_hash_hex(bytes)),
        },
    )
}

/// Ritira l'intenzione di una scrittura che non è riuscita: ciò che adesso sta
/// su `doc` non è dell'import, anche se avesse gli stessi byte.
pub fn withdraw(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
) -> Result<(), PluginError> {
    match job(request) {
        Some(job) => host.data_remove(&path(job, doc)),
        None => Ok(()),
    }
}

/// Lascia la ricevuta di `doc`, scritto adesso con `revision`, al posto
/// dell'intenzione. Non fa niente se la richiesta non chiede ricevute. Un errore
/// qui ferma l'import: resta l'intenzione, che prova meno di una ricevuta.
pub fn record(
    host: &mut dyn HostApi,
    request: &ImportRequest,
    doc: &DocId,
    revision: &Revision,
) -> Result<(), PluginError> {
    let Some(job) = job(request) else {
        return Ok(());
    };
    save(
        host,
        job,
        &Receipt {
            doc: doc.as_str().to_owned(),
            revision: Some(revision.0.clone()),
            intends: None,
        },
    )
}

/// Che cosa l'import ha lasciato detto di `doc`. Una ricevuta che non si legge o
/// che nomina un altro documento vale come assente: è ciò che il rollback tratta
/// da ambiguo, e non indovina.
pub(crate) fn read(
    host: &dyn HostApi,
    job: &str,
    doc: &DocId,
) -> Result<Option<Proof>, PluginError> {
    let Some(raw) = host.data_read(&path(job, doc))? else {
        return Ok(None);
    };
    Ok(serde_json::from_slice::<Receipt>(&raw)
        .ok()
        .filter(|receipt| receipt.doc == doc.as_str())
        .and_then(Receipt::proof))
}

/// I documenti di cui l'import ha detto qualcosa: anche quelli che il piano non
/// aveva, che non si trovano in altro modo.
pub(crate) fn list(host: &dyn HostApi, job: &str) -> Result<Vec<(DocId, Proof)>, PluginError> {
    let mut found = Vec::new();
    for file in paths(host, job)? {
        let Some(raw) = host.data_read(&file)? else {
            continue;
        };
        if let Ok(receipt) = serde_json::from_slice::<Receipt>(&raw) {
            let doc = DocId::new(receipt.doc.as_str());
            if let Some(proof) = receipt.proof().filter(|_| path(job, &doc) == file) {
                found.push((doc, proof));
            }
        }
    }
    Ok(found)
}

/// I file delle ricevute di `job`. L'elenco è della cartella: un altro job che
/// ne condivide il prefisso (`a` e `ab`) non è di questo.
fn paths(host: &dyn HostApi, job: &str) -> Result<Vec<String>, PluginError> {
    let dir = format!("imports/receipts/{job}");
    let under = format!("{dir}/");
    let mut paths = host.data_list(&dir)?;
    paths.retain(|path| path.starts_with(&under));
    Ok(paths)
}

/// Toglie tutte le ricevute di `job`.
pub(crate) fn clear(host: &mut dyn HostApi, job: &str) -> Result<(), PluginError> {
    for path in paths(host, job)? {
        host.data_remove(&path)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::traits::{DataRead, DataWrite};
    use fub_sdk::testing::MemoryHost;

    fn armed_request(job: &str, expect: &[(&str, &str)]) -> ImportRequest {
        let mut request = ImportRequest::apply();
        assert!(arm(
            &mut request,
            job,
            expect
                .iter()
                .map(|(doc, revision)| (DocId::new(*doc), Revision::new(*revision))),
        ));
        request
    }

    #[test]
    fn a_request_without_the_option_asks_for_nothing() {
        let request = ImportRequest::apply();
        assert!(!armed(&request));
        assert!(matches!(
            base_for(&request, &DocId::new("A.md")),
            WriteBase::Dictated
        ));
        let mut host = MemoryHost::new();
        record(
            &mut host,
            &request,
            &DocId::new("A.md"),
            &Revision::new("r"),
        )
        .unwrap();
        assert!(host
            .data_read(&path("any", &DocId::new("A.md")))
            .unwrap()
            .is_none());
    }

    #[test]
    fn the_option_keeps_the_options_the_importer_already_has() {
        let mut request = ImportRequest::apply();
        request.options = serde_json::json!({ "delimiter": ";" });
        assert!(arm(&mut request, "job", []));
        assert_eq!(request.options["delimiter"], ";");
        assert!(armed(&request));
    }

    #[test]
    fn a_target_the_preflight_saw_is_replaced_only_from_that_revision() {
        let request = armed_request("job", &[("A.md", "sha256:aa")]);
        assert_eq!(
            expected(&request, &DocId::new("A.md")),
            Some(Revision::new("sha256:aa"))
        );
        assert_eq!(expected(&request, &DocId::new("B.md")), None);
    }

    #[test]
    fn a_receipt_is_read_back_for_its_own_document_only() {
        let request = armed_request("job", &[]);
        let mut host = MemoryHost::new();
        let doc = DocId::new("A.md");
        record(&mut host, &request, &doc, &Revision::new("sha256:bb")).unwrap();
        assert_eq!(
            read(&host, "job", &doc).unwrap(),
            Some(Proof::Written(Revision::new("sha256:bb")))
        );
        assert_eq!(read(&host, "job", &DocId::new("B.md")).unwrap(), None);
        assert_eq!(read(&host, "other", &doc).unwrap(), None);
        assert_eq!(
            list(&host, "job").unwrap(),
            [(doc.clone(), Proof::Written(Revision::new("sha256:bb")))]
        );
        assert!(list(&host, "jo").unwrap().is_empty());
        clear(&mut host, "jo").unwrap();
        assert!(read(&host, "job", &doc).unwrap().is_some());
        clear(&mut host, "job").unwrap();
        assert_eq!(read(&host, "job", &doc).unwrap(), None);
    }

    #[test]
    fn an_intention_gives_way_to_the_receipt_or_is_withdrawn() {
        let request = armed_request("job", &[]);
        let mut host = MemoryHost::new();
        let doc = DocId::new("A.md");
        intend(&mut host, &request, &doc, b"x").unwrap();
        assert_eq!(
            read(&host, "job", &doc).unwrap(),
            Some(Proof::Intended(content_hash_hex(b"x")))
        );
        // Chi non conosce le intenzioni pretende `revision`: per lui manca.
        let raw = host.data_read(&path("job", &doc)).unwrap().unwrap();
        assert!(!String::from_utf8(raw).unwrap().contains("revision"));
        record(&mut host, &request, &doc, &Revision::new("r")).unwrap();
        assert_eq!(
            read(&host, "job", &doc).unwrap(),
            Some(Proof::Written(Revision::new("r")))
        );
        intend(&mut host, &request, &doc, b"y").unwrap();
        withdraw(&mut host, &request, &doc).unwrap();
        assert_eq!(read(&host, "job", &doc).unwrap(), None);
    }

    #[test]
    fn a_receipt_that_cannot_be_read_counts_as_missing() {
        let mut host = MemoryHost::new();
        let doc = DocId::new("A.md");
        host.data_write(&path("job", &doc), b"{ torn").unwrap();
        assert_eq!(read(&host, "job", &doc).unwrap(), None);
    }
}
