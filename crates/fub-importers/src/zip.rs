//! Minimal ZIP reader: stored (method 0) + raw DEFLATE (method 8) via
//! `flate2`, with traversal/bomb guards shared by every archive importer.
//!
//! Format coverage is deliberately narrow: local headers + central directory,
//! no ZIP64, no multi-disk, no encryption (those entries are reported and
//! skipped, never failed). Data descriptors (bit 3) are supported: the body is
//! always delimited by the compressed size of the central directory, which
//! carries the real sizes and CRC even when the local header does not, and
//! the size/CRC check applies to every entry.
//!
//! The central directory is **authoritative, zero included**: a writer always
//! knows the real values by the time it writes the directory, so a declared
//! size or CRC of 0 means 0, not "unknown". An entry declared empty that
//! inflates to bytes, or whose CRC is 0 but whose bytes are not, is refused;
//! reading 0 as "unchecked" would let the archive switch the integrity check
//! off for itself (FUB-014).
//!
//! All offsets and sizes are validated before any allocation; every entry
//! body is capped ([`MAX_ENTRY_BYTES`]) and the archive total is capped
//! ([`MAX_TOTAL_UNCOMPRESSED`]) with a ratio check for bombs.

use crate::common::{
    bad_args, io_error, BOMB_MIN_BYTES, BOMB_RATIO, MAX_ENTRIES, MAX_ENTRY_BYTES,
    MAX_TOTAL_UNCOMPRESSED,
};
use fub_abi::PluginError;

/// One entry of the central directory.
#[derive(Debug, Clone)]
pub struct ZipEntry {
    pub name: String,
    pub method: u16,
    pub compressed_size: u64,
    pub uncompressed_size: u64,
    pub crc32: u32,
    /// Offset of the local header.
    pub header_offset: u64,
    pub is_dir: bool,
    pub encrypted: bool,
}

/// Parsed archive: entry table plus the raw bytes (borrowed).
pub struct ZipArchive<'a> {
    data: &'a [u8],
    pub entries: Vec<ZipEntry>,
}

impl<'a> ZipArchive<'a> {
    pub fn data(&self) -> &'a [u8] {
        self.data
    }
}

fn u16le(b: &[u8], o: usize) -> Result<u16, PluginError> {
    b.get(o..o + 2)
        .ok_or_else(|| bad_args("truncated ZIP header"))
        .map(|w| u16::from_le_bytes([w[0], w[1]]))
}

fn u32le(b: &[u8], o: usize) -> Result<u32, PluginError> {
    b.get(o..o + 4)
        .ok_or_else(|| bad_args("truncated ZIP header"))
        .map(|w| u32::from_le_bytes([w[0], w[1], w[2], w[3]]))
}

/// The upper half of code page 850, the one Windows' «compressed folders» and
/// DOS tools write in Western Europe. Code page 437 differs only where 850 has
/// letters and 437 has Greek or box drawing, which file names do not use.
const CP850: &str = "ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜø£Ø×ƒáíóúñÑªº¿®¬½¼¡«»\
░▒▓│┤ÁÂÀ©╣║╗╝¢¥┐└┴┬├─┼ãÃ╚╔╩╦╠═╬¤ðÐÊËÈıÍÎÏ┘┌█▄¦Ì▀\
ÓßÔÒõÕµþÞÚÛÙýÝ¯´\u{ad}±‗¾¶§÷¸°¨·¹³²■\u{a0}";

