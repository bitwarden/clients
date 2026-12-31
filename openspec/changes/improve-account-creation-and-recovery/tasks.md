# Tasks

"Score it" means, in the form-corpus checkout beside this one, comparing with the result before the rule:

```sh
CLIENTS_DIR=../clients npm run score:clients -- scoring \
  --against data/reports/scoring/<before>.json --out data/reports/scoring/<after>.json
```

A line marked `-` is a loss, unless it is an `automatic` one on a form for a new account, see Results in design.md. The rule stays only if there is none, see Decision 1. Never score `test`. Results name reported sites, so they stay in `data/` and no site is named in this repository.

## 1. Before starting

- [x] 1.1 Score `heuristics` and `scoring` on top of `fix-single-cue-offers`; verify the figures in design.md or update them
- [x] 1.2 Look at the reasons for the 4 misses on T1 with `explainFields`; verify that design.md names the cause of each and says whether a rule here covers it

## 2. Rules, one commit each

For each: write the scenarios as tests in `signals.spec.ts` or `classifier.spec.ts` with made-up page details, see them fail, add the rule, score it, note the figures under Results in this change's `design.md`, and describe the rule in `field-scoring/design.md`.

- [x] 2.1 Routes after "#"; verify the scenarios of "Route after the hash" and score it
- [x] 2.2 A signal for a sign-up address; verify the scenarios of "Lone email on a sign-up address" and score it
- [x] 2.3 A confirmed password; verify the scenarios of "Password asked for twice" and score it
- [x] 2.4 A wrong `current-password`; verify the scenarios of "Wrong declaration of a current password" and score it
- [x] 2.5 "Find" beside an account; verify the scenarios of "Finding an account" and score it
- [x] 2.6 Accounts without a password; verify the scenarios of "New account without a password" and score it
- [x] 2.7 Recovery wording around a lone field; verify the scenarios of "Recovery wording beside a lone email" and score it

## 3. Checks

- [x] 3.1 Verify the goals in design.md on all tiers
- [x] 3.2 Verify that both flags off give the same answers and fills: score `heuristics` with `--same` against 1.1
- [x] 3.3 Run ESLint and Prettier on the changed files, `pnpm run test:types` and `pnpm test apps/browser/src/autofill`

## 4. Fresh check

- [ ] 4.1 Cesar captures and labels about 20 new sites in form-corpus (Decision 8); verify that none of them has labels from before
- [ ] 4.2 Score `heuristics` and `scoring` on the new sites before any further change; verify that the figures for these sites alone are in design.md

## Workflow follow-up

- Apply and archive `fix-single-cue-offers` before this change. Both touch `signals.ts` and `vocabulary.ts`.
- Decide about scoring `test` and the menu flag from the figures of 4.2.
