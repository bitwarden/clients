import type AutofillPageDetails from "../models/autofill-page-details";

import { fillTypeFor } from "./fill-type-table";
import { extractSignals, groupFields, RolesBySignal } from "./signals";
import {
  FieldRole,
  FieldRoles,
  FieldSignal,
  FieldSignals,
  FillType,
  FillTypes,
  FormCategories,
  FormCategory,
  FormSignal,
} from "./types";
import { WeightOverrides } from "./weight-overrides";
import { applyWeightOverrides, WeightTable } from "./weight-table";
import { FittedWeights } from "./weights";

/** How probable each answer is for one field. Each set of probabilities adds up to 1. */
export type FieldClassification = {
  /** What the field holds. */
  roles: Record<FieldRole, number>;
  /** What the field's form is for. The same for every field of a group. */
  categories: Record<FormCategory, number>;
  /** The kind of vault item the field wants, which follows from the two above. */
  fillTypes: Record<FillType, number>;
};

/** What a signal added to a score. `start` is the score a role has without any evidence. */
export type Contribution<Signal extends string> = {
  signal: Signal | "start";
  contribution: number;
};

/** A score and everything that went into it. The contributions add up to the score. */
export type ScoreExplanation<Signal extends string> = {
  score: number;
  contributions: Contribution<Signal>[];
};

/** Why a field was classified as it was. Names signals only, never text from the page. */
export type FieldExplanation = {
  roles: Record<FieldRole, ScoreExplanation<FieldSignal>>;
  categories: Record<FormCategory, ScoreExplanation<FormSignal>>;
};

const allRoles = Object.values(FieldRoles);
const allCategories = Object.values(FormCategories);
const allFieldSignals = Object.values(FieldSignals);
const allFillTypes = Object.values(FillTypes);
const positionOfRole: ReadonlyMap<FieldRole, number> = new Map(
  allRoles.map((role, position) => [role, position]),
);

const Weights: WeightTable = applyWeightOverrides(FittedWeights, WeightOverrides);

/**
 * Classifies every field of a frame, keyed by `opid`. Reads only the page details passed in and
 * never a field's value.
 *
 * @param weights - Replaces the weights in use, to fit or compare weights.
 */
export function classifyFields(
  pageDetails: AutofillPageDetails,
  weights: WeightTable = Weights,
): Map<string, FieldClassification> {
  const classifications = new Map<string, FieldClassification>();
  for (const group of groupFields(pageDetails)) {
    const { form, fields } = extractSignals(group);
    const explained = explainCategories(form, weights);
    const ofCategories = softmax(allCategories.map((category) => explained[category].score));
    const categories = recordOf(allCategories, ofCategories);
    const shares = fillTypeShares(categories);
    for (const [{ opid }, rolesBySignal] of fields) {
      const ofRoles = softmax(scoreRoles(rolesBySignal, weights));
      classifications.set(opid, {
        roles: recordOf(allRoles, ofRoles),
        categories,
        fillTypes: recordOf(allFillTypes, combine(shares, ofRoles)),
      });
    }
  }
  return classifications;
}

/** Reports what led to the classification of every field of a frame, keyed by `opid`. */
export function explainFields(
  pageDetails: AutofillPageDetails,
  weights: WeightTable = Weights,
): Map<string, FieldExplanation> {
  const explanations = new Map<string, FieldExplanation>();
  for (const group of groupFields(pageDetails)) {
    const { form, fields } = extractSignals(group);
    const categories = explainCategories(form, weights);
    for (const [{ opid }, rolesBySignal] of fields) {
      explanations.set(opid, { roles: explainRoles(rolesBySignal, weights), categories });
    }
  }
  return explanations;
}

/**
 * Reports what led to a field's classification, or `undefined` when no field has this `opid`. Use
 * `explainFields` for more than one field of a page.
 */
export function explainField(
  pageDetails: AutofillPageDetails,
  opid: string,
  weights: WeightTable = Weights,
): FieldExplanation | undefined {
  return explainFields(pageDetails, weights).get(opid);
}

/** The name with the highest probability, or the first of them on a tie. */
export function mostProbable<Name extends string>(probabilities: Record<Name, number>): Name {
  const names = Object.keys(probabilities) as Name[];
  return names.reduce((best, name) => (probabilities[name] > probabilities[best] ? name : best));
}

/**
 * The scores of {@link explainRoles} without the contributions, in the order of `allRoles`. Every
 * field of every page goes through here, so it visits only the roles that a signal speaks for.
 */
function scoreRoles(rolesBySignal: RolesBySignal, { sources, roleStart }: WeightTable): number[] {
  const scores = allRoles.map((role) => roleStart[role]);
  for (const signal of allFieldSignals) {
    for (const role of rolesBySignal[signal]) {
      scores[positionOfRole.get(role)!] += sources[signal];
    }
  }
  return scores;
}

function explainRoles(
  rolesBySignal: RolesBySignal,
  { sources, roleStart }: WeightTable,
): FieldExplanation["roles"] {
  return mapToRecord(allRoles, (role) =>
    addUp<FieldSignal>([
      { signal: "start", contribution: roleStart[role] },
      ...allFieldSignals
        .filter((signal) => rolesBySignal[signal].has(role))
        .map((signal) => ({ signal, contribution: sources[signal] })),
    ]),
  );
}

function explainCategories(
  present: ReadonlySet<FormSignal>,
  { forms }: WeightTable,
): FieldExplanation["categories"] {
  return mapToRecord(allCategories, (category) =>
    addUp<FormSignal>(
      [...present].map((signal) => ({ signal, contribution: forms[category][signal] })),
    ),
  );
}

function addUp<Signal extends string>(
  contributions: Contribution<Signal>[],
): ScoreExplanation<Signal> {
  return {
    score: contributions.reduce((score, { contribution }) => score + contribution, 0),
    contributions,
  };
}

/** Turns scores into probabilities. */
function softmax(scores: readonly number[]): number[] {
  // Measured from the highest score, so that no exponential overflows.
  const highest = Math.max(...scores);
  const odds = scores.map((score) => Math.exp(score - highest));
  const total = odds.reduce((sum, value) => sum + value, 0);
  return odds.map((value) => value / total);
}

/**
 * How probable each fill type is for a field that is certain to have a given role: a list for each
 * of `allFillTypes`, in the order of `allRoles`. The categories are the same for a whole group, so
 * this has to be worked out only once for it.
 */
function fillTypeShares(categories: FieldClassification["categories"]): number[][] {
  return allFillTypes.map((fillType) =>
    allRoles.map((role) =>
      allCategories.reduce(
        (share, category) =>
          fillTypeFor(category, role) === fillType ? share + categories[category] : share,
        0,
      ),
    ),
  );
}

/** Adds up every pair of category and role that leads to the same fill type. */
function combine(shares: readonly number[][], ofRoles: readonly number[]): number[] {
  return shares.map((share) => share.reduce((sum, value, role) => sum + value * ofRoles[role], 0));
}

function recordOf<Name extends string>(
  names: readonly Name[],
  values: readonly number[],
): Record<Name, number> {
  const record = {} as Record<Name, number>;
  names.forEach((name, position) => {
    record[name] = values[position];
  });
  return record;
}

function mapToRecord<Name extends string, Value>(
  names: readonly Name[],
  valueOf: (name: Name) => Value,
): Record<Name, Value> {
  return Object.fromEntries(names.map((name) => [name, valueOf(name)])) as Record<Name, Value>;
}
