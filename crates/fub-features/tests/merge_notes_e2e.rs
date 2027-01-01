#![cfg(feature = "template")]
//! Unione di note end-to-end attraverso il kernel vero: il testo, i link che
//! puntavano alle sorgenti e l'annullamento in un colpo solo.

use crate::template_e2e::Vault;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::Actor;
use fub_abi::model::DocId;
use fub_features::NOTES_MERGE;
#[cfg(all(feature = "properties", feature = "commands"))]
use fub_features::VAULT_UNDO;

/// **Una sorgente che altri citano si unisce, e i loro link la seguono** (6.4):
/// prima l'unione si rifiutava e lasciava all'utente la riscrittura a mano.
/// Il nome, il titolo dentro la nota e l'alias restano quelli scritti; il link
/// markdown col path cambia path; la sorgente va nel cestino.
#[test]
fn merge_moves_the_incoming_links_onto_the_destination() {
    let vault = Vault::new();
    vault.put("source.md", "# Parte\nsource text");
    vault.put("target.md", "target text");
    vault.put(
        "reader.md",
        "See [[source]], [[source#Parte|la parte]] and [md](source.md#parte)",
    );
    let mut ws = vault.open();
    let args = serde_json::json!({"from":["source.md"], "into":"target.md"});
    let CommandEffect::Plan(plan) = ws
        .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
        .expect("the plan")
        .effect
    else {
        panic!("a merge plans first");
    };
    let planned: Vec<&str> = plan.edits.iter().map(|edit| edit.doc.as_str()).collect();
    assert_eq!(
        planned,
        ["target.md", "reader.md"],
        "the plan names the reader too"
    );
    assert_eq!(
        ws.read_source(&DocId::new("reader.md")).unwrap(),
        "See [[source]], [[source#Parte|la parte]] and [md](source.md#parte)",
        "a dry run writes nothing"
    );

    ws.invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
        .expect("the merge");
    assert_eq!(
        ws.read_source(&DocId::new("reader.md")).unwrap(),
        "See [[target]], [[target#Parte|la parte]] and [md](target.md#parte)"
    );
    assert_eq!(
        ws.read_source(&DocId::new("target.md")).unwrap(),
        "target text\n\n# Parte\nsource text"
    );
    assert!(!ws.documents().contains(&DocId::new("source.md")));
}

/// I link della sorgente a sé stessa entrano nella destinazione e lì puntano
/// alla destinazione: lasciarli com'erano li avrebbe resi rotti al cestino.
#[test]
fn a_merged_self_link_points_at_its_new_home() {
    let vault = Vault::new();
    vault.put("source.md", "Back to [[source]]");
    vault.put("target.md", "Already [[source]]");
    let mut ws = vault.open();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from":["source.md"], "into":"target.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("the merge");
    assert_eq!(
        ws.read_source(&DocId::new("target.md")).unwrap(),
        "Already [[target]]\n\nBack to [[target]]"
    );
    assert!(!ws.documents().contains(&DocId::new("source.md")));
}

