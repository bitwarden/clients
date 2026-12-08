// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Injectable } from "@angular/core";
import { firstValueFrom, map, take } from "rxjs";

import {
  CollectionAdminService,
  OrganizationUserApiService,
} from "@bitwarden/admin-console/common";
import {
  CollectionAccessSelectionView,
  CollectionAdminView,
} from "@bitwarden/common/admin-console/models/collections";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { LogService } from "@bitwarden/common/platform/abstractions/log.service";
import { Guid, OrganizationId, UserId } from "@bitwarden/common/types/guid";
import { CipherService } from "@bitwarden/common/vault/abstractions/cipher.service";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import { KeyService } from "@bitwarden/key-management";
// eslint-disable-next-line no-restricted-imports
import { EncryptService, EncString } from "@bitwarden/legacy-crypto";
import { Vfo1TerminologyService } from "@bitwarden/vault";
import {
  GroupApiService,
  OrganizationUserView,
} from "@bitwarden/web-vault/app/admin-console/organizations/core";
import {
  getPermissionList,
  convertToPermission,
  permissionLabelId,
} from "@bitwarden/web-vault/app/admin-console/organizations/shared/components/access-selector";

import { MemberAccessResponse } from "../response/member-access-report.response";
import { MemberAccessExportItem } from "../view/member-access-export.view";
import {
  MemberAccessReportView,
  MemberAccessReportViewV2,
} from "../view/member-access-report.view";

import { MemberAccessReportApiService } from "./member-access-report-api.service";

/**
 * V2 data structures for frontend member-to-cipher mapping
 */
interface MemberAccessDataV2 {
  collectionMap: Map<string, CollectionAdminView>;
  organizationUserMap: Map<string, OrganizationUserView>;
  groupMemberMap: Map<string, { groupName: string; memberIds: string[] }>;
}

interface MemberCipherAccess {
  userId: string;
  collectionId: string;
  collectionName: string;
  groupId?: string;
  groupName?: string;
  accessType: "direct" | "group";
  readOnly: boolean;
  hidePasswords: boolean;
  manage: boolean;
}

/** One member's access to one collection through one path (direct or a group). */
interface MemberAccessEntry {
  access: MemberCipherAccess;
  cipherIds: Set<string>;
}

/** What the last report load keeps, so one member's row can be rebuilt without a full reload. */
interface MemberAccessReportCacheV2 {
  organizationId: OrganizationId;
  cipherIdsByCollection: Map<string, Set<string>>;
  collectionIdsByGroup: Map<string, string[]>;
}

@Injectable({ providedIn: "root" })
export class MemberAccessReportService {
  constructor(
    private reportApiService: MemberAccessReportApiService,
    private i18nService: I18nService,
    private encryptService: EncryptService,
    private keyService: KeyService,
    private accountService: AccountService,
    // V2 dependencies for frontend member-to-cipher mapping
    private collectionAdminService: CollectionAdminService,
    private organizationUserApiService: OrganizationUserApiService,
    private cipherService: CipherService,
    private logService: LogService,
    private groupApiService: GroupApiService,
    private vfo1TerminologyService: Vfo1TerminologyService,
  ) {}

