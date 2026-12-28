import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef } from "@bitwarden/components";

import { SshKeyPasswordPromptComponent } from "./sshkey-password-prompt.component";

describe("SshKeyPasswordPromptComponent", () => {
  let fixture: ComponentFixture<SshKeyPasswordPromptComponent>;
  let component: SshKeyPasswordPromptComponent;
  const dialogRef = mock<DialogRef>();

  beforeEach(async () => {
    dialogRef.close.mockClear();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    await TestBed.configureTestingModule({
      imports: [SshKeyPasswordPromptComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SshKeyPasswordPromptComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const control = () => component["formGroup"].controls.sshKeyPassword;

  it("labels the field Password", () => {
    expect(fixture.debugElement.query(By.css("bit-label")).nativeElement.textContent).toContain(
      "password",
    );
    expect(fixture.nativeElement.textContent).not.toContain("confirmSshKeyPassword");
  });

  it("marks the field as required", () => {
    const label = fixture.debugElement.query(By.css("bit-label")).nativeElement as HTMLElement;
    const input = fixture.debugElement.query(By.css("input")).nativeElement as HTMLInputElement;

    expect(label.parentElement?.textContent).toContain("*");
    expect(input.required).toBe(true);
  });

  it("shows no error before the user has interacted", () => {
    control().markAsTouched();
    fixture.detectChanges();

    expect(control().errors).toBeNull();
    expect(fixture.debugElement.query(By.css("bit-error"))).toBeNull();
  });

  it("shows the required error when submitted empty and does not close", () => {
    component.submit();
    fixture.detectChanges();

    expect(control().hasError("required")).toBe(true);
    expect(control().touched).toBe(true);
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("clears the required error when the user types", () => {
    component.submit();
    control().setValue("secret");

    expect(control().errors).toBeNull();
  });

  it("closes the dialog with the password on submit", () => {
    control().setValue("secret");

    component.submit();

    expect(dialogRef.close).toHaveBeenCalledWith("secret");
  });
});
