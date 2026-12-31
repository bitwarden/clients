# Spec Delta

## ADDED Requirements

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

## MODIFIED Requirements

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
