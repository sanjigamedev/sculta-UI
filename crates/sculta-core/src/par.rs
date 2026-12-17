//! Ordered parallel map over scoped threads, sharing one process-wide budget of CPU threads.

use std::sync::atomic::{AtomicUsize, Ordering};

/// Helper threads running now. Nested and concurrent calls draw from the same budget, so batch
/// exports, scene checks and mesh work add up to the CPU's threads instead of multiplying.
static HELPERS: AtomicUsize = AtomicUsize::new(0);

/// Hands reserved helper threads back, also when a closure panics.
struct Reserved(usize);

impl Reserved {
    fn up_to(wanted: usize) -> Self {
        let cpus = if cfg!(target_arch = "wasm32") {
            1
        } else {
            std::thread::available_parallelism().map_or(1, usize::from)
        };
        // Reserve first, then return what does not fit.
        let used = HELPERS.fetch_add(wanted, Ordering::Relaxed);
        let got = wanted.min((cpus - 1).saturating_sub(used));
        HELPERS.fetch_sub(wanted - got, Ordering::Relaxed);
        Self(got)
    }
}

impl Drop for Reserved {
    fn drop(&mut self) {
        HELPERS.fetch_sub(self.0, Ordering::Relaxed);
    }
}

/// `items.iter().map(f)` on every free CPU thread, with results in input order. Pass
/// `worth_it = false` when the whole job is shorter than starting threads (~0.1 ms).
pub fn par_map<T: Sync, R: Send>(items: &[T], worth_it: bool, f: impl Fn(&T) -> R + Sync) -> Vec<R> {
    let helpers = Reserved::up_to(if worth_it { items.len().saturating_sub(1) } else { 0 });
    if helpers.0 == 0 {
        return items.iter().map(f).collect();
    }
    let next = AtomicUsize::new(0);
    let work = || {
        let mut done = Vec::new();
        loop {
            let i = next.fetch_add(1, Ordering::Relaxed);
            let Some(item) = items.get(i) else { return done };
            done.push((i, f(item)));
        }
    };
    let mut all = std::thread::scope(|s| {
        // A thread the system refuses to start is skipped: this one finishes the items anyway.
        let threads: Vec<_> = (0..helpers.0)
            .map_while(|_| std::thread::Builder::new().spawn_scoped(s, work).ok())
            .collect();
        let mut all = work();
        for t in threads {
            all.extend(t.join().unwrap_or_else(|p| std::panic::resume_unwind(p)));
        }
        all
    });
    all.sort_unstable_by_key(|&(i, _)| i);
    all.into_iter().map(|(_, r)| r).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_order_when_nested_and_returns_threads_after_a_panic() {
        let items: Vec<usize> = (0..200).collect();
        let nested = par_map(&items, true, |&i| par_map(&items, true, |&j| i * j).iter().sum::<usize>());
        assert_eq!(nested, items.iter().map(|i| i * 19_900).collect::<Vec<_>>());
        let panicked = std::panic::catch_unwind(|| par_map(&items, true, |&i| assert!(i != 150)));
        assert!(panicked.is_err());
        assert_eq!(par_map(&items, true, |&i| i), items);
    }
}
