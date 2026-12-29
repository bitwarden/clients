import { ChangeDetectionStrategy, Component, ElementRef, signal, viewChild } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { MenuTriggerForDirective } from "./menu-trigger-for.directive";

import { MenuModule } from "./index";

const INSET = 8;

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MenuModule],
  template: `
    <div #anchor></div>
    <button
      type="button"
      [bitMenuTriggerFor]="menu"
      [menuAnchor]="anchorEl()"
      [menuAnchorInset]="8"
      [menuAnchorWidth]="width()"
      [menuAnchorFitContent]="fit()"
    >
      Open
    </button>
    <bit-menu #menu><button bitMenuItem type="button">Item</button></bit-menu>
  `,
})
class AnchoredHostComponent {
  readonly width = signal(300);
  readonly fit = signal(false);
  private readonly anchor = viewChild.required<ElementRef<HTMLElement>>("anchor");
  anchorEl() {
    return this.anchor().nativeElement;
  }
}

describe("MenuTriggerForDirective with a menuAnchor", () => {
  let fixture: ComponentFixture<AnchoredHostComponent>;
  let directive: MenuTriggerForDirective;
  const originalHeight = window.innerHeight;
  const originalWidth = window.innerWidth;

  const pane = () => document.querySelector<HTMLElement>(".cdk-overlay-pane")!;
  const backdrop = () => document.querySelector<HTMLElement>(".bit-menu-panel-backdrop");

  const setTrigger = (rect: Partial<DOMRect>) => {
    fixture.nativeElement.querySelector("button").getBoundingClientRect = () =>
      ({ width: 120, top: 150, bottom: 184, left: 8, right: 128, ...rect }) as DOMRect;
  };

  const positions = (width = 300) =>
    (
      directive as unknown as {
        anchoredPositions: (a: HTMLElement, w: number) => { offsetX: number; offsetY: number }[];
      }
    ).anchoredPositions(fixture.nativeElement.querySelector("div"), width);

  const open = (anchorRect: Partial<DOMRect> = {}, viewportHeight = 600, viewportWidth = 500) => {
    Object.defineProperty(window, "innerHeight", { value: viewportHeight, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: viewportWidth, configurable: true });
    fixture.nativeElement.querySelector("div").getBoundingClientRect = () =>
      ({ width: 400, top: 100, bottom: 200, ...anchorRect }) as DOMRect;
    fixture.nativeElement.querySelector("button").click();
    fixture.detectChanges();
  };

  beforeEach(() => {
    fixture = TestBed.createComponent(AnchoredHostComponent);
    fixture.detectChanges();
    setTrigger({});
    directive = fixture.debugElement
      .query(By.directive(MenuTriggerForDirective))
      .injector.get(MenuTriggerForDirective);
  });

  afterEach(() => {
    if (directive.isOpen()) {
      fixture.nativeElement.querySelector("button").click();
    }
    Object.defineProperty(window, "innerHeight", { value: originalHeight, configurable: true });
    Object.defineProperty(window, "innerWidth", { value: originalWidth, configurable: true });
  });

  it("takes its preferred width from menuAnchorWidth", () => {
    fixture.componentInstance.width.set(230);
    fixture.detectChanges();
    open();
    expect(pane().style.width).toBe("230px");
  });

  it("treats the preferred width as a minimum when it fits its content", () => {
    fixture.componentInstance.width.set(230);
    fixture.componentInstance.fit.set(true);
    fixture.detectChanges();
    open({}, 600, 500);

    expect(pane().style.width).toBe("");
    expect(pane().style.minWidth).toBe("230px");
    expect(pane().style.maxWidth).toBe(`${500 - 2 * INSET}px`);
  });

  it("is 300px wide, or the trigger's width when that is larger", () => {
    open();
    expect(pane().style.width).toBe("300px");
    fixture.nativeElement.querySelector("button").click();

    setTrigger({ width: 360 });
    open();
    expect(pane().style.width).toBe("360px");
  });

  it("never exceeds the viewport minus the margin on each side", () => {
    setTrigger({ width: 120 });
    open({}, 600, 280);

    expect(pane().style.width).toBe(`${280 - 2 * INSET}px`);
  });

  it("makes the card fill the pane", () => {
    open();

    expect(pane().classList.contains("[&>*]:tw-w-full")).toBe(true);
  });

  it("start-aligns to the trigger's left edge when the menu fits", () => {
    setTrigger({ left: 12, right: 94, width: 82 });
    window.innerWidth = 480;

    const [below, above] = positions();

    expect(below).toMatchObject({ originX: "start", originY: "bottom", overlayX: "start" });
    expect(below.offsetX).toBe(0);
    expect(above).toMatchObject({ originX: "start", originY: "top", overlayY: "bottom" });
    expect(above.offsetX).toBe(0);
  });

  it("end-aligns to the trigger's right edge when starting at its left would overflow", () => {
    setTrigger({ left: 348, right: 468, width: 120 });
    window.innerWidth = 480;

    const [below] = positions();

    expect(348 + below.offsetX).toBe(468 - 300);
  });

  it("keeps an 8px margin on both sides when even end-aligning would not fit", () => {
    window.innerWidth = 380;
    setTrigger({ left: 4, right: 20, width: 16 });
    expect(4 + positions(364)[0].offsetX).toBe(INSET);

    setTrigger({ left: 360, right: 376, width: 16 });
    expect(360 + positions(364)[0].offsetX).toBe(380 - INSET - 364);
  });

  it("lands 4px below the anchor's bottom edge, however far down the trigger sits", () => {
    const anchor = fixture.nativeElement.querySelector("div");
    anchor.getBoundingClientRect = () => ({ top: 100, bottom: 230 }) as DOMRect;
    setTrigger({ top: 150, bottom: 184 });

    const [below] = positions();

    expect(below.offsetY).toBe(230 - 184 + 4);
  });

  it("falls back to above the anchor's top edge, 4px clear of it", () => {
    const anchor = fixture.nativeElement.querySelector("div");
    anchor.getBoundingClientRect = () => ({ top: 100, bottom: 230 }) as DOMRect;
    setTrigger({ top: 150, bottom: 184 });

    const [, above] = positions();

    expect(above.offsetY).toBe(100 - 150 - 4);
  });

  it("opens 4px under the trigger, or 4px above it, when the trigger is its own anchor", () => {
    const trigger = fixture.nativeElement.querySelector("button");
    const rect = { top: 300, bottom: 328, left: 12, right: 104, width: 92 };
    trigger.getBoundingClientRect = () => rect as DOMRect;
    const anchor = fixture.nativeElement.querySelector("div");
    anchor.getBoundingClientRect = () => rect as DOMRect;

    const [below, above] = positions();

    expect(below.offsetY).toBe(4);
    expect(above.offsetY).toBe(-4);
  });

  it("limits the height to the room below the anchor, leaving 64px uncovered", () => {
    open({ bottom: 200 }, 600);

    expect(pane().style.getPropertyValue("--bit-menu-available-height")).toBe("332px");
  });

  it("never publishes a negative height", () => {
    open({ top: 10, bottom: 590 }, 600);

    expect(pane().style.getPropertyValue("--bit-menu-available-height")).toBe("0px");
  });

  it("measures from the room above the anchor when that is larger than the room below", () => {
    open({ top: 500, bottom: 590 }, 600);

    expect(pane().style.getPropertyValue("--bit-menu-available-height")).toBe("432px");
  });

  it("follows a viewport resize", () => {
    open({ bottom: 200 }, 600);

    Object.defineProperty(window, "innerHeight", { value: 800, configurable: true });
    window.dispatchEvent(new Event("resize"));

    expect(pane().style.getPropertyValue("--bit-menu-available-height")).toBe("532px");
  });

  it("closes when the backdrop outside the menu is clicked", () => {
    open({});
    expect(directive.isOpen()).toBe(true);

    backdrop()!.click();
    fixture.detectChanges();

    expect(directive.isOpen()).toBe(false);
  });

  it("draws a faint scrim rather than a transparent backdrop", () => {
    open({});

    expect(backdrop()!.className).toContain("tw-bg-black/15");
    expect(backdrop()!.className).not.toContain("cdk-overlay-transparent-backdrop");
  });
});
