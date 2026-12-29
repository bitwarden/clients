import { CommonModule } from "@angular/common";
import { ChangeDetectionStrategy, Component } from "@angular/core";

import { I18nPipe } from "@bitwarden/ui-common";
import { AutoBackupSettingsComponent } from "@bitwarden/vault-export-ui";

import { PopOutComponent } from "../../../../platform/popup/components/pop-out.component";
import { PopupBackBrowserDirective } from "../../../../platform/popup/layout/popup-back.directive";
import { PopupHeaderComponent } from "../../../../platform/popup/layout/popup-header.component";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";

@Component({
  templateUrl: "auto-backup-browser.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    I18nPipe,
    AutoBackupSettingsComponent,
    PopupPageComponent,
    PopupHeaderComponent,
    PopOutComponent,
    PopupBackBrowserDirective,
  ],
})
export class AutoBackupBrowserComponent {}
