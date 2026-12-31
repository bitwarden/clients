# field-classification Specification

## Purpose

Decides what each form on a page is for and what each of its fields holds, by weighing all available evidence, so that every autofill feature works from the same answer.

## Requirements

### Requirement: Classification of each field

For each collected field of a frame, the classifier SHALL return a probability for every field role, including "none", a probability for every form category of the group the field belongs to, and a probability for every fill type: Login, Account creation, Card, Identity and none. Each set of probabilities SHALL add up to 1.

#### Scenario: Plain login form

- **WHEN** a form holds one field labelled "Username" and one password field
- **THEN** the most probable fill type of both fields is Login

#### Scenario: Newsletter email

- **WHEN** a form's only text field is an email field and its heading reads "Subscribe to our newsletter"
- **THEN** the most probable fill type is Identity, not Login

#### Scenario: Search box

- **WHEN** a text field named "q" has the placeholder "Search"
- **THEN** the most probable fill type is none

#### Scenario: Identity fields without autocomplete

- **WHEN** a contact form has fields labelled "First name", "Last name" and "Phone" with no `autocomplete` values
- **THEN** the most probable fill type of each is Identity

### Requirement: No signal decides alone

Every signal about the meaning of a field or form SHALL contribute through a weight. No single signal, including `autocomplete` and the input type, SHALL fix or exclude a role, form category or fill type regardless of the other evidence.

#### Scenario: Misleading autocomplete is outvoted

- **WHEN** an email field is labelled "Email", named "email" and declares `autocomplete="username"` in a newsletter form
- **THEN** the most probable role is email

#### Scenario: New-password value used to suppress browser autofill

- **WHEN** a field labelled "Username" declares `autocomplete="new-password"` beside a single password field in a login form
- **THEN** the most probable role is username and the most probable fill type is Login

#### Scenario: Correct autocomplete on an otherwise unlabelled field

- **WHEN** a field has no label, placeholder or telling name and declares `autocomplete="cc-number"`
- **THEN** the most probable fill type is Card

### Requirement: Strong evidence outweighs ordinary evidence

A password input type and a recognised `autocomplete` value SHALL each count for more than any one ordinary text match, such as a label, name, id or placeholder.

#### Scenario: Password field with an unhelpful name

- **WHEN** a password input in a login form has a name that matches no password word
- **THEN** its most probable role is a password role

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

### Requirement: Evidence against filling

The classifier SHALL recognise evidence that a field wants nothing filled, and SHALL weigh it like any other evidence.

#### Scenario: Security question

- **WHEN** a field is labelled "What was the name of your first pet?"
- **THEN** the most probable fill type is none

#### Scenario: Job title

- **WHEN** a contact form has a field labelled "Job title", or one that declares `autocomplete="organization-title"`
- **THEN** the most probable fill type of that field is none

### Requirement: Words with a second meaning

The classifier SHALL count a word that often means something else only when the context supports the role. "Number" on its own SHALL count as a card number only when a field of the same form plainly names a card. A card number elsewhere in the form SHALL support only the card roles that a field's own words or `autocomplete` name. A word of up to three letters SHALL match only a whole word of the text.

#### Scenario: Order number on a contact form

- **WHEN** a contact form has a field labelled "Order number" and no field that names a card
- **THEN** the most probable fill type of that field is none

#### Scenario: Unknown field in a card form

- **WHEN** a card form has a field whose words match no role
- **THEN** the most probable role of that field is none

#### Scenario: Short word inside a generated id

- **WHEN** a field's id is "size__c-c41" and nothing else about it names a card
- **THEN** its most probable role is not a card role

#### Scenario: Hint that an answer is required

- **WHEN** a contact form has a field labelled "Your Name Answer required"
- **THEN** the most probable fill type of that field is Identity

### Requirement: Language coverage

The classifier SHALL recognise every non-English word that the existing heuristics recognise for a role it supports.

#### Scenario: German login form

- **WHEN** a login form has a field labelled "Benutzername" and a password field labelled "Passwort"
- **THEN** the most probable fill type of both is Login

