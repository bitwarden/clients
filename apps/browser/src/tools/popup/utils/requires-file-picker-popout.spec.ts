import BrowserPopupUtils from "@bitwarden/browser/platform/browser/browser-popup-utils";
import { BrowserPlatformUtilsService } from "@bitwarden/browser/platform/services/platform-utils/browser-platform-utils.service";
import { DeviceType } from "@bitwarden/common/enums";

import { requiresFilePickerPopout } from "./requires-file-picker-popout";

const LINUX_UA = "Mozilla/5.0 (X11; Linux x86_64)";
const MAC_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)";
const WINDOWS_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64)";

describe("requiresFilePickerPopout", () => {
  let getDevice: jest.SpyInstance;
  let inPopout: jest.SpyInstance;
  let inSidebar: jest.SpyInstance;

  const windowWith = (userAgent: string) => ({ navigator: { userAgent } }) as unknown as Window;

  const setup = (deviceType: DeviceType, view: { popout?: boolean; sidebar?: boolean } = {}) => {
    getDevice.mockReturnValue(deviceType);
    inPopout.mockReturnValue(view.popout ?? false);
    inSidebar.mockReturnValue(view.sidebar ?? false);
  };

  beforeEach(() => {
    getDevice = jest.spyOn(BrowserPlatformUtilsService, "getDevice");
    inPopout = jest.spyOn(BrowserPopupUtils, "inPopout");
    inSidebar = jest.spyOn(BrowserPopupUtils, "inSidebar");
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("Firefox", () => {
    it.each([
      ["popup", {}, true],
      ["popout", { popout: true }, false],
      ["sidebar", { sidebar: true }, false],
    ])("in the %s returns %s", (_name, view, expected) => {
      setup(DeviceType.FirefoxExtension, view);

      expect(requiresFilePickerPopout(windowWith(LINUX_UA))).toBe(expected);
    });

    it.each([LINUX_UA, MAC_UA, WINDOWS_UA])("requires a popout from the popup for %s", (ua) => {
      setup(DeviceType.FirefoxExtension);

      expect(requiresFilePickerPopout(windowWith(ua))).toBe(true);
    });
  });

  describe("Safari", () => {
    it.each([
      ["popup", {}, true],
      ["popout", { popout: true }, false],
      ["sidebar", { sidebar: true }, true],
    ])("in the %s returns %s", (_name, view, expected) => {
      setup(DeviceType.SafariExtension, view);

      expect(requiresFilePickerPopout(windowWith(MAC_UA))).toBe(expected);
    });
  });

  describe("Chromium", () => {
    const chromiumDevices = [
      DeviceType.ChromeExtension,
      DeviceType.EdgeExtension,
      DeviceType.OperaExtension,
      DeviceType.VivaldiExtension,
    ];

    it.each(chromiumDevices.flatMap((device) => [LINUX_UA, MAC_UA].map((ua) => [device, ua])))(
      "requires a popout from the popup for device %s on %s",
      (device, ua) => {
        setup(device as DeviceType);

        expect(requiresFilePickerPopout(windowWith(ua as string))).toBe(true);
      },
    );

    it.each([
      ["popout", { popout: true }],
      ["sidebar", { sidebar: true }],
    ])("does not require a popout when already in the %s on Linux or Mac", (_name, view) => {
      setup(DeviceType.ChromeExtension, view);

      expect(requiresFilePickerPopout(windowWith(LINUX_UA))).toBe(false);
      expect(requiresFilePickerPopout(windowWith(MAC_UA))).toBe(false);
    });

    it.each(chromiumDevices)("does not require a popout on Windows for device %s", (device) => {
      setup(device);

      expect(requiresFilePickerPopout(windowWith(WINDOWS_UA))).toBe(false);
    });

    it("does not require a popout when the user agent is unavailable", () => {
      setup(DeviceType.ChromeExtension);

      expect(requiresFilePickerPopout({} as Window)).toBeFalsy();
    });
  });

  describe("other devices", () => {
    it.each([DeviceType.DuckDuckGoExtension, DeviceType.WindowsDesktop, DeviceType.UnknownBrowser])(
      "does not require a popout for device %s on Linux or Mac",
      (device) => {
        setup(device);

        expect(requiresFilePickerPopout(windowWith(LINUX_UA))).toBe(false);
        expect(requiresFilePickerPopout(windowWith(MAC_UA))).toBe(false);
      },
    );
  });
});
