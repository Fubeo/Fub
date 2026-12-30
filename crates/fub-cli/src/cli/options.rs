//! Le opzioni di un comando come tabella: ogni voce dice i nomi, che cosa
//! prende e dove finisce. Un ciclo solo le legge tutte ([`Parser::options`]),
//! e la stessa tabella dice quali nomi il comando conosce.

use super::{split_flag, GlobalArgs};

/// I nomi delle opzioni di tutti i comandi. Al posto di un valore dimenticato
/// può stare anche l'opzione di un altro comando: `--text --recursive`. Una
/// prova la confronta con le tabelle.
#[rustfmt::skip]
pub(super) const KNOWN: &[&str] = &[
    "action", "anche-questi", "append", "apply", "args", "at",
    "automation-read-root", "automation-write-root", "backlinks", "base", "browser", "code-file",
    "color", "config-dir", "daily", "date", "disable", "dry-run",
    "enable", "enroll", "execute", "extension-id", "f", "field",
    "file", "folder", "force", "format", "from", "get",
    "health", "instance", "interval", "jobs", "json", "key",
    "kind", "light", "limit", "list", "mode", "model",
    "n", "name", "neighbors", "no-color", "no-input", "no-watcher",
    "note", "offset", "over-remote", "params", "password-file", "path", "payload",
    "phrase", "plan", "prepend", "prop", "property", "q",
    "quiet", "r", "read", "recursive", "remove", "reset",
    "resolve", "revision", "select", "session", "set", "site",
    "source-url", "standalone", "startup", "status", "stdin", "tag",
    "template", "text", "text-file", "tieni", "title", "to-version",
    "toggle", "togli", "uninstall", "url", "v", "vault",
    "verbose", "version", "y", "yes",
];

pub(super) struct Parser<'a> {
    argv: &'a [String],
    pos: usize,
    /// I nomi delle opzioni globali e quelli del comando in corso: ciò che
    /// non si prende per il valore di un'opzione ([`Parser::is_option`]).
    pub(super) globals: Vec<&'static str>,
    pub(super) own: Vec<&'static str>,
}

/// Un'opzione: i suoi nomi (il primo è quello dei messaggi) e il suo valore.
pub(super) struct Opt<'t> {
    names: &'static [&'static str],
    /// Prende anche il primo argomento senza trattino, finché è vuota.
    positional: bool,
    target: Target<'t>,
}

type Each<'t> = Box<dyn FnMut(&str) -> Result<(), String> + 't>;
type Number<'t> = Box<dyn FnMut(Option<&str>) -> Result<(), String> + 't>;

enum Target<'t> {
    Flag(&'t mut bool),
    Count(&'t mut usize),
    One(&'t mut Option<String>, Wants),
    Many(&'t mut Vec<String>, Wants),
    Each(Each<'t>, Wants),
    Number(Number<'t>),
}

/// Che cosa vuole un'opzione con un valore: le parole dell'errore
/// («--set vuole chiave=valore»), se il testo vuoto è un valore, e se è un
/// nome ([`Opt::name`]) o un testo libero.
#[derive(Clone, Copy)]
struct Wants {
    what: &'static str,
    empty: bool,
    name: bool,
}

const ANY_TEXT: Wants = Wants {
    what: "un valore",
    empty: true,
    name: false,
};

/// Un testo non vuoto; `what` lo nomina nell'errore.
fn filled(what: &'static str) -> Wants {
    Wants {
        what,
        empty: false,
        name: false,
    }
}

impl<'t> Opt<'t> {
    fn new(names: &'static [&'static str], target: Target<'t>) -> Self {
        Opt {
            names,
            positional: false,
            target,
        }
    }
    /// Senza valore: `--force`.
    pub(super) fn flag(names: &'static [&'static str], to: &'t mut bool) -> Self {
        Opt::new(names, Target::Flag(to))
    }
    /// Senza valore, contando quante volte è detta.
    pub(super) fn count(names: &'static [&'static str], to: &'t mut usize) -> Self {
        Opt::new(names, Target::Count(to))
    }
    /// Un testo, anche vuoto: `--text ""`.
    pub(super) fn text(names: &'static [&'static str], to: &'t mut Option<String>) -> Self {
        Opt::new(names, Target::One(to, ANY_TEXT))
    }
    /// Un testo, anche vuoto, ripetibile.
    pub(super) fn texts(names: &'static [&'static str], to: &'t mut Vec<String>) -> Self {
        Opt::new(names, Target::Many(to, ANY_TEXT))
    }
    /// Un valore che non può essere vuoto; `what` lo nomina nell'errore.
    pub(super) fn value(
        names: &'static [&'static str],
        what: &'static str,
        to: &'t mut Option<String>,
    ) -> Self {
        Opt::new(names, Target::One(to, filled(what)))
    }
    /// Un valore non vuoto, ripetibile.
    pub(super) fn values(
        names: &'static [&'static str],
        what: &'static str,
        to: &'t mut Vec<String>,
    ) -> Self {
        Opt::new(names, Target::Many(to, filled(what)))
    }
    /// Un valore che il comando controlla da sé, vuoto compreso.
    pub(super) fn each(
        names: &'static [&'static str],
        what: &'static str,
        take: impl FnMut(&str) -> Result<(), String> + 't,
    ) -> Self {
        Opt::new(
            names,
            Target::Each(Box::new(take), Wants { what, ..ANY_TEXT }),
        )
    }
    /// Un numero: lo legge `take`, che riceve `None` se il valore manca. Il
    /// nome di un'opzione non è un numero, quindi lo rifiuta già la lettura.
    pub(super) fn number(
        names: &'static [&'static str],
        take: impl FnMut(Option<&str>) -> Result<(), String> + 't,
    ) -> Self {
        Opt::new(names, Target::Number(Box::new(take)))
    }
    /// L'argomento senza trattino: `create NOME`. Da solo non ha nomi.
    pub(super) fn argument(to: &'t mut Option<String>) -> Self {
        Opt::text(&[], to).or_argument()
    }
    pub(super) fn or_argument(mut self) -> Self {
        self.positional = true;
        self
    }
    /// Il valore è un nome, una cartella, un percorso o una parola fissa, non un
    /// testo libero: `--parola` al suo posto è sempre un valore dimenticato.
    pub(super) fn name(mut self) -> Self {
        match &mut self.target {
            Target::One(_, wants) | Target::Many(_, wants) | Target::Each(_, wants) => {
                wants.name = true
            }
            Target::Flag(_) | Target::Count(_) | Target::Number(_) => {}
        }
        self
    }
    fn free_argument(&mut self) -> Option<&mut Option<String>> {
        match &mut self.target {
            Target::One(to, _) if self.positional && to.is_none() => Some(to),
            _ => None,
        }
    }
}