/// The name of an entry. In order: the Unicode Path field (`0x7075`) when its
/// CRC says it belongs to this name, UTF-8 when the name is (bit 11, or many
/// writers that do not set it), else code page 850. Whatever comes out is
/// sanitized on write, so a weird name cannot escape the vault.
fn entry_name(raw: &[u8], flags: u16, extra: &[u8]) -> String {
    let mut fields = extra;
    while let [a, b, c, d, rest @ ..] = fields {
        let len = usize::from(u16::from_le_bytes([*c, *d])).min(rest.len());
        let (body, next) = rest.split_at(len);
        if u16::from_le_bytes([*a, *b]) == 0x7075 && body.len() > 5 && body[0] == 1 {
            let of = u32::from_le_bytes([body[1], body[2], body[3], body[4]]);
            if let Some(name) = std::str::from_utf8(&body[5..])
                .ok()
                .filter(|_| of == crc32(raw))
            {
                return name.to_string();
            }
        }
        fields = next;
    }
    match std::str::from_utf8(raw) {
        Ok(name) => name.to_string(),
        Err(_) if flags & 0x0800 != 0 => String::from_utf8_lossy(raw).into_owned(),
        Err(_) => raw
            .iter()
            .map(|&byte| match byte {
                0..=0x7f => char::from(byte),
                _ => CP850
                    .chars()
                    .nth(usize::from(byte - 0x80))
                    .unwrap_or('\u{fffd}'),
            })
            .collect(),
    }
}

/// Parse the central directory. `BadArgs` on anything structurally wrong;
/// an empty-but-valid archive parses to zero entries.
pub fn parse(data: &[u8]) -> Result<ZipArchive<'_>, PluginError> {
    if data.len() < 22 {
        return Err(bad_args("not a ZIP archive (too short for EOCD)"));
    }
    // EOCD: scan the last 64 KiB + 22 for `PK\x05\x06` (comment may follow).
    let scan_from = data.len().saturating_sub(65557 + 22);
    // The comment may hold the signature too: the real record is the one whose
    // comment ends with the file. With none, junk follows the archive.
    let mut records = (scan_from..=data.len() - 22)
        .rev()
        .filter(|&o| data[o..].starts_with(b"PK\x05\x06"));
    let last = records.clone().next();
    let ends_with_file = |&o: &usize| {
        u16le(data, o + 20).is_ok_and(|comment| o + 22 + usize::from(comment) == data.len())
    };
    let eocd = records.find(ends_with_file).or(last);
    let eocd = eocd.ok_or_else(|| bad_args("not a ZIP archive (EOCD missing)"))?;
    let dir_count = u16le(data, eocd + 10)? as u64;
    let dir_size = u32le(data, eocd + 12)? as u64;
    let dir_off = u32le(data, eocd + 16)? as u64;
    if dir_count as usize > MAX_ENTRIES {
        return Err(bad_args(format!(
            "ZIP directory lists {} entries (max {MAX_ENTRIES})",
            dir_count
        )));
    }
    let dir_end = dir_off
        .checked_add(dir_size)
        .ok_or_else(|| bad_args("ZIP directory range overflows"))?;
    if dir_end > data.len() as u64 {
        return Err(bad_args("ZIP directory extends past end of file"));
    }
    let mut entries = Vec::with_capacity(dir_count.min(4096) as usize);
    let mut o = dir_off as usize;
    for _ in 0..dir_count {
        if data.get(o..o + 4) != Some(b"PK\x01\x02".as_slice()) {
            return Err(bad_args("ZIP central directory entry has a bad signature"));
        }
        let flags = u16le(data, o + 8)?;
        let method = u16le(data, o + 10)?;
        let crc = u32le(data, o + 16)?;
        let comp = u32le(data, o + 20)? as u64;
        let uncomp = u32le(data, o + 24)? as u64;
        let name_len = u16le(data, o + 28)? as usize;
        let extra_len = u16le(data, o + 30)? as usize;
        let comment_len = u16le(data, o + 32)? as usize;
        let header_off = u32le(data, o + 42)? as u64;
        let name_start = o
            .checked_add(46)
            .ok_or_else(|| bad_args("ZIP entry overflows"))?;
        let name_end = name_start
            .checked_add(name_len)
            .ok_or_else(|| bad_args("ZIP entry name overflows"))?;
        if name_end > data.len() {
            return Err(bad_args("ZIP entry name extends past end of file"));
        }
        let raw_name = &data[name_start..name_end];
        let extra = data.get(name_end..name_end + extra_len).unwrap_or(&[]);
        let name = entry_name(raw_name, flags, extra);
        o = name_end
            .checked_add(extra_len)
            .and_then(|v| v.checked_add(comment_len))
            .ok_or_else(|| bad_args("ZIP entry overflows its record"))?;
        if o > data.len() {
            return Err(bad_args("ZIP entry extends past end of file"));
        }
        let is_dir = name.ends_with('/');
        entries.push(ZipEntry {
            name,
            method,
            compressed_size: comp,
            uncompressed_size: uncomp,
            crc32: crc,
            header_offset: header_off,
            is_dir,
            encrypted: flags & 0x01 != 0,
        });
    }
    Ok(ZipArchive { data, entries })
}

