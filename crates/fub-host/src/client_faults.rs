//! **Il registro dei guasti della pagina.**
//!
//! Un'eccezione o un rifiuto che nessuno raccoglie, nella pagina della
//! WebView, in un'app impacchettata non lo vede nessuno: la console non si
//! apre, e quando qualcuno racconta che «un pannello è rimasto vuoto» il log
//! del processo non ne sa niente. Qui la shell lo consegna, e l'host lo scrive
//! nel log di questa macchina (`logs/fub.log`, target [`TARGET`]) accanto alle
//! righe del resto di Fub.
//!
//! Le righe restano sul disco: niente esce dal computer. L'esportazione per il
//! supporto le porta con sé solo se chi la fa la chiede, come il resto del log.
//!
//! Le regole sono qui e non nella pagina, che è un cliente non fidato:
//! - l'impostazione di macchina [`LOG_CLIENT_ERRORS`] le spegne (accesa di
//!   serie): spenta, nessuna riga;
//! - il messaggio e la pila hanno un tetto, tagliati su un carattere intero;
//! - in un minuto si scrivono al più [`PER_MINUTE`] guasti, e lo stesso
//!   guasto ripetuto subito dopo si conta invece di riscriverlo: un errore in
//!   un ciclo di fotogrammi non riempie il disco. Ciò che si tace si dice in
//!   una riga sola, alla prossima che passa;
//! - il testo va nella riga col `Debug` di Rust: un a capo o un carattere di
//!   controllo dentro il messaggio resta scritto come `\n`, e non può fingere
//!   una riga di log in più.

use std::sync::Mutex;

use fub_abi::settings::SettingValue;
use fub_abi::PluginError;

use crate::session::Host;
use crate::settings::LOG_CLIENT_ERRORS;

/// Il target delle righe nel log: quello che `log.verbose` può nominare.
pub const TARGET: &str = "fub.client";
/// Il tetto del messaggio, in byte.
pub const MESSAGE_MAX: usize = 2_000;
/// Il tetto della pila, in byte.
pub const STACK_MAX: usize = 4_000;
/// Il tetto di dove è nato (file, riga, colonna), in byte.
pub const SOURCE_MAX: usize = 300;
/// Quanti guasti si scrivono al più in un minuto.
pub const PER_MINUTE: u32 = 20;
const MINUTE_MS: u64 = 60_000;

/// Che specie di guasto la pagina consegna.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ClientFaultKind {
    /// Un'eccezione non raccolta (`error` sulla finestra).
    Error,
    /// Una promessa rifiutata che nessuno ha raccolto (`unhandledrejection`).
    Rejection,
}

impl ClientFaultKind {
    fn as_str(self) -> &'static str {
        match self {
            ClientFaultKind::Error => "eccezione",
            ClientFaultKind::Rejection => "rifiuto",
        }
    }
}

/// Un guasto della pagina, come la shell lo consegna.
#[derive(Clone, Debug, PartialEq, Eq, serde::Deserialize, serde::Serialize)]
pub struct ClientFault {
    pub kind: ClientFaultKind,
    pub message: String,
    /// Dove è nato, se la pagina lo sa: `file:riga:colonna`.
    #[serde(default)]
    pub source: Option<String>,
    #[serde(default)]
    pub stack: Option<String>,
}

/// Che cosa è successo di un guasto consegnato: serve alle prove, la shell
/// non lo guarda.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ClientFaultOutcome {
    Written,
    /// Lo stesso dell'ultimo, nello stesso minuto: contato.
    Repeated,
    /// Oltre il tetto del minuto: contato.
    OverLimit,
    /// L'impostazione è spenta.
    Off,
}

/// Il conto del minuto in corso.
#[derive(Debug, Default)]
pub(crate) struct ClientFaults {
    state: Mutex<Window>,
}

#[derive(Debug, Default)]
struct Window {
    /// Quando è cominciato il minuto, in millisecondi.
    since: u64,
    written: u32,
    /// Il guasto scritto per ultimo: specie e messaggio già tagliato.
    last: Option<(ClientFaultKind, String)>,
    /// Quanti se ne sono taciuti dall'ultima riga.
    silenced: u32,
}

/// `text` tagliato a `max` byte su un carattere intero, con `…` se si è
/// tagliato.
fn capped(text: &str, max: usize) -> String {
    if text.len() <= max {
        return text.to_string();
    }
    let mut end = max;
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…", &text[..end])
}

impl Host {
    /// Scrive nel log un guasto della pagina, con le regole del modulo: vedi
    /// [`crate::client_faults`].
    pub fn log_client_fault(&self, fault: ClientFault) -> Result<ClientFaultOutcome, PluginError> {
        // Un valore illeggibile vale come quello di serie: acceso.
        let on = !matches!(
            self.machine.effective(LOG_CLIENT_ERRORS),
            Ok((SettingValue::Toggle(false), _))
        );
        if !on {
            return Ok(ClientFaultOutcome::Off);
        }
        let message = capped(&fault.message, MESSAGE_MAX);
        let now = self.clock.now_unix_millis();
        let silenced = {
            let mut window = self
                .client_faults
                .state
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner());
            if now.saturating_sub(window.since) >= MINUTE_MS {
                window.since = now;
                window.written = 0;
                window.last = None;
            }
            if window
                .last
                .as_ref()
                .is_some_and(|(kind, last)| *kind == fault.kind && *last == message)
            {
                window.silenced += 1;
                return Ok(ClientFaultOutcome::Repeated);
            }
            if window.written >= PER_MINUTE {
                window.silenced += 1;
                return Ok(ClientFaultOutcome::OverLimit);
            }
            window.written += 1;
            window.last = Some((fault.kind, message.clone()));
            std::mem::take(&mut window.silenced)
        };
        if silenced > 0 {
            tracing::warn!(target: TARGET, "{silenced} guasti della pagina taciuti: ripetuti, o oltre {PER_MINUTE} al minuto");
        }
        let source = fault.source.as_deref().map(|text| capped(text, SOURCE_MAX));
        let stack = fault.stack.as_deref().map(|text| capped(text, STACK_MAX));
        tracing::error!(
            target: TARGET,
            source = ?source.as_deref().unwrap_or(""),
            stack = ?stack.as_deref().unwrap_or(""),
            "{} nella pagina: {message:?}",
            fault.kind.as_str(),
        );
        Ok(ClientFaultOutcome::Written)
    }
}

#[cfg(test)]
mod tests;
