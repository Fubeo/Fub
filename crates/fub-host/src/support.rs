//! Supporto all'avvio: demo isolata, diagnostica redatta, recovery della
//! configurazione di macchina e aiuto contestuale su errori tipizzati.
//!
//! Questo modulo e` di OnboardingOwner. `lib.rs`, `session.rs`, `mount.rs` e
//! `settings.rs` restano di Main: qui non si tocca il montaggio, non si
//! dichiara nessuna chiave di impostazione e non si aggiunge nessun comando
//! del registro. Chi monta resta `mount()`; chi apre resta `Host::open`.
//!
//! # Cosa sta qui
//!
//! - **Demo isolata** ([`open_demo`]): una radice sola,
//!   `<config>/demo-vault`, posseduta dall'app. Mai un vault utente: aprire,
//!   chiudere, dimenticare e resettare rifiutano qualunque path fuori da quella
//!   radice. Le modifiche demo si conservano finche' l'utente non chiede reset.
//! - **Avvio senza plugin**: qui sta solo la meta` agnostica ([`LimitedStartup`],
//!   una `StartupSource` che non monta niente e lo dichiara in una sola
//!   diagnosi `Cancelled`). La scelta installato/limitato per la singola
//!   apertura vive in `fub-app/src/support.rs` (`SafeStartupSource`), che puo`
//!   nominare `InstalledPluginManager` senza introdurre una dipendenza nuova in
//!   questo crate. Nessun booleano non consumato: la diagnosi e` letta da
//!   `Host::startup_diagnostics` come ogni altra diagnosi di startup.
//! - **Diagnostica redatta** ([`SupportPreview`]): conteggi e code, mai sorgenti
//!   di note e mai segreti. L'anteprima si mostra prima, l'export chiede un
//!   consenso esplicito ([`ExportConsent`]).
//! - **Recovery della configurazione** ([`config_health`], [`recover_config_file`]):
//!   per i tre file di macchina (`settings.json`, `vaults.json`,
//!   `view-state.json`). Backup prima di ogni scrittura, rifiuto delle versioni
//!   future, mai cancellazione di dati sconosciuti, mai reset automatici.
//! - **Aiuto contestuale** ([`help_for_error`]): la specie dell'errore e non la
//!   sua prosa decide cosa suggerire, perche' la prosa e` localizzata.
//!
//! # Integrazione richiesta a Main (una riga)
//!
//! ```rust,ignore
//! pub mod support; // crates/fub-host/src/lib.rs, in ordine alfabetico dopo `shell`
//! ```
//!
//! Nessuna Cargo change: solo `std`, `camino`, `serde/serde_json`, `fub-abi` e
//! `fub-kernel`, gia` dipendenze di questo crate.

use std::io::{Read, Write};

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::PluginError;

use crate::Host;

mod recovery;

pub use recovery::{
    config_health, recover_config_file, ConfigFileKind, ConfigReport, ConfigStatus, RecoverAction,
    RecoverOutcome,
};

// --- demo isolata -----------------------------------------------------------

/// Il nome della radice demo dentro la cartella di configurazione.
///
/// Sotto `config_dir` per la stessa ragione di `logs/` e `themes/`: l'elenco
/// dei vault non sta in nessun vault, e una demo che viaggiasse con le note
/// sarebbe un vault come gli altri invece di una copia usa-e-getta.
pub const DEMO_DIR_NAME: &str = "demo-vault";

/// Versione delle note seme: se in futuro il contenuto cambia, `ensure_seeded`
/// non sovrascrive le modifiche dell'utente — scrive solo cio` che manca.
const DEMO_SEED_VERSION: u32 = 1;

/// La radice demo per questa installazione, o `None` senza `config_dir`.
///
/// Senza un posto dove scrivere (host in memoria, ambienti senza `HOME`) la
/// demo non esiste: meglio un `Unserved` detto che una cartella scritta dove
/// nessuno l'ha chiesta.
pub fn demo_root(config_dir: Option<&Utf8Path>) -> Option<Utf8PathBuf> {
    config_dir.map(|dir| dir.join(DEMO_DIR_NAME))
}

/// Una nota seme della demo: path relativo alla radice e testo.
struct SeedNote {
    path: &'static str,
    text: &'static str,
}

/// Le note seme, come dati del prodotto.
///
/// Quattro note e una cartella: benvenuto, un collegamento con tag, una lista
/// di cose da fare e una guida breve. Coprono i casi essenziali (link, tag,
/// task, cartella) senza fingere un vault reale pieno.
const SEED_NOTES: &[SeedNote] = &[
    SeedNote {
        path: "Benvenuto.md",
        text: "# Benvenuto nella demo\n\nQuesta e` una copia di prova isolata: cio` che scrivi qui non tocca i tuoi vault.\n\n- Apri `Collegamenti` per vedere un link e un tag.\n- Apri `Da fare` per vedere una lista.\n- Quando hai finito, chiudi la demo e torna ai tuoi vault, oppure azzerala per ricominciare.\n",
    },
    SeedNote {
        path: "Collegamenti.md",
        text: "# Collegamenti\n\nUn link a [[Benvenuto]] e un tag #demo.\n\nI collegamenti e i tag di prova servono a mostrare ricerca e grafo senza i tuoi dati.\n",
    },
    SeedNote {
        path: "Da fare.md",
        text: "# Da fare\n\n- [ ] Aprire un vault proprio\n- [ ] Provare la ricerca qui dentro\n- [x] Capire che la demo non tocca niente di mio\n",
    },
    SeedNote {
        path: "Guide/Scorciatoie.md",
        text: "# Scorciatoie\n\nLa demo ha gli stessi comandi dei tuoi vault: palette, ricerca, grafo.\n\nNiente di cio` che cambi qui esce da questa cartella.\n",
    },
    // Il giro dell'editor (T14): dieci cose da provare, ciascuna un compito da
    // spuntare. Niente finestre che coprono il lavoro: i tasti li dice la riga
    // dei suggerimenti in fondo alla finestra.
    SeedNote {
        path: GIRO_DELL_EDITOR,
        text: "# Il giro dell'editor\n\n\
Dieci cose da provare, qui dentro. Guarda la riga in fondo alla finestra: dice i tasti utili per ciò che stai facendo, e cambia con te. Sul Mac, Ctrl è ⌘.\n\n\
- [ ] Su una riga vuota scrivi «/»: si aprono i blocchi. Esc lo lascia come testo.\n\
- [ ] Scrivi «@» e un nome, o «venerdì»: persone e date.\n\
- [ ] Scegli una parola e premi Ctrl B per il grassetto, Ctrl I per il corsivo.\n\
- [ ] Con una parola scelta, Ctrl K la collega a una nota.\n\
- [ ] Metti il cursore su [[Benvenuto]] e premi Alt Invio: la nota si apre.\n\
- [ ] Premi Esc nel testo: il blocco si seleziona, e con le frecce scegli gli altri.\n\
- [ ] Con un blocco scelto, Ctrl Maiusc ↑ lo sposta su e Ctrl D lo duplica.\n\
- [ ] Spunta questo compito con Ctrl Invio.\n\
- [ ] Su un compito, Tab lo rientra sotto quello di prima.\n\
- [ ] Ctrl O cerca una nota o esegue un comando.\n\n\
La riga si spegne nelle Preferenze, alla voce «Riga dei suggerimenti».\n",
    },
];