  private reportCacheV2?: MemberAccessReportCacheV2;
  /**
   * Transforms user data into a MemberAccessReportView.
   *
   * @deprecated Times out for large orgs
   * Use generateMemberAccessReportViewV2 instead. Will be removed after V2 rollout is complete.
   *
   * @param {UserData} userData - The user data to aggregate.
   * @param {ReportCollection[]} collections - An array of collections, each with an ID and a total number of items.
   * @returns {MemberAccessReportView} The aggregated report view.
   */
  async generateMemberAccessReportView(
    organizationId: OrganizationId,
  ): Promise<MemberAccessReportView[]> {
    const memberAccessData = await this.reportApiService.getMemberAccessData(organizationId);

    // group member access data by userGuid
    const userMap = new Map<Guid, MemberAccessResponse[]>();
    memberAccessData.forEach((userData) => {
      const userGuid = userData.userGuid;
      if (!userMap.has(userGuid)) {
        userMap.set(userGuid, []);
      }
      userMap.get(userGuid)?.push(userData);
    });

    // aggregate user data
    const memberAccessReportViewCollection: MemberAccessReportView[] = [];
    userMap.forEach((userDataArray, userGuid) => {
      const collectionCount = this.getDistinctCount<string>(
        userDataArray.map((data) => data.collectionId).filter((id) => !!id),
      );
      const groupCount = this.getDistinctCount<string>(
        userDataArray.map((data) => data.groupId).filter((id) => !!id),
      );
      const itemsCount = this.getDistinctCount<Guid>(
        userDataArray
          .flatMap((data) => data.cipherIds)
          .filter((id) => id !== "00000000-0000-0000-0000-000000000000"),
      );
      const aggregatedData = {
        userGuid: userGuid,
        name: userDataArray[0].userName,
        email: userDataArray[0].email,
        avatarColor: "", // V1 API doesn't provide avatarColor
        collectionsCount: collectionCount,
        groupsCount: groupCount,
        itemsCount: itemsCount,
        usesKeyConnector: userDataArray.some((data) => data.usesKeyConnector),
        userIdFromOrgUser: "", // V1 API doesn't provide userId from OrgUser endpoint
      };

      memberAccessReportViewCollection.push(aggregatedData);
    });

    return memberAccessReportViewCollection;
  }

  /**
   * @deprecated V1 implementation - causes timeout for large orgs (5K+ members).
   * Use generateUserReportExportItemsV2 instead. Will be removed after V2 rollout is complete.
   */
  async generateUserReportExportItems(
    organizationId: OrganizationId,
  ): Promise<MemberAccessExportItem[]> {
    const activeUserId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const organizationSymmetricKey = await firstValueFrom(
      this.keyService.orgKeys$(activeUserId).pipe(map((keys) => keys[organizationId])),
    );

    const memberAccessReports = await this.reportApiService.getMemberAccessData(organizationId);
    const collectionNames = memberAccessReports.map((item) => item.collectionName.encryptedString);

    const collectionNameMap = new Map(
      collectionNames.filter((col) => col !== null).map((col) => [col, ""]),
    );
    for await (const key of collectionNameMap.keys()) {
      const encryptedCollectionName = new EncString(key);
      const collectionName = await this.encryptService.decryptString(
        encryptedCollectionName,
        organizationSymmetricKey,
      );
      collectionNameMap.set(key, collectionName);
    }

    const exportItems = memberAccessReports.map((report) => {
      const collectionName = collectionNameMap.get(report.collectionName.encryptedString);
      return {
        email: report.email,
        name: report.userName,
        twoStepLogin: report.twoFactorEnabled
          ? this.i18nService.t("memberAccessReportTwoFactorEnabledTrue")
          : this.i18nService.t("memberAccessReportTwoFactorEnabledFalse"),
        accountRecovery: report.accountRecoveryEnabled
          ? this.i18nService.t("memberAccessReportAuthenticationEnabledTrue")
          : this.i18nService.t("memberAccessReportAuthenticationEnabledFalse"),
        group: report.groupName
          ? report.groupName
          : this.i18nService.t("memberAccessReportNoGroup"),
        collection: collectionName
          ? collectionName
          : this.i18nService.t("memberAccessReportNoCollection"),
        collectionPermission: report.collectionId
          ? this.getPermissionTextFromAccess(report)
          : this.i18nService.t("memberAccessReportNoCollectionPermission"),
        totalItems: report.cipherIds
          .filter((_) => _ != "00000000-0000-0000-0000-000000000000")
          .length.toString(),
      };
    });
    return exportItems.flat();
  }

  /**
   * Shared logic for getting permission text from access details
   * @deprecated Use getPermissionTextCached with pre-built lookup map for better performance
   * @private
   */
  private getPermissionTextFromAccess(access: {
    groupId?: string;
    collectionId: string;
    readOnly: boolean;
    hidePasswords: boolean;
    manage: boolean;
  }): string {
    const permissionList = getPermissionList();
    const collectionSelectionView = new CollectionAccessSelectionView({
      id: access.groupId ?? access.collectionId,
      readOnly: access.readOnly,
      hidePasswords: access.hidePasswords,
      manage: access.manage,
    });
    const permission = permissionList.find(
      (p) => p.perm === convertToPermission(collectionSelectionView),
    );
    return this.i18nService.t(permissionLabelId(permission, this.vfo1TerminologyService.enabled()));
  }

