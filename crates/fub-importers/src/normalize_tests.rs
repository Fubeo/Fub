use super::*;
use crate::prose::growth;
use fub_abi::format::{FormatProvider, ParseContext};
use serde_json::Value;

fn parse(text: &str) -> DocumentModel {
    fub_format_markdown::MarkdownProvider::new()
        .parse(&text.into(), &ParseContext::obsidian("a.md"))
        .unwrap()
}

fn normalize(source: &str) -> Option<String> {
    normalize_source(source, &parse(source))
}

fn convert(source: &str) -> Option<String> {
    convert_legacy_source(source, &parse(source))
}

/// Ciò che il parser legge, senza le posizioni.
fn meaning(text: &str) -> Value {
    fn strip(value: &mut Value) {
        match value {
            Value::Object(map) => {
                map.remove("span");
                map.remove("marker");
                map.remove("source_hash");
                map.values_mut().for_each(strip);
            }
            Value::Array(items) => items.iter_mut().for_each(strip),
            _ => {}
        }
    }
    let mut value = serde_json::to_value(parse(text)).unwrap();
    strip(&mut value);
    value
}

#[test]
fn normalizzare_tiene_a_capo_voluti_e_codice() {
    for (source, expected) in [
        // L'a-capo voluto resta, lo spazio perso no.
        ("uno  \ndue \t\ntre\t \n", Some("uno  \ndue\ntre\n")),
        ("Testo\t^d \n", Some("Testo\t^d\n")),
        ("- voce\t^id \n", Some("- voce\t^id\n")),
        ("uno   \r\ndue\r\n", Some("uno   \ndue\n")),
        // Tutto ciò che è codice, byte per byte.
        ("```\nx \n\t\n```\n", None),
        ("a\n\n    x \n     \n    y\t\n", None),
        ("- a\n\n  ~~~\n  x \n  ~~~\n", None),
        ("a `b \nc` d\n", None),
        (
            "```\r\nx \r\n```\r\nb \r\n",
            Some("```\r\nx \r\n```\r\nb\n"),
        ),
        // Un codice che va a capo in un termine: il parser ne dà un tratto corto.
        (
            "``r \r\ns`` \r\n\u{c} \r\n: def \r\n",
            Some("``r \r\ns`` \r\n\u{c} \r\n: def\n"),
        ),
        ("<pre>\nx \n</pre>\n", None),
        ("- [ ] \n", None),
        ("- [/] \n", None),
        ("   \n", Some("\n")),
        ("- a \n> b\t\n", Some("- a\n> b\n")),
        ("a \r\n---\r\nb\r\n", Some("a\n---\nb\n")),
        ("| a |\n|---|\n| b | \n", Some("| a |\n|---|\n| b |\n")),
        // Il seguito rientrato di una nota a piè di pagina resta suo.
        ("[^1]: n\r\n\r\n\ty\r\n", Some("[^1]: n\n\n\ty\n")),
    ] {
        assert_eq!(normalize(source).as_deref(), expected, "{source:?}");
        if let Some(expected) = expected {
            assert_eq!(meaning(source), meaning(expected), "{source:?}");
        }
        let settled = expected.unwrap_or(source);
        assert_eq!(normalize(settled), None, "{settled:?}");
    }
}

#[test]
fn normalizzare_non_tocca_cio_che_cambierebbe() {
    for source in [
        // Un blocco di testo nel frontmatter.
        "---\na: |\n  x \n  y\t\n---\nb\n",
        // Senza lo spazio la barra manderebbe a capo.
        "a\\ \nb\n",
        // La riga vuota di una voce senza testo.
        "-\n  \n    x\n",
        "- \n  \n  - d\n",
        "\u{feff}```\nx \n```\n",
        "| `b \nc` d\n",
        "a\n| `b \nc` d\n",
        "[^1]: n\n<b>\na \n",
        "$$\na \nb\n$$\n",
        "a <b \nc=\"x \ny\"> d\n",
        "a\n- \n",
        // Un codice mai chiuso arriva in fondo, righe vuote comprese.
        "```\n  \n",
        // Con le righe di Windows il parser cerca il `---` che chiude in fondo
        // alla nota: qui ne resterebbe uno, dentro al codice.
        "---\r\na: 1\r\n---\r\n```\r\n---\r\n```\r\n",
        "[^1]: n \n  \n    x \n",
        // Un codice mai chiuso dentro una voce: il parser ne dà solo l'inizio.
        "- ```\r\n  x \r\n\r\n",
        "<![CDATA[ \r\n>\r\n[r]: u \r\n",
    ] {
        assert_eq!(normalize(source), None, "{source:?}");
    }
}

