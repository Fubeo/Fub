//! La mappa del Disegno completo (`crates/fub-disegno/mappa.tsv`): si legge
//! una volta sola, e dice di ogni id la famiglia e lo stato.

use std::collections::HashMap;
use std::sync::OnceLock;

use super::Famiglia;

/// La mappa, letta dal sorgente: le righe e le colonne sono quelle che la
/// guardia `check-disegno-mappa.mjs` controlla.
const MAPPA: &str = include_str!("../../mappa.tsv");

/// Da dove viene una riga della mappa (la colonna `fonte`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum Fonte {
    /// Un comando del motore.
    Motore,
    /// Un effetto.
    Effetto,
    /// Uno strumento.
    Strumento,
}

/// A che punto è una riga della mappa (la colonna `stato`).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StatoRiga {
    /// Ha il suo caso: si raggiunge e fa ciò che fa nel motore.
    Fatto,
    /// Ancora da fare.
    DaFare,
    /// La serve già una funzione di Fub.
    Fub,
    /// Fub non la offre.
    Escluso,
}

/// Una riga della mappa del motore, degli effetti o degli strumenti.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Riga {
    pub fonte: Fonte,
    pub id: String,
    /// La colonna `famiglia` come la scrive la mappa (anche `fub` o
    /// `escluso`, che non sono famiglie).
    pub nome_famiglia: String,
    /// La famiglia, se la colonna ne nomina una.
    pub famiglia: Option<Famiglia>,
    pub stato: StatoRiga,
    /// La feature del motore dietro cui sta, per le righe `sotto:<feature>`
    /// della colonna `pigro` (formati, plug-in, script: fuori da `completo`).
    pub sotto: Option<String>,
}

/// La mappa letta: le righe in ordine e l'indice per fonte e id.
pub(super) struct Mappa {
    righe: Vec<Riga>,
    indice: HashMap<(Fonte, String), usize>,
}

/// Le righe della mappa che hanno stato in Rust, lette una volta sola.
///
/// # Panics
///
/// Se la mappa compilata non ha le colonne attese o ha uno stato che non
/// conosce: la guardia della mappa e la prova di questo modulo lo vedono
/// prima.
pub fn righe() -> &'static [Riga] {
    &mappa().righe
}

fn mappa() -> &'static Mappa {
    static MAPPA_LETTA: OnceLock<Mappa> = OnceLock::new();
    MAPPA_LETTA.get_or_init(|| leggi(MAPPA).expect("la mappa compilata si legge"))
}

/// Legge il testo della mappa.
pub(super) fn leggi(testo: &str) -> Result<Mappa, String> {
    let mut linee = testo.lines().filter(|l| !l.starts_with('#'));
    let testa: Vec<&str> = linee
        .next()
        .ok_or("la mappa non ha l'intestazione")?
        .split('\t')
        .collect();
    let colonna = |nome: &str| {
        testa
            .iter()
            .position(|c| *c == nome)
            .ok_or_else(|| format!("la mappa non ha la colonna `{nome}`"))
    };
    let (c_fonte, c_id, c_famiglia, c_stato, c_pigro) = (
        colonna("fonte")?,
        colonna("id")?,
        colonna("famiglia")?,
        colonna("stato")?,
        colonna("pigro")?,
    );
    let mut righe = Vec::new();
    let mut indice = HashMap::new();
    for (n, linea) in linee.enumerate() {
        if linea.is_empty() {
            continue;
        }
        let celle: Vec<&str> = linea.split('\t').collect();
        let cella = |c: usize| {
            celle
                .get(c)
                .copied()
                .ok_or_else(|| format!("la riga {} della mappa è corta", n + 3))
        };
        let fonte = match cella(c_fonte)? {
            "motore" => Fonte::Motore,
            "effetto" => Fonte::Effetto,
            "strumento" => Fonte::Strumento,
            // L'interfaccia e i pannelli non hanno stato in Rust.
            _ => continue,
        };
        let stato = match cella(c_stato)? {
            "fatto" => StatoRiga::Fatto,
            "da fare" => StatoRiga::DaFare,
            "fub" => StatoRiga::Fub,
            "escluso" => StatoRiga::Escluso,
            altro => {
                return Err(format!(
                    "la riga {} della mappa ha lo stato `{altro}`",
                    n + 3
                ));
            }
        };
        let nome_famiglia = cella(c_famiglia)?.to_string();
        let riga = Riga {
            fonte,
            id: cella(c_id)?.to_string(),
            famiglia: Famiglia::da_nome(&nome_famiglia),
            nome_famiglia,
            stato,
            sotto: cella(c_pigro)?.strip_prefix("sotto:").map(str::to_string),
        };
        indice.insert((fonte, riga.id.clone()), righe.len());
        righe.push(riga);
    }
    Ok(Mappa { righe, indice })
}

/// La riga di `id` per la fonte data.
pub fn riga(fonte: Fonte, id: &str) -> Option<&'static Riga> {
    let mappa = mappa();
    mappa
        .indice
        .get(&(fonte, id.to_string()))
        .map(|&i| &mappa.righe[i])
}

/// La famiglia di `id`: di un comando del motore, se no di un effetto, se no
/// di uno strumento.
pub fn famiglia_di(id: &str) -> Option<Famiglia> {
    [Fonte::Motore, Fonte::Effetto, Fonte::Strumento]
        .into_iter()
        .find_map(|fonte| riga(fonte, id))
        .and_then(|r| r.famiglia)
}

/// Quali righe della mappa si eseguono.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Filtro {
    /// Solo le righe «fatto»: quelle che l'IPC raggiunge.
    #[default]
    Fatte,
    /// Anche quelle da fare: solo per le prove, l'IPC non lo accende.
    Tutte,
}
