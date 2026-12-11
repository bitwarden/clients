import { Policy } from "../../admin-console/models/domain/policy";
import { OrganizationId } from "../../types/guid";
import { WhoCanAccessType } from "../models/send-who-can-access-type";

/** The deletion interval mandated by Send Controls policy and the organization that mandated it. */
export type SendControlsDeletionPolicy = {
  /** The number of hours after creation that a Send must be deleted. */
  deletionHours: number;
  /** The organization whose policy supplied `deletionHours`. */
  organizationId: OrganizationId;
};

const whoCanAccessTypes: ReadonlySet<unknown> = new Set(Object.values(WhoCanAccessType));

function isWhoCanAccessType(value: unknown): value is WhoCanAccessType {
  return whoCanAccessTypes.has(value);
}

/**
 * Resolves the Send authentication requirement across all of the user's Send Controls policies.
 * The most restrictive requirement wins: email verification, then password, then any.
 *
 * @param policies the Send Controls policies that apply to the user
 * @returns the effective requirement, or `null` when no policy specifies one
 */
export function effectiveWhoCanAccess(
  policies: Policy[] | null | undefined,
): WhoCanAccessType | null {
  let effective: WhoCanAccessType | null = null;
  for (const policy of policies ?? []) {
    const whoCanAccess: unknown = policy.data?.whoCanAccess;
    if (!isWhoCanAccessType(whoCanAccess)) {
      continue;
    }
    // WhoCanAccessType values are ordered from least to most restrictive
    if (effective == null || whoCanAccess > effective) {
      effective = whoCanAccess;
    }
  }
  return effective;
}

/**
 * Resolves the email domains Send recipients may belong to across all of the user's Send Controls
 * policies. Every domain allowed by any policy is allowed.
 *
 * @param policies the Send Controls policies that apply to the user
 * @returns the trimmed, lowercased, de-duplicated and sorted domains, or `null` when no policy
 *   specifies any
 */
export function effectiveAllowedDomains(policies: Policy[] | null | undefined): string[] | null {
  const domains = new Set<string>();
  for (const policy of policies ?? []) {
    const raw: unknown = policy.data?.allowedDomains;
    if (typeof raw !== "string") {
      continue;
    }
    for (const domain of raw.split(",")) {
      const normalized = domain.trim().toLowerCase();
      if (normalized.length > 0) {
        domains.add(normalized);
      }
    }
  }
  return domains.size > 0 ? [...domains].sort() : null;
}

/**
 * Resolves the Send deletion interval across all of the user's Send Controls policies.
 * The shortest interval wins; when several policies mandate it, the first of them supplies the
 * organization.
 *
 * @param policies the Send Controls policies that apply to the user
 * @returns the effective deletion interval and its organization, or `null` when no policy
 *   specifies one
 */
export function effectiveDeletionPolicy(
  policies: Policy[] | null | undefined,
): SendControlsDeletionPolicy | null {
  let effective: SendControlsDeletionPolicy | null = null;
  for (const policy of policies ?? []) {
    const deletionHours: unknown = policy.data?.deletionHours;
    if (typeof deletionHours !== "number" || !Number.isFinite(deletionHours)) {
      continue;
    }
    if (effective == null || deletionHours < effective.deletionHours) {
      effective = { deletionHours, organizationId: policy.organizationId };
    }
  }
  return effective;
}
