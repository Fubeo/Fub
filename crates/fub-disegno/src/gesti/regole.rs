//! Le regole che gli strumenti del motore chiedono alle famiglie del Disegno
//! completo. Senza la feature `completo` quegli strumenti non ci sono
//! ([`super::strumento::conosciuto`]), e nessuna regola ha da dire.

#[cfg(feature = "completo")]
pub(super) use crate::famiglie::{inchiostro_toccato, rifiuto_dello_strumento};

/// Lo strumento `id` sposta i punti di un tracciato: quelli della famiglia dei
/// tracciati, Rimodella e i pennelli che deformano.
#[cfg(feature = "completo")]
pub(super) fn dei_tracciati(id: &str) -> bool {
    use crate::famiglie::{riga, Famiglia, Fonte, STRUMENTI_LIQUEFA};
    id == "reshape"
        || STRUMENTI_LIQUEFA.contains(&id)
        || riga(Fonte::Strumento, id).and_then(|r| r.famiglia) == Some(Famiglia::Tracciati)
}

#[cfg(not(feature = "completo"))]
pub(super) use senza::{dei_tracciati, inchiostro_toccato, rifiuto_dello_strumento};

#[cfg(not(feature = "completo"))]
mod senza {
    use crate::apertura::Copia;

    pub(in crate::gesti) fn dei_tracciati(_: &str) -> bool {
        false
    }

    pub(in crate::gesti) fn inchiostro_toccato(_: &Copia, _: &vectorcraft_doc::Document) -> bool {
        false
    }

    pub(in crate::gesti) fn rifiuto_dello_strumento(
        _: &str,
        _: &Copia,
        _: &[String],
        _: Option<(vectorcraft_geom::Point, bool)>,
    ) -> Option<fub_abi::DrawingRefusal> {
        None
    }
}
