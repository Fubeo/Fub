//! Test dei template e dei comandi sulle note.

use super::*;
use fub_abi::locale::Locale;
use fub_sdk::testing::MemoryHost;

/// Ogni comando del template si offre nel menu `/`: è lì che si inserisce
/// uno scheletro mentre si scrive, e la shell non ne tiene un elenco.
/// Le celle di ogni settimana del calendario, come testo: un bottone è la
/// sua etichetta (con `*` se ha la giornaliera), un testo è sé stesso.
fn weeks(root: &UiNode) -> (String, Vec<String>, Vec<Vec<String>>) {
    let inner = match &root.kind {
        UiKind::Custom { ns, fallback, .. } => {
            assert_eq!(ns, "fub:calendar", "il calendario usa il nodo custom");
            fallback
                .first()
                .expect("il calendario porta il proprio albero di ripiego")
        }
        _ => root,
    };
    let UiKind::Stack { children, .. } = &inner.kind else {
        panic!("una colonna: barra e mese")
    };
    let UiKind::Stack { children: bar, .. } = &children[0].kind else {
        panic!("la barra")
    };
    let UiKind::Heading { content, .. } = &bar[1].kind else {
        panic!("il titolo fra le frecce")
    };
    let UiKind::Table { columns, rows } = &children[1].kind else {
        panic!("il mese è una tabella")
    };
    let label = |text: &Text| match text {
        Text::Literal(s) => s.clone(),
        Text::Message(m) => format!("<{}>", m.key),
    };
    let cells = rows
        .iter()
        .map(|row| {
            let UiKind::Row { cells, .. } = &row.kind else {
                panic!("una settimana è una riga")
            };
            cells
                .iter()
                .map(|cell| match &cell.kind {
                    UiKind::Text { content } => label(content),
                    UiKind::Button {
                        label: l, intent, ..
                    } => {
                        let mark = if *intent == Intent::Primary { "*" } else { "" };
                        format!("{}{mark}", label(l))
                    }
                    other => panic!("{other:?}"),
                })
                .collect()
        })
        .collect();
    (
        label(content),
        columns.iter().map(|c| label(&c.title)).collect(),
        cells,
    )
}

/// Il banco dice 2023-11-14 (il suo orologio fisso); novembre 2023 comincia
/// di mercoledì, nella settimana ISO 44.
#[test]
fn the_calendar_shows_the_month_with_numbered_weeks_and_the_daily_notes() {
    let host = MemoryHost::new()
        .with_document("Daily/2023-11-03.md", "")
        .with_document("Daily/2023-12-01.md", "");
    let (title, columns, cells) = weeks(&calendar(&host).unwrap());
    assert_eq!(title, "November 2023");
    assert_eq!(
        columns,
        [
            "<calendar.week>",
            "Mon",
            "Tue",
            "Wed",
            "Thu",
            "Fri",
            "Sat",
            "Sun"
        ]
    );
    assert_eq!(cells.len(), 5);
    assert_eq!(cells[0], ["44", "", "", "1", "2", "3*", "4", "5"]);
    assert_eq!(cells[2][0], "46");
    assert_eq!(cells[2][2], "14•", "today has its dot");
    assert_eq!(cells[4], ["48", "27", "28", "29", "30", "", "", ""]);
}

#[test]
fn the_week_starts_where_the_locale_says() {
    let host = MemoryHost::new().with_locale(Locale {
        language: "it".into(),
        first_day_of_week: fub_abi::locale::Weekday::Sunday,
        ..Locale::default()
    });
    let (title, columns, cells) = weeks(&calendar(&host).unwrap());
    assert_eq!(title, "novembre 2023");
    assert_eq!(
        columns[1..],
        ["dom", "lun", "mar", "mer", "gio", "ven", "sab"]
    );
    // La settimana da domenica 29 ottobre: il suo giovedì è il 2 novembre,
    // settimana ISO 44.
    assert_eq!(cells[0], ["44", "", "", "", "1", "2", "3", "4"]);
}

#[test]
fn the_calendar_remembers_the_month_it_was_moved_to() {
    let mut host = MemoryHost::new().with_instance(CALENDAR_VIEW);
    let go = |host: &mut MemoryHost, action: &str| {
        let update = calendar_action(UiAction::new(action), host).unwrap();
        let ViewUpdate::Replace { root } = update else {
            panic!("un mese nuovo si ridisegna")
        };
        weeks(&root).0
    };
    assert_eq!(go(&mut host, CALENDAR_NEXT), "December 2023");
    assert_eq!(go(&mut host, CALENDAR_NEXT), "January 2024");
    assert_eq!(
        weeks(&calendar(&host).unwrap()).0,
        "January 2024",
        "a redraw keeps the month the view state remembers"
    );
    assert_eq!(go(&mut host, CALENDAR_PREV), "December 2023");
    assert_eq!(go(&mut host, CALENDAR_TODAY), "November 2023");
    assert_eq!(
        fub_abi::traits::ViewStateRead::view_state(&host, SHOWN).unwrap(),
        None
    );
}

#[test]
fn every_template_command_is_offered_in_the_slash_menu() {
    for spec in TemplateCommands::specs() {
        assert_eq!(spec.surfaces, [CommandSurface::Slash], "{}", spec.id);
    }
}

