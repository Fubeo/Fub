//! Lo spessore del pennello di un tratto, letto e cambiato nel suo testo.

use fub_ink_codec::brush::InkBrush;

use crate::js::js_number;

/// Lo spessore del pennello, in unità dell'ancora.
pub(super) fn brush_size(brush: &InkBrush) -> f64 {
    match brush {
        InkBrush::Pf1(brush) => brush.size,
        InkBrush::Nib1(brush) => brush.size,
    }
}

/// Il pennello `brush` con lo spessore `size`: la voce `size=` cambia al suo
/// posto (o, se manca, entra dopo il nome dell'algoritmo), le altre restano
/// come sono scritte. Il risultato si deve rileggere.
pub(super) fn resized_brush(brush: &str, size: f64) -> Result<String, String> {
    let value = format!("size={}", js_number(size));
    // Le voci si separano come le legge `InkBrush::parse`: con uno spazio
    // qualunque di XML, anche una tabulazione o un a capo.
    let blank = |c: char| matches!(c, ' ' | '\t' | '\n' | '\r');
    let mut entries = Vec::new();
    let mut at = 0;
    for piece in brush.split(blank) {
        if !piece.is_empty() {
            entries.push(at..at + piece.len());
        }
        at += piece.len() + 1;
    }
    let mut text = brush.to_owned();
    match entries
        .iter()
        .find(|entry| brush[(*entry).clone()].starts_with("size="))
    {
        Some(entry) => text.replace_range(entry.clone(), &value),
        None => {
            let name = entries.first().map_or(brush.len(), |entry| entry.end);
            text.insert_str(name, &format!(" {value}"));
        }
    }
    InkBrush::parse(&text)
        .map_err(|error| format!("the brush does not take the new size ({error})"))?;
    Ok(text)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_brush_size_changes_in_place() {
        let pf1 = "pf1 size=3 thinning=0.5 pen=ballpoint";
        assert_eq!(
            resized_brush(pf1, 6.5).unwrap(),
            "pf1 size=6.5 thinning=0.5 pen=ballpoint"
        );
        assert_eq!(
            resized_brush("pf1 thinning=0.5", 2.0).unwrap(),
            "pf1 size=2 thinning=0.5"
        );
        assert_eq!(resized_brush("pf1", 2.0).unwrap(), "pf1 size=2");
        assert_eq!(
            resized_brush("nib1 size=12 tip=1", 4.0).unwrap(),
            "nib1 size=4 tip=1"
        );
        // Un pennello scritto da altri con tabulazioni o a capo.
        assert_eq!(
            resized_brush("pf1\tsize=3\tthinning=0.2\n pen=ballpoint", 6.0).unwrap(),
            "pf1\tsize=6\tthinning=0.2\n pen=ballpoint"
        );
        assert_eq!(
            resized_brush("pf1\tthinning=0.2", 2.0).unwrap(),
            "pf1 size=2\tthinning=0.2"
        );
        assert!(resized_brush(pf1, 0.0).is_err());
    }
}
