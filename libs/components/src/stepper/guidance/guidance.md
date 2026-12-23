## Usage

Use a stepper to split a long task into ordered steps the user completes one at a time.
[confirm: when not to use. Draft: for content the user can view in any order, use tabs; for two or
three short steps, use a single form or a dialog.]

### Composition

`bit-stepper` extends the [Angular CdkStepper](https://material.angular.io/cdk/stepper/api#CdkStepper),
and `bit-step` extends [CdkStep](https://material.angular.io/cdk/stepper/api#CdkStep). Every child of
`bit-stepper` must be a `bit-step`. Use `subLabel` for an optional line under the step's label.

```html
<bit-stepper>
  <bit-step label="This is the label" subLabel="This is the sub label">
    Your content here
  </bit-step>
  <bit-step label="Another label"> Your content here </bit-step>
  <bit-step label="The last label"> Your content here </bit-step>
</bit-stepper>
```

### Moving between steps

Only the current step and the next one can be selected, and the next one only after the current step
is `completed`. Earlier steps can't be selected from their headers.

### Orientation

The stepper is vertical by default. A `horizontal` stepper switches to vertical when its container is
too narrow for its steps.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40002242-37079).
The design there is an update that isn't built yet.

## Content

[confirm: no step label rules are documented yet. Draft based on the product content style guide:]

- Keep labels short and say what the step is for: "Choose a plan", "Add payment".
- Use sentence case.
- Use `subLabel` for a short hint, not for instructions.

## Why

### Earlier steps can't be selected

[confirm: is blocking earlier steps intended, and why? Likely: changing an earlier step could
invalidate later ones. Raise it when users need to go back and fix an earlier step.]
