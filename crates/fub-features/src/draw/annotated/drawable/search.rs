//! Quanto costa a `hayro` trovare la fine delle immagini scritte dentro un
//! contenuto.
//!
//! Una fine è un `EI`, ma i byte dell'immagine possono averne uno per caso:
//! per ogni candidato `hayro` guarda avanti, fino alla prossima immagine, se
//! ciò che segue è ancora contenuto, e per saperlo ne legge un pezzo, che può
//! avere dentro altre immagini. Su un contenuto fatto apposta ogni sguardo ne
//! apre altri: qui si fanno gli stessi passi contandoli, senza rifarli.

use std::collections::{BTreeMap, HashMap};

use hayro::hayro_syntax::content::ops::TypedInstruction;
use hayro::hayro_syntax::content::TypedIter;

/// Quanti byte si possono riguardare in tutto: su un PDF vero sono poche
/// volte quelli del contenuto.
const LIMIT: f64 = 10_000_000_000.0;
/// Quanti byte si scorrono nel tempo di guardarne uno.
const SKIMMED: f64 = 16.0;

/// Che cosa `hayro` decide di un candidato.
struct Walk {
    cost: f64,
    /// Quante volte legge ciò che segue fino a un'altra immagine.
    again: f64,
    /// Vero se quel candidato può non andargli bene.
    refused: bool,
}

pub(super) fn check(data: &[u8]) -> Result<(), String> {
    let (images, ends) = markers(data);
    if images.is_empty() {
        return Ok(());
    }
    let error = || "its inline images do not end clearly".to_string();
    let binary = Binary::of(data);
    let mut walks: BTreeMap<usize, Walk> = BTreeMap::new();
    let mut cost = 0.0;
    for &image in &images {
        let mut next = ends.partition_point(|end| *end < image);
        loop {
            let Some(&end) = ends.get(next) else {
                cost += (data.len() - image) as f64 / SKIMMED;
                break;
            };
            next += 1;
            if data.get(end + 2).is_some_and(|byte| !white(*byte)) {
                cost += 1.0;
                continue;
            }
            let known = walks.contains_key(&end);
            let walk = walks
                .entry(end)
                .or_insert_with(|| walk(data, end, &images, &ends, &binary, LIMIT - cost));
            if known {
                break;
            }
            cost += walk.cost;
            if cost > LIMIT {
                return Err(error());
            }
            if !walk.refused {
                break;
            }
        }
        if cost > LIMIT {
            return Err(error());
        }
    }
    // Dall'ultimo al primo: leggere ciò che segue costa, al più, quanto tutti
    // i candidati che vengono dopo.
    let mut after = 0.0;
    for walk in walks.values().rev() {
        after += walk.cost + walk.again * after;
        if after > LIMIT {
            return Err(error());
        }
    }
    Ok(())
}

fn white(byte: u8) -> bool {
    matches!(byte, 0 | 9 | 10 | 12 | 13 | 32)
}

/// Dove comincia ogni immagine, e ogni `EI`.
fn markers(data: &[u8]) -> (Vec<usize>, Vec<usize>) {
    let (mut images, mut ends) = (Vec::new(), Vec::new());
    for (at, pair) in data.windows(2).enumerate() {
        if pair == b"EI" {
            ends.push(at);
        } else if pair == b"BI" {
            let before = at.checked_sub(1).map(|at| data[at]);
            // Dopo una lettera è la fine di un'altra parola.
            let inside = before.is_some_and(|byte| {
                byte.is_ascii_alphabetic() || matches!(byte, b'*' | b'/' | b'\'' | b'"')
            });
            if !inside {
                images.push(at);
            }
        }
    }
    (images, ends)
}

/// Dove sono i byte che un contenuto scritto non ha.
struct Binary(Vec<usize>);

impl Binary {
    fn of(data: &[u8]) -> Self {
        Self(
            data.iter()
                .enumerate()
                .filter(|(_, byte)| !byte.is_ascii())
                .map(|(at, _)| at)
                .collect(),
        )
    }

    fn after(&self, at: usize) -> usize {
        let next = self.0.partition_point(|other| *other < at);
        self.0.get(next).copied().unwrap_or(usize::MAX)
    }
}

