# Spec Delta

## MODIFIED Requirements

### Requirement: Form context

The form category SHALL be judged from the fields that share a form. Fields outside any form SHALL be judged together with the other formless fields of the same frame, except a search box, which SHALL be judged on its own. When a form or formless group has a visible password field, only its visible fields SHALL count towards the category.

#### Scenario: Same email field in different forms

- **WHEN** identical email fields appear in a login form and in a contact form on one page
- **THEN** the first is most probably Login and the second most probably Identity

#### Scenario: First screen of a two-step login

- **WHEN** a frame's only field is labelled "Username" and there is no password field
- **THEN** the most probable fill type is Login

#### Scenario: Hidden sign-up fields beside a visible login

- **WHEN** a form shows an email and a password field, and also holds hidden fields for a new password and its confirmation
- **THEN** the most probable fill type of the visible fields is Login

#### Scenario: Hidden password on the first screen of a login

- **WHEN** a login form shows only an email field and holds a hidden password field
- **THEN** the hidden password counts as evidence, and the most probable fill type of the email is Login

#### Scenario: Search box in the page header

- **WHEN** a frame has a search box and a newsletter email field, both outside any form
- **THEN** the search box does not count towards the category of the email field

## ADDED Requirements

### Requirement: Page address of formless fields

A formless group with exactly one visible text field SHALL be judged by the words of the page address as well, as a form without an address of its own is. A formless group with more visible text fields SHALL NOT be.

#### Scenario: Formless login step

- **WHEN** a page whose path is "/login" has a single email field outside any form and no password field
- **THEN** the most probable fill type of the field is Login

#### Scenario: Several formless fields on a login page

- **WHEN** a page whose path is "/login" has several visible text fields outside any form
- **THEN** the page address does not count towards their category

### Requirement: Words inside a longer match

A word SHALL NOT count for its role where it is part of a longer phrase that names another role.

#### Scenario: Expiry month named by a longer phrase

- **WHEN** a dropdown in a card form is labelled "Expiration date" and named "cardExpirationMonth"
- **THEN** its most probable role is the expiry month

#### Scenario: Email address with an unrelated name

- **WHEN** a field is labelled "Email address" and its name holds the word "address"
- **THEN** its most probable role is email

### Requirement: General card words

"Credit card" or a similar general word SHALL NOT count as a card number on a field that also names another card value.

#### Scenario: Security code in a card section

- **WHEN** a field in a card form is labelled "CVV" and its name is "payment[credit_card][cvv]"
- **THEN** its most probable role is the card security code

#### Scenario: Only a general card word

- **WHEN** a field in a card form is labelled "Credit card" and names no other card value
- **THEN** its most probable role is the card number

### Requirement: Codes in context

"Code" or "pin" on its own SHALL count as a one-time code only when the rest of the text does not say what kind of code it is. In a text of more than twelve words, only the word before it SHALL be judged.

#### Scenario: Code of something else

- **WHEN** a form has a field labelled "Class code"
- **THEN** the most probable fill type of that field is none

#### Scenario: Code of something else in a long label

- **WHEN** a form has a field labelled "Enter the class code that your teacher gave you at the start of the school year"
- **THEN** the most probable fill type of that field is none

#### Scenario: Plain code

- **WHEN** a login step has a single field labelled "Enter your code"
- **THEN** its most probable role is a one-time code

#### Scenario: Code used to sign in

- **WHEN** a login form has a text field labelled "Customer code" and one password field
- **THEN** the most probable fill type of the text field is Login

### Requirement: Labels that ask to search

A label or placeholder that starts with a word for searching SHALL speak for a search box, and for no other role that is filled. The field's other evidence SHALL still count.

#### Scenario: Search for something with an address

- **WHEN** a field's only text is the label "Search address or ID"
- **THEN** the most probable fill type is none

#### Scenario: Address lookup in a checkout

- **WHEN** a field in an address form is labelled "Search for your address", is named "address1" and declares `autocomplete="address-line1"`
- **THEN** its most probable role is the first address line

### Requirement: Dropdown contents

The options of a dropdown SHALL count as evidence. A list of months or years SHALL support the month or year roles that the field itself names. A dropdown with five or more options that are not countries SHALL NOT be taken for a country because of its words.

#### Scenario: Month list with a label for the whole date

- **WHEN** a dropdown in a card form lists twelve months, is labelled "Card expiration date" and has a name that says month
- **THEN** its most probable role is the expiry month

#### Scenario: Unlabelled list of numbers

- **WHEN** a dropdown without any telling text lists the numbers 1 to 12
- **THEN** the options alone do not make it a month

#### Scenario: Language picker named after countries

- **WHEN** a dropdown is labelled "Select your language", is named "countrySelect" and lists languages
- **THEN** the most probable fill type is none

#### Scenario: Country list in another language

- **WHEN** an address form has a dropdown labelled "Land" that lists countries by their German names
- **THEN** its most probable role is country

### Requirement: Text field beside a password

The only visible text field beside a single visible password field SHALL count as evidence for a username when the field has a label or placeholder. A field that wants nothing, such as a captcha, SHALL NOT count as a text field here.

#### Scenario: Identifier with an unknown name

- **WHEN** a login form has a text field labelled "Student ID" and one password field
- **THEN** the most probable fill type of the text field is Login

#### Scenario: Captcha in the login form

- **WHEN** a login form has a text field labelled "Registration number", a password field and a captcha field
- **THEN** the most probable fill type of the first is Login and of the captcha none

#### Scenario: Field without any text

- **WHEN** a form has a text field without a label or placeholder and one password field
- **THEN** its position does not count as evidence for a username

### Requirement: Wording of a new account

A field whose own words ask to create an account or a password SHALL count as evidence that its form creates an account.

#### Scenario: Create a password

- **WHEN** a form without a telling heading has an email field and a single password field labelled "Create a password"
- **THEN** the most probable fill type of both is Account creation

### Requirement: New-password value on a text field

`autocomplete="new-password"` SHALL count only on a password input.

#### Scenario: Value used to suppress suggestions

- **WHEN** a text field labelled "Language" declares `autocomplete="new-password"`
- **THEN** the most probable fill type is none

### Requirement: Password input for a code

A password input whose words name a code and no password SHALL count as a field that wants nothing, unless its form asks for a card. On a password input, "PIN" SHALL count as the name of the password whatever words stand beside it, unless another text of the field names a code.

#### Scenario: Masked device code

- **WHEN** a login step has a single password input labelled "Verification code"
- **THEN** the most probable fill type is none

#### Scenario: Login with a PIN

- **WHEN** a login form has a text field labelled "Customer number" and a password input labelled "PIN"
- **THEN** the most probable fill type of both is Login

#### Scenario: PIN with a word beside it

- **WHEN** a login form has a text field and a password input labelled "Access PIN", "One-time PIN" or "PIN code"
- **THEN** the most probable fill type of the password input is Login

#### Scenario: Masked card security code

- **WHEN** a card form has a password input labelled "Security code"
- **THEN** the most probable fill type is Card
