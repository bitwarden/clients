import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSelectComponent } from "../shared/settings-select.component";
import { SettingsSwitchComponent } from "../shared/settings-switch.component";

export const SSH_AGENT_SETTINGS = {
  enableSshAgent: {
    id: "enableSshAgent",
    labelKey: "enableSshAgent",
    descriptionKey: "enableSshAgentDesc",
  },
  sshAgentPromptBehavior: {
    id: "sshAgentPromptBehavior",
    labelKey: "sshAgentPromptBehaviorVfo1",
    descriptionKey: "sshAgentPromptBehaviorDesc",
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The SSH agent section: turn the agent on, and when it asks before using a key. The section's
 * setup shows the prompt behavior while the stored setting has the agent on.
 */
@Component({
  selector: "app-ssh-agent-settings-section",
  templateUrl: "ssh-agent-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSelectComponent, SettingsSwitchComponent],
})
export class SshAgentSettingsSectionComponent implements OnInit {
  protected readonly settings = SSH_AGENT_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);

  protected readonly sshAgentPromptBehaviorOptions: Option<SshAgentPromptType>[] = [
    {
      label: this.i18nService.t("sshAgentPromptBehaviorAlwaysVfo1"),
      value: SshAgentPromptType.Always,
    },
    { label: this.i18nService.t("sshAgentPromptBehaviorNever"), value: SshAgentPromptType.Never },
    {
      label: this.i18nService.t("sshAgentPromptBehaviorRememberUntilLockVfo1"),
      value: SshAgentPromptType.RememberUntilLock,
    },
  ];

  protected readonly form = this.formBuilder.nonNullable.group({
    enableSshAgent: false,
    sshAgentPromptBehavior: SshAgentPromptType.Always,
  });

  async ngOnInit() {
    this.form.controls.sshAgentPromptBehavior.setValue(
      await firstValueFrom(this.desktopSettingsService.sshAgentPromptBehavior$),
      { emitEvent: false },
    );
    this.form.controls.sshAgentPromptBehavior.valueChanges
      .pipe(
        concatMap((value) => this.desktopSettingsService.setSshAgentPromptBehavior(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    // Follows the stored setting, which can also change outside this page.
    this.desktopSettingsService.sshAgentEnabled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enabled) =>
        this.form.controls.enableSshAgent.setValue(enabled, { emitEvent: false }),
      );

    this.form.controls.enableSshAgent.valueChanges
      .pipe(
        concatMap((enabled) => this.desktopSettingsService.setSshAgentEnabled(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
