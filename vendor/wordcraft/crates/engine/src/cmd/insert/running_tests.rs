//! Fub: the page number in the caller's words and taken away again, and Remove Footer on every
//! section (patch `0008`).
use super::*;

fn two_pages_with_text() -> Session {
    let mut s = Session::new(wordcraft_doc::Document::new());
    s.run("text.insert", &json!({"text": "One"})).unwrap();
    s.run("insert.pageBreak", &json!({})).unwrap();
    s.run("text.insert", &json!({"text": "Two"})).unwrap();
    s.sel = Selection::caret(s.doc.start_of(StoryRef::Body));
    s
}

fn sectioned() -> Session {
    let mut s = Session::new(wordcraft_doc::Document::new());
    s.run("text.insert", &json!({"text": "One"})).unwrap();
    s.run("layout.break", &json!({"kind": "nextPage"})).unwrap();
    s.run("text.insert", &json!({"text": "Two"})).unwrap();
    // Each section its own footer: the second first, so the first's is not the one it links to.
    s.run("insert.footer", &json!({"text": "Second"})).unwrap();
    s.sel = Selection::caret(s.doc.start_of(StoryRef::Body));
    s.run("insert.footer", &json!({"text": "First"})).unwrap();
    s.sel = Selection::caret(s.doc.end_of(StoryRef::Body));
    s
}

fn footers_shown(s: &mut Session) -> Vec<Option<u32>> {
    s.layout().pages.iter().map(|page| page.footer_story).collect()
}

fn footer_blocks(s: &mut Session) -> usize {
    let id = s.layout().pages[0].footer_story.unwrap();
    s.doc.story(StoryRef::Part(id)).unwrap().len()
}

fn footer_text(s: &mut Session) -> String {
    let id = s.layout().pages[0].footer_story.unwrap();
    s.doc.plain_text(StoryRef::Part(id))
}

fn page_fields(s: &mut Session) -> Vec<String> {
    let id = s.layout().pages[0].footer_story.unwrap();
    let mut fields = Vec::new();
    for block in s.doc.story(StoryRef::Part(id)).unwrap() {
        if let Block::Para(para) = &**block {
            for object in &para.objects {
                if let InlineObject::Field { instr, .. } = object {
                    fields.push(instr.clone());
                }
            }
        }
    }
    fields
}

#[test]
fn remove_footer_takes_every_sections_footer_away() {
    let mut s = sectioned();
    let shown = footers_shown(&mut s);
    assert_eq!(shown.len(), 2);
    assert!(shown.iter().all(Option::is_some) && shown[0] != shown[1], "{shown:?}");
    s.run("insert.removeFooter", &json!({})).unwrap();
    assert_eq!(footers_shown(&mut s), [None, None]);
    s.run("edit.undo", &json!({})).unwrap();
    assert_eq!(footers_shown(&mut s), shown);
}

#[test]
fn page_x_of_y_takes_the_callers_words_and_is_replaced_in_place() {
    let mut s = two_pages_with_text();
    let words = json!(["Pagina ", " di "]);
    s.run("insert.pageNumber", &json!({"format": "x of y", "words": words})).unwrap();
    assert_eq!(page_fields(&mut s), ["PAGE", "NUMPAGES"]);
    let text = footer_text(&mut s);
    assert!(text.starts_with("Pagina ") && text.contains(" di "), "{text:?}");
    // The gallery knows its own paragraph in either words and format: one number, never two.
    s.run("insert.pageNumber", &json!({"align": "right", "words": words})).unwrap();
    assert_eq!((footer_blocks(&mut s), page_fields(&mut s)), (1, vec!["PAGE".to_string()]));
    s.run("insert.pageNumber", &json!({"format": "x of y", "words": words})).unwrap();
    s.run("insert.pageNumber", &json!({"format": "x of y"})).unwrap();
    assert_eq!(footer_blocks(&mut s), 1);
    assert!(footer_text(&mut s).starts_with("Page "));
}

#[test]
fn bad_words_are_refused() {
    let mut s = two_pages_with_text();
    for words in [json!("Pagina"), json!(["a"]), json!(["a", 3]), json!(["a\nb", " di "]), json!(["x".repeat(41), " di "])] {
        let err = s.run("insert.pageNumber", &json!({"format": "x of y", "words": words})).unwrap_err();
        assert!(matches!(err, CmdError::Params(_)), "{words}: {err:?}");
    }
}

#[test]
fn remove_takes_only_the_gallery_number_away() {
    let mut s = two_pages_with_text();
    // Nothing to take away: no footer yet, and none is made.
    let r = s.run("insert.pageNumber", &json!({"remove": true})).unwrap();
    assert_eq!(r["removed"], false);
    assert_eq!(s.layout().pages[0].footer_story, None);

    s.run("insert.footer", &json!({"text": "Relazione"})).unwrap();
    s.sel = Selection::caret(s.doc.start_of(StoryRef::Body));
    s.run("insert.pageNumber", &json!({"align": "center"})).unwrap();
    assert_eq!(footer_blocks(&mut s), 2);
    let r = s.run("insert.pageNumber", &json!({"remove": true})).unwrap();
    assert_eq!(r["removed"], true);
    assert_eq!((footer_blocks(&mut s), footer_text(&mut s)), (1, "Relazione".to_string()));
    s.run("edit.undo", &json!({})).unwrap();
    assert_eq!(footer_blocks(&mut s), 2);

    // Alone in its footer, the number leaves one empty paragraph behind.
    let mut s = two_pages_with_text();
    let words = json!(["Pagina ", " di "]);
    s.run("insert.pageNumber", &json!({"format": "x of y", "words": words})).unwrap();
    s.run("insert.pageNumber", &json!({"remove": true, "words": words})).unwrap();
    assert_eq!(footer_blocks(&mut s), 1);
    assert!(page_fields(&mut s).is_empty() && footer_text(&mut s).is_empty());
}

#[test]
fn remove_leaves_a_number_the_person_typed() {
    let mut s = two_pages_with_text();
    s.run("insert.footer", &json!({"text": "Pag. "})).unwrap();
    let footer = StoryRef::Part(s.layout().pages[0].footer_story.unwrap());
    s.sel = Selection::caret(s.doc.end_of(footer));
    s.run("insert.pageField", &json!({})).unwrap();
    s.sel = Selection::caret(s.doc.start_of(StoryRef::Body));
    let r = s.run("insert.pageNumber", &json!({"remove": true})).unwrap();
    assert_eq!(r["removed"], false);
    assert_eq!(page_fields(&mut s), ["PAGE"]);
}
