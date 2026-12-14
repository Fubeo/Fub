//! The installed Hunspell dictionary of a proofing language, in one shape for every language:
//! found on first use, replaced with [`DictSlot::install`] and forgotten with [`DictSlot::reload`].

use std::collections::HashMap;
use std::hash::BuildHasher;
use std::mem::size_of;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, PoisonError, RwLock, RwLockReadGuard, RwLockWriteGuard};

use crate::affix::AffixDict;

/// A dictionary a language reads: the affix engine's ([`AffixDict`]) or Turkish's own.
pub(crate) trait Dictionary: Default + Send + Sync {
    /// The installed `.aff` and `.dic` files, read.
    fn load(aff: &Path, dic: &Path) -> Result<Self, String>;
    /// Hunspell `.aff` and `.dic` text (decoded to UTF-8), parsed.
    fn parse(aff: &str, dic: &str) -> Result<Self, String>;
    /// No words: the language has no spelling marks.
    fn is_empty(&self) -> bool;
    /// See [`HeapBytes`].
    fn heap_bytes(&self) -> usize;
}

/// Estimated heap bytes of a structure: the capacity of its main buffers and tables, element
/// sizes included, not what is in use. Allocator overhead isn't counted, nor data the structure
/// only borrows (bundled text stays in the binary). Added in Fub's vendored copy, with the
/// releases below (`vendor/craft-libs/UPSTREAM.md`).
pub(crate) trait HeapBytes {
    fn heap_bytes(&self) -> usize;
}

/// Heap bytes of the table of a `HashMap` with this capacity and `T`-sized entries: an entry and a
/// control byte per bucket (the buckets are the capacity over the 7/8 load factor) plus one group
/// of control bytes. The entries' own buffers are the caller's to add.
pub(crate) fn table_bytes<T>(capacity: usize) -> usize {
    let buckets = match capacity {
        0 => return 0,
        1..7 => capacity + 1,
        _ => capacity / 7 * 8,
    };
    buckets * (size_of::<T>() + 1) + 16
}

/// [`table_bytes`] of `map`, plus `extra` for each entry's own buffers.
pub(crate) fn map_bytes<K, V, S: BuildHasher>(map: &HashMap<K, V, S>, extra: impl Fn(&K, &V) -> usize) -> usize {
    table_bytes::<(K, V)>(map.capacity()) + map.iter().map(|(k, v)| extra(k, v)).sum::<usize>()
}

/// Data decoded from the embedded files on first use (hyphenation patterns, the US English word
/// list), kept until [`Held::release`]: then decoded again on next use. Readers share it through an
/// `Arc`, so a release never takes it from a use in progress. One thread decodes while the others
/// that need it wait for that one; a size query or a release never waits for a decode. A decode
/// that a release overtakes serves its caller but is not kept, as [`DictSlot::release`] does.
pub(crate) struct Held<T> {
    state: RwLock<Option<(Arc<T>, usize)>>,
    decoding: Mutex<()>,
    /// Bumped by every [`Held::release`], under the `state` lock.
    releases: AtomicU64,
}

impl<T: HeapBytes> Held<T> {
    pub(crate) const fn new() -> Self {
        Held { state: RwLock::new(None), decoding: Mutex::new(()), releases: AtomicU64::new(0) }
    }

    fn held(&self) -> Option<Arc<T>> {
        self.state.read().unwrap_or_else(PoisonError::into_inner).as_ref().map(|(t, _)| t.clone())
    }

    pub(crate) fn get(&self, decode: impl FnOnce() -> T) -> Arc<T> {
        match self.try_get(|| Ok::<T, std::convert::Infallible>(decode())) {
            Ok(t) => t,
            Err(never) => match never {},
        }
    }

    /// Keeps `t` unless a release came after `since`.
    fn keep(&self, t: &Arc<T>, since: u64) {
        let mut state = self.state.write().unwrap_or_else(PoisonError::into_inner);
        if self.releases.load(Ordering::Relaxed) == since {
            *state = Some((t.clone(), t.heap_bytes()));
        }
    }

    /// [`Held::get`] for a decode that can fail: a failure is returned and nothing is kept.
    pub(crate) fn try_get<E>(&self, decode: impl FnOnce() -> Result<T, E>) -> Result<Arc<T>, E> {
        if let Some(t) = self.held() {
            return Ok(t);
        }
        let _one = self.decoding.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(t) = self.held() {
            return Ok(t);
        }
        // Read under the lock that `release` bumps it under.
        let since = {
            let _state = self.state.read().unwrap_or_else(PoisonError::into_inner);
            self.releases.load(Ordering::Relaxed)
        };
        let t = Arc::new(decode()?);
        self.keep(&t, since);
        Ok(t)
    }

