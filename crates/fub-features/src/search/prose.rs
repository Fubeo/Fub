//! Le parole dell'indice: come si ricavano dal testo, e quali si prendono per
//! una parola scritta con un refuso.
//!
//! # Il tokenizer
//!
//! È quello di serie di tantivy (si taglia dove non c'è una lettera o una
//! cifra, si scartano i token da [`MAX_TOKEN_BYTES`] in su, tutto minuscolo)
//! con una regola in più: gli **accenti non contano**
//! ([`fub_abi::rules::composition::unaccented`]), perché chi digita `perche`
//! vuole anche «perché». Per la stessa ragione un accento scritto a parte
//! (`e` + U+0301, la forma di macOS) resta dentro la sua parola: tagliandola
//! lì, «pèsca» sarebbe `pe` e `sca`.
//!
//! Vale per ogni campo di prosa e per la domanda, che passa dallo stesso
//! tokenizer: una sola regola dai due lati.
//!
//! # I refusi
//!
//! Le parole vicine si cercano nel dizionario dei termini, con un automa di
//! Levenshtein, e diventano termini della query. Una `FuzzyTermQuery` di
//! tantivy troverebbe le stesse note ma non direbbe con quale parola: gli
//! estratti resterebbero senza niente di evidenziato.

use std::cmp::Reverse;
use std::collections::BTreeMap;
use std::sync::LazyLock;

use fub_abi::rules::composition::{is_accent, unaccented};
use levenshtein_automata::{Distance, LevenshteinAutomatonBuilder, DFA, SINK_STATE};
use tantivy::schema::{TextFieldIndexing, TextOptions};
use tantivy::tokenizer::{Token, Tokenizer};
use tantivy::Searcher;

use super::*;

/// Il nome del tokenizer nello schema. L'indice lo conosce solo se qualcuno lo
/// registra a ogni apertura ([`register`]): su disco c'è il nome, non il codice.
pub(super) const PROSE_TOKENIZER: &str = "fub_prose";

/// Un token da questi byte in su non entra nell'indice: è un'immagine in
/// base64, non una parola.
const MAX_TOKEN_BYTES: usize = 40;

pub(super) fn register(index: &Index) {
    index
        .tokenizers()
        .register(PROSE_TOKENIZER, ProseTokenizer::default());
}

/// Un campo di prosa: parole con la loro posizione, e il testo memorizzato.
pub(super) fn prose_field() -> TextOptions {
    TextOptions::default()
        .set_indexing_options(
            TextFieldIndexing::default()
                .set_tokenizer(PROSE_TOKENIZER)
                .set_index_option(IndexRecordOption::WithFreqsAndPositions),
        )
        .set_stored()
}

/// Il testo come lo confronta chi cerca: senza accenti e minuscolo.
pub(super) fn folded(text: &str) -> String {
    if text.is_ascii() {
        return text.to_ascii_lowercase();
    }
    unaccented(text)
        .chars()
        .flat_map(char::to_lowercase)
        .collect()
}

/// Un nome intero come chiave (`name_exact`): [`folded`], con uno spazio solo
/// fra le parole. `None` per un nome vuoto.
pub(super) fn name_key(name: &str) -> Option<String> {
    let key = folded(name)
        .split_whitespace()
        .collect::<Vec<_>>()
        .join(" ");
    (!key.is_empty()).then_some(key)
}

#[derive(Clone, Default)]
struct ProseTokenizer {
    token: Token,
}

struct ProseStream<'a> {
    text: &'a str,
    /// Da dove si riprende a leggere.
    at: usize,
    token: &'a mut Token,
}

impl Tokenizer for ProseTokenizer {
    type TokenStream<'a> = ProseStream<'a>;

    fn token_stream<'a>(&'a mut self, text: &'a str) -> ProseStream<'a> {
        self.token.reset();
        ProseStream {
            text,
            at: 0,
            token: &mut self.token,
        }
    }
}

