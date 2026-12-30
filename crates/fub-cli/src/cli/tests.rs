//! Ogni opzione di ogni comando in una tabella: che cosa accetta, che cosa
//! rifiuta e con quali parole.

use super::*;

/// Che cosa resta di un'opzione detta due volte.
#[derive(Clone, Copy, PartialEq)]
enum Ripetuta {
    Ultima,
    Tutte,
    Errore,
}
use Ripetuta::{Errore, Tutte, Ultima};

/// Un'opzione con un testo.
struct Testo {
    /// La riga a cui si aggiunge l'opzione.
    riga: &'static str,
    /// I nomi, separati da spazi: il primo è quello dei messaggi.
    nomi: &'static str,
    /// Dove finisce il valore, che è `@`.
    campo: &'static str,
    /// L'errore se il valore manca.
    manca: &'static str,
    /// L'errore se il valore è vuoto; vuoto anche lui se il vuoto si accetta.
    vuoto: &'static str,
    ripetuta: Ripetuta,
    /// Un nome, una cartella, un percorso o una parola fissa: staccato non
    /// comincia con `--`.
    nome: bool,
}

const fn testo(
    riga: &'static str,
    nomi: &'static str,
    campo: &'static str,
    manca: &'static str,
    vuoto: &'static str,
    ripetuta: Ripetuta,
) -> Testo {
    Testo {
        riga,
        nomi,
        campo,
        manca,
        vuoto,
        ripetuta,
        nome: false,
    }
}

const fn nome(
    riga: &'static str,
    nomi: &'static str,
    campo: &'static str,
    manca: &'static str,
    vuoto: &'static str,
    ripetuta: Ripetuta,
) -> Testo {
    Testo {
        nome: true,
        ..testo(riga, nomi, campo, manca, vuoto, ripetuta)
    }
}

const VALORE: &str = "vuole un valore";
const COPPIA: &str = "vuole chiave=valore";

