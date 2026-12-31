import { ComponentFixture, TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { mock } from "jest-mock-extended";
import { of, Subject } from "rxjs";

import { SecretView } from "@bitwarden/bit-sm";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { DIALOG_DATA, DialogRef, ToastService } from "@bitwarden/components";

import { SecretDetailState } from "./secret-detail.service";
import { SecretViewDialogComponent } from "./secret-view-dialog.component";

describe("SecretViewDialogComponent", () => {
  const secret = Object.assign(new SecretView(), {
    id: "secret-1",
    name: "EXAMPLE_TOKEN",
    value: "synthetic-value",
    note: "",
  });
  const platformUtils = mock<PlatformUtilsService>();
  let fixture: ComponentFixture<SecretViewDialogComponent>;

  function create(secret$: SecretDetailState | Subject<SecretDetailState>) {
    TestBed.configureTestingModule({
      imports: [SecretViewDialogComponent],
      providers: [
        provideNoopAnimations(),
        {
          provide: DIALOG_DATA,
          useValue: { secret$: secret$ instanceof Subject ? secret$ : of(secret$) },
        },
        { provide: DialogRef, useValue: mock<DialogRef>() },
        { provide: PlatformUtilsService, useValue: platformUtils },
        { provide: ToastService, useValue: mock<ToastService>() },
        { provide: I18nService, useValue: { t: (key: string) => key } },
      ],
    });
    fixture = TestBed.createComponent(SecretViewDialogComponent);
    fixture.detectChanges();
  }

  const query = <T extends Element>(selector: string) =>
    (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  const button = (label: string) => query<HTMLButtonElement>(`button[aria-label="${label}"]`);

  beforeEach(() => jest.resetAllMocks());

  it("masks the value until it is revealed", () => {
    create({ status: "loaded", secret });

    expect(query<HTMLInputElement>('input[type="password"]')?.value).toBe("synthetic-value");
    expect(query("textarea")).toBeNull();

    button("toggleVisibility")!.click();
    fixture.detectChanges();

    expect(query('input[type="password"]')).toBeNull();
    expect(query<HTMLTextAreaElement>("textarea")?.value).toBe("synthetic-value");
  });

  it("copies the value through the platform clipboard", () => {
    create({ status: "loaded", secret });

    button("copySecretValue")!.click();

    expect(platformUtils.copyToClipboard).toHaveBeenCalledWith("synthetic-value");
  });

  it("shows nothing secret while loading, and an alert on failure", () => {
    const state$ = new Subject<SecretDetailState>();
    create(state$);
    expect(query("input")).toBeNull();

    state$.next({ status: "error" });
    fixture.detectChanges();
    expect(query('[role="alert"]')?.textContent).toContain("errorOccurred");
  });
});
