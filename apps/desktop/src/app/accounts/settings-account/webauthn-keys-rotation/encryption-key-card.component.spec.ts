import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { of } from "rxjs";

import { UserDecryptionOptionsServiceAbstraction } from "@bitwarden/auth/common";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { DeviceTrustServiceAbstraction } from "@bitwarden/common/key-management/device-trust/abstractions/device-trust.service.abstraction";
import { KeyConnectorService } from "@bitwarden/common/key-management/key-connector/abstractions/key-connector.service";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { UserKey } from "@bitwarden/common/types/key";
import { DialogService } from "@bitwarden/components";
import { KdfConfigService, KeyService } from "@bitwarden/key-management";
import { KeyRotationDialogComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { Argon2KdfConfig, EncryptionType, PBKDF2KdfConfig } from "@bitwarden/legacy-crypto";

import { ChangeKdfDialogComponent } from "./change-kdf-dialog.component";
import { EncryptionKeyCardComponent } from "./encryption-key-card.component";

describe("EncryptionKeyCardComponent", () => {
  const userId = "user-id" as UserId;
  let fixture: ComponentFixture<EncryptionKeyCardComponent>;
  let component: EncryptionKeyCardComponent;
  let userDecryptionOptionsService: MockProxy<UserDecryptionOptionsServiceAbstraction>;
  let keyConnectorService: MockProxy<KeyConnectorService>;
  let deviceTrustService: MockProxy<DeviceTrustServiceAbstraction>;
  let kdfConfigService: MockProxy<KdfConfigService>;
  let dialogService: MockProxy<DialogService>;
  let keyService: MockProxy<KeyService>;
  let configService: MockProxy<ConfigService>;

  const query = (selector: string): HTMLElement | null =>
    fixture.nativeElement.querySelector(selector);

  function setUnlock({
    masterPassword = false,
    keyConnector = false,
    managingOrg = false,
    tde = false,
  }) {
    userDecryptionOptionsService.hasMasterPasswordById$.mockReturnValue(of(masterPassword));
    keyConnectorService.getUsesKeyConnector.mockResolvedValue(keyConnector);
    keyConnectorService.getManagingOrganization.mockResolvedValue(
      managingOrg ? mock<Organization>() : (null as unknown as Organization),
    );
    deviceTrustService.supportsDeviceTrustByUserId$.mockReturnValue(of(tde));
  }

  function setUserKey(type: EncryptionType | null, forceUpgradeV2 = false) {
    keyService.userKey$.mockReturnValue(
      of(type == null ? null : ({ inner: () => ({ type }) } as unknown as UserKey)),
    );
    configService.getFeatureFlag$.mockImplementation(((flag: FeatureFlag) =>
      of(flag === FeatureFlag.ForceUpgradeV2Encryption ? forceUpgradeV2 : false)) as never);
  }

  async function create() {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    await TestBed.configureTestingModule({
      imports: [EncryptionKeyCardComponent],
      providers: [
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        {
          provide: UserDecryptionOptionsServiceAbstraction,
          useValue: userDecryptionOptionsService,
        },
        { provide: KeyConnectorService, useValue: keyConnectorService },
        { provide: DeviceTrustServiceAbstraction, useValue: deviceTrustService },
        { provide: KdfConfigService, useValue: kdfConfigService },
        { provide: DialogService, useValue: dialogService },
        { provide: I18nService, useValue: i18nService },
        { provide: KeyService, useValue: keyService },
        { provide: ConfigService, useValue: configService },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(EncryptionKeyCardComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => {
    userDecryptionOptionsService = mock<UserDecryptionOptionsServiceAbstraction>();
    keyConnectorService = mock<KeyConnectorService>();
    deviceTrustService = mock<DeviceTrustServiceAbstraction>();
    kdfConfigService = mock<KdfConfigService>();
    kdfConfigService.getKdfConfig$.mockReturnValue(of(PBKDF2KdfConfig.createDefault()));
    dialogService = mock<DialogService>();
    keyService = mock<KeyService>();
    configService = mock<ConfigService>();
    setUserKey(EncryptionType.AesCbc256_HmacSha256_B64);
  });

  afterEach(() => jest.restoreAllMocks());

  it("is hidden when the account has no master password and no rotatable unlock", async () => {
    setUnlock({});
    await create();

    expect(component.available()).toBe(false);
    expect(query("[role='group']")).toBeNull();
  });

  describe("master password account", () => {
    beforeEach(() => setUnlock({ masterPassword: true }));

    it("renders the group header, card and both row ids", async () => {
      await create();

      expect(component.available()).toBe(true);
      expect(query("[role='group']")?.getAttribute("aria-labelledby")).toBe(
        "settings-encryption-key-header",
      );
      expect(query("h3#settings-encryption-key-header")).not.toBeNull();
      expect(query("bit-card-segmented #settings-row-kdfSettings")).not.toBeNull();
      expect(query("bit-card-segmented #settings-row-rotateEncryptionKey")).not.toBeNull();
    });

    it("shows the current algorithm", async () => {
      kdfConfigService.getKdfConfig$.mockReturnValue(of(Argon2KdfConfig.createDefault()));
      await create();

      expect(query("[data-testid='kdf-current-algorithm']")?.textContent?.trim()).toBe("Argon2id");
    });

    it("opens the KDF dialog with the current config", async () => {
      const config = PBKDF2KdfConfig.createDefault();
      kdfConfigService.getKdfConfig$.mockReturnValue(of(config));
      const openSpy = jest.spyOn(ChangeKdfDialogComponent, "open").mockReturnValue(null!);
      await create();

      (query("#settings-encryption-key_button_change-kdf") as HTMLButtonElement).click();

      expect(openSpy).toHaveBeenCalledWith(dialogService, { kdfConfig: config });
    });

    it("disables the KDF change until the config has loaded", async () => {
      kdfConfigService.getKdfConfig$.mockReturnValue(of(null));
      await create();

      expect(
        (query("#settings-encryption-key_button_change-kdf") as HTMLButtonElement).getAttribute(
          "aria-disabled",
        ),
      ).toBe("true");
    });

    it("warns that rotation logs out every session", async () => {
      await create();

      expect(query("[data-testid='rotate-key-logout-warning']")?.textContent?.trim()).toBe(
        "settingsRotateKeyLogoutWarningVfo1",
      );
    });

    it("keeps rotation disabled with an explanation for a v1 user while the force-upgrade flag is off", async () => {
      const openSpy = jest.spyOn(KeyRotationDialogComponent, "open").mockReturnValue(null!);
      await create();

      const button = query("#settings-encryption-key_button_rotate-key") as HTMLButtonElement;
      expect(button.getAttribute("aria-disabled")).toBe("true");
      expect(query("[data-testid='rotate-key-unavailable']")).not.toBeNull();
      (component as unknown as { openRotateKey(): void }).openRotateKey();
      expect(openSpy).not.toHaveBeenCalled();
    });

    it("enables rotation for a v1 user when the force-upgrade flag is on", async () => {
      setUserKey(EncryptionType.AesCbc256_HmacSha256_B64, true);
      const openSpy = jest.spyOn(KeyRotationDialogComponent, "open").mockReturnValue(null!);
      await create();

      const button = query("#settings-encryption-key_button_rotate-key") as HTMLButtonElement;
      expect(button.getAttribute("aria-disabled")).not.toBe("true");
      expect(query("[data-testid='rotate-key-unavailable']")).toBeNull();
      button.click();
      expect(openSpy).toHaveBeenCalledWith(dialogService);
    });

    it("enables rotation for a v2 user regardless of the flag", async () => {
      setUserKey(EncryptionType.CoseEncrypt0, false);
      await create();

      const button = query("#settings-encryption-key_button_rotate-key") as HTMLButtonElement;
      expect(button.getAttribute("aria-disabled")).not.toBe("true");
    });

    it("keeps rotation disabled when the user key is unavailable", async () => {
      setUserKey(null, true);
      await create();

      expect(
        (query("#settings-encryption-key_button_rotate-key") as HTMLButtonElement).getAttribute(
          "aria-disabled",
        ),
      ).toBe("true");
    });
  });

  it("shows rotation but not KDF for a Key Connector account with a managing organization", async () => {
    setUnlock({ keyConnector: true, managingOrg: true });
    await create();

    expect(component.available()).toBe(true);
    expect(query("#settings-row-kdfSettings")).toBeNull();
    expect(query("#settings-row-rotateEncryptionKey")).not.toBeNull();
  });

  it("hides everything for a Key Connector account without a managing organization", async () => {
    setUnlock({ keyConnector: true, managingOrg: false });
    await create();

    expect(component.available()).toBe(false);
  });

  it("shows rotation for a trusted device encryption account", async () => {
    setUnlock({ tde: true });
    await create();

    expect(query("#settings-row-rotateEncryptionKey")).not.toBeNull();
    expect(query("#settings-row-kdfSettings")).toBeNull();
  });
});
