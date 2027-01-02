//! Le domande interne del doppio: a cosa punta un link, quali documenti
//! conta e come li legge.

use super::*;

impl MemoryHost {
    /// A cosa punta `target`, scritto in `from`, fra i documenti in memoria.
    ///
    /// È la regola di `fub_kernel::graph` (`resolve_wiki`/`resolve_path`) e
    /// del ripiego sull'anagrafe (`resolve_entry_in_folder`) scritta come scansione:
    /// il doppio ha pochi documenti e nessun indice. La parità col kernel la
    /// prova `both_hosts_answer_alike`.
    pub(super) fn resolve(&self, target: &LinkTarget, from: Option<&DocId>) -> Option<DocId> {
        use fub_abi::rules::path::{exact_key, resolution_key, resolve_against, strip_ext};
        let docs = self.docs.lock().unwrap();
        // L'ordine fra omonimi del grafo: il path più corto, poi il minore;
        // fra formati dello stesso path, prima la prosa.
        let prose = |id: &DocId| {
            self.format_of(id).is_some_and(|format| {
                format
                    .capabilities
                    .supports(fub_abi::options::source::PROSE)
            })
        };
        let mut ids: Vec<DocId> = docs.keys().map(DocId::new).collect();
        ids.sort_by(|a, b| {
            let depth = |id: &DocId| id.as_str().matches('/').count();
            depth(a).cmp(&depth(b)).then_with(|| {
                let by_path = a.as_str().cmp(b.as_str());
                if strip_ext(a.as_str()) == strip_ext(b.as_str()) {
                    prose(b).cmp(&prose(a)).then(by_path)
                } else {
                    by_path
                }
            })
        });
        // Il grafo conosce solo i documenti: path, nome e alias si cercano
        // fra loro; allegati e file ignoti arrivano dopo, dall'anagrafe.
        let is_doc = |id: &DocId| self.format_of(id).is_some();
        // Fra i candidati di una chiave vince chi combacia esattamente con
        // ciò che si è scritto, altrimenti il primo per priorità.
        let pick = |key: &str,
                    exact: &str,
                    keyed: &dyn Fn(&DocId) -> String,
                    form: &dyn Fn(&DocId) -> String| {
            let mut candidates = ids
                .iter()
                .filter(|id| is_doc(id) && keyed(id) == key)
                .peekable();
            let first = (*candidates.peek()?).clone();
            Some(
                candidates
                    .find(|id| form(id) == exact)
                    .cloned()
                    .unwrap_or(first),
            )
        };
        let root = DocId::new("");
        let source = from.unwrap_or(&root);
        match target {
            _ if target.names_host() => from.filter(|doc| docs.contains_key(doc.as_str())).cloned(),
            LinkTarget::Wiki { page, .. } => {
                let key = resolution_key(page);
                let exact = exact_key(page);
                if key.is_empty() {
                    return None;
                }
                let page_path = |id: &DocId| strip_ext(id.as_str());
                let by_path = |id: &DocId| resolution_key(&page_path(id));
                let full = |id: &DocId| resolution_key(id.as_str());
                // Con l'estensione di un allegato il nome senza non basta:
                // `[[atti/Bando.pdf]]` non è `atti/Bando.md`.
                let attachment = fub_abi::rules::media::mime_of(&DocId::new(&*key)).is_some();
                if key.contains('/') {
                    let stem = strip_ext(&key);
                    if let Some(id) = pick(&key, &exact, &full, &|id| exact_key(id.as_str())) {
                        return Some(id);
                    }
                    // Nemmeno quando il file scritto c'è, qualunque estensione
                    // abbia.
                    let file = |id: &&DocId| !is_doc(id) && stem != key && full(id) == key;
                    if let Some(id) = ids.iter().find(file) {
                        return Some(id.clone());
                    }
                    if !attachment {
                        for (key, exact) in [(&key, &exact), (&stem, &strip_ext(&exact))] {
                            if let Some(id) =
                                pick(key, exact, &by_path, &|id| exact_key(&page_path(id)))
                            {
                                return Some(id);
                            }
                        }
                    }
                    // Il path parziale, come nel grafo: la coda del path a
                    // confine di cartella, coi passi del path dalla radice.
                    let tail = |tail: &str, exact: &str, form: &dyn Fn(&DocId) -> String| {
                        let (tail, exact) = (format!("/{tail}"), format!("/{exact}"));
                        let named: Vec<&DocId> = ids
                            .iter()
                            .filter(|id| is_doc(id) && resolution_key(&form(id)).ends_with(&tail))
                            .collect();
                        named
                            .iter()
                            .find(|id| exact_key(&form(id)).ends_with(&exact))
                            .or_else(|| named.first())
                            .map(|id| (*id).clone())
                    };
                    if let Some(id) = tail(&key, &exact, &|id| id.as_str().to_string()) {
                        return Some(id);
                    }
                    let key_tail = format!("/{key}");
                    let file = |id: &DocId| !is_doc(id) && full(id).ends_with(&key_tail);
                    if stem != key {
                        if let Some(id) = ids.iter().find(|id| file(id)) {
                            return Some(id.clone());
                        }
                    }
                    if !attachment {
                        let found = tail(&key, &exact, &page_path)
                            .or_else(|| tail(&stem, &strip_ext(&exact), &page_path));
                        if found.is_some() {
                            return found;
                        }
                    }
                }
                let by_name = |id: &DocId| resolution_key(id.page_name());
                let named = || pick(&key, &exact, &by_name, &|id| exact_key(id.page_name()));
                if let Some(id) = (!attachment).then(named).flatten() {
                    return Some(id);
                }
                // Il nome con la sua estensione (`[[board.canvas]]`), prima
                // degli alias come nel grafo.
                let file = |id: &DocId| id.as_str().rsplit('/').next().unwrap_or("").to_string();
                if strip_ext(&key) != key {
                    if let Some(id) = pick(&key, &exact, &|id| resolution_key(&file(id)), &|id| {
                        exact_key(&file(id))
                    }) {
                        return Some(id);
                    }
                }
                let models = self.models.lock().unwrap();
                let aliased = ids.iter().find(|id| {
                    models.get(id.as_str()).is_some_and(|model| {
                        model
                            .frontmatter
                            .aliases()
                            .iter()
                            .any(|alias| resolution_key(alias) == key)
                    })
                });
                if let Some(id) = aliased {
                    return Some(id.clone());
                }
                // Il file per nome, estensione compresa (`[[foto.png]]`), o
                // per path, intero o in coda: il più vicino alla radice.
                let tail = key.contains('/').then(|| format!("/{key}"));
                let ends = |path: &str| {
                    tail.as_ref()
                        .is_some_and(|tail| resolution_key(path).ends_with(tail))
                };
                let named = ids.iter().find(|id| {
                    let name = id.as_str().rsplit('/').next().unwrap_or(id.as_str());
                    resolution_key(name) == key
                        || resolution_key(id.as_str()) == key
                        || ends(id.as_str())
                });
                if let Some(id) = named {
                    return Some(id.clone());
                }
                // L'allegato per nome senza estensione (`[[Capitolo 3]]` per
                // `Capitolo 3.pdf`), se quella scritta non è l'estensione di
                // un allegato: come `EntryNames::named_without_extension`.
                if attachment {
                    return None;
                }
                ids.iter()
                    .filter(|id| {
                        fub_abi::rules::media::kind_of_ext(id, |_| self.format_of(id).is_some())
                            == fub_abi::traits::EntryKind::Asset
                    })
                    .find(|id| {
                        let stem = strip_ext(id.as_str());
                        if stem == id.as_str() {
                            return false;
                        }
                        let name = stem.rsplit('/').next().unwrap_or(&stem);
                        resolution_key(name) == key || resolution_key(&stem) == key || ends(&stem)
                    })
                    .cloned()
            }
            LinkTarget::Path(raw) => {
                let path = resolve_against(source, raw)?;
                let key = resolution_key(&path);
                let exact = exact_key(&path);
                if key.is_empty() {
                    return None;
                }
                let stem = strip_ext(&key);
                let by_path = |id: &DocId| resolution_key(&strip_ext(id.as_str()));
                if let Some(id) = ids
                    .iter()
                    .filter(|id| by_path(id) == stem)
                    .find(|id| exact_key(id.as_str()) == exact)
                    .or_else(|| {
                        ids.iter()
                            .filter(|id| by_path(id) == stem)
                            .find(|id| resolution_key(id.as_str()) == key)
                    })
                {
                    return Some(id.clone());
                }
                let page = || {
                    pick(&key, &exact, &by_path, &|id| {
                        exact_key(&strip_ext(id.as_str()))
                    })
                };
                let attachment = fub_abi::rules::media::mime_of(&DocId::new(&*key)).is_some();
                if let Some(id) = (!attachment).then(page).flatten() {
                    return Some(id);
                }
                // L'anagrafe: il path esatto, poi la sua chiave.
                if docs.contains_key(path.as_str()) {
                    return Some(DocId::new(path));
                }
                let mut named: Vec<&DocId> = ids
                    .iter()
                    .filter(|id| resolution_key(id.as_str()) == key)
                    .collect();
                named.sort_by(|a, b| a.as_str().cmp(b.as_str()));
                named.first().map(|id| (*id).clone())
            }
            LinkTarget::Url(_) => None,
        }
    }
}

