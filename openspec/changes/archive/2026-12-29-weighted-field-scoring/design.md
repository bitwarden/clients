# Design

## Context

See proposal.md for motivation. What shapes the approach:

- **The menu decides in the content script; the fill script decides in the background.** Both work from `AutofillPageDetails`. The menu asks `InlineMenuFieldQualificationService` (an ordered list of yes/no checks, first match wins). `AutofillService` has its own loops over the same fields.
- **Flags are readable only in extension contexts.** Content scripts have to ask the background, as they already do for `getUserPremiumStatus` and `getUrlAutofillTargetingRules`.
- **Injected code must stay small and free of third-party packages** (`apps/browser/src/autofill/principles.md`). The same document says page signals are "hints, not controls" and that uncertain intent resolves toward security. Both support this design.
- **form-corpus bundles clients code** from a checkout to score it. Clients knows nothing about form-corpus, and that stays so.

### What the experiment showed

A throwaway model was fitted on form-corpus labels. Sites (T2) and patterns (T0) were always scored by a model that had not seen them. The `test` split was not used.

| Correct fields                         | Today      | Scored     |
| -------------------------------------- | ---------- | ---------- |
| Ordinary sites (T2, `train` and `dev`) | 224 of 332 | 300 of 332 |
| – Login                                | 64 of 71   | 63 of 71   |
| – Account creation                     | 9 of 24    | 19 of 24   |
| – Identity                             | 39 of 116  | 99 of 116  |
| Synthetic patterns (T0)                | 160 of 185 | 165 of 185 |
| – Login                                | 69 of 70   | 63 of 70   |
| – Card                                 | 34 of 34   | 34 of 34   |
| Known hard pages (T1)                  | 73 of 90   | 72 of 90   |

Read these as promising, not proven: the word lists and starting weights were chosen after looking at earlier misses. What carried over into the decisions below:

- Without form context the T2 score fell to 75%. Words from the address and page title added nothing.
- With a wrong `autocomplete` value planted on correctly classified fields, scoring stayed right in 95% of 1,173 trials. A rule that always trusts `autocomplete` stayed right in 38%.
- Giving every source the same weight lost card and login fields. Strong weights for `autocomplete` and password inputs, and a signal for a nearby card number, recovered the card fields.
- Most remaining login misses are the first screen of a two-step login. Three of the four unsafe offers on T0 are security questions.

### What the built classifier scores

After groups 1 to 4 were built, form-corpus gained a scored baseline for fills, a set of pages that users reported (T3), and measured fixes for today's heuristics. The classifier was then scored on all tiers with its hand-set starting weights. T2 and T3 cover `train` and `dev`, and T2 includes the sites picked to fill quotas. The `test` split was not used.

Fields given the right offer:

| Tier                         | Today | Today with the corpus's fixes | As first built | Now |
| ---------------------------- | ----- | ----------------------------- | -------------- | --- |
| Ordinary sites (T2), of 416  | 284   | 357                           | 375            | 384 |
| Reported pages (T3), of 422  | 284   | 355                           | 369            | 392 |
| Synthetic (T0), of 185       | 160   | –                             | 174            | 174 |
| Known hard pages (T1), of 90 | 73    | –                             | 85             | 85  |

Unsafe offers, meaning an offer on a field that should get nothing:

| Tier       | Today | As first built | Now |
| ---------- | ----- | -------------- | --- |
| T2, of 134 | 7     | 18             | 9   |
| T3, of 139 | 3     | 27             | 10  |
| T0, of 15  | 1     | 3              | 3   |
| T1, of 7   | 0     | 0              | 0   |

Every column except "Today with the corpus's fixes" leaves out fields whose input type the menu ignores, such as checkboxes and text areas, as `isIgnoredField` does. form-corpus's own baseline does not, so on the same fields it counts more unsafe offers for today: 12 on T2 and 6 on T3. The corpus's fixes were not scored again with this check.

"Now" includes the rules for words with a second meaning in Decision 4. They were written after looking at these misses, so the numbers flatter them. The one final score on `test` will show by how much.

