import { ChangeDetectionStrategy, Component, input, NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, NEVER, Observable, of } from "rxjs";

// Passthrough tab components so all tab content renders regardless of active tab
@Component({
  selector: "bit-tab-group",
  standalone: true,
  template: "<ng-content></ng-content>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockTabGroupComponent {}

@Component({
  selector: "bit-tab",
  standalone: true,
  template: "<ng-content></ng-content>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockTabComponent {
  readonly label = input<string>();
}

import { PremiumUpgradeDialogComponent } from "@bitwarden/angular/billing/components";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { DeviceType } from "@bitwarden/common/enums";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { StateService } from "@bitwarden/common/platform/abstractions/state.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { ThemeType } from "@bitwarden/common/platform/enums";
import { MessageSender } from "@bitwarden/common/platform/messaging";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { TabsModule, DialogRef, DialogService, ToastService } from "@bitwarden/components";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { AutoUnlockService } from "@bitwarden/unlock";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { SetPinComponent } from "../../auth/components/set-pin.component";
import { SshAgentPromptType } from "../../autofill/models/ssh-agent-setting";
import { DesktopAutofillSettingsService } from "../../autofill/services/desktop-autofill-settings.service";
import { DesktopAutofillService } from "../../autofill/services/desktop-autofill.service";
import { DesktopAutotypeMvpService } from "../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../autofill/services/desktop-autotype.service";
import { DesktopBiometricsService } from "../../key-management/biometrics/desktop.biometrics.service";
import * as enMessages from "../../locales/en/messages.json";
import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";
import { NativeMessagingManifestService } from "../services/native-messaging-manifest.service";

import { SettingsDialogComponent } from "./settings-dialog.component";

@Component({
  selector: "bit-session-timeout-settings",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSessionTimeoutSettingsComponent {
  readonly refreshTimeoutActionSettings = input<any>();
}

const makePolicy = (enabled: boolean) =>
  new Policy({
    id: "policy-id" as PolicyId,
    organizationId: "org-id",
    type: PolicyType.RemoveUnlockWithPin,
    data: null,
    enabled,
    revisionDate: new Date().toISOString(),
  });

describe("SettingsDialogComponent", () => {
  let component: SettingsDialogComponent;
  let fixture: ComponentFixture<SettingsDialogComponent>;
  let originalIpc: any;

  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  const biometricStateService = mock<BiometricStateService>();
  const policyService = mock<PolicyService>();
  const i18nService = mock<I18nService>();
  const autofillSettingsServiceAbstraction = mock<AutofillSettingsServiceAbstraction>();
  const desktopSettingsService = mock<DesktopSettingsService>();
  const domainSettingsService = mock<DomainSettingsService>();
  const desktopAutofillSettingsService = mock<DesktopAutofillSettingsService>();
  const themeStateService = mock<ThemeStateService>();
  const pinServiceAbstraction = mock<PinServiceAbstraction>();
  const desktopBiometricsService = mock<DesktopBiometricsService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const logService = mock<LogService>();
  const validationService = mock<ValidationService>();
  const messagingService = mock<MessagingService>();
  const keyService = mock<KeyService>();
  const autoUnlockService = mock<AutoUnlockService>();
  const dialogService = mock<DialogService>();
  const desktopAutotypeMvpService = mock<DesktopAutotypeMvpService>();
  const desktopAutotypeService = mock<DesktopAutotypeService>();
  const desktopAutofillService = mock<DesktopAutofillService>();
  const billingAccountProfileStateService = mock<BillingAccountProfileStateService>();
  const premiumUpgradeNudgeService = mock<PremiumUpgradeNudgeService>();
  const configService = mock<ConfigService>();
  const userVerificationService = mock<UserVerificationService>();
  const vaultCopyButtonsService = mock<VaultCopyButtonsService>();

  const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

  beforeEach(async () => {
    jest.clearAllMocks();

    originalIpc = (global as any).ipc;
    (global as any).ipc = {
      auth: {
        loginRequest: jest.fn(),
      },
      platform: {
        isDev: false,
        isWindowsStore: false,
        isSnapStore: false,
        powermonitor: {
          isLockMonitorAvailable: async () => false,
        },
      },
    };

    i18nService.supportedTranslationLocales = [];
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [],
      providers: [
        {
          provide: AutofillSettingsServiceAbstraction,
          useValue: autofillSettingsServiceAbstraction,
        },
        { provide: AccountService, useValue: accountService },
        { provide: BiometricStateService, useValue: biometricStateService },
        { provide: ConfigService, useValue: configService },
        {
          provide: DesktopAutofillSettingsService,
          useValue: desktopAutofillSettingsService,
        },
        { provide: DesktopBiometricsService, useValue: desktopBiometricsService },
        { provide: DesktopSettingsService, useValue: desktopSettingsService },
        { provide: DomainSettingsService, useValue: domainSettingsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: LogService, useValue: logService },
        { provide: MessageSender, useValue: mock<MessageSender>() },
        {
          provide: NativeMessagingManifestService,
          useValue: mock<NativeMessagingManifestService>(),
        },
        { provide: KeyService, useValue: keyService },
        { provide: AutoUnlockService, useValue: autoUnlockService },
        { provide: PinServiceAbstraction, useValue: pinServiceAbstraction },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PolicyService, useValue: policyService },
        { provide: StateService, useValue: mock<StateService>() },
        { provide: ThemeStateService, useValue: themeStateService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
        { provide: ValidationService, useValue: validationService },
        { provide: MessagingService, useValue: messagingService },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: DesktopAutotypeMvpService, useValue: desktopAutotypeMvpService },
        { provide: DesktopAutotypeService, useValue: desktopAutotypeService },
        { provide: DesktopAutofillService, useValue: desktopAutofillService },
        { provide: BillingAccountProfileStateService, useValue: billingAccountProfileStateService },
        { provide: PremiumUpgradeNudgeService, useValue: premiumUpgradeNudgeService },
        { provide: VaultCopyButtonsService, useValue: vaultCopyButtonsService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    TestBed.overrideComponent(SettingsDialogComponent, {
      add: {
        imports: [MockSessionTimeoutSettingsComponent, MockTabGroupComponent, MockTabComponent],
        providers: [
          {
            provide: DialogService,
            useValue: dialogService,
          },
        ],
      },
      remove: {
        imports: [SessionTimeoutSettingsComponent, TabsModule],
        providers: [DialogService],
      },
    });

    // Mocks must be set up before fixture.detectChanges() because pinEnabled is
    // defined at class level and toSignal() subscribes during construction.
    desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    biometricStateService.promptAutomatically$.mockReturnValue(of(false));
    autofillSettingsServiceAbstraction.clearClipboardDelay$ = of(null);
    desktopSettingsService.minimizeOnCopy$ = of(false);
    desktopSettingsService.runInBackground$ = of(false);
    desktopSettingsService.openAtLogin$ = of(false);
    desktopSettingsService.hardwareAcceleration$ = of(false);
    desktopSettingsService.sshAgentEnabled$ = of(false);
    desktopSettingsService.sshAgentPromptBehavior$ = of(SshAgentPromptType.Always);
    desktopSettingsService.preventScreenshots$ = of(false);
    domainSettingsService.showFavicons$ = of(false);
    desktopAutofillSettingsService.enableDuckDuckGoBrowserIntegration$ = of(false);
    themeStateService.selectedTheme$ = of(ThemeType.System);
    i18nService.userSetLocale$ = of("en");
    pinServiceAbstraction.isPinSet.mockResolvedValue(false);
    policyService.policiesByType$.mockReturnValue(of([null]));
    desktopAutotypeMvpService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeMvpService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "B"]);
    desktopAutotypeService.autotypeEnabledUserSetting$ = of(false);
    desktopAutotypeService.autotypeKeyboardShortcut$ = of(["Control", "Alt", "G"]);
    billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(of(false));
    configService.getFeatureFlag$.mockReturnValue(of(false));
    vaultCopyButtonsService.showQuickCopyActions$ = of(false);
    desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });

    fixture = TestBed.createComponent(SettingsDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    (global as any).ipc = originalIpc;
  });

  it("pin enabled when RemoveUnlockWithPin policy is not set", async () => {
    // @ts-strict-ignore
    policyService.policiesByType$.mockReturnValue(of([null]));

    await component.ngOnInit();

    expect((component as any).pinEnabled()).toBe(true);
  });

  it("pin enabled when RemoveUnlockWithPin policy is disabled", async () => {
    const policy = makePolicy(false);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    await component.ngOnInit();

    expect((component as any).pinEnabled()).toBe(true);
  });

  it("pin disabled when RemoveUnlockWithPin policy is enabled", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    await component.ngOnInit();

    expect((component as any).pinEnabled()).toBe(false);
  });

  it("pin visible when RemoveUnlockWithPin policy is not set", async () => {
    // @ts-strict-ignore
    policyService.policiesByType$.mockReturnValue(of([null]));

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("input[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("input");
    expect(pinInputElement.attributes).toMatchObject({
      type: "checkbox",
    });
  });

  it("pin visible when RemoveUnlockWithPin policy is disabled", async () => {
    const policy = makePolicy(false);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("input[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("input");
    expect(pinInputElement.attributes).toMatchObject({
      type: "checkbox",
    });
  });

  it("pin visible when RemoveUnlockWithPin policy is enabled and pin set", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));
    pinServiceAbstraction.isPinSet.mockResolvedValue(true);

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("input[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("input");
    expect(pinInputElement.attributes).toMatchObject({
      type: "checkbox",
    });
  });

  it("pin not visible when RemoveUnlockWithPin policy is enabled", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    // Re-trigger pinEnabled by re-emitting the active account so toSignal()
    // picks up the new policiesByType$ mock value.
    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("input[formControlName='pin']"));
    expect(pinInputElement).toBeNull();
  });

  describe("biometrics enabled", () => {
    beforeEach(() => {
      desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
      desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    });

    describe("windows desktop", () => {
      beforeEach(() => {
        platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

        // Recreate component to apply the correct device
        fixture = TestBed.createComponent(SettingsDialogComponent);
        component = fixture.componentInstance;
      });

      test.each([true, false])(
        `correct message display for require MP/PIN on app restart when pin is set, windows desktop, and policy is %s`,
        async (policyEnabled) => {
          const policy = makePolicy(policyEnabled);
          policyService.policiesByType$.mockReturnValue(of([policy]));
          platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);
          pinServiceAbstraction.isPinSet.mockResolvedValue(true);

          const account = await firstValueFrom(accountService.activeAccount$);
          accountService.activeAccountSubject.next(account);

          await component.ngOnInit();
          fixture.detectChanges();

          const textNodes = checkRequireMasterPasswordOnAppRestartElement(fixture);

          if (policyEnabled) {
            expect(textNodes).toContain("requireMasterPasswordOnAppRestart");
          } else {
            expect(textNodes).toContain("requireMasterPasswordOrPinOnAppRestart");
          }
        },
      );

      describe("users without a master password", () => {
        beforeEach(() => {
          userVerificationService.hasMasterPassword.mockResolvedValue(false);
        });

        it("displays require MP/PIN on app restart checkbox when pin is set", async () => {
          pinServiceAbstraction.isPinSet.mockResolvedValue(true);

          await component.ngOnInit();
          fixture.detectChanges();

          checkRequireMasterPasswordOnAppRestartElement(fixture);
        });

        it("does not display require MP/PIN on app restart checkbox when pin is not set", async () => {
          pinServiceAbstraction.isPinSet.mockResolvedValue(false);

          await component.ngOnInit();
          fixture.detectChanges();

          const requireMasterPasswordOnAppRestartInput = fixture.debugElement.query(
            By.css("input[formControlName='requireMasterPasswordOnAppRestart']"),
          );
          expect(requireMasterPasswordOnAppRestartInput).toBeNull();
        });
      });

      function checkRequireMasterPasswordOnAppRestartElement(
        fix: ComponentFixture<SettingsDialogComponent>,
      ) {
        const inputElement = fix.debugElement.query(
          By.css("input[formControlName='requireMasterPasswordOnAppRestart']"),
        );
        expect(inputElement).not.toBeNull();
        expect(inputElement.name).toBe("input");
        expect(inputElement.attributes).toMatchObject({
          type: "checkbox",
        });

        // Get text from the bit-label sibling within the same bit-form-control
        const formControlElement = inputElement.parent;
        const labelElement = formControlElement?.query(By.css("bit-label"));
        const textContent = labelElement?.nativeElement.textContent?.trim();
        return [textContent];
      }
    });

    describe("linux desktop", () => {
      beforeEach(() => {
        platformUtilsService.getDevice.mockReturnValue(DeviceType.LinuxDesktop);

        // Recreate component to apply the correct device
        fixture = TestBed.createComponent(SettingsDialogComponent);
        component = fixture.componentInstance;
      });

      afterEach(() => {
        platformUtilsService.getDevice.mockReset();
      });

      it("displays require MP on app restart checkbox with hint and warning callout when unchecked", async () => {
        userVerificationService.hasMasterPassword.mockResolvedValue(true);

        await component.ngOnInit();
        fixture.detectChanges();

        const input = fixture.debugElement.query(
          By.css("input[formControlName='requireMasterPasswordOnAppRestart']"),
        );
        expect(input).not.toBeNull();

        const formControl = input.parent;
        const hint = formControl?.query(By.css("bit-hint"));
        expect(hint?.nativeElement.textContent).toContain("requireMasterPasswordOnAppRestartDesc");

        expect(fixture.debugElement.query(By.css("bit-callout[type='warning']"))).toBeNull();

        (component as any).form.controls.requireMasterPasswordOnAppRestart.setValue(false);
        fixture.detectChanges();

        const callout = fixture.debugElement.query(By.css("bit-callout[type='warning']"));
        expect(callout).not.toBeNull();
        expect(callout.nativeElement.textContent).toContain(
          "requireMasterPasswordOnAppRestartWarning",
        );
      });

      it("does not display require MP/PIN on app restart checkbox without a master password or PIN", async () => {
        userVerificationService.hasMasterPassword.mockResolvedValue(false);
        pinServiceAbstraction.isPinSet.mockResolvedValue(false);

        await component.ngOnInit();
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(
            By.css("input[formControlName='requireMasterPasswordOnAppRestart']"),
          ),
        ).toBeNull();
      });
    });
  });

  describe("updatePinHandler", () => {
    afterEach(() => {
      jest.resetAllMocks();
    });

    test.each([true, false])(`handles thrown errors when updated pin to %s`, async (update) => {
      const error = new Error("Test error");
      jest.spyOn(component as any, "updatePin").mockRejectedValue(error);

      await component.ngOnInit();
      await (component as any).updatePinHandler(update);

      expect(logService.error).toHaveBeenCalled();
      expect((component as any).form.controls.pin.value).toBe(!update);
      expect(validationService.showError).toHaveBeenCalledWith(error);
      expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
    });

    describe("when updating to true", () => {
      it("sets pin form control to false when the PIN dialog is cancelled", async () => {
        jest.spyOn(SetPinComponent, "open").mockReturnValue(null);

        await component.ngOnInit();
        await (component as any).updatePinHandler(true);

        expect((component as any).form.controls.pin.value).toBe(false);
        expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      test.each([true, false])(
        `sets the pin form control to the dialog result`,
        async (dialogResult) => {
          const mockDialogRef = {
            closed: of(dialogResult),
          } as DialogRef<boolean>;
          jest.spyOn(SetPinComponent, "open").mockReturnValue(mockDialogRef);

          await component.ngOnInit();
          await (component as any).updatePinHandler(true);

          expect((component as any).form.controls.pin.value).toBe(dialogResult);
          expect(pinServiceAbstraction.unsetPin).not.toHaveBeenCalled();
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
        },
      );
    });

    describe("when updating to false", () => {
      it("sets the pin form control to false and clears vault timeout", async () => {
        await component.ngOnInit();
        await (component as any).updatePinHandler(false);

        expect((component as any).form.controls.pin.value).toBe(false);
        expect(pinServiceAbstraction.unsetPin).toHaveBeenCalled();
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      describe("when windows biometric v2 feature flag is enabled", () => {
        beforeEach(() => {
          keyService.userKey$.mockReturnValue(of(mockUserKey));
        });

        test.each([false, true])(
          "enrolls persistent biometric if needed, enrolled is %s",
          async (enrolled) => {
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(enrolled);

            await component.ngOnInit();
            (component as any).isWindows = true;
            (component as any).form.value.requireMasterPasswordOnAppRestart = true;
            (component as any).userHasMasterPassword.set(false);
            (component as any).supportsBiometric.set(true);
            (component as any).form.value.biometric = true;

            await (component as any).updatePinHandler(false);

            expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
              false,
            );
            expect((component as any).form.controls.pin.value).toBe(false);
            expect(pinServiceAbstraction.unsetPin).toHaveBeenCalled();
            expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");

            if (enrolled) {
              expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
            } else {
              expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
                mockUserId,
                mockUserKey,
              );
            }
          },
        );

        test.each([
          {
            userHasMasterPassword: true,
            supportsBiometric: false,
            biometric: false,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: true,
            supportsBiometric: false,
            biometric: false,
            requireMasterPasswordOnAppRestart: true,
          },
          {
            userHasMasterPassword: true,
            supportsBiometric: false,
            biometric: true,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: true,
            supportsBiometric: false,
            biometric: true,
            requireMasterPasswordOnAppRestart: true,
          },
          {
            userHasMasterPassword: true,
            supportsBiometric: true,
            biometric: false,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: true,
            supportsBiometric: true,
            biometric: false,
            requireMasterPasswordOnAppRestart: true,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: false,
            biometric: false,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: false,
            biometric: false,
            requireMasterPasswordOnAppRestart: true,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: false,
            biometric: true,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: false,
            biometric: true,
            requireMasterPasswordOnAppRestart: true,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: true,
            biometric: false,
            requireMasterPasswordOnAppRestart: false,
          },
          {
            userHasMasterPassword: false,
            supportsBiometric: true,
            biometric: false,
            requireMasterPasswordOnAppRestart: true,
          },
        ])(
          "does not enroll persistent biometric when conditions are not met: userHasMasterPassword=$userHasMasterPassword, supportsBiometric=$supportsBiometric, biometric=$biometric, requireMasterPasswordOnAppRestart=$requireMasterPasswordOnAppRestart",
          async ({
            userHasMasterPassword,
            supportsBiometric,
            biometric,
            requireMasterPasswordOnAppRestart,
          }) => {
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

            await component.ngOnInit();
            (component as any).isWindows = true;
            (component as any).form.value.requireMasterPasswordOnAppRestart =
              requireMasterPasswordOnAppRestart;
            (component as any).userHasMasterPassword.set(userHasMasterPassword);
            (component as any).supportsBiometric.set(supportsBiometric);
            (component as any).form.value.biometric = biometric;

            await (component as any).updatePinHandler(false);

            expect((component as any).form.controls.pin.value).toBe(false);
            expect(pinServiceAbstraction.unsetPin).toHaveBeenCalled();
            expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
            expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
          },
        );
      });

      describe("on linux", () => {
        beforeEach(() => {
          keyService.userKey$.mockReturnValue(of(mockUserKey));
        });

        const setUpUserWithoutMasterPassword = async () => {
          desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

          await component.ngOnInit();
          (component as any).isWindows = false;
          (component as any).isLinux = true;
          (component as any).form.value.requireMasterPasswordOnAppRestart = true;
          (component as any).userHasMasterPassword.set(false);
          (component as any).supportsBiometric.set(true);
          (component as any).form.value.biometric = true;
        };

        it("enrolls a persistent key when turning off PIN", async () => {
          await setUpUserWithoutMasterPassword();

          await (component as any).updatePinHandler(false);

          expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
            mockUserId,
            mockUserKey,
          );
          expect(pinServiceAbstraction.unsetPin).toHaveBeenCalled();
        });
      });
    });
  });

  describe("updateBiometricHandler", () => {
    afterEach(() => {
      jest.resetAllMocks();
    });

    test.each([true, false])(
      `handles thrown errors when updated biometrics to %s`,
      async (update) => {
        const error = new Error("Test error");
        jest.spyOn(component as any, "updateBiometric").mockRejectedValue(error);

        await component.ngOnInit();
        await (component as any).updateBiometricHandler(update);

        expect(logService.error).toHaveBeenCalled();
        expect((component as any).form.controls.biometric.value).toBe(false);
        expect(validationService.showError).toHaveBeenCalledWith(error);
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      },
    );

    describe("when updating to false", () => {
      it("deletes the stored biometric unlock key", async () => {
        await component.ngOnInit();

        await (component as any).updateBiometricHandler(false);

        expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
        );
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
          false,
          mockUserId,
        );
      });
    });

    describe("when updating to true", () => {
      beforeEach(async () => {
        await component.ngOnInit();
        (component as any).supportsBiometric.set(true);
        keyService.userKey$.mockReturnValue(of(mockUserKey));
      });

      it("calls services to clear biometrics when supportsBiometric is false", async () => {
        (component as any).supportsBiometric.set(false);
        await (component as any).updateBiometricHandler(true);

        expect((component as any).form.controls.biometric.value).toBe(false);
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalled();
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      test.each([true, false])(
        `launches a dialog and exits when man setup is needed, dialog result is %s`,
        async (dialogResult) => {
          dialogService.openSimpleDialog.mockResolvedValue(dialogResult);
          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.ManualSetupNeeded,
          );

          await (component as any).updateBiometricHandler(true);

          expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalled();
          expect(autoUnlockService.refreshAutoUnlockKey).not.toHaveBeenCalled();
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");

          if (dialogResult) {
            expect(platformUtilsService.launchUri).toHaveBeenCalledWith(
              "https://bitwarden.com/help/biometrics/",
            );
          } else {
            expect(platformUtilsService.launchUri).not.toHaveBeenCalled();
          }
        },
      );

      it("sets up biometrics when auto setup is needed", async () => {
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
          BiometricsStatus.AutoSetupNeeded,
        );
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );

        await (component as any).updateBiometricHandler(true);

        expect(desktopBiometricsService.setupBiometrics).toHaveBeenCalled();
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
          true,
          mockUserId,
        );
        expect((component as any).form.controls.biometric.value).toBe(true);
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      describe("windows test cases", () => {
        beforeEach(() => {
          platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);
          keyService.userKey$.mockReturnValue(of(mockUserKey));
          (component as any).isWindows = true;
          (component as any).isLinux = false;

          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.Available,
          );
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
            BiometricsStatus.Available,
          );
        });

        it("handles windows case", async () => {
          await (component as any).updateBiometricHandler(true);

          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
            true,
            mockUserId,
          );
          expect((component as any).form.controls.autoPromptBiometrics.value).toBe(false);
          expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(
            false,
            mockUserId,
          );
          expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
          expect((component as any).form.controls.biometric.value).toBe(true);
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
        });

        describe("when windows v2 biometrics is enabled", () => {
          beforeEach(() => {
            keyService.userKey$.mockReturnValue(of(mockUserKey));
          });

          it("when the user doesn't have a master password or a PIN set, allows biometric unlock on app restart", async () => {
            (component as any).userHasMasterPassword.set(false);
            (component as any).userHasPinSet.set(false);
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

            await (component as any).updateBiometricHandler(true);

            expect(keyService.userKey$).toHaveBeenCalledWith(mockUserId);
            expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
              mockUserId,
              mockUserKey,
            );
            expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
              false,
            );

            expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
              true,
              mockUserId,
            );
            expect((component as any).form.controls.autoPromptBiometrics.value).toBe(false);
            expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(
              false,
              mockUserId,
            );
            expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
            expect((component as any).form.controls.biometric.value).toBe(true);
            expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
          });

          // A failed persistent enrollment (e.g. a cancelled Windows Hello prompt) must not skip
          // storing the session biometric key, nor the validation that reverts the enabled flag.
          it("still stores the biometric unlock key when persistent enrollment fails", async () => {
            const enrollmentError = new Error("Windows Hello cancelled");
            (component as any).userHasMasterPassword.set(false);
            (component as any).userHasPinSet.set(false);
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);
            desktopBiometricsService.enrollPersistent.mockRejectedValue(enrollmentError);

            await (component as any).updateBiometricHandler(true);

            expect(validationService.showError).toHaveBeenCalledWith(enrollmentError);
            expect(
              desktopBiometricsService.setBiometricProtectedUnlockKeyForUser,
            ).toHaveBeenCalledWith(mockUserId, mockUserKey);
            expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
              true,
            );
            expect((component as any).form.controls.biometric.value).toBe(true);
          });

          it("disables biometric unlock when persistent enrollment fails", async () => {
            (component as any).userHasMasterPassword.set(false);
            (component as any).userHasPinSet.set(false);
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);
            desktopBiometricsService.enrollPersistent.mockRejectedValue(
              new Error("Windows Hello cancelled"),
            );
            desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
              BiometricsStatus.UnlockNeeded,
            );

            await (component as any).updateBiometricHandler(true);

            expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
              false,
              mockUserId,
            );
            expect((component as any).form.controls.biometric.value).toBe(false);
          });

          test.each([
            [true, true],
            [true, false],
            [false, true],
          ])(
            "when the userHasMasterPassword is %s and userHasPinSet is %s, require master password/PIN on app restart is the default setting",
            async (userHasMasterPassword, userHasPinSet) => {
              (component as any).userHasMasterPassword.set(userHasMasterPassword);
              (component as any).userHasPinSet.set(userHasPinSet);

              await (component as any).updateBiometricHandler(true);

              expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
              expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
                true,
              );
              expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
                mockUserId,
              );
              expect(
                desktopBiometricsService.setBiometricProtectedUnlockKeyForUser,
              ).toHaveBeenCalledWith(mockUserId, mockUserKey);

              expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
                true,
                mockUserId,
              );
              expect((component as any).form.controls.autoPromptBiometrics.value).toBe(false);
              expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(
                false,
                mockUserId,
              );
              expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
              expect((component as any).form.controls.biometric.value).toBe(true);
              expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
            },
          );
        });
      });

      it("disables biometric unlock when storing the key fails", async () => {
        keyService.userKey$.mockReturnValue(of(mockUserKey));
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.setBiometricProtectedUnlockKeyForUser.mockRejectedValue(
          new Error("Keychain unavailable"),
        );

        await (component as any).updateBiometricHandler(true);

        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect((component as any).form.controls.biometric.value).toBe(false);
      });

      // Touch ID always persists the key, so the enrolled key id must be recorded.
      it("enrolls the persistent biometric key on mac", async () => {
        keyService.userKey$.mockReturnValue(of(mockUserKey));
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );
        component["isWindows"] = false;
        component["isLinux"] = false;
        component["isMac"] = true;

        await (component as any).updateBiometricHandler(true);

        expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect((component as any).form.controls.biometric.value).toBe(true);
      });

      // The key stored before enrollment still unlocks, so a failed enrollment is not fatal.
      it("keeps biometric unlock enabled when enrollment fails on mac", async () => {
        const enrollmentError = new Error("Touch ID unavailable");
        keyService.userKey$.mockReturnValue(of(mockUserKey));
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );
        desktopBiometricsService.enrollPersistent.mockRejectedValue(enrollmentError);
        component["isWindows"] = false;
        component["isLinux"] = false;
        component["isMac"] = true;

        await (component as any).updateBiometricHandler(true);

        expect(validationService.showError).toHaveBeenCalledWith(enrollmentError);
        expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalledWith(
          false,
          mockUserId,
        );
        expect((component as any).form.controls.biometric.value).toBe(true);
      });

      it("handles linux case", async () => {
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );

        (component as any).isWindows = false;
        (component as any).isLinux = true;
        await (component as any).updateBiometricHandler(true);

        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
          true,
          mockUserId,
        );
        expect((component as any).form.controls.autoPromptBiometrics.value).toBe(false);
        expect(biometricStateService.setPromptAutomatically).toHaveBeenCalledWith(
          false,
          mockUserId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
        expect((component as any).form.controls.biometric.value).toBe(true);
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });

      describe("linux test cases", () => {
        beforeEach(() => {
          keyService.userKey$.mockReturnValue(of(mockUserKey));
          (component as any).isWindows = false;
          (component as any).isLinux = true;

          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.Available,
          );
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
            BiometricsStatus.Available,
          );
        });

        it("when the user doesn't have a master password or a PIN set, allows biometric unlock on app restart", async () => {
          (component as any).userHasMasterPassword.set(false);
          (component as any).userHasPinSet.set(false);
          desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

          await (component as any).updateBiometricHandler(true);

          expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
            mockUserId,
            mockUserKey,
          );
          expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
            false,
          );
        });

        it("when the user has a master password, requires it on app restart by default", async () => {
          (component as any).userHasMasterPassword.set(true);
          (component as any).userHasPinSet.set(false);

          await (component as any).updateBiometricHandler(true);

          expect(desktopBiometricsService.enrollPersistent).not.toHaveBeenCalled();
          expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
            true,
          );
        });
      });

      // The status check fails while the key is deleted, which unchecks the box (PM-45438).
      it.each([
        { platform: "windows", isWindows: true, isLinux: false },
        { platform: "linux", isWindows: false, isLinux: true },
      ])(
        "checks the biometrics status only after the key is deleted and stored again on $platform",
        async ({ isWindows, isLinux }) => {
          (component as any).isWindows = isWindows;
          (component as any).isLinux = isLinux;
          (component as any).userHasMasterPassword.set(true);
          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.Available,
          );
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
            BiometricsStatus.Available,
          );
          let resolveDelete!: () => void;
          desktopBiometricsService.deleteBiometricUnlockKeyForUser.mockReturnValue(
            new Promise((resolve) => (resolveDelete = resolve)),
          );

          const update = (component as any).updateBiometricHandler(true);
          await new Promise((resolve) => setTimeout(resolve));

          expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
            mockUserId,
          );
          expect(desktopBiometricsService.getBiometricsStatusForUser).not.toHaveBeenCalled();

          resolveDelete();
          await update;

          const [lastStoreOrder] =
            desktopBiometricsService.setBiometricProtectedUnlockKeyForUser.mock.invocationCallOrder.slice(
              -1,
            );
          const [statusCheckOrder] =
            desktopBiometricsService.getBiometricsStatusForUser.mock.invocationCallOrder;
          expect(statusCheckOrder).toBeGreaterThan(lastStoreOrder);
          expect((component as any).form.controls.biometric.value).toBe(true);
        },
      );

      it.each([
        BiometricsStatus.UnlockNeeded,
        BiometricsStatus.HardwareUnavailable,
        BiometricsStatus.AutoSetupNeeded,
        BiometricsStatus.ManualSetupNeeded,
        BiometricsStatus.PlatformUnsupported,
        BiometricsStatus.DesktopDisconnected,
        BiometricsStatus.NotEnabledLocally,
        BiometricsStatus.NotEnabledInConnectedDesktopApp,
      ])(
        `disables biometric when biometrics status check for the user returns %s`,
        async (status) => {
          desktopBiometricsService.getBiometricsStatus.mockResolvedValue(
            BiometricsStatus.Available,
          );
          desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(status);

          await (component as any).updateBiometricHandler(true);

          expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalledWith(mockUserId);
          expect((component as any).form.controls.biometric.value).toBe(false);
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledWith(
            true,
            mockUserId,
          );
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenCalledTimes(2);
          expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
            false,
            mockUserId,
          );
          expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
        },
      );
    });

    describe("when updating to false", () => {
      it("calls services to clear biometrics", async () => {
        await component.ngOnInit();
        await (component as any).updateBiometricHandler(false);

        expect((component as any).form.controls.biometric.value).toBe(false);
        expect(biometricStateService.setBiometricUnlockEnabled).toHaveBeenLastCalledWith(
          false,
          mockUserId,
        );
        expect(autoUnlockService.refreshAutoUnlockKey).toHaveBeenCalled();
        expect(messagingService.send).toHaveBeenCalledWith("redrawMenu");
      });
    });
  });

  describe("updateRequireMasterPasswordOnAppRestartHandler", () => {
    beforeEach(() => {
      jest.clearAllMocks();

      keyService.userKey$.mockReturnValue(of(mockUserKey));
    });

    test.each([true, false])(`handles thrown errors when updated to %s`, async (update) => {
      const error = new Error("Test error");
      jest
        .spyOn(component as any, "updateRequireMasterPasswordOnAppRestart")
        .mockRejectedValue(error);

      await component.ngOnInit();
      await (component as any).updateRequireMasterPasswordOnAppRestartHandler(update, mockUserId);

      expect(logService.error).toHaveBeenCalled();
      expect(validationService.showError).toHaveBeenCalledWith(error);
    });

    describe("when updating to true", () => {
      it("calls the biometrics service to clear and reset biometric key", async () => {
        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(true, mockUserId);

        expect(keyService.userKey$).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.deleteBiometricUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
        );
        expect(desktopBiometricsService.setBiometricProtectedUnlockKeyForUser).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
      });
    });

    describe("when updating to false", () => {
      it("doesn't enroll persistent biometric if already enrolled", async () => {
        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(false, mockUserId);

        expect(keyService.userKey$).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
          false,
        );
        expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
      });
    });

    describe("when updating to false on linux", () => {
      beforeEach(() => {
        (component as any).isLinux = true;
      });

      it("enrolls persistent biometric if not already enrolled", async () => {
        await component.ngOnInit();
        await (component as any).updateRequireMasterPasswordOnAppRestartHandler(false, mockUserId);

        expect(keyService.userKey$).toHaveBeenCalledWith(mockUserId);
        expect(desktopBiometricsService.enrollPersistent).toHaveBeenCalledWith(
          mockUserId,
          mockUserKey,
        );
        expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
          false,
        );
      });
    });
  });

  describe("desktop autotype", () => {
    it("autotype should be hidden on mac os", async () => {
      // Set OS
      platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);

      // Recreate component to apply the correct device
      fixture = TestBed.createComponent(SettingsDialogComponent);
      component = fixture.componentInstance;

      await component.ngOnInit();
      fixture.detectChanges();

      // `enableAutotype` input shouldn't be found
      const enableAutotypeInput = fixture.debugElement.query(
        By.css("input[formControlName='enableAutotype']"),
      );
      expect(enableAutotypeInput).toBeNull();

      // `showEnableAutotype` signal should be false
      expect((component as any).showEnableAutotype()).toBe(false);

      // `enableAutotypeGa` input shouldn't be found
      const enableAutotypeGaInput = fixture.debugElement.query(
        By.css("input[formControlName='enableAutotypeGa']"),
      );
      expect(enableAutotypeGaInput).toBeNull();

      // `showEnableAutotypeGa` signal should be false
      expect((component as any).showEnableAutotypeGa()).toBe(false);
    });

    describe("flag-driven visibility on windows", () => {
      function mockAutotypeFlags(mvpEnabled: boolean, gaEnabled: boolean) {
        configService.getFeatureFlag$.mockImplementation((flag) => {
          if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
            return of(gaEnabled);
          }
          if (flag === FeatureFlag.WindowsDesktopAutotype) {
            return of(mvpEnabled);
          }
          // The rendered premium badge queries its rollout flag; keep it off here.
          if (flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths) {
            return of(false);
          }
          throw new Error(`Unexpected feature flag requested in test: ${flag}`);
        });
      }

      beforeEach(() => {
        // `isWindows` is captured in the constructor, so the device must be set before
        // the component is created.
        platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

        fixture = TestBed.createComponent(SettingsDialogComponent);
        component = fixture.componentInstance;
      });

      it("shows the enable autotype control when the MVP flag is enabled", async () => {
        mockAutotypeFlags(true, false);
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(true);
        expect(
          fixture.debugElement.query(By.css("input[formControlName='enableAutotype']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype control when the feature flag is disabled", async () => {
        // The top-level `beforeEach` already mocks every feature flag as false.
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotype()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("input[formControlName='enableAutotype']")),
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
          fixture.debugElement.query(By.css("input[formControlName='enableAutotypeGa']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype GA control when the feature flag is disabled", async () => {
        // The top-level `beforeEach` already mocks every feature flag as false.
        await component.ngOnInit();
        fixture.detectChanges();

        expect((component as any).showEnableAutotypeGa()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("input[formControlName='enableAutotypeGa']")),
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

    describe("upgrade nudge on windows", () => {
      const mvpRow = {
        row: "MVP",
        mvpEnabled: true,
        gaEnabled: false,
        controlName: "enableAutotype",
        labelKey: "enableAutotypeShortcutPreview",
        shortcut: "Ctrl + Alt + B",
        autotypeService: desktopAutotypeMvpService,
      } as const;
      const gaRow = {
        row: "GA",
        mvpEnabled: false,
        gaEnabled: true,
        controlName: "enableAutotypeGa",
        labelKey: "enableAutotypeGaShortcut",
        shortcut: "Ctrl + Alt + G",
        autotypeService: desktopAutotypeService,
      } as const;

      async function renderAutotypeRow({
        mvpEnabled,
        gaEnabled,
        rolloutFlag$,
        hasPremium$,
      }: {
        mvpEnabled: boolean;
        gaEnabled: boolean;
        rolloutFlag$: Observable<boolean>;
        hasPremium$: Observable<boolean>;
      }) {
        platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);
        configService.getFeatureFlag$.mockImplementation((flag) => {
          if (flag === FeatureFlag.WindowsDesktopAutotype) {
            return of(mvpEnabled);
          }
          if (flag === FeatureFlag.WindowsDesktopAutotypeGA) {
            return of(gaEnabled);
          }
          if (flag === FeatureFlag.PM42214_FeatureBasedUpgradePaths) {
            return rolloutFlag$;
          }
          return of(false);
        });
        billingAccountProfileStateService.hasPremiumFromAnySource$.mockReturnValue(hasPremium$);

        fixture = TestBed.createComponent(SettingsDialogComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await new Promise(process.nextTick);
        const checkNoChanges = false;
        fixture.detectChanges(checkNoChanges);
        fixture.detectChanges();
      }

      function autotypeRow(controlName: string): HTMLElement {
        return fixture.debugElement
          .query(By.css(`input[formControlName='${controlName}']`))
          .nativeElement.closest("bit-form-control");
      }

      function autotypeRowContent(controlName: string): HTMLLabelElement {
        return autotypeRow(controlName).querySelector("label");
      }

      function autotypeUpgradeButton(controlName: string): HTMLButtonElement | null {
        return (
          autotypeRow(controlName).querySelector("app-premium-badge")?.closest("button") ?? null
        );
      }

      function autotypeRowLabel(controlName: string): string {
        return autotypeRow(controlName)
          .querySelector("bit-label")
          .textContent.replace(/\s+/g, " ")
          .trim();
      }

      async function click(element: Element) {
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
        await new Promise(process.nextTick);
        fixture.detectChanges();
      }

      describe.each([mvpRow, gaRow])(
        "$row row",
        ({ mvpEnabled, gaEnabled, controlName, labelKey, shortcut, autotypeService }) => {
          describe("for a free user with the rollout flag on", () => {
            beforeEach(async () => {
              await renderAutotypeRow({
                mvpEnabled,
                gaEnabled,
                rolloutFlag$: of(true),
                hasPremium$: of(false),
              });
            });

            it("opens the Autotype nudge when the Premium label is clicked", async () => {
              await click(
                autotypeRow(controlName).querySelector("app-premium-badge app-premium-pill"),
              );

              expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(
                1,
              );
              expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledWith({
                titleKey: "autotypeUpgradeTitle",
                descriptionKey: "autotypeUpgradeDescription",
                unlockedFeatureKeys: [
                  "autotypeUnlockConnectApps",
                  "autotypeUnlockFillInstantly",
                  "autotypeUnlockSaveTime",
                ],
                checkoutFeatureNameKey: "autotypeFeatureName",
              });
            });

            it("opens the Autotype nudge when the row's content is clicked and leaves the checkbox disabled", async () => {
              await click(autotypeRowContent(controlName));

              expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(
                1,
              );
              expect((component as any).form.controls[controlName].disabled).toBe(true);
              expect(autotypeService.setAutotypeEnabledState).not.toHaveBeenCalled();
            });

            it("does not open the Autotype nudge when the empty space beside the row's content is clicked", async () => {
              await click(autotypeRow(controlName));

              expect(
                premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge,
              ).not.toHaveBeenCalled();
            });

            it("labels the row Enable app autofill and shows no shortcut", () => {
              expect(autotypeRowLabel(controlName)).toContain("enableAppAutofill");
              expect(autotypeRowLabel(controlName)).not.toContain("enableAppAutofillShortcut");
              expect(autotypeRowLabel(controlName)).not.toContain(labelKey);
              expect(autotypeRow(controlName).querySelector("code")).toBeNull();
            });

            it("keeps pointer events off the disabled checkbox", () => {
              const checkbox = autotypeRow(controlName).querySelector("input[type='checkbox']");

              expect(checkbox.classList).toContain("disabled:tw-pointer-events-none");
            });

            it("wraps the Premium label in a button that takes keyboard focus", () => {
              const button = autotypeUpgradeButton(controlName);

              expect(button).not.toBeNull();
              expect(button.type).toBe("button");
              expect(button.disabled).toBe(false);
              expect(button.tabIndex).toBe(0);

              button.focus();

              expect(document.activeElement).toBe(button);
            });

            it("names the button as opening the Premium upgrade dialog", () => {
              const button = autotypeUpgradeButton(controlName);

              expect(button.getAttribute("aria-label")).toBe("upgradeToPremium");
              expect(button.getAttribute("aria-haspopup")).toBe("dialog");
            });

            it("opens the Autotype nudge once when the button is clicked and leaves the checkbox disabled", async () => {
              await click(autotypeUpgradeButton(controlName));

              expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).toHaveBeenCalledTimes(
                1,
              );
              expect((component as any).form.controls[controlName].disabled).toBe(true);
              expect(autotypeService.setAutotypeEnabledState).not.toHaveBeenCalled();
            });

            it("keeps the checkbox as the control the row's label belongs to", () => {
              const checkbox = autotypeRow(controlName).querySelector("input[type='checkbox']");

              expect(autotypeRowContent(controlName).control).toBe(checkbox);
            });
          });

          it("labels a free user's row Enable app autofill shortcut with the shortcut when the stored setting is on", async () => {
            autotypeService.autotypeEnabledUserSetting$ = of(true);
            await renderAutotypeRow({
              mvpEnabled,
              gaEnabled,
              rolloutFlag$: of(true),
              hasPremium$: of(false),
            });
            const checkbox: HTMLInputElement =
              autotypeRow(controlName).querySelector("input[type='checkbox']");

            expect(checkbox.checked).toBe(true);
            expect(checkbox.disabled).toBe(true);
            expect(autotypeRowLabel(controlName)).toContain(
              `enableAppAutofillShortcut ${shortcut}`,
            );
          });

          it("gives a free user whose stored setting is on the upgrade button and no shortcut hint", async () => {
            autotypeService.autotypeEnabledUserSetting$ = of(true);
            await renderAutotypeRow({
              mvpEnabled,
              gaEnabled,
              rolloutFlag$: of(true),
              hasPremium$: of(false),
            });

            expect(autotypeUpgradeButton(controlName)).not.toBeNull();
            expect(autotypeRow(controlName).querySelector("bit-hint")).toBeNull();
          });

          it("adds no button to the row before the Premium status is known", async () => {
            await renderAutotypeRow({
              mvpEnabled,
              gaEnabled,
              rolloutFlag$: of(true),
              hasPremium$: NEVER,
            });

            expect(autotypeRow(controlName).querySelector("button")).toBeNull();
          });

          describe("for a Premium user with the rollout flag on", () => {
            beforeEach(async () => {
              await renderAutotypeRow({
                mvpEnabled,
                gaEnabled,
                rolloutFlag$: of(true),
                hasPremium$: of(true),
              });
            });

            it("labels the row Enable app autofill with no shortcut or badge while it is off", () => {
              const row = autotypeRow(controlName);

              expect(autotypeRowLabel(controlName)).toBe("enableAppAutofill");
              expect(row.querySelector("code")).toBeNull();
              expect(row.querySelector("app-premium-badge *")).toBeNull();
            });

            it("adds no button to the row", () => {
              expect(autotypeRow(controlName).querySelector("button")).toBeNull();
            });

            it("turns on from a click on the row's content without the nudge", async () => {
              await click(autotypeRowContent(controlName));

              expect(
                premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge,
              ).not.toHaveBeenCalled();
              expect(autotypeService.setAutotypeEnabledState).toHaveBeenCalledTimes(1);
              expect(autotypeService.setAutotypeEnabledState).toHaveBeenCalledWith(true);
            });

            it("labels the row Enable app autofill shortcut with the shortcut once it is on", async () => {
              await click(autotypeRowContent(controlName));

              expect(autotypeRowLabel(controlName)).toBe(`enableAppAutofillShortcut ${shortcut}`);
              expect(autotypeRow(controlName).querySelector("bit-hint").textContent).toContain(
                "editShortcut",
              );
            });
          });
        },
      );

      it.each([
        { state: "off", rolloutFlag$: of(false) },
        { state: "not loaded yet", rolloutFlag$: NEVER },
      ])(
        "does not open the Autotype nudge on a row click while the rollout flag is $state",
        async ({ rolloutFlag$ }) => {
          await renderAutotypeRow({ ...gaRow, rolloutFlag$, hasPremium$: of(false) });

          await click(autotypeRowContent(gaRow.controlName));

          expect(premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge).not.toHaveBeenCalled();
          expect(dialogService.open).not.toHaveBeenCalled();
        },
      );

      it.each([mvpRow, gaRow])(
        "keeps today's label and shortcut on the $row row while the rollout flag is off",
        async ({ mvpEnabled, gaEnabled, controlName, labelKey, shortcut }) => {
          await renderAutotypeRow({
            mvpEnabled,
            gaEnabled,
            rolloutFlag$: of(false),
            hasPremium$: of(false),
          });

          expect(autotypeRowLabel(controlName)).toContain(`${labelKey} ${shortcut}`);
        },
      );

      it.each([mvpRow, gaRow])(
        "keeps the Upgrade badge as the $row row's only button while the rollout flag is off",
        async ({ mvpEnabled, gaEnabled, controlName }) => {
          await renderAutotypeRow({
            mvpEnabled,
            gaEnabled,
            rolloutFlag$: of(false),
            hasPremium$: of(false),
          });
          const buttons = autotypeRow(controlName).querySelectorAll("button");

          expect(buttons).toHaveLength(1);
          expect(buttons[0].closest("app-premium-badge")).not.toBeNull();
          expect(autotypeUpgradeButton(controlName)).toBeNull();
        },
      );

      it("keeps the Upgrade badge opening the existing Premium dialog while the rollout flag is off", async () => {
        await renderAutotypeRow({ ...gaRow, rolloutFlag$: of(false), hasPremium$: of(false) });
        const badgeButton = autotypeRow(gaRow.controlName).querySelector(
          "app-premium-badge button",
        );

        await click(badgeButton);

        expect(badgeButton.textContent).toContain("upgrade");
        expect(dialogService.open).toHaveBeenCalledWith(
          PremiumUpgradeDialogComponent,
          expect.anything(),
        );
      });

      it("enables both Autotype checkboxes in place when Premium arrives", async () => {
        const hasPremium$ = new BehaviorSubject(false);
        await renderAutotypeRow({ ...gaRow, rolloutFlag$: of(true), hasPremium$ });
        const controls = (component as any).form.controls;
        expect(controls.enableAutotype.disabled).toBe(true);
        expect(controls.enableAutotypeGa.disabled).toBe(true);

        hasPremium$.next(true);
        fixture.detectChanges();

        expect(autotypeRowLabel(gaRow.controlName)).toBe("enableAppAutofill");
        expect(controls.enableAutotype.enabled).toBe(true);
        expect(controls.enableAutotypeGa.enabled).toBe(true);
      });

      it("removes the upgrade button in place when Premium arrives", async () => {
        const hasPremium$ = new BehaviorSubject(false);
        await renderAutotypeRow({ ...gaRow, rolloutFlag$: of(true), hasPremium$ });
        expect(autotypeUpgradeButton(gaRow.controlName)).not.toBeNull();

        hasPremium$.next(true);
        fixture.detectChanges();

        expect(autotypeUpgradeButton(gaRow.controlName)).toBeNull();
      });

      it("offers no upgrade button when Premium lapses and the checkbox stays enabled", async () => {
        const hasPremium$ = new BehaviorSubject(true);
        await renderAutotypeRow({ ...gaRow, rolloutFlag$: of(true), hasPremium$ });

        hasPremium$.next(false);
        fixture.detectChanges();

        expect((component as any).form.controls.enableAutotypeGa.enabled).toBe(true);
        expect(autotypeUpgradeButton(gaRow.controlName)).toBeNull();
      });

      it("defines every key the Autotype row and nudge use", () => {
        const keys = [
          "enableAppAutofill",
          "enableAppAutofillShortcut",
          "autotypeUpgradeTitle",
          "autotypeUpgradeDescription",
          "autotypeUnlockConnectApps",
          "autotypeUnlockFillInstantly",
          "autotypeUnlockSaveTime",
          "autotypeFeatureName",
          "upgradeToPremium",
        ];
        const messages: Record<string, { message?: string }> = enMessages;

        expect(keys.filter((key) => !messages[key]?.message)).toEqual([]);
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

    function createComponent(deviceType: DeviceType) {
      // `isMac` is captured in the constructor, so the device must be set before the component is
      // created.
      platformUtilsService.getDevice.mockReturnValue(deviceType);
      fixture = TestBed.createComponent(SettingsDialogComponent);
      component = fixture.componentInstance;
    }

    /** Runs `ngOnInit` once, through change detection, and renders the result. */
    async function init() {
      fixture.detectChanges();
      await new Promise(process.nextTick);
      fixture.detectChanges();
    }

    const passkeyProviderSetting = () =>
      fixture.debugElement.query(By.css('[aria-labelledby="passkey-provider-label"]'));

    const manageInSystemSettingsLink = () =>
      passkeyProviderSetting().query(By.css("button[bitLink]"));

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

  describe("quick copy actions", () => {
    it("renders the quick copy actions checkbox", async () => {
      await component.ngOnInit();
      fixture.detectChanges();

      const showQuickCopyActionsInput = fixture.debugElement.query(
        By.css("input[formControlName='showQuickCopyActions']"),
      );
      expect(showQuickCopyActionsInput).not.toBeNull();
      expect(showQuickCopyActionsInput.attributes).toMatchObject({
        type: "checkbox",
      });
    });

    test.each([true, false])(
      "initializes the form control from the stored setting when it is %s",
      async (stored) => {
        vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

        await component.ngOnInit();

        expect(component["form"].controls.showQuickCopyActions.value).toBe(stored);
      },
    );

    test.each([true, false])("saves the new value when set to %s", async (value) => {
      await component.ngOnInit();

      component["form"].controls.showQuickCopyActions.setValue(value);
      await component.saveQuickCopyActions();

      expect(vaultCopyButtonsService.setShowQuickCopyActions).toHaveBeenLastCalledWith(value);
    });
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

  describe("sshAgentPromptBehavior valueChanges", () => {
    it("saves the new ssh agent prompt behavior value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.sshAgentPromptBehavior.setValue(SshAgentPromptType.Never);

      expect(desktopSettingsService.setSshAgentPromptBehavior).toHaveBeenLastCalledWith(
        SshAgentPromptType.Never,
      );
    });
  });

  describe("theme valueChanges", () => {
    it("saves the new theme value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.theme.setValue(ThemeType.Dark);

      expect(themeStateService.setSelectedTheme).toHaveBeenLastCalledWith(ThemeType.Dark);
    });
  });

  describe("locale valueChanges", () => {
    it("saves the new locale value when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.locale.setValue("fr");

      expect(i18nService.setLocale).toHaveBeenLastCalledWith("fr");
    });
  });
});
