## Usage

Use a badge as a short label for status or extra information. Badges are purely informational:
they never trigger an action when clicked. For actions, use a button. [confirm: for notification
counts or a dot on another element, use a [berry](?path=/docs/component-library-berry--docs).]

Attach a badge to another element, such as a navigation item, list item, form input or table cell,
to add quick detail without interrupting the main content.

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
different tooltip content. Keep `truncate` on; badge text should never wrap.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=37554-35568)

## Content

- Keep the label to one or two words, such as "Active" or "Premium".
- When badges show status, give each status its own variant. Don't use one color for different
  statuses in the same element: if "Completed" is a `success` badge, don't also show "Ready" or
  "Connected" as `success` badges beside it.
- [confirm: not in the design docs. Draft based on the product content style guide:] Use sentence
  case, and use the same wording for the same status everywhere.

## Accessibility

The variants meet WCAG contrast for small text. What you're responsible for:

- **Meaning in text.** The label must carry the meaning; don't rely on the variant's color.
- **Truncation.** The full-text tooltip opens on hover or when focus enters the badge, and a badge
  isn't focusable on its own. [confirm: if keyboard users need the full text, should the label be
  kept short enough not to truncate?]

## Why

### Success for Premium

[confirm: reason not written down. Raise it when a Premium badge sits next to a success status and
the two could be confused.]
