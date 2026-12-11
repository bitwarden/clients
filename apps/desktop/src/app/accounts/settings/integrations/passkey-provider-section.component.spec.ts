import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { settingsRowId } from "../definitions/setting-definition";
import {
  SETTINGS_SEARCH_SECTIONS,
  SettingsStateService,
} from "../definitions/settings-state.service";

import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";
import { PasskeyProviderSectionComponent } from "./passkey-provider-section.component";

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

    await TestBed.configureTestingModule({
      imports: [PasskeyProviderSectionComponent],
      providers: [
        SettingsStateService,
        { provide: SETTINGS_SEARCH_SECTIONS, useValue: [] },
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
    await init();
  }

  const passkeyProviderSetting = () =>
    fixture.debugElement.query(By.css("[data-testid='settings-passkey-provider-row']"));

  const manageInSystemSettingsLink = () =>
    passkeyProviderSetting().query(By.css("button[bitButton]"));

  describe("passkey provider setting", () => {
    it("is not visible when the app is not registered", async () => {
      await init();

      expect(passkeyProviderSetting()).toBeNull();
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
      desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: true,
      });
      await initRegistered(false);

      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
    });

    it("keeps refreshing the status on focus after a refresh fails", async () => {
      desktopAutofillService.getPasskeyProviderState
        .mockRejectedValueOnce(new Error("IPC failed"))
        .mockResolvedValueOnce({ registered: true, enabled: true });
      await initRegistered(false);

      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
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

      expect(descriptions).toContainEqual(expect.stringContaining("passkeyProviderDesc"));
      expect(descriptions).toContainEqual(expect.stringContaining("mayOpenSystemSettings"));
    });

    it("labels the row group with the setting name", async () => {
      await initRegistered(false);

      const labelId = passkeyProviderSetting().nativeElement.getAttribute("aria-labelledby");

      expect(fixture.nativeElement.querySelector(`#${labelId}`).textContent).toBe(
        "passkeyProvider",
      );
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

  it("renders a row for every setting its section declares", async () => {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find(
      (s) => s.component === PasskeyProviderSectionComponent,
    )!;
    await initRegistered(true);

    expect(section.settings.length).toBeGreaterThan(0);
    for (const setting of section.settings) {
      expect(fixture.nativeElement.querySelector(`#${settingsRowId(setting.id)}`)).not.toBeNull();
    }
  });
});
