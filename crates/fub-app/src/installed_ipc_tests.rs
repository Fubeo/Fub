use super::*;

/// I comandi che avviano programmi della macchina (`open_with`,
/// `craft_render`, `reveal_in_system`…) li chiede soltanto la shell
/// principale: una finestra di documento, il visore o una finestra
/// navigata su un remoto ricevono `permission_denied` prima del lavoro.
#[test]
fn only_the_local_main_shell_passes_the_main_shell_gate() {
    const LOCAL: &str = "tauri://localhost/";
    assert!(main_shell_only("main", LOCAL, "render").is_ok());
    assert!(main_shell_only("main", "http://tauri.localhost/", "render").is_ok());
    for (label, origin) in [
        ("document-1", LOCAL),
        ("fub-viewer", LOCAL),
        ("MAIN", LOCAL),
        ("main", "https://esempio.it/"),
        ("main", "fub-asset://localhost/3"),
    ] {
        assert!(
            matches!(
                main_shell_only(label, origin, "render"),
                Err(PluginError::PermissionDenied(_))
            ),
            "{label} su {origin} è passata"
        );
    }
}

/// Una scelta d'avvio di cui il disco non sa dire se c'è non vale «avvio
/// pieno»: illeggibile, vale limitato.
#[cfg(unix)]
#[test]
fn an_unreachable_limited_choice_starts_limited() {
    use std::os::unix::fs::PermissionsExt;
    let temp = tempfile::tempdir().unwrap();
    let config = Utf8Path::from_path(temp.path()).unwrap().join("config");
    std::fs::create_dir(&config).unwrap();
    std::fs::write(
        config.join("installed-limited.json"),
        br#"{"enabled":true}"#,
    )
    .unwrap();
    std::fs::set_permissions(&config, std::fs::Permissions::from_mode(0o600)).unwrap();
    let reachable = std::fs::metadata(config.join("installed-limited.json")).is_ok();
    let mode = limited_startup(Some(config.as_path()));
    std::fs::set_permissions(&config, std::fs::Permissions::from_mode(0o700)).unwrap();
    // Da root la cartella si attraversa lo stesso: non c'è niente da provare.
    if !reachable {
        assert!(mode.enabled, "an unreadable choice reopened the plugins");
    }
    let missing = config.with_file_name("assente");
    assert!(!limited_startup(Some(missing.as_path())).enabled);
}

/// `open` assente o `null` è una lettura semplice; una chiave malformata
/// è `BadArgs` prima che il comando tocchi l'host.
#[test]
fn the_open_key_is_optional_and_checked() {
    assert!(open_key(None).unwrap().is_none());
    assert_eq!(
        open_key(Some("sessione-1")).unwrap().unwrap().as_str(),
        "sessione-1"
    );
    for bad in ["", "a/b", "../x", "a b"] {
        assert!(matches!(open_key(Some(bad)), Err(PluginError::BadArgs(_))));
    }
}

#[test]
fn installation_ids_are_strict_decimal_u64_strings() {
    assert_eq!(parse_installation("0").unwrap(), 0);
    assert_eq!(
        parse_installation("18446744073709551615").unwrap(),
        u64::MAX
    );
    for invalid in ["", "-1", "+1", " 1", "1 ", "١", "18446744073709551616"] {
        assert!(
            matches!(parse_installation(invalid), Err(PluginError::BadArgs(_))),
            "{invalid:?} deve essere rifiutato"
        );
    }
}

/// Un testo come lo legge chi ha Fub in `language`.
fn said(text: &impl serde::Serialize, language: &str) -> String {
    use fub_host::settings::{core_catalog_assembled, CORE_DEFAULT_LOCALE};
    let text: fub_abi::Text = serde_json::from_value(serde_json::to_value(text).unwrap()).unwrap();
    let locale = fub_abi::Locale {
        language: language.into(),
        ..Default::default()
    };
    let catalogs = core_catalog_assembled();
    fub_abi::text::Strings::new(&catalogs, CORE_DEFAULT_LOCALE, &locale).render(&text)
}

/// Il rifiuto è una frase in ciascuna lingua: tradotta, e non una chiave.
fn speaks_both(text: &impl serde::Serialize, it: &str, en: &str) {
    for (language, piece) in [("it", it), ("en", en)] {
        let phrase = said(text, language);
        assert!(phrase.contains(piece), "{language}: «{phrase}»");
        assert!(!phrase.contains("host.wasm."), "{language}: «{phrase}»");
    }
}

