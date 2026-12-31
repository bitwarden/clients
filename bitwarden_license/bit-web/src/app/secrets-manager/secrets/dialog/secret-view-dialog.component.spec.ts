import { NO_ERRORS_SCHEMA } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { ReactiveFormsModule } from "@angular/forms";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { JslibModule } from "@bitwarden/angular/jslib.module";
import { SecretExpirationStatus, SecretService, SecretView } from "@bitwarden/bit-sm";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DIALOG_DATA } from "@bitwarden/components";

import { SecretViewDialogComponent } from "./secret-view-dialog.component";

describe("SecretViewDialogComponent expiration", () => {
  const SAVED_DATE = "2027-06-01T16:45:12.345Z";

  let fixture: ComponentFixture<SecretViewDialogComponent>;
  let secretService: MockProxy<SecretService>;

  function makeSecret(overrides: Partial<SecretView> = {}): SecretView {
    const secret = new SecretView();
    secret.id = "secret-1";
    secret.name = "name";
    secret.value = "value";
    secret.note = "note";
    secret.read = true;
    secret.write = false;
    return Object.assign(secret, overrides);
  }

  async function setup(flag: boolean, secret: SecretView) {
    secretService = mock<SecretService>();
    secretService.getBySecretId.mockResolvedValue(secret);

    const configService = mock<ConfigService>();
    configService.getFeatureFlag.mockImplementation(
      async (f: FeatureFlag) => f === FeatureFlag.SecretExpiration && flag,
    );

    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      declarations: [SecretViewDialogComponent],
      imports: [ReactiveFormsModule, JslibModule],
      providers: [
        { provide: DIALOG_DATA, useValue: { organizationId: "org-1", secretId: "secret-1" } },
        { provide: SecretService, useValue: secretService },
        { provide: ConfigService, useValue: configService },
        { provide: I18nService, useValue: i18nService },
      ],
      // The component library pieces are left out; only the dialog's own markup is checked.
      schemas: [NO_ERRORS_SCHEMA],
    }).compileComponents();

    fixture = TestBed.createComponent(SecretViewDialogComponent);
    await fixture.componentInstance.ngOnInit();
    fixture.detectChanges();
  }

  function element<T extends HTMLElement>(testId: string): T | null {
    return (
      (fixture.debugElement.query(By.css(`[data-testid="${testId}"]`))?.nativeElement as T) ?? null
    );
  }

  it("shows nothing about expiration with the feature flag off", async () => {
    await setup(false, makeSecret({ expiresAt: SAVED_DATE }));

    expect(element("secret-view-expiration")).toBeNull();
    expect(element("secret-view-expired")).toBeNull();
  });

  it("shows the date, in local time, to a user without write access and does not let them change it", async () => {
    await setup(
      true,
      makeSecret({ expiresAt: SAVED_DATE, expirationStatus: SecretExpirationStatus.Active }),
    );

    const input = element<HTMLInputElement>("secret-view-expiration")!;
    const local = new Date(SAVED_DATE);
    expect(input.value).toContain(String(local.getFullYear()));
    expect(input.value).toContain(String(local.getDate()));
    expect(input.readOnly).toBe(true);
    expect(element("secret-view-expired")).toBeNull();
    // The view dialog has no way to save anything.
    expect(secretService.update).not.toHaveBeenCalled();
    expect(fixture.debugElement.query(By.css("sm-secret-expiration"))).toBeNull();
  });

  it("shows that a secret never expires", async () => {
    await setup(true, makeSecret({ expiresAt: null }));

    expect(element<HTMLInputElement>("secret-view-expiration")!.value).toBe("never");
    expect(element("secret-view-expired")).toBeNull();
  });

  it("marks a secret the server reports as expired", async () => {
    await setup(
      true,
      makeSecret({ expiresAt: SAVED_DATE, expirationStatus: SecretExpirationStatus.Expired }),
    );

    expect(element("secret-view-expired")).not.toBeNull();
  });

  it("marks a secret with a past date as expired when the server sends no status", async () => {
    await setup(true, makeSecret({ expiresAt: "2020-06-01T16:45:12.345Z" }));

    expect(element("secret-view-expired")).not.toBeNull();
  });
});
