//! I test dello scanner XML.

use super::*;

fn error(source: &str) -> XmlErrorKind {
    match parse(source, false) {
        Ok(_) => panic!("doveva fallire: {source}"),
        Err(error) => error.kind,
    }
}

fn root_attr(source: &str, name: &str) -> String {
    let doc = parse(source, false).unwrap();
    let root = doc.element(doc.root).unwrap();
    let attr = root.attrs.iter().find(|a| a.name == name).unwrap();
    attr.value.to_string()
}

#[test]
fn an_entity_declaration_ends_with_or_without_a_space() {
    for declaration in [
        "<!ENTITY a \"b\">",
        "<!ENTITY a \"b\" >",
        "<!ENTITY a 'b'\n>",
        "<!ENTITY % p \"q\" ><!ENTITY a \"b\">",
        "<!ENTITY z SYSTEM \"z.txt\" ><!ENTITY a \"b\">",
    ] {
        let source = format!("<!DOCTYPE svg [{declaration}]><svg x=\"&a;\"/>");
        assert_eq!(root_attr(&source, "x"), "b", "{declaration}");
    }
    for declaration in ["<!ENTITY a \"b\" c>", "<!ENTITY a FOOBAR \"b\">"] {
        let source = format!("<!DOCTYPE svg [{declaration}]><svg/>");
        assert_eq!(
            error(&source),
            XmlErrorKind::InvalidDoctype,
            "{declaration}"
        );
    }
}

#[test]
fn spans_cover_every_node_and_count_the_bom() {
    let source = "\u{feff}<?xml version=\"1.0\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\"><g>a&amp;b</g><!--c--></svg>\n";
    let doc = parse(source, false).unwrap();
    let root = &doc.nodes[doc.root];
    assert_eq!(
        &source[root.start..root.end],
        &source[source.find("<svg").unwrap()..source.len() - 1]
    );
    let g = doc.children(doc.root)[0];
    assert_eq!(
        &source[doc.nodes[g].start..doc.nodes[g].end],
        "<g>a&amp;b</g>"
    );
    let text = doc.children(g)[0];
    match &doc.nodes[text].kind {
        Kind::Text { value, blank } => {
            assert_eq!(value, "a&b");
            assert!(!blank);
        }
        _ => panic!("testo atteso"),
    }
    assert_eq!(doc.top.len(), 4);
    assert_eq!(doc.elements, 2);
}

#[test]
fn attribute_values_are_normalized_like_a_browser_does() {
    let svg = |value: &str| format!("<svg a=\"{value}\"/>");
    assert_eq!(root_attr(&svg("1\r\n2\t3\n4"), "a"), "1 2 3 4");
    assert_eq!(root_attr(&svg("&#10;&#x9;&lt;&amp;"), "a"), "\n\t<&");
    let dtd =
        "<!DOCTYPE svg [<!ENTITY ns \"http://www.w3.org/2000/svg\"><!ENTITY e \"x&#38;#38;y\">]>";
    assert_eq!(
        root_attr(&format!("{dtd}<svg a=\"&ns;\"/>"), "a"),
        crate::SVG_NS
    );
    assert_eq!(root_attr(&format!("{dtd}<svg a=\"&e;\"/>"), "a"), "x&y");
}

#[test]
fn namespaces_bind_on_expanded_values() {
    let source =
        "<!DOCTYPE svg [<!ENTITY ns \"http://www.w3.org/2000/svg\">]><svg xmlns=\"&ns;\"/>";
    let doc = parse(source, false).unwrap();
    assert_eq!(doc.element(doc.root).unwrap().ns, NS_SVG);
}

#[test]
fn malformed_documents_are_rejected_with_a_kind() {
    use XmlErrorKind as K;
    assert_eq!(error(""), K::MissingRoot);
    assert_eq!(error("<svg>"), K::UnclosedElement);
    assert_eq!(error("<svg></g>"), K::MismatchedEndTag);
    assert_eq!(error("<svg/></svg>"), K::UnmatchedEndTag);
    assert_eq!(error("<svg/><svg/>"), K::MultipleRoots);
    assert_eq!(error("a<svg/>"), K::ContentOutsideRoot);
    assert_eq!(error("<svg/>&#32;"), K::ContentOutsideRoot);
    assert_eq!(error("<svg a=\"1\" a=\"2\"/>"), K::DuplicateAttribute);
    assert_eq!(
        error("<svg xmlns:p=\"u\" xmlns:q=\"u\" p:a=\"1\" q:a=\"2\"/>"),
        K::DuplicateAttribute
    );
    assert_eq!(error("<svg a=\"1\"b=\"2\"/>"), K::InvalidMarkup);
    assert_eq!(error("<svg a=\"<\"/>"), K::LessThanInAttribute);
    assert_eq!(error("<svg a=\"&nope;\"/>"), K::UndeclaredEntity);
    assert_eq!(error("<svg a=\"&#0;\"/>"), K::InvalidReference);
    assert_eq!(error("<svg a=\"&#xD800;\"/>"), K::InvalidReference);
    assert_eq!(error("<svg a=\"& b\"/>"), K::InvalidReference);
    assert_eq!(error("<svg>&#1;</svg>"), K::InvalidReference);
    assert_eq!(error("<svg>\u{1}</svg>"), K::InvalidChar);
    assert_eq!(error("<svg>\u{fffe}</svg>"), K::InvalidChar);
    assert_eq!(error("<svg>]]></svg>"), K::CdataEndInText);
    assert_eq!(error("<svg><!-- a -- b --></svg>"), K::InvalidComment);
    assert_eq!(error("<svg><!-- a ---></svg>"), K::InvalidComment);
    assert_eq!(error("<svg><?xml x?></svg>"), K::MisplacedDeclaration);
    assert_eq!(
        error("<svg><?XML x?></svg>"),
        K::InvalidProcessingInstruction
    );
    assert_eq!(error("<svg><?a:b?></svg>"), K::InvalidProcessingInstruction);
    assert_eq!(
        error(" <?xml version=\"1.0\"?><svg/>"),
        K::MisplacedDeclaration
    );
    assert_eq!(
        error("<?xml encoding=\"UTF-8\"?><svg/>"),
        K::InvalidDeclaration
    );
    assert_eq!(
        error("<?xml version=\"2.0\"?><svg/>"),
        K::InvalidDeclaration
    );
    assert_eq!(error("<svg/><!DOCTYPE svg>"), K::MisplacedDoctype);
    assert_eq!(error("<!doctype svg><svg/>"), K::InvalidDoctype);
    assert_eq!(error("<p:svg/>"), K::UndeclaredPrefix);
    assert_eq!(error("<svg p:a=\"1\"/>"), K::UndeclaredPrefix);
    assert_eq!(error("<svg xmlns:p=\"\"/>"), K::InvalidNamespaceDeclaration);
    assert_eq!(
        error("<svg xmlns:xmlns=\"u\"/>"),
        K::InvalidNamespaceDeclaration
    );
    assert_eq!(
        error("<svg xmlns:xml=\"u\"/>"),
        K::InvalidNamespaceDeclaration
    );
    assert_eq!(error("<svg a:b:c=\"1\"/>"), K::InvalidName);
    assert_eq!(error("<svg 1a=\"1\"/>"), K::InvalidName);
    assert_eq!(error("<svg><![CDATA[x</svg>"), K::UnclosedMarkup);
    assert_eq!(error("<svg/><![CDATA[x]]>"), K::ContentOutsideRoot);
    assert_eq!(error("<svg><!FOO></svg>"), K::InvalidMarkup);
}

