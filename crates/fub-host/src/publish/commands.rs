//! Publish commands (P17 automation): `PublishCommands` CommandProvider.
//!
//! No new ABI families: reuses `CommandSpec`/`CommandScope`/`CommandReach`/
//! `ParamKind` exactly. Main registers the built objects; this module only
//! implements them.
//!
//! Invoke is REAL (HTTP via `HostNetwork::fetch` on the real `HostApi`,
//! plugin data-space snapshots for the views), never a stub: DryRun plans
//! without side effects, Apply executes. Endpoint + token come from the same
//! explicit sources as the sync coordinator (env explicit, else
//! `publish.server_url` setting; never implicit loopback here — missing
//! both is `BadArgs`, CLI exit 2). Missing token is `PermissionDenied`
//! (CLI exit 4), mirroring `PublishClientError::MissingCredentials`.
//!
//! `u64`-as-string on the wire for every version/count identity
//! (`version`, `to_version`, `live_version`, `versions`), numbers also
//! accepted on read, garbage = error. Page/asset counts stay numbers.

use super::site::{self, ExportSnapshot};
use fub_abi::command::{
    Args, CommandOutcome, CommandReach, CommandScope, CommandSpec, ParamKind, ParamSpec,
};
use fub_abi::net::{HttpMethod, HttpRequest};
use fub_abi::text::Text;
use fub_abi::traits::HostApi;
use fub_abi::{CommandProvider, PluginError};

/// Provider id (registration namespace).
pub const PUBLISH_COMMANDS_ID: &str = "fub.publish.commands";

/// Command ids (stable: shortcuts, macros and automations name these).
pub const PUBLISH_DRY_RUN: &str = "publish.dry_run";
pub const PUBLISH_COMMIT: &str = "publish.commit";
pub const PUBLISH_UNPUBLISH: &str = "publish.unpublish";
pub const PUBLISH_ROLLBACK: &str = "publish.rollback";
/// I tre gesti sulla nota aperta: segnarla per il sito e prepararne la prova,
/// copiarne l'indirizzo pubblico, aprirla nel sito.
pub const PUBLISH_NOTE: &str = "publish.note";
pub const PUBLISH_NOTE_COPY_URL: &str = "publish.note.copy_url";
pub const PUBLISH_NOTE_OPEN: &str = "publish.note.open";

/// La proprietà con cui una nota chiede di stare nel sito.
const PUBLISH_KEY: &str = "publish";
/// Il comando che la scrive: quello delle proprietà, con le sue regole.
const PROPERTY_SET: &str = "note.property.set";

/// Endpoint setting (mirror of the registered `publish.server_url` key:
/// the name is the contract, not the symbol).
pub const SETTING_SERVER_URL: &str = "publish.server_url";

const PUBLISH_PROTOCOL: &str = super::PUBLISH_PROTOCOL;

/// Composition root for the publish slice (Main-owned wiring): the TRUSTED
/// `state_root` captured once at construction from the composition root
/// (never from env, cwd, JSON payload, or per-call settings). `None` =
/// explicit `MissingConfiguration` on every op, never an invented path.
/// `PublishPlugin` (job body), `PublishRunner` (pass execution) and
/// `PublishCommands` (enqueue-only) all inherit this root.
pub struct PublishBundle {
    state_root: Option<camino::Utf8PathBuf>,
    token: crate::remote::TokenSource,
}

impl PublishBundle {
    /// Definitive constructor (see yield): Main passes the trusted state
    /// root (or `None` when the instance has none); everything below
    /// inherits it. No payload, env, or cwd path is ever honored.
    pub fn new(state_root: Option<camino::Utf8PathBuf>) -> Self {
        Self {
            state_root,
            token: crate::remote::TokenSource::environment(),
        }
    }

    /// Where every pass reads the bearer token; the environment only by
    /// default, the machine's saved token too when Main mounts it.
    pub fn with_token(mut self, token: crate::remote::TokenSource) -> Self {
        self.token = token;
        self
    }

    pub fn commands(&self) -> PublishCommands {
        PublishCommands
    }

    pub fn runner(&self) -> PublishRunner {
        PublishRunner {
            state_root: self.state_root.clone(),
            token: self.token.clone(),
        }
    }

    pub fn plugin(&self) -> PublishPlugin {
        PublishPlugin {
            state_root: self.state_root.clone(),
            token: self.token.clone(),
        }
    }

    pub fn views(&self) -> super::views::PublishViews {
        super::views::PublishViews::default()
    }

    fn manifest_inner(&self) -> fub_abi::PluginManifest {
        crate::remote::networked_manifest("fub.publish", "Publish").speaking(
            crate::settings::CORE_DEFAULT_LOCALE,
            super::views::catalog(),
        )
    }
}

impl crate::registry::Bundle for PublishBundle {
    fn manifest(&self) -> fub_abi::PluginManifest {
        self.manifest_inner()
    }

    fn trust(&self) -> fub_kernel::Trust {
        fub_kernel::Trust::Core
    }

    fn plugin(&self) -> Box<dyn fub_abi::traits::Plugin> {
        Box::new(self.plugin())
    }

    fn register(&self, registrar: &mut crate::registry::Registrar<'_>) -> Vec<String> {
        let mut failures = Vec::new();
        if let Err(error) = registrar.register_view_provider(Box::new(self.views())) {
            failures.push(format!("publish views NOT registered: {error}"));
            return failures;
        }
        if let Err(error) = registrar.register_command_provider(Box::new(self.commands())) {
            failures.push(format!("publish commands NOT registered: {error}"));
        }
        failures
    }
}

/// The command set. Stateless unit struct (`boxed()` builds it; no root
/// needed — invoke only validates site/op params and enqueues `publish.pass`
/// jobs, payload = site_id/op/validated params only, then returns at once).
/// The heavy work (endpoint/token, HTTP, snapshots) runs in [`PublishRunner`]
/// under `run_job`, on the existing `HostApi` — no new ABI families.
pub struct PublishCommands;

impl PublishCommands {
    pub fn boxed() -> Box<dyn CommandProvider> {
        Box::new(Self)
    }
}

/// Job entry point served by the host-side publish runner (`publish.pass`).
pub const PUBLISH_PASS_JOB: &str = "publish.pass";

fn spec(
    id: &str,
    title: &str,
    description: &str,
    scope: CommandScope,
    params: Vec<ParamSpec>,
) -> CommandSpec {
    let mut out = CommandSpec::new(id, Text::key(title)).describing(Text::key(description));
    for param in params {
        out = out.with_param(param);
    }
    out.with_scope(scope)
}