/// Locate the raw (possibly compressed) body of `entry`.
///
/// The body is delimited by the compressed size of the central directory: it
/// stays authoritative when the local header defers sizes to a data
/// descriptor (bit 3), and it avoids guessing the end from signatures that
/// may also occur inside compressed data.
fn entry_body<'a>(data: &'a [u8], entry: &ZipEntry) -> Result<(u64, &'a [u8]), PluginError> {
    let o = entry.header_offset as usize;
    if data.get(o..o + 4) != Some(b"PK\x03\x04".as_slice()) {
        return Err(bad_args(format!(
            "ZIP local header missing for `{}`",
            entry.name
        )));
    }
    let name_len = u16le(data, o + 26)? as usize;
    let extra_len = u16le(data, o + 28)? as usize;
    let body_off = o
        .checked_add(30)
        .and_then(|v| v.checked_add(name_len))
        .and_then(|v| v.checked_add(extra_len))
        .ok_or_else(|| bad_args("ZIP local header overflows"))?;
    if body_off > data.len() {
        return Err(bad_args("ZIP entry body starts past end of file"));
    }
    let end = (body_off as u64)
        .checked_add(entry.compressed_size)
        .ok_or_else(|| bad_args("ZIP entry body overflows"))?;
    if end > data.len() as u64 {
        return Err(bad_args(format!(
            "ZIP entry `{}` extends past end of file",
            entry.name
        )));
    }
    Ok((entry.uncompressed_size, &data[body_off..end as usize]))
}

fn crc32(data: &[u8]) -> u32 {
    let mut crc = flate2::Crc::new();
    crc.update(data);
    crc.sum()
}

/// Why one entry could not be extracted, decided where it happens: the
/// importer stops or keeps going on this, never on the message text, which
/// quotes the entry name (I73).
#[derive(Debug)]
pub enum EntryFailure {
    /// This entry only (encrypted, truncated, corrupt, CRC, unsupported
    /// method): the rest of the archive can still be imported.
    Entry(PluginError),
    /// The whole archive (a bomb, the total budget): the import stops — a
    /// bomb is not one bad entry.
    Archive(PluginError),
}

impl EntryFailure {
    pub fn into_error(self) -> PluginError {
        match self {
            EntryFailure::Entry(error) | EntryFailure::Archive(error) => error,
        }
    }
}

/// Extract and validate one entry body, for an importer that treats any
/// failure alike. See [`extract_entry`].
pub fn extract(
    data: &[u8],
    entry: &ZipEntry,
    total_so_far: &mut u64,
) -> Result<Vec<u8>, PluginError> {
    extract_entry(data, entry, total_so_far).map_err(EntryFailure::into_error)
}

/// Extract and validate one entry body.
///
/// `total_so_far` is the running archive total: it counts what each entry
/// inflated, also when the entry then fails. Exceeding
/// [`MAX_TOTAL_UNCOMPRESSED`] (or the ratio check on large entries) is
/// [`EntryFailure::Archive`]; everything else is [`EntryFailure::Entry`].
pub fn extract_entry(
    data: &[u8],
    entry: &ZipEntry,
    total_so_far: &mut u64,
) -> Result<Vec<u8>, EntryFailure> {
    let mut inflated = 0;
    let result = extract_body(data, entry, &mut inflated);
    *total_so_far = total_so_far.saturating_add(inflated);
    if *total_so_far > MAX_TOTAL_UNCOMPRESSED {
        return Err(EntryFailure::Archive(bad_args(
            "ZIP archive exceeds the 256 MiB total budget",
        )));
    }
    result
}

