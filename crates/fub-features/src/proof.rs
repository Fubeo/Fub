//! Il **correttore**: ortografia, suggerimenti e regole grammaticali per la
//! prosa di qualunque editor, dal motore di WordCraft.
//!
//! # Chi fa cosa
//!
//! Il motore è `wordcraft-proof`, copiato senza modifiche in
//! `vendor/wordcraft/` (vedi `UPSTREAM.md` lì): riceve un testo e una lingua e
//! restituisce i problemi con l'intervallo in byte, la specie, il messaggio e i
//! suggerimenti. Non sa niente di Markdown, di CodeMirror o di DOCX.
//!
//! Questo modulo è la porta di Fub verso quel motore: una route privata del
//! canale dati (`IndexQuery::Custom` con `ns = "fub.proof"`), con versione e
//! campi chiusi come la base e il foglio, più le impostazioni e i comandi del
//! dizionario personale. Chi decide **quale** testo è prosa è l'adattatore
//! della superficie, nella shell: il Markdown esclude sintassi, codice e
//! collegamenti, un documento ricco darà i paragrafi. L'adattatore conserva la
//! corrispondenza fra i propri segmenti e il sorgente; qui gli offset sono
//! soltanto quelli del segmento ricevuto.
//!
//! # Il dizionario personale ha un owner solo
//!
//! È l'impostazione [`WORDS_KEY`] di questo componente, del vault. La scrivono
//! [`WORD_ADD`] e [`WORD_REMOVE`], che la validano con la stessa regola del
//! motore ([`wordcraft_proof::custom_word`]); la shell la legge una volta e la
//! manda con ogni richiesta, e la regola «una parola del dizionario è
//! corretta» la applica [`check`]. Il dizionario globale del motore
//! (`wordcraft_proof::add_word`) non si usa: vale per il processo intero, e due
//! vault aperti si mescolerebbero.
//!
//! # I dizionari installati sono della macchina
//!
//! L'inglese ha la lista Moby inclusa nel motore. Le altre lingue con
//! ortografia leggono un dizionario Hunspell installato sul sistema
//! (`it_IT.aff`/`it_IT.dic` e simili), che il motore non include: quello
//! italiano è sotto GPL. Leggerlo è un accesso al disco fuori dal vault, e lo
//! decide chi monta: [`ProofIndex::with_machine_dictionaries`] lo concede,
//! [`ProofIndex::bundled_only`] no. Senza dizionario la lingua conserva le
//! regole grammaticali e la risposta nomina il dizionario che manca.
//!
//! # I dizionari letti stanno nel budget dei motori
//!
//! Un dizionario Hunspell letto dal disco resta in memoria per il processo
//! intero, decine di megabyte per lingua. È una cache del budget comune dei
//! motori (`fub-motori`, ADR 0236): il correttore con i dizionari della
//! macchina la iscrive nel budget del processo, e il budget la svuota quando
//! supera il tetto e lei è la meno usata di recente. Svuotata non perde
//! niente: la parola dopo rilegge il dizionario dallo stesso posto, e il
//! risultato non cambia. Chi chiude l'ultimo vault la svuota del tutto
//! ([`empty_dictionaries`]).

use std::collections::HashSet;
use std::path::PathBuf;
use std::sync::{Arc, Mutex, OnceLock, PoisonError};
use std::time::Instant;

use fub_abi::command::{
    Args, CommandOutcome, CommandReach, CommandScope, CommandSpec, InvokeMode, ParamKind, ParamSpec,
};
use fub_abi::error::PluginError;
use fub_abi::settings::{SettingKind, SettingSpec, SettingValue};
use fub_abi::text::{Arg, StringCatalog, Text};
use fub_abi::traits::{
    CommandProvider, HostApi, IndexLoss, IndexProvider, IndexQuery, IndexResult, QueryKind,
    QueryRoute, SettingsRead, VaultEntry,
};
use fub_abi::ui::UiOption;
use fub_abi::{DocId, DocumentModel};
use fub_motori::{Cache, Servizi};
use serde::{Deserialize, Serialize};
use wordcraft_proof::{IssueKind, Options, ProofLang};

/// L'id del componente, e il namespace della sua query.
pub const PROOF_ID: &str = "fub.proof";

/// La lingua della prosa quando il documento non ne dichiara una.
pub const LANGUAGE_KEY: &str = "proof.language";
/// Le regole grammaticali, oltre all'ortografia.
pub const GRAMMAR_KEY: &str = "proof.grammar";
/// Le parole in maiuscolo (`RAI`, `NASA`) contano come corrette.
pub const IGNORE_UPPERCASE_KEY: &str = "proof.ignore-uppercase";
/// Le parole con cifre (`mp3`, `B2B`) contano come corrette.
pub const IGNORE_NUMBERS_KEY: &str = "proof.ignore-numbers";
/// Il dizionario personale.
pub const WORDS_KEY: &str = "proof.words";

/// Aggiunge una parola al dizionario personale.
pub const WORD_ADD: &str = "proof.word.add";
/// Toglie una parola dal dizionario personale.
pub const WORD_REMOVE: &str = "proof.word.remove";

/// Il valore di [`LANGUAGE_KEY`] che segue la lingua dell'interfaccia.
pub const LANGUAGE_AUTO: &str = "auto";

/// Le lingue che il motore sa correggere, nell'ordine dell'impostazione.
const LANGUAGES: &[(&str, ProofLang)] = &[
    ("it", ProofLang::It),
    ("en", ProofLang::En),
    ("pt", ProofLang::Pt),
    ("pl", ProofLang::Pl),
    ("cs", ProofLang::Cs),
    ("hr", ProofLang::Hr),
    ("ru", ProofLang::Ru),
    ("tr", ProofLang::Tr),
];

/// Quanti segmenti per richiesta.
pub const MAX_SEGMENTS: usize = 512;
/// Quanti byte di testo per segmento.
pub const MAX_SEGMENT_BYTES: usize = 64 * 1024;
/// Quanti byte di testo per richiesta, sommando i segmenti.
pub const MAX_TEXT_BYTES: usize = 1024 * 1024;
/// Quante parole di dizionario personale per richiesta.
pub const MAX_WORDS: usize = 10_000;
/// Quanti suggerimenti per parola.
pub const MAX_SUGGESTIONS: usize = 5;
/// Per quante parole sbagliate di una richiesta si calcolano i suggerimenti.
/// Le altre arrivano senza: cercarli in un dizionario grande costa, e una
/// pagina piena di errori non deve bloccare la risposta.
pub const MAX_SUGGESTED_WORDS: usize = 64;

/// Quali dizionari può leggere il motore.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Dictionaries {
    /// Soltanto quelli inclusi nel motore: l'inglese.
    Bundled,
    /// Anche quelli Hunspell installati sulla macchina.
    Machine,
}

/// La route del correttore.
pub struct ProofIndex {
    dictionaries: Dictionaries,
}