/// Le stringhe dei comandi, aggiunte ai cataloghi del bundle
/// ([`super::views::catalog`]).
pub(crate) fn catalog_rows(
    it: fub_abi::text::StringCatalog,
    en: fub_abi::text::StringCatalog,
) -> (fub_abi::text::StringCatalog, fub_abi::text::StringCatalog) {
    let it = it
        .with("cmd.dry_run", "Pubblicazione: prova")
        .with(
            "cmd.dry_run.desc",
            "Mostra cosa verrebbe pubblicato, senza pubblicare niente.",
        )
        .with("cmd.commit", "Pubblicazione: pubblica")
        .with(
            "cmd.commit.desc",
            "Pubblica il sito com'è nell'ultima prova, tutto insieme.",
        )
        .with("cmd.unpublish", "Pubblicazione: ritira il sito")
        .with(
            "cmd.unpublish.desc",
            "Toglie il sito dalla rete; versioni e registro restano. Non si annulla.",
        )
        .with("cmd.rollback", "Pubblicazione: torna a una versione")
        .with(
            "cmd.rollback.desc",
            "Rimette online una versione pubblicata prima.",
        )
        .with("cmd.note", "Pubblicazione: pubblica questa nota")
        .with(
            "cmd.note.desc",
            "Segna la nota come pubblica e prepara la prova del sito scelto; la pubblicazione vera parte dal pannello «Pubblicazione».",
        )
        .with("cmd.note.copy_url", "Pubblicazione: copia l'indirizzo pubblico")
        .with(
            "cmd.note.copy_url.desc",
            "Copia l'indirizzo della nota nel sito scelto.",
        )
        .with("cmd.note.open", "Pubblicazione: apri nel sito")
        .with("cmd.note.open.desc", "Apre la pagina della nota nel sito scelto.")
        .with("param.doc", "Nota")
        .with("param.site", "Sito")
        .with("param.version", "Versione")
        .with("e.no_note", "Nessuna nota aperta da pubblicare.")
        .with(
            "e.no_site",
            "Nessun sito scelto: sceglilo nel pannello Pubblicazione.",
        )
        .with(
            "e.not_public",
            "La nota non è pubblica: «Pubblica questa nota» la segna come pubblica.",
        )
        .with(
            "e.held",
            "La nota ha private o draft: resta fuori dal sito finché non li togli.",
        )
        .with("e.unsafe_page", "Il path della nota non può diventare una pagina del sito.")
        .with(
            "note.marked",
            "Nota segnata per {site}: la prova è in coda, si pubblica dal pannello.",
        )
        .with(
            "note.preview",
            "La nota è già pubblica: la prova di {site} è in coda, si pubblica dal pannello.",
        )
        .with(
            "note.offline",
            "Il sito {site} non è ancora online: l'indirizzo risponde dopo la prima pubblicazione.",
        )
        .with(
            "dry_run",
            "Prova: il sito {site} si metterebbe in coda, ma non si pubblica niente.",
        )
        .with("queued", "Pubblicazione di {site} in coda.");
    let en = en
        .with("cmd.dry_run", "Publish: dry run")
        .with(
            "cmd.dry_run.desc",
            "Show what would be published, without publishing anything.",
        )
        .with("cmd.commit", "Publish: commit")
        .with(
            "cmd.commit.desc",
            "Publish the site as in the last dry run, all at once.",
        )
        .with("cmd.unpublish", "Publish: unpublish")
        .with(
            "cmd.unpublish.desc",
            "Take the site offline; versions and record stay. Cannot be undone.",
        )
        .with("cmd.rollback", "Publish: rollback")
        .with(
            "cmd.rollback.desc",
            "Put a previously published version back online.",
        )
        .with("cmd.note", "Publish: publish this note")
        .with(
            "cmd.note.desc",
            "Mark the note as public and prepare the chosen site's dry run; the real publishing starts from the \u{201c}Publishing\u{201d} panel.",
        )
        .with("cmd.note.copy_url", "Publish: copy public address")
        .with(
            "cmd.note.copy_url.desc",
            "Copy the note's address on the chosen site.",
        )
        .with("cmd.note.open", "Publish: open on site")
        .with("cmd.note.open.desc", "Open the note's page on the chosen site.")
        .with("param.doc", "Note")
        .with("param.site", "Site")
        .with("param.version", "Version")
        .with("e.no_note", "No open note to publish.")
        .with("e.no_site", "No site chosen: choose one in the Publish panel.")
        .with(
            "e.not_public",
            "The note is not public: \u{201c}Publish this note\u{201d} marks it as public.",
        )
        .with(
            "e.held",
            "The note has private or draft: it stays off the site until you remove them.",
        )
        .with("e.unsafe_page", "The note's path cannot become a site page.")
        .with(
            "note.marked",
            "Note marked for {site}: the dry run is queued, publish from the panel.",
        )
        .with(
            "note.preview",
            "The note is already public: the dry run of {site} is queued, publish from the panel.",
        )
        .with(
            "note.offline",
            "Site {site} is not online yet: the address answers after the first publication.",
        )
        .with(
            "dry_run",
            "Dry run: site {site} would be queued, nothing is published.",
        )
        .with("queued", "Publishing of {site} queued.");
    (it, en)
}

fn site_param() -> ParamSpec {
    ParamSpec::new("site", Text::key("param.site"), ParamKind::Text).required()
}

fn note_param() -> ParamSpec {
    ParamSpec::new("doc", Text::key("param.doc"), ParamKind::Document)
}

/// Il sito, facoltativo: senza, quello scelto nel pannello.
fn chosen_site_param() -> ParamSpec {
    ParamSpec::new("site", Text::key("param.site"), ParamKind::Text)
}

fn version_param() -> ParamSpec {
    // Versions travel as strings (u64-as-string): free text, validated here.
    ParamSpec::new("to_version", Text::key("param.version"), ParamKind::Text).required()
}

