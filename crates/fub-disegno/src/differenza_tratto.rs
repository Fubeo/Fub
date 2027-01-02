//! Lo spazio in cui si scrive un oggetto col tratto stirato: la copia, e
//! quello che si riscrive intero.
//!
//! Sotto una scala diversa nelle due direzioni, o inclinata, un tratto del
//! file è più largo da una parte che dall'altra. Il motore ne tiene uno solo,
//! la media, e un oggetto scritto dai soli punti la ridirebbe: avrebbe un
//! altro aspetto.
//!
//! - **Si scrive nello spazio del tratto dell'oggetto di prima**, e la
//!   `transform` la porta al posto nuovo: lo spessore e il tratteggio tornano
//!   quelli del file.
//! - **Vale per ciò che nasce da un oggetto del file**, anche per il pezzo di
//!   un taglio, e per chi prende la ricetta (un'opacità nuova): l'oggetto di
//!   prima lo dice il nome, e di ciò che ha dentro il posto, perché non tutto
//!   ha un id.
//! - **Ciò che si incolla nasce dagli appunti**, com'era quando si è copiato
//!   ([`Appunti`]): nel file l'originale può essere cambiato, o non esserci più.
//! - **Un oggetto solo con dentro tratti stirati in modi diversi si rifiuta**:
//!   nel suo corpo lo spazio è uno.
//! - **Si rifiuta anche se Fub non legge l'elemento che stira** (un `<use>`, un
//!   gruppo che la scena non conosce): del tratto si sa solo la media.
//! - Chi non ha un tratto, o ha quello del suo genitore, si scrive come sempre.

use super::com_era::{ComEra, ComErano, DaCuiNasce, Letto};
use super::copie::simile;
use super::*;
use vectorcraft_doc::AppearanceItem;

/// Dove si scrive un oggetto nuovo.
pub(super) struct Spazio {
    /// Porta dal documento del motore allo spazio dell'oggetto.
    pub(super) locale: Affine,
    /// La `transform` che porta da lì al genitore; `None` se è lo stesso.
    pub(super) transform: Option<String>,
}

impl Spazio {
    /// `raw`, scritto in questo spazio, con la sua `transform`. Un corpo
    /// espanso non ne ha una sua.
    pub(super) fn nel_corpo(&self, raw: &mut String) {
        if let (Some(t), Some((fine, _))) = (&self.transform, crate::apertura::attributi(raw, 0)) {
            raw.insert_str(fine, &format!(" transform=\"{t}\""));
        }
    }

    pub(super) fn negli_attributi(&self, attrs: &mut Map<String, Value>) {
        if let Some(t) = &self.transform {
            attrs.insert("transform".into(), json!(t));
        }
    }
}

/// Gli oggetti presi da Copia o Taglia, le matrici che il file dava loro e
/// come vi erano scritti: il motore negli appunti tiene solo i primi.
pub(crate) struct Appunti {
    nodi: Vec<Node>,
    pub(super) com_erano: ComErano,
    /// Ciò che il file diceva di ogni oggetto preso e di quelli che ha dentro.
    letti: HashMap<NodeId, Letto>,
    spazi: HashMap<NodeId, Nello>,
}

/// Lo spazio in cui il file dipinge un oggetto.
#[derive(Clone, Copy)]
enum Nello {
    Spazio(Affine),
    /// Fub non legge il suo elemento, e lì attorno uno che non legge stira.
    Ignoto,
}