const X: &str = "bear://x-callback-url/open-note?id=1";

#[test]
fn un_link_di_un_altra_app_tiene_l_indirizzo_e_prende_un_segno() {
    for (source, expected) in [
        ("vedi [N]($)\n", "vedi [N]($) [bear-link]\n"),
        ("[N]($ \"t\")(nota)\n", "[N]($ \"t\") [bear-link] (nota)\n"),
        ("[N](<$>), e\n", "[N](<$>) [bear-link], e\n"),
        ("[$]($)\n", "[$]($) [bear-link]\n"),
        ("vedi <$>.\n", "vedi <$> [bear-link].\n"),
        ("(vedi $).  \nb\n", "(vedi $ [bear-link]).  \nb\n"),
        ("[[$|N]]\n", "[[$|N]] [bear-link]\n"),
        ("<a href=\"$\">N</a>\n", "<a href=\"$\">N</a> [bear-link]\n"),
        ("**$** `$` $\n", "**$ [bear-link]** `$` $ [bear-link]\n"),
        ("$\\\nb\n", "$ [bear-link]\\\nb\n"),
        (
            "| a |\n|---|\n| x\t$ |\n",
            "| a |\n|---|\n| x\t$ [bear-link] |\n",
        ),
        ("x\t#tag [N]($)\n", "x\t#tag [N]($) [bear-link]\n"),
        ("| a |\n|---|\n| $ |\n", "| a |\n|---|\n| $ [bear-link] |\n"),
    ] {
        let source = source.replace('$', X);
        let expected = expected.replace('$', X);
        assert_eq!(convert(&source).as_deref(), Some(expected.as_str()));
        assert_eq!(convert(&expected), None, "{expected:?}");
    }
    assert_eq!(
        convert("craftdocs://open?blockId=1\n").as_deref(),
        Some("craftdocs://open?blockId=1 [craft-link]\n")
    );
}

/// Anche dopo una tabulazione il segno va dopo il link intero, mai dentro
/// l'indirizzo.
#[test]
fn dopo_una_tabulazione_l_indirizzo_resta_intero() {
    for address in [X, "craftdocs://open?blockId=1"] {
        for before in [
            "x\t",
            "1.\t",
            "a\tb\t",
            "- a \t",
            "\t- ",
            "- a\n\t- ",
            "-\t",
        ] {
            for link in [
                "[N]($)",
                "[N]($ \"t\")",
                "<$>",
                "[[$|n]]",
                "$",
                "<a href=\"$\">N</a>",
            ] {
                let link = link.replace('$', address);
                for after in ["", " e", "\nb"] {
                    let source = format!("{before}{link}{after}\n");
                    let mark = legacy_mark(address).unwrap();
                    match convert(&source) {
                        Some(next) => {
                            assert_eq!(next, format!("{before}{link} {mark}{after}\n"));
                        }
                        // Un codice rientrato, o un tag che non si riconosce.
                        None => assert!(before == "\t- " || link.starts_with("<a "), "{source:?}"),
                    }
                }
            }
        }
    }
}

/// Un link a pagina su più righe non sposta le posizioni di ciò che segue.
#[test]
fn dopo_un_link_a_capo_il_segno_va_al_posto_giusto() {
    assert_eq!(
        convert("[[g\nh]]\n<bear://x>\n").as_deref(),
        Some("[[g\nh]]\n<bear://x> [bear-link]\n")
    );
}

#[test]
fn codice_frontmatter_e_definizioni_non_prendono_il_segno() {
    for source in [
        "`bear://x` e\n\n```\nbear://x\n```\n\n    bear://x\n",
        "---\nurl: bear://x\n---\n\ntesto\n",
        "[a][1]\n\n[1]: bear://x\n",
        "<div>\nbear://x\n</div>\n",
        r"[a](https://e.it/?u=bear://x)",
        "- [id]: bear://x\n\n[id]\n",
        "1. [id]: bear://x\n\n[id]\n",
        "* * [id]: bear://x\n\n[id]\n",
        "[id]:\nbear://x\n\n[id]\n",
        "\u{feff}```\nbear://x\n```\n",
        "a | `b\n|c bear://x` d\n",
        "<i t=\"`\"> `bear://x`\n",
        "a <!-- bear://x --> b\n",
        // La quadra del segno chiuderebbe quella aperta, e nascerebbe un link.
        "[i \nbear://x \n[[g \n]]>\n",
        // Il testo di un titolo è l'indirizzo con cui altre note lo citano.
        "# bear://x\n",
        // Qui il segno sarebbe un link.
        "[bear-link]: u\n\nbear://x\n",
        "[ Bear-LINK ]: u\n\nbear://x\n",
        // Il segno di kelvin per il parser è una `k`.
        "[bear-lin\u{212a}]: u\n\nbear://x\n",
    ] {
        assert_eq!(convert(source), None, "{source:?}");
    }
}