impl TokenStream for ProseStream<'_> {
    fn advance(&mut self) -> bool {
        loop {
            let rest = &self.text[self.at..];
            let Some(start) = rest.find(char::is_alphanumeric) else {
                self.at = self.text.len();
                return false;
            };
            let word = &rest[start..];
            let len = word
                .find(|c: char| !c.is_alphanumeric() && !is_accent(c))
                .unwrap_or(word.len());
            let from = self.at + start;
            self.at = from + len;
            // Anche una parola scartata occupa il suo posto: una frase non deve
            // combaciare saltandola.
            self.token.position = self.token.position.wrapping_add(1);
            if len >= MAX_TOKEN_BYTES {
                continue;
            }
            self.token.offset_from = from;
            self.token.offset_to = self.at;
            self.token.text = folded(&word[..len]);
            return true;
        }
    }

    fn token(&self) -> &Token {
        self.token
    }

    fn token_mut(&mut self) -> &mut Token {
        self.token
    }
}

/// Quante parole di una domanda si cercano anche coi refusi. Ognuna percorre il
/// dizionario di ogni campo: un testo incollato di mille parole non deve farlo
/// mille volte. Le altre si cercano come sono scritte.
pub(super) const MAX_FUZZY_WORDS: usize = 12;

/// Quante parole vicine si prendono, per campo: le più vicine, e a parità le
/// più usate.
const MAX_EXPANSIONS: usize = 256;

/// Quanto vale una parola con un errore, e una con due, rispetto a una
/// corrispondenza giusta: chi ha scritto bene viene prima.
const TYPO_SCORES: [f32; 2] = [0.2, 0.1];

/// Quanti errori si perdonano in `word`: dipende da quanto è lunga, perché in
/// una parola di tre lettere cambiarne una fa un'altra parola. Un numero non ha
/// refusi: `2024` non vuol dire `2023`.
fn allowance(word: &str) -> u8 {
    if word.chars().any(char::is_numeric) {
        return 0;
    }
    match word.chars().count() {
        0..=3 => 0,
        4..=7 => 1,
        _ => 2,
    }
}

/// Le parole di `field` vicine a `word` (già passata dal tokenizer), come
/// alternativa alla parola esatta, che qui non c'è: la cerca chi chiama, col suo
/// punteggio. `partial` è la parola ancora in scrittura, e vale il suo inizio.
///
/// `None` se la parola è troppo corta o se vicino non c'è niente.
pub(super) fn near(
    searcher: &Searcher,
    field: Field,
    word: &str,
    partial: bool,
) -> Result<Option<Box<dyn Query>>, PluginError> {
    // Costruire la tabella di una distanza costa millisecondi, ed è sempre la
    // stessa. Due lettere scambiate sono un errore solo.
    static BUILDERS: LazyLock<[LevenshteinAutomatonBuilder; 2]> = LazyLock::new(|| {
        [
            LevenshteinAutomatonBuilder::new(1, true),
            LevenshteinAutomatonBuilder::new(2, true),
        ]
    });
    let allowed = allowance(word);
    if allowed == 0 {
        return Ok(None);
    }
    let builder = &BUILDERS[usize::from(allowed) - 1];
    let dfa = if partial {
        builder.build_prefix_dfa(word)
    } else {
        builder.build_dfa(word)
    };
    let failed = |err: std::io::Error| PluginError::Internal(reason(SEARCH, err));
    // Parola → errori e note che la contengono, sommate sui segmenti.
    let mut found: BTreeMap<String, (u8, u64)> = BTreeMap::new();
    for segment in searcher.segment_readers() {
        let inverted = segment
            .inverted_index(field)
            .map_err(|err| PluginError::Internal(reason(SEARCH, err)))?;
        let mut terms = inverted
            .terms()
            .search(Near(&dfa))
            .into_stream()
            .map_err(failed)?;
        while terms.advance() {
            let Ok(term) = std::str::from_utf8(terms.key()) else {
                continue;
            };
            let exact = if partial {
                term.starts_with(word)
            } else {
                term == word
            };
            let Distance::Exact(errors) = dfa.eval(term) else {
                continue;
            };
            if exact {
                continue;
            }
            let docs = u64::from(terms.value().doc_freq);
            found
                .entry(term.to_string())
                .and_modify(|(_, seen)| *seen += docs)
                .or_insert((errors.max(1), docs));
        }
    }
    let mut found: Vec<(String, (u8, u64))> = found.into_iter().collect();
    found.sort_by_key(|(_, (errors, docs))| (*errors, Reverse(*docs)));
    found.truncate(MAX_EXPANSIONS);
    if found.is_empty() {
        return Ok(None);
    }
    // Il punteggio è fisso e vale il migliore: col punteggio di un termine
    // normale un refuso raro varrebbe più della parola giusta, che è comune.
    let near = found
        .into_iter()
        .map(|(term, (errors, _))| {
            Box::new(ConstScoreQuery::new(
                Box::new(TermQuery::new(
                    Term::from_field_text(field, &term),
                    IndexRecordOption::Basic,
                )),
                TYPO_SCORES[usize::from(errors - 1).min(TYPO_SCORES.len() - 1)],
            )) as Box<dyn Query>
        })
        .collect();
    Ok(Some(Box::new(DisjunctionMaxQuery::new(near))))
}

