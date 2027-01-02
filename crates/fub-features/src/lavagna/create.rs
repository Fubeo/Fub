//! «Nuova lavagna»: il comando [`CANVAS_CREATE`], che fa nascere una lavagna
//! vuota e la apre.
//!
//! È `drawing.create` (`draw/create.rs`) per le lavagne, con le stesse regole
//! dei nomi che valgono per una nota nuova:
//!
//! - senza nome, il primo nome libero della famiglia «Lavagna», «Lavagna 1»,
//!   «Lavagna 2», … (la convenzione di
//!   [`free_name`](fub_abi::traits::VaultRead::free_name)), nella lingua di
//!   chi la crea («Whiteboard» in inglese);
//! - con un nome, quel nome: senza estensione riceve `.canvas`, con
//!   l'estensione di un altro formato è un errore, e occupato è un conflitto,
//!   mai una sovrascrittura;
//! - un nome semplice va nella cartella `folder`, se c'è (anche una che non
//!   c'è ancora: nasce col file); un path resta dov'è;
//! - il nome si scrive nella forma dei nomi che nascono (NFC, segmenti senza
//!   spazi ai bordi) e deve passare la regola dei nomi nuovi del contratto
//!   ([`path_policy::check`](fub_abi::rules::path_policy::check) con
//!   [`Naming::New`](fub_abi::rules::path_policy::Naming::New)).
//!
//! Il testo lo scrive il nucleo: è il sorgente nuovo di una lavagna vuota
//! (R6 di `docs/reference/canvas-format.md`, rientrato di due spazi e chiuso
//! da `"\n"`), riletto dal nucleo prima di toccare il vault.
//!
//! In simulazione si fanno gli stessi controlli e non si scrive niente: il
//! piano nomina la lavagna che nascerebbe. Applicato, il comando crea il file
//! con `create_document`, che rifiuta un path occupato anche se qualcuno lo ha
//! preso dopo il controllo, e risponde con `Navigate`, che lo apre.
//! L'annullamento lo manda nel cestino, anche se nel frattempo è cambiato: dal
//! cestino si ripristina con quello che aveva.

use fub_abi::command::{Args, CommandOutcome, InvokeMode};
use fub_abi::error::PluginError;
use fub_abi::model::DocId;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::HostApi;
use fub_canvas_core::commit::Core;
use fub_canvas_core::source::patch_source;
use fub_canvas_core::Canvas;

use super::*;
use crate::new_names::{self, one, Refusals, Said};

/// L'id del formato delle lavagne, lo stesso che `apply` confronta: la
/// feature non dipende dal formato, ne nomina soltanto l'id del contratto.
const CANVAS_FORMAT: &str = "canvas";

/// L'estensione delle lavagne, quella che il formato delle lavagne rivendica.
const EXTENSION: &str = "canvas";

/// Come si rifiuta il nome di una lavagna.
pub(super) const REFUSALS: Refusals = Refusals {
    taken: E_TAKEN,
    empty: E_NAME_EMPTY,
    traversal: E_NAME_TRAVERSAL,
    machine: E_NAME_MACHINE,
    control: E_NAME_CONTROL,
    reserved: E_NAME_RESERVED,
    device: E_NAME_DEVICE,
    trailing_dot: E_NAME_TRAILING_DOT,
    hidden: E_NAME_HIDDEN,
    too_long: E_NAME_TOO_LONG,
};

const SAID: Said = Said {
    plan: P_CREATE,
    done: N_CREATED,
    undo: U_CREATE,
};

pub(super) fn canvas_create(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = target(args.text(NAME), args.text(FOLDER), host)?;
    let source = empty_source(&doc)?;
    new_names::create(host, mode, doc, &source, &SAID)
}

/// Il sorgente di una lavagna vuota, come lo scrive il nucleo per un file
/// vuoto (R1 → R6), e riletto dal nucleo: il comando non promette un file che
/// la lavagna non saprebbe aprire.
pub(super) fn empty_source(doc: &DocId) -> Result<String, PluginError> {
    let empty = Canvas::default();
    let source = patch_source("", &empty, &empty).map_err(|error| unwritable(doc, &error))?;
    Core::open(source.as_str()).map_err(|error| unwritable(doc, &error))?;
    Ok(source)
}

/// Il percorso che gli argomenti di `canvas.create` scrivono: un nome semplice
/// va nella cartella, un nome con una cartella sua ci resta. `None` se il nome
/// è vuoto. Il percorso non è ancora controllato né ha per forza l'estensione.
///
/// È pubblica per chi giudica la cartella prima che il comando parta: il
/// percorso giudicato è quello che il comando legge.
pub fn placed(name: &str, folder: Option<&str>) -> Option<String> {
    new_names::placed(name, &new_names::chosen_folder(folder))
}