  /**
   * Get permission text using cached lookup map (performance optimized)
   * @param access - Access details
   * @param permissionLookup - Pre-built map of permission to label ID
   * @private
   */
  private getPermissionTextCached(
    access: {
      groupId?: string;
      collectionId: string;
      readOnly: boolean;
      hidePasswords: boolean;
      manage: boolean;
    },
    permissionLookup: Map<string, string>,
  ): string {
    const collectionSelectionView = new CollectionAccessSelectionView({
      id: access.groupId ?? access.collectionId,
      readOnly: access.readOnly,
      hidePasswords: access.hidePasswords,
      manage: access.manage,
    });
    const perm = convertToPermission(collectionSelectionView);
    const labelId = permissionLookup.get(perm);
    return this.i18nService.t(labelId ?? "");
  }

  private getDistinctCount<T>(items: T[]): number {
    const uniqueItems = new Set(items);
    return uniqueItems.size;
  }

  // ==================== V2 METHODS - Frontend Member Mapping ====================
  // These methods implement the Access Intelligence V2 pattern to avoid backend timeout issues.
  // V2 performs member-to-cipher mapping on the frontend using collection relationships,
  // eliminating the need for the problematic backend member-access endpoint for large orgs.

  /**
   * Loads organization data (collections, users, groups) for V2 member mapping
   * @param organizationId - The organization ID
   * @param currentUserId - The current user's ID
   * @returns Promise containing collection map, organization user map, and group member map
   */
  private async _loadOrganizationDataV2(
    organizationId: OrganizationId,
    currentUserId: UserId,
  ): Promise<MemberAccessDataV2> {
    this.logService.debug("[MemberAccessReportService V2] Loading organization data");

    // Fetch collections, users, and groups in parallel
    const [collections, orgUsersResponse, groups] = await Promise.all([
      firstValueFrom(
        this.collectionAdminService
          .collectionAdminViews$(organizationId, currentUserId)
          .pipe(take(1)),
      ),
      this.organizationUserApiService.getAllUsers(organizationId, { includeGroups: true }),
      this.groupApiService.getAll(organizationId),
    ]);

    // Build collection map
    const collectionMap = new Map<string, CollectionAdminView>();
    collections.forEach((c) => collectionMap.set(c.id, c));

    // Build group name lookup map
    const groupNameMap = new Map<string, string>();
    groups.forEach((g) => groupNameMap.set(g.id, g.name));

    // Build organization user and group member maps
    const organizationUserMap = new Map<string, OrganizationUserView>();
    const groupMemberMap = new Map<string, { groupName: string; memberIds: string[] }>();

    for (const orgUser of orgUsersResponse.data) {
      // Build organization user map
      if (orgUser.id) {
        organizationUserMap.set(orgUser.id, OrganizationUserView.fromResponse(orgUser));
      }

      // Build group member map
      if (orgUser.groups && orgUser.groups.length > 0) {
        for (const groupId of orgUser.groups) {
          let groupData = groupMemberMap.get(groupId);
          if (!groupData) {
            groupData = {
              groupName: groupNameMap.get(groupId) || "",
              memberIds: [],
            };
            groupMemberMap.set(groupId, groupData);
          }
          groupData.memberIds.push(orgUser.id);
        }
      }
    }

    this.logService.debug(
      `[MemberAccessReportService V2] Loaded ${collections.length} collections, ${organizationUserMap.size} users, ${groupMemberMap.size} groups`,
    );

    return { collectionMap, organizationUserMap, groupMemberMap };
  }

