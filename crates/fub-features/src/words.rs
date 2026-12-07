//! La regola condivisa delle parole (`piano/cronologia-albero`, T2):
//! la usano le statistiche (`stats`) per contare e il versioning (`versioning`)
//! per il conto `+add −del` fra due versioni. Non nomina nessuna feature.

use std::collections::HashMap;

/// Iteratore sulle parole di un testo, senza allocazioni per carattere, con la
/// stessa regola CJK delle statistiche: ogni ideogramma/sillaba CJK (inclusi
/// radicali e simboli CJK) è un token a sé; la punteggiatura CJK e gli spazi
/// separano senza contare; il resto è una sequenza contigua di non-spazi.
pub struct Tokens<'a> {
    text: &'a str,
    pos: usize,
}

impl<'a> Iterator for Tokens<'a> {
    type Item = &'a str;

    fn next(&mut self) -> Option<Self::Item> {
        let tail = &self.text[self.pos..];
        let mut iter = tail.char_indices();
        while let Some((idx, c)) = iter.next() {
            if c.is_whitespace() {
                continue;
            }
            if is_cjk_block(c) {
                if c.is_alphabetic() || is_cjk_symbol(c) {
                    let start = self.pos + idx;
                    let end = start + c.len_utf8();
                    self.pos = end;
                    return Some(&self.text[start..end]);
                }
                continue;
            }
            // Inizio di una parola non-CJK: avanza finché non incontra uno spazio
            // o un carattere di un blocco CJK.
            let start = self.pos + idx;
            let mut end = start + c.len_utf8();
            for (next_idx, next_c) in iter {
                if next_c.is_whitespace() || is_cjk_block(next_c) {
                    end = self.pos + next_idx;
                    self.pos = end;
                    return Some(&self.text[start..end]);
                }
                end = self.pos + next_idx + next_c.len_utf8();
            }
            self.pos = end;
            return Some(&self.text[start..end]);
        }
        self.pos = self.text.len();
        None
    }
}

/// Restituisce un iteratore sulle parole del testo secondo la regola condivisa.
pub fn tokens(text: &str) -> Tokens<'_> {
    Tokens { text, pos: 0 }
}

/// Conta le parole del testo con la stessa regola di [`tokens`].
pub fn count_words(text: &str) -> usize {
    tokens(text).count()
}

/// Differenza di parole come multinsieme fra `old` e `new`:
/// - `add`: quante parole compaiono in più in `new` rispetto a `old`;
/// - `del`: quante parole compaiono in meno in `new` rispetto a `old`.
///
/// Sottrazione saturata e risultati saturati a `u32::MAX`.
pub fn word_delta(old: &str, new: &str) -> (u32, u32) {
    let mut old_counts: HashMap<&str, u64> = HashMap::new();
    for w in tokens(old) {
        *old_counts.entry(w).or_insert(0) += 1;
    }
    let mut new_counts: HashMap<&str, u64> = HashMap::new();
    for w in tokens(new) {
        *new_counts.entry(w).or_insert(0) += 1;
    }

    let mut add: u64 = 0;
    for (w, &n) in &new_counts {
        let o = old_counts.get(w).copied().unwrap_or(0);
        add = add.saturating_add(n.saturating_sub(o));
    }
    let mut del: u64 = 0;
    for (w, &o) in &old_counts {
        let n = new_counts.get(w).copied().unwrap_or(0);
        del = del.saturating_add(o.saturating_sub(n));
    }

    (
        u32::try_from(add).unwrap_or(u32::MAX),
        u32::try_from(del).unwrap_or(u32::MAX),
    )
}

fn is_cjk_symbol(c: char) -> bool {
    matches!(
        c,
        '\u{2E80}'..='\u{2EFF}'
            | '\u{2F00}'..='\u{2FDF}'
            | '\u{3200}'..='\u{32FF}'
            | '\u{3300}'..='\u{33FF}'
    )
}

/// I blocchi Unicode che contano come CJK per le parole: hiragana/katakana,
/// ideogrammi unificati ed estensioni, hangul, radicali e compatibilità CJK,
/// più la punteggiatura CJK (U+3000–U+303F) che fa da separatore.
fn is_cjk_block(c: char) -> bool {
    matches!(
        c,
        '\u{2E80}'..='\u{2EFF}'
            | '\u{2F00}'..='\u{2FDF}'
            | '\u{3000}'..='\u{303F}'
            | '\u{3040}'..='\u{309F}'
            | '\u{30A0}'..='\u{30FF}'
            | '\u{3100}'..='\u{312F}'
            | '\u{3130}'..='\u{318F}'
            | '\u{3190}'..='\u{319F}'
            | '\u{31F0}'..='\u{31FF}'
            | '\u{3200}'..='\u{32FF}'
            | '\u{3300}'..='\u{33FF}'
            | '\u{3400}'..='\u{4DBF}'
            | '\u{4E00}'..='\u{9FFF}'
            | '\u{AC00}'..='\u{D7AF}'
            | '\u{A960}'..='\u{A97F}'
            | '\u{D7B0}'..='\u{D7FF}'
            | '\u{F900}'..='\u{FAFF}'
            | '\u{FE30}'..='\u{FE4F}'
            | '\u{FF66}'..='\u{FF9F}'
            | '\u{20000}'..='\u{2EBEF}'
            | '\u{30000}'..='\u{323AF}'
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_and_count_words_agree_on_corpus() {
        let cases = [
            ("", 0),
            ("   \n\t  ", 0),
            ("ciao mondo", 2),
            ("l'albero è più alto", 4),
            ("日本語のテスト。", 7),
            ("hello世界、ciao", 4),
            ("㋀㌀", 2),
            ("a  b\tb\nc", 4),
        ];
        for (text, expected) in cases {
            assert_eq!(count_words(text), expected, "count_words({text:?})");
            assert_eq!(tokens(text).count(), expected, "tokens({text:?}).count()");
        }
    }

    #[test]
    fn word_delta_computes_multiset_diff() {
        assert_eq!(word_delta("a b b", "b c"), (1, 2));
        assert_eq!(word_delta("", "una due tre"), (3, 0));
        assert_eq!(word_delta("una due", ""), (0, 2));
        assert_eq!(word_delta("uno due", "due uno"), (0, 0));
    }
}
