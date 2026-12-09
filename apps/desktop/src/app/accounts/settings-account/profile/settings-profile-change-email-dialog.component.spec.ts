import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";

import { ChangeEmailComponent } from "@bitwarden/angular/auth/profile";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import { SETTINGS_WEB_CLIENT_ONLY_API } from "../web-client-only-api";

import { SettingsProfileChangeEmailDialogComponent } from "./settings-profile-change-email-dialog.component";

@Component({
  selector: "app-change-email",
  template: "",
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class StubChangeEmailComponent {
  readonly checkTwoFactorEmailWarning = input(true);
  readonly showCurrentEmail = input(false);
  readonly emailChanged = output<void>();
}

describe("SettingsProfileChangeEmailDialogComponent", () => {
  let fixture: ComponentFixture<SettingsProfileChangeEmailDialogComponent>;
  let dialogRef: MockProxy<DialogRef>;

  const form = () =>
    fixture.debugElement.query(By.directive(StubChangeEmailComponent))?.componentInstance as
      StubChangeEmailComponent | undefined;

  async function setup(webClientOnly: boolean) {
    dialogRef = mock<DialogRef>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    TestBed.overrideComponent(SettingsProfileChangeEmailDialogComponent, {
      remove: { imports: [ChangeEmailComponent] },
      add: { imports: [StubChangeEmailComponent] },
    });

    await TestBed.configureTestingModule({
      imports: [SettingsProfileChangeEmailDialogComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
        { provide: SETTINGS_WEB_CLIENT_ONLY_API, useValue: webClientOnly },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SettingsProfileChangeEmailDialogComponent);
    fixture.detectChanges();
  }

  beforeEach(() => setup(true));

  it("skips the web-only two-step login lookup while the server restricts it", () => {
    expect(form()!.checkTwoFactorEmailWarning()).toBe(false);
  });

  it("allows the two-step login lookup once the server opens the endpoint", async () => {
    TestBed.resetTestingModule();
    await setup(false);

    expect(form()!.checkTwoFactorEmailWarning()).toBe(true);
  });

  it("lays the form out with the current email shown", () => {
    expect(form()!.showCurrentEmail()).toBe(true);
  });

  it("hosts the shared change email form", () => {
    expect(form()).toBeDefined();
  });

  it("stays open until the change is confirmed", () => {
    expect(dialogRef.close).not.toHaveBeenCalled();
  });

  it("closes when the email change has been confirmed", () => {
    form()!.emailChanged.emit();

    expect(dialogRef.close).toHaveBeenCalled();
  });

  it("opens through the dialog service", () => {
    const dialogService = mock<DialogService>();

    SettingsProfileChangeEmailDialogComponent.open(dialogService);

    expect(dialogService.open).toHaveBeenCalledWith(SettingsProfileChangeEmailDialogComponent);
  });
});
