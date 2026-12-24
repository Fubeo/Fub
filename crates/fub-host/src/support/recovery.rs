//! Il recovery dei tre file di macchina: lo stato di ciascuno, il backup e il
//! ripristino. Le regole che valgono per tutti stanno in
//! [`recover_config_file`].

use std::io::{Read, Write};

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::PluginError;

use super::write_atomic;

/// Quale file di macchina si sta guardando.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConfigFileKind {
    MachineSettings,
    VaultRegistry,
    ViewState,
}

impl ConfigFileKind {
    /// La versione di schema che questa copia legge e scrive per il file. La
    /// dice chi possiede il formato: ripeterla qui vorrebbe dire chiamare
    /// «futuro» un file sano il giorno in cui il proprietario la alza.
    fn schema_version(self) -> u32 {
        match self {
            ConfigFileKind::MachineSettings => fub_kernel::settings::SCHEMA_VERSION,
            ConfigFileKind::VaultRegistry => crate::vaults::SCHEMA_VERSION,
            ConfigFileKind::ViewState => fub_kernel::viewstate::SCHEMA_VERSION,
        }
        .number()
    }
}

/// Come sta un file di macchina.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct ConfigReport {
    pub kind: ConfigFileKind,
    pub path: String,
    pub status: ConfigStatus,
}

/// Lo stato, detto in chiaro: sano, assente (normale al primo avvio),
/// illeggibile, o scritto da una versione futura.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ConfigStatus {
    Healthy,
    Missing,
    Unreadable { reason: String },
    FutureVersion { found: String, supported: u32 },
}

/// Cosa fare di un file rotto. `BackupOnly` non scrive mai il file: copia i
/// byte attuali in un `.bak` e si ferma. Le altre due fanno backup prima.
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecoverAction {
    BackupOnly,
    RestoreBackup { backup: String },
    ResetEmpty,
}

/// L'esito di un recovery: dove sta il backup e cosa si e` fatto.
#[derive(Clone, Debug, serde::Serialize, serde::Deserialize)]
pub struct RecoverOutcome {
    pub backup: Option<String>,
    pub detail: String,
    pub restart_required: bool,
}

/// Fotografa i tre file di macchina.
///
/// `Missing` non e` un errore: e` un'installazione nuova. `FutureVersion` non
/// si ripara: si dice di aggiornare, e il file non si tocca. Il controllo
/// legge solo il campo `version` (o `v`): mai i valori, mai i contenuti.
pub fn config_health(config_dir: Option<&Utf8Path>) -> Vec<ConfigReport> {
    let Some(dir) = config_dir else {
        return Vec::new();
    };
    machine_files(dir)
        .into_iter()
        .map(|(kind, path)| {
            let status = inspect_config_file(kind, &path);
            ConfigReport {
                kind,
                path: path.to_string(),
                status,
            }
        })
        .collect()
}

/// I tre file di macchina di una cartella di configurazione: gli unici che il
/// recovery tocca.
fn machine_files(dir: &Utf8Path) -> [(ConfigFileKind, Utf8PathBuf); 3] {
    [
        (
            ConfigFileKind::MachineSettings,
            crate::config::machine_settings_path(dir),
        ),
        (
            ConfigFileKind::VaultRegistry,
            crate::config::vault_registry_path(dir),
        ),
        (
            ConfigFileKind::ViewState,
            crate::config::view_states_path(dir),
        ),
    ]
}

/// Legge un file di configurazione e ne dice lo stato senza scriverlo.
fn inspect_config_file(kind: ConfigFileKind, path: &Utf8Path) -> ConfigStatus {
    let supported = kind.schema_version();
    let raw = match std::fs::read(path.as_std_path()) {
        Ok(raw) => raw,
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => return ConfigStatus::Missing,
        Err(and) => {
            return ConfigStatus::Unreadable {
                reason: format!("non riesco a leggere {path}: {and}"),
            }
        }
    };
    let value: serde_json::Value = match serde_json::from_slice(&raw) {
        Ok(value) => value,
        Err(and) => {
            return ConfigStatus::Unreadable {
                reason: format!("{path} non e` un JSON valido: {and}"),
            }
        }
    };
    let found = value
        .get("version")
        .or_else(|| value.get("v"))
        .and_then(serde_json::Value::as_u64);
    match found {
        None => ConfigStatus::Unreadable {
            reason: format!("{path} non ha un campo `version` leggibile"),
        },
        Some(found) if found <= u64::from(supported) => ConfigStatus::Healthy,
        Some(found) => ConfigStatus::FutureVersion {
            found: found.to_string(),
            supported,
        },
    }
}

