//! I testi delle impostazioni di «Riquadri e lettura», fuori da `catalog.rs`
//! (`piano/cornice-margine`, T9).

use super::*;

pub(super) fn legato_it(it: StringCatalog) -> StringCatalog {
    it.with(C_GROUP_PANES_READING, "Riquadri e lettura")
        .with(C_PANES_LINK, "Lo stesso file in due riquadri")
        .with(
            C_PANES_LINK_DESC,
            "Con la catena: quando lo stesso file è aperto in due riquadri, nell'intestazione compare una catena, e un clic li fa scorrere insieme. Da sé: scorrono insieme subito, e la catena li separa. Collega il riquadro, nel menu del pannello, lega anche le aperture.",
        )
        .with(C_PANES_LINK_CHAIN, "Con la catena")
        .with(C_PANES_LINK_AUTO, "Da sé")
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
        .with(C_FILES_READ_PROGRESS, "Quanto hai letto nei PDF lunghi")
        .with(
            C_FILES_READ_PROGRESS_DESC,
            "Dai 12 pagine in su, una riga sottile sotto il nome del file dice fin dove sei arrivato; la stessa cifra sta nella tavola dei file aperti.",
        )
}

pub(super) fn legato_en(en: StringCatalog) -> StringCatalog {
    en.with(C_GROUP_PANES_READING, "Panes and reading")
        .with(C_PANES_LINK, "Same file in two panes")
        .with(
            C_PANES_LINK_DESC,
            "With the chain: when the same file is open in two panes, a chain appears in the header and one click scrolls them together. Automatically: they scroll together right away, and the chain separates them. Link pane, in the pane menu, also links openings.",
        )
        .with(C_PANES_LINK_CHAIN, "With the chain")
        .with(C_PANES_LINK_AUTO, "Automatically")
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
        .with(C_FILES_READ_PROGRESS, "Reading progress in long PDFs")
        .with(
            C_FILES_READ_PROGRESS_DESC,
            "From 12 pages up, a thin line under the file name shows how far you got; the same percentage appears in the open files switcher.",
        )
}