impl MemoryHost {
    /// I documenti **come li conta il kernel**: quelli che un formato serve,
    /// in ordine di id. È l'universo delle domande sui documenti; l'anagrafe
    /// intera, allegati compresi, è [`IndexQuery::Entries`].
    pub(super) fn documents(&self) -> Vec<DocId> {
        let docs = self.docs.lock().unwrap();
        docs.keys()
            .map(DocId::new)
            .filter(|id| self.format_of(id).is_some())
            .collect()
    }

    /// I documenti a un passo da `doc` sugli archi seminati, nel verso
    /// chiesto: ciò che nel kernel risponde il grafo (`LinkGraph::linked`).
    pub(super) fn linked(&self, doc: &DocId, direction: LinkDirection) -> BTreeSet<DocId> {
        let edges = self.edges.lock().unwrap();
        let mut out = BTreeSet::new();
        for (from, to) in edges.iter() {
            let outbound = matches!(direction, LinkDirection::Outbound | LinkDirection::Both);
            let inbound = matches!(direction, LinkDirection::Inbound | LinkDirection::Both);
            if outbound && from == doc.as_str() {
                out.insert(DocId::new(to));
            }
            if inbound && to == doc.as_str() {
                out.insert(DocId::new(from));
            }
        }
        out
    }

