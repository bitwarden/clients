//! Unix socket transport: owner-only, never steals a live socket, drops other users' peers.

use std::{
    fs,
    os::unix::fs::{FileTypeExt, MetadataExt, PermissionsExt},
    path::{Path, PathBuf},
};

use anyhow::{anyhow, bail, Result};
use tokio::net::UnixStream;
use tracing::{info, warn};

use super::{Connection, Listener};
use crate::requester::Peer;

const ENV_SOCKET_PATH: &str = "BITWARDEN_ACCESS_SOCK";
const FLATPAK_DATA_DIR: &str = ".var/app/com.bitwarden.desktop/data";
const SOCKFILE_NAME: &str = ".bitwarden-access.sock";
const SOCKET_MODE: u32 = 0o600;

/// Under `~`, where a sandboxed app's `$HOME` (or Flatpak's writable dir) puts the socket.
#[cfg(target_os = "macos")]
const SANDBOXED_HOMES: &[&str] = &["Library/Containers/com.bitwarden.desktop/Data"];
#[cfg(not(target_os = "macos"))]
const SANDBOXED_HOMES: &[&str] = &[FLATPAK_DATA_DIR, "snap/bitwarden/current"];

pub(crate) struct UnixListener {
    inner: tokio::net::UnixListener,
    path: PathBuf,
    inode: u64,
}

impl UnixListener {
    pub(crate) fn new() -> Result<Self> {
        let path = socket_path()?;
        remove_stale_socket(&path)?;

        // Before the chmod other users may connect, but accept() drops them.
        let inner = tokio::net::UnixListener::bind(&path)
            .map_err(|e| anyhow!("Unable to bind {}: {e}", path.display()))?;
        fs::set_permissions(&path, fs::Permissions::from_mode(SOCKET_MODE))?;
        let inode = fs::metadata(&path)?.ino();
        info!(socket_path = %path.display(), "agent socket ready");

        Ok(Self { inner, path, inode })
    }
}

impl Drop for UnixListener {
    fn drop(&mut self) {
        // Only remove the file if it is still ours, not a newer instance's.
        if fs::metadata(&self.path).is_ok_and(|m| m.ino() == self.inode) {
            let _ = fs::remove_file(&self.path);
        }
    }
}

#[async_trait::async_trait]
impl Listener for UnixListener {
    type Stream = UnixStream;

    async fn accept(&mut self) -> Result<Connection<Self::Stream>> {
        loop {
            let (stream, _addr) = self.inner.accept().await?;
            let cred = match stream.peer_cred() {
                Ok(cred) => cred,
                Err(error) => {
                    warn!(%error, "dropping a peer without credentials");
                    continue;
                }
            };
            // SAFETY: geteuid has no preconditions.
            if cred.uid() != unsafe { libc::geteuid() } {
                warn!(uid = cred.uid(), "dropping a peer owned by another user");
                continue;
            }

            let peer = cred
                .pid()
                .and_then(|pid| u32::try_from(pid).ok())
                .map(|pid| peer_for(&stream, pid));
            return Ok(Connection { stream, peer });
        }
    }
}

#[cfg(target_os = "macos")]
fn peer_for(stream: &UnixStream, pid: u32) -> Peer {
    use std::os::fd::AsRawFd;

    let mut token = [0u8; 32];
    let mut len = token.len() as libc::socklen_t;
    // SAFETY: `token` is the 32 bytes of `audit_token_t` the call is told it may write.
    let status = unsafe {
        libc::getsockopt(
            stream.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &raw mut len,
        )
    };
    let audit_token = (status == 0 && len as usize == token.len()).then_some(token);
    if audit_token.is_none() {
        warn!(pid, "could not read the peer's audit token");
    }
    Peer {
        audit_token,
        ..Peer::new(pid)
    }
}

#[cfg(not(target_os = "macos"))]
fn peer_for(_stream: &UnixStream, pid: u32) -> Peer {
    Peer::new(pid)
}