fn names(table: &[Opt]) -> Vec<&'static str> {
    table.iter().flat_map(|opt| opt.names).copied().collect()
}

impl<'a> Parser<'a> {
    pub(super) fn new(argv: &'a [String]) -> Self {
        Parser {
            argv,
            pos: 0,
            globals: names(&global_options(&mut GlobalArgs::default())),
            own: Vec::new(),
        }
    }
    pub(super) fn peek(&self) -> Option<&'a str> {
        self.argv.get(self.pos).map(|s| s.as_str())
    }
    pub(super) fn next(&mut self) -> Option<&'a str> {
        let value = self.peek();
        if value.is_some() {
            self.pos += 1;
        }
        value
    }

    /// Un argomento che può mancare. Dopo `--` ha qualunque nome:
    /// `create -- --nota`.
    pub(super) fn optional(&mut self) -> Option<&'a str> {
        match self.peek()? {
            "--" => {
                let value = self.argv.get(self.pos + 1)?;
                self.pos += 2;
                Some(value)
            }
            arg if arg.starts_with('-') => None,
            _ => self.next(),
        }
    }

    /// Un argomento che il comando vuole; `missing` è l'errore se non c'è.
    /// Un'opzione al suo posto, anche sconosciuta, è un argomento dimenticato:
    /// `write --dry-run --text x` non scrive una nota `--dry-run`, e
    /// `write -force` nemmeno una nota `-force`.
    pub(super) fn required(&mut self, missing: &str) -> Result<&'a str, String> {
        self.wanted(missing, false)
    }

    /// Come [`Parser::required`], per una ricerca: `-parola` ne esclude una.
    pub(super) fn required_query(&mut self, missing: &str) -> Result<&'a str, String> {
        self.wanted(missing, true)
    }

    fn wanted(&mut self, missing: &str, query: bool) -> Result<&'a str, String> {
        if let Some(value) = self.optional() {
            return Ok(value);
        }
        match self.peek() {
            None | Some("--") => Err(missing.to_string()),
            Some(arg)
                if arg.starts_with("--")
                    || (!query && arg[1..].starts_with(char::is_alphabetic))
                    || split_flag(arg).is_some_and(|(name, _)| name.chars().count() == 1) =>
            {
                Err(format!(
                    "{missing}, non `{arg}` (se comincia davvero così si scrive dopo `--`)"
                ))
            }
            Some(_) => self.next().ok_or_else(|| missing.to_string()),
        }
    }

    /// Le opzioni del comando, finché gli argomenti sono suoi.
    pub(super) fn options(&mut self, mut table: Vec<Opt>) -> Result<(), String> {
        self.own = names(&table);
        self.read(&mut table)
    }
    /// Le opzioni globali, finché gli argomenti sono globali.
    pub(super) fn global_options(&mut self, global: &mut GlobalArgs) -> Result<(), String> {
        self.read(&mut global_options(global))
    }

    fn read(&mut self, table: &mut [Opt]) -> Result<(), String> {
        while let Some(arg) = self.peek() {
            if arg == "--" || !arg.starts_with('-') {
                let Some(to) = table.iter_mut().find_map(Opt::free_argument) else {
                    break;
                };
                let Some(value) = self.optional() else {
                    break;
                };
                *to = Some(value.to_string());
                continue;
            }
            let Some((name, inline)) = split_flag(arg) else {
                break;
            };
            let Some(opt) = table.iter_mut().find(|opt| opt.names.contains(&name)) else {
                break;
            };
            self.next();
            let flag = opt.names[0];
            let no_value = || match inline {
                Some(_) => Err(format!("--{flag} non prende valori")),
                None => Ok(()),
            };
            match &mut opt.target {
                Target::Flag(to) => {
                    no_value()?;
                    **to = true;
                }
                Target::Count(to) => {
                    no_value()?;
                    **to += 1;
                }
                Target::One(to, wants) => {
                    **to = Some(self.value(flag, inline, *wants)?.to_string());
                }
                Target::Many(to, wants) => {
                    to.push(self.value(flag, inline, *wants)?.to_string());
                }
                Target::Each(take, wants) => take(self.value(flag, inline, *wants)?)?,
                Target::Number(take) => take(inline.or_else(|| self.next()))?,
            }
        }
        Ok(())
    }

    /// Il valore di `--flag`: quello dopo `=` com'è, altrimenti l'argomento
    /// che segue, purché non sia a sua volta un'opzione.
    fn value(
        &mut self,
        flag: &str,
        inline: Option<&'a str>,
        wants: Wants,
    ) -> Result<&'a str, String> {
        let missing = format!("--{flag} vuole {}", wants.what);
        let value = inline.or_else(|| self.next());
        if let Some(option) = value.filter(|next| inline.is_none() && self.is_option(next, wants)) {
            return Err(format!(
                "{missing}, non `{option}` (per un testo così: `--{flag}={option}`)"
            ));
        }
        value
            .filter(|value| wants.empty || !value.is_empty())
            .ok_or(missing)
    }

    /// `token`, staccato, è un'opzione al posto del valore: una che questo
    /// comando conosce (`--nome`, anche col suo `=`, o `-n` da solo), una di un
    /// altro comando se è tutto lì (`--nome=3`, senza spazi) e, dove si vuole un
    /// nome, qualunque `--parola`. Il resto è un testo: `---`, `- voce`, `-n=3
    /// mele`, un'opzione che nessuno ha, e `-parola`, che nella barra di ricerca
    /// esclude una parola. Un valore uguale a un'opzione si scrive dopo `=`:
    /// `--text=--force`.
    fn is_option(&self, token: &str, wants: Wants) -> bool {
        let Some((name, inline)) = split_flag(token) else {
            return false;
        };
        let own = self.own.contains(&name) || self.globals.contains(&name);
        match token.strip_prefix("--") {
            Some(word) => {
                own || (wants.name && word.starts_with(char::is_alphabetic))
                    || (KNOWN.contains(&name) && !token.contains(char::is_whitespace))
            }
            None => own && name.len() == 1 && inline.is_none(),
        }
    }
}

