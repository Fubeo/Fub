//! Le ancore dei blocchi chiusi quando manca la proiezione che li segna (il
//! salvataggio di un pacchetto): si cercano per allineamento con la base, così
//! un blocco uguale altrove nel documento non prende il posto di quello chiuso.

use std::collections::{BTreeMap, BTreeSet};
use std::ops::Bound;

use wordcraft_doc::Document;

use super::{aligned, same_block};

/// I blocchi chiusi della base ritrovati nel documento voluto per allineamento:
/// una sottosequenza comune dei due corpi, con i blocchi chiusi che prevalgono
/// sui vicini uguali soltanto quando il posto nel voluto è certo. Dà il primo
/// blocco chiuso che il voluto ha tolto o cambiato.
pub(crate) fn aligned_anchors(
    locked: &BTreeSet<usize>,
    base: &Document,
    wanted: &Document,
) -> Result<Vec<(usize, usize)>, usize> {
    if locked.is_empty() {
        return Ok(Vec::new());
    }
    let mut pairs: BTreeMap<usize, usize> = crate::diff::common(&aligned(base), &aligned(wanted))
        .into_iter()
        .collect();

    // Un blocco chiuso può mancare da `pairs` perché un vicino uguale ha preso
    // il suo posto: vince quello chiuso, i cui byte si perderebbero. Prima
    // dall'ultimo al primo, guardando la coppia più vicina prima di `b`: se
    // anche `p` è chiuso il suo turno arriva più avanti nello stesso giro.
    // Non si inserisce mai fuori ordine: fra `p` e `b` non c'è nessuna coppia,
    // per la scelta della più vicina.
    for &b in locked.iter().rev() {
        if pairs.contains_key(&b) {
            continue;
        }
        let Some((p, w)) = pairs.range(..b).next_back().map(|(&p, &w)| (p, w)) else {
            continue;
        };
        if !same_block(base, &base.body[p], base, &base.body[b]) {
            continue;
        }
        let run = (p + 1..b).all(|k| same_block(base, &base.body[k], base, &base.body[b]));
        let touches = pairs.get(&(b + 1)) == Some(&(w + 1))
            || (b + 1 == base.body.len() && w + 1 == wanted.body.len());
        if run || touches {
            pairs.remove(&p);
            pairs.insert(b, w);
        }
    }

    // Poi dal primo all'ultimo, guardando la coppia più vicina dopo `b`. Anche
    // qui fra `b` e `n` non c'è nessuna coppia, per la scelta della più vicina,
    // quindi lo spostamento conserva l'ordine di `pairs`.
    for &b in locked {
        if pairs.contains_key(&b) {
            continue;
        }
        let Some((n, w)) = pairs
            .range((Bound::Excluded(b), Bound::Unbounded))
            .next()
            .map(|(&n, &w)| (n, w))
        else {
            continue;
        };
        if !same_block(base, &base.body[n], base, &base.body[b]) {
            continue;
        }
        let run = (b + 1..n).all(|k| same_block(base, &base.body[k], base, &base.body[b]));
        let touches =
            (b == 0 && w == 0) || (b > 0 && w > 0 && pairs.get(&(b - 1)) == Some(&(w - 1)));
        if run || touches {
            pairs.remove(&n);
            pairs.insert(b, w);
        }
    }

    locked
        .iter()
        .map(|&b| pairs.get(&b).map(|&w| (b, w)).ok_or(b))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(texts: &[&str]) -> Document {
        let mut document = Document::new();
        document.body = texts
            .iter()
            .map(|text| {
                let mut paragraph = wordcraft_doc::Paragraph::new();
                paragraph.text = text.to_string();
                wordcraft_doc::para_block(paragraph)
            })
            .collect();
        document
    }

    /// Un blocco chiuso che nel modello appare vuoto non salta sul paragrafo
    /// vuoto in cima al documento.
    #[test]
    fn un_blocco_chiuso_uguale_a_uno_prima_resta_al_suo_posto() {
        let base = body(&["", "AAA", "", "BBB"]);
        let wanted = body(&["", "AAA", "", "BBB!"]);
        let locked = BTreeSet::from([2]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(2, 2)]));
    }

    /// Due blocchi uguali di fila, il secondo chiuso, uno tolto: tiene i byte
    /// di quello chiuso.
    #[test]
    fn fra_due_blocchi_uguali_vince_il_secondo_chiuso() {
        let base = body(&["", "", "fine"]);
        let wanted = body(&["", "fine"]);
        let locked = BTreeSet::from([1]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(1, 0)]));
    }

    /// Due blocchi uguali di fila, il primo chiuso, uno tolto: tiene i byte di
    /// quello chiuso.
    #[test]
    fn fra_due_blocchi_uguali_vince_il_primo_chiuso() {
        let base = body(&["", "", "fine"]);
        let wanted = body(&["", "fine"]);
        let locked = BTreeSet::from([0]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(0, 0)]));
    }

    /// Anche se il paragrafo prima cambia e un uguale lontano sparisce, il
    /// blocco chiuso che tocca la coppia dopo resta certo.
    #[test]
    fn un_blocco_chiuso_che_tocca_la_coppia_dopo_si_ritrova() {
        let base = body(&["", "AAA", "", "BBB"]);
        let wanted = body(&["AAA!", "", "BBB"]);
        let locked = BTreeSet::from([2]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(2, 1)]));
    }

    /// Un blocco chiuso tolto rifiuta il salvataggio invece di spostarsi su un
    /// blocco uguale lontano.
    #[test]
    fn un_blocco_chiuso_tolto_dà_errore() {
        let base = body(&["", "AAA", "", "BBB"]);
        let wanted = body(&["", "AAA", "BBB"]);
        let locked = BTreeSet::from([2]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Err(2));
    }

    /// Un blocco chiuso tolto con il vicino cambiato non prende il posto di un
    /// blocco uguale separato da un altro paragrafo.
    #[test]
    fn un_blocco_chiuso_tolto_con_vicino_cambiato_non_prende_un_uguale_lontano() {
        let base = body(&["", "AAA", "", "BBB"]);
        let wanted = body(&["", "AAA!", "BBB"]);
        let locked = BTreeSet::from([2]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Err(2));
    }

    /// Due blocchi chiusi di fila in una sequenza di uguali si spostano in
    /// cascata e si ritrovano entrambi.
    #[test]
    fn due_blocchi_chiusi_di_seguito_vincono_entrambi_nella_fila_di_uguali() {
        let base = body(&["", "", "", "fine"]);
        let wanted = body(&["", "", "fine"]);
        let locked = BTreeSet::from([1, 2]);
        assert_eq!(
            aligned_anchors(&locked, &base, &wanted),
            Ok(vec![(1, 0), (2, 1)])
        );
    }

    /// Due blocchi chiusi non possono condividere l'unico blocco uguale rimasto.
    #[test]
    fn due_blocchi_chiusi_in_una_coppia_sola_danno_errore() {
        let base = body(&["", "", "fine"]);
        let wanted = body(&["", "fine"]);
        let locked = BTreeSet::from([0, 1]);
        assert!(aligned_anchors(&locked, &base, &wanted).is_err());
    }

    /// Senza blocchi chiusi l'allineamento non serve e non dà ancore.
    #[test]
    fn senza_blocchi_chiusi_non_chiede_nessuna_ancora() {
        let base = body(&["uno"]);
        let wanted = body(&["due"]);
        let locked = BTreeSet::new();
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![]));
    }

    /// Quando la sottosequenza comune prende il suffisso, il secondo giro
    /// sposta la coppia indietro sul blocco chiuso.
    #[test]
    fn fra_due_blocchi_uguali_il_secondo_giro_ritrova_il_primo_chiuso() {
        let base = body(&["X", "", "", "Y"]);
        let wanted = body(&["X!", "", "Y"]);
        let locked = BTreeSet::from([1]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(1, 1)]));
    }

    /// Un blocco chiuso in fondo al corpo che coincide con l'ultimo del voluto
    /// resta certo anche se prima c'è un blocco uguale lontano.
    #[test]
    fn un_blocco_chiuso_in_fondo_al_corpo_si_ritrova() {
        let base = body(&["", "AAA", ""]);
        let wanted = body(&["AAA!", ""]);
        let locked = BTreeSet::from([2]);
        assert_eq!(aligned_anchors(&locked, &base, &wanted), Ok(vec![(2, 1)]));
    }
}