Values filled correctly. "Decision 9" was first simulated from its rules. The finished fill path, scored on the same pages, gives the same numbers:

| Tier                        | Today      | One field per page | Decision 9 |
| --------------------------- | ---------- | ------------------ | ---------- |
| Ordinary sites (T2), random | 185 of 204 | 179 of 203         | 194 of 203 |
| – fields written by mistake | 6 of 75    | 1 of 75            | 1 of 75    |
| Reported pages (T3)         | 246 of 270 | 241 of 269         | 250 of 269 |
| – fields written by mistake | 7 of 113   | 3 of 113           | 4 of 113   |

What follows from this:

- Scoring beats the heuristics on both real-site tiers, even with the corpus's fixes applied to them.
- The finished path first got 246 on T3. On one page a login dialog that was not open kept a visible sign-up form empty. Only forms with a visible login field now count as wanting a login.
- "One field per page" was the first version of Decision 9. It would have been a step back, because today's code writes every match, and pages do ask for the same value twice.
- Still short of today with the starting weights: login on T0 (67 against 69 of 70), account creation on T0 (17 against 18 of 19), and unsafe offers on T0 (3 against 1), T2 (9 against 7) and T3 (10 against 3).
- The remaining misses were first put down to the form's purpose, and left to the generator. A later check found that many come from evidence that no signal reads, or that is read without its context, such as hidden fields that count towards what a visible form is for. Weights alone cannot fix those. The change `improve-field-scoring-accuracy` covers them. What is left to the generator is mainly a lone email on a sign-up form, read as a newsletter.

## Goals / Non-Goals

**Goals:**

- One pure function from page details to probabilities, usable in a content script, in the background and in Node.
- Weights a person can read, reason about and change in one line.
- Each consumer applies its own policy to the shared probabilities.
- The old and new paths live side by side, each switchable on its own.

**Non-Goals:**

- Fitting weights in clients. Clients holds the result only.
- Changing what the collector gathers. Submit button text would help two-step logins, but is a later change.
- Combining evidence across frames or earlier screens of a flow.
- Changing how values are formatted, or which vault item is selected. One exception: state and country dropdowns (Decision 9).

## Decisions

### 1. A self-contained module, `apps/browser/src/autofill/field-scoring/`

| File                   | Holds                                                             |
| ---------------------- | ----------------------------------------------------------------- |
| `types.ts`             | Role, form category, fill type, signal names, result types        |
| `vocabulary.ts`        | Words per role, built from `autofill-constants.ts` plus additions |
| `signals.ts`           | Page details to signals                                           |
| `fill-type-table.ts`   | Fill type for each form category and role                         |
| `weights.ts`           | Fitted weights, replaced as a whole                               |
| `weight-overrides.ts`  | Hand edits                                                        |
| `weight-table.ts`      | Types of both weight tables, and how they are combined            |
| `classifier.ts`        | Signals and weights to probabilities and reasons                  |
| `classified-groups.ts` | Fields by form, each with its classification and likeliest role   |
| `menu-offers.ts`       | Probabilities to what the inline menu offers on a field           |
| `fill-targets.ts`      | Probabilities to the fields that an item's values go in           |
| `field-scoring.allium` | Rules for the menu and for filling, given a classification        |

It imports only constants, types and models. In particular it must not import `AutofillService`, which reaches rxjs, browser APIs and vault code; that import is why today's qualification service is hard to run anywhere else.

Roles reuse `AutofillTargetingRuleTypes` and categories reuse `FormPurposeCategories`, plus `none` and `other`, so Fill Assist rules, labels and scores share one vocabulary.

_Alternative: add scoring to `InlineMenuFieldQualificationService`._ Rejected: its interface is some thirty yes/no methods, which is the shape being replaced, and it would keep the heavy import.

### 2. Two small models and a table

For field `x`, role `r`, and form group `g`, category `c`:

