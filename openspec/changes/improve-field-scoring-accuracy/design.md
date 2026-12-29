# Design

## Context

See proposal.md for motivation. The classifier's structure is described in `apps/browser/src/autofill/field-scoring/design.md` and in the archived change `weighted-field-scoring`.

About 25 candidate rules were tried in a scratch copy, one at a time and combined. They were scored on form-corpus `train` and `dev` sites; `test` was not used. T0 is synthetic patterns, T1 known hard pages, T2 ordinary sites and T3 pages that users reported.

|                                           | Heuristics | Scoring now | General rules | All rules | Bar            |
| ----------------------------------------- | ---------- | ----------- | ------------- | --------- | -------------- |
| Unwanted offers, T0 / T2 / T3             | 1 / 7 / 3  | 3 / 9 / 10  | 2 / 4 / 6     | 1 / 2 / 2 | 1 / 7 / 3      |
| Login on T0, of 70                        | 69         | 67          | 69            | 69        | 69             |
| Account creation on T0, of 19             | 18         | 17          | 19            | 19        | 18             |
| Right offers, T2 of 416 / T3 of 422       | 284 / 284  | 384 / 392   | 392 / 401     | 394 / 405 | over 357 / 355 |
| Right values filled, T2 / T3              | 249 / 246  | 259 / 250   | 262 / 256     | 262 / 256 | –              |
| Card values filled, of 48                 | 46         | 42          | 46            | 46        | –              |
| Login fields filled automatically, of 165 | 110        | 116         | 121           | 121       | –              |

"General rules" leaves out those that rest on word lists or on one page (Decision 8). T1 has no unwanted offers in any column.

What shaped the approach:

- **Weights cannot separate most unwanted offers from right ones.** For 18 of the 19 on T2 and T3, at least 13 right fields won with exactly the same field signals.
- **A higher bar for offering does not help.** Requiring a probability of 0.6 removes 6 unwanted offers and loses 25 right ones.
- **The numbers are small.** The 10 unwanted offers on T3 are on 7 pages.
- **The rules were written after looking at these misses**, so the gain on unseen sites will be smaller.

## Goals / Non-Goals

**Goals:**

- Fix causes that no weight can fix, before the weights are fitted.
- Prefer rules about how evidence is read over words from single pages.

**Non-Goals:**

- Meeting the menu flag's bar at any price. A rule that rests on one page needs a reason beyond the bar.
- Rare misreadings that a rule for them would overfit, such as "Card number or Login ID".
- Misleading login fields that fall below the 0.7 bar for automatic fills. The bar stays.

## Decisions

### 1. A word inside a longer match does not count for its own role

"Expiration" inside "card expiration month" speaks for the month only, not also for the date. The same holds for "address" inside "email address".

A field that names another card role ignores a bare "credit card" or "cc", which then describes the form rather than the card number.

_Alternative: resolve this in `fill-targets.ts` or the expiry code._ Rejected: the role itself is wrong, and the menu and saved values use it too.

### 2. Dropdown options are evidence

- A list of months or years supports the month and year roles, but only a role that the field already names. Without that limit, unlabelled day and number dropdowns were read as dates.
- A dropdown counts as a country only if at least half of its options are country names. This handles language and market pickers.

Together with Decision 1 this brings all four lost card values back.

Country names are known in English only. A translated list must not lose its country role, so a list whose names are not recognised but whose values are country codes needs its own case. Accepting codes everywhere undid the gain in the tests, because market pickers use them too.

### 3. Weak words need context

- **"Code" and "pin"** name a one-time code only if every other word of the text is filler, such as "enter" or "your". "Class code" is then no code.
- **A label that starts with "search" or "find"** speaks for a search box only. The field's name can still outvote it, which address lookups in a checkout rely on.
- **`autocomplete="new-password"`** counts on password inputs only. Elsewhere sites use it to suppress browser autofill.
- **A password input that names a code**, and no password, wants nothing. A saved password does not belong there.

The first rule must ship with Decision 5. Alone, it loses a login field labelled "Customer code".

### 4. A form is judged by the fields that belong to it

- If a password field is visible, only visible fields count towards the form's category. Hidden sign-up and reset fields otherwise outvote a visible login.
- If no password field is visible, all fields count. A hidden password is good evidence for the first screen of a two-step login.
- A search box outside any form is a group of its own.
- A formless group with one visible text field reads the page address, as a form without an action already does. With more fields, the address said more about the page than about the group.