impl Nello {
    /// Quello di `nodo`, che di solito è del suo elemento. Chi non ne ha uno
    /// sta nello spazio di chi lo contiene, se niente di non letto lo stira.
    fn del_file(copia: &Copia, nodo: NodeId) -> Option<Nello> {
        let mappa = &copia.mappa;
        let del_nodo = |n: NodeId| mappa.elemento(mappa.del_nodo(n)?);
        if let Some(e) = del_nodo(nodo) {
            return Some(mappa.spazio(e).map_or(Nello::Ignoto, Nello::Spazio));
        }
        let sopra = copia.documento.ancestry(nodo)?;
        let sopra = sopra.iter().rev().find_map(|n| del_nodo(*n))?;
        // Senza un id non si sa quale elemento è: uno qualunque dei non letti
        // in chi lo contiene.
        let percorso = mappa.dall_estraneo(nodo).unwrap_or(&sopra.percorso);
        let non_letti = mappa.non_letti_attorno(percorso);
        if non_letti.iter().any(|m| !m.is_some_and(simile)) {
            return Some(Nello::Ignoto);
        }
        Some(mappa.spazio(sopra).map_or(Nello::Ignoto, Nello::Spazio))
    }
}

impl Appunti {
    /// Gli `nodi` che un comando ha appena copiato da `copia`.
    pub(crate) fn presi(nodi: &[Node], copia: &Copia) -> Appunti {
        fn raccogli(n: &Node, copia: &Copia, spazi: &mut HashMap<NodeId, Nello>) {
            if ha_un_tratto(n) {
                spazi.extend(Nello::del_file(copia, n.id).map(|s| (n.id, s)));
            }
            for c in n.children().into_iter().flatten() {
                raccogli(c, copia, spazi);
            }
        }
        let mut spazi = HashMap::new();
        nodi.iter().for_each(|n| raccogli(n, copia, &mut spazi));
        Appunti {
            nodi: nodi.to_vec(),
            com_erano: ComErano::presi(nodi, copia),
            letti: Letto::presi(nodi, copia),
            spazi,
        }
    }

    /// Vero se negli appunti del motore ci sono ancora questi oggetti, e non
    /// un SVG o un testo arrivato da fuori.
    pub(crate) fn sono_ancora(&self, nodi: &[Node]) -> bool {
        self.nodi == nodi
    }
}

/// L'oggetto da cui ne nasce uno nuovo.
#[derive(Clone, Copy)]
pub(super) struct Origine<'a> {
    nodo: &'a Node,
    /// Gli appunti in cui sta; `None` se sta nella copia.
    appunti: Option<&'a Appunti>,
}

/// Vero se `n` dipinge un tratto suo.
fn ha_un_tratto(n: &Node) -> bool {
    let nei_caratteri = match &n.kind {
        NodeKind::Text(t) => t.runs.iter().any(|r| !r.style.stroke.is_none()),
        _ => false,
    };
    nei_caratteri
        || n.appearance
            .items
            .iter()
            .any(|i| matches!(i, AppearanceItem::Stroke(s) if !s.paint.is_none()))
}

impl<'a> Lavoro<'a> {
    /// Gli appunti da cui nasce `nodo`, nuovo, com'era lì, e com'era scritto
    /// se si copia così.
    #[allow(clippy::type_complexity)]
    pub(super) fn negli_appunti(
        &self,
        nodo: &Node,
    ) -> Option<(&'a Appunti, &'a Node, Option<&'a ComEra<'static>>)> {
        let appunti = self.appunti?;
        nodo.name.as_ref()?;
        let i = appunti.nodi.iter().position(|n| n.name == nodo.name)?;
        let era = appunti.com_erano.oggetti.get(i)?.as_ref();
        Some((appunti, &appunti.nodi[i], era))
    }

