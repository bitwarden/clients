## MODIFIED Requirements

### Requirement: Offer the most probable fill type

The menu SHALL offer the most probable fill type of a field, and SHALL NOT appear when that is none. A password input without any cue is the exception, see "Password input without any cue".

#### Scenario: Identity most probable

- **WHEN** Identity is the most probable fill type of a field
- **THEN** the menu offers identities

#### Scenario: None most probable

- **WHEN** none is the most probable fill type
- **THEN** the menu does not appear

## ADDED Requirements

### Requirement: Password input without any cue

The menu SHALL NOT appear on a password input if no field of its form has a text beside it, a telling name or `autocomplete`, and neither the form nor the page address has telling words. A fill that the user asks for SHALL still reach the field.

#### Scenario: Unlabelled form

- **WHEN** a form has only a text input named "e" and a password input named "p", without labels
- **THEN** the menu does not appear on the password input
- **AND** a login that the user chooses to fill writes the password to it

#### Scenario: Label in an unknown language

- **WHEN** the password input of that form is labelled "Lösenord"
- **THEN** the menu offers logins on it
