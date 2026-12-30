import { VAULT_SETTINGS_DISK, KeyDefinition, UserKeyDefinition } from "../../../platform/state";
import { CollectionId, OrganizationId } from "../../../types/guid";

export const USER_ENABLE_PASSKEYS = new KeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "enablePasskeys",
  {
    deserializer: (obj) => obj,
  },
);

export const SHOW_CARDS_CURRENT_TAB = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showCardsCurrentTab",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

export const SHOW_IDENTITIES_CURRENT_TAB = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showIdentitiesCurrentTab",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

export const SHOW_AT_RISK_PASSWORD_NOTIFICATIONS = new UserKeyDefinition<boolean>(
  VAULT_SETTINGS_DISK,
  "showAtRiskPasswordNotifications",
  {
    deserializer: (obj) => obj,
    clearOn: [], // do not clear user settings
  },
);

/** Per-user default organization ID for newly created vault items (`null` for personal vault). */
export const DEFAULT_ITEM_ORGANIZATION_ID = new UserKeyDefinition<OrganizationId | null>(
  VAULT_SETTINGS_DISK,
  "defaultItemOrganizationId",
  {
    deserializer: (obj) => obj,
    clearOn: ["logout"], // clear on hard logout; preserve across lock/timeout
  },
);

/** Per-user default collection ID for newly created items within the default organization. */
export const DEFAULT_ITEM_COLLECTION_ID = new UserKeyDefinition<CollectionId | null>(
  VAULT_SETTINGS_DISK,
  "defaultItemCollectionId",
  {
    deserializer: (obj) => obj,
    clearOn: ["logout"], // clear on hard logout; preserve across lock/timeout
  },
);
