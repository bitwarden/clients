import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { ChangeKdfModule } from "../change-kdf/change-kdf.module";
import { KeyRotationComponent } from "../key-rotation/key-rotation.component";

import { KeyTables, KeysInfoService } from "./keys-info.service";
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
  let userKeys: BehaviorSubject<KeyTables>;

  beforeEach(async () => {
    showChangeKdf = new BehaviorSubject<boolean>(false);
    showKeyRotation = new BehaviorSubject<boolean>(false);
    userKeys = new BehaviorSubject<KeyTables>({
      signature: [{ name: "userSigningKey", algorithm: "ML-DSA-44", keyId: "bb22" }],
      publicKeyEncryption: [],
      symmetric: [],
    });

    const securityKeysComponentService = {
      showChangeKdf$: showChangeKdf.asObservable(),
      showKeyRotation$: showKeyRotation.asObservable(),
    } as unknown as SecurityKeysComponentService;

    await TestBed.configureTestingModule({
      imports: [SecurityKeysSettingsComponent],
      providers: [
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: KeysInfoService, useValue: { userKeys$: userKeys.asObservable() } },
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
    it("lists the user's keys", async () => {
      await renderComponent();

      const text = fixture.debugElement.query(By.css("[data-testid='account-keys']")).nativeElement
        .textContent;
      expect(text).toContain("userSigningKey");
      expect(text).toContain("ML-DSA-44");
    });
  });
});
