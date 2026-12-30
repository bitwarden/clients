# Tasks

Tests come before the code they cover: each test must fail first. Write test cases by hand, with no captured page content and no site name. Paths are relative to `apps/browser/src/autofill/field-scoring/` unless they start with a repository folder. Run tests from the clients root with `pnpm test apps/browser/src/autofill/field-scoring`.

"Score it" means scoring `train` and `dev` with form-corpus, against the results of the group before, and recording them in design.md. Never score `test` here. Drop a rule that gains nothing or loses fields elsewhere, together with its requirement.

## 1. Preparation

- [x] 1.1 Move the scoring script out of the temporary folder into a form-corpus checkout, outside clients; verify that it reproduces the "Heuristics" and "Scoring now" columns of design.md

## 2. Speed

- [x] 2.1 Test that `classifyFields` gives the probabilities that follow from `explainFields` on a login, sign-up, card, contact and mixed page; verify that it passes before 2.2
- [x] 2.2 Work out the share of each fill type per role once per group in `classifier.ts` (Decision 7); verify that the tests pass and that scoring gives identical answers
- [x] 2.3 Measure page collection in a browser with `BW_INCLUDE_CONTENT_SCRIPT_MEASUREMENTS`, flag off and on, on a small form and one of 200 fields; verify by recording the results in design.md

## 3. Words

- [x] 3.1 Test then drop matches inside a longer match of another role in `signals.ts`; verify the scenarios of "Words inside a longer match"
- [x] 3.2 Test then ignore a general card word beside another card value; verify the scenarios of "General card words"
- [x] 3.3 Test then count `new-password` on password inputs only, for the field and its form; verify the scenario of "New-password value on a text field" and that the existing `autocomplete` tests pass
- [x] 3.4 Test then let a label that starts with a search word speak for a search box only; verify both scenarios of "Labels that ask to search"
- [x] 3.5 Describe these rules in `design.md` next to this module's other words "read with care"; verify that no statement there contradicts the code
- [x] 3.6 Score it; verify that no card value is lost against the group before

## 4. Dropdown options

- [x] 4.1 Add a field signal for dropdown options to `types.ts`, with a starting weight of 4 in `weights.ts`; verify with `pnpm run test:types`
- [x] 4.2 Test then read month and year lists, for roles the field names; verify the first two scenarios of "Dropdown contents", and that a list of days or repeat intervals stays none
- [x] 4.3 Test then require country options for the country role, starting with the translated list: recognise it without taking a language or market picker for a country; verify the last two scenarios of "Dropdown contents". If both cannot hold, keep the country role and record that in design.md
- [x] 4.4 Add the signal to `design.md` of this module; verify that its list of evidence is complete
- [x] 4.5 Score it; verify that at least 46 of 48 card values are filled

## 5. Codes and usernames

- [x] 5.1 Test then add the signal for the only visible text field beside a single visible password, with a starting weight of 4; verify the scenarios of "Text field beside a password"
- [x] 5.2 Test then count "code" and "pin" only without other telling words, after 5.1; verify the scenarios of "Codes in context", including "Customer code"
- [x] 5.3 Test then treat a password input that names a code as wanting nothing; verify the scenarios of "Password input for a code", and that a password field with a code word in its name but "Password" in its label keeps its role
- [x] 5.4 Test then raise the weight of `hasCodeField` for `account-login` to 3.5 in `weight-overrides.ts`, with its reason; verify that a lone "Verification code", "Security code" and "One-time code" each stay Login, in a form and formless
- [x] 5.5 After 5.4, test then give codes the fill type none in the address, identity, payment card and account creation rows of `fill-type-table.ts`; verify `fill-type-table.spec.ts` and the scenarios of "Codes on other forms", with the login step both in a form and formless
- [x] 5.6 Update `design.md` of this module; verify that its example and word rules match the code
- [x] 5.7 Score it; verify that T1 keeps 56 login fields and that unwanted offers on T2 are at most 7

## 6. Which fields count

- [x] 6.1 Update the description of `FieldGroup` in `field-scoring.allium` for a search box outside any form; verify with `allium check`
- [x] 6.2 Test then give a formless search box a group of its own in `groupFields`; verify the search box scenario of "Form context", and that narrowing a page down to one form still changes no answer
- [x] 6.3 Test then count only visible fields when a password is visible; verify both hidden field scenarios of "Form context"
- [x] 6.4 Test then drop the kept answer of `menu-offers.ts` when a field becomes visible, at each of the three places where `collect-autofill-content.service.ts` updates `viewable`, and offer again on fields of the same form; verify the scenario of "Offers follow visibility"
- [x] 6.5 Update "How the inline menu uses it" and the principles in `design.md` of this module; verify that they no longer say offers last as long as the page details
- [x] 6.6 Score it; verify that at least 121 of 165 login fields are filled automatically

## 7. Sign-up wording and page address

- [x] 7.1 Test then add the form signal for wording that asks to create an account or password, with a starting weight of 3 for account creation and 0 elsewhere; verify the scenario of "Wording of a new account"
- [x] 7.2 Test then read the page address for a formless group with one visible text field; verify both scenarios of "Page address of formless fields"
- [x] 7.3 Add both to `design.md` of this module, including that the page address now counts for formless fields; verify that "Only page details count" still holds
- [x] 7.4 Score it; verify that T0 has at least 69 login and 18 account creation fields right

## 8. Integration checks

- [x] 8.1 In a built extension with both flags on, check a login, a two-step login, a login dialog that opens later, a sign-up form, a payment form with month and year dropdowns, and a contact form with a captcha; verify that menu and fill match the specs, and record anything that worked with the flags off and does not now
- [x] 8.2 Verify that both flags off still give the same answers as `main` on the corpus
- [x] 8.3 Compare the final scores with the bars and list every unwanted offer that is left with its cause; verify by recording both in design.md
- [x] 8.4 Verify that clients has no reference to form-corpus in code, scripts, package files or workflows, and that no test holds a site name or captured content
- [x] 8.5 Run `pnpm run lint:fix`, `pnpm run prettier`, `pnpm run test:types` and `pnpm test`; verify that all pass

## 9. Findings of the verification

- [x] 9.1 Test then keep "PIN" as the password on a password input whatever words are beside it; verify the scenario "PIN with a word beside it"
- [x] 9.2 Test then add the form signal for a code where no password and no text area is visible, with a starting weight of 1.5 for `account-login`, in place of the override of 5.4; verify the scenarios of "Codes on other forms", and that second login steps with an email or phone number keep the code
- [x] 9.3 Update `changes_password` in `field-scoring.allium`, then test and leave out new passwords that are hidden beside a visible password in `classified-groups.ts`; verify the scenarios of "Forms that change a password" and "Login that holds hidden sign-up fields"
- [x] 9.4 Test then judge a code in a long text by the word before it; verify the scenario "Code of something else in a long label"
- [x] 9.5 Score each of them; verify that no field gets a worse answer and that both flags off still give the same answers
- [x] 9.6 Check the affected pages in a built extension with both flags on
- [x] 9.7 Run `pnpm run lint:fix`, `pnpm run prettier`, `pnpm run test:types` and `pnpm test`; verify that all pass

## Workflow follow-up

These happen outside this change:

- Add more second login steps with a one-time code to form-corpus.
- Review the five debatable labels in form-corpus, and decide whether unwanted offers on T3 are counted per page.
- Fit the weights in form-corpus with the new signals, and replace `weights.ts` in a clients pull request.
- If the menu flag still misses its bar after that, consider the rules of Decision 8 in a change of their own.
- Score `test` once, before the menu flag is turned on.
