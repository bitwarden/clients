import {
  Directive,
  TemplateRef,
  ViewContainerRef,
  effect,
  inject,
  input,
  untracked,
} from "@angular/core";
import { toObservable, toSignal } from "@angular/core/rxjs-interop";
import { switchMap } from "rxjs";

import { CipherViewLike } from "@bitwarden/common/vault/utils/cipher-view-like-utils";

import { ShareItemService } from "../../services/share-item.service";
import { ShareAvailability, ShareLinkService } from "../../services/share-link.service";

/** What the directive hands back to the item it stamps out. */
export interface ShareLinkMenuItemContext {
  /**
   * Opens the share drawer for the item, or the Premium upgrade nudge when the user needs to
   * upgrade first. Bind this to the menu item's click handler.
   */
  share: () => Promise<void>;
  /**
   * Whether the user needs Premium to share. When true, show the Premium badge on the menu item;
   * `share` opens the upgrade nudge instead of sharing.
   */
  premiumRequired: boolean;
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
 * and what activating it does. For a free user who could otherwise share the item, the item still
 * appears, `premiumRequired` is true, and activating it opens the upgrade nudge:
 *
 * ```html
 * <button
 *   type="button"
 *   bitMenuItem
 *   *appShareLinkMenuItem="cipher; let share = share; let premiumRequired = premiumRequired"
 *   (click)="share()"
 * >
 *   <i class="bwi bwi-fw bwi-share-link" aria-hidden="true"></i>
 *   {{ "shareViaLink" | i18n }}
 *   @if (premiumRequired) {
 *     <div slot="end" aria-hidden><app-premium-badge /></div>
 *   }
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

  private readonly availability = toSignal(
    toObservable(this.cipher).pipe(
      switchMap((cipher) => this.shareLinkService.shareAvailability$(cipher)),
    ),
    { initialValue: "unavailable" satisfies ShareAvailability },
  );

  constructor() {
    effect(() => {
      const availability = this.availability();

      untracked(() => {
        this.viewContainerRef.clear();

        if (availability === "unavailable") {
          return;
        }

        const premiumRequired = availability === "upgrade";
        this.viewContainerRef.createEmbeddedView(this.templateRef, {
          share: () =>
            premiumRequired
              ? this.shareItemService.showUpgradeNudge()
              : this.shareItemService.share(this.cipher()),
          premiumRequired,
        });
      });
    });
  }

  /** Lets the template use `let share = share` without a type assertion. */
  static ngTemplateContextGuard(
    dir: ShareLinkMenuItemDirective,
    ctx: unknown,
  ): ctx is ShareLinkMenuItemContext {
    return true;
  }
}