/// Where this process binds: `$HOME` is the sandbox's own under Snap and the App Store.
pub(crate) fn socket_path() -> Result<PathBuf> {
    if let Some(path) = override_path()? {
        return Ok(path);
    }

    let mut home = home()?;
    if std::env::var("container").as_deref() == Ok("flatpak") {
        home = home.join(FLATPAK_DATA_DIR);
    }
    Ok(home.join(SOCKFILE_NAME))
}

/// Where a client outside any sandbox looks, in order.
pub fn socket_paths() -> Result<Vec<PathBuf>> {
    if let Some(path) = override_path()? {
        return Ok(vec![path]);
    }

    let home = home()?;
    let sandboxed = SANDBOXED_HOMES.iter().map(|dir| home.join(dir));
    Ok(std::iter::once(home.clone())
        .chain(sandboxed)
        .map(|dir| dir.join(SOCKFILE_NAME))
        .collect())
}

/// Only unpackaged (debug) builds honour the override, so a release build cannot be pointed at
/// another socket through its environment.
#[cfg(debug_assertions)]
fn override_path() -> Result<Option<PathBuf>> {
    let Ok(path) = std::env::var(ENV_SOCKET_PATH) else {
        return Ok(None);
    };
    let path = PathBuf::from(path);
    check_parent_dir(&path)?;
    Ok(Some(path))
}

#[cfg(not(debug_assertions))]
fn override_path() -> Result<Option<PathBuf>> {
    Ok(None)
}

/// The directory must belong to this user (or root) and not be writable by others, unless it is
/// sticky like `/tmp`, so nobody else can swap the socket or plant one in its place.
#[cfg(debug_assertions)]
fn check_parent_dir(path: &Path) -> Result<()> {
    const STICKY: u32 = 0o1000;
    const GROUP_OTHER_WRITE: u32 = 0o022;

    let parent = match path.parent() {
        Some(p) if !p.as_os_str().is_empty() => p,
        _ => Path::new("."),
    };
    let metadata = fs::metadata(parent)
        .map_err(|e| anyhow!("Unable to inspect {}: {e}", parent.display()))?;
    // SAFETY: geteuid has no preconditions.
    let euid = unsafe { libc::geteuid() };
    if metadata.uid() != euid && metadata.uid() != 0 {
        bail!("{} is owned by another user", parent.display());
    }
    let mode = metadata.mode();
    if mode & GROUP_OTHER_WRITE != 0 && mode & STICKY == 0 {
        bail!("{} is writable by other users", parent.display());
    }
    Ok(())
}

fn home() -> Result<PathBuf> {
    let Ok(Some(home)) = homedir::my_home() else {
        bail!("Could not determine home directory");
    };
    Ok(home)
}