```
score(r | x) = b_r + sum over sources k of  w_k * s_k(x, r)
score(c | g) = sum over signals j of  v_cj * f_j(g)

P(r | x) = softmax over roles        P(c | g) = softmax over categories

P(fill type t) = sum of P(c | g) * P(r | x) over every (c, r) the table maps to t
```

- **Source weights are shared by all roles.** "The label matches" is worth the same for a city as for a surname. A new word or role then needs no new source weight, and rare roles such as card fields borrow strength from common ones.
- **Form weights are per category.**
- **`none` is an ordinary role** with a starting value, so other roles have to beat it. It also has words of its own (see Decision 4).

The product treats role and category as independent given the signals. That is a simplification, accepted because the table then turns two readable results into the third.

_Alternatives._ Predicting the fill type directly needs separate weights for every fill type and cannot say which value belongs in a field. A tree or neural model needs more labels than exist and cannot be edited by hand.

### 3. Everything about meaning is weighted; protections are not

No signal short-circuits the scores. A password input and a recognised `autocomplete` value get strong weights. Starting values, from the experiment:

| Source                                         | Weight | Multiplies the odds by about |
| ---------------------------------------------- | ------ | ---------------------------- |
| Password input type                            | 4.8    | 120                          |
| `autocomplete` names the role                  | 3.3    | 27                           |
| Card number nearby, for a role the field names | 3.1    | 22                           |
| Label matches                                  | 2.6    | 13                           |
| Name or id matches                             | 2.5    | 12                           |
| Other input type (email, tel)                  | 2.5    | 12                           |
| Placeholder or title matches                   | 2.3    | 10                           |
| Longest match of any role                      | 2.0    | 7                            |

So label, name and longest match (7.1) outvote a wrong `autocomplete` (3.3). A test asserts that the first two rows stay above every single text source once hand edits are applied.

Checks that are not about meaning stay outside the scores and run as today: visibility, read-only and disabled, sandboxed and untrusted frames, ignored input types, reprompt, entitlement to verification codes, Fill Assist rules.

_Alternative: fixed rules for strong signals._ Rejected: pages declare wrong values. In the corpus, only 3 of 6 `new-password` declarations were on password fields.

### 4. Signals

**Field.** Text sources are normalized (case, camel case, punctuation) and matched as whole words or phrases, longest first, so "company name" beats "name". Languages that join words need care: existing substring matching for non-English words is kept where whole-word matching would lose a word the heuristics recognise today.

`none` has words like any role: security questions, captcha, coupon codes, comments, details of a job, and numbers that no role stands for, such as a license plate. This uses the existing source weights rather than a special rule.

Four rules cover words with a second meaning. Without them, unsafe offers rose above today's:

- **"Number" alone** counts as a card number only when a field of the group plainly names a card. Otherwise "Order number" and "Number of guests" would look like card numbers.
- **A card number nearby** supports only the card roles that the field's own words or `autocomplete` name. Its weight is higher than the start of `none`, so without this every unknown field of a card form would become a card field.
- **A word of up to three letters** has to be one word of the text. "cc" is then not found in a generated id such as "size__c-c41".
- **`autocomplete="organization-title"`** means a job title, which no vault item holds, so it speaks for `none`. The bare word "answer" does not, because "Answer required" is a common hint next to ordinary fields.

**Form group**, meaning all fields sharing a form, or all formless fields of a frame:

- number of password fields (none, one, several), only one text field, more than four text fields;
- contains a username field, a verification code, a lone email, name fields, address fields, card fields, a search field, a text area;
- `new-password` or `current-password` declared, the latter also in words ("Current password"), since a change form without a telling heading otherwise looks like a sign-up form that asks for the password twice;
- words of login, sign-up, newsletter, search, contact, payment and recovery in the form's attributes, and in its nearest headings.

"Contains a username field" and "contains a verification code" were not in the experiment. They target the first and second screen of two-step logins. Address and title words are left out.

A field's result depends only on its own group. The fill path may filter page details down to one form before generating a script, and this property keeps its answer equal to the menu's.

### 5. Two weight tables, checked by types

