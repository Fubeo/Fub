//! **Più rinomine da fuori in un lotto solo**: i dati per-documento, le icone e
//! le bozze seguono la loro nota in qualunque ordine arrivino, e ciò che non
//! può seguire non si cancella.
//!
//! Il debouncer fonde le mosse dello stesso file (`a → t`, `t → b`) in una con
//! l'ora della prima: in un lotto ogni rinomina va dal nome che la nota aveva
//! prima a quello che ha adesso, e l'ordine non dice quale nome si è liberato
//! per primo.

use camino::{Utf8Path, Utf8PathBuf};
use fub_abi::rules::doc_data;

use crate::watcher::{ExternalChange, ExternalSync};
use crate::{Host, NoWatcher};

struct Bench {
    _dir: tempfile::TempDir,
    root: Utf8PathBuf,
}

const NOTES: [&str; 6] = [
    "a.md",
    "b.md",
    "c.md",
    "altra.md",
    "Schede/1.md",
    "Schede/2.md",
];

impl Bench {
    /// Ogni nota ha i dati di un componente e un'icona, e tutti e due dicono di
    /// chi sono.
    fn new() -> (Self, Host) {
        let dir = tempfile::tempdir().expect("tempdir");
        // Canonica, come la nomina l'host: i path di un lotto partono da lì, e
        // quelli di un'altra forma (su Windows il nome corto) sono di fuori.
        let root = dir.path().canonicalize().expect("la radice");
        let root = Utf8PathBuf::from_path_buf(root).expect("utf8");
        std::fs::create_dir_all(root.join("Schede")).expect("cartella");
        for doc in NOTES {
            std::fs::write(root.join(doc), format!("# Nota {doc}\n")).expect("nota");
            let space = Self::spaces(&root).join(doc_data::encode(doc));
            std::fs::create_dir_all(&space).expect("spazio");
            std::fs::write(space.join("appunto"), doc).expect("dati");
        }
        let bench = Bench { _dir: dir, root };
        let host = bench.open();
        for doc in NOTES {
            host.set_icon(None, doc, Some(doc.to_owned()))
                .expect("icona");
        }
        (bench, host)
    }

    fn spaces(root: &Utf8Path) -> Utf8PathBuf {
        root.join(".fub/data/plugins/test.appiccicoso")
            .join(doc_data::DOC_SPACE)
    }

    fn open(&self) -> Host {
        let host = Host::new().with_watcher(Box::new(NoWatcher));
        host.open(&self.root).expect("il vault si apre");
        host.wait_indexed(None).expect("l'apertura finisce");
        host
    }

    fn mv(&self, from: &str, to: &str) {
        std::fs::rename(self.root.join(from), self.root.join(to)).expect("rinomina da fuori");
    }

    /// Un lotto solo, come lo consegna il debouncer.
    fn batch(&self, host: &Host, renames: &[(&str, &str)]) {
        let batch: Vec<ExternalChange> = renames
            .iter()
            .map(|(from, to)| ExternalChange::Renamed {
                from: self.root.join(from),
                to: self.root.join(to),
            })
            .collect();
        let workspace = host
            .with_session(None, |s| s.workspace().clone())
            .expect("il vault è aperto");
        ExternalSync::new(workspace).batch(&batch);
    }

    fn data_of(&self, doc: &str) -> Option<String> {
        let space = Self::spaces(&self.root).join(doc_data::encode(doc));
        std::fs::read_to_string(space.join("appunto")).ok()
    }

    /// Di chi sono i dati ancora sul disco, sotto qualunque nome: anche messi
    /// da parte.
    fn owners_on_disk(&self) -> Vec<String> {
        let mut found = Vec::new();
        let mut folders = vec![self.root.join(".fub/data/plugins")];
        while let Some(folder) = folders.pop() {
            for entry in folder.read_dir_utf8().expect("cartella").flatten() {
                match entry.file_type().expect("specie").is_dir() {
                    true => folders.push(entry.into_path()),
                    false if entry.file_name() == "appunto" => {
                        found.push(std::fs::read_to_string(entry.path()).expect("dati"));
                    }
                    false => {}
                }
            }
        }
        found.sort();
        found
    }

    /// Ogni coppia `(nome di oggi, nota di ieri)` ha dati e icona, subito e
    /// dopo una riapertura; e di nessuno si è perso niente.
    #[track_caller]
    fn assert_followed(&self, host: Host, expected: &[(&str, &str)]) {
        self.assert_now(&host, "nella sessione", expected);
        host.close();
        for reopening in ["alla riapertura", "alla seconda"] {
            let host = self.open();
            self.assert_now(&host, reopening, expected);
            host.close();
        }
    }

    #[track_caller]
    fn assert_now(&self, host: &Host, when: &str, expected: &[(&str, &str)]) {
        for (now, was) in expected {
            assert_eq!(
                self.data_of(now).as_deref(),
                Some(*was),
                "{when}: dati di {now}"
            );
            assert_eq!(
                icon(host, now).as_deref(),
                Some(*was),
                "{when}: icona di {now}"
            );
        }
        self.assert_nothing_lost(when);
    }

    #[track_caller]
    fn assert_nothing_lost(&self, when: &str) {
        let mut all = NOTES.map(str::to_owned).to_vec();
        all.sort();
        assert_eq!(self.owners_on_disk(), all, "{when}: dati cancellati");
    }
}

fn icon(host: &Host, doc: &str) -> Option<String> {
    host.with_session(None, |s| s.workspace().read().map(|ws| ws.organization()))
        .expect("il vault è aperto")
        .expect("il vault si legge")
        .icons
        .get(doc)
        .cloned()
}

