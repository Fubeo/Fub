//! **I sottogruppi dei gruppi lunghi** del pannello (UX-029): Aspetto, Editor
//! e File, coi loro titoli in ogni lingua.
//!
//! Un gruppo di quaranta righe senza un titolo in mezzo non si legge, e chi
//! cerca «il cursore» scorre tremila pixel. Il form della shell divide un
//! gruppo per [`SettingSpec::subgroup`], nell'ordine in cui il sottogruppo
//! compare la prima volta; qui si dice quale riga sta sotto quale titolo, e in
//! che ordine.
//!
//! È una tabella e non un `.subgrouped(…)` accanto a ogni dichiarazione per una
//! ragione sola: le righe di un gruppo le dichiarano più file e più crate (le
//! cartelle escluse e i file nascosti di File sono di `fub-kernel`), e il
//! titolo con l'ordine sono una scelta del pannello, che si legge intera in un
//! posto. Il banco di questo file pretende che ogni riga dei tre gruppi ci sia,
//! e che ogni chiave della tabella esista: una riga nuova non finisce in testa
//! al gruppo senza che nessuno l'abbia messa sotto un titolo.

use super::*;

pub(super) const C_SUB_APPEARANCE_THEME: &str = "core.subgroup.appearance.theme";
pub(super) const C_SUB_APPEARANCE_SPACE: &str = "core.subgroup.appearance.space";
pub(super) const C_SUB_APPEARANCE_TEXT: &str = "core.subgroup.appearance.text";
pub(super) const C_SUB_APPEARANCE_DOCUMENTS: &str = "core.subgroup.appearance.documents";
pub(super) const C_SUB_EDITOR_WRITING: &str = "core.subgroup.editor.writing";
pub(super) const C_SUB_EDITOR_CURSOR: &str = "core.subgroup.editor.cursor";
pub(super) const C_SUB_EDITOR_BARS: &str = "core.subgroup.editor.bars";
pub(super) const C_SUB_EDITOR_LINKS: &str = "core.subgroup.editor.links";
pub(super) const C_SUB_EDITOR_MATH: &str = "core.subgroup.editor.math";
pub(super) const C_SUB_EDITOR_GRID: &str = "core.subgroup.editor.grid";
pub(super) const C_SUB_EDITOR_DOCUMENTS: &str = "core.subgroup.editor.documents";
pub(super) const C_SUB_FILES_NEW: &str = "core.subgroup.files.new";
pub(super) const C_SUB_FILES_STARTUP: &str = "core.subgroup.files.startup";
pub(super) const C_SUB_FILES_LINKS: &str = "core.subgroup.files.links";
pub(super) const C_SUB_FILES_TRASH: &str = "core.subgroup.files.trash";
pub(super) const C_SUB_FILES_LIST: &str = "core.subgroup.files.list";

