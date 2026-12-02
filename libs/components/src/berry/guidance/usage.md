## Usage

A berry is a small indicator of status or new notifications on another element, such as a
navigation item, button or icon button. For a text label, use a
[badge](?path=/docs/component-library-badge--docs). [confirm]

### Types

- **Status**: a dot for a status change or a new notification that isn't tied to a count.
- **Count**: a number for several new notifications. A count berry with no value, or a value of 0,
  isn't shown.

[confirm: the variants (`primary`, `subtle`, `success`, `warning`, `danger`, `accentPrimary`,
`contrast`) have no guidance. When should each be used?]

### Large counts

Counts up to 99 show in a circle; 100 and up show in a pill. To cap the digits shown, set
`maxDigits`: values at or above `10^maxDigits` show the cap followed by `+`.

| `maxDigits` | Cap threshold | Shows  |
| ----------- | ------------- | ------ |
| `1`         | ≥ 10          | `9+`   |
| `2`         | ≥ 100         | `99+`  |
| `3`         | ≥ 1000        | `999+` |

Without `maxDigits` the full number shows. [confirm: should consumers always set `maxDigits`, and
to what? Today only the organization nav sets it, to `2`.]