#[test]
fn entity_expansion_is_bounded() {
    let mut dtd = String::from("<!DOCTYPE svg [<!ENTITY a0 \"xxxxxxxxxxxxxxxx\">");
    for i in 1..10 {
        let previous = format!("&a{};", i - 1).repeat(10);
        dtd.push_str(&format!("<!ENTITY a{i} \"{previous}\">"));
    }
    dtd.push_str("]>");
    assert_eq!(
        error(&format!("{dtd}<svg a=\"&a9;\"/>")),
        XmlErrorKind::EntityLimit
    );
    let recursive = "<!DOCTYPE svg [<!ENTITY a \"&a;\">]><svg b=\"&a;\"/>";
    assert_eq!(error(recursive), XmlErrorKind::EntityLimit);
}

#[test]
fn content_entities_stay_references() {
    let source = "<!DOCTYPE svg [<!ENTITY who \"Fub\">]><svg>Ciao &who;!</svg>";
    let doc = parse(source, false).unwrap();
    let kinds: Vec<_> = doc
        .children(doc.root)
        .iter()
        .map(|&id| match &doc.nodes[id].kind {
            Kind::Text { value, .. } => value.to_string(),
            Kind::EntityRef(name) => format!("&{name};"),
            _ => String::from("?"),
        })
        .collect();
    assert_eq!(kinds, ["Ciao ", "&who;", "!"]);
}

#[test]
fn the_head_stops_at_the_first_drawing() {
    let source = "<svg xmlns=\"http://www.w3.org/2000/svg\"><title>T</title><g><path/></g></svg>";
    let doc = parse(source, true).unwrap();
    assert!(!doc.complete);
    assert_eq!(doc.children(doc.root).len(), 1);
    assert_eq!(doc.elements, 2);
}

/// Un prefisso dichiarato di nuovo vale fino alla chiusura del suo elemento, poi
/// torna quello di fuori.
#[test]
fn a_prefix_goes_back_to_the_outer_namespace() {
    let source = "<a:r xmlns:a=\"u1\" xmlns=\"d1\"><a:x xmlns:a=\"u2\" xmlns:b=\"u1\"><b:y/>\
                  <a:z xmlns:a=\"u3\" xmlns=\"\"/><a:v/></a:x><a:w/><q/></a:r>";
    let doc = parse(source, false).unwrap();
    let read: Vec<_> = (0..doc.nodes.len())
        .filter_map(|id| doc.element(id))
        .map(|e| (e.name, e.ns))
        .collect();
    // I nuovi si numerano nell'ordine in cui compaiono.
    let (u1, d1, u2, u3) = (NS_XHTML + 1, NS_XHTML + 2, NS_XHTML + 3, NS_XHTML + 4);
    let expected = [
        ("a:r", u1),
        ("a:x", u2),
        ("b:y", u1),
        ("a:z", u3),
        ("a:v", u2),
        ("a:w", u1),
        ("q", d1),
    ];
    assert_eq!(read, expected);
    // Chiuso l'elemento, il suo prefisso non c'è più.
    let gone = "<r><x xmlns:b=\"u\"/><b:y/></r>";
    assert_eq!(error(gone), XmlErrorKind::UndeclaredPrefix);
}

/// Migliaia di namespace non fanno crescere il tempo col quadrato.
#[test]
fn many_namespaces_are_read_in_linear_time() {
    let declared: String = (0..60_000)
        .map(|i| format!(" xmlns:a{i}=\"u{i}\""))
        .collect();
    let source = format!("<r xmlns=\"d\"{declared}>{}</r>", "<g/>".repeat(60_000));
    let start = std::time::Instant::now();
    assert!(parse(&source, false).is_ok());
    let took = start.elapsed();
    assert!(took.as_secs() < 10, "{took:?}");
}
