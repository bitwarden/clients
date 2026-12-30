# Proposal

## Why

With field scoring on, the inline menu makes more unwanted offers than today's heuristics on pages that users reported, 6 against 3. The menu flag may not be turned on while that is so. Most of these offers come from a single word in a longer label, such as "phone" in "Card Customer Service Phone".

## What Changes

- **Rows of a list want nothing.** Fields that share a name such as "guests[]" ask about other people or things.
- **A username in a card form gets no identity.** A "nickname" there is the name of the card.
- **Contacts of a company want nothing.** "Customer service" and "customer support" are words of the role `none`.

Not in this change:

- Weights, which are still to be fitted.
- Debatable labels, which are decided in form-corpus.
- The collector, which takes a bare `readonly` attribute for false. A fix would change the heuristics and the fill with the flags off.
- Turning on either flag.

## Capabilities

### New Capabilities

None.

### Modified Capabilities

- `field-classification`: list rows, usernames in card forms and contacts of a company.

## Impact

- **Changed code**: `signals.ts`, `fill-type-table.ts` and `vocabulary.ts` in `apps/browser/src/autofill/field-scoring/`.
- **Documentation**: `field-scoring/design.md`.
- **Users**: no change while the flags are off.
