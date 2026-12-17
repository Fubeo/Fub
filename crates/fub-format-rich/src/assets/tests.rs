use super::*;

/// IBM Plex Mono, regolare e corsivo (i caratteri dell'interfaccia di Fub), e
/// Hanken Grotesk: in WOFF2 nel repository, in TTF nelle cartelle delle prove.
const PLEX: &[u8] =
    include_bytes!("../../../fub-features/fonts/ibm-plex-mono-latin-400-normal.woff2");
const PLEX_ITALIC: &[u8] =
    include_bytes!("../../../fub-features/fonts/ibm-plex-mono-latin-400-italic.woff2");
const HANKEN: &[u8] =
    include_bytes!("../../../fub-features/fonts/hanken-grotesk-latin-wght-normal.woff2");

fn ttf(woff2: &[u8]) -> Vec<u8> {
    wordcraft_fonts::decode_font_file(woff2).expect("il WOFF2 delle prove")
}

/// Una cartella di caratteri con `files` (nome, byte), e i caratteri di lì.
fn installed(files: &[(&str, Vec<u8>)]) -> (tempfile::TempDir, SystemFonts) {
    let dir = tempfile::tempdir().unwrap();
    let nested = dir.path().join("truetype/plex");
    std::fs::create_dir_all(&nested).unwrap();
    for (name, bytes) in files {
        std::fs::write(nested.join(name), bytes).unwrap();
    }
    let fonts = SystemFonts::in_dirs(vec![dir.path().to_path_buf()]);
    (dir, fonts)
}

#[test]
fn un_carattere_installato_si_trova_per_famiglia_e_stile() {
    let (_dir, fonts) = installed(&[
        ("IBMPlexMono-Regular.ttf", ttf(PLEX)),
        ("IBMPlexMono-Italic.ttf", ttf(PLEX_ITALIC)),
    ]);
    assert_eq!(
        fonts.font("IBM Plex Mono", false, false).unwrap(),
        Some(ttf(PLEX))
    );
    assert_eq!(
        fonts.font("IBM Plex Mono", false, true).unwrap(),
        Some(ttf(PLEX_ITALIC))
    );
    // Il nome come lo scrive un documento: maiuscole diverse, spazi ai lati.
    assert_eq!(
        fonts.font("  ibm plex mono ", false, false).unwrap(),
        Some(ttf(PLEX))
    );
    // Gli stili che la famiglia non ha: niente, non lo stile più vicino.
    assert_eq!(fonts.font("IBM Plex Mono", true, false).unwrap(), None);
    assert_eq!(fonts.font("IBM Plex Mono", true, true).unwrap(), None);
    // La risposta si ricorda: la seconda volta è la stessa.
    assert_eq!(
        fonts.font("IBM Plex Mono", false, true).unwrap(),
        Some(ttf(PLEX_ITALIC))
    );
}

#[test]
fn una_famiglia_che_non_c_e_non_da_niente() {
    let (_dir, fonts) = installed(&[("IBMPlexMono-Regular.ttf", ttf(PLEX))]);
    assert_eq!(fonts.font("Calibri", false, false).unwrap(), None);
    // Nemmeno il ripiego di WordCraft, che non è un carattere del sistema.
    assert_eq!(
        fonts
            .font(wordcraft_fonts::FALLBACK_FAMILY, false, false)
            .unwrap(),
        None
    );
    let (_empty, none) = installed(&[]);
    assert_eq!(none.font("IBM Plex Mono", false, false).unwrap(), None);
}

#[test]
fn un_file_che_non_si_legge_non_si_da() {
    let mut broken = ttf(PLEX);
    broken.truncate(64);
    let (_dir, fonts) = installed(&[
        ("Rotto.ttf", b"non sono un carattere".to_vec()),
        ("IBMPlexMono-Regular.ttf", broken),
    ]);
    assert_eq!(fonts.font("Rotto", false, false).unwrap(), None);
    assert_eq!(fonts.font("IBM Plex Mono", false, false).unwrap(), None);
}

#[test]
fn un_file_oltre_il_tetto_non_si_da() {
    // Hanken Grotesk con in coda zeri fino a passare il tetto: le tabelle
    // stanno per posizione, e il carattere si legge lo stesso.
    let mut large = ttf(HANKEN);
    large.resize(FONT_FILE_MAX_BYTES + 1, 0);
    let (_dir, fonts) = installed(&[("HankenGrotesk.ttf", large)]);
    assert_eq!(fonts.font("Hanken Grotesk", false, false).unwrap(), None);
    let (_dir, fonts) = installed(&[("HankenGrotesk.ttf", ttf(HANKEN))]);
    assert!(fonts
        .font("Hanken Grotesk", false, false)
        .unwrap()
        .is_some());
}

#[test]
fn un_nome_strano_o_lunghissimo_si_rifiuta() {
    let (_dir, fonts) = installed(&[("IBMPlexMono-Regular.ttf", ttf(PLEX))]);
    let long = "a".repeat(FAMILY_MAX_CHARS + 1);
    for family in ["", "   ", "IBM\nPlex", "IBM\u{0}Plex", long.as_str()] {
        assert_eq!(
            fonts.font(family, false, false),
            Err(FontError::InvalidFamily),
            "{family:?}"
        );
    }
    // Al tetto si cerca ancora; i caratteri non latini sono nomi validi.
    let at = "à".repeat(FAMILY_MAX_CHARS);
    assert_eq!(fonts.font(&at, false, false), Ok(None));
    assert_eq!(fonts.font("宋体", false, false), Ok(None));
}