const CHAIN: [(&str, &str); 2] = [("d.md", "b.md"), ("b.md", "a.md")];

#[test]
fn a_chain_follows() {
    let (bench, host) = Bench::new();
    bench.mv("b.md", "d.md");
    bench.mv("a.md", "b.md");
    bench.batch(&host, &[("b.md", "d.md"), ("a.md", "b.md")]);
    bench.assert_followed(host, &CHAIN);
}

#[test]
fn a_chain_told_backwards_follows() {
    let (bench, host) = Bench::new();
    bench.mv("b.md", "d.md");
    bench.mv("a.md", "b.md");
    bench.batch(&host, &[("a.md", "b.md"), ("b.md", "d.md")]);
    bench.assert_followed(host, &CHAIN);
}

#[test]
fn a_chain_of_three_follows_in_every_order() {
    let links = [("c.md", "d.md"), ("b.md", "c.md"), ("a.md", "b.md")];
    for order in [
        [0, 1, 2],
        [0, 2, 1],
        [1, 0, 2],
        [1, 2, 0],
        [2, 0, 1],
        [2, 1, 0],
    ] {
        let (bench, host) = Bench::new();
        for (from, to) in links {
            bench.mv(from, to);
        }
        bench.batch(&host, &order.map(|i| links[i]));
        bench.assert_followed(
            host,
            &[("d.md", "c.md"), ("c.md", "b.md"), ("b.md", "a.md")],
        );
    }
}

/// `a → t → d` detto in due pezzi: `t` non è mai stata una nota del vault.
#[test]
fn a_note_renamed_twice_follows_to_its_last_name() {
    let (bench, host) = Bench::new();
    bench.mv("a.md", "d.md");
    bench.batch(&host, &[("a.md", "t.md"), ("t.md", "d.md")]);
    bench.assert_followed(host, &[("d.md", "a.md")]);
}

/// Due note che si scambiano il nome ci sono ancora tutte e due: come ad app
/// chiusa i dati restano sotto il nome che avevano, e non se ne perde nessuno.
#[test]
fn a_swap_through_a_temporary_name_loses_nothing() {
    for told in [
        &[("a.md", "t.md"), ("b.md", "a.md"), ("t.md", "b.md")][..],
        &[("a.md", "b.md"), ("b.md", "a.md")][..],
        &[("b.md", "a.md"), ("a.md", "b.md")][..],
    ] {
        let (bench, host) = Bench::new();
        bench.mv("a.md", "t.md");
        bench.mv("b.md", "a.md");
        bench.mv("t.md", "b.md");
        bench.batch(&host, told);
        bench.assert_followed(host, &[("a.md", "a.md"), ("b.md", "b.md")]);
    }
}

/// `mv a.md b.md` sopra una nota che c'era: dei suoi dati e di quelli di `b`
/// non si cancella niente, neanche dopo.
#[test]
fn a_note_put_over_another_loses_nothing() {
    let (bench, host) = Bench::new();
    bench.mv("a.md", "b.md");
    bench.batch(&host, &[("a.md", "b.md")]);
    bench.assert_nothing_lost("nella sessione");
    host.close();
    for reopening in ["alla riapertura", "alla seconda"] {
        // `b` tiene i suoi; quelli di `a` finiscono in uno spazio di lato.
        let host = bench.open();
        bench.assert_now(&host, reopening, &[("b.md", "b.md")]);
        host.close();
    }
}

/// Il lotto arriva quando la nota ha già cambiato nome un'altra volta: la
/// seconda rinomina è nel lotto dopo.
#[test]
fn a_rename_overtaken_by_the_next_one_loses_nothing() {
    let (bench, host) = Bench::new();
    bench.mv("a.md", "d.md");
    bench.batch(&host, &[("a.md", "t.md")]);
    bench.batch(&host, &[("t.md", "d.md")]);
    bench.assert_nothing_lost("nella sessione");
    host.close();
    let host = bench.open();
    bench.assert_now(&host, "alla riapertura", &[("d.md", "a.md")]);
    host.close();
}

/// Una cartella rinominata arriva come un path solo.
#[test]
fn a_renamed_folder_brings_the_data_of_its_notes() {
    let (bench, host) = Bench::new();
    bench.mv("Schede", "Altrove");
    bench.batch(&host, &[("Schede", "Altrove")]);
    bench.assert_followed(
        host,
        &[
            ("Altrove/1.md", "Schede/1.md"),
            ("Altrove/2.md", "Schede/2.md"),
        ],
    );
}

/// Un lotto che nomina il vault in un'altra forma non riguarda nessuna nota,
/// come se l'evento si fosse perso: alla riapertura i dati seguono lo stesso.
#[test]
fn a_batch_from_another_form_of_the_root_loses_nothing() {
    let (bench, host) = Bench::new();
    bench.mv("b.md", "d.md");
    bench.mv("a.md", "b.md");
    let elsewhere = tempfile::tempdir().expect("tempdir");
    let other = Utf8PathBuf::from_path_buf(elsewhere.path().to_owned()).expect("utf8");
    let workspace = host
        .with_session(None, |s| s.workspace().clone())
        .expect("il vault è aperto");
    ExternalSync::new(workspace).batch(&[
        ExternalChange::Renamed {
            from: other.join("b.md"),
            to: other.join("d.md"),
        },
        ExternalChange::Renamed {
            from: other.join("a.md"),
            to: other.join("b.md"),
        },
    ]);
    bench.assert_nothing_lost("nella sessione");
    host.close();
    for reopening in ["alla riapertura", "alla seconda"] {
        let host = bench.open();
        bench.assert_now(&host, reopening, &CHAIN);
        host.close();
    }
}
