//! Restricts the autofill IPC server to this app's own autofill extension, on macOS.
//!
//! The extension's location and code requirement are read once, from the copy bundled with the
//! running app. Each client is checked against both, using the code signature and on-disk location
//! of the process on the other end of the socket.

use std::{
    mem::MaybeUninit,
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

/// The autofill extension a client must be: where it lives on disk, and the code requirement its
/// signature must satisfy.
struct ExpectedExtension {
    /// Canonical path of the extension bundle.
    path: PathBuf,
    /// The extension's designated requirement, in text form.
    requirement: String,
}

/// A [`PeerCheck`] that accepts only this app's own autofill extension.
///
/// If the bundled extension cannot be read, a release build accepts no client at all. A debug
/// build, such as one run from `npm start` with no extension bundled, accepts every client
/// instead, so that local development keeps working.
pub fn autofill_extension_peer_check() -> PeerCheck {
    match bundled_extension() {
        Ok(expected) => {
            info!(
                path = %expected.path.display(),
                requirement = %expected.requirement,
                "Autofill IPC clients must be the bundled autofill extension"
            );
            Arc::new(move |stream| match check_peer(stream, &expected) {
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
                 extension could not be read: {error:#}"
            );
            Arc::new(|_| true)
        }
        Err(error) => {
            error!(
                "Rejecting every autofill IPC client, as the autofill extension could not be \
                 read: {error:#}"
            );
            Arc::new(|_| false)
        }
    }
}

/// The autofill extension inside the bundle of the running app.
fn bundled_extension() -> Result<ExpectedExtension> {
    let executable = std::env::current_exe()?.canonicalize()?;
    let app = executable
        .ancestors()
        .find(|path| path.extension().is_some_and(|extension| extension == "app"))
        .ok_or_else(|| anyhow!("This process is not inside an app bundle"))?;
    let path = app.join(EXTENSION_PATH);
    let path = path.canonicalize().with_context(|| {
        format!(
            "Could not find the autofill extension at {}",
            path.display()
        )
    })?;
    let requirement = designated_requirement(&path)?;
    Ok(ExpectedExtension { path, requirement })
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

    let requirement = {
        let mut requirement_ref = MaybeUninit::<SecRequirementRef>::uninit();
        // SAFETY: `code` is a live static code object, and `requirement_ref` is a valid
        // out-pointer.
        let status = unsafe {
            SecCodeCopyDesignatedRequirement(
                code.as_concrete_TypeRef(),
                Flags::NONE.bits(),
                requirement_ref.as_mut_ptr(),
            )
        };
        if status != errSecSuccess {
            return Err(security_framework::base::Error::from_code(status))
                .context("Could not read the designated requirement");
        }
        // SAFETY: The call succeeded, so it initialized `requirement_ref` with a requirement that
        // follows the create rule, and ownership is transferred.
        unsafe { SecRequirement::wrap_under_create_rule(requirement_ref.assume_init()) }
    };

    let text = {
        let mut text_ref = MaybeUninit::<CFStringRef>::uninit();
        // SAFETY: `requirement` is a live requirement object, and `text_ref` is a valid
        // out-pointer.
        let status = unsafe {
            SecRequirementCopyString(
                requirement.as_concrete_TypeRef(),
                Flags::NONE.bits(),
                text_ref.as_mut_ptr(),
            )
        };
        if status != errSecSuccess {
            return Err(security_framework::base::Error::from_code(status))
                .context("Could not read the designated requirement's text");
        }
        // SAFETY: The call succeeded, so it initialized `text_ref` with a string that follows the
        // create rule, and ownership is transferred.
        unsafe { CFString::wrap_under_create_rule(text_ref.assume_init()) }
    };

    Ok(text.to_string())
}

/// Checks that the process on the other end of `stream` is the `expected` extension: its signature
/// satisfies the extension's requirement, and it runs from the extension's location.
fn check_peer(stream: &LocalSocketStream, expected: &ExpectedExtension) -> Result<()> {
    let requirement: SecRequirement = expected
        .requirement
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

    // Another copy of the extension, such as one inside an older copy of the app, satisfies the
    // same requirement, so its location is checked too. The location comes from the same code
    // object as the signature, so it belongs to the same process.
    let path = code
        .path(Flags::NONE)
        .context("Could not read the client's location")?
        .to_path()
        .ok_or_else(|| anyhow!("The client's location is not a file path"))?;
    let path = path
        .canonicalize()
        .with_context(|| format!("Could not resolve the client's location {}", path.display()))?;
    // The location of bundled code is its bundle, so anything inside the extension's bundle, which
    // its signature seals, counts as the extension.
    if !path.starts_with(&expected.path) {
        return Err(anyhow!(
            "The client runs from {}, not from {}",
            path.display(),
            expected.path.display()
        ));
    }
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

    /// The test process, which is on the other end of every connection made by these tests.
    fn this_process(requirement: &str) -> ExpectedExtension {
        ExpectedExtension {
            path: std::env::current_exe()
                .and_then(|path| path.canonicalize())
                .expect("test executable"),
            requirement: requirement.to_owned(),
        }
    }

    #[tokio::test]
    async fn accepts_a_client_that_satisfies_the_requirement_and_location() {
        let (server_end, _client_end) = connection_from_self("accepts").await;

        assert!(check_peer(&server_end, &this_process("always")).is_ok());
    }

    #[tokio::test]
    async fn rejects_a_client_at_another_location() {
        let (server_end, _client_end) = connection_from_self("location").await;
        // The test process satisfies "always", but does not run from here.
        let expected = ExpectedExtension {
            path: PathBuf::from("/System/Applications/Calculator.app"),
            requirement: "always".to_owned(),
        };

        let error = check_peer(&server_end, &expected).expect_err("rejected");
        assert!(error.to_string().contains("runs from"), "{error:#}");
    }

    #[tokio::test]
    async fn rejects_a_client_that_does_not_satisfy_the_requirement() {
        let (server_end, _client_end) = connection_from_self("rejects").await;
        // Any signed bundle will do, as the test process is not it.
        let requirement = designated_requirement(Path::new("/System/Applications/Calculator.app"))
            .expect("requirement");

        let error = check_peer(&server_end, &this_process(&requirement)).expect_err("rejected");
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
