import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { isActive, QueryParamsHandling, Router } from "@angular/router";
import { combineLatest, firstValueFrom, map, of, switchMap } from "rxjs";

import { PremiumBadgeComponent } from "@bitwarden/angular/billing/components/premium-badge";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { CipherArchiveService } from "@bitwarden/common/vault/abstractions/cipher-archive.service";
import { PremiumUpgradePromptService } from "@bitwarden/common/vault/abstractions/premium-upgrade-prompt.service";
import { ChipActionComponent, NavigationModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { vaultScopeCommands, VaultScopeType } from "../../models/vault-scope";
import { ARCHIVE_NUDGE_OPTIONS } from "../../premium-upgrade-nudge-options";
import { EXACT_PATH } from "../../routing/exact-path";
import { VaultNavTreeService } from "../../services/vault-nav-tree.service";

/**
 * The vault's entries in the Password Manager side-nav Manage section — My folders, Archive, and
 * Trash. My folders is left out when the nav tree is on, because the Folders group in the vault nav
 * already stands for it.
 *
 * Hosts project this into their own `bit-nav-section`, alongside whatever else that section holds.
 */
@Component({
  selector: "vault-manage-nav",
  templateUrl: "./vault-manage-nav.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    // Matches `bit-nav-section`'s own item spacing
    class: "tw-flex tw-flex-col tw-gap-0.5",
  },
  imports: [ChipActionComponent, I18nPipe, NavigationModule, PremiumBadgeComponent],
})
export class VaultManageNavComponent {
  private readonly accountService = inject(AccountService);
  private readonly cipherArchiveService = inject(CipherArchiveService);
  private readonly configService = inject(ConfigService);
  private readonly premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);
  private readonly premiumUpgradePromptService = inject(PremiumUpgradePromptService);
  private readonly router = inject(Router);

  protected readonly treeEnabled = inject(VaultNavTreeService).enabled;

  protected readonly trashRoute = vaultScopeCommands({ type: VaultScopeType.Trash });

  private readonly archiveRoute = vaultScopeCommands({ type: VaultScopeType.Archive });

  private readonly userCanArchive = toSignal(
    this.accountService.activeAccount$.pipe(
      getUserId,
      switchMap((userId) => this.cipherArchiveService.userCanArchive$(userId)),
    ),
    { initialValue: true },
  );

  protected readonly hasArchivedCiphers = toSignal(
    combineLatest([
      this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
      this.accountService.activeAccount$.pipe(getUserId),
    ]).pipe(
      switchMap(([featureBasedUpgradePaths, userId]) =>
        featureBasedUpgradePaths
          ? this.cipherArchiveService
              .archivedCiphers$(userId)
              .pipe(map((ciphers) => ciphers.length > 0))
          : of(true),
      ),
    ),
    { initialValue: true },
  );

  protected readonly featureBasedUpgradePaths = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
    { initialValue: false },
  );

  protected readonly showArchivePremiumBadge = computed(() => !this.userCanArchive());

  /**
   * Archive is a button rather than a link (see {@link selectArchive}), so it gets no
   * `routerLinkActive` and has to say for itself when it is the page in view.
   *
   * Matched on the exact path: only this URL counts as the archive, and a scoped vault route must
   * not light it up.
   */
  protected readonly archiveActive = isActive(
    this.router.createUrlTree(this.archiveRoute),
    this.router,
    EXACT_PATH,
  );

  private readonly trashActive = isActive(
    this.router.createUrlTree(this.trashRoute),
    this.router,
    EXACT_PATH,
  );

  /**
   * `"preserve"` once Trash is the page in view, which makes its click a no-op; unset otherwise, so
   * arriving from another scope resets the filters rather than carrying that scope's in. See
   * {@link NavBaseComponent.queryParamsHandling}.
   *
   * My folders needs no equivalent — its table declares no `queryParam`.
   */
  protected readonly trashQueryParamsHandling = computed<QueryParamsHandling | undefined>(() =>
    this.trashActive() ? "preserve" : undefined,
  );

  /**
   * Stays a click handler rather than a `route` binding: a user without premium and without
   * anything archived is offered an upgrade instead of an empty archive.
   */
  protected async selectArchive() {
    // Already here: navigating again would drop the page's filters and sort from the URL.
    if (this.archiveActive()) {
      return;
    }

    if (!this.userCanArchive()) {
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
      const hasArchivedCiphers =
        (await firstValueFrom(this.cipherArchiveService.archivedCiphers$(userId))).length > 0;
      if (!hasArchivedCiphers) {
        if (!this.featureBasedUpgradePaths()) {
          await this.premiumUpgradePromptService.promptForPremium();
          return;
        }
        if (
          !(await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
            ARCHIVE_NUDGE_OPTIONS,
          ))
        ) {
          return;
        }
      }
    }
    await this.router.navigate(this.archiveRoute);
  }

  protected async promptForPremium() {
    await this.premiumUpgradePromptService.promptForPremium();
  }
}
