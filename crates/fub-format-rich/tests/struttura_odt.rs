//! I paragrafi aggiunti, tolti, divisi, fusi e cambiati di stile di un
//! pacchetto dell'editor, salvati sull'`.odt` da cui viene: ogni gesto su ogni
//! paragrafo del corpus, sequenze a caso, e che cosa si scrive.

use std::collections::BTreeMap;
use std::io::{Cursor, Write};
use std::sync::Arc;

use fub_format_rich::projection::AtomKind;
use fub_format_rich::salvataggio::Rifiuto;
use fub_format_rich::{RichError, Saved};
use wordcraft_doc::numbering::ListKind;
use wordcraft_doc::props::{Align, NumRef};
use wordcraft_doc::{para_block, Block, CharProps, Document, Paragraph, Path, Pos, StoryRef};

use crate::common::storie::{changed, worker};
use crate::corrispondenza::{odt, odt_con};
use crate::salvataggio_odt::{
    contenuto, corpus, in_parallelo, pacchetto, rifiuto, salva, scritto, testi, Lcg,
};

// ── I gesti dell'editor ────────────────────────────────────────────────────

/// I posti di tutti i paragrafi del corpo, celle comprese, nell'ordine.
pub fn posti(document: &Document) -> Vec<Path> {
    fn dentro(blocks: &[Arc<Block>], qui: &[u32], out: &mut Vec<Path>) {
        for (i, block) in blocks.iter().enumerate() {
            let qui = [qui, &[i as u32]].concat();
            match &**block {
                Block::Para(_) => out.push(Path(qui)),
                Block::Table(table) => {
                    for (r, row) in table.rows.iter().enumerate() {
                        for (c, cell) in row.cells.iter().enumerate() {
                            dentro(
                                &cell.blocks,
                                &[&qui[..], &[r as u32, c as u32]].concat(),
                                out,
                            );
                        }
                    }
                }
            }
        }
    }
    let mut out = Vec::new();
    dentro(&document.body, &[], &mut out);
    out
}

pub fn pos(path: &Path, off: usize) -> Pos {
    Pos::new(StoryRef::Body, path.clone(), off)
}

pub fn lungo(d: &Document, path: &Path) -> Option<usize> {
    d.para(StoryRef::Body, path).map(|p| p.text.len())
}

pub fn fratello(path: &Path, di: isize) -> Option<Path> {
    Some(path.with_last(path.last().checked_add_signed(di)?))
}

/// Metà del testo, fra due caratteri.
pub fn mezzo(p: &Paragraph) -> usize {
    let quanti = p.text.chars().count();
    p.text
        .char_indices()
        .nth(quanti / 2)
        .map_or(0, |(at, _)| at)
}

/// Invio in fondo, e una parola scritta nel paragrafo nuovo.
pub fn invio(d: &mut Document, path: &Path, testo: &str) -> Option<()> {
    let fine = lungo(d, path)?;
    let qui = d.split_paragraph(&pos(path, fine)).ok()?;
    if !testo.is_empty() {
        let props = d.para(StoryRef::Body, &qui.path)?.mark.clone();
        d.insert_text(&qui, testo, &props).ok()?;
    }
    Some(())
}

/// Il paragrafo selezionato per intero e tolto con la sua fine.
pub fn togli(d: &mut Document, path: &Path) -> Option<()> {
    let dopo = fratello(path, 1)?;
    lungo(d, &dopo)?;
    d.delete_range(&pos(path, 0), &pos(&dopo, 0)).ok()?;
    Some(())
}

/// Backspace all'inizio del paragrafo dopo.
pub fn fondi(d: &mut Document, path: &Path) -> Option<()> {
    let dopo = fratello(path, 1)?;
    lungo(d, &dopo)?;
    let fine = lungo(d, path)?;
    d.delete_range(&pos(path, fine), &pos(&dopo, 0)).ok()?;
    Some(())
}

pub fn elenco(d: &mut Document, path: &Path, kind: ListKind) -> Option<()> {
    let num = match d.numbering.find_kind(kind) {
        Some(num) => num,
        None => Arc::make_mut(&mut d.numbering).try_add_list(kind).ok()?,
    };
    let para = d.para_mut(StoryRef::Body, path).ok()?;
    para.props.numbering = Some(NumRef { num, level: 0 });
    para.props.list_item = None;
    para.props.indent_left = None;
    para.props.indent_first = None;
    if para.props.style.is_none() {
        para.props.style = Some("ListParagraph".into());
    }
    Some(())
}

