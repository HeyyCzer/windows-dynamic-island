//! One running backend instance: a thread that owns its wasmtime `Store`,
//! takes events from a channel, one at a time, and stops when the plugin
//! goes, when it traps, or (on demand) when it has been idle for a while.

use std::collections::VecDeque;
use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender, TryRecvError};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use wasmtime::component::{HasSelf, Linker};
use wasmtime::{Store, StoreLimitsBuilder, Trap};

use super::engine::{self, CALL_TICKS};
use super::host::{Backend, Ctx, Event};
use super::{Inner, Source, Spec};
use crate::plugins::package;

/// An on-demand instance stops after this long with nothing to do.
pub const IDLE: Duration = if cfg!(test) {
    Duration::from_millis(300)
} else {
    Duration::from_secs(5)
};
/// Events waiting for an instance; past this the oldest are dropped.
const MAX_QUEUE: usize = 256;
const MAX_MEMORY: usize = 64 << 20;

pub enum Inbound {
    Event(Event),
    Stop,
}

/// Starts an instance of `spec`; send it events through the returned channel.
pub fn spawn(inner: Arc<Inner>, spec: Arc<Spec>, generation: u64) -> Sender<Inbound> {
    let (tx, rx) = mpsc::channel();
    let inbox = tx.clone();
    let name = format!("plugin-{}", spec.id);
    let spawned = std::thread::Builder::new().name(name).spawn(move || {
        let plugin = spec.id.clone();
        match run(&inner, spec, generation, inbox, &rx) {
            Ok(()) => {}
            Err(Exit::Failed(reason)) => inner.failed(&plugin, generation, reason),
            Err(Exit::Trapped(reason, leftovers)) => {
                inner.trapped(&plugin, generation, reason, leftovers, &rx);
            }
        }
    });
    if let Err(e) = spawned {
        ::log::error!("plugin worker: {e}");
    }
    tx
}

enum Exit {
    /// Couldn't start (bad component, missing import…): retrying won't help.
    Failed(String),
    /// Trapped, with the events still waiting (for the next instance).
    Trapped(String, VecDeque<Event>),
}

fn linker() -> Result<&'static Linker<Ctx>, String> {
    static LINKER: OnceLock<Result<Linker<Ctx>, String>> = OnceLock::new();
    LINKER
        .get_or_init(|| {
            let mut linker = Linker::new(engine::engine());
            wasmtime_wasi::p2::add_to_linker_sync(&mut linker).map_err(|e| format!("{e:#}"))?;
            Backend::add_to_linker::<_, HasSelf<_>>(&mut linker, |ctx| ctx)
                .map_err(|e| format!("{e:#}"))?;
            Ok(linker)
        })
        .as_ref()
        .map_err(Clone::clone)
}

fn load(spec: &Spec, inner: &Inner) -> Result<wasmtime::component::Component, String> {
    let (bytes, cache) = match &spec.source {
        Source::Bytes(bytes) => (bytes.to_vec(), false),
        Source::File { dir, name, hash } => {
            let bytes = match hash {
                Some(hash) => package::read_verified(dir, name, hash)?,
                // Developer mode: as it is on disk, compiled on every reload.
                None => std::fs::read(package::file_path(dir, name))
                    .map_err(|e| format!("{name}: {e}"))?,
            };
            (bytes, hash.is_some())
        }
    };
    let cache_dir = if cache { inner.env.cache_dir() } else { None };
    engine::component(&bytes, cache_dir.as_deref())
}

/// What went wrong in a call, in words.
fn describe(e: &wasmtime::Error, store: &Store<Ctx>) -> String {
    let reason = match e.downcast_ref::<Trap>() {
        Some(Trap::Interrupt) => "ran for more than 1 s without returning".to_string(),
        _ => format!("{e:#}"),
    };
    let stderr = String::from_utf8_lossy(&store.data().stderr.contents()).trim().to_string();
    if stderr.is_empty() {
        reason
    } else {
        format!("{reason}\n{stderr}")
    }
}

