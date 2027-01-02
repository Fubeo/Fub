//! Le scritte delle misure del motore, dalle sue unità a quelle della scena.
//!
//! Il motore scrive le lunghezze nell'unità del suo documento, che in Fub è sempre quella di serie
//! (`12.50 pt`). La copia però misura nella scala della radice, e un'unità della scena vale un pixel:
//! qui il numero torna alla scena e la sigla diventa `px`. L'unità scelta per il documento
//! (`fub:units`) la mette il client, come per ogni altra misura.

use vectorcraft_geom::Affine;

use super::forme::scala;

/// `testo` con ogni lunghezza `N pt` e ogni area `N pt²` nella scena, in `px`. Il resto (i nomi, gli
/// angoli, le percentuali) resta com'è.
pub(super) fn in_scena(testo: &str, radice: Affine) -> String {
    let k = scala(radice);
    if !k.is_finite() || k <= 0.0 {
        return testo.into();
    }
    let mut fuori = String::with_capacity(testo.len());
    let mut resto = testo;
    while let Some(i) = resto.find(" pt") {
        let (prima, dopo) = (&resto[..i], &resto[i + 3..]);
        let da = prima
            .rfind(|c: char| !(c.is_ascii_digit() || matches!(c, '.' | '-')))
            .map_or(0, |j| {
                j + prima[j..].chars().next().map_or(1, char::len_utf8)
            });
        let area = dopo.starts_with('²');
        let intera = area || !dopo.starts_with(char::is_alphanumeric);
        match prima[da..].parse::<f64>() {
            Ok(v) if intera => {
                let v = if area { v / (k * k) } else { v / k };
                fuori.push_str(&prima[..da]);
                fuori.push_str(&format!("{v:.2} px"));
            }
            _ => {
                fuori.push_str(prima);
                fuori.push_str(" pt");
            }
        }
        resto = dopo;
    }
    fuori.push_str(resto);
    fuori
}

/// La scritta accanto al puntatore. Quella senza un nome («100 mm») è il numero di una quota, già
/// nell'unità del suo stile: resta com'è.
pub(super) fn accanto(testo: &str, radice: Affine) -> String {
    if testo.contains(": ") {
        in_scena(testo, radice)
    } else {
        testo.into()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn le_lunghezze_tornano_nella_scena_e_il_resto_resta() {
        let uno = Affine::IDENTITY;
        assert_eq!(
            accanto(
                "D: 50.00 pt\nAngle: 53.1°\ndX: 30.00 pt\ndY: -40.00 pt",
                uno
            ),
            "D: 50.00 px\nAngle: 53.1°\ndX: 30.00 px\ndY: -40.00 px"
        );
        // Un file in unità fisiche: il motore ha 0,75 punti per pixel.
        let fisica = Affine::scale(0.75);
        assert_eq!(
            accanto("W: 75.00 pt\nH: 7.50 pt", fisica),
            "W: 100.00 px\nH: 10.00 px"
        );
        assert_eq!(accanto("Area: 56.25 pt²", fisica), "Area: 100.00 px²");
        assert_eq!(
            accanto("In: 7.50 pt at 30.0°", fisica),
            "In: 10.00 px at 30.0°"
        );
        assert_eq!(accanto("Δ: 7.50 pt", fisica), "Δ: 10.00 px");
        assert_eq!(in_scena("7.50 pt", fisica), "10.00 px");
        assert_eq!(
            accanto("W: 120.0%\nH: 80.0%", fisica),
            "W: 120.0%\nH: 80.0%"
        );
        // Il numero di una quota è nel suo stile.
        assert_eq!(accanto("100 pt", fisica), "100 pt");
        assert_eq!(accanto("100.00 mm", fisica), "100.00 mm");
    }
}
