//! Aprire un documento come proiezione e salvarlo da una proiezione.
//!
//! Le due operazioni sono pure: byte in, byte o JSON out, senza stato fra una
//! chiamata e l'altra. Chi le compone (l'host) tiene la revisione e il CAS.
//!
//! **Aprire** chiede prima al codec se il documento letto descrive tutto il
//! file ([`Codec::lossless`]): un importatore apre in sola lettura con
//! [`ReadOnly::Import`]. Poi controlla due andate e ritorni prima di permettere
//! di scrivere:
//! la proiezione deve tornare al documento identico, e il documento deve
//! rileggersi identico dopo una scrittura del codec. Se uno dei due fallisce,
//! la proiezione esce lo stesso, con [`ReadOnly`]: si legge, non si scrive.
//! Ciò che la prova a vuoto perderebbe nei byte non chiude tutto il
//! documento: un blocco del corpo esce `locked`, e ciò che sta fuori dal
//! corpo dà `body_only` ([`crate::preservation`]).
//!
//! L'OpenDocument fa eccezione: apre e salva con il codec di Fub (`odt`), che
//! lavora sull'XML del file e fa le proprie prove, con le stesse specie.
//!
//! **Salvare** rilegge sempre ciò che sta per scrivere: se i byte nuovi non
//! descrivono il documento voluto non si scrive niente, e chi scrive tiene il
//! proprio buffer. Un salvataggio che tocca soltanto il corpo innesta le
//! unità toccate nel file com'era ([`crate::graft`]); uno che toccherebbe ciò
//! che è chiuso non si fa ([`RichError::Locked`]).

use std::borrow::Cow;
use std::collections::BTreeSet;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use wordcraft_doc::{Document, RevisionKind};

use crate::fidelity::{
    forget_invented, reads_back, reads_back_grafted, revisions_outside_body, same,
};
use crate::parallel;
use crate::preservation;
use crate::projection::{self, Projection};
use crate::unproject::unproject;
use crate::{Codec, RichError};

/// Perché un documento si apre soltanto in lettura.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReadOnly {
    /// Ha revisioni tracciate che la superficie non mostra (modifiche di
    /// formato, o revisioni in note, intestazioni, commenti e caselle di
    /// testo): scriverci sopra le accetterebbe o le perderebbe. Gli
    /// inserimenti e le eliminazioni del testo si mostrano e si scrivono.
    Revisions,
    /// Registra le modifiche, in un formato in cui la superficie non le
    /// registra (l'OpenDocument): ogni scrittura dovrebbe diventare una
    /// revisione. Un `.docx` che le registra si apre con `track`.
    TrackChanges,
    /// È protetto contro le modifiche.
    Protected,
    /// Non torna identico dalla proiezione.
    Projection,
    /// Il codec non lo riscriverebbe identico: il modello non si rilegge
    /// uguale, oppure i byte del pacchetto non si misurano blocco per blocco
    /// del corpo (vedi [`crate::preservation`]). Ciò che la prova a vuoto
    /// perderebbe in un pacchetto che si misura chiude soltanto il blocco, o
    /// ciò che sta fuori dal corpo.
    Codec,
    /// È stato letto da un importatore che non riporta il file intero.
    Import,
}

/// Un documento aperto.
#[derive(Clone, Debug, PartialEq)]
pub struct Opened {
    /// La proiezione in JSON, con `readonly` quando non si scrive.
    pub projection: String,
    pub readonly: Option<ReadOnly>,
}

/// L'esito di un salvataggio.
#[derive(Clone, Debug, PartialEq)]
pub enum Saved {
    /// La proiezione descrive il documento com'è: non c'è niente da scrivere.
    Unchanged,
    /// I byte nuovi del file, già riletti.
    Bytes(Vec<u8>),
}

/// Apre i byte di un file come proiezione, e ricorda nel motore dei
/// documenti ([`crate::motore`]) la prova a vuoto accettata: il salvataggio
/// degli stessi byte non la rifà. Chi apre così un documento lo deve poi
/// chiudere, dimenticando la prova
/// ([`crate::motore::MotoreDocumenti::dimentica`]).
pub fn open(codec: Codec, bytes: &[u8]) -> Result<Opened, RichError> {
    open_as(codec, bytes, Memory::Remember)
}

