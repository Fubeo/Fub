//! Una nota di Google Keep come la scrive Takeout: un JSON per nota, gli
//! allegati accanto e la stessa nota una seconda volta in HTML.

use std::collections::HashSet;

use fub_abi::text::Arg;
use serde_json::Value;

use crate::common::{link_target, tags_property, yaml_scalar};
use crate::json_import::Note;
use crate::notes;
use crate::notion::{escape, guard_lines};

/// Promemoria e assegnatari di Google Keep, che non si ricostruiscono.
const REMINDERS: &str = "transfer.json.keep_reminders";
/// Allegati che la nota nomina e che non sono arrivati con lei: `{names}`.
const ATTACHMENTS: &str = "transfer.json.keep_attachments";
/// Le `{count}` pagine HTML di Google Takeout che non portano niente: le copie
/// di note che entrano dal loro JSON e l'indice dell'archivio.
pub(crate) const HTML_TWINS: &str = "transfer.archive.keep_html_twins";

/// Le frasi del rapporto di questo importatore (chiave, italiano, inglese).
pub(crate) const PHRASES: &[notes::Phrase] = &[
    (
        REMINDERS,
        "Promemoria e assegnatari non entrano: Fub non sa ricostruirli",
        "reminders and assignees do not come in: Fub cannot rebuild them",
    ),
    (
        ATTACHMENTS,
        "La nota ha allegati che non sono in ciò che hai importato: {names}. Per averli importa lo zip intero di Google Takeout",
        "the note has attachments that are not in what you imported: {names}. To get them import the whole Google Takeout zip",
    ),
    (
        HTML_TWINS,
        "Google Takeout scrive ogni nota di Keep due volte e aggiunge un indice: le note entrano dal loro JSON, le pagine HTML lasciate fuori sono {count}",
        "Google Takeout writes every Keep note twice and adds an index: the notes come from their JSON, HTML pages left out: {count}",
    ),
];

/// Una nota di Keep. Quella con la sola immagine non ha né testo né elenco:
/// la dicono i suoi campi di servizio.
pub(crate) fn is_note(value: &Value) -> bool {
    let has = |key| value.get(key).is_some();
    has("textContent")
        || has("listContent")
        || (has("userEditedTimestampUsec") && has("isTrashed") && has("isPinned"))
}

/// L'indice che Takeout mette nell'archivio, con i collegamenti ai suoi file.
const TAKEOUT_INDEX: &str = "archive_browser.html";

/// Le voci HTML di un archivio che ripetono una nota di Keep: stessa cartella
/// e stesso nome del suo JSON. Con loro resta fuori l'indice di Takeout. `read` dà il testo di una voce.
pub(crate) fn html_twins(
    names: &[&str],
    mut read: impl FnMut(&str) -> Option<String>,
) -> HashSet<String> {
    let all: HashSet<&str> = names.iter().copied().collect();
    let mut twins = HashSet::new();
    for name in names {
        let Some(stem) = name.strip_suffix(".html") else {
            continue;
        };
        let json = format!("{stem}.json");
        if all.contains(json.as_str())
            && read(&json)
                .and_then(|text| serde_json::from_str(&text).ok())
                .is_some_and(|value| is_note(&value))
        {
            twins.insert(name.to_string());
        }
    }
    if !twins.is_empty() {
        let index = |name: &&&str| name.rsplit('/').next() == Some(TAKEOUT_INDEX);
        twins.extend(names.iter().filter(index).map(|name| name.to_string()));
    }
    twins
}

