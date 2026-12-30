//! Le misure di una forma coi parametri (`fub:geom`) portate dove la forma è
//! andata.
//!
//! Il corpo espanso scrive la grafica già nello spazio del genitore. Il
//! motore però tiene `fub:geom` com'era nel file: lasciato lì, il primo
//! ritocco ridisegnerebbe la freccia, il connettore curvo o la linea a
//! spessore variabile nel posto e nella grandezza di prima.

use fub_scene::connectors::{read_connector_geom, ConnectorKind};
use fub_scene::parametric::{read_polygonal, Polygonal, PolygonalShape};
use fub_scene::varwidth::read_var_width;
use vectorcraft_geom::{Affine, Point};

use crate::differenza::numero;

/// I decimali del corpo espanso: `fub:geom` dice gli stessi punti di `d`.
const DECIMALI: usize = 3;
/// Quanto una matrice può scostarsi da una similitudine, o da una che tiene
/// dritti gli assi.
const VICINO: f64 = 1e-6;

/// `geom` della forma `shape` dopo la matrice `t`; `None` se la forma non sa
/// dire com'è diventata (un poligono schiacciato, un gomito girato): resta un
/// tracciato, col suo `d`.
pub(crate) fn mossa(shape: &str, geom: &str, t: Affine) -> Option<String> {
    if !t.is_finite() || t.determinant().abs() <= 1e-12 {
        return None;
    }
    if quasi(t, Affine::IDENTITY) {
        return Some(geom.to_string());
    }
    match shape {
        "arrow" => {
            // Quattro numeri, come un connettore dritto.
            let g = read_connector_geom(&format!("straight {geom}"))?;
            Some(punti(&g.points, t))
        }
        "connector" => {
            let g = read_connector_geom(geom)?;
            let parola = match g.kind {
                ConnectorKind::Straight => "straight",
                ConnectorKind::Curved => "curved",
                ConnectorKind::Elbow if assi_dritti(t) => "elbow",
                ConnectorKind::Elbow => return None,
            };
            Some(format!("{parola} {}", punti(&g.points, t)))
        }
        "polygon" | "star" => {
            let (k, gradi) = similitudine(t)?;
            let p = read_polygonal(PolygonalShape::parse(shape)?, geom)?;
            Some(poligono(p, t, k, gradi))
        }
        "width" => {
            let (k, gradi) = similitudine(t)?;
            crate::profilo::mossa(&read_var_width(geom)?, t, k, gradi)
        }
        _ => None,
    }
}

fn poligono(p: Polygonal, t: Affine, k: f64, gradi: f64) -> String {
    let c = t * Point::new(p.cx, p.cy);
    let mut numeri = vec![c.x, c.y, p.r * k, f64::from(p.count)];
    numeri.extend(p.ratio);
    numeri.extend([p.rotation + gradi, p.corner * k]);
    let scritti: Vec<String> = numeri.into_iter().map(|v| numero(v, DECIMALI)).collect();
    scritti.join(" ")
}

fn punti(punti: &[[f64; 2]], t: Affine) -> String {
    let scritti: Vec<String> = punti
        .iter()
        .map(|p| t * Point::new(p[0], p[1]))
        .map(|p| format!("{} {}", numero(p.x, DECIMALI), numero(p.y, DECIMALI)))
        .collect();
    scritti.join(" ")
}

/// La scala e i gradi (in senso orario sullo schermo) di `t`, se tiene le
/// proporzioni e non specchia.
fn similitudine(t: Affine) -> Option<(f64, f64)> {
    let [a, b, c, d, ..] = t.as_coeffs();
    let k = a.hypot(b);
    let tiene = (a - d).abs() <= VICINO * k && (b + c).abs() <= VICINO * k;
    (k > 0.0 && tiene).then(|| (k, b.atan2(a).to_degrees()))
}

fn assi_dritti(t: Affine) -> bool {
    let [a, b, c, d, ..] = t.as_coeffs();
    let k = a.abs().max(b.abs()).max(c.abs()).max(d.abs()) * VICINO;
    (b.abs() <= k && c.abs() <= k) || (a.abs() <= k && d.abs() <= k)
}

fn quasi(a: Affine, b: Affine) -> bool {
    let coppie = a.as_coeffs().into_iter().zip(b.as_coeffs());
    coppie.into_iter().all(|(a, b)| (a - b).abs() <= VICINO)
}

#[cfg(test)]
mod prove {
    use super::*;

    #[test]
    fn le_misure_seguono_la_forma() {
        let sposta = Affine::translate((10.0, 5.0));
        let doppia = Affine::scale(2.0);
        let gira = Affine::rotate(std::f64::consts::FRAC_PI_2);
        let schiaccia = Affine::scale_non_uniform(2.0, 1.0);
        let obliqua = Affine::rotate(0.3);
        let casi: [(&str, &str, Affine, Option<&str>); 13] = [
            ("arrow", "1 2 3 4", Affine::IDENTITY, Some("1 2 3 4")),
            ("arrow", "1 2 3 4", sposta, Some("11 7 13 9")),
            ("arrow", "1 2 3 4", schiaccia, Some("2 2 6 4")),
            ("arrow", "1 2 3", sposta, None),
            (
                "connector",
                "straight 0 0 9 0",
                gira,
                Some("straight 0 0 0 9"),
            ),
            (
                "connector",
                "curved 0 0 1 0 2 0 3 0",
                obliqua,
                Some("curved 0 0 0.955 0.296 1.911 0.591 2.866 0.887"),
            ),
            (
                "connector",
                "elbow 0 0 9 0 9 5",
                schiaccia,
                Some("elbow 0 0 18 0 18 5"),
            ),
            ("connector", "elbow 0 0 9 0 9 5", obliqua, None),
            (
                "star",
                "10 20 8 5 0.5 0 1",
                doppia,
                Some("20 40 16 5 0.5 0 2"),
            ),
            (
                "star",
                "10 20 8 5 0.5 0 1",
                gira,
                Some("-20 10 8 5 0.5 90 1"),
            ),
            ("polygon", "10 20 8 6 0 0", schiaccia, None),
            ("polygon", "10 20 8 6 0 0", Affine::FLIP_Y, None),
            ("sconosciuta", "1 2", sposta, None),
        ];
        for (forma, geom, t, atteso) in casi {
            assert_eq!(mossa(forma, geom, t).as_deref(), atteso, "{forma} {geom}");
        }
    }

    #[test]
    fn una_linea_a_spessore_variabile_porta_profilo_e_linea() {
        let geom = "round round 0 1 1 1 2 2 M0 0 L10 0";
        let v = read_var_width(geom);
        let mossa = mossa(
            "width",
            geom,
            Affine::translate((3.0, 4.0)) * Affine::scale(2.0),
        );
        if let Some(v) = v {
            let ora = read_var_width(&mossa.unwrap()).unwrap();
            assert_eq!(ora.spine, "M3 4 L23 4");
            assert_eq!(ora.profile[0][1], v.profile[0][1] * 2.0);
        } else {
            panic!("la grammatica dello spessore variabile è cambiata: {geom}");
        }
    }
}
