import { Dialog } from "@angular/cdk/dialog";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { mock, MockProxy } from "jest-mock-extended";
import { BehaviorSubject, of, Subject } from "rxjs";

import { Account, AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { CipherId } from "@bitwarden/common/types/guid";
import { PopoverComponent, PopoverRef, PopoverService } from "@bitwarden/components";
import { CoachmarkService } from "@bitwarden/vault";

import { PremiumTrialBerryService } from "./premium-trial-berry.service";
import { PremiumTrialFirstRunService } from "./premium-trial-first-run.service";
import { PremiumTrialItemMenuAnchors } from "./premium-trial-item-menu-anchors.service";
import { OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE } from "./premium-trial-menu-berry.component";
import { PremiumTrialTourStop } from "./premium-trial-progress.service";
import { PremiumTrialTourComponent } from "./premium-trial-tour.component";
import {
  PremiumTrialExploreCoachMark,
  PremiumTrialTourService,
} from "./premium-trial-tour.service";

@Component({
  template: `<app-premium-trial-tour></app-premium-trial-tour>`,
  imports: [PremiumTrialTourComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {}

describe("PremiumTrialTourComponent", () => {
  const itemId = "item-1" as CipherId;
  const { Health, ShareViaLink, SendFiles } = PremiumTrialTourStop;
  const { FileAttachments, Archive } = PremiumTrialExploreCoachMark;

  let fixture: ComponentFixture<HostComponent>;
  let dueStop$: BehaviorSubject<PremiumTrialTourStop | null>;
  let requested$: BehaviorSubject<PremiumTrialExploreCoachMark | null>;
  let afterAllClosed$: Subject<void> | undefined;
  let tourRunning: boolean;
  let itemMenuAnchors: PremiumTrialItemMenuAnchors;
  let premiumTrialBerryService: MockProxy<PremiumTrialBerryService>;
  let premiumTrialTourService: MockProxy<PremiumTrialTourService>;
  let popoverService: MockProxy<PopoverService>;
  let popoverRef: MockProxy<PopoverRef>;
  let logService: MockProxy<LogService>;
  let anchors: HTMLElement[];
  /** Stands for the page having finished its own first-run prompts. */
  const ready = signal(true);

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

  /** Sets up the test module and creates the component, without waiting for it to settle. */
  async function configure(enabled = true) {
    const accountService = mock<AccountService>();
    accountService.activeAccount$ = of({ id: "user-1" } as Account);
    const i18nService = mock<I18nService>();
    // The pipe passes its unused parameters as undefined.
    i18nService.t.mockImplementation((key, ...args) =>
      [key, ...args.filter((arg) => arg != null)].join(":"),
    );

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
        { provide: LogService, useValue: logService },
        { provide: PopoverService, useValue: popoverService },
        { provide: PremiumTrialFirstRunService, useValue: { ready } },
        { provide: OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE, useValue: premiumTrialBerryService },
        { provide: PremiumTrialItemMenuAnchors, useValue: itemMenuAnchors },
        { provide: PremiumTrialTourService, useValue: premiumTrialTourService },
      ],
    });
    await TestBed.compileComponents();

    ready.set(enabled);
    fixture = TestBed.createComponent(HostComponent);
    fixture.detectChanges();
  }

  async function render(enabled = true) {
    await configure(enabled);
    await settle();
  }

  beforeEach(() => {
    anchors = [];
    dueStop$ = new BehaviorSubject<PremiumTrialTourStop | null>(null);
    afterAllClosed$ = undefined;
    tourRunning = false;
    requested$ = new BehaviorSubject<PremiumTrialExploreCoachMark | null>(null);
    itemMenuAnchors = new PremiumTrialItemMenuAnchors();
    premiumTrialBerryService = mock<PremiumTrialBerryService>();
    premiumTrialBerryService.pointAt.mockResolvedValue();
    premiumTrialTourService = mock<PremiumTrialTourService>();
    Object.defineProperty(premiumTrialTourService, "requested$", { value: requested$ });
    premiumTrialTourService.clearRequest.mockImplementation(() => requested$.next(null));
    premiumTrialTourService.dueStop$.mockReturnValue(dueStop$);
    premiumTrialTourService.markShown.mockResolvedValue();
    popoverRef = mock<PopoverRef>();
    logService = mock<LogService>();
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

  it("records the item the share via link coach mark points at", async () => {
    const button = addItem();
    itemMenuAnchors.register(itemId, button);
    dueStop$.next(ShareViaLink);

    await render();

    expect(premiumTrialBerryService.pointAt).toHaveBeenCalledWith("user-1", ShareViaLink, itemId);
  });

  it("follows the share via link coach mark's item to the button built when its row comes back", async () => {
    const button = addItem();
    const remove = itemMenuAnchors.register(itemId, button);
    dueStop$.next(ShareViaLink);
    await render();

    const target = popoverService.open.mock.calls[0][1] as () => HTMLElement | undefined;
    remove();
    expect(target()).toBeUndefined();
    const rebuilt = document.createElement("button");
    itemMenuAnchors.register(itemId, rebuilt);
    expect(target()).toBe(rebuilt);
  });

  it("points at the item's button itself where the trial's dots are not provided", async () => {
    const button = addItem();
    itemMenuAnchors.register(itemId, button);
    TestBed.overrideProvider(OPTIONAL_PREMIUM_TRIAL_BERRY_SERVICE, { useValue: null });
    dueStop$.next(ShareViaLink);

    await render();

    expect(popoverService.open.mock.calls[0][1]).toBe(button);
  });

  it("records no item for a coach mark that points at a tab", async () => {
    addTab("/tabs/health");
    dueStop$.next(Health);

    await render();

    expect(premiumTrialBerryService.pointAt).not.toHaveBeenCalled();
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
    const popover = popoverService.open.mock.calls.at(-1)![0] as PopoverComponent;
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

  const addItem = () =>
    addAnchor("<app-item-more-options><button></button></app-item-more-options>");
  const bodyOf = (coachMark: HTMLElement) =>
    coachMark.querySelector<HTMLElement>('[data-testid="premium-trial-tour-body"]')!;

  it("sets the more options icon and the menu option's name in bold in the share via link coach mark", async () => {
    addItem();
    dueStop$.next(ShareViaLink);
    await render();

    const body = bodyOf(renderCoachMark());

    expect([...body.querySelectorAll("strong")].map((e) => e.textContent)).toEqual([
      "shareViaLink",
    ]);
    // The "More options" icon stands in the sentence in place of the button's name.
    const icon = body.querySelector(
      '[data-testid="premium-trial-tour-more-options-icon"] bit-icon',
    )!;
    expect(icon.getAttribute("aria-label")).toBe("moreOptionsLabelNoPlaceholder");
    // The tile shows the same icon as the item's own More options button.
    expect(icon.className).toContain("bwi-ellipsis-v");
    // None of the stand-ins used while translating reaches the page.
    expect(body.textContent).not.toMatch(/[\uE000-\uE002]/);
  });

  describe("a coach mark asked for from the hub", () => {
    it.each([
      [FileAttachments, "premium-trial-tour-attachments-a", ["edit", "attachments"]],
      [Archive, "premium-trial-tour-archive-a", ["archiveVerb"]],
    ])(
      "points the %s coach mark at the first item's more options button",
      async (mark, id, bold) => {
        const first = addItem();
        addItem();
        await render();
        expect(popoverService.open).not.toHaveBeenCalled();

        requested$.next(mark);
        await settle();

        expect(popoverService.open).toHaveBeenCalledWith(expect.anything(), first, {
          position: "above-end",
        });
        const coachMark = renderCoachMark();
        expect(coachMark.querySelector(`svg #${id}`)).not.toBeNull();
        const body = bodyOf(coachMark);
        expect([...body.querySelectorAll("strong")].map((e) => e.textContent)).toEqual(bold);
        // The "More options" icon is set inline, named for a screen reader.
        const icon = body.querySelector(
          '[data-testid="premium-trial-tour-more-options-icon"] bit-icon',
        )!;
        expect(icon.getAttribute("aria-label")).toBe("moreOptionsLabelNoPlaceholder");
        expect(icon.className).toContain("bwi-ellipsis-v");
        // None of the stand-ins used while translating reaches the page.
        expect(body.textContent).not.toMatch(/[\uE000-\uE002]/);
      },
    );

    it("sets each insert at its own placeholder when a translation reorders them", async () => {
      addItem();
      await render();
      const t = TestBed.inject(I18nService).t as jest.Mock;
      const translate = t.getMockImplementation()!;
      t.mockImplementation((key: string, ...args: string[]) =>
        key === "premiumTrialTourAttachmentsBody"
          ? `${args[2]} ${args[0]} ${args[1]}`
          : translate(key, ...args),
      );

      requested$.next(FileAttachments);
      await settle();

      const body = bodyOf(renderCoachMark());
      expect([...body.querySelectorAll("strong")].map((e) => e.textContent)).toEqual([
        "attachments",
        "edit",
      ]);
    });

    it("answers the request once, and does not record it as a stop of the tour", async () => {
      addItem();
      requested$.next(Archive);

      await render();

      expect(popoverService.open).toHaveBeenCalledTimes(1);
      expect(premiumTrialTourService.clearRequest).toHaveBeenCalledTimes(1);
      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
    });

    it("records the item it points at, which brings in that item's teal dot", async () => {
      const button = addItem();
      itemMenuAnchors.register(itemId, button);
      requested$.next(Archive);
      await render();

      expect(premiumTrialBerryService.pointAt).toHaveBeenCalledWith("user-1", Archive, itemId);
    });

    it("follows the item it points at to the button built when its row comes back", async () => {
      const button = addItem();
      const remove = itemMenuAnchors.register(itemId, button);
      requested$.next(Archive);
      await render();

      const target = popoverService.open.mock.calls[0][1] as () => HTMLElement | undefined;
      remove();
      expect(target()).toBeUndefined();
      const rebuilt = document.createElement("button");
      itemMenuAnchors.register(itemId, rebuilt);
      expect(target()).toBe(rebuilt);
    });

    it("records nothing when there is no item to point at", async () => {
      requested$.next(Archive);
      await render();

      expect(premiumTrialBerryService.pointAt).not.toHaveBeenCalled();
    });

    it("shows again each time it is asked for", async () => {
      addItem();
      requested$.next(Archive);
      await render();

      requested$.next(Archive);
      await settle();

      expect(popoverService.open).toHaveBeenCalledTimes(2);
      // The one already on screen is closed first.
      expect(popoverRef.close).toHaveBeenCalledTimes(1);
    });

    it("takes the place of a stop of the tour that is due on the same visit", async () => {
      addItem();
      dueStop$.next(ShareViaLink);
      requested$.next(FileAttachments);

      await render();

      expect(popoverService.open).toHaveBeenCalledTimes(1);
      expect(
        renderCoachMark().querySelector("svg #premium-trial-tour-attachments-a"),
      ).not.toBeNull();
      // The stop was not shown, so it stays due for the next visit.
      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
    });

    it("does not follow it with a stop of the tour that becomes due later on the visit", async () => {
      addItem();
      requested$.next(FileAttachments);
      await render();

      dueStop$.next(ShareViaLink);
      await settle();

      expect(popoverService.open).toHaveBeenCalledTimes(1);
      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
    });

    it("closes a stop of the tour that is already on screen", async () => {
      addItem();
      dueStop$.next(ShareViaLink);
      await render();
      expect(popoverService.open).toHaveBeenCalledTimes(1);

      requested$.next(Archive);
      await settle();

      expect(popoverRef.close).toHaveBeenCalledTimes(1);
      expect(popoverService.open).toHaveBeenCalledTimes(2);
      expect(renderCoachMark().querySelector("svg #premium-trial-tour-archive-a")).not.toBeNull();
    });

    it("waits for a stop of the tour that is still opening, then replaces it", async () => {
      addItem();
      let recorded!: () => void;
      premiumTrialTourService.markShown.mockReturnValue(
        new Promise<void>((resolve) => (recorded = resolve)),
      );
      dueStop$.next(ShareViaLink);
      await render();
      expect(popoverService.open).not.toHaveBeenCalled();

      requested$.next(Archive);
      await settle();
      expect(popoverService.open).not.toHaveBeenCalled();

      recorded();
      await settle();

      // One at a time: the stop opens, then is closed for the coach mark that was asked for.
      expect(popoverService.open).toHaveBeenCalledTimes(2);
      expect(popoverRef.close).toHaveBeenCalledTimes(1);
      expect(renderCoachMark().querySelector("svg #premium-trial-tour-archive-a")).not.toBeNull();
    });

    it("reports a coach mark that fails to open, and still opens the next", async () => {
      addItem();
      const failure = new Error("state unavailable");
      premiumTrialTourService.markShown.mockRejectedValue(failure);
      dueStop$.next(ShareViaLink);
      await render();
      expect(popoverService.open).not.toHaveBeenCalled();
      expect(logService.error).toHaveBeenCalledWith(expect.any(String), failure);

      requested$.next(Archive);
      await settle();

      expect(popoverService.open).toHaveBeenCalledTimes(1);
    });

    it("waits for the hub to close", async () => {
      afterAllClosed$ = new Subject<void>();
      addItem();
      requested$.next(FileAttachments);

      await render();
      expect(popoverService.open).not.toHaveBeenCalled();

      afterAllClosed$.next();
      await settle();

      expect(popoverService.open).toHaveBeenCalled();
    });

    it("waits for the page's own first-run prompts", async () => {
      addItem();
      requested$.next(FileAttachments);

      await render(false);

      expect(popoverService.open).not.toHaveBeenCalled();
      expect(premiumTrialTourService.clearRequest).not.toHaveBeenCalled();
    });

    it("drops the request while the redesigned-vault tour is on screen", async () => {
      tourRunning = true;
      addItem();
      requested$.next(Archive);

      await render();

      expect(popoverService.open).not.toHaveBeenCalled();
      expect(requested$.value).toBeNull();
    });
  });

  it("adds no focus target of its own, so the popover decides where focus opens", async () => {
    addTab("/tabs/health");
    dueStop$.next(Health);
    await render();

    const coachMark = renderCoachMark();
    const body = coachMark.querySelector<HTMLElement>('[data-testid="premium-trial-tour-body"]')!;

    expect(coachMark.querySelectorAll("[cdkFocusInitial]")).toHaveLength(1);
    expect(body.hasAttribute("tabindex")).toBe(false);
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

    ready.set(true);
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

  it("shows nothing when there is nothing on the page to point at", async () => {
    jest.useFakeTimers();
    try {
      dueStop$.next(ShareViaLink);
      // settle() waits on real timers, so this test advances the clock itself.
      await configure();

      // An empty vault never renders an item to point at.
      await jest.advanceTimersByTimeAsync(5000);

      expect(popoverService.open).not.toHaveBeenCalled();
      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
      // Reported, so a change to the vault's markup does not break the coach marks unnoticed.
      expect(logService.info).toHaveBeenCalledWith(
        'A Premium trial coach mark found nothing matching "app-item-more-options button".',
      );

      // A coach mark asked for from the hub is dropped, so it does not open on a later visit.
      requested$.next(Archive);
      await jest.advanceTimersByTimeAsync(5000);

      expect(popoverService.open).not.toHaveBeenCalled();
      expect(requested$.value).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  describe("when the page is left before a coach mark opens", () => {
    const afterAnchorPoll = () => new Promise((resolve) => setTimeout(resolve, 150));

    it("leaves a stop of the tour due when it was still waiting for something to point at", async () => {
      dueStop$.next(Health);
      await render();

      fixture.destroy();
      addTab("/tabs/health");
      await afterAnchorPoll();

      expect(premiumTrialTourService.markShown).not.toHaveBeenCalled();
      expect(popoverService.open).not.toHaveBeenCalled();
      expect(logService.info).not.toHaveBeenCalled();
    });

    it("does not open a stop of the tour that was still being recorded as shown", async () => {
      let recorded!: () => void;
      premiumTrialTourService.markShown.mockReturnValue(
        new Promise<void>((resolve) => (recorded = resolve)),
      );
      addTab("/tabs/health");
      dueStop$.next(Health);
      await render();

      fixture.destroy();
      recorded();
      await afterAnchorPoll();

      expect(popoverService.open).not.toHaveBeenCalled();
    });

    it("does not open a coach mark asked for from the hub whose item was still being recorded", async () => {
      let recorded!: () => void;
      premiumTrialBerryService.pointAt.mockReturnValue(
        new Promise<void>((resolve) => (recorded = resolve)),
      );
      itemMenuAnchors.register(itemId, addItem());
      requested$.next(Archive);
      await render();

      fixture.destroy();
      recorded();
      await afterAnchorPoll();

      expect(premiumTrialBerryService.pointAt).toHaveBeenCalled();
      expect(popoverService.open).not.toHaveBeenCalled();
    });

    it("does not open a coach mark asked for from the hub", async () => {
      await render();
      requested$.next(Archive);
      await new Promise((resolve) => setTimeout(resolve, 0));

      fixture.destroy();
      addAnchor("<app-item-more-options><button></button></app-item-more-options>");
      await afterAnchorPoll();

      expect(popoverService.open).not.toHaveBeenCalled();
    });
  });
});