/// `beside` dice con che nome un allegato della nota è entrato accanto a lei.
pub(crate) fn note(n: &Value, source_name: &str, beside: &dyn Fn(&str) -> Option<String>) -> Note {
    let text = n.get("textContent").and_then(Value::as_str).unwrap_or("");
    let items: Vec<(&str, bool)> = list(n, "listContent")
        .iter()
        .map(|item| (field(item, "text"), flag(item, "isChecked")))
        .collect();
    let created = instant(n, "createdTimestampUsec");
    let title = Some(field(n, "title").trim())
        .filter(|title| !title.is_empty())
        .map(str::to_string)
        .or_else(|| first_words(text.lines().chain(items.iter().map(|(text, _)| *text))))
        .or_else(|| Some(created.as_ref()?.get(..10)?.to_string()))
        .unwrap_or_else(|| "Untitled".to_string());

    let mut warnings = Vec::new();
    let mut parts = Vec::new();
    if !text.trim().is_empty() {
        parts.push(plain(text));
    }
    if !items.is_empty() {
        let lines: Vec<_> = items
            .iter()
            .map(|(text, checked)| {
                let text = text.split_whitespace().collect::<Vec<_>>().join(" ");
                let mark = if *checked { "x" } else { " " };
                format!("- [{mark}] {}", escape_words(&text))
            })
            .collect();
        parts.push(lines.join("\n"));
    }
    let mut missing = Vec::new();
    for attachment in list(n, "attachments") {
        let path = field(attachment, "filePath");
        if path.is_empty() {
            continue;
        }
        match beside(path) {
            Some(file) => {
                let image = field(attachment, "mimetype").starts_with("image/");
                parts.push(format!(
                    "{}[{}]({})",
                    if image { "!" } else { "" },
                    escape(&file),
                    link_target(&file)
                ));
            }
            None => missing.push(path),
        }
    }
    if !missing.is_empty() {
        warnings.push(notes::message(
            ATTACHMENTS,
            vec![Arg::text("names", missing.join(", "))],
        ));
    }
    // Le anteprime dei link: quelle già scritte nel testo non si ripetono.
    let links: Vec<_> = list(n, "annotations")
        .iter()
        .map(|link| (field(link, "title").trim(), field(link, "url").trim()))
        .filter(|(_, url)| url.starts_with("http://") || url.starts_with("https://"))
        .filter(|(_, url)| {
            !url.contains(['<', '>', '\n'])
                && !text.contains(url)
                && !items.iter().any(|(item, _)| item.contains(url))
        })
        .map(|(title, url)| {
            let title = title.split_whitespace().collect::<Vec<_>>().join(" ");
            let label = if title.is_empty() { url } else { &title };
            format!("- [{}]({})", escape(label), link_target(url))
        })
        .collect();
    if !links.is_empty() {
        parts.push(links.join("\n"));
    }
    if n.get("reminders").is_some_and(|v| !v.is_null()) {
        warnings.push(notes::message(REMINDERS, Vec::new()));
    }

    let mut fm = format!(
        "---\ntitle: {}\nsource_file: {}\n",
        yaml_scalar(&title),
        yaml_scalar(source_name),
    );
    for (key, value) in [
        ("created", created),
        ("updated", instant(n, "userEditedTimestampUsec")),
    ] {
        if let Some(value) = value {
            fm.push_str(&format!("{key}: {}\n", yaml_scalar(&value)));
        }
    }
    for (key, property) in [
        ("isPinned", "pinned"),
        ("isArchived", "archived"),
        ("isTrashed", "trashed"),
    ] {
        if flag(n, key) {
            fm.push_str(&format!("{property}: true\n"));
        }
    }
    let labels = list(n, "labels").iter().map(|label| field(label, "name"));
    fm.push_str(&tags_property(labels, &mut warnings));
    fm.push_str(&format!(
        "source_payload_json: {}\n---\n\n",
        yaml_scalar(&n.to_string())
    ));
    Note {
        title,
        markdown: format!("{fm}{}", parts.join("\n\n")),
        warnings,
    }
}

fn field<'a>(value: &'a Value, key: &str) -> &'a str {
    value.get(key).and_then(Value::as_str).unwrap_or("")
}

fn flag(value: &Value, key: &str) -> bool {
    value.get(key).and_then(Value::as_bool).unwrap_or(false)
}

fn list<'a>(value: &'a Value, key: &str) -> &'a [Value] {
    value
        .get(key)
        .and_then(Value::as_array)
        .map_or(&[], Vec::as_slice)
}

/// Un istante in microsecondi; zero vuol dire che Keep non lo sa.
fn instant(n: &Value, key: &str) -> Option<String> {
    let value = n.get(key)?;
    let micros = value.as_i64().or_else(|| value.as_str()?.parse().ok())?;
    let seconds = micros.div_euclid(1_000_000);
    (micros > 0)
        .then(|| jiff::Timestamp::from_second(seconds).ok())?
        .map(|at| at.to_string())
}

