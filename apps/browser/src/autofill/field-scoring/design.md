> **Scope:** This document describes how the browser extension works out what a form is for and what
> each of its fields holds.
>
> **Audience:** Engineers changing the classifier, its words or its weights, and engineers using its
> answers.

# Field scoring

The classifier takes the page details of one frame and answers, for every field: what does it hold
(its **role**), what is its form for (its **category**), and what kind of vault item does it want
(its **fill type**). Each answer is a set of probabilities that adds up to 1.

The classifier does not decide what the inline menu and autofill may do with an answer. Those rules
are in [field-scoring.allium](./field-scoring.allium).

> [!NOTE]
> The inline menu uses the classifier when the feature flag `inline-menu-field-scoring` is on.
> Autofill does not use it yet. It will, behind `autofill-field-scoring`.

## Principles

- **No signal decides alone.** Pages declare wrong values, so `autocomplete` and a password input
  count for a lot but can be outvoted. Checks that are not about meaning, such as visibility or
  untrusted frames, do not belong here. They stay with the features that act on the answer.
- **Only page details count.** The same page details always give the same answer. A field's value is
  never read, and reasons never quote the page.
- **A form is judged on its own.** A field's answer depends only on the fields of its own form, or on
  the other formless fields of its frame. Narrowing page details down to one form changes nothing.
- **The module stands alone.** It runs in content scripts, in the background and in Node, so it uses
  no browser API, no service and no third-party package. A test follows its imports to keep it so.

## How a score comes about

1. **Group.** Fields that share a form are one group. All formless fields of the frame are another.
2. **Read the signals** ([signals.ts](./signals.ts)). A _field signal_ speaks for one or more roles:
   the label holds a word for "city", or the input type is `email`. A _form signal_ is present or
   not: one password field, a heading that says "Log in". Words come from
   [vocabulary.ts](./vocabulary.ts).
3. **Add up the weights** ([classifier.ts](./classifier.ts)). A role's score is its starting value
   plus the weight of every signal that speaks for it. A category's score is the sum of its weights
   for the form signals that are present.
4. **Turn scores into probabilities** with a softmax. Each point multiplies the odds by about 2.7.
5. **Combine.** [fill-type-table.ts](./fill-type-table.ts) gives the fill type for each pair of
   category and role. A fill type's probability is the sum over all pairs that lead to it.

`none` is a role like any other. It starts highest, so other roles have to beat it, and it has words
of its own, such as those of security questions.

A few words are read with care, because they mean something else more often than not:

- **"Number" on its own** is a card number only if another field of the form names a card. Elsewhere
  it is part of an order number or a number of guests.
- **A card number nearby** strengthens the card roles that a field's own words or `autocomplete`
  speak for. It says nothing about the other fields of a card form.
- **A word of up to three letters**, such as "cc" or "zip", has to be one word in the text as well.
  Longer words and phrases match however the text splits them.

Because "the label matches" is worth the same for every role, a new word or role needs no new signal
weight. Two roles may share a word: "name" fits a person and a cardholder. The longest match, a card
number nearby and the starting values then settle it.

### Example

A login form with the fields "Username" and "Password". For the first field, with the starting
weights:

| Score of `username` | Weight  |
| ------------------- | ------- |
| Starting value      | 0       |
| The label matches   | 2.6     |
| Longest match       | 2.0     |
| **Total**           | **4.6** |

`none` stays at its starting value of 3, and every other role at 0 or less, so `username` wins. The
form signals (one password, one text field, a username field) make `account-login` the most probable
category. That pair leads to the fill type Login.

`explainField` returns this breakdown for any field.

## How the inline menu uses it

[menu-offers.ts](./menu-offers.ts) turns the classification into an offer for each field, following
`classified_offer` in the rules. Two places ask for it:

- **The content script** (`AutofillOverlayContentService`) decides which fields get a menu. It asks
  the background for the flag once per frame, before the first field is evaluated, and keeps the
  answer until the page is loaded again. No answer means off. Fill Assist rules, SSH keys and ignored
  input types still come first, and an item type that the user has turned off leaves no menu.
- **The background** (`OverlayBackground`) picks the fields for a current password, a generated
  password and a split verification code. It does not read the flag. The focused field's data says
  which way its frame went, so both sides agree even if the flag changes while a page is open.

Offers are kept per page details object. The collector edits its fields in place when an attribute
changes, but builds new page details for each collection, so the next collection is classified again.

## Changing how fields are classified

Look at the reasons first. Then change the smallest thing that explains the mistake:

- **A word is missing or misleading:** edit [vocabulary.ts](./vocabulary.ts).
- **A signal counts too much or too little:** edit a weight, as below.
- **The right role and category lead to the wrong menu:** change `classified_offer` in
  [field-scoring.allium](./field-scoring.allium) first, then [menu-offers.ts](./menu-offers.ts).
- **The right role and category lead to the wrong item:** edit
  [fill-type-table.ts](./fill-type-table.ts).
- **The page holds evidence that no signal reads:** add a signal to [types.ts](./types.ts). The type
  check then asks for its weights.

Add the case to [classifier.spec.ts](./classifier.spec.ts) with hand-written page details. Do not
copy a captured page into this repository.

### Edit a weight

Add it to [weight-overrides.ts](./weight-overrides.ts), with the reason:

```ts
export const WeightOverrides = {
  sources: { label: { value: 3.0, reason: "Labels are more reliable than names on ..." } },
} as const satisfies WeightOverrideTable;
```

An override always wins over the fitted weight. A weight counts everywhere, so expect other fields to
move as well. A test keeps `autocomplete` and password inputs above every single text signal.

### Replace the fitted weights

[weights.ts](./weights.ts) is replaced as a whole and never edited by hand. The weights are fitted
outside this repository, which holds only the result: no labelled pages, and no dependency on the
tool that fits them.

1. Replace the file with the newly generated one. Its `origin` states the date and the version of the
   labels, and names no site.
2. Run `pnpm run test:types`. It fails if a weight is missing or has an unknown name.
3. Run `pnpm test apps/browser/src/autofill/field-scoring`.
4. Go through `weight-overrides.ts` and remove the edits that the new weights made unnecessary.

Until the first generated file arrives, `weights.ts` holds starting values set by hand.
