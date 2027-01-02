//! Il magazzino dei documenti: **il disco, e come ciò che ci sta sopra
//! diventa un modello**.
//!
//! È uno dei cinque componenti in cui il §8.1 scompone il `Workspace`, e mette
//! insieme quattro campi che rispondono alla stessa domanda da quattro
//! distanze: il [`Vault`] sa *dove stanno i byte*, la [`FormatRegistry`] sa
//! *chi li capisce*, la [`SyntaxRegistry`] sa *cosa si innesta su chi li
//! capisce* (§3.1) e la [`RendererRegistry`] sa *chi disegna ciò che ne esce*
//! (§3.2). Separarli darebbe quattro componenti che nessuna operazione usa uno
//! alla volta: **ogni** parse li attraversa tutti e quattro.
//!
//! # Cosa **non** sta qui
//!
//! *Quali documenti esistono.* Sembra una domanda del vault e non lo è: la
//! risposta è la cache dei metadati dell'indice del kernel, e resta di là.
//! `Vault::exists` guarda il filesystem — che è un'altra domanda, e dà un'altra
//! risposta per un file che c'è ma nessuno ha ancora indicizzato. Chi vuole
//! l'insieme dei documenti *conosciuti* passa dall'indice; questo componente
//! sa solo leggere e scrivere quelli che gli si nominano.
//!
//! Non sta qui nemmeno la **cache dei modelli parsati**, per la ragione più
//! semplice: non esiste. Lo split metadata/body vuole che il corpo si rilegga
//! dal disco a ogni richiesta (`DocumentStore::parse_from_disk`), e la cache
//! tiene i soli metadati. È un fatto che vale la pena scrivere perché il §8.1
//! dava per scontato il contrario.

use std::collections::HashSet;
use std::sync::Arc;

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::custom::SyntaxForm;
use fub_abi::edit::Revision;
use fub_abi::format::{
    DocumentFormat, DocumentSource, FormatCapabilities, ParseContext, SourceKind,
};
use fub_abi::model::{DocId, DocumentModel};

use crate::error::{KernelError, Result};
use crate::registry::FormatRegistry;
use crate::renderer::RendererRegistry;
use crate::syntax::SyntaxRegistry;
use crate::vault::{data_root, PreparedVaultRestore, TrashEntry, Vault, FUB_DIR};

/// Radice dello storage persistente dei plugin, dentro il vault: ogni plugin
/// ha `<vault>/.fub/plugins/<id>/` per i dati autorevoli e non vede nient'altro;
/// la cache derivata vive in `<vault>/.fub/data/plugins/<id>/`.
///
/// Sta nel vault e non nella cartella di configurazione dell'utente perché i
/// dati derivati da un vault appartengono a quel vault: copiarlo, spostarlo o
/// metterlo in sync deve portarsi dietro anche loro.
pub(crate) const PLUGIN_DATA_DIR: &str = "plugins";

/// Le radici degli spazi dati, e il guasto di chi non si è lasciato elencare.
///
/// Soltanto «non c'è» vale «nessuna»: una cartella che non si legge può avere
/// dentro lo spazio di una nota, e presa per vuota faceva dire riuscita una
/// migrazione che non aveva guardato. Le radici leggibili si rendono comunque:
/// chi sposta porta dietro ciò che può e dice il resto, chi cancella si ferma.
pub(crate) type PluginRoots = (Vec<Utf8PathBuf>, Option<KernelError>);

fn plugin_data_roots(vault: &Vault) -> PluginRoots {
    let mut roots = Vec::new();
    let mut fault = None;
    for plugins in [
        vault.root().join(FUB_DIR).join(PLUGIN_DATA_DIR),
        data_root(vault.root()).join(PLUGIN_DATA_DIR),
    ] {
        match crate::error::optional(vault.storage().list(&plugins)) {
            Ok(entries) => roots.extend(
                entries
                    .unwrap_or_default()
                    .into_iter()
                    .filter(|entry| entry.stat.is_dir())
                    .map(|entry| entry.path),
            ),
            Err(source) => {
                fault.get_or_insert(KernelError::Io {
                    path: plugins,
                    source,
                });
            }
        }
    }
    (roots, fault)
}

/// Tutte le radici, o il guasto se anche una sola non si lascia elencare.
fn all_data_roots(vault: &Vault) -> Result<Vec<Utf8PathBuf>> {
    match plugin_data_roots(vault) {
        (roots, None) => Ok(roots),
        (_, Some(fault)) => Err(fault),
    }
}