/// Una sorgente che ne cita un'altra dello stesso lotto: il suo link cambia
/// mentre l'unione la aspetta, e non per questo è «cambiata da qualcun altro».
#[test]
fn a_source_that_cites_another_source_still_merges() {
    let vault = Vault::new();
    vault.put("a.md", "A text");
    vault.put("b.md", "B cites [[a]]");
    vault.put("target.md", "T");
    let mut ws = vault.open();
    let outcome = ws
        .invoke_command(
            NOTES_MERGE,
            serde_json::json!({"from":["a.md", "b.md"], "into":"target.md"}),
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("the merge");
    assert!(
        outcome
            .partial
            .as_ref()
            .is_none_or(|partial| partial.failures.is_empty()),
        "{:?}",
        outcome.partial
    );
    assert_eq!(
        ws.read_source(&DocId::new("target.md")).unwrap(),
        "T\n\nA text\n\nB cites [[target]]"
    );
    assert!(!ws.documents().contains(&DocId::new("a.md")));
    assert!(!ws.documents().contains(&DocId::new("b.md")));
}

/// Tenere la sorgente lascia i link dove sono: puntano ancora a una nota che
/// c'è.
#[test]
fn a_kept_source_keeps_its_links() {
    let vault = Vault::new();
    vault.put("source.md", "source text");
    vault.put("target.md", "target text");
    vault.put("reader.md", "See [[source]]");
    let mut ws = vault.open();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from":["source.md"], "into":"target.md", "trash": false}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("the merge");
    assert_eq!(
        ws.read_source(&DocId::new("reader.md")).unwrap(),
        "See [[source]]"
    );
    assert_eq!(
        ws.read_source(&DocId::new("source.md")).unwrap(),
        "source text"
    );
}

/// Un annulla solo riporta tutto: il testo della destinazione, i link di chi
/// citava la sorgente e la sorgente stessa.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn one_undo_takes_back_the_merge_and_its_links() {
    let vault = Vault::new();
    vault.put("source.md", "source text");
    vault.put("target.md", "target text");
    vault.put("reader.md", "See [[source]]");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from":["source.md"], "into":"target.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("the merge");
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("one undo");
    assert_eq!(
        ws.read_source(&DocId::new("reader.md")).unwrap(),
        "See [[source]]"
    );
    assert_eq!(
        ws.read_source(&DocId::new("target.md")).unwrap(),
        "target text"
    );
    assert_eq!(
        ws.read_source(&DocId::new("source.md")).unwrap(),
        "source text"
    );
}

/// Una sorgente che ne citava un'altra si riscrive prima di andare nel
/// cestino: l'annulla la ripristina prima di disfare quell'edit, così il kernel
/// non rifiuta il giro per conflitto e tutte e tre tornano al testo di partenza.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn annullare_riporta_una_sorgente_che_ne_citava_un_altra() {
    let vault = Vault::new();
    vault.put("a.md", "A text");
    vault.put("b.md", "B cites [[a]]");
    vault.put("target.md", "T");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from": ["a.md", "b.md"], "into": "target.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("l'unione riesce");
    let undone = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("un annulla solo riesce");
    assert!(undone.partial.is_none(), "{:?}", undone.partial);
    assert_eq!(ws.read_source(&DocId::new("a.md")).unwrap(), "A text");
    assert_eq!(
        ws.read_source(&DocId::new("b.md")).unwrap(),
        "B cites [[a]]"
    );
    assert_eq!(ws.read_source(&DocId::new("target.md")).unwrap(), "T");
}

/// Lo stesso vale se la sorgente che cita entra per prima: il link si riscrive
/// nella destinazione e l'annulla riporta comunque tutte e tre al testo di
/// partenza.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn annullare_riporta_una_sorgente_che_ne_citava_un_altra_anche_in_ordine_inverso() {
    let vault = Vault::new();
    vault.put("a.md", "A text");
    vault.put("b.md", "B cites [[a]]");
    vault.put("target.md", "T");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from": ["b.md", "a.md"], "into": "target.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("l'unione riesce");
    let undone = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect("un annulla solo riesce");
    assert!(undone.partial.is_none(), "{:?}", undone.partial);
    assert_eq!(ws.read_source(&DocId::new("a.md")).unwrap(), "A text");
    assert_eq!(
        ws.read_source(&DocId::new("b.md")).unwrap(),
        "B cites [[a]]"
    );
    assert_eq!(ws.read_source(&DocId::new("target.md")).unwrap(), "T");
}

