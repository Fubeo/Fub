use super::*;

fn ctx() -> RowContext {
    RowContext {
        props: BTreeMap::from([
            ("status".into(), BaseValue::Text("done".into())),
            ("rating".into(), BaseValue::Number(4.5)),
            (
                "tags".into(),
                BaseValue::List(vec![BaseValue::Text("a".into())]),
            ),
        ]),
        file: BTreeMap::from([("name".into(), BaseValue::Text("note.md".into()))]),
        container: BTreeMap::from([("folder".into(), BaseValue::Text("Projects".into()))]),
        formulas: BTreeMap::new(),
        now_ms: 0,
        linked: Arc::default(),
        linked_from: BTreeMap::new(),
    }
}

fn value_of(source: &str) -> BaseValue {
    let formula = Formula::parse(source).unwrap();
    formula.evaluate(&ctx(), &mut EvalBudget::new(MAX_FORMULA_STEPS))
}

#[test]
fn tipi_operatori_e_funzioni() {
    assert_eq!(value_of("1 + 2 * 3"), BaseValue::Number(7.0));
    assert_eq!(
        value_of("if(rating >= 4, \"top\", \"altro\")"),
        BaseValue::Text("top".into())
    );
    assert_eq!(value_of("tags.contains(\"a\")"), BaseValue::Bool(true));
    assert_eq!(value_of("status.upper()"), BaseValue::Text("DONE".into()));
    assert_eq!(
        value_of("1 / 0"),
        BaseValue::Error(FormulaErrorCode::DivZero)
    );
}
/// Una proprietà che manca non ferma il conto, scritta da sola o in un elenco.
#[test]
fn i_conti_saltano_i_vuoti_anche_dentro_un_elenco() {
    let cases = [
        ("sum(1, prop.manca)", BaseValue::Number(1.0)),
        ("sum([1, prop.manca])", BaseValue::Number(1.0)),
        ("sum([1, prop.manca], 2)", BaseValue::Number(3.0)),
        ("average([2, prop.manca, 4])", BaseValue::Number(3.0)),
        ("min([3, prop.manca])", BaseValue::Number(3.0)),
        ("max([-3, prop.manca])", BaseValue::Number(-3.0)),
        ("sum([prop.manca])", BaseValue::Empty),
        (
            "sum([1, status])",
            BaseValue::Error(FormulaErrorCode::Value),
        ),
    ];
    for (source, expected) in cases {
        assert_eq!(value_of(source), expected, "{source}");
    }
}

#[test]
fn funzioni_di_testo_numeri_date_e_file_alla_maniera_di_obsidian() {
    let day = "date('2026-10-19')";
    let cases = [
        (
            "title('hello wORLD of fub')",
            BaseValue::Text("Hello World Of Fub".into()),
        ),
        ("status.title()", BaseValue::Text("Done".into())),
        ("repeat('ab', 3)", BaseValue::Text("ababab".into())),
        ("matches('Fub 2026', 'b [0-9]+')", BaseValue::Bool(true)),
        ("matches('Fub', '^x')", BaseValue::Bool(false)),
        (
            "escapeHTML('<a href=\"x\">&</a>')",
            BaseValue::Text("&lt;a href=&quot;x&quot;&gt;&amp;&lt;/a&gt;".into()),
        ),
        ("toFixed(3.14159, 2)", BaseValue::Text("3.14".into())),
        ("toFixed(2, 0)", BaseValue::Text("2".into())),
        (
            &format!("format({day}, 'YYYY-MM-DD')"),
            BaseValue::Text("2026-10-19".into()),
        ),
        (
            &format!("format({day}, 'dddd D MMMM YY [at] HH:mm')"),
            BaseValue::Text("Monday 19 October 26 at 00:00".into()),
        ),
        (&format!("time({day})"), BaseValue::Text("00:00:00".into())),
        ("hasTag(prop.tags, 'a')", BaseValue::Bool(true)),
        ("hasTag(prop.tags, 'b', 'a')", BaseValue::Bool(true)),
        ("hasTag(prop.tags, 'b')", BaseValue::Bool(false)),
        ("hasTag(['a/b'], 'a')", BaseValue::Bool(true)),
        ("hasTag(['ab'], 'a')", BaseValue::Bool(false)),
        ("hasProperty('rating')", BaseValue::Bool(true)),
        ("hasProperty('assente')", BaseValue::Bool(false)),
        (
            "hasLink([link('B.md'), link('C')], 'C.md')",
            BaseValue::Bool(true),
        ),
        ("linksTo([link('B')], 'Z')", BaseValue::Bool(false)),
        (
            "inFolder(file('Projects/x/t.md'), 'Projects')",
            BaseValue::Bool(true),
        ),
        (
            "inFolder(file('Projectsx/t.md'), 'Projects')",
            BaseValue::Bool(false),
        ),
        (
            "asLink(file('a/b.md'), 'Ciao').target",
            BaseValue::Text("a/b.md".into()),
        ),
        (
            "asFile(link('a/b.md')).path",
            BaseValue::Text("a/b.md".into()),
        ),
        (
            "repeat('x', 1e9)",
            BaseValue::Error(FormulaErrorCode::Value),
        ),
        ("toFixed(1, 99)", BaseValue::Error(FormulaErrorCode::Value)),
        (
            "matches('a', '(')",
            BaseValue::Error(FormulaErrorCode::Value),
        ),
        (
            "format('non una data', 'YYYY')",
            BaseValue::Error(FormulaErrorCode::Value),
        ),
    ];
    for (source, expected) in cases {
        assert_eq!(value_of(source), expected, "{source}");
    }
}

