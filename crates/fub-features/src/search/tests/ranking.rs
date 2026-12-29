//! Test di ricerca, pesi, tag, manifest e impronte.

use super::*;

#[test]
fn finds_by_body_and_reports_highlights() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "a.md",
        "il gatto dorme sul tappeto",
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("b.md", "il cane abbaia forte")));

    let hits = search(&idx, "gatto");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].doc, DocId::new("a.md"));
    // Lo snippet è testo puro e gli highlight cadono sul termine cercato.
    assert!(!hits[0].snippet.as_deref().unwrap_or_default().contains('<'));
    let h = hits[0].highlights.first().expect("un highlight");
    let snippet = hits[0].snippet.as_deref().expect("un match di testo");
    assert_eq!(&snippet[h.start..h.end], "gatto");
}

#[test]
fn page_name_outranks_body() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "nota/Rust.md",
        "appunti sparsi di programmazione",
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "altro.md",
        "rust rust rust rust rust rust",
    )));

    let hits = search(&idx, "rust");
    assert_eq!(hits.len(), 2);
    assert_eq!(
        hits[0].doc,
        DocId::new("nota/Rust.md"),
        "the title weighs more"
    );
}
/// Gli alias del frontmatter si trovano dal nome (P04): stanno dentro
/// `page_name`.
#[test]
fn page_name_finds_by_frontmatter_alias() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let mut m = doc("people/Rossi.md", "appunti di cucina");
    m.frontmatter
        .0
        .insert("aliases".into(), serde_json::json!(["Mario"]));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&m));

    // Nei campi di default (nome compreso) l'alias trova la nota.
    let hits = search(&idx, "Mario");
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].doc, DocId::new("people/Rossi.md"));
    // E il solo campo nome basta: l'alias è lì dentro, non altrove.
    let only_name = clause(vec![lit(QueryPredicate::Text(TextQuery {
        fields: vec![TextField::Name],
        ..TextQuery::terms("Mario")
    }))]);
    assert_eq!(page_of(&idx, only_name, None).items.len(), 1);
    // Il corpo non c'entra: senza alias la stessa nota non si trova.
    let body_only = clause(vec![lit(QueryPredicate::Text(TextQuery {
        fields: vec![TextField::Body],
        ..TextQuery::terms("Mario")
    }))]);
    assert!(page_of(&idx, body_only, None).items.is_empty());
}

/// Chi scrive il nome intero, o un alias intero, trova quella nota per prima:
/// anche se un'altra ripete la parola nel nome, nei titoli e nel testo.
#[test]
fn the_note_called_exactly_so_comes_first() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let mut rossi = doc("people/Rossi.md", &"appunti di cucina ".repeat(200));
    rossi
        .frontmatter
        .0
        .insert("aliases".into(), serde_json::json!(["Mario", "Città Alta"]));
    let mut docs = vec![rossi];
    for n in 0..5 {
        docs.push(doc(
            &format!("Mario {n}.md"),
            "mario mario mario citta alta citta alta",
        ));
    }
    docs.push(doc(
        "Citta alta e bassa.md",
        "citta alta citta alta citta alta",
    ));
    let _ = idx.on_documents_indexed(&docs);

    let first = |q: TextQuery| {
        let expr = clause(vec![lit(QueryPredicate::Text(q))]);
        page_of(&idx, expr, None).items[0].doc.0.clone()
    };
    for typed in ["Mario", "mario", "città alta", "Citta  Alta"] {
        for q in [
            TextQuery::terms(typed),
            TextQuery::terms(typed).while_typing(),
            TextQuery {
                fields: vec![TextField::Name],
                ..TextQuery::terms(typed)
            },
        ] {
            assert_eq!(first(q), "people/Rossi.md", "`{typed}`");
        }
    }
    // Nel solo corpo il nome non conta.
    let body = TextQuery {
        fields: vec![TextField::Body],
        ..TextQuery::terms("Mario")
    };
    assert_ne!(first(body), "people/Rossi.md");
}