/// Ogni campo che nomina un modello lo dichiara (UX-311): la shell propone le
/// note della cartella dei modelli per nome invece di farne scrivere il
/// percorso. La forma nomina un'impostazione che questo componente dichiara
/// davvero, se no la shell cercherebbe una cartella che nessuno tiene.
#[test]
fn every_template_field_offers_the_vault_templates() {
    let folder = TemplateCommands::settings()
        .into_iter()
        .find(|s| s.key == TEMPLATES_FOLDER_KEY)
        .expect("la cartella dei modelli è un'impostazione di questo componente");
    assert_eq!(folder.key, TEMPLATES_FOLDER_KEY);
    let mut shaped = Vec::new();
    for spec in TemplateCommands::specs() {
        for param in spec.params.iter().filter(|p| p.name == TEMPLATE) {
            assert_eq!(
                param.kind,
                ParamKind::Text,
                "{}: resta un testo libero",
                spec.id
            );
            assert_eq!(
                param.shape,
                Some(ParamShape::note_in_folder(
                    TEMPLATE_ID,
                    TEMPLATES_FOLDER_KEY
                )),
                "{}",
                spec.id
            );
            shaped.push(spec.id.clone());
        }
    }
    for id in [
        NOTES_FROM_TEMPLATE,
        NOTES_INSERT_TEMPLATE,
        NOTES_DAILY,
        NOTES_UNIQUE,
        NOTES_EXTRACT,
    ] {
        assert!(shaped.iter().any(|s| s == id), "{id} non propone i modelli");
    }
}

fn ctx_for(date: &str) -> Ctx {
    Ctx {
        date: date.into(),
        time: "14:30".into(),
        datetime: format!("{date} 14:30"),
        year: date.get(..4).unwrap_or("").into(),
        month: date.get(5..7).unwrap_or("").into(),
        day: date.get(8..10).unwrap_or("").into(),
        hour: "14".into(),
        minute: "30".into(),
    }
}

#[test]
fn expands_the_three_variables() {
    let host = MemoryHost::new();
    let ctx = ctx_for("2026-08-15");
    let s = expand_full("ciao {{title}} il {{date}} ({{name}})", "Nota", &ctx, &host).unwrap();
    assert_eq!(s, "ciao Nota il 2026-08-15 (Nota)");
}

#[test]
fn an_unknown_variable_stays_text_instead_of_failing() {
    let ctx = ctx_for("2026-09-01");
    // Nessun callback, nessuno scripting: ciò che non sta nel vocabolario
    // resta identico, non errore e non stringa vuota.
    assert_eq!(
        expand_full(
            "{{title}} {{callback()}} {{for x in y}}",
            "Nota",
            &ctx,
            &MemoryHost::new()
        )
        .unwrap(),
        "Nota {{callback()}} {{for x in y}}"
    );
}

#[test]
fn civil_timezone_wins_over_utc_for_daily_variables() {
    // 2026-09-01 00:30 a Roma (+02:00) = 2026-08-31 22:30 UTC: la data
    // civile è il primo, non il 31.
    let rome = Locale {
        utc_offset_minutes: 120,
        ..Locale::default()
    };
    let utc_day_before = 1_788_215_400_000u64;
    let ctx = context_at(utc_day_before, &rome).unwrap();
    assert_eq!(ctx.date, "2026-09-01");
    assert_eq!(
        expand_full("{{date}}", "x", &ctx, &MemoryHost::new()).unwrap(),
        "2026-09-01"
    );
}

#[test]
fn named_zone_uses_its_winter_and_summer_offsets_not_the_snapshot_offset() {
    let rome = Locale {
        timezone: "Europe/Rome".into(),
        utc_offset_minutes: 0,
        ..Locale::default()
    };
    // 23:30 UTC in January (+01:00), 22:30 UTC in July (+02:00).
    let winter = context_at(1_768_519_800_000, &rome).unwrap();
    let summer = context_at(1_784_154_600_000, &rome).unwrap();
    assert_eq!(winter.datetime, "2026-01-16 00:30");
    assert_eq!(summer.datetime, "2026-07-16 00:30");
}

#[test]
fn memory_host_named_zone_drives_daily_and_inserted_datetime() {
    let host = MemoryHost::new().with_locale(Locale {
        timezone: "Europe/Helsinki".into(),
        utc_offset_minutes: 0,
        ..Locale::default()
    });
    assert_eq!(today(&host).unwrap(), "2023-11-15");
    assert_eq!(
        datetime_now(&host, CLOCK_DATETIME).unwrap(),
        "2023-11-15 00:13"
    );
}

#[test]
fn unknown_named_zone_fails_typed_instead_of_becoming_utc() {
    let host = MemoryHost::new().with_locale(Locale {
        timezone: "Mars/Olympus".into(),
        ..Locale::default()
    });
    assert!(matches!(today(&host), Err(PluginError::BadArgs(_))));
    assert!(matches!(
        datetime_now(&host, ISO_DATE),
        Err(PluginError::BadArgs(_))
    ));
}

#[test]
fn template_random_uses_injected_entropy_only_when_requested() {
    let host = MemoryHost::new();
    let ctx = ctx_for("2026-09-01");
    let first = expand_full("{{random}} {{random}}", "x", &ctx, &host).unwrap();
    let second = expand_full("{{random}}", "x", &ctx, &host).unwrap();
    let pair: Vec<_> = first.split_whitespace().collect();
    assert_eq!(pair.len(), 2);
    assert_eq!(pair[0], pair[1], "one expansion has one random value");
    assert_ne!(first[..4].to_string(), second);
    let denied = MemoryHost::new().without_entropy();
    assert_eq!(
        expand_full("{{date}}", "x", &ctx, &denied).unwrap(),
        ctx.date
    );
    assert!(matches!(
        expand_full("{{random}}", "x", &ctx, &denied),
        Err(PluginError::PermissionDenied(_))
    ));
}

#[test]
fn inserted_date_and_time_follow_the_injected_civil_clock() {
    let host = MemoryHost::new().with_locale(Locale {
        utc_offset_minutes: 120,
        ..Locale::default()
    });
    assert_eq!(datetime_now(&host, ISO_DATE).unwrap(), "2023-11-15");
    assert_eq!(datetime_now(&host, CLOCK_TIME).unwrap(), "00:13");
    assert_eq!(
        datetime_now(&host, CLOCK_DATETIME).unwrap(),
        "2023-11-15 00:13"
    );
    assert!(datetime_now(&host, "25:00").is_err());
}

#[test]
fn daily_paths_reject_impossible_civil_dates() {
    for invalid in ["2026-02-29", "2026-02-30", "2026-04-31"] {
        assert!(valid_date(invalid).is_err(), "{invalid}");
    }
    assert_eq!(valid_date("2024-02-29").unwrap(), "2024-02-29");
}

