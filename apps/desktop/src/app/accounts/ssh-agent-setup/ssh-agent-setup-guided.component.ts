import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import { ButtonModule, CopyClickDirective, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  SshAgentSetupEnvironment,
  SshAgentSetupPlan,
  SshAgentSetupPlatform,
} from "../../../autofill/models/ssh-agent-setup";

import { guidedCommandKey } from "./ssh-agent-setup-text";

/**
 * Copy-ready commands for devices where the app cannot (or must not) write the setup itself.
 * The app never runs these commands; the user copies and runs them.
 */
@Component({
  selector: "app-ssh-agent-setup-guided",
  templateUrl: "ssh-agent-setup-guided.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, CopyClickDirective, I18nPipe, TypographyModule],
})
export class SshAgentSetupGuidedComponent {
  readonly environment = input.required<SshAgentSetupEnvironment>();
  readonly commands = input.required<SshAgentSetupPlan["guidedCommands"]>();

  protected readonly windows = computed(
    () => this.environment().platform === SshAgentSetupPlatform.Windows,
  );
  /** The lead says which command to run. Several commands (one per shell) each say which shell. */
  protected readonly rows = computed(() => {
    const commands = this.commands();
    return commands.map((command) => ({
      ...command,
      descriptionKey: commands.length > 1 ? guidedCommandKey(command.descriptionKey) : null,
    }));
  });
}