impl CommandProvider for PublishCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        vec![
            spec(
                PUBLISH_DRY_RUN,
                "cmd.dry_run",
                "cmd.dry_run.desc",
                CommandScope::read_only(),
                vec![site_param()],
            ),
            spec(
                PUBLISH_COMMIT,
                "cmd.commit",
                "cmd.commit.desc",
                CommandScope::writing(CommandReach::Vault),
                vec![site_param()],
            ),
            spec(
                PUBLISH_UNPUBLISH,
                "cmd.unpublish",
                "cmd.unpublish.desc",
                CommandScope::writing(CommandReach::Vault).irreversible(),
                vec![site_param()],
            ),
            spec(
                PUBLISH_ROLLBACK,
                "cmd.rollback",
                "cmd.rollback.desc",
                CommandScope::writing(CommandReach::Vault),
                vec![site_param(), version_param()],
            ),
            spec(
                PUBLISH_NOTE,
                "cmd.note",
                "cmd.note.desc",
                CommandScope::writing(CommandReach::Document),
                vec![note_param(), chosen_site_param()],
            ),
            spec(
                PUBLISH_NOTE_COPY_URL,
                "cmd.note.copy_url",
                "cmd.note.copy_url.desc",
                CommandScope::read_only(),
                vec![note_param(), chosen_site_param()],
            ),
            spec(
                PUBLISH_NOTE_OPEN,
                "cmd.note.open",
                "cmd.note.open.desc",
                CommandScope::read_only(),
                vec![note_param(), chosen_site_param()],
            ),
        ]
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: fub_abi::command::InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        use fub_abi::traits::JobSpec;
        let map = Args::new(&args);
        let dry = mode.is_dry_run();
        match command {
            PUBLISH_NOTE => return publish_note(&map, dry, host),
            PUBLISH_NOTE_COPY_URL | PUBLISH_NOTE_OPEN => {
                let doc = note_of(&map, host)?;
                let site = chosen_site(&map, host)?;
                let url = note_url(host, &doc, &site)?;
                let (ns, payload) = if command == PUBLISH_NOTE_COPY_URL {
                    (
                        fub_abi::ui::CLIPBOARD_TEXT_NS,
                        serde_json::json!({ "text": url }),
                    )
                } else {
                    (fub_abi::ui::WEB_OPEN_NS, serde_json::json!({ "url": url }))
                };
                // Che l'indirizzo sia negli appunti lo dice la shell; qui
                // soltanto che il sito non risponde ancora.
                let outcome = if site_online(host, &site) {
                    CommandOutcome::done()
                } else {
                    CommandOutcome::notify(Text::message(
                        "note.offline",
                        vec![fub_abi::text::Arg::text("site", site.clone())],
                    ))
                };
                return Ok(
                    outcome.with_effect(fub_abi::command::CommandEffect::Custom {
                        ns: ns.to_string(),
                        payload,
                    }),
                );
            }
            _ => {}
        }
        // Validate everything up front: unknown command, missing site,
        // garbage version — all before any job is queued.
        let (op, site, extra) = match command {
            PUBLISH_DRY_RUN => {
                let site = site_of(&map)?;
                ("dry-run", site, serde_json::json!({}))
            }
            PUBLISH_COMMIT => {
                let site = site_of(&map)?;
                ("commit", site, serde_json::json!({}))
            }
            PUBLISH_UNPUBLISH => {
                let site = site_of(&map)?;
                ("unpublish", site, serde_json::json!({}))
            }
            PUBLISH_ROLLBACK => {
                let site = site_of(&map)?;
                let to_version = version_of(&map)?;
                (
                    "rollback",
                    site,
                    serde_json::json!({ "to_version": to_version }),
                )
            }
            _ => return Err(PluginError::UnknownCommand(command.to_string().into())),
        };
        if dry {
            return Ok(CommandOutcome::notify(Text::message(
                "dry_run",
                vec![fub_abi::text::Arg::text("site", site)],
            )));
        }
        // No state_dir/site path in the payload — only validated site/op
        // params. The runner inherits the TRUSTED root from the bundle.
        host.spawn_job(JobSpec {
            job: PUBLISH_PASS_JOB.to_string(),
            payload: serde_json::json!({
                "site_id": site,
                "op": op,
                "extra": extra,
            }),
        })?;
        Ok(CommandOutcome::notify(Text::message(
            "queued",
            vec![fub_abi::text::Arg::text("site", site)],
        )))
    }
}

/// La nota: quella dell'argomento, o quella aperta.
///
/// Scritta per nome vale fra le sole note con un frontmatter: è lì che la
/// pubblicazione scrive `publish: true`.
fn note_of(args: &Args, host: &dyn HostApi) -> Result<fub_abi::model::DocId, PluginError> {
    let with_frontmatter = |doc: &fub_abi::model::DocId| {
        host.format_of(doc).is_some_and(|format| {
            format
                .capabilities
                .supports(fub_abi::options::syntax::FRONTMATTER)
        })
    };
    args.named_document("doc", host, with_frontmatter, crate::doc_names::KEYS)?
        .or_else(|| host.active_context().and_then(|context| context.doc))
        .ok_or_else(|| PluginError::BadArgs(Text::key("e.no_note")))
}

/// Il sito: quello dell'argomento, o quello scelto nel pannello.
fn chosen_site(args: &Args, host: &dyn HostApi) -> Result<String, PluginError> {
    if args
        .text("site")
        .is_some_and(|site| !site.trim().is_empty())
    {
        return site_of(args);
    }
    host.view_state(super::views::SELECTED_SITE)
        .ok()
        .flatten()
        .and_then(|value| value.as_str().map(str::to_string))
        .filter(|site| site::valid_site_id(site))
        .ok_or_else(|| PluginError::BadArgs(Text::key("e.no_site")))
}

/// Il frontmatter della nota, se il suo formato ne ha uno.
fn opt_in_of(host: &dyn HostApi, doc: &fub_abi::model::DocId) -> Result<site::OptIn, PluginError> {
    let frontmatter = host.format_of(doc).is_some_and(|format| {
        format
            .capabilities
            .supports(fub_abi::options::syntax::FRONTMATTER)
    });
    if !frontmatter {
        return Err(PluginError::BadArgs(Text::key("e.unsafe_page")));
    }
    Ok(site::opt_in(&host.read_model(doc)?.frontmatter.0))
}

/// L'indirizzo della nota nel sito: il servizio serve ogni sito sotto
/// `/s/<sito>/`, e la pagina ha il path che le dà l'export.
fn note_url(
    host: &dyn HostApi,
    doc: &fub_abi::model::DocId,
    site_id: &str,
) -> Result<String, PluginError> {
    match opt_in_of(host, doc)? {
        site::OptIn::Asked => {}
        site::OptIn::Held => return Err(PluginError::BadArgs(Text::key("e.held"))),
        site::OptIn::Not => return Err(PluginError::BadArgs(Text::key("e.not_public"))),
    }
    let page = site::doc_path(&doc.0);
    if !site::publishable_page(&page) {
        return Err(PluginError::BadArgs(Text::key("e.unsafe_page")));
    }
    // `endpoint` passa da `validate_base_url`, che toglie già la `/` finale.
    let base = endpoint(host)?;
    Ok(format!(
        "{base}/s/{site_id}/{}",
        fub_abi::rules::path::percent_encode_path(&page)
    ))
}

