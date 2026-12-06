//! I testi delle impostazioni di «Riquadri e lettura», fuori da `catalog.rs`
//! (`piano/cornice-margine`, T9).

use super::*;

pub(super) fn legato_it(it: StringCatalog) -> StringCatalog {
    it.with(C_GROUP_PANES_READING, "Riquadri e lettura")
        .with(C_FILES_RESUME, "Riapri un file")
        .with(
            C_FILES_RESUME_DESC,
            "Dove l'avevi lasciato: una nota torna al blocco che avevi in cima, un PDF alla sua pagina. Dall'inizio: sempre in cima.",
        )
        .with(C_FILES_RESUME_SPOT, "Dove l'avevi lasciato")
        .with(C_FILES_RESUME_TOP, "Dall'inizio")
        .with(C_FILES_RESUME_NOTE, "Dillo quando riprende")
        .with(
            C_FILES_RESUME_NOTE_DESC,
            "Per qualche secondo, in basso nel foglio, «Ripreso a pagina 37», con un pulsante per tornare all'inizio.",
        )
}

pub(super) fn legato_en(en: StringCatalog) -> StringCatalog {
    en.with(C_GROUP_PANES_READING, "Panes and reading")
        .with(C_FILES_RESUME, "Reopen a file")
        .with(
            C_FILES_RESUME_DESC,
            "Where you left off: a note returns to the block at the top, a PDF to its page. From the top: always at the start.",
        )
        .with(C_FILES_RESUME_SPOT, "Where you left off")
        .with(C_FILES_RESUME_TOP, "From the top")
        .with(C_FILES_RESUME_NOTE, "Tell me when resuming")
        .with(
            C_FILES_RESUME_NOTE_DESC,
            "For a few seconds at the bottom of the sheet, “Resumed at page 37”, with a button to jump back to the top.",
        )
}
