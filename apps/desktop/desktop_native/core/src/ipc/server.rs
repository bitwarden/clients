//! IPC server for handling multiple client connections.

use std::{
    collections::HashMap,
    error::Error,
    path::PathBuf,
    sync::{
        atomic::{AtomicU32, Ordering},
        Arc, Mutex,
    },
};

use anyhow::Result;
use bytes::Bytes;
use futures::{SinkExt, StreamExt, TryFutureExt};
use interprocess::local_socket::{tokio::prelude::*, GenericFilePath, ListenerOptions};
use tokio::sync::{broadcast, mpsc};
use tokio_util::sync::CancellationToken;
use tracing::{debug, error, info};

use super::{announcement::ClientAnnouncement, MESSAGE_CHANNEL_BUFFER};

/// Message received from or sent to an IPC client.
#[derive(Debug)]
pub struct Message {
    /// Unique identifier for the client connection.
    pub client_id: u32,
    /// Type of message.
    pub kind: MessageType,
    /// Message payload: for MessageType::Message, the message; for MessageType::Connected, the
    /// client's [`ClientAnnouncement`] JSON; None for MessageType::Disconnected.
    pub message: Option<String>,
}

/// Type of IPC message.
#[derive(Debug)]
#[allow(missing_docs)]
pub enum MessageType {
    Connected,
    Disconnected,
    Message,
}

/// Per-client sender map, shared between the server and connection handlers.
type ClientSenders = Arc<Mutex<HashMap<u32, mpsc::Sender<String>>>>;

/// Source of client IDs, shared by the listeners of all paths so that IDs are unique server-wide.
type ClientIdCounter = Arc<AtomicU32>;

/// Decides whether to serve a newly accepted client, before anything is read from it. A client it
/// rejects is disconnected without the server ever reporting it.
///
/// Runs on Tokio's blocking thread pool, so it may make blocking calls, such as code signing or
/// process lookups, without holding up the async runtime.
pub type PeerCheck = Arc<dyn Fn(&LocalSocketStream) -> bool + Send + Sync>;

/// IPC server that listens for client connections.
pub struct Server {
    /// The paths that the server is listening on
    pub paths: Vec<PathBuf>,
    cancel_token: CancellationToken,
    server_to_clients_send: broadcast::Sender<String>,
    client_senders: ClientSenders,
}

impl Server {
    /// Create and start the IPC server without blocking.
    ///
    /// # Parameters
    ///
    /// - `name`: The endpoint name to listen on. This name uniquely identifies the IPC connection
    ///   and must be the same for both the server and client.
    /// - `client_to_server_send`: This [`mpsc::Sender<Message>`] will receive all the [`Message`]'s
    ///   that the clients send to this server.
    pub fn start(
        paths: Vec<PathBuf>,
        client_to_server_send: mpsc::Sender<Message>,
    ) -> Result<Self, Box<dyn Error>> {
        Self::start_inner(paths, client_to_server_send, None)
    }

    /// Like [`Server::start`], but only serves the clients that `peer_check` accepts.
    ///
    /// On Windows, the named pipe is also restricted to the current user, so other users and
    /// sandboxed (AppContainer) apps cannot open it at all.
    pub fn start_with_peer_check(
        paths: Vec<PathBuf>,
        client_to_server_send: mpsc::Sender<Message>,
        peer_check: PeerCheck,
    ) -> Result<Self, Box<dyn Error>> {
        Self::start_inner(paths, client_to_server_send, Some(peer_check))
    }

