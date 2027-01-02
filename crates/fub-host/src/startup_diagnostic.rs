//! Un guasto dell'apertura, con davanti ciò a cui appartiene.

use fub_abi::{text::Text, PluginError};

/// Una diagnosi d'avvio. Soggetto e causa restano due testi finché qualcuno
/// non li legge: una frase già composta resterebbe nella lingua di chi l'ha
/// scritta.
#[derive(Clone, Debug)]
pub struct StartupDiagnostic {
    /// Di che cosa parla («Componente «demo.ping»»), se l'errore non lo dice.
    pub subject: Option<Text>,
    /// La causa, con la sua specie.
    pub error: PluginError,
}

impl StartupDiagnostic {
    /// Un errore con davanti il suo soggetto.
    pub fn about(subject: Text, error: PluginError) -> Self {
        Self {
            subject: Some(subject),
            error,
        }
    }

    /// L'errore da mostrare, con i due testi tradotti da `localize`.
    pub(crate) fn said(mut self, localize: impl Fn(&mut Text)) -> PluginError {
        localize(self.error.message_mut());
        if let Some(mut subject) = self.subject {
            localize(&mut subject);
            let message = self.error.message_mut();
            *message = format!("{subject}: {message}").into();
        }
        self.error
    }
}

impl From<PluginError> for StartupDiagnostic {
    fn from(error: PluginError) -> Self {
        Self {
            subject: None,
            error,
        }
    }
}
