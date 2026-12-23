//! Output strutturato: gli stessi tipi su stdout, sempre.
//!
//! `ok:true` con `data`, `ok:false` con `kind/message/code`. Formati:
//! text (umano), json, jsonl, tsv, csv, md. Nessun segreto passa di qui:
//! chi chiama redact prima di costruire il valore.

use super::cli::GlobalArgs;
use std::sync::atomic::{AtomicBool, Ordering};

#[derive(Clone, Debug)]
pub struct Failure {
    pub code: i32,
    pub kind: &'static str,
    pub message: String,
}

impl Failure {
    pub fn new(code: i32, kind: &'static str, message: impl Into<String>) -> Self {
        Failure {
            code,
            kind,
            message: message.into(),
        }
    }
    pub fn bad_args(message: impl Into<String>) -> Self {
        Self::new(2, "bad_args", message)
    }
    pub fn local(message: impl Into<String>) -> Self {
        Self::new(1, "local", message)
    }
    pub fn from_plugin(error: &fub_abi::PluginError) -> Self {
        let (code, kind) = match error {
            fub_abi::PluginError::BadArgs(_) => (2, "bad_args"),
            fub_abi::PluginError::UnknownCommand(_)
            | fub_abi::PluginError::UnknownView(_)
            | fub_abi::PluginError::UnknownJob(_) => (2, "bad_args"),
            fub_abi::PluginError::PermissionDenied(_) => (4, "denied"),
            fub_abi::PluginError::NotFound(_) => (1, "not_found"),
            fub_abi::PluginError::Conflict(_) | fub_abi::PluginError::AlreadyExists(_) => {
                (5, "conflict")
            }
            fub_abi::PluginError::Unserved(_) => (3, "unavailable"),
            fub_abi::PluginError::Cancelled(_) => (1, "cancelled"),
            fub_abi::PluginError::Io(_) | fub_abi::PluginError::Internal(_) => (1, "local"),
        };
        Self::new(code, kind, render_error_text(error))
    }
    pub fn from_automation(error: &fub_host::automation::AutomationError) -> Self {
        use fub_host::automation::AutomationKind;
        let (code, kind) = match error.kind() {
            AutomationKind::BadArgs => (2, "bad_args"),
            AutomationKind::Unavailable => (3, "unavailable"),
            AutomationKind::Denied => (4, "denied"),
            AutomationKind::NotFound => (1, "not_found"),
            AutomationKind::Conflict => (5, "conflict"),
        };
        Self::new(code, kind, error.to_string())
    }
}

/// Testo leggibile di un PluginError: Literal com'è, Message con chiave+argomenti.
pub fn render_error_text(error: &fub_abi::PluginError) -> String {
    error.to_string()
}

pub fn render_text_value(text: &fub_abi::Text) -> String {
    match text {
        fub_abi::Text::Literal(s) => s.clone(),
        fub_abi::Text::Message(m) => {
            if m.args.is_empty() {
                m.key.clone()
            } else {
                let args = m
                    .args
                    .iter()
                    .map(|a| format!("{}={}", a.name, render_arg_value(&a.value)))
                    .collect::<Vec<_>>()
                    .join(", ");
                format!("{}({args})", m.key)
            }
        }
    }
}

fn render_arg_value(value: &fub_abi::ArgValue) -> String {
    match value {
        fub_abi::ArgValue::Text(s) => s.clone(),
        fub_abi::ArgValue::Int(n) => n.to_string(),
        fub_abi::ArgValue::Float(n) => n.to_string(),
        fub_abi::ArgValue::Timestamp(n) => n.to_string(),
    }
}

/// Il lock di scrittura fra processi lo prende l'host aprendo il vault e lo
/// tiene finché la sessione vive: la CLI non ne possiede uno suo. Se il vault
/// è dell'app aperta, le porte del vault vanno a lei ([`HostPort`]), a meno di
/// `--standalone`.
pub struct Connection {
    pub host: crate::port::HostPort,
    vault: Option<String>,
    standalone: bool,
    /// Le righe del repl si susseguono su questa connessione: una riga non
    /// sposta il vault di quelle dopo.
    session: bool,
}

impl Connection {
    pub fn open(global: &GlobalArgs) -> Result<Self, Failure> {
        Self::new(global, false, true)
    }

    pub fn unmounted(global: &GlobalArgs) -> Result<Self, Failure> {
        Self::new(global, false, false)
    }

    pub fn watch(global: &GlobalArgs) -> Result<Self, Failure> {
        Self::new(global, !global.no_watcher, true)
    }

