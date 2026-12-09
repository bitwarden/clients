import { inject, Injectable } from "@angular/core";
import { takeUntilDestroyed } from "@angular/core/rxjs-interop";
import {
  BehaviorSubject,
  combineLatest,
  firstValueFrom,
  map,
  Observable,
  of,
  shareReplay,
  switchMap,
} from "rxjs";

import { CollectionService } from "@bitwarden/admin-console/common";
import { OrganizationService } from "@bitwarden/common/admin-console/abstractions/organization/organization.service.abstraction";
import { PolicyService } from "@bitwarden/common/admin-console/abstractions/policy/policy.service.abstraction";
import { CollectionView } from "@bitwarden/common/admin-console/models/collections";
import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { Policy } from "@bitwarden/common/admin-console/models/domain/policy";
import { AccountService } from "@bitwarden/common/auth/abstractions/account.service";
import { getUserId } from "@bitwarden/common/auth/services/account.service";
import { BillingAccountProfileStateService } from "@bitwarden/common/billing/abstractions/account/billing-account-profile-state.service";
import { FeatureFlag } from "@bitwarden/common/enums/feature-flag.enum";
import { ConfigService } from "@bitwarden/common/platform/abstractions/config/config.service";
import { EnvironmentService } from "@bitwarden/common/platform/abstractions/environment.service";
import { I18nService } from "@bitwarden/common/platform/abstractions/i18n.service";
import { Utils } from "@bitwarden/common/platform/misc/utils";
import { WhoCanAccessType } from "@bitwarden/common/tools/models/send-who-can-access-type";
import { SendView } from "@bitwarden/common/tools/send/models/view/send.view";
import { SendApiService } from "@bitwarden/common/tools/send/services/send-api.service";
import { SendService } from "@bitwarden/common/tools/send/services/send.service.abstraction";
import { AuthType } from "@bitwarden/common/tools/send/types/auth-type";
import { SendType } from "@bitwarden/common/tools/send/types/send-type";
import { CipherId } from "@bitwarden/common/types/guid";
import { FolderService } from "@bitwarden/common/vault/abstractions/folder/folder.service.abstraction";
import { RevealedCipherService } from "@bitwarden/common/vault/abstractions/revealed-cipher.service";
import { CipherRepromptType, CipherType } from "@bitwarden/common/vault/enums";
import { CipherView } from "@bitwarden/common/vault/models/view/cipher.view";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";
import {
  RestrictedCipherAction,
  RestrictedCipherPolicy,
} from "@bitwarden/common/vault/utils/restricted-cipher-policy";
import { PolicyType } from "@bitwarden/sdk-internal";

/**
 * Whether a vault item's share action is offered, and how:
 * - `available`: the user can share the item.
 * - `upgrade`: the item could be shared, but the user needs Premium first. The share action shows
 *   with a Premium badge and opens the upgrade nudge.
 * - `unavailable`: the share action is hidden.
 */
export type ShareAvailability = "available" | "upgrade" | "unavailable";

/**
 * Represents an active share link created for a vault item.
 */
export interface ShareLink {
  cipherId: CipherId;
  sendId: string;
  emails: string[];
  expiresAt: Date;
  oneTimeShare: boolean;
  url: string;
}

/**
 * Service for managing share links.
 */
@Injectable({ providedIn: "root" })
export class ShareLinkService {
  private sendService = inject(SendService);
  private environmentService = inject(EnvironmentService);
  private accountService = inject(AccountService);
  // Concrete class: `mutateSend`/`refreshAfterMutation` aren't on the abstraction.
  private sendApiService = inject(SendApiService);
  private i18nService = inject(I18nService);
  private configService = inject(ConfigService);
  private collectionService = inject(CollectionService);
  private policyService = inject(PolicyService);
  private billingAccountProfileStateService = inject(BillingAccountProfileStateService);
  private organizationService = inject(OrganizationService);
  private folderService = inject(FolderService);
  private revealedCipherService = inject(RevealedCipherService);

  private cipherId = new BehaviorSubject<CipherId | undefined>(undefined);
  /** Observable of all active share links. */
  links$ = this.cipherId.pipe(
    switchMap((cipherId) => {
      if (!cipherId) {
        return of([] as ShareLink[]);
      }
      return this.sendService.sendViews$.pipe(
        switchMap((sendViews) => this.getLinksForCipher(cipherId, sendViews)),
      );
    }),
    shareReplay({ bufferSize: 1, refCount: true }),
    takeUntilDestroyed(),
  );