/// Gli edit sui documenti rimasti nel vault restano in testa all'annulla: se la
/// destinazione cambia dopo l'unione, il controllo delle revisioni ferma tutto
/// prima di ripristinare le sorgenti dal cestino.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn annullare_non_tocca_niente_se_la_destinazione_e_cambiata() {
    let vault = Vault::new();
    vault.put("a.md", "A text");
    vault.put("b.md", "B cites [[a]]");
    vault.put("target.md", "T");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from": ["a.md", "b.md"], "into": "target.md"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("l'unione riesce");
    let later = format!(
        "{}\nScritto dopo.",
        ws.read_source(&DocId::new("target.md")).unwrap()
    );
    ws.write_document(
        &DocId::new("target.md"),
        &later,
        fub_abi::edit::WriteBase::Dictated,
    )
    .expect("scrive");
    let error = ws
        .invoke_command(
            VAULT_UNDO,
            serde_json::Value::Null,
            InvokeMode::Apply,
            Actor::User,
        )
        .expect_err("la destinazione è cambiata dopo l'unione");
    assert!(
        matches!(error, fub_abi::PluginError::Conflict(_)),
        "{error:?}"
    );
    assert_eq!(ws.read_source(&DocId::new("target.md")).unwrap(), later);
    assert!(!ws.documents().contains(&DocId::new("a.md")));
    assert!(!ws.documents().contains(&DocId::new("b.md")));
}

/// Una sorgente nominata due volte in `from` entra una volta sola: senza
/// cestino il testo non si duplica, col cestino il secondo giro non fallisce.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn una_sorgente_ripetuta_entra_una_volta_sola() {
    for (trash, args) in [
        (
            false,
            serde_json::json!({"from": ["a.md", "a.md"], "into": "target.md", "trash": false}),
        ),
        (
            true,
            serde_json::json!({"from": ["a.md", "a.md"], "into": "target.md"}),
        ),
    ] {
        let vault = Vault::new();
        vault.put("a.md", "A text");
        vault.put("target.md", "T");
        let mut ws = vault.open_with_properties();
        let outcome = ws
            .invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
            .expect("l'unione riesce");
        assert!(
            outcome.partial.is_none(),
            "trash={trash}: {:?}",
            outcome.partial
        );
        assert_eq!(
            ws.read_source(&DocId::new("target.md")).unwrap(),
            "T\n\nA text",
            "trash={trash}"
        );
        assert_eq!(
            ws.documents().contains(&DocId::new("a.md")),
            !trash,
            "trash={trash}"
        );
    }
}

/// **L'unione tiene l'ordine delle sorgenti, in testa come in coda** (difetto
/// I20), ed è il testo che il piano aveva mostrato.
///
/// In testa ogni corpo entrava all'offset 0 uno dopo l'altro, quindi ciascuno
/// sopra il precedente: `[a, b, c]` diventava `c`, `b`, `a`.
#[test]
fn merge_keeps_the_order_of_its_sources_and_of_its_plan() {
    for (mode, target, expected) in [
        (
            "prepend",
            "Target Content",
            "Content A\n\nContent B\n\nContent C\n\nTarget Content",
        ),
        (
            "prepend",
            "---\nt: T\n---\nTarget Content",
            "---\nt: T\n---\nContent A\n\nContent B\n\nContent C\n\nTarget Content",
        ),
        (
            "append",
            "Target Content",
            "Target Content\n\nContent A\n\nContent B\n\nContent C",
        ),
    ] {
        let vault = Vault::new();
        vault.put("a.md", "Content A");
        vault.put("b.md", "Content B");
        vault.put("c.md", "Content C");
        vault.put("target.md", target);
        let mut ws = vault.open();
        let args = serde_json::json!({
            "from": ["a.md", "b.md", "c.md"], "into": "target.md", "mode": mode, "trash": false,
        });
        let plan = ws
            .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
            .unwrap();
        let CommandEffect::Plan(plan) = plan.effect else {
            panic!("a dry run plans: {:?}", plan.effect);
        };
        let [insert] = plan.edits[0].edit.edits.as_slice() else {
            panic!("one insertion: {:?}", plan.edits);
        };
        let mut planned = target.to_string();
        planned.replace_range(insert.span.start..insert.span.end, &insert.text);
        assert_eq!(planned, expected, "{mode}: the plan");

        ws.invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
            .unwrap();
        assert_eq!(
            ws.read_source(&DocId::new("target.md")).unwrap(),
            expected,
            "{mode}: what the merge wrote is not what its plan showed"
        );
    }
}