#[rustfmt::skip]
const TESTI: &[Testo] = &[
    nome("random", "vault v", "vault: Some(@)", VALORE, "vuoto", Ultima),
    nome("random", "format f", "format: Some(@)", VALORE, "", Ultima),
    nome("random", "config-dir", "config_dir: Some(@)", VALORE, "", Ultima),
    nome("mcp", "automation-read-root", "read_roots: [@]", VALORE, "vuota", Tutte),
    nome("mcp", "automation-write-root", "write_roots: [@]", VALORE, "vuota", Tutte),
    nome("write a", "base", "base: Some(@)", VALORE, VALORE, Ultima),
    testo("write a", "text", "text: Some(@)", VALORE, "", Ultima),
    nome("write a", "file", "file: Some(@)", VALORE, VALORE, Ultima),
    testo("create", "text", "text: Some(@)", VALORE, "", Ultima),
    nome("create", "file", "file: Some(@)", VALORE, VALORE, Ultima),
    nome("create", "template", "template: Some(@)", VALORE, VALORE, Ultima),
    nome("create", "title", "title: Some(@)", VALORE, "", Ultima),
    testo("exec c", "args", "args_json: @", VALORE, VALORE, Ultima),
    nome("files", "kind", "kind: Some(@)", VALORE, "", Ultima),
    testo("query", "text", "text: Some(@)", VALORE, VALORE, Ultima),
    nome("query", "tag", "tag: Some(@)", VALORE, VALORE, Ultima),
    nome("query", "folder", "folder: Some(@)", VALORE, VALORE, Ultima),
    nome("query", "backlinks", "backlinks: Some(@)", VALORE, VALORE, Ultima),
    nome("query", "neighbors", "neighbors: Some(@)", VALORE, VALORE, Ultima),
    nome("query", "resolve", "resolve: Some(@)", VALORE, VALORE, Ultima),
    testo("query", "property prop", "property: [@]", VALORE, VALORE, Tutte),
    nome("search q", "field", "field: [@]", VALORE, "", Tutte),
    nome("search q", "tag", "tag: Some(@)", VALORE, "", Ultima),
    nome("search q", "folder", "folder: Some(@)", VALORE, "", Ultima),
    nome("search q", "select", "select: [@]", VALORE, "", Tutte),
    testo("command", "args", "args_json: Some(@)", VALORE, "", Ultima),
    testo("properties", "set", "set: [@]", COPPIA, COPPIA, Tutte),
    nome("properties", "remove", "remove: [@]", VALORE, VALORE, Tutte),
    nome("properties", "key", "key: Some(@)", VALORE, "", Ultima),
    nome("templates", "from", "from: Some(@)", VALORE, VALORE, Ultima),
    nome("templates", "name", "name: Some(@)", VALORE, "", Ultima),
    nome("templates", "date", "date: Some(@)", VALORE, "", Ultima),
    testo("daily", "append", "action: Append(@)", "vuole un testo", "vuole un testo", Errore),
    testo("daily", "prepend", "action: Prepend(@)", "vuole un testo", "vuole un testo", Errore),
    nome("daily", "date", "date: Some(@)", "vuole AAAA-MM-GG", "vuole AAAA-MM-GG", Ultima),
    nome("views", "instance", "instance: Some(@)", VALORE, "", Ultima),
    testo("views", "params", "params_json: Some(@)", VALORE, "", Ultima),
    nome("views", "action", "action: Some(@)", VALORE, VALORE, Ultima),
    testo("views", "payload", "payload_json: Some(@)", VALORE, "", Ultima),
    nome("plugin", "enable", "enable: Some(@)", "vuole un id", "vuole un id", Ultima),
    nome("plugin", "disable", "disable: Some(@)", "vuole un id", "vuole un id", Ultima),
    nome("theme", "light", "light: Some(@)", VALORE, "", Ultima),
    nome("diagnostics", "health", "health: Some(@)", "vuole un controllo", "vuole un controllo", Ultima),
    nome("capture", "file", "file: Some(@)", VALORE, VALORE, Ultima),
    testo("capture", "json payload", "payload_json: Some(@)", VALORE, VALORE, Ultima),
    testo("capture", "title", "title: Some(@)", VALORE, VALORE, Ultima),
    testo("capture", "text", "text: Some(@)", VALORE, "", Ultima),
    nome("capture", "text-file", "text_file: Some(@)", VALORE, VALORE, Ultima),
    testo("capture", "source-url url", "source_url: Some(@)", VALORE, VALORE, Ultima),
    nome("capture", "folder", "folder: Some(@)", VALORE, VALORE, Ultima),
    nome("capture", "note", "note: Some(@)", VALORE, VALORE, Ultima),
    nome("capture", "mode", "mode: Some(@)", VALORE, VALORE, Ultima),
    nome("capture", "vault", "vault: Some(@), prop", VALORE, VALORE, Ultima),
    testo("capture", "prop property", "prop: [@]", COPPIA, COPPIA, Tutte),
    nome("login", "password-file", "password_file: Some(@)", "vuole un path", "vuole un path", Ultima),
    nome("login", "code-file", "code_file: Some(@)", "vuole un path", "vuole un path", Ultima),
    nome("mfa", "code-file", "code_file: Some(@)", "vuole un path", "vuole un path", Ultima),
    nome("config", "get", "get: Some(@)", "vuole una chiave", "vuole una chiave", Ultima),
    testo("config", "set", "set: [@]", COPPIA, COPPIA, Tutte),
    nome("config", "reset", "reset: Some(@)", "vuole una chiave", "vuole una chiave", Ultima),
    nome("publish status", "site", "site: @", VALORE, VALORE, Ultima),
    nome("native-install", "extension-id", "extension_id: @", VALORE, VALORE, Ultima),
    nome("native-install --extension-id x", "browser", "browsers: [@]", VALORE, VALORE, Tutte),
    nome("pair pair", "extension-id", "extension_id: @", VALORE, VALORE, Ultima),
    nome("pair pair --extension-id x", "vault", "vault: Some(@), folder", VALORE, VALORE, Ultima),
    nome("pair pair --extension-id x", "folder", "folder: Some(@)", VALORE, VALORE, Ultima),
    nome("pair unpair", "extension-id", "extension_id: @", VALORE, VALORE, Ultima),
];

