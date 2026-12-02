//! **Dove finisce una cartella**, e cosa vuol dire starci dentro.
//!
//! Nel kernel una cartella non esiste come oggetto: esistono i `DocId`, che
//! sono path, e una cartella è il **prefisso** che li accomuna. «Sta dentro
//! questa cartella?» è quindi una domanda su due stringhe, e chi la fa — un
//! filtro, un abbonamento, un'esportazione — se la scriveva da solo, in tre
//! copie diverse che si contraddicevano (difetto 0141).
//!
//! Qui la risposta è una, in due regole:
//!
//! - **gli slash ai due capi non contano**: `Progetti`, `Progetti/`,
//!   `/Progetti/` sono la stessa cartella;
//! - **il confronto è per segmento, non per prefisso**: `Progetti-vecchi` non
//!   sta dentro `Progetti`, e la radice (la cartella vuota) contiene tutto.
//!
//! Non decide chi *compone* un id dentro una cartella né chi *rifiuta* una
//! cartella scritta male: sono altre due domande, dichiarate accanto alle loro
//! righe in `crates/fub-abi/tests/a_named_rule_is_declared/regole.rs`.

/// La cartella nella forma su cui si confronta: senza gli slash di cortesia.
///
/// Chi **compone** un path la usa per lo stesso motivo per cui la usa chi
/// confronta — comporre dentro una cartella e poi interrogarla devono parlare
/// della stessa cartella.
pub fn normalized(folder: &str) -> &str {
    folder.trim_matches('/')
}

/// La cartella che contiene questo path, qualunque cosa il path nomini: un file
/// o **un'altra cartella**. `""` per chi sta nella radice.
pub fn parent(path: &str) -> &str {
    path.rsplit_once('/').map(|(dir, _)| dir).unwrap_or("")
}

/// `own` — la cartella di ciò che si sta valutando — sta in `folder`?
///
/// Con `discendenti`, anche in una sua discendente a qualunque profondità; e la
/// radice con `discendenti` è tutto il vault.
///
/// L'argomento è `own` e non il documento perché **la stessa domanda si fa su
/// due cose diverse**: per un file `own` è la cartella che lo contiene, per una
/// cartella è la sua genitrice — e da lì in poi le regole sono le stesse,
/// radice compresa. Con due funzioni sarebbero due, e divergerebbero sul caso
/// che nessuno prova.
pub fn within(folder: &str, own: &str, descendants: bool) -> bool {
    let folder = normalized(folder);
    let own = normalized(own);
    if !descendants {
        return own == folder;
    }
    folder.is_empty()
        || own == folder
        || own.strip_prefix(folder).is_some_and(|r| r.starts_with('/'))
}

/// Questo path sta dentro questa cartella, a qualunque profondità?
///
/// È [`within`] posta su ciò che è contenuto invece che sulla sua cartella, ed
/// è la forma che serve a chi ha in mano un `DocId`. Una cartella non sta
/// dentro sé stessa: `contains("Progetti", "Progetti")` è falso, perché la
/// domanda è «questo *documento* sta lì», e la genitrice di `Progetti` è la
/// radice.
pub fn contains(folder: &str, path: &str) -> bool {
    within(folder, parent(path), true)
}

/// Una cartella dichiarata (quella degli allegati, quella delle nuove note),
/// letta per una nota.
///
/// Una cartella che comincia con `./` è relativa alla cartella della nota, come
/// in Obsidian: `./` è la cartella stessa, `./allegati` una sua sottocartella.
/// Ogni altra è una cartella del vault, uguale per tutte le note. `""` è la
/// radice, e per chi non ha una nota in mano (`source` vuoto) `./` è la
/// radice.
pub fn for_note(declared: &str, source: &str) -> String {
    let declared = declared.trim();
    let relative = if declared == "." {
        Some("")
    } else {
        declared.strip_prefix("./")
    };
    let Some(rest) = relative else {
        return normalized(declared).to_owned();
    };
    let own = parent(source);
    let rest = normalized(rest);
    match (own.is_empty(), rest.is_empty()) {
        (true, _) => rest.to_owned(),
        (false, true) => own.to_owned(),
        (false, false) => format!("{own}/{rest}"),
    }
}

/// Le cartelle delle giornaliere di serie, una per lingua dell'interfaccia.
/// La prima è quella di sempre (`Daily`) e vale per ogni lingua che qui non
/// ha un nome suo.
pub const DAILY_FOLDERS: [(&str, &str); 2] = [("en", "Daily"), ("it", "Giornaliere")];

