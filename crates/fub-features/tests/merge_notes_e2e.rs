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
