# Spec Delta

## ADDED Requirements

### Requirement: Codes on other forms

The menu SHALL NOT offer a login or its verification code on a code field of a form that asks for personal details, an address or a card, or that creates an account.

#### Scenario: Captcha on a contact form

- **WHEN** a contact form with a name, an email and a message has a field labelled "Verification code"
- **THEN** the menu does not appear on that field

#### Scenario: Code that confirms a new account

- **WHEN** an account creation form has a field labelled "Verification code"
- **THEN** the menu does not appear on that field

#### Scenario: Second step of a login

- **WHEN** a login step has a single field labelled "Verification code" and the user is entitled to codes
- **THEN** the menu offers the verification code

### Requirement: Offers follow visibility

When a hidden field becomes visible, the menu SHALL decide what to offer in its form from the fields that are visible then.

#### Scenario: Login dialog opens

- **WHEN** a form's password field was hidden while the page was collected and becomes visible
- **THEN** the offers on the form's fields are the same as if the page had been collected with the field visible
