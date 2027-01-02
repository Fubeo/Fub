//! Le impostazioni di un vault di Obsidian, lette da `.obsidian/` e scritte
//! come impostazioni di Fub.
//!
//! Chi migra apre in Fub il vault che aveva in Obsidian, e `.obsidian/` è già
//! lì: la cartella resta ignorata (non è parte del vault), ma alcuni suoi
//! file dicono scelte che Fub sa esprimere — dove vanno allegati, note nuove e
//! modelli, che forma hanno i link, come si comporta l'editor, la giornaliera,
//! la luce, le scorciatoie.
//! Questo comando le traduce una per una e scrive soltanto quelle.
//!
//! Niente si perde in silenzio: ogni chiave dei file di Obsidian che non
//! diventa un'impostazione di Fub torna nell'esito per nome, con la ragione
//! (Fub non ha quella scelta, o non quel valore, o la feature che la possiede è
//! spenta). I file di Obsidian si leggono soltanto, e restano com'erano.
//!
//! Le scorciatoie (`hotkeys.json`) diventano chiavi `keys.*` dei comandi che
//! hanno un gemello in Fub; quelle di un comando senza gemello, o con un tasto
//! che Fub non sa premere (Ctrl distinto da Cmd, lo spazio), tornano per nome.
//!
//! I frammenti CSS (`snippets/*.css`, accesi da `enabledCssSnippets`), i
//! segnalibri (`bookmarks.json`) e gli spazi di lavoro (`workspaces.json`)
//! passano dalla shell: i frammenti li vaglia lei, che conosce il vocabolario
//! dei suoi agganci, e segnalibri e spazi li tiene lei, nello stato di vista
//! del vault. Il comando li legge e li consegna
//! nell'esito; l'host non conosce né quel vocabolario né la forma dei
//! segnalibri e dei riquadri di Fub.
//!
//! Il comando gira solo a richiesta dell'utente: è dell'host, il kernel lo
//! riserva e un plugin non lo può chiamare. Scrive con la stessa porta del
//! pannello delle impostazioni, ognuna al suo livello (vault o macchina).

use std::collections::BTreeMap;
use std::io::Read;

use camino::Utf8Path;
use fub_abi::command::{
    CommandEffect, CommandOutcome, CommandPlan, CommandReach, CommandScope, CommandSpec, InvokeMode,
};
use fub_abi::settings::SettingValue;
use fub_abi::text::{Arg, Text};
use fub_abi::traits::{IndexQuery, IndexResult};
use fub_abi::PluginError;
use serde_json::{Map, Value};

use crate::settings as keys;
use crate::Host;

/// L'id del comando.
pub const OBSIDIAN_IMPORT: &str = "settings.import_obsidian";

/// La cartella delle impostazioni di Obsidian, nella radice del vault.
const DIR: &str = ".obsidian";
/// I file letti: impostazioni generali, aspetto, giornaliera, modelli.
const APP: &str = "app.json";
const APPEARANCE: &str = "appearance.json";
const DAILY: &str = "daily-notes.json";
const TEMPLATES: &str = "templates.json";
const BOOKMARKS: &str = "bookmarks.json";
const HOTKEYS: &str = "hotkeys.json";
const WORKSPACES: &str = "workspaces.json";
/// La cartella dei frammenti CSS, quanti Fub ne tiene e quanto può pesarne uno.
const SNIPPETS: &str = "snippets";
const MAX_SNIPPETS: usize = 32;
const SNIPPET_BYTES: u64 = 256 * 1024;
/// Oltre questa misura un file non è delle impostazioni di Obsidian.
const MAX_BYTES: u64 = 1024 * 1024;

/// Le impostazioni della giornaliera sono di `fub.template`, una feature che
/// si può spegnere: allora la chiave non c'è, e l'esito lo dice.
const DAILY_FOLDER: &str = "daily.folder";
const DAILY_FORMAT: &str = "daily.format";
const DAILY_TEMPLATE: &str = "daily.template";
/// Anche la cartella dei modelli è di `fub.template`.
const TEMPLATES_FOLDER: &str = "template.folder";

pub(crate) fn spec() -> CommandSpec {
    CommandSpec::new(OBSIDIAN_IMPORT, Text::key("host.obsidian_import.title"))
        .describing(Text::key("host.obsidian_import.desc"))
        .with_scope(CommandScope::writing(CommandReach::Settings).irreversible())
}

/// Un'impostazione di Fub che una chiave di Obsidian dice.
#[derive(Debug, Clone, PartialEq)]
pub struct Write {
    /// La chiave di Obsidian, come la scrive il suo file (`app.json:useMarkdownLinks`).
    pub from: String,
    pub key: &'static str,
    pub value: SettingValue,
}

/// Perché una chiave di Obsidian non è diventata un'impostazione.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Why {
    /// Fub non ha questa scelta.
    NoEquivalent,
    /// La scelta c'è, ma non con questo valore.
    Value,
    /// L'impostazione è di una feature spenta.
    Unavailable,
    /// Fub l'ha rifiutata scrivendola.
    Refused,
    /// Il file non si legge, o non è come lo scrive Obsidian.
    Unreadable,
}

