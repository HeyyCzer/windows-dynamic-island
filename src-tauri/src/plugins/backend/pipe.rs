//! Named pipes for `pipe:` (Discord's `discord-ipc-N`…). The host only moves
//! bytes: the protocol is the plugin's business.

/// Largest read handed to the plugin at once.
#[cfg(windows)]
const CHUNK: usize = 64 * 1024;

/// An open pipe. Dropping it closes the pipe.
pub struct Pipe {
    writer: tokio::sync::mpsc::UnboundedSender<Vec<u8>>,
    tasks: Vec<tauri::async_runtime::JoinHandle<()>>,
}

impl Pipe {
    /// Queues bytes to write; `false` once the pipe is closed.
    pub fn write(&self, data: Vec<u8>) -> bool {
        self.writer.send(data).is_ok()
    }
}

impl Drop for Pipe {
    fn drop(&mut self) {
        for task in &self.tasks {
            task.abort();
        }
    }
}

/// Opens `\\.\pipe\<name>`. `on_data` gets what arrives, `on_close` why it
/// ended (not called when the `Pipe` is dropped first).
#[cfg(windows)]
pub fn connect(
    name: &str,
    on_data: impl Fn(Vec<u8>) + Send + 'static,
    on_close: impl FnOnce(String) + Send + 'static,
) -> Result<Pipe, String> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::windows::named_pipe::ClientOptions;

    let path = format!(r"\\.\pipe\{name}");
    // Opening registers the handle with tokio's reactor: do it on the runtime.
    let client = tauri::async_runtime::block_on(async { ClientOptions::new().open(&path) })
        .map_err(|e| format!("{name}: {e}"))?;
    let (mut read, mut write) = tokio::io::split(client);
    let (writer, mut queue) = tokio::sync::mpsc::unbounded_channel::<Vec<u8>>();

    let reader = tauri::async_runtime::spawn(async move {
        let mut buf = vec![0; CHUNK];
        let reason = loop {
            match read.read(&mut buf).await {
                Ok(0) => break "closed by the other side".to_string(),
                Ok(n) => on_data(buf[..n].to_vec()),
                Err(e) => break e.to_string(),
            }
        };
        on_close(reason);
    });
    let sender = tauri::async_runtime::spawn(async move {
        while let Some(data) = queue.recv().await {
            if write.write_all(&data).await.is_err() {
                break;
            }
        }
    });
    Ok(Pipe {
        writer,
        tasks: vec![reader, sender],
    })
}

#[cfg(not(windows))]
pub fn connect(
    name: &str,
    _on_data: impl Fn(Vec<u8>) + Send + 'static,
    _on_close: impl FnOnce(String) + Send + 'static,
) -> Result<Pipe, String> {
    Err(format!("{name}: named pipes need Windows"))
}