/// Gli accenti non contano: né quelli che mancano nella domanda, né quelli in
/// più, né il modo in cui il file li scrive. Con le maiuscole esatte sì.
#[test]
fn a_word_without_its_accent_finds_the_accented_one() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(&[
        doc("composta.md", "ecco il perché delle cose"),
        doc("scomposta.md", "ecco il perche\u{301} delle cose"),
        doc("senza.md", "ecco il perche delle cose"),
        doc("Pe\u{300}sca.md", "un frutto"),
    ]);
    for typed in ["perche", "perché", "PERCHÉ", "perche\u{301}", "perc"] {
        let hits = page_of(&idx, partial_text(typed), None).items;
        assert_eq!(hits.len(), 3, "`{typed}`");
    }
    let hits = search(&idx, "perche");
    let accented = hits.iter().find(|h| h.doc.0 == "composta.md").unwrap();
    let snippet = accented.snippet.as_deref().unwrap();
    let h = accented.highlights.first().expect("un'evidenziazione");
    assert_eq!(&snippet[h.start..h.end], "perché");
    assert_eq!(search(&idx, "pesca").len(), 1, "l'accento in mezzo al nome");

    let exact = clause(vec![lit(QueryPredicate::Text(TextQuery {
        case_sensitive: true,
        ..TextQuery::terms("perche")
    }))]);
    let ids: Vec<_> = page_of(&idx, exact, None).items;
    assert_eq!(ids.len(), 1);
    assert_eq!(ids[0].doc.0, "senza.md");
}

/// Un alias aggiunto a testo invariato reindicizza la nota: l'impronta
/// copre gli alias, altrimenti il salto di `on_documents_indexed`
/// crederebbe la nota immutata e la ricerca per nome resterebbe sorda.
#[test]
fn adding_an_alias_reindexes_the_document() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("n.md", "corpo stabile")));
    assert!(search(&idx, "Mario").is_empty());

    let mut m = doc("n.md", "corpo stabile");
    m.frontmatter
        .0
        .insert("aliases".into(), serde_json::json!(["Mario"]));
    assert_ne!(
        fingerprint(&doc("n.md", "corpo stabile")),
        fingerprint(&m),
        "stesso testo, alias diverso: impronte diverse"
    );
    let _ = idx.on_documents_indexed(std::slice::from_ref(&m));
    assert_eq!(search(&idx, "Mario").len(), 1);
}

// -----------------------------------------------------------------------
// I pesi dei campi sono un'impostazione (§21.6)
// -----------------------------------------------------------------------

/// Un host che dichiara le quattro chiavi come le dichiara il montaggio, e
/// dà a una di esse il valore che il test vuole provare.
fn host_with_weight(key: &str, value: f64) -> MemoryHost {
    let mut host = MemoryHost::new();
    for spec in settings() {
        host = if spec.key == key {
            host.with_value(spec, SettingValue::Number(value))
        } else {
            host.with_setting(spec)
        };
    }
    host
}

/// I due documenti di `page_name_outranks_body`: uno vince per il titolo,
/// l'altro per la ripetizione nel corpo. È la coppia giusta per provare un
/// peso, perché l'esito dipende **solo** da quello.
fn title_against_body(idx: &mut SearchIndex) {
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "nota/Rust.md",
        "appunti sparsi di programmazione",
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
        "altro.md",
        "rust rust rust rust rust rust",
    )));
}

#[test]
fn the_weights_arrive_from_settings() {
    let (_g, path) = tmp();
    // Il titolo azzerato: la nota *intitolata* Rust non ha più il vantaggio
    // che le dava il default, e passa dietro a chi ripete il termine nel
    // corpo. È l'esatto rovescio di `page_name_outranks_body`, e i due test
    // insieme dicono che quella riga non è più una legge del motore.
    let mut host = host_with_weight(BOOST_NAME_KEY, 0.0);
    let mut idx = open(&path, &mut host);
    assert_eq!(idx.weights().name, 0.0, "letto in `activate`");
    title_against_body(&mut idx);

    let hits = search(&idx, "rust");
    assert_eq!(hits.len(), 2, "zero non esclude: la nota si trova ancora");
    assert_eq!(
        hits[0].doc,
        DocId::new("altro.md"),
        "col peso del titolo a zero vince chi ripete nel corpo"
    );
}

#[test]
fn a_key_never_written_equals_the_its_default() {
    let (_g, path) = tmp();
    // Nessuna dichiarazione affatto: è il caso di un host che di
    // impostazioni non sa niente, e la ricerca deve partire lo stesso. Un
    // motore che si rifiutasse di pesare perché un numero non si legge
    // sarebbe un vault senza ricerca per una chiave assente.
    let (idx, _host) = fresh(&path);
    assert_eq!(idx.weights(), FieldWeights::default());
}

