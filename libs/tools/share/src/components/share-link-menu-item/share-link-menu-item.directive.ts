import {
  Directive,
  TemplateRef,
  ViewContainerRef,
  computed,
  effect,
  inject,
  input,
  untracked,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs";

import { PremiumUpgradeNudgeService } from "@bitwarden/common/billing/abstractions/premium-upgrade-nudge.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import { ShareItemService } from "../../services/share-item.service";
import { ShareLinkService } from "../../services/share-link.service";

/** What the directive hands back to the item it stamps out. */
export interface ShareLinkMenuItemContext {
  /** Opens the share drawer for the item. Bind this to the menu item's click handler. */
  share: () => Promise<void>;
}

/**
 * Share entry point for a single vault item, rendered as a menu item.
 *
 * This is a structural directive rather than a component because `bit-menu` finds its items with a
 * content query, which does not reach into a child component's template — an item rendered by a
 * component would be skipped by the menu's arrow-key navigation. Stamping the item out from the
 * host's own template keeps it registered, so it behaves like every other item in the menu.
 *
 * The host supplies only the item's markup; this directive owns whether the item appears at all
 * and what activating it does:
 *
 * ```html
 * <button
 *   type="button"
 *   bitMenuItem
 *   *appShareLinkMenuItem="cipher; let share = share"
 *   (click)="share()"
 * >
 *   <i class="bwi bwi-fw bwi-share-link" aria-hidden="true"></i>
 *   {{ "shareViaLink" | i18n }}
 * </button>
 * ```
 */
@Directive({
  selector: "[appShareLinkMenuItem]",
  standalone: true,
})
export class ShareLinkMenuItemDirective {
  /** The item to share. */
  readonly cipher = input.required<CipherViewLike>({ alias: "appShareLinkMenuItem" });

  private templateRef = inject<TemplateRef<ShareLinkMenuItemContext>>(
    TemplateRef<ShareLinkMenuItemContext>,
  );
  private viewContainerRef = inject(ViewContainerRef);
  private shareLinkService = inject(ShareLinkService);
  private shareItemService = inject(ShareItemService);
  private configService = inject(ConfigService);
  private premiumUpgradeNudgeService = inject(PremiumUpgradeNudgeService);

  private readonly canShareCipher = toSignal(
    toObservable(this.cipher).pipe(
      switchMap((cipher) => this.shareLinkService.cipherCanBeShared$(cipher)),
    ),
    { initialValue: false },
  );

  private readonly featureBasedUpgrades = toSignal(
    this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
    { initialValue: false },
  );

  private readonly showMenu = computed(() => {
    if (!this.canShareCipher()) {
      return false;
    }
    // If the feature-based upgrades flag isn't on yet then we want to hide the menu item
    // when the user doesn't have access to the "Share via link" feature
    if (!this.featureBasedUpgrades() && !this.shareLinkService.userCanShare()) {
      return false;
    }
    return true;
  });

  constructor() {
    effect(() => {
      const showMenu = this.showMenu();

      untracked(() => {
        this.viewContainerRef.clear();

        if (showMenu) {
          this.viewContainerRef.createEmbeddedView(this.templateRef, {
            share: () => this.share(),
          });
        }
      });
    });
  }

  /** Opens the share drawer, or the upgrade nudge instead when the user lacks the feature. */
  private async share(): Promise<void> {
    if (await this.upgradeNudgeShown()) {
      return;
    }
    await this.shareItemService.share(this.cipher());
  }

  /**
   * With feature-based upgrades on, shows the upgrade nudge to a user without the sharing feature.
   * Returns `true` when the nudge was shown, so the item must not be shared.
   */
  private async upgradeNudgeShown(): Promise<boolean> {
    const featureBasedUpgrades = await this.configService.getFeatureFlag(
      FeatureFlag.PM42214_FeatureBasedUpgradePaths,
    );
    if (!featureBasedUpgrades) {
      return false;
    }
    const hasPremium = await this.premiumUpgradeNudgeService.hasPremiumOrShowUpgradeNudge(
      this.shareLinkService.SHARE_UPGRADE_NUDGE_CONFIG,
    );
    return !hasPremium;
  }

  /** Lets the template use `let share = share` without a type assertion. */
  static ngTemplateContextGuard(
    dir: ShareLinkMenuItemDirective,
    ctx: unknown,
  ): ctx is ShareLinkMenuItemContext {
    return true;
  }
}
