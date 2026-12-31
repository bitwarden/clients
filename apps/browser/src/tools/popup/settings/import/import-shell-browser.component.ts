import { ChangeDetectionStrategy, Component, DestroyRef, inject } from "@angular/core";
import { RouterOutlet } from "@angular/router";
import { firstValueFrom } from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { BitwardenLogo } from "@bitwarden/assets/svg";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { VaultTimeoutSettingsService } from "@bitwarden/common/key-management/vault-timeout";
import { UserId } from "@bitwarden/common/types/guid";
import { SvgModule, TypographyModule } from "@bitwarden/components";
import {
  ImportOutcomePresenter,
  ImportShellProgressComponent,
  importShellProviders,
} from "@bitwarden/importer-ui";
import { I18nPipe, safeProvider } from "@bitwarden/ui-common";

import BrowserPopupUtils from "../../../../platform/browser/browser-popup-utils";
import { PopupPageComponent } from "../../../../platform/popup/layout/popup-page.component";
import { VaultTimeoutNoticeService } from "../../../services/vault-timeout-notice.service";

import { BrowserImportOutcomePresenter } from "./browser-import-outcome-presenter";
import { ImportFilePickerExemption } from "./import-file-picker-exemption";

@Component({
  templateUrl: "import-shell-browser.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    PopupPageComponent,
    SvgModule,
    TypographyModule,
    I18nPipe,
    ImportShellProgressComponent,
    RouterOutlet,
  ],
  providers: [
    ...importShellProviders(CollectionService),
    // After the shell defaults, so it replaces the dialog presenter.
    safeProvider({
      provide: ImportOutcomePresenter,
      useClass: BrowserImportOutcomePresenter,
      deps: [],
    }),
  ],
})
export class ImportShellBrowserComponent {
  protected readonly logo = BitwardenLogo;

  constructor() {
    if (!BrowserPopupUtils.inExtensionTab(window)) {
      return;
    }

    const vaultTimeoutNotice = inject(VaultTimeoutNoticeService);
    const accountService = inject(AccountService);
    const vaultTimeoutSettingsService = inject(VaultTimeoutSettingsService);

    // Lets the background tell this user, and only this user, that a timeout ended their import.
    let userId: UserId | null = null;
    let destroyed = false;
    let stopWatchingFilePicker: (() => void) | undefined;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      stopWatchingFilePicker?.();
      if (userId != null) {
        void vaultTimeoutNotice.importClosed(userId).catch((): void => undefined);
      }
    });

    firstValueFrom(getOptionalUserId(accountService.activeAccount$))
      .then(async (activeUserId) => {
        if (activeUserId != null && !destroyed) {
          userId = activeUserId;
          stopWatchingFilePicker = new ImportFilePickerExemption(
            vaultTimeoutSettingsService,
            activeUserId,
          ).watch(document, window);
          await vaultTimeoutNotice.importOpened(activeUserId);
        }
      })
      .catch((): void => undefined);
  }
}
