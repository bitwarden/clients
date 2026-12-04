import { Dialog } from "@angular/cdk/dialog";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { PopoverComponent, PopoverRef, PopoverService } from "@bitwarden/components";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialFeature } from "./premium-trial-progress.service";
import { PremiumTrialTourComponent } from "./premium-trial-tour.component";
import { PremiumTrialTourService } from "./premium-trial-tour.service";

@Component({
  template: `<app-premium-trial-tour [enabled]="enabled()"></app-premium-trial-tour>`,
  imports: [PremiumTrialTourComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {
  readonly enabled = signal(true);
}

describe("PremiumTrialTourComponent", () => {
  const { Health, ShareViaLink, SendFiles } = PremiumTrialFeature;

  let fixture: ComponentFixture<HostComponent>;
  let dueStop$: BehaviorSubject<PremiumTrialFeature | null>;
  let afterAllClosed$: Subject<void> | undefined;
  let tourRunning: boolean;
  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let popoverService: MockProxy<PopoverService>;
  let popoverRef: MockProxy<PopoverRef>;
  let anchors: HTMLElement[];

  /** Puts an element on the page where the popup would have a tab or an item's menu button. */
  const addAnchor = (html: string): HTMLElement => {
    const wrapper = document.createElement("div");
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);
    anchors.push(wrapper);
    return wrapper.querySelector("button")!;
  };
  const addTab = (page: string) =>
    addAnchor(
      `<bit-bottom-navigation><button data-nav-page="${page}"></button></bit-bottom-navigation>`,
    );

  /** Lets the awaited state write and anchor lookup finish. */
  const settle = async () => {
    for (let i = 0; i < 5; i++) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    fixture.detectChanges();
  };

  async function render(enabled = true) {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);
    const i18nService = mock<I18nService>();
    i18nService.t.mockImplementation((key, ...args) => [key, ...args].join(":"));

    TestBed.configureTestingModule({
      imports: [HostComponent],
      providers: [
        { provide: AccountService, useValue: accountService },
        { provide: CoachmarkService, useValue: { isRunning: () => tourRunning } },
        {
          provide: Dialog,
          useValue: {
            get afterAllClosed() {
              return afterAllClosed$ ?? of(undefined);
            },
          },
        },
        { provide: I18nService, useValue: i18nService },
        { provide: PopoverService, useValue: popoverService },
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
      ],
    });
    await TestBed.compileComponents();

    fixture = TestBed.createComponent(HostComponent);
    fixture.componentInstance.enabled.set(enabled);
    fixture.detectChanges();
    await settle();
  }

  beforeEach(() => {
    anchors = [];
    dueStop$ = new BehaviorSubject<PremiumTrialFeature | null>(null);
    afterAllClosed$ = undefined;
    tourRunning = false;
    premiumTrialTourService = mock<PremiumTrialTourService>();
    premiumTrialTourService.dueStop$.mockReturnValue(dueStop$);
    premiumTrialTourService.markShown.mockResolvedValue();
    popoverRef = mock<PopoverRef>();
    popoverService = mock<PopoverService>();
    popoverService.open.mockReturnValue(popoverRef);
  });

  afterEach(() => anchors.forEach((anchor) => anchor.remove()));

  it("shows nothing when no stop is due", async () => {
    addTab("/tabs/health");

    await render();

    expect(popoverService.open).not.toHaveBeenCalled();
    expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
  });

  it.each([
    [Health, "/tabs/health", "above-end"],
    [SendFiles, "/tabs/send", "above-center"],
  ])("points the %s coach mark at its tab, above it", async (stop, page, position) => {
    const tab = addTab(page);
    addTab("/tabs/vault");
    dueStop$.next(stop);

    await render();

    expect(popoverService.open).toHaveBeenCalledWith(expect.anything(), tab, { position });
  });

  it("points the share via link coach mark at the first item's more options button", async () => {
    const first = addAnchor("<app-item-more-options><button></button></app-item-more-options>");
    addAnchor("<app-item-more-options><button></button></app-item-more-options>");
    dueStop$.next(ShareViaLink);

    await render();

    expect(popoverService.open).toHaveBeenCalledWith(expect.anything(), first, {
      position: "above-end",
    });
  });

  /** Renders what the coach mark shows, which the mocked PopoverService does not. */
  const renderCoachMark = (): HTMLElement => {
    const popover = popoverService.open.mock.calls[0][0] as PopoverComponent;
    const view = popover.viewContainerRef.createEmbeddedView(popover.templateRef());
    view.detectChanges();
    return view.rootNodes.find((node): node is HTMLElement => node instanceof HTMLElement)!;
  };

  it.each([
    [Health, "premium-trial-tour-health-a"],
    [ShareViaLink, "premium-trial-tour-share-a"],
    [SendFiles, "premium-trial-tour-send-a"],
  ])("shows the %s coach mark's illustration as decoration", async (stop, clipPathId) => {
    addTab(stop === SendFiles ? "/tabs/send" : "/tabs/health");
    addAnchor("<app-item-more-options><button></button></app-item-more-options>");
    dueStop$.next(stop);
    await render();

    const illustration = renderCoachMark().querySelector<HTMLElement>(
      '[data-testid="premium-trial-tour-illustration"]',
    )!;

    // Each illustration's ids carry its own prefix, which tells the three apart.
    expect(illustration.querySelector(`svg #${clipPathId}`)).not.toBeNull();
    expect(illustration.getAttribute("aria-hidden")).toBe("true");
    // Scales with the coach mark: the size comes from the viewBox alone.
    const svg = illustration.querySelector("svg")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 336 160");
    expect(svg.hasAttribute("width")).toBe(false);
  });

  it("puts the opening focus on its text, so the close button's tooltip stays hidden", async () => {
    addTab("/tabs/health");
    dueStop$.next(Health);
    await render();

    const coachMark = renderCoachMark();
    const body = coachMark.querySelector<HTMLElement>('[data-testid="premium-trial-tour-body"]')!;

    expect(body.hasAttribute("cdkFocusInitial")).toBe(true);
    expect(body.getAttribute("tabindex")).toBe("-1");
    expect(coachMark.querySelector('[data-testid="bit-popover-close"]')).not.toBeNull();
  });

  it("records the stop as shown before the coach mark opens", async () => {
    addTab("/tabs/health");
    dueStop$.next(Health);

    await render();

    expect(premiumTrialTourService.markShown).toHaveBeenCalledWith("user-1", Health);
    expect(premiumTrialTourService.markShown.mock.invocationCallOrder[0]).toBeLessThan(
      popoverService.open.mock.invocationCallOrder[0],
    );
  });

  it("waits for the page's own first-run prompts", async () => {
    addTab("/tabs/health");
    dueStop$.next(Health);

    await render(false);
    expect(popoverService.open).not.toHaveBeenCalled();

    fixture.componentInstance.enabled.set(true);
    fixture.detectChanges();
    await settle();

    expect(popoverService.open).toHaveBeenCalled();
  });

  it("waits for an open dialog, such as the import result, to close", async () => {
    afterAllClosed$ = new Subject<void>();
    addTab("/tabs/health");
    dueStop$.next(Health);

    await render();
    expect(popoverService.open).not.toHaveBeenCalled();

    afterAllClosed$.next();
    await settle();

    expect(popoverService.open).toHaveBeenCalled();
  });

  it("leaves the stop due when the redesigned-vault tour is on screen", async () => {
    tourRunning = true;
    addTab("/tabs/health");
    dueStop$.next(Health);

    await render();

    expect(popoverService.open).not.toHaveBeenCalled();
    expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
  });

  it("shows one coach mark for each visit to the page", async () => {
    addTab("/tabs/health");
    addAnchor("<app-item-more-options><button></button></app-item-more-options>");
    dueStop$.next(Health);
    await render();

    dueStop$.next(ShareViaLink);
    await settle();

    expect(popoverService.open).toHaveBeenCalledTimes(1);
  });

  it("leaves the stop due when there is nothing on the page to point at", async () => {
    jest.useFakeTimers();
    try {
      dueStop$.next(ShareViaLink);
      const accountService = mock<AccountService>();
      accountService.activeAccount$ = of({ id: "user-1" } as Account);
      TestBed.configureTestingModule({
        imports: [HostComponent],
        providers: [
          { provide: AccountService, useValue: accountService },
          { provide: CoachmarkService, useValue: { isRunning: () => false } },
          { provide: Dialog, useValue: { afterAllClosed: of(undefined) } },
          { provide: I18nService, useValue: mock<I18nService>() },
          { provide: PopoverService, useValue: popoverService },
          { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
        ],
      });
      fixture = TestBed.createComponent(HostComponent);
      fixture.detectChanges();

      // An empty vault never renders an item to point at.
      await jest.advanceTimersByTimeAsync(5000);

      expect(popoverService.open).not.toHaveBeenCalled();
      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
    } finally {
      jest.useRealTimers();
    }
  });
});
