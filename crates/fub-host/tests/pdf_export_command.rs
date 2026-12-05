//! L'esportazione come comando sull'host vero (T79): con l'app aperta la
//! shell si annuncia, la richiesta le arriva come evento, e il PDF che la shell
//! impagina lo scrive il lavoro del core; senza l'app (il server MCP da solo,
//! un processo nuovo sul vault) il comando risponde con un errore tipato che
//! chiede l'app aperta.

#![cfg(feature = "draw")]

use std::time::Duration;

use camino::Utf8PathBuf;
use fub_abi::command::{CommandEffect, InvokeMode};
use fub_abi::event::Event;
use fub_abi::model::DocId;
use fub_abi::transfer::{ExportRequest, ExportSelection};
use fub_abi::PluginError;
use fub_features::pdf_export::command::{
    NS_RICHIESTA, PDF_EXPORT_LISTEN, PDF_EXPORT_NOTE, PDF_PROFILE_DEFAULT, PDF_PROFILE_SAVE,
    TOPIC_RICHIESTA,
};
use fub_features::pdf_export::lavoro::PDF_WRITE_PAGES;
use fub_features::pdf_export::profile::Profilo;
use fub_features::pdf_export::{ElencoPagine, Faccia, Pagina, Pezzo, VERSIONE};
use fub_host::Host;
use serde_json::{json, Value};

fn vault() -> (tempfile::TempDir, Utf8PathBuf) {
    let dir = tempfile::tempdir().unwrap();
    let root = Utf8PathBuf::from_path_buf(dir.path().to_path_buf()).unwrap();
    std::fs::create_dir_all(root.join("Tipi")).unwrap();
    std::fs::write(
        root.join("Tipi/Libro.md"),
        "---\nproperties: [autore]\n---\n",
    )
    .unwrap();
    std::fs::write(
        root.join("Dune.md"),
        "---\ntipo: \"[[Tipi/Libro]]\"\n---\n# Dune\n\nIl deserto.\n",
    )
    .unwrap();
    (dir, root)
}

fn aperto(root: &Utf8PathBuf) -> Host {
    let host = Host::without_watcher();
    host.open(root).expect("il vault si apre");
    host.wait_indexed(None).expect("indicizzato");
    host
}

/// L'elenco che la shell manda dopo aver impaginato: una pagina, una parola.
fn elenco() -> String {
    serde_json::to_string(&ElencoPagine {
        versione: VERSIONE,
        larghezza: 400.0,
        altezza: 300.0,
        titolo: "Dune".into(),
        autore: String::new(),
        lingua: String::new(),
        facce: vec![Faccia {
            famiglia: "Inter Variable".into(),
            file: "/fonts/inter-latin-wght-normal.woff2".into(),
            corsivo: false,
            assi: Vec::new(),
        }],
        pagine: vec![Pagina {
            pezzi: vec![Pezzo::Testo {
                x: 20.0,
                y: 40.0,
                larghezza: 30.0,
                faccia: 0,
                corpo: 12.0,
                colore: [0.0, 0.0, 0.0, 1.0],
                testo: "Dune".into(),
                posizioni: vec![0.0, 8.0, 16.0, 24.0],
                sottolineato: false,
                barrato: false,
                nodo: None,
            }],
            ..Pagina::default()
        }],
        segnalibri: Vec::new(),
        struttura: Vec::new(),
    })
    .unwrap()
}

fn invoca(host: &Host, command: &str, args: Value) -> Result<CommandEffect, PluginError> {
    host.invoke_user_command(None, command, args, InvokeMode::Apply)
        .map(|esito| esito.effect)
}

#[test]
fn senza_l_app_il_comando_chiede_l_app_aperta() {
    let (_dir, root) = vault();
    // Un processo che apre il vault senza una shell che impagina: è ciò che fa
    // il server MCP quando l'app non c'è.
    let host = aperto(&root);
    let errore =
        invoca(&host, PDF_EXPORT_NOTE, json!({ "note": "Dune.md" })).expect_err("nessuno impagina");
    assert!(matches!(errore, PluginError::Unserved(_)), "{errore:?}");
    assert!(!root.join("Dune.pdf").exists());
}

