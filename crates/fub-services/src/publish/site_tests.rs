//! The life of a published site: commit, rollback, repair, leftovers.

use super::super::leftovers::IN_PROGRESS;
use super::super::manifest::{AssetEntry, PageBody, PageEntry};
use super::*;
use base64::Engine as _;

fn fixture() -> PathBuf {
    let data = std::env::temp_dir().join(format!("fub-publish-site-{}", uuid::Uuid::new_v4()));
    create_site(&data, "blog", "alice", None).unwrap();
    data
}

fn request(html: &str) -> CommitRequest {
    CommitRequest {
        protocol: "fub-publish/1".to_string(),
        site_id: "blog".to_string(),
        manifest: PublishManifest {
            site_id: "blog".to_string(),
            version: 1,
            allowlist: vec!["index.html".to_string()],
            pages: vec![PageEntry {
                path: "index.html".to_string(),
                doc_id: Some("notes/public.md".to_string()),
                html_sha: sha256_hex(html.as_bytes()),
            }],
            assets: Vec::new(),
            no_private_leak: true,
        },
        pages: vec![PageBody {
            path: "index.html".to_string(),
            doc_id: Some("notes/public.md".to_string()),
            html: html.to_string(),
        }],
        assets: Vec::new(),
        excluded_private: Vec::new(),
    }
}

fn publish(data: &Path, html: &str) -> u64 {
    let mut request = request(html);
    request.manifest.version = load_record(data, "blog")
        .unwrap()
        .versions
        .iter()
        .max()
        .copied()
        .unwrap_or(0)
        + 1;
    commit_site(
        data,
        &request,
        &[],
        SiteQuota {
            max_asset_bytes: 1024,
            max_site_bytes: 4096,
        },
        16,
        1,
        false,
    )
    .unwrap()
    .1
}

#[test]
fn unpublished_pointer_survives_recovery_even_with_history_and_stale_live() {
    let data = fixture();
    fs::write(data.join("vault-sentinel"), b"local secret").unwrap();
    assert_eq!(publish(&data, "<h1>public</h1>"), 1);
    unpublish_site(&data, "blog").unwrap();
    let dir = site_dir(&data, "blog");
    link_bundle(&bundle_link_target(1), &dir.join("live")).unwrap();
    assert_eq!(recover_interrupted_commit(&data, "blog").unwrap(), None);
    assert!(matches!(
        resolve_static(&data, "blog", "index.html"),
        Err(SiteError::NotPublished(_))
    ));
    assert_eq!(status_of(&data, "blog").unwrap().versions, vec![1]);
    assert!(!dir.join("live").exists());
    assert_eq!(
        fs::read(data.join("vault-sentinel")).unwrap(),
        b"local secret"
    );
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn interrupted_rollback_reconciles_to_durable_pointer_without_leaking_manifest() {
    let data = fixture();
    assert_eq!(publish(&data, "one"), 1);
    assert_eq!(publish(&data, "two"), 2);
    let dir = site_dir(&data, "blog");
    let temp = dir.join(".simulated-swap");
    link_bundle(&bundle_link_target(1), &temp).unwrap();
    fs::rename(&temp, dir.join("live")).unwrap(); // crash before record update
    assert_eq!(recover_interrupted_commit(&data, "blog").unwrap(), Some(2));
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>two</main>")
    );
    let (html, content_type) = resolve_static(&data, "blog", "index.html").unwrap();
    match crate::site_isolation::serve_headers(&data, "blog", None, content_type, &html) {
        crate::site_isolation::ServeDecision::Allow(headers) => {
            let policy = headers
                .iter()
                .find(|(name, _)| *name == "content-security-policy")
                .unwrap();
            assert!(
                !policy.1.contains("sandbox"),
                "safe assembled pages retain their own origin"
            );
        }
        crate::site_isolation::ServeDecision::DenyOrigin => panic!("local site denied"),
    }
    rollback_site(&data, "blog", 1).unwrap();
    link_bundle(&bundle_link_target(2), &temp).unwrap();
    fs::rename(&temp, dir.join("live")).unwrap(); // stale live after committed rollback
    assert_eq!(recover_interrupted_commit(&data, "blog").unwrap(), Some(1));
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>one</main>")
    );
    assert!(matches!(
        resolve_static(&data, "blog", "manifest.json"),
        Err(SiteError::StaticNotFound(_))
    ));
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn static_reads_never_repair_and_report_the_drift() {
    let data = fixture();
    assert_eq!(publish(&data, "one"), 1);
    assert_eq!(publish(&data, "two"), 2);
    assert!(!live_needs_repair(&data, "blog"));
    let dir = site_dir(&data, "blog");
    let temp = dir.join(".simulated-swap");
    link_bundle(&bundle_link_target(1), &temp).unwrap();
    fs::rename(&temp, dir.join("live")).unwrap(); // live disagrees with the record
    assert!(live_needs_repair(&data, "blog"));
    read_static(&data, "blog", "index.html").unwrap();
    assert_eq!(
        fs::read_link(dir.join("live")).unwrap(),
        bundle_link_target(1),
        "a read never repairs"
    );
    assert_eq!(recover_interrupted_commit(&data, "blog").unwrap(), Some(2));
    assert!(!live_needs_repair(&data, "blog"));
    fs::create_dir(dir.join(".live-previous")).unwrap();
    assert!(live_needs_repair(&data, "blog"));
    assert_eq!(recover_interrupted_commit(&data, "blog").unwrap(), None);
    assert!(!dir.join(".live-previous").exists());
    unpublish_site(&data, "blog").unwrap();
    assert!(!live_needs_repair(&data, "blog"));
    link_bundle(&bundle_link_target(2), &dir.join("live")).unwrap();
    assert!(live_needs_repair(&data, "blog"));
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn replayed_manifest_cannot_replace_live_and_crash_orphan_does_not_block_retry() {
    let data = fixture();
    publish(&data, "one");
    let stale = request("stale");
    assert!(matches!(
        commit_site(
            &data,
            &stale,
            &[],
            SiteQuota {
                max_asset_bytes: 1024,
                max_site_bytes: 4096,
            },
            16,
            1,
            false
        ),
        Err(SiteError::StaleVersion {
            expected: 2,
            received: 1
        })
    ));
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>one</main>")
    );
    let dir = site_dir(&data, "blog");
    fs::create_dir_all(dir.join("versions/2")).unwrap();
    fs::create_dir_all(dir.join("bundles/2")).unwrap();
    assert_eq!(publish(&data, "two"), 2);
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>two</main>")
    );
    fs::remove_dir_all(data).unwrap();
}

