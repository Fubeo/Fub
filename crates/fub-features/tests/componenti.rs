//! **La mappa dei componenti si costruisce, e dice ciò che dice il codice.**
//!
//! `fub_features::componenti::righe` è un dato fisso: che la mappa che ne esce
//! non abbia cicli né requisiti senza nessuno che li offra si prova qui, in
//! ogni combinazione di feature che si compila, e non a runtime. Le righe delle
//! feature ufficiali si confrontano con l'inventario da cui `fub_host::mount`
//! le monta.

use std::collections::BTreeSet;

use fub_abi::Delivery;
#[cfg(feature = "lavagna")]
use fub_componenti::ErroreMappa;
use fub_features::componenti::{self, Riga, NUCLEO, SOLO_DELLA_MAPPA};

#[test]
fn la_mappa_si_costruisce() {
    if let Err(errore) = componenti::prova_mappa() {
        panic!("la mappa dei componenti di questa build non si costruisce: {errore}");
    }
    let mappa = componenti::mappa();
    for id in NUCLEO {
        assert!(mappa.componente(id).is_some(), "il nucleo nomina «{id}»");
    }
}

#[test]
fn gli_id_sono_unici_e_tutti_inclusi() {
    let righe = componenti::righe();
    let mut visti = BTreeSet::new();
    for riga in &righe {
        assert!(visti.insert(riga.id), "«{}» compare due volte", riga.id);
        assert_eq!(
            riga.delivery,
            Delivery::Included,
            "«{}»: in K1 tutto è incluso",
            riga.id
        );
        assert_eq!(
            riga.nome,
            format!("component.{}.name", riga.id.strip_prefix("fub.").unwrap()),
            "la chiave del nome di «{}»",
            riga.id
        );
    }
}

/// Un requisito che una build parziale non compila non è un panic a runtime:
/// la mappa non si costruisce, e l'errore nomina chi e che cosa.
///
/// La riga che lo prova è la Lavagna, che richiede la Penna: senza la sua
/// cargo feature la domanda non ha un soggetto.
#[test]
#[cfg(feature = "lavagna")]
fn un_requisito_spento_e_un_errore_chiaro() {
    let righe: Vec<_> = componenti::righe()
        .into_iter()
        .filter(|riga| riga.id != "fub.penna")
        .map(|riga| riga.componente())
        .collect();
    let errore = fub_componenti::Mappa::nuova(righe, NUCLEO).unwrap_err();
    assert_eq!(
        errore,
        ErroreMappa::RequisitoSenzaOfferta {
            di: "fub.lavagna".into(),
            requisito: "fub.penna".into(),
        }
    );
    assert_eq!(
        errore.to_string(),
        "«fub.lavagna» richiede «fub.penna», che nessun componente è né offre"
    );
}

/// Ogni voce di `ui` è una cartella del client.
#[test]
fn ogni_ui_e_una_cartella_del_client() {
    let client = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../apps/client/src");
    let mut viste = 0;
    for riga in componenti::righe() {
        for pezzo in riga.ui {
            assert!(
                client.join(pezzo).is_dir(),
                "«{}» carica «{pezzo}», che non è una cartella sotto apps/client/src/",
                riga.id
            );
            viste += 1;
        }
    }
    assert!(
        viste > 0,
        "nessuna riga dichiara una ui: il presidio non guarda niente"
    );
}

/// Nessun bundle è di supporto: un componente di supporto si spegne quando
/// nessuno lo richiede, ed è un cambiamento visibile.
#[test]
fn nessun_bundle_e_di_supporto() {
    for riga in componenti::righe() {
        assert!(
            !(riga.bundle && riga.gruppo == "supporto"),
            "«{}» è un bundle nel gruppo `supporto`",
            riga.id
        );
    }
}

/// Ciò che sta solo nella mappa è davvero una riga senza bundle o del nucleo,
/// e il perché è scritto.
#[test]
fn i_requisiti_solo_della_mappa_hanno_un_perche() {
    let righe = componenti::righe();
    for (id, perche) in SOLO_DELLA_MAPPA {
        assert!(!perche.is_empty(), "«{id}» senza perché");
        if let Some(riga) = righe.iter().find(|riga| riga.id == *id) {
            assert!(
                !riga.bundle || NUCLEO.contains(id),
                "«{id}» è un bundle fuori dal nucleo: il suo requisito va nel manifest"
            );
        }
    }
}

