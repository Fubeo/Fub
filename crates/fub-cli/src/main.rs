//! `fub-cli`: automazione locale P13 sopra `Host`, senza Tauri.
//!
//! Riusa `fub_host::automation` per capture e native messaging. Sync e
//! publish eseguono i job montati dall'Host sulla sua root trusted: la CLI
//! non ricrea il coordinatore né proietta HTML per conto proprio.
//!
//! Exit code: 0 ok, 1 errore locale, 2 uso/config, 3 trasporto,
//! 4 auth/protocol/credenziali, 5 conflitto/pausa/coda/busy.

mod capture;
mod cli;
mod commands;
mod completer;
mod componenti;
mod local;
mod login;
mod mcp;
mod native;
mod output;
mod port;
mod remote;

use std::io::{BufRead, IsTerminal, Write};
use std::sync::atomic::{AtomicBool, Ordering};
static INTERRUPTED: AtomicBool = AtomicBool::new(false);
/// Chi leggeva lo standard output se n'è andato (`… | head`).
static STDOUT_CLOSED: AtomicBool = AtomicBool::new(false);

/// Il codice con cui una shell racconta una pipe chiusa: 128 + SIGPIPE.
const CLOSED_PIPE: i32 = 141;

#[cfg(unix)]
extern "C" fn on_sigint(_: i32) {
    INTERRUPTED.store(true, Ordering::SeqCst);
}

fn install_sigint() {
    #[cfg(unix)]
    unsafe {
        unsafe extern "C" {
            fn signal(sig: i32, handler: extern "C" fn(i32)) -> usize;
        }
        signal(2, on_sigint);
    }
}

/// Un'attesa o un ciclo si ferma qui: SIGINT, o nessuno che legga ancora.
pub(crate) fn interrupted() -> bool {
    INTERRUPTED.load(Ordering::SeqCst) || STDOUT_CLOSED.load(Ordering::SeqCst)
}

/// Una riga sullo standard output.
pub(crate) fn say(text: &str) {
    print_raw(&format!("{text}\n"));
}

/// Un'uscita chiusa non è un errore: si finisce in silenzio
/// ([`CLOSED_PIPE`]). Un altro errore, come un disco pieno, si dice.
fn print_raw(text: &str) {
    let mut stdout = std::io::stdout().lock();
    match (stdout.write_all(text.as_bytes())).and_then(|()| stdout.flush()) {
        Ok(()) => {}
        Err(e) if e.kind() == std::io::ErrorKind::BrokenPipe => {
            STDOUT_CLOSED.store(true, Ordering::SeqCst);
        }
        Err(e) => panic!("stdout: {e}"),
    }
}

/// Una riga sullo standard error. Se è chiuso non resta a chi dirlo.
fn complain(text: &str) {
    match writeln!(std::io::stderr(), "{text}") {
        Err(e) if e.kind() != std::io::ErrorKind::BrokenPipe => panic!("stderr: {e}"),
        _ => {}
    }
}

pub(crate) fn pause_or_interrupt(duration: std::time::Duration) -> Result<(), commands::Failure> {
    let until = std::time::Instant::now() + duration;
    while !interrupted() {
        let remaining = until.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            return Ok(());
        }
        std::thread::sleep(remaining.min(std::time::Duration::from_millis(100)));
    }
    Err(commands::Failure::new(
        130,
        "cancelled",
        "interrotto da SIGINT",
    ))
}

use cli::{parse_cli, CliCommand, GlobalArgs, Invocation, SyncAction, SyncArgs};
use commands::Connection;
use output::{envelope_err, envelope_ok, OutputFormat};

fn main() {
    install_sigint();
    let code = run(std::env::args().skip(1).collect());
    std::process::exit(code);
}