#[test]
fn the_weights_are_updated_at_vault_open() {
    let (_g, path) = tmp();
    let mut host = host_with_weight(BOOST_NAME_KEY, PAGE_NAME_BOOST as f64);
    let mut idx = open(&path, &mut host);
    title_against_body(&mut idx);
    assert_eq!(
        search(&idx, "rust")[0].doc,
        DocId::new("nota/Rust.md"),
        "col default vince il titolo"
    );

    // Qualcuno muove lo slider. L'evento **non porta il valore** — per
    // progetto chi reagisce rilegge — quindi il valore va cambiato
    // nell'host, e poi si annuncia.
    let mut handler = idx.settings_handler();
    host.set_setting(BOOST_NAME_KEY, SettingValue::Number(0.0))
        .expect("scrittura");
    handler
        .handle(
            &Notice::of(Event::SettingChanged {
                key: BOOST_NAME_KEY.into(),
                scope: SettingScope::Vault,
            }),
            &mut host,
        )
        .expect("rilettura");

    assert_eq!(idx.weights().name, 0.0, "il provider ha visto il cambio");
    assert_eq!(
        search(&idx, "rust")[0].doc,
        DocId::new("altro.md"),
        "e l'ordine è cambiato senza riaprire il vault"
    );
}

#[test]
fn a_key_that_not_and_a_weight_not_does_reread() {
    let (_g, path) = tmp();
    let mut host = host_with_weight(BOOST_NAME_KEY, PAGE_NAME_BOOST as f64);
    let idx = open(&path, &mut host);
    let mut handler = idx.settings_handler();

    // Il tema cambia mille volte in una sessione, e la ricerca non deve
    // rileggere quattro chiavi ogni volta. Il presidio guarda l'effetto e
    // non il numero di letture — che sarebbe un dettaglio interno — ma il
    // ramo che protegge è quello del prefisso.
    host.set_setting(BOOST_NAME_KEY, SettingValue::Number(0.0))
        .expect("scrittura");
    handler
        .handle(
            &Notice::of(Event::SettingChanged {
                key: "appearance.theme".into(),
                scope: SettingScope::Vault,
            }),
            &mut host,
        )
        .expect("nessuna rilettura");
    assert_eq!(
        idx.weights().name,
        PAGE_NAME_BOOST,
        "un'altra chiave non trascina i pesi con sé"
    );
}

#[test]
fn the_schema_declares_the_default_that_the_engine_uses() {
    // La duplicazione che questa voce ha tolto: prima i pesi erano costanti
    // cablate, e il banco ne teneva una copia con un commento che chiedeva
    // di non farle divergere. Adesso i default dello schema **sono** quelle
    // costanti, e se qualcuno ne cambiasse una sola questo test è il posto
    // in cui lo scopre.
    let d = FieldWeights::default();
    for (key, expected) in [
        (BOOST_NAME_KEY, d.name),
        (BOOST_HEADING_KEY, d.heading),
        (BOOST_BODY_KEY, d.body),
        (BOOST_TAGS_KEY, d.tags),
    ] {
        let spec = settings()
            .into_iter()
            .find(|s| s.key == key)
            .unwrap_or_else(|| panic!("`{key}` non è dichiarata"));
        let SettingKind::Number { default, min, max } = spec.kind else {
            panic!("`{key}` non è un numero");
        };
        assert_eq!(default as f32, expected, "`{key}`");
        assert_eq!(min, Some(BOOST_MIN));
        assert_eq!(max, Some(BOOST_MAX));
        assert!(
            spec.program_writable,
            "`{key}` è un profilo di vault scrivibile da un comando"
        );
    }
}

#[test]
fn conjunction_by_default() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "rust asincrono")));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("b.md", "rust sincrono")));

    assert_eq!(search(&idx, "rust asincrono").len(), 1);
}

#[test]
fn finds_by_tag_as_an_exact_term() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged(
        "a.md",
        "niente di rilevante nel corpo",
        &["progetto/fub"],
    )));

    let hits = page_of(&idx, tag("progetto/fub", false), None).items;
    assert_eq!(hits.len(), 1);
    // Selezionata da un fatto e non da una pertinenza: niente rilevanza,
    // niente estratto, niente highlight. Prima un `tags:` nella stringa
    // produceva un punteggio, ed era il punteggio di una domanda che non
    // era una ricerca.
    assert!(hits[0].highlights.is_empty());
    assert!(hits[0].score.is_none());
    assert!(hits[0].snippet.is_none());
}

