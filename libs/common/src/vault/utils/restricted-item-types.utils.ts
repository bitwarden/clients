import { TranslationService } from "../../platform/abstractions/translation.service";
import { CipherType, isCipherType } from "../enums/cipher-type";
import type { RestrictedCipherType } from "../services/restricted-item-types.service";

/**
 * Reads the restricted cipher types from the `data` of a `PolicyType.RestrictedItemTypes` policy.
 *
 * Before flag pm-32009-new-item-types is/was turned on, this was always unset and defaulted to `[Card]`
 * enforcement if the policy was active, as this was the only option. After activation, policies
 * will begin storing a `restrictedTypes` field containing the types to restrict by number.
 */
export function getRestrictedItemTypes(data: unknown): CipherType[] {
  if (
    typeof data === "object" &&
    data !== null &&
    "restrictedTypes" in data &&
    Array.isArray(data.restrictedTypes)
  ) {
    const types = data.restrictedTypes.filter(isCipherType);
    return Array.from(new Set(types));
  }

  return [CipherType.Card];
}

/** Lowercase plural name of each item type, for use inside a sentence that lists several of them. */
const RESTRICTED_ITEM_TYPE_NAME_KEYS: Record<CipherType, string> = {
  [CipherType.Login]: "importRestrictedTypeLogin",
  [CipherType.SecureNote]: "importRestrictedTypeSecureNote",
  [CipherType.Card]: "importRestrictedTypeCard",
  [CipherType.Identity]: "importRestrictedTypeIdentity",
  [CipherType.SshKey]: "importRestrictedTypeSshKey",
  [CipherType.BankAccount]: "importRestrictedTypeBankAccount",
  [CipherType.DriversLicense]: "importRestrictedTypeDriversLicense",
  [CipherType.Passport]: "importRestrictedTypePassport",
};

/**
 * The item types an organization's "Remove item types" policy restricts, in cipher type order.
 * Empty when the organization has no such policy.
 */
export function restrictedItemTypesForOrganization(
  restricted: readonly RestrictedCipherType[],
  organizationId: string,
): CipherType[] {
  return restricted
    .filter((r) => !r.allowViewOrgIds.includes(organizationId))
    .map((r) => r.cipherType)
    .sort((a, b) => a - b);
}

/**
 * Builds a sentence naming an organization and the item types it restricts, such as
 * "Acme doesn't allow you to import cards and passports."
 *
 * @param messageKey An i18n key with `$ORGANIZATION$` and `$ITEM_TYPES$` placeholders.
 */
export function restrictedItemTypesMessage(
  i18nService: TranslationService,
  messageKey: string,
  organizationName: string,
  types: readonly CipherType[],
): string {
  const typeNames = types.map((type) => i18nService.t(RESTRICTED_ITEM_TYPE_NAME_KEYS[type]));
  const list = new Intl.ListFormat(i18nService.translationLocale || undefined, {
    style: "long",
    type: "conjunction",
  }).format(typeNames);
  return i18nService.t(messageKey, organizationName, list);
}
