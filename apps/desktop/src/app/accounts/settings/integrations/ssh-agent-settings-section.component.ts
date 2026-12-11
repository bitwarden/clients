import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnInit,
  inject,
  signal,
} from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { combineLatest, firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import {
  FormFieldModule,
  Option,
  SegmentedCardComponent,
  SelectModule,
  SwitchComponent,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { SshAgentPromptType } from "../../../../autofill/models/ssh-agent-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchStateComponent } from "../shared/settings-switch-state.component";

/** The SSH agent card: turn the agent on, and when it asks before using a key. */
@Component({
  selector: "app-ssh-agent-settings-section",
  templateUrl: "ssh-agent-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormFieldModule,
    I18nPipe,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SelectModule,
    SettingsSelectRowComponent,
    SettingsSwitchStateComponent,
    SwitchComponent,
  ],
})
export class SshAgentSettingsSectionComponent implements OnInit {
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
  protected readonly formValue = signal(this.form.value);

  constructor() {
    this.form.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((value) => this.formValue.set(value));
  }

  async ngOnInit() {
    const values = await firstValueFrom(
      combineLatest({
        enableSshAgent: this.desktopSettingsService.sshAgentEnabled$,
        sshAgentPromptBehavior: this.desktopSettingsService.sshAgentPromptBehavior$,
      }),
    );
    this.form.setValue(values, { emitEvent: false });
    this.formValue.set(this.form.value);

    this.form.controls.sshAgentPromptBehavior.valueChanges
      .pipe(
        concatMap((value) => this.desktopSettingsService.setSshAgentPromptBehavior(value)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    this.desktopSettingsService.sshAgentEnabled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enabled) => {
        if (this.form.controls.enableSshAgent.value !== enabled) {
          this.form.controls.enableSshAgent.setValue(enabled);
        }
      });
  }

  protected async saveSshAgent() {
    await this.desktopSettingsService.setSshAgentEnabled(this.form.controls.enableSshAgent.value);
  }
}
