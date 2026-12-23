//! Documenti `.odt` a caso — elenchi che continuano altri elenchi, sottoelenchi,
//! numeri di partenza, sezioni, stili con attributi che il codec non legge — e
//! gesti a caso. Il file salvato si legge qui con regole proprie, senza il
//! codec: numeri mostrati, testi, sezioni e attributi devono essere quelli
//! voluti. `ODT_CASI=<n>` cambia quanti documenti si provano.

use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::Arc;

use quick_xml::events::{BytesStart, Event};
use wordcraft_doc::numbering::Counters;
use wordcraft_doc::section::NumFormat;
use wordcraft_doc::{Block, Document};

use fub_format_rich::{open_package, Codec, RichError, Saved};

use crate::common::storie::{text, worker};
use crate::salvataggio_odt::{salva, Lcg};
use crate::struttura_odt::{odt_con_tutti, posti, specie, GESTI};

const STILI: &str = "<style:style style:name=\"TK\" style:family=\"paragraph\">\
    <style:text-properties style:text-blinking=\"true\"/></style:style>\
    <style:style style:name=\"TH\" style:family=\"paragraph\"><style:paragraph-properties \
    fo:text-align=\"end\"/><style:text-properties fo:font-weight=\"bold\" \
    fo:hyphenation-remain-char-count=\"4\"/></style:style>\
    <style:style style:name=\"TS\" style:family=\"text\"><style:text-properties \
    fo:font-style=\"italic\" fo:hyphenation-push-char-count=\"3\"/></style:style>\
    <style:style style:name=\"S1\" style:family=\"section\"><style:section-properties>\
    <style:columns fo:column-count=\"1\"/></style:section-properties></style:style>\
    <text:list-style style:name=\"LN\"><text:list-level-style-number text:level=\"1\" \
    style:num-format=\"1\" style:num-suffix=\".\"/><text:list-level-style-number text:level=\"2\" \
    style:num-format=\"a\" style:num-suffix=\")\"/><text:list-level-style-number text:level=\"3\" \
    style:num-format=\"i\" style:num-suffix=\".\"/></text:list-style>\
    <text:list-style style:name=\"LC\"><text:list-level-style-number text:level=\"1\" \
    style:num-format=\"1\" style:num-suffix=\".\" text:start-value=\"5\"/>\
    <text:list-level-style-number text:level=\"2\" style:num-format=\"1\" style:num-prefix=\"(\" \
    style:num-suffix=\")\"/><text:list-level-style-number text:level=\"3\" style:num-format=\"a\" \
    style:num-suffix=\".\"/></text:list-style>\
    <text:list-style style:name=\"LP\"><text:list-level-style-bullet text:level=\"1\" \
    text:bullet-char=\"•\"/><text:list-level-style-bullet text:level=\"2\" \
    text:bullet-char=\"-\"/><text:list-level-style-bullet text:level=\"3\" \
    text:bullet-char=\"•\"/></text:list-style>";

/// Gli attributi di testo che il codec non legge, fra quelli di [`STILI`].
const NON_LETTI: [&str; 3] = [
    "style:text-blinking",
    "fo:hyphenation-remain-char-count",
    "fo:hyphenation-push-char-count",
];

// ── Un documento a caso ────────────────────────────────────────────────────

#[derive(Default)]
struct Autore {
    parole: usize,
    /// Gli elenchi con un nome, e il loro stile.
    nomi: Vec<(String, &'static str)>,
}

impl Autore {
    fn paragrafo(&mut self, r: &mut Lcg) -> String {
        self.parole += 1;
        let n = self.parole;
        let stile = ["", "", "P1", "TK", "TH"][r.next(5)];
        let stile = match stile {
            "" => String::new(),
            nome => format!(" text:style-name=\"{nome}\""),
        };
        match r.next(5) {
            0 => format!(
                "<text:p{stile}>w{n}a <text:span text:style-name=\"TS\">w{n}b</text:span> \
                 w{n}c</text:p>"
            ),
            1 => format!("<text:p{stile}>w{n}a<text:line-break/>w{n}b</text:p>"),
            _ => format!("<text:p{stile}>w{n}a w{n}b</text:p>"),
        }
    }

