import { computed, Injectable, Signal, signal } from "@angular/core";

import { CipherId } from "@bitwarden/common/types/guid";

/**
 * The "..." buttons of the items on screen, by item. The vault list builds a row's button again
 * each time the row scrolls back into view, so a coach mark that points at an item finds its
 * button here rather than holding on to one element.
 */
@Injectable({ providedIn: "root" })
export class PremiumTrialItemMenuAnchors {
  private readonly buttons = signal<ReadonlyMap<CipherId, HTMLElement>>(new Map());

  /** Adds an item's button while it is on screen. Returns the call that removes it again. */
  register(itemId: CipherId, button: HTMLElement): () => void {
    this.buttons.update((buttons) => new Map(buttons).set(itemId, button));
    return () =>
      this.buttons.update((buttons) => {
        if (buttons.get(itemId) !== button) {
          return buttons;
        }
        const next = new Map(buttons);
        next.delete(itemId);
        return next;
      });
  }

  /** The item whose button this is, if it is on screen. */
  itemOf(button: HTMLElement): CipherId | undefined {
    for (const [itemId, registered] of this.buttons()) {
      if (registered === button) {
        return itemId;
      }
    }
    return undefined;
  }

  /** The item's button while it is on screen, `undefined` while it is not. */
  button(itemId: CipherId): Signal<HTMLElement | undefined> {
    return computed(() => this.buttons().get(itemId));
  }
}