    /// Drops the decoded data, and a decode in progress will not keep its own; returns the
    /// estimated bytes dropped.
    pub(crate) fn release(&self) -> usize {
        let mut state = self.state.write().unwrap_or_else(PoisonError::into_inner);
        self.releases.fetch_add(1, Ordering::Relaxed);
        state.take().map_or(0, |(_, bytes)| bytes)
    }

    /// Estimated bytes of the decoded data, measured when it was decoded.
    pub(crate) fn bytes(&self) -> usize {
        self.state.read().unwrap_or_else(PoisonError::into_inner).as_ref().map_or(0, |(_, bytes)| *bytes)
    }
}

impl Dictionary for AffixDict {
    fn load(aff: &Path, dic: &Path) -> Result<Self, String> {
        crate::hunspell::load(aff, dic)
    }

    fn parse(aff: &str, dic: &str) -> Result<Self, String> {
        AffixDict::from_hunspell(aff, dic, &[])
    }

    fn is_empty(&self) -> bool {
        AffixDict::is_empty(self)
    }

    fn heap_bytes(&self) -> usize {
        HeapBytes::heap_bytes(self)
    }
}

/// What every language's slot answers, whatever its dictionary type (the language table in
/// lib.rs holds them side by side).
pub(crate) trait Slot: Sync {
    /// See [`DictSlot::name`].
    fn name(&self) -> &'static str;
    /// See [`DictSlot::installed_path`].
    fn installed_path(&self) -> Option<PathBuf>;
    /// See [`DictSlot::has_dictionary`].
    fn has_dictionary(&self) -> bool;
    /// See [`DictSlot::reload`].
    fn reload(&self);
    /// See [`DictSlot::release`].
    fn release(&self) -> usize;
    /// See [`DictSlot::loaded_bytes`].
    fn loaded_bytes(&self) -> usize;
    /// See [`DictSlot::names`].
    #[cfg(test)]
    fn names(&self) -> &'static [&'static str];
}

impl<D: Dictionary> Slot for DictSlot<D> {
    fn name(&self) -> &'static str {
        DictSlot::name(self)
    }

    fn installed_path(&self) -> Option<PathBuf> {
        DictSlot::installed_path(self)
    }

    fn has_dictionary(&self) -> bool {
        DictSlot::has_dictionary(self)
    }

    fn reload(&self) {
        DictSlot::reload(self);
    }

    fn release(&self) -> usize {
        DictSlot::release(self)
    }

    fn loaded_bytes(&self) -> usize {
        DictSlot::loaded_bytes(self)
    }

    #[cfg(test)]
    fn names(&self) -> &'static [&'static str] {
        DictSlot::names(self)
    }
}

/// The dictionary in use and whether it came from [`DictSlot::install`] rather than a file on
/// disk (it then has no file to report, even if a matching file also happens to exist): one lock,
/// so a reload and an install can't interleave their two fields.
struct State<D> {
    dict: Option<Arc<D>>,
    /// [`Dictionary::heap_bytes`] of `dict` read from disk, measured when it was read (0 for one
    /// given in memory, which [`DictSlot::release`] keeps).
    bytes: usize,
    in_memory: bool,
    /// Counts reloads, so a load that started before one is not kept.
    reloads: u64,
}

/// One language's dictionary.
pub(crate) struct DictSlot<D> {
    /// File names the dictionary may have, the usual one first (also the key of its load error).
    names: &'static [&'static str],
    /// The language's English name, for the log.
    english: &'static str,
    state: RwLock<State<D>>,
}