/// Numeri a caso sempre uguali.
struct Dice(u64);

impl Dice {
    fn roll(&mut self, sides: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        (self.0 >> 11) as usize % sides
    }

    /// Le righe di una nota, ognuna con la sua fine di riga.
    fn lines(&mut self) -> Vec<String> {
        let end = ["\n", "\n", "\n", "\r\n", "\r"][self.roll(5)];
        let head = ["", "", "", "", "\u{feff}", "---\na: |\n  x \n  y\t\n---\n"][self.roll(6)];
        let mut lines = vec![head.replace('\n', end)];
        for _ in 0..1 + self.roll(6) {
            lines.push(format!("{}{end}", PIECES[self.roll(PIECES.len())]));
        }
        lines
    }
}

/// Prova `check` su tante note a caso: rende `None` se la nota non cambia, e se
/// cambia dice se va bene. Una che non va si riduce alle righe che bastano.
fn on_random_notes(mut make: impl FnMut() -> Vec<String>, check: impl Fn(&str) -> Option<bool>) {
    let wrong = |lines: &[String]| check(&lines.concat()) == Some(false);
    let mut changed = 0;
    let mut bad = std::collections::BTreeSet::new();
    // Di più a mano, con `FUB_CASI`.
    let cases = std::env::var("FUB_CASI").map_or(20_000, |n| n.parse().unwrap());
    for _ in 0..cases {
        let mut lines = make();
        match check(&lines.concat()) {
            None => continue,
            Some(true) => changed += 1,
            Some(false) => {
                let mut at = 0;
                while at < lines.len() {
                    let gone = lines.remove(at);
                    if !wrong(&lines) {
                        lines.insert(at, gone);
                        at += 1;
                    }
                }
                bad.insert((lines.concat().len(), lines.concat()));
            }
        }
    }
    let shown: Vec<_> = bad.iter().take(40).map(|(_, text)| text).collect();
    assert!(bad.is_empty(), "{} note cambiate: {shown:#?}", bad.len());
    assert!(changed > cases / 5, "solo {changed} su {cases} cambiate");
}

#[rustfmt::skip]
const PIECES: &[&str] = &[
    "a ", "b\t", "", "  ", "    x ", "\ty ", "```", "```` ", "~~~", "  ``` ", "      z ", "- a ",
    "- ", "-", "1. b ", "2) c ", "  - d ", "> e ", ">", "> ```", "> - f ", "- > g ", "- ``` ",
    "-\t``` ", "   ```", "<div>", "</div> ", "<!-- ", "--> ", "<pre> ", "</pre>", "<?", "?> ",
    "<!A", "<![CDATA[ ", "]]>", "<b>", "<b c='", "`p ", "q` ", "``r ", "s`` ", "---", "--- ",
    "===", "* * *", "| t | u ", "|--|--| ", "v | w ", "# h ", "[r]: u ", "[^1]: n ", "+     k ",
    "- \t- m ", "10. o ", "\\` j ", "a \\", "a\\ ", "$$", "</script> ", "a  ", "a  \t",
    "<a href=\"`\"> i ", ">\t\tl ", "%%", "%% c ", "- [ ] ", "- [x] t ", "- [/] ", "> [!note] ",
    "> [!note]- T ", ": def ", "term ", "a $b ", "c$ d ", "==e ", "f== ", "[[g ", "h]] ",
    "[i ", "j](u ", "'v ", "w') ", "a ^id ", "^id ", "[^1] ", "*k ", "l* ", "| ", "a: 1 ", "= ",
    "x\ta ", "1.\ta ", "a\tb\ta ", "- a \ta ", "\t- a ", "n\t^id ", "- n\t^id ", "n\t#tag ",
    "{.c} ", "::: ", "<br> ", "&nbsp; ", "#tag ", "\u{a0}", "\u{c} ", "* ", "_ ", "a\u{a0} ",
];

