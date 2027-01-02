//! Gli errori dei lavori in background, nella lingua di chi guarda.
//!
//! L'errore di un lavoro può portare una chiave di due cataloghi: quello del
//! bundle che l'ha scritto, o quello di core, se a dire di no è stato l'host
//! (`host.job.cancelled`, `host.turn.cycle`). Chiedere la chiave al catalogo
//! sbagliato la lascia nuda, quindi la scelta sta qui, in un posto solo.
//!
//! Il catalogo di core si prende dal codice e non dal bundle `fub.core`: il
//! runner risponde anche quando il workspace è avvelenato.

use std::sync::LazyLock;

use fub_abi::locale::Locale;
use fub_abi::text::{StringCatalog, Strings};
use fub_abi::PluginError;
use fub_kernel::Workspace;

use crate::settings::{core_catalog_assembled, CORE_DEFAULT_LOCALE};

/// Montato al primo errore e tenuto: un componente che insiste dopo un
/// annullamento riceve questo rifiuto a ogni giro.
static CORE: LazyLock<Vec<StringCatalog>> = LazyLock::new(core_catalog_assembled);

/// Risolve una frase dell'host; un errore con la chiave di un bundle resta
/// com'è, e la risposta dice se la frase era dell'host.
pub(crate) fn speak_core(locale: &Locale, error: &mut PluginError) -> bool {
    let strings = Strings::new(&CORE, CORE_DEFAULT_LOCALE, locale);
    let ours = error.message().as_message().is_some_and(|message| {
        message.key.starts_with("host.") && strings.template(&message.key).is_some()
    });
    if ours {
        strings.localize(error);
    }
    ours
}

/// Risolve l'errore di `plugin`: una frase dell'host col catalogo di core,
/// ogni altra col catalogo del bundle.
pub(crate) fn speak(ws: &Workspace, plugin: &str, error: &mut PluginError) {
    if error.message().as_message().is_some() && !speak_core(&ws.locale(), error) {
        ws.localize_as(plugin, error);
    }
}