impl<D: Dictionary> DictSlot<D> {
    pub(crate) const fn new(names: &'static [&'static str], english: &'static str) -> Self {
        DictSlot { names, english, state: RwLock::new(State { dict: None, bytes: 0, in_memory: false, reloads: 0 }) }
    }

    fn read(&self) -> RwLockReadGuard<'_, State<D>> {
        self.state.read().unwrap_or_else(PoisonError::into_inner)
    }

    fn write(&self) -> RwLockWriteGuard<'_, State<D>> {
        self.state.write().unwrap_or_else(PoisonError::into_inner)
    }

    /// The Hunspell name the dictionary is known by (`pl_PL`): the first of its file names.
    pub(crate) fn name(&self) -> &'static str {
        self.names.first().copied().unwrap_or_default()
    }

    /// The file names the dictionary may have, the usual one first.
    #[cfg(test)]
    pub(crate) fn names(&self) -> &'static [&'static str] {
        self.names
    }

    /// The dictionary: the installed one (read on first use), one given with [`Self::install`], or
    /// an empty one when none is available (the language's spelling is off then).
    pub(crate) fn get(&self) -> Arc<D> {
        let reloads = {
            let s = self.read();
            if let Some(d) = s.dict.as_ref() {
                return d.clone();
            }
            s.reloads
        };
        let loaded = Arc::new(self.load_installed());
        let bytes = loaded.heap_bytes();
        self.keep(reloads, loaded, bytes)
    }

    /// Keep a dictionary loaded after `reloads` reloads. If the folder was reloaded since, the
    /// load may have read the old folder: it serves this one check and the next one loads again.
    fn keep(&self, reloads: u64, loaded: Arc<D>, bytes: usize) -> Arc<D> {
        let mut s = self.write();
        if s.reloads != reloads {
            return s.dict.clone().unwrap_or(loaded);
        }
        // Another thread (or an install) may have filled it meanwhile: that one wins.
        if let Some(d) = s.dict.as_ref() {
            return d.clone();
        }
        s.dict = Some(loaded.clone());
        s.bytes = bytes;
        loaded
    }

    fn load_installed(&self) -> D {
        let name = self.name();
        let Some((aff, dic)) = crate::hunspell::find(self.names) else {
            crate::hunspell::clear_load_error(name);
            log::info!("{} spelling: no Hunspell {name} dictionary installed", self.english);
            return D::default();
        };
        crate::hunspell::note_load(name, &dic, D::load(&aff, &dic)).unwrap_or_else(|e| {
            log::warn!("{} spelling: {e}", self.english);
            D::default()
        })
    }

    /// Use this dictionary from now on (Hunspell `.aff` and `.dic` text, decoded to UTF-8), for
    /// example one the user picked. On error the current dictionary stays.
    pub(crate) fn install(&self, aff: &str, dic: &str) -> Result<(), String> {
        let d = D::parse(aff, dic)?;
        let mut slot = self.write();
        slot.dict = Some(Arc::new(d));
        slot.bytes = 0;
        slot.in_memory = true;
        Ok(())
    }

    /// Forget the dictionary, so the next check looks for an installed one again (after
    /// [`crate::hunspell::set_dictionary_dir`] or a dictionary was installed).
    pub(crate) fn reload(&self) {
        let mut slot = self.write();
        slot.dict = None;
        slot.bytes = 0;
        slot.in_memory = false;
        slot.reloads = slot.reloads.wrapping_add(1);
    }

    /// Drops a dictionary read from disk, read again on its next use from the same search path; a
    /// check running on another thread finishes with the one it has. One given in memory is kept.
    /// Returns its estimated bytes ([`DictSlot::loaded_bytes`]). Added in Fub's vendored copy.
    pub(crate) fn release(&self) -> usize {
        let mut slot = self.write();
        if slot.in_memory {
            return 0;
        }
        // A read that started before the release is not kept, also one still reading while
        // nothing is held yet: the memory goes now.
        slot.reloads = slot.reloads.wrapping_add(1);
        slot.dict = None;
        std::mem::take(&mut slot.bytes)
    }

    /// Estimated heap bytes of the dictionary read from disk, if one is held.
    pub(crate) fn loaded_bytes(&self) -> usize {
        self.read().bytes
    }

    /// The `.dic` file of the installed dictionary, searching the dictionaries folder and the
    /// system locations now (File › Options › Proofing shows it); `None` when there is none, or
    /// when the dictionary in use was given with [`Self::install`] and so has no file.
    pub(crate) fn installed_path(&self) -> Option<PathBuf> {
        if self.read().in_memory {
            return None;
        }
        crate::hunspell::find(self.names).map(|(_, dic)| dic)
    }

    /// Is a dictionary available (spelling is checked)?
    pub(crate) fn has_dictionary(&self) -> bool {
        !self.get().is_empty()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    static SLOT: DictSlot<AffixDict> = DictSlot::new(&["zz_SLOT_TEST"], "Test");

    #[test]
    fn an_installed_dictionary_has_no_file_until_reloaded() {
        assert!(!SLOT.has_dictionary(), "nothing installed under this name");
        assert!(SLOT.install("FLAG bogus\n", "1\nkot\n").is_err(), "unsupported files are refused");
        assert!(!SLOT.has_dictionary(), "a refused install keeps the current one");
        SLOT.install("", "1\nkot\n").unwrap();
        assert!(SLOT.has_dictionary() && SLOT.get().check("kot"));
        assert_eq!(SLOT.installed_path(), None);
        SLOT.reload();
        assert!(!SLOT.has_dictionary(), "reloaded from disk, where there is none");
        assert_eq!(SLOT.name(), "zz_SLOT_TEST");
    }

    /// A load that started before a dictionaries-folder change is not kept after its reload.
    #[test]
    fn a_load_from_before_a_reload_is_not_kept() {
        let slot: DictSlot<AffixDict> = DictSlot::new(&["zz_SLOT_RELOAD_TEST"], "Test");
        let before = slot.read().reloads;
        slot.reload();
        let _ = slot.keep(before, Arc::new(AffixDict::default()), 1);
        assert!(slot.read().dict.is_none(), "the next check loads from the new folder");
        let now = slot.read().reloads;
        let _ = slot.keep(now, Arc::new(AffixDict::default()), 1);
        assert!(slot.read().dict.is_some(), "a load since the reload is kept");
    }

    #[test]
    fn a_release_drops_what_was_read_from_disk_and_keeps_an_install() {
        let slot: DictSlot<AffixDict> = DictSlot::new(&["zz_SLOT_RELEASE_TEST"], "Test");
        let now = slot.read().reloads;
        let held = slot.keep(now, Arc::new(AffixDict::from_hunspell("", "1\nkot\n", &[]).unwrap()), 700);
        assert_eq!(slot.loaded_bytes(), 700);
        let started = slot.read().reloads;
        assert_eq!(slot.release(), 700);
        assert!(slot.read().dict.is_none() && slot.loaded_bytes() == 0);
        assert!(held.check("kot"), "a check in progress keeps its dictionary");
        let _ = slot.keep(started, Arc::new(AffixDict::default()), 9);
        assert!(slot.read().dict.is_none(), "a read from before the release is not kept");
        assert_eq!(slot.release(), 0, "nothing held, nothing released");
        slot.install("", "1\nkot\n").unwrap();
        assert_eq!((slot.loaded_bytes(), slot.release()), (0, 0));
        assert!(slot.read().dict.is_some(), "a dictionary given in memory can't be read again");
    }

    /// A read that started while nothing was held yet is not kept after a release either (the
    /// last vault closing while a check was reading its dictionary).
    #[test]
    fn a_read_started_with_nothing_held_is_not_kept_after_a_release() {
        let slot: DictSlot<AffixDict> = DictSlot::new(&["zz_SLOT_RELEASE_EMPTY_TEST"], "Test");
        let started = slot.read().reloads;
        assert_eq!(slot.release(), 0, "nothing held, nothing released");
        let _ = slot.keep(started, Arc::new(AffixDict::default()), 9);
        assert!(slot.read().dict.is_none() && slot.loaded_bytes() == 0, "the read is served, not kept");
    }

    #[test]
    fn held_data_is_decoded_once_and_again_after_a_release() {
        struct Data(usize);
        impl HeapBytes for Data {
            fn heap_bytes(&self) -> usize {
                self.0
            }
        }
        let held: Held<Data> = Held::new();
        let decodes = std::cell::Cell::new(0);
        let decode = || {
            decodes.set(decodes.get() + 1);
            Data(42)
        };
        assert_eq!(held.bytes(), 0);
        let first = held.get(decode);
        let _ = held.get(decode);
        assert_eq!((decodes.get(), held.bytes()), (1, 42));
        assert_eq!(held.release(), 42);
        assert_eq!((held.bytes(), held.release(), first.0), (0, 0, 42));
        let _ = held.get(decode);
        assert_eq!(decodes.get(), 2);
    }

    #[test]
    fn a_decode_overtaken_by_a_release_serves_its_caller_and_is_not_kept() {
        struct Data;
        impl HeapBytes for Data {
            fn heap_bytes(&self) -> usize {
                7
            }
        }
        let held: Held<Data> = Held::new();
        // The release lands while the decode runs, as from another thread.
        let got = held.get(|| {
            assert_eq!(held.release(), 0);
            Data
        });
        assert_eq!(got.heap_bytes(), 7);
        assert_eq!(held.bytes(), 0, "the released decode stays out");
        let _ = held.get(|| Data);
        assert_eq!(held.bytes(), 7, "the next one is kept");
    }
}
