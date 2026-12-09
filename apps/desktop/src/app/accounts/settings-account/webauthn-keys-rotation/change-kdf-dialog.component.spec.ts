import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { SdkService } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { DIALOG_DATA, DialogRef, DialogService } from "@bitwarden/components";
import { ChangeKdfConfirmationComponent } from "@bitwarden/key-management-ui";
// eslint-disable-next-line no-restricted-imports
import { Argon2KdfConfig, KdfConfig, KdfType, PBKDF2KdfConfig } from "@bitwarden/legacy-crypto";

import { ChangeKdfDialogComponent } from "./change-kdf-dialog.component";

type FormShape = {
  controls: {
    kdf: { setValue(v: KdfType): void };
    iterations: { value: number | null; setValue(v: number | null): void };
    memory: { value: number | null };
    parallelism: { value: number | null };
  };
  invalid: boolean;
};

describe("ChangeKdfDialogComponent", () => {
  let fixture: ComponentFixture<ChangeKdfDialogComponent>;
  let component: ChangeKdfDialogComponent;
  let dialogRef: MockProxy<DialogRef>;
  let dialogService: MockProxy<DialogService>;
  let argon2Compliant: boolean;

  const form = () => (component as unknown as { form: FormShape }).form;
  const submit = () => (component as unknown as { submit: () => Promise<void> }).submit();
  const kdfOptions = () =>
    (component as unknown as { kdfOptions: () => { value: KdfType }[] }).kdfOptions();

  async function create(kdfConfig: KdfConfig) {
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);
    const sdkService = mock<SdkService>();
    const cipherSuite = {
      is_kdf_compliant: jest.fn((config: { argon2id?: unknown }) =>
        "argon2id" in config ? argon2Compliant : true,
      ),
    };
    Object.defineProperty(sdkService, "client$", {
      value: new BehaviorSubject({ crypto_cipher_suite: () => cipherSuite }),
    });

    await TestBed.configureTestingModule({
      imports: [ChangeKdfDialogComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: { kdfConfig } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: DialogService, useValue: dialogService },
        { provide: SdkService, useValue: sdkService },
        { provide: I18nService, useValue: i18nService },
      ],
    })
      // DialogModule provides its own DialogService; replace it so the hand-off can be asserted.
      .overrideComponent(ChangeKdfDialogComponent, {
        add: { providers: [{ provide: DialogService, useValue: dialogService }] },
      })
      .compileComponents();

    fixture = TestBed.createComponent(ChangeKdfDialogComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  }

  beforeEach(() => {
    dialogRef = mock<DialogRef>();
    dialogService = mock<DialogService>();
    argon2Compliant = true;
  });

  it("starts from the current PBKDF2 config and shows the warning", async () => {
    await create(new PBKDF2KdfConfig(700_000));

    expect(form().controls.iterations.value).toBe(700_000);
    expect(
      fixture.nativeElement.querySelector("[data-testid='change-kdf-warning']"),
    ).not.toBeNull();
    expect(fixture.nativeElement.querySelector("#change-kdf-dialog_input_memory")).toBeNull();
  });

  it("switches to Argon2id defaults when the algorithm changes", async () => {
    await create(PBKDF2KdfConfig.createDefault());

    form().controls.kdf.setValue(KdfType.Argon2id);
    fixture.detectChanges();

    expect(form().controls.iterations.value).toBe(Argon2KdfConfig.ITERATIONS.defaultValue);
    expect(form().controls.memory.value).toBe(Argon2KdfConfig.MEMORY.defaultValue);
    expect(form().controls.parallelism.value).toBe(Argon2KdfConfig.PARALLELISM.defaultValue);
    expect(fixture.nativeElement.querySelector("#change-kdf-dialog_input_memory")).not.toBeNull();
  });

  it("offers only compliant algorithms", async () => {
    argon2Compliant = false;
    await create(PBKDF2KdfConfig.createDefault());

    expect(kdfOptions().map((o) => o.value)).toEqual([KdfType.PBKDF2_SHA256]);
  });

  it("rejects out-of-range values without opening re-authentication", async () => {
    await create(PBKDF2KdfConfig.createDefault());
    form().controls.iterations.setValue(PBKDF2KdfConfig.ITERATIONS.min - 1);

    await submit();

    expect(form().invalid).toBe(true);
    expect(dialogService.open).not.toHaveBeenCalled();
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("hands the chosen config to the shared master password confirmation", async () => {
    await create(PBKDF2KdfConfig.createDefault());
    form().controls.iterations.setValue(800_000);

    await submit();

    expect(dialogRef.close).toHaveBeenCalled();
    expect(dialogService.open).toHaveBeenCalledWith(ChangeKdfConfirmationComponent, {
      data: { kdfConfig: new PBKDF2KdfConfig(800_000) },
    });
  });

  it("builds an Argon2id config from the form", async () => {
    await create(new Argon2KdfConfig(4, 128, 6));

    await submit();

    expect(dialogService.open).toHaveBeenCalledWith(ChangeKdfConfirmationComponent, {
      data: { kdfConfig: new Argon2KdfConfig(4, 128, 6) },
    });
  });
});
