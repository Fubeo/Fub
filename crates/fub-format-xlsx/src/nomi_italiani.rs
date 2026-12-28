//! I nomi italiani delle funzioni, come li scrive chi usa Excel in italiano
//! (`=MEDIA(D2:D3)`, `=SE(A1>2;"sì";"no")`), tradotti nella forma del file
//! quando una formula entra in una cella.
//!
//! Il file tiene sempre la forma canonica, quella che Excel e LibreOffice
//! leggono in ogni lingua: `=AVERAGE(D2:D3)`. La traduzione è soltanto
//! all'ingresso, e la barra della formula mostra poi la forma del file, con i
//! nomi che elenca «Inserisci funzione».
//!
//! La regola lavora sui token del lexer di GridCraft e cambia soltanto i
//! pezzi tradotti: spazi, testi fra virgolette, nomi dei fogli e riferimenti
//! restano i caratteri scritti. Un nome si traduce solo se è nella tabella
//! [`ITALIANO`], se il motore non lo conosce già come funzione e se la
//! formula o la cartella non lo usano come nome proprio (un nome definito, un
//! nome di `LET` o di `LAMBDA`): nessuna formula che oggi vale qualcosa cambia
//! senso.
//!
//! Il punto e virgola fra gli argomenti (la forma italiana) diventa la
//! virgola del file soltanto se la formula non ha virgole fuori dalle
//! matrici: in inglese un `;` fuori da una matrice è sempre un errore, e con
//! una virgola accanto non si sa se è un separatore o un decimale.

use std::borrow::Cow;

use gridcraft_engine::formula::lexer::{tokenize, Tok, Token};
use gridcraft_model::Workbook;