/// Quello che il parser legge dopo è quello che leggeva prima, e una seconda
/// volta non c'è più niente da togliere.
#[test]
fn normalizzare_non_cambia_cio_che_il_parser_legge() {
    let mut dice = Dice(0x9e37_79b9_7f4a_7c15);
    on_random_notes(
        || dice.lines(),
        |text| {
            let next = normalize(text)?;
            // Con le righe di Windows certe posizioni del parser sono corte: ciò
            // che si è lasciato stare si può sistemare al secondo giro.
            let again = normalize(&next);
            Some(
                meaning(&next) == meaning(text)
                    && again.is_none_or(|again| {
                        text.contains("\r\n") && meaning(&again) == meaning(text)
                    }),
            )
        },
    );
}

/// Toglie da `next` i segni che la conversione ha aggiunto, e soltanto quelli:
/// `None` se per il resto non è `source` byte per byte.
fn without_new_marks(source: &str, next: &str) -> Option<String> {
    let (mut from, mut rest) = (source, next);
    let mut out = String::new();
    while !rest.is_empty() {
        let mark = [" [bear-link]", " [craft-link]"]
            .into_iter()
            .find(|mark| rest.starts_with(mark) && !from.starts_with(mark));
        if let Some(mark) = mark {
            rest = &rest[mark.len()..];
            // Lo spazio che separa il segno da ciò che ne farebbe un link.
            if from.starts_with(['(', '[', ':']) {
                rest = rest.strip_prefix(' ')?;
            }
            continue;
        }
        let c = rest.chars().next()?;
        from = from.strip_prefix(c)?;
        rest = &rest[c.len_utf8()..];
        out.push(c);
    }
    from.is_empty().then_some(out)
}

#[test]
fn il_confronto_dei_segni_e_byte_per_byte() {
    for (source, next, same) in [
        ("a", "a [bear-link]", true),
        ("a(b", "a [craft-link] (b", true),
        ("a  b", "a [bear-link]  b", true),
        ("a  b", "a [bear-link] b", false),
        ("a(b", "a [bear-link](b", false),
        ("a b", "ab", false),
        ("a", "a ", false),
    ] {
        assert_eq!(without_new_marks(source, next).is_some(), same, "{next:?}");
    }
}

/// Tolti i segni, la nota è quella di prima byte per byte; coi segni, il parser
/// vi legge le stesse cose; e un secondo giro non ne aggiunge altri.
#[test]
fn i_segni_non_cambiano_cio_che_il_parser_legge() {
    /// Il modello senza i segni, col testo in un pezzo solo.
    fn unmarked(value: &mut Value) {
        fn clean(text: &str) -> String {
            // Nel testo di una riga sola non si distingue lo spazio che separa il
            // segno da quello che c'era: si toglie da tutt'e due le parti. I byte
            // li guarda `without_new_marks`.
            let mut text = text.to_owned();
            for (from, to) in [
                (" [bear-link]", ""),
                (" [craft-link]", ""),
                (" (", "("),
                (" [", "["),
                (" :", ":"),
            ] {
                text = text.replace(from, to);
            }
            text
        }
        match value {
            Value::String(text) => *text = clean(text),
            Value::Object(map) => map.values_mut().for_each(unmarked),
            Value::Array(items) => {
                let mut whole: Vec<Value> = Vec::new();
                for item in items.drain(..) {
                    match whole.last_mut() {
                        Some(last) if last["kind"] == "text" && item["kind"] == "text" => {
                            let joined = format!(
                                "{}{}",
                                last["value"].as_str().unwrap_or(""),
                                item["value"].as_str().unwrap_or("")
                            );
                            last["value"] = joined.into();
                        }
                        _ => whole.push(item),
                    }
                }
                whole.iter_mut().for_each(unmarked);
                whole.retain(|item| item["kind"] != "text" || item["value"] != "");
                *items = whole;
            }
            _ => {}
        }
    }
    let mut dice = Dice(0x2545_f491_4f6c_dd1d);
    let mut make = || {
        let mut lines = dice.lines();
        for line in &mut lines {
            let written: String = line
                .chars()
                .map(|c| match c {
                    'a' | 'b' | 'e' | 'k' | 'u' | 'x' if dice.roll(3) > 0 => {
                        ["bear://k", "bear://k", "craftdocs://k"][dice.roll(3)].into()
                    }
                    c => c.to_string(),
                })
                .collect();
            *line = written;
        }
        lines
    };
    on_random_notes(&mut make, |text| {
        let next = convert(text)?;
        let (mut before, mut after) = (meaning(text), meaning(&next));
        unmarked(&mut before);
        unmarked(&mut after);
        Some(
            after == before && without_new_marks(text, &next).is_some() && convert(&next).is_none(),
        )
    });
}

