//! La copia di una forma del formato: una freccia, un connettore, un
//! poligono, una stella o un tratto della penna che un comando duplica; e la
//! copia di un testo.
//!
//! Il motore ne tiene i punti, e l'oggetto nuovo, scritto dai soli punti,
//! sarebbe un tracciato qualunque: niente `fub:shape`, niente campioni della
//! penna. La copia dice invece le stesse cose dell'originale: gli attributi
//! del suo elemento, un id nuovo e la `transform` del posto nuovo.
//!
//! - **Una copia è uguale all'originale**, mossa da una matrice: punti e
//!   aspetto tornano con quelli che il motore ha dato alla copia. Se il
//!   comando cambia altro, l'oggetto si scrive come ogni altro nuovo.
//! - **I capi di un connettore seguono la copia**, con le regole del client
//!   (`connector-copies.ts`): `fub:from` e `fub:to` nominano la copia
//!   dell'oggetto a cui è agganciato, se è copiato nello stesso comando, e se
//!   no si tolgono. Così anche `fub:along` e `fub:inside` di un'etichetta, che
//!   da sola resta un testo com'è. Un valore fuori dalla grammatica non cambia.
//! - **Un rettangolo, un cerchio o un'ellisse restano tali**, con le misure
//!   del posto nuovo; girati, con quelle dell'originale e la `transform`.
//!   Così anche col tratto stirato (`differenza_tratto.rs`); inclinati
//!   diventano un tracciato. Succede solo se i loro attributi dicono tutto
//!   l'aspetto, con l'opacità e il tratteggio: con un altro costrutto la
//!   copia va con la sua ricetta, e con qualcosa che il motore non tiene è
//!   com'è scritto
//!   l'originale (`differenza_com_e_scritta.rs`), come quella di ogni oggetto.
//! - **Un testo si copia com'è scritto**, coi suoi pezzi in grassetto e il suo
//!   titolo, se il comando lo ha solo spostato.

use super::com_era::{DaCuiNasce, Letto};
use super::*;
use crate::espansa::{Pezzo, Riscritti};
use crate::forma_letta::Misure;
use crate::ricetta::Costrutto;
use vectorcraft_doc::{ForeignAttribute, LiveShape};

/// Gli attributi dell'originale che una copia non porta: chi scrive l'oggetto
/// nuovo li mette da sé.
pub(super) const DELL_ORIGINALE: [&str; 5] =
    ["id", "transform", "display", "fub:locked", "fub:guide"];

pub(super) const CAPI: [&str; 4] = ["fub:from", "fub:to", "fub:along", "fub:inside"];

/// Fra gli attributi di un `<text>` copiato, ciò che ha dentro: non è un
/// attributo, e [`Lavoro::aggancia_le_copie`] ne fa il testo dell'elemento.
pub(super) const DENTRO: &str = "<dentro>";

/// Vero se gli attributi di una forma semplice dicono tutto ciò che `nodo` ha:
/// la forma, i colori, il tratto col suo tratteggio e l'opacità. Un costrutto
/// che non è in elenco, anche uno che ancora non c'è, non si perde in silenzio.
fn la_dicono_gli_attributi(nodo: &Node, misure: &Misure) -> bool {
    // Le forme vive intere: gli angoli rotondi sono `rx` e `ry`, uno spicchio
    // o angoli diversi fra loro non hanno un attributo.
    let angoli = match &nodo.kind {
        NodeKind::Path { live, .. } => match live.as_deref() {
            Some(LiveShape::Rectangle { radii, kinds, .. }) => {
                matches!(misure, Misure::Rettangolo(_))
                    && radii.iter().all(|r| vicini(*r, radii[0]))
                    && kinds.iter().all(|k| *k == Default::default())
            }
            _ => false,
        },
        _ => false,
    };
    costrutti_non_detti(nodo).into_iter().all(|c| match c {
        Costrutto::Tracciato
        | Costrutto::FormaSemplice
        | Costrutto::Opacita
        // Dati, non aspetto: la copia in un gruppo non li porta, come sempre.
        | Costrutto::AttributiSvg => true,
        Costrutto::FormaViva => angoli,
        _ => false,
    })
}