impl ProofIndex {
    /// Il correttore con i dizionari Hunspell installati sulla macchina. Lo
    /// costruisce chi monta, che è il solo a poter concedere una lettura fuori
    /// dal vault.
    ///
    /// Iscrive i dizionari letti nel budget dei motori del processo.
    pub fn with_machine_dictionaries() -> Self {
        let cache: Arc<dyn Cache> = dictionaries();
        Servizi::processo().memoria().registra(&cache);
        ProofIndex {
            dictionaries: Dictionaries::Machine,
        }
    }

    /// Il correttore che non legge niente fuori dal processo: inglese
    /// completo, regole grammaticali per le altre lingue.
    pub fn bundled_only() -> Self {
        ProofIndex {
            dictionaries: Dictionaries::Bundled,
        }
    }
}

/// I dizionari Hunspell letti dal disco, come li vede il budget dei motori.
/// Sono del motore, per il processo intero: questa è soltanto la loro misura,
/// con l'ultimo uso e il modo di lasciarli cadere.
struct MachineDictionaries {
    last_use: Mutex<Instant>,
}

impl MachineDictionaries {
    fn used(&self) {
        *self.last_use.lock().unwrap_or_else(PoisonError::into_inner) = Instant::now();
    }
}

impl Cache for MachineDictionaries {
    fn nome(&self) -> &str {
        "correttore.dizionari"
    }

    /// La stima del motore: la capacità delle tabelle e delle stringhe,
    /// misurata quando legge ogni dizionario, più la sillabazione decodificata.
    fn byte(&self) -> u64 {
        (wordcraft_proof::loaded_dictionaries_bytes() + wordcraft_proof::loaded_hyphenation_bytes())
            as u64
    }

    /// Lascia cadere i dizionari di tutte le lingue, e la sillabazione se non
    /// basta: il motore non sa toglierne uno solo.
    fn libera(&self, quanto: u64) -> u64 {
        let mut freed = wordcraft_proof::release_dictionaries() as u64;
        if freed < quanto {
            freed += wordcraft_proof::release_hyphenation() as u64;
        }
        freed
    }

    fn ultimo_uso(&self) -> Instant {
        *self.last_use.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

fn dictionaries() -> Arc<MachineDictionaries> {
    static DICTIONARIES: OnceLock<Arc<MachineDictionaries>> = OnceLock::new();
    Arc::clone(DICTIONARIES.get_or_init(|| {
        Arc::new(MachineDictionaries {
            last_use: Mutex::new(Instant::now()),
        })
    }))
}

/// I dizionari letti dal disco come cache del budget dei motori: la stessa
/// che il correttore con i dizionari della macchina iscrive nel budget del
/// processo.
pub fn dictionaries_cache() -> Arc<dyn Cache> {
    dictionaries()
}

/// I byte stimati dei dizionari letti dal disco, e della sillabazione.
pub fn dictionary_bytes() -> u64 {
    dictionaries().byte()
}

/// Lascia cadere i dizionari letti dal disco e la sillabazione: la parola
/// dopo li rilegge. Dà i byte stimati liberati.
pub fn empty_dictionaries() -> u64 {
    dictionaries().libera(u64::MAX)
}

/// La domanda, con versione e campi chiusi.
#[derive(Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", deny_unknown_fields)]
enum ProofQuery {
    Languages {
        version: u32,
    },
    Check {
        version: u32,
        language: String,
        #[serde(default)]
        options: CheckOptions,
        #[serde(default)]
        words: Vec<String>,
        segments: Vec<String>,
        /// Gli indici dei segmenti che sono voci d'elenco: spesso frammenti,
        /// la loro prima parola non chiede la maiuscola. Assente per chi non
        /// ne ha (un documento ricco, una richiesta di prima).
        #[serde(default)]
        list_items: Vec<usize>,
    },
}

/// Ciò che l'ortografia salta e se si leggono le regole grammaticali.
#[derive(Clone, Copy, Debug, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct CheckOptions {
    pub ignore_uppercase: bool,
    pub ignore_numbers: bool,
    pub ignore_internet: bool,
    pub grammar: bool,
}

impl Default for CheckOptions {
    fn default() -> Self {
        CheckOptions {
            ignore_uppercase: true,
            ignore_numbers: true,
            ignore_internet: true,
            grammar: true,
        }
    }
}

/// Una lingua e ciò che il correttore sa farci adesso.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct LanguageSupport {
    /// Il sottotag primario (`it`, `en`).
    pub code: &'static str,
    /// Le parole si controllano: c'è un dizionario.
    pub spelling: bool,
    /// Le regole grammaticali si applicano.
    pub grammar: bool,
    /// Il dizionario Hunspell da installare perché ci sia l'ortografia, se
    /// manca.
    pub missing_dictionary: Option<&'static str>,
}

/// Un problema trovato in un segmento.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct ProofIssue {
    /// Byte UTF-8 di inizio, nel segmento.
    pub start: usize,
    /// Byte UTF-8 di fine, nel segmento.
    pub end: usize,
    pub kind: ProofIssueKind,
    /// Nella lingua del testo controllato.
    pub message: String,
    /// I migliori prima.
    pub suggestions: Vec<String>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum ProofIssueKind {
    Spelling,
    Grammar,
}

/// La risposta a una `check`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub struct CheckResult {
    pub language: LanguageSupport,
    /// Un elenco per segmento, nell'ordine della domanda.
    pub segments: Vec<Vec<ProofIssue>>,
}

/// Lascia cadere i dizionari letti se quello di `lang`, che il motore ricorda
/// come mancante, adesso sta sulla macchina: la domanda dopo lo legge. `true`
/// se c'è qualcosa di nuovo da leggere.
///
/// Un file si prova una volta sola: uno guasto, o senza parole, resta mancante
/// e non deve far rileggere i dizionari a ogni domanda.
fn arrived(lang: ProofLang) -> bool {
    static TRIED: Mutex<Vec<PathBuf>> = Mutex::new(Vec::new());
    let found = wordcraft_proof::installed_dictionaries()
        .into_iter()
        .find_map(|(each, path)| path.filter(|_| each == lang));
    let Some(path) = found else {
        return false;
    };
    let mut tried = TRIED.lock().unwrap_or_else(PoisonError::into_inner);
    if tried.contains(&path) {
        return false;
    }
    tried.push(path);
    wordcraft_proof::release_dictionaries();
    true
}

impl ProofIndex {
    /// Cosa si può fare in `lang` adesso. Un dizionario installato dopo la
    /// prima domanda si legge senza riavviare.
    fn support(&self, lang: ProofLang) -> LanguageSupport {
        let support = self.support_as_loaded(lang);
        if self.dictionaries == Dictionaries::Machine
            && support.missing_dictionary.is_some()
            && arrived(lang)
        {
            return self.support_as_loaded(lang);
        }
        support
    }

