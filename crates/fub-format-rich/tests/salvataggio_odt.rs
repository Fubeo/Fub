//! Il pacchetto dell'editor salvato sull'`.odt` da cui viene
//! (`fub_format_rich::salvataggio`): una parola in ogni paragrafo del corpus,
//! i salvataggi di fila, i formati, i rifiuti e le modifiche a caso.

use std::collections::BTreeMap;
use std::io::{Cursor, Read};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use fub_format_rich::corrispondenza::Motivo;
use fub_format_rich::projection::AtomKind;
use fub_format_rich::salvataggio::{prova, Rifiuto};
use fub_format_rich::{open_package, save_package, Codec, ReadOnly, RichError, Saved};
use wordcraft_doc::para::OBJ;
use wordcraft_doc::props::{Highlight, Underline, VertAlign};
use wordcraft_doc::{para_block, Block, CharProps, Document, Paragraph, Rgb, TextColor};

use crate::common::storie::{changed, text, worker};
use crate::corrispondenza::{odt, odt_con};

type Edit = Box<dyn Fn(&mut Paragraph)>;

// ── Gli strumenti ──────────────────────────────────────────────────────────

pub fn pacchetto(file: &[u8]) -> Vec<u8> {
    open_package(Codec::Odt, file).unwrap().converted.unwrap()
}

/// Fa `edit` su ogni paragrafo del corpo, celle comprese, nell'ordine.
pub fn paragrafi(document: &mut Document, edit: &mut dyn FnMut(usize, &mut Paragraph)) {
    fn dentro(
        blocks: &mut [Arc<Block>],
        n: &mut usize,
        edit: &mut dyn FnMut(usize, &mut Paragraph),
    ) {
        for block in blocks {
            match Arc::make_mut(block) {
                Block::Para(para) => {
                    edit(*n, para);
                    *n += 1;
                }
                Block::Table(table) => {
                    for cell in table.rows.iter_mut().flat_map(|row| &mut row.cells) {
                        dentro(&mut cell.blocks, n, edit);
                    }
                }
            }
        }
    }
    dentro(&mut document.body, &mut 0, edit);
}

pub fn testi(pacchetto: &[u8]) -> Vec<String> {
    let mut out = Vec::new();
    let mut document = Codec::Docx.read(pacchetto).unwrap();
    paragrafi(&mut document, &mut |_, para| out.push(para.text.clone()));
    out
}

/// Il pacchetto con il paragrafo `n` cambiato, come lo scrive il worker.
pub fn cambia(pacchetto: &[u8], n: usize, edit: impl Fn(&mut Paragraph)) -> Vec<u8> {
    worker(pacchetto, |document| {
        paragrafi(document, &mut |i, para| {
            if i == n {
                edit(para);
            }
        })
    })
}

/// Cambia la prima parola del paragrafo, o ne scrive una se non ne ha.
fn parola(para: &mut Paragraph, nuova: &str) {
    let da = para.text.find(char::is_alphanumeric);
    let Some(da) = da else {
        let props = para.mark.clone();
        para.insert_text(0, nuova, &props).unwrap();
        return;
    };
    let a = para.text[da..]
        .find(|c: char| !c.is_alphanumeric())
        .map_or(para.text.len(), |n| da + n);
    let props = para.props_of_char(da).clone();
    para.delete(da, a).unwrap();
    para.insert_text(da, nuova, &props).unwrap();
}

pub fn sostituisci(para: &mut Paragraph, vecchio: &str, nuovo: &str) {
    let da = para.text.find(vecchio).unwrap();
    let props = para.props_of_char(da).clone();
    para.delete(da, da + vecchio.len()).unwrap();
    para.insert_text(da, nuovo, &props).unwrap();
}

/// Salva. Con `FUB_ODT_SCRITTI` ogni file scritto finisce anche in quella
/// cartella, dove lo può leggere un programma che non è il nostro.
pub fn salva(file: &[u8], pacchetto: &[u8]) -> Result<Saved, RichError> {
    let esito = save_package(Codec::Odt, file, pacchetto);
    if let (Ok(Saved::Bytes(nuovo)), Some(dove)) = (&esito, std::env::var_os("FUB_ODT_SCRITTI")) {
        static NUMERO: AtomicUsize = AtomicUsize::new(0);
        let n = NUMERO.fetch_add(1, Ordering::Relaxed);
        std::fs::write(Path::new(&dove).join(format!("{n}.odt")), nuovo).unwrap();
    }
    esito
}

