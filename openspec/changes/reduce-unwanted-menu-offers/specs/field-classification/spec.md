## ADDED Requirements

### Requirement: Rows of a list

The words of a text field SHALL NOT count where at least three text fields of its form share its name and that name ends in "[]". They SHALL still count where the name itself says what the field holds, and where they name a one-time code.

#### Scenario: Table of other people

- **WHEN** a form has text fields labelled "Name, Row 1", "Address, Row 1" and "Email, Row 1" that are all named "input_11[]"
- **THEN** the most probable fill type of each is none

#### Scenario: Fields that share a plain name

- **WHEN** a form's fields for a name, an address and an email are all named "field"
- **THEN** the most probable fill type of each is Identity

#### Scenario: Code split over a list of inputs

- **WHEN** a login step has six inputs named "digits[]" that are labelled "One-time code"
- **THEN** the most probable fill type of each is Login

### Requirement: Username in a card form

A username in a form that is most probably a card form SHALL NOT lead to an identity.

#### Scenario: Nickname of a card

- **WHEN** a card form with a card number and security code has a field labelled "Nickname"
- **THEN** the most probable fill type of that field is none

### Requirement: Contacts of a company

A field that names customer service or customer support SHALL most probably want nothing.

#### Scenario: Phone number of the card's bank

- **WHEN** a card form has a field labelled "Card Customer Service Phone" and a field labelled "Phone"
- **THEN** the most probable fill type is none for the first and Identity for the second
