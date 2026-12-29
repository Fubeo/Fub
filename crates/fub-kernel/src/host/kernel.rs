//! [`KernelHost`]: l'host che fa davvero le cose.

use camino::Utf8PathBuf;
use fub_abi::command::{CommandOutcome, InvokeMode, PlannedEdit, Undone};
use fub_abi::edit::{EditReport, EditRequest, Revision, WriteBase};
use fub_abi::format::{DocumentFormat, LinkInsert};
use fub_abi::locale::Locale;
use fub_abi::model::{DocId, DocumentModel, TaskMarker};
use fub_abi::net::{HttpRequest, HttpResponse, LimitedFetchError};
use fub_abi::session::ViewContext;
use fub_abi::settings::SettingValue;
use fub_abi::traits::{
    DataRead, DataWrite, HostCommands, HostEnv, HostEvents, HostNetwork, HostQuery, HostServices,
    IndexQuery, IndexResult, JobId, JobSpec, Page, Paged, RenameReport, SettingsRead,
    SettingsWrite, TransferRead, TrashEntry, VaultRead, VaultStructure, VaultWrite, ViewStateRead,
    ViewStateWrite,
};
use fub_abi::transfer::{
    ExportReport, ExportRequest, ExportTarget, ImportReport, ImportRequest, ImportSource,
    SourceHandle,
};
use fub_abi::{Event, PluginError, Severity};

use crate::error::KernelError;
use crate::transfer::{MemorySink, PLUGIN_EXPORT_LIMIT};
use crate::workspace::{fenced_doc_id, new_doc_id, Workspace};

/// L'[`HostApi`](fub_abi::traits::HostApi) del kernel: chiamate dirette,
/// costo zero.
///
/// È l'unica implementazione che *fa* qualcosa — le altre due leggono di meno
/// ([`ReadHost`](super::ReadHost)) o rifiutano di più
/// ([`Guard`](super::Guard)) — e per questo è anche l'unica che vale la pena
/// scrivere per intero.
pub(crate) struct KernelHost<'a> {
    pub(crate) ws: &'a mut Workspace,
    /// Chi sta usando queste capacità: determina lo spazio dati `data_*`.
    pub(crate) plugin: &'a str,
    /// In che modo sta girando chi ha in mano questo host.
    ///
    /// Serve a due capacità — [`HostCommands::run_command`] e
    /// [`HostServices::run_import`] — ed è ciò che impedisce a una simulazione
    /// di diventare reale invocando qualcuno. Fuori
    /// dal percorso dei comandi (dispatch di un evento, azione di una view,
    /// import) è [`InvokeMode::Apply`], che è la verità: lì non si sta
    /// simulando niente.
    pub(crate) mode: InvokeMode,
    /// L'esemplare di view per conto del quale si sta agendo (§11.2), se ce n'è
    /// uno. Lo timbra il workspace, non lo passa il provider.
    pub(crate) instance: Option<&'a str>,
}

