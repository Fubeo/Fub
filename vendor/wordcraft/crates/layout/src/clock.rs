//! Fub: the clock the host gives on the web. wasm32-unknown-unknown has neither `Instant` nor
//! `SystemTime` (both panic), and Fub's module imports nothing from JavaScript, so the worker
//! sets the time before it runs a command or a layout pass. Natively this is unused: the system
//! clock answers.
use std::sync::atomic::{AtomicI64, AtomicU64, Ordering};

static NOW_MS: AtomicU64 = AtomicU64::new(0);
static OFFSET_SECS: AtomicI64 = AtomicI64::new(0);

/// The time now as milliseconds since the Unix epoch, and the local zone's offset from UTC in
/// seconds (east positive). A non-finite or negative time counts as the epoch; the offset is
/// clamped to ±26 h.
pub fn set_host_clock(now_ms: f64, offset_east_secs: i64) {
    let ms = if now_ms.is_finite() && now_ms > 0.0 { now_ms } else { 0.0 };
    NOW_MS.store(ms.to_bits(), Ordering::Relaxed);
    OFFSET_SECS.store(offset_east_secs.clamp(-26 * 3600, 26 * 3600), Ordering::Relaxed);
}

/// The last time [`set_host_clock`] gave, in milliseconds since the epoch (0 before the first).
pub fn host_now_ms() -> f64 {
    f64::from_bits(NOW_MS.load(Ordering::Relaxed))
}

/// The last zone offset [`set_host_clock`] gave, in seconds east of UTC (0 before the first).
pub fn host_offset_secs() -> i64 {
    OFFSET_SECS.load(Ordering::Relaxed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_host_clock_keeps_what_it_is_given_and_refuses_nonsense() {
        set_host_clock(1_700_000_000_000.0, 3600);
        assert_eq!(host_now_ms(), 1_700_000_000_000.0);
        assert_eq!(host_offset_secs(), 3600);
        set_host_clock(f64::NAN, 1_000_000);
        assert_eq!(host_now_ms(), 0.0);
        assert_eq!(host_offset_secs(), 26 * 3600);
    }
}