/// Le funzioni di Excel in italiano più usate: il nome canonico (inglese, del
/// file) e quello italiano. Ogni nome canonico è una funzione del motore, e
/// nessun nome italiano lo è (lo provano i test).
pub const ITALIANO: &[(&str, &str)] = &[
    // Somme, conteggi, medie.
    ("SUM", "SOMMA"),
    ("SUMIF", "SOMMA.SE"),
    ("SUMIFS", "SOMMA.PIÙ.SE"),
    ("SUMPRODUCT", "MATR.SOMMA.PRODOTTO"),
    ("SUBTOTAL", "SUBTOTALE"),
    ("PRODUCT", "PRODOTTO"),
    ("AVERAGE", "MEDIA"),
    ("AVERAGEIF", "MEDIA.SE"),
    ("AVERAGEIFS", "MEDIA.PIÙ.SE"),
    ("COUNT", "CONTA.NUMERI"),
    ("COUNTA", "CONTA.VALORI"),
    ("COUNTBLANK", "CONTA.VUOTE"),
    ("COUNTIF", "CONTA.SE"),
    ("COUNTIFS", "CONTA.PIÙ.SE"),
    ("MAXIFS", "MAX.PIÙ.SE"),
    ("MINIFS", "MIN.PIÙ.SE"),
    ("MEDIAN", "MEDIANA"),
    ("MODE", "MODA"),
    ("LARGE", "GRANDE"),
    ("SMALL", "PICCOLO"),
    ("RANK", "RANGO"),
    ("STDEV", "DEV.ST"),
    ("STDEV.S", "DEV.ST.C"),
    ("STDEV.P", "DEV.ST.P"),
    // Numeri e arrotondamenti.
    ("ROUND", "ARROTONDA"),
    ("ROUNDUP", "ARROTONDA.PER.ECC"),
    ("ROUNDDOWN", "ARROTONDA.PER.DIF"),
    ("CEILING", "ARROTONDA.ECCESSO"),
    ("FLOOR", "ARROTONDA.DIFETTO"),
    ("TRUNC", "TRONCA"),
    ("ABS", "ASS"),
    ("SQRT", "RADQ"),
    ("POWER", "POTENZA"),
    ("MOD", "RESTO"),
    ("PI", "PI.GRECO"),
    ("RAND", "CASUALE"),
    ("RANDBETWEEN", "CASUALE.TRA"),
    // Logica.
    ("IF", "SE"),
    ("IFS", "PIÙ.SE"),
    ("IFERROR", "SE.ERRORE"),
    ("IFNA", "SE.NON.DISP."),
    ("AND", "E"),
    ("OR", "O"),
    ("NOT", "NON"),
    ("TRUE", "VERO"),
    ("FALSE", "FALSO"),
    ("ISBLANK", "VAL.VUOTO"),
    ("ISNUMBER", "VAL.NUMERO"),
    ("ISTEXT", "VAL.TESTO"),
    ("ISERROR", "VAL.ERRORE"),
    ("ISNA", "VAL.NON.DISP"),
    // Ricerca e riferimenti.
    ("VLOOKUP", "CERCA.VERT"),
    ("HLOOKUP", "CERCA.ORIZZ"),
    ("LOOKUP", "CERCA"),
    ("XLOOKUP", "CERCA.X"),
    ("INDEX", "INDICE"),
    ("MATCH", "CONFRONTA"),
    ("XMATCH", "CONFRONTA.X"),
    ("CHOOSE", "SCEGLI"),
    ("INDIRECT", "INDIRETTO"),
    ("OFFSET", "SCARTO"),
    ("ROW", "RIF.RIGA"),
    ("COLUMN", "RIF.COLONNA"),
    ("ROWS", "RIGHE"),
    ("COLUMNS", "COLONNE"),
    ("HYPERLINK", "COLLEG.IPERTESTUALE"),
    ("UNIQUE", "UNICI"),
    ("SORT", "DATI.ORDINA"),
    ("FILTER", "FILTRO"),
    ("SEQUENCE", "SEQUENZA"),
    // Date e ore.
    ("TODAY", "OGGI"),
    ("NOW", "ADESSO"),
    ("DATE", "DATA"),
    ("YEAR", "ANNO"),
    ("MONTH", "MESE"),
    ("DAY", "GIORNO"),
    ("HOUR", "ORA"),
    ("MINUTE", "MINUTO"),
    ("SECOND", "SECONDO"),
    ("WEEKDAY", "GIORNO.SETTIMANA"),
    ("EDATE", "DATA.MESE"),
    ("EOMONTH", "FINE.MESE"),
    ("DAYS", "GIORNI"),
    ("NETWORKDAYS", "GIORNI.LAVORATIVI.TOT"),
    ("WORKDAY", "GIORNO.LAVORATIVO"),
    // Testo.
    ("CONCATENATE", "CONCATENA"),
    ("TEXTJOIN", "TESTO.UNISCI"),
    ("LEFT", "SINISTRA"),
    ("RIGHT", "DESTRA"),
    ("MID", "STRINGA.ESTRAI"),
    ("LEN", "LUNGHEZZA"),
    ("UPPER", "MAIUSC"),
    ("LOWER", "MINUSC"),
    ("PROPER", "MAIUSC.INIZ"),
    ("TRIM", "ANNULLA.SPAZI"),
    ("SUBSTITUTE", "SOSTITUISCI"),
    ("REPLACE", "RIMPIAZZA"),
    ("FIND", "TROVA"),
    ("SEARCH", "RICERCA"),
    ("TEXT", "TESTO"),
    ("VALUE", "VALORE"),
    ("REPT", "RIPETI"),
    ("EXACT", "IDENTICO"),
    // Finanza.
    ("PMT", "RATA"),
    ("FV", "VAL.FUT"),
    ("PV", "VA"),
    ("NPV", "VAN"),
    ("IRR", "TIR.COST"),
];

/// Il nome canonico del nome italiano `nome`, senza badare a maiuscole e
/// minuscole (anche accentate: `più` è `PIÙ`).
pub fn canonico(nome: &str) -> Option<&'static str> {
    let nome = nome.to_uppercase();
    ITALIANO
        .iter()
        .find(|(_, italiano)| *italiano == nome)
        .map(|(canonico, _)| *canonico)
}

/// La formula `input` scritta in una cella della cartella `workbook`, nella
/// forma del file: [`formula_canonica`] con i nomi definiti della cartella
/// (di ogni ambito) come nomi propri.
pub fn formula_del_file(input: &str, workbook: &Workbook) -> String {
    formula_canonica(input, |nome| {
        let nome = nome.to_uppercase();
        workbook
            .names
            .iter()
            .any(|definito| definito.name.to_uppercase() == nome)
    })
    .into_owned()
}