fn walk(
    data: &[u8],
    end: usize,
    images: &[usize],
    ends: &[usize],
    binary: &Binary,
    limit: f64,
) -> Walk {
    let start = end + 2;
    let binary = binary.after(start);
    let mut out = Walk {
        cost: 0.0,
        again: 0.0,
        refused: false,
    };
    let mut outcome = None;
    let (mut image, mut other) = (
        images.partition_point(|at| *at < start),
        ends.partition_point(|at| *at < start),
    );
    let mut at = start;
    loop {
        let far = data.len();
        let (next_image, next_end) = (
            images.get(image).copied().unwrap_or(far),
            ends.get(other).copied().unwrap_or(far),
        );
        out.cost += 1.0 + ((next_image - at) + (next_end - at)) as f64 / SKIMMED;
        if out.cost > limit || (next_image == far && next_end == far) {
            return out;
        }
        if next_image < next_end {
            image += 1;
            at = next_image + 1;
            if begins(&data[next_image + 2..]) {
                return out;
            }
            continue;
        }
        other += 1;
        at = next_end + 1;
        out.cost += (next_end.min(binary) - start) as f64;
        if binary < next_end {
            out.refused = true;
            return out;
        }
        let (read, found) = *outcome.get_or_insert_with(|| {
            let image = images.partition_point(|at| *at < start);
            follows(&data[start..], images.get(image).map(|at| at - start))
        });
        out.cost += read;
        match found {
            Some(true) => {}
            Some(false) => {
                out.refused = true;
                return out;
            }
            None => {
                out.refused = true;
                out.again += 1.0;
            }
        }
    }
}

/// Se `tail` è contenuto, letto come fa `hayro` fino alla prossima immagine,
/// e quanti byte costa saperlo; niente se dipende da ciò che viene dopo.
fn follows(tail: &[u8], image: Option<usize>) -> (f64, Option<bool>) {
    let tail = &tail[..image.unwrap_or(tail.len())];
    let mut operators = TypedIter::new(tail);
    let mut count = 0;
    while let Some(operator) = operators.next() {
        if count >= 20
            || matches!(
                operator,
                TypedInstruction::NextLineAndShowText(_)
                    | TypedInstruction::ShowText(_)
                    | TypedInstruction::ShowTexts(_)
                    | TypedInstruction::ShowTextWithParameters(_)
            )
        {
            return (tail.len() as f64 / SKIMMED, Some(true));
        }
        count += 1;
    }
    (tail.len() as f64, image.is_none().then_some(false))
}

/// Vero se `data` è di sicuro l'inizio di un'immagine: coppie di nomi e
/// valori semplici, e poi `ID`.
fn begins(data: &[u8]) -> bool {
    let mut tokens = Tokens { data, at: 0 };
    let mut known: HashMap<&[u8], ()> = HashMap::new();
    loop {
        match tokens.next() {
            Some(b"ID") => return true,
            Some(key) if key.len() > 1 && key[0] == b'/' && known.len() < 32 => {
                known.insert(key, ());
            }
            _ => return false,
        }
        match tokens.next() {
            Some(b"[") => {
                for _ in 0..600 {
                    match tokens.next() {
                        Some(b"]") => break,
                        Some(value) if simple(value) => {}
                        _ => return false,
                    }
                }
            }
            Some(value) if simple(value) => {}
            _ => return false,
        }
    }
}

fn simple(token: &[u8]) -> bool {
    match token {
        b"true" | b"false" | b"null" => true,
        [b'/', name @ ..] => !name.is_empty() && name.iter().all(u8::is_ascii_alphanumeric),
        number => {
            let digits = number.strip_prefix(b"-").unwrap_or(number);
            digits.len() < 12
                && digits.iter().any(u8::is_ascii_digit)
                && digits
                    .iter()
                    .all(|byte| byte.is_ascii_digit() || *byte == b'.')
                && digits.iter().filter(|byte| **byte == b'.').count() < 2
        }
    }
}

struct Tokens<'a> {
    data: &'a [u8],
    at: usize,
}

impl<'a> Tokens<'a> {
    fn next(&mut self) -> Option<&'a [u8]> {
        while white(*self.data.get(self.at)?) {
            self.at += 1;
        }
        let start = self.at;
        self.at += 1;
        if !matches!(self.data[start], b'[' | b']') {
            while self
                .data
                .get(self.at)
                .is_some_and(|byte| !white(*byte) && !matches!(byte, b'/' | b'[' | b']'))
            {
                self.at += 1;
                if self.at - start > 128 {
                    return None;
                }
            }
        }
        Some(&self.data[start..self.at])
    }
}
