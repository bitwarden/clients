import { ViewportRuler } from "@angular/cdk/scrolling";
import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { Subject } from "rxjs";

import { PopoverPanelComponent } from "./popover-panel.component";
import { PopoverService } from "./popover.service";
import { SpotlightService } from "./spotlight.service";

// JSDOM does not implement ResizeObserver, which the spotlight uses
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
global.ResizeObserver = ResizeObserverStub;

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
    const VIEWPORT = { width: 1024, height: 768 };
    const PANEL = { width: 400, height: 200 };

    const rect = (left: number, top: number, width: number, height: number) =>
      ({
        left,
        top,
        width,
        height,
        right: left + width,
        bottom: top + height,
        x: left,
        y: top,
        toJSON: () => ({}),
      }) as DOMRect;

    // JSDOM lays nothing out, so the tests say where the anchor, the spotlight ring and the
    // popover's pane are.
    let anchorRect: DOMRect;
    let ringRect: DOMRect;
    let paneRect: DOMRect;
    let viewportResized: Subject<Event>;
    let spotlightService: SpotlightService;

    const target = () => fixture.componentInstance.target()!.nativeElement as HTMLElement;
    const pane = () =>
      Array.from(document.querySelectorAll<HTMLElement>(".cdk-overlay-pane")).find((element) =>
        element.textContent?.includes("Panel content"),
      )!;
    const arrowOffset = () => pane().style.getPropertyValue("--bit-popover-arrow-offset");

    beforeEach(() => {
      anchorRect = rect(0, 0, 0, 0);
      ringRect = rect(0, 0, 0, 0);
      paneRect = rect(0, 0, PANEL.width, PANEL.height);

      spotlightService = TestBed.inject(SpotlightService);
      viewportResized = new Subject<Event>();
      jest.spyOn(TestBed.inject(ViewportRuler), "change").mockReturnValue(viewportResized);

      jest.spyOn(document.documentElement, "clientWidth", "get").mockReturnValue(VIEWPORT.width);
      jest.spyOn(document.documentElement, "clientHeight", "get").mockReturnValue(VIEWPORT.height);
      jest.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (
        this: Element,
      ) {
        if (this === target()) {
          return anchorRect;
        }
        if (this === spotlightService.overlayElement) {
          return ringRect;
        }
        return this.classList.contains("cdk-overlay-pane") ? paneRect : rect(0, 0, 0, 0);
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
    });

    it("points at the anchor's horizontal centre when the panel is below it", async () => {
      anchorRect = rect(500, 100, 40, 20);
      paneRect = rect(320, 134, PANEL.width, PANEL.height);

      service.open(fixture.componentInstance.panel(), target(), { position: "below-center" });
      await settle();

      expect(pane().classList).toContain("bit-popover-below");
      expect(arrowOffset()).toBe("200px");
    });

    it("points at the anchor's vertical centre when the panel is beside it", async () => {
      anchorRect = rect(100, 300, 40, 20);
      paneRect = rect(154, 210, PANEL.width, PANEL.height);

      service.open(fixture.componentInstance.panel(), target(), { position: "right-center" });
      await settle();

      expect(pane().classList).toContain("bit-popover-right");
      expect(arrowOffset()).toBe("100px");
    });

    it("points again after the viewport is resized", async () => {
      anchorRect = rect(500, 100, 40, 20);
      paneRect = rect(320, 134, PANEL.width, PANEL.height);
      service.open(fixture.componentInstance.panel(), target(), { position: "below-center" });
      await settle();

      paneRect = rect(400, 134, PANEL.width, PANEL.height);
      viewportResized.next(new Event("resize"));

      expect(arrowOffset()).toBe("120px");
    });

    it("stops following resizes once closed", async () => {
      anchorRect = rect(500, 100, 40, 20);
      paneRect = rect(320, 134, PANEL.width, PANEL.height);
      const ref = service.open(fixture.componentInstance.panel(), target(), {
        position: "below-center",
      });
      await settle();

      ref.close();
      await settle();

      expect(viewportResized.observed).toBe(false);
    });

    it("re-pins a start panel that hangs past the viewport to its side's centre position", async () => {
      anchorRect = rect(500, 100, 40, 20);
      // Reported past the start edge, as when the overlay pushes the panel before adding its offset
      paneRect = rect(-16, 134, PANEL.width, PANEL.height);

      service.open(fixture.componentInstance.panel(), target(), { position: "below-start" });
      await settle();

      // A start position shifts the panel sideways by its offset; the centre position does not
      expect(pane().classList).toContain("bit-popover-below");
      expect(pane().style.transform).not.toContain("translateX");
      expect(arrowOffset()).toBe("536px");
    });

    it("leaves a centred panel that is too big to fit where it is", async () => {
      anchorRect = rect(500, 100, 40, 20);
      paneRect = rect(-16, 134, VIEWPORT.width + 32, PANEL.height);

      service.open(fixture.componentInstance.panel(), target(), { position: "below-center" });
      await settle();

      expect(arrowOffset()).toBe("536px");
    });

    describe("with a spotlight", () => {
      afterEach(() => {
        // The ring lingers briefly after a close; drop it so it cannot reach the next test
        jest.useFakeTimers();
        spotlightService.hideSpotlight();
        jest.runOnlyPendingTimers();
        jest.useRealTimers();
      });

      it("points at the centre of the spotlight ring", async () => {
        ringRect = rect(492, 92, 56, 36);
        paneRect = rect(320, 142, PANEL.width, PANEL.height);

        service.open(fixture.componentInstance.panel(), target(), {
          position: "below-center",
          spotlight: true,
        });
        await settle();

        expect(arrowOffset()).toBe("200px");
      });

      it("points again when the spotlight target moves", async () => {
        ringRect = rect(492, 92, 56, 36);
        paneRect = rect(320, 142, PANEL.width, PANEL.height);
        service.open(fixture.componentInstance.panel(), target(), {
          position: "below-center",
          spotlight: true,
        });
        await settle();

        ringRect = rect(592, 92, 56, 36);
        spotlightService.refresh();

        expect(arrowOffset()).toBe("300px");
      });
    });
  });
});