    fn elenco(&mut self, r: &mut Lcg, livello: usize) -> String {
        let mut attrs = String::new();
        if livello == 0 {
            let mut stile = ["LN", "LN", "LC", "LP"][r.next(4)];
            match r.next(4) {
                0 if !self.nomi.is_empty() => {
                    let (nome, suo) = &self.nomi[r.next(self.nomi.len())];
                    stile = suo;
                    attrs = format!(" text:continue-list=\"{nome}\"");
                }
                1 => attrs = " text:continue-numbering=\"true\"".into(),
                _ => {}
            }
            if r.next(2) == 0 {
                let nome = format!("elenco{}", self.nomi.len());
                attrs += &format!(" xml:id=\"{nome}\"");
                self.nomi.push((nome, stile));
            }
            attrs += &format!(" text:style-name=\"{stile}\"");
        }
        let mut out = format!("<text:list{attrs}>");
        for _ in 0..1 + r.next(4) {
            out += "<text:list-item";
            if r.next(8) == 0 {
                out += &format!(" text:start-value=\"{}\"", 2 + r.next(8));
            }
            out += ">";
            out += &self.paragrafo(r);
            if r.next(6) == 0 {
                out += &self.paragrafo(r);
            }
            if livello < 2 && r.next(3) == 0 {
                out += &self.elenco(r, livello + 1);
            }
            out += "</text:list-item>";
        }
        out + "</text:list>"
    }

