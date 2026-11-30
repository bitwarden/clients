import { Location } from "@angular/common";
import {
  ChangeDetectionStrategy,
  Component,
  DebugElement,
  input,
  NO_ERRORS_SCHEMA,
} from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { Router } from "@angular/router";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, firstValueFrom, of } from "rxjs";

// Passthrough page and header components so the page content renders without the app shell
@Component({
  selector: "bit-page",
  standalone: true,
  template: "<ng-content></ng-content>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockPageComponent {}

@Component({
  selector: "app-header",
  standalone: true,
  template: "<ng-content></ng-content>",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockHeaderComponent {}

import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { PolicyType } from "@bitwarden/common/admin-console/enums";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { UserVerificationService } from "@bitwarden/common/auth/abstractions/user-verification/user-verification.service.abstraction";
import { ClearClipboardDelay } from "@bitwarden/common/autofill/constants";
import { AutofillSettingsServiceAbstraction } from "@bitwarden/common/autofill/services/autofill-settings.service";
import { DomainSettingsService } from "@bitwarden/common/autofill/services/domain-settings.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions";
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
import { SyncService } from "@bitwarden/common/platform/sync";
import { ThemeStateService } from "@bitwarden/common/platform/theming/theme-state.service";
import { FakeAccountService, mockAccountServiceWith } from "@bitwarden/common/spec";
import { PolicyId, UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { PageComponent, DialogRef, DialogService, ToastService } from "@bitwarden/components";
import { BiometricStateService, BiometricsStatus, KeyService } from "@bitwarden/key-management";
import { SessionTimeoutSettingsComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { SymmetricCryptoKey } from "@bitwarden/legacy-crypto";
import { AutoUnlockService } from "@bitwarden/unlock";
import { VaultCopyButtonsService } from "@bitwarden/vault";

import { SetPinComponent } from "../../auth/components/set-pin.component";
import {
  BITWARDEN_DOWNLOAD_URL,
  ConnectAgentDialogComponent,
} from "../../autofill/components/connect-agent-dialog/connect-agent-dialog.component";
import { AgentAccessPromptType } from "../../autofill/models/agent-access-setting";
import { SshAgentPromptType } from "../../autofill/models/ssh-agent-setting";
import { DesktopAutofillSettingsService } from "../../autofill/services/desktop-autofill-settings.service";
import { DesktopAutofillService } from "../../autofill/services/desktop-autofill.service";
import { DesktopAutotypeMvpService } from "../../autofill/services/desktop-autotype-mvp.service";
import { DesktopAutotypeService } from "../../autofill/services/desktop-autotype.service";
import { DesktopBiometricsService } from "../../key-management/biometrics/desktop.biometrics.service";
import { DesktopSettingsService } from "../../platform/services/desktop-settings.service";
import { DesktopHeaderComponent } from "../layout/header/desktop-header.component";
import { NativeMessagingManifestService } from "../services/native-messaging-manifest.service";

import {
  SettingsEmergencyAccessGranteeComponent,
  SettingsEmergencyAccessTrustedComponent,
} from "./settings-account/emergency-access";
import {
  SettingsDomainRulesComponent,
  SettingsOrganizationsComponent,
  SettingsSponsoredFamiliesComponent,
} from "./settings-account/org-and-misc";
import {
  SettingsPremiumBillingLicenseComponent,
  SettingsPremiumBillingPremiumComponent,
  SettingsPremiumBillingSubscriptionComponent,
} from "./settings-account/premium-billing";
import {
  SettingsProfileApiKeyComponent,
  SettingsProfileDetailsComponent,
} from "./settings-account/profile";
import {
  SettingsSecurityAndDangerDangerZoneComponent,
  SettingsSecurityAndDangerSignInComponent,
} from "./settings-account/security-and-danger";
import { SettingsTwoFactorProvidersComponent } from "./settings-account/two-factor";
import {
  EncryptionKeyCardComponent,
  PasskeyLoginCardComponent,
} from "./settings-account/webauthn-keys-rotation";
import { SettingsComponent } from "./settings.component";

@Component({
  selector: "bit-session-timeout-settings",
  standalone: true,
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockSessionTimeoutSettingsComponent {
  readonly refreshTimeoutActionSettings = input<any>();
}

/** Account settings cards, replaced by empty stubs so this spec does not need their services. */
const realAccountCards = [
  SettingsProfileDetailsComponent,
  SettingsProfileApiKeyComponent,
  SettingsOrganizationsComponent,
  SettingsSponsoredFamiliesComponent,
  SettingsSecurityAndDangerDangerZoneComponent,
  SettingsPremiumBillingPremiumComponent,
  SettingsPremiumBillingSubscriptionComponent,
  SettingsPremiumBillingLicenseComponent,
  SettingsSecurityAndDangerSignInComponent,
  SettingsTwoFactorProvidersComponent,
  PasskeyLoginCardComponent,
  EncryptionKeyCardComponent,
  SettingsEmergencyAccessTrustedComponent,
  SettingsEmergencyAccessGranteeComponent,
  SettingsDomainRulesComponent,
];

const accountCardSelectors = {
  account: [
    "app-settings-profile-details",
    "app-settings-org-and-misc-organizations",
    "app-settings-org-and-misc-sponsored-families",
    "app-settings-security-and-danger-danger-zone",
  ],
  premium: [
    "app-settings-premium-billing-premium",
    "app-settings-premium-billing-subscription",
    "app-settings-premium-billing-license",
  ],
  security: [
    "app-settings-security-and-danger-sign-in",
    "app-settings-two-factor-providers",
    "app-settings-webauthn-keys-rotation-passkey-login",
    "app-settings-webauthn-keys-rotation-encryption-key",
    "app-settings-profile-api-key",
  ],
  emergencyAccess: [
    "app-settings-emergency-access-trusted",
    "app-settings-emergency-access-grantee",
  ],
  vault: ["app-settings-org-and-misc-domain-rules"],
} as const;

const stubAccountCards = Object.values(accountCardSelectors)
  .flat()
  .map((selector) =>
    Component({
      selector,
      standalone: true,
      template: "",
      changeDetection: ChangeDetectionStrategy.OnPush,
    })(class {}),
  );

const makePolicy = (enabled: boolean) =>
  new Policy({
    id: "policy-id" as PolicyId,
    organizationId: "org-id",
    type: PolicyType.RemoveUnlockWithPin,
    data: null,
    enabled,
    revisionDate: new Date().toISOString(),
  });

/** Walks up from a switch to its owning `bit-form-control` (the switch and state text are wrapped in a span). */
function closestFormControl(el: DebugElement): DebugElement | null {
  let current: DebugElement | null = el.parent;
  while (current && current.name !== "bit-form-control") {
    current = current.parent;
  }
  return current;
}

describe("SettingsComponent", () => {
  let component: SettingsComponent;
  let fixture: ComponentFixture<SettingsComponent>;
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
  const configService = mock<ConfigService>();
  const userVerificationService = mock<UserVerificationService>();
  const vaultCopyButtonsService = mock<VaultCopyButtonsService>();
  const syncService = mock<SyncService>();
  const router = mock<Router>();
  const location = mock<Location>();

  /** Pages are created the first time they are shown, so tests showing a page's controls visit it first. */
  const showPage = (id: string) => {
    (component as any).page.set(id);
    fixture.detectChanges();
  };

  const mockUserKey = new SymmetricCryptoKey(new Uint8Array(64)) as UserKey;

  beforeEach(async () => {
    jest.clearAllMocks();

    originalIpc = (global as any).ipc;
    (global as any).ipc = {
      auth: {
        loginRequest: jest.fn(),
      },
      autofill: {
        agentAccess: {
          clientSetup: jest.fn().mockResolvedValue({ status: "notFound", path: "/bw-access" }),
        },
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
        { provide: SyncService, useValue: syncService },
        { provide: Router, useValue: router },
        { provide: Location, useValue: location },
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
        { provide: VaultCopyButtonsService, useValue: vaultCopyButtonsService },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    TestBed.overrideComponent(SettingsComponent, {
      add: {
        imports: [
          MockSessionTimeoutSettingsComponent,
          MockPageComponent,
          MockHeaderComponent,
          ...stubAccountCards,
        ],
        providers: [
          {
            provide: DialogService,
            useValue: dialogService,
          },
        ],
      },
      remove: {
        imports: [
          SessionTimeoutSettingsComponent,
          PageComponent,
          DesktopHeaderComponent,
          ...realAccountCards,
        ],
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
    desktopSettingsService.agentAccessEnabled$ = of(false);
    desktopSettingsService.agentAccessPromptBehavior$ = of(AgentAccessPromptType.Always);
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
    syncService.lastSync$.mockReturnValue(of(null));
    desktopAutofillService.refreshPasskeyProviderState.mockResolvedValue({
      registered: false,
      enabled: false,
    });

    fixture = TestBed.createComponent(SettingsComponent);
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
    showPage("security");

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).not.toBeNull();
    expect(pinInputElement.name).toBe("bit-switch");
    expect(
      pinInputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
    ).not.toBeNull();
  });

  it("pin visible when RemoveUnlockWithPin policy is disabled", async () => {
    const policy = makePolicy(false);
    policyService.policiesByType$.mockReturnValue(of([policy]));

    await component.ngOnInit();
    fixture.detectChanges();
    showPage("security");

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
    showPage("security");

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

    // Re-trigger pinEnabled by re-emitting the active account so toSignal()
    // picks up the new policiesByType$ mock value.
    const account = await firstValueFrom(accountService.activeAccount$);
    accountService.activeAccountSubject.next(account);

    await component.ngOnInit();
    fixture.detectChanges();
    showPage("security");

    const pinInputElement = fixture.debugElement.query(By.css("bit-switch[formControlName='pin']"));
    expect(pinInputElement).toBeNull();
  });

  it("runs the favicon save handler once, after the form value has changed", async () => {
    await component.ngOnInit();
    fixture.detectChanges();
    showPage("general");

    const seen: unknown[] = [];
    const saveSpy = jest.spyOn(component as any, "saveFavicons").mockImplementation(async () => {
      seen.push((component as any).form.value.enableFavicons);
    });

    const input: HTMLInputElement = fixture.debugElement
      .query(By.css("bit-switch[formControlName='enableFavicons']"))
      .nativeElement.querySelector("input[role='switch']");
    const before = input.checked;
    input.click();
    fixture.detectChanges();

    expect(saveSpy).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([!before]);
  });

  describe("navigation", () => {
    const navButton = (id: string): HTMLButtonElement =>
      fixture.nativeElement.querySelector(`#settings_button_nav-${id}`);

    const pageIds = [
      "account",
      "premium",
      "security",
      "emergencyAccess",
      "vault",
      "general",
      "integrations",
      "advanced",
    ];

    it("lists the account pages first, in order, then the device pages", () => {
      const ids = Array.from(
        fixture.nativeElement.querySelectorAll("nav button") as NodeListOf<HTMLButtonElement>,
      ).map((button) => button.id.replace("settings_button_nav-", ""));

      expect(ids).toEqual(pageIds);
      const accountGroup: HTMLElement = fixture.nativeElement.querySelector(
        "[aria-labelledby='settings-nav-account']",
      );
      expect(
        Array.from(accountGroup.querySelectorAll("button")).map((button) =>
          button.id.replace("settings_button_nav-", ""),
        ),
      ).toEqual(["account", "premium", "security", "emergencyAccess", "vault"]);
    });

    it("marks only the active page with aria-current", () => {
      expect(navButton("account").getAttribute("aria-current")).toBe("page");
      pageIds
        .filter((id) => id !== "account")
        .forEach((id) => expect(navButton(id).getAttribute("aria-current")).toBeNull());

      navButton("vault").click();
      fixture.detectChanges();

      expect(navButton("vault").getAttribute("aria-current")).toBe("page");
      expect(navButton("account").getAttribute("aria-current")).toBeNull();
    });

    const pageOf = (id: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(`#settings-heading-${id}`)?.parentElement ?? null;

    const renderedCards = (page: HTMLElement) =>
      Array.from(page.querySelectorAll("*"))
        .map((el) => el.tagName.toLowerCase())
        // The header search box is not a page card.
        .filter((tag) => tag.startsWith("app-settings-") && tag !== "app-settings-search");

    const allCardSelectors = Object.values(accountCardSelectors).flat();

    it("creates only the initial page when Settings opens", () => {
      expect(pageOf("account")).not.toBeNull();
      pageIds
        .filter((id) => id !== "account")
        .forEach((id) => {
          expect(pageOf(id)).toBeNull();
          expect(fixture.nativeElement.querySelector(`#settings-heading-${id}`)).toBeNull();
        });

      // Only the account page's cards exist; no other page's card has been instantiated.
      expect(renderedCards(fixture.nativeElement)).toEqual(accountCardSelectors.account);
      allCardSelectors
        .filter((selector) => !accountCardSelectors.account.includes(selector))
        .forEach((selector) => expect(fixture.nativeElement.querySelector(selector)).toBeNull());
    });

    it("creates a page the first time it is shown", () => {
      navButton("security").click();
      fixture.detectChanges();

      expect(renderedCards(pageOf("security")!)).toEqual(accountCardSelectors.security);
      // Pages that were never shown are still not created.
      expect(pageOf("premium")).toBeNull();
      expect(pageOf("emergencyAccess")).toBeNull();
    });

    it("keeps a visited page alive instead of re-creating it on the next visit", () => {
      navButton("security").click();
      fixture.detectChanges();
      const securityPage = pageOf("security");
      const apiKeyCard = fixture.nativeElement.querySelector("app-settings-profile-api-key");
      expect(apiKeyCard).not.toBeNull();

      navButton("vault").click();
      fixture.detectChanges();
      expect(pageOf("security")).toBe(securityPage);
      expect(pageOf("security")!.hidden).toBe(true);

      navButton("security").click();
      fixture.detectChanges();
      expect(pageOf("security")).toBe(securityPage);
      expect(fixture.nativeElement.querySelector("app-settings-profile-api-key")).toBe(apiKeyCard);
      expect(pageOf("security")!.hidden).toBe(false);
    });

    it("creates the page when it is changed programmatically", () => {
      (component as any).page.set("emergencyAccess");
      fixture.detectChanges();

      expect(pageOf("emergencyAccess")).not.toBeNull();
      expect(pageOf("emergencyAccess")!.hidden).toBe(false);
      expect(pageOf("premium")).toBeNull();
    });

    it("shows only the selected page and hides the other visited pages", () => {
      expect(pageOf("account")!.hidden).toBe(false);

      navButton("emergencyAccess").click();
      fixture.detectChanges();

      expect(pageOf("emergencyAccess")!.hidden).toBe(false);
      expect(pageOf("account")!.hidden).toBe(true);
    });

    it("keeps form controls of pages that were never shown in the form", () => {
      const controls = (component as any).form.controls;
      ["pin", "enableFavicons", "enableSshAgent", "theme", "locale"].forEach((name) =>
        expect(controls[name]).toBeDefined(),
      );
    });

    it.each(Object.entries(accountCardSelectors))(
      "places the %s cards on that page, in order",
      (pageId, selectors) => {
        showPage(pageId);

        expect(renderedCards(pageOf(pageId)!)).toEqual(selectors);
      },
    );

    it("keeps the danger zone as the last card on the account page", () => {
      const page: HTMLElement = fixture.nativeElement.querySelector(
        "#settings-heading-account",
      ).parentElement;

      expect(page.lastElementChild?.tagName.toLowerCase()).toBe(
        "app-settings-security-and-danger-danger-zone",
      );
    });

    it("gives every new page a focusable h2 and the account scope line", () => {
      ["account", "premium", "emergencyAccess"].forEach((id) => {
        showPage(id);
        const heading: HTMLElement = fixture.nativeElement.querySelector(`#settings-heading-${id}`);
        expect(heading.tagName).toBe("H2");
        expect(heading.getAttribute("tabindex")).toBe("-1");
        expect(heading.nextElementSibling?.textContent?.trim()).toBe("settingsScopeAccountDesc");
      });
    });

    it("moves focus to the new page heading when a page is selected", () => {
      // Focus only works on elements attached to the document.
      document.body.appendChild(fixture.nativeElement);
      expect(document.activeElement?.id).not.toBe("settings-heading-vault");

      navButton("vault").click();
      fixture.detectChanges();
      TestBed.tick();

      expect(document.activeElement?.id).toBe("settings-heading-vault");
    });

    it("moves focus to the heading of a new account page", () => {
      document.body.appendChild(fixture.nativeElement);

      navButton("emergencyAccess").click();
      fixture.detectChanges();
      TestBed.tick();

      expect(document.activeElement?.id).toBe("settings-heading-emergencyAccess");
    });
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
        fixture = TestBed.createComponent(SettingsComponent);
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
          showPage("security");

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
          showPage("security");

          checkRequireMasterPasswordOnAppRestartElement(fixture);
        });

        it("does not display require MP/PIN on app restart checkbox when pin is not set", async () => {
          pinServiceAbstraction.isPinSet.mockResolvedValue(false);

          await component.ngOnInit();
          fixture.detectChanges();
          showPage("security");

          const requireMasterPasswordOnAppRestartInput = fixture.debugElement.query(
            By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
          );
          expect(requireMasterPasswordOnAppRestartInput).toBeNull();
        });
      });

      function checkRequireMasterPasswordOnAppRestartElement(
        fix: ComponentFixture<SettingsComponent>,
      ) {
        const inputElement = fix.debugElement.query(
          By.css("bit-switch[formControlName='requireMasterPasswordOnAppRestart']"),
        );
        expect(inputElement).not.toBeNull();
        expect(inputElement.name).toBe("bit-switch");
        expect(
          inputElement.nativeElement.querySelector("input[type='checkbox'][role='switch']"),
        ).not.toBeNull();

        // Get text from the bit-label sibling within the same bit-form-control
        const formControlElement = closestFormControl(inputElement);
        const labelElement = formControlElement?.query(By.css("bit-label"));
        const textContent = labelElement?.nativeElement.textContent?.trim();
        return [textContent];
      }
    });

    describe("mac desktop", () => {
      beforeEach(() => {
        platformUtilsService.getDevice.mockReturnValue(DeviceType.MacOsDesktop);

        // Recreate component to apply the correct device
        fixture = TestBed.createComponent(SettingsComponent);
        component = fixture.componentInstance;
      });

      afterEach(() => {
        platformUtilsService.getDevice.mockReset();
      });

      it("renders the auto prompt child setting as its own row after the Touch ID row without a pseudo-heading hint", async () => {
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("security");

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
        platformUtilsService.getDevice.mockReturnValue(DeviceType.LinuxDesktop);

        // Recreate component to apply the correct device
        fixture = TestBed.createComponent(SettingsComponent);
        component = fixture.componentInstance;
      });

      afterEach(() => {
        platformUtilsService.getDevice.mockReset();
      });

      it("displays require MP on app restart checkbox with hint and warning callout when unchecked", async () => {
        userVerificationService.hasMasterPassword.mockResolvedValue(true);

        await component.ngOnInit();
        fixture.detectChanges();
        showPage("security");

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
        showPage("security");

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
            (component as any).isWindows = true;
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
        });

        const setUpUserWithoutMasterPassword = async () => {
          desktopBiometricsService.hasPersistentKey.mockResolvedValue(false);

          await component.ngOnInit();
          (component as any).isWindows = false;
          (component as any).isLinux = true;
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
      fixture = TestBed.createComponent(SettingsComponent);
      component = fixture.componentInstance;

      await component.ngOnInit();
      fixture.detectChanges();
      showPage("integrations");

      // `enableAutotype` input shouldn't be found
      const enableAutotypeInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='enableAutotype']"),
      );
      expect(enableAutotypeInput).toBeNull();

      // `showEnableAutotype` signal should be false
      expect((component as any).showEnableAutotype()).toBe(false);

      // `enableAutotypeGa` input shouldn't be found
      const enableAutotypeGaInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='enableAutotypeGa']"),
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
          return of(false);
        });
      }

      beforeEach(() => {
        // `isWindows` is captured in the constructor, so the device must be set before
        // the component is created.
        platformUtilsService.getDevice.mockReturnValue(DeviceType.WindowsDesktop);

        fixture = TestBed.createComponent(SettingsComponent);
        component = fixture.componentInstance;
      });

      it("shows the enable autotype control when the MVP flag is enabled", async () => {
        mockAutotypeFlags(true, false);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotype()).toBe(true);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotype']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype control when the feature flag is disabled", async () => {
        // The top-level `beforeEach` already mocks every feature flag as false.
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotype()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotype']")),
        ).toBeNull();
      });

      it("hides the enable autotype control when only the GA flag is enabled", async () => {
        mockAutotypeFlags(false, true);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("hides the enable autotype control when both the MVP and GA flags are enabled", async () => {
        mockAutotypeFlags(true, true);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotype()).toBe(false);
      });

      it("shows the enable autotype GA control when the GA flag is enabled", async () => {
        mockAutotypeFlags(false, true);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotypeGa()).toBe(true);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotypeGa']")),
        ).not.toBeNull();
      });

      it("hides the enable autotype GA control when the feature flag is disabled", async () => {
        // The top-level `beforeEach` already mocks every feature flag as false.
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotypeGa()).toBe(false);
        expect(
          fixture.debugElement.query(By.css("bit-switch[formControlName='enableAutotypeGa']")),
        ).toBeNull();
      });

      it("hides the enable autotype GA control when only the MVP flag is enabled", async () => {
        mockAutotypeFlags(true, false);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

        expect((component as any).showEnableAutotypeGa()).toBe(false);
      });

      it("hides the enable autotype GA control when both the MVP and GA flags are enabled", async () => {
        mockAutotypeFlags(true, true);
        await component.ngOnInit();
        fixture.detectChanges();
        showPage("integrations");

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

    function createComponent(deviceType: DeviceType) {
      // `isMac` is captured in the constructor, so the device must be set before the component is
      // created.
      platformUtilsService.getDevice.mockReturnValue(deviceType);
      fixture = TestBed.createComponent(SettingsComponent);
      component = fixture.componentInstance;
    }

    /** Runs `ngOnInit` once, through change detection, and renders the result. */
    async function init() {
      (component as any).page.set("integrations");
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

  describe("DuckDuckGo integration logo", () => {
    afterEach(() => fixture.destroy());

    function render(deviceType: DeviceType) {
      // `showDuckDuckGoIntegrationOption` is captured in the constructor, so the device must be set
      // before the component is created.
      platformUtilsService.getDevice.mockReturnValue(deviceType);
      fixture = TestBed.createComponent(SettingsComponent);
      (fixture.componentInstance as any).page.set("integrations");
      fixture.detectChanges();
    }

    const logo = () => fixture.debugElement.query(By.css("[data-testid='settings-ddg-logo']"));
    const row = (): HTMLElement =>
      fixture.nativeElement.querySelector("#settings-row-duckDuckGoBrowserIntegration");

    it("shows a decorative logo next to the DuckDuckGo setting on macOS", () => {
      render(DeviceType.MacOsDesktop);

      expect(logo()).not.toBeNull();
      expect(logo().nativeElement.getAttribute("aria-hidden")).toBe("true");
      expect(logo().nativeElement.querySelector("svg")).not.toBeNull();
    });

    it("places the logo first in the row, outside the label and before the label text", () => {
      render(DeviceType.MacOsDesktop);

      const logoEl: HTMLElement = logo().nativeElement;
      const label: HTMLLabelElement = row().querySelector("bit-form-control label");

      expect(row().firstElementChild).toBe(logoEl);
      expect(label.contains(logoEl)).toBe(false);
      expect(logoEl.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("still toggles the DuckDuckGo form control from the switch", () => {
      render(DeviceType.MacOsDesktop);
      const ddgComponent = fixture.componentInstance as any;
      const saveSpy = jest
        .spyOn(ddgComponent, "saveDdgBrowserIntegration")
        .mockResolvedValue(undefined);

      const input: HTMLInputElement = row().querySelector(
        "bit-switch[formControlName='enableDuckDuckGoBrowserIntegration'] input[role='switch']",
      );
      const before = ddgComponent.form.value.enableDuckDuckGoBrowserIntegration;
      input.click();
      fixture.detectChanges();

      expect(ddgComponent.form.value.enableDuckDuckGoBrowserIntegration).toBe(!before);
      expect(saveSpy).toHaveBeenCalledTimes(1);
    });

    it("does not show the logo when the DuckDuckGo setting is hidden", () => {
      render(DeviceType.WindowsDesktop);

      expect(logo()).toBeNull();
    });
  });

  describe("switch state text", () => {
    const stateTexts = () =>
      fixture.debugElement
        .queryAll(By.css("bit-switch[formControlName='showQuickCopyActions']"))
        .map((el) =>
          closestFormControl(el)
            ?.query(By.css("[data-testid='settings-switch-state']"))
            ?.nativeElement.textContent?.trim(),
        );

    test.each([
      [true, "turnedOn"],
      [false, "turnedOff"],
    ])("shows the visible state text for a control set to %s", async (stored, text) => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(stored);

      await component.ngOnInit();
      fixture.detectChanges();
      showPage("general");

      expect(stateTexts()).toEqual([text]);
    });

    it("updates the state text when the control value changes", async () => {
      vaultCopyButtonsService.showQuickCopyActions$ = of(false);
      await component.ngOnInit();
      fixture.detectChanges();
      showPage("general");
      expect(stateTexts()).toEqual(["turnedOff"]);

      component.form.controls.showQuickCopyActions.setValue(true);
      fixture.detectChanges();

      expect(stateTexts()).toEqual(["turnedOn"]);
    });
  });

  describe("quick copy actions", () => {
    it("renders the quick copy actions checkbox", async () => {
      await component.ngOnInit();
      fixture.detectChanges();
      showPage("general");

      const showQuickCopyActionsInput = fixture.debugElement.query(
        By.css("bit-switch[formControlName='showQuickCopyActions']"),
      );
      expect(showQuickCopyActionsInput).not.toBeNull();
      expect(
        showQuickCopyActionsInput.nativeElement.querySelector(
          "input[type='checkbox'][role='switch']",
        ),
      ).not.toBeNull();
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

  describe("ssh agent switch", () => {
    it("follows the setting when the SSH agent setup dialog turns it on", async () => {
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

  describe("agent access", () => {
    it("loads the saved agent access settings", async () => {
      desktopSettingsService.agentAccessEnabled$ = of(true);
      desktopSettingsService.agentAccessPromptBehavior$ = of(
        AgentAccessPromptType.RememberUntilLock,
      );

      await component.ngOnInit();

      expect(component["form"].value.enableAgentAccess).toBe(true);
      expect(component["form"].value.agentAccessPromptBehavior).toBe(
        AgentAccessPromptType.RememberUntilLock,
      );
    });

    it("saves the switch", async () => {
      await component.ngOnInit();

      component["form"].controls.enableAgentAccess.setValue(true);
      await component["saveAgentAccess"]();

      expect(desktopSettingsService.setAgentAccessEnabled).toHaveBeenLastCalledWith(true);
    });

    it("opens the connect dialog when the switch is turned on", async () => {
      await component.ngOnInit();
      dialogService.open.mockClear();

      component["form"].controls.enableAgentAccess.setValue(true);
      await component["saveAgentAccess"]();

      expect(dialogService.open).toHaveBeenCalledWith(
        ConnectAgentDialogComponent,
        expect.objectContaining({ data: expect.objectContaining({ enabling: true }) }),
      );
    });

    it("switches agent access back off when the connect dialog is cancelled", async () => {
      await component.ngOnInit();
      dialogService.open.mockClear();
      component["form"].controls.enableAgentAccess.setValue(true);
      await component["saveAgentAccess"]();
      const { data } = dialogService.open.mock.calls[0][1] as { data: { onCancel: () => void } };

      data.onCancel();
      await Promise.resolve();

      expect(component["form"].controls.enableAgentAccess.value).toBe(false);
      expect(desktopSettingsService.setAgentAccessEnabled).toHaveBeenLastCalledWith(false);
    });

    it("does not open the connect dialog when the switch is turned off", async () => {
      await component.ngOnInit();
      dialogService.open.mockClear();

      component["form"].controls.enableAgentAccess.setValue(false);
      await component["saveAgentAccess"]();

      expect(dialogService.open).not.toHaveBeenCalled();
    });

    it("saves the new prompt behavior when changed", async () => {
      await component.ngOnInit();

      component["form"].controls.agentAccessPromptBehavior.setValue(
        AgentAccessPromptType.RememberUntilLock,
      );

      expect(desktopSettingsService.setAgentAccessPromptBehavior).toHaveBeenLastCalledWith(
        AgentAccessPromptType.RememberUntilLock,
      );
    });

    describe("on the Mac App Store build", () => {
      const render = async () => {
        // `isMacAppStore` is captured in the constructor.
        platformUtilsService.isMacAppStore.mockReturnValue(true);
        desktopSettingsService.agentAccessEnabled$ = of(true);
        fixture = TestBed.createComponent(SettingsComponent);
        fixture.detectChanges();
        await fixture.componentInstance.ngOnInit();
        (fixture.componentInstance as any).page.set("integrations");
        fixture.detectChanges();
      };
      const query = (selector: string): HTMLElement | null =>
        fixture.nativeElement.querySelector(selector);

      afterEach(() => {
        platformUtilsService.isMacAppStore.mockReset();
        fixture.destroy();
      });

      it("replaces the switch with an explanation and a Download button", async () => {
        await render();

        expect(query("[data-testid='agent-access-unavailable']")?.textContent).toContain(
          "agentAccessUnavailableMacAppStore",
        );
        expect(query("#settings-row-enableAgentAccess")).toBeNull();
        expect(query("#settings-row-agentAccessPromptBehavior")).toBeNull();
        expect(query("#settings-row-agentAccessConnect")).toBeNull();
      });

      it("opens the download page from the button", async () => {
        await render();

        query("#settings-agent-access_button_download")!.click();

        expect(platformUtilsService.launchUri).toHaveBeenCalledWith(BITWARDEN_DOWNLOAD_URL);
      });

      it("hides the agent access rows from search", async () => {
        await render();

        for (const id of [
          "enableAgentAccess",
          "agentAccessPromptBehavior",
          "agentAccessConnect",
        ] as const) {
          expect(fixture.componentInstance["isSearchVisible"](id)).toBe(false);
        }
        expect(fixture.componentInstance["isSearchVisible"]("agentAccessUnavailable")).toBe(true);
      });
    });

    it("shows the switch, not the explanation, outside the Mac App Store", async () => {
      await component.ngOnInit();
      showPage("integrations");

      expect(
        fixture.nativeElement.querySelector("[data-testid='agent-access-unavailable']"),
      ).toBeNull();
      expect(fixture.nativeElement.querySelector("#settings-row-enableAgentAccess")).not.toBeNull();
    });

    it("does not offer the Mac App Store explanation in search outside the Mac App Store", async () => {
      await component.ngOnInit();

      expect(component["isSearchVisible"]("agentAccessUnavailable")).toBeFalsy();
    });

    it("only offers the SSH client setup row in search while the SSH agent is on", async () => {
      await component.ngOnInit();

      component["form"].controls.enableSshAgent.setValue(false);
      expect(component["isSearchVisible"]("sshAgentSetup")).toBe(false);
      component["form"].controls.enableSshAgent.setValue(true);
      expect(component["isSearchVisible"]("sshAgentSetup")).toBe(true);
    });

    it("only offers the prompt behavior and setup rows in search while the switch is on", async () => {
      await component.ngOnInit();

      for (const id of ["agentAccessPromptBehavior", "agentAccessConnect"] as const) {
        component["form"].controls.enableAgentAccess.setValue(false);
        expect(component["isSearchVisible"](id)).toBe(false);
        component["form"].controls.enableAgentAccess.setValue(true);
        expect(component["isSearchVisible"](id)).toBe(true);
      }
      expect(component["isSearchVisible"]("enableAgentAccess")).toBe(true);
    });

    it.each([
      ["enableAgentAccess", false],
      ["agentAccessConnect", true],
      ["agentAccessPromptBehavior", true],
    ] as const)(
      "scrolls to and highlights the %s row when its search result is selected",
      async (id, enabled) => {
        await component.ngOnInit();
        component["form"].controls.enableAgentAccess.setValue(enabled);
        fixture.detectChanges();

        const entry = component["searchEntries"].find((e) => e.id === id)!;
        component["onSearchSelected"]({ entry, viaKeyboard: false });
        // Runs the afterNextRender hook that reveals the row.
        TestBed.tick();

        const row = fixture.nativeElement.querySelector(`#${entry.rowId}`) as HTMLElement;
        expect(component["page"]()).toBe("integrations");
        expect(row).not.toBeNull();
        expect(row.classList).toContain("tw-bg-bg-brand-softer");
      },
    );

    it("moves focus to the agent access switch when its search result is selected", async () => {
      await component.ngOnInit();
      fixture.detectChanges();

      const entry = component["searchEntries"].find((e) => e.id === "enableAgentAccess")!;
      component["onSearchSelected"]({ entry, viaKeyboard: true });
      TestBed.tick();

      expect(document.activeElement).toBe(
        fixture.nativeElement.querySelector("#settings-row-enableAgentAccess input[role='switch']"),
      );
    });

    it("renders the connect row and prompt select only while the switch is on", async () => {
      await component.ngOnInit();
      showPage("integrations");
      const el = fixture.nativeElement as HTMLElement;

      expect(el.querySelector("#settings-row-agentAccessPromptBehavior")).toBeNull();
      expect(el.querySelector("app-connect-agent")!.hasAttribute("hidden")).toBe(true);

      component["form"].controls.enableAgentAccess.setValue(true);
      fixture.detectChanges();

      expect(el.querySelector("#settings-row-agentAccessPromptBehavior")).not.toBeNull();
      expect(el.querySelector("app-connect-agent")!.hasAttribute("hidden")).toBe(false);
    });

    it("places the connect row directly after the switch row", async () => {
      await component.ngOnInit();
      showPage("integrations");

      const row = fixture.nativeElement.querySelector("#settings-row-enableAgentAccess");

      expect(row.nextElementSibling.id).toBe("settings-row-agentAccessConnect");
    });

    it("persists the switch when it is toggled in the page", async () => {
      await component.ngOnInit();
      showPage("integrations");

      fixture.nativeElement
        .querySelector("#settings-row-enableAgentAccess input[role='switch']")
        .click();
      fixture.detectChanges();

      expect(desktopSettingsService.setAgentAccessEnabled).toHaveBeenLastCalledWith(true);
    });

    it("offers exactly the Always and Remember until lock choices", async () => {
      await component.ngOnInit();

      expect(component["agentAccessPromptBehaviorOptions"].map((o) => o.value)).toEqual([
        AgentAccessPromptType.Always,
        AgentAccessPromptType.RememberUntilLock,
      ]);
    });

    it("labels each choice with its own copy and keeps the stored values", async () => {
      await component.ngOnInit();

      expect(component["agentAccessPromptBehaviorOptions"]).toEqual([
        { label: "agentAccessPromptBehaviorAlways", value: "always" },
        { label: "agentAccessPromptBehaviorRememberUntilLock", value: "rememberUntilLock" },
      ]);
    });

    it("lets the prompt select wrap under its label and keeps its accessible name and hint", async () => {
      await component.ngOnInit();
      component["form"].controls.enableAgentAccess.setValue(true);
      showPage("integrations");

      const row = fixture.nativeElement.querySelector(
        "#settings-row-agentAccessPromptBehavior",
      ) as HTMLElement;
      const selectRow = row.querySelector("[data-testid='settings-select-row']")!;
      const field = row.querySelector("[data-testid='agent-access-prompt-behavior-field']")!;

      expect(selectRow.classList).toContain("tw-flex-wrap");
      expect(field.classList).toContain("tw-max-w-full");
      expect(field.classList).not.toContain("tw-w-64");
      expect(field.querySelector("bit-label")!.textContent).toContain("agentAccessPromptBehavior");
      expect(field.querySelector("bit-hint")!.textContent).toContain(
        "agentAccessPromptBehaviorDesc",
      );
    });

    it("turns the switch off when the stored setting is turned off elsewhere", async () => {
      const enabled = new BehaviorSubject(true);
      desktopSettingsService.agentAccessEnabled$ = enabled;
      await component.ngOnInit();
      expect(component["form"].value.enableAgentAccess).toBe(true);

      enabled.next(false);

      expect(component["form"].value.enableAgentAccess).toBe(false);
    });
  });

  describe("account page search entries", () => {
    it.each([
      ["profileName", "account"],
      ["changeEmail", "account"],
      ["avatarColor", "account"],
      ["deauthorizeSessions", "account"],
      ["purgeVault", "account"],
      ["deleteAccount", "account"],
      ["premiumStatus", "premium"],
      ["licenseFile", "premium"],
      ["changePassword", "security"],
      ["fingerprintPhrase", "security"],
      ["newDeviceLoginProtection", "security"],
      ["twoFactorWebVault", "security"],
      ["passkeyLogin", "security"],
      ["kdfSettings", "security"],
      ["apiKey", "security"],
      ["emergencyAccessTrusted", "emergencyAccess"],
      ["emergencyAccessGrantee", "emergencyAccess"],
    ] as const)(
      "navigates to the %s page (%s) when its search result is selected",
      async (id, page) => {
        await component.ngOnInit();
        showPage("vault");

        const entry = component["searchEntries"].find((e) => e.id === id)!;
        component["onSearchSelected"]({ entry, viaKeyboard: false });
        TestBed.tick();
        fixture.detectChanges();

        expect(component["page"]()).toBe(page);
        expect(
          (fixture.nativeElement as HTMLElement).querySelector(`#settings-heading-${page}`),
        ).not.toBeNull();
      },
    );

    it("only offers the master password rows in search for users with a master password", async () => {
      userVerificationService.hasMasterPassword.mockResolvedValue(false);
      await component.ngOnInit();
      expect(component["isSearchVisible"]("changePassword")).toBe(false);
      expect(component["isSearchVisible"]("kdfSettings")).toBe(false);

      userVerificationService.hasMasterPassword.mockResolvedValue(true);
      await component.ngOnInit();
      expect(component["isSearchVisible"]("changePassword")).toBe(true);
      expect(component["isSearchVisible"]("kdfSettings")).toBe(true);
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

  describe("close", () => {
    const createFresh = () => {
      const f = TestBed.createComponent(SettingsComponent);
      f.detectChanges();
      return f;
    };

    it("goes back when the user came from another page in the app", () => {
      (router as any).currentNavigation = jest.fn().mockReturnValue({ previousNavigation: {} });

      const f = createFresh();
      f.debugElement.query(By.css("[data-testid='settings-close']")).nativeElement.click();

      expect(location.back).toHaveBeenCalled();
      expect(router.navigate).not.toHaveBeenCalled();
    });

    it("falls back to the vault when settings was the first navigation", () => {
      (router as any).currentNavigation = jest.fn().mockReturnValue(null);
      router.navigate.mockResolvedValue(true);

      const f = createFresh();
      f.debugElement.query(By.css("[data-testid='settings-close']")).nativeElement.click();

      expect(router.navigate).toHaveBeenCalledWith(["/vault"]);
      expect(location.back).not.toHaveBeenCalled();
    });
  });
});
