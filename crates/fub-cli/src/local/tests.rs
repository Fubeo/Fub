//! Test unitari dei comandi locali.

use super::documents::write_with;
use super::*;

fn global_on(vault: &std::path::Path, config: &std::path::Path) -> GlobalArgs {
    GlobalArgs {
        vault: Some(vault.to_str().unwrap().to_string()),
        config_dir: Some(config.to_str().unwrap().to_string()),
        no_watcher: true,
        yes: true,
        ..GlobalArgs::default()
    }
}

fn text_args(doc: &str, text: &str) -> WriteArgs {
    WriteArgs {
        doc: doc.into(),
        base: None,
        force: false,
        stdin: false,
        text: Some(text.into()),
        file: None,
    }
}

#[test]
fn a_new_note_is_written_and_its_revision_told() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let global = global_on(vault.path(), config.path());
    let mut connection = Connection::open(&global).unwrap();
    let printed = std::cell::RefCell::new(None);

    write_with(
        &mut connection,
        &global,
        text_args("Nuova.md", "dalla riga di comando\n"),
        |_| Ok(()),
        |value| *printed.borrow_mut() = Some(value.clone()),
    )
    .unwrap();

    assert_eq!(
        std::fs::read_to_string(vault.path().join("Nuova.md")).unwrap(),
        "dalla riga di comando\n"
    );
    let printed = printed.into_inner().expect("the outcome is printed");
    assert!(printed.to_string().contains("revision"), "{printed}");
}

/// Una nota che non c'era quando la base si è letta, e che un'altra
/// applicazione crea mentre si aspetta il «y», non si sovrascrive: la
/// scrittura di una nota nuova è una creazione, e una creazione non copre
/// ciò che qualcun altro ha appena scritto.
#[test]
fn a_note_created_during_the_prompt_is_not_overwritten() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let global = global_on(vault.path(), config.path());
    let mut connection = Connection::open(&global).unwrap();
    let other = vault.path().join("Nuova.md");

    let result = write_with(
        &mut connection,
        &global,
        text_args("Nuova.md", "dalla riga di comando\n"),
        |_| {
            std::fs::write(&other, "dell'altra applicazione\n").unwrap();
            Ok(())
        },
        |_| {},
    );

    assert!(result.is_err(), "the other application's note was covered");
    assert_eq!(
        std::fs::read_to_string(&other).unwrap(),
        "dell'altra applicazione\n"
    );
}

/// Un collegamento al posto del file degli abbinamenti non si legge
/// attraverso, come nel cancello del native host.
#[cfg(unix)]
#[test]
fn a_linked_pairing_file_is_refused() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let elsewhere = tempfile::tempdir().unwrap();
    let target = elsewhere.path().join("pairs.json");
    std::fs::write(&target, br#"{"pairs":[]}"#).unwrap();
    std::os::unix::fs::symlink(&target, config.path().join("clipper-pairing.json")).unwrap();
    let global = global_on(vault.path(), config.path());
    assert!(pairing(&global, &OutputFormat::Json, PairAction::List, |_| {}).is_err());
}

/// Una cartella al posto del file degli abbinamenti è `denied` (uscita 4) su
/// ogni sistema, non «illeggibile»: su Windows l'apertura dice soltanto
/// «accesso negato», e il rifiuto guarda che cosa c'è al path.
#[test]
fn a_directory_in_place_of_the_pairing_file_is_denied() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    std::fs::create_dir(config.path().join("clipper-pairing.json")).unwrap();
    let global = global_on(vault.path(), config.path());
    let failure = pairing(&global, &OutputFormat::Json, PairAction::List, |_| {}).unwrap_err();
    assert_eq!(
        (failure.code, failure.kind),
        (4, "denied"),
        "{}",
        failure.message
    );
}

/// Un file degli abbinamenti che non si lascia leggere non è un file
/// assente: `pair` lo riscriveva con il solo abbinamento nuovo, e tutte le
/// estensioni già abbinate perdevano il permesso di scrivere.
#[cfg(unix)]
#[test]
fn an_unreadable_pairing_file_is_not_replaced() {
    use std::os::unix::fs::PermissionsExt;

    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let global = global_on(vault.path(), config.path());
    let add = |id: &str| PairAction::Add {
        extension_id: id.to_string(),
        vault: None,
        folder: None,
    };
    pairing(&global, &OutputFormat::Json, add("prima"), |_| {}).unwrap();
    let path = config.path().join("clipper-pairing.json");
    let before = std::fs::read(&path).unwrap();
    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o000)).unwrap();
    // Da root il file si legge lo stesso, e il banco non prova niente.
    if std::fs::read(&path).is_ok() {
        eprintln!("si salta: questo utente legge anche un file 000");
        return;
    }

    let listed = pairing(&global, &OutputFormat::Json, PairAction::List, |_| {});
    let added = pairing(&global, &OutputFormat::Json, add("seconda"), |_| {});

    std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o600)).unwrap();
    assert!(listed.is_err(), "an unreadable file is not an empty list");
    assert!(added.is_err(), "an unreadable file was replaced");
    assert_eq!(std::fs::read(&path).unwrap(), before);
}

/// La risposta di un comando `pair`.
fn asked(global: &GlobalArgs, action: PairAction) -> serde_json::Value {
    let answer = std::cell::RefCell::new(serde_json::Value::Null);
    pairing(global, &OutputFormat::Json, action, |value| {
        *answer.borrow_mut() = value.clone();
    })
    .unwrap();
    answer.into_inner()["data"].take()
}