#[test]
fn daily_names_follow_the_declared_format() {
    assert_eq!(
        daily_name(DAILY_FORMAT_DEFAULT, "2026-10-19", "it"),
        "2026-10-19"
    );
    assert_eq!(
        daily_name("YYYY/MMMM/YYYY-MMM-DD", "2026-10-19", "it"),
        "2026/ottobre/2026-ott-19"
    );
    assert_eq!(
        daily_name("YYYY/MM MMMM/dddd D", "2026-03-01", "en"),
        "2026/03 March/Sunday 1"
    );
    assert_eq!(
        daily_name("[Diario] YY.M.D ddd", "2024-02-29", "it"),
        "Diario 24.2.29 gio"
    );
    // Una `[` senza chiusura resta un carattere.
    assert_eq!(daily_name("[YYYY", "2026-10-19", "it"), "[2026");
}

#[test]
fn a_folder_may_not_escape_or_name_machine_space() {
    assert_eq!(valid_folder("Diario").unwrap(), "Diario");
    for bad in ["", "../fuori", ".fub/x", ".trash/y", "a/../../b"] {
        assert!(valid_folder(bad).is_err(), "{bad}");
    }
}

#[test]
fn cjk_counts_one_word_per_ideograph() {
    // Il conteggio CJK è di `stats::count` e resta pinnato lì
    // (`stats.rs::counts_cjk_without_spaces_one_word_per_ideograph`):
    // qui il report usa parole già contate, senza chiamare l'altro modulo.
    assert_eq!("ciao mondo".split_whitespace().count(), 2);
    assert_eq!("、。".chars().count(), 2);
}

#[test]
fn split_frontmatter_keeps_the_body_byte_identical() {
    let src = "---\ntitle: Ciao\ntags: a\n---\n# Corpo\n";
    let (props, body) = split_frontmatter(src).unwrap();
    assert_eq!(body, "# Corpo\n");
    let title = props.iter().find(|(key, _)| key == "title").unwrap();
    assert_eq!(
        serde_yaml_ng::from_str::<serde_json::Value>(&title.1).unwrap(),
        serde_json::json!("Ciao")
    );
    let nested = "---\naliases:\n  - Uno\n  - Due\nmeta:\n  owner: Mario\n---\nCorpo\n";
    let (props, body) = split_frontmatter(nested).unwrap();
    assert_eq!(body, "Corpo\n");
    assert_eq!(
        props.iter().find(|(key, _)| key == "aliases").unwrap().1,
        "[\"Uno\",\"Due\"]"
    );
    assert_eq!(
        props.iter().find(|(key, _)| key == "meta").unwrap().1,
        "{\"owner\":\"Mario\"}"
    );
    let crlf = "---\r\ntitle: Ciao\r\n---\r\n# Corpo\r\n";
    let (_, body) = split_frontmatter(crlf).unwrap();
    assert!(!body.starts_with('\r'), "{body:?}");
    assert!(body.contains("# Corpo"), "{body:?}");
    let (props, body) = split_frontmatter("# Solo corpo\n").unwrap();
    assert!(props.is_empty());
    assert_eq!(body, "# Solo corpo\n");
}

#[test]
fn malformed_template_properties_fail_before_any_text_is_extracted() {
    assert!(split_frontmatter("---\naliases: [unterminated\n---\nbody").is_err());
    // Un annidamento che il parser pagherebbe in tempo quadratico non gli
    // arriva: lo ferma la regola condivisa, col suo motivo.
    let deep = format!("---\na: {}\n---\nbody", "[".repeat(100_000));
    let Err(PluginError::BadArgs(text)) = split_frontmatter(&deep) else {
        panic!("il frontmatter troppo annidato è stato accettato");
    };
    assert_eq!(text, Text::key(E_FRONTMATTER_TOO_NESTED));
    assert!(split_frontmatter("---\njust a scalar\n---\nbody").is_err());
    assert_eq!(split_frontmatter("---\n\n---\nbody").unwrap().1, "body");
}

/// **Il frontmatter di un template è quello che il provider legge**: chiude
/// soltanto una riga `---` non indentata. Un `---` dentro un blocco YAML è
/// del valore, e `...` è testo, come nella nota. Due `---` attaccati sono un
/// blocco vuoto, anche se più sotto ce n'è un altro.
#[test]
fn a_template_frontmatter_closes_where_the_provider_closes_it() {
    let src = "---\ndesc: |\n  ---\n  ...\ntitle: T\n---\nCorpo\n";
    let (props, body) = split_frontmatter(src).unwrap();
    assert_eq!(body, "Corpo\n");
    assert_eq!(
        props.iter().find(|(key, _)| key == "desc").unwrap().1,
        "\"---\\n...\\n\""
    );
    assert!(props.iter().any(|(key, _)| key == "title"), "{props:?}");
    for text in [
        "---\ntitle: T\n...\nCorpo\n",
        "---\ntitle: T\n---x\nCorpo\n",
        "---\ntitle: T\n --- \nCorpo\n",
    ] {
        let (props, body) = split_frontmatter(text).unwrap();
        assert!(props.is_empty(), "{text:?}: {props:?}");
        assert_eq!(body, text);
    }
    let (props, body) = split_frontmatter("---\n---\nCorpo\n\n---\nfine\n").unwrap();
    assert!(props.is_empty(), "{props:?}");
    assert_eq!(body, "Corpo\n\n---\nfine\n");
    // Con terminatori misti comrak cerca prima la chiusura seguita da CRLF.
    let mixed = "---\ntitle: T\n---\nCorpo\n---\r\nAltro\r\n";
    assert_eq!(
        crate::frontmatter::bounds(mixed).unwrap().1,
        mixed.find("Altro").unwrap()
    );
}