/// Quattro volte il testo costa quattro volte tanto, non sedici.
#[test]
fn il_costo_cresce_con_la_lunghezza() {
    for piece in [
        "\\`",
        "[ ",
        "[[a ",
        "bear://x)))",
        ")",
        "bear://x ",
        "a \n",
        "- a \n",
        "`bear://x` ",
        "*bear://x* ",
        "bear://x$a$ ",
        "<a href=\"bear://x\">",
        "[a](bear://x) ",
        "\tbear://x ",
        "\t[a](bear://x) ",
        "[bear://x](bear://x)\n\t",
    ] {
        let work = |n: usize| {
            let text = format!("bear://x{}", piece.repeat(n));
            let model = parse(&text);
            (text, model)
        };
        let (small, large) = (work(2_000), work(8_000));
        let grows = growth(1, |n| {
            let (text, model) = if n == 1 { &small } else { &large };
            std::hint::black_box(normalize_source(text, model));
            std::hint::black_box(convert_legacy_source(text, model));
        });
        assert!(grows < 10.0, "{piece:?}: {grows:.1} volte");
    }
}

/// Senza sapere che cosa c'è scritto non si tocca, e l'esito la nomina.
#[test]
fn una_nota_senza_modello_resta_com_e() {
    let mut host = fub_sdk::testing::MemoryHost::new().with_document("a.md", "a \n");
    let outcome = ImportCommands
        .invoke(
            IMPORT_NORMALIZE,
            serde_json::json!({}),
            InvokeMode::Apply,
            &mut host,
        )
        .unwrap();
    let partial = outcome.partial.expect("manca la nota che non si è letta");
    assert_eq!(partial.failures.len(), 1);
}

#[test]
fn le_copie_si_riconoscono_da_cio_che_distingue_la_sorgente() {
    let page = |fields: &str| format!("---\nsource_file: notion\n{fields}---\n\ntesto\n");
    let mut host = fub_sdk::testing::MemoryHost::new()
        .with_document("a.md", &page("source_id: uno\n"))
        .with_document("b.md", &page("source_id: due\n"))
        .with_document("copia.md", &page("source_id: uno\n"))
        .with_document("c.md", &page(""))
        .with_document("d.md", &page(""))
        // Due note di uno stesso file JSON: ne condividono l'impronta.
        .with_document("prima.md", &page("source_sha: abc\nsource_entry: 1\n"))
        .with_document("seconda.md", &page("source_sha: abc\nsource_entry: 2\n"));
    let mut copies = |args: Value| {
        let outcome = ImportCommands
            .invoke(IMPORT_DEDUPE, args, InvokeMode::DryRun, &mut host)
            .unwrap();
        let CommandEffect::Plan(plan) = outcome.effect else {
            panic!("un piano")
        };
        plan.docs
    };
    assert_eq!(copies(serde_json::json!({})), vec![DocId::new("copia.md")]);
    // La stessa nota detta due volte non è una copia di sé stessa.
    assert!(copies(serde_json::json!({ "docs": ["a.md", "a.md"] })).is_empty());
}

#[test]
fn un_comando_che_non_c_e_lo_dice_anche_con_argomenti() {
    let error = ImportCommands
        .invoke(
            "import.inventato",
            serde_json::json!({ "docs": ["a.md"] }),
            InvokeMode::Apply,
            &mut fub_sdk::testing::MemoryHost::new(),
        )
        .unwrap_err();
    assert!(matches!(error, PluginError::UnknownCommand(_)), "{error:?}");
}

#[test]
fn una_nota_nominata_due_volte_si_sistema_una_volta() {
    let docs = serde_json::json!({ "docs": ["a.md", "a.md"] });
    for (command, source) in [
        (IMPORT_NORMALIZE, "a \n"),
        (IMPORT_CONVERT_LEGACY, "[a](bear://x)\n"),
    ] {
        let mut host = fub_sdk::testing::MemoryHost::new()
            .with_document("a.md", source)
            .with_model("a.md", parse(source));
        let plan = ImportCommands
            .invoke(command, docs.clone(), InvokeMode::DryRun, &mut host)
            .unwrap();
        let CommandEffect::Plan(plan) = plan.effect else {
            panic!("un piano")
        };
        assert_eq!(plan.edits.len(), 1, "{command}");
    }
}
