//! Le frasi del rapporto dell'export in PDF, nelle due lingue.
//!
//! Ogni riga del rapporto porta la chiave con i suoi argomenti
//! (`TransferNote::text`) e l'inglese come ripiego (`message`); il client le
//! compone nella lingua di chi guarda, con il catalogo generato in
//! `apps/client/src/ui/transfer-notes.generated.json`. Una quantità ha una
//! frase per uno (`.one`) e una per più (`.many`).

use fub_abi::text::{Arg, StringCatalog};
use fub_abi::transfer::{NoteLevel, TransferNote};

use crate::ricalcolo::Motivo;

/// Le frasi (chiave, italiano, inglese).
pub const PHRASES: &[(&str, &str, &str)] = &[
    (
        "xlsx.export.not_workbook",
        "non è una cartella .xlsx: resta fuori",
        "not an .xlsx workbook: left out",
    ),
    (
        "xlsx.export.failed",
        "non si è potuta stampare: {reason}",
        "could not be printed: {reason}",
    ),
    (
        "xlsx.export.hidden.one",
        "{n} foglio nascosto non si stampa",
        "{n} hidden sheet is not printed",
    ),
    (
        "xlsx.export.hidden.many",
        "{n} fogli nascosti non si stampano",
        "{n} hidden sheets are not printed",
    ),
    (
        "xlsx.export.active_only",
        "si stampa soltanto il foglio attivo del file, su {n} fogli",
        "only the file's active sheet is printed, out of {n} sheets",
    ),
    (
        "xlsx.export.empty.one",
        "{n} foglio senza niente da stampare non ha pagine",
        "{n} sheet with nothing to print has no pages",
    ),
    (
        "xlsx.export.empty.many",
        "{n} fogli senza niente da stampare non hanno pagine",
        "{n} sheets with nothing to print have no pages",
    ),
    (
        "xlsx.export.comments.one",
        "{n} nota o commento non si stampa",
        "{n} note or comment is not printed",
    ),
    (
        "xlsx.export.comments.many",
        "{n} note e commenti non si stampano",
        "{n} notes and comments are not printed",
    ),
    (
        "xlsx.export.computed.one",
        "{n} formula senza un valore salvato nel file si stampa con il valore calcolato da Fub",
        "{n} formula without a value saved in the file is printed with the value Fub calculated",
    ),
    (
        "xlsx.export.computed.many",
        "{n} formule senza un valore salvato nel file si stampano con il valore calcolato da Fub",
        "{n} formulas without a value saved in the file are printed with the values Fub calculated",
    ),
    (
        "xlsx.export.max_pages",
        "il PDF si ferma a {limit} pagine: le altre non ci sono",
        "the PDF stops at {limit} pages: the others are missing",
    ),
    (
        "xlsx.export.values_only",
        "il PDF è una stampa dei valori delle celle: formule, convalide, filtri e collegamenti fra fogli restano nella cartella, e i caratteri diventano i quattordici del PDF",
        "the PDF is a print of the cell values: formulas, validations, filters and links between sheets stay in the workbook, and the fonts become the fourteen of PDF",
    ),
    (
        "xlsx.export.blank.function.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: usa una funzione o un nome che Fub non conosce",
        "{n} formula without a value saved in the file is printed empty: it uses a function or a name Fub does not know",
    ),
    (
        "xlsx.export.blank.function.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: usano una funzione o un nome che Fub non conosce",
        "{n} formulas without a value saved in the file are printed empty: they use a function or a name Fub does not know",
    ),
    (
        "xlsx.export.blank.external.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: legge un'altra cartella o un foglio che non c'è",
        "{n} formula without a value saved in the file is printed empty: it reads another workbook or a sheet that is not there",
    ),
    (
        "xlsx.export.blank.external.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: leggono un'altra cartella o un foglio che non c'è",
        "{n} formulas without a value saved in the file are printed empty: they read another workbook or a sheet that is not there",
    ),
    (
        "xlsx.export.blank.circular.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: è su un riferimento circolare",
        "{n} formula without a value saved in the file is printed empty: it is on a circular reference",
    ),
    (
        "xlsx.export.blank.circular.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: sono su un riferimento circolare",
        "{n} formulas without a value saved in the file are printed empty: they are on a circular reference",
    ),
    (
        "xlsx.export.blank.array.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: è una formula matrice, o versa i suoi valori in altre celle",
        "{n} formula without a value saved in the file is printed empty: it is an array formula, or spills its values into other cells",
    ),
    (
        "xlsx.export.blank.array.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: sono formule matrice, o versano i loro valori in altre celle",
        "{n} formulas without a value saved in the file are printed empty: they are array formulas, or spill their values into other cells",
    ),
    (
        "xlsx.export.blank.result.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: dà un risultato che una cella non tiene",
        "{n} formula without a value saved in the file is printed empty: its result does not fit in a cell",
    ),
    (
        "xlsx.export.blank.result.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: danno un risultato che una cella non tiene",
        "{n} formulas without a value saved in the file are printed empty: their results do not fit in a cell",
    ),
    (
        "xlsx.export.blank.unreadable.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: Fub non sa leggerla",
        "{n} formula without a value saved in the file is printed empty: Fub cannot read it",
    ),
    (
        "xlsx.export.blank.unreadable.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: Fub non sa leggerle",
        "{n} formulas without a value saved in the file are printed empty: Fub cannot read them",
    ),
    (
        "xlsx.export.blank.locked.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: il suo valore lo tiene il file",
        "{n} formula without a value saved in the file is printed empty: its value is kept by the file",
    ),
    (
        "xlsx.export.blank.locked.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: il loro valore lo tiene il file",
        "{n} formulas without a value saved in the file are printed empty: their values are kept by the file",
    ),
    (
        "xlsx.export.blank.depends.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: legge una formula che Fub non sa calcolare",
        "{n} formula without a value saved in the file is printed empty: it reads a formula Fub cannot calculate",
    ),
    (
        "xlsx.export.blank.depends.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: leggono una formula che Fub non sa calcolare",
        "{n} formulas without a value saved in the file are printed empty: they read a formula Fub cannot calculate",
    ),
    (
        "xlsx.export.blank.manual.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: la cartella ha il calcolo manuale",
        "{n} formula without a value saved in the file is printed empty: the workbook has manual calculation",
    ),
    (
        "xlsx.export.blank.manual.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: la cartella ha il calcolo manuale",
        "{n} formulas without a value saved in the file are printed empty: the workbook has manual calculation",
    ),
    (
        "xlsx.export.blank.too_many.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: le formule da calcolare sono troppe",
        "{n} formula without a value saved in the file is printed empty: there are too many formulas to calculate",
    ),
    (
        "xlsx.export.blank.too_many.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: le formule da calcolare sono troppe",
        "{n} formulas without a value saved in the file are printed empty: there are too many formulas to calculate",
    ),
    (
        "xlsx.export.blank.failed.one",
        "{n} formula senza un valore salvato nel file si stampa vuota: il calcolo di Fub non è riuscito",
        "{n} formula without a value saved in the file is printed empty: Fub's calculation failed",
    ),
    (
        "xlsx.export.blank.failed.many",
        "{n} formule senza un valore salvato nel file si stampano vuote: il calcolo di Fub non è riuscito",
        "{n} formulas without a value saved in the file are printed empty: Fub's calculation failed",
    ),
];