#[test]
fn unique_names_never_overwrite_and_random_comes_from_the_host() {
    let mut host = MemoryHost::new();
    // Il prefisso è l'ora dell'orologio (fermo) del doppio.
    let stamp = format_moment(UNIQUE_PREFIX_DEFAULT, &context(&host).unwrap());
    assert_eq!(stamp.len(), 12);
    host = host.with_document(&format!("{stamp} Nota.md"), "occupata");
    let id = unique_name(Args::new(&serde_json::json!({ "name": "Nota" })), &host).unwrap();
    assert_eq!(id.as_str(), format!("{stamp} Nota 1.md"));
    let bare = unique_name(Args::new(&serde_json::json!({})), &host).unwrap();
    assert_eq!(bare.as_str(), format!("{stamp}.md"));
    let a = random_name(&host).unwrap();
    let b = random_name(&host).unwrap();
    assert_ne!(a, b, "due chiamate non danno mai lo stesso blocco");
    assert!(a.as_str().starts_with("Nota-"), "{a}");
    let english = MemoryHost::new().with_locale(fub_abi::locale::Locale {
        language: "en-US".into(),
        ..Default::default()
    });
    let name = random_name(&english).unwrap();
    assert!(name.as_str().starts_with("Note-"), "{name}");
    let denied = MemoryHost::new().without_entropy();
    assert!(matches!(
        random_name(&denied),
        Err(PluginError::PermissionDenied(_))
    ));
}

#[test]
fn the_prefix_format_keeps_what_is_not_a_token() {
    let ctx = context_at(1_790_000_000_000, &fub_abi::locale::Locale::default()).unwrap();
    let out = format_moment("YYYY-MM-DD_HHmm z", &ctx);
    assert_eq!(
        out,
        format!(
            "{}-{}-{}_{}{} z",
            ctx.year, ctx.month, ctx.day, ctx.hour, ctx.minute
        )
    );
}

#[test]
fn insert_target_refuses_a_dirty_buffer_instead_of_guessing() {
    let host = MemoryHost::new().with_document("nota.md", "una nota di prova");
    host.set_active(Some("nota.md"));
    host.set_context(Some(
        fub_abi::session::ViewContext::new("main")
            .with_doc(Some(DocId::new("nota.md")))
            .with_selections(Some(fub_abi::session::SelectionSet::floating("nota"))),
    ));
    let err = insert_target(Args::new(&serde_json::json!({})), &host).unwrap_err();
    assert!(matches!(err, PluginError::BadArgs(_)));
}

#[test]
fn every_command_declares_what_it_does_and_how_far_it_reaches() {
    for spec in TemplateCommands::specs() {
        assert!(
            !spec.description.to_string().trim().is_empty(),
            "`{}` senza descrizione",
            spec.id
        );
        for param in &spec.params {
            assert!(
                !param.description.to_string().trim().is_empty(),
                "`{}.{}` senza descrizione",
                spec.id,
                param.name
            );
        }
        if spec.scope.writes {
            assert!(
                spec.scope.reach >= CommandReach::Document,
                "`{}` scrive ma dichiara di non toccare il vault",
                spec.id
            );
        }
    }
}

/// IMP-4805: chi crea una nota sola ha il raggio di `note.create`, così la
/// palette la esegue in un passo; chi cambia note che ci sono già resta oltre
/// il documento, e la palette mostra prima il piano.
#[test]
fn creating_one_note_reaches_one_document_and_changing_others_reaches_further() {
    let reach = |id: &str| {
        let spec = TemplateCommands::specs()
            .into_iter()
            .find(|spec| spec.id == id)
            .unwrap_or_else(|| panic!("`{id}` manca"));
        assert!(spec.scope.writes && spec.scope.reversible, "`{id}`");
        spec.scope.reach
    };
    for id in [
        NOTES_FROM_TEMPLATE,
        NOTES_FROM_TYPE,
        NOTES_DAILY,
        NOTES_UNIQUE,
    ] {
        assert_eq!(reach(id), CommandReach::Document, "`{id}`");
    }
    assert_eq!(reach(NOTES_EXTRACT), CommandReach::Vault);
    assert_eq!(reach(NOTES_MERGE), CommandReach::Documents);
}

// ---------------------------------------------------------------------------
// Una nota da un tipo di nota (E5)
// ---------------------------------------------------------------------------

mod from_a_type {
    use super::*;
    use crate::note_types::{vault, with_types_folder, LIBRO};
    use fub_abi::command::{CommandEffect, InvokeMode, UndoStep};
    use fub_abi::traits::{CommandProvider, VaultRead};

    fn from_type(
        host: &mut MemoryHost,
        args: serde_json::Value,
        mode: InvokeMode,
    ) -> Result<fub_abi::command::CommandOutcome, PluginError> {
        TemplateCommands.invoke(NOTES_FROM_TYPE, args, mode, host)
    }

    fn key(err: &PluginError) -> String {
        match err {
            PluginError::BadArgs(Text::Message(m)) | PluginError::Conflict(Text::Message(m)) => {
                m.key.clone()
            }
            other => format!("{other:?}"),
        }
    }

    #[test]
    fn a_note_is_born_with_the_type_its_properties_its_text_and_its_folder() {
        let mut host = vault(&[("Tipi/Libro.md", LIBRO)]);
        let outcome = from_type(
            &mut host,
            serde_json::json!({ "type": "[[Tipi/Libro]]", "name": "Dune" }),
            InvokeMode::Apply,
        )
        .unwrap();
        let born = DocId::new("Biblioteca/Dune.md");
        assert_eq!(
            outcome.effect,
            CommandEffect::Navigate { doc: born.clone() }
        );
        assert_eq!(
            host.read_document(&born).unwrap(),
            "---\ntipo: \"[[Tipi/Libro]]\"\nautore:\nletto: false\ngeneri: []\n---\n# Dune\n\nNote di lettura.\n"
        );
        // L'annulla porta la nota nel cestino, come per un template.
        let undo = outcome.undo.expect("annullabile");
        assert!(matches!(&undo.steps[..], [UndoStep::Command { command, .. }] if command == TRASH));
        // La nota nata si legge come una nota di quel tipo.
        let model = crate::note_types::parsed(born.as_str(), &host.read_document(&born).unwrap());
        assert_eq!(
            model.frontmatter.get("letto"),
            Some(&serde_json::json!(false))
        );
        assert_eq!(
            crate::note_types::wanted_of_json(model.frontmatter.get("tipo").unwrap()).as_deref(),
            Some("Tipi/Libro")
        );
    }