fn run(raw: Vec<String>) -> i32 {
    let parsed = parse_cli(&raw);
    let Invocation { global, command } = match parsed {
        Ok(invocation) => invocation,
        Err(message) => {
            let format = OutputFormat::parse(cli::format_of(&raw).as_deref());
            eprint_envelope(&GlobalArgs::default(), &format, 2, "bad_args", &message);
            return 2;
        }
    };
    let format = OutputFormat::parse(global.format.as_deref());
    if let Err(message) = check_global_coherence(&global) {
        eprint_envelope(&global, &format, 2, "bad_args", &message);
        return 2;
    }
    if let CliCommand::Help { topic } = &command {
        print_help(&global, &format, topic.as_deref());
        return ended_well();
    }
    let want_watcher = matches!(
        &command,
        CliCommand::Sync(SyncArgs {
            action: SyncAction::Watch { .. },
            ..
        }) | CliCommand::Publish(cli::PublishArgs {
            action: cli::PublishAction::Watch { .. },
            ..
        }) | CliCommand::Repl
            | CliCommand::Mcp(_)
    );
    let connection = if want_watcher {
        Connection::watch(&global)
    } else if matches!(
        &command,
        CliCommand::Callback { .. }
            | CliCommand::Pair { .. }
            | CliCommand::NativeInstall { .. }
            | CliCommand::Completion { .. }
            | CliCommand::Login(_)
            | CliCommand::Mfa(_)
            | CliCommand::Uri { execute: false, .. }
            | CliCommand::Vault {
                action: cli::VaultAction::List | cli::VaultAction::Known,
                ..
            }
    ) {
        Connection::unmounted(&global)
    } else {
        Connection::open(&global)
    };
    let mut connection = match connection {
        Ok(connection) => connection,
        Err(failure) => {
            eprint_envelope(
                &global,
                &format,
                failure.code,
                failure.kind,
                &failure.message,
            );
            return failure.code;
        }
    };
    let result = dispatch(&mut connection, &global, &format, command);
    if INTERRUPTED.load(Ordering::SeqCst) {
        eprint_envelope(&global, &format, 130, "cancelled", "interrotto da SIGINT");
        return 130;
    }
    match result {
        Err(_) if STDOUT_CLOSED.load(Ordering::SeqCst) => CLOSED_PIPE,
        Ok(()) => ended_well(),
        Err(failure) => {
            eprint_envelope(
                &global,
                &format,
                failure.code,
                failure.kind,
                &failure.message,
            );
            failure.code
        }
    }
}

fn ended_well() -> i32 {
    if STDOUT_CLOSED.load(Ordering::SeqCst) {
        CLOSED_PIPE
    } else {
        0
    }
}

fn print_help(global: &GlobalArgs, format: &OutputFormat, topic: Option<&str>) {
    let text = cli::help_text(topic);
    if format.is_human() {
        say(&text);
    } else {
        print_value(
            global,
            format,
            &envelope_ok(serde_json::json!({ "help": text })),
        );
    }
}

fn check_global_coherence(global: &GlobalArgs) -> Result<(), String> {
    if global.format.as_deref().is_some_and(|raw| {
        !matches!(
            raw,
            "json" | "jsonl" | "ndjson" | "tsv" | "csv" | "md" | "markdown" | "text"
        )
    }) {
        return Err("--format vuole json|jsonl|tsv|csv|md|text".to_string());
    }
    if global.no_color && global.color {
        return Err("--no-color e --color non si usano insieme".to_string());
    }
    if global.quiet && global.verbose {
        return Err("--quiet e --verbose non si usano insieme".to_string());
    }
    if global.no_input && global.yes {
        return Err("--no-input e --yes non si usano insieme".to_string());
    }
    Ok(())
}

fn eprint_envelope(
    global: &GlobalArgs,
    format: &OutputFormat,
    code: i32,
    kind: &str,
    message: &str,
) {
    let value = envelope_err(kind, message, code);
    eprint_value(global, format, &value);
}

pub(crate) fn print_value(global: &GlobalArgs, format: &OutputFormat, value: &serde_json::Value) {
    if global.quiet && format.is_human() {
        return;
    }
    let text = output::render(format, value, !global.no_color && color_enabled(global));
    say(&text);
}

fn eprint_value(global: &GlobalArgs, format: &OutputFormat, value: &serde_json::Value) {
    if global.quiet && format.is_human() {
        return;
    }
    let text = output::render(format, value, !global.no_color && color_enabled(global));
    complain(&text);
}

fn color_enabled(global: &GlobalArgs) -> bool {
    if global.color {
        return true;
    }
    if global.no_color {
        return false;
    }
    if std::env::var("NO_COLOR").is_ok_and(|v| !v.is_empty()) {
        return false;
    }
    std::io::stdout().is_terminal()
}

