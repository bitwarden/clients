import { computed, Injectable, Signal, signal } from "@angular/core";

import { CipherId } from "@bitwarden/common/types/guid";

/** The "..." buttons on screen and their items, kept current as rows scroll in and out. */
@Injectable({ providedIn: "root" })
export class PremiumTrialItemMenuAnchors {
  private readonly buttons = signal<ReadonlyMap<HTMLElement, CipherId>>(new Map());

  /** Adds an item's button while it is on screen. Returns the call that removes it again. */
  register(itemId: CipherId, button: HTMLElement): () => void {
    this.buttons.update((buttons) => new Map(buttons).set(button, itemId));
    return () =>
      this.buttons.update((buttons) => {
        const next = new Map(buttons);
        next.delete(button);
        return next;
      });
  }

  /** The item whose button this is, if it is on screen. */
  itemOf(button: HTMLElement): CipherId | undefined {
    return this.buttons().get(button);
  }

  /** The item's topmost button on screen, `undefined` while it has none. */
  button(itemId: CipherId): Signal<HTMLElement | undefined> {
    return computed(
      () =>
        [...this.buttons()]
          .filter(([, id]) => id === itemId)
          .map(([button]) => button)
          .sort((a, b) =>
            a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1,
          )[0],
    );
  }
}
