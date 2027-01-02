use super::*;

/// Le proprietà di `source` come le legge lo YAML vero.
fn real(source: &str) -> Map {
    let (block, _) = bounds(source).unwrap_or_else(|| panic!("nessun frontmatter: {source:?}"));
    read(&source[block.start..closing(source, &block)])
        .unwrap_or_else(|why| panic!("{why}: {source:?}"))
        .unwrap_or_else(|| panic!("non è un elenco di proprietà: {source:?}"))
}

/// Una proprietà da sola, fino all'a capo della sua ultima riga: in un blocco
/// `|` fa parte del valore.
fn read_alone(rows: &str) -> Result<Map, String> {
    match serde_yaml_ng::from_str(rows) {
        Ok(serde_json::Value::Object(map)) => Ok(map),
        other => Err(format!("{other:?}")),
    }
}

/// Le righe di ogni proprietà, prese da sole, danno quella proprietà e solo
/// quella: è ciò che chi la cambia o la toglie deve sapere.
fn agrees_with_yaml(source: &str) {
    let map = real(source);
    let (block, _) = bounds(source).unwrap();
    let found = entries(source, &block).unwrap_or_else(|| panic!("non letto: {source:?}"));
    let names: Vec<_> = found.iter().map(|e| e.key.name.clone().unwrap()).collect();
    let keys: Vec<_> = map.keys().cloned().collect();
    assert_eq!(names, keys, "{source:?}");
    for entry in &found {
        let eol = entry.end + source[entry.end..].find('\n').unwrap() + 1;
        let alone = read_alone(&source[entry.key.line..eol])
            .unwrap_or_else(|why| panic!("{why}: {entry:?} in {source:?}"));
        let name = entry.key.name.as_ref().unwrap();
        assert_eq!(alone.len(), 1, "{entry:?} in {source:?}");
        assert_eq!(alone.get(name), map.get(name), "{entry:?} in {source:?}");
        if let Some(comment) = &entry.comment {
            assert!(source[comment.clone()].starts_with('#'), "{source:?}");
        }
    }
}

/// Le chiavi e i valori che lo YAML sa scrivere, ognuno accanto a ognuno, con
/// commenti e righe vuote in mezzo, a capo dei due tipi e con il BOM.
#[test]
fn the_lines_of_a_property_are_those_the_yaml_parser_reads() {
    const KEYS: &[&str] = &[
        "titolo",
        "l'autore",
        "dell'",
        "\"fra: virgolette\"",
        "'un''apostrofo: qui'",
        "due parole",
        "a#b",
        "a:b",
        "con \"virgolette\" dentro",
        "a[0]",
        "-meno",
        "è",
    ];
    const VALUES: &[&str] = &[
        "",
        " testo",
        " l'albero",
        " l'albero # nota",
        " 'dell''altro: no'",
        " \"una \\\" e # e: b\"",
        " \"su più\n  righe: qui\n\n  # testo\"",
        " \"su più\nrighe: in colonna 0\n# testo\"",
        " 'su più\n  righe: l''altra'",
        " nudo che\n  continua # nota",
        "\n- a\n- nome: X\n  altro: Y\n- 'l''x'",
        "\n- nome: X\n# in mezzo\n- nome: Y",
        "\n  - a\n\n  - b # nota",
        "\n- - a\n  - b\n- c",
        "\n  dentro: 1\n  l'altra: 2",
        " |\n  uno\n  ---\n  # testo\n\n  chiave: no",
        " |\n  uno\n  # ultima",
        " >-\n  uno\n    due: tre\n  ...",
        " |2 # nota\n    rientrato\n  # testo",
        " [a, \"b, c\", 'd]', l'x] # nota",
        " [a,\n  b: c, # nota: qui\n  d]",
        " {a: 1, \"b: c\": [x, y]}",
        " [[Pagina]]",
        " \"[[Pagina|l'altra]]\"",
        " !!str 42",
        " &ancora valore",
        " http://esempio.test/a#b",
        " 2024-01-02",
        " null",
        " ~",
    ];
    const BETWEEN: &[&str] = &["\n", "\n# commento: l'altro\n", "\n\n  # rientrato\n\n"];
    let mut seen = 0;
    for (i, key) in KEYS.iter().enumerate() {
        for (j, value) in VALUES.iter().enumerate() {
            for between in BETWEEN {
                // Il vicino gira su tutte le altre forme.
                let next = VALUES[(j + i * 3 + 1) % VALUES.len()];
                let block = format!("{key}:{value}{between}vicina:{next}{between}fine: 1");
                let source = format!("---\n{block}\n---\nCorpo: l'x\n");
                agrees_with_yaml(&source);
                agrees_with_yaml(&source.replace('\n', "\r\n"));
                agrees_with_yaml(&format!("\u{feff}{source}"));
                seen += 3;
            }
        }
    }
    assert!(seen > 3000, "{seen}");
}

