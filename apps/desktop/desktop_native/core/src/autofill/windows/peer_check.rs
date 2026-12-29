//! Restricts the autofill IPC server to this app's own passkey plugin, on Windows.
//!
//! The passkey plugin is a COM server registered in this app's Appx package, so a client must run
//! from the same package and be the plugin's executable. The package is identified by its package
//! family name, read from the client process found through the named pipe.
//!
//! This keeps other packaged apps from talking to the server.

use std::{
    os::windows::{
        ffi::OsStrExt,
        io::{AsHandle, AsRawHandle},
    },
    path::PathBuf,
    sync::Arc,
    time::{SystemTime, UNIX_EPOCH},
};

use anyhow::{anyhow, bail, Context, Result};
use interprocess::local_socket::tokio::Stream as LocalSocketStream;
use tracing::{error, info, warn};
use windows::{
    core::{Owned, PWSTR},
    Win32::{
        Foundation::{
            APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, FILETIME, HANDLE,
            WAIT_TIMEOUT, WIN32_ERROR,
        },
        Globalization::{CompareStringOrdinal, CSTR_EQUAL},
        Storage::Packaging::Appx::{GetCurrentPackageFamilyName, GetPackageFamilyName},
        System::{
            Pipes::GetNamedPipeClientProcessId,
            Threading::{
                GetProcessTimes, OpenProcess, QueryFullProcessImageNameW, WaitForSingleObject,
                PROCESS_NAME_WIN32, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
    },
};

use crate::ipc::server::PeerCheck;

/// The passkey plugin's executable, next to the app's own in the package.
/// See `custom-appx-extensions.*.xml` and `electron-builder*.json`.
const PLUGIN_EXECUTABLE: &str = "bitwarden_plugin_authenticator.exe";

/// The passkey plugin a client must be.
struct ExpectedPlugin {
    /// This app's package family name.
    package_family_name: String,
    /// The plugin's executable.
    path: PathBuf,
}

/// A [`PeerCheck`] that accepts only this app's own passkey plugin.
///
/// If this app is not running from an Appx package, no passkey plugin can be registered, so a
/// release build accepts no client at all. A debug build accepts every client instead, so that
/// local development keeps working.
pub fn autofill_extension_peer_check() -> PeerCheck {
    match expected_plugin() {
        Ok(expected) => {
            info!(
                package_family_name = %expected.package_family_name,
                path = %expected.path.display(),
                "Autofill IPC clients must be the packaged passkey plugin"
            );
            Arc::new(move |stream| match check_peer(stream, &expected) {
                Ok(()) => true,
                Err(error) => {
                    warn!("Autofill IPC client is not the passkey plugin: {error:#}");
                    false
                }
            })
        }
        Err(error) if cfg!(debug_assertions) => {
            warn!(
                "Accepting any autofill IPC client in this debug build, as the passkey plugin \
                 could not be identified: {error:#}"
            );
            Arc::new(|_| true)
        }
        Err(error) => {
            error!(
                "Rejecting every autofill IPC client, as the passkey plugin could not be \
                 identified: {error:#}"
            );
            Arc::new(|_| false)
        }
    }
}

/// The passkey plugin packaged with the running app.
fn expected_plugin() -> Result<ExpectedPlugin> {
    // SAFETY: The closure is only called by `package_family_name`, with a valid length pointer
    // and either no buffer or one of that length.
    let package_family_name =
        package_family_name(|len, buf| unsafe { GetCurrentPackageFamilyName(len, buf) })?
            .ok_or_else(|| {
                anyhow!("This app is not running from an Appx package, so it has no passkey plugin")
            })?;

    let executable = std::env::current_exe().context("Could not find this app's executable")?;
    let path = executable
        .parent()
        .ok_or_else(|| anyhow!("This app's executable has no parent directory"))?
        .join(PLUGIN_EXECUTABLE);

    Ok(ExpectedPlugin {
        package_family_name,
        path,
    })
}

/// Checks that the process on the other end of `stream` is the `expected` passkey plugin: it runs
/// from this app's package, from the plugin's executable.
fn check_peer(stream: &LocalSocketStream, expected: &ExpectedPlugin) -> Result<()> {
    let LocalSocketStream::NamedPipe(pipe) = stream;

    // Taken before the client process is looked up, so a process that started after this cannot
    // pass for the client.
    let accepted_at = filetime_now();
    let mut pid = 0_u32;
    // SAFETY: The pipe handle is valid while `pipe` is borrowed, and `pid` is a valid out
    // pointer.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid
    unsafe { GetNamedPipeClientProcessId(HANDLE(pipe.as_handle().as_raw_handle()), &raw mut pid) }
        .context("Could not read the client's process ID")?;
    let process = ClientProcess::open(pid).context("Could not open the client process")?;

    // The process ID is only the client's while the client runs: once it exits, Windows may give
    // the ID to a new process. A process that is still running and started before the connection
    // was accepted is the one that connected.
    // SAFETY: The handle is valid while `process` lives and was opened with SYNCHRONIZE.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/synchapi/nf-synchapi-waitforsingleobject
    if unsafe { WaitForSingleObject(*process.0, 0) } != WAIT_TIMEOUT {
        bail!("The client process has exited");
    }
    let created = process
        .creation_time()
        .context("Could not read when the client process started")?;
    if created > accepted_at {
        bail!("The client process started after the connection was accepted");
    }

    // SAFETY: The closure is only called by `package_family_name`, with a valid length pointer
    // and either no buffer or one of that length. The handle is valid while `process` lives and
    // was opened with PROCESS_QUERY_LIMITED_INFORMATION.
    let package_family_name =
        package_family_name(|len, buf| unsafe { GetPackageFamilyName(*process.0, len, buf) })?
            .ok_or_else(|| anyhow!("The client is not running from an Appx package"))?;
    // Package family names are ASCII and compare case-insensitively.
    if !package_family_name.eq_ignore_ascii_case(&expected.package_family_name) {
        bail!(
            "The client runs from package {package_family_name}, not {}",
            expected.package_family_name
        );
    }

    let image = process
        .image_path()
        .context("Could not read the client's executable")?;
    if !same_path(&image, &path_to_wide(&expected.path)) {
        bail!(
            "The client is not the passkey plugin's executable, {}",
            expected.path.display()
        );
    }
    Ok(())
}

/// A client process, held open so its process ID cannot be reused while it is checked.
struct ClientProcess(Owned<HANDLE>);

impl ClientProcess {
    /// Opens the process with `pid`, with just enough access to check it.
    fn open(pid: u32) -> windows::core::Result<Self> {
        // SAFETY: Plain FFI call with by-value arguments.
        // Ref: https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-openprocess
        let raw = unsafe {
            OpenProcess(
                PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
                false,
                pid,
            )?
        };
        // SAFETY: `raw` is a fresh handle owned by nobody else; `Owned` closes it on drop.
        Ok(Self(unsafe { Owned::new(raw) }))
    }

    /// When the process started, in FILETIME ticks.
    fn creation_time(&self) -> windows::core::Result<u64> {
        let mut created = FILETIME::default();
        let mut unused = [FILETIME::default(); 3];
        let [exited, kernel, user] = &mut unused;
        // SAFETY: All four out pointers are valid, distinct FILETIMEs, and the handle has
        // PROCESS_QUERY_LIMITED_INFORMATION.
        // Ref: https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-getprocesstimes
        unsafe { GetProcessTimes(*self.0, &raw mut created, exited, kernel, user)? };
        Ok(filetime_ticks(created))
    }

    /// The process's executable, in UTF-16.
    fn image_path(&self) -> windows::core::Result<Vec<u16>> {
        // Longest Windows path, in UTF-16 units, including the terminator.
        const MAX_LONG_PATH: u32 = 32_768;
        let mut buf = vec![0_u16; MAX_LONG_PATH as usize];
        let mut len = MAX_LONG_PATH;
        // SAFETY: `buf` is writable for `len` UTF-16 units, and the handle has
        // PROCESS_QUERY_LIMITED_INFORMATION.
        // Ref: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-queryfullprocessimagenamew
        unsafe {
            QueryFullProcessImageNameW(
                *self.0,
                PROCESS_NAME_WIN32,
                PWSTR(buf.as_mut_ptr()),
                &raw mut len,
            )?
        };
        buf.truncate(len as usize);
        Ok(buf)
    }
}

/// FILETIME ticks (100 ns since 1601-01-01) in a single number.
fn filetime_ticks(time: FILETIME) -> u64 {
    (u64::from(time.dwHighDateTime) << 32) | u64::from(time.dwLowDateTime)
}

/// The current time, in FILETIME ticks, to compare with a process's creation time.
fn filetime_now() -> u64 {
    /// FILETIME ticks between 1601-01-01, the FILETIME epoch, and the Unix epoch.
    const UNIX_EPOCH_TICKS: u64 = 116_444_736_000_000_000;
    let since_unix = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default();
    let ticks = u64::try_from(since_unix.as_nanos() / 100).unwrap_or(u64::MAX);
    UNIX_EPOCH_TICKS.saturating_add(ticks)
}

/// `path` in UTF-16, as Windows APIs report paths.
fn path_to_wide(path: &std::path::Path) -> Vec<u16> {
    path.as_os_str().encode_wide().collect()
}

/// Whether two paths are the same, ignoring case as Windows does, using the OS uppercase table.
fn same_path(a: &[u16], b: &[u16]) -> bool {
    // SAFETY: Both slices are valid UTF-16 buffers for the duration of the call.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/stringapiset/nf-stringapiset-comparestringordinal
    unsafe { CompareStringOrdinal(a, b, true) == CSTR_EQUAL }
}

/// A package family name, read with `query`, a Win32 function that takes a length and an optional
/// buffer. `None` if the process it asks about is not running from a package.
/// Ref: <https://learn.microsoft.com/en-us/windows/win32/api/appmodel/nf-appmodel-getpackagefamilyname>
fn package_family_name(
    query: impl Fn(*mut u32, Option<PWSTR>) -> WIN32_ERROR,
) -> Result<Option<String>> {
    // The first call, with no buffer, reports the length needed, terminator included.
    let mut len = 0_u32;
    match query(&raw mut len, None) {
        APPMODEL_ERROR_NO_PACKAGE => return Ok(None),
        ERROR_INSUFFICIENT_BUFFER => {}
        status => bail!("Could not read the package family name: {status:?}"),
    }

    let mut buf = vec![0_u16; len as usize];
    let status = query(&raw mut len, Some(PWSTR(buf.as_mut_ptr())));
    if status != ERROR_SUCCESS {
        bail!("Could not read the package family name: {status:?}");
    }
    buf.truncate((len as usize).saturating_sub(1));
    Ok(Some(
        String::from_utf16(&buf).context("The package family name is not valid UTF-16")?,
    ))
}

#[cfg(test)]
mod tests {
    use interprocess::local_socket::{tokio::prelude::*, GenericNamespaced, ListenerOptions};

    use super::*;

    /// Accepts a connection from this test process, returning both ends of it.
    async fn connection_from_self(test: &str) -> (LocalSocketStream, LocalSocketStream) {
        let name = format!("bw-autofill-peer-{test}-{}", std::process::id())
            .to_ns_name::<GenericNamespaced>()
            .expect("name");
        let listener = ListenerOptions::new()
            .name(name.clone())
            .create_tokio()
            .expect("listen");

        let (accepted, connected) =
            tokio::join!(listener.accept(), LocalSocketStream::connect(name));
        (accepted.expect("accept"), connected.expect("connect"))
    }

    #[test]
    fn the_test_process_has_no_package() {
        // SAFETY: As in `expected_plugin`.
        let name = package_family_name(|len, buf| unsafe { GetCurrentPackageFamilyName(len, buf) })
            .expect("query");

        assert_eq!(name, None);
    }

    #[test]
    fn the_current_time_is_after_this_process_started() {
        let created = ClientProcess::open(std::process::id())
            .and_then(|process| process.creation_time())
            .expect("creation time");

        assert!(filetime_now() > created);
    }

    #[test]
    fn paths_compare_without_case() {
        let path = path_to_wide(std::path::Path::new(r"C:\Program Files\App\Plugin.exe"));
        let upper = path_to_wide(std::path::Path::new(r"C:\PROGRAM FILES\APP\PLUGIN.EXE"));
        let other = path_to_wide(std::path::Path::new(r"C:\Program Files\App\Other.exe"));

        assert!(same_path(&path, &upper));
        assert!(!same_path(&path, &other));
    }

    #[tokio::test]
    async fn rejects_a_client_that_is_not_packaged() {
        let (server_end, _client_end) = connection_from_self("unpackaged").await;
        let path = std::env::current_exe().expect("test executable");
        let expected = ExpectedPlugin {
            package_family_name: "Bitwarden.Test_0123456789abc".to_owned(),
            path,
        };

        let error = check_peer(&server_end, &expected).expect_err("rejected");

        assert!(
            error
                .to_string()
                .contains("not running from an Appx package"),
            "{error:#}"
        );
    }
}
