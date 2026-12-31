//! I tag: la forma canonica del nome, la gerarchia, e **dove comincia e finisce
//! un `#tag` in un testo**.
//!
//! La forma canonica è [`canonical_tag`](crate::model::canonical_tag) e sta nel
//! modello da prima (decisione 0003), dove la chiedono anche i parser; qui c'è
//! l'altra metà, che è la sola cosa che un tag "sa fare" oltre a chiamarsi in un
//! modo: contenerne altri.
//!
//! # Perché il riconoscimento è salito qui (§4.4)
//!
//! [`scan_tags`] stava in `fub_sdk::scan`, cioè nel **toolkit di chi parsa**, e
//! l'argomento per cui non doveva starci era già scritto tre righe più giù, nel
//! doc di `parse_wikilink_inner`: *la grammatica di `Page#Heading^block|Alias`
//! descrive i campi di `LinkTarget::Wiki`, quindi è una regola di ciò che il
//! contratto dichiara — come `canonical_tag` — e non del toolkit di chi lo usa.*
//! Vale identico per il `#tag`, che descrive i campi di [`Tag`]: finché la
//! regola stava nell'SDK, due provider potevano legittimamente rispondere due
//! cose diverse sulla stessa riga, e il vault avrebbe avuto due idee di quali
//! tag contiene — la stessa specie di difetto della 0107 e della riparazione
//! `568874c`, un gradino più a monte.
//!
//! E c'è il motivo che l'ha resa urgente: la §4.4. Una superficie di scrittura
//! non ha il parser e riconosce i tag per conto suo mentre si scrive; se la
//! regola non è **una**, ciò che si vede scrivendo e ciò che viene indicizzato
//! dicono due cose diverse sullo stesso testo. Adesso è una, e la gemella
//! TypeScript è legata a questa dalla fixture di `rules_mirror.rs`.

use crate::model::{Frontmatter, Span, Tag};

/// I tag che una nota dichiara nel frontmatter, sotto la chiave `tags`.
///
/// La chiave è quella che il contratto tipizza già come
/// [`PropertyType::Tags`](crate::model::PropertyType::Tags). Il valore è un
/// elenco di stringhe o una stringa sola, dove virgole e spazi separano i tag;
/// il `#` iniziale è facoltativo. Ciò che non è una stringa si ignora: non è un
/// tag, e indovinarlo sarebbe inventare un nome. Un nome vale come tag alle
/// stesse condizioni di [`scan_tags`]: solo caratteri di tag, e non tutto
/// cifre ASCII — `tags: [1990]` non è un tag nel frontmatter come `#1990` non
/// lo è nel testo.
pub fn frontmatter_tags(frontmatter: &Frontmatter) -> Vec<String> {
    let mut out = Vec::new();
    let mut push = |raw: &str| {
        for piece in raw.split(|c: char| c == ',' || c.is_whitespace()) {
            let name = piece.trim_start_matches('#');
            if !name.is_empty()
                && name.chars().all(is_tag_char)
                && !name.chars().all(|c| c.is_ascii_digit())
            {
                out.push(name.to_string());
            }
        }
    };
    match frontmatter.0.get("tags") {
        Some(serde_json::Value::String(s)) => push(s),
        Some(serde_json::Value::Array(items)) => {
            for item in items {
                if let serde_json::Value::String(s) = item {
                    push(s);
                }
            }
        }
        _ => {}
    }
    out
}

/// Un nome scritto altrove («Lista spesa») come tag: ogni tratto di caratteri
/// che un tag non ha diventa un solo `-`, e ai bordi cade. `None` se non
/// resta un tag. Chi importa lo usa per non spezzare un'etichetta in più tag.
pub fn tag_from_name(raw: &str) -> Option<String> {
    let mut name = String::new();
    let mut gap = false;
    for c in raw.trim_start_matches(['#', ' ']).chars() {
        if !is_tag_char(c) {
            gap = true;
            continue;
        }
        if gap && c != '-' && !name.is_empty() && !name.ends_with('-') {
            name.push('-');
        }
        gap = false;
        name.push(c);
    }
    (!name.is_empty() && !name.chars().all(|c| c.is_ascii_digit())).then_some(name)
}

/// `progetto/casa` sta sotto `progetto`?
///
/// La `/` è il separatore di gerarchia, e la regola è **prefisso più
/// separatore**: `progetto` prende `progetto/casa` e non prende `progettone`.
/// Entrambe le stringhe sono attese in forma canonica
/// ([`canonical_tag`](crate::model::canonical_tag)) — la chiedono in due, il
/// predicato del linguaggio (`Tag { descendants }`) e il conteggio, e chiedendo
/// la stessa cosa devono ottenere la stessa risposta.
///
/// Un tag non sta sotto sé stesso: `is_sub_tag("a", "a")` è falso. Chi vuole
/// «`a` e i suoi discendenti» scrive `key == ancestor || is_sub_tag(key,
/// ancestor)`, che è la forma in cui la domanda si pone davvero.
pub fn is_sub_tag(key: &str, ancestor: &str) -> bool {
    key.strip_prefix(ancestor)
        .is_some_and(|rest| rest.starts_with('/'))
}

