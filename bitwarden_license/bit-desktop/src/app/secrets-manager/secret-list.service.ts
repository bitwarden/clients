import { inject, Injectable } from "@angular/core";
import { catchError, defer, map, Observable, of, startWith } from "rxjs";

import { SecretListView, SecretService } from "@bitwarden/bit-sm";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

export type SecretListState =
  { status: "loading" } | { status: "loaded"; secrets: SecretListView[] } | { status: "error" };

/**
 * Loads the secret list of one organization for the read-only desktop view.
 *
 * List entries carry decrypted names and project names only; secret values are never
 * requested here. Nothing is cached: each subscription fetches from the server.
 */
@Injectable()
export class SecretListService {
  private readonly secretService = inject(SecretService);
  private readonly logService = inject(LogService);

  list$(organizationId: OrganizationId): Observable<SecretListState> {
    return this.load(() => this.secretService.getSecrets(organizationId));
  }

  /** The secrets in one project of the organization. */
  listByProject$(organizationId: OrganizationId, projectId: string): Observable<SecretListState> {
    return this.load(() => this.secretService.getSecretsByProject(organizationId, projectId));
  }

  private load(request: () => Promise<SecretListView[]>): Observable<SecretListState> {
    return defer(request).pipe(
      map((secrets): SecretListState => ({ status: "loaded", secrets })),
      catchError(() => {
        // Deliberately omit the error: it may echo server or decrypted content.
        this.logService.error("Failed to load the Secrets Manager secret list.");
        return of<SecretListState>({ status: "error" });
      }),
      startWith<SecretListState>({ status: "loading" }),
    );
  }
}