/// **Mette al sicuro lo stato di una nota appena entrata nel cestino** (FUB-003).
///
/// Il path di `doc` da qui è libero, e chi lo riprende non è la nota di prima:
/// ciò che il kernel tiene attaccato al path — lo spazio per-documento dei
/// plugin e l'organizzazione — non gli appartiene più. Lo spazio dei plugin
/// passa sotto l'identità che la voce ha nel cestino ([`crate::docdata::park`]);
/// l'organizzazione entra nel sidecar della voce e solo dopo esce dal file
/// dell'organizzazione, così un guasto in mezzo la lascia in due posti e non in
/// nessuno.
///
/// Senza sidecar (`sidecar_written` falso) l'organizzazione resta dov'è: non ha
/// dove andare, e la voce vale come una di prima. Lo stesso se lo spazio di un
/// plugin è rimasto al path: il sidecar smette di dire che lo stato è al sicuro,
/// così il ripristino lo cerca sotto il path invece di darlo per parcheggiato.
/// Tutto ciò che non riesce si dice, e lo stato resta sotto il path com'era: è
/// il comportamento di prima, non una perdita.
pub(crate) fn park_state(
    vault: &Vault,
    organization: &crate::organization::OrganizationStore,
    doc: &DocId,
    trashed: &DocId,
    sidecar_written: bool,
) -> Vec<String> {
    let (roots, fault) = plugin_data_roots(vault);
    let parked = crate::docdata::park(vault.storage().as_ref(), &roots, doc, trashed);
    let left_behind = fault.is_some() || parked.stranded.is_some();
    let mut warnings: Vec<String> = parked
        .messages
        .into_iter()
        .chain(fault.map(|fault| fault.to_string()))
        .map(|error| {
            format!(
            "lo stato per-documento di {doc} non ha potuto seguire la nota nel cestino — {error}"
        )
        })
        .collect();
    if !sidecar_written {
        return warnings;
    }
    if left_behind {
        if let Err(error) = vault.park_organization(trashed, None) {
            warnings.push(format!(
                "la voce del cestino di {doc} non ha potuto dire che il suo stato è rimasto al path: {error}"
            ));
        }
        return warnings;
    }
    let parked = organization.park(doc.as_str());
    if parked.is_empty() {
        return warnings;
    }
    match vault.park_organization(trashed, Some(parked)) {
        Ok(()) => {
            if let Err(error) = organization.forget(doc.as_str()) {
                warnings.push(format!(
                    "l'organizzazione di {doc} è nel cestino con la nota, ma è rimasta anche al suo path: {error}"
                ));
            }
        }
        Err(error) => warnings.push(format!(
            "l'organizzazione di {doc} non ha potuto seguire la nota nel cestino e resta al suo path: {error}"
        )),
    }
    warnings
}

/// **Libera lo stato di una nota che ha lasciato il vault per il cestino del
/// sistema** (FUB-003).
///
/// Il path è libero come per [`park_state`], ma qui nessuno riporterà la nota
/// indietro: il cestino del sistema è fuori da Fub, e ciò che ne torna è un file
/// nuovo. Lo stato che il kernel teneva attaccato al path — lo spazio
/// per-documento dei plugin e l'organizzazione — non è quindi di chi riprende il
/// path, e non c'è una voce a cui tenerlo.
///
/// Lo spazio dei plugin passa di lato con la stessa meccanica del parcheggio, e
/// non si cancella: sta sotto un'identità che nessuna voce del cestino del vault
/// tiene (`os-trash-<impronta della destinazione>`), quindi la raccolta lo toglie
/// al primo giro. L'organizzazione si dimentica. Tutto ciò che non riesce si
/// dice, e lo stato resta sotto il path com'era: il comportamento di prima.
pub(crate) fn release_state(
    vault: &Vault,
    organization: &crate::organization::OrganizationStore,
    doc: &DocId,
    destination: &camino::Utf8Path,
) -> Vec<String> {
    let (roots, fault) = plugin_data_roots(vault);
    let released = DocId::new(format!(
        "os-trash-{:016x}",
        fub_abi::edit::Fnv1a::hash(destination.as_str().as_bytes())
    ));
    let mut warnings: Vec<String> =
        crate::docdata::park(vault.storage().as_ref(), &roots, doc, &released)
            .messages
            .into_iter()
            .chain(fault.map(|fault| fault.to_string()))
            .map(|error| {
                format!(
                    "lo stato per-documento di {doc} non ha potuto lasciare il path dopo il cestino di sistema — {error}"
                )
            })
            .collect();
    if let Err(error) = organization.forget(doc.as_str()) {
        warnings.push(format!(
            "l'organizzazione di {doc} è rimasta al suo path dopo il cestino di sistema: {error}"
        ));
    }
    warnings
}

/// Il sorgente più grande che il kernel legge per intero e consegna a un
/// provider di formato: 64 MiB.
///
/// Il parse non costa i byte del file ma un multiplo di essi: l'albero di un
/// Markdown fitto di link e marcature occupa decine di volte la sua sorgente, e
/// l'indicizzazione parsa più documenti alla volta. Senza un tetto, una nota da
/// qualche centinaio di MB esauriva la memoria a ogni apertura del vault, che
/// quindi non si apriva più. Oltre il tetto il documento resta nel vault e
/// nell'anagrafe, e si rinomina, si sposta e si cestina come un allegato, ma
/// non si apre, non si indicizza e non si salva. È la soglia oltre la quale il
/// versioning non fotografa e un componente WASM non ha memoria.
pub const MAX_DOCUMENT_SOURCE_BYTES: u64 = 64 * 1024 * 1024;

