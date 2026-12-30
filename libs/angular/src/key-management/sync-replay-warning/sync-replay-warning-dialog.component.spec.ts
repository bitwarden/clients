import { ComponentFixture, TestBed } from "@angular/core/testing";
import { NoopAnimationsModule } from "@angular/platform-browser/animations";
import { mock, MockProxy } from "jest-mock-extended";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { DialogRef, DialogService } from "@bitwarden/components";

import {
  SyncReplayWarningDialogComponent,
  SyncReplayWarningResult,
} from "./sync-replay-warning-dialog.component";

const LOG_OUT_BUTTON = "sync-replay-warning-log-out-button";
const IGNORE_BUTTON = "sync-replay-warning-ignore-button";

describe("SyncReplayWarningDialogComponent", () => {
  let fixture: ComponentFixture<SyncReplayWarningDialogComponent>;
  let dialogRef: MockProxy<DialogRef<SyncReplayWarningResult>>;

  beforeEach(async () => {
    dialogRef = mock<DialogRef<SyncReplayWarningResult>>();
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key: string) => key);

    await TestBed.configureTestingModule({
      imports: [NoopAnimationsModule, SyncReplayWarningDialogComponent],
      providers: [
        { provide: DialogRef, useValue: dialogRef },
        { provide: I18nService, useValue: i18nService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SyncReplayWarningDialogComponent);
    fixture.detectChanges();
  });

  it.each([
    [LOG_OUT_BUTTON, SyncReplayWarningResult.LogOut],
    [IGNORE_BUTTON, SyncReplayWarningResult.Ignore],
  ])("closes with the choice of %s", (testId, result) => {
    fixture.nativeElement.querySelector(`[data-testid="${testId}"]`).click();

    expect(dialogRef.close).toHaveBeenCalledWith(result);
  });

  it("starts with neither button focused", async () => {
    // An element has to be in the document on its first render to take the focus.
    const attached = TestBed.createComponent(SyncReplayWarningDialogComponent);
    document.body.appendChild(attached.nativeElement);
    attached.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));

    expect(document.activeElement?.textContent).toBe("syncReplayWarningTitle");
  });

  it("opens without a way to dismiss it", () => {
    const dialogService = mock<DialogService>();

    SyncReplayWarningDialogComponent.open(dialogService);

    expect(dialogService.open).toHaveBeenCalledWith(
      SyncReplayWarningDialogComponent,
      expect.objectContaining({ disableClose: true }),
    );
  });
});