/// Le opzioni con un numero: riga, nomi, campo con dentro 7, e gli errori se
/// il valore manca, se è vuoto e se non è un numero.
#[rustfmt::skip]
const NUMERI: &[(&str, &str, &str, [&str; 3])] = &[
    ("random", "limit", "limit: Some(7)", [VALORE, "vuole un intero >= 0", "vuole un intero >= 0"]),
    ("random", "offset", "offset: Some(7)", [VALORE, "vuole un intero >= 0", "vuole un intero >= 0"]),
    ("tasks a", "toggle at", "toggle_at: [7]", ["vuole offset", "vuole offset", "vuole interi"]),
    ("sync watch", "interval", "interval_secs: 7", ["vuole secondi", "vuole secondi", "vuole secondi > 0"]),
    ("publish watch s", "interval", "interval_secs: 7", ["vuole secondi > 0"; 3]),
    ("publish commit s", "version", "version: Some(7)", ["vuole un numero"; 3]),
    ("publish rollback s", "to-version", "to_version: Some(7)", ["vuole un numero"; 3]),
];

/// Le opzioni senza valore: riga, nomi, che cosa accendono.
#[rustfmt::skip]
const ACCESI: &[(&str, &str, &str)] = &[
    ("random", "no-watcher", "no_watcher: true"),
    ("random", "standalone", "standalone: true"),
    ("random", "quiet q", "quiet: true"),
    ("random", "verbose", "verbose: true"),
    ("random", "no-color", "no_color: true"),
    ("random", "color", " color: true"),
    ("random", "yes y", "yes: true"),
    ("random", "no-input", "no_input: true"),
    ("random", "dry-run n", "dry_run: true"),
    ("read a", "revision", "revision: true"),
    ("read a", "model", "model: true"),
    ("write a", "force", "force: true"),
    ("write a", "stdin", "stdin: true"),
    ("create", "stdin", "stdin: true"),
    ("files", "recursive r", "recursive: true"),
    ("search q", "phrase", "phrase: true"),
    ("command", "list", "list: true"),
    ("command", "plan", "show_plan: true"),
    ("properties", "list", "list: true"),
    ("tasks a", "list", "list: true"),
    ("templates", "list", "list: true"),
    ("templates", "daily", "daily: true"),
    ("daily", "path", "action: Path"),
    ("daily", "read", "action: Read"),
    ("views", "list", "list: true"),
    ("plugin", "list", "list: true"),
    ("componenti spegni x", "anche-questi", "anche_questi: true"),
    ("componenti spegni x", "togli", "togli: true"),
    ("componenti spegni x", "tieni", "tieni: true"),
    ("theme", "list", "list: true"),
    ("diagnostics", "startup", "startup: true"),
    ("diagnostics", "session", "session: true"),
    ("diagnostics", "jobs", "jobs: true"),
    ("diagnostics", "status", "status: true"),
    ("uri fub://x", "execute apply", "execute: true"),
    ("login", "enroll", "enroll: true"),
    ("mfa", "enroll", "enroll: true"),
    ("config", "list", "list: true"),
    ("native-install --extension-id x", "uninstall", "uninstall: true"),
    ("publish watch s", "over-remote", "over_remote: true"),
];

/// Una riga per ogni comando che non ha opzioni sue.
const SENZA: &[&str] = &[
    "vault list",
    "outline a",
    "wordcount a",
    "bookmarks",
    "callback list",
];

/// Il comando letto da `riga` più `altro`, come lo stampa `Debug`.
fn leggi(riga: &str, altro: &[&str]) -> Result<String, String> {
    let argv: Vec<String> = riga
        .split_whitespace()
        .chain(altro.iter().copied())
        .map(str::to_string)
        .collect();
    parse_cli(&argv).map(|letto| format!("{letto:?}"))
}

fn col_trattino(nome: &str) -> String {
    format!("{}{nome}", if nome.len() == 1 { "-" } else { "--" })
}

fn primo(nomi: &str) -> &str {
    nomi.split(' ').next().unwrap()
}