pub fn props(
    d: &mut Document,
    path: &Path,
    cambia: impl Fn(&mut wordcraft_doc::ParaProps),
) -> Option<()> {
    cambia(&mut d.para_mut(StoryRef::Body, path).ok()?.props);
    Some(())
}

pub type Gesto = fn(&mut Document, &Path) -> Option<()>;

pub const GESTI: &[(&str, Gesto)] = &[
    ("invio in fondo", |d, p| invio(d, p, "")),
    ("invio e una parola", |d, p| invio(d, p, "Nuovo")),
    ("invio all'inizio", |d, p| {
        d.split_paragraph(&pos(p, 0)).ok().map(|_| ())
    }),
    ("diviso a metà", |d, p| {
        let a = mezzo(d.para(StoryRef::Body, p)?);
        d.split_paragraph(&pos(p, a)).ok().map(|_| ())
    }),
    ("tre incollati", |d, p| {
        for testo in ["terzo", "secondo", "primo"] {
            let nuovo = Paragraph::with_text(testo, CharProps::default());
            let dopo = fratello(p, 1)?;
            d.insert_block(StoryRef::Body, &dopo, Block::Para(nuovo))
                .ok()?;
        }
        Some(())
    }),
    ("tolto", togli),
    ("fuso col prossimo", fondi),
    ("titolo", |d, p| {
        props(d, p, |x| x.style = Some("Heading1".into()))
    }),
    ("citazione", |d, p| {
        props(d, p, |x| x.style = Some("Quote".into()))
    }),
    ("normale", |d, p| props(d, p, |x| x.style = None)),
    ("al centro", |d, p| {
        props(d, p, |x| x.align = Some(Align::Center))
    }),
    ("rientro e spazi", |d, p| {
        props(d, p, |x| {
            x.indent_left = Some(36.0);
            x.space_before = Some(12.0);
        })
    }),
    ("pagina nuova prima", |d, p| {
        props(d, p, |x| x.page_break_before = Some(true))
    }),
    ("elenco puntato", |d, p| elenco(d, p, ListKind::Bullet)),
    ("elenco numerato", |d, p| elenco(d, p, ListKind::Numbered)),
    ("fuori dall'elenco", |d, p| {
        d.para(StoryRef::Body, p)?.props.numbering?;
        props(d, p, |x| x.numbering = Some(NumRef { num: 0, level: 0 }))
    }),
    ("un livello più dentro", |d, p| {
        d.para(StoryRef::Body, p)?.props.numbering?;
        props(d, p, |x| {
            if let Some(n) = &mut x.numbering {
                n.level = (n.level + 1).min(8);
            }
        })
    }),
];

/// Fa il gesto sul paragrafo `n`; `None` se lì non si può fare o non cambia
/// niente.
pub fn fatto(base: &[u8], n: usize, gesto: Gesto) -> Option<Vec<u8>> {
    let mut riuscito = false;
    let voluto = worker(base, |d| {
        let Some(path) = posti(d).get(n).cloned() else {
            return;
        };
        let prima = d.clone();
        riuscito = gesto(d, &path).is_some() && *d != prima;
        if !riuscito {
            *d = prima;
        }
    });
    riuscito.then_some(voluto)
}

pub fn specie(rifiuto: &Rifiuto) -> String {
    let valore = serde_json::to_value(rifiuto).unwrap();
    valore["rifiuto"].as_str().unwrap().to_string()
}

// ── Il corpus ──────────────────────────────────────────────────────────────