/// Il nome della nota del giro dell'editor, nella demo.
const GIRO_DELL_EDITOR: &str = "Il giro dell'editor.md";

/// Crea la radice demo e scrive le note seme che mancano.
///
/// Non sovrascrive mai: una nota che c'e` resta com'e` (sono le modifiche
/// dell'utente finche' non chiede reset). Non tocca nient'altro sul disco.
/// Rifiuta una `config_dir` assente con `Unserved` invece di inventare un path.
pub fn ensure_seeded(config_dir: Option<&Utf8Path>) -> Result<Utf8PathBuf, PluginError> {
    let root = demo_root(config_dir).ok_or_else(|| {
        PluginError::Unserved("demo non disponibile senza una cartella di configurazione".into())
    })?;
    // Un nome gia` occupato da un vault utente non diventa una demo: il
    // marcatore deve precedere qualunque semina o apertura.
    //
    // Da qui si scrive soltanto attraverso la cartella aperta e controllata,
    // con gli stessi controlli dell'installazione: non per nome.
    let unprepared = |and: std::io::Error| {
        PluginError::Io(format!("non riesco a preparare la demo in {root}: {and}").into())
    };
    let dir = match std::fs::symlink_metadata(root.as_std_path()) {
        Ok(_) => own_demo_root(&root)?,
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => {
            std::fs::create_dir(root.as_std_path()).map_err(unprepared)?;
            let dir =
                crate::regular_file::open_dir_nofollow(root.as_std_path()).map_err(unprepared)?;
            mark_demo(&dir, &root)?;
            dir
        }
        Err(and) => {
            return Err(PluginError::Io(
                format!("non riesco a verificare {root}: {and}").into(),
            ))
        }
    };
    let unwritten = |and: std::io::Error| {
        PluginError::Io(format!("non riesco a scrivere la demo in {root}: {and}").into())
    };
    for seed in SEED_NOTES {
        // Al nome della sottocartella c'è altro (un file, un collegamento):
        // vale come una nota che c'è già, e resta com'è.
        if let Some((folder, _)) = seed.path.rsplit_once('/') {
            match dir.create_dir(folder) {
                Ok(()) => {}
                Err(and) if and.kind() == std::io::ErrorKind::AlreadyExists => {
                    if !dir.symlink_metadata(folder).map_err(unprepared)?.is_dir() {
                        continue;
                    }
                }
                Err(and) => return Err(unprepared(and)),
            }
        }
        // «C'è già» lo dice la creazione esclusiva, non un `exists` chiesto
        // prima: quello legge ogni errore — e un collegamento rotto — come
        // un'assenza, e la scrittura che seguiva sovrascriveva la nota
        // dell'utente o, attraverso il collegamento, un file fuori dalla demo.
        let mut file = match create_new_in(&dir, seed.path) {
            Ok(file) => file,
            Err(and) if and.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(and) => return Err(unwritten(and)),
        };
        file.write_all(seed.text.as_bytes()).map_err(unwritten)?;
    }
    Ok(root)
}

/// Crea il file `path` dentro la cartella aperta `dir`, solo se non c'è.
fn create_new_in(dir: &cap_std::fs::Dir, path: &str) -> std::io::Result<cap_std::fs::File> {
    let mut options = cap_std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    dir.open_with(path, &options)
}

/// Il marcatore che dice «questa cartella è la demo di Fub».
const DEMO_MARKER: &str = ".fub-demo.json";

/// I byte del marcatore.
fn demo_marker() -> Vec<u8> {
    serde_json::json!({ "v": DEMO_SEED_VERSION, "seed": "fub-demo" })
        .to_string()
        .into_bytes()
}

/// Segna come demo la cartella aperta `dir`, che non ha ancora un marcatore.
fn mark_demo(dir: &cap_std::fs::Dir, root: &Utf8Path) -> Result<(), PluginError> {
    create_new_in(dir, DEMO_MARKER)
        .and_then(|mut file| file.write_all(&demo_marker()))
        .map_err(|and| {
            PluginError::Io(format!("non riesco a marcare la demo in {root}: {and}").into())
        })
}

/// La cartella della demo, controllata come in [`validate_demo_root`], anche
/// quando la sua creazione o il suo azzeramento si sono fermati prima della
/// fine (disco pieno, arresto): il marcatore che manca si riscrive, o ogni
/// apertura e ogni azzeramento dopo la rifiuterebbero per sempre.
fn own_demo_root(root: &Utf8Path) -> Result<cap_std::fs::Dir, PluginError> {
    validate_demo_root(root).or_else(|refused| {
        let Some(dir) = unfinished_demo(root) else {
            return Err(refused);
        };
        match dir.remove_file(DEMO_MARKER) {
            Err(and) if and.kind() != std::io::ErrorKind::NotFound => return Err(refused),
            _ => mark_demo(&dir, root)?,
        }
        validate_demo_root(root)
    })
}

/// La cartella `root`, se non contiene niente o soltanto un marcatore scritto
/// a metà. Qualunque altra cosa ci sia, la cartella può essere di qualcuno.
fn unfinished_demo(root: &Utf8Path) -> Option<cap_std::fs::Dir> {
    let dir = crate::regular_file::open_dir_nofollow(root.as_std_path()).ok()?;
    for entry in dir.entries().ok()? {
        let entry = entry.ok()?;
        let whole = demo_marker();
        let half = entry.file_name() == DEMO_MARKER
            && entry.file_type().ok()?.is_file()
            && entry.metadata().ok()?.len() < whole.len() as u64
            && whole.starts_with(&dir.read(DEMO_MARKER).ok()?);
        if !half {
            return None;
        }
    }
    Some(dir)
}

