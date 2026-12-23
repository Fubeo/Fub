//! I numeri degli elenchi, contati sull'OpenDocument con le regole di ODF.
//!
//! È il solo posto del codec che conta le voci di un `.odt`, e non guarda il
//! pacchetto Word né il modello di chi importa: per questo può dire se uno dei
//! due sbaglia. Lo usano la lettura ([`correggi`]), che rimette i numeri dove
//! l'importatore li perde, e il salvataggio, che confronta il file di prima
//! con quello di dopo e dice da dove riparte una voce ([`Conti::ripartenze`]).
//!
//! Le regole: un `text:list` di primo livello è un elenco nuovo, a meno che non
//! continui quello che nomina (`text:continue-list`) o, con lo stesso stile,
//! quello che lo precede (`text:continue-numbering`). Una voce conta con il suo
//! primo paragrafo; `text:start-value` la fa ripartire, al suo livello, e non
//! tocca gli altri. Un livello più dentro ricomincia dopo ogni voce più fuori,
//! e uno più fuori che non ha ancora contato vale il suo primo numero.

use std::collections::{HashMap, HashSet};

use wordcraft_doc::numbering::{template_levels, AbstractNum, Counters, Num};
use wordcraft_doc::section::NumFormat;
use wordcraft_doc::{Block, Document};

use super::xml::{Element, NodeId, Tree};

const LIVELLI: usize = 10;

/// Un livello di uno stile d'elenco, per ciò che serve a contare.
#[derive(Clone, Copy, Debug)]
struct Livello {
    /// Mostra un numero: non è un punto né un numero senza cifre.
    numero: bool,
    inizio: u32,
    /// Quanti livelli mostra, compreso il suo.
    mostrati: usize,
}

/// Gli stili d'elenco del documento, e quello che ogni stile di paragrafo
/// porta con sé.
#[derive(Default)]
struct Stili {
    elenchi: HashMap<String, HashMap<usize, Livello>>,
    paragrafi: HashMap<String, (Option<String>, Option<String>)>,
}

impl Stili {
    fn leggi(content: &Tree, styles: Option<&Tree>) -> Stili {
        let mut out = Stili::default();
        let comuni = styles.and_then(|t| Some((t, t.child(t.root, "office:styles")?)));
        let automatici = content.child(content.root, "office:automatic-styles");
        for (tree, dove) in (comuni.into_iter()).chain(automatici.map(|a| (content, a))) {
            for (id, e) in tree.elements(dove) {
                let Some(nome) = e.attr("style:name") else {
                    continue;
                };
                match e.name.as_str() {
                    "text:list-style" => {
                        let livelli = tree.elements(id).filter_map(|(_, l)| livello(l));
                        out.elenchi.insert(nome.into(), livelli.collect());
                    }
                    "style:style" if e.attr("style:family") == Some("paragraph") => {
                        let di = |k: &str| e.attr(k).map(str::to_string);
                        out.paragrafi.insert(
                            nome.into(),
                            (di("style:list-style-name"), di("style:parent-style-name")),
                        );
                    }
                    _ => {}
                }
            }
        }
        out
    }

    fn del_paragrafo(&self, nome: Option<&str>) -> Option<&str> {
        let mut nome = nome?;
        for _ in 0..32 {
            let (elenco, genitore) = self.paragrafi.get(nome)?;
            if let Some(elenco) = elenco {
                return Some(elenco);
            }
            nome = genitore.as_deref()?;
        }
        None
    }

    fn livello(&self, elenco: Option<&str>, livello: usize) -> Livello {
        (elenco.and_then(|nome| self.elenchi.get(nome)))
            .and_then(|livelli| livelli.get(&livello))
            .copied()
            .unwrap_or(Livello {
                numero: false,
                inizio: 1,
                mostrati: 1,
            })
    }
}