```ts
// weights.ts: generated; replaced as a whole
export const FittedWeights = {
  origin: { generatedAt: "…", labelSet: "…" },
  sources: { passwordType: 4.8, autocomplete: 3.3 /* … */ },
  roleStart: {/* one per role */},
  forms: { "account-login": { onePassword: 1.4 /* … */ } /* … */ },
} as const satisfies WeightTable;

// weight-overrides.ts: by hand; the generator never writes it
export const WeightOverrides = {
  sources: { label: { value: 3.0, reason: "…" } },
} as const satisfies WeightOverrideTable;
```

`WeightTable` requires every signal, role and category. `WeightOverrideTable` makes all optional but requires `reason` with each `value`. They are merged once when the module loads.

_Alternatives._ One table is simpler, but regenerating would erase hand edits. A JSON file cannot be type-checked against signal names.

### 6. What clients expects of a generator

The generator is a separate change in form-corpus. It bundles this module from a clients checkout, so training and shipping use the same signals, then prints a complete `weights.ts` for a person to review and copy in. It minimizes:

```
- (1/N) sum log P(r_n | x_n)  - (1/N) sum a_n log P(c_n | g_n)
+ penalty for distance from the starting values

a_n = 1 / sqrt(fields in the group)
```

This is convex, so a converged fit always gives the same file. The penalty keeps weights with little evidence near their starting values. Three weak points of the experiment are to be addressed there:

- **Too many form weights** (280, for about 600 fields): keep a signal only if it helps on held-out sites.
- **All mistakes cost the same**: count unsafe offers more heavily, or raise the bar for offering.
- **Hand-picked penalties**: choose them by held-out score on `train` and `dev`, never on `test`.

Until the first generated table arrives, `weights.ts` holds hand-set starting values. That is enough to build and test both paths with the flags off.

### 7. Each consumer has its own policy

`apps/browser/src/autofill/field-scoring/field-scoring.allium` states these policies formally and stays the reference after this change is archived. It takes the classification as given and leaves out scoring, weights and the flags. The tests of task groups 4 and 5 are derived from it.

| Consumer                | Rule                                                                               |
| ----------------------- | ---------------------------------------------------------------------------------- |
| Inline menu             | Offer the most probable fill type; nothing if that is `none`                       |
| Fill the user asked for | Item type is given. Fill the best field per value among those with that role       |
| Fill on page load       | As above, and the fill type must match the item with a probability of at least 0.7 |

"With that role" means that it is the field's most probable role. Beating `none` is not enough: without a "First name" field, first name still beats `none` on "Last name" and would be written there.

0.7 is a starting value. In the experiment, offers scored 0.7 or higher were right 148 times out of 153. The built classifier supports it:

| Bar | Login fields reached, T2 | Other fields reached, T2 | Login fields reached, T3 | Other fields reached, T3 |
| --- | ------------------------ | ------------------------ | ------------------------ | ------------------------ |
| 0.5 | 65 of 71                 | 6                        | 85 of 95                 | 8                        |
| 0.7 | 64 of 71                 | 4                        | 77 of 95                 | 8                        |
| 0.8 | 61 of 71                 | 3                        | 68 of 95                 | 6                        |

Raising it to 0.8 would lose 3 and 9 login fields to avoid 1 and 2 others. New weights change these probabilities, so the bar is checked again with them.

A sign-in policy (automated login) follows the page load rule. An administrator approved the site, but no user asked for the fill, and it submits: a wrong guess would send the password without anyone seeing it first. It therefore no longer fills new passwords, which it does today.

Being stricter must be the default. The fill options get an explicit "the user asked for this" marker, and a fill without it is treated as automatic, so a new caller is safe unless it says otherwise. Inferring it from `onlyEmptyFields` or `skipUsernameOnlyFill` would work today but break silently.

### 8. Inline menu routing

- The overlay content service gets the flag through a new background message, once per frame. `setupOverlayListeners` waits for it before its duplicate check. A failed request means off.
- With the flag on, `isIgnoredField` keeps its order (Fill Assist, SSH key, ignored input types) and then uses the classification in place of the four form checks.
- The existing fill sub-types follow from role and category:

| Fill type and role                         | Menu behavior                             |
| ------------------------------------------ | ----------------------------------------- |
| Login, username, email, phone or password  | Login                                     |
| Password in a change form (Decision 9)     | Current password update                   |
| Login, one-time code                       | Login with the code sub-type, if entitled |
| Account creation, password or new password | Password generation                       |
| Account creation, username or email        | Account creation username                 |
| Card, Identity                             | Card, Identity                            |

- The role in this table is the most probable one **among those that lead to the fill type**. The likeliest role overall can belong to another fill type (username 0.3, email 0.3, new password 0.4 in a login form gives Login), which would leave the offer without a sub-type.
- The current password of a change form is settled before password generation, so a close call between categories never offers to replace it.
- A type the user turned off yields no menu. Today the field falls through to the next check, which can offer something unrelated.
- `fieldQualifier`, used to save typed values, is taken from the role instead of the predicate lists. A password that the menu offers to generate counts as a new password, whatever its label says.
- `overlay.background.ts` asks the old service in three places (current password update, verification codes, new passwords). These serve the menu, so they follow the same flag. They need the whole page details, not a single field. The background does not read the flag itself: the focused field's data says which path its frame took, so the two cannot disagree when the flag changes while a page is open.
- These calls leave only the chosen fields in the page details before the fill, which is narrower than one form. The fill must not classify what is left as if it were the whole form (group 5).

### 9. Fill routing

`generateFillScript` keeps its first steps (Fill Assist, custom fields), then branches once on the flag per item type. The new branch only chooses fields. It reuses the existing code for card expiry, names, addresses, states, countries, split codes, focus and auto-submit.

- **Login**: if the user focused a field, only its group counts. Otherwise every group with a visible field that most probably wants a login is filled, and other groups are considered only when there is none. A login dialog that is not open therefore does not keep a sign-up form empty. The username goes in one username, email or phone field per group, with the two exceptions below. It goes in a phone field only when the group has no username or email field for it, or when the user is in the phone field. A group with only a verification code counts, since that is the second step of many logins.
  - If that field is an email, the group's other email fields get the username too. They ask to confirm it.
  - On an account creation form, every username and email field gets it. A phone field gets it only when the form has neither, also when the user is in it.
- **Card and identity**: the best field per value **in each group**, the focused field first and document order on a tie. An email also goes in the group's other email fields. A page may ask for the same details in two forms, and today's code fills both. When the caller knows which form the user is in, it narrows the page to that form first, as today.
- **States and countries**: today the item's value is turned into its short code, and a dropdown without that code stays empty. On the new path, a dropdown is tried with the short code first and then with the item's own value. Text fields and the old path are unchanged.
- **New passwords**: never filled with the saved password on a change form, meaning an `account-update` or `account-recovery` form, or a form with both a current and a new password that is not for account creation. The last part keeps a protection that exists today (`collectExcludedPasswordFieldIds`), which the category alone would lose on a close call. Elsewhere the caller's option decides, for fills the user asked for.
- **Generated passwords**: filled in the fields on which the menu offers to generate one, which includes sign-up fields with the plain password role.
- **SSH key**: unchanged.

`AutofillService` gains `ConfigService`, in `main.background.ts` and in the popup's `services.module.ts`.

### 10. Flags

| Key                         | Clients member           | Read in                                  |
| --------------------------- | ------------------------ | ---------------------------------------- |
| `inline-menu-field-scoring` | `InlineMenuFieldScoring` | Background, passed to the content script |
| `autofill-field-scoring`    | `AutofillFieldScoring`   | Background                               |

Two flags, because the menu and the fill path are scored separately, and each has its own bar (see Migration Plan). On the server the keys join the other Autofill flags in `FeatureFlagKeys`, whose keys are already registered for `/config`. The contributing docs now prefer a team-owned class; moving the team's flags there is better done for all of them at once.

### 11. Triage shows the reasons