pub fn scritto(file: &[u8], pacchetto: &[u8]) -> Vec<u8> {
    match salva(file, pacchetto).unwrap() {
        Saved::Bytes(bytes) => bytes,
        Saved::Unchanged => panic!("nessuna modifica"),
    }
}

pub fn rifiuto(file: &[u8], pacchetto: &[u8]) -> Rifiuto {
    match salva(file, pacchetto) {
        Err(RichError::Rifiuto(rifiuto)) => rifiuto,
        altro => panic!("{altro:?}"),
    }
}

/// Le voci dello zip nell'ordine, coi byte compressi com'erano.
fn grezze(file: &[u8]) -> Vec<(String, Vec<u8>)> {
    let mut archive = zip::ZipArchive::new(Cursor::new(file)).unwrap();
    (0..archive.len())
        .map(|i| {
            let mut entry = archive.by_index_raw(i).unwrap();
            let mut data = Vec::new();
            entry.read_to_end(&mut data).unwrap();
            (entry.name().unwrap().into_owned(), data)
        })
        .collect()
}

/// Del file è cambiato soltanto `content.xml`, e lì soltanto l'interno di un
/// paragrafo; ogni altra voce ha gli stessi byte compressi, allo stesso posto.
fn solo_un_paragrafo(prima: &[u8], dopo: &[u8]) {
    let (a, b) = (grezze(prima), grezze(dopo));
    let nomi = |voci: &[(String, Vec<u8>)]| voci.iter().map(|v| v.0.clone()).collect::<Vec<_>>();
    assert_eq!(nomi(&a), nomi(&b));
    for (a, b) in a.iter().zip(&b) {
        assert!(a.0 == "content.xml" || a.1 == b.1, "{} è cambiata", a.0);
    }
    let (a, b) = (text(prima, "content.xml"), text(dopo, "content.xml"));
    let testa = a.bytes().zip(b.bytes()).take_while(|(a, b)| a == b).count();
    let coda = (a.bytes().rev().zip(b.bytes().rev()))
        .take_while(|(a, b)| a == b)
        .count()
        .min(a.len().min(b.len()) - testa);
    // Il paragrafo più esterno aperto dove comincia la differenza.
    let mut aperti = Vec::new();
    let mut fine = None;
    let mut at = 0;
    while let Some(da) = a[at..].find('<').map(|n| at + n) {
        let a_ = a[da..].find('>').map_or(a.len(), |n| da + n + 1);
        let tag = &a[da..a_];
        let nome = tag.trim_start_matches(['<', '/']);
        if nome.starts_with("text:p") && nome[6..].starts_with([' ', '>', '/'])
            || nome.starts_with("text:h") && nome[6..].starts_with([' ', '>', '/'])
        {
            if tag.starts_with("</") {
                let aperto: usize = aperti.pop().unwrap();
                if aperti.is_empty() && aperto <= testa && a_ > testa {
                    fine = Some(a_);
                }
            } else if !tag.ends_with("/>") {
                aperti.push(da);
            } else if aperti.is_empty() && da <= testa && a_ > testa {
                fine = Some(a_);
            }
        }
        at = a_;
    }
    let fine = fine.unwrap_or_else(|| panic!("la differenza non è in un paragrafo: {testa}"));
    assert!(a.len() - coda <= fine, "cambia più di un paragrafo");
}

pub struct Lcg(pub u64);

impl Lcg {
    pub fn next(&mut self, sotto: usize) -> usize {
        self.0 = (self.0)
            .wrapping_mul(6_364_136_223_846_793_005)
            .wrapping_add(1_442_695_040_888_963_407);
        (self.0 >> 33) as usize % sotto.max(1)
    }
}

/// I file del corpus su cui un pacchetto si salva.
pub fn corpus() -> Vec<(String, Vec<u8>)> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("tests/corpus/odt");
    let mut out: Vec<(String, Vec<u8>)> = std::fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap())
        .map(|entry| {
            (
                entry.file_name().into_string().unwrap(),
                std::fs::read(entry.path()).unwrap(),
            )
        })
        .filter(|(_, bytes)| matches!(prova(bytes), Ok(Ok(()))))
        .collect();
    out.sort();
    out
}

pub fn in_parallelo<T: Send>(
    file: &[(String, Vec<u8>)],
    fai: impl Fn(&str, &[u8]) -> T + Sync,
) -> Vec<T> {
    std::thread::scope(|scope| {
        let fai = &fai;
        let corse: Vec<_> = file
            .iter()
            .map(|(nome, bytes)| scope.spawn(move || fai(nome, bytes)))
            .collect();
        corse.into_iter().map(|c| c.join().unwrap()).collect()
    })
}

