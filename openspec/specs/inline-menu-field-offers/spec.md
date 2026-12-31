# inline-menu-field-offers Specification

## Purpose

Defines how the inline menu decides whether to appear on a field and which kind of vault item to offer, when it works from the shared classification.

## Requirements

### Requirement: Inline menu flag

The inline menu SHALL use the classification only when the feature flag `inline-menu-field-scoring` is on. When it is off, or its value cannot be determined, the menu SHALL behave as it did before this change.

#### Scenario: Flag off

- **WHEN** the flag is off
- **THEN** every field gets the same offer as before this change

#### Scenario: Flag state unavailable

- **WHEN** a page is processed and the flag's value cannot be read
- **THEN** the menu uses the previous behavior

### Requirement: One path per page

The flag's value SHALL be known before the first field of a frame is evaluated, and SHALL stay the same for that frame until the page is loaded again.

#### Scenario: Flag read before the first field

- **WHEN** a page's fields are collected before the flag's value has arrived
- **THEN** no field is evaluated until it has arrived or failed

#### Scenario: Flag changes while a page is open

- **WHEN** the flag is turned on while a page is open
- **THEN** that page keeps its current behavior until it is reloaded

### Requirement: Offer the most probable fill type

The menu SHALL offer the most probable fill type of a field, and SHALL NOT appear when that is none. A password input without any cue is the exception, see "Password input without any cue".

#### Scenario: Identity most probable

- **WHEN** Identity is the most probable fill type of a field
- **THEN** the menu offers identities

#### Scenario: None most probable

- **WHEN** none is the most probable fill type
- **THEN** the menu does not appear

### Requirement: Turned-off item types are not replaced

When the most probable fill type is one the user has turned off in the inline menu, the menu SHALL NOT appear, and SHALL NOT offer another type instead.

#### Scenario: Cards turned off

- **WHEN** a field is most probably Card and the user has turned off cards in the inline menu
- **THEN** the menu does not appear on it

#### Scenario: Identities turned off on a sign-up form

- **WHEN** a field is the username of a new account and the user has turned off identities in the inline menu
- **THEN** the menu appears without identities

### Requirement: Password and code behavior

The menu SHALL offer to generate a password on new passwords and on passwords of an account creation form, offer the saved password on the current password of a change form, and offer verification codes only to users entitled to them. What is offered SHALL follow from the most probable role among those that lead to the field's fill type, so that every offered type has a matching behavior. New passwords that are hidden beside a visible password SHALL NOT make a form a change form.

#### Scenario: Sign-up password

- **WHEN** a password field is most probably part of an account creation form
- **THEN** the menu offers to generate a password

#### Scenario: Current password on a change form

- **WHEN** a form has one current password and two new passwords
- **THEN** the menu offers the saved login on the first and password generation on the others

#### Scenario: Login that holds hidden sign-up fields

- **WHEN** a login form shows an email and a password field, and also holds hidden fields for a new password and its confirmation
- **THEN** the menu offers logins on both visible fields

#### Scenario: Verification code without premium

- **WHEN** a field is a verification code and the user is not entitled to codes
- **THEN** the menu does not appear on it

#### Scenario: Role and fill type disagree

- **WHEN** a field of a login form is most probably Login, because username and email together outweigh new password, while new password is its likeliest single role
- **THEN** the menu offers logins

### Requirement: Existing menu protections still apply

Visibility, read-only, disabled and sandboxed frame checks, ignored input types, Fill Assist site rules and SSH key handling SHALL apply as before, whatever the classification says.

#### Scenario: Hidden login field

- **WHEN** a hidden field is most probably Login
- **THEN** the menu does not appear on it

#### Scenario: Fill Assist rule present

- **WHEN** a Fill Assist rule names a field
- **THEN** the rule decides the offer and the classification is not used for that field

### Requirement: Saving typed values

When a user types into classified fields and adds a new item from the menu, each typed value SHALL be saved under the item property that matches the field's most probable role.

#### Scenario: New identity from a contact form

- **WHEN** a user types into fields classified as first name and phone and adds an identity
- **THEN** the new identity has that first name and phone

### Requirement: Codes on other forms

The menu SHALL NOT offer a login or its verification code on a code field of a form that asks for personal details, an address or a card, or that creates an account.

#### Scenario: Captcha on a contact form

- **WHEN** a contact form with a name, an email and a message has a field labelled "Verification code"
- **THEN** the menu does not appear on that field

#### Scenario: Code that confirms a new account

- **WHEN** an account creation form has a field labelled "Verification code"
- **THEN** the menu does not appear on that field

#### Scenario: Sign-up form without a heading

- **WHEN** a form without a heading has an email field, a password field labelled "Create a password" and a field labelled "Verification code"
- **THEN** the menu offers a new account on the email, a generated password on the password, and does not appear on the code

#### Scenario: Contact form without a name

- **WHEN** a form has an email field, a message and a field labelled "Verification code"
- **THEN** the menu offers no login on the email and does not appear on the code

#### Scenario: Second step of a login

- **WHEN** a login step has a single field labelled "Verification code" and the user is entitled to codes
- **THEN** the menu offers the verification code

#### Scenario: Second step that shows the email

- **WHEN** a login step has an email field, a field labelled "Verification code" and no password, and the user is entitled to codes
- **THEN** the menu offers the verification code on the second

### Requirement: Offers follow visibility

When a hidden field becomes visible, the menu SHALL decide what to offer in its form from the fields that are visible then.

#### Scenario: Login dialog opens

- **WHEN** a form's password field was hidden while the page was collected and becomes visible
- **THEN** the offers on the form's fields are the same as if the page had been collected with the field visible

### Requirement: Password input without any cue

The menu SHALL NOT appear on a password input if no field of its form has a text beside it, a telling name or `autocomplete`, and neither the form nor the page address has telling words. A fill that the user asks for SHALL still reach the field.

#### Scenario: Unlabelled form

- **WHEN** a form has only a text input named "e" and a password input named "p", without labels
- **THEN** the menu does not appear on the password input
- **AND** a login that the user chooses to fill writes the password to it

#### Scenario: Label in an unknown language

- **WHEN** the password input of that form is labelled "Lösenord"
- **THEN** the menu offers logins on it
