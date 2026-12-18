import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";
import * as requiresFilePickerPopoutModule from "../../../tools/popup/utils/requires-file-picker-popout";
import { VaultPopoutType } from "../utils/vault-popout-window";

import { BrowserFilePickerPopout } from "./browser-file-picker-popout.service";

describe("BrowserFilePickerPopout", () => {
  const win = { location: { hash: "#/add-cipher?type=5" } } as unknown as Window;

  let inPopupSpy: jest.SpyInstance;
  let requiresPopoutSpy: jest.SpyInstance;
  let openPopoutSpy: jest.SpyInstance;
  let closePopupSpy: jest.SpyInstance;
  let service: BrowserFilePickerPopout;

  beforeEach(() => {
    inPopupSpy = jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);
    requiresPopoutSpy = jest
      .spyOn(requiresFilePickerPopoutModule, "requiresFilePickerPopout")
      .mockReturnValue(true);
    openPopoutSpy = jest.spyOn(BrowserPopupUtils, "openPopout").mockResolvedValue(undefined);
    closePopupSpy = jest.spyOn(BrowserApi, "closePopup").mockImplementation();
    service = new BrowserFilePickerPopout(win);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("opens the current route in a popout and closes the popup", async () => {
    await expect(service.ensureFilePickerAvailable()).resolves.toBe(false);

    expect(openPopoutSpy).toHaveBeenCalledWith("popup/index.html#/add-cipher?type=5", {
      singleActionKey: VaultPopoutType.addEditVaultItem,
      forceCloseExistingWindows: true,
    });
    expect(closePopupSpy).toHaveBeenCalledWith(win);
  });

  it("allows the file picker outside the popup", async () => {
    inPopupSpy.mockReturnValue(false);

    await expect(service.ensureFilePickerAvailable()).resolves.toBe(true);

    expect(openPopoutSpy).not.toHaveBeenCalled();
    expect(closePopupSpy).not.toHaveBeenCalled();
  });

  it("allows the file picker when the browser does not require a popout", async () => {
    requiresPopoutSpy.mockReturnValue(false);

    await expect(service.ensureFilePickerAvailable()).resolves.toBe(true);

    expect(openPopoutSpy).not.toHaveBeenCalled();
    expect(closePopupSpy).not.toHaveBeenCalled();
  });
});