/// Ogni gesto su ogni paragrafo: si salva, e il file riaperto è quello
/// voluto; o si rifiuta. Salvare di nuovo non scrive, e un'altra modifica
/// sullo stesso pacchetto si salva sul file nuovo. `ODT_GESTI=1` stampa ogni
/// rifiuto.
#[test]
fn ogni_gesto_su_ogni_paragrafo_del_corpus() {
    let tutti = std::env::var("ODT_GESTI").is_ok();
    let esiti = in_parallelo(&corpus(), |nome, file| {
        let base = pacchetto(file);
        let mut conti: BTreeMap<(usize, String), usize> = BTreeMap::new();
        let mut errori = Vec::new();
        for n in 0..testi(&base).len() {
            for (g, (gesto, fai)) in GESTI.iter().enumerate() {
                let Some(voluto) = fatto(&base, n, *fai) else {
                    continue;
                };
                let qui = format!("{nome} {n}, {gesto}");
                let esito = match salva(file, &voluto) {
                    Ok(Saved::Bytes(nuovo)) => {
                        let parti = changed(file, &nuovo);
                        if !parti
                            .iter()
                            .all(|p| p == "content.xml" || p == "styles.xml")
                        {
                            errori.push(format!("{qui}: cambia {parti:?}"));
                        }
                        if testi(&pacchetto(&nuovo)) != testi(&voluto) {
                            errori.push(format!("{qui}: un altro testo"));
                        }
                        match salva(&nuovo, &voluto) {
                            Ok(Saved::Unchanged) => {}
                            altro => errori.push(format!("{qui}, di nuovo: {:?}", altro.err())),
                        }
                        // Sul file nuovo, una parola in più nello stesso posto.
                        let ancora = fatto(&voluto, n, |d, p| {
                            let props = d.para(StoryRef::Body, p)?.mark.clone();
                            d.insert_text(&pos(p, 0), "Ancora ", &props)
                                .ok()
                                .map(|_| ())
                        });
                        if let Some(ancora) = ancora {
                            match salva(&nuovo, &ancora) {
                                Ok(Saved::Bytes(_)) => "salvato".to_string(),
                                Err(RichError::Rifiuto(r)) => {
                                    format!("salvato, poi {}", specie(&r))
                                }
                                altro => {
                                    errori.push(format!("{qui}, poi: {:?}", altro.err()));
                                    continue;
                                }
                            }
                        } else {
                            "salvato".into()
                        }
                    }
                    // Lo stesso aspetto detto in un altro modo.
                    Ok(Saved::Unchanged) => "uguale".into(),
                    Err(RichError::Rifiuto(r)) => {
                        if tutti {
                            println!("{qui}: {r:?}");
                        }
                        specie(&r)
                    }
                    Err(altro) => {
                        errori.push(format!("{qui}: {altro:?}"));
                        continue;
                    }
                };
                *conti.entry((g, esito)).or_default() += 1;
            }
        }
        (conti, errori)
    });
    let mut somma: BTreeMap<usize, BTreeMap<String, usize>> = BTreeMap::new();
    let mut errori = Vec::new();
    for (conti, e) in esiti {
        for ((g, esito), n) in conti {
            *somma.entry(g).or_default().entry(esito).or_default() += n;
        }
        errori.extend(e);
    }
    for (g, conti) in &somma {
        println!("{}: {conti:?}", GESTI[*g].0);
    }
    assert!(
        errori.is_empty(),
        "{} errori\n{}",
        errori.len(),
        errori[..errori.len().min(60)].join("\n")
    );
    // Nessun gesto fallisce la rilettura: ciò che non si porta si sa prima.
    for (g, conti) in &somma {
        let salvati = conti.get("salvato").copied().unwrap_or_default();
        let sbagliati = conti.keys().any(|esito| esito.ends_with("rilettura"));
        assert!(salvati > 0 && !sbagliati, "{}: {conti:?}", GESTI[*g].0);
    }
}