_Alternative: count visible fields always._ Rejected: it lost two fields on two-step forms.

The collector updates `viewable` in place, while `menu-offers.ts` keeps its answer for as long as the page details live. That answer has to be dropped when a field becomes visible.

The page address fixes two T0 logins only because the test pages have "login" in their address. No T2 or T3 field gains from it. It is kept because it treats forms and formless fields alike.

### 5. Position and wording as new signals

- **The only visible text field beside a single visible password** speaks for the username, if the field has any label. This reaches names no list will hold, such as a student or registration number.
- **"Create a password" or "Create an account"** in a field's own words speaks for account creation.

Both need weights, as does the signal for dropdown options in Decision 2. The starting values are 4 for the username, 3 for the new account and 4 for options. The table above was measured with 2 for the new account, which left the email of a plain "Create a password" form a login. With 3 it is right, and no score changes. `weights.ts` has to hold every signal, so they are added there as starting values, not as overrides.

### 6. No login offer for a code on other forms

`fill-type-table.ts` gives a code on contact, address, card and sign-up forms the fill type none. The code there is a captcha or confirms an email or phone, and no saved login holds it.

This makes a second login step more fragile. A lone "Verification code" was already a close call (Login 0.39, none 0.36), and with this rule alone it gets nothing. The weight of a code field for `account-login` therefore goes from 2 to 3.5 in `weight-overrides.ts`, which gives Login 0.43 against 0.29. No corpus score changes with it, but the corpus could not have shown the problem: T2 and T3 hold a single real one-time code field. Hand-written tests have to guard this.

### 7. Score each form once

Most of the time goes into adding up every category and role pair for each field. The categories are the same for a whole form, so the share of each fill type per role is worked out once per form. In Node, with identical answers:

| Fields                          | Now    | After  |
| ------------------------------- | ------ | ------ |
| 200, the most that is collected | 7.2 ms | 1.6 ms |
| 1,000                           | 35 ms  | 7 ms   |

`explainFields` keeps the detailed path, and a test compares the two. The effect in a browser is still to be measured.

### 8. Rules that rest on one page wait

| Rule                                                   | Fields it fixes  |
| ------------------------------------------------------ | ---------------- |
| Three or more fields with the same name want nothing   | 2, on one page   |
| Words before "name", such as "org"                     | 1 on T0, 1 on T2 |
| "Customer service", "nickname" and "… ID" want nothing | 1 each           |

They are not part of this change. A later one can add them if the bar is still missed after the general rules, the label review and the fitted weights. The first one must leave split verification codes alone, which it broke when first tried.

### 9. Order

1. Speed (Decision 7), since no answer changes.
2. Card values and `new-password` (Decisions 1 to 3).
3. Codes, search labels and country lists (Decisions 2, 3, 5 and 6).
4. Which fields count (Decision 4), with the menu's stored answer.
5. Sign-up wording and page address (Decisions 4 and 5).
6. Label review and the bar.
7. Fitting the weights, in form-corpus. This and the steps around it (6 and 8) happen outside this change.
8. The one score on `test`.

Each step is scored on its own. A rule that gains nothing, or loses fields elsewhere, is dropped.

Every rule gets a hand-written test for what it fixes and one for what it could break, such as split codes, "Customer code", a translated country list and an address lookup. No captured page content or site name goes into this repository.

## Risks / Trade-offs

- **Overfitting.** → General rules first, rules resting on one page last, and one final score on `test`.
- **A login form read as something else loses its code offer.** → The higher weight of Decision 6, and tests of the second screen of a two-step login with and without a form. More such pages in form-corpus would help.
- **Masked inputs for one-time codes get no offer.** → Accepted. Today's heuristics offer nothing there either.
- **An offer changes while a page is open**, when fields appear. → Intended, and tested with a login dialog that opens.
- **Starting weights for new signals are guesses.** → The generator replaces them.

## Open Questions

- Should unwanted offers on T3 be counted per page instead of per field? One survey form accounts for 3 of the 10. The general rules leave 6 fields on 4 pages against a limit of 3. This affects when the flag can be turned on, not the rules above.
- Are five labels right? Two plain phone fields on contact forms, a company name on a registration form, a customer number on a login form, and the email of `multi-step/create-account`, which is labelled as a login. Decided in form-corpus.