/// La formula `input` (con il suo `=`) nella forma del file: i nomi italiani
/// delle funzioni diventano quelli canonici, e il punto e virgola fra gli
/// argomenti diventa la virgola, con le regole del modulo. `nome_proprio`
/// dice se la cartella ha un nome definito che si chiama così. Una formula
/// che il lexer non legge torna com'è: l'errore lo dà il motore.
pub fn formula_canonica<'a>(input: &'a str, nome_proprio: impl Fn(&str) -> bool) -> Cow<'a, str> {
    let Some(corpo) = input.strip_prefix('=') else {
        return Cow::Borrowed(input);
    };
    let Ok(tokens) = tokenize(corpo) else {
        return Cow::Borrowed(input);
    };
    // I nomi che la formula usa come nomi propri: quelli di `LET` e di
    // `LAMBDA` compaiono anche come parole. Le colonne di un intervallo
    // (`E:E`) no: sono riferimenti.
    let due_punti = |indice: Option<usize>| {
        matches!(
            indice.and_then(|i| tokens.get(i)).map(|t| &t.tok),
            Some(Tok::Colon)
        )
    };
    let parole: Vec<String> = tokens
        .iter()
        .enumerate()
        .filter_map(|(indice, token)| match &token.tok {
            Tok::Word(word)
                if !due_punti(indice.checked_sub(1)) && !due_punti(Some(indice + 1)) =>
            {
                Some(word.to_uppercase())
            }
            _ => None,
        })
        .collect();
    let legati = nomi_legati(&tokens);
    let proprio = |nome: &str| {
        let alto = nome.to_uppercase();
        parole.contains(&alto) || nome_proprio(nome)
    };
    let traduci = |nome: &str| -> Option<&'static str> {
        let canonico = canonico(nome)?;
        (!gridcraft_calc::is_known_function(nome) && !proprio(nome)).then_some(canonico)
    };

    let mut cambi: Vec<(usize, usize, &str)> = Vec::new();
    let mut matrici = 0usize;
    let mut virgole = false;
    let mut punti_e_virgola = Vec::new();
    for (indice, token) in tokens.iter().enumerate() {
        match &token.tok {
            Tok::LBrace => matrici += 1,
            Tok::RBrace => matrici = matrici.saturating_sub(1),
            Tok::Comma if matrici == 0 => virgole = true,
            Tok::Semicolon if matrici == 0 => punti_e_virgola.push(token.start),
            Tok::Func(nome) => {
                // Lo span comprende la parentesi aperta.
                if let Some(canonico) = traduci(nome) {
                    cambi.push((token.start, token.start + nome.len(), canonico));
                }
            }
            Tok::Word(parola) => {
                // `VERO` e `FALSO` sono valori, non chiamate: si traducono se
                // né un `LET` o un `LAMBDA` della formula né la cartella hanno
                // un nome che si chiama così. Dentro una matrice ci sono solo
                // valori. Una parola dopo un foglio (`Foglio!VERO`) è un nome
                // di quel foglio.
                let dopo_un_foglio = indice > 0
                    && matches!(tokens.get(indice - 1).map(|t| &t.tok), Some(Tok::Sheet(..)));
                let alto = parola.to_uppercase();
                if !dopo_un_foglio
                    && (alto == "VERO" || alto == "FALSO")
                    && (matrici > 0 || !(nome_proprio(parola) || legati.contains(&alto)))
                {
                    let canonico = if alto == "VERO" { "TRUE" } else { "FALSE" };
                    cambi.push((token.start, token.start + parola.len(), canonico));
                }
            }
            _ => {}
        }
    }
    if !virgole {
        cambi.extend(punti_e_virgola.into_iter().map(|at| (at, at + 1, ",")));
    }
    if cambi.is_empty() {
        return Cow::Borrowed(input);
    }
    cambi.sort_by_key(|(inizio, _, _)| *inizio);
    let mut out = String::with_capacity(input.len());
    out.push('=');
    let mut fatto = 0;
    for (inizio, fine, testo) in cambi {
        out.push_str(&corpo[fatto..inizio]);
        out.push_str(testo);
        fatto = fine;
    }
    out.push_str(&corpo[fatto..]);
    Cow::Owned(out)
}