/// Gesti a caso, uno sull'altro, sullo stesso pacchetto, con un salvataggio
/// ogni pochi gesti: ogni salvataggio scrive ciò che si vuole o rifiuta.
#[test]
fn gesti_a_caso_uno_sull_altro() {
    let giri: usize = std::env::var("ODT_GIRI")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(30);
    let conti = in_parallelo(&corpus(), |nome, file| {
        let mut rng = Lcg(nome
            .bytes()
            .fold(11, |n, b| n.wrapping_mul(31) + u64::from(b)));
        let mut file = file.to_vec();
        let mut attuale = pacchetto(&file);
        let (mut scritti, mut rifiuti) = (0, 0);
        for giro in 0..giri {
            let mut voluto = attuale.clone();
            let mut nomi = Vec::new();
            for _ in 0..1 + rng.next(3) {
                let (gesto, fai) = GESTI[rng.next(GESTI.len())];
                let n = rng.next(testi(&voluto).len());
                if let Some(nuovo) = fatto(&voluto, n, fai) {
                    voluto = nuovo;
                    nomi.push((gesto, n));
                }
            }
            match salva(&file, &voluto) {
                Ok(Saved::Bytes(nuovo)) => {
                    assert_eq!(
                        testi(&pacchetto(&nuovo)),
                        testi(&voluto),
                        "{nome}, giro {giro}: {nomi:?}"
                    );
                    assert_eq!(
                        salva(&nuovo, &voluto),
                        Ok(Saved::Unchanged),
                        "{nome}, giro {giro}: {nomi:?}"
                    );
                    (file, attuale) = (nuovo, voluto);
                    scritti += 1;
                }
                Ok(Saved::Unchanged) => attuale = voluto,
                Err(RichError::Rifiuto(r)) => {
                    println!("{nome}, giro {giro}: {r:?} {nomi:?}");
                    rifiuti += 1;
                }
                Err(altro) => panic!("{nome}, giro {giro}: {altro:?} {nomi:?}"),
            }
        }
        (scritti, rifiuti)
    });
    let somma = conti.iter().fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1));
    println!("scritti {}, rifiutati {}", somma.0, somma.1);
    assert!(somma.0 > somma.1, "{somma:?}");
}

// ── Che cosa si scrive ─────────────────────────────────────────────────────

pub const STILI: &str = "<style:style style:name=\"P1\" style:family=\"paragraph\">\
    <style:paragraph-properties fo:text-align=\"center\"/></style:style>\
    <style:style style:name=\"T1\" style:family=\"text\">\
    <style:text-properties fo:font-weight=\"bold\"/></style:style>\
    <text:list-style style:name=\"L1\"><text:list-level-style-number text:level=\"1\" \
    style:num-format=\"1\" style:num-suffix=\".\"/><text:list-level-style-number text:level=\"2\" \
    style:num-format=\"a\" style:num-suffix=\".\"/></text:list-style>";

/// Un `.odt` che ha anche `styles.xml`, con gli stili comuni dati.
pub fn odt_con_stili(comuni: &str, corpo: &str) -> Vec<u8> {
    odt_con_tutti("", comuni, corpo)
}

/// Lo stesso, con altri stili automatici oltre a [`STILI`].
pub fn odt_con_tutti(automatici: &str, comuni: &str, corpo: &str) -> Vec<u8> {
    let stili = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<office:document-styles \
         xmlns:office=\"urn:oasis:names:tc:opendocument:xmlns:office:1.0\" \
         xmlns:style=\"urn:oasis:names:tc:opendocument:xmlns:style:1.0\" \
         xmlns:text=\"urn:oasis:names:tc:opendocument:xmlns:text:1.0\" \
         xmlns:fo=\"urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0\">\
         <office:styles>{comuni}</office:styles></office:document-styles>"
    );
    let mut zip =
        zip::ZipWriter::new_append(Cursor::new(odt_con(&format!("{STILI}{automatici}"), corpo)))
            .unwrap();
    zip.start_file("styles.xml", zip::write::SimpleFileOptions::default())
        .unwrap();
    zip.write_all(stili.as_bytes()).unwrap();
    zip.finish().unwrap().into_inner()
}

pub fn dopo(corpo: &str, gesto: impl Fn(&mut Document)) -> String {
    let file = odt_con_stili("", corpo);
    let voluto = worker(&pacchetto(&file), |d| gesto(d));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    contenuto(&nuovo)
}

pub fn no(corpo: &str, gesto: impl Fn(&mut Document)) -> Rifiuto {
    let file = odt_con(STILI, corpo);
    rifiuto(&file, &worker(&pacchetto(&file), |d| gesto(d)))
}

#[test]
fn invio_e_i_byte_attorno_restano() {
    let corpo = "<!-- a --><text:p text:style-name=\"P1\">uno</text:p><!-- b -->\
        <text:p>due</text:p><!-- c -->";
    assert_eq!(
        dopo(corpo, |d| invio(d, &Path::top(0), "nuovo").unwrap()),
        "<!-- a --><text:p text:style-name=\"P1\">uno</text:p>\
         <text:p text:style-name=\"P1\">nuovo</text:p><!-- b --><text:p>due</text:p><!-- c -->"
    );
}

