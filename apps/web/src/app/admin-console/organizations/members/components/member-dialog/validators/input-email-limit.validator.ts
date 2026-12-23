import { AbstractControl, ValidationErrors, ValidatorFn } from "@angular/forms";

import { Organization } from "@bitwarden/common/admin-console/models/domain/organization";
import { ProductTierType } from "@bitwarden/common/billing/enums";

import { parseCommaSeparatedEmails } from "./parse-comma-separated-emails";

export function isDynamicSeatPlan(productTierType: ProductTierType): boolean {
  return !isFixedSeatPlan(productTierType);
}

export function isFixedSeatPlan(productTierType: ProductTierType): boolean {
  switch (productTierType) {
    case ProductTierType.Free:
    case ProductTierType.Families:
    case ProductTierType.TeamsStarter:
      return true;
    default:
      return false;
  }
}

/**
 * Arbitrary limit on the number of email addresses the invite input accepts in a single submission.
 */
export const emailBatchLimit = 20;

/**
 * Returns true when self-serve subscription changes are blocked and the organization has a seat
 * count. No seats can be added while blocked, so that seat count caps invites even on a
 * dynamic-seat plan.
 */
export function isSeatCountCappedWhileBlocked(
  organization: Organization,
  subscriptionChangesBlocked: boolean,
): boolean {
  return subscriptionChangesBlocked && organization.seats != null;
}

/**
 * Returns true when the organization's seat count caps how many members can be invited: always on a
 * fixed-seat plan, and on a dynamic-seat plan while it can't add seats (see
 * `isSeatCountCappedWhileBlocked`).
 */
export function isSeatLimitedForInvites(
  organization: Organization,
  subscriptionChangesBlocked: boolean,
): boolean {
  return (
    !isDynamicSeatPlan(organization.productTierType) ||
    isSeatCountCappedWhileBlocked(organization, subscriptionChangesBlocked)
  );
}

/**
 * Returns the maximum number of unique emails an admin may submit in a single invite operation.
 *
 * @remarks Business rules:
 * - Dynamic-seat plans (Teams, Enterprise, etc.) can auto-purchase seats on demand, so remaining
 *   seat count is irrelevant. These plans always allow up to 20 emails per batch.
 * - While self-serve subscription changes are blocked, a dynamic-seat plan can't add seats, so it
 *   is clamped to its remaining seats like a fixed-seat plan (see `isSeatCountCappedWhileBlocked`).
 * - Fixed-seat plans (Free, Families, TeamsStarter) have a hard seat cap encoded in
 *   `organization.seats`, so the limit is clamped to however many seats are still available.
 *   No per-plan overrides are needed here — the remaining-seats calculation handles every fixed
 *   plan automatically (e.g. a TeamsStarter org already has `organization.seats = 10`).
 * - For any fixed-seat plan the limit floors at 0 when the org is already oversubscribed
 *   (occupiedSeatCount > seats). `inputEmailLimitValidator` uses this value directly; passing
 *   `existingEmails` ensures that re-inviting an already-accepted member is still permitted
 *   (no new seat is consumed) even when the org is at full capacity.
 */
export function getEmailBatchLimit(
  organization: Organization,
  occupiedSeatCount: number,
  subscriptionChangesBlocked: boolean = false,
): number {
  if (!isSeatLimitedForInvites(organization, subscriptionChangesBlocked)) {
    return emailBatchLimit;
  }

  const remainingSeats = (organization.seats ?? 0) - occupiedSeatCount;
  return Math.min(emailBatchLimit, Math.max(0, remainingSeats));
}

/**
 * Returns true when the organization's remaining seats — rather than the per-submission batch size —
 * are what cap the number of emails the admin may enter. The two cases warrant different validation
 * messages: running out of seats is resolved by upgrading the plan, whereas exceeding the batch size
 * is resolved by submitting the invites in more than one batch.
 */
export function isSeatConstrainedEmailBatch(
  organization: Organization,
  occupiedSeatCount: number,
  subscriptionChangesBlocked: boolean = false,
): boolean {
  return (
    getEmailBatchLimit(organization, occupiedSeatCount, subscriptionChangesBlocked) <
    emailBatchLimit
  );
}

function getUniqueInputEmails(control: AbstractControl, existingEmails: string[] = []): string[] {
  const emails = parseCommaSeparatedEmails(control.value);
  const uniqueEmails: string[] = Array.from(new Set(emails));

  if (existingEmails.length === 0) {
    return uniqueEmails;
  }

  const existingEmailsSet = new Set(existingEmails);
  return uniqueEmails.filter((email) => !existingEmailsSet.has(email));
}

/**
 * Ensure the number of unique emails in an input does not exceed the allowed maximum.
 * @param maxEmailsCount The maximum number of emails allowed
 * @param getErrorMessage A callback function that generates the error message. It takes the `maxEmailsCount` as a parameter.
 * @param existingEmails Optional list of already-member email addresses to exclude from the count.
 *   Emails belonging to existing members do not consume additional seats, so they should not
 *   count toward the batch limit.
 * @returns A function that validates an `AbstractControl` and returns `ValidationErrors` or `null`
 */
export function inputEmailLimitValidator(
  maxEmailsCount: number,
  getErrorMessage: (maxEmailsCount: number) => string,
  existingEmails: string[] = [],
): ValidatorFn {
  return (control: AbstractControl): ValidationErrors | null => {
    if (!control.value?.trim()) {
      return null;
    }

    const uniqueNewEmails = getUniqueInputEmails(control, existingEmails);

    if (uniqueNewEmails.length <= maxEmailsCount) {
      return null;
    }

    return { tooManyEmails: { message: getErrorMessage(maxEmailsCount) } };
  };
}
