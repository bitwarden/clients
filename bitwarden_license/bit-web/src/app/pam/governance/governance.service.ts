import { DestroyRef, Injectable, NgZone, inject, signal } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import { concatMap, debounceTime, firstValueFrom, from } from "rxjs";

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { AccessEventService, AccessRuleSdkService } from "@bitwarden/bit-pam";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { getById } from "@bitwarden/common/platform/misc/rxjs-operators";
import { OrganizationId } from "@bitwarden/common/types/guid";

import {
  AccessNameResolverService,
  ResolvedNames,
} from "../access-requests/access-name-resolver.service";

import type { GatingGapRow, GovernanceSnapshot, NamedRef } from "./governance";
import { GovernanceDataService } from "./governance-data.service";

/** Quiet period so a burst of pushes costs one re-read. */
const REFRESH_DEBOUNCE_MS = 1000;

type NameLookups = {
  names: ResolvedNames | null;
  editsAll: boolean;
  collection: (id: string) => string | null;
  rule: (id: string) => string | null;
};

/** Fills the names, the viewer's own copy of the item and the edit right into one unnamed row. */
function nameGapRow(row: GatingGapRow, lookups: NameLookups): GatingGapRow {
  const { names, editsAll, collection, rule } = lookups;
  const ref = (named: NamedRef, name: (id: string) => string | null): NamedRef => ({
    id: named.id,
    name: name(named.id),
  });
  const view = names?.cipherById.get(row.cipherId);
  return {
    ...row,
    cipherName: names?.cipherNameById.get(row.cipherId) ?? null,
    type: view?.type ?? null,
    iconCipher: view ?? null,
    canEdit: editsAll || view?.edit === true,
    gatedCollections: row.gatedCollections.map((c) => ref(c, collection)),
    ungatedCollections: row.ungatedCollections.map((c) => ref(c, collection)),
    rules: row.rules.map((c) => ref(c, rule)),
  };
}

/**
 * Page service for the Access coverage page, provided on its route rather than at root. The server
 * returns ids and numbers only, so this resolves item, collection and rule names locally. A name
 * the viewer holds no copy of stays `null` and the page shows a stable fallback label.
 *
 * The summary and the gating-gap list, which makes the server read every item, load together when
 * the page opens.
 */
