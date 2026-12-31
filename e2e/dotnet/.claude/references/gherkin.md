# Gherkin Best Practices

Gherkin test cases should have the following elements:

- Background = sets the stage with all preconditions. Do not repeat these in Given
  - Preconditions as a single "and"-separated sentence
- Given = the starting point of the test action (not a restatement of Background)
  - Given should never repeat what is already stated in Background
  - If Background says "user is logged in", Given should not say "user is logged in"
  - Given moves the narrative forward from Background's established context
- When = the action being tested
- Then = the expected outcome
- And statements = must be on separate lines, not combined with Given/When/Then

## Example

```
[Smoke] User can create a new login item

Background: User has a Premium account and is logged into the Web Vault

Given the user navigates to the Vault tab
When the user submits a new login item with credentials
Then the login item is created successfully
And appears in the vault list
```
