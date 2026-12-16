import { Dialog } from "@angular/cdk/dialog";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";
import { mock, MockProxy } from "jest-mock-extended";
import { Observable, of, Subject } from "rxjs";

import { PREMIUM_TRIAL_CHIP_TEST_ID } from "@bitwarden/angular/billing/components/premium-trial";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PopoverComponent, PopoverRef, PopoverService } from "@bitwarden/components";

import { PremiumTrialChipPopoverComponent } from "./premium-trial-chip-popover.component";

@Component({
  template: `<app-premium-trial-chip-popover [show]="show()"></app-premium-trial-chip-popover>`,
  imports: [PremiumTrialChipPopoverComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly show = signal(false);
}

describe("PremiumTrialChipPopoverComponent", () => {
  let fixture: ComponentFixture<HostComponent>;
  let popoverService: MockProxy<PopoverService>;
  let chip: HTMLElement | undefined;
  /** Stands for the popup's dialogs: emits once none is open. No dialog is open by default. */
  let afterAllClosed$: Observable<void>;

  /** Puts the trial chip on the page, as the page's header does. */
  const addChip = () => {
    chip = document.createElement("button");
    chip.setAttribute("data-testid", PREMIUM_TRIAL_CHIP_TEST_ID);
    document.body.appendChild(chip);
    return chip;
  };

  const show = async () => {
    fixture.componentInstance.show.set(true);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve, 0));
  };

  beforeEach(async () => {
    afterAllClosed$ = of(undefined);
    popoverService = mock<PopoverService>();
    popoverService.open.mockReturnValue(mock<PopoverRef>());
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key) => key);

    await TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        {
          provide: Dialog,
          useValue: {
            get afterAllClosed() {
              return afterAllClosed$;
            },
          },
        },
        { provide: I18nService, useValue: i18nService },
        { provide: PopoverService, useValue: popoverService },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    chip?.remove();
    chip = undefined;
  });

  it("stays closed until the page asks for it", async () => {
    addChip();
    // Longer than the wait between looks for the chip, so an open that ignored the page shows.
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(popoverService.open).not.toHaveBeenCalled();
  });

  it("opens under the trial chip when the page asks for it", async () => {
    const anchor = addChip();

    await show();

    expect(popoverService.open).toHaveBeenCalledWith(expect.anything(), anchor, {
      position: "below-end",
    });
  });

  it("waits for an open dialog to close before it opens", async () => {
    const closed$ = new Subject<void>();
    afterAllClosed$ = closed$;
    const anchor = addChip();

    await show();
    expect(popoverService.open).not.toHaveBeenCalled();

    closed$.next();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(popoverService.open).toHaveBeenCalledWith(expect.anything(), anchor, {
      position: "below-end",
    });
  });

  it("does not open when the page is left while it waits for a dialog to close", async () => {
    const closed$ = new Subject<void>();
    afterAllClosed$ = closed$;
    addChip();
    await show();

    fixture.destroy();
    closed$.next();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(popoverService.open).not.toHaveBeenCalled();
  });

  it("leaves the opening focus to the popover's title, so the close button's tooltip stays hidden", async () => {
    addChip();
    await show();

    const popover = popoverService.open.mock.calls[0][0] as PopoverComponent;
    const view = popover.viewContainerRef.createEmbeddedView(popover.templateRef());
    view.detectChanges();
    const content = view.rootNodes.find(
      (node): node is HTMLElement => node instanceof HTMLElement,
    )!;
    const body = content.querySelector<HTMLElement>(
      '[data-testid="premium-trial-chip-popover-body"]',
    )!;

    const title = content.querySelector<HTMLElement>('[data-testid="bit-popover-title"]')!;

    expect(title.hasAttribute("cdkFocusInitial")).toBe(true);
    expect(content.querySelectorAll("[cdkFocusInitial]")).toHaveLength(1);
    expect(body.hasAttribute("tabindex")).toBe(false);
  });

  it("opens once", async () => {
    addChip();
    await show();

    fixture.componentInstance.show.set(false);
    fixture.detectChanges();
    await show();

    expect(popoverService.open).toHaveBeenCalledTimes(1);
  });

  it("closes the overlay when the popover's own close button is used", async () => {
    const popoverRef = mock<PopoverRef>();
    popoverService.open.mockReturnValue(popoverRef);
    addChip();
    await show();

    const popover = fixture.debugElement.query(By.directive(PopoverComponent));
    (popover.componentInstance as PopoverComponent).closed.emit();

    expect(popoverRef.close).toHaveBeenCalledTimes(1);
  });

  it("does not open when the page has no trial chip", async () => {
    jest.useFakeTimers();
    try {
      fixture.componentInstance.show.set(true);
      fixture.detectChanges();

      await jest.advanceTimersByTimeAsync(5000);

      expect(popoverService.open).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
