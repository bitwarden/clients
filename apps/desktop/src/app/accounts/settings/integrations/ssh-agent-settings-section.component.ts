import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Option } from "@bitwarden/components";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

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
    setup: () => ({
      visible: toSignal(inject(DesktopSettingsService).sshAgentEnabled$, { initialValue: false }),
    }),
  },
} satisfies Record<string, SettingDeclaration>;

/** The SSH agent card: turn the agent on, and when it asks before using a key. */
@Component({
  selector: "app-ssh-agent-settings-section",
  templateUrl: "ssh-agent-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [SettingsSelectRowComponent, SettingsSwitchRowComponent],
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
  /** The stored setting, which can also change outside this page. */
  protected readonly sshAgentEnabled = signal(false);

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

    this.desktopSettingsService.sshAgentEnabled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enabled) => {
        this.sshAgentEnabled.set(enabled);
        this.form.controls.enableSshAgent.setValue(enabled, { emitEvent: false });
      });
    this.form.controls.enableSshAgent.valueChanges
      .pipe(
        concatMap((enabled) => this.desktopSettingsService.setSshAgentEnabled(enabled)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();
  }
}