// ── Il corpus ──────────────────────────────────────────────────────────────

/// La conversione dà sempre lo stesso documento, e un pacchetto riscritto
/// senza modifiche non è una modifica.
#[test]
fn senza_modifiche_nessun_byte_cambia() {
    let file = corpus();
    assert_eq!(file.len(), 14);
    in_parallelo(&file, |nome, bytes| {
        let pacchetto = pacchetto(bytes);
        assert_eq!(
            Codec::Docx.read(&pacchetto),
            Codec::Docx.read(&self::pacchetto(bytes)),
            "{nome}"
        );
        assert_eq!(salva(bytes, &pacchetto), Ok(Saved::Unchanged), "{nome}");
        let riscritto = worker(&pacchetto, |_| {});
        assert_eq!(salva(bytes, &riscritto), Ok(Saved::Unchanged), "{nome}");
    });
}

/// Una parola cambiata in ogni paragrafo di ogni file: cambia soltanto quel
/// paragrafo; salvare di nuovo non cambia niente; un'altra modifica sullo
/// stesso pacchetto si salva sul file nuovo. I rifiuti sono questi e basta.
#[test]
fn una_parola_in_ogni_paragrafo_del_corpus() {
    let esiti = in_parallelo(&corpus(), |nome, file| {
        let pacchetto = pacchetto(file);
        let mut conti: BTreeMap<String, usize> = BTreeMap::new();
        let mut errori = Vec::new();
        for n in 0..testi(&pacchetto).len() {
            let primo = cambia(&pacchetto, n, |para| parola(para, "modificata"));
            let voluti = testi(&primo);
            let nuovo = match salva(file, &primo) {
                Ok(Saved::Bytes(nuovo)) => nuovo,
                Ok(Saved::Unchanged) => {
                    errori.push(format!("{nome} {n}: modifica taciuta"));
                    continue;
                }
                Err(RichError::Rifiuto(rifiuto)) => {
                    let valore = serde_json::to_value(&rifiuto).unwrap();
                    let specie = valore["rifiuto"].as_str().unwrap();
                    *conti.entry(specie.into()).or_default() += 1;
                    // Le voci di un indice sono chiuse, e la cella coperta da
                    // una unita non si vede: l'editor non ci scrive.
                    if !matches!(rifiuto, Rifiuto::Indice { .. } | Rifiuto::Tabella { .. }) {
                        errori.push(format!("{nome} {n}: {rifiuto:?} in {:?}", voluti[n]));
                    }
                    continue;
                }
                Err(altro) => {
                    errori.push(format!("{nome} {n}: {altro:?}"));
                    continue;
                }
            };
            *conti.entry("pulito".into()).or_default() += 1;
            solo_un_paragrafo(file, &nuovo);
            assert_eq!(testi(&self::pacchetto(&nuovo)), voluti, "{nome} {n}");
            if salva(&nuovo, &primo) != Ok(Saved::Unchanged) {
                errori.push(format!("{nome} {n}: il secondo salvataggio scrive"));
            }
            // Sullo stesso pacchetto, un'altra modifica allo stesso posto.
            let secondo = cambia(&primo, n, |para| parola(para, "ancora"));
            match salva(&nuovo, &secondo) {
                Ok(Saved::Bytes(ultimo)) => {
                    solo_un_paragrafo(&nuovo, &ultimo);
                    assert_eq!(testi(&self::pacchetto(&ultimo)), testi(&secondo));
                    if salva(&ultimo, &secondo) != Ok(Saved::Unchanged) {
                        errori.push(format!("{nome} {n}: il quarto salvataggio scrive"));
                    }
                }
                altro => errori.push(format!("{nome} {n}, di nuovo: {:?}", altro.err())),
            }
        }
        (nome.to_string(), conti, errori)
    });
    let mut totale: BTreeMap<String, usize> = BTreeMap::new();
    let mut errori = Vec::new();
    for (nome, conti, e) in esiti {
        println!("{nome}: {conti:?}");
        for (specie, n) in conti {
            *totale.entry(specie).or_default() += n;
        }
        errori.extend(e);
    }
    println!("in tutto: {totale:?}");
    assert!(errori.is_empty(), "{totale:?}\n{}", errori.join("\n"));
}