/// Il nome di una nota senza titolo: le prime parole che ha.
fn first_words<'a>(mut lines: impl Iterator<Item = &'a str>) -> Option<String> {
    let line = lines.find(|line| !line.trim().is_empty())?;
    let mut out = String::new();
    for word in line.split_whitespace() {
        if !out.is_empty() && out.chars().count() + word.chars().count() >= 60 {
            break;
        }
        if !out.is_empty() {
            out.push(' ');
        }
        out.push_str(word);
    }
    Some(out.chars().take(60).collect())
}

/// Il testo di Keep non ha formato: i segni restano segni, un a capo un a capo.
fn plain(text: &str) -> String {
    let lines: Vec<_> = text.trim().lines().map(str::trim_end).collect();
    let mut out = String::new();
    for (index, line) in lines.iter().enumerate() {
        out.push_str(&guard_lines(&escape_words(line)));
        match lines.get(index + 1) {
            Some(next) if !line.is_empty() && !next.is_empty() => out.push_str("  \n"),
            Some(_) => out.push('\n'),
            None => {}
        }
    }
    out
}

/// Protegge i segni parola per parola: un indirizzo resta com'è, o il link
/// porterebbe altrove.
fn escape_words(line: &str) -> String {
    line.split(' ')
        .map(|word| {
            if word.starts_with("http://") || word.starts_with("https://") {
                word.to_string()
            } else {
                escape(word)
            }
        })
        .collect::<Vec<_>>()
        .join(" ")
}

#[cfg(test)]
mod tests {
    use super::note;
    use serde_json::json;

    #[test]
    fn a_plain_note_keeps_its_signs_lines_dates_and_labels() {
        let n = note(
            &json!({
                "title": "",
                "textContent": "# 3 * 4 * 5\nvedi https://e.it/a_b_c\n\n- fine",
                "labels": [{"name": "Lista spesa"}],
                "annotations": [
                    {"title": "già", "url": "https://e.it/a_b_c", "source": "WEBLINK"},
                    {"title": "Altra [1]", "url": "https://e.it/z", "source": "WEBLINK"},
                    {"title": "no", "url": "javascript:x", "source": "WEBLINK"}],
                "isPinned": true, "isTrashed": false,
                "createdTimestampUsec": 1_705_314_600_000_000_i64,
                "userEditedTimestampUsec": 0,
            }),
            "a.json",
            &|_| None,
        );
        assert_eq!(n.title, "# 3 * 4 * 5");
        let (front, body) = n.markdown.split_once("\n---\n\n").unwrap();
        assert!(
            front.contains(
                "created: \"2024-01-15T10:30:00Z\"\npinned: true\ntags:\n  - Lista-spesa\n"
            ),
            "{front}"
        );
        assert!(!front.contains("updated"), "{front}");
        assert_eq!(
            body,
            "\\# 3 \\* 4 \\* 5  \nvedi https://e.it/a_b_c\n\n\\- fine\n\n- [Altra \\[1\\]](https://e.it/z)"
        );
        assert_eq!(n.warnings.len(), 1);
    }

    #[test]
    fn a_note_with_only_a_picture_shows_it_or_says_it_is_missing() {
        let value = json!({
            "attachments": [{"filePath": "18a.jpeg", "mimetype": "image/jpeg"}],
            "title": "", "isPinned": false, "isTrashed": false,
            "createdTimestampUsec": 1_705_314_600_000_000_i64,
            "userEditedTimestampUsec": 1_705_314_600_000_000_i64,
        });
        assert!(super::is_note(&value));
        let with = note(&value, "a.json", &|_| Some("18a.jpg".to_string()));
        assert_eq!(with.title, "2024-01-15");
        assert!(
            with.markdown.ends_with("---\n\n![18a.jpg](18a.jpg)"),
            "{}",
            with.markdown
        );
        assert!(with.warnings.is_empty());
        let without = note(&value, "a.json", &|_| None);
        assert_eq!(without.warnings[0].key, super::ATTACHMENTS);
    }
}
