//! Il pairing dell'host nativo: chi può scrivere senza chiedere ogni volta, e
//! dove.
//!
//! Sono due domande separate. **Chi** lo dicono la busta e il vault, prima di
//! aprire qualunque cosa ([`nm_pairing_gate`]). **Dove** lo dice il documento
//! che si scriverà davvero, che conosce soltanto chi lo scrive: la giornaliera,
//! la cartella predefinita e il nome preso dal titolo non stanno nella
//! richiesta. Per questo il cancello non legge `folder` e `note`: dà un
//! [`PairScope`], e chi scrive gli chiede del documento
//! ([`PairScope::admits`]) prima di toccare il vault.

use std::path::{Path, PathBuf};

use fub_abi::model::DocId;
use fub_abi::rules::{folders, path_policy};
use serde::{Deserialize, Deserializer, Serialize};

use super::{AutomationError, CaptureEnvelope};

/// Voce di pairing: extension-id + ambito opzionale. `vault`/`folder`
/// assenti = jolly su quell'asse; presenti = vincolo.
///
/// Un vincolo scritto male non è un vincolo assente: una chiave sconosciuta
/// (`"Folder"`) o un `null` rendono la voce illeggibile, e una voce illeggibile
/// non dà niente ([`pair_lines`]).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PairEntry {
    pub extension_id: String,
    #[serde(
        default,
        deserialize_with = "written",
        skip_serializing_if = "Option::is_none"
    )]
    pub vault: Option<String>,
    #[serde(
        default,
        deserialize_with = "written",
        skip_serializing_if = "Option::is_none"
    )]
    pub folder: Option<String>,
}

/// Un vincolo che c'è è un testo: `null` è un errore, non «nessun vincolo».
fn written<'de, D: Deserializer<'de>>(value: D) -> Result<Option<String>, D::Error> {
    String::deserialize(value).map(Some)
}

impl PairEntry {
    /// Questa voce permette già, alla stessa estensione, più di `new` in un
    /// vault che `new` nomina: finché c'è, `new` non restringe niente.
    pub fn is_wider_than(&self, new: &PairEntry) -> bool {
        if self.extension_id != new.extension_id
            || !(self.vault.is_none() || new.vault.is_none() || self.vault == new.vault)
        {
            return false;
        }
        // `None` = tutto il vault; una cartella scritta male non dà niente.
        let place = |entry: &PairEntry| match entry.folder.as_deref() {
            None | Some("") => Some(None),
            Some(folder) => named_folder(folder).map(Some),
        };
        let (Some(own), Some(asked)) = (place(self), place(new)) else {
            return false;
        };
        if own == asked {
            return self.vault.is_none() && new.vault.is_some();
        }
        match (own, asked) {
            (None, _) => true,
            (Some(own), Some(asked)) => folders::within(&own, &asked, true),
            (Some(_), None) => false,
        }
    }
}

/// Una voce del file degli abbinamenti: com'è scritta, e che cosa se ne legge.
#[derive(Clone, Debug)]
pub struct PairLine {
    pub raw: serde_json::Value,
    /// L'accoppiamento, o perché la voce non si capisce.
    pub entry: Result<PairEntry, String>,
}

/// Le voci del file degli abbinamenti, giudicate una per una: quella che non si
/// capisce non dà niente, e non toglie il consenso alle altre.
pub fn pair_lines(file: &serde_json::Value) -> Result<Vec<PairLine>, AutomationError> {
    let Some(pairs) = file.get("pairs") else {
        return Ok(Vec::new());
    };
    let pairs = pairs
        .as_array()
        .ok_or_else(|| AutomationError::bad_args("`pairs` non è un elenco"))?;
    Ok(pairs
        .iter()
        .map(|raw| PairLine {
            raw: raw.clone(),
            entry: PairEntry::deserialize(raw).map_err(|why| why.to_string()),
        })
        .collect())
}

/// Dove può scrivere un'estensione accoppiata, in un vault.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum PairScope {
    /// Dappertutto: un accoppiamento senza cartella.
    WholeVault,
    /// Soltanto dentro queste cartelle, a qualunque profondità.
    Folders(Vec<String>),
}

impl PairScope {
    /// L'ambito delle coppie di `extension_id` che valgono per `vault`; `None`
    /// se non ce n'è nessuna, cioè se manca il consenso.
    ///
    /// Una coppia senza vault vale per i vault che Fub conosce già su questo
    /// computer, e se `vault` lo è lo dice `known`: il nome del vault lo sceglie
    /// la richiesta, e una cartella qualsiasi del disco non è un vault perché
    /// qualcuno la nomina. Una coppia col vault ha già scelto chi l'ha scritta.
    ///
    /// Tutto il vault lo dà soltanto una cartella che manca o che è vuota
    /// davvero. Una che si svuota normalizzandola (`/`, `/ /`) è scritta male,
    /// e quella coppia non permette niente.
    pub fn of(
        pairs: &[PairEntry],
        extension_id: &str,
        vault: Option<&str>,
        known: bool,
    ) -> Option<PairScope> {
        let mut own = pairs
            .iter()
            .filter(|pair| pair.extension_id == extension_id)
            // Vault assente nella richiesta: il chiamante userà quello
            // accoppiato; il vincolo resta soddisfatto.
            .filter(|pair| match pair.vault.as_deref() {
                None => known,
                Some(own) => vault.is_none_or(|vault| vault == own),
            })
            .map(|pair| pair.folder.as_deref().unwrap_or(""))
            .peekable();
        own.peek()?;
        let mut allowed = Vec::new();
        for folder in own {
            if folder.is_empty() {
                return Some(PairScope::WholeVault);
            }
            allowed.extend(named_folder(folder));
        }
        (!allowed.is_empty()).then_some(PairScope::Folders(allowed))
    }