/// Il marcatore e la directory devono appartenere davvero alla demo, non a
/// un vault che occupa casualmente lo stesso nome o a un collegamento.
///
/// La cartella si apre **senza seguire** un collegamento al suo posto e il
/// marcatore si legge da quella cartella aperta: torna l'handle, così chi poi
/// la svuota ([`remove_validated_demo`]) tocca la cartella che si è
/// controllata, non quella che il nome indica un istante dopo.
fn validate_demo_root(root: &Utf8Path) -> Result<cap_std::fs::Dir, PluginError> {
    let invalid = || {
        PluginError::BadArgs(
            format!("{root} non sembra una demo di Fub: operazione rifiutata").into(),
        )
    };
    let dir = crate::regular_file::open_dir_nofollow(root.as_std_path()).map_err(|_| invalid())?;
    let marker = DEMO_MARKER;
    let metadata = dir.symlink_metadata(marker).map_err(|_| invalid())?;
    if !metadata.is_file() || metadata.file_type().is_symlink() {
        return Err(invalid());
    }
    let bytes = dir.read(marker).map_err(|_| invalid())?;
    let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|_| invalid())?;
    if value.get("seed").and_then(serde_json::Value::as_str) != Some("fub-demo")
        || value.get("v").and_then(serde_json::Value::as_u64) != Some(u64::from(DEMO_SEED_VERSION))
    {
        return Err(invalid());
    }
    Ok(dir)
}

/// Svuota la demo attraverso la cartella aperta e controllata `dir`, poi toglie
/// per nome la radice `root` rimasta vuota.
///
/// Se fra il controllo e qui qualcuno ha messo un'altra cartella al posto della
/// demo (un vault dell'utente, un collegamento), si svuota comunque soltanto
/// quella controllata, e la `remove_dir` finale per nome non toglie la nuova:
/// una cartella piena o un collegamento non si rimuovono così.
///
/// Il marcatore `.fub-demo.json` se ne va **per ultimo**: se lo svuotamento si
/// ferma a metà (un file bloccato, uno arrivato adesso), la cartella resta
/// riconoscibile come demo e il prossimo azzeramento la finisce, invece di
/// rifiutarla per sempre.
fn remove_validated_demo(dir: cap_std::fs::Dir, root: &Utf8Path) -> std::io::Result<()> {
    for entry in dir.entries()? {
        let entry = entry?;
        let name = entry.file_name();
        if name == DEMO_MARKER {
            continue;
        }
        if entry.file_type()?.is_dir() {
            dir.remove_dir_all(&name)?;
        } else {
            dir.remove_file(&name)?;
        }
    }
    dir.remove_file(DEMO_MARKER)?;
    // Su Windows una cartella con un handle aperto resta in attesa di
    // cancellazione: l'handle si chiude prima.
    drop(dir);
    std::fs::remove_dir(root.as_std_path())
}

/// Apre la demo e la rende corrente, ricordando da dove si viene.
///
/// Sequenza: seme (senza sovrascrivere) poi `Host::open`. L'apertura registra
/// la demo fra i conosciuti come ogni altro vault — e` memoria di recency, non
/// un marchio — ma non scrive mai dentro un vault utente: l'unico path scritto
/// prima dell'apertura e` la radice demo stessa.
pub fn open_demo(host: &Host, config_dir: Option<&Utf8Path>) -> Result<DemoOpened, PluginError> {
    let previous = host.current();
    let root = ensure_seeded(config_dir)?;
    let info = host.open(&root)?;
    Ok(DemoOpened {
        root: info.root,
        previous: previous.map(|p| p.to_string()),
    })
}

/// L'esito di un'apertura demo: dove si e` andati e da dove si veniva.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct DemoOpened {
    /// Radice demo aperta (canonica, come la scrive l'host).
    pub root: String,
    /// Il vault corrente prima della demo, se ce n'era uno.
    pub previous: Option<String>,
}

/// Chiude la demo e torna al vault precedente quando e` ancora aperto.
///
/// Non cancella niente: chiudere e` dimenticare la sessione, non i file. Se il
/// precedente non e` piu` aperto, la demo si chiude e basta — riaprirlo e`
/// compito di chi apre (la shell), non di chi chiude.
pub fn close_demo(
    host: &Host,
    config_dir: &Utf8Path,
    return_to: Option<&Utf8Path>,
) -> Result<Vec<PluginError>, PluginError> {
    let root = demo_root(Some(config_dir)).ok_or_else(|| {
        PluginError::Unserved("demo non disponibile senza una cartella di configurazione".into())
    })?;
    // La chiave e` quella con cui l'host conosce la sessione: se la demo non e`
    // aperta, `close_vault` risponde `NotFound` e lo si dice in chiaro.
    let mut errors = host.close_vault(&root)?;
    if let Some(prev) = return_to {
        match host.set_current(prev) {
            Ok(()) => {}
            Err(PluginError::NotFound(_)) => {
                // Il precedente e` stato chiuso nel frattempo: non e` un errore
                // di questa chiusura, e` uno stato che la shell mostra da se`.
            }
            Err(and) => {
                return Ok({
                    errors.push(and);
                    errors
                })
            }
        }
    }
    Ok(errors)
}