/// `if` valuta la condizione e poi solo il ramo scelto: le guardie
/// difensive non cadono sull'errore del ramo scartato.
#[test]
fn if_valuta_solo_il_ramo_scelto() {
    let mut row = ctx();
    row.props.insert("totale".into(), BaseValue::Number(0.0));
    row.props
        .insert("completati".into(), BaseValue::Number(3.0));
    row.props
        .insert("x".into(), BaseValue::Text("testo".into()));
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    let div = BaseValue::Error(FormulaErrorCode::DivZero);
    let value = BaseValue::Error(FormulaErrorCode::Value);
    let cases = [
        // I quattro esempi dell'audit.
        (
            "if(totale > 0, completati / totale, 0)",
            BaseValue::Number(0.0),
        ),
        (
            "if(isEmpty(prezzo), 0, prezzo * 1.22)",
            BaseValue::Number(0.0),
        ),
        (
            "if(isEmpty(scadenza), \"—\", format(scadenza, \"YYYY-MM-DD\"))",
            BaseValue::Text("—".into()),
        ),
        (
            "if(isType(x, \"number\"), round(x, 2), 0)",
            BaseValue::Number(0.0),
        ),
        // Il ramo scelto si valuta davvero, errori compresi.
        ("if(completati > 0, completati / totale, 0)", div.clone()),
        ("if(false, 1 / 0, \"ok\")", BaseValue::Text("ok".into())),
        ("if(true, \"ok\", 1 / 0)", BaseValue::Text("ok".into())),
        // L'errore della condizione si propaga.
        ("if(1 / 0 > 1, 1, 2)", div),
        ("if(round('a', 2), 1, 2)", value.clone()),
        // L'arità resta controllata come prima.
        ("if(true, 1)", value.clone()),
        ("if(true, 1, 2, 3)", value),
    ];
    for (source, expected) in cases {
        assert_eq!(of(source), expected, "{source}");
    }
}

#[test]
fn filter_map_e_reduce_valutano_l_espressione_per_ogni_elemento() {
    let n = |x: f64| BaseValue::Number(x);
    assert_eq!(
        value_of("[1, 2, 3, 4].filter(value > 2)"),
        BaseValue::List(vec![n(3.0), n(4.0)])
    );
    assert_eq!(
        value_of("[1, 2, 3].map(value * 10 + index)"),
        BaseValue::List(vec![n(10.0), n(21.0), n(32.0)])
    );
    assert_eq!(value_of("[1, 2, 3].reduce(acc + value, 0)"), n(6.0));
    assert_eq!(value_of("reduce([], acc + value, 5)"), n(5.0));
    // `value` copre la proprietà solo dentro l'espressione.
    assert_eq!(
        value_of("[1].map(status)"),
        BaseValue::List(vec![BaseValue::Text("done".into())])
    );
    assert_eq!(
        value_of("'abc'.filter(value)"),
        BaseValue::Error(FormulaErrorCode::Value)
    );
    assert_eq!(
        value_of("[1, 2].map(value / 0)"),
        BaseValue::Error(FormulaErrorCode::DivZero)
    );
    assert_eq!(
        value_of("[1].reduce(acc + value)"),
        BaseValue::Error(FormulaErrorCode::Value)
    );
    // Una lista lunga si ferma al budget, non gira all'infinito.
    let formula = Formula::parse("[1, 2, 3].map(value)").unwrap();
    assert_eq!(
        formula.evaluate(&ctx(), &mut EvalBudget::new(4)),
        BaseValue::Error(FormulaErrorCode::Budget)
    );
}

#[test]
fn relative_dice_quanto_manca_o_e_passato() {
    let at = |delta_ms: i64| relative_time(delta_ms, 0);
    assert_eq!(at(10_000), "just now");
    assert_eq!(at(-3 * 60_000), "3 minutes ago");
    assert_eq!(at(60 * 60_000), "in 1 hour");
    assert_eq!(at(-3 * 86_400_000), "3 days ago");
    assert_eq!(at(400 * 86_400_000), "in 1 year");
}

