---
name: remove-ts-strict-ignore
description: Removes @ts-strict-ignore suppressions from Bitwarden clients files and fixes the resulting type errors with no observable behavior changes. Use when asked to migrate a file or directory to ts-strict, remove ts-strict-ignore, fix typescript-strict-plugin errors, or triage ts-strict work into tickets. DO NOT invoke for general TypeScript type errors in files that are already strict-compliant.
allowed-tools:
  - Bash(git diff:*)
  - Bash(git log:*)
  - Bash(git show:*)
  - Bash(pnpm run test:types:*)
  - Bash(pnpm exec nx lint:*)
  - Bash(pnpm exec nx show projects)
  - Bash(pnpm exec nx test:*)
  - Bash(pnpm exec tsc-strict:*)
  - Edit
  - Glob
  - Grep
  - Read
  - Write
---

# Remove @ts-strict-ignore

Bitwarden's clients repo migrates to strict TypeScript file-by-file. Files opt out with a
`@ts-strict-ignore` comment at the top; `typescript-strict-plugin` enforces strictness on
everything else. This skill removes a suppression and fixes the fallout.

## Prime directive

**No observable behavior changes.** A ts-strict migration is a typing exercise, not a refactor.
If a fix changes what the code _does_ at runtime, it is wrong — even if it type-checks.
Verify every change against `main` when unsure.

## Type-shape rules

These are settled project preferences. Do not re-litigate them per file.

1. **Prefer `undefined` over `null`.** Never widen one of _your own_ types to `| null` just to
   satisfy the compiler. Use `| undefined`.

   The exception is a boundary where an external API mandates `null` — Angular validators must
   return `ValidationErrors | null`, reactive forms are null-by-design (`FormControl<T | null>`),
   and some DOM APIs return `null`. Match the contract there, then convert with `?? undefined`
   as the value crosses into your own code. Both patterns are widespread in strict-compliant
   code on `main`; fighting them is not the goal.

2. **Do not reach for `!` (definite assignment) unless asked.** It silences the
   `strictPropertyInitialization` check without proving anything. Prefer a real initializer,
   an optional field, or a required constructor.
3. **Do not make something optional just to add a null check downstream.** If the value is always
   present, type it as required and fix the construction site instead.
4. **Never use `as unknown as T`.** It defeats type checking entirely. If you find yourself writing
   one, the shape is wrong — fix the shape.

   This bans the double-cast, not every cast. A single cast to a branded ID type
   (`obj.id as OrganizationId`) is the sanctioned way to attach brand information the API response
   cannot carry, and appears throughout shipped ts-strict work.

5. **Prefer a property-bag constructor.** When a class's fields can't be initialized inline and
   the migration is pushing you toward `!` on every one of them, the better fix is usually a
   single typed object parameter that assigns all fields at construction:

   ```ts
   // Preferred — fields are provably assigned, no `!` needed anywhere
   constructor(init: SomeData) {
     this.id = init.id;
     this.name = init.name;
   }

   // Also established in this repo, for views and test fakes
   constructor(init: Partial<FooView>) { Object.assign(this, init); }
   constructor(init: Jsonify<FooView>) { ... }
   ```

   This satisfies `strictPropertyInitialization` honestly rather than suppressing it, and it is
   what makes rule 2 practical. Prior art: `OrganizationInviteLinkView`, `FakeUserDecryptionOptions`,
   and `Organization`'s `constructor(obj: OrganizationData)`.

   Making a previously-optional constructor **required** is a behavior change for callers — every
   `new Foo()` breaks. That is often the correct direction, but fix the call sites properly
   (real data, or a shared test factory); never paper over them with `as unknown as T`.

6. **No new TypeScript enums** (ADR-0025) — but leave pre-existing ones alone. Removing a
   suppression surfaces no enum diagnostic: enums are enforced by the
   `@bitwarden/platform/no-enums` lint rule, and the repo grandfathers existing ones with
   `// eslint-disable-next-line @bitwarden/platform/no-enums` (75 files currently do). Converting
   one is unrelated refactoring that cuts against the prime directive — a numeric enum loses
   reverse mapping (`Enum[0]`) and changes its `Object.values` shape. File a separate ticket if a
   conversion is wanted.

Note that rules 1–3 and 5 pull in different directions on any given field. When the right shape is
genuinely ambiguous — especially on a widely-constructed domain model — **ask rather than guess.**
A wrong guess on a core model cascades to dozens of call sites.

## Workflow

### 1. Scope

Identify the target files and confirm each actually carries `@ts-strict-ignore`:

Use the Grep tool (`pattern: "@ts-strict-ignore"`, `path: <path>`, `output_mode: "files_with_matches"`)
rather than shelling out.

Some files listed as non-compliant turn out to be clean already — verify before doing work.

### 2. Remove the suppression and see the real errors

Delete the `@ts-strict-ignore` line, then get the authoritative error list:

```bash
pnpm exec tsc-strict
```

**Plain `tsc --noEmit` will not work.** `tsconfig.base.json` sets `strict: false` and enables
strictness through the `typescript-strict-plugin` language-service plugin, which `tsc` never
loads — a plain run reports success while strict errors go unreported. Always use `tsc-strict`
(it takes no arguments; it reads the plugin config and scans the repo), or the full
`pnpm run test:types`, which runs `tsc-strict` alongside a per-library `tsc`.

Do not guess at what will break. Let the compiler enumerate it.

### 3. Classify each error before fixing