impl KernelHost<'_> {
    /// Path assoluto di un blob: come `Workspace::plugin_data_path`, ma il
    /// nome vuoto non è la radice — è una richiesta malformata.
    fn data_blob(&self, rel: &str) -> Result<Utf8PathBuf, PluginError> {
        if rel.is_empty() {
            return Err(PluginError::BadArgs("nome del blob vuoto".into()));
        }
        self.ws.plugin_authoritative_path(self.plugin, rel)
    }

    fn cache_blob(&self, rel: &str) -> Result<Utf8PathBuf, PluginError> {
        if rel.is_empty() {
            return Err(PluginError::BadArgs("nome della cache vuoto".into()));
        }
        self.ws.plugin_cache_path(self.plugin, rel)
    }

    /// Il secondo cancello della scrittura di un'impostazione (§11.1): il primo
    /// è il permesso e lo applica il [`Guard`](super::Guard), questo è la
    /// chiave e lo applica qui l'unico che ha lo schema davanti.
    fn program_writable(&self, key: &str) -> Result<(), PluginError> {
        match self.ws.setting_is_program_writable(key) {
            Some(true) => Ok(()),
            Some(false) => Err(PluginError::PermissionDenied(
                format!(
                    "setting `{key}` was not declared writable by a \
                 program: the person looking at it is the one who changes it"
                )
                .into(),
            )),
            None => Err(PluginError::BadArgs(
                format!("nobody declared setting `{key}`").into(),
            )),
        }
    }

    /// Può questo plugin raccontare questo evento?
    ///
    /// Un evento è un fatto già accaduto, e chi lo riceve gli crede: la shell
    /// sposta le schede su un `document-renamed`, un indice butta le voci su un
    /// `document-removed`, il centro attività offre di salvare gli artefatti di
    /// un `job-done`. Un plugin racconta soltanto i fatti **suoi**: un
    /// `custom` nel proprio spazio di nomi e un guasto (`trouble`) che ha
    /// avuto. Può anche invitare a ridisegnare una view
    /// (`view-invalidated`), che non afferma niente: chi disegna la richiede a
    /// chi la offre, e un invito di troppo costa un ridisegno. Il resto lo
    /// sa soltanto chi l'ha fatto accadere — il kernel, il watcher, l'host —
    /// e lo dice da sé; il progresso di un job lo timbra l'host del job
    /// (`report_progress`), che l'identità ce l'ha.
    ///
    /// Il core parla con la voce del kernel, come nomina anche nudo
    /// ([`fub_abi::rules::ids::check`]). Un componente WASM non è mai core.
    ///
    /// Il `match` è esaustivo di proposito: una variante nuova non compila
    /// finché qualcuno non ha deciso chi può raccontarla.
    fn may_tell(&self, event: &Event) -> Result<(), String> {
        if self.ws.trust_of(self.plugin) == Some(crate::Trust::Core) {
            return Ok(());
        }
        match event {
            Event::Custom { topic, .. } => self
                .ws
                .owns_name(self.plugin, topic)
                .map_err(|fault| fault.to_string()),
            Event::Trouble { .. } | Event::ViewInvalidated { .. } => Ok(()),
            Event::VaultOpened { .. }
            | Event::DocumentChanged { .. }
            | Event::DocumentRemoved { .. }
            | Event::DocumentRenamed { .. }
            | Event::IndexUpdated
            | Event::JobDone { .. }
            | Event::Overflow { .. }
            | Event::BatchEnded { .. }
            | Event::VaultClosed { .. }
            | Event::JobStarted { .. }
            | Event::JobProgress { .. }
            | Event::SettingChanged { .. }
            | Event::EntryChanged { .. }
            | Event::EntryRemoved { .. }
            | Event::EntryRenamed { .. }
            | Event::TimerFired { .. } => Err(format!(
                "`{:?}` is a fact only the host can tell, not `{}`",
                event.kind(),
                self.plugin
            )),
        }
    }
}