/// Ogni feature ufficiale ha la sua riga, e la riga dice ciò che dice
/// l'inventario: id, cargo feature, `provides`, e i `requires` del manifest.
#[test]
fn ogni_feature_ufficiale_e_una_riga() {
    let righe = componenti::righe();
    let riga = |id: &str| -> &Riga {
        righe
            .iter()
            .find(|riga| riga.id == id)
            .unwrap_or_else(|| panic!("«{id}» è nell'inventario e non nella mappa"))
    };
    for feature in fub_features::every_official_feature() {
        let riga = riga(feature.id);
        assert!(riga.bundle, "«{}» è un bundle", feature.id);
        assert_eq!(riga.cargo_feature, feature.id.strip_prefix("fub."));
        assert_eq!(
            riga.provides, feature.provides,
            "provides di «{}»",
            feature.id
        );
        assert_eq!(
            riga.requires_del_manifest(),
            feature.requires,
            "requires di «{}», tolti quelli solo della mappa",
            feature.id
        );
    }
    let ufficiali = fub_features::every_official_feature().len();
    let note = righe
        .iter()
        .filter(|riga| riga.gruppo == "scrivere" && riga.requires.contains(&"fub.markdown"))
        .count();
    // Disegni e Lavagna non sono feature delle note: stanno in `disegnare` e
    // in `pensare`.
    let disegni = usize::from(cfg!(feature = "draw"));
    let lavagna = usize::from(cfg!(feature = "lavagna"));
    assert_eq!(
        note + disegni + lavagna,
        ufficiali,
        "ogni feature ufficiale delle note richiede le note"
    );
}

/// Ogni id di un profilo è una riga della mappa, oppure sta nel suo «arriva
/// con…», che lo rende «più avanti»: un profilo non nomina niente a caso.
#[test]
fn ogni_id_dei_profili_esiste_o_e_piu_avanti() {
    let mappa = componenti::mappa();
    let profili = componenti::profili();
    let mut nomi = BTreeSet::new();
    for profilo in &profili {
        assert!(nomi.insert(profilo.nome), "«{}» due volte", profilo.nome);
        assert_eq!(profilo.etichetta, format!("profile.{}.name", profilo.nome));
        for id in &profilo.componenti {
            assert!(
                mappa.componente(id).is_some(),
                "«{}» sceglie «{id}», che la mappa non ha",
                profilo.nome
            );
        }
        for id in &profilo.arriva_con {
            assert!(
                mappa.componente(id).is_none(),
                "«{}» aspetta «{id}», che c'è già",
                profilo.nome
            );
        }
    }
    let piu_avanti: BTreeSet<&str> = profili
        .iter()
        .filter(|profilo| profilo.piu_avanti())
        .map(|profilo| profilo.nome)
        .collect();
    assert_eq!(
        piu_avanti,
        BTreeSet::from(["solo-pdf", "grafica", "fotografia"])
    );
}

/// «Studio» accende anche ciò che i suoi componenti richiedono: la penna per
/// lavagna e PDF, i motori per documenti e fogli.
#[test]
fn studio_accende_la_penna_e_i_motori() {
    let mappa = componenti::mappa();
    let studio = componenti::profilo("studio").expect("il profilo «Studio»");
    let (stato, _) = mappa.applica_profilo(&Default::default(), &studio.profilo());
    let attivi = mappa.attivi(&stato);
    for id in ["fub.penna", "fub.pdf"] {
        assert!(attivi.contains(id), "«{id}» con «Studio»");
    }
    // Lavagna, grafo e correttore sono righe solo nelle build che li compilano.
    #[cfg(feature = "lavagna")]
    assert!(attivi.contains("fub.lavagna"));
    #[cfg(feature = "graph")]
    assert!(attivi.contains("fub.graph"));
    #[cfg(feature = "proof")]
    assert!(attivi.contains("fub.proof"));
    #[cfg(feature = "rich")]
    assert!(attivi.contains("fub.motore-documenti"));
    #[cfg(feature = "xlsx")]
    assert!(attivi.contains("fub.motore-fogli"));
}