/// La cartella delle giornaliere (`daily.folder`).
///
/// `written` è il valore dell'impostazione, già convalidato da chi lo legge
/// (vuoto se non scritto o illeggibile). Un valore scritto vince sempre.
/// Vuoto vuol dire «di serie», e il di serie non sposta mai un diario che
/// c'è: la prima delle [`DAILY_FOLDERS`] che contiene già delle note
/// (`has_notes`) resta la cartella, in qualunque lingua. Così chi aveva le
/// giornaliere in `Daily` prima che il nome seguisse la lingua non si ritrova
/// una seconda cartella, e chi cambia lingua non spezza il suo diario. In un
/// vault senza diario il nome segue la lingua (`language`, la sola base:
/// `it`, `en`).
pub fn daily(written: &str, language: &str, has_notes: impl Fn(&str) -> bool) -> String {
    let written = normalized(written.trim());
    if !written.is_empty() {
        return written.to_owned();
    }
    if let Some((_, name)) = DAILY_FOLDERS.iter().find(|(_, name)| has_notes(name)) {
        return (*name).to_owned();
    }
    DAILY_FOLDERS
        .iter()
        .find(|(lang, _)| *lang == language)
        .unwrap_or(&DAILY_FOLDERS[0])
        .1
        .to_owned()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_daily_folder_follows_the_language_but_never_moves_a_diary() {
        let none = |_: &str| false;
        assert_eq!(daily("", "it", none), "Giornaliere");
        assert_eq!(daily("", "en", none), "Daily");
        assert_eq!(daily("", "de", none), "Daily", "una lingua senza nome suo");
        assert_eq!(
            daily("", "it", |f| f == "Daily"),
            "Daily",
            "il diario di prima resta"
        );
        assert_eq!(daily("", "en", |f| f == "Giornaliere"), "Giornaliere");
        assert_eq!(
            daily("", "it", |_| true),
            "Daily",
            "la cartella di sempre per prima"
        );
        assert_eq!(
            daily("/Diario/", "it", |f| f == "Daily"),
            "Diario",
            "lo scritto vince"
        );
        assert_eq!(daily("Daily", "it", none), "Daily");
    }

    #[test]
    fn the_three_ways_to_write_the_same_folder_filter_alike() {
        for folder in ["Progetti", "Progetti/", "/Progetti", "/Progetti/"] {
            assert!(
                contains(folder, "Progetti/Alpha.md"),
                "\"{folder}\" is the same folder as \"Progetti\""
            );
            assert!(
                within(folder, "Progetti/2026", true),
                "\"{folder}\" contains its descendants"
            );
            assert!(within(folder, "Progetti", false), "\"{folder}\" is itself");
        }
    }

    #[test]
    fn the_boundary_is_segment_level_not_prefix() {
        assert!(!contains("Progetti", "Progetti-vecchi/Alpha.md"));
        assert!(!contains("Progetti", "Progetti"));
        assert!(!within("Progetti", "Progetti/2026", false));
        assert!(contains("Progetti/2026", "Progetti/2026/Alpha.md"));
        assert!(!contains("Progetti/2026", "Progetti/2027/Alpha.md"));
    }

    #[test]
    fn the_root_is_the_entire_vault_and_has_three_written_forms() {
        for root in ["", "/", "//"] {
            assert!(contains(root, "Alpha.md"));
            assert!(contains(root, "Progetti/2026/Alpha.md"));
            assert!(within(root, "", false), "the root is itself");
            assert!(!within(root, "Progetti", false));
        }
    }

    #[test]
    fn an_attachment_folder_with_a_dot_follows_the_note() {
        assert_eq!(for_note("attachments", "Progetti/Alpha.md"), "attachments");
        assert_eq!(for_note("/attachments/", "Alpha.md"), "attachments");
        assert_eq!(for_note("./", "Progetti/Alpha.md"), "Progetti");
        assert_eq!(for_note(".", "Progetti/Alpha.md"), "Progetti");
        assert_eq!(
            for_note("./img", "Progetti/2026/Alpha.md"),
            "Progetti/2026/img"
        );
        assert_eq!(for_note("./img/", "Alpha.md"), "img");
        assert_eq!(for_note("./", "Alpha.md"), "");
    }

    #[test]
    fn the_parent_of_something_at_root_is_root() {
        assert_eq!(parent("Alpha.md"), "");
        assert_eq!(parent("Progetti/Alpha.md"), "Progetti");
        assert_eq!(parent("Progetti/2026/Alpha.md"), "Progetti/2026");
    }
}
