import { inject, Injectable } from "@angular/core";
import { catchError, distinctUntilChanged, map, of, shareReplay, startWith, switchMap } from "rxjs";

import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { AuthService } from "@bitwarden/common/auth/abstractions/auth.service";
import { AuthenticationStatus } from "@bitwarden/common/auth/enums/authentication-status";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";

/**
 * Decides whether the active account may open Secrets Manager in the desktop app.
 *
 * {@link organizations$} emits `null` while the active account is being evaluated, then the
 * enabled organizations that grant the user Secrets Manager access, sorted by name. The list is
 * empty unless the account is unlocked and the feature flag is on. Any error resolves to empty.
 */
@Injectable({ providedIn: "root" })
export class SecretsManagerAccessService {
  private readonly auth = inject(AuthService);
  private readonly config = inject(ConfigService);
  private readonly organizationService = inject(OrganizationService);

  readonly organizations$ = inject(AccountService).activeAccount$.pipe(
    map((account) => account?.id),
    distinctUntilChanged(),
    switchMap((id) => {
      if (!id) {
        return of([]);
      }
      return this.auth.authStatusFor$(id).pipe(
        switchMap((status) =>
          status === AuthenticationStatus.Unlocked
            ? this.config.getFeatureFlag$(FeatureFlag.SmDesktop)
            : of(false),
        ),
        switchMap((enabled) =>
          enabled
            ? this.organizationService.organizations$(id).pipe(map(eligibleOrganizations))
            : of([]),
        ),
        catchError(() => of([])),
        // Clear the previous account's state while the new account is being evaluated.
        startWith(null),
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
  );

  /** `null` while pending, otherwise whether any organization grants access. */
  readonly allowed$ = this.organizations$.pipe(
    map((orgs) => (orgs === null ? null : orgs.length > 0)),
    distinctUntilChanged(),
    shareReplay({ bufferSize: 1, refCount: true }),
  );
}

function eligibleOrganizations(orgs: Organization[]): Organization[] {
  return orgs
    .filter((org) => org.enabled && org.canAccessSecretsManager)
    .sort((a, b) => a.name.localeCompare(b.name));
}
