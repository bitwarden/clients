import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { SyncService } from "@bitwarden/common/platform/sync";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";

import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import { SyncSettingsSectionComponent } from "./sync-settings-section.component";
import { VAULT_SETTINGS_SECTIONS } from "./vault-settings.sections";

describe("SyncSettingsSectionComponent", () => {
  let component: SyncSettingsSectionComponent;
  let fixture: ComponentFixture<SyncSettingsSectionComponent>;

  let i18nService: MockProxy<I18nService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;
  let syncService: MockProxy<SyncService>;

  beforeEach(async () => {
    i18nService = mock<I18nService>();
    platformUtilsService = mock<PlatformUtilsService>();
    syncService = mock<SyncService>();

    i18nService.t.mockImplementation((key: string, ...args: unknown[]) =>
      [key, ...args.filter((arg) => arg != null)].join(" "),
    );
    syncService.lastSync$.mockReturnValue(of(null));

    await TestBed.configureTestingModule({
      imports: [SyncSettingsSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
        { provide: AccountService, useValue: mockAccountServiceWith(Utils.newGuid() as UserId) },
        { provide: I18nService, useValue: i18nService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: SyncService, useValue: syncService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SyncSettingsSectionComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it("renders a row for every setting its section declares", () => {
    const section = VAULT_SETTINGS_SECTIONS.find(
      (s) => s.component === SyncSettingsSectionComponent,
    )!;

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });

  it("describes the sync button by the row's label and last sync", () => {
    const button: HTMLElement = fixture.nativeElement.querySelector("#settings_button_sync-now");
    const descriptions = button
      .getAttribute("aria-describedby")!
      .split(" ")
      .map((id) => fixture.nativeElement.querySelector(`#${id}`).textContent.trim());

    expect(descriptions).toEqual(["syncVaultHeading", "lastSyncLabel never"]);
  });

  describe("last sync", () => {
    const lastSyncText = (): string =>
      fixture.nativeElement.querySelector("#settings-row-syncVault-description").textContent.trim();

    it("shows never when the vault has not synced", () => {
      expect(lastSyncText()).toBe("lastSyncLabel never");
    });

    it("shows the last sync date in the translation locale", () => {
      i18nService.translationLocale = "en-US";
      syncService.lastSync$.mockReturnValue(of(new Date(2024, 0, 15, 9, 30)));

      fixture = TestBed.createComponent(SyncSettingsSectionComponent);
      fixture.detectChanges();

      expect(lastSyncText()).toContain("Jan 15, 2024");
    });
  });

  describe("syncNow", () => {
    it("forces a full sync and shows a success toast", async () => {
      syncService.fullSync.mockResolvedValue(true);

      await (component as any).syncNow();

      expect(syncService.fullSync).toHaveBeenCalledWith(true, true);
      expect(platformUtilsService.showToast).toHaveBeenCalledWith("success", "", "syncingComplete");
      expect((component as any).syncing()).toBe(false);
    });

    it("shows an error toast and stops loading when the sync fails", async () => {
      syncService.fullSync.mockRejectedValue(new Error("boom"));

      await (component as any).syncNow();

      expect(platformUtilsService.showToast).toHaveBeenCalledWith("error", "", "syncingFailed");
      expect((component as any).syncing()).toBe(false);
    });
  });
});