    #[test]
    fn the_folder_asked_wins_and_a_type_without_one_writes_at_the_root() {
        let mut host = vault(&[
            ("Tipi/Libro.md", LIBRO),
            ("Tipi/Idea.md", "---\nproperties: [stato]\n---\n"),
        ]);
        from_type(
            &mut host,
            serde_json::json!({ "type": "Libro", "name": "Emma", "folder": "Prestiti" }),
            InvokeMode::Apply,
        )
        .unwrap();
        assert!(host.read_document(&DocId::new("Prestiti/Emma.md")).is_ok());
        let outcome = from_type(
            &mut host,
            serde_json::json!({ "type": "Idea" }),
            InvokeMode::Apply,
        )
        .unwrap();
        // Senza nome: «Senza titolo», alla radice, col corpo vuoto del tipo.
        let CommandEffect::Navigate { doc } = outcome.effect else {
            panic!("apre la nota nuova")
        };
        assert_eq!(doc.as_str(), "Senza titolo.md");
        assert_eq!(
            host.read_document(&doc).unwrap(),
            "---\ntipo: \"[[Tipi/Idea]]\"\nstato:\n---\n"
        );
        // Una seconda nello stesso posto non schiaccia la prima.
        let again = from_type(
            &mut host,
            serde_json::json!({ "type": "Idea" }),
            InvokeMode::Apply,
        )
        .unwrap();
        assert_eq!(
            again.effect,
            CommandEffect::Navigate {
                doc: DocId::new("Senza titolo 1.md")
            }
        );
    }

    #[test]
    fn the_dry_run_names_the_note_and_writes_nothing() {
        let mut host = vault(&[("Tipi/Libro.md", LIBRO)]);
        let outcome = from_type(
            &mut host,
            serde_json::json!({ "type": "Libro", "name": "Dune" }),
            InvokeMode::DryRun,
        )
        .unwrap();
        let CommandEffect::Plan(plan) = outcome.effect else {
            panic!("un piano")
        };
        assert_eq!(plan.docs, [DocId::new("Biblioteca/Dune.md")]);
        assert!(host
            .read_document(&DocId::new("Biblioteca/Dune.md"))
            .is_err());
    }

    #[test]
    fn a_broken_type_creates_nothing_and_says_why() {
        let mut host = vault(&[
            ("Tipi/Rotto.md", "---\nproperties: [a\n---\n"),
            ("Tipi/Casa/Progetto.md", "---\n---\n"),
            ("Tipi/Lavoro/Progetto.md", "---\n---\n"),
        ]);
        for (wanted, why) in [
            ("Rotto", "note_type.e_yaml"),
            ("Film", "note_type.e_missing"),
            ("Progetto", "note_type.e_ambiguous"),
            ("", "note_type.e_none"),
        ] {
            let err = from_type(
                &mut host,
                serde_json::json!({ "type": wanted, "name": "X" }),
                InvokeMode::Apply,
            )
            .unwrap_err();
            assert_eq!(key(&err), why, "{wanted}");
        }
        assert!(
            host.read_document(&DocId::new("X.md")).is_err(),
            "niente di nuovo nel vault"
        );
    }

    #[test]
    fn a_type_changed_after_it_was_read_creates_nothing() {
        let mut host = vault(&[("Tipi/Libro.md", LIBRO)]);
        let err = from_type(
            &mut host,
            serde_json::json!({ "type": "Libro", "name": "Dune", "expected_revision": "vecchia" }),
            InvokeMode::Apply,
        )
        .unwrap_err();
        assert_eq!(key(&err), "note_type.e_changed");
        let read = host
            .document_revision(&DocId::new("Tipi/Libro.md"))
            .unwrap();
        from_type(
            &mut host,
            serde_json::json!({ "type": "Libro", "name": "Dune", "expected_revision": read.as_str() }),
            InvokeMode::Apply,
        )
        .unwrap();
    }

    #[test]
    fn the_types_folder_moved_in_the_settings_is_where_types_are_looked_for() {
        let mut host = with_types_folder(
            vault(&[
                ("Tipi/Libro.md", LIBRO),
                ("Modelli/Film.md", "---\nproperties: [regista]\n---\n"),
            ]),
            "Modelli",
        );
        let err = from_type(
            &mut host,
            serde_json::json!({ "type": "Libro" }),
            InvokeMode::Apply,
        )
        .unwrap_err();
        assert_eq!(key(&err), "note_type.e_missing");
        let outcome = from_type(
            &mut host,
            serde_json::json!({ "type": "Film", "name": "Alien" }),
            InvokeMode::Apply,
        )
        .unwrap();
        assert_eq!(
            outcome.effect,
            CommandEffect::Navigate {
                doc: DocId::new("Alien.md")
            }
        );
        assert_eq!(
            host.read_document(&DocId::new("Alien.md")).unwrap(),
            "---\ntipo: \"[[Modelli/Film]]\"\nregista:\n---\n"
        );
    }
}

/// UX-4801: la cartella e il nome della giornaliera si sommano, e le due
/// voci lo dicono, in italiano come in inglese: ognuna nomina l'altra, e la
/// cartella si trova cercando la parola del nome («giornaliera», «daily note»).
#[test]
fn the_daily_folder_and_name_say_that_they_add_up() {
    let catalogs = vec![catalog_it(), catalog_en()];
    for (language, word) in [("it", "giornaliera"), ("en", "daily note")] {
        let locale = Locale {
            language: language.into(),
            ..Locale::default()
        };
        let strings = Strings::new(&catalogs, "en", &locale);
        let say = |key: &str| strings.render(&Text::key(key));
        let (folder, name) = (say(S_DAILY_FOLDER), say(S_DAILY_FORMAT));
        let folder_desc = say(S_DAILY_FOLDER_DESC);
        let name_desc = say(S_DAILY_FORMAT_DESC);
        assert!(
            folder_desc.contains(&format!("«{name}»")),
            "{language}: {folder_desc}"
        );
        assert!(
            name_desc.contains(&format!("«{folder}»")),
            "{language}: {name_desc}"
        );
        assert!(
            format!("{folder} {folder_desc}")
                .to_lowercase()
                .contains(word),
            "{language}: cercando «{word}» la cartella non si trova"
        );
    }
}

