import { DebugElement } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";
import { of } from "rxjs";

import { EnvironmentSelectorComponentService } from "@bitwarden/angular/auth/environment-selector/environment-selector-component.service";
import { JslibModule } from "@bitwarden/angular/jslib.module";
import { ClientType } from "@bitwarden/client-type";
import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AvailableRegionsService } from "@bitwarden/common/platform/abstractions/available-regions.service";
import {
  Environment,
  EnvironmentService,
} from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { mockAccountInfoWith } from "@bitwarden/common/spec";
import { UserKey } from "@bitwarden/common/types/key";
import {
  AsyncActionsModule,
  BUTTON_SPINNER_DELAY_MS,
  ButtonModule,
  DialogService,
  FormFieldModule,
  IconButtonModule,
  ToastService,
} from "@bitwarden/components";
import { BiometricsStatus, KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { LogService } from "@bitwarden/logging";
import { CommandDefinition, MessageListener } from "@bitwarden/messaging";
import { UnlockService } from "@bitwarden/unlock";
import { UserId } from "@bitwarden/user-core";

import { UnlockOptions } from "../../services/lock-component.service";
import { WebAuthnPrfUnlockService } from "../../services/webauthn-prf-unlock.service";

import { MasterPasswordLockComponent } from "./master-password-lock.component";

describe("MasterPasswordLockComponent", () => {
  let component: MasterPasswordLockComponent;
  let fixture: ComponentFixture<MasterPasswordLockComponent>;

  const accountService = mock<AccountService>();
  const i18nService = mock<I18nService>();
  const toastService = mock<ToastService>();
  const logService = mock<LogService>();
  const platformUtilsService = mock<PlatformUtilsService>();
  const messageListener = mock<MessageListener>();
  const webAuthnPrfUnlockService = mock<WebAuthnPrfUnlockService>();
  const dialogService = mock<DialogService>();
  const unlockService = mock<UnlockService>();
  const keyService = mock<KeyService>();
  const environmentService = mock<EnvironmentService>();
  environmentService.environment$ = of(mock<Environment>());
  environmentService.globalEnvironment$ = of(mock<Environment>());
  environmentService.availableRegions.mockReturnValue([]);
  const availableRegionsService = mock<AvailableRegionsService>();
  availableRegionsService.availableRegions$ = of([]);

  const mockMasterPassword = "testExample";
  const activeAccount: Account = {
    id: "user-id" as UserId,
    ...mockAccountInfoWith({
      email: "user@example.com",
      name: "User",
    }),
  };
  const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

  const setupComponent = (
    unlockOptions: Partial<UnlockOptions> = {},
    biometricUnlockBtnText: string = "default",
    account: Account | null = activeAccount,
  ) => {
    const defaultOptions: UnlockOptions = {
      masterPassword: { enabled: true },
      pin: { enabled: false },
      biometrics: {
        enabled: false,
        biometricsStatus: BiometricsStatus.NotEnabledLocally,
      },
      prf: { enabled: false },
    };

    accountService.activeAccount$ = of(account);
    fixture.componentRef.setInput("unlockOptions", { ...defaultOptions, ...unlockOptions });
    fixture.componentRef.setInput("biometricUnlockBtnText", biometricUnlockBtnText);
    fixture.detectChanges();

    return {
      form: fixture.debugElement.query(By.css("form")),
      component,
      ...getFormElements(fixture.debugElement.query(By.css("form"))),
    };
  };

  const getFormElements = (form: DebugElement) => ({
    masterPasswordInput: form.query(By.css('input[formControlName="masterPassword"]')),
    toggleButton: form.query(By.css("button[bitPasswordInputToggle]")),
    submitButton: form.query(By.css('button[type="submit"]')),
    logoutButton: form.query(
      By.css('button[type="button"]:not([bitPasswordInputToggle]):not([bitLink])'),
    ),
    secondaryButton: form.query(By.css('button[buttonType="secondary"]')),
  });

  beforeEach(async () => {
    jest.clearAllMocks();

    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [
        MasterPasswordLockComponent,
        JslibModule,
        ReactiveFormsModule,
        ButtonModule,
        FormFieldModule,
        AsyncActionsModule,
        IconButtonModule,
      ],
      providers: [
        FormBuilder,
        { provide: AccountService, useValue: accountService },
        { provide: I18nService, useValue: i18nService },
        { provide: ToastService, useValue: toastService },
        { provide: LogService, useValue: logService },
        { provide: PlatformUtilsService, useValue: platformUtilsService },
        { provide: MessageListener, useValue: messageListener },
        { provide: WebAuthnPrfUnlockService, useValue: webAuthnPrfUnlockService },
        { provide: DialogService, useValue: dialogService },
        { provide: UnlockService, useValue: unlockService },
        { provide: KeyService, useValue: keyService },
        { provide: EnvironmentService, useValue: environmentService },
        { provide: AvailableRegionsService, useValue: availableRegionsService },
        {
          provide: EnvironmentSelectorComponentService,
          useValue: mock<EnvironmentSelectorComponentService>(),
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(MasterPasswordLockComponent);
    component = fixture.componentInstance;
  });

  describe("form rendering", () => {
    let elements: ReturnType<typeof setupComponent>;

    beforeEach(() => {
      elements = setupComponent();
    });

    it("creates form with proper structure", () => {
      expect(component.formGroup).toBeDefined();
      expect(component.formGroup.controls.masterPassword).toBeDefined();
    });

    const formElementTests = [
      {
        name: "master password input",
        selector: "masterPasswordInput",
        expectations: (el: HTMLInputElement) => {
          expect(el).toMatchObject({
            type: "password",
            name: "masterPassword",
            required: true,
          });
          expect(el.attributes).toHaveProperty("bitInput");
        },
      },
      {
        name: "password toggle button",
        selector: "toggleButton",
        expectations: (el: HTMLButtonElement) => {
          expect(el.type).toBe("button");
          expect(el.attributes).toHaveProperty("bitIconButton");
        },
      },
      {
        name: "unlock submit button",
        selector: "submitButton",
        expectations: (el: HTMLButtonElement) => {
          expect(el).toMatchObject({
            type: "submit",
            textContent: expect.stringContaining("unlock"),
          });
          expect(el.attributes).toHaveProperty("bitButton");
        },
      },
      {
        name: "logout button",
        selector: "logoutButton",
        expectations: (el: HTMLButtonElement) => {
          expect(el).toMatchObject({
            type: "button",
            textContent: expect.stringContaining("logOut"),
          });
          expect(el.attributes).toHaveProperty("bitButton");
        },
      },
    ];

    test.each(formElementTests)("renders $name correctly", ({ selector, expectations }) => {
      const element = elements[selector as keyof typeof elements] as DebugElement;
      expect(element).toBeTruthy();
      expectations(element.nativeElement);
    });

    const hiddenButtonTests = [
      {
        case: "biometrics swap button when biometrics is undefined",
        setup: () =>
          setupComponent(
            {
              pin: { enabled: false },
              biometrics: {
                enabled: undefined as unknown as boolean,
                biometricsStatus: BiometricsStatus.PlatformUnsupported,
              },
            },
            "swapBiometrics",
          ),
        expectHidden: true,
      },
      {
        case: "biometrics swap button when biometrics is disabled",
        setup: () => setupComponent({}, "swapBiometrics"),
        expectHidden: true,
      },
      {
        case: "PIN swap button when PIN is disabled",
        setup: () => setupComponent({}),
        expectHidden: true,
      },
      {
        case: "PIN swap button when PIN is undefined",
        setup: () =>
          setupComponent({
            pin: { enabled: undefined as unknown as boolean },
            biometrics: {
              enabled: undefined as unknown as boolean,
              biometricsStatus: BiometricsStatus.PlatformUnsupported,
            },
          }),
        expectHidden: true,
      },
    ];

    test.each(hiddenButtonTests)("doesn't render $case", ({ setup, expectHidden }) => {
      const { secondaryButton } = setup();
      expect(!!secondaryButton).toBe(!expectHidden);
    });
  });

  describe("password input", () => {
    let setup: ReturnType<typeof setupComponent>;
    beforeEach(() => {
      setup = setupComponent();
    });

    it("should bind form input to masterPassword form control", async () => {
      const input = setup.masterPasswordInput;
      expect(input).toBeTruthy();
      expect(input.nativeElement).toBeInstanceOf(HTMLInputElement);
      expect(component.formGroup).toBeTruthy();
      const masterPasswordControl = component.formGroup!.get("masterPassword");
      expect(masterPasswordControl).toBeTruthy();

      masterPasswordControl!.setValue("test-password");
      fixture.detectChanges();

      const inputElement = input.nativeElement as HTMLInputElement;
      expect(inputElement.value).toEqual("test-password");
    });

    it("should validate required master password field", async () => {
      const formGroup = component.formGroup;

      // Initially form should be invalid (empty required field)
      expect(formGroup?.invalid).toEqual(true);
      expect(formGroup?.get("masterPassword")?.hasError("required")).toBe(true);

      // Set a value
      formGroup?.get("masterPassword")?.setValue("test-password");

      expect(formGroup?.invalid).toEqual(false);
      expect(formGroup?.get("masterPassword")?.hasError("required")).toBe(false);
    });

    it("should toggle password visibility when toggle button is clicked", async () => {
      const toggleButton = setup.toggleButton;
      expect(toggleButton).toBeTruthy();
      expect(toggleButton.nativeElement).toBeInstanceOf(HTMLButtonElement);
      const toggleButtonElement = toggleButton.nativeElement as HTMLButtonElement;
      const input = setup.masterPasswordInput;
      expect(input).toBeTruthy();
      expect(input.nativeElement).toBeInstanceOf(HTMLInputElement);
      const inputElement = input.nativeElement as HTMLInputElement;

      // Initially password should be hidden
      expect(inputElement.type).toEqual("password");

      // Click toggle button
      toggleButtonElement.click();
      fixture.detectChanges();

      expect(inputElement.type).toEqual("text");

      // Click toggle button again
      toggleButtonElement.click();
      fixture.detectChanges();

      expect(inputElement.type).toEqual("password");
    });
  });

  describe("ngOnInit", () => {
    test.each([ClientType.Browser, ClientType.Web])(
      "does nothing when client type is %s",
      async (clientType) => {
        platformUtilsService.getClientType.mockReturnValue(clientType);
        messageListener.messages$.mockReturnValue(of({}));

        await component.ngOnInit();

        expect(messageListener.messages$).not.toHaveBeenCalled();
      },
    );

    it("subscribes to windowHidden messages when client type is Desktop", async () => {
      platformUtilsService.getClientType.mockReturnValue(ClientType.Desktop);
      messageListener.messages$.mockReturnValue(of({}));

      await component.ngOnInit();

      expect(messageListener.messages$).toHaveBeenCalledWith(new CommandDefinition("windowHidden"));
    });
  });

  describe("logout", () => {
    it("emits logOut event when logout button is clicked", () => {
      const setup = setupComponent();
      let logoutEmitted = false;
      component.logOut.subscribe(() => {
        logoutEmitted = true;
      });

      expect(setup.logoutButton).toBeTruthy();
      expect(setup.logoutButton.nativeElement).toBeInstanceOf(HTMLButtonElement);
      const logoutButtonElement = setup.logoutButton.nativeElement as HTMLButtonElement;

      // Click logout button
      logoutButtonElement.click();

      expect(logoutEmitted).toBe(true);
    });
  });

  describe("swap buttons", () => {
    const swapButtonScenarios = [
      {
        name: "PIN swap button when PIN is enabled",
        unlockOptions: {
          pin: { enabled: true },
          biometrics: {
            enabled: false,
            biometricsStatus: BiometricsStatus.PlatformUnsupported,
          },
        },
        expectedText: "unlockWithPin",
        shouldShow: true,
        shouldEnable: true,
      },
      {
        name: "PIN swap button when PIN is disabled",
        unlockOptions: {
          pin: { enabled: false },
          biometrics: {
            enabled: false,
            biometricsStatus: BiometricsStatus.PlatformUnsupported,
          },
        },
        expectedText: "unlockWithPin",
        shouldShow: false,
        shouldEnable: false,
      },
      {
        name: "biometrics swap button when biometrics status is available and enabled",
        unlockOptions: {
          pin: { enabled: false },
          biometrics: { enabled: true, biometricsStatus: BiometricsStatus.Available },
        },
        expectedText: "swapBiometrics",
        shouldShow: true,
        shouldEnable: true,
      },
      {
        name: "biometrics swap button when biometrics status is available and disabled",
        unlockOptions: {
          pin: { enabled: false },
          biometrics: { enabled: false, biometricsStatus: BiometricsStatus.Available },
        },
        expectedText: "swapBiometrics",
        shouldShow: true,
        shouldEnable: false,
      },
      {
        name: "biometrics swap button when biometrics biometrics status is unsupported and enabled",
        unlockOptions: {
          pin: { enabled: false },
          biometrics: { enabled: true, biometricsStatus: BiometricsStatus.PlatformUnsupported },
        },
        expectedText: "swapBiometrics",
        shouldShow: false,
        shouldEnable: false,
      },
      {
        name: "biometrics swap button when biometrics status is unsupported and disabled",
        unlockOptions: {
          pin: { enabled: false },
          biometrics: { enabled: false, biometricsStatus: BiometricsStatus.PlatformUnsupported },
        },
        expectedText: "swapBiometrics",
        shouldShow: false,
        shouldEnable: false,
      },
    ];

    test.each(swapButtonScenarios)(
      "renders and handles $name",
      ({ unlockOptions, expectedText, shouldShow, shouldEnable }) => {
        const { secondaryButton } = setupComponent(unlockOptions, expectedText);

        if (shouldShow) {
          expect(secondaryButton).toBeTruthy();
          expect(secondaryButton.nativeElement.textContent?.trim()).toBe(expectedText);

          if (shouldEnable) {
            expect(secondaryButton.nativeElement.getAttribute("aria-disabled")).not.toBe("true");
          } else {
            expect(secondaryButton.nativeElement.getAttribute("aria-disabled")).toBe("true");
          }
        } else {
          expect(secondaryButton).toBeFalsy();
        }
      },
    );

    it("emits swapToBiometrics when biometrics swap button is clicked", () => {
      const { secondaryButton } = setupComponent(
        {
          pin: { enabled: false },
          biometrics: { enabled: true, biometricsStatus: BiometricsStatus.Available },
        },
        "swapBiometrics",
      );
      let emitted = false;
      component.swapToBiometrics.subscribe(() => {
        emitted = true;
      });

      secondaryButton.nativeElement.click();

      expect(emitted).toBe(true);
    });

    it("emits swapToPin when PIN swap button is clicked", () => {
      const { secondaryButton } = setupComponent({
        pin: { enabled: true },
        biometrics: {
          enabled: false,
          biometricsStatus: BiometricsStatus.PlatformUnsupported,
        },
      });
      let emitted = false;
      component.swapToPin.subscribe(() => {
        emitted = true;
      });

      secondaryButton.nativeElement.click();

      expect(emitted).toBe(true);
    });
  });

  describe("submit", () => {
    let requestAnimationFrameSpy: jest.SpyInstance | undefined;

    afterEach(() => {
      requestAnimationFrameSpy?.mockRestore();
    });

    it("waits for the button spinner to render before unlocking", async () => {
      let renderFrame: FrameRequestCallback | undefined;
      requestAnimationFrameSpy = jest
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((callback) => {
          renderFrame = callback;
          return 0;
        });
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);
      keyService.userKey$.mockReturnValue(of(mockUserKey));
      accountService.activeAccount$ = of(activeAccount);
      component.formGroup.controls.masterPassword.setValue(mockMasterPassword);

      const submitPromise = component.submit();
      // Let the component's timers elapse; the frame itself is still held back.
      await new Promise((resolve) => setTimeout(resolve, BUTTON_SPINNER_DELAY_MS * 2));

      expect(renderFrame).toBeDefined();
      expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();

      renderFrame!(0);
      await submitPromise;

      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
    });

    test.each([null, undefined as unknown as string, ""])(
      "won't unlock and show password invalid toast when master password is %s",
      async (value) => {
        component.formGroup.controls.masterPassword.setValue(value);

        await component.submit();

        expect(toastService.showToast).toHaveBeenCalledWith({
          variant: "error",
          title: i18nService.t("errorOccurred"),
          message: i18nService.t("masterPasswordRequired"),
        });
        expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();
      },
    );

    test.each([null as unknown as Account, undefined as unknown as Account])(
      "throws error when active account is %s",
      async (value) => {
        accountService.activeAccount$ = of(value);
        component.formGroup.controls.masterPassword.setValue(mockMasterPassword);

        await expect(component.submit()).rejects.toThrow("Null or undefined account");

        expect(unlockService.unlockWithMasterPassword).not.toHaveBeenCalled();
      },
    );

    it("shows an error toast and logs the error when unlock with master password fails", async () => {
      const customError = new Error("Specialized error message");
      unlockService.unlockWithMasterPassword.mockRejectedValue(customError);
      accountService.activeAccount$ = of(activeAccount);
      component.formGroup.controls.masterPassword.setValue(mockMasterPassword);

      await component.submit();

      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: i18nService.t("errorOccurred"),
        message: i18nService.t("invalidMasterPassword"),
      });
      expect(logService.error).toHaveBeenCalledWith(
        "[MasterPasswordLockComponent] Failed to unlock via master password",
        customError,
      );
    });

    it("emits userKey when unlock is successful", async () => {
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);
      keyService.userKey$.mockReturnValue(of(mockUserKey));
      accountService.activeAccount$ = of(activeAccount);
      component.formGroup.controls.masterPassword.setValue(mockMasterPassword);
      let emittedEvent: { userKey: UserKey; masterPassword: string } | undefined;
      component.successfulUnlock.subscribe(
        (event: { userKey: UserKey; masterPassword: string }) => {
          emittedEvent = event;
        },
      );

      await component.submit();

      expect(emittedEvent?.userKey).toEqual(mockUserKey);
      expect(emittedEvent?.masterPassword).toEqual(mockMasterPassword);
      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
    });

    it("emits an error when user key is missing after unlock", async () => {
      unlockService.unlockWithMasterPassword.mockResolvedValue(undefined);
      keyService.userKey$.mockReturnValue(of(null));
      accountService.activeAccount$ = of(activeAccount);
      component.formGroup.controls.masterPassword.setValue(mockMasterPassword);

      await component.submit();

      expect(unlockService.unlockWithMasterPassword).toHaveBeenCalledWith(
        activeAccount.id,
        mockMasterPassword,
      );
      expect(logService.error).toHaveBeenCalledWith(
        "[MasterPasswordLockComponent] Failed to retrieve user key after master password unlock",
      );
      expect(toastService.showToast).toHaveBeenCalledWith({
        variant: "error",
        title: i18nService.t("errorOccurred"),
        message: i18nService.t("invalidMasterPassword"),
      });
    });
  });
});
