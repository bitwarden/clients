import { Injectable, inject } from "@angular/core";
import { firstValueFrom } from "rxjs";

import { CollectionAdminService } from "@bitwarden/admin-console/common";
import { AccessRuleSdkService, GatingGapView, GovernanceSdkService } from "@bitwarden/bit-pam";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { uuidAsString } from "@bitwarden/common/platform/abstractions/sdk/sdk.service";
import { getById } from "@bitwarden/common/platform/misc/rxjs-operators";
import { OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";

import { AccessNameResolverService } from "../access-requests/access-name-resolver.service";

import { CoverageGapRow } from "./coverage-gaps";

/** A gap with its ids as plain strings, the way local vault state keys them. */
type CoverageGap = {
  cipherId: string;
  gatedCollectionIds: string[];
  ungatedCollectionIds: string[];
};

const toCoverageGap = (gap: GatingGapView): CoverageGap => ({
  cipherId: uuidAsString(gap.cipherId),
  gatedCollectionIds: gap.gatedCollectionIds.map(uuidAsString),
  ungatedCollectionIds: gap.ungatedCollectionIds.map(uuidAsString),
});

type Names = {
  ciphers: Map<string, CipherView>;
  folders: Map<string, string>;
  /** Whether the viewer can edit every item, as the Admin Console's organization read allows. */
  editAll: boolean;
};

/**
 * Loads the Coverage gaps and names them. The server sends ids only, so names come from what this
 * client already holds: the synced vault first (restricted, gated items included), then, for an
 * Owner or Admin, the Admin Console's organization-wide reads, which reach items and shared
 * folders they are not a member of.
 *
 * A name that cannot be resolved stays `null`, and the row still loads; only a failure to read
 * the gaps themselves fails the page. Errors are dropped without logging, since they may carry
 * vault data.
 */
/**
 * An item the viewer can name is editable when they can edit every item, or when their own copy
 * allows it. A gated item's restricted copy carries only its name, so it never opens for editing.
 */
function canEdit(cipher: CipherView | null, editAll: boolean): boolean {
  if (cipher == null) {
    return false;
  }
  return editAll || (cipher.edit && !cipher.partial);
}

@Injectable()
export class CoverageService {
  private readonly governance = inject(GovernanceSdkService);
  private readonly accessRules = inject(AccessRuleSdkService);
  private readonly resolver = inject(AccessNameResolverService);
  private readonly accountService = inject(AccountService);
  private readonly organizationService = inject(OrganizationService);
  private readonly cipherService = inject(CipherService);
  private readonly collectionAdminService = inject(CollectionAdminService);

  async loadGaps(organizationId: OrganizationId): Promise<CoverageGapRow[]> {
    const gaps = (await this.governance.listGatingGaps(organizationId)).map(toCoverageGap);
    if (gaps.length === 0) {
      return [];
    }
    const names = await this.resolveNames(organizationId, gaps);
    return gaps.map((gap) => {
      const cipher = names.ciphers.get(gap.cipherId) ?? null;
      const folder = (id: string) => ({ id, name: names.folders.get(id) ?? null });
      return {
        cipherId: gap.cipherId,
        cipherName: cipher?.name ?? null,
        cipher,
        ungatedFolders: gap.ungatedCollectionIds.map(folder),
        gatedFolders: gap.gatedCollectionIds.map(folder),
        canEdit: canEdit(cipher, names.editAll),
      };
    });
  }

  /**
   * Whether the organization has any access rule, enabled or not. With none, the page offers to
   * create one rather than reporting no gaps. Errors reach the caller.
   */
  async hasAccessRules(organizationId: OrganizationId): Promise<boolean> {
    return (await this.accessRules.listAccessRules(organizationId)).length > 0;
  }

  private async resolveNames(organizationId: OrganizationId, gaps: CoverageGap[]): Promise<Names> {
    const names: Names = { ciphers: new Map(), folders: new Map(), editAll: false };
    try {
      const synced = await this.resolver.resolveNames(
        gaps.map((gap) => ({ cipherId: gap.cipherId, collectionId: "" })),
      );
      synced.cipherById.forEach((view, id) => names.ciphers.set(id, view));
      synced.collectionNameById.forEach((name, id) => names.folders.set(id, name));
    } catch {
      // Falls through to the organization-wide reads, then to the fallback labels.
    }

    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const organization = await firstValueFrom(
      this.organizationService.organizations$(userId).pipe(getById(organizationId)),
    );
    if (organization == null) {
      return names;
    }
    names.editAll = organization.canEditAllCiphers;

    const missingCiphers = gaps.some((gap) => !names.ciphers.has(gap.cipherId));
    const missingFolders = gaps.some((gap) =>
      [...gap.gatedCollectionIds, ...gap.ungatedCollectionIds].some((id) => !names.folders.has(id)),
    );
    await Promise.all([
      missingCiphers ? this.addOrganizationCiphers(organization, names) : undefined,
      missingFolders ? this.addAdminFolders(organization, userId, names) : undefined,
    ]);
    return names;
  }

  /** Every item in the organization, for a viewer the server lets read them all. */
  private async addOrganizationCiphers(organization: Organization, names: Names): Promise<void> {
    if (!organization.canEditAllCiphers) {
      return;
    }
    try {
      const views = await this.cipherService.getAllFromApiForOrganization(organization.id);
      for (const view of views) {
        if (!names.ciphers.has(view.id)) {
          names.ciphers.set(view.id, view);
        }
      }
    } catch {
      // Unresolved items keep their fallback label.
    }
  }

  /** Every shared folder, for a viewer who can see them all, members or not. */
  private async addAdminFolders(
    organization: Organization,
    userId: UserId,
    names: Names,
  ): Promise<void> {
    if (!organization.canViewAllCollections) {
      return;
    }
    try {
      const views = await firstValueFrom(
        this.collectionAdminService.collectionAdminViews$(
          organization.id as OrganizationId,
          userId,
        ),
      );
      for (const view of views) {
        if (!names.folders.has(view.id)) {
          names.folders.set(view.id, view.name);
        }
      }
    } catch {
      // Unresolved folders keep their fallback label.
    }
  }
}
