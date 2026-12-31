import { DatePipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, input } from "@angular/core";
import { RouterLink } from "@angular/router";

import { ProjectListView } from "@bitwarden/bit-sm";
import {
  BitCellComponent,
  BitCellDefDirective,
  BitColumnComponent,
  BitHeaderCellComponent,
  BitTableV2Component,
  defineTable,
  IconComponent,
  LinkModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** Read-only table of project names and edit dates; each name links to the project's secrets. */
@Component({
  selector: "app-projects-list",
  templateUrl: "./projects-list.component.html",
  imports: [
    BitCellComponent,
    BitCellDefDirective,
    BitColumnComponent,
    BitHeaderCellComponent,
    BitTableV2Component,
    DatePipe,
    I18nPipe,
    IconComponent,
    LinkModule,
    RouterLink,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProjectsListComponent {
  readonly projects = input.required<ProjectListView[]>();
  /** Case-insensitive text matched against project names. */
  readonly search = input<string>();

  protected readonly table = defineTable<ProjectListView>(this.projects);

  protected readonly filter = (row: ProjectListView) => {
    const term = this.search()?.trim().toLowerCase();
    return !term || !!row.name?.toLowerCase().includes(term);
  };
}