/// Rifiuta un sorgente oltre [`MAX_DOCUMENT_SOURCE_BYTES`].
pub(crate) fn within_source_limit(id: &DocId, size: u64) -> Result<()> {
    if size > MAX_DOCUMENT_SOURCE_BYTES {
        return Err(KernelError::TooLarge {
            doc: id.to_string(),
            size,
            limit: MAX_DOCUMENT_SOURCE_BYTES,
        });
    }
    Ok(())
}

/// Parser risolto senza eseguire codice esterno. Provider, descriptor e regole
/// sono una fotografia coerente che può attraversare il confine del lock.
pub(crate) struct PreparedParse {
    id: DocId,
    descriptor: fub_abi::format::FormatDescriptor,
    provider: Arc<dyn fub_abi::FormatProvider>,
    syntax: SyntaxRegistry,
}

impl PreparedParse {
    pub(crate) fn invoke(&self, source: DocumentSource) -> Result<DocumentModel> {
        // Il presidio sta qui perché ogni parse ci passa: indice, rilevatore,
        // salvataggio, rinomina e ripristino. Chi legge dal disco lo anticipa
        // con la dimensione, per non leggere nemmeno.
        within_source_limit(&self.id, source.bytes().len() as u64)?;
        let ctx = ParseContext::obsidian(self.id.as_str());
        let mut model = crate::safety::caught(
            &self.descriptor.id,
            crate::safety::Gate::FormatParse,
            self.id.as_str(),
            fub_abi::error::FormatError::Parse,
            || self.provider.parse(&source, &ctx),
        )?;
        ensure_model_identity(&self.id, &model.id)?;
        self.syntax.apply(&mut model, &ctx, &self.descriptor.id);
        Ok(model)
    }

    pub(crate) fn source_kind(&self) -> fub_abi::format::SourceKind {
        self.descriptor.source
    }

    /// [`FormatProvider::format_link`](fub_abi::FormatProvider::format_link),
    /// con lo stesso contesto del parse. Un testo vuoto non è un riferimento:
    /// un provider che lo restituisce ha sbagliato, e non si inserisce niente.
    pub(crate) fn format_link(&self, link: &fub_abi::format::LinkInsert) -> Result<Option<String>> {
        let ctx = ParseContext::obsidian(self.id.as_str());
        let text = crate::safety::caught(
            &self.descriptor.id,
            crate::safety::Gate::FormatParse,
            self.id.as_str(),
            fub_abi::error::FormatError::Parse,
            || self.provider.format_link(&ctx, link),
        )?;
        if text.as_deref() == Some("") {
            return Err(KernelError::Format(fub_abi::error::FormatError::Parse(
                format!("il formato di {} ha scritto un riferimento vuoto", self.id),
            )));
        }
        Ok(text)
    }

    /// [`FormatProvider::set_task_state`](fub_abi::FormatProvider::set_task_state)
    /// su `source`. Gli span restituiti devono stare nella sorgente e sui
    /// confini dei caratteri: l'applicazione con CAS li ricontrolla, ma un
    /// errore qui nomina il provider invece di un edit qualunque.
    pub(crate) fn task_state_edits(
        &self,
        source: &DocumentSource,
        marker: &fub_abi::model::TaskMarker,
        done: bool,
    ) -> Result<Option<Vec<fub_abi::edit::TextEdit>>> {
        let edits = crate::safety::caught(
            &self.descriptor.id,
            crate::safety::Gate::FormatParse,
            self.id.as_str(),
            fub_abi::error::FormatError::Parse,
            || self.provider.set_task_state(source, marker, done),
        )?;
        if let (Some(edits), DocumentSource::Text(text)) = (&edits, source) {
            let outside = edits.iter().find(|edit| {
                edit.span.start > edit.span.end
                    || edit.span.end > text.len()
                    || !text.is_char_boundary(edit.span.start)
                    || !text.is_char_boundary(edit.span.end)
            });
            if let Some(edit) = outside {
                return Err(KernelError::Format(fub_abi::error::FormatError::Parse(
                    format!(
                        "il formato di {} ha proposto un edit fuori dalla sorgente: {}..{}",
                        self.id, edit.span.start, edit.span.end
                    ),
                )));
            }
        }
        Ok(edits)
    }

