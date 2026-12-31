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
> The inline menu uses the classifier when the feature flag `inline-menu-field-scoring` is on, and
> autofill when `autofill-field-scoring` is on. Each follows its own flag only.

## Principles

- **No signal decides alone.** Pages declare wrong values, so `autocomplete` and a password input
  count for a lot but can be outvoted.
- **Whether a field may be used is not decided here.** Checks for hidden fields or untrusted frames
  stay with the features that act on the answer. The classifier reads visibility only as evidence of
  what a form is for and which field is the username.
- **Only page details count.** The same page details always give the same answer. They include the
  address of the page, of which only the path and a route after "#" are read. A field's value is never
  read, and reasons never quote the page.
- **A form is judged on its own.** A field's answer depends only on the fields of its own form, or on
  the other formless fields of its frame. Narrowing page details down to one form changes nothing.
- **Visible fields decide once there is a password among them.** Pages keep a second form hidden
  beside the one in use, such as a sign-up form beside a login. Without a visible password, hidden
  fields count towards the category too, since the first of two login screens may hide its password.
- **The module stands alone.** It runs in content scripts, in the background and in Node, so it uses
  no browser API, no service and no third-party package. A test follows its imports to keep it so.

## How a score comes about

1. **Group.** Fields that share a form are one group. The formless fields of the frame are another,
   except that each search box among them is a group of its own.
2. **Read the signals** ([signals.ts](./signals.ts)). A _field signal_ speaks for one or more roles:
   the label holds a word for "city", the input type is `email`, or a dropdown lists twelve months.
   A _form signal_ is present or not: one password field, a heading that says "Log in". Words come
   from [vocabulary.ts](./vocabulary.ts).
3. **Add up the weights** ([classifier.ts](./classifier.ts)). A role's score is its starting value
   plus the weight of every signal that speaks for it. A category's score is the sum of its weights
   for the form signals that are present.
4. **Turn scores into probabilities** with a softmax. Each point multiplies the odds by about 2.7.
5. **Combine.** [fill-type-table.ts](./fill-type-table.ts) gives the fill type for each pair of
   category and role. A fill type's probability is the sum over all pairs that lead to it.

`none` is a role like any other. It starts highest, so other roles have to beat it, and it has words
of its own, such as those of security questions or of a company's customer service.

A few words are read with care, because they mean something else more often than not:

- **"Forgot your password?" beside a field** is not its label, unless the text also names what the field
  holds, as in "Email Forgot password?". On its own it is a link, or says what the form is for.
- **"Find" in a heading or in a form's attributes** stands for a search, but not in a text about an
  account. "Find your account" speaks for a recovery, and "Create your account to find care" for a new
  account.
- **A word inside a longer phrase of another role** does not count for its own. "Expiration" in "card
  expiration month" speaks for the month only, and the "address" of "email address" for no address.
- **"Org name" and "school district"** name an organization. On their own, "name" is a person's and
  "district" a part of an address, and either makes a login look like a form for personal details.
- **"Credit card" or "cc"** is no card number on a field that names another card value. In
  `payment[credit_card][cvv]` it says what the form is about.
- **A label or placeholder that starts with "search", "find" or "start typing"** speaks for a search box
  only. "Search by name or email" names what to look for. A name or id that says "search" itself, such
  as "address-search-input", then speaks for nothing else either. Any other name and `autocomplete`
  still count, so an address lookup in a checkout keeps its role if they say so.
- **"Code" or "pin" on its own** is a one-time code only if every other word of the text is filler, as
  in "enter your code". A class code or a customer code is something else. In a text of more than
  twelve words only the word before it has to be filler, since the others may be about anything.
- **"Code" on its own in a name or id** does not count beside a label or placeholder for another code,
  such as "Access code". Only the word right before "code" decides that.
- **A password input that names a code**, and no password, wants nothing, except in a card form. No
  saved password belongs there.
- **A form's only visible password** is the current one, unless its words or `autocomplete` name a
  password. Otherwise a login in a language without vocabulary would get a generated password.
