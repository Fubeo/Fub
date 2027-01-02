//! Ciò che uno strumento del motore non deve toccare: lo dicono le regole delle
//! famiglie, che senza la feature `completo` non ci sono.

use fub_abi::DrawingRefusal;
use vectorcraft_doc::Document;
use vectorcraft_geom::Point;

use crate::apertura::Copia;

/// Il motivo per cui lo strumento `id` non comincia nemmeno, dalla sua famiglia.
/// Senza la feature `completo` le regole delle famiglie non ci sono, e uno
/// strumento del motore non gira: potrebbe toccare ciò che loro difendono.
#[cfg(feature = "completo")]
pub(super) fn rifiuto_prima_del_gesto(
    id: &str,
    copia: &Copia,
    scelti: &[String],
    clic: Option<(Point, bool)>,
) -> Option<DrawingRefusal> {
    crate::famiglie::rifiuto_dello_strumento(id, copia, scelti, clic)
}

#[cfg(not(feature = "completo"))]
pub(super) fn rifiuto_prima_del_gesto(
    _id: &str,
    _copia: &Copia,
    _scelti: &[String],
    _clic: Option<(Point, bool)>,
) -> Option<DrawingRefusal> {
    Some(DrawingRefusal::Unsupported)
}

/// Uno strumento dei tracciati (forbici, coltello, gomma, penna…), o un altro che ne
/// sposta i punti come Rimodella e i pennelli che deformano.
#[cfg(feature = "completo")]
pub(super) fn sposta_i_punti(id: &str) -> bool {
    use crate::famiglie::{riga, Famiglia, Fonte, STRUMENTI_LIQUEFA};
    id == "reshape"
        || STRUMENTI_LIQUEFA.contains(&id)
        || riga(Fonte::Strumento, id).and_then(|r| r.famiglia) == Some(Famiglia::Tracciati)
}

/// `dopo` ha un tratto della penna di Fub diverso da quello della copia.
#[cfg(feature = "completo")]
pub(super) fn inchiostro_toccato(copia: &Copia, dopo: &Document) -> bool {
    crate::famiglie::inchiostro_toccato(copia, dopo)
}

/// Senza famiglie nessuno strumento arriva fin qui (`rifiuto_prima_del_gesto`).
#[cfg(not(feature = "completo"))]
pub(super) fn sposta_i_punti(_id: &str) -> bool {
    true
}

#[cfg(not(feature = "completo"))]
pub(super) fn inchiostro_toccato(_copia: &Copia, _dopo: &Document) -> bool {
    true
}
