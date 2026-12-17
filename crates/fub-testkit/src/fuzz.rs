//! Le prove con file casuali dei formati: un generatore deterministico, un
//! mutatore di byte e il giro che prova ogni caso e, se uno cade, dice come
//! rifarlo.
//!
//! Ogni formato parte dai suoi semi (file veri o scritti dal suo stesso
//! scrittore) e dai suoi pezzi ostili (le parole del formato che un file
//! guasto rimescola). Il giro non pretende che un file guasto si legga:
//! pretende che leggerlo non faccia cadere il programma, e che le proprietà
//! che il formato dichiara (per esempio «ciò che si legge si riscrive uguale»)
//! tengano su ogni file che si legge.
//!
//! Il seme si sceglie con `FUB_FUZZ_SEME` e il numero dei casi con
//! `FUB_FUZZ_FORMATI_CASI` o `FUB_FUZZ_FATTORE` (vedi [`cases`]); senza, il
//! seme è fisso e la corsa è breve, uguale in CI e a mano. Lo stesso stile delle prove del Markdown
//! (`crates/fub-format-markdown/tests/the_corpus.rs`).

use std::panic::{catch_unwind, AssertUnwindSafe};

/// Il seme di serie: le corse senza variabili sono uguali dappertutto.
pub const DEFAULT_SEED: u64 = 0x5eed_f0b5_c0de_2026;

/// Il generatore: xorshift64*, piccolo e uguale su ogni macchina.
#[derive(Debug, Clone)]
pub struct Rng(u64);

impl Rng {
    pub fn new(seed: u64) -> Self {
        Self(seed.max(1))
    }

    pub fn next_u64(&mut self) -> u64 {
        let mut x = self.0;
        x ^= x >> 12;
        x ^= x << 25;
        x ^= x >> 27;
        self.0 = x;
        x.wrapping_mul(0x2545_f491_4f6c_dd1d)
    }

    /// Un numero in `0..n` (`n` maggiore di zero).
    pub fn below(&mut self, n: usize) -> usize {
        (self.next_u64() % n.max(1) as u64) as usize
    }

    pub fn chance(&mut self, one_in: usize) -> bool {
        self.below(one_in) == 0
    }
}

/// Il seme della corsa: `FUB_FUZZ_SEME` se c'è, altrimenti [`DEFAULT_SEED`].
pub fn seed() -> u64 {
    std::env::var("FUB_FUZZ_SEME")
        .ok()
        .and_then(|value| value.trim().parse().ok())
        .unwrap_or(DEFAULT_SEED)
}

/// Il numero dei casi: `FUB_FUZZ_FORMATI_CASI` se c'è (il numero esatto,
/// per rifare un caso), altrimenti `default` per `FUB_FUZZ_FATTORE` (1 di
/// serie; la corsa settimanale della CI lo alza). Non è `FUB_FUZZ_CASI`, che
/// la CI dà ai fuzzer del Markdown: i formati costano caso per caso molto più
/// del Markdown, e ognuno sceglie il suo numero.
pub fn cases(default: usize) -> usize {
    let number = |name: &str| {
        std::env::var(name)
            .ok()
            .and_then(|value| value.trim().parse::<usize>().ok())
    };
    number("FUB_FUZZ_FORMATI_CASI")
        .unwrap_or_else(|| default.saturating_mul(number("FUB_FUZZ_FATTORE").unwrap_or(1)))
}

