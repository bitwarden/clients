import { DeviceType } from "@bitwarden/common/enums";

/** i18n key of the run in background setting's description, which differs on macOS. */
export function runInBackgroundDescriptionKey(device: DeviceType): string {
  return device === DeviceType.MacOsDesktop
    ? "runInBackgroundDescMacVfo1"
    : "runInBackgroundDescVfo1";
}

/** Whether the open at login setting is shown: the Windows Store and dev builds cannot autostart. */
export function showOpenAtLogin(): boolean {
  // Dev mode should not show auto-start, because it would result in an empty electron window starting on login
  return !ipc.platform.isWindowsStore && !ipc.platform.isDev;
}
