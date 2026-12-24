//! I testi della pubblicazione sul sito, in ogni lingua: fuori da
//! `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane della pubblicazione.
pub(super) fn publish_it(it: StringCatalog) -> StringCatalog {
    it.with(
        "host.publish.open_comment",
        "Il sito non è stato pubblicato: nel testo di «{doc}» c'è un «%%» che non chiude un commento, e ciò che lo segue potrebbe essere scritto solo per te. Se è un commento, chiudilo con un altro «%%» nello stesso paragrafo; se è testo, scrivi i due segni come codice, fra apici inversi.",
    )
}

/// Le righe inglesi della pubblicazione.
pub(super) fn publish_en(en: StringCatalog) -> StringCatalog {
    en.with(
        "host.publish.open_comment",
        "The site was not published: the text of “{doc}” has a “%%” that does not close a comment, and what follows it may be meant only for you. If it is a comment, close it with another “%%” in the same paragraph; if it is text, write the two signs as code, between backticks.",
    )
}