/// Le opzioni che ogni comando accetta, prima e dopo il suo nome.
fn global_options(global: &mut GlobalArgs) -> Vec<Opt<'_>> {
    vec![
        Opt::each(&["vault", "v"], "un valore", |v| {
            if v.trim().is_empty() {
                return Err("--vault vuoto".to_string());
            }
            global.vault = Some(v.to_string());
            Ok(())
        })
        .name(),
        Opt::text(&["format", "f"], &mut global.format).name(),
        Opt::text(&["config-dir"], &mut global.config_dir).name(),
        Opt::flag(&["no-watcher"], &mut global.no_watcher),
        Opt::flag(&["standalone"], &mut global.standalone),
        Opt::flag(&["quiet", "q"], &mut global.quiet),
        Opt::flag(&["verbose"], &mut global.verbose),
        Opt::flag(&["no-color"], &mut global.no_color),
        Opt::flag(&["color"], &mut global.color),
        Opt::flag(&["yes", "y"], &mut global.yes),
        Opt::flag(&["no-input"], &mut global.no_input),
        Opt::flag(&["dry-run", "n"], &mut global.dry_run),
        Opt::number(&["limit"], |raw| {
            global.limit = Some(natural("--limit", raw)?);
            Ok(())
        }),
        Opt::number(&["offset"], |raw| {
            global.offset = Some(natural("--offset", raw)?);
            Ok(())
        }),
    ]
}

fn natural(flag: &str, raw: Option<&str>) -> Result<u32, String> {
    raw.ok_or_else(|| format!("{flag} vuole un valore"))?
        .parse()
        .map_err(|_| format!("{flag} vuole un intero >= 0"))
}
