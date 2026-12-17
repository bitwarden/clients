import { NgTemplateOutlet } from "@angular/common";
import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";
import { Params, RouterLink } from "@angular/router";

import {
  BadgeComponent,
  BitwardenIcon,
  ChipActionComponent,
  PopoverModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import type { NamedRef } from "./governance";
import { splitFolders } from "./governance-coverage";

type FolderLink = { route: string[] | string; queryParams: Params };

type FolderChip = { ref: NamedRef; label: string; target: FolderLink | null };

/**
 * The shared folders an item sits in, for one side of the bypassing-items report. The first folder
 * is a chip and the rest sit behind a "+N" button that opens a popover. A folder the viewer cannot
 * open is a plain, non-interactive chip rather than a link that goes nowhere.
 */
@Component({
  selector: "app-governance-folder-chips",
  templateUrl: "./governance-folder-chips.component.html",
  imports: [
    BadgeComponent,
    ChipActionComponent,
    I18nPipe,
    NgTemplateOutlet,
    PopoverModule,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GovernanceFolderChipsComponent {
  readonly folders = input.required<NamedRef[]>();
  /** `reachable` folders leave the item open; `protected` folders are governed by a rule. */
  readonly variant = input.required<"reachable" | "protected">();
  /** The text of a folder, including the fallback for a name the viewer cannot resolve. */
  readonly label = input.required<(ref: NamedRef) => string>();
  /** Where a folder opens, or `null` when the viewer cannot open it. */
  readonly link = input<(ref: NamedRef) => FolderLink | null>();
  /** Names the row for the "+N" button's id. */
  readonly rowLabel = input<string>();

  private readonly parts = computed(() => splitFolders(this.folders()));

  protected readonly first = computed(() => {
    const first = this.parts().first;
    return first == null ? null : this.toChip(first);
  });

  protected readonly rest = computed(() => this.parts().rest.map((ref) => this.toChip(ref)));

  protected readonly icon = computed<BitwardenIcon>(() =>
    this.variant() === "reachable" ? "bwi-shared-folder" : "bwi-encrypted",
  );

  protected readonly triggerId = computed(() => {
    const key = this.rowLabel() ?? this.parts().first?.id ?? "";
    return `governance_button_more-${this.variant()}-${key.replace(/[^A-Za-z0-9_-]+/g, "-")}`;
  });

  private toChip(ref: NamedRef): FolderChip {
    return { ref, label: this.label()(ref), target: this.link()?.(ref) ?? null };
  }
}