#[test]
fn diviso_e_fuso_tengono_gli_involucri() {
    let corpo = "<text:p text:style-name=\"P1\">uno <text:span text:style-name=\"T1\">due tre\
        </text:span> quattro</text:p><text:p>cinque</text:p>";
    let diviso = dopo(corpo, |d| {
        d.split_paragraph(&Pos::body(0, 8)).unwrap();
    });
    assert_eq!(
        diviso,
        "<text:p text:style-name=\"P1\">uno <text:span text:style-name=\"T1\">due<text:s/>\
         </text:span></text:p><text:p text:style-name=\"P1\"><text:span text:style-name=\"T1\">\
         tre</text:span> quattro</text:p><text:p>cinque</text:p>"
    );
    let fuso = dopo(corpo, |d| fondi(d, &Path::top(0)).unwrap());
    assert_eq!(
        fuso,
        "<text:p text:style-name=\"P1\">uno <text:span text:style-name=\"T1\">due tre\
         </text:span> quattrocinque</text:p>"
    );
}

#[test]
fn una_voce_nuova_tiene_elenco_e_livello() {
    let corpo = "<text:list text:style-name=\"L1\"><text:list-item><text:p>uno</text:p>\
        <text:list><text:list-item><text:p>dentro</text:p></text:list-item></text:list>\
        </text:list-item><text:list-item><text:p>due</text:p></text:list-item></text:list>\
        <text:p>fine</text:p>";
    for n in 0..3 {
        let testo = dopo(corpo, |d| invio(d, &Path::top(n), "nuova").unwrap());
        assert_eq!(testo.matches("<text:p>").count(), 5, "{testo}");
        assert_eq!(
            testo.matches("text:style-name=\"L1\"").count(),
            1,
            "{testo}"
        );
    }
    let senza = dopo(corpo, |d| {
        d.body.remove(1);
    });
    assert!(!senza.contains("dentro"), "{senza}");
    assert_eq!(senza.matches("<text:list-item").count(), 2, "{senza}");
}

#[test]
fn un_paragrafo_diventa_titolo_e_voce_d_elenco() {
    let titolo = dopo("<text:p>uno</text:p><text:p>due</text:p>", |d| {
        props(d, &Path::top(0), |x| x.style = Some("Heading1".into())).unwrap()
    });
    assert!(titolo.starts_with("<text:h "), "{titolo}");
    assert!(titolo.contains("text:outline-level=\"1\""), "{titolo}");
    let voce = dopo("<text:p>uno</text:p><text:p>due</text:p>", |d| {
        elenco(d, &Path::top(0), ListKind::Bullet).unwrap()
    });
    assert!(voce.starts_with("<text:list"), "{voce}");
    assert!(voce.ends_with("</text:list><text:p>due</text:p>"), "{voce}");
    // Senza `styles.xml` uno stile nuovo non ha dove stare.
    assert!(matches!(
        no("<text:p>uno</text:p>", |d| {
            props(d, &Path::top(0), |x| x.style = Some("Heading1".into())).unwrap()
        }),
        Rifiuto::Paragrafo { .. }
    ));
}

#[test]
fn in_un_documento_vuoto_si_scrive() {
    for corpo in ["", "<text:p/>"] {
        let file = odt(corpo);
        let voluto = worker(&pacchetto(&file), |d| {
            d.insert_text(&Pos::body(0, 0), "primo", &CharProps::default())
                .unwrap();
            invio(d, &Path::top(0), "secondo").unwrap();
        });
        let nuovo = scritto(&file, &voluto);
        assert_eq!(testi(&pacchetto(&nuovo)), ["primo", "secondo"]);
        assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    }
}

#[test]
fn in_una_cella_i_paragrafi_si_aggiungono_e_si_tolgono() {
    let corpo = "<table:table><table:table-column/><table:table-row><table:table-cell>\
        <text:p>a</text:p><text:p>b</text:p></table:table-cell></table:table-row></table:table>\
        <text:p>fine</text:p>";
    let nuovo = dopo(corpo, |d| invio(d, &Path(vec![0, 0, 0, 0]), "x").unwrap());
    assert!(
        nuovo.contains("<text:p>a</text:p><text:p>x</text:p><text:p>b</text:p>"),
        "{nuovo}"
    );
    let tolto = dopo(corpo, |d| togli(d, &Path(vec![0, 0, 0, 0])).unwrap());
    assert!(
        tolto.contains("<table:table-cell><text:p>b</text:p></table:table-cell>"),
        "{tolto}"
    );
}