/// «Solo note» sono le note e il gruppo `scrivere`, senza grafo e correttore;
/// un profilo che non è «Tutto» non nomina i gruppi che lascia stare.
#[test]
fn solo_note_e_i_gruppi_che_un_profilo_non_tocca() {
    let note = componenti::profilo("solo-note").unwrap();
    assert!(note.componenti.contains(&"fub.markdown"));
    assert!(!note.componenti.contains(&"fub.graph"));
    assert!(!note.componenti.contains(&"fub.proof"));
    for profilo in componenti::profili() {
        let tutto = profilo.nome == componenti::PROFILO_TUTTO;
        for id in &profilo.componenti {
            let riga = componenti::riga(id).unwrap();
            assert_ne!(riga.gruppo, "supporto", "«{}» sceglie «{id}»", profilo.nome);
            if !tutto {
                assert!(
                    !componenti::GRUPPI_FUORI_DAI_PROFILI.contains(&riga.gruppo),
                    "«{}» tocca «{id}»",
                    profilo.nome
                );
            }
        }
    }
    let tutto = componenti::profilo(componenti::PROFILO_TUTTO).unwrap();
    for riga in componenti::righe() {
        assert_eq!(
            tutto.componenti.contains(&riga.id),
            riga.gruppo != "supporto",
            "«Tutto» e «{}»",
            riga.id
        );
    }
}

#[test]
fn i_gruppi_sono_quelli_con_almeno_una_riga() {
    let righe = componenti::righe();
    let gruppi = componenti::gruppi();
    for riga in &righe {
        assert!(
            componenti::GRUPPI.contains(&riga.gruppo),
            "«{}» sta nel gruppo «{}», che la pagina non ha",
            riga.id,
            riga.gruppo
        );
        assert!(gruppi.contains(&riga.gruppo), "«{}»", riga.gruppo);
    }
    for gruppo in &gruppi {
        assert!(
            righe.iter().any(|riga| riga.gruppo == *gruppo),
            "«{gruppo}» non ha righe e si disegnerebbe vuoto"
        );
    }
    let ordine: Vec<&str> = componenti::GRUPPI
        .into_iter()
        .filter(|gruppo| gruppi.contains(gruppo))
        .collect();
    assert_eq!(gruppi, ordine, "i gruppi, nell'ordine della pagina");
    // In questa build nessuna riga è una foto: il gruppo non compare.
    assert!(!gruppi.contains(&"foto"), "{gruppi:?}");
}

/// Le righe con un editor dicono quale: la pagina lo carica da lì.
#[test]
fn le_righe_con_un_editor_dicono_quale() {
    let attese: &[(&str, &[&str])] = &[
        ("fub.pdf", &["editors/media"]),
        #[cfg(feature = "lavagna")]
        ("fub.lavagna", &["editors/canvas"]),
        #[cfg(feature = "rich")]
        ("fub.rich", &["editors/documenti"]),
        #[cfg(feature = "xlsx")]
        ("fub.xlsx", &["editors/grid"]),
        #[cfg(feature = "draw")]
        ("fub.draw", &["editors/spatial"]),
    ];
    for (id, ui) in attese {
        let riga = componenti::riga(id).unwrap_or_else(|| panic!("«{id}» è una riga"));
        assert_eq!(riga.ui, *ui, "«{id}»");
    }
}

/// I disegni usano il Motore del disegno se c'è, e non lo richiedono: una
/// build con i disegni e senza il motore ha la mappa che si costruisce, i
/// disegni e nessuna riga del motore.
#[test]
#[cfg(feature = "draw")]
fn i_disegni_usano_il_motore_e_non_lo_richiedono() {
    let disegni = componenti::riga("fub.draw").expect("la riga dei disegni");
    assert_eq!(disegni.uses, &["fub.motore-vettoriale"]);
    assert!(!disegni.requires.contains(&"fub.motore-vettoriale"));
    assert_eq!(
        componenti::riga("fub.motore-vettoriale").is_some(),
        cfg!(feature = "engine-drawing"),
        "la riga del motore c'è solo con `engine-drawing`"
    );
    assert!(componenti::prova_mappa().is_ok());
}