/// Azzera la demo: chiude, dimentica (registro + stato di vista) e ricrea il seme.
///
/// Cancella solo la radice demo: il confronto e` esatto contro
/// `demo_root(config_dir)`, e qualunque altro path e` rifiutato con `BadArgs`
/// prima di toccare il disco. Le modifiche demo si perdono solo qui, cioe`
/// solo su gesto esplicito dell'utente.
pub fn reset_demo(host: &Host, config_dir: &Utf8Path) -> Result<Utf8PathBuf, PluginError> {
    let root = demo_root(Some(config_dir)).ok_or_else(|| {
        PluginError::Unserved("demo non disponibile senza una cartella di configurazione".into())
    })?;
    let owned = match std::fs::symlink_metadata(root.as_std_path()) {
        Ok(_) => Some(own_demo_root(&root)?),
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => None,
        Err(and) => {
            return Err(PluginError::Io(
                format!("non riesco a verificare {root}: {and}").into(),
            ))
        }
    };
    // Chiudere senza fallire se non era aperta: resettare una demo chiusa e`
    // il caso normale dopo un riavvio.
    match host.close_vault(&root) {
        Ok(_) | Err(PluginError::NotFound(_)) => {}
        Err(and) => return Err(and),
    }
    // Nessun altro processo deve avere la demo aperta mentre la si cancella:
    // il lease si prende sulla radice canonica, la stessa che usa l'apertura,
    // prima di dimenticare qualunque cosa, e si tiene fino al nuovo seme.
    let _writer = if owned.is_some() {
        let canonical = std::fs::canonicalize(root.as_std_path())
            .ok()
            .and_then(|path| Utf8PathBuf::from_path_buf(path).ok())
            .unwrap_or_else(|| root.clone());
        Some(host.writer_lease(&canonical)?)
    } else {
        None
    };
    // Dimenticare toglie registro e stato di vista; se la voce non c'era,
    // `forget_vault` riesce comunque (cancella per forme, senza pretendere).
    host.forget_vault(&root)?;
    if let Some(dir) = owned {
        remove_validated_demo(dir, &root).map_err(|and| {
            PluginError::Io(format!("non riesco ad azzerare la demo in {root}: {and}").into())
        })?;
    }
    ensure_seeded(Some(config_dir))
}

// --- avvio senza plugin (meta` agnostica) ------------------------------------

/// Una `StartupSource` che non monta niente e lo dichiara.
///
/// Torna snapshot vuoto con una sola diagnosi `Cancelled` che cita `reason` e
/// quanti montaggi ha saltato (`skipped`). E` la forma agnostica di
/// `InstalledPluginManager::prepare_limited`: il manager la usa con il conto
/// vero delle installazioni, gli host senza manager la usano con zero. La
/// diagnosi resta leggibile da `Host::startup_diagnostics`, quindi la modalita`
/// limitata non e` un flag silenzioso.
pub struct LimitedStartup {
    reason: String,
    skipped: usize,
}

impl LimitedStartup {
    /// Nessun montaggio saltato (host senza sorgente installata).
    pub fn without_installations(reason: impl Into<String>) -> Self {
        Self {
            reason: reason.into(),
            skipped: 0,
        }
    }

    /// Con il conto delle installazioni saltate (lo passa chi le conosce).
    pub fn skipping(reason: impl Into<String>, skipped: usize) -> Self {
        Self {
            reason: reason.into(),
            skipped,
        }
    }
}

/// La diagnosi di un avvio limitato: perché, e quanti componenti restano fuori.
pub fn limited_startup(reason: &str, skipped: usize) -> PluginError {
    PluginError::Cancelled(fub_abi::Text::message(
        "host.wasm.limited_startup",
        vec![
            fub_abi::text::Arg::text("reason", reason),
            fub_abi::text::Arg::text("count", skipped.to_string()),
        ],
    ))
}

impl crate::registry::StartupSource for LimitedStartup {
    fn prepare(&self) -> Result<crate::registry::StartupSnapshot, PluginError> {
        Ok(crate::registry::StartupSnapshot {
            bundles: Vec::new(),
            formats: crate::PreparedFormatSource::empty(),
            diagnostics: vec![limited_startup(&self.reason, self.skipped).into()],
            validity: None,
            lease: None,
        })
    }
}

// --- diagnostica redatta -----------------------------------------------------

/// Versione di schema dell'anteprima di supporto (non e` un formato su disco
/// versionato altrove: sta qui perche' l'export la scrive in un file).
pub const SUPPORT_PREVIEW_VERSION: u32 = 1;

/// Consenso esplicito all'export: senza, l'export rifiuta.
///
/// L'anteprima si mostra sempre prima; il consenso dice di averla vista. Non
/// c'e` un default `true`: un export che parte senza gesto e` precisamente cio`
/// che questa voce esiste per non fare.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct ExportConsent {
    /// L'utente ha visto l'anteprima che sta per esportare.
    pub acknowledged_preview: bool,
    /// Esportare il conto delle righe del log; mai il testo non strutturato.
    pub include_log: bool,
    /// Destinazione scelta dall'utente (fuori dai vault, per non inquinarli).
    pub destination: String,
}

impl ExportConsent {
    /// Il consenso vale solo se l'anteprima e` stata vista e la destinazione
    /// non e` vuota. Il controllo sta qui e non nel comando IPC perche' la
    /// regola e` una sola e vale per ogni chiamante (app, CLI, e2e).
    pub fn check(&self) -> Result<(), PluginError> {
        if !self.acknowledged_preview {
            return Err(PluginError::BadArgs(
                "mostra l'anteprima prima di esportare: il consenso non e` stato dato".into(),
            ));
        }
        if self.destination.trim().is_empty() {
            return Err(PluginError::BadArgs(
                "scegli dove scrivere il rapporto diagnostico".into(),
            ));
        }
        Ok(())
    }
}

/// Diagnostica esportabile: specie e chiave di aiuto, mai il messaggio libero
/// che puo` contenere path, identificatori o segreti restituiti da un plugin.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct DiagnosticSummary {
    pub kind: String,
    pub help: String,
}

fn diagnostic_summary(error: &PluginError) -> DiagnosticSummary {
    let kind = match error {
        PluginError::UnknownCommand(_) => "unknown_command",
        PluginError::UnknownView(_) => "unknown_view",
        PluginError::UnknownJob(_) => "unknown_job",
        PluginError::BadArgs(_) => "bad_args",
        PluginError::PermissionDenied(_) => "permission_denied",
        PluginError::Internal(_) => "internal",
        PluginError::Conflict(_) => "conflict",
        PluginError::Unserved(_) => "unserved",
        PluginError::Cancelled(_) => "cancelled",
        PluginError::NotFound(_) => "not_found",
        PluginError::AlreadyExists(_) => "already_exists",
        PluginError::Io(_) => "io",
    };
    DiagnosticSummary {
        kind: kind.to_string(),
        help: help_for_error(error).key.to_string(),
    }
}

/// Sintesi di un vault aperto: conteggi, mai contenuti.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct VaultSummary {
    pub root: String,
    pub watching: bool,
    pub startup_diagnostics: Vec<DiagnosticSummary>,
}

/// Sintesi di macchina: chiavi e conti, mai valori ne' segreti.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct MachineSummary {
    pub settings_keys: Vec<String>,
    pub known_vaults: usize,
    pub log_path: Option<String>,
}