/// Se il registro locale del sito ha una versione online.
fn site_online(host: &dyn HostApi, site_id: &str) -> bool {
    host.data_read(&format!("sites/{site_id}/record.json"))
        .ok()
        .flatten()
        .and_then(|bytes| serde_json::from_slice::<super::views::SiteView>(&bytes).ok())
        .is_some_and(|record| record.live_version.is_some())
}

/// «Pubblica questa nota»: la segna con `publish: true`, se non lo è, e mette
/// in coda la prova del sito. Pubblicare resta un gesto del pannello, dopo la
/// prova: niente arriva in rete senza essere stato visto.
fn publish_note(
    args: &Args,
    dry: bool,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    use fub_abi::traits::JobSpec;
    let doc = note_of(args, host)?;
    let site = chosen_site(args, host)?;
    let state = opt_in_of(host, &doc)?;
    if state == site::OptIn::Held {
        return Err(PluginError::BadArgs(Text::key("e.held")));
    }
    if !site::publishable_page(&site::doc_path(&doc.0)) {
        return Err(PluginError::BadArgs(Text::key("e.unsafe_page")));
    }
    let key = if state == site::OptIn::Asked {
        "note.preview"
    } else {
        "note.marked"
    };
    let notify = Text::message(key, vec![fub_abi::text::Arg::text("site", site.clone())]);
    if dry {
        return Ok(CommandOutcome::notify(notify));
    }
    let mut undo = None;
    if state == site::OptIn::Not {
        let written = host.run_command(
            PROPERTY_SET,
            serde_json::json!({ "doc": doc.0, "key": PUBLISH_KEY, "value": "true" }),
        )?;
        undo = written.undo;
    }
    host.spawn_job(JobSpec {
        job: PUBLISH_PASS_JOB.to_string(),
        payload: serde_json::json!({ "site_id": site, "op": "dry-run", "extra": {} }),
    })?;
    let mut outcome = CommandOutcome::notify(notify);
    outcome.undo = undo;
    Ok(outcome)
}

fn site_of(args: &Args) -> Result<String, PluginError> {
    let site = args.text("site").map(str::trim).unwrap_or("");
    if !site::valid_site_id(site) {
        return Err(PluginError::BadArgs(
            "site must be 1-64 lowercase letters, digits, - or _".into(),
        ));
    }
    Ok(site.to_string())
}

fn version_of(args: &Args) -> Result<String, PluginError> {
    let raw = args
        .text("to_version")
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .ok_or_else(|| PluginError::BadArgs("rollback needs to_version".into()))?;
    // u64-as-string: digits only, no sign, no decimals; numbers accepted by
    // callers arrive here as text already (spec kind is Text).
    if !raw.bytes().all(|b| b.is_ascii_digit()) {
        return Err(PluginError::BadArgs("to_version must be a u64".into()));
    }
    raw.parse::<u64>()
        .map(|_| raw.to_string())
        .map_err(|_| PluginError::BadArgs("to_version must be a u64".into()))
}

// ---------------------------------------------------------------------------
// Host-side runner + plugin: `publish.pass` job body on the existing `HostApi`.
// Both inherit the TRUSTED root from `PublishBundle` — never payload/env/cwd.
// ---------------------------------------------------------------------------

/// Host-side runner owning the `publish.pass` job body. Inherits the TRUSTED
/// root from [`PublishBundle::runner`]; constructed per use, never from JSON.
pub struct PublishRunner {
    state_root: Option<camino::Utf8PathBuf>,
    token: crate::remote::TokenSource,
}

/// Job-body plugin owning `publish.pass` for the job dispatcher. Inherits
/// the TRUSTED root from [`PublishBundle::plugin`]; `run_job` delegates to
/// a bundle-rooted [`PublishRunner`]. Main registers this, not a bare runner.
pub struct PublishPlugin {
    state_root: Option<camino::Utf8PathBuf>,
    token: crate::remote::TokenSource,
}

impl PublishPlugin {
    /// Bundle-side constructor (see [`PublishBundle::plugin`]).
    pub fn new(state_root: Option<camino::Utf8PathBuf>) -> Self {
        Self {
            state_root,
            token: crate::remote::TokenSource::environment(),
        }
    }

    pub fn job_name() -> &'static str {
        PUBLISH_PASS_JOB
    }

    /// `Plugin::run_job` body: payload `{site_id, op, extra}` only.
    pub fn run_job(
        &self,
        job: &str,
        payload: serde_json::Value,
        host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        if job != PUBLISH_PASS_JOB {
            return Err(PluginError::UnknownJob(job.to_string().into()));
        }
        PublishRunner {
            state_root: self.state_root.clone(),
            token: self.token.clone(),
        }
        .run_job(&payload, host)
    }
}

impl fub_abi::traits::Plugin for PublishPlugin {
    fn manifest(&self) -> fub_abi::PluginManifest {
        crate::remote::networked_manifest("fub.publish", "Publish").speaking(
            crate::settings::CORE_DEFAULT_LOCALE,
            super::views::catalog(),
        )
    }

    fn activate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn deactivate(&mut self, _host: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn run_job(
        &self,
        job: &str,
        payload: serde_json::Value,
        host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        PublishPlugin::run_job(self, job, payload, host)
    }
}

impl PublishRunner {
    /// Bundle-side constructor (see [`PublishBundle::runner`]). `None` root
    /// = every op fails `MissingConfiguration` explicitly, never cwd.
    pub fn new(state_root: Option<camino::Utf8PathBuf>) -> Self {
        Self {
            state_root,
            token: crate::remote::TokenSource::environment(),
        }
    }

    fn require_root(&self) -> Result<&camino::Utf8PathBuf, PluginError> {
        self.state_root
            .as_ref()
            .ok_or_else(|| PluginError::BadArgs("publish not configured".into()))
    }

