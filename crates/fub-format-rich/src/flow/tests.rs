use super::*;

const W: &str = r#"xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships""#;

fn blocks(body: &str) -> Vec<Vec<Token>> {
    let xml = format!(r#"<w:document {W}><w:body>{body}</w:body></w:document>"#);
    scan(xml.as_bytes(), &BTreeMap::new(), &crate::inventory::LIMITS)
        .expect("scan")
        .blocks
}

#[test]
fn il_testo_oltre_il_tetto_non_diventa_segni() {
    // Un segno per carattere: senza tetto un paragrafo di centinaia di
    // milioni di caratteri chiede gigabyte prima di qualunque controllo.
    let xml = format!(
        r#"<w:document {W}><w:body><w:p><w:r><w:t>{}</w:t></w:r><w:r><w:t>{}</w:t></w:r></w:p></w:body></w:document>"#,
        "a".repeat(6),
        "b".repeat(6)
    );
    let limits = Limits {
        chars: 10,
        ..crate::inventory::LIMITS
    };
    assert!(matches!(
        scan(xml.as_bytes(), &BTreeMap::new(), &limits),
        Err(ScanError::Inventory(InventoryError::Limit(
            "text characters"
        )))
    ));
    let limits = Limits {
        chars: 12,
        ..crate::inventory::LIMITS
    };
    assert!(scan(xml.as_bytes(), &BTreeMap::new(), &limits).is_ok());
}

fn one(body: &str) -> Vec<Token> {
    let mut all = blocks(body);
    assert_eq!(all.len(), 1, "{body}");
    all.remove(0)
}

fn text(tokens: &[Token]) -> String {
    tokens
        .iter()
        .map(|token| match token {
            Token::Char(c, _) => c.to_string(),
            Token::Obj(obj, _) => format!("<{}>", obj.name),
            Token::Para(_) => "¶".into(),
            Token::Open(name, _) => format!("[{name}"),
            Token::Close(name) => format!("{name}]"),
        })
        .collect()
}

#[test]
fn i_run_spariscono_e_le_proprietà_restano_sui_caratteri() {
    let a = one(
        r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>ab</w:t></w:r><w:r><w:rPr><w:b/></w:rPr><w:t>c</w:t></w:r></w:p>"#,
    );
    let b = one(r#"<w:p w:rsidR="00AB"><w:r><w:rPr><w:b/></w:rPr><w:t>abc</w:t></w:r></w:p>"#);
    assert_eq!(a, b);
    assert_eq!(text(&a), "abc¶");
    let Token::Char(_, sig) = &a[0] else { panic!() };
    assert_eq!(sig.full, vec!["w:rPr/w:b".to_string()]);
    assert!(sig.opaque.is_empty());
}

#[test]
fn un_grassetto_esteso_o_un_segnalibro_spostato_si_vedono() {
    let before = one(
        r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>ab</w:t></w:r><w:bookmarkStart w:id="0" w:name="x"/><w:r><w:t>cd</w:t></w:r></w:p>"#,
    );
    let wider = one(
        r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>abc</w:t></w:r><w:bookmarkStart w:id="0" w:name="x"/><w:r><w:t>d</w:t></w:r></w:p>"#,
    );
    let moved = one(
        r#"<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>ab</w:t></w:r><w:r><w:t>c</w:t></w:r><w:bookmarkStart w:id="0" w:name="x"/><w:r><w:t>d</w:t></w:r></w:p>"#,
    );
    assert!(carries(&before, &before).is_ok());
    // Il grassetto in più sul carattere è un'aggiunta; il segnalibro
    // dopo la «c» invece che prima è una perdita.
    assert!(carries(&before, &wider).is_err());
    assert!(carries(&wider, &before).is_err());
    assert!(carries(&before, &moved).is_err());
}

#[test]
fn la_sezione_segue_il_paragrafo_che_la_chiude() {
    let sect = r#"<w:sectPr><w:type w:val="nextPage"/><w:docGrid w:linePitch="360"/></w:sectPr>"#;
    let poorer = r#"<w:sectPr><w:type w:val="nextPage"/></w:sectPr>"#;
    let other = r#"<w:sectPr><w:type w:val="continuous"/></w:sectPr>"#;
    let p = |text: &str, sect: &str| {
        format!("<w:p><w:pPr>{sect}</w:pPr><w:r><w:t>{text}</w:t></w:r></w:p>")
    };
    let all = |body: String| blocks(&body).concat();
    let one = all(p("Fine.", sect));
    // Un Invio alla fine, e uno in mezzo con del testo dopo.
    assert_eq!(keeps(&one, &all(p("Fine.", "") + &p("", sect))), Ok(()));
    assert_eq!(
        keeps(&one, &all(p("Fi", "") + &p("ne. Nuova", sect))),
        Ok(())
    );
    // Una voce persa è persa, anche dopo un Invio.
    assert!(keeps(&one, &all(p("Fine.", poorer))).is_err());
    assert!(keeps(&one, &all(p("Fine.", "") + &p("", poorer))).is_err());
    // Due sezioni: toglierne una lascia l'altra com'era, scambiarle no.
    let two = all(p("a", sect) + &p("b", other));
    assert_eq!(keeps(&two, &all(p("ab", other))), Ok(()));
    assert_eq!(keeps(&two, &all(p("ab", sect))), Ok(()));
    assert!(keeps(&two, &all(p("ab", poorer))).is_err());
    assert!(keeps(&two, &all(p("a", other) + &p("b", sect))).is_err());
}

#[test]
fn dopo_una_tabella_finale_c_è_un_paragrafo_senza_byte() {
    let table = "<w:tbl><w:tr><w:tc><w:p><w:r><w:t>c</w:t></w:r></w:p></w:tc></w:tr></w:tbl>";
    let xml = format!(r#"<w:document {W}><w:body><w:p/>{table}<w:sectPr/></w:body></w:document>"#);
    let scan = scan(xml.as_bytes(), &BTreeMap::new(), &crate::inventory::LIMITS).unwrap();
    assert_eq!(scan.blocks.len(), 3);
    assert_eq!(text(&scan.blocks[2]), "¶");
    let last = scan.units.last().unwrap();
    assert_eq!((last.bytes.len(), last.blocks.clone()), (0, 2..3));
    assert_eq!(last.bytes.start, scan.sect.start);
    // Dopo un paragrafo, niente.
    assert_eq!(blocks(&format!("{table}<w:p/>")).len(), 2);
}

#[test]
fn campi_semplici_e_complessi_sono_lo_stesso_flusso() {
    let simple = one(
        r#"<w:p><w:fldSimple w:instr=" PAGE  \* MERGEFORMAT "><w:r><w:t>3</w:t></w:r></w:fldSimple></w:p>"#,
    );
    let complex = one(
        r#"<w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:instrText>\* MERGEFORMAT</w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>3</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p>"#,
    );
    assert_eq!(text(&simple), "<field>3</field>¶");
    assert_eq!(simple, complex);
}

#[test]
fn la_disposizione_asiatica_è_opaca_e_il_grassetto_no() {
    let tokens = one(
        r#"<w:p><w:r><w:rPr><w:b/><w:rFonts w:ascii="A" w:eastAsia="B"/><w:lang w:eastAsia="ja-JP"/><w:eastAsianLayout w:combine="1"/></w:rPr><w:t>x</w:t></w:r></w:p>"#,
    );
    let Token::Char(_, sig) = &tokens[0] else {
        panic!()
    };
    assert_eq!(
        sig.opaque,
        vec![
            "w:rPr/w:eastAsianLayout@w:combine=1".to_string(),
            "w:rPr/w:lang@w:eastAsia=ja-JP".into(),
            "w:rPr/w:rFonts@w:eastAsia=B".into(),
        ]
    );
    let plain = one(
        r#"<w:p><w:r><w:rPr><w:b/><w:i/><w:rFonts w:ascii="C"/></w:rPr><w:t>x</w:t></w:r></w:p>"#,
    );
    let lost = keeps(&tokens, &plain).expect_err("perdita");
    assert!(lost.contains("eastAsianLayout"), "{lost}");
    // Cambiare ciò che la proiezione scrive non è una perdita.
    let edited = one(
        r#"<w:p><w:r><w:rPr><w:i/><w:rFonts w:ascii="C" w:eastAsia="B"/><w:lang w:eastAsia="ja-JP"/><w:eastAsianLayout w:combine="1"/></w:rPr><w:t>xy</w:t></w:r></w:p>"#,
    );
    assert!(keeps(&tokens, &edited).is_ok());
}

#[test]
fn un_link_tolto_porta_via_i_suoi_attributi_e_un_link_tenuto_no() {
    let linked = one(
        r#"<w:p><w:hyperlink r:id="rId1" w:history="1" w:tooltip="t"><w:r><w:rPr><w:lang w:eastAsia="ja-JP"/></w:rPr><w:t>x</w:t></w:r></w:hyperlink></w:p>"#,
    );
    // Tolto il link, gli attributi che la proiezione non mostra se ne
    // vanno con lui; le proprietà del run restano da tenere.
    let unlinked =
        one(r#"<w:p><w:r><w:rPr><w:lang w:eastAsia="ja-JP"/></w:rPr><w:t>x</w:t></w:r></w:p>"#);
    assert!(keeps(&linked, &unlinked).is_ok());
    let bare = one(r#"<w:p><w:r><w:t>x</w:t></w:r></w:p>"#);
    let lost = keeps(&linked, &bare).expect_err("perdita");
    assert!(lost.contains("w:lang"), "{lost}");
    // Il link che resta tiene ogni suo attributo.
    let kept = one(
        r#"<w:p><w:hyperlink r:id="rId1" w:history="1"><w:r><w:rPr><w:lang w:eastAsia="ja-JP"/></w:rPr><w:t>x</w:t></w:r></w:hyperlink></w:p>"#,
    );
    let lost = keeps(&linked, &kept).expect_err("perdita");
    assert!(lost.contains("w:tooltip"), "{lost}");
}

#[test]
fn un_contenitore_con_altre_voci_non_è_opaco_da_sé() {
    let marked = one(
        r#"<w:p><w:pPr><w:rPr><w:ins w:id="1" w:author="a"/></w:rPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>"#,
    );
    let accepted = one(r#"<w:p><w:r><w:t>x</w:t></w:r></w:p>"#);
    assert!(keeps(&marked, &accepted).is_ok());
    let empty =
        one(r#"<w:p><w:pPr><w:rPr><w:emboss/></w:rPr></w:pPr><w:r><w:t>x</w:t></w:r></w:p>"#);
    let lost = keeps(&empty, &accepted).expect_err("perdita");
    assert!(lost.contains("w:emboss"), "{lost}");
}

#[test]
fn i_blocchi_sono_quelli_dell_inventario() {
    let all = blocks(concat!(
        r#"<w:bookmarkStart w:id="1" w:name="a"/><w:p><w:r><w:t>uno</w:t></w:r></w:p>"#,
        r#"<w:sdt><w:sdtPr><w:alias w:val="s"/></w:sdtPr><w:sdtContent><w:p/><w:p/></w:sdtContent></w:sdt>"#,
        r#"<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="5"/></w:tblGrid><w:tr><w:tc><w:p/></w:tc></w:tr></w:tbl>"#,
        r#"<w:bookmarkEnd w:id="1"/><w:sectPr/>"#,
    ));
    assert_eq!(all.len(), 4);
    assert_eq!(text(&all[0]), "<w:bookmarkStart>uno¶");
    assert_eq!(text(&all[1]), "[w:sdt¶");
    assert_eq!(text(&all[2]), "¶w:sdt]");
    assert_eq!(
        text(&all[3]),
        "[w:tbl[w:tr[w:tc¶w:tc]w:tr]w:tbl]<w:bookmarkEnd>"
    );
}

#[test]
fn le_unità_coprono_il_corpo() {
    let body = concat!(
        r#"<w:bookmarkStart w:id="1" w:name="a"/><w:p><w:r><w:t>uno</w:t></w:r></w:p>"#,
        r#"<w:sdt><w:sdtContent><w:p/><w:p/></w:sdtContent></w:sdt>"#,
        r#"<w:p/><w:bookmarkEnd w:id="1"/>"#,
        r#"<w:sectPr><w:pgSz w:w="11906"/></w:sectPr>"#,
    );
    let xml = format!(r#"<w:document {W}><w:body>{body}</w:body></w:document>"#);
    let scan = scan(xml.as_bytes(), &BTreeMap::new(), &crate::inventory::LIMITS).unwrap();
    let pieces: Vec<&str> = scan.units.iter().map(|u| &xml[u.bytes.clone()]).collect();
    assert_eq!(
        pieces,
        vec![
            r#"<w:bookmarkStart w:id="1" w:name="a"/><w:p><w:r><w:t>uno</w:t></w:r></w:p>"#,
            r#"<w:sdt><w:sdtContent><w:p/><w:p/></w:sdtContent></w:sdt>"#,
            r#"<w:p/><w:bookmarkEnd w:id="1"/>"#,
        ]
    );
    let blocks: Vec<_> = scan.units.iter().map(|u| u.blocks.clone()).collect();
    assert_eq!(blocks, vec![0..1, 1..3, 3..4]);
    assert_eq!(
        &xml[scan.sect.clone()],
        r#"<w:sectPr><w:pgSz w:w="11906"/></w:sectPr>"#
    );
    assert_eq!(&xml[..scan.head], &xml[..xml.find("<w:body>").unwrap() + 8]);
    assert!(xml[scan.root.clone()].starts_with("<w:document "));
}

/// Il resoconto sul corpus: `cargo test -p fub-format-rich --lib
/// flow::tests::corpus -- --ignored --nocapture`.
#[test]
#[ignore]
fn corpus() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/corpus/docx");
    let mut names: Vec<_> = std::fs::read_dir(&dir)
        .unwrap()
        .map(|e| e.unwrap().path())
        .filter(|p| p.extension().is_some_and(|e| e == "docx"))
        .collect();
    names.sort();
    for path in names {
        let bytes = std::fs::read(&path).unwrap();
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        let mut document = match crate::Codec::Docx.read(&bytes) {
            Ok(document) => document,
            Err(error) => {
                println!("{name}: unreadable {error:?}");
                continue;
            }
        };
        document.normalize_runs();
        let dry = crate::Codec::Docx.write(&document).unwrap();
        let (o, d) = match (
            main_of(&bytes, &crate::inventory::LIMITS),
            main_of(&dry, &crate::inventory::LIMITS),
        ) {
            (Ok(o), Ok(d)) => (o, d),
            (o, d) => {
                println!("{name}: scan {:?} / {:?}", o.err(), d.err());
                continue;
            }
        };
        let (ob, db, mb) = (
            o.scan.blocks.len(),
            d.scan.blocks.len(),
            document.body.len(),
        );
        let mut lossy = Vec::new();
        if ob == db {
            for (at, (b, a)) in o.scan.blocks.iter().zip(&d.scan.blocks).enumerate() {
                if let Err(why) = carries(b, a) {
                    lossy.push(format!("{at}: {why}"));
                }
            }
        }
        println!("{name}: blocks {ob}/{db}/model {mb}, lossy {}", lossy.len());
        for line in lossy.iter().take(6) {
            println!("    {line}");
        }
        if ob == db && std::env::var("FLOW_DETAIL").is_ok() {
            for (b, a) in o.scan.blocks.iter().zip(&d.scan.blocks) {
                let objs = |t: &[Token]| -> Vec<Arc<Obj>> {
                    t.iter()
                        .filter_map(|t| match t {
                            Token::Obj(o, _) => Some(o.clone()),
                            _ => None,
                        })
                        .collect()
                };
                let (bo, ao) = (objs(b), objs(a));
                for x in &bo {
                    if ao.contains(x) {
                        continue;
                    }
                    if let Some(y) = ao.iter().find(|y| y.name == x.name && !bo.contains(y)) {
                        println!("    obj {}:", x.name);
                        for i in &x.items {
                            if !y.items.contains(i) {
                                println!("      - {i}");
                            }
                        }
                        for i in &y.items {
                            if !x.items.contains(i) {
                                println!("      + {i}");
                            }
                        }
                    }
                }
            }
        }
    }
}

#[test]
fn un_segno_fra_righe_o_celle_conta_nella_cella_accanto() {
    let cella = |dentro: &str| format!("<w:tc><w:p>{dentro}</w:p></w:tc>");
    let testo = |t: &str| format!("<w:r><w:t>{t}</w:t></w:r>");
    let (inizio, fine) = (
        r#"<w:bookmarkStart w:id="3" w:name="qui"/>"#,
        r#"<w:bookmarkEnd w:id="3"/>"#,
    );
    let fuori = blocks(&format!(
        "<w:tbl><w:tr>{}</w:tr>{inizio}<w:tr>{}{fine}{}</w:tr></w:tbl>",
        cella(&testo("a")),
        cella(&testo("b")),
        cella(&testo("c")),
    ));
    let dentro = blocks(&format!(
        "<w:tbl><w:tr>{}</w:tr><w:tr>{}{}</w:tr></w:tbl>",
        cella(&testo("a")),
        cella(&format!("{inizio}{}{fine}", testo("b"))),
        cella(&testo("c")),
    ));
    assert_eq!(fuori, dentro);
    // Passato a un'altra cella, si vede.
    let altrove = blocks(&format!(
        "<w:tbl><w:tr>{}</w:tr><w:tr>{}{}</w:tr></w:tbl>",
        cella(&testo("a")),
        cella(&testo("b")),
        cella(&format!("{inizio}{}{fine}", testo("c"))),
    ));
    assert_ne!(fuori, altrove);
    // E sparito pure.
    let senza = blocks(&format!(
        "<w:tbl><w:tr>{}</w:tr><w:tr>{}{}</w:tr></w:tbl>",
        cella(&testo("a")),
        cella(&testo("b")),
        cella(&testo("c")),
    ));
    assert_ne!(fuori, senza);
}