/// Ogni riga delle tabelle coi suoi nomi.
fn opzioni() -> impl Iterator<Item = (&'static str, &'static str)> {
    (TESTI.iter().map(|t| (t.riga, t.nomi)))
        .chain(NUMERI.iter().map(|n| (n.0, n.1)))
        .chain(ACCESI.iter().map(|a| (a.0, a.1)))
}

#[test]
fn ogni_testo_si_scrive_staccato_o_dopo_l_uguale() {
    for t in TESTI {
        let campo = |valori: &[&str]| {
            let valori: Vec<_> = valori.iter().map(|v| format!("{v:?}")).collect();
            t.campo.replace('@', &valori.join(", "))
        };
        for nome in t.nomi.split(' ').map(col_trattino) {
            let accetta = |altro: &[&str], valori: &[&str]| {
                let letto = leggi(t.riga, altro).unwrap_or_else(|e| panic!("{altro:?}: {e}"));
                assert!(letto.contains(&campo(valori)), "{altro:?}: {letto}");
            };
            // Un testo che comincia con dei trattini resta un testo.
            for valore in [
                "uno",
                "due parole",
                "---",
                "- voce",
                "-",
                "--",
                "-parola",
                "-n=3 mele",
                "-y=2x+1",
                "--ignota",
                "--ignota=1",
                "--toggle e poi",
                "---\na: b\n---",
            ] {
                let parola = valore.strip_prefix("--").unwrap_or("");
                if !(t.nome && parola.starts_with(char::is_alphabetic)) {
                    accetta(&[&nome, valore], &[valore]);
                }
                accetta(&[&format!("{nome}={valore}")], &[valore]);
            }
            accetta(&[&format!("{nome}=--yes")], &["--yes"]);

            for vuoto in [&[nome.as_str(), ""][..], &[&format!("{nome}=")]] {
                if t.vuoto.is_empty() {
                    accetta(vuoto, &[""]);
                } else {
                    let atteso = format!("--{} {}", primo(t.nomi), t.vuoto);
                    assert_eq!(leggi(t.riga, vuoto), Err(atteso), "{vuoto:?}");
                }
            }

            let due = [&nome, "uno", &nome, "due"];
            match t.ripetuta {
                Ultima => accetta(&due, &["due"]),
                Tutte => accetta(&due, &["uno", "due"]),
                Errore => assert_eq!(
                    leggi(t.riga, &due),
                    Err(
                        "daily: un'azione sola fra --path, --read, --append e --prepend"
                            .to_string()
                    )
                ),
            }
        }
    }
}

#[test]
fn un_testo_mancante_o_un_altra_opzione_al_suo_posto_sono_un_errore() {
    for t in TESTI {
        // `native-install --extension-id x` ha le opzioni di `native-install`.
        let comando = |riga: &'static str| riga.split(" --").next();
        let sue = opzioni()
            .filter(|(riga, _)| comando(riga) == comando(t.riga))
            .flat_map(|(_, nomi)| nomi.split(' '))
            .map(col_trattino);
        let generali = ["--yes", "-n", "--vault", "--format=json"].map(str::to_string);
        // Un'opzione di un altro comando, e per un nome qualunque `--parola`.
        let altrui = ["--recursive", "--toggle", "--toggle=3", "--force"];
        let ignote = ["--ignota", "--ignota=1", "--due parole"];
        let ignote = ignote.iter().filter(|_| t.nome);
        let altre = altrui.iter().chain(ignote).map(|altra| altra.to_string());
        let seguenti: Vec<String> = sue.chain(generali).chain(altre).collect();
        let primo = primo(t.nomi);
        let manca = format!("--{primo} {}", t.manca);
        for nome in t.nomi.split(' ').map(col_trattino) {
            assert_eq!(
                leggi(t.riga, &[&nome]),
                Err(manca.clone()),
                "{} {nome}",
                t.riga
            );
            for seguente in &seguenti {
                assert_eq!(
                    leggi(t.riga, &[&nome, seguente]),
                    Err(format!(
                        "{manca}, non `{seguente}` (per un testo così: `--{primo}={seguente}`)"
                    )),
                    "{} {nome} {seguente}",
                    t.riga
                );
            }
        }
    }
}

