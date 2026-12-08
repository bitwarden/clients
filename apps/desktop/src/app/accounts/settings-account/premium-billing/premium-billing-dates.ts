import { SubscriptionResponse } from "@bitwarden/common/billing/models/response/subscription.response";

export const PremiumDateKind = Object.freeze({
  Renews: "renews",
  Ends: "ends",
  Expires: "expires",
} as const);
export type PremiumDateKind = (typeof PremiumDateKind)[keyof typeof PremiumDateKind];

export type PremiumDate = { kind: PremiumDateKind; date: string; amount?: number };

/** i18n key for each kind of date line, with the date as the single placeholder. */
export const premiumDateKeys: Readonly<Record<PremiumDateKind, string>> = Object.freeze({
  [PremiumDateKind.Renews]: "premiumRenewsOnVfo1",
  [PremiumDateKind.Ends]: "premiumEndsOnVfo1",
  [PremiumDateKind.Expires]: "premiumExpiresOnVfo1",
});

/** True when a cloud subscription is still running but set to end at the period end. */
export function isPendingCancellation(response: SubscriptionResponse | null): boolean {
  const subscription = response?.subscription;
  if (subscription == null) {
    return false;
  }
  return (
    (subscription.status === "active" || subscription.status === "trialing") &&
    (subscription.cancelAtEndDate || subscription.cancelled)
  );
}

/** True when the cloud subscription can no longer be reinstated or changed in place. */
export function isTerminal(response: SubscriptionResponse | null): boolean {
  const status = response?.subscription?.status;
  return (
    status === "canceled" ||
    status === "incomplete" ||
    status === "incomplete_expired" ||
    status === "unpaid"
  );
}

/** The one date worth showing next to the Premium status, if the server returned one. */
export function premiumDate(
  response: SubscriptionResponse | null,
  selfHost: boolean,
): PremiumDate | null {
  if (response == null) {
    return null;
  }
  if (selfHost) {
    return response.expiration
      ? { kind: PremiumDateKind.Expires, date: response.expiration }
      : null;
  }
  const subscription = response.subscription;
  if (subscription?.periodEndDate && (isPendingCancellation(response) || isTerminal(response))) {
    return { kind: PremiumDateKind.Ends, date: subscription.periodEndDate };
  }
  if (response.upcomingInvoice?.date) {
    return {
      kind: PremiumDateKind.Renews,
      date: response.upcomingInvoice.date,
      amount: response.upcomingInvoice.amount,
    };
  }
  return response.expiration ? { kind: PremiumDateKind.Expires, date: response.expiration } : null;
}