fn livello(e: &Element) -> Option<(usize, Livello)> {
    let intero = |k: &str| e.attr(k).and_then(|v| v.trim().parse::<u32>().ok());
    let n = (intero("text:level")? as usize).checked_sub(1)?;
    Some((
        n,
        Livello {
            numero: e.name == "text:list-level-style-number"
                && e.attr("style:num-format").is_some_and(|f| !f.is_empty()),
            inizio: intero("text:start-value").unwrap_or(1),
            mostrati: intero("text:display-levels").map_or(1, |n| (n as usize).clamp(1, LIVELLI)),
        },
    ))
}

/// Il primo paragrafo di una voce, che ne ha il numero.
#[derive(Clone, Debug)]
pub(crate) struct Voce {
    pub paragrafo: NodeId,
    /// L'elenco: il primo `text:list` di quelli che contano insieme.
    pub elenco: NodeId,
    pub livello: usize,
    /// `text:start-value` della voce.
    pub riparte: Option<u32>,
    /// Il primo numero del suo livello, dallo stile.
    inizio: u32,
    /// I numeri che si vedono, dal livello più esterno; `None` per un punto o
    /// un numero senza cifre.
    pub valori: Option<Vec<u32>>,
}

/// Ciò che si conta in un documento.
#[derive(Default)]
pub(crate) struct Conti {
    pub voci: Vec<Voce>,
    /// Di ogni `text:list` di primo livello, il primo di quelli che contano
    /// insieme.
    pub capo: HashMap<NodeId, NodeId>,
    /// Di ogni `text:list` di primo livello, il nome del suo stile.
    pub stile: HashMap<NodeId, Option<String>>,
    /// I `text:continue-list` verso un `xml:id` che nessun elenco ha.
    pub appesi: Vec<NodeId>,
}

/// Dove una voce deve dire da che numero riparte: `None` toglie ciò che dice.
pub(crate) type Ripartenza = (NodeId, Option<u32>);

#[derive(Clone, Default)]
struct Stato {
    valori: [u32; LIVELLI],
    contati: [bool; LIVELLI],
}

impl Stato {
    /// Conta una voce, e dà i numeri che mostra.
    fn conta(
        &mut self,
        n: usize,
        riparte: Option<u32>,
        inizio: impl Fn(usize) -> Livello,
    ) -> Option<Vec<u32>> {
        for k in 0..n {
            if !self.contati[k] {
                (self.valori[k], self.contati[k]) = (inizio(k).inizio, true);
            }
        }
        let suo = inizio(n);
        self.valori[n] = match (riparte, self.contati[n]) {
            (Some(da), _) => da,
            (None, true) => self.valori[n].saturating_add(1),
            (None, false) => suo.inizio,
        };
        self.contati[n] = true;
        self.contati[n + 1..].fill(false);
        let da = (n + 1).saturating_sub(suo.mostrati);
        suo.numero.then(|| self.valori[da..=n].to_vec())
    }
}

struct Giro<'a> {
    tree: &'a Tree,
    stili: Stili,
    stati: HashMap<NodeId, Stato>,
    /// L'elenco di ogni `xml:id`, e l'ultimo cominciato.
    nomi: HashMap<String, NodeId>,
    ultimo: Option<NodeId>,
    out: Conti,
    /// I numeri voluti, voce per voce, e ciò che serve per averli.
    voluti: Option<&'a [Option<Vec<u32>>]>,
    ripartenze: Vec<Ripartenza>,
    sbagliata: Option<usize>,
}