/// Un formato su una parola di ogni paragrafo: si salva e si rilegge, o si
/// rifiuta; mai un file che dice un'altra cosa.
#[test]
fn un_formato_in_ogni_paragrafo_del_corpus() {
    type Formato = (&'static str, fn(&mut CharProps));
    let formati: [Formato; 4] = [
        ("barrato", |p| p.strike = Some(true)),
        ("dimensione", |p| p.size = Some(23.0)),
        ("colore", |p| {
            p.color = Some(TextColor::Rgb(Rgb(0x12, 0x34, 0x56)))
        }),
        ("carattere", |p| p.font = Some("Courier New".into())),
    ];
    let esiti = in_parallelo(&corpus(), |nome, file| {
        let pacchetto = pacchetto(file);
        let mut errori = Vec::new();
        let mut puliti = 0;
        for (n, testo) in testi(&pacchetto).iter().enumerate() {
            let Some(da) = testo.find(char::is_alphabetic) else {
                continue;
            };
            let a = da + testo[da..].chars().next().unwrap().len_utf8();
            let (specie, formato) = formati[n % formati.len()];
            let voluto = cambia(&pacchetto, n, |para| para.format(da, a, &formato).unwrap());
            match salva(file, &voluto) {
                Ok(Saved::Bytes(nuovo)) => {
                    puliti += 1;
                    assert_eq!(
                        changed(file, &nuovo).into_iter().collect::<Vec<_>>(),
                        ["content.xml"]
                    );
                    if salva(&nuovo, &voluto) != Ok(Saved::Unchanged) {
                        errori.push(format!(
                            "{nome} {n} {specie}: il secondo salvataggio scrive"
                        ));
                    }
                }
                Err(RichError::Rifiuto(Rifiuto::Indice { .. })) => {}
                altro => errori.push(format!("{nome} {n} {specie}: {altro:?}")),
            }
        }
        (puliti, errori)
    });
    let puliti: usize = esiti.iter().map(|(n, _)| n).sum();
    let errori: Vec<_> = esiti.into_iter().flat_map(|(_, e)| e).collect();
    println!("formati salvati: {puliti}");
    assert!(errori.is_empty(), "{puliti} puliti\n{}", errori.join("\n"));
}

/// Modifiche a caso, una sull'altra, sullo stesso pacchetto: ogni salvataggio
/// scrive il testo voluto, non scrive niente, o rifiuta. Mai un panic.
#[test]
fn modifiche_a_caso_una_sull_altra() {
    let giri: usize = std::env::var("ODT_GIRI")
        .ok()
        .and_then(|n| n.parse().ok())
        .unwrap_or(24);
    let conti = in_parallelo(&corpus(), |nome, file| {
        let mut rng = Lcg(nome
            .bytes()
            .fold(7, |n, b| n.wrapping_mul(31) + u64::from(b)));
        let mut file = file.to_vec();
        let mut pacchetto = pacchetto(&file);
        let (mut scritti, mut rifiuti) = (0, 0);
        for giro in 0..giri {
            let quanti = testi(&pacchetto).len();
            let semi: Vec<usize> = (0..12).map(|_| rng.next(1 << 30)).collect();
            let voluto = worker(&pacchetto, |document| {
                paragrafi(document, &mut |i, para| {
                    // Uno o due paragrafi per giro.
                    if i != semi[0] % quanti && i != semi[1] % quanti {
                        return;
                    }
                    let quanto = para.text.chars().count();
                    let punto = |para: &Paragraph, n: usize| {
                        (para.text.char_indices().map(|(at, _)| at))
                            .chain([para.text.len()])
                            .nth(n % (quanto + 1))
                            .unwrap_or(para.text.len())
                    };
                    let (x, y) = (punto(para, semi[2]), punto(para, semi[3]));
                    let (x, y) = (x.min(y), x.max(y));
                    match semi[4] % 5 {
                        0 | 1 => {
                            let nuovo = ["a", " ", "due  spazi ", "tab\te", "<&> è"][semi[5] % 5];
                            let props = para.props_at(x).clone();
                            para.insert_text(x, nuovo, &props).unwrap();
                        }
                        2 => {
                            let fine = y.min(punto(para, para.text[..x].chars().count() + 4));
                            let _ = para.delete(x, fine.max(x));
                        }
                        3 => {
                            let _ = para.format(x, y, &|p| p.italic = Some(true));
                        }
                        _ => {
                            let _ = para.format(x, y, &|p| p.underline = Some(Underline::None));
                        }
                    }
                });
            });
            match salva(&file, &voluto) {
                Ok(Saved::Bytes(nuovo)) => {
                    assert_eq!(
                        testi(&self::pacchetto(&nuovo)),
                        testi(&voluto),
                        "{nome}, giro {giro}"
                    );
                    assert_eq!(
                        salva(&nuovo, &voluto),
                        Ok(Saved::Unchanged),
                        "{nome}, giro {giro}"
                    );
                    (file, pacchetto) = (nuovo, voluto);
                    scritti += 1;
                }
                Ok(Saved::Unchanged) => pacchetto = voluto,
                // Come chi annulla la modifica: il pacchetto resta quello.
                Err(RichError::Rifiuto(rifiuto)) => {
                    println!("{nome}, giro {giro}: {rifiuto:?}");
                    rifiuti += 1;
                }
                Err(altro) => panic!("{nome}, giro {giro}: {altro:?}"),
            }
        }
        (scritti, rifiuti)
    });
    let somma = conti.iter().fold((0, 0), |a, b| (a.0 + b.0, a.1 + b.1));
    println!("scritti {}, rifiutati {}", somma.0, somma.1);
    assert!(somma.0 > somma.1, "{somma:?}");
}

// ── Che cosa si scrive ─────────────────────────────────────────────────────

pub fn contenuto(file: &[u8]) -> String {
    let content = text(file, "content.xml");
    let da = content.find("<office:text>").unwrap() + "<office:text>".len();
    content[da..content.find("</office:text>").unwrap()].to_string()
}

const T1: &str = "<style:style style:name=\"T1\" style:family=\"text\">\
    <style:text-properties fo:font-weight=\"bold\"/></style:style>";

#[test]
fn la_parola_cambia_e_gli_involucri_restano() {
    let file = odt_con(
        T1,
        "<!-- resta --><text:p>Prima</text:p><text:p text:style-name=\"X\">Un \
         <text:span text:style-name=\"T1\">grassetto</text:span> e <text:bookmark \
         text:name=\"qui\"/>basta</text:p>",
    );
    let nuovo = scritto(
        &file,
        &cambia(&pacchetto(&file), 1, |p| {
            sostituisci(p, "grassetto", "neretto");
            sostituisci(p, "basta", "fine ");
        }),
    );
    assert_eq!(
        contenuto(&nuovo),
        "<!-- resta --><text:p>Prima</text:p><text:p text:style-name=\"X\">Un \
         <text:span text:style-name=\"T1\">neretto</text:span> e <text:bookmark \
         text:name=\"qui\"/>fine<text:s/></text:p>"
    );
}

#[test]
fn un_formato_nuovo_è_uno_stile_automatico_in_più() {
    let file = odt("<text:p>uno due tre</text:p><text:p>altro</text:p>");
    let voluto = cambia(&pacchetto(&file), 0, |p| {
        p.format(4, 7, &|c| {
            c.italic = Some(true);
            c.underline = Some(Underline::Single);
            c.highlight = Some(Highlight::Yellow);
            c.vert_align = Some(VertAlign::Superscript);
            c.strike = Some(true);
        })
        .unwrap()
    });
    let nuovo = scritto(&file, &voluto);
    assert_eq!(
        contenuto(&nuovo),
        "<text:p>uno <text:span text:style-name=\"FubT1\">due</text:span> tre</text:p>\
         <text:p>altro</text:p>"
    );
    assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
}

#[test]
fn un_link_si_mette_si_cambia_e_si_toglie() {
    let file = odt(
        "<text:p>un <text:a xlink:type=\"simple\" xlink:href=\"https://a.example/\">link\
         </text:a> qui</text:p>",
    );
    let base = pacchetto(&file);
    for link in [None, Some("https://b.example/".to_string())] {
        let voluto = cambia(&base, 0, |p| {
            p.format(3, 7, &|c| c.link.clone_from(&link)).unwrap()
        });
        let nuovo = scritto(&file, &voluto);
        let testo = contenuto(&nuovo);
        assert!(!testo.contains("a.example"), "{testo}");
        assert_eq!(testo.contains("b.example"), link.is_some(), "{testo}");
        assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    }
}

/// In una scrittura complessa contano anche il suo grassetto e il suo corsivo.
#[test]
fn una_parola_araba_si_salva_o_si_rifiuta() {
    let file = odt("<text:p>سلام عليكم</text:p>");
    let voluto = cambia(&pacchetto(&file), 0, |p| parola(p, "مرحبا"));
    let nuovo = scritto(&file, &voluto);
    assert_eq!(contenuto(&nuovo), "<text:p>مرحبا عليكم</text:p>");
    let grassetto = cambia(&voluto, 0, |p| {
        p.format(0, 10, &|c| {
            c.bold = Some(true);
        })
        .unwrap()
    });
    let ultimo = scritto(&nuovo, &grassetto);
    assert_eq!(salva(&ultimo, &grassetto), Ok(Saved::Unchanged));
    // Soltanto quello delle altre scritture: nel file sono uno solo.
    let solo_latino = cambia(&voluto, 0, |p| {
        p.format(0, 10, &|c| {
            c.bold = Some(true);
            c.bold_cs = Some(false);
        })
        .unwrap()
    });
    assert!(matches!(
        rifiuto(&nuovo, &solo_latino),
        Rifiuto::Rilettura { .. }
    ));
}

#[test]
fn si_scrive_in_un_paragrafo_e_in_una_cella_vuoti() {
    let file = odt(
        "<text:p/><table:table><table:table-column/><table:table-row><table:table-cell>\
         <text:p/></table:table-cell></table:table-row></table:table><text:p>fine</text:p>",
    );
    let voluto = worker(&pacchetto(&file), |d| {
        paragrafi(d, &mut |i, p| {
            if i < 2 {
                parola(p, ["sopra", "dentro"][i]);
            }
        })
    });
    let nuovo = contenuto(&scritto(&file, &voluto));
    assert!(nuovo.starts_with("<text:p>sopra</text:p>"), "{nuovo}");
    assert!(nuovo.contains("<table:table-cell><text:p>dentro</text:p>"));
}

#[test]
fn due_paragrafi_uguali_e_se_ne_cambia_uno() {
    let file = odt("<text:p text:style-name=\"A\">uguale</text:p>\
         <text:p text:style-name=\"B\">uguale</text:p>");
    let voluto = cambia(&pacchetto(&file), 1, |p| parola(p, "diverso"));
    assert_eq!(
        contenuto(&scritto(&file, &voluto)),
        "<text:p text:style-name=\"A\">uguale</text:p>\
         <text:p text:style-name=\"B\">diverso</text:p>"
    );
}

// ── Gli oggetti che il pacchetto non mostra ────────────────────────────────

const NASCOSTO: &str = "<text:p>prima parte del testo <text:toc-mark text:string-value=\"v\" \
    text:outline-level=\"1\"/>seconda parte del testo</text:p><text:p>dopo</text:p>";

#[test]
fn un_oggetto_nascosto_resta_al_suo_posto() {
    let file = odt(NASCOSTO);
    let voluto = cambia(&pacchetto(&file), 0, |p| {
        sostituisci(p, "prima", "nuova");
        sostituisci(p, "seconda parte del testo", "seconda parte del libro");
    });
    assert!(contenuto(&scritto(&file, &voluto)).starts_with(
        "<text:p>nuova parte del testo <text:toc-mark text:string-value=\"v\" \
         text:outline-level=\"1\"/>seconda parte del libro</text:p>"
    ));
}

/// Il salto pagina che LibreOffice ha calcolato resta dove si sa, e se ne va
/// dove il testo attorno è un altro: lo rifà chi apre il file.
#[test]
fn un_salto_pagina_calcolato_non_ferma_chi_scrive() {
    let file = odt("<text:p>prima parte <text:soft-page-break/>seconda parte</text:p>");
    let base = pacchetto(&file);
    let vicino = cambia(&base, 0, |p| sostituisci(p, "prima", "nuova"));
    assert_eq!(
        contenuto(&scritto(&file, &vicino)),
        "<text:p>nuova parte <text:soft-page-break/>seconda parte</text:p>"
    );
    let sopra = cambia(&base, 0, |p| {
        sostituisci(p, "parte seconda", "parte nuova seconda")
    });
    assert_eq!(
        contenuto(&scritto(&file, &sopra)),
        "<text:p>prima parte nuova seconda parte</text:p>"
    );
}

#[test]
fn cambiare_il_testo_attorno_a_un_oggetto_nascosto_è_un_rifiuto() {
    let file = odt(NASCOSTO);
    let nascosto = Rifiuto::Nascosto {
        docx: vec![0],
        specie: AtomKind::Marker,
    };
    let base = pacchetto(&file);
    for (vecchio, nuovo) in [
        ("testo seconda", "testo  seconda"),
        ("testo seconda", "testo nuovo seconda"),
        ("testo seconda", "libro terza"),
        ("prima parte del testo seconda parte del testo", ""),
    ] {
        let voluto = cambia(&base, 0, |p| sostituisci(p, vecchio, nuovo));
        assert_eq!(rifiuto(&file, &voluto), nascosto, "{vecchio}");
    }
}

// ── I rifiuti ──────────────────────────────────────────────────────────────

const TRE: &str = "<text:p>uno</text:p><text:p>due</text:p><text:p>tre</text:p>";

#[test]
fn i_paragrafi_si_aggiungono_tolgono_fondono_e_spostano() {
    let file = odt(TRE);
    let base = pacchetto(&file);
    let nuovo = |t: &str| para_block(Paragraph::with_text(t, CharProps::default()));
    type Mossa<'a> = (Box<dyn Fn(&mut Document) + 'a>, &'a [&'a str]);
    let mosse: Vec<Mossa> = vec![
        (
            Box::new(|d| d.body.insert(1, nuovo("x"))),
            &["uno", "x", "due", "tre"],
        ),
        (Box::new(|d| drop(d.body.remove(0))), &["due", "tre"]),
        (Box::new(|d| d.body.swap(0, 2)), &["tre", "due", "uno"]),
        (
            Box::new(|d| {
                d.body.remove(0);
                d.body.push(nuovo("x"));
            }),
            &["due", "tre", "x"],
        ),
        (
            Box::new(|d| {
                d.body.remove(1);
                d.body[0] = nuovo("unodue");
            }),
            &["unodue", "tre"],
        ),
    ];
    for (mossa, attesi) in mosse {
        let voluto = worker(&base, |d| mossa(d));
        let nuovo = scritto(&file, &voluto);
        let atteso: String = (attesi.iter())
            .map(|testo| format!("<text:p>{testo}</text:p>"))
            .collect();
        assert_eq!(contenuto(&nuovo), atteso);
        assert_eq!(salva(&nuovo, &voluto), Ok(Saved::Unchanged));
    }
}

