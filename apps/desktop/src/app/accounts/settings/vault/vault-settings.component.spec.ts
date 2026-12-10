import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";

import { VaultSettingsComponent } from "./vault-settings.component";

describe("VaultSettingsComponent", () => {
  let component: VaultSettingsComponent;
  let fixture: ComponentFixture<VaultSettingsComponent>;

  let i18nService: MockProxy<I18nService>;
  let autofillSettingsServiceAbstraction: MockProxy<AutofillSettingsServiceAbstraction>;
  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let syncService: MockProxy<SyncService>;

  beforeEach(async () => {
    i18nService = mock<I18nService>();
    autofillSettingsServiceAbstraction = mock<AutofillSettingsServiceAbstraction>();
    desktopSettingsService = mock<DesktopSettingsService>();
    platformUtilsService = mock<PlatformUtilsService>();
    syncService = mock<SyncService>();

    i18nService.t.mockImplementation((key: string) => key);
    autofillSettingsServiceAbstraction.clearClipboardDelay$ = of(ClearClipboardDelay.Never);
    desktopSettingsService.minimizeOnCopy$ = of(false);
    syncService.lastSync$.mockReturnValue(of(null));

    await TestBed.configureTestingModule({
      imports: [VaultSettingsComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(Utils.newGuid() as UserId) },
        {
          provide: AutofillSettingsServiceAbstraction,
          useValue: autofillSettingsServiceAbstraction,
        },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: SyncService, useValue: syncService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(VaultSettingsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  describe("clearClipboard valueChanges", () => {
    it("saves the new clear clipboard value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.clearClipboard.setValue(ClearClipboardDelay.ThirtySeconds);

      expect(autofillSettingsServiceAbstraction.setClearClipboardDelay).toHaveBeenLastCalledWith(
        ClearClipboardDelay.ThirtySeconds,
      );
    });
  });

  describe("syncNow", () => {
    it("forces a full sync and shows a success toast", async () => {
      syncService.fullSync.mockResolvedValue(true);
      i18nService.t.mockImplementation((key: string) => key);

      await (component as any).syncNow();

      expect(syncService.fullSync).toHaveBeenCalledWith(true, true);
      expect(platformUtilsService.showToast).toHaveBeenCalledWith("success", "", "syncingComplete");
      expect((component as any).syncing()).toBe(false);
    });

    it("shows an error toast and stops loading when the sync fails", async () => {
      syncService.fullSync.mockRejectedValue(new Error("boom"));
      i18nService.t.mockImplementation((key: string) => key);

      await (component as any).syncNow();

      expect(platformUtilsService.showToast).toHaveBeenCalledWith("error", "", "syncingFailed");
      expect((component as any).syncing()).toBe(false);
    });
  });
});
