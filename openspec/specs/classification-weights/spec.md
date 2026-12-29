# classification-weights Specification

## Purpose

Defines how the classifier's weights are kept in the clients repository, so they can be edited by hand or regenerated from labelled data without clients depending on that data.

## Requirements

### Requirement: Weights live in clients

All weights the classifier uses SHALL be stored in the clients repository as constant values that a person can read and edit.

#### Scenario: Building without the corpus

- **WHEN** clients is built, type-checked and tested on a machine with no copy of form-corpus and no access to it
- **THEN** every step succeeds and the classifier works

### Requirement: Fitted weights and hand edits are separate

Fitted weights and hand edits SHALL be stored separately. Where both give a value for the same weight, the hand edit SHALL be used.

#### Scenario: Hand edit wins

- **WHEN** the fitted weight for label matches is 2.6 and a hand edit sets it to 3.0
- **THEN** the classifier uses 3.0 for label matches and the fitted value for every other weight

#### Scenario: Regeneration keeps hand edits

- **WHEN** the fitted weights are replaced with a newly generated set
- **THEN** the hand edits are unchanged and still win

### Requirement: Weight tables are checked

Type checking SHALL fail when a fitted weight is missing, or when either table names a signal, role or form category the classifier does not have.

#### Scenario: Missing weight

- **WHEN** a signal is added to the classifier and the fitted weights have no value for it
- **THEN** type checking fails

#### Scenario: Misspelled hand edit

- **WHEN** a hand edit names a signal that does not exist
- **THEN** type checking fails

### Requirement: Hand edits state their reason

Every hand edit SHALL be accompanied by the reason for it.

#### Scenario: Edit without a reason

- **WHEN** a hand edit is added without a reason
- **THEN** type checking fails

### Requirement: Origin without corpus content

The fitted weights SHALL state when they were generated and from which label set version. They SHALL NOT include site names, addresses, page content or captured data.

#### Scenario: Reading the origin

- **WHEN** a person opens the fitted weights
- **THEN** they see a generation date and a label set version, and nothing that identifies a captured page