#[test]
fn ciò_che_non_è_testo_né_carattere_è_un_rifiuto() {
    let file = odt(TRE);
    let base = pacchetto(&file);
    let qui = || vec![1];
    let casi: Vec<(Rifiuto, Edit)> = vec![
        (
            Rifiuto::Paragrafo { docx: qui() },
            Box::new(|p| p.props.keep_next = Some(true)),
        ),
        (
            Rifiuto::Formato { docx: qui() },
            Box::new(|p| p.format(0, 3, &|c| c.spacing = Some(3.0)).unwrap()),
        ),
        (
            Rifiuto::Formato { docx: qui() },
            Box::new(|p| {
                p.format(0, 3, &|c| c.underline = Some(Underline::Double))
                    .unwrap()
            }),
        ),
        (
            Rifiuto::Oggetto { docx: qui() },
            Box::new(|p| {
                for (at, oggetto) in [
                    wordcraft_doc::InlineObject::BookmarkStart { name: "x".into() },
                    wordcraft_doc::InlineObject::BookmarkEnd { name: "x".into() },
                ]
                .into_iter()
                .enumerate()
                {
                    p.insert_object(at * OBJ.len_utf8(), oggetto, &CharProps::default())
                        .unwrap();
                }
            }),
        ),
    ];
    for (atteso, edit) in casi {
        assert_eq!(rifiuto(&file, &cambia(&base, 1, edit)), atteso);
    }
}

