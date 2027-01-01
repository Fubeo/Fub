//! «Nuova Base»: il comando [`BASE_CREATE`], che fa nascere un `.base` con una
//! vista Tabella e lo apre (UX-046).
//!
//! È la strada della palette e del menu «Nuovo» (l'albero, una cartella, il
//! menu File), con le regole di `note.create` per il posto:
//!
//! - senza `folder` la Base nasce nella cartella delle note nuove
//!   (`files.new-note-folder`); con `folder` (anche vuoto, la radice) lì;
//! - senza nome, il primo nome libero della famiglia «Base», «Base 1», …;
//!   con un nome, quel nome: senza estensione riceve `.base`, con quella di
//!   un altro formato è un errore, e occupato è un conflitto, mai una
//!   sovrascrittura (`create_document` lo rifiuta anche se qualcuno lo ha
//!   preso dopo il controllo); un nome semplice va in `folder`, un path
//!   resta dov'è;
//! - il testo è quello della Base nata dal «/» in una nota: una vista
//!   Tabella (`view`, o «Tabella» nella lingua di chi la crea) sulle note
//!   della cartella in cui nasce e delle sue sottocartelle; nella radice
//!   guarda tutto il vault. Il testo si rilegge con il modello di
//!   `fub-format-base` prima di toccare il vault.
//!
//! In simulazione si fanno gli stessi controlli e non si scrive niente.
//! Applicato, risponde con `Navigate`, che apre la Base; l'annullamento la
//! manda nel cestino.

use fub_abi::rules::path_policy;

use super::*;
use crate::new_names::{self, one, Said};

/// Crea un `.base` con una vista Tabella e lo apre.
pub const BASE_CREATE: &str = "base.create";

const FOLDER: &str = "folder";
const EXTENSION: &str = "base";

const N_UNTITLED: &str = "base.create.untitled";
const N_VIEW: &str = "base.create.view_name";
const P_CREATE: &str = "base.create.p_create";
const N_CREATED: &str = "base.create.n_created";
const U_CREATE: &str = "base.create.u_create";
const E_NO_FORMAT: &str = "base.create.e_no_format";
const E_NOT_BASE: &str = "base.create.e_not_base";
const E_TAKEN: &str = "base.create.e_taken";
const E_VIEW: &str = "base.create.e_view";
const E_SOURCE: &str = "base.create.e_source";

const SAID: Said = Said {
    plan: P_CREATE,
    done: N_CREATED,
    undo: U_CREATE,
};

pub(super) fn spec() -> CommandSpec {
    CommandSpec::new(BASE_CREATE, Text::key(format!("{BASE_CREATE}.title")))
        .describing(Text::key(format!("{BASE_CREATE}.desc")))
        .with_param(parameter(BASE_CREATE, NAME, ParamKind::Text))
        .with_param(parameter(BASE_CREATE, FOLDER, ParamKind::Text))
        .with_param(parameter(BASE_CREATE, VIEW, ParamKind::Text))
        // Un documento solo, e il cestino lo rende reversibile: lo stesso
        // raggio di `note.create` e di `canvas.create`.
        .with_scope(CommandScope::writing(CommandReach::Document))
}

pub(super) fn base_create(
    args: Args<'_>,
    mode: InvokeMode,
    host: &mut dyn HostApi,
) -> Result<CommandOutcome, PluginError> {
    let doc = target(args.text(NAME), args.text(FOLDER), host)?;
    let view = match args.text(VIEW).map(str::trim) {
        Some("") => return Err(PluginError::BadArgs(Text::key(E_VIEW))),
        Some(view) => view.to_string(),
        None => new_names::phrase(host, &catalog(), N_VIEW),
    };
    let source = source(&doc, &view)?;
    new_names::create(host, mode, doc, &source, &SAID)
}

