//! I testi delle impostazioni di ciò che l'albero mostra, in ogni lingua:
//! fuori da `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane dell'albero.
pub(super) fn tree_it(it: StringCatalog) -> StringCatalog {
    it
        .with(C_FILES_TREE_SHOW_ANNOTATIONS, "Mostra le annotazioni dei PDF nell'albero")
        .with(C_FILES_TREE_SHOW_ANNOTATIONS_DESC, "Spenta, il file delle annotazioni (Documento.pdf.fubann) sta dietro il suo PDF: aprendo il PDF le vedi, e la ricerca lo trova. Un file di annotazioni senza il suo PDF accanto si vede sempre.")
}

/// Come [`tree_it`], in inglese.
pub(super) fn tree_en(en: StringCatalog) -> StringCatalog {
    en
        .with(C_FILES_TREE_SHOW_ANNOTATIONS, "Show PDF annotations in the tree")
        .with(C_FILES_TREE_SHOW_ANNOTATIONS_DESC, "When off, the annotation file (Document.pdf.fubann) stays behind its PDF: opening the PDF shows them, and search finds the file. An annotation file without its PDF beside it is always shown.")
}
