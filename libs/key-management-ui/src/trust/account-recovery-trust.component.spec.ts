import { DialogRef, DIALOG_DATA } from "@angular/cdk/dialog";
import { TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Fingerprint, Uuid } from "@bitwarden/sdk-internal";

import { AccountRecoveryTrustComponent } from "./account-recovery-trust.component";

describe("AccountRecoveryTrustComponent", () => {
  let dialogRef: MockProxy<DialogRef<boolean>>;

  const fingerprint: Fingerprint = {
    entityId: "44444444-4444-4444-4444-444444444444" as unknown as Uuid,
    entityType: "organization",
    fingerprintText: "sticky-kettle-mural-dashing-oblong",
  };

  const createComponent = async () => {
    dialogRef = mock<DialogRef<boolean>>();

    await TestBed.configureTestingModule({
      imports: [AccountRecoveryTrustComponent],
      providers: [
        { provide: DIALOG_DATA, useValue: { name: "Test Org", fingerprint } },
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    }).compileComponents();

    const fixture = TestBed.createComponent(AccountRecoveryTrustComponent);
    fixture.detectChanges();
    return fixture;
  };

  it("shows the fingerprint it was given", async () => {
    const fixture = await createComponent();

    expect(fixture.nativeElement.textContent).toContain(fingerprint.fingerprintText);
  });

  it("closes with true on submit", async () => {
    const fixture = await createComponent();

    await fixture.componentInstance.submit();

    expect(dialogRef.close).toHaveBeenCalledWith(true);
  });
});
