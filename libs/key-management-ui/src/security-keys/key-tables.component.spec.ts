import { ComponentFixture, TestBed } from "@angular/core/testing";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { KeyTablesComponent } from "./key-tables.component";
import { KeyTables } from "./keys-info.service";

describe("KeyTablesComponent", () => {
  let fixture: ComponentFixture<KeyTablesComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [KeyTablesComponent],
      providers: [{ provide: I18nService, useValue: { t: (key: string) => key } }],
    }).compileComponents();
  });

  function render(keys: KeyTables): string {
    fixture = TestBed.createComponent(KeyTablesComponent);
    fixture.componentRef.setInput("keys", keys);
    fixture.componentRef.setInput("description", "keysDesc");
    fixture.detectChanges();
    return fixture.nativeElement.textContent;
  }

  it("lists each key's name, algorithm and key ID under its key type", () => {
    const text = render({
      signature: [{ name: "userSigningKey", algorithm: "ML-DSA-44", keyId: "bb22" }],
      publicKeyEncryption: [
        { name: "userPrivateKey", algorithm: "RSA-OAEP-SHA1", keyId: undefined },
      ],
      symmetric: [{ name: "userEncryptionKey", algorithm: "XAES-256-GCM", keyId: "aa11" }],
    });

    expect(text).toContain("keysDesc");
    expect(text).toContain("signatureKeys");
    expect(text).toContain("ML-DSA-44");
    expect(text).toContain("bb22");
    expect(text).toContain("RSA-OAEP-SHA1");
    expect(text).toContain("—");
    expect(text).toContain("XAES-256-GCM");
    expect(text).toContain("aa11");
  });

  it("shows an empty row for a key type without keys", () => {
    const text = render({
      signature: [],
      publicKeyEncryption: [],
      symmetric: [{ name: "userEncryptionKey", algorithm: "XAES-256-GCM", keyId: "aa11" }],
    });

    expect(text).toContain("noKeysOfType");
  });
});