The triage tool lists role, category and fill type probabilities and each signal's contribution next to today's conditions, whatever the flags say, so both answers can be compared on a real page. `AutofillTriageService` keeps its constructor and `qualifiedAs`, which form-corpus uses for its baseline.

## Risks / Trade-offs

- **Login gets worse for some users.** Login was still slightly behind in the experiment. → Each flag stays off until its bar in the Migration Plan is met; the two-step login signal targets the largest group of misses.
- **A login's email address lands in a username box** on sign-up forms that ask for both. → Accepted. The user asked for the fill and sees the result. In the simulation, filling both got 3 more fields right on T2 random sites and 4 more on T3, with no new mistakes.
- **The gain is smaller than measured.** → One final score on the untouched `test` split before the menu flag is turned on.
- **Non-English pages regress unseen**, because T2 is English only. → Tests for every non-English word the heuristics recognise today; roll out gradually.
- **Only one flag is on, so menu and fill disagree.** The menu can offer a login on a field that the fill then leaves empty. → Accepted. Making the fill follow the menu would be a workaround to remove again once both flags are on. Tests cover all four combinations.
- **Automated logins that work today stop** when no field reaches the bar. → Check them before the autofill flag is turned on; the user can still sign in by hand.
- **Pages become slower.** → Classify each group once per collection, not once per field; measure with the existing instrumentation. Measured in Chrome with a measurement build and temporary timing calls (median of 8 page loads, flags off → on). Choosing the menus: 1.1 → 2.3 ms on a login form with 2 fields, 65 → 16 ms on one form of 1,000 fields, 25 → 18 ms on 100 forms of 10 fields. The collector stops at 200 fields, so the last two are the worst case. With the flags on, this time is one block of up to 18 ms instead of many short ones. Making a fill script takes about 15 ms on those two pages instead of 1 ms.
- **Reused results go stale** if page details are changed in place. → Reuse only within one collection, and test a field whose attributes change.
- **The fill type table drifts from form-corpus's copy.** → form-corpus checks its copy against clients, since it is the side that may depend on the other.
- **Two implementations have to be maintained.** → Remove the old one, and the flags, soon after both are fully on.

## Migration Plan

1. Merge the flags, classifier and both routes with the flags off. Merge the server keys.
2. In form-corpus: add the classifier behind its contract and build the generator. The classifier needs a clients checkout of its own there, since moving the pinned one would invalidate the stored T1 to T3 page snapshots.
3. Replace the starting weights with the first generated table in a clients pull request.
4. Turn on `inline-menu-field-scoring` gradually once it meets its bar.
5. Turn on `autofill-field-scoring` gradually once it meets its bar.
6. Remove the flags and the old heuristics. Self-hosted servers get the new behavior only with this step.

The bars, measured on `train` and `dev`:

| Flag                        | Condition                                                                 | Now                                                                |
| --------------------------- | ------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `inline-menu-field-scoring` | Login, card and account creation no worse than today on T0 and T1         | Not met on T0: login 67 against 69, account creation 17 against 18 |
|                             | Unsafe offers at most 1 on T0, 0 on T1, 7 on T2 and 3 on T3               | Not met: 3 on T0, 9 on T2 and 10 on T3                             |
|                             | More right offers than the fixed heuristics: over 357 on T2 and 355 on T3 | Met: 384 and 392                                                   |
| `autofill-field-scoring`    | At least 185 of 204 values right on T2 random sites and 246 of 270 on T3  | Met: 194 of 203 and 250 of 269                                     |
|                             | At most 6 and 7 fields written by mistake                                 | Met: 1 and 4                                                       |

The generated weights are expected to close the gaps of the menu flag. If they do not, the flag stays off. A corpus that grows changes these counts, so today's side is measured again on the same fields.

**Rollback:** turn the flag off. Pages already open keep their path until reloaded. Nothing is stored, so nothing needs migrating.

## Open Questions

- Should `new-password` get its own, weaker weight? Six examples are too few to tell; the generator can answer this as labels grow.
- Is 0.7 the right bar for page load? The first numbers support it (Decision 7). To be settled when the finished fill path is scored with generated weights, before that flag is turned on.