fn remove_stale_socket(path: &Path) -> Result<()> {
    let Ok(metadata) = fs::symlink_metadata(path) else {
        return Ok(());
    };
    if !metadata.file_type().is_socket() {
        bail!("{} exists and is not a socket", path.display());
    }
    if std::os::unix::net::UnixStream::connect(path).is_ok() {
        bail!("Another process is serving {}", path.display());
    }
    fs::remove_file(path)
        .map_err(|e| anyhow!("Error removing stale socket {}: {e}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_path(name: &str) -> PathBuf {
        std::env::temp_dir().join(format!("bw-access-{name}-{}.sock", std::process::id()))
    }

    #[test]
    #[serial_test::serial]
    fn test_default_socket_path_is_in_home() {
        let path = socket_path().unwrap();

        assert_eq!(
            path,
            PathBuf::from(std::env::var("HOME").unwrap()).join(SOCKFILE_NAME)
        );
    }

    #[test]
    #[serial_test::serial]
    fn test_env_var_overrides_socket_path() {
        // SAFETY: tests touching env vars are serialized via #[serial].
        unsafe { std::env::set_var(ENV_SOCKET_PATH, "/tmp/custom.sock") };
        let (path, paths) = (socket_path().unwrap(), socket_paths().unwrap());
        unsafe { std::env::remove_var(ENV_SOCKET_PATH) };

        assert_eq!(path, PathBuf::from("/tmp/custom.sock"));
        assert_eq!(paths, [path]);
    }

    #[test]
    fn test_parent_dir_must_not_be_writable_by_others() {
        let dir = std::env::temp_dir().join(format!("bw-access-dir-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let socket = dir.join("a.sock");

        fs::set_permissions(&dir, fs::Permissions::from_mode(0o700)).unwrap();
        assert!(check_parent_dir(&socket).is_ok());
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o777)).unwrap();
        assert!(check_parent_dir(&socket).is_err());
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o1777)).unwrap();
        assert!(check_parent_dir(&socket).is_ok());
        fs::remove_dir(&dir).unwrap();
    }

    #[test]
    #[serial_test::serial]
    fn test_clients_also_look_in_sandboxed_homes() {
        let paths = socket_paths().unwrap();

        assert_eq!(paths[0], socket_path().unwrap());
        assert_eq!(paths.len(), 1 + SANDBOXED_HOMES.len());
        assert!(paths.iter().all(|p| p.ends_with(SOCKFILE_NAME)));
    }

    #[test]
    fn test_refuses_to_remove_a_file_that_is_not_a_socket() {
        let path = temp_path("file");
        fs::write(&path, "keep").unwrap();

        assert!(remove_stale_socket(&path).is_err());
        assert!(path.exists());
        fs::remove_file(&path).unwrap();
    }

    #[test]
    fn test_removes_a_dead_socket_but_refuses_a_live_one() {
        let dead = temp_path("dead");
        drop(std::os::unix::net::UnixListener::bind(&dead).unwrap());
        remove_stale_socket(&dead).unwrap();
        assert!(!dead.exists());

        let live = temp_path("live");
        let _listener = std::os::unix::net::UnixListener::bind(&live).unwrap();
        assert!(remove_stale_socket(&live).is_err());
        assert!(live.exists());
        fs::remove_file(&live).unwrap();
    }

    #[tokio::test]
    #[serial_test::serial]
    async fn test_binds_owner_only_and_cleans_up() {
        let path = temp_path("bind");
        // SAFETY: tests touching env vars are serialized via #[serial].
        unsafe { std::env::set_var(ENV_SOCKET_PATH, &path) };
        let listener = UnixListener::new().unwrap();
        unsafe { std::env::remove_var(ENV_SOCKET_PATH) };

        assert_eq!(
            fs::metadata(&path).unwrap().permissions().mode() & 0o777,
            SOCKET_MODE
        );
        drop(listener);
        assert!(!path.exists());
    }

    #[cfg(target_os = "macos")]
    #[tokio::test]
    #[serial_test::serial]
    async fn test_a_peer_that_execs_after_connecting_is_unknown() {
        use crate::requester;

        let path = temp_path("exec");
        // SAFETY: tests touching env vars are serialized via #[serial].
        unsafe { std::env::set_var(ENV_SOCKET_PATH, &path) };
        let mut listener = UnixListener::new().unwrap();
        unsafe { std::env::remove_var(ENV_SOCKET_PATH) };

        // Keeps the socket across the exec, so the pid stays connected but the image changes.
        let script = r#"$^F = 255; use Socket; socket(S, PF_UNIX, SOCK_STREAM, 0);
            connect(S, sockaddr_un($ARGV[0])) or die; sleep 1; exec "/bin/sleep", "5";"#;
        let mut child = std::process::Command::new("/usr/bin/perl")
            .args(["-e", script])
            .arg(&path)
            .spawn()
            .expect("spawn perl");

        let connection = listener.accept().await.unwrap();
        let peer = connection.peer.expect("peer");
        assert_eq!(peer.pid, child.id());
        assert!(peer.audit_token.is_some());
        let pinned = requester::pin(peer).expect("pinned at accept");
        let before = requester::resolve(&pinned);
        assert_eq!(
            before.chain.first().map(|hop| hop.name.as_str()),
            Some("perl")
        );
        std::thread::sleep(std::time::Duration::from_millis(1500));
        let r = requester::resolve(&pinned);
        let _ = child.kill();
        let _ = child.wait();

        assert_eq!(r.app.name, "unknown");
        assert!(r.chain.is_empty());
    }
}
