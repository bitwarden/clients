import { TestBed, fakeAsync, tick } from "@angular/core/testing";
import { mock } from "jest-mock-extended";
import { BehaviorSubject, Subject, of } from "rxjs";

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { AccessEventService, AccessRuleSdkService } from "@bitwarden/bit-pam";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { CollectionAdminView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { OrganizationId } from "@bitwarden/common/types/guid";

import {
  AccessNameResolverService,
  emptyResolvedNames,
} from "../access-requests/access-name-resolver.service";
import { allHiddenSnapshot, gatingGapRows, snapshot } from "../testing/governance-fixtures";

import type { GatingGapRow, NamedRef } from "./governance";
import { GovernanceDataService } from "./governance-data.service";
import { GovernanceService } from "./governance.service";

const ORG_ID = "org-1" as OrganizationId;

/** What the data service returns: the server's shape, every name still `null`. */
const unnamedSnapshot = () => snapshot({ gatingGaps: { count: 2, rows: null } });

const unnamedGaps = (): GatingGapRow[] =>
  gatingGapRows().map((row): GatingGapRow => ({
    ...row,
    cipherName: null,
    gatedCollections: row.gatedCollections.map((c): NamedRef => ({ ...c, name: null })),
    ungatedCollections: row.ungatedCollections.map((c): NamedRef => ({ ...c, name: null })),
    rules: row.rules.map((c): NamedRef => ({ ...c, name: null })),
  }));

describe("GovernanceService", () => {
  let data: ReturnType<typeof mock<GovernanceDataService>>;
  let resolver: ReturnType<typeof mock<AccessNameResolverService>>;
  let rules: ReturnType<typeof mock<AccessRuleSdkService>>;
  let collectionAdmin: ReturnType<typeof mock<CollectionAdminService>>;
  let organizationService: ReturnType<typeof mock<OrganizationService>>;
  let accessChanged$: Subject<void>;
  let service: GovernanceService;

  beforeEach(() => {
    data = mock<GovernanceDataService>();
    data.gatingGaps.mockResolvedValue(null);
    resolver = mock<AccessNameResolverService>();
    resolver.resolveNames.mockResolvedValue(emptyResolvedNames());
    rules = mock<AccessRuleSdkService>();
    rules.listAccessRules.mockResolvedValue([]);
    collectionAdmin = mock<CollectionAdminService>();
    organizationService = mock<OrganizationService>();
    organizationService.organizations$.mockReturnValue(
      of([{ id: ORG_ID, canViewAllCollections: false }] as unknown as Organization[]),
    );
    accessChanged$ = new Subject<void>();
    const events = mock<AccessEventService>();
    events.accessChanged$.mockReturnValue(accessChanged$);

    TestBed.configureTestingModule({
      providers: [
        GovernanceService,
        { provide: GovernanceDataService, useValue: data },
        { provide: AccessNameResolverService, useValue: resolver },
        { provide: AccessRuleSdkService, useValue: rules },
        { provide: CollectionAdminService, useValue: collectionAdmin },
        { provide: OrganizationService, useValue: organizationService },
        { provide: AccountService, useValue: { activeAccount$: new BehaviorSubject({ id: "u" }) } },
        { provide: AccessEventService, useValue: events },
      ],
    });
    service = TestBed.inject(GovernanceService);
  });

  it("starts without a snapshot, then holds the one that was read", async () => {
    data.snapshot.mockResolvedValue(snapshot());
    expect(service.snapshot()).toBeNull();

    await service.load(ORG_ID);

    expect(service.snapshot()).not.toBeNull();
    expect(service.detailLoading()).toBe(false);
  });

  describe("what the item dialog and its icon need", () => {
    const PROD_DB = "5d1c3d57-2a52-4a35-8f52-1d0b4c1e7e20";
    const read = async (view: { edit: boolean } | null) => {
      data.snapshot.mockResolvedValue(unnamedSnapshot());
      data.gatingGaps.mockResolvedValue(unnamedGaps());
      const names = emptyResolvedNames();
      if (view != null) {
        names.cipherNameById.set(PROD_DB, "Prod DB");
        names.cipherById.set(PROD_DB, { id: PROD_DB, type: 1, ...view } as never);
      }
      resolver.resolveNames.mockResolvedValue(names);
      await service.load(ORG_ID);
      return service.snapshot()?.gatingGaps?.rows ?? [];
    };

    it("carries the viewer's own copy, its type, and that they may edit it", async () => {
      const [gap] = await read({ edit: true });
      expect(gap.type).toBe(1);
      expect(gap.iconCipher).toEqual(expect.objectContaining({ id: PROD_DB }));
      expect(gap.canEdit).toBe(true);
    });

    it("offers no edit for an item the viewer can only read", async () => {
      const [gap] = await read({ edit: false });
      expect(gap.canEdit).toBe(false);
    });

    it("lets an administrator who may edit every item edit one they hold no copy of", async () => {
      organizationService.organizations$.mockReturnValue(
        of([{ id: ORG_ID, canEditAllCiphers: true }] as unknown as Organization[]),
      );
      const [gap] = await read(null);
      expect(gap.iconCipher).toBeNull();
      expect(gap.type).toBeNull();
      expect(gap.canEdit).toBe(true);
    });

    it("leaves an item the viewer holds no copy of without a favicon or an edit", async () => {
      const [gap] = await read(null);
      expect(gap).toMatchObject({ type: null, iconCipher: null, canEdit: false });
    });
  });

  it("reads the summary and the gating-gap list together, and names them locally", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());
    data.gatingGaps.mockResolvedValue(unnamedGaps());
    const names = emptyResolvedNames();
    names.cipherNameById.set("5d1c3d57-2a52-4a35-8f52-1d0b4c1e7e20", "Prod DB");
    names.collectionNameById.set("col-1", "Production");
    resolver.resolveNames.mockResolvedValue(names);
    rules.listAccessRules.mockResolvedValue([{ id: "rule-1", name: "Production access" }] as never);

    await service.load(ORG_ID);

    const gap = service.snapshot()?.gatingGaps?.rows?.[0];
    expect(gap?.cipherName).toBe("Prod DB");
    expect(gap?.gatedCollections[0].name).toBe("Production");
    expect(gap?.rules[0].name).toBe("Production access");
    expect(service.detailLoading()).toBe(false);
  });

  it("is loading the list until the first read finishes", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());

    const pending = service.load(ORG_ID);
    expect(service.detailLoading()).toBe(true);
    await pending;

    expect(service.detailLoading()).toBe(false);
  });

  it("holds no snapshot when the server reports no governance for the organization", async () => {
    data.snapshot.mockResolvedValue(null);

    await service.load(ORG_ID);

    expect(service.snapshot()).toBeNull();
    expect(service.detailLoading()).toBe(false);
  });

  it("holds no snapshot when the read throws", async () => {
    data.snapshot.mockRejectedValue(new Error("boom"));

    await service.load(ORG_ID);

    expect(service.snapshot()).toBeNull();
    expect(service.detailLoading()).toBe(false);
    expect(service.loadFailed()).toBe(true);
  });

  it("clears the failure flag once a later read succeeds", async () => {
    data.snapshot.mockRejectedValueOnce(new Error("boom"));
    await service.load(ORG_ID);
    expect(service.loadFailed()).toBe(true);

    data.snapshot.mockResolvedValue(unnamedSnapshot());
    await service.load(ORG_ID);

    expect(service.loadFailed()).toBe(false);
  });

  it("does not flag a withheld list as a failure", async () => {
    data.snapshot.mockResolvedValue(null);

    await service.load(ORG_ID);

    expect(service.loadFailed()).toBe(false);
  });

  it("keeps a snapshot with every metric hidden", async () => {
    data.snapshot.mockResolvedValue(allHiddenSnapshot());

    await service.load(ORG_ID);

    expect(service.snapshot()).not.toBeNull();
  });

  it("leaves unresolved names null so the page can show its fallback label", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());
    data.gatingGaps.mockResolvedValue(unnamedGaps());
    rules.listAccessRules.mockRejectedValue({ statusCode: 403 });

    await service.load(ORG_ID);

    const gap = service.snapshot()?.gatingGaps?.rows?.[0];
    expect(gap?.cipherName).toBeNull();
    expect(gap?.gatedCollections[0].name).toBeNull();
    expect(gap?.ungatedCollections[0].name).toBeNull();
    expect(gap?.rules[0].name).toBeNull();
  });

  it("names collections the viewer is not a member of when they can view all of them", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());
    data.gatingGaps.mockResolvedValue(unnamedGaps());
    organizationService.organizations$.mockReturnValue(
      of([{ id: ORG_ID, canViewAllCollections: true }] as unknown as Organization[]),
    );
    collectionAdmin.collectionAdminViews$.mockReturnValue(
      of([{ id: "col-8", name: "Shared logins" }] as unknown as CollectionAdminView[]),
    );

    await service.load(ORG_ID);

    const gap = service.snapshot()?.gatingGaps?.rows?.[0];
    expect(gap?.ungatedCollections[0].name).toBe("Shared logins");
  });

  it("takes the gap count from the whole list once read, so the summary and table agree", async () => {
    data.snapshot.mockResolvedValue(snapshot({ gatingGaps: { count: 3, rows: null } }));
    data.gatingGaps.mockResolvedValue([]);
    await service.load(ORG_ID);
    expect(service.snapshot()?.gatingGaps).toEqual({ count: 0, rows: [] });

    data.gatingGaps.mockResolvedValue(unnamedGaps());
    await service.load(ORG_ID);
    expect(service.snapshot()?.gatingGaps?.count).toBe(unnamedGaps().length);
  });

  it("hides a list that could not be completed, and keeps the summary", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());

    await service.load(ORG_ID);

    expect(service.snapshot()?.gatingGaps?.rows).toBeNull();
    expect(service.snapshot()?.gatingGaps?.count).toBe(2);
  });

  it("does not let an older read that finishes last replace a newer snapshot", async () => {
    let finishStale!: (value: ReturnType<typeof snapshot>) => void;
    data.snapshot.mockReturnValueOnce(new Promise((resolve) => (finishStale = resolve)));
    data.snapshot.mockResolvedValue(unnamedSnapshot());
    data.gatingGaps.mockResolvedValue(unnamedGaps());

    const stale = service.load(ORG_ID);
    await service.load(ORG_ID);
    expect(service.snapshot()?.gatingGaps?.rows).toHaveLength(unnamedGaps().length);

    finishStale(snapshot({ organizationId: "stale" }));
    await stale;

    expect(service.snapshot()?.organizationId).not.toBe("stale");
    expect(service.snapshot()?.gatingGaps?.rows).toHaveLength(unnamedGaps().length);
  });

  it("does not let an older read that fails clear a newer snapshot", async () => {
    let failStale!: (reason: unknown) => void;
    data.snapshot.mockReturnValueOnce(new Promise((_, reject) => (failStale = reject)));
    data.snapshot.mockResolvedValue(unnamedSnapshot());

    const stale = service.load(ORG_ID);
    await service.load(ORG_ID);
    failStale(new Error("late"));
    await stale;

    expect(service.snapshot()).not.toBeNull();
  });

  it("keeps the snapshot when names cannot be resolved", async () => {
    data.snapshot.mockResolvedValue(unnamedSnapshot());
    data.gatingGaps.mockResolvedValue(unnamedGaps());
    resolver.resolveNames.mockRejectedValue(new Error("nope"));
    rules.listAccessRules.mockRejectedValue(new Error("nope"));

    await service.load(ORG_ID);

    expect(service.snapshot()).not.toBeNull();
  });

  it("re-reads after a push, debounced", fakeAsync(() => {
    data.snapshot.mockResolvedValue(snapshot());
    void service.load(ORG_ID);
    tick();
    data.snapshot.mockClear();

    accessChanged$.next();
    tick(1500);

    expect(data.snapshot).toHaveBeenCalledTimes(1);
  }));

  it("runs refreshes one at a time, in order", fakeAsync(() => {
    const first = new Promise<ReturnType<typeof snapshot>>((resolve) =>
      setTimeout(() => resolve(snapshot({ organizationId: "first" })), 5000),
    );
    data.snapshot.mockResolvedValueOnce(snapshot());
    void service.load(ORG_ID);
    tick();
    data.snapshot.mockReturnValueOnce(first);
    data.snapshot.mockResolvedValueOnce(snapshot({ organizationId: "second" }));

    accessChanged$.next();
    tick(1100);
    accessChanged$.next();
    tick(1100);
    // The second read has not started while the first is outstanding.
    expect(data.snapshot).toHaveBeenCalledTimes(2);

    tick(5000);
    expect(data.snapshot).toHaveBeenCalledTimes(3);
    expect(service.snapshot()?.organizationId).toBe("second");
  }));
});