impl Giro<'_> {
    fn scendi(&mut self, id: NodeId) {
        let tree = self.tree;
        for (figlio, e) in tree.elements(id) {
            match e.name.as_str() {
                "text:list" => self.elenco(figlio, &mut Vec::new()),
                "text:p" | "text:h" | "text:tracked-changes" | "table:covered-table-cell" => {}
                nome if nome.starts_with("draw:") || nome.starts_with("office:") => {}
                _ => self.scendi(figlio),
            }
        }
    }

    /// Gli elenchi aperti sono i loro stili, dal più esterno, col primo
    /// elenco del loro gruppo.
    fn elenco(&mut self, id: NodeId, aperti: &mut Vec<Option<String>>) {
        let tree = self.tree;
        let Some(e) = tree.element(id) else { return };
        let stile = e.attr("text:style-name").map(str::to_string);
        if aperti.is_empty() {
            let nominato = e.attr("text:continue-list").map(|nome| {
                let noto = self.nomi.get(nome).copied();
                if noto.is_none() {
                    self.out.appesi.push(id);
                }
                noto
            });
            let prima = (self.ultimo)
                .filter(|_| e.attr("text:continue-numbering").map(str::trim) == Some("true"))
                .filter(|prima| self.out.stile.get(prima) == Some(&stile));
            let capo = (nominato.flatten().or(prima)).map_or(id, |altro| self.out.capo[&altro]);
            self.out.capo.insert(id, capo);
            self.out.stile.insert(id, stile.clone());
            if let Some(nome) = e.attr("xml:id") {
                self.nomi.entry(nome.to_string()).or_insert(id);
            }
            self.ultimo = Some(id);
        }
        if aperti.len() == LIVELLI {
            return;
        }
        aperti.push(stile);
        for (voce, v) in tree.elements(id) {
            let mut conta = v.name == "text:list-item";
            for (figlio, f) in tree.elements(voce) {
                match f.name.as_str() {
                    "text:p" | "text:h" if std::mem::take(&mut conta) => {
                        self.voce(figlio, voce, aperti)
                    }
                    "text:list" => {
                        self.elenco(figlio, aperti);
                    }
                    "table:table" => {
                        let ultimo = self.ultimo;
                        self.scendi(figlio);
                        self.ultimo = ultimo;
                    }
                    _ => {}
                }
            }
        }
        aperti.pop();
    }

    fn voce(&mut self, paragrafo: NodeId, voce: NodeId, aperti: &[Option<String>]) {
        let tree = self.tree;
        let attr = |id, k: &str| tree.element(id).and_then(|e| e.attr(k));
        // Ogni livello ha lo stile del suo elenco, o di quello che lo contiene.
        let suo = self.stili.del_paragrafo(attr(paragrafo, "text:style-name"));
        let stile = |k: usize| {
            (aperti[..=k.min(aperti.len() - 1)].iter().rev())
                .find_map(|s| s.as_deref())
                .or(suo)
        };
        let riparte = attr(voce, "text:start-value").and_then(|v| v.trim().parse().ok());
        let elenco = self.ultimo.map_or(0, |id| self.out.capo[&id]);
        let n = aperti.len() - 1;
        let di = |k| self.stili.livello(stile(k), k);
        let prima = self.stati.entry(elenco).or_default();
        let mut stato = prima.clone();
        let mut valori = stato.conta(n, riparte, di);
        let quale = self.out.voci.len();
        if let Some(voluti) = self.voluti {
            // Un punto non conta, da qualunque numero riparta.
            let voluto = voluti.get(quale).cloned().flatten();
            if let (Some(suoi), Some(qui)) = (&voluto, &valori) {
                if suoi != qui {
                    let trovata = [None, suoi.last().copied()].into_iter().find_map(|da| {
                        let mut altro = prima.clone();
                        (altro.conta(n, da, di).as_ref() == Some(suoi)).then_some((da, altro))
                    });
                    match trovata {
                        Some((da, altro)) => {
                            self.ripartenze.push((voce, da));
                            stato = altro;
                            valori = voluto;
                        }
                        None => self.sbagliata = self.sbagliata.or(Some(quale)),
                    }
                }
            }
        }
        *prima = stato;
        self.out.voci.push(Voce {
            paragrafo,
            elenco,
            livello: n,
            riparte,
            inizio: di(n).inizio,
            valori,
        });
    }
}