impl VaultRead for KernelHost<'_> {
    fn read_document(&self, id: &DocId) -> Result<String, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws.read_source(&id).map_err(PluginError::from)
    }

    fn read_document_bytes(&self, id: &DocId) -> Result<Vec<u8>, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws.read_source_bytes(&id).map_err(PluginError::from)
    }

    fn document_revision(&self, id: &DocId) -> Result<Revision, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws.document_revision(&id).map_err(PluginError::from)
    }

    fn list_documents(&self, page: Option<Page>) -> Result<Paged<DocId>, PluginError> {
        Ok(self.ws.documents_page(page))
    }

    fn free_name(&self, id: &DocId) -> DocId {
        self.ws.free_name(id)
    }

    fn read_model(&self, id: &DocId) -> Result<DocumentModel, PluginError> {
        // Attorno a una callback staccata il composition root deve usare il
        // proxy che prepara e parsa fuori dalla custodia. Questa resta la via
        // diretta di un Workspace posseduto dal kernel.
        let id = fenced_doc_id(id)?;
        self.ws.read_model(&id).map_err(PluginError::from)
    }

    fn format_of(&self, id: &DocId) -> Option<DocumentFormat> {
        // Nessun recinto da applicare: non si legge niente, e un id che esce dal
        // vault non ha comunque un formato da dichiarare — l'estensione di un
        // path che non nomina un documento è una domanda senza risposta, non un
        // varco.
        self.ws.format_of(id)
    }

    fn format_link(&self, doc: &DocId, link: &LinkInsert) -> Result<Option<String>, PluginError> {
        self.ws.format_link(doc, link)
    }

    fn link_retarget_edits(
        &self,
        from: &DocId,
        to: &DocId,
    ) -> Result<Vec<PlannedEdit>, PluginError> {
        Ok(self
            .ws
            .link_retarget_edits(from, to)?
            .into_iter()
            .map(|(doc, edit)| PlannedEdit::new(doc, edit))
            .collect())
    }

    fn task_state_edit(
        &self,
        doc: &DocId,
        marker: &TaskMarker,
        done: bool,
    ) -> Result<Option<EditRequest>, PluginError> {
        self.ws.task_state_edit(doc, marker, done)
    }

    fn list_trash(&self) -> Result<Vec<TrashEntry>, PluginError> {
        self.ws.list_trash().map_err(PluginError::from)
    }

    fn list_emptiable_trash(&self) -> Result<Vec<TrashEntry>, PluginError> {
        self.ws.list_emptiable_trash().map_err(PluginError::from)
    }
}

impl VaultWrite for KernelHost<'_> {
    fn write_document(
        &mut self,
        id: &DocId,
        source: &str,
        base: WriteBase,
    ) -> Result<Revision, PluginError> {
        // Il recinto del vault, sul confine dei plugin e in un punto solo. Fino
        // alla decisione 0006 l'unico input esterno che diventava un `DocId` arrivava dai
        // comandi IPC, che lo sanitizzano; un `ImportProvider` invece nomina i
        // documenti a partire dal **nome di una sorgente**, cioè da una stringa
        // che l'utente non ha scritto (un'entrata di zip, un campo di JSON).
        // `../../.ssh/authorized_keys` non è un `DocId` fantasma: è una
        // scrittura fuori dal vault.
        let id = fenced_doc_id(id)?;
        self.ws
            .write_document(&id, source, base)
            .map_err(PluginError::from)
    }

    fn write_document_bytes(
        &mut self,
        id: &DocId,
        bytes: &[u8],
        expected: Option<Revision>,
    ) -> Result<Revision, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws
            .write_document_bytes(&id, bytes, expected)
            .map_err(PluginError::from)
    }

    fn apply_edit(&mut self, id: &DocId, request: EditRequest) -> Result<EditReport, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws.apply_edit(&id, request).map_err(PluginError::from)
    }
}

