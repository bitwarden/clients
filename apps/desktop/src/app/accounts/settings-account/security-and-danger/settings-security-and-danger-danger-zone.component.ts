import { ChangeDetectionStrategy, Component, computed, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import { AccountDeletionDialogService } from "@bitwarden/angular/auth/account-deletion";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import {
  AsyncActionsModule,
  ButtonModule,
  DialogService,
  SegmentedCardComponent,
  TypographyModule,
} from "@bitwarden/components";
import { I18nPipe } from "@bitwarden/ui-common";

import { DeauthorizeSessionsDialogComponent } from "./deauthorize-sessions-dialog.component";
import { PurgeVaultDialogComponent } from "./purge-vault-dialog.component";

/**
 * "Danger zone" card on the account Security settings page: deauthorize sessions, purge vault
 * and delete account. Purge and delete are hidden for accounts claimed by an organization,
 * matching the web vault.
 */
@Component({
  selector: "app-settings-security-and-danger-danger-zone",
  templateUrl: "settings-security-and-danger-danger-zone.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AsyncActionsModule, ButtonModule, SegmentedCardComponent, TypographyModule, I18nPipe],
})
export class SettingsSecurityAndDangerDangerZoneComponent {
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);
  private readonly dialogService = inject(DialogService);
  private readonly accountDeletionDialogService = inject(AccountDeletionDialogService);

  /** Starts as claimed so destructive rows never flash in before organizations load. */
  private readonly claimedByOrganization = toSignal(
    this.accountService.activeAccount$.pipe(
      switchMap((account) =>
        account == null
          ? of(true)
          : this.organizationService
              .organizations$(account.id)
              .pipe(map((orgs) => orgs.some((o) => o.userIsClaimedByOrganization === true))),
      ),
    ),
    { initialValue: true },
  );

  protected readonly showPurgeVault = computed(() => !this.claimedByOrganization());
  protected readonly showDeleteAccount = computed(() => !this.claimedByOrganization());

  /** The deauthorize sessions row is always shown, so the card always has content. */
  readonly available = computed(() => true);

  protected openDeauthorizeSessions(): void {
    DeauthorizeSessionsDialogComponent.open(this.dialogService);
  }

  protected openPurgeVault(): void {
    PurgeVaultDialogComponent.open(this.dialogService);
  }

  protected readonly deleteAccount = async (): Promise<void> => {
    await this.accountDeletionDialogService.openDeleteAccountFlow({ simplified: true });
  };
}
