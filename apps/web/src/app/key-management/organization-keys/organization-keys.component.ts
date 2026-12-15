import { AsyncPipe } from "@angular/common";
import { ChangeDetectionStrategy, Component, inject } from "@angular/core";
import { ActivatedRoute } from "@angular/router";
import { map, switchMap } from "rxjs";

import { OrganizationId } from "@bitwarden/common/types/guid";
import { KeysInfoService, KeyTablesComponent } from "@bitwarden/key-management-ui";

/**
 * Lists the organization's keys with their algorithm and key ID.
 */
@Component({
  templateUrl: "organization-keys.component.html",
  imports: [AsyncPipe, KeyTablesComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OrganizationKeysComponent {
  private readonly keysInfoService = inject(KeysInfoService);

  protected readonly organizationKeys$ = inject(ActivatedRoute).params.pipe(
    map((params) => params["organizationId"] as OrganizationId),
    switchMap((organizationId) => this.keysInfoService.organizationKeys$(organizationId)),
  );
}