fn giro<'a>(
    content: &'a Tree,
    styles: Option<&Tree>,
    voluti: Option<&'a [Option<Vec<u32>>]>,
) -> Giro<'a> {
    let mut giro = Giro {
        tree: content,
        stili: Stili::leggi(content, styles),
        stati: HashMap::new(),
        nomi: HashMap::new(),
        ultimo: None,
        out: Conti::default(),
        voluti,
        ripartenze: Vec::new(),
        sbagliata: None,
    };
    let testo = (content.child(content.root, "office:body"))
        .and_then(|body| content.child(body, "office:text"));
    if let Some(testo) = testo {
        giro.scendi(testo);
    }
    giro
}

impl Conti {
    /// Conta gli elenchi del corpo di un documento.
    pub fn di(content: &Tree, styles: Option<&Tree>) -> Conti {
        giro(content, styles, None).out
    }

    /// Le ripartenze da cambiare perché ogni voce mostri i numeri voluti,
    /// voce per voce (`None`: un punto); un errore con la prima che non ci
    /// arriva.
    pub fn ripartenze(
        content: &Tree,
        styles: Option<&Tree>,
        voluti: &[Option<Vec<u32>>],
    ) -> Result<Vec<Ripartenza>, usize> {
        let giro = giro(content, styles, Some(voluti));
        match giro.sbagliata {
            Some(quale) => Err(quale),
            None => Ok(giro.ripartenze),
        }
    }
}

/// Una voce d'elenco di un documento Word: il posto del paragrafo e ciò che si
/// vede.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Mostrata {
    pub posto: Vec<usize>,
    /// Quale paragrafo del corpo è, celle comprese.
    pub ordine: usize,
    pub num: u32,
    pub livello: usize,
    pub valori: Option<Vec<u32>>,
}

/// Le voci del corpo di un documento Word che sono in un elenco per conto
/// loro, coi numeri che mostrano. Un titolo numerato dal suo stile conta, ma
/// non è una voce.
pub(crate) fn mostrate(document: &Document) -> Vec<Mostrata> {
    fn dentro(
        document: &Document,
        blocks: &[std::sync::Arc<Block>],
        qui: &mut Vec<usize>,
        (conti, ordine): (&mut Counters, &mut usize),
        out: &mut Vec<Mostrata>,
    ) {
        for (i, block) in blocks.iter().enumerate() {
            qui.push(i);
            match &**block {
                Block::Para(para) => {
                    let diretto = para.props.numbering.is_some();
                    let suo = match para.props.numbering {
                        Some(n) => Some(n),
                        None => document.styles.resolve_para(&para.props).numbering,
                    };
                    if let Some(n) = suo.filter(|n| n.num != 0) {
                        let numbering = &document.numbering;
                        let livello = conti.next_label(numbering, n.num, n.level).map(|l| l.1);
                        let numero = livello
                            .filter(|l| !matches!(l.format, NumFormat::Bullet | NumFormat::None));
                        let valori = (numero.zip(conti.values(numbering, n.num))).map(|(l, v)| {
                            (template_levels(&l.text).into_iter())
                                .filter_map(|k| v.get(k).copied())
                                .collect()
                        });
                        if diretto {
                            out.push(Mostrata {
                                posto: qui.clone(),
                                ordine: *ordine,
                                num: n.num,
                                livello: usize::from(n.level),
                                valori,
                            });
                        }
                    }
                    *ordine += 1;
                }
                Block::Table(table) => {
                    for (r, row) in table.rows.iter().enumerate() {
                        for (c, cell) in row.cells.iter().enumerate() {
                            qui.extend([r, c]);
                            dentro(
                                document,
                                &cell.blocks,
                                qui,
                                (&mut *conti, &mut *ordine),
                                out,
                            );
                            qui.truncate(qui.len() - 2);
                        }
                    }
                }
            }
            qui.pop();
        }
    }
    let mut out = Vec::new();
    dentro(
        document,
        &document.body,
        &mut Vec::new(),
        (&mut Counters::default(), &mut 0),
        &mut out,
    );
    out
}