/// Il testo della Base nuova: il filtro sulla cartella in cui nasce (niente
/// filtro nella radice) e una vista Tabella, riletta dal modello: il comando
/// non promette un file che la Base non saprebbe aprire. Il «/» dell'editor
/// passa da qui; l'host finto del client la ripete (`fakeBaseText`).
pub(super) fn source(doc: &DocId, view: &str) -> Result<String, PluginError> {
    let folder = doc
        .as_str()
        .rsplit_once('/')
        .map_or("", |(folder, _)| folder);
    let quoted = |text: &str| serde_json::to_string(text).unwrap_or_default();
    let filter = if folder.is_empty() {
        String::new()
    } else {
        format!(
            "filters:\n  condition:\n    file: path\n    op: in_folder\n    value: {}\n",
            quoted(folder)
        )
    };
    let source = format!(
        "{filter}views:\n  - name: {}\n    type: table\n",
        quoted(view)
    );
    BaseDefinition::parse(&source).map_err(|error| {
        PluginError::Internal(Text::message(
            E_SOURCE,
            vec![
                Arg::text(DOC, doc.as_str()),
                Arg::text("reason", error.to_string()),
            ],
        ))
    })?;
    Ok(source)
}

/// La Base che nasce dagli argomenti, dopo ogni controllo che si può fare
/// prima di scrivere. La regola dei nomi nuovi la applica `create_document`,
/// come per una nota nuova.
fn target(
    name: Option<&str>,
    folder: Option<&str>,
    host: &dyn HostApi,
) -> Result<DocId, PluginError> {
    if !is_base(host, &DocId::new(format!("x.{EXTENSION}"))) {
        return Err(PluginError::BadArgs(Text::key(E_NO_FORMAT)));
    }
    let folder = match folder {
        Some(_) => new_names::chosen_folder(folder),
        None => crate::formats::new_note_folder(host),
    };
    // Il nome si legge nella forma che `create_document` scriverà, quindi il
    // piano, `Navigate`, l'annullamento e il filtro sulla cartella nominano il
    // file che c'è davvero; se il nome non può nascere lo dice lui.
    let doc = match name.and_then(|name| new_names::placed(name, &folder)) {
        Some(written) => {
            let written = crate::formats::with_extension(host, &written, EXTENSION);
            DocId::new(path_policy::normalized(&written))
        }
        None => {
            let stem = new_names::phrase(host, &catalog(), N_UNTITLED);
            let first = new_names::placed(&format!("{stem}.{EXTENSION}"), &folder);
            host.free_name(&DocId::new(first.unwrap_or_default()))
        }
    };
    if !is_base(host, &doc) {
        return Err(PluginError::BadArgs(one(E_NOT_BASE, &doc)));
    }
    // Il controllo che `create_document` rifarà, detto prima: il piano non
    // promette una Base che non può nascere.
    if host.free_name(&doc) != doc {
        return Err(PluginError::AlreadyExists(one(E_TAKEN, &doc)));
    }
    Ok(doc)
}

/// Le frasi del comando: chiave, italiano, inglese.
pub(super) const STRINGS: &[(&str, &str, &str)] = &[
    ("base.create.title", "Nuova Base", "New Base"),
    (
        "base.create.desc",
        "Crea un file .base con una vista Tabella sulle note della sua cartella e lo apre. Senza cartella nasce in quella delle note nuove. Si annulla mandandolo nel cestino.",
        "Creates a .base file with a Table view of the notes in its folder and opens it. Without a folder it goes to the new-notes folder. Undone by moving it to the trash.",
    ),
    ("base.create.name.title", "Nome", "Name"),
    (
        "base.create.name.desc",
        "Il nome della Base. Senza nome, il primo libero fra «Base», «Base 1», …",
        "The name of the Base. Without a name, the first free one among “Base”, “Base 1”, …",
    ),
    ("base.create.folder.title", "Cartella", "Folder"),
    (
        "base.create.folder.desc",
        "La cartella in cui nasce, e di cui mostra le note. Vuota è la radice del vault.",
        "The folder it is created in, whose notes it shows. Empty is the vault root.",
    ),
    ("base.create.view.title", "Vista", "View"),
    (
        "base.create.view.desc",
        "Il nome della vista Tabella. Senza, «Tabella».",
        "The name of the Table view. Without one, “Table”.",
    ),
    (N_UNTITLED, "Base", "Base"),
    (N_VIEW, "Tabella", "Table"),
    (P_CREATE, "Crea la Base «{doc}»", "Create the Base “{doc}”"),
    (N_CREATED, "Creata la Base «{doc}»", "Created the Base “{doc}”"),
    (
        U_CREATE,
        "la creazione della Base «{doc}»",
        "creating the Base “{doc}”",
    ),
    (
        E_NO_FORMAT,
        "Questo vault non apre le Base: nessun formato serve i file `.base`.",
        "This vault does not open Bases: no format serves `.base` files.",
    ),
    (
        E_NOT_BASE,
        "«{doc}» non è il nome di una Base: una Base è un file `.base`.",
        "“{doc}” is not the name of a Base: a Base is a `.base` file.",
    ),
    (
        E_TAKEN,
        "«{doc}» c'è già: una Base nuova non prende il posto di un file.",
        "“{doc}” already exists: a new Base does not take the place of a file.",
    ),
    (
        E_VIEW,
        "Il nome della vista è vuoto.",
        "The view name is empty.",
    ),
    (
        E_SOURCE,
        "La Base «{doc}» non si è potuta scrivere: {reason}",
        "The Base “{doc}” could not be written: {reason}",
    ),
];

