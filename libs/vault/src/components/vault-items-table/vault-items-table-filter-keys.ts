import { CipherType } from "@bitwarden/common/vault/enums";
import {
  CipherViewLike,
  CipherViewLikeUtils,
} from "@bitwarden/common/vault/utils/cipher-view-like-utils";

/**
 * The `key` values for each filter chip in the vault table.
 * Export these so consumers (the guard, deep-link builders) can reference them
 * without coupling to string literals that diverge over time.
 */
export const VAULT_FILTER_KEYS = Object.freeze({
  type: "type",
  favorites: "favorites",
  vault: "vault",
  myItems: "myItems",
  sharedFolder: "sharedFolder",
  folder: "folder",
  search: "search",
} as const);

/** The Type chip's value for logins with a passkey — see {@link TYPE_SUBSETS}. */
export const PASSKEY_TYPE_FILTER = "passkey";

/**
 * A subset of one cipher type. Selecting the type selects its subsets too, which still reads as
 * every cipher of the type.
 */
export type TypeSubset = {
  /** The chip value, and so the `vault.type` URL param. */
  readonly value: string;
  /** The cipher type it nests under. It only ever matches ciphers of this type. */
  readonly parent: CipherType;
  /** i18n key for the option's label. */
  readonly labelKey: string;
  /** Whether a cipher of the {@link parent} type belongs to the subset. */
  readonly matches: (cipher: CipherViewLike) => boolean;
};

/**
 * Every {@link TypeSubset} the Type chip offers. The chip's options, its filter, its option
 * counts and the legacy URL redirect all read this one list, so adding an entry (and its i18n key
 * in each client) is all a new subset takes.
 */
export const TYPE_SUBSETS = [
  {
    value: PASSKEY_TYPE_FILTER,
    parent: CipherType.Login,
    labelKey: "typePasskey",
    matches: CipherViewLikeUtils.hasFido2Credentials,
  },
] as const satisfies readonly TypeSubset[];

/** A {@link TYPE_SUBSETS} value. */
export type TypeSubsetValue = (typeof TYPE_SUBSETS)[number]["value"];

/** A Type chip option: a cipher type, or a {@link TypeSubsetValue}. */
export type VaultTypeFilterValue = CipherType | TypeSubsetValue;

/** The {@link TYPE_SUBSETS} nested under `type`, in list order. */
export function typeSubsetsOf(type: CipherType): readonly (typeof TYPE_SUBSETS)[number][] {
  return TYPE_SUBSETS.filter((subset) => subset.parent === type);
}

/** The shape of {@link BitTableV2Component.filterValues} for this table. */
export type VaultItemsTableFilters = {
  /**
   * Reserved key — the table adopts a projected `bit-search` under it automatically. It carries the
   * term for seeding, URL sync, and Clear all, but matching runs through `SearchService` rather
   * than off this value — see {@link VaultItemsTableComponent.filter}.
   */
  search?: string;
  /**
   * Cipher types and/or {@link TYPE_SUBSETS} values. Multi-select: a cipher matches any
   * selected value.
   */
  type?: VaultTypeFilterValue[];
  favorites?: boolean;
  /** Organization ids, or {@link MY_VAULT}. Multi-select: a cipher matches any selected value. */
  vault?: string[];
  /** Whether the cipher belongs to the organization's "My items" collection. */
  myItems?: boolean;
  /** Collection ids. Multi-select: a cipher matches any selected collection. */
  sharedFolder?: string[];
  /** Folder ids, or {@link NO_FOLDER}. Multi-select: a cipher matches any selected value. */
  folder?: string[];
};

/**
 * Keys the table uses itself: the chips, `bit-table-v2`'s sort and pagination params. A contributed
 * filter (`VAULT_ITEM_FILTER`) must not use one of them.
 */
export const VAULT_RESERVED_FILTER_KEYS: ReadonlySet<string> = new Set([
  ...Object.values(VAULT_FILTER_KEYS),
  "sort",
  "direction",
  "page",
  "pageSize",
]);