    /// L'ambito delle cartelle che un trasporto passa a `capture.apply`. Un
    /// elenco che non nomina nessuna cartella è un errore, mai tutto il vault.
    pub(crate) fn of_folders(folders: &[String]) -> Result<PairScope, AutomationError> {
        let allowed: Option<Vec<String>> = folders.iter().map(|f| named_folder(f)).collect();
        match allowed {
            Some(allowed) if !allowed.is_empty() => Ok(PairScope::Folders(allowed)),
            _ => Err(AutomationError::bad_args(
                "`folders` deve nominare almeno una cartella, e nessuna vuota",
            )),
        }
    }

    /// `doc`, il documento che si sta per scrivere nel vault in `root`, è
    /// nell'ambito?
    ///
    /// `doc` è il nome che avrà sul disco, non quello chiesto: un nome nuovo si
    /// normalizza prima, con la regola del kernel
    /// ([`crate::session::new_doc_id`]), perché uno spazio di troppo o un
    /// accento scomposto sono un altro nome per questo confronto e lo stesso
    /// posto per chi scrive.
    ///
    /// Il nome si confronta com'è, maiuscole comprese, contro la cartella
    /// accoppiata come è scritta e nella forma che un nome nuovo prende
    /// ([`path_policy::normalized`]). Poi si guarda il posto vero sul disco:
    /// un collegamento dentro la cartella che porta altrove nel vault è
    /// altrove.
    ///
    /// Il rifiuto nomina le cartelle dell'accoppiamento e mai `doc`: chi chiede
    /// non deve sapere come si chiamano le note fuori dal suo ambito.
    pub fn admits(&self, root: &Path, doc: &DocId) -> Result<(), AutomationError> {
        let PairScope::Folders(allowed) = self else {
            return Ok(());
        };
        let inside = allowed.iter().any(|folder| {
            [folder.clone(), path_policy::normalized(folder)]
                .iter()
                .any(|folder| {
                    folders::contains(folder, doc.as_str())
                        && really_inside(root, folder, doc.as_str())
                })
        });
        if inside {
            return Ok(());
        }
        let named: Vec<String> = allowed.iter().map(|folder| format!("«{folder}»")).collect();
        Err(AutomationError::denied(format!(
            "questa estensione può scrivere soltanto nella cartella {}, e la cattura andrebbe altrove",
            named.join(" o ")
        )))
    }
}

/// La cartella com'è scritta, senza le forme di cortesia; `None` se non nomina
/// niente, nemmeno nella forma che un nome nuovo prenderebbe.
fn named_folder(raw: &str) -> Option<String> {
    let folder = path_policy::from_outside(raw);
    let folder = folders::normalized(&folder);
    let kept = path_policy::normalized(folder);
    (!folders::normalized(&kept).is_empty()).then(|| folder.to_string())
}

/// `doc` sta in `folder` anche dopo aver seguito i collegamenti?
fn really_inside(root: &Path, folder: &str, doc: &str) -> bool {
    match (real_place(&root.join(folder)), real_place(&root.join(doc))) {
        (Some(folder), Some(doc)) => doc.starts_with(folder),
        _ => false,
    }
}

/// Il posto vero di `path`, che può non esserci ancora: la forma canonica
/// dell'antenato più vicino che c'è, e sotto i nomi che nasceranno. `None` se
/// il disco non lo sa dire.
fn real_place(path: &Path) -> Option<PathBuf> {
    for ancestor in path.ancestors() {
        match ancestor.canonicalize() {
            Ok(real) => {
                let rest = path.strip_prefix(ancestor).ok()?;
                // `join("")` aggiungerebbe una barra in coda.
                return Some(if rest.as_os_str().is_empty() {
                    real
                } else {
                    real.join(rest)
                });
            }
            // Un collegamento che porta dove non c'è niente c'è eccome, e il
            // suo posto vero non è il suo nome.
            Err(error)
                if error.kind() == std::io::ErrorKind::NotFound && !ancestor.is_symlink() => {}
            Err(_) => return None,
        }
    }
    None
}

/// Gate NM: l'estensione deve dichiararsi e avere un accoppiamento per questo
/// vault. Torna l'ambito in cui può scrivere.
///
/// Il browser garantisce che solo l'estensione autorizzata raggiunga stdin;
/// qui si garantisce che solo un'estensione *accoppiata* scriva. Il rifiuto è
/// sempre da `needs_pairing`, non da bad_args: il filo è giusto, manca il
/// consenso. Vale per le catture e per gli allegati, che lo ripetono a ogni
/// messaggio: un `transfer_id` non dà autorità.
///
/// `known` dice se Fub conosce già `vault` ([`PairScope::of`]).
pub fn nm_pairing_gate(
    pairs: &[PairEntry],
    envelope: &CaptureEnvelope,
    vault: Option<&str>,
    known: bool,
) -> Result<PairScope, AutomationError> {
    let Some(extension_id) = envelope
        .extension_id
        .as_deref()
        .filter(|id| !id.trim().is_empty())
    else {
        return Err(AutomationError::denied(
            "NM: extension_id assente: accoppia con `fub-cli pair pair --extension-id <id>`",
        ));
    };
    PairScope::of(pairs, extension_id, vault, known).ok_or_else(|| {
        AutomationError::denied(format!(
            "NM: `{extension_id}` non accoppiata per questa destinazione: `fub-cli pair pair --extension-id {extension_id}`"
        ))
    })
}