    /// Rende un modello con la stessa fotografia di provider usata dal parse.
    /// Il chiamante può così tenere l'intera proiezione oltre il confine di un
    /// lock senza risolvere di nuovo un provider nel frattempo.
    pub(crate) fn render(
        &self,
        model: &DocumentModel,
        renderers: &RendererRegistry,
        options: &fub_abi::format::RenderOptions,
    ) -> Result<crate::renderer::RenderedDocument> {
        Ok(crate::renderer::compose(
            model,
            &self.descriptor.id,
            self.provider.as_ref(),
            renderers,
            options,
        )?)
    }
}
/// Handle owned per le sole letture di una preparazione staccata.
///
/// Clona gli handle condivisi e la fotografia delle sintassi, non lo stato
/// mutabile del [`Workspace`](crate::Workspace).
pub(crate) struct DocumentStoreHandle {
    vault: Vault,
    registry: Arc<FormatRegistry>,
    syntax: SyntaxRegistry,
}

impl DocumentStoreHandle {
    pub(crate) fn list_trash(&self) -> Result<Vec<TrashEntry>> {
        self.vault.list_trash()
    }

    pub(crate) fn read(&self, id: &DocId) -> Result<String> {
        self.vault.read(id)
    }

    pub(crate) fn read_bytes(&self, id: &DocId) -> Result<Vec<u8>> {
        self.vault.read_bytes(id)
    }

    pub(crate) fn fingerprint(&self, id: &DocId) -> Result<Revision> {
        self.vault.fingerprint(id)
    }

    pub(crate) fn prepare_restore(
        &self,
        entry: TrashEntry,
        target: DocId,
        revision: Revision,
    ) -> Result<PreparedVaultRestore> {
        self.vault.prepare_restore(entry, target, revision)
    }

    /// Censisce e migra gli spazi per-documento soltanto quando il token
    /// detached viene invocato.
    pub(crate) fn migrate_data(&self, from: &DocId, to: &DocId) -> Vec<String> {
        let (roots, fault) = plugin_data_roots(&self.vault);
        let mut errors =
            crate::docdata::migrate_data(self.vault.storage().as_ref(), &roots, from, to);
        errors.extend(fault.map(|fault| fault.to_string()));
        errors
    }

    /// Riporta sotto il path `to` lo spazio che la nota aveva messo al sicuro
    /// nel cestino ([`park_state`]), in ogni spazio dati di plugin che ne ha uno.
    ///
    /// Le radici le ha chieste chi chiama, **prima** di muovere il file
    /// ([`data_roots`](Self::data_roots)).
    pub(crate) fn unpark_data(
        &self,
        roots: &[Utf8PathBuf],
        trash: &DocId,
        to: &DocId,
    ) -> crate::docdata::Migration {
        crate::docdata::unpark(
            self.vault.storage().as_ref(),
            roots,
            trash,
            to,
            crate::docdata::Occupant::GivesWay,
        )
    }

    /// Rimette nel cestino lo spazio che [`unpark_data`](Self::unpark_data) ne
    /// aveva tolto, per un ripristino annullato.
    pub(crate) fn park_data_again(&self, unparked: crate::docdata::Migration) {
        for error in unparked.undo(self.vault.storage().as_ref()) {
            tracing::warn!(
                target: "fub.kernel",
                "ripristino annullato, ma lo stato per-documento non è tornato nel cestino: {error}"
            );
        }
    }

    /// Le radici degli spazi dati, o il guasto se non si lasciano elencare.
    pub(crate) fn data_roots(&self) -> Result<Vec<Utf8PathBuf>> {
        all_data_roots(&self.vault)
    }

    /// Osserva una revisione soltanto se metadati e identità del file restano
    /// uguali ai due lati della lettura. Il chiamante può così riconvalidare un
    /// feed senza tenere in prestito il workspace durante l'I/O.
    pub(crate) fn observe_revision_stable(
        &self,
        id: &DocId,
    ) -> Result<Option<(Revision, Option<crate::storage::FileIdentity>)>> {
        let Some(before) = self.vault.stat(id) else {
            return Ok(None);
        };
        let identity_before = self.vault.file_identity(id);
        let revision = self.vault.fingerprint(id)?;
        let Some(after) = self.vault.stat(id) else {
            return Ok(None);
        };
        let identity_after = self.vault.file_identity(id);
        Ok((before == after && identity_before == identity_after)
            .then_some((revision, identity_after)))
    }

    pub(crate) fn prepare_parse_with_kind(
        &self,
        id: &DocId,
    ) -> Result<Option<(fub_abi::format::SourceKind, PreparedParse)>> {
        let ext = extension_of(id).unwrap_or_default();
        let Some(descriptor) = self.registry.descriptor_for_ext(&ext) else {
            return Ok(None);
        };
        if self.registry.provider_arc_for_ext(&ext).is_none() {
            return Ok(None);
        }
        let source = descriptor.source;
        prepare_parse(&self.registry, &self.syntax, id).map(|parser| Some((source, parser)))
    }
}

