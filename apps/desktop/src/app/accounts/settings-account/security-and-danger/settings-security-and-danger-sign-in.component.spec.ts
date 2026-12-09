import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { DialogService } from "@bitwarden/components";

import { DeviceManagementDialogComponent } from "../../../../auth/device-management/device-management-dialog.component";
import { ChangePasswordDialogComponent } from "../../../../auth/password-management/change-password-dialog.component";

import { FingerprintPhraseService } from "./fingerprint-phrase.service";
import { NewDeviceLoginProtectionDialogComponent } from "./new-device-login-protection-dialog.component";
import { SettingsSecurityAndDangerSignInComponent } from "./settings-security-and-danger-sign-in.component";

describe("SettingsSecurityAndDangerSignInComponent", () => {
  const userId = "user-id" as UserId;

  let fixture: ComponentFixture<SettingsSecurityAndDangerSignInComponent>;
  let component: SettingsSecurityAndDangerSignInComponent;

  let accountService: ReturnType<typeof mockAccountServiceWith>;
  let userDecryptionOptionsService: MockProxy<UserDecryptionOptionsServiceAbstraction>;
  let configService: MockProxy<ConfigService>;
  let dialogService: MockProxy<DialogService>;
  let fingerprintPhraseService: MockProxy<FingerprintPhraseService>;

  let hasMasterPassword$: BehaviorSubject<boolean>;
  let verifyNewDeviceLogin$: BehaviorSubject<boolean>;
  let flags: Partial<Record<FeatureFlag, boolean>>;

  async function setup(phrase: string[] | null = ["apple", "banana", "cherry"]) {
    accountService = mockAccountServiceWith(userId);
    verifyNewDeviceLogin$ = new BehaviorSubject<boolean>(true);
    accountService.accountVerifyNewDeviceLogin$ = verifyNewDeviceLogin$;

    hasMasterPassword$ = new BehaviorSubject<boolean>(true);
    userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
    userDecryptionOptionsService.hasMasterPasswordById$.mockReturnValue(hasMasterPassword$);

    configService = mock<ConfigService>();
    configService.getFeatureFlag$.mockImplementation((flag) => of(flags[flag] ?? false) as any);

    dialogService = mock<DialogService>();
    fingerprintPhraseService = mock<FingerprintPhraseService>();
    fingerprintPhraseService.get.mockResolvedValue(phrase);

    await TestBed.configureTestingModule({
      imports: [SettingsSecurityAndDangerSignInComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        {
          provide: UserDecryptionOptionsServiceAbstraction,
          useValue: userDecryptionOptionsService,
        },
        { provide: ConfigService, useValue: configService },
        { provide: DialogService, useValue: dialogService },
        { provide: FingerprintPhraseService, useValue: fingerprintPhraseService },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsSecurityAndDangerSignInComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function row(id: string) {
    return fixture.debugElement.query(By.css(`#settings-row-${id}`));
  }

  function click(buttonId: string) {
    const button = fixture.debugElement.query(By.css(`#${buttonId}`));
    button.nativeElement.click();
  }

  beforeEach(() => {
    flags = {};
  });

  afterEach(() => {
    jest.clearAllMocks();
  });

  it("renders a labelled group with an h3 header", async () => {
    await setup();
    const group = fixture.debugElement.query(By.css("[role=group]"));
    const header = fixture.debugElement.query(By.css("h3"));

    expect(group.attributes["aria-labelledby"]).toBe("settings-sign-in-security-header");
    expect(header.attributes["id"]).toBe("settings-sign-in-security-header");
    expect(fixture.debugElement.query(By.css("bit-card-segmented"))).not.toBeNull();
  });

  it("is always available", async () => {
    await setup();
    expect(component.available()).toBe(true);
  });

  describe("change master password", () => {
    it("is hidden for users without a master password", async () => {
      await setup();
      hasMasterPassword$.next(false);
      fixture.detectChanges();

      expect(row("changePassword")).toBeNull();
    });

    it("opens the change password dialog", async () => {
      await setup();

      click("settings-sign-in-security_button_change-password");
      await fixture.whenStable();

      expect(dialogService.open).toHaveBeenCalledWith(ChangePasswordDialogComponent);
      expect(dialogService.openSimpleDialog).not.toHaveBeenCalled();
    });
  });

  describe("devices", () => {
    it("is hidden when the desktop devices flag is off", async () => {
      await setup();
      expect(row("devices")).toBeNull();
    });

    it("opens the device management dialog when the flag is on", async () => {
      flags[FeatureFlag.PM34210_DesktopAddDevices] = true;
      await setup();

      click("settings-sign-in-security_button_devices");

      expect(dialogService.open).toHaveBeenCalledWith(DeviceManagementDialogComponent);
    });
  });

  describe("fingerprint phrase", () => {
    it("shows the phrase on the page with a learn more link at the end of the description", async () => {
      await setup();
      expect(row("fingerprintPhrase")).not.toBeNull();

      const phrase = fixture.debugElement.query(
        By.css("[data-testid=settings-fingerprint-phrase]"),
      );
      const link = fixture.debugElement.query(
        By.css("#settings-sign-in-security_link_fingerprint-phrase-help"),
      );

      expect(phrase.nativeElement.textContent.trim()).toBe("apple-banana-cherry");
      expect(link.nativeElement.getAttribute("href")).toBe(
        "https://bitwarden.com/help/fingerprint-phrase/",
      );
      expect(fingerprintPhraseService.open).not.toHaveBeenCalled();
    });

    it("omits the phrase when none is available", async () => {
      await setup(null);

      expect(
        fixture.debugElement.query(By.css("[data-testid=settings-fingerprint-phrase]")),
      ).toBeNull();
    });
  });

  describe("new device login protection", () => {
    it("shows the on state with a turn off action", async () => {
      await setup();
      const state = fixture.debugElement.query(
        By.css("[data-testid=settings-new-device-login-protection-state]"),
      );
      const button = fixture.debugElement.query(
        By.css("#settings-sign-in-security_button_new-device-login-protection"),
      );

      expect(state.nativeElement.textContent.trim()).toBe("turnedOn");
      expect(button.nativeElement.textContent.trim()).toBe("disable");
    });

    it("shows the off state with a turn on action", async () => {
      await setup();
      verifyNewDeviceLogin$.next(false);
      fixture.detectChanges();

      const state = fixture.debugElement.query(
        By.css("[data-testid=settings-new-device-login-protection-state]"),
      );
      const button = fixture.debugElement.query(
        By.css("#settings-sign-in-security_button_new-device-login-protection"),
      );

      expect(state.nativeElement.textContent.trim()).toBe("turnedOff");
      expect(button.nativeElement.textContent.trim()).toBe("turnOnNewDeviceLoginProtection");
    });

    it("opens the verification dialog", async () => {
      await setup();

      click("settings-sign-in-security_button_new-device-login-protection");

      expect(dialogService.open).toHaveBeenCalledWith(NewDeviceLoginProtectionDialogComponent);
    });
  });
});