    fn support_as_loaded(&self, lang: ProofLang) -> LanguageSupport {
        let code = lang.code();
        let hunspell = |installed: fn() -> bool, name: &'static str| {
            let spelling = self.dictionaries == Dictionaries::Machine && installed();
            (spelling, (!spelling).then_some(name))
        };
        let (spelling, missing_dictionary) = match lang {
            // Le grafie dell'inglese usano lo stesso elenco di parole.
            ProofLang::En | ProofLang::EnGb | ProofLang::EnAu | ProofLang::EnCa => (true, None),
            ProofLang::It => hunspell(wordcraft_proof::it::has_dictionary, "it_IT"),
            ProofLang::Pt => hunspell(wordcraft_proof::pt::has_dictionary, "pt_BR"),
            ProofLang::Pl => hunspell(wordcraft_proof::pl::has_dictionary, "pl_PL"),
            ProofLang::Cs => hunspell(wordcraft_proof::cs::has_dictionary, "cs_CZ"),
            ProofLang::Hr => hunspell(wordcraft_proof::hr::has_dictionary, "hr_HR"),
            ProofLang::Ru => hunspell(wordcraft_proof::ru::has_dictionary, "ru_RU"),
            ProofLang::Tr => hunspell(wordcraft_proof::tr::has_dictionary, "tr_TR"),
            ProofLang::Id => hunspell(wordcraft_proof::id::has_dictionary, "id_ID"),
            // Gujarati e hindi (nuovi in WordCraft 0.21): come le altre, col
            // dizionario Hunspell installato sulla macchina.
            ProofLang::Gu => hunspell(wordcraft_proof::gu::has_dictionary, "gu_IN"),
            ProofLang::Hi => hunspell(wordcraft_proof::hi::has_dictionary, "hi_IN"),
            // Lo spagnolo ha un dizionario per variante, e ripiega sugli altri.
            ProofLang::Es | ProofLang::EsMx | ProofLang::Es419 | ProofLang::EsUy => {
                let spelling = self.dictionaries == Dictionaries::Machine
                    && wordcraft_proof::es::has_dictionary(lang);
                let name = match lang {
                    ProofLang::EsMx => "es_MX",
                    ProofLang::Es419 => "es_419",
                    ProofLang::EsUy => "es_UY",
                    _ => "es_ES",
                };
                (spelling, (!spelling).then_some(name))
            }
            // I pacchetti di lingua di WordCraft non sono in Fub.
            ProofLang::Bg | ProofLang::De | ProofLang::Pack(_) | ProofLang::Other => (false, None),
        };
        // `is_proofed` di una lingua dei pacchetti (e del tedesco e del bulgaro)
        // cerca il suo dizionario sul disco: per Fub non ha strumenti.
        let grammar = match lang {
            ProofLang::Bg | ProofLang::De | ProofLang::Pack(_) | ProofLang::Other => false,
            _ => lang.is_proofed(),
        };
        LanguageSupport {
            code,
            spelling,
            grammar,
            missing_dictionary,
        }
    }

    /// I problemi di ogni segmento, in `language`. `list_items` sono gli
    /// indici dei segmenti che sono voci d'elenco: la regola della maiuscola
    /// sulla prima parola non vale per loro (le frasi dopo la prima sì).
    ///
    /// Una lingua che il motore non corregge (`fr`, `ja`) non produce segni:
    /// è il comportamento di Word senza gli strumenti di quella lingua, e non
    /// segna come errore inglese ogni parola francese.
    pub fn check(
        &self,
        language: &str,
        options: CheckOptions,
        words: &[String],
        segments: &[String],
        list_items: &[usize],
    ) -> Result<CheckResult, PluginError> {
        if segments.len() > MAX_SEGMENTS {
            return Err(over(E_SEGMENTS, MAX_SEGMENTS));
        }
        if let Some(index) = list_items.iter().find(|&&i| i >= segments.len()) {
            return Err(bad_query(&format!(
                "list item {index} out of {} segments",
                segments.len()
            )));
        }
        let mut listed = vec![false; segments.len()];
        for &index in list_items {
            listed[index] = true;
        }
        let mut total = 0usize;
        for segment in segments {
            if segment.len() > MAX_SEGMENT_BYTES {
                return Err(over(E_SEGMENT_BYTES, MAX_SEGMENT_BYTES));
            }
            total += segment.len();
        }
        if total > MAX_TEXT_BYTES {
            return Err(over(E_TEXT_BYTES, MAX_TEXT_BYTES));
        }
        if words.len() > MAX_WORDS {
            return Err(over(E_WORDS, MAX_WORDS));
        }
        let personal: HashSet<String> = words
            .iter()
            .filter_map(|w| wordcraft_proof::custom_word(w))
            .collect();

        let lang = language_of(language)?;
        let support = self.support(lang);
        let opts = Options {
            ignore_uppercase: options.ignore_uppercase,
            ignore_numbers: options.ignore_numbers,
            ignore_internet: options.ignore_internet,
        };
        let mut suggested = 0usize;
        let mut out = Vec::with_capacity(segments.len());
        for (segment, &list_item) in segments.iter().zip(&listed) {
            let issues = if !support.grammar {
                Vec::new()
            } else if support.spelling {
                wordcraft_proof::check_text_with(
                    segment,
                    &[(0..segment.len(), lang)],
                    &opts,
                    options.grammar,
                    list_item,
                )
            } else if options.grammar {
                // Senza dizionario non si chiama l'ortografia: oltre a non
                // servire, cercherebbe il dizionario sul disco. Il motore non
                // espone le regole grammaticali con l'eccezione della voce
                // d'elenco, che `check_text_with` passa: la si applica qui.
                let mut found = wordcraft_proof::check_grammar_in(segment, lang);
                if list_item {
                    found.retain(|issue| !first_word_capital(segment, issue));
                }
                found
            } else {
                Vec::new()
            };
            let mut kept = Vec::with_capacity(issues.len());
            for issue in issues {
                let Some(text) = segment.get(issue.start..issue.end) else {
                    continue;
                };
                if touches_placeholder(segment, issue.start, text) {
                    continue;
                }
                let kind = match issue.kind {
                    IssueKind::Spelling => ProofIssueKind::Spelling,
                    IssueKind::Grammar => ProofIssueKind::Grammar,
                };
                let mut suggestions = issue.suggestions;
                if kind == ProofIssueKind::Spelling {
                    if wordcraft_proof::custom_word(text).is_some_and(|w| personal.contains(&w)) {
                        continue;
                    }
                    if suggested < MAX_SUGGESTED_WORDS {
                        suggested += 1;
                        suggestions = wordcraft_proof::suggest_in(text, MAX_SUGGESTIONS, lang);
                    }
                }
                suggestions.truncate(MAX_SUGGESTIONS);
                kept.push(ProofIssue {
                    start: issue.start,
                    end: issue.end,
                    kind,
                    message: issue.message,
                    suggestions,
                });
            }
            out.push(kept);
        }
        if support.spelling {
            // L'ortografia può aver letto un dizionario: il budget guarda se
            // la memoria sta ancora sotto il tetto.
            dictionaries().used();
            Servizi::processo().memoria().rispetta();
        }
        Ok(CheckResult {
            language: support,
            segments: out,
        })
    }

    /// Le lingue dell'impostazione, con ciò che si può fare in ognuna adesso.
    pub fn languages(&self) -> Vec<LanguageSupport> {
        LANGUAGES
            .iter()
            .map(|(_, lang)| self.support(*lang))
            .collect()
    }
}