/// **In testa vuol dire in testa al contenuto**: dopo il BOM e il frontmatter
/// della destinazione, che restano dove un lettore li cerca. Il BOM di una
/// sorgente non entra in mezzo al testo, e una sorgente che ha soltanto il BOM è
/// vuota. La riga vuota dopo il frontmatter resta sua, un `---` indentato
/// dentro un valore YAML non lo chiude, e conta anche un frontmatter che il
/// provider non sa leggere. Un frontmatter non chiuso, o in una
/// prosa che non lo legge, è testo, e il corpo va prima.
///
/// L'offset 0 è prima del BOM: il corpo entrava lì, il frontmatter non era più
/// in testa e le sue proprietà diventavano testo.
#[test]
fn a_prepended_merge_goes_after_the_bom_and_the_frontmatter() {
    for (into, target, expected) in [
        (
            "target.md",
            "\u{feff}---\ntitle: T\n---\nTarget Content",
            "\u{feff}---\ntitle: T\n---\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\r\ntitle: T\r\n---\r\nTarget Content",
            "---\r\ntitle: T\r\n---\r\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\ntitle: T\n---",
            "---\ntitle: T\n---\nContent A\n\n",
        ),
        (
            "target.md",
            "\u{feff}Target Content",
            "\u{feff}Content A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\nt: T\n---\n\nTarget Content",
            "---\nt: T\n---\n\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\r\nt: T\r\n---\r\n\r\nTarget Content",
            "---\r\nt: T\r\n---\r\n\r\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\ndesc: |\n  ---\nt: T\n---\nTarget Content",
            "---\ndesc: |\n  ---\nt: T\n---\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\n[non letto\n---\nTarget Content",
            "---\n[non letto\n---\nContent A\n\nTarget Content",
        ),
        (
            "target.md",
            "---\nnon chiuso\nTarget Content",
            "Content A\n\n---\nnon chiuso\nTarget Content",
        ),
        (
            "target.txt",
            "\u{feff}---\ntitle: T\n---\nTarget Content",
            "\u{feff}Content A\n\n---\ntitle: T\n---\nTarget Content",
        ),
    ] {
        let vault = Vault::new();
        vault.put("a.md", "\u{feff}Content A");
        vault.put("vuota.md", "\u{feff}\n");
        vault.put(into, target);
        let mut ws = vault.open();
        let args = serde_json::json!({
            "from": ["a.md", "vuota.md"], "into": into, "mode": "prepend", "trash": true,
        });
        let plan = ws
            .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
            .unwrap();
        let CommandEffect::Plan(plan) = plan.effect else {
            panic!("a dry run plans: {:?}", plan.effect);
        };
        let [insert] = plan.edits[0].edit.edits.as_slice() else {
            panic!("one insertion: {:?}", plan.edits);
        };
        let mut planned = target.to_string();
        planned.replace_range(insert.span.start..insert.span.end, &insert.text);
        assert_eq!(planned, expected, "{target:?}: the plan");

        ws.invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
            .unwrap();
        assert_eq!(
            ws.read_source(&DocId::new(into)).unwrap(),
            expected,
            "{target:?}: what the merge wrote"
        );
        assert!(
            !ws.documents().contains(&DocId::new("a.md")),
            "{target:?}: the merged source goes to the trash"
        );
    }
}