/// Un formato su una nota o su un campo il codec non lo scrive: anche dentro
/// una selezione più larga è un rifiuto, non un formato perso.
#[test]
fn il_formato_di_un_oggetto_che_si_vede_è_un_rifiuto() {
    let file = odt("<text:p>pagina <text:page-number>1</text:page-number>, di molte</text:p>");
    let voluto = cambia(&pacchetto(&file), 0, |p| {
        let fine = p.text.len();
        p.format(0, fine, &|c| c.italic = Some(true)).unwrap();
    });
    assert_eq!(rifiuto(&file, &voluto), Rifiuto::Formato { docx: vec![0] });
}

#[test]
fn un_carattere_che_l_odt_non_può_avere_è_un_rifiuto() {
    let file = odt(TRE);
    let voluto = cambia(&pacchetto(&file), 1, |p| {
        p.insert_text(1, "\u{c}", &CharProps::default()).unwrap();
    });
    assert_eq!(
        rifiuto(&file, &voluto),
        Rifiuto::Carattere { docx: vec![1] }
    );
}

#[test]
fn un_oggetto_mostrato_non_si_cancella() {
    let file = odt("<text:p>qui <text:bookmark text:name=\"a\"/>c'è</text:p>");
    let voluto = cambia(&pacchetto(&file), 0, |p| {
        let fine = p.text.len();
        p.delete(0, fine).unwrap();
        p.objects.clear();
        p.text.clear();
        p.runs.clear();
        p.insert_text(0, "qui c'è", &CharProps::default()).unwrap();
    });
    assert_eq!(rifiuto(&file, &voluto), Rifiuto::Oggetto { docx: vec![0] });
}