/// L'anteprima di supporto: cio` che l'export scrivera`, niente di piu`.
///
/// Non contiene sorgenti di note o valori di impostazione. I log non hanno
/// struttura affidabile: si espone soltanto il numero di righe richieste,
/// mai i loro byte. L'utente vede in anteprima cio` che sara` scritto.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct SupportPreview {
    pub v: u32,
    pub at: u64,
    pub fub: String,
    pub vault: Option<VaultSummary>,
    pub machine: MachineSummary,
    pub log_tail: Vec<String>,
    pub note: String,
}

/// Raccoglie l'anteprima di supporto.
///
/// - `vault`: `None` = finestra senza vault (il caso in cui serve di piu`).
/// - `log_lines`: massimo numero di righe da contare (0 = nessuna).
/// - Mai valori delle impostazioni o testo dei log: solo chiavi e conti.
pub fn collect_preview(
    host: &Host,
    vault: Option<&str>,
    config_dir: Option<&Utf8Path>,
    log_lines: usize,
) -> Result<SupportPreview, PluginError> {
    // `vault: None` = la corrente; nessun vault aperto = anteprima di macchina,
    // non un errore (il caso della finestra vuota che chiede aiuto).
    let vault_summary = match host.root(vault) {
        Ok(root) => {
            let diagnostics = host
                .startup_diagnostics(vault)
                .unwrap_or_default()
                .iter()
                .map(diagnostic_summary)
                .collect();
            Some(VaultSummary {
                watching: host.is_watching(vault),
                startup_diagnostics: diagnostics,
                root: root.to_string(),
            })
        }
        Err(_) => None,
    };
    let settings_keys: Vec<String> = host
        .machine_settings()
        .into_iter()
        .map(|entry| entry.spec.key)
        .collect();
    let known_vaults = host.known_vaults().len();
    let (log_tail, log_path) = match config_dir {
        Some(dir) => {
            let path = crate::config::log_path(dir);
            let tail = read_log_tail(&path, log_lines);
            (tail, Some(path.to_string()))
        }
        None => (Vec::new(), None),
    };
    Ok(SupportPreview {
        v: SUPPORT_PREVIEW_VERSION,
        at: fub_kernel::time::now_unix_millis(),
        fub: env!("CARGO_PKG_VERSION").to_string(),
        vault: vault_summary,
        machine: MachineSummary {
            settings_keys,
            known_vaults,
            log_path,
        },
        log_tail,
        note: "Anteprima: conteggi e diagnostica tipizzata, nessun contenuto delle note e nessun segreto."
            .to_string(),
    })
}

/// Conta le righe senza copiare il testo del log nel report.
///
/// Un log libero puo` contenere segreti senza nomi prevedibili: una lista di
/// parole chiave non puo` redigerlo in modo affidabile. L'anteprima conserva
/// soltanto il numero di righe selezionate; la scansione usa memoria limitata.
fn read_log_tail(path: &Utf8Path, max_lines: usize) -> Vec<String> {
    if max_lines == 0 {
        return Vec::new();
    }
    let mut file = match std::fs::File::open(path.as_std_path()) {
        Ok(file) => file,
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => return Vec::new(),
        Err(_) => return vec!["log non leggibile".to_string()],
    };
    let mut buffer = [0_u8; 8192];
    let (mut lines, mut ends_with_newline, mut any_bytes) = (0_usize, false, false);
    loop {
        let count = match file.read(&mut buffer) {
            Ok(0) => break,
            Ok(count) => count,
            Err(_) => return vec!["log non leggibile".to_string()],
        };
        any_bytes = true;
        lines = lines.saturating_add(
            buffer[..count]
                .iter()
                .filter(|&&byte| byte == b'\n')
                .count(),
        );
        ends_with_newline = buffer[count - 1] == b'\n';
    }
    if any_bytes && !ends_with_newline {
        lines = lines.saturating_add(1);
    }
    vec!["riga di log omessa".to_string(); lines.min(max_lines.min(200))]
}

/// Scrive il rapporto fuori dai vault aperti e conosciuti, e fuori dalla
/// demo di questa installazione anche quando non e` aperta. La cartella madre
/// e` canonicalizzata prima del confronto: `..` e symlink non possono
/// riportare il rapporto dentro le note. La regola sta qui, non nel comando
/// IPC, perche' vale per ogni chiamante.
pub fn export_preview(
    host: &Host,
    preview: &SupportPreview,
    consent: &ExportConsent,
) -> Result<String, PluginError> {
    consent.check()?;
    let original = Utf8Path::new(&consent.destination);
    let filename = original
        .file_name()
        .ok_or_else(|| PluginError::BadArgs("destinazione non valida".into()))?;
    let parent = original
        .parent()
        .filter(|p| !p.as_str().is_empty())
        .unwrap_or(Utf8Path::new("."));
    let canonical_parent = std::fs::canonicalize(parent.as_std_path()).map_err(|and| {
        PluginError::NotFound(format!("la cartella {parent} non esiste: {and}").into())
    })?;
    let canonical_parent = Utf8PathBuf::from_path_buf(canonical_parent)
        .map_err(|_| PluginError::BadArgs("percorso non UTF-8".into()))?;
    let dest = canonical_parent.join(filename);
    let demo = demo_root(host.configuration_root()).map(|root| {
        std::fs::canonicalize(root.as_std_path())
            .ok()
            .and_then(|path| Utf8PathBuf::from_path_buf(path).ok())
            .unwrap_or(root)
    });
    for root in host
        .vaults()
        .into_iter()
        .chain(
            host.known_vaults()
                .into_iter()
                .map(|entry| Utf8PathBuf::from(entry.root)),
        )
        .chain(demo)
    {
        if dest.starts_with(&root) {
            return Err(PluginError::BadArgs(
                format!(
                    "scrivi il rapporto fuori dai vault (non dentro {})",
                    crate::vault_path::plain_text(root.as_str())
                )
                .into(),
            ));
        }
    }
    let without_log;
    let exported = if consent.include_log {
        preview
    } else {
        without_log = {
            let mut selected = preview.clone();
            selected.log_tail.clear();
            selected
        };
        &without_log
    };
    let bytes = serde_json::to_vec_pretty(exported)
        .map_err(|and| PluginError::Internal(format!("rapporto: {and}").into()))?;
    write_atomic(&dest, &bytes)?;
    Ok(crate::vault_path::plain_text(dest.as_str()).into_owned())
}

