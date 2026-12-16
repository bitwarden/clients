import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed, toSignal } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";
import { concatMap } from "rxjs/operators";

import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { ButtonModule, DialogService, Option, SegmentedCardComponent } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { ConnectAgentDialogComponent } from "../../../../autofill/components/connect-agent-dialog/connect-agent-dialog.component";
import { AgentAccessPromptType } from "../../../../autofill/models/agent-access-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsRowComponent } from "../shared/settings-row.component";
import { SettingsSelectRowComponent } from "../shared/settings-select-row.component";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const AGENT_ACCESS_SETTINGS = {
  enableAgentAccess: {
    id: "enableAgentAccess",
    labelKey: "allowAgentAccess",
    descriptionKey: "allowAgentAccessDesc",
    // The capability settings are hidden while this is off, so their terms are searchable here.
    keywords: [
      "settingsSearchKeywordsAgentAccessVfo1",
      "settingsSearchKeywordsAgentCapabilitiesVfo1",
    ],
  },
  connectAgent: {
    id: "agentAccessConnect",
    labelKey: "agentAccessConnectAgent",
    descriptionKey: "agentAccessConnectAgentDesc",
    keywords: ["settingsSearchKeywordsAgentConnectVfo1"],
  },
  promptBehavior: {
    id: "agentAccessPromptBehavior",
    labelKey: "agentAccessPromptBehavior",
    descriptionKey: "agentAccessPromptBehaviorDesc",
    keywords: ["settingsSearchKeywordsAgentApprovalVfo1"],
  },
} satisfies Record<string, SettingDeclaration>;

/**
 * The Agent access card: turn agent access on, connect an agent, and choose when requests ask for
 * approval.
 */
@Component({
  selector: "app-agent-access-settings-section",
  templateUrl: "agent-access-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ButtonModule,
    I18nPipe,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SettingsRowComponent,
    SettingsSelectRowComponent,
    SettingsSwitchRowComponent,
  ],
})
export class AgentAccessSettingsSectionComponent implements OnInit {
  protected readonly settings = AGENT_ACCESS_SETTINGS;

  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly dialogService = inject(DialogService);
  private readonly formBuilder = inject(FormBuilder);
  private readonly i18nService = inject(I18nService);
  private readonly logService = inject(LogService);

  protected readonly promptBehaviorOptions: Option<AgentAccessPromptType>[] = [
    {
      label: this.i18nService.t("agentAccessPromptBehaviorAlways"),
      value: AgentAccessPromptType.Always,
    },
    {
      label: this.i18nService.t("agentAccessPromptBehaviorRememberUntilLock"),
      value: AgentAccessPromptType.RememberUntilLock,
    },
  ];

  protected readonly form = this.formBuilder.nonNullable.group({
    enableAgentAccess: false,
    agentAccessPromptBehavior: this.formBuilder.nonNullable.control<AgentAccessPromptType>(
      AgentAccessPromptType.Always,
    ),
  });
  protected readonly formValue = toSignal(this.form.valueChanges, {
    initialValue: this.form.value,
  });

  constructor() {
    // The switches stay off-limits until the stored values are in, so a click cannot be
    // overwritten by them and the form never shows defaults as if they were stored.
    this.form.disable({ emitEvent: false });
  }

  async ngOnInit() {
    const [enabled, promptBehavior] = await Promise.all([
      firstValueFrom(this.desktopSettingsService.agentAccessEnabled$),
      firstValueFrom(this.desktopSettingsService.agentAccessPromptBehavior$),
    ]);
    this.form.setValue(
      { enableAgentAccess: enabled, agentAccessPromptBehavior: promptBehavior },
      { emitEvent: false },
    );
    this.form.enable({ emitEvent: false });
    // Refreshes `formValue`, which the template reads, without emitting from a control.
    this.form.updateValueAndValidity();

    this.form.controls.agentAccessPromptBehavior.valueChanges
      .pipe(
        concatMap(async (value) => {
          try {
            await this.desktopSettingsService.setAgentAccessPromptBehavior(value);
          } catch (e: unknown) {
            this.logService.error("Could not save the agent access prompt behavior", e);
          }
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe();

    // Follows the stored setting, which can also change outside this page.
    this.desktopSettingsService.agentAccessEnabled$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => this.form.controls.enableAgentAccess.setValue(value));
  }

  protected async saveEnabled(enabled: boolean) {
    try {
      await this.desktopSettingsService.setAgentAccessEnabled(enabled);
    } catch (e: unknown) {
      this.logService.error("Could not save the agent access setting", e);
    }
  }

  protected openConnectDialog() {
    ConnectAgentDialogComponent.open(this.dialogService);
  }
}