/// Ogni frase di rifiuto che il codice dei componenti e dei temi nomina c'è in
/// tutt'e due le lingue: una chiave che manca arriverebbe grezza.
#[test]
fn no_refusal_key_is_missing_in_either_language() {
    fn sources(dir: &std::path::Path, out: &mut String) {
        for entry in std::fs::read_dir(dir).unwrap() {
            let path = entry.unwrap().path();
            if path.is_dir() {
                sources(&path, out);
            } else if path.extension().is_some_and(|kind| kind == "rs") {
                out.push_str(&std::fs::read_to_string(&path).unwrap());
            }
        }
    }
    let mut code = String::new();
    for dir in ["src", "../fub-host/src", "../fub-wasm-host/src"] {
        let root = std::path::Path::new(env!("CARGO_MANIFEST_DIR"));
        sources(&root.join(dir), &mut code);
    }
    let named: std::collections::BTreeSet<&str> = code
        .split('"')
        .filter(|text| text.starts_with("host.wasm.") || text.starts_with("host.theme."))
        .filter(|text| !text.ends_with('.') && !text.contains(['{', '<', ' ']))
        .collect();
    assert!(named.len() > 50, "the scan sees the keys: {}", named.len());
    let catalogs = fub_host::settings::core_catalog_assembled();
    for language in ["it", "en"] {
        let missing: Vec<_> = named
            .iter()
            .filter(|key| {
                !catalogs.iter().any(|catalog| {
                    catalog.locale == language && catalog.entries.contains_key(**key)
                })
            })
            .collect();
        assert!(missing.is_empty(), "{language}: {missing:?}");
    }
}

