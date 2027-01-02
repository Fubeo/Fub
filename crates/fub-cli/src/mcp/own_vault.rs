//! Una connessione lavora in un vault solo: il suo.
//!
//! Le radici sono cartelle di quel vault, e giudicano i path relativi di un
//! piano: valgono soltanto se il comando si esegue lì. Quasi tutti i comandi
//! lavorano nel vault di chi li chiama; quelli che ne possono nominare uno
//! nei loro argomenti passano da qui prima della prova e dell'esecuzione.
//!
//! Per la stessa ragione i comandi che lavorano sulla macchina e non sul vault
//! ([`OF_THE_MACHINE`]) sono rifiutati sempre, e non si elencano.
//!
//! La regola è della connessione e non dell'host: per l'app, il clipper e i
//! collegamenti nominare un altro vault aperto è un uso legittimo.

use camino::Utf8Path;
use fub_abi::command::CommandSpec;
use fub_host::automation::{parse_fub_uri, CapturePayloadV1};
use fub_host::capture::CAPTURE_APPLY;
use fub_host::uri_inbox::{known_root, vault_of, without_vault, URI_APPLY, URI_PENDING};
use fub_host::CONNECTOR_TOKEN;
use serde_json::{json, Value};

use crate::commands::{Connection, Failure};

/// I comandi della macchina: i collegamenti in attesa, che sono di tutti i
/// vault e aspettano la persona, e il token di un connettore.
const OF_THE_MACHINE: [&str; 2] = [URI_PENDING, CONNECTOR_TOKEN];

/// I comandi che una connessione può chiamare, fra quelli dell'host.
pub fn offered(mut specs: Vec<CommandSpec>) -> Vec<CommandSpec> {
    specs.retain(|spec| !OF_THE_MACHINE.contains(&spec.id.as_str()));
    specs
}

/// Gli argomenti di `command` dati a `fub_invoke`, con il vault della
/// connessione al posto di quello nominato. Se il nome è il suo (la radice, o
/// il nome che si vede) si toglie, così decide soltanto il selettore della
/// chiamata; se non lo è, il comando è rifiutato. Argomenti che non si leggono
/// restano come sono: li rifiuta il comando, con il suo errore. Un comando
/// della macchina è rifiutato qui, prima di leggerli.
pub fn arguments(c: &Connection, command: &str, given: Option<&Value>) -> Result<Value, Failure> {
    if OF_THE_MACHINE.contains(&command) {
        return Err(Failure::new(
            4,
            "denied",
            format!("`{command}` lavora sulla macchina e non sul vault: un assistente lavora soltanto nel suo vault"),
        ));
    }
    let mut args = match given {
        None | Some(Value::Null) => json!({}),
        Some(Value::Object(map)) => Value::Object(map.clone()),
        Some(_) => return Err(Failure::bad_args("`args` è un oggetto")),
    };
    let field = match command {
        URI_APPLY => "uri",
        CAPTURE_APPLY => "payload_json",
        _ => return Ok(args),
    };
    let Some(raw) = args.get(field).and_then(Value::as_str) else {
        return Ok(args);
    };
    let own = if command == URI_APPLY {
        let Ok(uri) = parse_fub_uri(raw) else {
            return Ok(args);
        };
        let Some(asked) = vault_of(&uri) else {
            return Ok(args);
        };
        check(c, command, asked)?;
        without_vault(raw)
    } else {
        let Ok(mut payload) = serde_json::from_str::<CapturePayloadV1>(raw) else {
            return Ok(args);
        };
        let Some(asked) = payload.target.vault.take() else {
            return Ok(args);
        };
        check(c, command, &asked)?;
        serde_json::to_string(&payload)
            .map_err(|error| Failure::local(format!("payload della cattura: {error}")))?
    };
    args[field] = own.into();
    Ok(args)
}

/// Il rifiuto è lo stesso che il vault nominato ci sia o no.
fn check(c: &Connection, command: &str, asked: &str) -> Result<(), Failure> {
    let own = c
        .host
        .root(c.vault_selector())
        .map_err(|error| Failure::from_plugin(&error))?;
    let named = Utf8Path::new(asked);
    let is_own = named == own
        || match known_root(&c.host, asked) {
            Some(root) => Utf8Path::new(&root) == own,
            // Un'altra scrittura della stessa radice (un collegamento).
            None => named.is_absolute() && named.canonicalize_utf8().is_ok_and(|path| path == own),
        };
    if is_own {
        return Ok(());
    }
    Err(Failure::new(
        4,
        "denied",
        format!("`{command}` nomina il vault `{asked}`, che non è quello di questa connessione: un assistente lavora soltanto nel suo"),
    ))
}
