# Proposal

## Why

Field scoring gives far more right offers than today's heuristics, but the inline menu flag misses its bar: it makes more unwanted offers, and login and account creation are slightly worse on synthetic patterns. Filling a card also got worse. Tests on form-corpus show that most of these mistakes come from evidence that is missing or read without its context, so fitting the weights would not fix them. New signals also change what is fitted, so they have to come first.

## What Changes

- **Read words in context.** A word inside a longer match of another role no longer counts for its own role. "Code" alone, "credit card" beside another card value, and labels that start with "Search" are read more carefully.
- **Use evidence that is collected but ignored.** The options of a dropdown, which fields are visible, and the page address for fields outside any form.
- **Judge a form by the right fields.** Hidden fields do not count towards what a form with a visible password is for. A search box outside any form is judged on its own.
- **Recognise more logins and sign-ups.** The only text field beside a single password is read as the username. Wording such as "Create a password" speaks for a new account.
- **Stop offering a login for a code** on forms that want personal details or a new account.
- **Keep offers current** when a hidden field becomes visible.
- **Make classification faster** without changing its answers, and measure it in a browser. This is the open task 7.2 of `weighted-field-scoring`.

Not in this change:

- Fitting the weights, reviewing five debatable labels and settling how the menu flag's bar is counted. These happen in form-corpus after this change.
- Rules that rest on a single page or on word lists (design.md, Decision 8).
- Changes to what the collector gathers.
- Automatic fills on sign-up forms. Losing them is intended.
- Turning on either flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `field-classification`: which fields and page details count as form context, more words with a second meaning, dropdown options and field position as evidence, and when `autocomplete="new-password"` counts.
- `inline-menu-field-offers`: no login offer for a code on forms that want personal details or a new account, and offers that follow a field's visibility. New passwords that are hidden beside a visible login do not make it a form that changes a password.
- `autofill-field-selection`: the same rule for hidden new passwords when a login is filled.

## Impact

- **Changed code**: `signals.ts`, `vocabulary.ts`, `types.ts`, `classifier.ts`, `fill-type-table.ts`, `menu-offers.ts`, `classified-groups.ts` and `weights.ts` (starting values for the new signals only) and the new `dropdown-options.ts` and `words.ts` in `apps/browser/src/autofill/field-scoring/`. Also the place where the collector updates a field's visibility, and `autofill-overlay-content.service.ts`, which then updates the menus.
- **Documentation**: `field-scoring/design.md`, and `field-scoring.allium` where a menu rule changes.
- **form-corpus**: five labels to review. New signals need weights, so its generator has to include them.
- **Users**: no change while the flags are off.