/// Se le voci dei due lati sono le stesse, una per una, coi loro livelli.
pub(crate) fn stesse(voci: &[Voce], mostrate: &[Mostrata]) -> bool {
    voci.len() == mostrate.len()
        && (voci.iter().zip(mostrate)).all(|(a, b)| a.livello.min(8) == b.livello.min(8))
}

/// Se la voce mostra gli stessi numeri: un punto è uguale a un punto, e a un
/// numero di cui l'altro lato non sa.
pub(crate) fn stessi_numeri(voce: &Voce, mostrata: &Mostrata) -> bool {
    match (&voce.valori, &mostrata.valori) {
        (Some(a), Some(b)) => a == b,
        _ => true,
    }
}

/// Se due documenti Word mostrano gli stessi numeri alle stesse voci.
pub(crate) fn pari(a: &[Mostrata], b: &[Mostrata]) -> bool {
    a.len() == b.len() && (a.iter().zip(b)).all(|(a, b)| a.posto == b.posto && a.valori == b.valori)
}

/// Rimette nel documento importato i numeri che l'OpenDocument dice, dove
/// l'importatore di WordCraft ne mostra altri.
///
/// Per lui ogni `text:start-value` comincia un elenco nuovo: chi continua
/// quell'elenco riparte da uno, e così le voci più esterne dopo una ripartenza
/// in un sottoelenco. Qui le voci che contano insieme tornano in un elenco
/// solo, e ognuna che riparte ha un numero d'elenco suo con quella partenza,
/// come fa Word. Un elenco già giusto resta com'è, e se le voci dei due lati
/// non sono le stesse non si tocca niente.
pub(crate) fn correggi(content: &Tree, styles: Option<&Tree>, document: &mut Document) {
    let conti = Conti::di(content, styles);
    let mostra = mostrate(document);
    if !stesse(&conti.voci, &mostra) {
        return;
    }
    let sbagliati: Vec<NodeId> = {
        let mut visti = HashSet::new();
        (conti.voci.iter().zip(&mostra))
            .filter(|(voce, mostrata)| !stessi_numeri(voce, mostrata))
            .map(|(voce, _)| voce.elenco)
            .filter(|elenco| visti.insert(*elenco))
            .collect()
    };
    if sbagliati.is_empty() {
        return;
    }
    let mut nuovo = document.clone();
    let mut di: HashMap<usize, u32> = HashMap::new();
    let numbering = std::sync::Arc::make_mut(&mut nuovo.numbering);
    let libero = |ids: &mut dyn Iterator<Item = u32>| ids.max().map_or(1, |n| n + 1);
    for elenco in sbagliati {
        let sue: Vec<usize> = (0..mostra.len())
            .filter(|&i| conti.voci[i].elenco == elenco)
            .collect();
        let Some(primo) = numbering.abstract_of(mostra[sue[0]].num).cloned() else {
            return;
        };
        let aid = libero(&mut numbering.abstracts.iter().map(|a| a.id));
        let mut livelli = primo.levels;
        let mut visti = HashSet::new();
        for &i in &sue {
            let (voce, n) = (&conti.voci[i], mostra[i].livello.min(8));
            if visti.insert(n) {
                let suo = numbering.level(mostra[i].num, n as u8).cloned();
                if let (Some(posto), Some(mut suo)) = (livelli.get_mut(n), suo) {
                    suo.start = voce.inizio;
                    *posto = suo;
                }
            }
        }
        numbering.abstracts.push(AbstractNum {
            id: aid,
            levels: livelli,
            ..AbstractNum::default()
        });
        let mut nuovo_num = |da: Option<(u8, u32)>| {
            let id = libero(&mut numbering.nums.iter().map(|n| n.id));
            numbering.nums.push(Num {
                id,
                abstract_id: aid,
                start_overrides: da.into_iter().collect(),
                ..Num::default()
            });
            id
        };
        // Un numero con una partenza sua riparte da lì ogni volta che il suo
        // livello ricomincia: finito quel sottoelenco si torna all'altro.
        let (mut num, mut piano, mut ripartito) = (0, None, None);
        for &i in &sue {
            let voce = &conti.voci[i];
            let n = voce.livello.min(8);
            if let Some(da) = voce.riparte {
                num = nuovo_num(Some((n as u8, da)));
                ripartito = Some(n);
            } else if num == 0 || ripartito.is_some_and(|r| n < r) {
                num = *piano.get_or_insert_with(|| nuovo_num(None));
                ripartito = None;
            }
            di.insert(i, num);
        }
    }
    // Gli elenchi di prima che nessuno usa più se ne vanno.
    let ancora: HashSet<u32> = (0..mostra.len())
        .filter(|i| !di.contains_key(i))
        .map(|i| mostra[i].num)
        .collect();
    let via: HashSet<u32> = (di.keys().map(|i| mostra[*i].num))
        .filter(|num| !ancora.contains(num))
        .filter(|num| {
            (nuovo.styles.styles.iter()).all(|s| s.para.numbering.is_none_or(|suo| suo.num != *num))
        })
        .collect();
    numbering.nums.retain(|n| !via.contains(&n.id));
    let usati: HashSet<u32> = numbering.nums.iter().map(|n| n.abstract_id).collect();
    numbering.abstracts.retain(|a| usati.contains(&a.id));
    for (i, num) in di {
        if let Some(para) = paragrafo_mut(&mut nuovo.body, &mostra[i].posto) {
            if let Some(n) = &mut para.props.numbering {
                n.num = num;
            }
        }
    }
    let torna = mostrate(&nuovo);
    if stesse(&conti.voci, &torna)
        && (conti.voci.iter().zip(&torna)).all(|(voce, m)| stessi_numeri(voce, m))
    {
        *document = nuovo;
    }
}