/// Un file temporaneo unico evita di troncare un precedente omonimo. Scrive
/// nella stessa directory e sostituisce il target solo dopo flush su disco.
fn write_atomic(dest: &Utf8Path, bytes: &[u8]) -> Result<(), PluginError> {
    let parent = dest
        .parent()
        .ok_or_else(|| PluginError::BadArgs("destinazione non valida".into()))?;
    let mut tmp = tempfile::NamedTempFile::new_in(parent.as_std_path())
        .map_err(|and| PluginError::Io(format!("non riesco a preparare {dest}: {and}").into()))?;
    tmp.write_all(bytes)
        .and_then(|()| tmp.as_file().sync_all())
        .map_err(|and| PluginError::Io(format!("non riesco a scrivere {dest}: {and}").into()))?;
    tmp.persist(dest.as_std_path())
        .map_err(|and| PluginError::Io(format!("non riesco a pubblicare {dest}: {and}").into()))?;
    Ok(())
}

// --- aiuto contestuale -------------------------------------------------------

/// Quanto pesa il guasto, per chi disegna il tono dell'avviso.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HelpSeverity {
    Info,
    Error,
}

/// Cosa fare dopo aver letto l'aiuto: riprovare, scegliere altro, o riparare.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HelpAction {
    Retry,
    ChooseOther,
    Repair,
    Report,
}

/// Un rimando all'aiuto: la chiave di stringa (IT/EN in `strings.ts` via
/// FrontendIntegration) e non la prosa, perche' la prosa e` localizzata e la
/// specie no.
#[derive(Clone, Copy, Debug, serde::Serialize, serde::Deserialize)]
pub struct HelpRef {
    /// Chiave dell'aiuto (es. `help.io`): la shell la risolve nella lingua.
    pub key: &'static str,
    pub severity: HelpSeverity,
    pub action: HelpAction,
}

/// L'aiuto per un errore tipizzato: la specie decide, la prosa segue.
///
/// Dodici specie, dodici aiuti: esaustivo di proposito come il `match` su
/// `PluginError::message` — una variante nuova non compila finche' non ha il
/// suo aiuto. Le chiavi qui sotto sono il contratto con FrontendIntegration,
/// che le accoglie in `strings.ts` con testi IT/EN.
pub fn help_for_error(error: &PluginError) -> HelpRef {
    match error {
        PluginError::NotFound(_) => HelpRef {
            key: "help.not_found",
            severity: HelpSeverity::Info,
            action: HelpAction::ChooseOther,
        },
        PluginError::AlreadyExists(_) => HelpRef {
            key: "help.already_exists",
            severity: HelpSeverity::Info,
            action: HelpAction::ChooseOther,
        },
        PluginError::Conflict(_) => HelpRef {
            key: "help.conflict",
            severity: HelpSeverity::Error,
            action: HelpAction::Retry,
        },
        PluginError::Io(_) => HelpRef {
            key: "help.io",
            severity: HelpSeverity::Error,
            action: HelpAction::Retry,
        },
        PluginError::PermissionDenied(_) => HelpRef {
            key: "help.permission_denied",
            severity: HelpSeverity::Error,
            action: HelpAction::Repair,
        },
        PluginError::BadArgs(_) => HelpRef {
            key: "help.bad_args",
            severity: HelpSeverity::Info,
            action: HelpAction::ChooseOther,
        },
        PluginError::UnknownCommand(_)
        | PluginError::UnknownView(_)
        | PluginError::UnknownJob(_) => HelpRef {
            key: "help.unknown",
            severity: HelpSeverity::Info,
            action: HelpAction::Report,
        },
        PluginError::Unserved(_) => HelpRef {
            key: "help.unserved",
            severity: HelpSeverity::Info,
            action: HelpAction::Repair,
        },
        PluginError::Cancelled(_) => HelpRef {
            key: "help.cancelled",
            severity: HelpSeverity::Info,
            action: HelpAction::Retry,
        },
        PluginError::Internal(_) => HelpRef {
            key: "help.internal",
            severity: HelpSeverity::Error,
            action: HelpAction::Report,
        },
    }
}

/// Le chiavi di aiuto che FrontendIntegration accoglie in `strings.ts`.
///
/// Dodici chiavi di aiuto piu` le sezioni onboarding/demo/supporto/recupero:
/// l'elenco esaustivo e` nel messaggio a FrontendIntegration e Main.
pub const HELP_KEYS: &[&str] = &[
    "help.not_found",
    "help.already_exists",
    "help.conflict",
    "help.io",
    "help.permission_denied",
    "help.bad_args",
    "help.unknown",
    "help.unserved",
    "help.cancelled",
    "help.internal",
];

