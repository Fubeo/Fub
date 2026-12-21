use serde_json::{Value, json};

use super::{ink, session};
use crate::cmd::parse_pos;

/// `draw.erase` with `items` takes exactly those strokes, the ones that share a paragraph and lie
/// under another too, in one undo step, and keeps the caret on its text.
#[test]
fn the_eraser_removes_the_given_strokes_in_one_undo_step() {
    let mut s = session();
    for y in [100, 100, 104] {
        s.run("draw.stroke", &json!({"page": 0, "points": [[100, y], [200, y]], "width": 2})).unwrap();
    }
    let r = s.run("draw.lasso", &json!({"page": 0, "points": [[90, 90], [210, 90], [210, 110], [90, 110]]})).unwrap();
    let all: Vec<Value> = r["selected"].as_array().unwrap().clone();
    assert_eq!(all.len(), 3);
    s.run("draw.lasso", &json!({"clear": true})).unwrap();
    let kept = ink(&s)[1].clone();
    let steps = s.undo_depth();
    let r = s.run("draw.erase", &json!({"items": [all[0], all[2], all[0]]})).unwrap();
    assert_eq!(r["deleted"], 2, "a stroke named twice is one");
    assert_eq!(ink(&s), vec![kept]);
    assert_eq!(s.undo_depth(), steps + 1);
    s.run("edit.undo", &json!({})).unwrap();
    assert_eq!(ink(&s).len(), 3);
}

/// Text, a place that is no longer there and hidden ink are left alone.
#[test]
fn the_eraser_leaves_what_is_not_visible_ink() {
    let mut s = session();
    let r = s.run("draw.stroke", &json!({"page": 0, "points": [[100, 100], [200, 100]], "width": 2})).unwrap();
    assert!(r["rect"].is_array());
    let text = s.doc.plain_text(wordcraft_doc::StoryRef::Body);
    let nowhere = json!([{"block": 1, "off": 3}, {"block": 90, "off": 0}]);
    assert!(s.run("draw.erase", &json!({"items": nowhere})).is_err());
    assert!(s.run("draw.erase", &json!({"items": [7]})).is_err());
    assert_eq!(s.doc.plain_text(wordcraft_doc::StoryRef::Body), text);
    let r = s.run("draw.lasso", &json!({"page": 0, "points": [[90, 90], [210, 90], [210, 110], [90, 110]]})).unwrap();
    let pos = r["selected"][0].clone();
    assert!(parse_pos(&pos).is_some());
    s.run("review.hideInk", &json!({"value": true})).unwrap();
    assert!(s.run("draw.erase", &json!({"items": [pos]})).is_err());
    assert_eq!(ink(&s).len(), 1);
}
