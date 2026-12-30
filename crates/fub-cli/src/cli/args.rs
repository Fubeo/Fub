//! Le forme della grammatica: `CliCommand`, gli argomenti globali e quelli
//! di ogni comando.

/// Un comando con le opzioni globali date prima o dopo il suo nome.
#[derive(Clone, Debug)]
pub struct Invocation {
    pub global: GlobalArgs,
    pub command: CliCommand,
}

#[derive(Clone, Debug, Default)]
pub struct GlobalArgs {
    pub vault: Option<String>,
    pub format: Option<String>,
    pub config_dir: Option<String>,
    pub standalone: bool,
    pub no_watcher: bool,
    pub quiet: bool,
    pub verbose: bool,
    pub no_color: bool,
    pub color: bool,
    pub yes: bool,
    pub no_input: bool,
    pub dry_run: bool,
    pub limit: Option<u32>,
    pub offset: Option<u32>,
}

impl GlobalArgs {
    /// Le opzioni di una riga del REPL aperto con `self`: vince ciò che dice la
    /// riga, il resto viene dall'avvio. `--dry-run` vale da qualunque parte
    /// arrivi, e chi dice `--no-input` toglie il `--yes` dell'avvio (e
    /// viceversa; così colore e quiete). Ciò che si decide aprendo il vault non
    /// cambia per riga: è un errore, non un'opzione ignorata. Il vault lo
    /// giudica la sessione, che sa qual è (`Connection::check_line_vault`).
    pub fn for_line(&self, line: &GlobalArgs) -> Result<GlobalArgs, String> {
        if line.config_dir.is_some() && line.config_dir != self.config_dir {
            return Err("--config-dir non cambia per riga".to_string());
        }
        if line.standalone && !self.standalone {
            return Err("--standalone non cambia per riga".to_string());
        }
        if line.no_watcher && !self.no_watcher {
            return Err("--no-watcher non cambia per riga".to_string());
        }
        let either = |line: (bool, bool), session: (bool, bool)| {
            if line.0 || line.1 {
                line
            } else {
                session
            }
        };
        let (yes, no_input) = either((line.yes, line.no_input), (self.yes, self.no_input));
        let (color, no_color) = either((line.color, line.no_color), (self.color, self.no_color));
        let (quiet, verbose) = either((line.quiet, line.verbose), (self.quiet, self.verbose));
        Ok(GlobalArgs {
            vault: self.vault.clone(),
            format: line.format.clone().or_else(|| self.format.clone()),
            config_dir: self.config_dir.clone(),
            standalone: self.standalone,
            no_watcher: self.no_watcher,
            quiet,
            verbose,
            no_color,
            color,
            yes,
            no_input,
            dry_run: line.dry_run || self.dry_run,
            limit: line.limit.or(self.limit),
            offset: line.offset.or(self.offset),
        })
    }

    /// La finestra di `--limit` e `--offset`. Basta uno dei due: `--offset`
    /// da solo salta i primi e dà tutti gli altri.
    pub fn page(&self) -> Option<fub_abi::Page> {
        if self.limit.is_none() && self.offset.is_none() {
            return None;
        }
        Some(fub_abi::Page::new(
            self.offset.unwrap_or(0),
            self.limit.unwrap_or(u32::MAX),
        ))
    }
}

#[derive(Clone, Debug)]
pub enum CliCommand {
    Help {
        topic: Option<String>,
    },
    Repl,
    Completion {
        shell: String,
    },
    Vault {
        action: VaultAction,
    },
    Read(ReadArgs),
    Write(WriteArgs),
    Mcp(McpArgs),
    Create(CreateArgs),
    Edit(EditArgs),
    Files(FilesArgs),
    Query(QueryArgs),
    Search(SearchArgs),
    Command(CommandArgs),
    Properties(PropertiesArgs),
    Tasks(TasksArgs),
    Templates(TemplatesArgs),
    Daily(DailyArgs),
    Outline(DocArgs),
    Wordcount(DocArgs),
    Random,
    Bookmarks,
    Views(ViewsArgs),
    Plugin(PluginArgs),
    Componenti(ComponentiArgs),
    Theme(ThemeArgs),
    Diagnostics(DiagnosticsArgs),
    Capture(CaptureArgs),
    Uri {
        uri: String,
        execute: bool,
    },
    Callback {
        action: CallbackAction,
    },
    Login(LoginArgs),
    Mfa(MfaArgs),
    Config(ConfigArgs),
    Sync(SyncArgs),
    Publish(PublishArgs),
    NativeInstall {
        extension_id: String,
        /// `--browser`, ripetibile: senza, ogni browser trovato.
        browsers: Vec<String>,
        uninstall: bool,
    },
    Pair {
        action: PairAction,
    },
}

#[derive(Clone, Debug)]
pub enum CallbackAction {
    List,
    Allow(String),
    Revoke(String),
}

#[derive(Clone, Debug)]
pub enum VaultAction {
    Open { path: Option<String> },
    List,
    Current,
    Use { path: String },
    Close { path: String },
    Known,
}

#[derive(Clone, Debug)]
pub struct ReadArgs {
    pub doc: String,
    pub revision: bool,
    pub model: bool,
}

#[derive(Clone, Debug)]
pub struct WriteArgs {
    pub doc: String,
    pub base: Option<String>,
    pub force: bool,
    pub stdin: bool,
    pub text: Option<String>,
    pub file: Option<String>,
}

#[derive(Clone, Debug)]
pub struct CreateArgs {
    pub name: Option<String>,
    pub stdin: bool,
    pub text: Option<String>,
    pub file: Option<String>,
    pub template: Option<String>,
    pub title: Option<String>,
}

