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

The form category SHALL be judged from the fields that share a form. Fields outside any form SHALL be judged together with the other formless fields of the same frame.

#### Scenario: Same email field in different forms

- **WHEN** identical email fields appear in a login form and in a contact form on one page
- **THEN** the first is most probably Login and the second most probably Identity

#### Scenario: First screen of a two-step login

- **WHEN** a frame's only field is labelled "Username" and there is no password field
- **THEN** the most probable fill type is Login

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