#[test]
fn a_tag_is_a_key_not_prose() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged(
        "nested.md",
        "",
        &["progetto/rust"],
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged("plain.md", "", &["rust"])));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged(
        "adiacenti.md",
        "",
        &["area", "lavoro"],
    )));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged(
        "composto.md",
        "",
        &["area/lavoro"],
    )));

    // Un tag è un termine esatto: senza `descendants`, quello annidato non
    // c'entra.
    let hits = page_of(&idx, tag("rust", false), None).items;
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].doc, DocId::new("plain.md"));

    // Con `descendants`, invece, la gerarchia c'è tutta — ed è la stessa
    // regola che applica il kernel sui suoi conteggi.
    let mut ids: Vec<String> = page_of(&idx, tag("rust", true), None)
        .items
        .into_iter()
        .map(|h| h.doc.to_string())
        .collect();
    ids.sort();
    assert_eq!(
        ids,
        ["plain.md"],
        "`rust` non è antenato di `progetto/rust`"
    );
    let mut ids: Vec<String> = page_of(&idx, tag("progetto", true), None)
        .items
        .into_iter()
        .map(|h| h.doc.to_string())
        .collect();
    ids.sort();
    assert_eq!(ids, ["nested.md"]);

    // E `area/lavoro` non è una phrase query: `#area #lavoro` adiacenti non
    // sono `#area/lavoro`.
    let hits = page_of(&idx, tag("area/lavoro", false), None).items;
    assert_eq!(hits.len(), 1);
    assert_eq!(hits[0].doc, DocId::new("composto.md"));
}

#[test]
fn tags_are_case_insensitive_but_exact() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged("a.md", "", &["Rust"])));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&tagged("b.md", "", &["rust"])));

    // `#Rust` e `#rust` sono lo stesso tag (chiave canonica), qualunque
    // sia il case della query: il click dal pannello (che mostra la
    // grafia originale) trova le stesse note del conteggio.
    for q in ["rust", "Rust", "RUST"] {
        assert_eq!(page_of(&idx, tag(q, false), None).items.len(), 2, "tag {q}");
    }
}

#[test]
fn update_replaces_previous_content() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "vecchio contenuto")));
    assert_eq!(search(&idx, "vecchio").len(), 1);

    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "nuovo contenuto")));
    assert_eq!(search(&idx, "vecchio").len(), 0, "niente duplicati");
    assert_eq!(search(&idx, "nuovo").len(), 1);
    assert_eq!(idx.len(), 1);
}

#[test]
fn removal_deletes_from_index() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "effimero")));
    let _ = idx.on_documents_removed(std::slice::from_ref(&DocId::new("a.md")));
    assert_eq!(search(&idx, "effimero").len(), 0);
    assert!(idx.is_empty());
}

#[test]
fn reconcile_drops_what_the_vault_no_longer_has() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("vivo.md", "presente")));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("morto.md", "sparito")));

    let _ = idx.reconcile(&[DocId::new("vivo.md")]);

    assert_eq!(search(&idx, "presente").len(), 1);
    assert_eq!(search(&idx, "sparito").len(), 0);
}

#[test]
fn the_fingerprints_live_in_the_plugin_storage() {
    // Il dogfooding della firma: ciò che questo indice deve *ritrovare* alla
    // riapertura passa da `data_*`, cioè dall'unico storage durevole che
    // avrà anche un provider di terzi. Non da `std::fs`.
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto")));
    idx.flush(&mut host).unwrap();

    let manifest = manifest_of(&host);
    assert_eq!(manifest.schema_version, SCHEMA_VERSION);
    assert!(manifest.docs.contains_key("a.md"));
    assert!(
        !path.join(MANIFEST).exists(),
        "the manifest must no longer live next to tantivy's files"
    );
}

#[test]
fn reopening_skips_unchanged_documents() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto stabile")));
        idx.flush(&mut host).unwrap();
    }

    let mut idx = open(&path, &mut host);
    assert_eq!(idx.len(), 1, "fingerprints survive the reopen");
    // Ripassare lo stesso contenuto non produce scritture: è ciò che rende
    // rapida la riapertura di un vault non toccato.
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto stabile")));
    assert!(
        !idx.dirty.load(Ordering::Relaxed),
        "an unchanged document doesn't dirty the index"
    );
    // E nemmeno il manifest si riscrive: non c'è niente di nuovo da dire.
    let before = manifest_of(&host).opstamp;
    idx.flush(&mut host).unwrap();
    assert_eq!(manifest_of(&host).opstamp, before);
    assert_eq!(search(&idx, "stabile").len(), 1);
}

