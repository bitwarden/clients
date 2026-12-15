import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { MockSdkService } from "@bitwarden/common/platform/spec/mock-sdk.service";
import { mockAccountServiceWith } from "@bitwarden/common/spec";
import { UserId } from "@bitwarden/common/types/guid";
import { newGuid } from "@bitwarden/guid";
import { UserKeysInfoResponse } from "@bitwarden/sdk-internal";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { SecurityKeysComponentService } from "./security-keys-component.service";
import { SecurityKeysSettingsComponent } from "./security-keys-settings.component";

@Component({
  selector: "app-user-key-rotation",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockKeyRotationComponent {}

@Component({
  selector: "app-change-kdf",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class MockChangeKdfComponent {}

describe("SecurityKeysSettingsComponent", () => {
  let fixture: ComponentFixture<SecurityKeysSettingsComponent>;

  let showChangeKdf: BehaviorSubject<boolean>;
  let showKeyRotation: BehaviorSubject<boolean>;
  let sdkService: MockSdkService;

  const userId = newGuid() as UserId;
  const v2UserKeysInfo: UserKeysInfoResponse = {
    userKey: { algorithm: "XAes256Gcm", keyId: "aa11" },
    privateKey: { algorithm: "RsaOaepSha1", keyId: undefined },
    signingKey: { algorithm: "MlDsa44", keyId: "bb22" },
  };

  beforeEach(async () => {
    showChangeKdf = new BehaviorSubject<boolean>(false);
    showKeyRotation = new BehaviorSubject<boolean>(false);
    sdkService = new MockSdkService();

    const securityKeysComponentService = {
      showChangeKdf$: showChangeKdf.asObservable(),
      showKeyRotation$: showKeyRotation.asObservable(),
    } as unknown as SecurityKeysComponentService;

    await TestBed.configureTestingModule({
      imports: [SecurityKeysSettingsComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: AccountService, useValue: mockAccountServiceWith(userId) },
        { provide: SdkService, useValue: sdkService },
      ],
    })
      .overrideComponent(SecurityKeysSettingsComponent, {
        remove: {
          imports: [ChangeKdfModule, KeyRotationComponent],
          providers: [SecurityKeysComponentService],
        },
        add: {
          imports: [MockChangeKdfComponent, MockKeyRotationComponent],
          providers: [
            { provide: SecurityKeysComponentService, useValue: securityKeysComponentService },
          ],
        },
      })
      .compileComponents();
  });

  async function renderComponent() {
    fixture = TestBed.createComponent(SecurityKeysSettingsComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function changeKdfElement() {
    return fixture.debugElement.query(By.directive(MockChangeKdfComponent));
  }

  function keyRotationElement() {
    return fixture.debugElement.query(By.directive(MockKeyRotationComponent));
  }

  describe("KDF settings", () => {
    it("shows the KDF settings when the component service shows them", async () => {
      showChangeKdf.next(true);

      await renderComponent();

      expect(changeKdfElement()).not.toBeNull();
    });

    it("hides the KDF settings when the component service hides them", async () => {
      showChangeKdf.next(false);

      await renderComponent();

      expect(changeKdfElement()).toBeNull();
    });
  });

  describe("key rotation", () => {
    it("shows key rotation when the component service shows it", async () => {
      showKeyRotation.next(true);

      await renderComponent();

      expect(keyRotationElement()).not.toBeNull();
    });

    it("hides key rotation when the component service hides it", async () => {
      showKeyRotation.next(false);

      await renderComponent();

      expect(keyRotationElement()).toBeNull();
    });
  });

  describe("keys", () => {
    function keysText(): string {
      return fixture.debugElement.query(By.css("[data-testid='account-keys']")).nativeElement
        .textContent;
    }

    function returnUserKeysInfo(info: UserKeysInfoResponse) {
      sdkService.simulate.userLogin(userId).crypto.mockDeep().user_keys_info.mockReturnValue(info);
    }

    it("lists each key's name, algorithm and key ID under its key type", async () => {
      returnUserKeysInfo(v2UserKeysInfo);

      await renderComponent();

      const text = keysText();
      expect(text).toContain("keysDesc");
      expect(text).toContain("userSigningKey");
      expect(text).toContain("ML-DSA-44");
      expect(text).toContain("bb22");
      expect(text).toContain("userPrivateKey");
      expect(text).toContain("RSA-OAEP-SHA1");
      expect(text).toContain("—");
      expect(text).toContain("userEncryptionKey");
      expect(text).toContain("XAES-256-GCM");
      expect(text).toContain("aa11");
    });

    it("shows an empty row for a V1 account's signature keys", async () => {
      returnUserKeysInfo({
        ...v2UserKeysInfo,
        userKey: { algorithm: "Aes256CbcHmac", keyId: "aa11" },
        signingKey: undefined,
      });

      await renderComponent();

      expect(keysText()).toContain("noKeysOfType");
      expect(keysText()).toContain("AES-256-CBC-HMAC-SHA256");
      expect(keysText()).not.toContain("userSigningKey");
    });

    it("lists no keys when the SDK cannot describe them", async () => {
      sdkService.simulate
        .userLogin(userId)
        .crypto.mockDeep()
        .user_keys_info.mockImplementation(() => {
          throw new Error("The key is not available");
        });

      await renderComponent();

      expect(keysText()).not.toContain("userEncryptionKey");
      expect(keysText()).toContain("noKeysOfType");
    });
  });
});