/// Adds an event, keeping only the latest of those that replace each other.
pub(super) fn push(queue: &mut VecDeque<Event>, event: Event, plugin: &str) {
    let replaces = |old: &Event| match (old, &event) {
        (Event::StateChanged(_), Event::StateChanged(_))
        | (Event::SettingsChanged(_), Event::SettingsChanged(_))
        | (Event::LocaleChanged(_), Event::LocaleChanged(_)) => true,
        (Event::ProviderChanged((a, _)), Event::ProviderChanged((b, _))) => a == b,
        _ => false,
    };
    queue.retain(|old| !replaces(old));
    if queue.len() >= MAX_QUEUE {
        // Not the outcomes the host counts on to know when it's idle.
        let droppable = queue
            .iter()
            .position(|e| !matches!(e, Event::HttpResponse(_) | Event::PipeClosed(_)))
            .unwrap_or(0);
        queue.remove(droppable);
        ::log::warn!(target: "plugin", "[{plugin}] too many events waiting, dropped the oldest");
    }
    queue.push_back(event);
}

fn run(
    inner: &Arc<Inner>,
    spec: Arc<Spec>,
    generation: u64,
    inbox: Sender<Inbound>,
    rx: &Receiver<Inbound>,
) -> Result<(), Exit> {
    let plugin = spec.id.clone();
    let persistent = spec.manifest.persistent;
    let component = load(&spec, inner).map_err(Exit::Failed)?;
    let linker = linker().map_err(Exit::Failed)?;

    let limits = StoreLimitsBuilder::new().memory_size(MAX_MEMORY).build();
    let ctx = Ctx::new(spec, inner.clone(), inbox, limits);
    let mut store = Store::new(engine::engine(), ctx);
    store.limiter(|ctx| &mut ctx.limits);
    store.set_epoch_deadline(CALL_TICKS);

    let backend = Backend::instantiate(&mut store, &component, linker)
        .map_err(|e| Exit::Failed(describe(&e, &store)))?;
    let mut queue = VecDeque::new();
    if let Err(e) = backend.call_init(&mut store) {
        return Err(Exit::Trapped(describe(&e, &store), queue));
    }

    let mut last = Instant::now();
    loop {
        // Everything that arrived, then timers that are due.
        loop {
            match rx.try_recv() {
                Ok(Inbound::Event(e)) => push(&mut queue, e, &plugin),
                Ok(Inbound::Stop) | Err(TryRecvError::Disconnected) => return Ok(()),
                Err(TryRecvError::Empty) => break,
            }
        }
        let now = Instant::now();
        let due: Vec<u32> = store
            .data()
            .timers
            .iter()
            .filter(|(_, t)| t.due <= now)
            .map(|(id, _)| *id)
            .collect();
        for id in due {
            let timers = &mut store.data_mut().timers;
            match timers.get_mut(&id).and_then(|t| t.every) {
                Some(every) => {
                    if let Some(t) = timers.get_mut(&id) {
                        t.due = now + every;
                    }
                }
                None => {
                    timers.remove(&id);
                }
            }
            queue.push_back(Event::Timer(id));
        }

        let Some(event) = queue.pop_front() else {
            // Nothing to do: wait for an event, the next timer, or idleness.
            let next_timer = store.data().timers.values().map(|t| t.due).min();
            let idle_at = (!persistent && !store.data().pending()).then(|| last + IDLE);
            let wake = [next_timer, idle_at].into_iter().flatten().min();
            let received = match wake {
                None => rx.recv().map_err(|_| RecvTimeoutError::Disconnected),
                Some(at) => rx.recv_timeout(at.saturating_duration_since(Instant::now())),
            };
            match received {
                Ok(Inbound::Event(e)) => push(&mut queue, e, &plugin),
                Ok(Inbound::Stop) | Err(RecvTimeoutError::Disconnected) => return Ok(()),
                Err(RecvTimeoutError::Timeout) => {
                    let idle = idle_at.is_some_and(|at| Instant::now() >= at);
                    if idle {
                        // Last check under the lock that `deliver` sends with.
                        match inner.retire(&plugin, generation, rx) {
                            None => return Ok(()),
                            Some(Inbound::Event(e)) => push(&mut queue, e, &plugin),
                            Some(Inbound::Stop) => return Ok(()),
                        }
                    }
                }
            }
            continue;
        };

        // The host's own bookkeeping before the backend hears about it.
        match &event {
            Event::HttpResponse(_) => {
                let ctx = store.data_mut();
                ctx.fetches = ctx.fetches.saturating_sub(1);
            }
            // Closed by the backend itself: it knows.
            Event::PipeClosed((id, _)) if store.data_mut().pipes.remove(id).is_none() => continue,
            _ => {}
        }
        store.set_epoch_deadline(CALL_TICKS);
        if let Err(e) = backend.call_on_event(&mut store, &event) {
            return Err(Exit::Trapped(describe(&e, &store), queue));
        }
        last = Instant::now();
    }
}