/// Apre i byte di un file come [`open`], con la stessa proiezione (le stesse
/// parti chiuse, la stessa sola lettura), ma senza ricordare la prova a vuoto:
/// la lettura di chi guarda il documento senza tenerlo aperto (l'anteprima,
/// la CLI, un lavoro). La prova si fa lo stesso, perché la proiezione la
/// descrive, e cade con la chiamata.
pub fn open_unremembered(codec: Codec, bytes: &[u8]) -> Result<Opened, RichError> {
    open_as(codec, bytes, Memory::Forget)
}

/// Se l'apertura ricorda la prova a vuoto accettata.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Memory {
    Remember,
    Forget,
}

fn open_as(codec: Codec, bytes: &[u8], memory: Memory) -> Result<Opened, RichError> {
    if codec == Codec::Odt {
        return crate::odt::open(bytes);
    }
    let normal = normalized(codec.read(bytes)?);
    let mut projection = projection::project(&normal)?;
    let readonly = match policy(&normal) {
        Some(reason) => Some(reason),
        None if !codec.lossless() => Some(ReadOnly::Import),
        None => match fidelity(codec, bytes, &projection, &normal, memory)? {
            Ok(baseline) => {
                projection.close(&baseline.locked, baseline.whole);
                None
            }
            Err(reason) => Some(reason),
        },
    };
    // Dove sta ciò che manca, prima di segnare la sola lettura: la prova
    // riparte dalla proiezione come la scrive l'apertura.
    projection.missing = match readonly {
        Some(ReadOnly::Projection) => crate::missing::changes(&projection, &normal),
        _ => missing_revisions(readonly, &normal),
    };
    projection.readonly = readonly;
    Ok(Opened {
        projection: projection.to_json()?,
        readonly,
    })
}

/// Scrive la proiezione `json` sul documento `current`, i byte del file alla
/// revisione su cui la shell ha lavorato.
pub fn save(codec: Codec, current: &[u8], json: &str) -> Result<Saved, RichError> {
    if codec == Codec::Odt {
        return crate::odt::save(current, json);
    }
    let base = normalized(codec.read(current)?);
    if let Some(reason) = policy(&base) {
        return Err(RichError::ReadOnly(reason));
    }
    if !codec.lossless() {
        return Err(RichError::ReadOnly(ReadOnly::Import));
    }
    let projection = Projection::from_json(json)?;
    // Aperto in sola lettura per una ragione che l'apertura ha misurato: come
    // per quelle che il documento dice di sé, nessun salvataggio, con la sua
    // specie. La rilettura qui sotto resta la garanzia per chi quel campo lo
    // togliesse.
    if let Some(reason) = projection.readonly {
        return Err(RichError::ReadOnly(reason));
    }
    let wanted = unproject(&projection, &base)?;
    // Della proiezione resta soltanto dove segna i blocchi chiusi: un
    // documento grande non la tiene accanto al modello voluto.
    let marked = projection.locked();
    drop(projection);
    // Uguale a meno del numero delle parti: una storia che un oggetto ha
    // riportato con un altro id è la stessa storia.
    if same(&wanted, &base) {
        return Ok(Saved::Unchanged);
    }
    let bytes = codec.write(&wanted)?;
    write_over(
        codec,
        current,
        &base,
        &wanted,
        &marked,
        Cow::Owned(bytes),
        Reread::Yes,
    )
}

