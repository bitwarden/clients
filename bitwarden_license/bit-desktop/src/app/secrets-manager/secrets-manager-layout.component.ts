import { ChangeDetectionStrategy, Component, computed, inject, signal } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { ActivatedRoute, Router, RouterModule } from "@angular/router";
import { combineLatest, map, skipWhile } from "rxjs";

import { SecretsManagerLogo } from "@bitwarden/assets/svg";
import { DeviceType } from "@bitwarden/common/enums";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import { IconTileComponent, LayoutComponent, NavigationModule } from "@bitwarden/components";
import { DesktopSideNavComponent } from "@bitwarden/desktop/app/layout/desktop-side-nav.component";
import { I18nPipe } from "@bitwarden/ui-common";
import { orgIconTile } from "@bitwarden/vault";

import { SecretsManagerAccessService } from "./secrets-manager-access.service";
import { secretsManagerProduct } from "./secrets-manager.product";

/**
 * Shell for Secrets Manager: its own side nav with an organization switcher, as in the web vault.
 * Leaves for the vault when the account loses access, and for another organization when only the
 * current one does.
 */
@Component({
  selector: "app-secrets-manager-layout",
  templateUrl: "./secrets-manager-layout.component.html",
  imports: [
    DesktopSideNavComponent,
    I18nPipe,
    IconTileComponent,
    LayoutComponent,
    NavigationModule,
    RouterModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretsManagerLayoutComponent {
  private readonly access = inject(SecretsManagerAccessService);
  private readonly router = inject(Router);

  protected readonly logo = SecretsManagerLogo;
  protected readonly productRoute = secretsManagerProduct.route;
  protected readonly isMacOs = inject(PlatformUtilsService).getDevice() === DeviceType.MacOsDesktop;

  protected readonly organizationSwitcherOpen = signal(false);

  private readonly organizationId$ = inject(ActivatedRoute).paramMap.pipe(
    map((params) => params.get("organizationId")),
  );
  private readonly organizationId = toSignal(this.organizationId$);

  protected readonly organizations = toSignal(this.access.organizations$, { initialValue: null });
  protected readonly organization = computed(() =>
    this.organizations()?.find((org) => org.id === this.organizationId()),
  );
  /** The tier-colored tile the web vault's organization switcher shows. */
  protected readonly organizationTile = computed(() => {
    const org = this.organization();
    return org && orgIconTile(org.productTierType);
  });

  constructor() {
    combineLatest([this.access.organizations$, this.organizationId$])
      .pipe(
        // Ignore initial resolution only. A later pending state means the account changed.
        skipWhile(([orgs]) => orgs === null),
        takeUntilDestroyed(),
      )
      .subscribe(([orgs, organizationId]) => {
        if (!orgs?.length) {
          void this.router.navigateByUrl("/", { replaceUrl: true });
        } else if (!orgs.some((org) => org.id === organizationId)) {
          void this.router.navigateByUrl(this.productRoute, { replaceUrl: true });
        }
      });
  }
}
