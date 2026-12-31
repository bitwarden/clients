import { Observable } from "rxjs";

import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { CipherListView } from "@bitwarden/sdk-internal";

import { ItemSummary, summarize } from "./test-data";

type Views = (CipherView | CipherListView)[] | null;

/** What a subscriber of one view stream got. `null` stands for cleared views. */
export class ViewRecorder {
  readonly emitted: (ItemSummary[] | null)[] = [];
  error: unknown;
  completed = false;

  constructor(views$: Observable<Views>) {
    views$.subscribe({
      next: (views) => this.record(views),
      error: (error: unknown) => (this.error = error),
      complete: () => (this.completed = true),
    });
  }

  get latest(): ItemSummary[] | null | undefined {
    return this.emitted.at(-1);
  }

  /** Forgets what was emitted so far, except the latest views. */
  forgetEarlier(): void {
    this.emitted.splice(0, this.emitted.length - 1);
  }

  private record(views: Views): void {
    if (views == null) {
      this.emitted.push(null);
      return;
    }

    const items = views.map((view) =>
      summarize(String(view.id), view.name, view.folderId as string | undefined),
    );
    this.emitted.push(items.sort());
  }
}
