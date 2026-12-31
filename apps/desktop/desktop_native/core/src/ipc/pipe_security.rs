//! Access control for the IPC server's named pipes on Windows.

use std::error::Error;

use interprocess::os::windows::security_descriptor::SecurityDescriptor;
use windows::{
    core::{Owned, PWSTR},
    Win32::{
        Foundation::{LocalFree, HANDLE, HLOCAL},
        Security::{
            Authorization::ConvertSidToStringSidW, GetTokenInformation, TokenUser,
            SECURITY_MAX_SID_SIZE, TOKEN_QUERY, TOKEN_USER,
        },
        System::Threading::{GetCurrentProcess, OpenProcessToken},
    },
};

/// `TOKEN_USER` header plus the largest SID, in `u64` words to keep it aligned.
const TOKEN_USER_WORDS: usize =
    (size_of::<TOKEN_USER>() + SECURITY_MAX_SID_SIZE as usize).div_ceil(size_of::<u64>());

/// A security descriptor for a named pipe that only the current user can open, for reading and
/// writing. `P` protects the DACL, so it inherits no entries, such as the default ones that let
/// everyone read. A sandboxed (AppContainer) process is denied even when run by the same user, as
/// no entry grants it access.
/// Ref: <https://learn.microsoft.com/en-us/windows/win32/secauthz/security-descriptor-string-format>
pub(super) fn current_user_only() -> Result<SecurityDescriptor, Box<dyn Error>> {
    let user = current_user_sid()?;
    let sddl = widestring::U16CString::from_str(format!("D:P(A;;GRGW;;;{user})"))?;
    Ok(SecurityDescriptor::deserialize(&sddl)?)
}

/// The string form of the SID of the user running this process, e.g. `S-1-5-21-…-1001`.
fn current_user_sid() -> Result<String, Box<dyn Error>> {
    let mut raw = HANDLE::default();
    // SAFETY: The current process pseudo handle is always valid, and `raw` is a valid out
    // pointer.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/processthreadsapi/nf-processthreadsapi-openprocesstoken
    unsafe { OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &raw mut raw)? };
    // SAFETY: `raw` is a fresh token handle owned by nobody else; `Owned` closes it on drop.
    let token = unsafe { Owned::new(raw) };

    let mut buf = [0_u64; TOKEN_USER_WORDS];
    let mut len = 0_u32;
    // SAFETY: `buf` is writable for the length passed, `len` is a valid out pointer, and `token`
    // was opened with TOKEN_QUERY.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/securitybaseapi/nf-securitybaseapi-gettokeninformation
    unsafe {
        GetTokenInformation(
            *token,
            TokenUser,
            Some(buf.as_mut_ptr().cast()),
            size_of_val(&buf) as u32,
            &raw mut len,
        )?
    };
    // SAFETY: The call succeeded, so `buf` starts with an initialized, u64-aligned TOKEN_USER,
    // whose SID points into `buf`.
    let sid = unsafe { (*buf.as_ptr().cast::<TOKEN_USER>()).User.Sid };

    let mut text = PWSTR::null();
    // SAFETY: `sid` is a valid SID inside `buf`, which is still alive, and `text` is a valid out
    // pointer.
    // Ref: https://learn.microsoft.com/en-us/windows/win32/api/sddl/nf-sddl-convertsidtostringsidw
    unsafe { ConvertSidToStringSidW(sid, &raw mut text)? };
    // SAFETY: The call succeeded, so `text` is a NUL-terminated string allocated with LocalAlloc.
    let result = unsafe { text.to_string() };
    // SAFETY: `text` was allocated by ConvertSidToStringSidW and is not used after this.
    unsafe { LocalFree(Some(HLOCAL(text.0.cast()))) };
    Ok(result?)
}
