/**
 * Type tests: each `@ts-expect-error` fails the type check if the line below it compiles.
 *
 * Not named `.spec.ts`, because Jest does not check types and `pnpm run test:types` skips the
 * browser's spec files. Nothing imports this file, so it is not part of any bundle.
 */
import { WeightOverrideTable, WeightTable } from "./weight-table";
import { FittedWeights } from "./weights";

const { sources, roleStart, forms } = FittedWeights;
const sourcesWithoutLabel: Omit<typeof sources, "label"> = sources;
const rolesWithoutUsername: Omit<typeof roleStart, "username"> = roleStart;
const formsWithoutSearch: Omit<typeof forms, "search"> = forms;
const { search } = forms;
const searchWithoutNoPassword: Omit<typeof search, "noPassword"> = search;

export const fittedWeightTypeTests = [
  FittedWeights satisfies WeightTable,

  // @ts-expect-error -- a field signal has no weight
  { ...FittedWeights, sources: sourcesWithoutLabel } satisfies WeightTable,
  // @ts-expect-error -- a role has no starting value
  { ...FittedWeights, roleStart: rolesWithoutUsername } satisfies WeightTable,
  // @ts-expect-error -- a form category has no weights
  { ...FittedWeights, forms: formsWithoutSearch } satisfies WeightTable,
  {
    ...FittedWeights,
    // @ts-expect-error -- a form signal has no weight in one category
    forms: { ...formsWithoutSearch, search: searchWithoutNoPassword },
  } satisfies WeightTable,

  // @ts-expect-error -- unknown field signal
  { ...FittedWeights, sources: { ...FittedWeights.sources, lable: 1 } } satisfies WeightTable,
  // @ts-expect-error -- unknown role
  { ...FittedWeights, roleStart: { ...FittedWeights.roleStart, user: 1 } } satisfies WeightTable,
  // @ts-expect-error -- unknown form category
  { ...FittedWeights, forms: { ...FittedWeights.forms, login: search } } satisfies WeightTable,
  {
    ...FittedWeights,
    // @ts-expect-error -- unknown form signal
    forms: { ...FittedWeights.forms, search: { ...search, noPasswords: 1 } },
  } satisfies WeightTable,
];

const edit = { value: 1, reason: "test" };

export const weightOverrideTypeTests = [
  {} satisfies WeightOverrideTable,
  {
    sources: { label: edit },
    roleStart: { username: edit },
    forms: { search: { noPassword: edit } },
  } satisfies WeightOverrideTable,

  // @ts-expect-error -- unknown field signal
  { sources: { lable: edit } } satisfies WeightOverrideTable,
  // @ts-expect-error -- unknown role
  { roleStart: { user: edit } } satisfies WeightOverrideTable,
  // @ts-expect-error -- unknown form category
  { forms: { login: { noPassword: edit } } } satisfies WeightOverrideTable,
  // @ts-expect-error -- unknown form signal
  { forms: { search: { noPasswords: edit } } } satisfies WeightOverrideTable,

  // @ts-expect-error -- a field signal's override has no reason
  { sources: { label: { value: 1 } } } satisfies WeightOverrideTable,
  // @ts-expect-error -- a role's override has no reason
  { roleStart: { username: { value: 1 } } } satisfies WeightOverrideTable,
  // @ts-expect-error -- a form signal's override has no reason
  { forms: { search: { noPassword: { value: 1 } } } } satisfies WeightOverrideTable,
];