/// I nomi che la formula lega da sé, in maiuscolo: quelli che un `LET` alterna
/// ai valori e i parametri di un `LAMBDA`. L'ultimo argomento non lega: è ciò
/// che si calcola.
fn nomi_legati(tokens: &[Token]) -> Vec<String> {
    /// Una parentesi aperta: se è di `LET` o `LAMBDA`, e a che argomento è.
    struct Aperta {
        lega: Option<Lega>,
        argomento: usize,
    }
    #[derive(Clone, Copy)]
    enum Lega {
        Let,
        Lambda,
    }
    let pieni: Vec<&Tok> = tokens
        .iter()
        .map(|token| &token.tok)
        .filter(|tok| !matches!(tok, Tok::Space))
        .collect();
    let mut aperte: Vec<Aperta> = Vec::new();
    let mut matrici = 0usize;
    let mut nomi = Vec::new();
    for (indice, tok) in pieni.iter().enumerate() {
        match tok {
            Tok::LBrace => matrici += 1,
            Tok::RBrace => matrici = matrici.saturating_sub(1),
            Tok::Func(nome) => {
                let nome = nome.to_ascii_uppercase();
                // `_xlfn.LET` è la stessa funzione, com'è scritta nel file.
                let lega = match nome.rsplit('.').next() {
                    Some("LET") => Some(Lega::Let),
                    Some("LAMBDA") => Some(Lega::Lambda),
                    _ => None,
                };
                aperte.push(Aperta { lega, argomento: 0 });
            }
            Tok::LParen => aperte.push(Aperta {
                lega: None,
                argomento: 0,
            }),
            Tok::RParen => {
                aperte.pop();
            }
            Tok::Comma | Tok::Semicolon if matrici == 0 => {
                if let Some(aperta) = aperte.last_mut() {
                    aperta.argomento += 1;
                }
            }
            Tok::Word(parola) => {
                let da_solo = indice > 0
                    && matches!(
                        pieni[indice - 1],
                        Tok::Func(_) | Tok::Comma | Tok::Semicolon
                    )
                    && matches!(pieni.get(indice + 1), Some(Tok::Comma | Tok::Semicolon));
                let nome = match aperte.last() {
                    Some(Aperta {
                        lega: Some(Lega::Let),
                        argomento,
                    }) => argomento % 2 == 0,
                    Some(Aperta {
                        lega: Some(Lega::Lambda),
                        ..
                    }) => true,
                    _ => false,
                };
                if da_solo && nome && matrici == 0 {
                    nomi.push(parola.to_uppercase());
                }
            }
            _ => {}
        }
    }
    nomi
}

#[cfg(test)]
mod tests {
    use super::*;

    fn canonica(input: &str) -> String {
        formula_canonica(input, |_| false).into_owned()
    }

    #[test]
    fn i_nomi_italiani_diventano_quelli_del_file() {
        assert_eq!(canonica("=MEDIA(D2:D3)"), "=AVERAGE(D2:D3)");
        assert_eq!(canonica("=media(d2:d3)"), "=AVERAGE(d2:d3)");
        assert_eq!(canonica("=somma(A1:A3)*2"), "=SUM(A1:A3)*2");
        assert_eq!(
            canonica("=CONTA.PIÙ.SE(A:A,\"x\",B:B,\">1\")"),
            "=COUNTIFS(A:A,\"x\",B:B,\">1\")"
        );
        assert_eq!(canonica("=conta.più.se(A1:A2,1)"), "=COUNTIFS(A1:A2,1)");
        assert_eq!(
            canonica("=SE.ERRORE(CERCA.VERT(A1, Dati!A:B, 2, FALSO), \"\")"),
            "=IFERROR(VLOOKUP(A1, Dati!A:B, 2, FALSE), \"\")"
        );
        assert_eq!(canonica("=SE.NON.DISP.(A1,0)"), "=IFNA(A1,0)");
        assert_eq!(
            canonica("=E(VERO,O(A1,NON(B1)))"),
            "=AND(TRUE,OR(A1,NOT(B1)))"
        );
    }