/// Salva sul documento `current` il pacchetto `package` che l'editor dei
/// documenti ha scritto con lo stesso codec (ADR 0255): lo rilegge e lo
/// scrive sul file come i byte del codec di [`save`], con le stesse prove;
/// di solito per innesto, così ciò che l'utente non ha toccato resta i byte
/// del file. I byte del pacchetto non sono fidati: uno che non si legge dà
/// [`RichError::Malformed`], e ciò che si legge passa le stesse riletture.
///
/// I blocchi chiusi della base ([`preservation::Baseline::locked`]) restano
/// i byte del file dove il pacchetto li ha uguali, il primo uguale per
/// ciascuno, come le copie di [`save`]; un blocco chiuso cambiato o tolto dà
/// [`RichError::Locked`].
///
/// Il pacchetto di un `.odt` è un `.docx`: se ne porta nel file soltanto ciò
/// che è cambiato, e ciò che non si sa portare è [`RichError::Rifiuto`]
/// ([`crate::salvataggio`]). L'apertura resta in sola lettura
/// ([`open_package`]).
pub fn save_package(codec: Codec, current: &[u8], package: &[u8]) -> Result<Saved, RichError> {
    if codec == Codec::Odt {
        return crate::odt::salvataggio::save(current, package);
    }
    let base = normalized(codec.read(current)?);
    if let Some(reason) = policy(&base) {
        return Err(RichError::ReadOnly(reason));
    }
    if !codec.lossless() {
        return Err(RichError::ReadOnly(ReadOnly::Import));
    }
    let mut wanted = match codec.read(package) {
        Ok(read) => normalized(read),
        Err(RichError::TooLarge(size)) => return Err(RichError::TooLarge(size)),
        Err(error) => return Err(RichError::Malformed(format!("document package: {error}"))),
    };
    // Ciò che il codec mette di suo in ogni pacchetto non è una modifica: un
    // pacchetto scritto senza modifiche è il documento del file, e un innesto
    // si rilegge uguale al voluto.
    forget_invented(&base, &mut wanted);
    if same(&wanted, &base) {
        return Ok(Saved::Unchanged);
    }
    let marked: Vec<usize> = (0..wanted.body.len()).collect();
    // Il voluto è la rilettura del pacchetto: rileggerlo ancora darebbe lo
    // stesso documento.
    write_over(
        codec,
        current,
        &base,
        &wanted,
        &marked,
        Cow::Borrowed(package),
        Reread::Done,
    )
}

/// Un documento aperto come pacchetto `.docx` per l'editor dei documenti
/// (ADR 0255): ciò che l'host dice al worker insieme ai byte.
#[derive(Clone, Debug, PartialEq)]
pub struct OpenedPackage {
    /// I byte del pacchetto quando non sono quelli del file: un `.odt`, un
    /// `.rtf` o un `.doc` letti dall'importatore e scritti dal codec Word. Un
    /// `.docx` è già il suo pacchetto, e qui non si copia.
    pub converted: Option<Vec<u8>>,
    /// Perché il pacchetto non si salva sul file, se non si salva.
    pub readonly: Option<ReadOnly>,
    /// Il file si salva soltanto per innesto ([`Projection::body_only`]).
    pub body_only: bool,
    /// Dove sta ciò che manca, per le ragioni che hanno un posto.
    pub missing: Vec<projection::Missing>,
    /// La lingua del testo che il documento dichiara.
    pub lang: Option<String>,
}

/// Apre i byte di un file come pacchetto per l'editor dei documenti, con le
/// stesse prove di [`open`] che il pacchetto può fare: ciò che il documento
/// dice di sé e la prova a vuoto del codec Word, che resta ricordata per il
/// salvataggio ([`save_package`]). Non c'è proiezione: il worker legge il
/// pacchetto da sé, e la sola lettura che viene dalla proiezione
/// ([`ReadOnly::Projection`]) qui non c'è.
///
/// Un formato che il codec Word non riscrive (`.odt`, `.rtf`, `.doc`) si
/// apre convertito e in sola lettura ([`ReadOnly::Import`]): il pacchetto di
/// un `.odt` non torna ancora al suo codec.
pub fn open_package(codec: Codec, bytes: &[u8]) -> Result<OpenedPackage, RichError> {
    open_package_as(codec, bytes, Memory::Remember)
}

/// [`open_package`] senza ricordare la prova a vuoto, come
/// [`open_unremembered`].
pub fn open_package_unremembered(codec: Codec, bytes: &[u8]) -> Result<OpenedPackage, RichError> {
    open_package_as(codec, bytes, Memory::Forget)
}

fn open_package_as(codec: Codec, bytes: &[u8], memory: Memory) -> Result<OpenedPackage, RichError> {
    let read = codec.read(bytes)?;
    let lang = read.styles.default_chr.lang.clone();
    if codec != Codec::Docx {
        let converted = Codec::Docx.write(&read)?;
        return Ok(OpenedPackage {
            converted: Some(converted),
            readonly: Some(ReadOnly::Import),
            body_only: false,
            missing: Vec::new(),
            lang,
        });
    }
    let normal = normalized(read);
    let mut body_only = false;
    let readonly = match policy(&normal) {
        Some(reason) => Some(reason),
        None => match package_baseline(bytes, &normal, memory) {
            Some(baseline) => {
                body_only = !baseline.whole;
                None
            }
            None => Some(ReadOnly::Codec),
        },
    };
    let missing = missing_revisions(readonly, &normal);
    Ok(OpenedPackage {
        converted: None,
        readonly,
        body_only,
        missing,
        lang,
    })
}

