import { ChangeDetectionStrategy, Component, computed, inject, input } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { NavigationEnd, Router, RouterModule } from "@angular/router";
import { filter, map, Observable, of } from "rxjs";

import {
  BitwardenIcon,
  IconComponent,
  IconTileComponent,
  MenuModule,
  SideNavService,
  SideNavVariant,
} from "@bitwarden/components";
import { I18nPipe, SafeInjectionToken } from "@bitwarden/ui-common";

/** A product the desktop side nav can switch to. */
export interface DesktopProduct {
  /** i18n key for the product name. */
  readonly name: string;
  readonly icon: BitwardenIcon;
  /** Absolute route of the product's home page. */
  readonly route: string;
}

/**
 * Products offered besides Password Manager. The licensed build provides them; the OSS build
 * does not, so its side nav shows no switcher.
 */
export const DESKTOP_PRODUCTS = new SafeInjectionToken<Observable<DesktopProduct[]>>(
  "DESKTOP_PRODUCTS",
);

export const passwordManagerProduct: DesktopProduct = {
  name: "passwordManager",
  icon: "bwi-lock",
  route: "/vault",
};

/** Switches between desktop products, mirroring the web vault's product switcher. */
@Component({
  selector: "app-product-switcher",
  templateUrl: "./desktop-product-switcher.component.html",
  imports: [I18nPipe, IconComponent, IconTileComponent, MenuModule, RouterModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class DesktopProductSwitcherComponent {
  private readonly sideNavService = inject(SideNavService);
  private readonly router = inject(Router);

  /** The variant of the side nav this switcher sits in. */
  readonly variant = input<SideNavVariant>("primary");

  protected readonly sideNavOpen = this.sideNavService.open;
  protected readonly sideNavWidthRem = this.sideNavService.widthRem;

  private readonly extraProducts$: Observable<DesktopProduct[]> =
    inject(DESKTOP_PRODUCTS, { optional: true }) ?? of([]);
  private readonly extraProducts = toSignal(this.extraProducts$, { initialValue: [] });

  private readonly url = toSignal(
    this.router.events.pipe(
      filter((event) => event instanceof NavigationEnd),
      map(() => this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly products = computed(() => [passwordManagerProduct, ...this.extraProducts()]);

  /** Password Manager owns every route that no other product claims. */
  protected readonly activeProduct = computed(
    () =>
      this.extraProducts().find((product) => this.url().startsWith(product.route)) ??
      passwordManagerProduct,
  );
}