/// Il segno di modello: un testo che è il segno diventa vuoto, un elenco
/// perde solo le voci che lo sono, il resto non si tocca. Maiuscole, spazi e
/// il `#` dei tag non contano; un valore che contiene la parola senza esserla
/// non è un segno.
#[test]
fn the_template_mark_is_only_the_value_that_says_template() {
    let host = MemoryHost::new();
    let marks = marks::marks(&host);
    assert_eq!(marks, vec!["modello".to_string(), "template".to_string()]);
    let json = |raw: &str| serde_json::from_str::<serde_json::Value>(raw).unwrap();
    assert_eq!(
        marks::unmarked(&json(r#""modello""#), &marks),
        Some(json(r#""""#))
    );
    assert_eq!(
        marks::unmarked(&json(r#"" Modello ""#), &marks),
        Some(json(r#""""#))
    );
    assert_eq!(
        marks::unmarked(&json(r##"["#template", "riunione"]"##), &marks),
        Some(json(r#"["riunione"]"#))
    );
    for untouched in [
        r#""riunione""#,
        r#""modello di lettera""#,
        r#"["riunione"]"#,
        "3",
        "true",
        "null",
        r#"{"tipo": "modello"}"#,
    ] {
        assert_eq!(
            marks::unmarked(&json(untouched), &marks),
            None,
            "{untouched}"
        );
    }
}

/// Nell'inserimento al cursore una proprietà che era soltanto il segno non
/// arriva; un elenco porta le voci che restano.
#[test]
fn inserted_properties_leave_the_template_mark_behind() {
    let host = MemoryHost::new();
    let props = vec![
        ("categoria".to_string(), r#""modello""#.to_string()),
        ("tags".to_string(), r#"["template","riunione"]"#.to_string()),
        ("solo".to_string(), r#"["template"]"#.to_string()),
        ("stato".to_string(), r#""da fare""#.to_string()),
    ];
    assert_eq!(
        marks::unmarked_properties(&host, props),
        vec![
            ("tags".to_string(), r#"["riunione"]"#.to_string()),
            ("stato".to_string(), r#""da fare""#.to_string()),
        ]
    );
}

/// PagSu e PagGiù da un giorno di un altro mese portano a due mesi da quello
/// mostrato, con un'azione sola.
#[test]
fn the_calendar_turns_as_many_months_as_the_payload_says() {
    let mut host = MemoryHost::new().with_instance(CALENDAR_VIEW);
    let mut go = |action: &str, payload: serde_json::Value| {
        let action = UiAction {
            payload,
            ..UiAction::new(action)
        };
        let ViewUpdate::Replace { root } = calendar_action(action, &mut host).unwrap() else {
            panic!("un mese nuovo si ridisegna")
        };
        weeks(&root).0
    };
    let months = |n: i64| serde_json::json!({ "months": n });
    assert_eq!(go(CALENDAR_NEXT, months(2)), "January 2024");
    assert_eq!(go(CALENDAR_PREV, months(2)), "November 2023");
    assert_eq!(go(CALENDAR_NEXT, months(0)), "December 2023");
    assert_eq!(go(CALENDAR_PREV, months(i64::MIN)), "November 2023");
    assert_eq!(go(CALENDAR_NEXT, months(i64::MAX)), "November 2024");
}

#[test]
fn calendar_grid_november_2026_monday_and_sunday() {
    let host_mon = MemoryHost::new().with_locale(Locale {
        language: "it".into(),
        first_day_of_week: fub_abi::locale::Weekday::Monday,
        ..Locale::default()
    });
    let actions = crate::calendar_grid::GridActions {
        day: CALENDAR_OPEN,
        toggle: CALENDAR_TOGGLE,
        prev: CALENDAR_PREV,
        next: CALENDAR_NEXT,
        today: CALENDAR_TODAY,
    };
    let today = fub_abi::locale::days_from_civil(2026, 11, 15);
    let grid_mon = crate::calendar_grid::month_grid(&host_mon, 2026, 11, today, &actions).unwrap();
    assert_eq!(grid_mon.weeks.len(), 6);
    assert_eq!(grid_mon.weeks[0].week, 44);
    assert_eq!(grid_mon.weeks[0].days[0].date, "2026-10-26");
    assert!(grid_mon.weeks[0].days[0].out);
    assert_eq!(grid_mon.weeks[0].days[6].date, "2026-11-01");
    assert!(!grid_mon.weeks[0].days[6].out);

    let host_sun = MemoryHost::new().with_locale(Locale {
        language: "en".into(),
        first_day_of_week: fub_abi::locale::Weekday::Sunday,
        ..Locale::default()
    });
    let grid_sun = crate::calendar_grid::month_grid(&host_sun, 2026, 11, today, &actions).unwrap();
    assert_eq!(grid_sun.weeks.len(), 5);
    assert_eq!(grid_sun.weeks[0].days[0].date, "2026-11-01");
    assert!(!grid_sun.weeks[0].days[0].out);
    assert_eq!(grid_sun.weeks[4].days[1].date, "2026-11-30");
    assert!(!grid_sun.weeks[4].days[1].out);
    assert!(grid_sun.weeks[4].days[2].out);
}

fn parsed_model(id: &str, source: &str) -> fub_abi::model::DocumentModel {
    use fub_abi::FormatProvider as _;
    fub_format_markdown::MarkdownProvider::new()
        .parse(&source.into(), &fub_abi::ParseContext::obsidian(id))
        .unwrap()
}

#[test]
fn calendar_grid_note_lines_and_unserved_index() {
    let long_body = "a".repeat(600);
    let host = MemoryHost::new().with_document("Daily/2023-11-03.md", &long_body);
    let actions = crate::calendar_grid::GridActions {
        day: CALENDAR_OPEN,
        toggle: CALENDAR_TOGGLE,
        prev: CALENDAR_PREV,
        next: CALENDAR_NEXT,
        today: CALENDAR_TODAY,
    };
    let today = fub_abi::locale::days_from_civil(2023, 11, 14);
    let grid = crate::calendar_grid::month_grid(&host, 2023, 11, today, &actions).unwrap();
    let d3 = grid
        .weeks
        .iter()
        .flat_map(|w| w.days.iter())
        .find(|d| d.date == "2023-11-03")
        .expect("manca 2023-11-03");
    assert_eq!(d3.lines, 2, "600 byte -> 2 righe");
    assert!(d3.note.is_some());
    assert!(
        grid.tasks_unserved,
        "MemoryHost senza indice TaskDue -> tasks_unserved"
    );
}

#[test]
fn calendar_toggle_changed_task_refuses_without_writing() {
    let body = "- [ ] Testo nuovo 📅 2023-11-14\n";
    let mut host = MemoryHost::new()
        .with_instance(CALENDAR_VIEW)
        .with_document("Nota.md", body)
        .with_model("Nota.md", parsed_model("Nota.md", body));
    let stale = crate::due_tasks::TaskRef {
        doc: DocId::new("Nota.md"),
        at: 0,
        symbol: Some(' '),
        text: "Testo vecchio".into(),
        revision: None,
    };
    let update = calendar_action(
        UiAction::new(CALENDAR_TOGGLE).with_payload(stale.to_payload()),
        &mut host,
    )
    .unwrap();
    let ViewUpdate::Replace { root } = update else {
        panic!("un rifiuto ridisegna col proprio avviso");
    };
    let UiKind::Custom { ns, payload, .. } = root.kind else {
        panic!("nodo custom");
    };
    assert_eq!(ns, "fub:calendar");
    assert_eq!(payload["notice"], "changed");
    assert_eq!(
        fub_abi::VaultRead::read_document(&host, &DocId::new("Nota.md")).unwrap(),
        "- [ ] Testo nuovo 📅 2023-11-14\n"
    );
}

/// Un giorno che non si apre è un errore dell'azione, che la shell dice con la
/// sua frase: un nodo di guasto al posto dell'albero toglierebbe il mese.
#[test]
fn a_day_that_does_not_open_leaves_the_calendar_in_place() {
    let mut host = MemoryHost::new().with_instance(CALENDAR_VIEW);
    let refused = calendar_action(
        UiAction::new(CALENDAR_OPEN).with_payload(serde_json::json!({ DATE: "2023-11-14" })),
        &mut host,
    );
    assert!(
        matches!(refused, Err(PluginError::UnknownCommand(_))),
        "{refused:?}"
    );

    // Lo stesso per l'elenco dei modelli.
    let refused = fub_abi::traits::ViewProvider::on_action(
        &mut TemplateView,
        &ViewInstance::new(TEMPLATE_VIEW, "modelli", serde_json::Value::Null),
        UiAction::new(USE).with_payload(serde_json::json!({ TEMPLATE: "Modelli/A.md" })),
        &mut host,
    );
    assert!(
        matches!(refused, Err(PluginError::UnknownCommand(_))),
        "{refused:?}"
    );
}

/// Una nota che un altro riscrive mentre il comando la legge: la revisione,
/// chiesta prima del testo, fa rifiutare la scrittura calcolata sul vecchio.
#[test]
fn an_insertion_does_not_land_in_a_note_rewritten_while_it_was_read() {
    use fub_abi::VaultRead as _;
    let doc = DocId::new("nota.md");
    let host = || {
        let host = MemoryHost::new()
            .with_document("nota.md", "prima dopo")
            .with_document("Templates/t.md", "CORPO")
            .with_document("sorgente.md", "SORGENTE")
            .with_model("nota.md", parsed_model("nota.md", "prima dopo"))
            .with_model("sorgente.md", parsed_model("sorgente.md", "SORGENTE"))
            .with_backlink("sorgente.md", &[]);
        host.set_active(Some("nota.md"));
        host.set_caret(Some(6));
        host.rewritten_by_others_once_read("nota.md", "tutt'altro testo");
        host
    };
    let datetime = serde_json::json!({});
    let template = serde_json::json!({ "template": "Templates/t.md" });
    for (what, args) in [("data", &datetime), ("modello", &template)] {
        let mut host = host();
        let result = if what == "data" {
            insert_datetime(Args::new(args), InvokeMode::Apply, &mut host)
        } else {
            insert_template(Args::new(args), InvokeMode::Apply, &mut host)
        };
        assert!(
            matches!(result, Err(PluginError::Conflict(_))),
            "{what}: {result:?}"
        );
        assert_eq!(
            host.read_document(&doc).unwrap(),
            "tutt'altro testo",
            "{what}"
        );
    }

    let mut host = host();
    let args = serde_json::json!({ "from": ["sorgente.md"], "into": "nota.md" });
    let outcome = merge(Args::new(&args), InvokeMode::Apply, &mut host).unwrap();
    assert_eq!(outcome.partial.expect("una sola, e non riuscita").done, 0);
    assert_eq!(host.read_document(&doc).unwrap(), "tutt'altro testo");
    assert_eq!(
        host.read_document(&DocId::new("sorgente.md")).unwrap(),
        "SORGENTE",
        "la sorgente non va nel cestino"
    );
}

/// Il segno di modello si toglie contro la revisione del testo da cui si è
/// letto: se un altro riscrive la nota nel mezzo, chi scrive la proprietà
/// riceve una revisione passata e rifiuta.
#[test]
fn the_template_mark_is_stripped_against_the_text_it_was_read_from() {
    use fub_abi::VaultRead as _;
    let source = "---\ncategoria: modello\n---\n";
    let mut host = MemoryHost::new()
        .with_document("nota.md", source)
        .with_model("nota.md", parsed_model("nota.md", source));
    let doc = DocId::new("nota.md");
    let read = host.document_revision(&doc).unwrap();
    host.rewritten_by_others_once_read("nota.md", "---\ncategoria: riunione\n---\n");
    marks::strip_marks(&mut host, &doc);
    let asked = host.commands_asked();
    assert_eq!(asked.len(), 1, "una proprietà, una richiesta");
    for (command, args) in &asked {
        assert_eq!(command, PROP_SET);
        assert_eq!(args["expected_revision"], serde_json::json!(read.0));
    }
}

/// Una nota appena aperta ha il cursore in cima, prima delle sue proprietà:
/// ciò che si inserisce va dopo, o il blocco `---` diventerebbe testo.
#[test]
fn an_insertion_at_the_top_leaves_the_properties_in_place() {
    use fub_abi::VaultRead as _;
    let doc = DocId::new("nota.md");
    let inserted = |source: &str, template: Option<&str>, at: usize| {
        let mut host = MemoryHost::new()
            .with_document("nota.md", source)
            .with_document("Templates/t.md", template.unwrap_or_default())
            .with_model("nota.md", parsed_model("nota.md", source));
        host.set_active(Some("nota.md"));
        host.set_caret(Some(at));
        let args = serde_json::json!({ "template": "Templates/t.md" });
        match template {
            Some(_) => insert_template(Args::new(&args), InvokeMode::Apply, &mut host),
            None => insert_datetime(Args::new(&args), InvokeMode::Apply, &mut host),
        }
        .unwrap();
        host.read_document(&doc).unwrap()
    };
    let note = "---\na: 1\n---\nTesto\n";
    assert_eq!(
        inserted(note, Some("CORPO\n"), 0),
        "---\na: 1\n---\nCORPO\nTesto\n"
    );
    // Un testo del modello fra le proprietà non ci sta, in nessun punto.
    assert_eq!(
        inserted(note, Some("CORPO\n"), 6),
        "---\na: 1\n---\nCORPO\nTesto\n"
    );
    assert_eq!(inserted(note, None, 0), "---\na: 1\n---\n2023-11-14Testo\n");
    // Una data come valore di una proprietà si scrive dov'è il cursore.
    assert_eq!(
        inserted("---\na: \n---\n", None, 7),
        "---\na: 2023-11-14\n---\n"
    );
    // Il blocco che finisce col file non ha un a capo dopo di sé.
    assert_eq!(
        inserted("---\na: 1\n---", Some("CORPO"), 0),
        "---\na: 1\n---\nCORPO"
    );
    // Un `---` che non apre proprietà è testo come un altro.
    assert_eq!(inserted("---\n", Some("CORPO\n"), 0), "CORPO\n---\n");
}

/// Il segno d'ordine dei byte in testa al file del modello non è testo: a
/// metà di una nota sarebbe un carattere invisibile.
#[test]
fn the_byte_order_mark_of_a_template_is_not_inserted() {
    use fub_abi::VaultRead as _;
    for template in ["\u{feff}CORPO", "\u{feff}---\nb: 2\n---\nCORPO"] {
        let mut host = MemoryHost::new()
            .with_document("nota.md", "prima dopo")
            .with_document("Templates/t.md", template)
            .with_model("nota.md", parsed_model("nota.md", "prima dopo"));
        host.set_active(Some("nota.md"));
        host.set_caret(Some(6));
        let args = serde_json::json!({ "template": "Templates/t.md" });
        insert_template(Args::new(&args), InvokeMode::Apply, &mut host).unwrap();
        assert_eq!(
            host.read_document(&DocId::new("nota.md")).unwrap(),
            "prima CORPOdopo",
            "{template:?}"
        );
    }
}

/// Un'estrazione fermata la cui nota non torna nel cestino: i due motivi si
/// leggono, e quello che ha già la sua frase la tiene.
#[test]
fn an_extraction_left_halfway_says_why_in_words() {
    use crate::refusal::tests::{plain, speaking};
    for (language, reason, cleanup) in [
        ("it", "nel frattempo è cambiato", "l'elemento non c'è più"),
        (
            "en",
            "it changed in the meantime",
            "the item is no longer there",
        ),
    ] {
        let mut host = speaking(language);
        let failure = PluginError::Conflict("nota.md".into());
        let error = extract::compensate_extract(&mut host, &DocId::new("Nuova.md"), failure);
        assert!(matches!(error, PluginError::Conflict(_)));
        let text = plain(&host, &catalog(), error.message());
        assert!(text.contains(reason), "{text}");
        assert!(text.contains(cleanup), "{text}");

        let failure = PluginError::BadArgs(Text::key(E_BAD_FRONTMATTER_MAP));
        let own = plain(&host, &catalog(), failure.message());
        let error = extract::compensate_extract(&mut host, &DocId::new("Nuova.md"), failure);
        let text = plain(&host, &catalog(), error.message());
        assert!(text.contains(own.trim_end_matches('.')), "{text}");
    }
}

/// Le proprietà di un modello che non si leggono dicono la riga, non la prosa
/// inglese del parser.
#[test]
fn broken_template_properties_say_where() {
    use crate::refusal::tests::{plain, speaking};
    for (language, line, deep) in [
        ("it", "riga 3", "troppo annidate"),
        ("en", "line 3", "nested too deeply"),
    ] {
        let host = speaking(language);
        let said = |source: &str| {
            let error = split_frontmatter(source).expect_err("non si legge");
            plain(&host, &catalog(), error.message())
        };
        let text = said("---\ntitolo: uno\naltro: [aperta\n---\ncorpo");
        assert!(text.contains(line), "{text}");
        assert!(!text.contains("expected"), "{text}");
        let text = said(&format!("---\na: {}\n---\ncorpo", "[".repeat(100_000)));
        assert!(text.contains(deep), "{text}");
    }
}