/// L'undo di un'unione in testa toglie i corpi nell'ordine inverso a quello in
/// cui sono entrati, e la destinazione torna com'era.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn one_undo_takes_a_prepended_merge_back_out() {
    let vault = Vault::new();
    vault.put("a.md", "Content A");
    vault.put("b.md", "Content B");
    vault.put("target.md", "Target Content");
    let mut ws = vault.open_with_properties();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from": ["a.md", "b.md"], "into": "target.md", "mode": "prepend", "trash": false}),
        InvokeMode::Apply,
        Actor::User,
    )
    .unwrap();
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("one undo");
    assert_eq!(
        ws.read_source(&DocId::new("target.md")).unwrap(),
        "Target Content"
    );
}

/// Il piano di un'unione dice dove finisce il testo: se la destinazione non si
/// legge, non si sa dov'è la fine, e un piano che inserisse all'inizio
/// mentirebbe su ciò che l'applicazione farebbe.
#[test]
fn merge_dry_run_on_an_unreadable_target_plans_nothing() {
    let vault = Vault::new();
    vault.put("source.md", "source text");
    std::fs::write(vault.root.join("target.md"), b"target \xff text").unwrap();
    let mut ws = vault.open();
    let outcome = ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from":["source.md"], "into":"target.md", "trash": false}),
        InvokeMode::DryRun,
        Actor::User,
    );
    assert!(
        matches!(outcome, Err(fub_abi::PluginError::Io(_))),
        "{outcome:?}"
    );
}

