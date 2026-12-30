import { WeightOverrideTable } from "./weight-table";

/**
 * Weights set by hand. They win over `weights.ts` and survive when that file is regenerated.
 *
 * Give each one the reason for it:
 *
 *   sources: { label: { value: 3.0, reason: "Labels are more reliable than names on ..." } },
 */
export const WeightOverrides = {
  forms: {
    "account-login": {
      hasCodeField: {
        value: 3.5,
        reason:
          "A lone code field is the second step of a login. With 2 it is a close call, and other " +
          "forms no longer offer a login on a code.",
      },
    },
  },
} as const satisfies WeightOverrideTable;
