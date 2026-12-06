//! Le prove unitarie della Scrivania (`dashboard/desk.rs`).

use super::layout::tiles_of;
use super::tiles::{bases_among, most_recent};
use super::*;
use fub_abi::traits::{EntryKind, VaultEntry};
use fub_abi::DocId;

    fn entry(id: &str, mtime: u64) -> VaultEntry {
        VaultEntry {
            id: DocId::new(id),
            kind: EntryKind::Document,
            size: 1,
            mtime,
            fingerprint: None,
        }
    }

    #[test]
    fn most_recent_da_le_righe_dell_ordinamento_intero() {
        let mut state: u64 = 0x2545_f491_4f6c_dd1d;
        for len in [0usize, 1, 7, 8, 9, 30, 500] {
            for _ in 0..20 {
                // Date in un intervallo stretto: le parità sono la norma.
                let entries: Vec<VaultEntry> = (0..len)
                    .map(|i| {
                        state ^= state << 13;
                        state ^= state >> 7;
                        state ^= state << 17;
                        entry(
                            &format!("n{}.md", (state >> 8) % 100_000 * 1000 + i as u64),
                            state % 4,
                        )
                    })
                    .collect();
                let mut whole: Vec<&VaultEntry> = entries.iter().collect();
                whole.sort_by(|a, b| b.mtime.cmp(&a.mtime).then_with(|| a.id.cmp(&b.id)));
                whole.truncate(DESK_ROWS);
                let chosen = most_recent(entries.iter().collect(), DESK_ROWS);
                assert_eq!(chosen, whole, "{len} voci");
            }
        }
        assert!(most_recent(vec![&entry("a.md", 1)], 0).is_empty());
    }

    #[test]
    fn a_parita_di_data_decide_il_path() {
        let entries = [
            entry("c.md", 5),
            entry("b.md", 5),
            entry("z.md", 9),
            entry("a.md", 5),
        ];
        let ids: Vec<&str> = most_recent(entries.iter().collect(), 3)
            .into_iter()
            .map(|e| e.id.as_str())
            .collect();
        assert_eq!(ids, ["z.md", "a.md", "b.md"]);
    }

    #[test]
    fn le_base_si_chiedono_una_volta_per_estensione() {
        let names = [
            "Liste/Libri.base",
            "Liste/film.base",
            "Liste/MAIUSCOLA.BASE",
            "a.md",
            "b.md",
            "c/d.md",
            ".base",
            "x/.base",
            "cartella.base/LEGGIMI",
            "altra.base/LEGGIMI",
            "senza-estensione",
            "foto.png",
        ];
        let entries: Vec<VaultEntry> = names.iter().map(|n| entry(n, 1)).collect();
        // Un registro che legge l'estensione dal nome del file, senza i file
        // nascosti, e distingue le maiuscole: il più severo che la chiave
        // deve reggere.
        let strict = |id: &DocId| {
            let name = id.as_str().rsplit('/').next().unwrap();
            name.rsplit_once('.')
                .is_some_and(|(stem, ext)| !stem.is_empty() && ext == "base")
        };
        // Il registro del kernel: dopo l'ultimo punto del path, in minuscolo.
        let kernel = |id: &DocId| {
            id.as_str()
                .rsplit_once('.')
                .is_some_and(|(_, ext)| ext.to_lowercase() == "base")
        };
        for rule in [&strict as &dyn Fn(&DocId) -> bool, &kernel] {
            let mut asked = 0;
            let found = bases_among(&entries, |id| {
                asked += 1;
                rule(id)
            });
            let mut expected: Vec<DocId> = entries
                .iter()
                .map(|e| e.id.clone())
                .filter(|id| rule(id))
                .collect();
            expected.sort();
            assert_eq!(found, expected);
            assert!(
                asked < names.len(),
                "{asked} domande per {} voci",
                names.len()
            );
        }
    }

    #[test]
    fn moved_porta_un_riquadro_al_suo_posto() {
        let all = Tile::ALL.to_vec();
        assert_eq!(
            moved(&all, Tile::Month, 0),
            [
                Tile::Month,
                Tile::Pinned,
                Tile::Recent,
                Tile::Tasks,
                Tile::Base
            ]
        );
        assert_eq!(
            moved(&all, Tile::Pinned, 1),
            [
                Tile::Recent,
                Tile::Pinned,
                Tile::Tasks,
                Tile::Base,
                Tile::Month
            ]
        );
        assert_eq!(
            moved(&all, Tile::Pinned, usize::MAX).last(),
            Some(&Tile::Pinned)
        );
        // Un riquadro tolto non rientra spostandolo.
        let some = vec![Tile::Recent, Tile::Base];
        assert_eq!(moved(&some, Tile::Month, 0), some);
    }

    #[test]
    fn tiles_of_ignora_sconosciuti_e_doppioni() {
        let ids: Vec<String> = ["base", "x", "base", "pinned"]
            .iter()
            .map(|s| s.to_string())
            .collect();
        assert_eq!(tiles_of(&ids), [Tile::Base, Tile::Pinned]);
    }