#[test]
fn una_tabella_non_cambia_forma() {
    let file = odt(
        "<table:table><table:table-column/><table:table-row><table:table-cell><text:p>a</text:p>\
         </table:table-cell></table:table-row></table:table><text:p>fine</text:p>",
    );
    let voluto = worker(&pacchetto(&file), |d| {
        let Block::Table(table) = Arc::make_mut(&mut d.body[0]) else {
            panic!("la tabella");
        };
        let riga = table.rows[0].clone();
        table.rows.push(riga);
    });
    assert_eq!(rifiuto(&file, &voluto), Rifiuto::Tabella { docx: vec![0] });
}

#[test]
fn ciò_che_sta_fuori_dal_corpo_è_un_rifiuto() {
    let file = odt(TRE);
    let base = pacchetto(&file);
    let pagina = worker(&base, |d| d.last_section.page_w += 72.0);
    assert_eq!(rifiuto(&file, &pagina), Rifiuto::FuoriDalCorpo);
    // Anche insieme a una modifica che da sola si salverebbe.
    let insieme = cambia(&pagina, 0, |p| parola(p, "nuova"));
    assert_eq!(rifiuto(&file, &insieme), Rifiuto::FuoriDalCorpo);
}

#[test]
fn un_file_firmato_resta_com_è() {
    let file = odt(TRE);
    let voluto = cambia(&pacchetto(&file), 0, |p| parola(p, "nuova"));
    let mut zip = zip::ZipWriter::new_append(Cursor::new(file)).unwrap();
    zip.start_file(
        "META-INF/documentsignatures.xml",
        zip::write::SimpleFileOptions::default(),
    )
    .unwrap();
    let firmato = zip.finish().unwrap().into_inner();
    assert_eq!(rifiuto(&firmato, &voluto), Rifiuto::Firmato);
    assert_eq!(prova(&firmato), Ok(Err(Rifiuto::Firmato)));
}