/// La lavagna che nasce dagli argomenti, dopo ogni controllo che si può fare
/// prima di scrivere.
fn target(
    name: Option<&str>,
    folder: Option<&str>,
    host: &dyn HostApi,
) -> Result<DocId, PluginError> {
    let canvas = |doc: &DocId| {
        host.format_of(doc)
            .is_some_and(|format| format.descriptor.id == CANVAS_FORMAT)
    };
    // Prima il vault, poi il nome: senza il formato delle lavagne nessun nome
    // ne fa nascere una.
    if !canvas(&DocId::new(format!("x.{EXTENSION}"))) {
        return Err(PluginError::BadArgs(Text::key(E_NO_FORMAT)));
    }
    let stem = new_names::phrase(host, &catalog(), N_UNTITLED);
    let folder = new_names::chosen_folder(folder);
    let named = (stem.as_str(), EXTENSION);
    new_names::new_file(host, name, &folder, named, &REFUSALS, |doc| {
        if canvas(doc) {
            Ok(())
        } else {
            Err(PluginError::BadArgs(one(E_NAME_NOT_CANVAS, doc)))
        }
    })
}

/// Il guasto di una lavagna che non si è potuta scrivere: non è colpa degli
/// argomenti.
fn unwritable(doc: &DocId, reason: &dyn std::fmt::Display) -> PluginError {
    PluginError::Internal(Text::message(
        E_SOURCE,
        vec![
            Arg::text("doc", doc.as_str()),
            Arg::text("reason", reason.to_string()),
        ],
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::new_names::{FALLBACK_LANGUAGE, TRASH};
    use fub_abi::command::{CommandEffect, CommandReach, CommandSpec, UndoStep};
    use fub_abi::format::{DocumentFormat, FormatCapabilities, FormatDescriptor};
    use fub_abi::locale::Locale;
    use fub_abi::rules::path_policy::{self, Naming, MAX_SEGMENT_BYTES};
    use fub_abi::text::Strings;
    use fub_abi::traits::{CommandProvider, VaultRead};
    use fub_sdk::testing::MemoryHost;
    use serde_json::json;

    /// Un host che serve le lavagne come il vault con il formato `canvas`.
    fn host() -> MemoryHost {
        MemoryHost::new().with_format(
            EXTENSION,
            DocumentFormat {
                descriptor: FormatDescriptor::text(CANVAS_FORMAT, "Canvas", &[EXTENSION]),
                capabilities: FormatCapabilities::default(),
            },
        )
    }

    fn spec() -> CommandSpec {
        LavagnaCommands
            .commands()
            .into_iter()
            .find(|spec| spec.id == CANVAS_CREATE)
            .expect("il comando c'è")
    }

    /// Come farebbe il kernel: prima la convalida contro la spec, poi la
    /// chiamata.
    fn invoke(
        host: &mut MemoryHost,
        args: serde_json::Value,
        mode: InvokeMode,
    ) -> Result<CommandOutcome, PluginError> {
        spec().validate_args(&args)?;
        LavagnaCommands.invoke(CANVAS_CREATE, args, mode, host)
    }

    fn created(outcome: CommandOutcome) -> DocId {
        match outcome.effect {
            CommandEffect::Navigate { doc } => doc,
            other => panic!("una lavagna creata si apre, non {other:?}"),
        }
    }

    fn rendered(text: &Text, language: &str) -> String {
        let catalogs = catalog();
        let locale = Locale {
            language: language.to_string(),
            ..Locale::default()
        };
        Strings::new(&catalogs, FALLBACK_LANGUAGE, &locale).render(text)
    }

    fn message(error: &PluginError) -> String {
        rendered(error.message(), "it")
    }

    #[test]
    fn la_spec_tocca_un_documento_e_non_chiede_niente() {
        let spec = spec();
        let names: Vec<_> = spec.params.iter().map(|p| p.name.as_str()).collect();
        assert_eq!(names, [NAME, FOLDER]);
        assert!(spec.params.iter().all(|param| !param.required));
        assert!(spec.scope.writes && spec.scope.reversible);
        assert_eq!(spec.scope.reach, CommandReach::Document);
        assert_eq!(rendered(&spec.title, "it"), "Nuova lavagna");
        assert_eq!(rendered(&spec.title, "en"), "New whiteboard");
        for language in ["it", "en"] {
            assert!(!rendered(&spec.description, language).starts_with("canvas."));
            for param in &spec.params {
                assert!(!rendered(&param.title, language).starts_with("canvas."));
                assert!(!rendered(&param.description, language).starts_with("canvas."));
            }
        }
    }

    #[test]
    fn senza_nome_prende_il_primo_nome_libero() {
        let mut host = host();
        let first = created(invoke(&mut host, json!({}), InvokeMode::Apply).unwrap());
        assert_eq!(first.as_str(), "Lavagna.canvas");
        let second = created(invoke(&mut host, json!({}), InvokeMode::Apply).unwrap());
        assert_eq!(second.as_str(), "Lavagna 1.canvas");
        let placed =
            created(invoke(&mut host, json!({ "folder": "/Idee/" }), InvokeMode::Apply).unwrap());
        assert_eq!(placed.as_str(), "Idee/Lavagna.canvas");

        let english = Locale {
            language: "en-GB".to_string(),
            ..Locale::default()
        };
        let mut abroad = super::tests::host().with_locale(english);
        let doc = created(invoke(&mut abroad, json!({}), InvokeMode::Apply).unwrap());
        assert_eq!(doc.as_str(), "Whiteboard.canvas");
    }

    #[test]
    fn il_file_nuovo_e_la_lavagna_vuota_del_nucleo() {
        let mut host = host();
        let doc = created(invoke(&mut host, json!({ "name": "Idee" }), InvokeMode::Apply).unwrap());
        let source = host.read_document(&doc).unwrap();
        assert_eq!(source, "{\n  \"nodes\": [],\n  \"edges\": []\n}\n");
        let core = Core::open(source.as_str()).expect("il nucleo la apre");
        assert!(core.canvas().nodes.is_empty() && core.canvas().edges.is_empty());
    }

    #[test]
    fn un_nome_tiene_il_suo_posto_e_riceve_l_estensione() {
        let mut host = host();
        let cases = [
            (json!({ "name": "Idee" }), "Idee.canvas"),
            (json!({ "name": "Piano.canvas" }), "Piano.canvas"),
            (json!({ "name": "Mappa.CANVAS" }), "Mappa.CANVAS"),
            (json!({ "name": "Piano v1.2" }), "Piano v1.2.canvas"),
            (
                json!({ "name": "Gatto", "folder": "Animali" }),
                "Animali/Gatto.canvas",
            ),
            (
                json!({ "name": "Altrove/Gatto", "folder": "Animali" }),
                "Altrove/Gatto.canvas",
            ),
            (json!({ "name": " Mari\\Onda " }), "Mari/Onda.canvas"),
            (json!({ "name": "Cafe\u{301}" }), "Caf\u{e9}.canvas"),
        ];
        for (args, expected) in cases {
            let doc = created(invoke(&mut host, args.clone(), InvokeMode::Apply).unwrap());
            assert_eq!(doc.as_str(), expected, "{args}");
            assert!(host.read_document(&doc).is_ok(), "{expected} esiste");
        }
    }

    #[test]
    fn un_nome_preso_e_un_conflitto_e_niente_si_sovrascrive() {
        let mut host = host().with_document("Idee.canvas", "{}");
        for name in ["Idee", "Idee.canvas"] {
            for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
                let error = invoke(&mut host, json!({ "name": name }), mode).unwrap_err();
                assert!(matches!(error, PluginError::AlreadyExists(_)), "{error:?}");
                assert_eq!(
                    message(&error),
                    "«Idee.canvas» c'è già: una lavagna nuova non prende il posto di un file."
                );
            }
        }
        assert_eq!(
            host.read_document(&DocId::new("Idee.canvas")).unwrap(),
            "{}"
        );
        let mut host = host
            .with_document("Lavagna.canvas", "{}")
            .with_document("Lavagna 1.canvas", "{}");
        let doc = created(invoke(&mut host, json!({}), InvokeMode::Apply).unwrap());
        assert_eq!(doc.as_str(), "Lavagna 2.canvas");
    }

    #[test]
    fn un_altro_formato_non_e_una_lavagna() {
        let mut host = host();
        let error = invoke(
            &mut host,
            json!({ "name": "Appunti.md" }),
            InvokeMode::Apply,
        )
        .unwrap_err();
        assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
        assert_eq!(
            message(&error),
            "«Appunti.md» non è il nome di una lavagna: una lavagna è un file `.canvas`."
        );
        assert!(host.read_document(&DocId::new("Appunti.md")).is_err());
    }

    #[test]
    fn un_vault_senza_lavagne_non_ne_crea() {
        let mut host = MemoryHost::new();
        for args in [json!({}), json!({ "name": "Idee.canvas" })] {
            let error = invoke(&mut host, args, InvokeMode::Apply).unwrap_err();
            assert_eq!(
                message(&error),
                "Questo vault non apre le lavagne: nessun formato serve i file `.canvas`."
            );
        }
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }

    #[test]
    fn un_nome_che_non_puo_nascere_e_detto_prima_di_scrivere() {
        let mut host = host();
        let cases = [
            (
                "Idee/",
                "La lavagna non può chiamarsi «Idee/»: manca il nome.",
            ),
            (
                "../Gatto",
                "La lavagna non può chiamarsi «../Gatto.canvas»: «.» e «..» non sono nomi.",
            ),
            (
                ".fub/Gatto",
                "La lavagna non può chiamarsi «.fub/Gatto.canvas»: «.fub» è il modo in cui \
                 il vault è fatto, non ciò che contiene.",
            ),
            (
                "Gatto\u{7}",
                "La lavagna non può chiamarsi «Gatto\u{7}.canvas»: «Gatto\u{7}.canvas» \
                 contiene un carattere di controllo.",
            ),
            (
                "Idee: acqua",
                "La lavagna non può chiamarsi «Idee: acqua.canvas»: «Idee: acqua.canvas» \
                 contiene «:», che un filesystem si riserva.",
            ),
            (
                "CON",
                "La lavagna non può chiamarsi «CON.canvas»: «CON.canvas» è un nome che \
                 Windows si riserva.",
            ),
            (
                "Gatto.",
                "La lavagna non può chiamarsi «Gatto.»: «Gatto.» finisce con un punto, \
                 che Windows toglie.",
            ),
            (
                ".Gatto",
                "La lavagna non può chiamarsi «.Gatto.canvas»: «.Gatto.canvas» comincia \
                 con un punto, e il vault non lo elencherebbe.",
            ),
        ];
        for (name, expected) in cases {
            for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
                let error = invoke(&mut host, json!({ "name": name }), mode).unwrap_err();
                assert!(
                    matches!(error, PluginError::BadArgs(_)),
                    "{name}: {error:?}"
                );
                assert_eq!(message(&error), expected, "{name}");
            }
        }
        let long = "a".repeat(MAX_SEGMENT_BYTES);
        let error = invoke(&mut host, json!({ "name": long }), InvokeMode::Apply).unwrap_err();
        assert!(
            message(&error).ends_with("è troppo lungo (il massimo è 255 byte)."),
            "{}",
            message(&error)
        );
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }

    #[test]
    fn il_piano_nomina_la_lavagna_e_non_scrive() {
        let mut host = host();
        let outcome = invoke(&mut host, json!({ "name": "Idee" }), InvokeMode::DryRun).unwrap();
        let CommandEffect::Plan(plan) = outcome.effect else {
            panic!("una simulazione risponde con un piano");
        };
        assert_eq!(plan.docs, [DocId::new("Idee.canvas")]);
        assert_eq!(
            rendered(&plan.summary, "it"),
            "Crea la lavagna «Idee.canvas»"
        );
        assert!(host.list_documents(None).unwrap().items.is_empty());
    }

    #[test]
    fn la_creazione_dice_che_cosa_ha_fatto_e_si_annulla_nel_cestino() {
        let mut host = host();
        let outcome = invoke(&mut host, json!({ "name": "Idee" }), InvokeMode::Apply).unwrap();
        assert_eq!(
            rendered(outcome.notify.as_ref().unwrap(), "it"),
            "Creata la lavagna «Idee.canvas»"
        );
        let undo = outcome.undo.clone().expect("la creazione si annulla");
        assert_eq!(
            rendered(&undo.label, "en"),
            "the creation of the whiteboard «Idee.canvas»"
        );
        assert_eq!(
            undo.steps,
            [UndoStep::Command {
                command: TRASH.to_string(),
                args: json!({ "doc": "Idee.canvas" }),
            }]
        );
    }

    #[test]
    fn ogni_lingua_nomina_una_lavagna_senza_nome_che_puo_nascere() {
        for catalog in catalog() {
            let stem = &catalog.entries[N_UNTITLED];
            let name = format!("{stem} 12.{EXTENSION}");
            assert!(
                path_policy::check(&name, Naming::New).is_ok(),
                "{}: «{name}»",
                catalog.locale
            );
        }
    }
}
