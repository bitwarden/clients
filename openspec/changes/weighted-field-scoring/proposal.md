# Proposal

## Why

Today's heuristics offer the right kind of item on about two in three fields of ordinary sites (68.1%, 95% range 63.8% to 73.4%, measured with the form-corpus project). Login works; identity (35% found) and account creation (32% found) mostly do not. The inline menu and the fill script also decide separately what a field is, so they can disagree, and each site fix adds another exception to an ordered list of rules.

A labelled corpus now exists to measure against. A throwaway experiment on it, scored on sites held out of training, raised correct fields from 224 to 300 of 332.

## What Changes

- Add one shared classifier that scores what a form is for and what each field is, from weighted evidence. It returns probabilities and the reasons behind them.
- Treat every signal about a field's meaning as weighted evidence. `autocomplete` and `type="password"` carry strong weights but never decide alone, because pages can declare wrong values.
- Store the weights in clients as constants: a fitted table that can be regenerated as a whole, and a separate table of hand edits that always wins. Clients does not import, fetch or run form-corpus.
- Route the inline menu to the classifier behind the flag `inline-menu-field-scoring`.
- Route heuristic field selection in the fill script to the classifier behind the flag `autofill-field-scoring`.
- Add both flag keys to clients and to the server. Both default to off, and with both off nothing changes.
- Show the classifier's scores and reasons in the autofill triage tool.

Not in this change:

- The weight generator, a separate change in form-corpus. The scored baseline for fill decisions that this plan was waiting for now exists there.
- Changes to what the collector gathers, such as submit button text, and the gaps in collecting and filling that the corpus found since (listed in tasks.md, Workflow follow-up).
- SSH key classification, and removing the old heuristics.

## Capabilities

### New Capabilities

- `field-classification`: what the classifier decides about forms and fields, from which evidence, and what it returns.
- `classification-weights`: how weights are stored, overridden by hand, replaced, and kept independent of the corpus.
- `inline-menu-field-offers`: how the inline menu decides what to offer on a field from the classification, and its flag.
- `autofill-field-selection`: how the fill script chooses fields for a vault item's values from the classification, and its flag.

### Modified Capabilities

None. The project has no specs yet.

## Impact

- **New code**: a self-contained classifier module in `apps/browser/src/autofill/`.
- **Changed code**: `autofill-overlay-content.service.ts`, `overlay.background.ts`, `autofill.service.ts` and its two registrations (`main.background.ts`, popup `services.module.ts`), `runtime.background.ts`, `autofill-triage.service.ts`, `feature-flag.enum.ts`.
- **Server**: two flag keys in `src/Core/Constants.cs`, delivered as a separate pull request in the server repository.
- **Dependencies**: none added. The classifier runs inside content scripts, where third-party code is avoided.
- **Page performance**: scoring runs while a page is collected, so its cost is measured before and after.
- **Users**: no change until a flag is turned on. Self-hosted servers keep today's behavior, since they receive default flag values.