pub struct DocumentStore {
    /// I byte sul disco. `pub(crate)` e non dietro accessori perché le
    /// operazioni composte del `Workspace` (rinomina, cestino, riscrittura dei
    /// link) ne usano una dozzina di verbi diversi, e una facciata che li
    /// ripetesse tutti sarebbe una seconda copia della `Vault` senza esserne
    /// una: il componente è un **raggruppamento di proprietà**, non un muro.
    pub(crate) vault: Vault,
    /// Chi capisce quale estensione. Condiviso (`Arc`) con l'indice del kernel
    /// invece che copiato: «quali estensioni sono documenti» è una domanda
    /// sola.
    pub(crate) registry: Arc<FormatRegistry>,
    /// Le sintassi innestate sui provider (§3.1). Girano dopo il parse, sul
    /// modello: è ciò che le rende innestabili su un provider che non le
    /// conosce.
    pub(crate) syntax: SyntaxRegistry,
    /// Chi disegna quale `custom_kind` (§3.2). Il registro che l'escape hatch
    /// del modello non aveva.
    pub(crate) renderers: RendererRegistry,
}

impl DocumentStore {
    /// Il supporto arriva da fuori e non si costruisce qui: dentro un workspace
    /// è **uno solo**, condiviso col sidecar dell'organizzazione, con la
    /// configurazione del vault e con l'anagrafe (§15.1, e la
    /// [0065](../../../docs/decisions/0187-autorita-e-schemi-su-disco.md) per
    /// il giorno in cui gliel'hanno dato). Due supporti sulla stessa cartella
    /// sarebbero due idee di cosa c'è dentro.
    pub(crate) fn new(
        root: impl AsRef<Utf8Path>,
        registry: Arc<FormatRegistry>,
        storage: Arc<dyn crate::storage::VaultStorage>,
        settings: crate::settings::SharedSettings,
    ) -> Result<Self> {
        Ok(Self {
            // Le impostazioni arrivano fin qui per una riga sola, ed è la
            // §15.6: **quali file sono del vault** è una dichiarazione di
            // questo vault, non una costante di chi ha compilato.
            vault: Vault::on(root, storage)?.watching(settings),
            registry,
            syntax: SyntaxRegistry::new(),
            renderers: RendererRegistry::new(),
        })
    }

    /// L'orologio del vault, al posto di quello di sistema.
    pub(crate) fn set_clock(&mut self, clock: Arc<dyn crate::time::Clock>) {
        self.vault.set_clock(clock);
    }

    /// Fotografia owned delle sole dipendenze necessarie alle letture staccate.
    pub(crate) fn detached(&self) -> DocumentStoreHandle {
        DocumentStoreHandle {
            vault: self.vault.clone(),
            registry: Arc::clone(&self.registry),
            syntax: self.syntax.clone(),
        }
    }

    /// La radice del vault.
    pub fn root(&self) -> &Utf8Path {
        self.vault.root()
    }

    /// Le estensioni che qualche provider rivendica.
    pub fn extensions(&self) -> Vec<String> {
        self.registry.all_extensions()
    }

    /// Il sorgente di un documento, come testo.
    pub fn read_source(&self, id: &DocId) -> Result<String> {
        self.vault.read(id)
    }

    /// C'è un provider per l'estensione di questo id?
    pub(crate) fn has_provider_for(&self, id: &DocId) -> bool {
        extension_of(id).is_some_and(|ext| self.registry.provider_for_ext(&ext).is_some())
    }

    /// Risolve il parser senza eseguire callback. Il descriptor viene dalla
    /// cache del registro, le regole sono una fotografia condivisa.
    pub(crate) fn prepare_parse(&self, id: &DocId) -> Result<PreparedParse> {
        prepare_parse(&self.registry, &self.syntax, id)
    }

    // --- cestino -----------------------------------------------------------

    pub fn list_trash(&self) -> Result<Vec<TrashEntry>> {
        self.vault.list_trash()
    }

    pub fn empty_trash(&mut self) -> Result<usize> {
        self.vault.empty_trash()
    }

    /// I `custom_kind` che qualcuno **produce** e nessuno **disegna**.
    ///
    /// È il conto che il §3.2 chiedeva di poter fare: ogni nome qui dentro è un
    /// blocco che l'utente leggerà crudo — il degrado generico funziona, ma
    /// nessuno ha detto chi lo disegnerebbe.
    pub fn undrawn_kinds(&self) -> Vec<String> {
        let drawn = self.renderers.rendered_kinds();
        self.syntax
            .produced_kinds()
            .into_iter()
            .filter(|k| !drawn.contains(k))
            .collect()
    }

    // --- parse -------------------------------------------------------------

    /// Parsa una sorgente che il chiamante ha già in mano.
    ///
    /// Ha per forza del testo: chi la chiama è appena passato da una scrittura o
    /// da un `Vault::read`. Per un documento che sta solo sul disco c'è
    /// `DocumentStore::parse_from_disk`, che legge nella forma che il provider
    /// ha dichiarato.
    pub(crate) fn parse(&self, id: &DocId, source: &str) -> Result<DocumentModel> {
        self.parse_source(id, DocumentSource::Text(source.to_string()))
    }