/// Un sottogruppo: la chiave del suo titolo e le chiavi delle sue righe,
/// nell'ordine in cui si leggono.
type Subgroup = (&'static str, &'static [&'static str]);

/// Il gruppo, e i suoi sottogruppi nell'ordine del pannello.
pub(super) const SUBGROUPS: &[(&str, &[Subgroup])] = &[
    (
        C_GROUP_APPEARANCE,
        &[
            (
                C_SUB_APPEARANCE_THEME,
                &[
                    APPEARANCE_THEME,
                    APPEARANCE_THEME_ID,
                    APPEARANCE_CONTRAST,
                    APPEARANCE_ACCENT,
                    APPEARANCE_CSS_SNIPPETS,
                ],
            ),
            (
                C_SUB_APPEARANCE_SPACE,
                &[
                    APPEARANCE_DENSITY,
                    // Subito dopo «Densità», come nel prototipo delle barre.
                    APPEARANCE_BARS,
                    CHROME_COMPACTNESS,
                    APPEARANCE_ZOOM,
                    APPEARANCE_MOTION,
                    APPEARANCE_FRAME_RATE,
                    APPEARANCE_RENDERING,
                ],
            ),
            (
                C_SUB_APPEARANCE_TEXT,
                &[
                    APPEARANCE_FONT,
                    APPEARANCE_FONT_UI,
                    APPEARANCE_FONT_MONO,
                    APPEARANCE_BODY,
                    APPEARANCE_LINE_HEIGHT,
                    APPEARANCE_MEASURE,
                ],
            ),
            (
                C_SUB_APPEARANCE_DOCUMENTS,
                &[APPEARANCE_CONTENT_LOOK, APPEARANCE_DIAGRAM_STYLE],
            ),
        ],
    ),
    (
        C_GROUP_EDITOR,
        &[
            (
                C_SUB_EDITOR_WRITING,
                &[
                    EDITOR_DEFAULT_MODE,
                    EDITOR_LIVE_REVEAL,
                    EDITOR_BLOCKS,
                    EDITOR_LIVE_GUIDE,
                    EDITOR_SMART_LISTS,
                    EDITOR_CLOSE_BRACKETS,
                    EDITOR_TYPOGRAPHY,
                    EDITOR_SPELLCHECK,
                    EDITOR_PASTE_HTML,
                    EDITOR_INDENT,
                    EDITOR_TAB_FOCUS,
                    EDITOR_STRICT_LINE_BREAKS,
                    EDITOR_RTL,
                    EDITOR_VIM,
                ],
            ),
            (
                C_SUB_EDITOR_CURSOR,
                &[
                    EDITOR_CURSOR_BLINK,
                    EDITOR_SOFT_CURSOR,
                    EDITOR_TYPEWRITER,
                    EDITOR_LINE_WRAP,
                    EDITOR_LINE_NUMBERS,
                    EDITOR_FOLD_GUTTER,
                    EDITOR_INDENT_GUIDES,
                ],
            ),
            (
                C_SUB_EDITOR_BARS,
                &[
                    EDITOR_TOOLBAR,
                    EDITOR_MINIBAR,
                    EDITOR_PROPERTIES,
                    EDITOR_HINTS,
                    EDITOR_SLASH,
                    EDITOR_SLASH_HIDDEN,
                    EDITOR_SLASH_SECTIONS,
                ],
            ),
            (
                C_SUB_EDITOR_LINKS,
                &[EDITOR_LINK_CLICK, EDITOR_PREVIEW_MODIFIER],
            ),
            (
                C_SUB_EDITOR_MATH,
                &[EDITOR_MATH_SOURCE, EDITOR_MATH_DOLLAR, EDITOR_MATH_HELP],
            ),
            (
                C_SUB_EDITOR_GRID,
                &[EDITOR_GRID_COPY_MARK, EDITOR_GRID_SELECTION_SPEED],
            ),
            (C_SUB_EDITOR_DOCUMENTS, &[EDITOR_RICH_COMMENT_MARGIN]),
        ],
    ),
    (
        C_GROUP_FILES,
        &[
            (
                C_SUB_FILES_NEW,
                &[
                    NEW_NOTE_FOLDER,
                    NEW_NOTE_EXTENSION,
                    ATTACHMENT_FOLDER,
                    FILES_PEOPLE_FOLDER,
                    FILES_TYPES_FOLDER,
                ],
            ),
            (C_SUB_FILES_STARTUP, &[FILES_STARTUP, FILES_STARTUP_NOTE]),
            (
                C_SUB_FILES_LINKS,
                &[FILES_LINK_STYLE, FILES_LINK_FORMAT, URI_ALLOWED],
            ),
            (C_SUB_FILES_TRASH, &[FILES_TRASH, FILES_CONFIRM_TRASH]),
            (
                C_SUB_FILES_LIST,
                &[
                    FILES_AUTO_REVEAL,
                    fub_kernel::ignore::EXCLUDED_FOLDERS,
                    fub_kernel::ignore::SHOW_HIDDEN,
                    FILES_LEGACY_FOLDER_PAGES,
                    FILES_TREE_SHOW_ANNOTATIONS,
                ],
            ),
        ],
    ),
];

/// Mette le righe dei gruppi della tabella sotto il loro titolo, e nell'ordine
/// della tabella.
///
/// L'ordine cambia **solo fra i posti che quelle righe già occupano**: una riga che la tabella non nomina resta dov'era, e così ogni riga
/// degli altri gruppi. Il pannello raggruppa per prima apparizione, quindi
/// l'elenco che ne esce disegna i sottogruppi nell'ordine scritto qui sopra.
pub(super) fn subgrouped(mut settings: Vec<SettingSpec>) -> Vec<SettingSpec> {
    // Per chiave e non per gruppo: le righe di File dichiarate da `fub-kernel`
    // hanno la chiave di gruppo loro («files.group»), e il pannello le unisce
    // a quelle di core perché il titolo detto è lo stesso. Le chiavi sono
    // uniche, quindi la chiave basta a dire il posto.
    for (_, subgroups) in SUBGROUPS {
        let place = |key: &str| {
            subgroups
                .iter()
                .enumerate()
                .find_map(|(rank, (title, keys))| {
                    keys.iter()
                        .position(|k| *k == key)
                        .map(|at| (rank, at, *title))
                })
        };
        let slots: Vec<usize> = (0..settings.len())
            .filter(|&i| place(&settings[i].key).is_some())
            .collect();
        let mut moved: Vec<((usize, usize), SettingSpec)> = slots
            .iter()
            .map(|&i| {
                let (rank, at, title) = place(&settings[i].key).unwrap_or((0, 0, ""));
                let spec = settings[i].clone().subgrouped(Text::key(title));
                ((rank, at), spec)
            })
            .collect();
        moved.sort_by_key(|(order, _)| *order);
        for (slot, (_, spec)) in slots.into_iter().zip(moved) {
            settings[slot] = spec;
        }
    }
    settings
}

/// I titoli in italiano.
pub(super) fn subgroups_it(it: StringCatalog) -> StringCatalog {
    it.with(C_SUB_APPEARANCE_THEME, "Tema e colori")
        .with(C_SUB_APPEARANCE_SPACE, "Spazio e movimento")
        .with(C_SUB_APPEARANCE_TEXT, "Testo")
        .with(C_SUB_APPEARANCE_DOCUMENTS, "Documenti e diagrammi")
        .with(C_SUB_EDITOR_WRITING, "Scrittura")
        .with(C_SUB_EDITOR_CURSOR, "Cursore e righe")
        .with(C_SUB_EDITOR_BARS, "Barre e menu")
        .with(C_SUB_EDITOR_LINKS, "Link")
        .with(C_SUB_EDITOR_MATH, "Formule")
        .with(C_SUB_EDITOR_GRID, "Fogli di calcolo")
        .with(C_SUB_EDITOR_DOCUMENTS, "Documenti")
        .with(C_SUB_FILES_NEW, "Note nuove e allegati")
        .with(C_SUB_FILES_STARTUP, "Avvio")
        .with(C_SUB_FILES_LINKS, "Link")
        .with(C_SUB_FILES_TRASH, "Cestino")
        .with(C_SUB_FILES_LIST, "Elenco dei file")
}

/// I titoli in inglese.
pub(super) fn subgroups_en(en: StringCatalog) -> StringCatalog {
    en.with(C_SUB_APPEARANCE_THEME, "Theme and colours")
        .with(C_SUB_APPEARANCE_SPACE, "Space and motion")
        .with(C_SUB_APPEARANCE_TEXT, "Text")
        .with(C_SUB_APPEARANCE_DOCUMENTS, "Documents and diagrams")
        .with(C_SUB_EDITOR_WRITING, "Writing")
        .with(C_SUB_EDITOR_CURSOR, "Cursor and lines")
        .with(C_SUB_EDITOR_BARS, "Bars and menus")
        .with(C_SUB_EDITOR_LINKS, "Links")
        .with(C_SUB_EDITOR_MATH, "Formulas")
        .with(C_SUB_EDITOR_GRID, "Spreadsheets")
        .with(C_SUB_EDITOR_DOCUMENTS, "Documents")
        .with(C_SUB_FILES_NEW, "New notes and attachments")
        .with(C_SUB_FILES_STARTUP, "Startup")
        .with(C_SUB_FILES_LINKS, "Links")
        .with(C_SUB_FILES_TRASH, "Trash")
        .with(C_SUB_FILES_LIST, "File list")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Il titolo del gruppo di `spec` com'è detto in italiano: il pannello
    /// raggruppa per quello, e File ha due chiavi di gruppo con lo stesso nome.
    fn group_said(spec: &SettingSpec) -> String {
        let catalogs = [core_catalog_assembled(), fub_kernel::ignore::catalog()].concat();
        let locale = fub_abi::locale::Locale {
            language: "it".to_string(),
            ..fub_abi::locale::Locale::default()
        };
        fub_abi::text::Strings::new(&catalogs, "it", &locale).render(&spec.group)
    }

    /// Il titolo detto di un gruppo della tabella.
    fn title_said(group: &str) -> String {
        let spec = SettingSpec::new("x", Text::key("x"), SettingKind::Toggle { default: false })
            .grouped(Text::key(group));
        group_said(&spec)
    }

    /// Le righe che il sistema in prova dichiara: la resa (`appearance.rendering`)
    /// c'è solo dove c'è WebKitGTK, e altrove la tabella la nomina senza che
    /// esista.
    fn on_this_system(key: &str) -> bool {
        cfg!(target_os = "linux") || key != APPEARANCE_RENDERING
    }

    /// Ogni riga di Aspetto, Editor e File sta sotto un titolo, e ogni chiave
    /// della tabella è una riga vera del suo gruppo: una riga nuova che nessuno
    /// mette sotto un titolo fa rosso qui, non finisce in testa al gruppo.
    #[test]
    fn ogni_riga_dei_gruppi_lunghi_ha_il_suo_titolo() {
        let settings = core_settings();
        for (group, subgroups) in SUBGROUPS {
            let title = title_said(group);
            for spec in settings.iter().filter(|s| group_said(s) == title) {
                assert!(
                    !spec.subgroup.is_empty(),
                    "{} nel gruppo {group} non ha un sottogruppo",
                    spec.key
                );
            }
            for (_, keys) in *subgroups {
                for key in keys.iter().filter(|key| on_this_system(key)) {
                    assert!(
                        settings
                            .iter()
                            .any(|s| s.key == *key && group_said(s) == title),
                        "{key} della tabella non è una riga di {group}"
                    );
                }
            }
        }
    }

    /// I sottogruppi si leggono nell'ordine della tabella: ognuno compare in un
    /// blocco solo, senza righe di un altro titolo in mezzo.
    #[test]
    fn i_sottogruppi_stanno_in_fila_nell_ordine_della_tabella() {
        let settings = core_settings();
        for (group, subgroups) in SUBGROUPS {
            let title = title_said(group);
            let mut seen: Vec<Text> = Vec::new();
            for spec in settings.iter().filter(|s| group_said(s) == title) {
                if seen.last() != Some(&spec.subgroup) {
                    assert!(
                        !seen.contains(&spec.subgroup),
                        "{} spezza il sottogruppo in due",
                        spec.key
                    );
                    seen.push(spec.subgroup.clone());
                }
            }
            let want: Vec<Text> = subgroups.iter().map(|(t, _)| Text::key(*t)).collect();
            assert_eq!(seen, want, "ordine dei sottogruppi di {group}");
        }
    }

    /// Le righe degli altri gruppi non prendono un titolo.
    #[test]
    fn gli_altri_gruppi_restano_senza_titoli() {
        let ours: Vec<String> = SUBGROUPS.iter().map(|(g, _)| title_said(g)).collect();
        for spec in core_settings() {
            if !ours.contains(&group_said(&spec)) {
                assert!(spec.subgroup.is_empty(), "{} ha un sottogruppo", spec.key);
            }
        }
    }

    /// Ogni titolo ha la sua frase in italiano e in inglese.
    #[test]
    fn ogni_titolo_ha_le_sue_lingue() {
        let it = subgroups_it(StringCatalog::new("it"));
        let en = subgroups_en(StringCatalog::new("en"));
        for (_, subgroups) in SUBGROUPS {
            for (title, _) in *subgroups {
                assert!(it.entries.contains_key(*title), "{title} senza italiano");
                assert!(en.entries.contains_key(*title), "{title} senza inglese");
            }
        }
    }
}