    fn new(global: &GlobalArgs, watcher: bool, mount: bool) -> Result<Self, Failure> {
        let mut host = if watcher {
            fub_host::Host::new()
        } else {
            fub_host::Host::without_watcher()
        };
        if let Some(dir) = global.config_dir.as_deref() {
            if dir.trim().is_empty() {
                return Err(Failure::bad_args("--config-dir vuota"));
            }
            host = host.with_config_dir(camino::Utf8Path::new(dir));
        } else if let Ok(dir) = std::env::var("FUB_CONFIG_DIR") {
            if !dir.trim().is_empty() {
                host = host.with_config_dir(camino::Utf8Path::new(&dir));
            } else if let Some(dir) = fub_host::config_dir() {
                host = host.with_config_dir(dir.as_path());
            }
        } else if let Some(dir) = fub_host::config_dir() {
            host = host.with_config_dir(dir.as_path());
        }
        let vault = global.vault.clone().or_else(|| {
            std::env::var("FUB_VAULT")
                .ok()
                .filter(|s| !s.trim().is_empty())
        });
        let mut connection = Connection {
            host: crate::port::HostPort::new(host),
            vault,
            standalone: global.standalone,
            session: false,
        };
        if mount {
            connection.ensure_open()?;
        }
        Ok(connection)
    }

    fn ensure_open(&mut self) -> Result<(), Failure> {
        let Some(vault) = self.vault.clone() else {
            // Nessun vault nominato: si lavora sul corrente o si apre l'ultimo noto.
            if self.host.has_current_vault() {
                return Ok(());
            }
            if let Some(last) = self.host.last_vault() {
                self.vault = Some(last.clone());
                self.open_vault(&last)?;
                return Ok(());
            }
            return Ok(());
        };
        let path = camino::Utf8Path::new(&vault);
        // `open` su vault già aperto lo rende corrente senza rimontare.
        self.open_vault(path.as_str())?;
        Ok(())
    }

    /// Da qui in poi i comandi sono le righe del repl, che arrivano dallo
    /// standard input.
    pub fn start_session(&mut self) {
        self.session = true;
        STDIN_HAS_COMMANDS.store(true, Ordering::SeqCst);
    }

    /// Si è nel repl, dove ciò che un comando cambia vale per le righe dopo.
    pub fn in_session(&self) -> bool {
        self.session
    }

    /// Il vault che un comando nomina: nel repl può essere soltanto quello
    /// della sessione, comunque sia scritto.
    pub fn check_line_vault(&self, root: &str) -> Result<(), Failure> {
        if !self.session {
            return Ok(());
        }
        let real = |path: &str| std::path::Path::new(path).canonicalize().ok();
        let current = (self.vault.clone())
            .or_else(|| self.host.current().map(|root| root.into_string()))
            .and_then(|current| real(&current));
        if current.is_some() && current == real(root) {
            return Ok(());
        }
        Err(Failure::bad_args("il vault non cambia per riga"))
    }

    /// Apre il vault nominato da un comando e lo rende quello della
    /// connessione. Nel repl solo [`switch_vault`](Self::switch_vault) lo
    /// cambia.
    pub fn open_vault(&mut self, root: &str) -> Result<(), Failure> {
        self.check_line_vault(root)?;
        self.switch_vault(root)
    }

    /// [`open_vault`](Self::open_vault) per chi chiede proprio di cambiare
    /// vault: `vault use` e `vault open`.
    pub fn switch_vault(&mut self, root: &str) -> Result<(), Failure> {
        std::path::Path::new(root)
            .canonicalize()
            .map_err(|error| Failure::local(format!("vault: {error}")))?;
        if let Some(open) = self.host.app_root() {
            // Si lavora già attraverso l'app: lo stesso vault va bene, un
            // altro no, perché l'host locale non ne apre accanto a lei.
            let same = std::path::Path::new(root).canonicalize().ok()
                == open.as_std_path().canonicalize().ok();
            if !same {
                return Err(Failure::new(
                    5,
                    "busy",
                    "la CLI lavora attraverso l'app su un altro vault: un vault per volta",
                ));
            }
            return Ok(());
        }
        match self.host.open(camino::Utf8Path::new(root)) {
            Ok(_) => {}
            // L'app tiene il vault: si chiede a lei, se risponde e se è
            // proprio lei ad averlo.
            Err(error)
                if fub_host::automation::is_writer_busy(&error)
                    && !self.standalone
                    && self.host.through_app(root) => {}
            Err(error) if fub_host::automation::is_writer_busy(&error) => {
                return Err(Failure::new(
                    5,
                    "busy",
                    if self.standalone {
                        "vault già aperto da un writer, e --standalone non passa dall'app"
                    } else {
                        "vault già aperto da un writer che non è un'app raggiungibile: chiudilo o riprova"
                    },
                ))
            }
            Err(error) => return Err(Failure::from_plugin(&error)),
        }
        self.vault = Some(root.to_string());
        self.wait_indexed()
    }

    /// Aspetta che l'apertura abbia indicizzato il vault. Un comando secco
    /// apre, domanda ed esce: senza questa attesa backlink, vicini, tag,
    /// proprietà e wikilink risponderebbero vuoti con `ok: true`, e il piano
    /// di un `--dry-run` che chiede i backlink sottostimerebbe le note toccate.
    /// L'attesa si interrompe con SIGINT come le altre della CLI.
    fn wait_indexed(&self) -> Result<(), Failure> {
        const TICK: std::time::Duration = std::time::Duration::from_millis(100);
        while !self
            .host
            .wait_indexed_for(self.vault_selector(), TICK)
            .map_err(|error| Failure::from_plugin(&error))?
        {
            if crate::interrupted() {
                return Err(Failure::new(130, "cancelled", "interrotto da SIGINT"));
            }
        }
        Ok(())
    }