    fn start_inner(
        paths: Vec<PathBuf>,
        client_to_server_send: mpsc::Sender<Message>,
        peer_check: Option<PeerCheck>,
    ) -> Result<Self, Box<dyn Error>> {
        // This broadcast channel is used for sending messages to all connected clients, and so the
        // sender will be stored in the server while the receiver will be cloned and passed
        // to each client handler.
        let (server_to_clients_send, server_to_clients_recv) =
            broadcast::channel::<String>(MESSAGE_CHANNEL_BUFFER);

        // This cancellation token allows us to cleanly stop the server and all the spawned
        // tasks without having to wait on all the pending tasks finalizing first
        let cancel_token = CancellationToken::new();

        let client_senders: ClientSenders = Arc::new(Mutex::new(HashMap::new()));
        let next_client_id: ClientIdCounter = Arc::new(AtomicU32::new(1));

        #[cfg(windows)]
        let security_descriptor = match &peer_check {
            Some(_) => Some(current_user_only()?),
            None => None,
        };

        for path in paths.iter() {
            // If the unix socket file already exists, we get an error when trying to bind to it. So
            // we remove it first. Any processes that were using the old socket should
            // remain connected to it but any new connections will use the new socket.
            if !cfg!(windows) && path.exists() {
                info!("Removing existing IPC socket at: {}", path.display());
                std::fs::remove_file(path)?;
            }

            let name = path.as_os_str().to_fs_name::<GenericFilePath>()?;
            let opts = ListenerOptions::new().name(name);
            #[cfg(windows)]
            let opts = match &security_descriptor {
                Some(descriptor) => {
                    use interprocess::{os::windows::local_socket::ListenerOptionsExt, TryClone};
                    opts.security_descriptor(descriptor.try_clone()?)
                }
                None => opts,
            };
            let Ok(listener) = opts.create_tokio() else {
                info!("Failed to create IPC listener for path: {}", path.display());
                continue;
            };

            let client_to_server_send = client_to_server_send.clone();
            let server_to_clients_recv = server_to_clients_recv.resubscribe();
            let cancel_token = cancel_token.clone();
            let client_senders = client_senders.clone();
            let next_client_id = next_client_id.clone();
            tokio::spawn(listen_incoming(
                listener,
                client_to_server_send,
                server_to_clients_recv,
                cancel_token,
                client_senders,
                next_client_id,
                peer_check.clone(),
            ));
        }

        // Create the server and start listening for incoming connections
        // in a separate task to avoid blocking the current task
        let server = Server {
            paths,
            cancel_token: cancel_token.clone(),
            server_to_clients_send,
            client_senders,
        };
        Ok(server)
    }

    /// Send a message over the IPC server to all the connected clients
    ///
    /// # Returns
    ///
    /// The number of clients that the message was sent to. Note that the number of messages
    /// sent may be less than the number of connected clients if some clients disconnect while
    /// the message is being sent.
    pub fn send(&self, message: String) -> Result<usize> {
        let sent = self.server_to_clients_send.send(message)?;
        Ok(sent)
    }

    /// Send a message to a specific connected client by ID.
    ///
    /// Returns an error if the client is not connected or the channel is full.
    pub fn send_to(&self, client_id: u32, message: String) -> Result<()> {
        let senders = self
            .client_senders
            .lock()
            .expect("client_senders lock poisoned");
        let sender = senders
            .get(&client_id)
            .ok_or_else(|| anyhow::anyhow!("Client {client_id} is not connected"))?;
        sender
            .try_send(message)
            .map_err(|e| anyhow::anyhow!("Failed to send to client {client_id}: {e}"))
    }

    /// Stop the IPC server.
    pub fn stop(&self) {
        self.cancel_token.cancel();
    }
}

impl Drop for Server {
    fn drop(&mut self) {
        self.stop();
    }
}

/// A security descriptor for a named pipe that only the current user can open, for reading and
/// writing. `P` protects the DACL, so it inherits no entries, such as the default ones that let
/// everyone read. A sandboxed (AppContainer) process is denied even when run by the same user,
/// as no entry grants it access.
/// Ref: <https://learn.microsoft.com/en-us/windows/win32/secauthz/security-descriptor-string-format>
#[cfg(windows)]
fn current_user_only(
) -> Result<interprocess::os::windows::security_descriptor::SecurityDescriptor, Box<dyn Error>> {
    let user = crate::process_isolation::Sid::current_user()?.to_string_sid()?;
    let sddl = widestring::U16CString::from_str(format!("D:P(A;;GRGW;;;{user})"))?;
    Ok(interprocess::os::windows::security_descriptor::SecurityDescriptor::deserialize(&sddl)?)
}

