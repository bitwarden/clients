# Proposal

## Why

With field scoring on, the inline menu makes 10 unwanted offers on the labelled pages in form-corpus, against 9 with today's heuristics. The menu flag may not be turned on while scoring makes more. Nine of the 10 are on pages labelled since 2026-12-30, which the rules had not been tuned against, and 7 rest on a single piece of evidence, such as "name" in "Airline Name".

## What Changes

- **One `autocomplete` value on several dropdowns** counts only on those whose own words agree. A page gave "State" and two unrelated questions the same value.
- **A dropdown is no email field**, even if its name holds "email".
- **A date with a day is no card expiry**, as in "Policy start date (MM-DD-YYYY)".
- **A code of something else** stays one if another text of the field says only "code".
- **A box for looking up an address wants nothing**, unless `autocomplete` says that it holds a part of the address.

Not in this change:

- "Name" of a thing, as in "Airline Name". A rule for it was tried and left out, see Results in design.md. These 3 offers stay.
- Account creation and recovery, see `improve-account-creation-and-recovery`.
- Weights. A trial fit, cross-validated by site, was no better than the weights set by hand.
- A company search that declares `autocomplete="organization"`. It keeps its offer.
- Labels, which are decided in form-corpus. One is to be settled there first, see design.md.
- Turning on either flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `field-classification`: `autocomplete` shared by dropdowns, email in dropdowns, dates with a day, codes of something else and address lookups.

## Impact

- **Changed code**: `signals.ts` and `vocabulary.ts` in `apps/browser/src/autofill/field-scoring/`, with their tests.
- **Documentation**: `field-scoring/design.md`.
- **Users**: no change while the flags `inline-menu-field-scoring` and `autofill-field-scoring` are off.