/// Vero se l'elemento `i` o uno attorno passa a un testo ciò che non è pittura
/// ([`crate::mappa::Pittura::cambia_i_testi`]). La radice vale per tutti.
pub(super) fn passa_il_carattere(mappa: &Mappa, i: usize) -> bool {
    let mut sopra = mappa.risali(i);
    sopra.any(|e| e.tag != "svg" && e.pittura.cambia_i_testi())
}

/// Un oggetto nuovo copiato da un altro.
pub(super) struct Copiato {
    pub nodo: NodeId,
    /// L'id nel file dell'oggetto di cui è la copia.
    pub originale: String,
    /// Il posto del suo `add` fra quelli del gesto.
    pub posto: Option<usize>,
    /// Il suo id, se sta in un corpo espanso: di un altro lo dice
    /// [`Lavoro::ids`].
    pub id: Option<String>,
}

/// Le copie di ogni oggetto del file, nell'ordine in cui si scrivono.
type PerId<'a> = HashMap<&'a str, Vec<&'a str>>;

/// Un corpo espanso che si scrive quando ogni copia ha il suo id: dentro ci
/// sono capi di connettori.
pub(super) struct Rimandato<'a> {
    pub posto: usize,
    pub nodo: &'a Node,
    pub genitore: Option<NodeId>,
    pub spazio: tratto::Spazio,
    pub id: String,
    pub pezzi: Riscritti,
}