#[cfg(test)]
mod tests {
    use super::*;
    use crate::new_names::{FALLBACK_LANGUAGE, TRASH};
    use fub_abi::command::UndoStep;
    use fub_abi::format::{DocumentFormat, FormatCapabilities, FormatDescriptor};
    use fub_abi::locale::Locale;
    use fub_abi::settings::{SettingKind, SettingSpec, SettingValue};
    use fub_abi::text::Strings;
    use fub_abi::traits::VaultRead;
    use fub_sdk::testing::MemoryHost;

    /// Un host che serve i `.base` come il vault con il formato Base.
    fn host() -> MemoryHost {
        MemoryHost::new().with_format(
            EXTENSION,
            DocumentFormat {
                descriptor: FormatDescriptor::text(BASE_FORMAT_ID, "Base", &[EXTENSION]),
                capabilities: FormatCapabilities::default(),
            },
        )
    }

    fn invoke(
        host: &mut MemoryHost,
        args: Value,
        mode: InvokeMode,
    ) -> Result<CommandOutcome, PluginError> {
        let spec = BaseCommands
            .commands()
            .into_iter()
            .find(|spec| spec.id == BASE_CREATE)
            .expect("il comando c'è");
        spec.validate_args(&args)?;
        BaseCommands.invoke(BASE_CREATE, args, mode, host)
    }