    /// Job body for `publish.pass`: `{site_id, op, extra}` only — validated
    /// site/op params, never paths. The TRUSTED root comes from `self`
    /// (bundle-inherited); `None` = explicit `BadArgs`, never env/cwd.
    /// Runs the real HTTP pass on the job `HostApi` (fetch, snapshots),
    /// never in the sync command path.
    pub fn run_job(
        &self,
        payload: &serde_json::Value,
        host: &mut dyn HostApi,
    ) -> Result<serde_json::Value, PluginError> {
        let _root = self.require_root()?;
        let site = payload
            .get("site_id")
            .and_then(|v| v.as_str())
            .filter(|s| site::valid_site_id(s))
            .ok_or_else(|| PluginError::BadArgs("publish.pass needs valid site_id".into()))?;
        let op = payload.get("op").and_then(|v| v.as_str()).unwrap_or("");
        let extra = payload
            .get("extra")
            .cloned()
            .unwrap_or(serde_json::json!({}));
        let outcome = match op {
            "dry-run" => {
                let preview = dry_run_live(host, &self.token, site)?;
                persist_dry_run(host, site, &preview)?;
                // La prova rimette in pari anche ciò che il pannello sa del
                // sito; un sito mai pubblicato, o la rete che cade, non la
                // guasta.
                let _ = refresh_record(host, &self.token, site);
                let diff = &preview.plan.diff;
                format!(
                    "dry run {site}: + [{}], ~ [{}], = [{}], - [{}]; {} private excluded; warnings: [{}]",
                    diff.added.join(", "), diff.modified.join(", "),
                    diff.unchanged.join(", "), diff.removed.join(", "),
                    preview.plan.excluded_private.len(), preview.plan.warnings.join("; ")
                )
            }
            "commit" => {
                let version = commit_live(host, &self.token, site)?;
                format!("published {site} v{version}")
            }
            "unpublish" => {
                unpublish_live(host, &self.token, site)?;
                format!("unpublished {site} (versions kept)")
            }
            "rollback" => {
                let to_version = extra
                    .get("to_version")
                    .and_then(|v| v.as_str())
                    .and_then(|raw| raw.parse::<u64>().ok())
                    .ok_or_else(|| {
                        PluginError::BadArgs("rollback needs a u64 to_version".into())
                    })?;
                rollback_live(host, &self.token, site, to_version)?;
                format!("rolled back {site} to v{to_version}")
            }
            _ => return Err(PluginError::UnknownJob(op.to_string().into())),
        };
        Ok(serde_json::json!({ "ok": true, "message": outcome }))
    }
}

/// Endpoint: explicit env wins, else the `publish.server_url` setting.
/// Both empty = BadArgs (CLI exit 2), never implicit loopback.
fn endpoint(host: &dyn HostApi) -> Result<String, PluginError> {
    let configured = std::env::var("FUB_SERVICES_URL")
        .ok()
        .filter(|url| !url.trim().is_empty())
        .or_else(|| {
            host.setting(SETTING_SERVER_URL)
                .ok()
                .map(|value| setting_text(&value))
        })
        .filter(|url| !url.trim().is_empty())
        .ok_or_else(|| PluginError::BadArgs("publish not configured".into()))?;
    crate::remote::validate_base_url(&configured).map_err(|_| {
        PluginError::BadArgs(
            "invalid publish endpoint (HTTPS or explicit loopback HTTP required)".into(),
        )
    })
}

fn setting_text(value: &fub_abi::settings::SettingValue) -> String {
    use fub_abi::settings::SettingValue;
    match value {
        SettingValue::Text(s) => s.clone(),
        _ => String::new(),
    }
}

/// Token: env-file/stdin discipline, then the machine's saved token, same
/// as the sync coordinator. Absent = PermissionDenied (CLI exit 4), never an
/// anonymous call.
fn bearer(token: &crate::remote::TokenSource) -> Result<String, PluginError> {
    token
        .load()
        .filter(|t| !t.trim().is_empty())
        .ok_or_else(|| PluginError::PermissionDenied("missing credentials".into()))
}

fn post(
    host: &dyn HostApi,
    token: &crate::remote::TokenSource,
    path: &str,
    payload: &serde_json::Value,
) -> Result<serde_json::Value, PluginError> {
    let base = endpoint(host)?;
    let bearer = bearer(token)?;
    let body = serde_json::to_vec(payload)
        .map_err(|e| PluginError::Internal(format!("publish encode: {e}").into()))?;
    let response = host.fetch(HttpRequest {
        url: format!("{base}{path}"),
        method: HttpMethod::Post,
        headers: vec![
            fub_abi::net::HttpHeader::new("content-type", "application/json"),
            fub_abi::net::HttpHeader::new("authorization", format!("Bearer {bearer}")),
        ],
        body: Some(body),
    })?;
    if !(200..300).contains(&response.status) {
        return Err(match response.status {
            401 | 403 | 429 => PluginError::PermissionDenied(
                format!("publish {} -> {}", path, response.status).into(),
            ),
            404 => PluginError::NotFound(format!("publish {} -> {}", path, response.status).into()),
            409 => PluginError::Conflict(format!("publish {} -> {}", path, response.status).into()),
            _ => PluginError::Io(format!("publish {} -> {}", path, response.status).into()),
        });
    }
    serde_json::from_slice(&response.body)
        .map_err(|e| PluginError::Internal(format!("publish {path}: invalid json: {e}").into()))
}

fn get(
    host: &dyn HostApi,
    token: &crate::remote::TokenSource,
    path: &str,
) -> Result<serde_json::Value, PluginError> {
    let base = endpoint(host)?;
    let bearer = bearer(token)?;
    let response = host.fetch(HttpRequest {
        url: format!("{base}{path}"),
        method: HttpMethod::Get,
        headers: vec![fub_abi::net::HttpHeader::new(
            "authorization",
            format!("Bearer {bearer}"),
        )],
        body: None,
    })?;
    if !(200..300).contains(&response.status) {
        return Err(match response.status {
            401 | 403 | 429 => PluginError::PermissionDenied(
                format!("publish /v1/publish/status -> {}", response.status).into(),
            ),
            404 => PluginError::NotFound(
                format!("publish /v1/publish/status -> {}", response.status).into(),
            ),
            _ => {
                PluginError::Io(format!("publish /v1/publish/status -> {}", response.status).into())
            }
        });
    }
    serde_json::from_slice(&response.body).map_err(|e| {
        PluginError::Internal(format!("publish /v1/publish/status: invalid json: {e}").into())
    })
}

/// The preview and its exact rendered bytes are one derived cache record:
/// a dry-run never modifies authoritative site or vault data.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
struct PreviewSnapshot {
    plan: DryRunPlan,
    export: ExportSnapshot,
}

/// Quello che il pannello mostra di una prova, senza il corpo delle pagine e
/// dei file: si rilegge a ogni ridisegno.
#[derive(serde::Serialize)]
struct PreviewShown<'a> {
    plan: &'a DryRunPlan,
    manifest: &'a site::ClientManifest,
}