/// The entry body, checked; `inflated` gets the bytes it produced, whatever
/// the outcome.
fn extract_body(
    data: &[u8],
    entry: &ZipEntry,
    inflated: &mut u64,
) -> Result<Vec<u8>, EntryFailure> {
    if entry.encrypted {
        return Err(EntryFailure::Entry(bad_args(format!(
            "ZIP entry `{}` is encrypted: re-export it without a password",
            entry.name
        ))));
    }
    if entry.uncompressed_size > MAX_ENTRY_BYTES {
        return Err(EntryFailure::Entry(bad_args(format!(
            "ZIP entry `{}` declares {} bytes (max {MAX_ENTRY_BYTES})",
            entry.name, entry.uncompressed_size
        ))));
    }
    let (declared, body) = entry_body(data, entry).map_err(EntryFailure::Entry)?;
    let out = match entry.method {
        0 => {
            // Tolerant on the stored length: the size and CRC checks below
            // decide.
            *inflated = body.len() as u64;
            body.to_vec()
        }
        8 => {
            use flate2::Decompress;
            use flate2::FlushDecompress;
            use flate2::Status;
            let mut de = Decompress::new(false);
            // The declared size is the cap: an entry declared empty may not
            // inflate to anything.
            let cap = declared.min(MAX_ENTRY_BYTES);
            let mut out = Vec::new();
            let mut input = body;
            let mut buf = vec![0u8; 256 * 1024];
            loop {
                if out.len() as u64 > cap {
                    return Err(EntryFailure::Entry(bad_args(format!(
                        "ZIP entry `{}` exceeds {} bytes after inflation",
                        entry.name, cap
                    ))));
                }
                // Once the input is all handed over, ask zlib to finish: it
                // may still owe more output than one buffer holds, so the
                // loop keeps collecting until `StreamEnd`.
                let flush = if input.is_empty() {
                    FlushDecompress::Finish
                } else {
                    FlushDecompress::None
                };
                let before_in = de.total_in();
                let before_out = de.total_out();
                let status = de.decompress(input, &mut buf, flush).map_err(|e| {
                    EntryFailure::Entry(io_error(format!(
                        "ZIP inflate failed for `{}`: {e}",
                        entry.name
                    )))
                })?;
                let used_in = (de.total_in() - before_in) as usize;
                let made = (de.total_out() - before_out) as usize;
                out.extend_from_slice(&buf[..made]);
                *inflated = out.len() as u64;
                input = &input[used_in.min(input.len())..];
                if matches!(status, Status::StreamEnd) {
                    break;
                }
                // With room in the buffer, a call that neither reads nor
                // writes will never do so: the stream is cut short (no input
                // left) or stuck. Either way the entry fails, it never spins.
                if used_in == 0 && made == 0 {
                    let why = if input.is_empty() {
                        "ends mid-stream"
                    } else {
                        "stops inflating before its end"
                    };
                    return Err(EntryFailure::Entry(bad_args(format!(
                        "ZIP entry `{}` {why}",
                        entry.name
                    ))));
                }
                if out.len() as u64 > cap {
                    return Err(EntryFailure::Entry(bad_args(format!(
                        "ZIP entry `{}` exceeds {} bytes after inflation",
                        entry.name, cap
                    ))));
                }
            }
            // Ratio check on large outputs: legitimate text rarely exceeds
            // ~200x, and small files are exempt (a 40-byte file of zeros is
            // not an attack).
            if !body.is_empty()
                && out.len() as u64 >= BOMB_MIN_BYTES
                && out.len() as u64 / (body.len().max(1) as u64) > BOMB_RATIO
            {
                return Err(EntryFailure::Archive(bad_args(format!(
                    "ZIP entry `{}` looks like a compression bomb ({}x)",
                    entry.name,
                    out.len() / body.len().max(1)
                ))));
            }
            out
        }
        m => {
            return Err(EntryFailure::Entry(bad_args(format!(
                "ZIP entry `{}` uses unsupported method {m}",
                entry.name
            ))));
        }
    };
    // Always checked: with a data descriptor the central directory still
    // carries the real size and CRC.
    if out.len() as u64 != entry.uncompressed_size {
        return Err(EntryFailure::Entry(bad_args(format!(
            "ZIP entry `{}` inflated to {} bytes, declared {}",
            entry.name,
            out.len(),
            entry.uncompressed_size
        ))));
    }
    if crc32(&out) != entry.crc32 {
        return Err(EntryFailure::Entry(bad_args(format!(
            "ZIP entry `{}` fails its CRC check",
            entry.name
        ))));
    }
    Ok(out)
}