    #[test]
    fn il_punto_e_virgola_fra_gli_argomenti_diventa_la_virgola() {
        assert_eq!(
            canonica("=SE(A1>2;\"sì\";\"no\")"),
            "=IF(A1>2,\"sì\",\"no\")"
        );
        assert_eq!(canonica("=SOMMA(A1;B1:B3)"), "=SUM(A1,B1:B3)");
        // Dentro una matrice il `;` separa le righe, e resta.
        assert_eq!(canonica("=SOMMA({1,2;3,4})"), "=SUM({1,2;3,4})");
        // Con una virgola accanto non si indovina: resta, e il motore lo dice.
        assert_eq!(canonica("=SOMMA(1,5;2)"), "=SUM(1,5;2)");
    }

    #[test]
    fn cio_che_non_e_un_nome_italiano_resta_com_e() {
        for formula in [
            "=AVERAGE(D2:D3)",
            "=SUM( A1 , 2 )",
            "=\"MEDIA(A1)\"&A1",
            "='MEDIA'!A1+1",
            "=MEDIAA(A1)",
            "=MAX(A1:A3)",
            "=A1+",
            "=Fogli!VERO",
        ] {
            assert_eq!(canonica(formula), formula, "{formula}");
        }
        // Un testo che non è una formula non si tocca.
        assert_eq!(canonica("MEDIA(A1)"), "MEDIA(A1)");
    }

    #[test]
    fn un_nome_proprio_vince_sul_nome_italiano() {
        // Un nome definito della cartella.
        assert_eq!(
            formula_canonica("=MEDIA(A1)+VERO", |nome| nome.eq_ignore_ascii_case("media")
                || nome.eq_ignore_ascii_case("vero")),
            "=MEDIA(A1)+VERO"
        );
        // Un nome di `LET` o di `LAMBDA`.
        assert_eq!(
            canonica("=LET(MEDIA,LAMBDA(x,x*2),MEDIA(3))"),
            "=LET(MEDIA,LAMBDA(x,x*2),MEDIA(3))"
        );
        assert_eq!(canonica("=LET(VERO,1,VERO+1)"), "=LET(VERO,1,VERO+1)");
        assert_eq!(
            canonica("=LAMBDA( vero , vero+1)(2)"),
            "=LAMBDA( vero , vero+1)(2)"
        );
    }

    #[test]
    fn i_valori_italiani_si_traducono_accanto_a_un_let_e_in_una_matrice() {
        assert_eq!(
            canonica("=LET(x;A1;SE(x>0;VERO;FALSO))"),
            "=LET(x,A1,IF(x>0,TRUE,FALSE))"
        );
        assert_eq!(
            canonica("=LET(VERO,FALSO,SE(VERO,1,FALSO))"),
            "=LET(VERO,FALSE,IF(VERO,1,FALSE))"
        );
        assert_eq!(canonica("={VERO;FALSO}"), "={TRUE;FALSE}");
        assert_eq!(canonica("=SOMMA({VERO,1})"), "=SUM({TRUE,1})");
    }

    #[test]
    fn una_colonna_di_un_intervallo_non_e_un_nome_proprio() {
        assert_eq!(canonica("=E(A1;SOMMA(E:E)>0)"), "=AND(A1,SUM(E:E)>0)");
        assert_eq!(canonica("=O(O:O)"), "=OR(O:O)");
    }

    #[test]
    fn la_tabella_traduce_in_funzioni_del_motore() {
        let mut visti = std::collections::HashSet::new();
        for (canonico, italiano) in ITALIANO {
            assert!(
                gridcraft_calc::is_known_function(canonico),
                "{canonico} non è una funzione del motore"
            );
            assert!(
                !gridcraft_calc::is_known_function(italiano),
                "{italiano} è già una funzione del motore"
            );
            assert_eq!(*italiano, italiano.to_uppercase(), "{italiano}");
            assert!(visti.insert(*italiano), "{italiano} due volte");
        }
    }
}
