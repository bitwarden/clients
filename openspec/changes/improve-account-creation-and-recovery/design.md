# Design

## Context

See proposal.md for motivation. Scores are from form-corpus, a checkout beside this one, on `train` and `dev` sites; `test` was not used. T0 is synthetic patterns, T1 known hard pages, T2 ordinary and hand-picked sites, T3 pages that users reported. No site is named here, because reported sites must not appear in git.

Right offers before this change, the same as before `fix-single-cue-offers`:

|                                   | Heuristics | Scoring  |
| --------------------------------- | ---------- | -------- |
| Account creation, T0              | 18 of 19   | 19 of 19 |
| Account creation, T1              | 7 of 14    | 10 of 14 |
| Account creation, T2              | 11 of 27   | 20 of 27 |
| Account creation, T3              | 14 of 33   | 25 of 33 |
| Fields of recovery forms, T2 + T3 | 21 of 24   | 22 of 24 |

What caused the 15 misses on T2 and T3:

| Cause                                                                     | Forms | Fields |
| ------------------------------------------------------------------------- | ----- | ------ |
| Password asked for twice, outvoted by names, an address and payment words | 1     | 4      |
| Lone email on "/signup" or "/register", read as a newsletter              | 3     | 3      |
| `autocomplete="current-password"` on a sign-up form whose id says "login" | 1     | 3      |
| Email with personal details and no password                               | 3     | 3      |
| "#/sign-up" dropped, because `pathOf` cuts the address at "#"             | 1     | 2      |

And the 2 recovery misses:

- The heading "Let's find your account" was read as a search, because "find" is a search word. "Recovery email address" as a label tells nothing about the form.
- "Forgot your password?" stood before the email, not in a heading, and nothing else named recovery. A lone email then speaks for a newsletter.

And the 4 misses on T1:

| Cause                                                                                          | Fields | Covered here                                |
| ---------------------------------------------------------------------------------------------- | ------ | ------------------------------------------- |
| Email for new customers inside the form of the login, so both are judged as one                | 2      | No: it would take a category for each field |
| Email with a phone number under "Create your account", outvoted by "login" in the path         | 1      | Decision 5                                  |
| Lone email on a home page, with no word for an account in its form, its heading or its address | 1      | No: nothing tells it from a newsletter      |

## Goals / Non-Goals

**Goals:**

- At least 52 of the 60 fields for a new account right on T2 and T3. That takes most of the causes above, not all.
- Both recovery emails right.
- No right offer, no right value filled and no unwanted offer more than before. Login on T0 and T1 stays as it is.

**Non-Goals:**

- Telling form categories apart where the offer is the same, such as identity and address. Fitting the category alone made it right far more often and the offers no better.

## Decisions

### 1. A rule has to pass two checks

As in `fix-single-cue-offers`: a reason that does not mention its page, and no loss in scoring. A rule that fails is left out, its requirement is removed from this change, and the reason is noted under Results. Most causes here rest on one form each, so this matters more than there.

### 2. The address says more than a class or id

"signup" in a class or id is often a newsletter, while an address such as "/signup" is mostly an account.

| Alternative                                      | Verdict                                                           |
| ------------------------------------------------ | ----------------------------------------------------------------- |
| Lower the weight of a lone email for newsletters | Hits every newsletter without telling words                       |
| Raise the weight of sign-up words in a form      | Also hits classes and ids                                         |
| A form signal of its own for a sign-up address   | Chosen; the type check then asks for its weight in every category |

It is meant to help with the wrong `current-password` as well. The new weights are starting values set by hand, like the others.

### 3. Routes

A part after "#" is a route if it starts with "/" or "!/". Anything else is a place on the page.

### 4. A confirmed password

It needs a second password field that confirms the first, not just two of them: a page can hold a login beside a sign-up. "Password confirm" joins the words for a new password, which already have "confirm password". A form that also asks for the current password changes it, as before.

### 5. An account without a password

"Registration" also stands for events and warranties, where an identity is right. The wording has to name an account or user: "account registration", "create user", "create your account". A form that only has the id "join" stays a miss.

"Create Your ... Account" with a name in between is matched only if that needs no list of names; otherwise the address has to say it.

