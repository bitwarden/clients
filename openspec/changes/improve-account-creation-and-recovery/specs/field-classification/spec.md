# Spec Delta

## ADDED Requirements

### Requirement: Route after the hash

Where the part of an address after "#" is a route, its words SHALL count like those of the path. Any other part after "#", and the query, SHALL NOT count.

#### Scenario: Sign-up page of a single-page app

- **WHEN** a form with an email and a password field has the address "/?locale=en#/sign-up"
- **THEN** the most probable fill type of both is Account creation

#### Scenario: Jump to a part of the page

- **WHEN** a form's address is "/news#register"
- **THEN** the part after "#" does not count towards its category

### Requirement: Lone email on a sign-up address

A form whose only text field is an email and whose address names signing up or registering SHALL most probably create an account, unless its wording speaks of a newsletter.

#### Scenario: First step of a new account

- **WHEN** a form with the address "/register" has an email as its only text field
- **THEN** the most probable fill type of the email is Account creation

#### Scenario: Newsletter with a sign-up address

- **WHEN** a form with the address "/newsletter/signup" has an email as its only text field
- **THEN** the most probable fill type of the email is Identity

#### Scenario: Newsletter form styled as a sign-up

- **WHEN** a form with the class "signup-form" and the address "/" has an email as its only text field and the heading "Subscribe to our newsletter"
- **THEN** the most probable fill type of the email is Identity

### Requirement: Password asked for twice

A form with a password field and a second one that confirms it, and none for a current password, SHALL most probably create an account, whatever personal details it asks for besides, unless its wording speaks of recovery.

#### Scenario: Membership with a payment

- **WHEN** a form with the heading "Payment" has fields for a first name, a last name, an email, "Password", "Password Confirm", a country and a state
- **THEN** the most probable fill type of the email and of both passwords is Account creation
- **AND** the most probable fill type of the names is Identity

#### Scenario: New password after a reset

- **WHEN** a form with the heading "Reset your password" has only the fields "New password" and "Confirm password"
- **THEN** its most probable category is account recovery

### Requirement: Wrong declaration of a current password

`autocomplete="current-password"` SHALL NOT make a form a login where its address and the names of its fields speak for a new account.

#### Scenario: Sign-up that declares a current password

- **WHEN** a form with the address "/signup" has fields with the ids "new-account-email", "new-account-username" and "new-account-password", and the last declares `autocomplete="current-password"`
- **THEN** the most probable fill type of all three is Account creation

#### Scenario: Login that links to a sign-up

- **WHEN** a form with the address "/login" has an email and a password that declares `autocomplete="current-password"`, under the heading "Log in or sign up"
- **THEN** the most probable fill type of both is Login

### Requirement: New account without a password

Personal details with an email SHALL count as a form for a new account where its address or heading names the account that is created. "Registration" on its own SHALL NOT be enough.

#### Scenario: Registration of an account

- **WHEN** a form with the address "/account/registration" has fields for a first name, a last name, an email and a phone number
- **THEN** the most probable fill type of the email is Account creation
- **AND** the most probable fill type of the names and the phone number is Identity

#### Scenario: Registration for an event

- **WHEN** a form with the address "/event/registration" has fields for a first name, a last name and an email
- **THEN** the most probable fill type of the email is Identity

### Requirement: Finding an account

"Find" in a heading SHALL NOT speak for a search where the heading is about an account.

#### Scenario: Heading of a recovery page

- **WHEN** a form with the heading "Let's find your account" has a single field labelled "Recovery email address"
- **THEN** the most probable fill type of the field is Login

#### Scenario: Heading of a sign-up page

- **WHEN** a form with the heading "Create your account to find and book care" has fields for an email, a first name and a last name
- **THEN** the most probable fill type of the email is Account creation

#### Scenario: Heading of a search

- **WHEN** a form with the heading "Find a store" has a single text field
- **THEN** its most probable category is search

### Requirement: Recovery wording beside a lone email

Words for recovery in the text around a form's only text field SHALL count towards recovery when the form shows no password.

#### Scenario: Recovery page without a heading

- **WHEN** a form's only field is an email that has the text "Forgot your password?" before it
- **THEN** the most probable fill type of the email is Login

#### Scenario: Login with a recovery link

- **WHEN** a login form has a username and a password field with the text "Forgot your password?" beside it
- **THEN** the text does not count towards its category