impl Lavoro<'_> {
    /// L'elemento di Fub di cui `nodo`, nuovo, è una copia: il motore gli
    /// lascia il nome, che è l'id del file.
    pub(super) fn originale(&self, nodo: &Node) -> Option<&Elemento> {
        let mappa = &self.copia.mappa;
        mappa.elemento(mappa.dell_id(self.nome_di_prima(nodo)?)?)
    }

    /// La copia di un testo che lo scrittore degli strumenti non sa ridire:
    /// lui scrive un testo nuovo, dritto, con un carattere e un colore soli.
    /// Più pezzi diversi, una rotazione, un contorno o un segno del carattere
    /// sparirebbero dalla copia senza dirlo: il gesto si rifiuta. Ciò che lo
    /// scrittore non dice e la ricetta sì (una fusione, una maschera) va con
    /// lei; l'opacità è un attributo.
    pub(super) fn copia_di_un_testo_ricco(&self, nodo: &Node, locale: Affine) -> bool {
        let NodeKind::Text(t) = &nodo.kind else {
            return false;
        };
        if self.da_cui_nasce(nodo).is_none() {
            return false;
        }
        let Some(primo) = t.runs.first() else {
            return false;
        };
        let s = &primo.style;
        let [a, b, c, d, _, _] = (locale * t.xf).as_coeffs();
        let storto = 1e-6 * a.abs().max(d.abs());
        let dritto = a > 0.0 && b.abs() <= storto && c.abs() <= storto && (a - d).abs() <= storto;
        !dritto
            || t.runs.iter().any(|r| r.style != *s || r.inline.is_some())
            || !matches!(s.fill, Paint::Solid { .. })
            || !matches!(s.stroke, Paint::None)
            || s.baseline_shift != 0.0
            || s.rotation != 0.0
            || s.h_scale != 100.0
            || s.v_scale != 100.0
            || s.underline
            || s.strikethrough
            || s.all_caps
            || s.small_caps.is_some()
            || s.position != Default::default()
            || !t.ruby.is_empty()
            || ricetta::costrutti(nodo)
                .into_iter()
                .any(|c| c != Costrutto::Opacita && c.esito() > Esito::Corpo)
    }

    /// Il nome di `nodo`, se è un id del file. Alla copia di un livello il
    /// motore aggiunge « copy».
    pub(super) fn nome_di_prima<'n>(&self, nodo: &'n Node) -> Option<&'n str> {
        let nome = nodo.name.as_deref()?;
        [Some(nome), nome.strip_suffix(" copy")]
            .into_iter()
            .flatten()
            .find(|nome| self.copia.mappa.dell_id(nome).is_some())
    }

    /// L'oggetto di cui `nodo`, nuovo, è una copia, se il comando l'ha
    /// lasciato dov'era e com'era: un pezzo di un oggetto diviso ha lo stesso
    /// nome e non è una copia.
    fn copiato(&self, nodo: &Node, dopo: &Document) -> Option<(&Elemento, &Node)> {
        let e = self.originale(nodo)?;
        let prima = self.copia.documento.node(e.nodo?)?;
        let resta = dopo.node(prima.id)?;
        (resta.id != nodo.id && resta == prima).then_some((e, prima))
    }

    /// I titoli di `nodo` come figli di un `elem`: i suoi, o quelli
    /// dell'oggetto di cui è una copia.
    pub(super) fn titoli_del_nuovo(&self, nodo: &Node, dopo: &Document) -> Vec<Value> {
        if let Some(letto) = self.da_cui_nasce(nodo).and_then(|d| d.letto) {
            return riscrittura_intera::in_elem(&letto.titoli);
        }
        self.elemento(nodo.id)
            .or_else(|| self.copiato(nodo, dopo).map(|(e, _)| e))
            .map(|e| self.titoli_dell_elemento(e))
            .or_else(|| {
                let titoli = self
                    .copia
                    .mappa
                    .titoli_dell_estraneo(nodo.name.as_deref()?)?;
                Some(riscrittura_intera::in_elem(titoli))
            })
            .unwrap_or_default()
    }

    /// I pezzi di `nodo`, copia di un oggetto, per il corpo espanso: i titoli
    /// dell'originale, e id nuovi. Con `nominati` ogni pezzo riceve il suo
    /// qui, ed entra fra le `copie`: un connettore copiato lo può nominare.
    pub(super) fn copia_dentro(
        &mut self,
        nodo: &Node,
        dopo: &Document,
        nominati: bool,
        copie: &mut Vec<Copiato>,
    ) -> Result<Riscritti, Rifiuto> {
        let Some((_, prima)) = self.copiato(nodo, dopo) else {
            return Ok(Riscritti::new());
        };
        let (mut di_prima, mut nuovi) = (vec![prima.id], vec![nodo.id]);
        crate::pezzi::numera(prima, &mut di_prima);
        crate::pezzi::numera(nodo, &mut nuovi);
        if di_prima.len() != nuovi.len() {
            return Ok(Riscritti::new());
        }
        let mut pezzi = self.riscritti_dentro(prima);
        let mut fuori = Riscritti::new();
        for (prima, nuovo) in di_prima.iter().zip(nuovi) {
            let Some(mut pezzo) = pezzi.remove(prima) else {
                continue;
            };
            let originale = pezzo.id.take().filter(|_| nominati && nuovo != nodo.id);
            if let Some(originale) = originale {
                let id = self.id_nuovo(Specie::Oggetto)?;
                pezzo.id = Some(id.clone());
                copie.push(Copiato {
                    nodo: nuovo,
                    originale,
                    posto: None,
                    id: Some(id),
                });
            }
            if pezzo != Pezzo::default() {
                fuori.insert(nuovo, pezzo);
            }
        }
        Ok(fuori)
    }

    /// Vero se gli `attributi` dell'originale bastano alla copia: non ha una
    /// ricetta, e le risorse che nominano ci sono. Dopo Taglia una sfumatura
    /// che usava solo lui non c'è più.
    fn si_ridice(&self, da: &DaCuiNasce<'_>, attributi: &[(String, String)]) -> bool {
        let mappa = &self.copia.mappa;
        let con_ricetta = match (da.letto, da.elemento.id_del_file()) {
            (Some(letto), Some(_)) => letto.con_ricetta,
            (None, Some(id)) => mappa.ricette.applicata(id),
            (_, None) => return false,
        };
        let mancano = || {
            let valori = attributi.iter().flat_map(|(_, v)| v.split("url(#").skip(1));
            valori
                .filter_map(|v| v.split_once(')'))
                .any(|(id, _)| !mappa.id_preso(id))
        };
        !con_ricetta && (da.letto.is_none() || !mancano())
    }

    /// Il `<path>` di `nodo`, copia di una forma del formato, in un genitore
    /// che ha `locale` come inversa della sua matrice.
    pub(super) fn forma_copiata(
        &self,
        nodo: &Node,
        locale: Affine,
        evenodd_genitore: bool,
    ) -> Option<(String, Map<String, Value>)> {
        let da = self.da_cui_nasce(nodo)?;
        let e = da.elemento;
        if e.scritti.is_empty() || !self.si_ridice(&da, &e.scritti) {
            return None;
        }
        let (m, con_tratti) = copia_mossa(da.prima, nodo)?;
        let nello_spazio = m * e.ctm()?;
        let t = locale * nello_spazio;
        let dal_documento = nello_spazio.inverse();
        if !t.is_finite() || !dal_documento.is_finite() {
            return None;
        }
        let ha = |nome: &str| e.scritti.iter().any(|(n, _)| n == nome);

        // Ciò che l'originale eredita la copia lo scrive: può nascere in un
        // altro genitore. Una sfumatura dell'originale è già nei suoi attributi.
        let mut solo = nodo.clone();
        if let Some(f) = solo.appearance.fill_mut() {
            if ha("fill") && matches!(f.paint, Paint::Gradient(_)) {
                f.paint = Paint::None;
            }
        }
        if let Some(s) = solo.appearance.stroke_mut() {
            if ha("stroke") && matches!(s.paint, Paint::Gradient(_)) {
                s.paint = Paint::None;
            }
        }
        let mut attrs = Map::new();
        scrivi_aspetto(&solo, dal_documento, "path", &self.riferimenti, &mut attrs).ok()?;
        if e.evenodd != evenodd_genitore {
            let regola = if e.evenodd { "evenodd" } else { "nonzero" };
            attrs.insert("fill-rule".into(), json!(regola));
        }
        let spessore = attrs.get("stroke-width").cloned();
        for (nome, valore) in &e.scritti {
            if !DELL_ORIGINALE.contains(&nome.as_str()) {
                attrs.insert(nome.clone(), json!(valore));
            }
        }
        // Uno spessore che non ha seguito la scala è un numero nuovo. Il
        // tratteggio e uno `style` non lo seguono.
        if !con_tratti {
            if ha("style") || ha("stroke-dasharray") {
                return None;
            }
            attrs.insert("stroke-width".into(), spessore?);
        }
        if !vicina_all_identita(t) {
            let g = locale.inverse();
            attrs.insert(
                "transform".into(),
                json!(scrivi_trasformazione(t, g, nodo, 0.01)),
            );
        }
        Some(("path".into(), attrs))
    }

    /// Il `<rect>`, il `<circle>` o l'`<ellipse>` di `nodo`, copia di una
    /// forma semplice, in un genitore che ha `locale` come inversa della sua
    /// matrice. Con `stirata` il suo tratto resta tale solo nello spazio
    /// dell'originale ([`Lavoro::spazio_del_tratto`]).
    pub(super) fn forma_semplice_copiata(
        &self,
        nodo: &Node,
        locale: Affine,
        stirata: bool,
        evenodd_genitore: bool,
    ) -> Option<(String, Map<String, Value>)> {
        let da = self.da_cui_nasce(nodo)?;
        let e = da.elemento;
        let misure = **e.misure.as_ref()?;
        if !self.si_ridice(&da, &[]) {
            return None;
        }
        if !la_dicono_gli_attributi(nodo, &misure) {
            return None;
        }
        let (m, _) = copia_mossa(da.prima, nodo)?;
        let nello_spazio = m * e.ctm()?;
        let t = locale * nello_spazio;
        let [a, b, c, d, dx, dy] = t.as_coeffs();
        // Una scala lungo gli assi, anche a specchio, sta nelle misure.
        let grande = a.abs().max(d.abs());
        // Ma il tratteggio comincia da un punto della forma e va in un verso:
        // ribaltata o capovolta, tiene la `transform` e con lei il suo inizio.
        let ribaltata = (a < 0.0 || d < 0.0) && simile(nello_spazio);
        let tratteggiata = nodo
            .appearance
            .stroke()
            .is_some_and(|s| !s.paint.is_none() && s.dash.is_some());
        let lungo_gli_assi = b.abs().max(c.abs()) <= 1e-9 * grande;
        let dritta = lungo_gli_assi && !(ribaltata && tratteggiata) && !stirata;
        let ((sx, sy, ox, oy), spazio) = if dritta {
            ((a, d, dx, dy), locale)
        } else {
            // Inclinata, o schiacciata mentre gira, è un tracciato. Così il
            // pezzo di un taglio, i cui punti sono quelli dell'originale
            // stirati.
            if !simile(m) || !(lungo_gli_assi || simile(nello_spazio)) {
                return None;
            }
            ((1.0, 1.0, 0.0, 0.0), nello_spazio.inverse())
        };
        if !t.is_finite() || !spazio.is_finite() {
            return None;
        }
        let decimali = decimali_nel(spazio);
        let mut attrs = Map::new();
        let tondo = e.tag == "circle";
        let tag = misure_scalate(&misure, [sx, sy, ox, oy], decimali, tondo, &mut attrs);
        scrivi_aspetto(nodo, spazio, tag, &self.riferimenti, &mut attrs).ok()?;
        if let Some(s) = nodo.appearance.stroke().filter(|s| !s.paint.is_none()) {
            let scala = 1.0 / spazio.determinant().abs().sqrt();
            scrivi_stile_del_tratto(None, Some(s), scala, &mut attrs).ok()?;
        }
        if nodo.opacity < 1.0 {
            let opacita = super::numero(f64::from(nodo.opacity), 3);
            attrs.insert("opacity".into(), json!(opacita));
        }
        if let NodeKind::Path { rule, .. } = &nodo.kind {
            let regola = scrivi_regola(*rule, evenodd_genitore);
            if !regola.is_null() {
                attrs.insert("fill-rule".into(), regola);
            }
        }
        if !dritta {
            let g = locale.inverse();
            attrs.insert(
                "transform".into(),
                json!(scrivi_trasformazione(t, g, nodo, 0.01)),
            );
        }
        Some((tag.into(), attrs))
    }

    /// Il `<text>` di `nodo`, copia di un testo di punto o in area, in un
    /// genitore nuovo o in quello di prima: gli attributi dell'originale e, in
    /// [`DENTRO`], ciò che ha dentro com'è scritto.
    pub(super) fn testo_copiato(
        &self,
        nodo: &Node,
        genitore: Option<NodeId>,
        locale: Affine,
    ) -> Option<(String, Map<String, Value>)> {
        let da = self.da_cui_nasce(nodo)?;
        let e = da.elemento;
        let info = e.testo.as_ref().filter(|i| i.tracciato.is_none())?;
        let dentro = info.dentro.as_ref()?;
        if !self.si_ridice(&da, &info.attributi) {
            return None;
        }
        // Uno spessore che non ha seguito la scala qui non si scrive.
        let (m, true) = copia_mossa(da.prima, nodo)? else {
            return None;
        };
        let nello_spazio = m * e.ctm()?;
        let t = locale * nello_spazio;
        if !t.is_finite() {
            return None;
        }
        // In un altro genitore ciò che il testo eredita può cambiare.
        let mappa = &self.copia.mappa;
        let di_prima = e.genitore.and_then(|g| mappa.elemento(g)?.nodo);
        let genitore = genitore.filter(|g| !mappa.e_radice(*g));
        let mut attrs = Map::new();
        let dove_stava = |letto: &Letto| {
            let suo = letto.genitore.as_deref().and_then(|id| mappa.dell_id(id));
            suo.is_some() && suo == genitore.and_then(|g| mappa.del_nodo(g))
        };
        if di_prima != genitore || da.letto.is_some() {
            let carattere = match da.letto {
                Some(letto) => letto.carattere && !dove_stava(letto),
                None => self.carattere_dentro(di_prima),
            };
            if carattere || self.carattere_dentro(genitore) {
                return None;
            }
            for (i, voce) in crate::mappa::PITTURE.iter().enumerate() {
                let ereditava = match da.letto {
                    Some(letto) => letto.pittura.get(i).and_then(|p| p.as_deref()),
                    None => self.pittura_dentro(di_prima, i),
                };
                if ereditava != self.pittura_dentro(genitore, i) {
                    let valore = ereditava.unwrap_or(voce.predefinito);
                    attrs.insert(voce.nome.into(), json!(valore));
                }
            }
        }
        for (nome, valore) in &info.attributi {
            if !DELL_ORIGINALE.contains(&nome.as_str()) {
                attrs.insert(nome.clone(), json!(valore));
            }
        }
        if !vicina_all_identita(t) {
            let scritta = scrivi_trasformazione(t, locale.inverse(), nodo, 0.01);
            attrs.insert("transform".into(), json!(scritta));
        }
        attrs.insert(DENTRO.into(), json!(dentro));
        Some(("text".into(), attrs))
    }

    /// Vero se il posto `dentro` passa a un testo ciò che non è pittura
    /// ([`crate::mappa::Pittura::cambia_i_testi`]). La radice vale per tutti.
    fn carattere_dentro(&self, dentro: Option<NodeId>) -> bool {
        let mappa = &self.copia.mappa;
        let mut corrente = dentro;
        while let Some(id) = corrente {
            if let Some(i) = mappa.del_nodo(id) {
                return passa_il_carattere(mappa, i);
            }
            corrente = self.gruppi_nuovi.get(&id).copied().flatten();
        }
        false
    }

    fn per_id<'a>(&'a self, copie: &'a [Copiato]) -> PerId<'a> {
        let mut per_id = PerId::new();
        for c in copie {
            if let Some(id) = c.id.as_ref().or_else(|| self.ids.get(&c.nodo)) {
                per_id.entry(&c.originale).or_default().push(id);
            }
        }
        per_id
    }

    /// Rivolge alle copie i capi dei connettori e le etichette copiati, quando
    /// ogni oggetto nuovo ha il suo id: `copie` sono gli oggetti nuovi
    /// nell'ordine in cui si scrivono. La copia numero `k` di un connettore si aggancia alla
    /// copia numero `k` dell'oggetto.
    pub(super) fn aggancia_le_copie(&mut self, copie: &[Copiato]) {
        let mut add = std::mem::take(&mut self.add);
        let per_id = self.per_id(copie);
        for c in copie {
            let Some(attrs) = c
                .posto
                .and_then(|posto| add.get_mut(posto)?.pointer_mut("/elem/attrs"))
                .and_then(Value::as_object_mut)
            else {
                continue;
            };
            let k = self.ids.get(&c.nodo).and_then(|id| numero(&per_id, c, id));
            for capo in CAPI {
                let Some(valore) = attrs.get(capo).and_then(Value::as_str) else {
                    continue;
                };
                match capo_della_copia(&capo[4..], valore, |id| per_id.get(id)?.get(k?).copied()) {
                    Some(nuovo) => attrs.insert(capo.into(), json!(nuovo)),
                    None => attrs.remove(capo),
                };
            }
        }
        for c in &self.coi_capi {
            c.aggancia(&mut add, |nodo, originale, id| {
                let mie = per_id.get(originale)?;
                let k = mie
                    .iter()
                    .position(|x| Some(*x) == self.ids.get(&nodo).map(String::as_str))?;
                per_id.get(id)?.get(k).copied()
            });
        }
        for op in &mut add {
            testo_per_intero(op);
        }
        self.add = add;
    }

    /// `nodo`, copia di un oggetto con la ricetta, coi capi dei connettori
    /// dentro rivolti ai suoi pezzi, o alle altre copie dello stesso gesto.
    pub(super) fn coi_capi_delle_copie(
        &self,
        nodo: &Node,
        pezzi: &Riscritti,
        copie: &[Copiato],
    ) -> Node {
        let per_id = self.per_id(copie);
        let k = copie
            .iter()
            .find(|c| c.nodo == nodo.id)
            .and_then(|c| numero(&per_id, c, self.ids.get(&nodo.id)?));
        let suoi: HashMap<&str, &str> = copie
            .iter()
            .filter(|c| pezzi.contains_key(&c.nodo))
            .filter_map(|c| Some((c.originale.as_str(), c.id.as_deref()?)))
            .collect();
        let mut nuovo = nodo.clone();
        cambia_i_capi(&mut nuovo, &|id| {
            let suo = suoi.get(id).copied();
            suo.or_else(|| per_id.get(id)?.get(k?).copied())
        });
        nuovo
    }
}

