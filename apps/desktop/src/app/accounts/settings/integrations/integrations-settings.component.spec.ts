import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopAutofillSettingsService } from "../../../../autofill/services/desktop-autofill-settings.service";
import { DesktopAutofillService } from "../../../../autofill/services/desktop-autofill.service";
import { DesktopAutotypeMvpService } from "../../../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../../../autofill/services/desktop-autotype.service";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { NativeMessagingManifestService } from "../../../services/native-messaging-manifest.service";

import { IntegrationsSettingsComponent } from "./integrations-settings.component";

describe("IntegrationsSettingsComponent", () => {
  let component: IntegrationsSettingsComponent;
  let fixture: ComponentFixture<IntegrationsSettingsComponent>;

  let billingAccountProfileStateService: MockProxy<BillingAccountProfileStateService>;
  let configService: MockProxy<ConfigService>;
  let desktopAutofillService: MockProxy<DesktopAutofillService>;
  let desktopAutofillSettingsService: MockProxy<DesktopAutofillSettingsService>;
  let desktopAutotypeMvpService: MockProxy<DesktopAutotypeMvpService>;
  let desktopAutotypeService: MockProxy<DesktopAutotypeService>;
  let desktopSettingsService: MockProxy<DesktopSettingsService>;
  let i18nService: MockProxy<I18nService>;
  let logService: MockProxy<LogService>;
  let platformUtilsService: MockProxy<PlatformUtilsService>;

  /** The component reads the device in field initializers, so set it before creating the component. */
  function createComponent(deviceType?: DeviceType) {
    platformUtilsService.getDevice.mockReturnValue(deviceType as DeviceType);
    fixture = TestBed.createComponent(IntegrationsSettingsComponent);
    component = fixture.componentInstance;
  }

  beforeEach(async () => {
    billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
    configService = mock<ConfigService>();
    desktopAutofillService = mock<DesktopAutofillService>();
    desktopAutofillSettingsService = mock<DesktopAutofillSettingsService>();
    desktopAutotypeMvpService = mock<DesktopAutotypeMvpService>();
    desktopAutotypeService = mock<DesktopAutotypeService>();
    desktopSettingsService = mock<DesktopSettingsService>();
    i18nService = mock<I18nService>();
    logService = mock<LogService>();
    platformUtilsService = mock<PlatformUtilsService>();

    i18nService.t.mockImplementation((key: string) => key);
    desktopSettingsService.sshAgentEnabled$ = of(false);
    desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.Always);
    desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$ = of(false);
    desktopAutotypeMvpService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeMvpService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "B"]);
    desktopAutotypeService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "G"]);
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    configService.getFeatureFlag$.mockReturnValue(of(false));
    desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });

    await TestBed.configureTestingModule({
      imports: [IntegrationsSettingsComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(Utils.newGuid() as UserId) },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: ConfigService, useValue: configService },
        { provide: DesktopAutofillService, useValue: desktopAutofillService },
        { provide: DesktopAutofillSettingsService, useValue: desktopAutofillSettingsService },
        { provide: DesktopAutotypeMvpService, useValue: desktopAutotypeMvpService },
        { provide: DesktopAutotypeService, useValue: desktopAutotypeService },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DialogService, useValue: mock<DialogService>() },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        {
          provide: NativeMessagingManifestService,
          useValue: mock<NativeMessagingManifestService>(),
        },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: StateService, useValue: mock<StateService>() },
      ],
    }).compileComponents();

    createComponent();
    fixture.detectChanges();
  });

  describe("desktop autotype", () => {
    it("autotype should be hidden on mac os", async () => {
      createComponent(DeviceType.MacOsDesktop);

      await component.ngOnInit();
      fixture.detectChanges();

      const enableAutotypeInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='enableAutotype']"),
      );
      expect(enableAutotypeInput).toBeNull();

      expect((component as any).showEnableAutotype()).toBe(false);

      const enableAutotypeGaInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='enableAutotypeGa']"),
      );
      expect(enableAutotypeGaInput).toBeNull();

      expect((component as any).showEnableAutotypeGa()).toBe(false);
    });

    describe("flag-driven visibility on windows", () => {
      /** Flags are read when the component is created, so this also creates it. */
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
        createComponent(DeviceType.WindowsDesktop);
      }

      it("shows the enable autotype control when the MVP flag is enabled", async () => {
        mockAutotypeFlags(true, false);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(true);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotype']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype control when the feature flag is disabled", async () => {
        mockAutotypeFlags(false, false);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotype']")),
        ).toBeNull();
      });

      it("hides the enable autotype control when only the GA flag is enabled", async () => {
        mockAutotypeFlags(false, true);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("hides the enable autotype control when both the MVP and GA flags are enabled", async () => {
        mockAutotypeFlags(true, true);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("shows the enable autotype GA control when the GA flag is enabled", async () => {
        mockAutotypeFlags(false, true);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotypeGa()).toBe(true);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotypeGa']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype GA control when the feature flag is disabled", async () => {
        mockAutotypeFlags(false, false);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotypeGa()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotypeGa']")),
        ).toBeNull();
      });

      it("hides the enable autotype GA control when only the MVP flag is enabled", async () => {
        mockAutotypeFlags(true, false);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotypeGa()).toBe(false);
      });

      it("hides the enable autotype GA control when both the MVP and GA flags are enabled", async () => {
        mockAutotypeFlags(true, true);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotypeGa()).toBe(false);
      });
    });

    describe("saveEnableAutotypeGa", () => {
      it("saves the enable autotype GA setting through the GA service", async () => {
        await component.ngOnInit();
        (component as any).form.controls.enableAutotypeGa.enable();
        (component as any).form.controls.enableAutotypeGa.setValue(true);

        await (component as any).saveEnableAutotypeGa();

        expect(desktopAutotypeService.setAutotypeEnabledState).toHaveBeenCalledWith(true);
        expect(desktopAutotypeMvpService.setAutotypeEnabledState).not.toHaveBeenCalled();
      });
    });
  });

  describe("passkey provider setting", () => {
    // Registered components listen for window focus, so destroy them to keep tests independent.
    afterEach(() => fixture.destroy());

    /** Runs `ngOnInit` once, through change detection, and renders the result. */
    async function init() {
      fixture.detectChanges();
      await new Promise(process.nextTick);
      fixture.detectChanges();
    }

    const passkeyProviderSetting = () =>
      fixture.debugElement.query(By.css('[aria-labelledby="passkey-provider-label"]'));

    const manageInSystemSettingsLink = () =>
      passkeyProviderSetting().query(By.css("button[bitButton]"));

    it("is visible when the app is registered", async () => {
      createComponent(DeviceType.MacOsDesktop);
      desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: true,
      });

      await init();

      expect(passkeyProviderSetting()).not.toBeNull();
    });

    it("is not visible when the app is not registered", async () => {
      createComponent(DeviceType.MacOsDesktop);

      await init();

      expect(passkeyProviderSetting()).toBeNull();
    });

    it.each([
      [true, "turnedOn"],
      [false, "turnedOff"],
    ])("shows the status when enabled is %s", async (enabled, status) => {
      createComponent(DeviceType.MacOsDesktop);
      desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled,
      });

      await init();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain(status);
      expect(
        passkeyProviderSetting()
          .query(By.css("[data-testid='settings-passkey-provider-state']"))
          .nativeElement.textContent.trim(),
      ).toBe(status);
      expect(manageInSystemSettingsLink().nativeElement.textContent).toContain(
        "manageInSystemSettings",
      );
      expect(passkeyProviderSetting().query(By.css("bit-switch"))).toBeNull();
    });

    it("calls managePasskeyProvider once when the button is clicked", async () => {
      await createRegisteredComponent(true);
      const manage = jest.spyOn(component as any, "managePasskeyProvider");

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(manage).toHaveBeenCalledTimes(1);
      expect(desktopAutofillService.openCredentialProviderSettings).toHaveBeenCalledTimes(1);
    });

    it("refreshes the status when the window regains focus", async () => {
      createComponent(DeviceType.MacOsDesktop);
      desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: false,
      });
      desktopAutofillService.getPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: true,
      });
      await init();

      window.dispatchEvent(new Event("focus"));
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
    });

    it("keeps refreshing the status on focus after a refresh fails", async () => {
      createComponent(DeviceType.MacOsDesktop);
      desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled: false,
      });
      desktopAutofillService.getPasskeyProviderState
        .mockRejectedValueOnce(new Error("IPC failed"))
        .mockResolvedValueOnce({ registered: true, enabled: true });
      await init();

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

    async function createRegisteredComponent(enabled: boolean) {
      createComponent(DeviceType.MacOsDesktop);
      desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
        registered: true,
        enabled,
      });
      await init();
    }

    it("asks to turn on Bitwarden when it is off", async () => {
      await createRegisteredComponent(false);
      desktopAutofillService.requestEnableCredentialProvider.mockResolvedValue(true);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);
      fixture.detectChanges();

      expect(passkeyProviderSetting().nativeElement.textContent).toContain("turnedOn");
      expect(desktopAutofillService.openCredentialProviderSettings).not.toHaveBeenCalled();
    });

    it("opens the system settings when the OS cannot ask to turn on Bitwarden", async () => {
      await createRegisteredComponent(false);
      desktopAutofillService.requestEnableCredentialProvider.mockResolvedValue(undefined);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(desktopAutofillService.openCredentialProviderSettings).toHaveBeenCalled();
    });

    it("describes the link with a hint that it may open the system settings", async () => {
      await createRegisteredComponent(false);

      const describedBy: string =
        manageInSystemSettingsLink().nativeElement.getAttribute("aria-describedby");
      const descriptions = describedBy
        .split(" ")
        .map((id) => fixture.nativeElement.querySelector(`#${id}`).textContent);

      expect(descriptions).toContainEqual(expect.stringContaining("mayOpenSystemSettings"));
    });

    it("opens the system settings when Bitwarden is on", async () => {
      await createRegisteredComponent(true);

      manageInSystemSettingsLink().nativeElement.click();
      await new Promise(process.nextTick);

      expect(desktopAutofillService.requestEnableCredentialProvider).not.toHaveBeenCalled();
      expect(desktopAutofillService.openCredentialProviderSettings).toHaveBeenCalled();
    });
  });

  describe("DuckDuckGo integration", () => {
    afterEach(() => fixture.destroy());

    function render(deviceType: DeviceType) {
      createComponent(deviceType);
      fixture.detectChanges();
    }

    const row = (): HTMLElement | null =>
      fixture.nativeElement.querySelector("#settings-row-duckDuckGoBrowserIntegration");

    it("toggles the DuckDuckGo form control from the switch on macOS", () => {
      render(DeviceType.MacOsDesktop);
      const ddgComponent = fixture.componentInstance as any;
      const saveSpy = jest
        .spyOn(ddgComponent, "saveDdgBrowserIntegration")
        .mockResolvedValue(undefined);

      const input: HTMLInputElement = row()!.querySelector(
        "bit-switch[formControlName='enableDuckDuckGoBrowserIntegration'] input[role='switch']",
      )!;
      const before = ddgComponent.form.value.enableDuckDuckGoBrowserIntegration;
      input.click();
      fixture.detectChanges();

      expect(ddgComponent.form.value.enableDuckDuckGoBrowserIntegration).toBe(!before);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    it("does not show the DuckDuckGo setting on other platforms", () => {
      render(DeviceType.WindowsDesktop);

      expect(row()).toBeNull();
    });
  });

  describe("sshAgentPromptBehavior valueChanges", () => {
    it("saves the new ssh agent prompt behavior value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.sshAgentPromptBehavior.setValue(SshAgentPromptType.Never);

      expect(desktopSettingsService.setSshAgentPromptBehavior).toHaveBeenLastCalledWith(
        SshAgentPromptType.Never,
      );
    });
  });

  describe("ssh agent switch", () => {
    it("follows the stored setting when it changes elsewhere", async () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.sshAgentEnabled$ = enabled$;
      await component.ngOnInit();
      expect(component["form"].value.enableSshAgent).toBe(false);

      enabled$.next(true);

      expect(component["form"].value.enableSshAgent).toBe(true);
    });

    it("does not save again when the setting it just saved comes back", async () => {
      const enabled$ = new BehaviorSubject(false);
      desktopSettingsService.sshAgentEnabled$ = enabled$;
      await component.ngOnInit();
      desktopSettingsService.setSshAgentEnabled.mockClear();

      component["form"].controls.enableSshAgent.setValue(true);
      await component["saveSshAgent"]();
      enabled$.next(true);

      expect(desktopSettingsService.setSshAgentEnabled).toHaveBeenCalledTimes(1);
    });
  });
});