- **"PIN" on a password input** stands for the password, whatever words are beside it: "Access PIN",
  "PIN code". Many logins ask for a PIN in its place. It does not if another text of the field names a
  code, such as a name of "verification_code".
- **`autocomplete="new-password"`** counts on password inputs only. On other fields, sites use it to
  keep the browser from suggesting values.
- **One `autocomplete` value on several dropdowns** of a form counts only on those whose own words name
  its role, if any do. Pages copy the value of "State" to unrelated questions.
- **Words for an email on a dropdown** do not count. There they name the form, as in "emailsignup".
- **A date format with a day**, as in "MM-DD-YYYY", is no expiry date of a card.
- **"Number" on its own** is a card number only if another field of the form names a card. Elsewhere
  it is part of an order number or a number of guests.
- **A card number nearby** strengthens the card roles that a field's own words or `autocomplete`
  speak for. It says nothing about the other fields of a card form.
- **Rows of a list** want nothing. Three or more text fields with the same name that ends in "[]", such
  as "guests[]", ask about other people or things, so their words do not count. They do if the name
  says what the field holds, as in "email[]", or if they name a one-time code.
- **A word of up to three letters**, such as "cc" or "zip", has to be one word in the text as well.
  Longer words and phrases match however the text splits them.

**The only visible text field beside a single visible password** is the username, whatever it is
called: a student or registration number, say. It needs a label or placeholder, and a captcha does not
count as a text field here.

**A code that is split over several fields** counts as one text field in the form signals for a single
or for many text fields, so it does not make a login step look like a long form.

**A code where no password and no text area is visible** is a step of a login, often with the email or
phone number beside it. It speaks for a login more strongly than a code elsewhere, which may be a
captcha or confirm a new account.

**Wording that asks for a new account**, such as "Create a password" or "Create an account", on a text
or password field is a form signal for account creation. "New password" is not among these words,
because a form that resets a password asks for one too. A checkbox does not count: on a checkout form
it only offers an account.

**A password that is asked for twice** is a form signal for a new account, so that names, an address or a
payment beside it do not outvote it. The second password input has to say that it confirms the first:
two of them may as well be a login beside a sign-up. A form that also asks for the current password
changes it. The signal speaks for a recovery too, where one more word for it is then enough.

**Personal details with an email but without a password** are a form for a new account if the form's
address or the nearest telling heading names the account, as in "/account/registration" or "Create your
account". The email then gets a new account and the other fields an identity. "Registration" alone may
be the one for an event or a warranty.

**Words for a recovery in the text around a form's only visible text field** count like those of the
form itself, so an email after "Forgot your password?" gets a login. They do not beside a visible
password, where they are the link that every login has.

**The address of a form** is its path and, in a single-page app, the route after "#", as in
"/#/sign-up". A part after "#" is a route if it starts with "/" or "!/". Any other is a place on the
page and does not count, and neither does the query.

**A sign-up address**, such as "/register", is a form signal of its own beside the words of the form,
because in a class or id "signup" is often a newsletter. It counts for a form with a password and for a
lone email, which is then the first step of a new account. Personal details without a password may as
well be those for an event. "Create" and "join" do not count, as they may be about anything. With fields named for a
new account, it outweighs a wrong `autocomplete="current-password"`.

**The page address** counts for formless fields if exactly one of them is a visible text field. Its
path is then read like the action of a form, so a lone email field on "/login" is a login. With more
text fields, the address says more about the page than about the fields.

The options of a dropdown ([dropdown-options.ts](./dropdown-options.ts)) are read in two ways:

- **A list of months or years** supports a month or year role, but only one that the field names.
  Twelve numbers without a telling text may be anything.
- **A list of other things than countries** takes the country role from the field's words, which a
  picker for a language or a market often has. Countries are recognised by their names, in almost 40
  languages, because such pickers use country codes too. `autocomplete` still counts, and a list of
  fewer than five options is not judged.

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
| Beside the password | 4.0     |
| Longest match       | 2.0     |
| **Total**           | **8.6** |

`none` stays at its starting value of 3, and every other role at 0 or less, so `username` wins. The
form signals (one password, one text field, a username field) make `account-login` the most probable
category. That pair leads to the fill type Login.

