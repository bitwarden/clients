import { SafeInjectionToken } from "@bitwarden/ui-common";

/**
 * Lets a client move the user to a window where a native file picker is safe to open, for clients
 * where opening one from the current window would close it.
 */
export interface FilePickerPopout {
  /**
   * Resolves true when a native file picker can open in the current window. Resolves false when
   * the client moved the user to another window to pick the file, in which case the caller must
   * not open the picker.
   */
  ensureFilePickerAvailable(): Promise<boolean>;

  /** True when this window was opened by {@link ensureFilePickerAvailable} to continue an import. */
  startsInImportMode(): boolean;
}

/** Clients without the file picker restriction need no provider, the picker always opens. */
export const FILE_PICKER_POPOUT = new SafeInjectionToken<FilePickerPopout>("FilePickerPopout", {
  providedIn: "root",
  factory: () => ({
    ensureFilePickerAvailable: () => Promise.resolve(true),
    startsInImportMode: () => false,
  }),
});
