import { TestBed } from "@angular/core/testing";
import { mock } from "jest-mock-extended";

import { WINDOW } from "@bitwarden/angular/services/injection-tokens";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ToastService } from "@bitwarden/components";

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
  let toastService: ToastService;
  let logService: LogService;

  beforeEach(() => {
    inPopupSpy = jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);
    requiresPopoutSpy = jest
      .spyOn(requiresFilePickerPopoutModule, "requiresFilePickerPopout")
      .mockReturnValue(true);
    openPopoutSpy = jest
      .spyOn(BrowserPopupUtils, "openPopout")
      .mockResolvedValue({} as chrome.windows.Window);
    closePopupSpy = jest.spyOn(BrowserApi, "closePopup").mockImplementation();
    toastService = mock<ToastService>();
    logService = mock<LogService>();
    TestBed.configureTestingModule({
      providers: [
        BrowserFilePickerPopout,
        { provide: WINDOW, useValue: win },
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: LogService, useValue: logService },
        { provide: ToastService, useValue: toastService },
      ],
    });
    service = TestBed.inject(BrowserFilePickerPopout);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("opens the current route in import mode without closing existing popouts", async () => {
    await expect(service.ensureFilePickerAvailable()).resolves.toBe(false);

    expect(openPopoutSpy).toHaveBeenCalledWith(
      "popup/index.html#/add-cipher?type=5&sshKeyMode=import",
      { singleActionKey: VaultPopoutType.addEditVaultItem },
    );
    expect(closePopupSpy).toHaveBeenCalledWith(win);
  });

  it("keeps the popup open when an add/edit popout already exists", async () => {
    openPopoutSpy.mockResolvedValue(undefined);

    await expect(service.ensureFilePickerAvailable()).resolves.toBe(false);

    expect(closePopupSpy).not.toHaveBeenCalled();
  });

  it("keeps the popup open and shows an error when the popout cannot open", async () => {
    openPopoutSpy.mockRejectedValue(new Error("Invalid value for bounds"));

    await expect(service.ensureFilePickerAvailable()).resolves.toBe(false);

    expect(closePopupSpy).not.toHaveBeenCalled();
    expect(logService.error).toHaveBeenCalled();
    expect(toastService.showToast).toHaveBeenCalledWith(
      expect.objectContaining({ variant: "error", message: "unexpectedError" }),
    );
  });

  it("reports import mode from the window hash", () => {
    expect(service.startsInImportMode()).toBe(false);

    (win as any).location.hash = "#/add-cipher?type=5&sshKeyMode=import";

    expect(service.startsInImportMode()).toBe(true);
    (win as any).location.hash = "#/add-cipher?type=5";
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