fn dispatch(
    connection: &mut Connection,
    global: &GlobalArgs,
    format: &OutputFormat,
    command: CliCommand,
) -> Result<(), commands::Failure> {
    match command {
        CliCommand::Help { topic } => {
            print_help(global, format, topic.as_deref());
            Ok(())
        }
        CliCommand::Mcp(args) => {
            // Il server vive quanto il client: col watcher l'indice resta
            // quello del disco anche per ciò che altri scrivono intanto.
            let root = connection
                .host
                .root(connection.vault_selector())
                .map_err(|error| commands::Failure::from_plugin(&error))?;
            let access = mcp::Access::new(&args.read_roots, &args.write_roots, &root)?;
            mcp::serve(
                connection,
                &access,
                std::io::stdin().lock(),
                std::io::stdout().lock(),
            )
        }
        CliCommand::Repl => repl_loop(connection, global),
        CliCommand::Completion { shell } => {
            let text = completer::completion_script(&shell)?;
            if format.is_json() {
                print_value(
                    global,
                    format,
                    &envelope_ok(serde_json::json!({ "shell": shell, "script": text })),
                );
            } else {
                say(&text);
            }
            Ok(())
        }
        CliCommand::Vault { action } => local::vault(
            connection,
            global,
            format,
            action,
            print_line(global, format),
        ),
        CliCommand::Read(args) => {
            local::read(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Write(args) => {
            local::write(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Create(args) => {
            local::create(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Edit(args) => {
            local::edit(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Files(args) => {
            local::files(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Query(args) => {
            local::query(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Search(args) => {
            local::search(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Command(args) => {
            local::registry_command(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Properties(args) => {
            local::properties(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Tasks(args) => {
            local::tasks(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Templates(args) => {
            local::templates(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Daily(args) => {
            local::daily(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Outline(args) => {
            local::outline(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Wordcount(args) => {
            local::wordcount(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Random => local::random(connection, global, format, print_line(global, format)),
        CliCommand::Bookmarks => {
            local::bookmarks(connection, global, format, print_line(global, format))
        }
        CliCommand::Views(args) => {
            local::views(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Plugin(args) => {
            local::plugin(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Componenti(args) => componenti::run(connection, global, format, args),
        CliCommand::Theme(args) => {
            local::theme(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Diagnostics(args) => {
            local::diagnostics(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Capture(args) => capture::capture(connection, global, format, args),
        CliCommand::Uri { uri, execute } => capture::uri(connection, global, format, uri, execute),
        CliCommand::Callback { action } => capture::callback_command(global, format, action),
        CliCommand::Login(args) => {
            login::login(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Mfa(args) => login::mfa_cmd(
            global,
            args.code_file,
            args.enroll,
            print_line(global, format),
        ),
        CliCommand::Config(args) => {
            login::config(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Sync(args) => {
            remote::sync_cmd(connection, global, format, args, print_line(global, format))
        }
        CliCommand::Publish(args) => {
            remote::publish_cmd(connection, global, format, args, print_line(global, format))
        }
        CliCommand::NativeInstall {
            extension_id,
            browsers,
            uninstall,
        } => local::native_install(
            global,
            format,
            extension_id,
            browsers,
            uninstall,
            print_line(global, format),
        ),
        CliCommand::Pair { action } => {
            local::pairing(global, format, action, print_line(global, format))
        }
    }
}

fn print_line<'a>(
    global: &'a GlobalArgs,
    format: &'a OutputFormat,
) -> impl Fn(&serde_json::Value) + 'a {
    move |value| print_value(global, format, value)
}

/// REPL interattiva: history su file, completamento sui comandi reali,
/// nessuna password mai chiesta qui (il login usa file/stdin).
fn repl_loop(connection: &mut Connection, global: &GlobalArgs) -> Result<(), commands::Failure> {
    connection.start_session();
    let history_path = repl_history_path(global);
    let mut history: Vec<String> = completer::load_history(&history_path);
    if !global.quiet {
        say(&format!(
            "fub-cli interattiva. `help`, `exit` per uscire. Vault: {}",
            connection.describe()
        ));
    }
    let (mut number, mut skipped) = (0u64, 0u64);
    loop {
        if interrupted() {
            break;
        }
        print_raw("fub> ");
        // Una riga per volta, senza tenere lo standard input: la conferma di un
        // comando lo legge anche lei.
        let mut line = Vec::new();
        let read = std::io::stdin().lock().read_until(b'\n', &mut line);
        if read.map_err(|e| commands::Failure::local(format!("stdin: {e}")))? == 0 {
            break;
        }
        number += 1;
        let Ok(line) = String::from_utf8(line) else {
            complain(&format!("repl: riga {number}: non è UTF-8, saltata"));
            skipped += 1;
            continue;
        };
        let line = line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if matches!(line, "exit" | "quit" | ":q") {
            break;
        }
        if line == "help" || line.starts_with("help ") {
            let topic = line
                .strip_prefix("help ")
                .map(str::trim)
                .filter(|s| !s.is_empty());
            say(&cli::help_text(topic));
            continue;
        }
        if line == "history" {
            for entry in &history {
                say(entry);
            }
            continue;
        }
        if let Some(prefix) = line.strip_prefix("!") {
            let matches: Vec<&String> = history.iter().filter(|h| h.starts_with(prefix)).collect();
            match matches.as_slice() {
                [] => complain(&format!("nessun history per `{prefix}`")),
                [one] => {
                    say(one);
                    history.push((*one).clone());
                }
                many => {
                    for entry in many {
                        say(entry);
                    }
                }
            }
            continue;
        }
        // Completamentoabilito: prefisso TAB simulato via `complete <prefisso>`.
        if let Some(prefix) = line.strip_prefix("complete ") {
            for candidate in completer::complete(prefix.trim(), connection.command_names()) {
                say(&candidate);
            }
            continue;
        }
        if completer::safe_history_line(line) {
            history.push(line.to_string());
        }
        let argv = match shell_split(line, Backslash::HERE) {
            Ok(argv) => argv,
            Err(message) => {
                complain(&format!("repl: {message}"));
                continue;
            }
        };
        if argv.is_empty() {
            continue;
        }
        // Il REPL riusa parser+dispatch: una sola grammatica, non due.
        let Invocation {
            global: line,
            command,
        } = match parse_cli(&argv) {
            Ok(invocation) => invocation,
            Err(message) => {
                complain(&format!("repl: {message}"));
                continue;
            }
        };
        if matches!(command, CliCommand::Repl) {
            complain("repl: repl annidata non permessa");
            continue;
        }
        if matches!(command, CliCommand::Mcp(_)) {
            complain("repl: mcp non parte da qui, lo standard input porta i comandi");
            continue;
        }
        let line = match check_global_coherence(&line)
            .and_then(|()| match line.vault.as_deref() {
                Some(root) => connection.check_line_vault(root).map_err(|f| f.message),
                None => Ok(()),
            })
            .and_then(|()| global.for_line(&line))
        {
            Ok(line) => line,
            Err(message) => {
                complain(&format!("repl: {message}"));
                continue;
            }
        };
        let format = OutputFormat::parse(line.format.as_deref());
        if let Err(failure) = dispatch(connection, &line, &format, command) {
            eprint_envelope(&line, &format, failure.code, failure.kind, &failure.message);
        }
    }
    completer::save_history(&history_path, &history);
    if skipped > 0 {
        return Err(commands::Failure::local(format!(
            "righe saltate perché non sono UTF-8: {skipped}"
        )));
    }
    Ok(())
}

fn repl_history_path(global: &GlobalArgs) -> std::path::PathBuf {
    local::config_path(global, "cli-history")
        .unwrap_or_else(|_| std::env::temp_dir().join("fub-cli-history"))
}

/// Che cosa vuol dire `\` in una riga del REPL. Fra virgolette singole è
/// sempre un carattere.
#[derive(Clone, Copy, PartialEq, Eq)]
enum Backslash {
    /// Toglie il significato al carattere dopo, come nelle shell Unix.
    Escape,
    /// È il separatore dei percorsi di Windows, quindi un carattere; solo
    /// `\"` resta un modo di scrivere una virgoletta.
    PathSeparator,
}

impl Backslash {
    /// La regola del sistema su cui si gira.
    const HERE: Self = if cfg!(windows) {
        Self::PathSeparator
    } else {
        Self::Escape
    };
}

/// Split minimale con virgolette: il REPL non reinventa una shell.
fn shell_split(line: &str, backslash: Backslash) -> Result<Vec<String>, String> {
    let mut out = Vec::new();
    let mut current = String::new();
    let mut quote: Option<char> = None;
    let mut escaped = false;
    let mut in_word = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        if escaped {
            current.push(ch);
            escaped = false;
            in_word = true;
            continue;
        }
        if ch == '\\'
            && quote != Some('\'')
            && (backslash == Backslash::Escape || chars.peek() == Some(&'"'))
        {
            escaped = true;
            in_word = true;
            continue;
        }
        if let Some(q) = quote {
            if ch == q {
                quote = None;
            } else {
                current.push(ch);
            }
            in_word = true;
            continue;
        }
        if ch == '"' || ch == '\'' {
            quote = Some(ch);
            in_word = true;
            continue;
        }
        if ch.is_whitespace() {
            if in_word {
                out.push(std::mem::take(&mut current));
                in_word = false;
            }
            continue;
        }
        current.push(ch);
        in_word = true;
    }
    if escaped {
        return Err("escape finale senza carattere".to_string());
    }
    if quote.is_some() {
        return Err("virgolette non chiuse".to_string());
    }
    if in_word {
        out.push(current);
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::{local, repl_history_path, shell_split, Backslash, GlobalArgs};
    use std::path::PathBuf;

    #[track_caller]
    fn si_divide(backslash: Backslash, casi: &[(&str, &[&str])]) {
        for (riga, parole) in casi {
            assert_eq!(shell_split(riga, backslash).unwrap(), *parole, "{riga}");
        }
    }

    #[test]
    fn su_windows_la_barra_rovescia_e_un_carattere_dei_percorsi() {
        si_divide(
            Backslash::PathSeparator,
            &[
                (
                    r"files --vault C:\Users\x",
                    &["files", "--vault", r"C:\Users\x"],
                ),
                (
                    r"files --vault C:\v\ -q",
                    &["files", "--vault", r"C:\v\", "-q"],
                ),
                (r"files --vault C:\v\", &["files", "--vault", r"C:\v\"]),
                (
                    r"vault use \\server\share",
                    &["vault", "use", r"\\server\share"],
                ),
                (
                    r#"vault use "\\server\le note""#,
                    &["vault", "use", r"\\server\le note"],
                ),
                (
                    r#"vault use "C:\Le mie\note""#,
                    &["vault", "use", r"C:\Le mie\note"],
                ),
                (r"vault use 'C:\Le mie\'", &["vault", "use", r"C:\Le mie\"]),
                (r#"--text \"a\" "b \"c\"""#, &["--text", "\"a\"", "b \"c\""]),
                (
                    r#"--json '{"v":"C:\\x","t":"\""}'"#,
                    &["--json", r#"{"v":"C:\\x","t":"\""}"#],
                ),
                (r"C:\v\'due parole'", &[r"C:\v\due parole"]),
            ],
        );
        // `\"` è una virgoletta anche in fondo a un percorso: quella che
        // chiude manca, e lo si dice.
        let aperta = shell_split(r#"vault use "C:\Le mie\""#, Backslash::PathSeparator);
        assert_eq!(aperta.unwrap_err(), "virgolette non chiuse");
    }

    #[test]
    fn altrove_la_barra_rovescia_protegge_il_carattere_dopo() {
        si_divide(
            Backslash::Escape,
            &[
                (
                    r"vault use /le\ mie/note",
                    &["vault", "use", "/le mie/note"],
                ),
                (r#"--text "a \"b\" \\ \c""#, &["--text", r#"a "b" \ c"#]),
                (r"--text 'a\b' \'", &["--text", r"a\b", "'"]),
                ("--text \"\" ''", &["--text", "", ""]),
            ],
        );
        let finale = shell_split("write a\\", Backslash::Escape);
        assert_eq!(finale.unwrap_err(), "escape finale senza carattere");
    }

    #[test]
    fn la_history_del_repl_segue_config_dir() {
        let con = |config_dir: Option<&str>| GlobalArgs {
            config_dir: config_dir.map(str::to_owned),
            ..Default::default()
        };
        let dir = "fub-config-di-prova";
        assert_eq!(
            repl_history_path(&con(Some(dir))),
            PathBuf::from(dir).join("cli-history")
        );
        let predefinito = repl_history_path(&con(None));
        let atteso = local::config_path(&con(None), "cli-history")
            .unwrap_or_else(|_| std::env::temp_dir().join("fub-cli-history"));
        assert_eq!(predefinito, atteso);
        assert_eq!(repl_history_path(&con(Some(""))), predefinito);
        assert_eq!(repl_history_path(&con(Some("   "))), predefinito);
    }
}
