import { FieldRole, FieldSignal, FormCategory, FormSignal } from "./types";

/**
 * Every weight the classifier uses. All of them are required, so adding a signal, role or
 * category fails the type check until it has a weight.
 *
 * Weights add up to a score. Each point multiplies the odds by about 2.7.
 */
export type WeightTable = {
  /** Where the weights come from. Never names a site or holds page content. */
  origin: {
    /** The date the weights were set, as YYYY-MM-DD. */
    generatedAt: string;
    /** The version of the labels the weights were fitted to. */
    labelSet: string;
  };
  /** How much each field signal counts, the same for every role. */
  sources: Record<FieldSignal, number>;
  /** The score each role starts with. `none` starts highest, so other roles have to beat it. */
  roleStart: Record<FieldRole, number>;
  /** How much each form signal counts, per form category. */
  forms: Record<FormCategory, Record<FormSignal, number>>;
};

/** A weight set by hand, and why. */
export type WeightOverride = { value: number; reason: string };

/** Hand edits to a {@link WeightTable}. Holds only the weights to change. */
export type WeightOverrideTable = {
  sources?: Partial<Record<FieldSignal, WeightOverride>>;
  roleStart?: Partial<Record<FieldRole, WeightOverride>>;
  forms?: Partial<Record<FormCategory, Partial<Record<FormSignal, WeightOverride>>>>;
};

/** Combines both tables. An override wins over the fitted weight; neither table is changed. */
export function applyWeightOverrides(
  fitted: WeightTable,
  overrides: WeightOverrideTable,
): WeightTable {
  const forms = { ...fitted.forms };
  for (const category of Object.keys(forms) as FormCategory[]) {
    forms[category] = overrideGroup(fitted.forms[category], overrides.forms?.[category]);
  }

  return {
    origin: fitted.origin,
    sources: overrideGroup(fitted.sources, overrides.sources),
    roleStart: overrideGroup(fitted.roleStart, overrides.roleStart),
    forms,
  };
}

function overrideGroup<Name extends string>(
  fitted: Record<Name, number>,
  overrides: Partial<Record<Name, WeightOverride>> = {},
): Record<Name, number> {
  const weights = { ...fitted };
  for (const name of Object.keys(overrides) as Name[]) {
    const override = overrides[name];
    if (override) {
      weights[name] = override.value;
    }
  }
  return weights;
}
