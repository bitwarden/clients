import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";

import { PopoverPanelComponent } from "./popover-panel.component";
import { PopoverService } from "./popover.service";

@Component({
  selector: "test-host",
  imports: [PopoverPanelComponent],
  template: `
    @if (shown()) {
      <button type="button" #target>Target</button>
      <bit-popover-panel #panel accessibleName="Panel">Panel content</bit-popover-panel>
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class TestHostComponent {
  readonly shown = signal(true);
  readonly target = viewChild("target", { read: ElementRef<HTMLElement> });
  readonly panel = viewChild.required(PopoverPanelComponent);
}

describe("PopoverService", () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let service: PopoverService;

  const overlayText = () => document.querySelector(".cdk-overlay-container")?.textContent ?? "";
  const settle = async () => {
    fixture.detectChanges();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [TestHostComponent] }).compileComponents();
    fixture = TestBed.createComponent(TestHostComponent);
    service = TestBed.inject(PopoverService);
    await settle();
  });

  it("opens on an ElementRef", async () => {
    service.open(fixture.componentInstance.panel(), fixture.componentInstance.target()!);
    await settle();

    expect(overlayText()).toContain("Panel content");
  });

  it("waits for a signal anchor to resolve", async () => {
    const anchor = signal<ElementRef<HTMLElement> | undefined>(undefined);
    service.open(fixture.componentInstance.panel(), anchor);
    await settle();
    expect(overlayText()).not.toContain("Panel content");

    anchor.set(fixture.componentInstance.target());
    await settle();
    expect(overlayText()).toContain("Panel content");
  });

  it("hides without closing while the anchor is gone, then reattaches", async () => {
    const anchor = signal<ElementRef<HTMLElement> | undefined>(fixture.componentInstance.target());
    const ref = service.open(fixture.componentInstance.panel(), anchor);
    const closed = jest.fn();
    ref.closed.subscribe(closed);
    await settle();

    anchor.set(undefined);
    await settle();
    expect(overlayText()).not.toContain("Panel content");
    expect(closed).not.toHaveBeenCalled();

    anchor.set(fixture.componentInstance.target());
    await settle();
    expect(overlayText()).toContain("Panel content");
  });

  it("emits `closed` once and removes the popover on `close()`", async () => {
    const ref = service.open(
      fixture.componentInstance.panel(),
      fixture.componentInstance.target()!,
    );
    const closed = jest.fn();
    ref.closed.subscribe(closed);
    await settle();

    ref.close();
    ref.close();
    await settle();

    expect(closed).toHaveBeenCalledTimes(1);
    expect(overlayText()).not.toContain("Panel content");
  });

  it("closes when the popover's view is destroyed", async () => {
    const ref = service.open(
      fixture.componentInstance.panel(),
      fixture.componentInstance.target()!,
    );
    const closed = jest.fn();
    ref.closed.subscribe(closed);
    await settle();

    fixture.componentInstance.shown.set(false);
    await settle();

    expect(closed).toHaveBeenCalled();
    expect(overlayText()).not.toContain("Panel content");
  });

  describe("arrow", () => {
    const pane = () => document.querySelector<HTMLElement>(".cdk-overlay-pane")!;
    // The same along both edges, so it does not matter which side jsdom opens the panel on
    const rect = (start: number, size: number) =>
      ({ left: start, top: start, width: size, height: size }) as DOMRect;
    let anchorRect: DOMRect;
    let paneRect: DOMRect;

    /** Lets a resize reach the popover, which waits a moment before it measures. */
    const resize = async () => {
      window.dispatchEvent(new Event("resize"));
      await new Promise((resolve) => setTimeout(resolve, 100));
    };

    beforeEach(() => {
      // A 360px panel 10px into the viewport, with its arrow at the middle
      jest.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
        this: HTMLElement,
      ) {
        if (this.classList.contains("bit-popover-arrow")) {
          return rect(184, 12);
        }
        return this === fixture.componentInstance.target()?.nativeElement ? anchorRect : paneRect;
      });
      paneRect = rect(10, 360);
    });

    afterEach(() => jest.restoreAllMocks());

    it("moves a panel that reaches past the viewport back inside it", async () => {
      const page = document.documentElement;
      jest.spyOn(page, "clientWidth", "get").mockReturnValue(380);
      jest.spyOn(page, "clientHeight", "get").mockReturnValue(800);
      anchorRect = rect(170, 40);
      // 362px wide from 24px: 6px past a 380px viewport, and 14px past the gap kept from its edge
      paneRect = rect(24, 362);
      service.open(fixture.componentInstance.panel(), fixture.componentInstance.target()!);
      await settle();
      await resize();

      expect(pane().style.translate).toBe("-14px 0px");
    });

    it("stays in its fixed place while it points at the anchor", async () => {
      anchorRect = rect(170, 40);
      service.open(fixture.componentInstance.panel(), fixture.componentInstance.target()!);
      await settle();
      await resize();

      expect(pane().classList).not.toContain("bit-popover-arrow-tracked");
      expect(pane().style.getPropertyValue("--bit-popover-arrow-offset")).toBe("");
    });

    it("follows the anchor when the panel has been pushed along", async () => {
      anchorRect = rect(227, 74);
      service.open(fixture.componentInstance.panel(), fixture.componentInstance.target()!);
      await settle();
      await resize();

      expect(pane().classList).toContain("bit-popover-arrow-tracked");
      expect(pane().style.getPropertyValue("--bit-popover-arrow-offset")).toBe("254px");
    });

    it("returns to its fixed place when the panel lines up again", async () => {
      anchorRect = rect(227, 74);
      service.open(fixture.componentInstance.panel(), fixture.componentInstance.target()!);
      await settle();
      await resize();

      anchorRect = rect(170, 40);
      await resize();

      expect(pane().classList).not.toContain("bit-popover-arrow-tracked");
      expect(pane().style.getPropertyValue("--bit-popover-arrow-offset")).toBe("");
    });
  });
});
