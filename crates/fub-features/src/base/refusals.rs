//! Perché una Base non si mostra, detto a chi la guarda: la parte del file da
//! sistemare o il limite superato, mai le parole del lettore YAML.

use fub_abi::text::{Arg, Text};
use fub_abi::PluginError;
use fub_format_base::model::{fault, BaseError};

const YAML: &str = "base.read.e_yaml";
const VERSION: &str = "base.read.e_version";
const PART: &str = "base.read.e_part";
const VIEW: &str = "base.read.e_view";
const FORM: &str = "base.read.e_form";
const LIMIT: &str = "base.read.e_limit";
const FILE_FIELD: &str = "base.read.e_file_field";
const TOO_MANY: &str = "base.read.e_too_many";
pub(super) const ONE_FIELD: &str = "base.read.e_one_field";
pub(super) const TAG: &str = "base.read.e_tag";
pub(super) const TOO_HEAVY: &str = "base.read.e_too_heavy";
pub(super) const COLUMN: &str = "base.write.e_column";
pub(super) const NO_VIEW: &str = "base.read.e_no_view";

pub(super) fn refused(key: &str) -> PluginError {
    PluginError::BadArgs(Text::key(key))
}

fn with(key: &str, arg: Arg) -> PluginError {
    PluginError::BadArgs(Text::message(key, vec![arg]))
}

/// Il file non si legge come Base: dove guardare per sistemarlo.
pub(super) fn unreadable(source: &str, error: &BaseError) -> PluginError {
    match error {
        BaseError::Yaml(_) => refused(YAML),
        BaseError::UnsupportedVersion(version) => {
            with(VERSION, Arg::text("version", version.to_string()))
        }
        BaseError::Limit { .. } => refused(LIMIT),
        BaseError::Invalid(_) | BaseError::MissingVersion => match fault(source) {
            Some(fault) => match fault.nth {
                Some(nth) => with(VIEW, Arg::int("nth", nth as i64)),
                None => with(PART, Arg::text("part", fault.part)),
            },
            None => refused(FORM),
        },
    }
}

pub(super) fn file_field(field: &str) -> PluginError {
    with(FILE_FIELD, Arg::text("field", format!("file.{field}")))
}

pub(super) fn too_many(limit: usize) -> PluginError {
    with(TOO_MANY, Arg::int("limit", limit as i64))
}

pub(super) const STRINGS: &[(&str, &str, &str)] = &[
    (
        YAML,
        "Il testo di questa Base non è YAML valido: controllalo nel sorgente.",
        "The text of this Base is not valid YAML: check it in the source.",
    ),
    (
        VERSION,
        "Questa Base è scritta nella versione {version} del formato, che Fub non legge.",
        "This Base is written in version {version} of the format, which Fub does not read.",
    ),
    (
        PART,
        "La parte «{part}» di questa Base non è scritta in un modo che Fub legge: sistemala nel sorgente.",
        "The «{part}» part of this Base is not written in a way Fub reads: fix it in the source.",
    ),
    (
        VIEW,
        "La vista numero {nth} di questa Base non è scritta in un modo che Fub legge: sistemala nel sorgente.",
        "View number {nth} of this Base is not written in a way Fub reads: fix it in the source.",
    ),
    (
        FORM,
        "Questo file non è scritto come una Base: controllalo nel sorgente.",
        "This file is not written as a Base: check it in the source.",
    ),
    (
        LIMIT,
        "Questa Base supera uno dei limiti del formato: accorciala nel sorgente.",
        "This Base is over one of the limits of the format: shorten it in the source.",
    ),
    (
        FILE_FIELD,
        "Questa Base chiede «{field}», che Fub non conosce: valgono file.path, file.name, file.folder e file.ext.",
        "This Base asks for «{field}», which Fub does not know: file.path, file.name, file.folder and file.ext are valid.",
    ),
    (
        TOO_MANY,
        "Questa Base legge più di {limit} note: restringi il filtro.",
        "This Base reads more than {limit} notes: narrow its filter.",
    ),
    (
        ONE_FIELD,
        "Una condizione del filtro deve guardare una cosa sola fra property, file, formula e tag.",
        "A filter condition must look at just one of property, file, formula and tag.",
    ),
    (
        TAG,
        "Il filtro sui tag non si può usare in questo punto della Base.",
        "The tag filter cannot be used in this part of the Base.",
    ),
    (
        TOO_HEAVY,
        "Questa Base calcola troppi dati: restringi il filtro o semplifica le formule.",
        "This Base computes too much data: narrow its filter or simplify its formulas.",
    ),
    (
        COLUMN,
        "Questa colonna non è più nella vista o non si può scrivere dalla Base.",
        "This column is no longer in the view or cannot be written from the Base.",
    ),
    (
        NO_VIEW,
        "Questa Base non ha più la vista che si stava guardando.",
        "This Base no longer has the view you were looking at.",
    ),
];