#[test]
fn a_string_that_does_not_close_is_not_guessed() {
    let source = "---\na: \"aperta\nb: 1\n---\n";
    let (block, _) = bounds(source).unwrap();
    assert_eq!(entries(source, &block), None);
}

#[test]
fn an_explicit_key_ends_the_property_before_it() {
    let source = "---\na: 1\n? [x, y]\n: z\nb: 2\n---\n";
    let (block, _) = bounds(source).unwrap();
    let found = entries(source, &block).unwrap();
    let names: Vec<_> = found.iter().map(|e| e.key.name.as_deref()).collect();
    assert_eq!(names, [Some("a"), None, Some("b")]);
    assert_eq!(&source[found[0].key.line..found[0].end], "a: 1");
}

/// Ciò che si scrive, chiave o valore, lo YAML lo rilegge uguale.
#[test]
fn what_is_written_reads_back_the_same() {
    for text in [
        "titolo",
        "l'x",
        "2024",
        "-1",
        ".5",
        ".nan",
        ".inf",
        "-",
        "null",
        "True",
        "~",
        "a: b",
        "a\nb",
        "a#b",
        "due parole",
        "è",
        "a\u{2028}b",
        "\u{85}",
        "\u{7f}",
        "\u{feff}x",
        "",
        "yes",
        "0x1f",
        "\u{0}",
        "=",
        "<<",
    ] {
        let value = serde_json::json!({ "x": [text] });
        let row = format!("{}: {}", written_key(text), written_value(&value));
        let map = read(&row)
            .unwrap_or_else(|why| panic!("{why}: {row:?}"))
            .unwrap();
        assert_eq!(map.get(text), Some(&value), "{row:?}");
    }
}

/// Per altri lettori YAML `yes` o `off` nudi sono sì e no: stanno fra
/// virgolette.
#[test]
fn a_key_that_another_reader_takes_for_a_bool_is_quoted() {
    for key in ["yes", "No", "ON", "off", "y", "N", "True", "null"] {
        assert_eq!(written_key(key), format!("\"{key}\""));
    }
    for key in ["yesterday", "note", "x"] {
        assert_eq!(written_key(key), key);
    }
}

/// Il blocco vuoto in testa vince su ogni `---` più sotto.
#[test]
fn an_empty_block_closes_at_once() {
    for (source, body) in [
        ("---\n---\nTesto\n---\n", "Testo\n---\n"),
        ("---\r\n---\r\nTesto\r\n---\r\n", "Testo\r\n---\r\n"),
        ("\u{feff}---\n---\n", ""),
        ("---\n---", ""),
        ("---\n\n---\nTesto\n", "Testo\n"),
    ] {
        let (block, at) = bounds(source).unwrap();
        assert!(source[block.clone()].trim().is_empty(), "{source:?}");
        assert!(
            source[closing(source, &block)..].starts_with("---"),
            "{source:?}"
        );
        assert_eq!(&source[at..], body, "{source:?}");
    }
    assert_eq!(bounds("---\n---x\n"), None);
}
