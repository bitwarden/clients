import { DeviceType } from "@bitwarden/common/enums";

/** The allow screenshots setting is not offered on Linux. */
export function showAllowScreenshots(device: DeviceType): boolean {
  return device !== DeviceType.LinuxDesktop;
}
