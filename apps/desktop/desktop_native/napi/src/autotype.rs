#[napi]
pub mod autotype {
    /// A running application that can be paired with a login for Autotype.
    ///
    /// Holds the app's name and path, which can include the user's name, so it must never be
    /// logged.
    #[napi(object)]
    pub struct RunningApp {
        /// Human-readable name for the app, e.g. `Google Chrome`.
        pub name: String,
        /// Normalized absolute path to the app's executable, e.g.
        /// `%LOCALAPPDATA%\App\app.exe`.
        pub path: String,
    }

    /// The focused (foreground) application, as resolved when the Autotype shortcut was pressed.
    ///
    /// Pass it back to [`execute_autotype`] unchanged: typing only happens if the focused app
    /// still matches every field.
    ///
    /// Holds the app's name and path, which can include the user's name, so it must never be
    /// logged.
    #[napi(object)]
    pub struct ActiveApp {
        /// Human-readable name for the app, e.g. `Google Chrome`.
        pub name: String,
        /// Normalized absolute path to the app's executable, e.g.
        /// `%LOCALAPPDATA%\App\app.exe`.
        pub path: String,
        /// The focused window's handle.
        pub window_id: u32,
        /// The id of the process that owns the focused window.
        pub pid: u32,
    }

    #[cfg(windows)]
    impl From<::autotype::VerifiableAppData> for ActiveApp {
        fn from(app: ::autotype::VerifiableAppData) -> Self {
            ActiveApp {
                name: app.app_data.display_name,
                path: app.app_data.path.to_string_lossy().into_owned(),
                window_id: app.app_metadata.id,
                pid: app.app_metadata.pid,
            }
        }
    }

    #[cfg(windows)]
    impl From<ActiveApp> for ::autotype::VerifiableAppData {
        fn from(app: ActiveApp) -> Self {
            ::autotype::VerifiableAppData {
                app_data: ::autotype::AppData {
                    display_name: app.name,
                    path: std::path::PathBuf::from(app.path),
                },
                app_metadata: ::autotype::AppMetadata {
                    id: app.window_id,
                    pid: app.pid,
                },
            }
        }
    }

    /// Lists the running, user-facing applications, sorted by name.
    ///
    /// Returns an empty list on platforms other than Windows, where Autotype isn't supported.
    #[napi]
    #[cfg_attr(not(windows), allow(clippy::unused_async))]
    pub async fn get_running_apps() -> napi::Result<Vec<RunningApp>> {
        #[cfg(windows)]
        {
            // Listing the apps blocks on COM calls, so it runs on Tokio's blocking pool instead of
            // an async worker thread
            let apps = tokio::task::spawn_blocking(::autotype::get_running_apps)
                .await
                .map_err(|e| {
                    napi::Error::from_reason(format!("Failed to list the running apps: {e}"))
                })??;

            Ok(apps
                .into_iter()
                .map(|app| RunningApp {
                    name: app.display_name,
                    path: app.path.to_string_lossy().into_owned(),
                })
                .collect())
        }

        #[cfg(not(windows))]
        {
            Ok(Vec::new())
        }
    }

    /// Returns the focused application, to identify it when the Autotype shortcut is pressed.
    ///
    /// Errors when there's no focused window, when the focused window isn't an app that can be
    /// paired (Bitwarden itself is one of those), and on platforms other than Windows, where
    /// Autotype isn't supported. The error messages never contain the app's name or path.
    #[napi]
    #[cfg_attr(not(windows), allow(clippy::unused_async))]
    pub async fn get_active_app() -> napi::Result<ActiveApp> {
        #[cfg(windows)]
        {
            // Resolving the app blocks on COM calls, so it runs on Tokio's blocking pool instead
            // of an async worker thread
            let app = tokio::task::spawn_blocking(::autotype::get_active_app)
                .await
                .map_err(|e| {
                    napi::Error::from_reason(format!("Failed to get the focused app: {e}"))
                })??;

            Ok(app.into())
        }

        #[cfg(not(windows))]
        {
            Err(napi::Error::from_reason(
                "Autotype isn't supported on this platform",
            ))
        }
    }

    /// Types `input` into the focused application, after checking that it's still `expected`,
    /// the app [`get_active_app`] returned when the shortcut was pressed. The shortcut's keys
    /// are released first, so they don't combine with the typed text.
    ///
    /// Errors, and types nothing, when the focused app changed in any way (window, process, name
    /// or path). Also errors when typing fails, and on platforms other than Windows, where
    /// Autotype isn't supported.
    ///
    /// `input` is the UTF-16 text to type. It holds credentials, so it must never be logged.
    #[napi]
    #[cfg_attr(not(windows), allow(clippy::unused_async))]
    pub async fn execute_autotype(
        expected: ActiveApp,
        input: Vec<u16>,
        keyboard_shortcut: Vec<String>,
    ) -> napi::Result<()> {
        #[cfg(windows)]
        {
            // Checking the focused app blocks on COM calls, so it runs on Tokio's blocking pool
            // instead of an async worker thread
            tokio::task::spawn_blocking(move || {
                ::autotype::execute_autotype(expected.into(), &input, &keyboard_shortcut)
            })
            .await
            .map_err(|e| napi::Error::from_reason(format!("Failed to run Autotype: {e}")))??;

            Ok(())
        }

        #[cfg(not(windows))]
        {
            let _ = (expected, input, keyboard_shortcut);
            Err(napi::Error::from_reason(
                "Autotype isn't supported on this platform",
            ))
        }
    }
}
