//! Un tema rifiutato si legge tutto nella lingua dell'app.

use super::collegare::link;
use super::*;

fn speaking(config: &Utf8Path, language: &str) -> Host {
    let host = developer(config, true);
    host.publish_locale(fub_abi::Locale {
        language: language.into(),
        ..host.system_locale().get()
    });
    host
}

/// La frase del rifiuto com'è sul filo: già risolta, mai una chiave.
fn detail(wire: &impl serde::Serialize) -> String {
    let wire = serde_json::to_value(wire).unwrap();
    wire["refusal"]["detail"]
        .as_str()
        .unwrap_or_else(|| panic!("the detail is a plain sentence: {wire}"))
        .to_string()
}

/// Un difetto per ogni gruppo di controlli: il manifest, le impostazioni, i
/// caratteri, le icone, i file. La cartella controllata e quella installata
/// dicono la stessa frase intera, in italiano e in inglese.
#[test]
fn a_malformed_theme_is_refused_in_the_language_of_the_app() {
    let cases = [
        (
            r#", "extends": "altro""#,
            "«extends» può essere solo «fub.serie», non «altro».",
            "“extends” can only be “fub.serie”, not “altro”.",
        ),
        (
            r#", "settings": [{"name": "bordi", "label": " ", "kind": {"kind": "toggle", "default": true}}]"#,
            "L'impostazione «bordi» non ha un'etichetta: scrivila in «label».",
            "The setting “bordi” has no label: write it in “label”.",
        ),
        (
            r#", "fonts": [{"family": "Carta", "file": "fonts/no.woff2", "weight": 400, "style": "normal"}]"#,
            "Il manifest nomina «fonts/no.woff2», che nella cartella del tema non c'è.",
            "The manifest names “fonts/no.woff2”, which is not in the theme folder.",
        ),
        (
            r#", "icons": "Icone.json""#,
            "«Icone.json» non va bene come file delle icone: dev'essere «<nome>.json» accanto al manifest, con un nome da 1 a 64 caratteri fra lettere minuscole, cifre, «-» e «_», e diverso da «manifest».",
            "“Icone.json” is not right as the icon file: it must be “<name>.json” beside the manifest, with a name of 1 to 64 characters among lowercase letters, digits, “-” and “_”, and not “manifest”.",
        ),
    ];
    for (extra, it, en) in cases {
        for (language, sentence) in [("it", it), ("en", en)] {
            let (_config_dir, config) = folders();
            let (_dir, root) = folders();
            write_theme(&root, "acme.carta", "theme-2", extra);
            let host = speaking(&config, language);
            assert_eq!(detail(&host.check_theme_folder(&root).unwrap()), sentence);
        }
    }
}

/// Un manifest che non è JSON: la frase è tradotta, il messaggio del parser
/// resta in coda come particolare tecnico. Vale anche per un'installazione
/// dal catalogo, che esce come errore.
#[test]
fn a_manifest_that_is_not_json_keeps_only_the_parser_words() {
    for (language, start) in [
        ("it", "«manifest.json» non è JSON valido: key must"),
        ("en", "“manifest.json” is not valid JSON: key must"),
    ] {
        let (_config_dir, config) = folders();
        let (_dir, root) = folders();
        write_theme(&root, "acme.carta", "theme-2", "");
        std::fs::write(root.join("manifest.json"), "{ no").unwrap();
        let host = speaking(&config, language);
        let said = detail(&host.check_theme_folder(&root).unwrap());
        assert!(said.starts_with(start), "{language}: {said}");
        let linked = host.link_theme_folder(&root).unwrap();
        let linked = serde_json::to_value(linked).unwrap();
        let said = detail(&linked["link"]);
        assert!(said.starts_with(start), "{language}: {said}");

        let error = fub_host::theme::install_theme(&config, &root).unwrap_err();
        let error = host.localized_error(None, error.into());
        let said = serde_json::to_value(error.message()).unwrap();
        let said = said.as_str().unwrap();
        assert!(said.starts_with(start), "{language}: {said}");
    }
}

/// Il tema collegato che si rompe dopo: lo stato richiesto e l'evento
/// dell'osservatore parlano anche loro.
#[test]
fn a_linked_theme_that_breaks_speaks_the_language_of_the_app() {
    for (language, sentence) in [
        ("it", "In «manifest.json» manca «id»: aggiungilo."),
        ("en", "“manifest.json” has no “id”: add it."),
    ] {
        let (_config_dir, config) = folders();
        let (_dir, root) = folders();
        write_theme(&root, "acme.carta", "theme-2", "");
        let host = speaking(&config, language);
        link(&host, &root);
        std::fs::write(root.join("manifest.json"), "{}").unwrap();
        assert_eq!(detail(&host.theme_link().unwrap()), sentence);
        let event = fub_host::theme::theme_link(Some(&config), &root);
        assert_eq!(detail(&host.localized_theme_link(event)), sentence);
        host.close_theme_link();
    }
}
