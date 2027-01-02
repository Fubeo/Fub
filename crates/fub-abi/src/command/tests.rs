use super::*;
use serde_json::json;

fn spec() -> CommandSpec {
    CommandSpec::new("vault.replace", "Sostituisci nel vault")
        .describing("Sostituisce un testo in tutte le note del vault.")
        .with_param(ParamSpec::new("find", "Cerca", ParamKind::Text).required())
        .with_param(ParamSpec::new("replace", "Sostituisci con", ParamKind::Text).required())
        .with_param(ParamSpec::new(
            "whole_word",
            "Parole intere",
            ParamKind::Bool,
        ))
        .with_param(ParamSpec::new("docs", "Solo in", ParamKind::Documents))
        .with_scope(CommandScope::writing(CommandReach::Documents))
}

#[test]
fn a_missing_required_argument_is_named() {
    let err = spec()
        .validate_args(&json!({ "replace": "b" }))
        .unwrap_err();
    let PluginError::BadArgs(msg) = err else {
        panic!("un argomento che manca è BadArgs")
    };
    assert!(
        msg.to_string().contains("find"),
        "il messaggio nomina cosa manca: {msg}"
    );
}

#[test]
fn null_counts_as_absent_in_both_directions() {
    // È ciò che manda un chiamante JSON che non ha niente da dire.
    assert!(spec()
        .validate_args(&json!({ "find": "a", "replace": "b", "whole_word": null }))
        .is_ok());
    assert!(
        spec()
            .validate_args(&json!({ "find": null, "replace": "b" }))
            .is_err(),
        "per un obbligatorio, `null` è assente — quindi è un errore"
    );
}

#[test]
fn the_kind_of_an_argument_is_checked() {
    assert!(
        spec()
            .validate_args(&json!({ "find": "a", "replace": "b", "whole_word": "sì" }))
            .is_err(),
        "una stringa non è un booleano: `\"false\"` sarebbe vero"
    );
    assert!(
        spec()
            .validate_args(&json!({ "find": "a", "replace": "b", "docs": ["x.md", 3] }))
            .is_err(),
        "un elenco di documenti sono stringhe, tutte"
    );
    assert!(spec()
        .validate_args(&json!({ "find": "a", "replace": "b", "docs": [] }))
        .is_ok());
}

#[test]
fn an_undeclared_argument_is_refused_not_ignored() {
    let err = spec()
        .validate_args(&json!({ "find": "a", "replace": "b", "regex": true }))
        .unwrap_err();
    let PluginError::BadArgs(msg) = err else {
        panic!("BadArgs")
    };
    assert!(
        msg.to_string().contains("regex") && msg.to_string().contains("find"),
        "il messaggio dice cosa è di troppo e cosa era dichiarato: {msg}"
    );
}

#[test]
fn no_arguments_is_null_or_empty_object() {
    let plain = CommandSpec::new("search.open", "Cerca");
    assert!(plain.validate_args(&serde_json::Value::Null).is_ok());
    assert!(plain.validate_args(&json!({})).is_ok());
    assert!(
        plain.validate_args(&json!("cerca")).is_err(),
        "gli argomenti sono un oggetto, non un valore nudo"
    );
}

#[test]
fn a_choice_only_accepts_declared_values() {
    let spec = CommandSpec::new("note.export", "Esporta").with_param(
        ParamSpec::new(
            "format",
            "Formato",
            ParamKind::Choice(vec![Choice::new("html", "HTML"), Choice::new("pdf", "PDF")]),
        )
        .required(),
    );
    assert!(spec.validate_args(&json!({ "format": "html" })).is_ok());
    let err = spec
        .validate_args(&json!({ "format": "docx" }))
        .unwrap_err();
    let PluginError::BadArgs(msg) = err else {
        panic!("BadArgs")
    };
    assert!(
        msg.to_string().contains("html") && msg.to_string().contains("pdf"),
        "chi sbaglia una scelta deve leggere quali erano: {msg}"
    );
}

