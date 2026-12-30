//! Le prove di [`super`]: l'export del sito e i controlli prima della rete.
use super::*;

fn approved() -> (ClientManifest, Vec<LinkedDoc>, Vec<CommitPage>) {
    let html = "<h1>Public</h1>".to_string();
    (
        ClientManifest {
            site_id: "blog".into(),
            version: u64::MAX,
            allowlist: vec!["index.html".into()],
            pages: vec![ManifestPage {
                path: "index.html".into(),
                doc_id: Some("public.md".into()),
                html_sha: digest_hex(html.as_bytes()),
            }],
            assets: vec![],
            no_private_leak: true,
        },
        vec![
            LinkedDoc {
                doc_id: "public.md".into(),
                allowed: true,
                excluded: false,
                linked_only: false,
            },
            LinkedDoc {
                doc_id: "private.md".into(),
                allowed: false,
                excluded: true,
                linked_only: true,
            },
        ],
        vec![CommitPage {
            path: "index.html".into(),
            doc_id: Some("public.md".into()),
            html,
        }],
    )
}

#[test]
fn preflight_checks_allowlist_provenance_and_exact_bodies() {
    let (mut manifest, vault, mut pages) = approved();
    assert_eq!(
        preflight_commit("blog", &manifest, &pages, &[], &vault).unwrap(),
        vec!["private.md"]
    );
    pages[0].html.push_str(" private.md");
    assert_eq!(
        preflight_commit("blog", &manifest, &pages, &[], &vault),
        Err("page body does not match approved manifest")
    );
    manifest.pages[0].html_sha = digest_hex(pages[0].html.as_bytes());
    assert_eq!(
        preflight_commit("blog", &manifest, &pages, &[], &vault),
        Err("private document reference in page")
    );
    manifest.pages[0].path = "private/index.html".into();
    pages[0].path = manifest.pages[0].path.clone();
    assert_eq!(
        preflight_commit("blog", &manifest, &pages, &[], &vault),
        Err("unsafe or duplicate manifest path")
    );
}

#[test]
fn manifest_version_wire_preserves_u64_max() {
    let (manifest, _, _) = approved();
    let value = serde_json::to_value(&manifest).unwrap();
    assert_eq!(value["version"], "18446744073709551615");
    assert_eq!(
        serde_json::from_value::<ClientManifest>(value)
            .unwrap()
            .version,
        u64::MAX
    );
    let numeric = serde_json::json!({
        "site_id": "blog", "version": 42, "allowlist": [], "pages": [], "assets": [],
        "no_private_leak": true
    });
    assert_eq!(
        serde_json::from_value::<ClientManifest>(numeric)
            .unwrap()
            .version,
        42
    );
}

#[test]
fn asset_preflight_rejects_remote_css_and_scans_binary_private_bytes() {
    assert!(verified_asset("theme.css", b"body{color:#333}"));
    assert!(verified_asset(
        "theme.css",
        b"p {\r\n\tcolor: red;\r\n}\r\n"
    ));
    assert!(!verified_asset(
        "theme.css",
        b"body{background:url(https://tracker.test/x)}"
    ));
    let (mut manifest, vault, pages) = approved();
    let bytes = b"\x89PNG\r\n\x1a\n\xffprivate.md";
    assert!(verified_asset("logo.png", bytes));
    let sha = digest_hex(bytes);
    manifest.allowlist.push("logo.png".into());
    manifest.assets.push(ManifestAsset {
        path: "logo.png".into(),
        sha: sha.clone(),
    });
    let assets = vec![CommitAsset {
        path: "logo.png".into(),
        sha,
        bytes_b64: {
            use base64::Engine as _;
            base64::engine::general_purpose::STANDARD.encode(bytes)
        },
    }];
    assert_eq!(
        preflight_commit("blog", &manifest, &pages, &assets, &vault),
        Err("private document reference in asset")
    );
}

#[test]
fn real_vault_export_sends_only_explicit_static_note() {
    use fub_abi::format::ParseContext;
    use fub_abi::FormatProvider;
    use fub_sdk::testing::MemoryHost;

    let public = "---\npublish: true\n---\n# Published\nSafe text";
    let private = "---\npublish: true\nprivate: true\n---\n# Secret";
    let provider = fub_format_markdown::MarkdownProvider::new();
    let host = MemoryHost::new()
        .with_document("public.md", public)
        .with_model(
            "public.md",
            provider
                .parse(&public.into(), &ParseContext::obsidian("public.md"))
                .unwrap(),
        )
        .with_document("private.md", private)
        .with_model(
            "private.md",
            provider
                .parse(&private.into(), &ParseContext::obsidian("private.md"))
                .unwrap(),
        );
    let export = collect_export(&host, "blog", 1).unwrap();
    assert_eq!(export.manifest.allowlist, vec!["index.html", "public.html"]);
    assert_eq!(export.pages.len(), 2);
    assert!(export
        .pages
        .iter()
        .any(|page| page.path == "public.html" && page.html.contains("Published")));
    assert!(export
        .pages
        .iter()
        .all(|page| !page.html.contains("Secret")));
    assert_eq!(
        export
            .vault
            .iter()
            .filter(|doc| doc.excluded)
            .map(|doc| doc.doc_id.as_str())
            .collect::<Vec<_>>(),
        vec!["private.md"]
    );
    assert!(export.assets.is_empty());
}
#[test]
fn published_local_links_resolve_only_against_approved_pages() {
    use fub_abi::format::ParseContext;
    use fub_abi::FormatProvider;
    use fub_sdk::testing::MemoryHost;
    let provider = fub_format_markdown::MarkdownProvider::new();
    let source = "---\npublish: true\n---\n# First\n[Second](second.md)";
    let target = "---\npublish: true\n---\n# Second";
    let host = MemoryHost::new()
        .with_document("first.md", source)
        .with_model(
            "first.md",
            provider
                .parse(&source.into(), &ParseContext::obsidian("first.md"))
                .unwrap(),
        )
        .with_document("second.md", target)
        .with_model(
            "second.md",
            provider
                .parse(&target.into(), &ParseContext::obsidian("second.md"))
                .unwrap(),
        );
    let export = collect_export(&host, "blog", 1).unwrap();
    assert!(export.pages.iter().any(
        |page| page.path == "first.html" && page.html.contains("href=\"/s/blog/second.html\"")
    ));
    let private = "---\nprivate: true\n---\n# Secret";
    let host = MemoryHost::new()
        .with_document("first.md", source)
        .with_model(
            "first.md",
            provider
                .parse(&source.into(), &ParseContext::obsidian("first.md"))
                .unwrap(),
        )
        .with_document("second.md", private)
        .with_model(
            "second.md",
            provider
                .parse(&private.into(), &ParseContext::obsidian("second.md"))
                .unwrap(),
        );
    assert!(collect_export(&host, "blog", 1).is_err());
}
