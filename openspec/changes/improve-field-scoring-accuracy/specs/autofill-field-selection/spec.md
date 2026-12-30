# Spec Delta

## MODIFIED Requirements

### Requirement: Saved passwords stay out of new-password fields

On a form that changes or resets a password, autofill SHALL NOT put the saved password in a field that is most probably a new password, and SHALL put it in one field at most. On other forms it SHALL fill new passwords only when the user asked for the fill and the caller asks to fill new passwords.

Which forms these are, see "Forms that change a password".

#### Scenario: Change-password form

- **WHEN** a user fills a login on a form with one current and two new password fields
- **THEN** only the current password field receives the saved password

#### Scenario: Reset-password form

- **WHEN** a user fills a login on a reset-password form with two new password fields
- **THEN** neither field receives the saved password

#### Scenario: Change-password form taken for a login form

- **WHEN** a form with a current and a new password field is most probably classified as a login form
- **THEN** only the current password field receives the saved password

#### Scenario: Sign-up form on request

- **WHEN** a user asks to fill a login, including new passwords, and the page has only a sign-up form
- **THEN** its password fields receive the saved password, as before this change

#### Scenario: Sign-up form on page load

- **WHEN** a page with only a sign-up form loads
- **THEN** its password fields are not filled

## ADDED Requirements

### Requirement: Forms that change a password

A form changes or resets a password when that is its most probable purpose, or when it holds both a current and a new password and is not most probably for account creation. New passwords that are hidden beside a visible password SHALL NOT count, but a hidden current password SHALL.

#### Scenario: Login form that holds hidden new passwords

- **WHEN** a user fills a login on a form with a visible email and password, and hidden fields for a new password and its confirmation
- **THEN** the form is filled as a login, and the hidden fields stay empty

#### Scenario: Hidden current password

- **WHEN** a user fills a login on a form with a hidden current password and a visible new password that is most probably classified as a login form
- **THEN** the new password field does not receive the saved password
