import { ChangeDetectionStrategy, Component, inject, input } from "@angular/core";

import { ButtonModule, DialogService, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ConnectAgentDialogComponent } from "./connect-agent-dialog/connect-agent-dialog.component";

/**
 * Setup row for the Integrations page, shown directly under the "Enable agent access" switch. Its
 * button opens the Connect an agent dialog, which shows the command to run; Bitwarden never edits
 * agent config.
 *
 * Hidden (and skipped by the card's dividers) while agent access is off.
 */
@Component({
  selector: "app-connect-agent",
  templateUrl: "connect-agent.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    class: "tw-block tw-p-4",
    "[attr.hidden]": "agentEnabled() ? null : ''",
  },
  imports: [ButtonModule, I18nPipe, TypographyModule],
})
export class ConnectAgentComponent {
  readonly agentEnabled = input(false);

  private readonly dialogService = inject(DialogService);

  protected openSetup(): void {
    ConnectAgentDialogComponent.open(this.dialogService);
  }
}