// ── Ciò che non si indovina ────────────────────────────────────────────────

/// Quale di due paragrafi uguali se n'è andato non si sa: se nell'`.odt` sono
/// uguali non conta, altrimenti è un rifiuto.
#[test]
fn due_paragrafi_uguali_e_se_ne_toglie_uno() {
    let uguali = "<text:p>x</text:p><text:p>x</text:p><text:p>fine</text:p>";
    assert_eq!(
        dopo(uguali, |d| drop(d.body.remove(0))),
        "<text:p>x</text:p><text:p>fine</text:p>"
    );
    let diversi =
        "<text:p text:style-name=\"A\">x</text:p><text:p text:style-name=\"B\">x</text:p>\
        <text:p>fine</text:p>";
    for n in 0..2 {
        assert!(matches!(
            no(diversi, |d| drop(d.body.remove(n))),
            Rifiuto::Blocchi { .. }
        ));
    }
}

/// Ciò che il pacchetto non mostra non se ne va in silenzio.
#[test]
fn un_oggetto_nascosto_ferma_chi_toglie_e_segue_chi_divide() {
    let corpo = "<text:p>primo</text:p><text:p>prima parte <text:toc-mark \
        text:string-value=\"voce\" text:outline-level=\"1\"/>seconda parte</text:p>\
        <text:p>dopo</text:p>";
    assert!(matches!(
        no(corpo, |d| drop(d.body.remove(1))),
        Rifiuto::Nascosto {
            specie: AtomKind::Opaque | AtomKind::Marker,
            ..
        }
    ));
    for off in [5, 20] {
        let diviso = dopo(corpo, |d| {
            d.split_paragraph(&Pos::body(1, off)).unwrap();
        });
        assert_eq!(diviso.matches("<text:toc-mark").count(), 1, "{diviso}");
        assert!(diviso.contains("\"1\"/>seconda"), "{diviso}");
    }
    let fuso = dopo(corpo, |d| fondi(d, &Path::top(0)).unwrap());
    assert_eq!(fuso.matches("<text:toc-mark").count(), 1, "{fuso}");
}

/// Spostato: il paragrafo porta con sé i suoi dati.
#[test]
fn un_paragrafo_spostato_porta_i_suoi_dati() {
    let corpo = "<text:p>uno</text:p><text:p text:style-name=\"P1\">due <text:toc-mark \
        text:string-value=\"v\" text:outline-level=\"1\"/>parole</text:p><text:p>tre</text:p>\
        <text:p>quattro</text:p>";
    let spostato = dopo(corpo, |d| {
        let blocco = d.body.remove(1);
        d.body.push(blocco);
    });
    assert!(
        spostato.starts_with("<text:p>uno</text:p><text:p>tre</text:p><text:p>quattro</text:p>")
    );
    assert_eq!(spostato.matches("<text:toc-mark").count(), 1, "{spostato}");
    assert!(spostato.contains("text:style-name=\"P1\""), "{spostato}");
}

/// Una nota se ne va soltanto col paragrafo che la tiene.
#[test]
fn una_nota_se_ne_va_col_suo_paragrafo() {
    let corpo = "<text:p>uno</text:p><text:p>pagina <text:page-number>1</text:page-number>, qui\
        </text:p><text:p>tre</text:p>";
    assert_eq!(
        dopo(corpo, |d| drop(d.body.remove(1))),
        "<text:p>uno</text:p><text:p>tre</text:p>"
    );
}

#[test]
fn ciò_che_il_codec_non_scrive_è_un_rifiuto() {
    let corpo = "<text:p>uno</text:p><text:p>due</text:p>";
    assert!(matches!(
        no(corpo, |d| d
            .para_mut(StoryRef::Body, &Path::top(0))
            .unwrap()
            .props
            .align = Some(Align::Distribute)),
        Rifiuto::Paragrafo { .. }
    ));
    // Anche in un paragrafo nuovo.
    assert!(matches!(
        no(corpo, |d| {
            let mut nuovo = Paragraph::with_text("x", CharProps::default());
            nuovo.props.keep_next = Some(true);
            d.body.insert(1, para_block(nuovo));
        }),
        Rifiuto::Paragrafo { .. }
    ));
}