/// Il campo «Documento» scritto a mano (#486): la destinazione dell'unione è
/// la sola nota che si chiama così, maiuscole o no.
#[test]
fn a_merge_into_a_note_written_by_name() {
    let vault = Vault::new();
    vault.put("source.md", "source text");
    vault.put("Cartella/Target.md", "target text");
    let mut ws = vault.open();
    ws.invoke_command(
        NOTES_MERGE,
        serde_json::json!({"from":["source.md"], "into":"target"}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("il nome nomina la sola nota");
    assert_eq!(
        ws.read_source(&DocId::new("Cartella/Target.md")).unwrap(),
        "target text\n\nsource text"
    );
}

/// Unisce le sorgenti in `target.md`; l'anteprima sulla destinazione deve dire
/// il testo che poi si trova.
#[cfg(all(feature = "properties", feature = "commands"))]
fn merged(target: &str, sources: &[(&str, &str)], mode: &str) -> (String, String) {
    let vault = Vault::new();
    vault.put("target.md", target);
    for (name, text) in sources {
        vault.put(name, text);
    }
    let mut ws = vault.open_with_properties();
    let from: Vec<&str> = sources.iter().map(|(name, _)| *name).collect();
    let args = serde_json::json!({ "from": from, "into": "target.md", "mode": mode });
    let CommandEffect::Plan(plan) = ws
        .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
        .expect("il piano")
        .effect
    else {
        panic!("un piano");
    };
    let into = DocId::new("target.md");
    let mut edits: Vec<_> = plan
        .edits
        .into_iter()
        .filter(|planned| planned.doc == into)
        .flat_map(|planned| planned.edit.edits)
        .collect();
    edits.sort_by_key(|edit| std::cmp::Reverse(edit.span.start));
    let mut foreseen = target.to_string();
    for edit in edits {
        foreseen.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    let outcome = ws
        .invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
        .expect("l'unione");
    assert!(outcome.partial.is_none(), "{:?}", outcome.partial);
    let text = ws.read_source(&into).unwrap();
    assert_eq!(foreseen, text, "l'anteprima dice ciò che succede");
    ws.invoke_command(
        VAULT_UNDO,
        serde_json::Value::Null,
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("un annullamento solo");
    assert_eq!(ws.read_source(&into).unwrap(), target);
    for (name, source) in sources {
        assert_eq!(&ws.read_source(&DocId::new(*name)).unwrap(), source);
    }
    let said = outcome.notify.map(|text| format!("{text:?}"));
    (text, said.unwrap_or_default())
}

/// **Le proprietà di una sorgente non diventano testo**: quelle che mancano
/// entrano fra le proprietà, com'erano scritte; gli elenchi si uniscono; dove
/// c'è già un valore, resta quello e il messaggio lo dice.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn the_properties_of_a_source_join_those_of_the_destination() {
    let (text, said) = merged(
        "---\ntags:\n  - uno # mio\nstato: aperto\n---\nT\n",
        &[
            (
                "a.md",
                "---\ntitle: A\ntags: [uno, due]\nstato: chiuso\nvoto: 007 # note\nlungo: |\n  una\n  due\n---\n\n# A\n",
            ),
            ("b.md", "---\ntags: [tre]\nvoto: 9\n---\nB"),
        ],
        "append",
    );
    assert_eq!(
        text,
        "---\ntags:\n  - uno # mio\n  - \"due\"\n  - \"tre\"\nstato: aperto\nvoto: 007 # note\nlungo: |\n  una\n  due\n---\nT\n\n\n# A\n\n\nB"
    );
    for key in ["title", "stato", "voto"] {
        assert!(said.contains(key), "{key}: {said}");
    }
}

#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_destination_without_properties_receives_them() {
    let sources = [("a.md", "---\nstato: aperto\n---\nA"), ("b.md", "B")];
    let (text, _) = merged("\u{feff}T", &sources, "append");
    assert_eq!(text, "\u{feff}---\nstato: aperto\n---\nT\n\nA\n\nB");
    let (text, _) = merged("T", &sources, "prepend");
    assert_eq!(text, "---\nstato: aperto\n---\nA\n\nB\n\nT");
    // Una nota di sole proprietà non aggiunge righe al testo.
    let (text, _) = merged("T", &[("a.md", "---\nx: 1\n---\n")], "append");
    assert_eq!(text, "---\nx: 1\n---\nT");
}

/// Proprietà che non si leggono restano nel testo, parola per parola.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn unreadable_properties_stay_in_the_text() {
    let broken = "---\na: [1\n---\nA";
    let (text, _) = merged("T", &[("a.md", broken)], "append");
    assert_eq!(text, format!("T\n\n{broken}"));
}

/// Due note con la nota a piè di pagina «1» restano due note diverse.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn footnotes_with_the_same_label_stay_apart() {
    let sources = [
        ("a.md", "A[^1].\n\n[^1]: Di a.\n"),
        ("b.md", "B[^1] e [^2].\n\n[^1]: Di b.\n\n[^2]: Altra.\n"),
    ];
    let target = "T[^1].\n\n[^1]: Di t.\n";
    for mode in ["append", "prepend"] {
        let (text, _) = merged(target, &sources, mode);
        for said in ["Di t.", "Di a.", "Di b.", "Altra."] {
            let line = text
                .lines()
                .find(|line| line.ends_with(&format!("]: {said}")))
                .expect("la definizione");
            let label = line.split_once(':').expect("un'etichetta").0;
            assert_eq!(text.matches(label).count(), 2, "{said}: {text}");
        }
    }
}

/// L'anteprima dice anche i link che la sorgente ha verso sé stessa e verso le
/// altre che entrano con lei.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn the_plan_foresees_the_links_between_the_sources() {
    let (text, _) = merged(
        "T",
        &[("a.md", "A di [[a]] e [[b]]"), ("b.md", "B di [[a#X]]")],
        "append",
    );
    assert_eq!(
        text,
        "T\n\nA di [[target]] e [[target]]\n\nB di [[target#X]]"
    );
}

/// Un link fra le proprietà che entrano segue la nota come quelli del testo.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn the_links_in_the_joined_properties_follow_too() {
    let (text, _) = merged(
        "T",
        &[
            ("a.md", "---\nvedi: \"[[b]]\"\n---\nA di [[b]]"),
            ("b.md", "B"),
        ],
        "append",
    );
    assert_eq!(
        text,
        "---\nvedi: \"[[target]]\"\n---\nT\n\nA di [[target]]\n\nB"
    );
}