/// #522: le consegne si accumulano fino al commit, e un commit chiude **un**
/// segmento nuovo, comunque siano arrivate.
///
/// Il writer di tantivy ha più worker (3 con `WRITER_HEAP`, se ci sono almeno
/// 3 CPU), e ciascuno tiene aperto il suo segmento fino al commit: mandare i
/// documenti uno alla volta li spargeva su tutti, e un commit da 50 note
/// toccate ad app chiusa chiudeva fino a 3 segmenti, cioè 3 volte gli fsync.
/// Su una macchina con una CPU sola c'è un worker solo, e questo test
/// passerebbe anche senza la coda: lì non può dimostrare niente.
#[test]
fn a_flush_closes_one_segment_however_many_deliveries() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    for i in 0..64 {
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc(
            &format!("nota-{i}.md"),
            &format!("parola{i} e un testo comune"),
        )));
    }
    idx.flush(&mut host).unwrap();

    let segments = idx.index.searchable_segment_ids().unwrap();
    assert_eq!(
        segments.len(),
        1,
        "one commit, one new segment: the deliveries wait for the commit together"
    );
    assert_eq!(search(&idx, "comune").len(), 10, "first page of 64");
    assert_eq!(search(&idx, "parola63").len(), 1);
}

/// La coda non cresce senza limite (#522): passata la soglia, parte verso
/// tantivy senza aspettare il commit, ma il documento resta fra le scritture
/// in sospeso (`dirty`) finché un commit non lo rende visibile e durevole.
#[test]
fn a_full_queue_goes_to_tantivy_before_the_commit() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("piccola.md", "minuscola")));
    assert_eq!(
        idx.pending.lock().unwrap().ops.len(),
        2,
        "delete + add wait"
    );

    let big = format!("{} enorme", "riempitivo ".repeat(PENDING_BYTES / 10));
    let lost = idx.on_documents_indexed(std::slice::from_ref(&doc("grande.md", &big)));
    assert!(lost.is_empty());
    {
        let pending = idx.pending.lock().unwrap();
        assert!(pending.ops.is_empty(), "over the threshold the queue left");
        assert!(pending.touched.is_empty());
        assert_eq!(pending.bytes, 0);
    }
    assert!(idx.dirty.load(Ordering::Acquire), "not committed yet");

    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "enorme").len(), 1);
    assert_eq!(search(&idx, "minuscola").len(), 1);
}

/// La guardia della coda (#522): una rimozione che arriva **dopo** la
/// consegna, prima del flush, vince. Con la coda l'aggiunta riceve il suo
/// opstamp solo quando la coda si svuota: se la rimozione lo prendesse prima
/// (`delete_term` diretto), non la colpirebbe, e il documento cancellato
/// tornerebbe fra i risultati.
#[test]
fn a_removal_after_a_delivery_wins_inside_the_same_flush() {
    let (_g, path) = tmp();
    let (mut idx, mut host) = fresh(&path);
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "effimero")));
    let _ = idx.on_documents_removed(std::slice::from_ref(&DocId::new("a.md")));
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "effimero").len(), 0, "removed, then flushed");

    // Lo stesso con `reconcile`, l'altra strada da cui passa una
    // cancellazione: un documento che a fine apertura non c'è più.
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("b.md", "fantasma")));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("c.md", "presente")));
    let _ = idx.reconcile(&[DocId::new("c.md")]);
    idx.flush(&mut host).unwrap();
    assert_eq!(
        search(&idx, "fantasma").len(),
        0,
        "reconciled away, then flushed"
    );
    assert_eq!(search(&idx, "presente").len(), 1);

    // E una consegna che torna dopo la rimozione resta: l'ordine conta nei
    // due versi.
    let _ = idx.on_documents_removed(std::slice::from_ref(&DocId::new("c.md")));
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("c.md", "risorto")));
    idx.flush(&mut host).unwrap();
    assert_eq!(search(&idx, "presente").len(), 0);
    assert_eq!(search(&idx, "risorto").len(), 1);
}

#[test]
fn reopening_reindexes_when_the_manifest_is_of_another_epoch() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto stabile")));
        idx.flush(&mut host).unwrap();
    }
    // Simula il crash fra commit e manifest: l'opstamp non torna.
    let mut m = manifest_of(&host);
    m.opstamp += 1;
    put_manifest(&mut host, &m);

    let mut idx = open(&path, &mut host);
    assert_eq!(idx.len(), 0, "fingerprints from another epoch: not trusted");
    // Il documento si reindicizza, e non si duplica: delete+add.
    let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto stabile")));
    assert_eq!(search(&idx, "stabile").len(), 1);
}

