import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingBinding } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { INTEGRATIONS_SETTINGS_SECTIONS } from "./integrations-settings.sections";

describe("Integrations settings", () => {
  let configService: MockProxy<ConfigService>;
  let desktopAutofillService: MockProxy<DesktopAutofillService>;
  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  beforeEach(() => {
    configService = mock<ConfigService>();
    desktopAutofillService = mock<DesktopAutofillService>();
    desktopSettingsService = mock<DesktopSettingsService>();
    platformUtilsService = mock<PlatformUtilsService>();

    configService.getFeatureFlag$.mockReturnValue(of(false));
    desktopSettingsService.sshAgentEnabled$ = of(false);

    TestBed.configureTestingModule({
      providers: [
        SettingsSearchRefresh,
        { provide: ConfigService, useValue: configService },
        { provide: DesktopAutofillService, useValue: desktopAutofillService },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
      ],
    });
  });

  /** Runs the setup of each of a section's settings in the TestBed injector, by setting id. */
  function setUp(sectionId: string): Readonly<Record<string, SettingBinding>> {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find((s) => s.id === sectionId)!;
    return TestBed.runInInjectionContext(() =>
      Object.fromEntries(section.settings.map((s) => [s.id, s.setup?.() ?? {}])),
    );
  }

  /** Lets pending promises settle, so signals fed by them update. */
  const flush = () => new Promise(process.nextTick);

  describe("ssh agent prompt behavior", () => {
    it("is shown only while the ssh agent is enabled", () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.sshAgentEnabled$ = enabled$;

      const visible = setUp("sshAgent").sshAgentPromptBehavior.visible!;
      expect(visible()).toBe(false);

      enabled$.next(true);
      expect(visible()).toBe(true);

      enabled$.next(false);
      expect(visible()).toBe(false);
    });
  });

  describe("DuckDuckGo integration", () => {
    it("shows the DuckDuckGo setting on macOS", async () => {
      platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);

      const { duckDuckGoBrowserIntegration } = setUp("browsers");

      expect(duckDuckGoBrowserIntegration.visible!()).toBe(true);
    });

    it("does not show the DuckDuckGo setting on other platforms", async () => {
      for (const deviceType of [DeviceType.WindowsDesktop, DeviceType.LinuxDesktop]) {
        platformUtilsService.getDevice.mockReturnValue(deviceType);

        const { duckDuckGoBrowserIntegration } = setUp("browsers");

        expect(duckDuckGoBrowserIntegration.visible!()).toBe(false);
      }
    });
  });

  describe("passkey provider search", () => {
    it("finds the passkey provider setting when the app is registered", async () => {
      desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: false,
      });

      const { passkeyProvider } = setUp("passkeys");
      await flush();

      expect(passkeyProvider.visible!()).toBe(true);
    });

    it("does not find the passkey provider setting when the app is not registered", async () => {
      desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
        registered: false,
        enabled: false,
      });

      const { passkeyProvider } = setUp("passkeys");
      await flush();

      expect(passkeyProvider.visible!()).toBe(false);
    });

    it("does not find the passkey provider setting when its state cannot be read", async () => {
      desktopAutofillService.getPasskeyProviderState.mockRejectedValue(new Error("IPC failed"));

      const { passkeyProvider } = setUp("passkeys");
      await flush();

      expect(passkeyProvider.visible!()).toBe(false);
    });

    it("reads the state again on each search refresh", async () => {
      desktopAutofillService.getPasskeyProviderState
        .mockResolvedValueOnce({ registered: false, enabled: false })
        .mockResolvedValueOnce({ registered: true, enabled: true });
      const { passkeyProvider } = setUp("passkeys");

      await flush();
      expect(passkeyProvider.visible!()).toBe(false);

      TestBed.inject(SettingsSearchRefresh).refresh();
      await flush();

      expect(passkeyProvider.visible!()).toBe(true);
      expect(desktopAutofillService.getPasskeyProviderState).toHaveBeenCalledTimes(2);
    });
  });

  describe("autotype search", () => {
    function mockAutotypeFlags(mvpEnabled: boolean, gaEnabled: boolean) {
      configService.getFeatureFlag$.mockImplementation((flag) => {
        if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
          return of(gaEnabled);
        }
        if (flag === FeatureFlag.WindowsDesktopAutotype) {
          return of(mvpEnabled);
        }
        return of(false);
      });
    }

    it.each([
      [true, false, true, false],
      [false, true, false, true],
      [true, true, false, false],
      [false, false, false, false],
    ])(
      "on Windows with MVP flag %s and GA flag %s finds autotype %s and autotype GA %s",
      async (mvpEnabled, gaEnabled, mvpVisible, gaVisible) => {
        mockAutotypeFlags(mvpEnabled, gaEnabled);
        platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

        const { autotype, autotypeGa } = setUp("autotype");

        expect(autotype.visible!()).toBe(mvpVisible);
        expect(autotypeGa.visible!()).toBe(gaVisible);
      },
    );

    it.each([
      [true, false],
      [false, true],
    ])(
      "finds neither autotype setting on macOS with MVP flag %s and GA flag %s",
      async (mvpEnabled, gaEnabled) => {
        mockAutotypeFlags(mvpEnabled, gaEnabled);
        platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);

        const { autotype, autotypeGa } = setUp("autotype");

        expect(autotype.visible!()).toBe(false);
        expect(autotypeGa.visible!()).toBe(false);
      },
    );
  });
});
