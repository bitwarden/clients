import BrowserPopupUtils from "@bitwarden/browser/platform/browser/browser-popup-utils";
import { BrowserPlatformUtilsService } from "@bitwarden/browser/platform/services/platform-utils/browser-platform-utils.service";
import { DeviceType } from "@bitwarden/common/enums";

/**
 * Returns true when a native file picker opened from the given window would close it, so the
 * file picker must be used from a popout (or sidebar where noted) instead.
 *
 * Browser-specific requirements:
 * - Firefox: Requires sidebar OR popout (crashes with file picker in popup: https://bugzilla.mozilla.org/show_bug.cgi?id=1292701)
 * - Safari: Requires popout only
 * - All Chromium browsers (Chrome, Edge, Opera, Vivaldi) on Linux/Mac: Requires sidebar OR popout
 * - Chromium on Windows: No special requirement
 */
export function requiresFilePickerPopout(win: Window): boolean {
  const deviceType = BrowserPlatformUtilsService.getDevice(win);
  const inPopout = BrowserPopupUtils.inPopout(win);
  const inSidebar = BrowserPopupUtils.inSidebar(win);

  // Firefox: needs sidebar OR popout to avoid crash with file picker
  if (deviceType === DeviceType.FirefoxExtension && !inPopout && !inSidebar) {
    return true;
  }

  // Safari: needs popout only (sidebar not available)
  if (deviceType === DeviceType.SafariExtension && !inPopout) {
    return true;
  }

  // Brave intentionally reports itself as Chrome for compatibility
  // DuckDuckGo is deliberately absent: it is only Chromium (WebView2) on Windows, where
  // no popout is required, and its macOS build is WebKit rather than Chromium.
  const isChromiumBased = [
    DeviceType.ChromeExtension,
    DeviceType.EdgeExtension,
    DeviceType.OperaExtension,
    DeviceType.VivaldiExtension,
  ].includes(deviceType);

  const isLinux = win?.navigator?.userAgent?.includes("Linux");
  const isMac = win?.navigator?.userAgent?.includes("Mac OS X");

  return isChromiumBased && (isLinux || isMac) && !inPopout && !inSidebar;
}
