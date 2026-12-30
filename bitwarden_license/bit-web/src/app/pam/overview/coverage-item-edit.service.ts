import { Injectable, Injector, inject } from "@angular/core";
import { lastValueFrom } from "rxjs";

import { CipherId } from "@bitwarden/common/types/guid";
import { CipherRepromptType } from "@bitwarden/common/vault/enums/cipher-reprompt-type";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { DialogService } from "@bitwarden/components";
import { PasswordRepromptService, VaultItemDialogComponent } from "@bitwarden/vault";
import { AdminConsoleCipherFormConfigService } from "@bitwarden/web-vault/app/vault/org-vault/services/admin-console-cipher-form-config.service";

/**
 * Called on each save, while the dialog stays open. `controlled` is whether the saved item is still
 * in at least one controlled shared folder: one the gap listed as controlled, or one the form knows
 * has an enabled access rule.
 */
export type CoverageItemSaved = (controlled: boolean) => void;

/**
 * Opens a Coverage gap item in the Admin Console's edit dialog, the one the organization vault and
 * the organization reports use, with Delete hidden and the form's own "Item saved" toast off: the
 * page reports each save in one message of its own. Provide it on the page component, with
 * `AdminConsoleCipherFormConfigService` and `RoutedVaultFilterService`: the form config reads the
 * organization off the route, and a route-level provider would only see the root route.
 */
@Injectable()
export class CoverageItemEditService {
  /**
   * Resolved on the first edit, not up front, so the page renders without the vault services the
   * form config pulls in (stories and specs provide none of them).
   */
  private readonly injector = inject(Injector);

  /**
   * Resolves once the dialog closes, or at once when the password re-prompt is declined.
   *
   * @param gatedFolderIds The folders the gap listed as controlled. They include folders the viewer
   * cannot see, which the form keeps on the item but holds no access rule flag for.
   * @param saved Called on each save.
   */
  async edit(
    cipher: CipherView,
    gatedFolderIds: string[],
    saved: CoverageItemSaved,
  ): Promise<void> {
    if (
      cipher.reprompt !== CipherRepromptType.None &&
      !(await this.injector.get(PasswordRepromptService).showPasswordPrompt())
    ) {
      return;
    }
    const formConfig = {
      ...(await this.injector
        .get(AdminConsoleCipherFormConfigService)
        .buildConfig("edit", cipher.id as CipherId, cipher.type)),
      // The design shows the item's vault, read-only, under its name.
      showVaultInAdminConsole: true as const,
      hideSaveToast: true as const,
    };
    const gated = new Set([
      ...gatedFolderIds,
      ...formConfig.collections.filter((c) => c.hasEnabledAccessRule).map((c) => c.id),
    ]);
    const dialog = VaultItemDialogComponent.open(this.injector.get(DialogService), {
      mode: "form",
      formConfig,
      isAdminConsoleAction: true,
      hideDelete: true,
      cipherSaved: (view) => saved((view.collectionIds ?? []).some((id) => gated.has(id))),
    });
    await lastValueFrom(dialog.closed);
  }
}
