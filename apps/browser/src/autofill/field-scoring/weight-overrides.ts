import { WeightOverrideTable } from "./weight-table";

/**
 * Weights set by hand. They win over `weights.ts` and survive when that file is regenerated.
 *
 * Give each one the reason for it:
 *
 *   sources: { label: { value: 3.0, reason: "Labels are more reliable than names on ..." } },
 */
export const WeightOverrides = {} as const satisfies WeightOverrideTable;