/// Chi vuole un argomento: la riga fino a lì e l'errore se manca.
const VOGLIONO: &[(&str, &str)] = &[
    ("read", "read vuole un documento"),
    ("write", "write vuole un documento"),
    ("exec", "edit vuole un comando del registro"),
    ("search", "search vuole una query"),
    ("tasks", "tasks vuole un documento"),
    ("outline", "outline vuole un documento"),
    ("wordcount", "wordcount vuole un documento"),
    ("uri", "uri vuole un fub://…"),
    ("callback allow", "callback allow vuole uno schema"),
    ("callback revoke", "callback revoke vuole uno schema"),
    ("vault use", "vault use vuole un path"),
    ("vault close", "vault close vuole un path"),
];

/// Chi ne prende uno, se c'è.
const PRENDONO: &[&str] = &[
    "create",
    "files",
    "query",
    "command",
    "properties",
    "views",
    "theme",
    "login",
    "publish status",
    "vault open",
];

#[test]
fn un_argomento_dimenticato_non_diventa_l_opzione_dopo() {
    for (riga, manca) in VOGLIONO {
        for niente in [&[][..], &["--"]] {
            assert_eq!(leggi(riga, niente), Err(manca.to_string()), "{riga}");
        }
        for opzione in ["--text", "--dry-run", "--ignota", "--format=json", "-n"] {
            assert_eq!(
                leggi(riga, &[opzione, "x"]),
                Err(format!(
                    "{manca}, non `{opzione}` (se comincia davvero così si scrive dopo `--`)"
                )),
                "{riga}"
            );
        }
        // `-parola` esclude una parola in una ricerca, e altrove è
        // un'opzione scritta male.
        if *riga == "search" {
            assert!(leggi(riga, &["-parola"]).unwrap().contains("\"-parola\""));
        } else {
            assert_eq!(
                leggi(riga, &["-parola", "x"]),
                Err(format!(
                    "{manca}, non `-parola` (se comincia davvero così si scrive dopo `--`)"
                )),
                "{riga}"
            );
        }
        for testo in ["uno", "- voce", "-"] {
            let letto = leggi(riga, &[testo]).unwrap_or_else(|e| panic!("{riga} {testo}: {e}"));
            assert!(letto.contains(&format!("{testo:?}")), "{riga}: {letto}");
        }
    }
    for riga in VOGLIONO.iter().map(|(riga, _)| riga).chain(PRENDONO) {
        for nome in ["--dry-run", "--nota.md", "-n", "-parola", "uno", "--"] {
            let letto =
                leggi(riga, &["--", nome, "--yes"]).unwrap_or_else(|e| panic!("{riga}: {e}"));
            assert!(letto.contains(&format!("{nome:?}")), "{riga}: {letto}");
            assert!(letto.contains(" yes: true"), "{riga}: {letto}");
            assert!(letto.contains("dry_run: false"), "{riga}: {letto}");
        }
    }
}

/// `capture` e `pair pair` hanno un `--vault` loro oltre a quello globale: di
/// due vince l'ultimo, da qualunque parte stia.
#[test]
fn di_due_vault_vince_l_ultimo() {
    for comando in ["capture", "pair pair --extension-id x"] {
        for (riga, atteso) in [
            ("--vault a CMD --vault b", "b"),
            ("CMD --vault a --yes --vault b", "b"),
            ("CMD --vault a -v b", "b"),
            ("CMD --vault a --vault b", "b"),
            ("CMD --vault a --yes", "a"),
        ] {
            let riga = riga.replace("CMD", comando);
            let argv: Vec<String> = riga.split(' ').map(str::to_string).collect();
            let vault = match parse_cli(&argv).unwrap().command {
                CliCommand::Capture(args) => args.vault,
                CliCommand::Pair {
                    action: PairAction::Add { vault, .. },
                } => vault,
                altro => panic!("{altro:?}"),
            };
            assert_eq!(vault.as_deref(), Some(atteso), "{riga}");
        }
    }
}

