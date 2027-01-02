//! Bounded, read-only ustar reader for Joplin JEX exports.
//! Parse and validate every header before the importer writes anything.

use crate::common::{MAX_ENTRIES, MAX_ENTRY_BYTES, MAX_SOURCE_BYTES, MAX_TOTAL_UNCOMPRESSED};
use crate::source_errors::{self as errors, bad, bad_file, file, limit, limit_mib};
use fub_abi::PluginError;

/// Le voci dell'archivio `archive`, ognuna col suo contenuto.
pub(crate) fn entries<'a>(
    bytes: &'a [u8],
    archive: &str,
) -> Result<Vec<(String, &'a [u8])>, PluginError> {
    let damaged = || bad_file(errors::ARCHIVE_DAMAGED, archive);
    let unsupported = || bad_file(errors::TAR_UNSUPPORTED, archive);
    if bytes.len() as u64 > MAX_SOURCE_BYTES {
        return Err(bad(
            errors::FILE_TOO_BIG,
            vec![file(archive), limit_mib(MAX_SOURCE_BYTES)],
        ));
    }
    let mut entries = Vec::new();
    let mut offset = 0usize;
    let mut total = 0u64;
    while offset < bytes.len() {
        let header = bytes.get(offset..offset + 512).ok_or_else(damaged)?;
        if header.iter().all(|b| *b == 0) {
            if bytes[offset..].iter().any(|b| *b != 0) {
                return Err(damaged());
            }
            return Ok(entries);
        }
        let stored = octal(&header[148..156]).ok_or_else(damaged)?;
        let sum: u64 = header
            .iter()
            .enumerate()
            .map(|(index, byte)| {
                if (148..156).contains(&index) {
                    32
                } else {
                    *byte as u64
                }
            })
            .sum();
        if stored != sum {
            return Err(damaged());
        }
        let size = octal(&header[124..136]).ok_or_else(damaged)?;
        let entry_name = name(&header[..100]).ok_or_else(unsupported)?;
        let prefix = name(&header[345..500]).ok_or_else(unsupported)?;
        let name = if prefix.is_empty() {
            entry_name
        } else {
            format!("{prefix}/{entry_name}")
        };
        if size > MAX_ENTRY_BYTES {
            return Err(bad(
                errors::ENTRY_TOO_BIG,
                vec![file(&name), limit_mib(MAX_ENTRY_BYTES)],
            ));
        }
        if total.saturating_add(size) > MAX_TOTAL_UNCOMPRESSED {
            return Err(bad(
                errors::ARCHIVE_TOO_BIG,
                vec![file(archive), limit_mib(MAX_TOTAL_UNCOMPRESSED)],
            ));
        }
        total += size;
        let data_start = offset + 512;
        let data_end = data_start.checked_add(size as usize).ok_or_else(damaged)?;
        let payload = bytes.get(data_start..data_end).ok_or_else(damaged)?;
        let rounded = (size as usize)
            .checked_add(511)
            .map(|n| n / 512 * 512)
            .ok_or_else(damaged)?;
        offset = data_start.checked_add(rounded).ok_or_else(damaged)?;
        if offset > bytes.len() {
            return Err(damaged());
        }
        match header[156] {
            b'0' | 0 => entries.push((name, payload)),
            b'5' => {}
            _ => return Err(unsupported()),
        }
        if entries.len() > MAX_ENTRIES {
            return Err(bad(
                errors::ARCHIVE_TOO_MANY,
                vec![file(archive), limit(MAX_ENTRIES)],
            ));
        }
    }
    Err(damaged())
}

/// Un campo numerico dell'intestazione, se è un ottale ben scritto.
fn octal(bytes: &[u8]) -> Option<u64> {
    let text = std::str::from_utf8(bytes).ok()?.trim_matches(['\0', ' ']);
    if text.is_empty() {
        return Some(0);
    }
    if !text.bytes().all(|b| (b'0'..=b'7').contains(&b)) {
        return None;
    }
    u64::from_str_radix(text, 8).ok()
}

/// Un nome di voce, se è UTF-8.
fn name(bytes: &[u8]) -> Option<String> {
    let end = bytes.iter().position(|b| *b == 0).unwrap_or(bytes.len());
    std::str::from_utf8(&bytes[..end]).ok().map(str::to_string)
}
