import { ChangeDetectionStrategy, Component, computed, input, output } from "@angular/core";

import {
  BitwardenIcon,
  ChipActionComponent,
  ChipGroupItem,
  PopoverModule,
  PopoverTriggerForDirective,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { CoverageFolder } from "./coverage-gaps";

/** Which column the chips sit in. */
export type CoverageFolderKind = "accessible" | "controlled";

type ChipVariant = NonNullable<ChipGroupItem["variant"]>;

const KIND_STYLES: Record<CoverageFolderKind, { icon: BitwardenIcon; variant: ChipVariant }> = {
  accessible: { icon: "bwi-shared-folder", variant: "subtle" },
  controlled: { icon: "bwi-lock-encrypted", variant: "accent-tertiary" },
};

/**
 * The shared folders an item sits in, for one column of the Coverage gaps table. The first folder
 * shows as a chip, and any more sit behind a "+N" chip that opens a popover listing them.
 * Activating a folder emits it, so the page can filter the table to that folder. An empty list
 * shows an em dash.
 */
@Component({
  selector: "app-pam-coverage-folder-chips",
  templateUrl: "./coverage-folder-chips.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ChipActionComponent, I18nPipe, PopoverModule],
})
export class CoverageFolderChipsComponent {
  readonly folders = input.required<CoverageFolder[]>();
  readonly kind = input.required<CoverageFolderKind>();
  /** A folder's display text, fallback included. */
  readonly label = input.required<(folder: CoverageFolder) => string>();
  /** The row's item id, so each "+N" chip gets a unique id. */
  readonly rowId = input.required<string>();

  readonly folderSelect = output<CoverageFolder>();

  protected readonly first = computed(() => this.folders()[0]);
  protected readonly rest = computed(() => this.folders().slice(1));
  protected readonly icon = computed(() => KIND_STYLES[this.kind()].icon);
  protected readonly variant = computed(() => KIND_STYLES[this.kind()].variant);
  protected readonly moreId = computed(() => `coverage_button_more-${this.kind()}-${this.rowId()}`);

  protected select(folder: CoverageFolder, popover?: PopoverTriggerForDirective): void {
    popover?.closePopover();
    this.folderSelect.emit(folder);
  }
}
