//! I record di supporto dell'app (demo, diagnostica, esportazione,
//! configurazione, guasti della pagina) come serde li scrive: fuori da
//! `ts_mirror_app.rs`, che è al suo tetto di righe.

use fub_abi::error::PluginError;
use fub_app_lib::DemoClosed;
use fub_host::client_faults::{ClientFault, ClientFaultKind, ClientFaultOutcome};
use fub_host::support::{
    ConfigFileKind, ConfigReport, ConfigStatus, DemoOpened, DiagnosticSummary, ExportConsent,
    MachineSummary, RecoverAction, RecoverOutcome, SupportPreview, VaultSummary,
};
use serde_json::{json, Map, Value};

use super::to_value;

/// I campioni, uniti agli altri dal test della fixture dell'app.
pub(super) fn support_samples() -> Map<String, Value> {
    let Value::Object(samples) = json!({
        // Comandi locali dell'app: serializzazione reale dei record di supporto,
        // compresa la versione futura che supera il limite esatto di JS Number.
        "DemoOpened": [
            to_value(DemoOpened { root: "/config/demo-vault".into(), previous: Some("/vault".into()) }),
            to_value(DemoOpened { root: "/config/demo-vault".into(), previous: None }),
        ],
        "DemoClosed": [
            to_value(DemoClosed { errors: vec![PluginError::Io("flush failed".into())], current: Some("/vault".into()) }),
            to_value(DemoClosed { errors: vec![], current: None }),
        ],
        "DiagnosticSummary": [to_value(DiagnosticSummary {
            kind: "cancelled".into(), help: "help.cancelled".into(),
        })],
        "VaultSummary": [to_value(VaultSummary {
            root: "/config/demo-vault".into(),
            watching: true,
            startup_diagnostics: vec![DiagnosticSummary {
                kind: "cancelled".into(), help: "help.cancelled".into(),
            }],
        })],
        "MachineSummary": [to_value(MachineSummary {
            settings_keys: vec!["locale.language".into()],
            known_vaults: 2,
            log_path: None,
        })],
        "SupportPreview": [to_value(SupportPreview {
            v: 1,
            at: 1_700_000_000_000,
            fub: "1.0".into(),
            vault: Some(VaultSummary {
                root: "/config/demo-vault".into(),
                watching: true,
                startup_diagnostics: vec![DiagnosticSummary {
                    kind: "cancelled".into(), help: "help.cancelled".into(),
                }],
            }),
            machine: MachineSummary {
                settings_keys: vec!["locale.language".into()],
                known_vaults: 2,
                log_path: None,
            },
            log_tail: vec![],
            note: "redacted".into(),
        })],
        "ExportConsent": [to_value(ExportConsent {
            acknowledged_preview: true, include_log: false,
            destination: "/outside/support.json".into(),
        })],
        "ConfigFileKind": [
            to_value(ConfigFileKind::MachineSettings),
            to_value(ConfigFileKind::VaultRegistry),
            to_value(ConfigFileKind::ViewState),
        ],
        "ConfigStatus": [
            to_value(ConfigStatus::Healthy),
            to_value(ConfigStatus::Missing),
            to_value(ConfigStatus::Unreadable { reason: "invalid JSON".into() }),
            to_value(ConfigStatus::FutureVersion { found: "9007199254740993".into(), supported: 1 }),
        ],
        "ConfigReport": [to_value(ConfigReport {
            kind: ConfigFileKind::MachineSettings,
            path: "/config/settings.json".into(),
            status: ConfigStatus::FutureVersion { found: "9007199254740993".into(), supported: 1 },
        })],
        "ClientFault": [
            to_value(ClientFault { kind: ClientFaultKind::Error, message: "x is undefined".into(),
                source: Some("app.js:10:4".into()), stack: Some("at f (app.js:10:4)".into()) }),
            to_value(ClientFault { kind: ClientFaultKind::Rejection, message: "rifiutata".into(),
                source: None, stack: None }),
        ],
        "ClientFaultOutcome": [
            to_value(ClientFaultOutcome::Written),
            to_value(ClientFaultOutcome::Repeated),
            to_value(ClientFaultOutcome::OverLimit),
            to_value(ClientFaultOutcome::Off),
        ],
        "RecoverAction": [
            to_value(RecoverAction::BackupOnly),
            to_value(RecoverAction::ResetEmpty),
            to_value(RecoverAction::RestoreBackup { backup: "/config/settings.json.bak".into() }),
        ],
        "RecoverOutcome": [
            to_value(RecoverOutcome { backup: Some("/config/settings.json.bak".into()),
                detail: "restored".into(), restart_required: true }),
            to_value(RecoverOutcome { backup: None,
                detail: "nothing to back up".into(), restart_required: false }),
        ],
    }) else {
        unreachable!("the samples are an object")
    };
    samples
}

/// Una scorciatoia già guardata, com'è nel registro dei vault.
pub(super) fn accordo(chord: &str) -> std::collections::BTreeMap<String, String> {
    [("keys.note.create".to_string(), chord.to_string())].into()
}