    fn created(outcome: CommandOutcome) -> DocId {
        match outcome.effect {
            CommandEffect::Navigate { doc } => doc,
            other => panic!("una Base creata si apre, non {other:?}"),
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

    #[test]
    fn nasce_nella_cartella_scelta_con_la_tabella_delle_sue_note() {
        let mut host = host();
        let doc = created(
            invoke(
                &mut host,
                json!({ "folder": "Libri/2026" }),
                InvokeMode::Apply,
            )
            .unwrap(),
        );
        assert_eq!(doc.as_str(), "Libri/2026/Base.base");
        // Lo stesso testo dell'host finto (`fakeBaseText` in `fake-base.ts`).
        assert_eq!(
            host.read_document(&doc).unwrap(),
            "filters:\n  condition:\n    file: path\n    op: in_folder\n    value: \"Libri/2026\"\nviews:\n  - name: \"Tabella\"\n    type: table\n"
        );
        let second = created(
            invoke(
                &mut host,
                json!({ "folder": "Libri/2026" }),
                InvokeMode::Apply,
            )
            .unwrap(),
        );
        assert_eq!(second.as_str(), "Libri/2026/Base 1.base");
        let root = created(
            invoke(
                &mut host,
                json!({ "folder": "", "name": "Letture", "view": "Table" }),
                InvokeMode::Apply,
            )
            .unwrap(),
        );
        assert_eq!(root.as_str(), "Letture.base");
        assert_eq!(
            host.read_document(&root).unwrap(),
            "views:\n  - name: \"Table\"\n    type: table\n"
        );
    }

    #[test]
    fn senza_cartella_nasce_in_quella_delle_note_nuove() {
        let spec = SettingSpec::new(
            "files.new-note-folder",
            "Cartella delle nuove note",
            SettingKind::Text {
                default: String::new(),
            },
        );
        let mut host = host().with_value(spec, SettingValue::Text("Inbox".into()));
        let doc = created(invoke(&mut host, json!({}), InvokeMode::Apply).unwrap());
        assert_eq!(doc.as_str(), "Inbox/Base.base");
        let english = Locale {
            language: "en".to_string(),
            ..Locale::default()
        };
        let mut abroad = super::tests::host().with_locale(english);
        let doc = created(invoke(&mut abroad, json!({}), InvokeMode::Apply).unwrap());
        assert!(abroad
            .read_document(&doc)
            .unwrap()
            .contains("name: \"Table\""));
    }

    #[test]
    fn un_nome_preso_o_di_un_altro_formato_non_scrive_niente() {
        let mut host = host().with_document("Letture.base", "views: []\n");
        for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
            let error =
                invoke(&mut host, json!({ "name": "Letture", "folder": "" }), mode).unwrap_err();
            assert!(matches!(error, PluginError::AlreadyExists(_)), "{error:?}");
        }
        assert_eq!(
            host.read_document(&DocId::new("Letture.base")).unwrap(),
            "views: []\n"
        );
        let error = invoke(
            &mut host,
            json!({ "name": "Appunti.md", "folder": "" }),
            InvokeMode::Apply,
        )
        .unwrap_err();
        assert_eq!(
            rendered(error.message(), "it"),
            "«Appunti.md» non è il nome di una Base: una Base è un file `.base`."
        );
        assert!(host.read_document(&DocId::new("Appunti.md")).is_err());
        let mut bare = MemoryHost::new();
        assert!(invoke(&mut bare, json!({}), InvokeMode::Apply).is_err());
    }

    /// Il comando apre, annulla e filtra il file che nasce davvero: il nome si
    /// legge nella forma che `create_document` scrive.
    #[test]
    fn il_nome_detto_e_quello_che_nasce() {
        for (name, folder, born) in [
            ("Progetti\\Idee", "", "Progetti/Idee.base"),
            ("Progetti / Idee", "", "Progetti/Idee.base"),
            ("/Idee", "", "Idee.base"),
            ("Idee", "Progetti\\Casa ", "Progetti/Casa/Idee.base"),
            ("Perche\u{301}", "", "Perch\u{e9}.base"),
        ] {
            let mut host = host();
            let args = json!({ "name": name, "folder": folder });
            let dry = invoke(&mut host, args.clone(), InvokeMode::DryRun).unwrap();
            let CommandEffect::Plan(plan) = dry.effect else {
                panic!("un piano")
            };
            assert_eq!(plan.docs, [DocId::new(born)], "{name}");
            let outcome = invoke(&mut host, args, InvokeMode::Apply).unwrap();
            assert_eq!(
                outcome.undo.as_ref().expect("si annulla").steps,
                [UndoStep::Command {
                    command: TRASH.to_string(),
                    args: json!({ "doc": born }),
                }]
            );
            assert_eq!(created(outcome).as_str(), born, "{name}");
            let text = host.read_document(&DocId::new(born)).unwrap();
            let inside = born.rsplit_once('/').map(|(folder, _)| folder);
            assert_eq!(
                inside.is_some_and(|folder| text.contains(&format!("value: \"{folder}\""))),
                inside.is_some(),
                "{text}"
            );
        }
    }

    #[test]
    fn dice_cosa_ha_fatto_e_si_annulla_nel_cestino() {
        let mut host = host();
        let dry = invoke(&mut host, json!({ "folder": "" }), InvokeMode::DryRun).unwrap();
        assert!(matches!(dry.effect, CommandEffect::Plan(_)));
        assert!(host.read_document(&DocId::new("Base.base")).is_err());
        let outcome = invoke(&mut host, json!({ "folder": "" }), InvokeMode::Apply).unwrap();
        assert_eq!(
            rendered(outcome.notify.as_ref().unwrap(), "it"),
            "Creata la Base «Base.base»"
        );
        let undo = outcome.undo.clone().expect("la creazione si annulla");
        assert_eq!(
            undo.steps,
            [UndoStep::Command {
                command: TRASH.to_string(),
                args: json!({ "doc": "Base.base" }),
            }]
        );
    }
}