#[test]
fn con_l_app_aperta_la_richiesta_arriva_alla_shell_e_il_pdf_nel_vault() {
    let (_dir, root) = vault();
    let host = aperto(&root);
    let eventi = host.subscribe(None).unwrap();

    // Un profilo predefinito per i libri: la richiesta lo porta con sé.
    let profilo = Profilo::nuovo("Libri");
    let CommandEffect::Custom { payload, .. } = invoca(
        &host,
        PDF_PROFILE_SAVE,
        json!({ "profile": serde_json::to_string(&profilo).unwrap() }),
    )
    .expect("salvato") else {
        panic!("il salvataggio dice l'id");
    };
    let id = payload["id"].as_str().unwrap().to_owned();
    invoca(
        &host,
        PDF_PROFILE_DEFAULT,
        json!({ "id": id, "scope": "type", "note": "Dune.md" }),
    )
    .expect("predefinito per i libri");
    // Il profilo sta nello spazio dati dei disegni.
    assert!(root
        .join(".fub/plugins/fub.draw/profili")
        .join(format!("{id}.json"))
        .exists());

    // La shell si annuncia, poi qualcuno (un agente) chiede l'esportazione.
    invoca(&host, PDF_EXPORT_LISTEN, json!({})).expect("la shell c'è");
    let CommandEffect::Custom { ns, payload } =
        invoca(&host, PDF_EXPORT_NOTE, json!({ "note": "Dune.md" })).expect("la richiesta parte")
    else {
        panic!("la richiesta dice dove arriverà il PDF");
    };
    assert_eq!(ns, NS_RICHIESTA);
    assert_eq!(payload["profile"]["id"], id.as_str());
    assert_eq!(payload["profile"]["from"], "type");

    // La shell la riceve come evento, col profilo intero da impaginare.
    let richiesta = loop {
        let notizia = eventi
            .recv_timeout(Duration::from_secs(30))
            .expect("la richiesta arriva alla shell");
        if let Event::Custom { topic, payload } = notizia.event {
            if topic == TOPIC_RICHIESTA {
                break payload;
            }
        }
    };
    assert_eq!(richiesta["note"], "Dune.md");
    assert_eq!(richiesta["target"], "Dune.pdf");
    assert_eq!(richiesta["profile"]["nome"], "Libri");
    assert_eq!(richiesta["request"], payload["request"]);

    // La shell impagina e manda l'elenco: il lavoro del core scrive il PDF.
    invoca(
        &host,
        PDF_WRITE_PAGES,
        json!({ "pages": elenco(), "target": richiesta["target"], "note": "Dune.md" }),
    )
    .expect("accodato");
    loop {
        let notizia = eventi
            .recv_timeout(Duration::from_secs(60))
            .expect("il lavoro finisce");
        if let Event::JobDone { result, .. } = notizia.event {
            result.expect("il PDF si scrive");
            break;
        }
    }
    let pdf = std::fs::read(root.join("Dune.pdf")).expect("il PDF c'è");
    assert!(pdf.starts_with(b"%PDF-"));
}

/// `export.run` con un id del vecchio PDF di solo testo, come lo manda chi lo
/// chiamava prima di T80 (un agente via MCP, uno script).
fn esporta_col_vecchio(
    host: &Host,
    target: &str,
    note: &[&str],
    mode: InvokeMode,
) -> Result<CommandEffect, PluginError> {
    let request = ExportRequest::new(
        target,
        ExportSelection::Documents(note.iter().map(|doc| DocId::new(*doc)).collect()),
    )
    .with_options(json!({ "with_meta": true }));
    host.invoke_user_command(
        None,
        "export.run",
        json!({ "request_json": serde_json::to_string(&request).unwrap() }),
        mode,
    )
    .map(|esito| esito.effect)
}

/// **I due id vecchi sono sinonimi di `pdf.export_note`** (T80): senza l'app
/// rispondono lo stesso errore tipato del comando nuovo, anche in prova, e
/// non scrivono niente.
#[test]
fn il_vecchio_pdf_senza_l_app_chiede_l_app_aperta() {
    let (_dir, root) = vault();
    let host = aperto(&root);
    for target in ["importers.pdf.single", "importers.pdf"] {
        for mode in [InvokeMode::Apply, InvokeMode::DryRun] {
            let errore = esporta_col_vecchio(&host, target, &["Dune.md"], mode)
                .expect_err("nessuno impagina");
            assert!(
                matches!(errore, PluginError::Unserved(_)),
                "{target}: {errore:?}"
            );
        }
    }
    assert!(!root.join("Dune.pdf").exists());
}