/// `content.xml` senza `text:continue-numbering="true"` negli elenchi che non
/// continuano niente; `None` se non ce n'è.
pub(crate) fn distinti(content: &Tree) -> Option<Vec<u8>> {
    const CONTINUA: &str = "text:continue-numbering";
    let conti = Conti::di(content, None);
    let primo = conti.capo.keys().min();
    let mut dove: Vec<std::ops::Range<usize>> = (conti.capo.iter())
        .filter(|(elenco, capo)| elenco == capo && Some(*elenco) != primo)
        .filter_map(|(elenco, _)| {
            let e = content.element(*elenco)?;
            if e.attr(CONTINUA)?.trim() != "true" {
                return None;
            }
            let tag = std::str::from_utf8(&content.source[e.open.clone()]).ok()?;
            let nome = tag.find(CONTINUA)?;
            let da = e.open.start + nome + tag[nome..].find("true")?;
            Some(da..da + "true".len())
        })
        .collect();
    if dove.is_empty() {
        return None;
    }
    dove.sort_by_key(|qui| qui.start);
    let mut out = Vec::with_capacity(content.source.len() + dove.len());
    let mut at = 0;
    for qui in dove {
        out.extend_from_slice(&content.source[at..qui.start]);
        out.extend_from_slice(b"false");
        at = qui.end;
    }
    out.extend_from_slice(&content.source[at..]);
    Some(out)
}

fn paragrafo_mut<'a>(
    blocks: &'a mut [std::sync::Arc<Block>],
    posto: &[usize],
) -> Option<&'a mut wordcraft_doc::Paragraph> {
    match (
        posto,
        std::sync::Arc::make_mut(blocks.get_mut(*posto.first()?)?),
    ) {
        ([_], Block::Para(para)) => Some(para),
        ([_, r, c, resto @ ..], Block::Table(table)) => {
            let cella = table.rows.get_mut(*r)?.cells.get_mut(*c)?;
            paragrafo_mut(&mut cella.blocks, resto)
        }
        _ => None,
    }
}