#[test]
fn la_data_civile_regge_epoca_bisestili_e_prima_del_1970() {
    assert_eq!(civil_from_days(0), (1970, 1, 1));
    assert_eq!(civil_from_days(11_016), (2000, 2, 29));
    assert_eq!(civil_from_days(-1), (1969, 12, 31));
    assert_eq!(
        format_date(-1, "YYYY-MM-DD HH:mm:ss"),
        "1969-12-31 23:59:59"
    );
}

#[test]
fn frozen_list_object_link_tag_folder_matrix_and_typed_unknowns() {
    assert_eq!(
        value_of("slice('abcd', 1, 3)"),
        BaseValue::Text("bc".into())
    );
    assert_eq!(
        value_of("slice([1, 2, 3], 1)"),
        BaseValue::List(vec![BaseValue::Number(2.0), BaseValue::Number(3.0)])
    );
    let cases = [
        ("[3, 1, 3].unique().length", BaseValue::Number(2.0)),
        (
            "object('owner', 'Ada', 'score', 2).owner",
            BaseValue::Text("Ada".into()),
        ),
        (
            "object('status', true).has('status')",
            BaseValue::Bool(true),
        ),
        ("object('status', true).get('missing')", BaseValue::Empty),
        (
            "object('status', true).keys().first()",
            BaseValue::Text("status".into()),
        ),
        (
            "object('rating', 2).values().first()",
            BaseValue::Number(2.0),
        ),
        ("tags(prop.tags).contains('a')", BaseValue::Bool(true)),
        (
            "folder(file('Projects/task.md'))",
            BaseValue::Text("Projects".into()),
        ),
        (
            "folder(link('Projects/task.md'))",
            BaseValue::Text("Projects".into()),
        ),
        (
            "link('target.md', 'Label').target",
            BaseValue::Text("target.md".into()),
        ),
        ("container.folder", BaseValue::Text("Projects".into())),
        ("object('a')", BaseValue::Error(FormulaErrorCode::Value)),
        (
            "imaginary(prop.tags)",
            BaseValue::Error(FormulaErrorCode::Name),
        ),
    ];
    for (source, expected) in cases {
        assert_eq!(value_of(source), expected, "{source}");
    }
}

/// I100: dentro gli 8 KiB ammessi, ogni forma che scende di un livello
/// è un errore di parsing e non uno stack esaurito prima del valutatore.
/// Gira su un thread di 1,5 MiB, tre quarti di quello di un test o di un
/// worker di tokio: in debug la discesa più profonda deve starci con
/// margine, su ogni piattaforma (con la 1.95 su macOS, prima di
/// `parse_binary`, non ci stava nemmeno in 2 MiB).
#[test]
fn un_annidamento_ostile_e_un_errore_non_uno_stack_esaurito() {
    std::thread::Builder::new()
        .stack_size(3 * 512 * 1024)
        .spawn(annidamenti_ostili)
        .expect("il thread parte")
        .join()
        .expect("nessuno stack esaurito");
}

fn annidamenti_ostili() {
    let deep = MAX_FORMULA_BYTES / 2 - 1;
    let hostile = [
        format!("{}1{}", "(".repeat(deep), ")".repeat(deep)),
        format!("{}1{}", "[".repeat(deep), "]".repeat(deep)),
        format!("{}1", "-".repeat(deep * 2 - 1)),
        format!("{}1", "!".repeat(deep * 2 - 1)),
        vec!["1"; deep].join("+"),
        vec!["1"; deep / 2].join("||"),
        format!("status{}", ".x".repeat(deep - 4)),
        format!("{}1{}", "abs(".repeat(deep / 3), ")".repeat(deep / 3)),
    ];
    for source in hostile {
        assert!(source.len() <= MAX_FORMULA_BYTES, "{}", source.len());
        assert!(
            matches!(Formula::parse(&source), Err(EvalError::Parse(_))),
            "{}",
            &source[..16]
        );
    }
}

/// Il tetto del parser non restringe quello semantico: una formula al
/// limite del valutatore si legge e si valuta, e un livello oltre resta
/// il rifiuto del valutatore di sempre.
#[test]
fn il_tetto_del_parser_non_restringe_il_valutatore() {
    let at_limit = format!("{}1", "-".repeat(MAX_FORMULA_DEPTH));
    assert_eq!(value_of(&at_limit), BaseValue::Number(1.0));
    let parens = format!(
        "{}1{}",
        "(".repeat(MAX_PARSE_DEPTH - 1),
        ")".repeat(MAX_PARSE_DEPTH - 1)
    );
    assert_eq!(value_of(&parens), BaseValue::Number(1.0));
    let beyond = format!("{}1", "-".repeat(MAX_FORMULA_DEPTH + 1));
    assert_eq!(value_of(&beyond), BaseValue::Error(FormulaErrorCode::Parse));
}

