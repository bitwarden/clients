# Tasks

"Score it" means, in the form-corpus checkout beside this one, comparing with the result before the rule:

```sh
CLIENTS_DIR=../clients npm run score:clients -- scoring \
  --against data/reports/scoring/<before>.json --out data/reports/scoring/<after>.json
```

A line marked `-` is a loss. The rule stays only if there is none, see Decision 1. Never score `test`. Results name reported sites, so they stay in `data/` and no site is named in this repository.

## 1. Before starting

- [x] 1.1 Cesar decides the label of the postcode finder in form-corpus (Decision 7); verify that its label file says what was decided
- [x] 1.2 Score `heuristics` and `scoring` as the starting point; verify 9 and 10 unwanted offers, or update the figures in design.md

## 2. Rules, one commit each

For each: write the scenarios as tests in `signals.spec.ts` or `classifier.spec.ts` with made-up page details, see them fail, add the rule, score it, note the figures under Results in this change's `design.md`, and describe the rule in `field-scoring/design.md`.

- [x] 2.1 Name of a thing: tried, scored and left out, because it lost a right offer. See Results in design.md
- [x] 2.2 One `autocomplete` value on several dropdowns; verify the scenarios of "Autocomplete shared by several dropdowns" and score it
- [x] 2.3 No email in a dropdown; verify the scenario of "Email in a dropdown" and score it
- [x] 2.4 No expiry date with a day; verify the scenarios of "Dates with a day" and score it
- [x] 2.5 Code of something else with a plain name; verify the scenarios of "Codes in context" and score it
- [ ] 2.6 Address lookups; verify the scenarios of "Labels that ask to search" and score it

## 3. Checks

- [ ] 3.1 Verify the goals in design.md on all tiers
- [ ] 3.2 Verify that both flags off give the same answers and fills: score `heuristics` with `--same` against 1.2
- [ ] 3.3 Run ESLint and Prettier on the changed files, `pnpm run test:types` and `pnpm test apps/browser/src/autofill`

## Workflow follow-up

- Archive `reduce-unwanted-menu-offers` before this change. Its task 2.4 is still open.
- Continue with `improve-account-creation-and-recovery`, which touches the same files.
