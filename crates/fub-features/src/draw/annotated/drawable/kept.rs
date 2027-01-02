//! Le immagini che restano in memoria fino alla fine della pagina.
//!
//! `hayro` prepara un'immagine ogni volta che la disegna, e tiene tutte quelle
//! preparate finché la pagina non è finita. Una che si vede più grande di
//! com'è tiene i suoi pixel; una che si stringe, anche da un lato solo, tiene
//! quelli che occupa sulla pagina, anche fuori dal foglio, fino a [`SIDE`] per
//! lato.

use super::content::Matrix;
use super::images::{MEMORY, PIXELS};

/// Il lato più lungo che `hayro` dà a un'immagine quando la stringe.
const SIDE: f64 = 32_767.0;

/// Quanto sono grandi, nelle unità di chi le disegna, le immagini con lo
/// stesso nome.
#[derive(Clone, Default)]
pub(super) struct Spread {
    count: f64,
    area: f64,
    sides: f64,
    wide: f64,
    tall: f64,
}

impl Spread {
    /// Un'immagine disegnata con `matrix`.
    pub(super) fn add(&mut self, matrix: &Matrix) {
        let [a, b, c, d, ..] = *matrix;
        let (wide, tall) = (a.hypot(b), c.hypot(d));
        self.count += 1.0;
        self.area += wide * tall;
        self.sides += wide + tall;
        self.wide = self.wide.max(wide);
        self.tall = self.tall.max(tall);
    }
}

/// Le immagini `spread`, ognuna di `width` × `height` pixel.
pub(super) struct Picture {
    pub(super) spread: Spread,
    pub(super) width: f64,
    pub(super) height: f64,
}

impl Picture {
    /// I pixel che tengono tutte insieme, ingrandite al più `scale` volte;
    /// l'errore dice che una da sola è già troppo.
    pub(super) fn kept(&self, scale: f64) -> Result<f64, String> {
        let Spread {
            count,
            area,
            sides,
            wide,
            tall,
        } = self.spread;
        let side = |length: f64| (length * scale + 1.0).min(SIDE);
        let own = self.width * self.height;
        // Si stringe un lato alla volta: a metà del lavoro uno è già quello
        // sulla pagina, l'altro ancora quello dell'immagine.
        let halfway = (self.width * side(tall)).max(self.height * side(wide));
        if 4.0 * (own + halfway) > MEMORY {
            return Err("an image needs too much memory".to_string());
        }
        // Quanto occupano sulla pagina vale sempre, ma di una piccola molto
        // ingrandita è troppo.
        let placed = area * scale * scale + sides * scale + count;
        Ok(placed.min(count * own.max(halfway)))
    }
}

/// Se `pixels` possono restare in memoria fino alla fine della pagina: tanti
/// quanti può averne un'immagine sola.
pub(super) fn fits(pixels: f64) -> Result<(), String> {
    // Così anche un numero che non è un numero è troppo.
    if pixels <= PIXELS {
        Ok(())
    } else {
        Err("its images need too much memory".to_string())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn picture(width: f64, height: f64, drawn: &[[f64; 2]]) -> Picture {
        let mut spread = Spread::default();
        for [wide, tall] in drawn {
            spread.add(&[*wide, 0.0, 0.0, *tall, 0.0, 0.0]);
        }
        Picture {
            spread,
            width,
            height,
        }
    }

    #[test]
    fn an_image_keeps_its_pixels_or_those_of_the_page() {
        // Una foto in tanti posti piccoli tiene poco più di quei posti.
        let small = picture(3000.0, 2000.0, &[[10.0, 10.0]; 100]);
        assert_eq!(small.kept(2.0), Ok(100.0 * 21.0 * 21.0));
        // Un punto grande quanto la pagina resta piccolo.
        let point = picture(1.0, 1.0, &[[5000.0, 5000.0]]);
        assert!(point.kept(2.0).is_ok_and(|kept| kept <= SIDE));
        // Una scansione A0 a 600 punti per pollice tiene la pagina.
        let scan = picture(19_866.0, 28_087.0, &[[4800.0, 6800.0]]).kept(1.0);
        assert!(scan.is_ok_and(|kept| kept < 33_000_000.0));
    }

    #[test]
    fn an_image_pulled_on_one_side_has_a_limit() {
        let line = |width| picture(width, 1.0, &[[100.0, 1e9]]).kept(1.0);
        assert!(line(40_000.0).is_ok());
        assert!(line(60_000.0).is_err());
        assert!(fits(PIXELS).is_ok() && fits(PIXELS * 1.1).is_err() && fits(f64::NAN).is_err());
    }
}
