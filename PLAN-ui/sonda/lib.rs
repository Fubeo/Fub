//! PROVA usa e getta del pianificatore di Fub: il motore di WordCraft in WASM, porta C scritta a
//! mano, nessun import. Misura peso, apertura, battuta (inserisci + impagina + disegna la fascia).
#![allow(unsafe_code)]

use std::cell::RefCell;
use wordcraft_doc::StoryRef;
use wordcraft_engine::{Selection, Session};
use wordcraft_render::{RenderOptions, Rendered};

thread_local! {
    static S: RefCell<Option<Session>> = const { RefCell::new(None) };
    static OUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static PIX: RefCell<Option<Rendered>> = const { RefCell::new(None) };
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_alloc(n: usize) -> *mut u8 {
    let mut v = Vec::<u8>::with_capacity(n);
    let p = v.as_mut_ptr();
    std::mem::forget(v);
    p
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_free(p: *mut u8, n: usize) {
    if !p.is_null() {
        drop(unsafe { Vec::from_raw_parts(p, 0, n) });
    }
}

fn bytes(p: *const u8, n: usize) -> Vec<u8> {
    unsafe { std::slice::from_raw_parts(p, n) }.to_vec()
}

fn out(s: String) -> usize {
    OUT.with(|o| {
        let mut o = o.borrow_mut();
        *o = s.into_bytes();
        o.len()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_out_ptr() -> *const u8 {
    OUT.with(|o| o.borrow().as_ptr())
}

/// Aggiunge un carattere (byte TTF/OTF). Restituisce le facce aggiunte.
#[unsafe(no_mangle)]
pub extern "C" fn fub_add_font(p: *const u8, n: usize) -> usize {
    wordcraft_fonts::FontDb::global().add_font(bytes(p, n))
}

/// Apre un .docx e impagina. Restituisce le pagine (0 = errore, testo in out).
#[unsafe(no_mangle)]
pub extern "C" fn fub_open(p: *const u8, n: usize) -> usize {
    let b = bytes(p, n);
    match wordcraft_engine::io::open_bytes("prova.docx", &b) {
        Ok(doc) => S.with(|s| {
            let mut sess = Session::new(doc);
            let pages = sess.layout().pages.len();
            *s.borrow_mut() = Some(sess);
            pages
        }),
        Err(e) => {
            out(e);
            0
        }
    }
}

/// Mette il cursore nel punto (x,y) della pagina, in punti. 1 se riuscito.
#[unsafe(no_mangle)]
pub extern "C" fn fub_click(page: usize, x: f32, y: f32) -> u32 {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let lay = sess.layout();
        match lay.hit(page, x, y, StoryRef::Body) {
            Some(pos) => {
                sess.sel = Selection::caret(pos);
                1
            }
            None => 0,
        }
    })
}

/// Scrive un carattere (codepoint) al cursore e reimpagina. Restituisce le pagine.
#[unsafe(no_mangle)]
pub extern "C" fn fub_type(cp: u32) -> usize {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let c = char::from_u32(cp).unwrap_or('?');
        let _ = wordcraft_engine::cmd::type_text(sess, &c.to_string());
        sess.layout().pages.len()
    })
}

/// Esegue un comando del motore per id con parametri JSON (testo in ingresso). Risultato in out.
#[unsafe(no_mangle)]
pub extern "C" fn fub_run(p: *const u8, n: usize, q: *const u8, m: usize) -> usize {
    let id = String::from_utf8(bytes(p, n)).unwrap_or_default();
    let params: serde_json::Value = serde_json::from_slice(&bytes(q, m)).unwrap_or(serde_json::Value::Null);
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return out("{\"error\":\"nessun documento\"}".into()) };
        let r = match sess.run(&id, &params) {
            Ok(v) => v.to_string(),
            Err(e) => format!("{{\"error\":{:?}}}", format!("{e:?}")),
        };
        out(r)
    })
}

/// Il cursore: "pagina x top altezza" in out.
#[unsafe(no_mangle)]
pub extern "C" fn fub_caret() -> usize {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let lay = sess.layout();
        let c = lay.caret(&sess.sel.focus);
        out(match c {
            Some(c) => format!("{} {} {} {}", c.page, c.x, c.top, c.height),
            None => String::from("-"),
        })
    })
}

