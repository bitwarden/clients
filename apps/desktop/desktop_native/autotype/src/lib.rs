mod app_data;
mod type_input;

pub mod mvp; // MVP, delete with PM-41067

use anyhow::Result;
pub use app_data::{
    path::{build_normalizer, PathNormalizer, PlatformPolicy},
    running_apps::{get_active_app, get_running_apps},
    AppData, AppMetadata, VerifiableAppData,
};

/// Verifies the active application and types into it.
///
/// # Errors
///
/// Returns an error if the active app can't be resolved, if it no longer matches `expected`, or if
/// typing fails.
#[cfg(windows)]
pub fn execute_autotype(
    expected: VerifiableAppData,
    input: &[u16],
    keyboard_shortcut: &[String],
) -> Result<()> {
    let current = get_active_app()?;

    if current != expected {
        // Says what changed, not the values: an app's name and path can include the user's name,
        // so they must never reach a release build's logs.
        tracing::error!(
            window_changed = current.app_metadata.id != expected.app_metadata.id,
            process_changed = current.app_metadata.pid != expected.app_metadata.pid,
            app_changed = current.app_data != expected.app_data,
            "active application changed since verification; cancelling."
        );
        // Dev builds only: both apps in full. Release builds don't compile this line.
        #[cfg(debug_assertions)]
        tracing::debug!(%expected, %current, "active application changed since verification");
        return Err(anyhow::anyhow!(
            "active application changed since verification; cancelling."
        ));
    }

    type_input::type_input(input, keyboard_shortcut)
}

/// Verifies the active application and types into it.
///
/// # Panics
///
/// Always panics — Autotype is not supported on non-Windows platforms.
#[cfg(not(windows))]
pub fn execute_autotype(
    _expected: VerifiableAppData,
    _input: &[u16],
    _keyboard_shortcut: &[String],
) -> Result<()> {
    unimplemented!("Autotype is not supported on non-Windows platforms")
}