/// Un archivio dei componenti che non risponde, un'installazione che non c'è e
/// un catalogo da configurare si dicono nella lingua della persona.
#[test]
fn the_shell_refusals_speak_both_languages() {
    let absent = InstalledPlugins::new(InstalledAvailability::NotConfigured);
    speaks_both(
        absent.manager().err().unwrap().message(),
        "cartella di configurazione",
        "configuration folder",
    );
    speaks_both(
        parse_installation("x7").unwrap_err().message(),
        "«x7» non è il numero",
        "“x7” is not the number",
    );

    let temp = tempfile::tempdir().unwrap();
    let dir = Utf8Path::from_path(temp.path()).unwrap();
    let refused = |config| machine_catalog(config).err().unwrap();
    for config in [None, Some(dir)] {
        speaks_both(refused(config).message(), "non è configurato", "not set up");
    }
    let trust = dir.join("catalog-trust.json");
    for (bytes, it, en) in [
        ("{", "non si legge", "cannot be read"),
        (
            r#"{"keys":{},"min_generation":"0"}"#,
            "chiave",
            "key to trust",
        ),
        (
            r#"{"keys":{"a":"b"},"min_generation":"x7"}"#,
            "numero di edizione non valido («x7»)",
            "invalid edition number (“x7”)",
        ),
    ] {
        std::fs::write(&trust, bytes).unwrap();
        speaks_both(refused(Some(dir)).message(), it, en);
    }
    std::fs::write(&trust, vec![b' '; 64 * 1024 + 1]).unwrap();
    speaks_both(refused(Some(dir)).message(), "troppo grande", "too large");
    std::fs::write(&trust, r#"{"keys":{},"min_generation":"0"}"#).unwrap();
}

/// L'avvio limitato dice perché, e una ragione scritta da chi amministra la
/// macchina resta quella che è.
#[test]
fn the_limited_startup_reason_speaks_both_languages() {
    let temp = tempfile::tempdir().unwrap();
    let dir = Utf8Path::from_path(temp.path()).unwrap();
    for (bytes, it, en) in [
        (r#"{"enabled":true}"#, "stato scelto", "was chosen"),
        ("{", "non si legge", "cannot be read"),
        (r#"{"enabled":true,"reason":"prova"}"#, "prova", "prova"),
    ] {
        std::fs::write(dir.join("installed-limited.json"), bytes).unwrap();
        let mode = limited_startup(Some(dir));
        assert!(mode.enabled);
        speaks_both(&mode.reason.unwrap(), it, en);
    }
}

/// I rifiuti dell'archivio, quando passano dal catalogo, tengono la loro specie
/// e si leggono in tutt'e due le lingue.
#[test]
fn the_store_refusals_keep_their_kind_and_speak_both_languages() {
    let source = |path: &str| PluginError::from(catalog_artifact(path).unwrap_err());
    speaks_both(source("x.wasm").message(), "percorso intero", "full path");

    let temp = tempfile::tempdir().unwrap();
    let dir = Utf8Path::from_path(temp.path()).unwrap();
    let folder = source(dir.join(".").join("..").as_str());
    speaks_both(
        folder.message(),
        "non porta a un file",
        "not lead to a file",
    );
    std::fs::create_dir(dir.join("cartella")).unwrap();
    let folder = source(dir.join("cartella").as_str());
    speaks_both(folder.message(), "da un file vero", "from a real file");
    let missing = source(dir.join("assente.wasm").as_str());
    assert!(matches!(missing, PluginError::NotFound(_)), "{missing:?}");
    speaks_both(missing.message(), "non riesce a leggere", "cannot read");

    std::fs::create_dir(dir.join("wasm-plugins")).unwrap();
    let store = fub_wasm_host::installed::InstalledPluginStore::open(dir).unwrap();
    for (bytes, it, en) in [
        ("{", "non si legge", "cannot be read"),
        (
            r#"{"schema_version":9,"next_installation":"1","plugins":[]}"#,
            "formato 9",
            "format 9",
        ),
        (
            r#"{"schema_version":1,"next_installation":"1","plugins":[],"novita":1}"#,
            "non conosce (novita)",
            "does not know (novita)",
        ),
        (
            r#"{"schema_version":1,"next_installation":"0","plugins":[]}"#,
            "rovinato (campo «next_installation»)",
            "damaged (field “next_installation”)",
        ),
    ] {
        std::fs::write(dir.join("wasm-plugins/inventory.json"), bytes).unwrap();
        let error = PluginError::from(fub_wasm_host::catalog::CatalogError::from(
            store.snapshot().unwrap_err(),
        ));
        assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
        speaks_both(error.message(), it, en);
    }
}

/// Un tema rifiutato, dalla cartella o dal catalogo, tiene la sua specie e si
/// legge in tutt'e due le lingue.
#[test]
fn the_theme_refusals_speak_both_languages() {
    use fub_host::theme::{DiskCause, ThemeError};
    for (error, kind, it, en) in [
        (
            ThemeError::Engine {
                id: "a.b".into(),
                declared: "theme-9".into(),
            },
            "unserved",
            "non conosce («theme-9»)",
            "does not know (“theme-9”)",
        ),
        (
            ThemeError::Permissions { id: "a.b".into() },
            "permission_denied",
            "chiede dei permessi",
            "asks for permissions",
        ),
        (
            ThemeError::InvalidId("../x".into()),
            "bad_args",
            "«../x» non va bene",
            "“../x” is not right",
        ),
        (
            ThemeError::Traversal {
                id: "a.b".into(),
                path: "../y".into(),
            },
            "bad_args",
            "fuori dalla sua cartella («../y»)",
            "outside its folder (“../y”)",
        ),
        (
            ThemeError::AlreadyInstalled("a.b".into()),
            "already_exists",
            "«a.b» è già installato",
            "“a.b” is already installed",
        ),
        (
            ThemeError::Disk {
                cause: DiskCause::Full,
                detail: "pieno".into(),
            },
            "io",
            "file del tema: pieno",
            "theme files: pieno",
        ),
        (
            ThemeError::Changed("/t".into()),
            "conflict",
            "è cambiata dopo il controllo",
            "changed after it was checked",
        ),
        (
            ThemeError::CatalogState {
                file: "current".into(),
            },
            "bad_args",
            "«current», che scrive soltanto Fub",
            "“current”, which only Fub writes",
        ),
    ] {
        let error = PluginError::from(error);
        assert!(
            serde_json::to_string(&error).unwrap().contains(kind),
            "{error:?}"
        );
        speaks_both(error.message(), it, en);
        assert!(!said(error.message(), "en").contains("host.theme."));
    }
}