/// Disegna una fascia della pagina (x,y,w,h in punti) alla scala data. Restituisce i byte RGBA.
#[unsafe(no_mangle)]
pub extern "C" fn fub_render(page: usize, x: f32, y: f32, w: f32, h: f32, scale: f32) -> usize {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let lay = sess.layout();
        let Some(pg) = lay.pages.get(page) else { return 0 };
        let r = wordcraft_render::render_area(&sess.doc, pg, wordcraft_geom::Rect { x, y, w, h }, scale, &RenderOptions::default());
        let n = r.pixels.len();
        PIX.with(|p| *p.borrow_mut() = Some(r));
        n
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_pix_ptr() -> *const u8 {
    PIX.with(|p| p.borrow().as_ref().map_or(std::ptr::null(), |r| r.pixels.as_ptr()))
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_pix_w() -> u32 {
    PIX.with(|p| p.borrow().as_ref().map_or(0, |r| r.width))
}

#[unsafe(no_mangle)]
pub extern "C" fn fub_pix_h() -> u32 {
    PIX.with(|p| p.borrow().as_ref().map_or(0, |r| r.height))
}

/// Dimensione della pagina: "w h" in out.
#[unsafe(no_mangle)]
pub extern "C" fn fub_page_size(page: usize) -> usize {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let lay = sess.layout();
        out(lay.pages.get(page).map_or(String::from("-"), |p| format!("{} {}", p.w, p.h)))
    })
}

/// Chiude il documento e libera.
#[unsafe(no_mangle)]
pub extern "C" fn fub_close() {
    S.with(|s| *s.borrow_mut() = None);
    PIX.with(|p| *p.borrow_mut() = None);
}

fn hex(c: &wordcraft_doc::props::Rgb) -> String {
    format!("#{:02x}{:02x}{:02x}", c.0, c.1, c.2)
}

fn draw_json(d: &wordcraft_layout::display::Draw, out: &mut Vec<serde_json::Value>, skipped: &mut usize) {
    use serde_json::json;
    use wordcraft_layout::display::Draw;
    match d {
        Draw::Glyphs { face, size, glyphs, color, alpha, text, ranges, .. } => {
            let f = face.get();
            let cl: Vec<serde_json::Value> = glyphs
                .iter()
                .enumerate()
                .map(|(i, g)| {
                    let s = ranges.get(i).and_then(|r| text.get(r.clone())).unwrap_or("");
                    json!([g.1, g.2, s])
                })
                .collect();
            out.push(json!({"k":"g","f":f.family,"w":f.weight,"i":f.italic,"z":size,"c":hex(color),"a":alpha,"cl":cl}));
        }
        Draw::Fill { rect, color, alpha, .. } => out.push(json!({"k":"f","r":[rect.x,rect.y,rect.w,rect.h],"c":hex(color),"a":alpha})),
        Draw::Line { x0, y0, x1, y1, width, color, alpha, .. } => out.push(json!({"k":"l","p":[x0,y0,x1,y1],"w":width,"c":hex(color),"a":alpha})),
        Draw::Ink { pts, color, width, alpha } => out.push(json!({"k":"i","p":pts,"w":width,"c":hex(color),"a":alpha})),
        Draw::Image { rect, .. } => out.push(json!({"k":"m","r":[rect.x,rect.y,rect.w,rect.h]})),
        Draw::Figure { draws, .. } | Draw::Turned { items: draws, .. } | Draw::Rotated { items: draws, .. } | Draw::Clip { items: draws, .. } => {
            for x in draws {
                draw_json(x, out, skipped);
            }
        }
        _ => *skipped += 1,
    }
}

/// L'elenco di cosa disegnare in una pagina (lettere, riempimenti, linee), in JSON nell'uscita.
#[unsafe(no_mangle)]
pub extern "C" fn fub_display(page: usize) -> usize {
    S.with(|s| {
        let mut s = s.borrow_mut();
        let Some(sess) = s.as_mut() else { return 0 };
        let lay = sess.layout();
        let Some(pg) = lay.pages.get(page) else { return 0 };
        let draws = wordcraft_layout::display::page_display(&sess.doc, pg, &wordcraft_layout::display::DisplayOptions::default());
        let (mut v, mut skipped) = (Vec::new(), 0usize);
        for d in &draws {
            draw_json(d, &mut v, &mut skipped);
        }
        out(serde_json::json!({"d": v, "skip": skipped}).to_string())
    })
}