#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
struct DryRunPlan {
    would_publish: Vec<String>,
    excluded_private: Vec<String>,
    warnings: Vec<String>,
    diff: site::ManifestDiff,
}

fn dry_run_live(
    host: &dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
) -> Result<PreviewSnapshot, PluginError> {
    let export = site::collect_export(host, site, 1)?;
    let value = post(
        host,
        token,
        "/v1/publish/dry-run",
        &serde_json::json!({
            "protocol": PUBLISH_PROTOCOL,
            "site_id": site,
            "manifest": export.manifest,
            "vault": export.vault,
        }),
    )?;
    let plan: DryRunPlan = serde_json::from_value(value)
        .map_err(|_| PluginError::Internal("publish /v1/publish/dry-run: bad plan body".into()))?;
    let mut excluded: Vec<_> = export
        .vault
        .iter()
        .filter(|doc| doc.excluded)
        .map(|doc| doc.doc_id.clone())
        .collect();
    excluded.sort();
    excluded.dedup();
    if plan.would_publish != export.manifest.allowlist || plan.excluded_private != excluded {
        return Err(PluginError::Internal(
            "publish /v1/publish/dry-run: plan mismatch".into(),
        ));
    }
    Ok(PreviewSnapshot { plan, export })
}

fn persist_dry_run(
    host: &mut dyn HostApi,
    site: &str,
    preview: &PreviewSnapshot,
) -> Result<(), PluginError> {
    let encode_error =
        |e: serde_json::Error| PluginError::Internal(format!("publish plan encode: {e}").into());
    let shown = PreviewShown {
        plan: &preview.plan,
        manifest: &preview.export.manifest,
    };
    let shown = serde_json::to_vec(&shown).map_err(encode_error)?;
    let whole = serde_json::to_vec(preview).map_err(encode_error)?;
    // Prima quello che si vede, poi quello che si pubblica: se il secondo non
    // si scrive, il pannello non offre un sì a un elenco diverso da quello
    // che partirebbe.
    host.cache_write(&format!("sites/{site}/preview.json"), &shown)?;
    host.cache_write(&format!("sites/{site}/export.json"), &whole)
}

fn next_manifest_version(
    host: &dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
) -> Result<u64, PluginError> {
    let status = match get(host, token, &format!("/v1/publish/status?site_id={site}")) {
        Ok(status) => status,
        Err(PluginError::NotFound(_)) => return Ok(1),
        Err(error) => return Err(error),
    };
    if status.get("site_id").and_then(|v| v.as_str()) != Some(site) {
        return Err(PluginError::Internal("publish status site mismatch".into()));
    }
    let versions = status
        .get("versions")
        .and_then(|value| value.as_array())
        .ok_or_else(|| PluginError::Internal("publish status versions missing".into()))?;
    let mut max = 0;
    for version in versions {
        max = max.max(
            wire_version(version)
                .ok_or_else(|| PluginError::Internal("publish status version invalid".into()))?,
        );
    }
    max.checked_add(1)
        .ok_or_else(|| PluginError::Conflict("publish version exhausted".into()))
}

fn commit_live(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
) -> Result<String, PluginError> {
    let bytes = host
        .cache_read(&format!("sites/{site}/export.json"))?
        .ok_or_else(|| PluginError::BadArgs(Text::key("host.publish.needs_preview")))?;
    let preview: PreviewSnapshot = serde_json::from_slice(&bytes)
        .map_err(|_| PluginError::BadArgs("publish preview is invalid".into()))?;
    if preview.export.manifest.site_id != site {
        return Err(PluginError::BadArgs(
            "publish preview belongs to another site".into(),
        ));
    }
    let mut export = site::collect_export(host, site, 1)?;
    if export != preview.export {
        return Err(PluginError::Conflict(Text::key("host.publish.changed")));
    }
    if export.manifest.pages.is_empty() {
        return Err(PluginError::BadArgs(Text::key("host.publish.empty")));
    }
    export.manifest.version = next_manifest_version(host, token, site)?;
    let excluded_private = site::preflight_commit(
        site,
        &export.manifest,
        &export.pages,
        &export.assets,
        &export.vault,
    )
    .map_err(|reason| PluginError::BadArgs(reason.into()))?;
    let requested_version = export.manifest.version;
    let value = post_change(
        host,
        token,
        "/v1/publish/commit",
        &serde_json::json!({
            "protocol": PUBLISH_PROTOCOL,
            "site_id": site,
            "manifest": export.manifest,
            "pages": export.pages,
            "assets": export.assets,
            "excluded_private": excluded_private,
        }),
        site,
    )?;
    let version = value
        .get("version")
        .and_then(wire_version)
        .filter(|version| {
            *version == requested_version
                && value.get("site_id").and_then(|v| v.as_str()) == Some(site)
        })
        .ok_or_else(|| {
            PluginError::Internal("publish /v1/publish/commit: bad version body".into())
        })?;
    let version = version.to_string();
    settle_record(host, token, site, |record| {
        let known = record.versions.contains(&version);
        if !known {
            record.versions.push(version.clone());
        }
        record.live_version = Some(version.clone());
        record.page_count = export.manifest.pages.len();
        record.asset_count = export.manifest.assets.len();
    })?;
    Ok(version)
}

fn unpublish_live(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
) -> Result<(), PluginError> {
    let response = post_change(
        host,
        token,
        "/v1/publish/unpublish",
        &serde_json::json!({ "protocol": PUBLISH_PROTOCOL, "site_id": site }),
        site,
    )?;
    if response.get("site_id").and_then(|v| v.as_str()) != Some(site)
        || response.get("unpublished").and_then(|v| v.as_bool()) != Some(true)
    {
        return Err(PluginError::Internal(
            "publish /v1/publish/unpublish: bad response".into(),
        ));
    }
    settle_record(host, token, site, |record| record.live_version = None)
}