#[test]
fn funzione_sconosciuta_e_un_errore_non_un_valore() {
    assert_eq!(
        value_of("pippo(status)"),
        BaseValue::Error(FormulaErrorCode::Name)
    );
    assert!(Formula::parse("status == ").is_err());
}

#[test]
fn budget_e_valori_mancanti() {
    let formula = Formula::parse("prop.manca + 1").unwrap();
    assert_eq!(
        formula.evaluate(&ctx(), &mut EvalBudget::new(MAX_FORMULA_STEPS)),
        BaseValue::Error(FormulaErrorCode::Value)
    );
    let mut budget = EvalBudget::new(1);
    let formula = Formula::parse("1 + 1 + 1 + 1").unwrap();
    assert_eq!(
        formula.evaluate(&ctx(), &mut budget),
        BaseValue::Error(FormulaErrorCode::Budget)
    );
}

fn link(target: &str) -> BaseValue {
    BaseValue::Link {
        target: target.into(),
        label: None,
    }
}

/// Una riga che lega quattro note, con un link rotto, uno a sé stessa e
/// due scritture della stessa nota.
fn rollup_ctx() -> RowContext {
    let note = |doc: &str, props: Vec<(&str, BaseValue)>| LinkedNote {
        doc: doc.into(),
        props: props
            .into_iter()
            .map(|(key, value)| (key.to_string(), value))
            .collect(),
    };
    let dune = note(
        "Libri/Dune.md",
        vec![
            ("pagine", BaseValue::Number(600.0)),
            ("uscita", BaseValue::Date(1_000)),
        ],
    );
    let mut ctx = ctx();
    ctx.props.insert(
        "libri".into(),
        BaseValue::List(vec![
            link("Dune"),
            link("Libri/Dune#Trama"),
            link("Fondazione"),
            link("Rotto"),
            link("Io"),
            BaseValue::Text("Solo testo".into()),
        ]),
    );
    ctx.props.insert("uno".into(), link("Fondazione"));
    ctx.linked = Arc::new(LinkedNotes::from([
        ("Dune".to_string(), dune.clone()),
        ("Libri/Dune".to_string(), dune),
        (
            "Fondazione".to_string(),
            note(
                "Libri/Fondazione.md",
                vec![
                    ("pagine", BaseValue::Number(250.0)),
                    ("uscita", BaseValue::Date(3_000)),
                    ("titolo", BaseValue::Text("Fondazione".into())),
                ],
            ),
        ),
        (
            "Io".to_string(),
            note(
                "Io.md",
                vec![
                    ("pagine", BaseValue::Empty),
                    ("libri", BaseValue::List(vec![link("Dune")])),
                ],
            ),
        ),
    ]));
    ctx
}

fn rollup_of(source: &str) -> BaseValue {
    Formula::parse(source)
        .unwrap()
        .evaluate(&rollup_ctx(), &mut EvalBudget::new(MAX_FORMULA_STEPS))
}

