import { mock } from "jest-mock-extended";

import { DeviceType } from "@bitwarden/common/enums";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { LogService } from "@bitwarden/logging";

import { SafariApp } from "../../browser/safariApp";
import { BrowserApi } from "../browser/browser-api";

import { BrowserActionsService } from "./browser-actions.service";

describe("BrowserActionsService", () => {
  const logService = mock<LogService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  let service: BrowserActionsService;
  let openPopup: jest.Mock;
  let sendMessageToApp: jest.SpyInstance;

  const withBrowserAction = (browserAction: object) =>
    jest.spyOn(BrowserApi, "getBrowserAction").mockReturnValue(browserAction as any);

  beforeEach(() => {
    service = new BrowserActionsService(logService, platformUtilsService);
    openPopup = jest.fn().mockResolvedValue(undefined);
    sendMessageToApp = jest.spyOn(SafariApp, "sendMessageToApp").mockResolvedValue(null);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe("on Safari", () => {
    beforeEach(() => {
      platformUtilsService.getDevice.mockReturnValue(DeviceType.SafariExtension);
    });

    it("opens the popup through the browser action when it can", async () => {
      withBrowserAction({ openPopup });

      await service.openPopup();

      expect(openPopup).toHaveBeenCalledTimes(1);
      expect(sendMessageToApp).not.toHaveBeenCalled();
    });

    it("asks the native app to show the popover when the browser action cannot", async () => {
      withBrowserAction({});

      await service.openPopup();

      expect(sendMessageToApp).toHaveBeenCalledWith("showPopover", null, true);
    });
  });

  describe("on Chrome", () => {
    it("opens the popup through the browser action", async () => {
      platformUtilsService.getDevice.mockReturnValue(DeviceType.ChromeExtension);
      withBrowserAction({ openPopup });

      await service.openPopup();

      expect(openPopup).toHaveBeenCalledTimes(1);
      expect(sendMessageToApp).not.toHaveBeenCalled();
    });
  });
});