fn rollback_live(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
    to_version: u64,
) -> Result<(), PluginError> {
    let response = post_change(
        host,
        token,
        "/v1/publish/rollback",
        &serde_json::json!({
            "protocol": PUBLISH_PROTOCOL,
            "site_id": site,
            "to_version": to_version.to_string(),
        }),
        site,
    )?;
    if response.get("site_id").and_then(|v| v.as_str()) != Some(site)
        || response.get("version").and_then(wire_version) != Some(to_version)
    {
        return Err(PluginError::Internal(
            "publish /v1/publish/rollback: bad response".into(),
        ));
    }
    settle_record(host, token, site, |record| {
        record.live_version = Some(to_version.to_string());
    })
}

fn wire_version(value: &serde_json::Value) -> Option<u64> {
    value
        .as_str()
        .and_then(|text| {
            (!text.is_empty() && text.bytes().all(|byte| byte.is_ascii_digit()))
                .then(|| text.parse::<u64>().ok())
                .flatten()
        })
        .or_else(|| value.as_u64())
}

/// Un `POST` che cambia ciò che è online. Se la risposta si perde il servizio
/// può averlo fatto lo stesso: il pannello rilegge com'è il sito, e l'errore
/// resta quello del gesto.
fn post_change(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    path: &str,
    payload: &serde_json::Value,
    site: &str,
) -> Result<serde_json::Value, PluginError> {
    let answer = post(host, token, path, payload);
    if matches!(
        answer,
        Err(PluginError::Io(_) | PluginError::Internal(_) | PluginError::Conflict(_))
    ) {
        let _ = refresh_record(host, token, site);
    }
    answer
}

/// Il registro locale dopo un cambio riuscito. La rete può cadere proprio
/// adesso: allora ci si scrive ciò che il servizio ha già confermato, perché
/// il pannello deve offrire il ritiro di un sito che è online.
fn settle_record(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
    confirmed: impl FnOnce(&mut super::views::SiteView),
) -> Result<(), PluginError> {
    if refresh_record(host, token, site).is_ok() {
        return Ok(());
    }
    let path = format!("sites/{site}/record.json");
    let mut record = host
        .data_read(&path)?
        .and_then(|bytes| serde_json::from_slice::<super::views::SiteView>(&bytes).ok())
        .unwrap_or_default();
    record.site_id = site.to_string();
    confirmed(&mut record);
    let bytes = serde_json::to_vec(&record)
        .map_err(|e| PluginError::Internal(format!("publish record encode: {e}").into()))?;
    host.data_write(&path, &bytes)
}

