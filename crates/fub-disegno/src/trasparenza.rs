//! L'opacità, la fusione e l'isolamento scritti su un elemento: l'attributo `opacity` e le
//! dichiarazioni `mix-blend-mode` e `isolation` dello `style` (`docs/reference/scene-format.md`).

use serde_json::{json, Map, Value};
use vectorcraft_color::BlendMode;
use vectorcraft_doc::Node;

use crate::apertura::{valore, Attributo};
use crate::differenza::numero;

/// Che cosa cambia di un elemento; `None` resta com'è. L'opacità va da 0 a 1.
#[derive(Clone, Copy, Debug, Default)]
pub(crate) struct Cambio {
    pub opacita: Option<f64>,
    pub fusione: Option<BlendMode>,
    pub isolamento: Option<bool>,
}

impl Cambio {
    pub(crate) fn vuoto(&self) -> bool {
        self.opacita.is_none() && self.fusione.is_none() && self.isolamento.is_none()
    }

    /// Vero se ogni valore nuovo è quello di chi non scrive niente.
    pub(crate) fn toglie_soltanto(&self) -> bool {
        self.opacita.is_none_or(|o| o >= 1.0)
            && self.fusione.is_none_or(|f| f == BlendMode::Normal)
            && self.isolamento != Some(true)
    }
}

/// L'opacità e lo `style` scritti su un elemento.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Trasparenza {
    /// L'attributo `opacity`.
    opacita: Option<String>,
    stile: String,
}

impl Trasparenza {
    pub(crate) fn di(attr: &[Attributo]) -> Option<Box<Self>> {
        let (opacita, stile) = (valore(attr, "opacity"), valore(attr, "style"));
        (opacita.is_some() || stile.is_some()).then(|| {
            Box::new(Self {
                opacita: opacita.map(str::to_string),
                stile: stile.unwrap_or_default().to_string(),
            })
        })
    }

    /// Ciò che lo `style` dichiara per `nome`; di due dichiarazioni vale l'ultima.
    fn nello_stile(&self, nome: &str) -> Option<&str> {
        let coppie = self.stile.split(';').filter_map(|d| d.split_once(':'));
        let mut sue = coppie.filter(|(n, _)| n.trim() == nome);
        sue.next_back().map(|(_, v)| v.trim())
    }

    /// L'opacità, la fusione e l'isolamento che l'elemento dice; `None` per uno che non si legge.
    fn valori(&self) -> (Option<f64>, Option<BlendMode>, Option<bool>) {
        let opacita = self.nello_stile("opacity").or(self.opacita.as_deref());
        let isolamento = match self.nello_stile("isolation") {
            None | Some("auto") => Some(false),
            Some("isolate") => Some(true),
            Some(_) => None,
        };
        (
            opacita.map_or(Some(1.0), frazione),
            (self.nello_stile("mix-blend-mode")).map_or(Some(BlendMode::Normal), BlendMode::parse),
            isolamento,
        )
    }

    /// Dà a `nodo` ciò che l'elemento dice; un valore che non si legge lascia quello del nodo.
    pub(crate) fn sul_nodo(&self, nodo: &mut Node) {
        let (opacita, fusione, isolamento) = self.valori();
        nodo.opacity = opacita.map_or(nodo.opacity, |o| o as f32);
        nodo.blend = fusione.unwrap_or(nodo.blend);
        nodo.isolate = isolamento.unwrap_or(nodo.isolate);
    }

    /// Gli attributi che dicono il `cambio`: `opacity`, e lo `style` con le altre dichiarazioni
    /// come sono scritte. Gli altri tre sono i valori di prima come li vede il motore: se
    /// l'elemento ne dice un altro, quello che vale viene da un foglio di stile, e un attributo
    /// non lo cambierebbe.
    pub(crate) fn con(
        &self,
        cambio: &Cambio,
        (opacita, fusione, isolamento): (f64, BlendMode, bool),
    ) -> Result<Map<String, Value>, &'static str> {
        let (o, f, i) = self.valori();
        let scritti = (cambio.opacita.is_none() || o.is_some_and(|o| (o - opacita).abs() < 1e-3))
            && (cambio.fusione.is_none() || f == Some(fusione))
            && (cambio.isolamento.is_none() || i == Some(isolamento));
        if !scritti {
            return Err("l'opacità o la fusione non è scritta sull'elemento: non si cambia");
        }
        let mut attrs = Map::new();
        let mut via = Vec::new();
        let mut nuove = Vec::new();
        if let Some(o) = cambio.opacita {
            let scritta = numero(o, 3);
            let piena = scritta == "1";
            if !piena || self.opacita.is_some() {
                attrs.insert(
                    "opacity".into(),
                    if piena { Value::Null } else { json!(scritta) },
                );
            }
            via.push("opacity");
        }
        if let Some(f) = cambio.fusione {
            via.push("mix-blend-mode");
            if f != BlendMode::Normal {
                nuove.push(format!("mix-blend-mode: {}", nome_css(f)));
            }
        }
        if let Some(i) = cambio.isolamento {
            via.push("isolation");
            if i {
                nuove.push("isolation: isolate".to_string());
            }
        }
        if !nuove.is_empty() || via.iter().any(|n| self.nello_stile(n).is_some()) {
            let altre = (self.stile.split(';'))
                .filter(|d| !via.contains(&d.split(':').next().unwrap_or_default().trim()))
                .collect::<Vec<_>>()
                .join(";");
            let altre = if nuove.is_empty() {
                altre.trim()
            } else {
                altre.trim_matches([';', ' '])
            };
            let stile = (Some(altre).filter(|a| !a.is_empty()).into_iter())
                .chain(nuove.iter().map(String::as_str))
                .collect::<Vec<_>>()
                .join("; ");
            attrs.insert("style".into(), json!(Some(stile).filter(|s| !s.is_empty())));
        }
        Ok(attrs)
    }
}

/// Un'opacità di SVG, numero o percentuale, fra 0 e 1.
fn frazione(v: &str) -> Option<f64> {
    let (cifre, misura) = v.trim().strip_suffix('%').map_or((v, 1.0), |c| (c, 100.0));
    let n: f64 = cifre.trim().parse().ok()?;
    n.is_finite().then(|| (n / misura).clamp(0.0, 1.0))
}

/// Il nome di una fusione in CSS: l'etichetta del motore minuscola, coi trattini.
pub(crate) fn nome_css(f: BlendMode) -> String {
    f.label().to_ascii_lowercase().replace(' ', "-")
}
