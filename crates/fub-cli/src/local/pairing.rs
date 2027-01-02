//! I file di configurazione del proprietario e il comando `pairing`.

use crate::cli::{GlobalArgs, PairAction};
use crate::commands::Failure;
use crate::output::envelope_ok;
use crate::output::OutputFormat;
use base64::Engine;
use fub_host::automation::{pair_lines, PairEntry, PairLine};

use super::documents::items_len;

pub fn config_path(global: &GlobalArgs, name: &str) -> Result<std::path::PathBuf, Failure> {
    if let Some(dir) = global
        .config_dir
        .as_deref()
        .filter(|s| !s.trim().is_empty())
    {
        return Ok(std::path::PathBuf::from(dir).join(name));
    }
    if let Ok(dir) = std::env::var("FUB_CONFIG_DIR") {
        if !dir.trim().is_empty() {
            return Ok(std::path::PathBuf::from(dir).join(name));
        }
    }
    if let Some(dir) = fub_host::config_dir() {
        return Ok(std::path::PathBuf::from(dir.as_str()).join(name));
    }
    if let Ok(home) = std::env::var("HOME") {
        if !home.trim().is_empty() {
            return Ok(std::path::PathBuf::from(home)
                .join(".config")
                .join("fub")
                .join(name));
        }
    }
    Err(Failure::local("nessuna config dir"))
}

/// Le voci del file, comprese quelle che non si capiscono: non danno niente, ma
/// chi riscrive il file le lascia dove sono.
fn load_lines(global: &GlobalArgs) -> Result<Vec<PairLine>, Failure> {
    let path = config_path(global, "clipper-pairing.json")?;
    // Soltanto un file assente è «nessun abbinamento»: un file che non si
    // legge, letto come vuoto, sarebbe riscritto dal prossimo `pair` con il
    // solo abbinamento nuovo.
    // Come il cancello del native host: un collegamento o un file che non è
    // regolare non è il file degli abbinamenti, e non si legge attraverso.
    // La regola vale all'apertura (`fub_host::regular_file`), non in un
    // controllo prima: fra le due cose un collegamento può prendere il posto
    // del file.
    let opened = fub_host::regular_file::open_regular(&path, fub_host::regular_file::Access::Read);
    let mut file = match opened {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(e) if fub_host::regular_file::is_not_regular(&e) => {
            return Err(Failure::new(
                4,
                "denied",
                "pairing: il file non è un file regolare",
            ));
        }
        Err(e) => return Err(Failure::local(format!("pairing illeggibile: {e}"))),
    };
    let mut raw = String::new();
    std::io::Read::read_to_string(&mut file, &mut raw)
        .map_err(|e| Failure::local(format!("pairing illeggibile: {e}")))?;
    let value: serde_json::Value = serde_json::from_str(&raw)
        .map_err(|e| Failure::local(format!("pairing illeggibile: {e}")))?;
    pair_lines(&value).map_err(|e| Failure::local(format!("pairing non valido: {}", e.message())))
}

pub fn save_owner_file(path: &std::path::Path, bytes: &[u8]) -> Result<(), Failure> {
    use std::io::Write;
    let parent = path
        .parent()
        .ok_or_else(|| Failure::bad_args("file senza directory"))?;
    std::fs::create_dir_all(parent).map_err(|e| Failure::local(format!("config dir: {e}")))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_symlink()) {
            return Err(Failure::new(4, "denied", "secret file è symlink"));
        }
        let meta =
            std::fs::metadata(parent).map_err(|e| Failure::local(format!("config dir: {e}")))?;
        if meta.permissions().mode() & 0o077 != 0 {
            std::fs::set_permissions(parent, std::fs::Permissions::from_mode(0o700))
                .map_err(|e| Failure::local(format!("config dir permessi: {e}")))?;
        }
    }
    use ring::rand::SecureRandom;
    let mut suffix = [0u8; 12];
    ring::rand::SystemRandom::new()
        .fill(&mut suffix)
        .map_err(|_| Failure::local("random non disponibile"))?;
    let suffix = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(suffix);
    let tmp = path.with_extension(format!("tmp-{suffix}"));
    #[cfg(unix)]
    let file = {
        use std::os::unix::fs::OpenOptionsExt;
        std::fs::OpenOptions::new()
            .write(true)
            .create_new(true)
            .mode(0o600)
            .open(&tmp)
    };
    #[cfg(not(unix))]
    let file = std::fs::OpenOptions::new()
        .write(true)
        .create_new(true)
        .open(&tmp);
    let mut file = file.map_err(|e| Failure::local(format!("secret file: {e}")))?;
    let written = (|| -> std::io::Result<()> {
        file.write_all(bytes)?;
        file.sync_all()?;
        std::fs::rename(&tmp, path)?;
        // Su Windows una cartella non si apre come file: la rename resta
        // quella ordinaria (decisione 0202).
        #[cfg(not(windows))]
        std::fs::File::open(parent)?.sync_all()?;
        Ok(())
    })();
    if written.is_err() {
        let _ = std::fs::remove_file(&tmp);
    }
    written.map_err(|e| Failure::local(format!("secret file: {e}")))
}