impl VaultStructure for KernelHost<'_> {
    fn create_document(&mut self, id: &DocId, source: &str) -> Result<(), PluginError> {
        // Due letture dello stesso nome, e sono due domande diverse (§15.5): il
        // recinto — sta dentro il vault? — e la portabilità, che vale solo perché
        // qui il nome **nasce**. Un `ImportProvider` che estrae un'entrata di zip
        // chiamata `aux.md` scriverebbe un file che su Windows non esiste, e lo
        // scoprirebbe chi sincronizza.
        let id = fenced_doc_id(id)?;
        let id = new_doc_id(id.as_str()).map_err(PluginError::from)?;
        // Il rifiuto È la capacità: `write_document` sovrascrive, e se questa
        // facesse lo stesso non ci sarebbe motivo di averla.
        if self.ws.is_taken(&id) {
            return Err(PluginError::from(KernelError::AlreadyExists(
                id.to_string(),
            )));
        }
        // `Dictated` per definizione: questa capacità esiste per creare un
        // documento che **non c'è**, e l'ha appena verificato la riga sopra.
        // Non c'è nessuna revisione da cui discendere, e chiederne una qui
        // sarebbe chiedere l'impronta del nulla.
        self.ws
            .write_document(&id, source, WriteBase::Dictated)
            .map_err(PluginError::from)?;
        Ok(())
    }

    fn rename_document(&mut self, from: &DocId, to: &DocId) -> Result<(), PluginError> {
        self.rename_document_reporting(from, to).map(drop)
    }

    fn rename_document_reporting(
        &mut self,
        from: &DocId,
        to: &DocId,
    ) -> Result<RenameReport, PluginError> {
        let from = fenced_doc_id(from)?;
        let to = fenced_doc_id(to)?;
        self.ws
            .rename_document(&from, &to)
            .map_err(PluginError::from)
    }

    fn trash_document(&mut self, id: &DocId) -> Result<DocId, PluginError> {
        let id = fenced_doc_id(id)?;
        self.ws.delete_document(&id).map_err(PluginError::from)
    }

    fn restore_document(&mut self, entry: &DocId, to: Option<DocId>) -> Result<DocId, PluginError> {
        let prepared = self
            .ws
            .prepare_document_restore(entry, to)
            .map_err(PluginError::from)?;
        let completed = prepared.invoke().map_err(PluginError::from)?;
        let pending = self.ws.commit_document_restore_or_rollback(completed)?;
        let pending = pending.invoke_indexes();
        self.ws.finish_document_restore(pending).map_err(|failure| {
            let (error, _) = *failure;
            error
        })
    }

    fn create_folder(&mut self, folder: &str) -> Result<(), PluginError> {
        self.ws
            .create_folder(folder)
            .map(drop)
            .map_err(PluginError::from)
    }

    fn remove_empty_folder(&mut self, folder: &str) -> Result<(), PluginError> {
        self.ws
            .remove_empty_folder(folder)
            .map_err(PluginError::from)
    }

    fn migrate_folder_organization(&mut self, from: &str, to: &str) -> Result<(), PluginError> {
        self.ws
            .migrate_folder_organization(from, to)
            .map_err(PluginError::from)
    }

    fn empty_trash(&mut self) -> Result<u64, PluginError> {
        self.ws
            .empty_trash()
            .map(|n| n as u64)
            .map_err(PluginError::from)
    }
}

impl DataRead for KernelHost<'_> {
    fn data_read(&self, rel: &str) -> Result<Option<Vec<u8>>, PluginError> {
        let path = self.data_blob(rel)?;
        match self.ws.storage().read(&path) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(and) => Err(PluginError::Io(format!("{path}: {and}").into())),
        }
    }

    fn data_list(&self, prefix: &str) -> Result<Vec<String>, PluginError> {
        self.ws
            .prepare_plugin_data_io(self.plugin, prefix)?
            .list_authoritative()
    }

    fn cache_read(&self, path: &str) -> Result<Option<Vec<u8>>, PluginError> {
        let path = self.cache_blob(path)?;
        match self.ws.storage().read(&path) {
            Ok(bytes) => Ok(Some(bytes)),
            Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(None),
            Err(and) => Err(PluginError::Io(format!("{path}: {and}").into())),
        }
    }
}