/// Estrae i `#tag` da un frammento di **testo semplice** (il chiamante deve già
/// aver escluso code span, code block e frontmatter).
///
/// Regole in stile Obsidian: un tag è `#` seguito da lettere/cifre/`_`/`-`/`/`,
/// deve contenere almeno un carattere non numerico, e il `#` non deve seguire
/// un carattere alfanumerico (per non catturare `foo#bar`). Gli offset degli
/// [`Span`] sono relativi all'inizio di `text` e sono **byte**, come ogni span
/// del modello.
///
/// Le tre condizioni sono tre decisioni, e conviene dirle nella forma in cui
/// qualcuno le riscriverebbe sbagliate:
///
/// - **prima del `#`**: il divieto è «carattere alfanumerico», non «non è uno
///   spazio». `a.#tag`, `(#tag`, `"#tag` e `_#tag` sono tag; `a#b` no. Una
///   regola che pretendesse spazio o inizio riga sarebbe più stretta, e ne
///   perderebbe quattro casi su cinque scritti da un umano;
/// - **dentro il nome**: `char::is_alphanumeric()` più `_ - /`. I **segni
///   combinanti** (`\p{M}`) non sono alfanumerici, quindi un `é` scritto
///   decomposto (NFD) chiude il tag sull'accento: è un fatto, non un'opinione, e
///   dev'essere lo stesso fatto sulle due superfici o `#Café` diventa due tag
///   a seconda di chi guarda;
/// - **tutto cifre non è un tag**: e sono le cifre **ASCII**, non `\p{N}`.
///   `#123` non è un tag, `#١٢٣` lo è.
pub fn scan_tags(text: &str) -> Vec<Tag> {
    let bytes = text.as_bytes();
    let mut tags = Vec::new();
    let mut the = 0;
    while the < bytes.len() {
        if bytes[the] != b'#' {
            the += 1;
            continue;
        }
        // Il '#' non deve seguire un carattere alfanumerico.
        if the > 0 {
            let prev = text[..the].chars().next_back();
            if prev.map(|c| c.is_alphanumeric()).unwrap_or(false) {
                the += 1;
                continue;
            }
        }
        // Consuma i caratteri del nome del tag.
        let name_start = the + 1;
        let mut j = name_start;
        while j < text.len() {
            let c = text[j..].chars().next().unwrap();
            if is_tag_char(c) {
                j += c.len_utf8();
            } else {
                break;
            }
        }
        let name = &text[name_start..j];
        if !name.is_empty() && !name.chars().all(|c| c.is_ascii_digit()) {
            tags.push(Tag {
                name: name.to_string(),
                span: Span::new(the, j),
            });
        }
        the = j.max(the + 1);
    }
    tags
}

fn is_tag_char(c: char) -> bool {
    c.is_alphanumeric() || matches!(c, '_' | '-' | '/')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn frontmatter_tags_accept_lists_strings_and_hashes() {
        let fm = |v: serde_json::Value| {
            Frontmatter(serde_json::from_value(serde_json::json!({ "tags": v })).unwrap())
        };
        assert_eq!(
            frontmatter_tags(&fm(serde_json::json!([
                "progetto",
                "#area/lavoro",
                3,
                ["x"],
                "1990",
                "a.b",
                "città"
            ]))),
            vec!["progetto", "area/lavoro", "città"]
        );
        assert_eq!(
            frontmatter_tags(&fm(serde_json::json!("a, #b c"))),
            vec!["a", "b", "c"]
        );
        assert!(frontmatter_tags(&fm(serde_json::json!(null))).is_empty());
        assert!(frontmatter_tags(&Frontmatter::default()).is_empty());
    }

    fn names(text: &str) -> Vec<String> {
        scan_tags(text).into_iter().map(|t| t.name).collect()
    }

    #[test]
    fn un_nome_con_spazi_diventa_un_tag_solo() {
        for (raw, tag) in [
            ("Lista spesa", Some("Lista-spesa")),
            (" casa & giardino! ", Some("casa-giardino")),
            ("lavoro/clienti", Some("lavoro/clienti")),
            ("a - b", Some("a-b")),
            ("#già", Some("già")),
            ("2024", None),
            ("!?", None),
        ] {
            assert_eq!(tag_from_name(raw).as_deref(), tag, "{raw}");
        }
    }

    #[test]
    fn extracts_simple_and_nested_tags() {
        assert_eq!(
            names("ciao #progetto e #area/lavoro"),
            vec!["progetto", "area/lavoro"]
        );
    }

    #[test]
    fn ignores_numeric_and_mid_word_hash() {
        assert_eq!(names("issue #123 e colore #fff ok"), vec!["fff"]);
        assert_eq!(names("a#b non e' un tag"), Vec::<String>::new());
    }

    #[test]
    fn tag_span_includes_hash() {
        let tags = scan_tags("x #foo");
        assert_eq!(tags[0].span, Span::new(2, 6));
    }

    /// I tre confini che una seconda implementazione sbaglia per primi, e che
    /// la §4.4 ha misurato divergenti fra il modello e la live preview.
    #[test]
    fn the_three_boundaries_that_a_second_implementation_fails() {
        // 1. Prima del `#`: alfanumerico, non «spazio».
        assert_eq!(names("vedi.#tag"), vec!["tag"]);
        assert_eq!(names("_#tag"), vec!["tag"]);
        assert_eq!(names("a#b"), Vec::<String>::new());
        // 2. Un segno combinante non è alfanumerico: il tag finisce lì.
        assert_eq!(names("#Cafe\u{301}"), vec!["Cafe"]);
        assert_eq!(names("#Caf\u{e9}"), vec!["Café"]);
        // 3. «Tutto cifre» sono le cifre ASCII.
        assert_eq!(names("#123"), Vec::<String>::new());
        assert_eq!(names("#\u{661}\u{662}\u{663}"), vec!["١٢٣"]);
    }

    #[test]
    fn the_separator_is_what_makes_a_child() {
        assert!(is_sub_tag("progetto/casa", "progetto"));
        assert!(is_sub_tag("progetto/casa/cucina", "progetto"));
        // Un prefisso di caratteri non è un prefisso di gerarchia.
        assert!(!is_sub_tag("progettone", "progetto"));
        // Nessuno è discendente di sé stesso.
        assert!(!is_sub_tag("progetto", "progetto"));
    }
}