    /// Lega `nodo`, nuovo, e ciò che ha dentro agli oggetti di prima da cui
    /// nascono.
    pub(super) fn lega_all_originale(&mut self, nodo: &Node) {
        fn lega<'a>(
            prima: Origine<'a>,
            nuovo: &Node,
            originali: &mut HashMap<NodeId, Origine<'a>>,
        ) {
            originali.insert(nuovo.id, prima);
            if let (Some(a), Some(b)) = (prima.nodo.children(), nuovo.children()) {
                if a.len() == b.len() {
                    for (nodo, b) in a.iter().zip(b) {
                        lega(Origine { nodo, ..prima }, b, originali);
                    }
                }
            }
        }
        if self.originali.contains_key(&nodo.id) {
            return;
        }
        let preso = self.negli_appunti(nodo).map(|(appunti, nodo, _)| Origine {
            nodo,
            appunti: Some(appunti),
        });
        let prima = preso.or_else(|| {
            let id = self.originale(nodo)?.nodo?;
            let copia: &'a Copia = self.copia;
            Some(Origine {
                nodo: copia.documento.node(id)?,
                appunti: None,
            })
        });
        if let Some(prima) = prima {
            lega(prima, nodo, &mut self.originali);
        }
    }

    /// L'oggetto di cui `nodo`, nuovo, è una copia: quello degli appunti
    /// com'era lì, se il comando incolla, o quello del file.
    pub(super) fn da_cui_nasce(&self, nodo: &Node) -> Option<DaCuiNasce<'_>> {
        if let Some(Origine {
            nodo: prima,
            appunti: Some(appunti),
        }) = self.originali.get(&nodo.id).copied()
        {
            let letto = appunti.letti.get(&prima.id)?;
            return Some(DaCuiNasce {
                elemento: &letto.elemento,
                prima,
                letto: Some(letto),
            });
        }
        let elemento = self.originale(nodo)?;
        Some(DaCuiNasce {
            elemento,
            prima: self.copia.documento.node(elemento.nodo?)?,
            letto: None,
        })
    }

    /// Dove si scrive `nodo`, nuovo, in un genitore che ha `locale` come
    /// inversa della sua matrice.
    pub(super) fn spazio_del_tratto(&self, nodo: &Node, locale: Affine) -> Result<Spazio, Rifiuto> {
        let del_genitore = Spazio {
            locale,
            transform: None,
        };
        // Un oggetto che c'era già nasce da sé stesso.
        let se_stesso = || {
            Some(Origine {
                nodo: self.copia.documento.node(nodo.id)?,
                appunti: None,
            })
        };
        let Some(prima) = self.originali.get(&nodo.id).copied().or_else(se_stesso) else {
            return Ok(del_genitore);
        };
        let mut spazi = Vec::new();
        self.spazi_dei_tratti(prima, &mut spazi);
        let spazi = spazi.into_iter().map(|s| match s {
            Nello::Spazio(m) => Ok(m),
            Nello::Ignoto => Err(no("il tratto è stirato da un elemento che Fub non legge")),
        });
        let spazi = spazi.collect::<Result<Vec<Affine>, _>>()?;
        // Un oggetto cambiato, come il pezzo di un taglio, non ha una matrice
        // sola: il suo tratto resta nello spazio di prima.
        let m = movimento(prima.nodo, nodo)
            .filter(|m| simile(*m))
            .unwrap_or(Affine::IDENTITY);
        let Some(stirato) = spazi.iter().find(|s| !simile(locale * m * **s)) else {
            return Ok(del_genitore);
        };
        let dal_documento = stirato.inverse();
        if spazi.iter().any(|s| !simile(dal_documento * *s)) {
            return Err(no(
                "l'oggetto ha dentro tratti stirati in modi diversi, e non si sa scrivere uguale",
            ));
        }
        let nello_spazio = m * *stirato;
        let (t, dentro) = (locale * nello_spazio, nello_spazio.inverse());
        if !t.is_finite() || !dentro.is_finite() {
            return Err(no("un oggetto schiacciato su una linea o fuori misura"));
        }
        Ok(Spazio {
            locale: dentro,
            transform: Some(scrivi_trasformazione(t, locale.inverse(), nodo, 0.01)),
        })
    }

    /// Vero se `a` è `b` stirato di più da una parte, o inclinato, e il suo
    /// tratto non segue (Scala senza «Scala tratti ed effetti»). Con la
    /// `transform` nuova il contorno si stirerebbe anche lui, e uno
    /// `stroke-width` solo dà la media: si scrive la geometria, e il tratto
    /// resta nel suo spazio.
    ///
    /// Tiene la `transform`, con la media, chi senza di lei cambierebbe in
    /// altro: una freccia o una stella (la loro forma è nei parametri), un
    /// tratto della penna, chi ha un motivo, un ritaglio, una maschera o un
    /// filtro nel suo spazio ([`crate::resto::DelFile::con_la_transform`]).
    pub(super) fn tratto_che_non_segue(&self, e: &Elemento, b: &Node, a: &Node) -> bool {
        let Some(s) = (a.appearance.stroke()).filter(|s| !s.paint.is_none()) else {
            return false;
        };
        let forma_sua = match e.tag {
            "path" => e.ruolo == fub_scene::Role::Path,
            _ => geometria_della_forma(e).is_some(),
        };
        let motivo = |p: &Paint| matches!(p, Paint::Pattern { .. });
        if !forma_sua
            || self.copia.mappa.solo_con_la_transform(e)
            || motivo(&s.paint)
            || a.appearance.fill().is_some_and(|f| motivo(&f.paint))
        {
            return false;
        }
        let m = self.adatta(b, a).filter(|m| !simile(*m));
        let mosso = m.and_then(|m| mosso_da(b, m, true));
        let spessore = mosso.and_then(|n| Some(n.appearance.stroke()?.width));
        spessore.is_some_and(|w| !vicini(w, s.width))
    }

    /// Dove si dipingono i tratti di `prima` e di ciò che ha dentro.
    fn spazi_dei_tratti(&self, prima: Origine<'_>, spazi: &mut Vec<Nello>) {
        let n = prima.nodo;
        if ha_un_tratto(n) {
            spazi.extend(match prima.appunti {
                Some(appunti) => appunti.spazi.get(&n.id).copied(),
                None => Nello::del_file(self.copia, n.id),
            });
        }
        for nodo in n.children().into_iter().flatten() {
            self.spazi_dei_tratti(Origine { nodo, ..prima }, spazi);
        }
    }
}