/// L'`add` di un `<text>` copiato ([`Lavoro::testo_copiato`]) col suo XML al
/// posto dell'`elem`; ogni altro resta com'è.
fn testo_per_intero(op: &mut Value) {
    let Some(attrs) = op.pointer_mut("/elem/attrs").and_then(Value::as_object_mut) else {
        return;
    };
    let Some(Value::String(dentro)) = attrs.remove(DENTRO) else {
        return;
    };
    let mut raw = String::from("<text");
    for (nome, valore) in attrs.iter() {
        let valore = valore
            .as_str()
            .map_or_else(|| valore.to_string(), str::to_string);
        raw.push_str(&format!(" {nome}=\"{}\"", in_un_attributo(&valore)));
    }
    raw.push_str(&format!(">{dentro}</text>"));
    if let Some(op) = op.as_object_mut() {
        op.remove("elem");
        op.insert("raw".into(), json!(raw));
    }
}

/// `valore` in un attributo: a capo e tabulazioni come riferimenti, che letti
/// tali e quali diventerebbero spazi.
pub(super) fn in_un_attributo(valore: &str) -> String {
    fub_abi::html::escape(valore)
        .replace('\n', "&#10;")
        .replace('\r', "&#13;")
        .replace('\t', "&#9;")
}

/// Scrive in `attrs` le misure di una forma semplice scalata lungo gli assi di
/// `sx` e `sy` e spostata di `ox` e `oy`, e dà il suo tag. Un cerchio, `tondo`,
/// lo resta se i suoi raggi sono uguali.
pub(super) fn misure_scalate(
    misure: &Misure,
    [sx, sy, ox, oy]: [f64; 4],
    decimali: usize,
    tondo: bool,
    attrs: &mut Map<String, Value>,
) -> &'static str {
    let mut scrivi = |nome: &str, v: f64| {
        attrs.insert(nome.into(), json!(super::numero(v, decimali)));
    };
    match *misure {
        Misure::Rettangolo([x, y, w, h, rx, ry]) => {
            let (x0, y0) = (sx * x + ox, sy * y + oy);
            scrivi("x", x0.min(x0 + sx * w));
            scrivi("y", y0.min(y0 + sy * h));
            scrivi("width", sx.abs() * w);
            scrivi("height", sy.abs() * h);
            if rx > 0.0 && ry > 0.0 {
                scrivi("rx", sx.abs() * rx);
                scrivi("ry", sy.abs() * ry);
            }
            "rect"
        }
        Misure::Ellisse([cx, cy, rx, ry]) => {
            scrivi("cx", sx * cx + ox);
            scrivi("cy", sy * cy + oy);
            let (rx, ry) = (sx.abs() * rx, sy.abs() * ry);
            if tondo && vicini(rx, ry) {
                scrivi("r", rx);
                "circle"
            } else {
                scrivi("rx", rx);
                scrivi("ry", ry);
                "ellipse"
            }
        }
    }
}

