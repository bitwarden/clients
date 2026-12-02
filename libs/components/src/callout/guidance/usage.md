## Usage

Use a callout for messages tied to part of a page, such as success or error messages, or
information that complements the surrounding content. A callout sits in the flow of the page and is
meant to interrupt the user. For messages that apply across pages, use a
[banner](?path=/docs/component-library-banner--docs), which isn't meant to interrupt.

### Types

- **`info`** (default): important information with little risk if the user skips it. Example: in
  the Domain Claiming dialog, an info callout says the domain will be checked automatically.
- **`subtle`**: like info, when the content doesn't need to stand out as much.
- **`success`**: a positive message, such as a good report result. Also used for Premium
  information; set `icon` to `bwi-star`.
- **`warning`**: the user is about to do something with unintended or irreversible results.
  Example: before the change master password form, to warn that the user will be logged out.
- **`danger`**: the action is dangerous and usually can't be undone. Also used for errors, such as
  server errors after a form submit or a failed request.
- **`accent-primary`**: teal-accented content, such as Premium promotions or contextual upsells,
  that should stand out without implying a status.

### Links and buttons

For a single link or call to action, use a simple callout (no title) with an inline link. For more
than one, or when one needs more prominence, use a complex callout: a title, with buttons in the
footer (`slot="end"`).

Match the button types to the callout type, solid first and outline second. An `info` callout uses
`primary` and `primaryOutline`; a `warning` callout uses `warning` and `warningOutline`. You don't
need both; with a single button, use the solid one.

### Icons

Keep the default icon for each type. Don't change it without consulting a designer. Pass `null` to
hide it.

### Title

`warning` and `danger` callouts show a default title when you don't set one. Pass `null` to show no
title; then set `accessibleName` (see Accessibility).

### Dismissing

The close button only shows when you bind `(dismiss)`.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=34152-15242)