/// La prova a vuoto di un `.docx` aperto come pacchetto, la stessa di
/// [`fidelity`] senza la proiezione: il codec riscrive il documento letto e
/// lo rilegge uguale, e i byte dicono che il modello descrive il file.
fn package_baseline(
    original: &[u8],
    document: &Document,
    memory: Memory,
) -> Option<Arc<preservation::Baseline>> {
    let dry = dry_run(Codec::Docx, document)?;
    let baseline = preservation::check_open(original, &dry, document.body.len()).ok()?;
    let baseline = Arc::new(baseline);
    if memory == Memory::Remember {
        preservation::remember(preservation::key(original), Arc::clone(&baseline));
    }
    Some(baseline)
}

/// Se i byte nuovi vanno ancora riletti contro il voluto.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Reread {
    Yes,
    /// Il voluto è già la loro rilettura.
    Done,
}

/// Scrive sul documento `current`, letto in `base`, il documento `wanted`, di
/// cui il codec ha scritto `bytes`: per innesto, o intero. `marked` sono i
/// blocchi del voluto in cui cercare quelli chiusi della base
/// ([`preservation::anchors`]).
fn write_over(
    codec: Codec,
    current: &[u8],
    base: &Document,
    wanted: &Document,
    marked: &[usize],
    bytes: Cow<'_, [u8]>,
    reread: Reread,
) -> Result<Saved, RichError> {
    // La rilettura dei byte nuovi, la prova a vuoto della base e i flussi dei
    // due file non si parlano: insieme.
    let (back, (baseline, (written, file))) = parallel::join(
        || match reread {
            Reread::Yes => codec
                .read(&bytes)
                .map(|read| reads_back(wanted, &normalized(read))),
            Reread::Done => Ok(true),
        },
        || {
            parallel::join(
                || baseline_of(codec, current, base),
                || {
                    parallel::join(
                        || preservation::written(&bytes, wanted),
                        || crate::flow::main_of(current, &crate::inventory::LIMITS),
                    )
                },
            )
        },
    );
    if !back? {
        return Err(RichError::Fidelity);
    }
    let baseline = baseline?;
    // I blocchi chiusi restano i byte del file: il voluto li deve avere
    // uguali, fra quelli segnati.
    let anchors = preservation::anchors(&baseline.locked, marked, base, wanted)
        .map_err(|at| RichError::Locked(Some(at)))?;
    let pairs = preservation::untouched_blocks(base, wanted, &anchors);
    let Ok(written) = written else {
        return Err(RichError::Fidelity);
    };
    // Quando fuori dal corpo è cambiato soltanto ciò che l'innesto sa
    // sostituire, il file nuovo è un innesto: il file com'era, con le unità
    // toccate e le storie cambiate prese dai byte del codec, che ha i suoi
    // controlli. Altrimenti si riscrive tutto, se il codec lo sa fare senza
    // perdite.
    if let Some(stories) = preservation::graftable(&baseline, base, wanted, &pairs) {
        let graft = Graft {
            file: file.ok(),
            written: &written,
            base,
            wanted,
            pairs: &pairs,
            stories: &stories,
            baseline: &baseline,
        };
        if let Some(grafted) = graft.run(codec, current) {
            return Ok(Saved::Bytes(grafted));
        }
    }
    if !baseline.whole {
        return Err(RichError::Locked(None));
    }
    if preservation::check_save(&baseline, &bytes, &written, base, wanted, &pairs).is_err() {
        return Err(RichError::Fidelity);
    }
    Ok(Saved::Bytes(bytes.into_owned()))
}

/// La prova a vuoto della base: il file da sovrascrivere deve essere quello
/// che il codec sa riscrivere, e i byte nuovi devono lasciare identico ciò che
/// l'utente non ha toccato. Di solito l'ha già fatta l'apertura degli stessi
/// byte.
fn baseline_of(
    codec: Codec,
    current: &[u8],
    base: &Document,
) -> Result<Arc<preservation::Baseline>, RichError> {
    let key = preservation::key(current);
    if let Some(baseline) = preservation::remembered(&key) {
        return Ok(baseline);
    }
    let dry = codec.write(base)?;
    let Ok(baseline) = preservation::check_open(current, &dry, base.body.len()) else {
        return Err(RichError::ReadOnly(ReadOnly::Codec));
    };
    let baseline = Arc::new(baseline);
    preservation::remember(key, Arc::clone(&baseline));
    Ok(baseline)
}