/// Se `m` gira, specchia, sposta e scala allo stesso modo in ogni direzione.
pub(super) fn simile(m: Affine) -> bool {
    let [a, b, c, d, ..] = m.as_coeffs();
    let (x, y) = (a.hypot(b), c.hypot(d));
    let grande = x.max(y);
    (x - y).abs() <= 1e-6 * grande && (a * c + b * d).abs() <= 1e-6 * grande * grande
}

/// Quale copia dello stesso oggetto è `c`, che ha l'id `id`.
fn numero(per_id: &PerId<'_>, c: &Copiato, id: &str) -> Option<usize> {
    let copie = per_id.get(c.originale.as_str())?;
    copie.iter().position(|x| *x == id)
}

/// Il capo `valore` rivolto alla copia del suo oggetto, che `copia` dà dal suo
/// id; `None` se l'oggetto non è copiato.
pub(super) fn capo_della_copia<'a>(
    nome: &str,
    valore: &str,
    copia: impl Fn(&str) -> Option<&'a str>,
) -> Option<String> {
    let letto = match nome {
        "along" => fub_scene::connectors::read_label_place(valore).map(|l| l.id),
        "inside" => fub_scene::labels::read_inside(valore),
        _ => fub_scene::connectors::read_connector_end(valore).map(|c| c.id),
    };
    match letto {
        Some(letto) => copia(&letto).map(|id| valore.replacen(&letto, id, 1)),
        None => Some(valore.to_string()),
    }
}

