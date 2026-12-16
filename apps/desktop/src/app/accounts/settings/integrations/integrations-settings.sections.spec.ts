import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, throwError } from "rxjs";

import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";

import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingBinding } from "../definitions/setting-definition";
import { SettingsSearchRefresh } from "../search/settings-search-refresh";

import { AGENT_ACCESS_SETTINGS } from "./agent-access-settings-section.component";
import { AGENT_CAPABILITIES_SETTINGS } from "./agent-capabilities-settings-section.component";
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
    desktopSettingsService.agentAccessEnabled$ = of(false);
    platformUtilsService.isMacAppStore.mockReturnValue(false);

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

  /** Runs a section's `setup` in the TestBed injector. */
  function setUp(sectionId: string): Readonly<Record<string, SettingBinding>> {
    const section = INTEGRATIONS_SETTINGS_SECTIONS.find((s) => s.id === sectionId);
    if (section?.setup == null) {
      throw new Error(`No setup for section ${sectionId}`);
    }
    return TestBed.runInInjectionContext(() => section.setup!());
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

  describe("agent access", () => {
    const capabilityIds = Object.values(AGENT_CAPABILITIES_SETTINGS).map((s) => s.id);

    it("is always found as the switch, and its dependent settings only while enabled", () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.agentAccessEnabled$ = enabled$;

      const bindings = setUp("agentAccess");
      const { connectAgent, promptBehavior } = AGENT_ACCESS_SETTINGS;
      expect(bindings[AGENT_ACCESS_SETTINGS.enableAgentAccess.id].visible!()).toBe(true);
      expect(bindings[connectAgent.id].visible!()).toBe(false);
      expect(bindings[promptBehavior.id].visible!()).toBe(false);

      enabled$.next(true);
      expect(bindings[connectAgent.id].visible!()).toBe(true);
      expect(bindings[promptBehavior.id].visible!()).toBe(true);

      enabled$.next(false);
      expect(bindings[connectAgent.id].visible!()).toBe(false);
    });

    it("finds the capabilities only while agent access is enabled", () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.agentAccessEnabled$ = enabled$;

      const bindings = setUp("agentCapabilities");
      expect(capabilityIds.map((id) => bindings[id].visible!())).toEqual([
        false,
        false,
        false,
        false,
      ]);

      enabled$.next(true);
      expect(capabilityIds.map((id) => bindings[id].visible!())).toEqual([true, true, true, true]);
    });

    it("hides every agent access setting in the Mac App Store build", () => {
      platformUtilsService.isMacAppStore.mockReturnValue(true);
      desktopSettingsService.agentAccessEnabled$ = of(true);

      const bindings = { ...setUp("agentAccess"), ...setUp("agentCapabilities") };

      for (const id of [
        ...Object.values(AGENT_ACCESS_SETTINGS).map((s) => s.id),
        ...capabilityIds,
      ]) {
        expect(bindings[id].visible!()).toBe(false);
      }
    });

    it("hides the dependent settings when the stored setting cannot be read", () => {
      desktopSettingsService.agentAccessEnabled$ = throwError(() => new Error("state failed"));

      const bindings = setUp("agentCapabilities");

      expect(bindings[capabilityIds[0]].visible!()).toBe(false);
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
