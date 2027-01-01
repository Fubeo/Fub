//! Perché un montaggio non riesce, e come lo legge chi accende il componente.

use fub_abi::text::{Arg, Text};
use fub_abi::PluginError;
use fub_kernel::RegistryError;

/// Perché un bundle non è montato.
#[derive(Debug)]
pub enum BundleError {
    Abi { id: String, declared: String },
    Declaration(RegistryError),
    Unknown(String),
    Preparation { id: String, error: String },
    Activation { id: String, error: PluginError },
    Registration { id: String, error: Text },
}

impl std::fmt::Display for BundleError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            BundleError::Abi { id, declared } => write!(
                f,
                "`{id}` speaks contract `{declared}`, but this host speaks `{}`: will not mount",
                fub_abi::traits::ABI_VERSION
            ),
            BundleError::Declaration(error) => write!(f, "{error}"),
            BundleError::Unknown(id) => {
                write!(f, "`{id}` is not a bundle this host knows how to mount")
            }
            BundleError::Preparation { id, error } => {
                write!(f, "`{id}` could not be prepared: {error}")
            }
            BundleError::Activation { id, error } => {
                write!(f, "`{id}` did not activate: {error}")
            }
            BundleError::Registration { id, error } => {
                write!(f, "`{id}` did not register atomically: {error}")
            }
        }
    }
}

impl std::error::Error for BundleError {}

impl From<BundleError> for PluginError {
    fn from(error: BundleError) -> Self {
        match error {
            BundleError::Abi { .. } => PluginError::Unserved(error.to_string().into()),
            BundleError::Unknown(_) => PluginError::NotFound(error.to_string().into()),
            // Una causa che è una chiave resta com'è: una frase composta qui
            // mostrerebbe il nome della chiave.
            BundleError::Activation { mut error, id } => {
                if let Text::Literal(cause) = error.message() {
                    *error.message_mut() = Text::message(
                        "host.bundle.not_activated",
                        vec![Arg::text("id", id), Arg::text("error", cause.as_str())],
                    );
                }
                error
            }
            BundleError::Registration {
                error: error @ Text::Message(_),
                ..
            } => PluginError::Internal(error),
            BundleError::Declaration(_)
            | BundleError::Preparation { .. }
            | BundleError::Registration { .. } => PluginError::Internal(error.to_string().into()),
        }
    }
}

/// Aggiunge a una causa ciò che non si è ritirato. Accanto a una chiave, che
/// si traduce intera, quel resto va solo nei log.
pub(super) fn with_rollback(cause: &mut Text, rollback: &str) {
    if rollback.is_empty() {
        return;
    }
    match cause {
        Text::Literal(said) => said.push_str(rollback),
        Text::Message(_) => tracing::warn!(target: "fub.host", "{cause}{rollback}"),
    }
}
