//! Gli esempi per chi scrive un tema (`apps/client/theme/author/examples/`) e
//! i nomi sbagliati che la cartella non si porta dietro in silenzio.

use super::*;

/// La cartella dell'esempio copiata in una temporanea, come fa chi parte da lì.
fn copied(name: &str) -> (tempfile::TempDir, Utf8PathBuf) {
    let example = Utf8Path::new(env!("CARGO_MANIFEST_DIR"))
        .join("../../apps/client/theme/author/examples")
        .join(name);
    let (dir, root) = folders();
    for entry in std::fs::read_dir(example).expect("the author examples are in the repo") {
        let entry = entry.unwrap();
        let name = entry.file_name().into_string().unwrap();
        std::fs::copy(entry.path(), root.join(name)).unwrap();
    }
    (dir, root)
}

fn refused_detail(host: &Host, root: &Utf8Path) -> String {
    match refused(host, root) {
        ThemeFolderRefusal::Malformed { detail } => detail.to_string(),
        other => panic!("expected Malformed, got {other:?}"),
    }
}

/// Aggiunge dei campi in testa al manifest dell'esempio.
fn add_fields(root: &Utf8Path, fields: &str) {
    let path = root.join("manifest.json");
    let manifest = std::fs::read_to_string(&path).unwrap();
    std::fs::write(&path, manifest.replacen('{', &format!("{{ {fields},"), 1)).unwrap();
}

/// Le due cartelle d'esempio si controllano, si installano e si leggono: la
/// pelle sola lascia i fogli alla serie, i soli colori portano i due fogli.
#[test]
fn the_author_examples_install_from_their_folder() {
    let (_config_dir, config) = folders();
    let host = developer(&config, true);
    for (name, id, sheets) in [
        ("skin", "org.fub.example-skin", false),
        ("colors", "org.fub.example-colors", true),
    ] {
        let (_dir, root) = copied(name);
        let outcome = install_folder(&host, &root, false);
        assert!(
            matches!(&outcome, ThemeFolderInstall::Installed { id: installed, .. } if installed == id),
            "{name}: {outcome:?}"
        );
        for light in [
            fub_abi::theme::ThemeLight::Light,
            fub_abi::theme::ThemeLight::Dark,
        ] {
            let payload = fub_host::theme::read_theme(&config, id, light).expect("reads");
            assert_eq!(payload.manifest.extends.as_deref(), Some("fub.serie"));
            assert_eq!(payload.sheet.is_some(), sheets, "{name}");
            assert_eq!(payload.skin.is_some(), !sheets, "{name}");
        }
    }
}

/// Un CSS nella radice che nessuno legge (un altro nome, le maiuscole, una
/// luce che non c'è) si dice per nome, invece di installare un tema che non
/// cambia niente. In una sottocartella, o nascosto, resta di chi scrive.
#[test]
fn a_stylesheet_nobody_reads_is_refused_by_name() {
    let (_config_dir, config) = folders();
    let host = developer(&config, true);
    for stray in ["theme.css", "Skin.css", "sheet-light-high.css"] {
        let (_dir, root) = copied("colors");
        std::fs::write(root.join(stray), ".pill { color: inherit; }\n").unwrap();
        let detail = refused_detail(&host, &root);
        assert!(
            detail.contains(&format!("«{stray}»")) && detail.contains("«skin.css»"),
            "names the file and the ones that count: {detail}"
        );
    }

    let (_dir, root) = copied("colors");
    std::fs::create_dir(root.join("bozze")).unwrap();
    std::fs::write(root.join("bozze/theme.css"), "").unwrap();
    std::fs::write(root.join(".skin.css"), "").unwrap();
    checked(&host, &root);
}

/// Un campo facoltativo scritto male si dice col nome giusto: senza, il tema
/// perderebbe l'eredità, i caratteri o le icone senza una parola. Un campo che
/// non somiglia a nessuno resta di chi scrive il tema.
#[test]
fn a_misspelled_manifest_field_names_the_right_one() {
    let (_config_dir, config) = folders();
    let host = developer(&config, true);
    for (wrong, right) in [
        ("extend", "extends"),
        ("Extends", "extends"),
        ("font", "fonts"),
        ("icon", "icons"),
        ("setings", "settings"),
    ] {
        let (_dir, root) = copied("colors");
        add_fields(&root, &format!(r#""{wrong}": "x""#));
        let detail = refused_detail(&host, &root);
        assert!(
            detail.contains(&format!("«{wrong}»")) && detail.contains(&format!("«{right}»")),
            "{wrong}: {detail}"
        );
    }

    let (_dir, root) = copied("colors");
    add_fields(&root, r#""author": "Ada", "description": "Blu""#);
    checked(&host, &root);
}

/// La cartella collegata passa dalle stesse porte: lo stesso rifiuto.
#[test]
fn a_linked_folder_says_the_same_about_wrong_names() {
    let (_config_dir, config) = folders();
    let (_dir, root) = copied("skin");
    std::fs::rename(root.join("skin.css"), root.join("theme.css")).unwrap();
    let link = fub_host::theme::theme_link(Some(&config), &root);
    assert!(
        matches!(
            &link.state,
            ThemeLinkState::Refused { refusal: ThemeFolderRefusal::Malformed { detail } }
                if format!("{detail:?}").contains("theme.css")
        ),
        "{link:?}"
    );
}