/// Con l'app aperta il vecchio id fa ciò che fa il comando nuovo: la
/// richiesta arriva alla shell col profilo della nota, e il PDF va accanto
/// alla nota col suo nome, come faceva il vecchio esportatore.
#[test]
fn il_vecchio_pdf_con_l_app_aperta_passa_al_comando_nuovo() {
    let (_dir, root) = vault();
    let host = aperto(&root);
    let eventi = host.subscribe(None).unwrap();
    invoca(&host, PDF_EXPORT_LISTEN, json!({})).expect("la shell c'è");

    // In prova: il piano del comando nuovo, nessuna richiesta alla shell.
    let piano = esporta_col_vecchio(
        &host,
        "importers.pdf.single",
        &["Dune.md"],
        InvokeMode::DryRun,
    )
    .expect("il piano");
    assert!(matches!(piano, CommandEffect::Plan(_)), "{piano:?}");

    let CommandEffect::Custom { ns, payload } = esporta_col_vecchio(
        &host,
        "importers.pdf.single",
        &["Dune.md"],
        InvokeMode::Apply,
    )
    .expect("la richiesta parte") else {
        panic!("il sinonimo risponde come il comando nuovo");
    };
    assert_eq!(ns, NS_RICHIESTA);
    assert_eq!(payload["note"], "Dune.md");
    assert_eq!(payload["target"], "Dune.pdf");
    let richiesta = loop {
        let notizia = eventi
            .recv_timeout(Duration::from_secs(30))
            .expect("la richiesta arriva alla shell");
        if let Event::Custom { topic, payload } = notizia.event {
            if topic == TOPIC_RICHIESTA {
                break payload;
            }
        }
    };
    assert_eq!(richiesta["request"], payload["request"]);
    assert_eq!(richiesta["note"], "Dune.md");

    // `importers.pdf`, «un PDF per nota», con una nota sola è la stessa cosa.
    let CommandEffect::Custom { ns, .. } =
        esporta_col_vecchio(&host, "importers.pdf", &["Dune.md"], InvokeMode::Apply)
            .expect("la richiesta parte")
    else {
        panic!("il sinonimo risponde come il comando nuovo");
    };
    assert_eq!(ns, NS_RICHIESTA);
}

/// Più note, o nessuna, sono un errore tipato che dice che cosa fare: il PDF
/// di più note lo fa l'app («Esporta in PDF…» su una cartella), e da fuori si
/// chiede una nota alla volta. Una nota che non c'è la dice la regola del nome
/// scritto (`docs/reference/document-by-name.md`): un `BadArgs` con la frase
/// «nessun documento… si chiama».
#[test]
fn il_vecchio_pdf_con_piu_note_o_nessuna_e_un_errore_tipato() {
    let (_dir, root) = vault();
    std::fs::write(root.join("Arrakis.md"), "# Arrakis\n").unwrap();
    let host = aperto(&root);
    invoca(&host, PDF_EXPORT_LISTEN, json!({})).expect("la shell c'è");
    for target in ["importers.pdf.single", "importers.pdf"] {
        let errore =
            esporta_col_vecchio(&host, target, &["Dune.md", "Arrakis.md"], InvokeMode::Apply)
                .expect_err("una nota alla volta");
        assert!(
            matches!(errore, PluginError::BadArgs(_)),
            "{target}: {errore:?}"
        );
        assert!(errore.to_string().contains(PDF_EXPORT_NOTE), "{errore}");
        let errore = esporta_col_vecchio(&host, target, &[], InvokeMode::Apply)
            .expect_err("niente da esportare");
        assert!(
            matches!(errore, PluginError::BadArgs(_)),
            "{target}: {errore:?}"
        );
    }
    let errore = esporta_col_vecchio(
        &host,
        "importers.pdf.single",
        &["Manca.md"],
        InvokeMode::Apply,
    )
    .expect_err("la nota non c'è");
    assert!(matches!(errore, PluginError::BadArgs(_)), "{errore:?}");
    assert!(
        errore
            .to_string()
            .contains("Nessun documento che questo comando può usare"),
        "{errore}"
    );
}