/// Anche chi resta fuori dall'unione e nomina la sorgente in una proprietà la
/// segue: il cestino lo lascerebbe con un collegamento rotto. Il piano lo dice,
/// una volta per nota, e un solo annulla riporta tutto.
#[cfg(all(feature = "properties", feature = "commands"))]
#[test]
fn a_reader_that_names_the_source_in_a_property_follows_it() {
    let vault = Vault::new();
    let before = "---\nvedi: \"[[source|la fonte]]\"\naltri:\n  - \"[[source#Parte]]\"\n  - \"[[altra]]\"\n---\nE [[source]]";
    vault.put("source.md", "# Parte\ntesto");
    vault.put("altra.md", "altra");
    vault.put("target.md", "T");
    vault.put("reader.md", before);
    vault.put("solo.md", "---\nvedi: \"[[source]]\"\n---\n");
    let mut ws = vault.open_with_properties();
    let args = serde_json::json!({"from":["source.md"], "into":"target.md"});
    let CommandEffect::Plan(plan) = ws
        .invoke_command(NOTES_MERGE, args.clone(), InvokeMode::DryRun, Actor::User)
        .expect("the plan")
        .effect
    else {
        panic!("a merge plans first");
    };
    let planned: Vec<&str> = plan.edits.iter().map(|edit| edit.doc.as_str()).collect();
    assert_eq!(planned, ["target.md", "reader.md", "solo.md"]);

    ws.invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
        .expect("the merge");
    let text = |ws: &fub_kernel::Workspace, doc: &str| ws.read_source(&DocId::new(doc)).unwrap();
    assert_eq!(
        text(&ws, "reader.md"),
        "---\nvedi: \"[[target|la fonte]]\"\naltri:\n  - \"[[target#Parte]]\"\n  - \"[[altra]]\"\n---\nE [[target]]"
    );
    assert_eq!(text(&ws, "solo.md"), "---\nvedi: \"[[target]]\"\n---\n");

    ws.invoke_command(
        VAULT_UNDO,
        serde_json::json!({}),
        InvokeMode::Apply,
        Actor::User,
    )
    .expect("the undo");
    assert_eq!(text(&ws, "reader.md"), before);
    assert_eq!(text(&ws, "solo.md"), "---\nvedi: \"[[source]]\"\n---\n");
    assert_eq!(text(&ws, "source.md"), "# Parte\ntesto");
    assert_eq!(text(&ws, "target.md"), "T");
}

/// Un codice o un commento non chiuso in fondo a una nota prenderebbe per sé le
/// note che l'unione gli mette dopo.
#[test]
fn an_open_block_does_not_swallow_the_notes_merged_after_it() {
    let merged = |args: serde_json::Value| {
        let vault = Vault::new();
        vault.put("a.md", "<!-- appunto");
        vault.put("b.md", "B");
        vault.put("target.md", "~~~\ncodice\n");
        let mut ws = vault.open();
        ws.invoke_command(NOTES_MERGE, args, InvokeMode::Apply, Actor::User)
            .expect("the merge");
        ws.read_source(&DocId::new("target.md")).unwrap()
    };
    let args = serde_json::json!({"from":["a.md", "b.md"], "into":"target.md"});
    assert_eq!(
        merged(args.clone()),
        "~~~\ncodice\n~~~\n\n<!-- appunto\n-->\n\nB"
    );
    // Un separatore che non va a capo lascia sola la riga che chiude.
    let mut spaced = args.clone();
    spaced["separator"] = " ".into();
    assert_eq!(merged(spaced), "~~~\ncodice\n~~~\n <!-- appunto\n-->\n B");
    let mut first = args;
    first["mode"] = "prepend".into();
    let after = merged(first);
    assert!(after.contains("<!-- appunto\n-->\n"), "{after:?}");
    assert!(after.ends_with("~~~\ncodice\n"), "{after:?}");
}