/// Un file guasto a partire dai semi: da una a quattro mutazioni, fra
/// byte cambiati, tagli, pezzi ripetuti o spostati, pezzi ostili inseriti e
/// innesti da un altro seme. `seeds` non è vuoto.
pub fn mutate(rng: &mut Rng, seeds: &[&[u8]], hostile: &[&[u8]]) -> Vec<u8> {
    let mut out = seeds[rng.below(seeds.len())].to_vec();
    for _ in 0..1 + rng.below(4) {
        let len = out.len();
        match rng.below(9) {
            0 if len > 0 => {
                let at = rng.below(len);
                out[at] = rng.next_u64() as u8;
            }
            1 if len > 0 => {
                let at = rng.below(len);
                out[at] ^= 1 << rng.below(8);
            }
            2 if len > 0 => {
                // Un taglio in mezzo.
                let from = rng.below(len);
                let to = (from + 1 + rng.below(64)).min(len);
                out.drain(from..to);
            }
            3 if len > 0 => {
                // Il file troncato.
                out.truncate(rng.below(len));
            }
            4 if len > 0 => {
                // Un pezzo ripetuto subito dopo sé stesso.
                let from = rng.below(len);
                let to = (from + 1 + rng.below(128)).min(len);
                let piece = out[from..to].to_vec();
                out.splice(to..to, piece);
            }
            5 if len > 1 => {
                // Un pezzo spostato altrove.
                let from = rng.below(len);
                let to = (from + 1 + rng.below(64)).min(len);
                let piece: Vec<u8> = out.drain(from..to).collect();
                let at = rng.below(out.len() + 1);
                out.splice(at..at, piece);
            }
            6 if !hostile.is_empty() => {
                let piece = hostile[rng.below(hostile.len())];
                let at = rng.below(len + 1);
                out.splice(at..at, piece.iter().copied());
            }
            7 if seeds.len() > 1 => {
                // Un innesto: l'inizio di questo file, la fine di un altro.
                let other = seeds[rng.below(seeds.len())];
                let cut = rng.below(len + 1);
                let from = rng.below(other.len() + 1);
                out.truncate(cut);
                out.extend_from_slice(&other[from..]);
            }
            _ => {
                // Byte che rompono le codifiche: UTF-8 a metà, zero, BOM.
                const BREAKERS: &[&[u8]] = &[
                    b"\xff",
                    b"\xc3",
                    b"\xe2\x82",
                    b"\0",
                    b"\xef\xbb\xbf",
                    b"\r",
                    b"\x7f",
                ];
                let piece = BREAKERS[rng.below(BREAKERS.len())];
                let at = rng.below(len + 1);
                out.splice(at..at, piece.iter().copied());
            }
        }
    }
    out
}

/// Prova `check` su `default_cases` file guasti (vedi [`cases`]) e
/// cade al primo che fa cadere `check` o che lo fa rispondere `Err`, con il
/// seme, il numero del caso, il comando per rifarlo e il file.
///
/// `name` è il nome del test, `repro` il comando cargo che lo lancia.
pub fn run(
    name: &str,
    repro: &str,
    default_cases: usize,
    seeds: &[&[u8]],
    hostile: &[&[u8]],
    check: impl Fn(&[u8]) -> Result<(), String>,
) {
    assert!(!seeds.is_empty(), "{name}: nessun seme");
    // I semi stessi devono passare: una proprietà falsa sul file buono non è
    // un difetto che il fuzz ha trovato.
    for (i, input) in seeds.iter().enumerate() {
        if let Err(why) = check(input) {
            panic!("{name}: il seme {i} non passa già: {why}");
        }
    }
    let (seed, cases) = (seed(), cases(default_cases));
    let mut rng = Rng::new(seed);
    for n in 0..cases {
        let input = mutate(&mut rng, seeds, hostile);
        let outcome = catch_unwind(AssertUnwindSafe(|| check(&input)));
        let why = match outcome {
            Ok(Ok(())) => continue,
            Ok(Err(why)) => why,
            Err(panic) => format!(
                "il programma è caduto: {}",
                panic
                    .downcast_ref::<String>()
                    .map(String::as_str)
                    .or_else(|| panic.downcast_ref::<&str>().copied())
                    .unwrap_or("(senza messaggio)")
            ),
        };
        panic!(
            "{name}, caso {} di {cases}: {why}\n\
             Per rifarlo: FUB_FUZZ_SEME={seed} FUB_FUZZ_FORMATI_CASI={} {repro}\n\
             Il file ({} byte): {:?}",
            n + 1,
            n + 1,
            input.len(),
            shown(&input),
        );
    }
}

