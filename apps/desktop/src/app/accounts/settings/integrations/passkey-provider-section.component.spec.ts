import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { settingElementId } from "../definitions/setting-definition";
import { SETTINGS_STATE_PAGES, SettingsStateService } from "../definitions/settings-state.service";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";
import { PasskeyProviderSectionComponent } from "./passkey-provider-section.component";

const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
  (s) => s.component === PasskeyProviderSectionComponent,
)!;

describe("PasskeyProviderSectionComponent", () => {
  let fixture: ComponentFixture<PasskeyProviderSectionComponent>;

  let desktopAutofillService: MockProxy<DesktopAutofillService>;
  let logService: MockProxy<LogService>;

  beforeEach(async () => {
    desktopAutofillService = mock<DesktopAutofillService>();
    logService = mock<LogService>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });
    desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });

    await TestBed.configureTestingModule({
      imports: [PasskeyProviderSectionComponent],
      providers: [
        SettingsStateService,
        SettingsSearchRefresh,
        { provide: SETTINGS_STATE_PAGES, useValue: [{ id: "integrations", sections: [section] }] },
        { provide: DesktopAutofillService, useValue: desktopAutofillService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(PasskeyProviderSectionComponent);
  });

  // Registered components listen for window focus, so destroy them to keep tests independent.
  afterEach(() => fixture.destroy());

  /** Runs `ngOnInit` once, through change detection, and renders the result. */
  async function init() {
    fixture.detectChanges();
    await new Promise(process.nextTick);
    fixture.detectChanges();
  }

  async function initRegistered(enabled: boolean) {
    desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
      registered: true,
      enabled,
    });
    desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
      registered: true,
      enabled,
    });
    await init();
  }

  const passkeyProviderSetting = () =>
    fixture.debugElement.query(By.css("#setting-passkeyProvider"));

  const manageInSystemSettingsLink = () =>
    passkeyProviderSetting().query(By.css("button[bitButton]"));

  describe("passkey provider setting", () => {
    it("is not visible when the app is not registered", async () => {
      await init();

      expect(passkeyProviderSetting().nativeElement.classList).toContain("tw-hidden");
    });

    it("is visible when the app is registered", async () => {
      await initRegistered(false);

      expect(passkeyProviderSetting().nativeElement.classList).not.toContain("tw-hidden");
    });

    it.each([
      [true, "turnedOn"],
      [false, "turnedOff"],
    ])("shows the status when enabled is %s", async (enabled, status) => {
      await initRegistered(enabled);

      expect(
        passkeyProviderSetting()
          .query(By.css("[data-testid='settings-passkey-provider-state']"))
          .nativeElement.textContent.trim(),
      ).toBe(status);
    });

    it("refreshes the status when the window regains focus", async () => {
      await initRegistered(false);
      desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: true,
      });

      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
    });

    it("keeps refreshing the status on focus after a refresh fails", async () => {
      await initRegistered(false);
      // The section's setup also reads the state on focus, so fail by focus rather than by call.
      let fail = true;
      desktopAutofillService.getPasskeyProviderState.mockImplementation(async () => {
        if (fail) {
          throw new Error("IPC failed");
        }
        return { registered: true, enabled: true };
      });

      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
      fail = false;
      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(logService.error).toHaveBeenCalledWith(
        "Failed to refresh passkey provider state",
        expect.any(Error),
      );
      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
    });

    it("asks to turn on Bitwarden when it is off", async () => {
      await initRegistered(false);
      desktopAutofillService.requestEnableCredentialProvider.mockResolvedValue(true);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
      expect(desktopAutofillService.openCredentialProviderSettings).not.toHaveBeenCalled();
    });

    it("opens the system settings when the OS cannot ask to turn on Bitwarden", async () => {
      await initRegistered(false);
      desktopAutofillService.requestEnableCredentialProvider.mockResolvedValue(undefined);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(desktopAutofillService.openCredentialProviderSettings).toHaveBeenCalled();
    });

    it("describes the link with a hint that it may open the system settings", async () => {
      await initRegistered(false);

      const describedBy: string =
        manageInSystemSettingsLink().nativeElement.getAttribute("aria-describedby");
      const descriptions = describedBy
        .split(" ")
        .map((id) => fixture.nativeElement.querySelector(`#${id}`).textContent);

      expect(descriptions).toContainEqual(expect.stringContaining("passkeyProvider"));
      expect(descriptions).toContainEqual(expect.stringContaining("passkeyProviderDesc"));
      expect(descriptions).toContainEqual(expect.stringContaining("mayOpenSystemSettings"));
    });

    it("opens the system settings when Bitwarden is on", async () => {
      await initRegistered(true);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(desktopAutofillService.requestEnableCredentialProvider).not.toHaveBeenCalled();
      expect(desktopAutofillService.openCredentialProviderSettings).toHaveBeenCalled();
    });

    it("logs an error when the system settings cannot be opened", async () => {
      await initRegistered(true);
      desktopAutofillService.openCredentialProviderSettings.mockRejectedValue(
        new Error("IPC failed"),
      );

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(logService.error).toHaveBeenCalledWith(
        "Failed to manage passkey provider",
        expect.any(Error),
      );
    });
  });

  it("renders every setting its section declares", async () => {
    await initRegistered(true);

    expect(Object.keys(section.settings).length).toBeGreaterThan(0);
    for (const setting of Object.values(section.settings)) {
      expect(
        fixture.nativeElement.querySelector(`#${settingElementId(setting.id)}`),
      ).not.toBeNull();
    }
  });
});