/// Il campo «Nota» scritto col nome di una nota che sta in una cartella trova
/// la nota (`docs/reference/document-by-name.md`), e nessun errore del comando
/// porta il percorso del disco (segnalazione del collaudo, IMP-618).
#[test]
fn la_nota_in_una_cartella_si_trova_per_nome_e_l_errore_non_dice_il_disco() {
    let (_dir, root) = vault();
    std::fs::create_dir_all(root.join("Newsletter")).unwrap();
    std::fs::write(
        root.join("Newsletter/Tagliatelle al ragù bianco.md"),
        "# Tagliatelle\n\nPrimo.\nSecondo.\n",
    )
    .unwrap();
    let host = aperto(&root);
    invoca(&host, PDF_EXPORT_LISTEN, json!({})).expect("la shell c'è");
    for scritto in ["Tagliatelle al ragù bianco", "tagliatelle al ragù bianco "] {
        for mode in [InvokeMode::DryRun, InvokeMode::Apply] {
            let esito = host
                .invoke_user_command(None, PDF_EXPORT_NOTE, json!({ "note": scritto }), mode)
                .unwrap_or_else(|errore| panic!("{scritto:?}: {errore:?} · {errore}"));
            if let CommandEffect::Custom { payload, .. } = esito.effect {
                assert_eq!(payload["note"], "Newsletter/Tagliatelle al ragù bianco.md");
                assert_eq!(
                    payload["target"],
                    "Newsletter/Tagliatelle al ragù bianco.pdf"
                );
            }
        }
    }
    let disco = root.as_str();
    for scritto in ["Manca del tutto", "Newsletter/Manca", "Newsletter"] {
        let errore = invoca(&host, PDF_EXPORT_NOTE, json!({ "note": scritto }))
            .expect_err("la nota non c'è");
        let detto = format!("{errore} · {errore:?}");
        assert!(!detto.contains(disco), "{scritto:?}: {detto}");
    }
}

/// **Una cartella in sola lettura** (segnalazione del collaudo UX-720): lo
/// spazio «Esporta in PDF» chiede di sostituire un PDF che c'è in una cartella
/// dove non si scrive. Il lavoro finisce con un errore tipato, che non porta
/// il percorso del disco, e il PDF di prima resta com'era, byte per byte; un
/// PDF nuovo nella stessa cartella non lascia niente, nemmeno un file a metà.
#[cfg(unix)]
#[test]
fn una_cartella_in_sola_lettura_e_un_errore_e_il_pdf_di_prima_resta() {
    use std::os::unix::fs::PermissionsExt;

    let (_dir, root) = vault();
    let cartella = root.join("Uscite");
    std::fs::create_dir_all(&cartella).unwrap();
    let vecchio = b"%PDF-1.7 il PDF di prima".to_vec();
    std::fs::write(cartella.join("Dune.pdf"), &vecchio).unwrap();
    let host = aperto(&root);
    let eventi = host.subscribe(None).unwrap();

    std::fs::set_permissions(&cartella, std::fs::Permissions::from_mode(0o555)).unwrap();
    // Chi scrive comunque (root, certi file system) non prova niente.
    if std::fs::write(cartella.join(".prova"), b"").is_ok() {
        std::fs::remove_file(cartella.join(".prova")).unwrap();
        std::fs::set_permissions(&cartella, std::fs::Permissions::from_mode(0o755)).unwrap();
        eprintln!("la cartella si scrive anche in sola lettura: prova saltata");
        return;
    }

    let disco = root.as_str().to_owned();
    for (target, replace) in [("Uscite/Dune.pdf", true), ("Uscite/Nuovo.pdf", false)] {
        invoca(
            &host,
            PDF_WRITE_PAGES,
            json!({ "pages": elenco(), "target": target, "replace": replace, "note": "Dune.md" }),
        )
        .expect("accodato: la cartella si controlla quando si scrive");
        let esito = loop {
            let notizia = eventi
                .recv_timeout(Duration::from_secs(60))
                .expect("il lavoro finisce");
            if let Event::JobDone { result, .. } = notizia.event {
                break result;
            }
        };
        let errore = esito.expect_err("la cartella non si scrive");
        let detto = format!("{errore} · {errore:?}");
        assert!(!detto.contains(&disco), "{target}: {detto}");
        // Dice il nome nel vault, che chi legge l'avviso riconosce.
        assert!(errore.to_string().contains(target), "{target}: {errore:?}");
    }
    std::fs::set_permissions(&cartella, std::fs::Permissions::from_mode(0o755)).unwrap();

    assert_eq!(std::fs::read(cartella.join("Dune.pdf")).unwrap(), vecchio);
    let rimasti: Vec<String> = std::fs::read_dir(&cartella)
        .unwrap()
        .map(|voce| voce.unwrap().file_name().to_string_lossy().into_owned())
        .collect();
    assert_eq!(rimasti, vec!["Dune.pdf".to_owned()]);
}
