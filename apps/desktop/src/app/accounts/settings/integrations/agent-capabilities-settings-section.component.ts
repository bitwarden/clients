import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { FormBuilder, ReactiveFormsModule } from "@angular/forms";
import { firstValueFrom } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { SegmentedCardComponent, TypographyModule } from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import {
  AgentCapabilityTier,
  DEFAULT_AGENT_CAPABILITIES,
} from "../../../../autofill/models/agent-access-setting";
import { DesktopSettingsService } from "../../../../platform/services/desktop-settings.service";
import { SettingDeclaration } from "../definitions/setting-definition";
import { SettingsSwitchRowComponent } from "../shared/settings-switch-row.component";

export const AGENT_CAPABILITIES_SETTINGS = {
  read: {
    id: "agentCapabilityRead",
    labelKey: "agentCapabilityRead",
    descriptionKey: "agentCapabilityReadDesc",
    keywords: ["settingsSearchKeywordsAgentReadVfo1"],
  },
  write: {
    id: "agentCapabilityWrite",
    labelKey: "agentCapabilityWrite",
    descriptionKey: "agentCapabilityWriteDesc",
    keywords: ["settingsSearchKeywordsAgentWriteVfo1"],
  },
  delete: {
    id: "agentCapabilityDelete",
    labelKey: "agentCapabilityDelete",
    descriptionKey: "agentCapabilityDeleteDesc",
    keywords: ["settingsSearchKeywordsAgentDeleteVfo1"],
  },
  sends: {
    id: "agentCapabilitySends",
    labelKey: "agentCapabilitySends",
    descriptionKey: "agentCapabilitySendsDesc",
    keywords: ["settingsSearchKeywordsAgentSendsVfo1"],
  },
} satisfies Record<AgentCapabilityTier, SettingDeclaration>;

/** What agents can do: one switch per capability, under a line that explains what is always allowed. */
@Component({
  selector: "app-agent-capabilities-settings-section",
  templateUrl: "agent-capabilities-settings-section.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    I18nPipe,
    ReactiveFormsModule,
    SegmentedCardComponent,
    SettingsSwitchRowComponent,
    TypographyModule,
  ],
})
export class AgentCapabilitiesSettingsSectionComponent implements OnInit {
  private readonly desktopSettingsService = inject(DesktopSettingsService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly formBuilder = inject(FormBuilder);
  private readonly logService = inject(LogService);

  protected readonly capabilities = Object.values(AgentCapabilityTier).map((tier) => ({
    tier,
    setting: AGENT_CAPABILITIES_SETTINGS[tier],
  }));

  protected readonly form = this.formBuilder.nonNullable.group(DEFAULT_AGENT_CAPABILITIES);

  constructor() {
    // The switches stay off-limits until the stored values are in, so a click cannot be
    // overwritten by them and the form never shows defaults as if they were stored.
    this.form.disable({ emitEvent: false });
  }

  async ngOnInit() {
    this.form.setValue(await firstValueFrom(this.desktopSettingsService.agentAccessCapabilities$), {
      emitEvent: false,
    });
    this.form.enable({ emitEvent: false });

    // Follows the stored setting, which can also change outside this page.
    this.desktopSettingsService.agentAccessCapabilities$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((capabilities) => this.form.setValue(capabilities, { emitEvent: false }));
  }

  protected async saveCapability(tier: AgentCapabilityTier, enabled: boolean) {
    try {
      await this.desktopSettingsService.setAgentAccessCapability(tier, enabled);
    } catch (e: unknown) {
      this.logService.error("Could not save the agent capability setting", e);
    }
  }
}