    /// Come [`parse`](Self::parse), ma il testo lo possiede già chi chiama:
    /// entra nel provider così com'è, senza la copia che la firma presa in
    /// prestito pagherebbe. È la via delle risincronizzazioni, dove il
    /// sorgente è appena uscito da una lettura e non serve a più nessuno.
    pub(crate) fn parse_owned(&self, id: &DocId, source: String) -> Result<DocumentModel> {
        self.parse_source(id, DocumentSource::Text(source))
    }

    /// Legge un documento **nella forma che il suo provider chiede**: testo
    /// decodificato o byte grezzi (§3.4).
    ///
    /// È il **punto unico** in cui `FormatDescriptor::source` viene consultato.
    /// Non è una comodità: finché la scelta stava dentro `parse_from_disk`,
    /// valeva per chi apre un documento e non per chi **indicizza** — che legge
    /// e prende l'impronta in una fase e parsa in un'altra, e quindi non passava
    /// di lì. Lo stesso file aveva due destini a seconda di chi lo leggeva
    /// (§21.8).
    pub(crate) fn source_from_disk(&self, id: &DocId) -> Result<DocumentSource> {
        let ext = extension_of(id).unwrap_or_default();
        let descriptor = self
            .registry
            .descriptor_for_ext(&ext)
            .ok_or_else(|| KernelError::NoProvider(ext.clone()))?;
        if let Some((size, _)) = self.vault.stat(id) {
            within_source_limit(id, size)?;
        }
        Ok(match descriptor.source {
            SourceKind::Text => DocumentSource::Text(self.vault.read(id)?),
            SourceKind::Bytes => DocumentSource::Bytes(self.vault.read_bytes(id)?),
        })
    }

    /// Il testo di un file, per chi lo mostra o lo legge per intero.
    ///
    /// Un documento oltre [`MAX_DOCUMENT_SOURCE_BYTES`] non si legge: aprirlo
    /// darebbe un buffer che nessun salvataggio potrebbe più scrivere. Un file
    /// senza formato resta una lettura e basta.
    pub(crate) fn read_text(&self, id: &DocId) -> Result<String> {
        self.openable(id)?;
        self.vault.read(id)
    }

    /// I byte di un file, per chi lo apre per modificarlo: lo stesso tetto di
    /// [`read_text`](Self::read_text), per lo stesso motivo.
    pub(crate) fn read_bytes_to_open(&self, id: &DocId) -> Result<Vec<u8>> {
        self.openable(id)?;
        self.vault.read_bytes(id)
    }

    /// Rifiuta un documento oltre il tetto senza leggerlo.
    fn openable(&self, id: &DocId) -> Result<()> {
        let ext = extension_of(id).unwrap_or_default();
        if self.registry.descriptor_for_ext(&ext).is_some() {
            if let Some((size, _)) = self.vault.stat(id) {
                within_source_limit(id, size)?;
            }
        }
        Ok(())
    }

    /// Legge e parsa un documento nella forma che il suo provider chiede.
    pub(crate) fn parse_from_disk(&self, id: &DocId) -> Result<DocumentModel> {
        self.parse_source(id, self.source_from_disk(id)?)
    }

    pub(crate) fn parse_source(&self, id: &DocId, source: DocumentSource) -> Result<DocumentModel> {
        self.prepare_parse(id)?.invoke(source)
    }

    pub(crate) fn provider_for(&self, id: &DocId) -> Result<&dyn fub_abi::FormatProvider> {
        let ext = extension_of(id).unwrap_or_default();
        self.registry
            .provider_for_ext(&ext)
            .ok_or(KernelError::NoProvider(ext))
    }

    /// Di che formato è un documento, e che sintassi capirebbe (§4.3).
    ///
    /// Non tocca il disco e non chiede che il documento esista: è una domanda
    /// sull'**estensione**, e il registro dei formati è l'unico che sa
    /// rispondere. `None` = nessun provider la rivendica.
    ///
    /// Le capacità sono quelle **effettive**: quelle del provider, sovrapposte
    /// da quelle che le [`SyntaxRule`](fub_abi::custom::SyntaxRule) registrate gli innestano (§3.1).
    /// L'ordine della sovrapposizione dice chi vince su una chiave condivisa,
    /// ed è il provider: se sa fare `fub:math` per conto suo, il suo dettaglio
    /// è più informativo del semplice «acceso» che una regola può dichiarare.
    /// Descrittore e capacità native sono la fotografia di registrazione: qui
    /// non si richiama codice del provider.
    pub fn format_of(&self, id: &DocId) -> Option<DocumentFormat> {
        let ext = extension_of(id).unwrap_or_default();
        let descriptor = self.registry.descriptor_for_ext(&ext)?.clone();
        let native = self.registry.capabilities_for_ext(&ext)?;
        let grafted = self.syntax.grafted_syntax(&descriptor.id);
        let capabilities = FormatCapabilities {
            syntax: grafted.overlay(&native.syntax),
        };
        Some(DocumentFormat {
            descriptor,
            capabilities,
        })
    }

