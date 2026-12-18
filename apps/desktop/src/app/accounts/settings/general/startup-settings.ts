import { DeviceType } from "@bitwarden/common/enums";

/** i18n key of the run in background setting's description, which differs on macOS. */
export function runInBackgroundDescriptionKey(device: DeviceType): string {
  return device === DeviceType.MacOsDesktop ? "runInBackgroundDescMac" : "runInBackgroundDesc";
}

/** Whether the open at login setting is shown: Windows Store and dev builds can't autostart. */
export function showOpenAtLogin(): boolean {
  // A dev build would open an empty window at login.
  return !ipc.platform.isWindowsStore && !ipc.platform.isDev;
}
