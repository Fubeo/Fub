//! What a failed or interrupted publish leaves on disk: each piece holds a
//! whole copy of the site. The caller holds the site lock, so none is in use.

use std::fs;
use std::path::Path;

use super::site::{load_record, remove_link, site_dir};

/// Names of the trees and links still being written; the suffix is unique.
pub(super) const IN_PROGRESS: [&str; 4] = ["staging.", "snapshot.", "bundle.", ".live-link-"];

/// Remove what an interrupted or failed write left behind; one that cannot be
/// removed is retried by the next publish.
pub(super) fn clear_leftovers(dir: &Path) {
    let Ok(entries) = fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if IN_PROGRESS.iter().any(|prefix| name.starts_with(prefix)) {
            discard(&entry.path());
        }
    }
}

/// Remove one tree or link without following it; a failure is left to the
/// next publish.
pub(super) fn discard(path: &Path) {
    let _ = match fs::symlink_metadata(path) {
        Ok(meta) if meta.is_dir() => fs::remove_dir_all(path),
        Ok(meta) => remove_link(path, &meta),
        Err(error) => Err(error),
    };
}

/// Give up on version `version`, already prepared but not published. The
/// record on disk decides: one written before its error came back (the folder
/// did not sync) already commits to the version, which then stays.
pub(super) fn discard_uncommitted(data_dir: &Path, site_id: &str, version: u64) {
    let dir = site_dir(data_dir, site_id);
    clear_leftovers(&dir);
    if load_record(data_dir, site_id).is_ok_and(|record| !record.versions.contains(&version)) {
        for parent in ["versions", "bundles"] {
            discard(&dir.join(parent).join(version.to_string()));
        }
    }
}