#[test]
fn the_schema_not_changes_without_that_the_number_rises() {
    let (schema, _) = build_schema();
    assert_eq!(
        schema_fingerprint(&schema),
        FINGERPRINT_OF_THE_SCHEMA,
        "the tantivy schema has changed and SCHEMA_VERSION is still {SCHEMA_VERSION}. \
             Anyone who reopens a vault indexed by a previous version would find not a \
             rebuild but an incoherent index, which is the damage that number exists to \
             prevent. Bump SCHEMA_VERSION, add the history line to its comment, and \
             rewrite the new fingerprint here."
    );
}

#[test]
fn a_bumped_schema_throws_the_fingerprints_away() {
    let (_g, path) = tmp();
    let mut host = MemoryHost::new();
    {
        let mut idx = open(&path, &mut host);
        let _ = idx.on_documents_indexed(std::slice::from_ref(&doc("a.md", "contenuto")));
        idx.flush(&mut host).unwrap();
    }
    let mut m = manifest_of(&host);
    m.schema_version = SCHEMA_VERSION.next();
    put_manifest(&mut host, &m);

    let idx = open(&path, &mut host);
    assert_eq!(idx.len(), 0);
}

/// Un tag scritto solo nelle proprietà si trova scrivendolo come viene:
/// maiuscole, cancelletto, accanto ad altre parole.
#[test]
fn free_text_finds_a_tag_that_is_not_in_the_body() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(&[
        tagged("a.md", "guida per iniziare", &["Rust", "area/lavoro"]),
        tagged("b.md", "guida al pane", &["cucina"]),
    ]);
    for q in [
        "Rust",
        "#rust",
        "rust guida",
        "guida RUST",
        "Area/Lavoro",
        "area/lavoro guida",
    ] {
        let hits = search(&idx, q);
        assert_eq!(hits.len(), 1, "{q}");
        assert_eq!(hits[0].doc.as_str(), "a.md", "{q}");
    }
    assert!(search(&idx, "rust pane").is_empty());
    assert!(
        search(&idx, "lavoro").is_empty(),
        "un tag è una chiave intera"
    );
    let only_tags = TextQuery {
        fields: vec![TextField::Tags],
        ..TextQuery::terms("Rust area/lavoro")
    };
    let found = page_of(
        &idx,
        clause(vec![lit(QueryPredicate::Text(only_tags))]),
        None,
    );
    assert_eq!(found.items.len(), 1);
}

/// L'ultima parola di una frase, mentre si scrive, guarda più dei cinquanta
/// completamenti che tantivy guarda di serie.
#[test]
fn a_phrase_being_typed_reaches_every_ending() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let docs: Vec<DocumentModel> = (0..120)
        .map(|n| doc(&format!("n{n}.md"), &format!("il gatto p{n:03}")))
        .collect();
    let _ = idx.on_documents_indexed(&docs);
    let query = TextQuery {
        mode: TextMode::Phrase,
        ..TextQuery::terms("gatto p").while_typing()
    };
    let found = page_of(&idx, clause(vec![lit(QueryPredicate::Text(query))]), None);
    assert_eq!(found.total, 120);
}

/// Una parola esclusa sceglie i documenti ma non li ordina: chi resta non la
/// contiene, quindi non ha un punteggio né un estratto che la riguardi.
#[test]
fn an_excluded_word_gives_no_score() {
    let (_g, path) = tmp();
    let (mut idx, _host) = fresh(&path);
    let _ = idx.on_documents_indexed(&[
        doc("a.md", "il gatto dorme sul tappeto"),
        doc("b.md", "il cane abbaia forte"),
    ]);
    let escluso = || QueryLiteral {
        negated: true,
        ..lit(QueryPredicate::Text(TextQuery::terms("gatto")))
    };

    let solo_escluso = page_of(&idx, clause(vec![escluso()]), Some(Page::first(10))).items;
    assert_eq!(solo_escluso.len(), 1);
    assert_eq!(solo_escluso[0].doc, DocId::new("b.md"));
    assert_eq!(solo_escluso[0].score, None);

    // Con una parola cercata il punteggio c'è, ed è il suo.
    let cane = lit(QueryPredicate::Text(TextQuery::terms("cane")));
    let insieme = page_of(&idx, clause(vec![cane, escluso()]), Some(Page::first(10))).items;
    assert_eq!(insieme.len(), 1);
    assert_eq!(insieme[0].score, search(&idx, "cane")[0].score);
    assert!(insieme[0].score.is_some());
}