fn pair_to(vault: Option<&str>, folder: Option<&str>) -> PairAction {
    PairAction::Add {
        extension_id: "clip".into(),
        vault: vault.map(str::to_string),
        folder: folder.map(str::to_string),
    }
}

/// Una voce che non si capisce non dà niente, ma è di chi l'ha scritta: un
/// altro abbinamento la lascia dov'è, `pairs` dice che cosa non va, e
/// `unpair` la toglie con le altre.
#[test]
fn a_pairing_entry_that_is_not_understood_is_kept_and_told() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let global = global_on(vault.path(), config.path());
    let path = config.path().join("clipper-pairing.json");
    let wrong = serde_json::json!({ "extension_id": "clip", "Folder": "Clips" });
    let other = serde_json::json!({ "extension_id": "altra", "folder": null });
    std::fs::write(
        &path,
        serde_json::json!({ "pairs": [wrong, other] }).to_string(),
    )
    .unwrap();

    asked(&global, pair_to(None, Some("Web")));
    let listed = asked(&global, PairAction::List);
    assert_eq!(listed["items"][0]["entry"], wrong, "{listed}");
    let why = listed["items"][0]["invalid"].as_str().unwrap();
    assert!(why.contains("Folder"), "{why}");
    assert_eq!(listed["items"][1]["entry"], other, "{listed}");
    assert_eq!(
        listed["items"][2],
        serde_json::json!({ "extension_id": "clip", "folder": "Web" })
    );

    let removed = asked(
        &global,
        PairAction::Remove {
            extension_id: "clip".into(),
        },
    );
    assert_eq!(removed["removed"], 2);
    let left: serde_json::Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
    assert_eq!(left, serde_json::json!({ "pairs": [other] }));
}

/// Un abbinamento a una cartella non restringe quello più largo che c'è già:
/// il comando lo dice, con il modo di toglierlo, e non lo toglie da sé.
#[test]
fn a_wider_pairing_already_there_is_told() {
    let whole = pair_to(None, None);
    let clips = pair_to(None, Some("Clips"));
    let in_main = |folder| pair_to(Some("main"), folder);
    for (first, then, told) in [
        (whole.clone(), clips.clone(), true),
        (in_main(None), clips.clone(), true),
        (clips.clone(), pair_to(None, Some("Clips/Web")), true),
        (whole.clone(), in_main(None), true),
        (clips.clone(), in_main(Some("Clips")), true),
        (clips.clone(), whole.clone(), false),
        (clips.clone(), clips.clone(), false),
        (clips.clone(), pair_to(None, Some("ClipsWeb")), false),
        (in_main(None), pair_to(Some("altro"), Some("Clips")), false),
    ] {
        let vault = tempfile::tempdir().unwrap();
        let config = tempfile::tempdir().unwrap();
        let global = global_on(vault.path(), config.path());
        assert!(asked(&global, first.clone())["warning"].is_null());
        let answer = asked(&global, then.clone());
        let warning = answer["warning"].as_str();
        assert_eq!(warning.is_some(), told, "{first:?} {then:?}: {answer}");
        if let Some(warning) = warning {
            assert!(
                warning.contains("fub-cli pair unpair --extension-id clip"),
                "{warning}"
            );
        }
        let kept = asked(&global, PairAction::List)["total"].clone();
        let same = format!("{first:?}") == format!("{then:?}");
        assert_eq!(kept, if same { 1 } else { 2 });
    }
}

/// Una prova di `pair` dice che cosa farebbe, e il file degli abbinamenti
/// resta com'è: abbinava e toglieva davvero.
#[test]
fn a_dry_run_pairs_and_unpairs_nothing() {
    let vault = tempfile::tempdir().unwrap();
    let config = tempfile::tempdir().unwrap();
    let global = global_on(vault.path(), config.path());
    let trial = GlobalArgs {
        dry_run: true,
        ..global.clone()
    };
    let path = config.path().join("clipper-pairing.json");
    let unpair = PairAction::Remove {
        extension_id: "clip".into(),
    };

    let answer = asked(&trial, pair_to(None, Some("Web")));
    assert_eq!(answer["would_pair"], "clip", "{answer}");
    assert!(!path.exists(), "a dry run paired");

    asked(&global, pair_to(None, Some("Web")));
    let before = std::fs::read(&path).unwrap();
    let answer = asked(&trial, unpair.clone());
    assert_eq!(answer["would_remove"], 1, "{answer}");
    assert_eq!(std::fs::read(&path).unwrap(), before);
    assert_eq!(asked(&global, unpair)["removed"], 1);
}

#[test]
fn a_property_that_is_there_is_asked_with_a_question_mark() {
    use fub_abi::{PropertyFilter, PropertyTest, QueryPredicate};
    let read = |raw: &str| match parse_property_flag(raw) {
        Ok(QueryPredicate::Property {
            filter: PropertyFilter { key, test },
        }) => (key, test),
        other => panic!("{raw}: {:?}", other.is_ok()),
    };
    for raw in ["stato?", " stato? ", "stato?=exists", "stato=exists"] {
        assert_eq!(read(raw), ("stato".into(), PropertyTest::Exists), "{raw}");
    }
    assert_eq!(
        read("stato!=exists"),
        ("stato".into(), PropertyTest::Missing)
    );
    // Il `?` fa parte del nome quando si confronta un valore.
    assert_eq!(read("fatto?=si").0, "fatto?");
    for raw in ["?", "?=exists", "stato"] {
        assert!(parse_property_flag(raw).is_err(), "{raw}");
    }
}