/// Le proprietà di un `FormatProvider` testuale su un file qualsiasi:
///
/// - leggerlo non fa cadere niente (lo dice già [`run`]);
/// - i riferimenti del modello stanno dentro il testo, su confini di
///   carattere;
/// - ciò che il modello riscrive si rilegge, e riscritto una seconda volta è
///   uguale;
/// - i ritocchi dei riferimenti stanno dentro il testo, su confini di
///   carattere, in ordine e senza sovrapporsi, e il testo ritoccato si
///   rilegge.
///
/// Un file che non si legge passa: rifiutarlo con un errore è la risposta
/// giusta.
pub fn provider_holds(
    provider: &dyn fub_abi::FormatProvider,
    ctx: &fub_abi::format::ParseContext,
    input: &[u8],
) -> Result<(), String> {
    use fub_abi::format::{DocumentSource, LinkRewrite};
    use fub_abi::model::LinkTarget;

    let source = String::from_utf8_lossy(input).into_owned();
    let read = |text: &str| provider.parse(&DocumentSource::Text(text.to_owned()), ctx);
    let Ok(model) = read(&source) else {
        return Ok(());
    };
    let inside = |start: usize, end: usize| {
        start <= end
            && end <= source.len()
            && source.is_char_boundary(start)
            && source.is_char_boundary(end)
    };
    for link in &model.links {
        if !inside(link.span.start, link.span.end) {
            return Err(format!(
                "il riferimento {:?} esce dal testo ({} byte)",
                link.span,
                source.len()
            ));
        }
    }
    if let Ok(written) = provider.serialize(&model) {
        let again = read(&written)
            .map_err(|e| format!("il testo riscritto non si rilegge: {e:?}\n{written}"))?;
        let twice = provider
            .serialize(&again)
            .map_err(|e| format!("il testo riscritto non si riscrive: {e:?}"))?;
        if twice != written {
            return Err(format!(
                "riscritto due volte cambia:\n{written}\n---\n{twice}"
            ));
        }
    }
    let rewrites: Vec<LinkRewrite> = model
        .links
        .iter()
        .map(|link| LinkRewrite {
            span: link.span,
            target: link.target.clone(),
            replacement: match link.target {
                LinkTarget::Wiki { .. } => "Nota nuova è".to_owned(),
                _ => "cartella nuova/nota è.md".to_owned(),
            },
        })
        .collect();
    if rewrites.is_empty() {
        return Ok(());
    }
    let edits = match provider.rewrite_links(&DocumentSource::Text(source.clone()), ctx, &rewrites)
    {
        Ok(Some(edits)) => edits,
        Ok(None) | Err(_) => return Ok(()),
    };
    let mut sorted = edits.clone();
    sorted.sort_by_key(|edit| (edit.span.start, edit.span.end));
    let mut last_end = 0;
    for edit in &sorted {
        if !inside(edit.span.start, edit.span.end) {
            return Err(format!(
                "un ritocco esce dal testo: {:?} su {} byte",
                edit.span,
                source.len()
            ));
        }
        if edit.span.start < last_end {
            return Err(format!("due ritocchi si sovrappongono a {:?}", edit.span));
        }
        last_end = edit.span.end;
    }
    let mut touched = source.clone();
    for edit in sorted.iter().rev() {
        touched.replace_range(edit.span.start..edit.span.end, &edit.text);
    }
    read(&touched).map_err(|e| {
        format!("il testo coi riferimenti ritoccati non si rilegge: {e:?}\n{touched}")
    })?;
    Ok(())
}

/// Il file da mostrare: testo dove è UTF-8, al più 4 KiB.
fn shown(input: &[u8]) -> String {
    let cut = &input[..input.len().min(4096)];
    let text = String::from_utf8_lossy(cut).into_owned();
    if input.len() > cut.len() {
        format!("{text}… (+{} byte)", input.len() - cut.len())
    } else {
        text
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_same_seed_makes_the_same_files() {
        let seeds: &[&[u8]] = &[b"{\"nodes\":[]}", b"<svg></svg>"];
        let hostile: &[&[u8]] = &[b"\"", b"<"];
        let (mut a, mut b) = (Rng::new(7), Rng::new(7));
        for _ in 0..200 {
            assert_eq!(
                mutate(&mut a, seeds, hostile),
                mutate(&mut b, seeds, hostile)
            );
        }
    }

    #[test]
    fn the_mutator_changes_most_files() {
        let seeds: &[&[u8]] = &[b"{\"nodes\":[{\"id\":\"a\",\"x\":1}]}"];
        let mut rng = Rng::new(DEFAULT_SEED);
        let changed = (0..500)
            .filter(|_| mutate(&mut rng, seeds, &[b"null"]) != seeds[0])
            .count();
        assert!(changed > 450, "solo {changed} file cambiati su 500");
    }

    #[test]
    fn a_falling_check_names_seed_and_case() {
        let result = catch_unwind(|| {
            run("prova", "cargo test", 50, &[b"abc"], &[], |input| {
                if input.len() > 3 {
                    return Err("troppo lungo".into());
                }
                assert!(!input.is_empty(), "vuoto");
                Ok(())
            })
        });
        let panic = result.expect_err("un caso deve cadere");
        let text = panic.downcast_ref::<String>().expect("un messaggio");
        assert!(text.contains("FUB_FUZZ_SEME="), "{text}");
        assert!(text.contains("caso "), "{text}");
    }
}
