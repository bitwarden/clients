# Design

## Context

See proposal.md for motivation. Scores are from form-corpus, a checkout beside this one, on `train` and `dev` sites; `test` was not used. T0 is synthetic patterns, T1 known hard pages, T2 ordinary and hand-picked sites, T3 pages that users reported. No site is named here, because reported sites must not appear in git.

`reduce-unwanted-menu-offers` met its goal on the pages labelled by then. Pages labelled since are a fresh check of the same code:

|                                 | Heuristics | Scoring |
| ------------------------------- | ---------- | ------- |
| Right offers, before 2026-12-30 | 565 of 838 | 797     |
| Right offers, since             | 366 of 516 | 492     |
| Unwanted offers, before         | 6          | 1       |
| Unwanted offers, since          | 2          | 9       |

By tier, T0 / T1 / T2 / T3, unwanted offers are 1/0/6/2 for the heuristics and 0/0/8/2 for scoring.

The 10 unwanted offers and what caused them:

| Cause                                                                    | Offers |
| ------------------------------------------------------------------------ | ------ |
| "name" of a vehicle type, an airline, a display name                     | 3      |
| `autocomplete="address-level1"` on two questions beside the real "State" | 2      |
| "email" in the name of a dropdown                                        | 1      |
| "yyyy-mm" found across two date hints that follow each other             | 1      |
| "code" in a field's name, though its placeholder says "Access Code"      | 1      |
| Address lookup                                                           | 1      |
| Company search with `autocomplete="organization"`                        | 1      |

One word beats `none`: a role starts at about 0 and `none` at 3, while a word in a label adds 2.6 and 2 more as the longest match.

## Goals / Non-Goals

**Goals:**

- At most 5 unwanted offers over all tiers, and on no tier more than the heuristics.
- No right offer and no right value filled is lost.

**Non-Goals:**

- Zero unwanted offers. A rule that only fits one page is worse than the miss.

## Decisions

### 1. A rule has to pass two checks

It has a reason that does not mention the page it came from, and scoring shows no right offer or fill lost. A rule that fails either is left out, its requirement is removed from this change, and the reason is noted under Results.

### 2. Rules for the causes, not weights

A trial fit of all weights on the offered item, cross-validated by site, fixed 2 fields and broke 2 at best. Fits of the category alone broke 2 to 7 and fixed at most 1. Raising the start of `none` was measured in `reduce-unwanted-menu-offers` and lost right offers too. It would hit offers with one source, and most of those are right: 46 of 49 that rest on a label alone.

### 3. What stands before "name"

Left out after scoring, see Results.

| Alternative                                      | Verdict                                                                               |
| ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| List words for things: airline, vehicle, display | Never complete; each new page adds a word                                             |
| List words that may stand before a person's name | Chosen, as for "code" with `WordsBesideCode`: "your", "full", "legal", "billing" etc. |

It applies to "name" on its own, as a word of `fullName` and as the ambiguous word of `cardholderName`. Otherwise the field only moves from one to the other. Longer phrases such as "first name" and "org name" are not affected. Words after "name" are not judged, so "Your Name Answer required" stays a name.

This rule carries the most risk, since "name" is common. Let the scored pages, not guesses, complete the list, and only with words that describe a person's name.

### 4. One `autocomplete` value on several dropdowns

| Alternative                                | Verdict                                                 |
| ------------------------------------------ | ------------------------------------------------------- |
| Compare options with a list of states      | Needs the states of every country, in several languages |
| Prefer the dropdowns whose own words agree | Chosen; needs no data                                   |

A single dropdown with a wrong value and no telling words keeps its offer.

### 5. Date formats

The finder joins neighbouring words, so "MM-DD-YYYY)MM-DD-YYYY" holds "yyyymm". A format is not a card's expiry if a day stands directly before, after or inside it. Other expiry words in the same text still count.

### 6. Codes

Only the word directly before "code" in the label or placeholder decides about the name, unlike the check within one text. Otherwise "the code from Google Authenticator" would lose the support of its name.

### 7. Lookups

A box in which the user looks for an address is not the field that holds it. `autocomplete` is the exception, because it says what the field will hold. The company search is therefore left as it is.

"Start typing" joins the words for searching. A postcode finder outside a checkout is already read as a search and gets no menu, but its label in form-corpus asks for an identity. By this decision it wants nothing. Cesar decided on 2026-12-31 to label it as a search. The figures above include that.

## Risks / Trade-offs

- **"Name" of a thing keeps its offer**, since the rule of Decision 3 was left out. → 3 unwanted offers stay, which the goal allows.
- **An access code that signs a user in** gets no code offer. → Accepted, as for "class code". A field beside a password is still the username.
- **The new pages are no longer a fresh check** once rules are tuned against them. → `improve-account-creation-and-recovery` ends with a new batch of labelled sites. `test` stays unused until the decision about the flag.

## Results

Unwanted offers are T0 / T1 / T2 / T3. Right offers and values filled are T2 / T3. "Lost" counts right offers and right values.

| After                      | Unwanted offers | Right offers | Values    | Lost |
| -------------------------- | --------------- | ------------ | --------- | ---- |
| Start                      | 0 / 0 / 8 / 2   | 773 / 516    | 526 / 342 |      |
| Name of a thing (left out) | 0 / 0 / 6 / 1   | 775 / 516    | 526 / 342 | 1    |
| Shared `autocomplete`      | 0 / 0 / 6 / 2   | 775 / 516    | 526 / 342 | 0    |
| Email in a dropdown        | 0 / 0 / 5 / 2   | 776 / 516    | 526 / 342 | 0    |
| Dates with a day           | 0 / 0 / 5 / 2   | 776 / 516    | 526 / 342 | 0    |
| Code with a plain name     | 0 / 0 / 5 / 1   | 776 / 517    | 526 / 342 | 0    |
| Address lookups            | 0 / 0 / 4 / 1   | 777 / 517    | 526 / 342 | 0    |

**Name of a thing was left out.** It removed 3 unwanted offers and lost 1 right one: a first name whose label is misspelled on its page. No value was lost, as that field had been filled with a wrong one. Decision 1 allows no loss, so Cesar decided against an exception, and against a further rule that would fit this page only.

**Dates with a day** turned the card offer on the start date of a policy into an identity offer, because the field has `type="tel"` and nothing else speaks against a phone. The rule stays: it loses nothing, and the field is no card. That `tel` also serves to bring up digits is not part of this change.

**In the end** 5 unwanted offers are left, 0 / 0 / 4 / 1 by tier against 1 / 0 / 6 / 2 for the heuristics, and no right offer or value of the start is lost. Three are names of things, one is the date above and one is the company search. With both flags off, all answers and fills are the same as before.
