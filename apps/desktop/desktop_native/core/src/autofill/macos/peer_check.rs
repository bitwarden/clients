//! Restricts the autofill IPC server to this app's own autofill extension, on macOS.
//!
//! The extension's code requirement is read once, from the copy bundled with the running app, and
//! each client is checked against it by the code signature of the process on the other end of the
//! socket.

use std::{
    os::fd::{AsFd, AsRawFd, BorrowedFd},
    path::{Path, PathBuf},
    sync::Arc,
};

use anyhow::{anyhow, Context, Result};
use core_foundation::{
    base::{OSStatus, TCFType},
    data::CFData,
    string::{CFString, CFStringRef},
    url::CFURL,
};
use interprocess::local_socket::tokio::Stream as LocalSocketStream;
use security_framework::os::macos::code_signing::{
    Flags, GuestAttributes, SecCode, SecRequirement, SecStaticCode,
};
use security_framework_sys::{
    base::errSecSuccess,
    code_signing::{SecRequirementRef, SecStaticCodeRef},
};
use tracing::{error, info, warn};

use crate::ipc::server::PeerCheck;

/// Where the autofill extension sits inside the app bundle, as electron-builder packages it.
const EXTENSION_PATH: &str = "Contents/PlugIns/autofill-extension.appex";

#[link(name = "Security", kind = "framework")]
extern "C" {
    fn SecCodeCopyDesignatedRequirement(
        code: SecStaticCodeRef,
        flags: u32,
        requirement: *mut SecRequirementRef,
    ) -> OSStatus;
    fn SecRequirementCopyString(
        requirement: SecRequirementRef,
        flags: u32,
        text: *mut CFStringRef,
    ) -> OSStatus;
}

/// A [`PeerCheck`] that accepts only this app's own autofill extension.
///
/// If the bundled extension's requirement cannot be read, a release build accepts no client at
/// all. A debug build, such as one run from `npm start` with no extension bundled, accepts every
/// client instead, so that local development keeps working.
pub fn autofill_extension_peer_check() -> PeerCheck {
    match bundled_extension_path().and_then(|path| designated_requirement(&path)) {
        Ok(requirement) => {
            info!(%requirement, "Autofill IPC clients must satisfy the autofill extension's requirement");
            Arc::new(move |stream| match check_peer(stream, &requirement) {
                Ok(()) => true,
                Err(error) => {
                    warn!("Autofill IPC client is not the autofill extension: {error:#}");
                    false
                }
            })
        }
        Err(error) if cfg!(debug_assertions) => {
            warn!(
                "Accepting any autofill IPC client in this debug build, as the autofill \
                 extension's requirement could not be read: {error:#}"
            );
            Arc::new(|_| true)
        }
        Err(error) => {
            error!(
                "Rejecting every autofill IPC client, as the autofill extension's requirement \
                 could not be read: {error:#}"
            );
            Arc::new(|_| false)
        }
    }
}

/// The autofill extension inside the bundle of the running app.
fn bundled_extension_path() -> Result<PathBuf> {
    let executable = std::env::current_exe()?.canonicalize()?;
    let app = executable
        .ancestors()
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))
        .ok_or_else(|| anyhow!("This process is not inside an app bundle"))?;
    Ok(app.join(EXTENSION_PATH))
}

/// The designated requirement of the signed code at `path`, in its text form.
///
/// The designated requirement is the one Apple's signing tools derive from how the code was
/// signed, which only that code and its later versions satisfy. The extension ships inside this
/// app's bundle, which this app's own signature seals, so the requirement read from it is as
/// trustworthy as the app itself.
///
/// The text form is kept rather than the requirement object, which cannot be shared between
/// threads. It is also what gets logged.
fn designated_requirement(path: &Path) -> Result<String> {
    let url = CFURL::from_path(path, true)
        .ok_or_else(|| anyhow!("Could not form a URL for {}", path.display()))?;
    let code = SecStaticCode::from_path(&url, Flags::NONE)
        .with_context(|| format!("Could not read the signed code at {}", path.display()))?;

    let mut requirement: SecRequirementRef = std::ptr::null_mut();
    // SAFETY: `code` is a live static code object, and `requirement` is a valid out-pointer.
    let status = unsafe {
        SecCodeCopyDesignatedRequirement(
            code.as_concrete_TypeRef(),
            Flags::NONE.bits(),
            &raw mut requirement,
        )
    };
    if status != errSecSuccess || requirement.is_null() {
        return Err(security_framework::base::Error::from_code(status))
            .context("Could not read the designated requirement");
    }
    // SAFETY: The returned requirement follows the create rule, so ownership is transferred.
    let requirement = unsafe { SecRequirement::wrap_under_create_rule(requirement) };

    let mut text: CFStringRef = std::ptr::null();
    // SAFETY: `requirement` is a live requirement object, and `text` is a valid out-pointer.
    let status = unsafe {
        SecRequirementCopyString(
            requirement.as_concrete_TypeRef(),
            Flags::NONE.bits(),
            &raw mut text,
        )
    };
    if status != errSecSuccess || text.is_null() {
        return Err(security_framework::base::Error::from_code(status))
            .context("Could not read the designated requirement's text");
    }
    // SAFETY: The returned string follows the create rule, so ownership is transferred.
    Ok(unsafe { CFString::wrap_under_create_rule(text) }.to_string())
}