/// Refresh the local record mirror from `GET /v1/publish/status` after every
/// mutation, so the views render fresh data without touching the network.
fn refresh_record(
    host: &mut dyn HostApi,
    token: &crate::remote::TokenSource,
    site: &str,
) -> Result<(), PluginError> {
    let status = get(host, token, &format!("/v1/publish/status?site_id={site}"))?;
    let bad = || PluginError::Internal("publish /v1/publish/status: bad response".into());
    if status.get("site_id").and_then(|v| v.as_str()) != Some(site) {
        return Err(bad());
    }
    let live = match status.get("live_version").ok_or_else(bad)? {
        serde_json::Value::Null => None,
        value => Some(wire_version(value).ok_or_else(bad)?.to_string()),
    };
    let versions = status
        .get("versions")
        .and_then(|v| v.as_array())
        .ok_or_else(bad)?
        .iter()
        .map(|v| wire_version(v).map(|n| n.to_string()).ok_or_else(bad))
        .collect::<Result<Vec<_>, _>>()?;
    let pages = status
        .get("page_count")
        .and_then(|v| v.as_u64())
        .ok_or_else(bad)?;
    let assets = status
        .get("asset_count")
        .and_then(|v| v.as_u64())
        .ok_or_else(bad)?;
    let protected = status
        .get("password_protected")
        .and_then(|v| v.as_bool())
        .ok_or_else(bad)?;
    let record = serde_json::json!({
        "site_id": site,
        "live_version": live,
        "versions": versions,
        "page_count": pages,
        "asset_count": assets,
        "password_protected": protected,
    });
    let bytes = serde_json::to_vec(&record)
        .map_err(|e| PluginError::Internal(format!("publish record encode: {e}").into()))?;
    host.data_write(&format!("sites/{site}/record.json"), &bytes)
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_abi::traits::DataRead;
    use fub_abi::InvokeMode;
    use fub_sdk::testing::MemoryHost;

    fn bundle() -> PublishBundle {
        PublishBundle::new(Some(camino::Utf8PathBuf::from("/tmp/publish-state")))
    }

    #[test]
    fn only_remote_backed_commands_are_registered() {
        let specs = bundle().commands().commands();
        assert_eq!(specs.len(), 7);
        let commit = specs.iter().find(|s| s.id == PUBLISH_COMMIT).unwrap();
        assert!(commit.scope.writes);
        assert!(commit.scope.reversible);
        let unpublish = specs.iter().find(|s| s.id == PUBLISH_UNPUBLISH).unwrap();
        assert!(!unpublish.scope.reversible);
    }

    #[test]
    fn invoke_enqueues_without_network() {
        let commands = bundle().commands();
        let mut host = MemoryHost::new();
        let outcome = commands
            .invoke(
                PUBLISH_DRY_RUN,
                serde_json::json!({ "site": "blog" }),
                InvokeMode::Apply,
                &mut host,
            )
            .unwrap();
        assert!(outcome.notify.is_some());
        // Enqueue only: no HTTP from the command path.
        assert!(host.network_requests().is_empty());
    }

    #[test]
    fn commit_requires_preview_and_never_sends_unreviewed_content() {
        let mut host = MemoryHost::new();
        let error = bundle()
            .runner()
            .run_job(
                &serde_json::json!({ "site_id": "blog", "op": "commit" }),
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(error, PluginError::BadArgs(_)));
        assert!(host.network_requests().is_empty());
    }

    #[test]
    fn dynamic_link_from_public_note_fails_before_network() {
        use fub_abi::format::ParseContext;
        use fub_abi::FormatProvider;
        let source = "---\npublish: true\n---\n[[Private]]";
        let model = fub_format_markdown::MarkdownProvider::new()
            .parse(&source.into(), &ParseContext::obsidian("public.md"))
            .unwrap();
        let mut host = MemoryHost::new()
            .with_document("public.md", source)
            .with_model("public.md", model);
        let error = bundle()
            .runner()
            .run_job(
                &serde_json::json!({ "site_id": "blog", "op": "dry-run" }),
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(error, PluginError::BadArgs(_)));
        assert!(host.network_requests().is_empty());
        assert!(host.cache_read("sites/blog/export.json").unwrap().is_none());
    }

    #[test]
    fn commit_rejects_vault_change_after_preview_before_http() {
        use fub_abi::format::ParseContext;
        use fub_abi::FormatProvider;
        let provider = fub_format_markdown::MarkdownProvider::new();
        let first = "---\npublish: true\n---\n# Public";
        let model = provider
            .parse(&first.into(), &ParseContext::obsidian("public.md"))
            .unwrap();
        let mut host = MemoryHost::new()
            .with_document("public.md", first)
            .with_model("public.md", model);
        let export = site::collect_export(&host, "blog", 1).unwrap();
        persist_dry_run(
            &mut host,
            "blog",
            &PreviewSnapshot {
                plan: DryRunPlan {
                    would_publish: vec!["public.html".into()],
                    excluded_private: vec![],
                    warnings: vec![],
                    diff: site::ManifestDiff {
                        added: vec!["public.html".into()],
                        modified: vec![],
                        unchanged: vec![],
                        removed: vec![],
                    },
                },
                export,
            },
        )
        .unwrap();
        // Il pannello legge un elenco senza il corpo delle pagine.
        let shown = host.cache_read("sites/blog/preview.json").unwrap().unwrap();
        let shown = String::from_utf8(shown).unwrap();
        assert!(shown.contains("public.html"), "{shown}");
        assert!(!shown.contains("<h1"), "{shown}");
        let whole = host.cache_read("sites/blog/export.json").unwrap().unwrap();
        assert!(String::from_utf8(whole).unwrap().contains("<h1"));
        let changed = "---\npublish: true\n---\n# Changed";
        let changed_model = provider
            .parse(&changed.into(), &ParseContext::obsidian("public.md"))
            .unwrap();
        host = host.with_model("public.md", changed_model);
        let error = bundle()
            .runner()
            .run_job(
                &serde_json::json!({ "site_id": "blog", "op": "commit" }),
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(error, PluginError::Conflict(_)));
        assert!(host.network_requests().is_empty());
    }

    #[test]
    fn wire_version_preserves_u64_max_and_rejects_invalid() {
        assert_eq!(
            wire_version(&serde_json::json!("18446744073709551615")),
            Some(u64::MAX)
        );
        assert_eq!(
            wire_version(&serde_json::json!("18446744073709551616")),
            None
        );
        assert_eq!(wire_version(&serde_json::json!("-1")), None);
        assert_eq!(wire_version(&serde_json::json!("1x")), None);
    }

    #[test]
    fn rollback_rejects_garbage_version_before_queue() {
        let commands = bundle().commands();
        let mut host = MemoryHost::new();
        let err = commands
            .invoke(
                PUBLISH_ROLLBACK,
                serde_json::json!({ "site": "blog", "to_version": "1x" }),
                InvokeMode::Apply,
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(err, PluginError::BadArgs(_)));
        assert!(host.network_requests().is_empty());
    }

    #[test]
    fn rootless_bundle_fails_explicitly_never_cwd() {
        let runner = PublishBundle::new(None).runner();
        let mut host = MemoryHost::new();
        let err = runner
            .run_job(
                &serde_json::json!({ "site_id": "blog", "op": "dry-run", "extra": {} }),
                &mut host,
            )
            .unwrap_err();
        assert!(matches!(err, PluginError::BadArgs(_)));
        assert!(host.network_requests().is_empty());
    }

    fn answer(value: serde_json::Value) -> fub_abi::net::HttpResponse {
        fub_abi::net::HttpResponse {
            status: 200,
            headers: vec![],
            body: serde_json::to_vec(&value).unwrap(),
        }
    }

    /// Un servizio configurato, con il token salvato come lo salva `login`.
    fn configured() -> (tempfile::TempDir, crate::remote::TokenSource, MemoryHost) {
        let dir = tempfile::tempdir().unwrap();
        let root = camino::Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
        crate::secret_file::write_owner_only(
            root.join(crate::remote::TOKEN_FILE).as_std_path(),
            "prova",
        )
        .unwrap();
        let host = MemoryHost::new().with_setting(fub_abi::settings::SettingSpec::new(
            SETTING_SERVER_URL,
            "Servizio",
            fub_abi::settings::SettingKind::Text {
                default: "https://publish.example.test".into(),
            },
        ));
        (dir, crate::remote::TokenSource::machine(Some(&root)), host)
    }

    /// Il servizio ha confermato e poi la rete è caduta: il registro dice
    /// online, e il pannello può offrire il ritiro.
    #[test]
    fn a_confirmed_change_is_remembered_when_the_network_drops_after_it() {
        let (_dir, token, host) = configured();
        let mut host = host.with_network_fault("rete caduta");
        settle_record(&mut host, &token, "blog", |record| {
            record.versions.push("3".into());
            record.live_version = Some("3".into());
        })
        .unwrap();
        assert!(site_online(&host, "blog"));
        settle_record(&mut host, &token, "blog", |record| {
            record.live_version = None
        })
        .unwrap();
        assert!(!site_online(&host, "blog"));
    }

    /// La risposta si è persa: l'errore resta, e il pannello rilegge il sito.
    #[test]
    fn a_lost_answer_still_rereads_the_site() {
        let (_dir, token, host) = configured();
        let mut host =
            host.with_network_fault("rete caduta")
                .with_response(answer(serde_json::json!({
                    "site_id": "blog", "live_version": "1", "versions": ["1"],
                    "page_count": 1, "asset_count": 0, "password_protected": false,
                })));
        post_change(
            &mut host,
            &token,
            "/v1/publish/commit",
            &serde_json::json!({}),
            "blog",
        )
        .unwrap_err();
        assert!(site_online(&host, "blog"));
    }

    /// Senza note da pubblicare il rifiuto dice di ritirare il sito.
    #[test]
    fn publishing_nothing_says_to_unpublish() {
        let (_dir, token, mut host) = configured();
        let export = site::collect_export(&host, "blog", 1).unwrap();
        let preview = PreviewSnapshot {
            plan: DryRunPlan {
                would_publish: vec![],
                excluded_private: vec![],
                warnings: vec![],
                diff: site::ManifestDiff {
                    added: vec![],
                    modified: vec![],
                    unchanged: vec![],
                    removed: vec!["public.html".into()],
                },
            },
            export,
        };
        persist_dry_run(&mut host, "blog", &preview).unwrap();
        let error = commit_live(&mut host, &token, "blog").unwrap_err();
        assert!(
            format!("{error:?}").contains("host.publish.empty"),
            "{error:?}"
        );
        assert!(host.network_requests().is_empty());
    }
}