/// La lingua che l'utente ha scelto per la prosa in [`LANGUAGE_KEY`], o
/// `None` se segue l'interfaccia («Come l'interfaccia», il default), se la
/// chiave non è dichiarata (il correttore non è montato) o se il valore non è
/// una delle lingue dell'impostazione.
///
/// È la regola che serve a chi fa nascere un documento con una lingua sua
/// (un `.docx` nuovo, UX-4804): la lingua del correttore, se l'utente ne ha
/// scelta una, prima di quella dell'interfaccia. Sta qui perché la chiave e
/// le sue lingue sono di questo componente.
pub fn chosen_language<H: SettingsRead + ?Sized>(host: &H) -> Option<&'static str> {
    match host.setting(LANGUAGE_KEY).ok()? {
        SettingValue::Text(code) => LANGUAGES
            .iter()
            .map(|(known, _)| *known)
            .find(|known| *known == code),
        _ => None,
    }
}

/// Una richiesta oltre un limite: il messaggio dice quale.
fn over(key: &str, max: usize) -> PluginError {
    let max = i64::try_from(max).unwrap_or(i64::MAX);
    PluginError::BadArgs(Text::message(key, vec![Arg::int(MAX, max)]))
}

/// Una query che non ha la forma chiusa della route. Il dettaglio resta in
/// inglese come gli errori di serde da cui viene: lo legge chi scrive la
/// shell, non chi scrive il testo.
fn bad_query(detail: &str) -> PluginError {
    PluginError::BadArgs(Text::message(E_QUERY, vec![Arg::text(DETAIL, detail)]))
}

/// La lingua di un tag BCP 47 (`it-IT`, `en`), o un errore se il tag non ha
/// la forma di un tag.
fn language_of(tag: &str) -> Result<ProofLang, PluginError> {
    let normalized = wordcraft_proof::lang::normalize_tag(tag).ok_or_else(|| {
        PluginError::BadArgs(Text::message(E_LANGUAGE, vec![Arg::text(TAG, tag)]))
    })?;
    Ok(match ProofLang::from_tag(Some(&normalized)) {
        // WordCraft 0.19 dà al portoghese europeo un pacchetto suo (`pt-pt`),
        // che Fub non porta: resta il portoghese, con le sue regole e il
        // dizionario `pt_BR` della macchina, come prima della 0.19.
        // I pacchetti hanno il nome in minuscolo (`PackLocale::as_str`).
        ProofLang::Pack(pack) if pack.as_str() == "pt-pt" => ProofLang::Pt,
        lang => lang,
    })
}

fn to_value<T: Serialize>(value: &T) -> Result<IndexResult, PluginError> {
    serde_json::to_value(value)
        .map(IndexResult::Custom)
        .map_err(|error| PluginError::Internal(error.to_string().into()))
}

impl IndexProvider for ProofIndex {
    fn routes(&self) -> Vec<QueryRoute> {
        vec![QueryRoute::Query(QueryKind::Custom(PROOF_ID.into()))]
    }

