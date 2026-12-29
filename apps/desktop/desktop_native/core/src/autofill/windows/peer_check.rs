//! Restricts the autofill IPC server to this app's own passkey plugin, on Windows.
//!
//! The passkey plugin is a COM server registered in this app's Appx package, so a client must run
//! from the same package and be the plugin's executable. The package is identified by its package
//! family name, read from the client process found through the named pipe.
//!
//! This keeps other packaged apps from talking to the server. It cannot stop code that runs as the
//! same user from starting a process with this package's identity; the executable check narrows
//! that to the plugin's own executable.

use std::{
    os::windows::io::{AsHandle, AsRawHandle},
    path::PathBuf,
    sync::Arc,
};

use anyhow::{anyhow, bail, Context, Result};
use interprocess::local_socket::tokio::Stream as LocalSocketStream;
use tracing::{error, info, warn};
use windows::{
    core::PWSTR,
    Win32::{
        Foundation::{
            APPMODEL_ERROR_NO_PACKAGE, ERROR_INSUFFICIENT_BUFFER, ERROR_SUCCESS, HANDLE,
            WAIT_TIMEOUT, WIN32_ERROR,
        },
        Storage::Packaging::Appx::{GetCurrentPackageFamilyName, GetPackageFamilyName},
        System::{
            Pipes::GetNamedPipeClientProcessId,
            Threading::{
                WaitForSingleObject, PROCESS_QUERY_LIMITED_INFORMATION, PROCESS_SYNCHRONIZE,
            },
        },
    },
};

use crate::{
    ipc::server::PeerCheck,
    process_isolation::{CreationTime, ImagePath, Pid, Process},
};

/// The passkey plugin's executable, next to the app's own in the package.
/// See `custom-appx-extensions.*.xml` and `electron-builder*.json`.
const PLUGIN_EXECUTABLE: &str = "bitwarden_plugin_authenticator.exe";

/// The passkey plugin a client must be.
struct ExpectedPlugin {
    /// This app's package family name.
    package_family_name: String,
    /// The plugin's executable, for logging.
    path: PathBuf,
    /// The plugin's executable, for comparing with a client's.
    image: ImagePath,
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
    let image = ImagePath::from(path.as_path());

    Ok(ExpectedPlugin {
        package_family_name,
        path,
        image,
    })
}

/// Checks that the process on the other end of `stream` is the `expected` passkey plugin: it runs
/// from this app's package, from the plugin's executable.
fn check_peer(stream: &LocalSocketStream, expected: &ExpectedPlugin) -> Result<()> {
    let LocalSocketStream::NamedPipe(pipe) = stream;

    // Taken before the client process is looked up, so a process that started after this cannot
    // pass for the client.
    let accepted_at = CreationTime::now();
    let mut pid = 0_u32;
    // SAFETY: The pipe handle is valid while `pipe` is borrowed, and `pid` is a valid out
    // pointer.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getnamedpipeclientprocessid
    unsafe { GetNamedPipeClientProcessId(HANDLE(pipe.as_handle().as_raw_handle()), &raw mut pid) }
        .context("Could not read the client's process ID")?;
    let process = Process::open(
        Pid::from(pid),
        PROCESS_QUERY_LIMITED_INFORMATION | PROCESS_SYNCHRONIZE,
    )
    .context("Could not open the client process")?;

    // The process ID is only the client's while the client runs: once it exits, Windows may give
    // the ID to a new process. A process that is still running and started before the connection
    // was accepted is the one that connected.
    // SAFETY: The handle is valid while `process` lives and was opened with SYNCHRONIZE.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/synchapi/nf-synchapi-waitforsingleobject
    if unsafe { WaitForSingleObject(process.handle(), 0) } != WAIT_TIMEOUT {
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
    let package_family_name = package_family_name(|len, buf| unsafe {
        GetPackageFamilyName(process.handle(), len, buf)
    })?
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
        .ok_or_else(|| anyhow!("Could not read the client's executable"))?;
    if image != expected.image {
        bail!(
            "The client is not the passkey plugin's executable, {}",
            expected.path.display()
        );
    }
    Ok(())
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
        let created = Process::current().creation_time().expect("creation time");

        assert!(CreationTime::now() > created);
    }

    #[tokio::test]
    async fn rejects_a_client_that_is_not_packaged() {
        let (server_end, _client_end) = connection_from_self("unpackaged").await;
        let path = std::env::current_exe().expect("test executable");
        let expected = ExpectedPlugin {
            package_family_name: "Bitwarden.Test_0123456789abc".to_owned(),
            image: ImagePath::from(path.as_path()),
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
