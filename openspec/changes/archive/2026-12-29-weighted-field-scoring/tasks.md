# Tasks

Tests come before the code they cover: each test must fail first. For groups 4 and 5, derive the tests from `field-scoring/field-scoring.allium` (`allium plan` lists what to cover), and change that file first when a rule changes. Paths are relative to `apps/browser/src/autofill/` unless they start with a repository folder. Run tests from the clients root with `pnpm test <path>`.

## 1. Feature flags

- [x] 1.1 Add `InlineMenuFieldScoring` and `AutofillFieldScoring` to the Autofill group of `libs/common/src/enums/feature-flag.enum.ts`, both defaulting to `FALSE`; verify with `pnpm run test:types`
- [x] 1.2 In the server repository, on its own branch, add both keys to the Autofill section of `src/Core/Constants.cs`; verify that the solution builds and a local `/config` response lists both keys
- [x] 1.3 Set both keys under `globalSettings.launchDarkly.flagValues` in the server's `dev/secrets.json`, run `dev/setup_secrets.ps1`, restart; verify that `/config` returns `true` for both

## 2. Classifier data

- [x] 2.1 Create `field-scoring/types.ts` with roles, categories (plus `none` and `other`), fill types and signal names; verify with `pnpm run test:types`
- [x] 2.2 Test then implement `fill-type-table.ts`; verify that a test covers every category and role pair
- [x] 2.3 Test then implement `vocabulary.ts`; verify that a test finds every word of today's constants for each supported role, including the non-English ones, and that `none` covers security questions, captcha, coupon codes and comments
- [x] 2.4 Define `WeightTable` and `WeightOverrideTable`; verify with type tests (`@ts-expect-error`) that a missing weight, an unknown name and an override without a reason all fail
- [x] 2.5 Add `weights.ts` with hand-set starting values and an origin note saying so, and an empty `weight-overrides.ts`; test that an override wins and other weights are untouched
- [x] 2.6 Test that password type and `autocomplete` each outweigh every single text source after overrides; verify it passes with the starting values
- [x] 2.7 Test then correct the words of `none` after scoring on the updated corpus: add details of a job and numbers no role stands for, remove the bare word "answer"; verify that every word of today's constants is still found

## 3. Classifier

- [x] 3.1 Test then implement field signals in `signals.ts`: text normalization, longest match, `autocomplete` tokens including `section-*` and `billing`, input types, card number nearby
- [x] 3.2 Test then implement grouping and form signals, including formless fields and "contains a username field"
- [x] 3.3 Test then implement scoring in `classifier.ts`; verify that each set of probabilities adds up to 1 and that very large scores do not overflow
- [x] 3.4 Test then implement reasons; verify that contributions add up to the score they explain
- [x] 3.5 Cover every scenario of the `field-classification` spec with hand-written page details, no captured pages; verify that `pnpm test apps/browser/src/autofill/field-scoring` passes
- [x] 3.6 Test that field values change nothing, and that filtering page details to one form gives the same result for its fields
- [x] 3.7 Verify the module stands alone: a test or lint rule fails if `field-scoring/` imports `autofill.service`, browser APIs or a third-party package
- [x] 3.8 Write `field-scoring/design.md` (how scores work, how to edit a weight, how to replace the fitted table) and link it and `field-scoring.allium` from `README.md`; verify that the links resolve
- [x] 3.9 Test then count "number" alone as a card number only when a field of the group names a card; verify an order number on a contact form and a "Number" field in a card form
- [x] 3.10 Test then let a card number nearby support only the card roles a field's own words or `autocomplete` name; verify an unknown field in a card form
- [x] 3.11 Test then match words of up to three letters only as whole words, and read `autocomplete="organization-title"` as `none`; verify a generated id such as "size__c-c41"
- [x] 3.12 Score the classifier on the corpus's `train` and `dev` sites, never `test`, and record the result in design.md

## 4. Inline menu

- [x] 4.1 Test then add a background message that returns the inline menu flag, listed with the messages that send a response in `runtime.background.ts`; verify the flag on, off and unreadable
- [x] 4.2 Test then make the overlay content service read the flag once per frame before evaluating a field; verify that a late answer delays evaluation, a failure means off, and concurrent collections do not attach listeners twice
- [x] 4.3 Check whether page details are rebuilt whenever a field changes, then reuse a classification only as long as that allows; verify with a test in which a field's attributes change
- [x] 4.4 Test then route `isIgnoredField` to the classification, mapping role and category to the menu sub-types in design Decision 8, with the role taken from those that lead to the fill type; verify that Fill Assist, SSH key and ignored input types still come first
- [x] 4.5 Test then handle turned-off item types and entitlement to verification codes; verify that no other type is offered instead
- [x] 4.6 Test then take `fieldQualifier` from the role; verify that new login, card and identity items receive the typed values
- [x] 4.7 Test then route the three calls in `overlay.background.ts` with whole page details; verify current password update, split verification codes and password generation with the flag on and off
- [x] 4.8 Run the existing overlay suites with the flag off and verify that they pass unchanged

