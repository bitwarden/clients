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