#[test]
fn il_formato_si_legge_dovunque_stia() {
    for (riga, atteso) in [
        ("write -f json", Some("json")),
        ("write --ignota x -f=json", Some("json")),
        ("--limit x --format json", Some("json")),
        ("-f text x --format=json", Some("json")),
        ("write --text=-f x", None),
        ("write --format", None),
    ] {
        let argv: Vec<String> = riga.split(' ').map(str::to_string).collect();
        assert_eq!(format_of(&argv).as_deref(), atteso, "{riga}");
    }
}

#[test]
fn ogni_numero_si_legge_o_si_rifiuta_con_le_sue_parole() {
    for (riga, nomi, campo, [manca, vuoto, altro]) in NUMERI {
        for nome in nomi.split(' ').map(col_trattino) {
            for sette in [&[nome.as_str(), "7"][..], &[&format!("{nome}=7")]] {
                let letto = leggi(riga, sette).unwrap();
                assert!(letto.contains(campo), "{sette:?}: {letto}");
            }
            for (argomenti, parole) in [
                (&[nome.as_str()][..], manca),
                (&[&nome, ""], vuoto),
                (&[&format!("{nome}=")], vuoto),
                (&[&nome, "x"], altro),
                (&[&nome, "--yes"], altro),
            ] {
                let atteso = Err(format!("--{} {parole}", primo(nomi)));
                assert_eq!(leggi(riga, argomenti), atteso, "{riga} {argomenti:?}");
            }
        }
    }
}

#[test]
fn le_opzioni_senza_valore_lo_rifiutano() {
    for (riga, nomi, campo) in ACCESI {
        for nome in nomi.split(' ').map(col_trattino) {
            let letto = leggi(riga, &[&nome]).unwrap_or_else(|e| panic!("{riga} {nome}: {e}"));
            assert!(letto.contains(campo), "{riga} {nome}: {letto}");
            let col_valore = leggi(riga, &[&format!("{nome}=x")]);
            let atteso = format!("--{} non prende valori", primo(nomi));
            assert_eq!(col_valore, Err(atteso), "{riga} {nome}");
        }
    }
}

#[test]
fn un_opzione_ignota_non_e_attesa_e_le_globali_valgono_prima_e_dopo() {
    let globali = "--dry-run --limit 3 -f json --yes";
    for riga in opzioni().map(|(riga, _)| riga).chain(SENZA.iter().copied()) {
        // Senza la sua opzione questa riga è un altro errore.
        if matches!(
            riga,
            "native-install" | "pair pair" | "pair unpair" | "publish status"
        ) {
            continue;
        }
        assert_eq!(
            leggi(riga, &["--ignota"]),
            Err("argomento non atteso `--ignota`".to_string()),
            "{riga}"
        );
        let prima = leggi(&format!("{globali} {riga}"), &[]).unwrap();
        assert!(prima.contains("dry_run: true, limit: Some(3)"), "{prima}");
        assert_eq!(leggi(&format!("{riga} {globali}"), &[]), Ok(prima));
    }
}

/// L'aiuto di un comando nomina soltanto opzioni che il comando accetta.
#[test]
fn l_aiuto_nomina_solo_opzioni_che_esistono() {
    let globali: Vec<&str> = opzioni()
        .filter(|(riga, _)| *riga == "random")
        .flat_map(|(_, nomi)| nomi.split(' '))
        .collect();
    let mut false_opzioni = Vec::new();
    for comando in command_names() {
        let sue: Vec<&str> = opzioni()
            .filter(|(riga, _)| riga.split(' ').next() == Some(comando))
            .flat_map(|(_, nomi)| nomi.split(' '))
            .collect();
        let aiuto = help_text(Some(comando));
        for pezzo in aiuto.split("--").skip(1) {
            let fine = pezzo
                .find(|c: char| !c.is_ascii_lowercase() && c != '-')
                .unwrap_or(pezzo.len());
            let nome = &pezzo[..fine];
            if !sue.contains(&nome) && !globali.contains(&nome) {
                false_opzioni.push(format!("{comando} --{nome}"));
            }
        }
    }
    assert_eq!(false_opzioni, Vec::<String>::new());
}

