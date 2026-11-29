// Il banco vive con le sue feature: senza `properties` i comandi che prova non
// sono compilati.
#![cfg(feature = "properties")]
//! **Un tipo di proprietà ha un nome solo** (UX-615), anche nei posti che
//! disegna il core: il dialogo «Dichiara tipo proprietà» (le scelte di
//! `property.type.set`, in italiano e in inglese), l'esito del comando e
//! l'avviso di un tipo in conflitto. Tutti dicono il nome della tavola
//! `fub_features::property_kinds`, e mai l'id che sta nel file (`select`,
//! `date_time`). Gli stessi nomi la shell li riceve generati
//! (`tests/ts_property_kinds.rs`) e li confronta nei suoi posti
//! (`apps/client/src/i18n/property-kinds.test.ts`).

use camino::Utf8PathBuf;
use fub_abi::command::{InvokeMode, ParamKind};
use fub_abi::event::Actor;
use fub_abi::locale::Locale;
use fub_abi::text::{Strings, Text};
use fub_abi::traits::{CommandProvider, PluginManifest};
use fub_features::property_kinds::{kind_id, kind_name, KindLanguage, PROPERTY_KINDS};
use fub_features::{PropertiesCommands, PROPERTIES_ID, PROPERTY_TYPE_SET};
use fub_format_markdown::MarkdownProvider;
use fub_kernel::{FormatRegistry, Workspace};

/// Le scelte del campo «Tipo» del dialogo: (valore, titolo come Text).
fn type_choices() -> Vec<(String, Text)> {
    let spec = PropertiesCommands
        .commands()
        .into_iter()
        .find(|spec| spec.id == PROPERTY_TYPE_SET)
        .expect("`property.type.set` c'è");
    let param = spec
        .params
        .into_iter()
        .find(|param| param.name == "type")
        .expect("`property.type.set` ha `type`");
    let ParamKind::Choice(choices) = param.kind else {
        panic!("«Tipo» è una scelta fra i tipi, non un campo da scrivere")
    };
    choices.into_iter().map(|c| (c.value, c.title)).collect()
}

fn render(language: &str, text: &Text) -> String {
    let catalogs = fub_features::properties::catalog();
    let locale = Locale {
        language: language.to_string(),
        ..Locale::default()
    };
    Strings::new(&catalogs, "it", &locale).render(text)
}

#[test]
fn the_dialog_offers_every_kind_by_its_name() {
    let choices = type_choices();
    let values: Vec<String> = choices.iter().map(|(value, _)| value.clone()).collect();
    let ids: Vec<String> = PROPERTY_KINDS.iter().map(|kind| kind_id(*kind)).collect();
    assert_eq!(
        values, ids,
        "i valori sono gli id del registro, nell'ordine dei menu"
    );
    for (language, code) in KindLanguage::ALL {
        for ((_, title), kind) in choices.iter().zip(PROPERTY_KINDS) {
            assert_eq!(
                render(code, title),
                kind_name(kind, language),
                "{code}: il nome di {kind:?} nel dialogo"
            );
        }
    }
}

#[test]
fn the_dialog_says_what_the_kind_does_not_the_ids() {
    let desc = Text::key("property.type.set.type.desc");
    for (_, code) in KindLanguage::ALL {
        let said = render(code, &desc);
        assert!(!said.contains("date_time"), "{code}: {said}");
        assert!(!said.contains("relation"), "{code}: {said}");
    }
}

/// Un vault vero col comando registrato: l'esito del comando dice il nome.
fn workspace(root: &Utf8PathBuf) -> Workspace {
    let mut registry = FormatRegistry::new();
    registry
        .register(MarkdownProvider::boxed())
        .expect("nessun conflitto di estensioni");
    let mut ws = Workspace::new(root, registry).expect("l'apertura del vault riesce");
    ws.register_plugin(
        PluginManifest::core("fub.core-test", "Core test")
            .configuring(fub_kernel::properties::properties_settings())
            .speaking("it", fub_kernel::properties::catalog()),
        fub_kernel::Trust::Core,
    )
    .expect("impostazioni core dichiarate");
    ws.register_plugin(
        PluginManifest::core(PROPERTIES_ID, PROPERTIES_ID)
            .speaking("it", fub_features::properties::catalog()),
        fub_kernel::Trust::Core,
    )
    .expect("proprietà dichiarate");
    ws.register_command_provider(PROPERTIES_ID, Box::new(PropertiesCommands))
        .expect("comandi delle proprietà");
    ws
}

#[test]
fn the_kernel_shows_the_names_and_writes_the_ids() {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let mut ws = workspace(&root);

    let spec = ws
        .commands()
        .into_iter()
        .find(|spec| spec.id == PROPERTY_TYPE_SET)
        .expect("il comando è registrato");
    let ParamKind::Choice(choices) = &spec.params.iter().find(|p| p.name == "type").unwrap().kind
    else {
        panic!("«Tipo» è una scelta")
    };
    let shown: Vec<String> = choices.iter().map(|c| c.title.to_string()).collect();
    let names: Vec<&str> = PROPERTY_KINDS
        .iter()
        .map(|kind| kind_name(*kind, KindLanguage::It))
        .collect();
    assert_eq!(shown, names);

    for kind in PROPERTY_KINDS {
        let outcome = ws
            .invoke_command(
                PROPERTY_TYPE_SET,
                serde_json::json!({"key": "voto", "type": kind_id(kind)}),
                InvokeMode::Apply,
                Actor::User,
            )
            .expect("dichiarato");
        let said = outcome.notify.expect("l'esito dice qualcosa").to_string();
        assert_eq!(
            said,
            format!(
                "Tipo dichiarato per «voto»: {}",
                kind_name(kind, KindLanguage::It)
            )
        );
        let fub_abi::settings::SettingValue::Text(raw) = ws.setting("properties.types").unwrap()
        else {
            panic!("il registro è testo")
        };
        assert_eq!(
            raw,
            format!(r#"{{"version":1,"types":{{"voto":"{}"}}}}"#, kind_id(kind)),
            "nel registro va l'id, come prima"
        );
    }
}