async fn listen_incoming(
    listener: LocalSocketListener,
    client_to_server_send: mpsc::Sender<Message>,
    server_to_clients_recv: broadcast::Receiver<String>,
    cancel_token: CancellationToken,
    client_senders: ClientSenders,
    next_client_id: ClientIdCounter,
    peer_check: Option<PeerCheck>,
) {
    loop {
        tokio::select! {
            _ = cancel_token.cancelled() => {
                info!("IPC server cancelled.");
                break;
            },

            // A new client connection has been established
            msg = listener.accept() => {
                match msg {
                    Ok(client_stream) => {
                        let client_id = next_client_id.fetch_add(1, Ordering::Relaxed);

                        let future = handle_connection(
                            client_stream,
                            client_to_server_send.clone(),
                            // We resubscribe to the receiver here so this task can have it's own copy
                            // Note that this copy will only receive messages sent after this point,
                            // but that is okay, realistically we don't want any messages before we get a chance
                            // to send the connected message to the client, which is done inside [`handle_connection`]
                            server_to_clients_recv.resubscribe(),
                            cancel_token.clone(),
                            client_id,
                            client_senders.clone(),
                            peer_check.clone(),
                        );
                        tokio::spawn(future.map_err(|e| {
                            error!(error = %e, "Error handling connection")
                        }));
                    },
                    Err(e) => {
                        error!(error = %e, "Error accepting connection");
                        break;
                    },
                }
            }
        }
    }
}

async fn handle_connection(
    client_stream: LocalSocketStream,
    client_to_server_send: mpsc::Sender<Message>,
    mut server_to_clients_recv: broadcast::Receiver<String>,
    cancel_token: CancellationToken,
    client_id: u32,
    client_senders: ClientSenders,
    peer_check: Option<PeerCheck>,
) -> Result<(), Box<dyn Error>> {
    let client_stream = match peer_check {
        Some(check) => {
            // The check only reads the socket's descriptor, so the socket can move to the blocking
            // pool and back.
            let checked = tokio::task::spawn_blocking(move || {
                let accepted = check(&client_stream);
                (client_stream, accepted)
            })
            .await;
            match checked {
                Ok((client_stream, true)) => client_stream,
                Ok((_, false)) => {
                    // The check logs why it rejected the client.
                    debug!(
                        client_id,
                        "Client failed the peer check, dropping connection."
                    );
                    return Ok(());
                }
                Err(error) => {
                    error!(client_id, %error, "Peer check did not complete, dropping connection.");
                    return Ok(());
                }
            }
        }
        None => client_stream,
    };

    let mut client_stream = crate::ipc::internal_ipc_codec(client_stream);

    // A client announces itself in its first frame, so `Connected` can say who connected. The
    // server only learns of the client once that frame arrives.
    let first_frame = tokio::select! {
        _ = cancel_token.cancelled() => return Ok(()),
        frame = client_stream.next() => match frame {
            Some(frame) => String::from_utf8(frame?.to_vec())?,
            None => return Ok(()),
        },
    };

    // Every client connects through `client::connect`, which always announces.
    if let Err(error) = ClientAnnouncement::from_string(&first_frame) {
        error!(client_id, %error, "Client did not announce itself, dropping connection.");
        return Ok(());
    }

    // Create a per-client channel for targeted messages
    let (targeted_send, mut targeted_recv) = mpsc::channel::<String>(MESSAGE_CHANNEL_BUFFER);

    // Register this client's targeted sender
    {
        let mut senders = client_senders.lock().expect("client_senders lock poisoned");
        senders.insert(client_id, targeted_send);
    }

    client_to_server_send
        .send(Message {
            client_id,
            kind: MessageType::Connected,
            message: Some(first_frame),
        })
        .await?;

    loop {
        tokio::select! {
            _ = cancel_token.cancelled() => {
                info!(client_id, "Client cancelled.");
                break;
            },

            // Forward broadcast messages to the IPC clients
            msg = server_to_clients_recv.recv() => {
                match msg {
                    Ok(msg) => {
                        client_stream.send(Bytes::from(msg)).await?;
                    },
                    Err(e) => {
                        error!(error = %e, "Error reading message");
                        break;
                    }
                }
            },

            // Forward targeted messages to this specific client
            msg = targeted_recv.recv() => {
                match msg {
                    Some(msg) => {
                        client_stream.send(Bytes::from(msg)).await?;
                    },
                    None => {
                        info!(client_id, "Targeted channel closed.");
                        break;
                    }
                }
            },

            // Forwards messages from the IPC clients to the server
            // Note that we also send connect and disconnect events so that
            // the server can keep track of multiple clients
            result = client_stream.next() => {
                match result {
                    Some(Err(e))  => {
                        error!(client_id, error = %e, "Error reading from client");

                        client_to_server_send.send(Message {
                            client_id,
                            kind: MessageType::Disconnected,
                            message: None,
                        }).await?;
                        break;
                    },
                    None => {
                        info!(client_id, "Client disconnected.");

                        client_to_server_send.send(Message {
                            client_id,
                            kind: MessageType::Disconnected,
                            message: None,
                        }).await?;
                        break;
                    },
                    Some(Ok(bytes)) => {
                        let msg = std::str::from_utf8(&bytes)?;

                        client_to_server_send.send(Message {
                            client_id,
                            kind: MessageType::Message,
                            message: Some(msg.to_string()),
                        }).await?;
                    },

                }
            }
        }
    }

    // Deregister this client's targeted sender on disconnect
    {
        let mut senders = client_senders.lock().expect("client_senders lock poisoned");
        senders.remove(&client_id);
    }

    Ok(())
}