/// Quante note seme porta la demo (per l'anteprima e i presidi).
pub fn seed_note_paths() -> Vec<&'static str> {
    SEED_NOTES.iter().map(|s| s.path).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// **La demo ha «Il giro dell'editor»** (T14): una nota con dieci cose da
    /// provare, ognuna un compito da spuntare, scritta dalla semina e lasciata
    /// com'è alla semina dopo.
    #[test]
    fn the_demo_seeds_the_editor_tour_with_ten_things_to_try() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = ensure_seeded(Some(config)).unwrap();
        assert!(seed_note_paths().contains(&GIRO_DELL_EDITOR));

        let path = root.join(GIRO_DELL_EDITOR);
        let text = std::fs::read_to_string(&path).unwrap();
        assert!(text.starts_with("# Il giro dell'editor\n"), "{text}");
        let tries: Vec<&str> = text
            .lines()
            .filter(|line| line.starts_with("- [ ] "))
            .collect();
        assert_eq!(tries.len(), 10, "ten things to try: {tries:?}");
        assert!(
            tries.iter().all(|line| line.len() > "- [ ] ".len() + 10),
            "every try says what to do: {tries:?}"
        );

        // Una nota spuntata dalla persona resta com'è.
        let mine = text.replacen("- [ ] ", "- [x] ", 1);
        std::fs::write(&path, &mine).unwrap();
        ensure_seeded(Some(config)).unwrap();
        assert_eq!(std::fs::read_to_string(&path).unwrap(), mine);
    }

    /// Un nome seme che per `exists` «non c'è» ma è occupato — qui da un
    /// collegamento rotto — non si scrive attraverso: la demo non tocca niente
    /// fuori dalla sua cartella, e una nota che c'è resta com'è.
    #[cfg(unix)]
    #[test]
    fn seeding_does_not_write_through_a_dangling_link() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = ensure_seeded(Some(config)).unwrap();
        let outside = temp.path().join("fuori.md");
        let seed = root.join(SEED_NOTES[0].path);
        std::fs::remove_file(&seed).unwrap();
        std::os::unix::fs::symlink(&outside, &seed).unwrap();

        ensure_seeded(Some(config)).unwrap();

        assert!(
            std::fs::symlink_metadata(&outside).is_err(),
            "seeding wrote through a link, outside the demo"
        );
        assert!(std::fs::symlink_metadata(&seed)
            .unwrap()
            .file_type()
            .is_symlink());
    }

    /// La sottocartella delle note seme si guarda come le note: se al suo nome
    /// c'è altro, lì non si scrive, e la demo si apre lo stesso.
    #[cfg(unix)]
    #[test]
    fn seeding_does_not_write_through_a_linked_folder() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = ensure_seeded(Some(config)).unwrap();
        let outside = temp.path().join("fuori");
        std::fs::create_dir(&outside).unwrap();
        std::fs::remove_dir_all(root.join("Guide")).unwrap();
        std::os::unix::fs::symlink(&outside, root.join("Guide")).unwrap();
        std::fs::remove_file(root.join(SEED_NOTES[0].path)).unwrap();

        ensure_seeded(Some(config)).unwrap();

        assert_eq!(std::fs::read_dir(&outside).unwrap().count(), 0);
        assert!(
            root.join(SEED_NOTES[0].path).is_file(),
            "the rest is seeded"
        );
    }

    /// **Azzerare la demo cancella la cartella controllata, non quella che il
    /// nome indica dopo** (B15 dell'audit). Prima la cancellazione era una
    /// `remove_dir_all` sul nome, dopo il controllo del marcatore: una cartella
    /// dell'utente messa al posto della demo in quella finestra spariva.
    #[test]
    fn resetting_removes_the_checked_demo_and_not_what_took_its_name() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = ensure_seeded(Some(config)).unwrap();
        let checked = validate_demo_root(&root).expect("a seeded demo is valid");

        // Nella finestra la demo va di lato e al suo nome c'è un vault vero.
        let aside = config.join("demo-di-lato");
        std::fs::rename(&root, &aside).unwrap();
        std::fs::create_dir(&root).unwrap();
        std::fs::write(root.join("importante.md"), "da conservare").unwrap();

        assert!(remove_validated_demo(checked, &root).is_err());
        assert_eq!(
            std::fs::read_to_string(root.join("importante.md")).unwrap(),
            "da conservare",
            "the folder that took the demo's name was emptied"
        );
        assert_eq!(
            std::fs::read_dir(&aside).unwrap().count(),
            0,
            "the checked demo is the one emptied"
        );
    }

    /// **Un azzeramento fermato a metà lascia una demo che si può azzerare.**
    /// Il marcatore se ne va per ultimo: se una voce non si toglie, la cartella
    /// resta una demo, non un vault estraneo rifiutato per sempre.
    #[cfg(unix)]
    #[test]
    fn a_reset_stopped_halfway_keeps_the_demo_recognisable() {
        use std::os::unix::fs::PermissionsExt;
        // L'ordine di `entries()` lo decide il filesystem: si prova con
        // cartelle bloccate di nomi diversi, create prima e dopo il marcatore,
        // così che in qualche prova il marcatore venga letto per primo.
        for trial in 0..16 {
            let temp = tempfile::tempdir().unwrap();
            let config = Utf8Path::from_path(temp.path()).unwrap();
            let root = ensure_seeded(Some(config)).unwrap();
            // Una cartella che non si svuota: senza permesso di scrittura il
            // file dentro non si toglie.
            let stuck = root.join(format!("bloccata-{trial}"));
            std::fs::create_dir(&stuck).unwrap();
            std::fs::write(stuck.join("dentro.md"), "x").unwrap();
            std::fs::set_permissions(&stuck, std::fs::Permissions::from_mode(0o555)).unwrap();
            if std::fs::write(stuck.join("prova"), "").is_ok() {
                // Da amministratore i permessi non fermano nulla.
                std::fs::set_permissions(&stuck, std::fs::Permissions::from_mode(0o755)).unwrap();
                return;
            }
            if trial % 2 == 1 {
                let marker = root.join(DEMO_MARKER);
                let bytes = std::fs::read(&marker).unwrap();
                std::fs::remove_file(&marker).unwrap();
                std::fs::write(&marker, bytes).unwrap();
            }

            let checked = validate_demo_root(&root).unwrap();
            let stopped = remove_validated_demo(checked, &root);
            std::fs::set_permissions(&stuck, std::fs::Permissions::from_mode(0o755)).unwrap();

            assert!(stopped.is_err(), "the stuck folder stops the reset");
            assert!(
                root.join(DEMO_MARKER).exists(),
                "trial {trial}: the marker went before the reset was done"
            );
            let again = validate_demo_root(&root).expect("still a demo");
            remove_validated_demo(again, &root).expect("the next reset finishes it");
            assert!(!root.exists());
        }
    }

    /// Una demo rimasta senza marcatore, o col marcatore scritto a metà, si
    /// apre e si azzera: dentro non c'è niente di nessuno.
    #[test]
    fn a_demo_stopped_before_its_marker_is_finished_later() {
        for half in [None, Some(&b""[..]), Some(&demo_marker()[..7])] {
            for reset in [false, true] {
                let temp = tempfile::tempdir().unwrap();
                let config = Utf8Path::from_path(temp.path()).unwrap();
                let root = demo_root(Some(config)).unwrap();
                std::fs::create_dir(&root).unwrap();
                if let Some(bytes) = half {
                    std::fs::write(root.join(DEMO_MARKER), bytes).unwrap();
                }
                if reset {
                    let host = Host::without_watcher().with_config_dir(config);
                    reset_demo(&host, config).unwrap();
                } else {
                    ensure_seeded(Some(config)).unwrap();
                }
                assert!(validate_demo_root(&root).is_ok(), "{half:?}");
                assert!(root.join(SEED_NOTES[0].path).is_file(), "{half:?}");
            }
        }
    }

    /// Accanto al marcatore a metà c'è un file: la cartella può essere di
    /// qualcuno, e resta com'è. Così anche un marcatore con altro dentro.
    #[test]
    fn a_folder_with_anything_else_is_not_an_unfinished_demo() {
        for (name, body) in [("mia.md", "x"), (DEMO_MARKER, "altro")] {
            let temp = tempfile::tempdir().unwrap();
            let config = Utf8Path::from_path(temp.path()).unwrap();
            let root = demo_root(Some(config)).unwrap();
            std::fs::create_dir(&root).unwrap();
            std::fs::write(root.join(DEMO_MARKER), "").unwrap();
            std::fs::write(root.join(name), body).unwrap();
            assert!(ensure_seeded(Some(config)).is_err());
            assert_eq!(std::fs::read_to_string(root.join(name)).unwrap(), body);
        }
    }

    /// Un collegamento al posto della demo non si apre come demo.
    #[cfg(unix)]
    #[test]
    fn a_link_in_place_of_the_demo_is_not_a_demo() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = ensure_seeded(Some(config)).unwrap();
        let real = config.join("demo-vera");
        std::fs::rename(&root, &real).unwrap();
        std::os::unix::fs::symlink(&real, &root).unwrap();
        assert!(matches!(
            validate_demo_root(&root),
            Err(PluginError::BadArgs(_))
        ));
        assert!(real.join(".fub-demo.json").exists());
    }

    #[test]
    fn demo_refuses_unowned_vault_without_changing_session_or_files() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let root = demo_root(Some(config)).unwrap();
        std::fs::create_dir(&root).unwrap();
        let note = root.join("important.md");
        std::fs::write(&note, "contenuto da conservare").unwrap();
        let host = Host::without_watcher().with_config_dir(config);
        // La sessione ha la chiave canonica: su macOS il tempdir passa da `/var`.
        let key = Utf8PathBuf::from(host.open(&root).unwrap().root);
        let known_before = host.known_vaults();
        assert!(ensure_seeded(Some(config)).is_err());
        assert!(reset_demo(&host, config).is_err());
        assert_eq!(host.known_vaults(), known_before);
        assert!(host.vaults().contains(&key));
        assert_eq!(
            std::fs::read_to_string(note).unwrap(),
            "contenuto da conservare"
        );
        assert!(!root.join(".fub-demo.json").exists());
    }

    #[test]
    fn support_export_never_contains_unstructured_log_secrets() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let log = config.join("diagnostic.log");
        std::fs::write(
            &log,
            b"TOKEN=abc123\nAuthorization: Bearer secret\nunlabeled-private-data",
        )
        .unwrap();
        let mut preview = collect_preview(&Host::without_watcher(), None, None, 0).unwrap();
        preview.log_tail = read_log_tail(&log, 200);
        assert_eq!(preview.log_tail.len(), 3);
        let destination = config.join("report.json");
        let consent = ExportConsent {
            acknowledged_preview: true,
            include_log: true,
            destination: destination.to_string(),
        };
        export_preview(&Host::without_watcher(), &preview, &consent).unwrap();
        let exported = std::fs::read_to_string(&destination).unwrap();
        for secret in [
            "abc123",
            "Authorization",
            "secret",
            "unlabeled-private-data",
        ] {
            assert!(!exported.contains(secret), "{secret} leaked");
        }
        let consent = ExportConsent {
            include_log: false,
            ..consent
        };
        export_preview(&Host::without_watcher(), &preview, &consent).unwrap();
        let exported: SupportPreview =
            serde_json::from_slice(&std::fs::read(&destination).unwrap()).unwrap();
        assert!(exported.log_tail.is_empty());
    }

    #[test]
    fn support_diagnostic_keeps_kind_but_drops_free_text() {
        let secret = "Bearer abc123 /home/alice/private";
        let summary = diagnostic_summary(&PluginError::Internal(secret.into()));
        let wire = serde_json::to_string(&summary).unwrap();
        assert_eq!(summary.kind, "internal");
        assert_eq!(summary.help, "help.internal");
        assert!(!wire.contains(secret));
        assert!(!wire.contains("abc123"));
    }

    #[test]
    fn support_report_cannot_enter_closed_vault_through_alias() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let vault = config.join("vault");
        std::fs::create_dir(&vault).unwrap();
        let host = Host::without_watcher().with_config_dir(config);
        host.open(&vault).unwrap();
        host.close_vault(&vault).unwrap();
        let preview = collect_preview(&host, None, None, 0).unwrap();
        let consent = ExportConsent {
            acknowledged_preview: true,
            include_log: false,
            destination: vault.join("report.json").to_string(),
        };
        assert!(export_preview(&host, &preview, &consent).is_err());
        assert!(!vault.join("report.json").exists());
        #[cfg(unix)]
        {
            let alias = config.join("alias");
            std::os::unix::fs::symlink(&vault, &alias).unwrap();
            let consent = ExportConsent {
                destination: alias.join("report.json").to_string(),
                ..consent
            };
            assert!(export_preview(&host, &preview, &consent).is_err());
            assert!(!vault.join("report.json").exists());
        }
    }

    /// La demo di questa installazione e` un vault anche da chiusa: il
    /// rapporto non ci entra, qualunque sia il chiamante (I75).
    #[test]
    fn support_report_stays_out_of_the_closed_demo() {
        let temp = tempfile::tempdir().unwrap();
        let config = Utf8Path::from_path(temp.path()).unwrap();
        let demo = demo_root(Some(config)).unwrap();
        std::fs::create_dir(&demo).unwrap();
        let host = Host::without_watcher().with_config_dir(config);
        let preview = collect_preview(&host, None, None, 0).unwrap();
        let consent = ExportConsent {
            acknowledged_preview: true,
            include_log: false,
            destination: demo.join("report.json").to_string(),
        };
        assert!(matches!(
            export_preview(&host, &preview, &consent),
            Err(PluginError::BadArgs(_))
        ));
        assert!(!demo.join("report.json").exists());
    }

    #[test]
    fn export_consent_is_explicit_or_refused() {
        let no_preview = ExportConsent {
            acknowledged_preview: false,
            include_log: true,
            destination: "/tmp/report.json".to_string(),
        };
        assert!(
            no_preview.check().is_err(),
            "senza anteprima non si esporta"
        );
        let no_dest = ExportConsent {
            acknowledged_preview: true,
            include_log: false,
            destination: "  ".to_string(),
        };
        assert!(
            no_dest.check().is_err(),
            "senza destinazione non si esporta"
        );
        let ok = ExportConsent {
            acknowledged_preview: true,
            include_log: false,
            destination: "/tmp/report.json".to_string(),
        };
        assert!(ok.check().is_ok());
    }
}