/// Gli attributi con cui la forma semplice `e`, mossa da `m` fino ad `a`,
/// resta la stessa forma nel suo spazio. `None` se non ci riesce (lì è
/// inclinata, o le sue misure non si leggono): diventa un tracciato.
pub(super) fn misure_ferme(e: &Elemento, m: Affine, a: &Node) -> Option<Map<String, Value>> {
    let locale = e.ctm()?.inverse();
    let [sx, b, c, sy, ox, oy] = (locale * m * e.ctm()?).as_coeffs();
    if !(locale.is_finite() && sx.is_finite() && sy.is_finite()) {
        return None;
    }
    let decimali = decimali_nel(locale);
    let mut attrs = Map::new();
    if let ("polygon" | "polyline", NodeKind::Path { path, .. }) = (e.tag, &a.kind) {
        let locali = trasformato(path, locale);
        let [s] = locali.subpaths.as_slice() else {
            return None;
        };
        let dritto =
            |p: &vectorcraft_geom::Anchor| punti_uguali(p.h_in, p.p) && punti_uguali(p.h_out, p.p);
        if s.closed != (e.tag == "polygon") || !s.anchors.iter().all(dritto) {
            return None;
        }
        let punto = |v: f64| numero(v, decimali);
        let punti = (s.anchors.iter()).map(|p| format!("{},{}", punto(p.p.x), punto(p.p.y)));
        attrs.insert("points".into(), json!(punti.collect::<Vec<_>>().join(" ")));
        return Some(attrs);
    }
    let misure = e.misure.as_deref()?;
    if b.abs().max(c.abs()) > 1e-9 * sx.abs().max(sy.abs()) {
        return None;
    }
    let tondo = e.tag == "circle";
    if copie::misure_scalate(misure, [sx, sy, ox, oy], decimali, tondo, &mut attrs) != e.tag {
        attrs.insert("r".into(), Value::Null);
    }
    Some(attrs)
}