fn in_progress(dir: &Path) -> Vec<String> {
    fs::read_dir(dir)
        .unwrap()
        .map(|entry| entry.unwrap().file_name().to_string_lossy().into_owned())
        .filter(|name| IN_PROGRESS.iter().any(|prefix| name.starts_with(prefix)))
        .collect()
}

#[test]
fn a_failed_publish_leaves_no_copy_behind_and_the_next_one_clears_a_crash() {
    let data = fixture();
    publish(&data, "one");
    let dir = site_dir(&data, "blog");
    // Two pages where one is the folder of the other: the write fails
    // with the first already on disk.
    let mut clash = request("two");
    clash.manifest.version = 2;
    for path in ["a.html", "a.html/b.html"] {
        clash.manifest.allowlist.push(path.to_string());
        clash.manifest.pages.push(PageEntry {
            path: path.to_string(),
            doc_id: None,
            html_sha: sha256_hex(b"two"),
        });
        clash.pages.push(PageBody {
            path: path.to_string(),
            doc_id: None,
            html: "two".to_string(),
        });
    }
    let quota = SiteQuota {
        max_asset_bytes: 1024,
        max_site_bytes: 65536,
    };
    let error = commit_site(&data, &clash, &[], quota, 16, 1, false).unwrap_err();
    assert!(matches!(error, SiteError::Io(_)), "{error:?}");
    assert_eq!(in_progress(&dir), Vec::<String>::new());

    // What a crash halfway leaves.
    fs::create_dir_all(dir.join("staging.1-1/img")).unwrap();
    fs::create_dir_all(dir.join("snapshot.1-1")).unwrap();
    link_bundle(&bundle_link_target(1), &dir.join(".live-link-1-1")).unwrap();
    assert_eq!(publish(&data, "two"), 2);
    assert_eq!(in_progress(&dir), Vec::<String>::new());
    assert!(dir.join("bundles/1/index.html").exists());
    fs::remove_dir_all(data).unwrap();
}

/// Runs `work` while `folder` accepts no new entries.
#[cfg(unix)]
fn while_read_only<T>(folder: &Path, work: impl FnOnce() -> T) -> T {
    use std::os::unix::fs::PermissionsExt as _;
    fs::set_permissions(folder, fs::Permissions::from_mode(0o555)).unwrap();
    let result = work();
    fs::set_permissions(folder, fs::Permissions::from_mode(0o755)).unwrap();
    result
}

#[cfg(unix)]
#[test]
fn a_publish_that_fails_halfway_leaves_no_version_behind() {
    let data = fixture();
    publish(&data, "one");
    let dir = site_dir(&data, "blog");
    let mut second = request("two");
    second.manifest.version = 2;
    let quota = SiteQuota {
        max_asset_bytes: 1024,
        max_site_bytes: 65536,
    };
    let error = while_read_only(&dir.join("bundles"), || {
        commit_site(&data, &second, &[], quota, 16, 1, false).unwrap_err()
    });
    assert!(matches!(error, SiteError::Io(_)), "{error:?}");
    assert!(!dir.join("versions/2").exists());
    assert_eq!(in_progress(&dir), Vec::<String>::new());
    assert_eq!(read_live_version(&data, "blog").unwrap(), Some(1));
    assert_eq!(publish(&data, "two"), 2);
    fs::remove_dir_all(data).unwrap();
}