#[test]
fn a_plan_names_every_document_it_would_touch() {
    let edit = EditRequest::new(crate::edit::Revision::of("ciao"), Vec::new());
    let mut plan = CommandPlan {
        summary: "due note".into(),
        // Chi ha scritto il piano si è dimenticato di `b.md`.
        docs: vec![DocId::new("a.md")],
        edits: vec![
            PlannedEdit::new(DocId::new("a.md"), edit.clone()),
            PlannedEdit::new(DocId::new("b.md"), edit),
        ],
    };
    plan.complete();
    assert_eq!(
        plan.docs,
        vec![DocId::new("a.md"), DocId::new("b.md")],
        "l'insieme impattato è ciò che l'utente approva: l'host lo completa"
    );
}

#[test]
fn the_reach_of_a_command_is_ordered() {
    assert!(CommandReach::Documents > CommandReach::Document);
    assert!(CommandReach::Vault > CommandReach::Documents);
    assert!(
        CommandScope::read_only().reach == CommandReach::Session,
        "chi non dichiara niente non tocca il vault"
    );
    assert!(!CommandScope::read_only().writes);
    assert!(
        !CommandScope::writing(CommandReach::Vault)
            .irreversible()
            .reversible
    );
}

fn vault() -> Vec<DocId> {
    [
        "Lavoro/Relazione.docx",
        "Relazione.md",
        "Archivio/Bilancio.docx",
        "Bilancio.odt",
        "Note/Lettera.docx",
    ]
    .into_iter()
    .map(DocId::new)
    .collect()
}

fn word(doc: &DocId) -> bool {
    [".docx", ".odt"]
        .iter()
        .any(|ext| doc.as_str().ends_with(ext))
}

#[test]
fn a_document_written_by_name_is_the_one_the_command_accepts() {
    let one = |raw: &str| document_named(raw, vault(), word);
    let relazione = DocumentNamed::One(DocId::new("Lavoro/Relazione.docx"));
    // Il nome, il nome del file, il percorso senza estensione, senza
    // distinzione di maiuscole: la nota omonima non conta, il comando non
    // la vuole.
    assert_eq!(one("Relazione"), relazione);
    assert_eq!(one(" relazione "), relazione);
    assert_eq!(one("Relazione.docx"), relazione);
    assert_eq!(one("lavoro/relazione"), relazione);
    assert_eq!(one("LAVORO/RELAZIONE.DOCX"), relazione);
}

/// Il punto nel nome di una cartella non è un'estensione.
#[test]
fn a_dot_in_a_folder_is_not_an_extension() {
    let docs = || ["v1.2/README", "v1.md"].into_iter().map(DocId::new);
    let named = |raw: &str| document_named(raw, docs(), |_| true);
    assert_eq!(named("v1"), DocumentNamed::One(DocId::new("v1.md")));
    assert_eq!(
        named("readme"),
        DocumentNamed::One(DocId::new("v1.2/README"))
    );
}

#[test]
fn an_existing_id_is_itself_even_when_the_command_refuses_it() {
    assert_eq!(
        document_named("Relazione.md", vault(), word),
        DocumentNamed::One(DocId::new("Relazione.md"))
    );
}

const KEYS: DocumentNameKeys<'static> = DocumentNameKeys {
    missing: "doc.missing",
    ambiguous: "doc.ambiguous",
};

fn message(error: PluginError) -> crate::text::Message {
    match error {
        PluginError::BadArgs(text) => text.as_message().cloned().expect("una frase del catalogo"),
        other => panic!("atteso BadArgs, arrivato {other:?}"),
    }
}

#[test]
fn a_written_name_resolves_and_a_chosen_id_does_not_list_the_vault() {
    let resolved = resolve_document_name("relazione", |_| false, || Ok(vault()), word, KEYS);
    assert_eq!(resolved.unwrap(), DocId::new("Lavoro/Relazione.docx"));
    // Chi sceglie dall'elenco passa un id che c'è: il vault non si elenca.
    let chosen = resolve_document_name(
        "Relazione.md",
        |doc| doc.as_str() == "Relazione.md",
        || panic!("un id che c'è non elenca il vault"),
        word,
        KEYS,
    );
    assert_eq!(chosen.unwrap(), DocId::new("Relazione.md"));
}

