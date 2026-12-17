//! Le bozze dell'editor dei documenti (ADR 0255): il pacchetto `.docx`
//! intero, perché il lavoro non salvato sopravviva a un'uscita brusca.
//!
//! La bozza è quella di sempre (`fub_kernel::drafts`, JSON v1): il suo testo
//! è una riga `fub-docx-pacchetto 1` e il pacchetto in base64. Le bozze
//! dell'editor di prima, che scriveva la proiezione, si leggono convertite
//! ([`fub_format_rich::migrazione_bozze`]). Una bozza che non si legge non si
//! cancella mai: si sposta a parte, sotto un nome di recupero, e resta fra le
//! bozze orfane.

use super::*;

use base64::Engine as _;

use crate::document_package::{
    DocumentPackageError, PackageFailure, DRAFT_HEADER, DRAFT_PACKAGE_MAX_BYTES, DRAFT_VERSION,
    PACKAGE_MAX_BYTES,
};
use fub_kernel::drafts::{Draft, DraftPort};

/// L'ultima bozza del pacchetto di un documento: i byte, la revisione del
/// file da cui il lavoro è partito e quando è stata scritta (millisecondi
/// Unix). Quale vince fra bozza e file lo decide la sessione.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DraftPackage {
    pub base: Revision,
    pub at: u64,
    pub bytes: Vec<u8>,
}

/// Che cosa dice il testo di una bozza.
enum Reading {
    /// Un pacchetto di questa versione.
    Package(Vec<u8>),
    /// Un pacchetto di una versione più nuova: lo legge chi l'ha scritto.
    Newer,
    /// Una proiezione dell'editor di prima.
    Projection,
    /// Niente che si legga: base64 rotto, una testata sbagliata, altro testo.
    Broken,
}

/// Il testo della bozza di `package`.
fn draft_text(package: &[u8]) -> String {
    let mut text = format!("{DRAFT_HEADER} {DRAFT_VERSION}\n");
    base64::engine::general_purpose::STANDARD.encode_string(package, &mut text);
    text
}

fn reading(text: &str) -> Reading {
    let Some(rest) = text
        .strip_prefix(DRAFT_HEADER)
        .and_then(|rest| rest.strip_prefix(' '))
    else {
        return if crate::rich::is_projection_draft(text) {
            Reading::Projection
        } else {
            Reading::Broken
        };
    };
    let Some((version, body)) = rest.split_once('\n') else {
        return Reading::Broken;
    };
    match version.parse::<u32>() {
        Ok(DRAFT_VERSION) => {}
        Ok(newer) if newer > DRAFT_VERSION => return Reading::Newer,
        _ => return Reading::Broken,
    }
    // Il tetto prima di decodificare: una bozza non ne scrive mai di più.
    if body.len() / 4 * 3 > DRAFT_PACKAGE_MAX_BYTES as usize + 2 {
        return Reading::Broken;
    }
    match base64::engine::general_purpose::STANDARD.decode(body) {
        Ok(bytes) if bytes.len() <= DRAFT_PACKAGE_MAX_BYTES as usize => Reading::Package(bytes),
        _ => Reading::Broken,
    }
}

impl Host {
    /// Scrive la bozza del pacchetto di `id`, partito dalla revisione `base`:
    /// senza il turno di scrittura, come [`Host::save_draft`]. Oltre
    /// [`DRAFT_PACKAGE_MAX_BYTES`] è `too_large`, e la bozza di prima resta;
    /// una scrittura che fallisce (il disco pieno) lascia anche lei la bozza
    /// di prima, perché il supporto scrive in modo atomico.
    pub fn save_document_draft(
        &self,
        vault: Option<&str>,
        id: &DocId,
        base: &Revision,
        package: &[u8],
    ) -> Result<(), PackageFailure> {
        if package.len() > DRAFT_PACKAGE_MAX_BYTES as usize {
            return Err(DocumentPackageError::TooLarge {
                limit: DRAFT_PACKAGE_MAX_BYTES,
            }
            .into());
        }
        let text = draft_text(package);
        self.draft_port(vault)?
            .save(id, &text, Some(base.clone()), None)
            .map_err(|error| draft_failed(id, "host.document.draft_unwritten", &error))?;
        Ok(())
    }