  /** Maps each collection ID to the IDs of the ciphers in it. */
  private _mapCipherIdsByCollectionV2(ciphers: CipherView[]): Map<string, Set<string>> {
    const cipherIdsByCollection = new Map<string, Set<string>>();
    for (const cipher of ciphers) {
      // Skip placeholder/invalid IDs (matches V1 behavior)
      if (!cipher.id || cipher.id === "00000000-0000-0000-0000-000000000000") {
        continue;
      }
      for (const collectionId of cipher.collectionIds ?? []) {
        let cipherIds = cipherIdsByCollection.get(collectionId);
        if (!cipherIds) {
          cipherIds = new Set<string>();
          cipherIdsByCollection.set(collectionId, cipherIds);
        }
        cipherIds.add(cipher.id);
      }
    }
    return cipherIdsByCollection;
  }

  /**
   * Maps ciphers to members using frontend collection mapping (V2)
   *
   * Returns one entry per member, collection and access path. Entries for the same collection
   * share that collection's cipher ID Set.
   *
   * @param ciphers - Array of cipher views
   * @param orgData - Organization data containing collections, users, and groups
   */
  private _mapCiphersToMembersV2(
    ciphers: CipherView[],
    orgData: MemberAccessDataV2,
    cipherIdsByCollection = this._mapCipherIdsByCollectionV2(ciphers),
  ): MemberAccessEntry[] {
    const entries: MemberAccessEntry[] = [];
    for (const collection of orgData.collectionMap.values()) {
      const cipherIds = cipherIdsByCollection.get(collection.id) ?? new Set<string>();

      for (const userAccess of collection.users) {
        entries.push({
          access: {
            userId: userAccess.id,
            collectionId: collection.id,
            collectionName: collection.name,
            accessType: "direct",
            readOnly: userAccess.readOnly,
            hidePasswords: userAccess.hidePasswords,
            manage: userAccess.manage,
          },
          cipherIds,
        });
      }

      for (const groupAccess of collection.groups) {
        // A group with no members adds no entries
        const groupData = orgData.groupMemberMap.get(groupAccess.id);
        if (!groupData) {
          continue;
        }

        for (const userId of groupData.memberIds) {
          entries.push({
            access: {
              userId,
              collectionId: collection.id,
              collectionName: collection.name,
              groupId: groupAccess.id,
              groupName: groupData.groupName,
              accessType: "group",
              readOnly: groupAccess.readOnly,
              hidePasswords: groupAccess.hidePasswords,
              manage: groupAccess.manage,
            },
            cipherIds,
          });
        }
      }
    }

    this.logService.debug(
      `[MemberAccessReportService V2] Mapped ${ciphers.length} ciphers to ${entries.length} access paths`,
    );

    return entries;
  }

