import { ChangeDetectionStrategy, Component, computed, input } from "@angular/core";

import {
  DisclosureComponent,
  DisclosureTriggerForDirective,
  LinkModule,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  SshAgentSetupStep,
  SshAgentSetupStepKind,
  SshAgentSetupStepStatus,
} from "../../../autofill/models/ssh-agent-setup";

import { SshAgentSetupPathComponent } from "./ssh-agent-setup-details.component";
import { blockedReasonKey } from "./ssh-agent-setup-text";

/** Steps the user can opt in or out of. Blocked and already configured steps cannot change. */
export function isToggleableStep(step: SshAgentSetupStep): boolean {
  return (
    step.status === SshAgentSetupStepStatus.Pending ||
    step.status === SshAgentSetupStepStatus.Conflict
  );
}

/** Another agent's setting is in the way, so the user decides whether to replace it. */
export function isConflictStep(step: SshAgentSetupStep): boolean {
  return step.status === SshAgentSetupStepStatus.Conflict;
}

/** Conflicts follow the user's choice, so another agent's setup is never changed without consent. */
export function isSelectedByDefault(step: SshAgentSetupStep): boolean {
  return step.status === SshAgentSetupStepStatus.Pending;
}

const CHANGE_KEYS = {
  add: {
    [SshAgentSetupStepKind.SshConfigInclude]: "sshAgentSetupChangeAddSshConfig",
    [SshAgentSetupStepKind.ShellProfile]: "sshAgentSetupChangeAddShell",
  },
  replace: {
    [SshAgentSetupStepKind.SshConfigInclude]: "sshAgentSetupChangeReplaceSshConfig",
    [SshAgentSetupStepKind.ShellProfile]: "sshAgentSetupChangeReplaceShell",
  },
} as const;

/**
 * What setup will do, one plain line per file, with the exact lines behind a disclosure. The
 * footer buttons in the dialog are the actions, so the apply contract (plan id and step ids) is
 * unchanged. A file Bitwarden will not change is listed with the reason, in the same list.
 */
@Component({
  selector: "app-ssh-agent-setup-preview",
  templateUrl: "ssh-agent-setup-preview.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DisclosureComponent,
    DisclosureTriggerForDirective,
    I18nPipe,
    LinkModule,
    SshAgentSetupPathComponent,
    TypographyModule,
  ],
})
export class SshAgentSetupPreviewComponent {
  readonly steps = input.required<SshAgentSetupStep[]>();
  /** Ids of the steps the primary button will apply. Unselected conflicts are left as they are. */
  readonly selectedStepIds = input<string[]>([]);

  protected readonly view = computed(() => {
    const selected = new Set(this.selectedStepIds());
    const rows = this.steps().map((step) => {
      const alreadySetUp = step.status === SshAgentSetupStepStatus.AlreadyConfigured;
      const isBlocked = step.status === SshAgentSetupStepStatus.Blocked;
      const isConflict = step.status === SshAgentSetupStepStatus.Conflict;
      const included = !isConflict || selected.has(step.id);

      let changeKey: string;
      if (isBlocked) {
        changeKey = "sshAgentSetupChangeBlocked";
      } else if (alreadySetUp) {
        changeKey = "sshAgentSetupChangeAlreadySetUp";
      } else if (!included) {
        changeKey = "sshAgentSetupChangeLeave";
      } else {
        changeKey = CHANGE_KEYS[isConflict ? "replace" : "add"][step.kind];
      }

      return {
        step,
        changeKey,
        blockedReasonKey: isBlocked ? blockedReasonKey(step.blockedReasonKey) : null,
        showDiff: step.addedLines.length > 0 && !alreadySetUp && !isBlocked && included,
        showConflictLine: isConflict && included && step.conflict != null,
        existingLineKey:
          step.conflict == null
            ? null
            : step.conflict.lineNumber >= 1
              ? "sshAgentSetupCurrentSettingLine"
              : "sshAgentSetupCurrentSetting",
      };
    });
    return {
      rows,
      hasDetails: rows.some((row) => row.showDiff || row.showConflictLine),
    };
  });
}