/// `true` for the ZIP local-file signature (dispatch prologue check).
pub fn looks_like_zip(prologue: &[u8]) -> bool {
    prologue.len() >= 4
        && (prologue[0] == b'P'
            && prologue[1] == b'K'
            && (prologue[2] == 3 || prologue[2] == 5 || prologue[2] == 7)
            && (prologue[3] == 4 || prologue[3] == 6 || prologue[3] == 8))
}

#[cfg(test)]
mod tests {
    use super::*;
    use flate2::write::DeflateEncoder;
    use flate2::Compression;
    use std::io::Write;

    /// One entry with its central directory. `descriptor` sets bit 3 and
    /// zeroes the local-header sizes, as a streaming writer does.
    fn build(name: &str, body: &[u8], deflate: bool, descriptor: bool) -> Vec<u8> {
        if deflate {
            build_deflated(name, body, Compression::none(), descriptor)
        } else {
            build_entry(name, body, body, 0, descriptor)
        }
    }

    fn deflate_raw(body: &[u8], level: Compression) -> Vec<u8> {
        let mut enc = DeflateEncoder::new(Vec::new(), level);
        enc.write_all(body).unwrap();
        enc.finish().unwrap()
    }

    fn build_deflated(name: &str, body: &[u8], level: Compression, descriptor: bool) -> Vec<u8> {
        build_entry(name, body, &deflate_raw(body, level), 8, descriptor)
    }

    /// One entry whose stored bytes are `payload` (already compressed with
    /// `method`); the sizes and CRC in the headers describe `body`.
    fn build_entry(
        name: &str,
        body: &[u8],
        payload: &[u8],
        method: u16,
        descriptor: bool,
    ) -> Vec<u8> {
        let mut crc = !0u32;
        for &byte in body {
            crc ^= u32::from(byte);
            for _ in 0..8 {
                crc = if crc & 1 == 0 {
                    crc >> 1
                } else {
                    (crc >> 1) ^ 0xedb8_8320
                };
            }
        }
        let crc = !crc;
        let flags: u16 = if descriptor { 8 } else { 0 };
        let mut z = Vec::new();
        z.extend_from_slice(b"PK\x03\x04");
        z.extend_from_slice(&20u16.to_le_bytes());
        z.extend_from_slice(&flags.to_le_bytes());
        z.extend_from_slice(&method.to_le_bytes());
        z.extend_from_slice(&[0; 4]);
        let local = if descriptor {
            [0u32; 3]
        } else {
            [crc, payload.len() as u32, body.len() as u32]
        };
        for v in local {
            z.extend_from_slice(&v.to_le_bytes());
        }
        z.extend_from_slice(&(name.len() as u16).to_le_bytes());
        z.extend_from_slice(&0u16.to_le_bytes());
        z.extend_from_slice(name.as_bytes());
        z.extend_from_slice(payload);
        if descriptor {
            z.extend_from_slice(b"PK\x07\x08");
            for v in [crc, payload.len() as u32, body.len() as u32] {
                z.extend_from_slice(&v.to_le_bytes());
            }
        }
        let dir = z.len() as u32;
        z.extend_from_slice(b"PK\x01\x02");
        z.extend_from_slice(&20u16.to_le_bytes());
        z.extend_from_slice(&20u16.to_le_bytes());
        z.extend_from_slice(&flags.to_le_bytes());
        z.extend_from_slice(&method.to_le_bytes());
        z.extend_from_slice(&[0; 4]);
        for v in [crc, payload.len() as u32, body.len() as u32] {
            z.extend_from_slice(&v.to_le_bytes());
        }
        z.extend_from_slice(&(name.len() as u16).to_le_bytes());
        z.extend_from_slice(&[0; 8]);
        z.extend_from_slice(&0u32.to_le_bytes());
        z.extend_from_slice(&0u32.to_le_bytes());
        z.extend_from_slice(name.as_bytes());
        let dir_size = z.len() as u32 - dir;
        z.extend_from_slice(b"PK\x05\x06");
        z.extend_from_slice(&[0; 4]);
        z.extend_from_slice(&1u16.to_le_bytes());
        z.extend_from_slice(&1u16.to_le_bytes());
        z.extend_from_slice(&dir_size.to_le_bytes());
        z.extend_from_slice(&dir.to_le_bytes());
        z.extend_from_slice(&0u16.to_le_bytes());
        z
    }

