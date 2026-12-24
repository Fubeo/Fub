//! `impl LinkGraph`: costruzione, aggiornamento incrementale, interrogazioni,
//! risoluzione delle chiavi, indici di nome/alias/path e archi.

use std::collections::{BTreeSet, HashMap, HashSet};

use fub_abi::model::{DocId, LinkTarget};
use fub_abi::traits::{BacklinkRef, LinkDirection, NeighborRef};

use fub_abi::rules::path::{exact_key, resolution_key, resolve_against, strip_ext};

use super::{
    changed_keys, dep_keys, file_name, first_of, insert_sorted, names_an_attachment, remove_sorted,
    DocKeys, GraphSource, LinkGraph, LinkRef, PropertyRef, ProseFormats, RefKind, ResolvedDoc,
};

/// Che cosa nomina la coda di un percorso.
enum Suffix {
    Document(DocId),
    /// Un file che non è un documento: il grafo non lo risolve, e nessuna nota
    /// ne prende il posto.
    File,
    Nothing,
}

/// La voce di [`LinkGraph::files`] di un file.
fn file_key(id: &DocId) -> String {
    resolution_key(file_name(id.as_str()))
}

impl LinkGraph {
    /// Ricostruisce l'intero grafo da tutti i modelli del vault.
    ///
    /// Resta l'**oracolo** dell'aggiornamento incrementale: due fasi, nessuna
    /// invalidazione, nessuna astuzia (vedi `tests/graph_incremental.rs`).
    pub fn build<'a, S>(docs: impl IntoIterator<Item = &'a S>) -> Self
    where
        S: GraphSource + 'a,
    {
        Self::build_with(docs, ProseFormats::default())
    }

    /// Un grafo vuoto che conosce i formati di prosa.
    pub fn with_prose(prose: ProseFormats) -> Self {
        LinkGraph {
            prose,
            ..LinkGraph::default()
        }
    }

    /// I formati di prosa che questo grafo conosce, per chi ne costruisce un
    /// altro uguale.
    pub(crate) fn prose(&self) -> &ProseFormats {
        &self.prose
    }

    /// Come [`build`](Self::build), con i formati di prosa del vault.
    pub fn build_with<'a, S>(docs: impl IntoIterator<Item = &'a S>, prose: ProseFormats) -> Self
    where
        S: GraphSource + 'a,
    {
        Self::build_with_files(docs, [], prose)
    }

    /// Come [`build_with`](Self::build_with), con i file del vault che non sono
    /// documenti ([`set_file`](Self::set_file)).
    pub fn build_with_files<'a, S>(
        docs: impl IntoIterator<Item = &'a S>,
        files: impl IntoIterator<Item = &'a DocId>,
        prose: ProseFormats,
    ) -> Self
    where
        S: GraphSource + 'a,
    {
        let docs: Vec<&S> = docs.into_iter().collect();
        let mut graph = LinkGraph {
            prose,
            name_index: HashMap::with_capacity(docs.len()),
            path_index: HashMap::with_capacity(docs.len()),
            alias_index: HashMap::with_capacity(docs.len() / 4),
            backlinks: HashMap::with_capacity(docs.len()),
            outgoing: HashMap::with_capacity(docs.len()),
            links: HashMap::with_capacity(docs.len()),
            property_links: HashMap::new(),
            property_backlinks: HashMap::new(),
            property_outgoing: HashMap::new(),
            keys: HashMap::with_capacity(docs.len()),
            watchers: HashMap::with_capacity(docs.len()),
            refs_by_key: HashMap::with_capacity(docs.len()),
            files: HashMap::new(),
        };
        for file in files {
            graph
                .files
                .entry(file_key(file))
                .or_default()
                .insert(file.clone());
        }

        // Fase 1: indici di nome/alias/path e registrazione dei link (serve
        // conoscere tutti i doc prima di poter risolvere qualsiasi link).
        for doc in &docs {
            graph.attach_indexes_internal(*doc, None);
            graph.register_links(*doc);
        }

        // Fase 2: risoluzione dei link e archi inversi.
        let doc_ids: Vec<DocId> = docs.iter().map(|d| d.graph_id().clone()).collect();
        let n = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .clamp(1, 8);

        if n > 1 && doc_ids.len() > 256 {
            let chunk_size = doc_ids.len().div_ceil(n);
            let graph_ref = &graph;
            let resolved_chunks: Vec<Vec<ResolvedDoc>> = std::thread::scope(|s| {
                let handles: Vec<_> = doc_ids
                    .chunks(chunk_size)
                    .map(|chunk| {
                        s.spawn(move || {
                            let mut chunk_res = Vec::with_capacity(chunk.len());
                            for id in chunk {
                                if let Some(refs) = graph_ref.links.get(id) {
                                    let mut out = Vec::with_capacity(refs.len());
                                    let mut backlinks = Vec::new();
                                    for link in refs {
                                        let resolved = graph_ref.resolve_ref(link);
                                        if let Some(target) = resolved {
                                            if &target != id {
                                                backlinks.push((
                                                    target.clone(),
                                                    BacklinkRef {
                                                        source: id.clone(),
                                                        context: link.context.clone(),
                                                    },
                                                ));
                                            }
                                            out.push(target);
                                        }
                                    }
                                    chunk_res.push((id.clone(), out, backlinks));
                                }
                            }
                            chunk_res
                        })
                    })
                    .collect();
                handles.into_iter().map(|h| h.join().unwrap()).collect()
            });

            for chunk_res in resolved_chunks {
                for (id, out, backlinks) in chunk_res {
                    if !out.is_empty() {
                        graph.outgoing.insert(id, out);
                    }
                    for (target, backlink) in backlinks {
                        graph.backlinks.entry(target).or_default().push(backlink);
                    }
                }
            }
            // I link delle proprietà sono pochi: si cuciono qui, in fila.
            for id in &doc_ids {
                graph.link_properties(id);
            }
        } else {
            for id in &doc_ids {
                graph.link_document(id);
            }
        }
        graph
    }

    /// Inserisce o aggiorna un documento, ri-collegando **solo** i documenti la
    /// cui risoluzione può esserne cambiata.
    ///
    /// Il risultato osservabile è identico a un [`LinkGraph::build`] su tutti i
    /// documenti presenti dopo l'operazione.
    pub fn upsert<S: GraphSource + ?Sized>(&mut self, doc: &S) {
        let mut touched = HashSet::new();
        let id = doc.graph_id().clone();
        let before = self.keys.get(&id).cloned();

        // Fuori: vecchie chiavi, vecchi link, vecchi archi uscenti.
        self.detach_indexes(&id, &mut touched);
        self.unregister_links(&id);
        self.unlink_document(&id);

        // Dentro: nuove chiavi e nuovi link (ancora senza risolvere).
        self.attach_indexes(doc, &mut touched);
        self.register_links(doc);

        // Una chiave uguale prima e dopo, nello stesso indice, lascia l'indice
        // com'era: chi la usa risolve come prima. Salvare una nota che mille
        // altre citano ri-collegava tutte le mille.
        if let (Some(before), Some(after)) = (&before, self.keys.get(&id)) {
            touched = changed_keys(before, after);
        }

        // Ri-collega il documento e chiunque dipendesse dalle chiavi toccate.
        let mut dirty = self.dependents(&touched);
        dirty.insert(id);
        self.relink_all(dirty);
    }

    /// Rimuove un documento e ri-collega chi lo referenziava.
    pub fn remove(&mut self, id: &DocId) {
        if !self.keys.contains_key(id) {
            return;
        }
        let mut touched = HashSet::new();
        self.detach_indexes(id, &mut touched);
        self.unregister_links(id);
        self.unlink_document(id);
        self.links.remove(id);
        self.property_links.remove(id);
        self.property_backlinks.remove(id);
        // Nessuno può più puntare a un documento che non esiste: le voci
        // residue sarebbero comunque tolte dal relink dei sorgenti, ma è più
        // onesto non lasciarle in giro nemmeno per un istante.
        self.backlinks.remove(id);

        let dirty = self.dependents(&touched);
        self.relink_all(dirty);
    }

    /// Un file che non è un documento c'è: i percorsi che lo nominano sono
    /// suoi, e non della nota con lo stesso nome senza estensione. Ritorna
    /// `true` se il grafo non lo sapeva.
    pub fn set_file(&mut self, id: &DocId) -> bool {
        let key = file_key(id);
        let fresh = self
            .files
            .entry(key.clone())
            .or_default()
            .insert(id.clone());
        if fresh {
            self.relink_all(self.dependents(&HashSet::from([key])));
        }
        fresh
    }

    /// Il file non c'è più, o è diventato un documento. Ritorna `true` se il
    /// grafo lo aveva.
    pub fn unset_file(&mut self, id: &DocId) -> bool {
        let key = file_key(id);
        let Some(files) = self.files.get_mut(&key) else {
            return false;
        };
        if !files.remove(id) {
            return false;
        }
        if files.is_empty() {
            self.files.remove(&key);
        }
        self.relink_all(self.dependents(&HashSet::from([key])));
        true
    }

    /// C'è un file, che non è un documento, col percorso `key`?
    fn has_file(&self, key: &str) -> bool {
        self.files
            .get(file_name(key))
            .is_some_and(|files| files.iter().any(|id| resolution_key(id.as_str()) == key))
    }

    /// C'è un file, che non è un documento, il cui percorso finisce con `tail`?
    fn has_file_ending(&self, tail: &str) -> bool {
        self.files.get(file_name(tail)).is_some_and(|files| {
            files
                .iter()
                .any(|id| resolution_key(id.as_str()).ends_with(tail))
        })
    }

    /// Risolve il nome/pagina di un wikilink a un [`DocId`], regole Obsidian:
    /// per path se contiene `/`, altrimenti per nome (fra omonimi vince il
    /// più vicino alla radice), poi per nome con la sua estensione
    /// (`[[board.canvas]]`), infine per alias.
    pub fn resolve_wiki(&self, page: &str) -> Option<DocId> {
        self.resolve_key(&resolution_key(page), &exact_key(page))
    }

    /// Risolve la destinazione di un link markdown (`[t](note/altra.md)`)
    /// scritta dentro `source`, a cui è **relativa**.
    ///
    /// È pubblica perché non serve solo al grafo: la riscrittura al rename e
    /// (a valle) la navigazione da un'anteprima devono rispondere alla stessa
    /// domanda con la stessa risposta.
    pub fn resolve_path(&self, source: &DocId, target: &str) -> Option<DocId> {
        let path = resolve_against(source, target)?;
        self.resolve_path_key(&resolution_key(&path), &exact_key(&path))
    }

    /// Backlink verso un documento (riferimenti entranti), ordinati per sorgente.
    ///
    /// **Un elemento per link, non per documento**, ed è il contratto e non un
    /// effetto: una nota che ne cita un'altra in tre punti produce tre
    /// [`BacklinkRef`], perché ognuno porta il proprio `context` — il frammento
    /// in cui il link compare — ed è quello che un pannello backlink mostra.
    /// Raggrupparli è una **vista** (FEATURES §7.2, «Backlink raggruppati»), non
    /// una proprietà di questa risposta.
    ///
    /// Chi invece vuole **le note che linkano qui, una volta ciascuna**, chiami
    /// [`linked`](Self::linked): la sua firma è un `BTreeSet`, cioè dice da sé
    /// di essere un insieme. È lì che sta scritta quella domanda, e non in un
    /// `.map(|b| b.source).collect()` ripetuto a ogni sito.
    /// C'è qualcuno che punta qui? È la domanda dell'orfano, e non ha bisogno
    /// del vettore intero clonato che [`backlinks`](Self::backlinks) costa a
    /// chi risponde solo sì o no.
    pub fn has_backlinks(&self, target: &DocId) -> bool {
        self.backlinks.get(target).is_some_and(|v| !v.is_empty())
    }

    /// Un'**altra** nota nomina `target` in un link di proprietà? La metà
    /// della domanda dell'orfano che il corpo non vede: `progetto:
    /// "[[Scorte]]"` porta a Scorte quanto un `[[Scorte]]` nel testo. La nota
    /// che nomina sé stessa non la toglie dall'isolamento.
    pub fn has_property_backlinks(&self, target: &DocId) -> bool {
        self.property_backlinks
            .get(target)
            .is_some_and(|refs| refs.iter().any(|r| r.source != *target))
    }

    pub fn backlinks(&self, target: &DocId) -> Vec<BacklinkRef> {
        let mut refs = self.backlinks.get(target).cloned().unwrap_or_default();
        // Ordinamento *stabile*: fra riferimenti dallo stesso sorgente resta
        // l'ordine dei link nel documento, che è quello del rebuild.
        refs.sort_by(|a, b| a.source.cmp(&b.source));
        refs
    }

    /// Link uscenti risolti da un documento, **nell'ordine dei link nel
    /// sorgente** — e quindi con lo stesso bersaglio ripetuto se il documento
    /// lo cita due volte, per la stessa ragione di [`backlinks`](Self::backlinks).
    /// Chi vuole l'insieme chiami [`linked`](Self::linked).
    pub fn outgoing(&self, source: &DocId) -> Vec<DocId> {
        self.outgoing.get(source).cloned().unwrap_or_default()
    }

    /// **Chi nomina una delle note `targets` in un link di proprietà**, nella
    /// sola chiave `key` se c'è; una volta ciascuno.
    ///
    /// Legge gli archi inversi già tenuti, quindi costa i link di proprietà
    /// che arrivano a quelle note, non il vault. Una nota che nomina sé
    /// stessa compare: è un fatto della nota, come in una Relazione.
    pub fn property_linked(&self, targets: &[DocId], key: Option<&str>) -> BTreeSet<DocId> {
        targets
            .iter()
            .filter_map(|target| self.property_backlinks.get(target))
            .flatten()
            .filter(|r| key.is_none_or(|key| r.key == key))
            .map(|r| r.source.clone())
            .collect()
    }

    /// Risolve un link già registrato, con le stesse regole Obsidian di
    /// `link_document`: wikilink per chiave globale, path per chiave di path.
    /// È l'unico punto che distingue le due specie — tutto il resto riusa.
    fn resolve_ref(&self, link: &LinkRef) -> Option<DocId> {
        match link.kind {
            RefKind::Wiki => self.resolve_key(&link.key, &link.exact),
            RefKind::Path => self.resolve_path_key(&link.key, &link.exact),
        }
    }

    /// Link uscenti con il loro contesto, **nello stesso ordine e con gli stessi
    /// duplicati** di `outgoing`.
    ///
    /// Riusa il `context` dei `LinkRef` già registrati e la stessa risoluzione
    /// di `link_document` (stesse `resolve_key`/`resolve_path_key`, stesse
    /// regole Obsidian): nessuna seconda risoluzione, nessun secondo indice,
    /// nessuno stato in più. Il costo è proporzionale ai link del documento,
    /// non al vault — è una derivazione on-demand, non un mantenimento.
    ///
    /// I non risolti si saltano e il self-link resta, come in `outgoing`: le
    /// due risposte dicono la stessa cosa, una con le coordinate per riga.
    pub fn outgoing_with_context(&self, source: &DocId) -> Vec<(DocId, Option<String>)> {
        let Some(refs) = self.links.get(source) else {
            return Vec::new();
        };
        let mut out = Vec::with_capacity(refs.len());
        for link in refs {
            let Some(target) = self.resolve_ref(link) else {
                continue;
            };
            out.push((target, link.context.clone()));
        }
        out
    }

    /// **I documenti in relazione di link con `doc`, una volta ciascuno.**
    ///
    /// È la domanda che [`backlinks`](Self::backlinks) e
    /// [`outgoing`](Self::outgoing) non rispondono: quelle due elencano *link*,
    /// questa elenca *documenti*. La distinzione non è accademica — chi cammina
    /// il grafo, chi valuta un predicato di link e chi pianifica una riscrittura
    /// al rename vogliono tutti e tre l'insieme, e prima di questa firma se lo
    /// ricavavano da soli in tre modi diversi: un `BTreeSet` costruito a mano,
    /// un `.collect()` che si affidava al `BTreeMap` di `Matches` per assorbire
    /// i doppioni, e un `if !docs.contains(…)`. Tre spelling della stessa
    /// proprietà sono tre occasioni di dimenticarla.
    ///
    /// Il tipo di ritorno è la proprietà: un `BTreeSet` non ha doppioni per
    /// costruzione, quindi il prossimo chiamante non ha niente da ricordarsi.
    pub fn linked(&self, doc: &DocId, direction: LinkDirection) -> BTreeSet<DocId> {
        let mut out = BTreeSet::new();
        if matches!(direction, LinkDirection::Outbound | LinkDirection::Both) {
            out.extend(self.outgoing.get(doc).into_iter().flatten().cloned());
        }
        if matches!(direction, LinkDirection::Inbound | LinkDirection::Both) {
            out.extend(
                self.backlinks
                    .get(doc)
                    .into_iter()
                    .flatten()
                    .map(|r| r.source.clone()),
            );
        }
        out
    }

    /// I documenti raggiungibili da `doc` in al più `depth` passi, nel verso
    /// chiesto — la camminata che serve a una vista a grafo (7.3) e che
    /// [`IndexQuery::Neighbors`] espone nel contratto.
    ///
    /// È un attraversamento in ampiezza: ogni documento compare **una volta
    /// sola**, alla distanza minima a cui lo si raggiunge, e `via` è l'anello
    /// da cui ci si è arrivati (l'albero di visita, non l'insieme di tutti gli
    /// archi). Il documento di partenza non è vicino di sé stesso, e nemmeno lo
    /// diventa un ciclo che ci ritorna sopra.
    ///
    /// L'ordine è deterministico — distanza crescente, poi `DocId` — perché la
    /// risposta è paginata: senza un ordine stabile la seconda pagina
    /// ripeterebbe pezzi della prima.
    ///
    /// [`IndexQuery::Neighbors`]: fub_abi::traits::IndexQuery::Neighbors
    pub fn neighbors(&self, doc: &DocId, direction: LinkDirection, depth: u8) -> Vec<NeighborRef> {
        if depth == 0 {
            return Vec::new();
        }
        let step = |id: &DocId| -> BTreeSet<DocId> { self.linked(id, direction) };

        let mut seen: HashSet<DocId> = HashSet::from([doc.clone()]);
        let mut out = Vec::new();
        let mut frontier = vec![doc.clone()];
        for step_no in 1..=depth {
            let mut next_frontier = Vec::new();
            for from in &frontier {
                for to in step(from) {
                    if !seen.insert(to.clone()) {
                        continue;
                    }
                    out.push(NeighborRef {
                        doc: to.clone(),
                        via: from.clone(),
                        depth: step_no,
                    });
                    next_frontier.push(to);
                }
            }
            if next_frontier.is_empty() {
                break;
            }
            frontier = next_frontier;
        }
        // Dentro un anello l'ordine è quello dei `via`, che è già deterministico
        // (la frontiera nasce ordinata); qui si aggiunge l'ordine per bersaglio,
        // che è quello che un elenco mostra.
        out.sort_by(|a, b| a.depth.cmp(&b.depth).then_with(|| a.doc.cmp(&b.doc)));
        out
    }

    /// I documenti presenti nel grafo, ordinati.
    pub fn documents(&self) -> Vec<DocId> {
        let mut ids: Vec<DocId> = self.keys.keys().cloned().collect();
        ids.sort();
        ids
    }

    // --- risoluzione ------------------------------------------------------

    /// Come [`Self::resolve_wiki`] ma su una chiave già normalizzata.
    fn resolve_key(&self, key: &str, exact: &str) -> Option<DocId> {
        if key.is_empty() {
            return None;
        }
        if key.contains('/') {
            // Prima l'accoppiamento esatto — `[[sub/Nota.txt]]` è
            // `sub/Nota.txt`, non `sub/Nota.md` che gli sta accanto — e solo
            // in sua assenza la chiave senza estensione, che è quella dei
            // wikilink nudi. È la stessa regola del lato markdown
            // (`resolve_path_key`): l'estensione esplicita nomina un file e
            // non va strippata via prima di guardare chi c'è, a meno del caso
            // compreso. Con l'estensione di un allegato, o di un file che c'è
            // davvero, il ripiego non c'è: `[[atti/Bando.pdf]]` è il PDF, e
            // non la nota `atti/Bando.md`.
            if let Some(ids) = self.path_index.get(&strip_ext(key)) {
                if let Some(id) = ids
                    .iter()
                    .find(|id| exact_key(id.as_str()) == exact)
                    .or_else(|| ids.iter().find(|id| resolution_key(id.as_str()) == key))
                {
                    return Some(id.clone());
                }
            }
            // Prima la chiave intera come nome senza estensione, poi quella
            // accorciata: `[[x/v1.2]]` è `x/v1.2.md`, non `x/v1.md`.
            let stem = strip_ext(key);
            if stem != key && self.has_file(key) {
                return None;
            }
            if !names_an_attachment(key) {
                let whole = Some((key, exact.to_string()));
                let short = (stem != key).then(|| (stem.as_str(), strip_ext(exact)));
                for (key, exact) in whole.into_iter().chain(short) {
                    if let Some(id) = self.pick(&self.path_index, key, &exact, |id| {
                        exact_key(&strip_ext(id.as_str()))
                    }) {
                        return Some(id);
                    }
                }
            }
            // Il percorso parziale, come in Obsidian: `[[Progetti/Alpha]]`
            // raggiunge `Note/Progetti/Alpha.md` quando dalla radice non c'è
            // niente. Viene dopo il percorso dalla radice, che resta il primo.
            match self.resolve_path_suffix(key, exact) {
                Suffix::Document(id) => return Some(id),
                Suffix::File => return None,
                Suffix::Nothing => {}
            }
        }
        // Il nome pagina è il nome senza estensione, e una chiave che finisce
        // con l'estensione di un allegato non lo è (`names_an_attachment`).
        if !names_an_attachment(key) {
            if let Some(id) =
                self.pick(&self.name_index, key, exact, |id| exact_key(id.page_name()))
            {
                return Some(id);
            }
        }
        // Un nome con la sua estensione nomina un file: `[[board.canvas]]` è
        // `board.canvas`, e non `board.md` che gli sta accanto. È come Obsidian
        // scrive i link ai canvas. Il nome pagina ha avuto la precedenza sopra
        // perché `[[v1.2]]` è la pagina `v1.2.md`, non un file di estensione `2`.
        let stem = strip_ext(key);
        if stem != key {
            if let Some(ids) = self.name_index.get(&stem) {
                if let Some(id) = ids
                    .iter()
                    .find(|id| exact_key(file_name(id.as_str())) == exact)
                {
                    return Some(id.clone());
                }
                if let Some(id) = ids
                    .iter()
                    .find(|id| resolution_key(file_name(id.as_str())) == key)
                {
                    return Some(id.clone());
                }
            }
        }
        // Gli alias no, ed è una differenza di sostanza: dietro un path e un
        // nome pagina c'è un **file**, e due file che differiscono per una
        // maiuscola sono due cose che il filesystem distingue e la chiave no.
        // Un alias è una dichiarazione dentro un frontmatter: due documenti che
        // dichiarano `NASA` e `nasa` non sono due file omonimi, sono due
        // rivendicazioni ugualmente valide, e nessun fatto sul disco dice quale
        // l'utente intendesse. Lì l'ambiguità è genuina e la priorità resta la
        // risposta.
        first_of(&self.alias_index, key)
    }

    /// Il documento il cui percorso **finisce** con la chiave di un wikilink
    /// con `/`, a confine di cartella: `progetti/alpha` è la coda di
    /// `note/progetti/alpha`, non di `note/xprogetti/alpha`.
    ///
    /// I candidati sono i documenti col nome dell'ultimo segmento, quindi il
    /// costo è quello degli omonimi, non del vault. L'ordine è quello del
    /// percorso dalla radice: chi porta l'estensione scritta, documento o file;
    /// poi la chiave intera come nome senza estensione (`progetti/v1.2` è la
    /// coda di `note/progetti/v1.2.md`); poi quella accorciata. In ogni passo
    /// vince chi combacia nel caso, poi la stessa priorità degli omonimi per
    /// nome — il più vicino alla radice, poi l'ordine dei path. Con l'estensione
    /// di un allegato conta solo il path con l'estensione.
    fn resolve_path_suffix(&self, key: &str, exact: &str) -> Suffix {
        let stem = strip_ext(key);
        let find = |name: &str, tail: &str, exact: &str, form: &dyn Fn(&DocId) -> String| {
            // `name_index` è già in ordine di priorità.
            let ids = self.name_index.get(name)?;
            let (tail, exact) = (format!("/{tail}"), format!("/{exact}"));
            let named = || {
                ids.iter()
                    .filter(|id| resolution_key(&form(id)).ends_with(&tail))
            };
            let id = named()
                .find(|id| exact_key(&form(id)).ends_with(&exact))
                .or_else(|| named().next())?;
            Some(Suffix::Document(id.clone()))
        };
        let whole = |id: &DocId| id.as_str().to_string();
        let page = |id: &DocId| strip_ext(id.as_str());
        if let Some(found) = find(file_name(&stem), key, exact, &whole) {
            return found;
        }
        if stem != key && self.has_file_ending(&format!("/{key}")) {
            return Suffix::File;
        }
        if names_an_attachment(key) {
            return Suffix::Nothing;
        }
        find(file_name(key), key, exact, &page)
            .or_else(|| find(file_name(&stem), &stem, &strip_ext(exact), &page))
            .unwrap_or(Suffix::Nothing)
    }

    /// Fra i candidati di una chiave vince chi **combacia esattamente** con ciò
    /// che l'utente ha scritto; se nessuno combacia, il primo per priorità —
    /// cioè la regola di prima, intera.
    ///
    /// Il caso in cui questo cambia qualcosa è esattamente uno: la chiave ha più
    /// di un candidato *perché* due documenti differiscono solo per il caso. Con
    /// un candidato solo `find` trova quello o non trova niente, e `first` lo
    /// restituisce lo stesso.
    fn pick(
        &self,
        index: &HashMap<String, Vec<DocId>>,
        key: &str,
        exact: &str,
        form: impl Fn(&DocId) -> String,
    ) -> Option<DocId> {
        let ids = index.get(key)?;
        ids.iter()
            .find(|id| form(id) == exact)
            .or_else(|| ids.first())
            .cloned()
    }

    /// I documenti che una chiave di percorso già risolta può nominare, anche se
    /// a distinguerli è solo l'estensione.
    pub(crate) fn sharing_path(&self, key: &str) -> impl Iterator<Item = &DocId> {
        let stem = strip_ext(key);
        let whole = (stem != key).then(|| self.path_index.get(key)).flatten();
        self.path_index
            .get(&stem)
            .into_iter()
            .chain(whole)
            .flatten()
    }

    /// Risoluzione di una chiave di **path** (già normalizzata e già assoluta
    /// rispetto alla radice del vault).
    ///
    /// Prima l'accoppiamento esatto — `note/a.md` è `note/a.md`, non `note/a.txt`
    /// che gli sta accanto — e solo in sua assenza la chiave senza estensione,
    /// che è quella dei wikilink. È la regola 2 di [`crate::pathlink`]; qui c'è
    /// perché `path_index` è indicizzato *senza* estensione e l'esatto va
    /// cercato fra i suoi candidati.
    fn resolve_path_key(&self, key: &str, exact: &str) -> Option<DocId> {
        if key.is_empty() {
            return None;
        }
        if let Some(ids) = self.path_index.get(&strip_ext(key)) {
            // Chi combacia in tutto — estensione **e** caso — prima di chi
            // combacia solo a meno del caso.
            if let Some(id) = ids.iter().find(|id| exact_key(id.as_str()) == exact) {
                return Some(id.clone());
            }
            if let Some(id) = ids.iter().find(|id| resolution_key(id.as_str()) == key) {
                return Some(id.clone());
            }
        }
        // Il ripiego, e non è decorativo: è il cammino che risolve le chiavi
        // **senza** estensione — `[t](sub/nota)` — perché i due `find` sopra
        // confrontano l'id *con* estensione contro una chiave *senza*, e non
        // combaciano mai. Qui `key` è già la chiave d'indice (senza estensione,
        // `strip_ext(key) == key`), e `pick` la trova. Non va «riparato» con
        // `strip_ext(key)`: il caso con estensione inesistente
        // (`[t](sub/nota.png)` senza `sub/nota.png`) deve **fallire** — un path
        // nomina un file, e un file che non c'è non si raggiunge per prossimità
        // (`an_explicit_extension_is_taken_seriously`). Con una chiave *con*
        // estensione `index.get(key)` non trova la voce (l'indice è senza) e
        // ritorna `None`, che è la risposta giusta. Lo stesso cammino copre i
        // nomi con un punto interno — `note/v1.2.md` è indicizzato come
        // `note/v1.2`, e `[t](note/v1.2)` lo raggiunge qui: `strip_ext` taglia
        // `v1.2` in `v1`, il blocco sopra guarda la chiave sbagliata, e questo
        // `pick` trova quella giusta. Una chiave che finisce con l'estensione
        // di un allegato, o che è il path di un file che c'è, non è un path
        // senza estensione (`names_an_attachment`).
        if names_an_attachment(key) || self.has_file(key) {
            return None;
        }
        self.pick(&self.path_index, key, exact, |id| {
            exact_key(&strip_ext(id.as_str()))
        })
    }

    // --- indici di nome/alias/path ----------------------------------------

    fn attach_indexes<S: GraphSource + ?Sized>(&mut self, doc: &S, touched: &mut HashSet<String>) {
        self.attach_indexes_internal(doc, Some(touched));
    }

    fn attach_indexes_internal<S: GraphSource + ?Sized>(
        &mut self,
        doc: &S,
        touched: Option<&mut HashSet<String>>,
    ) {
        let id = doc.graph_id();
        let keys = DocKeys {
            name: resolution_key(id.page_name()),
            path: resolution_key(&strip_ext(id.as_str())),
            aliases: doc
                .graph_aliases()
                .iter()
                .map(|a| resolution_key(a))
                .collect(),
        };
        insert_sorted(&mut self.name_index, &self.prose, &keys.name, id);
        insert_sorted(&mut self.path_index, &self.prose, &keys.path, id);
        for alias in &keys.aliases {
            insert_sorted(&mut self.alias_index, &self.prose, alias, id);
        }
        if let Some(touched) = touched {
            touched.insert(keys.name.clone());
            touched.insert(keys.path.clone());
            touched.extend(keys.aliases.iter().cloned());
        }
        self.keys.insert(id.clone(), keys);
    }

    fn detach_indexes(&mut self, id: &DocId, touched: &mut HashSet<String>) {
        let Some(keys) = self.keys.remove(id) else {
            return;
        };
        remove_sorted(&mut self.name_index, &self.prose, &keys.name, id);
        remove_sorted(&mut self.path_index, &self.prose, &keys.path, id);
        for alias in &keys.aliases {
            remove_sorted(&mut self.alias_index, &self.prose, alias, id);
        }
        touched.insert(keys.name);
        touched.insert(keys.path);
        touched.extend(keys.aliases);
    }

    // --- registro dei link (chi usa quale chiave) -------------------------

    fn register_links<S: GraphSource + ?Sized>(&mut self, doc: &S) {
        let id = doc.graph_id();
        let mut refs = Vec::new();
        for link in doc.graph_links() {
            let (key, exact, kind) = match &link.target {
                LinkTarget::Wiki { page, .. } => {
                    (resolution_key(page), exact_key(page), RefKind::Wiki)
                }
                // Il path si risolve **qui**, contro la cartella del sorgente:
                // da questo punto in poi la chiave è assoluta nel vault e il
                // resto della macchina non deve più sapere da dove veniva.
                LinkTarget::Path(target) => match resolve_against(id, target) {
                    Some(path) => (resolution_key(&path), exact_key(&path), RefKind::Path),
                    None => continue,
                },
                LinkTarget::Url(_) => continue,
            };
            for dep in dep_keys(&key) {
                self.watchers.entry(dep).or_default().insert(key.clone());
            }
            self.refs_by_key
                .entry(key.clone())
                .or_default()
                .insert(id.clone());
            refs.push(LinkRef {
                key,
                exact,
                kind,
                context: link.context.clone(),
            });
        }
        self.links.insert(id.clone(), refs);

        // I link delle proprietà: wikilink come gli altri, con la loro chiave.
        let mut property_refs = Vec::new();
        for (written, target) in doc.graph_property_links() {
            let LinkTarget::Wiki { page, .. } = &target else {
                continue;
            };
            let key = resolution_key(page);
            if key.is_empty() {
                continue;
            }
            for dep in dep_keys(&key) {
                self.watchers.entry(dep).or_default().insert(key.clone());
            }
            self.refs_by_key
                .entry(key.clone())
                .or_default()
                .insert(id.clone());
            property_refs.push((
                written,
                LinkRef {
                    exact: exact_key(page),
                    key,
                    kind: RefKind::Wiki,
                    context: None,
                },
            ));
        }
        if property_refs.is_empty() {
            self.property_links.remove(id);
        } else {
            self.property_links.insert(id.clone(), property_refs);
        }
    }

    fn unregister_links(&mut self, id: &DocId) {
        let body = self.links.get(id).into_iter().flatten();
        let properties = self
            .property_links
            .get(id)
            .into_iter()
            .flatten()
            .map(|(_, r)| r);
        let keys: BTreeSet<String> = body.chain(properties).map(|r| r.key.clone()).collect();
        for key in keys {
            let Some(sources) = self.refs_by_key.get_mut(&key) else {
                continue;
            };
            sources.remove(id);
            if !sources.is_empty() {
                continue;
            }
            // Ultimo utente della chiave: sparisce anche dai watchers, così le
            // mappe non crescono all'infinito su un vault che cambia molto.
            self.refs_by_key.remove(&key);
            for dep in dep_keys(&key) {
                if let Some(set) = self.watchers.get_mut(&dep) {
                    set.remove(&key);
                    if set.is_empty() {
                        self.watchers.remove(&dep);
                    }
                }
            }
        }
    }

    /// I documenti la cui risoluzione dipende da almeno una delle chiavi date.
    fn dependents(&self, touched: &HashSet<String>) -> BTreeSet<DocId> {
        let mut dirty = BTreeSet::new();
        for key in touched {
            let Some(link_keys) = self.watchers.get(key) else {
                continue;
            };
            for link_key in link_keys {
                if let Some(sources) = self.refs_by_key.get(link_key) {
                    dirty.extend(sources.iter().cloned());
                }
            }
        }
        dirty
    }

    // --- archi -------------------------------------------------------------

    fn relink_all(&mut self, dirty: BTreeSet<DocId>) {
        for id in dirty {
            self.unlink_document(&id);
            self.link_document(&id);
        }
    }

    /// Toglie tutti gli archi uscenti da `id` (e i backlink che ne derivano),
    /// quelli del corpo e quelli delle proprietà.
    fn unlink_document(&mut self, id: &DocId) {
        if let Some(targets) = self.property_outgoing.remove(id) {
            for target in targets.into_iter().collect::<BTreeSet<_>>() {
                let Some(refs) = self.property_backlinks.get_mut(&target) else {
                    continue;
                };
                refs.retain(|r| &r.source != id);
                if refs.is_empty() {
                    self.property_backlinks.remove(&target);
                }
            }
        }
        let Some(targets) = self.outgoing.remove(id) else {
            return;
        };
        for target in targets.into_iter().collect::<BTreeSet<_>>() {
            let Some(refs) = self.backlinks.get_mut(&target) else {
                continue;
            };
            refs.retain(|r| &r.source != id);
            if refs.is_empty() {
                self.backlinks.remove(&target);
            }
        }
    }

    /// Risolve i link di `id` e ricrea archi uscenti e backlink, del corpo e
    /// delle proprietà.
    fn link_document(&mut self, id: &DocId) {
        self.link_properties(id);
        let Some(refs) = self.links.get(id).cloned() else {
            return;
        };
        let mut out = Vec::with_capacity(refs.len());
        for link in refs {
            let Some(target) = self.resolve_ref(&link) else {
                continue;
            };
            if target != *id {
                self.backlinks
                    .entry(target.clone())
                    .or_default()
                    .push(BacklinkRef {
                        source: id.clone(),
                        context: link.context,
                    });
            }
            out.push(target);
        }
        if !out.is_empty() {
            self.outgoing.insert(id.clone(), out);
        }
    }

    /// Risolve i link delle proprietà di `id` e ricrea i loro archi inversi.
    /// Una chiave che nomina due volte la stessa nota la nomina una volta.
    fn link_properties(&mut self, id: &DocId) {
        let Some(refs) = self.property_links.get(id) else {
            return;
        };
        let mut found: Vec<(DocId, String)> = Vec::new();
        for (written, link) in refs {
            let Some(target) = self.resolve_ref(link) else {
                continue;
            };
            if !found.iter().any(|(t, k)| *t == target && k == written) {
                found.push((target, written.clone()));
            }
        }
        if found.is_empty() {
            return;
        }
        let mut out = Vec::with_capacity(found.len());
        for (target, key) in found {
            self.property_backlinks
                .entry(target.clone())
                .or_default()
                .push(PropertyRef {
                    source: id.clone(),
                    key,
                });
            out.push(target);
        }
        self.property_outgoing.insert(id.clone(), out);
    }
}
