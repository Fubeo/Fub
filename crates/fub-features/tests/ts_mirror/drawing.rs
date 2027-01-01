//! I campioni del disegno per lo specchio TS, tolti da `ts_mirror.rs` per
//! tenerlo sotto il tetto di righe: stessi tipi, stessi valori.

use super::*;

/// I campioni del disegno (`fub_abi::drawing`): ogni record, le due forme di
/// `DrawingChange`, ogni specie di evento, ogni strumento, ogni rifiuto e un
/// esito con l'anteprima e uno con le operazioni. Le revisioni sono `u64`
/// oltre 2^53 apposta: viaggiano come stringhe.
pub(super) fn drawing_samples() -> Value {
    let revision = u64::MAX - 1;
    let loss = |kind| DrawingLoss {
        element: "/svg/g[1]/foreignObject[1]".into(),
        kind,
        detail: "foreignObject".into(),
    };
    let kinds = [
        DrawingPointerKind::Down,
        DrawingPointerKind::Drag,
        DrawingPointerKind::Move,
        DrawingPointerKind::DoubleClick,
        DrawingPointerKind::Up,
    ];
    let pointers: Vec<DrawingPointer> = kinds
        .into_iter()
        .enumerate()
        .map(|(the, kind)| DrawingPointer {
            kind,
            x: 10.0 + the as f64,
            y: 20.5,
            pressure: if kind == DrawingPointerKind::Up {
                0.0
            } else {
                0.5
            },
            shift: the == 1,
            alt: the == 2,
            cmd: the == 3,
        })
        .collect();
    let snap = DrawingSnap {
        grid: Some(10.0),
        free: true,
        guides: Some(false),
        points: Some(false),
        glyphs: Some(true),
    };
    let style = DrawingStyle {
        stroke: "#000000".into(),
        width: 4.0,
        fill: Some("#ffffff".into()),
        fill_opacity: Some(0.14),
        stroke_opacity: Some(1.0),
    };
    let frame = DrawingFrame {
        matrix: [0.5, 0.25, -0.25, 0.5, 10.0, 20.0],
        bounds: [95.0, 95.0, 205.0, 155.0],
        geometry: [100.0, 100.0, 200.0, 150.0],
    };
    let tools = [
        DrawingTool::Select,
        DrawingTool::Rect,
        DrawingTool::Ellipse,
        DrawingTool::Line,
        DrawingTool::Arrow,
        DrawingTool::Text,
        DrawingTool::Engine { id: "pen".into() },
    ];
    // Ogni specie di ingresso da tastiera, per lo strumento del motore.
    let inputs = vec![
        DrawingInput::Key {
            key: "Enter".into(),
            code: "Enter".into(),
            mods: DrawingKeyMods {
                shift: true,
                alt: false,
                cmd: false,
                ctrl: true,
            },
            pressed: true,
        },
        DrawingInput::Ime {
            preedit: "かな".into(),
            active: Some([0, 2]),
        },
        DrawingInput::Ime {
            preedit: String::new(),
            active: None,
        },
        DrawingInput::Text {
            text: "仮名".into(),
        },
    ];
    let phases = [
        DrawingPhase::Preview,
        DrawingPhase::Commit,
        DrawingPhase::Cancel,
    ];
    let gestures: Vec<Value> = tools
        .into_iter()
        .enumerate()
        .map(|(the, tool)| {
            let select = tool == DrawingTool::Select;
            let text = tool == DrawingTool::Text;
            let engine = matches!(tool, DrawingTool::Engine { .. });
            to_value(DrawingGesture {
                revision,
                phase: phases[the % phases.len()],
                tool,
                layer: (the % 2 == 0).then(|| "l1a2b3c4d".into()),
                selection: if select {
                    vec!["oa1a1a1a1".into()]
                } else {
                    Vec::new()
                },
                zoom: 1.5,
                snap,
                style: (!select).then(|| style.clone()),
                text: text.then(|| "Testo".into()),
                frame: select.then_some(frame),
                events: pointers.clone(),
                inputs: if engine { inputs.clone() } else { Vec::new() },
                anchors: if engine {
                    vec![DrawingAnchor {
                        element: "oc1c1c1c1".into(),
                        subpath: 0,
                        anchor: 1,
                        at: [100.0, 60.0],
                        end: false,
                    }]
                } else {
                    Vec::new()
                },
            })
        })
        .collect();
    let edit = DrawingEdit {
        from: 4,
        to: 5,
        deleted: "a".into(),
        inserted: "bc".into(),
    };
    let preview = DrawingPreview {
        shape: Some(json!({"tag": "rect", "attrs": {"id": "@1", "x": "0"}})),
        matrix: Some([1.0, 0.0, 0.0, 1.0, 7.0, 5.0]),
        marquee: Some([0.0, 0.0, 10.0, 20.0]),
        overlays: Vec::new(),
    };
    // Ogni specie di segno di uno strumento del motore, con ogni ruolo.
    let roles = [
        DrawingOverlayRole::Selection,
        DrawingOverlayRole::Guide,
        DrawingOverlayRole::Preview,
        DrawingOverlayRole::Measure,
        DrawingOverlayRole::Perspective,
    ];
    let overlays = vec![
        DrawingOverlay::Marquee {
            rect: [1.0, 2.0, 30.0, 40.0],
        },
        DrawingOverlay::Path {
            d: "M0 0 C10 0 20 10 20 20".into(),
            role: roles[2],
            width: 1.0,
            dashed: false,
        },
        DrawingOverlay::Line {
            a: [0.0, 0.0],
            b: [10.0, 0.0],
            role: roles[1],
            dashed: true,
        },
        DrawingOverlay::Anchor {
            at: [20.0, 20.0],
            role: roles[0],
            filled: true,
            size: 7.0,
        },
        DrawingOverlay::CurvePoint {
            at: [5.0, 5.0],
            role: roles[0],
            filled: false,
            size: 6.0,
        },
        DrawingOverlay::Handle {
            at: [10.0, 0.0],
            role: roles[0],
        },
        DrawingOverlay::Label {
            at: [3.0, 4.0],
            text: "anchor".into(),
            role: roles[1],
        },
        DrawingOverlay::Measure {
            at: [3.0, 4.0],
            text: "W: 20 px".into(),
        },
        DrawingOverlay::Distance {
            a: [0.0, 0.0],
            b: [0.0, 12.0],
            text: "12 px".into(),
            role: roles[3],
        },
        DrawingOverlay::Highlight {
            quad: [[0.0, 0.0], [5.0, 0.0], [5.0, 5.0], [0.0, 5.0]],
            role: roles[0],
        },
        DrawingOverlay::Swatch {
            at: [8.0, 8.0],
            color: "#d55e00ff".into(),
            selected: true,
        },
        DrawingOverlay::GridLine {
            a: [0.0, 0.0],
            b: [100.0, 50.0],
            role: roles[4],
        },
    ];
    let engine_preview = DrawingPreview {
        overlays: overlays.clone(),
        ..DrawingPreview::default()
    };
    let state = DrawingToolState {
        busy: true,
        transforming: false,
        wants_text: true,
        composing: true,
        cursor: "pen_close".into(),
        options: json!({"rubber_band": true}),
        anchors: vec![DrawingAnchor {
            element: "p1".into(),
            subpath: 0,
            anchor: 2,
            at: [12.5, -3.0],
            end: true,
        }],
        switch_tool: Some("type".into()),
        claims_keys: vec!["Delete".into()],
    };
    let reasons: Vec<Value> = [
        DrawingDisabledReason::NoSelection,
        DrawingDisabledReason::NeedsPath,
        DrawingDisabledReason::NeedsText,
        DrawingDisabledReason::NeedsGroup,
        DrawingDisabledReason::NeedsTwo,
        DrawingDisabledReason::NeedsAnchors,
        DrawingDisabledReason::FubInk,
        DrawingDisabledReason::ReadOnly,
        DrawingDisabledReason::Unmapped,
        DrawingDisabledReason::Other {
            text: "Niente da cambiare".into(),
        },
    ]
    .into_iter()
    .map(to_value)
    .collect();
    let refusals = [
        DrawingRefusal::Stale,
        DrawingRefusal::Unmapped,
        DrawingRefusal::Empty,
        DrawingRefusal::Unsupported,
        DrawingRefusal::TooLarge,
        DrawingRefusal::Closed,
        DrawingRefusal::NotReady,
        DrawingRefusal::Locked,
        DrawingRefusal::Hidden,
        DrawingRefusal::NoMemory,
        DrawingRefusal::NoPreview,
        DrawingRefusal::UnknownTool,
        DrawingRefusal::LosesLink,
    ];
    let mut outcomes = vec![
        to_value(DrawingOutcome {
            revision,
            preview: Some(preview.clone()),
            ops: None,
            selection: vec!["oa1a1a1a1".into()],
            losses: Vec::new(),
            refused: None,
            frame: None,
            state: None,
            reading: None,
        }),
        to_value(DrawingOutcome {
            revision,
            preview: None,
            ops: Some(r#"[{"op":"set","id":"oa1a1a1a1","attrs":{"x":"7"}}]"#.into()),
            selection: vec!["oa1a1a1a1".into(), "ob2b2b2b2".into()],
            losses: vec![loss(DrawingLossKind::Approximated)],
            refused: None,
            frame: Some(frame),
            state: None,
            reading: None,
        }),
        // L'anteprima di uno strumento del motore: solo segni, con lo stato.
        to_value(DrawingOutcome {
            revision,
            preview: Some(engine_preview.clone()),
            ops: None,
            selection: Vec::new(),
            losses: Vec::new(),
            refused: None,
            frame: None,
            state: Some(state.clone()),
            reading: Some(json!({"bounds": [0, 0, 20, 20]})),
        }),
    ];
    outcomes.extend(refusals.into_iter().map(|refused| {
        to_value(DrawingOutcome {
            revision,
            preview: None,
            ops: None,
            selection: Vec::new(),
            losses: Vec::new(),
            refused: Some(refused),
            frame: None,
            state: None,
            reading: None,
        })
    }));
    json!({
        "DrawingOpen": [to_value(DrawingOpen {
            instance: "drawing-1".into(),
            revision,
            mapped: 12,
            unmapped: 1,
            losses: vec![
                loss(DrawingLossKind::Unmapped),
                loss(DrawingLossKind::Approximated),
                loss(DrawingLossKind::Unsupported),
            ],
        })],
        "DrawingLoss": [to_value(loss(DrawingLossKind::Unmapped))],
        "DrawingSync": [
            to_value(DrawingSync {
                revision,
                change: DrawingChange::Edits {
                    edits: vec![edit.clone()],
                    length_before: 10,
                    length_after: 11,
                },
            }),
            to_value(DrawingSync {
                revision,
                change: DrawingChange::Text { text: "<svg/>\n".into() },
            }),
        ],
        "DrawingEdit": [to_value(edit)],
        "DrawingSynced": [to_value(DrawingSynced { revision })],
        "DrawingPointer": pointers.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingSnap": [to_value(snap), to_value(DrawingSnap::default())],
        "DrawingStyle": [to_value(style)],
        "DrawingFrame": [to_value(frame)],
        "DrawingGesture": gestures,
        "DrawingPreview": [
            to_value(preview),
            to_value(engine_preview),
            to_value(DrawingPreview::default()),
        ],
        "DrawingOutcome": outcomes,
        "DrawingCommandInfo": [
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_STROKE_COLOR.into(),
                enabled: true,
                disabled_reason: None,
            }),
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_FILL_COLOR.into(),
                enabled: false,
                disabled_reason: Some(DrawingDisabledReason::NoSelection),
            }),
            to_value(DrawingCommandInfo {
                id: DRAWING_COMMAND_WIDTH.into(),
                enabled: false,
                disabled_reason: Some(DrawingDisabledReason::Other {
                    text: "Niente da cambiare".into(),
                }),
            }),
        ],
        "DrawingDisabledReason": reasons,
        "DrawingInput": inputs.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingOverlay": overlays.into_iter().map(to_value).collect::<Vec<_>>(),
        "DrawingToolState": [to_value(state)],
        "DrawingCommandRequest": [
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_STROKE_COLOR.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: json!("#d55e00"),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_FILL_COLOR.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: Value::Null,
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_WIDTH.into(),
                selection: vec!["oa1a1a1a1".into()],
                value: json!(2.5),
                preview: true,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_TOOL_OPTION.into(),
                selection: Vec::new(),
                value: json!({"strumento": "pen", "chiave": "rubber_band", "valore": false}),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_TOOL_STATE.into(),
                selection: Vec::new(),
                value: json!({"strumento": "directSelection"}),
                preview: false,
            }),
            to_value(DrawingCommandRequest {
                revision,
                id: DRAWING_COMMAND_FAMILY_PREPARE.into(),
                selection: Vec::new(),
                value: json!({"famiglia": "tracciati"}),
                preview: false,
            }),
        ],
    })
}