/// L'automa di Levenshtein nella forma che il dizionario sa percorrere.
struct Near<'a>(&'a DFA);

impl tantivy_fst::Automaton for Near<'_> {
    type State = u32;

    fn start(&self) -> u32 {
        self.0.initial_state()
    }

    fn is_match(&self, state: &u32) -> bool {
        matches!(self.0.distance(*state), Distance::Exact(_))
    }

    fn can_match(&self, state: &u32) -> bool {
        *state != SINK_STATE
    }

    fn accept(&self, state: &u32, byte: u8) -> u32 {
        self.0.transition(*state, byte)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokens(text: &str) -> Vec<(String, usize, usize, usize)> {
        let mut tokenizer = ProseTokenizer::default();
        let mut stream = tokenizer.token_stream(text);
        let mut out = Vec::new();
        while let Some(t) = stream.next() {
            out.push((t.text.clone(), t.offset_from, t.offset_to, t.position));
        }
        out
    }

    fn words(text: &str) -> Vec<String> {
        tokens(text).into_iter().map(|t| t.0).collect()
    }

    #[test]
    fn words_lose_case_and_accents_and_keep_their_place() {
        assert_eq!(
            tokens("Il Perché, qui"),
            [
                ("il".to_string(), 0, 2, 0),
                ("perche".to_string(), 3, 10, 1),
                ("qui".to_string(), 12, 15, 2),
            ]
        );
        assert_eq!(words("foo_bar C++ 3.14"), ["foo", "bar", "c", "3", "14"]);
        assert_eq!(words(" , 🗺 \u{301}"), Vec::<String>::new());
    }

    /// L'accento scritto a parte non taglia la parola, e l'intervallo lo
    /// comprende: è ciò che un estratto evidenzia.
    #[test]
    fn an_accent_written_apart_does_not_cut_the_word() {
        assert_eq!(tokens("pe\u{300}sca"), [("pesca".to_string(), 0, 7, 0)]);
        assert_eq!(words("pèsca"), words("pe\u{300}sca"));
    }

    #[test]
    fn a_word_too_long_leaves_its_place_empty() {
        let text = format!("uno {} due", "a".repeat(MAX_TOKEN_BYTES));
        assert_eq!(
            tokens(&text),
            [("uno".to_string(), 0, 3, 0), ("due".to_string(), 45, 48, 2)]
        );
    }

    #[test]
    fn short_words_and_numbers_have_no_typos() {
        let allowed = [
            "rosa",
            "gatto",
            "perche",
            "architettura",
            "tre",
            "2024",
            "covid19",
        ]
        .map(allowance);
        assert_eq!(allowed, [1, 1, 1, 2, 0, 0, 0]);
    }

    #[test]
    fn a_name_is_the_same_key_however_it_is_written() {
        assert_eq!(name_key("  Città  Alta "), Some("citta alta".to_string()));
        assert_eq!(name_key("   "), None);
    }
}