#[cfg(all(test, unix))]
mod tests {
    use futures::SinkExt;
    use interprocess::local_socket::{tokio::Stream, GenericFilePath, ToFsName};

    use super::*;

    #[tokio::test]
    async fn drops_a_client_that_does_not_announce() {
        let path =
            std::env::temp_dir().join(format!("bw-ipc-server-test-{}.sock", std::process::id()));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server = Server::start(vec![path.clone()], server_send).expect("server start");

        let name = path
            .as_os_str()
            .to_fs_name::<GenericFilePath>()
            .expect("name");
        let stream = Stream::connect(name).await.expect("connect");
        let mut stream = crate::ipc::internal_ipc_codec(stream);
        stream
            .send(Bytes::from_static(r#"{"command":"hello"}"#.as_bytes()))
            .await
            .expect("send");

        // The server closes the connection without reporting the client.
        assert!(stream.next().await.is_none());
        assert!(server_recv.try_recv().is_err());

        server.stop();
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn client_ids_are_unique_across_paths() {
        let paths: Vec<PathBuf> = (0..2)
            .map(|i| {
                std::env::temp_dir().join(format!(
                    "bw-ipc-server-ids-test-{}-{i}.sock",
                    std::process::id()
                ))
            })
            .collect();
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server = Server::start(paths.clone(), server_send).expect("server start");

        // One client per path, kept alive until the assertions are done.
        let mut streams = Vec::new();
        for path in &paths {
            let name = path
                .as_os_str()
                .to_fs_name::<GenericFilePath>()
                .expect("name");
            let stream = Stream::connect(name).await.expect("connect");
            let mut stream = crate::ipc::internal_ipc_codec(stream);
            stream
                .send(Bytes::from_static(r#"{"clientType":"unknown"}"#.as_bytes()))
                .await
                .expect("send");
            streams.push(stream);
        }

        let first = server_recv.recv().await.expect("first connected");
        let second = server_recv.recv().await.expect("second connected");
        assert_ne!(first.client_id, second.client_id);

        server.stop();
        for path in paths {
            let _ = std::fs::remove_file(path);
        }
    }

    /// Asserts that the server closed the connection instead of sending anything. Closing a
    /// socket with the client's announcement still unread makes Linux reset the connection, so
    /// the client may see an error rather than the end of the stream.
    fn assert_disconnected(next: Option<Result<bytes::BytesMut, std::io::Error>>) {
        assert!(
            !matches!(next, Some(Ok(_))),
            "the server sent a frame: {next:?}"
        );
    }

    /// Connects to `path` and announces as the autofill provider, as a well-behaved client would.
    async fn connect_and_announce(
        path: &std::path::Path,
    ) -> tokio_util::codec::Framed<Stream, tokio_util::codec::LengthDelimitedCodec> {
        let name = path
            .as_os_str()
            .to_fs_name::<GenericFilePath>()
            .expect("name");
        let stream = Stream::connect(name).await.expect("connect");
        let mut stream = crate::ipc::internal_ipc_codec(stream);
        stream
            .send(Bytes::from_static(
                r#"{"clientType":"autofill"}"#.as_bytes(),
            ))
            .await
            .expect("send");
        stream
    }

    #[tokio::test]
    async fn drops_a_client_that_fails_the_peer_check() {
        let path = std::env::temp_dir().join(format!(
            "bw-ipc-server-peer-rejects-test-{}.sock",
            std::process::id()
        ));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server =
            Server::start_with_peer_check(vec![path.clone()], server_send, Arc::new(|_| false))
                .expect("server start");

        let mut stream = connect_and_announce(&path).await;

        // The server closes the connection without reporting the client.
        assert_disconnected(stream.next().await);
        assert!(server_recv.try_recv().is_err());

        server.stop();
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn drops_a_client_whose_peer_check_panics() {
        let path = std::env::temp_dir().join(format!(
            "bw-ipc-server-peer-panics-test-{}.sock",
            std::process::id()
        ));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server = Server::start_with_peer_check(
            vec![path.clone()],
            server_send,
            Arc::new(|_| panic!("peer check failed")),
        )
        .expect("server start");

        let mut stream = connect_and_announce(&path).await;

        // A check that does not complete is treated as a rejection.
        assert_disconnected(stream.next().await);
        assert!(server_recv.try_recv().is_err());

        server.stop();
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn serves_a_client_that_passes_the_peer_check() {
        let path = std::env::temp_dir().join(format!(
            "bw-ipc-server-peer-accepts-test-{}.sock",
            std::process::id()
        ));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server =
            Server::start_with_peer_check(vec![path.clone()], server_send, Arc::new(|_| true))
                .expect("server start");

        let _stream = connect_and_announce(&path).await;

        let message = server_recv.recv().await.expect("connected");
        assert!(matches!(message.kind, MessageType::Connected));

        server.stop();
        let _ = std::fs::remove_file(path);
    }

    #[tokio::test]
    async fn send_to_reaches_only_the_addressed_client() {
        let path = std::env::temp_dir().join(format!(
            "bw-ipc-server-send-to-test-{}.sock",
            std::process::id()
        ));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        let server = Server::start(vec![path.clone()], server_send).expect("server start");

        let connect = || async {
            let name = path
                .as_os_str()
                .to_fs_name::<GenericFilePath>()
                .expect("name");
            let stream = Stream::connect(name).await.expect("connect");
            let mut stream = crate::ipc::internal_ipc_codec(stream);
            stream
                .send(Bytes::from_static(
                    r#"{"clientType":"autofill"}"#.as_bytes(),
                ))
                .await
                .expect("send");
            stream
        };

        // Each client is registered for targeted messages before its `Connected` is reported, so
        // waiting for it guarantees `send_to` can reach the client.
        let mut addressed = connect().await;
        let addressed_id = server_recv.recv().await.expect("connected").client_id;
        let mut other = connect().await;
        let other_id = server_recv.recv().await.expect("connected").client_id;

        server
            .send_to(addressed_id, "for addressed".to_owned())
            .expect("send_to addressed");
        server
            .send_to(other_id, "for other".to_owned())
            .expect("send_to other");

        // Each client reads only the message addressed to it.
        let frame = addressed.next().await.expect("frame").expect("bytes");
        assert_eq!(&frame[..], b"for addressed");
        let frame = other.next().await.expect("frame").expect("bytes");
        assert_eq!(&frame[..], b"for other");

        server.stop();
        let _ = std::fs::remove_file(path);
    }
}

#[cfg(all(test, windows))]
mod windows_tests {
    use futures::SinkExt;
    use interprocess::local_socket::{tokio::Stream, GenericFilePath, ToFsName};

    use super::*;

    #[tokio::test]
    async fn the_current_user_can_connect_to_a_restricted_pipe() {
        let path = PathBuf::from(format!(
            r"\\.\pipe\bw-ipc-server-restricted-test-{}",
            std::process::id()
        ));
        let (server_send, mut server_recv) = mpsc::channel(MESSAGE_CHANNEL_BUFFER);
        // A peer check makes the server restrict its pipe to the current user.
        let server =
            Server::start_with_peer_check(vec![path.clone()], server_send, Arc::new(|_| true))
                .expect("server start");

        let name = path
            .as_os_str()
            .to_fs_name::<GenericFilePath>()
            .expect("name");
        let stream = Stream::connect(name).await.expect("connect");
        let mut stream = crate::ipc::internal_ipc_codec(stream);
        stream
            .send(Bytes::from_static(
                r#"{"clientType":"autofill"}"#.as_bytes(),
            ))
            .await
            .expect("send");

        let message = server_recv.recv().await.expect("connected");
        assert!(matches!(message.kind, MessageType::Connected));

        server.stop();
    }
}