impl DataWrite for KernelHost<'_> {
    fn data_write(&mut self, path: &str, bytes: &[u8]) -> Result<(), PluginError> {
        let path = self.data_blob(path)?;
        // Le cartelle che mancano le crea il supporto (§15.1): erano create
        // qui, e la stessa riga stava anche dentro `Vault::write`.
        self.ws
            .storage()
            .write(&path, bytes)
            .map(|_| ())
            // Il supporto ha detto di no, e il contratto lo scrive accanto alla
            // variante: `Internal` è «un difetto di chi ha scritto il codice»,
            // questo è «il mondo» — disco pieno, file in uso. Chi riprova ha
            // ragione di farlo, e con `internal` non lo saprebbe (0219).
            .map_err(|and| PluginError::Io(format!("{path}: {and}").into()))
    }

    fn data_remove(&mut self, rel: &str) -> Result<(), PluginError> {
        let path = self.data_blob(rel)?;
        match self.ws.storage().remove(&path) {
            Ok(()) => Ok(()),
            Err(and) if and.kind() == std::io::ErrorKind::NotFound => Ok(()),
            Err(and) => Err(PluginError::Io(format!("{path}: {and}").into())),
        }
    }

    fn cache_write(&mut self, path: &str, bytes: &[u8]) -> Result<(), PluginError> {
        let path = self.cache_blob(path)?;
        self.ws.prepare_plugin_cache_write(self.plugin)?;
        self.ws
            .storage()
            .write(&path, bytes)
            .map(|_| ())
            .map_err(|and| PluginError::Io(format!("{path}: {and}").into()))
    }
}

impl SettingsRead for KernelHost<'_> {
    fn setting(&self, key: &str) -> Result<SettingValue, PluginError> {
        self.ws.setting(key)
    }
}

impl ViewStateRead for KernelHost<'_> {
    fn view_state(&self, key: &str) -> Result<Option<serde_json::Value>, PluginError> {
        Ok(self
            .instance
            .and_then(|instance| self.ws.view_state(self.plugin, instance, key)))
    }
}

impl ViewStateWrite for KernelHost<'_> {
    fn set_view_state(
        &mut self,
        key: &str,
        value: Option<serde_json::Value>,
    ) -> Result<(), PluginError> {
        // Fuori da un esemplare è un **errore** e non un silenzio: leggere a
        // vuoto è il caso normale di chi non ha ancora salvato niente, scrivere
        // nel vuoto è invece qualcuno che crede di ricordare e non ricorderà.
        let instance = self.instance.ok_or_else(|| {
            PluginError::BadArgs(
                "view state belongs to a view instance: no view is being \
                 drawn or served here"
                    .into(),
            )
        })?;
        self.ws
            .set_view_state(self.plugin, instance, key, value)
            .map_err(|and| PluginError::Internal(and.into()))
    }
}

impl SettingsWrite for KernelHost<'_> {
    /// Scrive, **se la chiave si è dichiarata scrivibile da un programma**.
    ///
    /// Il cancello sta qui e non su [`Workspace::set_setting`], ed è la riga che
    /// separa le due autorità: da questo host passano i *programmi* — un
    /// comando, un plugin, una macro — mentre la persona davanti allo schermo
    /// passa dalla shell, che scrive sul workspace. È la stessa distinzione
    /// dell'origine (decisione 0012), applicata alla configurazione: un
    /// componente che potesse allargarsi i permessi da sé non ha permessi, e
    /// «da sé» vuol dire proprio *senza che nessuno abbia cliccato*.
    ///
    /// Il rifiuto nomina la chiave e dice cosa manca: chi scrive un plugin deve
    /// capire in un colpo che la chiave non è sua da toccare, non che ha
    /// sbagliato permesso.
    fn set_setting(&mut self, key: &str, value: SettingValue) -> Result<(), PluginError> {
        self.program_writable(key)?;
        self.ws.set_setting(key, value)
    }

    fn reset_setting(&mut self, key: &str) -> Result<(), PluginError> {
        self.program_writable(key)?;
        self.ws.reset_setting(key)
    }
}

impl HostEnv for KernelHost<'_> {
    fn now_unix_millis(&self) -> u64 {
        self.ws.now_unix_millis()
    }

    fn user_locale(&self) -> Locale {
        self.ws.locale()
    }

    fn random_bytes(&self, n: u32) -> Result<Vec<u8>, PluginError> {
        crate::random::random_bytes(n)
    }

    fn active_context(&self) -> Option<ViewContext> {
        self.ws.active_context()
    }
}