    fn extract_first(zip: &[u8]) -> Result<Vec<u8>, PluginError> {
        let archive = parse(zip)?;
        let mut total = 0;
        extract(zip, &archive.entries[0], &mut total)
    }

    #[test]
    fn deflated_entry_without_descriptor_survives_a_signature_in_its_payload() {
        // Level 0 keeps the bytes verbatim inside the deflate stream.
        let body = b"before PK\x03\x04 after\n";
        let zip = build("a.txt", body, true, false);
        assert_eq!(extract_first(&zip).unwrap(), body);
    }

    #[test]
    fn descriptor_entry_is_accepted_when_intact() {
        let body = b"hello from the source note\n";
        for deflate in [false, true] {
            let zip = build("a.txt", body, deflate, true);
            assert_eq!(extract_first(&zip).unwrap(), body);
        }
    }

    /// Where the central-directory record of the (only) entry starts.
    fn central_record(zip: &[u8]) -> usize {
        zip.windows(4)
            .rposition(|w| w == b"PK\x01\x02")
            .expect("one central-directory record")
    }

    /// Overwrite a 4-byte field of the central-directory record.
    fn set_central(zip: &mut [u8], field: usize, value: u32) {
        let at = central_record(zip) + field;
        zip[at..at + 4].copy_from_slice(&value.to_le_bytes());
    }

    const CENTRAL_CRC: usize = 16;
    const CENTRAL_UNCOMPRESSED: usize = 24;

    #[test]
    fn an_entry_the_directory_declares_empty_cannot_carry_bytes() {
        let body = b"hello from the source note\n";
        for (deflate, descriptor) in [(false, false), (true, false), (false, true), (true, true)] {
            let mut zip = build("a.txt", body, deflate, descriptor);
            set_central(&mut zip, CENTRAL_UNCOMPRESSED, 0);
            set_central(&mut zip, CENTRAL_CRC, 0);
            assert!(
                extract_first(&zip).is_err(),
                "deflate={deflate} descriptor={descriptor}: a declared size of 0 is not \"unchecked\""
            );
        }
    }

    #[test]
    fn a_zero_crc_in_the_directory_is_still_a_crc() {
        let body = b"hello from the source note\n";
        for deflate in [false, true] {
            let mut zip = build("a.txt", body, deflate, false);
            set_central(&mut zip, CENTRAL_CRC, 0);
            let error = extract_first(&zip).expect_err("the CRC does not match");
            assert!(
                error.to_string().contains("CRC"),
                "deflate={deflate}: {error}"
            );
        }
    }