    /// Le sintassi che questo documento capirebbe, e **come si riconoscono**
    /// quando la forma è dichiarata (§4.4).
    ///
    /// È `format_of` per chi deve **disegnare** invece di parsare. Le due
    /// domande hanno la stessa risposta sui nomi e non sulla forma: le capacità
    /// dicono *cosa so fare*, questa dice *a cosa somiglia*, e la seconda esiste
    /// perché una superficie di scrittura non ha il provider — ha un buffer
    /// sporco che nessuno al di qua del confine conosce
    /// ([0018](../../../docs/decisions/0182-provider-e-porte-generiche.md)).
    ///
    /// L'ordine è quello della **dichiarazione**: prima ciò che il provider sa
    /// fare per conto suo (in ordine di `OptionMap`, cioè di dichiarazione del
    /// provider), poi ciò che le regole innestano, in ordine di applicazione.
    /// Un elenco che cambiasse ordine a ogni chiamata renderebbe il file
    /// generato di `apps/client/` rumoroso senza che niente sia cambiato.
    ///
    /// Chi arriva due volte compare **una**, e vince chi porta il trigger: una
    /// regola che innesta un nome che il provider dichiara già è la stessa
    /// sintassi vista da chi ne conosce la forma, ed è la stessa regola di
    /// precedenza di `format_of` letta al contrario — là il provider vince
    /// perché il suo *dettaglio* è più informativo, qui la regola vince perché
    /// il suo *trigger* lo è.
    ///
    /// # Solo le **accese**
    ///
    /// Si legge `active()` e non `iter()`, cioè la stessa domanda che
    /// [`format_of`](Self::format_of) fa con `enabled`. Finché era `iter()` le
    /// due rispondevano diverso sulla stessa mappa: una sintassi che un provider
    /// dichiara *e spegne* — `.with(nome, false)`, l'unico modo che ha di dire
    /// «questa la conosco e qui non la faccio» — non compariva fra le capacità e
    /// compariva fra le forme, cioè la superficie di scrittura l'avrebbe
    /// decorata e il parse non l'avrebbe letta. Nessun provider di questo repo
    /// la usa, il che è precisamente il motivo per cui la divergenza poteva
    /// restare lì.
    /// Anche questa via legge soltanto metadati congelati e lo snapshot delle
    /// forme: non entra nel provider.
    pub fn syntax_forms(&self, id: &DocId) -> Vec<SyntaxForm> {
        let ext = extension_of(id).unwrap_or_default();
        let Some(descriptor) = self.registry.descriptor_for_ext(&ext) else {
            return Vec::new();
        };
        let Some(capabilities) = self.registry.capabilities_for_ext(&ext) else {
            return Vec::new();
        };
        let snapshot = self.syntax.snapshot();
        let mut out = forms_of(&descriptor.id, capabilities, &snapshot);
        // Le parti scritte in un'altra grammatica (le card di un canvas) si
        // leggono con le forme di quella, innesti compresi: le proprie restano
        // e vincono sul nome.
        let embedded = capabilities
            .syntax
            .as_str(fub_abi::options::source::EMBEDDED_GRAMMAR)
            .filter(|grammar| *grammar != descriptor.id);
        if let Some(grammar) = embedded {
            if let Some(inner) = self.registry.capabilities_for_format(grammar) {
                let known: HashSet<String> = out.iter().map(|form| form.name.clone()).collect();
                out.extend(
                    forms_of(grammar, inner, &snapshot)
                        .into_iter()
                        .filter(|form| !known.contains(&form.name)),
                );
            }
        }
        out
    }

    // --- storage persistente dei plugin ------------------------------------

    /// La radice autorevole dello spazio dati di un plugin.
    pub(crate) fn plugin_data_root(&self, plugin: &str) -> Utf8PathBuf {
        self.vault
            .root()
            .join(FUB_DIR)
            .join(PLUGIN_DATA_DIR)
            .join(plugin)
    }

    /// La radice derivata dello spazio cache di un plugin.
    pub(crate) fn plugin_cache_root(&self, plugin: &str) -> Utf8PathBuf {
        data_root(self.vault.root())
            .join(PLUGIN_DATA_DIR)
            .join(plugin)
    }