## 5. Autofill

- [x] 5.1 Inject `ConfigService` into `AutofillService` in `main.background.ts` and the popup's `services.module.ts`; verify with `pnpm run test:types` and the existing suite
- [x] 5.2 Test then add the "user asked for this" marker to the fill options and set it in the orchestrator's user-requested paths, including `orchestration/workflow/plans.ts`; leave it off automated login; verify that a fill without it is treated as automatic, and update `orchestration/design.md` and `orchestration/workflow/model.md`
- [x] 5.3 Test then implement login field selection: focused group, login over sign-up, two-step screens, a step with only a verification code, email as the login's username, the likelier of two usernames, a repeated email field, a sign-up form with a username and an email, hidden email and decoy password fields, new passwords, a reset-password form, and a change form classified as a login form
- [x] 5.4 Test then fill a generated password in every field on which the menu offers to generate one; verify a sign-up field with the plain password role and a change-password form
- [x] 5.5 Test then implement card field selection per form, reusing the existing expiry formatting; verify that existing expiry cases give the same values, and that two forms on a page are both filled
- [x] 5.6 Test then implement identity field selection, per form, reusing the existing name, address, state and country formatting; verify that a first name is not written to a last name field, that two forms on a page are both filled, and that a repeated email field gets the email. For state and country dropdowns, try the short code and then the item's own value; verify that text fields and the old path are unchanged
- [x] 5.7 Test then apply the bar of 0.7 to page load and automated login; verify that an uncertain field is filled on request but in neither of those, and that automated login submits nothing when no login field was filled; describe the bar in the automated login section of `autofill.design.md`
- [x] 5.8 Verify by test that custom fields, linked fields, SSH key items and Fill Assist pages produce the same script with the flag on and off
- [x] 5.9 Verify by test that untrusted frame, insecure page, visibility, read-only and only-empty-fields checks hold with the flag on
- [x] 5.10 Run the existing `autofill.service.spec.ts` with the flag off and verify that it passes unchanged; describe field selection in `autofill.design.md`
- [x] 5.11 Before group 6, score the finished fill path on the corpus's `train` and `dev` sites, from outside both repositories and never on `test`; verify that it meets the autofill bar in design.md, Migration Plan, and update the numbers there

## 6. Triage

- [x] 6.1 Test then add probabilities and reasons to the triage result, page view and copied report; verify that `qualifiedAs` and the constructor are unchanged and no field value appears

## 7. Integration checks

- [x] 7.1 Test all four flag combinations on a login, sign-up, card, contact and newsletter page; verify that menu and fill each follow only their own flag
- [ ] 7.2 Measure page collection with `BW_INCLUDE_CONTENT_SCRIPT_MEASUREMENTS` with the flag off and on, on a small and a very large form; record the results in the pull request and discuss any noticeable slowdown before merging (left open when this change was archived; moved to `improve-field-scoring-accuracy`)
- [x] 7.3 In a built extension against a local server with both flags on, check the inline menu and autofill on Test the Web's login, multi-step, sign-up, payment and identity patterns; a sign-up form with a username and an email, a page with two forms, and a payment form in a frame; and an automated login under a sign-in policy; record any pattern that worked with the flags off and fails with them on
- [x] 7.4 Verify that clients has no reference to form-corpus in code, scripts, package files or workflows
- [x] 7.5 Verify that `allium check` reports no errors for `field-scoring.allium` and that its open questions are answered or still listed in design.md
- [x] 7.6 Run `pnpm run lint:fix`, `pnpm run prettier`, `pnpm run test:types` and `pnpm test`; verify that all pass

## Workflow follow-up

These happen outside this change:

- Add the classifier and the weight generator to form-corpus. The scored fill baseline is already there. The classifier needs its own clients checkout, because moving the pinned one invalidates the stored T1 to T3 page snapshots.
- Fix these gaps in a separate clients change, since no classifier can make up for them. The first four are in the collector, the last is in the fill:
  - fields partly above the edge of their frame count as hidden (the card number and security code of one payment provider);
  - the real field behind a drawn dropdown counts as hidden;
  - HTML comments are read as part of a label;
  - usernames in `type="search"` inputs are ignored;
  - password fields that stay read-only until clicked are skipped.
- Replace the starting weights with the first generated table, in a clients pull request.
- Ask the tech lead to create both flags in LaunchDarkly. Rollout steps are a release decision.
- Turn on each flag only when its bar in design.md, Migration Plan, is met.