/// Un'opzione nuova deve entrare nelle tabelle qui sopra.
#[test]
fn le_tabelle_hanno_ogni_opzione_di_ogni_comando() {
    use std::collections::{BTreeMap, BTreeSet};
    let mut in_tabella: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    let mut nel_parser: BTreeMap<&str, BTreeSet<&str>> = BTreeMap::new();
    let mut globali = BTreeSet::new();
    let mut leggi = |riga: &'static str| {
        let argv: Vec<String> = riga.split(' ').map(str::to_string).collect();
        let mut parser = Parser::new(&argv);
        let comando = parser.next().unwrap();
        let _ = parse_command(comando, &mut parser, &mut GlobalArgs::default());
        globali.extend(parser.globals.iter().copied());
        nel_parser
            .entry(riga.split(' ').next().unwrap())
            .or_default()
            .extend(parser.own.iter().copied());
    };
    for (riga, nomi) in opzioni() {
        leggi(riga);
        let comando = riga.split(' ').next().unwrap();
        in_tabella
            .entry(comando)
            .or_default()
            .extend(nomi.split(' '));
    }
    for riga in SENZA {
        leggi(riga);
        in_tabella
            .entry(riga.split(' ').next().unwrap())
            .or_default();
    }
    let tutte: BTreeSet<&str> = opzioni().flat_map(|(_, nomi)| nomi.split(' ')).collect();
    assert_eq!(BTreeSet::from_iter(options::KNOWN.iter().copied()), tutte);
    // `random` non ha opzioni sue: nelle tabelle porta le globali.
    assert_eq!(in_tabella.insert("random", BTreeSet::new()), Some(globali));
    assert_eq!(in_tabella, nel_parser);
    for comando in command_names() {
        assert!(
            in_tabella.contains_key(comando) || matches!(comando, "repl" | "completion" | "help"),
            "`{comando}` manca dalle tabelle"
        );
    }
}

#[test]
fn una_riga_del_repl_vince_sull_avvio_e_la_prova_vince_sempre() {
    let leggi = |riga: &str| {
        let argv: Vec<String> = riga.split_whitespace().map(str::to_string).collect();
        parse_cli(&argv).unwrap().global
    };
    for (avvio, riga, atteso) in [
        ("--limit 5 -f json --yes", "", "--limit 5 -f json --yes"),
        (
            "--limit 5 -f json",
            "--limit 2 -f text",
            "--limit 2 -f text",
        ),
        ("--offset 5", "--limit 2", "--offset 5 --limit 2"),
        ("--yes", "--no-input", "--no-input"),
        ("--no-input", "--yes", "--yes"),
        ("--quiet", "--verbose", "--verbose"),
        ("--verbose", "--quiet", "--quiet"),
        ("--color", "--no-color", "--no-color"),
        ("--dry-run", "--yes", "--dry-run --yes"),
        ("--yes", "--dry-run", "--dry-run --yes"),
        ("--vault v", "--vault v", "--vault v"),
        ("--standalone --no-watcher", "", "--standalone --no-watcher"),
    ] {
        let unite = leggi(&format!("{avvio} random")).for_line(&leggi(&format!("random {riga}")));
        assert_eq!(
            format!("{:?}", unite.unwrap()),
            format!("{:?}", leggi(&format!("{atteso} random"))),
            "{avvio} | {riga}"
        );
    }
}

/// Le forme che la guida elenca per `vault` e `pair` si leggono così come sono
/// scritte: `pairs` da solo e `vault known PATH` si rifiutavano.
#[test]
fn le_forme_della_guida_si_leggono() {
    for comando in ["vault", "pair"] {
        let guida = help_text(Some(comando));
        for forma in guida.lines().next().unwrap().split(" | ") {
            let (testa, verbi) = forma.split_once(' ').unwrap();
            assert_eq!(testa, comando, "{forma}");
            let (verbi, resto) = verbi.split_once(' ').unwrap_or((verbi, ""));
            for verbo in verbi.split('|') {
                let riga = format!("{testa} {verbo} {resto}").replace(['[', ']'], "");
                leggi(riga.trim(), &[]).unwrap_or_else(|e| panic!("{riga}: {e}"));
            }
        }
    }
}
