# Spec Delta

## MODIFIED Requirements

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

## ADDED Requirements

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