    /// I byte dell'ultima bozza del pacchetto di `id`, con `base` e `at`;
    /// nessuna bozza è `None`. Una bozza dell'editor di prima si converte
    /// sui byte del file di adesso; una scritta da una versione più nuova si
    /// sposta a parte e non si offre (`None`); una che non si legge si sposta
    /// a parte ed è `unreadable_package`. Un guasto del disco risale com'è, e
    /// la bozza resta dov'è.
    pub fn read_document_draft_package(
        &self,
        vault: Option<&str>,
        id: &DocId,
    ) -> Result<Option<DraftPackage>, PackageFailure> {
        let port = self.draft_port(vault)?;
        let Some(draft) = port
            .get(id)
            .map_err(|error| draft_failed(id, "host.document.draft_unread", &error))?
        else {
            return Ok(None);
        };
        let Some(base) = draft.base.clone() else {
            return set_aside(
                &port,
                id,
                &draft,
                Some(DocumentPackageError::UnreadablePackage),
            );
        };
        let bytes = match reading(&draft.text) {
            Reading::Package(bytes) => bytes,
            Reading::Newer => return set_aside(&port, id, &draft, None),
            Reading::Broken => {
                return set_aside(
                    &port,
                    id,
                    &draft,
                    Some(DocumentPackageError::UnreadablePackage),
                )
            }
            Reading::Projection => {
                let (codec, current) = self.read_workspace(vault, |workspace| {
                    let codec = crate::rich::codec(workspace.format_of(id).as_ref())
                        .ok_or_else(|| super::packages::not_a_package(id))?;
                    let bytes = workspace.read_source_bytes(id).map_err(PluginError::from)?;
                    Ok((codec, bytes))
                })?;
                match crate::rich::draft_package(codec, id, &current, &draft.text) {
                    Some(bytes) if bytes.len() <= PACKAGE_MAX_BYTES as usize => bytes,
                    _ => {
                        return set_aside(
                            &port,
                            id,
                            &draft,
                            Some(DocumentPackageError::UnreadablePackage),
                        )
                    }
                }
            }
        };
        Ok(Some(DraftPackage {
            base,
            at: draft.at,
            bytes,
        }))
    }
}

/// Sposta a parte `draft` e dice `error`, o nessuna bozza. Lo spostamento
/// che fallisce è un guasto del disco: la bozza resta dov'è.
fn set_aside(
    port: &DraftPort,
    id: &DocId,
    draft: &Draft,
    error: Option<DocumentPackageError>,
) -> Result<Option<DraftPackage>, PackageFailure> {
    let moved = port
        .set_aside(id, draft)
        .map_err(|why| draft_failed(id, "host.document.draft_unread", &why))?;
    if let Some(moved) = moved {
        tracing::warn!(target: "fub.host", doc = %id.as_str(), to = %moved.as_str(), "bozza del pacchetto spostata a parte");
    }
    match error {
        Some(error) => Err(error.into()),
        None => Ok(None),
    }
}

/// Un guasto del disco sulle bozze: il disco pieno ha la sua voce, ogni
/// altro guasto dice il perché.
fn draft_failed(id: &DocId, key: &str, error: &std::io::Error) -> PackageFailure {
    let full = matches!(
        error.kind(),
        std::io::ErrorKind::StorageFull | std::io::ErrorKind::QuotaExceeded
    );
    let text = if full {
        Text::message(
            "host.document.draft_full",
            vec![Arg::text("doc", id.as_str())],
        )
    } else {
        Text::message(
            key,
            vec![
                Arg::text("doc", id.as_str()),
                Arg::text("why", error.to_string()),
            ],
        )
    };
    PackageFailure::Host(PluginError::Internal(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_package_comes_back_as_it_went() {
        let package = b"PK\x03\x04 un pacchetto".to_vec();
        let text = draft_text(&package);
        assert!(text.starts_with("fub-docx-pacchetto 1\n"), "{text}");
        assert!(matches!(reading(&text), Reading::Package(bytes) if bytes == package));
        assert!(matches!(reading(&draft_text(&[])), Reading::Package(bytes) if bytes.is_empty()));
    }

    #[test]
    fn what_does_not_read_is_newer_or_broken() {
        assert!(matches!(
            reading("fub-docx-pacchetto 2\nUEsDBA=="),
            Reading::Newer
        ));
        for broken in [
            "fub-docx-pacchetto 1\n!!non base64!!",
            "fub-docx-pacchetto 0\nUEsDBA==",
            "fub-docx-pacchetto uno\nUEsDBA==",
            "fub-docx-pacchetto 1",
            "fub-docx-pacchetto1\nUEsDBA==",
            "testo qualsiasi",
            "",
        ] {
            assert!(matches!(reading(broken), Reading::Broken), "{broken:?}");
        }
    }
}
