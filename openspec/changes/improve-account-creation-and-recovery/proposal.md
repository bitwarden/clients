# Proposal

## Why

Forms for a new account are where field scoring is weakest: 45 of 60 fields on ordinary and reported pages get the right offer, against 95% of all fields. What a field holds is mostly read correctly; what its form is for is not. A person who signs up is then offered an identity or a saved login in place of a new one. Two emails on recovery forms, which today's heuristics get right, are missed for similar reasons.

## What Changes

- **A route after "#" counts as part of the address**, as in "/#/sign-up".
- **A lone email on a sign-up address** is the first step of a new account, not a newsletter, unless the form speaks of a newsletter.
- **A password asked for twice** speaks for a new account, even in a long form with names, an address or a payment.
- **Wording for a new account outweighs a wrong `autocomplete="current-password"`.**
- **"Find" in a heading** speaks for a search only if it does not ask for an account.
- **Recovery is recognised by more wording**: "find your account", "recovery email" and a "Forgot your password?" beside a lone email.

Not in this change:

- Unwanted offers, see `fix-single-cue-offers`, which comes first.
- Fitting weights. A single weight may be overridden with a reason.
- A form for a new account with neither a password nor wording for an account.
- Turning on either flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `field-classification`: evidence that a form creates or recovers an account.

## Impact

- **Changed code**: `signals.ts`, `vocabulary.ts` and possibly `types.ts`, `weights.ts` and `weight-overrides.ts` in `apps/browser/src/autofill/field-scoring/`, with their tests.
- **Documentation**: `field-scoring/design.md`.
- **form-corpus**: a small batch of new sites, captured and labelled by a person, as a fresh check.
- **Users**: no change while the flags `inline-menu-field-scoring` and `autofill-field-scoring` are off.
