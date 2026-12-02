## Usage

Use a badge as a short, non-interactive label for status or extra information. [confirm: for
notification counts or a dot on another element, use a
[berry](?path=/docs/component-library-berry--docs); for actions, use a button.]

### Variants

Pick the variant by meaning:

- **`primary`** (default): an active status, such as on the device management page, or extra
  information, such as the type of emergency access granted.
- **`subtle`**: neutral information. Often the default choice.
- **`success`**: a positive status, or a feature that needs a Premium subscription. See
  [Premium Badge](?path=/docs/billing-premium-badge--docs).
- **`danger`**: a negative status.
- **`warning`**: a status waiting on an action from the current user.

Use the default (`primary`) unless the scenario or design guidance calls for another variant, such
as `accent-primary`.

`info` and `secondary` are deprecated; use `primary` and `subtle`.

### Long text

Badges truncate long text and show the full text in a tooltip. Pass `[bitTooltip]` to show
different tooltip content.
