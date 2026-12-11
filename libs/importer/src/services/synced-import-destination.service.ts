import { defer, from, Observable, shareReplay, switchMap } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";

import { ImportDestinations } from "../models/import-destination";
import { ImportResult } from "../models/import-result";

import { ImportDestinationServiceAbstraction } from "./import-destination.service.abstraction";

/** Syncs before the first emission, so orgs, collections and policies changed elsewhere are not
 *  offered stale. A failed sync falls back to the local data. */
export class SyncedImportDestinationService implements ImportDestinationServiceAbstraction {
  constructor(
    readonly inner: ImportDestinationServiceAbstraction,
    private syncService: SyncService,
    private logService: LogService,
  ) {}

  readonly destinations$: Observable<ImportDestinations> = defer(() =>
    from(this.refresh()).pipe(switchMap(() => this.inner.destinations$)),
  ).pipe(shareReplay({ bufferSize: 1, refCount: true }));

  hasUnassignedItems(result: ImportResult, organizationId?: OrganizationId): Promise<boolean> {
    return this.inner.hasUnassignedItems(result, organizationId);
  }

  private async refresh(): Promise<void> {
    try {
      if (!(await this.syncService.fullSync(true))) {
        this.logService.warning("Import destinations: sync did not complete, using local data");
      }
    } catch {
      this.logService.warning("Import destinations: sync failed, using local data");
    }
  }
}
