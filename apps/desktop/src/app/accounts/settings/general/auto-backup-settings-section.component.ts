import { ChangeDetectionStrategy, Component } from "@angular/core";

import { AutoBackupSettingsComponent } from "@bitwarden/vault-export-ui";

import { SettingDeclaration } from "../definitions/setting-definition";

export const AUTO_BACKUP_SETTINGS = {
  autoBackupEnabled: {
    id: "autoBackupEnabled",
    labelKey: "exportVault",
  },
} satisfies Record<string, SettingDeclaration>;

@Component({
  selector: "app-auto-backup-settings-section",
  template: `<tools-auto-backup-settings [canPickFolder]="true"></tools-auto-backup-settings>`,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AutoBackupSettingsComponent],
})
export class AutoBackupSettingsSectionComponent {}
