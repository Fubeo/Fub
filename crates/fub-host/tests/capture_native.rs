use fub_abi::model::DocId;
use fub_host::automation::{
    nm_frame_to_str, nm_pairing_gate, read_nm_frame, validate_callback, validate_capture_v1,
    validate_envelope, validate_nm_attachment_begin, validate_nm_attachment_chunk,
    validate_nm_attachment_commit, validate_nm_request, write_nm_frame, AttachmentMeta,
    AutomationKind, CallbackPolicy, CaptureEnvelope, CaptureMode, CapturePayloadV1, CaptureTarget,
    NmAttachmentBegin, NmAttachmentChunk, NmAttachmentCommit, NmRequest, PairEntry, PairScope,
    ATTACHMENT_MAX_BYTES, NM_ATTACHMENT_BEGIN_KIND, NM_ATTACHMENT_CHUNK_KIND,
    NM_ATTACHMENT_COMMIT_KIND, NM_REQUEST_KIND,
};

fn envelope() -> CaptureEnvelope {
    CaptureEnvelope {
        nonce: "capture-once".into(),
        origin: "clipper-extension".into(),
        extension_id: Some("clipper@fub.local".into()),
        timestamp_ms: Some(1),
    }
}
fn target() -> CaptureTarget {
    CaptureTarget {
        mode: CaptureMode::Create,
        vault: Some("main".into()),
        folder: Some("Clips/Web".into()),
        note: None,
    }
}
fn payload() -> CapturePayloadV1 {
    CapturePayloadV1 {
        v: 1,
        title: "Original".into(),
        markdown: "body".into(),
        source_url: Some("https://example.test/article".into()),
        properties: None,
        target: target(),
    }
}
fn pairs() -> Vec<PairEntry> {
    vec![PairEntry {
        extension_id: "clipper@fub.local".into(),
        vault: Some("main".into()),
        folder: Some("Clips".into()),
    }]
}

