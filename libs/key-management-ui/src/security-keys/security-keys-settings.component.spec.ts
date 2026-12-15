import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { AccountKeys, SecurityKeysComponentService } from "./security-keys-component.service";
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
  let accountKeys: BehaviorSubject<AccountKeys>;

  beforeEach(async () => {
    showChangeKdf = new BehaviorSubject<boolean>(false);
    showKeyRotation = new BehaviorSubject<boolean>(false);
    accountKeys = new BehaviorSubject<AccountKeys>({
      signature: ["userSigningKey"],
      publicKeyEncryption: ["userPrivateKey"],
      symmetric: ["userEncryptionKey"],
    });

    const securityKeysComponentService = {
      showChangeKdf$: showChangeKdf.asObservable(),
      showKeyRotation$: showKeyRotation.asObservable(),
      accountKeys$: accountKeys.asObservable(),
    } as unknown as SecurityKeysComponentService;

    await TestBed.configureTestingModule({
      imports: [SecurityKeysSettingsComponent],
      providers: [{ provide: I18nService, useValue: { t: (key: string) => key } }],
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
    function accountKeysText(): string {
      return fixture.debugElement.query(By.css("[data-testid='account-keys']")).nativeElement
        .textContent;
    }

    it("lists each key under its key type", async () => {
      await renderComponent();

      const text = accountKeysText();
      expect(text).toContain("signatureKeys");
      expect(text).toContain("userSigningKey");
      expect(text).toContain("publicKeyEncryptionKeys");
      expect(text).toContain("userPrivateKey");
      expect(text).toContain("symmetricKeys");
      expect(text).toContain("userEncryptionKey");
    });

    it("shows an empty row for a key type without keys", async () => {
      accountKeys.next({
        signature: [],
        publicKeyEncryption: ["userPrivateKey"],
        symmetric: ["userEncryptionKey"],
      });

      await renderComponent();

      expect(accountKeysText()).toContain("noKeysOfType");
      expect(accountKeysText()).not.toContain("userSigningKey");
    });
  });
});
