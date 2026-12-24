//! **Le rinomine di un lotto, dette come servono a chi le applica**: ognuna dal
//! nome che la nota aveva prima del lotto a quello che ha adesso, e prima chi
//! libera un nome, poi chi lo prende.
//!
//! Il debouncer fonde le mosse dello stesso file con l'ora della prima, quindi
//! l'ordine in cui consegna non dice quale nome si è liberato prima: `x → t`,
//! `b → c`, `t → b` arrivano come `x → b`, `b → c`.

use std::collections::{BTreeMap, BTreeSet};

use camino::{Utf8Path, Utf8PathBuf};
use fub_kernel::Workspace;

use super::ExternalChange;

/// Il lotto riscritto, senza I/O. Un lotto con meno di due rinomine, e senza
/// cartelle, resta com'è.
pub(super) fn settle(ws: &Workspace, changes: &[ExternalChange]) -> Vec<ExternalChange> {
    let mut settled = Settled::default();
    for change in changes {
        match change {
            ExternalChange::Renamed { from, to } => settled.rename(ws, from, to),
            touched => settled.out.push(touched.clone()),
        }
    }
    free_names_first(settled.out)
}

#[derive(Default)]
struct Settled {
    out: Vec<ExternalChange>,
    /// Chi arriva sotto un nome in questo lotto, per posto in `out`.
    arrived: BTreeMap<Utf8PathBuf, usize>,
}

impl Settled {
    fn rename(&mut self, ws: &Workspace, from: &Utf8Path, to: &Utf8Path) {
        if ws.has_entry_at(from) || self.arrived.contains_key(from) {
            return self.rename_file(ws, from, to);
        }
        // Una cartella arriva come un path solo: le sue note cambiano nome una
        // per una, o i loro dati resterebbero sotto quello vecchio.
        let mut inside: BTreeSet<Utf8PathBuf> = ws.entries_inside(from).into_iter().collect();
        inside.extend(
            self.arrived
                .range(from.to_owned()..)
                .map(|(name, _)| name)
                .take_while(|name| name.starts_with(from))
                .cloned(),
        );
        if inside.is_empty() {
            self.out.push(renamed(from, to));
            return;
        }
        // Chi Fub non conosce ancora lo trova la camminata delle due cartelle.
        self.out.push(ExternalChange::Touched(from.to_owned()));
        self.out.push(ExternalChange::Touched(to.to_owned()));
        for path in inside {
            if let Ok(rest) = path.strip_prefix(from) {
                self.rename_file(ws, &path, &to.join(rest));
            }
        }
    }

    fn rename_file(&mut self, ws: &Workspace, from: &Utf8Path, to: &Utf8Path) {
        // Il vault conosceva una nota sotto `from`: è lei che cambia nome, anche
        // se il lotto ce ne ha già portata un'altra. Altrimenti è la mossa dopo
        // di chi ci è arrivato adesso.
        let earlier = (!ws.has_entry_at(from))
            .then(|| self.arrived.remove(from))
            .flatten();
        let slot = match earlier {
            Some(slot) => {
                if let ExternalChange::Renamed { from: origin, .. } = &self.out[slot] {
                    let origin = origin.clone();
                    self.out[slot] = match origin == to {
                        true => ExternalChange::Touched(origin),
                        false => renamed(&origin, to),
                    };
                }
                self.out.push(ExternalChange::Touched(from.to_owned()));
                slot
            }
            None => {
                self.out.push(renamed(from, to));
                self.out.len() - 1
            }
        };
        self.arrived.insert(to.to_owned(), slot);
    }
}

fn renamed(from: &Utf8Path, to: &Utf8Path) -> ExternalChange {
    ExternalChange::Renamed {
        from: from.to_owned(),
        to: to.to_owned(),
    }
}

/// Mette ogni rinomina dopo quella che libera il suo nome nuovo; il resto non si
/// sposta. Un giro chiuso (`a → b`, `b → a`) non ha un primo: resta com'è, e chi
/// applica trova i due nomi occupati.
fn free_names_first(changes: Vec<ExternalChange>) -> Vec<ExternalChange> {
    let mut leaving: BTreeMap<&Utf8Path, usize> = BTreeMap::new();
    for (index, change) in changes.iter().enumerate() {
        if let ExternalChange::Renamed { from, .. } = change {
            leaving.insert(from, index);
        }
    }
    let mut placed = vec![false; changes.len()];
    let mut order: Vec<usize> = Vec::with_capacity(leaving.len());
    for start in 0..changes.len() {
        let mut route = Vec::new();
        let mut next = Some(start);
        while let Some(index) = next.filter(|index| !placed[*index]) {
            let ExternalChange::Renamed { to, .. } = &changes[index] else {
                break;
            };
            placed[index] = true;
            route.push(index);
            next = leaving.get(to.as_path()).copied();
        }
        order.extend(route.into_iter().rev());
    }
    let mut order = order.into_iter();
    changes
        .iter()
        .map(|change| match change {
            ExternalChange::Renamed { .. } => {
                changes[order.next().expect("un posto per rinomina")].clone()
            }
            touched => touched.clone(),
        })
        .collect()
}