/// I cinque riepiloghi su una Relazione: il link rotto e la voce di testo
/// non contano, la stessa nota scritta due volte conta una, la nota che
/// lega sé stessa conta come le altre.
#[test]
fn il_riepilogo_di_una_relazione_legge_le_note_legate() {
    assert_eq!(
        rollup_of(r#"rollup(prop.libri, "count")"#),
        BaseValue::Number(3.0)
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "sum", "pagine")"#),
        BaseValue::Number(850.0)
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "average", "pagine")"#),
        BaseValue::Number(425.0)
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "min", "pagine")"#),
        BaseValue::Number(250.0)
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "max", "uscita")"#),
        BaseValue::Date(3_000)
    );
    // Un link solo è una relazione di uno.
    assert_eq!(
        rollup_of(r#"rollup(uno, "sum", "pagine")"#),
        BaseValue::Number(250.0)
    );
    // Nessuna nota legata, o nessun valore pieno: zero e vuoto.
    assert_eq!(
        rollup_of(r#"rollup(manca, "count")"#),
        BaseValue::Number(0.0)
    );
    assert_eq!(
        rollup_of(r#"rollup(manca, "sum", "pagine")"#),
        BaseValue::Empty
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "max", "assente")"#),
        BaseValue::Empty
    );
    // Un testo da sommare è un errore, non un numero inventato.
    assert_eq!(
        rollup_of(r#"rollup(libri, "sum", "titolo")"#),
        BaseValue::Error(FormulaErrorCode::Value)
    );
    // Un giro di relazioni: la proprietà legata è letta com'è, un livello
    // solo; contarla non scende nelle note di quella nota.
    assert_eq!(
        rollup_of(r#"rollup(libri, "sum", "libri")"#),
        BaseValue::Error(FormulaErrorCode::Value)
    );
    assert_eq!(
        rollup_of(r#"rollup(libri, "count") + 1"#),
        BaseValue::Number(4.0)
    );
}

/// Il piano sa prima di leggere una riga quali Relazioni risolvere e
/// quali proprietà chiedere; una chiamata che non lo dice non si legge.
#[test]
fn il_riepilogo_si_controlla_quando_la_formula_si_legge() {
    let formula =
        Formula::parse(r#"rollup(prop.libri, "sum", "pagine") + rollup(autori, "count")"#).unwrap();
    assert_eq!(formula.relation_deps, ["autori", "libri"]);
    assert_eq!(formula.linked_deps, ["pagine"]);
    assert_eq!(formula.prop_deps, ["autori", "libri"]);
    let plain = Formula::parse("prop.rating * 2").unwrap();
    assert!(plain.relation_deps.is_empty() && plain.linked_deps.is_empty());
    for broken in [
        r#"rollup(file.name, "count")"#,
        r#"rollup(formula.x, "count")"#,
        r#"rollup(libri, "median", "pagine")"#,
        r#"rollup(libri, prop.quale, "pagine")"#,
        r#"rollup(libri, "sum")"#,
        r#"rollup(libri, "sum", prop.pagine)"#,
        r#"rollup(libri, "sum", "")"#,
        r#"rollup(libri)"#,
        r#"rollup(libri, "sum", "pagine", "altro")"#,
        r#"if(true, rollup(libri, "media", "pagine"), 0)"#,
    ] {
        assert!(Formula::parse(broken).is_err(), "{broken}");
    }
}

fn lista_testi(items: &[&str]) -> BaseValue {
    let texts = items.iter().map(|s| BaseValue::Text(s.to_string()));
    BaseValue::List(texts.collect())
}

#[test]
fn display_lista_taglia_prima_di_un_carattere_multibyte() {
    let list = lista_testi(&["perché", "così"]);
    assert_eq!(list.display_capped(6), "perch");
}

#[test]
fn display_lista_rispetta_il_tetto_e_resta_prefisso_per_ogni_taglio() {
    let list = lista_testi(&["è", "日本", "🙂", "abc"]);
    let full = "è, 日本, 🙂, abc";
    for cap in 0..=40 {
        let out = list.display_capped(cap);
        assert!(out.len() <= cap, "cap={cap}: {out:?}");
        assert!(full.starts_with(out.as_str()), "cap={cap}: {out:?}");
    }
}

#[test]
fn display_lista_che_entra_nel_tetto_resta_intera() {
    let list = lista_testi(&["perché", "così"]);
    assert_eq!(list.display_capped(100), "perché, così");
}

#[test]
fn coda_inattesa_e_identificatori_unicode() {
    for broken in [r#"stato = "chiuso""#, "1 + 2 pippo"] {
        assert!(
            matches!(Formula::parse(broken), Err(EvalError::Parse(_))),
            "{broken}"
        );
    }
    assert_eq!(value_of("1 + 2   \t\n"), BaseValue::Number(3.0));

    let mut row = ctx();
    row.props
        .insert("città".into(), BaseValue::Text("Roma".into()));
    row.props
        .insert("trueà".into(), BaseValue::Text("ok".into()));
    row.formulas
        .insert("città".into(), BaseValue::Text("Milano".into()));
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };

    let prop_unicode = Formula::parse("prop.città").unwrap();
    assert_eq!(prop_unicode.prop_deps, ["città"]);
    assert_eq!(of("prop.città"), BaseValue::Text("Roma".into()));

    let bare_unicode = Formula::parse("città").unwrap();
    assert_eq!(bare_unicode.prop_deps, ["città"]);
    assert_eq!(of("città"), BaseValue::Text("Roma".into()));

    // Lo stesso nome con l'accento staccato si legge intero.
    let decomposed = Formula::parse("prop.citta\u{300}").unwrap();
    assert_eq!(decomposed.prop_deps, ["citta\u{300}"]);
    assert_eq!(of("trueà"), BaseValue::Text("ok".into()));
    assert_eq!(of("formula.città"), BaseValue::Text("Milano".into()));
    assert_eq!(
        of("object('città', 'Napoli').città"),
        BaseValue::Text("Napoli".into())
    );
}

#[test]
fn text_lista_multibyte_al_tetto_non_va_in_panico() {
    let BaseValue::Text(out) = value_of("text(['x', repeat('é', 131072)])") else {
        panic!("atteso testo");
    };
    assert_eq!(out.len(), MAX_TEXT_BYTES - 1);
    assert!(out.starts_with("x, é"));
    assert!(out.ends_with('é'));
}

#[test]
fn sort_ordina_valori_negativi_date_prima_del_1970_tipi_e_stabilita() {
    let n = BaseValue::Number;
    assert_eq!(
        value_of("[-1, -5, 3, -2].sort()"),
        BaseValue::List(vec![n(-5.0), n(-2.0), n(-1.0), n(3.0)])
    );
    assert_eq!(
        value_of(
            "[date('1969-12-31'), date('1960-01-01'), date('2026-01-01'), date('1965-06-15')].sort()"
        ),
        value_of("[date('1960-01-01'), date('1965-06-15'), date('1969-12-31'), date('2026-01-01')]")
    );
    assert_eq!(
        value_of("[duration('-1h'), duration('-2h'), duration('1h')].sort()"),
        value_of("[duration('-2h'), duration('-1h'), duration('1h')]")
    );
    assert_eq!(
        value_of("[empty, duration('1s'), 'a', 1, date('1970-01-01'), false].sort()"),
        value_of("[false, date('1970-01-01'), 1, 'a', duration('1s'), empty]")
    );
    assert_eq!(
        value_of("[link('b', 'x'), link('a', 'primo'), link('a', 'secondo')].sort()"),
        BaseValue::List(vec![
            BaseValue::Link {
                target: "a".into(),
                label: Some("primo".into()),
            },
            BaseValue::Link {
                target: "a".into(),
                label: Some("secondo".into()),
            },
            BaseValue::Link {
                target: "b".into(),
                label: Some("x".into()),
            },
        ])
    );
}

#[test]
fn errori_propagati_in_not_and_or_e_if_con_cortocircuito() {
    let mut row = ctx();
    row.formulas
        .insert("rotta".into(), BaseValue::Error(FormulaErrorCode::DivZero));
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    let div = BaseValue::Error(FormulaErrorCode::DivZero);
    for source in [
        "!formula.rotta",
        "formula.rotta || true",
        "formula.rotta && true",
        "formula.rotta && false",
        "false || formula.rotta",
        "true && formula.rotta",
        "if(formula.rotta, 1, 2)",
        "-formula.rotta",
        "+formula.rotta",
    ] {
        assert_eq!(of(source), div, "{source}");
    }
    assert_eq!(of("true || formula.rotta"), BaseValue::Bool(true));
    assert_eq!(of("false && formula.rotta"), BaseValue::Bool(false));
    assert_eq!(of("if(true, 1, formula.rotta)"), BaseValue::Number(1.0));
    assert_eq!(of("if(false, formula.rotta, 2)"), BaseValue::Number(2.0));
}

#[test]
fn date_rifiuta_giorni_inesistenti_e_fusi_malformati() {
    let bad = BaseValue::Error(FormulaErrorCode::Value);
    for source in [
        "date('2026-02-31')",
        "date('2026-02-29')",
        "date('1900-02-29')",
        "date('2026-04-31')",
        "date('2026-02-10T-5:00')",
        "date('2026-02-10T+05:00')",
        "date('2026-02-10T10:00-5:00')",
        "date('2026-02-10T10:00+25:00')",
        "date('2026-02-10T10:00+02:60')",
        "date('2026-02-10T10:00ZZ')",
        "date('2026-02-10T10:00+02:00Z')",
        "date('2026-02-10T10:00+-02:00')",
    ] {
        assert_eq!(value_of(source), bad, "{source}");
    }
    assert_eq!(
        value_of("format(date('2024-02-29'), 'YYYY-MM-DD')"),
        BaseValue::Text("2024-02-29".into())
    );
    assert_eq!(
        value_of("format(date('2000-02-29'), 'YYYY-MM-DD')"),
        BaseValue::Text("2000-02-29".into())
    );
    assert_eq!(
        value_of("format(date('2026-02-10T10:00+02:00'), 'YYYY-MM-DD HH:mm')"),
        BaseValue::Text("2026-02-10 08:00".into())
    );
    assert_eq!(
        value_of("format(date('2026-02-10T10:00-05:30'), 'YYYY-MM-DD HH:mm')"),
        BaseValue::Text("2026-02-10 15:30".into())
    );
    assert_eq!(
        value_of("format(date('2026-02-10T10:00:05Z'), 'YYYY-MM-DD HH:mm:ss')"),
        BaseValue::Text("2026-02-10 10:00:05".into())
    );
}

#[test]
fn date_limita_anno_a_quattro_cifre_e_durate_controllano_overflow() {
    let bad = BaseValue::Error(FormulaErrorCode::Value);
    for source in [
        "date('99999999999999-01-01')",
        "date('10000-01-01')",
        "date('-2026-01-01')",
        "date('2026-01-01') + duration('9223372036854775807')",
        "duration('9223372036854775807') + duration('1ms')",
        "date('1960-01-01') - duration('9223372036854775807')",
        "duration('9223372036854775807') - duration('-1ms')",
    ] {
        assert_eq!(value_of(source), bad, "{source}");
    }
    assert_eq!(
        value_of("format(date('9999-12-31'), 'YYYY-MM-DD')"),
        BaseValue::Text("9999-12-31".into())
    );
    assert_eq!(
        value_of("format(date('2026-01-01') + duration('2d'), 'YYYY-MM-DD')"),
        BaseValue::Text("2026-01-03".into())
    );
}

#[test]
fn accesso_a_campo_su_errore_propaga_errore_originale() {
    let mut row = ctx();
    row.formulas
        .insert("rotta".into(), BaseValue::Error(FormulaErrorCode::DivZero));
    row.formulas
        .insert("ciclo".into(), BaseValue::Error(FormulaErrorCode::Cycle));
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    assert_eq!(
        of("formula.rotta.year"),
        BaseValue::Error(FormulaErrorCode::DivZero)
    );
    assert_eq!(
        of("formula.rotta.year.month"),
        BaseValue::Error(FormulaErrorCode::DivZero)
    );
    assert_eq!(
        of("formula.ciclo.day"),
        BaseValue::Error(FormulaErrorCode::Cycle)
    );
}

#[test]
fn flat_rispetta_il_limite_degli_elementi() {
    let n = BaseValue::Number;
    assert_eq!(
        value_of("[[1, 2], 3, [4]].flat()"),
        BaseValue::List(vec![n(1.0), n(2.0), n(3.0), n(4.0)])
    );
    let mut row = ctx();
    row.props.insert(
        "al_limite".into(),
        BaseValue::List(vec![
            BaseValue::List(vec![n(1.0); 5_000]),
            BaseValue::List(vec![n(2.0); 5_000]),
        ]),
    );
    row.props.insert(
        "oltre".into(),
        BaseValue::List(vec![
            BaseValue::List(vec![n(1.0); 5_001]),
            BaseValue::List(vec![n(2.0); 5_000]),
        ]),
    );
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    assert_eq!(
        of("prop.al_limite.flat().length"),
        BaseValue::Number(MAX_TEXT_LIST_ITEMS as f64)
    );
    assert_eq!(
        of("prop.oltre.flat()"),
        BaseValue::Error(FormulaErrorCode::Value)
    );
}

/// Il tetto degli elementi conta un livello solo: qui la lista di fuori resta
/// di due, e il valore raddoppia, si annida o si riempie di testo a ogni giro.
#[test]
fn un_valore_costruito_ha_un_peso_e_una_profondita() {
    let row_of = |items: usize| {
        let mut row = ctx();
        row.props.insert(
            "molti".into(),
            BaseValue::List(vec![BaseValue::Number(1.0); items]),
        );
        row
    };
    let of = |items: usize, source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row_of(items), &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    let budget = BaseValue::Error(FormulaErrorCode::Budget);
    for source in [
        "prop.molti.reduce([acc, acc], ['x']).length",
        "prop.molti.reduce([acc] + [acc], ['x']).length",
        "prop.molti.reduce(object('a', acc, 'b', acc), ['x'])",
    ] {
        // Diciotto giri bastano a passare il tetto, e non riempiono la memoria
        // di chi prova il codice senza tetto.
        assert_eq!(of(18, source), budget, "{source}");
    }
    // Un livello per giro: pesa poco, ma copiarlo scende altrettanto.
    assert_eq!(of(200, "prop.molti.reduce([acc], [])"), budget);
    // Testi, ognuno sotto il suo tetto.
    assert_eq!(of(100, "prop.molti.map(repeat('x', 200000))"), budget);
    // Le liste ammesse di prima restano ammesse.
    let n = BaseValue::Number;
    assert_eq!(
        of(MAX_TEXT_LIST_ITEMS, "prop.molti.map(value + 1).length"),
        n(MAX_TEXT_LIST_ITEMS as f64)
    );
    assert_eq!(of(1_000, "prop.molti.reduce(acc + value, 0)"), n(1_000.0));
    assert_eq!(
        of(
            1_000,
            "prop.molti.filter(prop.molti.contains(value)).length"
        ),
        n(1_000.0)
    );
}

/// Un argomento arriva intero alla funzione: è già un valore ammesso, e chi
/// sta al limite si legge come con la forma senza parentesi.
#[test]
fn un_argomento_al_limite_arriva_alla_funzione() {
    let mut row = ctx();
    let number = BaseValue::Number(1.0);
    row.props
        .insert("giri".into(), BaseValue::List(vec![number.clone(); 63]));
    row.props
        .insert("k".into(), BaseValue::List(vec![number.clone(); 25]));
    let of = |source: &str| {
        Formula::parse(source)
            .unwrap()
            .evaluate(&row, &mut EvalBudget::new(MAX_FORMULA_STEPS))
    };
    let deep = "prop.giri.reduce([acc], ['x'])";
    assert_eq!(of(&format!("{deep}.length")), number);
    assert_eq!(of(&format!("{deep}.length()")), number);
    // Due liste da 5 MB l'una: insieme passano il tetto di un valore solo.
    let big = "prop.k.map(repeat('x', 200000))";
    assert_eq!(
        of(&format!("contains({big}, {big})")),
        BaseValue::Bool(false)
    );
}

/// Un metodo senza parentesi costruisce una lista come quello con le parentesi.
#[test]
fn un_metodo_senza_parentesi_consuma_lo_stesso_budget() {
    let mut row = ctx();
    let number = BaseValue::Number(1.0);
    row.props
        .insert("molti".into(), BaseValue::List(vec![number.clone(); 40]));
    row.props
        .insert("k".into(), BaseValue::List(vec![number; 40]));
    for method in ["reverse()", "reverse"] {
        let source =
            format!("prop.molti.reduce(acc.{method}, prop.k.map(repeat('x', 200000))).length");
        assert_eq!(
            Formula::parse(&source)
                .unwrap()
                .evaluate(&row, &mut EvalBudget::new(5_000)),
            BaseValue::Error(FormulaErrorCode::Budget),
            "{method}"
        );
    }
}

#[test]
fn notazione_scientifica_nel_parser() {
    assert_eq!(value_of("2 * 1e3"), BaseValue::Number(2000.0));
    assert_eq!(value_of("1.5E-2"), BaseValue::Number(0.015));
    assert_eq!(value_of("1.5e+2"), BaseValue::Number(150.0));
    assert_eq!(value_of("1e0"), BaseValue::Number(1.0));
    for broken in ["1e+", "1.5e-", "1 e3"] {
        assert!(
            matches!(Formula::parse(broken), Err(EvalError::Parse(_))),
            "{broken}"
        );
    }
    // Un nome che comincia con una cifra resta un nome.
    for name in ["1e", "1email", "1e3x"] {
        assert_eq!(Formula::parse(name).unwrap().prop_deps, [name], "{name}");
    }
    let prop_ref = Formula::parse("prop.1e3").unwrap();
    assert_eq!(prop_ref.prop_deps, ["1e3"]);
}

#[test]
fn text_di_intero_oltre_i64_usa_testo_f64() {
    assert_eq!(
        value_of("text(100000000000 * 1000000000)"),
        BaseValue::Text("100000000000000000000".into())
    );
    assert_eq!(
        value_of("text(-100000000000 * 1000000000)"),
        BaseValue::Text("-100000000000000000000".into())
    );
    assert_eq!(
        value_of("text(9223372036854775808)"),
        BaseValue::Text("9223372036854776000".into())
    );
    assert_eq!(value_of("text(42)"), BaseValue::Text("42".into()));
    assert_eq!(value_of("text(-0.0)"), BaseValue::Text("0".into()));
}

#[test]
fn tags_scarta_le_voci_vuote() {
    assert_eq!(value_of("tags('')"), BaseValue::List(vec![]));
    assert_eq!(value_of("tags('   ')"), BaseValue::List(vec![]));
    assert_eq!(
        value_of("tags('a, , b, ')"),
        BaseValue::List(vec![
            BaseValue::Text("a".into()),
            BaseValue::Text("b".into())
        ])
    );
}

/// Un numero che non sta in un f64 è un errore della sua cella: scritto in JSON
/// diventerebbe `null`, e la vista intera non si aprirebbe.
#[test]
fn un_numero_fuori_misura_e_un_errore_della_cella() {
    for source in [
        "1e309",
        "-1e309",
        "1e308 * 10",
        "1e308 + 1e308",
        "-1e308 - 1e308",
        "1e308 / 1e-10",
        "number('inf')",
        "number('NaN')",
        "sum(1e308, 1e308)",
        "round(1e308, 6)",
        "[1, 1e308 * 10]",
    ] {
        assert!(
            matches!(value_of(source), BaseValue::Error(_)),
            "{source}: {:?}",
            value_of(source)
        );
    }
    assert_eq!(value_of("1e308"), BaseValue::Number(1e308));
}

#[test]
fn una_durata_fuori_misura_non_si_ferma_al_bordo() {
    for source in [
        "duration(1e20)",
        "duration(-1e20)",
        "duration(9223372036854775808)",
    ] {
        assert!(matches!(value_of(source), BaseValue::Error(_)), "{source}");
    }
    assert_eq!(value_of("duration(1500)"), BaseValue::Duration(1500));
}

#[test]
fn le_date_al_bordo_non_vanno_in_panico() {
    assert!(super::methods::eval_date_field(i64::MIN, "day").is_err());
    assert_eq!(
        super::args::relative_time(i64::MIN, i64::MAX),
        "584942417 years ago"
    );
    assert_eq!(
        super::args::relative_time(i64::MAX, i64::MIN),
        "in 584942417 years"
    );
}
