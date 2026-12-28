import { ChangeDetectionStrategy, Component } from "@angular/core";
import { ComponentFixture, TestBed } from "@angular/core/testing";

import { CompactWhenClippedDirective } from "./compact-when-clipped.directive";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CompactWhenClippedDirective],
  template: `<div bitCompactWhenClipped data-testid="region"></div>`,
})
class TestHostComponent {}

describe("CompactWhenClippedDirective", () => {
  let fixture: ComponentFixture<TestHostComponent>;
  let region: HTMLElement;
  let resize: () => void;

  const setHeights = (scrollHeight: number, clientHeight: number) => {
    Object.defineProperty(region, "scrollHeight", { configurable: true, value: scrollHeight });
    Object.defineProperty(region, "clientHeight", { configurable: true, value: clientHeight });
  };

  beforeEach(() => {
    class ResizeObserverMock {
      constructor(callback: () => void) {
        resize = callback;
      }
      observe = jest.fn();
      disconnect = jest.fn();
    }
    (globalThis as any).ResizeObserver = ResizeObserverMock;

    fixture = TestBed.createComponent(TestHostComponent);
    region = fixture.nativeElement.querySelector("[data-testid=region]");
  });

  afterEach(() => {
    delete (globalThis as any).ResizeObserver;
  });

  it("marks the container when its content is taller than it", () => {
    setHeights(237, 194);
    fixture.detectChanges();

    expect(region.hasAttribute("data-compact")).toBe(true);
  });

  it("leaves the container unmarked when the content fits", () => {
    setHeights(194, 194);
    fixture.detectChanges();

    expect(region.hasAttribute("data-compact")).toBe(false);
  });

  it("re-evaluates when the container resizes", () => {
    setHeights(237, 194);
    fixture.detectChanges();
    expect(region.hasAttribute("data-compact")).toBe(true);

    setHeights(237, 237);
    resize();
    expect(region.hasAttribute("data-compact")).toBe(false);

    setHeights(237, 150);
    resize();
    expect(region.hasAttribute("data-compact")).toBe(true);
  });

  it("measures the content without the marker", () => {
    let heightWhenMeasured: string | null = "unset";
    Object.defineProperty(region, "clientHeight", { configurable: true, value: 200 });
    Object.defineProperty(region, "scrollHeight", {
      configurable: true,
      get: () => {
        heightWhenMeasured = region.getAttribute("data-compact");
        return 300;
      },
    });
    region.setAttribute("data-compact", "");

    fixture.detectChanges();

    expect(heightWhenMeasured).toBeNull();
    expect(region.hasAttribute("data-compact")).toBe(true);
  });

  it("does not throw where ResizeObserver is unavailable", () => {
    delete (globalThis as any).ResizeObserver;
    setHeights(237, 194);

    expect(() => fixture.detectChanges()).not.toThrow();
    expect(region.hasAttribute("data-compact")).toBe(true);
  });
});