impl HostEvents for KernelHost<'_> {
    /// Emette, **se il topic è suo**.
    ///
    /// I topic degli `Event::Custom` sono uno degli otto spazi di nomi del
    /// §7.4, e l'unico senza un momento di registrazione in cui verificarli:
    /// avevano una convenzione scritta in un commento (`"<plugin-id>/<nome>"`)
    /// e nessuno che la imponesse, quindi un plugin poteva emettere sotto il
    /// nome di un altro e far reagire i suoi handler.
    ///
    /// Un topic altrui **non si emette**. Che il rifiuto sia un guasto e non un
    /// errore è il limite di questa firma — `emit` non ha esito, ed è l'unica
    /// capacità del contratto che non ne ha (vedi `crate::host`). Il canale giusto
    /// dove mandarlo c'è ([decisione 0052](../../../../docs/decisions/0184-eventi-accodati-e-job.md)),
    /// e adesso ci va: un plugin che ruba il topic di un altro è una cosa che
    /// l'utente ha il diritto di sapere — ma **senza** poterla dire a chi ha
    /// emesso, perché la firma non ha esito. Il guasto esce a nome dell'attore
    /// (`self.plugin`, decisione 0012), e il pavimento del log lo raccoglie
    /// comunque ([decisione 0062](../../../../docs/decisions/0184-eventi-accodati-e-job.md)):
    /// ogni guasto lascia una riga, e questo racconta una perdita — un evento
    /// che qualcuno si aspettava di ricevere non è arrivato — quindi apre anche
    /// la porta.
    ///
    /// Vale per i fatti come per i topic: vedi [`Self::may_tell`].
    fn emit(&mut self, event: Event) {
        if let Err(fault) = self.may_tell(&event) {
            tracing::warn!(target: "fub.kernel", "event not emitted: {fault}");
            self.ws.report_trouble(
                Severity::Warning,
                None,
                PluginError::Internal(format!("event not emitted: {fault}").into()),
                None,
            );
            return;
        }
        self.ws.emit_event(event);
    }

    /// Accoda, **se il nome del job è suo**.
    ///
    /// I nomi dei job sono l'ultimo degli otto spazi di nomi del §7.4, e come i
    /// topic non hanno un momento di registrazione: si verificano all'uso. Il
    /// nome non resta dentro il plugin che lo esegue — `JobDone` lo porta sul
    /// bus a nome del kernel, e chi lo ascolta (la shell che offre di salvare
    /// l'esito di `import.transfer`, per esempio) si fida di quel nome. Un
    /// plugin di terze parti che potesse chiamare un proprio job come uno del
    /// core farebbe dire al kernel un fatto falso.
    ///
    /// Qui l'esito c'è, quindi il rifiuto torna a chi ha chiesto: è un argomento
    /// sbagliato, e l'autore lo corregge nominando dentro il proprio id.
    fn spawn_job(&mut self, spec: JobSpec) -> Result<JobId, PluginError> {
        self.ws
            .owns_name(self.plugin, &spec.job)
            .map_err(|fault| PluginError::BadArgs(fault.to_string().into()))?;
        self.ws.enqueue_job(self.plugin, spec)
    }
}

impl HostQuery for KernelHost<'_> {
    fn query_index(&self, query: IndexQuery) -> Result<IndexResult, PluginError> {
        // Stesso dispatch di `Workspace::query_index`: chi ha dichiarato la
        // rotta risponde. Una view vede esattamente ciò che vedrebbe il kernel.
        self.ws.query_index(query)
    }
}