/// Se `a` nomina l'oggetto a cui un connettore o un'etichetta si aggancia.
fn e_un_capo(a: &ForeignAttribute) -> bool {
    a.ns == fub_scene::FUB_NS && matches!(a.name.as_str(), "from" | "to" | "along" | "inside")
}

/// Se `n`, o un oggetto dentro, è un connettore o un'etichetta agganciati.
pub(super) fn ha_capi(n: &Node) -> bool {
    let suoi = n.extras().attrs.as_deref();
    suoi.is_some_and(|x| x.foreign.iter().any(e_un_capo))
        || n.children().into_iter().flatten().any(|c| ha_capi(c))
}

fn cambia_i_capi<'a>(n: &mut Node, copia: &dyn Fn(&str) -> Option<&'a str>) {
    if !ha_capi(n) {
        return;
    }
    n.edit_attrs(|x| {
        x.foreign.retain_mut(|a| {
            if !e_un_capo(a) {
                return true;
            }
            let nuovo = capo_della_copia(&a.name, &a.value, copia);
            if let Some(nuovo) = &nuovo {
                a.value = nuovo.clone();
            }
            nuovo.is_some()
        })
    });
    for c in n.children_mut().into_iter().flatten() {
        cambia_i_capi(Arc::make_mut(c), copia);
    }
}