@Injectable()
export class GovernanceService {
  private readonly data = inject(GovernanceDataService);
  private readonly resolver = inject(AccessNameResolverService);
  private readonly accessRules = inject(AccessRuleSdkService);
  private readonly collectionAdmin = inject(CollectionAdminService);
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);
  private readonly accessEvents = inject(AccessEventService);
  private readonly ngZone = inject(NgZone);
  private readonly destroyRef = inject(DestroyRef);

  readonly snapshot = signal<GovernanceSnapshot | null>(null);
  readonly detailLoading = signal(false);
  /** The latest read failed outright, as opposed to the server withholding the list. */
  readonly loadFailed = signal(false);

  private organizationId: OrganizationId | null = null;
  private listening = false;
  /** Numbers each read; only the latest one started may write the page state. */
  private readSequence = 0;

  /** Reads the summary and the gating-gap list; a later call updates the page in place. */
  async load(organizationId: OrganizationId): Promise<void> {
    this.organizationId = organizationId;
    this.listenForChanges();
    this.detailLoading.set(true);
    await this.read();
  }

  /**
   * Overlapping reads can finish out of order, and an older one that finishes last would put back
   * what it saw. So a read that is no longer the latest leaves the page alone.
   */
  private async read(): Promise<void> {
    const organizationId = this.organizationId;
    if (organizationId == null) {
      return;
    }
    const sequence = ++this.readSequence;
    const latest = () => sequence === this.readSequence;
    try {
      const base = await this.data.snapshot(organizationId);
      if (!latest()) {
        return;
      }
      if (base == null) {
        this.snapshot.set(null);
        this.loadFailed.set(false);
        return;
      }
      const gaps = await this.data.gatingGaps(organizationId);
      const named = await this.withNames(base, gaps);
      if (!latest()) {
        return;
      }
      this.snapshot.set(named);
      this.loadFailed.set(false);
    } catch {
      // Dropped on purpose: errors may carry names, which must not be logged.
      if (latest()) {
        this.snapshot.set(null);
        this.loadFailed.set(true);
      }
    } finally {
      if (latest()) {
        this.detailLoading.set(false);
      }
    }
  }

  /**
   * `concatMap`, not `switchMap`: a read must finish before the next starts, so a late response
   * never overwrites a newer snapshot.
   */
  private listenForChanges(): void {
    if (this.listening) {
      return;
    }
    this.listening = true;
    this.ngZone.runOutsideAngular(() => {
      this.accessEvents
        .accessChanged$()
        .pipe(
          debounceTime(REFRESH_DEBOUNCE_MS),
          concatMap(() => from(this.read())),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe();
    });
  }

  private async withNames(
    snapshot: GovernanceSnapshot,
    gapRows: GatingGapRow[] | null,
  ): Promise<GovernanceSnapshot> {
    let names: ResolvedNames | null = null;
    let ruleNames = new Map<string, string>();
    let collectionNames = new Map<string, string>();
    if ((gapRows?.length ?? 0) > 0) {
      const collectionIds = new Set<string>(
        (gapRows ?? [])
          .flatMap((r) => [...r.gatedCollections, ...r.ungatedCollections])
          .map((c) => c.id),
      );
      names = await this.resolveNames(gapRows ?? []);
      collectionNames = new Map(names?.collectionNameById ?? []);
      const unresolved = [...collectionIds].filter((id) => !collectionNames.has(id));
      if (unresolved.length > 0) {
        collectionNames = await this.addAdminCollectionNames(
          snapshot.organizationId,
          collectionNames,
        );
      }
      ruleNames = await this.readRuleNames(snapshot.organizationId);
    }
    const editsAll =
      (gapRows?.length ?? 0) > 0 && (await this.canEditAllCiphers(snapshot.organizationId));
    const lookups: NameLookups = {
      names,
      editsAll,
      collection: (id) => collectionNames.get(id) ?? null,
      rule: (id) => ruleNames.get(id) ?? null,
    };

    return {
      ...snapshot,
      gatingGaps: snapshot.gatingGaps && {
        ...snapshot.gatingGaps,
        count: gapRows?.length ?? snapshot.gatingGaps.count,
        rows: gapRows?.map((row) => nameGapRow(row, lookups)) ?? null,
      },
    };
  }

  private async canEditAllCiphers(organizationId: string): Promise<boolean> {
    try {
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
      const organization = await firstValueFrom(
        this.organizationService.organizations$(userId).pipe(getById(organizationId)),
      );
      return organization?.canEditAllCiphers === true;
    } catch {
      return false;
    }
  }

  private async resolveNames(gaps: GatingGapRow[]): Promise<ResolvedNames | null> {
    try {
      return await this.resolver.resolveNames(
        gaps.map((gap) => ({ cipherId: gap.cipherId, collectionId: "" })),
      );
    } catch {
      return null;
    }
  }

  /**
   * An admin who can see every collection can name ones they are not a member of. Anyone else
   * keeps only the names local state holds; the rest stay `null`.
   */
  private async addAdminCollectionNames(
    organizationId: string,
    known: Map<string, string>,
  ): Promise<Map<string, string>> {
    try {
      const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
      const organization = await firstValueFrom(
        this.organizationService.organizations$(userId).pipe(getById(organizationId)),
      );
      if (organization?.canViewAllCollections !== true) {
        return known;
      }
      const views = await firstValueFrom(
        this.collectionAdmin.collectionAdminViews$(organizationId as OrganizationId, userId),
      );
      const merged = new Map(known);
      for (const view of views) {
        if (!merged.has(view.id)) {
          merged.set(view.id, view.name);
        }
      }
      return merged;
    } catch {
      return known;
    }
  }

  /** Rule names need ManageAccessRules; without it the page falls back to a neutral label. */
  private async readRuleNames(organizationId: string): Promise<Map<string, string>> {
    try {
      const rules = await this.accessRules.listAccessRules(organizationId as OrganizationId);
      return new Map(rules.map((rule) => [String(rule.id), rule.name]));
    } catch {
      return new Map();
    }
  }
}
