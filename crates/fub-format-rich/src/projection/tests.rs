//! I test di `projection.rs`.

use super::*;
use std::sync::Arc;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR";

fn image(media: &str, crop: [f32; 4]) -> InlineObject {
    InlineObject::Image {
        media: media.into(),
        w: 12.0,
        h: 12.0,
        alt: String::new(),
        float: Default::default(),
        crop,
        fx: Default::default(),
        ole: None,
    }
}

#[test]
fn ogni_ruolo_ha_l_aspetto_dello_stile_che_il_salvataggio_gli_scrive() {
    let mut document = Document::default();
    let plain = base(&document.styles, None);
    // Il titolo 1 del documento è suo; gli altri sono quelli che
    // WordCraft aggiungerebbe.
    let mut styles = document.styles.clone();
    let id = crate::unproject::heading_style(&mut styles, 1).unwrap();
    let mut own = styles.get(&id).unwrap().clone();
    own.chr.size = Some(31.0);
    document.styles = styles;
    Arc::make_mut(&mut document.styles)
        .styles
        .retain(|s| s.id != id);
    Arc::make_mut(&mut document.styles).styles.push(own);
    let roles = role_looks(&document);
    assert_eq!(roles.h[0].size, Some(31.0), "lo stile del documento");
    let mut builtin = Arc::new(StyleSheet::default());
    let h2 = crate::unproject::heading_style(&mut builtin, 2).unwrap();
    assert_eq!(
        roles.h[1],
        base(&builtin, Some(&h2)),
        "quello che si aggiungerebbe"
    );
    assert_ne!(roles.h[1], plain, "un titolo non ha la misura del testo");
    // Si rilegge uguale: i livelli vuoti in fondo non ci sono.
    let json = serde_json::to_string(&roles).unwrap();
    assert_eq!(serde_json::from_str::<RoleLooks>(&json).unwrap(), roles);
    assert!(RoleLooks::new(vec![Look::default()], Look::default(), Look::default()).is_plain());
    // La citazione di WordCraft è centrata, il corpo e i titoli no.
    assert_eq!(
        roles.align,
        RoleAligns {
            quote: Some(Align::Center),
            ..RoleAligns::default()
        }
    );
    assert!(RoleAligns::new(None, vec![None, None], None, None).is_plain());
}

fn document(media: &[(&str, Vec<u8>)]) -> Document {
    let mut document = Document::default();
    for (key, bytes) in media {
        document
            .media
            .insert((*key).into(), Arc::new(bytes.clone()));
    }
    document
}

#[test]
fn un_immagine_intera_png_si_vede_e_consuma_il_suo_peso() {
    let document = document(&[("a.png", PNG.to_vec())]);
    let left = Budget::new(100);
    assert_eq!(
        shown(&document, &image("a.png", [0.0; 4]), &left),
        Some(STANDARD.encode(PNG))
    );
    assert_eq!(left.get(), 100 - PNG.len());
}

#[test]
fn ritagliata_sconosciuta_mancante_o_troppo_pesante_resta_un_segnaposto() {
    let mut big = PNG.to_vec();
    big.resize(MAX_SHOWN_IMAGE_BYTES + 1, 0);
    let document = document(&[
        ("a.png", PNG.to_vec()),
        ("b.emf", b"\x01\0\0\0EMF".to_vec()),
        ("c.png", big),
    ]);
    let left = Budget::new(MAX_SHOWN_BYTES);
    assert_eq!(
        shown(&document, &image("a.png", [0.1, 0.0, 0.0, 0.0]), &left),
        None
    );
    assert_eq!(shown(&document, &image("b.emf", [0.0; 4]), &left), None);
    assert_eq!(shown(&document, &image("manca.png", [0.0; 4]), &left), None);
    assert_eq!(shown(&document, &image("c.png", [0.0; 4]), &left), None);
    assert_eq!(left.get(), MAX_SHOWN_BYTES);
}

#[test]
fn finito_il_peso_le_altre_immagini_restano_segnaposti() {
    let document = document(&[("a.png", PNG.to_vec())]);
    let left = Budget::new(PNG.len() + 1);
    assert!(shown(&document, &image("a.png", [0.0; 4]), &left).is_some());
    assert_eq!(shown(&document, &image("a.png", [0.0; 4]), &left), None);
}

/// Lo stile che conta in una cella: quello della tabella, lungo la sua
/// catena; senza, quello predefinito delle tabelle del documento; niente
/// se non dà niente ai paragrafi.
#[test]
fn lo_stile_della_tabella_dei_paragrafi_delle_celle() {
    use wordcraft_doc::styles::Style;
    let mut styles = StyleSheet::builtin();
    let mut table = WcTable::new(1, 1, 400.0);
    let grid = table_para(&styles, &table).expect("Table Grid dà la spaziatura");
    assert_eq!(grid.space_after, Some(0.0));
    assert_eq!(grid.line_spacing, Some(LineSpacing::Multiple(1.0)));
    // Senza stile, il predefinito: TableNormal non dà niente.
    table.props.style = None;
    assert_eq!(table_para(&styles, &table), None);
    // Un predefinito che dà qualcosa vale per la tabella senza stile.
    for style in &mut styles.styles {
        style.default &= style.kind != StyleKind::Table;
    }
    styles.styles.push(Style {
        id: "Mia".into(),
        kind: StyleKind::Table,
        based_on: Some("TableGrid".into()),
        default: true,
        para: ParaProps {
            space_before: Some(2.0),
            ..ParaProps::default()
        },
        ..Style::default()
    });
    let mine = table_para(&styles, &table).expect("lo stile predefinito");
    assert_eq!(
        (mine.space_before, mine.space_after),
        (Some(2.0), Some(0.0))
    );
    // Uno stile che non è di tabella non conta.
    table.props.style = Some("Normal".into());
    assert_eq!(table_para(&styles, &table), None);
}
