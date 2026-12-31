import { ChangeDetectionStrategy, Component } from "@angular/core";
import { TestBed } from "@angular/core/testing";
import { provideNoopAnimations } from "@angular/platform-browser/animations";
import { provideRouter } from "@angular/router";
import { RouterTestingHarness } from "@angular/router/testing";
import { BehaviorSubject } from "rxjs";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { FakeGlobalStateProvider } from "@bitwarden/common/spec";
import { SideNavService } from "@bitwarden/components";
import { GlobalStateProvider } from "@bitwarden/state";

import {
  DESKTOP_PRODUCTS,
  DesktopProduct,
  DesktopProductSwitcherComponent,
} from "./desktop-product-switcher.component";

@Component({
  template: "<app-product-switcher />",
  imports: [DesktopProductSwitcherComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
class HostComponent {}

const otherProduct: DesktopProduct = { name: "otherProduct", icon: "bwi-cli", route: "/other" };

describe("DesktopProductSwitcherComponent", () => {
  let products: BehaviorSubject<DesktopProduct[]>;

  async function render(url: string, provideProducts = true) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([
          { path: "vault", component: HostComponent },
          { path: "other/:id", component: HostComponent },
        ]),
        provideNoopAnimations(),
        { provide: I18nService, useValue: { t: (key: string) => key } },
        { provide: GlobalStateProvider, useValue: new FakeGlobalStateProvider() },
        ...(provideProducts ? [{ provide: DESKTOP_PRODUCTS, useValue: products }] : []),
      ],
    });
    const harness = await RouterTestingHarness.create(url);
    // Open after start-up, which restores the collapsed default.
    TestBed.inject(SideNavService).open.set(true);
    harness.detectChanges();
    return harness;
  }

  const button = (harness: RouterTestingHarness) =>
    (harness.routeNativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      "#product-switcher_button_open",
    );

  beforeEach(() => {
    products = new BehaviorSubject<DesktopProduct[]>([otherProduct]);
  });

  it("is absent when no other product is provided, as in the OSS build", async () => {
    expect(button(await render("/vault", false))).toBeNull();
  });

  it("hides and shows as other products become available", async () => {
    products.next([]);
    const harness = await render("/vault");
    expect(button(harness)).toBeNull();

    products.next([otherProduct]);
    harness.detectChanges();
    expect(button(harness)).not.toBeNull();
  });

  it.each([
    ["/vault", "passwordManager"],
    ["/other/123", "otherProduct"],
  ])("shows the product owning %s", async (url, name) => {
    const harness = await render(url);
    expect(button(harness)?.textContent?.trim()).toBe(name);
    expect(button(harness)?.getAttribute("aria-label")).toBe("switchProducts");
  });

  it("lists every product with a link and marks the active one", async () => {
    const harness = await render("/other/123");
    button(harness)!.click();
    harness.detectChanges();

    const items = Array.from(document.querySelectorAll<HTMLAnchorElement>("a[bitMenuItem]"));
    expect(items.map((item) => [item.textContent?.trim(), item.getAttribute("href")])).toEqual([
      ["passwordManager", "/vault"],
      ["otherProduct", "/other"],
    ]);
    expect(items.map((item) => item.getAttribute("aria-current"))).toEqual([null, "page"]);
  });
});