    fn activate(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn on_documents_indexed(&mut self, _: &[DocumentModel]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn on_documents_removed(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn reconcile(&mut self, _: &[DocId]) -> Vec<IndexLoss> {
        Vec::new()
    }

    fn flush(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    fn close(&mut self, _: &mut dyn HostApi) -> Result<(), PluginError> {
        Ok(())
    }

    /// Il correttore riceve il testo da controllare con la domanda, non dalle
    /// note consegnate: non tiene niente per documento.
    fn up_to_date(&self, entries: &[VaultEntry]) -> Vec<DocId> {
        // Niente può restare indietro in chi non tiene niente: ogni documento
        // mostrato, e solo quelli (conformità di `up_to_date`). Un indice che
        // tenesse stato per documento risponderebbe come `ReminderIndex`.
        entries
            .iter()
            .filter(|entry| entry.kind == fub_abi::traits::EntryKind::Document)
            .map(|entry| entry.id.clone())
            .collect()
    }

    fn query(&self, request: IndexQuery) -> Result<IndexResult, PluginError> {
        let IndexQuery::Custom { ns, query } = request else {
            return Err(bad_query("not a custom query"));
        };
        if ns != PROOF_ID {
            return Err(bad_query(&format!("namespace `{ns}`")));
        }
        let query =
            ProofQuery::deserialize(&query).map_err(|error| bad_query(&error.to_string()))?;
        match query {
            ProofQuery::Languages { version: 1 } => to_value(&self.languages()),
            ProofQuery::Check {
                version: 1,
                language,
                options,
                words,
                segments,
                list_items,
            } => to_value(&self.check(&language, options, &words, &segments, &list_items)?),
            ProofQuery::Languages { .. } | ProofQuery::Check { .. } => {
                Err(bad_query("unsupported version"))
            }
        }
    }
}

/// Se `stored` è la parola `word` già normalizzata: la regola di identità è
/// quella del motore (`custom_word`), non una seconda scritta qui.
fn same_word(stored: &str, word: &str) -> bool {
    wordcraft_proof::custom_word(stored).as_deref() == Some(word)
}

/// I comandi del dizionario personale.
pub struct ProofCommands;

impl CommandProvider for ProofCommands {
    fn commands(&self) -> Vec<CommandSpec> {
        [WORD_ADD, WORD_REMOVE]
            .into_iter()
            .map(|id| {
                CommandSpec::new(id, Text::key(format!("{id}.title")))
                    .describing(Text::key(format!("{id}.desc")))
                    .with_param(
                        ParamSpec::new(
                            WORD,
                            Text::key(format!("{id}.word.title")),
                            ParamKind::Text,
                        )
                        .describing(Text::key(format!("{id}.word.desc")))
                        .required(),
                    )
                    .with_scope(CommandScope::writing(CommandReach::Settings))
            })
            .collect()
    }

    fn invoke(
        &self,
        command: &str,
        args: serde_json::Value,
        mode: InvokeMode,
        host: &mut dyn HostApi,
    ) -> Result<CommandOutcome, PluginError> {
        let add = match command {
            WORD_ADD => true,
            WORD_REMOVE => false,
            other => return Err(PluginError::UnknownCommand(other.to_string().into())),
        };
        let raw = Args::new(&args).text(WORD).unwrap_or("");
        let word = wordcraft_proof::custom_word(raw).ok_or_else(|| {
            PluginError::BadArgs(Text::message(E_WORD, vec![Arg::text(WORD, raw)]))
        })?;
        let mut words = match host.setting(WORDS_KEY)? {
            SettingValue::List(words) => words,
            _ => {
                return Err(PluginError::Internal(Text::key(E_WORDS_SHAPE)));
            }
        };
        let present = words.iter().any(|w| same_word(w, &word));
        let changed = if add {
            if !present && words.len() >= MAX_WORDS {
                return Err(over(E_WORDS, MAX_WORDS));
            }
            !present
        } else {
            present
        };
        let summary = Text::message(
            match (add, changed) {
                (true, true) => P_ADDED,
                (true, false) => P_ALREADY,
                (false, true) => P_REMOVED,
                (false, false) => P_ABSENT,
            },
            vec![Arg::text(WORD, word.clone())],
        );
        if mode.is_dry_run() || !changed {
            return Ok(CommandOutcome::notify(summary));
        }
        if add {
            words.push(word);
            words.sort();
        } else {
            words.retain(|w| !same_word(w, &word));
        }
        host.set_setting(WORDS_KEY, SettingValue::List(words))?;
        Ok(CommandOutcome::notify(summary))
    }
}

const WORD: &str = "word";
const TAG: &str = "tag";
const MAX: &str = "max";
const DETAIL: &str = "detail";
const E_WORD: &str = "proof.word.invalid";
const E_SEGMENTS: &str = "proof.error.segments";
const E_SEGMENT_BYTES: &str = "proof.error.segment-bytes";
const E_TEXT_BYTES: &str = "proof.error.text-bytes";
const E_WORDS: &str = "proof.error.words";
const E_LANGUAGE: &str = "proof.error.language";
const E_QUERY: &str = "proof.error.query";
const E_WORDS_SHAPE: &str = "proof.error.words-shape";
const P_ADDED: &str = "proof.word.added";
const P_ALREADY: &str = "proof.word.already";
const P_REMOVED: &str = "proof.word.removed";
const P_ABSENT: &str = "proof.word.absent";
const S_GROUP: &str = "proof.settings.group";

/// Le impostazioni del correttore.
pub fn settings() -> Vec<SettingSpec> {
    let mut options = vec![UiOption::new(
        LANGUAGE_AUTO,
        Text::key("proof.language.auto"),
    )];
    options.extend(
        LANGUAGES
            .iter()
            .map(|(code, _)| UiOption::new(*code, Text::key(format!("proof.language.{code}")))),
    );
    vec![
        SettingSpec::new(
            LANGUAGE_KEY,
            Text::key("proof.language.title"),
            SettingKind::Choice {
                default: LANGUAGE_AUTO.into(),
                options,
            },
        )
        .describing(Text::key("proof.language.desc"))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::toggle(GRAMMAR_KEY, Text::key("proof.grammar.title"), true)
            .describing(Text::key("proof.grammar.desc"))
            .grouped(Text::key(S_GROUP)),
        SettingSpec::toggle(
            IGNORE_UPPERCASE_KEY,
            Text::key("proof.ignore-uppercase.title"),
            true,
        )
        .describing(Text::key("proof.ignore-uppercase.desc"))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::toggle(
            IGNORE_NUMBERS_KEY,
            Text::key("proof.ignore-numbers.title"),
            true,
        )
        .describing(Text::key("proof.ignore-numbers.desc"))
        .grouped(Text::key(S_GROUP)),
        SettingSpec::new(
            WORDS_KEY,
            Text::key("proof.words.title"),
            SettingKind::List {
                default: Vec::new(),
            },
        )
        .describing(Text::key("proof.words.desc"))
        .grouped(Text::key(S_GROUP))
        .program_writable(),
    ]
}

/// Le stringhe del componente.
pub fn catalog() -> Vec<StringCatalog> {
    vec![
        StringCatalog::new("it")
            .with(S_GROUP, "Correttore")
            .with("proof.language.title", "Lingua del testo")
            .with(
                "proof.language.desc",
                "La lingua in cui si controlla la prosa quando il documento non ne \
                 dichiara una (`lang` nel frontmatter). «Come l'interfaccia» segue la \
                 lingua di Fub.",
            )
            .with("proof.language.auto", "Come l'interfaccia")
            .with("proof.language.it", "Italiano")
            .with("proof.language.en", "Inglese")
            .with("proof.language.pt", "Portoghese")
            .with("proof.language.pl", "Polacco")
            .with("proof.language.cs", "Ceco")
            .with("proof.language.hr", "Croato")
            .with("proof.language.ru", "Russo")
            .with("proof.language.tr", "Turco")
            .with("proof.grammar.title", "Regole grammaticali")
            .with(
                "proof.grammar.desc",
                "Oltre all'ortografia segnala parole ripetute, spazi doppi, \
                 punteggiatura e le confusioni più comuni della lingua.",
            )
            .with(
                "proof.ignore-uppercase.title",
                "Ignora le parole in maiuscolo",
            )
            .with(
                "proof.ignore-uppercase.desc",
                "Sigle come RAI o NASA contano come corrette.",
            )
            .with("proof.ignore-numbers.title", "Ignora le parole con cifre")
            .with(
                "proof.ignore-numbers.desc",
                "Parole come mp3 o B2B contano come corrette.",
            )
            .with("proof.words.title", "Dizionario personale")
            .with(
                "proof.words.desc",
                "Le parole che il correttore accetta in ogni lingua di questo vault. \
                 Si aggiungono da «Aggiungi al dizionario» sulla parola segnata.",
            )
            .with("proof.word.add.title", "Aggiungi al dizionario")
            .with(
                "proof.word.add.desc",
                "Aggiunge una parola al dizionario personale del vault.",
            )
            .with("proof.word.add.word.title", "Parola")
            .with("proof.word.add.word.desc", "La parola da accettare.")
            .with("proof.word.remove.title", "Togli dal dizionario")
            .with(
                "proof.word.remove.desc",
                "Toglie una parola dal dizionario personale del vault.",
            )
            .with("proof.word.remove.word.title", "Parola")
            .with(
                "proof.word.remove.word.desc",
                "La parola da non accettare più.",
            )
            .with(
                E_WORD,
                "«{word}» non è una parola sola di al massimo 64 caratteri.",
            )
            .with(P_ADDED, "«{word}» aggiunta al dizionario")
            .with(P_ALREADY, "«{word}» è già nel dizionario")
            .with(P_REMOVED, "«{word}» tolta dal dizionario")
            .with(P_ABSENT, "«{word}» non è nel dizionario")
            .with(E_SEGMENTS, "Il testo da correggere supera {max} segmenti.")
            .with(
                E_SEGMENT_BYTES,
                "Un paragrafo da correggere supera {max} byte.",
            )
            .with(E_TEXT_BYTES, "Il testo da correggere supera {max} byte.")
            .with(E_WORDS, "Il dizionario personale ha già {max} parole.")
            .with(E_LANGUAGE, "«{tag}» non è un codice di lingua.")
            .with(E_QUERY, "Richiesta al correttore non valida: {detail}.")
            .with(
                E_WORDS_SHAPE,
                "Il dizionario personale non è un elenco di parole.",
            ),
        StringCatalog::new("en")
            .with(S_GROUP, "Proofing")
            .with("proof.language.title", "Text language")
            .with(
                "proof.language.desc",
                "The language prose is checked in when the document does not declare \
                 one (`lang` in the frontmatter). \"Like the interface\" follows Fub's \
                 language.",
            )
            .with("proof.language.auto", "Like the interface")
            .with("proof.language.it", "Italian")
            .with("proof.language.en", "English")
            .with("proof.language.pt", "Portuguese")
            .with("proof.language.pl", "Polish")
            .with("proof.language.cs", "Czech")
            .with("proof.language.hr", "Croatian")
            .with("proof.language.ru", "Russian")
            .with("proof.language.tr", "Turkish")
            .with("proof.grammar.title", "Grammar rules")
            .with(
                "proof.grammar.desc",
                "Besides spelling, flags repeated words, double spaces, punctuation and \
                 the language's most common confusions.",
            )
            .with("proof.ignore-uppercase.title", "Ignore words in capitals")
            .with(
                "proof.ignore-uppercase.desc",
                "Acronyms such as NASA count as correct.",
            )
            .with("proof.ignore-numbers.title", "Ignore words with digits")
            .with(
                "proof.ignore-numbers.desc",
                "Words such as mp3 or B2B count as correct.",
            )
            .with("proof.words.title", "Personal dictionary")
            .with(
                "proof.words.desc",
                "Words the checker accepts in every language of this vault. Add them \
                 with \"Add to dictionary\" on a flagged word.",
            )
            .with("proof.word.add.title", "Add to dictionary")
            .with(
                "proof.word.add.desc",
                "Adds a word to the vault's personal dictionary.",
            )
            .with("proof.word.add.word.title", "Word")
            .with("proof.word.add.word.desc", "The word to accept.")
            .with("proof.word.remove.title", "Remove from dictionary")
            .with(
                "proof.word.remove.desc",
                "Removes a word from the vault's personal dictionary.",
            )
            .with("proof.word.remove.word.title", "Word")
            .with("proof.word.remove.word.desc", "The word to stop accepting.")
            .with(
                E_WORD,
                "\"{word}\" is not a single word of at most 64 characters.",
            )
            .with(P_ADDED, "\"{word}\" added to the dictionary")
            .with(P_ALREADY, "\"{word}\" is already in the dictionary")
            .with(P_REMOVED, "\"{word}\" removed from the dictionary")
            .with(P_ABSENT, "\"{word}\" is not in the dictionary")
            .with(E_SEGMENTS, "The text to check exceeds {max} segments.")
            .with(E_SEGMENT_BYTES, "A paragraph to check exceeds {max} bytes.")
            .with(E_TEXT_BYTES, "The text to check exceeds {max} bytes.")
            .with(
                E_WORDS,
                "The personal dictionary already holds {max} words.",
            )
            .with(E_LANGUAGE, "\"{tag}\" is not a language code.")
            .with(E_QUERY, "Invalid proofing request: {detail}.")
            .with(
                E_WORDS_SHAPE,
                "The personal dictionary is not a list of words.",
            ),
    ]
}

/// Il segnaposto con cui la shell sostituisce ciò che non è prosa (un
/// wikilink, un tag, il codice in linea). Il motore non lo conosce e lo legge
/// come spazio: una parola minuscola dopo `[[Nota]]` gli pare un inizio di
/// frase. Un rilievo che contiene il segnaposto, o che lo segue con solo spazi
/// in mezzo, parla di un pezzo che il motore non ha visto, e si scarta.
pub const PLACEHOLDER: char = '\u{FFFC}';

/// Se `issue` è la regola «maiuscola a inizio frase» sulla prima parola del
/// segmento: un rilievo di grammatica sulla prima parola, prima di cui non c'è
/// né una lettera né una cifra, che propone soltanto la stessa parola con la
/// prima lettera maiuscola. È ciò che ogni lingua del motore segnala quando
/// `capital_first` è vero e non segnala quando è falso (`grammar_in`, privata
/// in `wordcraft-proof`); il test `list_items_match_the_engine_rule` lo tiene
/// uguale a `check_text_with` con `list_item`.
fn first_word_capital(segment: &str, issue: &wordcraft_proof::Issue) -> bool {
    if issue.kind != IssueKind::Grammar {
        return false;
    }
    let (Some(before), Some(word)) = (
        segment.get(..issue.start),
        segment.get(issue.start..issue.end),
    ) else {
        return false;
    };
    if before.chars().any(char::is_alphanumeric) {
        return false;
    }
    let [fixed] = issue.suggestions.as_slice() else {
        return false;
    };
    let mut written = word.chars();
    let mut proposed = fixed.chars();
    match (written.next(), proposed.next()) {
        (Some(w), Some(f)) => w.is_lowercase() && f.is_uppercase() && written.eq(proposed),
        _ => false,
    }
}

fn touches_placeholder(segment: &str, start: usize, text: &str) -> bool {
    text.contains(PLACEHOLDER)
        || segment
            .get(..start)
            .is_some_and(|before| before.trim_end().ends_with(PLACEHOLDER))
}

#[cfg(test)]
mod tests {
    use super::*;
    use fub_sdk::testing::MemoryHost;
    use serde_json::json;

    fn check(index: &ProofIndex, language: &str, segments: &[&str]) -> CheckResult {
        let segments: Vec<String> = segments.iter().map(|s| s.to_string()).collect();
        index
            .check(language, CheckOptions::default(), &[], &segments, &[])
            .unwrap()
    }

    fn spans<'a>(segment: &'a str, issues: &[ProofIssue]) -> Vec<&'a str> {
        issues.iter().map(|i| &segment[i.start..i.end]).collect()
    }

    /// La regione dell'etichetta sceglie la grafia dell'inglese: `en-GB`
    /// accetta `colour` e segna `color`, `en-US` il contrario.
    #[test]
    fn english_spelling_follows_the_region_of_the_tag() {
        let index = ProofIndex::bundled_only();
        let segment = "The colour and the color.";
        let british = check(&index, "en-GB", &[segment]);
        assert!(british.language.spelling);
        assert_eq!(british.language.code, "en");
        assert_eq!(spans(segment, &british.segments[0]), ["color"]);
        let american = check(&index, "en-US", &[segment]);
        assert_eq!(spans(segment, &american.segments[0]), ["colour"]);
    }

    #[test]
    fn english_misspellings_come_with_byte_ranges_and_suggestions() {
        let index = ProofIndex::bundled_only();
        let segment = "The café: this sentense is wrong.";
        let result = check(&index, "en-US", &[segment]);
        assert!(result.language.spelling);
        let issues = &result.segments[0];
        // Dalla 0.19 di WordCraft «café» non è nelle liste inglesi (né in
        // Moby né in SCOWL, che ha «cafe»): è segnato anche lui.
        assert_eq!(spans(segment, issues), ["café", "sentense"]);
        // Gli offset sono byte UTF-8: «é», prima della parola, ne vale due.
        assert_eq!(issues[1].start, "The café: this ".len());
        assert_eq!(issues[1].kind, ProofIssueKind::Spelling);
        assert!(issues[1].suggestions.iter().any(|s| s == "sentence"));
    }

    #[test]
    fn european_portuguese_is_portuguese() {
        let index = ProofIndex::bundled_only();
        for tag in ["pt-PT", "pt_PT", "pt-BR", "pt"] {
            let result = check(&index, tag, &["Uma frase."]);
            assert_eq!(result.language.code, "pt", "{tag}");
            assert!(result.language.grammar, "{tag}");
            assert_eq!(result.language.missing_dictionary, Some("pt_BR"), "{tag}");
        }
    }

    #[test]
    fn personal_words_are_correct_whatever_their_case() {
        let index = ProofIndex::bundled_only();
        let segments = vec!["Fubvault is here".to_string()];
        let words = vec!["fubvault".to_string()];
        let result = index
            .check("en", CheckOptions::default(), &words, &segments, &[])
            .unwrap();
        assert!(result.segments[0].is_empty(), "{:?}", result.segments[0]);
        let result = check(&index, "en", &["Fubvault is here"]);
        assert_eq!(spans("Fubvault is here", &result.segments[0]), ["Fubvault"]);
    }

    #[test]
    fn italian_without_a_dictionary_keeps_the_grammar_and_names_what_is_missing() {
        let index = ProofIndex::bundled_only();
        let segment = "Ne voglio un pò, qual'è il problema?";
        let result = check(&index, "it-IT", &[segment]);
        assert!(!result.language.spelling);
        assert!(result.language.grammar);
        assert_eq!(result.language.missing_dictionary, Some("it_IT"));
        let issues = &result.segments[0];
        assert!(issues.iter().all(|i| i.kind == ProofIssueKind::Grammar));
        let found = spans(segment, issues);
        assert!(found.iter().any(|s| s.contains("pò")), "{found:?}");
        assert!(found.iter().any(|s| s.contains("qual'è")), "{found:?}");
    }

    /// L'indonesiano non è fra le scelte dell'impostazione, ma una nota che lo
    /// dichiara si corregge: con le sue regole e, senza `id_ID`, senza
    /// ortografia.
    #[test]
    fn indonesian_without_a_dictionary_keeps_the_grammar_and_names_what_is_missing() {
        let index = ProofIndex::bundled_only();
        let segment = "Anak anak ,  sekolah.";
        let result = check(&index, "id-ID", &[segment]);
        assert_eq!(result.language.code, "id");
        assert!(!result.language.spelling);
        assert!(result.language.grammar);
        assert_eq!(result.language.missing_dictionary, Some("id_ID"));
        let issues = &result.segments[0];
        assert!(!issues.is_empty());
        assert!(issues.iter().all(|i| i.kind == ProofIssueKind::Grammar));
    }

    #[test]
    fn grammar_can_be_turned_off() {
        let index = ProofIndex::bundled_only();
        let segments = vec!["the the cat".to_string()];
        let options = CheckOptions {
            grammar: false,
            ..CheckOptions::default()
        };
        let result = index.check("en", options, &[], &segments, &[]).unwrap();
        assert!(result.segments[0].is_empty());
        let result = check(&index, "en", &["the the cat"]);
        assert_eq!(result.segments[0][0].kind, ProofIssueKind::Grammar);
    }

    #[test]
    fn a_language_without_tools_gets_no_marks() {
        let index = ProofIndex::bundled_only();
        let result = check(&index, "fr-FR", &["Ceci n'est pas une pipe, tres bien"]);
        assert!(!result.language.grammar && !result.language.spelling);
        assert_eq!(result.language.missing_dictionary, None);
        assert!(result.segments[0].is_empty());
    }

    /// La shell mette U+FFFC al posto di ciò che non è prosa (un wikilink, un
    /// tag): non deve diventare una parola, uno spazio doppio o una maiuscola
    /// mancante.
    #[test]
    fn the_object_placeholder_is_not_prose() {
        let index = ProofIndex::bundled_only();
        for (language, segment) in [
            ("en", "See \u{FFFC} for the details."),
            ("en", "Done. \u{FFFC} is next."),
            ("it", "Vedi \u{FFFC} per i dettagli."),
            ("it", "Fatto. \u{FFFC} viene dopo."),
        ] {
            let result = check(&index, language, &[segment]);
            assert!(
                result.segments[0].is_empty(),
                "{segment}: {:?}",
                result.segments[0]
            );
        }
    }

    /// Una voce d'elenco è spesso un frammento: «primo punto» non chiede la
    /// maiuscola. Un paragrafo che non è una voce la chiede come prima.
    #[test]
    fn a_list_item_may_start_in_lower_case() {
        let index = ProofIndex::bundled_only();
        let segments: Vec<String> = ["primo punto", "attività da fare", "primo punto"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        // L'italiano senza dizionario: la strada delle sole regole.
        let result = index
            .check("it", CheckOptions::default(), &[], &segments, &[0, 1])
            .unwrap();
        assert!(result.segments[0].is_empty(), "{:?}", result.segments[0]);
        assert!(result.segments[1].is_empty(), "{:?}", result.segments[1]);
        assert_eq!(spans(&segments[2], &result.segments[2]), ["primo"]);
        // L'inglese, col dizionario: la strada di `check_text_with`.
        let english: Vec<String> = ["first item", "first item"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        let result = index
            .check("en", CheckOptions::default(), &[], &english, &[0])
            .unwrap();
        assert!(result.segments[0].is_empty(), "{:?}", result.segments[0]);
        assert_eq!(spans(&english[1], &result.segments[1]), ["first"]);
    }

    /// Senza dizionario la regola della voce d'elenco si applica qui: deve
    /// togliere esattamente ciò che il motore toglie con `list_item`, in ogni
    /// lingua, e nient'altro.
    #[test]
    fn list_items_match_the_engine_rule() {
        let samples = [
            "primo punto",
            "  «primo» punto, poi",
            "uno. due tre",
            "un pò di più",
            "the the cat. and more",
            "ıstanbul güzel. izmir de",
            "istanbul",
            "яблоки и груши. потом",
            "první bod",
            "anak anak sekolah",
            "\u{FFFC} dopo",
            "Già maiuscola. bene",
            "",
        ];
        let grammar = |issues: Vec<wordcraft_proof::Issue>| {
            let mut kept: Vec<_> = issues
                .into_iter()
                .filter(|i| i.kind == IssueKind::Grammar)
                .map(|i| (i.start, i.end, i.message, i.suggestions))
                .collect();
            kept.sort();
            kept
        };
        let languages = LANGUAGES
            .iter()
            .map(|(_, lang)| *lang)
            .chain([ProofLang::Id, ProofLang::EnGb]);
        for lang in languages {
            for text in samples {
                let mut ours = wordcraft_proof::check_grammar_in(text, lang);
                ours.retain(|issue| !first_word_capital(text, issue));
                let engine = wordcraft_proof::check_text_with(
                    text,
                    &[(0..text.len(), lang)],
                    &Options::default(),
                    true,
                    true,
                );
                assert_eq!(grammar(ours), grammar(engine), "{lang:?}: {text:?}");
            }
        }
    }

    #[test]
    fn a_list_item_out_of_range_is_refused() {
        let index = ProofIndex::bundled_only();
        let ask = |list_items: serde_json::Value| {
            index.query(IndexQuery::Custom {
                ns: PROOF_ID.into(),
                query: json!({
                    "op": "check", "version": 1, "language": "it",
                    "segments": ["primo"], "list_items": list_items,
                }),
            })
        };
        let error = ask(json!([1])).unwrap_err();
        assert!(matches!(error, PluginError::BadArgs(_)), "{error:?}");
        let Ok(IndexResult::Custom(value)) = ask(json!([0])) else {
            panic!("non è una risposta custom");
        };
        assert_eq!(value["segments"][0], json!([]));
    }

    #[test]
    fn segments_are_answered_in_order() {
        let index = ProofIndex::bundled_only();
        let result = check(&index, "en", &["All good.", "", "A speling"]);
        assert_eq!(result.segments.len(), 3);
        assert!(result.segments[0].is_empty() && result.segments[1].is_empty());
        assert_eq!(spans("A speling", &result.segments[2]), ["speling"]);
    }

    #[test]
    fn suggestions_are_bounded_per_request() {
        let index = ProofIndex::bundled_only();
        // Parole distinte: la stessa ripetuta sarebbe anche un errore di grammatica.
        let text: Vec<String> = (0..MAX_SUGGESTED_WORDS + 5)
            .map(|i| {
                format!(
                    "Qwz{}{}",
                    (b'a' + (i / 26) as u8) as char,
                    (b'a' + (i % 26) as u8) as char
                )
            })
            .collect();
        let text = text.join(" ");
        let result = check(&index, "en", &[&text]);
        let issues = &result.segments[0];
        assert_eq!(issues.len(), MAX_SUGGESTED_WORDS + 5);
        assert!(issues.iter().all(|i| i.kind == ProofIssueKind::Spelling));
        assert!(issues
            .iter()
            .all(|i| i.suggestions.len() <= MAX_SUGGESTIONS));
        assert!(issues[MAX_SUGGESTED_WORDS..]
            .iter()
            .all(|i| i.suggestions.is_empty()));
    }

    #[test]
    fn requests_beyond_the_limits_are_refused_whole() {
        let index = ProofIndex::bundled_only();
        let many = vec![String::new(); MAX_SEGMENTS + 1];
        let big = vec!["a".repeat(MAX_SEGMENT_BYTES + 1)];
        let total = vec!["a".repeat(MAX_SEGMENT_BYTES); MAX_TEXT_BYTES / MAX_SEGMENT_BYTES + 1];
        let words = vec!["x".to_string(); MAX_WORDS + 1];
        let opts = CheckOptions::default();
        for result in [
            index.check("en", opts, &[], &many, &[]),
            index.check("en", opts, &[], &big, &[]),
            index.check("en", opts, &[], &total, &[]),
            index.check("en", opts, &words, &[], &[]),
            index.check("not a tag!", opts, &[], &[], &[]),
        ] {
            assert!(matches!(result, Err(PluginError::BadArgs(_))), "{result:?}");
        }
    }

    fn query(index: &ProofIndex, query: serde_json::Value) -> Result<IndexResult, PluginError> {
        index.query(IndexQuery::Custom {
            ns: PROOF_ID.into(),
            query,
        })
    }

    #[test]
    fn the_route_answers_the_closed_versioned_shape() {
        let index = ProofIndex::bundled_only();
        let Ok(IndexResult::Custom(value)) = query(
            &index,
            json!({"op": "check", "version": 1, "language": "en", "segments": ["A speling"]}),
        ) else {
            panic!("check must answer");
        };
        assert_eq!(value["segments"][0][0]["kind"], "spelling");
        assert_eq!(value["segments"][0][0]["start"], 2);
        assert_eq!(value["language"]["code"], "en");

        let Ok(IndexResult::Custom(value)) =
            query(&index, json!({"op": "languages", "version": 1}))
        else {
            panic!("languages must answer");
        };
        let codes: Vec<&str> = value
            .as_array()
            .unwrap()
            .iter()
            .map(|l| l["code"].as_str().unwrap())
            .collect();
        assert_eq!(codes, ["it", "en", "pt", "pl", "cs", "hr", "ru", "tr"]);

        for bad in [
            json!({"op": "languages", "version": 2}),
            json!({"op": "check", "version": 1, "language": "en", "segments": [], "extra": 1}),
            json!({"op": "check", "version": 1, "language": "en"}),
            json!({"op": "check", "version": 1, "language": "en", "segments": [],
                   "options": {"unknown": true}}),
            json!({"op": "rewrite", "version": 1}),
        ] {
            assert!(
                matches!(query(&index, bad.clone()), Err(PluginError::BadArgs(_))),
                "{bad}"
            );
        }
        assert!(matches!(
            index.query(IndexQuery::Custom {
                ns: "fub.other".into(),
                query: json!({})
            }),
            Err(PluginError::BadArgs(_))
        ));
    }

    fn host() -> MemoryHost {
        let mut host = MemoryHost::new();
        for spec in settings() {
            host = host.with_setting(spec);
        }
        host
    }

    fn words(host: &MemoryHost) -> Vec<String> {
        match host.setting(WORDS_KEY).unwrap() {
            SettingValue::List(words) => words,
            other => panic!("{other:?}"),
        }
    }

    fn invoke(host: &mut MemoryHost, id: &str, word: &str) -> Result<CommandOutcome, PluginError> {
        ProofCommands.invoke(id, json!({ "word": word }), InvokeMode::Apply, host)
    }

    /// «Come l'interfaccia» non è una scelta; una lingua dell'elenco sì; un
    /// valore scritto a mano che non è nell'elenco, o un correttore non
    /// montato, non sceglie niente.
    #[test]
    fn the_chosen_language_is_only_one_of_the_list() {
        assert_eq!(chosen_language(&host()), None);
        for (written, chosen) in [
            ("it", Some("it")),
            ("en", Some("en")),
            ("auto", None),
            ("xx", None),
        ] {
            let spec = settings()
                .into_iter()
                .find(|spec| spec.key == LANGUAGE_KEY)
                .unwrap();
            let host = MemoryHost::new().with_value(spec, SettingValue::Text(written.into()));
            assert_eq!(chosen_language(&host), chosen, "{written}");
        }
        assert_eq!(chosen_language(&MemoryHost::new()), None);
    }

    #[test]
    fn the_personal_dictionary_is_one_validated_setting() {
        let mut host = host();
        let added = invoke(&mut host, WORD_ADD, "  Fubvault ").unwrap();
        assert_eq!(
            added.notify,
            Some(Text::message(P_ADDED, vec![Arg::text(WORD, "fubvault")]))
        );
        invoke(&mut host, WORD_ADD, "accento").unwrap();
        assert_eq!(words(&host), ["accento", "fubvault"]);

        let again = invoke(&mut host, WORD_ADD, "FUBVAULT").unwrap();
        assert_eq!(
            again.notify,
            Some(Text::message(P_ALREADY, vec![Arg::text(WORD, "fubvault")]))
        );
        assert_eq!(words(&host), ["accento", "fubvault"]);

        invoke(&mut host, WORD_REMOVE, "Fubvault").unwrap();
        assert_eq!(words(&host), ["accento"]);

        for bad in ["", "due parole", &"x".repeat(65)] {
            assert!(matches!(
                invoke(&mut host, WORD_ADD, bad),
                Err(PluginError::BadArgs(_))
            ));
        }
        assert_eq!(words(&host), ["accento"]);
    }

    #[test]
    fn a_dry_run_writes_nothing() {
        let mut host = host();
        ProofCommands
            .invoke(
                WORD_ADD,
                json!({"word": "parola"}),
                InvokeMode::DryRun,
                &mut host,
            )
            .unwrap();
        assert!(words(&host).is_empty());
    }

    #[test]
    fn every_command_names_its_strings() {
        let catalog = catalog();
        for spec in ProofCommands.commands() {
            for locale in &catalog {
                assert!(
                    locale.entries.contains_key(&format!("{}.title", spec.id)),
                    "{}",
                    spec.id
                );
            }
        }
    }
}