    /// La camminata del kernel (`LinkGraph::neighbors`) sugli archi seminati:
    /// in ampiezza, ogni documento una volta sola alla distanza minima, `via`
    /// è l'anello da cui ci si arriva, e chi parte non è vicino di sé stesso.
    /// L'ordine è distanza crescente, poi id.
    pub(super) fn neighbors(
        &self,
        doc: &DocId,
        direction: LinkDirection,
        depth: u8,
    ) -> Vec<NeighborRef> {
        let mut seen = BTreeSet::from([doc.clone()]);
        let mut out = Vec::new();
        let mut frontier = vec![doc.clone()];
        for step in 1..=depth {
            let mut next = Vec::new();
            for from in &frontier {
                for to in self.linked(from, direction) {
                    if !seen.insert(to.clone()) {
                        continue;
                    }
                    out.push(NeighborRef {
                        doc: to.clone(),
                        via: from.clone(),
                        depth: step,
                    });
                    next.push(to);
                }
            }
            if next.is_empty() {
                break;
            }
            frontier = next;
        }
        out.sort_by(|a, b| a.depth.cmp(&b.depth).then_with(|| a.doc.cmp(&b.doc)));
        out
    }

    /// `doc` è servito dal Markdown di serie, e non da un formato seminato?
    /// La risposta è quella di `format_of`, così l'estensione si legge in un
    /// posto solo.
    pub(super) fn speaks_series_markdown(&self, doc: &DocId) -> bool {
        self.format_of(doc)
            .is_some_and(|format| Some(format) == format_of_series("md"))
    }
}