fn save_lines(global: &GlobalArgs, lines: &[PairLine]) -> Result<(), Failure> {
    let pairs: Vec<&serde_json::Value> = lines.iter().map(|line| &line.raw).collect();
    let path = config_path(global, "clipper-pairing.json")?;
    let bytes = serde_json::to_vec_pretty(&serde_json::json!({ "pairs": pairs }))
        .map_err(|e| Failure::local(format!("pairing: {e}")))?;
    save_owner_file(&path, &bytes)
}

pub fn pairing(
    global: &GlobalArgs,
    _format: &OutputFormat,
    action: PairAction,
    print: impl Fn(&serde_json::Value),
) -> Result<(), Failure> {
    match action {
        PairAction::Add {
            extension_id,
            vault,
            folder,
        } => {
            use fub_host::automation::{
                CaptureEnvelope, CaptureMode, CapturePayloadV1, CaptureTarget, CLIPPER_ORIGIN,
            };
            fub_host::automation::validate_envelope(&CaptureEnvelope {
                nonce: "pair-check".to_string(),
                origin: CLIPPER_ORIGIN.to_string(),
                extension_id: Some(extension_id.clone()),
                timestamp_ms: None,
            })
            .map_err(|e| Failure::from_automation(&e))?;
            if folder
                .as_deref()
                .is_some_and(|f| f.starts_with('/') || f.starts_with('\\'))
            {
                return Err(Failure::bad_args("cartella pairing relativa"));
            }
            fub_host::automation::validate_capture_v1(&CapturePayloadV1 {
                v: 1,
                title: "pair-check".to_string(),
                markdown: "pair-check".to_string(),
                source_url: None,
                properties: None,
                target: CaptureTarget {
                    vault: vault.clone(),
                    folder: folder.clone(),
                    note: None,
                    mode: CaptureMode::Create,
                },
            })
            .map_err(|e| Failure::from_automation(&e))?;
            let new = PairEntry {
                extension_id: extension_id.clone(),
                vault: vault.clone(),
                folder: folder.clone(),
            };
            let mut lines = load_lines(global)?;
            lines.retain(|line| line.entry.as_ref() != Ok(&new));
            let wider = lines
                .iter()
                .filter_map(|line| line.entry.as_ref().ok())
                .any(|entry| entry.is_wider_than(&new));
            lines.push(PairLine {
                raw: serde_json::json!(new),
                entry: Ok(new),
            });
            let mut answer = if global.dry_run {
                serde_json::json!({
                    "dry_run": true, "would_pair": extension_id, "vault": vault, "folder": folder,
                })
            } else {
                save_lines(global, &lines)?;
                serde_json::json!({ "paired": extension_id, "vault": vault, "folder": folder })
            };
            if wider {
                answer["warning"] = format!(
                    "`{extension_id}` ha già un abbinamento più largo, che resta valido: può \
                     scrivere anche fuori da questo. Per toglierlo: `fub-cli pair unpair \
                     --extension-id {extension_id}`, che toglie tutti i suoi abbinamenti, e poi \
                     di nuovo questo comando"
                )
                .into();
            }
            print(&envelope_ok(answer));
            Ok(())
        }
        PairAction::List => {
            let items: Vec<serde_json::Value> = load_lines(global)?
                .into_iter()
                .map(|line| match line.entry {
                    Ok(entry) => serde_json::json!(entry),
                    Err(why) => serde_json::json!({ "entry": line.raw, "invalid": why }),
                })
                .collect();
            print(&envelope_ok(
                serde_json::json!({ "items": items, "total": items_len(&items) }),
            ));
            Ok(())
        }
        PairAction::Remove { extension_id } => {
            let mut lines = load_lines(global)?;
            let before = lines.len();
            // Dalla voce com'è scritta: si toglie anche una che non si capisce.
            lines.retain(|line| line.raw["extension_id"] != extension_id.as_str());
            let removed = before - lines.len();
            if global.dry_run {
                print(&envelope_ok(serde_json::json!({
                    "dry_run": true, "would_unpair": extension_id, "would_remove": removed,
                })));
                return Ok(());
            }
            save_lines(global, &lines)?;
            print(&envelope_ok(
                serde_json::json!({ "unpaired": extension_id, "removed": removed }),
            ));
            Ok(())
        }
    }
}