/// Ciò che serve all'innesto del salvataggio ([`crate::graft`]).
struct Graft<'a> {
    /// Il flusso del file, se si legge.
    file: Option<crate::flow::Main>,
    /// Il flusso dei byte del codec.
    written: &'a crate::flow::Main,
    base: &'a Document,
    wanted: &'a Document,
    pairs: &'a [(usize, usize)],
    /// Le specie di storie da innestare ([`preservation::graftable`]).
    stories: &'a BTreeSet<&'static str>,
    baseline: &'a preservation::Baseline,
}

impl Graft<'_> {
    /// L'innesto, riletto e controllato come i byte del codec; `None` se non
    /// si fa.
    fn run(self, codec: Codec, current: &[u8]) -> Option<Vec<u8>> {
        let limits = &crate::inventory::LIMITS;
        let file = self.file?;
        if file.scan.blocks.len() != self.base.body.len() {
            return None;
        }
        let pieces = crate::graft::plan(&file, self.written, self.pairs).ok()?;
        let out = crate::graft::graft(
            current,
            &file,
            self.written,
            self.base,
            self.wanted,
            &pieces,
            self.stories,
            limits,
        )
        .ok()?;
        // Il flusso del file è servito: la rilettura non lo tiene accanto.
        drop(file);
        let (back, checked) = parallel::join(
            || {
                codec
                    .read(&out)
                    .is_ok_and(|read| reads_back_grafted(self.wanted, &normalized(read)))
            },
            || {
                preservation::check_graft(self.baseline, &out, self.base, self.wanted, self.pairs)
                    .is_ok()
            },
        );
        (back && checked).then_some(out)
    }
}

/// I byte di un documento vuoto: la base di chi scrive una proiezione in un
/// file che ancora non c'è.
pub fn blank(codec: Codec) -> Result<Vec<u8>, RichError> {
    if codec == Codec::Odt {
        return crate::odt::blank();
    }
    codec.write(&Document::new())
}

/// I byte di un documento vuoto che dichiara `language` (un tag BCP 47:
/// `it`, `it-IT`) come lingua del testo, quella che il correttore e Word
/// usano per ciò che vi si scrive. Il documento vuoto di [`blank`] dichiara
/// l'inglese americano. Un tag che non è un tag resta quello; l'ODT nasce
/// come in [`blank`].
pub fn blank_in(codec: Codec, language: &str) -> Result<Vec<u8>, RichError> {
    if codec == Codec::Odt || !is_language_tag(language) {
        return blank(codec);
    }
    let mut document = Document::new();
    std::sync::Arc::make_mut(&mut document.styles)
        .default_chr
        .lang = Some(language.to_owned());
    codec.write(&document)
}

/// Un tag di lingua scrivibile in `w:lang`: sottotag di lettere e cifre da 1
/// a 8, separati da `-`, il primo di sole lettere. `und` (lingua non detta,
/// come la dà un host che non la conosce) non dichiara niente.
fn is_language_tag(tag: &str) -> bool {
    let mut parts = tag.split('-');
    let primary = parts.next().unwrap_or_default();
    primary != fub_abi::locale::UNDETERMINED
        && (2..=8).contains(&primary.len())
        && primary.bytes().all(|b| b.is_ascii_alphabetic())
        && parts.all(|part| {
            (1..=8).contains(&part.len()) && part.bytes().all(|b| b.is_ascii_alphanumeric())
        })
}

/// Il documento con i run uguali uniti: il modello che si proietta e si
/// confronta. Prende il documento letto, che serve soltanto a questo: un
/// documento grande non si tiene due volte.
fn normalized(mut document: Document) -> Document {
    document.normalize_runs();
    document
}

/// Ciò che il documento stesso dice di sé. Prima la protezione, che è la
/// volontà di chi lo ha scritto: se ci sono anche revisioni che Fub non sa
/// riscrivere, lo dice [`missing_revisions`].
fn policy(document: &Document) -> Option<ReadOnly> {
    if document
        .settings
        .protection
        .as_deref()
        .is_some_and(|p| !p.is_empty() && p != "none")
    {
        return Some(ReadOnly::Protected);
    }
    unwritable_revisions(document).then_some(ReadOnly::Revisions)
}

