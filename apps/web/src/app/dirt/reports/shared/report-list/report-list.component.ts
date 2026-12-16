import { ChangeDetectionStrategy, Component, input, output } from "@angular/core";

import { ReportEntry } from "../models/report-entry";

@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  selector: "app-report-list",
  templateUrl: "report-list.component.html",
  standalone: false,
})
export class ReportListComponent {
  readonly reports = input<ReportEntry[]>([]);
  readonly layout = input<"personal" | "organization">("organization");
  readonly upgrade = output<void>();
}