/// Recupera uno dei tre file di macchina di `config_dir` con backup
/// obbligatorio. Quali file si possono toccare lo decide questa funzione, per
/// ogni chiamante: un altro percorso e` rifiutato prima di leggerlo.
///
/// - Il file attuale (anche corrotto) e` copiato in `<path>.bak.<millis>`
///   prima di qualunque scrittura: il precedente non si perde mai.
/// - `FutureVersion` non si resetta mai: sovrascrivere cio` che una versione
///   nuova ha scritto con uno stato vuoto e` perdita di dati certa.
/// - `ResetEmpty` su un file sano e` rifiutato: azzerare cio` che si legge e`
///   un gesto che non serve a niente e perde le scelte.
/// - Dopo un recovery su `vaults.json` illeggibile serve riavviare: il registro
///   rifiuta di riscrivere cio` che non ha letto (`readable == false`), e solo
///   una riapertura pulisce quel cancello. Lo si dice in chiaro invece di
///   fingere effetto immediato.
pub fn recover_config_file(
    config_dir: Option<&Utf8Path>,
    path: &Utf8Path,
    action: RecoverAction,
) -> Result<RecoverOutcome, PluginError> {
    let Some(dir) = config_dir else {
        return Err(PluginError::Unserved(
            "recovery non disponibile senza una cartella di configurazione".into(),
        ));
    };
    let Some((kind, _)) = machine_files(dir)
        .into_iter()
        .find(|(_, file)| file == path)
    else {
        return Err(PluginError::BadArgs(
            format!("{path} non e` un file di configurazione recuperabile").into(),
        ));
    };
    recover_machine_file(kind, path, action)
}

fn recover_machine_file(
    kind: ConfigFileKind,
    path: &Utf8Path,
    action: RecoverAction,
) -> Result<RecoverOutcome, PluginError> {
    let supported = kind.schema_version();
    let current = match std::fs::read(path.as_std_path()) {
        Ok(bytes) => Some(bytes),
        Err(and) if and.kind() == std::io::ErrorKind::NotFound => None,
        Err(and) => {
            return Err(PluginError::Io(
                format!("non riesco a leggere {path}: {and}").into(),
            ))
        }
    };
    let backup = match &current {
        Some(bytes) => Some(backup_copy(path, bytes)?),
        None => None,
    };
    if !matches!(action, RecoverAction::BackupOnly) {
        if let Some(Ok(value)) = current
            .as_ref()
            .map(|bytes| serde_json::from_slice::<serde_json::Value>(bytes))
        {
            if let Some(version) = value.get("version").or_else(|| value.get("v")) {
                let found = version.as_u64().ok_or_else(|| PluginError::BadArgs(
                    format!("{path} ha una versione non rappresentabile: nessuna scrittura possibile").into()
                ))?;
                if found > u64::from(supported) {
                    return Err(PluginError::BadArgs(
                        format!("{path} e` scritto nella versione {found} (letta fino alla {supported}): aggiorna Fub invece di azzerare").into()
                    ));
                }
            }
        }
    }
    match action {
        RecoverAction::BackupOnly => Ok(RecoverOutcome {
            backup,
            detail: "Backup scritto, file invariato.".to_string(),
            restart_required: false,
        }),
        RecoverAction::RestoreBackup { backup: from } => {
            let from = Utf8PathBuf::from(from);
            let bytes = read_copy_of(path, &from)?;
            // Il backup deve essere almeno un JSON con versione nota: ripristinare
            // byte a caso sopra la configurazione e` un secondo guasto.
            let value: serde_json::Value = serde_json::from_slice(&bytes).map_err(|and| {
                PluginError::BadArgs(format!("backup {from} non valido: {and}").into())
            })?;
            let found = value
                .get("version")
                .or_else(|| value.get("v"))
                .and_then(serde_json::Value::as_u64)
                .ok_or_else(|| {
                    PluginError::BadArgs(format!("backup {from} senza versione leggibile").into())
                })?;
            if found > u64::from(supported) {
                return Err(PluginError::BadArgs(
                    format!("backup {from} e` di una versione futura ({found}): non ripristinato")
                        .into(),
                ));
            }
            write_atomic(path, &bytes)?;
            Ok(RecoverOutcome {
                backup,
                detail: format!("Ripristinato da {from}."),
                restart_required: true,
            })
        }
        RecoverAction::ResetEmpty => {
            // Mai azzerare un file sano; una versione futura o non
            // rappresentabile e` gia` stata rifiutata prima del match.
            if inspect_config_file(kind, path).is_healthy() {
                return Err(PluginError::BadArgs(
                    format!(
                        "{path} si legge: azzerarlo perderebbe le scelte senza riparare niente"
                    )
                    .into(),
                ));
            }
            let empty = empty_config_bytes(kind);
            write_atomic(path, &empty)?;
            Ok(RecoverOutcome {
                backup,
                detail: "File ricreato vuoto (versione corrente), precedente in backup."
                    .to_string(),
                restart_required: true,
            })
        }
    }
}