/// Se ha revisioni che la superficie non riscrive: di formato, o fuori dal corpo.
fn unwritable_revisions(document: &Document) -> bool {
    document
        .revisions
        .iter()
        .any(|revision| revision.kind == RevisionKind::Format)
        || revisions_outside_body(document)
}

/// Dove stanno quelle revisioni in un documento che resta in sola lettura per
/// loro, o perché è protetto e in più le ha. Vuoto negli altri casi.
fn missing_revisions(readonly: Option<ReadOnly>, document: &Document) -> Vec<projection::Missing> {
    match readonly {
        Some(ReadOnly::Revisions | ReadOnly::Protected) if unwritable_revisions(document) => {
            crate::missing::revisions(document)
        }
        _ => Vec::new(),
    }
}

/// Le due andate e ritorni. La proiezione passa dal JSON, come farà quella
/// della shell. Dà la prova a vuoto accettata, con ciò che resta chiuso.
///
/// La proiezione e la rilettura del codec si provano insieme, poi si misurano
/// i byte: ciascuna delle tre tiene in memoria quasi quanto il documento, e
/// così non se ne tengono mai tre insieme.
fn fidelity(
    codec: Codec,
    original: &[u8],
    projection: &Projection,
    document: &Document,
    memory: Memory,
) -> Result<Result<Arc<preservation::Baseline>, ReadOnly>, RichError> {
    let json = projection.to_json()?;
    let (wire, dry) = parallel::join(
        || {
            let wire = Projection::from_json(&json)?;
            Ok::<bool, RichError>(unproject(&wire, document).ok().as_ref() == Some(document))
        },
        || dry_run(codec, document),
    );
    if !wire? {
        return Ok(Err(ReadOnly::Projection));
    }
    // I byte dicono che il modello descrive il file: ciò che il lettore ha
    // saltato manca dalla prova a vuoto, e resta chiuso dove si trova.
    let Some(baseline) =
        dry.and_then(|dry| preservation::check_open(original, &dry, document.body.len()).ok())
    else {
        return Ok(Err(ReadOnly::Codec));
    };
    let baseline = Arc::new(baseline);
    if memory == Memory::Remember {
        preservation::remember(preservation::key(original), Arc::clone(&baseline));
    }
    Ok(Ok(baseline))
}

/// La prova a vuoto: il codec scrive il documento letto e lo rilegge uguale.
/// Dà i byte scritti; `None` se il codec non ci riesce.
fn dry_run(codec: Codec, document: &Document) -> Option<Vec<u8>> {
    let written = codec.write(document).ok()?;
    let reread = codec.read(&written).ok()?;
    reads_back(document, &normalized(reread)).then_some(written)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// La lingua che la proiezione dice per il testo dei byte `bytes`.
    fn lang_of(codec: Codec, bytes: &[u8]) -> Option<String> {
        let opened = open_unremembered(codec, bytes).unwrap();
        assert_eq!(opened.readonly, None, "un documento vuoto si scrive");
        projection::Projection::from_json(&opened.projection)
            .unwrap()
            .lang
    }

    #[test]
    fn un_documento_vuoto_dichiara_la_lingua_di_chi_lo_crea() {
        let english = blank(Codec::Docx).unwrap();
        assert_eq!(lang_of(Codec::Docx, &english).as_deref(), Some("en-US"));
        for tag in ["it", "it-IT", "pt-BR", "sr-Latn-RS"] {
            let bytes = blank_in(Codec::Docx, tag).unwrap();
            assert_eq!(lang_of(Codec::Docx, &bytes).as_deref(), Some(tag));
        }
        // Un tag che non è un tag non entra nel file.
        for wrong in [
            "",
            "i",
            "und",
            "und-IT",
            "it_IT",
            "it-",
            "<w:t>",
            "italiano-moltolungo",
        ] {
            assert_eq!(
                blank_in(Codec::Docx, wrong),
                blank(Codec::Docx),
                "{wrong:?}"
            );
        }
        assert_eq!(blank_in(Codec::Odt, "it-IT"), blank(Codec::Odt));
    }
}