### 6. "Find"

It no longer counts as a search word in a text that also names an account. "Find your account" and "find my account" are words for recovery.

### 7. Text around a lone field

Only without a visible password. Beside one, "Forgot your password?" is the link that every login has.

### 8. A fresh check at the end

The pages used so far have now shaped the rules. A batch of about 20 sites that no rule has seen is captured and labelled by a person, and scored once before anything else is changed. Half should be sign-up or recovery forms, the rest any forms. Labels are given without a model's suggestion where possible: people agreed with a shown suggestion in 98.7% of cases, and with one they were not shown in 86%.

If scoring makes more unwanted offers than the heuristics on this batch, it is not ready for the flag. Only if it does well is `test` scored, once, against a pass mark that Cesar sets beforehand. That is a decision of its own and not part of this change.

## Risks / Trade-offs

- **An email on a newsletter with the address "/signup"** gets a new account offered. → Newsletter words prevent it where there are any. Check first whether the scored pages have such a form; if not, only the unit test covers it.
- **A sign-up is offered a generated password where a login was meant.** → Login on T0, T1, T2 and T3 may not lose a field.
- **Rules tuned to one form each.** → Decisions 1 and 8.

## Results

All figures at the start are those under Context: `fix-single-cue-offers` changed none of them.

Unwanted offers are T0 / T1 / T2 / T3. New accounts are right offers on T1 / T2 / T3, of 14 / 27 / 33. Recovery is of 24. Right offers and values filled are T2 / T3. "Lost" counts right offers and right values.

| After                           | Unwanted offers | New accounts | Recovery | Right offers | Values    | Lost |
| ------------------------------- | --------------- | ------------ | -------- | ------------ | --------- | ---- |
| Start                           | 0 / 0 / 4 / 1   | 10 / 20 / 25 | 22       | 777 / 517    | 526 / 342 |      |
| Routes after "#"                | 0 / 0 / 4 / 1   | 10 / 20 / 25 | 22       | 777 / 517    | 526 / 342 | 0    |
| Sign-up address                 | 0 / 0 / 4 / 1   | 10 / 20 / 33 | 22       | 777 / 525    | 526 / 343 | 0    |
| Confirmed password              | 0 / 0 / 4 / 1   | 10 / 24 / 33 | 22       | 781 / 525    | 526 / 343 | 0    |
| Wrong `current-password`        | 0 / 0 / 4 / 1   | 10 / 24 / 33 | 22       | 781 / 525    | 526 / 343 | 0    |
| "Find" beside an account        | 0 / 0 / 4 / 1   | 10 / 24 / 33 | 23       | 782 / 525    | 526 / 343 | 0    |
| Account without a password      | 0 / 0 / 4 / 1   | 11 / 26 / 33 | 23       | 784 / 525    | 526 / 343 | 0    |
| Recovery wording around a field | 0 / 0 / 4 / 1   | 11 / 26 / 33 | 24       | 785 / 525    | 526 / 343 | 0    |

**Automatic fills on forms for a new account are not counted as lost.** form-corpus calls it right when a saved login is filled there on page load. The spec `autofill-field-selection` asks for the opposite, and `improve-field-scoring-accuracy` says that losing these fills is intended. They go whenever such a form is recognised as one.

**A sign-up address** also settles the form that declares a wrong `current-password`, as Decision 2 hoped. So the rule for it added tests only. The scored pages have one newsletter with such an address, the first risk above. It stays an identity because its name and class say "newsletter".

**In the end** 59 of the 60 fields for a new account on T2 and T3 are right, against a goal of 52, and both recovery emails. No right offer or value of the start is lost, there are as many unwanted offers as before, and login on T0 and T1 is the same. With both flags off, all answers and fills are the same as before. The field that is left is the form that only has the id "join" (Decision 5).

These pages shaped the rules, most of which rest on one to three forms each. The figures say that the known mistakes are gone, not how often others occur. That is for the fresh check (Decision 8).

**"Forgot your password?" is not a field's label, unless the text also names what the field holds.** This came up with the last rule: an email without a label of its own, or a telling name, was ignored because of the word "forgot".
