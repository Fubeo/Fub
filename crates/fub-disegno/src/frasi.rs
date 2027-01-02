//! Le frasi del disegno nella lingua dell'app.
//!
//! Il motore dice in italiano perché rifiuta un comando, perché lo tiene spento e che cosa non
//! scrive. `frasi.tsv` porta l'inglese di ogni frase: la chiave è la frase italiana, così chi la
//! scrive nel codice non cambia niente e [`crate::motore::Disegno`] la traduce in un posto solo,
//! quando esce. Una frase che la tabella non ha resta com'è.

use std::sync::LazyLock;

use fub_abi::{
    DrawingCommandInfo, DrawingDisabledReason, DrawingLoss, DrawingOutcome, PluginError,
};

use crate::lingua::Lingua;

const TABELLA: &str = include_str!("../frasi.tsv");

/// Un pezzo di una frase della tabella.
#[derive(Debug, Clone, PartialEq, Eq)]
enum Pezzo {
    Scritto(&'static str),
    /// `{}`: un nome o un numero, che passa com'è.
    Valore,
    /// `{frase}`: un pezzo che è a sua volta una frase della tabella.
    Frase,
}

struct Riga {
    it: Vec<Pezzo>,
    en: Vec<Pezzo>,
    /// Solo segni e valori, come `«{}»`: vale dentro un'altra frase, mai da sola.
    solo_dentro: bool,
}

static RIGHE: LazyLock<Vec<Riga>> = LazyLock::new(|| {
    righe()
        .map(|(it, en)| {
            let it = pezzi(it);
            let solo_dentro = !it
                .iter()
                .any(|p| matches!(p, Pezzo::Scritto(s) if s.chars().any(char::is_alphabetic)));
            Riga {
                it,
                en: pezzi(en),
                solo_dentro,
            }
        })
        .collect()
});

/// Le coppie italiano e inglese di `frasi.tsv`, senza il commento e l'intestazione.
pub fn righe() -> impl Iterator<Item = (&'static str, &'static str)> {
    TABELLA
        .lines()
        .filter(|riga| !riga.starts_with('#') && !riga.is_empty())
        .skip(1)
        .filter_map(|riga| riga.split_once('\t'))
}

fn pezzi(frase: &'static str) -> Vec<Pezzo> {
    let mut fuori = Vec::new();
    let mut resto = frase;
    loop {
        let valore = resto.find("{}").map(|i| (i, 2, Pezzo::Valore));
        let dentro = resto.find("{frase}").map(|i| (i, 7, Pezzo::Frase));
        let Some((i, lungo, pezzo)) = [valore, dentro].into_iter().flatten().min_by_key(|p| p.0)
        else {
            break;
        };
        if i > 0 {
            fuori.push(Pezzo::Scritto(&resto[..i]));
        }
        fuori.push(pezzo);
        resto = &resto[i + lungo..];
    }
    if !resto.is_empty() {
        fuori.push(Pezzo::Scritto(resto));
    }
    fuori
}

/// I valori di `frase` al posto dei segnaposti di `modello`, se la frase è quella.
fn valori<'a>(modello: &[Pezzo], frase: &'a str) -> Option<Vec<&'a str>> {
    let Some((primo, dopo)) = modello.split_first() else {
        return frase.is_empty().then(Vec::new);
    };
    if let Pezzo::Scritto(s) = primo {
        return valori(dopo, frase.strip_prefix(s)?);
    }
    let Some(Pezzo::Scritto(s)) = dopo.first() else {
        // Un segnaposto in fondo prende tutto il resto.
        return dopo.is_empty().then(|| vec![frase]);
    };
    // Un nome può contenere i segni che lo chiudono: si prova ogni posto, dal primo.
    frase.match_indices(s).find_map(|(i, _)| {
        let mut letti = valori(dopo, &frase[i..])?;
        letti.insert(0, &frase[..i]);
        Some(letti)
    })
}

fn inglese(frase: &str, dentro: bool) -> Option<String> {
    RIGHE
        .iter()
        .filter(|r| dentro || !r.solo_dentro)
        .find_map(|riga| {
            let letti = valori(&riga.it, frase)?;
            let segnaposti = riga.it.iter().filter(|p| !matches!(p, Pezzo::Scritto(_)));
            let mut tradotti = segnaposti
                .zip(letti)
                .map(|(pezzo, letto)| match pezzo {
                    Pezzo::Frase => inglese(letto, true),
                    _ => Some(letto.to_string()),
                })
                .collect::<Option<Vec<_>>>()?
                .into_iter();
            let mut fuori = String::new();
            for pezzo in &riga.en {
                match pezzo {
                    Pezzo::Scritto(s) => fuori.push_str(s),
                    _ => fuori.push_str(&tradotti.next()?),
                }
            }
            Some(fuori)
        })
}

/// `frase` nella lingua dell'app, o `None` se resta com'è: la lingua è l'italiano, o la tabella
/// non ha la frase. Il nome del comando in testa (`disegno.path.join: …`) non si traduce.
pub fn nella_lingua(lingua: Lingua, frase: &str) -> Option<String> {
    if lingua == Lingua::It {
        return None;
    }
    inglese(frase, false).or_else(|| {
        let (comando, resto) = frase.split_once(": ")?;
        let un_comando = comando.contains('.')
            && comando
                .chars()
                .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-'));
        un_comando
            .then(|| inglese(resto, false))
            .flatten()
            .map(|resto| format!("{comando}: {resto}"))
    })
}

fn metti(lingua: Lingua, frase: &mut String) {
    if let Some(tradotta) = nella_lingua(lingua, frase) {
        *frase = tradotta;
    }
}

/// Le parti che restano come sono, col perché nella lingua dell'app.
pub fn perdite(lingua: Lingua, perdite: &mut [DrawingLoss]) {
    for perdita in perdite {
        metti(lingua, &mut perdita.detail);
    }
}

/// Un valore che non vale, detto nella lingua dell'app. Gli altri errori restano come sono: la
/// shell non ne mostra le parole del motore.
pub fn errore(lingua: Lingua, errore: PluginError) -> PluginError {
    match errore {
        PluginError::BadArgs(frase) => {
            PluginError::BadArgs(match nella_lingua(lingua, &frase.to_string()) {
                Some(tradotta) => tradotta.into(),
                None => frase,
            })
        }
        altro => altro,
    }
}

pub(crate) fn esito(
    lingua: Lingua,
    esito: Result<DrawingOutcome, PluginError>,
) -> Result<DrawingOutcome, PluginError> {
    match esito {
        Ok(mut esito) => {
            perdite(lingua, &mut esito.losses);
            Ok(esito)
        }
        Err(e) => Err(errore(lingua, e)),
    }
}

pub(crate) fn comandi(lingua: Lingua, comandi: &mut [DrawingCommandInfo]) {
    for info in comandi {
        if let Some(DrawingDisabledReason::Other { text }) = &mut info.disabled_reason {
            metti(lingua, text);
        }
    }
}