#[cfg(unix)]
#[test]
fn a_rollback_that_fails_leaves_no_copy_behind() {
    let data = fixture();
    publish(&data, "one");
    publish(&data, "two");
    let dir = site_dir(&data, "blog");
    fs::remove_dir_all(dir.join("bundles/1")).unwrap();
    while_read_only(&dir.join("bundles"), || {
        rollback_site(&data, "blog", 1).unwrap_err()
    });
    assert_eq!(in_progress(&dir), Vec::<String>::new());
    assert_eq!(
        rollback_site(&data, "blog", 1).unwrap().live_version,
        Some(1)
    );
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn a_live_tree_that_cannot_be_swapped_leaves_no_link_behind() {
    let data = fixture();
    publish(&data, "one");
    let dir = site_dir(&data, "blog");
    remove_live(&dir).unwrap();
    // A folder from before the links, whose place for the backup is taken.
    for folder in ["live", ".live-previous"] {
        fs::create_dir(dir.join(folder)).unwrap();
        fs::write(dir.join(folder).join("index.html"), "old").unwrap();
    }
    replace_live(&dir, 1).unwrap_err();
    assert_eq!(in_progress(&dir), Vec::<String>::new());
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn a_version_the_record_commits_to_is_never_discarded() {
    let data = fixture();
    publish(&data, "one");
    let dir = site_dir(&data, "blog");
    fs::create_dir_all(dir.join("versions/2/img")).unwrap();
    discard_uncommitted(&data, "blog", 1);
    discard_uncommitted(&data, "blog", 2);
    assert!(dir.join("versions/1/index.html").exists());
    assert!(dir.join("bundles/1/index.html").exists());
    assert!(!dir.join("versions/2").exists());
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn a_style_sheet_with_windows_line_ends_is_a_public_asset() {
    assert!(validate_public_asset("style.css", b"p {\r\n\tcolor: red;\r\n}\r\n").is_ok());
    assert!(validate_public_asset("style.css", b"p { color: red\x00 }").is_err());
}

#[test]
fn unavailable_rollback_snapshot_leaves_published_tree_intact() {
    let data = fixture();
    publish(&data, "one");
    publish(&data, "two");
    let dir = site_dir(&data, "blog");
    fs::remove_dir_all(dir.join("versions/1")).unwrap();
    fs::remove_dir_all(dir.join("bundles/1")).unwrap();
    assert!(matches!(
        rollback_site(&data, "blog", 1),
        Err(SiteError::VersionNotFound { .. })
    ));
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>two</main>")
    );
    assert_eq!(load_record(&data, "blog").unwrap().live_version, Some(2));
    fs::remove_dir_all(data).unwrap();
}

#[test]
fn private_non_utf8_asset_and_excluded_page_do_not_replace_live() {
    let data = fixture();
    publish(&data, "old");
    let mut request = request("new");
    request.manifest.version = 2;
    let bytes = b"\x89PNG\r\n\x1a\n\xffnotes/private.md\x00";
    request.manifest.allowlist.push("image.png".to_string());
    request.manifest.assets.push(AssetEntry {
        path: "image.png".to_string(),
        sha: sha256_hex(bytes),
    });
    request.assets.push(AssetBody {
        path: "image.png".to_string(),
        sha: sha256_hex(bytes),
        bytes_b64: base64::engine::general_purpose::STANDARD.encode(bytes),
    });
    let excluded = ["notes/private.md".to_string()];
    assert!(matches!(
        commit_site(
            &data,
            &request,
            &excluded,
            SiteQuota {
                max_asset_bytes: 1024,
                max_site_bytes: 4096,
            },
            16,
            1,
            false
        ),
        Err(SiteError::PrivateLeak(_))
    ));
    assert!(
        String::from_utf8(resolve_static(&data, "blog", "index.html").unwrap().0)
            .unwrap()
            .contains("<main>old</main>")
    );
    request.manifest.assets.clear();
    request.assets.clear();
    request.pages[0].doc_id = Some("notes/private.md".to_string());
    request.manifest.pages[0].doc_id = request.pages[0].doc_id.clone();
    assert!(matches!(
        commit_site(
            &data,
            &request,
            &excluded,
            SiteQuota {
                max_asset_bytes: 1024,
                max_site_bytes: 4096,
            },
            16,
            1,
            false
        ),
        Err(SiteError::PrivateLeak(_))
    ));
    assert_eq!(status_of(&data, "blog").unwrap().live_version, Some(1));
    fs::remove_dir_all(data).unwrap();
}
