import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, input } from "@angular/core";

import { SecretListView } from "@bitwarden/bit-sm";
import {
  BadgeComponent,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  defineTable,
  IconComponent,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** Read-only table of secret names, projects and edit dates. Shows no secret values. */
@Component({
  selector: "app-secrets-list",
  templateUrl: "./secrets-list.component.html",
  imports: [
    BadgeComponent,
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableV2Component,
    DatePipe,
    I18nPipe,
    IconComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretsListComponent {
  readonly secrets = input.required<SecretListView[]>();
  /** Case-insensitive text matched against secret and project names. */
  readonly search = input<string>();

  protected readonly table = defineTable<SecretListView>(this.secrets);

  protected readonly filter = (row: SecretListView) => {
    const term = this.search()?.trim().toLowerCase();
    if (!term) {
      return true;
    }
    return [row.name, ...row.projects.map((project) => project.name)].some((name) =>
      name?.toLowerCase().includes(term),
    );
  };
}
