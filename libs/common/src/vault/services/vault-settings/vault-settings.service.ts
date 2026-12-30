import { Observable, combineLatest, firstValueFrom, map, take } from "rxjs";

import { ActiveUserState, GlobalState, StateProvider } from "../../../platform/state";
import { CollectionId, OrganizationId, UserId } from "../../../types/guid";
import { VaultSettingsService as VaultSettingsServiceAbstraction } from "../../abstractions/vault-settings/vault-settings.service";
import { CipherType } from "../../enums";
import {
  DEFAULT_ITEM_COLLECTION_ID,
  DEFAULT_ITEM_ORGANIZATION_ID,
  SHOW_CARDS_CURRENT_TAB,
  SHOW_IDENTITIES_CURRENT_TAB,
  USER_ENABLE_PASSKEYS,
  SHOW_AT_RISK_PASSWORD_NOTIFICATIONS,
} from "../key-state/vault-settings.state";
import { RestrictedItemTypesService } from "../restricted-item-types.service";

/**
 * {@link VaultSettingsServiceAbstraction}
 */
export class VaultSettingsService implements VaultSettingsServiceAbstraction {
  private enablePasskeysState: GlobalState<boolean> =
    this.stateProvider.getGlobal(USER_ENABLE_PASSKEYS);
  /**
   * {@link VaultSettingsServiceAbstraction.enablePasskeys$}
   */
  readonly enablePasskeys$: Observable<boolean> = this.enablePasskeysState.state$.pipe(
    map((x) => x ?? true),
  );

  private showCardsCurrentTabState: ActiveUserState<boolean> =
    this.stateProvider.getActive(SHOW_CARDS_CURRENT_TAB);
  /**
   * {@link VaultSettingsServiceAbstraction.showCardsCurrentTab$}
   */
  readonly showCardsCurrentTab$: Observable<boolean> = combineLatest([
    this.showCardsCurrentTabState.state$.pipe(map((x) => x ?? true)),
    this.restrictedItemTypesService.restricted$,
  ]).pipe(
    map(
      ([enabled, restrictions]) =>
        // If enabled, show cards tab unless card type is restricted
        enabled && !restrictions.some((r) => r.cipherType === CipherType.Card),
    ),
  );

  private showIdentitiesCurrentTabState: ActiveUserState<boolean> = this.stateProvider.getActive(
    SHOW_IDENTITIES_CURRENT_TAB,
  );
  /**
   * {@link VaultSettingsServiceAbstraction.showIdentitiesCurrentTab$}
   */
  readonly showIdentitiesCurrentTab$: Observable<boolean> =
    this.showIdentitiesCurrentTabState.state$.pipe(map((x) => x ?? true));

  private showAtRiskPasswordNotificationsState: ActiveUserState<boolean> =
    this.stateProvider.getActive(SHOW_AT_RISK_PASSWORD_NOTIFICATIONS);
  /**
   * {@link VaultSettingsServiceAbstraction.showAtRiskPasswordNotifications$}
   */
  readonly showAtRiskPasswordNotifications$: Observable<boolean> =
    this.showAtRiskPasswordNotificationsState.state$.pipe(map((x) => x ?? true));

  private defaultItemOrganizationIdState: ActiveUserState<OrganizationId | null> =
    this.stateProvider.getActive(DEFAULT_ITEM_ORGANIZATION_ID);
  /**
   * {@link VaultSettingsServiceAbstraction.defaultItemOrganizationId$}
   */
  readonly defaultItemOrganizationId$: Observable<OrganizationId | null> =
    this.defaultItemOrganizationIdState.state$.pipe(map((x) => x ?? null));

  private defaultItemCollectionIdState: ActiveUserState<CollectionId | null> =
    this.stateProvider.getActive(DEFAULT_ITEM_COLLECTION_ID);
  /**
   * {@link VaultSettingsServiceAbstraction.defaultItemCollectionId$}
   */
  readonly defaultItemCollectionId$: Observable<CollectionId | null> =
    this.defaultItemCollectionIdState.state$.pipe(map((x) => x ?? null));

  private defaultItemOwnerWriteQueue: Promise<void> = Promise.resolve();

  constructor(
    private stateProvider: StateProvider,
    private restrictedItemTypesService: RestrictedItemTypesService,
  ) {}

  /**
   * {@link VaultSettingsServiceAbstraction.setShowCardsCurrentTab}
   */
  async setShowCardsCurrentTab(value: boolean): Promise<void> {
    await this.showCardsCurrentTabState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setShowIdentitiesCurrentTab}
   */
  async setShowIdentitiesCurrentTab(value: boolean): Promise<void> {
    await this.showIdentitiesCurrentTabState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setEnablePasskeys}
   */
  async setEnablePasskeys(value: boolean): Promise<void> {
    await this.enablePasskeysState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setShowAtRiskPasswordNotifications}
   */
  async setShowAtRiskPasswordNotifications(value: boolean): Promise<void> {
    await this.showAtRiskPasswordNotificationsState.update(() => value);
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setDefaultItemOrganizationId}
   */
  async setDefaultItemOrganizationId(value: OrganizationId | null, userId?: UserId): Promise<void> {
    await this.enqueueDefaultItemOwnerWrite(async () => {
      const targetUserId = await this.resolveDefaultItemOwnerUserId(userId);
      if (targetUserId == null) {
        return;
      }
      const orgState = this.stateProvider.getUser(targetUserId, DEFAULT_ITEM_ORGANIZATION_ID);
      const collectionState = this.stateProvider.getUser(targetUserId, DEFAULT_ITEM_COLLECTION_ID);
      const currentOrgId = (await firstValueFrom(orgState.state$)) ?? null;
      // Clear collection before changing org so subscribers never observe a mismatched pair.
      if (value == null || currentOrgId !== value) {
        await collectionState.update(() => null);
      }
      await orgState.update(() => value);
    });
  }

  /**
   * {@link VaultSettingsServiceAbstraction.setDefaultItemCollectionId}
   */
  async setDefaultItemCollectionId(value: CollectionId | null, userId?: UserId): Promise<void> {
    await this.enqueueDefaultItemOwnerWrite(async () => {
      const targetUserId = await this.resolveDefaultItemOwnerUserId(userId);
      if (targetUserId == null) {
        return;
      }
      const orgState = this.stateProvider.getUser(targetUserId, DEFAULT_ITEM_ORGANIZATION_ID);
      const collectionState = this.stateProvider.getUser(targetUserId, DEFAULT_ITEM_COLLECTION_ID);
      if (value != null) {
        const currentOrgId = (await firstValueFrom(orgState.state$)) ?? null;
        if (currentOrgId == null) {
          await collectionState.update(() => null);
          return;
        }
      }
      await collectionState.update(() => value);
    });
  }

  private async resolveDefaultItemOwnerUserId(userId?: UserId): Promise<UserId | null> {
    if (userId != null) {
      return userId;
    }
    return (await firstValueFrom(this.stateProvider.activeUserId$.pipe(take(1)))) ?? null;
  }

  private enqueueDefaultItemOwnerWrite(operation: () => Promise<void>): Promise<void> {
    const next = this.defaultItemOwnerWriteQueue.then(operation, operation);
    this.defaultItemOwnerWriteQueue = next.catch(() => {
      // Keep subsequent writes running if a storage update rejects.
    });
    return next;
  }
}