| Error                                 | Meaning                           | Default fix                                                                           |
| ------------------------------------- | --------------------------------- | ------------------------------------------------------------------------------------- |
| TS2564 "no initializer"               | `strictPropertyInitialization`    | Real initializer, or optional — **ask before `!`**                                    |
| TS2532 / TS18048 "possibly undefined" | Nullability                       | Null guard, or `?? undefined` at the boundary                                         |
| TS7006 implicit `any` param           | Missing annotation                | Add the explicit type                                                                 |
| TS2345 / TS2322 not assignable        | Shape mismatch                    | Fix the shape — never cast through `unknown`                                          |
| TS2554 wrong arg count                | Signature changed                 | Update call sites, not the signature                                                  |
| TS18046 `e` is of type `unknown`      | Use of an `unknown` catch binding | Narrow before use (`e instanceof Error`) — annotating `catch (e: unknown)` is a no-op |

Keep "no initializer" and "nullability" mentally separate — they are different checks and
conflating them leads to over-broad changes.

### 4. Fix, narrowest first

Work from leaves inward: request/response models before views, views before the components that
consume them. A model fixed properly often resolves its consumers for free.

**Expect spec and story files to dominate the diff.** In the cross-team pass (PM-44674), 40 of 59
changed files were `.spec.ts` or `.stories.ts`. A one-line change to a shared model routinely
produces a large diff made almost entirely of call-site updates — that is normal, not a sign the
change is too broad. Size tickets accordingly.

When a change to a shared model breaks many call sites:

- If the call sites are **tests/stories**, a small shared test factory is justified — "the same
  fix needed in 39 places" is exactly when a helper reduces risk rather than adding abstraction.
  For `Organization` specifically, one already exists on `main`: `buildTestOrganization()` in
  `libs/common/spec/utils.ts`. Prefer it over hand-rolling `new Organization(new OrganizationData(...))`
  at each call site, and follow its shape when a different model needs the same treatment.
- If a call site is **production**, look for the honest fix. A synthetic "pseudo-object" built by
  casting a domain class is a sign the code wants a plain object literal of a narrower type.

### 5. Guard against scope creep

Errors surfacing in files you did not touch are usually **pre-existing breakage from `main`**, not
yours — commonly a file newly pulled into the strict set, or an unrelated merge. Before fixing:

```bash
git log --oneline -1 -- <file>      # when did this file last change?
```

To test whether an error predates your work, start with the cheap check — if the erroring file is
not in your diff and does not import anything that is, it is pre-existing:

```bash
git diff --name-only $(git merge-base HEAD origin/main)
```

Only when that is inconclusive, build a baseline worktree. Compare against the **merge base**, not
local `main`, which may be stale — and `mktemp -d` so a leftover directory cannot collide:

```bash
BASE=$(mktemp -d)
git worktree add "$BASE" $(git merge-base HEAD origin/main)
(cd "$BASE" && pnpm install --frozen-lockfile && pnpm exec tsc-strict)   # does it fail without my changes?
git worktree remove "$BASE"
```

The `pnpm install --frozen-lockfile` is a full monorepo install — slow and disk-hungry, which is why it is the fallback
and not the first move. Do not stash to achieve the same thing: `git stash pop` after an
unrelated `git stash` can restore the wrong entry into your working tree.

If it fails on `main` too, it is **out of scope**. Revert and say so. Do not fold unrelated
fixes into a ts-strict PR.

### 6. Verify

```bash
pnpm exec tsc-strict                        # no strict type errors (NOT plain tsc)
pnpm exec nx lint <project>                 # no new lint errors
pnpm exec nx test <project> --testFile=<path>   # apps: web, browser, desktop
pnpm exec nx test <project> -- <path>           # libs: args pass through to jest
```

Substitute the nx project that owns the files you changed; run `pnpm exec nx show projects` if unsure.
Note the two test forms: app projects (`web`, `browser`, `desktop`) use the `@nx/jest:jest`
executor, which accepts `--testFile`. Library projects (`@bitwarden/common`,
`@bitwarden/admin-console`, …) use `nx:run-script` delegating to bare Jest, which has no such
flag — pass the path after `--` instead. A model change in `libs/` usually requires verifying the
consuming client too.

Then re-read the diff specifically hunting for behavior changes:

- A default value removed (`= false` dropped from a field)
- A constructor becoming required where callers relied on the no-arg form
- A guard condition subtly inverted or short-circuited
- A field added or removed that nothing consumes

## Triage mode

When asked to triage a directory into tickets rather than fix it, sort each file:

- **Own ticket** — non-trivial, cascades to callers, or is a meaningful type-safety improvement
- **Catch-all ticket** — single file, no caller impact, ~5–15 min (add a type, an initializer)

Sequence foundational shared models first (they unblock the components that import them), then
standalone clusters, then the large components. Note explicit `Depends on:` links between tickets.
Title tickets `[TS-Strict] <what>`.

See [triage-example.md](triage-example.md) for a worked example over `admin-console`.

## References

- [ADR-0025: No TypeScript Enums](https://contributing.bitwarden.com/architecture/adr/no-enums)
- `writing-client-code` skill — already bans adding `// @ts-strict-ignore` to new files. That rule
  keeps new suppressions out; this skill removes the ones already there.
- `angular-modernization` skill — pairs with this when the file also needs OnPush/signals work
- `.claude/rules/typescript.md` — repo-wide nullable-value and ADR-0025 rules, auto-attached to
  `**/*.ts`. Rules 1 and 6 above narrow them for migration work rather than replacing them.
