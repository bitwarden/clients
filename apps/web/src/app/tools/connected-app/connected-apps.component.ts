import { Component } from "@angular/core";
import { Observable, firstValueFrom } from "rxjs";

import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { ConnectedAppView } from "@bitwarden/common/tools/connected-app/models/view/connected-app.view";
import { ConnectedAppService } from "@bitwarden/common/tools/connected-app/services/connected-app.service.abstraction";
import {
  DialogService,
  IconTileComponent,
  ItemModule,
  SkeletonComponent,
  SkeletonGroupComponent,
  SkeletonTextComponent,
  StatusLockupComponent,
  ToastService,
} from "@bitwarden/components";

import { HeaderModule } from "../../layouts/header/header.module";
import { SharedModule } from "../../shared";

/**
 * Settings page listing the user's "Login with Bitwarden" agent connections with a revoke action.
 * Revoking deletes the connection server-side (which pushes to the user's other clients) and from
 * local state; the bot's short-lived token then expires on its own (no refresh).
 */
// FIXME(https://bitwarden.atlassian.net/browse/CL-764): Migrate to OnPush
// eslint-disable-next-line @angular-eslint/prefer-on-push-component-change-detection
@Component({
  imports: [
    SharedModule,
    HeaderModule,
    ItemModule,
    IconTileComponent,
    SkeletonComponent,
    SkeletonGroupComponent,
    SkeletonTextComponent,
    StatusLockupComponent,
  ],
  templateUrl: "connected-apps.component.html",
})
export class ConnectedAppsComponent {
  protected connections$: Observable<ConnectedAppView[]> =
    this.connectedAppService.connectedAppViews$;

  constructor(
    private connectedAppService: ConnectedAppService,
    private accountService: AccountService,
    private dialogService: DialogService,
    private i18nService: I18nService,
    private toastService: ToastService,
  ) {}

  async revoke(connection: ConnectedAppView): Promise<void> {
    const confirmed = await this.dialogService.openSimpleDialog({
      title: { key: "loginWithBitwardenDisconnectTitle" },
      content: { key: "loginWithBitwardenDisconnectConfirm", placeholders: [connection.name] },
      type: "danger",
      acceptButtonText: { key: "loginWithBitwardenDisconnect" },
    });
    if (!confirmed) {
      return;
    }

    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    await this.connectedAppService.revoke(connection.id, userId);
    this.toastService.showToast({
      variant: "success",
      message: this.i18nService.t("loginWithBitwardenRevoked"),
    });
  }
}