    pub fn vault_selector(&self) -> Option<&str> {
        // `""` = corrente per Host::with_session; None = corrente.
        self.vault.as_deref()
    }

    pub fn describe(&self) -> String {
        self.vault
            .clone()
            .unwrap_or_else(|| "(corrente)".to_string())
    }

    pub fn command_names(&self) -> Vec<String> {
        self.host
            .commands(self.vault_selector())
            .map(|specs| specs.into_iter().map(|s| s.id).collect())
            .unwrap_or_default()
    }
}

/// Paginazione locale su elenchi già in memoria: offset oltre la fine = pagina
/// vuota, mai errore. Il totale resta quello vero.
pub fn paginate<T: Clone>(items: Vec<T>, offset: u32, limit: Option<u32>) -> (Vec<T>, u32) {
    let total = items.len() as u32;
    let start = (offset as usize).min(items.len());
    let end = match limit {
        Some(n) => start.saturating_add(n as usize).min(items.len()),
        None => items.len(),
    };
    (items[start..end].to_vec(), total)
}

pub fn doc_id(raw: &str) -> Result<fub_abi::DocId, Failure> {
    fub_host::doc_id(raw).map_err(|error| Failure::from_plugin(&error))
}

/// Vero quando lo standard input porta le righe del REPL: nessun comando può
/// prenderlo per un testo ([`Connection::start_session`]).
static STDIN_HAS_COMMANDS: AtomicBool = AtomicBool::new(false);

/// Il testo che arriva dallo standard input. `declared` è `--stdin`: allora
/// anche un testo vuoto è un testo. Senza, un terminale o un ingresso vuoto
/// (cron, CI, un comando a monte fallito) sono `None`: nessuno l'ha dato.
pub fn stdin_text(declared: bool) -> Result<Option<String>, Failure> {
    if STDIN_HAS_COMMANDS.load(Ordering::SeqCst) {
        return if declared {
            Err(Failure::bad_args(
                "--stdin non vale nel repl, dove lo standard input porta i comandi: usa --text o --file",
            ))
        } else {
            Ok(None)
        };
    }
    if !declared && std::io::IsTerminal::is_terminal(&std::io::stdin()) {
        return Ok(None);
    }
    let text = read_stdin_text()?;
    Ok((declared || !text.is_empty()).then_some(text))
}

fn read_stdin_text() -> Result<String, Failure> {
    use std::io::Read;
    let mut buf = String::new();
    std::io::stdin()
        .read_to_string(&mut buf)
        .map_err(|e| Failure::local(format!("stdin: {e}")))?;
    Ok(buf)
}

pub fn read_file_text(path: &str) -> Result<String, Failure> {
    use std::io::Read;
    let failed = |e: std::io::Error| Failure::new(1, "local", format!("{path}: {e}"));
    let mut file = std::fs::File::open(path).map_err(failed)?;
    // Un terminale ha più nomi (`/dev/tty`, `CONIN$`), e le righe scritte lì
    // sono i comandi dopo.
    let commands = || is_stdin(&file) || std::io::IsTerminal::is_terminal(&file);
    if STDIN_HAS_COMMANDS.load(Ordering::SeqCst) && commands() {
        return Err(Failure::bad_args(format!(
            "{path} è lo standard input, che nel repl porta i comandi: usa --text o un altro file"
        )));
    }
    let mut text = String::new();
    file.read_to_string(&mut text).map_err(failed)?;
    Ok(text)
}

/// `file` è lo standard input, con qualunque nome lo si sia aperto
/// (`/dev/stdin`, `/dev/fd/0`, la pipe o il file da cui arrivano i comandi).
#[cfg(unix)]
fn is_stdin(file: &std::fs::File) -> bool {
    use std::os::fd::AsFd;
    use std::os::unix::fs::MetadataExt;
    let identity = |file: &std::fs::File| file.metadata().map(|meta| (meta.dev(), meta.ino()));
    let stdin = std::io::stdin()
        .as_fd()
        .try_clone_to_owned()
        .map(std::fs::File::from);
    match (stdin.and_then(|stdin| identity(&stdin)), identity(file)) {
        (Ok(stdin), Ok(file)) => stdin == file,
        _ => false,
    }
}

/// Altrove lo standard input non ha un percorso con cui riaprirlo.
#[cfg(not(unix))]
fn is_stdin(_file: &std::fs::File) -> bool {
    false
}

pub fn parse_json_object(raw: &str) -> Result<serde_json::Value, Failure> {
    if raw.trim().is_empty() {
        return Ok(serde_json::Value::Object(Default::default()));
    }
    let value: serde_json::Value = serde_json::from_str(raw)
        .map_err(|e| Failure::bad_args(format!("JSON non valido: {e}")))?;
    match value {
        serde_json::Value::Object(_) | serde_json::Value::Null => Ok(value),
        _ => Err(Failure::bad_args("gli argomenti sono un oggetto JSON")),
    }
}
