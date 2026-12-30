import { CdkVirtualScrollViewport } from "@angular/cdk/scrolling";
import { ChangeDetectionStrategy, Component, signal } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { By } from "@angular/platform-browser";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";

import { DialogService } from "../../dialog";
import { ScrollLayoutService } from "../../layout/scroll-layout.directive";

import { BitCellDefDirective } from "./bit-cell-def.directive";
import { BitCellComponent } from "./bit-cell.component";
import { BitColumnComponent } from "./bit-column.component";
import { BitHeaderCellComponent } from "./bit-header-cell.component";
import { defineTable } from "./table-def";
import { BitTableV2Component } from "./table-v2.component";

type Row = { id: number; name: string };

const mockI18nService = { t: (key: string) => key };

/**
 * A `fill` table as a page mounts one. `scrollLayoutHost` is an input so one host covers both.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    BitTableV2Component,
    BitColumnComponent,
    BitCellDefDirective,
    BitHeaderCellComponent,
    BitCellComponent,
  ],
  template: `
    <bit-table-v2
      [tableDef]="table"
      height="fill"
      [virtualRowHeight]="56"
      [scrollLayoutHost]="host()"
      [loading]="loading()"
    >
      <bit-column name="name">
        <bit-header-cell>Name</bit-header-cell>
        <bit-cell *bitCellDef="let row">{{ row.name }}</bit-cell>
      </bit-column>
    </bit-table-v2>
  `,
})
class TestHostComponent {
  readonly host = signal(false);
  readonly loading = signal(false);
  readonly rows = signal<Row[]>([{ id: 1, name: "one" }]);
  readonly table = defineTable<Row>(this.rows);
}

class FakeResizeObserver {
  static instances: FakeResizeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;

  constructor(readonly callback: ResizeObserverCallback) {
    FakeResizeObserver.instances.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  disconnect() {
    this.disconnected = true;
  }
}

const originalResizeObserver = globalThis.ResizeObserver;

beforeEach(() => {
  FakeResizeObserver.instances = [];
  globalThis.ResizeObserver = FakeResizeObserver as unknown as typeof ResizeObserver;
});

afterEach(() => {
  globalThis.ResizeObserver = originalResizeObserver;
});

async function render(host = false) {
  await TestBed.configureTestingModule({
    imports: [TestHostComponent],
    providers: [
      { provide: I18nService, useValue: mockI18nService },
      { provide: DialogService, useValue: {} },
    ],
  }).compileComponents();

  const fixture = TestBed.createComponent(TestHostComponent);
  fixture.componentInstance.host.set(host);
  fixture.detectChanges();

  return fixture;
}

describe("BitTableV2Component scroll layout host", () => {
  const scrollLayout = () => TestBed.inject(ScrollLayoutService);

  it("does not claim the scroll region by default", async () => {
    await render(false);

    expect(scrollLayout().scrollableRef()).toBeNull();
  });

  it("registers its scrolling body as the scroll region when opted in", async () => {
    await render(true);

    const registered = scrollLayout().scrollableRef();

    expect(registered).not.toBeNull();
    // The body the rows scroll in, not the table's own host element.
    expect(registered!.nativeElement.classList).toContain("cdk-virtual-scroll-viewport");
  });

  it("hands the region back when the table is destroyed", async () => {
    const fixture = await render(true);

    expect(scrollLayout().scrollableRef()).not.toBeNull();

    fixture.destroy();

    expect(scrollLayout().scrollableRef()).toBeNull();
  });
});

describe("BitTableV2Component virtual viewport resize", () => {
  it("re-measures the viewport when its element resizes", async () => {
    const fixture = await render();
    const viewport = fixture.debugElement
      .query(By.directive(CdkVirtualScrollViewport))
      .injector.get(CdkVirtualScrollViewport);
    const checkViewportSize = jest.spyOn(viewport, "checkViewportSize");

    const [observer] = FakeResizeObserver.instances;
    expect(observer.observed).toEqual([viewport.elementRef.nativeElement]);

    observer.callback([], observer as unknown as ResizeObserver);

    expect(checkViewportSize).toHaveBeenCalled();
  });

  it("stops observing when the viewport leaves", async () => {
    const fixture = await render();
    const [observer] = FakeResizeObserver.instances;

    fixture.componentInstance.loading.set(true);
    fixture.detectChanges();

    expect(observer.disconnected).toBe(true);
  });
});

describe("BitTableV2Component enlarged text", () => {
  /** Reports each text probe's height, as a browser would after enlarging text. */
  function measureProbes(fixture: Awaited<ReturnType<typeof render>>, heights: number[]) {
    const probes = Array.from(
      fixture.nativeElement.querySelectorAll("[aria-hidden=true] > div"),
    ) as HTMLElement[];
    probes.forEach(
      (probe, i) => (probe.getBoundingClientRect = () => ({ height: heights[i] }) as DOMRect),
    );
    const observer = FakeResizeObserver.instances.find((o) => o.observed.includes(probes[0]))!;
    observer.callback([], observer as unknown as ResizeObserver);
    fixture.detectChanges();
  }

  const rowHeight = (fixture: Awaited<ReturnType<typeof render>>) =>
    fixture.debugElement
      .query(By.directive(BitTableV2Component))
      .injector.get(BitTableV2Component)
      .scaledRowHeight();

  it("scales rows by the text-sm growth", async () => {
    const fixture = await render();

    // The 14px line grew to 17.5px (x1.25); the 12px line's larger growth doesn't count.
    measureProbes(fixture, [24, 26.25]);

    expect(rowHeight(fixture)).toBe(70);
  });

  it("keeps `virtualRowHeight` when text is at or below its default size", async () => {
    const fixture = await render();

    measureProbes(fixture, [15.75, 18.375]);

    expect(rowHeight(fixture)).toBe(56);
  });
});
