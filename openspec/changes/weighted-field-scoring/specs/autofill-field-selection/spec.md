# Spec Delta

## Purpose

Defines how autofill chooses which fields receive a vault item's values, when it works from the shared classification.

## ADDED Requirements

### Requirement: Autofill flag

Autofill SHALL choose fields from the classification only when the feature flag `autofill-field-scoring` is on. When it is off, or its value cannot be determined, autofill SHALL choose fields as it did before this change. This flag SHALL work independently of the inline menu flag.

#### Scenario: Flag off

- **WHEN** the flag is off
- **THEN** the same fields receive the same values as before this change

#### Scenario: Only the autofill flag is on

- **WHEN** the autofill flag is on and the inline menu flag is off
- **THEN** autofill uses the classification and the menu uses its previous behavior

### Requirement: Best field for each value

Autofill SHALL write a value only to an eligible field whose most probable role is the role of that value, and SHALL fill nothing when there is no such field. When several fields qualify, each card or identity value and each form's username SHALL go to the best match only.

#### Scenario: Two candidate usernames

- **WHEN** a login form has a "Username" field and a "Nickname" field
- **THEN** the username is filled in "Username" only

#### Scenario: No match

- **WHEN** no field on the page is most probably a phone number
- **THEN** the identity's phone number is not filled

#### Scenario: Similar field without a match

- **WHEN** a form has a "Last name" field and no "First name" field
- **THEN** the last name is filled and the first name is not filled anywhere

### Requirement: Fields of a login

A login's username SHALL fit a username, email or phone field. Its password and verification code SHALL go to every qualifying field of a form, because a form may ask for a password twice or split a code over several fields. Forms that change a password are the exception, see "Saved passwords stay out of new-password fields".

#### Scenario: Login that asks for an email

- **WHEN** a login form asks for an email and a password
- **THEN** the login's username is filled in the email field

#### Scenario: Second step with only a code

- **WHEN** a form's only field is a verification code and codes are allowed for this fill
- **THEN** the login's code is filled

### Requirement: The user's choice counts

When a user picks an item to fill, autofill SHALL take the item's type as given and SHALL NOT refuse because the form looks like it wants another type. A field the user focused SHALL be preferred over an equally eligible one.

#### Scenario: Identity chosen on a sign-up form

- **WHEN** a user chooses an identity on a form most probably meant for account creation
- **THEN** its name and email are filled in the matching fields

#### Scenario: Two login forms

- **WHEN** a page has two login forms and the user fills from a field in the second
- **THEN** only the second form is filled

### Requirement: Stricter without user action

Filling that the user did not ask for, on page load or by a sign-in policy, SHALL need a higher probability than filling a user asked for, and SHALL take the form's most probable purpose into account. When the probability is too low, nothing SHALL be filled.

#### Scenario: Uncertain field on page load

- **WHEN** a field is slightly more probably a username than none and the page has just loaded
- **THEN** it is not filled

#### Scenario: Same field on request

- **WHEN** the user asks to fill that same field
- **THEN** it is filled

#### Scenario: Uncertain field under a sign-in policy

- **WHEN** a sign-in policy starts an automated login and no field is probable enough
- **THEN** nothing is filled or submitted

#### Scenario: Newsletter on page load

- **WHEN** a page's only email field is most probably for a newsletter
- **THEN** the login's username is not filled on page load

#### Scenario: Username without a password on page load

- **WHEN** a login form has a username field and no password field to fill, and the page has just loaded
- **THEN** the username is not filled

### Requirement: Saved passwords stay out of new-password fields

On a form that changes or resets a password, autofill SHALL NOT put the saved password in a field that is most probably a new password, and SHALL put it in one field at most. On other forms it SHALL fill new passwords only when the user asked for the fill and the caller asks to fill new passwords.

A form changes or resets a password when that is its most probable purpose, or when it holds both a current and a new password and is not most probably for account creation.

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

### Requirement: Generated passwords go where they were offered

When a user accepts a generated password from the inline menu, autofill SHALL put it in every field of that form on which the menu would offer to generate one, and in no other field.

#### Scenario: Sign-up password classified as an ordinary password

- **WHEN** the menu offers to generate a password on a sign-up field whose most probable role is password, and the user accepts
- **THEN** that field receives the generated password

#### Scenario: Change-password form

- **WHEN** a user accepts a generated password on a form with one current and two new password fields
- **THEN** only the two new password fields receive it

### Requirement: Existing fill protections still apply

Checks for untrusted frames, insecure pages, master password reprompt, visibility, read-only and disabled fields, and options such as filling only empty fields SHALL apply as before, whatever the classification says.

#### Scenario: Untrusted frame

- **WHEN** a login field in an untrusted frame is certain to be a password
- **THEN** the untrusted frame check still applies

### Requirement: Unchanged fill paths

Custom fields, linked fields, SSH key items and pages with Fill Assist site rules SHALL be filled as before. How values are formatted, such as card expiry dates and split verification codes, SHALL also stay the same.

#### Scenario: Custom field

- **WHEN** an item has a custom field whose name matches a field on the page
- **THEN** it is filled as before, and that field is not filled with anything else

#### Scenario: Combined expiry date

- **WHEN** a single field holds the card's month and year
- **THEN** the date is written in the same format as before this change