/// La matrice che porta `prima` su `copia`, se `copia` è `prima` mosso e
/// niente altro, e se i tratti hanno seguito la scala.
pub(super) fn copia_mossa(prima: &Node, copia: &Node) -> Option<(Affine, bool)> {
    let m = adatta(prima, copia)
        .filter(|m| m.determinant().abs() > 1e-9)
        .or_else(|| retta_mossa(prima, copia))?;
    [true, false].into_iter().find_map(|tratti| {
        let mut mosso = mosso_da(prima, m, tratti)?;
        if let (Some((a, ra)), Some((b, rb))) =
            (tracciato_composto(&mosso), tracciato_composto(copia))
        {
            // I sottotracciati hanno id loro, che non si scrivono.
            let uguali = ra == rb
                && json_vicini(
                    &serde_json::to_value(&a).ok()?,
                    &serde_json::to_value(&b).ok()?,
                );
            if let (true, Some(di_ora), Some(figli)) =
                (uguali, copia.children(), mosso.children_mut())
            {
                *figli = di_ora.to_vec();
            }
        }
        mosso.id = copia.id;
        mosso.locked = copia.locked;
        mosso.visible = copia.visible;
        mosso.bbox_angle = copia.bbox_angle;
        nodi_vicini(&mosso, copia).then_some((m, tratti))
    })
}