/// Le frasi come cataloghi, per comporle nella lingua di chi guarda.
pub(super) fn catalog() -> Vec<StringCatalog> {
    let mut it = StringCatalog::new("it");
    let mut en = StringCatalog::new("en");
    for (key, italian, english) in PHRASES {
        it = it.with(*key, *italian);
        en = en.with(*key, *english);
    }
    vec![it, en]
}

/// La riga per la frase `xlsx.export.<name>`.
pub(super) fn note(level: NoteLevel, name: &str, args: Vec<Arg>) -> TransferNote {
    TransferNote::keyed(level, PHRASES, &format!("xlsx.export.{name}"), args)
}

/// La riga per `n` cose, con la frase per una o per più; nessuna per zero.
pub(super) fn counted(level: NoteLevel, name: &str, n: usize) -> Option<TransferNote> {
    let form = if n == 1 { "one" } else { "many" };
    (n > 0).then(|| {
        note(
            level,
            &format!("{name}.{form}"),
            vec![TransferNote::count("n", n)],
        )
    })
}

/// Perché una formula senza valore si stampa vuota: il nome della sua frase.
pub(super) fn blank(motivo: Motivo) -> &'static str {
    match motivo {
        Motivo::Funzione => "blank.function",
        Motivo::Esterna => "blank.external",
        Motivo::Circolare => "blank.circular",
        Motivo::Matrice => "blank.array",
        Motivo::Risultato => "blank.result",
        Motivo::Illeggibile => "blank.unreadable",
        Motivo::Bloccata => "blank.locked",
        Motivo::Dipende => "blank.depends",
        Motivo::Manuale => "blank.manual",
        Motivo::Troppe => "blank.too_many",
        Motivo::Errore => "blank.failed",
    }
}
