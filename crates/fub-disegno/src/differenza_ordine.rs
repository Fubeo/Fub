//! La differenza, prima parte: gli elementi composti, i tolti, l'ordine e i nuovi.

use super::copie::{Copiato, Rimandato};
use super::*;
use crate::espansa::{collegamenti_tenuti, Riscritti, Stampo};

impl Lavoro<'_> {
    /// I tracciati composti fatti o sciolti dal gesto ([`Lavoro::liberati`],
    /// [`Lavoro::assorbiti`]).
    pub(super) fn composti(&mut self, prima: &Posti<'_>, poi: &Posti<'_>) {
        // Un tracciato composto, una forma composta (un gruppo segnato), una
        // fusione o un gruppo degli Oggetti sul tracciato: il file li tiene
        // come un solo elemento con la ricetta.
        let composto = |n: Option<&crate::mappa::Posto<'_>>| {
            n.is_some_and(|p| {
                matches!(
                    p.nodo.kind,
                    NodeKind::Compound { .. } | NodeKind::Blend { .. }
                ) || p.nodo.is_compound_shape()
                    || vectorcraft_doc::objects_on_path::is_objects_on_path(p.nodo)
            })
        };
        for (id, dopo) in &poi.nodi {
            let Some(p) = prima.nodi.get(id) else {
                continue;
            };
            if p.genitore == dopo.genitore {
                continue;
            }
            let di_fub = self.copia.mappa.del_nodo(*id).is_some();
            let nuovo_genitore = dopo.genitore.filter(|g| !prima.nodi.contains_key(g));
            // Le sorgenti di un gruppo del Sagomatore nuovo sono nella sua
            // ricetta, anche quelle che venivano da un gruppo di prima (che
            // nel file non erano elementi). Un elemento del file che va fra
            // le sorgenti di un gruppo di prima (Unisci della Pittura
            // dinamica) entra nella ricetta del gruppo, riscritto.
            let nel_sagomatore =
                in_un_sagomatore(nuovo_genitore, poi, |g| !prima.nodi.contains_key(&g))
                    || (di_fub && fra_le_sorgenti_vive(dopo.genitore, poi));
            // Anche i pezzi di un composto di prima che passano in uno nuovo
            // (una fusione che prende altre chiavi: le sue stanno nella
            // ricetta di quella nuova).
            let da_un_composto = composto(p.genitore.and_then(|g| prima.nodi.get(&g)));
            if nel_sagomatore
                || ((di_fub || da_un_composto)
                    && composto(nuovo_genitore.and_then(|g| poi.nodi.get(&g))))
            {
                self.assorbiti.insert(*id);
            } else if !di_fub
                && (composto(p.genitore.and_then(|g| prima.nodi.get(&g)))
                    || in_un_sagomatore(p.genitore, prima, |_| true))
            {
                self.liberati.insert(*id);
            }
        }
        self.usciti_da_un_corpo(prima, poi);
    }

    /// I pezzi che il gesto porta fuori da un gruppo con la ricetta: nel corpo sono un disegno
    /// espanso (un testo è i suoi contorni), non l'oggetto, e fuori si scrivono come nuovi. Un
    /// gruppo si riscrive intero, con ciò che contiene.
    fn usciti_da_un_corpo(&mut self, prima: &Posti<'_>, poi: &Posti<'_>) {
        for id in prima.nodi.keys().filter(|id| poi.nodi.contains_key(id)) {
            let Some(corpo) = self.corpo_di(prima.nodi[id].genitore, prima) else {
                continue;
            };
            let sopra = poi.nodi[id].genitore;
            if dentro_a(sopra, corpo, poi) || self.assorbiti.contains(id) {
                continue;
            }
            // Dentro un altro pezzo uscito: lo scrive lui.
            let di_prima = sopra.and_then(|g| prima.nodi.get(&g));
            if di_prima.is_some_and(|p| self.corpo_di(p.genitore, prima) == Some(corpo)) {
                continue;
            }
            self.liberati.insert(*id);
            if !matches!(poi.nodi[id].nodo.kind, NodeKind::Path { .. }) {
                self.riscritti.insert(*id);
            }
        }
    }

    /// Il gruppo semplice con la ricetta che contiene `nodo`, o lui stesso: il più esterno, che
    /// tiene tutto il corpo.
    fn corpo_di(&self, mut nodo: Option<NodeId>, posti: &Posti<'_>) -> Option<NodeId> {
        let ricette = self.copia.mappa.ricette();
        let mut fuori = None;
        while let Some(n) = nodo {
            let p = posti.nodi.get(&n)?;
            let id = self.elemento(n).and_then(|e| e.id.as_deref());
            if crate::pezzi::gruppo_semplice(p.nodo) && id.is_some_and(|i| ricette.applicata(i)) {
                fuori = Some(n);
            }
            nodo = p.genitore;
        }
        fuori
    }

    pub(super) fn elemento(&self, nodo: NodeId) -> Option<&Elemento> {
        self.copia
            .mappa
            .del_nodo(nodo)
            .and_then(|i| self.copia.mappa.elemento(i))
    }

    /// Vero se l'elemento o un suo antenato è bloccato nel file.
    pub(super) fn bloccato(&self, e: &Elemento) -> bool {
        let mut corrente = Some(e);
        while let Some(x) = corrente {
            if x.bloccato {
                return true;
            }
            corrente = x.genitore.and_then(|g| self.copia.mappa.elemento(g));
        }
        false
    }

    /// Vero se il genitore dell'elemento `e` dà ai figli la regola `evenodd`.
    pub(super) fn evenodd_ereditato(&self, e: &Elemento) -> bool {
        e.genitore
            .and_then(|g| self.copia.mappa.elemento(g))
            .is_some_and(|p| p.evenodd)
    }

    /// Vero se l'oggetto del motore `genitore`, dove va un oggetto nuovo, dà
    /// ai figli la regola `evenodd`: un elemento del file la sua, un gruppo
    /// nuovo quella del suo genitore, la radice e un livello nuovo `nonzero`.
    pub(super) fn evenodd_dentro(&self, genitore: Option<NodeId>) -> bool {
        let mut corrente = genitore;
        while let Some(id) = corrente {
            if let Some(e) = self.elemento(id) {
                return e.evenodd;
            }
            corrente = self.gruppi_nuovi.get(&id).copied().flatten();
        }
        false
    }

    /// Il valore dell'attributo `indice` di [`crate::mappa::PITTURE`] che il posto `genitore` dà a
    /// chi non lo scrive da sé; per la radice o un livello del motore senza elemento nel file vale
    /// quello scritto sulla radice `<svg>`.
    pub(super) fn pittura_dentro(&self, genitore: Option<NodeId>, indice: usize) -> Option<&str> {
        let mappa = &self.copia.mappa;
        let mut corrente = genitore;
        while let Some(id) = corrente {
            if let Some(i) = mappa.del_nodo(id) {
                return mappa.pittura_dentro(Some(i), indice);
            }
            corrente = self.gruppi_nuovi.get(&id).copied().flatten();
        }
        mappa.pittura_dentro(None, indice)
    }

    /// Un oggetto passato da `vecchio` a `nuovo` si vede come prima (il motore tiene l'aspetto di
    /// ogni oggetto): per ogni attributo di [`crate::mappa::PITTURE`] che non scrive da sé e che
    /// nel posto nuovo cambierebbe, prende il valore che ereditava (o il valore di serie di SVG),
    /// se il gesto non lo scrive già.
    ///
    /// Le istanze (`<use>`) e le immagini (`<image>`) si saltano: un `<use>` del formato non
    /// ammette attributi di pittura (un `set` con `fill` farebbe rifiutare il gesto), e
    /// un'`<image>` non si dipinge.
    fn aspetto_di_prima(
        &mut self,
        n: &Node,
        vecchio: Option<NodeId>,
        nuovo: Option<NodeId>,
    ) -> Result<(), Rifiuto> {
        use crate::mappa::{CanalePittura, PITTURE};
        let Some(e) = self.elemento(n.id) else {
            return Ok(());
        };
        if matches!(e.tag, "use" | "image") {
            return Ok(());
        }
        let pittura = &e.pittura;
        let foglia = n.children().is_none();
        // Il motore tiene riempimento e contorno di un testo sui suoi tratti, non su `appearance`.
        let testo = matches!(n.kind, NodeKind::Text(_));
        let dipinge_riempimento = testo || n.appearance.fill().is_some_and(|f| !f.paint.is_none());
        let dipinge_contorno = testo || n.appearance.stroke().is_some_and(|s| !s.paint.is_none());
        let mut attrs = Map::new();
        for (i, voce) in PITTURE.iter().enumerate() {
            if pittura.ha(i) {
                continue;
            }
            let salta = foglia
                && match voce.canale {
                    CanalePittura::Sempre => false,
                    CanalePittura::Riempimento => !dipinge_riempimento,
                    CanalePittura::Contorno => !dipinge_contorno,
                };
            if salta {
                continue;
            }
            let prima = self.pittura_dentro(vecchio, i).unwrap_or(voce.predefinito);
            let dopo = self.pittura_dentro(nuovo, i).unwrap_or(voce.predefinito);
            let uguali = prima == dopo
                || (voce.numerico
                    && match (prima.parse::<f64>(), dopo.parse::<f64>()) {
                        (Ok(a), Ok(b)) => a == b,
                        _ => false,
                    });
            if !uguali {
                attrs.insert(voce.nome.into(), json!(prima));
            }
        }
        if attrs.is_empty() {
            return Ok(());
        }
        let id = self.bersaglio(n.id)?;
        for op in self.set.iter().filter(|op| op["id"] == id.as_str()) {
            attrs.retain(|k, _| op["attrs"].get(k).is_none());
        }
        if !attrs.is_empty() {
            self.set
                .push(json!({ "op": "set", "id": id, "attrs": attrs }));
        }
        Ok(())
    }

    pub(super) fn id_nuovo(&mut self, specie: Specie) -> Result<String, Rifiuto> {
        let mappa = &self.copia.mappa;
        let dati = &self.dati;
        let id = id::nuovo(specie, &|id| mappa.id_preso(id) || dati.contains(id))
            .ok_or_else(|| no("nessun id nuovo libero"))?;
        self.dati.insert(id.clone());
        Ok(id)
    }

    /// L'id con cui le operazioni nominano l'oggetto `nodo`: quello del file,
    /// o uno nuovo dato con `ident` (una volta sola per gesto).
    pub(super) fn bersaglio(&mut self, nodo: NodeId) -> Result<String, Rifiuto> {
        if let Some(id) = self.ids.get(&nodo) {
            return Ok(id.clone());
        }
        let Some(e) = self.elemento(nodo) else {
            return Err(Rifiuto::NonMappato(format!(
                "l'oggetto {} del motore non viene da un elemento di Fub",
                nodo.0
            )));
        };
        if let Some(id) = e.id_del_file() {
            return Ok(id.to_string());
        }
        let (percorso, tag) = (e.percorso.clone(), e.tag);
        let specie = if e.ruolo == fub_scene::Role::Layer {
            Specie::Livello
        } else {
            Specie::Oggetto
        };
        let id = self.id_nuovo(specie)?;
        self.ident
            .push(json!({ "op": "ident", "path": percorso, "tag": tag, "id": id }));
        self.ids.insert(nodo, id.clone());
        Ok(id)
    }

    /// Il genitore come lo scrivono le operazioni: `#root` o un id.
    pub(super) fn genitore(&mut self, nodo: Option<NodeId>) -> Result<String, Rifiuto> {
        match nodo {
            None => Err(no("un livello nuovo del motore")),
            Some(g) if self.copia.mappa.e_radice(g) => Ok("#root".into()),
            Some(g) => self.bersaglio(g),
        }
    }

    /// Dallo spazio del genitore `nodo` al documento del motore.
    pub(super) fn matrice_del_genitore(&self, nodo: Option<NodeId>) -> Result<Affine, Rifiuto> {
        match nodo {
            Some(g) if self.copia.mappa.e_radice(g) => Ok(self.copia.radice),
            Some(g) if self.spazi_dei_nuovi.contains_key(&g) => Ok(self.spazi_dei_nuovi[&g]),
            Some(g) if self.gruppi_nuovi.contains_key(&g) => {
                self.matrice_del_genitore(self.gruppi_nuovi[&g])
            }
            Some(g) => self
                .elemento(g)
                .ok_or_else(|| {
                    Rifiuto::NonMappato("il genitore non viene da un elemento di Fub".into())
                })?
                .ctm()
                .ok_or_else(|| no("una transform del genitore non si legge")),
            None => Ok(self.copia.radice),
        }
    }

    /// Controlla che `e` non contenga parti protette o elementi estranei che il motore non riscrive
    /// senza perdite (`crate::perdite::dentro`).
    fn senza_perdite_dentro(&self, e: &Elemento) -> Result<(), Rifiuto> {
        if let Some(frase) =
            crate::perdite::dentro(&self.copia.perdite, &self.copia.mappa, &e.percorso)
        {
            return Err(Rifiuto::NonMappato(frase));
        }
        Ok(())
    }

    /// Gli oggetti tolti: un `remove` per il più alto di ognuno.
    pub(super) fn tolti(&mut self, prima: &Posti<'_>, poi: &Posti<'_>) -> Result<(), Rifiuto> {
        // Se il gesto fa nascere oggetti nuovi o un contenitore sparisce lasciando discendenti
        // vivi (separazione, fusione o appiattimento), non va perso ciò che il motore non conosce
        // dentro; senza oggetti nuovi e senza discendenti rimasti è un'eliminazione.
        let nasce = poi.nodi.keys().any(|id| !prima.nodi.contains_key(id));
        let mut sciolti: HashSet<NodeId> = HashSet::new();
        for (id, posto) in &prima.nodi {
            if !poi.nodi.contains_key(id) {
                continue;
            }
            let mut genitore = posto.genitore;
            while let Some(g) = genitore {
                if !poi.nodi.contains_key(&g) && !sciolti.insert(g) {
                    break;
                }
                genitore = prima.nodi.get(&g).and_then(|p| p.genitore);
            }
        }
        for (id, posto) in &prima.nodi {
            if poi.nodi.contains_key(id) {
                continue;
            }
            if posto.genitore.is_some_and(|g| !poi.nodi.contains_key(&g)) {
                continue;
            }
            if self.dentro_un_riscritto(posto.genitore, prima)
                || posto.genitore.is_some_and(|g| self.nel_loro_d.contains(&g))
            {
                continue;
            }
            if self.copia.mappa.e_radice(*id) {
                return Err(no("il gesto toglie un livello del motore"));
            }
            let Some(e) = self.elemento(*id) else {
                return Err(Rifiuto::NonMappato(format!(
                    "il gesto toglie l'oggetto {} che non viene da Fub",
                    id.0
                )));
            };
            let e = e.clone();
            if nasce || sciolti.contains(id) {
                self.senza_perdite_dentro(&e)?;
            }
            self.togli(&e);
        }
        // Un oggetto spostato dentro uno che si riscrive intero: è già nel corpo nuovo di quello,
        // con la sua ricetta, e al posto di prima resterebbe doppio.
        for (id, posto) in &prima.nodi {
            let Some(ora) = poi.nodi.get(id) else {
                continue;
            };
            if self.riscritti.contains(id)
                || !self.dentro_un_riscritto(ora.genitore, poi)
                || self.dentro_un_riscritto(posto.genitore, prima)
                || posto.genitore.is_some_and(|g| self.nel_loro_d.contains(&g))
                // Col suo contenitore, che lo porta con sé o che sparisce già qui sopra.
                || posto.genitore.is_some_and(|g| {
                    poi.nodi.get(&g).is_none_or(|p| {
                        !self.riscritti.contains(&g)
                            && self.dentro_un_riscritto(p.genitore, poi)
                    })
                })
            {
                continue;
            }
            self.assorbiti.insert(*id);
        }
        for nodo in self.assorbiti.clone() {
            if let Some(e) = self.elemento(nodo).cloned() {
                self.senza_perdite_dentro(&e)?;
                self.togli(&e);
            }
        }
        for nodo in self.riscritti.clone() {
            // Uscito da un corpo: se ne va col corpo.
            if self.liberati.contains(&nodo) {
                continue;
            }
            let Some(e) = self.elemento(nodo).cloned() else {
                return Err(Rifiuto::NonMappato(format!(
                    "il gesto riscrive l'oggetto {} che non viene da Fub",
                    nodo.0
                )));
            };
            self.senza_perdite_dentro(&e)?;
            self.togli(&e);
        }
        Ok(())
    }

    /// Il `remove` dell'elemento `e`; le ricette sue e dei suoi discendenti
    /// cadono.
    pub(super) fn togli(&mut self, e: &Elemento) {
        let bersaglio = match e.id_del_file() {
            Some(id) => json!(id),
            None => json!({ "path": e.percorso, "tag": e.tag }),
        };
        self.remove.push((
            e.percorso.clone(),
            json!({ "op": "remove", "target": bersaglio }),
        ));
        for d in self.copia.mappa.elementi() {
            if d.percorso.starts_with(&e.percorso) {
                if let Some(id) = &d.id {
                    self.ricette.via.insert(id.clone());
                }
            }
        }
    }

    /// Vero se `nodo` o un suo antenato in `posti` si riscrive intero.
    pub(super) fn dentro_un_riscritto(&self, mut nodo: Option<NodeId>, posti: &Posti<'_>) -> bool {
        while let Some(n) = nodo {
            if self.riscritti.contains(&n) {
                return true;
            }
            nodo = posti.nodi.get(&n).and_then(|p| p.genitore);
        }
        false
    }

    /// L'ordine e il genitore degli oggetti che ci sono prima e dopo: un
    /// `move` per ognuno fuori dalla sottosequenza crescente più lunga dei
    /// fratelli rimasti.
    pub(super) fn ordine(&mut self, prima: &Posti<'_>, dopo: &Document) -> Result<(), Rifiuto> {
        let mut contenitori: Vec<(Option<NodeId>, &Vec<Arc<Node>>)> = Vec::new();
        fn raccogli<'a>(
            n: &'a Arc<Node>,
            fermi: &dyn Fn(NodeId) -> bool,
            prima: &Posti<'_>,
            out: &mut Vec<(Option<NodeId>, &'a Vec<Arc<Node>>)>,
        ) {
            if fermi(n.id) {
                return;
            }
            // Un tracciato composto o una forma composta nuovi si scrivono
            // interi: i loro pezzi non si spostano dentro di loro.
            let composto = matches!(n.kind, NodeKind::Compound { .. }) || n.is_compound_shape();
            if composto && !prima.nodi.contains_key(&n.id) {
                return;
            }
            if let Some(figli) = n.children() {
                out.push((Some(n.id), figli));
                for c in figli {
                    raccogli(c, fermi, prima, out);
                }
            }
        }
        // La cima del motore per prima: senza la carta i livelli di Fub
        // sono i livelli in cima, e il loro ordine è quello dei figli della
        // radice.
        contenitori.push((None, &dopo.layers));
        let fermi = |n: NodeId| self.riscritti.contains(&n) || self.nel_loro_d.contains(&n);
        for l in &dopo.layers {
            raccogli(l, &fermi, prima, &mut contenitori);
        }
        for (genitore, figli) in contenitori {
            // Solo i figli che c'erano già; i nuovi e i riscritti li mette
            // `add`.
            let rimasti: Vec<&Arc<Node>> = figli
                .iter()
                .filter(|c| {
                    prima.nodi.contains_key(&c.id)
                        && !self.riscritti.contains(&c.id)
                        && !self.liberati.contains(&c.id)
                        && !self.assorbiti.contains(&c.id)
                        // La forma che ritaglia sta nel `clipPath`, non fra i
                        // figli del gruppo nel file.
                        && !self.elemento(c.id).is_some_and(|e| e.ritaglia)
                })
                .collect();
            let chiavi: Vec<Option<usize>> = rimasti
                .iter()
                .map(|c| {
                    prima
                        .nodi
                        .get(&c.id)
                        .filter(|p| p.genitore == genitore)
                        .map(|p| p.indice)
                })
                .collect();
            let fermi = sottosequenza_crescente(&chiavi);
            if fermi.len() == rimasti.len() {
                continue;
            }
            for (i, c) in rimasti.iter().enumerate() {
                if fermi.contains(&i) {
                    continue;
                }
                let spostato_di_genitore = chiavi[i].is_none();
                if spostato_di_genitore {
                    let vecchio = prima.nodi.get(&c.id).and_then(|p| p.genitore);
                    let (a, b) = (
                        self.matrice_del_genitore(vecchio)?,
                        self.matrice_del_genitore(genitore)?,
                    );
                    if !matrici_vicine(a, b) {
                        return Err(no(
                            "lo spostamento in un altro gruppo cambierebbe la sua transform",
                        ));
                    }
                    self.aspetto_di_prima(c, vecchio, genitore)?;
                }
                let target = self.bersaglio(c.id)?;
                let parent = match genitore {
                    None => "#root".to_string(),
                    Some(_) => self.genitore(genitore)?,
                };
                let pos = match i.checked_sub(1).and_then(|j| rimasti.get(j)) {
                    Some(prec) => json!({ "after": self.bersaglio(prec.id)? }),
                    None => self.primo_fra(genitore),
                };
                let op = json!({ "op": "move", "target": target, "parent": parent, "pos": pos });
                match genitore {
                    Some(g) if self.gruppi_nuovi.contains_key(&g) => self.dentro.push(op),
                    _ => self.moves.push(op),
                }
            }
        }
        Ok(())
    }

    /// Gli oggetti nuovi: un `add` per il più alto di ognuno.
    pub(super) fn nuovi(&mut self, prima: &Posti<'_>, dopo: &Document) -> Result<(), Rifiuto> {
        // Un oggetto nuovo: il genitore, i fratelli dopo il gesto, il posto.
        type Nuovo<'a> = (Option<NodeId>, Vec<&'a Arc<Node>>, usize);
        let mut nuovi: Vec<Nuovo<'_>> = Vec::new();
        fn cerca<'a>(
            n: &'a Arc<Node>,
            nel_loro_d: &HashSet<NodeId>,
            rimasto: &dyn Fn(NodeId) -> bool,
            out: &mut Vec<Nuovo<'a>>,
        ) {
            let Some(figli) = n.children().filter(|_| !nel_loro_d.contains(&n.id)) else {
                return;
            };
            // La forma che ritaglia sta nel `clipPath`: nel file non è un
            // fratello, e un oggetto nuovo non le va dopo.
            let forma = usize::from(n.clips() && figli.first().is_some_and(|c| rimasto(c.id)));
            if let Some(c) = figli.first().filter(|_| forma == 1) {
                cerca(c, nel_loro_d, rimasto, out);
            }
            let figli: Vec<&Arc<Node>> = figli.iter().skip(forma).collect();
            for (i, c) in figli.iter().enumerate() {
                if rimasto(c.id) {
                    cerca(c, nel_loro_d, rimasto, out);
                } else {
                    out.push((Some(n.id), figli.clone(), i));
                }
            }
        }
        let rimasto = |id: NodeId| {
            prima.nodi.contains_key(&id)
                && !self.riscritti.contains(&id)
                && !self.liberati.contains(&id)
        };
        let mut nei_livelli: HashMap<NodeId, Vec<Nuovo<'_>>> = HashMap::new();
        for l in &dopo.layers {
            if prima.nodi.contains_key(&l.id) {
                let mut dentro = Vec::new();
                cerca(l, &self.nel_loro_d, &rimasto, &mut dentro);
                nei_livelli.insert(l.id, dentro);
            }
        }
        let mut copie = Vec::new();
        let mut rimandati: Vec<Rimandato<'_>> = Vec::new();
        for (i, l) in dopo.layers.iter().enumerate() {
            if !prima.nodi.contains_key(&l.id) {
                if let Some(nome) = self.nome_di_prima(l) {
                    copie.push(Copiato {
                        nodo: l.id,
                        originale: nome.to_string(),
                        posto: None,
                        id: None,
                    });
                }
                self.lega_all_originale(l);
                self.gemelli_del_livello(l)?;
                self.livello_nuovo(dopo, i)?;
                // Il contenuto di un livello nuovo: gli oggetti nuovi
                // (Duplica livello) dentro, dopo il `g`, ciascuno col suo
                // `add`; quelli di prima (Raccogli in un nuovo livello) con un
                // `move` ([`Lavoro::ordine`]). Il livello nuovo sta alla radice.
                if l.children().is_some_and(|f| !f.is_empty()) {
                    self.gruppi_nuovi.insert(l.id, None);
                    // La forma di un livello che ritaglia è nel suo `clipPath`.
                    let figli = self.figli_del_livello_nuovo(l)?;
                    if !self.figli_di_prima(&figli, prima)? {
                        nuovi.extend((0..figli.len()).map(|j| (Some(l.id), figli.clone(), j)));
                    }
                }
                continue;
            }
            nuovi.extend(nei_livelli.remove(&l.id).unwrap_or_default());
        }
        // Lo stampo del corpo espanso, fatto alla prima ricetta del gesto.
        let mut stampo: Option<Stampo> = None;
        // Se qualche oggetto nuovo è un connettore o un'etichetta agganciati.
        let con_i_capi = nuovi.iter().any(|(_, f, i)| copie::ha_capi(f[*i]));
        let mut k = 0;
        while k < nuovi.len() {
            let (genitore, fratelli, i) = nuovi[k].clone();
            k += 1;
            let nodo = fratelli[i];
            // Prima dei rami, che scrivono ciascuno il suo `add`: nessuna
            // copia resta fuori.
            let negli_appunti = || self.negli_appunti(nodo)?.1.name.as_deref();
            if let Some(nome) = self.nome_di_prima(nodo).or_else(negli_appunti) {
                copie.push(Copiato {
                    nodo: nodo.id,
                    originale: nome.to_string(),
                    posto: Some(self.add.len()),
                    id: None,
                });
            }
            let fuori = self.fuori_dalla_busta(genitore, prima);
            let parent = self.genitore(fuori)?;
            let locale = self.matrice_del_genitore(fuori)?.inverse();
            if !locale.is_finite() {
                return Err(no("il genitore ha una transform che non si inverte"));
            }
            let riscritto = self.riscritti.contains(&nodo.id);
            // Prima di ogni traduzione: la copia di un oggetto com'è scritto.
            if !prima.nodi.contains_key(&nodo.id) && !nodo.is_layer() {
                if let Some(raw) =
                    self.copia_com_e_scritta(nodo, dopo, fuori, locale, &mut copie)?
                {
                    let pos = self.posto(genitore, &fratelli, i)?;
                    self.add
                        .push(json!({ "op": "add", "parent": parent, "pos": pos, "raw": raw }));
                    continue;
                }
            }
            if fuori != genitore {
                // Non è una copia: fuori dalla busta perderebbe l'opacità.
                self.matrice_del_genitore(genitore)?;
            }
            if !prima.nodi.contains_key(&nodo.id) {
                self.lega_all_originale(nodo);
            }
            if !riscritto && ritagli::ritaglio_nuovo(nodo, prima, &self.assorbiti, &self.riscritti)
            {
                let pos = self.posto(genitore, &fratelli, i)?;
                self.scrivi_ritaglio(nodo, genitore, parent, pos, locale)?;
                continue;
            }
            // Un sottolivello nuovo (Nuovo sottolivello, Raccogli in un nuovo
            // livello, ADR 0251): il `g` col suo `fub:layer`; gli oggetti che
            // c'erano già ci vanno con un `move` ([`Lavoro::ordine`]), quelli
            // nuovi dopo, ciascuno col suo `add`.
            if !riscritto && nodo.is_layer() {
                let figli = self.figli_del_livello_nuovo(nodo)?;
                let di_prima = self.figli_di_prima(&figli, prima)?;
                let attrs = self.attributi_del_livello(nodo, genitore)?;
                self.gruppi_nuovi.insert(nodo.id, genitore);
                let pos = self.posto(genitore, &fratelli, i)?;
                self.add.push(json!({
                    "op": "add", "parent": parent, "pos": pos,
                    "elem": {
                        "tag": "g", "attrs": attrs, "children": self.titoli_del_nuovo(nodo, dopo)
                    },
                }));
                if !di_prima {
                    let dentro = (0..figli.len()).map(|j| (Some(nodo.id), figli.clone(), j));
                    nuovi.splice(k..k, dentro);
                }
                continue;
            }
            if !riscritto && gruppo_di_prima(nodo, prima, &self.riscritti) {
                let id = self.id_nuovo(Specie::Oggetto)?;
                self.ids.insert(nodo.id, id.clone());
                self.gruppi_nuovi.insert(nodo.id, genitore);
                let pos = self.posto(genitore, &fratelli, i)?;
                self.add.push(json!({
                    "op": "add", "parent": parent, "pos": pos,
                    "elem": { "tag": "g", "attrs": { "id": id } },
                }));
                continue;
            }
            // Un gruppo semplice nuovo fatto solo di pezzi nuovi (i pezzi che
            // l'Elaborazione tracciati lascia divisi): il `g`, poi ogni pezzo
            // dentro, subito dopo, ciascuno con il suo `add`.
            if let Some(nome) = (!riscritto)
                .then(|| gruppo_tutto_nuovo(nodo, prima, &self.copia.mappa))
                .flatten()
            {
                let id = self.id_nuovo(Specie::Oggetto)?;
                self.ids.insert(nodo.id, id.clone());
                self.gruppi_nuovi.insert(nodo.id, genitore);
                let pos = self.posto(genitore, &fratelli, i)?;
                let titoli = match nome {
                    // Quello di un gruppo incollato è l'id di prima.
                    Some(nome) if self.da_cui_nasce(nodo).is_none() => {
                        vec![json!({ "tag": "title", "attrs": {}, "text": nome })]
                    }
                    _ => self.titoli_del_nuovo(nodo, dopo),
                };
                let mut attrs = Map::new();
                attrs.insert("id".into(), json!(id));
                let elem = con_figli("g", attrs, titoli);
                self.add
                    .push(json!({ "op": "add", "parent": parent, "pos": pos, "elem": elem }));
                if let Some(figli) = nodo.children() {
                    let figli: Vec<&Arc<Node>> = figli.iter().collect();
                    let dentro = (0..figli.len()).map(|j| (Some(nodo.id), figli.clone(), j));
                    nuovi.splice(k..k, dentro);
                }
                continue;
            }
            // Un testo riscritto intero: lo stesso id, gli attributi e le
            // righe nuove.
            if let Some(testo) = self.testi_riscritti.get(&nodo.id).cloned() {
                let id = self
                    .elemento(nodo.id)
                    .and_then(Elemento::id_del_file)
                    .map(str::to_string)
                    .ok_or_else(|| no("un testo senza id non si riscrive"))?;
                let mut attrs = Map::new();
                attrs.insert("id".into(), json!(id));
                attrs.extend(testo.attrs);
                self.ids.insert(nodo.id, id);
                let mut figli = self.titoli_del_nuovo(nodo, dopo);
                figli.extend(testo.righe);
                let pos = self.posto(genitore, &fratelli, i)?;
                self.add.push(json!({
                    "op": "add", "parent": parent, "pos": pos,
                    "elem": { "tag": "text", "attrs": attrs, "children": figli },
                }));
                continue;
            }
            // Un'istanza di un simbolo del file: un `use`.
            // Come in VectorCraft, solo se il `<symbol>` sotto la sua
            // transform disegna come il motore: se no, la sua copia dell'arte.
            if let NodeKind::SymbolInstance { symbol, xf } = &nodo.kind {
                let scala = self.simboli.scala(symbol);
                let rid = self
                    .simboli
                    .ids
                    .get(symbol)
                    .filter(|_| self.simboli.si_riusa(symbol, *xf))
                    .cloned();
                if let Some(rid) = rid {
                    let vecchio = riscritto
                        .then(|| self.elemento(nodo.id).and_then(Elemento::id_del_file))
                        .flatten()
                        .map(str::to_string);
                    let id = match vecchio {
                        Some(id) => id,
                        None => self.id_nuovo(Specie::Oggetto)?,
                    };
                    let transform = locale * *xf * scala.inverse();
                    let attrs =
                        attributi_dell_istanza(nodo, &id, transform, locale.inverse(), &rid)?;
                    self.ids.insert(nodo.id, id.clone());
                    let figli = self.titoli_del_nuovo(nodo, dopo);
                    let pos = self.posto(genitore, &fratelli, i)?;
                    self.add.push(json!({
                        "op": "add", "parent": parent, "pos": pos,
                        "elem": con_figli("use", attrs, figli),
                    }));
                    continue;
                }
            }
            // Un oggetto riscritto, o uscito da un corpo, tiene il suo id
            // (`differenza_riscrittura.rs`).
            let suo = self
                .elemento(nodo.id)
                .filter(|e| riscritto || (self.liberati.contains(&nodo.id) && !e.ritaglia));
            let vecchio = suo.and_then(Elemento::id_del_file).map(str::to_string);
            let id = match vecchio {
                Some(id) => id,
                None => self.id_nuovo(Specie::Oggetto)?,
            };
            // Una linea a spessore variabile che il formato sa dire va col suo `fub:shape`, non
            // con la ricetta (`profilo::motore`).
            let spazio = self.spazio_del_tratto(nodo, locale)?;
            let scritto = match crate::profilo::motore::nel_file(nodo, spazio.locale) {
                Some((v, colore)) => {
                    let mut attrs = Map::new();
                    attrs.insert("fub:shape".into(), json!("width"));
                    attrs.insert("fub:geom".into(), json!(v.geom));
                    attrs.insert("d".into(), json!(v.d));
                    attrs.insert(
                        "fill".into(),
                        json!(scrivi_colore(&self.riferimenti, Some(colore))?),
                    );
                    spazio.negli_attributi(&mut attrs);
                    Some(("path".to_string(), attrs))
                }
                None if riscritto => None,
                None => self
                    .testo_copiato(nodo, genitore, locale)
                    .or_else(|| {
                        self.scrittore
                            .filter(|_| !self.copia_di_un_testo_ricco(nodo, locale))
                            .and_then(|s| s(nodo, locale))
                            .map(|(tag, mut attrs)| {
                                // Il colore di un campione resta legato a lui, e un
                                // testo copiato tiene la sua opacità.
                                if let (NodeKind::Text(t), "text") = (&nodo.kind, tag.as_str()) {
                                    let pieno = t.runs.first().map(|r| &r.style.fill);
                                    if let Some(c) =
                                        pieno.and_then(|p| self.riferimenti.scrivi(Some(p)))
                                    {
                                        attrs.insert("fill".into(), json!(c));
                                    }
                                    if nodo.opacity < 1.0 {
                                        let opacita = numero(f64::from(nodo.opacity), 3);
                                        attrs.insert("opacity".into(), json!(opacita));
                                    }
                                }
                                (tag, attrs)
                            })
                    })
                    .or_else(|| self.forma_copiata(nodo, locale, self.evenodd_dentro(genitore)))
                    .or_else(|| {
                        let stirata = spazio.transform.is_some();
                        let evenodd = self.evenodd_dentro(genitore);
                        self.forma_semplice_copiata(nodo, locale, stirata, evenodd)
                    }),
            };
            // Un oggetto ricco, o uno riscritto, va con il corpo espanso (la
            // grafica che il motore disegna) e la sua ricetta, se nessuno dei
            // suoi pezzi c'era già.
            let con_ricetta = scritto.is_none()
                && (riscritto
                    || (ricetta::esito_albero(nodo) > Esito::Corpo
                        && !ha_pezzi_rimasti(nodo, prima, &self.assorbiti)));
            let elem_o_raw = if con_ricetta {
                let pezzi = if riscritto {
                    self.riscritti_dentro(nodo)
                } else {
                    self.copia_dentro(nodo, dopo, con_i_capi, &mut copie)?
                };
                if !riscritto && !pezzi.is_empty() && copie::ha_capi(nodo) {
                    rimandati.push(Rimandato {
                        posto: self.add.len(),
                        nodo,
                        genitore,
                        spazio,
                        id: id.clone(),
                        pezzi,
                    });
                    json!({ "raw": "" })
                } else {
                    let stampo = stampo.get_or_insert_with(|| Stampo::di(dopo, self.copia.radice));
                    self.con_la_ricetta(stampo, nodo, genitore, &spazio, &id, &pezzi)?
                }
            } else {
                let (tag, mut attrs) = match scritto {
                    Some(e) => e,
                    None => {
                        let (tag, mut attrs) = elem(
                            nodo,
                            spazio.locale,
                            &self.riferimenti,
                            self.evenodd_dentro(genitore),
                        )?;
                        spazio.negli_attributi(&mut attrs);
                        (tag, attrs)
                    }
                };
                if tag == "text" {
                    self.locali.insert(nodo.id, locale);
                }
                // Un testo copiato ha già i suoi attributi.
                if !attrs.contains_key(copie::DENTRO) {
                    self.pieno_negli_attributi(&tag, nodo, genitore, &mut attrs);
                }
                attrs.insert("id".into(), json!(id));
                if e_guida(nodo) {
                    attrs.insert("fub:guide".into(), json!("true"));
                    attrs.insert("display".into(), json!("none"));
                }
                if riscritto {
                    self.stato_di_prima_via(nodo.id);
                }
                if !nodo.visible {
                    attrs.insert("display".into(), json!("none"));
                }
                if nodo.locked {
                    attrs.insert("fub:locked".into(), json!("true"));
                }
                json!({ "elem": con_figli(&tag, attrs, self.titoli_del_nuovo(nodo, dopo)) })
            };
            self.ids.insert(nodo.id, id);
            let pos = self.posto(genitore, &fratelli, i)?;
            let mut op = json!({ "op": "add", "parent": parent, "pos": pos });
            if let (Some(op), Value::Object(corpo)) = (op.as_object_mut(), elem_o_raw) {
                op.extend(corpo);
            }
            self.add.push(op);
        }
        for r in rimandati {
            let nodo = self.coi_capi_delle_copie(r.nodo, &r.pezzi, &copie);
            let stampo = stampo.get_or_insert_with(|| Stampo::di(dopo, self.copia.radice));
            let corpo =
                self.con_la_ricetta(stampo, &nodo, r.genitore, &r.spazio, &r.id, &r.pezzi)?;
            self.add[r.posto]["raw"] = corpo["raw"].clone();
        }
        self.aggancia_le_copie(&copie);
        Ok(())
    }

    /// Il corpo espanso di `nodo`, per il suo `add`, e la sua ricetta.
    fn con_la_ricetta(
        &mut self,
        stampo: &mut Stampo,
        nodo: &Node,
        genitore: Option<NodeId>,
        spazio: &tratto::Spazio,
        id: &str,
        pezzi: &Riscritti,
    ) -> Result<Value, Rifiuto> {
        let mut raw = stampo
            .corpo_da_leggere(nodo, spazio.locale, id, pezzi, &mut |specie| {
                self.id_nuovo(specie).map_err(|e| format!("{e:?}"))
            })
            .map_err(no)?
            .ok_or(Rifiuto::Vuoto)?;
        collegamenti_tenuti(nodo, &raw).map_err(Rifiuto::PerdeCollegamento)?;
        self.pieno_nel_corpo(&mut raw, genitore);
        spazio.nel_corpo(&mut raw);
        // Riscritto senza più niente che solo il motore sa dire (gli Oggetti
        // sul tracciato espansi: lo stesso gruppo, ora semplice): il corpo
        // basta, e la ricetta di prima cade. Un tracciato che non disegna
        // niente la tiene: l'import non lo porterebbe. Un testo anche: nel
        // corpo è i suoi contorni, e senza ricetta non si scriverebbe più.
        if ricetta::esito_albero(nodo) > Esito::Corpo
            || ricetta::non_disegna(nodo)
            || ha_un_testo(nodo)
        {
            let byte = ricetta::codifica(nodo, spazio.locale, &self.simboli).map_err(no)?;
            self.ricette.nuove.push(vectorcraft_svg::recipe_element(
                id,
                &ricetta::impronta(&raw),
                &byte,
            ));
        }
        self.stato_del_corpo(nodo, self.riscritti.contains(&nodo.id), id);
        Ok(json!({ "raw": raw }))
    }

    /// Un elemento nuovo non scrive gli attributi di pittura che valgono il
    /// predefinito di SVG: dove il posto `genitore` passa un altro valore si
    /// scrive il predefinito, o l'elemento lo erediterebbe.
    fn pieno_negli_attributi(
        &self,
        tag: &str,
        nodo: &Node,
        genitore: Option<NodeId>,
        attrs: &mut Map<String, Value>,
    ) {
        use crate::mappa::{CanalePittura, PITTURE};
        if !matches!(
            tag,
            "path" | "rect" | "circle" | "ellipse" | "line" | "polyline" | "polygon" | "text"
        ) {
            return;
        }
        let dipinge_riempimento = attrs
            .get("fill")
            .and_then(Value::as_str)
            .is_some_and(|v| v != "none");
        let dipinge_contorno = attrs
            .get("stroke")
            .and_then(Value::as_str)
            .is_some_and(|v| v != "none");
        let evenodd = regola(nodo) == Some(FillRule::EvenOdd);
        for (i, voce) in PITTURE.iter().enumerate() {
            if attrs.get(voce.nome).is_some_and(|v| !v.is_null()) {
                continue;
            }
            if voce.nome == "fill" && tag == "line" {
                continue;
            }
            if voce.nome == "fill-rule" && evenodd {
                continue;
            }
            let salta = match voce.canale {
                CanalePittura::Sempre => false,
                CanalePittura::Riempimento => !dipinge_riempimento,
                CanalePittura::Contorno => !dipinge_contorno,
            };
            if salta {
                continue;
            }
            if voce.diverso_dal_predefinito(self.pittura_dentro(genitore, i)) {
                attrs.insert(voce.nome.into(), json!(voce.predefinito));
            }
        }
    }

    /// Sul tag di apertura di un corpo espanso, ogni attributo di
    /// [`crate::mappa::PITTURE`] assente che il posto `genitore` passa con un
    /// valore diverso da quello di serie di SVG riceve il valore di serie: i
    /// figli del corpo contano sui valori di serie di SVG.
    fn pieno_nel_corpo(&self, raw: &mut String, genitore: Option<NodeId>) {
        use crate::mappa::PITTURE;
        let Some((dopo_il_nome, attr)) = crate::apertura::attributi(raw, 0) else {
            return;
        };
        let mut mancanti = String::new();
        for (i, voce) in PITTURE.iter().enumerate() {
            if attr.iter().any(|a| a.nome == voce.nome) {
                continue;
            }
            if voce.diverso_dal_predefinito(self.pittura_dentro(genitore, i)) {
                mancanti.push_str(&format!(" {}=\"{}\"", voce.nome, voce.predefinito));
            }
        }
        raw.insert_str(dopo_il_nome, &mancanti);
    }
}

/// L'`elem` con quei figli, se ce ne sono.
fn con_figli(tag: &str, attrs: Map<String, Value>, figli: Vec<Value>) -> Value {
    let mut elem = json!({ "tag": tag, "attrs": attrs });
    if !figli.is_empty() {
        elem["children"] = json!(figli);
    }
    elem
}

/// Vero se `n` è un testo o ne contiene uno.
fn ha_un_testo(n: &Node) -> bool {
    let figli = n.children().into_iter().flatten();
    matches!(n.kind, NodeKind::Text(_)) || figli.into_iter().any(|c| ha_un_testo(c))
}

/// Vero se `sopra` è il genitore cercato, o uno dei suoi antenati lo è.
fn dentro_a(mut sopra: Option<NodeId>, cercato: NodeId, posti: &Posti<'_>) -> bool {
    while let Some(n) = sopra {
        if n == cercato {
            return true;
        }
        sopra = posti.nodi.get(&n).and_then(|p| p.genitore);
    }
    false
}