  /**
   * Creates a new share link
   *
   * @param cipherView - The cipher to share
   * @param emails - Comma-delimited email addresses
   * @param expiryHours - Number of hours until expiry
   * @param oneTimeShare - Whether the link can only be viewed once
   * @returns The created share link
   */
  async createShareLink(
    cipherView: CipherView,
    emails: string[],
    expiryHours: number,
    oneTimeShare: boolean,
  ): Promise<string | undefined> {
    const sendView = new SendView();
    sendView.name = this.i18nService.t("itemSendTitle", cipherView.name);
    sendView.type = SendType.Item;
    sendView.authType = AuthType.Email;
    sendView.emails = emails;
    sendView.deletionDate = new Date(Date.now() + expiryHours * 60 * 60 * 1000);
    sendView.expirationDate = sendView.deletionDate;
    if (oneTimeShare) {
      sendView.maxAccessCount = 1;
    }
    const sharedCipherView = this.toShareView(cipherView);
    if (!sharedCipherView) {
      throw new Error(this.i18nService.t("linkSaveFailed"));
    }

    // Fetch cipher metadata
    const userId = await firstValueFrom(this.accountService.activeAccount$.pipe(getUserId));
    let folderName: string | undefined = undefined;
    if (sharedCipherView.folderId) {
      const folder = await firstValueFrom(
        this.folderService.getDecrypted$(sharedCipherView.folderId, userId),
      );
      folderName = folder?.name;
    }
    let collectionNames: string[] | undefined = undefined;
    if (sharedCipherView.collectionIds.length > 0) {
      const collections = await firstValueFrom(
        this.collectionService.decryptedCollections$(userId),
      );
      collectionNames = sharedCipherView.collectionIds.flatMap((id) => {
        const collectionWithId = collections.find((c) => c.id === id);
        return collectionWithId ? [collectionWithId.name] : [];
      });
    }
    let organizationName: string | undefined = undefined;
    if (sharedCipherView.organizationId) {
      const organizations = await firstValueFrom(this.organizationService.organizations$(userId));
      const orgWithId = organizations.find((o) => o.id === sharedCipherView.organizationId);
      organizationName = orgWithId?.name;
    }

    sendView.data = {
      data: sharedCipherView,
      metadata: {
        itemId: sharedCipherView.id,
        creationDate: sharedCipherView.creationDate.toISOString(),
        revisionDate: sharedCipherView.revisionDate.toISOString(),
        folderName,
        collectionNames,
        organizationName,
      },
    };

    const createdSdkSendView = await this.sendApiService.mutateSend(sendView, userId, null as any);
    await this.sendApiService.refreshAfterMutation(createdSdkSendView.id as any);
    const env = await firstValueFrom(this.environmentService.environment$);
    if (!createdSdkSendView.key) {
      return;
    }
    const sendLink =
      env.getSendUrl() +
      createdSdkSendView.accessId +
      "/" +
      Utils.fromB64toUrlB64(createdSdkSendView.key);
    return sendLink;
  }

  // Create a copy of a CipherView suitable for sharing, with some fields removed
  // Returns undefined if we are unable to do so
  private toShareView(cipherView: CipherView): CipherView | undefined {
    // Create a deep copy of the CipherView
    const sharedCipherView = CipherView.fromJSON(JSON.parse(JSON.stringify(cipherView)));
    if (!sharedCipherView) {
      return;
    }
    // Strip attachments, passkeys, password history, and encryption key
    sharedCipherView.attachments = [];
    if (sharedCipherView.login) {
      sharedCipherView.login.fido2Credentials = [];
    }
    sharedCipherView.passwordHistory = [];
    delete sharedCipherView.key;
    // The viewer shouldn't have to reprompt for a password
    sharedCipherView.reprompt = CipherRepromptType.None;

    return sharedCipherView;
  }

  setCipher(cipherId: CipherId | undefined) {
    this.cipherId.next(cipherId);
  }

  /** Recalculates active share links for a given cipher. */
  private async getLinksForCipher(cipherId: CipherId, sendViews: SendView[]): Promise<ShareLink[]> {
    const newLinks: ShareLink[] = [];
    const env = await firstValueFrom(this.environmentService.environment$);
    for (const send of sendViews) {
      if (send.type === SendType.Item && (send.data?.data?.id as any) === cipherId && send.key) {
        const sendLink = env.getSendUrl() + send.accessId + "/" + Utils.fromArrayToUrlB64(send.key);
        newLinks.push({
          sendId: send.id,
          cipherId: send.data?.data?.id as any,
          emails: send.emails,
          expiresAt: send.deletionDate,
          oneTimeShare: send.maxAccessCount === 1,
          url: sendLink,
        });
      }
    }
    return newLinks;
  }