impl ConfigStatus {
    fn is_healthy(&self) -> bool {
        matches!(self, ConfigStatus::Healthy)
    }
}

/// Che cosa precede, nel nome di una copia, l'istante in cui e` stata fatta.
fn copy_prefix(path: &Utf8Path) -> String {
    format!("{}.bak.", path.file_name().unwrap_or("config"))
}

/// Legge una copia da ripristinare con gli stessi controlli dell'installazione:
/// un file regolare, accanto a `path` e col nome che [`backup_copy`] da` alle
/// copie di quel file.
fn read_copy_of(path: &Utf8Path, from: &Utf8Path) -> Result<Vec<u8>, PluginError> {
    let name = from.file_name().unwrap_or_default();
    if from.parent() != path.parent() || !name.starts_with(&copy_prefix(path)) {
        return Err(PluginError::BadArgs(
            format!("{from} non e` una copia di {path}").into(),
        ));
    }
    let mut bytes = Vec::new();
    crate::regular_file::open_regular(from.as_std_path(), crate::regular_file::Access::Read)
        .and_then(|mut file| file.read_to_end(&mut bytes))
        .map_err(|and| {
            let text = format!("backup {from} non leggibile: {and}").into();
            if crate::regular_file::is_not_regular(&and) {
                PluginError::BadArgs(text)
            } else {
                PluginError::NotFound(text)
            }
        })?;
    Ok(bytes)
}

/// Copia i byte in un backup esclusivo: due recovery nello stesso millisecondo
/// non sovrascrivono il backup precedente.
fn backup_copy(path: &Utf8Path, bytes: &[u8]) -> Result<String, PluginError> {
    let parent = path
        .parent()
        .ok_or_else(|| PluginError::BadArgs("configurazione senza cartella".into()))?;
    let prefix = format!(
        "{}{}.",
        copy_prefix(path),
        fub_kernel::time::now_unix_millis()
    );
    let mut backup = tempfile::Builder::new()
        .prefix(&prefix)
        .tempfile_in(parent.as_std_path())
        .map_err(|and| PluginError::Io(format!("non riesco a salvare {path}: {and}").into()))?;
    backup
        .write_all(bytes)
        .and_then(|()| backup.as_file().sync_all())
        .map_err(|and| PluginError::Io(format!("non riesco a salvare {path}: {and}").into()))?;
    let (_, persisted) = backup.keep().map_err(|and| {
        PluginError::Io(format!("non riesco a conservare il backup di {path}: {and}").into())
    })?;
    let persisted = Utf8PathBuf::from_path_buf(persisted)
        .map_err(|_| PluginError::BadArgs("percorso del backup non UTF-8".into()))?;
    Ok(persisted.to_string())
}

/// Il contenuto vuoto per ciascun file, nella sua forma con versione.
fn empty_config_bytes(kind: ConfigFileKind) -> Vec<u8> {
    let version = kind.schema_version();
    let body = match kind {
        ConfigFileKind::MachineSettings => {
            serde_json::json!({ "version": version, "values": {} })
        }
        ConfigFileKind::VaultRegistry => serde_json::json!({ "version": version, "vaults": [] }),
        ConfigFileKind::ViewState => serde_json::json!({ "version": version, "vaults": {} }),
    };
    serde_json::to_vec_pretty(&body).unwrap_or_else(|_| b"{}".to_vec())
}

#[cfg(test)]
#[path = "recovery_tests.rs"]
mod tests;