/// Il Motore del disegno ha un interruttore suo in «Disegnare» (D-14 (a)): non
/// è di supporto, non è un bundle, richiede i disegni e sta dietro la sua
/// cargo feature. Spento, i disegni restano accesi; e i disegni non si
/// spengono finché il motore acceso li richiede.
#[test]
#[cfg(feature = "engine-drawing")]
fn il_motore_del_disegno_e_un_interruttore_in_disegnare() {
    let motore = componenti::riga("fub.motore-vettoriale").expect("la riga del motore");
    assert_eq!(motore.kind, fub_abi::ComponentKind::Engine);
    assert_eq!(motore.gruppo, "disegnare");
    assert_ne!(motore.gruppo, "supporto");
    assert!(!motore.bundle, "il motore non è un bundle");
    assert_eq!(motore.requires, &["fub.draw"]);
    assert_eq!(motore.cargo_feature, Some("engine-drawing"));
    assert!(motore.ui.is_empty());
    assert_eq!(motore.nome, "component.motore-vettoriale.name");

    let mappa = componenti::mappa();
    let tutto = fub_componenti::Stato {
        scelti: ["fub.draw", "fub.motore-vettoriale"]
            .map(String::from)
            .into(),
        in_attesa: Default::default(),
    };
    let (spento, effetto) = mappa
        .spegni(&tutto, "fub.motore-vettoriale")
        .expect("il motore si spegne da solo");
    assert!(effetto.spenti_anche.is_empty() && effetto.orfani.is_empty());
    let attivi = mappa.attivi(&spento);
    assert!(
        attivi.contains("fub.draw"),
        "spento il motore, i disegni restano"
    );
    assert!(!attivi.contains("fub.motore-vettoriale"));

    assert_eq!(
        mappa.spegni(&tutto, "fub.draw"),
        Err(fub_componenti::Errore::Richiesto {
            da: vec!["fub.motore-vettoriale".into()],
        }),
        "il motore acceso richiede i disegni"
    );
}

/// Il Disegno completo (piano K6 T3) sta in «Disegnare» accanto al motore,
/// che richiede: non è un bundle, sta dietro la sua cargo feature ed è acceso
/// di serie. Spegnere il motore lo spegne con lui («anche questi» di K2), e
/// lui si spegne da solo lasciando il motore.
#[test]
#[cfg(feature = "drawing-complete")]
fn il_disegno_completo_richiede_il_motore() {
    let completo = componenti::riga("fub.disegno-completo").expect("la riga del Completo");
    assert_eq!(completo.kind, fub_abi::ComponentKind::Engine);
    assert_eq!(completo.gruppo, "disegnare");
    assert!(!completo.bundle, "il Completo non è un bundle");
    assert_eq!(completo.requires, &["fub.motore-vettoriale"]);
    assert_eq!(completo.cargo_feature, Some("drawing-complete"));
    assert_eq!(completo.nome, "component.disegno-completo.name");

    let mappa = componenti::mappa();
    let tutto = fub_componenti::Stato {
        scelti: ["fub.draw", "fub.motore-vettoriale", "fub.disegno-completo"]
            .map(String::from)
            .into(),
        in_attesa: Default::default(),
    };
    assert_eq!(
        mappa.spegni(&tutto, "fub.motore-vettoriale"),
        Err(fub_componenti::Errore::Richiesto {
            da: vec!["fub.disegno-completo".into()],
        }),
        "il Completo acceso richiede il motore"
    );
    let (spento, effetto) = mappa
        .spegni_con_dipendenti(&tutto, "fub.motore-vettoriale")
        .expect("il motore si spegne con chi lo richiede");
    assert_eq!(effetto.spenti_anche, ["fub.disegno-completo"]);
    let attivi = mappa.attivi(&spento);
    assert!(!attivi.contains("fub.disegno-completo"));
    assert!(!attivi.contains("fub.motore-vettoriale"));
    assert!(attivi.contains("fub.draw"));

    let (spento, _) = mappa
        .spegni(&tutto, "fub.disegno-completo")
        .expect("il Completo si spegne da solo");
    let attivi = mappa.attivi(&spento);
    assert!(attivi.contains("fub.motore-vettoriale"), "il motore resta");
    assert!(!attivi.contains("fub.disegno-completo"));
}
