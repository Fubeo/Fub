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
//! ([`SAME_IN_BOTH`], più quelle dei disegni quando ci sono), e l'elenco si
//! pretende esatto: una parola che nessun comando usa più va tolta, invece di
//! restare a perdonare un caso che non c'è.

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
    "RTF",
    "Template",
    "XML",
];

/// Le parole uguali nelle due lingue che arrivano solo con i disegni
/// (`draw`): l'esportazione in PDF e il modello «Storyboard» del disegno
/// nuovo. Senza quella feature nessun comando le usa, e l'elenco esatto le
/// chiederebbe di togliere.
#[cfg(feature = "draw")]
const SAME_IN_BOTH_WITH_DRAWINGS: &[&str] = &["PDF", "PDF/A", "Storyboard"];
#[cfg(not(feature = "draw"))]
const SAME_IN_BOTH_WITH_DRAWINGS: &[&str] = &[];

/// Le parole uguali nelle due lingue per scelta, con la build che si prova.
fn same_in_both() -> impl Iterator<Item = &'static &'static str> {
    SAME_IN_BOTH.iter().chain(SAME_IN_BOTH_WITH_DRAWINGS)
}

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
            if same_in_both().any(|word| *word == x) {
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
    let stale: Vec<&&str> = same_in_both()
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

/// Ciò che la riga sotto un campo del dialogo di un comando non dice a chi lo
/// riempie: i modi della riga di comando, che si leggono come codice
/// (UX-721). Il tono giusto è quello di «Nuova Base»: «Nome della Base,
/// accanto alla nota».
fn command_line_talk(text: &str) -> Option<&'static str> {
    let lower = text.to_lowercase();
    if text.contains('`') {
        return Some("un backtick");
    }
    if lower.contains("assente =") || lower.contains("absent =") {
        return Some("«Assente =»");
    }
    if lower
        .split(|c: char| !c.is_alphanumeric())
        .any(|word| word == "path" || word == "paths")
    {
        return Some("«path»");
    }
    None
}

/// Le descrizioni dei parametri che parlano da riga di comando, col posto.
/// I campi che un altro lavoro sta rifacendo, e che riscrive lui: il campo del
/// modello di «Nota da un modello…» cambia insieme al suo dialogo. Una voce
/// sola, da togliere quando quel lavoro arriva.
const REWRITTEN_ELSEWHERE: &[(&str, &str)] = &[("note.from_template", "template")];

fn command_line_descriptions(specs: &[CommandSpec], language: &str) -> Vec<String> {
    let mut found = Vec::new();
    for spec in specs {
        for param in &spec.params {
            if REWRITTEN_ELSEWHERE.contains(&(spec.id.as_str(), param.name.as_str())) {
                continue;
            }
            let text = literal(&param.description);
            if let Some(what) = command_line_talk(text) {
                found.push(format!(
                    "«{}» / {} ({language}) ha {what}: «{text}»",
                    spec.id, param.name
                ));
            }
        }
    }
    found
}

/// **Il dialogo di un comando parla come una persona.** La descrizione di un
/// parametro è la riga sotto il suo campo, nel dialogo che la palette apre
/// («Nuova lavagna», «Nuovo documento»): lì «Assente = la radice del vault»,
/// un nome fra backtick o «il path» si leggono come istruzioni per un
/// programma. Vale in tutte e due le lingue.
#[test]
fn parameter_descriptions_do_not_talk_like_a_command_line() {
    let mut found = command_line_descriptions(&commands_in("it"), "it");
    found.extend(command_line_descriptions(&commands_in("en"), "en"));
    assert!(
        found.is_empty(),
        "queste descrizioni di parametro parlano da riga di comando; scrivile \
         come «Nome della Base, accanto alla nota», senza backtick, «path» o \
         «Assente =»:\n  {}",
        found.join("\n  ")
    );
}

/// L'autoprova della regola: i tre modi della riga di comando si vedono, una
/// frase piana no (e «percorso» o «sentiero» non sono «path»).
#[test]
fn the_command_line_talk_is_seen() {
    assert_eq!(command_line_talk("Riceve `.canvas`."), Some("un backtick"));
    assert_eq!(
        command_line_talk("Assente = la radice del vault."),
        Some("«Assente =»")
    );
    assert_eq!(
        command_line_talk("Absent = the vault root."),
        Some("«Assente =»")
    );
    assert_eq!(
        command_line_talk("Il nome o il path della lavagna."),
        Some("«path»")
    );
    assert_eq!(
        command_line_talk("The file paths to import."),
        Some("«path»")
    );
    assert_eq!(
        command_line_talk("Nome della Base, accanto alla nota"),
        None
    );
    assert_eq!(
        command_line_talk("Un sentiero nel bosco, il percorso intero"),
        None
    );
}
