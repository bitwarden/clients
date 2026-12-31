import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";

import { SecretListView } from "@bitwarden/bit-sm";
import {
  BadgeComponent,
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  defineTable,
  IconButtonModule,
  IconComponent,
  LinkModule,
  MenuModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * Read-only table of secret names, projects and edit dates. Shows no secret values; viewing and
 * copying are reported to the parent, which fetches a value only when asked.
 */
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
    IconButtonModule,
    IconComponent,
    LinkModule,
    MenuModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SecretsListComponent {
  readonly secrets = input.required<SecretListView[]>();
  /** Case-insensitive text matched against secret and project names. */
  readonly search = input<string>();

  /** The user opened a secret to view it. */
  readonly viewSecret = output<SecretListView>();
  readonly copySecretName = output<SecretListView>();
  readonly copySecretValue = output<SecretListView>();
  readonly copySecretUuid = output<SecretListView>();

  protected readonly table = defineTable<SecretListView, "actions">(this.secrets);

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