### Requirement: Explainable results

For each field, the classifier SHALL be able to report which signals contributed to a role and form category and by how much. The contributions SHALL add up to the score they explain.

#### Scenario: Reasons for a result

- **WHEN** reasons are requested for a field classified as email
- **THEN** the report lists each contributing signal with its contribution, and the sum equals the role's score

### Requirement: Field values are not used

The classifier SHALL NOT read what a field contains, and its results and reasons SHALL NOT include it.

#### Scenario: Filled and empty field

- **WHEN** the same field is classified once empty and once filled in
- **THEN** both results are identical

### Requirement: Same input, same answer

Classification SHALL depend only on the collected page details and the weights. The inline menu and the fill script SHALL get the same probabilities for the same page details.

#### Scenario: Menu and fill agree

- **WHEN** both features classify the same page details
- **THEN** every probability is identical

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

"Code" or "pin" on its own SHALL count as a one-time code only when the rest of the text does not say what kind of code it is. In a text of more than twelve words, only the word before it SHALL be judged. Where the word before "code" in a label or placeholder says that it is a code of something else, "code" on its own in the field's name or id SHALL NOT count either.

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

#### Scenario: Code of something else with a plain name

- **WHEN** a form's only field is named "code" and has the placeholder "Enter Access Code"
- **THEN** the most probable fill type of that field is none

#### Scenario: Code from an app

- **WHEN** a login step has a single field named "code" and labelled "Enter the code from Google Authenticator"
- **THEN** its most probable role is a one-time code

### Requirement: Labels that ask to search

A label or placeholder that starts with words for searching or looking up SHALL speak for a search box, and for no other role that is filled. A name or id that itself says "search" SHALL NOT speak for another role on such a field. The field's other evidence SHALL still count.

#### Scenario: Search for something with an address

- **WHEN** a field's only text is the label "Search address or ID"
- **THEN** the most probable fill type is none

#### Scenario: Address lookup in a checkout

- **WHEN** a field in an address form is labelled "Search for your address", is named "address1" and declares `autocomplete="address-line1"`
- **THEN** its most probable role is the first address line

#### Scenario: Box that only looks up an address

- **WHEN** a field in a checkout is labelled "Start typing your address or postcode", is named "address-search-input" and declares `autocomplete="off"`
- **THEN** the most probable fill type is none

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

### Requirement: Autocomplete shared by several dropdowns

When several dropdowns of a form declare the same `autocomplete` value and the words of at least one of them name its role, the value SHALL count only on the dropdowns whose own words name that role.

#### Scenario: State and unrelated questions

- **WHEN** dropdowns labelled "State", "Choose what best describes you" and "Primary growing method" all declare `autocomplete="address-level1"`
- **THEN** the most probable role of the first is the state
- **AND** the most probable fill type of the other two is none

#### Scenario: Billing and shipping state

- **WHEN** a form has two dropdowns labelled "State" that both declare `autocomplete="address-level1"`
- **THEN** the most probable role of both is the state

#### Scenario: No dropdown with telling words

- **WHEN** the only dropdown of a form that declares `autocomplete="address-level1"` has no telling words
- **THEN** its `autocomplete` value counts

### Requirement: Email in a dropdown

Words for an email SHALL NOT count on a dropdown.

#### Scenario: Question in a newsletter form

- **WHEN** a newsletter form has a dropdown labelled "Grower Type" and named "emailsignup_bestDescribesYou"
- **THEN** the most probable fill type of the dropdown is none

### Requirement: Dates with a day

A date format SHALL NOT count as a card's expiry date where it includes a day.

#### Scenario: Start date of a policy

- **WHEN** a form has a field labelled "Policy start date (MM-DD-YYYY)MM-DD-YYYY"
- **THEN** its most probable role is not a card role

#### Scenario: Expiry date of a card

- **WHEN** a card form has a field whose only text is the placeholder "MM / YY"
- **THEN** its most probable role is the expiry date