  /**
   * Fetch ciphers with 5-minute timeout protection
   * @private
   */
  private async _fetchCiphersWithTimeout(organizationId: OrganizationId): Promise<CipherView[]> {
    const TIMEOUT_MS = 300000; // 5 minutes
    let timeoutId: NodeJS.Timeout;

    const timeoutPromise = new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        reject(
          new Error(
            "Cipher fetch timed out after 5 minutes. Organization may be too large for this report. Please contact support.",
          ),
        );
      }, TIMEOUT_MS);
    });

    const fetchPromise = this.cipherService.getAllFromApiForOrganization(organizationId);

    return Promise.race([fetchPromise, timeoutPromise]).finally(() => {
      clearTimeout(timeoutId);
    });
  }

  /**
   * Generate member access report using V2 frontend mapping
   *
   * @param organizationId - The organization ID
   * @returns Promise of MemberAccessReportViewV2 array
   */
  async generateMemberAccessReportViewV2(
    organizationId: OrganizationId,
  ): Promise<MemberAccessReportViewV2[]> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    this.logService.debug("[MemberAccessReportService V2] Starting report generation");

    // Load organization data
    const orgData = await this._loadOrganizationDataV2(organizationId, userId);

    // Log organization complexity
    this.logService.info(
      `[MemberAccessReport V2] Organization size: ${orgData.organizationUserMap.size} users, ${orgData.collectionMap.size} collections`,
    );

    // Get all org ciphers with timeout protection
    const ciphers = await this._fetchCiphersWithTimeout(organizationId);

    this.logService.info(`[MemberAccessReport V2] Fetched ${ciphers.length} ciphers`);

    // Map ciphers to members
    const cipherIdsByCollection = this._mapCipherIdsByCollectionV2(ciphers);
    const accessEntries = this._mapCiphersToMembersV2(ciphers, orgData, cipherIdsByCollection);

    const collectionIdsByGroup = new Map<string, string[]>();
    for (const collection of orgData.collectionMap.values()) {
      for (const groupAccess of collection.groups) {
        const collectionIds = collectionIdsByGroup.get(groupAccess.id) ?? [];
        collectionIds.push(collection.id);
        collectionIdsByGroup.set(groupAccess.id, collectionIds);
      }
    }
    this.reportCacheV2 = { organizationId, cipherIdsByCollection, collectionIdsByGroup };

    // Aggregate by user
    const userAccessMap = new Map<
      string,
      {
        collections: Set<string>;
        groups: Set<string>;
        items: Set<string>;
      }
    >();

    // map app users regardless of what they have access to
    // this way we account for all users in the report,
    // including those without collection/cipher/group access
    for (const userId of orgData.organizationUserMap.keys()) {
      if (!userAccessMap.has(userId)) {
        userAccessMap.set(userId, {
          collections: new Set(),
          groups: new Set(),
          items: new Set(),
        });
      }
    }

    for (const { access, cipherIds } of accessEntries) {
      let userData = userAccessMap.get(access.userId);
      if (!userData) {
        userData = {
          collections: new Set(),
          groups: new Set(),
          items: new Set(),
        };
        userAccessMap.set(access.userId, userData);
      }

      userData.collections.add(access.collectionId);
      if (access.groupId) {
        userData.groups.add(access.groupId);
      }
      // Add all ciphers from this access path
      for (const cipherId of cipherIds) {
        userData.items.add(cipherId);
      }
    }

    // Build report views
    const reportViews: MemberAccessReportViewV2[] = [];
    for (const [userId, data] of userAccessMap.entries()) {
      const member = orgData.organizationUserMap.get(userId);
      if (!member) {
        continue;
      }

      reportViews.push({
        userGuid: userId as Guid,
        name: displayName(member),
        email: member.email,
        avatarColor: member.avatarColor,
        collectionsCount: data.collections.size,
        groupsCount: data.groups.size,
        itemsCount: data.items.size,
        usesKeyConnector: member.usesKeyConnector,
        userIdFromOrgUser: member.userId || null,
        member,
      });
    }

    this.logService.debug(
      `[MemberAccessReportService V2] Generated report for ${reportViews.length} users`,
    );

    return reportViews;
  }

  /**
   * Rebuilds one member's row from the last report load, after that member changed.
   * Fetches only that member. Returns undefined when no report load is cached for the organization.
   */
  async refreshMemberAccessReportViewV2(
    organizationId: OrganizationId,
    row: MemberAccessReportViewV2,
  ): Promise<MemberAccessReportViewV2 | undefined> {
    const cache = this.reportCacheV2;
    if (cache?.organizationId !== organizationId) {
      return undefined;
    }

    const details = await this.organizationUserApiService.getOrganizationUser(
      organizationId,
      row.member.id,
      { includeGroups: true },
    );

    const collectionIds = new Set(details.collections.map((c) => c.id));
    const groupIds = new Set<string>();
    for (const groupId of details.groups) {
      // A group with no collections gives no access, so the full load does not count it either
      const groupCollectionIds = cache.collectionIdsByGroup.get(groupId);
      if (groupCollectionIds) {
        groupIds.add(groupId);
        groupCollectionIds.forEach((id) => collectionIds.add(id));
      }
    }

    const itemIds = new Set<string>();
    for (const collectionId of collectionIds) {
      cache.cipherIdsByCollection.get(collectionId)?.forEach((id) => itemIds.add(id));
    }

    const previous = row.member;
    const member = new OrganizationUserView({
      id: previous.id,
      userId: previous.userId,
      email: previous.email,
      name: previous.name,
      avatarColor: previous.avatarColor,
      type: details.type,
      revocationReason: details.revocationReason,
      status: details.status,
      permissions: details.permissions,
      claimedByOrganization: details.claimedByOrganization,
    });
    member.resetPasswordEnrolled = details.resetPasswordEnrolled;
    member.twoFactorEnabled = previous.twoFactorEnabled;
    member.usesKeyConnector = previous.usesKeyConnector;
    member.hasMasterPassword = details.hasMasterPassword;
    member.accessSecretsManager = details.accessSecretsManager;
    member.accessPam = details.accessPam;
    member.groups = details.groups;

    return {
      ...row,
      collectionsCount: collectionIds.size,
      groupsCount: groupIds.size,
      itemsCount: itemIds.size,
      member,
    };
  }

  /**
   * Generate export items using V2 frontend mapping
   *
   * @param organizationId  The organization ID
   * @returns Promise of MemberAccessExportItem array
   */
  async generateUserReportExportItemsV2(
    organizationId: OrganizationId,
  ): Promise<MemberAccessExportItem[]> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const orgData = await this._loadOrganizationDataV2(organizationId, userId);
    const ciphers = await this._fetchCiphersWithTimeout(organizationId);
    // Let the page handle input between item decryption and the mapping
    await new Promise((resolve) => setTimeout(resolve, 0));
    const accessEntries = this._mapCiphersToMembersV2(ciphers, orgData);

    // Pre-fetch i18n strings to avoid repeated lookups
    const twoFactorEnabledTrue = this.i18nService.t("memberAccessReportTwoFactorEnabledTrue");
    const twoFactorEnabledFalse = this.i18nService.t("memberAccessReportTwoFactorEnabledFalse");
    const accountRecoveryEnabledTrue = this.i18nService.t(
      "memberAccessReportAuthenticationEnabledTrue",
    );
    const accountRecoveryEnabledFalse = this.i18nService.t(
      "memberAccessReportAuthenticationEnabledFalse",
    );
    const noGroup = this.i18nService.t("memberAccessReportNoGroup");
    const noCollection = this.i18nService.t("memberAccessReportNoCollection");
    const noCollectionPermission = this.i18nService.t("memberAccessReportNoCollectionPermission");

    // Build permission lookup map once instead of calling getPermissionList() for each item
    const permissionList = getPermissionList();
    const vfo1Enabled = this.vfo1TerminologyService.enabled();
    const permissionLookup = new Map<string, string>();
    permissionList.forEach((p) => {
      permissionLookup.set(p.perm, permissionLabelId(p, vfo1Enabled));
    });

    const exportItems: MemberAccessExportItem[] = [];
    const exportedUserIds = new Set<string>();
    for (const { access, cipherIds } of accessEntries) {
      exportedUserIds.add(access.userId);
      const member = orgData.organizationUserMap.get(access.userId);

      exportItems.push({
        email: member?.email ?? "",
        name: member ? displayName(member) : "",
        twoStepLogin: member?.twoFactorEnabled ? twoFactorEnabledTrue : twoFactorEnabledFalse,
        accountRecovery: member?.resetPasswordEnrolled
          ? accountRecoveryEnabledTrue
          : accountRecoveryEnabledFalse,
        group: access.groupName || noGroup,
        collection: access.collectionName || noCollection,
        collectionPermission: access.collectionId
          ? this.getPermissionTextCached(access, permissionLookup)
          : noCollectionPermission,
        totalItems: cipherIds.size.toString(),
      });
    }

    // include users who have no access to any collections/ciphers/groups to ensure they appear in the report with 0 counts
    for (const [userId, member] of orgData.organizationUserMap.entries()) {
      if (!exportedUserIds.has(userId)) {
        exportItems.push({
          email: member.email,
          name: displayName(member),
          twoStepLogin: member.twoFactorEnabled ? twoFactorEnabledTrue : twoFactorEnabledFalse,
          accountRecovery: member.resetPasswordEnrolled
            ? accountRecoveryEnabledTrue
            : accountRecoveryEnabledFalse,
          group: noGroup,
          collection: noCollection,
          collectionPermission: noCollectionPermission,
          totalItems: "0",
        });
      }
    }

    return exportItems;
  }
}

/** The member's name, or their email when they have no name. */
function displayName(member: OrganizationUserView): string {
  return member.name || member.email;
}
