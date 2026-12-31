// FIXME: Update this file to be type safe and remove this and next line
// @ts-strict-ignore
import { Injectable } from "@angular/core";
import { firstValueFrom, map } from "rxjs";

import {
  CollectionEncryptionService,
  OrganizationUserApiService,
} from "@bitwarden/admin-console/common";
import {
  OrganizationUserReportDetailsApiService,
  OrganizationUserReportDetailsResponse,
} from "@bitwarden/bit-common/dirt/reports/risk-insights";
import {
  Collection,
  CollectionAccessSelectionView,
  CollectionAdminView,
  CollectionData,
  CollectionDetailsResponse,
  CollectionTypes,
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
  organizationUserMap: Map<string, ReportMember>;
  groupMemberMap: Map<string, { groupName: string; memberIds: string[] }>;
}

interface MemberCipherAccess {
  userId: string;
  cipherId: string;
  collectionId: string;
  collectionName: string;
  groupId?: string;
  groupName?: string;
  accessType: "direct" | "group";
  readOnly: boolean;
  hidePasswords: boolean;
  manage: boolean;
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
    private organizationUserApiService: OrganizationUserApiService,
    private organizationUserReportDetailsApiService: OrganizationUserReportDetailsApiService,
    private cipherService: CipherService,
    private logService: LogService,
    private groupApiService: GroupApiService,
    private collectionEncryptionService: CollectionEncryptionService,
  ) {}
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
    return this.i18nService.t(permissionLabelId(permission, true));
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

  // Uses the report-reader endpoint so users with only Access Reports see every collection
  private async _loadCollectionsV2(
    organizationId: OrganizationId,
    userId: UserId,
  ): Promise<CollectionAdminView[]> {
    const collections = await this.reportApiService.getCollectionAssignments(organizationId);
    // My Items collections never hold report ciphers, so they would only add empty rows
    const shared = collections.filter((c) => c.type !== CollectionTypes.DefaultUserCollection);
    const byId = new Map(shared.map((c) => [c.id, c]));
    // The SDK logs each collection that fails to decrypt and returns it with the error name
    const decrypted = await firstValueFrom(
      this.collectionEncryptionService.decryptMany(
        shared.map((c) =>
          Collection.fromCollectionData(
            Object.assign(new CollectionData(new CollectionDetailsResponse({})), {
              id: c.id,
              organizationId: c.organizationId,
              name: c.name,
              type: c.type,
            }),
          ),
        ),
        userId,
      ),
    );
    return decrypted.map((d) => {
      const source = byId.get(d.id);
      const view = new CollectionAdminView({
        id: d.id,
        organizationId: d.organizationId,
        name: d.name,
      });
      view.users = source.users.map((u) => new CollectionAccessSelectionView(u));
      view.groups = source.groups.map((g) => new CollectionAccessSelectionView(g));
      return view;
    });
  }

  /**
   * Loads the members. Users who can manage users get full records for the edit member dialog.
   * Other report readers get report-details, the member list that Access Reports allows.
   */
  private async _loadMembersV2(
    organizationId: OrganizationId,
    canManageUsers: boolean,
  ): Promise<ReportMember[]> {
    if (canManageUsers) {
      const response = await this.organizationUserApiService.getAllUsers(organizationId, {
        includeGroups: true,
      });
      return response.data.map((u) => OrganizationUserView.fromResponse(u));
    }
    const response =
      await this.organizationUserReportDetailsApiService.getReportDetails(organizationId);
    return response.data;
  }

  /**
   * Loads organization data (collections, users, groups) for V2 member mapping
   * @param organizationId - The organization ID
   * @param currentUserId - The current user's ID
   * @param canManageUsers - Whether the current user can manage users and load full member records
   * @returns Promise containing collection map, organization user map, and group member map
   */
  private async _loadOrganizationDataV2(
    organizationId: OrganizationId,
    currentUserId: UserId,
    canManageUsers: boolean,
  ): Promise<MemberAccessDataV2> {
    this.logService.debug("[MemberAccessReportService V2] Loading organization data");

    // Fetch collections, users, and groups in parallel
    const [collections, members, groups] = await Promise.all([
      this._loadCollectionsV2(organizationId, currentUserId),
      this._loadMembersV2(organizationId, canManageUsers),
      this.groupApiService.getAll(organizationId),
    ]);

    // Build collection map
    const collectionMap = new Map<string, CollectionAdminView>();
    collections.forEach((c) => collectionMap.set(c.id, c));

    // Build group name lookup map
    const groupNameMap = new Map<string, string>();
    groups.forEach((g) => groupNameMap.set(g.id, g.name));

    // Build organization user and group member maps
    const organizationUserMap = new Map<string, ReportMember>();
    const groupMemberMap = new Map<string, { groupName: string; memberIds: string[] }>();

    for (const orgUser of members) {
      // Build organization user map
      if (orgUser.id) {
        organizationUserMap.set(orgUser.id, orgUser);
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

  /**
   * Maps ciphers to members using frontend collection mapping (V2)
   *
   * Groups by (user, collection, group) access path and tracks cipher IDs in Sets
   * to avoid creating redundant objects for large organizations.
   *
   * @param ciphers - Array of cipher views
   * @param orgData - Organization data containing collections, users, and groups
   * @returns Map of access paths with cipher ID sets
   */
  private _mapCiphersToMembersV2(
    ciphers: CipherView[],
    orgData: MemberAccessDataV2,
  ): Map<string, { access: MemberCipherAccess; cipherIds: Set<string> }> {
    const accessMap = new Map<string, { access: MemberCipherAccess; cipherIds: Set<string> }>();
    const processedCollections = new Set<string>();

    // Iterate through ciphers and map access for each collection relationship
    for (const cipher of ciphers) {
      // Skip ciphers without collections or with placeholder/invalid IDs (matches V1 behavior)
      if (
        !cipher.collectionIds ||
        cipher.collectionIds.length === 0 ||
        !cipher.id ||
        cipher.id === "00000000-0000-0000-0000-000000000000"
      ) {
        continue;
      }

      for (const collectionId of cipher.collectionIds) {
        const collection = orgData.collectionMap.get(collectionId);
        if (!collection) {
          continue;
        }

        // Track that this collection has been processed
        processedCollections.add(collectionId);

        // Process direct user access
        for (const userAccess of collection.users) {
          const key = `${userAccess.id}|${collection.id}|direct`;
          let entry = accessMap.get(key);

          if (!entry) {
            // First cipher for this access path - create new entry
            entry = {
              access: {
                userId: userAccess.id,
                cipherId: cipher.id, // Representative cipher (for backward compatibility)
                collectionId: collection.id,
                collectionName: collection.name,
                accessType: "direct",
                readOnly: userAccess.readOnly,
                hidePasswords: userAccess.hidePasswords,
                manage: userAccess.manage,
              },
              cipherIds: new Set([cipher.id]),
            };
            accessMap.set(key, entry);
          } else {
            // Add cipher to existing access path
            entry.cipherIds.add(cipher.id);
          }
        }

        // Process group access
        for (const groupAccess of collection.groups) {
          const groupData = orgData.groupMemberMap.get(groupAccess.id);
          if (!groupData) {
            continue;
          }

          for (const userId of groupData.memberIds) {
            const key = `${userId}|${collection.id}|${groupAccess.id}`;
            let entry = accessMap.get(key);

            if (!entry) {
              // First cipher for this access path - create new entry
              entry = {
                access: {
                  userId,
                  cipherId: cipher.id, // Representative cipher (for backward compatibility)
                  collectionId: collection.id,
                  collectionName: collection.name,
                  groupId: groupAccess.id,
                  groupName: groupData.groupName,
                  accessType: "group",
                  readOnly: groupAccess.readOnly,
                  hidePasswords: groupAccess.hidePasswords,
                  manage: groupAccess.manage,
                },
                cipherIds: new Set([cipher.id]),
              };
              accessMap.set(key, entry);
            } else {
              // Add cipher to existing access path
              entry.cipherIds.add(cipher.id);
            }
          }
        }
      }
    }

    // Process collections that have no ciphers but have user/group access assigned
    for (const [collectionId, collection] of orgData.collectionMap.entries()) {
      // Skip collections that already have ciphers
      if (processedCollections.has(collectionId)) {
        continue;
      }

      // Skip collections with no access assigned (truly unused collections)
      if (collection.users.length === 0 && collection.groups.length === 0) {
        continue;
      }

      // Process direct user access for empty collections
      for (const userAccess of collection.users) {
        const key = `${userAccess.id}|${collection.id}|direct`;
        // Create entry with empty cipherIds Set
        accessMap.set(key, {
          access: {
            userId: userAccess.id,
            cipherId: "", // Empty collection - no representative cipher
            collectionId: collection.id,
            collectionName: collection.name,
            accessType: "direct",
            readOnly: userAccess.readOnly,
            hidePasswords: userAccess.hidePasswords,
            manage: userAccess.manage,
          },
          cipherIds: new Set<string>(),
        });
      }

      // Process group access for empty collections
      for (const groupAccess of collection.groups) {
        // a group that does not have members should not create entries in the report,
        // even if it has access to a collection
        const groupData = orgData.groupMemberMap.get(groupAccess.id);
        if (!groupData) {
          continue;
        }

        for (const userId of groupData.memberIds) {
          const key = `${userId}|${collection.id}|${groupAccess.id}`;
          // Create entry with empty cipherIds Set
          accessMap.set(key, {
            access: {
              userId,
              cipherId: "", // Empty collection - no representative cipher
              collectionId: collection.id,
              collectionName: collection.name,
              groupId: groupAccess.id,
              groupName: groupData.groupName,
              accessType: "group",
              readOnly: groupAccess.readOnly,
              hidePasswords: groupAccess.hidePasswords,
              manage: groupAccess.manage,
            },
            cipherIds: new Set<string>(),
          });
        }
      }
    }

    this.logService.debug(
      `[MemberAccessReportService V2] Mapped ${ciphers.length} ciphers to ${accessMap.size} access paths`,
    );

    return accessMap;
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
   * @param canManageUsers - Whether the current user can manage users
   * @returns Promise of MemberAccessReportViewV2 array
   */
  async generateMemberAccessReportViewV2(
    organizationId: OrganizationId,
    canManageUsers: boolean,
  ): Promise<MemberAccessReportViewV2[]> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));

    this.logService.debug("[MemberAccessReportService V2] Starting report generation");

    // Load organization data
    const orgData = await this._loadOrganizationDataV2(organizationId, userId, canManageUsers);

    // Log organization complexity
    this.logService.info(
      `[MemberAccessReport V2] Organization size: ${orgData.organizationUserMap.size} users, ${orgData.collectionMap.size} collections`,
    );

    // Get all org ciphers with timeout protection
    const ciphers = await this._fetchCiphersWithTimeout(organizationId);

    this.logService.info(`[MemberAccessReport V2] Fetched ${ciphers.length} ciphers`);

    // Map ciphers to members
    const accessMap = this._mapCiphersToMembersV2(ciphers, orgData);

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

    for (const { access, cipherIds } of accessMap.values()) {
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
        member: member instanceof OrganizationUserView ? member : undefined,
      });
    }

    this.logService.debug(
      `[MemberAccessReportService V2] Generated report for ${reportViews.length} users`,
    );

    return reportViews;
  }

  /**
   * Generate export items using V2 frontend mapping
   *
   * @param organizationId  The organization ID
   * @param canManageUsers  Whether the current user can manage users
   * @returns Promise of MemberAccessExportItem array
   */
  async generateUserReportExportItemsV2(
    organizationId: OrganizationId,
    canManageUsers: boolean,
  ): Promise<MemberAccessExportItem[]> {
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    const orgData = await this._loadOrganizationDataV2(organizationId, userId, canManageUsers);
    const ciphers = await this._fetchCiphersWithTimeout(organizationId);
    const accessMap = this._mapCiphersToMembersV2(ciphers, orgData);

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
    const permissionLookup = new Map<string, string>();
    permissionList.forEach((p) => {
      permissionLookup.set(p.perm, permissionLabelId(p, true));
    });

    const exportItems: MemberAccessExportItem[] = [];
    for (const { access, cipherIds } of accessMap.values()) {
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
    const exportedUserIds = new Set(Array.from(accessMap.values()).map((a) => a.access.userId));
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

/** A full member record for users who can manage users, else the report-details record. */
type ReportMember = OrganizationUserView | OrganizationUserReportDetailsResponse;

/** The member's name, or their email when they have no name. */
function displayName(member: ReportMember): string {
  return member.name || member.email;
}
