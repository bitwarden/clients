import { mock } from "jest-mock-extended";
import { defer, firstValueFrom, Subject } from "rxjs";

import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { OrganizationId } from "@bitwarden/common/types/guid";
import { SyncService } from "@bitwarden/common/vault/abstractions/sync/sync.service.abstraction";

import { ImportDestinations } from "../models/import-destination";
import { ImportResult } from "../models/import-result";

import { ImportDestinationServiceAbstraction } from "./import-destination.service.abstraction";
import { SyncedImportDestinationService } from "./synced-import-destination.service";

describe("SyncedImportDestinationService", () => {
  const destinations: ImportDestinations = { options: [], hasStep: false };

  let events: string[];
  let source: Subject<ImportDestinations>;
  let inner: ImportDestinationServiceAbstraction;
  let syncService: ReturnType<typeof mock<SyncService>>;
  let logService: ReturnType<typeof mock<LogService>>;
  let service: SyncedImportDestinationService;

  beforeEach(() => {
    events = [];
    source = new Subject<ImportDestinations>();
    inner = Object.assign(mock<ImportDestinationServiceAbstraction>(), {
      destinations$: defer(() => {
        events.push("inner subscribed");
        return source;
      }),
    });
    syncService = mock<SyncService>();
    syncService.fullSync.mockImplementation(async () => {
      events.push("sync");
      return true;
    });
    logService = mock<LogService>();
    service = new SyncedImportDestinationService(inner, syncService, logService);
  });

  it("forces a sync and only then reads the local data", async () => {
    const first = firstValueFrom(service.destinations$);
    await Promise.resolve();
    await Promise.resolve();
    source.next(destinations);

    await expect(first).resolves.toBe(destinations);
    expect(syncService.fullSync).toHaveBeenCalledWith(true);
    expect(events).toEqual(["sync", "inner subscribed"]);
  });

  it("emits nothing until the sync has finished", async () => {
    let finish: (value: boolean) => void = () => undefined;
    syncService.fullSync.mockReturnValue(new Promise<boolean>((resolve) => (finish = resolve)));
    const emitted: ImportDestinations[] = [];
    const subscription = service.destinations$.subscribe((value) => emitted.push(value));

    source.next(destinations);
    await Promise.resolve();
    expect(emitted).toEqual([]);

    finish(true);
    await new Promise((resolve) => setTimeout(resolve));
    source.next(destinations);
    expect(emitted).toEqual([destinations]);
    subscription.unsubscribe();
  });

  it("syncs once for subscribers that overlap", async () => {
    const a = service.destinations$.subscribe();
    const b = service.destinations$.subscribe();
    await new Promise((resolve) => setTimeout(resolve));

    expect(syncService.fullSync).toHaveBeenCalledTimes(1);
    a.unsubscribe();
    b.unsubscribe();
  });

  it("falls back to the local data and logs when the sync does not complete", async () => {
    syncService.fullSync.mockResolvedValue(false);
    const first = firstValueFrom(service.destinations$);
    await new Promise((resolve) => setTimeout(resolve));
    source.next(destinations);

    await expect(first).resolves.toBe(destinations);
    expect(logService.warning).toHaveBeenCalledTimes(1);
  });

  it("falls back to the local data and logs when the sync throws, without logging the error", async () => {
    syncService.fullSync.mockRejectedValue(new Error("secret vault detail"));
    const first = firstValueFrom(service.destinations$);
    await new Promise((resolve) => setTimeout(resolve));
    source.next(destinations);

    await expect(first).resolves.toBe(destinations);
    expect(logService.warning).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logService.warning.mock.calls)).not.toContain("secret vault detail");
  });

  it("passes later changes through", async () => {
    const emitted: ImportDestinations[] = [];
    const subscription = service.destinations$.subscribe((value) => emitted.push(value));
    await new Promise((resolve) => setTimeout(resolve));
    const next: ImportDestinations = { options: [], hasStep: true };

    source.next(destinations);
    source.next(next);

    expect(emitted).toEqual([destinations, next]);
    subscription.unsubscribe();
  });

  it("delegates the unassigned-items check", async () => {
    const result = {} as ImportResult;
    const orgId = "org-1" as OrganizationId;
    (inner.hasUnassignedItems as jest.Mock).mockResolvedValue(true);

    await expect(service.hasUnassignedItems(result, orgId)).resolves.toBe(true);
    expect(inner.hasUnassignedItems).toHaveBeenCalledWith(result, orgId);
  });
});