    /// Le radici degli spazi dati **che esistono sul disco**, montati o no.
    ///
    /// Il «o no» è la parte che conta (§13.2): un plugin spento oggi non deve
    /// tornare acceso domani con le chiavi di ieri. La migrazione al rename e la
    /// raccolta camminano il disco, non il registro dei montati — chi non c'è
    /// non può accorgersi di niente, ed è esattamente chi ha più bisogno che
    /// qualcun altro se ne accorga per lui.
    ///
    /// Torna le radici leggibili, e il guasto di quelle che non lo sono: chi ne
    /// ricava uno spostamento o una cancellazione deve guardarlo. Una mossa
    /// chiesta dall'utente si rifiuta ([`data_roots`](Self::data_roots)), una
    /// già avvenuta fuori da Fub lo dice e si riprende alla prossima apertura.
    pub(crate) fn plugin_data_roots_and_fault(&self) -> PluginRoots {
        plugin_data_roots(&self.vault)
    }

    /// Le radici degli spazi dati, o il guasto se non si lasciano elencare.
    pub(crate) fn data_roots(&self) -> Result<Vec<Utf8PathBuf>> {
        all_data_roots(&self.vault)
    }
}

fn prepare_parse(
    registry: &FormatRegistry,
    syntax: &SyntaxRegistry,
    id: &DocId,
) -> Result<PreparedParse> {
    let ext = extension_of(id).unwrap_or_default();
    let provider = registry
        .provider_arc_for_ext(&ext)
        .ok_or_else(|| KernelError::NoProvider(ext.clone()))?;
    let descriptor = registry
        .descriptor_for_ext(&ext)
        .cloned()
        .ok_or_else(|| KernelError::NoProvider(ext.clone()))?;
    Ok(PreparedParse {
        id: id.clone(),
        descriptor,
        provider,
        syntax: syntax.clone(),
    })
}

/// Le forme di un formato: le sintassi che il provider dichiara, più quelle
/// che le regole registrate gli innestano.
fn forms_of(
    format: &str,
    capabilities: &fub_abi::format::FormatCapabilities,
    snapshot: &crate::syntax::SyntaxSnapshot,
) -> Vec<SyntaxForm> {
    let grafted = snapshot.forms(format).to_vec();
    // La domanda «è già innestato?» si fa una volta per nome che il
    // provider dichiara: su un insieme, non rescandendo l'elenco.
    let nested: HashSet<&str> = grafted.iter().map(|g| g.name.as_str()).collect();
    let mut out: Vec<SyntaxForm> = capabilities
        .syntax
        .active()
        .filter(|(name, _)| !nested.contains(*name))
        // Ciò che il formato dice del proprio sorgente non ha una forma
        // da decorare.
        .filter(|(name, _)| !fub_abi::options::source::ALL.contains(name))
        .map(|(name, _)| SyntaxForm {
            name: name.to_string(),
            trigger: None,
        })
        .collect();
    out.extend(grafted);
    out
}

fn ensure_model_identity(requested: &DocId, returned: &DocId) -> Result<()> {
    if requested == returned {
        return Ok(());
    }

    Err(KernelError::Format(fub_abi::error::FormatError::Parse(
        format!(
            "format provider returned document id {returned} while parsing requested document {requested}"
        ),
    )))
}

/// L'estensione di un `DocId`, in minuscolo e senza il punto.
pub(crate) fn extension_of(id: &DocId) -> Option<String> {
    extension_in(id.as_str())
}

/// L'estensione dell'ultimo pezzo di un path, minuscola. Un nome che comincia
/// col punto e non ne ha altri (`.md`, `.gitignore`) non ha estensione: è la
/// stessa regola con cui l'anagrafe dà la specie a una voce, e due regole
/// diverse facevano di `.md` una nota finché il vault non si riapriva.
pub(crate) fn extension_in(path: &str) -> Option<String> {
    let name = path.rsplit('/').next().unwrap_or(path);
    match name.rsplit_once('.') {
        Some((stem, ext)) if !stem.is_empty() && !ext.is_empty() => Some(ext.to_lowercase()),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_name_made_only_of_an_extension_has_none() {
        assert_eq!(extension_of(&DocId::new("note/.md")), None);
        assert_eq!(extension_of(&DocId::new("dir.d/LICENSE")), None);
        assert_eq!(extension_of(&DocId::new("a.b/Nota.MD")), Some("md".into()));
    }

    #[test]
    fn parse_rejects_a_model_for_a_different_document() {
        let requested = DocId::new("notes/requested.md");
        let returned = DocId::new("notes/other.md");

        let error = ensure_model_identity(&requested, &returned)
            .expect_err("a provider must not replace the requested document identity");

        match error {
            KernelError::Format(fub_abi::error::FormatError::Parse(message)) => {
                assert!(message.contains(requested.as_str()));
                assert!(message.contains(returned.as_str()));
            }
            other => panic!("unexpected error: {other}"),
        }
    }

    #[test]
    fn parse_accepts_the_requested_document_identity() {
        let requested = DocId::new("notes/requested.md");
        ensure_model_identity(&requested, &requested).unwrap();
    }
}
