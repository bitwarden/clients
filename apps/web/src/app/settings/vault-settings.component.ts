import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { toSignal } from "@angular/core/rxjs-interop";
import { map, of, switchMap } from "rxjs";

import {
  isConfirmedEnabledMemberOrg,
  OrganizationService,
} from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getOptionalUserId } from "@bitwarden/common/auth/services/account.service";
import { BreadcrumbsModule, TypographyModule } from "@bitwarden/components";
import { DefaultItemOwnerSettingsComponent } from "@bitwarden/vault";

import { HeaderModule } from "../layouts/header/header.module";
import { SharedModule } from "../shared";

@Component({
  selector: "app-vault-settings",
  templateUrl: "./vault-settings.component.html",
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    SharedModule,
    HeaderModule,
    BreadcrumbsModule,
    TypographyModule,
    DefaultItemOwnerSettingsComponent,
  ],
})
export class VaultSettingsComponent {
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);

  protected readonly hasOrganizations = toSignal(
    this.accountService.activeAccount$.pipe(
      getOptionalUserId,
      switchMap((userId) =>
        userId
          ? this.organizationService
              .organizations$(userId)
              .pipe(map((orgs) => orgs.some(isConfirmedEnabledMemberOrg)))
          : of(false),
      ),
    ),
    { initialValue: false },
  );
}