/// Checks the process on the other end of `stream` against the requirement in `requirement`.
fn check_peer(stream: &LocalSocketStream, requirement: &str) -> Result<()> {
    let requirement: SecRequirement = requirement
        .parse()
        .context("Could not parse the requirement")?;

    let LocalSocketStream::UdSocket(stream) = stream;

    // The audit token, unlike the pid, cannot be reused by another process.
    let audit_token =
        peer_audit_token(stream.as_fd()).context("Could not read the client's audit token")?;
    let mut attributes = GuestAttributes::new();
    attributes.set_audit_token(audit_token.as_concrete_TypeRef());

    let code = SecCode::copy_guest_with_attribues(None, &attributes, Flags::NONE)
        .context("Could not look up the client's code")?;
    code.check_validity(Flags::NONE, &requirement)
        .context("The client does not satisfy the requirement")?;
    Ok(())
}

/// The audit token of the process that connected the Unix socket `fd`.
fn peer_audit_token(fd: BorrowedFd<'_>) -> std::io::Result<CFData> {
    // `audit_token_t` is eight 32-bit words.
    let mut token = [0_u32; 8];
    let mut len = std::mem::size_of_val(&token) as libc::socklen_t;
    // SAFETY: `token` is a writable buffer of `len` bytes that outlives the call, and `fd` is a
    // live socket for the duration of the borrow.
    let result = unsafe {
        libc::getsockopt(
            fd.as_raw_fd(),
            libc::SOL_LOCAL,
            libc::LOCAL_PEERTOKEN,
            token.as_mut_ptr().cast(),
            &raw mut len,
        )
    };
    if result != 0 {
        return Err(std::io::Error::last_os_error());
    }
    if len as usize != std::mem::size_of_val(&token) {
        return Err(std::io::Error::other("Unexpected audit token size"));
    }

    let bytes: Vec<u8> = token.iter().flat_map(|word| word.to_ne_bytes()).collect();
    Ok(CFData::from_buffer(&bytes))
}

#[cfg(test)]
mod tests {
    use interprocess::local_socket::{
        tokio::prelude::*, GenericFilePath, ListenerOptions, ToFsName,
    };

    use super::*;

    /// errSecCSReqFailed: the client's signature was read, and does not satisfy the requirement.
    const REQUIREMENT_FAILED: i32 = -67050;

    /// Accepts a connection from this test process, returning both ends of it.
    async fn connection_from_self(test: &str) -> (LocalSocketStream, LocalSocketStream) {
        let path = std::env::temp_dir().join(format!(
            "bw-autofill-peer-{test}-{}.sock",
            std::process::id()
        ));
        let _ = std::fs::remove_file(&path);
        let name = path
            .as_os_str()
            .to_fs_name::<GenericFilePath>()
            .expect("name");
        let listener = ListenerOptions::new()
            .name(name.clone())
            .create_tokio()
            .expect("listen");

        let (accepted, connected) =
            tokio::join!(listener.accept(), LocalSocketStream::connect(name));
        let _ = std::fs::remove_file(&path);
        (accepted.expect("accept"), connected.expect("connect"))
    }

    #[tokio::test]
    async fn accepts_a_client_that_satisfies_the_requirement() {
        let (server_end, _client_end) = connection_from_self("accepts").await;

        assert!(check_peer(&server_end, "always").is_ok());
    }

    #[tokio::test]
    async fn rejects_a_client_that_does_not_satisfy_the_requirement() {
        let (server_end, _client_end) = connection_from_self("rejects").await;
        // Any signed bundle will do, as the test process is not it.
        let requirement = designated_requirement(Path::new("/System/Applications/Calculator.app"))
            .expect("requirement");

        let error = check_peer(&server_end, &requirement).expect_err("rejected");
        let error = error
            .downcast_ref::<security_framework::base::Error>()
            .expect("code signing error");
        assert_eq!(error.code(), REQUIREMENT_FAILED);
    }

    #[test]
    fn reads_the_requirement_of_signed_code_as_text() {
        let requirement = designated_requirement(Path::new("/System/Applications/Calculator.app"))
            .expect("requirement");

        assert!(
            requirement.contains("com.apple.calculator"),
            "{requirement}"
        );
    }
}
