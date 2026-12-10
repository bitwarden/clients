import { ChangeDetectionStrategy, Component, DebugElement, input } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { firstValueFrom, of } from "rxjs";

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { DeviceType } from "@bitwarden/common/enums";
import { PinServiceAbstraction } from "@bitwarden/common/key-management/pin/pin.service.abstraction";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { MessagingService } from "@bitwarden/common/platform/abstractions/messaging.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { ValidationService } from "@bitwarden/common/platform/abstractions/validation.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { DialogRef, DialogService } from "@bitwarden/components";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { AutoUnlockService } from "@bitwarden/unlock";

import { SetPinComponent } from "../../../../auth/components/set-pin.component";
import { DesktopBiometricsService } from "../../../../key-management/biometrics/desktop.biometrics.service";

import { SecuritySettingsComponent } from "./security-settings.component";

@Component({
  selector: "bit-session-timeout-settings",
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

/** Walks up from a switch to its owning `bit-form-control`. */
function closestFormControl(el: DebugElement): DebugElement | null {
  let current: DebugElement | null = el.parent;
  while (current && current.name !== "bit-form-control") {
    current = current.parent;
  }
  return current;
}

describe("SecuritySettingsComponent", () => {
  let component: SecuritySettingsComponent;
  let fixture: ComponentFixture<SecuritySettingsComponent>;

  const mockUserId = Utils.newGuid() as UserId;
  const accountService: FakeAccountService = mockAccountServiceWith(mockUserId);
  const vaultTimeoutSettingsService = mock<VaultTimeoutSettingsService>();
  const biometricStateService = mock<BiometricStateService>();
  const policyService = mock<PolicyService>();
  const i18nService = mock<I18nService>();
  const pinServiceAbstraction = mock<PinServiceAbstraction>();
  const desktopBiometricsService = mock<DesktopBiometricsService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const logService = mock<LogService>();
  const validationService = mock<ValidationService>();
  const messagingService = mock<MessagingService>();
  const keyService = mock<KeyService>();
  const autoUnlockService = mock<AutoUnlockService>();
  const dialogService = mock<DialogService>();
  const userVerificationService = mock<UserVerificationService>();

  const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

  /**
   * The component reads the device while it is constructed. macOS is the default because it
   * skips the Windows/Linux handling of the app restart requirement.
   */
  const createComponent = (device: DeviceType = DeviceType.MacOsDesktop) => {
    platformUtilsService.getDevice.mockReturnValue(device);
    fixture = TestBed.createComponent(SecuritySettingsComponent);
    component = fixture.componentInstance;
  };

  beforeEach(async () => {
    jest.clearAllMocks();

    i18nService.t.mockImplementation((key: string) => key);

    TestBed.overrideComponent(SecuritySettingsComponent, {
      add: { imports: [MockSessionTimeoutSettingsComponent] },
      remove: { imports: [SessionTimeoutSettingsComponent] },
    });

    await TestBed.configureTestingModule({
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: AutoUnlockService, useValue: autoUnlockService },
        { provide: BiometricStateService, useValue: biometricStateService },
        { provide: DesktopBiometricsService, useValue: desktopBiometricsService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: KeyService, useValue: keyService },
        { provide: LogService, useValue: logService },
        { provide: MessagingService, useValue: messagingService },
        { provide: PinServiceAbstraction, useValue: pinServiceAbstraction },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: PolicyService, useValue: policyService },
        { provide: UserVerificationService, useValue: userVerificationService },
        { provide: ValidationService, useValue: validationService },
        { provide: VaultTimeoutSettingsService, useValue: vaultTimeoutSettingsService },
      ],
    }).compileComponents();

    // Set before the component is created: toSignal() subscribes during construction.
    desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);
    vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(false);
    biometricStateService.promptAutomatically$.mockReturnValue(of(false));
    pinServiceAbstraction.isPinSet.mockResolvedValue(false);
    policyService.policiesByType$.mockReturnValue(of([null]));

    createComponent();
    fixture.detectChanges();
  });

  it("pin enabled when RemoveUnlockWithPin policy is not set", async () => {
    // @ts-strict-ignore
    policyService.policiesByType$.mockReturnValue(of([null]));

    await component.ngOnInit();

    expect((component as any).pinAllowedByPolicy()).toBe(true);
  });

  it("pin enabled when RemoveUnlockWithPin policy is disabled", async () => {
    const policy = makePolicy(false);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    await component.ngOnInit();

    expect((component as any).pinAllowedByPolicy()).toBe(true);
  });

  it("pin disabled when RemoveUnlockWithPin policy is enabled", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    await component.ngOnInit();

    expect((component as any).pinAllowedByPolicy()).toBe(false);
  });

  it("pin visible when RemoveUnlockWithPin policy is not set", async () => {
    // @ts-strict-ignore
    policyService.policiesByType$.mockReturnValue(of([null]));

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("bit-switch");
    expect(
      pinInputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
    ).not.toBeNull();
  });

  it("does not show On/Off state text next to security switches", async () => {
    policyService.policiesByType$.mockReturnValue(of([null]));

    await component.ngOnInit();
    fixture.detectChanges();

    const pinSwitch = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinSwitch).not.toBeNull();
    expect(
      closestFormControl(pinSwitch)?.query(By.css("[data-testid='settings-switch-state']")),
    ).toBeNull();
  });

  it("pin visible when RemoveUnlockWithPin policy is disabled", async () => {
    const policy = makePolicy(false);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("bit-switch");
    expect(
      pinInputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
    ).not.toBeNull();
  });

  it("pin visible when RemoveUnlockWithPin policy is enabled and pin set", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));
    pinServiceAbstraction.isPinSet.mockResolvedValue(true);

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("bit-switch");
    expect(
      pinInputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
    ).not.toBeNull();
  });

  it("pin not visible when RemoveUnlockWithPin policy is enabled", async () => {
    const policy = makePolicy(true);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    // Re-emit the active account so pinAllowedByPolicy picks up the new policiesByType$ mock.
    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    await component.ngOnInit();
    fixture.detectChanges();

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).toBeNull();
  });

  it("labels the restart entry like its row, which depends on the PIN policy", async () => {
    const labelKey = () => (component as any).requireMasterPasswordOnAppRestartLabelKey();
    expect(labelKey()).toBe("requireMasterPasswordOrPinOnAppRestart");

    policyService.policiesByType$.mockReturnValue(of([makePolicy(true)]));
    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    expect(labelKey()).toBe("requireMasterPasswordOnAppRestart");
  });

  describe("biometrics enabled", () => {
    beforeEach(() => {
      desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
      desktopBiometricsService.canEnableBiometricUnlock.mockResolvedValue(true);
      vaultTimeoutSettingsService.isBiometricLockSet.mockResolvedValue(true);
    });

    describe("windows desktop", () => {
      beforeEach(() => {
        createComponent(DeviceType.WindowsDesktop);
      });

      test.each([true, false])(
        `correct message display for require MP/PIN on app restart when pin is set, windows desktop, and policy is %s`,
        async (policyEnabled) => {
          const policy = makePolicy(policyEnabled);
          policyService.policiesByType$.mockReturnValue(of([policy]));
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
            By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
          );
          expect(requireMasterPasswordOnAppRestartInput).toBeNull();
        });
      });

      function checkRequireMasterPasswordOnAppRestartElement(
        fix: ComponentFixture<SecuritySettingsComponent>,
      ) {
        const inputElement = fix.debugElement.query(
          By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
        );
        expect(inputElement).not.toBeNull();
        expect(inputElement.name).toBe("bit-switch");
        expect(
          inputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
        ).not.toBeNull();

        const formControlElement = closestFormControl(inputElement);
        const labelElement = formControlElement?.query(By.css("bit-label"));
        const textContent = labelElement?.nativeElement.textContent?.trim();
        return [textContent];
      }
    });

    describe("mac desktop", () => {
      beforeEach(() => {
        createComponent(DeviceType.MacOsDesktop);
      });

      it("renders the auto prompt child setting as its own row after the Touch ID row without a pseudo-heading hint", async () => {
        await component.ngOnInit();
        fixture.detectChanges();

        const parent = fixture.debugElement.query(
          By.css("bit-switch[formControlName='biometric']"),
        );
        expect(parent).not.toBeNull();
        expect(closestFormControl(parent)?.query(By.css("bit-hint"))).toBeNull();

        const child = fixture.debugElement.query(
          By.css("bit-switch[formControlName='autoPromptBiometrics']"),
        );
        expect(child).not.toBeNull();

        const rowOf = (el: DebugElement): HTMLElement | null => {
          let node: HTMLElement | null = el.nativeElement;
          while (node && node.parentElement?.tagName.toLowerCase() !== "bit-card-segmented") {
            node = node.parentElement;
          }
          return node;
        };
        const parentRow = rowOf(parent);
        const childRow = rowOf(child);
        expect(parentRow).not.toBeNull();
        expect(childRow).not.toBeNull();
        expect(childRow).not.toBe(parentRow);
        expect(parentRow?.nextElementSibling).toBe(childRow);
        expect(parentRow?.contains(child.nativeElement)).toBe(false);
        expect(fixture.nativeElement.textContent).not.toContain("additionalTouchIdSettings");
      });
    });

    describe("linux desktop", () => {
      beforeEach(() => {
        createComponent(DeviceType.LinuxDesktop);
      });

      it("displays require MP on app restart checkbox with hint and warning callout when unchecked", async () => {
        userVerificationService.hasMasterPassword.mockResolvedValue(true);

        await component.ngOnInit();
        fixture.detectChanges();

        const input = fixture.debugElement.query(
          By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
        );
        expect(input).not.toBeNull();

        const formControl = closestFormControl(input);
        const hint = formControl?.query(By.css("bit-hint"));
        expect(hint?.nativeElement.textContent).toContain(
          "requireMasterPasswordOnAppRestartDescVfo1",
        );

        expect(fixture.debugElement.query(By.css("bit-callout[type='warning']"))).toBeNull();

        (component as any).form.controls.requireMasterPasswordOnAppRestart.setValue(false);
        fixture.detectChanges();

        const callout = fixture.debugElement.query(By.css("bit-callout[type='warning']"));
        expect(callout).not.toBeNull();
        expect(callout.nativeElement.textContent).toContain(
          "requireMasterPasswordOnAppRestartWarningVfo1",
        );
      });

      it("does not display require MP/PIN on app restart checkbox without a master password or PIN", async () => {
        userVerificationService.hasMasterPassword.mockResolvedValue(false);
        pinServiceAbstraction.isPinSet.mockResolvedValue(false);

        await component.ngOnInit();
        fixture.detectChanges();

        expect(
          fixture.debugElement.query(
            By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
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
      expect((component as any).formValue().pin).toBe(!update);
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
          createComponent(DeviceType.WindowsDesktop);
        });

        test.each([false, true])(
          "enrolls persistent biometric if needed, enrolled is %s",
          async (enrolled) => {
            desktopBiometricsService.hasPersistentKey.mockResolvedValue(enrolled);

            await component.ngOnInit();
            (component as any).form.controls.requireMasterPasswordOnAppRestart.setValue(true, {
              emitEvent: false,
            });
            (component as any).userHasMasterPassword.set(false);
            (component as any).supportsBiometric.set(true);
            (component as any).form.controls.biometric.setValue(true, { emitEvent: false });

            await (component as any).updatePinHandler(false);

            // Only an enrollment turns the requirement off; an existing key leaves it untouched.
            expect((component as any).form.controls.requireMasterPasswordOnAppRestart.value).toBe(
              enrolled,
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
            (component as any).form.controls.requireMasterPasswordOnAppRestart.setValue(
              requireMasterPasswordOnAppRestart,
              { emitEvent: false },
            );
            (component as any).userHasMasterPassword.set(userHasMasterPassword);
            (component as any).supportsBiometric.set(supportsBiometric);
            (component as any).form.controls.biometric.setValue(biometric, { emitEvent: false });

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
          createComponent(DeviceType.LinuxDesktop);
        });

        const setUpUserWithoutMasterPassword = async () => {
          desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

          await component.ngOnInit();
          (component as any).form.controls.requireMasterPasswordOnAppRestart.setValue(true, {
            emitEvent: false,
          });
          (component as any).userHasMasterPassword.set(false);
          (component as any).supportsBiometric.set(true);
          (component as any).form.controls.biometric.setValue(true, { emitEvent: false });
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
      /** Creates the component for `device` when given, then initializes it with biometric support. */
      const initWithBiometricSupport = async (device?: DeviceType) => {
        if (device != null) {
          createComponent(device);
        }
        await component.ngOnInit();
        (component as any).supportsBiometric.set(true);
        keyService.userKey$.mockReturnValue(of(mockUserKey));
      };

      beforeEach(async () => {
        await initWithBiometricSupport();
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
        beforeEach(async () => {
          await initWithBiometricSupport(DeviceType.WindowsDesktop);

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
        await initWithBiometricSupport(DeviceType.MacOsDesktop);
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );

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
        await initWithBiometricSupport(DeviceType.MacOsDesktop);
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );
        desktopBiometricsService.enrollPersistent.mockRejectedValue(enrollmentError);

        await (component as any).updateBiometricHandler(true);

        expect(validationService.showError).toHaveBeenCalledWith(enrollmentError);
        expect(biometricStateService.setBiometricUnlockEnabled).not.toHaveBeenCalledWith(
          false,
          mockUserId,
        );
        expect((component as any).form.controls.biometric.value).toBe(true);
      });

      it("handles linux case", async () => {
        await initWithBiometricSupport(DeviceType.LinuxDesktop);
        desktopBiometricsService.getBiometricsStatus.mockResolvedValue(BiometricsStatus.Available);
        desktopBiometricsService.getBiometricsStatusForUser.mockResolvedValue(
          BiometricsStatus.Available,
        );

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
        beforeEach(async () => {
          await initWithBiometricSupport(DeviceType.LinuxDesktop);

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
        { platform: "windows", device: DeviceType.WindowsDesktop },
        { platform: "linux", device: DeviceType.LinuxDesktop },
      ])(
        "checks the biometrics status only after the key is deleted and stored again on $platform",
        async ({ device }) => {
          await initWithBiometricSupport(device);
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
        createComponent(DeviceType.LinuxDesktop);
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
});