impl HostCommands for KernelHost<'_> {
    fn run_command(
        &mut self,
        command: &str,
        args: serde_json::Value,
    ) -> Result<CommandOutcome, PluginError> {
        // Il modo è quello dell'host, non della chiamata: vedi `mode`.
        self.ws.invoke_command_nested(command, args, self.mode)
    }

    fn undo_last(&mut self) -> Result<Option<Undone>, PluginError> {
        // In simulazione non si annulla: `Guard` lo nega già con la politica
        // `ReadOnly`, e qui c'è la seconda metà della stessa regola per quando
        // l'host gira senza politiche (il core, i banchi). Un annullamento
        // dentro un `dry-run` sarebbe la scala per uscire dalla simulazione, e
        // ci uscirebbe **scrivendo**.
        if self.mode.is_dry_run() {
            return Err(PluginError::PermissionDenied(
                "undo: a simulation does not write".into(),
            ));
        }
        self.ws.undo_last()
    }
}

impl HostNetwork for KernelHost<'_> {
    /// Il kernel non parla con la rete: **delega al filo che chi monta ha
    /// messo**, e se non c'è lo dice.
    ///
    /// I permessi non si controllano qui e non è una dimenticanza: li ha già
    /// applicati il [`Guard`](super::Guard) che sta davanti a questo host,
    /// insieme all'allowlist. Ripeterli qui sarebbe una seconda idea della
    /// stessa regola.
    ///
    /// `Unserved` e non `Internal`: un host senza client di rete non ha
    /// sbagliato niente, e chi riceve la risposta deve poter distinguere «non
    /// c'è modo di chiedere su questo montaggio» da «ho chiesto e si è rotto».
    fn fetch(&self, request: HttpRequest) -> Result<HttpResponse, PluginError> {
        match self.ws.network() {
            Some(client) => client.fetch(request),
            None => Err(no_network_client()),
        }
    }

    /// Il tetto di byte va al filo com'è: senza questo inoltro il default
    /// scaricherebbe tutto e rifiuterebbe dopo.
    fn fetch_limited(
        &self,
        request: HttpRequest,
        cancelled: &std::sync::atomic::AtomicBool,
        max_bytes: u64,
    ) -> Result<HttpResponse, LimitedFetchError> {
        match self.ws.network() {
            Some(client) => client.fetch_limited(request, cancelled, max_bytes),
            None => Err(no_network_client().into()),
        }
    }
}

fn no_network_client() -> PluginError {
    PluginError::Unserved("this host is mounted without a network client".into())
}

impl HostServices for KernelHost<'_> {
    fn call_service(
        &mut self,
        service: &str,
        method: &str,
        args: serde_json::Value,
    ) -> Result<serde_json::Value, PluginError> {
        self.ws.call_service(service, method, args)
    }

    fn export_targets(&self) -> Result<Vec<ExportTarget>, PluginError> {
        Ok(self.ws.export_targets())
    }

    /// I byte tornano nel rapporto, quindi in memoria: col tetto di
    /// [`PLUGIN_EXPORT_LIMIT`].
    fn run_export(&mut self, request: &ExportRequest) -> Result<ExportReport, PluginError> {
        let mut sink = MemorySink::bounded(PLUGIN_EXPORT_LIMIT);
        self.ws.export_to(request, &mut sink)
    }

    fn run_import(
        &mut self,
        source: &ImportSource,
        request: &ImportRequest,
    ) -> Result<ImportReport, PluginError> {
        self.ws.import_in_mode(source, request, self.mode)
    }
}

impl TransferRead for KernelHost<'_> {
    /// Il kernel risolve la chiave e legge; i permessi li ha già applicati il
    /// [`Guard`](super::Guard) che sta davanti, come per ogni altra famiglia.
    ///
    /// Un handle che non è (o non è più) aperto è `BadArgs` e non
    /// `PermissionDenied`: non è una cosa che ti è negata, è una cosa che non
    /// esiste — ed è anche ciò che riceve chi prova a leggere la sorgente di
    /// qualcun altro tirando a indovinare un numero.
    fn read_source(
        &self,
        handle: SourceHandle,
        offset: u64,
        len: u32,
    ) -> Result<Vec<u8>, PluginError> {
        self.ws.read_open_source(handle, offset, len)
    }
}
