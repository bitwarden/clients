import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import {
  EnvironmentService,
  Environment,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";

import { BrowserApi } from "../../../platform/browser/browser-api";
import BrowserPopupUtils from "../../../platform/browser/browser-popup-utils";

import { ExtensionSsoComponentService } from "./extension-sso-component.service";

describe("ExtensionSsoComponentService", () => {
  let service: ExtensionSsoComponentService;
  const baseUrl = "https://vault.bitwarden.com";

  let syncService: MockProxy<SyncService>;
  let authService: MockProxy<AuthService>;
  let environmentService: MockProxy<EnvironmentService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;

  beforeEach(() => {
    syncService = mock<SyncService>();
    authService = mock<AuthService>();
    environmentService = mock<EnvironmentService>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();
    environmentService.environment$ = new BehaviorSubject<Environment>({
      getWebVaultUrl: () => baseUrl,
    } as Environment);

    TestBed.configureTestingModule({
      providers: [
        { provide: SyncService, useValue: syncService },
        { provide: AuthService, useValue: authService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        ExtensionSsoComponentService,
      ],
    });

    service = TestBed.inject(ExtensionSsoComponentService);

    jest.spyOn(BrowserApi, "reloadOpenWindows").mockImplementation();
  });

  it("creates the service", () => {
    expect(service).toBeTruthy();
  });

  describe("closeWindow", () => {
    let closeCurrentPopupOrPopoutSpy: jest.SpyInstance;
    let windowCloseSpy: jest.SpyInstance;

    beforeEach(() => {
      closeCurrentPopupOrPopoutSpy = jest
        .spyOn(BrowserPopupUtils, "closeCurrentPopupOrPopout")
        .mockResolvedValue();
      windowCloseSpy = jest.spyOn(window, "close").mockImplementation();
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("closes the SSO result popout through the extension APIs", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(true);

      await service.closeWindow?.();

      expect(closeCurrentPopupOrPopoutSpy).toHaveBeenCalledWith(window);
      expect(windowCloseSpy).not.toHaveBeenCalled();
    });

    it("closes the toolbar popup through the extension APIs", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(true);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(false);

      await service.closeWindow?.();

      expect(closeCurrentPopupOrPopoutSpy).toHaveBeenCalledWith(window);
      expect(windowCloseSpy).not.toHaveBeenCalled();
    });

    it("falls back to window.close in any other view", async () => {
      jest.spyOn(BrowserPopupUtils, "inPopup").mockReturnValue(false);
      jest.spyOn(BrowserPopupUtils, "inPopout").mockReturnValue(false);

      await service.closeWindow?.();

      expect(windowCloseSpy).toHaveBeenCalled();
      expect(closeCurrentPopupOrPopoutSpy).not.toHaveBeenCalled();
    });
  });
});