    fn documento(&mut self, r: &mut Lcg) -> String {
        let mut out = String::new();
        for k in 0..3 + r.next(5) {
            match r.next(8) {
                0..=2 => out += &self.paragrafo(r),
                3..=6 => out += &self.elenco(r, 0),
                _ => {
                    out += &format!("<text:section text:style-name=\"S1\" text:name=\"S{k}\">");
                    for _ in 0..1 + r.next(3) {
                        out += &match r.next(3) {
                            0 => self.elenco(r, 0),
                            _ => self.paragrafo(r),
                        };
                    }
                    out += "</text:section>";
                }
            }
        }
        out + &self.paragrafo(r)
    }
}

// ── Il file letto con regole proprie ───────────────────────────────────────

/// Un livello d'elenco: il segno che mostra e da dove parte.
#[derive(Clone, Default)]
struct Livello {
    formato: Option<String>,
    prima: String,
    dopo: String,
    parte: u32,
}

/// I numeri di un elenco e di quelli che lo continuano.
#[derive(Clone, Copy, Default)]
struct Conto([Option<u32>; 9]);

#[derive(Debug, PartialEq)]
struct Mostrato {
    testo: String,
    segno: Option<String>,
}

#[derive(Default)]
struct Letto {
    paragrafi: Vec<Mostrato>,
    /// Di ogni paragrafo, le sezioni in cui sta.
    sezioni: Vec<Vec<String>>,
    /// Il tag di ogni sezione, nell'ordine.
    aperte: Vec<String>,
    /// Di ogni parola, il suo paragrafo e gli attributi che il codec non legge.
    parole: BTreeMap<String, (usize, BTreeMap<String, String>)>,
    guasti: Vec<String>,
}

fn attributi(e: &BytesStart) -> HashMap<String, String> {
    (e.attributes().map(Result::unwrap))
        .map(|a| {
            (
                String::from_utf8(a.key.as_ref().to_vec()).unwrap(),
                a.normalized_value(quick_xml::XmlVersion::Implicit1_0)
                    .unwrap()
                    .into_owned(),
            )
        })
        .collect()
}

fn cifre(formato: &str, n: u32) -> String {
    let lettere = |n: u32| {
        let lettera = char::from(b'a' + ((n - 1) % 26) as u8);
        lettera.to_string().repeat(1 + (n as usize - 1) / 26)
    };
    let romano = |mut n: u32| {
        let mut out = String::new();
        for (valore, segno) in [
            (50, "l"),
            (40, "xl"),
            (10, "x"),
            (9, "ix"),
            (5, "v"),
            (4, "iv"),
            (1, "i"),
        ] {
            while n >= valore {
                out += segno;
                n -= valore;
            }
        }
        out
    };
    match formato {
        "a" => lettere(n),
        "i" => romano(n),
        _ => n.to_string(),
    }
}

/// Le parole `w<n><lettera>` di un testo.
fn parole(testo: &str) -> Vec<String> {
    let mut out = Vec::new();
    for (i, _) in testo.match_indices('w') {
        let resto = &testo[i + 1..];
        let numero = resto.len() - resto.trim_start_matches(|c: char| c.is_ascii_digit()).len();
        let fine = resto[numero..].chars().next();
        if numero > 0 && fine.is_some_and(|c| matches!(c, 'a'..='c')) {
            out.push(testo[i..i + 2 + numero].to_string());
        }
    }
    out
}

/// Un elenco aperto: il suo stile, il suo conto, e se la voce ha già il numero.
struct Aperto {
    stile: String,
    conto: usize,
    contata: bool,
    parte: Option<u32>,
}

fn leggi(xml: &str) -> Letto {
    let mut out = Letto::default();
    let mut elenchi: HashMap<String, [Livello; 9]> = HashMap::new();
    let mut opachi: HashMap<String, BTreeMap<String, String>> = HashMap::new();
    let mut stile = String::new();
    let mut nel_corpo = false;
    let mut conti: Vec<Conto> = Vec::new();
    let mut nomi: HashMap<String, usize> = HashMap::new();
    let mut ultimo: Option<(String, usize)> = None;
    let mut aperti: Vec<Aperto> = Vec::new();
    let mut sezioni: Vec<String> = Vec::new();
    let mut vesti: Vec<BTreeMap<String, String>> = Vec::new();
    let mut paragrafo: Option<Mostrato> = None;
    let mut lettore = quick_xml::Reader::from_str(xml);
    lettore.config_mut().expand_empty_elements = true;
    loop {
        match lettore.read_event().unwrap() {
            Event::Eof => break,
            Event::Start(e) => {
                let nome = String::from_utf8(e.name().as_ref().to_vec()).unwrap();
                let a = attributi(&e);
                let di = |k: &str| a.get(k).cloned();
                if let Some(id) = di("xml:id") {
                    if nome != "text:list" && nomi.contains_key(&id) {
                        out.guasti.push(format!("due volte il nome {id}"));
                    }
                }
                match nome.as_str() {
                    "office:body" => nel_corpo = true,
                    "style:style" | "text:list-style" => stile = di("style:name").unwrap(),
                    "style:text-properties" if !nel_corpo => {
                        let suoi = (NON_LETTI.iter())
                            .filter_map(|k| Some((k.to_string(), di(k)?)))
                            .collect();
                        opachi.insert(stile.clone(), suoi);
                    }
                    "text:list-level-style-number" | "text:list-level-style-bullet" => {
                        let n: usize = a["text:level"].parse().unwrap();
                        if n <= 9 {
                            elenchi.entry(stile.clone()).or_default()[n - 1] = Livello {
                                formato: match nome.ends_with("number") {
                                    true => Some(di("style:num-format").unwrap_or_default()),
                                    false => None,
                                },
                                prima: di("style:num-prefix").unwrap_or_default(),
                                dopo: di("style:num-suffix").unwrap_or_default(),
                                parte: di("text:start-value")
                                    .map_or(1, |parte| parte.parse().unwrap()),
                            };
                        }
                    }
                    "text:section" => {
                        out.aperte.push(String::from_utf8(e.to_vec()).unwrap());
                        sezioni.push(di("text:name").unwrap());
                    }
                    "text:list" => {
                        let (stile, conto) = match aperti.last() {
                            Some(fuori) => {
                                let stile = di("text:style-name");
                                (stile.unwrap_or_else(|| fuori.stile.clone()), fuori.conto)
                            }
                            None => {
                                let stile = di("text:style-name").unwrap_or_default();
                                let continua = match di("text:continue-list") {
                                    Some(altro) => {
                                        let suo = nomi.get(&altro).copied();
                                        if suo.is_none() {
                                            out.guasti
                                                .push(format!("continua {altro}, che non c'è"));
                                        }
                                        suo
                                    }
                                    None => (ultimo.as_ref())
                                        .filter(|_| {
                                            di("text:continue-numbering").as_deref() == Some("true")
                                        })
                                        .filter(|(suo, _)| *suo == stile)
                                        .map(|(_, conto)| *conto),
                                };
                                let conto = continua.unwrap_or_else(|| {
                                    conti.push(Conto::default());
                                    conti.len() - 1
                                });
                                ultimo = Some((stile.clone(), conto));
                                (stile, conto)
                            }
                        };
                        if let Some(id) = di("xml:id") {
                            if nomi.insert(id.clone(), conto).is_some() {
                                out.guasti.push(format!("due volte l'elenco {id}"));
                            }
                        }
                        aperti.push(Aperto {
                            stile,
                            conto,
                            contata: true,
                            parte: None,
                        });
                    }
                    "text:list-item" => {
                        let elenco = aperti.last_mut().unwrap();
                        elenco.contata = false;
                        elenco.parte = di("text:start-value").map(|n| n.parse().unwrap());
                    }
                    "text:p" | "text:h" => {
                        let livello = aperti.len().saturating_sub(1);
                        let segno = match aperti.last_mut() {
                            Some(elenco) if !elenco.contata => {
                                elenco.contata = true;
                                let come = (elenchi.get(&elenco.stile))
                                    .map(|livelli| livelli[livello].clone())
                                    .unwrap_or_default();
                                // Una voce più fuori che non c'è conta come la prima.
                                let livelli = elenchi.get(&elenco.stile);
                                let conto = &mut conti[elenco.conto].0;
                                for (k, n) in conto[..livello].iter_mut().enumerate() {
                                    let parte = livelli.map_or(1, |livelli| livelli[k].parte);
                                    n.get_or_insert(parte);
                                }

                                let n = (elenco.parte.take()).unwrap_or_else(|| {
                                    conto[livello].map_or(come.parte, |n| n + 1)
                                });
                                conto[livello] = Some(n);
                                conto[livello + 1..].fill(None);
                                Some(match come.formato.as_deref() {
                                    None => "*".into(),
                                    Some("") => String::new(),
                                    Some(f) => {
                                        format!("{}{}{}", come.prima, cifre(f, n), come.dopo)
                                    }
                                })
                            }
                            _ => None,
                        };
                        paragrafo = Some(Mostrato {
                            testo: String::new(),
                            segno,
                        });
                    }
                    _ => {}
                }
                if let Some(para) = &mut paragrafo {
                    let mut veste = vesti.last().cloned().unwrap_or_default();
                    let suoi = di("text:style-name").and_then(|nome| opachi.get(&nome));
                    veste.extend(
                        suoi.into_iter()
                            .flatten()
                            .map(|(k, v)| (k.clone(), v.clone())),
                    );
                    vesti.push(veste);
                    match nome.as_str() {
                        "text:s" => {
                            let quanti = di("text:c").map_or(1, |n| n.parse().unwrap());
                            para.testo += &" ".repeat(quanti);
                        }
                        "text:tab" => para.testo.push('\t'),
                        "text:line-break" => para.testo.push('\n'),
                        _ => {}
                    }
                }
            }
            Event::Text(t) => {
                if let Some(para) = &mut paragrafo {
                    let testo = t.decode().unwrap();
                    para.testo += &testo;
                    for parola in parole(&testo) {
                        let veste = vesti.last().cloned().unwrap_or_default();
                        out.parole.insert(parola, (out.paragrafi.len(), veste));
                    }
                }
            }
            Event::End(e) => {
                if paragrafo.is_some() {
                    vesti.pop();
                }
                match e.name().as_ref() {
                    b"text:p" | b"text:h" => {
                        out.paragrafi.extend(paragrafo.take());
                        out.sezioni.push(sezioni.clone());
                    }
                    b"text:list" => drop(aperti.pop()),
                    b"text:section" => drop(sezioni.pop()),
                    _ => {}
                }
            }
            _ => {}
        }
    }
    out
}

/// Ciò che il pacchetto mostra, contato dal motore.
fn mostra(d: &Document) -> Vec<Mostrato> {
    let mut conti = Counters::default();
    (d.body.iter())
        .map(|b: &Arc<Block>| {
            let para = b.as_para().expect("un documento di soli paragrafi");
            let numero = para.props.numbering.filter(|n| n.num != 0);
            let segno = numero
                .and_then(|n| conti.next_label(&d.numbering, n.num, n.level))
                .map(|(segno, livello)| match livello.format {
                    NumFormat::Bullet => "*".into(),
                    _ => segno,
                });
            Mostrato {
                testo: para.text.clone(),
                segno,
            }
        })
        .collect()
}

// ── La prova ───────────────────────────────────────────────────────────────

/// Che cosa non torna nel file nuovo.
fn guasti(prima: &str, dopo: &str, voluto: &Document) -> Vec<String> {
    let (prima, dopo) = (leggi(prima), leggi(dopo));
    let mut out = dopo.guasti;
    let voluti = mostra(voluto);
    if voluti.len() != dopo.paragrafi.len() {
        out.push(format!(
            "{} paragrafi, non {}",
            dopo.paragrafi.len(),
            voluti.len()
        ));
    }
    for (i, (scritto, voluto)) in dopo.paragrafi.iter().zip(&voluti).enumerate() {
        if scritto != voluto {
            out.push(format!("paragrafo {i}: {scritto:?}, non {voluto:?}"));
        }
    }
    if prima.aperte != dopo.aperte {
        out.push(format!("sezioni {:?}, non {:?}", dopo.aperte, prima.aperte));
    }
    // Un paragrafo fuso con uno di un'altra sezione sta in una delle due.
    let mut vengono: BTreeMap<usize, BTreeSet<&Vec<String>>> = BTreeMap::new();
    for (parola, (qui, _)) in &dopo.parole {
        if let Some((da, _)) = prima.parole.get(parola) {
            vengono.entry(*qui).or_default().insert(&prima.sezioni[*da]);
        }
    }
    for (qui, da) in vengono {
        if !da.contains(&dopo.sezioni[qui]) {
            out.push(format!(
                "paragrafo {qui} in {:?}, non {da:?}",
                dopo.sezioni[qui]
            ));
        }
    }
    for (parola, (_, veste)) in &dopo.parole {
        if let Some((_, sua)) = prima.parole.get(parola) {
            if sua != veste {
                out.push(format!("{parola}: {veste:?}, non {sua:?}"));
            }
        }
    }
    out
}

/// Un documento del seme dato, e i suoi gesti: come è finita.
fn giro(seme: u64) -> Result<String, String> {
    let mut r = Lcg(seme);
    for _ in 0..5 {
        r.next(3);
    }
    let corpo = Autore::default().documento(&mut r);
    let file = odt_con_tutti(STILI, "", &corpo);
    let Some(base) = open_package(Codec::Odt, &file).unwrap().converted else {
        return Ok("non si modifica".into());
    };
    let mut nomi = Vec::new();
    let voluto = worker(&base, |d| {
        for _ in 0..1 + r.next(3) {
            let dove = posti(d);
            let n = r.next(dove.len());
            let (nome, gesto) = GESTI[r.next(GESTI.len())];
            if gesto(d, &dove[n]).is_some() {
                nomi.push(format!("{nome} {n}"));
            }
        }
    });
    let detto = |che: String| format!("seme {seme}, {nomi:?}: {che}\n{corpo}");
    match salva(&file, &voluto) {
        Ok(Saved::Bytes(nuovo)) => {
            let mut d = Codec::Docx.read(&voluto).unwrap();
            d.normalize_runs();
            let xml = text(&nuovo, "content.xml");
            let guasti = guasti(&text(&file, "content.xml"), &xml, &d);
            if !guasti.is_empty() {
                return Err(detto(format!("{}\n{xml}", guasti.join("\n"))));
            }
            match salva(&nuovo, &voluto) {
                Ok(Saved::Unchanged) => Ok("scritto".into()),
                altro => Err(detto(format!("di nuovo: {:?}", altro.err()))),
            }
        }
        Ok(Saved::Unchanged) => Ok("uguale".into()),
        Err(RichError::Rifiuto(rifiuto)) => {
            if std::env::var("ODT_CASI").is_ok() {
                println!("rifiuto {}", detto(format!("{rifiuto:?}")));
            }
            Ok(format!("rifiuto {}", specie(&rifiuto)))
        }
        Err(altro) => Err(detto(format!("{altro:?}"))),
    }
}

#[test]
fn documenti_e_gesti_a_caso() {
    let quanti: u64 = (std::env::var("ODT_CASI").ok())
        .and_then(|n| n.parse().ok())
        .unwrap_or(240);
    let fili = 8;
    let esiti: Vec<_> = std::thread::scope(|s| {
        let fili: Vec<_> = (0..fili)
            .map(|f| {
                s.spawn(move || {
                    (0..quanti)
                        .filter(|n| n % fili == f)
                        .map(|n| giro(1 + n * 7919))
                        .collect::<Vec<_>>()
                })
            })
            .collect();
        (fili.into_iter().flat_map(|f| f.join().unwrap())).collect()
    });
    let mut conti: BTreeMap<String, usize> = BTreeMap::new();
    let mut errori = Vec::new();
    for esito in esiti {
        match esito {
            Ok(come) => *conti.entry(come).or_default() += 1,
            Err(errore) => errori.push(errore),
        }
    }
    println!("{conti:?}, sbagliati {}", errori.len());
    assert!(
        errori.is_empty(),
        "{}",
        errori[..errori.len().min(20)].join("\n\n")
    );
    // Un documento che il codec apre in sola lettura non è un gesto rifiutato.
    let rifiuti: usize = (conti.iter())
        .filter(|(come, _)| come.starts_with("rifiuto") && !come.ends_with("corrispondenza"))
        .map(|(_, n)| n)
        .sum();
    assert!(conti["scritto"] > rifiuti * 10, "{conti:?}");
}

/// Il lettore di questa prova sbaglia se qualcosa non torna: un numero, un
/// nome che manca, una sezione, un attributo.
#[test]
fn la_prova_vede_ciò_che_non_torna() {
    let corpo = "<text:list xml:id=\"a\" text:style-name=\"LN\"><text:list-item><text:p \
        text:style-name=\"TK\">w1a</text:p></text:list-item></text:list><text:section \
        text:style-name=\"S1\" text:name=\"S\"><text:p>w2a</text:p></text:section><text:list \
        text:continue-list=\"a\" text:style-name=\"LN\"><text:list-item><text:p>w3a</text:p>\
        </text:list-item></text:list>";
    let file = odt_con_tutti(STILI, "", corpo);
    let base = open_package(Codec::Odt, &file).unwrap().converted.unwrap();
    let d = Codec::Docx.read(&base).unwrap();
    let xml = text(&file, "content.xml");
    assert_eq!(guasti(&xml, &xml, &d), Vec::<String>::new());
    for (da, a, quanti) in [
        ("text:continue-list=\"a\" ", "", 1),
        ("continue-list=\"a\"", "continue-list=\"b\"", 2),
        (
            "<text:p>w2a</text:p></text:section>",
            "</text:section><text:p>w2a</text:p>",
            1,
        ),
        ("<text:p text:style-name=\"TK\">w1a", "<text:p>w1a", 1),
        ("<text:p>w3a", "<text:p>w3b", 1),
    ] {
        assert!(xml.contains(da), "{da}");
        let trovati = guasti(&xml, &xml.replacen(da, a, 1), &d);
        assert_eq!(trovati.len(), quanti, "{da}: {trovati:?}");
    }
}
