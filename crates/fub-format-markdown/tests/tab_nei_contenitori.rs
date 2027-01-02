//! Un tab vale fino a quattro colonne ed è un byte solo: dentro una voce, una
//! citazione o una nota, gli span devono nominare lo stesso testo che si legge
//! scrivendo quattro spazi.

use fub_abi::format::{FormatProvider, ParseContext};
use fub_format_markdown::MarkdownProvider;
use serde_json::Value;

/// Ogni span del modello, con la strada che lo porta e il testo che affetta.
fn spans(source: &str) -> Vec<(String, String)> {
    let model = MarkdownProvider::new()
        .parse(&source.into(), &ParseContext::obsidian("nota.md"))
        .expect("il markdown parsa");
    let mut out = Vec::new();
    collect(&serde_json::to_value(&model).unwrap(), source, "", &mut out);
    out
}

fn collect(value: &Value, source: &str, path: &str, out: &mut Vec<(String, String)>) {
    match value {
        Value::Array(items) => items.iter().for_each(|v| collect(v, source, path, out)),
        Value::Object(fields) => {
            for (key, v) in fields {
                let edge = |name: &str| v[name].as_u64().map(|n| n as usize);
                if let (Some(start), Some(end)) = (edge("start"), edge("end")) {
                    let kind = value["type"].as_str().or(value["kind"].as_str());
                    let text = source.get(start..end).unwrap_or("<fuori>");
                    out.push((format!("{path}/{}.{key}", kind.unwrap_or("")), text.into()));
                } else {
                    collect(v, source, key, out);
                }
            }
        }
        _ => {}
    }
}

/// I testi degli span di un genere.
fn named(source: &str, kind: &str) -> Vec<String> {
    let suffix = format!("/{kind}.span");
    spans(source)
        .into_iter()
        .filter(|(path, _)| path.ends_with(&suffix))
        .map(|(_, text)| text)
        .collect()
}

#[test]
fn a_tab_and_four_spaces_name_the_same_text() {
    let heads = ["- alfa", "10. alfa", "- [ ] alfa", "[^1]: nota"];
    let rows = [
        "",
        "fine",
        "\tcodice **g** [[x]]",
        "\t[r]: x.md",
        "\t<div>x</div>",
        "\t<!-- c -->",
        "\t- figlio",
        "\t> cita",
        "\t|a|b|",
        "\t|-|-|",
        "\t===",
        "\ttesto ^id",
        "\t$$",
        "\t![[i.png]]",
    ];
    for head in heads {
        for a in rows {
            for b in rows {
                for c in rows {
                    let tabs = format!("{head}\n{a}\n{b}\n{c}\n\n");
                    let mut with_tabs = spans(&tabs);
                    for (_, text) in &mut with_tabs {
                        *text = text.replace('\t', "    ");
                    }
                    assert_eq!(with_tabs, spans(&tabs.replace('\t', "    ")), "{tabs:?}");
                }
            }
        }
    }
}

#[test]
fn the_text_after_a_definition_is_whole() {
    for source in [
        "- alfa\n\n\t[r]: x.md\n\tcodice [[y]]\n",
        "- [r]: x.md\n\tcodice [[y]]\n",
        "> - [ ] alfa\n>\n>\t  [r]: x.md\n>\t  codice [[y]]\n",
        "- [r]: x.md\ncodice [[y]]\n",
        "- [r]: x.md\n  2. codice [[y]]\n",
    ] {
        let paragraphs = named(source, "paragraph");
        let text = paragraphs.last().unwrap();
        assert!(text.ends_with("codice [[y]]"), "{source:?} → {text:?}");
        assert!(!text.starts_with([' ', '\t', 'o']), "{source:?} → {text:?}");
        assert!(
            spans(source).iter().any(|(_, text)| text == "[[y]]"),
            "{source:?} → {:?}",
            spans(source)
        );
    }
}

#[test]
fn an_underlined_title_keeps_the_definition_above_it() {
    let source = "[r]: x.md\nTitolo [[y]]\n===\n";
    assert_eq!(named(source, "reference_definition"), ["[r]: x.md"]);
    assert_eq!(named(source, "heading"), ["Titolo [[y]]\n==="]);
    assert!(spans(source).iter().any(|(_, text)| text == "[[y]]"));
}

#[test]
fn html_ends_with_its_line() {
    let source = "- alfa\n\n\t<div>x</div>\n\nz\n";
    assert_eq!(named(source, "list"), ["- alfa\n\n\t<div>x</div>"]);
}

#[test]
fn an_indented_table_keeps_its_last_row() {
    let source = "- alfa\n    |a|b|\n    |-|-|\n    |c|[[d]]|\n\nz\n";
    assert_eq!(named(source, "table"), ["|a|b|\n    |-|-|\n    |c|[[d]]|"]);
    assert_eq!(
        named(source, "list"),
        ["- alfa\n    |a|b|\n    |-|-|\n    |c|[[d]]|"]
    );
    assert!(spans(source).iter().any(|(_, text)| text == "[[d]]"));
}

#[test]
fn a_formula_on_two_rows_ends_where_it_closes() {
    let source = "- alfa\nuno $a\n    b$ [[k]]\n";
    let all = spans(source);
    assert!(all.iter().any(|(_, text)| text == "$a\n    b$"), "{all:?}");
}
