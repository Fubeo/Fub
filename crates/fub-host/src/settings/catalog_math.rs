//! I testi delle impostazioni delle formule di Scrittura, in ogni lingua:
//! fuori da `catalog.rs`, che è al suo tetto di righe.

use super::*;

/// Le righe italiane delle formule.
pub(super) fn editor_math_it(it: StringCatalog) -> StringCatalog {
    it
        .with(C_EDITOR_MATH_SOURCE, "Mostra il LaTeX delle formule")
        .with(C_EDITOR_MATH_SOURCE_DESC, "Accesa, sotto la formula toccata c'è il campo del suo LaTeX e si scrive lì; il clic sulla formula porta solo agli spazi vuoti. Spenta, la formula resta disegnata e si modifica toccandola: si clicca dove si vuole scrivere.")
        .with(C_EDITOR_MATH_HELP, "Aiuti nel LaTeX delle formule")
        .with(C_EDITOR_MATH_HELP_DESC, "Con «Mostra il LaTeX delle formule» accesa. Pieni: parentesi che si chiudono, completamento dopo \\, scrittura veloce (a/b, alpha, ->) e tavolozza. Discreti: solo parentesi e completamento, la tavolozza a richiesta. Spenti: il LaTeX che scrivi e la sua anteprima, nient'altro.")
        .with(C_EDITOR_MATH_HELP_FULL, "Pieni")
        .with(C_EDITOR_MATH_HELP_DISCREET, "Discreti")
        .with(C_EDITOR_MATH_HELP_OFF, "Spenti")
        .with(C_EDITOR_MATH_DOLLAR, "Il dollaro apre una formula")
        .with(C_EDITOR_MATH_DOLLAR_DESC, "Acceso, un $ scritto all'inizio della riga o dopo uno spazio apre una formula in riga, col campo a fuoco; chiusa vuota, il $ torna testo. Spento, il $ resta testo, come serve per prezzi e valute.")
}

/// Come [`editor_math_it`], in inglese.
pub(super) fn editor_math_en(en: StringCatalog) -> StringCatalog {
    en
        .with(C_EDITOR_MATH_SOURCE, "Show the LaTeX of formulas")
        .with(C_EDITOR_MATH_SOURCE_DESC, "On, under the touched formula there is the field with its LaTeX, and you write there; clicking the formula only reaches the empty slots. Off, the formula stays drawn and you edit it by touching it: click where you want to write.")
        .with(C_EDITOR_MATH_HELP, "Help in the LaTeX of formulas")
        .with(C_EDITOR_MATH_HELP_DESC, "With “Show the LaTeX of formulas” on. Full: brackets that close themselves, completion after \\, quick writing (a/b, alpha, ->) and the palette. Light: only brackets and completion, the palette on request. Off: the LaTeX you write and its preview, nothing else.")
        .with(C_EDITOR_MATH_HELP_FULL, "Full")
        .with(C_EDITOR_MATH_HELP_DISCREET, "Light")
        .with(C_EDITOR_MATH_HELP_OFF, "Off")
        .with(C_EDITOR_MATH_DOLLAR, "The dollar opens a formula")
        .with(C_EDITOR_MATH_DOLLAR_DESC, "On, a $ typed at the start of a line or after a space opens an inline formula with the field focused; closed empty, the $ is text again. Off, the $ stays text, as prices and currencies need.")
}
