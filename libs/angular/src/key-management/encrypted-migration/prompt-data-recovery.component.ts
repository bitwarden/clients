import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { Router } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { LockIcon } from "@bitwarden/assets/svg";
import { ClientType } from "@bitwarden/client-type";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { PlatformUtilsService } from "@bitwarden/common/platform/abstractions/platform-utils.service";
import {
  AsyncActionsModule,
  ButtonModule,
  CalloutModule,
  DialogModule,
  DialogRef,
  DialogService,
  LinkModule,
  SvgModule,
  TypographyModule,
} from "@bitwarden/components";

import { JslibModule } from "../../jslib.module";

const DATA_RECOVERY_HELP_URL = "https://bitwarden.com/help/attachments/#fixing-old-attachments";
const DATA_RECOVERY_ROUTE = "/settings/data-recovery";

/**
 * Tells the user that the encryption settings cannot be updated until vault data is repaired,
 * and sends the user to the data recovery tool in the web app.
 */
@Component({
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: "prompt-data-recovery.component.html",
  imports: [
    AsyncActionsModule,
    ButtonModule,
    CalloutModule,
    DialogModule,
    JslibModule,
    LinkModule,
    SvgModule,
    TypographyModule,
  ],
})
export class PromptDataRecoveryComponent {
  private readonly dialogRef = inject<DialogRef<void>>(DialogRef);
  private readonly platformUtilsService = inject(PlatformUtilsService);
  private readonly environmentService = inject(EnvironmentService);
  private readonly router = inject(Router);

  protected readonly LockIcon = LockIcon;
  protected readonly DATA_RECOVERY_HELP_URL = DATA_RECOVERY_HELP_URL;
  protected readonly isWeb = this.platformUtilsService.getClientType() === ClientType.Web;

  static open(dialogService: DialogService): DialogRef<void> {
    return dialogService.open<void>(PromptDataRecoveryComponent);
  }

  protected readonly primaryAction = async (): Promise<void> => {
    if (this.isWeb) {
      await this.router.navigate([DATA_RECOVERY_ROUTE]);
    } else {
      const env = await firstValueFrom(this.environmentService.environment$);
      this.platformUtilsService.launchUri(`${env.getWebVaultUrl()}/#${DATA_RECOVERY_ROUTE}`);
    }
    await this.dialogRef.close();
  };
}