/// Se nei byte c'è qualcosa che l'importatore può contare male.
pub(crate) fn da_correggere(content: &[u8]) -> bool {
    let ha = |cercato: &[u8]| content.windows(cercato.len()).any(|w| w == cercato);
    ha(b"text:continue-") || ha(b"text:start-value")
}

#[cfg(test)]
mod tests {
    use super::*;

    const STILI: &str = "<text:list-style style:name=\"L\"><text:list-level-style-number \
        text:level=\"1\" style:num-format=\"1\"/><text:list-level-style-number text:level=\"2\" \
        style:num-format=\"a\" text:display-levels=\"2\"/></text:list-style>\
        <text:list-style style:name=\"M\"><text:list-level-style-number text:level=\"1\" \
        style:num-format=\"1\" text:start-value=\"5\"/></text:list-style>";

    fn numeri(corpo: &str) -> Vec<String> {
        let xml = format!(
            "<office:document-content><office:automatic-styles>{STILI}</office:automatic-styles>\
             <office:body><office:text>{corpo}</office:text></office:body>\
             </office:document-content>"
        );
        let tree = Tree::parse(xml.into_bytes()).unwrap();
        (Conti::di(&tree, None).voci.iter())
            .map(|voce| {
                let valori = voce.valori.clone().unwrap_or_default();
                let valori: Vec<String> = valori.iter().map(u32::to_string).collect();
                valori.join(".")
            })
            .collect()
    }

    fn voce(attrs: &str, dentro: &str) -> String {
        format!("<text:list-item{attrs}><text:p>x</text:p>{dentro}</text:list-item>")
    }

    fn elenco(attrs: &str, voci: &[String]) -> String {
        format!("<text:list {attrs}>{}</text:list>", voci.concat())
    }

    #[test]
    fn si_conta_come_dice_odf() {
        let v = || voce("", "");
        let l = "text:style-name=\"L\"";
        // Due elenchi vicini sono due, e uno stile può partire da cinque.
        assert_eq!(
            numeri(&(elenco(l, &[v(), v()]) + &elenco(l, &[v()]))),
            ["1", "2", "1"]
        );
        assert_eq!(
            numeri(&elenco("text:style-name=\"M\"", &[v(), v()])),
            ["5", "6"]
        );
        // Continuare per nome, e di fila soltanto con lo stesso stile.
        let a = elenco(
            &format!("xml:id=\"a\" {l}"),
            &[voce(" text:start-value=\"5\"", ""), v()],
        );
        let b = elenco(&format!("text:continue-list=\"a\" {l}"), &[v()]);
        assert_eq!(
            numeri(&format!("{a}{}{b}", elenco(l, &[v()]))),
            ["5", "6", "1", "7"]
        );
        let fila = |s: &str| {
            elenco(
                &format!("text:continue-numbering=\"true\" text:style-name=\"{s}\""),
                &[v()],
            )
        };
        assert_eq!(numeri(&(a.clone() + &fila("L"))), ["5", "6", "7"]);
        assert_eq!(numeri(&(a.clone() + &fila("M"))), ["5", "6", "5"]);
        // Una ripartenza in un sottoelenco non tocca le voci più fuori.
        let sotto = elenco("", &[voce(" text:start-value=\"4\"", ""), v()]);
        assert_eq!(
            numeri(&elenco(
                l,
                &[voce("", &sotto), voce("", &elenco("", &[v()]))]
            )),
            ["1", "1.4", "1.5", "2", "2.1"]
        );
        // Senza una voce più fuori quel livello vale uno, e poi viene il due.
        let nuda = format!("<text:list-item>{}</text:list-item>", elenco("", &[v()]));
        assert_eq!(numeri(&elenco(l, &[nuda, v()])), ["1.1", "2"]);
    }
}
