//! Il presidio delle **parole della palette**: ogni comando che l'host vero
//! elenca cambia lingua quando cambia la lingua di chi guarda.
//!
//! `fub-features/tests/catalogs.rs` giudica i cataloghi dei componenti che
//! stanno nell'inventario delle feature, e solo quelli: i comandi che l'host
//! monta per conto suo (gli importer, la manutenzione, i bundle del client
//! HTTP, i comandi dell'host stesso) non passavano da nessun presidio. Così i
//! comandi dell'importazione sono arrivati nella palette italiana con nomi e
//! descrizioni in inglese, cablati come `Text::Literal`, senza un rosso.
//!
//! Qui la domanda si fa da fuori, sull'elenco che la palette riceve
//! (`Host::commands`), montato due volte: in italiano e in inglese. Un testo
//! uguale nelle due lingue è prosa cablata, o una chiave che nessun catalogo
//! traduce (e allora si legge la chiave nuda in tutte e due). Lo sguardo è
//! quello di chi usa Fub: non importa quale bundle abbia dichiarato il
//! comando, né se un domani ne arriva uno nuovo.
//!
//! Le sole eccezioni sono le parole che in italiano si dicono come in inglese
//! ([`SAME_IN_BOTH`]), e l'elenco si pretende esatto: una parola che nessun
//! comando usa più va tolta, invece di restare a perdonare un caso che non c'è.

use std::collections::BTreeSet;

use camino::Utf8PathBuf;
use fub_abi::command::{CommandSpec, ParamKind};
use fub_abi::text::Text;
use fub_abi::Locale;
use fub_host::Host;

/// Le parole che l'italiano usa uguali all'inglese, e quindi uguali nelle due
/// lingue per scelta e non per dimenticanza.
/// Sono anche i nomi propri di formati e servizi.
const SAME_IN_BOTH: &[&str] = &[
    "Airtable",
    "Alias",
    "HTML",
    "Id",
    "LaTeX",
    "Link",
    "Namespace",
    "Notion",
    "OpenDocument",
    "PDF",
    "PDF/A",
    "RTF",
    "Storyboard",
    "Template",
    "XML",
];

/// Il **buco noto**, scritto qui perché resti visibile: i nomi dei formati di
/// «Esporta» vengono da `ExportTarget::name`, che nel contratto è una
/// `String` e non un `Text`, quindi nessun catalogo li può tradurre e ogni
/// provider li scrive in una lingua sua. Toglierlo vuol dire cambiare il
/// contratto di `fub-abi`, che non è lavoro di questo presidio. Quando il nome
/// diventa traducibile, questa esenzione resta senza casi e il test chiede di
/// toglierla.
const EXPORT_FORMAT_NAMES: &str = "«vault.export» / `format` / scelta ";

/// I comandi che la palette riceve con la lingua `language`.
fn commands_in(language: &str) -> Vec<CommandSpec> {
    let dir = tempfile::tempdir().expect("tempdir");
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).expect("utf8");
    let host = Host::without_watcher();
    host.publish_locale(Locale {
        language: language.to_string(),
        ..Locale::default()
    });
    host.open(&root).expect("il vault si apre");
    host.commands(None).expect("l'elenco dei comandi")
}

/// Ogni testo che si legge di un comando, col posto da cui viene.
fn texts(spec: &CommandSpec) -> Vec<(String, &Text)> {
    let mut out = vec![
        (format!("titolo di «{}»", spec.id), &spec.title),
        (format!("descrizione di «{}»", spec.id), &spec.description),
    ];
    for param in &spec.params {
        let at = format!("«{}» / `{}`", spec.id, param.name);
        out.push((at.clone(), &param.title));
        out.push((at.clone(), &param.description));
        if let ParamKind::Choice(choices) = &param.kind {
            for choice in choices {
                out.push((format!("{at} / scelta `{}`", choice.value), &choice.title));
            }
        }
    }
    out
}

fn literal(text: &Text) -> &str {
    text.as_literal()
        .expect("dopo la risoluzione ogni testo è un letterale")
}

/// I testi uguali nelle due lingue, fuori dalle eccezioni; e le eccezioni
/// usate davvero (le parole di [`SAME_IN_BOTH`], e il prefisso del buco noto).
fn untranslated(it: &[CommandSpec], en: &[CommandSpec]) -> (Vec<String>, BTreeSet<String>) {
    let (mut found, mut used) = (Vec::new(), BTreeSet::new());
    for (a, b) in it.iter().zip(en) {
        assert_eq!(a.id, b.id, "le due lingue elencano gli stessi comandi");
        for ((at, x), (_, y)) in texts(a).into_iter().zip(texts(b)) {
            let (x, y) = (literal(x), literal(y));
            if x.is_empty() || x != y {
                continue;
            }
            if SAME_IN_BOTH.contains(&x) {
                used.insert(x.to_string());
            } else if at.starts_with(EXPORT_FORMAT_NAMES) {
                used.insert(EXPORT_FORMAT_NAMES.to_string());
            } else {
                found.push(format!("{at}: «{x}»"));
            }
        }
    }
    (found, used)
}

#[test]
fn every_command_changes_language_with_who_reads() {
    let (it, en) = (commands_in("it"), commands_in("en"));
    assert_eq!(
        it.len(),
        en.len(),
        "le due lingue elencano gli stessi comandi"
    );
    assert!(!it.is_empty(), "l'host vero monta dei comandi");
    let (found, used) = untranslated(&it, &en);
    assert!(
        found.is_empty(),
        "questi testi della palette sono uguali in italiano e in inglese: sono \
         prosa cablata o una chiave senza voce. Il testo va al catalogo di chi \
         dichiara il comando, con una chiave (`Text::key`):\n  {}",
        found.join("\n  ")
    );
    let stale: Vec<&&str> = SAME_IN_BOTH
        .iter()
        .chain([&EXPORT_FORMAT_NAMES])
        .filter(|word| !used.contains(**word))
        .collect();
    assert!(
        stale.is_empty(),
        "queste eccezioni non le usa più nessun comando: vanno tolte \
         {stale:?}"
    );
}

/// L'autoprova del confronto: un comando cablato è rosso, uno tradotto no, e
/// una parola delle eccezioni passa.
#[test]
fn the_comparison_sees_a_hardcoded_command() {
    let spec = |title: &str, param: &str| {
        CommandSpec::new("prova.comando", Text::from(title)).with_param(
            fub_abi::command::ParamSpec::new("p", Text::from(param), ParamKind::Text),
        )
    };
    let (found, _) = untranslated(
        &[spec("Prepare import", "Template")],
        &[spec("Prepare import", "Template")],
    );
    assert_eq!(found, vec!["titolo di «prova.comando»: «Prepare import»"]);
    let (found, used) = untranslated(
        &[spec("Prepara un'importazione", "Template")],
        &[spec("Prepare import", "Template")],
    );
    assert!(found.is_empty(), "{found:?}");
    assert!(used.contains("Template"));
}