#[derive(Clone, Debug)]
pub struct EditArgs {
    pub command: String,
    pub args_json: String,
}

#[derive(Clone, Debug)]
pub struct FilesArgs {
    pub folder: Option<String>,
    pub kind: Option<String>,
    pub recursive: bool,
}

#[derive(Clone, Debug)]
pub struct QueryArgs {
    pub query_json: Option<String>,
    pub text: Option<String>,
    pub tag: Option<String>,
    pub folder: Option<String>,
    pub property: Vec<String>,
    pub backlinks: Option<String>,
    pub neighbors: Option<String>,
    pub resolve: Option<String>,
}

#[derive(Clone, Debug)]
pub struct SearchArgs {
    pub query: String,
    pub field: Vec<String>,
    pub phrase: bool,
    pub tag: Option<String>,
    pub folder: Option<String>,
    pub select: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct CommandArgs {
    pub list: bool,
    pub name: Option<String>,
    pub args_json: Option<String>,
    pub show_plan: bool,
}

#[derive(Clone, Debug)]
pub struct PropertiesArgs {
    pub doc: Option<String>,
    pub list: bool,
    pub set: Vec<String>,
    pub remove: Vec<String>,
    pub key: Option<String>,
}

#[derive(Clone, Debug)]
pub struct TasksArgs {
    pub doc: String,
    pub list: bool,
    pub toggle_at: Vec<usize>,
}

#[derive(Clone, Debug)]
pub struct TemplatesArgs {
    pub list: bool,
    pub from: Option<String>,
    pub name: Option<String>,
    pub daily: bool,
    pub date: Option<String>,
}

/// `daily`: la giornaliera di un giorno, oggi senza `--date`.
#[derive(Clone, Debug)]
pub struct DailyArgs {
    pub date: Option<String>,
    pub action: DailyAction,
}

/// Che cosa fa `daily` della giornaliera: dirne il nome (senza flag), leggerla,
/// o scriverci una riga in fondo o in testa al corpo.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum DailyAction {
    Path,
    Read,
    Append(String),
    Prepend(String),
}

/// Un comando che prende soltanto un documento: `outline`, `wordcount`.
#[derive(Clone, Debug)]
pub struct DocArgs {
    pub doc: String,
}

/// `mcp`: il server MCP su stdio, con le radici dell'automazione.
#[derive(Clone, Debug)]
pub struct McpArgs {
    pub read_roots: Vec<String>,
    pub write_roots: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct ViewsArgs {
    pub list: bool,
    pub render: Option<String>,
    pub instance: Option<String>,
    pub params_json: Option<String>,
    pub action: Option<String>,
    pub payload_json: Option<String>,
}

#[derive(Clone, Debug)]
pub struct PluginArgs {
    pub list: bool,
    pub enable: Option<String>,
    pub disable: Option<String>,
}

/// `componenti`: l'elenco, `perche ID`, `accendi ID`, `spegni ID`.
#[derive(Clone, Debug)]
pub struct ComponentiArgs {
    pub action: ComponentiAction,
}

#[derive(Clone, Debug, PartialEq, Eq)]
pub enum ComponentiAction {
    Elenco,
    Perche(String),
    Accendi(String),
    Spegni {
        id: String,
        anche_questi: bool,
        togli: bool,
        tieni: bool,
    },
}

#[derive(Clone, Debug)]
pub struct ThemeArgs {
    pub list: bool,
    pub show: Option<String>,
    pub light: Option<String>,
}

#[derive(Clone, Debug)]
pub struct DiagnosticsArgs {
    pub startup: bool,
    pub session: bool,
    pub jobs: bool,
    pub health: Option<String>,
    pub status: bool,
}

#[derive(Clone, Debug)]
pub struct CaptureArgs {
    pub file: Option<String>,
    pub payload_json: Option<String>,
    pub title: Option<String>,
    pub text: Option<String>,
    pub text_file: Option<String>,
    pub source_url: Option<String>,
    pub folder: Option<String>,
    pub note: Option<String>,
    pub mode: Option<String>,
    pub vault: Option<String>,
    pub prop: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct LoginArgs {
    pub user: Option<String>,
    pub password_file: Option<String>,
    pub code_file: Option<String>,
    pub enroll: bool,
}
#[derive(Clone, Debug)]
pub struct MfaArgs {
    pub code_file: Option<String>,
    pub enroll: bool,
}
#[derive(Clone, Debug)]
pub struct ConfigArgs {
    pub list: bool,
    pub get: Option<String>,
    pub set: Vec<String>,
    pub reset: Option<String>,
}

#[derive(Clone, Debug)]
pub struct SyncArgs {
    pub action: SyncAction,
}

#[derive(Clone, Debug)]
pub enum SyncAction {
    Status,
    Once,
    Watch { interval_secs: u64 },
}

#[derive(Clone, Debug)]
pub struct PublishArgs {
    pub action: PublishAction,
}

#[derive(Clone, Debug)]
pub enum PublishAction {
    Status {
        site: String,
    },
    DryRun {
        site: String,
    },
    Commit {
        site: String,
        version: Option<u64>,
    },
    Watch {
        site: String,
        /// Riparte anche se il sito è cambiato altrove, e lo sostituisce.
        over_remote: bool,
        interval_secs: u64,
    },
    Unpublish {
        site: String,
    },
    Rollback {
        site: String,
        to_version: Option<u64>,
    },
}

#[derive(Clone, Debug)]
pub enum PairAction {
    Add {
        extension_id: String,
        vault: Option<String>,
        folder: Option<String>,
    },
    List,
    Remove {
        extension_id: String,
    },
}
