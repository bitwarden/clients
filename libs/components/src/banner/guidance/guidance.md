## Usage

Use a banner for prominent messages or important system states that need the user's awareness or
action without interrupting their task. Banners are global, across pages. For a message tied to one
part of a page, use a [callout](?path=/docs/component-library-callout--docs).

- Use banners sparingly. They can feel intrusive, and they lose impact when there are many.
- Never dismiss a banner on a timeout. Once the user dismisses it, don't show it again in the same
  session.

### Stacking

Avoid stacking banners. If they must stack, order them:

- **Same type:** most dangerous at the bottom: `primary`, `success`, `warning`, then `danger`.
- **Simple and complex:** banners with a title and actions go below text-only banners. Within each
  group, follow the order above.

### Variants

[confirm: the variant guidelines were never written. Draft based on callout and badge:]

- **`primary`** (default): general information.
- **`success`**: a positive outcome.
- **`warning`**: something that needs the user's attention or action soon.
- **`danger`**: an error or a problem blocking the user.

### Content slots

- **Default slot**: plain text or inline elements. For inline links, use `bitLink` with
  `[linkType]` matching the banner `variant`.
- **Actions** (`slot="actions"`): only shown when the banner has a `[title]`. Wrap the actions in
  `<ng-container slot="actions">`. Give each button a `[buttonType]` matching the banner `variant`
  (for example `primary` and `primaryOutline` on a `primary` banner).

### Icons

Keep the default icon for each variant. Don't change it without consulting a designer. Pass
`[icon]="null"` to hide it.

### Dismissing

The close button only shows when you bind `(dismiss)`. Banners should always be dismissible, so
always bind it. The component still allows a banner without one, as the Not dismissible example
shows; don't use that.

Design reference: [Figma](https://www.figma.com/design/nsDtCW3ukSWgmuxjE6iSty/?node-id=40001936-362)

## Content

- Keep text short and focused. Don't overload a banner with information.
- [confirm: draft based on the product content style guide] Use sentence case for the title, and
  lead with what the user needs to know or do.

## Accessibility

By default the banner has `role="status"` and `aria-live="polite"`, so screen readers announce it
when it appears. What you're responsible for:

- **Announcements.** Set `[useAlertRole]="false"` when the banner shouldn't be announced.
  [confirm: when is that? Today only the browser fill-assist banner turns it off.]
- **Links and buttons.** Match `linkType` and `buttonType` to the banner `variant` so they keep
  enough contrast on the banner background.

## Why

### Never on a timeout

[confirm: reason not written down. Likely: users who read slowly or use assistive technology can
miss a banner that disappears on its own. Raise it for messages that only matter briefly.]

### Avoid stacking banners

[confirm: reason not written down. Likely: several banners push content down and compete for
attention, so each loses impact. Raise it when two unrelated system states must show at once.]
