//! Le bozze dell'editor di prima, che scriveva la proiezione (`fub-rich`),
//! portate al pacchetto `.docx` dell'editor dei documenti (ADR 0255): la
//! bozza di chi aveva lavoro non salvato prima dell'aggiornamento si
//! converte, non si perde.
//!
//! Solo per questo: la proiezione si scrive sui byte del file come la
//! salvava l'editor di prima ([`crate::save`]), e il file che ne esce si
//! legge come pacchetto ([`crate::open_package_unremembered`]). Il file sul
//! disco non si tocca.

use crate::projection::Projection;
use crate::{Codec, RichError, Saved};

/// Se `text` è una bozza dell'editor di prima: una proiezione che questa
/// versione legge. Un testo che non lo è (un pacchetto, un'altra bozza) dà
/// `false` e si guarda altrove.
pub fn is_projection_draft(text: &str) -> bool {
    text.trim_start().starts_with('{') && Projection::from_json(text).is_ok()
}

/// Il pacchetto `.docx` della bozza `projection`, scritta sul documento i cui
/// byte sono `current` nel formato `codec`: ciò che l'editor di prima avrebbe
/// salvato, come pacchetto. Una bozza uguale al file dà il pacchetto del
/// file.
///
/// Gli errori sono quelli del salvataggio della proiezione: un documento che
/// non si legge più, una bozza che il codec rifiuta. Chi chiama tiene la
/// bozza com'è.
pub fn draft_package(codec: Codec, current: &[u8], projection: &str) -> Result<Vec<u8>, RichError> {
    let file = match crate::save(codec, current, projection)? {
        Saved::Unchanged => current.to_vec(),
        Saved::Bytes(bytes) => bytes,
    };
    if codec == Codec::Docx {
        return Ok(file);
    }
    crate::open_package_unremembered(codec, &file)?
        .converted
        .ok_or_else(|| RichError::Malformed("draft package: no conversion".into()))
}