  /** Deletes a share link by Send id. */
  async deleteLink(sendId: string): Promise<void> {
    const link = (await firstValueFrom(this.links$)).find((l) => l.sendId === sendId);
    if (link) {
      await this.sendApiService.delete(link.sendId);
    }
  }

  /** Returns whether a cipher can be shared or not */
  cipherCanBeShared$(c: CipherViewLike | undefined): Observable<boolean> {
    return this.shareAvailability$(c).pipe(map((availability) => availability === "available"));
  }

  /**
   * Returns whether a cipher's share action is offered, and whether it needs a Premium upgrade
   * first. See {@link ShareAvailability}.
   */
  shareAvailability$(c: CipherViewLike | undefined): Observable<ShareAvailability> {
    return combineLatest([
      this.configService.getFeatureFlag$(FeatureFlag.PM34203TemporaryItemSharing),
      this.configService.getFeatureFlag$(FeatureFlag.PM42214_FeatureBasedUpgradePaths),
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) =>
          this.billingAccountProfileStateService.hasPremiumFromAnySource$(userId),
        ),
      ),
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.organizationService.organizations$(userId)),
      ),
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.policyService.policiesByType$(PolicyType.SendControls, userId)),
      ),
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.collectionService.decryptedCollections$(userId)),
      ),
      this.accountService.activeAccount$.pipe(
        getUserId,
        switchMap((userId) => this.revealedCipherService.revealed$(userId)),
      ),
    ]).pipe(
      map(
        ([
          ffEnabled,
          upgradePathsEnabled,
          hasPremium,
          organizations,
          sendControlsPolicies,
          collections,
          revealed,
        ]): ShareAvailability => {
          if (!ffEnabled) {
            return "unavailable";
          }
          if (
            !this.itemCanBeShared(c, organizations, sendControlsPolicies, collections, revealed)
          ) {
            return "unavailable";
          }
          // Sharing is a Premium feature. Free users see it with an upgrade nudge when the
          // feature-based upgrade paths are enabled, and don't see it otherwise.
          if (!hasPremium) {
            return upgradePathsEnabled ? "upgrade" : "unavailable";
          }
          return "available";
        },
      ),
    );
  }

  /** Whether the item itself can be shared by this user, before considering Premium. */
  private itemCanBeShared(
    c: CipherViewLike | undefined,
    organizations: Organization[],
    sendControlsPolicies: Policy[],
    collections: CollectionView[],
    revealed: ReadonlyMap<CipherId, CipherView>,
  ): boolean {
    // Cannot be shared if the cipher is undefined, archived, deleted, an SSH key, or restricted
    if (
      !c ||
      c.archivedDate ||
      c.deletedDate ||
      CipherViewLikeUtils.getType(c) === CipherType.SshKey ||
      !RestrictedCipherPolicy.allows(
        c,
        RestrictedCipherAction.Share,
        c.id == null ? undefined : revealed.get(c.id as CipherId),
      )
    ) {
      return false;
    }
    // Look for any policy that doesn't allow Item-type Sends, doesn't allow the email auth
    // they require, or disables the Send feature entirely; any of these preclude sharing
    const policyDisablingItemSends = sendControlsPolicies.find(
      (scp) =>
        (scp.data.allowedSendTypes && !scp.data.allowedSendTypes.includes(SendType.Item)) ||
        scp.data.whoCanAccess === WhoCanAccessType.PasswordProtected ||
        scp.data.disableSend,
    );
    if (policyDisablingItemSends) {
      return false;
    }
    // If the cipher belongs to an organization that allows admins/owners to access all collection items
    // and the user is an admin/owner then they'll be able to see the item via the Admin Console but they
    // won't have the permissions we look for below. Owners and admins are exempt from the Send Controls
    // policy but custom users aren't, so we do this check after the policy check.
    if (c.organizationId) {
      const canEditAllOrgCiphers = organizations.some(
        (org) => org.id === c.organizationId && org.canEditAllCiphers,
      );
      if (canEditAllOrgCiphers) {
        return true;
      }
    }
    // Lastly check that, if a cipher belongs to any collections,
    // the user has edit-level access to at least one of them.
    return (
      c.collectionIds.length === 0 ||
      c.collectionIds.some((cId) =>
        collections.some((col) => col.id === cId && !col.readOnly && !col.hidePasswords),
      )
    );
  }
}
