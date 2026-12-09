import { ChangeDetectionStrategy, Component, output } from "@angular/core";

import { NoResults } from "@bitwarden/assets/svg";
import {
  BitwardenIcon,
  ButtonModule,
  CardComponent,
  IconTileComponent,
  ItemModule,
  StatusLockupComponent,
  SvgComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/** Starter templates on the empty state; the parent maps each key to a create-form prefill. */
export type TargetSystemTemplateKey =
  "manual" | "entra" | "active-directory" | "database" | "host-local-admin" | "custom-script";

type TargetSystemTemplate = {
  key: TargetSystemTemplateKey;
  icon: BitwardenIcon;
  titleKey: string;
  summaryKey: string;
};

const TEMPLATES: TargetSystemTemplate[] = [
  {
    key: "manual",
    icon: "bwi-pencil-square",
    titleKey: "pamTargetSystemMethodManual",
    summaryKey: "pamTargetSystemTemplateManualSummary",
  },
  {
    key: "entra",
    icon: "bwi-globe",
    titleKey: "pamTargetSystemTypeEntra",
    summaryKey: "pamTargetSystemTemplateEntraSummary",
  },
  {
    key: "active-directory",
    icon: "bwi-business",
    titleKey: "pamTargetSystemTypeActiveDirectory",
    summaryKey: "pamTargetSystemTemplateActiveDirectorySummary",
  },
  {
    key: "database",
    icon: "bwi-list-alt",
    titleKey: "pamTargetSystemTypeDatabase",
    summaryKey: "pamTargetSystemTemplateDatabaseSummary",
  },
  {
    key: "host-local-admin",
    icon: "bwi-desktop-user",
    titleKey: "pamTargetSystemTypeHostLocalAdmin",
    summaryKey: "pamTargetSystemTemplateHostLocalAdminSummary",
  },
  {
    key: "custom-script",
    icon: "bwi-terminal",
    titleKey: "pamTargetSystemTypeCustomScript",
    summaryKey: "pamTargetSystemTemplateCustomScriptSummaryConnector",
  },
];

/**
 * The target systems tab's empty state: a create prompt plus starter templates. The parent
 * navigates on {@link create} and {@link useTemplate}.
 */
@Component({
  selector: "pam-target-systems-empty-state",
  templateUrl: "./target-systems-empty-state.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TypographyModule,
    ButtonModule,
    CardComponent,
    IconTileComponent,
    ItemModule,
    StatusLockupComponent,
    SvgComponent,
    I18nPipe,
  ],
  host: {
    class: "tw-block",
  },
})
export class TargetSystemsEmptyStateComponent {
  readonly create = output<void>();
  readonly useTemplate = output<TargetSystemTemplateKey>();

  protected readonly templates = TEMPLATES;
  protected readonly noItemsIcon = NoResults;
}