/// Con `FUB_SOFFICE`, il percorso di `soffice`, LibreOffice apre un file
/// scritto qui per ogni gesto e file del corpus, e ci legge le stesse righe
/// tranne quelle attorno al gesto. Senza, non fa niente: in CI lo fa il job
/// `libreoffice`.
#[test]
fn libreoffice_apre_ciò_che_si_scrive() {
    let Some(soffice) = std::env::var_os("FUB_SOFFICE") else {
        return;
    };
    let dir = std::env::temp_dir().join(format!("fub-odt-lo-{}", std::process::id()));
    std::fs::create_dir_all(&dir).unwrap();
    let mut coppie = Vec::new();
    for (f, (file, odt)) in corpus().into_iter().enumerate() {
        std::fs::write(dir.join(format!("{f}.odt")), &odt).unwrap();
        let base = pacchetto(&odt);
        for (g, (gesto, fai)) in GESTI.iter().enumerate() {
            // Il primo paragrafo su cui il gesto si salva.
            let scritto = (0..testi(&base).len()).find_map(|n| {
                let voluto = fatto(&base, n, *fai)?;
                match salva(&odt, &voluto) {
                    Ok(Saved::Bytes(nuovo)) => Some(nuovo),
                    _ => None,
                }
            });
            if let Some(scritto) = scritto {
                let nome = format!("{f}-{g}");
                std::fs::write(dir.join(format!("{nome}.odt")), scritto).unwrap();
                coppie.push((f, nome, format!("{file}, {gesto}")));
            }
        }
    }
    let file = (std::fs::read_dir(&dir).unwrap()).map(|voce| voce.unwrap().path());
    let file: Vec<_> = file.collect();
    let mut child = std::process::Command::new(&soffice)
        .arg("--headless")
        .arg(format!(
            "-env:UserInstallation=file://{}",
            dir.join("profilo").display()
        ))
        .args(["--convert-to", "txt:Text", "--outdir"])
        .arg(&dir)
        .args(file)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .unwrap();
    let inizio = std::time::Instant::now();
    let esito = loop {
        if let Some(esito) = child.try_wait().unwrap() {
            break Some(esito);
        }
        if inizio.elapsed() > std::time::Duration::from_secs(600) {
            let _ = child.kill();
            let _ = child.wait();
            break None;
        }
        std::thread::sleep(std::time::Duration::from_millis(100));
    };
    // Il numero di una voce cambia con quelle sopra: contano le lettere.
    let righe = |nome: &str| -> Option<Vec<String>> {
        let testo = std::fs::read(dir.join(format!("{nome}.txt"))).ok()?;
        let testo = String::from_utf8_lossy(&testo).into_owned();
        Some(
            (testo.lines())
                .map(|riga| riga.trim_start_matches(|c: char| !c.is_alphabetic()).trim())
                .filter(|riga| !riga.is_empty())
                .map(str::to_string)
                .collect(),
        )
    };
    let mancano = |a: &[String], b: &[String]| {
        let mut b = b.to_vec();
        (a.iter())
            .filter(|riga| match b.iter().position(|altra| altra == *riga) {
                Some(n) => {
                    b.swap_remove(n);
                    false
                }
                None => true,
            })
            .count()
    };
    let mut rotti = Vec::new();
    for (f, nome, che) in &coppie {
        match (righe(&f.to_string()), righe(nome)) {
            (Some(prima), Some(dopo)) => {
                let (tolte, nuove) = (mancano(&prima, &dopo), mancano(&dopo, &prima));
                if tolte > 3 || nuove > 4 {
                    rotti.push(format!("{che}: {tolte} righe tolte, {nuove} nuove"));
                }
            }
            (None, _) => rotti.push(format!("{che}: non apre nemmeno il file di partenza")),
            (_, None) => rotti.push(format!("{che}: non lo apre")),
        }
    }
    println!("aperti da LibreOffice: {}", coppie.len() - rotti.len());
    let _ = std::fs::remove_dir_all(&dir);
    assert!(esito.is_some_and(|e| e.success()), "LibreOffice: {esito:?}");
    assert!(coppie.len() > 100, "{}", coppie.len());
    assert!(rotti.is_empty(), "{}", rotti.join("\n"));
}