    #[test]
    fn an_empty_entry_is_still_accepted() {
        for (deflate, descriptor) in [(false, false), (true, false), (false, true), (true, true)] {
            let zip = build("empty.txt", b"", deflate, descriptor);
            assert_eq!(
                extract_first(&zip).unwrap(),
                b"",
                "deflate={deflate} descriptor={descriptor}"
            );
        }
    }

    #[test]
    fn descriptor_entry_with_altered_payload_fails_the_crc() {
        let body = b"hello from the source note\n";
        for deflate in [false, true] {
            let mut zip = build("a.txt", body, deflate, true);
            let at = zip.windows(5).position(|w| w == b"hello").unwrap();
            zip[at] ^= 0x01;
            assert!(extract_first(&zip).is_err(), "deflate={deflate}");
        }
    }
    /// Bodies that inflate well past the 256 KiB scratch buffer from a few
    /// KiB of input: the tail of the output is produced after the input is
    /// all consumed, and must still reach the entry (A3).
    #[test]
    fn a_small_deflate_stream_that_expands_past_the_buffer_is_extracted_whole() {
        let zeros = vec![0u8; 1024 * 1024];
        let text: Vec<u8> = b"riga di testo ripetuta, quasi uguale alla precedente\n"
            .iter()
            .copied()
            .cycle()
            .take(3 * 1024 * 1024 + 17)
            .collect();
        for body in [&zeros, &text] {
            for level in [Compression::fast(), Compression::best()] {
                for descriptor in [false, true] {
                    let zip = build_deflated("a.txt", body, level, descriptor);
                    let out = extract_first(&zip).unwrap_or_else(|error| {
                        panic!("{} bytes, level {level:?}: {error}", body.len())
                    });
                    assert!(out == *body, "{} bytes come back intact", body.len());
                }
            }
        }
    }

    /// What an entry inflated counts towards the archive total even when the
    /// entry then fails; one damaged entry alone still leaves the archive good.
    #[test]
    fn a_damaged_entry_counts_what_it_inflated() {
        let body = vec![b'a'; 1024 * 1024];
        let deflated = deflate_raw(&body, Compression::fast());
        let mut bad_crc = build_entry("a.txt", &body, &deflated, 8, false);
        set_central(&mut bad_crc, CENTRAL_CRC, 0);
        let mut cut = deflated.clone();
        cut.truncate(deflated.len() - 8);
        let cut = build_entry("a.txt", &body, &cut, 8, false);
        for zip in [&bad_crc, &cut] {
            let archive = parse(zip).unwrap();
            let mut total = 0;
            let failure = extract_entry(zip, &archive.entries[0], &mut total).unwrap_err();
            assert!(matches!(failure, EntryFailure::Entry(_)), "{failure:?}");
            assert!(total > 900_000, "{total}");
            let mut total = MAX_TOTAL_UNCOMPRESSED - 1000;
            let failure = extract_entry(zip, &archive.entries[0], &mut total).unwrap_err();
            assert!(matches!(failure, EntryFailure::Archive(_)), "{failure:?}");
        }
    }

    /// A deflate stream cut short ends with an error, never a busy loop or
    /// a short success, wherever the cut falls.
    #[test]
    fn a_truncated_deflate_stream_fails_instead_of_spinning() {
        let body: Vec<u8> = (0..600_000u32).map(|i| (i * 7 % 251) as u8).collect();
        let full = deflate_raw(&body, Compression::default());
        for cut in [0, 1, full.len() / 3, full.len() / 2, full.len() - 1] {
            let zip = build_entry("a.txt", &body, &full[..cut], 8, false);
            let (tx, rx) = std::sync::mpsc::channel();
            std::thread::spawn(move || {
                let _ = tx.send(extract_first(&zip).map(|out| out.len()));
            });
            let result = rx
                .recv_timeout(std::time::Duration::from_secs(20))
                .unwrap_or_else(|_| panic!("cut at {cut}: inflate never returned"));
            assert!(result.is_err(), "cut at {cut}: {result:?}");
        }
    }
}