#[test]
fn a_name_that_fits_none_or_many_is_the_phrase_of_the_command() {
    let none = resolve_document_name(" Preventivo ", |_| false, || Ok(vault()), word, KEYS);
    let none = message(none.unwrap_err());
    assert_eq!(none.key, "doc.missing");
    assert_eq!(
        none.arg("doc"),
        Some(&crate::text::ArgValue::Text("Preventivo".into()))
    );
    let many = resolve_document_name("bilancio", |_| false, || Ok(vault()), word, KEYS);
    let many = message(many.unwrap_err());
    assert_eq!(many.key, "doc.ambiguous");
    assert_eq!(
        many.arg("docs"),
        Some(&crate::text::ArgValue::Text(
            "Archivio/Bilancio.docx, Bilancio.odt".into()
        ))
    );
}

#[test]
fn many_homonyms_are_cut_after_five() {
    let docs: Vec<DocId> = (1..=7)
        .map(|n| DocId::new(format!("c{n}/Nota.md")))
        .collect();
    assert_eq!(
        homonyms(&docs),
        "c1/Nota.md, c2/Nota.md, c3/Nota.md, c4/Nota.md, c5/Nota.md, …"
    );
}

#[test]
fn no_document_or_many_are_said_not_guessed() {
    assert_eq!(
        document_named("Preventivo", vault(), word),
        DocumentNamed::None
    );
    assert_eq!(document_named("   ", vault(), word), DocumentNamed::None);
    assert_eq!(
        document_named("bilancio", vault(), word),
        DocumentNamed::Many(vec![
            DocId::new("Archivio/Bilancio.docx"),
            DocId::new("Bilancio.odt"),
        ])
    );
}

/// La forma è additiva: senza, il JSON è quello di prima; con, porta il suo
/// tag; e una spec di prima (senza il campo) si legge ancora.
#[test]
fn a_param_shape_is_additive_on_the_wire() {
    let plain = ParamSpec::new("name", "Nome", ParamKind::Text);
    let wire = serde_json::to_value(&plain).unwrap();
    assert!(wire.get("shape").is_none(), "{wire}");
    assert_eq!(serde_json::from_value::<ParamSpec>(wire).unwrap(), plain);

    let template = ParamSpec::new("template", "Modello", ParamKind::Text).shaped(
        ParamShape::note_in_folder("fub.template", "template.folder"),
    );
    let wire = serde_json::to_value(&template).unwrap();
    assert_eq!(
        wire["shape"],
        json!({ "kind": "note_in_folder", "component": "fub.template", "setting": "template.folder" })
    );
    assert_eq!(serde_json::from_value::<ParamSpec>(wire).unwrap(), template);

    let properties =
        ParamSpec::new("properties", "Proprietà", ParamKind::Text).shaped(ParamShape::Properties);
    let wire = serde_json::to_value(&properties).unwrap();
    assert_eq!(wire["shape"], json!({ "kind": "properties" }));
    assert_eq!(
        serde_json::from_value::<ParamSpec>(wire).unwrap(),
        properties
    );
}

/// La forma non cambia ciò che il comando accetta: un testo qualunque resta
/// un argomento valido, anche se non nomina un modello.
#[test]
fn a_param_shape_does_not_narrow_what_is_accepted() {
    let spec = CommandSpec::new("note.from_template", "Da un modello").with_param(
        ParamSpec::new("template", "Modello", ParamKind::Text)
            .shaped(ParamShape::note_in_folder(
                "fub.template",
                "template.folder",
            ))
            .required(),
    );
    assert!(spec
        .validate_args(&json!({ "template": "Altrove/Mio.md" }))
        .is_ok());
}