#[test]
fn un_file_senza_corrispondenza_dice_perché() {
    let file = odt(
        "<text:tracked-changes><text:changed-region text:id=\"c\"><text:insertion>\
         <office:change-info><dc:creator>x</dc:creator><dc:date>2026-01-01T00:00:00</dc:date>\
         </office:change-info></text:insertion></text:changed-region></text:tracked-changes>\
         <text:p><text:change-start text:change-id=\"c\"/>uno<text:change-end \
         text:change-id=\"c\"/></text:p>",
    );
    let atteso = Rifiuto::Corrispondenza {
        motivo: Motivo::Codec {
            perche: ReadOnly::Revisions,
        },
    };
    assert_eq!(rifiuto(&file, &pacchetto(&file)), atteso);
}

#[test]
fn un_pacchetto_che_non_si_legge_non_è_una_modifica() {
    assert!(matches!(
        salva(&odt(TRE), b"non sono un docx"),
        Err(RichError::Malformed(_))
    ));
}

/// Il costo su un documento di circa 300 pagine (3000 paragrafi di 60
/// parole, una tabella ogni 50). Si lancia a mano, in release:
/// `cargo test --release -p fub-format-rich --test tutti -- --ignored costo`.
#[test]
#[ignore = "misura dei tempi"]
fn costo_su_trecento_pagine() {
    use std::time::Instant;
    let mut corpo = String::new();
    for n in 0..2500 {
        let parole: String = (0..60)
            .map(|k| format!("parola{} ", (n * 7 + k) % 97))
            .collect();
        corpo.push_str(&format!(
            "<text:p>{n} {parole}<text:span text:style-name=\"T1\">in grassetto</text:span></text:p>"
        ));
        if n % 50 == 0 {
            corpo.push_str(
                "<table:table><table:table-column/><table:table-row><table:table-cell>\
                 <text:p>cella</text:p></table:table-cell></table:table-row></table:table>",
            );
        }
    }
    let file = odt_con(T1, &corpo);
    let tempo = |nome: &str, da: Instant| println!("{nome}: {} ms", da.elapsed().as_millis());
    let da = Instant::now();
    let pacchetto = pacchetto(&file);
    tempo("apertura di oggi", da);
    let da = Instant::now();
    prova(&file).unwrap().unwrap();
    tempo("prova coi numeri", da);
    let da = Instant::now();
    prova(&file).unwrap().unwrap();
    tempo("prova ricordata", da);
    let da = Instant::now();
    assert_eq!(salva(&file, &pacchetto), Ok(Saved::Unchanged));
    tempo("salvare senza modifiche", da);
    let voluto = cambia(&pacchetto, 1200, |p| parola(p, "nuova"));
    let da = Instant::now();
    scritto(&file, &voluto);
    tempo("salvare una parola", da);
}