impl Why {
    fn tag(self) -> &'static str {
        match self {
            Why::NoEquivalent => "no_equivalent",
            Why::Value => "value",
            Why::Unavailable => "unavailable",
            Why::Refused => "refused",
            Why::Unreadable => "unreadable",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Lost {
    pub from: String,
    pub why: Why,
}

/// Ciò che i file di Obsidian dicono, tradotto.
#[derive(Debug, Default, Clone, PartialEq)]
pub struct Translation {
    pub writes: Vec<Write>,
    pub lost: Vec<Lost>,
}

impl Translation {
    fn write(&mut self, file: &str, from: &str, key: &'static str, value: SettingValue) {
        self.writes.push(Write {
            from: format!("{file}:{from}"),
            key,
            value,
        });
    }

    fn lose(&mut self, file: &str, from: &str, why: Why) {
        self.lost.push(Lost {
            from: format!("{file}:{from}"),
            why,
        });
    }
}

/// Le scelte che hanno lo stesso nome di qua e di là: un interruttore di
/// Obsidian e il suo gemello.
const TOGGLES: [(&str, &str); 10] = [
    ("strictLineBreaks", keys::EDITOR_STRICT_LINE_BREAKS),
    ("showLineNumber", keys::EDITOR_LINE_NUMBERS),
    ("spellcheck", keys::EDITOR_SPELLCHECK),
    ("vimMode", keys::EDITOR_VIM),
    ("autoPairBrackets", keys::EDITOR_CLOSE_BRACKETS),
    ("smartIndentList", keys::EDITOR_SMART_LISTS),
    ("showIndentGuide", keys::EDITOR_INDENT_GUIDES),
    ("autoConvertHtml", keys::EDITOR_PASTE_HTML),
    ("rightToLeft", keys::EDITOR_RTL),
    ("promptDelete", keys::FILES_CONFIRM_TRASH),
];

/// Traduce i tre file, già letti. Una chiave che non si sa tradurre finisce
/// fra le perse, mai ignorata: Obsidian scrive solo ciò che l'utente ha
/// cambiato, quindi ogni chiave del file è una scelta.
pub fn translate(
    app: Option<&Map<String, Value>>,
    appearance: Option<&Map<String, Value>>,
    daily: Option<&Map<String, Value>>,
) -> Translation {
    let mut out = Translation::default();
    if let Some(app) = app {
        translate_app(app, &mut out);
    }
    if let Some(appearance) = appearance {
        for (name, value) in appearance {
            match (name.as_str(), value) {
                ("theme", Value::String(theme)) => match theme.as_str() {
                    "obsidian" => out.write(APPEARANCE, name, keys::APPEARANCE_THEME, text("dark")),
                    "moonstone" => {
                        out.write(APPEARANCE, name, keys::APPEARANCE_THEME, text("light"))
                    }
                    "system" => out.write(
                        APPEARANCE,
                        name,
                        keys::APPEARANCE_THEME,
                        text(fub_kernel::locale::AS_SYSTEM),
                    ),
                    _ => out.lose(APPEARANCE, name, Why::Value),
                },
                // La misura del testo: in Obsidian da 10 a 30 punti, in Fub da
                // 12 a 28. Fuori da lì Fub la rifiuta, e l'esito lo dice.
                ("baseFontSize", Value::Number(size)) => match size.as_f64() {
                    Some(size) => out.write(
                        APPEARANCE,
                        name,
                        keys::APPEARANCE_BODY,
                        SettingValue::Number(size),
                    ),
                    None => out.lose(APPEARANCE, name, Why::Value),
                },
                // Quali frammenti sono accesi lo sa la shell, che li vaglia.
                ("enabledCssSnippets", Value::Array(_)) => {}
                _ => out.lose(APPEARANCE, name, Why::NoEquivalent),
            }
        }
    }
    if let Some(daily) = daily {
        for (name, value) in daily {
            let key = match name.as_str() {
                "folder" => DAILY_FOLDER,
                "format" => DAILY_FORMAT,
                "template" => DAILY_TEMPLATE,
                _ => {
                    out.lose(DAILY, name, Why::NoEquivalent);
                    continue;
                }
            };
            match value {
                // Il formato vuoto, in Obsidian, è il suo predefinito, che è
                // anche quello di Fub.
                Value::String(raw) if name == "format" && raw.trim().is_empty() => {}
                Value::String(raw) => out.write(DAILY, name, key, text(raw.trim())),
                _ => out.lose(DAILY, name, Why::Value),
            }
        }
    }
    out
}

/// Traduce `templates.json`, il plugin «Template» di Obsidian: la sua cartella
/// è la cartella dei modelli di Fub. I formati di data e ora di `{{date}}` e
/// `{{time}}` sono di Moment, e Fub non ha quella scelta: tornano per nome.
/// Una cartella vuota, in Obsidian, è nessuna cartella: non c'è niente da
/// scrivere, e Fub resta sulla sua.
pub fn translate_templates(templates: &Map<String, Value>, out: &mut Translation) {
    for (name, value) in templates {
        match (name.as_str(), value) {
            ("folder", Value::String(raw)) => {
                let folder = fub_abi::rules::folders::normalized(raw.trim()).trim();
                if !folder.is_empty() {
                    out.write(TEMPLATES, name, TEMPLATES_FOLDER, text(folder));
                }
            }
            ("folder", _) => out.lose(TEMPLATES, name, Why::Value),
            _ => out.lose(TEMPLATES, name, Why::NoEquivalent),
        }
    }
}

/// I comandi di Obsidian che hanno un gemello in Fub, con la chiave della sua
/// scorciatoia. Soltanto quelli che fanno la stessa cosa: un comando che di là
/// alterna e di qua no (la lettura, il segnalibro) non è un gemello.
const HOTKEY_TWINS: [(&str, &str); 55] = [
    ("command-palette:open", "keys.shell.palette"),
    ("switcher:open", "keys.shell.switcher"),
    ("global-search:open", "keys.shell.panel.search"),
    ("file-explorer:open", "keys.shell.panel.files"),
    (
        "file-explorer:reveal-active-file",
        "keys.shell.explorer.reveal",
    ),
    ("file-explorer:new-file", "keys.shell.note.new"),
    ("app:toggle-left-sidebar", "keys.shell.sidebar.toggle"),
    ("app:toggle-right-sidebar", "keys.shell.inspector.toggle"),
    ("app:go-back", "keys.shell.pane.back"),
    ("app:go-forward", "keys.shell.pane.forward"),
    ("app:open-settings", "keys.shell.settings"),
    ("workspace:split-vertical", "keys.shell.pane.split.right"),
    ("workspace:split-horizontal", "keys.shell.pane.split.down"),
    ("workspace:close", "keys.shell.tab.close"),
    ("workspace:close-others", "keys.shell.tab.close.others"),
    ("workspace:undo-close-pane", "keys.shell.tab.reopen"),
    ("workspace:next-tab", "keys.shell.tab.next"),
    ("workspace:previous-tab", "keys.shell.tab.previous"),
    ("workspace:goto-tab-1", "keys.shell.tab.go.1"),
    ("workspace:goto-tab-2", "keys.shell.tab.go.2"),
    ("workspace:goto-tab-3", "keys.shell.tab.go.3"),
    ("workspace:goto-tab-4", "keys.shell.tab.go.4"),
    ("workspace:goto-tab-5", "keys.shell.tab.go.5"),
    ("workspace:goto-tab-6", "keys.shell.tab.go.6"),
    ("workspace:goto-tab-7", "keys.shell.tab.go.7"),
    ("workspace:goto-tab-8", "keys.shell.tab.go.8"),
    ("workspace:goto-last-tab", "keys.shell.tab.go.last"),
    ("window:zoom-in", "keys.shell.zoom.in"),
    ("window:zoom-out", "keys.shell.zoom.out"),
    ("window:reset-zoom", "keys.shell.zoom.reset"),
    ("editor:save-file", "keys.shell.doc.save"),
    ("editor:open-search", "keys.shell.doc.search"),
    ("editor:fold-all", "keys.shell.fold.all"),
    ("editor:unfold-all", "keys.shell.unfold.all"),
    ("editor:fold-more", "keys.shell.fold.more"),
    ("editor:fold-less", "keys.shell.fold.less"),
    ("editor:toggle-bold", "keys.markdown.bold"),
    ("editor:toggle-italics", "keys.markdown.italic"),
    ("editor:toggle-strikethrough", "keys.markdown.strikethrough"),
    ("editor:toggle-highlight", "keys.markdown.highlight"),
    ("editor:toggle-code", "keys.markdown.code"),
    ("editor:insert-link", "keys.markdown.link"),
    ("editor:insert-codeblock", "keys.markdown.codeblock"),
    ("editor:toggle-blockquote", "keys.markdown.quote"),
    ("editor:toggle-bullet-list", "keys.markdown.list.bullet"),
    ("editor:toggle-numbered-list", "keys.markdown.list.ordered"),
    ("editor:toggle-checklist-status", "keys.markdown.list.task"),
    ("editor:indent-list", "keys.markdown.list.indent"),
    ("editor:unindent-list", "keys.markdown.list.dedent"),
    ("editor:set-heading-1", "keys.markdown.heading.1"),
    ("editor:set-heading-2", "keys.markdown.heading.2"),
    ("editor:set-heading-3", "keys.markdown.heading.3"),
    ("editor:set-heading-4", "keys.markdown.heading.4"),
    ("editor:set-heading-5", "keys.markdown.heading.5"),
    ("editor:set-heading-6", "keys.markdown.heading.6"),
];

/// Le scorciatoie di `hotkeys.json`: per ogni comando che l'utente ha
/// toccato, l'elenco dei suoi accordi (vuoto se le ha tolte). Fub ne tiene uno
/// per comando: il primo; gli altri si nominano.
pub fn translate_hotkeys(hotkeys: &Map<String, Value>, out: &mut Translation) {
    for (command, value) in hotkeys {
        let twin = HOTKEY_TWINS
            .iter()
            .find(|(id, _)| id == command)
            .map(|(_, key)| *key);
        let Some(key) = twin else {
            out.lose(HOTKEYS, command, Why::NoEquivalent);
            continue;
        };
        let Value::Array(bindings) = value else {
            out.lose(HOTKEYS, command, Why::Value);
            continue;
        };
        let Some(first) = bindings.first() else {
            out.write(HOTKEYS, command, key, text(""));
            continue;
        };
        match chord_of(first) {
            Some(chord) => out.write(HOTKEYS, command, key, text(&chord)),
            None => out.lose(HOTKEYS, command, Why::Value),
        }
        if bindings.len() > 1 {
            out.lose(
                HOTKEYS,
                &format!("{command} (dalla seconda scorciatoia)"),
                Why::Value,
            );
        }
    }
}

/// `{"modifiers": ["Mod", "Shift"], "key": "P"}` → `Mod-Shift-p`, o `None` se
/// Fub non lo sa premere: Ctrl e Meta distinti da Mod, un tasto vuoto o con
/// spazi, un accordo senza modificatore.
fn chord_of(binding: &Value) -> Option<String> {
    let modifiers = binding.get("modifiers")?.as_array()?;
    let key = binding.get("key")?.as_str()?;
    if key.is_empty() || key.chars().any(char::is_whitespace) {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for wanted in ["Mod", "Alt", "Shift"] {
        if modifiers.iter().any(|m| m.as_str() == Some(wanted)) {
            parts.push(wanted);
        }
    }
    if parts.len() != modifiers.len() {
        return None;
    }
    // Il tasto lo piega la regola delle scorciatoie, come lo legge la shell:
    // l'accordo si riscrive da ciò che `chords` ha capito.
    let parsed = fub_abi::rules::keys::chords(&format!("{}-{key}", parts.join("-")))?;
    let [chord] = parsed.as_slice() else {
        return None;
    };
    let mut out: Vec<&str> = Vec::new();
    for (on, name) in [
        (chord.command, "Mod"),
        (chord.alt, "Alt"),
        (chord.shift, "Shift"),
    ] {
        if on {
            out.push(name);
        }
    }
    out.push(&chord.key);
    Some(out.join("-"))
}

/// I valori di una scelta che Obsidian scrive in più chiavi. Una chiave che
/// manca vale il predefinito di Obsidian; una col valore di un altro tipo si
/// nomina, e allora la scelta non si scrive: non si sa quale sia.
struct Pair<'a> {
    app: &'a Map<String, Value>,
    whole: bool,
}

impl<'a> Pair<'a> {
    fn of(app: &'a Map<String, Value>) -> Self {
        Pair { app, whole: true }
    }

    fn read<T>(
        &mut self,
        name: &str,
        default: T,
        read: impl Fn(&'a Value) -> Option<T>,
        out: &mut Translation,
    ) -> T {
        match self.app.get(name).map(read) {
            None => default,
            Some(Some(value)) => value,
            Some(None) => {
                out.lose(APP, name, Why::Value);
                self.whole = false;
                default
            }
        }
    }
}

fn translate_app(app: &Map<String, Value>, out: &mut Translation) {
    // Due coppie di chiavi dicono una scelta sola: la posizione delle note
    // nuove (`newFileLocation` con `newFileFolderPath`), la modalità
    // (`defaultViewMode` con `livePreview`), il rientro (`useTab` con
    // `tabSize`), la piegatura (`foldHeading` con `foldIndent`).
    let mut handled: Vec<&str> = Vec::new();
    if let Some(location) = app.get("newFileLocation") {
        handled.extend(["newFileLocation", "newFileFolderPath"]);
        let folder = app.get("newFileFolderPath").and_then(Value::as_str);
        match (location.as_str(), folder) {
            (Some("root"), _) => out.write(APP, "newFileLocation", keys::NEW_NOTE_FOLDER, text("")),
            (Some("current"), _) => {
                out.write(APP, "newFileLocation", keys::NEW_NOTE_FOLDER, text("./"))
            }
            (Some("folder"), Some(folder)) => out.write(
                APP,
                "newFileLocation",
                keys::NEW_NOTE_FOLDER,
                text(fub_abi::rules::folders::normalized(folder.trim())),
            ),
            _ => out.lose(APP, "newFileLocation", Why::Value),
        }
    }
    if app.contains_key("defaultViewMode") || app.contains_key("livePreview") {
        handled.extend(["defaultViewMode", "livePreview"]);
        let mut pair = Pair::of(app);
        let view = pair.read("defaultViewMode", "source", Value::as_str, out);
        let live = pair.read("livePreview", true, Value::as_bool, out);
        match view {
            _ if !pair.whole => {}
            "preview" => out.write(
                APP,
                "defaultViewMode",
                keys::EDITOR_DEFAULT_MODE,
                text("reading"),
            ),
            "source" => out.write(
                APP,
                if app.contains_key("defaultViewMode") {
                    "defaultViewMode"
                } else {
                    "livePreview"
                },
                keys::EDITOR_DEFAULT_MODE,
                text(if live { "live_preview" } else { "source" }),
            ),
            _ => out.lose(APP, "defaultViewMode", Why::Value),
        }
    }
    if app.contains_key("useTab") || app.contains_key("tabSize") {
        handled.extend(["useTab", "tabSize"]);
        // In Obsidian il tabulatore è acceso di serie, e la misura è 4.
        let mut pair = Pair::of(app);
        let tab = pair.read("useTab", true, Value::as_bool, out);
        let size = pair.read("tabSize", 4, Value::as_u64, out);
        let from = if app.contains_key("useTab") {
            "useTab"
        } else {
            "tabSize"
        };
        match (tab, size) {
            _ if !pair.whole => {}
            (true, _) => out.write(APP, from, keys::EDITOR_INDENT, text("tab")),
            (false, 2) => out.write(APP, from, keys::EDITOR_INDENT, text("2")),
            (false, 4) => out.write(APP, from, keys::EDITOR_INDENT, text("4")),
            (false, _) => out.lose(APP, "tabSize", Why::Value),
        }
    }
    if app.contains_key("foldHeading") || app.contains_key("foldIndent") {
        handled.extend(["foldHeading", "foldIndent"]);
        // Fub ha un margine solo per le due piegature: resta se ne resta una.
        let mut pair = Pair::of(app);
        let heading = pair.read("foldHeading", true, Value::as_bool, out);
        let indent = pair.read("foldIndent", true, Value::as_bool, out);
        let from = if app.contains_key("foldHeading") {
            "foldHeading"
        } else {
            "foldIndent"
        };
        if pair.whole {
            out.write(
                APP,
                from,
                keys::EDITOR_FOLD_GUTTER,
                SettingValue::Toggle(heading || indent),
            );
        }
    }
    for (name, value) in app {
        if handled.contains(&name.as_str()) {
            continue;
        }
        if let Some((_, key)) = TOGGLES.iter().find(|(from, _)| from == name) {
            match value.as_bool() {
                Some(on) => out.write(APP, name, key, SettingValue::Toggle(on)),
                None => out.lose(APP, name, Why::Value),
            }
            continue;
        }
        match name.as_str() {
            "attachmentFolderPath" => match value.as_str().map(str::trim) {
                // La radice: Fub deposita sempre in una cartella.
                Some("/") | Some("") | None => out.lose(APP, name, Why::Value),
                // `./` e `./sotto` si dicono uguali; un'altra è del vault.
                Some(folder) if folder == "." || folder.starts_with("./") => {
                    out.write(APP, name, keys::ATTACHMENT_FOLDER, text(folder))
                }
                Some(folder) => out.write(
                    APP,
                    name,
                    keys::ATTACHMENT_FOLDER,
                    text(fub_abi::rules::folders::normalized(folder)),
                ),
            },
            "useMarkdownLinks" => match value.as_bool() {
                Some(markdown) => out.write(
                    APP,
                    name,
                    keys::FILES_LINK_STYLE,
                    text(if markdown {
                        keys::FILES_LINK_MARKDOWN
                    } else {
                        keys::FILES_LINK_WIKI
                    }),
                ),
                None => out.lose(APP, name, Why::Value),
            },
            "newLinkFormat" => match value.as_str() {
                Some(
                    format @ (keys::FILES_LINK_SHORTEST
                    | keys::FILES_LINK_RELATIVE
                    | keys::FILES_LINK_ABSOLUTE),
                ) => out.write(APP, name, keys::FILES_LINK_FORMAT, text(format)),
                _ => out.lose(APP, name, Why::Value),
            },
            // Il cestino: quello del vault, quello del sistema. «Elimina per
            // sempre» Fub non lo fa senza passare da un cestino.
            "trashOption" => match value.as_str() {
                Some("local") => {
                    out.write(APP, name, keys::FILES_TRASH, text(keys::FILES_TRASH_VAULT))
                }
                Some("system") => {
                    out.write(APP, name, keys::FILES_TRASH, text(keys::FILES_TRASH_SYSTEM))
                }
                _ => out.lose(APP, name, Why::Value),
            },
            "propertiesInDocument" => match value.as_str() {
                Some(display @ ("visible" | "hidden" | "source")) => {
                    out.write(APP, name, keys::EDITOR_PROPERTIES, text(display))
                }
                _ => out.lose(APP, name, Why::Value),
            },
            // I «File esclusi» di Obsidian (`userIgnoreFilters`) restano nel
            // vault: li mette solo in fondo a ricerca e suggerimenti. Le
            // cartelle escluse di Fub ne escono, con le loro note: non è la
            // stessa scelta, e nessuna nota sparisce per un'importazione.
            _ => out.lose(APP, name, Why::NoEquivalent),
        }
    }
}

fn text(value: &str) -> SettingValue {
    SettingValue::Text(value.to_owned())
}

/// Un file di `.obsidian/`, se c'è e se è un oggetto JSON. La cartella si apre
/// dentro la radice del vault e non ne esce: un collegamento che porta fuori
/// non si segue.
fn read_config(root: &Utf8Path, file: &str) -> Result<Option<Map<String, Value>>, PluginError> {
    let unreadable = |why: String| {
        PluginError::BadArgs(Text::message(
            "host.obsidian_import.unreadable",
            vec![
                Arg::text("file", format!("{DIR}/{file}")),
                Arg::text("why", why),
            ],
        ))
    };
    let vault =
        cap_std::fs::Dir::open_ambient_dir(root.as_std_path(), cap_std::ambient_authority())
            .map_err(|why| unreadable(why.to_string()))?;
    let mut opened = match vault.open(format!("{DIR}/{file}")) {
        Ok(opened) => opened,
        Err(why) if why.kind() == std::io::ErrorKind::NotFound => return Ok(None),
        Err(why) => return Err(unreadable(why.to_string())),
    };
    let mut bytes = Vec::new();
    (&mut opened)
        .take(MAX_BYTES + 1)
        .read_to_end(&mut bytes)
        .map_err(|why| unreadable(why.to_string()))?;
    if bytes.len() as u64 > MAX_BYTES {
        return Err(unreadable(format!("più di {MAX_BYTES} byte")));
    }
    match serde_json::from_slice::<Value>(&bytes) {
        Ok(Value::Object(map)) => Ok(Some(map)),
        Ok(_) => Err(unreadable("non è un oggetto JSON".into())),
        Err(why) => Err(unreadable(why.to_string())),
    }
}

/// I frammenti letti, `(nome, css)`, e quelli che non si leggono.
#[derive(Default)]
struct Snippets {
    files: Vec<(String, String)>,
    lost: Vec<Lost>,
}

/// I frammenti di `snippets/`, per nome senza `.css`, in ordine di nome. Un
/// collegamento non si segue, un file troppo grande o non UTF-8 si nomina, e
/// oltre i trentadue che Fub tiene il resto si nomina.
fn read_snippets(root: &Utf8Path) -> Result<Snippets, PluginError> {
    let unreadable = |why: String| {
        PluginError::BadArgs(Text::message(
            "host.obsidian_import.unreadable",
            vec![
                Arg::text("file", format!("{DIR}/{SNIPPETS}")),
                Arg::text("why", why),
            ],
        ))
    };
    let vault =
        cap_std::fs::Dir::open_ambient_dir(root.as_std_path(), cap_std::ambient_authority())
            .map_err(|why| unreadable(why.to_string()))?;
    let dir = match vault.open_dir(format!("{DIR}/{SNIPPETS}")) {
        Ok(dir) => dir,
        Err(why) if why.kind() == std::io::ErrorKind::NotFound => return Ok(Snippets::default()),
        Err(why) => return Err(unreadable(why.to_string())),
    };
    let mut names = Vec::new();
    for entry in dir.entries().map_err(|why| unreadable(why.to_string()))? {
        let entry = entry.map_err(|why| unreadable(why.to_string()))?;
        let Ok(name) = entry.file_name().into_string() else {
            continue;
        };
        if !name.ends_with(".css") {
            continue;
        }
        let is_file = entry
            .file_type()
            .map_err(|why| unreadable(why.to_string()))?
            .is_file();
        names.push((name, is_file));
    }
    names.sort();
    let mut snippets = Vec::new();
    let mut lost = Vec::new();
    let from = |name: &str| format!("{DIR}/{SNIPPETS}/{name}");
    for (name, is_file) in names {
        if !is_file || snippets.len() == MAX_SNIPPETS {
            lost.push(Lost {
                from: from(&name),
                why: Why::Value,
            });
            continue;
        }
        let mut bytes = Vec::new();
        let read = dir
            .open(&name)
            .and_then(|mut file| (&mut file).take(SNIPPET_BYTES + 1).read_to_end(&mut bytes));
        match read.ok().and_then(|_| {
            (bytes.len() as u64 <= SNIPPET_BYTES).then_some(())?;
            String::from_utf8(bytes).ok()
        }) {
            Some(css) => snippets.push((name.trim_end_matches(".css").to_string(), css)),
            None => lost.push(Lost {
                from: from(&name),
                why: Why::Value,
            }),
        }
    }
    Ok(Snippets {
        files: snippets,
        lost,
    })
}

/// I file di `.obsidian/` che non si sono letti, con il primo motivo.
#[derive(Default)]
struct Unread {
    lost: Vec<Lost>,
    first: Option<PluginError>,
}

impl Unread {
    /// Ciò che si è letto; un errore si tiene, col nome del file.
    fn or_named<T>(&mut self, file: &str, read: Result<Option<T>, PluginError>) -> Option<T> {
        read.unwrap_or_else(|why| {
            tracing::warn!(target: "fub.host", "{OBSIDIAN_IMPORT}: {DIR}/{file}: {why}");
            self.lost.push(Lost {
                from: format!("{DIR}/{file}"),
                why: Why::Unreadable,
            });
            self.first.get_or_insert(why);
            None
        })
    }

    /// Una chiave che c'è ma non ha la forma che le dà Obsidian.
    fn odd<T>(&mut self, file: &str, name: &str) -> Option<T> {
        self.lost.push(Lost {
            from: format!("{file}:{name}"),
            why: Why::Value,
        });
        None
    }
}

/// Legge, traduce e — fuori dalla prova — scrive.
pub(crate) fn invoke(
    host: &Host,
    vault: Option<&str>,
    root: &Utf8Path,
    args: serde_json::Value,
    mode: InvokeMode,
) -> Result<CommandOutcome, PluginError> {
    spec().validate_args(&args)?;
    // Un file che non si legge non ferma gli altri: si nomina.
    let mut unread = Unread::default();
    let app = unread.or_named(APP, read_config(root, APP));
    let appearance = unread.or_named(APPEARANCE, read_config(root, APPEARANCE));
    let daily = unread.or_named(DAILY, read_config(root, DAILY));
    let templates = unread.or_named(TEMPLATES, read_config(root, TEMPLATES));
    let hotkeys = unread.or_named(HOTKEYS, read_config(root, HOTKEYS));
    let workspaces = match unread
        .or_named(WORKSPACES, read_config(root, WORKSPACES))
        .and_then(|mut file| file.remove("workspaces"))
    {
        Some(Value::Object(named)) => Some(named),
        Some(_) => unread.odd(WORKSPACES, "workspaces"),
        None => None,
    };
    let Snippets {
        files: snippets,
        lost: unread_snippets,
    } = unread
        .or_named(SNIPPETS, read_snippets(root).map(Some))
        .unwrap_or_default();
    let enabled_snippets = appearance
        .as_ref()
        .and_then(|file| file.get("enabledCssSnippets"))
        .cloned()
        .unwrap_or_else(|| Value::Array(Vec::new()));
    // Le voci dei segnalibri, così come Obsidian le scrive: un elenco, anche
    // vuoto, o niente se il file non c'è o non ne ha.
    let bookmarks = match unread
        .or_named(BOOKMARKS, read_config(root, BOOKMARKS))
        .and_then(|mut file| file.remove("items"))
    {
        Some(Value::Array(items)) => Some(items),
        Some(_) => unread.odd(BOOKMARKS, "items"),
        None => None,
    };
    if app.is_none()
        && appearance.is_none()
        && daily.is_none()
        && templates.is_none()
        && hotkeys.is_none()
        && bookmarks.is_none()
        && workspaces.is_none()
        && snippets.is_empty()
        && unread_snippets.is_empty()
    {
        // Niente da importare: se è perché un file non si legge, la ragione è
        // quella.
        return Err(unread
            .first
            .unwrap_or_else(|| PluginError::NotFound(Text::key("host.obsidian_import.none"))));
    }
    let mut translation = translate(app.as_ref(), appearance.as_ref(), daily.as_ref());
    translation.lost.extend(unread.lost);
    translation.lost.extend(unread_snippets);
    if let Some(templates) = &templates {
        translate_templates(templates, &mut translation);
    }
    if let Some(hotkeys) = &hotkeys {
        translate_hotkeys(hotkeys, &mut translation);
    }
    let current: BTreeMap<String, SettingValue> =
        match host.query_index(vault, IndexQuery::Settings { plugin: None })? {
            IndexResult::Settings(entries) => entries
                .into_iter()
                .map(|entry| (entry.spec.key, entry.value))
                .collect(),
            _ => BTreeMap::new(),
        };
    // Una chiave che nessuno dichiara è di una feature spenta: non si scrive.
    let (writes, unavailable): (Vec<Write>, Vec<Write>) = std::mem::take(&mut translation.writes)
        .into_iter()
        .partition(|write| current.contains_key(write.key));
    translation
        .lost
        .extend(unavailable.into_iter().map(|write| Lost {
            from: write.from,
            why: Why::Unavailable,
        }));
    let (same, changes): (Vec<Write>, Vec<Write>) = writes
        .into_iter()
        .partition(|write| current.get(write.key) == Some(&write.value));
    if mode.is_dry_run() {
        let list = changes
            .iter()
            .map(|write| format!("{} = {}", write.key, shown(&write.value)))
            .collect::<Vec<_>>()
            .join(", ");
        return Ok(
            CommandOutcome::done().with_effect(CommandEffect::Plan(CommandPlan::of_edits(
                Text::message(
                    "host.obsidian_import.plan",
                    vec![
                        Arg::int("count", changes.len() as i64),
                        Arg::text("list", list),
                        Arg::int("bookmarks", bookmarks.as_ref().map_or(0, Vec::len) as i64),
                        Arg::int("snippets", snippets.len() as i64),
                        Arg::int("workspaces", workspaces.as_ref().map_or(0, Map::len) as i64),
                        Arg::text("lost", lost_names(&translation.lost)),
                    ],
                ),
                Vec::new(),
            ))),
        );
    }
    let mut written = Vec::new();
    for write in changes {
        match host.set_setting_for_user(vault, write.key, write.value.clone()) {
            Ok(()) => written.push(write),
            Err(why) => {
                tracing::warn!(target: "fub.host", "{OBSIDIAN_IMPORT}: {} → {}: {why}", write.from, write.key);
                translation.lost.push(Lost {
                    from: write.from,
                    why: Why::Refused,
                });
            }
        }
    }
    let key = if translation.lost.is_empty() {
        "host.obsidian_import.done"
    } else {
        "host.obsidian_import.done_lost"
    };
    Ok(CommandOutcome::notify(Text::message(
        key,
        vec![
            Arg::int("written", written.len() as i64),
            Arg::int("same", same.len() as i64),
            Arg::text("lost", lost_names(&translation.lost)),
        ],
    ))
    .with_effect(CommandEffect::Custom {
        ns: fub_abi::ui::OBSIDIAN_IMPORTED_NS.into(),
        payload: serde_json::json!({
            "written": written.iter().map(|write| serde_json::json!({ "from": write.from, "key": write.key })).collect::<Vec<_>>(),
            "same": same.iter().map(|write| write.key).collect::<Vec<_>>(),
            "lost": translation.lost.iter().map(|lost| serde_json::json!({ "from": lost.from, "why": lost.why.tag() })).collect::<Vec<_>>(),
            "bookmarks": bookmarks.unwrap_or_default(),
            "workspaces": workspaces.unwrap_or_default(),
            "snippets": {
                "files": snippets.iter().map(|(name, css)| serde_json::json!({ "name": name, "css": css })).collect::<Vec<_>>(),
                "enabled": enabled_snippets,
            },
        }),
    }))
}

fn shown(value: &SettingValue) -> String {
    match value {
        SettingValue::Toggle(on) => on.to_string(),
        SettingValue::Number(n) => n.to_string(),
        SettingValue::Text(text) => format!("«{text}»"),
        SettingValue::List(items) => format!("[{}]", items.join(", ")),
    }
}

fn lost_names(lost: &[Lost]) -> String {
    lost.iter()
        .map(|lost| lost.from.as_str())
        .collect::<Vec<_>>()
        .join(", ")
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn object(value: Value) -> Map<String, Value> {
        match value {
            Value::Object(map) => map,
            _ => unreachable!(),
        }
    }

    fn written(translation: &Translation, key: &str) -> Option<SettingValue> {
        translation
            .writes
            .iter()
            .find(|write| write.key == key)
            .map(|write| write.value.clone())
    }

    #[test]
    fn files_and_links_say_the_same_choice_in_fub() {
        let app = object(json!({
            "attachmentFolderPath": "./allegati",
            "newFileLocation": "current",
            "useMarkdownLinks": true,
            "newLinkFormat": "relative",
            "promptDelete": false,
            "trashOption": "system",
            "userIgnoreFilters": ["Archivio/", "/\\.tmp$/"],
        }));
        let out = translate(Some(&app), None, None);
        assert_eq!(
            written(&out, keys::ATTACHMENT_FOLDER),
            Some(text("./allegati"))
        );
        assert_eq!(written(&out, keys::NEW_NOTE_FOLDER), Some(text("./")));
        assert_eq!(
            written(&out, keys::FILES_LINK_STYLE),
            Some(text("markdown"))
        );
        assert_eq!(
            written(&out, keys::FILES_LINK_FORMAT),
            Some(text("relative"))
        );
        assert_eq!(
            written(&out, keys::FILES_CONFIRM_TRASH),
            Some(SettingValue::Toggle(false))
        );
        assert_eq!(written(&out, keys::FILES_TRASH), Some(text("system")));
        // I «File esclusi» di Obsidian restano nel vault, le cartelle escluse
        // di Fub no: non si scrivono, e lo si dice.
        assert_eq!(written(&out, fub_kernel::ignore::EXCLUDED_FOLDERS), None);
        assert_eq!(
            out.lost,
            vec![Lost {
                from: "app.json:userIgnoreFilters".into(),
                why: Why::NoEquivalent
            }]
        );
    }

    /// Un valore di un altro tipo non diventa il predefinito di Obsidian: la
    /// scelta di Fub resta, e la chiave torna per nome.
    #[test]
    fn a_value_of_another_type_is_named_and_writes_nothing() {
        for (name, value, key) in [
            ("useTab", json!("false"), keys::EDITOR_INDENT),
            ("tabSize", json!("2"), keys::EDITOR_INDENT),
            ("foldHeading", json!(0), keys::EDITOR_FOLD_GUTTER),
            ("foldIndent", json!(null), keys::EDITOR_FOLD_GUTTER),
            ("livePreview", json!("no"), keys::EDITOR_DEFAULT_MODE),
            ("defaultViewMode", json!(1), keys::EDITOR_DEFAULT_MODE),
        ] {
            let mut app = Map::new();
            app.insert(name.into(), value);
            let out = translate(Some(&app), None, None);
            assert_eq!(written(&out, key), None, "{name}");
            assert_eq!(
                out.lost,
                vec![Lost {
                    from: format!("app.json:{name}"),
                    why: Why::Value
                }]
            );
        }
    }

    #[test]
    fn a_fixed_folder_for_new_notes_and_the_root_for_attachments() {
        let app = object(json!({
            "newFileLocation": "folder",
            "newFileFolderPath": "Ingresso/",
            "attachmentFolderPath": "/",
        }));
        let out = translate(Some(&app), None, None);
        assert_eq!(written(&out, keys::NEW_NOTE_FOLDER), Some(text("Ingresso")));
        assert_eq!(written(&out, keys::ATTACHMENT_FOLDER), None);
        assert_eq!(out.lost[0].from, "app.json:attachmentFolderPath");
    }

    #[test]
    fn the_editor_pairs_become_one_choice_each() {
        let app = object(json!({
            "defaultViewMode": "source",
            "livePreview": false,
            "useTab": false,
            "tabSize": 2,
            "foldHeading": false,
            "foldIndent": false,
            "vimMode": true,
            "propertiesInDocument": "hidden",
        }));
        let out = translate(Some(&app), None, None);
        assert_eq!(
            written(&out, keys::EDITOR_DEFAULT_MODE),
            Some(text("source"))
        );
        assert_eq!(written(&out, keys::EDITOR_INDENT), Some(text("2")));
        assert_eq!(
            written(&out, keys::EDITOR_FOLD_GUTTER),
            Some(SettingValue::Toggle(false))
        );
        assert_eq!(
            written(&out, keys::EDITOR_VIM),
            Some(SettingValue::Toggle(true))
        );
        assert_eq!(written(&out, keys::EDITOR_PROPERTIES), Some(text("hidden")));
        assert!(out.lost.is_empty(), "{:?}", out.lost);
    }

    #[test]
    fn what_fub_cannot_say_comes_back_by_name() {
        let app = object(json!({ "readableLineLength": false, "tabSize": 3, "useTab": false }));
        let appearance = object(json!({ "theme": "moonstone", "cssTheme": "Minimal" }));
        let daily = object(json!({ "folder": "Diario", "format": "", "autorun": true }));
        let out = translate(Some(&app), Some(&appearance), Some(&daily));
        assert_eq!(written(&out, keys::APPEARANCE_THEME), Some(text("light")));
        assert_eq!(written(&out, DAILY_FOLDER), Some(text("Diario")));
        assert_eq!(
            written(&out, DAILY_FORMAT),
            None,
            "il formato vuoto è il predefinito"
        );
        let lost: Vec<&str> = out.lost.iter().map(|lost| lost.from.as_str()).collect();
        assert_eq!(
            lost,
            [
                "app.json:tabSize",
                "app.json:readableLineLength",
                "appearance.json:cssTheme",
                "daily-notes.json:autorun"
            ]
        );
    }

    #[test]
    fn the_templates_folder_comes_from_the_template_plugin() {
        let mut out = Translation::default();
        let templates = object(json!({
            "folder": "/Modelli/Note/",
            "dateFormat": "DD-MM-YYYY",
            "timeFormat": 12
        }));
        translate_templates(&templates, &mut out);
        assert_eq!(written(&out, TEMPLATES_FOLDER), Some(text("Modelli/Note")));
        let lost: Vec<&str> = out.lost.iter().map(|lost| lost.from.as_str()).collect();
        assert_eq!(
            lost,
            ["templates.json:dateFormat", "templates.json:timeFormat"]
        );

        // Nessuna cartella, in Obsidian, è la radice: Fub resta sulla sua.
        let mut out = Translation::default();
        translate_templates(&object(json!({ "folder": " / " })), &mut out);
        assert_eq!(written(&out, TEMPLATES_FOLDER), None);
        assert!(out.lost.is_empty(), "{:?}", out.lost);

        let mut out = Translation::default();
        translate_templates(&object(json!({ "folder": 3 })), &mut out);
        assert_eq!(written(&out, TEMPLATES_FOLDER), None);
        assert_eq!(out.lost[0].from, "templates.json:folder");
    }

    #[test]
    fn the_hotkeys_of_twin_commands_become_their_keys() {
        let hotkeys = object(json!({
            "editor:toggle-bold": [{ "modifiers": ["Shift", "Mod"], "key": "B" }],
            "app:go-back": [],
            "workspace:close": [
                { "modifiers": ["Mod"], "key": "W" },
                { "modifiers": ["Mod"], "key": "F4" }
            ],
            "app:toggle-left-sidebar": [{ "modifiers": ["Ctrl"], "key": "L" }],
            "editor:toggle-italics": [{ "modifiers": [], "key": "I" }],
            "graph:open": [{ "modifiers": ["Mod"], "key": "G" }]
        }));
        let mut out = Translation::default();
        translate_hotkeys(&hotkeys, &mut out);
        assert_eq!(
            written(&out, "keys.markdown.bold"),
            Some(text("Mod-Shift-b"))
        );
        assert_eq!(written(&out, "keys.shell.pane.back"), Some(text("")));
        assert_eq!(written(&out, "keys.shell.tab.close"), Some(text("Mod-w")));
        let lost: Vec<(&str, Why)> = out.lost.iter().map(|l| (l.from.as_str(), l.why)).collect();
        assert_eq!(
            lost,
            vec![
                (
                    "hotkeys.json:workspace:close (dalla seconda scorciatoia)",
                    Why::Value
                ),
                ("hotkeys.json:app:toggle-left-sidebar", Why::Value),
                ("hotkeys.json:editor:toggle-italics", Why::Value),
                ("hotkeys.json:graph:open", Why::NoEquivalent),
            ]
        );
    }

    /// Ogni gemello nomina un comando che c'è: una chiave sbagliata qui
    /// finirebbe fra le «feature spente» e nessuno saprebbe perché.
    #[test]
    fn every_twin_names_a_shell_or_formatting_command() {
        let shell: Vec<String> = crate::shell::SHELL_COMMANDS
            .iter()
            .map(|(id, _)| fub_abi::settings::keybinding_key(id))
            .collect();
        for (from, key) in HOTKEY_TWINS {
            assert!(
                shell.iter().any(|k| k == key) || key.starts_with("keys.markdown."),
                "{from} → {key}"
            );
        }
    }
}
