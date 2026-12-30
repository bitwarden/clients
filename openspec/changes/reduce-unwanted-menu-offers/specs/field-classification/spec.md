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

### Requirement: Organization a login is for

A field that asks which organization a login is for SHALL most probably be an organization, and SHALL NOT keep the form from being read as a login.

#### Scenario: Login that asks for an organization

- **WHEN** a form has the fields "Email", "Org Name" and a password
- **THEN** the most probable role of "Org Name" is organization and its fill type is Identity
- **AND** the most probable fill type of the email and the password is Login

#### Scenario: Login that asks for a school or district

- **WHEN** a form has the fields "Email", "School/District ID" and a password
- **THEN** the most probable role of "School/District ID" is organization and its fill type is Identity
- **AND** the most probable fill type of the email and the password is Login

#### Scenario: District of an address

- **WHEN** a form has the fields "Street address", "District" and "City"
- **THEN** the most probable role of "District" is a part of the address

### Requirement: Only password of a form

The only visible password input of a form SHALL be read as a current password unless the field itself names a password.

#### Scenario: Login in a language without vocabulary

- **WHEN** a form has a text field labelled "Användarnamn" and a password input labelled "Lösenord"
- **THEN** the most probable fill type of both is Login

#### Scenario: Lone field for a new password

- **WHEN** a form's only field is a password input labelled "New password"
- **THEN** its most probable fill type is AccountCreation