#[test]
fn capture_and_envelope_fail_closed_on_cross_transport_payloads() {
    let mut p = payload();
    assert!(validate_capture_v1(&p).is_ok());
    p.v = 2;
    assert_eq!(
        validate_capture_v1(&p).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    p.v = 1;
    p.markdown = "é".repeat(524_289);
    assert_eq!(
        validate_capture_v1(&p).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    p = payload();
    p.source_url = Some("https://user:secret@example.test/".into());
    assert_eq!(
        validate_capture_v1(&p).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    p = payload();
    p.target.folder = Some("../outside".into());
    assert_eq!(
        validate_capture_v1(&p).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    p = payload();
    p.target.mode = CaptureMode::Append;
    assert_eq!(
        validate_capture_v1(&p).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    let mut e = envelope();
    e.origin = "web-page".into();
    assert_eq!(
        validate_envelope(&e).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    e = envelope();
    e.nonce = "\n".into();
    assert_eq!(
        validate_envelope(&e).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    let mut nm = NmRequest {
        kind: NM_REQUEST_KIND.into(),
        v: 1,
        envelope: envelope(),
        payload: payload(),
    };
    assert!(validate_nm_request(&nm).is_ok());
    nm.kind = "note.delete".into();
    assert_eq!(
        validate_nm_request(&nm).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    nm.kind = NM_REQUEST_KIND.into();
    nm.v = 2;
    assert_eq!(
        validate_nm_request(&nm).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
}

#[test]
fn pairing_is_bound_to_extension_vault_and_folder_boundary() {
    let paired = pairs();
    let scope = nm_pairing_gate(&paired, &envelope(), Some("main"), true).unwrap();
    assert_eq!(scope, PairScope::Folders(vec!["Clips".into()]));
    // Un'altra estensione, un altro vault o nessuna estensione: manca il
    // consenso.
    let mut other = envelope();
    other.extension_id = Some("other@fub.local".into());
    assert!(nm_pairing_gate(&paired, &other, Some("main"), true).is_err());
    other.extension_id = None;
    assert!(nm_pairing_gate(&paired, &other, Some("main"), true).is_err());
    assert!(nm_pairing_gate(&paired, &envelope(), Some("private"), true).is_err());
    // Il vault scelto da chi ha abbinato non dipende dall'elenco di Fub; quello
    // scelto dalla richiesta sì, con e senza cartella.
    assert!(nm_pairing_gate(&paired, &envelope(), Some("main"), false).is_ok());
    for folder in [None, Some("Clips".to_string())] {
        let anywhere = [PairEntry {
            vault: None,
            folder,
            ..paired[0].clone()
        }];
        assert!(nm_pairing_gate(&anywhere, &envelope(), Some("main"), true).is_ok());
        assert!(nm_pairing_gate(&anywhere, &envelope(), Some("main"), false).is_err());
    }

    let root = tempfile::tempdir().unwrap();
    let admits = |scope: &PairScope, doc: &str| scope.admits(root.path(), &DocId::new(doc));
    for doc in ["Clips/a.md", "Clips/Web/a.md"] {
        assert!(admits(&scope, doc).is_ok(), "{doc}");
    }
    for doc in [
        "a.md",
        "Clips.md",
        "ClipsExtra/a.md",
        "clips/a.md",
        "Altra/Clips/a.md",
    ] {
        let refused = admits(&scope, doc).unwrap_err();
        assert_eq!(refused.kind(), AutomationKind::Denied, "{doc}");
        assert!(refused.message().contains("«Clips»"), "{doc}");
    }

    let paired_to = |folders: &[Option<&str>]| {
        let pairs: Vec<PairEntry> = folders
            .iter()
            .map(|folder| PairEntry {
                extension_id: "clipper@fub.local".into(),
                vault: None,
                folder: folder.map(str::to_string),
            })
            .collect();
        PairScope::of(&pairs, "clipper@fub.local", Some("main"), true).unwrap()
    };
    assert_eq!(paired_to(&[None]), PairScope::WholeVault);
    assert_eq!(paired_to(&[Some("Clips"), Some("")]), PairScope::WholeVault);
    // Solo una cartella che manca, o vuota davvero, è tutto il vault: una che
    // si svuota normalizzandola è scritta male e non permette niente.
    for blank in ["/", "/ /", " ", " / ", "\\", "//"] {
        let pair = PairEntry {
            extension_id: "clipper@fub.local".into(),
            vault: None,
            folder: Some(blank.into()),
        };
        assert_eq!(
            PairScope::of(&[pair], "clipper@fub.local", None, true),
            None,
            "{blank:?}"
        );
        let beside = paired_to(&[Some(blank), Some("Clips")]);
        assert!(admits(&beside, "Altra/a.md").is_err(), "{blank:?}");
        assert!(admits(&beside, "Clips/a.md").is_ok(), "{blank:?}");
    }
    // Le forme di cortesia di una cartella scritta a mano, e due cartelle.
    let both = paired_to(&[Some(" /Clips/ "), Some("Note\\Web")]);
    assert!(admits(&both, "Clips/a.md").is_ok());
    assert!(admits(&both, "Note/Web/a.md").is_ok());
    assert!(admits(&both, "Note/a.md").is_err());
    // Una cartella accoppiata in forma scomposta: una nota nuova nasce composta.
    let accented = paired_to(&[Some("Caffe\u{301}")]);
    assert!(admits(&accented, "Caffe\u{301}/a.md").is_ok());
    assert!(admits(&accented, "Caff\u{e8}/a.md").is_err());
    assert!(admits(&accented, "Caff\u{e9}/a.md").is_ok());
    // Una cartella che non è una cartella non apre il vault.
    let unreadable = PairEntry {
        folder: Some("\\".into()),
        ..pairs().remove(0)
    };
    assert_eq!(
        PairScope::of(&[unreadable], "clipper@fub.local", Some("main"), true),
        None
    );
}

#[test]
fn native_frames_are_length_prefixed_bounded_and_strict_utf8() {
    let mut bytes = Vec::new();
    write_nm_frame(&mut bytes, br#"{"kind":"fub-capture-v1"}"#).unwrap();
    assert_eq!(
        u32::from_le_bytes(bytes[..4].try_into().unwrap()) as usize,
        bytes.len() - 4
    );
    assert_eq!(
        nm_frame_to_str(&read_nm_frame(&mut bytes.as_slice()).unwrap()).unwrap(),
        "{\"kind\":\"fub-capture-v1\"}"
    );
    assert_eq!(
        read_nm_frame(&mut [0u8; 4].as_slice()).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    assert_eq!(
        read_nm_frame(&mut u32::MAX.to_le_bytes().as_slice())
            .unwrap_err()
            .kind(),
        AutomationKind::BadArgs
    );
    let cut = [3, 0, 0, 0, 1];
    assert_eq!(
        read_nm_frame(&mut cut.as_slice()).unwrap_err().kind(),
        AutomationKind::Unavailable
    );
    assert_eq!(
        nm_frame_to_str(&[0xff]).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    assert_eq!(
        write_nm_frame(&mut Vec::new(), &[]).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
}

#[test]
fn native_attachment_requires_digest_safe_name_scope_and_bounded_ordered_wire() {
    let mut begin = NmAttachmentBegin {
        kind: NM_ATTACHMENT_BEGIN_KIND.into(),
        v: 1,
        envelope: envelope(),
        target: target(),
        attachment: AttachmentMeta {
            name: "photo.png".into(),
            sha256: "a".repeat(64),
            bytes: ATTACHMENT_MAX_BYTES,
        },
    };
    assert!(validate_nm_attachment_begin(&begin).is_ok());
    begin.attachment.name = "../escape.png".into();
    assert_eq!(
        validate_nm_attachment_begin(&begin).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    begin.attachment.name = "photo.png".into();
    begin.attachment.sha256 = "A".repeat(64);
    assert_eq!(
        validate_nm_attachment_begin(&begin).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    begin.attachment.sha256 = "a".repeat(64);
    begin.attachment.bytes += 1;
    assert_eq!(
        validate_nm_attachment_begin(&begin).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    begin.attachment.bytes = 1;
    begin.target.mode = CaptureMode::Append;
    assert_eq!(
        validate_nm_attachment_begin(&begin).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    let mut chunk = NmAttachmentChunk {
        kind: NM_ATTACHMENT_CHUNK_KIND.into(),
        v: 1,
        envelope: envelope(),
        transfer_id: "transfer-1".into(),
        index: 0,
        data: "YQ==".into(),
    };
    assert!(validate_nm_attachment_chunk(&chunk).is_ok());
    chunk.data = "not!base64".into();
    assert_eq!(
        validate_nm_attachment_chunk(&chunk).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    chunk.data = "YQ==".into();
    chunk.index = 64;
    assert_eq!(
        validate_nm_attachment_chunk(&chunk).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
    let mut commit = NmAttachmentCommit {
        kind: NM_ATTACHMENT_COMMIT_KIND.into(),
        v: 1,
        envelope: envelope(),
        transfer_id: "transfer-1".into(),
    };
    assert!(validate_nm_attachment_commit(&commit).is_ok());
    commit.transfer_id = "../steal".into();
    assert_eq!(
        validate_nm_attachment_commit(&commit).unwrap_err().kind(),
        AutomationKind::BadArgs
    );
}

#[test]
fn a_callback_never_carries_a_secret_in_its_query() {
    let policy = CallbackPolicy {
        allowed_schemes: vec!["app".into()],
        ..CallbackPolicy::deny_all()
    };
    let callback = |name: &str| validate_callback(&format!("app://fatto?{name}=x"), &policy);
    for name in [
        "token",
        "secret",
        "password",
        "bearer",
        "access_token",
        "api_key",
        "key",
        "apikey",
        "auth",
        "API-Key",
        "authorization",
        "client_secret",
        "refresh_token",
        "id_token",
        "private_key",
        "passphrase",
        "jwt",
        "sig",
        "signature",
        "%6Bey",
    ] {
        assert_eq!(
            callback(name).map_err(|error| error.kind()),
            Err(AutomationKind::BadArgs),
            "{name}"
        );
    }
    for name in [
        "id", "note", "title", "state", "x-source", "keyword", "keyboard", "author", "design",
        "tokens", "monkey",
    ] {
        assert!(callback(name).is_ok(), "{name}");
    }
}

#[test]
fn a_callback_never_carries_a_secret_elsewhere_in_the_address() {
    let policy = CallbackPolicy {
        allowed_schemes: vec!["app".into()],
        ..CallbackPolicy::deny_all()
    };
    let callback = |rest: &str| validate_callback(&format!("app://fatto{rest}"), &policy);
    for rest in [
        // Le grafie dello stesso nome.
        "?accessToken=x",
        "?ACCESS-TOKEN=x",
        "?refreshToken=x",
        "?idToken=x",
        "?clientSecret=x",
        "?x=1&apiKey=x",
        "?token[]=x",
        "?token%5B%5D=x",
        "?%20token=x",
        "?%252574oken=x",
        // `;` separa come `&`.
        "?id=1;token=x",
        // Il frammento, anche con una query sua.
        "#access_token=x",
        "#id=1&token=x",
        "#/fatto?token=x",
        "?id=1#token=x",
        // Un indirizzo dentro il valore, codificato o no.
        "?next=https%3A%2F%2Fa.example%2F%3Ftoken%3Dx",
        "?next=https%253A%252F%252Fa.example%252F%253Fid%253D1%2526token%253Dx",
        "?next=https%3A%2F%2Fa.example%2F%23access_token%3Dx",
        "?next=%2Ffatto%3Ftoken%3Dx",
        "#next=https%3A%2F%2Fa.example%2F%3Ftoken%3Dx",
    ] {
        assert_eq!(
            callback(rest).map_err(|error| error.kind()),
            Err(AutomationKind::BadArgs),
            "{rest}"
        );
    }
    for rest in [
        "?session=mattina",
        "#token",
        "#sezione",
        "?id=token",
        "?next=https%3A%2F%2Fa.example%2F%3Fid%3D1",
        "?testo=Vedi%3F%20token%3D1",
        "/token/abc",
    ] {
        assert!(callback(rest).is_ok(), "{rest}");
    }
}
