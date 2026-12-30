import { Observable } from "rxjs";

import { CollectionId, OrganizationId, UserId } from "../../../types/guid";
/**
 * Service for managing vault settings.
 */
export abstract class VaultSettingsService {
  /**
   * An observable monitoring the state of the enable passkeys setting.
   * The observable updates when the setting changes.
   */
  abstract enablePasskeys$: Observable<boolean>;
  /**
   * An observable monitoring the state of the show cards on the current tab.
   */
  abstract showCardsCurrentTab$: Observable<boolean>;
  /**
   * An observable monitoring the state of the show identities on the current tab.
   */
  abstract showIdentitiesCurrentTab$: Observable<boolean>;
  /**
   * An observable monitoring the state of the visibility of at-risk password
   * notifications.
   *
   * This setting is only applicable for risk insights for premium users. Ciphers
   * that are marked as at-risk from an organization will always been shown
   * to users.
   */
  abstract showAtRiskPasswordNotifications$: Observable<boolean>;
  /**
   * An observable monitoring the user's preferred default organization ID for newly created vault
   * items. Emits `null` when personal vault ("My vault") is the default.
   */
  abstract defaultItemOrganizationId$: Observable<OrganizationId | null>;
  /**
   * An observable monitoring the user's preferred default collection ID for newly created vault
   * items within the default organization. Emits `null` when no default collection is configured.
   */
  abstract defaultItemCollectionId$: Observable<CollectionId | null>;

  /**
   * Saves the enable passkeys setting to disk.
   * @param value The new value for the passkeys setting.
   */
  abstract setEnablePasskeys(value: boolean): Promise<void>;
  /**
   * Saves the show cards on tab page setting to disk.
   * @param value The new value for the show cards on tab page setting.
   */
  abstract setShowCardsCurrentTab(value: boolean): Promise<void>;
  /**
   * Saves the show identities on tab page setting to disk.
   * @param value The new value for the show identities on tab page setting.
   */
  abstract setShowIdentitiesCurrentTab(value: boolean): Promise<void>;
  /**
   * Saves the visibility state of at-risk password notifications to disk.
   * @param value The new value for the visibility of at-risk password notifications.
   */
  abstract setShowAtRiskPasswordNotifications(value: boolean): Promise<void>;
  /**
   * Saves the preferred default organization ID for newly created vault items to disk.
   * Serializes writes and clears the stored default collection ID before updating when the
   * organization changes or is reset to `null`.
   * @param value The organization ID, or `null` for the personal vault.
   * @param userId Optional target user ID; defaults to the active user and no-ops when logged out.
   */
  abstract setDefaultItemOrganizationId(
    value: OrganizationId | null,
    userId?: UserId,
  ): Promise<void>;
  /**
   * Saves the preferred default collection ID for newly created vault items to disk.
   * Ignores non-null values (and clears any stale collection ID) when no default organization is set.
   * @param value The collection ID, or `null` for no default collection.
   * @param userId Optional target user ID; defaults to the active user and no-ops when logged out.
   */
  abstract setDefaultItemCollectionId(value: CollectionId | null, userId?: UserId): Promise<void>;
}
