import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { firstValueFrom } from "rxjs";

import { ApiKeyComponent, ApiKeyDialogData } from "@bitwarden/angular/auth/profile";
import { ApiService } from "@bitwarden/common/abstractions/api.service";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import {
  ButtonModule,
  DialogService,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

/**
 * "API key" card on the account settings page. Viewing and rotating both go through the shared
 * API key dialog, which re-verifies the user before the key is shown or rotated.
 */
@Component({
  selector: "app-settings-profile-api-key",
  templateUrl: "settings-profile-api-key.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ButtonModule, SegmentedCardComponent, TypographyModule, I18nPipe],
})
export class SettingsProfileApiKeyComponent {
  private readonly accountService = inject(AccountService);
  private readonly apiService = inject(ApiService);
  private readonly dialogService = inject(DialogService);

  private readonly account = toSignal(this.accountService.activeAccount$, { initialValue: null });

  /** Every signed-in user has a personal API key, so the card is shown whenever an account is active. */
  readonly available = computed(() => this.account() != null);

  protected async viewApiKey(): Promise<void> {
    await this.openDialog({
      postKey: this.apiService.postUserApiKey.bind(this.apiService),
      apiKeyTitle: "viewApiKey",
      apiKeyDescription: "userApiKeyDesc",
    });
  }

  /**
   * Rotation invalidates the current key. The dialog states that consequence and requires
   * verification before the rotate action runs, so it doubles as the confirmation step.
   */
  protected async rotateApiKey(): Promise<void> {
    await this.openDialog({
      isRotation: true,
      postKey: this.apiService.postUserRotateApiKey.bind(this.apiService),
      apiKeyTitle: "rotateApiKey",
      apiKeyDescription: "apiKeyRotateDesc",
    });
  }

  private async openDialog(
    options: Pick<ApiKeyDialogData, "postKey" | "apiKeyTitle" | "apiKeyDescription" | "isRotation">,
  ): Promise<void> {
    const entityId = await firstValueFrom(getUserId(this.accountService.activeAccount$));

    ApiKeyComponent.open(this.dialogService, {
      data: {
        keyType: "user",
        entityId,
        scope: "api",
        grantType: "client_credentials",
        apiKeyWarning: "userApiKeyWarning",
        simplified: true,
        ...options,
      },
    });
  }
}
