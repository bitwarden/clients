# Design

## Context

See proposal.md for motivation. Scores are from form-corpus, on `train` and `dev` sites; `test` was not used. T0 is synthetic patterns, T1 known hard pages, T2 ordinary sites and T3 pages that users reported.

form-corpus now counts a read-only or disabled field as getting no menu, since the extension shows none there. This applies to both columns below and accounts for one unwanted offer on T0 that never appeared in the extension.

A role starts at about 0 and `none` at 3. One word in a label adds 2.6, and 2 more as the longest match, even if no other role matched. So one word beats `none`, whatever the rest of the label says.

## Decisions

### 1. Rules for the cause, not a higher start for `none`

| Alternative                       | Result                                                        |
| --------------------------------- | ------------------------------------------------------------- |
| Start `none` at 4                 | T3 stays at 6 unwanted offers; 8 right answers lost, 1 gained |
| Start `none` at 5                 | T3 drops to 1; 56 right answers lost, 8 gained                |
| Longest match worth 1, not 2      | T3 stays at 6; 2 right answers lost, 1 gained                 |
| No identity offers in login forms | 2 fields fixed, 5 right ones lost                             |

### 2. Rows of a list

Three or more text fields with the same name lose their words if the name ends in "[]". It is how a page declares a list. Without that condition, a form that gives every input the same name would lose all its offers.

The words stay where the name says what the field holds, as in "email[]", and where they name a one-time code, which may be split over several inputs. `autocomplete` always counts.

### 3. A username in a card form

The fill type is none. The card's nickname is read as a username, and no identity holds it. In address and personal details forms a username still leads to an identity.

A form that asks for a login and a card at once is read as a card form. Its user ID got an identity before, which was wrong, and now gets nothing, which is also wrong.

### 4. Why these rules come now

Decision 8 of `improve-field-scoring-accuracy` held back rules that rest on one page until labels and weights were done. Each of these rests on one page too. They come first because each has a reason beyond its page, given above, and none loses a right answer. The gain on unseen sites will be smaller.

### 5. The organization a login is for

An identity holds it, so it gets one, and the other fields stay a login. "Org name" and "school district" are words of `organization`, because as longer matches they set aside "name" and "district", which mean something else. "School ID" on its own is left out: it may be a student's number.

## Results

|                                     | Heuristics | Before  | List rows | Card username | Company contacts |
| ----------------------------------- | ---------- | ------- | --------- | ------------- | ---------------- |
| Unwanted offers, T0 / T1 / T2 / T3  | 1/0/6/3    | 1/0/4/6 | 1/0/4/4   | 1/0/4/3       | 1/0/4/2          |
| Right offers, T2 of 416 / T3 of 422 | 283/282    | 389/399 | 389/401   | 389/402       | 389/403          |
| Values in unwanted fields, T2 / T3  | 8/7        | 2/3     | 2/2       | 2/2           | 2/2              |
| Right values filled, T2 / T3        | 249/246    | 262/256 | 262/256   | 262/256       | 262/256          |

Login and account creation on T0 and T1, card values and automatic fills do not change. Both flags off give the same answers and fills as before.

### In a browser

The built content script ran on hand-written pages in Chromium, with the background's answers stubbed. With the menu flag on, the card's nickname, the customer service phone, the rows of the guest list and a read-only field get no menu. The other fields of those forms, a split code and a plain login do.

It also showed a login with an email, "Org Name" and a password being read as a new account. Decision 5 fixes that. It is covered by a unit test and was not run in the browser.

### After relabelling

Labels that this change had left open were then decided in form-corpus: which organization a login is for is an organization, and a phone beside an email on a contact form is a phone. This moves both columns, so these figures cannot be compared with the table above.

|                                     | Heuristics | Before Decision 5 | After   |
| ----------------------------------- | ---------- | ----------------- | ------- |
| Unwanted offers, T0 / T1 / T2 / T3  | 1/0/4/2    | 1/0/1/0           | 1/0/1/0 |
| Right offers, T2 of 416 / T3 of 422 | 283/282    | 392/405           | 392/405 |
| Values in unwanted fields, T2 / T3  | 5/5        | 0/1               | 0/1     |
| Right values filled, T2 / T3        | 251/248    | 264/257           | 265/257 |

The unwanted offer left on T0 is a generated password on a password input without any wording, on a page that does not say what it is for. It stays labelled as wanting nothing, because the user could not tell why the menu is there.

## Risks / Trade-offs

- **A page names the user's own fields as a list**, such as "fields[]" on every input. → Accepted. They get no offer unless `autocomplete` or the name says what they hold.
- **A form for a login and a card.** → See Decision 3.