A code goes with the login only where a returning user signs in, resets or changes a password. In a
form for a new account, personal details, an address or a card, it is a captcha or confirms an email
or phone, and its fill type is `none`.

A username in a card form leads to `none` as well. It is mostly the nickname of the card, which no
identity holds.

`explainField` returns this breakdown for any field. In a development build with the dev flag
`fillAssistDevTools`, the triage page ("Triage Autofill Issues" in the context menu) shows the
likeliest answers with their breakdown, whatever the feature flags for field scoring say. Its JSON
report holds all of them.

## How the inline menu uses it

[menu-offers.ts](./menu-offers.ts) turns the classification into an offer for each field, following
`classified_offer` in the rules. The menu asks for it in two places:

- **The content script** (`AutofillOverlayContentService`) decides which fields get a menu. It asks
  the background for the flag once per frame, before the first field is evaluated, and keeps the
  answer until the page is loaded again. No answer means off. Fill Assist rules, SSH keys and ignored
  input types still come first, and an item type that the user has turned off leaves no menu.
- **The background** (`OverlayBackground`) picks the fields for a current password, a generated
  password and a split verification code. It does not read the flag. The focused field's data says
  which way its frame went, so both sides agree even if the flag changes while a page is open.

A form that holds a current and a new password changes a password, so the menu offers the saved one
on the current password only, and autofill keeps it out of the new one. New passwords that are hidden
beside a visible password do not count: they belong to a sign-up or reset form that the page keeps
beside its login.

A password input gets no menu if nothing tells what its form is for: no text beside any field, no
telling name or `autocomplete`, and no wording of the form or page address. The user could not tell why
the menu is there. The field is still classified as a password, so a fill that the user asks for
reaches it.

Offers are kept with the page details they were decided for, until a new collection brings new page
details or a hidden field becomes visible. A login dialog that opens is an example. The collector
(`CollectAutofillContentService`) then names the shown fields, and `updateOffersBeside` decides again
for every field of their forms: it adds, changes or removes the menu, and opens it again on a focused
field whose offer changed. It also has the background collect the page again at the next focus, since
the background works with a copy. Other changes to a field, such as a new label, wait for the next
collection.

## How autofill uses it

[fill-targets.ts](./fill-targets.ts) chooses the fields that an item's values go in, following the
`Fill…` rules. `AutofillService` asks for them in the background, reads the flag for every fill, and
writes the values with the same code as before. An error while reading the flag means off.

- **The item is taken as given.** The user chose it, so a card or an identity goes wherever its roles
  are found. Fields for a login are looked for in the forms that want one, and in others only when no
  visible field wants one.
- **A role has to win.** A value goes only in a field whose most probable role fits it. A last name
  field is not filled with a first name because there is no better place for it.
- **A phone field is the last choice for a login's username.** It gets it only when the form has no
  username or email field for it, or when the user is in the phone field. On a sign-up form that has
  either, the phone field is left alone even then.
- **A fill that nobody asked for needs more certainty.** Autofill on page load and automated login
  fill a field only if the item's fill type has a probability of at least 0.7. A caller says
  `userInitiated` when a user asked. If it says nothing, the stricter rule applies.
- **A generated password goes where the menu offers one.** It is written to every field of the focused
  form on which [menu-offers.ts](./menu-offers.ts) offers to generate a password, and to no other.
- **The whole form is classified, even if only some of its fields may be filled.** A caller that
  leaves fields out of the page details passes the complete ones as `wholeDetails`.

Custom fields, Fill Assist rules and SSH keys do not use the classifier.

## Changing how fields are classified

Look at the reasons first. Then change the smallest thing that explains the mistake:

- **A word is missing or misleading:** edit [vocabulary.ts](./vocabulary.ts).
- **A signal counts too much or too little:** edit a weight, as below.
- **The right role and category lead to the wrong menu:** change `classified_offer` in
  [field-scoring.allium](./field-scoring.allium) first, then [menu-offers.ts](./menu-offers.ts).
- **The right role and category lead to the wrong field being filled:** change the `Fill…` rules there
  first, then [fill-targets.ts](./fill-targets.ts).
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
